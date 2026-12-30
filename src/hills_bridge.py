"""
HILLS v4.5.0 — Python Bridge & JSON Shell for Hybrid AI Skills.

Lets any Python skill script call a Z3-verifiable `.hills` kernel in one line:

    from hills_bridge import load_kernel
    score = load_kernel("kernels/game_score.hills")
    print(score(12, 3, 5, 40))                 # -> int, bit-exact with .wasm / C / Rust
    print(score.call_json({"args": [12, 3, 5, 40]}))

CLI (JSON in / JSON out, for skills written in any language):

    python hills_bridge.py run kernels/game_score.hills --args "[12,3,5,40]"
    python hills_bridge.py run kernels/game_score.hills --batch inputs.json
    echo '{"args":[12,3,5,40]}' | python hills_bridge.py run kernels/game_score.hills
    python hills_bridge.py parity kernels/game_score.hills --samples 2000
    python hills_bridge.py info kernels/game_score.hills

Compilation needs Node.js >= 20 once per unique source; the generated pure-Python
target is cached by source SHA-256, so later calls need no Node at all.

Author: Wing Hong Chan (Independent Researcher, Hong Kong)
License: MIT
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import random
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, Iterable, Sequence

BRIDGE_VERSION = "6.0.0"
_PKG_ROOT = Path(__file__).resolve().parents[1]
_I32_MIN, _I32_MAX = -(2**31), 2**31 - 1

_COMPILE_JS = r"""
import { compileNarrowWaistAll11 } from "./src/index.mjs";
let src = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) src += chunk;
const b = compileNarrowWaistAll11(src, "auto");
const params = (b.ir.params || []).map((p) => (typeof p === "string" ? p : p.name));
process.stdout.write(JSON.stringify({
  name: b.ir.name,
  params,
  semanticSha256: b.semanticSha256,
  dialect: b.dialect,
  python: b.targets.python,
  wasmB64: Buffer.from(b.targets.wasm).toString("base64"),
}));
"""

_WASM_RUN_JS = r"""
let raw = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) raw += chunk;
const job = JSON.parse(raw);
const mod = await WebAssembly.instantiate(Buffer.from(job.wasmB64, "base64"));
const fn = mod.instance.exports[job.name];
const out = job.inputs.map((args) => fn(...args) | 0);
process.stdout.write(JSON.stringify(out));
"""


class HillsBridgeError(RuntimeError):
    """Raised for compile, argument or parity failures (message is human-readable)."""


def sanitize_bridge_i32(val: Any, label: str = "arg", *, null_as: int | None = None) -> int:
    """Strict Host I/O Boundary Guard (`v5.8.0`): rejects SQL NULL/None, R NA, bool, float, NaN, and >32-bit ints."""
    if val is None or val in ("NA", "NULL"):
        if null_as is not None:
            return sanitize_bridge_i32(null_as, label)
        raise HillsBridgeError(f"arg '{label}' received None/NULL/NA; clean SQL NULL or pass null_as")
    if isinstance(val, bool):
        raise HillsBridgeError(f"arg '{label}' received bool; pass explicit int 0 or 1")
    if isinstance(val, str):
        s = val.strip()
        if not s or not (s.isdigit() or (s[0] == "-" and s[1:].isdigit())):
            raise HillsBridgeError(f"arg '{label}'={val!r} is not a clean integer string")
        iv = int(s, 10)
    elif isinstance(val, int):
        iv = int(val)
    else:
        raise HillsBridgeError(f"arg '{label}' must be an int, got {type(val).__name__}")
    if iv < _I32_MIN or iv > _I32_MAX:
        raise HillsBridgeError(f"arg '{label}'={iv} outside i32 range [{_I32_MIN}, {_I32_MAX}]")
    return iv


def det_rand32(seed: int, tick: int) -> int:
    """Stateless Counter-Based Deterministic 32-Bit Bijective PRNG (`v5.8.0`)."""
    def h32(u: int) -> int:
        u = (u ^ (u >> 16)) & 0xFFFFFFFF
        u = (u * 0x85EBCA6B) & 0xFFFFFFFF
        u = (u ^ (u >> 13)) & 0xFFFFFFFF
        u = (u * 0xC2B2AE35) & 0xFFFFFFFF
        return (u ^ (u >> 16)) & 0xFFFFFFFF

    s = sanitize_bridge_i32(seed, "seed") & 0xFFFFFFFF
    t = sanitize_bridge_i32(tick, "tick") & 0xFFFFFFFF
    r = h32((s ^ h32((t ^ 0x9E3779B9) & 0xFFFFFFFF)) & 0xFFFFFFFF)
    return r - 0x100000000 if (r & 0x80000000) else r


def _cache_dir() -> Path:
    base = os.environ.get("HILLS_CACHE_DIR")
    d = Path(base) if base else Path.home() / ".cache" / "hills-ir"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _node() -> str:
    exe = shutil.which("node")
    if not exe:
        raise HillsBridgeError(
            "Node.js >= 20 is required to compile a new .hills source "
            "(cached kernels run in pure Python without Node)."
        )
    return exe


def _run_node(script: str, stdin_text: str) -> str:
    proc = subprocess.run(
        [_node(), "--input-type=module", "-e", script],
        cwd=str(_PKG_ROOT),
        input=stdin_text,
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    if proc.returncode != 0:
        msg = (proc.stderr or proc.stdout).strip().splitlines()
        tail = next((ln for ln in reversed(msg) if "HILLS" in ln or "Error" in ln), msg[-1] if msg else "")
        raise HillsBridgeError(f"HILLS compile/run failed: {tail}")
    return proc.stdout


def compile_source(source: str, use_cache: bool = True) -> dict:
    """Compile `.hills` / Python / TS / C99 surface source; returns the cached bundle dict."""
    key = hashlib.sha256(source.encode("utf-8")).hexdigest()
    cache_file = _cache_dir() / f"{key}.json"
    if use_cache and cache_file.is_file():
        bundle = json.loads(cache_file.read_text(encoding="utf-8"))
        if bundle.get("bridgeVersion") == BRIDGE_VERSION:
            bundle["cacheHit"] = True
            return bundle
    bundle = json.loads(_run_node(_COMPILE_JS, source))
    bundle["bridgeVersion"] = BRIDGE_VERSION
    bundle["sourceSha256"] = key
    cache_file.write_text(json.dumps(bundle), encoding="utf-8")
    bundle["cacheHit"] = False
    return bundle


class HillsKernel:
    """A compiled HILLS kernel callable from Python with strict i32 argument checking."""

    def __init__(self, bundle: dict):
        self.bundle = bundle
        self.name: str = bundle["name"]
        self.params: list[str] = list(bundle.get("params") or [])
        self.semantic_sha256: str = bundle["semanticSha256"]
        ns: dict[str, Any] = {"__name__": f"hills_kernel_{self.name}"}
        exec(compile(bundle["python"], f"<hills:{self.name}>", "exec"), ns)  # generated by HILLS compiler
        self._fn = ns[self.name]

    def _check(self, args: Sequence[Any]) -> list[int]:
        if self.params and len(args) != len(self.params):
            raise HillsBridgeError(
                f"{self.name} expects {len(self.params)} args {self.params}, got {len(args)}"
            )
        out = []
        for i, a in enumerate(args):
            if isinstance(a, bool) or not isinstance(a, int):
                label = self.params[i] if i < len(self.params) else i
                raise HillsBridgeError(f"arg '{label}' must be an int, got {type(a).__name__}")
            if a < _I32_MIN or a > _I32_MAX:
                raise HillsBridgeError(f"arg {a} outside i32 range")
            out.append(a)
        return out

    def __call__(self, *args: int, **kwargs: int) -> int:
        if kwargs:
            missing = [p for p in self.params if p not in kwargs]
            if args or missing:
                raise HillsBridgeError(f"use either positional args or all named args {self.params}")
            args = tuple(kwargs[p] for p in self.params)
        return int(self._fn(*self._check(args)))

    def call_json(self, payload: dict | str) -> dict:
        """JSON shell: {"args":[...]} or {"named":{...}} or {"batch":[[...],...]}."""
        if isinstance(payload, str):
            payload = json.loads(payload)
        base = {"kernel": self.name, "semantic_sha256": self.semantic_sha256}
        if "batch" in payload:
            return {**base, "results": [self(*row) for row in payload["batch"]]}
        if "named" in payload:
            return {**base, "result": self(**payload["named"])}
        return {**base, "result": self(*payload.get("args", []))}

    def run_wasm(self, inputs: Iterable[Sequence[int]]) -> list[int]:
        """Run the same kernel's `.wasm` target in Node (V8) for cross-target parity checks."""
        job = {"name": self.name, "wasmB64": self.bundle["wasmB64"], "inputs": [list(r) for r in inputs]}
        return json.loads(_run_node(_WASM_RUN_JS, json.dumps(job)))

    def parity(self, samples: int = 1000, seed: int = 20261228, lo: int = -100000, hi: int = 100000) -> dict:
        """Random + boundary inputs: Python target vs .wasm target; returns mismatch count."""
        rng = random.Random(seed)
        n = len(self.params)
        edges = [0, 1, -1, lo, hi, _I32_MAX, _I32_MIN]
        inputs = [[edges[(i + k) % len(edges)] for k in range(n)] for i in range(len(edges))]
        inputs += [[rng.randint(lo, hi) for _ in range(n)] for _ in range(samples)]
        py_out = [self(*row) for row in inputs]
        wasm_out = self.run_wasm(inputs)
        bad = [i for i, (a, b) in enumerate(zip(py_out, wasm_out)) if a != b]
        return {
            "kernel": self.name,
            "cases": len(inputs),
            "mismatches": len(bad),
            "first_mismatch": None if not bad else {"args": inputs[bad[0]], "python": py_out[bad[0]], "wasm": wasm_out[bad[0]]},
        }


