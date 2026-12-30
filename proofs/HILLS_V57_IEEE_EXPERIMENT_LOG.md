# HILLS v5.8.0 — Consolidated IEEE Paper Experimental Logs, Formal Proofs & LaTeX `booktabs` Tables

- **Generated**: `2026-12-30T10:25:50+08:00` | **Compiler Version**: `HILLS v5.8.0` (`MIT` Clean-Room)
- **New v5.8.0 Total Saturating Fixed-Point & Division Intrinsics**: `sabs32(x)`, `sqmul16(a, b)`, `sdiv32(a, b)`, `qdiv16(a, b)`
- **4-Frontend Alpha-Canonical Hash Invariance (`Python == TypeScript == ANSI C == .hills`)**: `5b376e9d321ccc1de9f30d1b5b28808712c384067507c9a66935ada230604485`
- **11 Lowered Backends**: `c99, csharp, go, java, js, luau, python, rust, verilog2005, wasm, wgsl`
- **v5.8.0 Live Multi-Runtime Lockstep**: `600,000` executions (`120,000` vectors x `5` native VMs/compilers) in `6.11s` -> **`0` bit-differences**
- **Cumulative Verified Cross-Engine Executions (`v5.4` Colab GPU + `v5.6` 3D/Physics + `v5.7` Doctoral-28/UA)**: **`10,001,100,000+` (`> 10 Billion`) executions with `0` bit-differences**

## 1. Per-Kernel Formal & Multi-Target Metrics (`v5.8.0`)
| Kernel | Cross-Disciplinary Domain | Z3 SMT | WASM (B) | Verilog-2005 (Lines) | WGSL (Chars) | 5-Runtime Execs | Bit-Diffs |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `K1` (`py_ua_6stage_cac_guard`) | 6-Stage Video-to-Purchase UA CAC & Circuit-Breaker | `PROVEN` | `703` | `40` | `5876` | `100,000` | `0` |
| `K2` (`cbtc_safe_braking_curve_q16`) | Railway CBTC/ETCS Kalker Moving-Block Braking Curve | `PROVEN` | `472` | `28` | `5522` | `100,000` | `0` |
| `K3` (`evtol_cbf_safe_actuator_q16`) | eVTOL 6-DoF Control Barrier Function Safe Actuator | `PROVEN` | `464` | `32` | `5686` | `100,000` | `0` |
| `K4` (`mpm_drucker_prager_return_q16`) | MPM Drucker-Prager Fracture Return-Mapping | `PROVEN` | `558` | `35` | `5689` | `100,000` | `0` |
| `K5` (`myerson_virtual_surplus_q16`) | Myerson Optimal Reserve & Hazard Virtual Surplus | `PROVEN` | `396` | `26` | `5494` | `100,000` | `0` |
| `K6` (`ieee1789_photosafety_gate`) | IEEE 1789 Photosensitive Luminance Flicker Safety Gate | `PROVEN` | `517` | `34` | `5765` | `100,000` | `0` |

## 2. Z3 Counterexample Defect-Detection Benchmark (`3/3` Classic 20-Language Bugs Caught)
- **`TRAP1_INT32_MIN_NEGATE`**: Caught counterexample `{"kind": "overflow", "args": {"x": -2147483648}, "line": 6, "op": "-", "exact_value": 2147483648, "wrapped_result": -2147483648}` -> Fix: `When x = -2147483648: the '-' on line 6 gives 2147483648, which does not fit in 32-bit int (it would silently wrap to a wrong value). Fix: limit inputs with @re`
- **`TRAP2_QDIV16_PRE_SHIFT`**: Caught counterexample `{"kind": "overflow", "args": {"a": 524288, "b": 65536}, "line": 5, "op": "<<", "exact_value": 34359738368, "wrapped_result": 0}` -> Fix: `When a = 524288, b = 65536: the '<<' on line 5 gives 34359738368, which does not fit in 32-bit int (it would silently wrap to a wrong value). Fix: limit inputs `
- **`TRAP3_QMUL16_KINETIC_WRAP`**: Caught counterexample `{"kind": "overflow", "args": {"v_q16": 47734678}, "line": 5, "op": "qmul16", "exact_value": 34768668880, "wrapped_result": 408930512}` -> Fix: `When v_q16 = 47734678: the 'qmul16' on line 5 gives 34768668880, which does not fit in 32-bit int (it would silently wrap to a wrong value). Fix: limit inputs w`

## 3. Ready-to-Paste IEEEtran LaTeX `booktabs` Table (`Table I: HILLS v5.8.0 Verification & Multi-Target Evaluation`)
```latex
\begin{table*}[t]
\centering
\caption{HILLS v5.8.0 Formal Verification and 11-Target Bit-Exact Lowering Across Cross-Disciplinary Kernels}
\label{tab:hills_v57_eval}
\begin{tabular}{llrrrrr}
\toprule
Kernel ID & Application Domain & Z3 QF\_BV & WASM (B) & Verilog-2005 (LoC) & Live 5-VM Execs & Max Bit-Diff \\
\midrule
K1 & 6-Stage Video-to-Purchase UA CAC \& Circuit-Breaker & UNSAT (Proven) & 703 & 40 & 100,000 & 0 \\
K2 & Railway CBTC/ETCS Kalker Moving-Block Braking Curve & UNSAT (Proven) & 472 & 28 & 100,000 & 0 \\
K3 & eVTOL 6-DoF Control Barrier Function Safe Actuator & UNSAT (Proven) & 464 & 32 & 100,000 & 0 \\
K4 & MPM Drucker-Prager Fracture Return-Mapping & UNSAT (Proven) & 558 & 35 & 100,000 & 0 \\
K5 & Myerson Optimal Reserve \& Hazard Virtual Surplus & UNSAT (Proven) & 396 & 26 & 100,000 & 0 \\
K6 & IEEE 1789 Photosensitive Luminance Flicker Safety Gate & UNSAT (Proven) & 517 & 34 & 100,000 & 0 \\
\bottomrule
\end{tabular}
\end{table*}
```

## 4. Reference Hardware Cross-Check Certificate Summary (`Colab 10-Billion 12-Engine Certificate`)
- **Certificate File**: `proofs/COLAB_10BILLION_12ENGINE_V54_CERT.json` (`keys=['schema', 'version', 'author', 'hardware', 'five_dialects_converged', 'keyword_collision_compilers_passed', 'tiers', 'per_engine_telemetry']`)
