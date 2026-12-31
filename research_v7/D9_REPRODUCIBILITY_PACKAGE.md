# HILLS v7.0 — Deliverable D9: Reproducibility Package Guide

- **Repository**: `https://github.com/Hills1985/hills-ir`
- **Branch**: `v7.0-research-upgrade`
- **Verified Public CI Runs**:
  - v6.4 Baseline Gate: `https://github.com/Hills1985/hills-ir/actions/runs/52907157135` (`completed / success`, 28 s)
  - v7.0 Sprint 2 Cross-Compiler + RTL Diff: `https://github.com/Hills1985/hills-ir/actions/runs/52910027185` (`completed / success`, 51 s)
  - v7.0 Sprint 3 Full Suite (`Dual-Solver + 10k Fuzz + 484k Cross-Compiler/RTL Diff + n=30 Baselines`): **`https://github.com/Hills1985/hills-ir/actions/runs/52910807240`** (`completed / success`, receipts committed at `a5f585f`)

---

## 1. Environment & Dependencies
- **OS**: Ubuntu 24.04 / Linux x86_64 (for full GCC + Clang + Rust + Icarus Verilog suite) or Windows 10/11 (for Node + Python + Z3 + CVC5 subset).
- **Required Tools**:
  - `node >= 20`, `python >= 3.10`
  - Python packages: `pip install z3-solver cvc5`
  - Linux native toolchain: `sudo apt-get install -y gcc clang rustc iverilog binutils`

## 2. Exact One-Command Reproduction Sequence
```bash
git clone --branch v7.0-research-upgrade https://github.com/Hills1985/hills-ir.git
cd hills-ir
pip install z3-solver cvc5

# 1. Dual-Solver (Z3 + CVC5) Fixed-Point Primitives Proof (7/7 UNSAT)
python proofs/verify_v70_dual_solver_primitives.py

# 2. 10,000-Case Parser, Alpha-Invariance & JS-vs-WASM Fuzzing
node tests/fuzz_v70_parser_and_ir.mjs

# 3. 484,000-Eval Cross-Compiler (GCC/Clang -O0..-O3, MCU32, Rust) & Verilog-2005 RTL Diff
node tests/verify_v70_cross_compiler_and_rtl_diff.mjs

# 4. n = 30 Fair Multi-Baseline Benchmark (95% CI & .text Code Size)
node tests/bench_v70_fair_baselines_n30.mjs

# 5. Legacy v6.4 Gate (MC/DC, Unbounded Radix-2, 77 Emitted Artifacts, 60-Mutant Ablation)
bash reproduce.sh
```

## 3. Generated Machine-Readable Receipts
| Receipt File | Contents |
| :--- | :--- |
| `proofs/hills_v70_dual_solver_receipt.json` | Z3 `5.5.0` + CVC5 `1.5.0` per-obligation verdicts & runtimes (`7/7 UNSAT`) |
| `proofs/hills_v70_parser_fuzz_receipt.json` | 10,000-case fuzzing counts, JS-vs-WASM bit checks, and `V7-F1` finding |
| `proofs/hills_v70_cross_compiler_rtl_diff_receipt.json` | 484,000 evaluations across 13 targets (`total_mismatches = 0`) |
| `proofs/hills_v70_fair_baselines_n30_receipt.json` | `n = 30` latency/throughput/95% CI, `.text` bytes, and exact checksums |
| `proofs/hills_v64_mutation_ablation_receipt.json` | `n = 5` 60-mutant + 12-benign-control ablation (`60/60` Z3 vs `52/60` diff) |

## 4. What Cannot Be Reproduced Locally Without Specialized Hardware
- Apple `metal_msl` compilation/execution requires macOS with Apple Metal SDK (`SOURCE_EMITTED_AWAITING_TARGET_SDK`).
- Physical FPGA/MCU board power measurements (mW) and proton-beam radiation experiments are not included and are explicitly marked Future Work.