def load_kernel(path_or_source: str | os.PathLike, use_cache: bool = True) -> HillsKernel:
    """Load a kernel from a file path or from inline source text."""
    s = str(path_or_source)
    is_path = False
    if len(s) < 4096 and "\n" not in s and "{" not in s:
        try:
            is_path = Path(s).is_file()
        except (OSError, ValueError):
            is_path = False
    text = Path(s).read_text(encoding="utf-8") if is_path else s
    return HillsKernel(compile_source(text, use_cache=use_cache))


def _main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="hills_bridge", description="HILLS Python bridge / JSON shell")
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run", help="run a kernel (JSON out)")
    r.add_argument("kernel")
    r.add_argument("--args", help='JSON list, e.g. "[1,2,3]"')
    r.add_argument("--batch", help="JSON file with a list of arg lists")
    p = sub.add_parser("parity", help="Python vs .wasm 0-bit parity check")
    p.add_argument("kernel")
    p.add_argument("--samples", type=int, default=1000)
    i = sub.add_parser("info", help="kernel name, params, semantic SHA-256")
    i.add_argument("kernel")
    a = ap.parse_args(argv)

    try:
        k = load_kernel(a.kernel)
        if a.cmd == "info":
            out = {"kernel": k.name, "params": k.params, "semantic_sha256": k.semantic_sha256,
                   "bridge_version": BRIDGE_VERSION, "cache_hit": k.bundle.get("cacheHit", False)}
        elif a.cmd == "parity":
            out = k.parity(samples=a.samples)
        elif a.batch:
            out = k.call_json({"batch": json.loads(Path(a.batch).read_text(encoding="utf-8"))})
        elif a.args:
            out = k.call_json({"args": json.loads(a.args)})
        else:
            out = k.call_json(sys.stdin.read() or "{}")
        print(json.dumps(out, ensure_ascii=False))
        return 0 if out.get("mismatches", 0) == 0 else 1
    except (HillsBridgeError, json.JSONDecodeError, KeyError) as e:
        print(json.dumps({"error": str(e)}, ensure_ascii=False))
        return 2


if __name__ == "__main__":
    raise SystemExit(_main())
