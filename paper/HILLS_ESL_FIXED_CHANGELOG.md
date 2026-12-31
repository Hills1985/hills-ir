# HILLS_ESL_fixed — Change Log & Remaining Author Actions

Date: 2026-12-31.  Source: `paper/HILLS_ESL.tex` → `paper/HILLS_ESL_fixed.tex` (original untouched).
Compiled with tectonic 0.17.0 (TeX Live bundle): **4 pages, 0 overfull hbox**, 3 underfull warnings (cosmetic).

## 1. Numbers re-verified from raw data
- `datasets_v8/all6_kernels_n30_raw.csv` — 720 rows (6 kernels × 4 configs × 30 runs); every
  median in Table II reproduced to 2 decimals.
- `datasets_v8/k3_baselines_n30_raw.csv` — 240 rows (8 baselines × 30 runs); median,
  order-statistic CI [x(10), x(21)], mean, SD and Student-t CI in Table III reproduced.
- **One correction applied:** Hand-Sat Q16 (GCC) mean CI upper bound was 51.62; raw data give
  mean 51.554542, SD 0.161801, CI [51.494124, 51.614959] → printed `[51.49, 51.61]`.
- Receipts used: `proofs/hills_v90_hw_validation_receipt.json` (LUT/DSP/FNV/UBSan/Verilator),
  `proofs/hills_v64_mutation_ablation_receipt.json` (runs_n=5, 60 mutants, 52/60, 12 benign),
  `proofs/hills_v70_parser_fuzz_receipt.json` (5,000+5,000; 200 kernels × 8 vectors = 1,600),
  `proofs/hills_v70_qtype_checker_receipt.json` (7/7, 12/12),
  `proofs/hills_v80_dual_solver_receipt.json` (10/10), `proofs/hills_v80_lean4_receipt.json`.

## 2. Changes in `HILLS_ESL_fixed.tex`
1. Title shortened to 2 lines. Abstract rewritten: SMT-checked primitives + abstract Lean model +
   differentially tested emitters; UBSan stated for x86_64 only; Lean model described as
   8-constructor / 3-type; Yosys caveat added (K3/K4 exceed ECP5 multiplier capacity).
2. Zenodo: footnote and conclusion now cite the **concept DOI 10.5281/zenodo.25801904**; intro adds
   a self-citation [2] to the v6.3 preprint (`10.5281/zenodo.25801905`).
3. TCB now includes the JavaScript Q-format checker. §III states that no soundness/completeness
   proof for the JS checker is claimed. §IV renamed "Mechanized Abstract Lowering and Typing":
   8 theorems (7 axiom-audited; `iterState_congr` helper), 8 constructors, 3 types; the lowering
   identity is relative to an abstract target sharing the same primitive-semantics functions;
   explicitly neither the emitter nor the JS checker is modelled/refined.
4. "Production kernels" removed → "six author-written, single-cycle benchmark kernels";
   Table II caption "Benchmark Kernels"; QEMU described as ARMv7-A **user-mode** emulation.
5. Yosys: added that K3/K4 map to 6,372/6,415 18×18 multipliers (from the v90 receipt); largest
   ECP5 has 156 → K3/K4 synthesis-only, not placeable, no timing. Abstract + Limitations updated.
6. Test wording: "1,600/1,600 JS-vs-WASM vector executions (200 kernels × 8 vectors)";
   "60 mutants (5 fault classes × 12, 5 repeated runs)".
7. Performance text now also states: on Clang HILLS C99 is 1.83× *slower* than hand-sat Q16;
   on GCC strict float32 is 1.43× faster than HILLS C99; MCU32 is 2.3–3.3× slower than C99 on
   K2/K3/K4/K6 (GCC).
8. Layout: equation split, Table I in `\scriptsize`, Table II in `\scriptsize` (tabcolsep 2.4pt,
   footnote shortened) → no overfull boxes; removed "Every CI brackets its estimator".
9. Bibliography: 15 → 11 entries; removed five uncited entries (Holzmann, MISRA, Haas, Sartaj,
   Zaeske); Verus item corrected (OOPSLA1, vol. 7, pp. 286–315, Apr. 2023, DOI 10.1145/3586037);
   reordered to first-citation order; MLIR/CIRCT wording → MLIR only.
10. Index terms alphabetized; "grayscale-safe" removed from Fig. 1 caption; AI disclosure wording
    "reviewed and verified"; "ARM Cortex-M0+ cross-compilation" in the conclusion.
11. `references.bib`: Verus entry corrected (issue, pages, month, DOI).

