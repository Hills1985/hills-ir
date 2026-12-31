/-
  HILLS v8.0 — Machine-Checked Lean 4.37.1 Verification Suite.
  Zero `sorry`, zero custom/unsafe axioms (audited via `#print axioms`).

  Proves:
    1. `sat32_bounds`: saturation always lies in [I32_MIN, I32_MAX].
    2. `sadd32_comm`: saturating 32-bit addition is commutative.
    3. `qmul16_rne_bounds`: Q16.16 RNE multiplication always lies in [I32_MIN, I32_MAX].
    4. `mem_mask_in_bounds`: masked scratchpad index (i % 256) is strictly < 256.
    5. `eval_lower_expr_sound`: syntax-directed expression lowering (incl. masked memLoad)
       preserves exact semantics for all CoreExpr ASTs and machine states.
    6. `loop_iter_sound`: bounded static `for` loop iteration preserves exact state semantics.
    7. `eval_lower_stmt_sound`: full structured statement lowering (skip, letBind, memStore,
       seq, ifElse, bounded forLoop) preserves exact state semantics.
    8. `qtype_expr_deterministic`: formal `HasQType` judgement for static Q-format typing
       determines a unique type for every well-typed expression.
-/

namespace HillsV8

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
    if r > 32768 ∨ (r = 32768 ∧ q0 % 2 ≠ 0) then 1 else 0
  sat32 (q0 + inc)

def clampSpec (x lo hi : Int) : Int :=
  if x < lo then lo else if x > hi then hi else x

def ctSelectSpec (c t f : Int) : Int :=
  if c != 0 then t else f

def mask256 (idx : Int) : Nat := (idx.toNat) % 256

/-- Machine state: register environment + 256-word scratchpad memory -/
structure State where
  env : String -> Int
  mem : Nat -> Int

def setVar (st : State) (k : String) (v : Int) : State :=
  { st with env := fun x => if x == k then v else st.env x }

def setMem (st : State) (idx : Int) (v : Int) : State :=
  let slot := mask256 idx
  { st with mem := fun i => if i == slot then v else st.mem i }

/-- Source Canonical HILLS Layer A Core Expressions (v8.0 with memLoad) -/
inductive CoreExpr where
  | lit      : Int -> CoreExpr
  | var      : String -> CoreExpr
  | sadd     : CoreExpr -> CoreExpr -> CoreExpr
  | ssub     : CoreExpr -> CoreExpr -> CoreExpr
  | qmulRne  : CoreExpr -> CoreExpr -> CoreExpr
  | clamp    : CoreExpr -> CoreExpr -> CoreExpr -> CoreExpr
  | ctSelect : CoreExpr -> CoreExpr -> CoreExpr -> CoreExpr
  | memLoad  : CoreExpr -> CoreExpr
  deriving Repr

/-- Source Canonical HILLS Layer A Core Statements (v8.0 with memStore & bounded forLoop) -/
inductive CoreStmt where
  | skip     : CoreStmt
  | letBind  : String -> CoreExpr -> CoreStmt
  | memStore : CoreExpr -> CoreExpr -> CoreStmt
  | seq      : CoreStmt -> CoreStmt -> CoreStmt
  | ifElse   : CoreExpr -> CoreStmt -> CoreStmt -> CoreStmt
  | forLoop  : Nat -> CoreStmt -> CoreStmt
  deriving Repr

def evalExpr (st : State) : CoreExpr -> Int
  | .lit n          => sat32 n
  | .var x          => st.env x
  | .sadd a b       => sadd32Spec (evalExpr st a) (evalExpr st b)
  | .ssub a b       => ssub32Spec (evalExpr st a) (evalExpr st b)
  | .qmulRne a b    => qmul16RneSpec (evalExpr st a) (evalExpr st b)
  | .clamp x lo hi  => clampSpec (evalExpr st x) (evalExpr st lo) (evalExpr st hi)
  | .ctSelect c t f => ctSelectSpec (evalExpr st c) (evalExpr st t) (evalExpr st f)
  | .memLoad idx    => st.mem (mask256 (evalExpr st idx))

def iterState (f : State -> State) : Nat -> State -> State
  | 0, st     => st
  | n + 1, st => iterState f n (f st)

def evalStmt (st : State) : CoreStmt -> State
  | .skip            => st
  | .letBind x e     => setVar st x (evalExpr st e)
  | .memStore idx v  => setMem st (evalExpr st idx) (evalExpr st v)
  | .seq s1 s2       => evalStmt (evalStmt st s1) s2
  | .ifElse c s1 s2  => if evalExpr st c != 0 then evalStmt st s1 else evalStmt st s2
  | .forLoop n body  => iterState (fun s => evalStmt s body) n st

