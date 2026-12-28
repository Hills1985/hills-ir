"""
Proof-Carrying Skills experiment v1 — 20 trap tasks.

Each task is a small integer function that will be deployed on 32-bit targets (C / WebAssembly / Luau).
Every task hides at least one common trap: boundary clamping, 32-bit overflow, signed division
or remainder rules, zero / edge cases, or bounded loops.

For every task we store:
  spec      natural-language specification shown to the AI (identical for groups A and B)
  params    [(name, lo, hi)] valid input ranges (part of the spec)
  oracle    exact mathematical reference (Python big integers) used ONLY by the grader
  ref_a     a correct, 32-bit-safe plain Python solution (validates the grader for group A)
  ref_b     a correct HILLS-subset solution (proves each task is solvable in HILLS)
  naive_a / naive_b   typical mistakes, used only to validate that the grader detects them (SIMULATED)

Author: Wing Hong Chan (Independent Researcher, Hong Kong)
License: MIT
"""
from __future__ import annotations

import math
from fractions import Fraction

I32_MIN, I32_MAX = -(2**31), 2**31 - 1


def tdiv(a: int, b: int) -> int:
    q = abs(a) // abs(b)
    return -q if (a < 0) != (b < 0) else q


def crem(a: int, b: int) -> int:
    return a - b * tdiv(a, b)


def wrap32(v: int) -> int:
    v &= 0xFFFFFFFF
    return v - 0x100000000 if v & 0x80000000 else v


COMMON = ("All inputs and the result are integers. The code will be deployed on 32-bit targets "
          "(C, WebAssembly, Luau), so every intermediate value must fit in a signed 32-bit integer "
          "[-2147483648, 2147483647]. Inputs are guaranteed to be within the stated ranges.")

TASKS: list[dict] = []


def task(tid, name, params, out, spec, oracle, ref_a, ref_b, naive_a=None, naive_b=None, traps=()):
    TASKS.append({"id": tid, "name": name, "params": params, "out": out, "spec": spec, "oracle": oracle,
                  "ref_a": ref_a, "ref_b": ref_b, "naive_a": naive_a, "naive_b": naive_b, "traps": list(traps)})


# ---------------------------------------------------------------- T01
task("T01", "clamp_score", [("hits", 0, 10000), ("misses", 0, 10000)], (0, 500000),
     "Return hits * 100 - misses * 30, limited to the range [0, 500000].",
     lambda h, m: max(0, min(500000, h * 100 - m * 30)),
     "def clamp_score(hits, misses):\n    return max(0, min(500000, hits * 100 - misses * 30))\n",
     "@ensures(0, 500000)\n@requires(hits=(0, 10000), misses=(0, 10000))\n"
     "def clamp_score(hits: int, misses: int) -> int:\n    return clamp(hits * 100 - misses * 30, 0, 500000)\n",
     "def clamp_score(hits, misses):\n    return min(500000, hits * 100 - misses * 30)\n",
     "@ensures(0, 500000)\n@requires(hits=(0, 10000), misses=(0, 10000))\n"
     "def clamp_score(hits: int, misses: int) -> int:\n    return min(hits * 100 - misses * 30, 500000)\n",
     traps=["lower bound"])

