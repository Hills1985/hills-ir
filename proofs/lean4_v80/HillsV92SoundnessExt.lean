/-
  HILLS v9.3 — Extended Machine-Checked Lean 4.37.1 Verification Suite.
  Leaves `HillsV8Soundness.lean` untouched. Zero `sorry`, zero custom axioms.

  Extends the abstract model to cover:
    - All 5 remaining core arithmetic primitives:
        1. `qdiv16Spec`  (`qdiv16_bounds`, `qdiv16_div_zero_total`)
        2. `qsqrt16Spec` (`qsqrt16_nonneg`, `qsqrt16_bounds` in [0, 11863283])
        3. `sdot4Spec`   (`sdot4_bounds` in [-65024, 65536] for 4 signed int8 lanes)
        4. `hillsSarSpec` (`hills_sar_bounds`)
        5. `abs32Spec`   (`abs32_nonneg`, `abs32_bounds`)
    - Extended 13-constructor expression AST `ExtExpr` + lowering soundness
      `eval_lower_ext_expr_sound`.
    - Full 5-type Q-format discipline `QType5 = {Q16, I32, I8X4, BOOL, LIT}`
      closing the 3-type vs 5-type gap (`qtype5_expr_deterministic`).
-/

namespace HillsV93Ext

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

def qdiv16Spec (a b : Int) : Int :=
  if b = 0 then
    if a > 0 then I32_MAX
    else if a < 0 then I32_MIN
    else 0
  else
    sat32 ((a * 65536).tdiv b)

def qsqrt16Spec (x : Int) : Int :=
  if x ≤ 0 then 0
  else Int.ofNat (Nat.sqrt (x.toNat * 65536))

def abs32Spec (x : Int) : Int :=
  if x ≤ I32_MIN then I32_MAX
  else if x < 0 then -x
  else if x > I32_MAX then I32_MAX
  else x

def hillsSarSpec (x sh : Int) : Int :=
  let s : Nat := (sh.toNat) % 32
  sat32 (x / (2 ^ s : Int))

def sdot4Spec (a0 a1 a2 a3 b0 b1 b2 b3 : Int) : Int :=
  a0 * b0 + a1 * b1 + a2 * b2 + a3 * b3

def clampSpec (x lo hi : Int) : Int :=
  if x < lo then lo else if x > hi then hi else x

def ctSelectSpec (c t f : Int) : Int :=
  if c != 0 then t else f

def mask256 (idx : Int) : Nat := (idx.toNat) % 256

structure State where
  env : String -> Int
  mem : Nat -> Int

-- =========================================================================
-- Primitive Bounds & Totality Theorems (Zero sorry, Zero custom axioms)
-- =========================================================================

theorem sat32_bounds (x : Int) : I32_MIN ≤ sat32 x ∧ sat32 x ≤ I32_MAX := by
  unfold sat32 I32_MIN I32_MAX
  split
  · omega
  · split <;> omega

theorem qdiv16_bounds (a b : Int) : I32_MIN ≤ qdiv16Spec a b ∧ qdiv16Spec a b ≤ I32_MAX := by
  unfold qdiv16Spec
  split
  · split
    · unfold I32_MIN I32_MAX; omega
    · split <;> (unfold I32_MIN I32_MAX; omega)
  · exact sat32_bounds _

theorem qdiv16_div_zero_total (a : Int) :
    qdiv16Spec a 0 = (if a > 0 then I32_MAX else if a < 0 then I32_MIN else 0) := by
  unfold qdiv16Spec
  simp

theorem qsqrt16_nonneg (x : Int) : 0 ≤ qsqrt16Spec x := by
  unfold qsqrt16Spec
  split
  · omega
  · exact Int.natCast_nonneg _

theorem qsqrt16_bounds (x : Int) (hx : x ≤ I32_MAX) :
    0 ≤ qsqrt16Spec x ∧ qsqrt16Spec x ≤ 11863283 := by
  constructor
  · exact qsqrt16_nonneg x
  · unfold qsqrt16Spec
    split
    · omega
    · have hnat : x.toNat ≤ 2147483647 := by
        unfold I32_MAX at hx
        omega
      have hsq : Nat.sqrt (x.toNat * 65536) * Nat.sqrt (x.toNat * 65536) ≤ x.toNat * 65536 :=
        Nat.sqrt_le (x.toNat * 65536)
      have hbound : Nat.sqrt (x.toNat * 65536) ≤ 11863283 := by
        by_contra hgt
        have hge : 11863284 ≤ Nat.sqrt (x.toNat * 65536) := by omega
        have hmul : 11863284 * 11863284 ≤ Nat.sqrt (x.toNat * 65536) * Nat.sqrt (x.toNat * 65536) :=
          Nat.mul_le_mul hge hge
        omega
      omega

