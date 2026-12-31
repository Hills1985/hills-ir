# HILLS v8.0 — IEEE Submission Checklist (`docs/HILLS_V8_IEEE_SUBMISSION_CHECKLIST.md`)

- [x] **Statistical consistency verified**: Every Median is paired with its exact order-statistic 95% CI `[x_(10), x_(21)]` (`in=True`), and every Mean is paired with its Student-$t$ 95% CI (`in=True`); raw per-run CSVs archived in `datasets_v8/`.
- [x] **All 6 production kernels (`K1–K6`) benchmarked at $n=30$**: Multi-output `K2/K4/K5` projection fixed (`rawIr.num_outputs`); 100% bit-exact checksums across GCC & Clang × C99 & MCU32.
- [x] **Lean 4.37.1 proofs checked with zero `sorry` and `#print axioms` audit**: `HillsV8Soundness.lean` (8 theorems covering `forLoop`, `memStore/memLoad`, and `HasQType`; `proofs/hills_v80_lean4_axioms.log`).
- [x] **Dual-solver SMT (Z3 5.5.0 + CVC5 1.5.0) 10/10 `UNSAT`**: Includes negative RNE ties-to-even, `clamp` idempotence, and `abs32` non-negativity.
- [x] **Cross-compiler & SW–RTL differential testing**: 484,000 evaluations across 13 configs (WASM, GCC/Clang `-O0..-O3` + MCU32, Rust, `iverilog`), 0 mismatches.
- [x] **10,000-case fuzzing**: 5,000/5,000 valid parses, 5,000/5,000 malformed rejections, 0 crashes.
- [x] **All citations verified (zero fabricated references)**: 19 peer-reviewed/arXiv works verified.
- [x] **Honest limitation & AI disclosure**: Compiler-body boundary, simulation-only RTL, absent physical board power, and IEEE PSPB §8.2.1.B.9 disclosure explicitly included.
- [x] **Official `pdflatex` `IEEEtran` PDF compiled & visually inspected**: `paper/HILLS_v8_IEEE_Paper.pdf` with polished TikZ & PGFPlots vector figures (`ymax=160`, zero label clipping or margin overflow).
