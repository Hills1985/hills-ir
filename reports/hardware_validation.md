# HILLS — Hardware-Oriented Validation Report (No Physical Boards)

- **Sources of Truth**:
  - `proofs/hills_v90_hw_validation_receipt.json` (Ubuntu 24.04 CI **Run `52934520736`**, `all_pass: true`, 6/6 Yosys `synth_ecp5` synthesized + FNV-1a 32-bit QEMU ARMv7-A digests)
  - `proofs/hills_v92_sby_receipt.json` (Ubuntu 24.04 CI **Run `52951199788`**, `SBY v0.72` + `Bitwuzla 0.9.1`, **6/6 PASS** BMC + Cover)
  - `proofs/hills_v92_nextpnr_receipt.json` (Ubuntu 24.04 CI **Run `52951199788`**, `Yosys 0.72+162` + `nextpnr-ecp5 0.11.1-263-gf6fc8a4a`, `LFE5U-85F` CABGA756, **6/6 PASS** at 25 MHz timing target)
  - `proofs/hills_v92_cbmc_receipt.json` (Ubuntu 24.04 CI **Run `52955903165`**, `CBMC 5.95.1 --smt2` + `Bitwuzla 0.9.1`, **4/4 non-division C99 PASS (`K1/K2/K5/K6` in `0.35–0.47 s`) + `K6` MCU32 PASS (`296.1 s`)**, remaining monolithic checks TIMEOUT at `600 s`, 0 failures)
  - `proofs/hills_v92_fair_all6_linux_receipt.json` (Ubuntu 24.04 CI **Run `52948121927`**, single-host `GCC 13.3.0` + `Clang 18.1.3`, 6/6 kernels × 6 fixed-point configs **100% FNV-1a bit-exact**)
- **Explicit Hardware Disclosure**: The author does **not** own physical STM32/FPGA development boards, oscilloscopes, or power analyzers. All results below are classified strictly by actual evidence level (Compilation, Emulation, Simulation, Static Analysis, Synthesis Estimate, Place-and-Route Post-Route Timing, Formal Verification, or Not Performed).

> **Reconciliation Note**: An earlier draft of this report referenced Run `52930675624` (`5/6` Yosys synthesized with a `45 s` `K3` timeout). That stale entry has been reconciled against the authoritative receipt `proofs/hills_v90_hw_validation_receipt.json` (Run `52934520736`), where all **6/6** combinational kernels synthesized (`K3`: 14,496 LUT4 / 26,715 cells / 6,372 `MULT18X18D`; `K4`: 10,977 LUT4 / 20,500 cells / 6,415 `MULT18X18D` — exceeding the 156-DSP limit of `LFE5U-85F`, hence synthesis-only and not placeable), and superseded for PnR by `proofs/hills_v92_nextpnr_receipt.json` showing that sequential radix-2 stage-cut `K3/K4` fit cleanly into `18` and `28` of `156` DSPs at `51.54 MHz` and `46.10 MHz`.

---

## 1. Hardware & Formal Test Evidence Classification Table

