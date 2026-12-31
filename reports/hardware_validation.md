# HILLS — Hardware-Oriented & Formal Validation Report (No Physical Boards)

- **Authoritative Sources of Truth (Snapshot `v9.2.0`)**:
  - `proofs/hills_v90_hw_validation_receipt.json` (Run `52934520736`, 6/6 Yosys `synth_ecp5`, ARM M0+ 0 `libgcc`, QEMU ARMv7-A FNV-1a, Verilator 0 warnings)
  - `proofs/hills_v92_cbmc_receipt.json` (Run `52962065970`, commit `74c39e4`, `CBMC 5.95.1 --smt2` + `Bitwuzla 0.9.1`, **12/12 consistent**: 4/4 non-division C99 PASS in `0.14–1.02 s` + `K6` MCU32 PASS in `251.55 s`; 7/12 TIMEOUT at `600 s`, 0 failures)
  - `proofs/hills_v93_sby_upgrade_receipt.json` (Run `52962065970`, `SBY v0.72` + `Bitwuzla 0.9.1`: **5/6 `mode prove` k-induction PASS**, 6/6 depth-11 BMC + cover PASS; `K3/K4` stage-cut 1,000-vec Icarus sim **0 mismatches**, deterministic latency **96 / 99 cycles**, non-pipelined II **97 / 100 cycles**; 106-cycle SBY miter TIMEOUT at `180 s`)
  - `proofs/hills_v92_nextpnr_receipt.json` & `proofs/hills_v93_nextpnr_small_receipt.json` (`nextpnr-ecp5 0.11.1`, 25 MHz target: **`LFE5U-85F` 6/6 PASS** at `25.70–51.54 MHz`, exact LUT4 `339–2,574`; **`LFE5U-25F` 4/4 non-division PASS** at `26.83–32.67 MHz`)
  - `proofs/hills_v93_unified_fair_all6_receipt.json` (`gcc:15` = GCC `15.3.0`, `silkeh/clang:21` = Clang `21.1.8`, $n=30\times 500{,}000$: 6/6 fixed-point FNV-1a exact; unprotected `naive32` diverges on **6/6**; `float32` diverges on **4/6**)
  - `proofs/hills_v93_lean4_ext_receipt.json` & `proofs/hills_v80_lean4_receipt.json` (Lean `4.37.1`: **18 zero-`sorry` theorems** = 8 core + 10 extended covering 13 ops & all 5 types)
  - `proofs/hills_v93_real_kernel_k7_receipt.json` (`K7` `libfixmath_pi_lerp`, MIT License: Q-format PASS, 10k SW FNV-1a `b15b5662`, 1k Icarus RTL 0 mismatches, ARM M0+ MCU32 0 `libgcc`, 1,020 B `.text`)
- **Explicit Hardware Disclosure**: The author does **not** own physical STM32/FPGA development boards, oscilloscopes, or power analyzers. Physical board power (mW) and bare-metal cycle counters are **NOT PERFORMED** (Future Work).

---

## 1. Evidence Classification Summary

| Experiment | Tool & Version | Result Type | Physical Board? | Status & Measured Outcome |
| :--- | :--- | :---: | :---: | :--- |
| **ARM Cortex-M0+ Cross-Compilation** | `arm-none-eabi-gcc 14.2.1` (`-O2 -ffreestanding`) | **COMPILED** | No | **PASS (6/6 + K7)**: MCU32 eliminates 100% of external `libgcc` helpers (`undef_symbols = []`, `128–1,020 B` `.text`). |
| **ARMv7-A Emulation** | `qemu-arm 10.2.1` | **EMULATED** | No | **PASS (120,000 evals)**: 6/6 kernels match x86\_64 bit-for-bit via 32-bit FNV-1a (`0` mismatches). |
| **x86\_64 Opt Matrix & UBSan** | `GCC 15.2` / `Clang 21.1` (`-O0..-Os`, UBSan) | **EXPERIMENTALLY TESTED** | No | **PASS**: 600,000 opt-matrix + 120,000 UBSan evals = `0` mismatches, `0` UB traps. |
| **RTL Lint & Simulation** | `Verilator 5.032` + `Icarus Verilog 12.0` | **STATIC / SIMULATED** | No | **PASS**: Verilator `0` warnings on `K1–K6`; Icarus `0` mismatches on 484k cross-substrate checks + `K7` (1k) + `K3/K4` stage-cut (1k, 96/99 cycles). |
| **Formal RTL Equivalence (SBY)** | `SBY v0.72` + `Bitwuzla 0.9.1` | **FORMALLY PROVED** | No | **5/6 `mode prove` (k-induction) PASS** (`K1/K2/K3/K5/K6`, `1.03–31.68 s`); **6/6 depth-11 BMC + cover PASS** (`0.47–1.69 s`). `K3/K4` stage-cut 106-cycle miter TIMEOUT @ 180 s. |
| **C99 Emitter Validation (CBMC)** | `CBMC 5.95.1 --smt2` + `Bitwuzla 0.9.1` | **FORMALLY PROVED (PARTIAL)** | No | **12/12 consistent**: **4/4 non-div C99 PASS** (`0.14–1.02 s`) + **`K6` MCU32 PASS** (`251.55 s`); 7/12 TIMEOUT @ 600 s (`0` failures). |
| **FPGA Post-Route PnR (`LFE5U-85F/25F`)** | `Yosys 0.72+162` + `nextpnr-ecp5 0.11.1` (25 MHz target) | **PLACED & ROUTED** | No | **`LFE5U-85F` 6/6 PASS** (`25.70–51.54 MHz`, exact LUT4 `339–2,574`, DSP `4–28/156`); **`LFE5U-25F` 4/4 non-div PASS** (`26.83–32.67 MHz`, DSP `4–8/28`). Comb. `K3/K4` remain synthesis-only (`6,372/6,415` DSPs). |
| **Physical STM32 / ECP5 Board Power & Cycles** | Physical hardware | **PHYSICAL MEASUREMENT** | **Yes** | **NOT PERFORMED** (Future Work). |
