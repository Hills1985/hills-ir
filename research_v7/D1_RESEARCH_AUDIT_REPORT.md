# HILLS v7.0 — Deliverable D1: Complete Research Audit & Positioning Report

- **Audit Date**: 2026-12-31
- **Repository Root**: `E:\Zcode\hills-ir`
- **Upgrade Branch**: `v7.0-research-upgrade` (branched from `v6.4-fyp-upgrade` @ `a51d398`; `main` @ `c7448d3` and `v6.4-fyp-upgrade` preserved untouched)
- **Audit Standard**: Strict Evidence-Before-Claims (Part I–III of HILLS v7.0 Master Prompt). Every technical claim is tagged with an explicit evidence class:
  - **[A]** Implemented and directly verified by source-code inspection
  - **[B]** Supported by automated tests
  - **[C]** Supported by simulation or experimental measurement
  - **[D]** Formally proved with a reproducible proof artifact
  - **[E]** Supported by published literature
  - **[F]** Reasonable engineering inference
  - **[G]** Proposed future work

---

## 1. Original Repository State & Complete Inventory

### 1.1 Branch & Commit Baseline
| Item | Recorded Value | Evidence |
| :--- | :--- | :--- |
| Base Branch (`v6.4-fyp-upgrade`) | `a51d398` (`HILLS v6.4.0: repack Zenodo zip and sync SHA256SUMS after U8 CI update`) | `[A]` `git log -n 3` |
| Untouched `main` | `c7448d3` (`HILLS v6.3.0: add live GitHub Hills1985/hills-ir + Zenodo DOI`) | `[A]` `git branch -a` |
| Total Non-Git Files | **289** files across 17 top-level directories | `[A]` directory walk |
| Independent Ubuntu CI Baseline | Run `52907157135` (`ubuntu-latest`, `commit 1056669`, 28 s, `completed / success`) | `[B]` GitHub Actions |

### 1.2 Directory Inventory (289 Non-Git Files)
| Directory | File Count | Role in Repository | In Scope for IEEE Transactions Core? |
| :--- | :---: | :--- | :---: |
| `src/` | 21 | Core Node.js ESM compiler (12 `.mjs`), Python reference/portable compiler (5 `.py`), C/Rust/CUDA AI op helpers (3 files), barrel `index.mjs` | **Layer A only** (5 `.mjs` + `hills_portable_core.py`); Layer B explicitly excluded |
| `artifacts_v64/` | 77 | Real compiler-emitted `.c` (18), `.h` (2), `.v` (28), `.sv` (6), `.sby` (6), `.lean` (11), `.hills` (6) | **Yes** |
| `proofs/` | 66 | Formal Z3/CVC5/Yosys verification scripts (`.py`) and JSON measurement receipts | **Yes (audited individually)** |
| `experiments/` | 44 | Historical v1–v6 experiment scripts and logs | **Reference only** |
| `paper_arxiv_ieee_v60/` | 27 | v6.1/v6.3/v6.4 papers, FYP HTML/PDF, Zenodo zip, audit/changelog | **Prior drafts** |
| `tests/` | 9 | Local & Colab harness generators + v6.1/v6.3 verification runners | **Yes** |
| `benchmarks/` | 8 | Colab benchmark notebooks (v3.1–v5.8) | **Historical** |
| `colab/` | 7 | Colab runner scripts | **Historical** |
| `tools/` | 5 | `emit_v64_verified_artifacts.mjs`, portable build & packagers | **Yes** |
| `examples/` | 3 | `examples/skill_kernels/game_score.hills` + hybrid skill example | **Yes** |
| `.github/` | 2 | `workflows/ci.yml` (v1–v5 full suite) & `workflows/verify.yml` (v6.4 gate) | **Yes** |
| `bin/`, `types/`, `docs/`, `demo/`, `dist/`, root | 16 | CLI `bin/hills.mjs`, `types/index.d.ts`, `Makefile`, `reproduce.sh`, `package.json`, `CITATION.cff`, `README.md` | **Yes** |

