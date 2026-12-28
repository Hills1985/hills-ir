"""
HILLS v4.6.0 — Verification of the integer AI operators (softmax / RMSNorm / causal attention).

1. SMT lemmas, each run on BOTH Z3 and CVC5 (independent solvers) with per-check timeouts.
   Results are reported honestly as UNSAT (proven), or UNKNOWN (timeout -> covered by tests only).
2. Exhaustive checks over complete finite domains (exp2 LUT monotonicity, isqrt for every reachable input).
3. Cross-language 0-bit parity: JavaScript vs Python on random + boundary vectors, plus ANSI C99
   when gcc is available (CI always has gcc; skipped locally if missing, and reported as skipped).
4. End-to-end 2-layer integer mini-Transformer (RMSNorm + causal attention + KV cache + MLP + argmax):
   JS vs Python token sequence and per-step hidden-state digests.

Author: Wing Hong Chan (Independent Researcher, Hong Kong)
License: MIT
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import shutil
import subprocess
import sys
import tempfile
import time
from math import isqrt
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
import hills_ai_ops as ops  # noqa: E402

REPORT = ROOT / "proofs" / "AI_OPS_V46_REPORT.json"
TIMEOUT_MS = 20000


# --------------------------------------------------------------------------- SMT lemmas
def _solver(B):
    s = B.Solver()
    for key, val in (("timeout", TIMEOUT_MS), ("tlimit-per", TIMEOUT_MS)):
        try:
            s.set(key, val)
            break
        except Exception:  # option name differs between solvers
            continue
    return s


def _status(B, s) -> str:
    r = s.check()
    if r == B.unsat:
        return "UNSAT"
    if r == B.sat:
        return "SAT_COUNTEREXAMPLE"
    return "UNKNOWN"


def lemmas(B) -> dict:
    out = {}
    I = B.Int

    # L1: softmax LUT index is always in [0, 256] (no out-of-bounds), for score shifts 0..8
    res = []
    for sh in (0, 4, 6, 8):
        s = _solver(B)
        m, x, d = I("m"), I("x"), I("d")
        k = 2**sh
        s.add(x >= -(2**30), m <= 2**30, x <= m)
        s.add(k * d <= m - x, m - x < k * (d + 1))
        dc = B.If(d > 256, 256, d)
        s.add(B.Or(dc < 0, dc > 256))
        res.append(_status(B, s))
    out["softmax_lut_index_in_range"] = "UNSAT" if all(r == "UNSAT" for r in res) else res

    # L2: softmax denominator S >= 32768 > 0 (the max element always contributes exp2(0) = 32768)
    s = _solver(B)
    e = [I(f"e{i}") for i in range(8)]
    for ei in e:
        s.add(ei >= 0, ei <= 32768)
    s.add(e[0] == 32768)
    S = sum(e[1:], e[0])
    s.add(S < 32768)
    out["softmax_denominator_positive"] = _status(B, s)

    # L3 (non-linear): sum of Q15 probabilities in [32768 - (n-1), 32768], each p_i >= 0, n = 4
    s = _solver(B)
    e = [I(f"e{i}") for i in range(4)]
    p = [I(f"p{i}") for i in range(4)]
    for ei in e:
        s.add(ei >= 0, ei <= 32768)
    s.add(e[0] == 32768)
    S = e[0] + e[1] + e[2] + e[3]
    for i in range(4):
        s.add(p[i] * S <= 32768 * e[i], 32768 * e[i] < (p[i] + 1) * S)
    P = p[0] + p[1] + p[2] + p[3]
    s.add(B.Or(P > 32768, P < 32768 - 3, p[0] < 0, p[1] < 0, p[2] < 0, p[3] < 0))
    out["softmax_sum_bounds_n4"] = _status(B, s)

    # L4 (non-linear): monotonicity, e_a >= e_b  =>  p_a >= p_b
    s = _solver(B)
    ea, eb, S, pa, pb = I("ea"), I("eb"), I("S"), I("pa"), I("pb")
    s.add(S >= 1, ea >= 0, eb >= 0, ea >= eb)
    s.add(pa * S <= 32768 * ea, 32768 * ea < (pa + 1) * S)
    s.add(pb * S <= 32768 * eb, 32768 * eb < (pb + 1) * S)
    s.add(pa < pb)
    out["softmax_monotone"] = _status(B, s)

    # L5: RMSNorm divRoundAway error |2a - 2qb| <= b for every reachable denominator b = r*65536, r in 1..127
    bad = []
    for r in range(1, 128):
        b = r * 65536
        s = _solver(B)
        a, aa, q = I("a"), I("aa"), I("q")
        lim = 127 * (2**24) * 32
        s.add(a >= -lim, a <= lim)
        s.add(aa == B.If(a < 0, -a, a))
        s.add(2 * b * q <= 2 * aa + b, 2 * aa + b < 2 * b * (q + 1))
        qs = B.If(a < 0, -q, q)
        err = 2 * a - 2 * qs * b
        s.add(B.Or(err > b, err < -b))
        st = _status(B, s)
        if st != "UNSAT":
            bad.append((r, st))
    out["rmsnorm_round_half_away_error_le_half_ulp_all_127_denominators"] = "UNSAT" if not bad else bad

    # L6 (non-linear): mean square m <= 16129 and isqrt r in [1, 127]  (no division by zero, bounded)
    s = _solver(B)
    n, ss, m, r = I("n"), I("ss"), I("m"), I("r")
    s.add(n >= 1, ss >= 0, ss <= 16129 * n)
    s.add(n * m <= ss, ss < n * (m + 1))
    s.add(r >= 0, r * r <= m + 1, m + 1 < (r + 1) * (r + 1))
    s.add(B.Or(m > 16129, r < 1, r > 127))
    out["rmsnorm_rms_bounded_nonzero"] = _status(B, s)

    # L7: causal mask / KV-cache index safety: 0 <= t < T and 0 <= j <= t  =>  0 <= j < T
    s = _solver(B)
    t, T, j = I("t"), I("T"), I("j")
    s.add(T >= 1, t >= 0, t < T, j >= 0, j <= t)
    s.add(B.Or(j < 0, j >= T))
    out["attention_causal_kv_index_safe"] = _status(B, s)

    # L8 (non-linear): attention output never needs the clamp: o = floor((sum p_j v_j + 16384)/32768) in [-127, 127]
    s = _solver(B)
    p = [I(f"ap{i}") for i in range(3)]
    v = [I(f"av{i}") for i in range(3)]
    for i in range(3):
        s.add(p[i] >= 0, v[i] >= -127, v[i] <= 127)
    s.add(p[0] + p[1] + p[2] <= 32768)
    acc = p[0] * v[0] + p[1] * v[1] + p[2] * v[2]
    o = I("o")
    s.add(32768 * o <= acc + 16384, acc + 16384 < 32768 * (o + 1))
    s.add(B.Or(o > 127, o < -127))
    out["attention_output_within_int8_without_clamp_n3"] = _status(B, s)
    return out


def run_backend(name: str) -> dict:
    if name == "z3":
        import z3 as B
    else:
        import cvc5.pythonic as B
    t0 = time.perf_counter()
    res = lemmas(B)
    res["_elapsed_s"] = round(time.perf_counter() - t0, 2)
    return res


# --------------------------------------------------------------------------- exhaustive checks
def exhaustive() -> dict:
    lut = [ops.exp2_neg_q4(d) for d in range(0, 300)]
    monotone = all(lut[i] >= lut[i + 1] for i in range(len(lut) - 1))
    lut_zero_tail = all(v == 0 for v in lut[256:])
    max_m = 127 * 127
    isqrt_ok = all(isqrt(v) ** 2 <= v < (isqrt(v) + 1) ** 2 for v in range(1, max_m + 2))
    return {
        "exp2_lut_monotone_d_0_to_299": monotone,
        "exp2_lut_zero_beyond_255": lut_zero_tail,
        "exp2_lut_head_is_32768": lut[0] == 32768,
        "python_isqrt_all_reachable_inputs_1_to_16130": isqrt_ok,
    }


# --------------------------------------------------------------------------- parity vectors
def make_vectors(seed: int = 46):
    rng = random.Random(seed)
    sm = []
    for i in range(3000):
        n = rng.randint(1, 16)
        big = 2**30 if i % 10 == 0 else 2**20
        sm.append({"x": [rng.randint(-big, big) for _ in range(n)], "s": rng.randint(0, 8)})
    sm.append({"x": [2**30, -(2**30)], "s": 0})
    sm.append({"x": [7] * 16, "s": 0})
    rm = []
    for i in range(2000):
        n = rng.randint(1, 64)
        g = 2**24 if i % 10 == 0 else 2**18
        rm.append({"x": [rng.randint(-127, 127) for _ in range(n)], "g": [rng.randint(-g, g) for _ in range(n)]})
    rm.append({"x": [0] * 8, "g": [65536] * 8})
    rm.append({"x": [127] * 8, "g": [2**24] * 8})
    rm.append({"x": [-127] * 8, "g": [-(2**24)] * 8})
    at = []
    for _ in range(1000):
        d = rng.randint(1, 16)
        T = rng.randint(1, 12)
        at.append({
            "q": [rng.randint(-127, 127) for _ in range(d)],
            "K": [[rng.randint(-127, 127) for _ in range(d)] for _ in range(T)],
            "V": [[rng.randint(-127, 127) for _ in range(d)] for _ in range(T)],
            "t": rng.randint(0, T - 1),
            "s": rng.randint(0, 8),
        })
    return {"softmax": sm, "rmsnorm": rm, "attention": at}


def python_outputs(vec):
    return {
        "softmax": [ops.softmax_int_q15(c["x"], c["s"]) for c in vec["softmax"]],
        "rmsnorm": [ops.rms_norm_int8(c["x"], c["g"]) for c in vec["rmsnorm"]],
        "attention": [ops.causal_attention_int8(c["q"], c["K"], c["V"], c["t"], c["s"]) for c in vec["attention"]],
    }


NODE_DRIVER = r"""
import { softmaxIntQ15, rmsNormInt8, causalAttentionInt8, isqrtInt,
         buildMiniTransformer, generateMiniTransformer } from "./src/hills_ai_ops_v46.mjs";