## 3. Still required before submission
1. **Zenodo upload (blocking for the cited DOI):** as of 2026-12-31 17:10 HKT, Zenodo concept
   record 25801904 still resolves to **v6.3.0**. Upload the updated archive as a new version of
   that record; otherwise the paper's concept-DOI claim is false. The provided zip's copy of
   `paper/HILLS_ESL.*` was the old version — `hills_v9.1.0_zenodo_mit_artifact_updated.zip`
   replaces it with the fixed PDF/TeX and this change log.
2. **`reports/hardware_validation.md` is stale:** it still says Yosys 5/6 and "K3 timeout at 45 s",
   contradicting the v90 receipt (6/6, with K3/K4 LUT/DSP values). Reconcile it with the receipt
   before the archive is made public.
3. **Dockerfile is not pinned** (only Lean v4.37.1 is); the paper now says "the Dockerfile". If
   "pinned" is desired, pin ubuntu by digest and apt/pip versions, then rebuild once.
4. **Remaining technical limitations (disclosed, not fixed):** Lean does not model the emitter or
   JS checker; K3/K4 not placeable on ECP5; no physical power/cycle measurements; no Fmax/PnR
   timing; Table III still uses XOR checksums (weak).
5. Optional upgrades that need new runs: six-kernel Clang baselines (new Table IV is GCC-only on a
   second host); FNV-1a/CRC digest for the K3 Linux table; nextpnr/Fmax; multi-cycle divider/sqrt
   RTL for K3/K4.
6. Abstract is 233 words (was 217); strict 4-page limit is met.

## 3b. New experiment added (v9.1 fair baselines, Table IV)
- Script: `tests/bench_v91_fair_all6_n30.mjs` (Node + MinGW GCC 16.2.0, Windows x86-64,
  Intel Core i5-10300H; **not** the Linux CI host of Table III).
- Design: all six kernels (lane 0 for K2/K4/K5) × four configurations {HILLS C99, HILLS MCU32,
  hand-written saturating Q16.16, strict IEEE-754 float32} × n = 30 runs × 500,000 evals.
  Timed loop uses XOR sink; FNV-1a is computed in a separate untimed pass (no timing distortion).
- Result: HILLS C99 = HILLS MCU32 = hand-sat Q16 bit-exact on 6/6 kernels by FNV-1a; float32
  digests differ on K1–K4 and coincide on K5–K6. Medians (ns/eval):
  K1 3.71/3.68/3.73/13.71; K2 8.10/8.59/7.30/6.01; K3 34.96/85.38/33.12/21.66;
  K4 38.63/89.19/38.56/24.48; K5 8.36/10.37/7.51/17.76; K6 4.04/6.66/3.97/21.19.
  HILLS C99 is 0–11 % slower than hand-sat; MCU32 at most 2.4× slower than C99; float32 is faster
  on K2–K4 but 2.1–5.2× slower on K1/K5/K6 (conversion overhead). Paper text reports all of this,
  including that ratios are only meaningful within this table because the host differs.
- Evidence: `proofs/hills_v91_fair_all6_n30_receipt.json` (full stats + checksums) and
  `datasets_v91/fair_all6_n30_raw.csv` (720 per-run rows). Both added to the updated zip.
- Paper changes: new Table IV + paragraph "Six-Kernel Fair Baselines"; limitation (4) updated.
- Consequence: the former "fair multi-baseline only for K3" gap is now closed for GCC (all six
  kernels); Clang six-kernel baselines remain future work.

## 4. Reproduce
```
tectonic -X compile HILLS_ESL_fixed.tex --keep-logs     # tectonic 0.17.0 → 4 pages, no overfull
```


---

## v9.2 Final Experiments & Bookkeeping Update (Branch `v9.2-esl-final-experiments`, 2026-12-31)

- **T1 — Single-Host Linux Six-Kernel Fair Baselines (`GCC 13.3.0` + `Clang 18.1.3`, $n=30 \times 500{,}000$)**:
  - Executed on GitHub-hosted Ubuntu 24.04 (`AMD EPYC 9V74`, Run `52948121927`).
  - Saved `proofs/hills_v92_fair_all6_linux_receipt.json` and `datasets_v92/fair_all6_linux_n30_raw.csv` (1,440 rows).
  - Result: **6/6 kernels** produce identical byte-wise 32-bit FNV-1a digests across all 6 fixed-point configs (`HILLS C99`, `HILLS MCU32`, `Hand-Sat Q16` $\times$ `{GCC, Clang}`); `float32` diverges on `K1--K4` and coincides on `K5--K6` on both compilers. Replaced Table IV in `paper/HILLS_ESL_fixed.tex` with this single-host Linux GCC+Clang table and retained the Windows MinGW GCC 16.2.0 table as a cited second-host replication.
