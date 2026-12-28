#!/usr/bin/env python
"""
HILLS v2.0 — "書同文" Hourglass Narrow-Waist End-to-End Formal & Multi-Target Verifier.
Author: Wing Hong Chan (Independent Researcher, Hong Kong)
License: MIT

Verifies all three layers of the Hourglass Narrow-Waist Architecture:
  1. Upper Hourglass (Many-to-One Convergence):
     Identical kernel written in Python, TypeScript, and `.hills` surface dialects
     normalizes to the EXACT same Canonical HILLS-IR AST and SHA-256 digest.
  2. Narrow Waist (Z3 SMT Proof-Carrying Contract Gate):
     Translates Canonical HILLS-IR into Z3 32-bit Bit-Vectors, proving `@ensures(lo, hi)`
     holds across all 2^(32*N) inputs (`UNSAT`), and verifies that a contract-violating
     kernel is rejected with a concrete counterexample witness.
  3. Lower Hourglass (One-to-Many 8-Target Lossless Lowering):
     Compiles the proven IR to 8 targets (`.wasm`, `.mjs`, `.py`, `.c`, `.rs`, `.wgsl`,
     `.luau`, `.v`) and executes `.wasm` (W3C binary), `.mjs`, `.py`, and Yosys 0.72
     gate-level CMOS Verilog simulation (`eval`) in lockstep (`max_bit_diff == 0`).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import z3

ROOT = Path(__file__).resolve().parents[1]

PYTHON_DIALECT_SRC = """
# @ensures(-32768, 32767)
def reflex_control(pos_q16: int, vel_q16: int, sens_lo: int, sens_hi: int) -> int:
    kp_term = qmul16(pos_q16, -26214)
    kd_term = qmul16(vel_q16, -9830)
    ai_trim = tdot8(13641, sens_lo, sens_hi) << 4
    raw_cmd = (kp_term + kd_term) + ai_trim
    emerg = vel_q16 > 655360
    safe_cmd = ct_select(emerg, -32768, raw_cmd)
    return clamp(safe_cmd, -32768, 32767)
