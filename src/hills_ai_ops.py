"""
HILLS v4.6.0 — Python reference of the formally specified integer AI operators.
Must agree bit-for-bit with src/hills_ai_ops_v46.mjs and src/hills_ai_ops_v46.c.

Author: Wing Hong Chan (Independent Researcher, Hong Kong)
License: MIT
"""
from __future__ import annotations

from math import isqrt
from typing import Callable, Sequence

EXP2_FRAC_Q15 = (
    32768, 31379, 30048, 28774, 27554, 26386, 25268, 24196,
    23170, 22188, 21247, 20347, 19484, 18658, 17867, 17109,
)
MAX_ABS_LOGIT = 2**30
MAX_ABS_GAMMA_Q16 = 2**24


def _check(v: int, lo: int, hi: int, label: str) -> None:
    if isinstance(v, bool) or not isinstance(v, int) or v < lo or v > hi:
        raise ValueError(f"{label}={v!r} must be an integer in [{lo}, {hi}]")


def div_round_away(a: int, b: int) -> int:
    if b <= 0:
        raise ValueError("div_round_away requires b > 0")
    q = (2 * abs(a) + b) // (2 * b)
    return -q if a < 0 else q


def exp2_neg_q4(d: int) -> int:
    if d > 255:
        return 0
    return EXP2_FRAC_Q15[d & 15] >> (d >> 4)


