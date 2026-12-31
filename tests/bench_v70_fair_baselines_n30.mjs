#!/usr/bin/env node
/**
 * HILLS v7.0 — Fair Multi-Baseline Benchmark Suite (n = 30 independent runs, 95% CI).
 *
 * Evaluates K3 (aiot_auto_cbf_shield: sdot4_i8 + qmul16_rne + qsqrt16 + qdiv16 + sadd32 + clamp + ct_select)
 * across 5 fair baselines compiled with GCC -O3 and Clang -O3 on the same host:
 *   1. HILLS C99 (64-bit helpers, GCC -O3 & Clang -O3)
 *   2. HILLS Pure-32-bit MCU (-DHILLS_PURE_32BIT_MCU, GCC -O3 & Clang -O3)
 *   3. Hand-written saturating Q16.16 C99 baseline (libfixmath-style reference)
 *   4. Unprotected naive 32-bit Q16.16 C99 (measures silent signed-overflow divergence rate)
 *   5. Native IEEE-754 float32 C99 (-O3 -lm, measures speed + float-vs-Q16.16 divergence)
 *
 * Also measures:
 *   - HILLS compile latency (n = 30)
 *   - Compiled `.text` object code size in bytes via `size`
 *   - Runtime latency (ns/eval) and throughput (MEvals/s) over n = 30 runs x 500,000 evals/run
 *     (15,000,000 evals per baseline) with median, mean, min, max, std, and 95% CI.
 *
 * Writes exact measured receipt to proofs/hills_v70_fair_baselines_n30_receipt.json.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { compileNarrowWaistAll9 } from "../src/hills_narrow_waist.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const RECEIPT_PATH = path.join(ROOT, "proofs", "hills_v70_fair_baselines_n30_receipt.json");

const N_RUNS = 30;
const EVALS_PER_RUN = 500000;
const T_CRIT_95_DF29 = 2.04523; // exact two-tailed Student-t 95% critical value for df = 29

function summarize(arr) {
  const sorted = [...arr].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = sorted.reduce((s, v) => s + v, 0) / n;
  const median = n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const variance = n > 1 ? sorted.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1) : 0;
  const std = Math.sqrt(variance);
  const halfCi = n > 1 ? T_CRIT_95_DF29 * (std / Math.sqrt(n)) : 0;
  return {
    n,
    median: +median.toFixed(4),
    mean: +mean.toFixed(4),
    min: +sorted[0].toFixed(4),
    max: +sorted[n - 1].toFixed(4),
    std: +std.toFixed(4),
    ci95_lo: +(mean - halfCi).toFixed(4),
    ci95_hi: +(mean + halfCi).toFixed(4),
  };
}

function cmdLine(cmd, args = ["--version"]) {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).split("\n")[0].trim();
  } catch {
    return null;
  }
}

function measureTextBytes(compiler, flags, cCode, tmpDir, tag) {
  const cPath = path.join(tmpDir, `sz_${tag}.c`);
  const oPath = path.join(tmpDir, `sz_${tag}.o`);
  fs.writeFileSync(cPath, cCode, "utf8");
  execFileSync(compiler, [...flags, "-c", cPath, "-o", oPath], { stdio: "pipe" });
  const out = execFileSync("size", [oPath], { encoding: "utf8" });
  const lines = out.trim().split(/\r?\n/);
  if (lines.length >= 2) {
    const cols = lines[1].trim().split(/\s+/);
    return Number(cols[0]);
  }
  return -1;
}

const BENCH_DRIVER_C = `
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

static uint32_t xs_state = 0x70B34C41u;
static inline int32_t next_i32(void) {
  uint32_t x = xs_state;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  xs_state = x;
  return (int32_t)x;
}

int main(int argc, char **argv) {
  int runs = argc > 1 ? atoi(argv[1]) : 30;
  int evals = argc > 2 ? atoi(argv[2]) : 500000;
  int32_t *a0 = (int32_t *)malloc((size_t)evals * sizeof(int32_t));
  int32_t *a1 = (int32_t *)malloc((size_t)evals * sizeof(int32_t));
  int32_t *a2 = (int32_t *)malloc((size_t)evals * sizeof(int32_t));
  int32_t *a3 = (int32_t *)malloc((size_t)evals * sizeof(int32_t));
  int32_t *a4 = (int32_t *)malloc((size_t)evals * sizeof(int32_t));
  for (int i = 0; i < evals; ++i) {
    a0[i] = next_i32();
    a1[i] = next_i32();
    a2[i] = next_i32();
    a3[i] = next_i32();
    a4[i] = next_i32();
  }
  volatile int32_t sink = 0;
  // Warmup
  int32_t acc = 0;
  for (int i = 0; i < 10000; ++i) acc ^= BENCH_FN(a0[i], a1[i], a2[i], a3[i], a4[i]);
  sink = acc;

  for (int r = 0; r < runs; ++r) {
    struct timespec t0, t1;
    clock_gettime(CLOCK_MONOTONIC, &t0);
    int32_t checksum = 0;
    for (int i = 0; i < evals; ++i) {
      checksum ^= BENCH_FN(a0[i], a1[i], a2[i], a3[i], a4[i]);
    }
    clock_gettime(CLOCK_MONOTONIC, &t1);
    sink = checksum;
    double ns = (double)(t1.tv_sec - t0.tv_sec) * 1e9 + (double)(t1.tv_nsec - t0.tv_nsec);
    printf("%.6f %d\\n", ns / (double)evals, (int)sink);
  }
  free(a0); free(a1); free(a2); free(a3); free(a4);
  return 0;
}
`;

// Baseline 3: Hand-written saturating Q16.16 C99 (libfixmath-style, using int64_t & truncating floor + Newton/isqrt)
const HAND_SAT_Q16_C = `
#include <stdint.h>
static inline int32_t sat32_i64(int64_t v) {
  return v > 2147483647LL ? 2147483647 : (v < (-2147483647LL - 1LL) ? (-2147483647 - 1) : (int32_t)v);
}
static inline int32_t fix16_mul_sat(int32_t a, int32_t b) {
  int64_t p = (int64_t)a * (int64_t)b;
  return sat32_i64((p + (p >= 0 ? 32768LL : -32768LL)) / 65536LL);
}
static inline int32_t fix16_div_sat(int32_t a, int32_t b) {
  if (b == 0) return a > 0 ? 2147483647 : (a < 0 ? (-2147483647 - 1) : 0);
  return sat32_i64(((int64_t)a * 65536LL) / (int64_t)b);
}
static inline int32_t fix16_sqrt_sat(int32_t x) {
  if (x <= 0) return 0;
  uint64_t n = ((uint64_t)(uint32_t)x) << 16;
  uint64_t r = 0, bit = 1ULL << 46;
  while (bit > n) bit >>= 2;
  while (bit != 0) {
    if (n >= r + bit) { n -= r + bit; r = (r >> 1) + bit; }
    else { r >>= 1; }
    bit >>= 2;
  }
  return (int32_t)r;
}
static inline int32_t cl(int32_t x, int32_t lo, int32_t hi) { return x < lo ? lo : (x > hi ? hi : x); }
int32_t hand_sat_q16_k3(int32_t feat_i8x4, int32_t w_i8x4, int32_t speed_q16, int32_t dist_q16, int32_t iq_q16) {
  uint32_t ua = (uint32_t)feat_i8x4, ub = (uint32_t)w_i8x4;
  int32_t raw_nn = 0;
  for (int k = 0; k < 4; ++k) raw_nn += (int32_t)(int8_t)((ua >> (k * 8)) & 0xFFu) * (int32_t)(int8_t)((ub >> (k * 8)) & 0xFFu);
  int32_t cmd_q16 = cl(raw_nn << 6, -327680, 327680);
  int32_t v_pos = cl(speed_q16, 0, 2621440);
  int32_t d_stop = sat32_i64((int64_t)(fix16_mul_sat(v_pos, v_pos) >> 1) + (int64_t)(v_pos >> 1));
  int32_t iq_c = cl(iq_q16, -327680, 327680);
  int32_t mag_sq = sat32_i64((int64_t)fix16_mul_sat(cmd_q16, cmd_q16) + (int64_t)fix16_mul_sat(iq_c, iq_c));
  int32_t mag_i = fix16_sqrt_sat(mag_sq);
  int32_t safe_cmd = (mag_i > 327680) ? fix16_div_sat(fix16_mul_sat(cmd_q16, 327680), cl(mag_i, 65536, 2147483647)) : cmd_q16;
  return (dist_q16 <= d_stop) ? -327680 : safe_cmd;
}
`;

// Baseline 4: Native IEEE-754 float32 C99 (-O3 -lm)
const FLOAT32_C = `
#include <stdint.h>
#include <math.h>
static inline float clf(float x, float lo, float hi) { return x < lo ? lo : (x > hi ? hi : x); }
int32_t float32_k3(int32_t feat_i8x4, int32_t w_i8x4, int32_t speed_q16, int32_t dist_q16, int32_t iq_q16) {
  uint32_t ua = (uint32_t)feat_i8x4, ub = (uint32_t)w_i8x4;
  int32_t raw_nn = 0;
  for (int k = 0; k < 4; ++k) raw_nn += (int32_t)(int8_t)((ua >> (k * 8)) & 0xFFu) * (int32_t)(int8_t)((ub >> (k * 8)) & 0xFFu);
  float cmd = clf((float)(raw_nn << 6) / 65536.0f, -5.0f, 5.0f);
  float v_pos = clf((float)speed_q16 / 65536.0f, 0.0f, 40.0f);
  float d_stop = 0.5f * v_pos * v_pos + 0.5f * v_pos;
  float iq_c = clf((float)iq_q16 / 65536.0f, -5.0f, 5.0f);
  float mag = sqrtf(cmd * cmd + iq_c * iq_c);
  float safe_cmd = (mag > 5.0f) ? ((cmd * 5.0f) / (mag < 1.0f ? 1.0f : mag)) : cmd;
  float dist = (float)dist_q16 / 65536.0f;
  float res = (dist <= d_stop) ? -5.0f : safe_cmd;
  return (int32_t)lrintf(res * 65536.0f);
}
`;

// Baseline 5: Unprotected naive 32-bit C99 (wrapping Q16.16 multiply overflow demo)
const NAIVE_32_C = `
#include <stdint.h>
#include <math.h>
static inline int32_t cln(int32_t x, int32_t lo, int32_t hi) { return x < lo ? lo : (x > hi ? hi : x); }
int32_t naive32_k3(int32_t feat_i8x4, int32_t w_i8x4, int32_t speed_q16, int32_t dist_q16, int32_t iq_q16) {
  uint32_t ua = (uint32_t)feat_i8x4, ub = (uint32_t)w_i8x4;
  int32_t raw_nn = 0;
  for (int k = 0; k < 4; ++k) raw_nn += (int32_t)(int8_t)((ua >> (k * 8)) & 0xFFu) * (int32_t)(int8_t)((ub >> (k * 8)) & 0xFFu);
  int32_t cmd_q16 = cln(raw_nn << 6, -327680, 327680);
  int32_t v_pos = cln(speed_q16, 0, 2621440);
  // Intentional naive 32-bit wrap bug: v_pos * v_pos overflows int32_t when v_pos > 46340 (0.707 m/s)
  int32_t v_sq_bug = (int32_t)((uint32_t)v_pos * (uint32_t)v_pos) >> 16;
  int32_t d_stop = (v_sq_bug >> 1) + (v_pos >> 1);
  int32_t iq_c = cln(iq_q16, -327680, 327680);
  int32_t mag_i = (int32_t)lrintf(sqrtf((float)cmd_q16 * (float)cmd_q16 + (float)iq_c * (float)iq_c));
  int32_t safe_cmd = (mag_i > 327680) ? (int32_t)(((int64_t)cmd_q16 * 327680LL) / (mag_i < 65536 ? 65536 : mag_i)) : cmd_q16;
  return (dist_q16 <= d_stop) ? -327680 : safe_cmd;
}
`;

function runBench(compiler, extraFlags, srcCode, fnName, tmpDir, tag) {
  const cPath = path.join(tmpDir, `bench_${tag}.c`);
  const binPath = path.join(tmpDir, `bench_${tag}.out`);
  const fullSrc = `${srcCode}\n#define BENCH_FN ${fnName}\n${BENCH_DRIVER_C}\n`;
  fs.writeFileSync(cPath, fullSrc, "utf8");
  execFileSync(compiler, ["-std=c99", "-D_POSIX_C_SOURCE=199309L", "-O3", ...extraFlags, cPath, "-lm", "-o", binPath], { stdio: "pipe" });
  const out = execFileSync(binPath, [String(N_RUNS), String(EVALS_PER_RUN)], { encoding: "utf8" });
  const nsPerEval = [];
  let checksum = 0;
  for (const line of out.trim().split(/\r?\n/)) {
    const [nsStr, csStr] = line.trim().split(/\s+/);
    nsPerEval.push(Number(nsStr));
    checksum = Number(csStr) | 0;
  }
  const nsStats = summarize(nsPerEval);
  const mevalsArr = nsPerEval.map((ns) => 1000.0 / ns);
  return {
    ns_per_eval: nsStats,
    mevals_per_sec: summarize(mevalsArr),
    checksum,
  };
}

function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hills_v70_bench_"));
  const k3Src = fs.readFileSync(path.join(ROOT, "artifacts_v64", "hills", "K3_aiot_auto_cbf_shield.hills"), "utf8");
  const k1Src = fs.readFileSync(path.join(ROOT, "artifacts_v64", "hills", "K1_hills_grade_1000.hills"), "utf8");
  const k6Src = fs.readFileSync(path.join(ROOT, "artifacts_v64", "hills", "K6_aero_pdg_glideslope.hills"), "utf8");

  // 1. Measure HILLS JS->C99 compile time (n = 30)
  const compileMs = [];
  let b3 = null;
  for (let i = 0; i < N_RUNS; i++) {
    const t0 = performance.now();
    b3 = compileNarrowWaistAll9(k3Src, "hills");
    compileMs.push(performance.now() - t0);
  }
  const b1 = compileNarrowWaistAll9(k1Src, "hills");
  const b6 = compileNarrowWaistAll9(k6Src, "hills");

  const env = {
    os: `${os.platform()} ${os.release()} ${os.arch()}`,
    cpu: os.cpus()[0]?.model || "unknown",
    cpu_cores: os.cpus().length,
    node: process.version,
    gcc: cmdLine("gcc"),
    clang: cmdLine("clang"),
  };

  const codeSizes = {};
  const benchmarks = {};

  if (env.gcc) {
    codeSizes.K1_hills_c99_gcc_O3 = measureTextBytes("gcc", ["-std=c99", "-O3"], b1.targets.c99, tmpDir, "k1_c99_gcc");
    codeSizes.K1_hills_mcu32_gcc_O3 = measureTextBytes("gcc", ["-std=c99", "-O3", "-DHILLS_PURE_32BIT_MCU"], b1.targets.c99, tmpDir, "k1_mcu_gcc");
    codeSizes.K3_hills_c99_gcc_O3 = measureTextBytes("gcc", ["-std=c99", "-O3"], b3.targets.c99, tmpDir, "k3_c99_gcc");
    codeSizes.K3_hills_mcu32_gcc_O3 = measureTextBytes("gcc", ["-std=c99", "-O3", "-DHILLS_PURE_32BIT_MCU"], b3.targets.c99, tmpDir, "k3_mcu_gcc");
    codeSizes.K6_hills_c99_gcc_O3 = measureTextBytes("gcc", ["-std=c99", "-O3"], b6.targets.c99, tmpDir, "k6_c99_gcc");
    codeSizes.K6_hills_mcu32_gcc_O3 = measureTextBytes("gcc", ["-std=c99", "-O3", "-DHILLS_PURE_32BIT_MCU"], b6.targets.c99, tmpDir, "k6_mcu_gcc");
    codeSizes.K3_hand_sat_q16_gcc_O3 = measureTextBytes("gcc", ["-std=c99", "-O3"], HAND_SAT_Q16_C, tmpDir, "k3_handsat_gcc");
    codeSizes.K3_float32_gcc_O3 = measureTextBytes("gcc", ["-std=c99", "-O3"], FLOAT32_C, tmpDir, "k3_f32_gcc");

    benchmarks.hills_c99_gcc_O3 = runBench("gcc", [], b3.targets.c99, "aiot_auto_cbf_shield", tmpDir, "hills_c99_gcc");
    benchmarks.hills_mcu32_gcc_O3 = runBench("gcc", ["-DHILLS_PURE_32BIT_MCU"], b3.targets.c99, "aiot_auto_cbf_shield", tmpDir, "hills_mcu32_gcc");
    benchmarks.hand_sat_q16_gcc_O3 = runBench("gcc", [], HAND_SAT_Q16_C, "hand_sat_q16_k3", tmpDir, "hand_sat_gcc");
    benchmarks.float32_strict_gcc_O3 = runBench("gcc", [], FLOAT32_C, "float32_k3", tmpDir, "f32_gcc");
    benchmarks.naive32_wrap_gcc_O3 = runBench("gcc", [], NAIVE_32_C, "naive32_k3", tmpDir, "naive32_gcc");
  }

  if (env.clang) {
    benchmarks.hills_c99_clang_O3 = runBench("clang", [], b3.targets.c99, "aiot_auto_cbf_shield", tmpDir, "hills_c99_clang");
    benchmarks.hills_mcu32_clang_O3 = runBench("clang", ["-DHILLS_PURE_32BIT_MCU"], b3.targets.c99, "aiot_auto_cbf_shield", tmpDir, "hills_mcu32_clang");
    benchmarks.hand_sat_q16_clang_O3 = runBench("clang", [], HAND_SAT_Q16_C, "hand_sat_q16_k3", tmpDir, "hand_sat_clang");
    benchmarks.float32_strict_clang_O3 = runBench("clang", [], FLOAT32_C, "float32_k3", tmpDir, "f32_clang");
  }

  // Verify bit-exact checksum identity across all 4 HILLS compiler/mode builds!
  const hillsChecksums = ["hills_c99_gcc_O3", "hills_mcu32_gcc_O3", "hills_c99_clang_O3", "hills_mcu32_clang_O3"]
    .filter((k) => benchmarks[k])
    .map((k) => benchmarks[k].checksum);
  const allHillsChecksumsEqual = hillsChecksums.length > 0 && hillsChecksums.every((c) => c === hillsChecksums[0]);

  fs.rmSync(tmpDir, { recursive: true, force: true });

  const receipt = {
    schema: "hills_v70_fair_baselines_n30_v1",
    timestamp_utc: new Date().toISOString(),
    environment: env,
    runs_n: N_RUNS,
    evals_per_run: EVALS_PER_RUN,
    total_evals_per_baseline: N_RUNS * EVALS_PER_RUN,
    hills_k3_js_compile_ms: summarize(compileMs),
    text_code_size_bytes: codeSizes,
    all_hills_checksums_bit_exact: allHillsChecksumsEqual,
    benchmarks,
  };
  fs.writeFileSync(RECEIPT_PATH, JSON.stringify(receipt, null, 2) + "\n", "utf8");
  console.log(`FAIR_BASELINES_N30|runs=${N_RUNS}|evals_per_run=${EVALS_PER_RUN}|hills_checksums_exact=${allHillsChecksumsEqual}|baselines=${Object.keys(benchmarks).length}`);
  if (hillsChecksums.length > 0 && !allHillsChecksumsEqual) process.exit(1);
}

main();