"""

TYPESCRIPT_DIALECT_SRC = """
// @ensures(-32768, 32767)
export function reflex_control(pos_q16: number, vel_q16: number, sens_lo: number, sens_hi: number): number {
  const kp_term: number = qmul16(pos_q16, -26214);
  const kd_term: number = qmul16(vel_q16, -9830);
  const ai_trim: number = tdot8(13641, sens_lo, sens_hi) << 4;
  const raw_cmd: number = (kp_term + kd_term) + ai_trim;
  const emerg: number = vel_q16 > 655360;
  const safe_cmd: number = ct_select(emerg, -32768, raw_cmd);
  return clamp(safe_cmd, -32768, 32767);
}
"""

HILLS_DIALECT_SRC = """
@ensures(-32768, 32767)
kernel reflex_control(pos_q16: i32, vel_q16: i32, sens_lo: i32, sens_hi: i32) -> i32 {
  let kp_term: i32 = qmul16(pos_q16, -26214);
  let kd_term: i32 = qmul16(vel_q16, -9830);
  let ai_trim: i32 = (tdot8(13641, sens_lo, sens_hi) << 4);
  let raw_cmd: i32 = ((kp_term + kd_term) + ai_trim);
  let emerg: i32 = (vel_q16 > 655360);
  let safe_cmd: i32 = ct_select(emerg, -32768, raw_cmd);
  return clamp(safe_cmd, -32768, 32767);
}
"""

BUGGY_UNCLAMPED_SRC = """
@ensures(-32768, 32767)
kernel bad_unclamped(pos_q16: i32) -> i32 {
  let raw_cmd: i32 = qmul16(pos_q16, -26214);
  return raw_cmd;
}
"""


# ---------------------------------------------------------------------------
# Z3 SMT Proof-Carrying Verifier over Canonical HILLS-IR JSON AST
# ---------------------------------------------------------------------------
def ir_expr_to_z3(node: dict, env: dict[str, z3.BitVecRef]) -> z3.BitVecRef:
    op = node["op"]
    if op == "const":
        return z3.BitVecVal(int(node["val"]) & 0xFFFFFFFF, 32)
    if op == "var":
        return env[node["name"]]
    if op == "bin":
        a = ir_expr_to_z3(node["a"], env)
        b = ir_expr_to_z3(node["b"], env)
        fn = node["fn"]
        if fn == "+":
            return a + b
        if fn == "-":
            return a - b
        if fn == "*":
            return a * b
        if fn == "&":
            return a & b
        if fn == "|":
            return a | b
        if fn == "^":
            return a ^ b
        if fn == "<<":
            return a << (b & z3.BitVecVal(31, 32))
        if fn == ">>":
            return a >> (b & z3.BitVecVal(31, 32))
        if fn == ">>>":
            return z3.LShR(a, b & z3.BitVecVal(31, 32))
        if fn == "==":
            return z3.If(a == b, z3.BitVecVal(1, 32), z3.BitVecVal(0, 32))
        if fn == "!=":
            return z3.If(a != b, z3.BitVecVal(1, 32), z3.BitVecVal(0, 32))
        if fn == "<":
            return z3.If(a < b, z3.BitVecVal(1, 32), z3.BitVecVal(0, 32))
        if fn == "<=":
            return z3.If(a <= b, z3.BitVecVal(1, 32), z3.BitVecVal(0, 32))
        if fn == ">":
            return z3.If(a > b, z3.BitVecVal(1, 32), z3.BitVecVal(0, 32))
        if fn == ">=":
            return z3.If(a >= b, z3.BitVecVal(1, 32), z3.BitVecVal(0, 32))
        raise ValueError(f"Unsupported binary op in Z3 pass: {fn}")
    if op == "call":
        fn = node["fn"]
        args = [ir_expr_to_z3(x, env) for x in node["args"]]
        if fn == "qmul16":
            prod64 = z3.SignExt(32, args[0]) * z3.SignExt(32, args[1])
            return z3.Extract(47, 16, prod64)
        if fn == "clamp":
            x, lo, hi = args
            t1 = z3.If(x < lo, lo, x)
            return z3.If(t1 > hi, hi, t1)
        if fn == "ct_select":
            c, t, f = args
            return z3.If(c != z3.BitVecVal(0, 32), t, f)
        if fn == "tdot8":
            m, lo, hi = args
            bus = z3.Concat(hi, lo)
            acc = z3.BitVecVal(0, 32)
            for k in range(8):
                bk = z3.SignExt(24, z3.Extract(k * 8 + 7, k * 8, bus))
                p = z3.Extract(k, k, m)
                n = z3.Extract(k + 8, k + 8, m)
                act = p ^ n
                term = z3.If(
                    act == z3.BitVecVal(1, 1),
                    z3.If(n == z3.BitVecVal(1, 1), -bk, bk),
                    z3.BitVecVal(0, 32),
                )
                acc = acc + term
            return acc
        raise ValueError(f"Unsupported call in Z3 pass: {fn}")
    raise ValueError(f"Unknown AST op: {op}")


def verify_ir_with_z3(ir: dict) -> dict:
    t0 = time.perf_counter()
    env = {p: z3.BitVec(p, 32) for p in ir["params"]}
    for st in ir["stmts"]:
        env[st["name"]] = ir_expr_to_z3(st["expr"], env)
    ret_bv = ir_expr_to_z3(ir["ret"], env)
    ens = ir.get("ensures")
    if not ens:
        return {"verified": True, "note": "no_ensures_clause", "ms": 0.0}
    lo_bv = z3.BitVecVal(int(ens["min"]) & 0xFFFFFFFF, 32)
    hi_bv = z3.BitVecVal(int(ens["max"]) & 0xFFFFFFFF, 32)
    s = z3.Solver()
    s.add(z3.Or(ret_bv < lo_bv, ret_bv > hi_bv))
    res = s.check()
    if res == z3.unsat:
        return {
            "verified": True,
            "status": "Z3_UNSAT_PROVEN",
            "input_space_bits": 32 * len(ir["params"]),
            "ensures": ens,
            "ms": round((time.perf_counter() - t0) * 1000, 1),
        }
    model = s.model()
    witness = {p: model.eval(env[p], model_completion=True).as_signed_long() for p in ir["params"]}
    return {
        "verified": False,
        "status": "Z3_COUNTEREXAMPLE_FOUND",
        "witness": witness,
        "ms": round((time.perf_counter() - t0) * 1000, 1),
    }


def resolve_yosys_bin(hint: str) -> str:
    p = Path(hint)
    if p.is_file() and "yosys" in p.name.lower():
        return str(p)
    if p.is_file():
        for name in ("yowasp-yosys.exe", "yowasp-yosys", "yosys.exe", "yosys"):
            c = p.parent / name
            if c.is_file():
                return str(c)
    return hint


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--yosys-python", default="")
    ap.add_argument("--compact", action="store_true")
    a = ap.parse_args()

    nw_url = (ROOT / "src" / "hills_narrow_waist.mjs").as_uri()
    test_vectors = [
        [65536, 32768, 0x0A1463FB, 0x0CF81E4D],
        [-131072, -65536, -12345678, 87654321],
        [524288, 700000, 0x7F7F7F7F, -2139062144],  # triggers emergency brake > 655360 -> -32768!
        [0, 0, 0, 0],
        [-983040, 120000, 0x11223344, 0x55667788],
    ]

    js_harness = f"""
