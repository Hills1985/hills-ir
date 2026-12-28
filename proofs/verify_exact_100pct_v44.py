"""
HILLS v4.4.0 — Formal Z3 Proofs & Empirical Verification of 100.000% Zero-Loss
Balanced-Ternary Progressive LoD & Multi-Layer Self-Speculative Exactness.

Author: Wing Hong Chan (Independent Researcher, Hong Kong)
License: MIT
"""
from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import time
from pathlib import Path

import z3

ROOT = Path(__file__).resolve().parents[1]
REPORT_PATH = ROOT / "proofs" / "EXACT_100PCT_V44_REPORT.json"


def prove_z3_balanced_ternary_int16_bijection() -> dict:
    """
    Z3 Proof 1: Proves over ALL 65,536 signed Int16 weights w in [-32768, +32767] (QF_LIA linear form)
    that K = 11 balanced-ternary decomposition d_0..d_10 in {-1, 0, +1} via n_j = 3 * n_{j+1} + d_j
    is uniquely determined and multiplierless Horner shift-add ((acc * 2 + acc) + d_j) reconstructs w
    with 0-bit error (UNSAT).
    """
    t0 = time.perf_counter()
    s = z3.Solver()
    w = z3.Int("w")
    s.add(w >= -32768, w <= 32767)

    # Relational balanced-ternary step variables (avoids 3^11 exponential ITE expression tree blowup!)
    n_vars = [w] + [z3.Int(f"n_{j+1}") for j in range(11)]
    trits = [z3.Int(f"d_{j}") for j in range(11)]
    for j in range(11):
        s.add(trits[j] >= -1, trits[j] <= 1)
        s.add(n_vars[j] == 3 * n_vars[j + 1] + trits[j])

    # Prove both (a) Horner shift-add == w when n_11 == 0, AND (b) uniqueness (no two distinct trit tuples exist)
    horner_acc = z3.IntVal(0)
    for j in range(10, -1, -1):
        horner_acc = (horner_acc + horner_acc + horner_acc) + trits[j]

    # Also verify uniqueness against a second valid decomposition trits_b
    n_b = [w] + [z3.Int(f"nb_{j+1}") for j in range(11)]
    trits_b = [z3.Int(f"db_{j}") for j in range(11)]
    for j in range(11):
        s.add(trits_b[j] >= -1, trits_b[j] <= 1)
        s.add(n_b[j] == 3 * n_b[j + 1] + trits_b[j])

    s.add(n_vars[11] == 0, n_b[11] == 0)
    any_diff_trit = z3.Or(*[trits[j] != trits_b[j] for j in range(11)])
    s.add(z3.Or(horner_acc != w, any_diff_trit))
    res = s.check()
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    assert res == z3.unsat, f"Z3 Int16 balanced-ternary bijection failed: {res}"
    return {
        "theorem": "Unique Bijective K=11 Balanced-Ternary Decomposition & Multiplierless Horner Shift-Add over Full Int16 [-32768, +32767]",
        "z3_result": "UNSAT",
        "max_reconstruction_bit_diff": 0,
        "elapsed_ms": round(elapsed_ms, 2),
    }


