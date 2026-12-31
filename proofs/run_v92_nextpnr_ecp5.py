#!/usr/bin/env python3
"""
HILLS v9.2 (T4) — Lattice ECP5 (LFE5U-85F) Place-and-Route + Fmax via Yosys + nextpnr-ecp5.

Runs real synthesis (synth_ecp5) + place-and-route (nextpnr-ecp5 --85k --package CABGA381) for:
  1. K1, K2, K5, K6: combinational Verilog-2005 wrapped in a 1-stage input/output flip-flop
     register wrapper so nextpnr-ecp5 measures real registered post-route Fmax (MHz).
     (Combinational K3/K4 require 6,372/6,415 MULT18X18D > 156 ECP5 limit -> excluded.)
  2. K3, K4 (sequential stagecut): artifacts_v64/rtl/K3_*_stagecut.v and K4_*_stagecut.v,
     which use 24-cycle restoring qsqrt16 and 48-cycle radix-2 qdiv16 to fit inside ECP5 DSPs.

Outputs:
  proofs/nextpnr/<tag>.log
  proofs/hills_v92_nextpnr_receipt.json
"""
import datetime
import json
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RTL_DIR = ROOT / "artifacts_v64" / "rtl"
LOG_DIR = ROOT / "proofs" / "nextpnr"
RECEIPT_PATH = ROOT / "proofs" / "hills_v92_nextpnr_receipt.json"
TIMEOUT_SEC = 180

COMB_TARGETS = [
    ("K1_comb_reg", "K1_hills_grade_1000_v2005.v", "hills_grade_1000", ["hard_fails", "deduct_i8x4", "weights_i8x4", "scale_q16"]),
    ("K2_comb_reg", "K2_iot_kalman_anomaly_2out_v2005.v", "iot_kalman_anomaly_2out_o0", ["raw_sample_q16", "prev_est_q16", "gain_q16", "thresh_q16"]),
    ("K5_comb_reg", "K5_ev_bms_traction_cbf_3out_v2005.v", "ev_bms_traction_cbf_3out_o0", ["adas_i8x4", "w_i8x4", "speed_q16", "dist_q16", "bms_regen_cap_q16"]),
    ("K6_comb_reg", "K6_aero_pdg_glideslope_v2005.v", "aero_pdg_glideslope", ["alt_q16", "vz_q16", "horiz_q16", "thrust_cmd_q16"]),
]

STAGECUT_TARGETS = [
    ("K3_stagecut_seq", "K3_aiot_auto_cbf_shield_stagecut.v"),
    ("K4_stagecut_seq", "K4_robot_foc_cbf_3out_stagecut.v"),
]


def pick_bin(*names):
    for n in names:
        if shutil.which(n):
            return n
    return None


def cmd_version(cmd):
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
        out = (p.stdout or p.stderr or "").strip().splitlines()
        return out[0] if out else "unknown"
    except Exception as e:
        return f"unavailable ({e})"


def build_reg_wrapper(v_text, mod_name):
    # Parse actual input/output 32-bit ports from module header
    m = re.search(rf"module\s+{re.escape(mod_name)}\b[^(]*\((.*?)\);", v_text, re.S)
    if not m:
        raise ValueError(f"Could not find module {mod_name} header")
    hdr = m.group(1)
    inputs = re.findall(r"input\s+wire\s+(?:signed\s+)?\[31:0\]\s+(\w+)", hdr)
    outputs = re.findall(r"output\s+wire\s+(?:signed\s+)?\[31:0\]\s+(\w+)", hdr)
    if not inputs or not outputs:
        raise ValueError(f"Failed to parse ports for {mod_name}: in={inputs} out={outputs}")

    port_decls = ["  input wire clk", "  input wire rst_n"]
    port_decls += [f"  input wire signed [31:0] {p}" for p in inputs]
    port_decls += [f"  output reg signed [31:0] {o}" for o in outputs]
    reg_decls = "\n".join(f"  reg signed [31:0] r_{p};" for p in inputs)
    wire_decls = "\n".join(f"  wire signed [31:0] w_{o};" for o in outputs)
    conns = ", ".join([f".{p}(r_{p})" for p in inputs] + [f".{o}(w_{o})" for o in outputs])
    rst_stmts = "\n      ".join([f"r_{p} <= 32'sd0;" for p in inputs] + [f"{o} <= 32'sd0;" for o in outputs])
    clk_stmts = "\n      ".join([f"r_{p} <= {p};" for p in inputs] + [f"{o} <= w_{o};" for o in outputs])
    top_name = f"{mod_name}_reg_top"
    ports_block = ",\n".join(port_decls)
    wrapper = f"""
{v_text}

module {top_name} (
{ports_block}
);
{reg_decls}
{wire_decls}
  {mod_name} u_dut ({conns});
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      {rst_stmts}
    end else begin
      {clk_stmts}
    end
  end
endmodule
"""
    return top_name, wrapper


def parse_pnr_metrics(log_text):
    fmax_m = re.findall(r"Max frequency for clock[^:]*:\s*([0-9.]+)\s*MHz", log_text)
    fmax = float(fmax_m[-1]) if fmax_m else None
    def grab_util(cell):
        m = re.search(rf"{re.escape(cell)}:\s*(\d+)/\s*(\d+)", log_text)
        return {"used": int(m.group(1)), "avail": int(m.group(2))} if m else None
    return {
        "fmax_mhz": fmax,
        "trellis_comb": grab_util("TRELLIS_COMB"),
        "trellis_ff": grab_util("TRELLIS_FF"),
        "mult18x18d": grab_util("MULT18X18D"),
        "trellis_io": grab_util("TRELLIS_IO"),
    }