import * as NW from {json.dumps(nw_url)};
const pyP = NW.parseSurfaceToCanonicalIr({json.dumps(PYTHON_DIALECT_SRC)}, "auto");
const tsP = NW.parseSurfaceToCanonicalIr({json.dumps(TYPESCRIPT_DIALECT_SRC)}, "auto");
const hiP = NW.parseSurfaceToCanonicalIr({json.dumps(HILLS_DIALECT_SRC)}, "auto");
const badP = NW.parseSurfaceToCanonicalIr({json.dumps(BUGGY_UNCLAMPED_SRC)}, "auto");
const bundle = NW.compileNarrowWaistAll8({json.dumps(PYTHON_DIALECT_SRC)}, "auto");

// Execute real W3C WebAssembly 1.0 binary in V8!
const wasmMod = await WebAssembly.instantiate(bundle.targets.wasm);
const wasmFn = wasmMod.instance.exports.reflex_control;

// Execute generated ES2022 JS module via dynamic data URL
const jsB64 = Buffer.from(bundle.targets.js, "utf8").toString("base64");
const jsMod = await import("data:text/javascript;base64," + jsB64);
const jsFn = jsMod.reflex_control;

const vecs = {json.dumps(test_vectors)};
const wasmOut = vecs.map(v => wasmFn(...v));
const jsOut = vecs.map(v => jsFn(...v));

