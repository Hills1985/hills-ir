# CHANGELOG — HILLS v6.4.0 FYP Technical Monograph & Artifact Upgrade (`CHANGELOG_FYP_v6.4.md`)

- **Branch**: `v6.4-fyp-upgrade` (original `main` and `v6.3` PDF/HTML/zip preserved untouched per `R7`)
- **Date**: 2026-12-31
- **Regenerated FYP PDF**: `paper_arxiv_ieee_v60/hills_v64_fyp_zh_hk.pdf` (`18` pages, `1,662,385` bytes, `SHA-256: 7001950895d291bef71ec2c68b268ffa7bd3136b64f6f1b080d8afe56d45a0a3`)
- **Updated Artifact Zip**: `paper_arxiv_ieee_v60/hills_v64_zenodo_mit_artifact.zip` (`135` entries, `1,803,438` bytes, `SHA-256: 8b1abac226e44f98ab03599ca6969db7fd151711480cb6aa1c5b46240f486827`)

---

## Part D — Mandatory Defect Fixes (`D1–D14`)

| ID | Status | File(s) Modified | Old Text / State | New Text / State | Traceable Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **D1** | **PASS (local staged; live Zenodo upload awaiting approval)** | `hills_v64_fyp_zh_hk.html` (Cover), `CITATION.cff`, `ZENODO_v6.4_ABSTRACT_AND_METADATA.md` | Implied `DOI: 10.5281/zenodo.25801905` covered the 17-page Chinese monograph. | Explicitly separates prior `v6.3.0` 4-page English preprint DOI (`10.5281/zenodo.25801905`) from pending `v6.4.0` Zenodo version DOI `[待上載 Zenodo v6.4.0 新版本後生成]`. | `hills_v64_fyp_zh_hk.html` Cover; `ZENODO_v6.4_ABSTRACT_AND_METADATA.md` |
| **D2** | **PASS** | `CITATION.cff`, `package.json`, `README.md`, `hills_v64_ieee_esl.tex`, `hills_v64_fyp_zh_hk.html/.pdf` | `v6.1` and `v6.3` PDFs were byte-identical; metadata stuck at `6.3.0`. | Genuine `v6.4.0` release with real diffs across title, headers, footers, `CITATION.cff`, `package.json`, `README.md`, `hills_v64_ieee_esl.tex`, and 18-page `hills_v64_fyp_zh_hk.pdf`. | `git diff main..v6.4-fyp-upgrade`; `SHA256SUMS_v6.4.txt` |
| **D3** | **PASS** | `hills_v64_ieee_esl.tex`, `hills_v64_fyp_zh_hk.html`, `CITATION.cff`, `ZENODO_v6.4_ABSTRACT_AND_METADATA.md` | Advertised `728.8×` / `728.83×` token leverage (inflated ~2.1× by multi-lane helper duplication). | Removed `728.8×` everywhere; unified on exact receipt-measured deduplicated **Specification-to-Verified-Artifact Ratio** (K4: `3.25×–22.10×` per target, `70.07×` 5-target stack, `202.81×` all 20 deduplicated targets; K1–K6 range `165.57×–329.84×`). | `proofs/hills_v64_dedup_artifact_ratio.json` |
| **D4** | **PASS** | `Makefile`, `reproduce.sh`, `.github/workflows/verify.yml`, `hills_v64_fyp_zh_hk.html` (App. A.2) | Listed dead command `python verify_v60_universal_hal_sal_18target.py` (not in repo root or zip). | Replaced with `make verify` / `bash reproduce.sh` running 4 real repo scripts with verified `EXIT_CODE=0`. | `proofs/hills_v64_reproduce_log.txt`; clean-clone run |
| **D5** | **PASS** | `hills_v64_fyp_zh_hk.html` (App. A.1), `hills_v64_zenodo_mit_artifact.zip` | `examples/skill_kernels/game_score.hills` existed locally but was absent from the 41-file Zenodo zip. | Included BOTH `examples/skill_kernels/game_score.hills` AND `artifacts_v64/hills/K4_robot_foc_cbf_3out.hills` in repo & `v6.4` deposit zip, displayed verbatim in App. A.1. | `hills_v64_zenodo_mit_artifact.zip` (`7` `.hills` files) |
| **D6** | **PASS** | `hills_v64_fyp_zh_hk.html` (§3.1 BNF) | BNF lacked mutable assignment (`Ident = Expr;`), infix `+ - * << >>`, and `==>` implication used in App. A.1. | Extended §3.1 BNF to include `Ident "=" Expr ";"`, infix arithmetic/shifts/comparisons, and `==>` so BNF matches both App. A.1 kernels 100%. | `hills_v64_fyp_zh_hk.html` §3.1 & App. A.1 |
| **D7** | **PASS** | `hills_v64_fyp_zh_hk.html` (§3.3 Thm 3.2), `hills_v64_ieee_esl.tex` (§II.A) | `qsqrt16(2^31-1)` max root written `11,863,282`; peak remainder `47,453,131`. | Corrected to exact `isqrt((2^31-1)*2^16) = 11,863,283` and peak shifted remainder `4*11,863,283 + 3 = 47,453,135 < 2^26 = 67,108,864`. | Arithmetic proof (`11863283^2 <= 140737488289792 < 11863284^2`) |
| **D8** | **PASS** | `hills_v64_fyp_zh_hk.html` (Thm 3.2 & 3.5), `hills_v64_ieee_esl.tex` (§II.A) | Used `窮舉` / `exhaustively` for Z3 proofs over `2^32` and `2^32 × 780` domains. | Rewritten as 「符號化 Z3 位元向量證明覆蓋全部 `2^N` 輸入域」 / "symbolic Z3 bit-vector proof covering all `2^N` inputs". | `hills_v64_fyp_zh_hk.html` §3.3; `hills_v64_ieee_esl.tex` §II.A |
| **D9** | **PASS** | `hills_v64_fyp_zh_hk.html` (§4.3 & Table 5.4), `hills_v64_ieee_esl.tex` (Table II & §IV) | Table showed `—` for K1 M0+/RV32 while prose implied all 6 kernels were cross-compiled. | Explicitly distinguishes MISRA C:2023 (`K1–K6` `6/6` zero warnings) from bare-metal M0+/RV32IMC cross-compilation (`K2–K6` `5/6` + `Q32.32`; K1 marked `N/A (雲／邊緣)`). | `proofs/hills_v63_avionics_space_multicore_all100m_receipt.json` |
| **D10** | **PASS** | `hills_v64_fyp_zh_hk.html` (§4.1 & §5.1), `hills_v64_ieee_esl.tex` (Abstract, §I, §IV) | Headlines implied all 6 kernels underwent MC/DC while only K2 (4/4), K5 (12/12), K6 (12/12) had numbers. | Explicitly states exact MC/DC scope: 3 branching control kernels (`K2: 4/4+1 UNSAT`, `K5: 12/12+3 UNSAT`, `K6: 12/12+2 UNSAT`, total `28/28` reachable pairs + `6` UNSAT defensive bounds); K1/K3/K4 outside v6.4 MC/DC pass. | `proofs/hills_v63_do178c_mcdc_misra_q3232_local_proof.json` |
| **D11** | **PASS** | `hills_v64_fyp_zh_hk.html` (Thm 3.1), `hills_v64_ieee_esl.tex` (§II.A) | Stated dot-product sum is `嚴格落於 [-65,024, 65,536]` despite attained endpoints. | Changed to `落於閉區間 [-65,024, 65,536]（端點於全通道取 -128×127 與 -128×-128 時達到）`. | `hills_v64_fyp_zh_hk.html` §3.3 Thm 3.1 |
| **D12** | **PASS** | `tools/emit_v64_verified_artifacts.mjs`, `artifacts_v64/`, `hills_v64_zenodo_mit_artifact.zip` | v6.3 zip (41 files) had `0` `.lean/.sby/.v/.c/.h` files. | Emitted 77 real compiler artifacts into `artifacts_v64/` and packaged all 135 entries into `hills_v64_zenodo_mit_artifact.zip` (`.c: 19`, `.h: 2`, `.v: 28`, `.sv: 6`, `.sby: 6`, `.lean: 11`, `.hills: 7`). | `proofs/hills_v64_dedup_artifact_ratio.json`; `SHA256SUMS_v6.4.txt` |
| **D13** | **PASS (placeholders awaiting user info)** | `hills_v64_fyp_zh_hk.html` (Cover & Frontmatter) | Missing affiliation/degree/supervisor/student-ID and originality declaration. | Added clearly highlighted `[待填：...]` placeholders (zero invented institution per `R9`) + Originality Declaration + preserved IEEE PSPB §8.2.1.B.9 AI-use disclosure. | `hills_v64_fyp_zh_hk.html` P1–P2 |
| **D14** | **PASS** | `hills_v64_fyp_zh_hk.html` (Ch. 2 & References) | Only 14 references, none after 2023 and no MC/DC synthesis prior art. | Added 10 verified 2023–2026 references (`[15]–[24]`, total 24 refs) covering OCL/search MC/DC (`arXiv:2401.03469`), unique-cause MC/DC (`arXiv:2507.14687`), Rust MC/DC (`arXiv:2409.08708`), DO-178C UAV (`arXiv:2509.16844`), Lean-MLIR (ITP 2024), K-CIRCT (2024/2026), Verus (OOPSLA 2023 / SOSP 2024), TaMaRa Yosys TMR (2024–2025), and MISRA C:2023 / DO-330; every ref cited in body. | `hills_v64_fyp_zh_hk.html` Ch. 2 & Ref. `[15]–[24]` |

