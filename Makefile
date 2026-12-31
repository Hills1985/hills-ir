.PHONY: verify artifacts proofs mutation clean

verify:
	node tests/verify_v63_avionics_do178c_misra_q3232_space.mjs
	python proofs/prove_v63_seq_div_sqrt_unbounded.py
	node tools/emit_v64_verified_artifacts.mjs
	python proofs/run_v64_mutation_ablation.py

artifacts:
	node tools/emit_v64_verified_artifacts.mjs

proofs:
	python proofs/prove_v63_seq_div_sqrt_unbounded.py

mutation:
	python proofs/run_v64_mutation_ablation.py
