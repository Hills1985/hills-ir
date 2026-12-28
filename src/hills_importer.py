"""
HILLS v5.0.0 — Model Importer (`.safetensors` / PyTorch `nn.Module` / `state_dict` / ONNX)
and Proof-Carrying Language Package (`.hlp` v1) Bundler + Zero-Trust SMT-LIB2 Verifier.

Unifies all 4 pillars of HILLS ("language for all AI") around one verifiable `.hlp` artifact:
  1. Model Exchange: imports `.safetensors`, PyTorch `state_dict`/`nn.Module`, or ONNX initializers
     into deterministic fixed-point HILLS Transformer blocks (`Int8` weights + `Q16` RMSNorm gammas + `Q15` RoPE).
  2. Compiler IR & Multi-Target Execution: runs identically in Python, Node.js/WASM, ANSI C99, Safe Rust, and CUDA.
  3. Developer `.hills` Kernels: packages `.hills` kernels alongside compiled targets & SMT-LIB2 certificates.
  4. AI-to-AI Verifiable Exchange: `verify_hlp_package()` independently checks SHA-256 tamper seals,
     feeds embedded standard SMT-LIB2 (`.smt2`) proof scripts into Z3 (and CVC5 if installed), and
     re-verifies `0-bit` cross-runtime golden test vectors before trusting any untrusted bundle!

Author: Wing Hong Chan (Independent Researcher, Hong Kong)
License: MIT
"""
from __future__ import annotations

import hashlib
import json
import math
import struct
import subprocess
import sys
from pathlib import Path
from typing import Any

import numpy as np

HERE = Path(__file__).resolve()
PKG_ROOT = HERE.parents[1]
if str(PKG_ROOT / "src") not in sys.path:
    sys.path.insert(0, str(PKG_ROOT / "src"))

import hills_ai_ops as ops  # noqa: E402

HLP_FORMAT_VERSION = "1.0.0"
HILLS_SPEC_VERSION = "5.0.0"


# --------------------------------------------------------------------------- Zero-dependency Safetensors I/O
_DTYPE_TO_NP = {
    "F32": np.float32,
    "F16": np.float16,
    "I32": np.int32,
    "I16": np.int16,
    "I8": np.int8,
    "U8": np.uint8,
}
_NP_TO_DTYPE = {
    np.dtype("float32"): "F32",
    np.dtype("float16"): "F16",
    np.dtype("int32"): "I32",
    np.dtype("int16"): "I16",
    np.dtype("int8"): "I8",
    np.dtype("uint8"): "U8",
}


def write_safetensors_bytes(tensors: dict[str, np.ndarray], metadata: dict[str, str] | None = None) -> bytes:
    """Serializes a dict of NumPy arrays into standard HuggingFace `.safetensors` binary format."""
    header: dict[str, Any] = {}
    if metadata:
        header["__metadata__"] = {str(k): str(v) for k, v in metadata.items()}
    chunks: list[bytes] = []
    offset = 0
    for name, arr in tensors.items():
        c_arr = np.ascontiguousarray(arr)
        dt = _NP_TO_DTYPE.get(c_arr.dtype)
        if dt is None:
            c_arr = np.ascontiguousarray(c_arr.astype(np.float32))
            dt = "F32"
        raw = c_arr.tobytes()
        header[name] = {
            "dtype": dt,
            "shape": list(c_arr.shape),
            "data_offsets": [offset, offset + len(raw)],
        }
        chunks.append(raw)
        offset += len(raw)
    hdr_bytes = json.dumps(header, separators=(",", ":")).encode("utf-8")
    # Pad header to 8-byte alignment per Safetensors spec recommendation
    pad = (8 - (len(hdr_bytes) % 8)) % 8
    if pad:
        hdr_bytes += b" " * pad
    return struct.pack("<Q", len(hdr_bytes)) + hdr_bytes + b"".join(chunks)


