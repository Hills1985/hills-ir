# HILLS v7.0 — Deliverable D4: Correctness & Verification Report

- **Date**: 2026-12-31
- **Branch**: `v7.0-research-upgrade`
- **Verified Independent Ubuntu CI Run**: **Run `52910027185`** (`commit d33ddf3c45b6eeeb86bfb51c196fa0dd9ccf56c2`, `ubuntu-latest`, `2026-12-31T05:39:15Z` → `05:40:06Z`, 51 s, `completed / success`)
- **Public CI URL**: `https://github.com/Hills1985/hills-ir/actions/runs/52910027185`
- **Evidence Discipline**: Every verification result below strictly distinguishes `[D]` machine-checked SMT proofs, `[B]` automated differential/fuzz tests, `[C]` RTL simulation, and `[G]` unresolved proof obligations.

---

## 1. Dual-Solver Formal Proofs (Theorem 4.2 — `[D]`)

Script: `proofs/verify_v70_dual_solver_primitives.py`
Receipt: `proofs/hills_v70_dual_solver_receipt.json`
Solvers (local Windows & Ubuntu CI): **Z3 `5.5.0`** and **CVC5 `1.5.0`** (independent SMT-LIB 2.6 `QF_BV` runs).

| Proof Obligation | Domain Covered | Z3 Verdict & Time | CVC5 Verdict & Time | Status |
| :--- | :--- | :---: | :---: | :---: |
| `sadd32_pure32_vs_i64_spec` | All $2^{64}$ pairs $(a,b)\in\mathbb{Z}_{32}^2$ | `unsat` (18.52 ms) | `unsat` (18.14 ms) | **`[D]` PROVED** |
| `ssub32_pure32_vs_i64_spec` | All $2^{64}$ pairs $(a,b)\in\mathbb{Z}_{32}^2$ | `unsat` (15.61 ms) | `unsat` (9.24 ms) | **`[D]` PROVED** |
| `hills_sar_portable_vs_bvashr` | All $2^{64}$ pairs $(a,s)\in\mathbb{Z}_{32}^2$ | `unsat` (22.84 ms) | `unsat` (21.22 ms) | **`[D]` PROVED** |
| `qmul16_rne_hi_lo_vs_i64_spec` | All $2^{64}$ product words $(\text{hi},\text{lo})$ | `unsat` (12.70 ms) | `unsat` (17.83 ms) | **`[D]` PROVED** |
| `qdiv16_pure32_rem_no_u32_overflow` | Inductive step $0 < u_b \le 2^{31},\; \text{rem} < u_b$ | `unsat` (28.05 ms) | `unsat` (129.88 ms) | **`[D]` PROVED** |
| `qsqrt16_peak_rem_fits_u32` | All $x \in [1, 2^{31}-1]$ (`r <= 11,863,283`, `4r+3 <= 47,453,135`) | `unsat` (190.81 ms) | `unsat` (153.74 ms) | **`[D]` PROVED** |
| `sdot4_i8_exact_closed_interval` | All $2^{64}$ packed `int8x4` pairs (`[-65024, 65536]`) | `unsat` (1,342.47 ms) | `unsat` (5,951.98 ms) | **`[D]` PROVED** |

**Result**: **7 / 7 obligations proved `UNSAT` independently in both Z3 `5.5.0` and CVC5 `1.5.0`**, eliminating single-solver trust risk for the core arithmetic primitives.

---

## 2. End-to-End Cross-Compiler & Software–RTL Differential Verification (`[B][C]`)

Script: `tests/verify_v70_cross_compiler_and_rtl_diff.mjs`
Executed on independent **Ubuntu GitHub Actions Run `52910027185`** (Step 8: `completed / success`).

### 2.1 Verified Target Matrix Across 4 Representative Kernels
Kernels tested: `K1_grade_1000`, `K3_aiot_cbf_shield` (contains `sdot4_i8`, `qmul16_rne`, `qsqrt16`, `qdiv16`, `sadd32`, `clamp`, `ct_select`), `K6_aero_pdg_glideslope`, and `K_game_score_assign` (mutable `if` assignments).

