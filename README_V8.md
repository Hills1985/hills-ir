# HILLS v8.0 — Reproducible Research Artifact (`README_V8.md`)

**HILLS** is a restricted, total fixed-point narrow-waist intermediate representation (IR) with static Q-format dimensional typing, dual-solver Z3 + CVC5 primitive proofs, Lean 4.37.1 mechanized core lowering soundness, and deterministic software–hardware lowering (C99, Pure-32-bit MCU, Safe Rust, WebAssembly, and Verilog-2005 RTL).

## Quick Reproduction (Ubuntu 24.04 / Linux x86_64)
```bash
git clone --branch v8.0-research-upgrade https://github.com/Hills1985/hills-ir.git
cd hills-ir
pip install z3-solver cvc5
sudo apt-get install -y gcc clang rustc iverilog binutils

# 1. Dual-Solver (Z3 5.5.0 + CVC5 1.5.0) 10/10 Primitive Proofs
python proofs/verify_v80_dual_solver_audit.py

# 2. Lean 4.37.1 Zero-Sorry Proofs + #print axioms Audit
lean proofs/lean4_v80/HillsV8Soundness.lean

# 3. Static Q<m,f> Type Checker (7/7 pos + 12/12 neg) & 10,000-Case Fuzzing (5k/5k)
node tests/verify_v70_qtype_checker.mjs
node tests/fuzz_v70_parser_and_ir.mjs

# 4. 484,000-Eval Cross-Compiler (GCC/Clang -O0..-O3 + MCU32 + Rust) & Verilog-2005 RTL Diff
node tests/verify_v70_cross_compiler_and_rtl_diff.mjs

# 5. Complete K1-K6 + K3 Baselines n=30 Benchmark (Raw CSVs + Median/Mean 95% CIs)
node tests/bench_v80_complete_stats_csv.mjs
```

## Key Deliverables in `v8.0-research-upgrade`
- **IEEE Paper**: `paper/HILLS_v8_IEEE_Paper.tex` & `paper/HILLS_v8_IEEE_Paper.pdf`
- **Technical Reports**: `docs/HILLS_V8_SOURCE_AUDIT.md`, `docs/HILLS_V8_FORMAL_SEMANTICS.md`, `docs/HILLS_V8_LEAN_VERIFICATION_REPORT.md`, `docs/HILLS_V8_SMT_VERIFICATION_REPORT.md`, `docs/HILLS_V8_BENCHMARK_REPORT.md`, `docs/HILLS_V8_REPRODUCIBILITY.md`, `docs/HILLS_V8_IEEE_SUBMISSION_CHECKLIST.md`
- **Raw Benchmark CSVs**: `datasets_v8/all6_kernels_n30_raw.csv`, `datasets_v8/k3_baselines_n30_raw.csv`
- **Changelog**: `CHANGELOG_V8.md`
