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
    v, l, h = i32(x), i32(lo), i32(hi)
    return l if v < l else (h if v > h else v)


def sanitize_host_i32(val: object, name: str = "arg", *, null_as: int | None = None) -> int:
    """Strict Host I/O Boundary Guard (`v5.5.0`): rejects None/SQL NULL/R NA/bool/float/NaN/out-of-range ints."""
    if val is None or val in ("NA", "NULL"):
        if null_as is not None:
            return sanitize_host_i32(null_as, name)
        raise TypeError(f"HILLS_HOST_IO_ERR: '{name}' received None/NULL/NA; clean SQL NULL or pass null_as")
    if isinstance(val, bool):
        raise TypeError(f"HILLS_HOST_IO_ERR: '{name}' received bool; pass explicit int 0 or 1")
    if isinstance(val, str):
        s = val.strip()
        if not s or not (s.isdigit() or (s[0] == "-" and s[1:].isdigit())):
            raise TypeError(f"HILLS_HOST_IO_ERR: '{name}'={val!r} is not a clean base-10 integer string")
        iv = int(s, 10)
    elif isinstance(val, int):
        iv = int(val)
    else:
        raise TypeError(f"HILLS_HOST_IO_ERR: '{name}'={val!r} must be an exact int (got {type(val).__name__})")
    if iv < -2147483648 or iv > 2147483647:
        raise OverflowError(f"HILLS_HOST_IO_ERR: '{name}'={iv} overflows signed 32-bit range [-2147483648, 2147483647]")
    return iv


def det_rand32(seed: int, tick: int) -> int:
    """Stateless Counter-Based Deterministic 32-Bit Bijective PRNG (`v5.5.0`, matches JS `detRand32`)."""
    def h32(u: int) -> int:
        u = (u ^ (u >> 16)) & 0xFFFFFFFF
        u = (u * 0x85EBCA6B) & 0xFFFFFFFF
        u = (u ^ (u >> 13)) & 0xFFFFFFFF
        u = (u * 0xC2B2AE35) & 0xFFFFFFFF
        return (u ^ (u >> 16)) & 0xFFFFFFFF

    s = sanitize_host_i32(seed, "seed") & 0xFFFFFFFF
    t = sanitize_host_i32(tick, "tick") & 0xFFFFFFFF
    return i32(h32((s ^ h32((t ^ 0x9E3779B9) & 0xFFFFFFFF)) & 0xFFFFFFFF))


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
    if diff_q4 <= 0:
        return 65536
    if diff_q4 >= 256:
        return 0
    d = int(diff_q4)
    return EXP2_NEG_FRAC16_Q16[d & 15] >> (d >> 4)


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
    z_gate = [clamp_i32((clamp_i32(z_raw[i], -256, 256) << 9) + 32768, 0, 65536) for i in range(dh)]
    gated = list(x_i8)
    for i in range(dh):
        r_gate = clamp_i32((clamp_i32(r_raw[i], -256, 256) << 9) + 32768, 0, 65536)
        gated.append(clamp_i32((h_i8[i] * r_gate) >> 16, -127, 127))
    cand_raw = tiled_gemv_gray(gated, wh)
    out = []
    for i in range(dh):
        cand_q16 = clamp_i32(clamp_i32(cand_raw[i], -256, 256) << 9, -65536, 65536)
        out.append(i32(q16_mul(65536 - z_gate[i], h_prev_q16[i]) + q16_mul(z_gate[i], cand_q16)))
    return out


# ---------------------------------------------------------------------------
# HILLS v3.2.0 — Python Reference Mirror of Four-Stage Lossless Acceleration
# ---------------------------------------------------------------------------

def argmax_deterministic_i32(logits: list[int]) -> int:
    best_idx = 0
    best_val = i32(logits[0])
    for idx in range(1, len(logits)):
        v = i32(logits[idx])
        if v > best_val:
            best_val = v
            best_idx = idx
    return best_idx


