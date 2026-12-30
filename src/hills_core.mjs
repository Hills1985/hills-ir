/**
 * HILLS v1.0 — Hardware-Integrated Lossless Lowering Specification
 * Author: Wing Hong Chan (Hong Kong, ORCID: 0009-0005-6666-8470)
 * License: MIT
 *
 * Four-Layer Anti-Regression Precision Architecture:
 *   Layer 1 (Upstream Training): FP32/BF16 QAT in PyTorch -> exported integer/ternary tensors.
 *   Layer 2 (Spatial & Simulation): Q32.32 (64-bit signed fixed-point, 2^-32 m resolution) & Q16.16.
 *   Layer 3 (Neural Skeleton & Accumulators): Int8/Int16 activations, Int32 lossless accumulators, Q16.16 scales.
 *   Layer 4 (Bulk Linear/Conv Weights): 2-bit / 4-trit Antithetic Gray-Delta ternary weights {-1, 0, +1}
 *            with 162-Byte L1 boundary-minimized tiling, zero-state short-circuiting, and 64-bit sharded offsets.
 */

export const HILLS_VERSION = "6.0.0";
export const UNROLLED_WEIGHT_LIMIT = 4096;

// ---------------------------------------------------------------------------
// 1. Layer 2: Deterministic Fixed-Point Arithmetic (Q16.16 & Q32.32) + isqrt
// ---------------------------------------------------------------------------
export function i32(x) {
  return x | 0;
}

export function clampI32(x, lo, hi) {
  const v = x | 0, l = lo | 0, h = hi | 0;
  return v < l ? l : (v > h ? h : v);
}

export function sanitizeHostI32(val, name = "arg", { nullAs = undefined } = {}) {
  if (val === null || val === undefined || val === "NA" || val === "NULL") {
    if (nullAs !== undefined) return sanitizeHostI32(nullAs, name);
    throw new TypeError(`HILLS_HOST_IO_ERR: '${name}' received null/NA; clean SQL NULL or pass explicit nullAs`);
  }
  if (typeof val === "boolean") {
    throw new TypeError(`HILLS_HOST_IO_ERR: '${name}' received boolean; pass explicit int 0 or 1`);
  }
  if (typeof val === "bigint") {
    if (val < -2147483648n || val > 2147483647n) {
      throw new RangeError(`HILLS_HOST_IO_ERR: '${name}'=${val} overflows signed 32-bit range [-2147483648, 2147483647]`);
    }
    return Number(val) | 0;
  }
  if (typeof val === "string") {
    const s = val.trim();
    if (!/^-?\d+$/.test(s)) {
      throw new TypeError(`HILLS_HOST_IO_ERR: '${name}'='${val}' is not a clean base-10 integer string`);
    }
    return sanitizeHostI32(BigInt(s), name);
  }
  if (typeof val !== "number" || !Number.isFinite(val) || !Number.isInteger(val)) {
    throw new TypeError(`HILLS_HOST_IO_ERR: '${name}'=${String(val)} must be a finite exact integer (no floats/NaN)`);
  }
  if (val < -2147483648 || val > 2147483647) {
    throw new RangeError(`HILLS_HOST_IO_ERR: '${name}'=${val} overflows signed 32-bit range [-2147483648, 2147483647]`);
  }
  return val | 0;
}

export function detRand32(seed, tick) {
  const h32 = (u) => {
    u = (u ^ (u >>> 16)) >>> 0;
    u = Math.imul(u, 0x85ebca6b) >>> 0;
    u = (u ^ (u >>> 13)) >>> 0;
    u = Math.imul(u, 0xc2b2ae35) >>> 0;
    return (u ^ (u >>> 16)) >>> 0;
  };
  const s = sanitizeHostI32(seed, "seed") >>> 0;
  const t = sanitizeHostI32(tick, "tick") >>> 0;
  return h32((s ^ h32((t ^ 0x9e3779b9) >>> 0)) >>> 0) | 0;
}

export function q16Mul(a, b) {
  return Number((BigInt(a | 0) * BigInt(b | 0)) >> 16n) | 0;
}

export function q32FromFloat(x) {
  return BigInt(Math.round(x * 4294967296.0));
}

export function q32Add(a64, b64) {
  return BigInt.asIntN(64, BigInt(a64) + BigInt(b64));
}

