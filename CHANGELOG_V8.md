# CHANGELOG — HILLS v7.0 → v8.0 (`CHANGELOG_V8.md`)

- **Branch**: `v8.0-research-upgrade` (from `v7.0-research-upgrade` @ `d29ac0c`; `main`, `v6.4-fyp-upgrade`, `v7.0-research-upgrade` preserved untouched).
- **Date**: 2026-12-31

## Key Technical, Formal & Statistical Upgrades
1. **Fixed v7.0 Statistical CI Inconsistency**: Diagnosed `K3` GCC MCU32 median (`87.71 ns`) vs. mean CI (`[87.74, 93.46] ns`) mismatch; implemented `tests/bench_v80_complete_stats_csv.mjs` exporting raw per-run CSVs (`datasets_v8/all6_kernels_n30_raw.csv`, `datasets_v8/k3_baselines_n30_raw.csv`) and reporting BOTH Median `[order-statistic 95% CI]` AND Mean `[Student-t 95% CI]` with 100% verified containment (`in=True`).
2. **Fixed Multi-Output Kernel Projection (`K2/K4/K5`)**: Corrected `rawIr.outputCount` → `rawIr.num_outputs` so all 6 production kernels (`K1–K6`) run real non-stub $n=30$ benchmarks with 100% bit-exact checksums across GCC~15.2 and Clang~21.1 (`proofs/hills_v80_benchmark_receipt.json`).
3. **Expanded Lean 4.37.1 Mechanized Verification (`proofs/lean4_v80/HillsV8Soundness.lean`)**: Added `memLoad`/`memStore` (`mem_mask_in_bounds`), bounded `forLoop` (`iterState_congr`), `sadd32_comm`, `qmul16_rne_bounds`, and formal `HasQType` judgement (`qtype_expr_deterministic`), all verified zero-`sorry` on Ubuntu CI Run `52918309474` with full `#print axioms` audit (`proofs/hills_v80_lean4_axioms.log`).
4. **Expanded Dual-Solver SMT Suite (`proofs/verify_v80_dual_solver_audit.py`)**: Grew from 7/7 to 10/10 `UNSAT` in both Z3~5.5.0 and CVC5~1.5.0 (adding `clamp_preserves_interval_bv`, `abs32_total_nonneg_bv`, and `qmul16_rne_negative_ties_to_even`).
5. **Restructured Full IEEE Manuscript (`paper/HILLS_v8_IEEE_Paper.tex/.pdf`)**: Fixed Page 3 figure clipping (`ymax=160`) and Table margin fit (`\setlength{\tabcolsep}{3pt}`), integrated all 6 kernels, dual Median/Mean CIs, Lean~4 axiom audit, and 10/10 SMT table.
