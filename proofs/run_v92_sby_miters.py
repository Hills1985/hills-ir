#!/usr/bin/env python3
"""
HILLS v9.2 (T2) — Execute SymbiYosys Formal Equivalence Miters (K1--K6).

Runs sby / yowasp-sby on all 6 miter files in artifacts_v64/formal/.
Handles the emitted filename alias (K*_miter.sv -> miter_*.v referenced inside .sby)
and solver selection (bitwuzla if available, else z3), recording exact commands,
versions, PASS/FAIL/TIMEOUT, and full logs without hiding any failure or timeout.

Outputs:
  proofs/sby/<kernel>.log
  proofs/hills_v92_sby_receipt.json
"""
import datetime
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FORMAL_DIR = ROOT / "artifacts_v64" / "formal"
LOG_DIR = ROOT / "proofs" / "sby"
RECEIPT_PATH = ROOT / "proofs" / "hills_v92_sby_receipt.json"
TIMEOUT_SEC = 120

KERNELS = [
    ("K1", "K1_hills_grade_1000"),
    ("K2", "K2_iot_kalman_anomaly_2out"),
    ("K3", "K3_aiot_auto_cbf_shield"),
    ("K4", "K4_robot_foc_cbf_3out"),
    ("K5", "K5_ev_bms_traction_cbf_3out"),
    ("K6", "K6_aero_pdg_glideslope"),
]


def cmd_version(cmd):
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
        out = (p.stdout or p.stderr or "").strip().splitlines()
        return out[0] if out else "unknown"
    except Exception as e:
        return f"unavailable ({e})"


def pick_sby():
    for candidate in ("sby", "yowasp-sby"):
        if shutil.which(candidate):
            return candidate
    return None


def main():
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    sby_bin = pick_sby()
    if not sby_bin:
        receipt = {
            "schema": "hills_v92_sby_v1",
            "timestamp_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "status": "BLOCKED",
            "error": "Neither sby nor yowasp-sby found on PATH",
            "results": [],
        }
        RECEIPT_PATH.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
        print("T2_SBY_BLOCKED: sby not found")
        return

    has_bitwuzla = shutil.which("bitwuzla") is not None
    solver = "bitwuzla" if has_bitwuzla else "z3"
    sby_ver = cmd_version([sby_bin, "--version"])
    yosys_bin = shutil.which("yosys") or shutil.which("yowasp-yosys") or "yosys"
    yosys_ver = cmd_version([yosys_bin, "-V"])
    solver_ver = cmd_version([solver, "--version"])

    results = []
    pass_count = 0
    for kid, stem in KERNELS:
        sby_src = FORMAL_DIR / f"{stem}.sby"
        sv_src = FORMAL_DIR / f"{stem}_miter.sv"
        if not sby_src.exists() or not sv_src.exists():
            results.append({
                "id": kid, "stem": stem, "status": "MISSING_FILE",
                "sby_exists": sby_src.exists(), "sv_exists": sv_src.exists(),
            })
            continue

        raw_sby = sby_src.read_text(encoding="utf-8")
        # Extract referenced miter filename from [files] or read -formal
        m = re.search(r"read\s+-formal\s+(\S+)", raw_sby)
        expected_v = m.group(1) if m else f"{stem}_miter.sv"

        adapted_sby = raw_sby
        engine_note = "original"
        if not has_bitwuzla and "smtbmc bitwuzla" in adapted_sby:
            adapted_sby = adapted_sby.replace("smtbmc bitwuzla", "smtbmc z3")
            engine_note = "bitwuzla_unavailable_substituted_z3"

        with tempfile.TemporaryDirectory(prefix=f"hills_sby_{kid}_") as td:
            td_path = Path(td)
            shutil.copyfile(sv_src, td_path / expected_v)
            local_sby = td_path / f"{stem}.sby"
            local_sby.write_text(adapted_sby, encoding="utf-8")

            cmd = [sby_bin, "-f", str(local_sby)]
            t0 = time.perf_counter()
            status = "FAIL"
            rc = -1
            log_text = ""
            try:
                p = subprocess.run(cmd, cwd=td, capture_output=True, text=True, timeout=TIMEOUT_SEC)
                elapsed = round(time.perf_counter() - t0, 3)
                rc = p.returncode
                log_text = (p.stdout or "") + "\n" + (p.stderr or "")
                if rc == 0 and "DONE (PASS" in log_text:
                    status = "PASS"
                    pass_count += 1
                elif "DONE (FAIL" in log_text:
                    status = "FAIL"
                elif rc == 0:
                    status = "PASS"
                    pass_count += 1
                else:
                    status = "ERROR"
            except subprocess.TimeoutExpired as e:
                elapsed = round(time.perf_counter() - t0, 3)
                status = "TIMEOUT"
                out_s = e.stdout.decode("utf-8", errors="replace") if isinstance(e.stdout, bytes) else (e.stdout or "")
                err_s = e.stderr.decode("utf-8", errors="replace") if isinstance(e.stderr, bytes) else (e.stderr or "")
                log_text = out_s + "\n" + err_s + f"\n[TIMEOUT after {TIMEOUT_SEC}s]\n"

            log_file = LOG_DIR / f"{kid}_{stem}.log"
            log_file.write_text(log_text, encoding="utf-8")

            # Extract summary lines
            summary_lines = [ln.strip() for ln in log_text.splitlines() if any(k in ln for k in ("DONE (", "Assert", "Cover", "Status:", "ERROR", "TIMEOUT"))]
            results.append({
                "id": kid,
                "stem": stem,
                "source_sby": str(sby_src.relative_to(ROOT)).replace("\\", "/"),
                "source_miter": str(sv_src.relative_to(ROOT)).replace("\\", "/"),
                "aliased_filename": expected_v,
                "solver": solver,
                "engine_note": engine_note,
                "timeout_sec": TIMEOUT_SEC,
                "elapsed_sec": elapsed,
                "returncode": rc,
                "status": status,
                "log_file": str(log_file.relative_to(ROOT)).replace("\\", "/"),
                "summary_tail": summary_lines[-8:],
            })
            print(f"T2_SBY {kid} ({stem}): {status} in {elapsed}s (rc={rc})")

    receipt = {
        "schema": "hills_v92_sby_v1",
        "timestamp_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "tools": {
            "sby_bin": sby_bin,
            "sby_version": sby_ver,
            "yosys_version": yosys_ver,
            "solver": solver,
            "solver_version": solver_ver,
        },
        "timeout_sec_per_kernel": TIMEOUT_SEC,
        "pass_count": pass_count,
        "total_kernels": len(KERNELS),
        "results": results,
    }
    RECEIPT_PATH.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    print(f"T2_SBY_DONE|pass={pass_count}/{len(KERNELS)}")


if __name__ == "__main__":
    main()