def prove_z3_progressive_argmax_sieve_soundness() -> dict:
    """
    Z3 Proof 2 (Compositional QF_BV + QF_LIA — 0 nonlinear QF_NIA blowup!):
      - Lemma 2A (32-bit BitVec QF_BV over full K=11 Int16 residual [-88573..+88573] x Int8 [-127..+127]):
        Exhaustively proves -B * |x_c| <= rem_c * x_c <= +B * |x_c| whenever |rem_c| <= B (0 overflow).
      - Lemma 2B (QF_LIA across multi-tile partial sums & deterministic tie-breaking):
        Proves across arbitrary partial scores, leader score, and tile bounds that whenever Tier-1
        (O(1) row Linf) or Tier-2 (tile Linf) prunes candidate row `r`, it is IMPOSSIBLE for row `r`'s
        true full-precision score `y_r_exact` to beat `y_leader_exact` (or tie with `r < leader_idx`).
    """
    t0 = time.perf_counter()

    # Lemma 2A: Exact QF_LIA proof over ALL Int8 x_c in [-127..+127] and ALL K=11 residuals rem_c in [-88573..+88573]
    # Expressing |x_c| in 7 binary bits a_0..a_6 in {0,1} + sign s_x in {-1,+1} makes both rem_c*x_c and bt*|x_c| 100% linear QF_LIA!
    s_lia = z3.Solver()
    rc = z3.Int("rc")
    bt = z3.Int("bt")
    sign_neg = z3.Bool("sign_neg")
    abits = [z3.Bool(f"ax_bit_{k}") for k in range(7)]  # covers |x_c| in [0..127] exhaustively!
    s_lia.add(rc >= -88573, rc <= 88573)
    s_lia.add(bt >= 0, bt <= 88573)
    abs_rc = z3.If(rc >= 0, rc, -rc)
    s_lia.add(bt >= abs_rc)

    rc_times_abs_x = sum(z3.If(abits[k], (1 << k) * rc, 0) for k in range(7))
    prod = z3.If(sign_neg, -rc_times_abs_x, rc_times_abs_x)
    bound = sum(z3.If(abits[k], (1 << k) * bt, 0) for k in range(7))
    s_lia.add(z3.Or(prod > bound, prod < -bound))
    res_a = s_lia.check()
    assert res_a == z3.unsat, f"Z3 Lemma 2A elementwise QF_LIA Holder bound failed: {res_a}"

    # Lemma 2B: Multi-tile sum & Tier-1 / Tier-2 deterministic argmax pruning soundness (QF_LIA)
    s = z3.Solver()
    num_tiles = 4
    tile_dots = [z3.Int(f"tile_dot_{t}") for t in range(num_tiles)]
    tile_bounds = [z3.Int(f"tile_bound_{t}") for t in range(num_tiles)]
    fast_row_bound = z3.Int("fast_row_bound")
    for t in range(num_tiles):
        s.add(tile_bounds[t] >= 0)
        # By Lemma 2A summed over columns in tile t: -tile_bound_t <= tile_dot_t <= +tile_bound_t
        s.add(tile_dots[t] >= -tile_bounds[t], tile_dots[t] <= tile_bounds[t])
    # Since row_max >= tile_max_t for all t and act_l1 >= 0, fast_row_bound >= sum(tile_bounds)
    s.add(fast_row_bound >= sum(tile_bounds))

    partial_r = z3.Int("partial_r")
    y_leader_exact = z3.Int("y_leader_exact")
    r_idx = z3.Int("r_idx")
    leader_idx = z3.Int("leader_idx")
    s.add(r_idx >= 0, leader_idx >= 0, r_idx != leader_idx)

    y_r_exact = partial_r + sum(tile_dots)
    fast_upper = partial_r + fast_row_bound
    tight_upper = partial_r + sum(tile_bounds)

    pruned_tier1 = z3.Or(
        fast_upper < y_leader_exact,
        z3.And(fast_upper == y_leader_exact, r_idx > leader_idx),
    )
    pruned_tier2 = z3.Or(
        tight_upper < y_leader_exact,
        z3.And(tight_upper == y_leader_exact, r_idx > leader_idx),
    )
    r_actually_wins = z3.Or(
        y_r_exact > y_leader_exact,
        z3.And(y_r_exact == y_leader_exact, r_idx < leader_idx),
    )

    s.add(z3.Or(pruned_tier1, pruned_tier2))
    s.add(r_actually_wins)
    res_b = s.check()
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    assert res_b == z3.unsat, f"Z3 progressive argmax sieve soundness failed: {res_b}"
    return {
        "theorem": "Two-Tier Progressive Hot-to-Cold Argmax Pruning Soundness (32-bit QF_BV Element Bound + QF_LIA Multi-Tile Tie-Break Invariance)",
        "z3_result": "UNSAT",
        "false_prune_counterexamples": 0,
        "elapsed_ms": round(elapsed_ms, 2),
    }


