#!/usr/bin/env python3
"""
HILLS v9.3 (Task 2) — SymbiYosys `mode prove` (k-induction) + K3/K4 Stage-Cut Miter & Cycle Latency.

1. Attempts `mode prove` (k-induction, depth 15, smtbmc bitwuzla, 60s timeout) on all 6 existing
   miters (K1--K6). Reports PASS / FAIL / INCONCLUSIVE / TIMEOUT honestly.
2. Builds SymbiYosys miters comparing K3/K4 sequential radix-2 stage-cut RTL
   (`artifacts_v64/rtl/K3_*_stagecut.v` and `K4_*_stagecut.v`) against their combinational
   `*_v2005.v` reference modules (depth 105, 180s timeout).
3. Runs Icarus Verilog behavioral simulation (1,000 deterministic xorshift32 vectors) on K3/K4
   stage-cut RTL vs combinational `*_v2005.v` to measure exact cycle latency (min/max cycles),
   initiation interval (II), and verify 0 bit mismatches.

Outputs:
  proofs/sby_prove/*.log
  proofs/sby_stagecut/*.log
  proofs/hills_v93_sby_upgrade_receipt.json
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
FORMAL_DIR = ROOT / "artifacts_v64" / "formal"
RTL_DIR = ROOT / "artifacts_v64" / "rtl"
PROVE_LOG_DIR = ROOT / "proofs" / "sby_prove"
SC_LOG_DIR = ROOT / "proofs" / "sby_stagecut"
RECEIPT_PATH = ROOT / "proofs" / "hills_v93_sby_upgrade_receipt.json"

KERNELS = [
    ("K1", "K1_hills_grade_1000"),
    ("K2", "K2_iot_kalman_anomaly_2out"),
    ("K3", "K3_aiot_auto_cbf_shield"),
    ("K4", "K4_robot_foc_cbf_3out"),
    ("K5", "K5_ev_bms_traction_cbf_3out"),
    ("K6", "K6_aero_pdg_glideslope"),
]


def cmd_ver(cmd):
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
        lines = (p.stdout or p.stderr or "").strip().splitlines()
        return lines[0] if lines else "unknown"
    except Exception as e:
        return f"unavailable ({e})"


def run_sby_prove():
    PROVE_LOG_DIR.mkdir(parents=True, exist_ok=True)
    results = []
    for kid, stem in KERNELS:
        sby_src = FORMAL_DIR / f"{stem}.sby"
        sv_src = FORMAL_DIR / f"{stem}_miter.sv"
        raw_sby = sby_src.read_text(encoding="utf-8")
        m = re.search(r"read\s+-formal\s+(\S+)", raw_sby)
        expected_v = m.group(1) if m else f"{stem}_miter.sv"
        m_top = re.search(r"prep\s+-top\s+(\S+)", raw_sby)
        top_mod = m_top.group(1) if m_top else f"{stem}_equiv_miter"

        prove_sby = f"""[options]
mode prove
depth 15

[engines]
smtbmc bitwuzla

[script]
read -formal {expected_v}
prep -top {top_mod}
async2sync