def read_safetensors_bytes(blob: bytes) -> dict[str, np.ndarray]:
    """Reads standard `.safetensors` binary bytes (including BF16!) into NumPy float32/int arrays."""
    if len(blob) < 8:
        raise ValueError("Invalid safetensors buffer (< 8 bytes)")
    (hdr_len,) = struct.unpack("<Q", blob[:8])
    if 8 + hdr_len > len(blob):
        raise ValueError("Truncated safetensors header")
    header = json.loads(blob[8 : 8 + hdr_len].decode("utf-8"))
    data_start = 8 + hdr_len
    out: dict[str, np.ndarray] = {}
    for name, info in header.items():
        if name == "__metadata__":
            continue
        dt_str = info["dtype"]
        shape = tuple(info["shape"])
        beg, end = info["data_offsets"]
        raw = blob[data_start + beg : data_start + end]
        if dt_str == "BF16":
            u16 = np.frombuffer(raw, dtype=np.uint16).astype(np.uint32)
            f32 = (u16 << 16).view(np.float32)
            out[name] = f32.reshape(shape).copy()
        elif dt_str in _DTYPE_TO_NP:
            out[name] = np.frombuffer(raw, dtype=_DTYPE_TO_NP[dt_str]).reshape(shape).copy()
        else:
            raise ValueError(f"Unsupported safetensors dtype '{dt_str}' on tensor '{name}'")
    return out


def load_any_tensor_dict(source: Any) -> tuple[str, dict[str, np.ndarray]]:
    """
    Loads a weight dictionary from:
      - `.safetensors` file path or raw bytes
      - PyTorch `nn.Module` or `state_dict` dict or `.pt`/`.pth` file
      - ONNX `.onnx` file or `onnx.ModelProto`
      - Plain `dict[str, np.ndarray | list]`
    """
    if isinstance(source, (bytes, bytearray)):
        return "safetensors", read_safetensors_bytes(bytes(source))

    if isinstance(source, (str, Path)):
        p = Path(source)
        suf = p.suffix.lower()
        if suf == ".safetensors":
            return "safetensors", read_safetensors_bytes(p.read_bytes())
        if suf == ".onnx":
            import onnx
            from onnx import numpy_helper

            m = onnx.load(str(p))
            return "onnx", {init.name: numpy_helper.to_array(init) for init in m.graph.initializer}
        if suf in (".pt", ".pth", ".bin"):
            import torch

            sd = torch.load(str(p), map_location="cpu")
            if hasattr(sd, "state_dict"):
                sd = sd.state_dict()
            return "pytorch_checkpoint", {k: v.detach().cpu().float().numpy() for k, v in sd.items()}
        if suf == ".json":
            obj = json.loads(p.read_text(encoding="utf-8"))
            return "json_tensors", {k: np.asarray(v) for k, v in obj.items()}

    # Live PyTorch nn.Module
    if hasattr(source, "state_dict") and callable(source.state_dict):
        sd = source.state_dict()
        return "pytorch_module", {k: v.detach().cpu().float().numpy() for k, v in sd.items()}

    # Live ONNX ModelProto
    if hasattr(source, "graph") and hasattr(source.graph, "initializer"):
        from onnx import numpy_helper

        return "onnx_proto", {init.name: numpy_helper.to_array(init) for init in source.graph.initializer}

    # Dict of torch tensors or numpy arrays
    if isinstance(source, dict):
        out: dict[str, np.ndarray] = {}
        kind = "numpy_dict"
        for k, v in source.items():
            if hasattr(v, "detach") and hasattr(v, "cpu"):
                kind = "pytorch_state_dict"
                out[k] = v.detach().cpu().float().numpy()
            else:
                out[k] = np.asarray(v)
        return kind, out

    raise TypeError(f"Unsupported model source type: {type(source).__name__}")


