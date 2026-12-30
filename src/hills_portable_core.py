"""
HILLS v5.1.0 — Portable core: lenient Python front end, counterexample checker, .hlp verifier.

Standard library only. `z3-solver` is used automatically when installed (proof mode); otherwise the
checker falls back to exhaustive or boundary + random testing and labels the result honestly.

Pipeline for an AI-written kernel:
    Python subset source  --lenient front end-->  small IR  --emit-->  canonical .hills source
                                                    |
                                                    +--> reference interpreter (exact HILLS i32 semantics)
                                                    +--> checker: overflow + @ensures, with concrete counterexamples

Author: Wing Hong Chan (Independent Researcher, Hong Kong)
License: MIT
"""
from __future__ import annotations

import ast
import hashlib
import itertools
import json
import random
import sys
from typing import Any

PORTABLE_VERSION = "6.0.0"
I32_MIN, I32_MAX = -(2**31), 2**31 - 1
MAX_LOOP_TRIP = 64
EXHAUSTIVE_LIMIT = 200_000
RANDOM_CASES = 20_000

try:  # dev mode: separate module; bundled mode: injected by tools/build_portable.py
    import hills_ai_ops as _ops  # type: ignore
except ImportError:  # pragma: no cover
    _ops = None

_ALLOWED_CALLS = {"min", "max", "abs", "sabs32", "clamp", "qmul16", "sqmul16", "qmul16_rne", "qdiv16", "sdiv32", "sadd32", "ssub32", "smul32", "mul_cmp", "ct_select", "sdot4_i8", "qsqrt16"}
_RESERVED = {
    "auto", "break", "case", "char", "const", "continue", "default", "do", "double", "else", "enum",
    "extern", "float", "for", "goto", "if", "inline", "int", "long", "register", "restrict", "return",
    "short", "signed", "sizeof", "static", "struct", "switch", "typedef", "union", "unsigned", "void",
    "volatile", "while", "fn", "let", "mut", "match", "loop", "type", "impl", "trait", "self", "Self",
    "super", "crate", "mod", "pub", "use", "where", "ref", "move", "box", "dyn", "async", "await",
    "local", "function", "then", "end", "elseif", "repeat", "until", "nil", "and", "or", "not", "in",
    "var", "new", "delete", "this", "class", "public", "private", "kernel", "i32", "u32", "i64",
    "true", "false", "mem", "mem_load", "mem_store", "result", "hills_ret", "module", "input", "output",
    "wire", "reg", "begin", "assign", "always", "initial", "integer",
} | _ALLOWED_CALLS | {"tdot8"}
_AUG = {ast.Add: "+", ast.Sub: "-", ast.Mult: "*", ast.FloorDiv: "/", ast.Mod: "%",
        ast.LShift: "<<", ast.RShift: ">>", ast.BitAnd: "&", ast.BitOr: "|", ast.BitXor: "^"}
_CMP = {ast.Lt: "<", ast.LtE: "<=", ast.Gt: ">", ast.GtE: ">=", ast.Eq: "==", ast.NotEq: "!="}
RET = "hills_ret"


class Diag:
    def __init__(self, code: str, line: int, msg: str, hint: str):
        self.code, self.line, self.msg, self.hint = code, line, msg, hint

    def as_dict(self) -> dict:
        return {"code": self.code, "line": self.line, "message": self.msg, "fix": self.hint}


class FrontEndError(Exception):
    def __init__(self, diags: list[Diag]):
        super().__init__("; ".join(f"{d.code}@{d.line}" for d in diags))
        self.diags = diags


# ============================================================================ i32 semantics (identical to HILLS)
def _w(x: int) -> int:
    x &= 0xFFFFFFFF
    return x - 0x100000000 if x & 0x80000000 else x


def _sdiv(a: int, b: int) -> int:
    a, b = _w(a), _w(b)
    if b == 0:
        return 0
    if a == I32_MIN and b == -1:
        return I32_MIN
    q = abs(a) // abs(b)
    return _w(-q if (a < 0) ^ (b < 0) else q)


def _srem(a: int, b: int) -> int:
    a, b = _w(a), _w(b)
    if b == 0 or (a == I32_MIN and b == -1):
        return 0
    return _w(a - _sdiv(a, b) * b)


def _clamp(x: int, lo: int, hi: int) -> int:
    return lo if x < lo else (hi if x > hi else x)


def _sadd32(a: int, b: int) -> int:
    s = a + b
    return I32_MAX if s > I32_MAX else (I32_MIN if s < I32_MIN else s)


def _ssub32(a: int, b: int) -> int:
    s = a - b
    return I32_MAX if s > I32_MAX else (I32_MIN if s < I32_MIN else s)


def _smul32(a: int, b: int) -> int:
    p = a * b
    return I32_MAX if p > I32_MAX else (I32_MIN if p < I32_MIN else p)


def _mul_cmp(a: int, b: int, c: int, d: int) -> int:
    l, r = a * b, c * d
    return 1 if l > r else (-1 if l < r else 0)


def _abs(x: int) -> int:
    return I32_MAX if x == I32_MIN else (-x if x < 0 else x)


def _qmul16(a: int, b: int) -> int:
    return _w((a * b) >> 16)


def _sqmul16(a: int, b: int) -> int:
    q = (a * b) >> 16
    return I32_MAX if q > I32_MAX else (I32_MIN if q < I32_MIN else q)


def _qmul16_rne(a: int, b: int) -> int:
    p = a * b
    q0, r = p >> 16, p & 0xFFFF
    q = q0 + (1 if (r > 32768 or (r == 32768 and (q0 & 1) != 0)) else 0)
    return I32_MAX if q > I32_MAX else (I32_MIN if q < I32_MIN else q)


def _sdiv32(a: int, b: int) -> int:
    if b == 0:
        return I32_MAX if a > 0 else (I32_MIN if a < 0 else 0)
    if a == I32_MIN and b == -1:
        return I32_MAX
    q = abs(a) // abs(b)
    return -q if (a < 0) ^ (b < 0) else q


def _qdiv16(a: int, b: int) -> int:
    if b == 0:
        return I32_MAX if a > 0 else (I32_MIN if a < 0 else 0)
    n = a << 16
    q = abs(n) // abs(b)
    if (n < 0) ^ (b < 0):
        q = -q
    return I32_MAX if q > I32_MAX else (I32_MIN if q < I32_MIN else q)


def _sdot4_i8(a: int, b: int, acc: int) -> int:
    ua, ub = _w(a) & 0xFFFFFFFF, _w(b) & 0xFFFFFFFF
    d = 0
    for k in range(4):
        ra, rb = (ua >> (k * 8)) & 0xFF, (ub >> (k * 8)) & 0xFF
        la = ra - 256 if (ra & 0x80) else ra
        lb = rb - 256 if (rb & 0x80) else rb
        d += la * lb
    return _sadd32(_w(acc), d)


def _qsqrt16(x: int) -> int:
    x = _w(x)
    if x <= 0:
        return 0
    ux, rem, root = x & 0xFFFFFFFF, 0, 0
    for k in range(23, -1, -1):
        b2 = ((ux >> ((k - 8) * 2)) & 3) if k >= 8 else 0
        rem = (rem << 2) | b2
        cand = (root << 2) | 1
        if rem >= cand:
            rem -= cand
            root = (root << 1) | 1
        else:
            root <<= 1
    return _w(root)