def run_one(yosys_bin, pnr_bin, tag, v_code, top_name, source_file):
    with tempfile.TemporaryDirectory(prefix=f"hills_pnr_{tag}_") as td:
        td_p = Path(td)
        v_path = td_p / f"{tag}.v"
        json_path = td_p / f"{tag}.json"
        cfg_path = td_p / f"{tag}.config"
        v_path.write_text(v_code, encoding="utf-8")

        t0 = time.perf_counter()
        y_cmd = [yosys_bin, "-p", f"read_verilog {v_path}; synth_ecp5 -top {top_name} -json {json_path}"]
        try:
            yp = subprocess.run(y_cmd, capture_output=True, text=True, timeout=TIMEOUT_SEC)
        except subprocess.TimeoutExpired:
            return {"tag": tag, "source_file": source_file, "top": top_name, "status": "YOSYS_TIMEOUT", "elapsed_sec": round(time.perf_counter() - t0, 3)}

        y_log = (yp.stdout or "") + "\n" + (yp.stderr or "")
        if yp.returncode != 0 or not json_path.exists():
            (LOG_DIR / f"{tag}.log").write_text(y_log, encoding="utf-8")
            return {"tag": tag, "source_file": source_file, "top": top_name, "status": "YOSYS_FAIL", "elapsed_sec": round(time.perf_counter() - t0, 3), "log_file": f"proofs/nextpnr/{tag}.log"}

        # Use --out-of-context if I/O count exceeds CABGA381 pins, or normal CABGA381 first
        p_cmd = [pnr_bin, "--85k", "--package", "CABGA756", "--json", str(json_path), "--textcfg", str(cfg_path), "--freq", "50", "--seed", "1"]
        try:
            pp = subprocess.run(p_cmd, capture_output=True, text=True, timeout=TIMEOUT_SEC)
        except subprocess.TimeoutExpired:
            elapsed = round(time.perf_counter() - t0, 3)
            (LOG_DIR / f"{tag}.log").write_text(y_log + "\n[NEXTPNR TIMEOUT]\n", encoding="utf-8")
            return {"tag": tag, "source_file": source_file, "top": top_name, "status": "PNR_TIMEOUT", "elapsed_sec": elapsed, "log_file": f"proofs/nextpnr/{tag}.log"}

        p_log = (pp.stdout or "") + "\n" + (pp.stderr or "")
        full_log = "=== YOSYS ===\n" + y_log + "\n=== NEXTPNR-ECP5 ===\n" + p_log
        (LOG_DIR / f"{tag}.log").write_text(full_log, encoding="utf-8")
        elapsed = round(time.perf_counter() - t0, 3)
        metrics = parse_pnr_metrics(p_log)
        status = "PASS" if pp.returncode == 0 else "PNR_FAIL"
        print(f"T4_PNR {tag} ({top_name}): {status} Fmax={metrics['fmax_mhz']} MHz COMB={metrics['trellis_comb']} FF={metrics['trellis_ff']} DSP={metrics['mult18x18d']} ({elapsed}s)")
        return {
            "tag": tag,
            "source_file": source_file,
            "top": top_name,
            "device": "LFE5U-85F (CABGA756)",
            "status": status,
            "returncode": pp.returncode,
            "elapsed_sec": elapsed,
            "metrics": metrics,
            "log_file": f"proofs/nextpnr/{tag}.log",
        }


def main():
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    yosys_bin = pick_bin("yowasp-yosys", "yosys")
    pnr_bin = pick_bin("yowasp-nextpnr-ecp5", "nextpnr-ecp5")
    if not yosys_bin or not pnr_bin:
        receipt = {
            "schema": "hills_v92_nextpnr_v1",
            "timestamp_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "status": "BLOCKED",
            "error": f"Missing tool: yosys={yosys_bin} nextpnr-ecp5={pnr_bin}",
            "results": [],
        }
        RECEIPT_PATH.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
        print("T4_PNR_BLOCKED")
        return

    yosys_ver = cmd_version([yosys_bin, "-V"])
    pnr_ver = cmd_version([pnr_bin, "--version"])
    results = []

    for tag, fname, mod_name, _ in COMB_TARGETS:
        v_src = (RTL_DIR / fname).read_text(encoding="utf-8")
        top_name, wrapped = build_reg_wrapper(v_src, mod_name)
        results.append(run_one(yosys_bin, pnr_bin, tag, wrapped, top_name, f"artifacts_v64/rtl/{fname}"))

    for tag, fname in STAGECUT_TARGETS:
        v_src = (RTL_DIR / fname).read_text(encoding="utf-8")
        mods = re.findall(r"^\s*module\s+(\w+)", v_src, re.M)
        top_name = mods[-1] if mods else tag
        results.append(run_one(yosys_bin, pnr_bin, tag, v_src, top_name, f"artifacts_v64/rtl/{fname}"))

    pass_count = sum(1 for r in results if r["status"] == "PASS")
    receipt = {
        "schema": "hills_v92_nextpnr_v1",
        "timestamp_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "tools": {
            "yosys_bin": yosys_bin,
            "yosys_version": yosys_ver,
            "nextpnr_bin": pnr_bin,
            "nextpnr_version": pnr_ver,
        },
        "device": "Lattice ECP5 LFE5U-85F (CABGA756)",
        "pass_count": pass_count,
        "total_targets": len(results),
        "note": "K1/K2/K5/K6 are wrapped with 1-stage input/output flip-flops to report registered post-route Fmax. K3/K4 use sequential radix-2 stagecut RTL (combinational K3/K4 exceed ECP5 156-DSP limit and are excluded).",
        "results": results,
    }
    RECEIPT_PATH.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    print(f"T4_PNR_DONE|pass={pass_count}/{len(results)}")


if __name__ == "__main__":
    main()