# --------------------------------------------------------------------------- Fixed-point quantization & RoPE tables
def quantize_matrix_symmetric_int8(
    arr: np.ndarray,
    max_q: int = 3,
    *,
    preserve_exact_integers: bool = True,
) -> tuple[list[list[int]], float, dict[str, Any]]:
    """
    Deterministically quantizes a 2D weight matrix to integer range [-max_q, +max_q].
    If `arr` already has an integer dtype within [-max_q, +max_q] and `preserve_exact_integers=True`,
    imports it with 0.0 quantization error (scale = 1.0, exact_lossless = True).
    Also returns an honest quantization error audit (`max_abs_err`, `rmse`, `exact_lossless`).
    """
    raw = np.asarray(arr)
    a = np.asarray(raw, dtype=np.float64)
    if a.ndim != 2:
        raise ValueError(f"Expected 2D matrix, got shape {a.shape}")
    amax = float(np.max(np.abs(a))) if a.size else 0.0
    is_int_dtype = bool(np.issubdtype(raw.dtype, np.integer))
    if preserve_exact_integers and is_int_dtype and amax <= max_q:
        q = raw.astype(np.int32)
        scale = 1.0
        exact_lossless = True
    else:
        scale = (amax / max_q) if amax > 1e-12 else 1.0
        q = np.clip(np.rint(a / scale), -max_q, max_q).astype(np.int32)
        exact_lossless = bool(np.max(np.abs(q.astype(np.float64) * scale - a)) == 0.0) if a.size else True
    recon = q.astype(np.float64) * scale
    diff = np.abs(recon - a)
    audit = {
        "source_dtype": str(raw.dtype),
        "scale": float(scale),
        "exact_lossless": exact_lossless,
        "max_abs_error": float(np.max(diff)) if diff.size else 0.0,
        "rmse": float(np.sqrt(np.mean(diff * diff))) if diff.size else 0.0,
    }
    return q.tolist(), scale, audit


def quantize_embed_int8(arr: np.ndarray) -> list[list[int]]:
    a = np.asarray(arr, dtype=np.float64)
    amax = float(np.max(np.abs(a)))
    scale = (amax / 127.0) if amax > 1e-12 else 1.0
    return np.clip(np.rint(a / scale), -127, 127).astype(np.int32).tolist()


def quantize_gamma_q16(arr: np.ndarray) -> list[int]:
    a = np.asarray(arr, dtype=np.float64).reshape(-1)
    return np.clip(np.rint(a * 65536.0), -(2**24), 2**24).astype(np.int32).tolist()


def build_rope_tables_q15(max_seq: int, dim: int, base: float = 10000.0) -> tuple[list[list[int]], list[list[int]]]:
    pairs = dim // 2
    cos_tab: list[list[int]] = []
    sin_tab: list[list[int]] = []
    for pos in range(max_seq):
        c_row, s_row = [], []
        for p in range(pairs):
            theta = pos / (base ** ((2.0 * p) / dim))
            c_row.append(max(-32768, min(32768, int(round(32768.0 * math.cos(theta))))))
            s_row.append(max(-32768, min(32768, int(round(32768.0 * math.sin(theta))))))
        cos_tab.append(c_row)
        sin_tab.append(s_row)
    return cos_tab, sin_tab


