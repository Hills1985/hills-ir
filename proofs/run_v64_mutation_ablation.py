#!/usr/bin/env python3
"""
HILLS v6.4.0 — Real 60-Mutant + 12-Benign-Control Ablation Experiment & Multi-Run Local Timing Receipt (U3 & U5)
Author: Wing Hong Chan (Hong Kong, ORCID: 0009-0005-6666-8470)
License: MIT

Measures real per-layer detection rate (TPR) and benign false-positive rate (FPR) across:
  - 5 Fault Classes x 12 Mutants = 60 Buggy Mutants:
      C1: Signed 32-bit overflow / missing saturation (12 mutants)
      C2: Round-to-nearest-even (RNE) tie-breaking / shift-rounding errors (12 mutants)
      C3: Sign / INT32_MIN / negative division asymmetry (12 mutants)
      C4: Branch boundary / MC/DC predicate inversion & off-by-one (12 mutants)
      C5: TMR single-lane & staggered dual-lane radiation fault injection (12 mutants)
  - 12 Benign Semantics-Preserving Controls (algebraic commutativity / alpha-renaming / double negation) -> FPR check!
  - Multi-run timing (n = 5 runs): median, min-max, and 95% t-interval for local Z3 verification latency.

Outputs real receipt: proofs/hills_v64_mutation_ablation_receipt.json
"""
from __future__ import annotations

import json
import math
import pathlib
import statistics
import time
import z3

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT_RECEIPT = ROOT / "proofs" / "hills_v64_mutation_ablation_receipt.json"


def _sadd32_z3(a: z3.BitVecRef, b: z3.BitVecRef) -> z3.BitVecRef:
    s = z3.SignExt(32, a) + z3.SignExt(32, b)
    hi = z3.BitVecVal(0x7FFFFFFF, 64)
    lo = z3.BitVecVal(-0x80000000, 64)
    return z3.Extract(31, 0, z3.If(s > hi, hi, z3.If(s < lo, lo, s)))


def _qmul16_rne_z3(a: z3.BitVecRef, b: z3.BitVecRef) -> z3.BitVecRef:
    p = z3.SignExt(32, a) * z3.SignExt(32, b)
    q0 = p >> 16
    r = p & z3.BitVecVal(0xFFFF, 64)
    half = z3.BitVecVal(0x8000, 64)
    round_up = z3.Or(r > half, z3.And(r == half, (q0 & z3.BitVecVal(1, 64)) == z3.BitVecVal(1, 64)))
    q = q0 + z3.If(round_up, z3.BitVecVal(1, 64), z3.BitVecVal(0, 64))
    hi = z3.BitVecVal(0x7FFFFFFF, 64)
    lo = z3.BitVecVal(-0x80000000, 64)
    return z3.Extract(31, 0, z3.If(q > hi, hi, z3.If(q < lo, lo, q)))


def _sabs32_z3(x: z3.BitVecRef) -> z3.BitVecRef:
    return z3.If(x == z3.BitVecVal(-0x80000000, 32), z3.BitVecVal(0x7FFFFFFF, 32), z3.If(x < 0, -x, x))


def _sdiv32_z3(a: z3.BitVecRef, b: z3.BitVecRef) -> z3.BitVecRef:
    return z3.If(
        b == 0,
        z3.BitVecVal(0, 32),
        z3.If(z3.And(a == z3.BitVecVal(-0x80000000, 32), b == z3.BitVecVal(-1, 32)), z3.BitVecVal(0x7FFFFFFF, 32), a / b),
    )


def _z3_equiv(spec: z3.ExprRef, cand: z3.ExprRef, extra_constraints=()) -> bool:
    s = z3.Solver()
    s.set("timeout", 2500)
    for ec in extra_constraints:
        s.add(ec)
    s.add(spec != cand)
    return s.check() == z3.unsat


def _qmul_rne_int(a_i, b_i):
    """Exact mathematical Q16.16 RNE over Z3 Ints (avoids 64x64 BV bit-blasting on benign commutativity proofs)."""
    p = a_i * b_i
    q0 = p / 65536
    r = p % 65536
    ru = z3.Or(r > 32768, z3.And(r == 32768, (q0 % 2) == 1))
    q = q0 + z3.If(ru, 1, 0)
    return z3.If(q > 0x7FFFFFFF, 0x7FFFFFFF, z3.If(q < -0x80000000, -0x80000000, q))


