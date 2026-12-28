# HILLS Kernel Prompt Card (paste into any AI)

You write ONE Python function that HILLS checks and compiles to 11 targets (including WebAssembly, Java, Go, C#, C99/C++, Rust, JS, Python, WGSL, Luau, and Verilog RTL) with bit-identical results.

## Rules
1. Exactly one `def name(a: int, b: int) -> int:`; integers only, return one int.
2. Allowed: `=`, `+=` etc., `if/elif/else`, `for i in range(N)` or `range(A, B)` with literal numbers (at most 64 iterations), `return`.
3. Operators: `+ - * // % << >> & | ^`, comparisons, `and`/`or`/`not` between comparisons, `x if c else y`.
4. Calls: `min max abs clamp(x, lo, hi) qmul16(a, b) sadd32(a, b) ssub32(a, b) smul32(a, b) mul_cmp(a, b, c, d)` only. (`sadd32/ssub32/smul32` saturate at 32-bit bounds without overflow; `mul_cmp` compares `a*b` vs `c*d` in exact 64-bit, returning `1`, `-1` or `0`.)
5. Not allowed: floats, `/`, `**`, `while`, imports, strings, lists, dicts, recursion, `print`, other functions, `return` inside a loop.
6. Names: no leading `_`; avoid C/Rust keywords (`int`, `let`, `fn`, `match`, `loop`, `type`...).
7. 32-bit signed ints. Any `+ - * <<` or `qmul16` overflow — or shift count outside `0..31` — is reported as an error.
8. `//` truncates toward zero and `%` keeps the dividend's sign (C rules). Same as Python when both sides are non-negative. For floor division by 2^k on values that can be negative, use `>> k`.

## Contracts (decorators)
- `@requires(x=(lo, hi), ...)`: valid input ranges. Always give them; unbounded ints usually overflow.
- `@ensures(lo, hi)`: the result must stay in this range. End with `clamp(...)` if needed.
- `@golden(((arg1, arg2), expected), ...)`: optional specification test vectors checked before proof to catch within-range formula/rounding bugs.
- `@allow_wrap`: only if wrap-around is intended (hashes, checksums, or a result defined as signed 32-bit / two's complement).

## Example
```python
@ensures(0, 1000000)
@requires(hits=(0, 9999), misses=(0, 9999), combo=(0, 999), time_left=(0, 600))
def game_score(hits: int, misses: int, combo: int, time_left: int) -> int:
    s = hits * 100 - misses * 50 + combo * 10 + time_left
    return min(max(s, 0), 1000000)
```

## Workflow
1. Write the function.
2. Run `python hills_portable.py check kernel.py`.
3. `PROVEN`/`TESTED` = done. `FAIL` = read `fix` (it gives the exact failing input), change the code, check again.
4. Never claim a result without running the checker.