---

## Part U — Novelty & Rigor Upgrades (`U1–U8`)

| ID | Status | Summary of Implementation | Traceable Evidence |
| :--- | :--- | :--- | :--- |
| **U1** | **PASS** | Added dedicated `§1.4 本論文三大核心貢獻（Contributions）` with 3 structured bullets (System / Method / Evidence). | `hills_v64_fyp_zh_hk.html` §1.4 |
| **U2** | **PASS** | Formally stated Gate Soundness property `Eq. (3.4)` in `§3.4 猜想 3.1` and honestly labelled it as a **Conjecture / Future Work** (never claiming full 20-backend Lean mechanization). | `hills_v64_fyp_zh_hk.html` §3.4 |
| **U3** | **PASS** | Built & ran real 60-mutant (5 classes × 12) + 12-benign-control ablation (`n=5`): Z3 SMT `60/60 (100.0%)`, 64-vector stratified diff `52/60 (86.67%)`, benign FPR `0/12 (0.0%)`, median `1,020.28 ms`, 95% CI `[994.33, 1,102.98] ms`. Added Table 5.1 + analysis. | `proofs/run_v64_mutation_ablation.py`, `proofs/hills_v64_mutation_ablation_receipt.json` |
| **U4** | **PASS** | Added `Makefile` (`make verify`), `reproduce.sh`, and `.github/workflows/verify.yml`; pasted verified `EXIT_CODE=0` log into App. A.2. | `proofs/hills_v64_reproduce_log.txt`, clean-clone run |
| **U5** | **PASS** | Added `n=5` median / min–max / 95% CI for local verification and full per-campaign breakdown Table 5.2 mapping `2.75×10^{10}` evaluations to exact receipt JSONs (honestly marking `10^9` GPU/CPU campaigns as `n=1` per `R8`) + symmetric 8-thread `libfixmath64` shootout (`32.61` vs `163.71 MEvals/s`). | `hills_v64_fyp_zh_hk.html` Tables 5.1 & 5.2 |
| **U6** | **PASS** | Added complete 20-target Backend Coverage Matrix (`Table 4.1`: Emit / Compile / Live-Run / Formal-Proof) aligned 100% with §6.1 limits. | `hills_v64_fyp_zh_hk.html` Table 4.1 |
| **U7** | **PASS** | Replaced `728.8×` with reproducible **Specification-to-Verified-Artifact Ratio** table (`K1–K6`, counted once per deduplicated backend). | `proofs/hills_v64_dedup_artifact_ratio.json` |
| **U8** | **PARTIAL / BLOCKED (External)** | Local clean-clone reproduction verified on Windows (`EXIT_CODE=0`); independent second-machine Ubuntu CI run requires user approval to push `v6.4-fyp-upgrade` to GitHub. | `.github/workflows/verify.yml` (staged locally) |

---

## BLOCKED / `[待核實]` Items (Strict Honesty per `R1 / R9 / R10`)

| Item | Status | Exact Missing Input / External Action |
| :--- | :--- | :--- |
| **D1 (Live Zenodo v6.4.0 DOI)** | `BLOCKED_AWAITING_USER_UPLOAD_APPROVAL` | `hills_v64_fyp_zh_hk.pdf` and `hills_v64_zenodo_mit_artifact.zip` are staged locally; live upload to Zenodo requires explicit user go-ahead. |
| **D13 (Institution / Supervisor / Student ID)** | `PLACEHOLDER_[待填]` | User has not supplied university, degree program, supervisor name, or student ID (`R9` forbids inventing them). |
| **U8 (Independent 2nd-Machine / GitHub Actions Run)** | `BLOCKED_AWAITING_GITHUB_PUSH` | Local clean-clone verified; public Ubuntu GitHub Actions run & link require user approval to push branch `v6.4-fyp-upgrade`. |
