# HILLS v8.0 — Dual-Solver SMT Verification Report (`docs/HILLS_V8_SMT_VERIFICATION_REPORT.md`)

- **Script**: `proofs/verify_v80_dual_solver_audit.py`
- **Receipt**: `proofs/hills_v80_dual_solver_receipt.json`
- **Solvers**: **Z3 `5.5.0`** and **CVC5 `1.5.0`** (identical SMT-LIB 2.6 `QF_BV` queries executed independently)
- **Verdict Semantics**: Every query asserts the negation of the desired equivalence/invariant (`(assert (not ...))`); `unsat` establishes that no counterexample exists across the complete bit-vector domain.

---

## 1. Audited Proof Obligations (10 / 10 `UNSAT` in Both Solvers)

| # | Obligation | Bit-Width & Domain | Z3 `5.5.0` (ms) | CVC5 `1.5.0` (ms) | Status |
| :-: | :--- | :--- | :---: | :---: | :---: |
| 1 | `sadd32_pure32_vs_i64_spec` | `BV32 × BV32` ($2^{64}$ pairs) | `unsat` (17.45) | `unsat` (10.08) | **PROVED** |
| 2 | `ssub32_pure32_vs_i64_spec` | `BV32 × BV32` ($2^{64}$ pairs) | `unsat` (14.31) | `unsat` (9.63) | **PROVED** |
| 3 | `hills_sar_portable_vs_bvashr` | `BV32 × BV32` ($2^{64}$ pairs) | `unsat` (24.83) | `unsat` (22.69) | **PROVED** |
| 4 | `qmul16_rne_hi_lo_vs_i64_spec` | `BV32 × BV32` ($2^{64}$ product words) | `unsat` (13.72) | `unsat` (19.56) | **PROVED** |
| 5 | `qdiv16_pure32_rem_no_u32_overflow` | `BV33` inductive step ($0 < u_b \le 2^{31}$, $\text{rem} < u_b$) | `unsat` (30.76) | `unsat` (141.97) | **PROVED** |
| 6 | `qsqrt16_peak_rem_fits_u32` | `BV64` ($x \in [1, 2^{31}-1]$, $r \le 11{,}863{,}283$) | `unsat` (192.18) | `unsat` (147.91) | **PROVED** |
| 7 | `sdot4_i8_exact_closed_interval` | 8×`BV8` ($[-65{,}024, 65{,}536]$) | `unsat` (1357.67) | `unsat` (6591.48) | **PROVED** |
| 8 | `clamp_preserves_interval_bv` | `BV32 × BV32 × BV32` ($\text{lo} \le \text{hi}$) | `unsat` (23.81) | `unsat` (12.59) | **PROVED** |
| 9 | `abs32_total_nonneg_bv` | `BV32` (incl. `INT32_MIN -> INT32_MAX`) | `unsat` (27.16) | `unsat` (8.19) | **PROVED** |
| 10 | `qmul16_rne_negative_ties_to_even` | `BV32 × BV32` ($p < 0$, $r = 32768$, result bit 0 = 0) | `unsat` (2.36) | `unsat` (5.09) | **PROVED** |

## 2. Honest Encoding-Audit Caveat
Solver agreement (`Z3 == CVC5 == unsat`) eliminates single-solver implementation bugs, but does **not** automatically prove that the hand-written SMT-LIB2 encoding matches the emitted C99/Verilog text character-for-character; that correspondence is validated by source inspection (`docs/HILLS_V8_SOURCE_AUDIT.md`) and 484,000 cross-compiler/RTL differential evaluations (`0` mismatches).