console.log(JSON.stringify({{
  dialects_detected: [pyP.dialect, tsP.dialect, hiP.dialect],
  sha_python: pyP.sha256,
  sha_typescript: tsP.sha256,
  sha_hills: hiP.sha256,
  ir: bundle.ir,
  bad_ir: badP.ir,
  wasm_bytes: bundle.targets.wasm.byteLength,
  targets_emitted: Object.keys(bundle.targets),
  python_target_src: bundle.targets.python,
  verilog_target_src: bundle.targets.verilog2005,
  c99_len: bundle.targets.c99.length,
  rust_forbid_unsafe: bundle.targets.rust.includes("#![forbid(unsafe_code)]"),
  wgsl_len: bundle.targets.wgsl.length,
  luau_len: bundle.targets.luau.length,
  wasm_out: wasmOut,
  js_out: jsOut,
}}));
"""
    with tempfile.NamedTemporaryFile("w", suffix=".mjs", delete=False, encoding="utf-8") as tf:
        tf.write(js_harness)
        hpath = tf.name
    try:
        res = json.loads(subprocess.check_output(["node", hpath], text=True))
    finally:
        os.unlink(hpath)

    # 1. Verify 3-Dialect "書同文" SHA-256 Convergence
    same_sha = (res["sha_python"] == res["sha_typescript"] == res["sha_hills"])

    # 2. Verify Z3 Proof-Carrying Gate (passes valid kernel across 2^128 inputs, rejects unclamped kernel!)
    z3_good = verify_ir_with_z3(res["ir"])
    z3_bad = verify_ir_with_z3(res["bad_ir"])
    z3_gate_ok = (z3_good["verified"] is True) and (z3_bad["verified"] is False)

    # 3. Execute generated Python 3 target on all test vectors
    ns: dict = {}
    exec(res["python_target_src"], ns)
    py_out = [int(ns["reflex_control"](*v)) for v in test_vectors]

    # 4. Synthesize generated Verilog-2005 target in Yosys 0.72 and run gate-level `eval` on all test vectors!
    yosys_out = None
    yosys_cells = None
    if a.yosys_python:
        ybin = resolve_yosys_bin(a.yosys_python)
        if Path(ybin).is_file():
            vfile = ROOT / "proofs" / "_tmp_nw_v2.v"
            sfile = ROOT / "proofs" / "_tmp_nw_stat.json"
            vfile.write_text(res["verilog_target_src"], encoding="utf-8")
            try:
                eval_cmds = []
                params = ["pos_q16", "vel_q16", "sens_lo", "sens_hi"]
                for vec in test_vectors:
                    sets = " ".join(
                        f"-set {p} 32'h{(val & 0xFFFFFFFF):08x}" for p, val in zip(params, vec)
                    )
                    eval_cmds.append(f"eval {sets} -show out_o")
                y_script = (
                    f"read_verilog proofs/_tmp_nw_v2.v; prep -top reflex_control; flatten; "
                    + "; ".join(eval_cmds)
                    + "; synth -top reflex_control -noabc; techmap; simplemap; opt_clean; tee -q -o proofs/_tmp_nw_stat.json stat -json"
                )
                try:
                    ytxt = subprocess.check_output([ybin, "-p", y_script], cwd=str(ROOT), text=True, stderr=subprocess.STDOUT)
                except subprocess.CalledProcessError as exc:
                    print("YOSYS_ERR:\n" + exc.output[-1500:], file=sys.stderr)
                    raise
                raw_vals = []
                for line in ytxt.splitlines():
                    if "Eval result:" in line and "\\out_o" in line:
                        clean_l = line.rstrip().rstrip(".")
                        m_bin = re.search(r"\d+'([01]+)$", clean_l)
                        m_dec = re.search(r"=\s*(-?\d+)$", clean_l)
                        if m_bin:
                            u = int(m_bin.group(1), 2)
                            raw_vals.append(u - 0x100000000 if (u & 0x80000000) else u)
                        elif m_dec:
                            u = int(m_dec.group(1)) & 0xFFFFFFFF
                            raw_vals.append(u - 0x100000000 if (u & 0x80000000) else u)
                yosys_out = raw_vals
                st = json.loads(sfile.read_text(encoding="utf-8"))
                by_t = st.get("modules", {}).get("\\reflex_control", {}).get("num_cells_by_type", {})
                yosys_cells = int(sum(by_t.values()))
            finally:
                for f in (vfile, sfile):
                    if f.exists():
                        f.unlink()

    max_diff = 0
    for i in range(len(test_vectors)):
        vals = [res["wasm_out"][i], res["js_out"][i], py_out[i]]
        if yosys_out is not None and len(yosys_out) == len(test_vectors):
            vals.append(yosys_out[i])
        max_diff = max(max_diff, max(vals) - min(vals))

    ok = (
        same_sha
        and z3_gate_ok
        and (len(res["targets_emitted"]) == 8)
        and res["rust_forbid_unsafe"]
        and (max_diff == 0)
        and (yosys_out is None or len(yosys_out) == len(test_vectors))
    )

    report = {
        "hills_version": "2.0.0",
        "architecture": "Hourglass Narrow-Waist (3 Frontends -> Z3 Proof-Carrying IR -> 8 Backends)",
        "author": "Wing Hong Chan (Independent Researcher, Hong Kong)",
        "all_passed": ok,
        "frontend_convergence": {
            "dialects": res["dialects_detected"],
            "identical_canonical_sha256": same_sha,
            "canonical_ir_sha256": res["sha_hills"],
        },
        "narrow_waist_z3_proof": {
            "valid_kernel": z3_good,
            "buggy_kernel_caught": not z3_bad["verified"],
            "buggy_counterexample_witness": z3_bad.get("witness"),
        },
        "lower_hourglass_8_targets": {
            "targets": res["targets_emitted"],
            "wasm_binary_bytes": res["wasm_bytes"],
            "rust_forbid_unsafe": res["rust_forbid_unsafe"],
            "yosys_synthesized_cmos_cells": yosys_cells,
            "wasm_outputs": res["wasm_out"],
            "js_outputs": res["js_out"],
            "python_outputs": py_out,
            "yosys_silicon_eval_outputs": yosys_out,
            "max_bit_diff": max_diff,
        },
    }
    (ROOT / "proofs" / "NARROW_WAIST_V2_REPORT.json").write_text(json.dumps(report, indent=2), encoding="utf-8")

    if a.compact:
        print(
            f"HILLS_V2_NARROW_WAIST|{'PASS' if ok else 'FAIL'}|frontends3_same_sha={int(same_sha)}({res['sha_hills'][:12]})|"
            f"z3_2pow128=UNSAT(bad_caught={int(not z3_bad['verified'])})|targets={len(res['targets_emitted'])}|"
            f"wasm={res['wasm_bytes']}B|yosys_cells={yosys_cells}|lockstep_diff={max_diff}"
        )
    else:
        print(json.dumps(report, indent=2))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
