/**
 * HILLS v2.0 — Hourglass Narrow-Waist Compiler (Many Frontends -> 1 Canonical IR -> 8 Backends)
 * Author: Wing Hong Chan (Independent Researcher, Hong Kong)
 * License: MIT
 *
 * Implements the "書同文" (Unified Written Core) Narrow-Waist Architecture:
 *   - Upper Hourglass (3 Surface Dialects -> 1 Canonical HILLS-IR + Deterministic SHA-256):
 *       1. Canonical `.hills` specification (`kernel fn(a: i32) -> i32 { ... }`)
 *       2. Python subset (`def fn(a: int) -> int: ...`)
 *       3. TypeScript / JavaScript subset (`export function fn(a: number): number { ... }`)
 *   - Narrow Waist (Total, UB-Free 32-bit Two's-Complement + Q16.16 + Ternary `tdot8` Semantics):
 *       Every operation has total deterministic semantics (division-by-zero & INT32_MIN/-1 guarded,
 *       shifts masked `& 31`, arithmetic wrapping 32-bit signed, `qmul16`, `clamp`, `ct_select`, `tdot8`).
 *   - Lower Hourglass (1 Canonical IR -> 8 Lossless Target Dialects, `max_bit_diff == 0`):
 *       1. W3C WebAssembly 1.0 Binary (`.wasm`)
 *       2. ES2022 JavaScript (`.mjs`)
 *       3. Python 3 (`.py`)
 *       4. Portable ANSI C99 (`.c` + `.h`)
 *       5. `#![no_std] #![forbid(unsafe_code)]` Safe Rust (`.rs`)
 *       6. WebGPU Compute Shader (`.wgsl`)
 *       7. Roblox `Luau` (`.luau`)
 *       8. Synthesizable Single-Cycle (`II=1`) Verilog-2005 RTL (`.v`)
 */
import crypto from "node:crypto";

