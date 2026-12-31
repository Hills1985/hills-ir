#!/usr/bin/env python3
"""
HILLS v7.0 — Dual-Solver (Z3 + CVC5) Formal Verification of Fixed-Point Primitives.
Proves Theorem 4.2 (bit-exact equivalence of UB-free / pure-32-bit C99 primitives against
their mathematical specifications over the complete Z_32 / Z_32^2 input domains)
independently in BOTH Z3 and CVC5 via SMT-LIB2 (QF_BV).

No claims are invented: every verdict and runtime is measured live and saved to
proofs/hills_v70_dual_solver_receipt.json.
"""
from __future__ import annotations

import json
import pathlib
import time
from datetime import datetime, timezone

import z3
import cvc5

ROOT = pathlib.Path(__file__).resolve().parent.parent
RECEIPT_PATH = ROOT / "proofs" / "hills_v70_dual_solver_receipt.json"

I32_MAX = 2147483647
I32_MIN = -2147483648

# ---------------------------------------------------------------------------
# SMT-LIB2 (QF_BV) proof obligations (executed identically by Z3 and CVC5)
# ---------------------------------------------------------------------------
OBLIGATIONS: list[tuple[str, str, str]] = [
    (
        "sadd32_pure32_vs_i64_spec",
        "Pure-32-bit branchless overflow-mask hills_sadd32 == sat32(sext64(a)+sext64(b)) over all 2^64 pairs",
        """
(set-logic QF_BV)
(declare-const a (_ BitVec 32))
(declare-const b (_ BitVec 32))

; Mathematical 64-bit spec
(define-fun sa () (_ BitVec 64) ((_ sign_extend 32) a))
(define-fun sb () (_ BitVec 64) ((_ sign_extend 32) b))
(define-fun s64 () (_ BitVec 64) (bvadd sa sb))
(define-fun spec () (_ BitVec 32)
  (ite (bvsgt s64 #x000000007fffffff) #x7fffffff
  (ite (bvslt s64 #xffffffff80000000) #x80000000
       ((_ extract 31 0) s64))))

; Pure-32-bit C99 implementation (hills_narrow_waist.mjs:L1203)
(define-fun s32 () (_ BitVec 32) (bvadd a b))
(define-fun ov () (_ BitVec 32)
  (bvlshr (bvand (bvnot (bvxor a b)) (bvxor a s32)) #x0000001f))
(define-fun impl () (_ BitVec 32)
  (ite (not (= ov #x00000000))
       (ite (bvslt a #x00000000) #x80000000 #x7fffffff)
       s32))

(assert (not (= spec impl)))
(check-sat)
""",
    ),
    (
        "ssub32_pure32_vs_i64_spec",
        "Pure-32-bit branchless overflow-mask hills_ssub32 == sat32(sext64(a)-sext64(b)) over all 2^64 pairs",
        """
(set-logic QF_BV)
(declare-const a (_ BitVec 32))
(declare-const b (_ BitVec 32))

(define-fun sa () (_ BitVec 64) ((_ sign_extend 32) a))
(define-fun sb () (_ BitVec 64) ((_ sign_extend 32) b))
(define-fun d64 () (_ BitVec 64) (bvsub sa sb))
(define-fun spec () (_ BitVec 32)
  (ite (bvsgt d64 #x000000007fffffff) #x7fffffff
  (ite (bvslt d64 #xffffffff80000000) #x80000000
       ((_ extract 31 0) d64))))

(define-fun d32 () (_ BitVec 32) (bvsub a b))
(define-fun ov () (_ BitVec 32)
  (bvlshr (bvand (bvxor a b) (bvxor a d32)) #x0000001f))
(define-fun impl () (_ BitVec 32)
  (ite (not (= ov #x00000000))
       (ite (bvslt a #x00000000) #x80000000 #x7fffffff)
       d32))

(assert (not (= spec impl)))
(check-sat)
""",
    ),
    (
        "hills_sar_portable_vs_bvashr",
        "Portable uint32 complement hills_sar(a, s) == bvashr(a, s & 31) over all 2^64 pairs",
        """
(set-logic QF_BV)
(declare-const a (_ BitVec 32))
(declare-const s (_ BitVec 32))
(define-fun sh () (_ BitVec 32) (bvand s #x0000001f))
(define-fun spec () (_ BitVec 32) (bvashr a sh))
(define-fun impl () (_ BitVec 32)
  (ite (bvslt a #x00000000)
       (bvnot (bvlshr (bvnot a) sh))
       (bvlshr a sh)))
(assert (not (= spec impl)))
(check-sat)
""",
    ),
    (
        "qmul16_rne_hi_lo_vs_i64_spec",
        "Pure-32-bit (hi, lo) RNE rounding + saturation == 64-bit exact floor+RNE spec over all 2^64 (hi,lo) product words",
        """
(set-logic QF_BV)
(declare-const hi (_ BitVec 32))
(declare-const lo (_ BitVec 32))
(define-fun p () (_ BitVec 64) (concat hi lo))

; Mathematical 64-bit RNE spec (arithmetic right shift 16 = floor(p / 2^16))
(define-fun q0_64 () (_ BitVec 64) (bvashr p #x0000000000000010))
(define-fun r_64 () (_ BitVec 64) (bvand p #x000000000000ffff))
(define-fun inc_64 () (_ BitVec 64)
  (ite (or (bvugt r_64 #x0000000000008000)
           (and (= r_64 #x0000000000008000)
                (not (= (bvand q0_64 #x0000000000000001) #x0000000000000000))))
       #x0000000000000001
       #x0000000000000000))
(define-fun q_64 () (_ BitVec 64) (bvadd q0_64 inc_64))
(define-fun spec () (_ BitVec 32)
  (ite (bvsgt q_64 #x000000007fffffff) #x7fffffff
  (ite (bvslt q_64 #xffffffff80000000) #x80000000
       ((_ extract 31 0) q_64))))

; Pure-32-bit C99 implementation (hills_narrow_waist.mjs:L1202)
(define-fun q0_32 () (_ BitVec 32) (bvor (bvshl hi #x00000010) (bvlshr lo #x00000010)))
(define-fun r_32 () (_ BitVec 32) (bvand lo #x0000ffff))
(define-fun inc_32 () Bool
  (or (bvugt r_32 #x00008000)
      (and (= r_32 #x00008000)
           (not (= (bvand q0_32 #x00000001) #x00000000)))))
(define-fun impl () (_ BitVec 32)
  (ite (bvsgt hi #x00007fff) #x7fffffff
  (ite (bvslt hi #xffff8000) #x80000000
       (ite (and (= q0_32 #x7fffffff) inc_32)
            #x7fffffff
            (ite inc_32 (bvadd q0_32 #x00000001) q0_32)))))

(assert (not (= spec impl)))
(check-sat)
""",
    ),
    (
        "qdiv16_pure32_rem_no_u32_overflow",
        "Pure-32-bit restoring qdiv16 step invariant: rem < ub <= 2^31 implies (rem<<1)|bit fits in uint32 without wrap AND post-step rem' < ub",
        """
(set-logic QF_BV)
(declare-const rem (_ BitVec 33))
(declare-const ub  (_ BitVec 33))
(declare-const bit (_ BitVec 33))

(assert (bvugt ub #b000000000000000000000000000000000))
(assert (bvule ub #b010000000000000000000000000000000)) ; ub <= 2^31
(assert (bvult rem ub))                                ; inductive pre-condition: rem < ub
(assert (or (= bit #b000000000000000000000000000000000)
            (= bit #b000000000000000000000000000000001)))

(define-fun rem_shift () (_ BitVec 33) (bvor (bvshl rem #b000000000000000000000000000000001) bit))
(define-fun rem_next () (_ BitVec 33) (ite (bvuge rem_shift ub) (bvsub rem_shift ub) rem_shift))

; Negation of (rem_shift <= 2^32 - 1 AND rem_next < ub)
(assert (or (bvugt rem_shift #b011111111111111111111111111111111)
            (bvuge rem_next ub)))
(check-sat)
""",
    ),
    (
        "qsqrt16_peak_rem_fits_u32",
        "Radix-2 qsqrt16 invariant: for all x in [1, 2^31-1], exact root <= 11,863,283 and peak shifted remainder <= 47,453,135 < 2^26",
        """
(set-logic QF_BV)
(declare-const x (_ BitVec 64))
(declare-const r (_ BitVec 64))

(assert (bvuge x #x0000000000000001))
(assert (bvule x #x000000007fffffff))
(define-fun x16 () (_ BitVec 64) (bvshl x #x0000000000000010))
; r = isqrt(x * 2^16): r^2 <= x16 < (r+1)^2, r <= 2^24
(assert (bvule r #x0000000001000000))
(assert (bvule (bvmul r r) x16))
(assert (bvult x16 (bvmul (bvadd r #x0000000000000001) (bvadd r #x0000000000000001))))

; Check r <= 11863283 (0x00b504f3) and 4*r + 3 <= 47453135 (0x02d413cf)
(assert (or (bvugt r #x0000000000b504f3)
            (bvugt (bvadd (bvmul #x0000000000000004 r) #x0000000000000003) #x0000000002d413cf)))
(check-sat)
""",
    ),
    (
        "sdot4_i8_exact_closed_interval",
        "4-lane signed int8 dot product lies in attained closed interval [-65024, 65536]",
        """
(set-logic QF_BV)
(declare-const a0 (_ BitVec 8)) (declare-const a1 (_ BitVec 8))
(declare-const a2 (_ BitVec 8)) (declare-const a3 (_ BitVec 8))
(declare-const b0 (_ BitVec 8)) (declare-const b1 (_ BitVec 8))
(declare-const b2 (_ BitVec 8)) (declare-const b3 (_ BitVec 8))

(define-fun p0 () (_ BitVec 32) (bvmul ((_ sign_extend 24) a0) ((_ sign_extend 24) b0)))
(define-fun p1 () (_ BitVec 32) (bvmul ((_ sign_extend 24) a1) ((_ sign_extend 24) b1)))
(define-fun p2 () (_ BitVec 32) (bvmul ((_ sign_extend 24) a2) ((_ sign_extend 24) b2)))
(define-fun p3 () (_ BitVec 32) (bvmul ((_ sign_extend 24) a3) ((_ sign_extend 24) b3)))
(define-fun s  () (_ BitVec 32) (bvadd (bvadd p0 p1) (bvadd p2 p3)))

; -65024 = 0xffff0200, +65536 = 0x00010000
(assert (or (bvslt s #xffff0200) (bvsgt s #x00010000)))
(check-sat)
""",
    ),
]