export function q32Mul(a64, b64) {
  return BigInt.asIntN(64, (BigInt.asIntN(64, BigInt(a64)) * BigInt.asIntN(64, BigInt(b64))) >> 32n);
}

/** Deterministic integer floor(sqrt(n)) for n >= 0 (64-bit safe via BigInt digit-by-digit). */
export function isqrt64(nBig) {
  let n = BigInt(nBig);
  if (n <= 0n) return 0n;
  let x = n;
  let y = (x + 1n) >> 1n;
  while (y < x) {
    x = y;
    y = (x + n / x) >> 1n;
  }
  return x;
}

// ---------------------------------------------------------------------------
// 2. Layer 4A: Micro-Kernel `tdot8` (8-Lane Ternary x Int8) & Verilog-2005 RTL
// ---------------------------------------------------------------------------
export function packInt8x4(b0, b1, b2, b3) {
  return ((b0 & 0xff) | ((b1 & 0xff) << 8) | ((b2 & 0xff) << 16) | ((b3 & 0xff) << 24)) | 0;
}

export function unpackS8(word32, byteIdx) {
  return ((word32 >> (byteIdx * 8)) << 24) >> 24;
}

export function packTernary8Mask16(trits8) {
  let pos = 0, neg = 0;
  for (let k = 0; k < 8; k++) {
    const w = trits8[k] || 0;
    if (w > 0) pos |= (1 << k);
    else if (w < 0) neg |= (1 << k);
  }
  return ((neg << 8) | pos) & 0xffff;
}

export function tdot8(mask16, inLo32, inHi32) {
  const pos = mask16 & 0xff;
  const neg = (mask16 >>> 8) & 0xff;
  let acc = 0;
  for (let k = 0; k < 8; k++) {
    const x = k < 4 ? unpackS8(inLo32, k) : unpackS8(inHi32, k - 4);
    const p = (pos >>> k) & 1;
    const n = (neg >>> k) & 1;
    // Canonical valid encodings: (p=1,n=0)->+x, (p=0,n=1)->-x, (p=0,n=0) or (p=1,n=1)->0
    if (p ^ n) acc = (acc + (n ? -x : x)) | 0;
  }
  return acc | 0;
}

/**
 * Emits synthesizable Verilog-2005 for 8-lane ternary dot-product with
 * Operand-Isolated Zero-Toggle Gating (when lane weight == 0, lane input is masked to 0
 * before the adder tree, eliminating unnecessary downstream bit transitions).
 */
export function emitTdot8ZeroGatedVerilog(moduleName = "hills_tdot8_zg") {
  const lines = [
    `module ${moduleName}(`,
    `  input  wire [15:0] mask_i,`,
    `  input  wire [31:0] lo_i,`,
    `  input  wire [31:0] hi_i,`,
    `  output wire signed [11:0] acc_o`,
    `);`,
    `  wire [7:0] pos = mask_i[7:0];`,
    `  wire [7:0] neg = mask_i[15:8];`,
    `  wire [63:0] bus = {hi_i, lo_i};`,
  ];
  for (let k = 0; k < 8; k++) {
    const hi = k * 8 + 7, lo = k * 8;
    lines.push(`  wire act_${k} = pos[${k}] ^ neg[${k}];`);
    lines.push(`  wire signed [7:0] x_${k} = act_${k} ? $signed(bus[${hi}:${lo}]) : 8'sd0;`);
    lines.push(`  wire signed [8:0] term_${k} = neg[${k}] && act_${k} ? -$signed({x_${k}[7], x_${k}}) : $signed({x_${k}[7], x_${k}});`);
  }
  lines.push(`  wire signed [9:0] s01 = term_0 + term_1;`);
  lines.push(`  wire signed [9:0] s23 = term_2 + term_3;`);
  lines.push(`  wire signed [9:0] s45 = term_4 + term_5;`);
  lines.push(`  wire signed [9:0] s67 = term_6 + term_7;`);
  lines.push(`  wire signed [10:0] q0 = s01 + s23;`);
  lines.push(`  wire signed [10:0] q1 = s45 + s67;`);
  lines.push(`  assign acc_o = q0 + q1;`);
  lines.push(`endmodule`);
  return lines.join("\n") + "\n";
}

