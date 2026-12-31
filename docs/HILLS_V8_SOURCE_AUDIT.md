# HILLS v8.0 — Source Code & Repository Audit (`docs/HILLS_V8_SOURCE_AUDIT.md`)

- **Audit Date**: 2026-12-31
- **Baseline Commit**: `d29ac0c` (`v7.0-research-upgrade`), upgraded on branch `v8.0-research-upgrade` (`main`, `v6.4-fyp-upgrade`, `v7.0-research-upgrade` preserved untouched).
- **Audit Scope**: Complete component-level audit of Layer~A core compiler, type checker, SMT/Lean~4 verification artifacts, benchmark/fuzz suites, and CI workflows.

---

## 1. Component-by-Component Source Audit

| Component | Filename | Purpose | Verification Status | Defects Identified in v7.0 Audit | v8.0 Remediation & Regression Tests |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Core Compiler & IR** | `src/hills_narrow_waist.mjs` (2,601 LOC) | Multi-dialect parser (`PREC_C`/`PREC_PY`), alpha-canonical IR (`semanticSha256`), 11 core emitters | Differentially tested (484k evals, 0 mismatches); 10k fuzzing | `V7-F1` (`unknown_fn` accepted at parse time) fixed in v7.0; `HILLS_WAIST_VERSION` remains `"6.1.0"` for legacy script compat | Preserved backward compatibility; regression tested via `fuzz_v70_parser_and_ir.mjs` (`5,000/5,000` valid, `5,000/5,000` malformed rejected) |
| **Static Q-Format Checker** | `src/hills_qtype_checker_v70.mjs` (194 LOC) | Static dimensional typing over `{Q16, I32, I8X4, BOOL, LIT}` | Automated suite (`7/7` pos, `12/12` neg); formal uniqueness proved in Lean~4 (`qtype_expr_deterministic`) | Generalized `Q<m,f>` arbitrary fractional width not yet implemented | Documented exact scope (restricted Q-format compatibility discipline) in `docs/HILLS_V8_FORMAL_SEMANTICS.md` & Lean~4 `HasQType` |
| **Extended HAL / Formal / Multicore Emitters** | `src/hills_hal_sal_v60.mjs`, `hills_v61_formal_budget.mjs`, `hills_v62_multicore_hdl.mjs`, `hills_v63_avionics_space.mjs` | SIMD, MCU32, MISRA C:2023, AXI/FSM/Stage-Cut/Scrub-TMR RTL, Lean~4/SBY emitters | MISRA `-Werror`, MCU32 GCC/Clang diff, `iverilog` RTL diff | `metal_msl` remains `SOURCE_EMITTED_AWAITING_TARGET_SDK` (no macOS host) | Explicitly classified as emit-only; zero fabricated claims |
| **Lean~4 Formal Proofs** | `proofs/lean4_v80/HillsV8Soundness.lean` | Machine-checked zero-`sorry` soundness for `CoreExpr`, `CoreStmt`, `forLoop`, `memStore`/`memLoad`, and `HasQType` | **Formally proved in Lean~4.37.1** (`sorry_count = 0`, `#print axioms` audited) | v7.0 covered only `CoreExpr` + `letBind/ifElse/seq` (no loops, memory, or `HasQType`) | Expanded to 8 zero-`sorry` theorems + explicit `#print axioms` CI log |
| **Dual-Solver SMT Suite** | `proofs/verify_v80_dual_solver_audit.py` | Independent Z3~5.5.0 & CVC5~1.5.0 `QF_BV` proofs | **Formally proved (`10/10 UNSAT` in both solvers)** | v7.0 had 7 obligations; lacked explicit negative RNE ties-to-even, `clamp` idempotence, and `abs32` non-negativity | Added 3 new obligations (10/10 UNSAT in ~8 s); receipt `hills_v80_dual_solver_receipt.json` |
| **Statistical Benchmark Suite** | `tests/bench_v80_complete_stats_csv.mjs` | `n = 30` benchmarks across `K1–K6` & `K3` 5-baseline with raw CSV export | Verified on Ubuntu~24.04 CI (`v80-research-ci.yml`) | **Two v7.0 defects caught**: (1) `K3` MCU32 table placed Median (`87.71 ns`) next to Mean's 95% CI (`[87.74, 93.46] ns`); (2) `K2/K4/K5` checked `rawIr.outputCount` instead of `rawIr.num_outputs` | Fixed `rawIr.num_outputs > 1` projection for all 6 kernels; exported raw per-run CSVs (`datasets_v8/*.csv`); reported BOTH Median `[order-stat 95% CI]` AND Mean `[Student-t 95% CI]` |
| **Entry Barrel & CLI** | `src/index.mjs`, `bin/hills.mjs` | Unified SDK export & CLI | Tested via `npm test` / `reproduce.sh` | `HILLS_VERSION` synced from `6.3.0` → `7.0.0` | Preserved all exports for full backward compatibility |

---

## 2. Backend Verification Classification Matrix (Part 8)

| Backend Target | Verification Class | Exact Evidence & Scope Boundary |
| :--- | :---: | :--- |
| **Core IR Abstract Lowering Model** | **A. Formally Proven** | Lean~4.37.1 zero-`sorry` (`HillsV8Soundness.lean`, 8 theorems, `#print axioms` clean) |
| **Fixed-Point Arithmetic Primitives (10 ops)** | **A. Formally Proven** | Dual-solver Z3~5.5.0 + CVC5~1.5.0 `QF_BV` (`10/10 UNSAT`, `hills_v80_dual_solver_receipt.json`) |
| **C99 (64-bit) & Pure-32-bit MCU (`-DHILLS_PURE_32BIT_MCU`)** | **C. Differentially Tested** | 400,000 evals across GCC~15.2 & Clang~21.1 (`-O0/-O2/-O3/-Os` + MCU32), `0` mismatches; `K1–K6` `n=30` bit-exact checksums |
| **WebAssembly~1.0 Binary (`emitWasmBinary`)** | **C. Differentially Tested** | 40,000 benchmark evals + 1,600 random fuzz evals vs JS reference, `0` mismatches |
| **Safe Rust (`#![forbid(unsafe_code)]`)** | **C. Differentially Tested** | 40,000 evals (`rustc 1.100.1 -O`), `0` mismatches |
| **Verilog-2005 RTL (`emitVerilog2005`)** | **B/C. Simulation + Miter Emitted** | 4,000 `iverilog/vvp` behavioral RTL evals (`0` mismatches); `.sby` miters emitted in `artifacts_v64/formal/` |
| **Apple `metal_msl`** | **D. Emit-Only (Untested)** | `SOURCE_EMITTED_AWAITING_TARGET_SDK` (no macOS host available) |
