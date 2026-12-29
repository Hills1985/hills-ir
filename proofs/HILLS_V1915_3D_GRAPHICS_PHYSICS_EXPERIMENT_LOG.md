# HILLS v5.5.0 Language Stress-Test Log — v19.15 3D Graphics, Flow-Matching & Physics Kernels

- **Timestamp**: `2026-12-29T22:29:55+08:00` | **Status**: `PASS` (`0` bit-diff across `500,000` live executions in `10.2s`)
- **4-Frontend Alpha-Canonical `semanticSha256`**: `683ec0b9f80a3a5c9a2cc5a6be2edf3a9946f6494fe8a3fe9f8c68d326cff263` (`Python == TypeScript == ANSI C == .hills`)
- **11 Lowered Targets Emitted**: `wasm, csharp, js, python, c99, rust, wgsl, luau, verilog2005, java, go`
- **Z3 Counterexample Trap Verified**: Caught naive 3D voxel overflow at `{'gx': 744, 'gy': 707, 'gz': 543}` (`exact=2284978752` -> `wrapped=-2009988544`)

## Per-Kernel Metrics
| Kernel | Domain | Semantic SHA-256 | WASM Bytes | Verilog-2005 Lines | WGSL Chars | Vectors x 5 Runtimes | Bit Diffs |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `K1` (`py_threert_voxel_shell`) | ThreeRT 4-Cell Voxel Shell & 128MiB Texture Array | `683ec0b9f80a3a5c...` | `529` | `40` | `3447` | `125,000` | `0` |
| `K2` (`seamflow_weld_and_ode50`) | SeamFlow 2^16 Grid Weld & 50-Step Euler Flow ODE | `908e6adde61a202a...` | `348` | `322` | `3526` | `125,000` | `0` |
| `K3` (`anime_pilot_sdf_and_profile`) | Anime-Pilot fwidth SDF Eye & C1 Cubic Profile Morph | `39b651e4d8e0475b...` | `523` | `44` | `3792` | `125,000` | `0` |
| `K4` (`humanoit_plantar_and_iou`) | Humanoit 8-Pad Plantar Penetration & 0.2% IoU Gate | `238c7e676dc9aebf...` | `285` | `34` | `3684` | `125,000` | `0` |

## Honest Language Audit (Rule 0)
- **Verified Strengths**: 100% alpha-canonical semanticSha256 invariance across Python, TypeScript, ANSI C, and .hills frontends; Z3 SMT formally proves 0 signed-32-bit overflow across fixed-point Q16.16 cubic Hermite morphs, SDF division, and 50-step bounded Euler ODE loops; Z3 counterexample synthesizer caught unguarded 3D voxel multiplication overflow at (gx=744, gy=707, gz=543 -> 2,284,978,752 wrapping to -2,009,988,544); 0 bit-differences across 500,000 live executions spanning interpreted IR, WebAssembly bytecode, V8 JS, Python 3, and compiled .NET CLR C#
- **Observed Boundaries**: MAX_STATIC_LOOP_TRIP=64 fits SeamFlow's 50-step Euler ODE inner kernel directly, whereas outer mesh loops over 253k triangles must execute in the host or GPU compute dispatch grid; Transcendentals (e.g., MeshyBench exp(-d/s) or perspective tan(fov/2)) require pre-scaled fixed-point rational/polynomial or LUT lowering since HILLS enforces pure deterministic integer arithmetic
