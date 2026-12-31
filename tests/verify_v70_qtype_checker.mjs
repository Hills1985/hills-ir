#!/usr/bin/env node
/**
 * HILLS v7.0 — Automated Verification Suite for Static Q<m,f> Fixed-Point Type Checker.
 *
 * Tests:
 *   1. Positive suite (7 real kernels: K1-K6 + game_score) -> 7/7 MUST PASS with 0 errors.
 *   2. Negative suite (12 scale-confusion / unit-mismatch kernels) -> 12/12 MUST BE REJECTED statically.
 *
 * Saves receipt to proofs/hills_v70_qtype_checker_receipt.json.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSurfaceToCanonicalIr } from "../src/hills_narrow_waist.mjs";
import { typeCheckHillsIrQFormat } from "../src/hills_qtype_checker_v70.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const RECEIPT_PATH = path.join(ROOT, "proofs", "hills_v70_qtype_checker_receipt.json");

const POSITIVE_CASES = [
  {
    id: "K1_hills_grade_1000",
    file: "artifacts_v64/hills/K1_hills_grade_1000.hills",
    types: { hard_fails: "I32", deduct_i8x4: "I8X4", weights_i8x4: "I8X4", scale_q16: "Q16" },
  },
  {
    id: "K2_iot_kalman_anomaly_2out",
    file: "artifacts_v64/hills/K2_iot_kalman_anomaly_2out.hills",
    types: { raw_sample_q16: "Q16", prev_est_q16: "Q16", gain_q16: "Q16", thresh_q16: "Q16" },
  },
  {
    id: "K3_aiot_auto_cbf_shield",
    file: "artifacts_v64/hills/K3_aiot_auto_cbf_shield.hills",
    types: { feat_i8x4: "I8X4", w_i8x4: "I8X4", speed_q16: "Q16", dist_q16: "Q16", iq_q16: "Q16" },
  },
  {
    id: "K4_robot_foc_cbf_3out",
    file: "artifacts_v64/hills/K4_robot_foc_cbf_3out.hills",
    types: { feat_d: "I8X4", feat_q: "I8X4", w_i8x4: "I8X4", speed_q16: "Q16", dist_q16: "Q16" },
  },
  {
    id: "K5_ev_bms_traction_cbf_3out",
    file: "artifacts_v64/hills/K5_ev_bms_traction_cbf_3out.hills",
    types: { adas_i8x4: "I8X4", w_i8x4: "I8X4", speed_q16: "Q16", dist_q16: "Q16", bms_regen_cap_q16: "Q16" },
  },
  {
    id: "K6_aero_pdg_glideslope",
    file: "artifacts_v64/hills/K6_aero_pdg_glideslope.hills",
    types: { alt_q16: "Q16", vz_q16: "Q16", horiz_q16: "Q16", thrust_cmd_q16: "Q16" },
  },
  {
    id: "K_game_score",
    file: "examples/skill_kernels/game_score.hills",
    types: { hits: "I32", misses: "I32", combo: "I32", time_left: "I32" },
  },
];

const NEGATIVE_CASES = [
  { id: "NEG01_q16_plus_raw_i32", src: "kernel n1(v: i32, c: i32) -> i32 { return sadd32(v, c); }", types: { v: "Q16", c: "I32" } },
  { id: "NEG02_q16_raw_mul", src: "kernel n2(a: i32, b: i32) -> i32 { return (a * b); }", types: { a: "Q16", b: "Q16" } },
  { id: "NEG03_q16_raw_div", src: "kernel n3(a: i32, b: i32) -> i32 { return (a / b); }", types: { a: "Q16", b: "Q16" } },
  { id: "NEG04_qmul_on_i32", src: "kernel n4(a: i32, b: i32) -> i32 { return qmul16_rne(a, b); }", types: { a: "I32", b: "I32" } },
  { id: "NEG05_qdiv_on_i32", src: "kernel n5(a: i32, b: i32) -> i32 { return qdiv16(a, b); }", types: { a: "Q16", b: "I32" } },
  { id: "NEG06_qsqrt_on_i32", src: "kernel n6(x: i32) -> i32 { return qsqrt16(x); }", types: { x: "I32" } },
  { id: "NEG07_sdot4_on_q16", src: "kernel n7(a: i32, b: i32) -> i32 { return sdot4_i8(a, b, 0); }", types: { a: "Q16", b: "I8X4" } },
  { id: "NEG08_cmp_q16_vs_i32", src: "kernel n8(d: i32, n: i32) -> i32 { return ct_select(d <= n, 1, 0); }", types: { d: "Q16", n: "I32" } },
  { id: "NEG09_ct_select_mixed_branches", src: "kernel n9(c: i32, a: i32, b: i32) -> i32 { return ct_select(c > 0, a, b); }", types: { c: "I32", a: "Q16", b: "I32" } },
  { id: "NEG10_clamp_mixed_bounds", src: "kernel n10(x: i32, lo: i32, hi: i32) -> i32 { return clamp(x, lo, hi); }", types: { x: "Q16", lo: "I32", hi: "Q16" } },
  { id: "NEG11_smul32_on_q16", src: "kernel n11(a: i32, b: i32) -> i32 { return smul32(a, b); }", types: { a: "Q16", b: "Q16" } },
  { id: "NEG12_assign_q16_to_i32", src: "kernel n12(a: i32, b: i32) -> i32 { let x: i32 = a; x = b; return x; }", types: { a: "I32", b: "Q16" } },
];

function main() {
  const posResults = [];
  let posPassed = 0;
  for (const tc of POSITIVE_CASES) {
    const src = fs.readFileSync(path.join(ROOT, tc.file), "utf8");
    const { ir } = parseSurfaceToCanonicalIr(src, "hills");
    const res = typeCheckHillsIrQFormat(ir, tc.types);
    if (res.ok) posPassed++;
    posResults.push({ id: tc.id, ok: res.ok, returnTypes: res.returnTypes, errors: res.errors });
  }

  const negResults = [];
  let negRejected = 0;
  for (const tc of NEGATIVE_CASES) {
    const { ir } = parseSurfaceToCanonicalIr(tc.src, "hills");
    const res = typeCheckHillsIrQFormat(ir, tc.types);
    const rejected = !res.ok && res.errors.length > 0;
    if (rejected) negRejected++;
    negResults.push({ id: tc.id, statically_rejected: rejected, first_error: res.errors[0] || null });
  }

  const allPass = posPassed === POSITIVE_CASES.length && negRejected === NEGATIVE_CASES.length;
  const receipt = {
    schema: "hills_v70_qtype_checker_v1",
    timestamp_utc: new Date().toISOString(),
    positive_kernels_passed: posPassed,
    positive_kernels_total: POSITIVE_CASES.length,
    negative_mismatches_rejected: negRejected,
    negative_mismatches_total: NEGATIVE_CASES.length,
    all_pass: allPass,
    positive_results: posResults,
    negative_results: negResults,
  };
  fs.writeFileSync(RECEIPT_PATH, JSON.stringify(receipt, null, 2) + "\n", "utf8");
  console.log(`QTYPE_CHECKER|pos=${posPassed}/${POSITIVE_CASES.length}|neg_rejected=${negRejected}/${NEGATIVE_CASES.length}|all_pass=${allPass}`);
  if (!allPass) {
    console.error(JSON.stringify(posResults.filter((r) => !r.ok), null, 2));
    process.exit(1);
  }
}

main();
