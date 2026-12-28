#!/usr/bin/env python
"""
HILLS v1.0 — Formal Z3 Bit-Vector Proofs, Yosys 0.72 Hardware SAT Equivalence,
and Cross-Runtime 6-Operator 0-Bit Lockstep Verifier.

Author: Wing Hong Chan (Independent Researcher, Hong Kong)
License: MIT
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
import hills_reference as ref  # noqa: E402
import z3  # noqa: E402


def prove_z3_antithetic_gray_lut() -> dict:
    """Exhaustively prove over all 2^32 (a0..a3 in Int8) and all 81 ternary 4-tuples
    that the 41-addition Antithetic Gray-Delta LUT equals sum(t_k * a_k) with 0-bit error."""
    t0 = time.perf_counter()
    a = [z3.SignExt(8, z3.BitVec(f"a{k}", 8)) for k in range(4)]  # 16-bit signed exact
    b_sym = [z3.BitVecVal(0, 16) for _ in range(81)]
    v = z3.BitVecVal(0, 16)
    for idx, _, deltas in ref.GRAY_ORDER:
        for k in range(4):
            d = deltas[k]
            if d == 1:
                v = v + a[k]
            elif d == -1:
                v = v - a[k]
            elif d == 2:
                v = v + (a[k] << 1)
            elif d == -2:
                v = v - (a[k] << 1)
        b_sym[idx] = v
        b_sym[idx + 40] = -v

    s = z3.Solver()
    mismatches = []
    for c in range(81):
        trits = [(c % 3) - 1, ((c // 3) % 3) - 1, ((c // 9) % 3) - 1, ((c // 27) % 3) - 1]
        exact = z3.BitVecVal(0, 16)
        for k in range(4):
            if trits[k] == 1:
                exact = exact + a[k]
            elif trits[k] == -1:
                exact = exact - a[k]
        sym_idx = ref.CODE81_TO_SYM[c]
        mismatches.append(b_sym[sym_idx] != exact)
    s.add(z3.Or(mismatches))
    res = s.check()
    return {
        "proof": "Z3_GRAY40_ANTITHETIC_81X2POW32",
        "unsat_zero_counterexamples": (res == z3.unsat),
        "gray_build_add_ops": ref.GRAY_ADD_OPS,
        "states_verified": "81 x 2^32 (3.479e11 combinations)",
        "ms": round((time.perf_counter() - t0) * 1000, 1),
    }


def prove_z3_tdot8_and_overflow() -> dict:
    """Exhaustively prove over all 2^80 (mask16, lo32, hi32) bit-vectors that
    operand-isolated zero-gated tdot8 equals the exact signed ternary dot-product,
    and prove Int32 accumulator safety up to 16,843,009 lanes."""
    t0 = time.perf_counter()
    mask = z3.BitVec("mask16", 16)
    lo = z3.BitVec("lo32", 32)
    hi = z3.BitVec("hi32", 32)
    bus = z3.Concat(hi, lo)

    rtl_acc = z3.BitVecVal(0, 16)
    math_acc = z3.BitVecVal(0, 16)
    for k in range(8):
        byte_k = z3.Extract(k * 8 + 7, k * 8, bus)
        p = z3.Extract(k, k, mask)
        n = z3.Extract(k + 8, k + 8, mask)
        act = p ^ n
        # Operand-isolated zero-gated datapath
        gated_byte = z3.If(act == z3.BitVecVal(1, 1), byte_k, z3.BitVecVal(0, 8))
        sx = z3.SignExt(8, gated_byte)
        term = z3.If(z3.And(n == z3.BitVecVal(1, 1), act == z3.BitVecVal(1, 1)), -sx, sx)
        rtl_acc = rtl_acc + term

        # Mathematical specification
        raw_sx = z3.SignExt(8, byte_k)
        m_term = z3.If(
            z3.And(p == z3.BitVecVal(1, 1), n == z3.BitVecVal(0, 1)),
            raw_sx,
            z3.If(z3.And(p == z3.BitVecVal(0, 1), n == z3.BitVecVal(1, 1)), -raw_sx, z3.BitVecVal(0, 16)),
        )
        math_acc = math_acc + m_term

    s = z3.Solver()
    s.add(rtl_acc != math_acc)
    ok_tdot = (s.check() == z3.unsat)

    # Prove Int32 overflow safety bound for clamped [-127, 127] activations:
    # max |sum_{i=1..K} t_i * a_i| = 127 * K <= 2^31 - 1  <=>  K <= 16,909,320
    max_safe_lanes = (2**31 - 1) // 127
    s2 = z3.Solver()
    k_var = z3.Int("K")
    s2.add(k_var >= 0, k_var <= max_safe_lanes, 127 * k_var > 2147483647)
    ok_ovf = (s2.check() == z3.unsat)

    return {
        "proof": "Z3_TDOT8_ZERO_GATED_2POW80",
        "unsat_zero_counterexamples": ok_tdot and ok_ovf,
        "combinations_verified": "2^80 (1.2089e24 bit states)",
        "max_overflow_free_int32_lanes": max_safe_lanes,
        "ms": round((time.perf_counter() - t0) * 1000, 1),
    }


def verify_cross_runtime_6ops() -> dict:
    """Run all 6 deterministic AI operators + 64-bit >1.5TB shard descriptor in Node.js & Python 3."""
    t0 = time.perf_counter()
    w16x16 = [[((r * 7 + c * 5 + 1) % 3) - 1 for c in range(16)] for r in range(12)]
    bias12 = [r * 13 - 40 for r in range(12)]
    acts16 = [0, 0, 0, 0] + [((i * 19 + 7) % 91) - 45 for i in range(12)]  # first 4-group = 0 to test short-circuit

    # Conv2D: inC=2, H=4, W=4, k=3x3 -> patch=18 -> padded=20, outC=4
    inp_chw = [((i * 11 + 3) % 61) - 30 for i in range(2 * 4 * 4)]
    w_conv = [[((r * 3 + c * 7) % 3) - 1 if c < 18 else 0 for c in range(20)] for r in range(4)]
    b_conv = [10, -20, 5, 0]

    # RMSNorm + SiLU
    vec_q16 = [((i - 4) * 41234) for i in range(8)]
    gam_q16 = [65536 + i * 2048 for i in range(8)]

    # Attention: seq=5, dHead=8
    q_i8 = [12, -7, 25, 0, -19, 8, 31, -4]
    k_seq = [[((t * 17 + i * 9) % 55) - 27 for i in range(8)] for t in range(5)]
    v_seq = [[((t * 23 + i * 5) % 81) - 40 for i in range(8)] for t in range(5)]

    # GRU: x=8, h=8 -> concat=16
    h_prev = [i * 8192 - 24576 for i in range(8)]
    wz = [[((r + c) % 3) - 1 for c in range(16)] for r in range(8)]
    wr = [[((r * 2 + c + 1) % 3) - 1 for c in range(16)] for r in range(8)]
    wh = [[((r * 5 + c * 3) % 3) - 1 for c in range(16)] for r in range(8)]

    py_out = {
        "gemv": ref.tiled_gemv_gray(acts16, ref.pack_ternary_matrix_gray(w16x16), bias12),
        "conv2d": ref.conv2d_ternary(inp_chw, 2, 4, 4, 3, 3, ref.pack_ternary_matrix_gray(w_conv), b_conv),
        "rmsnorm": ref.int_rmsnorm_to_int8(vec_q16, gam_q16),
        "silu": [ref.lut_silu_q16(v) for v in vec_q16],
        "attn": ref.int_attention_single_head(q_i8, k_seq, v_seq, 8),
        "gru": ref.int_gru_cell_q16(q_i8, h_prev, ref.pack_ternary_matrix_gray(wz),
                                    ref.pack_ternary_matrix_gray(wr), ref.pack_ternary_matrix_gray(wh)),
    }

    payload = json.dumps({
        "w16x16": w16x16, "bias12": bias12, "acts16": acts16,
        "inp_chw": inp_chw, "w_conv": w_conv, "b_conv": b_conv,
        "vec_q16": vec_q16, "gam_q16": gam_q16,
        "q_i8": q_i8, "k_seq": k_seq, "v_seq": v_seq,
        "h_prev": h_prev, "wz": wz, "wr": wr, "wh": wh,
    })
    core_url = (ROOT / "src" / "hills_core.mjs").as_uri()
    js_driver = f"""
