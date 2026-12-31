# HILLS Revision & Provenance Map (`VERSION_MAP.md`)

Public snapshot version: **`9.2.0`** (Zenodo v9.2.0 DOI: `10.5281/zenodo.25834395`; Concept DOI: `10.5281/zenodo.25801904`; repository: `https://github.com/Hills1985/hills-ir`).

Internal receipts and raw datasets retain their historical version prefixes (`v64`, `v70`, `v80`, `v90`, `v91`, `v92`, `v93`) as immutable provenance evidence. Public-facing benchmark CSVs are exposed without version clutter under [`datasets/`](./datasets/) with machine-checkable metadata in [`datasets/MANIFEST.json`](./datasets/MANIFEST.json).

| Revision | Primary Receipts / Datasets | Paper Claims Backed |
| :--- | :--- | :--- |
| **v6.3** (Prior Zenodo Deposit) | Zenodo `10.5281/zenodo.25801905` | Prior narrow-waist prototype cited as `[2]`. |
| **v6.4** | `proofs/hills_v64_mutation_ablation_receipt.json`, `artifacts_v64/` | 60-mutant ablation (Z3 60/60 vs 64-vec 52/60, 0/12 FPR); canonical `.hills`, Verilog-2005, stage-cut RTL, and `.sby` miters. |
| **v7.0** | `proofs/hills_v70_parser_fuzz_receipt.json` | 10,000-case parser suite (5,000 valid / 5,000 malformed, 0 crashes, 1,600/1,600 JS-vs-WASM). |
| **v8.0** | `proofs/hills_v80_dual_solver_receipt.json`, `proofs/hills_v80_lean4_receipt.json`, `proofs/hills_v80_benchmark_receipt.json`, `datasets_v8/` | 10/10 Z3+CVC5 `UNSAT` primitives; 8 zero-`sorry` Lean 4.37.1 abstract-model theorems; Table III `K3` $n=30$ dual-CI stats (GCC 15.2 / Clang 21.1). |
| **v9.0** | `proofs/hills_v90_hw_validation_receipt.json` | x86\_64 `-O0..-Os` (600k evals) + UBSan (120k); ARM Cortex-M0+ 0 `libgcc` (6/6); QEMU ARMv7-A FNV-1a (120k); Verilator 0 warnings (6/6); Yosys `synth_ecp5` 6/6 synthesis estimates. |
| **v9.1** | `proofs/hills_v91_fair_all6_n30_receipt.json`, `datasets_v91/` | Second-host Windows MinGW GCC 16.2.0 six-kernel fair-baseline FNV-1a replication. |
| **v9.2** (Current Snapshot) | `proofs/hills_v92_fair_all6_linux_receipt.json`, `datasets_v92/`, `proofs/hills_v92_sby_receipt.json`, `proofs/hills_v92_cbmc_receipt.json`, `proofs/hills_v92_nextpnr_receipt.json`, `datasets/MANIFEST.json` | Single-host Linux GCC+Clang six-kernel fair baselines (Table IV); SymbiYosys 6/6 PASS; `nextpnr-ecp5` `LFE5U-85F` 6/6 PASS (25.70–51.54 MHz); CBMC+Bitwuzla C99/MCU32 checks; canonical `datasets/` layer. |
| **v9.3** (Max-Effort CI Extensions) | `proofs/hills_v93_*`, `datasets_v93/`, `proofs/lean4_v80/HillsV92SoundnessExt.lean`, `artifacts_v64/hills/K7_libfixmath_pi_ctrl.hills` | SBY `mode prove` & K3/K4 stage-cut miter + cycle latency; ECP5 `25F/45F` PnR; unified GCC 15/Clang 21 + `naive32` baseline; extended Lean 4.37.1 13-op/5-type model; real `libfixmath` MIT kernel port (`K7`). |
