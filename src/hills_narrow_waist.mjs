/**
 * HILLS v3.0 — Hourglass Narrow-Waist Complete Kernel Compiler
 * Author: Wing Hong Chan (Hong Kong, ORCID: 0009-0005-6666-8470)
 * License: MIT
 *
 * Major v3.0 Upgrades over v2.0:
 *   1. Four Surface Frontends -> Single Alpha-Normalized Semantic Narrow-Waist IR:
 *      - `.hills` specification, Python (`def`), TypeScript/JS (`function`), and ANSI C (`int32_t fn(...)`).
 *      - Alpha-canonical semantic hashing (`semanticSha256`): even when different authors or AI agents
 *        use different function names, parameter names, or local variable names, identical algorithms
 *        produce the EXACT same `semanticSha256` ("語不同音，書同文").
 *   2. Bounded Loops (`for`), Structured Conditionals (`if / else`), Mutable Locals, and
 *      Zero-OOB Masked Linear Memory (`mem_load(idx)` / `mem_store(idx, val)` with `MEM_WORDS = 256`).
 *   3. Nine Lossless Target Backends (`max_bit_diff == 0`):
 *      - `.wasm` (W3C WebAssembly 1.0 binary with Linear Memory, `block`/`loop`/`br_if`, `if`/`else`)
 *      - `.cs`   (C# / .NET CLR native compiled target)
 *      - `.mjs`  (ES2022 JavaScript)
 *      - `.py`   (Python 3)
 *      - `.c`    (Portable UB-Free ANSI C99)
 *      - `.rs`   (`#![no_std] #![forbid(unsafe_code)]` Safe Rust)
 *      - `.wgsl` (WebGPU Compute Shader)
 *      - `.luau` (Game Engine Luau)
 *      - `.v`    (Synthesizable Single-Cycle `II=1` Loop-Unrolled Verilog-2005 RTL)
 */
import crypto from "node:crypto";
import {
  emitC99SimdHal,
  emitWasmSimd128Binary,
  inspectWasmSimd128Vectorization,
  classifyTargetVerificationTiers,
  emitCudaHal,
  emitMetalMsl,
  emitSwift,
  emitKotlin,
  emitVerilogPipelinedAxi,
  emitVerilogAreaFsm,
  probeLocalHardwareCapabilities,
  hillsHalAutoDispatch,
} from "./hills_hal_sal_v60.mjs";
import {
  analyzeStaticBudget,
  computeFramedCacheKeyV61,
  emitLean4,
  emitSymbiYosysEquivMiter,
  K_GRADE_1000_SOURCE,
} from "./hills_v61_formal_budget.mjs";
import {
  HILLS_V62_VERSION,
  projectSingleOutputIr,
  emitC99MultiCoreSoaV62,
  emitRustMultiThreadV62,
  runMultiWorkerWasmSimd128V62,
  emitVerilogTrueStageCutAndSpatialV62,
  emitCudaMaxThreadsGridStrideV62,
  emitVerilogSpaceRadHardTmrV62,
} from "./hills_v62_multicore_hdl.mjs";
import {
  HILLS_V63_VERSION,
  HILLS_Q32_32_MISRA_C99_HEADER,
  q32_32MulRneBigIntRef,
  emitMisraC2023AvionicsC99,
  auditMisraC2023StaticRules,
  emitVerilogSpacePerStageScrubTmrV63,
  synthesizeDo178cMcdcViaZ3,
  EMPIRICAL_SILICON_CALIBRATION_V63,
  analyzeEmpiricalSiliconProfileV63,
} from "./hills_v63_avionics_space.mjs";

export {
  emitC99SimdHal,
  emitWasmSimd128Binary,
  inspectWasmSimd128Vectorization,
  classifyTargetVerificationTiers,
  emitCudaHal,
  emitMetalMsl,
  emitSwift,
  emitKotlin,
  emitVerilogPipelinedAxi,
  emitVerilogAreaFsm,
  probeLocalHardwareCapabilities,
  hillsHalAutoDispatch,
  analyzeStaticBudget,
  computeFramedCacheKeyV61,
  emitLean4,
  emitSymbiYosysEquivMiter,
  K_GRADE_1000_SOURCE,
  HILLS_V62_VERSION,
  projectSingleOutputIr,
  emitC99MultiCoreSoaV62,
  emitRustMultiThreadV62,
  runMultiWorkerWasmSimd128V62,
  emitVerilogTrueStageCutAndSpatialV62,
  emitCudaMaxThreadsGridStrideV62,
  emitVerilogSpaceRadHardTmrV62,
  HILLS_V63_VERSION,
  HILLS_Q32_32_MISRA_C99_HEADER,
  q32_32MulRneBigIntRef,
  emitMisraC2023AvionicsC99,
  auditMisraC2023StaticRules,
  emitVerilogSpacePerStageScrubTmrV63,
  synthesizeDo178cMcdcViaZ3,
  EMPIRICAL_SILICON_CALIBRATION_V63,
  analyzeEmpiricalSiliconProfileV63,
};

export const HILLS_WAIST_VERSION = "6.1.0";
export const DEFAULT_MEM_WORDS = 256; // 1 KiB per-kernel scratch arena (mask = 255)
export const MAX_STATIC_LOOP_TRIP = 64;

// ---------------------------------------------------------------------------
// 1. Expression Tokenizer & Dialect-Aware Precedence Parser
//    Fixes Python vs C/Java/JS bitwise-vs-comparison precedence bug (`x & 1 == 0`)!
// ---------------------------------------------------------------------------
const PREC_C = {
  "||": 1, "&&": 2,
  "|": 3, "^": 4, "&": 5,
  "==": 6, "!=": 6, "<": 7, "<=": 7, ">": 7, ">=": 7,
  "<<": 8, ">>": 8, ">>>": 8,
  "+": 9, "-": 9,
  "*": 10, "/": 10, "%": 10,
};

const PREC_PY = {
  "||": 1, "&&": 2,
  "==": 3, "!=": 3, "<": 3, "<=": 3, ">": 3, ">=": 3,
  "|": 4, "^": 5, "&": 6,
  "<<": 7, ">>": 7, ">>>": 7,
  "+": 8, "-": 8,
  "*": 9, "/": 9, "%": 9,
};

const COMMUTATIVE_OPS = new Set(["+", "*", "&", "|", "^", "==", "!="]);

