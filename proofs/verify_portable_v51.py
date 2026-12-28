"""
HILLS v5.1.0 — Verification of the portable single-file checker (dist/hills_portable.py).

1. Bundle is current (rebuilt from sources) and runs with NO site packages (`python -I -S`).
2. 12 typical AI mistakes each give the expected error code or a concrete counterexample + fix text.
3. Every mistake has a corrected version that passes (simulated repair loop).
4. Z3 mode and no-Z3 mode agree on every kernel (FAIL vs PASS).
5. Parity: lenient Python -> emitted .hills -> real HILLS compiler (.wasm) equals the portable interpreter.
6. .hlp packages: valid package verifies inside the stdlib-only bundle; a 1-weight tamper is rejected.
7. Prompt card size (estimated tokens).

Author: Wing Hong Chan (Independent Researcher, Hong Kong)
License: MIT
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import random
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT / "tools"))
os.environ.setdefault("HILLS_CACHE_DIR", tempfile.mkdtemp(prefix="hills-v51-"))

import build_portable  # noqa: E402
import hills_portable_core as core  # noqa: E402

REPORT = ROOT / "proofs" / "PORTABLE_V51_REPORT.json"
BUNDLE = ROOT / "dist" / "hills_portable.py"

HDR = "@ensures(0, 1000)\n@requires(a=(0, 100), b=(0, 100))\n"
CASES = [
    # (id, bad source, expected code or counterexample kind, fixed source)
    ("float_literal", HDR + "def k(a: int, b: int) -> int:\n    return clamp(a * 1.5 + b, 0, 1000)\n", "E_FLOAT",
     HDR + "def k(a: int, b: int) -> int:\n    return clamp(a * 3 // 2 + b, 0, 1000)\n"),
    ("true_division", HDR + "def k(a: int, b: int) -> int:\n    return clamp(a / 2 + b, 0, 1000)\n", "E_TRUE_DIV",
     HDR + "def k(a: int, b: int) -> int:\n    return clamp(a // 2 + b, 0, 1000)\n"),
    ("while_loop", HDR + "def k(a: int, b: int) -> int:\n    s = 0\n    while s < a:\n        s += 1\n    return s\n", "E_WHILE",
     HDR + "def k(a: int, b: int) -> int:\n    s = 0\n    for i in range(64):\n        if s < a:\n            s += 1\n    return s\n"),
    ("import", "import math\n" + HDR + "def k(a: int, b: int) -> int:\n    return a\n", "E_IMPORT",
     HDR + "def k(a: int, b: int) -> int:\n    return a\n"),
    ("missing_clamp", HDR + "def k(a: int, b: int) -> int:\n    return a * 20 - b\n", "ensures",
     HDR + "def k(a: int, b: int) -> int:\n    return clamp(a * 20 - b, 0, 1000)\n"),
    ("overflow_no_requires", "@ensures(0, 1000000)\ndef k(a: int, b: int) -> int:\n    return clamp(a * 1000 + b, 0, 1000000)\n", "overflow",
     "@ensures(0, 1000000)\n@requires(a=(0, 1000), b=(0, 1000))\ndef k(a: int, b: int) -> int:\n    return clamp(a * 1000 + b, 0, 1000000)\n"),
    ("loop_bound_param", HDR + "def k(a: int, b: int) -> int:\n    s = 0\n    for i in range(a):\n        s += b\n    return clamp(s, 0, 1000)\n", "E_LOOP_BOUND",
     HDR + "def k(a: int, b: int) -> int:\n    s = 0\n    for i in range(64):\n        if i < a:\n            s += b\n    return clamp(s, 0, 1000)\n"),
    ("recursion", HDR + "def k(a: int, b: int) -> int:\n    if a == 0:\n        return b\n    return k(a - 1, b)\n", "E_RECURSION",
     HDR + "def k(a: int, b: int) -> int:\n    return b\n"),
    ("string", HDR + "def k(a: int, b: int) -> int:\n    s = 'hi'\n    return a\n", "E_STRING",
     HDR + "def k(a: int, b: int) -> int:\n    return a\n"),
    ("list", HDR + "def k(a: int, b: int) -> int:\n    xs = [a, b]\n    return clamp(xs[0], 0, 1000)\n", "E_UNSUPPORTED_SYNTAX",
     HDR + "def k(a: int, b: int) -> int:\n    return clamp(a, 0, 1000)\n"),
    ("reserved_name", HDR + "def k(a: int, b: int) -> int:\n    int = a + b\n    return int\n", "E_NAME",
     HDR + "def k(a: int, b: int) -> int:\n    total = a + b\n    return total\n"),
    ("missing_return_path", HDR + "def k(a: int, b: int) -> int:\n    if a > b:\n        return a\n", "E_MISSING_RETURN",
     HDR + "def k(a: int, b: int) -> int:\n    if a > b:\n        return a\n    return b\n"),
    ("qmul16_overflow", "@requires(a=(-2000000000, 2000000000), b=(-2000000000, 2000000000))\ndef k(a: int, b: int) -> int:\n    return qmul16(a, b)\n", "overflow",
     "@requires(a=(-1000000, 1000000), b=(-100000, 100000))\ndef k(a: int, b: int) -> int:\n    return qmul16(a, b)\n"),
    ("shift_count_out_of_range", "@requires(a=(0, 1000), s=(0, 32))\ndef k(a: int, s: int) -> int:\n    return a >> s\n", "overflow",
     "@requires(a=(0, 1000), s=(0, 31))\ndef k(a: int, s: int) -> int:\n    return a >> s\n"),
]

PARITY_KERNELS = [
    CASES[0][3], CASES[2][3], CASES[4][3], CASES[5][3], CASES[6][3], CASES[11][3],
    "@ensures(-127, 127)\n@requires(x=(-127, 127), y=(-127, 127), w=(-3, 3))\n"
    "def mix(x: int, y: int, w: int) -> int:\n    acc = 0\n    for i in range(8):\n        acc += (x * w) // 4 - (y % 7)\n"
    "    if acc > 0 and x < y:\n        acc = acc - abs(y)\n    elif not (acc < -50):\n        acc = -acc if w < 0 else acc\n"
    "    return clamp(acc, -127, 127)\n",
    "@allow_wrap\n@requires(seed=(-2147483648, 2147483647), salt=(-2147483648, 2147483647))\n"
    "def hash32(seed: int, salt: int) -> int:\n    h = seed ^ (-2128831035)\n    for i in range(16):\n        h = (h ^ (salt >> i)) * 16777619\n"
    "    return h ^ (h >> 15)\n",
    "@allow_wrap\n@requires(a=(-2147483648, 2147483647), b=(-2147483648, 2147483647))\n"
    "def divmix(a: int, b: int) -> int:\n    q = a // b\n    r = a % b\n    return q ^ (r << 3) ^ abs(a)\n",
    "@ensures(-50, 50)\n@requires(x=(-1000, 1000), y=(-1000, 1000))\n"
    "def nest(x: int, y: int) -> int:\n    return clamp(clamp(x, -100, 100) - y, clamp(y, -50, 0), clamp(x, 0, 50))\n",
    "@allow_wrap\n@requires(a=(-2147483648, 2147483647), b=(-2147483648, 2147483647))\n"
    "def bigmul(a: int, b: int) -> int:\n    return a * b + sadd32(a, b)\n",
    "@ensures(0, 44721)\n@requires(n=(0, 2000000000))\n"
    "def isqrt_floor(n: int) -> int:\n    lo = 0\n    hi = 46341\n    for i in range(32):\n        if lo < hi:\n"
    "            mid = (lo + hi + 1) // 2\n            if mid <= n // mid:\n                lo = mid\n            else:\n                hi = mid - 1\n    return lo\n",
    "@ensures(-2147483648, 2147483647)\n@requires(a=(-2147483648, 2147483647), b=(-2147483648, 2147483647))\n"
    "def sat_arith(a: int, b: int) -> int:\n    return sadd32(smul32(a, b), ssub32(a, b))\n",
    "@ensures(-1, 1)\n@requires(a=(-2147483648, 2147483647), b=(-2147483648, 2147483647), c=(-2147483648, 2147483647), d=(-2147483648, 2147483647))\n"
    "def cmp_frac_full32(a: int, b: int, c: int, d: int) -> int:\n    if b == 0 or d == 0:\n        return 0\n"
    "    s = mul_cmp(a, d, c, b)\n    if (b < 0) != (d < 0):\n        s = 0 - s\n    return s\n",
]


def code_of(rep: dict) -> str:
    if rep["status"] in ("PROVEN", "TESTED"):
        return "PASS"
    if rep["stage"] == "front_end":
        return rep["errors"][0]["code"]
    return rep["counterexample"]["kind"]


def run_bundle(args: list[str], stdin: str | None = None) -> tuple[int, str]:
    p = subprocess.run([sys.executable, "-I", "-S", str(BUNDLE), *args], capture_output=True, text=True, input=stdin)
    return p.returncode, p.stdout


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--compact", action="store_true")
    a = ap.parse_args()

    # 1. bundle current + stdlib-only
    build_portable.build()
    rc, out = run_bundle(["selftest"])
    selftest = json.loads(out)
    assert rc == 0 and selftest["selftest"] == "TESTED", out

    # 2-4. mistakes, repairs, z3 vs no-z3 agreement
    tmp = Path(tempfile.mkdtemp(prefix="hills-v51-cases-"))
    mistakes, agree = [], 0
    for cid, bad, expect, fixed in CASES:
        r_bad_z3 = core.check_source(bad, use_z3=True)
        r_bad_nz = core.check_source(bad, use_z3=False)
        r_fix_z3 = core.check_source(fixed, use_z3=True)
        r_fix_nz = core.check_source(fixed, use_z3=False)
        (tmp / f"{cid}_fixed.py").write_text(fixed, encoding="utf-8")
        rc_b, out_b = run_bundle(["check", str(tmp / f"{cid}_fixed.py")])
        got = code_of(r_bad_z3)
        ok = (got == expect and code_of(r_bad_nz) == expect and code_of(r_fix_z3) == "PASS"
              and code_of(r_fix_nz) == "PASS" and rc_b == 0)
        agree += int((code_of(r_bad_z3) == code_of(r_bad_nz)) and (code_of(r_fix_z3) == code_of(r_fix_nz)))
        fix_text = r_bad_z3["errors"][0]["fix"] if r_bad_z3.get("stage") == "front_end" else r_bad_z3.get("fix", "")
        mistakes.append({"id": cid, "expected": expect, "got": got, "repaired_status_z3": r_fix_z3["status"],
                         "repaired_status_no_z3": r_fix_nz["status"], "bundle_stdlib_only_rc": rc_b,
                         "fix_message": fix_text, "ok": ok})
    assert all(m["ok"] for m in mistakes), [m for m in mistakes if not m["ok"]]

    # 4b. targeted hints from the pcs_v1 findings (T20 wrap intent, T08 floor vs truncation)
    t20 = core.check_source("@requires(a=(0, 65535), b=(0, 65535))\ndef pack(a: int, b: int) -> int:\n    return (b << 16) | a\n")
    t20_hint = t20["status"] == "FAIL" and "@allow_wrap" in t20.get("fix", "") and "two's-complement" in t20.get("fix", "")
    t08 = core.check_source("@ensures(-30000, 30000)\n@requires(a=(-30000, 30000), b=(-30000, 30000), t=(0, 256))\n"
                            "def lerp(a: int, b: int, t: int) -> int:\n    return a + ((b - a) * t) // 256\n")
    t08_hint = any(">> 8" in w["fix"] for w in t08.get("warnings", []))
    assert t20_hint and t08_hint, (t20, t08)
    hints = {"t20_wrap_intent_hint": t20_hint, "t08_floor_shift_hint": t08_hint}

    # 4c. Z3 2^64 algebraic limb proof of the 32-bit 16-bit-limb mul64 algorithm used by WGSL & Luau mul_cmp
    #     (avoids 64-bit SAT multiplier bit-blasting timeout while proving exactness + zero u32 limb overflow over ALL 2^64 pairs!)
    import z3
    s64 = z3.Solver()
    s64.set("timeout", 10000)
    a0, a1, b0, b1 = z3.Int("a0"), z3.Int("a1"), z3.Int("b0"), z3.Int("b1")
    p0_hi, p0_lo, m1_hi, m1_lo, m2_hi, m2_lo = z3.Ints("p0_hi p0_lo m1_hi m1_lo m2_hi m2_lo")
    for limb in (a0, a1, b0, b1, p0_lo, m1_lo, m2_lo):
        s64.add(limb >= 0, limb <= 65535)
    for qh in (p0_hi, m1_hi, m2_hi):
        s64.add(qh >= 0, qh <= 65535)
    ua, ub = 65536 * a1 + a0, 65536 * b1 + b0
    sa = z3.If(a1 >= 32768, ua - 4294967296, ua)
    sb = z3.If(b1 >= 32768, ub - 4294967296, ub)
    p0 = a0 * b0
    s64.add(p0 == 65536 * p0_hi + p0_lo)
    m1 = a1 * b0 + p0_hi
    s64.add(m1 == 65536 * m1_hi + m1_lo)
    m2 = a0 * b1 + m1_lo
    s64.add(m2 == 65536 * m2_hi + m2_lo)
    lo_u = 65536 * m2_lo + p0_lo
    hi_s = (
        a1 * b1 + m1_hi + m2_hi
        - z3.If(a1 >= 32768, ub, 0)
        - z3.If(b1 >= 32768, ua, 0)
        + z3.If(z3.And(a1 >= 32768, b1 >= 32768), 4294967296, 0)
    )
    s64.add(z3.Or(m1 > 4294967295, m2 > 4294967295, hi_s < -2147483648, hi_s > 2147483647, hi_s * 4294967296 + lo_u != sa * sb))
    assert s64.check() == z3.unsat, "WGSL/Luau 16-bit-limb mul64 Z3 2^64 proof failed!"
    hints["wgsl_luau_mul64_limb_z3_2pow64"] = "UNSAT"

    # 5. parity vs the real HILLS compiler (.wasm) via hills_bridge
    import hills_bridge as hb
    parity = []
    for src in PARITY_KERNELS:
        ir, _ = core.lower(src)
        hills_src = core.emit_hills(ir)
        k = hb.load_kernel(hills_src)
        rng = random.Random(51)
        dom = [ir["requires"].get(p, (core.I32_MIN, core.I32_MAX)) for p in ir["params"]]
        edge_vals = [sorted({v for v in (lo, hi, -1, 0, 1, 2, -2) if lo <= v <= hi}) for lo, hi in dom]
        inputs = [list(t) for t in __import__("itertools").product(*edge_vals)]
        inputs += [[rng.randint(lo, hi) for lo, hi in dom] for _ in range(1500)]
        wasm = k.run_wasm(inputs)
        pyc = [k(*row) for row in inputs]
        interp = [core.interpret(ir, row) for row in inputs]
        mism = sum(1 for x, y, z in zip(interp, wasm, pyc) if not (x == y == z))
        parity.append({"kernel": ir["name"], "cases": len(inputs), "interpreter_vs_wasm_vs_compiled_python_mismatches": mism})
    assert all(p["interpreter_vs_wasm_vs_compiled_python_mismatches"] == 0 for p in parity), parity

    # 6. .hlp inside the stdlib-only bundle
    import numpy as np
    import hills_importer as imp
    rng = np.random.default_rng(51)
    t = {"embed.weight": rng.standard_normal((24, 16)).astype(np.float32),
         "lm_head.weight": rng.standard_normal((24, 16)).astype(np.float32)}
    for i in range(1):
        t[f"layers.{i}.g1"] = np.ones(16, np.float32)
        t[f"layers.{i}.g2"] = np.ones(16, np.float32)
        for n, sh in (("wq", (16, 16)), ("wk", (16, 16)), ("wv", (16, 16)), ("wo", (16, 16)), ("w1", (32, 16)), ("w2", (16, 32))):
            t[f"layers.{i}.{n}"] = (rng.standard_normal(sh) * 0.2).astype(np.float32)
    pkg = imp.import_model_to_hlp(t, max_seq=16, weight_max_q=7, golden_new_tokens=8)
    good = tmp / "good.hlp.json"
    bad = tmp / "bad.hlp.json"
    good.write_text(json.dumps(pkg), encoding="utf-8")
    tam = json.loads(json.dumps(pkg))
    tam["model_ir"]["wout"][0][0] += 1
    bad.write_text(json.dumps(tam), encoding="utf-8")
    rc_g, out_g = run_bundle(["verify-hlp", str(good)])
    rc_t, out_t = run_bundle(["verify-hlp", str(bad)])
    hlp = {"valid_package_rc": rc_g, "valid": json.loads(out_g)["valid"], "smtlib2": json.loads(out_g).get("smtlib2"),
           "tampered_rc": rc_t, "tampered_rejected": json.loads(out_t)["valid"] is False}
    assert rc_g == 0 and rc_t == 1 and hlp["tampered_rejected"], hlp

    # 7. prompt card size
    card = (ROOT / "docs" / "HILLS_AI_PROMPT_CARD.md").read_text(encoding="utf-8")
    est_tokens = round(len(card) / 4)

    report = {
        "schema": "HILLS_V51_PORTABLE_REPORT",
        "version": "5.1.0",
        "author": "Wing Hong Chan (Independent Researcher, Hong Kong)",
        "bundle": {"file": "dist/hills_portable.py", "bytes": BUNDLE.stat().st_size,
                   "sha256": hashlib.sha256(BUNDLE.read_bytes()).hexdigest(), "stdlib_only_selftest": selftest},
        "ai_mistake_cases": mistakes,
        "z3_vs_no_z3_agreement": f"{agree}/{len(CASES)}",
        "targeted_hints": hints,
        "parity_vs_real_hills_compiler": parity,
        "hlp_in_stdlib_bundle": hlp,
        "prompt_card": {"chars": len(card), "estimated_tokens_chars_div_4": est_tokens},
        "notes": "AI first-attempt accuracy is NOT measured here; these are simulated typical mistakes.",
    }
    report["report_sha256"] = hashlib.sha256(json.dumps(report, sort_keys=True).encode()).hexdigest()
    REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    pc = sum(p["cases"] for p in parity)
    line = (f"HILLS_V51_PORTABLE|PASS|bundle={BUNDLE.stat().st_size}B_stdlib_only=ok|mistakes={len(CASES)}/{len(CASES)}_caught+repaired|"
            f"z3_vs_noz3={agree}/{len(CASES)}|parity_vs_wasm={pc}cases_diff=0|hlp_tamper_rejected=True|card~{est_tokens}tok|"
            f"sha={report['report_sha256'][:16]}")
    print(line if a.compact else json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
