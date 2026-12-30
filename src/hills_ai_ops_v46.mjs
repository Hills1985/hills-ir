/**
 * HILLS v4.6.0 — Formally Specified Integer AI Operators (softmax / RMSNorm / causal attention)
 * Author: Wing Hong Chan (Hong Kong, ORCID: 0009-0005-6666-8470)
 * License: MIT
 *
 * All operators use integers only (no floating point at runtime). The same specification is
 * implemented in src/hills_ai_ops.py (Python) and src/hills_ai_ops_v46.c (ANSI C99), and checked
 * for 0-bit agreement by proofs/verify_ai_ops_v46.py.
 *
 * Exact semantics (all divisions are floor divisions unless stated):
 *   EXP2_FRAC_Q15[f] = round_half_up(32768 * 2^(-f/16)),  f = 0..15
 *   exp2NegQ4(d)     = d > 255 ? 0 : EXP2_FRAC_Q15[d & 15] >> (d >> 4)          (d >= 0, Q4 log2 units)
 *   softmaxIntQ15(x, s):  m = max(x);  d_i = min(256, floor((m - x_i) / 2^s));  e_i = exp2NegQ4(d_i)
 *                         S = sum(e_i);  p_i = floor(e_i * 32768 / S)
 *   rmsNormInt8(x, g):    m = floor(sum(x_i^2) / n);  r = isqrt(m + 1)
 *                         y_i = clamp(divRoundAway(x_i * g_i * 32, r * 65536), -127, 127)
 *   causalAttentionInt8(q, K, V, t, s):
 *                         score_j = sum_c q_c * K[j][c]   for j = 0..t only (causal mask)
 *                         p = softmaxIntQ15(score, s)
 *                         o_c = clamp(floor((sum_j p_j * V[j][c] + 16384) / 32768), -127, 127)
 */

export const EXP2_FRAC_Q15 = Object.freeze([
  32768, 31379, 30048, 28774, 27554, 26386, 25268, 24196,
  23170, 22188, 21247, 20347, 19484, 18658, 17867, 17109,
]);

export const AI_OPS_LIMITS = Object.freeze({
  maxSoftmaxLen: 65536,
  maxAbsLogit: 2 ** 30,
  maxRmsLen: 65536,
  maxAbsGammaQ16: 2 ** 24,
  maxAttentionDim: 4096,
  maxSeqLen: 65536,
});

function assertInt(v, lo, hi, label) {
  if (!Number.isInteger(v) || v < lo || v > hi) {
    throw new RangeError(`${label}=${v} must be an integer in [${lo}, ${hi}]`);
  }
}

export function floorDiv(a, b) {
  return Math.floor(a / b);
}

/** Round half away from zero for integer a and positive integer b. */
export function divRoundAway(a, b) {
  if (b <= 0) throw new RangeError("divRoundAway requires b > 0");
  const q = Math.floor((2 * Math.abs(a) + b) / (2 * b));
  return a < 0 ? -q : q;
}

export function isqrtInt(n) {
  if (!Number.isInteger(n) || n < 0) throw new RangeError("isqrtInt requires a non-negative integer");
  if (n < 2) return n;
  let x = n;
  let y = Math.floor((x + 1) / 2);
  while (y < x) {
    x = y;
    y = Math.floor((x + Math.floor(n / x)) / 2);
  }
  return x;
}

export function exp2NegQ4(d) {
  if (d > 255) return 0;
  return EXP2_FRAC_Q15[d & 15] >> (d >> 4);
}

export function softmaxIntQ15(logits, scoreShift = 0) {
  const n = logits.length;
  assertInt(n, 1, AI_OPS_LIMITS.maxSoftmaxLen, "softmax length");
  assertInt(scoreShift, 0, 30, "scoreShift");
  let m = -Infinity;
  for (let i = 0; i < n; i++) {
    assertInt(logits[i], -AI_OPS_LIMITS.maxAbsLogit, AI_OPS_LIMITS.maxAbsLogit, `logit[${i}]`);
    if (logits[i] > m) m = logits[i];
  }
  const div = 2 ** scoreShift;
  const e = new Array(n);
  let S = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.min(256, Math.floor((m - logits[i]) / div));
    e[i] = exp2NegQ4(d);
    S += e[i];
  }
  const out = new Int32Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.floor((e[i] * 32768) / S);
  return out;
}

export function rmsNormInt8(x, gammaQ16) {
  const n = x.length;
  assertInt(n, 1, AI_OPS_LIMITS.maxRmsLen, "rmsnorm length");
  if (gammaQ16.length !== n) throw new RangeError("gamma length must match x");
  let ss = 0;
  for (let i = 0; i < n; i++) {
    assertInt(x[i], -127, 127, `x[${i}]`);
    assertInt(gammaQ16[i], -AI_OPS_LIMITS.maxAbsGammaQ16, AI_OPS_LIMITS.maxAbsGammaQ16, `gamma[${i}]`);
    ss += x[i] * x[i];
  }
  const r = isqrtInt(Math.floor(ss / n) + 1);
  const den = r * 65536;
  const out = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    const q = divRoundAway(x[i] * gammaQ16[i] * 32, den);
    out[i] = q > 127 ? 127 : q < -127 ? -127 : q;
  }
  return out;
}