def sanitize_host_i32(val: Any, name: str = "arg", *, null_as: int | None = None) -> int:
    """Strict Host I/O Boundary Guard (`v5.8.0`): rejects SQL NULL/None, R NA, bool, float, NaN, and >32-bit ints."""
    if val is None or val in ("NA", "NULL"):
        if null_as is not None:
            return sanitize_host_i32(null_as, name)
        raise TypeError(f"HILLS_HOST_IO_ERR: '{name}' received None/NULL/NA; clean SQL NULL or pass null_as")
    if isinstance(val, bool):
        raise TypeError(f"HILLS_HOST_IO_ERR: '{name}' received bool; pass explicit int 0 or 1")
    if isinstance(val, str):
        s = val.strip()
        if not s or not (s.isdigit() or (s[0] == "-" and s[1:].isdigit())):
            raise TypeError(f"HILLS_HOST_IO_ERR: '{name}'={val!r} is not a clean base-10 integer string")
        iv = int(s, 10)
    elif isinstance(val, int):
        iv = int(val)
    else:
        raise TypeError(f"HILLS_HOST_IO_ERR: '{name}'={val!r} must be an exact int (got {type(val).__name__})")
    if iv < I32_MIN or iv > I32_MAX:
        raise ValueError(f"HILLS_HOST_IO_ERR: '{name}'={iv} overflows signed 32-bit range [{I32_MIN}, {I32_MAX}]")
    return iv


def det_rand32(seed: int, tick: int) -> int:
    """Stateless Counter-Based Deterministic 32-Bit Bijective PRNG (`v5.8.0`)."""
    def h32(u: int) -> int:
        u = (u ^ (u >> 16)) & 0xFFFFFFFF
        u = (u * 0x85EBCA6B) & 0xFFFFFFFF
        u = (u ^ (u >> 13)) & 0xFFFFFFFF
        u = (u * 0xC2B2AE35) & 0xFFFFFFFF
        return (u ^ (u >> 16)) & 0xFFFFFFFF

    s = sanitize_host_i32(seed, "seed") & 0xFFFFFFFF
    t = sanitize_host_i32(tick, "tick") & 0xFFFFFFFF
    return _w(h32((s ^ h32((t ^ 0x9E3779B9) & 0xFFFFFFFF)) & 0xFFFFFFFF))