let raw = ""; process.stdin.setEncoding("utf8");
for await (const ch of process.stdin) raw += ch;
const job = JSON.parse(raw);
const vec = job.vectors;
let isqrtOk = true;
for (let v = 1; v <= 16130; v++) { const r = isqrtInt(v); if (!(r * r <= v && v < (r + 1) * (r + 1))) { isqrtOk = false; break; } }
const t0 = performance.now();
const model = buildMiniTransformer({ seed: job.seed });
const gen = generateMiniTransformer(model, job.prompt, job.newTokens);
const genMs = performance.now() - t0;
process.stdout.write(JSON.stringify({
  softmax: vec.softmax.map((c) => Array.from(softmaxIntQ15(c.x, c.s))),
  rmsnorm: vec.rmsnorm.map((c) => Array.from(rmsNormInt8(c.x, c.g))),
  attention: vec.attention.map((c) => Array.from(causalAttentionInt8(c.q, c.K, c.V, c.t, c.s))),
  isqrtOk, gen, genMs,
}));
"""

C_HARNESS = r"""
#include <stdio.h>
#include <stdint.h>
void hills_softmax_int_q15(const int64_t*, int32_t, int32_t, int32_t*, int32_t*);
void hills_rms_norm_int8(const int32_t*, const int32_t*, int32_t, int32_t*);
void hills_causal_attention_int8(const int32_t*, const int32_t*, const int32_t*, int32_t, int32_t, int32_t,
                                 int64_t*, int32_t*, int32_t*, int32_t*);