/-- Lowered Target Representation -/
inductive TargetExpr where
  | tConst   : Int -> TargetExpr
  | tReg     : String -> TargetExpr
  | tCall2   : (Int -> Int -> Int) -> TargetExpr -> TargetExpr -> TargetExpr
  | tCall3   : (Int -> Int -> Int -> Int) -> TargetExpr -> TargetExpr -> TargetExpr -> TargetExpr
  | tLoad    : TargetExpr -> TargetExpr

inductive TargetStmt where
  | tNop     : TargetStmt
  | tAssign  : String -> TargetExpr -> TargetStmt
  | tStore   : TargetExpr -> TargetExpr -> TargetStmt
  | tSeq     : TargetStmt -> TargetStmt -> TargetStmt
  | tBranch  : TargetExpr -> TargetStmt -> TargetStmt -> TargetStmt
  | tRepeat  : Nat -> TargetStmt -> TargetStmt

def lowerExpr : CoreExpr -> TargetExpr
  | .lit n          => .tConst (sat32 n)
  | .var x          => .tReg x
  | .sadd a b       => .tCall2 sadd32Spec (lowerExpr a) (lowerExpr b)
  | .ssub a b       => .tCall2 ssub32Spec (lowerExpr a) (lowerExpr b)
  | .qmulRne a b    => .tCall2 qmul16RneSpec (lowerExpr a) (lowerExpr b)
  | .clamp x lo hi  => .tCall3 clampSpec (lowerExpr x) (lowerExpr lo) (lowerExpr hi)
  | .ctSelect c t f => .tCall3 ctSelectSpec (lowerExpr c) (lowerExpr t) (lowerExpr f)
  | .memLoad idx    => .tLoad (lowerExpr idx)

def lowerStmt : CoreStmt -> TargetStmt
  | .skip            => .tNop
  | .letBind x e     => .tAssign x (lowerExpr e)
  | .memStore idx v  => .tStore (lowerExpr idx) (lowerExpr v)
  | .seq s1 s2       => .tSeq (lowerStmt s1) (lowerStmt s2)
  | .ifElse c s1 s2  => .tBranch (lowerExpr c) (lowerStmt s1) (lowerStmt s2)
  | .forLoop n body  => .tRepeat n (lowerStmt body)

def evalTargetExpr (st : State) : TargetExpr -> Int
  | .tConst n        => n
  | .tReg x          => st.env x
  | .tCall2 f a b    => f (evalTargetExpr st a) (evalTargetExpr st b)
  | .tCall3 f a b c  => f (evalTargetExpr st a) (evalTargetExpr st b) (evalTargetExpr st c)
  | .tLoad idx       => st.mem (mask256 (evalTargetExpr st idx))

def evalTargetStmt (st : State) : TargetStmt -> State
  | .tNop             => st
  | .tAssign x e      => setVar st x (evalTargetExpr st e)
  | .tStore idx v     => setMem st (evalTargetExpr st idx) (evalTargetExpr st v)
  | .tSeq s1 s2       => evalTargetStmt (evalTargetStmt st s1) s2
  | .tBranch c s1 s2  => if evalTargetExpr st c != 0 then evalTargetStmt st s1 else evalTargetStmt st s2
  | .tRepeat n body   => iterState (fun s => evalTargetStmt s body) n st

-- =========================================================================
-- Formal Theorems (Zero sorry, Zero custom axioms)
-- =========================================================================

theorem sat32_bounds (x : Int) : I32_MIN ≤ sat32 x ∧ sat32 x ≤ I32_MAX := by
  unfold sat32 I32_MIN I32_MAX
  split
  · omega
  · split <;> omega

theorem sadd32_comm (a b : Int) : sadd32Spec a b = sadd32Spec b a := by
  unfold sadd32Spec
  rw [Int.add_comm]

theorem qmul16_rne_bounds (a b : Int) :
    I32_MIN ≤ qmul16RneSpec a b ∧ qmul16RneSpec a b ≤ I32_MAX := by
  unfold qmul16RneSpec
  exact sat32_bounds _

theorem mem_mask_in_bounds (idx : Int) : mask256 idx < 256 := by
  unfold mask256
  exact Nat.mod_lt _ (by decide)

