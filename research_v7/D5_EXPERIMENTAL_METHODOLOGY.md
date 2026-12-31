# HILLS v7.0 — Deliverable D5: Experimental Methodology

- **Scope**: Defines the research questions, baselines, workloads, measurement protocols, statistical methods, and threats to validity for evaluating HILLS Layer A.
- **Reproducibility Anchor**: All Sprint 2–3 experiments execute deterministically on independent GitHub Actions `ubuntu-latest` runners (verified Run `52910807240`, commit `b5beb7a`, receipt commit `a5f585f`).

---

## 1. Research Questions
- **RQ1 (Primitive Soundness)**: Do HILLS's UB-free and pure-32-bit C99 fixed-point primitives match their mathematical specifications across all $\mathbb{Z}_{32}$ / $\mathbb{Z}_{32}^2$ inputs under independent SMT solvers (Z3 and CVC5)?
- **RQ2 (Cross-Compiler & SW–RTL Bit-Exactness)**: Does HILLS maintain zero bit-level divergence across JavaScript, hand-encoded WebAssembly, GCC (`-O0/-O2/-O3/-Os`), Clang (`-O0/-O2/-O3/-Os`), Pure-32-bit MCU C99, Safe Rust (`-O`), and Verilog-2005 RTL simulation (`iverilog/vvp`)?
- **RQ3 (Verification Gate Fault-Detection Power)**: How effectively does the Z3 symbolic gate detect injected overflow, rounding, sign, boundary, and TMR mutants compared against stratified differential testing, and what is its false-positive rate on semantics-preserving transformations?
- **RQ4 (Performance, Code Size & Safety Trade-Offs)**: What are the compilation latency, `.text` object code size, and runtime throughput costs of HILLS C99 and Pure-32-bit MCU modes relative to fair C99 baselines (`hand-written saturating Q16.16`, `strict IEEE-754 float32`, and `unprotected naive 32-bit Q16.16`)?

---

## 2. Experimental Environment (`[A][C]`)
| Parameter | Independent Ubuntu CI Host (`Run 52910807240`) | Local Windows Host (Dual-Solver & Fuzzing) |
| :--- | :--- | :--- |
| **OS / Kernel** | Linux `7.0.0-1024-azure` x86_64 | Windows 10/11 x86_64 |
| **CPU** | AMD EPYC 9V45 96-Core Processor (4 vCPUs allocated) | Local x86_64 host |
| **Node.js / Python** | Node `v20.20.2`, Python `3.11` | Node `v22.22.0`, Python `3.10` |
| **C Compilers** | `gcc (Ubuntu 15.2.0-16ubuntu1) 15.2.0`, `Ubuntu clang version 21.1.8 (6ubuntu1)` | N/A (deferred to Ubuntu CI) |
| **Rust & RTL Sim** | `rustc 1.100.1`, `Icarus Verilog 12.0 (stable)` | N/A (deferred to Ubuntu CI) |
| **SMT Solvers** | `z3-solver`, `cvc5` | `Z3 5.5.0`, `CVC5 1.5.0` |

---

## 3. Fair Baselines & Why Each Is Included
1. **HILLS C99 (64-bit helpers, GCC `-O3` & Clang `-O3`)**: Standard hosted C99 target with explicit UB-free helpers.
2. **HILLS Pure-32-bit MCU (`-DHILLS_PURE_32BIT_MCU`, GCC `-O3` & Clang `-O3`)**: Freestanding mode eliminating all `int64_t`/`uint64_t` calls (for Cortex-M0+ / RV32IMC).
3. **Hand-Written Saturating Q16.16 C99 (`libfixmath`-style)**: Fair apples-to-apples fixed-point C99 implementation using `int64_t` saturation and integer square root (no IR, no SMT gate, no RTL co-emission).
4. **Strict IEEE-754 `float32` C99 (`-O3 -lm`)**: Hardware FPU performance ceiling; evaluated honestly for both speed advantage and bit-level divergence from Q16.16.
5. **Unprotected Naive 32-bit Q16.16 C99**: Demonstrates silent signed-overflow wrap failure when `v_pos > 46,340` ($0.707\text{ m/s}$).

---

## 4. Measurement & Statistical Protocol
- **Warm-up**: 10,000 unmeasured evaluations prior to timing loops; `volatile int32_t sink` XOR checksum prevents dead-code elimination while verifying bit-exactness across all 15,000,000 evaluations per baseline.
- **Repetitions & CI**: $n = 30$ independent timed runs × $500{,}000$ evaluations/run ($15{,}000{,}000$ total evaluations per baseline) using `clock_gettime(CLOCK_MONOTONIC)`. Reported with **median, mean, min–max, standard deviation, and two-tailed 95% Student-$t$ confidence intervals** ($t_{0.975, 29} = 2.04523$).
- **Code Size**: Measured directly via GNU `binutils` `size` on `-c -O3` object files (`.text` section in bytes).
- **Historical High-Volume Campaigns**: Prior v6.3 $10^9$-vector GPU/CPU receipts (`2.75 × 10^{10}` total) are cited separately as single-run (`n = 1`) stress-validation campaigns and never conflated with the $n = 30$ CI benchmark.
