---
name: hybrid-game-score
description: Example hybrid skill. Computes a round score with a verified HILLS kernel called from Python. Use when a game round result must be scored identically on every platform. Do NOT trigger for general chat.
---

# hybrid-game-score (HILLS hybrid skill example)

## When
- A game round ends and the score must be identical in Python tools, the browser (`.wasm`), and other targets.

## Steps
1. Run `python scripts/score_round.py --hits <n> --misses <n> --combo <n> --time-left <sec>`.
2. Read the JSON output: `score`, `kernel_sha256`, `parity_mismatches`.
3. Only report the score if `parity_mismatches == 0`.

## Layout
- `SKILL.md` — instructions for the AI (natural language)
- `scripts/score_round.py` — Python glue: argument parsing, JSON output
- `../skill_kernels/game_score.hills` — the scoring rule itself, compiled by HILLS (bit-exact across 9 targets)

## Do / Do not
- Do change scoring rules only in `game_score.hills`, then rerun the parity check.
- Do not re-implement the formula in Python; always call the kernel.
