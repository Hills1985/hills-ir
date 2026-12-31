# HILLS v7.0 — Deliverable D6: Experimental Results & Critical Analysis

- **Primary Receipt**: `proofs/hills_v70_fair_baselines_n30_receipt.json` (generated on Ubuntu CI Run `52910807240`, commit `a5f585f`, `2026-12-31T05:46:54Z`)
- **Supporting Receipts**: `proofs/hills_v70_cross_compiler_rtl_diff_receipt.json`, `proofs/hills_v70_dual_solver_receipt.json`, `proofs/hills_v70_parser_fuzz_receipt.json`, `proofs/hills_v64_mutation_ablation_receipt.json`

---

## 1. Runtime Latency & Throughput (`n = 30`, K3 `aiot_auto_cbf_shield`, `[C]`)

Workload: $30 \text{ runs} \times 500{,}000 \text{ evals/run} = 15{,}000{,}000$ evaluations per baseline on AMD EPYC 9V45 (`ubuntu-latest`).

| Baseline & Compiler (`-O3`) | Median (ns/eval) | Mean ± SD (ns/eval) | 95% CI (ns/eval) | Median Throughput (MEvals/s) | XOR Checksum | Exact Match vs HILLS? |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **HILLS C99 (64-bit, GCC 15.2)** | **28.52** | 28.58 ± 0.70 | `[28.32, 28.84]` | **35.07** | `-239450` | **EXACT** |
| **HILLS Pure-32-bit MCU (GCC 15.2)** | 87.71 | 90.60 ± 7.67 | `[87.74, 93.46]` | 11.40 | `-239450` | **EXACT** |
| **Hand-Sat Q16.16 C99 (GCC 15.2)** | 40.00 | 39.90 ± 0.88 | `[39.57, 40.23]` | 25.00 | `-239450` | **EXACT** |
| **Strict `float32` C99 (GCC 15.2)** | 21.61 | 21.59 ± 0.44 | `[21.42, 21.75]` | 46.27 | `-238974` | Diverges (float rounding) |
| **Naive 32-bit Wrap C99 (GCC 15.2)** | 7.26 | 7.24 ± 0.13 | `[7.19, 7.29]` | 137.79 | `-272751` | **Corrupted (overflow)** |
| **HILLS C99 (64-bit, Clang 21.1)** | 44.76 | 44.89 ± 0.62 | `[44.66, 45.12]` | 22.34 | `-239450` | **EXACT** |
| **HILLS Pure-32-bit MCU (Clang 21.1)** | 100.57 | 100.33 ± 1.28 | `[99.85, 100.81]` | 9.94 | `-239450` | **EXACT** |
| **Hand-Sat Q16.16 C99 (Clang 21.1)** | 22.64 | 22.84 ± 1.09 | `[22.43, 23.25]` | 44.16 | `-239450` | **EXACT** |
| **Strict `float32` C99 (Clang 21.1)** | **4.44** | 4.45 ± 0.11 | `[4.41, 4.49]` | **225.46** | `-238974` | Diverges (float rounding) |

### Critical Interpretation (Honest Analysis)
1. **Bit-Exact Determinism Verified**: All four HILLS compiler/mode builds (`gcc`/`clang` × `64-bit`/`mcu32`) produce the identical checksum `-239450` across 15,000,000 evaluations (`all_hills_checksums_bit_exact: true`).
2. **Compiler-Sensitive Performance**: Under **GCC 15.2 `-O3`**, HILLS C99 (`28.52 ns/eval`) is **1.40× faster** than the hand-written saturating Q16.16 baseline (`40.00 ns/eval`) and only **1.32× slower** than strict `float32` (`21.61 ns/eval`). Under **Clang 21.1 `-O3`**, however, Clang aggressively optimizes `sqrtf` into hardware `sqrtss` (`4.44 ns/eval`, **10.1× faster** than HILLS C99's 24-step integer `qsqrt16`) and optimizes the hand-written saturating baseline to `22.64 ns/eval`. Thus HILLS is well-suited to 1 kHz–100 kHz safety-critical control loops (where `28–100 ns` is `< 0.1%` of a 1 ms frame), but **not** competitive with hardware FPU throughput in high-frequency DSP.
3. **Pure-32-bit MCU Cost**: Eliminating `int64_t` (`-DHILLS_PURE_32BIT_MCU`) incurs a `3.08×` (GCC) / `2.25×` (Clang) runtime overhead on x86_64 in exchange for zero 64-bit `libgcc` dependencies on bare-metal 32-bit MCUs.

---

## 2. Compilation Latency & Object Code Size (`.text` Bytes, `[C]`)

- **HILLS Compiler Latency** (`K3` JS → all 9 targets, `n = 30`): median **`0.9429 ms`**, mean `1.1974 ms`, 95% CI `[0.7195, 1.6753] ms`.
- **Compiled `.text` Section Size (`gcc 15.2 -O3 -c`, `size`)**:

| Kernel | HILLS C99 (64-bit) | HILLS Pure-32-bit MCU | Hand-Sat Q16.16 | Strict `float32` |
| :--- | :---: | :---: | :---: | :---: |
| **K1** (`hills_grade_1000`) | **257 B** | **240 B** | — | — |
| **K6** (`aero_pdg_glideslope`) | **422 B** | **456 B** | — | — |
| **K3** (`aiot_auto_cbf_shield`) | **1,160 B** | **2,109 B** | 495 B | 450 B |

**Honest Code-Size Trade-Off**: For kernels without `qdiv16`/`qsqrt16` (K1, K6), HILLS emits compact `< 500 B` machine code. For K3 (which invokes both 24-step `qsqrt16` and 48-step `qdiv16`), inlining unrolled/looped software division and square root increases `.text` size to `1,160 B` (`2.58×` vs `float32`) and `2,109 B` in pure-32-bit MCU mode (`4.69×` vs `float32`).

---

## 3. Summary of Verification & Ablation Receipts (`[B][C][D]`)
- **Dual-Solver Proofs (`Z3 5.5.0` + `CVC5 1.5.0`)**: `7/7` primitive obligations `UNSAT` in both solvers (`proofs/hills_v70_dual_solver_receipt.json`).
- **Cross-Compiler + RTL Differential (`Run 52910807240`)**: `484,000` evaluations across 13 targets (`WASM`, `GCC -O0/-O2/-O3/-Os/MCU32`, `Clang -O0/-O2/-O3/-Os/MCU32`, `Rust -O`, `iverilog` Verilog-2005) → **`0` mismatches**.
- **60-Mutant + 12-Benign-Control Ablation (`n = 5`)**: Z3 SMT `60/60 (100.0%)` vs 64-vector stratified differential `52/60 (86.67%)`, benign FPR `0/12 (0.0%)`, median `1,020.28 ms`, 95% CI `[994.33, 1,102.98] ms` (`proofs/hills_v64_mutation_ablation_receipt.json`).
- **10,000-Case Parser & JS-vs-WASM Fuzzing**: `5,000/5,000` valid kernels parsed, `0` alpha-invariance mismatches, `1,600` JS-vs-WASM random vectors `0` mismatches, `0` crashes, `1` real front-end allowlist defect (`V7-F1`: `unknown_fn`) honestly logged (`proofs/hills_v70_parser_fuzz_receipt.json`).