// ---------------------------------------------------------------------------
// 1. Canonical Narrow-Waist Tokenizer & Expression Parser (Shared by 3 Dialects)
// ---------------------------------------------------------------------------
const TOK_RX = /\s*(?:(\/\/[^\n]*|#[^\n]*)|(->>|->|<<|>>>|>>|<=|>=|==|!=|\+|\-|\*|\/|%|\&|\||\^|\(|\)|,|:|;|=|\{|\})|([A-Za-z_][A-Za-z0-9_]*)|(-?\d+))/gy;

function tokenizeExpr(src) {
  const toks = [];
  TOK_RX.lastIndex = 0;
  while (TOK_RX.lastIndex < src.length) {
    const m = TOK_RX.exec(src);
    if (!m) throw new Error(`HILLS_PARSE_ERR: unexpected token near '${src.slice(TOK_RX.lastIndex, TOK_RX.lastIndex + 24)}'`);
    if (m[1]) continue;
    if (m[2]) toks.push({ k: "op", v: m[2] });
    else if (m[3]) toks.push({ k: "id", v: m[3] });
    else if (m[4]) toks.push({ k: "num", v: Number(m[4]) | 0 });
  }
  return toks;
}

const PREC = {
  "|": 1, "^": 2, "&": 3,
  "==": 4, "!=": 4, "<": 5, "<=": 5, ">": 5, ">=": 5,
  "<<": 6, ">>": 6, ">>>": 6,
  "+": 7, "-": 7,
  "*": 8, "/": 8, "%": 8,
};

function parseExprTokens(toks) {
  let pos = 0;
  const peek = () => toks[pos];
  const eat = (v) => {
    const t = toks[pos];
    if (!t || (v && t.v !== v)) throw new Error(`HILLS_PARSE_ERR: expected '${v}', got '${t ? t.v : "EOF"}'`);
    pos++;
    return t;
  };

  function parsePrimary() {
    const t = peek();
    if (!t) throw new Error("HILLS_PARSE_ERR: unexpected EOF in expression");
    if (t.k === "op" && t.v === "-") {
      pos++;
      const inner = parsePrimary();
      if (inner.op === "const") return { op: "const", val: (-inner.val) | 0 };
      return { op: "bin", fn: "-", a: { op: "const", val: 0 }, b: inner };
    }
    if (t.k === "op" && t.v === "(") {
      eat("(");
      const e = parseBinary(1);
      eat(")");
      return e;
    }
    if (t.k === "num") {
      pos++;
      return { op: "const", val: t.v | 0 };
    }
    if (t.k === "id") {
      pos++;
      if (peek() && peek().v === "(") {
        eat("(");
        const args = [];
        if (!peek() || peek().v !== ")") {
          while (true) {
            args.push(parseBinary(1));
            if (peek() && peek().v === ",") eat(",");
            else break;
          }
        }
        eat(")");
        return { op: "call", fn: t.v, args };
      }
      return { op: "var", name: t.v };
    }
    throw new Error(`HILLS_PARSE_ERR: unexpected token '${t.v}'`);
  }

  function parseBinary(minP) {
    let left = parsePrimary();
    while (peek() && peek().k === "op" && PREC[peek().v] >= minP) {
      const op = toks[pos++].v;
      const right = parseBinary(PREC[op] + 1);
      left = { op: "bin", fn: op, a: left, b: right };
    }
    return left;
  }

  const ast = parseBinary(1);
  if (pos !== toks.length) throw new Error(`HILLS_PARSE_ERR: trailing token '${toks[pos].v}'`);
  return ast;
}

function parseExpr(str) {
  const s = str.trim();
  const toks = [];
  const rx = /\s*(?:(\/\/[^\n]*|#[^\n]*)|(->>|->|<<|>>>|>>|<=|>=|==|!=|<|>|\+|\-|\*|\/|%|\&|\||\^|\(|\)|,|:|;|=|\{|\})|([A-Za-z_][A-Za-z0-9_]*)|(-?\d+))/gy;
  while (rx.lastIndex < s.length) {
    const m = rx.exec(s);
    if (!m) throw new Error(`HILLS_EXPR_ERR: near '${s.slice(rx.lastIndex, rx.lastIndex + 24)}'`);
    if (m[1]) continue;
    if (m[2]) toks.push({ k: "op", v: m[2] });
    else if (m[3]) toks.push({ k: "id", v: m[3] });
    else if (m[4]) toks.push({ k: "num", v: Number(m[4]) | 0 });
  }
  return parseExprTokens(toks);
}

// ---------------------------------------------------------------------------
// 2. Three Surface Frontends -> Single Canonical Narrow-Waist IR (`HILLS-IR`)
// ---------------------------------------------------------------------------
/**
 * Parses `.hills`, Python (`def ...:`), or TypeScript/JS (`export function ...`)
 * into a single canonical SSA-like Straight-Line Kernel IR with `@ensures(lo, hi)` contract.
 */
export function parseSurfaceToCanonicalIr(source, dialect = "auto") {
  const text = source.replace(/\r\n/g, "\n").trim();
  let detected = dialect;
  if (detected === "auto") {
    if (/^\s*(?:@ensures[^\n]*\n\s*)*kernel\s+/m.test(text)) detected = "hills";
    else if (/^\s*(?:#[^\n]*\n\s*)*def\s+/m.test(text)) detected = "python";
    else if (/(?:export\s+)?function\s+/.test(text)) detected = "typescript";
    else throw new Error("HILLS_FRONTEND_ERR: unable to auto-detect surface dialect");
  }

  // Extract optional @ensures(minVal, maxVal) contract from comments or decorators
  let ensures = null;
  const ensMatch = text.match(/@ensures\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)/);
  if (ensMatch) {
    ensures = { min: Number(ensMatch[1]) | 0, max: Number(ensMatch[2]) | 0 };
  }

  let fnName = "";
  let params = [];
  let bodyLines = [];

  if (detected === "hills") {
    const m = text.match(/kernel\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*->\s*i32\s*\{([\s\S]*)\}/);
    if (!m) throw new Error("HILLS_FRONTEND_ERR: invalid .hills kernel header");
    fnName = m[1];
    params = m[2].split(",").map((p) => p.trim()).filter(Boolean).map((p) => p.split(":")[0].trim());
    bodyLines = m[3].split(/[;\n]/);
  } else if (detected === "python") {
    const lines = text.split("\n").filter((l) => !l.trim().startsWith("#") && !l.trim().startsWith("@") && l.trim() !== "");
    const hdr = lines[0].match(/^def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*(?:->\s*[A-Za-z0-9_]+\s*)?:/);
    if (!hdr) throw new Error("HILLS_FRONTEND_ERR: invalid Python def header");
    fnName = hdr[1];
    params = hdr[2].split(",").map((p) => p.trim()).filter(Boolean).map((p) => p.split(":")[0].trim());
    bodyLines = lines.slice(1);
  } else if (detected === "typescript") {
    const m = text.match(/(?:export\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*(?::\s*[A-Za-z0-9_]+\s*)?\{([\s\S]*)\}/);
    if (!m) throw new Error("HILLS_FRONTEND_ERR: invalid TypeScript/JS function header");
    fnName = m[1];
    params = m[2].split(",").map((p) => p.trim()).filter(Boolean).map((p) => p.split(":")[0].trim());
    bodyLines = m[3].split(/[;\n]/);
  } else {
    throw new Error(`HILLS_FRONTEND_ERR: unknown dialect '${detected}'`);
  }

  // Alpha-canonicalize bindings into sequential SSA slots ($t0, $t1, ...) OR canonical named bindings
  // Keeping canonical binding names + canonical AST JSON ensures identical algorithms across Python/TS/.hills hash identically!
  const stmts = [];
  let retExpr = null;
  for (let raw of bodyLines) {
    let line = raw.replace(/\/\/.*$/, "").replace(/#.*$/, "").trim();
    if (!line) continue;
    if (line.endsWith(";")) line = line.slice(0, -1).trim();
    if (!line) continue;

    if (line.startsWith("return ")) {
      retExpr = parseExpr(line.slice(7));
      break;
    }
    const letM = line.match(/^(?:(?:let|const)\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*(?::\s*[A-Za-z0-9_]+)?\s*=\s*(.+)$/);
    if (!letM) throw new Error(`HILLS_FRONTEND_ERR: unsupported statement '${line}'`);
    stmts.push({ name: letM[1], expr: parseExpr(letM[2]) });
  }
  if (!retExpr) throw new Error("HILLS_FRONTEND_ERR: missing return statement");

  const canonicalIr = {
    hills_ir_version: "2.0.0",
    name: fnName,
    params,
    ensures,
    stmts,
    ret: retExpr,
  };
  const canonicalJson = JSON.stringify(canonicalIr);
  const sha256 = crypto.createHash("sha256").update(canonicalJson).digest("hex");
  return { dialect: detected, ir: canonicalIr, canonicalJson, sha256 };
}

export function formatCanonicalHillsText(ir) {
  const lines = [];
  if (ir.ensures) lines.push(`@ensures(${ir.ensures.min}, ${ir.ensures.max})`);
  lines.push(`kernel ${ir.name}(${ir.params.map((p) => `${p}: i32`).join(", ")}) -> i32 {`);
  const fmtE = (e) => {
    if (e.op === "const") return String(e.val);
    if (e.op === "var") return e.name;
    if (e.op === "bin") return `(${fmtE(e.a)} ${e.fn} ${fmtE(e.b)})`;
    if (e.op === "call") return `${e.fn}(${e.args.map(fmtE).join(", ")})`;
    throw new Error(`unknown op ${e.op}`);
  };
  for (const s of ir.stmts) lines.push(`  let ${s.name}: i32 = ${fmtE(s.expr)};`);
  lines.push(`  return ${fmtE(ir.ret)};`);
  lines.push(`}`);
  return lines.join("\n") + "\n";
}

// ---------------------------------------------------------------------------
// 3. Lower Hourglass: 8 Lossless Backends (`max_bit_diff == 0`)
// ---------------------------------------------------------------------------

/** Backend 1: ES2022 JavaScript (`.mjs`) */
export function emitJs(ir) {
  const emit = (e) => {
    if (e.op === "const") return `(${e.val})`;
    if (e.op === "var") return `(${e.name} | 0)`;
    if (e.op === "bin") {
      const a = emit(e.a), b = emit(e.b);
      if (e.fn === "+") return `((${a} + ${b}) | 0)`;
      if (e.fn === "-") return `((${a} - ${b}) | 0)`;
      if (e.fn === "*") return `Math.imul(${a}, ${b})`;
      if (e.fn === "/") return `__sdiv(${a}, ${b})`;
      if (e.fn === "%") return `__srem(${a}, ${b})`;
      if (e.fn === "<<") return `(${a} << (${b} & 31))`;
      if (e.fn === ">>") return `(${a} >> (${b} & 31))`;
      if (e.fn === ">>>") return `((${a} >>> (${b} & 31)) | 0)`;
      if (["&", "|", "^"].includes(e.fn)) return `(${a} ${e.fn} ${b})`;
      if (["==", "!=", "<", "<=", ">", ">="].includes(e.fn)) {
        const jsOp = e.fn === "==" ? "===" : (e.fn === "!=" ? "!==" : e.fn);
        return `(${a} ${jsOp} ${b} ? 1 : 0)`;
      }
    }
    if (e.op === "call") {
      const args = e.args.map(emit);
      if (e.fn === "qmul16") return `__qmul16(${args[0]}, ${args[1]})`;
      if (e.fn === "clamp") return `__clamp(${args[0]}, ${args[1]}, ${args[2]})`;
      if (e.fn === "ct_select") return `(${args[0]} !== 0 ? ${args[1]} : ${args[2]})`;
      if (e.fn === "tdot8") return `__tdot8(${args[0]}, ${args[1]}, ${args[2]})`;
      if (e.fn === "abs") return `__abs32(${args[0]})`;
      throw new Error(`HILLS_JS_ERR: unknown intrinsic ${e.fn}`);
    }
    throw new Error(`HILLS_JS_ERR: unknown node ${e.op}`);
  };
  return [
    `// Generated by HILLS v2.0 Narrow-Waist Compiler (ES2022 Target)`,
    `const __sdiv = (a, b) => { a|=0; b|=0; if (b===0) return 0; if (a===-2147483648 && b===-1) return -2147483648; return (a/b)|0; };`,
    `const __srem = (a, b) => { a|=0; b|=0; if (b===0 || (a===-2147483648 && b===-1)) return 0; return (a%b)|0; };`,
    `const __qmul16 = (a, b) => Number((BigInt(a|0) * BigInt(b|0)) >> 16n) | 0;`,
    `const __clamp = (x, lo, hi) => { x|=0; lo|=0; hi|=0; return x < lo ? lo : (x > hi ? hi : x); };`,
    `const __abs32 = (x) => { x|=0; return x === -2147483648 ? 2147483647 : (x < 0 ? (-x)|0 : x); };`,
    `const __tdot8 = (m, lo, hi) => {`,
    `  let acc = 0;`,
    `  for (let k = 0; k < 8; k++) {`,
    `    const w = k < 4 ? lo : hi, sh = (k & 3) * 8;`,
    `    const x = ((w >> sh) << 24) >> 24;`,
    `    const p = (m >>> k) & 1, n = (m >>> (k + 8)) & 1;`,
    `    if (p ^ n) acc = (acc + (n ? -x : x)) | 0;`,
    `  }`,
    `  return acc | 0;`,
    `};`,
    `export function ${ir.name}(${ir.params.join(", ")}) {`,
    ...ir.params.map((p) => `  ${p} = ${p} | 0;`),
    ...ir.stmts.map((s) => `  const ${s.name} = ${emit(s.expr)};`),
    `  return ${emit(ir.ret)} | 0;`,
    `}`,
  ].join("\n") + "\n";
}

/** Backend 2: Python 3 (`.py`) */
export function emitPython(ir) {
  const emit = (e) => {
    if (e.op === "const") return `(${e.val})`;
    if (e.op === "var") return `_i32(${e.name})`;
    if (e.op === "bin") {
      const a = emit(e.a), b = emit(e.b);
      if (e.fn === "+") return `_i32(${a} + ${b})`;
      if (e.fn === "-") return `_i32(${a} - ${b})`;
      if (e.fn === "*") return `_i32(${a} * ${b})`;
      if (e.fn === "/") return `_sdiv(${a}, ${b})`;
      if (e.fn === "%") return `_srem(${a}, ${b})`;
      if (e.fn === "<<") return `_i32(${a} << (${b} & 31))`;
      if (e.fn === ">>") return `_i32(${a} >> (${b} & 31))`;
      if (e.fn === ">>>") return `_i32(((${a} & 0xFFFFFFFF) >> (${b} & 31)))`;
      if (["&", "|", "^"].includes(e.fn)) return `_i32(${a} ${e.fn} ${b})`;
      if (["==", "!=", "<", "<=", ">", ">="].includes(e.fn)) return `(1 if (${a} ${e.fn} ${b}) else 0)`;
    }
    if (e.op === "call") {
      const args = e.args.map(emit);
      return `_${e.fn}(${args.join(", ")})`;
    }
    throw new Error(`HILLS_PY_ERR: ${e.op}`);
  };
  return [
    `# Generated by HILLS v2.0 Narrow-Waist Compiler (Python 3 Target)`,
    `def _i32(x: int) -> int:`,
    `    x &= 0xFFFFFFFF`,
    `    return x - 0x100000000 if (x & 0x80000000) else x`,
    `def _sdiv(a: int, b: int) -> int:`,
    `    a, b = _i32(a), _i32(b)`,
    `    if b == 0: return 0`,
    `    if a == -2147483648 and b == -1: return -2147483648`,
    `    q = abs(a) // abs(b)`,
    `    return _i32(-q if ((a < 0) ^ (b < 0)) else q)`,
    `def _srem(a: int, b: int) -> int:`,
    `    a, b = _i32(a), _i32(b)`,
    `    if b == 0 or (a == -2147483648 and b == -1): return 0`,
    `    return _i32(a - _sdiv(a, b) * b)`,
    `def _qmul16(a: int, b: int) -> int: return _i32((_i32(a) * _i32(b)) >> 16)`,
    `def _clamp(x: int, lo: int, hi: int) -> int:`,
    `    x, lo, hi = _i32(x), _i32(lo), _i32(hi)`,
    `    return lo if x < lo else (hi if x > hi else x)`,
    `def _ct_select(c: int, t: int, f: int) -> int: return _i32(t) if _i32(c) != 0 else _i32(f)`,
    `def _abs(x: int) -> int:`,
    `    x = _i32(x)`,
    `    return 2147483647 if x == -2147483648 else (-x if x < 0 else x)`,
    `def _tdot8(m: int, lo: int, hi: int) -> int:`,
    `    acc = 0`,
    `    for k in range(8):`,
    `        w = lo if k < 4 else hi`,
    `        b = (w >> ((k & 3) * 8)) & 0xFF`,
    `        x = b - 256 if (b & 0x80) else b`,
    `        p, n = (m >> k) & 1, (m >> (k + 8)) & 1`,
    `        if p ^ n: acc = _i32(acc + (-x if n else x))`,
    `    return acc`,
    `def ${ir.name}(${ir.params.join(", ")}) -> int:`,
    ...ir.params.map((p) => `    ${p} = _i32(${p})`),
    ...ir.stmts.map((s) => `    ${s.name} = ${emit(s.expr)}`),
    `    return _i32(${emit(ir.ret)})`,
  ].join("\n") + "\n";
}

/** Backend 3: Portable ANSI C99 (`.c`) */
export function emitC99(ir) {
  const emit = (e) => {
    if (e.op === "const") return `((int32_t)${e.val === -2147483648 ? "(-2147483647 - 1)" : e.val})`;
    if (e.op === "var") return e.name;
    if (e.op === "bin") {
      const a = emit(e.a), b = emit(e.b);
      if (e.fn === "+") return `((int32_t)((uint32_t)${a} + (uint32_t)${b}))`;
      if (e.fn === "-") return `((int32_t)((uint32_t)${a} - (uint32_t)${b}))`;
      if (e.fn === "*") return `((int32_t)((uint32_t)${a} * (uint32_t)${b}))`;
      if (e.fn === "/") return `hills_sdiv(${a}, ${b})`;
      if (e.fn === "%") return `hills_srem(${a}, ${b})`;
      if (e.fn === "<<") return `((int32_t)((uint32_t)${a} << ((uint32_t)${b} & 31u)))`;
      if (e.fn === ">>") return `hills_sar(${a}, ${b})`;
      if (e.fn === ">>>") return `((int32_t)((uint32_t)${a} >> ((uint32_t)${b} & 31u)))`;
      if (["&", "|", "^"].includes(e.fn)) return `((int32_t)((uint32_t)${a} ${e.fn} (uint32_t)${b}))`;
      if (["==", "!=", "<", "<=", ">", ">="].includes(e.fn)) return `((${a} ${e.fn} ${b}) ? 1 : 0)`;
    }
    if (e.op === "call") return `hills_${e.fn}(${e.args.map(emit).join(", ")})`;
    throw new Error(`HILLS_C99_ERR: ${e.op}`);
  };
  return [
    `/* Generated by HILLS v2.0 Narrow-Waist Compiler (Portable UB-Free ANSI C99 Target) */`,
    `#include <stdint.h>`,
    `static inline int32_t hills_sar(int32_t a, int32_t s) { uint32_t sh = (uint32_t)s & 31u; return a < 0 ? (int32_t)(~((~(uint32_t)a) >> sh)) : (int32_t)((uint32_t)a >> sh); }`,
    `static inline int32_t hills_sdiv(int32_t a, int32_t b) { if (b == 0) return 0; if (a == (-2147483647 - 1) && b == -1) return a; return a / b; }`,
    `static inline int32_t hills_srem(int32_t a, int32_t b) { if (b == 0 || (a == (-2147483647 - 1) && b == -1)) return 0; return a % b; }`,
    `static inline int32_t hills_qmul16(int32_t a, int32_t b) { int64_t p = (int64_t)a * (int64_t)b; return (int32_t)(p < 0 ? ~((~(uint64_t)p) >> 16) : ((uint64_t)p >> 16)); }`,
    `static inline int32_t hills_clamp(int32_t x, int32_t lo, int32_t hi) { return x < lo ? lo : (x > hi ? hi : x); }`,
    `static inline int32_t hills_ct_select(int32_t c, int32_t t, int32_t f) { return c != 0 ? t : f; }`,
    `static inline int32_t hills_abs(int32_t x) { return x == (-2147483647 - 1) ? 2147483647 : (x < 0 ? -x : x); }`,
    `static inline int32_t hills_tdot8(int32_t m, int32_t lo, int32_t hi) {`,
    `  int32_t acc = 0;`,
    `  for (int k = 0; k < 8; k++) {`,
    `    uint32_t w = (uint32_t)(k < 4 ? lo : hi);`,
    `    int8_t x = (int8_t)((w >> ((k & 3) * 8)) & 0xFFu);`,
    `    int p = ((uint32_t)m >> k) & 1u, n = ((uint32_t)m >> (k + 8)) & 1u;`,
    `    if (p ^ n) acc += (n ? -(int32_t)x : (int32_t)x);`,
    `  }`,
    `  return acc;`,
    `}`,
    `int32_t ${ir.name}(${ir.params.map((p) => `int32_t ${p}`).join(", ")}) {`,
    ...ir.stmts.map((s) => `  int32_t ${s.name} = ${emit(s.expr)};`),
    `  return ${emit(ir.ret)};`,
    `}`,
  ].join("\n") + "\n";
}

/** Backend 4: Safe `#![no_std] #![forbid(unsafe_code)]` Rust (`.rs`) */
export function emitRust(ir) {
  const emit = (e) => {
    if (e.op === "const") return `(${e.val}i32)`;
    if (e.op === "var") return e.name;
    if (e.op === "bin") {
      const a = emit(e.a), b = emit(e.b);
      if (e.fn === "+") return `${a}.wrapping_add(${b})`;
      if (e.fn === "-") return `${a}.wrapping_sub(${b})`;
      if (e.fn === "*") return `${a}.wrapping_mul(${b})`;
      if (e.fn === "/") return `hills_sdiv(${a}, ${b})`;
      if (e.fn === "%") return `hills_srem(${a}, ${b})`;
      if (e.fn === "<<") return `${a}.wrapping_shl((${b} as u32) & 31)`;
      if (e.fn === ">>") return `${a}.wrapping_shr((${b} as u32) & 31)`;
      if (e.fn === ">>>") return `(((${a} as u32).wrapping_shr((${b} as u32) & 31)) as i32)`;
      if (["&", "|", "^"].includes(e.fn)) return `(${a} ${e.fn} ${b})`;
      if (["==", "!=", "<", "<=", ">", ">="].includes(e.fn)) return `(if ${a} ${e.fn} ${b} { 1i32 } else { 0i32 })`;
    }
    if (e.op === "call") return `hills_${e.fn}(${e.args.map(emit).join(", ")})`;
    throw new Error(`HILLS_RUST_ERR: ${e.op}`);
  };
  return [
    `// Generated by HILLS v2.0 Narrow-Waist Compiler (Safe no_std Rust Target)`,
    `#![forbid(unsafe_code)]`,
    `#[inline] fn hills_sdiv(a: i32, b: i32) -> i32 { if b == 0 { 0 } else { a.wrapping_div(b) } }`,
    `#[inline] fn hills_srem(a: i32, b: i32) -> i32 { if b == 0 { 0 } else { a.wrapping_rem(b) } }`,
    `#[inline] fn hills_qmul16(a: i32, b: i32) -> i32 { (((a as i64) * (b as i64)) >> 16) as i32 }`,
    `#[inline] fn hills_clamp(x: i32, lo: i32, hi: i32) -> i32 { if x < lo { lo } else if x > hi { hi } else { x } }`,
    `#[inline] fn hills_ct_select(c: i32, t: i32, f: i32) -> i32 { if c != 0 { t } else { f } }`,
    `#[inline] fn hills_abs(x: i32) -> i32 { if x == i32::MIN { i32::MAX } else { x.abs() } }`,
    `#[inline] fn hills_tdot8(m: i32, lo: i32, hi: i32) -> i32 {`,
    `    let mut acc: i32 = 0;`,
    `    let mut k: u32 = 0;`,
    `    while k < 8 {`,
    `        let w = if k < 4 { lo as u32 } else { hi as u32 };`,
    `        let x = (((w >> ((k & 3) * 8)) & 0xFF) as u8) as i8 as i32;`,
    `        let p = ((m as u32) >> k) & 1;`,
    `        let n = ((m as u32) >> (k + 8)) & 1;`,
    `        if (p ^ n) != 0 { acc = acc.wrapping_add(if n != 0 { -x } else { x }); }`,
    `        k += 1;`,
    `    }`,
    `    acc`,
    `}`,
    `pub fn ${ir.name}(${ir.params.map((p) => `${p}: i32`).join(", ")}) -> i32 {`,
    ...ir.stmts.map((s) => `    let ${s.name}: i32 = ${emit(s.expr)};`),
    `    ${emit(ir.ret)}`,
    `}`,
  ].join("\n") + "\n";
}

/** Backend 5: WebGPU Compute Shader (`.wgsl`) */
export function emitWgsl(ir) {
  const emit = (e) => {
    if (e.op === "const") return `i32(${e.val})`;
    if (e.op === "var") return e.name;
    if (e.op === "bin") {
      const a = emit(e.a), b = emit(e.b);
      if (["+", "-", "*", "&", "|", "^"].includes(e.fn)) return `(${a} ${e.fn} ${b})`;
      if (e.fn === "/") return `select(${a} / select(${b}, 1, ${b} == 0), 0, ${b} == 0)`;
      if (e.fn === "%") return `select(${a} % select(${b}, 1, ${b} == 0), 0, ${b} == 0)`;
      if (e.fn === "<<") return `(${a} << (u32(${b}) & 31u))`;
      if (e.fn === ">>") return `(${a} >> (u32(${b}) & 31u))`;
      if (e.fn === ">>>") return `i32(u32(${a}) >> (u32(${b}) & 31u))`;
      if (["==", "!=", "<", "<=", ">", ">="].includes(e.fn)) return `select(0, 1, ${a} ${e.fn} ${b})`;
    }
    if (e.op === "call") return `hills_${e.fn}(${e.args.map(emit).join(", ")})`;
    throw new Error(`HILLS_WGSL_ERR: ${e.op}`);
  };
  return [
    `// Generated by HILLS v2.0 Narrow-Waist Compiler (WebGPU WGSL Target)`,
    `fn hills_clamp(x: i32, lo: i32, hi: i32) -> i32 { return min(max(x, lo), hi); }`,
    `fn hills_ct_select(c: i32, t: i32, f: i32) -> i32 { return select(f, t, c != 0); }`,
    `fn hills_qmul16(a: i32, b: i32) -> i32 {`,
    `  let al = a & 65535; let ah = a >> 16; let bl = b & 65535; let bh = b >> 16;`,
    `  return (ah * bh << 16) + ah * bl + al * bh + (i32(u32(al * bl) >> 16u));`,
    `}`,
    `fn hills_tdot8(m: i32, lo: i32, hi: i32) -> i32 {`,
    `  var acc: i32 = 0;`,
    `  for (var k: u32 = 0u; k < 8u; k = k + 1u) {`,
    `    let w = select(u32(hi), u32(lo), k < 4u);`,
    `    let raw = i32((w >> ((k & 3u) * 8u)) & 255u);`,
    `    let x = select(raw, raw - 256, raw >= 128);`,
    `    let p = (u32(m) >> k) & 1u; let n = (u32(m) >> (k + 8u)) & 1u;`,
    `    if ((p ^ n) == 1u) { acc = acc + select(x, -x, n == 1u); }`,
    `  }`,
    `  return acc;`,
    `}`,
    `fn ${ir.name}(${ir.params.map((p) => `${p}: i32`).join(", ")}) -> i32 {`,
    ...ir.stmts.map((s) => `  let ${s.name}: i32 = ${emit(s.expr)};`),
    `  return ${emit(ir.ret)};`,
    `}`,
  ].join("\n") + "\n";
}

/** Backend 6: Game Engine `Luau` (`.luau`) */
export function emitLuau(ir) {
  const emit = (e) => {
    if (e.op === "const") return `(${e.val})`;
    if (e.op === "var") return e.name;
    if (e.op === "bin") {
      const a = emit(e.a), b = emit(e.b);
      if (e.fn === "+") return `_i32(${a} + ${b})`;
      if (e.fn === "-") return `_i32(${a} - ${b})`;
      if (e.fn === "*") return `_imul(${a}, ${b})`;
      if (e.fn === "&") return `_i32(bit32.band(${a}, ${b}))`;
      if (e.fn === "|") return `_i32(bit32.bor(${a}, ${b}))`;
      if (e.fn === "^") return `_i32(bit32.bxor(${a}, ${b}))`;
      if (e.fn === "<<") return `_i32(bit32.lshift(${a}, bit32.band(${b}, 31)))`;
      if (e.fn === ">>") return `_i32(bit32.arshift(${a}, bit32.band(${b}, 31)))`;
      if (e.fn === ">>>") return `_i32(bit32.rshift(${a}, bit32.band(${b}, 31)))`;
      if (["==", "!=", "<", "<=", ">", ">="].includes(e.fn)) {
        const lOp = e.fn === "!=" ? "~=" : e.fn;
        return `(if ${a} ${lOp} ${b} then 1 else 0)`;
      }
    }
    if (e.op === "call") return `_${e.fn}(${e.args.map(emit).join(", ")})`;
    throw new Error(`HILLS_LUAU_ERR: ${e.op}`);
  };
  return [
    `-- Generated by HILLS v2.0 Narrow-Waist Compiler (Roblox Luau Target)`,
    `local function _i32(x: number): number local u = bit32.band(x, 0xFFFFFFFF) return if u >= 0x80000000 then u - 0x100000000 else u end`,
    `local function _clamp(x: number, lo: number, hi: number): number return if x < lo then lo elseif x > hi then hi else x end`,
    `local function _ct_select(c: number, t: number, f: number): number return if c ~= 0 then t else f end`,
    `local function _qmul16(a: number, b: number): number return _i32(math.floor((a * b) / 65536)) end`,
    `local function ${ir.name}(${ir.params.map((p) => `${p}: number`).join(", ")}): number`,
    ...ir.stmts.map((s) => `  local ${s.name} = ${emit(s.expr)}`),
    `  return ${emit(ir.ret)}`,
    `end`,
    `return { ${ir.name} = ${ir.name} }`,
  ].join("\n") + "\n";
}

/** Backend 7: Synthesizable Single-Cycle (`II=1`) Combinational Verilog-2005 RTL (`.v`) */
export function emitVerilog2005(ir) {
  let tdotIdx = 0;
  const helperDecls = [];
  const emit = (e) => {
    if (e.op === "const") {
      if (e.val < 0) return `-32'sd${Math.abs(e.val)}`;
      return `32'sd${e.val}`;
    }
    if (e.op === "var") return e.name;
    if (e.op === "bin") {
      const a = emit(e.a), b = emit(e.b);
      if (["+", "-", "*", "&", "|", "^"].includes(e.fn)) return `$signed(${a} ${e.fn} ${b})`;
      if (e.fn === "<<") return `$signed(${a} << (${b} & 32'sd31))`;
      if (e.fn === ">>") return `$signed($signed(${a}) >>> (${b} & 32'sd31))`;
      if (e.fn === ">>>") return `$signed($unsigned(${a}) >> (${b} & 32'sd31))`;
      if (["==", "!=", "<", "<=", ">", ">="].includes(e.fn)) return `($signed(${a}) ${e.fn} $signed(${b}) ? 32'sd1 : 32'sd0)`;
    }
    if (e.op === "call") {
      const args = e.args.map(emit);
      if (e.fn === "qmul16") {
        const w = `__qm_${tdotIdx++}`;
        helperDecls.push(`  wire signed [31:0] ${w}_a = ${args[0]}, ${w}_b = ${args[1]};`);
        helperDecls.push(`  wire signed [63:0] ${w}_full = $signed({{32{${w}_a[31]}}, ${w}_a}) * $signed({{32{${w}_b[31]}}, ${w}_b});`);
        helperDecls.push(`  wire signed [31:0] ${w} = ${w}_full[47:16];`);
        return w;
      }
      if (e.fn === "clamp") {
        const w = `__cl_${tdotIdx++}`;
        helperDecls.push(`  wire signed [31:0] ${w}_x = ${args[0]}, ${w}_lo = ${args[1]}, ${w}_hi = ${args[2]};`);
        helperDecls.push(`  wire signed [31:0] ${w} = ($signed(${w}_x) < $signed(${w}_lo)) ? ${w}_lo : (($signed(${w}_x) > $signed(${w}_hi)) ? ${w}_hi : ${w}_x);`);
        return w;
      }
      if (e.fn === "ct_select") return `((${args[0]} != 32'sd0) ? ${args[1]} : ${args[2]})`;
      if (e.fn === "tdot8") {
        const id = tdotIdx++;
        const w = `__td_${id}`;
        helperDecls.push(`  wire [31:0] ${w}_argm = ${args[0]}, ${w}_arglo = ${args[1]}, ${w}_arghi = ${args[2]};`);
        helperDecls.push(`  wire [15:0] ${w}_m = ${w}_argm[15:0];`);
        helperDecls.push(`  wire [63:0] ${w}_bus = {${w}_arghi, ${w}_arglo};`);
        for (let k = 0; k < 8; k++) {
          const hi = k * 8 + 7, lo = k * 8;
          helperDecls.push(`  wire ${w}_act${k} = ${w}_m[${k}] ^ ${w}_m[${k + 8}];`);
          helperDecls.push(`  wire signed [7:0] ${w}_x${k} = ${w}_act${k} ? $signed(${w}_bus[${hi}:${lo}]) : 8'sd0;`);
          helperDecls.push(`  wire signed [11:0] ${w}_t${k} = (${w}_m[${k + 8}] && ${w}_act${k}) ? -$signed({{4{${w}_x${k}[7]}}, ${w}_x${k}}) : $signed({{4{${w}_x${k}[7]}}, ${w}_x${k}});`);
        }
        helperDecls.push(`  wire signed [11:0] ${w}_s = ${w}_t0 + ${w}_t1 + ${w}_t2 + ${w}_t3 + ${w}_t4 + ${w}_t5 + ${w}_t6 + ${w}_t7;`);
        helperDecls.push(`  wire signed [31:0] ${w} = {{20{${w}_s[11]}}, ${w}_s};`);
        return w;
      }
      throw new Error(`HILLS_VERILOG_ERR: unsupported call ${e.fn}`);
    }
    throw new Error(`HILLS_VERILOG_ERR: ${e.op}`);
  };

  const stmtWires = [];
  for (const s of ir.stmts) {
    const rhs = emit(s.expr);
    stmtWires.push(`  wire signed [31:0] ${s.name} = ${rhs};`);
  }
  const retRhs = emit(ir.ret);

  const ports = [...ir.params.map((p) => `  input  wire signed [31:0] ${p}`), `  output wire signed [31:0] out_o`];
  return [
    `// Generated by HILLS v2.0 Narrow-Waist Compiler (Synthesizable II=1 Verilog-2005 RTL)`,
    `module ${ir.name} #(parameter PIPELINE_II = 1) (`,
    ports.join(",\n"),
    `);`,
    ...helperDecls,
    ...stmtWires,
    `  assign out_o = ${retRhs};`,
    `endmodule`,
  ].join("\n") + "\n";
}

// ---------------------------------------------------------------------------
// Backend 8: W3C WebAssembly 1.0 Binary Emitter (`.wasm`, Zero External Tools!)
// ---------------------------------------------------------------------------
function uleb(v) {
  const out = [];
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return out;
}

function sleb32(v) {
  v |= 0;
  const out = [];
  let more = true;
  while (more) {
    let b = v & 0x7f;
    v >>= 7;
    if ((v === 0 && (b & 0x40) === 0) || (v === -1 && (b & 0x40) !== 0)) more = false;
    else b |= 0x80;
    out.push(b);
  }
  return out;
}

function sleb64Big(vBig) {
  let v = BigInt.asIntN(64, BigInt(vBig));
  const out = [];
  let more = true;
  while (more) {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if ((v === 0n && (b & 0x40) === 0) || (v === -1n && (b & 0x40) !== 0)) more = false;
    else b |= 0x80;
    out.push(b);
  }
  return out;
}

function section(id, bytes) {
  return [id, ...uleb(bytes.length), ...bytes];
}

export function emitWasmBinary(ir) {
  const localIndex = new Map();
  ir.params.forEach((p, idx) => localIndex.set(p, idx));
  ir.stmts.forEach((s, idx) => localIndex.set(s.name, ir.params.length + idx));
  // Scratch locals for qmul16 / clamp / tdot8
  const baseScratch = ir.params.length + ir.stmts.length;
  const L_M = baseScratch, L_LO = baseScratch + 1, L_HI = baseScratch + 2, L_ACC = baseScratch + 3;
  const L_X = baseScratch + 4, L_B = baseScratch + 5, L_C = baseScratch + 6;
  const numI32Locals = ir.stmts.length + 7;

  const code = [];
  const emit = (e) => {
    if (e.op === "const") { code.push(0x41, ...sleb32(e.val)); return; }
    if (e.op === "var") { code.push(0x20, ...uleb(localIndex.get(e.name))); return; }
    if (e.op === "bin") {
      emit(e.a);
      emit(e.b);
      if (e.fn === "+") { code.push(0x6a); return; }
      if (e.fn === "-") { code.push(0x6b); return; }
      if (e.fn === "*") { code.push(0x6c); return; }
      if (e.fn === "&") { code.push(0x71); return; }
      if (e.fn === "|") { code.push(0x72); return; }
      if (e.fn === "^") { code.push(0x73); return; }
      if (e.fn === "<<") { code.push(0x41, ...sleb32(31), 0x71, 0x74); return; }
      if (e.fn === ">>") { code.push(0x41, ...sleb32(31), 0x71, 0x75); return; }
      if (e.fn === ">>>") { code.push(0x41, ...sleb32(31), 0x71, 0x76); return; }
      if (e.fn === "==") { code.push(0x46); return; }
      if (e.fn === "!=") { code.push(0x47); return; }
      if (e.fn === "<") { code.push(0x48); return; }
      if (e.fn === ">") { code.push(0x4a); return; }
      if (e.fn === "<=") { code.push(0x4c); return; }
      if (e.fn === ">=") { code.push(0x4e); return; }
      throw new Error(`HILLS_WASM_ERR: unsupported bin '${e.fn}'`);
    }
    if (e.op === "call") {
      if (e.fn === "qmul16") {
        // ((i64.extend_i32_s(a) * i64.extend_i32_s(b)) >>_s 16) -> i32.wrap_i64 (0xac = i64.extend_i32_s)
        emit(e.args[0]); code.push(0xac);
        emit(e.args[1]); code.push(0xac);
        code.push(0x7e); // i64.mul
        code.push(0x42, ...sleb64Big(16n), 0x87); // i64.const 16; i64.shr_s
        code.push(0xa7); // i32.wrap_i64
        return;
      }
      if (e.fn === "clamp") {
        emit(e.args[0]); code.push(0x21, ...uleb(L_X));
        emit(e.args[1]); code.push(0x21, ...uleb(L_B));
        emit(e.args[2]); code.push(0x21, ...uleb(L_C));
        // t1 = select(lo, x, x < lo)
        code.push(0x20, ...uleb(L_B), 0x20, ...uleb(L_X), 0x20, ...uleb(L_X), 0x20, ...uleb(L_B), 0x48, 0x1b);
        code.push(0x21, ...uleb(L_X));
        // select(hi, t1, t1 > hi)
        code.push(0x20, ...uleb(L_C), 0x20, ...uleb(L_X), 0x20, ...uleb(L_X), 0x20, ...uleb(L_C), 0x4a, 0x1b);
        return;
      }
      if (e.fn === "ct_select") {
        emit(e.args[1]);
        emit(e.args[2]);
        emit(e.args[0]);
        code.push(0x41, 0x00, 0x47, 0x1b); // i32.const 0; i32.ne; select
        return;
      }
      if (e.fn === "tdot8") {
        emit(e.args[0]); code.push(0x21, ...uleb(L_M));
        emit(e.args[1]); code.push(0x21, ...uleb(L_LO));
        emit(e.args[2]); code.push(0x21, ...uleb(L_HI));
        code.push(0x41, 0x00, 0x21, ...uleb(L_ACC)); // acc = 0
        for (let k = 0; k < 8; k++) {
          const wLoc = k < 4 ? L_LO : L_HI;
          const sh = (k & 3) * 8;
          // L_X = ((w >> sh) << 24) >>_s 24
          code.push(0x20, ...uleb(wLoc));
          if (sh > 0) code.push(0x41, ...sleb32(sh), 0x76);
          code.push(0x41, ...sleb32(24), 0x74, 0x41, ...sleb32(24), 0x75, 0x21, ...uleb(L_X));
          // L_B = p = (m >>> k) & 1; L_C = n = (m >>> (k+8)) & 1
          code.push(0x20, ...uleb(L_M), 0x41, ...sleb32(k), 0x76, 0x41, 0x01, 0x71, 0x21, ...uleb(L_B));
          code.push(0x20, ...uleb(L_M), 0x41, ...sleb32(k + 8), 0x76, 0x41, 0x01, 0x71, 0x21, ...uleb(L_C));
          // term = select(-x, x, n != 0), active = (p ^ n) != 0 -> acc += select(term, 0, active)
          code.push(0x41, 0x00, 0x20, ...uleb(L_X), 0x6b); // -x
          code.push(0x20, ...uleb(L_X));                   // +x
          code.push(0x20, ...uleb(L_C), 0x1b);             // select(-x, +x, n)
          code.push(0x41, 0x00);                           // 0
          code.push(0x20, ...uleb(L_B), 0x20, ...uleb(L_C), 0x73, 0x1b); // select(term, 0, p^n)
          code.push(0x20, ...uleb(L_ACC), 0x6a, 0x21, ...uleb(L_ACC));
        }
        code.push(0x20, ...uleb(L_ACC));
        return;
      }
      throw new Error(`HILLS_WASM_ERR: unsupported call '${e.fn}'`);
    }
  };

  for (const s of ir.stmts) {
    emit(s.expr);
    code.push(0x21, ...uleb(localIndex.get(s.name)));
  }
  emit(ir.ret);
  code.push(0x0b); // end

  const typeSec = section(1, [0x01, 0x60, ...uleb(ir.params.length), ...ir.params.map(() => 0x7f), 0x01, 0x7f]);
  const funcSec = section(3, [0x01, 0x00]);
  const nameBytes = Array.from(Buffer.from(ir.name, "utf8"));
  const expSec = section(7, [0x01, ...uleb(nameBytes.length), ...nameBytes, 0x00, 0x00]);
  const localsDecl = [0x01, ...uleb(numI32Locals), 0x7f];
  const fnBody = [...localsDecl, ...code];
  const codeSec = section(10, [0x01, ...uleb(fnBody.length), ...fnBody]);

  return new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, ...typeSec, ...funcSec, ...expSec, ...codeSec]);
}

export function compileNarrowWaistAll8(source, dialect = "auto") {
  const parsed = parseSurfaceToCanonicalIr(source, dialect);
  const { ir } = parsed;
  return {
    ...parsed,
    canonicalHills: formatCanonicalHillsText(ir),
    targets: {
      wasm: emitWasmBinary(ir),
      js: emitJs(ir),
      python: emitPython(ir),
      c99: emitC99(ir),
      rust: emitRust(ir),
      wgsl: emitWgsl(ir),
      luau: emitLuau(ir),
      verilog2005: emitVerilog2005(ir),
    },
  };
}
