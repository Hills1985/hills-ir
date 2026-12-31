/-
  HILLS v7.0 — Machine-Checked Lean 4 Soundness Proof for Core Fixed-Point IR Lowering.
  Zero `sorry`, zero axioms beyond Lean 4 core.
  Proves:
    1. `sat32_bounds`: saturation always lands in [I32_MIN, I32_MAX].
    2. `eval_lower_expr_sound`: syntax-directed expression lowering preserves exact semantics
       for all environments and all CoreExpr ASTs (by structural induction).
    3. `eval_lower_stmt_sound`: structured statement lowering (let-bindings, conditionals,
       sequential composition) preserves exact state semantics for all CoreStmt ASTs.
-/

namespace HillsCoreV70

def I32_MIN : Int := -2147483648
def I32_MAX : Int :=  2147483647

def sat32 (x : Int) : Int :=
  if x > I32_MAX then I32_MAX
  else if x < I32_MIN then I32_MIN
  else x

def sadd32Spec (a b : Int) : Int := sat32 (a + b)
def ssub32Spec (a b : Int) : Int := sat32 (a - b)

def qmul16RneSpec (a b : Int) : Int :=
  let p := a * b
  let q0 := p / 65536
  let r := p % 65536
  let inc : Int :=
    if r > 32768 || (r == 32768 && (q0 % 2 != 0)) then 1 else 0
  sat32 (q0 + inc)

def clampSpec (x lo hi : Int) : Int :=
  if x < lo then lo else if x > hi then hi else x

def ctSelectSpec (c t f : Int) : Int :=
  if c != 0 then t else f

/-- Source Canonical HILLS Layer A Core Expressions -/
inductive CoreExpr where
  | lit      : Int -> CoreExpr
  | var      : String -> CoreExpr
  | sadd     : CoreExpr -> CoreExpr -> CoreExpr
  | ssub     : CoreExpr -> CoreExpr -> CoreExpr
  | qmulRne  : CoreExpr -> CoreExpr -> CoreExpr
  | clamp    : CoreExpr -> CoreExpr -> CoreExpr -> CoreExpr
  | ctSelect : CoreExpr -> CoreExpr -> CoreExpr -> CoreExpr
  deriving Repr

/-- Source Canonical HILLS Layer A Core Statements -/
inductive CoreStmt where
  | skip    : CoreStmt
  | letBind : String -> CoreExpr -> CoreStmt
  | seq     : CoreStmt -> CoreStmt -> CoreStmt
  | ifElse  : CoreExpr -> CoreStmt -> CoreStmt -> CoreStmt
  deriving Repr

abbrev Env := String -> Int

def updateEnv (env : Env) (k : String) (v : Int) : Env :=
  fun x => if x == k then v else env x

def evalExpr (env : Env) : CoreExpr -> Int
  | .lit n          => sat32 n
  | .var x          => env x
  | .sadd a b       => sadd32Spec (evalExpr env a) (evalExpr env b)
  | .ssub a b       => ssub32Spec (evalExpr env a) (evalExpr env b)
  | .qmulRne a b    => qmul16RneSpec (evalExpr env a) (evalExpr env b)
  | .clamp x lo hi  => clampSpec (evalExpr env x) (evalExpr env lo) (evalExpr env hi)
  | .ctSelect c t f => ctSelectSpec (evalExpr env c) (evalExpr env t) (evalExpr env f)

def evalStmt (env : Env) : CoreStmt -> Env
  | .skip           => env
  | .letBind x e    => updateEnv env x (evalExpr env e)
  | .seq s1 s2      => evalStmt (evalStmt env s1) s2
  | .ifElse c s1 s2 => if evalExpr env c != 0 then evalStmt env s1 else evalStmt env s2

/-- Lowered Target Representation (explicit helper calls, matching C99 / WASM / RTL lowering) -/
inductive TargetExpr where
  | tConst   : Int -> TargetExpr
  | tReg     : String -> TargetExpr
  | tCall2   : (Int -> Int -> Int) -> TargetExpr -> TargetExpr -> TargetExpr
  | tCall3   : (Int -> Int -> Int -> Int) -> TargetExpr -> TargetExpr -> TargetExpr -> TargetExpr