def run_z3_smt2(smt2: str) -> tuple[str, float]:
    t0 = time.perf_counter()
    s = z3.Solver()
    s.from_string(smt2)
    res = str(s.check())
    dt = (time.perf_counter() - t0) * 1000.0
    return res, round(dt, 3)


def run_cvc5_smt2(smt2: str) -> tuple[str, float]:
    t0 = time.perf_counter()
    tm = cvc5.TermManager()
    slv = cvc5.Solver(tm)
    parser = cvc5.InputParser(slv)
    parser.setStringInput(cvc5.InputLanguage.SMT_LIB_2_6, smt2, "hills_v70")
    sm = parser.getSymbolManager()
    verdict = "unknown"
    while True:
        cmd = parser.nextCommand()
        if cmd.isNull():
            break
        out = cmd.invoke(slv, sm)
        if out and out.strip():
            verdict = out.strip()
    dt = (time.perf_counter() - t0) * 1000.0
    return verdict, round(dt, 3)


def main() -> int:
    results = []
    all_ok = True
    for name, desc, smt2 in OBLIGATIONS:
        z3_res, z3_ms = run_z3_smt2(smt2)
        cvc5_res, cvc5_ms = run_cvc5_smt2(smt2)
        ok = (z3_res == "unsat") and (cvc5_res == "unsat")
        if not ok:
            all_ok = False
        results.append({
            "obligation": name,
            "description": desc,
            "z3_verdict": z3_res,
            "z3_ms": z3_ms,
            "cvc5_verdict": cvc5_res,
            "cvc5_ms": cvc5_ms,
            "dual_solver_pass": ok,
        })
        print(f"  [{ 'PASS' if ok else 'FAIL' }] {name}: Z3={z3_res} ({z3_ms} ms) | CVC5={cvc5_res} ({cvc5_ms} ms)")

    receipt = {
        "schema": "hills_v70_dual_solver_primitives_v1",
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "z3_version": z3.get_version_string(),
        "cvc5_version": cvc5.__version__,
        "obligations_total": len(results),
        "obligations_passed": sum(1 for r in results if r["dual_solver_pass"]),
        "all_dual_solver_unsat": all_ok,
        "results": results,
    }
    RECEIPT_PATH.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    print(f"DUAL_SOLVER_SUMMARY|passed={receipt['obligations_passed']}/{receipt['obligations_total']}|z3={receipt['z3_version']}|cvc5={receipt['cvc5_version']}|ok={all_ok}")
    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
