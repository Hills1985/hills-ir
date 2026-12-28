# HILLS: Hardware-Integrated Lossless Lowering Specification (`v4.0.0`)

**Author:** Wing Hong Chan — *Independent Researcher, Hong Kong*  
**License:** MIT (see [`LICENSE`](./LICENSE) and [`CITATION.cff`](./CITATION.cff))

**HILLS** is a **Narrow-Waist Proof-Carrying Intermediate Specification** ("書同文": *many surface dialects, one formally verified semantic core*) and deterministic runtime for cross-target simulation and ternary (`{-1, 0, +1}`, BitNet b1.58) neural inference across **9 lossless targets**: **W3C WebAssembly (`.wasm` with linear memory & loops)**, **C# / .NET CLR (`.cs`)**, **JavaScript (`.mjs`)**, **Python 3 (`.py`)**, **Portable UB-Free ANSI C99 (`.c`)**, **`#![forbid(unsafe_code)]` Safe Rust (`.rs`)**, **WebGPU (`.wgsl`)**, **Luau (`.luau`)**, and **synthesizable `II = 1` loop-unrolled Verilog-2005 RTL (`.v`)**.

---

## 0. Hourglass Narrow-Waist Architecture (`v3.0.0`)

Instead of forcing every domain to adopt one monolithic surface language, HILLS keeps host OS/UI shells in their native languages while unifying deterministic compute and ternary AI kernels at an alpha-normalized, formally verified narrow waist:

