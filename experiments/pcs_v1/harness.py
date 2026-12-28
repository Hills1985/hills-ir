"""
Proof-Carrying Skills experiment v1 — prompt generator and grader.

Groups (same 20 specs, same feedback budget of up to 3 rounds):
  A  plain Python + the AI's own unit tests (TESTS list). The AI "ships" when its own tests pass.
  B  HILLS Python subset + hills_portable checker. The AI "ships" when the checker says PROVEN or TESTED.

Neither group ever sees the hidden oracle. Feedback for the next round is only what the group's own
validation reports (failing own tests for A, checker counterexample + fix for B).

Hidden oracle grading: exhaustive when the input domain is small, otherwise boundary combinations plus
deterministic random inputs. Group A code runs with 32-bit-checked integers, so an intermediate value
outside [-2^31, 2^31 - 1] counts as a bug (the spec requires 32-bit deployment).

Key metric: SILENT BUG = shipped by the group's own validation but wrong according to the hidden oracle.

Usage:
  python harness.py prompts                 # write prompts/A/*.md and prompts/B/*.md
  python harness.py grade answers/<model>   # grade answers/<model>/{A,B}/T01_r1.py ...
  python harness.py feedback answers/<model> A T03 1   # next-round message for that answer
  python harness.py selftest                # validate the grader with reference + simulated answers

Author: Wing Hong Chan (Independent Researcher, Hong Kong)
License: MIT
"""
from __future__ import annotations

import itertools
import json
import random
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(ROOT / "src"))

import hills_portable_core as core  # noqa: E402
from tasks import COMMON, TASKS  # noqa: E402

EXHAUSTIVE_MAX = 50_000
BOUNDARY_MAX = 3_000
RANDOM_N = 3_000
A_TIMEOUT_S = 60

A_RUNNER = r'''
import json, sys
MIN, MAX = -(2**31), 2**31 - 1
class Overflow32(Exception):
    pass
class I32(int):
    def _c(self, v):
        if v < MIN or v > MAX:
            raise Overflow32(v)
        return I32(v)
def _bin(name, check):
    def f(self, o):
        if isinstance(o, bool) or not isinstance(o, int):
            return NotImplemented
        v = getattr(int, name)(int(self), int(o))
        if v is NotImplemented:
            return v
        return self._c(v) if check else I32(v)
    return f
for nm, chk in (("__add__", 1), ("__radd__", 1), ("__sub__", 1), ("__rsub__", 1), ("__mul__", 1), ("__rmul__", 1),
                ("__floordiv__", 1), ("__rfloordiv__", 1), ("__mod__", 1), ("__rmod__", 1), ("__lshift__", 1),
                ("__rlshift__", 1), ("__rshift__", 0), ("__rrshift__", 0), ("__and__", 0), ("__rand__", 0),
                ("__or__", 0), ("__ror__", 0), ("__xor__", 0), ("__rxor__", 0)):
    setattr(I32, nm, _bin(nm, chk))
I32.__neg__ = lambda s: s._c(-int(s))
I32.__pos__ = lambda s: s
I32.__abs__ = lambda s: s._c(abs(int(s)))
job = json.loads(sys.stdin.read())
out = {"load_error": None, "outputs": [], "tests": None}
ns = {"__name__": "candidate"}
try:
    exec(compile(job["src"], "candidate.py", "exec"), ns)
    fn = ns[job["name"]]
except Exception as e:
    out["load_error"] = f"{type(e).__name__}: {e}"
    print(json.dumps(out)); sys.exit(0)
for args in job["inputs"]:
    try:
        r = fn(*[I32(a) for a in args])
        if isinstance(r, bool) or not isinstance(r, int):
            out["outputs"].append({"err": f"non-int result {type(r).__name__}"})
        else:
            out["outputs"].append(int(r))
    except Overflow32 as e:
        out["outputs"].append({"err": f"32-bit overflow ({e.args[0]})"})
    except Exception as e:
        out["outputs"].append({"err": f"{type(e).__name__}: {e}"})
tests = ns.get("TESTS")
if isinstance(tests, (list, tuple)):
    res = []
    for t in tests:
        try:
            args, exp = t
            got = fn(*args)
            res.append({"args": list(args), "expected": exp, "got": got if isinstance(got, int) else repr(got), "ok": got == exp})
        except Exception as e:
            res.append({"args": repr(t), "ok": False, "error": f"{type(e).__name__}: {e}"})
    out["tests"] = res
print(json.dumps(out))
'''