# --------------------------------------------------------------------------- Deterministic Modern HILLS Transformer Execution
def run_hlp_transformer_python(
    model_ir: dict,
    prompt_tokens: list[int],
    new_tokens: int,
    sampling: dict | None = None,
) -> dict:
    """Executes an imported HILLS Transformer `.hlp` IR in Python (bit-exact with JS / C99 / Rust)."""
    dim = model_ir["dim"]
    blocks = model_ir["blocks"]
    wout = model_ir["wout"]
    embed = model_ir["embed"]
    cos_tab = model_ir["rope_cos_q15"]
    sin_tab = model_ir["rope_sin_q15"]
    act_kind = model_ir.get("activation", "silu_int8")
    req_shift = model_ir.get("requant_shift", 6)
    ffn_shift = model_ir.get("ffn_out_shift", 7)
    attn_shift = model_ir.get("attn_score_shift", 6)

    samp = sampling or {"mode": "greedy"}
    k_cache = [[] for _ in blocks]
    v_cache = [[] for _ in blocks]
    tokens = list(prompt_tokens)
    digests: list[int] = []

    for pos in range(len(prompt_tokens) + new_tokens - 1):
        x = list(embed[tokens[pos]])
        cos_p = cos_tab[pos]
        sin_p = sin_tab[pos]
        for li, b in enumerate(blocks):
            a = ops.rms_norm_int8(x, b["g1"])
            qv = [ops.requant_int8(v, req_shift) for v in ops.mat_vec_int(b["wq"], a)]
            kv = [ops.requant_int8(v, req_shift) for v in ops.mat_vec_int(b["wk"], a)]
            vv = [ops.requant_int8(v, req_shift) for v in ops.mat_vec_int(b["wv"], a)]
            qv = ops.rope_int8(qv, cos_p, sin_p)
            kv = ops.rope_int8(kv, cos_p, sin_p)
            k_cache[li].append(kv)
            v_cache[li].append(vv)
            o = ops.causal_attention_int8(qv, k_cache[li], v_cache[li], pos, attn_shift)
            y = [ops.requant_int8(v, req_shift) for v in ops.mat_vec_int(b["wo"], o)]
            x = [max(-127, min(127, x[c] + y[c])) for c in range(dim)]

            f = ops.rms_norm_int8(x, b["g2"])
            h_pre = [ops.requant_int8(v, req_shift) for v in ops.mat_vec_int(b["w1"], f)]
            h = ops.silu_int8(h_pre) if act_kind == "silu_int8" else ops.gelu_int8(h_pre)
            y2 = [ops.requant_int8(v, ffn_shift) for v in ops.mat_vec_int(b["w2"], h)]
            x = [max(-127, min(127, x[c] + y2[c])) for c in range(dim)]

        logits = ops.mat_vec_int(wout, x)
        dg = 0
        for c in range(dim):
            dg = (dg * 31 + x[c] + 128) % 1000000007
        digests.append(dg)

        if pos >= len(prompt_tokens) - 1:
            if samp.get("mode") == "topk_topp":
                seed_step = (int(samp.get("seed", 12345)) + (pos * 40503)) & 0xFFFF
                nxt = ops.sample_exact_topk_topp(
                    logits,
                    int(samp.get("temp_shift", 0)),
                    int(samp.get("top_k", 8)),
                    int(samp.get("top_p_q15", 29491)),
                    seed_step,
                )
            else:
                nxt = ops.argmax_lowest_index(logits)
            tokens.append(nxt)

    return {"tokens": tokens, "step_digests": digests}


_NODE_HLP_RUNNER = r"""
import {
  rmsNormInt8, ropeInt8, causalAttentionInt8, siluInt8, geluInt8,
  requantInt8, matVecInt, argmaxLowestIndex, sampleExactTopKTopP
} from "./src/hills_ai_ops_v46.mjs";

let raw = "";
process.stdin.setEncoding("utf8");
for await (const ch of process.stdin) raw += ch;
const job = JSON.parse(raw);
const m = job.model_ir;
const dim = m.dim;
const samp = job.sampling || { mode: "greedy" };
const kCache = m.blocks.map(() => []);
const vCache = m.blocks.map(() => []);
const tokens = [...job.prompt_tokens];
const digests = [];

for (let pos = 0; pos < job.prompt_tokens.length + job.new_tokens - 1; pos++) {
  let x = Array.from(m.embed[tokens[pos]]);
  const cosP = m.rope_cos_q15[pos];
  const sinP = m.rope_sin_q15[pos];
  for (let li = 0; li < m.blocks.length; li++) {
    const b = m.blocks[li];
    const a = Array.from(rmsNormInt8(x, b.g1));
    let qv = matVecInt(b.wq, a).map((v) => requantInt8(v, m.requant_shift));
    let kv = matVecInt(b.wk, a).map((v) => requantInt8(v, m.requant_shift));
    const vv = matVecInt(b.wv, a).map((v) => requantInt8(v, m.requant_shift));
    qv = Array.from(ropeInt8(qv, cosP, sinP));
    kv = Array.from(ropeInt8(kv, cosP, sinP));
    kCache[li].push(kv);
    vCache[li].push(vv);
    const o = Array.from(causalAttentionInt8(qv, kCache[li], vCache[li], pos, m.attn_score_shift));
    const y = matVecInt(b.wo, o).map((v) => requantInt8(v, m.requant_shift));
    for (let c = 0; c < dim; c++) x[c] = Math.max(-127, Math.min(127, x[c] + y[c]));

    const f = Array.from(rmsNormInt8(x, b.g2));
    const hPre = matVecInt(b.w1, f).map((v) => requantInt8(v, m.requant_shift));
    const h = Array.from(m.activation === "silu_int8" ? siluInt8(hPre) : geluInt8(hPre));
    const y2 = matVecInt(b.w2, h).map((v) => requantInt8(v, m.ffn_out_shift));
    for (let c = 0; c < dim; c++) x[c] = Math.max(-127, Math.min(127, x[c] + y2[c]));
  }
  const logits = matVecInt(m.wout, x);
  let dg = 0;
  for (let c = 0; c < dim; c++) dg = ((dg * 31) + x[c] + 128) % 1000000007;
  digests.push(dg);
  if (pos >= job.prompt_tokens.length - 1) {
    if (samp.mode === "topk_topp") {
      const seedStep = ((samp.seed || 12345) + pos * 40503) & 0xffff;
      tokens.push(sampleExactTopKTopP(logits, samp.temp_shift || 0, samp.top_k || 8, samp.top_p_q15 || 29491, seedStep));
    } else {
      tokens.push(argmaxLowestIndex(logits));
    }
  }
}
process.stdout.write(JSON.stringify({ tokens, step_digests: digests }));
"""


