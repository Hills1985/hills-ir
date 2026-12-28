"""
HILLS v1.0 — Independent Python 3 Reference Implementation
Author: Wing Hong Chan (Independent Researcher, Hong Kong)
License: MIT

Bit-exact mirror of `src/hills_core.mjs` used to verify `max_bit_diff == 0`
across runtimes for all fixed-point primitives, `tdot8`, Antithetic Gray-Delta
GEMV, Conv2D, Integer RMSNorm, Piecewise SiLU, Integer Attention, and Integer GRU.
"""
from __future__ import annotations

EXP2_NEG_FRAC16_Q16 = [
    65536, 62757, 60097, 57549, 55109, 52773, 50535, 48393,
    46341, 44376, 42495, 40693, 38968, 37316, 35734, 34219,
]


def i32(x: int) -> int:
    x &= 0xFFFFFFFF
    return x - 0x100000000 if (x & 0x80000000) else x


def clamp_i32(x: int, lo: int, hi: int) -> int:
    v = i32(x)
    return lo if v < lo else (hi if v > hi else v)


def q16_mul(a: int, b: int) -> int:
    return i32((i32(a) * i32(b)) >> 16)


def isqrt64(n: int) -> int:
    if n <= 0:
        return 0
    x = n
    y = (x + 1) >> 1
    while y < x:
        x = y
        y = (x + n // x) >> 1
    return x


def unpack_s8(word32: int, byte_idx: int) -> int:
    b = (word32 >> (byte_idx * 8)) & 0xFF
    return b - 256 if (b & 0x80) else b


def tdot8(mask16: int, in_lo32: int, in_hi32: int) -> int:
    pos = mask16 & 0xFF
    neg = (mask16 >> 8) & 0xFF
    acc = 0
    for k in range(8):
        x = unpack_s8(in_lo32, k) if k < 4 else unpack_s8(in_hi32, k - 4)
        p = (pos >> k) & 1
        n = (neg >> k) & 1
        if p ^ n:
            acc = i32(acc + (-x if n else x))
    return acc


def build_gray40_schedule():
    canon40 = []
    for c in range(81):
        t = [(c % 3) - 1, ((c // 3) % 3) - 1, ((c // 9) % 3) - 1, ((c // 27) % 3) - 1]
        fnz = next((x for x in t if x != 0), 0)
        if fnz == 1:
            canon40.append(t)
    order = []
    used = [False] * 40
    cur = [0, 0, 0, 0]
    add_ops = 0
    for step in range(40):
        best, best_d = -1, 99
        for idx, cand in enumerate(canon40):
            if used[idx]:
                continue
            d = sum(abs(cand[k] - cur[k]) for k in range(4))
            if d < best_d:
                best_d, best = d, idx
        used[best] = True
        nxt = canon40[best]
        deltas = [nxt[k] - cur[k] for k in range(4)]
        add_ops += sum(abs(x) for x in deltas)
        order.append((step + 1, nxt, deltas))
        cur = nxt
    code_to_sym = [0] * 81
    for c in range(81):
        t = [(c % 3) - 1, ((c // 3) % 3) - 1, ((c // 9) % 3) - 1, ((c // 27) % 3) - 1]
        fnz = next((x for x in t if x != 0), 0)
        if fnz == 0:
            code_to_sym[c] = 0
            continue
        can = [x * fnz for x in t]
        pos_idx = next(o[0] for o in order if o[1] == can)
        code_to_sym[c] = pos_idx if fnz > 0 else (40 + pos_idx)
    return order, add_ops, code_to_sym


GRAY_ORDER, GRAY_ADD_OPS, CODE81_TO_SYM = build_gray40_schedule()


def fill_tile_162b(a0: int, a1: int, a2: int, a3: int) -> list[int]:
    b = [0] * 81
    acts = (a0, a1, a2, a3)
    v = 0
    for idx, _, deltas in GRAY_ORDER:
        for k in range(4):
            v += deltas[k] * acts[k]
        b[idx] = v
        b[idx + 40] = -v
    return b


def pack_ternary_matrix_gray(weights_2d: list[list[int]]) -> dict:
    rows = len(weights_2d)
    cols = len(weights_2d[0]) if rows else 0
    assert cols % 4 == 0
    ng = cols // 4
    data = [0] * (ng * rows)
    for r in range(rows):
        row = weights_2d[r]
        for g in range(ng):
            b = g * 4
            c = (row[b] + 1) + (row[b + 1] + 1) * 3 + (row[b + 2] + 1) * 9 + (row[b + 3] + 1) * 27
            data[g * rows + r] = CODE81_TO_SYM[c]
    return {"rows": rows, "cols": cols, "groups4": ng, "data": data}


def tiled_gemv_gray(acts_int8: list[int], packed: dict, bias_int32: list[int] | None = None) -> list[int]:
    rows, ng, data = packed["rows"], packed["groups4"], packed["data"]
    out = [i32(bias_int32[r]) for r in range(rows)] if bias_int32 else [0] * rows
    for g in range(ng):
        b = g * 4
        a0, a1, a2, a3 = acts_int8[b], acts_int8[b + 1], acts_int8[b + 2], acts_int8[b + 3]
        if (a0 | a1 | a2 | a3) == 0:
            continue
        tile = fill_tile_162b(a0, a1, a2, a3)
        gb = g * rows
        for r in range(rows):
            out[r] = i32(out[r] + tile[data[gb + r]])
    return out


def conv2d_ternary(inp: list[int], in_c: int, in_h: int, in_w: int, kh: int, kw: int,
                   packed_k: dict, bias: list[int] | None = None) -> list[int]:
    oh, ow = in_h - kh + 1, in_w - kw + 1
    plen = in_c * kh * kw
    pad_len = (plen + 3) & ~3
    oc_n = packed_k["rows"]
    out = [0] * (oc_n * oh * ow)
    for y in range(oh):
        for x in range(ow):
            patch = [0] * pad_len
            idx = 0
            for c in range(in_c):
                for ky in range(kh):
                    for kx in range(kw):
                        patch[idx] = inp[(c * in_h + (y + ky)) * in_w + (x + kx)]
                        idx += 1
            col = tiled_gemv_gray(patch, packed_k, bias)
            s_idx = y * ow + x
            for oc in range(oc_n):
                out[oc * oh * ow + s_idx] = col[oc]
    return out


def int_rmsnorm_to_int8(vec_q16: list[int], gamma_q16: list[int], eps_q32: int = 65536) -> list[int]:
    n = len(vec_q16)
    sum_sq = sum(i32(v) * i32(v) for v in vec_q16)
    mean_sq = (sum_sq // n) + eps_q32
    rms_q16 = isqrt64(mean_sq)
    denom = rms_q16 if rms_q16 > 0 else 1
    out = []
    for i in range(n):
        num = i32(vec_q16[i]) * i32(gamma_q16[i]) * 32
        d = denom * 65536
        # C99/JS BigInt truncation toward zero division
        q = -((-num) // d) if num < 0 else (num // d)
        out.append(clamp_i32(q, -127, 127))
    return out


def lut_silu_q16(x_q16: int) -> int:
    x = i32(x_q16)
    four = 4 * 65536
    if x <= -four:
        return 0
    if x >= four:
        return x
    t = (x + four) >> 3
    t2 = i32((t * t) >> 16)
    t3 = i32((t2 * t) >> 16)
    sig = clamp_i32(3 * t2 - 2 * t3, 0, 65536)
    return q16_mul(x, sig)


def exp2_neg_q4_to_q16(diff_q4: int) -> int:
    d = 0 if diff_q4 < 0 else i32(diff_q4)
    sh = d >> 4
    if sh >= 16:
        return 0
    return EXP2_NEG_FRAC16_Q16[d & 15] >> sh


def int_attention_single_head(q_i8: list[int], k_seq: list[list[int]], v_seq: list[list[int]],
                              d_head: int, score_shift: int = 5) -> list[int]:
    scores = []
    for kt in k_seq:
        dot = sum(int(q_i8[i]) * int(kt[i]) for i in range(d_head))
        scores.append(dot >> score_shift)
    mx = max(scores)
    weights = [exp2_neg_q4_to_q16(mx - s) for s in scores]
    denom = sum(weights) or 1
    out = []
    for i in range(d_head):
        num = sum(weights[t] * int(v_seq[t][i]) for t in range(len(k_seq)))
        q = -((-num) // denom) if num < 0 else (num // denom)
        out.append(clamp_i32(q, -32767, 32767))
    return out


def int_gru_cell_q16(x_i8: list[int], h_prev_q16: list[int], wz: dict, wr: dict, wh: dict) -> list[int]:
    dh = len(h_prev_q16)
    h_i8 = [clamp_i32(i32(v) >> 10, -127, 127) for v in h_prev_q16]
    concat = list(x_i8) + h_i8
    z_raw = tiled_gemv_gray(concat, wz)
    r_raw = tiled_gemv_gray(concat, wr)
    z_gate = [clamp_i32((z_raw[i] << 9) + 32768, 0, 65536) for i in range(dh)]
    gated = list(x_i8)
    for i in range(dh):
        r_gate = clamp_i32((r_raw[i] << 9) + 32768, 0, 65536)
        gated.append(clamp_i32((h_i8[i] * r_gate) >> 16, -127, 127))
    cand_raw = tiled_gemv_gray(gated, wh)
    out = []
    for i in range(dh):
        cand_q16 = clamp_i32(cand_raw[i] << 9, -65536, 65536)
        out.append(i32(q16_mul(65536 - z_gate[i], h_prev_q16[i]) + q16_mul(z_gate[i], cand_q16)))
    return out
