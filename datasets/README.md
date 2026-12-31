# HILLS Canonical Benchmark Datasets (`datasets/`)

This directory provides the **version-free, public-facing canonical benchmark datasets** for the HILLS IEEE Embedded Systems Letters manuscript (snapshot `v9.2.0`).

## Two-Tier Provenance Policy

1. **Tier A — Raw Versioned Evidence (Immutable)**:
   - `datasets_v8/`, `datasets_v91/`, `datasets_v92/` (and `datasets_v93/` when present), together with `proofs/hills_v80_*`, `proofs/hills_v90_*`, `proofs/hills_v91_*`, `proofs/hills_v92_*`, and raw tool logs are **immutable archival evidence**.
   - They are never hand-edited, deleted, or renamed because automated receipts and scripts reference them directly.
2. **Tier B — Canonical Public Layer (Derived)**:
   - All CSV files in `datasets/` and [`datasets/MANIFEST.json`](./MANIFEST.json) are deterministically derived from Tier A raw CSVs and receipts by [`tools/build_canonical_datasets.py`](../tools/build_canonical_datasets.py).
   - No numeric value is rounded, filtered, or hand-edited during conversion.

## Unified Canonical Schema

Every CSV in `datasets/` uses the exact same 10-column header:

```text
kernel,configuration,compiler,host,run_idx,ns_per_eval,fnv1a_hex,xor_checksum,source_file,source_row
```

### Old-to-New Column Mapping

| Raw Dataset | Raw Columns | Mapping to Canonical Columns |
| :--- | :--- | :--- |
| `datasets_v8/k3_baselines_n30_raw.csv` | `baseline,run_idx,ns_per_eval,checksum` | `kernel="K3"`, `configuration=baseline`, `compiler` from `hills_v80_benchmark_receipt.json`, `fnv1a_hex=""`, `xor_checksum=checksum` |
| `datasets_v8/all6_kernels_n30_raw.csv` | `kernel,config,run_idx,ns_per_eval,checksum` | `kernel=kernel`, `configuration=config`, `compiler` from `hills_v80_benchmark_receipt.json`, `fnv1a_hex=""`, `xor_checksum=checksum` |
| `datasets_v91/fair_all6_n30_raw.csv` | `kernel,baseline,run_idx,ns_per_eval,fnv1a_hex,xor_checksum` | `kernel=kernel`, `configuration=baseline`, `compiler` from `hills_v91_fair_all6_n30_receipt.json`, `fnv1a_hex`, `xor_checksum` |
| `datasets_v92/fair_all6_linux_n30_raw.csv` | `kernel,baseline,run_idx,ns_per_eval,fnv1a_hex,xor_checksum` | `kernel=kernel`, `configuration=baseline`, `compiler` from `hills_v92_fair_all6_linux_receipt.json`, `fnv1a_hex`, `xor_checksum` |

## Rebuild & Machine-Checkable Verification

```bash
python tools/build_canonical_datasets.py
python tools/build_canonical_datasets.py --verify
```

Two consecutive runs produce byte-identical CSVs and identical SHA-256 digests in `datasets/MANIFEST.json`.