# ============================================================================ Lenient front end
class _Lower:
    def __init__(self, src: str):
        self.src = src
        self.diags: list[Diag] = []
        self.warnings: list[Diag] = []
        self.assigned: list[str] = []
        self.read: list[tuple[str, int]] = []
        self.params: list[str] = []
        self.name = ""
        self.ensures: tuple[int, int] | None = None
        self.requires: dict[str, tuple[int, int]] = {}
        self.golden: list[tuple[list[int], int]] = []
        self.allow_wrap = False

    def err(self, code: str, node: Any, msg: str, hint: str) -> None:
        self.diags.append(Diag(code, getattr(node, "lineno", 0), msg, hint))

    def warn(self, code: str, node: Any, msg: str, hint: str) -> None:
        self.warnings.append(Diag(code, getattr(node, "lineno", 0), msg, hint))

    # ---------------------------------------------------------------- top level
    def run(self) -> dict:
        try:
            tree = ast.parse(self.src)
        except SyntaxError as e:
            raise FrontEndError([Diag("E_SYNTAX", e.lineno or 0, f"Python syntax error: {e.msg}",
                                      "Fix the Python syntax first.")])
        funcs = [n for n in tree.body if isinstance(n, ast.FunctionDef)]
        others = [n for n in tree.body if not isinstance(n, ast.FunctionDef)
                  and not (isinstance(n, ast.Expr) and isinstance(getattr(n, "value", None), ast.Constant))]
        for n in others:
            if isinstance(n, (ast.Import, ast.ImportFrom)):
                self.err("E_IMPORT", n, "imports are not allowed", "Remove the import; only built-in integer operations are available.")
            else:
                self.err("E_ONE_FUNCTION", n, "code outside the function is not allowed",
                         "Put everything inside one function.")
        if len(funcs) != 1:
            self.err("E_ONE_FUNCTION", funcs[1] if len(funcs) > 1 else tree, f"expected exactly 1 function, found {len(funcs)}",
                     "Write exactly one function; inline any helper logic.")
            raise FrontEndError(self.diags)
        fn = funcs[0]
        self.name = fn.name
        self._check_name(fn.name, fn)
        self._decorators(fn)
        a = fn.args
        if a.vararg or a.kwarg or a.kwonlyargs or a.defaults or a.posonlyargs:
            self.err("E_UNSUPPORTED_SYNTAX", fn, "only plain positional parameters are allowed",
                     "Use def f(a: int, b: int) -> int with no defaults, *args or **kwargs.")
        for p in a.args:
            self._check_name(p.arg, p)
            if p.annotation is not None and not (isinstance(p.annotation, ast.Name) and p.annotation.id == "int"):
                self.err("E_TYPE", p, f"parameter '{p.arg}' must be int", "Annotate every parameter as int.")
            self.params.append(p.arg)
        if not self.params:
            self.err("E_UNSUPPORTED_SYNTAX", fn, "function needs at least one parameter", "Add at least one int parameter.")
        for p in self.requires:
            if p not in self.params:
                self.err("E_REQUIRES", fn, f"@requires names unknown parameter '{p}'", "Use the exact parameter names.")
        for g_args, _ in self.golden:
            if len(g_args) != len(self.params):
                self.err("E_GOLDEN", fn, f"@golden case has {len(g_args)} args, expected {len(self.params)}",
                         f"Write @golden((({', '.join('0' for _ in self.params)}), expected), ...).")
        body = [s for s in fn.body if not (isinstance(s, ast.Expr) and isinstance(s.value, ast.Constant) and isinstance(s.value.value, str))]
        stmts, terminated = self.seq(body)
        if not terminated:
            self.err("E_MISSING_RETURN", fn.body[-1] if fn.body else fn, "not every path returns a value",
                     "Make sure the function always ends with return <int expression>.")
        assigned = set(self.assigned)
        for name, line in self.read:
            if name not in assigned and name not in self.params:
                self.diags.append(Diag("E_UNDEFINED", line, f"'{name}' is used but never assigned",
                                       "Assign the variable before using it, or check the spelling."))
        if self.diags:
            raise FrontEndError(self.diags)
        locals_ = [n for n in dict.fromkeys(self.assigned) if n not in self.params]
        return {"name": self.name, "params": self.params, "locals": locals_, "body": stmts,
                "ensures": self.ensures, "requires": self.requires, "golden": self.golden, "allow_wrap": self.allow_wrap}

    def _check_name(self, name: str, node: Any) -> None:
        if name.startswith("_") or name in _RESERVED:
            self.err("E_NAME", node, f"name '{name}' is reserved in one of the 9 HILLS targets",
                     f"Rename '{name}' (no leading underscore, avoid C/Rust/Luau/Verilog keywords), e.g. '{name.strip('_')}_v'.")

    def _int_const(self, node: Any) -> int | None:
        if isinstance(node, ast.Constant) and isinstance(node.value, int) and not isinstance(node.value, bool):
            return node.value
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
            v = self._int_const(node.operand)
            return None if v is None else -v
        return None

    def _decorators(self, fn: ast.FunctionDef) -> None:
        for d in fn.decorator_list:
            if isinstance(d, ast.Name) and d.id == "allow_wrap":
                self.allow_wrap = True
                continue
            if isinstance(d, ast.Call) and isinstance(d.func, ast.Name) and d.func.id == "ensures":
                vals = [self._int_const(x) for x in d.args]
                if len(vals) != 2 or None in vals or vals[0] > vals[1]:
                    self.err("E_ENSURES", d, "@ensures needs two integer constants lo <= hi", "Write @ensures(0, 1000).")
                else:
                    self.ensures = (vals[0], vals[1])
                continue
            if isinstance(d, ast.Call) and isinstance(d.func, ast.Name) and d.func.id == "requires":
                for kw in d.keywords:
                    v = kw.value
                    ok = isinstance(v, ast.Tuple) and len(v.elts) == 2
                    lo = self._int_const(v.elts[0]) if ok else None
                    hi = self._int_const(v.elts[1]) if ok else None
                    if lo is None or hi is None or lo > hi or lo < I32_MIN or hi > I32_MAX:
                        self.err("E_REQUIRES", d, f"bad @requires range for '{kw.arg}'", "Write @requires(x=(0, 100)).")
                    else:
                        self.requires[kw.arg] = (lo, hi)
                continue
            if isinstance(d, ast.Call) and isinstance(d.func, ast.Name) and d.func.id == "golden":
                if not d.args or d.keywords:
                    self.err("E_GOLDEN", d, "@golden needs one or more ((arg1, ...), expected) pairs",
                             "Write @golden(((10, 20), 30), ((-7, 2), -4)).")
                    continue
                for item in d.args:
                    if not (isinstance(item, (ast.Tuple, ast.List)) and len(item.elts) == 2):
                        self.err("E_GOLDEN", item, "@golden entry must be (args_tuple, expected_int)",
                                 "Write @golden(((a, b), expected)).")
                        continue
                    lhs, rhs = item.elts
                    exp_v = self._int_const(rhs)
                    if isinstance(lhs, (ast.Tuple, ast.List)):
                        arg_vs = [self._int_const(x) for x in lhs.elts]
                    else:
                        arg_vs = [self._int_const(lhs)]
                    if exp_v is None or any(v is None for v in arg_vs) or exp_v < I32_MIN or exp_v > I32_MAX or any(v < I32_MIN or v > I32_MAX for v in arg_vs):
                        self.err("E_GOLDEN", item, "@golden values must be 32-bit integer constants",
                                 "Use integer literals inside [-2147483648, 2147483647].")
                    else:
                        self.golden.append(([int(v) for v in arg_vs], int(exp_v)))
                continue
            self.err("E_DECORATOR", d, "unknown decorator", "Only @ensures(lo, hi), @requires(name=(lo, hi)), @golden(((args...), expected)) and @allow_wrap are allowed.")

    # ---------------------------------------------------------------- statements
    def seq(self, stmts: list) -> tuple[list, bool]:
        out: list = []
        for i, s in enumerate(stmts):
            if isinstance(s, ast.Return):
                if s.value is None:
                    self.err("E_MISSING_RETURN", s, "return needs a value", "Return an int expression.")
                    return out, True
                self.assigned.append(RET)
                out.append(("assign", RET, self.expr(s.value), s.lineno))
                return out, True
            if isinstance(s, ast.If):
                cond = self.expr(s.test)
                th, tt = self.seq(s.body)
                el, et = self.seq(s.orelse)
                rest = stmts[i + 1:]
                if tt and et:
                    out.append(("if", cond, th, el, s.lineno))
                    return out, True
                if tt and rest:
                    r, rt = self.seq(rest)
                    out.append(("if", cond, th, el + r, s.lineno))
                    return out, rt
                if et and rest:
                    r, rt = self.seq(rest)
                    out.append(("if", cond, th + r, el, s.lineno))
                    return out, rt
                out.append(("if", cond, th, el, s.lineno))
                if tt or et:
                    return out, False
                continue
            out.extend(self.simple(s))
        return out, False

    def simple(self, s: Any) -> list:
        if isinstance(s, ast.Assign):
            if len(s.targets) != 1 or not isinstance(s.targets[0], ast.Name):
                self.err("E_UNSUPPORTED_SYNTAX", s, "only single-variable assignment is allowed",
                         "Write one assignment per line: a = ... (no tuples, lists or attributes).")
                return []
            return [self._assign(s.targets[0].id, self.expr(s.value), s)]
        if isinstance(s, ast.AnnAssign):
            if not isinstance(s.target, ast.Name) or s.value is None:
                self.err("E_UNSUPPORTED_SYNTAX", s, "annotated assignment needs a name and a value", "Write x: int = 0.")
                return []
            return [self._assign(s.target.id, self.expr(s.value), s)]
        if isinstance(s, ast.AugAssign):
            if not isinstance(s.target, ast.Name) or type(s.op) not in _AUG:
                self.err("E_UNSUPPORTED_SYNTAX", s, "unsupported augmented assignment", "Use x = x + y style.")
                return []
            name = s.target.id
            self.read.append((name, s.lineno))
            if isinstance(s.op, ast.FloorDiv):
                self._div_warn(s, s.value)
            if isinstance(s.op, ast.Mod):
                self.warn("W_MOD_SIGN", s, "% follows the dividend's sign in HILLS (C-style), not Python's",
                          "Results differ only for negative operands.")
            e = ("b", _AUG[type(s.op)], ("v", name), self.expr(s.value), s.lineno)
            return [self._assign(name, e, s)]
        if isinstance(s, ast.For):
            return self._for(s)
        if isinstance(s, ast.While):
            self.err("E_WHILE", s, "while loops are not allowed (termination cannot be proven)",
                     f"Use for i in range(N) with a constant N <= {MAX_LOOP_TRIP}.")
            return []
        if isinstance(s, (ast.Import, ast.ImportFrom)):
            self.err("E_IMPORT", s, "imports are not allowed", "Remove the import.")
            return []
        if isinstance(s, ast.Pass):
            return []
        if isinstance(s, ast.Expr) and isinstance(s.value, ast.Call):
            self.err("E_SIDE_EFFECT", s, "standalone calls (print, etc.) are not allowed", "Remove it; kernels have no side effects.")
            return []
        self.err("E_UNSUPPORTED_SYNTAX", s, f"'{type(s).__name__}' is not supported",
                 "Allowed: assignment, +=, if/elif/else, for i in range(const), return.")
        return []

    def _assign(self, name: str, e: Any, node: Any) -> tuple:
        self._check_name(name, node)
        if name in self.params and name != RET:
            pass
        self.assigned.append(name)
        return ("assign", name, e, node.lineno)

    def _for(self, s: ast.For) -> list:
        if s.orelse:
            self.err("E_UNSUPPORTED_SYNTAX", s, "for-else is not allowed", "Remove the else block.")
        ok = (isinstance(s.target, ast.Name) and isinstance(s.iter, ast.Call) and isinstance(s.iter.func, ast.Name)
              and s.iter.func.id == "range" and 1 <= len(s.iter.args) <= 2 and not s.iter.keywords)
        consts = [self._int_const(a) for a in s.iter.args] if ok else []
        if not ok or None in consts:
            self.err("E_LOOP_BOUND", s, "loop bounds must be integer constants",
                     f"Use for i in range(N) or range(A, B) with literal numbers (at most {MAX_LOOP_TRIP} iterations).")
            return []
        start, end = (0, consts[0]) if len(consts) == 1 else (consts[0], consts[1])
        if end < start or end - start > MAX_LOOP_TRIP:
            self.err("E_LOOP_BOUND", s, f"loop runs {max(0, end - start)} times; limit is {MAX_LOOP_TRIP}",
                     f"Keep each loop at {MAX_LOOP_TRIP} iterations or fewer.")
            return []
        iv = s.target.id
        self._check_name(iv, s)
        self.assigned.append(iv)
        body, term = self.seq(s.body)
        if term:
            self.err("E_RETURN_IN_LOOP", s, "return inside a loop is not allowed",
                     "Store the value in a variable inside the loop and return once after the loop.")
        return [("for", iv, start, end, body, s.lineno)]

    def _div_warn(self, node: Any, divisor: Any) -> None:
        k = self._int_const(divisor)
        if k is not None and k > 1 and (k & (k - 1)) == 0:
            sh = k.bit_length() - 1
            self.warn("W_DIV_TRUNC", node, f"// {k} truncates toward zero in HILLS (Python floors)",
                      f"If the spec says floor (round toward minus infinity) and the value can be negative, use '>> {sh}' instead of '// {k}'.")
        else:
            self.warn("W_DIV_TRUNC", node, "// becomes HILLS division, which truncates toward zero (Python floors)",
                      "Results differ only when signs differ; if the spec says floor and values can be negative, adjust explicitly.")

    # ---------------------------------------------------------------- expressions
    def _is_bool(self, n: Any) -> bool:
        return (isinstance(n, (ast.Compare, ast.BoolOp)) or (isinstance(n, ast.UnaryOp) and isinstance(n.op, ast.Not))
                or (isinstance(n, ast.Constant) and isinstance(n.value, bool)))

    def expr(self, n: Any) -> Any:
        ln = getattr(n, "lineno", 0)
        if isinstance(n, ast.Constant):
            v = n.value
            if isinstance(v, bool):
                return ("c", 1 if v else 0)
            if isinstance(v, int):
                if v < I32_MIN or v > I32_MAX:
                    self.err("E_CONST_RANGE", n, f"constant {v} does not fit in 32-bit int", "Use a value in [-2147483648, 2147483647].")
                return ("c", v)
            if isinstance(v, float):
                self.err("E_FLOAT", n, f"float literal {v} is not allowed", "Use integers only; for fractions use fixed point (e.g. x * 3 // 4, or Q16 with qmul16).")
            elif isinstance(v, str):
                self.err("E_STRING", n, "strings are not allowed", "Use integer codes instead of strings.")
            else:
                self.err("E_UNSUPPORTED_SYNTAX", n, f"constant {v!r} is not allowed", "Use integers only.")
            return ("c", 0)
        if isinstance(n, ast.Name):
            self.read.append((n.id, ln))
            return ("v", n.id)
        if isinstance(n, ast.UnaryOp):
            if isinstance(n.op, ast.USub):
                c = self._int_const(n)
                if c is not None:
                    return self.expr(ast.copy_location(ast.Constant(c), n))
                return ("b", "-", ("c", 0), self.expr(n.operand), ln)
            if isinstance(n.op, ast.UAdd):
                return self.expr(n.operand)
            if isinstance(n.op, ast.Not):
                return ("b", "==", self.expr(n.operand), ("c", 0), ln)
            if isinstance(n.op, ast.Invert):
                return ("b", "^", self.expr(n.operand), ("c", -1), ln)
        if isinstance(n, ast.BinOp):
            if isinstance(n.op, ast.Div):
                self.err("E_TRUE_DIV", n, "'/' is true (float) division", "Use // for integer division (HILLS truncates toward zero).")
                return ("c", 0)
            if isinstance(n.op, ast.Pow):
                self.err("E_POW", n, "'**' is not allowed", "Multiply explicitly (x * x) or use a loop with a constant bound.")
                return ("c", 0)
            if type(n.op) not in _AUG:
                self.err("E_UNSUPPORTED_SYNTAX", n, "unsupported operator", "Use + - * // % << >> & | ^.")
                return ("c", 0)
            if isinstance(n.op, ast.FloorDiv):
                self._div_warn(n, n.right)
            if isinstance(n.op, ast.Mod):
                self.warn("W_MOD_SIGN", n, "% follows the dividend's sign in HILLS (C-style)", "Results differ only for negative operands.")
            return ("b", _AUG[type(n.op)], self.expr(n.left), self.expr(n.right), ln)
        if isinstance(n, ast.Compare):
            parts, left = [], n.left
            for op, right in zip(n.ops, n.comparators):
                if type(op) not in _CMP:
                    self.err("E_UNSUPPORTED_SYNTAX", n, "unsupported comparison", "Use < <= > >= == !=.")
                    return ("c", 0)
                parts.append(("b", _CMP[type(op)], self.expr(left), self.expr(right), ln))
                left = right
            e = parts[0]
            for p in parts[1:]:
                e = ("b", "&", e, p, ln)
            return e
        if isinstance(n, ast.BoolOp):
            if not all(self._is_bool(v) for v in n.values):
                self.err("E_BOOL_OP", n, "'and'/'or' are only allowed between comparisons",
                         "Compare explicitly, e.g. (a != 0) and (b > 3).")
                return ("c", 0)
            op = "&" if isinstance(n.op, ast.And) else "|"
            e = self.expr(n.values[0])
            for v in n.values[1:]:
                e = ("b", op, e, self.expr(v), ln)
            return e
        if isinstance(n, ast.IfExp):
            return ("call", "ct_select", [self.expr(n.test), self.expr(n.body), self.expr(n.orelse)], ln)
        if isinstance(n, ast.Call):
            if not isinstance(n.func, ast.Name) or n.keywords:
                self.err("E_UNSUPPORTED_CALL", n, "only simple built-in calls are allowed", f"Allowed: {', '.join(sorted(_ALLOWED_CALLS))}.")
                return ("c", 0)
            f = n.func.id
            if f == self.name:
                self.err("E_RECURSION", n, "recursion is not allowed", "Rewrite with a bounded for loop.")
                return ("c", 0)
            if f not in _ALLOWED_CALLS:
                self.err("E_UNSUPPORTED_CALL", n, f"'{f}' is not available", f"Allowed: {', '.join(sorted(_ALLOWED_CALLS))}.")
                return ("c", 0)
            arity = {"min": 2, "max": 2, "abs": 1, "sabs32": 1, "clamp": 3, "qmul16": 2,
                     "sqmul16": 2, "qmul16_rne": 2, "qdiv16": 2, "sdiv32": 2,
                     "sadd32": 2, "ssub32": 2, "smul32": 2, "mul_cmp": 4, "ct_select": 3,
                     "sdot4_i8": 3, "qsqrt16": 1}[f]
            if len(n.args) != arity:
                self.err("E_UNSUPPORTED_CALL", n, f"{f} takes exactly {arity} arguments", f"Call {f} with {arity} arguments (nest for more).")
                return ("c", 0)
            if f == "sabs32":
                return ("call", "abs", [self.expr(n.args[0])], ln)
            if f in ("min", "max"):
                inner = n.args[0]
                other = n.args[1]
                if (isinstance(inner, ast.Call) and isinstance(inner.func, ast.Name) and len(inner.args) == 2
                        and inner.func.id == ("max" if f == "min" else "min")):
                    a_lo = self._int_const(inner.args[1])
                    a_hi = self._int_const(other)
                    if f == "min" and a_lo is not None and a_hi is not None and a_lo <= a_hi:
                        return ("call", "clamp", [self.expr(inner.args[0]), ("c", a_lo), ("c", a_hi)], ln)
                    if f == "max" and a_lo is not None and a_hi is not None and a_hi <= a_lo:
                        return ("call", "clamp", [self.expr(inner.args[0]), ("c", a_hi), ("c", a_lo)], ln)
                a, b = self.expr(n.args[0]), self.expr(n.args[1])
                cmp = "<" if f == "min" else ">"
                return ("call", "ct_select", [("b", cmp, a, b, ln), a, b], ln)
            return ("call", f, [self.expr(x) for x in n.args], ln)
        if isinstance(n, (ast.List, ast.Tuple, ast.Dict, ast.Set, ast.Subscript, ast.Attribute, ast.Lambda, ast.ListComp)):
            self.err("E_UNSUPPORTED_SYNTAX", n, f"'{type(n).__name__}' is not supported", "Use plain int variables only (no lists, dicts, attributes).")
            return ("c", 0)
        self.err("E_UNSUPPORTED_SYNTAX", n, f"'{type(n).__name__}' is not supported", "Use integer arithmetic, comparisons and allowed calls.")
        return ("c", 0)


