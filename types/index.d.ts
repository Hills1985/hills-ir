/**
 * HILLS v4.1.0 â€” TypeScript Type Declarations
 * Author: Wing Hong Chan (Independent Researcher, Hong Kong)
 * License: MIT
 */

export declare const HILLS_VERSION: "5.5.0";

export interface HillsShardDescriptor64 {
  shardId: number;
  expertId: number;
  byteOffset64: bigint;
  byteLength64: bigint;
  rows: number;
  cols: number;
  groups4: number;
}

export interface HillsPackedGrayMatrix {
  descriptor64: HillsShardDescriptor64;
  data: Uint8Array;
}

export interface HillsBlockSparseMatrix {
  descriptor64: HillsShardDescriptor64;
  blockRows: number;
  totalCandidateTiles: number;
  nnzTiles: number;
  zeroTileSkipRatio: number;
  groupPtr: Uint32Array;
  tileRowBase: Uint32Array;
  tileRowLen: Uint8Array;
  tileSymOffset: Uint32Array;
  nzSymbols: Uint8Array;
}

export interface HillsCompiledTargets9 {
  wasm: Uint8Array;
  csharp: string;
  js: string;
  python: string;
  c99: string;
  rust: string;
  wgsl: string;
  luau: string;
  verilog2005: string;
}

export interface HillsCompiledTargets10 extends HillsCompiledTargets9 {
  java: string;
}

export interface HillsCompiledTargets11 extends HillsCompiledTargets10 {
  go: string;
}

export interface HillsNarrowWaistBundle {
  dialect: string;
  semanticSha256: string;
  ir: Record<string, unknown>;
  alphaIr: Record<string, unknown>;
  targets: HillsCompiledTargets9;
}

export declare function i32(x: number): number;
export declare function clampI32(x: number, lo: number, hi: number): number;
export declare function sanitizeHostI32(val: unknown, name?: string, opts?: { nullAs?: number }): number;
export declare function detRand32(seed: number, tick: number): number;
export declare function q16Mul(a: number, b: number): number;
export declare function isqrt64(n: bigint | number): bigint;
export declare function packTernary8Mask16(trits8: ArrayLike<number>): number;
export declare function tdot8(mask16: number, inLo32: number, inHi32: number): number;
export declare function packTernaryMatrixGray(
  weights2D: ArrayLike<ArrayLike<number>>,
  meta?: Partial<HillsShardDescriptor64>
): HillsPackedGrayMatrix;
export declare function tiledGemvGray(
  actsInt8: Int8Array,
  packed: HillsPackedGrayMatrix,
  biasInt32?: Int32Array | null,
  outInt32?: Int32Array | null
): Int32Array;

export declare function parseSurfaceToCanonicalIr(
  source: string,
  dialect?: "auto" | "hills" | "python" | "typescript" | "c99" | "java"
): { dialect: string; semanticSha256: string; ir: Record<string, unknown>; alphaIr: Record<string, unknown> };

export interface HillsNarrowWaistBundle10 {
  dialect: string;
  semanticSha256: string;
  ir: Record<string, unknown>;
  alphaIr: Record<string, unknown>;
  targets: HillsCompiledTargets10;
}

export interface HillsNarrowWaistBundle11 {
  dialect: string;
  semanticSha256: string;
  ir: Record<string, unknown>;
  alphaIr: Record<string, unknown>;
  targets: HillsCompiledTargets11;
}

export declare function emitJava(ir: Record<string, unknown>, className?: string): string;
export declare function emitGo(ir: Record<string, unknown>, pkgName?: string): string;

export declare function compileNarrowWaistAll9(
  source: string,
  dialect?: "auto" | "hills" | "python" | "typescript" | "c99" | "java"
): HillsNarrowWaistBundle;

export declare function compileNarrowWaistAll10(
  source: string,
  dialect?: "auto" | "hills" | "python" | "typescript" | "c99" | "java"
): HillsNarrowWaistBundle10;

export declare function compileNarrowWaistAll11(
  source: string,
  dialect?: "auto" | "hills" | "python" | "typescript" | "c99" | "java"
): HillsNarrowWaistBundle11;

export declare function packTernaryBlockSparseGray(
  weights2D: ArrayLike<ArrayLike<number>>,
  blockRows?: number,
  meta?: Partial<HillsShardDescriptor64>
): HillsBlockSparseMatrix;

export declare function tiledGemvBlockSparseGray(
  actsInt8: Int8Array,
  bsPacked: HillsBlockSparseMatrix,
  biasInt32?: Int32Array | null,
  outInt32?: Int32Array | null,
  scratchTile162B?: Int16Array | null
): Int32Array;

