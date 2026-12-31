# HILLS v6.4.0 — Zenodo Deposit Metadata & Corrected Abstract (Ready for v6.4.0 New Version Upload)

- **Version**: `6.4.0`
- **Prior Version DOI**: `10.5281/zenodo.25801905` (`v6.3.0`, 4-page English preprint + 41-file zip)
- **New Version Files to Upload**:
  1. `hills_v64_fyp_zh_hk.pdf` (HK Traditional Chinese FYP Technical Monograph — Theory & Methodology, v6.4.0)
  2. `hills_v64_zenodo_mit_artifact.zip` (Complete MIT artifact package including all 77 real emitted `.hills/.c/.h/.v/.sv/.sby/.lean` files, `examples/skill_kernels/game_score.hills`, `Makefile`, `reproduce.sh`, `.github/workflows/verify.yml`, all v6.3/v6.4 JSON receipts, and `SHA256SUMS.txt`)
- **Author**: Wing Hong Chan (`ORCID: 0009-0005-6666-8470`)
- **License**: `CC BY 4.0` (manuscript) / `MIT` (code, proofs, and emitted artifacts)

## Corrected Zenodo Abstract (`728.8×` Removed; Honest Deduplicated Ratios & Exact Scope)
HILLS (Hardware-Integrated Lossless Lowering Specification) v6.4.0 is a statically bounded, zero-heap multi-output fixed-point (`i32`, `Q16.16`, and pure-32-bit dual-limb `Q32.32`) narrow-waist intermediate representation for safety-critical cyber-physical systems, avionics DO-178C MC/DC verification, and radiation-tolerant FPGA pipelines. Every compiled kernel undergoes symbolic Z3 bit-vector proofs, automated unique-cause observable DO-178C MC/DC synthesis on branching control kernels (K2, K5, K6: 28/28 reachable pairs + 6 UNSAT defensive bounds), dependency-free Lean 4.37.1 non-vacuity theorems (`0 sorry`), and SymbiYosys 12-cycle tri-mode RTL equivalence checking before lowering across 20 targets (deduplicated specification-to-verified-artifact ratio: `1.69x-36.37x` per target, `61.16x-125.36x` across a 5-target safety stack, and `165.57x-329.84x` across all 20 deduplicated core targets). This v6.4.0 deposit archives both the HK Traditional Chinese FYP monograph (`hills_v64_fyp_zh_hk.pdf`) and the complete MIT artifact bundle (`hills_v64_zenodo_mit_artifact.zip`) containing 77 real emitted `.hills`, `.c`, `.h`, `.v`, `.sv`, `.sby`, and `.lean` files, one-command `make verify` / `reproduce.sh` scripts, GitHub Actions CI, a 60-mutant + 12-benign-control ablation receipt (`100.0%` Z3 detection vs. `86.67%` stratified-only, `0.0%` false positives, `n=5` median `1,020.28 ms`), and all `2.75e10`-evaluation hardware/FPGA/space fault-injection receipts.