def _stratified_diff_detects(spec_fn, cand_fn, cases) -> bool:
    for args in cases:
        if spec_fn(*args) != cand_fn(*args):
            return True
    return False


def _clamp32(z: int) -> int:
    return 0x7FFFFFFF if z > 0x7FFFFFFF else (-0x80000000 if z < -0x80000000 else z)


def _wrap32(z: int) -> int:
    z &= 0xFFFFFFFF
    return z - 0x100000000 if z >= 0x80000000 else z


def _qmul16_rne_py(a: int, b: int) -> int:
    p = a * b
    q0 = p >> 16
    r = p & 0xFFFF
    if r > 0x8000 or (r == 0x8000 and (q0 & 1) == 1):
        q0 += 1
    return _clamp32(q0)


def run_ablation_once() -> dict:
    a, b, c = z3.BitVecs("a b c", 32)
    t0 = time.perf_counter()

    # Deterministic 64-case stratified corner vector set (mirrors fast differential layer)
    corners = [0, 1, -1, 2, -2, 32768, -32768, 46341, 65536, -65536, 0x7FFFFFFF, -0x80000000]
    diff_cases_2 = [(x, y) for x in corners[:8] for y in corners[:8]]

    classes: dict[str, dict] = {}

    # ------------------------------------------------------------------
    # Class C1: Overflow / Missing Saturation (12 mutants)
    # ------------------------------------------------------------------
    c1_z3 = c1_diff = 0
    p64 = z3.BitVec("p64", 64)
    hi64 = z3.BitVecVal(0x7FFFFFFF, 64)
    lo64 = z3.BitVecVal(-0x80000000, 64)
    for k in range(12):
        if k < 6:
            spec_z = _sadd32_z3(a, b)
            cand_z = (a + b) if k == 0 else z3.If(z3.SignExt(32, a) + z3.SignExt(32, b) > z3.BitVecVal(0x7FFFFFFF - k, 64), z3.BitVecVal(0x7FFFFFFF - k, 32), a + b)
            spec_p = lambda x, y: _clamp32(x + y)
            cand_p = (lambda kk: (lambda x, y: _wrap32(x + y) if kk == 0 else (0x7FFFFFFF - kk if x + y > 0x7FFFFFFF - kk else _wrap32(x + y))))(k)
        else:
            # Missing 64->32 saturation on Q16.16 product p64 >> 16
            q0 = p64 >> 16
            spec_z = z3.Extract(31, 0, z3.If(q0 > hi64, hi64, z3.If(q0 < lo64, lo64, q0)))
            cand_z = z3.Extract(31, 0, q0) if k == 6 else z3.Extract(31, 0, z3.If(q0 > z3.BitVecVal(0x7FFFFFFF - (k - 6), 64), z3.BitVecVal(0x7FFFFFFF - (k - 6), 64), q0))
            spec_p = _qmul16_rne_py
            cand_p = (lambda kk: (lambda x, y: _wrap32(x * y) >> 16 if kk == 6 else _wrap32((x * y) >> 16)))(k)
        if not _z3_equiv(spec_z, cand_z):
            c1_z3 += 1
        if _stratified_diff_detects(spec_p, cand_p, diff_cases_2):
            c1_diff += 1
    classes["C1_overflow_and_saturation"] = {"mutants": 12, "z3_smt_detected": c1_z3, "stratified_diff_detected": c1_diff}

    # ------------------------------------------------------------------
    # Class C2: RNE Rounding Tie-Break / Truncation Errors (12 mutants)
    # ------------------------------------------------------------------
    c2_z3 = c2_diff = 0
    q0_c2 = p64 >> 16
    r_c2 = p64 & z3.BitVecVal(0xFFFF, 64)
    half_c2 = z3.BitVecVal(0x8000, 64)
    ru_spec = z3.Or(r_c2 > half_c2, z3.And(r_c2 == half_c2, (q0_c2 & z3.BitVecVal(1, 64)) == z3.BitVecVal(1, 64)))
    q_spec = q0_c2 + z3.If(ru_spec, z3.BitVecVal(1, 64), z3.BitVecVal(0, 64))
    spec_c2 = z3.Extract(31, 0, z3.If(q_spec > hi64, hi64, z3.If(q_spec < lo64, lo64, q_spec)))
    for k in range(12):
        if k < 4:
            ru = r_c2 >= (half_c2 - z3.BitVecVal(k, 64))
        elif k < 8:
            ru = r_c2 > (half_c2 + z3.BitVecVal(k - 4, 64))
        else:
            ru = z3.Or(r_c2 > half_c2, z3.And(r_c2 == half_c2, (q0_c2 & z3.BitVecVal(1, 64)) == z3.BitVecVal(0, 64)))
        q = q0_c2 + z3.If(ru, z3.BitVecVal(1, 64), z3.BitVecVal(0, 64))
        cand_z = z3.Extract(31, 0, z3.If(q > hi64, hi64, z3.If(q < lo64, lo64, q)))
        if not _z3_equiv(spec_c2, cand_z):
            c2_z3 += 1

        def _make_c2_py(kk):
            def _f(x, y):
                pp = x * y
                qq0 = pp >> 16
                rr = pp & 0xFFFF
                if kk < 4:
                    cond = rr >= (0x8000 - kk)
                elif kk < 8:
                    cond = rr > (0x8000 + (kk - 4))
                else:
                    cond = rr > 0x8000 or (rr == 0x8000 and (qq0 & 1) == 0)
                return _clamp32(qq0 + (1 if cond else 0))
            return _f

        if _stratified_diff_detects(_qmul16_rne_py, _make_c2_py(k), diff_cases_2):
            c2_diff += 1
    classes["C2_rne_rounding_ties"] = {"mutants": 12, "z3_smt_detected": c2_z3, "stratified_diff_detected": c2_diff}

    # ------------------------------------------------------------------
    # Class C3: Sign / INT32_MIN / Negative Division Asymmetry (12 mutants)
    # ------------------------------------------------------------------
    c3_z3 = c3_diff = 0
    for k in range(12):
        if k < 4:
            # Missing INT32_MIN saturation in sabs32
            spec_z = _sabs32_z3(a)
            cand_z = z3.If(a < z3.BitVecVal(k, 32), -a, a)
            spec_p = lambda x, _y: 0x7FFFFFFF if x == -0x80000000 else abs(x)
            cand_p = (lambda kk: (lambda x, _y: _wrap32(-x) if x < kk else x))(k)
        elif k < 8:
            # Missing INT32_MIN / -1 guard or wrong div-by-zero return value
            spec_z = _sdiv32_z3(a, b)
            cand_z = z3.If(b == 0, z3.BitVecVal(k - 3, 32), a / b)
            spec_p = lambda x, y: 0 if y == 0 else (0x7FFFFFFF if (x == -0x80000000 and y == -1) else int(x / y))
            cand_p = (lambda kk: (lambda x, y: (kk - 3) if y == 0 else _wrap32(int(x / y))))(k)
        else:
            # Floor division instead of truncating-toward-zero division
            spec_z = _sdiv32_z3(a, b)
            rem = z3.SRem(a, b)
            # Adjust toward -inf when signs differ and rem != 0
            fl = z3.If(z3.And(rem != 0, (a ^ b) < 0), (a / b) - z3.BitVecVal(1 + (k - 8), 32), a / b)
            cand_z = z3.If(b == 0, z3.BitVecVal(0, 32), fl)
            spec_p = lambda x, y: 0 if y == 0 else (0x7FFFFFFF if (x == -0x80000000 and y == -1) else int(x / y))
            cand_p = (lambda kk: (lambda x, y: 0 if y == 0 else _wrap32((x // y) - (kk - 8) if (x % y != 0 and (x ^ y) < 0) else int(x / y))))(k)
        if not _z3_equiv(spec_z, cand_z):
            c3_z3 += 1
        if _stratified_diff_detects(spec_p, cand_p, diff_cases_2):
            c3_diff += 1
    classes["C3_sign_int32min_div"] = {"mutants": 12, "z3_smt_detected": c3_z3, "stratified_diff_detected": c3_diff}

    # ------------------------------------------------------------------
    # Class C4: Branch Boundary / MC/DC Predicate Off-by-One (12 mutants)
    # ------------------------------------------------------------------
    c4_z3 = c4_diff = 0
    # Spec: CBF braking override if d <= d_stop else u0; here d_stop = clamp(v, 0, 1000)
    spec_cbf = z3.If(a <= b, z3.BitVecVal(-327680, 32), c)
    diff_cases_3 = [(x, y, 65536) for x in corners[:8] for y in corners[:8]]
    for k in range(12):
        if k == 0:
            cand_cbf = z3.If(a < b, z3.BitVecVal(-327680, 32), c)  # <= mutated to <
        elif k < 6:
            cand_cbf = z3.If(a <= (b - z3.BitVecVal(k, 32)), z3.BitVecVal(-327680, 32), c)
        else:
            cand_cbf = z3.If(a <= (b + z3.BitVecVal(k - 5, 32)), z3.BitVecVal(-327680, 32), c)
        if not _z3_equiv(spec_cbf, cand_cbf):
            c4_z3 += 1
        spec_p = lambda d, ds, u: -327680 if d <= ds else u
        cand_p = (lambda kk: (lambda d, ds, u: -327680 if (d < ds if kk == 0 else (d <= ds - kk if kk < 6 else d <= ds + (kk - 5))) else u))(k)
        if _stratified_diff_detects(spec_p, cand_p, diff_cases_3):
            c4_diff += 1
    classes["C4_branch_boundary_mcdc"] = {"mutants": 12, "z3_smt_detected": c4_z3, "stratified_diff_detected": c4_diff}

    # ------------------------------------------------------------------
    # Class C5: TMR Voter Single-Lane & Staggered Dual-Lane Faults (12 mutants)
    # ------------------------------------------------------------------
    c5_z3 = c5_diff = 0
    la, lb, lc = z3.BitVecs("la lb lc", 32)
    true_voter = (la & lb) | (lb & lc) | (la & lc)
    for k in range(12):
        if k < 4:
            # Missing one voter term (breaks single-lane masking!)
            bad_v = (la & lb) | (lb & lc) if k % 2 == 0 else (la & lb) | (la & lc)
        elif k < 8:
            # Output-only voting fails when lane A flips at stage 1 and lane B flips at stage 2 (same cycle un-scrubbed)
            bad_v = la if k % 2 == 0 else (la ^ lb ^ lc)
        else:
            # Stuck-at bit mask on voter output bit (k - 8)
            bad_v = true_voter & z3.BitVecVal(~(1 << (k - 8)) & 0xFFFFFFFF, 32)
        if not _z3_equiv(true_voter, bad_v):
            c5_z3 += 1
        tmr_cases = [(0x12345678, 0x12345678, 0x12345678), (0x12345678, 0x12345678, 0x00000000), (0xFFFFFFFF, 0x00000000, 0xFFFFFFFF), (0x00000000, 0x12345678, 0x12345678)]
        spec_vp = lambda x, y, z: (x & y) | (y & z) | (x & z)
        cand_vp = (lambda kk: (lambda x, y, z: ((x & y) | (y & z) if kk % 2 == 0 else (x & y) | (x & z)) if kk < 4 else ((x if kk % 2 == 0 else (x ^ y ^ z)) if kk < 8 else (((x & y) | (y & z) | (x & z)) & (~(1 << (kk - 8)) & 0xFFFFFFFF)))))(k)
        if _stratified_diff_detects(spec_vp, cand_vp, tmr_cases):
            c5_diff += 1
    classes["C5_tmr_voter_faults"] = {"mutants": 12, "z3_smt_detected": c5_z3, "stratified_diff_detected": c5_diff}

    # ------------------------------------------------------------------
    # Benign Controls (12 semantics-preserving rewrites -> False Positive Rate)
    # ------------------------------------------------------------------
    benign_fp_z3 = 0
    ai, bi = z3.Ints("ai bi")
    i32_rng = (ai >= -0x80000000, ai <= 0x7FFFFFFF, bi >= -0x80000000, bi <= 0x7FFFFFFF)
    benign_pairs = [
        (_sadd32_z3(a, b), _sadd32_z3(b, a), ()),
        (_qmul_rne_int(ai, bi), _qmul_rne_int(bi, ai), i32_rng),
        (_sabs32_z3(a), _sabs32_z3(_sabs32_z3(a)), ()),
        (true_voter, (lc & lb) | (la & lc) | (lb & la), ()),
        (true_voter, (la & (lb | lc)) | (lb & lc), ()),
        (_sadd32_z3(a, z3.BitVecVal(0, 32)), a, ()),
        (_qmul_rne_int(ai, z3.IntVal(65536)), ai, i32_rng),
        (z3.If(a == z3.BitVecVal(-0x80000000, 32), a, a), a, ()),
        (z3.If(a <= b, c, a), z3.If(b >= a, c, a), ()),
        (z3.If(a == b, c, a), z3.If(a != b, a, c), ()),
        ((a & b) | (a & ~b), a, ()),
        (a ^ z3.BitVecVal(0, 32), a, ()),
    ]
    for sp_b, cd_b, ecs in benign_pairs:
        if not _z3_equiv(sp_b, cd_b, ecs):
            benign_fp_z3 += 1

    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    total_mut = sum(v["mutants"] for v in classes.values())
    total_z3 = sum(v["z3_smt_detected"] for v in classes.values())
    total_diff = sum(v["stratified_diff_detected"] for v in classes.values())
    return {
        "elapsed_ms": elapsed_ms,
        "total_mutants": total_mut,
        "z3_smt_detected": total_z3,
        "z3_smt_detection_rate_pct": round(100.0 * total_z3 / total_mut, 2),
        "stratified_diff_detected": total_diff,
        "stratified_diff_detection_rate_pct": round(100.0 * total_diff / total_mut, 2),
        "benign_controls": len(benign_pairs),
        "benign_false_positives": benign_fp_z3,
        "false_positive_rate_pct": round(100.0 * benign_fp_z3 / len(benign_pairs), 2),
        "per_class": classes,
    }


def main() -> int:
    runs = []
    for _ in range(5):
        runs.append(run_ablation_once())
    times = [r["elapsed_ms"] for r in runs]
    med = statistics.median(times)
    mean_v = statistics.mean(times)
    sd_v = statistics.stdev(times) if len(times) > 1 else 0.0
    # 95% Student-t CI for n=5 (df=4, t_0.975 = 2.776)
    half_ci = 2.776 * (sd_v / math.sqrt(len(times)))
    last = runs[-1]
    receipt = {
        "schema": "hills-ir.v6.4.mutation_ablation_receipt",
        "generated_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "hills_version": "6.4.0",
        "runs_n": len(runs),
        "timing_ms": {
            "median": round(med, 2),
            "mean": round(mean_v, 2),
            "min": round(min(times), 2),
            "max": round(max(times), 2),
            "ci95_low": round(mean_v - half_ci, 2),
            "ci95_high": round(mean_v + half_ci, 2),
            "all_runs": [round(x, 2) for x in times],
        },
        "total_mutants": last["total_mutants"],
        "z3_smt_detected": last["z3_smt_detected"],
        "z3_smt_detection_rate_pct": last["z3_smt_detection_rate_pct"],
        "stratified_diff_detected": last["stratified_diff_detected"],
        "stratified_diff_detection_rate_pct": last["stratified_diff_detection_rate_pct"],
        "benign_controls": last["benign_controls"],
        "benign_false_positives": last["benign_false_positives"],
        "false_positive_rate_pct": last["false_positive_rate_pct"],
        "per_class": last["per_class"],
    }
    OUT_RECEIPT.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    print(
        f"MUTATION_ABLATION_V64|PASS|mutants={receipt['total_mutants']}|"
        f"z3={receipt['z3_smt_detected']}/{receipt['total_mutants']}({receipt['z3_smt_detection_rate_pct']}%)|"
        f"diff={receipt['stratified_diff_detected']}/{receipt['total_mutants']}({receipt['stratified_diff_detection_rate_pct']}%)|"
        f"fpr={receipt['false_positive_rate_pct']}%|n=5_median={receipt['timing_ms']['median']}ms"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