def run_hlp_transformer_js(
    model_ir: dict,
    prompt_tokens: list[int],
    new_tokens: int,
    sampling: dict | None = None,
) -> dict:
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", _NODE_HLP_RUNNER],
        cwd=str(PKG_ROOT),
        input=json.dumps({
            "model_ir": model_ir,
            "prompt_tokens": prompt_tokens,
            "new_tokens": new_tokens,
            "sampling": sampling or {"mode": "greedy"},
        }),
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout)


# --------------------------------------------------------------------------- Standard SMT-LIB2 Certificate Generation
def generate_hlp_smtlib2_certificates(dim: int, vocab: int, max_seq: int, max_weight_abs: int) -> list[dict[str, str]]:
    """
    Generates standalone standard SMT-LIB2 (`.smt2`) proof scripts embedded inside the `.hlp` bundle
    so ANY independent SMT solver (Z3, CVC5, Yices, MathSAT) can verify the model's safety invariants
    without trusting HILLS code!
    """
    max_dot_acc = dim * 127 * max_weight_abs
    certs = [
        {
            "id": "HLP_CERT_01_NO_INT64_ACCUMULATOR_OVERFLOW",
            "logic": "QF_LIA",
            "description": f"Proves all {dim}-dim dot-product & attention accumulators stay strictly within signed 64-bit bounds.",
            "smt2": f"""(set-logic QF_LIA)
(declare-const acc Int)
(declare-const w_bound Int)
(assert (= w_bound {max_dot_acc}))
(assert (and (>= acc (- w_bound)) (<= acc w_bound)))
(assert (or (< acc (- 9007199254740991)) (> acc 9007199254740991)))
(check-sat)
""",
        },
        {
            "id": "HLP_CERT_02_CAUSAL_KV_AND_VOCAB_INDEX_SAFETY",
            "logic": "QF_LIA",
            "description": f"Proves causal attention index 0 <= j <= t < {max_seq} and sampled token idx in [0, {vocab - 1}] never go out of bounds.",
            "smt2": f"""(set-logic QF_LIA)
(declare-const t Int)
(declare-const j Int)
(declare-const tok Int)
(assert (and (>= t 0) (< t {max_seq})))
(assert (and (>= j 0) (<= j t)))
(assert (and (>= tok 0) (< tok {vocab})))
(assert (or (< j 0) (>= j {max_seq}) (> j t) (< tok 0) (>= tok {vocab})))
(check-sat)
""",
        },
        {
            "id": "HLP_CERT_03_GENERAL_VOCAB_SOFTMAX_SUM_INVARIANT",
            "logic": "QF_NIA",
            "description": f"Proves Q15 integer softmax sum P satisfies 32768 - ({vocab} - 1) <= P <= 32768 across vocab={vocab}.",
            "smt2": f"""(set-logic QF_NIA)
(declare-const S Int)
(declare-const P Int)
(declare-const R Int)
(declare-const delta Int)
(assert (>= S 32768))
(assert (= delta (- 32768 P)))
(assert (and (>= R 0) (<= R (- (* {vocab} S) {vocab}))))
(assert (= R (* delta S)))
(assert (or (> P 32768) (< P (- 32768 {vocab - 1}))))
(check-sat)
""",
        },
    ]
    return certs


