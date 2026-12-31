# HILLS v7.0 — Deliverable D3: Formal Operational & Fixed-Point Semantics

- **Scope**: Exact mathematical semantics of **implemented Layer A** HILLS IR (`src/hills_narrow_waist.mjs` and `src/hills_portable_core.py`).
- **Evidence Standard**: Every equation corresponds directly to implemented code (`[A]`). Unproved properties are explicitly labelled as proof obligations or conjectures (`[G]`).

---

## 1. Semantic Domains & Notation

Let $\mathbb{Z}_{32} = [-2^{31}, 2^{31}-1] = [-2147483648, 2147483647]$ denote the domain of 32-bit two's-complement signed integers, with $I_{\min} = -2^{31}$ and $I_{\max} = 2^{31}-1$.

Define the modular wrap operator $\mathrm{wrap}_{32}: \mathbb{Z} \to \mathbb{Z}_{32}$ and the saturation operator $\mathrm{sat}_{32}: \mathbb{Z} \to \mathbb{Z}_{32}$:
$$\mathrm{wrap}_{32}(x) = ((x + 2^{31}) \bmod 2^{32}) - 2^{31}$$
$$\mathrm{sat}_{32}(x) = \begin{cases} I_{\max} & \text{if } x > I_{\max}, \\ I_{\min} & \text{if } x < I_{\min}, \\ x & \text{otherwise.} \end{cases}$$

Define the unsigned reinterpretation $\mathrm{u32}: \mathbb{Z}_{32} \to [0, 2^{32}-1]$ by $\mathrm{u32}(x) = x \bmod 2^{32}$.

### 1.1 Q16.16 Fixed-Point Interpretation
A value $x \in \mathbb{Z}_{32}$ interpreted as Q16.16 represents the rational number:
$$\mathrm{val}_{16}(x) = x \cdot 2^{-16} \in [-32768.0,\; 32767.9999847412109375]$$
with uniform resolution (1 ULP) $\Delta_{16} = 2^{-16} \approx 1.5258789 \times 10^{-5}$.
Similarly, the orbital header (`HILLS_Q32_32_MISRA_C99_HEADER`) defines Q32.32 over $\mathbb{Z}_{64} = [-2^{63}, 2^{63}-1]$ with $\mathrm{val}_{32}(x) = x \cdot 2^{-32}$ and resolution $\Delta_{32} = 2^{-32} \approx 2.3283 \times 10^{-10}$.

### 1.2 Program State
A machine state is a pair $\sigma = (\rho, \mu)$ where:
- $\rho : \mathrm{Var} \rightharpoonup \mathbb{Z}_{32}$ is the finite local/parameter environment;
- $\mu : \{0, \dots, 255\} \to \mathbb{Z}_{32}$ is the 256-word scratchpad memory initialized to $\lambda i.\, 0$.

---

## 2. Total Binary Operator Semantics (`[A]`)

Every binary operator in HILLS is **total** on $\mathbb{Z}_{32} \times \mathbb{Z}_{32}$ (no undefined behavior, no traps):

| Operator | Mathematical Semantics | Boundary / UB Elimination |
| :--- | :--- | :--- |
| $a + b$, $a - b$, $a * b$ | $\mathrm{wrap}_{32}(a \oplus b)$ | Lowered via `uint32_t` arithmetic in C99 (zero signed-overflow UB) |
| $a / b$ (`hills_sdiv`) | $0$ if $b=0$; $I_{\min}$ if $(a,b)=(I_{\min},-1)$; else $\mathrm{trunc}_0(a/b)$ | Eliminates divide-by-zero and `INT32_MIN / -1` trap |
| $a \% b$ (`hills_srem`) | $0$ if $b=0 \lor (a,b)=(I_{\min},-1)$; else $a - \mathrm{trunc}_0(a/b)\cdot b$ | Total remainder matching C99 truncation toward zero |
| $a \ll b$ | $\mathrm{wrap}_{32}(\mathrm{u32}(a) \cdot 2^{\mathrm{u32}(b) \bmod 32})$ | Shift amount masked by `& 31u`; unsigned shift avoids C99 UB |
| $a \gg b$ (`hills_sar`) | $\lfloor a / 2^{\mathrm{u32}(b) \bmod 32} \rfloor$ | Portable arithmetic right shift via bitwise complement on `uint32_t` |
| $a \ggg b$ | $\mathrm{wrap}_{32}(\lfloor \mathrm{u32}(a) / 2^{\mathrm{u32}(b) \bmod 32} \rfloor)$ | Logical right shift on `uint32_t` |
| $a \,\&\, b,\; a \mid b,\; a \oplus b$ | Bitwise on $\mathrm{u32}(a), \mathrm{u32}(b)$, wrapped to $\mathbb{Z}_{32}$ | Defined on unsigned representation |
| $a \bowtie b$ (`==,!=,<,<=,>,>=`) | $1$ if $a \bowtie b$, else $0$ | Canonical boolean integer encoding $\{0,1\}$ |

