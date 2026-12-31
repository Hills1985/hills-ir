# HILLS ESL Camera-Ready Change Log & Author Verification List (`paper/HILLS_ESL_CHANGELOG_AND_VERIFY.md`)

## A. Change Log (`HILLS_v9.0_IEEE.tex` → `HILLS_ESL.tex`)
1. **Removed all `vXXX` internal version clutter**: System is named simply `HILLS` across title, abstract, body, figures, and tables (zero `v6/v7/v8/v9` strings).
2. **Title & Abstract**: Shortened title to 2 lines; trimmed abstract from ~330 words to ~185 words; removed `Q32.32` from abstract so abstract matches body 100%.
3. **Explicit TCB & Honest Verification Wording**: Replaced `"verified bit-exact compilation"` with `"verified core model plus differentially tested emitters"` and explicitly named the TCB (parser, 2,601-line JS emitter, downstream toolchains, CI scripts).
4. **Formula Precision**: Wrote `qsqrt16` explicitly as $\lfloor\sqrt{(x\cdot 2^{16})}\rfloor$ with range $[256, 11{,}863{,}283]$; noted `ct_select` constant-time depends on target lowering.
5. **Layout & Grayscale Safety**: Converted all wide tables to `tabularx` (`\columnwidth` / `\textwidth`), compressed Table I (10 SMT rows) into concise prose retaining `10/10 UNSAT` and worst CVC5 time (`6,591.48 ms`), dropped duplicate Fig. 2, made Fig. 1 grayscale-safe, and added compact Related-Work comparison Table I (CompCert, Alive2, Verus, Frama-C, Lustre, Daisy, MLIR, HILLS).
6. **Hardware & Test Precision**: Separated ARM Cortex-M0+ (COMPILED: `0` external `libgcc` on `K1–K6`) from ARMv7-A QEMU (EMULATED: 120,000 evals, FNV-1a 32-bit rolling hash); added real Yosys `0.52` `synth_ecp5` `LUT4` / total cell estimates for all 6 kernels (`155–14,496 LUT4`); clarified `"GitHub-hosted Ubuntu 24.04 runners"`, `"10,000 automated test cases (5,000 grammar-generated valid + 5,000 template-based malformed)"`, 60-mutant protocol (`5 × 12`, `n = 5`, `0/12` benign FPR), and XOR/FNV-1a checksum formulas.
7. **References Cleaned**: Removed unverifiable venue-less entries (`K-CIRCT`, `TaMaRa`); added verified classics with DOIs (**Frama-C** `10.1007/s00165-014-0326-7`, **Lustre** `10.1109/5.97300`, **Daisy** `10.1007/978-3-319-89960-2_15`); marked 2024 arXiv works cleanly as `arXiv preprint` with exact arXiv IDs.

## B. Needs Author Verification Before Final Journal Upload
- **Zenodo Version DOI**: Currently cites the existing Concept/Record DOI `10.5281/zenodo.25801905`; once the new Zenodo version is published, verify whether to keep the Concept DOI (recommended by Zenodo as it always resolves to the latest version) or pin the new version-specific DOI.
- **Author Affiliation**: Listed as `Independent Researcher in Hong Kong (ORCID: 0009-0005-6666-8470)` — confirm before IEEE ESL submission.
