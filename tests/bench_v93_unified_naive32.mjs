#!/usr/bin/env node
/**
 * HILLS v9.3 (Task 4) — Unified Single-Host Linux Fair Baselines (GCC 15 + Clang 21) + naive32.
 *
 * Compiles via Docker containers `gcc:15` and `silkeh/clang:21` (same host kernel/CPU) so
 * compiler versions match Table III (GCC 15.x / Clang 21.x), and runs ALL SIX kernels (K1--K6)
 * x 5 baselines {hills_c99, hills_mcu32, hand_sat_q16, naive32, float32}
 * x 2 compilers {GCC 15, Clang 21} x n = 30 x 500,000 evals ON ONE SINGLE HOST.
 *
 * Computes both untimed 32-bit FNV-1a and timed XOR checksums + dual 95% CIs (Order-Stat Median,
 * Student-t Mean) for every configuration, unifying Table III and Table IV.
 *
 * Outputs:
 *   proofs/hills_v93_unified_fair_all6_receipt.json
 *   datasets_v93/unified_fair_all6_n30_raw.csv
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { compileNarrowWaistV62 } from "../src/hills_narrow_waist.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const N_RUNS = 30;
const EVALS = 500000;
const T95 = 2.04523;

const KERNELS = [
  { id: "K1", file: "artifacts_v64/hills/K1_hills_grade_1000.hills", hs: "hand_sat_k1", n32: "naive32_k1", f32: "float32_k1" },
  { id: "K2", file: "artifacts_v64/hills/K2_iot_kalman_anomaly_2out.hills", hs: "hand_sat_k2", n32: "naive32_k2", f32: "float32_k2" },
  { id: "K3", file: "artifacts_v64/hills/K3_aiot_auto_cbf_shield.hills", hs: "hand_sat_k3", n32: "naive32_k3", f32: "float32_k3" },
  { id: "K4", file: "artifacts_v64/hills/K4_robot_foc_cbf_3out.hills", hs: "hand_sat_k4", n32: "naive32_k4", f32: "float32_k4" },
  { id: "K5", file: "artifacts_v64/hills/K5_ev_bms_traction_cbf_3out.hills", hs: "hand_sat_k5", n32: "naive32_k5", f32: "float32_k5" },
  { id: "K6", file: "artifacts_v64/hills/K6_aero_pdg_glideslope.hills", hs: "hand_sat_k6", n32: "naive32_k6", f32: "float32_k6" },
];

const HAND_C = String.raw`
#include <stdint.h>
static inline int32_t hs_sat(int64_t v) {
  return v > 2147483647LL ? 2147483647 : (v < (-2147483647LL - 1LL) ? (-2147483647 - 1) : (int32_t)v);
}
static inline int32_t hs_add(int32_t a, int32_t b) { return hs_sat((int64_t)a + (int64_t)b); }
static inline int32_t hs_sub(int32_t a, int32_t b) { return hs_sat((int64_t)a - (int64_t)b); }
static inline int32_t hs_abs32(int32_t x) { return x == (-2147483647 - 1) ? 2147483647 : (x < 0 ? -x : x); }
static inline int32_t hs_clamp(int32_t x, int32_t lo, int32_t hi) { return x < lo ? lo : (x > hi ? hi : x); }
static inline int32_t hs_mul(int32_t a, int32_t b) {
  int64_t p = (int64_t)a * (int64_t)b;
  int64_t q0 = p / 65536;
  int64_t r = p % 65536;
  if (r < 0) { r += 65536; q0 -= 1; }
  int64_t q = q0 + ((r > 32768 || (r == 32768 && (q0 & 1))) ? 1 : 0);
  return hs_sat(q);
}
static inline int32_t hs_div(int32_t a, int32_t b) {
  if (b == 0) return a > 0 ? 2147483647 : (a < 0 ? (-2147483647 - 1) : 0);
  int64_t q = ((int64_t)a * 65536LL) / (int64_t)b;
  return hs_sat(q);
}
static inline int32_t hs_sqrt(int32_t x) {
  if (x <= 0) return 0;
  uint64_t n = ((uint64_t)(uint32_t)x) << 16, r = 0, bit = 1ULL << 46;
  while (bit > n) bit >>= 2;
  while (bit != 0) {
    if (n >= r + bit) { n -= r + bit; r = (r >> 1) + bit; } else { r >>= 1; }
    bit >>= 2;
  }
  return (int32_t)r;
}
static inline int32_t hs_sdot4(int32_t a, int32_t b) {
  uint32_t ua = (uint32_t)a, ub = (uint32_t)b;
  int32_t d = 0;
  for (int k = 0; k < 4; ++k)
    d += (int32_t)(int8_t)((ua >> (k * 8)) & 0xFFu) * (int32_t)(int8_t)((ub >> (k * 8)) & 0xFFu);
  return d;
}
static int32_t hand_sat_k1(int32_t hard_fails, int32_t deduct_i8x4, int32_t weights_i8x4, int32_t scale_q16) {
  int32_t pos_pen = hs_clamp(hs_sdot4(deduct_i8x4, weights_i8x4), 0, 32767);
  int32_t scaled_q16 = hs_mul((int32_t)((uint32_t)pos_pen << 16), hs_clamp(scale_q16, 0, 262144));
  int32_t total_deduct = hs_clamp(scaled_q16 >> 16, 0, 1000);
  return hard_fails > 0 ? 0 : (1000 - total_deduct);
}
static int32_t hand_sat_k2(int32_t raw_sample_q16, int32_t prev_est_q16, int32_t gain_q16, int32_t thresh_q16) {
  (void)thresh_q16;
  int32_t k = hs_clamp(gain_q16, 1024, 65536);
  return hs_add(prev_est_q16, hs_mul(k, hs_sub(raw_sample_q16, prev_est_q16)));
}
static int32_t hand_sat_k3(int32_t feat_i8x4, int32_t w_i8x4, int32_t speed_q16, int32_t dist_q16, int32_t iq_q16) {
  int32_t cmd = hs_clamp((int32_t)((uint32_t)hs_sdot4(feat_i8x4, w_i8x4) << 6), -327680, 327680);
  int32_t v = hs_clamp(speed_q16, 0, 2621440);
  int32_t d_stop = hs_add(hs_mul(v, v) >> 1, v >> 1);
  int32_t iq = hs_clamp(iq_q16, -327680, 327680);
  int32_t mag = hs_sqrt(hs_add(hs_mul(cmd, cmd), hs_mul(iq, iq)));
  int32_t safe = (mag > 327680) ? hs_div(hs_mul(cmd, 327680), hs_clamp(mag, 65536, 2147483647)) : cmd;
  return dist_q16 <= d_stop ? -327680 : safe;
}
static int32_t hand_sat_k4(int32_t feat_d, int32_t feat_q, int32_t w_i8x4, int32_t speed_q16, int32_t dist_q16) {
  int32_t ud = hs_clamp((int32_t)((uint32_t)hs_sdot4(feat_d, w_i8x4) << 6), -327680, 327680);
  int32_t uq = hs_clamp((int32_t)((uint32_t)hs_sdot4(feat_q, w_i8x4) << 6), -327680, 327680);
  int32_t v = hs_clamp(speed_q16, 0, 2621440);
  int32_t d_stop = hs_add(hs_mul(v, v) >> 1, v >> 1);
  int32_t mag = hs_sqrt(hs_add(hs_mul(ud, ud), hs_mul(uq, uq)));
  int32_t scale = (mag > 327680) ? hs_div(327680, hs_clamp(mag, 65536, 2147483647)) : 65536;
  return dist_q16 <= d_stop ? 0 : hs_mul(ud, scale);
}
static int32_t hand_sat_k5(int32_t adas_i8x4, int32_t w_i8x4, int32_t speed_q16, int32_t dist_q16, int32_t bms_regen_cap_q16) {
  int32_t req = hs_clamp((int32_t)((uint32_t)hs_sdot4(adas_i8x4, w_i8x4) << 6), -327680, 327680);
  int32_t regen_lim = hs_clamp(bms_regen_cap_q16, 0, 327680);
  int32_t v = hs_clamp(speed_q16, 0, 3276800);
  int32_t d_stop = hs_add(hs_mul(v, v) >> 1, v >> 1);
  int32_t desired = (dist_q16 <= d_stop) ? -327680 : req;
  return hs_clamp(desired, -regen_lim, 327680);
}
static int32_t hand_sat_k6(int32_t alt_q16, int32_t vz_q16, int32_t horiz_q16, int32_t thrust_cmd_q16) {
  int32_t h_abs = hs_clamp(hs_abs32(horiz_q16), 0, 6553600);
  int32_t alt_floor = hs_mul(h_abs, 39322);
  int32_t v_down = hs_clamp((int32_t)(0u - (uint32_t)vz_q16), 0, 1966080);
  int32_t brake = hs_add(65536, hs_mul(v_down, v_down) >> 2);
  int32_t base = hs_clamp(thrust_cmd_q16, 32768, 327680);
  int32_t guided = (brake > base) ? hs_clamp(brake, 32768, 327680) : base;
  int32_t cone = hs_clamp(alt_q16, 0, 13107200) < alt_floor;
  return cone ? 327680 : guided;
}
`;

/* Unprotected naive 32-bit wrapping Q16.16 ("without HILLS" failure mode) */
const NAIVE32_C = String.raw`
#include <stdint.h>
static inline int32_t n_clamp(int32_t x, int32_t lo, int32_t hi) { return x < lo ? lo : (x > hi ? hi : x); }
static inline int32_t n_mul(int32_t a, int32_t b) { return (int32_t)((int32_t)((uint32_t)a * (uint32_t)b) >> 16); }
static inline int32_t n_div(int32_t a, int32_t b) { return b == 0 ? 0 : (int32_t)(((int32_t)((uint32_t)a << 16)) / b); }
static inline int32_t n_sqrt(int32_t x) {
  if (x <= 0) return 0;
  uint32_t n = (uint32_t)x << 16, r = 0, bit = 1u << 30;
  while (bit > n) bit >>= 2;
  while (bit != 0) { if (n >= r + bit) { n -= r + bit; r = (r >> 1) + bit; } else r >>= 1; bit >>= 2; }
  return (int32_t)r;
}
static inline int32_t n_sdot4(int32_t a, int32_t b) {
  uint32_t ua = (uint32_t)a, ub = (uint32_t)b;
  int32_t d = 0;
  for (int k = 0; k < 4; ++k)
    d += (int32_t)(int8_t)((ua >> (k * 8)) & 0xFFu) * (int32_t)(int8_t)((ub >> (k * 8)) & 0xFFu);
  return d;
}
static int32_t naive32_k1(int32_t hard_fails, int32_t deduct_i8x4, int32_t weights_i8x4, int32_t scale_q16) {
  int32_t pos = n_clamp(n_sdot4(deduct_i8x4, weights_i8x4), 0, 32767);
  int32_t scaled = n_mul((int32_t)((uint32_t)pos << 16), n_clamp(scale_q16, 0, 262144));
  int32_t total = n_clamp(scaled >> 16, 0, 1000);
  return hard_fails > 0 ? 0 : (1000 - total);
}
static int32_t naive32_k2(int32_t raw_sample_q16, int32_t prev_est_q16, int32_t gain_q16, int32_t thresh_q16) {
  (void)thresh_q16;
  int32_t k = n_clamp(gain_q16, 1024, 65536);
  int32_t innov = (int32_t)((uint32_t)raw_sample_q16 - (uint32_t)prev_est_q16);
  return (int32_t)((uint32_t)prev_est_q16 + (uint32_t)n_mul(k, innov));
}
static int32_t naive32_k3(int32_t feat_i8x4, int32_t w_i8x4, int32_t speed_q16, int32_t dist_q16, int32_t iq_q16) {
  int32_t cmd = n_clamp((int32_t)((uint32_t)n_sdot4(feat_i8x4, w_i8x4) << 6), -327680, 327680);
  int32_t v = n_clamp(speed_q16, 0, 2621440);
  int32_t d_stop = (int32_t)((uint32_t)(n_mul(v, v) >> 1) + (uint32_t)(v >> 1));
  int32_t iq = n_clamp(iq_q16, -327680, 327680);
  int32_t mag = n_sqrt((int32_t)((uint32_t)n_mul(cmd, cmd) + (uint32_t)n_mul(iq, iq)));
  int32_t safe = (mag > 327680) ? n_div(n_mul(cmd, 327680), n_clamp(mag, 65536, 2147483647)) : cmd;
  return dist_q16 <= d_stop ? -327680 : safe;
}
static int32_t naive32_k4(int32_t feat_d, int32_t feat_q, int32_t w_i8x4, int32_t speed_q16, int32_t dist_q16) {
  int32_t ud = n_clamp((int32_t)((uint32_t)n_sdot4(feat_d, w_i8x4) << 6), -327680, 327680);
  int32_t uq = n_clamp((int32_t)((uint32_t)n_sdot4(feat_q, w_i8x4) << 6), -327680, 327680);
  int32_t v = n_clamp(speed_q16, 0, 2621440);
  int32_t d_stop = (int32_t)((uint32_t)(n_mul(v, v) >> 1) + (uint32_t)(v >> 1));
  int32_t mag = n_sqrt((int32_t)((uint32_t)n_mul(ud, ud) + (uint32_t)n_mul(uq, uq)));
  int32_t scale = (mag > 327680) ? n_div(327680, n_clamp(mag, 65536, 2147483647)) : 65536;
  return dist_q16 <= d_stop ? 0 : n_mul(ud, scale);
}
static int32_t naive32_k5(int32_t adas_i8x4, int32_t w_i8x4, int32_t speed_q16, int32_t dist_q16, int32_t bms_regen_cap_q16) {
  int32_t req = n_clamp((int32_t)((uint32_t)n_sdot4(adas_i8x4, w_i8x4) << 6), -327680, 327680);
  int32_t regen_lim = n_clamp(bms_regen_cap_q16, 0, 327680);
  int32_t v = n_clamp(speed_q16, 0, 3276800);
  int32_t d_stop = (int32_t)((uint32_t)(n_mul(v, v) >> 1) + (uint32_t)(v >> 1));
  int32_t desired = (dist_q16 <= d_stop) ? -327680 : req;
  return n_clamp(desired, -regen_lim, 327680);
}
static int32_t naive32_k6(int32_t alt_q16, int32_t vz_q16, int32_t horiz_q16, int32_t thrust_cmd_q16) {
  int32_t h_abs = n_clamp(horiz_q16 < 0 ? (int32_t)(0u - (uint32_t)horiz_q16) : horiz_q16, 0, 6553600);
  int32_t alt_floor = n_mul(h_abs, 39322);
  int32_t v_down = n_clamp((int32_t)(0u - (uint32_t)vz_q16), 0, 1966080);
  int32_t brake = (int32_t)(65536u + (uint32_t)(n_mul(v_down, v_down) >> 2));
  int32_t base = n_clamp(thrust_cmd_q16, 32768, 327680);
  int32_t guided = (brake > base) ? n_clamp(brake, 32768, 327680) : base;
  int32_t cone = n_clamp(alt_q16, 0, 13107200) < alt_floor;
  return cone ? 327680 : guided;
}
`;