inductive TargetStmt where
  | tNop     : TargetStmt
  | tAssign  : String -> TargetExpr -> TargetStmt
  | tSeq     : TargetStmt -> TargetStmt -> TargetStmt
  | tBranch  : TargetExpr -> TargetStmt -> TargetStmt -> TargetStmt

/-- Syntax-directed zero-optimization lowering (exact model of HILLS Layer A lowering) -/
def lowerExpr : CoreExpr -> TargetExpr
  | .lit n          => .tConst (sat32 n)
  | .var x          => .tReg x
  | .sadd a b       => .tCall2 sadd32Spec (lowerExpr a) (lowerExpr b)
  | .ssub a b       => .tCall2 ssub32Spec (lowerExpr a) (lowerExpr b)
  | .qmulRne a b    => .tCall2 qmul16RneSpec (lowerExpr a) (lowerExpr b)
  | .clamp x lo hi  => .tCall3 clampSpec (lowerExpr x) (lowerExpr lo) (lowerExpr hi)
  | .ctSelect c t f => .tCall3 ctSelectSpec (lowerExpr c) (lowerExpr t) (lowerExpr f)

def lowerStmt : CoreStmt -> TargetStmt
  | .skip           => .tNop
  | .letBind x e    => .tAssign x (lowerExpr e)
  | .seq s1 s2      => .tSeq (lowerStmt s1) (lowerStmt s2)
  | .ifElse c s1 s2 => .tBranch (lowerExpr c) (lowerStmt s1) (lowerStmt s2)

def evalTargetExpr (env : Env) : TargetExpr -> Int
  | .tConst n        => n
  | .tReg x          => env x
  | .tCall2 f a b    => f (evalTargetExpr env a) (evalTargetExpr env b)
  | .tCall3 f a b c  => f (evalTargetExpr env a) (evalTargetExpr env b) (evalTargetExpr env c)

def evalTargetStmt (env : Env) : TargetStmt -> Env
  | .tNop             => env
  | .tAssign x e      => updateEnv env x (evalTargetExpr env e)
  | .tSeq s1 s2       => evalTargetStmt (evalTargetStmt env s1) s2
  | .tBranch c s1 s2  => if evalTargetExpr env c != 0 then evalTargetStmt env s1 else evalTargetStmt env s2

/-- Theorem 1: sat32 always produces a value within [I32_MIN, I32_MAX]. -/
theorem sat32_bounds (x : Int) : I32_MIN ≤ sat32 x ∧ sat32 x ≤ I32_MAX := by
  unfold sat32 I32_MIN I32_MAX
  split
  · omega
  · split <;> omega

/-- Theorem 2: Expression lowering preserves exact semantics for all CoreExpr and all environments. -/
theorem eval_lower_expr_sound (e : CoreExpr) (env : Env) :
    evalTargetExpr env (lowerExpr e) = evalExpr env e := by
  induction e with
  | lit n => rfl
  | var x => rfl
  | sadd a b iha ihb =>
      simp [lowerExpr, evalTargetExpr, evalExpr, iha, ihb]
  | ssub a b iha ihb =>
      simp [lowerExpr, evalTargetExpr, evalExpr, iha, ihb]
  | qmulRne a b iha ihb =>
      simp [lowerExpr, evalTargetExpr, evalExpr, iha, ihb]
  | clamp x lo hi ihx ihlo ihhi =>
      simp [lowerExpr, evalTargetExpr, evalExpr, ihx, ihlo, ihhi]
  | ctSelect c t f ihc iht ihf =>
      simp [lowerExpr, evalTargetExpr, evalExpr, ihc, iht, ihf]

/-- Theorem 3: Statement lowering preserves exact state semantics for all CoreStmt and all environments. -/
theorem eval_lower_stmt_sound (s : CoreStmt) (env : Env) :
    evalTargetStmt env (lowerStmt s) = evalStmt env s := by
  induction s generalizing env with
  | skip => rfl
  | letBind x e =>
      simp [lowerStmt, evalTargetStmt, evalStmt, eval_lower_expr_sound]
  | seq s1 s2 ih1 ih2 =>
      simp [lowerStmt, evalTargetStmt, evalStmt, ih1, ih2]
  | ifElse c s1 s2 ih1 ih2 =>
      simp [lowerStmt, evalTargetStmt, evalStmt, eval_lower_expr_sound]
      split
      · exact ih1 env
      · exact ih2 env

end HillsCoreV70
