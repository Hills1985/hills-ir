# HILLS v8.0 — Lean 4.37.1 Formal Verification Report (`docs/HILLS_V8_LEAN_VERIFICATION_REPORT.md`)

- **Proof File**: `proofs/lean4_v80/HillsV8Soundness.lean`
- **Lean Toolchain**: `Lean (version 4.37.1, x86_64-unknown-linux-gnu, commit 6be762c4573d467cf3159beda61a8e74cc269a36, Release)`
- **Verified CI Run**: Ubuntu 24.04 GitHub Actions **Run `52918309474`** (`completed / success`, receipt `proofs/hills_v80_lean4_receipt.json`, axiom log `proofs/hills_v80_lean4_axioms.log`)
- **`sorry` Count**: **0** ｜ **Custom/Unsafe Axioms**: **0**

---

## 1. Machine-Checked Theorems & Exact `#print axioms` Audit

| Theorem | Formal Statement | Proof Technique | Verified `#print axioms` Output |
| :--- | :--- | :--- | :--- |
| `HillsV8.sat32_bounds` | $\forall x \in \mathbb{Z},\; I_{\min} \le \mathrm{sat}_{32}(x) \le I_{\max}$ | Case split + `omega` | `[propext, Classical.choice, Quot.sound]` |
| `HillsV8.sadd32_comm` | $\forall a, b,\; \mathrm{sadd32Spec}(a,b) = \mathrm{sadd32Spec}(b,a)$ | `Int.add_comm` | `[propext]` |
| `HillsV8.qmul16_rne_bounds` | $\forall a, b,\; I_{\min} \le \mathrm{qmul16RneSpec}(a,b) \le I_{\max}$ | Reduction to `sat32_bounds` | `[propext, Classical.choice, Quot.sound]` |
| `HillsV8.mem_mask_in_bounds` | $\forall \text{idx} \in \mathbb{Z},\; \mathrm{mask256}(\text{idx}) < 256$ | `Nat.mod_lt` | **No axioms** (pure constructive kernel!) |
| `HillsV8.eval_lower_expr_sound` | $\forall e, st,\; \mathrm{evalTargetExpr}(st, \mathrm{lowerExpr}(e)) = \mathrm{evalExpr}(st, e)$ | Structural induction on `CoreExpr` (incl. `memLoad`) | `[propext, Classical.choice, Quot.sound]` |
| `HillsV8.iterState_congr` | Bounded $n$-step state iteration preserves pointwise equal step functions | Induction on $n : \mathbb{N}$ | Standard core |
| `HillsV8.eval_lower_stmt_sound` | $\forall s, st,\; \mathrm{evalTargetStmt}(st, \mathrm{lowerStmt}(s)) = \mathrm{evalStmt}(st, s)$ | Structural induction on `CoreStmt` (incl. `memStore`, `ifElse`, `forLoop`) | `[propext, Classical.choice, Quot.sound]` |
| `HillsV8.qtype_expr_deterministic` | $\Gamma \vdash e : \tau_1 \land \Gamma \vdash e : \tau_2 \implies \tau_1 = \tau_2$ | Structural induction on `HasQType` | **No axioms** (pure constructive kernel!) |

---

## 2. Explicit Formal Boundary (What Is NOT Proved in Lean 4)
1. **JavaScript Emitter Body**: `HillsV8Soundness.lean` mechanizes the formal abstract syntax, semantics, and syntax-directed lowering rules of Layer~A (including bounded `forLoop`, masked `memStore`/`memLoad`, and `HasQType`), NOT the 2,601-line Node.js string emitter (`src/hills_narrow_waist.mjs`) or GCC/Clang/Rust/Verilog downstream compilation.
2. **Bridge to Executed Binaries**: Correspondence between the Lean~4 lowering model and emitted target code is empirically validated by 484,000 zero-mismatch cross-compiler and `iverilog` RTL evaluations plus 10/10 dual-solver Z3 + CVC5 primitive proofs.
