# HILLS v7.0 — Deliverable D11: Simulated Independent IEEE Transactions Peer Review

- **Target Venue Evaluated**: *IEEE Transactions on Computer-Aided Design of Integrated Circuits and Systems (TCAD)* / *IEEE Transactions on Computers (TC)* (12–14 page full paper standard)
- **Reviewed Manuscript**: `research_v7/hills_v70_ieee_trans.tex` + `D1–D9` + Ubuntu CI Run `52910807240`
- **Review Policy**: Strictly critical, uninflated peer review. Every objection is grounded in actual code and receipts.

---

## Reviewer A — Formal Methods Specialist

### Summary
The authors present HILLS Layer~A, a narrow-waist `i32` fixed-point IR with explicit saturating and round-to-nearest-even (Q16.16/Q32.32) semantics, backed by dual-solver (Z3~5.5.0 + CVC5~1.5.0) primitive equivalence proofs, per-kernel SMT mutation ablation, and cross-compiler/RTL differential testing.

### Strengths
1. **Exemplary honesty in formal scoping**: Clearly distinguishes Theorem~1 (proved per-primitive in both Z3 and CVC5) from Conjecture~1 (unproved compiler-body soundness).
2. **Dual-solver primitive verification**: Proving all 7 `QF_BV` obligations independently in Z3 and CVC5—especially the pure-32-bit `qdiv16` inductive remainder non-overflow invariant at $b = I_{\min}$—is genuinely rigorous and removes single-solver trust risk.
3. **Convincing mutation ablation**: Demonstrating 60/60 (100%) Z3 detection vs.\ 52/60 (86.67%) stratified testing with 0/12 (0%) benign FPR quantifies why SMT gating matters.

### Weaknesses & Required Revisions
1. **[Major] No mechanized compiler-body proof**: Proving 7 arithmetic primitives does not prove that `emitC99`, `emitWasmBinary`, or `emitVerilog2005` preserve IR semantics across control flow (`if/else`, `for`, `mem_load/store`). At minimum, mechanizing expression lowering for a core subset in Lean~4 would substantially elevate the formal contribution.
2. **[Major] Absence of a static Q-format type system**: Representing all values as untyped `i32` allows silent semantic bugs (e.g., adding a raw integer to a Q16.16 value). A static `Q<m,f>` type system with soundness proof is expected for a Transactions-level PL/FM paper.
3. **[Minor] Open front-end defect (`V7-F1`)**: The fuzzer honestly uncovered 417/5,000 `unknown_fn` inputs accepted at parse time. This should be fixed before submission rather than merely documented.

**Reviewer A Recommendation**: **Major Revision** *(would be Minor Revision for IEEE Embedded Systems Letters)*.

---

## Reviewer B — Compiler Systems Specialist

### Summary
HILLS trades general-purpose expressiveness and IR optimization passes for a minimal, total, syntax-directed lowering pipeline targeting C99, pure-32-bit MCU C99, Rust, WebAssembly, and Verilog-2005.

### Strengths
1. **Outstanding cross-compiler differential evidence**: 484,000 evaluations across GCC~15.2 (`-O0/-O2/-O3/-Os`), Clang~21.1 (`-O0/-O2/-O3/-Os`), Pure-32-bit MCU, Rust~1.100.1, WASM, and Icarus Verilog with 0 mismatches on independent Ubuntu CI (Run `52910807240`).
2. **Candid compiler-sensitivity reporting**: Reporting both GCC (where HILLS C99 beats hand-written saturating Q16.16 by 1.40$\times$) and Clang (where hardware `float32` `sqrtss` beats HILLS by 10.1$\times$) along with exact $n=30$ 95% CIs and `.text` code sizes is refreshingly honest.

### Weaknesses & Required Revisions
1. **[Major] Narrow runtime benchmark suite**: The $n=30$ throughput comparison only measures one kernel (`K3`). To substantiate compiler-systems claims at Transactions scale, evaluate all 6 kernels (`K1–K6`) plus at least 2 multi-loop DSP/control workloads (e.g., 32-tap FIR, PID cascade).
2. **[Major] Parser fragility and zero optimizations**: The regex-assisted JS front-end is not a production-grade parser, and zero IR optimization causes 2.58$\times$--4.69$\times$ `.text` bloat on `K3` when helpers are inlined. Quantify non-inlined (`noinline`) vs.\ inlined code-size/latency trade-offs.
3. **[Minor] Minor repo hygiene**: `src/index.mjs` still exports `HILLS_VERSION = "6.3.0"`.

**Reviewer B Recommendation**: **Major Revision**.

---

## Reviewer C — Hardware–Software Co-Design Specialist

### Summary
The paper addresses a real cyber-physical engineering problem: eliminating C signed-overflow UB and CPU/GPU floating-point FMA drift while generating lockstep software and Verilog-2005 RTL from a single specification.

### Strengths
1. **Real end-to-end SW--RTL co-verification**: Running identical random + boundary vectors through JS, WASM, GCC/Clang C99, Rust, and `iverilog` Verilog-2005 RTL with 0 bit mismatches is solid, reproducible co-design evidence.
2. **Freestanding pure-32-bit MCU mode**: Eliminating 64-bit `libgcc` helpers while preserving bit-exactness with 64-bit C99 and RTL is practically valuable for Cortex-M0+ and RV32IMC deployments.

### Weaknesses & Required Revisions
1. **[Major] Simulation-only hardware validation**: Behavioral `iverilog` simulation and static timing do not measure physical FPGA LUT/DSP utilization post-route, gate-level SDF glitches, or physical STM32/ECP5 power (mW). At least one real development board measurement is strongly recommended for IEEE TCAD/TC.
2. **[Minor] Missing visual figures**: The LaTeX draft has clean tables but lacks compiled architecture, pipeline, and latency-distribution figures.

**Reviewer C Recommendation**: **Major Revision** *(for IEEE TCAD/TC)* / **Accept with Minor Revision** *(for IEEE ESL)*.

---

## Associate Editor Synthesis & Editorial Decision

- **Consensus Strengths**: Unusually high reproducibility (3 independent green Ubuntu CI runs with version-controlled machine receipts), rigorous dual-solver primitive proofs, 484,000 zero-mismatch cross-compiler/RTL checks, and exemplary academic candor (zero hype, zero hidden failures).
- **Consensus Blockers for Full IEEE Transactions (TCAD / TC / TSE)**:
  1. Fix `V7-F1` and expand the $n=30$ benchmark suite from 1 kernel (`K3`) to all 6+ kernels.
  2. Strengthen the formal contribution via either a static `Q<m,f>` type checker or a mechanized Lean~4 proof of a core lowering pass.
  3. Add compiled vector figures (`pdflatex`) and, if targeting TCAD, one physical MCU/FPGA board measurement.
- **Official Simulated AE Recommendation**:
  - **Full IEEE Transactions (TCAD / TC / TSE)**: **Major Revision**
  - **IEEE Embedded Systems Letters (4-page short journal)**: **Minor Revision (Submission-Ready)**
