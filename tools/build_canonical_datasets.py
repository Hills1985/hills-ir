#!/usr/bin/env python3
"""
HILLS Canonical Dataset Builder & Verifier (Two-Tier Provenance Policy).

Tier A (Raw, Immutable): datasets_v8/, datasets_v91/, datasets_v92/, datasets_v93/ (if present)
Tier B (Canonical, Version-Free): datasets/*.csv + datasets/MANIFEST.json

Unified Canonical Schema:
  kernel,configuration,compiler,host,run_idx,ns_per_eval,fnv1a_hex,xor_checksum,source_file,source_row

Preserves exact numeric strings from raw CSVs (no re-rounding). Deterministic across runs.
Usage:
  python tools/build_canonical_datasets.py          # build canonical CSVs + MANIFEST.json
  python tools/build_canonical_datasets.py --verify # validate MANIFEST, headers, hashes, and value equality
"""
import argparse
import csv
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "datasets"
MANIFEST_PATH = OUT_DIR / "MANIFEST.json"

CANONICAL_HEADER = [
    "kernel",
    "configuration",
    "compiler",
    "host",
    "run_idx",
    "ns_per_eval",
    "fnv1a_hex",
    "xor_checksum",
    "source_file",
    "source_row",
]


def sha256_file(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def load_json(rel: str):
    p = ROOT / rel
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


def parse_v8_k3(raw_path: Path, env: dict):
    host = f"{env.get('os', '')} | {env.get('cpu', '')}"
    gcc_v = env.get("gcc", "gcc")
    clang_v = env.get("clang", "clang")
    rows = []
    with raw_path.open("r", encoding="utf-8", newline="") as f:
        rdr = csv.DictReader(f)
        for idx, r in enumerate(rdr, start=1):
            b = r["baseline"]
            comp = clang_v if "clang" in b.lower() else gcc_v
            rows.append([
                "K3", b, comp, host, r["run_idx"], r["ns_per_eval"],
                "", r["checksum"], raw_path.relative_to(ROOT).as_posix(), str(idx),
            ])
    return rows


def parse_v8_all6(raw_path: Path, env: dict):
    host = f"{env.get('os', '')} | {env.get('cpu', '')}"
    gcc_v = env.get("gcc", "gcc")
    clang_v = env.get("clang", "clang")
    rows = []
    with raw_path.open("r", encoding="utf-8", newline="") as f:
        rdr = csv.DictReader(f)
        for idx, r in enumerate(rdr, start=1):
            cfg = r["config"]
            comp = clang_v if "clang" in cfg.lower() else gcc_v
            rows.append([
                r["kernel"], cfg, comp, host, r["run_idx"], r["ns_per_eval"],
                "", r["checksum"], raw_path.relative_to(ROOT).as_posix(), str(idx),
            ])
    return rows


def parse_fair_csv(raw_path: Path, env: dict):
    host = f"{env.get('os', '')} | {env.get('cpu', '')}"
    gcc_v = env.get("gcc", "gcc")
    clang_v = env.get("clang", "clang")
    rows = []
    with raw_path.open("r", encoding="utf-8", newline="") as f:
        rdr = csv.DictReader(f)
        for idx, r in enumerate(rdr, start=1):
            b = r["baseline"]
            comp = clang_v if "clang" in b.lower() else gcc_v
            rows.append([
                r["kernel"], b, comp, host, r["run_idx"], r["ns_per_eval"],
                r["fnv1a_hex"], r["xor_checksum"], raw_path.relative_to(ROOT).as_posix(), str(idx),
            ])
    return rows


def write_canonical(out_path: Path, rows):
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8", newline="\n") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(CANONICAL_HEADER)
        w.writerows(rows)


def build_all():
    r_v8 = load_json("proofs/hills_v80_benchmark_receipt.json")
    r_v91 = load_json("proofs/hills_v91_fair_all6_n30_receipt.json")
    r_v92 = load_json("proofs/hills_v92_fair_all6_linux_receipt.json")
    r_v93 = load_json("proofs/hills_v93_unified_fair_all6_receipt.json")

    specs = [
        {
            "canonical": "datasets/k3_baselines_linux_n30.csv",
            "raw": "datasets_v8/k3_baselines_n30_raw.csv",
            "receipt": "proofs/hills_v80_benchmark_receipt.json",
            "receipt_data": r_v8,
            "parser": parse_v8_k3,
            "paper_backing": "Table III (K3 detailed multi-baseline statistics, GCC 15.2 / Clang 21.1, n=30)",
            "kernels": ["K3"],
            "n_runs": 30,
            "evals_per_run": 500000,
            "checksum_definition": "Timed-loop XOR accumulator over 500,000 deterministic xorshift32 int32 outputs (units: ns/eval). FNV-1a cross-checked in all6_fair_baselines_linux_n30.csv.",
            "notes": "Single co-located GitHub-hosted Ubuntu 24.04 runner (GCC 15.2.0 / Clang 21.1.8).",
        },
        {
            "canonical": "datasets/all6_hills_linux_n30.csv",
            "raw": "datasets_v8/all6_kernels_n30_raw.csv",
            "receipt": "proofs/hills_v80_benchmark_receipt.json",
            "receipt_data": r_v8,
            "parser": parse_v8_all6,
            "paper_backing": "Legacy HILLS-only six-kernel Linux n=30 latency reference (GCC 15.2 / Clang 21.1)",
            "kernels": ["K1", "K2", "K3", "K4", "K5", "K6"],
            "n_runs": 30,
            "evals_per_run": 500000,
            "checksum_definition": "Timed-loop XOR accumulator over 500,000 outputs (units: ns/eval).",
            "notes": "Single-host Linux CI; K2/K4/K5 evaluate projected lane 0.",
        },
        {
            "canonical": "datasets/all6_fair_baselines_windows_n30.csv",
            "raw": "datasets_v91/fair_all6_n30_raw.csv",
            "receipt": "proofs/hills_v91_fair_all6_n30_receipt.json",
            "receipt_data": r_v91,
            "parser": parse_fair_csv,
            "paper_backing": "Second-host Windows MinGW GCC 16.2.0 six-kernel fair-baseline replication (cited in Sec. V)",
            "kernels": ["K1", "K2", "K3", "K4", "K5", "K6"],
            "n_runs": 30,
            "evals_per_run": 500000,
            "checksum_definition": "Untimed byte-wise 32-bit FNV-1a over 500,000 int32 outputs + timed-loop XOR accumulator (units: ns/eval).",
            "notes": "Second-host Windows x86-64 replication; compare within-host ratios only; K2/K4/K5 evaluate projected lane 0.",
        },
        {
            "canonical": "datasets/all6_fair_baselines_linux_n30.csv",
            "raw": "datasets_v92/fair_all6_linux_n30_raw.csv",
            "receipt": "proofs/hills_v92_fair_all6_linux_receipt.json",
            "receipt_data": r_v92,
            "parser": parse_fair_csv,
            "paper_backing": "Table IV (Single-host Linux six-kernel fair baselines, GCC 13.3.0 / Clang 18.1.3, n=30)",
            "kernels": ["K1", "K2", "K3", "K4", "K5", "K6"],
            "n_runs": 30,
            "evals_per_run": 500000,
            "checksum_definition": "Untimed byte-wise 32-bit FNV-1a over 500,000 int32 outputs + timed-loop XOR accumulator (units: ns/eval).",
            "notes": "Single co-located GitHub-hosted Ubuntu 24.04 runner (AMD EPYC 9V74); K2/K4/K5 evaluate projected lane 0.",
        },
    ]

    if (ROOT / "datasets_v93/unified_fair_all6_n30_raw.csv").exists() and r_v93:
        specs.append({
            "canonical": "datasets/all6_unified_naive32_linux_n30.csv",
            "raw": "datasets_v93/unified_fair_all6_n30_raw.csv",
            "receipt": "proofs/hills_v93_unified_fair_all6_receipt.json",
            "receipt_data": r_v93,
            "parser": parse_fair_csv,
            "paper_backing": "Unified single-host Linux GCC 15 / Clang 21 six-kernel fair baselines including unprotected naive32 failure-mode baseline",
            "kernels": ["K1", "K2", "K3", "K4", "K5", "K6"],
            "n_runs": 30,
            "evals_per_run": 500000,
            "checksum_definition": "Untimed byte-wise 32-bit FNV-1a over 500,000 int32 outputs + timed-loop XOR accumulator (units: ns/eval).",
            "notes": "Single co-located GitHub-hosted Ubuntu 24.04 runner using gcc:15 and silkeh/clang:21 containers; K2/K4/K5 evaluate projected lane 0.",
        })

    canonical_entries = []
    raw_entries = []

    for sp in specs:
        raw_p = ROOT / sp["raw"]
        out_p = ROOT / sp["canonical"]
        env = sp["receipt_data"].get("environment", {})
        rows = sp["parser"](raw_p, env)
        write_canonical(out_p, rows)

        c_sha = sha256_file(out_p)
        r_sha = sha256_file(raw_p)
        compilers = {k: env[k] for k in ("gcc", "clang") if k in env}
        canonical_entries.append({
            "path": sp["canonical"],
            "sha256": c_sha,
            "row_count": len(rows),
            "header": CANONICAL_HEADER,
            "paper_backing": sp["paper_backing"],
            "kernels": sp["kernels"],
            "n_runs": sp["n_runs"],
            "evals_per_run": sp["evals_per_run"],
            "host_os": env.get("os", "unknown"),
            "host_cpu": env.get("cpu", "unknown"),
            "compilers": compilers,
            "checksum_definition": sp["checksum_definition"],
            "units": "ns_per_eval",
            "source_dataset": sp["raw"],
            "source_sha256": r_sha,
            "source_receipt": sp["receipt"],
            "notes": sp["notes"],
        })
        raw_entries.append({
            "path": sp["raw"],
            "sha256": r_sha,
            "row_count": len(rows),
            "receipt": sp["receipt"],
            "receipt_timestamp_utc": sp["receipt_data"].get("timestamp_utc", "unknown"),
        })

    manifest = {
        "schema": "hills_canonical_datasets_manifest_v1",
        "snapshot_version": "9.2.0",
        "policy": "Two-tier provenance: raw versioned CSVs (datasets_v8/, datasets_v91/, datasets_v92/, datasets_v93/) are immutable evidence; canonical datasets/*.csv are deterministically derived via tools/build_canonical_datasets.py.",
        "canonical_schema": CANONICAL_HEADER,
        "canonical_datasets": canonical_entries,
        "raw_datasets": raw_entries,
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"BUILT_CANONICAL_DATASETS|count={len(canonical_entries)}")
    for e in canonical_entries:
        print(f"  {e['path']} | rows={e['row_count']} | sha256={e['sha256']}")


def verify_all():
    if not MANIFEST_PATH.exists():
        print("FAIL: datasets/MANIFEST.json missing", file=sys.stderr)
        sys.exit(1)
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    errors = []

    for e in manifest["canonical_datasets"]:
        cp = ROOT / e["path"]
        rp = ROOT / e["source_dataset"]
        if not cp.exists():
            errors.append(f"Missing canonical file: {e['path']}")
            continue
        if not rp.exists():
            errors.append(f"Missing raw file: {e['source_dataset']}")
            continue
        if sha256_file(cp) != e["sha256"]:
            errors.append(f"SHA-256 mismatch for {e['path']}")
        if sha256_file(rp) != e["source_sha256"]:
            errors.append(f"Raw SHA-256 mismatch for {e['source_dataset']}")
        with cp.open("r", encoding="utf-8", newline="") as f:
            rdr = csv.reader(f)
            hdr = next(rdr)
            c_rows = list(rdr)
        if hdr != CANONICAL_HEADER:
            errors.append(f"Header mismatch in {e['path']}: {hdr}")
        with rp.open("r", encoding="utf-8", newline="") as f:
            r_rdr = csv.DictReader(f)
            r_rows = list(r_rdr)
        if len(c_rows) != len(r_rows) or len(c_rows) != e["row_count"]:
            errors.append(f"Row count mismatch in {e['path']}: canonical={len(c_rows)} raw={len(r_rows)} manifest={e['row_count']}")
        # Exact value equality on ns_per_eval and run_idx
        for i, (cr, rr) in enumerate(zip(c_rows, r_rows), start=1):
            if cr[4] != rr["run_idx"] or cr[5] != rr["ns_per_eval"]:
                errors.append(f"Value mismatch in {e['path']} row {i}")
                break

    if errors:
        for err in errors:
            print("VERIFY_ERR:", err, file=sys.stderr)
        sys.exit(1)
    print(f"CANONICAL_DATASETS_VERIFY_PASS|datasets={len(manifest['canonical_datasets'])}|all_hashes_and_values_exact=True")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--verify", action="store_true")
    args = ap.parse_args()
    if args.verify:
        verify_all()
    else:
        build_all()


if __name__ == "__main__":
    main()