theorem abs32_nonneg (x : Int) : 0 ≤ abs32Spec x := by
  unfold abs32Spec I32_MIN I32_MAX
  split
  · omega
  · split
    · omega
    · split <;> omega

theorem abs32_bounds (x : Int) : 0 ≤ abs32Spec x ∧ abs32Spec x ≤ I32_MAX := by
  constructor
  · exact abs32_nonneg x
  · unfold abs32Spec I32_MIN I32_MAX
    split
    · omega
    · split
      · omega
      · split <;> omega

theorem hills_sar_bounds (x sh : Int) : I32_MIN ≤ hillsSarSpec x sh ∧ hillsSarSpec x sh ≤ I32_MAX := by
  unfold hillsSarSpec
  exact sat32_bounds _

theorem int8_mul_bounds (a b : Int) (ha : -128 ≤ a ∧ a ≤ 127) (hb : -128 ≤ b ∧ b ≤ 127) :
    -16256 ≤ a * b ∧ a * b ≤ 16384 := by
  have h1 : 0 ≤ (a + 128) * (b + 128) := Int.mul_nonneg (by omega) (by omega)
  have h2 : 0 ≤ (127 - a) * (127 - b) := Int.mul_nonneg (by omega) (by omega)
  have h3 : 0 ≤ (a + 128) * (127 - b) := Int.mul_nonneg (by omega) (by omega)
  have h4 : 0 ≤ (127 - a) * (b + 128) := Int.mul_nonneg (by omega) (by omega)
  have e1 : (a + 128) * (b + 128) = a * b + 128 * a + 128 * b + 16384 := by
    rw [Int.add_mul, Int.mul_add, Int.mul_add]; omega
  have e2 : (127 - a) * (127 - b) = 16129 - 127 * a - 127 * b + a * b := by
    rw [Int.sub_mul, Int.mul_sub, Int.mul_sub]; omega
  have e3 : (a + 128) * (127 - b) = 127 * a - a * b + 16256 - 128 * b := by
    rw [Int.add_mul, Int.mul_sub, Int.mul_sub]; omega
  have e4 : (127 - a) * (b + 128) = 127 * b + 16256 - a * b - 128 * a := by
    rw [Int.sub_mul, Int.mul_add, Int.mul_add]; omega
  omega

theorem sdot4_bounds (a0 a1 a2 a3 b0 b1 b2 b3 : Int)
    (ha0 : -128 ≤ a0 ∧ a0 ≤ 127) (ha1 : -128 ≤ a1 ∧ a1 ≤ 127)
    (ha2 : -128 ≤ a2 ∧ a2 ≤ 127) (ha3 : -128 ≤ a3 ∧ a3 ≤ 127)
    (hb0 : -128 ≤ b0 ∧ b0 ≤ 127) (hb1 : -128 ≤ b1 ∧ b1 ≤ 127)
    (hb2 : -128 ≤ b2 ∧ b2 ≤ 127) (hb3 : -128 ≤ b3 ∧ b3 ≤ 127) :
    -65024 ≤ sdot4Spec a0 a1 a2 a3 b0 b1 b2 b3 ∧ sdot4Spec a0 a1 a2 a3 b0 b1 b2 b3 ≤ 65536 := by
  unfold sdot4Spec
  have p0 := int8_mul_bounds a0 b0 ha0 hb0
  have p1 := int8_mul_bounds a1 b1 ha1 hb1
  have p2 := int8_mul_bounds a2 b2 ha2 hb2
  have p3 := int8_mul_bounds a3 b3 ha3 hb3
  omega

-- =========================================================================
-- Extended 13-Constructor Expression AST & Lowering Soundness
-- =========================================================================