const FLOAT_C = String.raw`
#include <stdint.h>
#include <math.h>
static inline float fc(float x, float lo, float hi) { return x < lo ? lo : (x > hi ? hi : x); }
static inline int32_t f_dot4(int32_t a, int32_t b) {
  uint32_t ua = (uint32_t)a, ub = (uint32_t)b;
  int32_t d = 0;
  for (int k = 0; k < 4; ++k)
    d += (int32_t)(int8_t)((ua >> (k * 8)) & 0xFFu) * (int32_t)(int8_t)((ub >> (k * 8)) & 0xFFu);
  return d;
}
static inline float f_abs(float x) { return x < 0.0f ? -x : x; }
static int32_t float32_k1(int32_t hard_fails, int32_t deduct_i8x4, int32_t weights_i8x4, int32_t scale_q16) {
  float pos = fc((float)f_dot4(deduct_i8x4, weights_i8x4), 0.0f, 32767.0f);
  float scale = fc((float)scale_q16 / 65536.0f, 0.0f, 4.0f);
  float total = fc(pos * scale, 0.0f, 1000.0f);
  return hard_fails > 0 ? 0 : (int32_t)lrintf(1000.0f - total);
}
static int32_t float32_k2(int32_t raw_sample_q16, int32_t prev_est_q16, int32_t gain_q16, int32_t thresh_q16) {
  (void)thresh_q16;
  float raw = (float)raw_sample_q16 / 65536.0f, prev = (float)prev_est_q16 / 65536.0f;
  float k = fc((float)gain_q16 / 65536.0f, 1024.0f / 65536.0f, 1.0f);
  return (int32_t)lrintf((prev + k * (raw - prev)) * 65536.0f);
}
static int32_t float32_k3(int32_t feat_i8x4, int32_t w_i8x4, int32_t speed_q16, int32_t dist_q16, int32_t iq_q16) {
  float cmd = fc((float)f_dot4(feat_i8x4, w_i8x4) * 64.0f / 65536.0f, -5.0f, 5.0f);
  float v = fc((float)speed_q16 / 65536.0f, 0.0f, 40.0f);
  float d_stop = 0.5f * v * v + 0.5f * v;
  float iq = fc((float)iq_q16 / 65536.0f, -5.0f, 5.0f);
  float mag = sqrtf(cmd * cmd + iq * iq);
  float safe = (mag > 5.0f) ? ((cmd * 5.0f) / (mag < 1.0f ? 1.0f : mag)) : cmd;
  float dist = (float)dist_q16 / 65536.0f;
  return (int32_t)lrintf(((dist <= d_stop) ? -5.0f : safe) * 65536.0f);
}
static int32_t float32_k4(int32_t feat_d, int32_t feat_q, int32_t w_i8x4, int32_t speed_q16, int32_t dist_q16) {
  float ud = fc((float)f_dot4(feat_d, w_i8x4) * 64.0f / 65536.0f, -5.0f, 5.0f);
  float uq = fc((float)f_dot4(feat_q, w_i8x4) * 64.0f / 65536.0f, -5.0f, 5.0f);
  float v = fc((float)speed_q16 / 65536.0f, 0.0f, 40.0f);
  float d_stop = 0.5f * v * v + 0.5f * v;
  float mag = sqrtf(ud * ud + uq * uq);
  float scale = (mag > 5.0f) ? (5.0f / (mag < 1.0f ? 1.0f : mag)) : 1.0f;
  float dist = (float)dist_q16 / 65536.0f;
  return (int32_t)lrintf(((dist <= d_stop) ? 0.0f : ud * scale) * 65536.0f);
}
static int32_t float32_k5(int32_t adas_i8x4, int32_t w_i8x4, int32_t speed_q16, int32_t dist_q16, int32_t bms_regen_cap_q16) {
  float req = fc((float)f_dot4(adas_i8x4, w_i8x4) * 64.0f / 65536.0f, -5.0f, 5.0f);
  float regen = fc((float)bms_regen_cap_q16 / 65536.0f, 0.0f, 5.0f);
  float v = fc((float)speed_q16 / 65536.0f, 0.0f, 50.0f);
  float d_stop = 0.5f * v * v + 0.5f * v;
  float dist = (float)dist_q16 / 65536.0f;
  float desired = (dist <= d_stop) ? -5.0f : req;
  return (int32_t)lrintf(fc(desired, -regen, 5.0f) * 65536.0f);
}
static int32_t float32_k6(int32_t alt_q16, int32_t vz_q16, int32_t horiz_q16, int32_t thrust_cmd_q16) {
  float h_abs = fc(f_abs((float)horiz_q16 / 65536.0f), 0.0f, 100.0f);
  float alt_floor = h_abs * (39322.0f / 65536.0f);
  float v_down = fc(-(float)vz_q16 / 65536.0f, 0.0f, 30.0f);
  float brake = 1.0f + (v_down * v_down) / 4.0f;
  float base = fc((float)thrust_cmd_q16 / 65536.0f, 0.5f, 5.0f);
  float guided = (brake > base) ? fc(brake, 0.5f, 5.0f) : base;
  float cone = fc((float)alt_q16 / 65536.0f, 0.0f, 200.0f) < alt_floor;
  return (int32_t)lrintf((cone ? 5.0f : guided) * 65536.0f);
}
`;

