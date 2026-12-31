#!/usr/bin/env bash
set -euo pipefail

echo "=== [1/4] HILLS v6.4 Avionics DO-178C MC/DC, MISRA C:2023 & Q32.32 Verification ==="
node tests/verify_v63_avionics_do178c_misra_q3232_space.mjs

echo "=== [2/4] Unbounded Z3 48-Cycle Radix-2 qdiv16 & 24-Cycle qsqrt16 Proofs ==="
python proofs/prove_v63_seq_div_sqrt_unbounded.py

echo "=== [3/4] Emit Verified .hills/.c/.h/.v/.sby/.lean Artifacts & Dedup Ratios ==="
node tools/emit_v64_verified_artifacts.mjs

echo "=== [4/4] Run 60-Mutant + 12-Benign-Control Ablation Experiment (n=5) ==="
python proofs/run_v64_mutation_ablation.py

echo "=== HILLS v6.4 REPRODUCE_ALL PASS ==="