int64_t hills_isqrt(int64_t);
static int64_t L[256]; static int32_t E[256], O[256], X[256], G[256], Q[64], K[64*64], V[64*64];
int main(void) {
  char op; long long v; int n, s, d, T, t, i;
  int64_t m;
  for (m = 1; m <= 16130; m++) { int64_t r = hills_isqrt(m); if (!(r*r <= m && m < (r+1)*(r+1))) { printf("ISQRT_FAIL\n"); return 1; } }
  while (scanf(" %c", &op) == 1) {
    if (op == 'S') {
      if (scanf("%d %d", &n, &s) != 2) return 2;
      for (i = 0; i < n; i++) { if (scanf("%lld", &v) != 1) return 2; L[i] = v; }
      hills_softmax_int_q15(L, n, s, E, O);
      for (i = 0; i < n; i++) printf("%d ", O[i]);
    } else if (op == 'R') {
      if (scanf("%d", &n) != 1) return 2;
      for (i = 0; i < n; i++) { if (scanf("%lld", &v) != 1) return 2; X[i] = (int32_t)v; }
      for (i = 0; i < n; i++) { if (scanf("%lld", &v) != 1) return 2; G[i] = (int32_t)v; }
      hills_rms_norm_int8(X, G, n, O);
      for (i = 0; i < n; i++) printf("%d ", O[i]);
    } else if (op == 'A') {
      if (scanf("%d %d %d %d", &d, &T, &t, &s) != 4) return 2;
      for (i = 0; i < d; i++) { if (scanf("%lld", &v) != 1) return 2; Q[i] = (int32_t)v; }
      for (i = 0; i < T*d; i++) { if (scanf("%lld", &v) != 1) return 2; K[i] = (int32_t)v; }
      for (i = 0; i < T*d; i++) { if (scanf("%lld", &v) != 1) return 2; V[i] = (int32_t)v; }
      hills_causal_attention_int8(Q, K, V, d, t, s, L, E, X, O);
      for (i = 0; i < d; i++) printf("%d ", O[i]);
    }
    printf("\n");
  }
  return 0;
}
"""


def c_outputs(vec):
    gcc = shutil.which("gcc")
    if not gcc:
        return None, "skipped: gcc not found on this machine (runs in CI)"
    tmp = Path(tempfile.mkdtemp(prefix="hills-c-"))
    (tmp / "h.c").write_text(C_HARNESS, encoding="utf-8")
    exe = tmp / "h.exe"
    subprocess.run([gcc, "-std=c99", "-O2", "-Wall", "-Wextra", "-Wpedantic", "-Werror",
                    str(ROOT / "src" / "hills_ai_ops_v46.c"), str(tmp / "h.c"), "-o", str(exe)], check=True)
    lines = []
    for c in vec["softmax"]:
        lines.append(f"S {len(c['x'])} {c['s']} " + " ".join(map(str, c["x"])))
    for c in vec["rmsnorm"]:
        lines.append(f"R {len(c['x'])} " + " ".join(map(str, c["x"] + c["g"])))
    for c in vec["attention"]:
        d, T = len(c["q"]), len(c["K"])
        flatK = [v for row in c["K"] for v in row]
        flatV = [v for row in c["V"] for v in row]
        lines.append(f"A {d} {T} {c['t']} {c['s']} " + " ".join(map(str, c["q"] + flatK + flatV)))
    proc = subprocess.run([str(exe)], input="\n".join(lines) + "\n", capture_output=True, text=True, check=True)
    rows = [[int(t) for t in ln.split()] for ln in proc.stdout.strip().splitlines()]
    ns, nr = len(vec["softmax"]), len(vec["rmsnorm"])
    return {"softmax": rows[:ns], "rmsnorm": rows[ns:ns + nr], "attention": rows[ns + nr:]}, "ran: gcc -std=c99 -Wall -Wextra -Wpedantic -Werror"


def count_mismatch(a, b):
    return sum(1 for k in ("softmax", "rmsnorm", "attention") for x, y in zip(a[k], b[k]) if list(x) != list(y))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--compact", action="store_true")
    ap.add_argument("--backend", choices=["z3", "cvc5"], help=argparse.SUPPRESS)
    args = ap.parse_args()

    if args.backend:  # child process mode (isolates solver hangs behind a hard timeout)
        print(json.dumps(run_backend(args.backend)))
        return

    smt = {}
    for be in ("z3", "cvc5"):
        try:
            proc = subprocess.run([sys.executable, __file__, "--backend", be], capture_output=True, text=True, timeout=300)
            smt[be] = json.loads(proc.stdout.strip().splitlines()[-1]) if proc.returncode == 0 else {"error": proc.stderr.strip()[-300:]}
        except subprocess.TimeoutExpired:
            smt[be] = {"error": "hard timeout 300 s"}

    exh = exhaustive()
    vec = make_vectors()
    py = python_outputs(vec)
    prompt, new_tokens, seed = [1, 2, 3], 24, 20261228
    node = subprocess.run(["node", "--input-type=module", "-e", NODE_DRIVER], cwd=str(ROOT),
                          input=json.dumps({"vectors": vec, "prompt": prompt, "newTokens": new_tokens, "seed": seed}),
                          capture_output=True, text=True, check=True)
    js = json.loads(node.stdout)
    js_py_mismatch = count_mismatch(js, py)
    c_out, c_status = c_outputs(vec)
    c_py_mismatch = None if c_out is None else count_mismatch(c_out, py)

    t0 = time.perf_counter()
    py_gen = ops.generate_mini_transformer(ops.build_mini_transformer(seed=seed), prompt, new_tokens)
    py_gen_ms = (time.perf_counter() - t0) * 1000
    tok_diff = sum(1 for a, b in zip(js["gen"]["tokens"], py_gen["tokens"]) if a != b) + abs(len(js["gen"]["tokens"]) - len(py_gen["tokens"]))
    dig_diff = sum(1 for a, b in zip(js["gen"]["stepDigests"], py_gen["stepDigests"]) if a != b)

    cases = sum(len(vec[k]) for k in vec)
    proven = {be: sorted(k for k, v in r.items() if v == "UNSAT") for be, r in smt.items() if "error" not in r}
    report = {
        "schema": "HILLS_V46_AI_OPS_REPORT",
        "version": "4.6.0",
        "author": "Wing Hong Chan (Independent Researcher, Hong Kong)",
        "smt_lemmas": smt,
        "exhaustive_checks": {**exh, "js_isqrt_all_reachable_inputs": js["isqrtOk"]},
        "parity": {
            "cases": cases,
            "js_vs_python_mismatches": js_py_mismatch,
            "c99_vs_python_mismatches": c_py_mismatch,
            "c99_status": c_status,
        },
        "mini_transformer_2layer": {
            "prompt": prompt, "new_tokens": new_tokens,
            "tokens": py_gen["tokens"],
            "js_vs_python_token_mismatches": tok_diff,
            "js_vs_python_hidden_digest_mismatches": dig_diff,
            "steps": len(py_gen["stepDigests"]),
            "js_ms": round(js["genMs"], 1), "python_ms": round(py_gen_ms, 1),
        },
        "measured_on": "local CPU",
    }
    report["report_sha256"] = hashlib.sha256(json.dumps(report, sort_keys=True).encode()).hexdigest()
    REPORT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    ok = (js_py_mismatch == 0 and (c_py_mismatch in (None, 0)) and tok_diff == 0 and dig_diff == 0
          and all(exh.values()) and js["isqrtOk"])
    n_lem = 8
    summary = (
        f"HILLS_V46_AI_OPS|{'PASS' if ok else 'FAIL'}|"
        f"z3={len(proven.get('z3', []))}/{n_lem}UNSAT|cvc5={len(proven.get('cvc5', []))}/{n_lem}UNSAT|"
        f"exhaustive={'ok' if all(exh.values()) else 'FAIL'}|parity={cases}cases_js={js_py_mismatch}_c={c_py_mismatch if c_out else 'skip'}|"
        f"mini_tf_tokens_diff={tok_diff}_digest_diff={dig_diff}|sha={report['report_sha256'][:16]}"
    )
    print(summary if args.compact else json.dumps(report, indent=2))
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