inductive ExtExpr where
  | lit      : Int -> ExtExpr
  | var      : String -> ExtExpr
  | sadd     : ExtExpr -> ExtExpr -> ExtExpr
  | ssub     : ExtExpr -> ExtExpr -> ExtExpr
  | qmulRne  : ExtExpr -> ExtExpr -> ExtExpr
  | qdiv     : ExtExpr -> ExtExpr -> ExtExpr
  | qsqrt    : ExtExpr -> ExtExpr
  | abs32    : ExtExpr -> ExtExpr
  | sar      : ExtExpr -> ExtExpr -> ExtExpr
  | sdot4    : ExtExpr -> ExtExpr -> ExtExpr -> ExtExpr -> ExtExpr -> ExtExpr -> ExtExpr -> ExtExpr -> ExtExpr
  | clamp    : ExtExpr -> ExtExpr -> ExtExpr -> ExtExpr
  | ctSelect : ExtExpr -> ExtExpr -> ExtExpr -> ExtExpr
  | memLoad  : ExtExpr -> ExtExpr

def evalExtExpr (st : State) : ExtExpr -> Int
  | .lit n          => sat32 n
  | .var x          => st.env x
  | .sadd a b       => sadd32Spec (evalExtExpr st a) (evalExtExpr st b)
  | .ssub a b       => ssub32Spec (evalExtExpr st a) (evalExtExpr st b)
  | .qmulRne a b    => qmul16RneSpec (evalExtExpr st a) (evalExtExpr st b)
  | .qdiv a b       => qdiv16Spec (evalExtExpr st a) (evalExtExpr st b)
  | .qsqrt x        => qsqrt16Spec (evalExtExpr st x)
  | .abs32 x        => abs32Spec (evalExtExpr st x)
  | .sar x sh       => hillsSarSpec (evalExtExpr st x) (evalExtExpr st sh)
  | .sdot4 a0 a1 a2 a3 b0 b1 b2 b3 =>
      sdot4Spec (evalExtExpr st a0) (evalExtExpr st a1) (evalExtExpr st a2) (evalExtExpr st a3)
                (evalExtExpr st b0) (evalExtExpr st b1) (evalExtExpr st b2) (evalExtExpr st b3)
  | .clamp x lo hi  => clampSpec (evalExtExpr st x) (evalExtExpr st lo) (evalExtExpr st hi)
  | .ctSelect c t f => ctSelectSpec (evalExtExpr st c) (evalExtExpr st t) (evalExtExpr st f)
  | .memLoad idx    => st.mem (mask256 (evalExtExpr st idx))

inductive TargetExtExpr where
  | tConst   : Int -> TargetExtExpr
  | tReg     : String -> TargetExtExpr
  | tCall1   : (Int -> Int) -> TargetExtExpr -> TargetExtExpr
  | tCall2   : (Int -> Int -> Int) -> TargetExtExpr -> TargetExtExpr -> TargetExtExpr
  | tCall3   : (Int -> Int -> Int -> Int) -> TargetExtExpr -> TargetExtExpr -> TargetExtExpr -> TargetExtExpr
  | tCall8   : (Int -> Int -> Int -> Int -> Int -> Int -> Int -> Int -> Int) ->
               TargetExtExpr -> TargetExtExpr -> TargetExtExpr -> TargetExtExpr ->
               TargetExtExpr -> TargetExtExpr -> TargetExtExpr -> TargetExtExpr -> TargetExtExpr
  | tLoad    : TargetExtExpr -> TargetExtExpr

def lowerExtExpr : ExtExpr -> TargetExtExpr
  | .lit n          => .tConst (sat32 n)
  | .var x          => .tReg x
  | .sadd a b       => .tCall2 sadd32Spec (lowerExtExpr a) (lowerExtExpr b)
  | .ssub a b       => .tCall2 ssub32Spec (lowerExtExpr a) (lowerExtExpr b)
  | .qmulRne a b    => .tCall2 qmul16RneSpec (lowerExtExpr a) (lowerExtExpr b)
  | .qdiv a b       => .tCall2 qdiv16Spec (lowerExtExpr a) (lowerExtExpr b)
  | .qsqrt x        => .tCall1 qsqrt16Spec (lowerExtExpr x)
  | .abs32 x        => .tCall1 abs32Spec (lowerExtExpr x)
  | .sar x sh       => .tCall2 hillsSarSpec (lowerExtExpr x) (lowerExtExpr sh)
  | .sdot4 a0 a1 a2 a3 b0 b1 b2 b3 =>
      .tCall8 sdot4Spec (lowerExtExpr a0) (lowerExtExpr a1) (lowerExtExpr a2) (lowerExtExpr a3)
                        (lowerExtExpr b0) (lowerExtExpr b1) (lowerExtExpr b2) (lowerExtExpr b3)
  | .clamp x lo hi  => .tCall3 clampSpec (lowerExtExpr x) (lowerExtExpr lo) (lowerExtExpr hi)
  | .ctSelect c t f => .tCall3 ctSelectSpec (lowerExtExpr c) (lowerExtExpr t) (lowerExtExpr f)
  | .memLoad idx    => .tLoad (lowerExtExpr idx)

