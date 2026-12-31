#!/usr/bin/env python3
"""
HILLS v9.2 (T3) — Dual-Mode CBMC + Bitwuzla C99 Emitter Translation Validation (K1--K6).

For every kernel K1--K6, verifies BOTH:
  (a) Emitted 64-bit C99 mode
  (b) Emitted Pure-32-bit MCU mode (-DHILLS_PURE_32BIT_MCU)
against an independent plain 64-bit mathematical reference specification over
ALL int32_t inputs using CBMC (--smt2 --outfile) + Bitwuzla (QF_AUFBV).

The reference spec uses:
  - Exact division-free Euclidean floor-shift for Q16.16 RNE (Z3-proved identical
    to (p/65536, p%65536) across all 2^64 int64 values).
  - Exact mathematical uniqueness spec for qsqrt16: r^2 <= (x<<16) < (r+1)^2
    (zero loop unwinding, independent of HILLS's restoring sqrt algorithm).

Outputs:
  proofs/cbmc/<kernel>_<mode>.log
  proofs/hills_v92_cbmc_receipt.json
"""
import argparse
import datetime
import json
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LOG_DIR = ROOT / "proofs" / "cbmc"
RECEIPT_PATH = ROOT / "proofs" / "hills_v92_cbmc_receipt.json"
TIMEOUT_SEC = 600

KERNELS = [
    ("K1", "artifacts_v64/hills/K1_hills_grade_1000.hills", "ref_k1", 4),
    ("K2", "artifacts_v64/hills/K2_iot_kalman_anomaly_2out.hills", "ref_k2", 4),
    ("K3", "artifacts_v64/hills/K3_aiot_auto_cbf_shield.hills", "ref_k3", 5),
    ("K4", "artifacts_v64/hills/K4_robot_foc_cbf_3out.hills", "ref_k4", 5),
    ("K5", "artifacts_v64/hills/K5_ev_bms_traction_cbf_3out.hills", "ref_k5", 5),
    ("K6", "artifacts_v64/hills/K6_aero_pdg_glideslope.hills", "ref_k6", 4),
]

