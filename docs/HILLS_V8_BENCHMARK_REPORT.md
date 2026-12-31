# HILLS v8.0 — Complete Statistical Benchmark Report (`docs/HILLS_V8_BENCHMARK_REPORT.md`)

- **Primary Receipt**: `proofs/hills_v80_benchmark_receipt.json` (Ubuntu 24.04 CI **Run `52918309474`**, AMD EPYC 9V45, GCC `15.2.0`, Clang `21.1.8`)
- **Raw Per-Run CSV Datasets**:
  - `datasets_v8/all6_kernels_n30_raw.csv` (720 rows: 6 kernels × 4 configs × 30 runs)
  - `datasets_v8/k3_baselines_n30_raw.csv` (240 rows: 8 baselines × 30 runs)

---

## 1. Root-Cause Resolution of the v7.0 Statistical CI Inconsistency
In v7.0, Table II placed the **Median** (`87.71 ns`) of `K3` GCC MCU32 next to the **Mean's** Student-$t$ 95% CI (`[87.74, 93.46] ns`), which was right-shifted by cloud VM jitter outliers (`mean = 90.60 ns`, `max = 113.00 ns`). In v8.0, every single measurement reports **two explicitly separated, internally consistent 95% CIs**:
1. **Median** with exact non-parametric order-statistic 95% CI `[x_(10), x_(21)]` for $n=30$ (exact $\mathrm{Binomial}(30, 0.5)$ coverage $= 95.72\% \ge 95\%$, guaranteed to bracket the median).
2. **Mean $\pm$ SD** with two-tailed Student-$t$ 95% CI ($t_{0.975,29} = 2.04523$, guaranteed to bracket the mean).

---

## 2. All-6 Production Kernels (`K1–K6`, $n = 30 \times 250{,}000$ Evals/Config, 100% Bit-Exact)

Multi-output kernels (`K2`, `K4`, `K5`) are projected cleanly to output lane 0 via `projectSingleOutputIr(rawIr, 0)` after fixing the `rawIr.num_outputs` check.

| Kernel | GCC C99 Med.\ `[95% Med CI]` | GCC MCU32 Med.\ `[95% Med CI]` | Clang C99 Med.\ `[95% Med CI]` | Clang MCU32 Med.\ `[95% Med CI]` | `.text` C99 / MCU32 (B) | Checksum (4/4 Exact) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **K1** (`hills_grade_1000`) | 5.81 `[5.80, 5.86]` | 4.27 `[4.26, 4.30]` | 2.63 `[2.62, 2.65]` | 2.17 `[2.14, 2.26]` | 257 / 240 | `4` |
| **K2** (`iot_kalman_o0`, 2-out) | 4.34 `[4.29, 4.39]` | 10.78 `[10.77, 10.80]` | 2.73 `[2.72, 2.74]` | 3.06 `[3.05, 3.08]` | 440 / 375 | `-919507220` |
| **K3** (`aiot_auto_cbf_shield`) | 38.00 `[37.99, 38.07]` | 126.41 `[126.26, 126.46]` | 57.89 `[57.85, 57.93]` | 138.35 `[138.26, 138.54]` | 1160 / 2109 | `-113741` |
| **K4** (`robot_foc_o0`, 3-out) | 55.84 `[55.79, 55.93]` | 148.43 `[148.28, 150.02]` | 75.80 `[75.76, 75.91]` | 164.47 `[161.52, 169.63]` | 1216 / 2043 | `234604` |
| **K5** (`ev_bms_o0`, 3-out) | 8.80 `[8.79, 8.82]` | 11.19 `[11.16, 11.21]` | 2.51 `[2.50, 2.52]` | 3.47 `[3.46, 3.47]` | 304 / 377 | `165490` |
| **K6** (`aero_pdg_glideslope`) | 4.13 `[4.13, 4.25]` | 9.61 `[9.59, 9.63]` | 2.47 `[2.43, 2.49]` | 4.16 `[4.16, 4.18]` | 422 / 456 | `461065` |

---

## 3. `K3` Fair Multi-Baseline Comparison ($n = 30 \times 500{,}000 = 1.5 \times 10^7$ Evals/Baseline)

| Baseline (`-O3`) | Median (ns) | 95% CI for Median | Mean $\pm$ SD (ns) | 95% CI for Mean | Checksum |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **HILLS C99 (GCC 15.2)** | **38.06** | `[38.02, 38.08]` | 38.06 $\pm$ 0.08 | `[38.03, 38.09]` | `-173344` |
| **HILLS MCU32 (GCC 15.2)** | 125.34 | `[125.31, 125.45]` | 125.59 $\pm$ 0.48 | `[125.41, 125.77]` | `-173344` |
| **Hand-Sat Q16 (GCC 15.2)** | 51.51 | `[51.48, 51.56]` | 51.55 $\pm$ 0.16 | `[51.49, 51.62]` | `-173344` |
| **Strict `float32` (GCC 15.2)** | 26.66 | `[26.60, 26.72]` | 26.68 $\pm$ 0.15 | `[26.62, 26.73]` | `-182595` *(drift)* |
| **HILLS C99 (Clang 21.1)** | 57.83 | `[57.79, 57.90]` | 57.90 $\pm$ 0.28 | `[57.80, 58.00]` | `-173344` |
| **HILLS MCU32 (Clang 21.1)** | 138.39 | `[138.28, 139.59]` | 141.00 $\pm$ 5.87 | `[138.81, 143.19]` | `-173344` |
| **Hand-Sat Q16 (Clang 21.1)** | 31.57 | `[31.56, 31.63]` | 31.60 $\pm$ 0.06 | `[31.57, 31.62]` | `-173344` |
| **Strict `float32` (Clang 21.1)** | **9.33** | `[9.32, 9.36]` | 9.35 $\pm$ 0.07 | `[9.33, 9.38]` | `-182595` *(drift)* |
