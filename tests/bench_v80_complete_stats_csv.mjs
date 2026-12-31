#!/usr/bin/env node
/**
 * HILLS v8.0 — Complete Statistical Benchmark Suite (K1-K6 + K3 5-Baseline, n = 30, Raw CSVs).
 *
 * Fixes both v7.0 statistical/benchmark issues:
 *   1. Uses `rawIr.num_outputs > 1` + `projectSingleOutputIr(rawIr, 0)` so ALL 6 production
 *      kernels (K1-K6, including multi-output K2/K4/K5 lane 0) run real non-stub C99 code.
 *   2. Saves every single per-run measurement to reproducible CSVs:
 *        - datasets_v8/k3_baselines_n30_raw.csv
 *        - datasets_v8/all6_kernels_n30_raw.csv
 *   3. Reports TWO distinct, internally consistent 95% confidence intervals:
 *        - Median with IQR [Q1, Q3] and exact non-parametric order-statistic 95% CI for the Median
 *          (for n=30, sorted indices [9, 20] give exact Binomial(30, 0.5) coverage = 95.72% >= 95%,
 *           and ALWAYS brackets the median).
 *        - Mean +/- SD with two-tailed Student-t 95% CI for the Mean (t_{0.975,29} = 2.04523,
 *          and ALWAYS brackets the mean).
 *
 * Writes receipt to proofs/hills_v80_benchmark_receipt.json.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  parseSurfaceToCanonicalIr,
  projectSingleOutputIr,
  emitC99,
} from "../src/hills_narrow_waist.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "datasets_v8");
const RECEIPT_PATH = path.join(ROOT, "proofs", "hills_v80_benchmark_receipt.json");

const N_RUNS = 30;
const K3_EVALS = 500000;
const ALL6_EVALS = 250000;
const T_CRIT_95_DF29 = 2.04523;

const KERNEL_FILES = [
  { id: "K1", file: "artifacts_v64/hills/K1_hills_grade_1000.hills" },
  { id: "K2", file: "artifacts_v64/hills/K2_iot_kalman_anomaly_2out.hills" },
  { id: "K3", file: "artifacts_v64/hills/K3_aiot_auto_cbf_shield.hills" },
  { id: "K4", file: "artifacts_v64/hills/K4_robot_foc_cbf_3out.hills" },
  { id: "K5", file: "artifacts_v64/hills/K5_ev_bms_traction_cbf_3out.hills" },
  { id: "K6", file: "artifacts_v64/hills/K6_aero_pdg_glideslope.hills" },
];

function summarizeV8(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const n = s.length;
  const mean = s.reduce((a, b) => a + b, 0) / n;
  const median = n % 2 === 1 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  const q1 = s[Math.floor((n - 1) * 0.25)];
  const q3 = s[Math.floor((n - 1) * 0.75)];
  const std = Math.sqrt(s.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (n - 1));
  const halfMean = T_CRIT_95_DF29 * (std / Math.sqrt(n));
  // Exact order-statistic 95% CI for median at n=30: indices 9 and 20 (1-based 10th & 21st; P = 95.72%)
  const medLo = n === 30 ? s[9] : s[0];
  const medHi = n === 30 ? s[20] : s[n - 1];
  return {
    n,
    median: +median.toFixed(4),
    q1: +q1.toFixed(4),
    q3: +q3.toFixed(4),
    median_ci95_lo: +medLo.toFixed(4),
    median_ci95_hi: +medHi.toFixed(4),
    mean: +mean.toFixed(4),
    std: +std.toFixed(4),
    mean_ci95_lo: +(mean - halfMean).toFixed(4),
    mean_ci95_hi: +(mean + halfMean).toFixed(4),
    min: +s[0].toFixed(4),
    max: +s[n - 1].toFixed(4),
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
  execFileSync(compiler, ["-std=c99", "-O3", ...flags, "-c", cPath, "-o", oPath], { stdio: "pipe" });
  const lines = execFileSync("size", [oPath], { encoding: "utf8" }).trim().split(/\r?\n/);
  return lines.length >= 2 ? Number(lines[1].trim().split(/\s+/)[0]) : -1;
}

function runTimedC(compiler, extraFlags, srcCode, fnName, arity, evals, tmpDir, tag) {
  const allocs = Array.from({ length: arity }, (_, i) => `int32_t *a${i} = (int32_t *)malloc((size_t)evals * sizeof(int32_t));`).join("\n  ");
  const fills = Array.from({ length: arity }, (_, i) => `a${i}[i] = next_i32();`).join(" ");
  const calls = Array.from({ length: arity }, (_, i) => `a${i}[i]`).join(", ");
  const frees = Array.from({ length: arity }, (_, i) => `free(a${i});`).join(" ");
  const driver = `
${srcCode}
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
static uint32_t xs_state = 0x80B34C41u;
static inline int32_t next_i32(void) {
  uint32_t x = xs_state; x ^= x << 13; x ^= x >> 17; x ^= x << 5; xs_state = x; return (int32_t)x;
}
int main(int argc, char **argv) {
  int runs = argc > 1 ? atoi(argv[1]) : 30;
  int evals = argc > 2 ? atoi(argv[2]) : 250000;
  ${allocs}
  for (int i = 0; i < evals; ++i) { ${fills} }
  volatile int32_t sink = 0;
  int32_t acc = 0;
  for (int i = 0; i < 10000; ++i) acc ^= ${fnName}(${calls});
  sink = acc;
  for (int r = 0; r < runs; ++r) {
    struct timespec t0, t1;
    clock_gettime(CLOCK_MONOTONIC, &t0);
    int32_t cs = 0;
    for (int i = 0; i < evals; ++i) cs ^= ${fnName}(${calls});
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
  execFileSync(compiler, ["-std=c99", "-D_POSIX_C_SOURCE=199309L", "-O3", ...extraFlags, cPath, "-lm", "-o", binPath], { stdio: "pipe" });
  const out = execFileSync(binPath, [String(N_RUNS), String(evals)], { encoding: "utf8" });
  const rawNs = [];
  let checksum = 0;
  for (const line of out.trim().split(/\r?\n/)) {
    const [nsStr, csStr] = line.trim().split(/\s+/);
    rawNs.push(Number(nsStr));
    checksum = Number(csStr) | 0;
  }
  return { rawNs, stats: summarizeV8(rawNs), checksum };
}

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

function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hills_v80_bench_"));

  const env = {
    os: `${os.platform()} ${os.release()} ${os.arch()}`,
    cpu: os.cpus()[0]?.model || "unknown",
    cpu_cores: os.cpus().length,
    node: process.version,
    gcc: cmdLine("gcc"),
    clang: cmdLine("clang"),
  };

  // 1. All 6 Kernels (K1-K6) n=30
  const all6Csv = ["kernel,config,run_idx,ns_per_eval,checksum"];
  const all6Results = [];
  let all6Exact = true;

  for (const kf of KERNEL_FILES) {
    const src = fs.readFileSync(path.join(ROOT, kf.file), "utf8");
    const { ir: rawIr } = parseSurfaceToCanonicalIr(src, "hills");
    const ir = (rawIr.num_outputs && rawIr.num_outputs > 1) ? projectSingleOutputIr(rawIr, 0) : rawIr;
    const cCode = emitC99(ir);
    const arity = ir.params.length;

    const rGccC99 = runTimedC("gcc", [], cCode, ir.name, arity, ALL6_EVALS, tmpDir, `${kf.id}_gcc_c99`);
    const rGccMcu = runTimedC("gcc", ["-DHILLS_PURE_32BIT_MCU"], cCode, ir.name, arity, ALL6_EVALS, tmpDir, `${kf.id}_gcc_mcu`);
    const rClgC99 = runTimedC("clang", [], cCode, ir.name, arity, ALL6_EVALS, tmpDir, `${kf.id}_clg_c99`);
    const rClgMcu = runTimedC("clang", ["-DHILLS_PURE_32BIT_MCU"], cCode, ir.name, arity, ALL6_EVALS, tmpDir, `${kf.id}_clg_mcu`);

    for (const [cfg, obj] of [["gcc_c99_O3", rGccC99], ["gcc_mcu32_O3", rGccMcu], ["clang_c99_O3", rClgC99], ["clang_mcu32_O3", rClgMcu]]) {
      obj.rawNs.forEach((v, idx) => all6Csv.push(`${kf.id},${cfg},${idx + 1},${v.toFixed(6)},${obj.checksum}`));
    }

    const cs = [rGccC99.checksum, rGccMcu.checksum, rClgC99.checksum, rClgMcu.checksum];
    const exact = cs.every((v) => v === cs[0]);
    if (!exact) all6Exact = false;

    const entry = {
      id: kf.id,
      name: ir.name,
      num_outputs_source: rawIr.num_outputs || 1,
      projected_lane: (rawIr.num_outputs && rawIr.num_outputs > 1) ? 0 : null,
      text_bytes_gcc_c99: measureTextBytes("gcc", [], cCode, tmpDir, `${kf.id}_c99`),
      text_bytes_gcc_mcu32: measureTextBytes("gcc", ["-DHILLS_PURE_32BIT_MCU"], cCode, tmpDir, `${kf.id}_mcu`),
      gcc_c99_O3: { ...rGccC99.stats, checksum: rGccC99.checksum },
      gcc_mcu32_O3: { ...rGccMcu.stats, checksum: rGccMcu.checksum },
      clang_c99_O3: { ...rClgC99.stats, checksum: rClgC99.checksum },
      clang_mcu32_O3: { ...rClgMcu.stats, checksum: rClgMcu.checksum },
      all_4_builds_bit_exact: exact,
    };
    all6Results.push(entry);
    console.log(`${kf.id}: gcc=${entry.gcc_c99_O3.median}ns [${entry.gcc_c99_O3.median_ci95_lo},${entry.gcc_c99_O3.median_ci95_hi}] | mcu=${entry.gcc_mcu32_O3.median}ns | text=${entry.text_bytes_gcc_c99}B | exact=${exact}`);
  }
  fs.writeFileSync(path.join(DATA_DIR, "all6_kernels_n30_raw.csv"), all6Csv.join("\n") + "\n", "utf8");

  // 2. K3 Fair Baselines n=30 (GCC & Clang -O3)
  const k3Src = fs.readFileSync(path.join(ROOT, "artifacts_v64/hills/K3_aiot_auto_cbf_shield.hills"), "utf8");
  const { ir: k3Ir } = parseSurfaceToCanonicalIr(k3Src, "hills");
  const k3C = emitC99(k3Ir);
  const k3Csv = ["baseline,run_idx,ns_per_eval,checksum"];
  const k3Baselines = {};
  const specs = [
    ["hills_c99_gcc_O3", "gcc", [], k3C, "aiot_auto_cbf_shield"],
    ["hills_mcu32_gcc_O3", "gcc", ["-DHILLS_PURE_32BIT_MCU"], k3C, "aiot_auto_cbf_shield"],
    ["hand_sat_q16_gcc_O3", "gcc", [], HAND_SAT_Q16_C, "hand_sat_q16_k3"],
    ["float32_strict_gcc_O3", "gcc", [], FLOAT32_C, "float32_k3"],
    ["hills_c99_clang_O3", "clang", [], k3C, "aiot_auto_cbf_shield"],
    ["hills_mcu32_clang_O3", "clang", ["-DHILLS_PURE_32BIT_MCU"], k3C, "aiot_auto_cbf_shield"],
    ["hand_sat_q16_clang_O3", "clang", [], HAND_SAT_Q16_C, "hand_sat_q16_k3"],
    ["float32_strict_clang_O3", "clang", [], FLOAT32_C, "float32_k3"],
  ];
  for (const [name, cc, flags, code, fn] of specs) {
    const res = runTimedC(cc, flags, code, fn, 5, K3_EVALS, tmpDir, `k3_${name}`);
    res.rawNs.forEach((v, idx) => k3Csv.push(`${name},${idx + 1},${v.toFixed(6)},${res.checksum}`));
    k3Baselines[name] = { ...res.stats, checksum: res.checksum };
  }
  fs.writeFileSync(path.join(DATA_DIR, "k3_baselines_n30_raw.csv"), k3Csv.join("\n") + "\n", "utf8");

  fs.rmSync(tmpDir, { recursive: true, force: true });

  const receipt = {
    schema: "hills_v80_benchmark_v1",
    timestamp_utc: new Date().toISOString(),
    environment: env,
    runs_n: N_RUNS,
    k3_evals_per_run: K3_EVALS,
    all6_evals_per_run: ALL6_EVALS,
    statistical_note: "Median reported with exact non-parametric order-statistic 95% CI [x_(10), x_(21)] (95.72% coverage); Mean reported separately with Student-t 95% CI (t=2.04523, df=29).",
    all_6_kernels_bit_exact: all6Exact,
    all6_kernels: all6Results,
    k3_baselines: k3Baselines,
  };
  fs.writeFileSync(RECEIPT_PATH, JSON.stringify(receipt, null, 2) + "\n", "utf8");
  console.log(`V80_BENCH_DONE|all6_exact=${all6Exact}|csvs=2`);
  if (!all6Exact) process.exit(1);
}

main();
