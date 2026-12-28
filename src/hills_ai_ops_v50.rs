//! HILLS v5.0.0 — `#![forbid(unsafe_code)]` 100% Safe Rust Reference of the Integer AI ISA.
//! Agrees bit-for-bit (`0-bit` diff) with JS (`hills_ai_ops_v46.mjs`), Python (`hills_ai_ops.py`),
//! ANSI C99 (`hills_ai_ops_v46.c`), and NVIDIA CUDA (`hills_ai_ops_v50.cu`).
//!
//! Author: Wing Hong Chan (Independent Researcher, Hong Kong)
//! License: MIT

#![forbid(unsafe_code)]
#![allow(dead_code)]

pub const HILLS_EXP2_FRAC_Q15: [i32; 16] = [
    32768, 31379, 30048, 28774, 27554, 26386, 25268, 24196,
    23170, 22188, 21247, 20347, 19484, 18658, 17867, 17109,
];

pub fn hills_floor_div(a: i64, b: i64) -> i64 {
    let mut q = a / b;
    if (a % b != 0) && ((a < 0) != (b < 0)) {
        q -= 1;
    }
    q
}

pub fn hills_div_round_away(a: i64, b: i64) -> i64 {
    let aa = if a < 0 { -a } else { a };
    let q = (2 * aa + b) / (2 * b);
    if a < 0 { -q } else { q }
}

pub fn hills_isqrt(n: i64) -> i64 {
    if n < 2 {
        return n;
    }
    let mut x = n;
    let mut y = (x + 1) / 2;
    while y < x {
        x = y;
        y = (x + n / x) / 2;
    }
    x
}

pub fn hills_exp2_neg_q4(d: i64) -> i32 {
    if d > 255 {
        return 0;
    }
    HILLS_EXP2_FRAC_Q15[(d & 15) as usize] >> ((d >> 4) as u32)
}

#[inline]
fn clamp127(v: i64) -> i32 {
    if v > 127 {
        127
    } else if v < -127 {
        -127
    } else {
        v as i32
    }
}

pub fn hills_softmax_int_q15(logits: &[i64], score_shift: u32) -> Vec<i32> {
    let n = logits.len();
    let mut m = logits[0];
    for &v in &logits[1..] {
        if v > m {
            m = v;
        }
    }
    let div: i64 = 1_i64 << score_shift;
    let mut e = vec![0_i32; n];
    let mut s: i64 = 0;
    for i in 0..n {
        let mut d = (m - logits[i]) / div;
        if d > 256 {
            d = 256;
        }
        e[i] = hills_exp2_neg_q4(d);
        s += e[i] as i64;
    }
    e.into_iter().map(|ei| (((ei as i64) * 32768) / s) as i32).collect()
}

pub fn hills_rms_norm_int8(x: &[i32], gamma_q16: &[i32]) -> Vec<i32> {
    let n = x.len();
    let ss: i64 = x.iter().map(|&v| (v as i64) * (v as i64)).sum();
    let r = hills_isqrt(ss / (n as i64) + 1);
    let den = r * 65536;
    (0..n)
        .map(|i| clamp127(hills_div_round_away((x[i] as i64) * (gamma_q16[i] as i64) * 32, den)))
        .collect()
}

pub fn hills_causal_attention_int8(
    q: &[i32],
    k_cache: &[i32],
    v_cache: &[i32],
    d: usize,
    t: usize,
    score_shift: u32,
) -> Vec<i32> {
    let mut scores = vec![0_i64; t + 1];
    for j in 0..=t {
        let mut acc: i64 = 0;
        for c in 0..d {
            acc += (q[c] as i64) * (k_cache[j * d + c] as i64);
        }
        scores[j] = acc;
    }
    let p = hills_softmax_int_q15(&scores, score_shift);
    let mut out = vec![0_i32; d];
    for c in 0..d {
        let mut acc: i64 = 0;
        for j in 0..=t {
            acc += (p[j] as i64) * (v_cache[j * d + c] as i64);
        }
        out[c] = clamp127(hills_floor_div(acc + 16384, 32768));
    }
    out
}

pub fn hills_rope_int8(x: &[i32], cos_q15: &[i32], sin_q15: &[i32]) -> Vec<i32> {
    let pairs = x.len() / 2;
    let mut out = vec![0_i32; x.len()];
    for p in 0..pairs {
        let x0 = x[2 * p] as i64;
        let x1 = x[2 * p + 1] as i64;
        let c = cos_q15[p] as i64;
        let s = sin_q15[p] as i64;
        out[2 * p] = clamp127(hills_floor_div(x0 * c - x1 * s + 16384, 32768));
        out[2 * p + 1] = clamp127(hills_floor_div(x0 * s + x1 * c + 16384, 32768));
    }
    out
}

pub fn hills_sigmoid_q15(x: i32, slope_q5: i32) -> i32 {
    if x == 0 {
        return 16384;
    }
    let ax = if x < 0 { -(x as i64) } else { x as i64 };
    let mut d = (ax * (slope_q5 as i64) + 16) / 32;
    if d > 256 {
        d = 256;
    }
    let e = hills_exp2_neg_q4(d) as i64;
    let sig_pos = hills_div_round_away(1073741824, 32768 + e) as i32;
    if x > 0 { sig_pos } else { 32768 - sig_pos }
}

pub fn hills_silu_int8(x: &[i32]) -> Vec<i32> {
    x.iter()
        .map(|&v| clamp127(hills_div_round_away((v as i64) * (hills_sigmoid_q15(v, 23) as i64), 32768)))
        .collect()
}

pub fn hills_gelu_int8(x: &[i32]) -> Vec<i32> {
    x.iter()
        .map(|&v| clamp127(hills_div_round_away((v as i64) * (hills_sigmoid_q15(v, 39) as i64), 32768)))
        .collect()
}

pub fn hills_sample_exact_topk_topp(
    logits: &[i64],
    temp_shift: u32,
    top_k: usize,
    top_p_q15: i32,
    u16_seed: u32,
) -> usize {
    let n = logits.len();
    let p = hills_softmax_int_q15(logits, temp_shift);
    let k_eff = if top_k == 0 || top_k > n { n } else { top_k };
    let p_cut = top_p_q15.clamp(1, 32768) as i64;
    let seed = (u16_seed & 0xFFFF) as i64;

    let mut order: Vec<usize> = (0..n).collect();
    order.sort_by(|&a, &b| p[b].cmp(&p[a]).then_with(|| a.cmp(&b)));

    let mut kept_idx = Vec::with_capacity(k_eff);
    let mut kept_w = Vec::with_capacity(k_eff);
    let mut cum_mass: i64 = 0;
    for r in 0..k_eff {
        let idx = order[r];
        let w = p[idx] as i64;
        if r == 0 {
            let eff_w = if w > 0 { w } else { 1 };
            kept_idx.push(idx);
            kept_w.push(eff_w);
            cum_mass = eff_w;
        } else {
            if w <= 0 || cum_mass >= p_cut {
                break;
            }
            kept_idx.push(idx);
            kept_w.push(w);
            cum_mass += w;
        }
    }

    let target = (seed * cum_mass) / 65536;
    let mut acc: i64 = 0;
    for (idx, w) in kept_idx.iter().copied().zip(kept_w.iter().copied()) {
        acc += w;
        if target < acc {
            return idx;
        }
    }
    *kept_idx.last().unwrap_or(&0)
}
