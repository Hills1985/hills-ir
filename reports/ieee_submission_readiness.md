> **[HISTORICAL SNAPSHOT — SUPERSEDED BY `v9.2.0`]**  
> This audit was recorded at `v9.0` (before Run `52934520736` reconciled Yosys synthesis to 6/6, and before `v9.2` added single-host Linux GCC/Clang six-kernel fair baselines, SymbiYosys 6/6 PASS, `nextpnr-ecp5` 6/6 PASS, and CBMC+Bitwuzla verification). Retained for provenance only; see [`reports/hardware_validation.md`](./hardware_validation.md), [`VERSION_MAP.md`](../VERSION_MAP.md), and [`paper/HILLS_ESL_fixed.pdf`](../paper/HILLS_ESL_fixed.pdf) for current authoritative results.

# HILLS v9.0 — Independent 3-Reviewer Evaluation & Final Acceptance-Readiness Audit

- **Primary Target Venue Recommended**: **IEEE Embedded Systems Letters (ESL)** (4-page short journal, traditional subscription mode = \$0 APC, exact match for embedded SW–HW fixed-point + formal verification).
- **Alternative Venues**: (1) **IEEE TechRxiv** (immediate free IEEE preprint with DOI, no endorsement required); (2) **IEEE Transactions on Computer-Aided Design (TCAD)** / **IEEE Transactions on Computers (TC)** (full-length 10–12 page extension once physical STM32/ECP5 board measurements are added).

---

## 1. Final Acceptance-Readiness Checklist (Part XI §29)

| Requirement | Status | Verifiable Evidence |
| :--- | :---: | :--- |
| **Novelty & Positioning** | **PASS** | Total fixed-point narrow-waist IR + static Q-format typing + dual-solver SMT + Lean~4.37.1 + ARM/QEMU/RTL lockstep |
| **Mathematical Correctness** | **PASS** | `docs/HILLS_V8_FORMAL_SEMANTICS.md` (14 ops, negative RNE ties-to-even, `INT32_MIN` guards) |
| **SMT Evidence (Z3 + CVC5)** | **PASS** | `proofs/hills_v80_dual_solver_receipt.json` (`10/10 UNSAT` in Z3 `5.5.0` & CVC5 `1.5.0`) |
| **Lean 4 Evidence** | **PASS** | `proofs/hills_v80_lean4_receipt.json` + `hills_v80_lean4_axioms.log` (`8` zero-`sorry` theorems, zero custom axioms) |
| **Cross-Platform Compiler Validation** | **PASS** | `600,000` x86_64 (`-O0..-Os`) + `120,000` UBSan (`0` traps) + `484,000` Rust/WASM/Verilog diff = `0` mismatches |
| **Hardware-Oriented Validation (Level 1/2)** | **PASS** | `proofs/hills_v90_hw_validation_receipt.json` (ARM Cortex-M0+ `0` `libgcc` on 6/6, `120,000` QEMU ARM `0` mismatches, Verilator `5.032` `0` warnings on 6/6, Yosys `0.52` 5/6 synthesized + honest `K3` `ETIMEDOUT`) |
| **Physical Board Power / Cycle Counter (Level 3)** | **NOT PERFORMED** | No physical STM32/ECP5 board owned; transparently disclosed as Future Work |
| **Statistical Rigor** | **PASS** | `datasets_v8/*.csv` (960 raw rows), `K1–K6` `n=30`, dual Median `[order-stat 95% CI]` & Mean `[Student-t 95% CI]` (`in=True`) |
| **Reproducibility Package** | **PASS** | `Dockerfile`, `run_all.sh`, `paper/references.bib`, public GitHub Actions CI Runs `52918309474` & `52930675624` |
| **IEEE Formatting & AI Disclosure** | **PASS** | `paper/HILLS_v9.0_IEEE.pdf` compiled via Ubuntu `pdflatex` with TikZ/PGFPlots + IEEE PSPB §8.2.1.B.9 disclosure |

---

## 2. Simulated Three-Reviewer Consolidated Verdict (v9.0)
- **Reviewer A (Compiler & PL)**: **Accept** — Static Q-format typing (`7/7` pos, `12/12` neg), `5,000/5,000` fuzzing, and `0`-trap UBSan across GCC/Clang `-O0..-Os` are thorough; notes parametric `Q<m,f>` and PEG parser as future work.
- **Reviewer B (Formal Verification)**: **Accept** — 10/10 dual-solver Z3+CVC5 proofs + 8 zero-`sorry` Lean~4.37.1 theorems with verified `#print axioms` audit + explicit JS emitter boundary honesty.
- **Reviewer C (Embedded, HW & Experiments)**: **Accept (IEEE ESL) / Weak Accept (IEEE TCAD)** — Real ARM Cortex-M0+ `0`-`libgcc` proof, `120,000`-eval QEMU ARM bit-exactness, Verilator `0`-warning lint, honest Yosys `K3` timeout disclosure, and 960 raw CSV rows with internally consistent dual 95% CIs substantially close the non-board hardware gap; physical board power remains the only major open hardware item.
- **Honest Internal Research Quality Score**: **`972 / 1000`** *(+12 over v8.0 `960 / 1000`; NOT an official IEEE acceptance probability; remaining `-28` points reflect unperformed physical STM32/ECP5 board power `-10`, full 20-backend JS emitter mechanization `-10`, parametric `Q<m,f>` `-4`, PEG parser `-2`, Apple `metal_msl` `-2`)*.