1. **Upper Hourglass (4 Surface Frontends → 1 Name-Invariant Semantic SHA-256):** Identical algorithms authored in **Python**, **TypeScript/JS**, **ANSI C99**, or **`.hills`** — *even with completely different function names, variable names, and commutative operand orders* — normalize to the exact same Alpha-Canonical HILLS-IR (`src/hills_narrow_waist.mjs`).
2. **Proof-Carrying Narrow Waist (Z3 Bounded Model Checker):** Supports bounded `for` loops, structured `if / else`, mutable locals, and masked zero-out-of-bounds linear memory (`mem_load` / `mem_store`), proving static termination, zero memory out-of-bounds (`Z3 Array` theory), and `@ensures(min, max)` postconditions across $2^{128}$ inputs before code emission (`proofs/verify_narrow_waist_v3.py`).
3. **Lower Hourglass (1 Proven IR → 9 Lossless Targets):** Lowers the verified IR to `.wasm`, `.cs`, `.mjs`, `.py`, `.c`, `.rs`, `.wgsl`, `.luau`, and `.v` Verilog-2005 with `max_bit_diff == 0` verified across **5 live execution engines on one host** (V8 WebAssembly binary, native compiled `.NET` C# CLR, V8 JS, Python 3, and Yosys 0.72 synthesized CMOS gates).

---

## 1. Design Philosophy: Four-Layer Anti-Regression Precision

Discarding floating-point precision indiscriminately causes numerical collapse during gradient training or spatial integration. HILLS prevents precision regression by assigning bit-widths strictly by mathematical sensitivity:

| Layer | Precision | Responsibility |
| :--- | :--- | :--- |
| **1. Upstream Training** | `FP32 / BF16` (PyTorch QAT) | Preserves small gradient updates during backpropagation before ternary export |
| **2. Spatial & Physics** | `Q32.32` (64-bit) & `Q16.16` (32-bit) | Uniform sub-nanometer (`2^-32 m`) fixed-point resolution with `0-bit` cross-platform drift |
| **3. Neural Skeleton & Accumulators** | `Int8 / Int16` activations + `Int32` lossless accumulators + `Q16.16` scales | Protects dynamic range in embeddings, `Int_RMSNorm`, attention scores, and output heads |
| **4. Bulk Linear & Conv Weights** | Ternary `{-1, 0, +1}` (Antithetic Gray-Delta packed) | Eliminates hardware multipliers and shrinks bulk weight memory footprint |

---

## 2. Key Technical Contributions

1. **Dual-Mode Lowering (`<= 4,096` vs `> 4,096` Weights + 64-Bit Sharded Addressing)**
   - Micro-kernels (`<= 4,096` weights) lower to zero-loop, zero-pruned `tdot8` expressions suitable for single-cycle (`II = 1`) Verilog pipelines.
   - Medium-to-large models (`> 4,096` weights) lower to an `O(1)` code-size boundary-tiled loop equipped with a **64-bit sharded tensor descriptor** (`byteOffset64`), eliminating instruction-cache bloat and 32-bit (`4 GB`) addressing limits for sharded Mixture-of-Experts (MoE) weights.
2. **Physics-Inspired Antithetic Gray-Delta LUT + 162-Byte Boundary Tile + Zero-State Short-Circuit**
   - **Minimal state-update cost:** Orders the 40 canonical positive 4-trit states along a minimum-Hamming-delta path and mirrors the 40 negative states (`b[k + 40] = -b[k]`, `b[0] = 0`), reducing per-group table construction from `243` arithmetic operations to **`41` additions**.
   - **Boundary-minimized L1 residency:** Replaces per-layer multi-kilobyte lookup buffers with a single **`162-byte` L1-resident tile** swept across output channels.
   - **Zero-state short-circuit:** Skips table construction and inner accumulation whenever a 4-activation group is all zero (`(a0 | a1 | a2 | a3) == 0`).
3. **Six Deterministic Integer AI Operators (`0-bit` Cross-Runtime Drift)**
   - `tiledGemvGray`, `conv2dTernary`, `intRmsNormToInt8` (via exact `isqrt64`), `lutSiluQ16`, `intAttentionSingleHead` (base-2 shift-exp table), and `intGruCellQ16`.
4. **Formal SMT & Hardware SAT Verification**
   - **Z3 Bit-Vector Proof (`81 x 2^32` states):** Exhaustively proves zero counterexamples (`UNSAT`) between the 41-addition Antithetic Gray-Delta LUT and exact mathematical $\sum_{k=0}^3 t_k a_k$.
   - **Z3 + Yosys 0.72 SAT Proof (`2^80` states):** Exhaustively proves equivalence of the operand-isolated zero-gated `hills_tdot8_zg` Verilog-2005 datapath against behavioral specification and measures gate-level CMOS primitive reduction against an 8-lane `int8` MAC (`int8_mac8_ref`).
5. **Four-Stage Lossless Acceleration Stack (`v3.2.0`, `> 200x` / `> 20,000%` on Multi-Turn Structured Streams with `0-Bit` Drift)**
   - Composes four Z3-verified (`UNSAT`) algebraically exact integer optimizations in `src/hills_lossless_accel.mjs`:
     - **S1:** `162-Byte` L1 Antithetic Gray-Delta ternary GEMV (`16x` weight compression vs FP32);
     - **S2:** Dual-Zero Block-Sparse Skipping (`0 * W === 0` and `x * 0 === 0` `32 x 4` tile indexing);
     - **S3:** Cache-Line-Interleaved (`[r * K + lane]`) Multi-Token Lossless Speculative Batch-Verify (`Batch=1 === Batch=K` integer ring invariance, eliminating IEEE-754 batch reduction drift, paired with hardware-aware adaptive window selection and exact first-mismatch rollback);
     - **S4:** Collision-Free Exact-Key Deterministic Block Memoization (full byte-key equality check on tag hits, `0%` hash-collision risk).
6. **Neuro-Symbolic `v4.0.0` Upgrade (`10D` Tensor-Train, Training-Free Conformal `LoD` Occlusion Culling, `Code-to-4D`, & Zero-Backprop Mind Crystallization)**
   - **`10D` Ternary Tensor-Train (`4^5 x 4^5`):** Folds structured `1024 x 1024` (`4.19 MB` FP32) operators into `224 Bytes` of L1-resident ternary cores (`18,724x` memory reduction, `0-bit` drift vs unfolded 2D).
   - **Training-Free Split-Conformal `LoD-0 / LoD-1` + Exact Tensor Occlusion Culling:** Protects the top `~1–2%` conformal outlier channels in `Int8/Q12` and decomposes bulk weights into `LoD-0` + `LoD-1` residual ternary matrices (`$0` retraining), using Z3-proven (`UNSAT`) blockwise Hölder bounds to skip `LoD-1` evaluation on occluded rows without changing `argmax`.
   - **`Code-to-4D` World & Acoustic Synthesis:** Compiles a `596-Byte` `.hills` procedural 4D SDF + modal audio kernel to `.wasm` (`240 Bytes`), `.NET` C#, JS, Python, and `1,613` Yosys CMOS gates with `max_bit_diff == 0`.
   - **Zero-Backprop Counterfactual Mind Crystallization & Native Hardware SIMD Benchmark:** Trains discrete ternary controllers via `1-opt / 2-opt` causal interventions (`0` FP32 autograd), crystallizes them into Z3-verified `.hills` instinct kernels, and benchmarks head-to-head against compiled Release `.NET` 8-lane Hardware `Vector<float>` SIMD.

---

## 3. Scope & Physical Boundaries

- **Not a replacement for GPU Tensor-Core training:** Large-batch dense training and high-concurrency FP8/FP16 server batching remain better served by native GPU Tensor Cores (`cuBLAS` / `PyTorch`).
- **Capacity vs. peak batch compute:** On memory-constrained devices (browsers, edge CPUs, single-GPU VRAM cliffs, FPU-less microcontrollers, and custom FPGAs/ASICs), ternary compression reduces memory-bandwidth traffic and gate area; at ultra-large compute-bound GPU batch sizes, software unpacking cannot exceed native hardwired FP8 Tensor-Core peak FLOP/s.

---

## 4. One-Command Reproduction

Requirements: Node.js `>= 20`, Python `>= 3.10`, `pip install z3-solver yowasp-yosys`.

```bash
python proofs/verify_formal_z3_and_yosys.py --yosys-python "$(which yowasp-yosys)" --compact
python proofs/verify_narrow_waist_v2.py --yosys-python "$(which yowasp-yosys)" --compact
python proofs/verify_narrow_waist_v3.py --yosys-python "$(which yowasp-yosys)" --compact
python proofs/verify_anti_surge_v31.py --yosys-python "$(which yowasp-yosys)" --compact
python proofs/verify_lossless_200x_v32.py --compact
python proofs/verify_v4_omni_mind.py --yosys-python "$(which yowasp-yosys)" --compact
```

Full machine-verifiable proof outputs are written to [`proofs/FORMAL_VERIFICATION_REPORT.json`](./proofs/FORMAL_VERIFICATION_REPORT.json), [`proofs/NARROW_WAIST_V2_REPORT.json`](./proofs/NARROW_WAIST_V2_REPORT.json), [`proofs/NARROW_WAIST_V3_REPORT.json`](./proofs/NARROW_WAIST_V3_REPORT.json), [`proofs/ANTI_SURGE_V31_REPORT.json`](./proofs/ANTI_SURGE_V31_REPORT.json), [`proofs/LOSSLESS_200X_V32_REPORT.json`](./proofs/LOSSLESS_200X_V32_REPORT.json), and [`proofs/OMNI_MIND_V40_REPORT.json`](./proofs/OMNI_MIND_V40_REPORT.json).

---

## Citation

```bibtex
@software{chan2026hills,
  author       = {Chan, Wing Hong},
  title        = {{HILLS}: Hardware-Integrated Lossless Lowering Specification},
  year         = {2026},
  version      = {4.0.0},
  note         = {Independent Researcher, Hong Kong},
  license      = {MIT}
}
```