def lower(source: str) -> tuple[dict, list[Diag]]:
    lw = _Lower(source)
    ir = lw.run()
    return ir, lw.warnings


# ============================================================================ .hills emitter
def _emit_e(e: Any) -> str:
    k = e[0]
    if k == "c":
        return f"({e[1]})" if e[1] < 0 else str(e[1])
    if k == "v":
        return e[1]
    if k == "b":
        return f"({_emit_e(e[2])} {e[1]} {_emit_e(e[3])})"
    return f"{e[1]}({', '.join(_emit_e(a) for a in e[2])})"


def emit_hills(ir: dict) -> str:
    lines = []
    if ir["ensures"]:
        lines.append(f"@ensures({ir['ensures'][0]}, {ir['ensures'][1]})")
    params = ", ".join(f"{p}: i32" for p in ir["params"])
    lines.append(f"kernel {ir['name']}({params}) -> i32 {{")
    loop_vars = set()

    def collect_loops(stmts):
        for s in stmts:
            if s[0] == "for":
                loop_vars.add(s[1])
                collect_loops(s[4])
            elif s[0] == "if":
                collect_loops(s[2])
                collect_loops(s[3])

    collect_loops(ir["body"])
    for v in ir["locals"]:
        if v not in loop_vars:
            lines.append(f"  let {v}: i32 = 0;")

    def blk(stmts, pad):
        for s in stmts:
            if s[0] == "assign":
                lines.append(f"{pad}{s[1]} = {_emit_e(s[2])};")
            elif s[0] == "if":
                lines.append(f"{pad}if ({_emit_e(s[1])}) {{")
                blk(s[2], pad + "  ")
                if s[3]:
                    lines.append(f"{pad}}} else {{")
                    blk(s[3], pad + "  ")
                lines.append(f"{pad}}}")
            elif s[0] == "for":
                lines.append(f"{pad}for {s[1]} in {s[2]}..{s[3]} {{")
                blk(s[4], pad + "  ")
                lines.append(f"{pad}}}")

    blk(ir["body"], "  ")
    lines.append(f"  return {RET};")
    lines.append("}")
    return "\n".join(lines) + "\n"