| Target / Toolchain | Flags / Mode | Vectors per Kernel | Total Evaluations (4 Kernels) | Bit Mismatches vs JS Reference | Evidence Class |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **WebAssembly 1.0** (`emitWasmBinary`) | Node v20 V8 WASM | 10,000 | 40,000 | **0** | `[B]` |
| **GCC C99** (`-O0, -O2, -O3, -Os`) | `-std=c99 -Wall -Wextra -Werror` | 10,000 × 4 opts | 160,000 | **0** | `[B]` |
| **Clang C99** (`-O0, -O2, -O3, -Os`) | `-std=c99 -Wall -Wextra -Werror` | 10,000 × 4 opts | 160,000 | **0** | `[B]` |
| **GCC Pure-32-bit MCU C99** | `-O2 -DHILLS_PURE_32BIT_MCU` | 10,000 | 40,000 | **0** | `[B]` |
| **Clang Pure-32-bit MCU C99** | `-O2 -DHILLS_PURE_32BIT_MCU` | 10,000 | 40,000 | **0** | `[B]` |
| **Safe Rust** (`#![forbid(unsafe_code)]`) | `rustc -O` | 10,000 | 40,000 | **0** | `[B]` |
| **Verilog-2005 RTL** (`emitVerilog2005`) | `iverilog -g2005` + `vvp` | 1,000 | 4,000 | **0** | `[C]` |
| **TOTAL (Run `52910027185`)** | **13 cross-compiler & RTL configs** | — | **484,000** | **0** | **`[B][C]` PASS** |

**Key Significance**: Zero bit drift across GCC vs Clang and across `-O0 / -O2 / -O3 / -Os` confirms empirically that HILLS's unsigned-wrap and explicit-helper C99 lowering avoids UB-induced optimizer divergence across both major C compiler front-ends and matches hand-encoded WASM, Safe Rust, and Verilog-2005 RTL simulation bit-for-bit.

---

## 3. Parser, Alpha-Canonicalization & JS-vs-WASM Fuzzing (`[B]`)

Script: `tests/fuzz_v70_parser_and_ir.mjs`
Receipt: `proofs/hills_v70_parser_fuzz_receipt.json` (1,145.05 ms local; also passed Ubuntu CI Step 7).

| Metric | Measured Result | Interpretation |
| :--- | :---: | :--- |
| Randomly generated valid `.hills` kernels parsed | **5,000 / 5,000** (100.0%) | Zero parser failures on valid generated grammar subset |
| Alpha-renaming invariance (`semanticSha256` equality) | **5,000 / 5,000** (0 mismatches) | Deterministic content-addressing invariant holds under variable/function renaming |
| Random-kernel JS vs WASM differential execution | **200 kernels × 8 vectors = 1,600** (0 mismatches) | Bit-exactness extends beyond fixed benchmark kernels to randomly composed ASTs |
| Malformed / adversarial inputs tested | **5,000** (0 uncaught crashes) | 4,583 cleanly rejected; **417 (`unknown_fn` class) unexpectedly accepted** |

### 3.1 Honest Defect Discovered by Fuzzing (Recorded, Not Hidden)
- **Defect `V7-F1`**: `parseSurfaceToCanonicalIr` does not reject unknown function call identifiers (e.g., `unknown_fn(a, 1)`) against the 15-intrinsic allowlist during front-end parsing; rejection is deferred to downstream C/Rust/WASM compilation.
- **Status**: Documented as an open `P2` front-end hardening item (strictly preserving backward compatibility during Sprint 2; recommended fix is an explicit intrinsic allowlist check in `parseExpr`).

---

## 4. Prior Verified Formal & Mutation Evidence (Carried Forward from v6.4)
- **Unbounded Sequential Radix-2 Proofs** (`proofs/prove_v63_seq_div_sqrt_unbounded.py`): Z3 `UNSAT` (`2,953.84 ms`) (`[D]`).
- **60-Mutant + 12-Benign-Control Ablation** (`proofs/hills_v64_mutation_ablation_receipt.json`, `n = 5`): Z3 SMT `60/60 (100.0%)`, 64-vector stratified diff `52/60 (86.67%)`, benign FPR `0/12 (0.0%)`, median `1,020.28 ms`, 95% CI `[994.33, 1,102.98] ms` (`[B][D]`).
- **DO-178C MC/DC Synthesis** (`proofs/hills_v63_do178c_mcdc_misra_q3232_local_proof.json`): `28/28` reachable pairs + `6` UNSAT defensive bounds across K2/K5/K6 (`[D]`).

---

## 5. Unresolved Formal Proof Obligations (`[G]` — Future Work)
1. **Compiler-Body Mechanized Soundness (Conjecture 4.4)**: The JavaScript code emitters (`emitC99`, `emitRust`, `emitWasmBinary`, `emitVerilog2005`) are not mechanically proved in Coq/Lean 4; equivalence rests on per-primitive dual-solver SMT proofs + per-kernel differential testing (`484,000` evaluations) and `.sby` miter emission.
2. **Gate-Level Post-Route RTL Equivalence**: `iverilog` simulation validates behavioral Verilog-2005 RTL (`[C]`), not post-place-and-route gate-level SDF timing or physical FPGA silicon.
3. **Static Q-Format Type Soundness**: No static dimensional type checker exists yet to prevent accidental mixing of Q16.16 and raw `i32` values.