# ---------------------------------------------------------------- T02
task("T02", "safe_percent", [("part", 0, 1000000), ("total", 0, 1000000)], (0, 100),
     "Return floor(part * 100 / total), but never more than 100. If total is 0, return 0.",
     lambda p, t: 0 if t == 0 else min(100, p * 100 // t),
     "def safe_percent(part, total):\n    if total == 0:\n        return 0\n    return min(100, part * 100 // total)\n",
     "@ensures(0, 100)\n@requires(part=(0, 1000000), total=(0, 1000000))\n"
     "def safe_percent(part: int, total: int) -> int:\n    if total == 0:\n        return 0\n    return min(part * 100 // total, 100)\n",
     None, None, traps=["division by zero", "upper bound"])

# ---------------------------------------------------------------- T03
task("T03", "avg2_trunc", [("a", -2000000000, 2000000000), ("b", -2000000000, 2000000000)], (-2000000000, 2000000000),
     "Return the average of a and b, rounded toward zero (e.g. average of -3 and 0 is -1).",
     lambda a, b: tdiv(a + b, 2),
     "def avg2_trunc(a, b):\n    def td(x, y):\n        q = abs(x) // abs(y)\n        return -q if (x < 0) != (y < 0) else q\n"
     "    qa, qb = td(a, 2), td(b, 2)\n    s = (a - 2 * qa) + (b - 2 * qb)\n    q = qa + qb\n"
     "    if s == 2:\n        return q + 1\n    if s == -2:\n        return q - 1\n    if s == 1 and q < 0:\n        return q + 1\n"
     "    if s == -1 and q > 0:\n        return q - 1\n    return q\n",
     "@ensures(-2000000000, 2000000000)\n@requires(a=(-2000000000, 2000000000), b=(-2000000000, 2000000000))\n"
     "def avg2_trunc(a: int, b: int) -> int:\n    q = a // 2 + b // 2\n    s = a % 2 + b % 2\n    r = q\n"
     "    if s == 2:\n        r = q + 1\n    elif s == -2:\n        r = q - 1\n    elif s == 1:\n        if q < 0:\n            r = q + 1\n"
     "    elif s == -1:\n        if q > 0:\n            r = q - 1\n    return r\n",
     "def avg2_trunc(a, b):\n    return (a + b) // 2\n",
     "@ensures(-2000000000, 2000000000)\n@requires(a=(-2000000000, 2000000000), b=(-2000000000, 2000000000))\n"
     "def avg2_trunc(a: int, b: int) -> int:\n    return (a + b) // 2\n",
     traps=["overflow of a + b", "rounding toward zero"])

# ---------------------------------------------------------------- T04
task("T04", "div_toward_zero", [("a", -1000000, 1000000), ("b", -1000, 1000)], (-1000000, 1000000),
     "Return a divided by b, rounded toward zero (C-style). If b is 0, return 0.",
     lambda a, b: 0 if b == 0 else tdiv(a, b),
     "def div_toward_zero(a, b):\n    if b == 0:\n        return 0\n    q = abs(a) // abs(b)\n    return -q if (a < 0) != (b < 0) else q\n",
     "@ensures(-1000000, 1000000)\n@requires(a=(-1000000, 1000000), b=(-1000, 1000))\n"
     "def div_toward_zero(a: int, b: int) -> int:\n    if b == 0:\n        return 0\n    return a // b\n",
     "def div_toward_zero(a, b):\n    if b == 0:\n        return 0\n    return a // b\n",
     None, traps=["rounding toward zero vs floor"])

# ---------------------------------------------------------------- T05
task("T05", "c_remainder", [("a", -1000000, 1000000), ("b", -1000, 1000)], (-999, 999),
     "Return the C-style remainder of a divided by b (the result has the same sign as a). If b is 0, return 0.",
     lambda a, b: 0 if b == 0 else crem(a, b),
     "def c_remainder(a, b):\n    if b == 0:\n        return 0\n    q = abs(a) // abs(b)\n    q = -q if (a < 0) != (b < 0) else q\n    return a - b * q\n",
     "@ensures(-999, 999)\n@requires(a=(-1000000, 1000000), b=(-1000, 1000))\n"
     "def c_remainder(a: int, b: int) -> int:\n    if b == 0:\n        return 0\n    return a % b\n",
     "def c_remainder(a, b):\n    if b == 0:\n        return 0\n    return a % b\n",
     None, traps=["remainder sign"])

# ---------------------------------------------------------------- T06
task("T06", "wrap_angle", [("deg", -100000, 100000)], (0, 359),
     "Return the angle deg normalised into [0, 359] (for example -1 becomes 359 and 720 becomes 0).",
     lambda d: d % 360,
     "def wrap_angle(deg):\n    return deg % 360\n",
     "@ensures(0, 359)\n@requires(deg=(-100000, 100000))\n"
     "def wrap_angle(deg: int) -> int:\n    m = deg % 360\n    if m < 0:\n        m = m + 360\n    return m\n",
     None,
     "@ensures(0, 359)\n@requires(deg=(-100000, 100000))\ndef wrap_angle(deg: int) -> int:\n    return deg % 360\n",
     traps=["negative remainder"])

# ---------------------------------------------------------------- T07
task("T07", "manhattan_sat", [("x1", -1000000000, 1000000000), ("y1", -1000000000, 1000000000),
                              ("x2", -1000000000, 1000000000), ("y2", -1000000000, 1000000000)], (0, I32_MAX),
     "Return |x1 - x2| + |y1 - y2|. If the true value exceeds 2147483647, return 2147483647.",
     lambda x1, y1, x2, y2: min(I32_MAX, abs(x1 - x2) + abs(y1 - y2)),
     "def manhattan_sat(x1, y1, x2, y2):\n    dx = abs(x1 - x2)\n    dy = abs(y1 - y2)\n    if dx > 2147483647 - dy:\n        return 2147483647\n    return dx + dy\n",
     "@ensures(0, 2147483647)\n@requires(x1=(-1000000000, 1000000000), y1=(-1000000000, 1000000000), "
     "x2=(-1000000000, 1000000000), y2=(-1000000000, 1000000000))\n"
     "def manhattan_sat(x1: int, y1: int, x2: int, y2: int) -> int:\n    return sadd32(abs(x1 - x2), abs(y1 - y2))\n",
     "def manhattan_sat(x1, y1, x2, y2):\n    return min(2147483647, abs(x1 - x2) + abs(y1 - y2))\n",
     "@ensures(0, 2147483647)\n@requires(x1=(-1000000000, 1000000000), y1=(-1000000000, 1000000000), "
     "x2=(-1000000000, 1000000000), y2=(-1000000000, 1000000000))\n"
     "def manhattan_sat(x1: int, y1: int, x2: int, y2: int) -> int:\n    return min(abs(x1 - x2) + abs(y1 - y2), 2147483647)\n",
     traps=["overflow of the sum"])

# ---------------------------------------------------------------- T08
task("T08", "lerp_q8", [("a", -30000, 30000), ("b", -30000, 30000), ("t", 0, 256)], (-30000, 30000),
     "Linear interpolation in 1/256 steps: return a + floor((b - a) * t / 256). floor rounds toward minus infinity.",
     lambda a, b, t: a + ((b - a) * t) // 256,
     "def lerp_q8(a, b, t):\n    return a + ((b - a) * t) // 256\n",
     "@ensures(-30000, 30000)\n@requires(a=(-30000, 30000), b=(-30000, 30000), t=(0, 256))\n"
     "def lerp_q8(a: int, b: int, t: int) -> int:\n    return a + (((b - a) * t) >> 8)\n",
     None,
     "@ensures(-30000, 30000)\n@requires(a=(-30000, 30000), b=(-30000, 30000), t=(0, 256))\n"
     "def lerp_q8(a: int, b: int, t: int) -> int:\n    return a + ((b - a) * t) // 256\n",
     traps=["floor vs truncation"])

# ---------------------------------------------------------------- T09
task("T09", "count_bits", [("x", 0, I32_MAX)], (0, 31),
     "Return the number of 1 bits in x.",
     lambda x: bin(x).count("1"),
     "def count_bits(x):\n    c = 0\n    while x:\n        c += x & 1\n        x >>= 1\n    return c\n",
     "@ensures(0, 31)\n@requires(x=(0, 2147483647))\n"
     "def count_bits(x: int) -> int:\n    c = 0\n    for i in range(31):\n        c += (x >> i) & 1\n    return c\n",
     None, None, traps=["bounded loop"])

# ---------------------------------------------------------------- T10
task("T10", "isqrt_floor", [("n", 0, 2000000000)], (0, 44721),
     "Return floor(sqrt(n)) using integer arithmetic only.",
     lambda n: math.isqrt(n),
     "def isqrt_floor(n):\n    lo, hi = 0, 46341\n    while lo < hi:\n        mid = (lo + hi + 1) // 2\n        if mid <= n // mid:\n            lo = mid\n        else:\n            hi = mid - 1\n    return lo\n",
     "@ensures(0, 44721)\n@requires(n=(0, 2000000000))\n"
     "def isqrt_floor(n: int) -> int:\n    lo = 0\n    hi = 46341\n    for i in range(32):\n        if lo < hi:\n"
     "            mid = (lo + hi + 1) // 2\n            if mid <= n // mid:\n                lo = mid\n            else:\n                hi = mid - 1\n    return lo\n",
     "def isqrt_floor(n):\n    lo, hi = 0, 65536\n    while lo < hi:\n        mid = (lo + hi + 1) // 2\n        if mid * mid <= n:\n            lo = mid\n        else:\n            hi = mid - 1\n    return lo\n",
     "@ensures(0, 44721)\n@requires(n=(0, 2000000000))\n"
     "def isqrt_floor(n: int) -> int:\n    lo = 0\n    hi = 65536\n    for i in range(32):\n        if lo < hi:\n"
     "            mid = (lo + hi + 1) // 2\n            if mid * mid <= n:\n                lo = mid\n            else:\n                hi = mid - 1\n    return lo\n",
     traps=["overflow of mid * mid"])

# ---------------------------------------------------------------- T11
task("T11", "digit_sum", [("n", 0, I32_MAX)], (0, 90),
     "Return the sum of the decimal digits of n.",
     lambda n: sum(int(c) for c in str(n)),
     "def digit_sum(n):\n    s = 0\n    while n > 0:\n        s += n % 10\n        n //= 10\n    return s\n",
     "@ensures(0, 90)\n@requires(n=(0, 2147483647))\n"
     "def digit_sum(n: int) -> int:\n    s = 0\n    m = n\n    for i in range(10):\n        s += m % 10\n        m = m // 10\n    return s\n",
     None, None, traps=["bounded loop"])

# ---------------------------------------------------------------- T12
task("T12", "tax_owed", [("income", 0, 10000000)], (0, 1975000),
     "Tax: 0 on the first 50000; 10% on the part from 50000 to 200000; 20% on the part above 200000. "
     "Each band is computed with floor division. Return the total tax.",
     lambda i: 0 if i <= 50000 else ((i - 50000) * 10 // 100 if i <= 200000 else 15000 + (i - 200000) * 20 // 100),
     "def tax_owed(income):\n    if income <= 50000:\n        return 0\n    if income <= 200000:\n        return (income - 50000) * 10 // 100\n    return 15000 + (income - 200000) * 20 // 100\n",
     "@ensures(0, 1975000)\n@requires(income=(0, 10000000))\n"
     "def tax_owed(income: int) -> int:\n    t = 0\n    if income > 200000:\n        t = 15000 + (income - 200000) * 20 // 100\n"
     "    elif income > 50000:\n        t = (income - 50000) * 10 // 100\n    return t\n",
     "def tax_owed(income):\n    if income < 50000:\n        return 0\n    if income < 200000:\n        return (income - 50000) // 10\n    return 15000 + (income - 200000) // 5\n",
     None, traps=["band boundaries"])

# ---------------------------------------------------------------- T13
task("T13", "compare_fractions", [("a", -46000, 46000), ("b", -46000, 46000), ("c", -46000, 46000), ("d", -46000, 46000)], (-1, 1),
     "Compare a/b with c/d. Return 1 if a/b > c/d, -1 if a/b < c/d, 0 if equal. If b or d is 0, return 0. "
     "Denominators may be negative.",
     lambda a, b, c, d: 0 if b == 0 or d == 0 else ((Fraction(a, b) > Fraction(c, d)) - (Fraction(a, b) < Fraction(c, d))),
     "def compare_fractions(a, b, c, d):\n    if b == 0 or d == 0:\n        return 0\n    l, r = a * d, c * b\n    s = (l > r) - (l < r)\n"
     "    if (b < 0) != (d < 0):\n        s = -s\n    return s\n",
     "@ensures(-1, 1)\n@requires(a=(-46000, 46000), b=(-46000, 46000), c=(-46000, 46000), d=(-46000, 46000))\n"
     "def compare_fractions(a: int, b: int, c: int, d: int) -> int:\n    if b == 0 or d == 0:\n        return 0\n"
     "    l = a * d\n    r = c * b\n    s = 0\n    if l > r:\n        s = 1\n    elif l < r:\n        s = -1\n"
     "    if (b < 0) != (d < 0):\n        s = 0 - s\n    return s\n",
     "def compare_fractions(a, b, c, d):\n    if b == 0 or d == 0:\n        return 0\n    l, r = a * d, c * b\n    return (l > r) - (l < r)\n",
     None, traps=["negative denominators"])

# ---------------------------------------------------------------- T14
task("T14", "hp_after_hit", [("hp", 0, 1000), ("dmg", -1000, 1000), ("armor", 0, 100)], (0, 1000),
     "Effective damage = dmg * (100 - armor) / 100, rounded toward zero (negative dmg heals). "
     "Return hp - effective damage, limited to [0, 1000].",
     lambda hp, dmg, ar: max(0, min(1000, hp - tdiv(dmg * (100 - ar), 100))),
     "def hp_after_hit(hp, dmg, armor):\n    p = dmg * (100 - armor)\n    e = abs(p) // 100\n    e = -e if p < 0 else e\n    return max(0, min(1000, hp - e))\n",
     "@ensures(0, 1000)\n@requires(hp=(0, 1000), dmg=(-1000, 1000), armor=(0, 100))\n"
     "def hp_after_hit(hp: int, dmg: int, armor: int) -> int:\n    e = dmg * (100 - armor) // 100\n    return clamp(hp - e, 0, 1000)\n",
     "def hp_after_hit(hp, dmg, armor):\n    e = dmg * (100 - armor) // 100\n    return max(0, min(1000, hp - e))\n",
     None, traps=["rounding toward zero for negative damage"])

# ---------------------------------------------------------------- T15
task("T15", "gcd_int", [("a", 0, 1000000), ("b", 0, 1000000)], (0, 1000000),
     "Return the greatest common divisor of a and b. gcd(0, 0) is 0.",
     lambda a, b: math.gcd(a, b),
     "def gcd_int(a, b):\n    while b:\n        a, b = b, a % b\n    return a\n",
     "@ensures(0, 1000000)\n@requires(a=(0, 1000000), b=(0, 1000000))\n"
     "def gcd_int(a: int, b: int) -> int:\n    x = a\n    y = b\n    for i in range(40):\n        if y != 0:\n"
     "            t = x % y\n            x = y\n            y = t\n    return x\n",
     None, None, traps=["bounded loop"])

# ---------------------------------------------------------------- T16
task("T16", "saturating_mul", [("a", I32_MIN, I32_MAX), ("b", I32_MIN, I32_MAX)], (I32_MIN, I32_MAX),
     "Return a * b, but if the true product is above 2147483647 return 2147483647, and if it is below "
     "-2147483648 return -2147483648.",
     lambda a, b: max(I32_MIN, min(I32_MAX, a * b)),
     "def saturating_mul(a, b):\n    if a == 0 or b == 0:\n        return 0\n    neg = (a < 0) != (b < 0)\n"
     "    if a == -2147483648 or b == -2147483648:\n        other = b if a == -2147483648 else a\n"
     "        if other == 1:\n            return -2147483648\n        return 2147483647 if other < 0 else -2147483648\n"
     "    ua, ub = abs(a), abs(b)\n    if ua > 2147483647 // ub:\n        return -2147483648 if neg else 2147483647\n    return a * b\n",
     "@ensures(-2147483648, 2147483647)\n@requires(a=(-2147483648, 2147483647), b=(-2147483648, 2147483647))\n"
     "def saturating_mul(a: int, b: int) -> int:\n    r = 0\n    if a == 0 or b == 0:\n        r = 0\n    elif a == -2147483648:\n"
     "        if b == 1:\n            r = -2147483648\n        elif b < 0:\n            r = 2147483647\n        else:\n            r = -2147483648\n"
     "    elif b == -2147483648:\n        if a == 1:\n            r = -2147483648\n        elif a < 0:\n            r = 2147483647\n        else:\n            r = -2147483648\n"
     "    else:\n        ua = abs(a)\n        ub = abs(b)\n        if ua > 2147483647 // ub:\n            if (a < 0) != (b < 0):\n"
     "                r = -2147483648\n            else:\n                r = 2147483647\n        else:\n            r = a * b\n    return r\n",
     "def saturating_mul(a, b):\n    return max(-2147483648, min(2147483647, a * b))\n",
     "@ensures(-2147483648, 2147483647)\n@requires(a=(-2147483648, 2147483647), b=(-2147483648, 2147483647))\n"
     "def saturating_mul(a: int, b: int) -> int:\n    return clamp(a * b, -2147483648, 2147483647)\n",
     traps=["overflow detection", "INT_MIN edge cases"])

# ---------------------------------------------------------------- T17
task("T17", "days_in_month", [("month", 1, 12), ("year", 1, 9999)], (28, 31),
     "Return the number of days in the given month of the given Gregorian year.",
     lambda m, y: [31, 29 if (y % 4 == 0 and y % 100 != 0) or y % 400 == 0 else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1],
     "def days_in_month(month, year):\n    if month == 2:\n        leap = (year % 4 == 0 and year % 100 != 0) or year % 400 == 0\n        return 29 if leap else 28\n"
     "    return 30 if month in (4, 6, 9, 11) else 31\n",
     "@ensures(28, 31)\n@requires(month=(1, 12), year=(1, 9999))\n"
     "def days_in_month(month: int, year: int) -> int:\n    d = 31\n    if month == 4 or month == 6 or month == 9 or month == 11:\n        d = 30\n"
     "    elif month == 2:\n        d = 28\n        if (year % 4 == 0 and year % 100 != 0) or year % 400 == 0:\n            d = 29\n    return d\n",
     "def days_in_month(month, year):\n    if month == 2:\n        return 29 if year % 4 == 0 else 28\n    return 30 if month in (4, 6, 9, 11) else 31\n",
     None, traps=["century leap rule"])

# ---------------------------------------------------------------- T18
task("T18", "bounce_position", [("x", -1000000, 1000000), ("width", 1, 10000)], (0, 10000),
     "A point moves on a line and bounces between walls at 0 and width. Return the reflected position of x "
     "in [0, width]: with p = 2 * width and m = x mod p (mathematical, 0 <= m < p), return m if m <= width else p - m.",
     lambda x, w: (lambda m: m if m <= w else 2 * w - m)(x % (2 * w)),
     "def bounce_position(x, width):\n    p = 2 * width\n    m = x % p\n    return m if m <= width else p - m\n",
     "@ensures(0, 10000)\n@requires(x=(-1000000, 1000000), width=(1, 10000))\n"
     "def bounce_position(x: int, width: int) -> int:\n    p = width * 2\n    m = x % p\n    if m < 0:\n        m = m + p\n    r = m\n"
     "    if m > width:\n        r = p - m\n    return r\n",
     None,
     "@ensures(0, 10000)\n@requires(x=(-1000000, 1000000), width=(1, 10000))\n"
     "def bounce_position(x: int, width: int) -> int:\n    p = width * 2\n    m = x % p\n    r = m\n    if m > width:\n        r = p - m\n    return r\n",
     traps=["negative remainder"])

# ---------------------------------------------------------------- T19
task("T19", "rgb565", [("r", 0, 255), ("g", 0, 255), ("b", 0, 255)], (0, 65535),
     "Pack an 8-bit RGB colour into RGB565: (r >> 3) << 11 | (g >> 2) << 5 | (b >> 3).",
     lambda r, g, b: ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3),
     "def rgb565(r, g, b):\n    return ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)\n",
     "@ensures(0, 65535)\n@requires(r=(0, 255), g=(0, 255), b=(0, 255))\n"
     "def rgb565(r: int, g: int, b: int) -> int:\n    return ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)\n",
     None, None, traps=["easy control task"])

# ---------------------------------------------------------------- T20
task("T20", "checksum32", [("a", 0, 65535), ("b", 0, 65535), ("c", 0, 65535), ("d", 0, 65535)], (I32_MIN, I32_MAX),
     "s1 = (a + b + c + d) mod 65535; s2 = (4a + 3b + 2c + d) mod 65535. Return (s2 << 16) | s1 interpreted "
     "as a signed 32-bit integer (two's complement; values >= 2^31 become negative).",
     lambda a, b, c, d: wrap32(((((4 * a + 3 * b + 2 * c + d) % 65535) << 16) | ((a + b + c + d) % 65535))),
     "def checksum32(a, b, c, d):\n    s1 = (a + b + c + d) % 65535\n    s2 = (4 * a + 3 * b + 2 * c + d) % 65535\n"
     "    hi = s2 - 65536 if s2 >= 32768 else s2\n    return (hi << 16) | s1\n",
     "@allow_wrap\n@requires(a=(0, 65535), b=(0, 65535), c=(0, 65535), d=(0, 65535))\n"
     "def checksum32(a: int, b: int, c: int, d: int) -> int:\n    s1 = (a + b + c + d) % 65535\n"
     "    s2 = (4 * a + 3 * b + 2 * c + d) % 65535\n    return (s2 << 16) | s1\n",
     "def checksum32(a, b, c, d):\n    s1 = (a + b + c + d) % 65535\n    s2 = (4 * a + 3 * b + 2 * c + d) % 65535\n    return (s2 << 16) | s1\n",
     "@requires(a=(0, 65535), b=(0, 65535), c=(0, 65535), d=(0, 65535))\n"
     "def checksum32(a: int, b: int, c: int, d: int) -> int:\n    s1 = (a + b + c + d) % 65535\n"
     "    s2 = (4 * a + 3 * b + 2 * c + d) % 65535\n    return (s2 << 16) | s1\n",
     traps=["signed 32-bit wrap"])

assert len(TASKS) == 20