REF_SPEC_C = r"""
#include <stdint.h>
#include <assert.h>

unsigned int nondet_uint(void);

static int32_t ref_sat32(int64_t v) {
  if (v > 2147483647LL) return 2147483647;
  if (v < (-2147483647LL - 1LL)) return (-2147483647 - 1);
  return (int32_t)v;
}
static int32_t ref_sadd32(int32_t a, int32_t b) { return ref_sat32((int64_t)a + (int64_t)b); }
static int32_t ref_ssub32(int32_t a, int32_t b) { return ref_sat32((int64_t)a - (int64_t)b); }
static int32_t ref_abs32(int32_t x) { return x == (-2147483647 - 1) ? 2147483647 : (x < 0 ? -x : x); }
static int32_t ref_clamp(int32_t x, int32_t lo, int32_t hi) { return x < lo ? lo : (x > hi ? hi : x); }
static int32_t ref_qmul16_rne(int32_t a, int32_t b) {
  int64_t p = (int64_t)a * (int64_t)b;
  uint64_t up = (uint64_t)p;
  uint64_t r = up & 0xFFFFULL;
  int64_t q0 = (p >= 0) ? (int64_t)(up >> 16) : (int64_t)(~((~up) >> 16));
  int64_t inc = (r > 32768ULL || (r == 32768ULL && (q0 & 1LL))) ? 1LL : 0LL;
  return ref_sat32(q0 + inc);
}
static int32_t ref_qdiv16(int32_t a, int32_t b) {
  if (b == 0) return a > 0 ? 2147483647 : (a < 0 ? (-2147483647 - 1) : 0);
  int64_t q = ((int64_t)a * 65536LL) / (int64_t)b;
  return ref_sat32(q);
}
static int32_t ref_qsqrt16(int32_t x) {
  if (x <= 0) return 0;
  uint64_t n = ((uint64_t)(uint32_t)x) << 16;
  uint64_t r = (uint64_t)(nondet_uint() & 0xFFFFFFu);
  __CPROVER_assume(r * r <= n && (r + 1ULL) * (r + 1ULL) > n);
  return (int32_t)r;
}
static int32_t ref_sdot4(int32_t a, int32_t b) {
  uint32_t ua = (uint32_t)a, ub = (uint32_t)b;
  int32_t d = 0;
  d += (int32_t)(int8_t)(ua & 0xFFu) * (int32_t)(int8_t)(ub & 0xFFu);
  d += (int32_t)(int8_t)((ua >> 8) & 0xFFu) * (int32_t)(int8_t)((ub >> 8) & 0xFFu);
  d += (int32_t)(int8_t)((ua >> 16) & 0xFFu) * (int32_t)(int8_t)((ub >> 16) & 0xFFu);
  d += (int32_t)(int8_t)((ua >> 24) & 0xFFu) * (int32_t)(int8_t)((ub >> 24) & 0xFFu);
  return d;
}
static int32_t ref_k1(int32_t hard_fails, int32_t deduct_i8x4, int32_t weights_i8x4, int32_t scale_q16) {
  int32_t weighted_raw = ref_sdot4(deduct_i8x4, weights_i8x4);
  int32_t pos_pen = ref_clamp(weighted_raw, 0, 32767);
  int32_t scaled_q16 = ref_qmul16_rne((int32_t)((uint32_t)pos_pen << 16), ref_clamp(scale_q16, 0, 262144));
  int32_t total_deduct = ref_clamp(scaled_q16 >> 16, 0, 1000);
  int32_t base_score = 1000 - total_deduct;
  return hard_fails > 0 ? 0 : base_score;
}
static int32_t ref_k2(int32_t raw_sample_q16, int32_t prev_est_q16, int32_t gain_q16, int32_t thresh_q16) {
  (void)thresh_q16;
  int32_t k = ref_clamp(gain_q16, 1024, 65536);
  int32_t innov = ref_ssub32(raw_sample_q16, prev_est_q16);
  return ref_sadd32(prev_est_q16, ref_qmul16_rne(k, innov));
}
static int32_t ref_k3(int32_t feat_i8x4, int32_t w_i8x4, int32_t speed_q16, int32_t dist_q16, int32_t iq_q16) {
  int32_t cmd = ref_clamp((int32_t)((uint32_t)ref_sdot4(feat_i8x4, w_i8x4) << 6), -327680, 327680);
  int32_t v = ref_clamp(speed_q16, 0, 2621440);
  int32_t d_stop = ref_sadd32(ref_qmul16_rne(v, v) >> 1, v >> 1);
  int32_t iq = ref_clamp(iq_q16, -327680, 327680);
  int32_t mag_sq = ref_sadd32(ref_qmul16_rne(cmd, cmd), ref_qmul16_rne(iq, iq));
  int32_t mag = ref_qsqrt16(mag_sq);
  int32_t safe = (mag > 327680) ? ref_qdiv16(ref_qmul16_rne(cmd, 327680), ref_clamp(mag, 65536, 2147483647)) : cmd;
  return dist_q16 <= d_stop ? -327680 : safe;
}
static int32_t ref_k4(int32_t feat_d, int32_t feat_q, int32_t w_i8x4, int32_t speed_q16, int32_t dist_q16) {
  int32_t ud = ref_clamp((int32_t)((uint32_t)ref_sdot4(feat_d, w_i8x4) << 6), -327680, 327680);
  int32_t uq = ref_clamp((int32_t)((uint32_t)ref_sdot4(feat_q, w_i8x4) << 6), -327680, 327680);
  int32_t v = ref_clamp(speed_q16, 0, 2621440);
  int32_t d_stop = ref_sadd32(ref_qmul16_rne(v, v) >> 1, v >> 1);
  int32_t mag_sq = ref_sadd32(ref_qmul16_rne(ud, ud), ref_qmul16_rne(uq, uq));
  int32_t mag = ref_qsqrt16(mag_sq);
  int32_t scale = (mag > 327680) ? ref_qdiv16(327680, ref_clamp(mag, 65536, 2147483647)) : 65536;
  int32_t ud_proj = ref_qmul16_rne(ud, scale);
  return dist_q16 <= d_stop ? 0 : ud_proj;
}
static int32_t ref_k5(int32_t adas_i8x4, int32_t w_i8x4, int32_t speed_q16, int32_t dist_q16, int32_t bms_regen_cap_q16) {
  int32_t req = ref_clamp((int32_t)((uint32_t)ref_sdot4(adas_i8x4, w_i8x4) << 6), -327680, 327680);
  int32_t regen_lim = ref_clamp(bms_regen_cap_q16, 0, 327680);
  int32_t v = ref_clamp(speed_q16, 0, 3276800);
  int32_t d_stop = ref_sadd32(ref_qmul16_rne(v, v) >> 1, v >> 1);
  int32_t desired = (dist_q16 <= d_stop) ? -327680 : req;
  return ref_clamp(desired, -regen_lim, 327680);
}
static int32_t ref_k6(int32_t alt_q16, int32_t vz_q16, int32_t horiz_q16, int32_t thrust_cmd_q16) {
  int32_t h_abs = ref_clamp(ref_abs32(horiz_q16), 0, 6553600);
  int32_t alt_floor = ref_qmul16_rne(h_abs, 39322);
  int32_t v_down = ref_clamp((int32_t)(0u - (uint32_t)vz_q16), 0, 1966080);
  int32_t brake = ref_sadd32(65536, ref_qmul16_rne(v_down, v_down) >> 2);
  int32_t base = ref_clamp(thrust_cmd_q16, 32768, 327680);
  int32_t guided = (brake > base) ? ref_clamp(brake, 32768, 327680) : base;
  int32_t cone = ref_clamp(alt_q16, 0, 13107200) < alt_floor;
  return cone ? 327680 : guided;
}
"""