export function causalAttentionInt8(q, kCache, vCache, t, scoreShift = 4) {
  const d = q.length;
  assertInt(d, 1, AI_OPS_LIMITS.maxAttentionDim, "head dim");
  assertInt(t, 0, Math.min(kCache.length, vCache.length) - 1, "position t");
  const scores = new Array(t + 1);
  for (let j = 0; j <= t; j++) {
    const kj = kCache[j];
    let acc = 0;
    for (let c = 0; c < d; c++) acc += q[c] * kj[c];
    scores[j] = acc;
  }
  const p = softmaxIntQ15(scores, scoreShift);
  const out = new Int8Array(d);
  for (let c = 0; c < d; c++) {
    let acc = 0;
    for (let j = 0; j <= t; j++) acc += p[j] * vCache[j][c];
    const o = Math.floor((acc + 16384) / 32768);
    out[c] = o > 127 ? 127 : o < -127 ? -127 : o;
  }
  return out;
}

/** Requantize an integer accumulator to Int8 with floor(acc / 2^shift) and saturation. */
export function requantInt8(acc, shift) {
  const v = Math.floor(acc / 2 ** shift);
  return v > 127 ? 127 : v < -127 ? -127 : v;
}

export function matVecInt(W, x) {
  const out = new Array(W.length);
  for (let r = 0; r < W.length; r++) {
    const row = W[r];
    let acc = 0;
    for (let c = 0; c < x.length; c++) acc += row[c] * x[c];
    out[r] = acc;
  }
  return out;
}

export function argmaxLowestIndex(v) {
  let bi = 0;
  for (let i = 1; i < v.length; i++) if (v[i] > v[bi]) bi = i;
  return bi;
}

export function ropeInt8(x, cosQ15, sinQ15) {
  const n = x.length;
  assertInt(n, 2, AI_OPS_LIMITS.maxAttentionDim, "rope length");
  if ((n & 1) !== 0) throw new RangeError("ropeInt8 requires an even vector length");
  const pairs = n >> 1;
  if (cosQ15.length !== pairs || sinQ15.length !== pairs) {
    throw new RangeError("cosQ15/sinQ15 length must equal x.length / 2");
  }
  const out = new Int8Array(n);
  for (let p = 0; p < pairs; p++) {
    const x0 = x[2 * p];
    const x1 = x[2 * p + 1];
    const c = cosQ15[p];
    const s = sinQ15[p];
    assertInt(x0, -127, 127, `x[${2 * p}]`);
    assertInt(x1, -127, 127, `x[${2 * p + 1}]`);
    assertInt(c, -32768, 32768, `cosQ15[${p}]`);
    assertInt(s, -32768, 32768, `sinQ15[${p}]`);
    const r0 = Math.floor((x0 * c - x1 * s + 16384) / 32768);
    const r1 = Math.floor((x0 * s + x1 * c + 16384) / 32768);
    out[2 * p] = r0 > 127 ? 127 : r0 < -127 ? -127 : r0;
    out[2 * p + 1] = r1 > 127 ? 127 : r1 < -127 ? -127 : r1;
  }
  return out;
}

export function sigmoidQ15(x, slopeQ5 = 23) {
  assertInt(x, -127, 127, "sigmoid x");
  assertInt(slopeQ5, 1, 64, "slopeQ5");
  if (x === 0) return 16384;
  const ax = Math.abs(x);
  const d = Math.min(256, Math.floor((ax * slopeQ5 + 16) / 32));
  const e = exp2NegQ4(d);
  const sigPos = divRoundAway(1073741824, 32768 + e);
  return x > 0 ? sigPos : 32768 - sigPos;
}

export function siluScalarInt8(x) {
  const s = sigmoidQ15(x, 23);
  const y = divRoundAway(x * s, 32768);
  return y > 127 ? 127 : y < -127 ? -127 : y;
}

export function geluScalarInt8(x) {
  const s = sigmoidQ15(x, 39);
  const y = divRoundAway(x * s, 32768);
  return y > 127 ? 127 : y < -127 ? -127 : y;
}

export function siluInt8(vec) {
  const n = vec.length;
  assertInt(n, 1, AI_OPS_LIMITS.maxRmsLen, "silu length");
  const out = new Int8Array(n);
  for (let i = 0; i < n; i++) out[i] = siluScalarInt8(vec[i]);
  return out;
}