def evalTargetExtExpr (st : State) : TargetExtExpr -> Int
  | .tConst n        => n
  | .tReg x          => st.env x
  | .tCall1 f a      => f (evalTargetExtExpr st a)
  | .tCall2 f a b    => f (evalTargetExtExpr st a) (evalTargetExtExpr st b)
  | .tCall3 f a b c  => f (evalTargetExtExpr st a) (evalTargetExtExpr st b) (evalTargetExtExpr st c)
  | .tCall8 f a0 a1 a2 a3 b0 b1 b2 b3 =>
      f (evalTargetExtExpr st a0) (evalTargetExtExpr st a1) (evalTargetExtExpr st a2) (evalTargetExtExpr st a3)
        (evalTargetExtExpr st b0) (evalTargetExtExpr st b1) (evalTargetExtExpr st b2) (evalTargetExtExpr st b3)
  | .tLoad idx       => st.mem (mask256 (evalTargetExtExpr st idx))

theorem eval_lower_ext_expr_sound (e : ExtExpr) (st : State) :
    evalTargetExtExpr st (lowerExtExpr e) = evalExtExpr st e := by
  induction e with
  | lit _ => rfl
  | var _ => rfl
  | sadd _ _ iha ihb => simp [lowerExtExpr, evalTargetExtExpr, evalExtExpr, iha, ihb]
  | ssub _ _ iha ihb => simp [lowerExtExpr, evalTargetExtExpr, evalExtExpr, iha, ihb]
  | qmulRne _ _ iha ihb => simp [lowerExtExpr, evalTargetExtExpr, evalExtExpr, iha, ihb]
  | qdiv _ _ iha ihb => simp [lowerExtExpr, evalTargetExtExpr, evalExtExpr, iha, ihb]
  | qsqrt _ ih => simp [lowerExtExpr, evalTargetExtExpr, evalExtExpr, ih]
  | abs32 _ ih => simp [lowerExtExpr, evalTargetExtExpr, evalExtExpr, ih]
  | sar _ _ ihx ihs => simp [lowerExtExpr, evalTargetExtExpr, evalExtExpr, ihx, ihs]
  | sdot4 _ _ _ _ _ _ _ _ i0 i1 i2 i3 j0 j1 j2 j3 =>
      simp [lowerExtExpr, evalTargetExtExpr, evalExtExpr, i0, i1, i2, i3, j0, j1, j2, j3]
  | clamp _ _ _ ihx ihl ihh => simp [lowerExtExpr, evalTargetExtExpr, evalExtExpr, ihx, ihl, ihh]
  | ctSelect _ _ _ ihc iht ihf => simp [lowerExtExpr, evalTargetExtExpr, evalExtExpr, ihc, iht, ihf]
  | memLoad _ ih => simp [lowerExtExpr, evalTargetExtExpr, evalExtExpr, ih]

-- =========================================================================
-- Full 5-Type Static Q-Format Judgement (Closing the 3-type vs 5-type gap)
-- =========================================================================

inductive QType5 where
  | Q16  : QType5
  | I32  : QType5
  | I8X4 : QType5
  | BOOL : QType5
  | LIT  : QType5
  deriving DecidableEq, Repr

