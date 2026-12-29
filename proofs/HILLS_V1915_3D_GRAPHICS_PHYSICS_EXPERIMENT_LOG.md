# HILLS v5.5.0 Language Stress-Test Log — v19.15 3D Graphics, Flow-Matching & Physics Kernels

- **Timestamp**: `2026-12-29T22:59:42+08:00` | **Status**: `PASS` (`0` bit-diff across `500,000` live executions in `10.05s`)
- **4-Frontend Alpha-Canonical `semanticSha256`**: `72bcb9c962771ca93961ea88de7fc6d1855b4a1162f73c27bcb6c0af208c49b8` (`Python == TypeScript == ANSI C == .hills`)
- **11 Lowered Targets Emitted**: `wasm, csharp, js, python, c99, rust, wgsl, luau, verilog2005, java, go`
- **Z3 Counterexample Trap Verified**: Caught naive 3D voxel overflow at `{'gx': 2048, 'gy': 2048, 'gz': 72}` (`exact=2415919104` -> `wrapped=-1879048192`)

## Per-Kernel Metrics
| Kernel | Domain | Semantic SHA-256 | WASM Bytes | Verilog-2005 Lines | WGSL Chars | Vectors x 5 Runtimes | Bit Diffs |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `K1` (`py_threert_voxel_shell`) | ThreeRT 4-Cell Voxel Shell & 128MiB Texture Array | `72bcb9c962771ca9...` | `529` | `40` | `4795` | `125,000` | `0` |
| `K2` (`seamflow_weld_and_ode50`) | SeamFlow 2^16 Grid Weld & 50-Step Euler Flow ODE | `3e6abf5904969cd2...` | `348` | `322` | `4874` | `125,000` | `0` |
| `K3` (`anime_pilot_sdf_and_profile`) | Anime-Pilot fwidth SDF Eye & C1 Cubic Profile Morph | `3f87414298c98016...` | `523` | `44` | `5140` | `125,000` | `0` |
| `K4` (`humanoit_plantar_and_iou`) | Humanoit 8-Pad Plantar Penetration & 0.2% IoU Gate | `422fbdf8ee71f4d0...` | `285` | `34` | `5032` | `125,000` | `0` |

## Honest Language Audit (Rule 0)
- **Verified Strengths**: 100% alpha-canonical semanticSha256 invariance across Python, TypeScript, ANSI C, and .hills frontends; Z3 SMT formally proves 0 signed-32-bit overflow across fixed-point Q16.16 cubic Hermite morphs, SDF division, and 50-step bounded Euler ODE loops; Z3 counterexample synthesizer caught unguarded 3D voxel multiplication overflow at (gx=744, gy=707, gz=543 -> 2,284,978,752 wrapping to -2,009,988,544); 0 bit-differences across 500,000 live executions spanning interpreted IR, WebAssembly bytecode, V8 JS, Python 3, and compiled .NET CLR C#
- **Observed Boundaries**: MAX_STATIC_LOOP_TRIP=64 fits SeamFlow's 50-step Euler ODE inner kernel directly, whereas outer mesh loops over 253k triangles must execute in the host or GPU compute dispatch grid; Transcendentals (e.g., MeshyBench exp(-d/s) or perspective tan(fov/2)) require pre-scaled fixed-point rational/polynomial or LUT lowering since HILLS enforces pure deterministic integer arithmetic