export function geluInt8(vec) {
  const n = vec.length;
  assertInt(n, 1, AI_OPS_LIMITS.maxRmsLen, "gelu length");
  const out = new Int8Array(n);
  for (let i = 0; i < n; i++) out[i] = geluScalarInt8(vec[i]);
  return out;
}

export function sampleExactTopKTopP(logits, tempShift = 0, topK = 0, topPQ15 = 32768, u16Seed = 0) {
  const n = logits.length;
  assertInt(n, 1, AI_OPS_LIMITS.maxSoftmaxLen, "sample vocab length");
  const p = softmaxIntQ15(logits, tempShift);
  const kEff = topK <= 0 || topK > n ? n : topK;
  const pCut = topPQ15 < 1 ? 1 : topPQ15 > 32768 ? 32768 : Math.trunc(topPQ15);
  const seed = u16Seed & 0xffff;

  const order = Array.from({ length: n }, (_, idx) => idx);
  order.sort((a, b) => (p[a] !== p[b] ? p[b] - p[a] : a - b));

  const keptIdx = [];
  const keptW = [];
  let cumMass = 0;
  for (let r = 0; r < kEff; r++) {
    const idx = order[r];
    const w = p[idx];
    if (r === 0) {
      const effW = w > 0 ? w : 1;
      keptIdx.push(idx);
      keptW.push(effW);
      cumMass = effW;
    } else {
      if (w <= 0 || cumMass >= pCut) break;
      keptIdx.push(idx);
      keptW.push(w);
      cumMass += w;
    }
  }

  const target = Math.floor((seed * cumMass) / 65536);
  let acc = 0;
  for (let m = 0; m < keptIdx.length; m++) {
    acc += keptW[m];
    if (target < acc) return keptIdx[m];
  }
  return keptIdx[keptIdx.length - 1];
}

/** Deterministic xorshift32 shared by the JS / Python / C mini-transformer references. */
export function makeXorshift32(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s;
  };
}

export function buildMiniTransformer({ seed = 20261228, dim = 32, vocab = 64, layers = 2, maxSeq = 32 } = {}) {
  const rnd = makeXorshift32(seed);
  const mat = (rows, cols) =>
    Array.from({ length: rows }, () => Array.from({ length: cols }, () => (rnd() % 7) - 3));
  const embed = Array.from({ length: vocab }, () => Array.from({ length: dim }, () => (rnd() % 255) - 127));
  const blocks = Array.from({ length: layers }, () => ({
    g1: Array.from({ length: dim }, () => 49152 + (rnd() % 32768)),
    g2: Array.from({ length: dim }, () => 49152 + (rnd() % 32768)),
    wq: mat(dim, dim), wk: mat(dim, dim), wv: mat(dim, dim), wo: mat(dim, dim),
    w1: mat(2 * dim, dim), w2: mat(dim, 2 * dim),
  }));
  const wout = mat(vocab, dim);
  return { dim, vocab, layers, maxSeq, embed, blocks, wout };
}

export function generateMiniTransformer(model, promptTokens, newTokens) {
  const { dim, blocks, wout, embed } = model;
  const kCache = blocks.map(() => []);
  const vCache = blocks.map(() => []);
  const tokens = [...promptTokens];
  const stepDigests = [];
  for (let pos = 0; pos < promptTokens.length + newTokens - 1; pos++) {
    let x = Int8Array.from(embed[tokens[pos]]);
    for (let l = 0; l < blocks.length; l++) {
      const b = blocks[l];
      const a = rmsNormInt8(x, b.g1);
      const qv = matVecInt(b.wq, a).map((v) => requantInt8(v, 6));
      kCache[l].push(matVecInt(b.wk, a).map((v) => requantInt8(v, 6)));
      vCache[l].push(matVecInt(b.wv, a).map((v) => requantInt8(v, 6)));
      const o = causalAttentionInt8(qv, kCache[l], vCache[l], pos, 6);
      const y = matVecInt(b.wo, Array.from(o)).map((v) => requantInt8(v, 6));
      for (let c = 0; c < dim; c++) x[c] = Math.max(-127, Math.min(127, x[c] + y[c]));
      const f = rmsNormInt8(x, b.g2);
      const h = matVecInt(b.w1, Array.from(f)).map((v) => Math.max(0, requantInt8(v, 6)));
      const y2 = matVecInt(b.w2, h).map((v) => requantInt8(v, 7));
      for (let c = 0; c < dim; c++) x[c] = Math.max(-127, Math.min(127, x[c] + y2[c]));
    }
    const logits = matVecInt(wout, Array.from(x));
    let digest = 0;
    for (let c = 0; c < dim; c++) digest = ((digest * 31) + x[c] + 128) % 1000000007;
    stepDigests.push(digest);
    if (pos >= promptTokens.length - 1) tokens.push(argmaxLowestIndex(logits));
  }
  return { tokens, stepDigests };
}