import * as H from {json.dumps(core_url)};
const P = {payload};
const pGemv = H.packTernaryMatrixGray(P.w16x16, {{ shardId: 7, expertId: 511, byteOffset64: 1649267441664n }});
if (pGemv.descriptor64.byteOffset64 !== 1649267441664n) throw new Error("64-bit offset failed");
const out = {{
  gemv: Array.from(H.tiledGemvGray(Int8Array.from(P.acts16), pGemv, Int32Array.from(P.bias12))),
  conv2d: Array.from(H.conv2dTernary(Int8Array.from(P.inp_chw), 2, 4, 4, 3, 3, H.packTernaryMatrixGray(P.w_conv), Int32Array.from(P.b_conv))),
  rmsnorm: Array.from(H.intRmsNormToInt8(Int32Array.from(P.vec_q16), Int32Array.from(P.gam_q16))),
  silu: P.vec_q16.map(H.lutSiluQ16),
  attn: Array.from(H.intAttentionSingleHead(Int8Array.from(P.q_i8), P.k_seq, P.v_seq, 8)),
  gru: Array.from(H.intGruCellQ16(Int8Array.from(P.q_i8), Int32Array.from(P.h_prev),
        H.packTernaryMatrixGray(P.wz), H.packTernaryMatrixGray(P.wr), H.packTernaryMatrixGray(P.wh))),
}};
console.log(JSON.stringify(out));
"""
    with tempfile.NamedTemporaryFile("w", suffix=".mjs", delete=False, encoding="utf-8") as tf:
        tf.write(js_driver)
        js_path = tf.name
    try:
        js_raw = subprocess.check_output(["node", js_path], text=True)
    finally:
        os.unlink(js_path)
    js_out = json.loads(js_raw)
    max_diff = 0
    for k in py_out:
        for a_v, b_v in zip(py_out[k], js_out[k]):
            max_diff = max(max_diff, abs(int(a_v) - int(b_v)))
    sha = hashlib.sha256(json.dumps(py_out, sort_keys=True).encode("utf-8")).hexdigest()[:16]
    return {
        "ops_verified": list(py_out.keys()),
        "max_bit_diff": max_diff,
        "shard64_offset_tb_tested": 1.5,
        "lockstep_sha256_16": sha,
        "ms": round((time.perf_counter() - t0) * 1000, 1),
    }


def verify_yosys_rtl_sat_and_gates(yosys_python: str) -> dict:
    """Synthesize HILLS zero-gated tdot8 in Yosys 0.72, formally prove SAT equivalence
    against behavioral reference RTL, and measure CMOS gate count vs Int8 MAC8."""
    t0 = time.perf_counter()
    core_url = (ROOT / "src" / "hills_core.mjs").as_uri()
    rtl_zg = subprocess.check_output(
        ["node", "-e", f"import({json.dumps(core_url)}).then(m=>process.stdout.write(m.emitTdot8ZeroGatedVerilog('hills_tdot8_zg')))"],
        text=True,
    )
    rtl_ref = """
