# HILLS v8.0 — Formal Mathematical & Numerical Semantics (`docs/HILLS_V8_FORMAL_SEMANTICS.md`)

- **Scope**: Complete mathematical specification of HILLS Layer~A arithmetic over $\mathbb{Z}_{32} = [-2^{31}, 2^{31}-1]$ and the static Q-format typing judgement $\Gamma \vdash e : \tau$.
- **Distinction**: Mathematical integers $\mathbb{Z}$ are written in plain math; 32-bit two's-complement bit-vector values $\mathbb{Z}_{32}$ are explicitly converted via $\mathrm{wrap}_{32}$, $\mathrm{sat}_{32}$, and $\mathrm{u32}$.

---

## 1. Integer Domain & Conversion Operators
Let $I_{\min} = -2^{31} = -2{,}147{,}483{,}648$ and $I_{\max} = 2^{31}-1 = 2{,}147{,}483{,}647$.
$$\mathrm{wrap}_{32}(x) = ((x + 2^{31}) \bmod 2^{32}) - 2^{31}, \qquad \mathrm{sat}_{32}(x) = \min(I_{\max}, \max(I_{\min}, x)), \qquad \mathrm{u32}(x) = x \bmod 2^{32}.$$

---

## 2. Complete Arithmetic Specification (14 Core Operators & Edge Cases)

| Operation | Mathematical Definition over $\mathbb{Z}$ | Overflow / Rounding / Boundary Behaviour |
| :--- | :--- | :--- |
| `a + b`, `a - b`, `a * b` | $\mathrm{wrap}_{32}(a \oplus b)$ | Lowered via `uint32_t` in C99 (zero signed-overflow UB) |
| `sadd32(a, b)` | $\mathrm{sat}_{32}(a + b)$ | Pure-32-bit branchless overflow mask proved `UNSAT` in Z3+CVC5 |
| `ssub32(a, b)` | $\mathrm{sat}_{32}(a - b)$ | Pure-32-bit branchless overflow mask proved `UNSAT` in Z3+CVC5 |
| `smul32(a, b)` | $\mathrm{sat}_{32}(a \cdot b)$ | Guards `a == I_min` and `b == I_min` explicitly |
| `sdiv(a, b)` (`a / b`) | $0$ if $b=0$; $I_{\min}$ if $(a,b)=(I_{\min},-1)$; else $\mathrm{trunc}_0(a/b)$ | Total; eliminates hardware trap and C99 UB |
| `sdiv32(a, b)` | $I_{\max}$ ($b=0,a>0$ or $(I_{\min},-1)$), $I_{\min}$ ($b=0,a<0$), $0$ ($b=0,a=0$), else $\mathrm{trunc}_0(a/b)$ | Saturating total division |
| `a >> s` (`hills_sar`) | $\lfloor a / 2^{\mathrm{u32}(s) \bmod 32} \rfloor$ | Portable `uint32_t` complement shift proved equal to `bvashr` in Z3+CVC5 |
| `abs(x)` | $I_{\max}$ if $x = I_{\min}$, else $|x|$ | Always $\ge 0$ (proved `UNSAT` in Z3+CVC5 `abs32_total_nonneg_bv`) |
| `clamp(x, lo, hi)` | $\text{lo}$ if $x<\text{lo}$; $\text{hi}$ if $x>\text{hi}$; else $x$ | Preserves $[\text{lo},\text{hi}]$ and idempotent for $\text{lo} \le \text{hi}$ (proved in Z3+CVC5) |
| `qmul16(a, b)` | $\mathrm{wrap}_{32}(\lfloor (a\cdot b)/2^{16} \rfloor)$ | Wrapping Q16.16 floor product |
| `sqmul16(a, b)` | $\mathrm{sat}_{32}(\lfloor (a\cdot b)/2^{16} \rfloor)$ | Saturating Q16.16 floor product |
| `qmul16_rne(a, b)` | Let $p=a\cdot b$, $q_0=\lfloor p/2^{16}\rfloor$, $r=p\bmod 2^{16}$. $\mathrm{sat}_{32}(q_0 + \mathbf{1}[r > 2^{15} \lor (r=2^{15}\land q_0\text{ odd})])$ | **Rounding precedes saturation**; negative ties-to-even proved in Z3+CVC5 (`qmul16_rne_negative_ties_to_even`) |
| `qdiv16(a, b)` | $b=0 \Rightarrow \mathrm{sgn}(a)\cdot I_{\max/\min}$; else $\mathrm{sat}_{32}(\mathrm{trunc}_0(a\cdot 2^{16}/b))$ | Pure-32-bit 48-step restoring loop: inductive invariant $\text{rem} < u_b \le 2^{31} \Rightarrow (\text{rem}\ll 1)\mid\text{bit} < 2^{32}$ proved in Z3+CVC5 |
| `qsqrt16(x)` | $0$ if $x \le 0$; else $\lfloor \sqrt{x\cdot 2^{16}} \rfloor \in [256, 11{,}863{,}283]$ | Peak shifted remainder $4\cdot 11{,}863{,}283 + 3 = 47{,}453{,}135 < 2^{26}$ proved in Z3+CVC5 |