# ============================================================================ Reference interpreter (exact HILLS semantics)
class _Overflow(Exception):
    def __init__(self, line: int, op: str, raw: int):
        self.line, self.op, self.raw = line, op, raw


def _eval(e: Any, env: dict, track: bool) -> int:
    k = e[0]
    if k == "c":
        return _w(e[1])
    if k == "v":
        return _w(env[e[1]])
    if k == "b":
        op, a, b = e[1], _eval(e[2], env, track), _eval(e[3], env, track)
        if op in ("+", "-", "*"):
            raw = a + b if op == "+" else (a - b if op == "-" else a * b)
            if track and (raw < I32_MIN or raw > I32_MAX):
                raise _Overflow(e[4], op, raw)
            return _w(raw)
        if op == "/":
            return _sdiv(a, b)
        if op == "%":
            return _srem(a, b)
        if op == "<<":
            if track and (b < 0 or b > 31):
                raise _Overflow(e[4], "shift_count<<", b)
            raw = a << (b & 31)
            if track and (raw < I32_MIN or raw > I32_MAX):
                raise _Overflow(e[4], op, raw)
            return _w(raw)
        if op == ">>":
            if track and (b < 0 or b > 31):
                raise _Overflow(e[4], "shift_count>>", b)
            return _w(a >> (b & 31))
        if op == "&":
            return _w(a & b)
        if op == "|":
            return _w(a | b)
        if op == "^":
            return _w(a ^ b)
        return 1 if {"<": a < b, "<=": a <= b, ">": a > b, ">=": a >= b, "==": a == b, "!=": a != b}[op] else 0
    f, args = e[1], [_eval(x, env, track) for x in e[2]]
    if f == "clamp":
        return _clamp(*args)
    if f == "ct_select":
        return args[1] if args[0] != 0 else args[2]
    if f == "abs":
        return _abs(args[0])
    if f == "qmul16":
        raw = (args[0] * args[1]) >> 16
        if track and (raw < I32_MIN or raw > I32_MAX):
            raise _Overflow(e[3], "qmul16", raw)
        return _w(raw)
    if f == "sqmul16":
        return _sqmul16(*args)
    if f == "qmul16_rne":
        return _qmul16_rne(*args)
    if f == "sdiv32":
        return _sdiv32(*args)
    if f == "qdiv16":
        return _qdiv16(*args)
    if f == "sadd32":
        return _sadd32(*args)
    if f == "ssub32":
        return _ssub32(*args)
    if f == "smul32":
        return _smul32(*args)
    if f == "mul_cmp":
        return _mul_cmp(*args)
    if f == "sdot4_i8":
        return _sdot4_i8(*args)
    if f == "qsqrt16":
        return _qsqrt16(args[0])
    raise ValueError(f"unknown call {f}")


def _exec(stmts: list, env: dict, track: bool) -> None:
    for s in stmts:
        if s[0] == "assign":
            env[s[1]] = _w(_eval(s[2], env, track))
        elif s[0] == "if":
            _exec(s[2] if _eval(s[1], env, track) != 0 else s[3], env, track)
        else:
            for i in range(s[2], s[3]):
                env[s[1]] = i
                _exec(s[4], env, track)


def interpret(ir: dict, args: list[int], track_overflow: bool = False) -> int:
    env = {p: _w(a) for p, a in zip(ir["params"], args)}
    for v in ir["locals"]:
        env.setdefault(v, 0)
    _exec(ir["body"], env, track_overflow)
    return _w(env[RET])


# ============================================================================ Checker
def _domain(ir: dict) -> list[tuple[int, int]]:
    return [ir["requires"].get(p, (I32_MIN, I32_MAX)) for p in ir["params"]]


def _violation(ir: dict, args: list[int]) -> dict | None:
    if not ir["allow_wrap"]:
        try:
            interpret(ir, args, track_overflow=True)
        except _Overflow as o:
            out = interpret(ir, args)
            return {"kind": "overflow", "args": dict(zip(ir["params"], args)), "line": o.line, "op": o.op,
                    "exact_value": o.raw, "wrapped_result": out}
    if ir["ensures"]:
        out = interpret(ir, args)
        lo, hi = ir["ensures"]
        if out < lo or out > hi:
            return {"kind": "ensures", "args": dict(zip(ir["params"], args)), "result": out, "ensures": [lo, hi]}
    return None