function summarize(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  const mean = s.reduce((a, b) => a + b, 0) / n;
  const median = n % 2 === 1 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  const sd = Math.sqrt(s.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (n - 1));
  const half = T95 * sd / Math.sqrt(n);
  return {
    n, median: +median.toFixed(4), median_ci95: [+s[9].toFixed(4), +s[20].toFixed(4)],
    mean: +mean.toFixed(4), sd: +sd.toFixed(4), mean_ci95: [+(mean - half).toFixed(4), +(mean + half).toFixed(4)],
    min: +s[0].toFixed(4), max: +s[n - 1].toFixed(4),
  };
}

function driverFor(fnName, arity) {
  const allocs = Array.from({ length: arity }, (_, i) => `int32_t *a${i} = (int32_t *)malloc((size_t)evals * sizeof(int32_t));`).join("\n  ");
  const fills = Array.from({ length: arity }, (_, i) => `a${i}[i] = next_i32();`).join(" ");
  const calls = Array.from({ length: arity }, (_, i) => `a${i}[i]`).join(", ");
  const frees = Array.from({ length: arity }, (_, i) => `free(a${i});`).join(" ");
  return `
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
static uint32_t xs_state = 0x70B34C41u;
static inline int32_t next_i32(void) {
  uint32_t x = xs_state; x ^= x << 13; x ^= x >> 17; x ^= x << 5; xs_state = x; return (int32_t)x;
}
int main(int argc, char **argv) {
  int runs = argc > 1 ? atoi(argv[1]) : 30;
  int evals = argc > 2 ? atoi(argv[2]) : 500000;
  ${allocs}
  for (int i = 0; i < evals; ++i) { ${fills} }
  volatile int32_t sink = 0;
  int32_t acc = 0;
  for (int i = 0; i < 10000; ++i) acc ^= ${fnName}(${calls});
  sink = acc;
  for (int r = 0; r < runs; ++r) {
    struct timespec t0, t1;
    clock_gettime(CLOCK_MONOTONIC, &t0);
    int32_t xsum = 0;
    for (int i = 0; i < evals; ++i) xsum ^= ${fnName}(${calls});
    clock_gettime(CLOCK_MONOTONIC, &t1);
    sink = xsum;
    uint32_t h = 2166136261u;
    for (int i = 0; i < evals; ++i) {
      uint32_t u = (uint32_t)${fnName}(${calls});
      h = (h ^ (u & 0xFFu)) * 16777619u;
      h = (h ^ ((u >> 8) & 0xFFu)) * 16777619u;
      h = (h ^ ((u >> 16) & 0xFFu)) * 16777619u;
      h = (h ^ (u >> 24)) * 16777619u;
    }
    double ns = (double)(t1.tv_sec - t0.tv_sec) * 1e9 + (double)(t1.tv_nsec - t0.tv_nsec);
    printf("%.6f %u %d\\n", ns / (double)evals, h, xsum);
  }
  ${frees}
  return 0;
}
`;
}