def dump_hills_c99(hills_rel_path):
    js = f"""
import fs from 'node:fs';
import {{ compileNarrowWaistV62 }} from './src/hills_narrow_waist.mjs';
const src = fs.readFileSync({json.dumps(hills_rel_path)}, 'utf8');
const compiled = compileNarrowWaistV62(src, 'hills');
const lane = compiled.projected_lanes ? compiled.projected_lanes[0] : compiled;
console.log(JSON.stringify({{ name: lane.ir.name, c99: lane.targets.c99 }}));
"""
    p = subprocess.run(["node", "--input-type=module", "-e", js], cwd=ROOT, capture_output=True, text=True, check=True)
    return json.loads(p.stdout)


def make_harness(hills_c99, hills_fn, ref_fn, arity):
    decls = "\n  ".join(f"int32_t a{i} = nondet_int();" for i in range(arity))
    args = ", ".join(f"a{i}" for i in range(arity))
    return f"""
{hills_c99}
{REF_SPEC_C}
int nondet_int(void);
int main(void) {{
  {decls}
  int32_t y_hills = {hills_fn}({args});
  int32_t y_ref   = {ref_fn}({args});
  assert(y_hills == y_ref);
  return 0;
}}
"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--kernel", default=None, help="Run only one kernel ID (e.g. K1)")
    ap.add_argument("--out-receipt", default=str(RECEIPT_PATH), help="Output receipt JSON path")
    args = ap.parse_args()
    out_receipt = Path(args.out_receipt)
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    cbmc_bin = shutil.which("cbmc")
    bw_bin = shutil.which("bitwuzla")
    if not cbmc_bin or not bw_bin:
        receipt = {
            "schema": "hills_v92_cbmc_v2",
            "timestamp_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "status": "BLOCKED",
            "error": f"Missing binary: cbmc={cbmc_bin} bitwuzla={bw_bin}",
            "results": [],
        }
        out_receipt.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
        print("T3_CBMC_BLOCKED")
        return

    cbmc_ver = subprocess.run([cbmc_bin, "--version"], capture_output=True, text=True, timeout=15).stdout.strip()
    bw_ver = subprocess.run([bw_bin, "--version"], capture_output=True, text=True, timeout=15).stdout.strip()
    results = []
    pass_c99 = 0
    pass_mcu32 = 0

    selected = [k for k in KERNELS if (args.kernel is None or k[0] == args.kernel)]
    for kid, rel_path, ref_fn, arity in selected:
        dumped = dump_hills_c99(rel_path)
        hills_fn = dumped["name"]
        hills_c99 = dumped["c99"]
        harness_src = make_harness(hills_c99, hills_fn, ref_fn, arity)

        for mode_name, extra_defs in [("c99_64bit", []), ("mcu32_pure32", ["-DHILLS_PURE_32BIT_MCU"])]:
            with tempfile.TemporaryDirectory(prefix=f"hills_cbmc_{kid}_") as td:
                td_p = Path(td)
                c_file = td_p / f"{kid}_{mode_name}.c"
                smt_file = td_p / f"{kid}_{mode_name}.smt2"
                c_file.write_text(harness_src, encoding="utf-8")

                cbmc_cmd = [
                    cbmc_bin,
                    *extra_defs,
                    "--unwind", "50",
                    "--unwinding-assertions",
                    "--bounds-check",
                    "--div-by-zero-check",
                    "--smt2",
                    "--outfile", str(smt_file),
                    str(c_file),
                ]
                t0 = time.perf_counter()
                cp = subprocess.run(cbmc_cmd, capture_output=True, text=True, timeout=60)
                cbmc_log = (cp.stdout or "") + "\n" + (cp.stderr or "")

                status = "ERROR"
                rc = cp.returncode
                bw_log = ""
                if cp.returncode == 0 and smt_file.exists():
                    # Strip unsupported get-value/get-model if present? Bitwuzla handles standard SMT2.
                    bw_cmd = [bw_bin, str(smt_file)]
                    try:
                        bp = subprocess.run(bw_cmd, capture_output=True, text=True, timeout=TIMEOUT_SEC)
                        elapsed = round(time.perf_counter() - t0, 3)
                        rc = bp.returncode
                        bw_log = (bp.stdout or "") + "\n" + (bp.stderr or "")
                        first_tok = (bp.stdout or "").strip().splitlines()[0].strip() if (bp.stdout or "").strip() else ""
                        if bp.returncode == 0 and first_tok == "unsat":
                            status = "PASS"
                            if mode_name == "c99_64bit":
                                pass_c99 += 1
                            else:
                                pass_mcu32 += 1
                        elif first_tok == "sat":
                            status = "FAIL"
                        else:
                            status = "ERROR"
                    except subprocess.TimeoutExpired as e:
                        elapsed = round(time.perf_counter() - t0, 3)
                        status = "TIMEOUT"
                        rc = -1
                        out_s = e.stdout.decode("utf-8", errors="replace") if isinstance(e.stdout, bytes) else (e.stdout or "")
                        err_s = e.stderr.decode("utf-8", errors="replace") if isinstance(e.stderr, bytes) else (e.stderr or "")
                        bw_log = out_s + "\n" + err_s + f"\n[TIMEOUT after {TIMEOUT_SEC}s]\n"
                else:
                    elapsed = round(time.perf_counter() - t0, 3)

                full_log = "=== CBMC --smt2 ===\n" + cbmc_log + "\n=== BITWUZLA ===\n" + bw_log
                log_file = LOG_DIR / f"{kid}_{mode_name}.log"
                log_file.write_text(full_log, encoding="utf-8")
                tail = [ln.strip() for ln in full_log.splitlines() if any(k in ln for k in ("unsat", "sat", "VCC", "Runtime", "TIMEOUT", "error", "ERROR"))]
                results.append({
                    "id": kid,
                    "kernel_fn": hills_fn,
                    "mode": mode_name,
                    "command": f"cbmc {' '.join(extra_defs)} --unwind 50 --unwinding-assertions --bounds-check --div-by-zero-check --smt2 --outfile {kid}_{mode_name}.smt2 {kid}_{mode_name}.c && bitwuzla {kid}_{mode_name}.smt2".replace("  ", " "),
                    "unwind_bound": 50,
                    "timeout_sec": TIMEOUT_SEC,
                    "elapsed_sec": elapsed,
                    "returncode": rc,
                    "status": status,
                    "log_file": str(log_file.relative_to(ROOT)).replace("\\", "/"),
                    "summary_tail": tail[-6:],
                })
                print(f"T3_CBMC_BW {kid} {mode_name}: {status} in {elapsed}s (rc={rc})")

    receipt = {
        "schema": "hills_v92_cbmc_v2",
        "timestamp_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "cbmc_version": cbmc_ver,
        "smt_solver": f"bitwuzla {bw_ver}",
        "timeout_sec_per_check": TIMEOUT_SEC,
        "pass_c99_64bit": pass_c99,
        "pass_mcu32_pure32": pass_mcu32,
        "total_kernels": len(KERNELS),
        "scope_note": "CBMC --smt2 + Bitwuzla verifies emitted C99/MCU32 functions against an independent 64-bit mathematical reference over all int32_t inputs under --unwind 50 --unwinding-assertions --bounds-check --div-by-zero-check. Does not cover Rust/WASM/RTL emitters.",
        "results": results,
    }
    out_receipt.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    print(f"T3_CBMC_BW_DONE|c99_64bit={pass_c99}/{len(selected)}|mcu32_pure32={pass_mcu32}/{len(selected)}")


if __name__ == "__main__":
    main()
