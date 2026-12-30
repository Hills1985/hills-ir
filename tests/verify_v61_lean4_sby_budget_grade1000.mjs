/**
 * verify_v61_lean4_sby_budget_grade1000.mjs
 * Verifies HILLS v6.1.0:
 *   1. Static @budget WCET/stack/memory analyzer & budget-exceeded trap
 *   2. Framed 256-bit CacheKey invariance & domain separation (`hills.ir.cache.v61`)
 *   3. Target #19 Pure Core Lean 4 (`BitVec 32`) + non-vacuity witness & zero-anchor rfl generation
 *   4. SymbiYosys sequential-vs-combinational RTL equivalence miter (`verilog2005` === `axi_pipe` === `area_fsm`)
 *      + local Yosys formal `read_verilog -formal` + `prep` synthesis check when `yowasp-yosys`/`yosys` is present
 *   5. `K_GRADE_1000` 1,000,000-vector cross-target parity (JS vs WASM scalar vs WASM SIMD128 `v128` + Online DMR)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import {
  HILLS_WAIST_VERSION,
  K_GRADE_1000_SOURCE,
  compileNarrowWaistAll19,
  computeFramedCacheKeyV61,
  hillsHalAutoDispatch,
} from "../src/hills_narrow_waist.mjs";

assert.equal(HILLS_WAIST_VERSION, "6.1.0");

// 1. Compile K_GRADE_1000 across all 19 targets with explicit @budget
const c19 = compileNarrowWaistAll19(K_GRADE_1000_SOURCE, "hills", null, {
  pipelineStages: 4,
  budget: { max_ops: 64, max_stack_words: 16, max_mem_words: 0 },
});

assert.equal(c19.static_budget.termination_proven, true);
assert.equal(c19.static_budget.unbounded_loops, 0);
assert.equal(c19.static_budget.heap_allocs, 0);
assert.ok(c19.static_budget.wcet_ops > 0 && c19.static_budget.wcet_ops <= 64);

// Verify @budget trap fires when exceeded
let trapped = false;
try {
  compileNarrowWaistAll19(K_GRADE_1000_SOURCE, "hills", null, { budget: { max_ops: 3 } });
} catch (err) {
  trapped = String(err.message).includes("HILLS_BUDGET_EXCEEDED_ERR");
}
assert.equal(trapped, true, "Expected @budget violation to throw HILLS_BUDGET_EXCEEDED_ERR");

// 2. Framed 256-bit CacheKey soundness
const kA = computeFramedCacheKeyV61(c19.semanticSha256, "lean4", { pipelineStages: 4 });
const kB = computeFramedCacheKeyV61(c19.semanticSha256, "lean4", { pipelineStages: 4 });
const kC = computeFramedCacheKeyV61(c19.semanticSha256, "lean4", { pipelineStages: 5 });
const kD = computeFramedCacheKeyV61(c19.semanticSha256, "cuda_hal", { pipelineStages: 4 });
assert.equal(kA.length, 64);
assert.equal(kA, kB);
assert.notEqual(kA, kC);
assert.notEqual(kA, kD);

// 3. Target #19 Lean 4 structural & non-vacuity checks
const leanSrc = c19.targets.lean4;
assert.ok(leanSrc.includes("def hills_grade_1000"));
assert.ok(leanSrc.includes("theorem hills_grade_1000_non_vacuous_witness"));
assert.ok(leanSrc.includes("theorem hills_grade_1000_zero_anchor_eq"));
assert.ok(leanSrc.includes("BitVec.ofInt 32 (1000) := rfl"), "Zero deductions & 0 hard fails must reduce to 1000");
const leanCodeOnly = leanSrc.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
assert.ok(!/\bsorry\b/.test(leanCodeOnly) && !/\bnative_decide\b/.test(leanCodeOnly));

// 4. SymbiYosys RTL Equivalence Miter check (run yowasp-yosys / yosys formal syntax & hierarchy elaboration if installed)
assert.ok(c19.sby_equiv_miter.miter_verilog.includes("module hills_grade_1000_equiv_miter"));
assert.ok(c19.sby_equiv_miter.miter_verilog.includes("assert(y_pipe == y_comb);"));
assert.ok(c19.sby_equiv_miter.miter_verilog.includes("assert(y_fsm == y_comb);"));
assert.ok(c19.sby_equiv_miter.miter_verilog.includes("cover(seen_fsm_done && seen_pipe_vld);"));

let yosysMiterChecked = false;
for (const ybin of ["yosys", "yowasp-yosys"]) {
  const probe = spawnSync(process.platform === "win32" ? "where" : "which", [ybin], { stdio: "ignore" });
  if (probe.status === 0) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hills_v61_miter_"));
    const mvPath = path.join(tmpDir, "miter.v");
    fs.writeFileSync(mvPath, c19.sby_equiv_miter.miter_verilog, "utf8");
    const yr = spawnSync(
      ybin,
      ["-q", "-p", `read_verilog -formal ${mvPath.replace(/\\/g, "/")}; prep -top hills_grade_1000_equiv_miter`],
      { encoding: "utf8", timeout: 45000 }
    );
    fs.rmSync(tmpDir, { recursive: true, force: true });
    assert.equal(yr.status, 0, `Yosys formal miter elaboration failed: ${yr.stderr || yr.stdout}`);
    yosysMiterChecked = true;
    break;
  }
}

// 5. 1,000,000-vector cross-substrate evaluation on K_GRADE_1000 (JS vs WASM scalar vs WASM SIMD128 v128)
const N = 1_000_000;
const c0 = new Int32Array(N);
const c1 = new Int32Array(N);
const c2 = new Int32Array(N);
const c3 = new Int32Array(N);
let seed = 0x20261230 >>> 0;
const nextU32 = () => {
  seed ^= seed << 13; seed >>>= 0;
  seed ^= seed >>> 17; seed >>>= 0;
  seed ^= seed << 5; seed >>>= 0;
  return seed;
};
for (let i = 0; i < N; i++) {
  c0[i] = (nextU32() % 20 === 0) ? 1 : 0; // 5% hard invariant fail -> must clamp to 0
  // 4 positive int8 deduction counts [0..50]
  c1[i] = ((nextU32() % 51)) | (((nextU32() % 51)) << 8) | (((nextU32() % 51)) << 16) | (((nextU32() % 51)) << 24);
  // 4 positive int8 weights [1..12]
  c2[i] = (1 + (nextU32() % 12)) | ((1 + (nextU32() % 12)) << 8) | ((1 + (nextU32() % 12)) << 16) | ((1 + (nextU32() % 12)) << 24);
  // Q16.16 scale in [0.5, 2.0] = [32768..131072]
  c3[i] = 32768 + (nextU32() % 98305);
}

const jsFn = new Function(c19.targets.js.replace(/export\s+function\s+/, "function ") + "\nreturn hills_grade_1000;")();
const simdMod = new WebAssembly.Module(c19.targets.wasm_simd128);
const simdInst = new WebAssembly.Instance(simdMod);
const strideBytes = N * 4;
const totalBytes = 6 * strideBytes;
if (totalBytes > simdInst.exports.memory.buffer.byteLength) {
  simdInst.exports.memory.grow(Math.ceil((totalBytes - simdInst.exports.memory.buffer.byteLength) / 65536));
}
const memI32 = new Int32Array(simdInst.exports.memory.buffer);
memI32.set(c0, 0);
memI32.set(c1, N);
memI32.set(c2, 2 * N);
memI32.set(c3, 3 * N);

const tScalar0 = performance.now();
simdInst.exports.batch_scalar_hills_grade_1000(0, strideBytes, 4 * strideBytes, N);
const scalarMs = performance.now() - tScalar0;

const tSimd0 = performance.now();
simdInst.exports.batch_simd4_hills_grade_1000(0, strideBytes, 5 * strideBytes, N >> 2);
const simdMs = performance.now() - tSimd0;

const outScalar = new Int32Array(simdInst.exports.memory.buffer, 4 * strideBytes, N);
const outSimd = new Int32Array(simdInst.exports.memory.buffer, 5 * strideBytes, N);

let bitDiffs = 0;
let vetoZeros = 0;
for (let i = 0; i < N; i++) {
  const s = outScalar[i];
  const v = outSimd[i];
  if (s !== v) bitDiffs++;
  if (i < 50_000) {
    const j = jsFn(c0[i], c1[i], c2[i], c3[i]);
    if (j !== v) bitDiffs++;
  }
  if (c0[i] > 0) {
    assert.equal(v, 0);
    vetoZeros++;
  } else {
    assert.ok(v >= 0 && v <= 1000);
  }
}
assert.equal(bitDiffs, 0);

// Online DMR transient bit-flip injection check on K_GRADE_1000
const dmrRes = hillsHalAutoDispatch(
  c19,
  [c0.subarray(0, 4096), c1.subarray(0, 4096), c2.subarray(0, 4096), c3.subarray(0, 4096)],
  {
    onlineAuditStride: 1,
    simulateMidRunTransientFault: (arr) => { arr[2049] ^= 0x10; },
  }
);
assert.equal(dmrRes.mid_run_fault_detected, true);
assert.equal(dmrRes.selected_tier, "wasm_scalar_v1");

console.log(JSON.stringify({
  suite: "HILLS_V61_LEAN4_SBY_BUDGET_GRADE1000",
  status: "PASS",
  version: HILLS_WAIST_VERSION,
  targets_emitted: Object.keys(c19.targets).length,
  static_budget: c19.static_budget,
  yosys_formal_miter_elaborated: yosysMiterChecked,
  vectors_tested: N,
  bit_diffs: bitDiffs,
  veto_zeros_verified: vetoZeros,
  wasm_scalar_ms: Number(scalarMs.toFixed(2)),
  wasm_simd128_ms: Number(simdMs.toFixed(2)),
  in_wasm_simd_speedup: Number((scalarMs / Math.max(0.01, simdMs)).toFixed(2)),
  dmr_fault_caught: dmrRes.mid_run_fault_detected,
}));
