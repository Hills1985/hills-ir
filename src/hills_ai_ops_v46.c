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