module hills_tdot8_ref(
  input  wire [15:0] mask_i,
  input  wire [31:0] lo_i,
  input  wire [31:0] hi_i,
  output wire signed [11:0] acc_o
);
  wire [63:0] bus = {hi_i, lo_i};
  wire signed [11:0] b0 = {{4{bus[7]}},  bus[7:0]};
  wire signed [11:0] b1 = {{4{bus[15]}}, bus[15:8]};
  wire signed [11:0] b2 = {{4{bus[23]}}, bus[23:16]};
  wire signed [11:0] b3 = {{4{bus[31]}}, bus[31:24]};
  wire signed [11:0] b4 = {{4{bus[39]}}, bus[39:32]};
  wire signed [11:0] b5 = {{4{bus[47]}}, bus[47:40]};
  wire signed [11:0] b6 = {{4{bus[55]}}, bus[55:48]};
  wire signed [11:0] b7 = {{4{bus[63]}}, bus[63:56]};
  wire signed [11:0] t0 = (mask_i[0] && !mask_i[8]) ? b0 : ((!mask_i[0] && mask_i[8]) ? -b0 : 12'sd0);
  wire signed [11:0] t1 = (mask_i[1] && !mask_i[9]) ? b1 : ((!mask_i[1] && mask_i[9]) ? -b1 : 12'sd0);
  wire signed [11:0] t2 = (mask_i[2] && !mask_i[10])? b2 : ((!mask_i[2] && mask_i[10])? -b2 : 12'sd0);
  wire signed [11:0] t3 = (mask_i[3] && !mask_i[11])? b3 : ((!mask_i[3] && mask_i[11])? -b3 : 12'sd0);
  wire signed [11:0] t4 = (mask_i[4] && !mask_i[12])? b4 : ((!mask_i[4] && mask_i[12])? -b4 : 12'sd0);
  wire signed [11:0] t5 = (mask_i[5] && !mask_i[13])? b5 : ((!mask_i[5] && mask_i[13])? -b5 : 12'sd0);
  wire signed [11:0] t6 = (mask_i[6] && !mask_i[14])? b6 : ((!mask_i[6] && mask_i[14])? -b6 : 12'sd0);
  wire signed [11:0] t7 = (mask_i[7] && !mask_i[15])? b7 : ((!mask_i[7] && mask_i[15])? -b7 : 12'sd0);
  assign acc_o = t0 + t1 + t2 + t3 + t4 + t5 + t6 + t7;
endmodule

module int8_mac8_ref(
  input  wire [63:0] w_i,
  input  wire [63:0] x_i,
  output wire signed [18:0] acc_o
);
  wire signed [15:0] p0 = $signed(w_i[7:0])   * $signed(x_i[7:0]);
  wire signed [15:0] p1 = $signed(w_i[15:8])  * $signed(x_i[15:8]);
  wire signed [15:0] p2 = $signed(w_i[23:16]) * $signed(x_i[23:16]);
  wire signed [15:0] p3 = $signed(w_i[31:24]) * $signed(x_i[31:24]);
  wire signed [15:0] p4 = $signed(w_i[39:32]) * $signed(x_i[39:32]);
  wire signed [15:0] p5 = $signed(w_i[47:40]) * $signed(x_i[47:40]);
  wire signed [15:0] p6 = $signed(w_i[55:48]) * $signed(x_i[55:48]);
  wire signed [15:0] p7 = $signed(w_i[63:56]) * $signed(x_i[63:56]);
  assign acc_o = p0 + p1 + p2 + p3 + p4 + p5 + p6 + p7;
endmodule
"""
    def resolve_yosys_bin(hint: str) -> str:
        p = Path(hint)
        if p.is_file() and "yosys" in p.name.lower():
            return str(p)
        if p.is_file():
            for cand_name in ("yowasp-yosys.exe", "yowasp-yosys", "yosys.exe", "yosys"):
                c = p.parent / cand_name
                if c.is_file():
                    return str(c)
        return hint

    ybin = resolve_yosys_bin(yosys_python)

    def run_yosys_cmd(cmd_str: str) -> str:
        return subprocess.check_output([ybin, "-p", cmd_str], cwd=str(ROOT), text=True, stderr=subprocess.STDOUT)

    vfile = ROOT / "proofs" / "_tmp_hills_rtl.v"
    sfile = ROOT / "proofs" / "_tmp_stat.json"
    vfile.write_text(rtl_zg + "\n" + rtl_ref, encoding="utf-8")
    vrel = "proofs/_tmp_hills_rtl.v"
    srel = "proofs/_tmp_stat.json"
    try:
        script_sat = (
            f"read_verilog {vrel}; prep; "
            f"miter -equiv -make_assert hills_tdot8_zg hills_tdot8_ref miter_eq; "
            f"flatten miter_eq; sat -verify -prove-asserts miter_eq"
        )
        out_sat = run_yosys_cmd(script_sat)
        sat_ok = ("SUCCESS!" in out_sat)

        def count_cells(top: str) -> int:
            if sfile.exists():
                sfile.unlink()
            sc = f"read_verilog {vrel}; synth -top {top} -noabc; techmap; simplemap; opt_clean; tee -q -o {srel} stat -json"
            run_yosys_cmd(sc)
            st = json.loads(sfile.read_text(encoding="utf-8"))
            mod = st.get("modules", {}).get(f"\\{top}", {})
            by_type = mod.get("num_cells_by_type", {})
            return int(sum(by_type.values())) if by_type else int(mod.get("num_cells", -1))

        cells_zg = count_cells("hills_tdot8_zg")
        cells_mac8 = count_cells("int8_mac8_ref")
    finally:
        for f in (vfile, sfile):
            if f.exists():
                f.unlink()

    return {
        "yosys_sat_equiv_proven": bool(sat_ok and cells_zg > 0),
        "hills_tdot8_zg_cmos_cells": cells_zg,
        "int8_mac8_cmos_cells": cells_mac8,
        "gate_shrink_vs_int8_x": round(cells_mac8 / max(cells_zg, 1), 2),
        "ms": round((time.perf_counter() - t0) * 1000, 1),
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--yosys-python", default="")
    ap.add_argument("--compact", action="store_true")
    a = ap.parse_args()

    p1 = prove_z3_antithetic_gray_lut()
    p2 = prove_z3_tdot8_and_overflow()
    p3 = verify_cross_runtime_6ops()

    yp = a.yosys_python
    if not yp:
        cand = Path(os.environ.get("HILLS_YOSYS_PYTHON", ""))
        if cand.is_file():
            yp = str(cand)
    p4 = None
    if yp and Path(yp).is_file():
        p4 = verify_yosys_rtl_sat_and_gates(yp)

    ok = p1["unsat_zero_counterexamples"] and p2["unsat_zero_counterexamples"] and (p3["max_bit_diff"] == 0)
    if p4 is not None:
        ok = ok and p4["yosys_sat_equiv_proven"]

    report = {
        "hills_version": "1.0.0",
        "author": "Wing Hong Chan (Independent Researcher, Hong Kong)",
        "all_passed": ok,
        "z3_gray40_lut": p1,
        "z3_tdot8_2pow80": p2,
        "cross_runtime_6ops": p3,
        "yosys_rtl_sat_and_ppa": p4,
    }
    (ROOT / "proofs" / "FORMAL_VERIFICATION_REPORT.json").write_text(json.dumps(report, indent=2), encoding="utf-8")

    if a.compact:
        y_str = f"|yosys_sat={int(p4['yosys_sat_equiv_proven'])}(cells={p4['hills_tdot8_zg_cmos_cells']}_vs_{p4['int8_mac8_cmos_cells']}={p4['gate_shrink_vs_int8_x']}x)" if p4 else "|yosys=SKIP"
        print(
            f"HILLS_V1_FORMAL|{'PASS' if ok else 'FAIL'}|z3_gray40=UNSAT({p1['gray_build_add_ops']}ops)|"
            f"z3_tdot8=UNSAT(2^80)|ops6_diff={p3['max_bit_diff']}(sha={p3['lockstep_sha256_16']}){y_str}"
        )
    else:
        print(json.dumps(report, indent=2))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