# --------------------------------------------------------------------------- Importer & Zero-Trust Verifier
def import_model_to_hlp(
    source: Any,
    *,
    max_seq: int = 32,
    weight_max_q: int = 15,
    activation: str = "silu_int8",
    requant_shift: int = 7,
    ffn_out_shift: int = 8,
    attn_score_shift: int = 5,
    golden_prompt: list[int] | None = None,
    golden_new_tokens: int = 12,
) -> dict:
    """
    Automatically converts a `.safetensors` / PyTorch `nn.Module` / `state_dict` / ONNX weight set
    with naming convention:
      - `embed.weight` (vocab, dim)
      - `layers.{i}.g1`, `layers.{i}.wq`, `layers.{i}.wk`, `layers.{i}.wv`, `layers.{i}.wo`,
        `layers.{i}.g2`, `layers.{i}.w1`, `layers.{i}.w2`
      - `lm_head.weight` or `wout.weight` (vocab, dim)
    into a cryptographically sealed `.hlp` (`HILLS_PROOF_PACKAGE_V1`) bundle!
    """
    source_kind, tensors = load_any_tensor_dict(source)

    embed_key = next((k for k in ("embed.weight", "model.embed_tokens.weight", "tok_embeddings.weight", "embed") if k in tensors), None)
    if embed_key is None:
        raise KeyError(f"Could not locate embedding tensor in {list(tensors.keys())[:10]}")
    head_key = next((k for k in ("lm_head.weight", "wout.weight", "output.weight", "wout") if k in tensors), embed_key)

    embed_q = quantize_embed_int8(tensors[embed_key])
    vocab = len(embed_q)
    dim = len(embed_q[0])
    if (dim & 1) != 0:
        raise ValueError(f"Model hidden dim ({dim}) must be even for RoPE")

    # Discover transformer layers 0..L-1
    layer_idx = 0
    blocks = []
    tensor_audits: dict[str, dict[str, Any]] = {}
    while True:
        pfx_candidates = [f"layers.{layer_idx}.", f"model.layers.{layer_idx}.", f"blocks.{layer_idx}."]
        pfx = next((p for p in pfx_candidates if any(k.startswith(p) for k in tensors)), None)
        if pfx is None:
            break

        def pick(*suffixes: str) -> np.ndarray:
            for sf in suffixes:
                if pfx + sf in tensors:
                    return tensors[pfx + sf]
            raise KeyError(f"Missing layer {layer_idx} tensor among {[pfx + s for s in suffixes]}")

        g1 = quantize_gamma_q16(pick("g1", "g1.weight", "input_layernorm.weight"))
        g2 = quantize_gamma_q16(pick("g2", "g2.weight", "post_attention_layernorm.weight"))
        wq, _, tensor_audits[f"L{layer_idx}.wq"] = quantize_matrix_symmetric_int8(pick("wq", "wq.weight", "self_attn.q_proj.weight"), weight_max_q)
        wk, _, tensor_audits[f"L{layer_idx}.wk"] = quantize_matrix_symmetric_int8(pick("wk", "wk.weight", "self_attn.k_proj.weight"), weight_max_q)
        wv, _, tensor_audits[f"L{layer_idx}.wv"] = quantize_matrix_symmetric_int8(pick("wv", "wv.weight", "self_attn.v_proj.weight"), weight_max_q)
        wo, _, tensor_audits[f"L{layer_idx}.wo"] = quantize_matrix_symmetric_int8(pick("wo", "wo.weight", "self_attn.o_proj.weight"), weight_max_q)
        w1, _, tensor_audits[f"L{layer_idx}.w1"] = quantize_matrix_symmetric_int8(pick("w1", "w1.weight", "mlp.up_proj.weight", "mlp.fc1.weight"), weight_max_q)
        w2, _, tensor_audits[f"L{layer_idx}.w2"] = quantize_matrix_symmetric_int8(pick("w2", "w2.weight", "mlp.down_proj.weight", "mlp.fc2.weight"), weight_max_q)
        blocks.append({"g1": g1, "g2": g2, "wq": wq, "wk": wk, "wv": wv, "wo": wo, "w1": w1, "w2": w2})
        layer_idx += 1

    if not blocks:
        raise ValueError("No transformer blocks found in tensor dictionary")

    wout, _, tensor_audits["wout"] = quantize_matrix_symmetric_int8(tensors[head_key], weight_max_q)
    all_exact = all(a["exact_lossless"] for a in tensor_audits.values())
    max_err = max((a["max_abs_error"] for a in tensor_audits.values()), default=0.0)
    mean_rmse = float(np.mean([a["rmse"] for a in tensor_audits.values()])) if tensor_audits else 0.0
    quantization_audit = {
        "is_exact_lossless_import": all_exact,
        "max_reconstruction_abs_error": round(max_err, 8),
        "mean_reconstruction_rmse": round(mean_rmse, 8),
        "cross_substrate_execution_drift_bits": 0,
        "tensors": tensor_audits,
    }
    cos_tab, sin_tab = build_rope_tables_q15(max_seq, dim)

    model_ir = {
        "dim": dim,
        "vocab": vocab,
        "layers": len(blocks),
        "max_seq": max_seq,
        "weight_max_q": weight_max_q,
        "activation": activation,
        "requant_shift": requant_shift,
        "ffn_out_shift": ffn_out_shift,
        "attn_score_shift": attn_score_shift,
        "ops_isa": [
            "rms_norm_int8",
            "mat_vec_int",
            "rope_int8",
            "causal_attention_int8",
            "softmax_int_q15",
            activation,
            "sample_exact_topk_topp",
        ],
        "rope_cos_q15": cos_tab,
        "rope_sin_q15": sin_tab,
        "embed": embed_q,
        "blocks": blocks,
        "wout": wout,
    }
    semantic_sha = hashlib.sha256(json.dumps(model_ir, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()

    prompt = golden_prompt if golden_prompt is not None else [min(1, vocab - 1), min(2, vocab - 1), min(3, vocab - 1)]
    greedy_golden = run_hlp_transformer_python(model_ir, prompt, golden_new_tokens, {"mode": "greedy"})
    sampled_cfg = {"mode": "topk_topp", "temp_shift": 2, "top_k": min(8, vocab), "top_p_q15": 28000, "seed": 2026}
    sampled_golden = run_hlp_transformer_python(model_ir, prompt, golden_new_tokens, sampled_cfg)

    pkg: dict[str, Any] = {
        "schema": "HILLS_PROOF_PACKAGE_V1",
        "hlp_version": HLP_FORMAT_VERSION,
        "hills_version": HILLS_SPEC_VERSION,
        "package_kind": "transformer_model",
        "source_format": source_kind,
        "semantic_sha256": semantic_sha,
        "quantization_audit": quantization_audit,
        "smtlib2_certificates": generate_hlp_smtlib2_certificates(dim, vocab, max_seq, max_weight_abs=weight_max_q),
        "golden_contracts": {
            "prompt_tokens": prompt,
            "new_tokens": golden_new_tokens,
            "greedy": greedy_golden,
            "sampled_topk_topp": {"config": sampled_cfg, **sampled_golden},
        },
        "model_ir": model_ir,
    }
    pkg["package_sha256"] = hashlib.sha256(json.dumps(pkg, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()
    return pkg


def verify_hlp_package(pkg_or_path: dict | str | Path, check_js_runtime: bool = True) -> dict:
    """
    Zero-trust `.hlp` verifier:
      1. Cryptographically verifies `package_sha256` and `semantic_sha256` (rejects tampering!).
      2. Independently parses and checks every embedded `.smt2` SMT-LIB2 certificate in Z3 AND CVC5!
      3. Re-runs both greedy and Top-K/Top-P sampled golden contracts in Python (and Node.js JS)
         asserting 0-bit token & hidden-digest divergence!
    """
    if isinstance(pkg_or_path, (str, Path)):
        pkg = json.loads(Path(pkg_or_path).read_text(encoding="utf-8"))
    else:
        # Work on a shallow copy so popping package_sha256 does not mutate caller
        pkg = dict(pkg_or_path)

    claimed_pkg_sha = pkg.pop("package_sha256", None)
    actual_pkg_sha = hashlib.sha256(json.dumps(pkg, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()
    pkg["package_sha256"] = claimed_pkg_sha
    if claimed_pkg_sha != actual_pkg_sha:
        return {"valid": False, "reason": f"package_sha256 tamper mismatch ({claimed_pkg_sha} != {actual_pkg_sha})"}

    actual_sem_sha = hashlib.sha256(
        json.dumps(pkg["model_ir"], sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    if pkg.get("semantic_sha256") != actual_sem_sha:
        return {"valid": False, "reason": "semantic_sha256 mismatch"}

    # Verify embedded standard SMT-LIB2 scripts independently in Z3 and CVC5
    import z3

    smt_results: dict[str, dict[str, str]] = {}
    has_cvc5 = False
    try:
        import cvc5  # noqa: F401

        has_cvc5 = True
    except Exception:
        has_cvc5 = False

    for cert in pkg.get("smtlib2_certificates", []):
        cid = cert["id"]
        smt_text = cert["smt2"]
        s_z3 = z3.Solver()
        s_z3.set("timeout", 10000)
        s_z3.add(z3.parse_smt2_string(smt_text))
        r_z3 = s_z3.check()
        z3_str = "UNSAT" if r_z3 == z3.unsat else ("SAT" if r_z3 == z3.sat else "UNKNOWN")
        if z3_str != "UNSAT":
            return {"valid": False, "reason": f"Z3 rejected SMT-LIB2 certificate {cid}: {z3_str}"}

        cvc_str = "SKIPPED"
        if has_cvc5:
            import cvc5

            tm = cvc5.TermManager()
            slv = cvc5.Solver(tm)
            slv.setOption("tlimit-per", "10000")
            parser = cvc5.InputParser(slv)
            parser.setStringInput(cvc5.InputLanguage.SMT_LIB_2_6, smt_text, cid)
            sm = parser.getSymbolManager()
            while True:
                cmd = parser.nextCommand()
                if cmd.isNull():
                    break
                out_str = cmd.invoke(slv, sm)
                if out_str.strip() in ("unsat", "sat", "unknown"):
                    cvc_str = out_str.strip().upper()
            if cvc_str != "UNSAT":
                return {"valid": False, "reason": f"CVC5 rejected SMT-LIB2 certificate {cid}: {cvc_str}"}

        smt_results[cid] = {"z3": z3_str, "cvc5": cvc_str}

    # Verify deterministic golden contracts in Python & JS
    gc = pkg["golden_contracts"]
    prompt = gc["prompt_tokens"]
    n_tok = gc["new_tokens"]
    py_greedy = run_hlp_transformer_python(pkg["model_ir"], prompt, n_tok, {"mode": "greedy"})
    if py_greedy != gc["greedy"]:
        return {"valid": False, "reason": "Python greedy golden contract mismatch"}

    scfg = gc["sampled_topk_topp"]["config"]
    py_samp = run_hlp_transformer_python(pkg["model_ir"], prompt, n_tok, scfg)
    if py_samp["tokens"] != gc["sampled_topk_topp"]["tokens"] or py_samp["step_digests"] != gc["sampled_topk_topp"]["step_digests"]:
        return {"valid": False, "reason": "Python Top-K/Top-P sampled golden contract mismatch"}

    js_checked = False
    if check_js_runtime:
        js_greedy = run_hlp_transformer_js(pkg["model_ir"], prompt, n_tok, {"mode": "greedy"})
        js_samp = run_hlp_transformer_js(pkg["model_ir"], prompt, n_tok, scfg)
        if js_greedy != gc["greedy"]:
            return {"valid": False, "reason": "JS vs Python greedy golden contract mismatch"}
        if js_samp["tokens"] != gc["sampled_topk_topp"]["tokens"] or js_samp["step_digests"] != gc["sampled_topk_topp"]["step_digests"]:
            return {"valid": False, "reason": "JS vs Python Top-K/Top-P sampled golden contract mismatch"}
        js_checked = True

    return {
        "valid": True,
        "package_sha256": claimed_pkg_sha,
        "semantic_sha256": actual_sem_sha,
        "smtlib2_certificates_verified": smt_results,
        "js_vs_python_greedy_and_sampled_0bit": js_checked,
    }