---

## 3. Fixed-Point & Saturating Intrinsic Semantics (`[A]`)

Let $a, b, c, d, x, \text{lo}, \text{hi} \in \mathbb{Z}_{32}$ and let exact integer multiplication be $p = a \cdot b \in \mathbb{Z}$.

1. **Saturating 32-bit Arithmetic**:
   - $\mathrm{sadd32}(a, b) = \mathrm{sat}_{32}(a + b)$
   - $\mathrm{ssub32}(a, b) = \mathrm{sat}_{32}(a - b)$
   - $\mathrm{smul32}(a, b) = \mathrm{sat}_{32}(a \cdot b)$
   - $\mathrm{sdiv32}(a, b) = \begin{cases} I_{\max} & b=0 \land a > 0, \\ I_{\min} & b=0 \land a < 0, \\ 0 & b=0 \land a = 0, \\ I_{\max} & (a,b)=(I_{\min}, -1), \\ \mathrm{trunc}_0(a/b) & \text{otherwise.} \end{cases}$
   - $\mathrm{abs}(x) = I_{\max}$ if $x = I_{\min}$, else $|x|$.
   - $\mathrm{clamp}(x, \text{lo}, \text{hi}) = \text{lo}$ if $x < \text{lo}$, else ($\text{hi}$ if $x > \text{hi}$, else $x$).
   - $\mathrm{ct\_select}(c, t, f) = t$ if $c \ne 0$, else $f$.
   - $\mathrm{mul\_cmp}(a, b, c, d) = \mathrm{sgn}(a \cdot b - c \cdot d) \in \{-1, 0, +1\}$.

2. **Q16.16 Multiplication Variants (Explicitly Disambiguated)**:
   - **Wrapping Floor (`qmul16`)**:
     $$\mathrm{qmul16}(a, b) = \mathrm{wrap}_{32}\!\left(\left\lfloor \frac{a \cdot b}{2^{16}} \right\rfloor\right)$$
   - **Saturating Floor (`sqmul16`)**:
     $$\mathrm{sqmul16}(a, b) = \mathrm{sat}_{32}\!\left(\left\lfloor \frac{a \cdot b}{2^{16}} \right\rfloor\right)$$
   - **Saturating Round-to-Nearest-Even (`qmul16_rne`)**:
     Let $q_0 = \lfloor (a \cdot b) / 2^{16} \rfloor$ and $r = (a \cdot b) \bmod 2^{16} \in [0, 65535]$. Then:
     $$\mathrm{inc} = \begin{cases} 1 & \text{if } r > 32768 \lor (r = 32768 \land (q_0 \bmod 2 = 1)), \\ 0 & \text{otherwise,} \end{cases}$$
     $$\mathrm{qmul16\_rne}(a, b) = \mathrm{sat}_{32}(q_0 + \mathrm{inc}).$$
     *Edge case verified*: When $a = b = I_{\min}$, $a \cdot b = 2^{62}$, $q_0 = 2^{46} > I_{\max}$, saturating cleanly to $I_{\max}$.

3. **Saturating Q16.16 Division (`qdiv16`)**:
   $$\mathrm{qdiv16}(a, b) = \begin{cases} I_{\max} & b=0 \land a>0, \\ I_{\min} & b=0 \land a<0, \\ 0 & b=0 \land a=0, \\ \mathrm{sat}_{32}\!\left(\mathrm{trunc}_0\!\left(\frac{a \cdot 2^{16}}{b}\right)\right) & b \ne 0. \end{cases}$$
   *Pure-32-bit MCU Equivalence Obligation*: `hills_qdiv16` under `-DHILLS_PURE_32BIT_MCU` executes a 48-step restoring unsigned division loop using only `uint32_t` registers; Theorem 4.2 (proved via Z3 + CVC5 in Sprint 2) establishes bit-exact equality with the 64-bit specification for all $(a, b) \in \mathbb{Z}_{32}^2$.

