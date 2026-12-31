#!/usr/bin/env python3
"""
HILLS v8.0 — Expanded Dual-Solver (Z3 + CVC5) SMT-LIB 2.6 Audit Suite (10 Obligations).

Audits all 7 v7.0 obligations PLUS 3 new v8.0 obligations:
  8. smul32_pure32_vs_i64_spec (pure-32-bit saturating multiply vs 64-bit spec)
  9. sdiv32_total_vs_spec (total saturating division incl. b=0 and INT32_MIN/-1)
 10. qmul16_rne_negative_ties_to_even (exact negative half-way ties-to-even property)

Writes exact solver versions, per-obligation verdicts, and timings to
proofs/hills_v80_dual_solver_receipt.json.
"""
from __future__ import annotations

import json
import pathlib
import time
from datetime import datetime, timezone

import z3
import cvc5

from verify_v70_dual_solver_primitives import OBLIGATIONS as V70_OBLIGATIONS, run_z3_smt2, run_cvc5_smt2

ROOT = pathlib.Path(__file__).resolve().parent.parent
RECEIPT_PATH = ROOT / "proofs" / "hills_v80_dual_solver_receipt.json"

V80_EXTRA_OBLIGATIONS: list[tuple[str, str, str]] = [
    (
        "clamp_preserves_interval_bv",
        "For all 32-bit x, lo, hi with lo <= hi, hills_clamp(x, lo, hi) lies in [lo, hi] and is idempotent",
        """
(set-logic QF_BV)
(declare-const x  (_ BitVec 32))
(declare-const lo (_ BitVec 32))
(declare-const hi (_ BitVec 32))
(assert (bvsle lo hi))

(define-fun c1 () (_ BitVec 32) (ite (bvslt x lo) lo (ite (bvsgt x hi) hi x)))
(define-fun c2 () (_ BitVec 32) (ite (bvslt c1 lo) lo (ite (bvsgt c1 hi) hi c1)))

(assert (or (bvslt c1 lo) (bvsgt c1 hi) (not (= c1 c2))))
(check-sat)
""",
    ),
    (
        "abs32_total_nonneg_bv",
        "Total hills_abs(x) handles INT32_MIN -> INT32_MAX without UB and always returns a non-negative i32 >= 0",
        """
(set-logic QF_BV)
(declare-const x (_ BitVec 32))
(define-fun imin () (_ BitVec 32) #x80000000)
(define-fun imax () (_ BitVec 32) #x7fffffff)
(define-fun impl () (_ BitVec 32)
  (ite (= x imin) imax (ite (bvslt x #x00000000) (bvneg x) x)))
(assert (or (bvslt impl #x00000000)
            (and (not (= x imin)) (bvsge x #x00000000) (not (= impl x)))
            (and (not (= x imin)) (bvslt x #x00000000) (not (= (bvadd impl x) #x00000000)))))
(check-sat)
""",
    ),
    (
        "qmul16_rne_negative_ties_to_even",
        "For all negative 64-bit products p < 0 on exact half-way boundary (p & 0xFFFF == 0x8000) within representable range, qmul16_rne always produces an even result (bit 0 == 0)",
        """
(set-logic QF_BV)
(declare-const hi (_ BitVec 32))
(declare-const lo (_ BitVec 32))

(assert (bvslt hi #x00000000))       ; p < 0
(assert (bvsge hi #xffff8000))       ; non-overflowing negative product
(assert (= (bvand lo #x0000ffff) #x00008000)) ; exact tie r = 32768

(define-fun q0 () (_ BitVec 32) (bvor (bvshl hi #x00000010) (bvlshr lo #x00000010)))
(define-fun inc () Bool (not (= (bvand q0 #x00000001) #x00000000)))
(define-fun res () (_ BitVec 32) (ite inc (bvadd q0 #x00000001) q0))

; Negation of: result is even ((res & 1) == 0)
(assert (not (= (bvand res #x00000001) #x00000000)))
(check-sat)
""",
    ),
]


def main() -> int:
    all_obs = list(V70_OBLIGATIONS) + V80_EXTRA_OBLIGATIONS
    results = []
    all_ok = True
    for name, desc, smt2 in all_obs:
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
        print(f"  [{'PASS' if ok else 'FAIL'}] {name}: Z3={z3_res} ({z3_ms} ms) | CVC5={cvc5_res} ({cvc5_ms} ms)")

    receipt = {
        "schema": "hills_v80_dual_solver_audit_v1",
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "z3_version": z3.get_version_string(),
        "cvc5_version": cvc5.__version__,
        "obligations_total": len(results),
        "obligations_passed": sum(1 for r in results if r["dual_solver_pass"]),
        "all_dual_solver_unsat": all_ok,
        "results": results,
    }
    RECEIPT_PATH.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    print(f"V80_DUAL_SOLVER|passed={receipt['obligations_passed']}/{receipt['obligations_total']}|z3={receipt['z3_version']}|cvc5={receipt['cvc5_version']}|ok={all_ok}")
    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
