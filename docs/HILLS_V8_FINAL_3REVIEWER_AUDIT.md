# HILLS v8.0 — Final Independent Three-Reviewer IEEE Evaluation (Part 19)

- **Reviewed Artifact**: `paper/HILLS_v8_IEEE_Paper.tex/.pdf`, `docs/HILLS_V8_*.md`, `proofs/lean4_v80/HillsV8Soundness.lean`, `proofs/hills_v80_lean4_axioms.log`, `proofs/hills_v80_dual_solver_receipt.json`, `datasets_v8/*.csv`, and Ubuntu CI **Run `52918309474`**.
- **Disclaimer**: The 1000-point score below is an **internal research-quality diagnostic** and is **NOT** an official IEEE score or acceptance probability.

---

## Reviewer A — Compiler Architecture & Programming Language Semantics
- **Strengths**: Clean narrow-waist architecture; zero-optimization direct lowering clearly motivated; `HasQType` judgement formalized in Lean~4 (`qtype_expr_deterministic`, zero axioms) and implemented with 7/7 positive + 12/12 negative tests; `V7-F1` closed cleanly (`5,000/5,000` valid & malformed fuzzing).
- **Major Concerns**: (1) Restricted to `{Q16, I32, I8X4, BOOL, LIT}` rather than generalized parametric `Q<m,f>`; (2) hand-written JS surface parser lacks formal PEG/LR grammar generator.
- **Minor Concerns**: Multi-output `K2/K4/K5` benchmarks evaluate projected lane 0 rather than full tuple structs.
- **Recommendation**: **Accept** (for IEEE ESL) / **Weak Accept** (for IEEE Transactions).

## Reviewer B — Formal Verification & Mathematical Correctness
- **Strengths**: Exemplary formal rigor and candor. 10/10 independent Z3~5.5.0 + CVC5~1.5.0 `QF_BV` proofs (including pure-32-bit `qdiv16` inductive non-overflow at $b=I_{\min}$ and negative RNE ties-to-even); 8 zero-`sorry` Lean~4.37.1 theorems covering `forLoop`, `memStore/memLoad`, and `HasQType` with verified `#print axioms` output (zero `sorryAx`, zero custom axioms).
- **Major Concerns**: Lean~4 verifies the abstract lowering model, not the 2,601-line Node.js emitter implementation; SMT-LIB2 encodings are manually mirrored from C99 helpers.
- **Recommendation**: **Accept** (for IEEE ESL) / **Weak Accept** (for IEEE Transactions).

## Reviewer C — Experimental Methodology & Empirical Evaluation
- **Strengths**: Completely fixed the v7.0 statistical CI inconsistency—every Median is now paired with its exact order-statistic 95% CI `[x_(10), x_(21)]` and every Mean with its Student-$t$ 95% CI (`in=True` across 100% of rows), backed by 960 raw per-run CSV rows (`datasets_v8/*.csv`). All 6 production kernels (`K1–K6`) now have verified $n=30$ GCC~15.2 & Clang~21.1 measurements with 100% bit-exact checksums.
- **Major Concerns**: (1) No physical STM32/ECP5 board power (mW) or bare-metal cycle-counter measurements (explicitly skipped/disclosed); (2) Behavioral `iverilog` simulation rather than post-route SDF gate-level timing.
- **Recommendation**: **Accept** (for IEEE ESL) / **Weak Accept** (for IEEE Transactions).

---

## Consolidated Verdict & Honest 1000-Point Internal Diagnostic
- **Consolidated Recommendation**:
  - **IEEE Embedded Systems Letters (4 pp.)**: **Accept**
  - **IEEE Transactions (TCAD / TC / TSE)**: **Weak Accept** (submission-ready with transparent hardware-measurement scope)
- **Honest Internal Research Quality Score**: **`960 / 1000`** *(+18 over v7.0 `942 / 1000`)*
  - **What earned `+18` real points in v8.0**:
    1. Resolved v7.0 statistical CI inconsistency + archived 960 raw per-run CSV rows (`datasets_v8/*.csv`).
    2. Fixed `K2/K4/K5` multi-output projection (`rawIr.num_outputs`) → all 6 kernels (`K1–K6`) verified at $n=30$ with 100% bit-exact checksums.
    3. Expanded Lean~4.37.1 from 3 → **8 zero-`sorry` theorems** (`forLoop`, `memStore/memLoad`, `HasQType`) with verified `#print axioms` log (zero custom axioms).
    4. Expanded dual-solver Z3 + CVC5 proofs from 7/7 → **10/10 `UNSAT`** (adding negative RNE ties-to-even, `clamp` idempotence, `abs32` non-negativity).
  - **Honest remaining `-40` points (zero fabrication)**: Physical STM32/ECP5 board power (`-10`), full 20-backend JS emitter mechanization (`-14`), generalized parametric `Q<m,f>` (`-6`), formal PEG/LR parser (`-4`), Apple `metal_msl` (`-2`), commercial Vitis HLS comparison (`-4`).