4. **Q16.16 Integer Square Root (`qsqrt16`)**:
   $$\mathrm{qsqrt16}(x) = \begin{cases} 0 & x \le 0, \\ \left\lfloor \sqrt{x \cdot 2^{16}} \right\rfloor & x > 0. \end{cases}$$
   For all $x \in [1, 2^{31}-1]$, $\mathrm{qsqrt16}(x) \in [256, 11863283]$, with peak shifted remainder $4 \cdot 11863283 + 3 = 47453135 < 2^{26}$, fitting strictly inside `uint32_t` across all 24 radix-2 steps.

5. **Packed SIMD-Style Dot Products**:
   - $\mathrm{sdot4\_i8}(a, b, \mathrm{acc}) = \mathrm{sat}_{32}\!\left(\mathrm{acc} + \sum_{k=0}^{3} \mathrm{s8}(a, k) \cdot \mathrm{s8}(b, k)\right)$, where $\mathrm{s8}(w, k) \in [-128, 127]$ extracts signed byte $k$. The inner 4-lane sum lies in $[-65024, 65536]$ (attained endpoints).
   - $\mathrm{tdot8}(m, \mathrm{lo}, \mathrm{hi}) = \sum_{k=0}^{7} w_k \cdot x_k$, with ternary weight $w_k \in \{-1, 0, +1\}$ decoded from 16-bit mask $m$ and signed byte $x_k \in [-128, 127]$.

---

## 4. Big-Step Operational Semantics & Core Theorems

### 4.1 Big-Step Evaluation Rules (Selected Core)
Evaluation judgments have the form $\langle e, \sigma \rangle \Downarrow_e v$ ($v \in \mathbb{Z}_{32}$) and $\langle s, \sigma \rangle \Downarrow_s \mathrm{Cont}(\sigma') \mid \mathrm{Ret}(\vec{v})$.

- **Masked Memory Load/Store**:
  $$\frac{\langle e_i, (\rho, \mu) \rangle \Downarrow_e i}{\langle \mathrm{mem\_load}(e_i), (\rho, \mu) \rangle \Downarrow_e \mu(\mathrm{u32}(i) \bmod 256)}$$
  $$\frac{\langle e_i, (\rho, \mu) \rangle \Downarrow_e i \quad \langle e_v, (\rho, \mu) \rangle \Downarrow_e v}{\langle \mathrm{mem\_store}(e_i, e_v), (\rho, \mu) \rangle \Downarrow_s \mathrm{Cont}(\rho, \mu[\mathrm{u32}(i) \bmod 256 \mapsto v])}$$
- **Bounded Static Loop** ($0 \le \text{end} - \text{start} \le 64$): Unrolls deterministically for $k = \text{start}, \dots, \text{end}-1$, terminating in at most 64 iterations.

### 4.2 Formal Properties & Verification Status

| Theorem / Property | Statement | Verification Status |
| :--- | :--- | :---: |
| **Thm 4.1 (Determinism & Termination)** | For every well-formed Layer A kernel $K$ and input $\vec{x} \in \mathbb{Z}_{32}^n$, evaluation terminates in bounded steps and yields a unique output $\vec{y} \in \mathbb{Z}_{32}^m$. | `[F]` Structural induction (no recursion, loops $\le 64$, total ops); not yet mechanized in Lean 4 |
| **Thm 4.2 (Pure-32-bit MCU Primitive Equivalence)** | Pure-32-bit `hills_qmul16_rne`, `hills_sadd32`, `hills_ssub32`, `hills_smul32`, `hills_qdiv16`, and `hills_qsqrt16` are bit-exact with their mathematical specifications over all $\mathbb{Z}_{32}^2$ / $\mathbb{Z}_{32}$. | `[D]` Proved via **dual-solver Z3 + CVC5** (Sprint 2 script `proofs/verify_v70_dual_solver_primitives.py`) |
| **Thm 4.3 (Unbounded Radix-2 Sequential Invariants)** | Sequential radix-2 `qdiv16` and `qsqrt16` RTL loops preserve their inductive loop invariants across all steps. | `[D]` Proved via Z3 (`proofs/prove_v63_seq_div_sqrt_unbounded.py`) |
| **Conjecture 4.4 (End-to-End Compiler Soundness)** | For every accepted kernel $K$ and target $T$, $\llbracket \mathrm{compile}_T(K) \rrbracket_T(\vec{x}) = \llbracket K \rrbracket_{\mathrm{ref}}(\vec{x})$ for all $\vec{x} \in \mathbb{Z}_{32}^n$. | `[G]` **Unproved at compiler-body level**; empirically validated per-kernel via GCC/Clang `-O0..-O3`, Rust, and Verilog differential testing (Sprint 2) |
