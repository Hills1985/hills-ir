"""
HILLS v4.5.0 — Python Bridge & JSON Shell verification.

Checks: (1) Python-target vs .wasm-target 0-bit parity on 2 kernels with boundary + random inputs,
(2) cache hit path, (3) JSON shell (args / named / batch), (4) strict argument rejection,
(5) inline-source loading, (6) hybrid skill demo script end-to-end.

Author: Wing Hong Chan (Independent Researcher, Hong Kong)
License: MIT
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
os.environ["HILLS_CACHE_DIR"] = tempfile.mkdtemp(prefix="hills-bridge-verify-")

import hills_bridge as hb  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--compact", action="store_true")
    args = ap.parse_args()

    score_path = ROOT / "examples" / "skill_kernels" / "game_score.hills"
    t0 = time.perf_counter()
    k1 = hb.load_kernel(score_path)
    cold_ms = (time.perf_counter() - t0) * 1000
    t1 = time.perf_counter()
    k1b = hb.load_kernel(score_path)
    warm_ms = (time.perf_counter() - t1) * 1000
    assert k1b.bundle["cacheHit"] is True and k1b.semantic_sha256 == k1.semantic_sha256

    p1 = k1.parity(samples=3000)
    assert p1["mismatches"] == 0, p1

    # 4D procedural kernel (Q16.16 inputs) via inline source string
    src4d = subprocess.run(
        ["node", "--input-type=module", "-e",
         "import {HILLS_CODE_TO_4D_KERNEL_SRC as s} from './src/index.mjs'; process.stdout.write(s);"],
        cwd=str(ROOT), capture_output=True, text=True, check=True,
    ).stdout
    k2 = hb.load_kernel(src4d)
    p2 = k2.parity(samples=3000, lo=-(4 << 16), hi=(4 << 16))
    assert p2["mismatches"] == 0, p2

    # JSON shell
    j_args = k1.call_json({"args": [12, 3, 5, 40]})
    j_named = k1.call_json({"named": {"hits": 12, "misses": 3, "combo": 5, "time_left": 40}})
    j_batch = k1.call_json('{"batch": [[0,0,0,0],[99999,0,999,600],[0,9999,0,0]]}')
    assert j_args["result"] == 1140 and j_named["result"] == 1140
    assert j_batch["results"] == [0, 1000000, 0]

    # Strict rejection
    rejected = 0
    for bad in ([1.5, 0, 0, 0], [True, 0, 0, 0], [1, 2, 3], [2**31, 0, 0, 0]):
        try:
            k1(*bad)
        except hb.HillsBridgeError:
            rejected += 1
    assert rejected == 4

    # Hybrid skill demo end-to-end
    demo = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "hybrid_skill" / "scripts" / "score_round.py"),
         "--hits", "12", "--misses", "3", "--combo", "5", "--time-left", "40"],
        capture_output=True, text=True, check=True,
    )
    demo_out = json.loads(demo.stdout)
    assert demo_out["score"] == 1140 and demo_out["parity_mismatches"] == 0

    report = {
        "schema": "HILLS_V45_PYTHON_BRIDGE_REPORT",
        "version": "4.5.0",
        "author": "Wing Hong Chan (Independent Researcher, Hong Kong)",
        "parity_python_vs_wasm": {"game_score": p1, "hills_code_to_4d": {k: p2[k] for k in ("cases", "mismatches")}},
        "cache": {"cold_compile_ms": round(cold_ms, 1), "warm_cached_load_ms": round(warm_ms, 2)},
        "json_shell": {"args": j_args["result"], "named": j_named["result"], "batch": j_batch["results"]},
        "strict_arg_rejections": f"{rejected}/4",
        "hybrid_skill_demo": demo_out,
        "measured_on": "local CPU (Python target vs Node V8 .wasm target)",
    }
    report["report_sha256"] = hashlib.sha256(json.dumps(report, sort_keys=True).encode()).hexdigest()
    (ROOT / "proofs" / "PYTHON_BRIDGE_V45_REPORT.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    if args.compact:
        print(
            f"HILLS_V45_BRIDGE|PASS|parity=({p1['cases']}+{p2['cases']})cases_diff=0|"
            f"cold={cold_ms:.0f}ms_warm={warm_ms:.1f}ms|json=args/named/batch_ok|reject=4/4|"
            f"skill_demo=ok|sha={report['report_sha256'][:16]}"
        )
    else:
        print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
