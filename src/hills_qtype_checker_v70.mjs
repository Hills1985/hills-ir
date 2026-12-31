/**
 * HILLS v7.0 — Static Q<m,f> Fixed-Point Dimensional Type Checker.
 *
 * Enforces static fixed-point scale discipline over Layer A Canonical IR without breaking
 * backward compatibility with untyped `i32` kernels:
 *   Types: Q16 (Q16.16 fixed-point), I32 (raw integer), I8X4 (packed 4x int8), BOOL ({0,1}), LIT (polymorphic literal).
 *
 * Key safety invariants enforced statically:
 *   1. Q16 arithmetic (`qmul16`, `sqmul16`, `qmul16_rne`, `qdiv16`, `qsqrt16`) requires Q16 operands.
 *   2. Additive/comparison/clamp/select ops (`sadd32`, `ssub32`, `+`, `-`, `clamp`, `ct_select`, `<,<=,>,>=,==,!=`)
 *      require matching scales (prevents accidental `Q16 + I32` scale confusion).
 *   3. `sdot4_i8` requires `(I8X4, I8X4, I32)` and returns `I32`.
 *   4. Explicit scale conversion: `I32 << 16` (or `<< 6` for normalized int8->Q16 gain) converts to `Q16`;
 *      `Q16 >> 16` converts to `I32`.
 */

export const QTYPE_VERSION = "7.0.0";

const NUMERIC_SCALES = new Set(["Q16", "I32"]);

function unifyNumeric(t1, t2, ctx, errors) {
  if (t1 === "LIT" && t2 === "LIT") return "LIT";
  if (t1 === "LIT") {
    if (NUMERIC_SCALES.has(t2)) return t2;
    errors.push(`HILLS_QTYPE_ERR (${ctx}): cannot combine literal with non-numeric type ${t2}`);
    return t2;
  }
  if (t2 === "LIT") {
    if (NUMERIC_SCALES.has(t1)) return t1;
    errors.push(`HILLS_QTYPE_ERR (${ctx}): cannot combine non-numeric type ${t1} with literal`);
    return t1;
  }
  if (t1 === t2 && NUMERIC_SCALES.has(t1)) return t1;
  errors.push(`HILLS_QTYPE_ERR (${ctx}): dimensional scale mismatch ${t1} vs ${t2}`);
  return t1;
}

function expectType(actual, expected, ctx, errors) {
  if (actual === "LIT" && (expected === "Q16" || expected === "I32" || expected === "I8X4")) {
    return expected;
  }
  if (actual === expected) return expected;
  errors.push(`HILLS_QTYPE_ERR (${ctx}): expected ${expected}, got ${actual}`);
  return expected;
}

/**
 * Type-check a Canonical HILLS IR given an explicit parameter type map:
 *   paramTypes: Record<string, "Q16" | "I32" | "I8X4" | "BOOL">
 * Returns { ok, paramTypes, localTypes, returnTypes, errors }.
 */
