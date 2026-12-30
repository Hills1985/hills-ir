# HILLS v6.1.0 — $0 (100% Free) Submission Copy-Paste Kit
*(Zenodo DOI -> IEEE TechRxiv / arXiv -> IEEE Embedded Systems Letters)*

---

## 1. Author & Metadata Fields (Copy-Paste Verbatim)

- **Title**:
  `HILLS v6.1: A Verified Fixed-Point Narrow-Waist IR for Cross-Substrate AI Guardrails, Automotive Safety Shields, and Heterogeneous TMR Voting`
- **Author Name**: `Wing Hong Chan`
- **Affiliation / Country**: `Independent Researcher, Hong Kong`
- **ORCID iD**: `0009-0005-6666-8470` (`https://orcid.org/0009-0005-6666-8470`)
- **License**:
  - **Code & Data Artifact (Zenodo)**: `MIT License`
  - **Preprint (IEEE TechRxiv / arXiv)**: `CC BY 4.0` or `arXiv.org perpetual non-exclusive license` (both compatible with IEEE Traditional Subscription publishing)
  - **Journal (*IEEE Embedded Systems Letters*)**: Select **`Traditional / Subscription Publishing`** (`$0.00` APC, `$0.00` page charges for `<= 4` pages; do NOT click Gold Open Access)
- **Keywords**:
  `Intermediate representation, translation validation, fixed-point arithmetic, formal equivalence checking, Control Barrier Functions, triple modular redundancy, Verilog RTL`
- **arXiv Subject Categories**:
  - Primary: `cs.PL` (Programming Languages)
  - Cross-list: `cs.AR` (Hardware Architecture), `eess.SY` (Systems and Control)

---

## 2. Plain-Text Abstract (LaTeX-Free for Web Submission Portals)

```text
Deploying identical safety-critical control, quantized edge-inference, and fault-tolerant voting kernels across heterogeneous CPUs, GPUs, WebAssembly sandboxes, and FPGA/ASIC logic suffers from silent arithmetic divergence: signed 32-bit overflow is undefined behavior in C/C++, wraps modulo 2^32 in JVM/Go, traps in WebAssembly division, and disagrees with non-associative GPU floating-point fused multiply-add (FMA) contractions. We present HILLS v6.1.0 (Hardware-Integrated Lossless Lowering Specification), a domain-restricted narrow-waist intermediate representation (IR) for bounded-loop 32-bit integer and Q16.16 fixed-point kernels (I_32^k -> I_32, loop bound N <= 64) validated via per-kernel Z3 bit-vector (QF_BV) proofs, Lean 4.37.1 non-vacuity theorems, and SymbiYosys sequential-to-combinational RTL equivalence miters. Serving as a deterministic compilation target for large language model (LLM) code generation (234.5x-329.8x multi-target token compression with compile-time worst-case execution-time @budget gates), HILLS lowers a single kernel to 20 software and hardware targets, of which 19 distinct targets (21 modes, including freestanding 32-bit MCU C99, Safe Rust, CUDA, WebGPU WGSL on Vulkan, W3C SIMD128, Swift, Kotlin, Luau, SQLite C-UDF, and tri-mode Verilog-2005) execute with 0 bit-differences on Linux + NVIDIA L4. Across 1.8 x 10^9 live evaluations (10^8 vectors per benchmark), HILLS achieves bit-exact parity across C99, Safe Rust, L4 CUDA (up to 61.58 GEvals/s), and Verilator RTL; eliminates 38,081,714 signed-overflow emergency-brake failures observed in unchecked -O3 C99; eliminates 3,760 heterogeneous CPU-vs.-GPU float32 false voter alarms while masking 100% of 10^8 injected single/double-bit cosmic-ray upsets; and closes post-place-and-route timing at 26.94-30.43 MHz on a commercial Lattice ECP5 FPGA.
```

---

## 3. Cover Letter for *IEEE Embedded Systems Letters (ESL)*

