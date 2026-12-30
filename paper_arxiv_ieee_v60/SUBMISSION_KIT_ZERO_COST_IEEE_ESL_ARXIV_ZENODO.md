# HILLS v6.3.0 — $0 (100% Free) Submission Copy-Paste Kit
*(Zenodo DOI -> IEEE TechRxiv / arXiv -> IEEE Embedded Systems Letters)*

---

## 1. Author & Metadata Fields (Copy-Paste Verbatim)

- **Title**:
  `HILLS v6.3: A Verified Fixed-Point Narrow-Waist IR for Multi-Core/GPU Safety Shields, Avionics MC/DC, and Radiation-Tolerant FPGA Pipelines`
- **Author Name**: `Wing Hong Chan`
- **Location / Country**: `Hong Kong`
- **ORCID iD**: `0009-0005-6666-8470` (`https://orcid.org/0009-0005-6666-8470`)
- **License**:
  - **Code & Data Artifact (Zenodo)**: `MIT License`
  - **Preprint (IEEE TechRxiv / arXiv)**: `CC BY 4.0` or `arXiv.org perpetual non-exclusive license` (both compatible with IEEE Traditional Subscription publishing)
  - **Journal (*IEEE Embedded Systems Letters*)**: Select **`Traditional / Subscription Publishing`** (`$0.00` APC, `$0.00` page charges for `<= 4` pages; do NOT click Gold Open Access)
- **Keywords**:
  `Avionics MC/DC, control barrier functions, fixed-point arithmetic, formal equivalence, intermediate representation, radiation-hardened FPGA, triple-modular redundancy`
- **arXiv Subject Categories**:
  - Primary: `cs.PL` (Programming Languages)
  - Cross-list: `cs.AR` (Hardware Architecture), `eess.SY` (Systems and Control)

---

## 2. Plain-Text Abstract (LaTeX-Free for Web Submission Portals)

```text
Executing identical safety-critical control, quantized edge-inference, and fault-tolerant avionics kernels across microcontrollers (MCUs), multi-core CPUs, GPUs, WebAssembly sandboxes, and field-programmable gate arrays (FPGAs) suffers from silent semantic divergence: signed 32-bit overflow is undefined in C/C++, wraps modulo 2^32 in managed runtimes, and diverges from GPU fused multiply-add (FMA) contractions. We present Hardware-Integrated Lossless Lowering Specification (HILLS) v6.3, a fixed-point (i32, Q16.16, and pure-32-bit dual-limb Q32.32) multi-output narrow-waist intermediate representation validated per kernel via Z3 bit-vector proofs, automated DO-178C modified condition/decision coverage (MC/DC) test synthesis, Lean 4.37.1 non-vacuity theorems, and SymbiYosys equivalence miters. Lowering one specification across 20 targets plus MISRA C:2023, multi-thread/SIMD, occupancy-saturating GPU, and stage-cut/spatial-array Verilog backends (728.8x token leverage), HILLS executes 19 live targets, ARM Cortex-M0+, and RISC-V RV32IMC machine code with zero 64-bit libgcc calls and zero bit-differences. Across ten 10^9-trial campaigns (2.75 x 10^10 pure-v6.3 evaluations across 8/12-thread CPUs, Turing GTX 1650 Vulkan WGSL, 89,088-thread Ada L4, and 221,184-thread Ampere A100 GPUs), HILLS eliminates 259,977,291-380,940,396 overflow missed brakes and 13,975,961/15,625,000 RLVR batch-reduction drifted groups, scales 7.48x across 12 CPU threads and up to 61.58 GEvals/s on GPUs with bit-identical tree digests, closes all 14 Lattice ECP5 FPGA netlists (26.40-52.45 MHz, up to 156.88 MSamples/s), and survives 100% of 10^9 staggered three-lane orbital proton-burst upsets.
```

---

## 3. Cover Letter for *IEEE Embedded Systems Letters (ESL)*