export function typeCheckHillsIrQFormat(ir, paramTypes = {}) {
  const env = Object.create(null);
  const errors = [];

  for (const p of ir.params || []) {
    env[p] = paramTypes[p] || "I32";
  }

  function inferExpr(e) {
    if (!e) return "I32";
    if (e.op === "const") return "LIT";
    if (e.op === "var") {
      if (!(e.name in env)) {
        errors.push(`HILLS_QTYPE_ERR (var): undeclared variable '${e.name}'`);
        return "I32";
      }
      return env[e.name];
    }
    if (e.op === "bin") {
      const ta = inferExpr(e.a);
      const tb = inferExpr(e.b);
      if (e.fn === "+" || e.fn === "-") {
        return unifyNumeric(ta, tb, `bin:${e.fn}`, errors);
      }
      if (e.fn === "*" || e.fn === "/" || e.fn === "%") {
        // Raw integer multiply/div/rem is forbidden on Q16 (must use qmul16_rne / qdiv16!)
        if (ta === "Q16" || tb === "Q16") {
          errors.push(`HILLS_QTYPE_ERR (bin:${e.fn}): raw integer '${e.fn}' forbidden on Q16; use qmul16_rne/qdiv16`);
        }
        return unifyNumeric(ta, tb, `bin:${e.fn}`, errors);
      }
      if (e.fn === "<<") {
        expectType(tb, "I32", "shift:<<:rhs", errors);
        // Explicit fixed-point promotion from I32 to Q16 via left shift (e.g., << 16 or << 6)
        if (ta === "I32" && e.b.op === "const" && e.b.val >= 6 && e.b.val <= 16) return "Q16";
        if (ta === "Q16") return "Q16";
        return ta === "LIT" ? "I32" : ta;
      }
      if (e.fn === ">>" || e.fn === ">>>") {
        expectType(tb, "I32", `shift:${e.fn}:rhs`, errors);
        // Explicit demotion Q16 >> 16 -> I32; small shifts (e.g., >> 1, >> 2) preserve Q16 scaling (divide by 2/4)
        if (ta === "Q16" && e.b.op === "const" && e.b.val === 16) return "I32";
        if (ta === "Q16") return "Q16";
        return ta === "LIT" ? "I32" : ta;
      }
      if (["==", "!=", "<", "<=", ">", ">="].includes(e.fn)) {
        unifyNumeric(ta, tb, `cmp:${e.fn}`, errors);
        return "BOOL";
      }
      if (["&", "|", "^"].includes(e.fn)) {
        if (ta === "BOOL" && tb === "BOOL") return "BOOL";
        return unifyNumeric(ta, tb, `bit:${e.fn}`, errors);
      }
    }
    if (e.op === "call") {
      const ts = (e.args || []).map(inferExpr);
      if (e.fn === "qmul16" || e.fn === "sqmul16" || e.fn === "qmul16_rne" || e.fn === "qdiv16") {
        expectType(ts[0], "Q16", `${e.fn}:arg0`, errors);
        expectType(ts[1], "Q16", `${e.fn}:arg1`, errors);
        return "Q16";
      }
      if (e.fn === "qsqrt16") {
        expectType(ts[0], "Q16", "qsqrt16:arg0", errors);
        return "Q16";
      }
      if (e.fn === "sadd32" || e.fn === "ssub32") {
        return unifyNumeric(ts[0], ts[1], e.fn, errors);
      }
      if (e.fn === "smul32" || e.fn === "sdiv32") {
        if (ts[0] === "Q16" || ts[1] === "Q16") {
          errors.push(`HILLS_QTYPE_ERR (${e.fn}): integer saturating '${e.fn}' forbidden on Q16; use qmul16_rne/qdiv16`);
        }
        return unifyNumeric(ts[0], ts[1], e.fn, errors);
      }
      if (e.fn === "sdot4_i8") {
        expectType(ts[0], "I8X4", "sdot4_i8:arg0", errors);
        expectType(ts[1], "I8X4", "sdot4_i8:arg1", errors);
        expectType(ts[2], "I32", "sdot4_i8:arg2", errors);
        return "I32";
      }
      if (e.fn === "tdot8") {
        expectType(ts[0], "I32", "tdot8:arg0", errors);
        expectType(ts[1], "I8X4", "tdot8:arg1", errors);
        expectType(ts[2], "I8X4", "tdot8:arg2", errors);
        return "I32";
      }
      if (e.fn === "clamp") {
        const t = unifyNumeric(ts[0], ts[1], "clamp:x_lo", errors);
        return unifyNumeric(t, ts[2], "clamp:hi", errors);
      }
      if (e.fn === "ct_select") {
        if (ts[0] !== "BOOL" && ts[0] !== "I32" && ts[0] !== "LIT") {
          errors.push(`HILLS_QTYPE_ERR (ct_select:cond): expected BOOL/I32, got ${ts[0]}`);
        }
        if (ts[1] === "BOOL" && ts[2] === "BOOL") return "BOOL";
        return unifyNumeric(ts[1], ts[2], "ct_select:branches", errors);
      }
      if (e.fn === "abs") {
        if (ts[0] === "I8X4" || ts[0] === "BOOL") {
          errors.push(`HILLS_QTYPE_ERR (abs): expected Q16/I32, got ${ts[0]}`);
        }
        return ts[0] === "LIT" ? "I32" : ts[0];
      }
      if (e.fn === "mul_cmp") {
        unifyNumeric(ts[0], ts[2], "mul_cmp:lhs", errors);
        unifyNumeric(ts[1], ts[3], "mul_cmp:rhs", errors);
        return "I32";
      }
      if (e.fn === "mem_load") {
        expectType(ts[0], "I32", "mem_load:idx", errors);
        return "I32";
      }
    }
    return "I32";
  }

  let returnTypes = [];

  function checkBlock(stmts) {
    for (const s of stmts || []) {
      if (s.type === "let") {
        const t = inferExpr(s.expr);
        env[s.name] = t === "LIT" ? "I32" : t;
      } else if (s.type === "assign") {
        const t = inferExpr(s.expr);
        if (s.name in env) {
          unifyNumeric(env[s.name], t, `assign:${s.name}`, errors);
        } else {
          env[s.name] = t === "LIT" ? "I32" : t;
        }
      } else if (s.type === "mem_store") {
        expectType(inferExpr(s.idx), "I32", "mem_store:idx", errors);
        inferExpr(s.val);
      } else if (s.type === "for") {
        env[s.iv] = "I32";
        checkBlock(s.body);
      } else if (s.type === "if") {
        const ct = inferExpr(s.cond);
        if (ct !== "BOOL" && ct !== "I32" && ct !== "LIT") {
          errors.push(`HILLS_QTYPE_ERR (if:cond): expected BOOL/I32, got ${ct}`);
        }
        checkBlock(s.thenBody);
        checkBlock(s.elseBody);
      } else if (s.type === "return") {
        if (Array.isArray(s.exprs)) {
          returnTypes = s.exprs.map((ex) => {
            const t = inferExpr(ex);
            return t === "LIT" ? "I32" : t;
          });
        } else if (s.expr) {
          const t = inferExpr(s.expr);
          returnTypes = [t === "LIT" ? "I32" : t];
        }
      }
    }
  }

  checkBlock(ir.body);
  return {
    ok: errors.length === 0,
    paramTypes: { ...paramTypes },
    localTypes: { ...env },
    returnTypes,
    errors,
  };
}
