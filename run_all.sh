#!/usr/bin/env bash
# HILLS v9.0 — Master One-Command Reproducibility Runner
set -euo pipefail

echo "=== [1/6] Dual-Solver SMT (Z3 + CVC5) 10/10 Primitive Audit ==="
python3 proofs/verify_v80_dual_solver_audit.py

echo "=== [2/6] Lean 4.37.1 Zero-Sorry Proofs + #print axioms Audit ==="
lean proofs/lean4_v80/HillsV8Soundness.lean

echo "=== [3/6] Static Q<m,f> Type Checker (7 pos + 12 neg) & 10k Parser Fuzzing ==="
node tests/verify_v70_qtype_checker.mjs
node tests/fuzz_v70_parser_and_ir.mjs

echo "=== [4/6] 484k Cross-Compiler (GCC/Clang -O0..-O3 + MCU32 + Rust) & Icarus Verilog Diff ==="
node tests/verify_v70_cross_compiler_and_rtl_diff.mjs

echo "=== [5/6] Level 1-2 Hardware Validation (ARM Cortex-M0+, QEMU ARM, UBSan, Verilator, Yosys ECP5) ==="
node tests/verify_v90_hw_validation_suite.mjs

echo "=== [6/6] Complete K1-K6 & K3 Fair-Baseline n=30 Benchmarks (Raw CSV + Dual 95% CIs) ==="
node tests/bench_v80_complete_stats_csv.mjs

echo "ALL HILLS v9.0 VERIFICATION SUITES PASSED (EXIT 0)."