function runInToolchain(tc, extraFlags, fullC, fnName, arity, tmpDir, tag) {
  const cName = `b_${tag}.c`;
  const exeName = `b_${tag}`;
  fs.writeFileSync(path.join(tmpDir, cName), fullC + driverFor(fnName, arity), "utf8");
  const cFlags = ["-std=c99", "-D_POSIX_C_SOURCE=199309L", "-O3", ...extraFlags, cName, "-o", exeName, "-lm"];
  if (tc.dockerImage) {
    execFileSync("docker", ["run", "--rm", "-v", `${tmpDir}:/w`, "-w", "/w", tc.dockerImage, tc.bin, ...cFlags], { stdio: "pipe" });
    const out = execFileSync("docker", ["run", "--rm", "-v", `${tmpDir}:/w`, "-w", "/w", tc.dockerImage, `./${exeName}`, String(N_RUNS), String(EVALS)], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    return parseOut(out, tag);
  }
  execFileSync(tc.bin, cFlags, { cwd: tmpDir, stdio: "pipe" });
  const out = execFileSync(path.join(tmpDir, exeName), [String(N_RUNS), String(EVALS)], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  return parseOut(out, tag);
}

function parseOut(out, tag) {
  const ns = [], fnv = [], xs = [];
  for (const line of out.trim().split(/\r?\n/)) {
    const [a, b, c] = line.trim().split(/\s+/);
    ns.push(+a); fnv.push((+b) >>> 0); xs.push(+c | 0);
  }
  if (ns.length !== N_RUNS) throw new Error(`expected ${N_RUNS} rows for ${tag}, got ${ns.length}`);
  const fnvUnique = [...new Set(fnv)];
  return {
    stats: summarize(ns),
    fnv1a: fnvUnique.length === 1 ? fnv[0] : null,
    fnv1a_hex: fnvUnique.length === 1 ? fnv[0].toString(16).padStart(8, "0") : null,
    xor_checksum: [...new Set(xs)].length === 1 ? xs[0] : null,
    raw_ns: ns,
  };
}

function detectToolchain(bin, dockerImage) {
  try {
    const ver = execFileSync("docker", ["run", "--rm", dockerImage, bin, "--version"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).split(/\r?\n/)[0].trim();
    return { bin, dockerImage, version: ver };
  } catch {
    const ver = execFileSync(bin, ["--version"], { encoding: "utf8" }).split(/\r?\n/)[0].trim();
    return { bin, dockerImage: null, version: ver };
  }
}

function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hills_v93_t4_"));
  const gccTc = detectToolchain("gcc", "gcc:15");
  const clangTc = detectToolchain("clang", "silkeh/clang:21");
  console.log("GCC:", gccTc.version, "docker=", gccTc.dockerImage);
  console.log("CLANG:", clangTc.version, "docker=", clangTc.dockerImage);

  const kernels = [];
  const rawRows = [];
  let allFixedExact = true;

  for (const kf of KERNELS) {
    const src = fs.readFileSync(path.join(ROOT, kf.file), "utf8");
    const compiled = compileNarrowWaistV62(src, "hills");
    const lane = compiled.projected_lanes ? compiled.projected_lanes[0] : compiled;
    const ir = lane.ir;
    const hillsC = lane.targets.c99;
    const arity = ir.params.length;

    const cfg = {
      hills_c99_gcc: runInToolchain(gccTc, [], hillsC, ir.name, arity, tmpDir, `${kf.id}_hills_gcc`),
      hills_mcu32_gcc: runInToolchain(gccTc, ["-DHILLS_PURE_32BIT_MCU"], hillsC, ir.name, arity, tmpDir, `${kf.id}_mcu_gcc`),
      hand_sat_q16_gcc: runInToolchain(gccTc, [], HAND_C, kf.hs, arity, tmpDir, `${kf.id}_hs_gcc`),
      naive32_gcc: runInToolchain(gccTc, [], NAIVE32_C, kf.n32, arity, tmpDir, `${kf.id}_n32_gcc`),
      float32_gcc: runInToolchain(gccTc, ["-fno-fast-math"], FLOAT_C, kf.f32, arity, tmpDir, `${kf.id}_f32_gcc`),
      hills_c99_clang: runInToolchain(clangTc, [], hillsC, ir.name, arity, tmpDir, `${kf.id}_hills_clang`),
      hills_mcu32_clang: runInToolchain(clangTc, ["-DHILLS_PURE_32BIT_MCU"], hillsC, ir.name, arity, tmpDir, `${kf.id}_mcu_clang`),
      hand_sat_q16_clang: runInToolchain(clangTc, [], HAND_C, kf.hs, arity, tmpDir, `${kf.id}_hs_clang`),
      naive32_clang: runInToolchain(clangTc, [], NAIVE32_C, kf.n32, arity, tmpDir, `${kf.id}_n32_clang`),
      float32_clang: runInToolchain(clangTc, ["-fno-fast-math"], FLOAT_C, kf.f32, arity, tmpDir, `${kf.id}_f32_clang`),
    };

    const refFnv = cfg.hills_c99_gcc.fnv1a;
    const exact = refFnv !== null && [
      cfg.hills_c99_gcc, cfg.hills_mcu32_gcc, cfg.hand_sat_q16_gcc,
      cfg.hills_c99_clang, cfg.hills_mcu32_clang, cfg.hand_sat_q16_clang,
    ].every((c) => c.fnv1a === refFnv);
    if (!exact) allFixedExact = false;

    kernels.push({
      id: kf.id, name: ir.name, arity,
      all_6_fixed_configs_bit_exact_fnv1a: exact,
      fixed_fnv1a_hex: cfg.hills_c99_gcc.fnv1a_hex,
      naive32_diverges_from_hills: cfg.naive32_gcc.fnv1a !== refFnv,
      naive32_fnv1a_hex: cfg.naive32_gcc.fnv1a_hex,
      float32_diverges_from_hills: cfg.float32_gcc.fnv1a !== refFnv,
      float32_fnv1a_hex: cfg.float32_gcc.fnv1a_hex,
      configs: Object.fromEntries(
        Object.entries(cfg).map(([k, v]) => [k, {
          stats: v.stats, fnv1a: v.fnv1a, fnv1a_hex: v.fnv1a_hex, xor_checksum: v.xor_checksum,
        }])
      ),
    });

    for (const [name, r] of Object.entries(cfg)) {
      for (let i = 0; i < r.raw_ns.length; ++i) {
        rawRows.push([kf.id, name, i, r.raw_ns[i].toFixed(4), r.fnv1a_hex || "", r.xor_checksum === null ? "" : r.xor_checksum]);
      }
    }
    console.log(`${kf.id}: exact=${exact} fnv=${cfg.hills_c99_gcc.fnv1a_hex} naive32_div=${cfg.naive32_gcc.fnv1a !== refFnv} f32_div=${cfg.float32_gcc.fnv1a !== refFnv}`);
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
  const receipt = {
    schema: "hills_v93_unified_fair_all6_v1",
    timestamp_utc: new Date().toISOString(),
    environment: {
      os: `${os.platform()} ${os.release()} ${os.arch()}`,
      cpu: os.cpus()[0]?.model || "unknown",
      cpu_cores: os.cpus().length,
      node: process.version,
      gcc: gccTc.version,
      gcc_container: gccTc.dockerImage,
      clang: clangTc.version,
      clang_container: clangTc.dockerImage,
    },
    runs_n: N_RUNS, evals_per_run: EVALS,
    all_6_kernels_x_6_fixed_configs_bit_exact: allFixedExact,
    naive32_diverges_count: kernels.filter((k) => k.naive32_diverges_from_hills).length,
    float32_diverges_count: kernels.filter((k) => k.float32_diverges_from_hills).length,
    kernels,
  };
  fs.writeFileSync(path.join(ROOT, "proofs", "hills_v93_unified_fair_all6_receipt.json"), JSON.stringify(receipt, null, 2) + "\n", "utf8");
  const dsDir = path.join(ROOT, "datasets_v93");
  fs.mkdirSync(dsDir, { recursive: true });
  const csv = ["kernel,baseline,run_idx,ns_per_eval,fnv1a_hex,xor_checksum", ...rawRows.map((r) => r.join(","))].join("\n") + "\n";
  fs.writeFileSync(path.join(dsDir, "unified_fair_all6_n30_raw.csv"), csv, "utf8");
  console.log(`V93_UNIFIED_BENCH_DONE|exact=${allFixedExact}|naive32_div=${receipt.naive32_diverges_count}/6`);
  if (!allFixedExact) process.exit(1);
}

main();
