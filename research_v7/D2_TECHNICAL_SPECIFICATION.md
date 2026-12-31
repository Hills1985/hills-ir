# HILLS v7.0 — Deliverable D2: Technical Specification (Layer A Core IR & Compiler)

- **Scope**: Strictly specifies the **actually implemented Layer A** narrow-waist compiler (`src/hills_narrow_waist.mjs`, `src/hills_hal_sal_v60.mjs`, `src/hills_v61_formal_budget.mjs`, `src/hills_v62_multicore_hdl.mjs`, `src/hills_v63_avionics_space.mjs`, `src/hills_portable_core.py`).
- **Evidence Standard**: Every construct listed below is `[A]` directly verified in source code. Proposed future extensions are separated into Section 6 (`[G]`).

---

## 1. Abstract Grammar of the Canonical HILLS Kernel Language (`[A]`)

```ebnf
Program    ::= Annotation* "kernel" Ident "(" ParamList? ")" "->" RetType "{" Stmt* "}"
Annotation ::= "@ensures" "(" Expr ("," Expr)? ")"
             | "@budget" "(" "ops" "=" IntLit ("," "depth" "=" IntLit)? ")"
ParamList  ::= Param ("," Param)*
Param      ::= Ident ":" "i32"
RetType    ::= "i32" | "(" "i32" ("," "i32")+ ")"

Stmt       ::= "let" Ident ":" "i32" "=" Expr ";"
             | Ident "=" Expr ";"
             | "mem_store" "(" Expr "," Expr ")" ";"
             | "if" "(" Expr ")" "{" Stmt* "}" ("else" "{" Stmt* "}")?
             | "for" Ident "in" IntLit ".." IntLit "{" Stmt* "}"
             | "return" ReturnExpr ";"

ReturnExpr ::= Expr | "(" Expr ("," Expr)+ ")"

Expr       ::= IntLit | HexLit | Ident
             | "(" Expr ")"
             | UnaryOp Expr
             | Expr BinOp Expr
             | Intrinsic "(" ArgList? ")"
             | "mem_load" "(" Expr ")"

UnaryOp    ::= "-" | "~" | "!"
BinOp      ::= "+" | "-" | "*" | "/" | "%" | "<<" | ">>" | ">>>"
             | "&" | "|" | "^" | "==" | "!=" | "<" | "<=" | ">" | ">=" | "&&" | "||" | "==>"
Intrinsic  ::= "qmul16" | "sqmul16" | "qmul16_rne" | "qdiv16" | "qsqrt16"
             | "sadd32" | "ssub32" | "smul32" | "sdiv32" | "sdot4_i8" | "tdot8"
             | "clamp" | "ct_select" | "abs" | "mul_cmp"
```