[files]
{expected_v}
"""
        with tempfile.TemporaryDirectory(prefix=f"hills_prove_{kid}_") as td:
            td_p = Path(td)
            shutil.copyfile(sv_src, td_p / expected_v)
            sby_file = td_p / f"{stem}_prove.sby"
            sby_file.write_text(prove_sby, encoding="utf-8")
            t0 = time.perf_counter()
            status = "ERROR"
            rc = -1
            log_text = ""
            try:
                p = subprocess.run(["sby", "-f", str(sby_file)], cwd=td, capture_output=True, text=True, timeout=60)
                elapsed = round(time.perf_counter() - t0, 3)
                rc = p.returncode
                log_text = (p.stdout or "") + "\n" + (p.stderr or "")
                if rc == 0 and "DONE (PASS" in log_text:
                    status = "PASS"
                elif "DONE (FAIL" in log_text:
                    status = "FAIL"
                elif "DONE (UNKNOWN" in log_text or "Induction failed" in log_text:
                    status = "INCONCLUSIVE"
                else:
                    status = "ERROR"
            except subprocess.TimeoutExpired as e:
                elapsed = round(time.perf_counter() - t0, 3)
                status = "TIMEOUT"
                out_s = e.stdout.decode("utf-8", errors="replace") if isinstance(e.stdout, bytes) else (e.stdout or "")
                err_s = e.stderr.decode("utf-8", errors="replace") if isinstance(e.stderr, bytes) else (e.stderr or "")
                log_text = out_s + "\n" + err_s + "\n[TIMEOUT after 60s]\n"

            log_file = PROVE_LOG_DIR / f"{kid}_{stem}_prove.log"
            log_file.write_text(log_text, encoding="utf-8")
            tail = [ln.strip() for ln in log_text.splitlines() if any(k in ln for k in ("DONE (", "Status:", "Induction", "Assert", "TIMEOUT", "ERROR"))]
            results.append({
                "id": kid, "stem": stem, "mode": "prove", "depth": 15,
                "status": status, "elapsed_sec": elapsed, "returncode": rc,
                "log_file": str(log_file.relative_to(ROOT)).replace("\\", "/"),
                "summary_tail": tail[-6:],
            })
            print(f"SBY_PROVE {kid}: {status} in {elapsed}s (rc={rc})")
    return results


def build_stagecut_miter_and_sim(kid, comb_file, comb_mod, sc_file, sc_mod, ports, out_port_sc, out_port_comb):
    comb_src = (RTL_DIR / comb_file).read_text(encoding="utf-8")
    sc_src = (RTL_DIR / sc_file).read_text(encoding="utf-8")
    sym_decls = "\n  ".join(f"(* anyconst *) wire signed [31:0] sym_{p};" for p in ports)
    comb_conns = ", ".join(f".{p}(sym_{p})" for p in ports) + f", .{out_port_comb}(y_comb)"
    sc_conns = ", ".join(f".{p}(sym_{p})" for p in ports) + f", .{out_port_sc}(y_sc)"

    miter_sv = f"""
{comb_src}
{sc_src}