export declare function tiledGemmBlockSparseBatchK(
  batchActsFlatInt8: Int8Array,
  batchCount: number,
  bsPacked: HillsBlockSparseMatrix,
  biasInt32?: Int32Array | null,
  batchOutFlatInt32?: Int32Array | null,
  scratchBatchTiles?: Int16Array | null,
  scratchInterleavedOut?: Int32Array | null
): Int32Array;

export declare class HillsDeterministicBlockCache {
  readonly capacity: number;
  hits: number;
  misses: number;
  constructor(opts: { capacity?: number; keyCols: number; outRows: number });
  lookupTokenAndLogits(actsInt8: Int8Array, offset?: number, outLogits?: Int32Array | null, outOffset?: number): number;
  insert(actsInt8: Int8Array, actOffset: number, logitsInt32: Int32Array, logitOffset: number, argmaxToken: number): void;
}

export declare const HILLS_CODE_TO_4D_KERNEL_SRC: string;

export interface HillsBalancedTernaryProgressiveLoD {
  rows: number;
  cols: number;
  groups4: number;
  tileCols: number;
  numTiles: number;
  numPlanesK: number;
  hotStages: number;
  coldStages: number;
  maxRepresentableAbs: number;
  maxObservedAbs: number;
  stageScales: Float64Array;
  blockSparseStages: HillsBlockSparseMatrix[];
  rowBase3Stages: Uint8Array[];
  rowMaxTailAbsByStage: Uint32Array[];
  tileMaxTailAbsByStage: Uint32Array[];
  memoryStats: {
    origFp16Bytes: number;
    hotVramBytes: number;
    coldRamBytes: number;
    hotVramEffectiveBitsPerWeight: number;
    hotVramCompressionVsFp16: number;
  };
}

export declare function maxBalancedTernaryAbs(numPlanesK: number): number;
export declare function decomposeIntBalancedTernary(w: number, numPlanesK: number, outTrits?: Int8Array | null): Int8Array;
export declare function packBalancedTernaryProgressiveLoD(
  weights2D: ArrayLike<ArrayLike<number>>,
  opts?: { numPlanesK?: number; hotStages?: number; tileCols?: number; blockRows?: number }
): HillsBalancedTernaryProgressiveLoD;
export declare function exactBalancedTernaryGemv(
  actsInt8: Int8Array,
  packedLoD: HillsBalancedTernaryProgressiveLoD,
  biasFlat?: ArrayLike<number> | null,
  outFloat64?: Float64Array | null
): Float64Array;
export declare function progressiveExactArgmaxSieve(
  actsInt8: Int8Array,
  packedLoD: HillsBalancedTernaryProgressiveLoD,
  biasFlat?: ArrayLike<number> | null
): {
  argmaxIndex: number;
  exactMaxScore: number;
  coldRowStageReads: number;
  totalColdRowStageReadsPossible: number;
  coldBandwidthSavedRatio: number;
  survivingRowsTouchedInColdRam: number;
};
export declare function exactMultiLayerSpeculativeDecode(
  initialStateInt8: Int8Array,
  hiddenLayersLoD: HillsBalancedTernaryProgressiveLoD[],
  lmHeadLoD: HillsBalancedTernaryProgressiveLoD,
  numTokensToGenerate: number,
  draftWindow?: number
): {
  tokens: number[];
  draftProposed: number;
  draftAccepted: number;
  draftAcceptanceRate: number;
  verifySweeps: number;
  headColdBandwidthSavedRatio: number;
};

export declare const EXP2_FRAC_Q15: readonly number[];
export declare function softmaxIntQ15(logits: ArrayLike<number>, scoreShift?: number): Int32Array;
export declare function rmsNormInt8(x: ArrayLike<number>, gammaQ16: ArrayLike<number>): Int8Array;
export declare function causalAttentionInt8(
  q: ArrayLike<number>, kCache: ArrayLike<ArrayLike<number>>, vCache: ArrayLike<ArrayLike<number>>,
  t: number, scoreShift?: number
): Int8Array;
export declare function divRoundAway(a: number, b: number): number;
export declare function isqrtInt(n: number): number;
export declare function requantInt8(acc: number, shift: number): number;
export declare function ropeInt8(x: ArrayLike<number>, cosQ15: ArrayLike<number>, sinQ15: ArrayLike<number>): Int8Array;
export declare function sigmoidQ15(x: number, slopeQ5?: number): number;
export declare function siluInt8(vec: ArrayLike<number>): Int8Array;
export declare function geluInt8(vec: ArrayLike<number>): Int8Array;
export declare function sampleExactTopKTopP(
  logits: ArrayLike<number>,
  tempShift?: number,
  topK?: number,
  topPQ15?: number,
  u16Seed?: number
): number;
