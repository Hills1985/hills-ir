# HILLS v8.0 — Reproducibility & Artifact Guide (`docs/HILLS_V8_REPRODUCIBILITY.md`)

- **Repository**: `https://github.com/Hills1985/hills-ir` (branch `v8.0-research-upgrade`)
- **Primary Verified Public CI Run**: **Run `52918309474`** (`https://github.com/Hills1985/hills-ir/actions/runs/52918309474`, `completed / success`, receipts committed at `dd88d3e`)

## 1. Complete Artifact Manifest
- **Lean 4.37.1 Proofs**: `proofs/lean4_v80/HillsV8Soundness.lean`, `proofs/hills_v80_lean4_axioms.log`, `proofs/hills_v80_lean4_receipt.json`
- **Dual-Solver SMT (Z3 5.5.0 + CVC5 1.5.0)**: `proofs/verify_v80_dual_solver_audit.py`, `proofs/hills_v80_dual_solver_receipt.json`
- **Static Q-Format Typing**: `src/hills_qtype_checker_v70.mjs`, `tests/verify_v70_qtype_checker.mjs`, `proofs/hills_v70_qtype_checker_receipt.json`
- **10,000-Case Fuzzing**: `tests/fuzz_v70_parser_and_ir.mjs`, `proofs/hills_v70_parser_fuzz_receipt.json`
- **484k Cross-Compiler & RTL Diff**: `tests/verify_v70_cross_compiler_and_rtl_diff.mjs`, `proofs/hills_v70_cross_compiler_rtl_diff_receipt.json`
- **Complete `K1–K6` & `K3` Benchmarks + Raw CSVs**: `tests/bench_v80_complete_stats_csv.mjs`, `proofs/hills_v80_benchmark_receipt.json`, `datasets_v8/all6_kernels_n30_raw.csv`, `datasets_v8/k3_baselines_n30_raw.csv`
- **IEEE Manuscript**: `paper/HILLS_v8_IEEE_Paper.tex`, `paper/HILLS_v8_IEEE_Paper.pdf`

## 2. Explicit Hardware Limits (Non-Reproducible Without Physical Hardware)
- Physical STM32 / Lattice ECP5 board power consumption (mW) and bare-metal cycle counters are not included (simulation & static timing only).
- Apple `metal_msl` requires a macOS host with Apple Metal SDK (`SOURCE_EMITTED_AWAITING_TARGET_SDK`).