export function parseExpr(str, isPython = false) {
  const PREC = isPython ? PREC_PY : PREC_C;
  const s = str.trim();
  const toks = [];
  const rx = /\s*(?:(\/\/[^\n]*|#[^\n]*)|(&&|\|\||==>|->>|->|<<|>>>|>>|<=|>=|==|!=|<|>|\+|\-|\*|\/|%|\&|\||\^|~|!|\(|\)|,|:|;|=|\{|\})|(0[xX][0-9a-fA-F](?:_?[0-9a-fA-F])*|0[bB][01](?:_?[01])*|0[oO][0-7](?:_?[0-7])*|\d(?:_?\d)*)|([A-Za-z_][A-Za-z0-9_]*))/gy;
  // Note: in Python mode `//` is integer floor/trunc division, NOT a line comment (`stripLineComments` already removed `#` comments!)
  const rxPy = /\s*(?:(#[^\n]*)|(\/\/|&&|\|\||==>|->>|->|<<|>>>|>>|<=|>=|==|!=|<|>|\+|\-|\*|\/|%|\&|\||\^|~|!|\(|\)|,|:|;|=|\{|\})|(0[xX][0-9a-fA-F](?:_?[0-9a-fA-F])*|0[bB][01](?:_?[01])*|0[oO][0-7](?:_?[0-7])*|\d(?:_?\d)*)|([A-Za-z_][A-Za-z0-9_]*))/gy;
  const activeRx = isPython ? rxPy : rx;
  while (activeRx.lastIndex < s.length) {
    const m = activeRx.exec(s);
    if (!m) throw new Error(`HILLS_EXPR_ERR: near '${s.slice(activeRx.lastIndex, activeRx.lastIndex + 24)}'`);
    if (m[1]) continue;
    if (m[2]) {
      const opv = (isPython && m[2] === "//") ? "/" : m[2];
      toks.push({ k: "op", v: opv });
    } else if (m[3]) {
      const cleanNum = m[3].replace(/_/g, "");
      const isRadix = /^0[xXbBoO]/.test(cleanNum);
      const big = BigInt(cleanNum);
      if (isRadix) {
        if (big > 0xFFFFFFFFn) {
          throw new Error(`HILLS_CONST_OVERFLOW_ERR: radix literal ${m[3]} exceeds 32-bit width`);
        }
        const signed32 = Number(BigInt.asIntN(32, big)) | 0;
        toks.push({ k: "num", isRadix: true, rawBig: big, v: signed32 });
      } else {
        if (big > 2147483648n) {
          throw new Error(`HILLS_CONST_OVERFLOW_ERR: integer literal ${m[3]} overflows signed 32-bit range`);
        }
        toks.push({ k: "num", isRadix: false, rawBig: big, v: Number(big) | 0 });
      }
    } else if (m[4]) {
      if (isPython && m[4] === "and") toks.push({ k: "op", v: "&&" });
      else if (isPython && m[4] === "or") toks.push({ k: "op", v: "||" });
      else if (isPython && m[4] === "not") toks.push({ k: "op", v: "!" });
      else toks.push({ k: "id", v: m[4] });
    }
  }
  let pos = 0;
  const peek = () => toks[pos];
  const eat = (v) => {
    const t = toks[pos];
    if (!t || (v && t.v !== v)) throw new Error(`HILLS_PARSE_ERR: expected '${v}', got '${t ? t.v : "EOF"}'`);
    pos++;
    return t;
  };
  let astDepth = 0;
  const MAX_AST_DEPTH = 64;
  function parsePrimary() {
    if (++astDepth > MAX_AST_DEPTH) {
      throw new Error(`HILLS_DEPTH_ERR: expression nesting exceeds ${MAX_AST_DEPTH}`);
    }
    try {
      return parsePrimaryInner();
    } finally {
      astDepth--;
    }
  }
  function parsePrimaryInner() {
    const t = peek();
    if (!t) throw new Error("HILLS_PARSE_ERR: unexpected EOF");
    if (t.k === "op" && t.v === "-") {
      pos++;
      if (peek() && peek().k === "num" && !peek().isRadix) {
        const nt = toks[pos++];
        if (nt.rawBig === 2147483648n) return { op: "const", val: -2147483648 };
        return { op: "const", val: (-Number(nt.rawBig)) | 0 };
      }
      const inner = parsePrimary();
      if (inner.op === "const") return { op: "const", val: (-inner.val) | 0 };
      return { op: "bin", fn: "-", a: { op: "const", val: 0 }, b: inner };
    }
    if (t.k === "op" && t.v === "~") {
      pos++;
      const inner = parsePrimary();
      return { op: "bin", fn: "^", a: inner, b: { op: "const", val: -1 } };
    }
    if (t.k === "op" && t.v === "!") {
      pos++;
      const inner = parsePrimary();
      return { op: "bin", fn: "==", a: inner, b: { op: "const", val: 0 } };
    }
    if (t.k === "op" && t.v === "(") {
      eat("(");
      const e = parseBinary(1);
      eat(")");
      return e;
    }
    if (t.k === "num") {
      pos++;
      if (!t.isRadix && t.rawBig > 2147483647n) {
        throw new Error("HILLS_CONST_OVERFLOW_ERR: positive literal 2147483648 exceeds INT32_MAX (2147483647)");
      }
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
        if (t.v === "min" && args.length === 2) {
          return { op: "call", fn: "clamp", args: [args[0], { op: "const", val: -2147483648 }, args[1]] };
        }
        if (t.v === "max" && args.length === 2) {
          return { op: "call", fn: "clamp", args: [args[0], args[1], { op: "const", val: 2147483647 }] };
        }
        if (t.v === "sabs32" && args.length === 1) {
          return { op: "call", fn: "abs", args };
        }
        const ALLOWED_INTRINSIC_ARITY = {
          qmul16: 2, sqmul16: 2, qmul16_rne: 2, qdiv16: 2, qsqrt16: 1,
          sadd32: 2, ssub32: 2, smul32: 2, sdiv32: 2,
          sdot4_i8: 3, tdot8: 3, clamp: 3, ct_select: 3,
          abs: 1, mul_cmp: 4, mem_load: 1, mem_store: 2,
        };
        if (!(t.v in ALLOWED_INTRINSIC_ARITY)) {
          throw new Error(`HILLS_INTRINSIC_ERR: unknown intrinsic '${t.v}'`);
        }
        if (args.length !== ALLOWED_INTRINSIC_ARITY[t.v]) {
          throw new Error(`HILLS_ARITY_ERR: '${t.v}' expects ${ALLOWED_INTRINSIC_ARITY[t.v]} args, got ${args.length}`);
        }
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
      if (op === "&&") {
        left = { op: "bin", fn: "&", a: { op: "bin", fn: "!=", a: left, b: { op: "const", val: 0 } }, b: { op: "bin", fn: "!=", a: right, b: { op: "const", val: 0 } } };
      } else if (op === "||") {
        left = { op: "bin", fn: "|", a: { op: "bin", fn: "!=", a: left, b: { op: "const", val: 0 } }, b: { op: "bin", fn: "!=", a: right, b: { op: "const", val: 0 } } };
      } else {
        left = { op: "bin", fn: op, a: left, b: right };
      }
    }
    return left;
  }
  const ast = parseBinary(1);
  if (pos !== toks.length) throw new Error(`HILLS_PARSE_ERR: trailing token '${toks[pos].v}'`);
  return ast;
}

// ---------------------------------------------------------------------------
// 2. Structured Block Parsers for 4 Surface Dialects (Hills, Python, TS, C99)
// ---------------------------------------------------------------------------
function stripLineComments(text, isPython) {
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => {
      // Do NOT strip `//` in Python because `//` is integer division in Python!
      let s = isPython ? l.replace(/#.*$/, "") : l.replace(/\/\/.*$/, "");
      return s;
    });
}

function splitTopLevelTuple(innerStr) {
  const parts = [];
  let depth = 0, cur = "";
  for (let i = 0; i < innerStr.length; i++) {
    const ch = innerStr[i];
    if (ch === "(") { depth++; cur += ch; }
    else if (ch === ")") { depth--; cur += ch; }
    else if (ch === "," && depth === 0) { parts.push(cur.trim()); cur = ""; }
    else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function parseSingleSimpleStmt(line, declaredSet, isPython = false) {
  const s = line.trim().replace(/;$/, "").trim();
  if (!s) return null;
  if (s.startsWith("return ") || s.startsWith("return(")) {
    const rhs = s.startsWith("return ") ? s.slice(7).trim() : s.slice(6).trim();
    if (rhs.startsWith("(") && rhs.endsWith(")")) {
      const items = splitTopLevelTuple(rhs.slice(1, -1));
      if (items.length >= 2) {
        if (items.length > 8) throw new Error(`HILLS_TUPLE_MAX8_ERR: tuple return length ${items.length} > 8`);
        return { type: "return_tuple", exprs: items.map((x) => parseExpr(x, isPython)) };
      }
    }
    return { type: "return", expr: parseExpr(rhs, isPython) };
  }
  const ms = s.match(/^mem_store\s*\((.+)\)$/);
  if (ms) {
    const callAst = parseExpr(s, isPython);
    if (callAst.op !== "call" || callAst.fn !== "mem_store" || callAst.args.length !== 2) {
      throw new Error(`HILLS_STMT_ERR: mem_store expects 2 args in '${s}'`);
    }
    return { type: "mem_store", idx: callAst.args[0], val: callAst.args[1] };
  }
  // C / Java / TS / Hills declaration or assignment: `(let|const|int32_t|int|final int)? name (: type)? = expr`
  const m = s.match(/^(?:(final\s+int|let|const|int32_t|int)\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*(?::\s*[A-Za-z0-9_]+)?\s*=\s*(.+)$/);
  if (!m) throw new Error(`HILLS_STMT_ERR: unsupported statement '${s}'`);
  const kw = m[1] || "";
  const name = m[2];
  const expr = parseExpr(m[3], isPython);
  if (kw || !declaredSet.has(name)) {
    declaredSet.add(name);
    return { type: "let", name, expr };
  }
  return { type: "assign", name, expr };
}

/** Brace-delimited block parser for `.hills`, TypeScript/JS, and ANSI C99 */
function parseBraceBody(bodyStr, params) {
  // Tokenize at statement / brace granularity while keeping headers intact
  const norm = bodyStr
    .replace(/\{/g, " {\n")
    .replace(/\}/g, "\n}\n")
    .replace(/\}\s*else\s*\{/g, "}\nelse {");
  const rawLines = [];
  for (const l of norm.split("\n")) {
    const t = l.trim();
    if (!t) continue;
    if (/^for\s*\(/.test(t) || /^for\s+[A-Za-z_]/.test(t) || /^if\s*[\(\s]/.test(t) || /^else\s*\{$/.test(t) || t === "}") {
      rawLines.push(t === "}" ? "}" : (/^else\s*\{$/.test(t) ? "else {" : t));
    } else {
      for (const part of t.split(";")) {
        if (part.trim()) rawLines.push(part.trim());
      }
    }
  }

  let idx = 0;
  const declared = new Set(params);

  function parseBlock(stopAtBrace) {
    const stmts = [];
    while (idx < rawLines.length) {
      const line = rawLines[idx];
      if (line === "}" || line === "} else {") {
        if (stopAtBrace) break;
        throw new Error(`HILLS_BLOCK_ERR: unexpected '${line}'`);
      }
      idx++;
      // Hills `for i in A..B {`
      let fm = line.match(/^for\s+([A-Za-z_][A-Za-z0-9_]*)\s+in\s+(-?\d+)\s*\.\.\s*(-?\d+)\s*\{$/);
      if (fm) {
        const iv = fm[1], start = Number(fm[2]) | 0, end = Number(fm[3]) | 0;
        if (end < start || (end - start) > MAX_STATIC_LOOP_TRIP) throw new Error(`HILLS_LOOP_BOUND_ERR: ${start}..${end}`);
        declared.add(iv);
        const body = parseBlock(true);
        if (rawLines[idx] !== "}") throw new Error("HILLS_BLOCK_ERR: missing '}' after for");
        idx++;
        stmts.push({ type: "for", iv, start, end, body });
        continue;
      }
      // TS / C99 `for (let|int32_t|int i = A; i < B; i = i + 1 | i++ | ++i) {`
      fm = line.match(/^for\s*\(\s*(?:let|int32_t|int)\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*:\s*number)?\s*=\s*(-?\d+)\s*;\s*\1\s*<\s*(-?\d+)\s*;\s*(?:\1\s*=\s*\1\s*\+\s*1|\1\+\+|\+\+\1)\s*\)\s*\{$/);
      if (fm) {
        const iv = fm[1], start = Number(fm[2]) | 0, end = Number(fm[3]) | 0;
        if (end < start || (end - start) > MAX_STATIC_LOOP_TRIP) throw new Error(`HILLS_LOOP_BOUND_ERR: ${start}..${end}`);
        declared.add(iv);
        const body = parseBlock(true);
        if (rawLines[idx] !== "}") throw new Error("HILLS_BLOCK_ERR: missing '}' after C/TS for");
        idx++;
        stmts.push({ type: "for", iv, start, end, body });
        continue;
      }
      // `if (cond) {` or `if cond {`
      const im = line.match(/^if\s*(?:\((.+)\)|([^{]+))\s*\{$/);
      if (im) {
        const condStr = (im[1] || im[2]).trim();
        const cond = parseExpr(condStr);
        const thenBody = parseBlock(true);
        if (rawLines[idx] !== "}") throw new Error("HILLS_BLOCK_ERR: missing '}' after if-then");
        idx++;
        let elseBody = [];
        if (rawLines[idx] === "else {") {
          idx++;
          elseBody = parseBlock(true);
          if (rawLines[idx] !== "}") throw new Error("HILLS_BLOCK_ERR: missing '}' after else");
          idx++;
        }
        stmts.push({ type: "if", cond, thenBody, elseBody });
        continue;
      }
      const simple = parseSingleSimpleStmt(line, declared);
      if (simple) stmts.push(simple);
    }
    return stmts;
  }

  return parseBlock(false);
}

/** Indentation-based block parser for Python subset */
function parsePythonBody(lines, params) {
  const clean = [];
  for (const raw of lines) {
    if (!raw.trim() || raw.trim().startsWith("#") || raw.trim().startsWith("@")) continue;
    const indent = raw.match(/^(\s*)/)[1].replace(/\t/g, "    ").length;
    clean.push({ indent, text: raw.trim() });
  }
  let idx = 0;
  const declared = new Set(params);

  function parseSuite(minIndent) {
    const stmts = [];
    while (idx < clean.length && clean[idx].indent >= minIndent) {
      const { indent, text } = clean[idx];
      if (text === "else:") break;
      idx++;
      let fm = text.match(/^for\s+([A-Za-z_][A-Za-z0-9_]*)\s+in\s+range\(\s*(-?\d+)(?:\s*,\s*(-?\d+))?\s*\)\s*:$/);
      if (fm) {
        const iv = fm[1];
        const start = fm[3] !== undefined ? (Number(fm[2]) | 0) : 0;
        const end = fm[3] !== undefined ? (Number(fm[3]) | 0) : (Number(fm[2]) | 0);
        if (end < start || (end - start) > MAX_STATIC_LOOP_TRIP) throw new Error(`HILLS_LOOP_BOUND_ERR: ${start}..${end}`);
        declared.add(iv);
        const childIndent = idx < clean.length ? clean[idx].indent : indent + 4;
        const body = parseSuite(childIndent);
        stmts.push({ type: "for", iv, start, end, body });
        continue;
      }
      const im = text.match(/^if\s+(.+):$/);
      if (im) {
        const cond = parseExpr(im[1], true);
        const childIndent = idx < clean.length ? clean[idx].indent : indent + 4;
        const thenBody = parseSuite(childIndent);
        let elseBody = [];
        if (idx < clean.length && clean[idx].indent === indent && clean[idx].text === "else:") {
          idx++;
          const elseIndent = idx < clean.length ? clean[idx].indent : indent + 4;
          elseBody = parseSuite(elseIndent);
        }
        stmts.push({ type: "if", cond, thenBody, elseBody });
        continue;
      }
      const simple = parseSingleSimpleStmt(text, declared, true);
      if (simple) stmts.push(simple);
    }
    return stmts;
  }

  return parseSuite(clean.length ? clean[0].indent : 0);
}

// ---------------------------------------------------------------------------
// 3. Alpha-Canonical Semantic Normalizer ("真・書同文": Name-Invariant Hashing!)
// ---------------------------------------------------------------------------
function alphaNormalizeIr(ir) {
  const map = new Map();
  let pCount = 0, vCount = 0;
  const normParams = ir.params.map((p) => {
    const np = `$p${pCount++}`;
    map.set(p, np);
    return np;
  });

  function normExpr(e) {
    if (e.op === "const") return { op: "const", val: e.val | 0 };
    if (e.op === "var") {
      if (!map.has(e.name)) throw new Error(`HILLS_UNBOUND_VAR: '${e.name}'`);
      return { op: "var", name: map.get(e.name) };
    }
    if (e.op === "bin") {
      let a = normExpr(e.a), b = normExpr(e.b);
      let fn = e.fn;
      // Total comparison canonicalization: rewrite all `x > y` -> `y < x` and `x >= y` -> `y <= x`
      if (fn === ">") { fn = "<"; [a, b] = [b, a]; }
      else if (fn === ">=") { fn = "<="; [a, b] = [b, a]; }
      else if (COMMUTATIVE_OPS.has(fn)) {
        const ka = (a.op === "const" ? "1:" : "0:") + JSON.stringify(a);
        const kb = (b.op === "const" ? "1:" : "0:") + JSON.stringify(b);
        if (ka > kb) [a, b] = [b, a];
      }
      return { op: "bin", fn, a, b };
    }
    if (e.op === "call") {
      const normArgs = e.args.map(normExpr);
      if ((e.fn === "sadd32" || e.fn === "smul32" || e.fn === "sqmul16" || e.fn === "qmul16_rne") && normArgs.length === 2) {
        const ka = (normArgs[0].op === "const" ? "1:" : "0:") + JSON.stringify(normArgs[0]);
        const kb = (normArgs[1].op === "const" ? "1:" : "0:") + JSON.stringify(normArgs[1]);
        if (ka > kb) normArgs.reverse();
      } else if (e.fn === "sdot4_i8" && normArgs.length === 3) {
        const ka = (normArgs[0].op === "const" ? "1:" : "0:") + JSON.stringify(normArgs[0]);
        const kb = (normArgs[1].op === "const" ? "1:" : "0:") + JSON.stringify(normArgs[1]);
        if (ka > kb) [normArgs[0], normArgs[1]] = [normArgs[1], normArgs[0]];
      }
      return { op: "call", fn: e.fn, args: normArgs };
    }
    throw new Error(`HILLS_NORM_ERR: ${e.op}`);
  }

  function normBlock(stmts) {
    const out = [];
    for (const s of stmts) {
      if (s.type === "let") {
        const ex = normExpr(s.expr);
        const nv = `$v${vCount++}`;
        map.set(s.name, nv);
        out.push({ type: "let", name: nv, expr: ex });
      } else if (s.type === "assign") {
        const ex = normExpr(s.expr);
        if (!map.has(s.name)) throw new Error(`HILLS_UNBOUND_ASSIGN: '${s.name}'`);
        out.push({ type: "assign", name: map.get(s.name), expr: ex });
      } else if (s.type === "mem_store") {
        out.push({ type: "mem_store", idx: normExpr(s.idx), val: normExpr(s.val) });
      } else if (s.type === "for") {
        const nv = `$i${vCount++}`;
        const prev = map.get(s.iv);
        map.set(s.iv, nv);
        const body = normBlock(s.body);
        if (prev !== undefined) map.set(s.iv, prev);
        else map.delete(s.iv);
        out.push({ type: "for", iv: nv, start: s.start, end: s.end, body });
      } else if (s.type === "if") {
        out.push({
          type: "if",
          cond: normExpr(s.cond),
          thenBody: normBlock(s.thenBody),
          elseBody: normBlock(s.elseBody),
        });
      } else if (s.type === "return") {
        out.push({ type: "return", expr: normExpr(s.expr) });
      } else if (s.type === "return_tuple") {
        out.push({ type: "return_tuple", exprs: s.exprs.map(normExpr) });
      }
    }
    return out;
  }

  return {
    hills_ir_version: HILLS_WAIST_VERSION,
    mem_words: ir.mem_words || DEFAULT_MEM_WORDS,
    params: normParams,
    ensures: ir.ensures,
    body: normBlock(ir.body),
  };
}

export function deterministicSymbolId(name) {
  // Deterministic positive 24-bit FNV-1a event/string ID in [1 .. 16777215] (0 reserved for NONE)
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i) & 0xff;
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) & 0x00ffffff) || 1;
}

export function parseSurfaceToCanonicalIr(source, dialect = "auto", symbolTable = null) {
  // Pre-expand `@sym("EVENT_KEY")` symbolic event/dialogue constants into deterministic `i32` IDs
  const expanded = source.replace(/@sym\(\s*"([A-Za-z0-9_.:-]+)"\s*\)/g, (_, key) => {
    if (symbolTable && typeof symbolTable.resolveId === "function") {
      return String(symbolTable.resolveId(key));
    }
    return String(deterministicSymbolId(key));
  });
  const raw = expanded.replace(/\r\n/g, "\n").trim();
  let detected = dialect;
  if (detected === "auto") {
    if (/^\s*(?:@ensures[^\n]*\n\s*)*kernel\s+/m.test(raw)) detected = "hills";
    else if (/^\s*(?:#[^\n]*\n\s*)*def\s+/m.test(raw)) detected = "python";
    else if (/(?:export\s+)?function\s+/.test(raw)) detected = "typescript";
    else if (/(?:public|private|protected)?\s*static\s+int\s+[A-Za-z_][A-Za-z0-9_]*\s*\(/.test(raw)) detected = "java";
    else if (/(?:int32_t|int)\s+[A-Za-z_][A-Za-z0-9_]*\s*\(/.test(raw)) detected = "c99";
    else throw new Error("HILLS_FRONTEND_ERR: unable to auto-detect surface dialect");
  }

  let ensures = null;
  const ensPreds = [];
  for (const em of raw.matchAll(/@ensures\(([^\n]+)\)\s*$/gm)) {
    const inner = em[1].trim();
    const mm = inner.match(/^(-?(?:0[xXbBoO][0-9a-fA-F_]+|\d[\d_]*))\s*,\s*(-?(?:0[xXbBoO][0-9a-fA-F_]+|\d[\d_]*))$/);
    if (mm) {
      ensures = { min: parseExpr(mm[1]).val | 0, max: parseExpr(mm[2]).val | 0 };
    } else {
      // Support universal relational/implication postconditions `@ensures(P ==> Q)`
      const normPred = inner.replace(/==>/g, "!="); // parsed securely via split below
      const impParts = inner.split("==>");
      const predAst = impParts.length === 2
        ? { op: "bin", fn: "|", a: { op: "bin", fn: "==", a: parseExpr(impParts[0]), b: { op: "const", val: 0 } }, b: { op: "bin", fn: "!=", a: parseExpr(impParts[1]), b: { op: "const", val: 0 } } }
        : parseExpr(inner);
      ensPreds.push({ raw: inner, ast: predAst });
    }
  }

  let fnName = "", params = [], body = [], declNumOutputs = 1;
  if (detected === "python") {
    const lines = stripLineComments(raw, true);
    const hdrIdx = lines.findIndex((l) => /^\s*def\s+/.test(l));
    if (hdrIdx < 0) throw new Error("HILLS_FRONTEND_ERR: missing Python def");
    const hdr = lines[hdrIdx].trim().match(/^def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*(?:->\s*[A-Za-z0-9_,\[\]\(\)\s]+\s*)?:$/);
    if (!hdr) throw new Error("HILLS_FRONTEND_ERR: invalid Python def header");
    fnName = hdr[1];
    params = hdr[2].split(",").map((p) => p.trim()).filter(Boolean).map((p) => p.split(":")[0].trim());
    body = parsePythonBody(lines.slice(hdrIdx + 1), params);
  } else {
    const clean = stripLineComments(raw, false).filter((l) => !l.trim().startsWith("@")).join("\n").trim();
    let m = null;
    if (detected === "hills") {
      m = clean.match(/kernel\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*->\s*(i32|\(\s*i32(?:\s*,\s*i32)+\s*\))\s*\{([\s\S]*)\}$/);
      if (m) {
        params = m[2].split(",").map((p) => p.trim()).filter(Boolean).map((p) => p.split(":")[0].trim());
        if (m[3].startsWith("(")) {
          declNumOutputs = m[3].slice(1, -1).split(",").length;
          if (declNumOutputs < 2 || declNumOutputs > 8) throw new Error(`HILLS_TUPLE_MAX8_ERR: ${declNumOutputs}`);
        }
        fnName = m[1];
        body = parseBraceBody(m[4], params);
      }
    } else if (detected === "typescript") {
      m = clean.match(/(?:export\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*(?::\s*[A-Za-z0-9_]+\s*)?\{([\s\S]*)\}$/);
      if (m) { params = m[2].split(",").map((p) => p.trim()).filter(Boolean).map((p) => p.split(":")[0].trim()); fnName = m[1]; body = parseBraceBody(m[3], params); }
    } else if (detected === "java") {
      const unwrapped = clean.replace(/^(?:public\s+)?(?:final\s+)?class\s+[A-Za-z_][A-Za-z0-9_]*\s*\{([\s\S]*)\}$/, "$1").trim();
      m = unwrapped.match(/(?:public\s+|private\s+|protected\s+)?(?:static\s+)?int\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*\{([\s\S]*)\}$/);
      if (m) { params = m[2].split(",").map((p) => p.trim()).filter(Boolean).map((p) => p.split(/\s+/).pop().trim()); fnName = m[1]; body = parseBraceBody(m[3], params); }
    } else if (detected === "c99") {
      m = clean.match(/(?:int32_t|int)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*\{([\s\S]*)\}$/);
      if (m) { params = m[2].split(",").map((p) => p.trim()).filter(Boolean).map((p) => p.split(/\s+/).pop().trim()); fnName = m[1]; body = parseBraceBody(m[3], params); }
    }
    if (!m) throw new Error(`HILLS_FRONTEND_ERR: invalid ${detected} header`);
  }

  const lastStmt = body[body.length - 1];
  if (!lastStmt || (lastStmt.type !== "return" && lastStmt.type !== "return_tuple")) {
    throw new Error("HILLS_FRONTEND_ERR: kernel must end with a top-level return statement");
  }
  const actualOutputs = lastStmt.type === "return_tuple" ? lastStmt.exprs.length : 1;
  if (detected === "hills" && actualOutputs !== declNumOutputs) {
    throw new Error(`HILLS_TUPLE_ARITY_ERR: header declared ${declNumOutputs} output(s) but return has ${actualOutputs}`);
  }
  const ir = {
    hills_ir_version: HILLS_WAIST_VERSION,
    name: fnName,
    mem_words: DEFAULT_MEM_WORDS,
    params,
    num_outputs: actualOutputs,
    return_tuple: lastStmt.type === "return_tuple" ? lastStmt.exprs : null,
    ensures,
    ensures_predicates: ensPreds,
    body,
    stmts: body.slice(0, -1).every((s) => s.type === "let") ? body.slice(0, -1) : [],
    ret: lastStmt.type === "return" ? lastStmt.expr : lastStmt.exprs[0],
  };

  const alphaIr = alphaNormalizeIr(ir);
  const semanticJson = JSON.stringify(alphaIr);
  const semanticSha256 = crypto.createHash("sha256").update(semanticJson).digest("hex");
  const canonicalJson = JSON.stringify({ name: ir.name, params: ir.params, num_outputs: ir.num_outputs, ensures: ir.ensures, ensures_predicates: ir.ensures_predicates, body: ir.body });
  const sha256 = crypto.createHash("sha256").update(canonicalJson).digest("hex");
  return { dialect: detected, ir, alphaIr, canonicalJson, sha256, semanticSha256 };
}

export function formatCanonicalHillsText(ir) {
  const fmtE = (e) => {
    if (e.op === "const") return String(e.val);
    if (e.op === "var") return e.name;
    if (e.op === "bin") return `(${fmtE(e.a)} ${e.fn} ${fmtE(e.b)})`;
    if (e.op === "call") return `${e.fn}(${e.args.map(fmtE).join(", ")})`;
    throw new Error(`unknown op ${e.op}`);
  };
  const fmtBlock = (stmts, pad) => {
    const out = [];
    for (const s of stmts) {
      if (s.type === "let") out.push(`${pad}let ${s.name}: i32 = ${fmtE(s.expr)};`);
      else if (s.type === "assign") out.push(`${pad}${s.name} = ${fmtE(s.expr)};`);
      else if (s.type === "mem_store") out.push(`${pad}mem_store(${fmtE(s.idx)}, ${fmtE(s.val)});`);
      else if (s.type === "for") {
        out.push(`${pad}for ${s.iv} in ${s.start}..${s.end} {`);
        out.push(...fmtBlock(s.body, pad + "  "));
        out.push(`${pad}}`);
      } else if (s.type === "if") {
        out.push(`${pad}if (${fmtE(s.cond)}) {`);
        out.push(...fmtBlock(s.thenBody, pad + "  "));
        if (s.elseBody.length) {
          out.push(`${pad}} else {`);
          out.push(...fmtBlock(s.elseBody, pad + "  "));
        }
        out.push(`${pad}}`);
      } else if (s.type === "return") out.push(`${pad}return ${fmtE(s.expr)};`);
      else if (s.type === "return_tuple") out.push(`${pad}return (${s.exprs.map(fmtE).join(", ")});`);
    }
    return out;
  };
  const lines = [];
  if (ir.ensures) lines.push(`@ensures(${ir.ensures.min}, ${ir.ensures.max})`);
  const retTy = (ir.num_outputs && ir.num_outputs > 1) ? `(${Array(ir.num_outputs).fill("i32").join(", ")})` : "i32";
  lines.push(`kernel ${ir.name}(${ir.params.map((p) => `${p}: i32`).join(", ")}) -> ${retTy} {`);
  lines.push(...fmtBlock(ir.body, "  "));
  lines.push(`}`);
  return lines.join("\n") + "\n";
}

function collectAllLocals(ir) {
  const params = new Set(ir.params);
  const locals = [];
  const seen = new Set();
  function walk(stmts) {
    for (const s of stmts) {
      if ((s.type === "let" || s.type === "assign") && !params.has(s.name) && !seen.has(s.name)) {
        seen.add(s.name);
        locals.push(s.name);
      }
      if (s.type === "for") {
        if (!seen.has(s.iv)) { seen.add(s.iv); locals.push(s.iv); }
        walk(s.body);
      }
      if (s.type === "if") { walk(s.thenBody); walk(s.elseBody); }
    }
  }
  walk(ir.body);
  return locals;
}

function irUsesMemory(ir) {
  function exprUses(e) {
    if (!e || e.op === "const" || e.op === "var") return false;
    if (e.op === "bin") return exprUses(e.a) || exprUses(e.b);
    if (e.op === "call") return e.fn === "mem_load" || e.fn === "mem_store" || e.args.some(exprUses);
    return false;
  }
  function blockUses(stmts) {
    for (const s of stmts) {
      if (s.type === "mem_store") return true;
      if ((s.type === "let" || s.type === "assign" || s.type === "return") && exprUses(s.expr)) return true;
      if (s.type === "for" && blockUses(s.body)) return true;
      if (s.type === "if" && (exprUses(s.cond) || blockUses(s.thenBody) || blockUses(s.elseBody))) return true;
    }
    return false;
  }
  return blockUses(ir.body);
}

// ---------------------------------------------------------------------------
// 4. Lossless Target Backends (`max_bit_diff == 0`) + Cross-Language Keyword Sanitizer
// ---------------------------------------------------------------------------
const ALL_TARGET_RESERVED = new Set([
  // C / C++ / C# / Java / Rust / Go / JS / Python / WGSL / Luau / Verilog keywords & runtime builtins
  "auto", "break", "case", "char", "const", "continue", "default", "do", "double", "else", "enum",
  "extern", "float", "for", "goto", "if", "inline", "int", "long", "register", "restrict", "return",
  "short", "signed", "sizeof", "static", "struct", "switch", "typedef", "union", "unsigned", "void",
  "volatile", "while", "bool", "byte", "boolean", "final", "protected", "public", "private", "package",
  "import", "native", "synchronized", "throws", "throw", "try", "catch", "finally", "extends",
  "implements", "interface", "instanceof", "abstract", "strictfp", "transient", "assert", "super",
  "this", "new", "delete", "class", "namespace", "using", "checked", "unchecked", "fixed", "lock",
  "out", "ref", "in", "params", "readonly", "sealed", "stackalloc", "virtual", "override", "event",
  "delegate", "foreach", "internal", "is", "as", "base", "null", "uint", "ulong", "ushort", "sbyte",
  "decimal", "object", "string", "constexpr", "nullptr", "template", "typename", "operator", "friend",
  "mutable", "noexcept", "thread_local", "decltype", "alignas", "alignof", "fn", "let", "mut", "match",
  "loop", "type", "impl", "trait", "self", "Self", "crate", "mod", "pub", "use", "where", "move", "box",
  "dyn", "async", "await", "func", "defer", "chan", "go", "fallthrough", "map", "range", "var", "val",
  "select", "discard", "uniform", "storage", "workgroup", "alias", "bitcast", "min", "max",
  "local", "function", "then", "end", "elseif", "repeat", "until", "nil", "and", "or", "not",
  "bit32", "math", "table", "module", "input", "output", "wire", "reg", "begin", "assign", "always",
  "initial", "integer", "out_o", "_mem", "__mem", "None", "True", "False", "true", "false",
  "lambda", "yield", "from", "global", "nonlocal", "pass", "raise", "with", "del",
]);

function escapeTargetIdent(name) {
  if (ALL_TARGET_RESERVED.has(name) || name.startsWith("__")) return `hills_kw_${name}`;
  return name;
}

function sanitizeIrForTargetCodegen(ir) {
  const mapE = (e) => {
    if (e.op === "const") return e;
    if (e.op === "var") return { ...e, name: escapeTargetIdent(e.name) };
    if (e.op === "bin") return { ...e, a: mapE(e.a), b: mapE(e.b) };
    if (e.op === "call") return { ...e, args: e.args.map(mapE) };
    return e;
  };
  const mapB = (stmts) => stmts.map((s) => {
    if (s.type === "let" || s.type === "assign") return { ...s, name: escapeTargetIdent(s.name), expr: mapE(s.expr) };
    if (s.type === "mem_store") return { ...s, idx: mapE(s.idx), val: mapE(s.val) };
    if (s.type === "for") return { ...s, iv: escapeTargetIdent(s.iv), body: mapB(s.body) };
    if (s.type === "if") return { ...s, cond: mapE(s.cond), thenBody: mapB(s.thenBody), elseBody: mapB(s.elseBody) };
    if (s.type === "return") return { ...s, expr: mapE(s.expr) };
    return s;
  });
  return { ...ir, params: ir.params.map(escapeTargetIdent), body: mapB(ir.body) };
}

/** Backend 1: ES2022 JavaScript (`.mjs`) */
export function emitJs(rawIr) {
  const ir = sanitizeIrForTargetCodegen(rawIr);
  const mask = (ir.mem_words || DEFAULT_MEM_WORDS) - 1;
  const locals = collectAllLocals(ir);
  const emitE = (e) => {
    if (e.op === "const") return `(${e.val})`;
    if (e.op === "var") return `(${e.name} | 0)`;
    if (e.op === "bin") {
      const a = emitE(e.a), b = emitE(e.b);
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
      const args = e.args.map(emitE);
      if (e.fn === "mem_load") return `(__mem[(${args[0]}) & ${mask}] | 0)`;
      if (e.fn === "qmul16") return `__qmul16(${args[0]}, ${args[1]})`;
      if (e.fn === "sqmul16") return `__sqmul16(${args[0]}, ${args[1]})`;
      if (e.fn === "qmul16_rne") return `__qmul16_rne(${args[0]}, ${args[1]})`;
      if (e.fn === "qdiv16") return `__qdiv16(${args[0]}, ${args[1]})`;
      if (e.fn === "sdiv32") return `__sdiv32(${args[0]}, ${args[1]})`;
      if (e.fn === "sadd32") return `__sadd32(${args[0]}, ${args[1]})`;
      if (e.fn === "ssub32") return `__ssub32(${args[0]}, ${args[1]})`;
      if (e.fn === "smul32") return `__smul32(${args[0]}, ${args[1]})`;
      if (e.fn === "mul_cmp") return `__mul_cmp(${args[0]}, ${args[1]}, ${args[2]}, ${args[3]})`;
      if (e.fn === "clamp") return `__clamp(${args[0]}, ${args[1]}, ${args[2]})`;
      if (e.fn === "ct_select") return `(${args[0]} !== 0 ? ${args[1]} : ${args[2]})`;
      if (e.fn === "tdot8") return `__tdot8(${args[0]}, ${args[1]}, ${args[2]})`;
      if (e.fn === "sdot4_i8") return `__sdot4_i8(${args[0]}, ${args[1]}, ${args[2]})`;
      if (e.fn === "qsqrt16") return `__qsqrt16(${args[0]})`;
      if (e.fn === "abs") return `__abs32(${args[0]})`;
      throw new Error(`HILLS_JS_ERR: unknown call ${e.fn}`);
    }
    throw new Error(`HILLS_JS_ERR: ${e.op}`);
  };
  const emitB = (stmts, pad) => {
    const out = [];
    for (const s of stmts) {
      if (s.type === "let" || s.type === "assign") out.push(`${pad}${s.name} = ${emitE(s.expr)} | 0;`);
      else if (s.type === "mem_store") out.push(`${pad}__mem[(${emitE(s.idx)}) & ${mask}] = ${emitE(s.val)} | 0;`);
      else if (s.type === "for") {
        out.push(`${pad}for (${s.iv} = ${s.start}; ${s.iv} < ${s.end}; ${s.iv} = (${s.iv} + 1) | 0) {`);
        out.push(...emitB(s.body, pad + "  "));
        out.push(`${pad}}`);
      } else if (s.type === "if") {
        out.push(`${pad}if (${emitE(s.cond)} !== 0) {`);
        out.push(...emitB(s.thenBody, pad + "  "));
        if (s.elseBody.length) {
          out.push(`${pad}} else {`);
          out.push(...emitB(s.elseBody, pad + "  "));
        }
        out.push(`${pad}}`);
      } else if (s.type === "return") out.push(`${pad}return ${emitE(s.expr)} | 0;`);
    }
    return out;
  };
  return [
    `// Generated by HILLS v5.4 Narrow-Waist Compiler (Zero-BigInt ES2022 Target)`,
    `const __sdiv = (a, b) => { a|=0; b|=0; if (b===0) return 0; if (a===-2147483648 && b===-1) return -2147483648; return (a/b)|0; };`,
    `const __srem = (a, b) => { a|=0; b|=0; if (b===0 || (a===-2147483648 && b===-1)) return 0; return (a%b)|0; };`,
    `const __mul64_hi = (a, b) => { a|=0; b|=0; const ua = a>>>0, ub = b>>>0, p0 = (ua&65535)*(ub&65535), m1 = (ua>>>16)*(ub&65535)+(p0>>>16), m2 = (ua&65535)*(ub>>>16)+(m1&65535); let hi = ((ua>>>16)*(ub>>>16)+(m1>>>16)+(m2>>>16))|0; if (a<0) hi = (hi-ub)|0; if (b<0) hi = (hi-ua)|0; return hi; };`,
    `const __mul64_lo = (a, b) => { const ua = a>>>0, ub = b>>>0, p0 = (ua&65535)*(ub&65535), m1 = (ua>>>16)*(ub&65535)+(p0>>>16), m2 = (ua&65535)*(ub>>>16)+(m1&65535); return (((m2&65535)<<16)|(p0&65535))>>>0; };`,
    `const __qmul16 = (a, b) => ((__mul64_hi(a, b) << 16) | (__mul64_lo(a, b) >>> 16)) | 0;`,
    `const __sqmul16 = (a, b) => { const hi = __mul64_hi(a, b); return hi > 32767 ? 2147483647 : (hi < -32768 ? -2147483648 : __qmul16(a, b)); };`,
    `const __qmul16_rne = (a, b) => { const hi = __mul64_hi(a, b), lo = __mul64_lo(a, b); if (hi > 32767) return 2147483647; if (hi < -32768) return -2147483648; const q0 = ((hi << 16) | (lo >>> 16)) | 0; const r = lo & 65535; const inc = (r > 32768 || (r === 32768 && (q0 & 1) !== 0)) ? 1 : 0; return q0 === 2147483647 && inc ? 2147483647 : ((q0 + inc) | 0); };`,
    `const __sdiv32 = (a, b) => { a|=0; b|=0; if (b===0) return a>0 ? 2147483647 : (a<0 ? -2147483648 : 0); if (a===-2147483648 && b===-1) return 2147483647; return (a/b)|0; };`,
    `const __qdiv16 = (a, b) => { a|=0; b|=0; if (b===0) return a>0 ? 2147483647 : (a<0 ? -2147483648 : 0); const q = Math.trunc((a * 65536) / b); return q > 2147483647 ? 2147483647 : (q < -2147483648 ? -2147483648 : (q|0)); };`,
    `const __sadd32 = (a, b) => { const s = (a|0) + (b|0); return s > 2147483647 ? 2147483647 : (s < -2147483648 ? -2147483648 : (s|0)); };`,
    `const __ssub32 = (a, b) => { const s = (a|0) - (b|0); return s > 2147483647 ? 2147483647 : (s < -2147483648 ? -2147483648 : (s|0)); };`,
    `const __smul32 = (a, b) => { a|=0; b|=0; const p = a * b; return p > 2147483647 ? 2147483647 : (p < -2147483648 ? -2147483648 : Math.imul(a, b)); };`,
    `const __mul_cmp = (a, b, c, d) => { const hl = __mul64_hi(a, b), hr = __mul64_hi(c, d); if (hl !== hr) return hl > hr ? 1 : -1; const ll = __mul64_lo(a, b), lr = __mul64_lo(c, d); return ll !== lr ? (ll > lr ? 1 : -1) : 0; };`,
    `const __clamp = (x, lo, hi) => { x|=0; lo|=0; hi|=0; return x < lo ? lo : (x > hi ? hi : x); };`,
    `const __abs32 = (x) => { x|=0; return x === -2147483648 ? 2147483647 : (x < 0 ? (-x)|0 : x); };`,
    `const __sdot4_i8 = (a, b, acc) => { a|=0; b|=0; let d = 0; for (let k = 0; k < 4; k++) { const sh = k * 8; const la = ((a >> sh) << 24) >> 24, lb = ((b >> sh) << 24) >> 24; d = (d + Math.imul(la, lb)) | 0; } return __sadd32(acc, d); };`,
    `const __qsqrt16 = (x) => { x|=0; if (x <= 0) return 0; const ux = x >>> 0; let rem = 0, root = 0; for (let k = 23; k >= 0; k--) { const b2 = k >= 8 ? ((ux >>> ((k - 8) * 2)) & 3) : 0; rem = ((rem << 2) | b2) >>> 0; const cand = ((root << 2) | 1) >>> 0; if (rem >= cand) { rem = (rem - cand) >>> 0; root = ((root << 1) | 1) >>> 0; } else { root = (root << 1) >>> 0; } } return root | 0; };`,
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
    ...(irUsesMemory(ir) ? [`  const __mem = new Int32Array(${ir.mem_words || DEFAULT_MEM_WORDS});`] : []),
    ...ir.params.map((p) => `  ${p} = ${p} | 0;`),
    ...(locals.length ? [`  let ${locals.map((l) => `${l} = 0`).join(", ")};`] : []),
    ...emitB(ir.body, "  "),
    `}`,
  ].join("\n") + "\n";
}

/** Backend 2: Python 3 (`.py`) */
export function emitPython(rawIr) {
  const ir = sanitizeIrForTargetCodegen(rawIr);
  const mask = (ir.mem_words || DEFAULT_MEM_WORDS) - 1;
  const locals = collectAllLocals(ir);
  const emitE = (e) => {
    if (e.op === "const") return `(${e.val})`;
    if (e.op === "var") return `_i32(${e.name})`;
    if (e.op === "bin") {
      const a = emitE(e.a), b = emitE(e.b);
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
      const args = e.args.map(emitE);
      if (e.fn === "mem_load") return `_mem[(${args[0]}) & ${mask}]`;
      return `_${e.fn}(${args.join(", ")})`;
    }
    throw new Error(`HILLS_PY_ERR: ${e.op}`);
  };
  const emitB = (stmts, pad) => {
    const out = [];
    for (const s of stmts) {
      if (s.type === "let" || s.type === "assign") out.push(`${pad}${s.name} = _i32(${emitE(s.expr)})`);
      else if (s.type === "mem_store") out.push(`${pad}_mem[(${emitE(s.idx)}) & ${mask}] = _i32(${emitE(s.val)})`);
      else if (s.type === "for") {
        out.push(`${pad}for ${s.iv} in range(${s.start}, ${s.end}):`);
        out.push(...emitB(s.body, pad + "    "));
      } else if (s.type === "if") {
        out.push(`${pad}if ${emitE(s.cond)} != 0:`);
        out.push(...emitB(s.thenBody, pad + "    "));
        if (s.elseBody.length) {
          out.push(`${pad}else:`);
          out.push(...emitB(s.elseBody, pad + "    "));
        }
      } else if (s.type === "return") out.push(`${pad}return _i32(${emitE(s.expr)})`);
    }
    return out;
  };
  return [
    `# Generated by HILLS v3.0 Narrow-Waist Compiler (Python 3 Target)`,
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
    `def _sqmul16(a: int, b: int) -> int:`,
    `    q = (_i32(a) * _i32(b)) >> 16`,
    `    return 2147483647 if q > 2147483647 else (-2147483648 if q < -2147483648 else q)`,
    `def _qmul16_rne(a: int, b: int) -> int:`,
    `    p = _i32(a) * _i32(b)`,
    `    q0, r = p >> 16, p & 0xFFFF`,
    `    q = q0 + (1 if (r > 32768 or (r == 32768 and (q0 & 1) != 0)) else 0)`,
    `    return 2147483647 if q > 2147483647 else (-2147483648 if q < -2147483648 else q)`,
    `def _sdiv32(a: int, b: int) -> int:`,
    `    a, b = _i32(a), _i32(b)`,
    `    if b == 0: return 2147483647 if a > 0 else (-2147483648 if a < 0 else 0)`,
    `    if a == -2147483648 and b == -1: return 2147483647`,
    `    q = abs(a) // abs(b)`,
    `    return -q if ((a < 0) ^ (b < 0)) else q`,
    `def _qdiv16(a: int, b: int) -> int:`,
    `    a, b = _i32(a), _i32(b)`,
    `    if b == 0: return 2147483647 if a > 0 else (-2147483648 if a < 0 else 0)`,
    `    n = a << 16`,
    `    q = abs(n) // abs(b)`,
    `    if (n < 0) ^ (b < 0): q = -q`,
    `    return 2147483647 if q > 2147483647 else (-2147483648 if q < -2147483648 else q)`,
    `def _sadd32(a: int, b: int) -> int:`,
    `    s = _i32(a) + _i32(b)`,
    `    return 2147483647 if s > 2147483647 else (-2147483648 if s < -2147483648 else s)`,
    `def _ssub32(a: int, b: int) -> int:`,
    `    s = _i32(a) - _i32(b)`,
    `    return 2147483647 if s > 2147483647 else (-2147483648 if s < -2147483648 else s)`,
    `def _smul32(a: int, b: int) -> int:`,
    `    p = _i32(a) * _i32(b)`,
    `    return 2147483647 if p > 2147483647 else (-2147483648 if p < -2147483648 else p)`,
    `def _mul_cmp(a: int, b: int, c: int, d: int) -> int:`,
    `    l, r = _i32(a) * _i32(b), _i32(c) * _i32(d)`,
    `    return 1 if l > r else (-1 if l < r else 0)`,
    `def _clamp(x: int, lo: int, hi: int) -> int:`,
    `    x, lo, hi = _i32(x), _i32(lo), _i32(hi)`,
    `    return lo if x < lo else (hi if x > hi else x)`,
    `def _ct_select(c: int, t: int, f: int) -> int: return _i32(t) if _i32(c) != 0 else _i32(f)`,
    `def _abs(x: int) -> int:`,
    `    x = _i32(x)`,
    `    return 2147483647 if x == -2147483648 else (-x if x < 0 else x)`,
    `def _sdot4_i8(a: int, b: int, acc: int) -> int:`,
    `    ua, ub = _i32(a) & 0xFFFFFFFF, _i32(b) & 0xFFFFFFFF`,
    `    d = 0`,
    `    for k in range(4):`,
    `        ra, rb = (ua >> (k * 8)) & 0xFF, (ub >> (k * 8)) & 0xFF`,
    `        la = ra - 256 if (ra & 0x80) else ra`,
    `        lb = rb - 256 if (rb & 0x80) else rb`,
    `        d += la * lb`,
    `    return _sadd32(acc, d)`,
    `def _qsqrt16(x: int) -> int:`,
    `    x = _i32(x)`,
    `    if x <= 0: return 0`,
    `    ux, rem, root = x & 0xFFFFFFFF, 0, 0`,
    `    for k in range(23, -1, -1):`,
    `        b2 = ((ux >> ((k - 8) * 2)) & 3) if k >= 8 else 0`,
    `        rem = (rem << 2) | b2`,
    `        cand = (root << 2) | 1`,
    `        if rem >= cand:`,
    `            rem -= cand`,
    `            root = (root << 1) | 1`,
    `        else:`,
    `            root <<= 1`,
    `    return _i32(root)`,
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
    ...(irUsesMemory(ir) ? [`    _mem = [0] * ${ir.mem_words || DEFAULT_MEM_WORDS}`] : []),
    ...ir.params.map((p) => `    ${p} = _i32(${p})`),
    ...locals.map((l) => `    ${l} = 0`),
    ...emitB(ir.body, "    "),
  ].join("\n") + "\n";
}

/** Backend 3: C# / .NET CLR Native Compiled Target (`.cs`) */
export function emitCSharp(rawIr, className = "HillsKernel") {
  const ir = sanitizeIrForTargetCodegen(rawIr);
  const mask = (ir.mem_words || DEFAULT_MEM_WORDS) - 1;
  const locals = collectAllLocals(ir);
  const emitE = (e) => {
    if (e.op === "const") return e.val === -2147483648 ? "int.MinValue" : `(${e.val})`;
    if (e.op === "var") return e.name;
    if (e.op === "bin") {
      const a = emitE(e.a), b = emitE(e.b);
      if (["+", "-", "*"].includes(e.fn)) return `unchecked(${a} ${e.fn} ${b})`;
      if (e.fn === "/") return `_Sdiv(${a}, ${b})`;
      if (e.fn === "%") return `_Srem(${a}, ${b})`;
      if (e.fn === "<<") return `(${a} << (${b} & 31))`;
      if (e.fn === ">>") return `(${a} >> (${b} & 31))`;
      if (e.fn === ">>>") return `unchecked((int)((uint)${a} >> (${b} & 31)))`;
      if (["&", "|", "^"].includes(e.fn)) return `(${a} ${e.fn} ${b})`;
      if (["==", "!=", "<", "<=", ">", ">="].includes(e.fn)) return `((${a} ${e.fn} ${b}) ? 1 : 0)`;
    }
    if (e.op === "call") {
      const args = e.args.map(emitE);
      if (e.fn === "mem_load") return `_mem[(${args[0]}) & ${mask}]`;
      return `_${e.fn}(${args.join(", ")})`;
    }
    throw new Error(`HILLS_CS_ERR: ${e.op}`);
  };
  const emitB = (stmts, pad) => {
    const out = [];
    for (const s of stmts) {
      if (s.type === "let" || s.type === "assign") out.push(`${pad}${s.name} = ${emitE(s.expr)};`);
      else if (s.type === "mem_store") out.push(`${pad}_mem[(${emitE(s.idx)}) & ${mask}] = ${emitE(s.val)};`);
      else if (s.type === "for") {
        out.push(`${pad}for (${s.iv} = ${s.start}; ${s.iv} < ${s.end}; ${s.iv}++) {`);
        out.push(...emitB(s.body, pad + "  "));
        out.push(`${pad}}`);
      } else if (s.type === "if") {
        out.push(`${pad}if (${emitE(s.cond)} != 0) {`);
        out.push(...emitB(s.thenBody, pad + "  "));
        if (s.elseBody.length) {
          out.push(`${pad}} else {`);
          out.push(...emitB(s.elseBody, pad + "  "));
        }
        out.push(`${pad}}`);
      } else if (s.type === "return") out.push(`${pad}return ${emitE(s.expr)};`);
    }
    return out;
  };
  return [
    `// Generated by HILLS v3.0 Narrow-Waist Compiler (C# .NET CLR Native Target)`,
    `public static class ${className} {`,
    `  private static int _Sdiv(int a, int b) { if (b == 0) return 0; if (a == int.MinValue && b == -1) return int.MinValue; return a / b; }`,
    `  private static int _Srem(int a, int b) { if (b == 0 || (a == int.MinValue && b == -1)) return 0; return a % b; }`,
    `  private static int _qmul16(int a, int b) { return unchecked((int)(((long)a * (long)b) >> 16)); }`,
    `  private static int _sqmul16(int a, int b) { long q = ((long)a * (long)b) >> 16; return q > int.MaxValue ? int.MaxValue : (q < int.MinValue ? int.MinValue : (int)q); }`,
    `  private static int _qmul16_rne(int a, int b) { long p = (long)a * (long)b; long q0 = p >> 16; long r = p & 0xFFFFL; long q = q0 + ((r > 32768L || (r == 32768L && (q0 & 1L) != 0L)) ? 1L : 0L); return q > int.MaxValue ? int.MaxValue : (q < int.MinValue ? int.MinValue : (int)q); }`,
    `  private static int _sdiv32(int a, int b) { if (b == 0) return a > 0 ? int.MaxValue : (a < 0 ? int.MinValue : 0); if (a == int.MinValue && b == -1) return int.MaxValue; return a / b; }`,
    `  private static int _qdiv16(int a, int b) { if (b == 0) return a > 0 ? int.MaxValue : (a < 0 ? int.MinValue : 0); long q = ((long)a << 16) / (long)b; return q > int.MaxValue ? int.MaxValue : (q < int.MinValue ? int.MinValue : (int)q); }`,
    `  private static int _sadd32(int a, int b) { long s = (long)a + (long)b; return s > int.MaxValue ? int.MaxValue : (s < int.MinValue ? int.MinValue : (int)s); }`,
    `  private static int _ssub32(int a, int b) { long s = (long)a - (long)b; return s > int.MaxValue ? int.MaxValue : (s < int.MinValue ? int.MinValue : (int)s); }`,
    `  private static int _smul32(int a, int b) { long p = (long)a * (long)b; return p > int.MaxValue ? int.MaxValue : (p < int.MinValue ? int.MinValue : (int)p); }`,
    `  private static int _mul_cmp(int a, int b, int c, int d) { long l = (long)a * (long)b, r = (long)c * (long)d; return l > r ? 1 : (l < r ? -1 : 0); }`,
    `  private static int _clamp(int x, int lo, int hi) { return x < lo ? lo : (x > hi ? hi : x); }`,
    `  private static int _ct_select(int c, int t, int f) { return c != 0 ? t : f; }`,
    `  private static int _abs(int x) { return x == int.MinValue ? int.MaxValue : (x < 0 ? -x : x); }`,
    `  private static int _sdot4_i8(int a, int b, int acc) { int d = 0; uint ua = (uint)a, ub = (uint)b; for (int k = 0; k < 4; k++) { int la = (sbyte)((ua >> (k * 8)) & 0xFFu), lb = (sbyte)((ub >> (k * 8)) & 0xFFu); d += la * lb; } return _sadd32(acc, d); }`,
    `  private static int _qsqrt16(int x) { if (x <= 0) return 0; uint ux = (uint)x, rem = 0u, root = 0u; for (int k = 23; k >= 0; k--) { uint b2 = k >= 8 ? ((ux >> ((k - 8) * 2)) & 3u) : 0u; rem = (rem << 2) | b2; uint cand = (root << 2) | 1u; if (rem >= cand) { rem -= cand; root = (root << 1) | 1u; } else { root <<= 1; } } return (int)root; }`,
    `  private static int _tdot8(int m, int lo, int hi) {`,
    `    int acc = 0;`,
    `    for (int k = 0; k < 8; k++) {`,
    `      uint w = (uint)(k < 4 ? lo : hi);`,
    `      int x = (sbyte)((w >> ((k & 3) * 8)) & 0xFFu);`,
    `      int p = ((int)((uint)m >> k)) & 1, n = ((int)((uint)m >> (k + 8))) & 1;`,
    `      if ((p ^ n) != 0) acc = unchecked(acc + (n != 0 ? -x : x));`,
    `    }`,
    `    return acc;`,
    `  }`,
    `  public static int ${ir.name}(${ir.params.map((p) => `int ${p}`).join(", ")}) {`,
    ...(irUsesMemory(ir) ? [`    int[] _mem = new int[${ir.mem_words || DEFAULT_MEM_WORDS}];`] : []),
    ...(locals.length ? [`    int ${locals.map((l) => `${l} = 0`).join(", ")};`] : []),
    ...emitB(ir.body, "    "),
    `  }`,
    `}`,
  ].join("\n") + "\n";
}

/** Backend 4: Portable UB-Free ANSI C99 (`.c`) */
export function emitC99(rawIr) {
  const ir = sanitizeIrForTargetCodegen(rawIr);
  const mask = (ir.mem_words || DEFAULT_MEM_WORDS) - 1;
  const locals = collectAllLocals(ir);
  const emitE = (e) => {
    if (e.op === "const") return `((int32_t)${e.val === -2147483648 ? "(-2147483647 - 1)" : e.val})`;
    if (e.op === "var") return e.name;
    if (e.op === "bin") {
      const a = emitE(e.a), b = emitE(e.b);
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
    if (e.op === "call") {
      const args = e.args.map(emitE);
      if (e.fn === "mem_load") return `_mem[((uint32_t)(${args[0]})) & ${mask}u]`;
      return `hills_${e.fn}(${args.join(", ")})`;
    }
    throw new Error(`HILLS_C99_ERR: ${e.op}`);
  };
  const emitB = (stmts, pad) => {
    const out = [];
    for (const s of stmts) {
      if (s.type === "let" || s.type === "assign") out.push(`${pad}${s.name} = ${emitE(s.expr)};`);
      else if (s.type === "mem_store") out.push(`${pad}_mem[((uint32_t)(${emitE(s.idx)})) & ${mask}u] = ${emitE(s.val)};`);
      else if (s.type === "for") {
        out.push(`${pad}for (${s.iv} = ${s.start}; ${s.iv} < ${s.end}; ${s.iv}++) {`);
        out.push(...emitB(s.body, pad + "  "));
        out.push(`${pad}}`);
      } else if (s.type === "if") {
        out.push(`${pad}if (${emitE(s.cond)} != 0) {`);
        out.push(...emitB(s.thenBody, pad + "  "));
        if (s.elseBody.length) {
          out.push(`${pad}} else {`);
          out.push(...emitB(s.elseBody, pad + "  "));
        }
        out.push(`${pad}}`);
      } else if (s.type === "return") out.push(`${pad}return ${emitE(s.expr)};`);
    }
    return out;
  };
  return [
    `/* Generated by HILLS v6.0.0 Narrow-Waist Compiler (Portable UB-Free Multi-Include-Safe ANSI C99 Target) */`,
    `#include <stdint.h>`,
    `#ifndef HILLS_C99_RUNTIME_HELPERS_DEFINED`,
    `#define HILLS_C99_RUNTIME_HELPERS_DEFINED`,
    `#if defined(__GNUC__) || defined(__clang__)`,
    `#define HILLS_C99_INLINE static inline __attribute__((unused))`,
    `#else`,
    `#define HILLS_C99_INLINE static inline`,
    `#endif`,
    `HILLS_C99_INLINE int32_t hills_sar(int32_t a, int32_t s) { uint32_t sh = (uint32_t)s & 31u; return a < 0 ? (int32_t)(~((~(uint32_t)a) >> sh)) : (int32_t)((uint32_t)a >> sh); }`,
    `HILLS_C99_INLINE int32_t hills_sdiv(int32_t a, int32_t b) { if (b == 0) return 0; if (a == (-2147483647 - 1) && b == -1) return a; return a / b; }`,
    `HILLS_C99_INLINE int32_t hills_srem(int32_t a, int32_t b) { if (b == 0 || (a == (-2147483647 - 1) && b == -1)) return 0; return a % b; }`,
    `HILLS_C99_INLINE int32_t hills_sdiv32(int32_t a, int32_t b) { if (b == 0) return a > 0 ? 2147483647 : (a < 0 ? (-2147483647 - 1) : 0); if (a == (-2147483647 - 1) && b == -1) return 2147483647; return a / b; }`,
    `#if defined(HILLS_PURE_32BIT_MCU)`,
    `/* Freestanding Pure-32-Bit Bare-Metal MCU Mode: ZERO int64_t / uint64_t / libgcc 64-bit helpers */`,
    `HILLS_C99_INLINE int32_t hills_mul64_hi(int32_t a, int32_t b) { uint32_t ua = (uint32_t)a, ub = (uint32_t)b; uint32_t p0 = (ua & 65535u) * (ub & 65535u); uint32_t m1 = (ua >> 16) * (ub & 65535u) + (p0 >> 16); uint32_t m2 = (ua & 65535u) * (ub >> 16) + (m1 & 65535u); uint32_t hi = (ua >> 16) * (ub >> 16) + (m1 >> 16) + (m2 >> 16); if (a < 0) hi -= ub; if (b < 0) hi -= ua; return (int32_t)hi; }`,
    `HILLS_C99_INLINE uint32_t hills_mul64_lo(int32_t a, int32_t b) { uint32_t ua = (uint32_t)a, ub = (uint32_t)b; uint32_t p0 = (ua & 65535u) * (ub & 65535u); uint32_t m1 = (ua >> 16) * (ub & 65535u) + (p0 >> 16); uint32_t m2 = (ua & 65535u) * (ub >> 16) + (m1 & 65535u); return ((m2 & 65535u) << 16) | (p0 & 65535u); }`,
    `HILLS_C99_INLINE int32_t hills_qmul16(int32_t a, int32_t b) { return (int32_t)(((uint32_t)hills_mul64_hi(a, b) << 16) | (hills_mul64_lo(a, b) >> 16)); }`,
    `HILLS_C99_INLINE int32_t hills_sqmul16(int32_t a, int32_t b) { int32_t hi = hills_mul64_hi(a, b); return hi > 32767 ? 2147483647 : (hi < -32768 ? (-2147483647 - 1) : hills_qmul16(a, b)); }`,
    `HILLS_C99_INLINE int32_t hills_qmul16_rne(int32_t a, int32_t b) { int32_t hi = hills_mul64_hi(a, b); uint32_t lo = hills_mul64_lo(a, b); if (hi > 32767) return 2147483647; if (hi < -32768) return (-2147483647 - 1); int32_t q0 = (int32_t)(((uint32_t)hi << 16) | (lo >> 16)); uint32_t r = lo & 65535u; int32_t inc = (r > 32768u || (r == 32768u && ((uint32_t)q0 & 1u) != 0u)) ? 1 : 0; return (q0 == 2147483647 && inc) ? 2147483647 : (int32_t)((uint32_t)q0 + (uint32_t)inc); }`,
    `HILLS_C99_INLINE int32_t hills_sadd32(int32_t a, int32_t b) { int32_t s = (int32_t)((uint32_t)a + (uint32_t)b); uint32_t ov = ((~(uint32_t)(a ^ b)) & (uint32_t)(a ^ s)) >> 31; return ov ? (a < 0 ? (-2147483647 - 1) : 2147483647) : s; }`,
    `HILLS_C99_INLINE int32_t hills_ssub32(int32_t a, int32_t b) { int32_t d = (int32_t)((uint32_t)a - (uint32_t)b); uint32_t ov = ((uint32_t)(a ^ b) & (uint32_t)(a ^ d)) >> 31; return ov ? (a < 0 ? (-2147483647 - 1) : 2147483647) : d; }`,
    `HILLS_C99_INLINE int32_t hills_smul32(int32_t a, int32_t b) { int32_t imin = (-2147483647 - 1); if (a == 0 || b == 0) return 0; if (a == imin || b == imin) { int32_t o = (a == imin) ? b : a; if (o == 1) return imin; return o < 0 ? 2147483647 : imin; } uint32_t ua = a < 0 ? (0u - (uint32_t)a) : (uint32_t)a; uint32_t ub = b < 0 ? (0u - (uint32_t)b) : (uint32_t)b; if (ua > 2147483647u / ub) return ((a < 0) != (b < 0)) ? imin : 2147483647; return (int32_t)((uint32_t)a * (uint32_t)b); }`,
    `HILLS_C99_INLINE int32_t hills_mul_cmp(int32_t a, int32_t b, int32_t c, int32_t d) { int32_t hl = hills_mul64_hi(a, b), hr = hills_mul64_hi(c, d); if (hl != hr) return hl > hr ? 1 : -1; uint32_t ll = hills_mul64_lo(a, b), lr = hills_mul64_lo(c, d); return ll != lr ? (ll > lr ? 1 : -1) : 0; }`,
    `HILLS_C99_INLINE int32_t hills_qdiv16(int32_t a, int32_t b) { int32_t imin = (-2147483647 - 1); if (b == 0) return a > 0 ? 2147483647 : (a < 0 ? imin : 0); if (a == 0) return 0; int neg = (a < 0) != (b < 0); uint32_t ua = a < 0 ? (0u - (uint32_t)a) : (uint32_t)a; uint32_t ub = b < 0 ? (0u - (uint32_t)b) : (uint32_t)b; uint32_t rem = 0u, q_hi = 0u, q_lo = 0u, step = 0u; for (step = 0u; step < 48u; ++step) { uint32_t bp = 47u - step; uint32_t bit = bp >= 16u ? ((ua >> (bp - 16u)) & 1u) : 0u; rem = (rem << 1u) | bit; if (rem >= ub) { rem -= ub; if (bp >= 32u) q_hi |= (1u << (bp - 32u)); else q_lo |= (1u << bp); } } if (q_hi != 0u) return neg ? imin : 2147483647; if (!neg && q_lo >= 2147483647u) return 2147483647; if (neg && q_lo >= 2147483648u) return imin; return neg ? -(int32_t)q_lo : (int32_t)q_lo; }`,
    `#else`,
    `HILLS_C99_INLINE int32_t hills_qmul16(int32_t a, int32_t b) { int64_t p = (int64_t)a * (int64_t)b; return (int32_t)(p < 0 ? ~((~(uint64_t)p) >> 16) : ((uint64_t)p >> 16)); }`,
    `HILLS_C99_INLINE int32_t hills_sqmul16(int32_t a, int32_t b) { int64_t p = (int64_t)a * (int64_t)b; int64_t q = p < 0 ? -(int64_t)(((~(uint64_t)p) >> 16) + 1ULL) : (int64_t)((uint64_t)p >> 16); return q > 2147483647LL ? 2147483647 : (q < (-2147483647LL - 1LL) ? (-2147483647 - 1) : (int32_t)q); }`,
    `HILLS_C99_INLINE int32_t hills_qmul16_rne(int32_t a, int32_t b) { int64_t p = (int64_t)a * (int64_t)b; int64_t q0 = p < 0 ? -(int64_t)(((~(uint64_t)p) >> 16) + 1ULL) : (int64_t)((uint64_t)p >> 16); uint64_t r = (uint64_t)p & 65535ULL; int64_t q = q0 + ((r > 32768ULL || (r == 32768ULL && ((uint64_t)q0 & 1ULL) != 0ULL)) ? 1LL : 0LL); return q > 2147483647LL ? 2147483647 : (q < (-2147483647LL - 1LL) ? (-2147483647 - 1) : (int32_t)q); }`,
    `HILLS_C99_INLINE int32_t hills_qdiv16(int32_t a, int32_t b) { if (b == 0) return a > 0 ? 2147483647 : (a < 0 ? (-2147483647 - 1) : 0); int64_t q = ((int64_t)a * 65536LL) / (int64_t)b; return q > 2147483647LL ? 2147483647 : (q < (-2147483647LL - 1LL) ? (-2147483647 - 1) : (int32_t)q); }`,
    `HILLS_C99_INLINE int32_t hills_sadd32(int32_t a, int32_t b) { int64_t s = (int64_t)a + (int64_t)b; return s > 2147483647LL ? 2147483647 : (s < (-2147483647LL - 1LL) ? (-2147483647 - 1) : (int32_t)s); }`,
    `HILLS_C99_INLINE int32_t hills_ssub32(int32_t a, int32_t b) { int64_t s = (int64_t)a - (int64_t)b; return s > 2147483647LL ? 2147483647 : (s < (-2147483647LL - 1LL) ? (-2147483647 - 1) : (int32_t)s); }`,
    `HILLS_C99_INLINE int32_t hills_smul32(int32_t a, int32_t b) { int64_t p = (int64_t)a * (int64_t)b; return p > 2147483647LL ? 2147483647 : (p < (-2147483647LL - 1LL) ? (-2147483647 - 1) : (int32_t)p); }`,
    `HILLS_C99_INLINE int32_t hills_mul_cmp(int32_t a, int32_t b, int32_t c, int32_t d) { int64_t l = (int64_t)a * (int64_t)b, r = (int64_t)c * (int64_t)d; return l > r ? 1 : (l < r ? -1 : 0); }`,
    `#endif`,
    `HILLS_C99_INLINE int32_t hills_clamp(int32_t x, int32_t lo, int32_t hi) { return x < lo ? lo : (x > hi ? hi : x); }`,
    `HILLS_C99_INLINE int32_t hills_ct_select(int32_t c, int32_t t, int32_t f) { return c != 0 ? t : f; }`,
    `HILLS_C99_INLINE int32_t hills_abs(int32_t x) { return x == (-2147483647 - 1) ? 2147483647 : (x < 0 ? -x : x); }`,
    `HILLS_C99_INLINE int32_t hills_sdot4_i8(int32_t a, int32_t b, int32_t acc) {`,
    `#if defined(__CUDA_ARCH__) && (__CUDA_ARCH__ >= 610)`,
    `  int32_t d = __dp4a(a, b, 0);`,
    `#else`,
    `  uint32_t ua = (uint32_t)a, ub = (uint32_t)b;`,
    `  int32_t d = 0;`,
    `  int k = 0;`,
    `  for (k = 0; k < 4; ++k) {`,
    `    int8_t la = (int8_t)((ua >> (k * 8)) & 0xFFu);`,
    `    int8_t lb = (int8_t)((ub >> (k * 8)) & 0xFFu);`,
    `    d += (int32_t)la * (int32_t)lb;`,
    `  }`,
    `#endif`,
    `  return hills_sadd32(acc, d);`,
    `}`,
    `HILLS_C99_INLINE int32_t hills_qsqrt16(int32_t x) {`,
    `  if (x <= 0) return 0;`,
    `  uint32_t ux = (uint32_t)x, rem = 0u, root = 0u;`,
    `  int k = 0;`,
    `  for (k = 23; k >= 0; --k) {`,
    `    uint32_t b2 = (k >= 8) ? ((ux >> ((uint32_t)(k - 8) * 2u)) & 3u) : 0u;`,
    `    rem = (rem << 2u) | b2;`,
    `    uint32_t cand = (root << 2u) | 1u;`,
    `    if (rem >= cand) { rem -= cand; root = (root << 1u) | 1u; }`,
    `    else { root <<= 1u; }`,
    `  }`,
    `  return (int32_t)root;`,
    `}`,
    `HILLS_C99_INLINE int32_t hills_tdot8(int32_t m, int32_t lo, int32_t hi) {`,
    `  int32_t acc = 0;`,
    `  for (int k = 0; k < 8; k++) {`,
    `    uint32_t w = (uint32_t)(k < 4 ? lo : hi);`,
    `    int8_t x = (int8_t)((w >> ((k & 3) * 8)) & 0xFFu);`,
    `    int p = ((uint32_t)m >> k) & 1u, n = ((uint32_t)m >> (k + 8)) & 1u;`,
    `    if (p ^ n) acc += (n ? -(int32_t)x : (int32_t)x);`,
    `  }`,
    `  return acc;`,
    `}`,
    `#endif /* HILLS_C99_RUNTIME_HELPERS_DEFINED */`,
    `#ifdef __cplusplus`,
    `extern "C" {`,
    `#endif`,
    `int32_t ${ir.name}(${ir.params.map((p) => `int32_t ${p}`).join(", ")}) {`,
    ...ir.params.map((p) => `  (void)${p};`),
    ...(irUsesMemory(ir) ? [`  int32_t _mem[${ir.mem_words || DEFAULT_MEM_WORDS}] = {0};`, `  (void)_mem;`] : []),
    ...(locals.length ? [`  int32_t ${locals.map((l) => `${l} = 0`).join(", ")};`] : []),
    ...emitB(ir.body, "  "),
    `}`,
    `#ifdef __cplusplus`,
    `}`,
    `#endif`,
  ].join("\n") + "\n";
}

/** Backend 5: Safe `#![no_std] #![forbid(unsafe_code)]` Rust (`.rs`) */
export function emitRust(rawIr) {
  const ir = sanitizeIrForTargetCodegen(rawIr);
  const mask = (ir.mem_words || DEFAULT_MEM_WORDS) - 1;
  const locals = collectAllLocals(ir);
  const emitE = (e) => {
    if (e.op === "const") return e.val === -2147483648 ? "i32::MIN" : `(${e.val}i32)`;
    if (e.op === "var") return e.name;
    if (e.op === "bin") {
      const a = emitE(e.a), b = emitE(e.b);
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
    if (e.op === "call") {
      const args = e.args.map(emitE);
      if (e.fn === "mem_load") return `_mem[((${args[0]} as usize) & ${mask})]`;
      return `hills_${e.fn}(${args.join(", ")})`;
    }
    throw new Error(`HILLS_RUST_ERR: ${e.op}`);
  };
  const emitB = (stmts, pad) => {
    const out = [];
    for (const s of stmts) {
      if (s.type === "let" || s.type === "assign") out.push(`${pad}${s.name} = ${emitE(s.expr)};`);
      else if (s.type === "mem_store") out.push(`${pad}_mem[((${emitE(s.idx)} as usize) & ${mask})] = ${emitE(s.val)};`);
      else if (s.type === "for") {
        out.push(`${pad}for __it_${s.iv} in ${s.start}i32..${s.end}i32 { ${s.iv} = __it_${s.iv};`);
        out.push(...emitB(s.body, pad + "    "));
        out.push(`${pad}}`);
      } else if (s.type === "if") {
        out.push(`${pad}if ${emitE(s.cond)} != 0 {`);
        out.push(...emitB(s.thenBody, pad + "    "));
        if (s.elseBody.length) {
          out.push(`${pad}} else {`);
          out.push(...emitB(s.elseBody, pad + "    "));
        }
        out.push(`${pad}}`);
      } else if (s.type === "return") out.push(`${pad}return ${emitE(s.expr)};`);
    }
    return out;
  };
  return [
    `// Generated by HILLS v3.0 Narrow-Waist Compiler (Safe no_std Rust Target)`,
    `#![forbid(unsafe_code)]`,
    `#![allow(unused_assignments, unused_mut, unused_parens, dead_code)]`,
    `#[inline] fn hills_sdiv(a: i32, b: i32) -> i32 { if b == 0 { 0 } else { a.wrapping_div(b) } }`,
    `#[inline] fn hills_srem(a: i32, b: i32) -> i32 { if b == 0 { 0 } else { a.wrapping_rem(b) } }`,
    `#[inline] fn hills_qmul16(a: i32, b: i32) -> i32 { (((a as i64) * (b as i64)) >> 16) as i32 }`,
    `#[inline] fn hills_sqmul16(a: i32, b: i32) -> i32 { let q = ((a as i64) * (b as i64)) >> 16; if q > (i32::MAX as i64) { i32::MAX } else if q < (i32::MIN as i64) { i32::MIN } else { q as i32 } }`,
    `#[inline] fn hills_qmul16_rne(a: i32, b: i32) -> i32 { let p = (a as i64) * (b as i64); let q0 = p >> 16; let r = p & 65535; let q = q0 + if r > 32768 || (r == 32768 && (q0 & 1) != 0) { 1 } else { 0 }; if q > (i32::MAX as i64) { i32::MAX } else if q < (i32::MIN as i64) { i32::MIN } else { q as i32 } }`,
    `#[inline] fn hills_sdiv32(a: i32, b: i32) -> i32 { if b == 0 { if a > 0 { i32::MAX } else if a < 0 { i32::MIN } else { 0 } } else if a == i32::MIN && b == -1 { i32::MAX } else { a / b } }`,
    `#[inline] fn hills_qdiv16(a: i32, b: i32) -> i32 { if b == 0 { if a > 0 { i32::MAX } else if a < 0 { i32::MIN } else { 0 } } else { let q = ((a as i64) << 16) / (b as i64); if q > (i32::MAX as i64) { i32::MAX } else if q < (i32::MIN as i64) { i32::MIN } else { q as i32 } } }`,
    `#[inline] fn hills_sadd32(a: i32, b: i32) -> i32 { a.saturating_add(b) }`,
    `#[inline] fn hills_ssub32(a: i32, b: i32) -> i32 { a.saturating_sub(b) }`,
    `#[inline] fn hills_smul32(a: i32, b: i32) -> i32 { a.saturating_mul(b) }`,
    `#[inline] fn hills_mul_cmp(a: i32, b: i32, c: i32, d: i32) -> i32 { let l = (a as i64) * (b as i64); let r = (c as i64) * (d as i64); if l > r { 1 } else if l < r { -1 } else { 0 } }`,
    `#[inline] fn hills_clamp(x: i32, lo: i32, hi: i32) -> i32 { if x < lo { lo } else if x > hi { hi } else { x } }`,
    `#[inline] fn hills_ct_select(c: i32, t: i32, f: i32) -> i32 { if c != 0 { t } else { f } }`,
    `#[inline] fn hills_abs(x: i32) -> i32 { if x == i32::MIN { i32::MAX } else { x.abs() } }`,
    `#[inline] fn hills_sdot4_i8(a: i32, b: i32, acc: i32) -> i32 {`,
    `    let ua = a as u32; let ub = b as u32; let mut d: i32 = 0; let mut k: u32 = 0;`,
    `    while k < 4 {`,
    `        let la = (((ua >> (k * 8)) & 0xFF) as u8) as i8 as i32;`,
    `        let lb = (((ub >> (k * 8)) & 0xFF) as u8) as i8 as i32;`,
    `        d += la * lb; k += 1;`,
    `    }`,
    `    hills_sadd32(acc, d)`,
    `}`,
    `#[inline] fn hills_qsqrt16(x: i32) -> i32 {`,
    `    if x <= 0 { return 0; }`,
    `    let ux = x as u32; let mut rem: u32 = 0; let mut root: u32 = 0; let mut step: u32 = 0;`,
    `    while step < 24 {`,
    `        let k = 23 - step;`,
    `        let b2 = if k >= 8 { (ux >> ((k - 8) * 2)) & 3 } else { 0 };`,
    `        rem = (rem << 2) | b2;`,
    `        let cand = (root << 2) | 1;`,
    `        if rem >= cand { rem -= cand; root = (root << 1) | 1; } else { root <<= 1; }`,
    `        step += 1;`,
    `    }`,
    `    root as i32`,
    `}`,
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
    ...(irUsesMemory(ir) ? [`    let mut _mem: [i32; ${ir.mem_words || DEFAULT_MEM_WORDS}] = [0; ${ir.mem_words || DEFAULT_MEM_WORDS}];`] : []),
    ...locals.map((l) => `    let mut ${l}: i32 = 0;`),
    ...emitB(ir.body, "    "),
    `}`,
  ].join("\n") + "\n";
}

/** Backend 6: WebGPU Compute Shader (`.wgsl`) */
export function emitWgsl(rawIr) {
  const ir = sanitizeIrForTargetCodegen(rawIr);
  const mask = (ir.mem_words || DEFAULT_MEM_WORDS) - 1;
  const locals = collectAllLocals(ir);
  const emitE = (e) => {
    if (e.op === "const") return e.val === -2147483648 ? "(-2147483647 - 1)" : `i32(${e.val})`;
    if (e.op === "var") return e.name;
    if (e.op === "bin") {
      const a = emitE(e.a), b = emitE(e.b);
      if (["+", "-", "*", "&", "|", "^"].includes(e.fn)) return `(${a} ${e.fn} ${b})`;
      if (e.fn === "/") return `hills_sdiv(${a}, ${b})`;
      if (e.fn === "%") return `hills_srem(${a}, ${b})`;
      if (e.fn === "<<") return `(${a} << (u32(${b}) & 31u))`;
      if (e.fn === ">>") return `(${a} >> (u32(${b}) & 31u))`;
      if (e.fn === ">>>") return `i32(u32(${a}) >> (u32(${b}) & 31u))`;
      if (["==", "!=", "<", "<=", ">", ">="].includes(e.fn)) return `select(0, 1, ${a} ${e.fn} ${b})`;
    }
    if (e.op === "call") {
      const args = e.args.map(emitE);
      if (e.fn === "mem_load") return `_mem[u32(${args[0]}) & ${mask}u]`;
      return `hills_${e.fn}(${args.join(", ")})`;
    }
    throw new Error(`HILLS_WGSL_ERR: ${e.op}`);
  };
  const emitB = (stmts, pad) => {
    const out = [];
    for (const s of stmts) {
      if (s.type === "let" || s.type === "assign") out.push(`${pad}${s.name} = ${emitE(s.expr)};`);
      else if (s.type === "mem_store") out.push(`${pad}_mem[u32(${emitE(s.idx)}) & ${mask}u] = ${emitE(s.val)};`);
      else if (s.type === "for") {
        out.push(`${pad}for (${s.iv} = ${s.start}; ${s.iv} < ${s.end}; ${s.iv} = ${s.iv} + 1) {`);
        out.push(...emitB(s.body, pad + "  "));
        out.push(`${pad}}`);
      } else if (s.type === "if") {
        out.push(`${pad}if (${emitE(s.cond)} != 0) {`);
        out.push(...emitB(s.thenBody, pad + "  "));
        if (s.elseBody.length) {
          out.push(`${pad}} else {`);
          out.push(...emitB(s.elseBody, pad + "  "));
        }
        out.push(`${pad}}`);
      } else if (s.type === "return") out.push(`${pad}return ${emitE(s.expr)};`);
    }
    return out;
  };
  return [
    `// Generated by HILLS v3.0 Narrow-Waist Compiler (WebGPU WGSL Target)`,
    `fn hills_clamp(x: i32, lo: i32, hi: i32) -> i32 { return min(max(x, lo), hi); }`,
    `fn hills_sdiv(a: i32, b: i32) -> i32 { if (b == 0) { return 0; } let imin = -2147483647 - 1; if (a == imin && b == -1) { return imin; } return a / b; }`,
    `fn hills_srem(a: i32, b: i32) -> i32 { let imin = -2147483647 - 1; if (b == 0 || (a == imin && b == -1)) { return 0; } return a % b; }`,
    `fn hills_sadd32(a: i32, b: i32) -> i32 { let s = i32(u32(a) + u32(b)); let ov = ((~(a ^ b)) & (a ^ s)) < 0; return select(s, select(2147483647, (-2147483647 - 1), a < 0), ov); }`,
    `fn hills_ssub32(a: i32, b: i32) -> i32 { let d = i32(u32(a) - u32(b)); let ov = ((a ^ b) & (a ^ d)) < 0; return select(d, select(2147483647, (-2147483647 - 1), a < 0), ov); }`,
    `fn hills_smul32(a: i32, b: i32) -> i32 { if (a == 0 || b == 0) { return 0; } let imin = -2147483647 - 1; if (a == imin || b == imin) { let o = select(a, b, a == imin); if (o == 1) { return imin; } return select(imin, 2147483647, o < 0); } let ua = select(a, -a, a < 0); let ub = select(b, -b, b < 0); if (ua > 2147483647 / ub) { return select(2147483647, imin, (a < 0) != (b < 0)); } return i32(u32(a) * u32(b)); }`,
    `fn hills_mul64_hi(a: i32, b: i32) -> i32 { let ua = u32(a); let ub = u32(b); let p0 = (ua & 65535u) * (ub & 65535u); let m1 = (ua >> 16u) * (ub & 65535u) + (p0 >> 16u); let m2 = (ua & 65535u) * (ub >> 16u) + (m1 & 65535u); var hi = (ua >> 16u) * (ub >> 16u) + (m1 >> 16u) + (m2 >> 16u); if (a < 0) { hi = hi - ub; } if (b < 0) { hi = hi - ua; } return i32(hi); }`,
    `fn hills_mul64_lo(a: i32, b: i32) -> u32 { let ua = u32(a); let ub = u32(b); let p0 = (ua & 65535u) * (ub & 65535u); let m1 = (ua >> 16u) * (ub & 65535u) + (p0 >> 16u); let m2 = (ua & 65535u) * (ub >> 16u) + (m1 & 65535u); return ((m2 & 65535u) << 16u) | (p0 & 65535u); }`,
    `fn hills_mul_cmp(a: i32, b: i32, c: i32, d: i32) -> i32 { let hl = hills_mul64_hi(a, b); let hr = hills_mul64_hi(c, d); if (hl != hr) { return select(-1, 1, hl > hr); } let ll = hills_mul64_lo(a, b); let lr = hills_mul64_lo(c, d); if (ll != lr) { return select(-1, 1, ll > lr); } return 0; }`,
    `fn hills_ct_select(c: i32, t: i32, f: i32) -> i32 { return select(f, t, c != 0); }`,
    `fn hills_abs(x: i32) -> i32 { return select(select(x, -x, x < 0), 2147483647, x == (-2147483647 - 1)); }`,
    `fn hills_sdot4_i8(a: i32, b: i32, acc: i32) -> i32 {`,
    `  let ua = u32(a); let ub = u32(b); var d: i32 = 0;`,
    `  for (var k: u32 = 0u; k < 4u; k = k + 1u) {`,
    `    let ra = i32((ua >> (k * 8u)) & 255u); let rb = i32((ub >> (k * 8u)) & 255u);`,
    `    let la = select(ra, ra - 256, ra >= 128); let lb = select(rb, rb - 256, rb >= 128);`,
    `    d = d + la * lb;`,
    `  }`,
    `  return hills_sadd32(acc, d);`,
    `}`,
    `fn hills_qsqrt16(x: i32) -> i32 {`,
    `  if (x <= 0) { return 0; }`,
    `  let ux = u32(x); var rem: u32 = 0u; var root: u32 = 0u;`,
    `  for (var step: u32 = 0u; step < 24u; step = step + 1u) {`,
    `    let k: u32 = 23u - step;`,
    `    var b2: u32 = 0u;`,
    `    if (k >= 8u) { b2 = (ux >> ((k - 8u) * 2u)) & 3u; }`,
    `    rem = (rem << 2u) | b2;`,
    `    let cand: u32 = (root << 2u) | 1u;`,
    `    if (rem >= cand) { rem = rem - cand; root = (root << 1u) | 1u; }`,
    `    else { root = root << 1u; }`,
    `  }`,
    `  return i32(root);`,
    `}`,
    `fn hills_qmul16(a: i32, b: i32) -> i32 {`,
    `  return i32((u32(hills_mul64_hi(a, b)) << 16u) | (hills_mul64_lo(a, b) >> 16u));`,
    `}`,
    `fn hills_sqmul16(a: i32, b: i32) -> i32 {`,
    `  let hi = hills_mul64_hi(a, b);`,
    `  if (hi > 32767) { return 2147483647; }`,
    `  if (hi < -32768) { return (-2147483647 - 1); }`,
    `  return hills_qmul16(a, b);`,
    `}`,
    `fn hills_qmul16_rne(a: i32, b: i32) -> i32 {`,
    `  let hi = hills_mul64_hi(a, b); let lo = hills_mul64_lo(a, b);`,
    `  if (hi > 32767) { return 2147483647; }`,
    `  if (hi < -32768) { return (-2147483647 - 1); }`,
    `  let q0 = i32((u32(hi) << 16u) | (lo >> 16u));`,
    `  let r = lo & 65535u;`,
    `  let inc = select(0, 1, r > 32768u || (r == 32768u && (u32(q0) & 1u) != 0u));`,
    `  if (q0 == 2147483647 && inc == 1) { return 2147483647; }`,
    `  return q0 + inc;`,
    `}`,
    `fn hills_sdiv32(a: i32, b: i32) -> i32 {`,
    `  let imin = -2147483647 - 1;`,
    `  if (b == 0) { return select(select(0, imin, a < 0), 2147483647, a > 0); }`,
    `  if (a == imin && b == -1) { return 2147483647; }`,
    `  return a / b;`,
    `}`,
    `fn hills_qdiv16(a: i32, b: i32) -> i32 {`,
    `  let imin = -2147483647 - 1;`,
    `  if (b == 0) { return select(select(0, imin, a < 0), 2147483647, a > 0); }`,
    `  if (a == 0) { return 0; }`,
    `  let neg = (a < 0) != (b < 0);`,
    `  let ua: u32 = select(u32(a), 0u - u32(a), a < 0);`,
    `  let ub: u32 = select(u32(b), 0u - u32(b), b < 0);`,
    `  var rem: u32 = 0u; var q_hi: u32 = 0u; var q_lo: u32 = 0u;`,
    `  for (var step: u32 = 0u; step < 48u; step = step + 1u) {`,
    `    let bp: u32 = 47u - step;`,
    `    var bit: u32 = 0u;`,
    `    if (bp >= 16u) { bit = (ua >> (bp - 16u)) & 1u; }`,
    `    rem = (rem << 1u) | bit;`,
    `    if (rem >= ub) {`,
    `      rem = rem - ub;`,
    `      if (bp >= 32u) { q_hi = q_hi | (1u << (bp - 32u)); }`,
    `      else { q_lo = q_lo | (1u << bp); }`,
    `    }`,
    `  }`,
    `  if (q_hi != 0u) { return select(2147483647, imin, neg); }`,
    `  if (!neg && q_lo >= 2147483647u) { return 2147483647; }`,
    `  if (neg && q_lo >= 2147483648u) { return imin; }`,
    `  return select(i32(q_lo), -i32(q_lo), neg);`,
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
    ...(irUsesMemory(ir) ? [`  var _mem: array<i32, ${ir.mem_words || DEFAULT_MEM_WORDS}>;`] : []),
    ...locals.map((l) => `  var ${l}: i32 = 0;`),
    ...emitB(ir.body, "  "),
    `}`,
  ].join("\n") + "\n";
}

/** Backend 7: Game Engine `Luau` (`.luau`) */
export function emitLuau(rawIr) {
  const ir = sanitizeIrForTargetCodegen(rawIr);
  const mask = (ir.mem_words || DEFAULT_MEM_WORDS) - 1;
  const locals = collectAllLocals(ir);
  const emitE = (e) => {
    if (e.op === "const") return `(${e.val})`;
    if (e.op === "var") return e.name;
    if (e.op === "bin") {
      const a = emitE(e.a), b = emitE(e.b);
      if (e.fn === "+") return `_i32(${a} + ${b})`;
      if (e.fn === "-") return `_i32(${a} - ${b})`;
      if (e.fn === "*") return `_imul(${a}, ${b})`;
      if (e.fn === "/") return `_sdiv(${a}, ${b})`;
      if (e.fn === "%") return `_srem(${a}, ${b})`;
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
    if (e.op === "call") {
      const args = e.args.map(emitE);
      if (e.fn === "mem_load") return `(_mem[bit32.band(${args[0]}, ${mask}) + 1] or 0)`;
      return `_${e.fn}(${args.join(", ")})`;
    }
    throw new Error(`HILLS_LUAU_ERR: ${e.op}`);
  };
  const emitB = (stmts, pad) => {
    const out = [];
    for (const s of stmts) {
      if (s.type === "let" || s.type === "assign") out.push(`${pad}${s.name} = ${emitE(s.expr)}`);
      else if (s.type === "mem_store") out.push(`${pad}_mem[bit32.band(${emitE(s.idx)}, ${mask}) + 1] = ${emitE(s.val)}`);
      else if (s.type === "for") {
        out.push(`${pad}for __it = ${s.start}, ${s.end - 1} do ${s.iv} = __it`);
        out.push(...emitB(s.body, pad + "  "));
        out.push(`${pad}end`);
      } else if (s.type === "if") {
        out.push(`${pad}if ${emitE(s.cond)} ~= 0 then`);
        out.push(...emitB(s.thenBody, pad + "  "));
        if (s.elseBody.length) {
          out.push(`${pad}else`);
          out.push(...emitB(s.elseBody, pad + "  "));
        }
        out.push(`${pad}end`);
      } else if (s.type === "return") out.push(`${pad}return ${emitE(s.expr)}`);
    }
    return out;
  };
  return [
    `-- Generated by HILLS v3.0 Narrow-Waist Compiler (Roblox Luau Target)`,
    `local function _i32(x: number): number local u = bit32.band(x, 0xFFFFFFFF) return if u >= 0x80000000 then u - 0x100000000 else u end`,
    `local function _clamp(x: number, lo: number, hi: number): number return if x < lo then lo elseif x > hi then hi else x end`,
    `local function _sadd32(a: number, b: number): number local s = a + b return if s > 2147483647 then 2147483647 elseif s < -2147483648 then -2147483648 else s end`,
    `local function _ssub32(a: number, b: number): number local s = a - b return if s > 2147483647 then 2147483647 elseif s < -2147483648 then -2147483648 else s end`,
    `local function _ct_select(c: number, t: number, f: number): number return if c ~= 0 then t else f end`,
    `local function _imul(a: number, b: number): number local ua, ub = bit32.band(a, 0xFFFFFFFF), bit32.band(b, 0xFFFFFFFF) local al, ah, bl, bh = bit32.band(ua, 0xFFFF), bit32.rshift(ua, 16), bit32.band(ub, 0xFFFF), bit32.rshift(ub, 16) return _i32(bit32.lshift(bit32.band(ah * bl + al * bh, 0xFFFF), 16) + al * bl) end`,
    `local function _sdiv(a: number, b: number): number if b == 0 then return 0 end if a == -2147483648 and b == -1 then return -2147483648 end local q = a / b return if q < 0 then math.ceil(q) else math.floor(q) end`,
    `local function _srem(a: number, b: number): number if b == 0 or (a == -2147483648 and b == -1) then return 0 end return _i32(a - _sdiv(a, b) * b) end`,
    `local function _abs(x: number): number return if x == -2147483648 then 2147483647 elseif x < 0 then -x else x end`,
    `local function _smul32(a: number, b: number): number local p = a * b return if p > 2147483647 then 2147483647 elseif p < -2147483648 then -2147483648 else _imul(a, b) end`,
    `local function _mul64(a: number, b: number): (number, number) local ua, ub = bit32.band(a, 0xFFFFFFFF), bit32.band(b, 0xFFFFFFFF) local a0, a1, b0, b1 = bit32.band(ua, 0xFFFF), bit32.rshift(ua, 16), bit32.band(ub, 0xFFFF), bit32.rshift(ub, 16) local p0 = a0 * b0 local m1 = a1 * b0 + math.floor(p0 / 65536) local m2 = a0 * b1 + (m1 % 65536) local lo = (m2 % 65536) * 65536 + (p0 % 65536) local hi = (a1 * b1 + math.floor(m1 / 65536) + math.floor(m2 / 65536) - (if a < 0 then ub else 0) - (if b < 0 then ua else 0)) % 4294967296 return _i32(hi), lo end`,
    `local function _mul_cmp(a: number, b: number, c: number, d: number): number local hl, ll = _mul64(a, b) local hr, lr = _mul64(c, d) return if hl ~= hr then (if hl > hr then 1 else -1) elseif ll ~= lr then (if ll > lr then 1 else -1) else 0 end`,
    `local function _qmul16(a: number, b: number): number local hl, ll = _mul64(a, b) return _i32(bit32.bor(bit32.lshift(bit32.band(hl, 0xFFFF), 16), bit32.rshift(ll, 16))) end`,
    `local function _sqmul16(a: number, b: number): number local hl, ll = _mul64(a, b) return if hl > 32767 then 2147483647 elseif hl < -32768 then -2147483648 else _i32(bit32.bor(bit32.lshift(bit32.band(hl, 0xFFFF), 16), bit32.rshift(ll, 16))) end`,
    `local function _qmul16_rne(a: number, b: number): number local hl, ll = _mul64(a, b) if hl > 32767 then return 2147483647 elseif hl < -32768 then return -2147483648 end local q0 = _i32(bit32.bor(bit32.lshift(bit32.band(hl, 0xFFFF), 16), bit32.rshift(ll, 16))) local r = bit32.band(ll, 0xFFFF) local inc = if (r > 32768 or (r == 32768 and bit32.band(q0, 1) ~= 0)) then 1 else 0 return if (q0 == 2147483647 and inc == 1) then 2147483647 else _i32(q0 + inc) end`,
    `local function _sdiv32(a: number, b: number): number if b == 0 then return if a > 0 then 2147483647 elseif a < 0 then -2147483648 else 0 end if a == -2147483648 and b == -1 then return 2147483647 end local q = a / b return if q < 0 then math.ceil(q) else math.floor(q) end`,
    `local function _qdiv16(a: number, b: number): number if b == 0 then return if a > 0 then 2147483647 elseif a < 0 then -2147483648 else 0 end local raw = (a * 65536) / b local q = if raw < 0 then math.ceil(raw) else math.floor(raw) return if q > 2147483647 then 2147483647 elseif q < -2147483648 then -2147483648 else q end`,
    `local function _tdot8(m: number, lo: number, hi: number): number local acc = 0 local um = bit32.band(m, 0xFFFFFFFF) for k = 0, 7 do local w = if k < 4 then bit32.band(lo, 0xFFFFFFFF) else bit32.band(hi, 0xFFFFFFFF) local raw = bit32.band(bit32.rshift(w, (k % 4) * 8), 0xFF) local x = if raw >= 128 then raw - 256 else raw local p, n = bit32.band(bit32.rshift(um, k), 1), bit32.band(bit32.rshift(um, k + 8), 1) if bit32.bxor(p, n) == 1 then acc = _i32(acc + (if n == 1 then -x else x)) end end return acc end`,
    `local function _sdot4_i8(a: number, b: number, acc: number): number local ua, ub = bit32.band(a, 0xFFFFFFFF), bit32.band(b, 0xFFFFFFFF) local d = 0 for k = 0, 3 do local ra, rb = bit32.band(bit32.rshift(ua, k * 8), 0xFF), bit32.band(bit32.rshift(ub, k * 8), 0xFF) local la = if ra >= 128 then ra - 256 else ra local lb = if rb >= 128 then rb - 256 else rb d += la * lb end return _sadd32(acc, d) end`,
    `local function _qsqrt16(x: number): number if x <= 0 then return 0 end local ux = bit32.band(x, 0xFFFFFFFF) local rem, root = 0, 0 for k = 23, 0, -1 do local b2 = if k >= 8 then bit32.band(bit32.rshift(ux, (k - 8) * 2), 3) else 0 rem = bit32.bor(bit32.lshift(rem, 2), b2) local cand = bit32.bor(bit32.lshift(root, 2), 1) if rem >= cand then rem -= cand root = bit32.bor(bit32.lshift(root, 1), 1) else root = bit32.lshift(root, 1) end end return _i32(root) end`,
    `local function ${ir.name}(${ir.params.map((p) => `${p}: number`).join(", ")}): number`,
    ...(irUsesMemory(ir) ? [`  local _mem = table.create(${ir.mem_words || DEFAULT_MEM_WORDS}, 0)`] : []),
    ...locals.map((l) => `  local ${l} = 0`),
    ...emitB(ir.body, "  "),
    `end`,
    `return { ${ir.name} = ${ir.name} }`,
  ].join("\n") + "\n";
}

/**
 * Backend 8: Synthesizable Single-Cycle (`PIPELINE_II = 1`) Verilog-2005 RTL (`.v`)
 * Symbolically unrolls bounded `for` loops, muxes `if/else` state updates, and lowers
 * masked `mem_store` / `mem_load` into deterministic combinational SSA wires!
 */
export function emitVerilog2005(rawIr) {
  const ir = sanitizeIrForTargetCodegen(rawIr);
  let uid = 0;
  const mask = (ir.mem_words || DEFAULT_MEM_WORDS) - 1;
  const decls = [];
  const env = new Map();
  for (const p of ir.params) env.set(p, p);
  // Sparse functional memory representation: list of { idxWire, valWire } writes!
  let memWrites = [];

  const newWire = (rhs) => {
    const w = `__w_${uid++}`;
    decls.push(`  wire signed [31:0] ${w} = ${rhs};`);
    return w;
  };

  const emitE = (e, curEnv, curMem) => {
    if (e.op === "const") return e.val === -2147483648 ? `$signed(32'h80000000)` : (e.val < 0 ? `-32'sd${Math.abs(e.val)}` : `32'sd${e.val}`);
    if (e.op === "var") return curEnv.get(e.name) ?? "32'sd0";
    if (e.op === "bin") {
      const a = emitE(e.a, curEnv, curMem), b = emitE(e.b, curEnv, curMem);
      if (["+", "-", "*", "&", "|", "^"].includes(e.fn)) return newWire(`$signed(${a} ${e.fn} ${b})`);
      if (e.fn === "/") return newWire(`((${b} == 32'sd0) ? 32'sd0 : (((${a} == $signed(32'h80000000)) && (${b} == -32'sd1)) ? $signed(32'h80000000) : $signed($signed(${a}) / $signed(${b}))))`);
      if (e.fn === "%") return newWire(`(((${b} == 32'sd0) || ((${a} == $signed(32'h80000000)) && (${b} == -32'sd1))) ? 32'sd0 : $signed($signed(${a}) % $signed(${b})))`);
      if (e.fn === "<<") return newWire(`$signed(${a} << (${b} & 32'sd31))`);
      if (e.fn === ">>") return newWire(`$signed($signed(${a}) >>> (${b} & 32'sd31))`);
      if (e.fn === ">>>") return newWire(`$signed($unsigned(${a}) >> (${b} & 32'sd31))`);
      if (["==", "!=", "<", "<=", ">", ">="].includes(e.fn)) return newWire(`($signed(${a}) ${e.fn} $signed(${b}) ? 32'sd1 : 32'sd0)`);
    }
    if (e.op === "call") {
      const args = e.args.map((x) => emitE(x, curEnv, curMem));
      if (e.fn === "mem_load") {
        const idxW = newWire(`(${args[0]} & 32'sd${mask})`);
        let val = "32'sd0";
        for (const wr of curMem) {
          val = newWire(`((${idxW} == ${wr.idxWire}) ? ${wr.valWire} : ${val})`);
        }
        return val;
      }
      if (e.fn === "qmul16") {
        const id = uid++;
        decls.push(`  wire signed [31:0] __qm${id}_a = ${args[0]}, __qm${id}_b = ${args[1]};`);
        decls.push(`  wire signed [63:0] __qm${id}_f = $signed({{32{__qm${id}_a[31]}}, __qm${id}_a}) * $signed({{32{__qm${id}_b[31]}}, __qm${id}_b});`);
        return newWire(`__qm${id}_f[47:16]`);
      }
      if (e.fn === "sqmul16") {
        const id = uid++;
        decls.push(`  wire signed [31:0] __sqm${id}_a = ${args[0]}, __sqm${id}_b = ${args[1]};`);
        decls.push(`  wire signed [63:0] __sqm${id}_f = $signed({{32{__sqm${id}_a[31]}}, __sqm${id}_a}) * $signed({{32{__sqm${id}_b[31]}}, __sqm${id}_b});`);
        decls.push(`  wire signed [47:0] __sqm${id}_q = $signed(__sqm${id}_f[63:16]);`);
        return newWire(`(__sqm${id}_q > 48'sd2147483647) ? 32'sd2147483647 : ((__sqm${id}_q < -48'sd2147483648) ? $signed(32'h80000000) : __sqm${id}_q[31:0])`);
      }
      if (e.fn === "qmul16_rne") {
        const id = uid++;
        decls.push(`  wire signed [31:0] __qr${id}_a = ${args[0]}, __qr${id}_b = ${args[1]};`);
        decls.push(`  wire signed [63:0] __qr${id}_f = $signed({{32{__qr${id}_a[31]}}, __qr${id}_a}) * $signed({{32{__qr${id}_b[31]}}, __qr${id}_b});`);
        decls.push(`  wire signed [47:0] __qr${id}_q0 = $signed(__qr${id}_f[63:16]);`);
        decls.push(`  wire [15:0] __qr${id}_r = __qr${id}_f[15:0];`);
        decls.push(`  wire __qr${id}_inc = (__qr${id}_r > 16'd32768) || ((__qr${id}_r == 16'd32768) && __qr${id}_q0[0]);`);
        decls.push(`  wire signed [48:0] __qr${id}_q = $signed({__qr${id}_q0[47], __qr${id}_q0}) + (__qr${id}_inc ? 49'sd1 : 49'sd0);`);
        return newWire(`(__qr${id}_q > 49'sd2147483647) ? 32'sd2147483647 : ((__qr${id}_q < -49'sd2147483648) ? $signed(32'h80000000) : __qr${id}_q[31:0])`);
      }
      if (e.fn === "sdiv32") {
        const id = uid++;
        decls.push(`  wire signed [31:0] __sd${id}_a = ${args[0]}, __sd${id}_b = ${args[1]};`);
        return newWire(`(__sd${id}_b == 32'sd0) ? (($signed(__sd${id}_a) > 32'sd0) ? 32'sd2147483647 : (($signed(__sd${id}_a) < 32'sd0) ? $signed(32'h80000000) : 32'sd0)) : (((__sd${id}_a == $signed(32'h80000000)) && (__sd${id}_b == -32'sd1)) ? 32'sd2147483647 : $signed($signed(__sd${id}_a) / $signed(__sd${id}_b)))`);
      }
      if (e.fn === "qdiv16") {
        const id = uid++;
        decls.push(`  wire signed [31:0] __qd${id}_a = ${args[0]}, __qd${id}_b = ${args[1]};`);
        decls.push(`  wire signed [63:0] __qd${id}_n = $signed({{16{__qd${id}_a[31]}}, __qd${id}_a, 16'b0});`);
        decls.push(`  wire signed [63:0] __qd${id}_d = (__qd${id}_b == 32'sd0) ? 64'sd1 : $signed({{32{__qd${id}_b[31]}}, __qd${id}_b});`);
        decls.push(`  wire signed [63:0] __qd${id}_q = $signed(__qd${id}_n) / $signed(__qd${id}_d);`);
        return newWire(`(__qd${id}_b == 32'sd0) ? (($signed(__qd${id}_a) > 32'sd0) ? 32'sd2147483647 : (($signed(__qd${id}_a) < 32'sd0) ? $signed(32'h80000000) : 32'sd0)) : ((__qd${id}_q > 64'sd2147483647) ? 32'sd2147483647 : ((__qd${id}_q < -64'sd2147483648) ? $signed(32'h80000000) : __qd${id}_q[31:0]))`);
      }
      if (e.fn === "sadd32") {
        const id = uid++;
        decls.push(`  wire signed [31:0] __sa${id}_a = ${args[0]}, __sa${id}_b = ${args[1]};`);
        decls.push(`  wire signed [32:0] __sa${id}_s = $signed({__sa${id}_a[31], __sa${id}_a}) + $signed({__sa${id}_b[31], __sa${id}_b});`);
        return newWire(`(__sa${id}_s > 33'sd2147483647) ? 32'sd2147483647 : ((__sa${id}_s < -33'sd2147483648) ? $signed(32'h80000000) : __sa${id}_s[31:0])`);
      }
      if (e.fn === "ssub32") {
        const id = uid++;
        decls.push(`  wire signed [31:0] __ss${id}_a = ${args[0]}, __ss${id}_b = ${args[1]};`);
        decls.push(`  wire signed [32:0] __ss${id}_s = $signed({__ss${id}_a[31], __ss${id}_a}) - $signed({__ss${id}_b[31], __ss${id}_b});`);
        return newWire(`(__ss${id}_s > 33'sd2147483647) ? 32'sd2147483647 : ((__ss${id}_s < -33'sd2147483648) ? $signed(32'h80000000) : __ss${id}_s[31:0])`);
      }
      if (e.fn === "smul32") {
        const id = uid++;
        decls.push(`  wire signed [31:0] __sm${id}_a = ${args[0]}, __sm${id}_b = ${args[1]};`);
        decls.push(`  wire signed [63:0] __sm${id}_p = $signed({{32{__sm${id}_a[31]}}, __sm${id}_a}) * $signed({{32{__sm${id}_b[31]}}, __sm${id}_b});`);
        return newWire(`(__sm${id}_p > 64'sd2147483647) ? 32'sd2147483647 : ((__sm${id}_p < -64'sd2147483648) ? $signed(32'h80000000) : __sm${id}_p[31:0])`);
      }
      if (e.fn === "mul_cmp") {
        const id = uid++;
        decls.push(`  wire signed [31:0] __mc${id}_a = ${args[0]}, __mc${id}_b = ${args[1]}, __mc${id}_c = ${args[2]}, __mc${id}_d = ${args[3]};`);
        decls.push(`  wire signed [63:0] __mc${id}_l = $signed({{32{__mc${id}_a[31]}}, __mc${id}_a}) * $signed({{32{__mc${id}_b[31]}}, __mc${id}_b});`);
        decls.push(`  wire signed [63:0] __mc${id}_r = $signed({{32{__mc${id}_c[31]}}, __mc${id}_c}) * $signed({{32{__mc${id}_d[31]}}, __mc${id}_d});`);
        return newWire(`(__mc${id}_l > __mc${id}_r) ? 32'sd1 : ((__mc${id}_l < __mc${id}_r) ? -32'sd1 : 32'sd0)`);
      }
      if (e.fn === "clamp") {
        const id = uid++;
        decls.push(`  wire signed [31:0] __cl${id}_x = ${args[0]}, __cl${id}_lo = ${args[1]}, __cl${id}_hi = ${args[2]};`);
        return newWire(`($signed(__cl${id}_x) < $signed(__cl${id}_lo)) ? __cl${id}_lo : (($signed(__cl${id}_x) > $signed(__cl${id}_hi)) ? __cl${id}_hi : __cl${id}_x)`);
      }
      if (e.fn === "ct_select") return newWire(`((${args[0]} != 32'sd0) ? ${args[1]} : ${args[2]})`);
      if (e.fn === "abs") return newWire(`((${args[0]} == $signed(32'h80000000)) ? 32'sd2147483647 : (($signed(${args[0]}) < 32'sd0) ? $signed(-${args[0]}) : ${args[0]}))`);
      if (e.fn === "sdot4_i8") {
        const id = uid++;
        const w = `__sd4_${id}`;
        decls.push(`  wire [31:0] ${w}_a = ${args[0]}, ${w}_b = ${args[1]};`);
        decls.push(`  wire signed [31:0] ${w}_acc = ${args[2]};`);
        for (let k = 0; k < 4; k++) {
          const hi = k * 8 + 7, lo = k * 8;
          decls.push(`  wire signed [15:0] ${w}_p${k} = $signed(${w}_a[${hi}:${lo}]) * $signed(${w}_b[${hi}:${lo}]);`);
        }
        decls.push(`  wire signed [17:0] ${w}_d = $signed({{2{${w}_p0[15]}}, ${w}_p0}) + $signed({{2{${w}_p1[15]}}, ${w}_p1}) + $signed({{2{${w}_p2[15]}}, ${w}_p2}) + $signed({{2{${w}_p3[15]}}, ${w}_p3});`);
        decls.push(`  wire signed [32:0] ${w}_s = $signed({${w}_acc[31], ${w}_acc}) + $signed({{15{${w}_d[17]}}, ${w}_d});`);
        return newWire(`(${w}_s > 33'sd2147483647) ? 32'sd2147483647 : ((${w}_s < -33'sd2147483648) ? $signed(32'h80000000) : ${w}_s[31:0])`);
      }
      if (e.fn === "qsqrt16") {
        const id = uid++;
        const w = `__qsq_${id}`;
        decls.push(`  wire signed [31:0] ${w}_x = ${args[0]};`);
        decls.push(`  wire [31:0] ${w}_ux = ${w}_x;`);
        let prevRem = "32'd0", prevRoot = "32'd0";
        for (let k = 23; k >= 0; k--) {
          const b2 = k >= 8 ? `((${w}_ux >> ${(k - 8) * 2}) & 32'd3)` : `32'd0`;
          const rSh = `${w}_rsh_${k}`, cand = `${w}_cnd_${k}`, ge = `${w}_ge_${k}`, nRem = `${w}_rem_${k}`, nRoot = `${w}_rt_${k}`;
          decls.push(`  wire [31:0] ${rSh} = (${prevRem} << 2) | ${b2};`);
          decls.push(`  wire [31:0] ${cand} = (${prevRoot} << 2) | 32'd1;`);
          decls.push(`  wire ${ge} = (${rSh} >= ${cand});`);
          decls.push(`  wire [31:0] ${nRem} = ${ge} ? (${rSh} - ${cand}) : ${rSh};`);
          decls.push(`  wire [31:0] ${nRoot} = ${ge} ? ((${prevRoot} << 1) | 32'd1) : (${prevRoot} << 1);`);
          prevRem = nRem;
          prevRoot = nRoot;
        }
        return newWire(`($signed(${w}_x) <= 32'sd0) ? 32'sd0 : $signed(${prevRoot})`);
      }
      if (e.fn === "tdot8") {
        const id = uid++;
        const w = `__td${id}`;
        decls.push(`  wire [31:0] ${w}_am = ${args[0]}, ${w}_alo = ${args[1]}, ${w}_ahi = ${args[2]};`);
        decls.push(`  wire [15:0] ${w}_m = ${w}_am[15:0];`);
        decls.push(`  wire [63:0] ${w}_bus = {${w}_ahi, ${w}_alo};`);
        for (let k = 0; k < 8; k++) {
          const hi = k * 8 + 7, lo = k * 8;
          decls.push(`  wire ${w}_act${k} = ${w}_m[${k}] ^ ${w}_m[${k + 8}];`);
          decls.push(`  wire signed [7:0] ${w}_x${k} = ${w}_act${k} ? $signed(${w}_bus[${hi}:${lo}]) : 8'sd0;`);
          decls.push(`  wire signed [11:0] ${w}_t${k} = (${w}_m[${k + 8}] && ${w}_act${k}) ? -$signed({{4{${w}_x${k}[7]}}, ${w}_x${k}}) : $signed({{4{${w}_x${k}[7]}}, ${w}_x${k}});`);
        }
        decls.push(`  wire signed [11:0] ${w}_s = ${w}_t0 + ${w}_t1 + ${w}_t2 + ${w}_t3 + ${w}_t4 + ${w}_t5 + ${w}_t6 + ${w}_t7;`);
        return newWire(`{{20{${w}_s[11]}}, ${w}_s}`);
      }
      throw new Error(`HILLS_VERILOG_ERR: unsupported call ${e.fn}`);
    }
    throw new Error(`HILLS_VERILOG_ERR: ${e.op}`);
  };

  let retWire = "32'sd0";
  function execBlock(stmts, curEnv, curMem) {
    let eMap = new Map(curEnv);
    let mList = [...curMem];
    for (const s of stmts) {
      if (s.type === "let" || s.type === "assign") {
        const w = emitE(s.expr, eMap, mList);
        eMap.set(s.name, w);
      } else if (s.type === "mem_store") {
        const iw = newWire(`(${emitE(s.idx, eMap, mList)} & 32'sd${mask})`);
        const vw = emitE(s.val, eMap, mList);
        mList.push({ idxWire: iw, valWire: vw });
      } else if (s.type === "for") {
        for (let it = s.start; it < s.end; it++) {
          eMap.set(s.iv, it < 0 ? `-32'sd${Math.abs(it)}` : `32'sd${it}`);
          const sub = execBlock(s.body, eMap, mList);
          eMap = sub.eMap;
          mList = sub.mList;
        }
      } else if (s.type === "if") {
        const cWire = emitE(s.cond, eMap, mList);
        const tRes = execBlock(s.thenBody, eMap, mList);
        const fRes = execBlock(s.elseBody, eMap, mList);
        const keys = new Set([...tRes.eMap.keys(), ...fRes.eMap.keys()]);
        const merged = new Map();
        for (const k of keys) {
          const tv = tRes.eMap.get(k) ?? eMap.get(k) ?? "32'sd0";
          const fv = fRes.eMap.get(k) ?? eMap.get(k) ?? "32'sd0";
          merged.set(k, tv === fv ? tv : newWire(`((${cWire} != 32'sd0) ? ${tv} : ${fv})`));
        }
        eMap = merged;
        // Merge memory writes conditionally
        const baseLen = mList.length;
        const mergedMem = [...mList];
        for (let i = baseLen; i < tRes.mList.length; i++) {
          const wr = tRes.mList[i];
          const prevVal = emitE({ op: "call", fn: "mem_load", args: [{ op: "var", name: "__tmp_idx" }] }, new Map([["__tmp_idx", wr.idxWire]]), mergedMem);
          mergedMem.push({ idxWire: wr.idxWire, valWire: newWire(`((${cWire} != 32'sd0) ? ${wr.valWire} : ${prevVal})`) });
        }
        for (let i = baseLen; i < fRes.mList.length; i++) {
          const wr = fRes.mList[i];
          const prevVal = emitE({ op: "call", fn: "mem_load", args: [{ op: "var", name: "__tmp_idx" }] }, new Map([["__tmp_idx", wr.idxWire]]), mergedMem);
          mergedMem.push({ idxWire: wr.idxWire, valWire: newWire(`((${cWire} == 32'sd0) ? ${wr.valWire} : ${prevVal})`) });
        }
        mList = mergedMem;
      } else if (s.type === "return") {
        retWire = emitE(s.expr, eMap, mList);
      }
    }
    return { eMap, mList };
  }

  execBlock(ir.body, env, memWrites);
  const ports = [...ir.params.map((p) => `  input  wire signed [31:0] ${p}`), `  output wire signed [31:0] out_o`];
  return [
    `// Generated by HILLS v3.0 Narrow-Waist Compiler (Synthesizable II=1 Loop-Unrolled Verilog-2005 RTL)`,
    `module ${ir.name} #(parameter PIPELINE_II = 1) (`,
    ports.join(",\n"),
    `);`,
    ...decls,
    `  assign out_o = ${retWire};`,
    `endmodule`,
  ].join("\n") + "\n";
}

// ---------------------------------------------------------------------------
// Backend 9: W3C WebAssembly 1.0 Binary Emitter (`.wasm` with Memory + Loops + If/Else!)
// ---------------------------------------------------------------------------
function uleb(v) {
  const out = [];
  do { let b = v & 0x7f; v >>>= 7; if (v !== 0) b |= 0x80; out.push(b); } while (v !== 0);
  return out;
}
function sleb32(v) {
  v |= 0;
  const out = [];
  let more = true;
  while (more) {
    let b = v & 0x7f; v >>= 7;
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
    let b = Number(v & 0x7fn); v >>= 7n;
    if ((v === 0n && (b & 0x40) === 0) || (v === -1n && (b & 0x40) !== 0)) more = false;
    else b |= 0x80;
    out.push(b);
  }
  return out;
}
function section(id, bytes) { return [id, ...uleb(bytes.length), ...bytes]; }

export function emitWasmBinary(ir) {
  const memWords = ir.mem_words || DEFAULT_MEM_WORDS;
  const mask = memWords - 1;
  const locals = collectAllLocals(ir);
  const localIndex = new Map();
  ir.params.forEach((p, idx) => localIndex.set(p, idx));
  locals.forEach((l, idx) => localIndex.set(l, ir.params.length + idx));

  // Fresh scratch locals per call site, so nested calls (e.g. clamp(x, clamp(...), hi)) never clobber each other.
  let nextTemp = ir.params.length + locals.length;
  const tmp = () => nextTemp++;
  const INT_MIN = -2147483648, INT_MAX = 2147483647;

  const code = [];
  // Dead Scratch-Arena Elimination: only zero-clear linear memory when the kernel actually uses mem_load / mem_store!
  if (irUsesMemory(ir)) {
    code.push(0x41, 0x00, 0x41, 0x00, 0x41, ...sleb32(memWords * 4), 0xfc, 0x0b, 0x00); // memory.fill 0
  }

  const emitE = (e) => {
    if (e.op === "const") { code.push(0x41, ...sleb32(e.val)); return; }
    if (e.op === "var") { code.push(0x20, ...uleb(localIndex.get(e.name))); return; }
    if (e.op === "bin") {
      emitE(e.a); emitE(e.b);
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
      if (e.fn === "/" || e.fn === "%") {
        // HILLS semantics: x / 0 = 0, x % 0 = 0, INT_MIN / -1 = INT_MIN, INT_MIN % -1 = 0 (never traps)
        const LB = tmp(), LA = tmp();
        code.push(0x21, ...uleb(LB), 0x21, ...uleb(LA));
        code.push(0x20, ...uleb(LB), 0x45, 0x04, 0x7f, 0x41, 0x00, 0x05); // if (b == 0) 0 else
        if (e.fn === "/") {
          code.push(0x20, ...uleb(LA), 0x41, ...sleb32(INT_MIN), 0x46, 0x20, ...uleb(LB), 0x41, ...sleb32(-1), 0x46, 0x71);
          code.push(0x04, 0x7f, 0x41, ...sleb32(INT_MIN), 0x05, 0x20, ...uleb(LA), 0x20, ...uleb(LB), 0x6d, 0x0b);
        } else {
          code.push(0x20, ...uleb(LA), 0x20, ...uleb(LB), 0x6f); // i32.rem_s: INT_MIN % -1 = 0 by spec
        }
        code.push(0x0b);
        return;
      }
      throw new Error(`HILLS_WASM_ERR: unsupported bin '${e.fn}'`);
    }
    if (e.op === "call") {
      if (e.fn === "mem_load") {
        // i32.load offset=0 align=2 from ((idx & mask) << 2)
        emitE(e.args[0]);
        code.push(0x41, ...sleb32(mask), 0x71, 0x41, 0x02, 0x74, 0x28, 0x02, 0x00);
        return;
      }
      if (e.fn === "qmul16") {
        emitE(e.args[0]); code.push(0xac); // i64.extend_i32_s
        emitE(e.args[1]); code.push(0xac);
        code.push(0x7e, 0x42, ...sleb64Big(16n), 0x87, 0xa7);
        return;
      }
      if (e.fn === "sqmul16") {
        const LA = tmp(), LB = tmp();
        emitE(e.args[0]); code.push(0x21, ...uleb(LA));
        emitE(e.args[1]); code.push(0x21, ...uleb(LB));
        code.push(0x20, ...uleb(LA), 0xac, 0x20, ...uleb(LB), 0xac, 0x7e, 0x42, ...sleb64Big(16n), 0x87, 0x42, ...sleb64Big(2147483647n), 0x55);
        code.push(0x04, 0x7f, 0x41, ...sleb32(2147483647), 0x05);
        code.push(0x20, ...uleb(LA), 0xac, 0x20, ...uleb(LB), 0xac, 0x7e, 0x42, ...sleb64Big(16n), 0x87, 0x42, ...sleb64Big(-2147483648n), 0x53);
        code.push(0x04, 0x7f, 0x41, ...sleb32(-2147483648), 0x05);
        code.push(0x20, ...uleb(LA), 0xac, 0x20, ...uleb(LB), 0xac, 0x7e, 0x42, ...sleb64Big(16n), 0x87, 0xa7);
        code.push(0x0b, 0x0b);
        return;
      }
      if (e.fn === "qmul16_rne") {
        const LA = tmp(), LB = tmp(), LR = tmp(), LINC = tmp();
        emitE(e.args[0]); code.push(0x21, ...uleb(LA));
        emitE(e.args[1]); code.push(0x21, ...uleb(LB));
        // LR = (LA * LB) & 65535 (low 16 bits of 32-bit product == low 16 bits of 64-bit product!)
        code.push(0x20, ...uleb(LA), 0x20, ...uleb(LB), 0x6c, 0x41, ...sleb32(65535), 0x71, 0x21, ...uleb(LR));
        // q0_lsb = (((LA:i64 * LB:i64) >> 16) as i32) & 1
        // LINC = (LR > 32768) | ((LR == 32768) & q0_lsb)
        code.push(0x20, ...uleb(LR), 0x41, ...sleb32(32768), 0x4a);
        code.push(0x20, ...uleb(LR), 0x41, ...sleb32(32768), 0x46);
        code.push(0x20, ...uleb(LA), 0xac, 0x20, ...uleb(LB), 0xac, 0x7e, 0x42, ...sleb64Big(16n), 0x87, 0xa7, 0x41, 0x01, 0x71, 0x71, 0x72, 0x21, ...uleb(LINC));
        // q64 = ((LA:i64 * LB:i64) >> 16) + extend_i32_u(LINC)
        code.push(0x20, ...uleb(LA), 0xac, 0x20, ...uleb(LB), 0xac, 0x7e, 0x42, ...sleb64Big(16n), 0x87, 0x20, ...uleb(LINC), 0xad, 0x7c, 0x42, ...sleb64Big(2147483647n), 0x55);
        code.push(0x04, 0x7f, 0x41, ...sleb32(2147483647), 0x05);
        code.push(0x20, ...uleb(LA), 0xac, 0x20, ...uleb(LB), 0xac, 0x7e, 0x42, ...sleb64Big(16n), 0x87, 0x20, ...uleb(LINC), 0xad, 0x7c, 0x42, ...sleb64Big(-2147483648n), 0x53);
        code.push(0x04, 0x7f, 0x41, ...sleb32(-2147483648), 0x05);
        code.push(0x20, ...uleb(LA), 0xac, 0x20, ...uleb(LB), 0xac, 0x7e, 0x42, ...sleb64Big(16n), 0x87, 0x20, ...uleb(LINC), 0xad, 0x7c, 0xa7);
        code.push(0x0b, 0x0b);
        return;
      }
      if (e.fn === "sdiv32") {
        const LA = tmp(), LB = tmp();
        emitE(e.args[0]); code.push(0x21, ...uleb(LA));
        emitE(e.args[1]); code.push(0x21, ...uleb(LB));
        code.push(0x20, ...uleb(LB), 0x45, 0x04, 0x7f); // if (b == 0)
        code.push(0x41, ...sleb32(2147483647), 0x41, ...sleb32(-2147483648), 0x41, 0x00, 0x20, ...uleb(LA), 0x41, 0x00, 0x48, 0x1b, 0x20, ...uleb(LA), 0x41, 0x00, 0x4a, 0x1b);
        code.push(0x05);
        code.push(0x20, ...uleb(LA), 0x41, ...sleb32(INT_MIN), 0x46, 0x20, ...uleb(LB), 0x41, ...sleb32(-1), 0x46, 0x71);
        code.push(0x04, 0x7f, 0x41, ...sleb32(2147483647), 0x05, 0x20, ...uleb(LA), 0x20, ...uleb(LB), 0x6d, 0x0b);
        code.push(0x0b);
        return;
      }
      if (e.fn === "qdiv16") {
        const LA = tmp(), LB = tmp();
        emitE(e.args[0]); code.push(0x21, ...uleb(LA));
        emitE(e.args[1]); code.push(0x21, ...uleb(LB));
        code.push(0x20, ...uleb(LB), 0x45, 0x04, 0x7f); // if (b == 0)
        code.push(0x41, ...sleb32(2147483647), 0x41, ...sleb32(-2147483648), 0x41, 0x00, 0x20, ...uleb(LA), 0x41, 0x00, 0x48, 0x1b, 0x20, ...uleb(LA), 0x41, 0x00, 0x4a, 0x1b);
        code.push(0x05);
        code.push(0x20, ...uleb(LA), 0xac, 0x42, ...sleb64Big(16n), 0x86, 0x20, ...uleb(LB), 0xac, 0x7f, 0x42, ...sleb64Big(2147483647n), 0x55);
        code.push(0x04, 0x7f, 0x41, ...sleb32(2147483647), 0x05);
        code.push(0x20, ...uleb(LA), 0xac, 0x42, ...sleb64Big(16n), 0x86, 0x20, ...uleb(LB), 0xac, 0x7f, 0x42, ...sleb64Big(-2147483648n), 0x53);
        code.push(0x04, 0x7f, 0x41, ...sleb32(-2147483648), 0x05);
        code.push(0x20, ...uleb(LA), 0xac, 0x42, ...sleb64Big(16n), 0x86, 0x20, ...uleb(LB), 0xac, 0x7f, 0xa7);
        code.push(0x0b, 0x0b, 0x0b);
        return;
      }
      if (e.fn === "abs") {
        const LX = tmp();
        emitE(e.args[0]); code.push(0x21, ...uleb(LX));
        code.push(0x41, ...sleb32(INT_MAX));
        code.push(0x41, 0x00, 0x20, ...uleb(LX), 0x6b, 0x20, ...uleb(LX), 0x20, ...uleb(LX), 0x41, 0x00, 0x48, 0x1b);
        code.push(0x20, ...uleb(LX), 0x41, ...sleb32(INT_MIN), 0x46, 0x1b);
        return;
      }
      if (e.fn === "sadd32" || e.fn === "ssub32" || e.fn === "smul32") {
        // 64-bit signed intermediate op clamped to [-2147483648, 2147483647]
        const op64 = e.fn === "sadd32" ? 0x7c : (e.fn === "ssub32" ? 0x7d : 0x7e);
        const op32 = e.fn === "sadd32" ? 0x6a : (e.fn === "ssub32" ? 0x6b : 0x6c);
        const L_X = tmp(), L_B = tmp();
        emitE(e.args[0]); code.push(0x21, ...uleb(L_X));
        emitE(e.args[1]); code.push(0x21, ...uleb(L_B));
        code.push(0x20, ...uleb(L_X), 0xac, 0x20, ...uleb(L_B), 0xac, op64, 0x42, ...sleb64Big(2147483647n), 0x55);
        code.push(0x04, 0x7f, 0x41, ...sleb32(2147483647), 0x05);
        code.push(0x20, ...uleb(L_X), 0xac, 0x20, ...uleb(L_B), 0xac, op64, 0x42, ...sleb64Big(-2147483648n), 0x53);
        code.push(0x04, 0x7f, 0x41, ...sleb32(-2147483648), 0x05);
        code.push(0x20, ...uleb(L_X), 0x20, ...uleb(L_B), op32);
        code.push(0x0b, 0x0b);
        return;
      }
      if (e.fn === "mul_cmp") {
        const LA = tmp(), LB = tmp(), LC = tmp(), LD = tmp();
        emitE(e.args[0]); code.push(0x21, ...uleb(LA));
        emitE(e.args[1]); code.push(0x21, ...uleb(LB));
        emitE(e.args[2]); code.push(0x21, ...uleb(LC));
        emitE(e.args[3]); code.push(0x21, ...uleb(LD));
        code.push(0x20, ...uleb(LA), 0xac, 0x20, ...uleb(LB), 0xac, 0x7e);
        code.push(0x20, ...uleb(LC), 0xac, 0x20, ...uleb(LD), 0xac, 0x7e, 0x55); // l > r
        code.push(0x04, 0x7f, 0x41, ...sleb32(1), 0x05);
        code.push(0x20, ...uleb(LA), 0xac, 0x20, ...uleb(LB), 0xac, 0x7e);
        code.push(0x20, ...uleb(LC), 0xac, 0x20, ...uleb(LD), 0xac, 0x7e, 0x53); // l < r
        code.push(0x04, 0x7f, 0x41, ...sleb32(-1), 0x05, 0x41, 0x00, 0x0b, 0x0b);
        return;
      }
      if (e.fn === "clamp") {
        const L_X = tmp(), L_B = tmp(), L_C = tmp();
        emitE(e.args[0]); code.push(0x21, ...uleb(L_X));
        emitE(e.args[1]); code.push(0x21, ...uleb(L_B));
        emitE(e.args[2]); code.push(0x21, ...uleb(L_C));
        code.push(0x20, ...uleb(L_B), 0x20, ...uleb(L_X), 0x20, ...uleb(L_X), 0x20, ...uleb(L_B), 0x48, 0x1b, 0x21, ...uleb(L_X));
        code.push(0x20, ...uleb(L_C), 0x20, ...uleb(L_X), 0x20, ...uleb(L_X), 0x20, ...uleb(L_C), 0x4a, 0x1b);
        return;
      }
      if (e.fn === "ct_select") {
        emitE(e.args[1]); emitE(e.args[2]); emitE(e.args[0]);
        code.push(0x41, 0x00, 0x47, 0x1b);
        return;
      }
      if (e.fn === "sdot4_i8") {
        const LA = tmp(), LB = tmp(), LACC = tmp(), LD = tmp();
        emitE(e.args[0]); code.push(0x21, ...uleb(LA));
        emitE(e.args[1]); code.push(0x21, ...uleb(LB));
        emitE(e.args[2]); code.push(0x21, ...uleb(LACC));
        code.push(0x41, 0x00, 0x21, ...uleb(LD));
        for (let k = 0; k < 4; k++) {
          const sh = k * 8;
          code.push(0x20, ...uleb(LA));
          if (sh > 0) code.push(0x41, ...sleb32(sh), 0x76);
          code.push(0x41, ...sleb32(24), 0x74, 0x41, ...sleb32(24), 0x75);
          code.push(0x20, ...uleb(LB));
          if (sh > 0) code.push(0x41, ...sleb32(sh), 0x76);
          code.push(0x41, ...sleb32(24), 0x74, 0x41, ...sleb32(24), 0x75);
          code.push(0x6c, 0x20, ...uleb(LD), 0x6a, 0x21, ...uleb(LD));
        }
        code.push(0x20, ...uleb(LACC), 0xac, 0x20, ...uleb(LD), 0xac, 0x7c, 0x42, ...sleb64Big(2147483647n), 0x55);
        code.push(0x04, 0x7f, 0x41, ...sleb32(2147483647), 0x05);
        code.push(0x20, ...uleb(LACC), 0xac, 0x20, ...uleb(LD), 0xac, 0x7c, 0x42, ...sleb64Big(-2147483648n), 0x53);
        code.push(0x04, 0x7f, 0x41, ...sleb32(-2147483648), 0x05);
        code.push(0x20, ...uleb(LACC), 0x20, ...uleb(LD), 0x6a);
        code.push(0x0b, 0x0b);
        return;
      }
      if (e.fn === "qsqrt16") {
        const LX = tmp(), LREM = tmp(), LROOT = tmp(), LK = tmp(), LB2 = tmp(), LCAND = tmp();
        emitE(e.args[0]); code.push(0x21, ...uleb(LX));
        code.push(0x20, ...uleb(LX), 0x41, 0x00, 0x4c, 0x04, 0x7f, 0x41, 0x00, 0x05);
        code.push(0x41, 0x00, 0x21, ...uleb(LREM), 0x41, 0x00, 0x21, ...uleb(LROOT), 0x41, ...sleb32(23), 0x21, ...uleb(LK));
        code.push(0x02, 0x40, 0x03, 0x40);
        code.push(0x20, ...uleb(LK), 0x41, 0x00, 0x48, 0x0d, 0x01);
        code.push(0x20, ...uleb(LK), 0x41, ...sleb32(8), 0x4e, 0x04, 0x7f);
        code.push(0x20, ...uleb(LX), 0x20, ...uleb(LK), 0x41, ...sleb32(8), 0x6b, 0x41, 0x01, 0x74, 0x76, 0x41, ...sleb32(3), 0x71);
        code.push(0x05, 0x41, 0x00, 0x0b, 0x21, ...uleb(LB2));
        code.push(0x20, ...uleb(LREM), 0x41, 0x02, 0x74, 0x20, ...uleb(LB2), 0x72, 0x21, ...uleb(LREM));
        code.push(0x20, ...uleb(LROOT), 0x41, 0x02, 0x74, 0x41, 0x01, 0x72, 0x21, ...uleb(LCAND));
        code.push(0x20, ...uleb(LREM), 0x20, ...uleb(LCAND), 0x4f, 0x04, 0x40);
        code.push(0x20, ...uleb(LREM), 0x20, ...uleb(LCAND), 0x6b, 0x21, ...uleb(LREM));
        code.push(0x20, ...uleb(LROOT), 0x41, 0x01, 0x74, 0x41, 0x01, 0x72, 0x21, ...uleb(LROOT));
        code.push(0x05);
        code.push(0x20, ...uleb(LROOT), 0x41, 0x01, 0x74, 0x21, ...uleb(LROOT));
        code.push(0x0b);
        code.push(0x20, ...uleb(LK), 0x41, 0x01, 0x6b, 0x21, ...uleb(LK), 0x0c, 0x00, 0x0b, 0x0b);
        code.push(0x20, ...uleb(LROOT), 0x0b);
        return;
      }
      if (e.fn === "tdot8") {
        const L_M = tmp(), L_LO = tmp(), L_HI = tmp(), L_ACC = tmp(), L_X = tmp(), L_B = tmp(), L_C = tmp();
        emitE(e.args[0]); code.push(0x21, ...uleb(L_M));
        emitE(e.args[1]); code.push(0x21, ...uleb(L_LO));
        emitE(e.args[2]); code.push(0x21, ...uleb(L_HI));
        code.push(0x41, 0x00, 0x21, ...uleb(L_ACC));
        for (let k = 0; k < 8; k++) {
          const wLoc = k < 4 ? L_LO : L_HI, sh = (k & 3) * 8;
          code.push(0x20, ...uleb(wLoc));
          if (sh > 0) code.push(0x41, ...sleb32(sh), 0x76);
          code.push(0x41, ...sleb32(24), 0x74, 0x41, ...sleb32(24), 0x75, 0x21, ...uleb(L_X));
          code.push(0x20, ...uleb(L_M), 0x41, ...sleb32(k), 0x76, 0x41, 0x01, 0x71, 0x21, ...uleb(L_B));
          code.push(0x20, ...uleb(L_M), 0x41, ...sleb32(k + 8), 0x76, 0x41, 0x01, 0x71, 0x21, ...uleb(L_C));
          code.push(0x41, 0x00, 0x20, ...uleb(L_X), 0x6b, 0x20, ...uleb(L_X), 0x20, ...uleb(L_C), 0x1b);
          code.push(0x41, 0x00, 0x20, ...uleb(L_B), 0x20, ...uleb(L_C), 0x73, 0x1b);
          code.push(0x20, ...uleb(L_ACC), 0x6a, 0x21, ...uleb(L_ACC));
        }
        code.push(0x20, ...uleb(L_ACC));
        return;
      }
      throw new Error(`HILLS_WASM_ERR: unsupported call '${e.fn}'`);
    }
  };

  const emitB = (stmts) => {
    for (const s of stmts) {
      if (s.type === "let" || s.type === "assign") {
        emitE(s.expr);
        code.push(0x21, ...uleb(localIndex.get(s.name)));
      } else if (s.type === "mem_store") {
        emitE(s.idx);
        code.push(0x41, ...sleb32(mask), 0x71, 0x41, 0x02, 0x74);
        emitE(s.val);
        code.push(0x36, 0x02, 0x00); // i32.store align=2 offset=0
      } else if (s.type === "for") {
        const ivLoc = localIndex.get(s.iv);
        code.push(0x41, ...sleb32(s.start), 0x21, ...uleb(ivLoc));
        code.push(0x02, 0x40); // block $exit
        code.push(0x03, 0x40); // loop $cont
        code.push(0x20, ...uleb(ivLoc), 0x41, ...sleb32(s.end), 0x4e); // iv >= end
        code.push(0x0d, 0x01); // br_if 1 ($exit)
        emitB(s.body);
        code.push(0x20, ...uleb(ivLoc), 0x41, 0x01, 0x6a, 0x21, ...uleb(ivLoc)); // iv = iv + 1
        code.push(0x0c, 0x00); // br 0 ($cont)
        code.push(0x0b, 0x0b); // end loop, end block
      } else if (s.type === "if") {
        emitE(s.cond);
        code.push(0x04, 0x40); // if (void)
        emitB(s.thenBody);
        if (s.elseBody.length) {
          code.push(0x05); // else
          emitB(s.elseBody);
        }
        code.push(0x0b); // end if
      } else if (s.type === "return") {
        emitE(s.expr);
        code.push(0x0f); // return
      }
    }
  };

  emitB(ir.body);
  code.push(0x41, 0x00, 0x0b); // fallback 0 + end

  const typeSec = section(1, [0x01, 0x60, ...uleb(ir.params.length), ...ir.params.map(() => 0x7f), 0x01, 0x7f]);
  const funcSec = section(3, [0x01, 0x00]);
  const memSec = section(5, [0x01, 0x00, 0x01]); // 1 page (64 KiB) linear memory
  const nameBytes = Array.from(Buffer.from(ir.name, "utf8"));
  const memNameBytes = Array.from(Buffer.from("memory", "utf8"));
  // Export BOTH the compiled kernel function (`0x00, 0x00`) AND zero-copy linear memory `"memory"` (`0x02, 0x00`)!
  const expSec = section(7, [
    0x02,
    ...uleb(nameBytes.length), ...nameBytes, 0x00, 0x00,
    ...uleb(memNameBytes.length), ...memNameBytes, 0x02, 0x00,
  ]);
  const numI32Locals = nextTemp - ir.params.length;
  const localsDecl = [0x01, ...uleb(numI32Locals), 0x7f];
  const fnBody = [...localsDecl, ...code];
  const codeSec = section(10, [0x01, ...uleb(fnBody.length), ...fnBody]);

  return new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, ...typeSec, ...funcSec, ...memSec, ...expSec, ...codeSec]);
}

/** Backend 10: Portable Overflow-Guarded Java 8-21+ / JVM Target (`.java`) */
export function emitJava(rawIr, className = "HillsKernel") {
  const ir = sanitizeIrForTargetCodegen(rawIr);
  const mask = (ir.mem_words || DEFAULT_MEM_WORDS) - 1;
  const locals = collectAllLocals(ir);
  const emitE = (e) => {
    if (e.op === "const") return e.val === -2147483648 ? "Integer.MIN_VALUE" : `(${e.val})`;
    if (e.op === "var") return e.name;
    if (e.op === "bin") {
      const a = emitE(e.a), b = emitE(e.b);
      // JLS 15.17.1 / 15.18.2 guarantees deterministic 32-bit two's-complement wrapping on int +, -, *
      if (["+", "-", "*"].includes(e.fn)) return `(${a} ${e.fn} ${b})`;
      if (e.fn === "/") return `_sdiv(${a}, ${b})`;
      if (e.fn === "%") return `_srem(${a}, ${b})`;
      // JLS 15.19 natively masks 32-bit int shift counts by & 31, and has native >>> unsigned right shift!
      if (e.fn === "<<") return `(${a} << (${b} & 31))`;
      if (e.fn === ">>") return `(${a} >> (${b} & 31))`;
      if (e.fn === ">>>") return `(${a} >>> (${b} & 31))`;
      if (["&", "|", "^"].includes(e.fn)) return `(${a} ${e.fn} ${b})`;
      if (["==", "!=", "<", "<=", ">", ">="].includes(e.fn)) return `((${a} ${e.fn} ${b}) ? 1 : 0)`;
    }
    if (e.op === "call") {
      const args = e.args.map(emitE);
      if (e.fn === "mem_load") return `_mem[(${args[0]}) & ${mask}]`;
      return `_${e.fn}(${args.join(", ")})`;
    }
    throw new Error(`HILLS_JAVA_ERR: ${e.op}`);
  };
  const emitB = (stmts, pad) => {
    const out = [];
    for (const s of stmts) {
      if (s.type === "let" || s.type === "assign") out.push(`${pad}${s.name} = ${emitE(s.expr)};`);
      else if (s.type === "mem_store") out.push(`${pad}_mem[(${emitE(s.idx)}) & ${mask}] = ${emitE(s.val)};`);
      else if (s.type === "for") {
        out.push(`${pad}for (${s.iv} = ${s.start}; ${s.iv} < ${s.end}; ${s.iv}++) {`);
        out.push(...emitB(s.body, pad + "  "));
        out.push(`${pad}}`);
      } else if (s.type === "if") {
        out.push(`${pad}if (${emitE(s.cond)} != 0) {`);
        out.push(...emitB(s.thenBody, pad + "  "));
        if (s.elseBody.length) {
          out.push(`${pad}} else {`);
          out.push(...emitB(s.elseBody, pad + "  "));
        }
        out.push(`${pad}}`);
      } else if (s.type === "return") out.push(`${pad}return ${emitE(s.expr)};`);
    }
    return out;
  };
  return [
    `// Generated by HILLS v5.3 Narrow-Waist Compiler (Java 8-21+ JVM Target)`,
    `public final class ${className} {`,
    `  private ${className}() {}`,
    `  private static int _sdiv(int a, int b) { if (b == 0) return 0; if (a == Integer.MIN_VALUE && b == -1) return Integer.MIN_VALUE; return a / b; }`,
    `  private static int _srem(int a, int b) { if (b == 0 || (a == Integer.MIN_VALUE && b == -1)) return 0; return a % b; }`,
    `  private static int _qmul16(int a, int b) { return (int)(((long)a * (long)b) >> 16); }`,
    `  private static int _sqmul16(int a, int b) { long q = ((long)a * (long)b) >> 16; return q > Integer.MAX_VALUE ? Integer.MAX_VALUE : (q < Integer.MIN_VALUE ? Integer.MIN_VALUE : (int)q); }`,
    `  private static int _qmul16_rne(int a, int b) { long p = (long)a * (long)b; long q0 = p >> 16; long r = p & 0xFFFFL; long q = q0 + ((r > 32768L || (r == 32768L && (q0 & 1L) != 0L)) ? 1L : 0L); return q > Integer.MAX_VALUE ? Integer.MAX_VALUE : (q < Integer.MIN_VALUE ? Integer.MIN_VALUE : (int)q); }`,
    `  private static int _sdiv32(int a, int b) { if (b == 0) return a > 0 ? Integer.MAX_VALUE : (a < 0 ? Integer.MIN_VALUE : 0); if (a == Integer.MIN_VALUE && b == -1) return Integer.MAX_VALUE; return a / b; }`,
    `  private static int _qdiv16(int a, int b) { if (b == 0) return a > 0 ? Integer.MAX_VALUE : (a < 0 ? Integer.MIN_VALUE : 0); long q = ((long)a << 16) / (long)b; return q > Integer.MAX_VALUE ? Integer.MAX_VALUE : (q < Integer.MIN_VALUE ? Integer.MIN_VALUE : (int)q); }`,
    `  private static int _sadd32(int a, int b) { long s = (long)a + (long)b; return s > Integer.MAX_VALUE ? Integer.MAX_VALUE : (s < Integer.MIN_VALUE ? Integer.MIN_VALUE : (int)s); }`,
    `  private static int _ssub32(int a, int b) { long s = (long)a - (long)b; return s > Integer.MAX_VALUE ? Integer.MAX_VALUE : (s < Integer.MIN_VALUE ? Integer.MIN_VALUE : (int)s); }`,
    `  private static int _smul32(int a, int b) { long p = (long)a * (long)b; return p > Integer.MAX_VALUE ? Integer.MAX_VALUE : (p < Integer.MIN_VALUE ? Integer.MIN_VALUE : (int)p); }`,
    `  private static int _mul_cmp(int a, int b, int c, int d) { long l = (long)a * (long)b, r = (long)c * (long)d; return l > r ? 1 : (l < r ? -1 : 0); }`,
    `  private static int _clamp(int x, int lo, int hi) { return x < lo ? lo : (x > hi ? hi : x); }`,
    `  private static int _ct_select(int c, int t, int f) { return c != 0 ? t : f; }`,
    `  private static int _abs(int x) { return x == Integer.MIN_VALUE ? Integer.MAX_VALUE : (x < 0 ? -x : x); }`,
    `  private static int _sdot4_i8(int a, int b, int acc) { int d = 0; for (int k = 0; k < 4; k++) { int la = (byte)((a >>> (k * 8)) & 0xFF), lb = (byte)((b >>> (k * 8)) & 0xFF); d += la * lb; } return _sadd32(acc, d); }`,
    `  private static int _qsqrt16(int x) { if (x <= 0) return 0; long ux = Integer.toUnsignedLong(x), rem = 0L, root = 0L; for (int k = 23; k >= 0; k--) { long b2 = k >= 8 ? ((ux >>> ((k - 8) * 2)) & 3L) : 0L; rem = (rem << 2) | b2; long cand = (root << 2) | 1L; if (rem >= cand) { rem -= cand; root = (root << 1) | 1L; } else { root <<= 1; } } return (int)root; }`,
    `  private static int _tdot8(int m, int lo, int hi) {`,
    `    int acc = 0;`,
    `    for (int k = 0; k < 8; k++) {`,
    `      int w = k < 4 ? lo : hi;`,
    `      int x = (byte)((w >>> ((k & 3) * 8)) & 0xFF);`,
    `      int p = (m >>> k) & 1, n = (m >>> (k + 8)) & 1;`,
    `      if ((p ^ n) != 0) acc = acc + (n != 0 ? -x : x);`,
    `    }`,
    `    return acc;`,
    `  }`,
    `  public static int ${ir.name}(${ir.params.map((p) => `int ${p}`).join(", ")}) {`,
    ...(irUsesMemory(ir) ? [`    int[] _mem = new int[${ir.mem_words || DEFAULT_MEM_WORDS}];`] : []),
    ...(locals.length ? [`    int ${locals.map((l) => `${l} = 0`).join(", ")};`] : []),
    ...emitB(ir.body, "    "),
    `  }`,
    `}`,
  ].join("\n") + "\n";
}

/** Backend 11: Portable Overflow- & Shift-Guarded Go 1.20+ (`Golang`) Target (`.go`) */
export function emitGo(rawIr, pkgName = "hillskernel") {
  const ir = sanitizeIrForTargetCodegen(rawIr);
  const mask = (ir.mem_words || DEFAULT_MEM_WORDS) - 1;
  const locals = collectAllLocals(ir);
  const exportName = ir.name[0].toUpperCase() + ir.name.slice(1);
  const emitE = (e) => {
    if (e.op === "const") return `int32(${e.val})`;
    if (e.op === "var") return e.name;
    if (e.op === "bin") {
      const a = emitE(e.a), b = emitE(e.b);
      if (["+", "-", "*", "&", "|", "^"].includes(e.fn)) return `(${a} ${e.fn} ${b})`;
      if (e.fn === "/") return `_sdiv(${a}, ${b})`;
      if (e.fn === "%") return `_srem(${a}, ${b})`;
      // Go does NOT mask shifts by 31 and panics on negative signed shifts -> mask explicitly as uint32(b)&31!
      if (e.fn === "<<") return `(${a} << (uint32(${b}) & 31))`;
      if (e.fn === ">>") return `(${a} >> (uint32(${b}) & 31))`;
      if (e.fn === ">>>") return `int32(uint32(${a}) >> (uint32(${b}) & 31))`;
      if (["==", "!=", "<", "<=", ">", ">="].includes(e.fn)) return `_b2i(${a} ${e.fn} ${b})`;
    }
    if (e.op === "call") {
      const args = e.args.map(emitE);
      if (e.fn === "mem_load") return `_mem[uint32(${args[0]})&${mask}]`;
      return `_${e.fn}(${args.join(", ")})`;
    }
    throw new Error(`HILLS_GO_ERR: ${e.op}`);
  };
  const emitB = (stmts, pad) => {
    const out = [];
    for (const s of stmts) {
      if (s.type === "let" || s.type === "assign") out.push(`${pad}${s.name} = ${emitE(s.expr)}`);
      else if (s.type === "mem_store") out.push(`${pad}_mem[uint32(${emitE(s.idx)})&${mask}] = ${emitE(s.val)}`);
      else if (s.type === "for") {
        out.push(`${pad}for ${s.iv} = int32(${s.start}); ${s.iv} < int32(${s.end}); ${s.iv}++ {`);
        out.push(...emitB(s.body, pad + "\t"));
        out.push(`${pad}}`);
      } else if (s.type === "if") {
        out.push(`${pad}if ${emitE(s.cond)} != 0 {`);
        out.push(...emitB(s.thenBody, pad + "\t"));
        if (s.elseBody.length) {
          out.push(`${pad}} else {`);
          out.push(...emitB(s.elseBody, pad + "\t"));
        }
        out.push(`${pad}}`);
      } else if (s.type === "return") out.push(`${pad}return ${emitE(s.expr)}`);
    }
    return out;
  };
  return [
    `// Generated by HILLS v5.3 Narrow-Waist Compiler (Go 1.20+ Target)`,
    `package ${pkgName}`,
    `const _imin32 int32 = -2147483648`,
    `const _imax32 int32 = 2147483647`,
    `func _b2i(c bool) int32 { if c { return 1 }; return 0 }`,
    `func _sdiv(a, b int32) int32 { if b == 0 { return 0 }; if a == _imin32 && b == -1 { return _imin32 }; return a / b }`,
    `func _srem(a, b int32) int32 { if b == 0 || (a == _imin32 && b == -1) { return 0 }; return a % b }`,
    `func _qmul16(a, b int32) int32 { return int32((int64(a) * int64(b)) >> 16) }`,
    `func _sqmul16(a, b int32) int32 { q := (int64(a) * int64(b)) >> 16; if q > 2147483647 { return _imax32 }; if q < -2147483648 { return _imin32 }; return int32(q) }`,
    `func _qmul16_rne(a, b int32) int32 { p := int64(a) * int64(b); q0 := p >> 16; r := p & 0xFFFF; inc := int64(0); if r > 32768 || (r == 32768 && (q0 & 1) != 0) { inc = 1 }; q := q0 + inc; if q > 2147483647 { return _imax32 }; if q < -2147483648 { return _imin32 }; return int32(q) }`,
    `func _sdiv32(a, b int32) int32 { if b == 0 { if a > 0 { return _imax32 }; if a < 0 { return _imin32 }; return 0 }; if a == _imin32 && b == -1 { return _imax32 }; return a / b }`,
    `func _qdiv16(a, b int32) int32 { if b == 0 { if a > 0 { return _imax32 }; if a < 0 { return _imin32 }; return 0 }; q := (int64(a) << 16) / int64(b); if q > 2147483647 { return _imax32 }; if q < -2147483648 { return _imin32 }; return int32(q) }`,
    `func _sadd32(a, b int32) int32 { s := int64(a) + int64(b); if s > 2147483647 { return _imax32 }; if s < -2147483648 { return _imin32 }; return int32(s) }`,
    `func _ssub32(a, b int32) int32 { s := int64(a) - int64(b); if s > 2147483647 { return _imax32 }; if s < -2147483648 { return _imin32 }; return int32(s) }`,
    `func _smul32(a, b int32) int32 { p := int64(a) * int64(b); if p > 2147483647 { return _imax32 }; if p < -2147483648 { return _imin32 }; return int32(p) }`,
    `func _mul_cmp(a, b, c, d int32) int32 { l, r := int64(a)*int64(b), int64(c)*int64(d); if l > r { return 1 }; if l < r { return -1 }; return 0 }`,
    `func _clamp(x, lo, hi int32) int32 { if x < lo { return lo }; if x > hi { return hi }; return x }`,
    `func _ct_select(c, t, f int32) int32 { if c != 0 { return t }; return f }`,
    `func _abs(x int32) int32 { if x == _imin32 { return _imax32 }; if x < 0 { return -x }; return x }`,
    `func _sdot4_i8(a, b, acc int32) int32 { ua, ub := uint32(a), uint32(b); var d int32 = 0; for k := uint32(0); k < 4; k++ { la := int32(int8((ua >> (k * 8)) & 0xFF)); lb := int32(int8((ub >> (k * 8)) & 0xFF)); d += la * lb }; return _sadd32(acc, d) }`,
    `func _qsqrt16(x int32) int32 { if x <= 0 { return 0 }; ux := uint32(x); var rem, root uint32 = 0, 0; for k := int32(23); k >= 0; k-- { var b2 uint32 = 0; if k >= 8 { b2 = (ux >> uint32((k-8)*2)) & 3 }; rem = (rem << 2) | b2; cand := (root << 2) | 1; if rem >= cand { rem -= cand; root = (root << 1) | 1 } else { root <<= 1 } }; return int32(root) }`,
    `func _tdot8(m, lo, hi int32) int32 {`,
    `\tvar acc int32 = 0`,
    `\tfor k := uint32(0); k < 8; k++ {`,
    `\t\tw := uint32(hi); if k < 4 { w = uint32(lo) }`,
    `\t\tx := int32(int8((w >> ((k & 3) * 8)) & 0xFF))`,
    `\t\tp, n := (uint32(m)>>k)&1, (uint32(m)>>(k+8))&1`,
    `\t\tif (p ^ n) != 0 { if n != 0 { acc -= x } else { acc += x } }`,
    `\t}`,
    `\treturn acc`,
    `}`,
    `func ${exportName}(${ir.params.map((p) => `${p} int32`).join(", ")}) int32 {`,
    ...(irUsesMemory(ir) ? [`\tvar _mem [${ir.mem_words || DEFAULT_MEM_WORDS}]int32`, `\t_ = _mem`] : []),
    ...locals.map((l) => `\tvar ${l} int32 = 0; _ = ${l}`),
    ...emitB(ir.body, "\t"),
    `}`,
  ].join("\n") + "\n";
}

export function compileNarrowWaistAll18(source, dialect = "auto", symbolTable = null, options = {}) {
  const b11 = compileNarrowWaistAll11(source, dialect, symbolTable);
  const { ir } = b11;
  const pipeStages = options.pipelineStages || 4;
  const staticBudget = analyzeStaticBudget(ir, options.budget || null);
  const verilogPipe = emitVerilogPipelinedAxi(ir, b11.targets.verilog2005, pipeStages);
  const verilogFsm = emitVerilogAreaFsm(ir, b11.targets.verilog2005);
  return {
    ...b11,
    static_budget: staticBudget,
    cache_key_v61: computeFramedCacheKeyV61(b11.semanticSha256, "all18", { pipelineStages: pipeStages }),
    simd128_vectorization: inspectWasmSimd128Vectorization(ir),
    verification_manifest: classifyTargetVerificationTiers(),
    targets: {
      ...b11.targets,
      c99_simd_hal: emitC99SimdHal(ir, b11.targets.c99),
      wasm_simd128: emitWasmSimd128Binary(ir, emitWasmBinary),
      cuda_hal: emitCudaHal(ir, b11.targets.c99),
      metal_msl: emitMetalMsl(ir),
      swift: emitSwift(ir),
      kotlin: emitKotlin(ir),
      verilog_pipelined_axi: verilogPipe,
      verilog_area_fsm: verilogFsm,
    },
  };
}

export function compileNarrowWaistAll19(source, dialect = "auto", symbolTable = null, options = {}) {
  const b18 = compileNarrowWaistAll18(source, dialect, symbolTable, options);
  const { ir } = b18;
  const pipeStages = options.pipelineStages || 4;
  const jsBody = b18.targets.js.replace(/export\s+function\s+/, "function ") + `\nreturn ${ir.name};`;
  const refFn = new Function(jsBody)();
  const goldZero = refFn(...ir.params.map(() => 0)) | 0;
  return {
    ...b18,
    cache_key_v61: computeFramedCacheKeyV61(b18.semanticSha256, "all19", { pipelineStages: pipeStages }),
    sby_equiv_miter: emitSymbiYosysEquivMiter(
      ir,
      b18.targets.verilog2005,
      b18.targets.verilog_pipelined_axi,
      b18.targets.verilog_area_fsm,
      pipeStages
    ),
    targets: {
      ...b18.targets,
      lean4: emitLean4(ir, goldZero),
    },
  };
}

export function compileNarrowWaistAll11(source, dialect = "auto", symbolTable = null) {
  const b10 = compileNarrowWaistAll10(source, dialect, symbolTable);
  return {
    ...b10,
    targets: {
      ...b10.targets,
      go: emitGo(b10.ir),
    },
  };
}

export function compileNarrowWaistAll10(source, dialect = "auto", symbolTable = null) {
  const b9 = compileNarrowWaistAll9(source, dialect, symbolTable);
  return {
    ...b9,
    targets: {
      ...b9.targets,
      java: emitJava(b9.ir),
    },
  };
}

export function compileNarrowWaistAll9(source, dialect = "auto", symbolTable = null) {
  const parsed = parseSurfaceToCanonicalIr(source, dialect, symbolTable);
  const { ir } = parsed;
  return {
    ...parsed,
    canonicalHills: formatCanonicalHillsText(ir),
    targets: {
      wasm: emitWasmBinary(ir),
      csharp: emitCSharp(ir),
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

// Keep v2 8-target API 100% backward-compatible
export function compileNarrowWaistAll8(source, dialect = "auto") {
  const b9 = compileNarrowWaistAll9(source, dialect);
  const { csharp, ...targets8 } = b9.targets;
  return { ...b9, targets: targets8 };
}

/**
 * HILLS v6.2.0 Unified Multi-Output, Multi-Radix, All-Core / Multi-PE Hardware-Saturating Compiler!
 * - Supports both single-output (`-> i32`) and multi-output (`-> (i32, i32, ...)`, m <= 8) kernels!
 * - Emits single-pass shared-DAG Multi-Core OpenMP+SIMD C99, Dual/Multi-Core Freestanding MCU C99,
 *   100% Safe Multi-Threaded Rust (`std::thread::scope`), True Stage-Cut / Sequential Radix-2 Verilog-2005 RTL,
 *   and `P`-Core Spatial Parallel FPGA Array (`spatial_array_verilog`), plus all 20 projected per-lane targets!
 */
export function compileNarrowWaistV62(source, dialect = "auto", symbolTable = null, options = {}) {
  const parsed = parseSurfaceToCanonicalIr(source, dialect, symbolTable);
  const { ir } = parsed;
  const numOut = ir.num_outputs || 1;
  const numPEs = options.spatialPEs || 4;
  const c99MulticoreSoa = emitC99MultiCoreSoaV62(ir);
  const c99Pure32MulticoreMcu = "#define HILLS_PURE_32BIT_MCU 1\n" + c99MulticoreSoa;
  const rustMultithread = emitRustMultiThreadV62(ir);
  const cudaMaxThreads = emitCudaMaxThreadsGridStrideV62(ir);
  const rtlV62 = emitVerilogTrueStageCutAndSpatialV62(ir, numPEs);
  const rtlSpaceTmr = emitVerilogSpaceRadHardTmrV62(ir, rtlV62.pe_verilog);

  if (numOut === 1) {
    const b19 = compileNarrowWaistAll19(source, dialect, symbolTable, options);
    return {
      ...b19,
      hills_v62_version: HILLS_V62_VERSION,
      multicore_targets: {
        c99_omp_simd_soa: c99MulticoreSoa,
        c99_pure32_multicore_mcu: c99Pure32MulticoreMcu,
        rust_multithread_safe: rustMultithread,
        cuda_max_threads_grid_stride: cudaMaxThreads,
        verilog_stagecut_pe: rtlV62.pe_verilog,
        verilog_spatial_array: rtlV62.spatial_array_verilog,
        verilog_space_tmr_scrub: rtlSpaceTmr,
        rtl_architecture_mode: rtlV62.mode,
        rtl_pipeline_stages: rtlV62.pipeline_stages,
        rtl_spatial_pes: rtlV62.num_pes,
      },
    };
  }

  // Multi-output kernel: compute static budget on shared DAG (1 shared execution vs `numOut` separate kernels!)
  const projectedLanes = Array.from({ length: numOut }, (_, j) => {
    const subIr = projectSingleOutputIr(ir, j);
    const subText = formatCanonicalHillsText(subIr);
    return compileNarrowWaistAll19(subText, "hills", symbolTable, options);
  });
  // Shared-DAG WCET cost vs naive split multi-kernel cost
  const sharedAsSingle = {
    ...ir,
    body: [
      ...ir.body.slice(0, -1),
      ...ir.return_tuple.map((ex, j) => ({ type: "let", name: `__tuple_out_${j}`, expr: ex })),
      { type: "return", expr: { op: "var", name: "__tuple_out_0" } },
    ],
  };
  const sharedBudget = analyzeStaticBudget(sharedAsSingle, options.budget || null);
  const naiveSplitWcetOps = projectedLanes.reduce((acc, l) => acc + l.static_budget.wcet_ops, 0);

  return {
    ...parsed,
    hills_v62_version: HILLS_V62_VERSION,
    static_budget: {
      ...sharedBudget,
      num_outputs: numOut,
      naive_split_kernels_wcet_ops: naiveSplitWcetOps,
      shared_dag_ops_savings_ratio: Number((naiveSplitWcetOps / Math.max(1, sharedBudget.wcet_ops)).toFixed(2)),
    },
    projected_lanes: projectedLanes,
    multicore_targets: {
      c99_omp_simd_soa: c99MulticoreSoa,
      c99_pure32_multicore_mcu: c99Pure32MulticoreMcu,
      rust_multithread_safe: rustMultithread,
      cuda_max_threads_grid_stride: cudaMaxThreads,
      verilog_stagecut_pe: rtlV62.pe_verilog,
      verilog_spatial_array: rtlV62.spatial_array_verilog,
      verilog_space_tmr_scrub: rtlSpaceTmr,
      rtl_architecture_mode: rtlV62.mode,
      rtl_pipeline_stages: rtlV62.pipeline_stages,
      rtl_spatial_pes: rtlV62.num_pes,
    },
  };
}

/**
 * HILLS v6.3.0 Unified Avionics, Deep-Space, Max-Threads & Empirical Silicon-Calibrated Compiler!
 * Extends `compileNarrowWaistV62` with:
 *   - Strict `MISRA C:2023` / `NASA JPL Power-of-10` freestanding avionics C99 + static rule audit;
 *   - Pure-32-bit dual-limb `Q32.32` cis-lunar/deep-space orbital fixed-point runtime header;
 *   - Per-Stage Inter-Stage Self-Scrubbing Spaceflight TMR + SEFI Watchdog Verilog-2005 RTL (for II=1 DAGs);
 *   - Empirical Silicon Cost-Model & Auto-Dispatcher calibrated from ARM M0+, RV32IMC, ECP5, AVX2, L4 & A100 logs;
 *   - Optional automated Z3 `RTCA DO-178C (DAL-A)` Unique-Cause Observable `MC/DC` vector synthesis (`options.withMcdc`).
 */
export function compileNarrowWaistV63(source, dialect = "auto", symbolTable = null, options = {}) {
  const base = compileNarrowWaistV62(source, dialect, symbolTable, options);
  const { ir } = base;
  const misraC = emitMisraC2023AvionicsC99(ir);
  const misraAudit = auditMisraC2023StaticRules(misraC);
  if (!misraAudit.compliant) {
    throw new Error(`HILLS_V63_MISRA_FAIL (${ir.name}): ${JSON.stringify(misraAudit.violations)}`);
  }
  const siliconProfile = analyzeEmpiricalSiliconProfileV63(ir, options.batchSize || 1, options.env || {});
  const perStageTmrVerilog = siliconProfile.rtl_lowering_class === "TRUE_STAGECUT_II1_PIPELINE"
    ? emitVerilogSpacePerStageScrubTmrV63(ir, { keepCombCones: false })
    : null;
  const perStageSetSeuTmrVerilog = siliconProfile.rtl_lowering_class === "TRUE_STAGECUT_II1_PIPELINE"
    ? emitVerilogSpacePerStageScrubTmrV63(ir, { keepCombCones: true })
    : null;
  const do178cMcdc = options.withMcdc ? synthesizeDo178cMcdcViaZ3(ir) : null;

  return {
    ...base,
    hills_v63_version: HILLS_V63_VERSION,
    avionics_space_targets: {
      c99_misra2023_avionics: misraC,
      c99_q32_32_orbital_header: HILLS_Q32_32_MISRA_C99_HEADER,
      misra_c2023_audit: misraAudit,
      verilog_space_perstage_tmr_scrub: perStageTmrVerilog,
      verilog_space_perstage_set_seu_tmr: perStageSetSeuTmrVerilog,
      do178c_mcdc_traceability: do178cMcdc,
    },
    empirical_silicon_profile: siliconProfile,
  };
}