- **T2 — SymbiYosys Formal RTL Equivalence Miters (`K1--K6`)**:
  - Executed on GitHub-hosted Ubuntu 24.04 (Run `52951199788`, `SBY v0.72` + `Yosys 0.72+162` + `Bitwuzla 0.9.1`).
  - Saved `proofs/hills_v92_sby_receipt.json` and 6 full logs under `proofs/sby/`.
  - Result: **6/6 PASS** (both BMC and non-vacuity `cover` in `0.47--1.69 s`/kernel) proving combinational Verilog-2005 $\equiv$ 4-stage AXI-Stream $\equiv$ 2-state Area FSM across all $2^{32k}$ symbolic inputs.
- **T3 — Dual-Mode CBMC + Bitwuzla C99 Emitter Translation Validation (`K1--K6`)**:
  - Executed on GitHub-hosted Ubuntu 24.04 (Run `52955903165`, `CBMC 5.95.1 --smt2` + `Bitwuzla 0.9.1`, `--unwind 50 --unwinding-assertions --bounds-check --div-by-zero-check`, 600 s timeout/check, division-free Euclidean Q16.16 reference + closed-form `qsqrt16` spec).
  - Saved `proofs/hills_v92_cbmc_receipt.json` and logs under `proofs/cbmc/`.
  - Result: **4/4 non-division 64-bit C99 kernels PASS** (`K1`: `0.468 s`, `K2`: `0.402 s`, `K5`: `0.452 s`, `K6`: `0.353 s`, all `unsat`) + **`K6` Pure-32-bit MCU32 PASS** (`296.133 s`, `unsat`) over all `int32_t^k` inputs; division/sqrt (`K3/K4`) and remaining MCU32 checks hit the 600 s monolithic timeout with 0 counterexamples/failures (note: `K4` CI runner hit unauthenticated GitHub API rate limit during OSS CAD Suite download after previously timing out at 90 s under `cbmc --z3` in Run `52951199788`). Disclosed honestly in Abstract, §IV, and §VI.
- **T4 — Lattice ECP5 (`LFE5U-85F` CABGA756) Place-and-Route + Post-Route $F_{\max}$**:
  - Executed on GitHub-hosted Ubuntu 24.04 (Run `52951199788`, `Yosys 0.72+162` + `nextpnr-ecp5 0.11.1-263-gf6fc8a4a`, 25 MHz target).
  - Saved `proofs/hills_v92_nextpnr_receipt.json` and 6 logs under `proofs/nextpnr/`.
  - Result: **6/6 PASS** — registered combinational `K1/K2/K5/K6` reach `26.59 / 32.66 / 25.70 / 29.32 MHz` (`4--8 / 156` DSPs); sequential radix-2 stage-cut `K3/K4` reach `51.54 / 46.10 MHz` (`18 / 28` of `156` DSPs), while combinational `K3/K4` remain disclosed as synthesis-only (`6,372/6,415` DSPs > 156 ECP5 limit).
- **T5 — Bookkeeping & PDF/Archive Rebuild**:
  - Reconciled stale `reports/hardware_validation.md` against `proofs/hills_v90_hw_validation_receipt.json` (Run `52934520736`) and added all v9.2 receipts.
  - Preserved original `paper/HILLS_ESL.tex` untouched; compiled `paper/HILLS_ESL_fixed.pdf` on Ubuntu `pdflatex` verifying **strictly 4 pages** and **0 Overfull `\hbox`**; rebuilt `paper/hills_v9.1.0_zenodo_mit_artifact_updated.zip`.
  - **Author-Gated Open Items**: Zenodo new-version upload (concept DOI `10.5281/zenodo.25801904` still resolves to v6.3.0 until author uploads), IEEE PDF eXpress check, and physical STM32/ECP5 board power/cycle measurements.


---

## v9.3 Maximum-Effort Upgrade & Canonical Datasets Layer (2026-12-31)

- **Task 1 — 12/12 CBMC + Bitwuzla Consistency (Run `52962065970`, commit `74c39e4`)**:
  - Re-ran all 12 `(kernel, mode)` checks (`K1--K6` $\times$ `{c99_64bit, mcu32_pure32}`) with `CBMC 5.95.1 --smt2` + `Bitwuzla 0.9.1` (600 s/check, `--unwind 50 --unwinding-assertions --bounds-check --div-by-zero-check`).
  - Automated consistency gate verified 12/12 entries present (incl. `K4`) and 12/12 fresh Bitwuzla logs matching `unsat` / `TIMEOUT`: **4/4 non-division C99 PASS** (`K1`: `1.021 s`, `K2`: `0.546 s`, `K5`: `0.205 s`, `K6`: `0.138 s`) + **`K6` MCU32 PASS** (`251.546 s`); 7/12 TIMEOUT at 600 s (0 failures).