### 1.1 Hard Static Bounds (`[A]`)
- **Scalar Domain**: Every parameter, local variable, scratchpad word, and return lane has type `i32` (32-bit two's complement signed integer, $[-2^{31}, 2^{31}-1]$).
- **Loop Bound**: Every `for` loop must have static integer bounds with trip count $0 \le \text{end} - \text{start} \le 64$ (`MAX_STATIC_LOOP_TRIP = 64`, `hills_narrow_waist.mjs:L104`). Unbounded `while` loops and recursion are forbidden.
- **Scratchpad Memory**: Optional per-kernel stack/local array `_mem[256]` (`DEFAULT_MEM_WORDS = 256`, 1 KiB). Every `mem_load(idx)` and `mem_store(idx, val)` masks the index by `((uint32_t)idx) & 255u`, making out-of-bounds memory access structurally impossible.
- **No Dynamic Allocation / No Heap / No Floating-Point**: Heap allocation, pointers, strings, and IEEE-754 floating-point types do not exist in the IR.

---

## 2. Multi-Dialect Front-End & Alpha-Canonical IR (`[A]`)

1. **Supported Surface Dialects** (`parseSurfaceToCanonicalIr`, `hills_narrow_waist.mjs:L567`): `.hills`, Python (`def`), TypeScript/JavaScript (`function`), ANSI C (`int32_t`), and Java.
2. **Dialect-Aware Precedence Disambiguation** (`PREC_C` vs `PREC_PY`, L110–131): Explicitly separates C-family precedence (`&` below `==`) from Python precedence (`&` above `==`) so `x & 1 == 0` parses according to source-language rules before lowering to canonical IR.
3. **Alpha Normalization & Content Addressing** (`alphaNormalizeIr`, L466): Renames parameters (`p0, p1, ...`) and locals (`v0, v1, ...`) deterministically and hashes the canonical IR JSON to produce `semanticSha256`.

---

## 3. Canonical IR Node Schema (`[A]`)

| IR Node | JSON Shape | Meaning |
| :--- | :--- | :--- |
| `const` | `{ op: "const", val: int32 }` | 32-bit signed constant (`-2147483648` emitted as `(-2147483647 - 1)` in C99) |
| `var` | `{ op: "var", name: string }` | Parameter or local `i32` register |
| `bin` | `{ op: "bin", fn: BinOp, a: Expr, b: Expr }` | Total 32-bit binary operation |
| `call` | `{ op: "call", fn: Intrinsic \| "mem_load", args: Expr[] }` | Fixed-point/saturating intrinsic or masked memory read |
| `let` / `assign` | `{ type: "let" \| "assign", name: string, expr: Expr }` | Local binding or mutable update |
| `mem_store` | `{ type: "mem_store", idx: Expr, val: Expr }` | Masked write to `_mem[idx & 255]` |
| `for` | `{ type: "for", iv: string, start: int, end: int, body: Stmt[] }` | Statically bounded loop (`end - start <= 64`) |
| `if` | `{ type: "if", cond: Expr, thenBody: Stmt[], elseBody: Stmt[] }` | Structured branch (`cond != 0`) |
| `return` | `{ type: "return", expr: Expr \| Expr[] }` | Scalar or multi-lane tuple return |

---

## 4. Compilation Pipeline & Zero-Optimization Lowering (`[A]`)

HILLS Layer A intentionally performs **0 general IR optimization passes** (no GVN, LICM, CSE, DCE, or floating-point reassociation). Every backend performs **direct syntax-directed lowering** from the sanitized Canonical IR (`sanitizeIrForTargetCodegen`, L782):
- **Software C-family**: `c99`, `c99_mcu32` (`-DHILLS_PURE_32BIT_MCU`, zero `int64_t`), `c99_misra2023_avionics`, `c99_simd_hal`, `c99_multicore_soa`, `sqlite_c_ext`.
- **Systems / Managed / Web**: `rust` (`#![no_std] #![forbid(unsafe_code)]`), `wasm` (hand-encoded binary), `wasm_simd128`, `js`, `python`, `go`, `java`, `kotlin`, `swift`, `csharp`, `luau`.
- **GPU**: `cuda_hal`, `cuda_max_threads`, `wgsl`, `metal_msl` *(emit-only, awaiting macOS SDK)*.
- **Synthesizable RTL & Formal**: `verilog2005`, `verilog_pipelined_axi`, `verilog_area_fsm`, `verilog_stagecut_pe`, `verilog_space_tmr`, `verilog_space_perstage_scrub_tmr`, `lean4_proof`, `sby_equiv_miter`.

---

## 5. Known Architectural Limitations (`[A]`)
1. **No static Q-format type system**: All values are `i32`; mixing Q16.16 and raw integer operands is not rejected by a dimensional type checker.
2. **Regex-assisted surface parser**: The front-end parser is hand-written JS without a formal grammar generator; robustness must be empirically validated via fuzzing (Sprint 2).
3. **Lightweight MISRA auditor**: `auditMisraC2023StaticRules` checks targeted static rules (no dynamic allocation, no recursion, no `goto`, explicit casts) and is not a certified commercial static analyzer.

## 6. Proposed Future Extensions (`[G]` — Not Implemented)
- Static dependent fixed-point type system (`Q<m, f>`).
- Verified constant-folding / common-subexpression elimination pass with per-pass SMT equivalence check.
- Formalized PEG/LR parser with structured diagnostic spans.
