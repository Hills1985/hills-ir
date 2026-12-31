#!/usr/bin/env python3
"""
HILLS v9.3 (Task 3) — nextpnr-ecp5 Smaller-Device PnR (LFE5U-25F / LFE5U-45F) + Exact LUT4/CCU2C Audit.

Runs synth_ecp5 + nextpnr-ecp5 (--freq 25) across:
  - LFE5U-25F (CABGA381, 28 DSPs, 205 I/Os): K1, K2, K5, K6 (reg comb) + K3_stagecut (18/28 DSPs)
    [K4_stagecut needs 262 I/Os > 205 CABGA381 I/O limit -> tested on LFE5U-45F CABGA756]
  - LFE5U-45F (CABGA756, 72 DSPs, 365 I/Os): K1, K2, K5, K6 (reg comb) + K3_stagecut + K4_stagecut
Also extracts exact Total LUT4s vs CCU2C vs TRELLIS_COMB from every log (including existing 85F logs).

Outputs:
  proofs/nextpnr_small/*.log
  proofs/hills_v93_nextpnr_small_receipt.json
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
LOG_DIR = ROOT / "proofs" / "nextpnr_small"
RECEIPT_PATH = ROOT / "proofs" / "hills_v93_nextpnr_small_receipt.json"
TIMEOUT_SEC = 180

COMB_TARGETS = [
    ("K1_comb_reg", "K1_hills_grade_1000_v2005.v", "hills_grade_1000"),
    ("K2_comb_reg", "K2_iot_kalman_anomaly_2out_v2005.v", "iot_kalman_anomaly_2out_o0"),
    ("K5_comb_reg", "K5_ev_bms_traction_cbf_3out_v2005.v", "ev_bms_traction_cbf_3out_o0"),
    ("K6_comb_reg", "K6_aero_pdg_glideslope_v2005.v", "aero_pdg_glideslope"),
]
STAGECUT_TARGETS = [
    ("K3_stagecut_seq", "K3_aiot_auto_cbf_shield_stagecut.v", "aiot_auto_cbf_shield_stagecut_pe"),
    ("K4_stagecut_seq", "K4_robot_foc_cbf_3out_stagecut.v", "robot_foc_cbf_3out_stagecut_pe"),
]


def build_reg_wrapper(v_text, mod_name):
    m = re.search(rf"module\s+{re.escape(mod_name)}\b[^(]*\((.*?)\);", v_text, re.S)
    hdr = m.group(1)
    inputs = re.findall(r"input\s+wire\s+(?:signed\s+)?\[31:0\]\s+(\w+)", hdr)
    outputs = re.findall(r"output\s+wire\s+(?:signed\s+)?\[31:0\]\s+(\w+)", hdr)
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
    return top_name, f"""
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


def parse_metrics(log_text):
    fmax_m = re.findall(r"Max frequency for clock[^:]*:\s*([0-9.]+)\s*MHz", log_text)
    lut4_m = re.findall(r"Total LUT4s:\s*(\d+)", log_text)
    ccu2c_m = re.findall(r"CCU2C:\s*(\d+)", log_text)
    def grab(cell):
        m = re.search(rf"{re.escape(cell)}:\s*(\d+)/\s*(\d+)", log_text)
        return {"used": int(m.group(1)), "avail": int(m.group(2))} if m else None
    return {
        "fmax_mhz": float(fmax_m[-1]) if fmax_m else None,
        "lut4_exact": int(lut4_m[-1]) if lut4_m else None,
        "ccu2c_exact": int(ccu2c_m[-1]) if ccu2c_m else None,
        "trellis_comb": grab("TRELLIS_COMB"),
        "trellis_ff": grab("TRELLIS_FF"),
        "mult18x18d": grab("MULT18X18D"),
        "trellis_io": grab("TRELLIS_IO"),
    }


def run_pnr(tag, v_code, top_name, dev_flag, pkg, dev_label):
    with tempfile.TemporaryDirectory(prefix=f"pnr_{tag}_") as td:
        td_p = Path(td)
        vf = td_p / f"{tag}.v"
        jf = td_p / f"{tag}.json"
        cf = td_p / f"{tag}.config"
        vf.write_text(v_code, encoding="utf-8")
        t0 = time.perf_counter()
        yp = subprocess.run(["yosys", "-p", f"read_verilog {vf}; synth_ecp5 -top {top_name} -json {jf}"], capture_output=True, text=True, timeout=TIMEOUT_SEC)
        if yp.returncode != 0 or not jf.exists():
            return {"tag": tag, "device": dev_label, "status": "YOSYS_FAIL", "elapsed_sec": round(time.perf_counter() - t0, 3)}
        pp = subprocess.run(["nextpnr-ecp5", dev_flag, "--package", pkg, "--json", str(jf), "--textcfg", str(cf), "--freq", "25", "--seed", "1"], capture_output=True, text=True, timeout=TIMEOUT_SEC)
        elapsed = round(time.perf_counter() - t0, 3)
        full_log = (yp.stdout or "") + "\n" + (pp.stdout or "") + "\n" + (pp.stderr or "")
        log_name = f"{tag}_{dev_flag.lstrip('-')}.log"
        (LOG_DIR / log_name).write_text(full_log, encoding="utf-8")
        m = parse_metrics(full_log)
        st = "PASS" if pp.returncode == 0 else "PNR_FAIL"
        print(f"PNR_SMALL {dev_label} {tag}: {st} Fmax={m['fmax_mhz']} LUT4={m['lut4_exact']} COMB={m['trellis_comb']} DSP={m['mult18x18d']}")
        return {
            "tag": tag, "device": dev_label, "top": top_name, "target_freq_mhz": 25.0,
            "status": st, "returncode": pp.returncode, "elapsed_sec": elapsed,
            "metrics": m, "log_file": f"proofs/nextpnr_small/{log_name}",
        }


def main():
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    # Audit existing 85F logs for exact LUT4 vs TRELLIS_COMB
    audit_85f = {}
    for p in sorted((ROOT / "proofs" / "nextpnr").glob("*.log")):
        audit_85f[p.stem] = parse_metrics(p.read_text(encoding="utf-8", errors="replace"))

    results = []
    # LFE5U-25F (CABGA381): K1, K2, K5, K6 + K3_stagecut
    for tag, fname, mod in COMB_TARGETS:
        top, code = build_reg_wrapper((RTL_DIR / fname).read_text(encoding="utf-8"), mod)
        results.append(run_pnr(tag, code, top, "--25k", "CABGA381", "LFE5U-25F (CABGA381)"))
        results.append(run_pnr(tag, code, top, "--45k", "CABGA756", "LFE5U-45F (CABGA756)"))

    for tag, fname, top in STAGECUT_TARGETS:
        code = (RTL_DIR / fname).read_text(encoding="utf-8")
        if tag == "K3_stagecut_seq":
            results.append(run_pnr(tag, code, top, "--25k", "CABGA381", "LFE5U-25F (CABGA381)"))
        results.append(run_pnr(tag, code, top, "--45k", "CABGA756", "LFE5U-45F (CABGA756)"))

    receipt = {
        "schema": "hills_v93_nextpnr_small_v1",
        "timestamp_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "target_freq_mhz": 25.0,
        "io_timing_assumption": "Unconstrained synthetic I/O pins (--freq 25 internal register-to-register clock constraint; 1-stage I/O register wrappers on K1/K2/K5/K6).",
        "existing_85f_lut4_audit": audit_85f,
        "results": results,
    }
    RECEIPT_PATH.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    print("V93_NEXTPNR_SMALL_DONE")


if __name__ == "__main__":
    main()