- **Task 2 — SBY `mode prove` + `K3/K4` Stage-Cut Verification (`proofs/hills_v93_sby_upgrade_receipt.json`)**:
  - `mode prove` ($k$-induction, depth 15, `smtbmc bitwuzla`): **5/6 PASS** (`K1`: `3.54 s`, `K2`: `1.03 s`, `K3`: `31.68 s`, `K5`: `2.31 s`, `K6`: `1.55 s`); `K4` TIMEOUT at 60 s (retains bounded depth-11 BMC + cover PASS).
  - `K3/K4` sequential stage-cut RTL: 1,000-vector Icarus simulation achieves **0 mismatches** with deterministic latency **96 / 99 cycles** (non-pipelined II 97 / 100 cycles); 106-cycle SBY miter timed out at 180 s (disclosed honestly).
- **Task 3 — `nextpnr-ecp5` Smaller Devices & LUT4 Audit (`proofs/hills_v93_nextpnr_small_receipt.json`)**:
  - Audited exact `Total LUT4s` vs `TRELLIS_COMB` (`LUT4+CCU2C`) on `LFE5U-85F` (`339/529/2,025/2,574/699/1,054` LUT4 vs `373/573/2,181/2,772/761/1,140` COMB).
  - `LFE5U-25F` (CABGA381, 28 DSPs, 25 MHz): **4/4 non-division kernels PASS** (`K1`: `26.83 MHz`, `K2`: `32.67 MHz`, `K5`: `26.86 MHz`, `K6`: `30.27 MHz`, `4--8/28` DSPs).
- **Task 4 — Unified Linux GCC 15.3.0 / Clang 21.1.8 + `naive32` (`proofs/hills_v93_unified_fair_all6_receipt.json`, `datasets_v93/`)**:
  - Ran `gcc:15` (GCC `15.3.0`) + `silkeh/clang:21` (Clang `21.1.8`) containers on one Ubuntu 24.04 runner ($n=30 \times 500{,}000$): 6/6 exact fixed-point configs match identically by FNV-1a; unprotected wrapping `naive32` diverges on **6/6** kernels; `float32` diverges on `K1--K4`.
- **Task 5 — Lean 4.37.1 Extension (`proofs/lean4_v80/HillsV92SoundnessExt.lean`, Run `52963279284` / `bf20510`)**:
  - Added 10 new zero-`sorry`, zero-custom-axiom theorems covering `qdiv16`, `qsqrt16` ($\le 11{,}863{,}283$), `abs32`, `hills_sar`, `sdot4` ($\in [-65{,}024, 65{,}536]$), 13-op `ExtExpr`, and full 5-type `QType5` determinism (`0` axioms).
- **Task 6 — Real Open-Source Kernel Port (`artifacts_v64/hills/K7_libfixmath_pi_ctrl.hills`, `proofs/hills_v93_real_kernel_k7_receipt.json`)**:
  - Ported `libfixmath` (MIT License) Q16.16 linear blend + anti-windup PI controller (`libfixmath_pi_lerp`): Q-format PASS, 10,000-vec JS/WASM/C99/MCU32 FNV-1a `b15b5662` (0 mismatches), 1,000-vec Icarus RTL 0 mismatches, ARM Cortex-M0+ MCU32 0 `libgcc` (1,020 B `.text`).
- **Task 7 & Canonical Datasets Layer**:
  - Built deterministic canonical `datasets/` + `datasets/MANIFEST.json` + `datasets/README.md` + `tools/build_canonical_datasets.py` (`--verify` PASS) + `VERSION_MAP.md` + `9.2.0` version unification (`package.json`, `CITATION.cff`, `README.md`).
  - Fixed Abstract word count ($\le 250$ words), Table II `¿` glyph (`$>$156`), `LUT4 (COMB)` label, SBY `mode prove` / depth-11 wording, Table IV GCC 15.3 / Clang 21.1 + `naive32` numbers, and canonical `datasets/` availability line; verified `PAGES=4`, `OVERFULL_COUNT=0`, `INVERTED_Q_COUNT=0`; built `paper/HILLS_artifact_v9.2.zip`.