### 1.3 Critical Two-Layer Architectural Discovery (`[A]`)
Direct inspection of `src/` reveals that `hills-ir` is **not** a single monolithic compiler; it contains two distinct layers:
- **Layer A — Core Narrow-Waist Fixed-Point Compiler & Per-Kernel Verification Pipeline (~8,462 LOC)**:
  - `src/hills_narrow_waist.mjs` (`2,589` lines): Multi-dialect parser, alpha-normalized canonical IR, 11 core code emitters (`js`, `python`, `csharp`, `c99`, `rust`, `wgsl`, `luau`, `verilog2005`, `wasm`, `java`, `go`).
  - `src/hills_hal_sal_v60.mjs` (`1,553` lines): Extended hardware/mobile emitters (`c99_simd_hal`, `wasm_simd128`, `cuda_hal`, `metal_msl`, `swift`, `kotlin`, `verilog_pipelined_axi`, `verilog_area_fsm`).
  - `src/hills_v61_formal_budget.mjs` (`528` lines): Static `@budget` analyzer, Lean 4 proof emitter (`emitLean4`), SymbiYosys miter emitter (`emitSymbiYosysEquivMiter`).
  - `src/hills_v62_multicore_hdl.mjs` (`1,400` lines): Multi-core SoA C99 / pure-32-bit MCU C99 / multi-thread Rust / stage-cut Verilog / CUDA grid-stride / space TMR Verilog emitters.
  - `src/hills_v63_avionics_space.mjs` (`1,182` lines): MISRA C:2023 emitter & static rule auditor, `Q32.32` C99 header, per-stage scrub TMR Verilog emitter, Z3 DO-178C MC/DC synthesizer.
  - `src/hills_portable_core.py` (`1,210` lines): Standalone Python reference evaluator, `.hills` lowerer, and Z3 bridge.
- **Layer B — Adjacent v1–v5 Application Modules (~4,500+ LOC, Out of Core Compiler Scope)**:
  - `hills_core.mjs`, `hills_ai_ops_v46.mjs`, `hills_lossless_accel.mjs`, `hills_v4_omni_mind.mjs`, `hills_v44_exact_100pct.mjs`, `hills_host_shell_v43.mjs`, `hills_storage_antisurge.mjs`, `hills_importer.py`, `hills_reference.py`.
  - **Editorial Decision**: An IEEE Transactions paper MUST scope strictly to **Layer A** and explicitly exclude Layer B so the manuscript presents one coherent scientific thesis rather than a kitchen-sink systems dump.

---

## 2. Real Compilation Pipeline & Architecture Map (`[A]`)

```mermaid
flowchart LR
    S["Surface Source (.hills / C / Rust / Py / JS)"] --> P["parseSurfaceToCanonicalIr\n(PREC_C / PREC_PY, hills_narrow_waist.mjs:L567)"]
    P --> AN["alphaNormalizeIr\n(Alpha-Canonical JSON AST + semanticSha256, L466)"]
    AN --> BG["Static Analysis Gate\n(analyzeStaticBudget, auditMisraC2023StaticRules)"]
    AN --> FV["Per-Kernel Formal Emitters\n(Z3 MC/DC & Unbounded Seq Proofs, emitLean4, emitSymbiYosysEquivMiter)"]
    AN --> SW["Syntax-Directed Software Lowering\n(No general opt passes: C99, MISRA C, MCU32, Rust, WASM, JS, Py, Go, Java, C#, Swift, Kotlin, Luau)"]
    AN --> GPU["GPU Shader/Kernel Lowering\n(CUDA HAL, WGSL, Metal MSL [emit-only])"]
    AN --> RTL["Synthesizable RTL Lowering\n(Verilog-2005, AXI Pipelined, Area FSM, Stage-Cut, Scrub-TMR)"]
```

