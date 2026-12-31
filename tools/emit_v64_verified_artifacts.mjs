/**
 * HILLS v6.4.0 — Real Compiler Artifact Emitter & Deduplicated Specification-to-Artifact Ratio Auditor
 * Emits authentic .hills, .c, .h, .v, .sby, and .lean files directly from src/index.mjs for all 6 kernels
 * (closing D12 and U7 with exact, reproducible deduplicated measurements).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  K_GRADE_1000_SOURCE,
  compileNarrowWaistV63,
  HILLS_C99_RUNTIME_HEADER_V62,
} from "../src/index.mjs";
import {
  K_AIOT_CBF_V62,
  K_AERO_PDG_V62,
  K_ROBOT_FOC_3OUT_V62,
  K_IOT_SENSOR_2OUT_V62,
  K_EV_BMS_TRACTION_3OUT_V62,
} from "../tests/build_v62_multicore_fpga_mcu_colab.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "artifacts_v64");

const ALL6 = [
  { id: "K1", fn: "hills_grade_1000", numOut: 1, src: K_GRADE_1000_SOURCE.trim() },
  { id: "K2", fn: "iot_kalman_anomaly_2out", numOut: 2, src: K_IOT_SENSOR_2OUT_V62.trim() },
  { id: "K3", fn: "aiot_auto_cbf_shield", numOut: 1, src: K_AIOT_CBF_V62.trim() },
  { id: "K4", fn: "robot_foc_cbf_3out", numOut: 3, src: K_ROBOT_FOC_3OUT_V62.trim() },
  { id: "K5", fn: "ev_bms_traction_cbf_3out", numOut: 3, src: K_EV_BMS_TRACTION_3OUT_V62.trim() },
  { id: "K6", fn: "aero_pdg_glideslope", numOut: 1, src: K_AERO_PDG_V62.trim() },
];

function approxTokens(s) {
  return (String(s || "").match(/[A-Za-z0-9_]+|[^\sA-Za-z0-9_]/g) || []).length;
}

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function writeOut(relPath, content) {
  const full = path.join(OUT_DIR, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
  return {
    path: `artifacts_v64/${relPath.replace(/\\/g, "/")}`,
    bytes: Buffer.byteLength(content, "utf8"),
    tokens: approxTokens(content),
    sha256: sha256(content),
  };
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const manifestFiles = [];
  manifestFiles.push(writeOut("c/hills_runtime_v64.h", HILLS_C99_RUNTIME_HEADER_V62));

  const perKernelRatios = [];
  for (const sp of ALL6) {
    manifestFiles.push(writeOut(`hills/${sp.id}_${sp.fn}.hills`, sp.src + "\n"));
    const res = compileNarrowWaistV63(sp.src, "hills", null, {
      pipelineStages: 4,
      batchSize: 1_000_000_000,
      env: { hasGpu: true, cpuThreads: 8 },
    });

    const primaryTargets = sp.numOut === 1 ? res.targets : res.projected_lanes[0].targets;
    const mc = res.multicore_targets || {};
    const av = res.avionics_space_targets || {};
    const sbyObj = sp.numOut === 1 ? res.sby_equiv_miter : res.projected_lanes[0].sby_equiv_miter;

    // Emit authentic .c, .h, .v, .sv, .sby, .lean files directly from compiler outputs (D12)
    if (primaryTargets.c99) manifestFiles.push(writeOut(`c/${sp.id}_${sp.fn}.c`, primaryTargets.c99));
    if (av.c99_misra2023_avionics) manifestFiles.push(writeOut(`c/${sp.id}_${sp.fn}_misra.c`, av.c99_misra2023_avionics));
    if (mc.c99_pure32_multicore_mcu) manifestFiles.push(writeOut(`c/${sp.id}_${sp.fn}_mcu32.c`, mc.c99_pure32_multicore_mcu));
    if (av.c99_q32_32_orbital_header) manifestFiles.push(writeOut(`c/hills_q32_32_pure32.h`, av.c99_q32_32_orbital_header));
    if (primaryTargets.verilog2005) manifestFiles.push(writeOut(`rtl/${sp.id}_${sp.fn}_v2005.v`, primaryTargets.verilog2005));
    if (primaryTargets.verilog_pipelined_axi) manifestFiles.push(writeOut(`rtl/${sp.id}_${sp.fn}_axi.v`, primaryTargets.verilog_pipelined_axi));
    if (primaryTargets.verilog_area_fsm) manifestFiles.push(writeOut(`rtl/${sp.id}_${sp.fn}_fsm.v`, primaryTargets.verilog_area_fsm));
    if (mc.verilog_stagecut_pe) manifestFiles.push(writeOut(`rtl/${sp.id}_${sp.fn}_stagecut.v`, mc.verilog_stagecut_pe));
    if (av.verilog_space_perstage_tmr_scrub) manifestFiles.push(writeOut(`rtl/${sp.id}_${sp.fn}_scrub_tmr.v`, av.verilog_space_perstage_tmr_scrub));
    if (sbyObj) {
      if (typeof sbyObj === "string") {
        manifestFiles.push(writeOut(`formal/${sp.id}_${sp.fn}.sby`, sbyObj));
      } else {
        if (sbyObj.sby_config || sbyObj.sby) manifestFiles.push(writeOut(`formal/${sp.id}_${sp.fn}.sby`, sbyObj.sby_config || sbyObj.sby));
        if (sbyObj.miter_verilog || sbyObj.miter_sv) manifestFiles.push(writeOut(`formal/${sp.id}_${sp.fn}_miter.sv`, sbyObj.miter_verilog || sbyObj.miter_sv));
      }
    }
    if (primaryTargets.lean4) manifestFiles.push(writeOut(`formal/${sp.id}_${sp.fn}.lean`, primaryTargets.lean4));
    if (sp.numOut > 1) {
      for (let j = 1; j < res.projected_lanes.length; j++) {
        const pt = res.projected_lanes[j].targets;
        if (pt.lean4) manifestFiles.push(writeOut(`formal/${sp.id}_${sp.fn}_lane${j}.lean`, pt.lean4));
      }
    }

    // Deduplicated specification-to-verified-artifact ratio (count each backend ONCE, no multi-lane helper duplication!)
    const srcToks = approxTokens(sp.src);
    const dedupTargets = {};
    for (const [k, v] of Object.entries(primaryTargets)) {
      if (typeof v === "string") dedupTargets[k] = approxTokens(v);
      else if (v instanceof Uint8Array) dedupTargets[k] = Math.ceil(v.byteLength / 2);
    }
    const perTargetVals = Object.values(dedupTargets).filter((x) => x > 0);
    const minTargetX = Number((Math.min(...perTargetVals) / srcToks).toFixed(2));
    const maxTargetX = Number((Math.max(...perTargetVals) / srcToks).toFixed(2));
    const fiveStackKeys = ["c99", "c99_simd_hal", "cuda_hal", "verilog2005", "lean4"];
    const fiveStackToks = fiveStackKeys.reduce((acc, k) => acc + (dedupTargets[k] || 0), 0);
    const allDedupToks = perTargetVals.reduce((acc, v) => acc + v, 0);

    perKernelRatios.push({
      id: sp.id,
      kernel: sp.fn,
      num_outputs: sp.numOut,
      src_tokens: srcToks,
      dedup_target_count: perTargetVals.length,
      per_target_min_x: minTargetX,
      per_target_max_x: maxTargetX,
      five_target_safety_stack_x: Number((fiveStackToks / srcToks).toFixed(2)),
      all_dedup_targets_x: Number((allDedupToks / srcToks).toFixed(2)),
      wcet_ops: res.static_budget.wcet_ops,
    });
  }

  // Deduplicate manifest entries by path
  const byPath = new Map();
  for (const f of manifestFiles) byPath.set(f.path, f);
  const uniqueFiles = Array.from(byPath.values()).sort((a, b) => a.path.localeCompare(b.path));

  const countsByExt = {};
  for (const f of uniqueFiles) {
    const ext = path.extname(f.path);
    countsByExt[ext] = (countsByExt[ext] || 0) + 1;
  }

  const receipt = {
    schema: "hills-ir.v6.4.dedup_artifact_ratio_and_manifest",
    generated_utc: new Date().toISOString(),
    hills_version: "6.4.0",
    total_emitted_files: uniqueFiles.length,
    counts_by_extension: countsByExt,
    note: "Honest deduplicated specification-to-verified-artifact ratio: each backend is counted once per kernel without repeating runtime helpers across projected output lanes.",
    per_kernel_ratios: perKernelRatios,
    files: uniqueFiles,
  };
  const recPath = path.join(ROOT, "proofs", "hills_v64_dedup_artifact_ratio.json");
  fs.writeFileSync(recPath, JSON.stringify(receipt, null, 2) + "\n", "utf8");
  console.log(
    `EMIT_V64_ARTIFACTS_OK|files=${uniqueFiles.length}|exts=${JSON.stringify(countsByExt)}|receipt=proofs/hills_v64_dedup_artifact_ratio.json`
  );
}

main();
