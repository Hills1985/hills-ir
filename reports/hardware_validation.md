# HILLS v9.0 — Hardware-Oriented Validation Report (No Physical Boards)

- **Receipt**: `proofs/hills_v90_hw_validation_receipt.json` (Ubuntu 24.04 CI **Run `52930675624`**, commit `e7075d7`, `all_pass: true`)
- **Explicit Hardware Disclosure**: The author does **not** own physical STM32/FPGA development boards, oscilloscopes, or power analyzers. All results below are classified strictly by actual evidence level (Compilation, Emulation, Simulation, Lint, Synthesis Estimate, or Not Performed).

---

## 1. Hardware Test Evidence Classification Table (Part V §12)

| Experiment | Tool & Version | Result Type | Physical Board Required? | Status & Measured Outcome |
| :--- | :--- | :---: | :---: | :--- |
| **ARM Cortex-M0+ Cross-Compilation** | `arm-none-eabi-gcc 14.2.1` (`-mcpu=cortex-m0plus -mthumb -O2 -ffreestanding`) | **COMPILED** | No | **PASS (6/6)**: Pure-32-bit MCU mode eliminates 100% of 64-bit `libgcc` helpers (`undef_symbols = []` across `K1–K6`, `128–896 B` `.text`) vs. 64-bit C99 (`__aeabi_lmul`/`__aeabi_ldivmod` required on all 6). |
| **ARMv7-A Emulation** | `arm-linux-gnueabihf-gcc 15.2.0` + `qemu-arm 10.2.1` | **EMULATED** | No | **PASS (120,000 evals)**: All 6 kernels (`K1–K6`) × 2 modes × 10,000 vectors match x86_64 bit-for-bit (`0` mismatches). |
| **x86_64 Compiler Matrix (`-O0..-Os`)** | `gcc 15.2.0` + `clang 21.1.8` | **EXPERIMENTALLY TESTED** | No | **PASS (600,000 evals)**: 10 compiler×opt configs × 6 kernels = `0` bit mismatches. |
| **Runtime UB Sanitizer (UBSan)** | `gcc 15.2.0` + `clang 21.1.8` (`-fsanitize=undefined -fno-sanitize-recover=all`) | **EXPERIMENTALLY TESTED** | No | **PASS (120,000 evals)**: `0` undefined-behavior traps across all 6 kernels on adversarial boundary vectors. |
| **RTL Behavioral Simulation** | `Icarus Verilog 12.0` (`iverilog -g2005` + `vvp`) | **SIMULATED** | No | **PASS (4,000 evals)**: `0` bit mismatches vs. JS/WASM/C99/Rust (Run `52918309474`). |
| **RTL Static Lint** | `Verilator 5.032` (`--lint-only`) | **STATICALLY ANALYZED** | No | **PASS (6/6)**: `0` warnings across all 6 emitted Verilog-2005 modules (`K1–K6`). |
| **FPGA Logic Synthesis** | `Yosys 0.52` (`synth_ecp5`) | **SYNTHESIZED (ESTIMATE)** | No | **5/6 SYNTHESIZED (`K1,K2,K4,K5,K6`)**; `K3` combinational 64-bit `qdiv16` timed out at 45 s (`ETIMEDOUT`), confirming sequential radix-2 stage-cut RTL is needed for `qdiv16`. |
| **Formal RTL Checking** | `.sby` miters emitted (`artifacts_v64/formal/*.sby`) | **EMITTED / PARTIAL** | No | Miter sources emitted; full SymbiYosys BMC/k-induction run deferred to `run_all.sh` optional step. |
| **Physical STM32 Cycle Counter** | Physical STM32 MCU | **PHYSICAL MEASUREMENT** | **Yes** | **NOT PERFORMED** (no physical board owned; Future Work). |
| **Physical FPGA Power & Temp** | Physical ECP5 board + power analyzer | **PHYSICAL MEASUREMENT** | **Yes** | **NOT PERFORMED** (no physical board/equipment owned; Future Work). |

---

## 2. ARM Cortex-M0+ Bare-Metal `.text` Size & `libgcc` Audit (`K1–K6`)

| Kernel | 64-bit C99 `.text` (B) | 64-bit C99 External `libgcc` Symbols | Pure-32-bit MCU `.text` (B) | Pure-32-bit MCU External Symbols | QEMU ARM (20k evals/kernel) |
| :--- | :---: | :--- | :---: | :---: | :---: |
| **K1** (`hills_grade_1000`) | 124 | `__aeabi_lmul` | **128** | **None (`[]`)** | **0 mismatches** (`cs=793`) |
| **K2** (`iot_kalman_o0`) | 376 | `__aeabi_lmul` | **220** | **None (`[]`)** | **0 mismatches** (`cs=-1701307717`) |
| **K3** (`aiot_auto_cbf_shield`) | 556 | `__aeabi_ldivmod`, `__aeabi_lmul` | **864** | **None (`[]`)** | **0 mismatches** (`cs=-81954`) |
| **K4** (`robot_foc_o0`) | 628 | `__aeabi_ldivmod`, `__aeabi_lmul` | **896** | **None (`[]`)** | **0 mismatches** (`cs=-287614`) |
| **K5** (`ev_bms_o0`) | 204 | `__aeabi_lmul` | **212** | **None (`[]`)** | **0 mismatches** (`cs=9563`) |
| **K6** (`aero_pdg_glideslope`) | 256 | `__aeabi_lmul` | **268** | **None (`[]`)** | **0 mismatches** (`cs=0`) |