### 2.1 Critical Negative-Operand & Tie-Breaking Examples
- **Negative RNE tie (`qmul16_rne`)**: Take $a = -3$, $b = 32768$ ($0.5$ in Q16.16). Exact product $p = -98304 = -1.5 \times 2^{16}$. Floor quotient $q_0 = \lfloor -98304 / 65536 \rfloor = -2$ (even), remainder $r = (-98304) \bmod 65536 = 32768$ (exact tie). Since $q_0 = -2$ is even, $\mathrm{inc} = 0$, yielding $-2$ (exact IEEE-754 ties-to-even!). Now take $a = -1$, $b = 32768$: $p = -32768$, $q_0 = -1$ (odd), $r = 32768 \Rightarrow \mathrm{inc} = 1$, yielding $0$ (even!).
- **Minimum signed integer (`INT32_MIN`)**: `qmul16_rne(INT32_MIN, INT32_MIN)` has $p = 2^{62} \Rightarrow q_0 = 2^{46} > I_{\max} \Rightarrow I_{\max}$. `qdiv16(a, INT32_MIN)` has $u_b = 2^{31}$, where $\text{rem} \le 2^{31}-1$ guarantees $(\text{rem}\ll 1)\mid 1 \le 2^{32}-1$ without `uint32_t` overflow.

---

## 3. Formal Static Q-Format Typing Judgement ($\Gamma \vdash e : \tau$)
Implemented in `src/hills_qtype_checker_v70.mjs` and formalized in `proofs/lean4_v80/HillsV8Soundness.lean` (`HasQType`, theorem `qtype_expr_deterministic`):

$$\frac{}{\Gamma \vdash n : \texttt{LIT}} \quad \frac{\Gamma(x) = \tau}{\Gamma \vdash x : \tau} \quad \frac{\Gamma \vdash a : \texttt{Q16} \quad \Gamma \vdash b : \texttt{Q16}}{\Gamma \vdash \mathrm{qmul16\_rne}(a, b) : \texttt{Q16}}$$

$$\frac{\tau \in \{\texttt{Q16},\texttt{I32}\} \quad \Gamma \vdash a : \tau \quad \Gamma \vdash b : \tau}{\Gamma \vdash \mathrm{sadd32}(a, b) : \tau} \quad \frac{\Gamma \vdash a : \texttt{I8X4} \quad \Gamma \vdash b : \texttt{I8X4} \quad \Gamma \vdash c : \texttt{I32}}{\Gamma \vdash \mathrm{sdot4\_i8}(a, b, c) : \texttt{I32}}$$

$$\frac{\Gamma \vdash x : \texttt{I32}}{\Gamma \vdash (x \ll 16) : \texttt{Q16}} \quad \frac{\Gamma \vdash x : \texttt{Q16}}{\Gamma \vdash (x \gg 16) : \texttt{I32}}$$

**Honest Scope Boundary**: This system enforces a **restricted static Q-format compatibility discipline** over $\{\texttt{Q16}, \texttt{I32}, \texttt{I8X4}, \texttt{BOOL}, \texttt{LIT}\}$, not arbitrary physical unit / SI dimensional analysis (e.g., distinguishing meters from seconds within `Q16`).