```text
Dear Editor-in-Chief and Associate Editors of IEEE Embedded Systems Letters,

Please find enclosed our manuscript entitled "HILLS v6.3: A Verified Fixed-Point Narrow-Waist IR for Multi-Core/GPU Safety Shields, Avionics MC/DC, and Radiation-Tolerant FPGA Pipelines" for consideration as a regular 4-page letter in IEEE Embedded Systems Letters under the Traditional (Subscription, zero-APC) publishing track.

Safety-critical cyber-physical systems increasingly evaluate identical mathematical guardrails across bare-metal 32-bit microcontrollers, multi-core CPUs, data-center/edge GPUs, WebAssembly sandboxes, and airborne/spaceborne FPGAs, yet suffer from signed 32-bit overflow undefined behavior in C, missing 64-bit integer ALUs on low-power MCUs, and floating-point FMA voter drift. This letter presents HILLS v6.3, a multi-output fixed-point (i32, Q16.16, and pure-32-bit dual-limb Q32.32) narrow-waist intermediate representation pairing compile-time WCET/stack budget gates with Z3 SMT proofs, automated DO-178C unique-cause observable MC/DC vector synthesis, Lean 4.37.1 non-vacuity theorems, and stage-cut/radix-2/per-stage-scrubbing Verilog RTL synthesis.

Key contributions verified across 2.75 x 10^10 pure-v6.3 hardware evaluations include:
1. Multi-substrate bit-exactness (0 bit-differences) across 19 live targets (all 11 multi-output lanes & Lean 4.37.1 leanchecker modules), freestanding ARM Cortex-M0+ (210-1,136 Thumb-1 instructions) and RISC-V RV32IMC (171-853 instructions) machine code with zero 64-bit libgcc helper calls, strict MISRA C:2023 (-Wconversion -Wsign-conversion -Werror clean) binaries executing Z3-synthesized DO-178C MC/DC test pairs at 100% reachable coverage, and 1-to-256-thread CPU / Turing GTX 1650 Vulkan WGSL / 89,088-thread Ada L4 / 221,184-thread Ampere A100-SXM4-40GB GPU lockstep across six 10^9-vector domain campaigns plus 10^9-rollout RLVR batch-size invariance (0 drifted groups vs. 13,975,961 FP32 and 12,021,765 BF16).
2. Unbounded Z3 + Yosys gate-level SAT inductive verification of 48-cycle Radix-2 sequential division (2^64 pairs in 2.69 s) and 24-cycle restoring square root (2^32 inputs in 0.44 s), alongside commercial Lattice ECP5 (LFE5U-85F-6BG381C) post-place-and-route closure across all 14 single-PE, multi-PE spatial-array, and radiation-hardened TMR netlists (26.40-52.45 MHz, up to 156.88 MSamples/s, 0 Verilator bit-differences).
3. Four 10^9-trial aerospace and spaceflight campaigns proving elimination of 37,182 float32 FMA voter alarms and 978,684,318 cis-lunar float32 meter-scale errors via pure-32-bit Q32.32, 11.1x-faster 100% 1-bit SEU recovery and 2-bit MBU Safe-Mode detection via O(1) mask-parity SECDED(39,32) (4.49 s vs. 49.81 s), and 100% survival across 10^9 staggered three-lane multi-stage proton-burst upsets via per-stage self-scrubbing TMR (where output-only TMR suffered 224,547,310 failures).

All compiler source code, formal proofs, signed SHA-256 hardware receipts, and reproducibility notebooks are released under the MIT License. In accordance with IEEE PSPB Operations Manual Section 8.2.1.B.9, generative-AI assistance used during harness automation and copy-editing is disclosed in the Acknowledgment section. This manuscript is original, is not under consideration elsewhere, and strictly complies with the 4-page IEEEtran format.

Thank you very much for your time and consideration.

Sincerely,
Wing Hong Chan
Hong Kong
ORCID: https://orcid.org/0009-0005-6666-8470
```

---

## 4. Exact Files to Upload at Each Step ($0 Total Cost)

1. **Zenodo (`https://zenodo.org`)** -> Upload `hills_v61_zenodo_mit_artifact.zip` (`MIT License`, link ORCID `0009-0005-6666-8470`).
2. **IEEE TechRxiv (`https://www.techrxiv.org`) or arXiv (`https://arxiv.org`)** -> Upload `hills_v61_preprint_arxiv.pdf` / `hills_v61_ieee_esl.pdf` (TechRxiv) or `hills_v61_arxiv_esl_source.tar.gz` (arXiv `cs.PL`).
3. **IEEE Embedded Systems Letters (`IEEE Author Portal / ScholarOne`)** -> Upload `hills_v61_ieee_esl.pdf` + `hills_v61_arxiv_esl_source.tar.gz`, paste the Cover Letter above, and choose **Traditional / Subscription Publishing (`$0.00`)**.
