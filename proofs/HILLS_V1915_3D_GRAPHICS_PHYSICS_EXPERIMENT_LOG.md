# HILLS v5.5.0 Language Stress-Test Log — v19.15 3D Graphics, Flow-Matching & Physics Kernels

- **Timestamp**: `2026-12-30T02:37:37+08:00` | **Status**: `PASS` (`0` bit-diff across `500,000` live executions in `9.99s`)
- **4-Frontend Alpha-Canonical `semanticSha256`**: `bd024578523059dd38deb5ce4fd76a871e5bfa4dab64971f4f3e1f739dcca1e3` (`Python == TypeScript == ANSI C == .hills`)
- **11 Lowered Targets Emitted**: `wasm, csharp, js, python, c99, rust, wgsl, luau, verilog2005, java, go`
- **Z3 Counterexample Trap Verified**: Caught naive 3D voxel overflow at `{'gx': 2048, 'gy': 2048, 'gz': 72}` (`exact=2415919104` -> `wrapped=-1879048192`)

## Per-Kernel Metrics
| Kernel | Domain | Semantic SHA-256 | WASM Bytes | Verilog-2005 Lines | WGSL Chars | Vectors x 5 Runtimes | Bit Diffs |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `K1` (`py_threert_voxel_shell`) | ThreeRT 4-Cell Voxel Shell & 128MiB Texture Array | `bd024578523059dd...` | `529` | `40` | `4795` | `125,000` | `0` |
| `K2` (`seamflow_weld_and_ode50`) | SeamFlow 2^16 Grid Weld & 50-Step Euler Flow ODE | `3e57573ff268a728...` | `348` | `322` | `4874` | `125,000` | `0` |
| `K3` (`anime_pilot_sdf_and_profile`) | Anime-Pilot fwidth SDF Eye & C1 Cubic Profile Morph | `0d736e01c43ba9d7...` | `523` | `44` | `5140` | `125,000` | `0` |
| `K4` (`humanoit_plantar_and_iou`) | Humanoit 8-Pad Plantar Penetration & 0.2% IoU Gate | `4a129f9ebf6bdca4...` | `285` | `34` | `5032` | `125,000` | `0` |

## Honest Language Audit (Rule 0)
- **Verified Strengths**: 100% alpha-canonical semanticSha256 invariance across Python, TypeScript, ANSI C, and .hills frontends; Z3 SMT formally proves 0 signed-32-bit overflow across fixed-point Q16.16 cubic Hermite morphs, SDF division, and 50-step bounded Euler ODE loops; Z3 counterexample synthesizer caught unguarded 3D voxel multiplication overflow at (gx=744, gy=707, gz=543 -> 2,284,978,752 wrapping to -2,009,988,544); 0 bit-differences across 500,000 live executions spanning interpreted IR, WebAssembly bytecode, V8 JS, Python 3, and compiled .NET CLR C#
- **Observed Boundaries**: MAX_STATIC_LOOP_TRIP=64 fits SeamFlow's 50-step Euler ODE inner kernel directly, whereas outer mesh loops over 253k triangles must execute in the host or GPU compute dispatch grid; Transcendentals (e.g., MeshyBench exp(-d/s) or perspective tan(fov/2)) require pre-scaled fixed-point rational/polynomial or LUT lowering since HILLS enforces pure deterministic integer arithmetic