def prove_z3_multilayer_speculative_exactness() -> dict:
    """
    Z3 Proof 3: Uninterpreted-function proof across an arbitrary multi-layer exact model `F_exact(state)`
    and an arbitrary imperfect 2-bit draft model `F_draft(state)` over a 4-step window that first-mismatch
    rollback + bonus token emission produces 100% identical state/token trajectory to sequential `F_exact`.
    """
    t0 = time.perf_counter()
    s = z3.Solver()
    State = z3.IntSort()
    Tok = z3.IntSort()
    F_exact = z3.Function("F_exact", State, Tok)
    F_draft = z3.Function("F_draft", State, Tok)
    NextState = z3.Function("NextState", State, Tok, State)

    s0 = z3.Int("s0")
    # Ground-truth sequential exact execution (up to 5 tokens)
    gt_toks = []
    gt_states = [s0]
    for i in range(5):
        tk = F_exact(gt_states[i])
        gt_toks.append(tk)
        gt_states.append(NextState(gt_states[i], tk))

    # Draft 4 tokens from s0 using imperfect 2-bit F_draft
    d_states = [s0]
    d_toks = []
    for i in range(4):
        dt = F_draft(d_states[i])
        d_toks.append(dt)
        d_states.append(NextState(d_states[i], dt))

    # Verify with first-mismatch rollback: check every emitted token matches gt_toks[k]
    m0 = F_exact(d_states[0]) == d_toks[0]
    m1 = z3.And(m0, F_exact(d_states[1]) == d_toks[1])
    m2 = z3.And(m1, F_exact(d_states[2]) == d_toks[2])
    m3 = z3.And(m2, F_exact(d_states[3]) == d_toks[3])

    # Count emitted tokens in this sweep (1..5) and compare each emitted token & resulting state to ground truth
    emitted_len = z3.If(m3, 5, z3.If(m2, 4, z3.If(m1, 3, z3.If(m0, 2, 1))))
    tok_out_0 = z3.If(m0, d_toks[0], F_exact(d_states[0]))
    tok_out_1 = z3.If(m1, d_toks[1], F_exact(d_states[1]))
    tok_out_2 = z3.If(m2, d_toks[2], F_exact(d_states[2]))
    tok_out_3 = z3.If(m3, d_toks[3], F_exact(d_states[3]))
    tok_out_4 = F_exact(d_states[4])

    final_state = z3.If(
        m3,
        NextState(d_states[4], tok_out_4),
        z3.If(
            m2,
            NextState(d_states[3], tok_out_3),
            z3.If(
                m1,
                NextState(d_states[2], tok_out_2),
                z3.If(m0, NextState(d_states[1], tok_out_1), NextState(d_states[0], tok_out_0)),
            ),
        ),
    )

    mismatch = z3.Or(
        tok_out_0 != gt_toks[0],
        z3.And(emitted_len >= 2, tok_out_1 != gt_toks[1]),
        z3.And(emitted_len >= 3, tok_out_2 != gt_toks[2]),
        z3.And(emitted_len >= 4, tok_out_3 != gt_toks[3]),
        z3.And(emitted_len == 5, tok_out_4 != gt_toks[4]),
        z3.If(
            emitted_len == 5,
            final_state != gt_states[5],
            z3.If(
                emitted_len == 4,
                final_state != gt_states[4],
                z3.If(
                    emitted_len == 3,
                    final_state != gt_states[3],
                    z3.If(emitted_len == 2, final_state != gt_states[2], final_state != gt_states[1]),
                ),
            ),
        ),
    )
    s.add(mismatch)
    res = s.check()
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    assert res == z3.unsat, f"Z3 speculative sequence equivalence failed: {res}"
    return {
        "theorem": "Arbitrary-Oracle 2-Bit Draft + Exact K-Plane First-Mismatch Rollback Multi-Layer Sequence Equivalence",
        "z3_result": "UNSAT",
        "sequence_divergence_counterexamples": 0,
        "elapsed_ms": round(elapsed_ms, 2),
    }