| Experiment | Tool & Version | Result Type | Physical Board Required? | Status & Measured Outcome |
| :--- | :--- | :---: | :---: | :--- |
| **ARM Cortex-M0+ Cross-Compilation** | `arm-none-eabi-gcc 14.2.1` (`-mcpu=cortex-m0plus -mthumb -O2 -ffreestanding`) | **COMPILED** | No | **PASS (6/6)**: Pure-32-bit MCU mode eliminates 100% of 64-bit `libgcc` helpers (`undef_symbols = []` across `K1–K6`, `128–896 B` `.text`) vs. 64-bit C99 (`__aeabi_lmul`/`__aeabi_ldivmod` required on all 6). |
| **ARMv7-A Emulation** | `arm-linux-gnueabihf-gcc 15.2.0` + `qemu-arm 10.2.1` | **EMULATED** | No | **PASS (120,000 evals)**: All 6 kernels (`K1–K6`) × 2 modes × 10,000 vectors match x86_64 bit-for-bit via 32-bit FNV-1a (`0` mismatches). |
| **x86_64 Compiler Matrix (`-O0..-Os`)** | `gcc 15.2.0` + `clang 21.1.8` | **EXPERIMENTALLY TESTED** | No | **PASS (600,000 evals)**: 10 compiler×opt configs × 6 kernels = `0` bit mismatches. |
| **Runtime UB Sanitizer (UBSan)** | `gcc 15.2.0` + `clang 21.1.8` (`-fsanitize=undefined -fno-sanitize-recover=all`) | **EXPERIMENTALLY TESTED** | No | **PASS (120,000 evals)**: `0` undefined-behavior traps across all 6 kernels on adversarial boundary vectors. |
| **RTL Behavioral Simulation** | `Icarus Verilog 12.0` (`iverilog -g2005` + `vvp`) | **SIMULATED** | No | **PASS (4,000 evals)**: `0` bit mismatches vs. JS/WASM/C99/Rust. |
| **RTL Static Lint** | `Verilator 5.032` (`--lint-only`) | **STATICALLY ANALYZED** | No | **PASS (6/6)**: `0` warnings across all 6 emitted Verilog-2005 modules (`K1–K6`). |
| **FPGA Logic Synthesis (Comb.)** | `Yosys 0.52` (`synth_ecp5`) | **SYNTHESIZED (ESTIMATE)** | No | **6/6 SYNTHESIZED**: `K1/K2/K5/K6` use `155–458` LUT4; combinational `K3/K4` map to `14,496 / 10,977` LUT4 and `6,372 / 6,415` `MULT18X18D` (> 156 ECP5 limit; not placeable). |
| **FPGA Place-and-Route + Post-Route $F_{\max}$** | `Yosys 0.72+162` + `nextpnr-ecp5 0.11.1` (`LFE5U-85F` CABGA756, 25 MHz target) | **PLACED & ROUTED (POST-ROUTE TIMING)** | No | **6/6 PASS**: Registered comb. `K1/K2/K5/K6` achieve `26.59 / 32.66 / 25.70 / 29.32 MHz` (`4–8/156` DSPs); sequential radix-2 stage-cut `K3/K4` achieve `51.54 / 46.10 MHz` (`18 / 28` of `156` DSPs). |
| **Formal RTL Equivalence (SymbiYosys)** | `SBY v0.72` + `Bitwuzla 0.9.1` (`artifacts_v64/formal/*.sby`) | **FORMALLY PROVED (BMC + COVER)** | No | **6/6 PASS (`0.47–1.69 s`/kernel)**: Proves combinational RTL $\equiv$ 4-stage AXI-Stream $\equiv$ 2-state FSM + non-vacuity liveness across all $2^{32k}$ symbolic inputs. |
| **C99 Emitter Validation (CBMC + Bitwuzla)** | `CBMC 5.95.1 --smt2` + `Bitwuzla 0.9.1` (`--unwind 50 --unwinding-assertions`) | **FORMALLY PROVED (PARTIAL)** | No | **4/4 non-division C99 PASS (`K1: 0.47 s`, `K2: 0.40 s`, `K5: 0.45 s`, `K6: 0.35 s`) + `K6` MCU32 PASS (`296.1 s`)** over all `int32_t^k` inputs; division/sqrt (`K3/K4`) and remaining MCU32 checks hit `600 s` monolithic timeout (`0` counterexamples/failures). |
| **Physical STM32 Cycle Counter** | Physical STM32 MCU | **PHYSICAL MEASUREMENT** | **Yes** | **NOT PERFORMED** (no physical board owned; Future Work). |
| **Physical FPGA Power & Temp** | Physical ECP5 board + power analyzer | **PHYSICAL MEASUREMENT** | **Yes** | **NOT PERFORMED** (no physical board/equipment owned; Future Work). |

---

## 2. ECP5 `LFE5U-85F` (CABGA756) Place-and-Route Summary (`proofs/hills_v92_nextpnr_receipt.json`)

| Kernel & RTL Variant | Top Module | Status (25 MHz Target) | Post-Route $F_{\max}$ (MHz) | `TRELLIS_COMB` (/ 83,640) | `TRELLIS_FF` (/ 83,640) | `MULT18X18D` (/ 156) | `TRELLIS_IO` (/ 365) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **K1** (Reg. Comb.) | `hills_grade_1000_reg_top` | **PASS** | **26.59** | 373 | 160 | 6 | 162 |
| **K2** (Reg. Comb.) | `iot_kalman_anomaly_2out_o0_reg_top` | **PASS** | **32.66** | 573 | 128 | 4 | 162 |
| **K3** (Seq. Stage-Cut) | `aiot_auto_cbf_shield_stagecut_pe` | **PASS** | **51.54** | 2,181 | 1,132 | 18 | 198 |
| **K4** (Seq. Stage-Cut) | `robot_foc_cbf_3out_stagecut_pe` | **PASS** | **46.10** | 2,772 | 1,175 | 28 | 262 |
| **K5** (Reg. Comb.) | `ev_bms_traction_cbf_3out_o0_reg_top` | **PASS** | **25.70** | 761 | 192 | 8 | 194 |
| **K6** (Reg. Comb.) | `aero_pdg_glideslope_reg_top` | **PASS** | **29.32** | 1,140 | 160 | 6 | 162 |
