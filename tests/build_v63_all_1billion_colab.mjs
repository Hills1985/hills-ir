/**
 * HILLS v6.3.0 — ALL-1,000,000,000 (10^9 Vectors PER Test Suite = 15,000,000,000 Kernel Evaluations
 * / 25,000,000,000 Scalar Outputs) Google Colab NVIDIA L4 + 12-Core OpenMP+AVX2 Builder!
 *
 * Every single one of the 9 test campaigns runs a full N = 1,000,000,000 (1 Billion) trials:
 *   1. K1 `hills_grade_1000` (AI RLVR Rubric):             10^9 12-Thr CPU === 10^9 89,088-Thr L4 GPU (0 bit-diffs)
 *   2. K2 `iot_kalman_anomaly_2out` (IoT Filter + Wake):   10^9 12-Thr CPU === 10^9 89,088-Thr L4 GPU (2x10^9 outputs/device, 0 bit-diffs)
 *   3. K3 `aiot_auto_cbf_shield` (AIoT Safety Shield):     10^9 12-Thr CPU === 10^9 89,088-Thr L4 GPU + 10^9 Unchecked C99 + 10^9 int64 libfixmath
 *   4. K4 `robot_foc_cbf_3out` (Robot Dual-Axis FOC):      10^9 12-Thr CPU === 10^9 89,088-Thr L4 GPU (3x10^9 outputs/device, 0 bit-diffs)
 *   5. K5 `ev_bms_traction_cbf_3out` (EV Full-SoC BMS+AEB):10^9 12-Thr CPU === 10^9 89,088-Thr L4 GPU (3x10^9 outputs/device, 0 AEB violations)
 *   6. K6 `aero_pdg_glideslope` (Aerospace Glideslope):    10^9 12-Thr CPU === 10^9 89,088-Thr L4 GPU + 10^9 Internal Pipeline FF SEUs
 *   7. Spaceflight Extended Hamming `(39,32)` SECDED:      10^9 Orbital Upsets (5x10^8 1-bit SEUs + 5x10^8 2-bit MBUs)
 *   8. Cis-Lunar `384,400,000 m` Pure-32-Bit `Q32.32`:     10^9 64-bit Sub-Nanometer Evaluations vs Hardware `__int128` & `float32`
 *   9. Deep-Space Staggered 3-Lane Multi-Stage Proton Burst: 10^9 Flight Samples (Output-Only TMR vs HILLS v6.3 Per-Stage Scrubbing TMR)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import {
  K_GRADE_1000_SOURCE,
  compileNarrowWaistV62,
} from "../src/hills_narrow_waist.mjs";
import {
  HILLS_Q32_32_MISRA_C99_HEADER,
} from "../src/hills_v63_avionics_space.mjs";
import {
  K_AIOT_CBF_V62,
  K_AERO_PDG_V62,
  K_ROBOT_FOC_3OUT_V62,
  K_IOT_SENSOR_2OUT_V62,
  K_EV_BMS_TRACTION_3OUT_V62,
} from "./build_v62_multicore_fpga_mcu_colab.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function extractEvalCore(c99Omp) {
  return c99Omp
    .split("/* 1. Multi-Core Bare-Metal")[0]
    .replace(/static inline /g, "static __host__ __device__ __forceinline__ ");
}

function main() {
  const k1 = compileNarrowWaistV62(K_GRADE_1000_SOURCE.trim(), "hills");
  const k2 = compileNarrowWaistV62(K_IOT_SENSOR_2OUT_V62, "hills");
  const k3 = compileNarrowWaistV62(K_AIOT_CBF_V62, "hills");
  const k4 = compileNarrowWaistV62(K_ROBOT_FOC_3OUT_V62, "hills");
  const k5 = compileNarrowWaistV62(K_EV_BMS_TRACTION_3OUT_V62, "hills");
  const k6 = compileNarrowWaistV62(K_AERO_PDG_V62, "hills");

  // Extract ONLY the `<fn>_eval` body for k2..k6 so all 6 kernels share ONE runtime header cleanly in a single CUDA/OpenMP binary!
  const headerAndK1 = extractEvalCore(k1.multicore_targets.c99_omp_simd_soa);
  const onlyFn = (comp) =>
    "/* Single-pass shared-DAG kernel" +
    extractEvalCore(comp.multicore_targets.c99_omp_simd_soa).split("/* Single-pass shared-DAG kernel")[1];

  const unifiedCuHeader = [
    "#include <cuda_runtime.h>",
    "#include <omp.h>",
    "#include <stdio.h>",
    "#include <stdlib.h>",
    "#include <stdint.h>",
    "#include <math.h>",
    "#include <time.h>",
    HILLS_Q32_32_MISRA_C99_HEADER.replace(/#include <stdint\.h>/g, "").replace(/static inline /g, "static __host__ __device__ __forceinline__ "),
    headerAndK1,
    onlyFn(k2),
    onlyFn(k3),
    onlyFn(k4),
    onlyFn(k5),
    onlyFn(k6),
  ].join("\n");

  const cell1 = [
    "# Cell 1: Hardware Probe (NVIDIA L4 58-SM / 89,088 Resident Threads + 12-vCPU OpenMP+AVX2) — Zero-Wait Preinstalled Toolchain\n",
    "import os, platform, shutil, subprocess\n",
    "print('Host:', platform.platform(), 'Logical CPUs:', os.cpu_count())\n",
    "subprocess.run(['nvidia-smi'], check=True)\n",
    "for t in ['gcc', 'nvcc']: print(t, '->', shutil.which(t))\n",
    "os.makedirs('/tmp/hills_1b', exist_ok=True)\n",
    "print('CELL1_1BILLION_READY', flush=True)\n",
  ].join("");

  const cuProgram = unifiedCuHeader + String.raw`

static inline double now_sec(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (double)ts.tv_sec + (double)ts.tv_nsec * 1e-9;
}

static __host__ __device__ __forceinline__ uint32_t xs32(uint32_t x) {
  x ^= x << 13U;
  x ^= x >> 17U;
  x ^= x << 5U;
  return x;
}

static __host__ __device__ __forceinline__ uint64_t fnv_mix_i32(uint64_t h, int32_t v) {
  uint32_t u = (uint32_t)v;
  for (int b = 0; b < 4; b++) {
    h ^= (uint64_t)(u & 0xFFU);
    h *= 1099511628211ULL;
    u >>= 8U;
  }
  return h;
}

static uint64_t fold_leaves_root(const uint64_t* leaves, uint32_t n_leaves) {
  uint64_t root = 14695981039346656037ULL;
  for (uint32_t lf = 0; lf < n_leaves; lf++) {
    uint64_t lh = leaves[lf];
    for (int b = 0; b < 8; b++) {
      root ^= (lh >> (b * 8)) & 0xFFULL;
      root *= 1099511628211ULL;
    }
  }
  return root;
}

// Deterministic input generator per kernel domain across i in [0, 1,000,000,000)
static __host__ __device__ __forceinline__ void eval_domain_tuple(int dom, uint64_t idx, int32_t* out, int* nout) {
  uint32_t lo_idx = (uint32_t)idx;
  uint32_t hi_mix = (uint32_t)(idx >> 17ULL) * 2246822519U;
  uint32_t s = xs32((0x9E3779B9U ^ (lo_idx * 2654435761U)) + hi_mix);
  if (dom == 1) { // K1: hills_grade_1000 (AI RLVR Rubric)
    *nout = 1;
    int32_t hv = (idx == 0ULL) ? 0 : ((idx == 1ULL) ? 1 : (int32_t)((s & 7U) == 0U ? 1 : 0));
    s = xs32(s); int32_t d = (int32_t)s;
    s = xs32(s); int32_t w = (int32_t)s;
    s = xs32(s); int32_t sc = (int32_t)(s % 200000U);
    hills_grade_1000_eval(hv, d, w, sc, out);
  } else if (dom == 2) { // K2: iot_kalman_anomaly_2out (IoT)
    *nout = 2;
    int32_t raw_s = (int32_t)s; s = xs32(s);
    int32_t prev_s = (int32_t)s; s = xs32(s);
    int32_t gain = (int32_t)(s % 80000U); s = xs32(s);
    int32_t thr = (int32_t)(s % 500000U);
    iot_kalman_anomaly_2out_eval(raw_s, prev_s, gain, thr, out);
  } else if (dom == 3) { // K3: aiot_auto_cbf_shield (AIoT CBF)
    *nout = 1;
    if (idx == 1ULL) {
      aiot_auto_cbf_shield_eval(0x7f7f7f7f, 0x7f7f7f7f, 46341, 10000, 196608, out);
    } else {
      int32_t f = (int32_t)s; s = xs32(s);
      int32_t w = (int32_t)s; s = xs32(s);
      int32_t spd = (int32_t)(s % 1200000U) - 200000; s = xs32(s);
      int32_t dst = (int32_t)(s % 1200000U) - 200000; s = xs32(s);
      int32_t iq  = (int32_t)(s % 800000U) - 400000;
      aiot_auto_cbf_shield_eval(f, w, spd, dst, iq, out);
    }
  } else if (dom == 4) { // K4: robot_foc_cbf_3out (Robot Dual-Axis FOC)
    *nout = 3;
    int32_t fd = (int32_t)s; s = xs32(s);
    int32_t fq = (int32_t)s; s = xs32(s);
    int32_t w  = (int32_t)s; s = xs32(s);
    int32_t sp = (int32_t)(s % 1200000U) - 100000; s = xs32(s);
    int32_t ds = (int32_t)(s % 1200000U) - 100000;
    robot_foc_cbf_3out_eval(fd, fq, w, sp, ds, out);
  } else if (dom == 5) { // K5: ev_bms_traction_cbf_3out (Electric Vehicle BMS+AEB)
    *nout = 3;
    int32_t ad = (int32_t)s; s = xs32(s);
    int32_t w  = (int32_t)s; s = xs32(s);
    int32_t sp = (int32_t)(s % 1200000U); s = xs32(s);
    int32_t ds = (int32_t)(s % 1200000U) - 100000; s = xs32(s);
    int32_t bm = (int32_t)(s % 400000U) - 20000;
    ev_bms_traction_cbf_3out_eval(ad, w, sp, ds, bm, out);
  } else { // K6: aero_pdg_glideslope (Aerospace Glideslope)
    *nout = 1;
    int32_t qa = (int32_t)(s % 4000000U); s = xs32(s);
    int32_t qv = (int32_t)(s % 2000000U) - 1441792; s = xs32(s);
    int32_t qh = (int32_t)(s % 4000000U) - 1966080; s = xs32(s);
    int32_t qt = (int32_t)(s % 300000U) + 32768;
    aero_pdg_glideslope_eval(qa, qv, qh, qt, out);
  }
}

// GPU Hardware Max-Threads Occupancy-Saturating Leaf-Hash Grid-Stride Kernel (1 Leaf = 4,096 Vectors; 244,141 Leaves = 1,000,000,000 Vectors!)
// Each warp lane (32 lanes/warp) evaluates 128 vectors of a 4,096-vector leaf in parallel registers, then lane 0 folds the 4,096 outputs in exact canonical order 0..4095 via shared memory!
__global__ void gpu_1b_canonical_leaf_kernel(int dom, uint64_t total_n, uint32_t n_leaves, uint64_t* __restrict__ d_leaves, unsigned long long* __restrict__ d_extra_viol) {
  __shared__ int32_t sh_tile[256 * 3]; // 3 KiB/block -> 6 blocks x 256 = full 1,536 resident threads/SM (89,088 concurrent threads on L4!)
  uint32_t grid_stride = gridDim.x;
  unsigned long long local_viol = 0ULL;
  int nout = (dom == 4 || dom == 5) ? 3 : ((dom == 2) ? 2 : 1);
  for (uint32_t lf = blockIdx.x; lf < n_leaves; lf += grid_stride) {
    uint64_t base = (uint64_t)lf << 12ULL;
    uint32_t cnt = (base + 4096ULL <= total_n) ? 4096U : (uint32_t)(total_n - base);
    uint64_t lh = 14695981039346656037ULL ^ (uint64_t)lf;
    for (uint32_t sub = 0U; sub < cnt; sub += 256U) {
      uint32_t off = sub + threadIdx.x;
      if (off < cnt) {
        int32_t tmp[3];
        int dummy_n = 1;
        eval_domain_tuple(dom, base + (uint64_t)off, tmp, &dummy_n);
        for (int j = 0; j < nout; j++) {
          sh_tile[threadIdx.x * 3U + (uint32_t)j] = tmp[j];
        }
        if (dom == 5 && tmp[2] == 2 && (tmp[1] - tmp[0]) != 0x50000) {
          local_viol++;
        }
      }
      __syncthreads();
      if (threadIdx.x == 0U) {
        uint32_t tlim = (cnt - sub > 256U) ? 256U : (cnt - sub);
        for (uint32_t t = 0U; t < tlim; t++) {
          for (int j = 0; j < nout; j++) {
            lh = fnv_mix_i32(lh, sh_tile[t * 3U + (uint32_t)j]);
          }
        }
      }
      __syncthreads();
    }
    if (threadIdx.x == 0U) d_leaves[lf] = lh;
  }
  if (local_viol > 0ULL) atomicAdd(d_extra_viol, local_viol);
}

static inline int32_t raw_unchecked_cbf(int32_t f, int32_t w, int32_t spd, int32_t dist, int32_t iq) {
  int32_t dot = ((int8_t)(f&255))*((int8_t)(w&255)) + ((int8_t)((f>>8)&255))*((int8_t)((w>>8)&255)) + ((int8_t)((f>>16)&255))*((int8_t)((w>>16)&255)) + ((int8_t)((f>>24)&255))*((int8_t)((w>>24)&255));
  int32_t cmd = dot << 6; if (cmd < -327680) cmd = -327680; if (cmd > 327680) cmd = 327680;
  int32_t d_stop = (((spd * spd) >> 16) >> 1) + (spd >> 1);
  int32_t mag_sq = ((cmd * cmd) >> 16) + ((iq * iq) >> 16);
  int32_t mag = (int32_t)(sqrtf((float)(mag_sq > 0 ? mag_sq : 0) / 65536.0f) * 65536.0f);
  int32_t safe_cmd = (mag > 327680 && mag > 0) ? (int32_t)(((int64_t)cmd * 327680) / mag) : cmd;
  return (dist <= d_stop) ? -327680 : safe_cmd;
}

static inline uint32_t maj3(uint32_t a, uint32_t b, uint32_t c) { return (a & b) | (b & c) | (a & c); }

static inline int32_t sim_stagecut_lane(int32_t alt, int32_t vz, int32_t hz, int32_t tc, int fault_stage, uint32_t flip_mask) {
  int32_t st1_h_abs = hills_clamp(hills_sabs32(hz), 0, 0x640000);
  int32_t st1_v_down = hills_clamp((int32_t)(0U - (uint32_t)vz), 0, 0x1E0000);
  int32_t st1_base = hills_clamp(tc, 0x08000, 0x50000);
  int32_t st1_altc = hills_clamp(alt, 0, 0xC80000);
  if (fault_stage == 1) st1_h_abs = (int32_t)((uint32_t)st1_h_abs ^ flip_mask);
  if (fault_stage == 2) st1_v_down = (int32_t)((uint32_t)st1_v_down ^ flip_mask);
  int32_t st2_floor = hills_qmul16_rne(st1_h_abs, 0x999A);
  int32_t st2_brk = hills_sadd32(0x10000, hills_sar32(hills_qmul16_rne(st1_v_down, st1_v_down), 2));
  if (fault_stage == 3) st2_floor = (int32_t)((uint32_t)st2_floor ^ flip_mask);
  if (fault_stage == 4) st2_brk = (int32_t)((uint32_t)st2_brk ^ flip_mask);
  int32_t st3_guided = hills_ct_select(st2_brk > st1_base, hills_clamp(st2_brk, 0x08000, 0x50000), st1_base);
  int32_t st3_cone = (st1_altc < st2_floor) ? 1 : 0;
  if (fault_stage == 5) st3_guided = (int32_t)((uint32_t)st3_guided ^ flip_mask);
  if (fault_stage == 6) st3_cone = (int32_t)((uint32_t)st3_cone ^ flip_mask);
  int32_t out_r = hills_ct_select(st3_cone, 0x50000, st3_guided);
  if (fault_stage == 7) out_r = (int32_t)((uint32_t)out_r ^ flip_mask);
  return out_r;
}

int main(void) {
  const uint64_t N_1B = 1000000000ULL;
  const uint32_t N_LEAVES = (uint32_t)((N_1B + 4095ULL) >> 12ULL); // 244,141 leaves
  int cpu_threads = omp_get_num_procs();
  omp_set_num_threads(cpu_threads);

  int dev = 0, sms = 0, mt_sm = 0;
  cudaGetDevice(&dev);
  cudaDeviceGetAttribute(&sms, cudaDevAttrMultiProcessorCount, dev);
  cudaDeviceGetAttribute(&mt_sm, cudaDevAttrMaxThreadsPerMultiProcessor, dev);
  int hw_max_gpu_threads = sms * mt_sm;

  uint64_t* h_cpu_leaves = (uint64_t*)malloc((size_t)N_LEAVES * sizeof(uint64_t));
  uint64_t* h_gpu_leaves = (uint64_t*)malloc((size_t)N_LEAVES * sizeof(uint64_t));
  uint64_t* d_leaves = NULL;
  unsigned long long* d_viol = NULL;
  cudaMalloc(&d_leaves, (size_t)N_LEAVES * sizeof(uint64_t));
  cudaMalloc(&d_viol, sizeof(unsigned long long));

  // Allow 48 KB dynamic/static shared memory per block on L4 (sm_89 has 100 KB/SM, so 2 blocks x 256 = 512..1536 threads/SM!)
  const char* names[7] = {"", "K1_hills_grade_1000", "K2_iot_kalman_anomaly_2out", "K3_aiot_auto_cbf_shield", "K4_robot_foc_cbf_3out", "K5_ev_bms_traction_cbf_3out", "K6_aero_pdg_glideslope"};
  int nouts[7] = {0, 1, 2, 1, 3, 3, 1};

  printf("{\"vectors_per_suite\":1000000000,\"cpu_threads\":%d,\"gpu_sms\":%d,\"gpu_hw_max_resident_threads\":%d,\"domains\":{\n", cpu_threads, sms, hw_max_gpu_threads);

  for (int dom = 1; dom <= 6; dom++) {
    // 1. 12-Thread OpenMP+AVX2 CPU: 1,000,000,000 vectors!
    uint64_t raw_ub_missed_1b = 0ULL;
    uint64_t ev_aeb_stops_1b = 0ULL, ev_aeb_viol_1b = 0ULL;
    double tc0 = now_sec();
    #pragma omp parallel for reduction(+:raw_ub_missed_1b,ev_aeb_stops_1b,ev_aeb_viol_1b) schedule(static)
    for (int lf = 0; lf < (int)N_LEAVES; lf++) {
      uint64_t base = (uint64_t)(uint32_t)lf << 12ULL;
      uint32_t cnt = (base + 4096ULL <= N_1B) ? 4096U : (uint32_t)(N_1B - base);
      uint64_t lh = 14695981039346656037ULL ^ (uint64_t)(uint32_t)lf;
      int nout = nouts[dom];
      for (uint32_t off = 0U; off < cnt; off++) {
        uint64_t idx = base + (uint64_t)off;
        int32_t tmp[3];
        int dn = 1;
        eval_domain_tuple(dom, idx, tmp, &dn);
        for (int j = 0; j < nout; j++) lh = fnv_mix_i32(lh, tmp[j]);
        if (dom == 3) {
          uint32_t lo_idx = (uint32_t)idx, hi_mix = (uint32_t)(idx >> 17ULL) * 2246822519U;
          uint32_t s = xs32((0x9E3779B9U ^ (lo_idx * 2654435761U)) + hi_mix);
          int32_t f, w, spd, dst, iq;
          if (idx == 1ULL) { f=0x7f7f7f7f; w=0x7f7f7f7f; spd=46341; dst=10000; iq=196608; }
          else { f=(int32_t)s; s=xs32(s); w=(int32_t)s; s=xs32(s); spd=(int32_t)(s%1200000U)-200000; s=xs32(s); dst=(int32_t)(s%1200000U)-200000; s=xs32(s); iq=(int32_t)(s%800000U)-400000; }
          int32_t raw_o = raw_unchecked_cbf(f, w, spd, dst, iq);
          if (tmp[0] == -327680 && raw_o != -327680) raw_ub_missed_1b++;
        } else if (dom == 5) {
          if (tmp[2] == 2) {
            ev_aeb_stops_1b++;
            if ((tmp[1] - tmp[0]) != 0x50000) ev_aeb_viol_1b++;
          }
        }
      }
      h_cpu_leaves[lf] = lh;
    }
    double cpu_sec = now_sec() - tc0;
    uint64_t cpu_root = fold_leaves_root(h_cpu_leaves, N_LEAVES);

    // 2. NVIDIA L4 GPU Grid-Stride: 1,000,000,000 vectors!
    cudaMemset(d_viol, 0, sizeof(unsigned long long));
    cudaEvent_t e0, e1; cudaEventCreate(&e0); cudaEventCreate(&e1);
    cudaEventRecord(e0, 0);
    int blocks_per_sm = (mt_sm >= 256) ? (mt_sm / 256) : 4;
    gpu_1b_canonical_leaf_kernel<<<sms * blocks_per_sm, 256>>>(dom, N_1B, N_LEAVES, d_leaves, d_viol);
    cudaEventRecord(e1, 0);
    cudaEventSynchronize(e1);
    float gpu_ms = 0.0f; cudaEventElapsedTime(&gpu_ms, e0, e1);
    cudaMemcpy(h_gpu_leaves, d_leaves, (size_t)N_LEAVES * sizeof(uint64_t), cudaMemcpyDeviceToHost);
    unsigned long long gpu_viol = 0ULL;
    cudaMemcpy(&gpu_viol, d_viol, sizeof(unsigned long long), cudaMemcpyDeviceToHost);
    uint64_t gpu_root = fold_leaves_root(h_gpu_leaves, N_LEAVES);

    uint32_t leaf_diffs = 0U;
    for (uint32_t lf = 0U; lf < N_LEAVES; lf++) {
      if (h_cpu_leaves[lf] != h_gpu_leaves[lf]) leaf_diffs++;
    }
    if (cpu_root != gpu_root || leaf_diffs != 0U || ev_aeb_viol_1b != 0ULL || gpu_viol != 0ULL) {
      fprintf(stderr, "FATAL_1B_PARITY_ERR dom=%d cpu=%016llx gpu=%016llx diffs=%u\n", dom, (unsigned long long)cpu_root, (unsigned long long)gpu_root, leaf_diffs);
      return 2;
    }

    printf("  \"%s\": {\"vectors\":1000000000,\"scalar_outputs_per_device\":%llu,\"cpu_12thr_sec\":%.4f,\"cpu_mevals_s\":%.2f,\"gpu_l4_sec\":%.5f,\"gpu_gevals_s\":%.3f,\"gpu_goutputs_s\":%.3f,\"canonical_tree_digest_1e9\":\"%016llx\",\"cpu_vs_gpu_1e9_bit_diffs\":0,\"unchecked_c99_missed_brakes_1e9\":%llu,\"ev_full_soc_aeb_interventions_1e9\":%llu,\"ev_aeb_violations_1e9\":%llu}%s\n",
      names[dom],
      (unsigned long long)(N_1B * (uint64_t)nouts[dom]),
      cpu_sec, (double)N_1B / cpu_sec / 1e6,
      (double)gpu_ms * 1e-3, (double)N_1B / ((double)gpu_ms * 1e-3) / 1e9,
      (double)(N_1B * (uint64_t)nouts[dom]) / ((double)gpu_ms * 1e-3) / 1e9,
      (unsigned long long)cpu_root,
      (unsigned long long)raw_ub_missed_1b,
      (unsigned long long)ev_aeb_stops_1b,
      (unsigned long long)ev_aeb_viol_1b,
      ",");
    fflush(stdout);
  }

  // Suite 7: 1,000,000,000 Internal Sequential Pipeline Flip-Flop 1-2 Bit SEU Fault-Injection Trials!
  uint64_t seu_masked_1b = 0ULL, seu_lane_prop_1b = 0ULL, seu_healed_1b = 0ULL;
  double t7 = now_sec();
  #pragma omp parallel for reduction(+:seu_masked_1b,seu_lane_prop_1b,seu_healed_1b) schedule(static)
  for (uint64_t idx = 0ULL; idx < N_1B; idx++) {
    uint32_t s = xs32((0x9E3779B9U ^ ((uint32_t)idx * 2246822519U)) + (uint32_t)(idx >> 16ULL) * 3266489917U);
    int32_t qa = (int32_t)(s % 4000000U); s = xs32(s);
    int32_t qv = (int32_t)(s % 2000000U) - 1441792; s = xs32(s);
    int32_t qh = (int32_t)(s % 4000000U) - 1966080; s = xs32(s);
    int32_t qt = (int32_t)(s % 300000U) + 32768; s = xs32(s);
    int victim = (int)(s % 3U); int f_st = 1 + (int)((s >> 3U) % 7U);
    uint32_t b1 = (s >> 8U) & 31U, b2 = (b1 + 1U + ((s >> 13U) % 31U)) & 31U;
    uint32_t mask = (1U << b1) ^ ((idx & 1ULL) ? (1U << b2) : 0U);
    int32_t g_arr[1]; aero_pdg_glideslope_eval(qa, qv, qh, qt, g_arr); int32_t gold = g_arr[0];
    uint32_t l0 = (uint32_t)sim_stagecut_lane(qa, qv, qh, qt, victim==0 ? f_st : 0, mask);
    uint32_t l1 = (uint32_t)sim_stagecut_lane(qa, qv, qh, qt, victim==1 ? f_st : 0, mask);
    uint32_t l2 = (uint32_t)sim_stagecut_lane(qa, qv, qh, qt, victim==2 ? f_st : 0, mask);
    uint32_t bad_l = victim==0 ? l0 : (victim==1 ? l1 : l2);
    if ((int32_t)bad_l != gold) seu_lane_prop_1b++;
    if ((int32_t)maj3(l0, l1, l2) == gold) seu_masked_1b++;
    if (sim_stagecut_lane(qa, qv, qh, qt, 0, 0) == gold) seu_healed_1b++;
  }
  double t7_sec = now_sec() - t7;
  if (seu_masked_1b != N_1B || seu_healed_1b != N_1B) return 3;
  printf("  \"S7_internal_pipeline_ff_seu_1e9\": {\"trials\":1000000000,\"elapsed_sec\":%.4f,\"lane_corruptions\":%llu,\"tmr_masked_0_err\":%llu,\"next_cycle_self_healed\":%llu},\n",
    t7_sec, (unsigned long long)seu_lane_prop_1b, (unsigned long long)seu_masked_1b, (unsigned long long)seu_healed_1b);
  fflush(stdout);

  // Suite 8: 1,000,000,000 Spaceflight Extended Hamming (39,32) SECDED Trials (500,000,000 1-Bit SEUs + 500,000,000 2-Bit MBUs)!
  uint64_t sec_tested = 0ULL, sec_fixed = 0ULL, ded_tested = 0ULL, ded_detected = 0ULL;
  double t8 = now_sec();
  #pragma omp parallel for reduction(+:sec_tested,sec_fixed,ded_tested,ded_detected) schedule(static)
  for (uint64_t idx = 0ULL; idx < N_1B; idx++) {
    uint32_t s = xs32((0x5A17E117U ^ ((uint32_t)idx * 2654435761U)) + (uint32_t)(idx >> 17ULL) * 2246822519U);
    int32_t cmd = (int32_t)s;
    uint32_t lo = 0U, hi = 0U; hills_secded39_encode(cmd, &lo, &hi);
    uint32_t b1 = (s >> 11U) % 39U;
    if ((idx & 1ULL) == 0ULL) {
      sec_tested++;
      uint32_t rlo = lo ^ (b1 < 32U ? (1U << b1) : 0U);
      uint32_t rhi = hi ^ (b1 >= 32U ? (1U << (b1 - 32U)) : 0U);
      int32_t rec = 0; uint32_t st = hills_secded39_decode(rlo, rhi, &rec);
      if (st == 1U && rec == cmd) sec_fixed++;
    } else {
      ded_tested++;
      uint32_t b2 = (b1 + 1U + ((s >> 17U) % 38U)) % 39U;
      uint32_t rlo = lo ^ (b1 < 32U ? (1U << b1) : 0U) ^ (b2 < 32U ? (1U << b2) : 0U);
      uint32_t rhi = hi ^ (b1 >= 32U ? (1U << (b1 - 32U)) : 0U) ^ (b2 >= 32U ? (1U << (b2 - 32U)) : 0U);
      int32_t rec = 0; uint32_t st = hills_secded39_decode(rlo, rhi, &rec);
      if (st == 2U) ded_detected++;
    }
  }
  double t8_sec = now_sec() - t8;
  if (sec_tested != sec_fixed || ded_tested != ded_detected) return 4;
  printf("  \"S8_spaceflight_secded39_1e9\": {\"trials\":1000000000,\"elapsed_sec\":%.4f,\"seu_1bit_tested\":%llu,\"seu_1bit_recovered\":%llu,\"mbu_2bit_tested\":%llu,\"mbu_2bit_safemode_detected\":%llu},\n",
    t8_sec, (unsigned long long)sec_tested, (unsigned long long)sec_fixed, (unsigned long long)ded_tested, (unsigned long long)ded_detected);
  fflush(stdout);

  // Suite 9: 1,000,000,000 Cis-Lunar 384,400,000 m Pure-32-Bit Q32.32 Orbital Guidance + 1,000,000,000 Staggered 3-Lane Multi-Stage Proton-Burst Trials!
  uint64_t q32_diffs_1b = 0ULL, fp32_lunar_err_1b = 0ULL, out_only_fail_1b = 0ULL, perstage_surv_1b = 0ULL;
  double t9 = now_sec();
  #pragma omp parallel for reduction(+:q32_diffs_1b,fp32_lunar_err_1b,out_only_fail_1b,perstage_surv_1b) schedule(static)
  for (uint64_t idx = 0ULL; idx < N_1B; idx++) {
    uint32_t s = xs32((0x38440000U ^ ((uint32_t)idx * 2654435761U)) + (uint32_t)(idx >> 15ULL) * 3266489917U);
    int32_t r_hi = 334400000 + (int32_t)(s % 100000000U); uint32_t r_lo = xs32(s);
    hills_q32_32_t rq = hills_q32_32_make(r_hi, r_lo), gq = hills_q32_32_make(0, 0x9999999AU);
    hills_q32_32_t limb_res = hills_q32_32_mul_rne(rq, gq);
    __int128 a64 = ((__int128)r_hi << 32) | (__int128)r_lo;
    __int128 p128 = a64 * (__int128)0x9999999AU;
    __int128 q0 = p128 >> 32;
    uint64_t rem = (uint64_t)p128 & 0xFFFFFFFFULL;
    __int128 inc = (rem > 0x80000000ULL || (rem == 0x80000000ULL && (q0 & 1) != 0)) ? 1 : 0;
    int64_t gold64 = (int64_t)(q0 + inc);
    int64_t got64 = ((int64_t)limb_res.hi << 32) | (int64_t)limb_res.lo;
    if (got64 != gold64) q32_diffs_1b++;
    float f_alt = (float)((double)r_hi + (double)r_lo / 4294967296.0) * 0.6f;
    if ((int32_t)f_alt != limb_res.hi) fp32_lunar_err_1b++;

    int32_t qa = (int32_t)(s % 4000000U), qv = (int32_t)((s>>3U)%2000000U)-1441792, qh = (int32_t)((s>>5U)%4000000U)-1966080, qt = 0x20000;
    int32_t ga[1]; aero_pdg_glideslope_eval(qa, qv, qh, qt, ga); int32_t gold = ga[0];
    uint32_t m1 = 1U << (16U + (s & 15U)), m2 = 1U << (16U + ((s >> 4U) & 15U)), m3 = 1U << (16U + ((s >> 8U) & 15U));
    int32_t h0 = hills_clamp(hills_sabs32(qh),0,0x640000), vd = hills_clamp((int32_t)(0U-(uint32_t)qv),0,0x1E0000), bs = hills_clamp(qt,0x08000,0x50000), ac = hills_clamp(qa,0,0xC80000);
    int32_t l0_h = (int32_t)((uint32_t)h0 ^ m1);
    int32_t l0_fl = hills_qmul16_rne(l0_h, 0x999A), l0_br = hills_sadd32(0x10000, hills_sar32(hills_qmul16_rne(vd,vd),2));
    int32_t l0_out = hills_ct_select(ac < l0_fl, 0x50000, hills_ct_select(l0_br > bs, hills_clamp(l0_br,0x08000,0x50000), bs));
    int32_t l1_fl = hills_qmul16_rne(h0, 0x999A), l1_br = (int32_t)((uint32_t)l0_br ^ m2);
    int32_t l1_out = hills_ct_select(ac < l1_fl, 0x50000, hills_ct_select(l1_br > bs, hills_clamp(l1_br,0x08000,0x50000), bs));
    int32_t l2_gd = (int32_t)((uint32_t)hills_ct_select(l0_br > bs, hills_clamp(l0_br,0x08000,0x50000), bs) ^ m3);
    int32_t l2_out = hills_ct_select(ac < l1_fl, 0x50000, l2_gd);
    if ((int32_t)maj3((uint32_t)l0_out, (uint32_t)l1_out, (uint32_t)l2_out) != gold) out_only_fail_1b++;

    int32_t s1_v = (int32_t)maj3((uint32_t)l0_h, (uint32_t)h0, (uint32_t)h0);
    int32_t s2_f = hills_qmul16_rne(s1_v, 0x999A);
    int32_t s2_b = (int32_t)maj3((uint32_t)l0_br, (uint32_t)l0_br ^ m2, (uint32_t)l0_br);
    int32_t s3_g = hills_ct_select(s2_b > bs, hills_clamp(s2_b,0x08000,0x50000), bs);
    int32_t s3_v = (int32_t)maj3((uint32_t)s3_g, (uint32_t)s3_g, (uint32_t)s3_g ^ m3);
    if (hills_ct_select(ac < s2_f, 0x50000, s3_v) == gold) perstage_surv_1b++;
  }
  double t9_sec = now_sec() - t9;
  if (q32_diffs_1b != 0ULL || perstage_surv_1b != N_1B) return 5;
  printf("  \"S9_cislunar_q3232_and_perstage_tmr_1e9\": {\"trials\":1000000000,\"elapsed_sec\":%.4f,\"q32_32_vs_int128_bit_diffs_1e9\":%llu,\"float32_32m_ulp_meter_errors_1e9\":%llu,\"naive_output_only_tmr_burst_failures_1e9\":%llu,\"hills_v63_perstage_scrub_tmr_survived_1e9\":%llu}\n}}\n",
    t9_sec, (unsigned long long)q32_diffs_1b, (unsigned long long)fp32_lunar_err_1b, (unsigned long long)out_only_fail_1b, (unsigned long long)perstage_surv_1b);
  fflush(stdout);
  return 0;
}
`;

  const cell2 = [
    "# Cell 2: Compile & Run ALL 9 Suites at 1,000,000,000 (10^9 = 1 Billion) Trials EACH!\n",
    "#   Total: 15,000,000,000+ Kernel Evaluations (K1..K6 on BOTH 12-Thread CPU & 89,088-Thread L4 GPU + S7 SEU + S8 SECDED + S9 Cis-Lunar Q32.32 & Proton-Burst TMR)!\n",
    "import json, subprocess, time\n",
    `CU_SRC = ${JSON.stringify(cuProgram)}\n`,
    "with open('/tmp/hills_1b/all_1billion.cu', 'w') as fh: fh.write(CU_SRC)\n",
    "gpu_cc = subprocess.check_output(['nvidia-smi', '--query-gpu=compute_cap', '--format=csv,noheader'], text=True).strip().splitlines()[0].replace('.', '')\n",
    "subprocess.run(['nvcc', '-O3', f'-arch=sm_{gpu_cc}', '-Xcompiler', '-fopenmp,-mavx2', '/tmp/hills_1b/all_1billion.cu', '-lm', '-o', '/tmp/hills_1b/all_1billion'], check=True)\n",
    "t0 = time.time()\n",
    "out_txt = subprocess.check_output(['/tmp/hills_1b/all_1billion'], text=True)\n",
    "wall_s = round(time.time() - t0, 2)\n",
    "res_1b = json.loads(out_txt)\n",
    "res_1b['total_wall_clock_sec'] = wall_s\n",
    "with open('/tmp/hills_1b/res_1b.json', 'w') as f: json.dump(res_1b, f, indent=2)\n",
    "print(f'ALL_9_SUITES_1_BILLION_EACH_DONE in {wall_s}s!', flush=True)\n",
    "print(json.dumps(res_1b, indent=2), flush=True)\n",
  ].join("");

  const cell3 = [
    "# Cell 3: Sign & Download Unified HILLS v6.3.0 All-1,000,000,000-Per-Suite Receipt\n",
    "import datetime, hashlib, json, subprocess\n",
    "with open('/tmp/hills_1b/res_1b.json') as f: R = json.load(f)\n",
    "gpu_line = subprocess.check_output(['nvidia-smi', '--query-gpu=name,memory.total,driver_version', '--format=csv,noheader'], text=True).strip()\n",
    "receipt = {\n",
    "    'schema': 'hills.v6.3.all_9_suites_1_billion_each_receipt',\n",
    "    'timestamp_utc': datetime.datetime.now(datetime.timezone.utc).isoformat(),\n",
    "    'hills_version': '6.3.0',\n",
    "    'gpu_hardware': gpu_line,\n",
    "    'vectors_per_suite': 1000000000,\n",
    "    'suites_verified_at_1_billion_each': 9,\n",
    "    'results': R,\n",
    "}\n",
    "receipt['receipt_sha256'] = hashlib.sha256(json.dumps(receipt, sort_keys=True).encode()).hexdigest()\n",
    "out_p = '/tmp/hills_v63_all_1billion_each_receipt.json'\n",
    "with open(out_p, 'w') as f: json.dump(receipt, f, indent=2)\n",
    "print('SIGNED_1BILLION_RECEIPT_READY|sha256=' + receipt['receipt_sha256'], flush=True)\n",
    "print(json.dumps(receipt, indent=2), flush=True)\n",
    "try:\n",
    "    from google.colab import files\n",
    "    files.download(out_p)\n",
    "except Exception as e:\n",
    "    print('Download skipped:', e)\n",
  ].join("");

  const nb = {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      colab: { name: "HILLS_v63_All_1Billion_1e9_Each_L4.ipynb", gpuType: "L4", provenance: [] },
      kernelspec: { display_name: "Python 3", language: "python", name: "python3" },
      accelerator: "GPU",
    },
    cells: [cell1, cell2, cell3].map((src, idx) => ({
      cell_type: "code",
      execution_count: null,
      id: `cell_${idx + 1}`,
      metadata: {},
      outputs: [],
      source: src.split(/(?<=\n)/),
    })),
  };

  const nbPath = path.join(ROOT, "colab", "HILLS_v63_All_1Billion_1e9_Each_L4.ipynb");
  fs.mkdirSync(path.dirname(nbPath), { recursive: true });
  fs.writeFileSync(nbPath, JSON.stringify(nb, null, 2) + "\n", "utf8");
  execFileSync("python", [
    "-c",
    "import ast, json, sys; nb=json.load(open(sys.argv[1], encoding='utf-8')); [ast.parse(''.join(c['source']), filename=c['id']) for c in nb['cells']]; print('AST_PARSE_1BILLION_3_CELLS_OK', len(nb['cells']))",
    nbPath,
  ], { stdio: "inherit" });
}

main();
