# Proof-Carrying Skills experiment v1

Question: when an AI writes small integer functions for 32-bit targets, does writing them in the HILLS subset
with the portable checker (group B) ship fewer **silent bugs** than writing plain Python with the AI's own
unit tests (group A)?

- **Silent bug** = the group's own validation accepts the code (A: its own tests pass; B: checker says
  PROVEN or TESTED), but the hidden oracle finds a wrong output, a 32-bit overflow, or a crash.
- 20 tasks (`tasks.py`), each with a trap: boundary clamping, 32-bit overflow, signed division and remainder,
  zero / edge cases, or bounded loops. Both groups get the same specification text.
- Up to 3 rounds per task. Feedback comes only from the group's own validation (failing own tests for A,
  checker counterexample for B). Nobody sees the oracle.
- Hidden oracle: exhaustive when the input domain is at most 50,000 combinations, otherwise up to 3,000
  boundary combinations plus 3,000 deterministic random inputs. Group A runs with 32-bit-checked integers.

## Files

| File | Purpose |
| :--- | :--- |
| `tasks.py` | 20 tasks: spec, ranges, oracle, reference solutions (A and B), simulated mistakes |
| `harness.py` | `prompts`, `grade`, `feedback`, `selftest` |
| `prompts/A/*.md`, `prompts/B/*.md` | exact prompts to give each AI |
| `answers/<model>/<A|B>/T01_r1.py` | where collected answers go (`_r2`, `_r3` for later rounds) |

## Grader validation (`python harness.py selftest`)

| Answer set | Group | Correct | Silent bugs | Caught | False alarms |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Reference solutions | A | 20/20 | 0 | 0 | 0 |
| Reference solutions | B | 20/20 | 0 | 0 | 0 |
| Simulated typical mistakes | A | 10/20 | 10 | 0 | 0 |
| Simulated typical mistakes | B | 12/20 | 1 | 7 | 1 |

The simulated rows are **hand-written mistakes used only to check the grader**. They are not results from any
AI model and must not be reported as such.

Observations from the simulated run that the real study must check:
- Group B can still ship a silent bug when the logic is wrong but stays inside the declared `@ensures` range
  (T08: truncating division where the spec asks for floor). HILLS only proves what is written in the contract.
- Group B can raise a false alarm when wrap-around is intended but `@allow_wrap` is missing (T20).

## Protocol for real models

1. `python harness.py prompts`
2. For each model and group, paste `prompts/<group>/Txx.md` into a **new chat** (no shared history), save the code
   block as `answers/<model>/<group>/Txx_r1.py`.
3. If the group's own validation fails, run `python harness.py feedback answers/<model> <group> Txx 1`, paste the
   message into the same chat, save the reply as `Txx_r2.py`; repeat up to round 3.
4. `python harness.py grade answers/<model>` writes `grade.json`.
5. Record model name, version or date, temperature (if known) and interface (web or API) for every run.