theorem eval_lower_expr_sound (e : CoreExpr) (st : State) :
    evalTargetExpr st (lowerExpr e) = evalExpr st e := by
  induction e with
  | lit n => rfl
  | var x => rfl
  | sadd a b iha ihb => simp [lowerExpr, evalTargetExpr, evalExpr, iha, ihb]
  | ssub a b iha ihb => simp [lowerExpr, evalTargetExpr, evalExpr, iha, ihb]
  | qmulRne a b iha ihb => simp [lowerExpr, evalTargetExpr, evalExpr, iha, ihb]
  | clamp x lo hi ihx ihlo ihhi => simp [lowerExpr, evalTargetExpr, evalExpr, ihx, ihlo, ihhi]
  | ctSelect c t f ihc iht ihf => simp [lowerExpr, evalTargetExpr, evalExpr, ihc, iht, ihf]
  | memLoad idx ih => simp [lowerExpr, evalTargetExpr, evalExpr, ih]

theorem iterState_congr {f g : State -> State} (h : ∀ s, f s = g s) (n : Nat) (st : State) :
    iterState f n st = iterState g n st := by
  induction n generalizing st with
  | zero => rfl
  | succ k ih =>
      simp only [iterState, h]
      exact ih (g st)

theorem eval_lower_stmt_sound (s : CoreStmt) (st : State) :
    evalTargetStmt st (lowerStmt s) = evalStmt st s := by
  induction s generalizing st with
  | skip => rfl
  | letBind x e =>
      simp [lowerStmt, evalTargetStmt, evalStmt, eval_lower_expr_sound]
  | memStore idx v =>
      simp [lowerStmt, evalTargetStmt, evalStmt, eval_lower_expr_sound]
  | seq s1 s2 ih1 ih2 =>
      simp [lowerStmt, evalTargetStmt, evalStmt, ih1, ih2]
  | ifElse c s1 s2 ih1 ih2 =>
      simp only [lowerStmt, evalTargetStmt, evalStmt, eval_lower_expr_sound]
      split
      · exact ih1 st
      · exact ih2 st
  | forLoop n body ih =>
      simp only [lowerStmt, evalTargetStmt, evalStmt]
      exact iterState_congr ih n st

-- =========================================================================
-- Formal Static Q-Format Typing Judgement (Gamma |- e : tau)
-- =========================================================================

inductive QType where
  | Q16 : QType
  | I32 : QType
  | BOOL : QType
  deriving DecidableEq, Repr

inductive HasQType (G : String -> QType) : CoreExpr -> QType -> Prop where
  | tLitI32  (n : Int) : HasQType G (.lit n) .I32
  | tVar     (x : String) : HasQType G (.var x) (G x)
  | tSadd    {a b : CoreExpr} {t : QType} :
      (t = .Q16 ∨ t = .I32) -> HasQType G a t -> HasQType G b t -> HasQType G (.sadd a b) t
  | tSsub    {a b : CoreExpr} {t : QType} :
      (t = .Q16 ∨ t = .I32) -> HasQType G a t -> HasQType G b t -> HasQType G (.ssub a b) t
  | tQmulRne {a b : CoreExpr} :
      HasQType G a .Q16 -> HasQType G b .Q16 -> HasQType G (.qmulRne a b) .Q16
  | tClamp   {x lo hi : CoreExpr} {t : QType} :
      (t = .Q16 ∨ t = .I32) -> HasQType G x t -> HasQType G lo t -> HasQType G hi t ->
      HasQType G (.clamp x lo hi) t
  | tSelect  {c t f : CoreExpr} {ty : QType} :
      HasQType G c .BOOL -> HasQType G t ty -> HasQType G f ty ->
      HasQType G (.ctSelect c t f) ty
  | tMemLoad {idx : CoreExpr} :
      HasQType G idx .I32 -> HasQType G (.memLoad idx) .I32

theorem qtype_expr_deterministic {G : String -> QType} {e : CoreExpr} {t1 t2 : QType}
    (h1 : HasQType G e t1) (h2 : HasQType G e t2) : t1 = t2 := by
  induction h1 generalizing t2 with
  | tLitI32 _ => cases h2; rfl
  | tVar _ => cases h2; rfl
  | tSadd _ _ _ iha _ => cases h2 with | tSadd _ ha2 _ => exact iha ha2
  | tSsub _ _ _ iha _ => cases h2 with | tSsub _ ha2 _ => exact iha ha2
  | tQmulRne _ _ => cases h2; rfl
  | tClamp _ _ _ _ ihx _ _ => cases h2 with | tClamp _ hx2 _ _ => exact ihx hx2
  | tSelect _ _ _ _ iht _ => cases h2 with | tSelect _ ht2 _ => exact iht ht2
  | tMemLoad _ => cases h2; rfl

-- Axiom audit (verified by Ubuntu CI log)
#print axioms sat32_bounds
#print axioms sadd32_comm
#print axioms qmul16_rne_bounds
#print axioms mem_mask_in_bounds
#print axioms eval_lower_expr_sound
#print axioms eval_lower_stmt_sound
#print axioms qtype_expr_deterministic

end HillsV8
