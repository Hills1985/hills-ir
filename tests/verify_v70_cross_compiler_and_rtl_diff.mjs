#!/usr/bin/env node
/**
 * HILLS v7.0 — End-to-End Cross-Compiler & Software–RTL Differential Verification Suite.
 *
 * Compares bit-exact outputs across:
 *   1. Reference JS Evaluator (emitJs)
 *   2. Hand-encoded WebAssembly 1.0 Binary (emitWasmBinary)
 *   3. C99 (64-bit helpers) compiled with GCC   at -O0, -O2, -O3, -Os
 *   4. C99 (64-bit helpers) compiled with Clang at -O0, -O2, -O3, -Os
 *   5. C99 Pure-32-bit MCU (-DHILLS_PURE_32BIT_MCU) compiled with GCC -O2 and Clang -O2
 *   6. Safe Rust (#![no_std] #![forbid(unsafe_code)]) compiled with rustc -O
 *   7. Synthesizable Verilog-2005 RTL (emitVerilog2005) simulated with Icarus Verilog (iverilog/vvp)
 *
 * Runs 10,000 boundary + deterministic random vectors per kernel across all SW targets
 * and 1,000 boundary + random vectors on Verilog-2005 RTL simulation.
 * Saves full receipt to proofs/hills_v70_cross_compiler_rtl_diff_receipt.json.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { compileNarrowWaistAll9 } from "../src/hills_narrow_waist.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const RECEIPT_PATH = path.join(ROOT, "proofs", "hills_v70_cross_compiler_rtl_diff_receipt.json");

const KERNELS = [
  {
    id: "K1_grade_1000",
    src: fs.readFileSync(path.join(ROOT, "artifacts_v64", "hills", "K1_hills_grade_1000.hills"), "utf8"),
    rtlEligible: true,
  },
  {
    id: "K3_aiot_cbf_shield",
    src: fs.readFileSync(path.join(ROOT, "artifacts_v64", "hills", "K3_aiot_auto_cbf_shield.hills"), "utf8"),
    rtlEligible: true,
  },
  {
    id: "K6_aero_pdg_glideslope",
    src: fs.readFileSync(path.join(ROOT, "artifacts_v64", "hills", "K6_aero_pdg_glideslope.hills"), "utf8"),
    rtlEligible: true,
  },
  {
    id: "K_game_score_assign",
    src: fs.readFileSync(path.join(ROOT, "examples", "skill_kernels", "game_score.hills"), "utf8"),
    rtlEligible: true,
  },
];

// Deterministic xorshift32 PRNG
let seed = 0x70D1FF01;
function rnd() {
  let x = seed | 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  seed = x | 0;
  return x >>> 0;
}

const EDGE_VALS = [
  0, 1, -1, 2, -2, 65535, 65536, -65536, 32768, -32768,
  46340, 46341, -46341, 1000000, -1000000,
  2147483647, -2147483648, 2147483646, -2147483647,
];

function genVectors(arity, count) {
  const vecs = [];
  for (let i = 0; i < count; i++) {
    const row = [];
    for (let j = 0; j < arity; j++) {
      if (i < 64) row.push(EDGE_VALS[(i * 7 + j * 3) % EDGE_VALS.length]);
      else if ((rnd() & 7) === 0) row.push(EDGE_VALS[rnd() % EDGE_VALS.length]);
      else row.push(rnd() | 0);
    }
    vecs.push(row);
  }
  return vecs;
}

function cmdVersion(cmd, args = ["--version"]) {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).split("\n")[0].trim();
  } catch {
    return null;
  }
}

function runCDriver(compiler, flags, cCode, ir, vecs, tmpDir, tag) {
  const cPath = path.join(tmpDir, `${ir.name}_${tag}.c`);
  const binPath = path.join(tmpDir, `${ir.name}_${tag}.out`);
  const vecPath = path.join(tmpDir, `${ir.name}_vecs.txt`);
  if (!fs.existsSync(vecPath)) {
    fs.writeFileSync(vecPath, vecs.map((v) => v.join(" ")).join("\n") + "\n", "utf8");
  }
  const argsDecl = ir.params.map((_, idx) => `int32_t a${idx} = 0;`).join(" ");
  const scanfFmt = ir.params.map(() => "%d").join(" ");
  const scanfArgs = ir.params.map((_, idx) => `&a${idx}`).join(", ");
  const callArgs = ir.params.map((_, idx) => `a${idx}`).join(", ");
  const driver = `
${cCode}
#include <stdio.h>
int main(int argc, char **argv) {
  if (argc < 2) return 2;
  FILE *fp = fopen(argv[1], "r");
  if (!fp) return 2;
  ${argsDecl}
  while (fscanf(fp, "${scanfFmt}", ${scanfArgs}) == ${ir.params.length}) {
    printf("%d\\n", (int)${ir.name}(${callArgs}));
  }
  fclose(fp);
  return 0;
}
`;
  fs.writeFileSync(cPath, driver, "utf8");
  execFileSync(compiler, [...flags, cPath, "-o", binPath], { stdio: "pipe" });
  const out = execFileSync(binPath, [vecPath], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  return out.trim().split(/\r?\n/).map((s) => Number(s) | 0);
}

function runRustDriver(rsCode, ir, vecs, tmpDir) {
  const rsPath = path.join(tmpDir, `${ir.name}.rs`);
  const binPath = path.join(tmpDir, `${ir.name}_rs.out`);
  const vecPath = path.join(tmpDir, `${ir.name}_vecs.txt`);
  // Strip #![no_std] for the CLI driver wrapper while keeping #![forbid(unsafe_code)]
  const body = rsCode.replace(/#!\[no_std\]/g, "// #![no_std] (host test driver uses std::io)");
  const parseArgs = ir.params.map((_, idx) => `let a${idx}: i32 = parts[${idx}].parse().unwrap();`).join("\n    ");
  const callArgs = ir.params.map((_, idx) => `a${idx}`).join(", ");
  const driver = `
${body}
use std::io::{BufRead, BufReader, Write};
fn main() {
  let path = std::env::args().nth(1).unwrap();
  let f = std::fs::File::open(path).unwrap();
  let stdout = std::io::stdout();
  let mut out = std::io::BufWriter::new(stdout.lock());
  for line in BufReader::new(f).lines() {
    let l = line.unwrap();
    let parts: Vec<&str> = l.split_whitespace().collect();
    if parts.len() < ${ir.params.length} { continue; }
    ${parseArgs}
    writeln!(out, "{}", ${ir.name}(${callArgs})).unwrap();
  }
}
`;
  fs.writeFileSync(rsPath, driver, "utf8");
  execFileSync("rustc", ["-O", rsPath, "-o", binPath], { stdio: "pipe" });
  const out = execFileSync(binPath, [vecPath], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  return out.trim().split(/\r?\n/).map((s) => Number(s) | 0);
}

function runVerilogDriver(vCode, ir, vecs, tmpDir) {
  const vPath = path.join(tmpDir, `${ir.name}.v`);
  const tbPath = path.join(tmpDir, `${ir.name}_tb.v`);
  const vvpPath = path.join(tmpDir, `${ir.name}.vvp`);
  fs.writeFileSync(vPath, vCode, "utf8");

  // Detect module name & output port name from emitted Verilog-2005
  const modMatch = vCode.match(/module\s+([A-Za-z0-9_]+)/);
  const modName = modMatch ? modMatch[1] : ir.name;
  const outMatch = vCode.match(/output\s+wire\s+signed\s+\[31:0\]\s+([A-Za-z0-9_]+)/);
  const outPort = outMatch ? outMatch[1] : "out_o";
  const regDecls = ir.params.map((p) => `  reg signed [31:0] ${p};`).join("\n");
  const portConns = [
    ...ir.params.map((p) => `.${p}(${p})`),
    `.${outPort}(${outPort})`,
  ].join(", ");

  const stimLines = vecs.map((row) => {
    const assigns = ir.params.map((p, idx) => `${p} = $signed(32'h${(row[idx] >>> 0).toString(16).padStart(8, "0")});`).join(" ");
    return `    ${assigns} #1; $display("%0d", ${outPort});`;
  }).join("\n");

  const tb = `
\`timescale 1ns/1ps
module tb;
${regDecls}
  wire signed [31:0] ${outPort};
  ${modName} dut (${portConns});
  initial begin
${stimLines}
    $finish;
  end
endmodule
`;
  fs.writeFileSync(tbPath, tb, "utf8");
  execFileSync("iverilog", ["-g2005", "-o", vvpPath, vPath, tbPath], { stdio: "pipe" });
  const out = execFileSync("vvp", [vvpPath], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  return out.trim().split(/\r?\n/).filter((l) => /^-?\d+$/.test(l.trim())).map((s) => Number(s) | 0);
}

async function main() {
  const SW_VECS = 10000;
  const RTL_VECS = 1000;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hills_v70_diff_"));

  const env = {
    node: process.version,
    gcc: cmdVersion("gcc"),
    clang: cmdVersion("clang"),
    rustc: cmdVersion("rustc"),
    iverilog: cmdVersion("iverilog", ["-V"]),
  };

  const cConfigs = [];
  if (env.gcc) {
    for (const opt of ["-O0", "-O2", "-O3", "-Os"]) {
      cConfigs.push({ name: `gcc_${opt.slice(1)}`, cc: "gcc", flags: ["-std=c99", "-Wall", "-Wextra", "-Werror", opt] });
    }
    cConfigs.push({ name: "gcc_mcu32_O2", cc: "gcc", flags: ["-std=c99", "-Wall", "-Wextra", "-Werror", "-O2", "-DHILLS_PURE_32BIT_MCU"] });
  }
  if (env.clang) {
    for (const opt of ["-O0", "-O2", "-O3", "-Os"]) {
      cConfigs.push({ name: `clang_${opt.slice(1)}`, cc: "clang", flags: ["-std=c99", "-Wall", "-Wextra", "-Werror", opt] });
    }
    cConfigs.push({ name: "clang_mcu32_O2", cc: "clang", flags: ["-std=c99", "-Wall", "-Wextra", "-Werror", "-O2", "-DHILLS_PURE_32BIT_MCU"] });
  }

  const results = [];
  let totalMismatches = 0;

  for (const k of KERNELS) {
    const b = compileNarrowWaistAll9(k.src, "hills");
    const ir = b.ir;
    const vecs = genVectors(ir.params.length, SW_VECS);

    // 1. JS Reference
    const jsBody = b.targets.js.replace(/export\s+function\s+/g, "function ");
    const jsFn = new Function(`${jsBody}; return ${ir.name};`)();
    const refOut = vecs.map((row) => jsFn(...row) | 0);

    // 2. WASM
    const wasmMod = await WebAssembly.instantiate(b.targets.wasm);
    const wasmFn = wasmMod.instance.exports[ir.name];
    let wasmDiff = 0;
    for (let i = 0; i < vecs.length; i++) {
      if ((wasmFn(...vecs[i]) | 0) !== refOut[i]) wasmDiff++;
    }
    totalMismatches += wasmDiff;

    const targetStatus = {
      wasm: { vectors: SW_VECS, mismatches: wasmDiff, pass: wasmDiff === 0 },
    };

    // 3. C99 across GCC & Clang & opt levels & pure-32-bit MCU
    for (const cfg of cConfigs) {
      const out = runCDriver(cfg.cc, cfg.flags, b.targets.c99, ir, vecs, tmpDir, cfg.name);
      let diff = 0;
      for (let i = 0; i < vecs.length; i++) {
        if (out[i] !== refOut[i]) diff++;
      }
      totalMismatches += diff;
      targetStatus[cfg.name] = { vectors: SW_VECS, mismatches: diff, pass: diff === 0 };
    }

    // 4. Safe Rust
    if (env.rustc) {
      const out = runRustDriver(b.targets.rust, ir, vecs, tmpDir);
      let diff = 0;
      for (let i = 0; i < vecs.length; i++) {
        if (out[i] !== refOut[i]) diff++;
      }
      totalMismatches += diff;
      targetStatus.rust_O = { vectors: SW_VECS, mismatches: diff, pass: diff === 0 };
    }

    // 5. Verilog-2005 RTL via Icarus Verilog
    if (env.iverilog && k.rtlEligible) {
      try {
        const rtlOut = runVerilogDriver(b.targets.verilog2005, ir, vecs.slice(0, RTL_VECS), tmpDir);
        let diff = 0;
        for (let i = 0; i < RTL_VECS; i++) {
          if (rtlOut[i] !== refOut[i]) diff++;
        }
        totalMismatches += diff;
        targetStatus.verilog2005_iverilog = { vectors: RTL_VECS, mismatches: diff, pass: diff === 0 && rtlOut.length === RTL_VECS };
      } catch (e) {
        targetStatus.verilog2005_iverilog = { vectors: RTL_VECS, mismatches: -1, pass: false, error: String(e).slice(0, 200) };
        totalMismatches++;
      }
    }

    results.push({
      kernel: k.id,
      ir_name: ir.name,
      arity: ir.params.length,
      semantic_sha256: b.semanticSha256,
      targets: targetStatus,
    });
    console.log(`KERNEL ${k.id}: targets=${Object.keys(targetStatus).length} | all_pass=${Object.values(targetStatus).every((t) => t.pass)}`);
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });

  const receipt = {
    schema: "hills_v70_cross_compiler_rtl_diff_v1",
    timestamp_utc: new Date().toISOString(),
    environment: env,
    sw_vectors_per_kernel: SW_VECS,
    rtl_vectors_per_kernel: RTL_VECS,
    total_mismatches: totalMismatches,
    all_pass: totalMismatches === 0,
    kernels: results,
  };
  fs.writeFileSync(RECEIPT_PATH, JSON.stringify(receipt, null, 2) + "\n", "utf8");
  console.log(`CROSS_COMPILER_RTL_DIFF|kernels=${results.length}|total_mismatches=${totalMismatches}|all_pass=${receipt.all_pass}`);
  if (!receipt.all_pass) process.exit(1);
}

main();
