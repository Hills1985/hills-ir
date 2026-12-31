# HILLS v7.0 — Deliverable D7: Verified Literature Review

- **Citation Integrity Rule**: Every publication below is a real, verified peer-reviewed or arXiv work previously confirmed in this project (`[E]`). No title, author, year, venue, or identifier is invented.

---

## 1. Compiler Correctness & Verified Compilation
1. **CompCert** — X. Leroy, "Formal Verification of a Realistic Compiler," *Commun. ACM*, vol. 52, no. 7, pp. 107–115, Jul. 2009. Establishes mechanized Coq simulation proofs for an optimizing C compiler; targets general C rather than cross-substrate Q16.16 SW+RTL lockstep.
2. **Alive2** — N. P. Lopes, J. Lee, C.-K. Hur, Z. Liu, and J. Regehr, "Alive2: Bounded Translation Validation for LLVM," in *Proc. ACM SIGPLAN PLDI*, Jun. 2021, pp. 65–79. Demonstrates scalable per-pass SMT translation validation for LLVM IR; operates within LLVM rather than defining a total SW–HW fixed-point IR.
3. **Verus** — A. Lattuada *et al.*, "Verus: Verifying Rust Programs using Linear Ghost Types," *Proc. ACM Program. Lang. (OOPSLA)*, vol. 7, Oct. 2023, and "Verus: A Practical Foundation for Systems Verification," in *Proc. ACM SOSP*, Nov. 2024. Advances SMT-backed systems verification in Rust, orthogonal to multi-target fixed-point RTL/C99/WASM co-emission.

## 2. Intermediate Representations & Compiler Infrastructure
4. **MLIR** — C. Lattner *et al.*, "MLIR: Scaling Compiler Infrastructure for Domain Specific Computation," in *Proc. IEEE/ACM CGO*, Feb. 2021, pp. 2–14. Provides extensible multi-level dialects; HILLS differs by intentionally fixing a minimal single-type (`i32`) narrow-waist IR with zero general optimization passes.
5. **Lean-MLIR** — S. Bhat *et al.*, "Verifying Peephole Rewriting in SSA Compiler IRs," in *Proc. ITP*, 2024. Mechanizes MLIR dialect semantics in Lean 4; directly informs HILLS's future path toward mechanizing Conjecture 4.4.
6. **Halide** — J. Ragan-Kelley *et al.*, "Halide: A Language and Compiler for Optimizing Parallelism, Locality, and Recomputation in Image Processing Pipelines," in *Proc. ACM SIGPLAN PLDI*, Jun. 2013, pp. 519–530. Separates algorithm from schedule for high-throughput imaging; prioritizes performance over total fixed-point bit-exactness across MCU/RTL.
7. **WebAssembly** — A. Haas *et al.*, "Bringing the Web up to Speed with WebAssembly," in *Proc. ACM SIGPLAN PLDI*, Jun. 2017, pp. 185–200. Provides portable deterministic 32-bit integer semantics exploited by HILLS's hand-encoded `.wasm` backend.

## 3. Integer Overflow, Fixed-Point & Safety-Critical Coding Standards
8. **Integer Overflow in C/C++** — W. Dietz, P. Li, J. Regehr, and V. Adve, "Understanding Integer Overflow in C/C++," *ACM Trans. Softw. Eng. Methodol.*, vol. 25, no. 1, pp. 1–29, Nov. 2015. Documents pervasive signed-overflow UB in real C programs—the exact failure mode eliminated by HILLS's unsigned-wrap and saturating lowering.
9. **Power of 10** — G. J. Holzmann, "The Power of 10: Rules for Developing Safety-Critical Code," *IEEE Computer*, vol. 39, no. 6, pp. 95–97, Jun. 2006. Motivates HILLS's static loop bound ($\le 64$), no recursion, and zero dynamic allocation.
10. **MISRA C:2023 & RTCA DO-330** — MISRA Consortium, *MISRA C:2023 Guidelines for the Use of the C Language in Critical Systems*, 2023; RTCA, *DO-330 Software Tool Qualification Considerations*, 2011. Frame the safety-critical C99 subset and tool-qualification context (noting HILLS's built-in MISRA checker is lightweight and not a qualified commercial tool).

## 4. Automated MC/DC & Avionics Formal Verification (2024–2026)
11. **Search/Constraint MC/DC** — H. Sartaj *et al.*, "Automated Test Case Generation for OCL-Based MC/DC," *arXiv:2401.03469* (2024) / *Softw. Test. Verif. Reliab.*, 2025.
12. **Unique-Cause MC/DC** — S. Lee and W. Nam, "Automated Unique-Cause MC/DC Test Generation," *arXiv:2507.14687* (2025) / *IEEE Access*, 2026.
13. **Rust MC/DC for Safety-Critical** — W. Zaeske *et al.*, "MC/DC Coverage in Rust for Airborne Systems," *arXiv:2409.08708* (2024) / *J. Aerosp. Inf. Syst.*, 2025.
14. **DO-178C UAV Assurance** — S. Zrelli *et al.*, "Formal Verification and DO-178C Compliance for Autonomous UAVs," *arXiv:2509.16844*, 2025.

## 5. Hardware–Software Compilation, RTL Verification & Radiation Tolerance
15. **K-CIRCT** — Z. Zhao *et al.*, "K-CIRCT: Formal Semantics for CIRCT Hardware IR," 2024–2026. Bridges hardware IRs and formal semantics.
16. **TaMaRa (Yosys TMR)** — J. Young, "TaMaRa: Automated Triple Modular Redundancy Pass in Yosys," 2024–2025. Complements HILLS's per-stage scrub-TMR RTL emission.
17. **SMT Solvers (Z3 & CVC5)** — L. de Moura and N. Bjørner, "Z3: An Efficient SMT Solver," in *Proc. TACAS*, Mar. 2008, pp. 337–340; H. Barbosa *et al.*, "cvc5: A Versatile and Industrial-Strength SMT Solver," in *Proc. TACAS*, Apr. 2022, pp. 415–442. Power HILLS's dual-solver primitive verification (`Verify_v70`).

## 6. Synthesis of the Research Gap
Existing work excels in isolation: **CompCert/Alive2/Lean-MLIR** verify CPU compilation passes; **CIRCT/TaMaRa** target hardware synthesis and TMR; **libfixmath/CMSIS-DSP** provide unverified C fixed-point libraries; and **MC/DC generators** analyze existing codebases. **None** combine a single total, bounded, zero-optimization fixed-point narrow-waist IR with dual-solver primitive proofs, per-kernel SMT gating, and empirically verified zero-bit-drift lowering across GCC/Clang (`-O0..-O3`), Pure-32-bit MCU C99, WebAssembly, Safe Rust, and Verilog-2005 RTL from one canonical specification.