// ---------------------------------------------------------------------------
// 3. Layer 4B: Antithetic Gray-Delta 40-State Schedule + 64-Bit Sharded Tiling
// ---------------------------------------------------------------------------
function buildGray40Schedule() {
  const canon40 = [];
  for (let c = 0; c < 81; c++) {
    const t = [(c % 3) - 1, (((c / 3) | 0) % 3) - 1, (((c / 9) | 0) % 3) - 1, (((c / 27) | 0) % 3) - 1];
    const fnz = t.find((x) => x !== 0);
    if (fnz === 1) canon40.push(t);
  }
  const order = [];
  const used = new Array(40).fill(false);
  let cur = [0, 0, 0, 0];
  let addOps = 0;
  for (let step = 0; step < 40; step++) {
    let best = -1, bestDist = 99;
    for (let i = 0; i < 40; i++) {
      if (used[i]) continue;
      let d = 0;
      for (let k = 0; k < 4; k++) d += Math.abs(canon40[i][k] - cur[k]);
      if (d < bestDist) { bestDist = d; best = i; }
    }
    used[best] = true;
    const next = canon40[best];
    const deltas = [next[0] - cur[0], next[1] - cur[1], next[2] - cur[2], next[3] - cur[3]];
    for (let k = 0; k < 4; k++) addOps += Math.abs(deltas[k]);
    order.push({ idx: step + 1, trits: next, deltas });
    cur = next;
  }
  const code81ToSym = new Uint8Array(81);
  for (let c = 0; c < 81; c++) {
    const t = [(c % 3) - 1, (((c / 3) | 0) % 3) - 1, (((c / 9) | 0) % 3) - 1, (((c / 27) | 0) % 3) - 1];
    const fnz = t.find((x) => x !== 0);
    if (!fnz) { code81ToSym[c] = 0; continue; }
    const can = t.map((x) => x * fnz);
    const idx = order.findIndex((o) => o.trits[0] === can[0] && o.trits[1] === can[1] && o.trits[2] === can[2] && o.trits[3] === can[3]) + 1;
    code81ToSym[c] = fnz > 0 ? idx : (40 + idx);
  }
  const body = ["let v = 0; b[0] = 0;"];
  for (const o of order) {
    const terms = [];
    for (let k = 0; k < 4; k++) {
      const d = o.deltas[k];
      if (d === 1) terms.push(`+ a${k}`);
      else if (d === -1) terms.push(`- a${k}`);
      else if (d === 2) terms.push(`+ (a${k} << 1)`);
      else if (d === -2) terms.push(`- (a${k} << 1)`);
    }
    body.push(`v = v ${terms.join(" ")}; b[${o.idx}] = v; b[${o.idx + 40}] = -v;`);
  }
  return { order, addOps, code81ToSym, fillTile162B: new Function("b", "a0", "a1", "a2", "a3", body.join("\n")) };
}

export const HILLS_GRAY40 = buildGray40Schedule();

export function createShardDescriptor64({ shardId = 0, expertId = 0, byteOffset64 = 0n, rows, cols }) {
  if (cols % 4 !== 0) throw new Error(`HILLS_ALIGN_ERR: cols(${cols}) must be a multiple of 4`);
  const groups4 = cols >>> 2;
  return {
    shardId: shardId >>> 0,
    expertId: expertId >>> 0,
    byteOffset64: BigInt(byteOffset64),
    byteLength64: BigInt(rows) * BigInt(groups4),
    rows,
    cols,
    groups4,
  };
}

export function packTernaryMatrixGray(weights2D, meta = {}) {
  const rows = weights2D.length;
  const cols = rows > 0 ? weights2D[0].length : 0;
  const descriptor64 = createShardDescriptor64({ ...meta, rows, cols });
  const groups4 = descriptor64.groups4;
  const data = new Uint8Array(groups4 * rows);
  const map = HILLS_GRAY40.code81ToSym;
  for (let r = 0; r < rows; r++) {
    const row = weights2D[r];
    for (let g = 0; g < groups4; g++) {
      const b = g << 2;
      const c = ((row[b] || 0) + 1) + ((row[b + 1] || 0) + 1) * 3 + ((row[b + 2] || 0) + 1) * 9 + ((row[b + 3] || 0) + 1) * 27;
      data[g * rows + r] = map[c];
    }
  }
  return { descriptor64, data };
}

// ---------------------------------------------------------------------------
// 4. Six Deterministic Integer AI Operators (0-Bit Cross-Target Drift)
// ---------------------------------------------------------------------------

