"""
HILLS v5.0.0 — One-Command Master Regression & Formal Verification Runner (`npm test`).

Executes the entire HILLS verification pyramid (`v1.0` through `v5.0.0`) end-to-end:
  1. `verify_formal_z3_and_yosys.py`       (Z3 81x2^32 Gray-Delta LUT + 2^80 Yosys SAT)
  2. `verify_narrow_waist_v2.py`           (9-target lockstep + alpha-canonical SHA-256)
  3. `verify_narrow_waist_v3.py`           (Z3 Array BMC loops/memory across 2^128 states)
  4. `verify_anti_surge_v31.py`            (SSD WAL 128x IOPS coalescing + surge bounds)
  5. `verify_lossless_200x_v32.py`         (4-stage >200x lossless stack + 3x Z3 UNSAT)
  6. `verify_v4_omni_mind.py`              (10D Tensor-Train, Conformal LoD, Code-to-4D, 0-backprop)
  7. `verify_commercial_sdk_fuzz_v41.py`   (105,000-case adversarial fuzzer + CLI + showroom)
  8. `verify_aerospace_ev_robotics_v42.py` (Aerospace TMR/SEU + EV SRAM + Robotics torque Z3)
  9. `verify_full_rewrite_guards_v43.py`   (Z3 2^128 full-rewrite bisimulation + CRDT save guard)
 10. `verify_exact_100pct_v44.py`          (100% zero-loss balanced-ternary progressive LoD)
 11. `verify_python_bridge_v45.py`         (Python bridge + JSON shell + hybrid skill 0-bit parity)
 12. `verify_v50_complete_formal.py`       (Z3 14/14 + CVC5 14/14 General-N UNSAT + 6 AI ops + .hlp importer)

Author: Wing Hong Chan (Independent Researcher, Hong Kong)
License: MIT
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPORT_PATH = ROOT / "proofs" / "MASTER_SUITE_V50_REPORT.json"

SUITES = [
    ("v1.0_z3_gray_lut_and_yosys", "proofs/verify_formal_z3_and_yosys.py", True),
    ("v2.0_narrow_waist_9target", "proofs/verify_narrow_waist_v2.py", True),
    ("v3.0_bmc_loops_and_memory", "proofs/verify_narrow_waist_v3.py", True),
    ("v3.1_storage_anti_surge", "proofs/verify_anti_surge_v31.py", True),
    ("v3.2_lossless_200x_stack", "proofs/verify_lossless_200x_v32.py", False),
    ("v4.0_omni_mind_10d_4d", "proofs/verify_v4_omni_mind.py", True),
    ("v4.1_commercial_105k_fuzz", "proofs/verify_commercial_sdk_fuzz_v41.py", False),
    ("v4.2_aerospace_ev_robotics", "proofs/verify_aerospace_ev_robotics_v42.py", False),
    ("v4.3_full_rewrite_bisim", "proofs/verify_full_rewrite_guards_v43.py", True),
    ("v4.4_exact_100pct_prog_lod", "proofs/verify_exact_100pct_v44.py", False),
    ("v4.5_python_skill_bridge", "proofs/verify_python_bridge_v45.py", False),
    ("v5.0_dual_solver_14x2_hlp", "proofs/verify_v50_complete_formal.py", False),
    ("v5.1_portable_ai_checker", "proofs/verify_portable_v51.py", False),
    ("v5.3_java10_and_10bugfixes", "proofs/verify_all10_bugfixes_v53.py", True),
    ("v5.5_four_boundary_guards", "proofs/verify_v55_four_boundary_guards.py", False),
    ("v5.6_v1915_3d_graphics_physics_500k", "proofs/verify_v1915_graphics_physics_on_hills.py", False),
    ("v5.7_doctoral28_ua_ieee_600k", "proofs/verify_v57_doctoral28_and_ua_ieee.py", False),
    ("v6.0_universal_hal_sal_18target", "proofs/verify_v60_universal_hal_sal_18target.py", True),
]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--compact", action="store_true")
    ap.add_argument("--skip-csharp", action="store_true")
    args = ap.parse_args()

    yosys_exe = shutil.which("yowasp-yosys")
    t_all = time.perf_counter()
    results = []

    for label, rel_script, accepts_yosys in SUITES:
        cmd = [sys.executable, str(ROOT / rel_script), "--compact"]
        if accepts_yosys and yosys_exe:
            cmd.extend(["--yosys-python", yosys_exe])
        if args.skip_csharp and "v3.0" in label:
            cmd.append("--skip-csharp")
        t0 = time.perf_counter()
        proc = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True)
        dt = round(time.perf_counter() - t0, 2)
        digest_line = (proc.stdout.strip().splitlines() or [""])[-1]
        if proc.returncode != 0:
            sys.stderr.write(f"MASTER SUITE FAILED on {label}:\n{proc.stdout}\n{proc.stderr}\n")
            raise SystemExit(proc.returncode)
        results.append({
            "suite": label,
            "script": rel_script,
            "status": "PASS",
            "elapsed_s": dt,
            "compact_digest": digest_line,
        })

    total_s = round(time.perf_counter() - t_all, 2)
    report = {
        "schema": "HILLS_V50_MASTER_REGRESSION_SUITE_REPORT",
        "version": "6.0.0",
        "author": "Wing Hong Chan (Independent Researcher, Hong Kong)",
        "suites_total": len(results),
        "suites_passed": len(results),
        "total_elapsed_s": total_s,
        "results": results,
    }
    report["report_sha256"] = hashlib.sha256(json.dumps(report, sort_keys=True).encode("utf-8")).hexdigest()
    REPORT_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    if args.compact:
        print(f"HILLS_V50_MASTER_SUITE|PASS|suites={len(results)}/{len(results)}|elapsed={total_s}s|sha={report['report_sha256'][:16]}")
    else:
        print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