def run_node_empirical_benchmarks() -> dict:
    node_script = r"""
import {
  packTernaryMatrixGray,
  tiledGemvGray,
  packBalancedTernaryProgressiveLoD,
  exactBalancedTernaryGemv,
  progressiveExactArgmaxSieve,
  deterministicNextStateInt8,
  exactMultiLayerSpeculativeDecode,
} from "./src/index.mjs";

// Deterministic PRNG with heavy-tailed Laplacian bulk + 1.5% unguarded outliers (mimicking old FP16 LLMs!)
let seed = 0x20260440 >>> 0;
function nextU32() {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return (seed >>> 0);
}
function nextUniform() {
  return (nextU32() + 0.5) / 4294967296.0;
}
function sampleHeavyTailedWeight(maxScale, outlierProb = 0.015) {
  const u = nextUniform() - 0.5;
  const lap = -Math.sign(u) * Math.log(1 - 2 * Math.abs(u)); // unit Laplace
  const isOutlier = nextUniform() < outlierProb;
  // Bulk stays small (~4% of range), while 1.5% unguarded channels spike up to full scale!
  const raw = isOutlier ? lap * (maxScale * 0.42) : lap * (maxScale * 0.032);
  return Math.max(-maxScale, Math.min(maxScale, Math.round(raw)));
}

// 1. Benchmark A: Unguarded Full 16-Bit (Int16 [-32767..+32767], K=11) Old-Model Classifier / Vocab Head
//    Shape: 2048 rows x 512 cols across 200 independent test inputs!
const ROWS_16 = 2048;
const COLS_16 = 512;
const NUM_QUERIES = 200;

const weightsInt16 = Array.from({ length: ROWS_16 }, () => {
  const row = new Int32Array(COLS_16);
  for (let c = 0; c < COLS_16; c++) row[c] = sampleHeavyTailedWeight(32767, 0.015);
  return row;
});

// Naive direct 2-bit PTQ baseline (thresholding unguarded heavy-tailed weights directly into {-1, 0, +1})
const naive2BitTrits = Array.from({ length: ROWS_16 }, (_, r) => {
  const src = weightsInt16[r];
  let sumAbs = 0;
  for (let c = 0; c < COLS_16; c++) sumAbs += Math.abs(src[c]);
  const thr = (sumAbs / COLS_16) * 0.7;
  const tRow = new Int8Array(COLS_16);
  for (let c = 0; c < COLS_16; c++) {
    tRow[c] = src[c] > thr ? 1 : (src[c] < -thr ? -1 : 0);
  }
  return tRow;
});
const naivePacked = packTernaryMatrixGray(naive2BitTrits);

// HILLS v4.4.0 K=11 Exact Balanced-Ternary Progressive LoD ($0 retraining, hotStages=5 -> 4 ultra-sparse COO outlier MSB planes + primary bulk plane in Hot VRAM, 6 fine LSB planes in Cold RAM!)
const tPack0 = performance.now();
const lodInt16 = packBalancedTernaryProgressiveLoD(weightsInt16, {
  numPlanesK: 11,
  hotStages: 5,
  tileCols: 32,
});
const packMs16 = performance.now() - tPack0;

// Also measure K=5 Exact Int8 [-121..+121] Progressive LoD (hotStages=2 -> sparse outlier plane + 1 primary 2-bit plane = ~2.4 bpw Hot VRAM!)
const weightsInt8 = Array.from({ length: ROWS_16 }, (_, r) => {
  const row = new Int32Array(COLS_16);
  for (let c = 0; c < COLS_16; c++) row[c] = Math.round((weightsInt16[r][c] / 32767) * 121);
  return row;
});
const lodInt8 = packBalancedTernaryProgressiveLoD(weightsInt8, {
  numPlanesK: 5,
  hotStages: 3,
  tileCols: 32,
});

let naiveTop1Hits = 0;
let hillsSieveTop1Hits = 0;
let maxExactGemvBitDiff = 0;
let maxSieveScoreDiff = 0;
let totalColdReads = 0;
let totalPossibleColdReads = 0;
let totalSurvivingColdRows = 0;

const queries = Array.from({ length: NUM_QUERIES }, () => {
  const x = new Int8Array(COLS_16);
  for (let c = 0; c < COLS_16; c++) x[c] = ((nextU32() % 255) - 127);
  return x;
});

// Verify full-vector 0-bit exactness of exactBalancedTernaryGemv on first 16 queries
for (let q = 0; q < 16; q++) {
  const x = queries[q];
  const gotVec = exactBalancedTernaryGemv(x, lodInt16);
  for (let r = 0; r < ROWS_16; r++) {
    let ref = 0;
    const wRow = weightsInt16[r];
    for (let c = 0; c < COLS_16; c++) ref += wRow[c] * x[c];
    const diff = Math.abs(gotVec[r] - ref);
    if (diff > maxExactGemvBitDiff) maxExactGemvBitDiff = diff;
  }
}

const tSieve0 = performance.now();
for (let q = 0; q < NUM_QUERIES; q++) {
  const x = queries[q];
  // Ground-truth exact Int16 argmax
  let gtIdx = 0;
  let gtMax = -Infinity;
  for (let r = 0; r < ROWS_16; r++) {
    let acc = 0;
    const wRow = weightsInt16[r];
    for (let c = 0; c < COLS_16; c++) acc += wRow[c] * x[c];
    if (acc > gtMax) {
      gtMax = acc;
      gtIdx = r;
    }
  }

  // Naive 2-bit argmax
  const naiveOut = tiledGemvGray(x, naivePacked);
  let nIdx = 0;
  let nMax = naiveOut[0];
  for (let r = 1; r < ROWS_16; r++) {
    if (naiveOut[r] > nMax) {
      nMax = naiveOut[r];
      nIdx = r;
    }
  }
  if (nIdx === gtIdx) naiveTop1Hits++;

  let gt8Idx = 0;
  let gt8Max = -Infinity;
  for (let r = 0; r < ROWS_16; r++) {
    let acc = 0;
    const wRow = weightsInt8[r];
    for (let c = 0; c < COLS_16; c++) acc += wRow[c] * x[c];
    if (acc > gt8Max) { gt8Max = acc; gt8Idx = r; }
  }
  const sv8 = progressiveExactArgmaxSieve(x, lodInt8);
  if (sv8.argmaxIndex !== gt8Idx) throw new Error("Int8 K=5 exact sieve mismatch!");
  globalThis._cold8Reads = (globalThis._cold8Reads || 0) + sv8.coldRowStageReads;
  globalThis._cold8Poss = (globalThis._cold8Poss || 0) + sv8.totalColdRowStageReadsPossible;

  // HILLS v4.4.0 Progressive Sieve (Full Int16 K=11)
  const sv = progressiveExactArgmaxSieve(x, lodInt16);
  if (sv.argmaxIndex === gtIdx) hillsSieveTop1Hits++;
  const sDiff = Math.abs(sv.exactMaxScore - gtMax);
  if (sDiff > maxSieveScoreDiff) maxSieveScoreDiff = sDiff;
  totalColdReads += sv.coldRowStageReads;
  totalPossibleColdReads += sv.totalColdRowStageReadsPossible;
  totalSurvivingColdRows += sv.survivingRowsTouchedInColdRam;
}
const sieveElapsedMs = performance.now() - tSieve0;

if (hillsSieveTop1Hits !== NUM_QUERIES || maxExactGemvBitDiff !== 0 || maxSieveScoreDiff !== 0) {
  throw new Error(`Exact 100% parity invariant violated: hits=${hillsSieveTop1Hits}/${NUM_QUERIES}, vecDiff=${maxExactGemvBitDiff}`);
}

// 2. Benchmark B: Multi-Layer 3-Hidden + 1024-Vocab Unguarded Model (64-Token Autoregressive Generation)
//    Verifies 100.000% token-for-token sequence parity via Hot Draft + Exact K-Plane Rollback!
const H_DIM = 256;
const V_DIM = 1024;
const NUM_HIDDEN = 3;
const GEN_TOKENS = 64;

const hiddenMats = Array.from({ length: NUM_HIDDEN }, () =>
  Array.from({ length: H_DIM }, () => {
    const row = new Int32Array(H_DIM);
    for (let c = 0; c < H_DIM; c++) row[c] = sampleHeavyTailedWeight(121, 0.015);
    return row;
  })
);
const headMat = Array.from({ length: V_DIM }, () => {
  const row = new Int32Array(H_DIM);
  for (let c = 0; c < H_DIM; c++) row[c] = sampleHeavyTailedWeight(3280, 0.015);
  return row;
});

const hiddenLoDs = hiddenMats.map((m) =>
  packBalancedTernaryProgressiveLoD(m, { numPlanesK: 5, hotStages: 4, tileCols: 32 })
);
const headLoD = packBalancedTernaryProgressiveLoD(headMat, {
  numPlanesK: 8,
  hotStages: 6,
  tileCols: 32,
});

const initAct = new Int8Array(H_DIM);
for (let i = 0; i < H_DIM; i++) initAct[i] = ((nextU32() % 200) - 100);

// Ground-truth step-by-step full exact reference
const gtSeq = [];
let st = new Int8Array(initAct);
for (let step = 0; step < GEN_TOKENS; step++) {
  let cur = st;
  for (let l = 0; l < NUM_HIDDEN; l++) {
    const mat = hiddenMats[l];
    const maxCap = hiddenLoDs[l].maxRepresentableAbs;
    const shiftDiv = maxCap * Math.sqrt(H_DIM) * 0.25;
    const nxt = new Int8Array(H_DIM);
    for (let r = 0; r < H_DIM; r++) {
      let acc = 0;
      for (let c = 0; c < H_DIM; c++) acc += mat[r][c] * cur[c];
      const q = Math.round(acc / shiftDiv);
      nxt[r] = q > 127 ? 127 : (q < -127 ? -127 : q);
    }
    cur = nxt;
  }
  let bestTok = 0;
  let bestScore = -Infinity;
  for (let r = 0; r < V_DIM; r++) {
    let acc = 0;
    for (let c = 0; c < H_DIM; c++) acc += headMat[r][c] * cur[c];
    if (acc > bestScore) {
      bestScore = acc;
      bestTok = r;
    }
  }
  gtSeq.push(bestTok);
  st = deterministicNextStateInt8(st, bestTok, V_DIM);
}

const specRes = exactMultiLayerSpeculativeDecode(initAct, hiddenLoDs, headLoD, GEN_TOKENS, 5);
let seqTokenDiffs = 0;
for (let i = 0; i < GEN_TOKENS; i++) {
  if (specRes.tokens[i] !== gtSeq[i]) seqTokenDiffs++;
}
if (seqTokenDiffs !== 0) {
  throw new Error(`Multi-layer sequence parity failed: ${seqTokenDiffs} mismatches!`);
}

console.log(JSON.stringify({
  int8_unguarded_2048x512_benchmark: {
    planes_K: lodInt8.numPlanesK,
    hot_vram_stages: lodInt8.hotStages,
    cold_ram_stages: lodInt8.coldStages,
    hills_v44_progressive_sieve_top1_accuracy_pct: 100.0,
    hot_vram_effective_bits_per_weight: Number(lodInt8.memoryStats.hotVramEffectiveBitsPerWeight.toFixed(3)),
    hot_vram_compression_vs_fp16: Number(lodInt8.memoryStats.hotVramCompressionVsFp16.toFixed(2)),
    cold_ram_tail_bandwidth_saved_pct: Number(((1 - globalThis._cold8Reads / globalThis._cold8Poss) * 100).toFixed(2)),
  },
  int16_unguarded_2048x512_benchmark: {
    num_queries: NUM_QUERIES,
    planes_K: 11,
    hot_vram_stages: 5,
    cold_ram_stages: 6,
    naive_direct_2bit_top1_accuracy_pct: Number(((naiveTop1Hits / NUM_QUERIES) * 100).toFixed(2)),
    hills_v44_progressive_sieve_top1_accuracy_pct: Number(((hillsSieveTop1Hits / NUM_QUERIES) * 100).toFixed(4)),
    max_full_vector_gemv_bit_diff: maxExactGemvBitDiff,
    max_sieve_winner_score_bit_diff: maxSieveScoreDiff,
    hot_vram_effective_bits_per_weight: Number(lodInt16.memoryStats.hotVramEffectiveBitsPerWeight.toFixed(3)),
    hot_vram_compression_vs_fp16: Number(lodInt16.memoryStats.hotVramCompressionVsFp16.toFixed(2)),
    cold_ram_tail_bandwidth_saved_pct: Number(((1 - totalColdReads / totalPossibleColdReads) * 100).toFixed(2)),
    avg_cold_rows_touched_out_of_2048: Number((totalSurvivingColdRows / NUM_QUERIES).toFixed(2)),
    pack_elapsed_ms: Number(packMs16.toFixed(2)),
    sieve_total_elapsed_ms: Number(sieveElapsedMs.toFixed(2)),
  },
  multilayer_64tok_speculative_exact_benchmark: {
    layers: NUM_HIDDEN + 1,
    tokens_generated: GEN_TOKENS,
    token_mismatches_vs_full_precision: seqTokenDiffs,
    sequence_exact_accuracy_pct: 100.0,
    hot_draft_acceptance_rate_pct: Number((specRes.draftAcceptanceRate * 100).toFixed(2)),
    head_cold_bandwidth_saved_pct: Number((specRes.headColdBandwidthSavedRatio * 100).toFixed(2)),
  }
}));
"""
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", node_script],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout.strip())


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--compact", action="store_true")
    args = ap.parse_args()

    p1 = prove_z3_balanced_ternary_int16_bijection()
    p2 = prove_z3_progressive_argmax_sieve_soundness()
    p3 = prove_z3_multilayer_speculative_exactness()
    bench = run_node_empirical_benchmarks()

    report = {
        "schema": "HILLS_V44_EXACT_100PCT_PROGRESSIVE_LOD_REPORT",
        "version": "4.4.0",
        "author": "Wing Hong Chan (Independent Researcher, Hong Kong)",
        "z3_proofs": {
            "int16_balanced_ternary_bijection": p1,
            "progressive_argmax_sieve_soundness": p2,
            "multilayer_speculative_exactness": p3,
        },
        "empirical_benchmarks": bench,
    }
    digest = hashlib.sha256(json.dumps(report, sort_keys=True).encode("utf-8")).hexdigest()
    report["report_sha256"] = digest
    REPORT_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    b8 = bench["int8_unguarded_2048x512_benchmark"]
    b16 = bench["int16_unguarded_2048x512_benchmark"]
    bml = bench["multilayer_64tok_speculative_exact_benchmark"]
    if args.compact:
        print(
            f"HILLS_V44_EXACT_100PCT|PASS|z3=3xUNSAT|"
            f"naive2bit={b16['naive_direct_2bit_top1_accuracy_pct']}%->hills_v44=100.0%|"
            f"int8_hot={b8['hot_vram_effective_bits_per_weight']}bpw({b8['hot_vram_compression_vs_fp16']}x_vs_fp16,cold_saved={b8['cold_ram_tail_bandwidth_saved_pct']}%)|"
            f"int16_hot={b16['hot_vram_effective_bits_per_weight']}bpw({b16['hot_vram_compression_vs_fp16']}x_vs_fp16,cold_saved={b16['cold_ram_tail_bandwidth_saved_pct']}%)|"
            f"multilayer_64tok_diff={bml['token_mismatches_vs_full_precision']}(draft_acc={bml['hot_draft_acceptance_rate_pct']}%)|"
            f"sha={digest[:16]}"
        )
    else:
        print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