/** Op 1: Boundary-Tiled Antithetic Gray-Delta GEMV (`162-Byte` L1 scratch + zero-state skip). */
export function tiledGemvGray(actsInt8, packed, biasInt32 = null, outInt32 = null) {
  const { rows, groups4 } = packed.descriptor64;
  const data = packed.data;
  const out = outInt32 || new Int32Array(rows);
  if (biasInt32) {
    for (let r = 0; r < rows; r++) out[r] = biasInt32[r] | 0;
  } else {
    out.fill(0);
  }
  const tileB = new Int16Array(81);
  const fill = HILLS_GRAY40.fillTile162B;
  for (let g = 0; g < groups4; g++) {
    const b = g << 2;
    const a0 = actsInt8[b] | 0, a1 = actsInt8[b + 1] | 0, a2 = actsInt8[b + 2] | 0, a3 = actsInt8[b + 3] | 0;
    if ((a0 | a1 | a2 | a3) === 0) continue;
    fill(tileB, a0, a1, a2, a3);
    const gb = g * rows;
    for (let r = 0; r < rows; r++) {
      out[r] = (out[r] + tileB[data[gb + r]]) | 0;
    }
  }
  return out;
}

/** Op 2: 2D Ternary Convolution via deterministic im2col + `tiledGemvGray`. */
export function conv2dTernary(inputCHW, inC, inH, inW, kH, kW, packedKernels, biasInt32 = null) {
  const outH = inH - kH + 1;
  const outW = inW - kW + 1;
  const patchLen = inC * kH * kW;
  const paddedLen = (patchLen + 3) & ~3;
  const outC = packedKernels.descriptor64.rows;
  const out = new Int32Array(outC * outH * outW);
  const patch = new Int8Array(paddedLen);
  const colOut = new Int32Array(outC);
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      patch.fill(0);
      let idx = 0;
      for (let c = 0; c < inC; c++) {
        for (let ky = 0; ky < kH; ky++) {
          for (let kx = 0; kx < kW; kx++) {
            patch[idx++] = inputCHW[(c * inH + (y + ky)) * inW + (x + kx)] | 0;
          }
        }
      }
      tiledGemvGray(patch, packedKernels, biasInt32, colOut);
      const spatialIdx = y * outW + x;
      for (let oc = 0; oc < outC; oc++) {
        out[oc * outH * outW + spatialIdx] = colOut[oc];
      }
    }
  }
  return out;
}

/** Op 3: Deterministic Integer RMSNorm (`Q16.16` input/gamma -> `Int8` quantized activation via `isqrt64`). */
export function intRmsNormToInt8(vecQ16, gammaQ16, epsQ32 = 65536n) {
  const n = vecQ16.length;
  let sumSq = 0n;
  for (let i = 0; i < n; i++) {
    const v = BigInt(vecQ16[i] | 0);
    sumSq += v * v;
  }
  const meanSq = sumSq / BigInt(n) + BigInt(epsQ32);
  const rmsQ16 = isqrt64(meanSq); // sqrt(Q32) -> Q16
  const denom = rmsQ16 > 0n ? rmsQ16 : 1n;
  const out = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    const num = BigInt(vecQ16[i] | 0) * BigInt(gammaQ16[i] | 0); // Q32
    // Scale normalized Q16 into Int8 [-127, 127] with factor 32 (1.0 -> 32)
    const scaled = Number((num * 32n) / (denom * 65536n)) | 0;
    out[i] = clampI32(scaled, -127, 127);
  }
  return out;
}

/** Op 4: Deterministic Piecewise Integer SiLU (`Q16.16` -> `Q16.16`, zero float transcendentals). */
export function lutSiluQ16(xQ16) {
  const x = xQ16 | 0;
  const FOUR = 4 * 65536;
  if (x <= -FOUR) return 0;
  if (x >= FOUR) return x;
  // Piecewise rational-free quadratic sigmoid approximation in Q16.16:
  // sigma(x) in [-4, 4]: t = (x + 4) / 8 in [0, 1] (Q16.16: (x + 262144) >> 3)
  // smoothstep s(t) = 3*t^2 - 2*t^3 in Q16.16 -> exact integer polynomial!
  const t = (x + FOUR) >> 3; // [0 .. 65536]
  const t2 = Number((BigInt(t) * BigInt(t)) >> 16n) | 0;
  const t3 = Number((BigInt(t2) * BigInt(t)) >> 16n) | 0;
  const sig = clampI32(3 * t2 - 2 * t3, 0, 65536);
  return q16Mul(x, sig);
}

