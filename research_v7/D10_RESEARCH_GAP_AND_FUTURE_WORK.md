# HILLS v7.0 — Deliverable D10: Research Gap & Future Work Report

- **Date**: 2026-12-31
- **Branch**: `v7.0-research-upgrade`
- **Purpose**: Prioritized, concrete technical plan to close the remaining gaps between the current verified `v7.0` research baseline (`865 / 1000` honest diagnostic) and a full-length IEEE Transactions acceptance-caliber contribution.

---

## 1. Prioritized Gap Register

| Priority | Gap ID | Concrete Technical Deficit | Effort Estimate | Measurable Closure Criterion |
| :---: | :---: | :--- | :---: | :--- |
| **P0** | **G1** | **Unmechanized Compiler-Body Soundness (Conjecture 1)**: Emitters (`emitC99`, `emitWasmBinary`, `emitVerilog2005`) are validated per-kernel rather than mechanically proved in Lean~4 / Coq. | 2–4 months | Mechanize core `i32` expression lowering (Canonical IR → C99 subset or WASM subset) in Lean~4 with zero `sorry`. |
| **P0** | **G2** | **No Static Q-Format Type System**: All registers share raw `i32`; mixing Q16.16 and raw integers is not rejected statically. | 3–6 weeks | Add static `Q<m,f>` type annotations & inference checker; prove type preservation for Layer~A core ops. |
| **P1** | **G3** | **Front-End Allowlist Defect (`V7-F1`) & Parser Architecture**: 417/5,000 malformed fuzz inputs (`unknown_fn`) pass parsing; parser is regex-assisted JS rather than a formal PEG/LR parser. | 1–2 weeks | Enforce intrinsic allowlist in `parseExpr` (`malformed_rejected = 5,000/5,000`) and replace regex statement splitter with a formal recursive-descent / PEG grammar. |
| **P1** | **G4** | **Single-Kernel `n = 30` Runtime Coverage**: Current `n = 30` fair-baseline throughput table evaluates `K3`; Transactions reviewers expect multi-kernel (`K1–K6` + multi-loop control kernels) `n = 30` tables. | 1 week | Extend `tests/bench_v70_fair_baselines_n30.mjs` to all 6 kernels (`K1–K6`) plus a 64-iteration FIR/PID kernel on Ubuntu CI. |
| **P1** | **G5** | **No Physical Silicon Measurements**: Behavioural `iverilog` and static `nextpnr-ecp5` timing do not substitute for physical STM32 / Lattice ECP5 board power (mW) and cycle-counter measurements. | 2–4 weeks (hardware required) | Flash `K2–K6` onto physical STM32F0 (Cortex-M0+) and Lattice ECP5-85F dev board; record hardware cycle counts and INA219 power telemetry. |
| **P2** | **G6** | **Code Hygiene & LaTeX Figures**: Sync `HILLS_VERSION` in `src/index.mjs` (`6.3.0` → `7.0.0`), deprecate/remove duplicate v6.2/v6.3 receipt copy, and compile `hills_v70_ieee_trans.tex` with `pdflatex` + vector PDF architecture/latency plots. | 2–3 days | Zero version drift across repo; `pdflatex` compiles cleanly with 0 overfull hboxes and 4+ vector figures. |
| **P3** | **G7** | **Apple `metal_msl` Execution & Gate-Level SDF Radiation**: Requires macOS Metal host and post-route SDF/proton-beam testbed. | Hardware-gated | Execute `metal_msl` on macOS Apple Silicon; run post-route SDF glitch simulation. |