def _fix_hint(v: dict, ir: dict) -> str:
    args = ", ".join(f"{k} = {val}" for k, val in v["args"].items())
    if v["kind"] == "overflow":
        if str(v["op"]).startswith("shift_count"):
            return (f"When {args}: shift count on line {v['line']} is {v['exact_value']}, outside [0, 31] "
                    f"(undefined behavior in C99/C++, panic in debug Rust, and Python x>>32=0 disagrees with JVM/JS/WASM x>>(32&31)=x). "
                    f"Fix: clamp or mask the shift count to 0..31 (e.g. clamp(sh, 0, 31) or (sh & 31)), or restrict it in @requires(...).")
        sat_tip = {"+": "sadd32(a, b)", "-": "ssub32(a, b)", "*": "smul32(a, b) or mul_cmp(a, b, c, d)"}.get(v["op"], "")
        sat_clause = f" use {sat_tip} if saturation/64-bit comparison is wanted," if sat_tip else ""
        base = (f"When {args}: the '{v['op']}' on line {v['line']} gives {v['exact_value']}, which does not fit in 32-bit int "
                f"(it would silently wrap to a wrong value). Fix: limit inputs with @requires(...),{sat_clause} clamp intermediate values, "
                f"or add @allow_wrap only if wrapping is intended (e.g. hashing).")
        if v["op"] == "<<":
            base += (" Note: if the spec asks for a signed 32-bit / two's-complement result (checksums, hashes, packing bits "
                     "into the top bit), wrap-around IS intended: add @allow_wrap and keep the shift.")
        return base
    lo, hi = v["ensures"]
    return (f"When {args}: the function returns {v['result']}, outside @ensures({lo}, {hi}). "
            f"Fix: wrap the final value with clamp(value, {lo}, {hi}), or restrict inputs with @requires(...).")


