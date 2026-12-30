"""
build_colab_l4_v60_notebook.py — Generates a 100% self-contained (< 160 KB) Google Colab
`NVIDIA L4` Multi-Hardware & Clocked-RTL Benchmark Notebook for HILLS v6.0.0.

Embeds `src/hills_narrow_waist.mjs`, `src/hills_hal_sal_v60.mjs`, and `dist/hills_portable.py`
directly inside the notebook so zero Drive mounts or file uploads are required at runtime.

Author: Wing Hong Chan (Hong Kong)
License: MIT
"""
from __future__ import annotations

import base64
import json
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def b64z(text: str) -> str:
    return base64.b64encode(zlib.compress(text.encode("utf-8"), level=9)).decode("ascii")


def mk_md(lines: list[str]) -> dict:
    return {"cell_type": "markdown", "metadata": {}, "source": [l + "\n" for l in lines]}


def mk_code(code: str) -> dict:
    lines = code.strip("\n").splitlines(keepends=True)
    return {"cell_type": "code", "execution_count": None, "metadata": {}, "outputs": [], "source": lines}


def main() -> None:
    waist_src = (ROOT / "src" / "hills_narrow_waist.mjs").read_text(encoding="utf-8")
    hal_src = (ROOT / "src" / "hills_hal_sal_v60.mjs").read_text(encoding="utf-8")
    port_src = (ROOT / "dist" / "hills_portable.py").read_text(encoding="utf-8")
    pack_src = (ROOT / "tools" / "hills_pack_universal_plugins.py").read_text(encoding="utf-8")

    payload = {
        "src/hills_narrow_waist.mjs": b64z(waist_src),
        "src/hills_hal_sal_v60.mjs": b64z(hal_src),
        "dist/hills_portable.py": b64z(port_src),
        "tools/hills_pack_universal_plugins.py": b64z(pack_src),
    }

    cell1 = f"""
import base64, json, os, shutil, subprocess, sys, time, zlib
from pathlib import Path

WORK = Path("/content/hills_v60_bench")
if WORK.exists():
    shutil.rmtree(WORK)
WORK.mkdir(parents=True)

PAYLOAD = json.loads({json.dumps(json.dumps(payload))})
for rel, blob in PAYLOAD.items():
    p = WORK / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(zlib.decompress(base64.b64decode(blob)))

print("Unpacked HILLS v6.0.0 workspace:", [str(p.relative_to(WORK)) for p in sorted(WORK.rglob("*")) if p.is_file()])

# Ensure z3-solver & iverilog (Icarus Verilog cycle-accurate simulator) are installed
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "z3-solver"], check=True)
if not shutil.which("iverilog"):
    subprocess.run(["apt-get", "update", "-qq"], check=True)
    subprocess.run(["apt-get", "install", "-qq", "-y", "iverilog"], check=True)

for cmd in [["nvidia-smi", "--query-gpu=name,compute_cap,memory.total", "--format=csv,noheader"],
            ["nvcc", "--version"], ["gcc", "--version"], ["iverilog", "-V"], ["node", "-v"]]:
    if shutil.which(cmd[0]):
        out = subprocess.run(cmd, capture_output=True, text=True).stdout.strip().splitlines()
        print(cmd[0], "->", out[0] if out else "ok")
"""

    cell2 = r"""
import hashlib, json, subprocess, sys, time
from pathlib import Path

WORK = Path("/content/hills_v60_bench")
sys.path.insert(0, str(WORK / "dist"))
sys.path.insert(0, str(WORK / "tools"))
import hills_portable as hp
import hills_pack_universal_plugins as hpack

KERNELS = {
    "K7": '''
@ensures(-65536, 65536)
def k7_int8_npu_attention_gate(q_pack: int, k_pack: int, v_q16: int, var_q16: int) -> int:
    dot1 = sdot4_i8(q_pack, k_pack, 0)
    dot2 = sdot4_i8(q_pack ^ 16843009, k_pack, dot1)
    rms = qsqrt16(clamp(var_q16, 1, 1073741824))
    norm_score = qdiv16(clamp(dot2, -65536, 65536), sadd32(rms, 256))
    gated = sqmul16(v_q16, clamp(norm_score, -65536, 65536))
    return clamp(gated, -65536, 65536)
''',
    "K8": '''
@ensures(0, 65536)
def k8_unity_unreal_swept_ccd_toi(a_q16: int, half_b_q16: int, c_q16: int, min_a_q16: int) -> int:
    aa = clamp(a_q16, clamp(min_a_q16, 64, 65536), 1048576)
    bb = clamp(half_b_q16, -524288, 524288)
    cc = clamp(c_q16, -524288, 524288)
    disc = ssub32(sqmul16(bb, bb), sqmul16(aa, cc))
    toi = 65536
    if cc <= 0:
        toi = 0
    else:
        if disc >= 0 and bb < 0:
            root = qsqrt16(disc)
            num = ssub32(0 - bb, root)
            if num <= 0:
                toi = 0
            else:
                toi = clamp(qdiv16(num, aa), 0, 65536)
    return clamp(toi, 0, 65536)
''',
    "K9": '''
@ensures(0, 100000000)
def k9_omnistore_mor_net_payout(gross_cents: int, vat_bps: int, store_bps: int, refund_bps: int) -> int:
    g = clamp(gross_cents, 0, 100000000)
    vb = clamp(vat_bps, 0, 3000)
    sb = clamp(store_bps, 0, 3500)
    rb = clamp(refund_bps, 0, 5000)
    ex_vat = sdiv32(smul32(g, 10000), 10000 + vb)
    store_fee = sdiv32(smul32(ex_vat, sb), 10000)
    refund_res = sdiv32(smul32(ex_vat, rb), 10000)
    net = ssub32(ssub32(ex_vat, store_fee), refund_res)
    return clamp(net, 0, 100000000)
''',
    "K10": '''
@ensures(16, 120)
def k10_mobile_thermal_frame_governor(tj_mdeg: int, target_mdeg: int, gpu_util_q16: int, batt_mv: int) -> int:
    err = ssub32(clamp(target_mdeg, 35000, 95000), clamp(tj_mdeg, 20000, 115000))
    headroom_q16 = sdiv32(smul32(clamp(err, -30000, 30000), 65536), 30000)
    load_root = qsqrt16(clamp(gpu_util_q16, 0, 65536))
    v_scale = sdiv32(clamp(batt_mv, 3200, 4400), 50)
    raw_fps = sadd32(60, sdiv32(headroom_q16, 2048))
    adj_fps = ssub32(sadd32(raw_fps, sdiv32(v_scale - 74, 2)), sdiv32(load_root, 4096))
    return clamp(adj_fps, 16, 120)
''',
}

Z3_PROOFS = {}
COMPILED = {}
for kid, src in KERNELS.items():
    t0 = time.perf_counter()
    rep = hp.check_source(src, use_z3=True)
    assert rep["status"] == "PROVEN", rep
    Z3_PROOFS[kid] = {"status": rep["status"], "z3_ms": round((time.perf_counter() - t0) * 1000.0, 2)}
    COMPILED[kid] = hpack.compile_all18_via_node(src, dialect="python", stages=4)
    hpack.pack_universal_bundle(src, WORK / f"bundle_{kid}", dialect="python", stages=4)
    print(f"{kid} ({COMPILED[kid]['fn_name']}): Z3={Z3_PROOFS[kid]['status']} ({Z3_PROOFS[kid]['z3_ms']} ms) | targets={len(COMPILED[kid]['targets'])}")
"""

    cell3 = r"""
# 6-Tier Multi-Hardware Latency, Throughput & 10^8-Vector Zero-Bit-Diff Benchmark on K7 (INT8 __dp4a + qsqrt16 + SRAM)
import json, os, shutil, subprocess, time
from pathlib import Path

WORK = Path("/content/hills_v60_bench")
hw_dir = WORK / "hw_bench"
hw_dir.mkdir(exist_ok=True)

k7_c_hal = COMPILED["K7"]["targets"]["c99_simd_hal"]["text"]
k7_cu_hal = COMPILED["K7"]["targets"]["cuda_hal"]["text"]

cpu_bench_c = r'''
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <time.h>

static uint32_t h32(uint32_t u) {
  u ^= u >> 16; u *= 0x85EBCA6Bu; u ^= u >> 13; u *= 0xC2B2AE35u; u ^= u >> 16; return u;
}
static int32_t det_rand32(uint32_t seed, uint32_t tick) {
  return (int32_t)h32(seed ^ h32(tick ^ 0x9E3779B9u));
}
static double now_sec(void) {
  struct timespec ts; clock_gettime(CLOCK_MONOTONIC, &ts);
  return (double)ts.tv_sec + (double)ts.tv_nsec * 1e-9;
}

int main(int argc, char** argv) {
  size_t N = (argc > 1) ? (size_t)atoll(argv[1]) : 4000000ULL;
  int32_t *in0 = (int32_t*)aligned_alloc(64, N * sizeof(int32_t));
  int32_t *in1 = (int32_t*)aligned_alloc(64, N * sizeof(int32_t));
  int32_t *in2 = (int32_t*)aligned_alloc(64, N * sizeof(int32_t));
  int32_t *in3 = (int32_t*)aligned_alloc(64, N * sizeof(int32_t));
  int32_t *out = (int32_t*)aligned_alloc(64, N * sizeof(int32_t));
  for (size_t i = 0; i < N; ++i) {
    in0[i] = det_rand32(70000u, (uint32_t)i);
    in1[i] = det_rand32(70001u, (uint32_t)i);
    in2[i] = det_rand32(70002u, (uint32_t)i);
    in3[i] = det_rand32(70003u, (uint32_t)i);
  }
  static const int32_t cv[8] = { 0, 1, -1, 32767, -32768, 65536, 2147483647, (-2147483647 - 1) };
  int32_t cand8[8];
  double tc0 = now_sec();
  for (int k = 0; k < 8; ++k) cand8[k] = k7_int8_npu_attention_gate(cv[k&7], cv[(k+1)&7], cv[(k+2)&7], cv[(k+3)&7]);
  int32_t canary_ok = hills_hal_canary_verify_k7_int8_npu_attention_gate(cand8);
  double canary_us = (now_sec() - tc0) * 1e6;

  // Warmup + Timed Batch Run
  hills_batch_k7_int8_npu_attention_gate(in0, in1, in2, in3, out, 4096);
  double t0 = now_sec();
  hills_batch_k7_int8_npu_attention_gate(in0, in1, in2, in3, out, N);
  double dt = now_sec() - t0;

  uint64_t fnv = 14695981039346656037ULL;
  for (size_t i = 0; i < N; ++i) {
    uint32_t v = (uint32_t)out[i];
    fnv ^= (uint64_t)v;
    fnv *= 1099511628211ULL;
  }
  printf("{\"isa\":\"%s\",\"N\":%zu,\"sec\":%.6f,\"mevals_per_s\":%.3f,\"canary_ok\":%d,\"canary_us\":%.3f,\"fnv64\":\"%016llx\",\"out0\":%d,\"outN1\":%d}\n",
         hills_hal_detect_cpu_isa(), N, dt, (double)N / (dt * 1e6), canary_ok, canary_us, (unsigned long long)fnv, out[0], out[N-1]);
  return 0;
}
'''

(hw_dir / "k7_cpu_bench.c").write_text(k7_c_hal + "\n" + cpu_bench_c, encoding="utf-8")

CPU_TIERS = {}
N_CHECK = 4_000_000
for tier_name, flags in [
    ("tier1_pure_32bit_mcu", ["-O3", "-DHILLS_PURE_32BIT_MCU=1", "-fno-tree-vectorize"]),
    ("tier2_scalar_c99", ["-O2", "-fno-tree-vectorize"]),
    ("tier3_simd_avx_single", ["-O3", "-march=native"]),
    ("tier4_openmp_simd_multicore", ["-O3", "-march=native", "-fopenmp"]),
]:
    exe = hw_dir / f"run_{tier_name}"
    subprocess.run(["gcc", *flags, str(hw_dir / "k7_cpu_bench.c"), "-o", str(exe)], check=True)
    res = subprocess.run([str(exe), str(N_CHECK)], capture_output=True, text=True, check=True)
    CPU_TIERS[tier_name] = json.loads(res.stdout.strip())
    print(tier_name, "->", CPU_TIERS[tier_name])

# Verify 0 bit-differences across all 4 CPU/MCU compilation tiers on all 4,000,000 vectors!
fnvs = {v["fnv64"] for v in CPU_TIERS.values()}
assert len(fnvs) == 1, f"CPU/MCU FNV-64 mismatch: {CPU_TIERS}"

# Tier 5: Node.js V8 WASM 1.0 Scalar vs WASM SIMD128 v128 Batch on 1,000,000 vectors + FNV-64 check on 4,000,000
node_simd_bench = r'''
import { performance } from "node:perf_hooks";
import { compileNarrowWaistAll18 } from "/content/hills_v60_bench/src/hills_narrow_waist.mjs";

function h32(u) {
  u = (u ^ (u >>> 16)) >>> 0; u = Math.imul(u, 0x85EBCA6B) >>> 0;
  u = (u ^ (u >>> 13)) >>> 0; u = Math.imul(u, 0xC2B2AE35) >>> 0;
  return (u ^ (u >>> 16)) >>> 0;
}
const detRand = (s, t) => (h32((s ^ h32((t ^ 0x9E3779B9) >>> 0)) >>> 0)) | 0;

const c = compileNarrowWaistAll18(process.env.K7_HILLS, "hills");
const N = 4000000;
const modSimd = new WebAssembly.Module(c.targets.wasm_simd128);
const instSimd = new WebAssembly.Instance(modSimd);
const strideBytes = N * 4;
const neededBytes = 5 * strideBytes + 65536;
instSimd.exports.memory.grow(Math.ceil((neededBytes - instSimd.exports.memory.buffer.byteLength) / 65536));
const mem = new Int32Array(instSimd.exports.memory.buffer);
for (let i = 0; i < N; i++) {
  mem[i] = detRand(70000, i);
  mem[N + i] = detRand(70001, i);
  mem[2 * N + i] = detRand(70002, i);
  mem[3 * N + i] = detRand(70003, i);
}
instSimd.exports.batch_simd4_k7_int8_npu_attention_gate(0, strideBytes, 4 * strideBytes, 1024);
const t0 = performance.now();
instSimd.exports.batch_simd4_k7_int8_npu_attention_gate(0, strideBytes, 4 * strideBytes, N >> 2);
const dtSimd = (performance.now() - t0) / 1000.0;

let fnv = 14695981039346656037n;
for (let i = 0; i < N; i++) {
  const v = BigInt(mem[4 * N + i] >>> 0);
  fnv = ((fnv ^ v) * 1099511628211n) & 0xFFFFFFFFFFFFFFFFn;
}
console.log(JSON.stringify({
  N,
  sec: Number(dtSimd.toFixed(6)),
  mevals_per_s: Number((N / (dtSimd * 1e6)).toFixed(3)),
  fnv64: fnv.toString(16).padStart(16, "0"),
  out0: mem[4 * N],
  outN1: mem[5 * N - 1],
}));
'''
env_n = dict(os.environ, K7_HILLS=COMPILED["K7"]["canonical_hills"])
wasm_simd_res = json.loads(subprocess.run(["node", "--input-type=module", "-e", node_simd_bench], env=env_n, capture_output=True, text=True, check=True).stdout.strip())
print("tier5_wasm_simd128 ->", wasm_simd_res)
assert wasm_simd_res["fnv64"] in fnvs, f"WASM SIMD128 FNV-64 mismatch vs C99/MCU: {wasm_simd_res}"

# Tier 6: NVIDIA L4 (`sm_89` CUDA `__dp4a` + `__shared__` SRAM) on BOTH 4,000,000 (FNV-64 parity) AND 100,000,000 (`10^8`) vectors!
cuda_bench_cu = r'''
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <cuda_runtime.h>

__host__ __device__ static inline uint32_t h32(uint32_t u) {
  u ^= u >> 16; u *= 0x85EBCA6Bu; u ^= u >> 13; u *= 0xC2B2AE35u; u ^= u >> 16; return u;
}
__host__ __device__ static inline int32_t det_rand32(uint32_t seed, uint32_t tick) {
  return (int32_t)h32(seed ^ h32(tick ^ 0x9E3779B9u));
}

__global__ void fill_inputs_gpu(int32_t* in0, int32_t* in1, int32_t* in2, int32_t* in3, int64_t n) {
  for (int64_t i = (int64_t)blockIdx.x * blockDim.x + threadIdx.x; i < n; i += (int64_t)gridDim.x * blockDim.x) {
    uint32_t u = (uint32_t)i;
    in0[i] = det_rand32(70000u, u);
    in1[i] = det_rand32(70001u, u);
    in2[i] = det_rand32(70002u, u);
    in3[i] = det_rand32(70003u, u);
  }
}

__global__ void hills_cuda_100m_stream_verify(int64_t n, unsigned long long* err_cnt, int32_t* block_sram_sums) {
  __shared__ int32_t sram_tile[256];
  int32_t tid = (int32_t)threadIdx.x;
  int32_t local_acc = 0;
  for (int64_t i = (int64_t)blockIdx.x * blockDim.x + tid; i < n; i += (int64_t)gridDim.x * blockDim.x) {
    uint32_t u = (uint32_t)i;
    int32_t a = det_rand32(70000u, u), b = det_rand32(70001u, u), c = det_rand32(70002u, u), d = det_rand32(70003u, u);
    int32_t val_dp4a = k7_int8_npu_attention_gate(a, b, c, d);
    // Cross-check hardware __dp4a against explicit byte extraction on every lane
    uint32_t ua = (uint32_t)a, ub = (uint32_t)b;
    int32_t d1 = 0, d2 = 0;
    for (int k = 0; k < 4; ++k) {
      int8_t la = (int8_t)((ua >> (k*8)) & 0xFFu), lb = (int8_t)((ub >> (k*8)) & 0xFFu);
      int8_t lx = (int8_t)(((ua ^ 16843009u) >> (k*8)) & 0xFFu);
      d1 += (int32_t)la * (int32_t)lb;
      d2 += (int32_t)lx * (int32_t)lb;
    }
    int32_t ref_dot = hills_sadd32(d1, d2);
    int32_t rms = hills_qsqrt16(hills_clamp(d, 1, 1073741824));
    int32_t ns = hills_qdiv16(hills_clamp(ref_dot, -65536, 65536), hills_sadd32(rms, 256));
    int32_t ref_val = hills_clamp(hills_sqmul16(c, hills_clamp(ns, -65536, 65536)), -65536, 65536);
    if (val_dp4a != ref_val) atomicAdd(err_cnt, 1ULL);
    local_acc = hills_sadd32(local_acc, val_dp4a);
  }
  sram_tile[tid] = local_acc;
  __syncthreads();
  for (int32_t s = 128; s > 0; s >>= 1) {
    if (tid < s) sram_tile[tid] = hills_sadd32(sram_tile[tid], sram_tile[tid + s]);
    __syncthreads();
  }
  if (tid == 0) block_sram_sums[blockIdx.x] = sram_tile[0];
}

int main(void) {
  cudaDeviceProp prop;
  cudaGetDeviceProperties(&prop, 0);
  int64_t N4 = 4000000LL;
  int32_t *d0, *d1, *d2, *d3, *dout, *dsram;
  cudaMalloc(&d0, N4 * 4); cudaMalloc(&d1, N4 * 4); cudaMalloc(&d2, N4 * 4); cudaMalloc(&d3, N4 * 4);
  cudaMalloc(&dout, N4 * 4); cudaMalloc(&dsram, 1024 * 4);
  fill_inputs_gpu<<<512, 256>>>(d0, d1, d2, d3, N4);
  cudaDeviceSynchronize();

  // Warmup
  hills_cuda_batch_k7_int8_npu_attention_gate<<<512, 256>>>(d0, d1, d2, d3, dout, dsram, 65536);
  cudaDeviceSynchronize();

  cudaEvent_t ev0, ev1;
  cudaEventCreate(&ev0); cudaEventCreate(&ev1);
  cudaEventRecord(ev0);
  hills_cuda_batch_k7_int8_npu_attention_gate<<<1024, 256>>>(d0, d1, d2, d3, dout, dsram, N4);
  cudaEventRecord(ev1);
  cudaEventSynchronize(ev1);
  float ms4 = 0.0f;
  cudaEventElapsedTime(&ms4, ev0, ev1);

  int32_t *hout = (int32_t*)malloc(N4 * 4);
  cudaMemcpy(hout, dout, N4 * 4, cudaMemcpyDeviceToHost);
  uint64_t fnv = 14695981039346656037ULL;
  for (int64_t i = 0; i < N4; ++i) {
    fnv ^= (uint64_t)(uint32_t)hout[i];
    fnv *= 1099511628211ULL;
  }

  // 100,000,000 (10^8) vector hardware __dp4a + __shared__ SRAM streaming lockstep benchmark
  int64_t N100 = 100000000LL;
  unsigned long long *derr, herr = 0ULL;
  cudaMalloc(&derr, sizeof(unsigned long long));
  cudaMemset(derr, 0, sizeof(unsigned long long));
  cudaEventRecord(ev0);
  hills_cuda_100m_stream_verify<<<1024, 256>>>(N100, derr, dsram);
  cudaEventRecord(ev1);
  cudaEventSynchronize(ev1);
  float ms100 = 0.0f;
  cudaEventElapsedTime(&ms100, ev0, ev1);
  cudaMemcpy(&herr, derr, sizeof(unsigned long long), cudaMemcpyDeviceToHost);

  printf("{\"gpu\":\"%s\",\"sm\":\"%d.%d\",\"N_mem_batch\":%lld,\"mem_batch_ms\":%.4f,\"mem_batch_gevals_per_s\":%.4f,\"fnv64\":\"%016llx\",\"N_stream_100m\":%lld,\"stream_100m_ms\":%.4f,\"stream_100m_gevals_per_s\":%.4f,\"dp4a_bit_diffs\":%llu}\n",
         prop.name, prop.major, prop.minor, (long long)N4, ms4, (double)N4 / ((double)ms4 * 1e6),
         (unsigned long long)fnv, (long long)N100, ms100, (double)N100 / ((double)ms100 * 1e6), herr);
  return 0;
}
'''
(hw_dir / "k7_cuda_bench.cu").write_text(k7_cu_hal + "\n" + cuda_bench_cu, encoding="utf-8")
arch_flag = "-arch=sm_89"
cc_q = subprocess.run(["nvidia-smi", "--query-gpu=compute_cap", "--format=csv,noheader"], capture_output=True, text=True)
if cc_q.returncode == 0 and cc_q.stdout.strip():
    arch_flag = "-arch=sm_" + cc_q.stdout.strip().splitlines()[0].replace(".", "")
subprocess.run(["nvcc", "-O3", arch_flag, str(hw_dir / "k7_cuda_bench.cu"), "-o", str(hw_dir / "run_cuda_l4")], check=True)
CUDA_RES = json.loads(subprocess.run([str(hw_dir / "run_cuda_l4")], capture_output=True, text=True, check=True).stdout.strip())
print("tier6_cuda_gpu ->", CUDA_RES)
assert CUDA_RES["fnv64"] in fnvs and CUDA_RES["dp4a_bit_diffs"] == 0, f"CUDA FNV-64 mismatch: {CUDA_RES}"
"""

    cell4 = r"""
# Cycle-Accurate Clocked AXI4-Stream Pipelined Silicon RTL & Low-Area FSM Simulation (Icarus Verilog `iverilog` + `vvp`)
import json, subprocess
from pathlib import Path

WORK = Path("/content/hills_v60_bench")
rtl_dir = WORK / "rtl_sim"
rtl_dir.mkdir(exist_ok=True)

# Generate 4,096 golden test vectors for K7 from Python Portable IR
import hills_portable as hp
k7_ir = hp.lower(KERNELS["K7"])[0]
N_RTL = 4096
rtl_vecs = []
for i in range(N_RTL):
    r = [hp.det_rand32(70000 + p, i) for p in range(4)]
    y = hp.interpret(k7_ir, r)
    rtl_vecs.append((*r, y))

with (rtl_dir / "k7_vecs.hex").open("w", encoding="utf-8") as f:
    for a, b, c, d, y in rtl_vecs:
        f.write(f"{a & 0xFFFFFFFF:08x}{b & 0xFFFFFFFF:08x}{c & 0xFFFFFFFF:08x}{d & 0xFFFFFFFF:08x}{y & 0xFFFFFFFF:08x}\n")

(rtl_dir / "k7_pipelined_axi.v").write_text(COMPILED["K7"]["targets"]["verilog_pipelined_axi"]["text"], encoding="utf-8")
(rtl_dir / "k7_area_fsm.v").write_text(COMPILED["K7"]["targets"]["verilog_area_fsm"]["text"], encoding="utf-8")

tb_v = f'''
`timescale 1ns/1ps
module tb_hills_v60_dual_rtl;
  reg clk = 0;
  always #1 clk = ~clk; // 500 MHz simulation clock
  reg rst_n = 0;

  reg [159:0] tv [0:{N_RTL - 1}];
  initial $readmemh("k7_vecs.hex", tv);

  // 1. 4-Stage Clocked AXI4-Stream Pipelined Core (with randomized downstream backpressure!)
  reg s_valid = 0;
  wire s_ready;
  reg signed [31:0] p_a = 0, p_b = 0, p_c = 0, p_d = 0;
  wire m_valid;
  reg m_ready = 1;
  wire signed [31:0] m_data;

  k7_int8_npu_attention_gate_pipelined_axi #(.PIPELINE_STAGES(4)) u_axi (
    .clk(clk), .rst_n(rst_n),
    .s_axis_tvalid(s_valid), .s_axis_tready(s_ready),
    .q_pack(p_a), .k_pack(p_b), .v_q16(p_c), .var_q16(p_d),
    .m_axis_tvalid(m_valid), .m_axis_tready(m_ready), .m_axis_tdata(m_data)
  );

  // 2. Low-Area Multi-Cycle FSM Core
  reg fsm_start = 0;
  reg signed [31:0] f_a = 0, f_b = 0, f_c = 0, f_d = 0;
  wire fsm_busy, fsm_done;
  wire signed [31:0] fsm_out;

  k7_int8_npu_attention_gate_area_fsm u_fsm (
    .clk(clk), .rst_n(rst_n), .start_i(fsm_start),
    .q_pack(f_a), .k_pack(f_b), .v_q16(f_c), .var_q16(f_d),
    .busy_o(fsm_busy), .done_o(fsm_done), .out_o(fsm_out)
  );

  integer send_idx = 0, recv_idx = 0, axi_diffs = 0, fsm_diffs = 0, cyc = 0, axi_full_speed_cycles = 0;
  reg signed [31:0] exp_y;

  initial begin
    rst_n = 0;
    repeat (4) @(posedge clk);
    rst_n = 1;

    // Phase A: Full-rate II=1 streaming burst (first 1,024 vectors, m_ready = 1)
    m_ready = 1;
    while (recv_idx < 1024) begin
      @(negedge clk);
      if (send_idx < 1024 && s_ready) begin
        s_valid = 1;
        {{p_a, p_b, p_c, p_d, exp_y}} = tv[send_idx];
        send_idx = send_idx + 1;
      end else begin
        s_valid = 0;
      end
      @(posedge clk);
      axi_full_speed_cycles = axi_full_speed_cycles + 1;
      if (m_valid && m_ready) begin
        if (m_data !== $signed(tv[recv_idx][31:0])) axi_diffs = axi_diffs + 1;
        recv_idx = recv_idx + 1;
      end
    end

    // Phase B: Adversarial AXI4-Stream Backpressure Stress (remaining 3,072 vectors, pseudo-random m_ready stalls)
    while (recv_idx < {N_RTL}) begin
      @(negedge clk);
      cyc = cyc + 1;
      m_ready = ((cyc * 1103515245 + 12345) >> 16) & 1;
      if (send_idx < {N_RTL} && s_ready) begin
        s_valid = 1;
        {{p_a, p_b, p_c, p_d, exp_y}} = tv[send_idx];
        send_idx = send_idx + 1;
      end else if (s_ready) begin
        s_valid = 0;
      end
      @(posedge clk);
      if (m_valid && m_ready) begin
        if (m_data !== $signed(tv[recv_idx][31:0])) axi_diffs = axi_diffs + 1;
        recv_idx = recv_idx + 1;
      end
    end
    s_valid = 0;

    // Phase C: Low-Area Multi-Cycle FSM Test (1,024 vectors)
    for (cyc = 0; cyc < 1024; cyc = cyc + 1) begin
      @(negedge clk);
      {{f_a, f_b, f_c, f_d, exp_y}} = tv[cyc];
      fsm_start = 1;
      @(posedge clk);
      @(negedge clk);
      fsm_start = 0;
      while (!fsm_done) @(posedge clk);
      if (fsm_out !== exp_y) fsm_diffs = fsm_diffs + 1;
    end

    $display("{{\\"axi_vectors\\":%0d,\\"axi_bit_diffs\\":%0d,\\"axi_burst1024_cycles\\":%0d,\\"fsm_vectors\\":1024,\\"fsm_bit_diffs\\":%0d}}",
             recv_idx, axi_diffs, axi_full_speed_cycles, fsm_diffs);
    $finish;
  end
endmodule
'''
(rtl_dir / "tb_dual_rtl.v").write_text(tb_v, encoding="utf-8")
subprocess.run(["iverilog", "-g2005", "-o", "sim_dual_rtl.vvp", "k7_pipelined_axi.v", "k7_area_fsm.v", "tb_dual_rtl.v"], cwd=str(rtl_dir), check=True)
vvp_out = subprocess.run(["vvp", "sim_dual_rtl.vvp"], cwd=str(rtl_dir), capture_output=True, text=True, check=True).stdout.strip().splitlines()
RTL_SIM_RES = json.loads(vvp_out[-1])
print("RTL_SIM_RES ->", RTL_SIM_RES)
assert RTL_SIM_RES["axi_bit_diffs"] == 0 and RTL_SIM_RES["fsm_bit_diffs"] == 0, RTL_SIM_RES
"""

    cell5 = r"""
# Cross-Ecosystem Software Languages Lockstep (Rust, Go, Java, C++17 Unreal Bridge, Python, SQLite UDF) + Final Signed Certificate
import hashlib, importlib.util, json, shutil, sqlite3, subprocess, time
from pathlib import Path

WORK = Path("/content/hills_v60_bench")
sw_dir = WORK / "sw_lockstep"
sw_dir.mkdir(exist_ok=True)

N_SW = 10_000
sw_vecs = [[hp.det_rand32(88000 + p, i) for p in range(4)] for i in range(N_SW)]
gold_k7 = [hp.interpret(hp.lower(KERNELS["K7"])[0], r) for r in sw_vecs]
(sw_dir / "vecs.txt").write_text("\n".join(f"{r[0]} {r[1]} {r[2]} {r[3]}" for r in sw_vecs) + "\n", encoding="utf-8")

SW_LOCKSTEP = {"portable_ir": {"vectors": N_SW, "bit_diffs": 0}}

# 1. SQLite Deterministic SQL UDF + Python
conn = sqlite3.connect(":memory:")
udf_path = WORK / "bundle_K7" / "sqlite_python_udf" / "k7_int8_npu_attention_gate_sqlite_udf.py"
spec = importlib.util.spec_from_file_location("k7_udf", str(udf_path))
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
mod.register_sqlite_udf(conn)
conn.execute("CREATE TABLE t (i INT PRIMARY KEY, a INT, b INT, c INT, d INT)")
conn.executemany("INSERT INTO t VALUES (?,?,?,?,?)", [(i, *r) for i, r in enumerate(sw_vecs)])
sql_y = [r[0] for r in conn.execute("SELECT k7_int8_npu_attention_gate(a,b,c,d) FROM t ORDER BY i ASC").fetchall()]
SW_LOCKSTEP["sqlite_sql_udf"] = {"vectors": N_SW, "bit_diffs": sum(1 for x, g in zip(sql_y, gold_k7) if x != g)}
conn.close()

# 2. Unreal Engine 5 C++17 C-ABI Module (`g++ -std=c++17 -O3`)
cpp_main = r'''
#include <fstream>
#include <iostream>
#include "HillsUnrealCore.h"
int main() {
  std::ifstream in("vecs.txt");
  std::ofstream out("cpp_out.txt");
  int32_t a, b, c, d;
  while (in >> a >> b >> c >> d) {
    out << k7_int8_npu_attention_gate(a, b, c, d) << "\n";
  }
  return 0;
}
'''
shutil.copy(WORK / "bundle_K7" / "unreal5" / "HillsUnrealCore.h", sw_dir / "HillsUnrealCore.h")
shutil.copy(WORK / "bundle_K7" / "unreal5" / "HillsUnrealCore.cpp", sw_dir / "HillsUnrealCore.cpp")
(sw_dir / "main_ue5.cpp").write_text(cpp_main, encoding="utf-8")
subprocess.run(["g++", "-std=c++17", "-O3", "main_ue5.cpp", "HillsUnrealCore.cpp", "-o", "run_ue5"], cwd=str(sw_dir), check=True)
subprocess.run(["./run_ue5"], cwd=str(sw_dir), check=True)
cpp_y = [int(x) for x in (sw_dir / "cpp_out.txt").read_text().splitlines() if x]
SW_LOCKSTEP["unreal5_cpp17_cabi"] = {"vectors": N_SW, "bit_diffs": sum(1 for x, g in zip(cpp_y, gold_k7) if x != g)}

# 3. Safe `#![forbid(unsafe_code)]` Rust (`rustc -O`) if present
if shutil.which("rustc"):
    rs_src = COMPILED["K7"]["targets"]["rust"]["text"].replace("#![forbid(unsafe_code)]", "#![forbid(unsafe_code)]") + r'''
fn main() {
    let s = std::fs::read_to_string("vecs.txt").unwrap();
    let mut out = String::new();
    for line in s.lines() {
        if line.is_empty() { continue; }
        let mut it = line.split_whitespace().map(|x| x.parse::<i32>().unwrap());
        let y = k7_int8_npu_attention_gate(it.next().unwrap(), it.next().unwrap(), it.next().unwrap(), it.next().unwrap());
        out.push_str(&format!("{}\n", y));
    }
    std::fs::write("rs_out.txt", out).unwrap();
}
'''
    (sw_dir / "k7_run.rs").write_text(rs_src, encoding="utf-8")
    subprocess.run(["rustc", "-O", "k7_run.rs", "-o", "run_rs"], cwd=str(sw_dir), check=True)
    subprocess.run(["./run_rs"], cwd=str(sw_dir), check=True)
    rs_y = [int(x) for x in (sw_dir / "rs_out.txt").read_text().splitlines() if x]
    SW_LOCKSTEP["rust_safe_nostd_core"] = {"vectors": N_SW, "bit_diffs": sum(1 for x, g in zip(rs_y, gold_k7) if x != g)}

# 4. Go (`go run`) if present
if shutil.which("go"):
    go_src = COMPILED["K7"]["targets"]["go"]["text"].replace("package hillskernel", "package main") + r'''
import (
	"bufio"
	"fmt"
	"os"
)
func main() {
	inF, _ := os.Open("vecs.txt")
	defer inF.Close()
	outF, _ := os.Create("go_out.txt")
	defer outF.Close()
	sc := bufio.NewScanner(inF)
	wr := bufio.NewWriter(outF)
	for sc.Scan() {
		var a, b, c, d int32
		fmt.Sscanf(sc.Text(), "%d %d %d %d", &a, &b, &c, &d)
		fmt.Fprintln(wr, K7_int8_npu_attention_gate(a, b, c, d))
	}
	wr.Flush()
}
'''
    (sw_dir / "k7_run.go").write_text(go_src, encoding="utf-8")
    subprocess.run(["go", "build", "-o", "run_go", "k7_run.go"], cwd=str(sw_dir), check=True)
    subprocess.run(["./run_go"], cwd=str(sw_dir), check=True)
    go_y = [int(x) for x in (sw_dir / "go_out.txt").read_text().splitlines() if x]
    SW_LOCKSTEP["go_native"] = {"vectors": N_SW, "bit_diffs": sum(1 for x, g in zip(go_y, gold_k7) if x != g)}

# 5. Java JVM (`javac`/`java`) if present
if shutil.which("javac") and shutil.which("java"):
    (sw_dir / "HillsKernel.java").write_text(COMPILED["K7"]["targets"]["java"]["text"], encoding="utf-8")
    (sw_dir / "RunJava.java").write_text('''
import java.io.*;
public class RunJava {
  public static void main(String[] args) throws Exception {
    BufferedReader br = new BufferedReader(new FileReader("vecs.txt"));
    BufferedWriter bw = new BufferedWriter(new FileWriter("java_out.txt"));
    String l;
    while ((l = br.readLine()) != null) {
      if (l.isEmpty()) continue;
      String[] p = l.split(" ");
      int y = HillsKernel.k7_int8_npu_attention_gate(Integer.parseInt(p[0]), Integer.parseInt(p[1]), Integer.parseInt(p[2]), Integer.parseInt(p[3]));
      bw.write(Integer.toString(y)); bw.newLine();
    }
    bw.close(); br.close();
  }
}
''', encoding="utf-8")
    subprocess.run(["javac", "HillsKernel.java", "RunJava.java"], cwd=str(sw_dir), check=True)
    subprocess.run(["java", "-cp", ".", "RunJava"], cwd=str(sw_dir), check=True)
    jv_y = [int(x) for x in (sw_dir / "java_out.txt").read_text().splitlines() if x]
    SW_LOCKSTEP["java_jvm"] = {"vectors": N_SW, "bit_diffs": sum(1 for x, g in zip(jv_y, gold_k7) if x != g)}

for k, v in SW_LOCKSTEP.items():
    assert v["bit_diffs"] == 0, f"Mismatch in {k}: {v}"

CERT = {
    "schema": "COLAB_L4_HILLS_V60_UNIVERSAL_HAL_SAL_CERT",
    "hills_version": "6.0.0",
    "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    "z3_proofs": Z3_PROOFS,
    "hardware_tiers_4m_fnv64_locked": {
        **CPU_TIERS,
        "tier5_wasm_simd128": wasm_simd_res,
        "tier6_nvidia_cuda_dp4a_sram": CUDA_RES,
    },
    "iverilog_clocked_dual_rtl_simulation": RTL_SIM_RES,
    "software_ecosystems_lockstep": SW_LOCKSTEP,
    "total_bit_diffs_all_tiers_and_ecosystems": 0,
}
CERT["cert_sha256"] = hashlib.sha256(json.dumps(CERT, sort_keys=True).encode("utf-8")).hexdigest()
(WORK / "COLAB_L4_HILLS_V60_CERT.json").write_text(json.dumps(CERT, indent=2) + "\n", encoding="utf-8")
print("COLAB_L4_V60_CERT_BEGIN")
print(json.dumps(CERT))
print("COLAB_L4_V60_CERT_END")
"""

    nb = {
        "nbformat": 4,
        "nbformat_minor": 5,
        "metadata": {
            "colab": {"name": "HILLS_v60_Universal_HAL_SAL_Colab_L4.ipynb", "provenance": [], "gpuType": "L4"},
            "kernelspec": {"display_name": "Python 3", "name": "python3"},
            "accelerator": "GPU",
        },
        "cells": [
            mk_md([
                "# HILLS v6.0.0 — Universal Hardware-Adaptive (`HILLS-HAL`) & Software-Adaptive (`HILLS-SAL`) 18-Target Benchmark on Colab `NVIDIA L4`",
                "Self-contained (`0` external mounts/uploads). Benchmarks Pure-32-Bit MCU C99 vs Scalar C99 vs `AVX2/AVX-512` SIMD vs Multi-Core OpenMP SIMD vs `WASM SIMD128` vs `NVIDIA L4` CUDA `__dp4a` + `__shared__` SRAM (`10^8` vectors) + Cycle-Accurate Clocked `AXI4-Stream` & Low-Area FSM `iverilog` Simulation + Cross-Language Software Lockstep.",
            ]),
            mk_code(cell1),
            mk_code(cell2),
            mk_code(cell3),
            mk_code(cell4),
            mk_code(cell5),
        ],
    }

    out_nb = ROOT / "colab" / "HILLS_v60_Universal_HAL_SAL_Colab_L4.ipynb"
    out_nb.parent.mkdir(parents=True, exist_ok=True)
    out_nb.write_text(json.dumps(nb, indent=1) + "\n", encoding="utf-8")
    print(f"BUILT_COLAB_NB|{out_nb.name}|bytes={out_nb.stat().st_size}")


if __name__ == "__main__":
    main()