def softmax_int_q15(logits: Sequence[int], score_shift: int = 0) -> list[int]:
    n = len(logits)
    _check(n, 1, 65536, "softmax length")
    _check(score_shift, 0, 30, "score_shift")
    for i, v in enumerate(logits):
        _check(v, -MAX_ABS_LOGIT, MAX_ABS_LOGIT, f"logit[{i}]")
    m = max(logits)
    e = [exp2_neg_q4(min(256, (m - v) >> score_shift)) for v in logits]
    s = sum(e)
    return [(ei * 32768) // s for ei in e]


def rms_norm_int8(x: Sequence[int], gamma_q16: Sequence[int]) -> list[int]:
    n = len(x)
    _check(n, 1, 65536, "rmsnorm length")
    if len(gamma_q16) != n:
        raise ValueError("gamma length must match x")
    for i in range(n):
        _check(x[i], -127, 127, f"x[{i}]")
        _check(gamma_q16[i], -MAX_ABS_GAMMA_Q16, MAX_ABS_GAMMA_Q16, f"gamma[{i}]")
    r = isqrt(sum(v * v for v in x) // n + 1)
    den = r * 65536
    return [max(-127, min(127, div_round_away(x[i] * gamma_q16[i] * 32, den))) for i in range(n)]


def causal_attention_int8(q, k_cache, v_cache, t: int, score_shift: int = 4) -> list[int]:
    d = len(q)
    _check(d, 1, 4096, "head dim")
    _check(t, 0, min(len(k_cache), len(v_cache)) - 1, "position t")
    scores = [sum(q[c] * k_cache[j][c] for c in range(d)) for j in range(t + 1)]
    p = softmax_int_q15(scores, score_shift)
    out = []
    for c in range(d):
        acc = sum(p[j] * v_cache[j][c] for j in range(t + 1))
        out.append(max(-127, min(127, (acc + 16384) // 32768)))
    return out


def requant_int8(acc: int, shift: int) -> int:
    return max(-127, min(127, acc >> shift))


def mat_vec_int(w, x) -> list[int]:
    return [sum(row[c] * x[c] for c in range(len(x))) for row in w]


def argmax_lowest_index(v) -> int:
    bi = 0
    for i in range(1, len(v)):
        if v[i] > v[bi]:
            bi = i
    return bi


def rope_int8(x: Sequence[int], cos_q15: Sequence[int], sin_q15: Sequence[int]) -> list[int]:
    n = len(x)
    _check(n, 2, 4096, "rope length")
    if (n & 1) != 0:
        raise ValueError("rope_int8 requires an even vector length")
    pairs = n >> 1
    if len(cos_q15) != pairs or len(sin_q15) != pairs:
        raise ValueError("cos_q15/sin_q15 length must equal len(x) // 2")
    out = [0] * n
    for p in range(pairs):
        x0, x1 = x[2 * p], x[2 * p + 1]
        c, s = cos_q15[p], sin_q15[p]
        _check(x0, -127, 127, f"x[{2*p}]")
        _check(x1, -127, 127, f"x[{2*p+1}]")
        _check(c, -32768, 32768, f"cos_q15[{p}]")
        _check(s, -32768, 32768, f"sin_q15[{p}]")
        r0 = (x0 * c - x1 * s + 16384) // 32768
        r1 = (x0 * s + x1 * c + 16384) // 32768
        out[2 * p] = max(-127, min(127, r0))
        out[2 * p + 1] = max(-127, min(127, r1))
    return out


def sigmoid_q15(x: int, slope_q5: int = 23) -> int:
    _check(x, -127, 127, "sigmoid x")
    _check(slope_q5, 1, 64, "slope_q5")
    if x == 0:
        return 16384
    ax = abs(x)
    d = min(256, (ax * slope_q5 + 16) // 32)
    e = exp2_neg_q4(d)
    sig_pos = div_round_away(1073741824, 32768 + e)
    return sig_pos if x > 0 else 32768 - sig_pos


def silu_scalar_int8(x: int) -> int:
    return max(-127, min(127, div_round_away(x * sigmoid_q15(x, 23), 32768)))


def gelu_scalar_int8(x: int) -> int:
    return max(-127, min(127, div_round_away(x * sigmoid_q15(x, 39), 32768)))


def silu_int8(vec: Sequence[int]) -> list[int]:
    _check(len(vec), 1, 65536, "silu length")
    return [silu_scalar_int8(v) for v in vec]


def gelu_int8(vec: Sequence[int]) -> list[int]:
    _check(len(vec), 1, 65536, "gelu length")
    return [gelu_scalar_int8(v) for v in vec]


def sample_exact_topk_topp(
    logits: Sequence[int],
    temp_shift: int = 0,
    top_k: int = 0,
    top_p_q15: int = 32768,
    u16_seed: int = 0,
) -> int:
    n = len(logits)
    _check(n, 1, 65536, "sample vocab length")
    p = softmax_int_q15(logits, temp_shift)
    k_eff = n if (top_k <= 0 or top_k > n) else top_k
    p_cut = max(1, min(32768, int(top_p_q15)))
    seed = int(u16_seed) & 0xFFFF

    order = sorted(range(n), key=lambda idx: (-p[idx], idx))
    kept_idx: list[int] = []
    kept_w: list[int] = []
    cum_mass = 0
    for r in range(k_eff):
        idx = order[r]
        w = p[idx]
        if r == 0:
            eff_w = w if w > 0 else 1
            kept_idx.append(idx)
            kept_w.append(eff_w)
            cum_mass = eff_w
        else:
            if w <= 0 or cum_mass >= p_cut:
                break
            kept_idx.append(idx)
            kept_w.append(w)
            cum_mass += w

    target = (seed * cum_mass) // 65536
    acc = 0
    for idx, w in zip(kept_idx, kept_w):
        acc += w
        if target < acc:
            return idx
    return kept_idx[-1]


def make_xorshift32(seed: int) -> Callable[[], int]:
    state = [(seed & 0xFFFFFFFF) or 1]

    def nxt() -> int:
        s = state[0]
        s ^= (s << 13) & 0xFFFFFFFF
        s ^= s >> 17
        s ^= (s << 5) & 0xFFFFFFFF
        state[0] = s & 0xFFFFFFFF
        return state[0]

    return nxt


def build_mini_transformer(seed: int = 20261228, dim: int = 32, vocab: int = 64, layers: int = 2, max_seq: int = 32) -> dict:
    rnd = make_xorshift32(seed)

    def mat(rows, cols):
        return [[(rnd() % 7) - 3 for _ in range(cols)] for _ in range(rows)]

    embed = [[(rnd() % 255) - 127 for _ in range(dim)] for _ in range(vocab)]
    blocks = []
    for _ in range(layers):
        g1 = [49152 + (rnd() % 32768) for _ in range(dim)]
        g2 = [49152 + (rnd() % 32768) for _ in range(dim)]
        blocks.append({
            "g1": g1, "g2": g2,
            "wq": mat(dim, dim), "wk": mat(dim, dim), "wv": mat(dim, dim), "wo": mat(dim, dim),
            "w1": mat(2 * dim, dim), "w2": mat(dim, 2 * dim),
        })
    wout = mat(vocab, dim)
    return {"dim": dim, "vocab": vocab, "layers": layers, "max_seq": max_seq, "embed": embed, "blocks": blocks, "wout": wout}


def generate_mini_transformer(model: dict, prompt_tokens, new_tokens: int) -> dict:
    dim, blocks, wout, embed = model["dim"], model["blocks"], model["wout"], model["embed"]
    k_cache = [[] for _ in blocks]
    v_cache = [[] for _ in blocks]
    tokens = list(prompt_tokens)
    digests = []
    for pos in range(len(prompt_tokens) + new_tokens - 1):
        x = list(embed[tokens[pos]])
        for li, b in enumerate(blocks):
            a = rms_norm_int8(x, b["g1"])
            qv = [requant_int8(v, 6) for v in mat_vec_int(b["wq"], a)]
            k_cache[li].append([requant_int8(v, 6) for v in mat_vec_int(b["wk"], a)])
            v_cache[li].append([requant_int8(v, 6) for v in mat_vec_int(b["wv"], a)])
            o = causal_attention_int8(qv, k_cache[li], v_cache[li], pos, 6)
            y = [requant_int8(v, 6) for v in mat_vec_int(b["wo"], o)]
            x = [max(-127, min(127, x[c] + y[c])) for c in range(dim)]
            f = rms_norm_int8(x, b["g2"])
            h = [max(0, requant_int8(v, 6)) for v in mat_vec_int(b["w1"], f)]
            y2 = [requant_int8(v, 7) for v in mat_vec_int(b["w2"], h)]
            x = [max(-127, min(127, x[c] + y2[c])) for c in range(dim)]
        logits = mat_vec_int(wout, x)
        dg = 0
        for c in range(dim):
            dg = (dg * 31 + x[c] + 128) % 1000000007
        digests.append(dg)
        if pos >= len(prompt_tokens) - 1:
            tokens.append(argmax_lowest_index(logits))
    return {"tokens": tokens, "stepDigests": digests}