def _search(ir: dict, seed: int = 20261228) -> tuple[str, int, dict | None]:
    dom = _domain(ir)
    size = 1
    for lo, hi in dom:
        size *= (hi - lo + 1)
        if size > EXHAUSTIVE_LIMIT:
            break
    if size <= EXHAUSTIVE_LIMIT:
        n = 0
        for args in itertools.product(*[range(lo, hi + 1) for lo, hi in dom]):
            n += 1
            v = _violation(ir, list(args))
            if v:
                return "exhaustive", n, v
        return "exhaustive", n, None
    corner_sets = []
    for lo, hi in dom:
        c = {lo, hi, lo + 1 if lo < hi else lo, hi - 1 if hi > lo else hi, (lo + hi) // 2}
        for x in (-1, 0, 1, 2, 100, -100, 32767, -32768, 65535, 65536):
            if lo <= x <= hi:
                c.add(x)
        corner_sets.append(sorted(c))
    n = 0
    for args in itertools.product(*corner_sets):
        n += 1
        v = _violation(ir, list(args))
        if v:
            return "boundary", n, v
        if n >= 60_000:
            break
    rng = random.Random(seed)
    for _ in range(RANDOM_CASES):
        args = [rng.randint(lo, hi) for lo, hi in dom]
        n += 1
        v = _violation(ir, args)
        if v:
            return "random", n, v
    return "boundary+random", n, None


def _z3_check(ir: dict, timeout_ms: int = 10_000) -> tuple[str, dict | None]:
    try:
        import z3  # type: ignore
    except Exception:
        return "unavailable", None
    BV = lambda v: z3.BitVecVal(v, 32)  # noqa: E731
    MINV, MAXV = BV(I32_MIN), BV(I32_MAX)
    params = {p: z3.BitVec(p, 32) for p in ir["params"]}
    overflows: list = []

    def ev(e, env, pc):
        k = e[0]
        if k == "c":
            return BV(e[1])
        if k == "v":
            return env[e[1]]
        if k == "b":
            op, a, b = e[1], ev(e[2], env, pc), ev(e[3], env, pc)
            if op == "+":
                overflows.append(z3.And(pc, z3.Not(z3.And(z3.BVAddNoOverflow(a, b, True), z3.BVAddNoUnderflow(a, b)))))
                return a + b
            if op == "-":
                overflows.append(z3.And(pc, z3.Not(z3.And(z3.BVSubNoOverflow(a, b), z3.BVSubNoUnderflow(a, b, True)))))
                return a - b
            if op == "*":
                overflows.append(z3.And(pc, z3.Not(z3.And(z3.BVMulNoOverflow(a, b, True), z3.BVMulNoUnderflow(a, b)))))
                return a * b
            if op == "/":
                return z3.If(b == 0, BV(0), z3.If(z3.And(a == MINV, b == -1), MINV, a / b))
            if op == "%":
                return z3.If(z3.Or(b == 0, z3.And(a == MINV, b == -1)), BV(0), z3.SRem(a, b))
            if op == "<<":
                sh = b & 31
                res = a << sh
                overflows.append(z3.And(pc, z3.Or(b < 0, b > 31, (res >> sh) != a)))
                return res
            if op == ">>":
                overflows.append(z3.And(pc, z3.Or(b < 0, b > 31)))
                return a >> (b & 31)
            if op == "&":
                return a & b
            if op == "|":
                return a | b
            if op == "^":
                return a ^ b
            c = {"<": a < b, "<=": a <= b, ">": a > b, ">=": a >= b, "==": a == b, "!=": a != b}[op]
            return z3.If(c, BV(1), BV(0))
        f, args = e[1], [ev(x, env, pc) for x in e[2]]
        if f == "clamp":
            x, lo, hi = args
            return z3.If(x < lo, lo, z3.If(x > hi, hi, x))
        if f == "ct_select":
            return z3.If(args[0] != 0, args[1], args[2])
        if f == "abs":
            x = args[0]
            return z3.If(x == MINV, MAXV, z3.If(x < 0, -x, x))
        if f == "qmul16":
            p = z3.SignExt(32, args[0]) * z3.SignExt(32, args[1])
            q64 = p >> 16
            overflows.append(z3.And(pc, z3.Or(q64 < z3.BitVecVal(I32_MIN, 64), q64 > z3.BitVecVal(I32_MAX, 64))))
            return z3.Extract(31, 0, q64)
        if f == "sqmul16":
            q64 = (z3.SignExt(32, args[0]) * z3.SignExt(32, args[1])) >> 16
            hi64, lo64 = z3.BitVecVal(I32_MAX, 64), z3.BitVecVal(I32_MIN, 64)
            return z3.If(q64 > hi64, MAXV, z3.If(q64 < lo64, MINV, z3.Extract(31, 0, q64)))
        if f == "qmul16_rne":
            p64 = z3.SignExt(32, args[0]) * z3.SignExt(32, args[1])
            q0 = p64 >> 16
            r64 = p64 & z3.BitVecVal(0xFFFF, 64)
            half64 = z3.BitVecVal(32768, 64)
            inc64 = z3.If(z3.Or(z3.UGT(r64, half64), z3.And(r64 == half64, (q0 & z3.BitVecVal(1, 64)) != 0)), z3.BitVecVal(1, 64), z3.BitVecVal(0, 64))
            q64 = q0 + inc64
            hi64, lo64 = z3.BitVecVal(I32_MAX, 64), z3.BitVecVal(I32_MIN, 64)
            return z3.If(q64 > hi64, MAXV, z3.If(q64 < lo64, MINV, z3.Extract(31, 0, q64)))
        if f == "sdiv32":
            za, zb = args[0], args[1]
            return z3.If(
                zb == 0,
                z3.If(za > 0, MAXV, z3.If(za < 0, MINV, BV(0))),
                z3.If(z3.And(za == MINV, zb == -1), MAXV, za / zb),
            )
        if f == "qdiv16":
            za, zb = args[0], args[1]
            n64 = z3.SignExt(32, za) << 16
            d64 = z3.If(zb == 0, z3.BitVecVal(1, 64), z3.SignExt(32, zb))
            q64 = n64 / d64
            hi64, lo64 = z3.BitVecVal(I32_MAX, 64), z3.BitVecVal(I32_MIN, 64)
            sat_q = z3.If(q64 > hi64, MAXV, z3.If(q64 < lo64, MINV, z3.Extract(31, 0, q64)))
            return z3.If(zb == 0, z3.If(za > 0, MAXV, z3.If(za < 0, MINV, BV(0))), sat_q)
        if f in ("sadd32", "ssub32"):
            s = (z3.SignExt(1, args[0]) + z3.SignExt(1, args[1])) if f == "sadd32" else (z3.SignExt(1, args[0]) - z3.SignExt(1, args[1]))
            return z3.If(s > z3.SignExt(1, MAXV), MAXV, z3.If(s < z3.SignExt(1, MINV), MINV, z3.Extract(31, 0, s)))
        if f == "smul32":
            p64 = z3.SignExt(32, args[0]) * z3.SignExt(32, args[1])
            hi64, lo64 = z3.BitVecVal(I32_MAX, 64), z3.BitVecVal(I32_MIN, 64)
            return z3.If(p64 > hi64, MAXV, z3.If(p64 < lo64, MINV, z3.Extract(31, 0, p64)))
        if f == "mul_cmp":
            l64 = z3.SignExt(32, args[0]) * z3.SignExt(32, args[1])
            r64 = z3.SignExt(32, args[2]) * z3.SignExt(32, args[3])
            return z3.If(l64 > r64, BV(1), z3.If(l64 < r64, BV(-1), BV(0)))
        if f == "sdot4_i8":
            za, zb, zacc = args
            d = BV(0)
            for k in range(4):
                la = z3.SignExt(24, z3.Extract(k * 8 + 7, k * 8, za))
                lb = z3.SignExt(24, z3.Extract(k * 8 + 7, k * 8, zb))
                d = d + (la * lb)
            s33 = z3.SignExt(1, zacc) + z3.SignExt(1, d)
            return z3.If(s33 > z3.SignExt(1, MAXV), MAXV, z3.If(s33 < z3.SignExt(1, MINV), MINV, z3.Extract(31, 0, s33)))
        if f == "qsqrt16":
            zx = args[0]
            rem = BV(0)
            root = BV(0)
            for k in range(23, -1, -1):
                b2 = (z3.LShR(zx, (k - 8) * 2) & BV(3)) if k >= 8 else BV(0)
                rem_sh = (rem << 2) | b2
                cand = (root << 2) | BV(1)
                ge = z3.UGE(rem_sh, cand)
                rem = z3.If(ge, rem_sh - cand, rem_sh)
                root = z3.If(ge, (root << 1) | BV(1), root << 1)
            return z3.If(zx <= 0, BV(0), root)
        raise ValueError(f)

    def ex(stmts, env, pc):
        for s in stmts:
            if s[0] == "assign":
                env[s[1]] = ev(s[2], env, pc)
            elif s[0] == "if":
                c = ev(s[1], env, pc) != 0
                e1, e2 = dict(env), dict(env)
                ex(s[2], e1, z3.And(pc, c))
                ex(s[3], e2, z3.And(pc, z3.Not(c)))
                for k in set(e1) | set(e2):
                    env[k] = z3.If(c, e1.get(k, BV(0)), e2.get(k, BV(0)))
            else:
                for i in range(s[2], s[3]):
                    env[s[1]] = BV(i)
                    ex(s[4], env, pc)

    env = dict(params)
    for v in ir["locals"]:
        env.setdefault(v, BV(0))
    ex(ir["body"], env, z3.BoolVal(True))
    ret = env[RET]
    pre = [z3.And(params[p] >= lo, params[p] <= hi) for p, (lo, hi) in ir["requires"].items()]
    goals = []
    if not ir["allow_wrap"] and overflows:
        goals.append(("overflow", z3.Or(*overflows)))
    if ir["ensures"]:
        lo, hi = ir["ensures"]
        goals.append(("ensures", z3.Or(ret < lo, ret > hi)))
    for kind, g in goals:
        s = z3.Solver()
        s.set("timeout", timeout_ms)
        s.add(*pre)
        s.add(g)
        r = s.check()
        if r == z3.sat:
            m = s.model()
            args = [m.eval(params[p], model_completion=True).as_signed_long() for p in ir["params"]]
            v = _violation(ir, args)
            if v is None:  # cross-check: the interpreter must reproduce the solver's counterexample
                return "internal_mismatch", {"kind": kind, "args": dict(zip(ir["params"], args))}
            return "sat", v
        if r != z3.unsat:
            return "unknown", None
    return "unsat", None


def check_source(source: str, use_z3: bool = True) -> dict:
    """Main entry: lenient front end + checker. Returns a JSON-serialisable report."""
    try:
        ir, warns = lower(source)
    except FrontEndError as fe:
        return {"status": "FAIL", "stage": "front_end", "errors": [d.as_dict() for d in fe.diags]}
    hills = emit_hills(ir)
    report: dict[str, Any] = {
        "kernel": ir["name"],
        "params": ir["params"],
        "requires": {k: list(v) for k, v in ir["requires"].items()},
        "ensures": list(ir["ensures"]) if ir["ensures"] else None,
        "warnings": [w.as_dict() for w in warns],
        "hills_source": hills,
        "portable_sha256": hashlib.sha256(hills.encode("utf-8")).hexdigest(),
    }
    for g_args, g_exp in ir.get("golden", []):
        v_ov = _violation(ir, g_args)
        if v_ov is not None:
            report.update(status="FAIL", stage="golden_contract", counterexample=v_ov, fix=_fix_hint(v_ov, ir))
            return report
        got = interpret(ir, g_args)
        if got != g_exp:
            named = dict(zip(ir["params"], g_args))
            ce = {"kind": "golden_mismatch", "args": named, "got": got, "expected": g_exp}
            report.update(
                status="FAIL",
                stage="golden_contract",
                counterexample=ce,
                fix=(f"@golden specification mismatch on {named}: function returned {got}, expected {g_exp}. "
                     "Check within-range rounding/sign rules (e.g. `// 256` truncates toward 0 while `>> 8` floors toward -infinity)."),
            )
            return report
    z3_state = "skipped"
    if use_z3:
        z3_state, v = _z3_check(ir)
        if z3_state == "sat":
            report.update(status="FAIL", stage="z3_counterexample", counterexample=v, fix=_fix_hint(v, ir))
            return report
        if z3_state == "internal_mismatch":
            report.update(status="FAIL", stage="internal_mismatch", counterexample=v,
                          fix="Solver and interpreter disagree; please report this as a HILLS bug.")
            return report
        if z3_state == "unsat":
            report.update(status="PROVEN", method="z3 bit-vector proof (all 2^32 values per parameter within @requires)")
            return report
    mode, n, v = _search(ir)
    if v:
        report.update(status="FAIL", stage=f"{mode}_counterexample", cases_checked=n, counterexample=v, fix=_fix_hint(v, ir))
        return report
    if mode == "exhaustive":
        report.update(status="PROVEN", method=f"exhaustive: every one of {n} possible inputs checked")
    else:
        report.update(status="TESTED", method=f"{mode}: {n} inputs checked, no proof (install z3-solver for a proof)",
                      z3=z3_state)
    return report


class PortableKernel:
    """Callable kernel that enforces @requires at call time."""

    def __init__(self, source: str):
        self.ir, self.warnings = lower(source)
        self.hills_source = emit_hills(self.ir)

    def __call__(self, *args: int) -> int:
        if len(args) != len(self.ir["params"]):
            raise ValueError(f"{self.ir['name']} expects {len(self.ir['params'])} args")
        for p, a in zip(self.ir["params"], args):
            if isinstance(a, bool) or not isinstance(a, int):
                raise TypeError(f"'{p}' must be int")
            lo, hi = self.ir["requires"].get(p, (I32_MIN, I32_MAX))
            if a < lo or a > hi:
                raise ValueError(f"'{p}'={a} violates @requires({lo}, {hi})")
        return interpret(self.ir, list(args))


# ============================================================================ .hlp verifier (stdlib only)
def _hlp_run(m: dict, prompt: list[int], new_tokens: int, samp: dict) -> dict:
    o = _ops
    dim = m["dim"]
    kc = [[] for _ in m["blocks"]]
    vc = [[] for _ in m["blocks"]]
    toks = list(prompt)
    digests = []
    for pos in range(len(prompt) + new_tokens - 1):
        x = list(m["embed"][toks[pos]])
        cp, sp = m["rope_cos_q15"][pos], m["rope_sin_q15"][pos]
        for li, b in enumerate(m["blocks"]):
            a = o.rms_norm_int8(x, b["g1"])
            q = [o.requant_int8(v, m["requant_shift"]) for v in o.mat_vec_int(b["wq"], a)]
            k = [o.requant_int8(v, m["requant_shift"]) for v in o.mat_vec_int(b["wk"], a)]
            vv = [o.requant_int8(v, m["requant_shift"]) for v in o.mat_vec_int(b["wv"], a)]
            q, k = o.rope_int8(q, cp, sp), o.rope_int8(k, cp, sp)
            kc[li].append(k)
            vc[li].append(vv)
            att = o.causal_attention_int8(q, kc[li], vc[li], pos, m["attn_score_shift"])
            y = [o.requant_int8(v, m["requant_shift"]) for v in o.mat_vec_int(b["wo"], att)]
            x = [max(-127, min(127, x[c] + y[c])) for c in range(dim)]
            f = o.rms_norm_int8(x, b["g2"])
            h = [o.requant_int8(v, m["requant_shift"]) for v in o.mat_vec_int(b["w1"], f)]
            h = o.silu_int8(h) if m.get("activation", "silu_int8") == "silu_int8" else o.gelu_int8(h)
            y2 = [o.requant_int8(v, m["ffn_out_shift"]) for v in o.mat_vec_int(b["w2"], h)]
            x = [max(-127, min(127, x[c] + y2[c])) for c in range(dim)]
        logits = o.mat_vec_int(m["wout"], x)
        dg = 0
        for c in range(dim):
            dg = (dg * 31 + x[c] + 128) % 1000000007
        digests.append(dg)
        if pos >= len(prompt) - 1:
            if samp.get("mode") == "topk_topp":
                seed = (int(samp.get("seed", 12345)) + pos * 40503) & 0xFFFF
                toks.append(o.sample_exact_topk_topp(logits, int(samp.get("temp_shift", 0)), int(samp.get("top_k", 8)),
                                                     int(samp.get("top_p_q15", 29491)), seed))
            else:
                toks.append(o.argmax_lowest_index(logits))
    return {"tokens": toks, "step_digests": digests}


def verify_hlp(pkg: dict) -> dict:
    pkg = dict(pkg)
    claimed = pkg.pop("package_sha256", None)
    actual = hashlib.sha256(json.dumps(pkg, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()
    if claimed != actual:
        return {"valid": False, "reason": "package_sha256 mismatch (file was modified)"}
    sem = hashlib.sha256(json.dumps(pkg["model_ir"], sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()
    if sem != pkg.get("semantic_sha256"):
        return {"valid": False, "reason": "semantic_sha256 mismatch"}
    smt = {}
    try:
        import z3  # type: ignore
        for c in pkg.get("smtlib2_certificates", []):
            s = z3.Solver()
            s.set("timeout", 10000)
            s.add(z3.parse_smt2_string(c["smt2"]))
            r = s.check()
            smt[c["id"]] = "UNSAT" if r == z3.unsat else str(r).upper()
            if r != z3.unsat:
                return {"valid": False, "reason": f"SMT-LIB2 certificate {c['id']} not proven: {smt[c['id']]}"}
    except ImportError:
        smt = {c["id"]: "SKIPPED (z3 not installed)" for c in pkg.get("smtlib2_certificates", [])}
    gc = pkg["golden_contracts"]
    g = _hlp_run(pkg["model_ir"], gc["prompt_tokens"], gc["new_tokens"], {"mode": "greedy"})
    if g != gc["greedy"]:
        return {"valid": False, "reason": "greedy golden contract mismatch"}
    sc = gc["sampled_topk_topp"]
    s2 = _hlp_run(pkg["model_ir"], gc["prompt_tokens"], gc["new_tokens"], sc["config"])
    if s2["tokens"] != sc["tokens"] or s2["step_digests"] != sc["step_digests"]:
        return {"valid": False, "reason": "sampled golden contract mismatch"}
    return {"valid": True, "package_sha256": claimed, "semantic_sha256": sem, "smtlib2": smt,
            "golden_contracts": "greedy + top-k/top-p re-executed, 0 differences"}


# ============================================================================ CLI
_SELFTEST_OK = '''@ensures(0, 1000000)
@requires(hits=(0, 9999), misses=(0, 9999), combo=(0, 999), time_left=(0, 600))
def game_score(hits: int, misses: int, combo: int, time_left: int) -> int:
    s = hits * 100 - misses * 50 + combo * 10 + time_left
    return min(max(s, 0), 1000000)
'''


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv or argv[0] in ("-h", "--help"):
        print("usage: hills_portable.py check FILE.py [--no-z3] | to-hills FILE.py | run FILE.py --args '[1,2]' | "
              "verify-hlp FILE.json | selftest | version")
        return 0
    cmd = argv[0]
    if cmd == "version":
        print(json.dumps({"hills_portable": PORTABLE_VERSION}))
        return 0
    if cmd == "selftest":
        r = check_source(_SELFTEST_OK, use_z3="--no-z3" not in argv)
        print(json.dumps({"selftest": r["status"], "method": r.get("method")}))
        return 0 if r["status"] in ("PROVEN", "TESTED") else 1
    if len(argv) < 2:
        print(json.dumps({"error": "missing file"}))
        return 2
    with open(argv[1], encoding="utf-8") as fh:
        text = fh.read()
    if cmd == "check":
        r = check_source(text, use_z3="--no-z3" not in argv)
        print(json.dumps(r, indent=2, ensure_ascii=False))
        return 0 if r["status"] in ("PROVEN", "TESTED") else 1
    if cmd == "to-hills":
        try:
            print(emit_hills(lower(text)[0]), end="")
            return 0
        except FrontEndError as fe:
            print(json.dumps({"errors": [d.as_dict() for d in fe.diags]}, indent=2))
            return 1
    if cmd == "run":
        args = json.loads(argv[argv.index("--args") + 1]) if "--args" in argv else []
        k = PortableKernel(text)
        print(json.dumps({"kernel": k.ir["name"], "result": k(*args)}))
        return 0
    if cmd == "verify-hlp":
        r = verify_hlp(json.loads(text))
        print(json.dumps(r, indent=2))
        return 0 if r["valid"] else 1
    print(json.dumps({"error": f"unknown command {cmd}"}))
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
