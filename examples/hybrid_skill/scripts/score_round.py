"""Hybrid skill glue: Python handles I/O, the HILLS kernel owns the scoring rule."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve()
REPO = HERE.parents[3]
sys.path.insert(0, str(REPO / "src"))

from hills_bridge import load_kernel  # noqa: E402

KERNEL = HERE.parents[2] / "skill_kernels" / "game_score.hills"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--hits", type=int, required=True)
    ap.add_argument("--misses", type=int, required=True)
    ap.add_argument("--combo", type=int, default=0)
    ap.add_argument("--time-left", type=int, default=0)
    ap.add_argument("--parity-samples", type=int, default=200)
    a = ap.parse_args()

    score = load_kernel(KERNEL)
    value = score(a.hits, a.misses, a.combo, a.time_left)
    parity = score.parity(samples=a.parity_samples)
    print(json.dumps({
        "score": value,
        "kernel_sha256": score.semantic_sha256,
        "parity_mismatches": parity["mismatches"],
    }))
    return 0 if parity["mismatches"] == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