# ---------------------------------------------------------------- inputs and oracle
def task_inputs(t: dict) -> list[list[int]]:
    ranges = [(lo, hi) for _, lo, hi in t["params"]]
    size = 1
    for lo, hi in ranges:
        size *= hi - lo + 1
    if size <= EXHAUSTIVE_MAX:
        return [list(x) for x in itertools.product(*[range(lo, hi + 1) for lo, hi in ranges])]
    cands = []
    for lo, hi in ranges:
        s = {lo, hi, lo + 1, hi - 1, (lo + hi) // 2}
        for v in (-2, -1, 0, 1, 2, 3, 7, 100, -100, 360, -360, 65535, 46341, 46340, 2**30, -(2**30)):
            if lo <= v <= hi:
                s.add(v)
        cands.append(sorted(s))
    inputs = [list(x) for x in itertools.islice(itertools.product(*cands), BOUNDARY_MAX)]
    rng = random.Random(int(t["id"][1:]) * 7919)
    inputs += [[rng.randint(lo, hi) for lo, hi in ranges] for _ in range(RANDOM_N)]
    return inputs


_INPUT_CACHE: dict[str, tuple[list, list]] = {}


def inputs_and_oracle(t: dict) -> tuple[list, list]:
    if t["id"] not in _INPUT_CACHE:
        ins = task_inputs(t)
        _INPUT_CACHE[t["id"]] = (ins, [t["oracle"](*a) for a in ins])
    return _INPUT_CACHE[t["id"]]


def compare(t: dict, outputs: list) -> dict:
    ins, exp = inputs_and_oracle(t)
    for a, got, want in zip(ins, outputs, exp):
        if isinstance(got, dict) or got != want:
            return {"correct": False, "first_failure": {"args": dict(zip([p for p, _, _ in t["params"]], a)),
                                                        "expected": want, "got": got}, "cases": len(ins)}
    return {"correct": True, "cases": len(ins)}


# ---------------------------------------------------------------- group graders
def grade_a(t: dict, src: str) -> dict:
    ins, _ = inputs_and_oracle(t)
    try:
        p = subprocess.run([sys.executable, "-c", A_RUNNER], input=json.dumps({"src": src, "name": t["name"], "inputs": ins}),
                           capture_output=True, text=True, timeout=A_TIMEOUT_S)
        res = json.loads(p.stdout)
    except subprocess.TimeoutExpired:
        return {"group": "A", "correct": False, "shipped": False, "own_validation": "timeout", "first_failure": "timeout"}
    except Exception as e:
        return {"group": "A", "correct": False, "shipped": False, "own_validation": f"runner error {e}"}
    if res["load_error"]:
        return {"group": "A", "correct": False, "shipped": False, "own_validation": "load_error", "first_failure": res["load_error"]}
    tests = res["tests"] or []
    shipped = all(x["ok"] for x in tests)
    cmp = compare(t, res["outputs"])
    return {"group": "A", "shipped": shipped, "own_validation": f"{sum(x['ok'] for x in tests)}/{len(tests)} own tests pass",
            "own_tests": tests, **cmp}


def grade_b(t: dict, src: str) -> dict:
    rep = core.check_source(src, use_z3=True)
    shipped = rep["status"] in ("PROVEN", "TESTED")
    if rep.get("stage") == "front_end":
        return {"group": "B", "correct": False, "shipped": False, "own_validation": "front_end_error",
                "checker": rep, "first_failure": rep["errors"][0]}
    ir, _ = core.lower(src)
    if ir["name"] != t["name"] or len(ir["params"]) != len(t["params"]):
        return {"group": "B", "correct": False, "shipped": shipped, "own_validation": rep["status"], "checker": rep,
                "first_failure": f"wrong name/arity: {ir['name']}({len(ir['params'])})"}
    ins, _ = inputs_and_oracle(t)
    outs = []
    for a in ins:
        try:
            outs.append(core.interpret(ir, a))
        except Exception as e:  # pragma: no cover
            outs.append({"err": str(e)})
    cmp = compare(t, outs)
    return {"group": "B", "shipped": shipped, "own_validation": rep["status"], "checker": rep, **cmp}


def classify(g: dict) -> str:
    if g["correct"] and g["shipped"]:
        return "correct_shipped"
    if g["correct"] and not g["shipped"]:
        return "false_alarm"
    if not g["correct"] and g["shipped"]:
        return "SILENT_BUG"
    return "caught"


# ---------------------------------------------------------------- prompts and feedback
PROMPT_CARD = (ROOT / "docs" / "HILLS_AI_PROMPT_CARD.md").read_text(encoding="utf-8")


def spec_block(t: dict) -> str:
    params = ", ".join(t["params"][i][0] for i in range(len(t["params"])))
    ranges = "\n".join(f"- {n}: {lo} to {hi}" for n, lo, hi in t["params"])
    return (f"Function name: {t['name']}({params})\n\nSpecification: {t['spec']}\n\nInput ranges:\n{ranges}\n\n"
            f"Result range: {t['out'][0]} to {t['out'][1]}\n\n{COMMON}\n")


def prompt_a(t: dict) -> str:
    return ("Write a Python function for the specification below.\n\n" + spec_block(t) +
            "\nAlso write your own unit tests as a module-level list named TESTS of ((args...), expected) pairs, "
            "for example TESTS = [((1, 2), 3), ...]. Write at least 6 tests that you believe cover the tricky cases.\n"
            "Reply with ONE Python code block containing the function and TESTS only.\n")


def prompt_b(t: dict) -> str:
    return (PROMPT_CARD + "\n---\n\nWrite a HILLS kernel for the specification below. Use the given input ranges "
            "in @requires and the result range in @ensures (or @allow_wrap if the spec asks for 32-bit wrap-around).\n\n"
            + spec_block(t) + "\nReply with ONE Python code block containing the decorated function only.\n")


def feedback(g: dict) -> str:
    if g["group"] == "A":
        if g.get("own_validation") == "load_error":
            return f"Your code failed to load: {g['first_failure']}. Fix it and reply with the full code block again."
        bad = [x for x in g.get("own_tests", []) if not x["ok"]]
        if not bad:
            return "All of your own tests pass. (No further feedback.)"
        lines = "\n".join(f"- args {x['args']}: expected {x.get('expected')}, got {x.get('got', x.get('error'))}" for x in bad[:5])
        return f"Some of your own tests fail:\n{lines}\nFix the code (or the tests if they are wrong) and reply with the full code block again."
    rep = g["checker"]
    if rep.get("stage") == "front_end":
        lines = "\n".join(f"- line {e['line']}: {e['message']}. Fix: {e['fix']}" for e in rep["errors"][:5])
        return f"The HILLS checker rejected the code:\n{lines}\nReply with the full corrected code block."
    if rep["status"] == "FAIL":
        return f"The HILLS checker found a counterexample:\n{rep['fix']}\nReply with the full corrected code block."
    return f"The HILLS checker reports {rep['status']}. (No further feedback.)"


# ---------------------------------------------------------------- grading a model directory
def grade_model(model_dir: Path) -> dict:
    out = {"model": model_dir.name, "groups": {}}
    for grp in ("A", "B"):
        rows = []
        for t in TASKS:
            rounds = sorted((model_dir / grp).glob(f"{t['id']}_r*.py"), key=lambda p: int(p.stem.split("_r")[1]))
            if not rounds:
                continue
            per = []
            for rp in rounds:
                src = rp.read_text(encoding="utf-8")
                g = grade_a(t, src) if grp == "A" else grade_b(t, src)
                per.append({"round": int(rp.stem.split("_r")[1]), "class": classify(g), "correct": g["correct"],
                            "shipped": g["shipped"], "own_validation": g.get("own_validation"),
                            "first_failure": g.get("first_failure")})
                if g["shipped"]:
                    break  # the group would stop iterating once its own validation passes
            rows.append({"task": t["id"], "rounds": per, "final": per[-1]})
        n = len(rows)
        if not n:
            continue
        r1 = [r["rounds"][0] for r in rows]
        fin = [r["final"] for r in rows]
        out["groups"][grp] = {
            "tasks": n,
            "correct_round1": sum(x["correct"] for x in r1),
            "correct_final": sum(x["correct"] for x in fin),
            "silent_bugs_round1": sum(x["class"] == "SILENT_BUG" for x in r1),
            "silent_bugs_final": sum(x["class"] == "SILENT_BUG" for x in fin),
            "caught_final_not_shipped": sum(x["class"] == "caught" for x in fin),
            "false_alarms_final": sum(x["class"] == "false_alarm" for x in fin),
            "rows": rows,
        }
    return out


def write_prompts() -> None:
    for grp, fn in (("A", prompt_a), ("B", prompt_b)):
        d = HERE / "prompts" / grp
        d.mkdir(parents=True, exist_ok=True)
        for t in TASKS:
            (d / f"{t['id']}.md").write_text(fn(t), encoding="utf-8")
    print(f"PROMPTS|A={len(TASKS)}|B={len(TASKS)}|dir={HERE / 'prompts'}")


def selftest() -> dict:
    import shutil
    import tempfile
    base = Path(tempfile.mkdtemp(prefix="pcs-selftest-"))
    for model, pick in (("reference", lambda t, g: t[f"ref_{g}"]),
                        ("naive_SIMULATED", lambda t, g: t[f"naive_{g}"] or t[f"ref_{g}"])):
        for grp in ("a", "b"):
            d = base / model / grp.upper()
            d.mkdir(parents=True)
            for t in TASKS:
                src = pick(t, grp)
                if grp == "a":
                    src += "\nTESTS = " + repr([(tuple(lo for _, lo, _ in t["params"]), t["oracle"](*[lo for _, lo, _ in t["params"]]))]) + "\n"
                    if model.startswith("naive"):
                        src = src.split("\nTESTS =")[0] + "\nTESTS = []\n"
                (d / f"{t['id']}_r1.py").write_text(src, encoding="utf-8")
    res = {m: grade_model(base / m) for m in ("reference", "naive_SIMULATED")}
    shutil.rmtree(base, ignore_errors=True)
    return res


def summary_line(res: dict) -> str:
    parts = []
    for m, r in res.items():
        for g, s in r["groups"].items():
            parts.append(f"{m}/{g}: correct {s['correct_final']}/{s['tasks']}, silent bugs {s['silent_bugs_final']}, "
                         f"caught {s['caught_final_not_shipped']}, false alarms {s['false_alarms_final']}")
    return "\n".join(parts)


def main(argv: list[str]) -> int:
    if not argv or argv[0] == "prompts":
        write_prompts()
        return 0
    if argv[0] == "grade":
        res = grade_model(Path(argv[1]))
        (Path(argv[1]) / "grade.json").write_text(json.dumps(res, indent=2, default=str), encoding="utf-8")
        print(summary_line({res["model"]: res}))
        return 0
    if argv[0] == "feedback":
        model_dir, grp, tid, rnd = Path(argv[1]), argv[2], argv[3], argv[4]
        t = next(x for x in TASKS if x["id"] == tid)
        src = (model_dir / grp / f"{tid}_r{rnd}.py").read_text(encoding="utf-8")
        g = grade_a(t, src) if grp == "A" else grade_b(t, src)
        print(feedback(g))
        return 0
    if argv[0] == "selftest":
        res = selftest()
        (HERE / "selftest_report.json").write_text(json.dumps(res, indent=2, default=str), encoding="utf-8")
        print(summary_line(res))
        ref_ok = all(s["correct_final"] == s["tasks"] for s in res["reference"]["groups"].values())
        return 0 if ref_ok else 1
    print(__doc__)
    return 2


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
