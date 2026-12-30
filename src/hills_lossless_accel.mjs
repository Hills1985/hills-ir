/**
 * HILLS v3.2.0 — Four-Stage Lossless Acceleration Stack (`0-Bit` Output Drift)
 * Author: Wing Hong Chan (Hong Kong, ORCID: 0009-0005-6666-8470)
 * License: MIT
 *
 * Multiplies four algebraically exact, zero-GC SoA optimizations without changing
 * a single output bit relative to sequential unskipped execution:
 *   - Stage 1 (S1): 2-bit Antithetic Gray-Delta + 162-Byte L1 Boundary Tile (`hills_core.mjs`)
 *   - Stage 2 (S2): Dual-Zero Block-Sparse Skipping (`0 * W === 0` & `x * 0 === 0`)
 *   - Stage 3 (S3): Multi-Token Lossless Speculative Batch-Verify (`1` weight sweep verifies `K` tokens
 *                   with exact `Batch=1 === Batch=K` integer ring invariance and first-mismatch rollback)
 *   - Stage 4 (S4): Collision-Free Exact-Key Deterministic Block Memoization (`0` false hits)
 */

import { HILLS_GRAY40, createShardDescriptor64 } from "./hills_core.mjs";

/** Deterministic argmax with lowest-index tie-breaking (`0-bit` cross-target invariant). */
export function argmaxDeterministicI32(logits, offset, length) {
  let bestIdx = 0;
  let bestVal = logits[offset] | 0;
  for (let i = 1; i < length; i++) {
    const v = logits[offset + i] | 0;
    if (v > bestVal) {
      bestVal = v;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/** Baseline S0: Dense single-token IEEE-754 `Float32Array` GEMV (`[rows, cols]`). */
export function denseFloat32Gemv(actsF32, weightsF32, rows, cols, biasF32 = null, outF32 = null) {
  const out = outF32 || new Float32Array(rows);
  for (let r = 0; r < rows; r++) {
    let acc = biasF32 ? Math.fround(biasF32[r]) : 0.0;
    const rBase = r * cols;
    for (let c = 0; c < cols; c++) {
      acc = Math.fround(acc + Math.fround(weightsF32[rBase + c] * actsF32[c]));
    }
    out[r] = acc;
  }
  return out;
}

/**
 * Demonstrates why IEEE-754 Float32 breaks `0-bit` determinism between `Batch=1`
 * sequential reduction and `Batch=K` blocked reduction (`(a + b) + c !== a + (b + c)`),
 * whereas HILLS `Int32` ring addition has `0` bit divergence across all reduction orders.
 */
export function measureFloat32ReductionOrderDrift(actsF32, weightsF32, rows, cols) {
  const seq = denseFloat32Gemv(actsF32, weightsF32, rows, cols);
  const uSeq = new Uint32Array(seq.buffer);
  const blk = new Float32Array(rows);
  const uBlk = new Uint32Array(blk.buffer);
  let maxUlpDiff = 0;
  let driftedRows = 0;
  for (let r = 0; r < rows; r++) {
    const rBase = r * cols;
    let total = 0.0;
    for (let b = 0; b < cols; b += 32) {
      const lim = Math.min(cols, b + 32);
      let sub = 0.0;
      for (let c = lim - 1; c >= b; c--) {
        sub = Math.fround(sub + Math.fround(weightsF32[rBase + c] * actsF32[c]));
      }
      total = Math.fround(total + sub);
    }
    blk[r] = total;
    const ulp = Math.abs((uSeq[r] >>> 0) - (uBlk[r] >>> 0));
    if (ulp > 0) driftedRows++;
    if (ulp > maxUlpDiff) maxUlpDiff = ulp;
  }
  return { driftedRows, maxUlpDiff };
}

/**
 * Stage 2 (S2) Offline Packer: Dual-Zero Block-Sparse Antithetic Gray-Delta Matrix.
 * Stores only non-zero `blockRows x 4` ternary weight blocks so `x * 0 === 0` blocks
 * consume `0` inner-loop memory reads while preserving `0-bit` mathematical identity.
 */
export function packTernaryBlockSparseGray(weights2D, blockRows = 32, meta = {}) {
  const rows = weights2D.length;
  const cols = rows > 0 ? weights2D[0].length : 0;
  if (blockRows <= 0 || blockRows > 255) throw new Error("HILLS_BLOCK_ERR: blockRows must be in 1..255");
  const descriptor64 = createShardDescriptor64({ ...meta, rows, cols });
  const groups4 = descriptor64.groups4;
  const map = HILLS_GRAY40.code81ToSym;
  const tilesPerGroup = Math.ceil(rows / blockRows);
  const totalCandidateTiles = groups4 * tilesPerGroup;

  const groupPtr = new Uint32Array(groups4 + 1);
  const tmpRowBase = [];
  const tmpRowLen = [];
  const tmpSymOffset = [];
  const symBytes = [];

  let tileIdx = 0;
  for (let g = 0; g < groups4; g++) {
    groupPtr[g] = tileIdx;
    const b = g << 2;
    for (let rBase = 0; rBase < rows; rBase += blockRows) {
      const len = Math.min(blockRows, rows - rBase);
      let anyNz = false;
      const localSyms = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        const row = weights2D[rBase + i];
        const c = ((row[b] || 0) + 1) + ((row[b + 1] || 0) + 1) * 3 + ((row[b + 2] || 0) + 1) * 9 + ((row[b + 3] || 0) + 1) * 27;
        const sym = map[c];
        localSyms[i] = sym;
        if (sym !== 0) anyNz = true;
      }
      if (anyNz) {
        tmpRowBase.push(rBase);
        tmpRowLen.push(len);
        tmpSymOffset.push(symBytes.length);
        for (let i = 0; i < len; i++) symBytes.push(localSyms[i]);
        tileIdx++;
      }
    }
  }
  groupPtr[groups4] = tileIdx;

  return {
    descriptor64,
    blockRows,
    totalCandidateTiles,
    nnzTiles: tileIdx,
    zeroTileSkipRatio: totalCandidateTiles > 0 ? 1 - tileIdx / totalCandidateTiles : 0,
    groupPtr,
    tileRowBase: Uint32Array.from(tmpRowBase),
    tileRowLen: Uint8Array.from(tmpRowLen),
    tileSymOffset: Uint32Array.from(tmpSymOffset),
    nzSymbols: Uint8Array.from(symBytes),
  };
}

/** Stage 2 (S2) Operator: Zero-GC Dual-Zero Block-Sparse Antithetic Gray-Delta GEMV. */
export function tiledGemvBlockSparseGray(
  actsInt8,
  bsPacked,
  biasInt32 = null,
  outInt32 = null,
  scratchTile162B = null
) {
  const { rows, groups4 } = bsPacked.descriptor64;
  const out = outInt32 || new Int32Array(rows);
  if (biasInt32) {
    for (let r = 0; r < rows; r++) out[r] = biasInt32[r] | 0;
  } else {
    out.fill(0);
  }
  const tileB = scratchTile162B || new Int16Array(81);
  const fill = HILLS_GRAY40.fillTile162B;
  const { groupPtr, tileRowBase, tileRowLen, tileSymOffset, nzSymbols } = bsPacked;

  for (let g = 0; g < groups4; g++) {
    const tStart = groupPtr[g];
    const tEnd = groupPtr[g + 1];
    if (tStart === tEnd) continue; // Exact x * 0 === 0 entire-group skip
    const b = g << 2;
    const a0 = actsInt8[b] | 0;
    const a1 = actsInt8[b + 1] | 0;
    const a2 = actsInt8[b + 2] | 0;
    const a3 = actsInt8[b + 3] | 0;
    if ((a0 | a1 | a2 | a3) === 0) continue; // Exact 0 * W === 0 activation skip

    fill(tileB, a0, a1, a2, a3);
    for (let t = tStart; t < tEnd; t++) {
      const rBase = tileRowBase[t];
      const len = tileRowLen[t];
      let sOff = tileSymOffset[t];
      for (let i = 0; i < len; i++) {
        const r = rBase + i;
        out[r] = (out[r] + tileB[nzSymbols[sOff++]]) | 0;
      }
    }
  }
  return out;
}

/**
 * Hardware-Aware Adaptive Speculative Window Selector.
 * On scalar CPUs (`parallelLanes === 1`), when the packed layer fits inside L2/L3 cache,
 * execution is instruction-bound so `K = 1` avoids wasted speculative lane instructions;
 * when weights exceed cache (`workingSetBytes > cacheBytes`) or run on parallel SIMD/GPU warps,
 * `K = 4..8` amortizes off-chip DRAM/VRAM bandwidth.
 */
export function selectOptimalWindowK({
  workingSetBytes,
  cacheBytes = 4 * 1024 * 1024,
  parallelLanes = 1,
  expectedDraftAccept = 0.85,
}) {
  if (expectedDraftAccept < 0.55) return 1;
  if (parallelLanes >= 8) return expectedDraftAccept >= 0.8 ? 8 : 4;
  if (workingSetBytes <= cacheBytes && parallelLanes <= 1 && expectedDraftAccept < 0.85) return 1;
  return expectedDraftAccept >= 0.85 ? 4 : 2;
}

/**
 * Stage 3 (S3) Operator: Multi-Token Speculative Batch-Verify GEMM (`Batch = 1..16`).
 * Uses cache-line interleaved `[r * K + lane]` accumulation to eliminate power-of-two
 * (`4 KB / 16 KB`) L1D set-associative conflict misses, then de-interleaves cleanly,
 * guaranteeing `0-bit` bit-for-bit identity with `batchCount` separate `Batch = 1` calls.
 */
export function tiledGemmBlockSparseBatchK(
  batchActsFlatInt8,
  batchCount,
  bsPacked,
  biasInt32 = null,
  batchOutFlatInt32 = null,
  scratchBatchTiles = null,
  scratchInterleavedOut = null
) {
  const { rows, cols, groups4 } = bsPacked.descriptor64;
  if (batchCount <= 0 || batchCount > 16) throw new Error("HILLS_BATCH_ERR: batchCount must be in 1..16");
  const out = batchOutFlatInt32 || new Int32Array(batchCount * rows);
  if (biasInt32) {
    for (let k = 0; k < batchCount; k++) {
      const kBase = k * rows;
      for (let r = 0; r < rows; r++) out[kBase + r] = biasInt32[r] | 0;
    }
  } else {
    out.fill(0);
  }
  if (batchCount === 1) {
    return tiledGemvBlockSparseGray(batchActsFlatInt8, bsPacked, biasInt32, out, scratchBatchTiles);
  }

  const tiles = scratchBatchTiles && scratchBatchTiles.length >= batchCount * 81
    ? scratchBatchTiles
    : new Int16Array(batchCount * 81);
  // Interleaved `[r * batchCount + k]` buffer keeps all `batchCount` accumulators in ONE L1 cache line!
  const inter = scratchInterleavedOut && scratchInterleavedOut.length >= batchCount * rows
    ? scratchInterleavedOut
    : new Int32Array(batchCount * rows);
  if (biasInt32) {
    for (let r = 0; r < rows; r++) {
      const bv = biasInt32[r] | 0;
      const base = r * batchCount;
      for (let k = 0; k < batchCount; k++) inter[base + k] = bv;
    }
  } else {
    inter.fill(0, 0, batchCount * rows);
  }

  const subTile = new Int16Array(81);
  const activeLaneK = new Int32Array(batchCount);
  const fill = HILLS_GRAY40.fillTile162B;
  const { groupPtr, tileRowBase, tileRowLen, tileSymOffset, nzSymbols } = bsPacked;

  if (batchCount === 4) {
    for (let g = 0; g < groups4; g++) {
      const tStart = groupPtr[g];
      const tEnd = groupPtr[g + 1];
      if (tStart === tEnd) continue;
      const b = g << 2;
      let activeMask = 0;
      for (let k = 0; k < 4; k++) {
        const kb = k * cols + b;
        const a0 = batchActsFlatInt8[kb] | 0;
        const a1 = batchActsFlatInt8[kb + 1] | 0;
        const a2 = batchActsFlatInt8[kb + 2] | 0;
        const a3 = batchActsFlatInt8[kb + 3] | 0;
        if ((a0 | a1 | a2 | a3) !== 0) {
          activeMask |= (1 << k);
          fill(subTile, a0, a1, a2, a3);
          tiles.set(subTile, k * 81);
        }
      }
      if (activeMask === 0) continue;
      if (activeMask === 15) {
        for (let t = tStart; t < tEnd; t++) {
          const rBase = tileRowBase[t];
          const len = tileRowLen[t];
          let sOff = tileSymOffset[t];
          for (let i = 0; i < len; i++) {
            const sym = nzSymbols[sOff++];
            const rb = (rBase + i) << 2;
            inter[rb]     = (inter[rb]     + tiles[sym]) | 0;
            inter[rb + 1] = (inter[rb + 1] + tiles[81 + sym]) | 0;
            inter[rb + 2] = (inter[rb + 2] + tiles[162 + sym]) | 0;
            inter[rb + 3] = (inter[rb + 3] + tiles[243 + sym]) | 0;
          }
        }
      } else {
        for (let t = tStart; t < tEnd; t++) {
          const rBase = tileRowBase[t];
          const len = tileRowLen[t];
          let sOff = tileSymOffset[t];
          for (let i = 0; i < len; i++) {
            const sym = nzSymbols[sOff++];
            const rb = (rBase + i) << 2;
            if (activeMask & 1) inter[rb]     = (inter[rb]     + tiles[sym]) | 0;
            if (activeMask & 2) inter[rb + 1] = (inter[rb + 1] + tiles[81 + sym]) | 0;
            if (activeMask & 4) inter[rb + 2] = (inter[rb + 2] + tiles[162 + sym]) | 0;
            if (activeMask & 8) inter[rb + 3] = (inter[rb + 3] + tiles[243 + sym]) | 0;
          }
        }
      }
    }
    for (let r = 0; r < rows; r++) {
      const rb = r << 2;
      out[r]            = inter[rb];
      out[rows + r]     = inter[rb + 1];
      out[rows * 2 + r] = inter[rb + 2];
      out[rows * 3 + r] = inter[rb + 3];
    }
    return out;
  }

  for (let g = 0; g < groups4; g++) {
    const tStart = groupPtr[g];
    const tEnd = groupPtr[g + 1];
    if (tStart === tEnd) continue;
    const b = g << 2;
    let activeCnt = 0;
    for (let k = 0; k < batchCount; k++) {
      const kb = k * cols + b;
      const a0 = batchActsFlatInt8[kb] | 0;
      const a1 = batchActsFlatInt8[kb + 1] | 0;
      const a2 = batchActsFlatInt8[kb + 2] | 0;
      const a3 = batchActsFlatInt8[kb + 3] | 0;
      if ((a0 | a1 | a2 | a3) === 0) continue;
      fill(subTile, a0, a1, a2, a3);
      tiles.set(subTile, activeCnt * 81);
      activeLaneK[activeCnt] = k;
      activeCnt++;
    }
    if (activeCnt === 0) continue;

    if (activeCnt === 8 && batchCount === 8) {
      for (let t = tStart; t < tEnd; t++) {
        const rBase = tileRowBase[t];
        const len = tileRowLen[t];
        let sOff = tileSymOffset[t];
        for (let i = 0; i < len; i++) {
          const sym = nzSymbols[sOff++];
          const rb = (rBase + i) << 3;
          inter[rb]     = (inter[rb]     + tiles[sym]) | 0;
          inter[rb + 1] = (inter[rb + 1] + tiles[81 + sym]) | 0;
          inter[rb + 2] = (inter[rb + 2] + tiles[162 + sym]) | 0;
          inter[rb + 3] = (inter[rb + 3] + tiles[243 + sym]) | 0;
          inter[rb + 4] = (inter[rb + 4] + tiles[324 + sym]) | 0;
          inter[rb + 5] = (inter[rb + 5] + tiles[405 + sym]) | 0;
          inter[rb + 6] = (inter[rb + 6] + tiles[486 + sym]) | 0;
          inter[rb + 7] = (inter[rb + 7] + tiles[567 + sym]) | 0;
        }
      }
    } else {
      for (let t = tStart; t < tEnd; t++) {
        const rBase = tileRowBase[t];
        const len = tileRowLen[t];
        let sOff = tileSymOffset[t];
        for (let i = 0; i < len; i++) {
          const sym = nzSymbols[sOff++];
          const rb = (rBase + i) * batchCount;
          for (let a = 0; a < activeCnt; a++) {
            const lane = activeLaneK[a];
            inter[rb + lane] = (inter[rb + lane] + tiles[a * 81 + sym]) | 0;
          }
        }
      }
    }
  }

  for (let r = 0; r < rows; r++) {
    const rb = r * batchCount;
    for (let k = 0; k < batchCount; k++) {
      out[k * rows + r] = inter[rb + k];
    }
  }
  return out;
}

/**
 * Stage 4 (S4): Collision-Free Exact-Key Deterministic Block Memoizer.
 * Uses preallocated SoA ring slots and verifies full byte-for-byte key equality
 * on every tag match, guaranteeing `0.000000%` hash-collision error (`UNSAT` in Z3).
 */
export class HillsDeterministicBlockCache {
  constructor({ capacity = 512, keyCols, outRows }) {
    if ((capacity & (capacity - 1)) !== 0) {
      throw new Error("HILLS_CACHE_ERR: capacity must be a power of 2");
    }
    this.capacity = capacity;
    this.mask = capacity - 1;
    this.keyCols = keyCols;
    this.outRows = outRows;
    this.occupied = new Uint8Array(capacity);
    this.tags = new Uint32Array(capacity);
    this.keys = new Int8Array(capacity * keyCols);
    this.vals = new Int32Array(capacity * outRows);
    this.tokens = new Int32Array(capacity);
    this.hits = 0;
    this.misses = 0;
  }

  hashKey(actsInt8, offset = 0) {
    let h = 0x811c9dc5;
    for (let i = 0; i < this.keyCols; i += 4) {
      const w =
        (actsInt8[offset + i] & 0xff) |
        ((actsInt8[offset + i + 1] & 0xff) << 8) |
        ((actsInt8[offset + i + 2] & 0xff) << 16) |
        ((actsInt8[offset + i + 3] & 0xff) << 24);
      h ^= w;
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  keyEquals(slot, actsInt8, offset = 0) {
    const kBase = slot * this.keyCols;
    for (let i = 0; i < this.keyCols; i++) {
      if (this.keys[kBase + i] !== actsInt8[offset + i]) return false;
    }
    return true;
  }

  lookupTokenAndLogits(actsInt8, offset = 0, outLogits = null, outOffset = 0) {
    const tag = this.hashKey(actsInt8, offset);
    let slot = tag & this.mask;
    for (let probe = 0; probe < 4; probe++) {
      const idx = (slot + probe) & this.mask;
      if (!this.occupied[idx]) {
        this.misses++;
        return -1;
      }
      if (this.tags[idx] === tag && this.keyEquals(idx, actsInt8, offset)) {
        this.hits++;
        if (outLogits) {
          const vBase = idx * this.outRows;
          for (let r = 0; r < this.outRows; r++) {
            outLogits[outOffset + r] = this.vals[vBase + r];
          }
        }
        return this.tokens[idx];
      }
    }
    this.misses++;
    return -1;
  }

  insert(actsInt8, actOffset, logitsInt32, logitOffset, argmaxToken) {
    const tag = this.hashKey(actsInt8, actOffset);
    const baseSlot = tag & this.mask;
    let targetSlot = baseSlot;
    for (let probe = 0; probe < 4; probe++) {
      const idx = (baseSlot + probe) & this.mask;
      if (!this.occupied[idx] || (this.tags[idx] === tag && this.keyEquals(idx, actsInt8, actOffset))) {
        targetSlot = idx;
        break;
      }
    }
    this.occupied[targetSlot] = 1;
    this.tags[targetSlot] = tag;
    const kBase = targetSlot * this.keyCols;
    for (let i = 0; i < this.keyCols; i++) {
      this.keys[kBase + i] = actsInt8[actOffset + i];
    }
    const vBase = targetSlot * this.outRows;
    for (let r = 0; r < this.outRows; r++) {
      this.vals[vBase + r] = logitsInt32[logitOffset + r] | 0;
    }
    this.tokens[targetSlot] = argmaxToken | 0;
  }
}

export function createAutoregressiveWorkspace(rows, cols, maxWindowK = 16) {
  return {
    batchActs: new Int8Array(maxWindowK * cols),
    batchLogits: new Int32Array(maxWindowK * rows),
    interleavedOut: new Int32Array(maxWindowK * rows),
    draftTokens: new Int32Array(maxWindowK),
    scratchTiles: new Int16Array(maxWindowK * 81),
  };
}

/**
 * Lossless Autoregressive Decoder combining S2 + S3 (`windowK` speculative batch-verify)
 * + optional S4 (`HillsDeterministicBlockCache`).
 *
 * Guarantees `100%` identical emitted token sequence and `0-bit` logit parity
 * against single-token sequential decoding for ANY draft predictor (`0%..100%` accuracy).
 */
export function generateLosslessAutoregressive({
  initialToken,
  steps,
  turnResetPeriod = 0, // optional multi-turn boundary reset (e.g., 32 steps per turn)
  bsPacked,
  biasInt32 = null,
  buildActivationFn, // (prevToken, stepIdx, outBufInt8, outOffset) => void
  draftTokenFn,      // (prevToken, stepIdx) => draftNextToken
  windowK = 8,
  cache = null,      // optional HillsDeterministicBlockCache (Stage 4)
  outTokens = null,
  workspace = null,
}) {
  const { rows, cols } = bsPacked.descriptor64;
  const emitted = outTokens || new Int32Array(steps);
  const ws = workspace || createAutoregressiveWorkspace(rows, cols, windowK);
  const { batchActs, batchLogits, interleavedOut, draftTokens, scratchTiles } = ws;

  let prevTok = initialToken | 0;
  let cursor = 0;
  let targetSweeps = 0;
  let draftProposed = 0;
  let draftAccepted = 0;
  let cacheHits = 0;

  while (cursor < steps) {
    if (turnResetPeriod > 0 && (cursor % turnResetPeriod) === 0) {
      prevTok = initialToken | 0;
    }

    // Stage 4 fast-forward: drain consecutive exact-key cache hits in O(1)
    if (cache) {
      buildActivationFn(prevTok, cursor, batchActs, 0);
      const cachedTok = cache.lookupTokenAndLogits(batchActs, 0, null, 0);
      if (cachedTok >= 0) {
        emitted[cursor] = cachedTok;
        prevTok = cachedTok;
        cursor++;
        cacheHits++;
        continue;
      }
    }

    // Clamp speculative window so it does not cross a multi-turn prompt reset boundary
    const turnRem = turnResetPeriod > 0
      ? (turnResetPeriod - (cursor % turnResetPeriod))
      : (steps - cursor);
    const rem = Math.min(steps - cursor, turnRem);
    const curK = windowK <= rem ? windowK : rem;

    if (curK === 1) {
      buildActivationFn(prevTok, cursor, batchActs, 0);
      tiledGemvBlockSparseGray(batchActs.subarray(0, cols), bsPacked, biasInt32, batchLogits.subarray(0, rows), scratchTiles);
      targetSweeps++;
      const gold = argmaxDeterministicI32(batchLogits, 0, rows);
      if (cache) cache.insert(batchActs, 0, batchLogits, 0, gold);
      emitted[cursor] = gold;
      prevTok = gold;
      cursor++;
      continue;
    }

    // Stage 3: Draft `curK` speculative tokens & verify all `curK` in ONE target weight sweep
    let simPrev = prevTok;
    for (let k = 0; k < curK; k++) {
      buildActivationFn(simPrev, cursor + k, batchActs, k * cols);
      const dTok = draftTokenFn(simPrev, cursor + k) | 0;
      draftTokens[k] = dTok;
      simPrev = dTok;
    }

    tiledGemmBlockSparseBatchK(batchActs, curK, bsPacked, biasInt32, batchLogits, scratchTiles, interleavedOut);
    targetSweeps++;

    for (let k = 0; k < curK; k++) {
      const gold = argmaxDeterministicI32(batchLogits, k * rows, rows);
      if (cache) cache.insert(batchActs, k * cols, batchLogits, k * rows, gold);
      emitted[cursor] = gold;
      prevTok = gold;
      cursor++;
      if (k < curK - 1) {
        draftProposed++;
        if (gold === draftTokens[k]) {
          draftAccepted++;
        } else {
          // Exact first-mismatch rollback: discard k+1..curK-1 conditioned on wrong draft token
          break;
        }
      }
    }
  }

  return {
    tokens: emitted,
    targetSweeps,
    draftProposed,
    draftAccepted,
    cacheHits,
  };
}
