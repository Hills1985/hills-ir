[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25801905.svg)](https://doi.org/10.5281/zenodo.25801905)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![ORCID](https://img.shields.io/badge/ORCID-0009--0005--6666--8470-brightgreen.svg)](https://orcid.org/0009-0005-6666-8470)

# HILLS: Hardware-Integrated Lossless Lowering Specification (`v6.3.0`)

**Author:** Wing Hong Chan (Hong Kong, ORCID: [0009-0005-6666-8470](https://orcid.org/0009-0005-6666-8470))  
**License:** MIT (see [`LICENSE`](./LICENSE) and [`CITATION.cff`](./CITATION.cff))

**HILLS** is a **Narrow-Waist Proof-Carrying Intermediate Specification** ("書同文": *many surface dialects, one formally verified semantic core*) and deterministic runtime for cross-target simulation and ternary (`{-1, 0, +1}`, BitNet b1.58) neural inference across **11 lossless targets**: **W3C WebAssembly (`.wasm` with linear memory & loops)**, **Java 8–21+ JVM (`.java`)**, **Go 1.20+ (`Golang`, `.go`)**, **C# / .NET CLR (`.cs`)**, **JavaScript (`.mjs`)**, **Python 3 (`.py`)**, **Portable UB-Free ANSI C99 / ISO C++ `extern "C"` (`.c`)**, **`#![forbid(unsafe_code)]` Safe Rust (`.rs`)**, **WebGPU (`.wgsl`)**, **Luau (`.luau`)**, and **synthesizable `II = 1` loop-unrolled Verilog-2005 RTL (`.v`)**.

---

## 0. Hourglass Narrow-Waist Architecture (`v3.0.0`)

Instead of forcing every domain to adopt one monolithic surface language, HILLS keeps host OS/UI shells in their native languages while unifying deterministic compute and ternary AI kernels at an alpha-normalized, formally verified narrow waist:

1. **Upper Hourglass (5 Surface Frontends → 1 Name-Invariant Semantic SHA-256):** Identical algorithms authored in **Python**, **TypeScript/JS**, **Java**, **ANSI C99**, or **`.hills`** — *even with completely different function names, variable names, and commutative operand orders* — normalize to the exact same Alpha-Canonical HILLS-IR (`src/hills_narrow_waist.mjs`).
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
7. **Commercial SDK, 105,000-Case Adversarial Fuzzer, Offline `.wasm` Showroom, & Dual-Gear `INT8->INT32` Tensor-Core GPU Dispatch (`v4.1.0`)**
   - **Zero-Dependency `npm` & `PyPI` Packaging:** Includes `package.json`, TypeScript definitions (`types/index.d.ts`), `pyproject.toml`, `hills` CLI (`bin/hills.mjs`), `105,000`-case adversarial fuzzer (`0` crashes), and a 100% offline zero-CDN interactive `.wasm` showroom (`demo/index.html`).
   - **High-Concurrency GPU Cliff Eliminated (`Batch = 64..512`):** Pairs warp-tiled low-batch `2-bit __dp4a` (Gear 1: `9.36x` vs `cuBLAS FP16` at `Batch=1` on `L4`, `1.56x` on `A100`) with on-GPU `2-bit -> int8` unpacking into **NVIDIA Hardware `INT8 -> INT32` Tensor Cores** (`cublasGemmEx` `CUBLAS_COMPUTE_32I`, Gear 2: **`1.07x–1.17x` faster than `cuBLAS FP16` at `Batch = 256..512`** on `Tesla T4` with `0-bit` integer exactness and `8.0x` VRAM weight compression).
   - **End-to-End 24-Layer Pretrained LLM PTQ Rescue (`$0` Retraining):** Converts all `168` linear layers (`357.8M` bulk weights) of `Qwen/Qwen2.5-Coder-0.5B-Instruct` in `0.57 s`, rescuing Perplexity from naive 2-bit collapse (`235,694.0`) back to **`1.758`** (3-stage `LoD`, `3.1x` shrink) / **`3.033`** (2-stage `LoD`, `4.5x` shrink) vs `1.269` original `FP16`.
8. **Aerospace TMR/SEU, `32 MiB` On-Chip Automotive SRAM Wall, & Humanoid Robotics Wattmeter Suite (`v4.2.0`)**
   - **3-Substrate Aerospace TMR (`gcc` C99 + Safe Rust + `iverilog` Verilog RTL):** Achieves `0` bit mismatches over `3,600` 60Hz powered-landing frames (vs `1,222` false hardware-fault alarms starting at frame `19` in 2-compiler `Float32`) and masks `1,000 / 1,000` (`100%`) injected cosmic-ray SEU bit-flips (`proofs/COLAB_AEROSPACE_EV_ROBOTICS_V42_CERT.json`).
   - **`32.0 MiB` On-Chip NPU SRAM Wall (`0` `FP8/BF16`):** Compresses a `91.62 MiB` (`45.81 MiB` INT8) 8-camera BEV 12-waypoint planner into **`26.30 MiB`** (`82.2%` of `32 MiB` SRAM) with `0.9496` trajectory cosine agreement vs `0.1529` naive 2-bit.
   - **Humanoid Visuomotor Hardware Wattmeter & `1,000 Hz` Torque Anti-Surge:** Measured **`4.05x` lower compute energy (`16.75 -> 4.14 J / 1,000 steps`)** and **`4.87x` lower latency** on `NVIDIA L4` hardware power sensors, with `0-bit` C99-vs-Verilog torque slew (`<= 6 Nm/ms`) and `85 °C` thermal derating parity.
9. **100% Clean-Slate App Rewrite Compiler & Z3 `2^128` Bisimulation Equivalence Gate (`v4.3.0`)**
   - **Formal Translation Validation (`UNSAT` = `100%` Behavioral Equivalence):** Symbolically proves in Z3 that a 100% rewritten `.hills` kernel matches the legacy specification across all $2^{128}$ states (automatically catching missing domain rules via `SAT` counterexamples before code emission).
   - **Exported Zero-Copy `.wasm` Memory, `sadd32` (`+-2,147 km` at `1 mm`), & Standalone App Emitter:** Adds 64-bit-intermediate `sadd32` across all 9 targets, exports `"memory"` from `.wasm` for zero-copy Canvas/Audio/HUD reading (`src/hills_host_shell_v43.mjs`), interns `@sym("...")` trilingual dialogue IDs, proves `CRDT max()` zero-downgrade save migration (`UNSAT`), and compiles standalone zero-legacy-JS HTML5 `.wasm` apps (`compileStandaloneFullAppHtml`).
   - **Colab `NVIDIA L4` Aerospace Qualification Certificate (`proofs/COLAB_AEROSPACE_GRADE_V43_CERT.json`):** Audits the generated flight/traction kernel against **NASA JPL Power-of-Ten / DO-178C Level-A** structural rules (`0` recursion, `0` dynamic allocation, `0` floats, `0` unbounded loops), compiles with `gcc -std=c99 -O3 -Wall -Wextra -Wpedantic -Werror` and `#![forbid(unsafe_code)]` `rustc -O -D warnings` (`0` warnings, `0-bit` diff), simulates a synthesized **3-Lane Hardware RTL Voter (`hills_tmr3_voter`)** in `iverilog` across `10,000` cosmic-ray SEU bit-flip trials (`100%` fault masking & exact faulty-lane diagnosis), and stress-tests **`10,000,000` concurrent `L4` GPU flight/traction states** (`46.3` hours of `60 Hz` mission physics) with `0` safety-envelope violations.
10. **`100.000%` Zero-Loss Balanced-Ternary Progressive `LoD` & Exact Self-Speculative Verifier (`v4.4.0`)**
   - **Bijective Multiplierless Weight Decomposition (`K = 5` `Int8` `[-121..+121]` to `K = 11` Full `Int16` `[-32768..+32767]`):** Decomposes arbitrary unguarded `Int8 / Int16` fixed-point weights uniquely into $K$ balanced-ternary planes ($W = \sum_{j=0}^{K-1} 3^j T_j$, Z3 `UNSAT`, `0-bit` reconstruction error) evaluated via multiplierless Horner shift-add (`(acc << 1) + acc + planeDot`).
   - **Hot-VRAM / Cold-RAM Two-Tier Progressive `Argmax` Sieve (`src/hills_v44_exact_100pct.mjs`):** Packs sparse MSB outlier planes (`< 0.9 bpw` COO) + primary bulk ternary plane (`~2.8–5.1 bpw` total in Hot VRAM) while keeping fine LSB tail planes in cheap Host RAM; uses Z3-proven (`UNSAT`) `O(1)` row-$\ell_\infty$ and `O(cols/32)` tile-$\ell_\infty$ bounds anchored on the provisional leader's exact score to skip **`> 90%–96.5%`** of Cold RAM tail reads while guaranteeing **`100.000%` identical Top-1 token selection** (`0` mismatches vs naive direct `2-bit`'s `4.5%` collapse on heavy-tailed unguarded weights).
   - **Multi-Layer `100.000%` Lossless Self-Speculative Draft-and-Verify:** Drafts tokens in Hot VRAM and verifies against the exact $K$-plane model with deterministic first-mismatch rollback (`Z3 UNSAT`, `max_token_diff === 0`, `$0` retraining).
   - **Scope note:** exactness is relative to the `Int8 / Int16` fixed-point model (not the original FP16), the sieve applies to the final `argmax` head (greedy decoding), and benchmarks use synthetic heavy-tailed weights; real-model wall-clock results are pending.
11. **Python Bridge & JSON Shell for Hybrid AI Skills (`v4.5.0`)**
   - `src/hills_bridge.py`: `load_kernel("k.hills")` returns a Python callable (strict `i32` argument checks); `call_json` accepts `{"args"}`, `{"named"}` or `{"batch"}`; CLI `run / parity / info` prints JSON for skills in any language. Generated Python is cached by source SHA-256, so Node.js is needed only for the first compile.
   - Verified Python target vs `.wasm` target over `6,014` boundary + random cases with `0` mismatches (`proofs/PYTHON_BRIDGE_V45_REPORT.json`); example hybrid skill in `examples/hybrid_skill/` (natural-language `SKILL.md` + Python glue + verified `.hills` scoring rule).
12. **Formally Specified Integer AI Operators (`v4.6.0`)**
   - `softmaxIntQ15` (base-2 Q4 exponent LUT, Q15 output), `rmsNormInt8` (exact `isqrt`, round-half-away), and `causalAttentionInt8` (causal mask + KV cache), implemented identically in JavaScript (`src/hills_ai_ops_v46.mjs`), Python (`src/hills_ai_ops.py`) and ANSI C99 (`src/hills_ai_ops_v46.c`, no floats / no allocation / no recursion).
   - 8 SMT lemmas (LUT index range, positive denominator, probability-sum bounds, monotonicity, half-ULP rounding for all 127 reachable denominators, bounded non-zero RMS, causal KV index safety, attention output within Int8 without clamping): **Z3 8/8 `UNSAT`; CVC5 7/8 `UNSAT`** (the non-linear sum-bound lemma returns `UNKNOWN` on CVC5 within 20 s). Some lemmas are proven for small fixed sizes (`n = 3..8`); general sizes are covered by tests.
   - Exhaustive checks over complete reachable domains (exp2 LUT monotonicity, `isqrt` for every input `1..16130`), JS-vs-Python `0` mismatches over `6,005` boundary + random vectors (C99 parity runs in CI with `gcc -Wpedantic -Werror`), and a 2-layer integer mini-Transformer (RMSNorm + attention + KV cache + MLP, random weights) whose 24 generated tokens and per-step hidden-state digests match exactly between JS and Python (`proofs/AI_OPS_V46_REPORT.json`).
13. **`14 / 14` General-$N$ Dual-Solver (`Z3` + `CVC5`) `100% UNSAT` AI ISA, 5-Substrate (`JS` / `Python` / `C99` / `Safe Rust` / `CUDA`) Parity, & `.hlp` Proof-Carrying Model Importer (`v5.0.0`)**
   - **Zero `UNKNOWN` Dual-Solver Formal Proofs (`14/14 Z3 UNSAT` + `14/14 CVC5 UNSAT`):** Eliminates fixed-$n$ and nonlinear solver timeouts via Euclidean division remainder identities, proving general-$N$ (`N, T <= 65,536`) softmax probability sum bounds, general-$T$ attention Int8 output bounds, RoPE exact `pos = 0` identity & $90^\circ$ orthogonality, SiLU/GELU rational LUT antisymmetry, Top-K/Top-P nucleus sampling bounds & `topK = 1` argmax reduction, and full multi-layer `INT64` overflow safety (`proofs/COMPLETE_FORMAL_V50_REPORT.json`).
   - **5-Substrate Integer AI ISA (`RoPE` + `SiLU/GELU` + `Top-K/Top-P` + `Softmax` + `RMSNorm` + `Causal Attention`):** Implemented bit-identically across JavaScript (`src/hills_ai_ops_v46.mjs`), Python (`src/hills_ai_ops.py`), ANSI C99 (`src/hills_ai_ops_v46.c`), `#![forbid(unsafe_code)]` Safe Rust (`src/hills_ai_ops_v50.rs`), and native NVIDIA CUDA C++ (`src/hills_ai_ops_v50.cu`), verified on Colab `NVIDIA L4` (`proofs/COLAB_5SUBSTRATE_V50_CERT.json`) with `0` bit mismatches across all `5,120+` operator vectors and `327,680` GPU batch elements.
   - **`.hlp` Proof-Carrying Package & `.safetensors / PyTorch / ONNX` Importer (`src/hills_importer.py`):** Converts `.safetensors` binaries, live PyTorch `nn.Module` / `state_dict`, or ONNX initializers into cryptographically sealed `.hlp` v1 bundles embedding standalone **SMT-LIB2 (`.smt2`)** proof scripts independently verified `UNSAT` by Z3 and CVC5 (`hills import-hlp` / `hills verify-hlp`), plus a 12-suite one-command master runner (`npm test` -> `proofs/verify_master_suite_v50.py`).
14. **Portable Single-File Checker for Any AI (`v5.1.0`)**
   - `dist/hills_portable.py` (about 52 KB, Python standard library only; built by `tools/build_portable.py` from the tested sources): an AI writes one restricted Python function with `@requires` / `@ensures`; the lenient front end lowers it (e.g. `min(max(x, lo), hi)` becomes `clamp`), emits canonical `.hills`, and checks 32-bit overflow and `@ensures`. With `z3-solver` installed it gives a bit-vector proof; without it, exhaustive checking when the input domain is small, otherwise boundary + random testing labelled `TESTED` (not proven). Every failure returns a concrete failing input and a fix instruction. It also verifies `.hlp` packages (SMT-LIB2 checks are skipped when Z3 is absent).
   - `docs/HILLS_AI_PROMPT_CARD.md` (about 456 tokens, estimated as characters / 4) for pasting into any AI.
   - Verification (`proofs/PORTABLE_V51_REPORT.json`): 12 typical AI mistakes are each caught and a corrected version passes; Z3 and no-Z3 modes agree 12/12; the portable interpreter matches the real HILLS compiler's `.wasm` and compiled Python targets over 17,135 inputs with 0 differences; a 1-weight `.hlp` tamper is rejected in a no-site-packages Python.
   - Compiler fixes found by this work: `.wasm` now supports `/`, `%`, `abs` and uses fresh scratch locals per call site (nested `clamp` / `sadd32` previously shared scratch locals); Luau gains `/`, `%`, `abs` and exact 32-bit multiplication; Verilog and WGSL gain `abs` (Verilog also `/`, `%`).
   - Not measured yet: how often each AI model writes a passing kernel on the first attempt.
15. **Overflow-Proof Saturating & 64-Bit Cross-Product ISA + `qmul16` Overflow Guard (`v5.2.0`)**
   - **`qmul16` Overflow Closed:** Both the Z3 bit-vector verifier and the portable reference interpreter now catch 32-bit overflows on `(a * b) >> 16` (`13 / 13` mistake cases caught and repaired).
   - **`ssub32(a, b)`, `smul32(a, b)`, and `mul_cmp(a, b, c, d)` Across All 9 Targets:** Adds 32-bit saturating subtraction/multiplication and exact 64-bit cross-product comparison (`a * b` vs `c * d` -> `1 / -1 / 0`, proven `UNSAT` over all $2^{64}$ pairs in Z3 including the 16-bit-limb `mul64` algorithm used by 32-bit-only WGSL and Luau).
   - **Executed Hardware & Native Verification (`proofs/COLAB_OVERFLOW_PROOF_V52_CERT.json`):** Compiles and executes an adversarial kernel combining `/`, `%`, `abs`, `sadd32`, `ssub32`, `smul32`, `mul_cmp`, and nested `clamp` across `.wasm` (`576 B`), Python, `gcc -std=c99 -Wpedantic -Werror`, `#![forbid(unsafe_code)] rustc -D warnings`, and `iverilog -g2005` Verilog-2005 RTL simulation over `2,048` 32-bit boundary + random vectors with **`0` mismatches** (WGSL and Luau outputs are verified algebraically via Z3 $2^{64}$ limb equivalence).
16. **Java JVM Target #10, Go Target #11, 5-Dialect Semantic Convergence, & 12 Deep `100%`-Accuracy Bugfixes (`v5.3.0`)**
   - **Java Frontend + Java Target #10 & Go Target #11 (`emitJava`, `emitGo`, `compileNarrowWaistAll11`):** Accepts `public static int fn(...)` Java methods as a 5th surface frontend converging to the exact same `semanticSha256` as `.hills`, Python, TypeScript, and C99, and lowers to overflow-guarded Java 8–21+ bytecode (`_sdiv`, `_srem`, 64-bit `long` `qmul16/sadd32/ssub32/smul32/mul_cmp`, native `>>>`), shift-masked & panic-free Go 1.20+ (`uint32(b)&31` eliminating Go's negative-shift panic and `>=32` divergence), and ISO C++ `extern "C"` linkage in `.c`. Machine-executed via OpenJDK `javac` + `java` alongside `.NET` `csc.exe`, `.wasm`, JS, and Python over `2,048` 32-bit adversarial vectors with `0` bit mismatches (`proofs/ALL10_BUGFIXES_V53_REPORT.json`).
   - **12 `100%`-Accuracy & Cross-Language Bugs Closed:** Fixes `clampI32` unsigned bound coercion, `exp2NegQ4ToQ16` `diff >= 2^31` wrap/crash, `intAttentionSingleHead` `INT32_MIN` initialization, `intGruCellQ16` `<< 9` 32-bit shift wrap on `|raw| >= 2^22`, WGSL `hills_qmul16` 16-bit-limb cross-carry drop (`Z3 2^64 UNSAT`), Luau `_qmul16` IEEE-754 `> 2^53` precision loss, WGSL `hills_sdiv/srem` `INT32_MIN / -1` guard (`Z3 2^64 UNSAT`), Python frontend `x & 1 == 0` precedence & `//` division comment-stripping bug + `> INT32_MAX` literal overflow check, `INT32_MIN` literal lowering across Verilog/C#/Java/Rust/WGSL, out-of-range shift counts (`< 0` or `> 31`) in `hills_portable_core.py` (`14 / 14` mistake cases), cross-language keyword & builtin shadowing (`out`, `byte`, `select`, `math`, `bit32`, `out_o`, `final`), and C++ `extern "C"` / Go shift-mask guards.
17. **Dead Scratch-Arena Elimination, Zero-`BigInt` JS Emitter, Luau Native JIT Fix, & `10,000,000,000`-Vector (`3.2 x 10^11` Bits) 14-Engine Colab Cross-Check (`v5.4.0`)**
   - **Dead Scratch-Arena Elimination & Zero-`BigInt` ES2022 Target:** Statically omits per-call `_mem[256]` (`1 KiB`) allocation and zeroing across all backends whenever a kernel does not call `mem_load` / `mem_store` (saving `10.24 TiB` of dead memory writes per `10^{10}` calls and shrinking `.wasm` binaries), replaces heap `BigInt` allocations in `emitJs` with Z3-proven 16-bit-limb `Number` arithmetic, adds `(void)param;` unused-parameter hygiene in `emitC99` for `gcc -Wextra -Werror`, and fixes multi-local Luau declaration syntax (`local x = 0` per line) caught by live Roblox `luau --codegen` execution.
   - **`10,000,000,000`-Vector (`320 Billion` Output Bits) Mutual Cross-Check Across 14 Hardware, GPU, Native, & VM Engines (`proofs/COLAB_10BILLION_12ENGINE_V54_CERT.json`, `proofs/COLAB_L4_AND_T4_10B_COMBINED_V54_SUMMARY.json`):**
     - **`10,000,000,000` vectors (`i = 0 .. 9,999,999,999`):** Verified bit-identical (`128-bit` abelian digest `293748c4ea9e031c3f8b757e58da9a14`, **`0` bit mismatches**) across **6 distinct GPU & compiled substrates** — **NVIDIA `L4` (`sm_89` Ada Lovelace CUDA, `0.988 s`)**, **NVIDIA `Tesla T4` (`sm_75` Turing CUDA, `1.455 s`)**, **ANSI C99 (`gcc -O3 -Wpedantic -Werror`)**, **ISO C++17 (`g++ -O3 -Wpedantic -Werror`)**, **`#![forbid(unsafe_code)]` Safe Rust (`rustc -O`)**, and **Go 1.20+ (`go build`)**.
     - **`100,000,000` vectors (`i = 0 .. 99,999,999`):** Verified bit-identical (`128-bit` digest `9a34676c161a408c70c4ec144d80df9c`, **`0` bit mismatches**) across **all 12 fast/JIT/RTL engines** (the 6 above plus **OpenJDK Java**, **Mono/.NET C#**, **W3C WebAssembly `.wasm`**, **Node V8 JavaScript `.mjs`**, **PyPy3 Python**, **Roblox `luau --codegen` Native JIT**, and **Verilator-compiled Synthesizable Verilog-2005 Hardware RTL**).
     - **`1,000,000` / `200,000` vectors:** Cross-checked against standard **CPython 3** (`1,000,000` vectors, `3e7bc7ed6d5fbc33b0fc2f34cb699910`, `0` mismatches) and **Icarus Verilog (`iverilog -g2005` + `vvp`)** cycle-accurate gate simulation (`200,000` vectors, `0` mismatches).
18. **Four Specification & Host-Boundary Accuracy Guards (`v5.5.0`)**
   - **`@golden(...)` Within-Range Specification Contract (`src/hills_portable_core.py`, `dist/hills_portable.py`):** Catches non-overflowing formula/rounding bugs inside valid `@ensures` bounds (e.g. `// 256` truncation-toward-zero vs `>> 8` floor-toward-$-\infty$ on negative inputs) before code emission.
   - **`.hlp` Quantization Error Audit (`src/hills_importer.py`):** Preserves pre-quantized integer weights with `0.0` loss (`is_exact_lossless_import: true`) while honestly measuring and cryptographically sealing `max_reconstruction_abs_error` and `rmse` inside `package_sha256` when importing floating-point checkpoints.
   - **Strict Host I/O Dirty-Data Gate (`sanitizeHostI32` / `sanitize_host_i32` / `HillsZeroCopyHostBridge`):** Rejects SQL `NULL`, R `NA`, JS `NaN`/`undefined`/booleans/non-integral floats/scientific strings (`"0e123"`), and `>32-bit` / `>2^53` integers at the WASM and Python bridge boundary (with optional explicit `nullAs` / `null_as` `COALESCE` policy).
   - **Jitter-Invariant Fixed-Timestep Clock & Stateless `detRand32(seed, tick)` (`HillsDeterministicClock`):** Eliminates `Date.now()` and `Math.random()` divergence across concurrent/multi-node hosts using the `10^{10}`-vector-verified Murmur3 `h32` bijective mixer (`proofs/FOUR_BOUNDARY_GUARDS_V55_REPORT.json`).

---

## 3. Scope & Physical Boundaries

- **Not a replacement for GPU Tensor-Core training:** Large-batch dense training and high-concurrency FP8/FP16 server batching remain better served by native GPU Tensor Cores (`cuBLAS` / `PyTorch`).
- **Capacity vs. peak batch compute:** On memory-constrained devices (browsers, edge CPUs, single-GPU VRAM cliffs, FPU-less microcontrollers, and custom FPGAs/ASICs), ternary compression reduces memory-bandwidth traffic and gate area; at ultra-large compute-bound GPU batch sizes, software unpacking cannot exceed native hardwired FP8 Tensor-Core peak FLOP/s.

---

## 4. One-Command Reproduction

Requirements: Node.js `>= 20`, Python `>= 3.10`, `pip install z3-solver cvc5 yowasp-yosys`.

```bash
python proofs/verify_formal_z3_and_yosys.py --yosys-python "$(which yowasp-yosys)" --compact
python proofs/verify_narrow_waist_v2.py --yosys-python "$(which yowasp-yosys)" --compact
python proofs/verify_narrow_waist_v3.py --yosys-python "$(which yowasp-yosys)" --compact
python proofs/verify_anti_surge_v31.py --yosys-python "$(which yowasp-yosys)" --compact
python proofs/verify_lossless_200x_v32.py --compact
python proofs/verify_v4_omni_mind.py --yosys-python "$(which yowasp-yosys)" --compact
python proofs/verify_commercial_sdk_fuzz_v41.py --compact
python proofs/verify_aerospace_ev_robotics_v42.py --compact
python proofs/verify_full_rewrite_guards_v43.py --yosys-python "$(which yowasp-yosys)" --compact
python proofs/verify_exact_100pct_v44.py --compact
python proofs/verify_python_bridge_v45.py --compact
python proofs/verify_ai_ops_v46.py --compact
python proofs/verify_v50_complete_formal.py --compact
python proofs/verify_master_suite_v50.py --compact
python dist/hills_portable.py selftest
```

Full machine-verifiable proof outputs are written to [`proofs/FORMAL_VERIFICATION_REPORT.json`](./proofs/FORMAL_VERIFICATION_REPORT.json), [`proofs/NARROW_WAIST_V2_REPORT.json`](./proofs/NARROW_WAIST_V2_REPORT.json), [`proofs/NARROW_WAIST_V3_REPORT.json`](./proofs/NARROW_WAIST_V3_REPORT.json), [`proofs/ANTI_SURGE_V31_REPORT.json`](./proofs/ANTI_SURGE_V31_REPORT.json), [`proofs/LOSSLESS_200X_V32_REPORT.json`](./proofs/LOSSLESS_200X_V32_REPORT.json), [`proofs/OMNI_MIND_V40_REPORT.json`](./proofs/OMNI_MIND_V40_REPORT.json), [`proofs/COMMERCIAL_SDK_FUZZ_V41_REPORT.json`](./proofs/COMMERCIAL_SDK_FUZZ_V41_REPORT.json), [`proofs/COLAB_COMMERCIAL_V41_SOLVE_ALL_CERT.json`](./proofs/COLAB_COMMERCIAL_V41_SOLVE_ALL_CERT.json), [`proofs/COLAB_AEROSPACE_EV_ROBOTICS_V42_CERT.json`](./proofs/COLAB_AEROSPACE_EV_ROBOTICS_V42_CERT.json), [`proofs/FULL_REWRITE_BISIM_V43_REPORT.json`](./proofs/FULL_REWRITE_BISIM_V43_REPORT.json), [`proofs/COLAB_AEROSPACE_GRADE_V43_CERT.json`](./proofs/COLAB_AEROSPACE_GRADE_V43_CERT.json), [`proofs/EXACT_100PCT_V44_REPORT.json`](./proofs/EXACT_100PCT_V44_REPORT.json), [`proofs/PYTHON_BRIDGE_V45_REPORT.json`](./proofs/PYTHON_BRIDGE_V45_REPORT.json), [`proofs/AI_OPS_V46_REPORT.json`](./proofs/AI_OPS_V46_REPORT.json), [`proofs/COMPLETE_FORMAL_V50_REPORT.json`](./proofs/COMPLETE_FORMAL_V50_REPORT.json), [`proofs/COLAB_5SUBSTRATE_V50_CERT.json`](./proofs/COLAB_5SUBSTRATE_V50_CERT.json), [`proofs/PORTABLE_V51_REPORT.json`](./proofs/PORTABLE_V51_REPORT.json), [`proofs/COLAB_OVERFLOW_PROOF_V52_CERT.json`](./proofs/COLAB_OVERFLOW_PROOF_V52_CERT.json), and [`proofs/MASTER_SUITE_V50_REPORT.json`](./proofs/MASTER_SUITE_V50_REPORT.json).

---

## Citation

```bibtex
@software{chan2026hills,
  author       = {Chan, Wing Hong},
  title        = {{HILLS}: Hardware-Integrated Lossless Lowering Specification},
  year         = {2026},
  version      = {5.2.0},
  note         = {Independent Researcher, Hong Kong},
  license      = {MIT}
}
```


## Zenodo Permanent Archive & 4-Page Preprint
- **DOI**: https://doi.org/10.5281/zenodo.25801905
- **Quick CLI Check**: `node bin/hills.mjs --version` and `npm test`
