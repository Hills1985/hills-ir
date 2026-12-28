/*
 * HILLS v4.6.0 — ANSI C99 reference of the formally specified integer AI operators.
 * Must agree bit-for-bit with src/hills_ai_ops_v46.mjs and src/hills_ai_ops.py.
 * No floating point, no dynamic allocation, no recursion. Signed right shifts on
 * negative values are avoided (floor division helpers are used instead).
 *
 * Author: Wing Hong Chan (Independent Researcher, Hong Kong)
 * License: MIT
 */
#include <stdint.h>

static const int32_t HILLS_EXP2_FRAC_Q15[16] = {
  32768, 31379, 30048, 28774, 27554, 26386, 25268, 24196,
  23170, 22188, 21247, 20347, 19484, 18658, 17867, 17109
};

int64_t hills_floor_div(int64_t a, int64_t b) {
  int64_t q = a / b;
  if ((a % b != 0) && ((a < 0) != (b < 0))) { q -= 1; }
  return q;
}

int64_t hills_div_round_away(int64_t a, int64_t b) {
  int64_t aa = (a < 0) ? -a : a;
  int64_t q = (2 * aa + b) / (2 * b);
  return (a < 0) ? -q : q;
}

int64_t hills_isqrt(int64_t n) {
  int64_t x, y;
  if (n < 2) { return n; }
  x = n;
  y = (x + 1) / 2;
  while (y < x) { x = y; y = (x + n / x) / 2; }
  return x;
}

int32_t hills_exp2_neg_q4(int64_t d) {
  if (d > 255) { return 0; }
  return HILLS_EXP2_FRAC_Q15[d & 15] >> (int32_t)(d >> 4);
}

static int32_t hills_clamp127(int64_t v) {
  return (int32_t)((v > 127) ? 127 : ((v < -127) ? -127 : v));
}

/* e_scratch must hold n entries. */
void hills_softmax_int_q15(const int64_t *logits, int32_t n, int32_t score_shift, int32_t *e_scratch, int32_t *out) {
  int64_t m = logits[0];
  int64_t s = 0;
  int64_t div = ((int64_t)1) << score_shift;
  int32_t i;
  for (i = 1; i < n; i++) { if (logits[i] > m) { m = logits[i]; } }
  for (i = 0; i < n; i++) {
    int64_t d = (m - logits[i]) / div; /* m - logits[i] >= 0, so truncation == floor */
    if (d > 256) { d = 256; }
    e_scratch[i] = hills_exp2_neg_q4(d);
    s += e_scratch[i];
  }
  for (i = 0; i < n; i++) { out[i] = (int32_t)(((int64_t)e_scratch[i] * 32768) / s); }
}

void hills_rms_norm_int8(const int32_t *x, const int32_t *gamma_q16, int32_t n, int32_t *out) {
  int64_t ss = 0, r, den;
  int32_t i;
  for (i = 0; i < n; i++) { ss += (int64_t)x[i] * x[i]; }
  r = hills_isqrt(ss / n + 1);
  den = r * 65536;
  for (i = 0; i < n; i++) {
    out[i] = hills_clamp127(hills_div_round_away((int64_t)x[i] * gamma_q16[i] * 32, den));
  }
}

/* k_cache / v_cache are row-major [rows][d]; scores and e_scratch / p_scratch hold t+1 entries. */
void hills_causal_attention_int8(const int32_t *q, const int32_t *k_cache, const int32_t *v_cache,
                                 int32_t d, int32_t t, int32_t score_shift,
                                 int64_t *scores, int32_t *e_scratch, int32_t *p_scratch, int32_t *out) {
  int32_t j, c;
  for (j = 0; j <= t; j++) {
    int64_t acc = 0;
    for (c = 0; c < d; c++) { acc += (int64_t)q[c] * k_cache[j * d + c]; }
    scores[j] = acc;
  }
  hills_softmax_int_q15(scores, t + 1, score_shift, e_scratch, p_scratch);
  for (c = 0; c < d; c++) {
    int64_t acc = 0;
    for (j = 0; j <= t; j++) { acc += (int64_t)p_scratch[j] * v_cache[j * d + c]; }
    out[c] = hills_clamp127(hills_floor_div(acc + 16384, 32768));
  }
}

