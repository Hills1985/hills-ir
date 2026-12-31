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