// Base-2 integer exp LUT for fractional part f in [0..15] (2^(-f/16) in Q16.16, rounded to nearest integer)
export const EXP2_NEG_FRAC16_Q16 = new Int32Array([
  65536, 62757, 60097, 57549, 55109, 52773, 50535, 48393,
  46341, 44376, 42495, 40693, 38968, 37316, 35734, 34219,
]);

export function exp2NegQ4ToQ16(diffQ4) {
  if (diffQ4 <= 0) return 65536;
  if (diffQ4 >= 256) return 0;
  const d = diffQ4 | 0;
  return EXP2_NEG_FRAC16_Q16[d & 15] >>> (d >>> 4);
}

/** Op 5: Deterministic Integer Scaled Dot-Product Attention (`Int8` Q, K, V -> `Int16` output). */
export function intAttentionSingleHead(qInt8, kSeqInt8, vSeqInt8, dHead, scoreShift = 5) {
  const seqLen = kSeqInt8.length;
  const scoresQ4 = new Int32Array(seqLen);
  let maxScore = -0x80000000;
  for (let t = 0; t < seqLen; t++) {
    const kt = kSeqInt8[t];
    let dot = 0;
    for (let i = 0; i < dHead; i++) dot = (dot + (qInt8[i] | 0) * (kt[i] | 0)) | 0;
    const s = dot >> scoreShift; // Q4 log2-scaled score
    scoresQ4[t] = s;
    if (s > maxScore) maxScore = s;
  }
  const weightsQ16 = new Int32Array(seqLen);
  let sumW = 0;
  for (let t = 0; t < seqLen; t++) {
    const w = exp2NegQ4ToQ16(maxScore - scoresQ4[t]);
    weightsQ16[t] = w;
    sumW = (sumW + w) | 0;
  }
  const denom = sumW > 0 ? sumW : 1;
  const out = new Int16Array(dHead);
  for (let i = 0; i < dHead; i++) {
    let num = 0n;
    for (let t = 0; t < seqLen; t++) {
      num += BigInt(weightsQ16[t]) * BigInt(vSeqInt8[t][i] | 0);
    }
    out[i] = clampI32(Number(num / BigInt(denom)), -32767, 32767);
  }
  return out;
}

/** Op 6: Deterministic Integer GRU Micro-Cell (`Q16.16` hidden state update, 0-bit drift). */
export function intGruCellQ16(xInt8, hPrevQ16, packedWz, packedWr, packedWh) {
  const dH = hPrevQ16.length;
  const hInt8 = new Int8Array(dH);
  for (let i = 0; i < dH; i++) hInt8[i] = clampI32(hPrevQ16[i] >> 10, -127, 127);
  const concat = new Int8Array(xInt8.length + dH);
  concat.set(xInt8, 0);
  concat.set(hInt8, xInt8.length);

  const zRaw = tiledGemvGray(concat, packedWz);
  const rRaw = tiledGemvGray(concat, packedWr);

  const gatedConcat = new Int8Array(xInt8.length + dH);
  gatedConcat.set(xInt8, 0);
  const zGateQ16 = new Int32Array(dH);
  for (let i = 0; i < dH; i++) {
    // Piecewise linear hard-sigmoid in Q16.16: pre-clamp raw to [-256, 256] so (raw << 9) never wraps 32-bit signed!
    zGateQ16[i] = clampI32((clampI32(zRaw[i], -256, 256) << 9) + 32768, 0, 65536);
    const rGateQ16 = clampI32((clampI32(rRaw[i], -256, 256) << 9) + 32768, 0, 65536);
    gatedConcat[xInt8.length + i] = clampI32((hInt8[i] * rGateQ16) >> 16, -127, 127);
  }
  const candRaw = tiledGemvGray(gatedConcat, packedWh);
  const hNext = new Int32Array(dH);
  for (let i = 0; i < dH; i++) {
    const candQ16 = clampI32(clampI32(candRaw[i], -256, 256) << 9, -65536, 65536); // hard-tanh in [-1, 1] Q16.16
    const oneMinusZ = 65536 - zGateQ16[i];
    hNext[i] = (q16Mul(oneMinusZ, hPrevQ16[i]) + q16Mul(zGateQ16[i], candQ16)) | 0;
  }
  return hNext;
}