module {kid}_stagecut_miter (input wire clk);
  reg [7:0] cyc = 8'd0;
  reg rst_n = 1'b0;
  {sym_decls}
  wire signed [31:0] y_comb;
  wire signed [31:0] y_sc;
  wire sc_tready, sc_tvalid;

  {comb_mod} u_comb ( {comb_conns} );
  {sc_mod} u_sc (
    .clk(clk), .rst_n(rst_n),
    .s_axis_tvalid(rst_n && (cyc == 8'd2)), .s_axis_tready(sc_tready),
    {sc_conns},
    .m_axis_tvalid(sc_tvalid), .m_axis_tready(1'b1)
  );

  reg seen_vld = 1'b0;
  always @(posedge clk) begin
    if (cyc < 8'd110) cyc <= cyc + 8'd1;
    if (cyc >= 8'd1) rst_n <= 1'b1;
    if (rst_n && sc_tvalid) begin
      seen_vld <= 1'b1;
      assert(y_sc == y_comb);
    end
    if (cyc == 8'd105) begin
      assert(seen_vld);
      cover(seen_vld);
    end
  end
endmodule
"""
    # 1) Run SymbiYosys BMC depth 106 (180s timeout)
    SC_LOG_DIR.mkdir(parents=True, exist_ok=True)
    sby_text = f"""[tasks]
bmc
cover

[options]
bmc: mode bmc
bmc: depth 106
cover: mode cover
cover: depth 106

[engines]
smtbmc bitwuzla

[script]
read -formal {kid}_sc_miter.sv
prep -top {kid}_stagecut_miter
async2sync

[files]
{kid}_sc_miter.sv
"""
    sby_res = {}
    with tempfile.TemporaryDirectory(prefix=f"hills_scm_{kid}_") as td:
        td_p = Path(td)
        (td_p / f"{kid}_sc_miter.sv").write_text(miter_sv, encoding="utf-8")
        sby_f = td_p / f"{kid}_sc.sby"
        sby_f.write_text(sby_text, encoding="utf-8")
        t0 = time.perf_counter()
        status = "ERROR"
        rc = -1
        log_text = ""
        try:
            p = subprocess.run(["sby", "-f", str(sby_f)], cwd=td, capture_output=True, text=True, timeout=180)
            elapsed = round(time.perf_counter() - t0, 3)
            rc = p.returncode
            log_text = (p.stdout or "") + "\n" + (p.stderr or "")
            if rc == 0 and "DONE (PASS" in log_text:
                status = "PASS"
            elif "DONE (FAIL" in log_text:
                status = "FAIL"
            else:
                status = "ERROR"
        except subprocess.TimeoutExpired as e:
            elapsed = round(time.perf_counter() - t0, 3)
            status = "TIMEOUT"
            out_s = e.stdout.decode("utf-8", errors="replace") if isinstance(e.stdout, bytes) else (e.stdout or "")
            err_s = e.stderr.decode("utf-8", errors="replace") if isinstance(e.stderr, bytes) else (e.stderr or "")
            log_text = out_s + "\n" + err_s + "\n[TIMEOUT after 180s]\n"

        log_file = SC_LOG_DIR / f"{kid}_stagecut_sby.log"
        log_file.write_text(log_text, encoding="utf-8")
        tail = [ln.strip() for ln in log_text.splitlines() if any(k in ln for k in ("DONE (", "Status:", "Assert", "TIMEOUT", "ERROR"))]
        sby_res = {
            "id": kid, "depth": 106, "status": status, "elapsed_sec": elapsed, "returncode": rc,
            "log_file": str(log_file.relative_to(ROOT)).replace("\\", "/"),
            "summary_tail": tail[-6:],
        }
        print(f"SBY_STAGECUT {kid}: {status} in {elapsed}s (rc={rc})")

    # 2) Run Icarus Verilog behavioral simulation (1,000 vectors) to measure exact cycle latency & bit-exactness
    sim_res = {"status": "SKIPPED"}
    if shutil.which("iverilog") and shutil.which("vvp"):
        reg_decls = "\n  ".join(f"reg signed [31:0] r_{p};" for p in ports)
        c_conns = ", ".join(f".{p}(r_{p})" for p in ports) + f", .{out_port_comb}(y_comb)"
        s_conns = ", ".join(f".{p}(r_{p})" for p in ports) + f", .{out_port_sc}(y_sc)"
        rand_assigns = "\n      ".join(f"rng = rng ^ (rng << 13); rng = rng ^ (rng >> 17); rng = rng ^ (rng << 5); r_{p} = rng;" for p in ports)
        tb_v = f"""
`timescale 1ns/1ps
{comb_src}
{sc_src}
module tb_{kid}_sc;
  reg clk = 0;
  always #5 clk = ~clk;
  reg rst_n = 0;
  reg s_vld = 0;
  wire s_rdy, m_vld;
  {reg_decls}
  wire signed [31:0] y_comb, y_sc;
  {comb_mod} u_comb ( {c_conns} );
  {sc_mod} u_sc (
    .clk(clk), .rst_n(rst_n), .s_axis_tvalid(s_vld), .s_axis_tready(s_rdy),
    {s_conns}, .m_axis_tvalid(m_vld), .m_axis_tready(1'b1)
  );
  reg [31:0] rng = 32'h70B34C41;
  integer i, cyc, min_lat, max_lat, mismatches;
  initial begin
    min_lat = 999999; max_lat = 0; mismatches = 0;
    rst_n = 0; s_vld = 0;
    repeat (4) @(posedge clk);
    rst_n = 1;
    @(posedge clk);
    for (i = 0; i < 1000; i = i + 1) begin
      {rand_assigns}
      @(negedge clk);
      s_vld = 1;
      @(posedge clk);
      cyc = 0;
      @(negedge clk);
      s_vld = 0;
      while (!m_vld && cyc < 200) begin
        @(posedge clk);
        cyc = cyc + 1;
      end
      if (cyc < min_lat) min_lat = cyc;
      if (cyc > max_lat) max_lat = cyc;
      if (y_sc !== y_comb) mismatches = mismatches + 1;
      @(posedge clk); // handshake return to state 0
    end
    $display("SIM_SC_RESULT|%s|vectors=1000|mismatches=%0d|min_cycles=%0d|max_cycles=%0d", "{kid}", mismatches, min_lat, max_lat);
    $finish;
  end
endmodule
"""
        with tempfile.TemporaryDirectory(prefix=f"hills_scsim_{kid}_") as td:
            td_p = Path(td)
            tb_f = td_p / f"tb_{kid}.v"
            out_f = td_p / f"tb_{kid}.vvp"
            tb_f.write_text(tb_v, encoding="utf-8")
            cp = subprocess.run(["iverilog", "-g2005", "-o", str(out_f), str(tb_f)], capture_output=True, text=True, timeout=60)
            if cp.returncode == 0:
                vp = subprocess.run(["vvp", str(out_f)], capture_output=True, text=True, timeout=60)
                m = re.search(r"SIM_SC_RESULT\|(\w+)\|vectors=(\d+)\|mismatches=(\d+)\|min_cycles=(\d+)\|max_cycles=(\d+)", vp.stdout)
                if m:
                    sim_res = {
                        "status": "PASS" if int(m.group(3)) == 0 else "FAIL",
                        "vectors": int(m.group(2)),
                        "mismatches": int(m.group(3)),
                        "min_latency_cycles": int(m.group(4)),
                        "max_latency_cycles": int(m.group(5)),
                        "initiation_interval_cycles": f"{int(m.group(4))+1}-{int(m.group(5))+1} (non-pipelined multi-cycle PE)",
                    }
                    print(f"SIM_STAGECUT {kid}: {sim_res}")
                else:
                    sim_res = {"status": "PARSE_ERR", "stdout": vp.stdout[-300:], "stderr": vp.stderr[-300:]}
            else:
                sim_res = {"status": "COMPILE_ERR", "stderr": cp.stderr[-400:]}

    return {"id": kid, "sby_miter": sby_res, "iverilog_sim": sim_res}


def main():
    prove_results = run_sby_prove()
    sc_results = [
        build_stagecut_miter_and_sim(
            "K3", "K3_aiot_auto_cbf_shield_v2005.v", "aiot_auto_cbf_shield",
            "K3_aiot_auto_cbf_shield_stagecut.v", "aiot_auto_cbf_shield_stagecut_pe",
            ["feat_i8x4", "w_i8x4", "speed_q16", "dist_q16", "iq_q16"], "out_o", "out_o"
        ),
        build_stagecut_miter_and_sim(
            "K4", "K4_robot_foc_cbf_3out_v2005.v", "robot_foc_cbf_3out_o0",
            "K4_robot_foc_cbf_3out_stagecut.v", "robot_foc_cbf_3out_stagecut_pe",
            ["feat_d", "feat_q", "w_i8x4", "speed_q16", "dist_q16"], "out0_o", "out_o"
        ),
    ]
    receipt = {
        "schema": "hills_v93_sby_upgrade_v1",
        "timestamp_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "tools": {
            "sby": cmd_ver(["sby", "--version"]),
            "yosys": cmd_ver(["yosys", "-V"]),
            "bitwuzla": cmd_ver(["bitwuzla", "--version"]),
            "iverilog": cmd_ver(["iverilog", "-V"]),
        },
        "sby_prove_k_induction": prove_results,
        "stagecut_k3_k4_verification": sc_results,
    }
    RECEIPT_PATH.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    print("V93_SBY_UPGRADE_DONE")


if __name__ == "__main__":
    main()