### 2.1 Component-by-Component Audit Table (`[A]`)
| Component | File(s) & LOC | Input → Output | Key Algorithms / Mechanisms | Current Status & Tests | Known Weaknesses (`[A]`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Surface Parser** | `hills_narrow_waist.mjs` (L134–465) | Multi-dialect source → raw AST | Dialect-aware operator precedence (`PREC_C` vs `PREC_PY` fixing `x & 1 == 0`); regex/recursive-descent statement & expression parsing | `[A][B]` Tested in `verify_narrow_waist_v2/v3.py`, `verify_v63_*` | Regex-assisted statement splitter; no formal grammar parser generator (ANTLR/PEG); limited error recovery diagnostics; untested under systematic grammar fuzzing. |
| **Canonical IR & Alpha-Normalizer** | `hills_narrow_waist.mjs` (L466–799) | Raw AST → Alpha-canonical IR + `semanticSha256` | Deterministic alpha-renaming of params/locals; bounded `for` (`<= 64`), masked 256-word scratchpad (`idx & 255`); single scalar type `i32` | `[A][B]` Tested across K1–K6 & v3–v6 suites | **No static fixed-point format type checker** (all values are `i32`; Q16.16 semantics reside in operators, not types); **0 general IR optimization passes** (direct lowering only). |
| **Fixed-Point Intrinsics** | `hills_narrow_waist.mjs`, `hills_portable_core.py`, `hills_v63_avionics_space.mjs` | 14 explicit `i32` intrinsics + `Q32.32` C99 header | `qmul16`, `sqmul16`, `qmul16_rne`, `qdiv16`, `qsqrt16`, `sadd32`, `ssub32`, `smul32`, `sdiv32`, `sdot4_i8`, `tdot8`, `clamp`, `ct_select`, `mul_cmp` | `[A][B][D]` Unbounded Z3 proofs for `qdiv16`, `qsqrt16`, `Q32.32` RNE | `qmul16` (truncating) vs `qmul16_rne` (round-to-nearest-even) coexistence requires explicit semantic disambiguation in D3. |
| **C99 / MISRA / MCU32 Emitters** | `hills_narrow_waist.mjs` (L1135), `hills_v62_multicore_hdl.mjs`, `hills_v63_avionics_space.mjs` | Canonical IR → C99 / MISRA C:2023 / pure-32-bit MCU C | Emits explicit helper functions avoiding signed-overflow UB; static MISRA regex/AST rule auditor (`auditMisraC2023StaticRules`) | `[A][B]` Ubuntu CI GCC `-Werror` passed (`Run 52907157135`) | **Not yet differentially tested across GCC vs Clang at `-O0/-O2/-O3/-Os` against Reference Interpreter**; MISRA auditor is a lightweight built-in check, not a certified commercial analyzer (e.g., Polyspace/PC-lint). |
| **WASM / Rust / Managed Emitters** | `hills_narrow_waist.mjs`, `hills_hal_sal_v60.mjs` | Canonical IR → hand-encoded `.wasm`, Safe Rust, JS, Py, Go, Java, C#, Swift, Kotlin, Luau | Direct LEB128 WASM binary encoder (`emitWasmBinary` L1884); `#![no_std] #![forbid(unsafe_code)]` Rust | `[A][B]` WASM & Rust tested in `ci.yml`; JS/Py tested locally | Non-RTL backends rely on stratified differential vectors, NOT mechanized compiler correctness proofs. |
| **RTL / Verilog & Formal Emitters** | `hills_narrow_waist.mjs` (L1626), `hills_v61_formal_budget.mjs`, `hills_v62/v63` | Canonical IR → Verilog-2005 / AXI / FSM / Stage-Cut / Scrub-TMR + `.sby` + `.lean` | Unrolled combinational & sequential radix-2 div/sqrt RTL; 3-channel TMR voter; SymbiYosys miter & Lean 4 theorem emitter | `[A][C][D]` 77 emitted files in `artifacts_v64/`; Z3 proofs run locally (`2,953.84 ms`) | Local Windows lacks `iverilog`/`verilator`/`yosys`/`sby`/`lean` (must execute via Ubuntu CI or external machine); no physical FPGA board power/timing measurement. |
| **CLI & Packaging** | `bin/hills.mjs`, `src/index.mjs`, `package.json`, `Makefile`, `reproduce.sh` | CLI commands + one-command verification | `make verify` / `reproduce.sh` runs 4-step verification chain | `[A][B]` Verified in clean clone + Ubuntu CI (`Run 52907157135`) | **Version string drift discovered (`[A]`)**: `package.json` = `"6.4.0"`, `src/index.mjs` (`HILLS_VERSION`) = `"6.3.0"`, `hills_narrow_waist.mjs` (`HILLS_WAIST_VERSION`) = `"6.1.0"`. |

---

## 3. Evidence & Receipt Audit Findings (Honest Discrepancies Found)

1. **Duplicate Receipt File Discovered (`[A]`)**:
   - `proofs/hills_v62_multicore_fpga_mcu_all100m_receipt.json` and `proofs/hills_v63_avionics_space_multicore_all100m_receipt.json` are **byte-identical** (`10,666` bytes, `SHA-256: 1F1FE05DCDA6061D4C485B97186FBC8334F11A376AE1726BA268FE0DEB184679`).
   - *Action*: Must NEVER be counted as two independent experimental campaigns in v7.0.
2. **Version Constant Drift (`[A]`)**:
   - `src/index.mjs:L7` exports `HILLS_VERSION = "6.3.0"` and `src/hills_narrow_waist.mjs:L102` exports `HILLS_WAIST_VERSION = "6.1.0"`, while `package.json` is `"6.4.0"`.
3. **Local vs. CI Toolchain Reality (`[A]`)**:
   - **Local Windows host**: `node`, `python 3.10`, `z3`, `cvc5 1.5.0`, `numpy 1.21.4` are installed; `gcc`, `clang`, `rustc`, `iverilog`, `verilator`, `yosys`, `sby`, `lean`, `pdflatex` are **NOT** installed locally.
   - **GitHub Actions (`ubuntu-latest`)**: Available and already verified (`Run 52907157135`, 28 s); can install `gcc`, `clang`, `rustc`, `iverilog`, `verilator`, `yowasp-yosys`, `z3-solver`, `cvc5` to produce real, independently reproducible multi-compiler and RTL simulation receipts in Sprints 2–3.
4. **Proof Scope vs. Testing Scope (`[A][D]`)**:
   - **Formally Proved (`[D]`)**: Unbounded radix-2 `qdiv16` & `qsqrt16` invariants, `Q32.32` RNE bounds, `sdot4_i8` accumulator range, DO-178C MC/DC test-vector synthesis (`28/28` reachable pairs on K2/K5/K6 + `6` UNSAT defensive bounds), and 60-mutant Z3 detection (`60/60`, `0/12` FPR) — all run via Z3 in Python.
   - **Tested / Simulated (`[B][C]`)**: Cross-backend bit-exactness across software/GPU/RTL targets (`10^8`–`10^9` vectors in Colab/local receipts), 8-thread `libfixmath64` throughput comparison (`n = 1` campaign), and Verilator/ECP5 static timing.
   - **Not Yet Proved (`[G]`)**: Mechanized soundness of the JavaScript compiler implementation itself (no CompCert-style compiler-level refinement proof).

---

## 4. Traceability Matrix (Core Claims vs. Real Evidence)

| Research Claim | Evidence Class | Implementation Location | Test / Experimental Evidence | Formal Evidence | Audit Status |
| :--- | :---: | :--- | :--- | :--- | :---: |
| Multi-dialect parsing into alpha-canonical `i32` IR (`semanticSha256`) | `[A][B]` | `src/hills_narrow_waist.mjs:L134–671` | `proofs/verify_narrow_waist_v2.py`, `v3.py` | None (parser unverified) | **SUPPORTED (with fuzzing gap)** |
| Total, UB-free Q16.16 saturating / RNE arithmetic primitives | `[A][B][D]` | `src/hills_narrow_waist.mjs`, `src/hills_portable_core.py`, `src/hills_v63_avionics_space.mjs` | `reproduce.sh` (Ubuntu CI `Run 52907157135`) | `proofs/prove_v63_seq_div_sqrt_unbounded.py`, `hills_v63_do178c_mcdc_misra_q3232_local_proof.json` | **PROVED (per-primitive Z3)** |
| 60-mutant detection (100% Z3 vs 86.67% 64-vec diff, 0% FPR, `n=5`) | `[B][C][D]` | `proofs/run_v64_mutation_ablation.py` | `proofs/hills_v64_mutation_ablation_receipt.json` (`95% CI [994.33, 1102.98] ms`) | Z3 BV equivalence checks per mutant | **SUPPORTED** |
| Emitted C99 preserves HILLS semantics across compilers & `-O0..-O3` | `[B]` *(partial)* | `src/hills_narrow_waist.mjs:L1135`, `src/hills_v63_avionics_space.mjs` | Only `gcc -Werror` syntax/compile checked in `verify.yml` | None for compiler lowering | **GAP (P0 for Sprint 2)** |
| End-to-end Interpreter vs C99 vs Verilog RTL bit-exactness | `[B][C]` *(partial)* | `emitC99`, `emitVerilog2005`, `emitVerilogTrueStageCutAndSpatialV62` | Prior Colab receipts; not yet in unified local/CI differential harness | Per-kernel `.sby` miter emitted (`artifacts_v64/formal/*.sby`) | **GAP (P0 for Sprint 2)** |
| Fair multi-run (`n >= 30`) performance & code-size baseline comparison | `[C]` *(partial)* | `tests/run_local_v63_gtx1650_dotnet_all1billion.py` | `n = 1` 8-thread `libfixmath64` shootout (`32.61` vs `163.71 MEvals/s`) | N/A | **GAP (P1 for Sprint 3)** |
| Physical FPGA / STM32 board power & Apple `metal_msl` execution | `[G]` | `emitMetalMsl` (`hills_hal_sal_v60.mjs`) | None (no physical board / no macOS host) | None | **UNVERIFIED (Future Work)** |

---

## 5. Phase 2 — Research Positioning & Novelty Assessment (§6–§8)

### 5.1 Evaluation of Working Title & Recommended Defensible Positioning
- **Proposed Working Title**: *"HILLS: A Formally Verified Fixed-Point Intermediate Representation for Deterministic Cross-Platform Compilation"*
- **Critical Reviewer Risk (`[F]`)**: Calling the IR itself *"Formally Verified"* invites an immediate rejection/major-revision objection from Formal Methods reviewers (Reviewer A), because HILLS does **not** mechanize a compiler correctness proof of its JavaScript emitter (unlike CompCert/CakeML); instead, it uses **direct syntax-directed lowering of a restricted total fixed-point IR paired with automated per-kernel SMT translation/property validation**.
- **Recommended Defensible Working Title**:
  > **HILLS: A Total Fixed-Point Narrow-Waist IR with Automated Per-Kernel SMT Validation for Deterministic Software–Hardware Compilation**
- **Central Thesis (One Coherent Scientific Claim)**:
  > By restricting safety-critical numerical kernels to a total, bounded, single-type (`i32`) fixed-point narrow-waist IR with explicit saturating and round-to-nearest-even arithmetic semantics—and avoiding complex IR optimization passes in favor of direct syntax-directed lowering backed by automated per-kernel SMT validation—HILLS achieves deterministic, bit-exact execution across heterogeneous software (C99/Rust/WASM) and synthesizable RTL (Verilog) targets while catching arithmetic overflow, rounding, and boundary faults that stratified testing misses.

### 5.2 Structured Comparison Against Prior Systems (`[E]`)
| System | Primary Objective | Arithmetic Model | Verification Approach | Targets | Relationship & Gap Addressed by HILLS |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **CompCert** | Verified general-purpose C compiler | ISO C99 integers & IEEE-754 floats (UB excluded) | Mechanized Coq proof of compiler passes | x86, ARM, PowerPC, RISC-V | Gold standard for compiler-body proof, but no Q16.16 total fixed-point IR, no RTL synthesis, no multi-substrate bit-exactness across GPU/WASM/FPGA. |
| **LLVM / MLIR** | Retargetable optimizing compiler infra | General integers/floats + custom dialects | Unverified passes (external tools like Alive2) | CPUs, GPUs, accelerators | Far broader scope & performance, but floating-point FMA/reassociation and C UB break bit-exact cross-substrate determinism without manual hardening. |
| **Alive2** | Bounded translation validation for LLVM IR | LLVM IR bit-vectors & UB/poison | Automated Z3 SMT per-pass validation | LLVM IR → LLVM IR | Validates LLVM optimizations; does not define a total cross-substrate fixed-point IR or emit synthesizable Verilog/MISRA C. |
| **CIRCT / HLS (Vitis, LegUp)** | C/MLIR to RTL hardware synthesis | Arbitrary bit-width integers / ap_fixed | Mostly simulation; emerging formal (K-CIRCT) | FPGA/ASIC RTL | Targets hardware generation, not bit-exact lockstep across 20 heterogeneous software + GPU + RTL substrates from one canonical IR. |
| **libfixmath / CMSIS-DSP** | Fixed-point math libraries in C | Q16.16 / Q15 / Q31 | Unit tests (no SMT/RTL co-generation) | C / ARM Cortex-M | Library-level only; no IR, no automated Z3 gate, no Verilog/WASM/Rust co-emission. |
| **HILLS (Layer A)** | Deterministic narrow-waist safety-kernel IR | Total `i32` + explicit Q16.16 / Q32.32 saturating & RNE ops | Per-kernel Z3/CVC5 SMT + Lean/SBY miter emission + cross-compiler/RTL differential testing | C99/MISRA/MCU, Rust, WASM, GPU, Verilog RTL | **Narrower than LLVM/CompCert by design**: trades general-purpose expressiveness and optimization for total semantics, low-TCB direct lowering, and unified SW+HW bit-exactness. |

### 5.3 Honest Answers to the 7 Novelty Questions (§8)
1. **What does HILLS do that existing systems do not?** Combines a total, bounded, alpha-canonical fixed-point narrow-waist IR with direct SW+HW lowering and an automated per-kernel SMT gate (covering overflow, RNE rounding, radix-2 sequential invariants, and MC/DC).
2. **Is this technically significant?** Yes for safety-critical embedded/cyber-physical kernels (FOC shields, glideslope, braking/BMS guards) where C signed-overflow UB and CPU/GPU float FMA drift cause real failures, *provided* cross-compiler and SW-vs-RTL equivalence are rigorously demonstrated.
3. **Is it supported by implementation?** Partially today (`[A][B][D]` for IR, emitters, Z3 proofs, 60-mutant ablation, Ubuntu CI), with **two P0 experimental gaps** (cross-compiler GCC/Clang `-O0..-O3` differential testing and unified C99-vs-RTL simulation differential testing) that we can close in Sprint 2.
4. **Is it theoretically interesting?** Moderately — the formal semantics of total Q16.16/Q32.32 arithmetic and the trade-off between zero-optimization direct lowering vs. per-kernel translation validation are crisp and clean, though not a new theorem-proving paradigm.
5. **Can it be independently evaluated?** Yes — already verified on independent GitHub Actions Ubuntu (`Run 52907157135`), and Sprint 2–3 will expand the CI to GCC + Clang + Rust + Icarus Verilog.
6. **What will a skeptical reviewer challenge?** (i) No mechanized compiler-body proof; (ii) no static Q-format type system; (iii) no physical FPGA/MCU board power measurements; (iv) single-run (`n=1`) GPU throughput numbers; (v) performance overhead vs. hand-tuned C/float.
7. **What smallest evidence makes this Transactions-defensible?** Closing **P0 + P1** below in Sprints 2–3: formal operational & fixed-point semantics (D2/D3), dual-solver Z3+CVC5 verification, automated GCC/Clang (`-O0/-O2/-O3/-Os`) + Rust + Icarus Verilog end-to-end differential & fuzz testing on Ubuntu CI, and `n >= 30` fair baseline benchmarks (`libfixmath`, saturating C99, float32) with 95% CI.

---

## 6. Prioritized Roadmap (`P0–P3`) for Sprints 2–4 (§31)

| Priority | Item | Concrete Action & Deliverable | Target Sprint |
| :---: | :--- | :--- | :---: |
| **P0** | **Formal Semantics (D2 & D3)** | Write exact mathematical operational semantics & fixed-point specification matching *only* implemented Layer A ops (`hills_narrow_waist.mjs` + `hills_portable_core.py`). | Sprint 2 |
| **P0** | **Cross-Compiler & SW–RTL Differential Testing** | Build & run automated differential suite: Reference Interpreter vs GCC (`-O0/-O2/-O3/-Os`) vs Clang (`-O0/-O2/-O3/-Os`) vs Rust vs Icarus Verilog (`iverilog`) on Ubuntu CI + local parser/fuzzer harness. | Sprint 2 |
| **P0** | **Dual-Solver Cross-Check** | Run Z3 + CVC5 (`1.5.0`, both installed locally!) on core fixed-point lemmas to eliminate single-solver trust risk. | Sprint 2 |
| **P1** | **Fair `n >= 30` Baseline Benchmarks (D5 & D6)** | Measure compile time, verification time, `.text` code size, and runtime throughput (`n >= 30`, median + 95% CI) vs `libfixmath`, saturating C99, and native `float32` on Ubuntu CI. | Sprint 3 |
| **P1** | **IEEE Transactions Manuscript (D7, D8, D9)** | Draft complete IEEE Transactions two-column English LaTeX manuscript (`hills_v70_ieee_trans.tex`) with verified citations and reproducible artifact instructions. | Sprint 3 |
| **P2** | **Code Hygiene Fixes** | Unify `HILLS_VERSION` in `src/index.mjs` and `HILLS_WAIST_VERSION` in `src/hills_narrow_waist.mjs`; de-duplicate/document identical v6.2/v6.3 receipt files. | Sprint 2 |
| **P2** | **Simulated 3-Reviewer IEEE Peer Review (D11 & D12)** | Conduct critical Formal Methods / Compiler Systems / HW-SW Co-Design reviews + AE decision + honest 1000-point diagnostic score. | Sprint 4 |
| **P3** | **Future Research (Explicitly Out of Scope)** | Static Q-format dependent type system; mechanized Lean 4 soundness proof of emitter; physical STM32/ECP5 board power measurement; macOS `metal_msl` execution. | Future Work |
