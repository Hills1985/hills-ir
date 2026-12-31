#!/usr/bin/env node
/**
 * HILLS v7.0 — Expanded Multi-Kernel (K1-K6) n = 30 Benchmark Suite (GCC & Clang -O3, .text size, 95% CI).
 *
 * Evaluates ALL 6 production HILLS kernels (K1, K2, K3, K4, K5, K6) across:
 *   - HILLS C99 (64-bit helpers, GCC -O3 and Clang -O3)
 *   - HILLS Pure-32-bit MCU (-DHILLS_PURE_32BIT_MCU, GCC -O3 and Clang -O3)
 * Over n = 30 independent runs x 200,000 evals/run (6,000,000 evals per kernel x config)
 * and verifies bit-exact XOR checksum identity across GCC/Clang x 64-bit/MCU32 for EVERY kernel.
 *
 * Saves receipt to proofs/hills_v70_all6_n30_receipt.json.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseSurfaceToCanonicalIr, projectSingleOutputIr, emitC99 } from "../src/hills_narrow_waist.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const RECEIPT_PATH = path.join(ROOT, "proofs", "hills_v70_all6_n30_receipt.json");

const N_RUNS = 30;
const EVALS_PER_RUN = 200000;
const T_CRIT_95_DF29 = 2.04523;

const KERNEL_FILES = [
  { id: "K1", file: "artifacts_v64/hills/K1_hills_grade_1000.hills" },
  { id: "K2", file: "artifacts_v64/hills/K2_iot_kalman_anomaly_2out.hills" },
  { id: "K3", file: "artifacts_v64/hills/K3_aiot_auto_cbf_shield.hills" },
  { id: "K4", file: "artifacts_v64/hills/K4_robot_foc_cbf_3out.hills" },
  { id: "K5", file: "artifacts_v64/hills/K5_ev_bms_traction_cbf_3out.hills" },
  { id: "K6", file: "artifacts_v64/hills/K6_aero_pdg_glideslope.hills" },
];

function summarize(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const n = s.length;
  const mean = s.reduce((a, b) => a + b, 0) / n;
  const median = n % 2 === 1 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  const std = Math.sqrt(s.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (n - 1));
  const half = T_CRIT_95_DF29 * (std / Math.sqrt(n));
  return {
    n,
    median: +median.toFixed(4),
    mean: +mean.toFixed(4),
    std: +std.toFixed(4),
    ci95_lo: +(mean - half).toFixed(4),
    ci95_hi: +(mean + half).toFixed(4),
  };
}

function measureTextBytes(compiler, flags, cCode, tmpDir, tag) {
  const cPath = path.join(tmpDir, `sz_${tag}.c`);
  const oPath = path.join(tmpDir, `sz_${tag}.o`);
  fs.writeFileSync(cPath, cCode, "utf8");
  execFileSync(compiler, ["-std=c99", "-O3", ...flags, "-c", cPath, "-o", oPath], { stdio: "pipe" });
  const lines = execFileSync("size", [oPath], { encoding: "utf8" }).trim().split(/\r?\n/);
  return lines.length >= 2 ? Number(lines[1].trim().split(/\s+/)[0]) : -1;
}

function runKernelBench(compiler, extraFlags, cCode, ir, tmpDir, tag) {
  const arity = ir.params.length;
  const allocs = ir.params.map((_, i) => `int32_t *a${i} = (int32_t *)malloc((size_t)evals * sizeof(int32_t));`).join("\n  ");
  const fills = ir.params.map((_, i) => `a${i}[i] = next_i32();`).join(" ");
  const calls = ir.params.map((_, i) => `a${i}[i]`).join(", ");
  const frees = ir.params.map((_, i) => `free(a${i});`).join(" ");
  const driver = `
${cCode}
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
static uint32_t xs_state = 0x70A11601u;
static inline int32_t next_i32(void) {
  uint32_t x = xs_state; x ^= x << 13; x ^= x >> 17; x ^= x << 5; xs_state = x; return (int32_t)x;
}
int main(int argc, char **argv) {
  int runs = argc > 1 ? atoi(argv[1]) : 30;
  int evals = argc > 2 ? atoi(argv[2]) : 200000;
  ${allocs}
  for (int i = 0; i < evals; ++i) { ${fills} }
  volatile int32_t sink = 0;
  int32_t acc = 0;
  for (int i = 0; i < 5000; ++i) acc ^= ${ir.name}(${calls});
  sink = acc;
  for (int r = 0; r < runs; ++r) {
    struct timespec t0, t1;
    clock_gettime(CLOCK_MONOTONIC, &t0);
    int32_t cs = 0;
    for (int i = 0; i < evals; ++i) cs ^= ${ir.name}(${calls});
    clock_gettime(CLOCK_MONOTONIC, &t1);
    sink = cs;
    double ns = (double)(t1.tv_sec - t0.tv_sec) * 1e9 + (double)(t1.tv_nsec - t0.tv_nsec);
    printf("%.6f %d\\n", ns / (double)evals, (int)sink);
  }
  ${frees}
  return 0;
}
`;
  const cPath = path.join(tmpDir, `b_${tag}.c`);
  const binPath = path.join(tmpDir, `b_${tag}.out`);
  fs.writeFileSync(cPath, driver, "utf8");
  execFileSync(compiler, ["-std=c99", "-D_POSIX_C_SOURCE=199309L", "-O3", ...extraFlags, cPath, "-o", binPath], { stdio: "pipe" });
  const out = execFileSync(binPath, [String(N_RUNS), String(EVALS_PER_RUN)], { encoding: "utf8" });
  const nsArr = [];
  let checksum = 0;
  for (const line of out.trim().split(/\r?\n/)) {
    const [nsStr, csStr] = line.trim().split(/\s+/);
    nsArr.push(Number(nsStr));
    checksum = Number(csStr) | 0;
  }
  return { ns_per_eval: summarize(nsArr), checksum };
}

function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hills_v70_all6_"));
  const results = [];
  let allExact = true;

  for (const kf of KERNEL_FILES) {
    const src = fs.readFileSync(path.join(ROOT, kf.file), "utf8");
    const { ir: rawIr } = parseSurfaceToCanonicalIr(src, "hills");
    const ir = (rawIr.outputCount && rawIr.outputCount > 1) ? projectSingleOutputIr(rawIr, 0) : rawIr;
    const cCode = emitC99(ir);

    const entry = {
      id: kf.id,
      name: ir.name,
      arity: ir.params.length,
      text_bytes_gcc_c99: measureTextBytes("gcc", [], cCode, tmpDir, `${kf.id}_c99`),
      text_bytes_gcc_mcu32: measureTextBytes("gcc", ["-DHILLS_PURE_32BIT_MCU"], cCode, tmpDir, `${kf.id}_mcu32`),
      gcc_c99_O3: runKernelBench("gcc", [], cCode, ir, tmpDir, `${kf.id}_gcc_c99`),
      gcc_mcu32_O3: runKernelBench("gcc", ["-DHILLS_PURE_32BIT_MCU"], cCode, ir, tmpDir, `${kf.id}_gcc_mcu`),
      clang_c99_O3: runKernelBench("clang", [], cCode, ir, tmpDir, `${kf.id}_clang_c99`),
      clang_mcu32_O3: runKernelBench("clang", ["-DHILLS_PURE_32BIT_MCU"], cCode, ir, tmpDir, `${kf.id}_clang_mcu`),
    };
    const cs = [entry.gcc_c99_O3.checksum, entry.gcc_mcu32_O3.checksum, entry.clang_c99_O3.checksum, entry.clang_mcu32_O3.checksum];
    entry.all_4_builds_bit_exact = cs.every((v) => v === cs[0]);
    if (!entry.all_4_builds_bit_exact) allExact = false;
    results.push(entry);
    console.log(`${kf.id} (${ir.name}): gcc_c99=${entry.gcc_c99_O3.ns_per_eval.median}ns | clang_c99=${entry.clang_c99_O3.ns_per_eval.median}ns | text=${entry.text_bytes_gcc_c99}B | exact=${entry.all_4_builds_bit_exact}`);
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
  const receipt = {
    schema: "hills_v70_all6_n30_v1",
    timestamp_utc: new Date().toISOString(),
    runs_n: N_RUNS,
    evals_per_run: EVALS_PER_RUN,
    all_6_kernels_bit_exact: allExact,
    kernels: results,
  };
  fs.writeFileSync(RECEIPT_PATH, JSON.stringify(receipt, null, 2) + "\n", "utf8");
  console.log(`ALL6_N30_DONE|kernels=${results.length}|all_exact=${allExact}`);
  if (!allExact) process.exit(1);
}

main();