void hills_rope_int8(const int32_t *x, const int32_t *cos_q15, const int32_t *sin_q15, int32_t n, int32_t *out) {
  int32_t pairs = n >> 1;
  int32_t p;
  for (p = 0; p < pairs; p++) {
    int64_t x0 = x[2 * p];
    int64_t x1 = x[2 * p + 1];
    int64_t c = cos_q15[p];
    int64_t s = sin_q15[p];
    int64_t r0 = hills_floor_div(x0 * c - x1 * s + 16384, 32768);
    int64_t r1 = hills_floor_div(x0 * s + x1 * c + 16384, 32768);
    out[2 * p] = hills_clamp127(r0);
    out[2 * p + 1] = hills_clamp127(r1);
  }
}

int32_t hills_sigmoid_q15(int32_t x, int32_t slope_q5) {
  int64_t ax, d, e, sig_pos;
  if (x == 0) { return 16384; }
  ax = (x < 0) ? -(int64_t)x : (int64_t)x;
  d = (ax * (int64_t)slope_q5 + 16) / 32;
  if (d > 256) { d = 256; }
  e = hills_exp2_neg_q4(d);
  sig_pos = hills_div_round_away((int64_t)1073741824, (int64_t)32768 + e);
  return (int32_t)((x > 0) ? sig_pos : (32768 - sig_pos));
}

void hills_silu_int8(const int32_t *x, int32_t n, int32_t *out) {
  int32_t i;
  for (i = 0; i < n; i++) {
    int64_t s = hills_sigmoid_q15(x[i], 23);
    out[i] = hills_clamp127(hills_div_round_away((int64_t)x[i] * s, 32768));
  }
}

void hills_gelu_int8(const int32_t *x, int32_t n, int32_t *out) {
  int32_t i;
  for (i = 0; i < n; i++) {
    int64_t s = hills_sigmoid_q15(x[i], 39);
    out[i] = hills_clamp127(hills_div_round_away((int64_t)x[i] * s, 32768));
  }
}

/* Scratch buffers order_scratch, e_scratch, p_scratch must each hold n int32_t elements.
 * Uses deterministic in-place insertion/shell sort with total order (-p[idx], idx): 0 malloc, 0 qsort UB. */
int32_t hills_sample_exact_topk_topp(const int64_t *logits, int32_t n, int32_t temp_shift,
                                     int32_t top_k, int32_t top_p_q15, int32_t u16_seed,
                                     int32_t *e_scratch, int32_t *p_scratch, int32_t *order_scratch) {
  int32_t k_eff = (top_k <= 0 || top_k > n) ? n : top_k;
  int32_t p_cut = (top_p_q15 < 1) ? 1 : ((top_p_q15 > 32768) ? 32768 : top_p_q15);
  int64_t seed = (int64_t)(u16_seed & 0xFFFF);
  int32_t i, j, gap, kept_count = 0;
  int64_t cum_mass = 0, target, acc = 0;

  hills_softmax_int_q15(logits, n, temp_shift, e_scratch, p_scratch);
  for (i = 0; i < n; i++) { order_scratch[i] = i; }

  for (gap = n >> 1; gap > 0; gap >>= 1) {
    for (i = gap; i < n; i++) {
      int32_t cur = order_scratch[i];
      int32_t cp = p_scratch[cur];
      j = i;
      while (j >= gap) {
        int32_t prev = order_scratch[j - gap];
        int32_t pp = p_scratch[prev];
        if (pp < cp || (pp == cp && prev > cur)) {
          order_scratch[j] = prev;
          j -= gap;
        } else {
          break;
        }
      }
      order_scratch[j] = cur;
    }
  }

  for (i = 0; i < k_eff; i++) {
    int32_t idx = order_scratch[i];
    int32_t w = p_scratch[idx];
    if (i == 0) {
      int32_t eff_w = (w > 0) ? w : 1;
      e_scratch[0] = eff_w;
      kept_count = 1;
      cum_mass = eff_w;
    } else {
      if (w <= 0 || cum_mass >= p_cut) { break; }
      e_scratch[kept_count] = w;
      kept_count += 1;
      cum_mass += w;
    }
  }

  target = (seed * cum_mass) / 65536;
  for (i = 0; i < kept_count; i++) {
    acc += e_scratch[i];
    if (target < acc) { return order_scratch[i]; }
  }
  return order_scratch[kept_count - 1];
}