def pack_ternary_block_sparse_gray(weights_2d: list[list[int]], block_rows: int = 32) -> dict:
    rows = len(weights_2d)
    cols = len(weights_2d[0]) if rows else 0
    assert cols % 4 == 0
    ng = cols // 4
    group_ptr = [0] * (ng + 1)
    tile_row_base: list[int] = []
    tile_row_len: list[int] = []
    tile_sym_off: list[int] = []
    nz_syms: list[int] = []
    t_idx = 0
    for g in range(ng):
        group_ptr[g] = t_idx
        b = g * 4
        for r_base in range(0, rows, block_rows):
            ln = min(block_rows, rows - r_base)
            loc = []
            any_nz = False
            for i in range(ln):
                row = weights_2d[r_base + i]
                c = (row[b] + 1) + (row[b + 1] + 1) * 3 + (row[b + 2] + 1) * 9 + (row[b + 3] + 1) * 27
                s = CODE81_TO_SYM[c]
                loc.append(s)
                if s != 0:
                    any_nz = True
            if any_nz:
                tile_row_base.append(r_base)
                tile_row_len.append(ln)
                tile_sym_off.append(len(nz_syms))
                nz_syms.extend(loc)
                t_idx += 1
    group_ptr[ng] = t_idx
    return {
        "rows": rows,
        "cols": cols,
        "groups4": ng,
        "block_rows": block_rows,
        "nnz_tiles": t_idx,
        "group_ptr": group_ptr,
        "tile_row_base": tile_row_base,
        "tile_row_len": tile_row_len,
        "tile_sym_off": tile_sym_off,
        "nz_syms": nz_syms,
    }


def tiled_gemm_block_sparse_batch_k(
    batch_acts: list[list[int]], bs_packed: dict, bias_int32: list[int] | None = None
) -> list[list[int]]:
    rows, ng = bs_packed["rows"], bs_packed["groups4"]
    k_cnt = len(batch_acts)
    out = [[i32(bias_int32[r]) for r in range(rows)] if bias_int32 else [0] * rows for _ in range(k_cnt)]
    g_ptr = bs_packed["group_ptr"]
    r_bases = bs_packed["tile_row_base"]
    r_lens = bs_packed["tile_row_len"]
    s_offs = bs_packed["tile_sym_off"]
    nz_syms = bs_packed["nz_syms"]

    for g in range(ng):
        t0, t1 = g_ptr[g], g_ptr[g + 1]
        if t0 == t1:
            continue
        b = g * 4
        tiles = []
        any_act = False
        for k in range(k_cnt):
            ak = batch_acts[k]
            a0, a1, a2, a3 = ak[b], ak[b + 1], ak[b + 2], ak[b + 3]
            if (a0 | a1 | a2 | a3) == 0:
                tiles.append([0] * 81)
            else:
                any_act = True
                tiles.append(fill_tile_162b(a0, a1, a2, a3))
        if not any_act:
            continue
        for t in range(t0, t1):
            rb = r_bases[t]
            ln = r_lens[t]
            so = s_offs[t]
            for i in range(ln):
                sym = nz_syms[so + i]
                if sym == 0:
                    continue
                r = rb + i
                for k in range(k_cnt):
                    out[k][r] = i32(out[k][r] + tiles[k][sym])
    return out


def generate_lossless_autoregressive_py(
    initial_token: int,
    steps: int,
    bs_packed: dict,
    bias_int32: list[int] | None,
    build_act_fn,
    draft_fn,
    window_k: int = 8,
    enable_memo: bool = True,
) -> list[int]:
    emitted: list[int] = []
    memo: dict[tuple[int, ...], int] = {}
    prev_tok = initial_token
    cursor = 0
    while cursor < steps:
        act0 = build_act_fn(prev_tok, cursor)
        key0 = tuple(act0)
        if enable_memo and key0 in memo:
            gold = memo[key0]
            emitted.append(gold)
            prev_tok = gold
            cursor += 1
            continue
        cur_k = min(window_k, steps - cursor)
        batch_acts = []
        draft_toks = []
        sim_prev = prev_tok
        for k in range(cur_k):
            ak = build_act_fn(sim_prev, cursor + k)
            batch_acts.append(ak)
            dt = draft_fn(sim_prev, cursor + k)
            draft_toks.append(dt)
            sim_prev = dt
        batch_logits = tiled_gemm_block_sparse_batch_k(batch_acts, bs_packed, bias_int32)
        for k in range(cur_k):
            gold = argmax_deterministic_i32(batch_logits[k])
            if enable_memo:
                memo[tuple(batch_acts[k])] = gold
            emitted.append(gold)
            prev_tok = gold
            cursor += 1
            if k < cur_k - 1 and gold != draft_toks[k]:
                break
    return emitted