```text
Dear Editor-in-Chief and Associate Editors of IEEE Embedded Systems Letters,

Please find enclosed our manuscript entitled "HILLS v6.1: A Verified Fixed-Point Narrow-Waist IR for Cross-Substrate AI Guardrails, Automotive Safety Shields, and Heterogeneous TMR Voting" for consideration as a regular 4-page letter in IEEE Embedded Systems Letters under the Traditional (Subscription, zero-APC) publishing track.

Embedded and cyber-physical pipelines increasingly execute identical mathematical safety envelopes across bare-metal 32-bit microcontrollers, cloud/edge GPUs, WebAssembly sandboxes, and FPGA logic, yet suffer from cross-language signed integer overflow differences, missing 64-bit integer ALUs on low-cost MCUs/shaders, and CPU-vs.-GPU floating-point FMA voter mismatches. This letter presents HILLS v6.1.0, a domain-restricted fixed-point (i32 / Q16.16) narrow-waist intermediate representation combining compile-time WCET/stack budget gates, per-kernel Z3 QF_BV and Lean 4.37.1 non-vacuity proofs, and automated SymbiYosys sequential-to-combinational Verilog RTL equivalence miters.

Key contributions verified across 1.8 x 10^9 live hardware evaluations include:
1. Bit-exact parity (0 bit-differences) across 19 live software and RTL targets (21 modes, including pure-32-bit MCU C99 with zero int64_t operations, Safe Rust, CUDA, WebGPU WGSL on Vulkan, W3C SIMD128, Swift, Kotlin, and tri-mode Verilog-2005), plus 1.2 x 10^9 cross-substrate evaluations (10^8 vectors x 3 kernels x 4 substrates).
2. Formal 12-cycle RTL equivalence proofs via SymbiYosys + Bitwuzla across 2^128 to 2^160 symbolic states on all three safety kernels, paired with commercial Lattice ECP5 (LFE5U-85F-6BG381C) post-place-and-route synthesis (26.94-30.43 MHz) and an explicit analysis of single-stage 64-bit array-divider routing limits.
3. Quantitative 10^8-vector external baselines demonstrating elimination of 38,081,714 signed-overflow emergency-brake failures in unchecked -O3 C99 (at 156.7 ns per control-shield evaluation) and elimination of 3,760 heterogeneous CPU-vs.-GPU float32 TMR false voter alarms while masking 100% of 10^8 injected cosmic-ray bit-flip upsets.

All compiler source code, formal miters, and reproducibility scripts are openly available under the MIT License. In accordance with IEEE PSPB Operations Manual Section 8.2.1.B.9, generative-AI assistance used during harness automation and copy-editing is explicitly disclosed in the Acknowledgment section. This manuscript is original, is not under consideration by any other peer-reviewed journal or conference, and strictly adheres to the 4-page IEEEtran format.

Thank you very much for your time and consideration.

Sincerely,
Wing Hong Chan
Hong Kong
ORCID: https://orcid.org/0009-0005-6666-8470
```

---

## 4. Exact Files to Upload at Each Step ($0 Total Cost)

1. **Zenodo (`https://zenodo.org`)** -> Upload `hills_v61_zenodo_mit_artifact.zip` (`MIT License`, link ORCID `0009-0005-6666-8470`).
2. **IEEE TechRxiv (`https://www.techrxiv.org`) or arXiv (`https://arxiv.org`)** -> Upload `hills_v61_ieee_esl.pdf` (TechRxiv) or `hills_v61_arxiv_esl_source.tar.gz` (arXiv `cs.PL`).
3. **IEEE Embedded Systems Letters (`IEEE Author Portal / ScholarOne`)** -> Upload `hills_v61_ieee_esl.pdf` + `hills_v61_arxiv_esl_source.tar.gz`, paste the Cover Letter above, and choose **Traditional / Subscription Publishing (`$0.00`)**.