inductive HasQType5 (G : String -> QType5) : ExtExpr -> QType5 -> Prop where
  | tLit      (n : Int) : HasQType5 G (.lit n) .LIT
  | tVar      (x : String) : HasQType5 G (.var x) (G x)
  | tSadd     {a b : ExtExpr} {t : QType5} :
      (t = .Q16 ∨ t = .I32) -> HasQType5 G a t -> HasQType5 G b t -> HasQType5 G (.sadd a b) t
  | tSsub     {a b : ExtExpr} {t : QType5} :
      (t = .Q16 ∨ t = .I32) -> HasQType5 G a t -> HasQType5 G b t -> HasQType5 G (.ssub a b) t
  | tQmulRne  {a b : ExtExpr} :
      HasQType5 G a .Q16 -> HasQType5 G b .Q16 -> HasQType5 G (.qmulRne a b) .Q16
  | tQdiv     {a b : ExtExpr} :
      HasQType5 G a .Q16 -> HasQType5 G b .Q16 -> HasQType5 G (.qdiv a b) .Q16
  | tQsqrt    {x : ExtExpr} :
      HasQType5 G x .Q16 -> HasQType5 G (.qsqrt x) .Q16
  | tAbs32    {x : ExtExpr} {t : QType5} :
      (t = .Q16 ∨ t = .I32) -> HasQType5 G x t -> HasQType5 G (.abs32 x) t
  | tSar      {x sh : ExtExpr} {t : QType5} :
      (t = .Q16 ∨ t = .I32) -> HasQType5 G x t -> HasQType5 G sh .LIT -> HasQType5 G (.sar x sh) t
  | tSdot4    {a0 a1 a2 a3 b0 b1 b2 b3 : ExtExpr} :
      HasQType5 G a0 .I8X4 -> HasQType5 G a1 .I8X4 -> HasQType5 G a2 .I8X4 -> HasQType5 G a3 .I8X4 ->
      HasQType5 G b0 .I8X4 -> HasQType5 G b1 .I8X4 -> HasQType5 G b2 .I8X4 -> HasQType5 G b3 .I8X4 ->
      HasQType5 G (.sdot4 a0 a1 a2 a3 b0 b1 b2 b3) .I32
  | tClamp    {x lo hi : ExtExpr} {t : QType5} :
      (t = .Q16 ∨ t = .I32) -> HasQType5 G x t -> HasQType5 G lo t -> HasQType5 G hi t ->
      HasQType5 G (.clamp x lo hi) t
  | tSelect   {c t f : ExtExpr} {ty : QType5} :
      HasQType5 G c .BOOL -> HasQType5 G t ty -> HasQType5 G f ty ->
      HasQType5 G (.ctSelect c t f) ty
  | tMemLoad  {idx : ExtExpr} :
      HasQType5 G idx .I32 -> HasQType5 G (.memLoad idx) .I32

theorem qtype5_expr_deterministic {G : String -> QType5} {e : ExtExpr} {t1 t2 : QType5}
    (h1 : HasQType5 G e t1) (h2 : HasQType5 G e t2) : t1 = t2 := by
  induction h1 generalizing t2 with
  | tLit _ => cases h2; rfl
  | tVar _ => cases h2; rfl
  | tSadd _ _ _ iha _ => cases h2 with | tSadd _ ha2 _ => exact iha ha2
  | tSsub _ _ _ iha _ => cases h2 with | tSsub _ ha2 _ => exact iha ha2
  | tQmulRne _ _ => cases h2; rfl
  | tQdiv _ _ => cases h2; rfl
  | tQsqrt _ => cases h2; rfl
  | tAbs32 _ _ ihx => cases h2 with | tAbs32 _ hx2 => exact ihx hx2
  | tSar _ _ _ ihx _ => cases h2 with | tSar _ hx2 _ => exact ihx hx2
  | tSdot4 _ _ _ _ _ _ _ _ => cases h2; rfl
  | tClamp _ _ _ _ ihx _ _ => cases h2 with | tClamp _ hx2 _ _ => exact ihx hx2
  | tSelect _ _ _ _ iht _ => cases h2 with | tSelect _ ht2 _ => exact iht ht2
  | tMemLoad _ => cases h2; rfl

-- Axiom audit
#print axioms qdiv16_bounds
#print axioms qdiv16_div_zero_total
#print axioms qsqrt16_nonneg
#print axioms qsqrt16_bounds
#print axioms abs32_nonneg
#print axioms abs32_bounds
#print axioms hills_sar_bounds
#print axioms sdot4_bounds
#print axioms eval_lower_ext_expr_sound
#print axioms qtype5_expr_deterministic

end HillsV93Ext
