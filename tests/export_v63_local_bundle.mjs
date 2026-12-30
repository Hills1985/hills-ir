/**
 * HILLS v6.3.0 — Local Multi-Runtime & GTX 1650 Vulkan WGSL / .NET x86_64 Bundle Exporter
 * Author: Wing Hong Chan (Hong Kong, ORCID: 0009-0005-6666-8470)
 * License: MIT
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  HILLS_VERSION,
  HILLS_V63_VERSION,
  K_GRADE_1000_SOURCE,
  compileNarrowWaistV63,
  analyzeEmpiricalSiliconProfileV63,
  HILLS_C99_RUNTIME_HEADER_V62,
} from "../src/index.mjs";
import {
  K_AIOT_CBF_V62,
  K_AERO_PDG_V62,
  K_ROBOT_FOC_3OUT_V62,
  K_IOT_SENSOR_2OUT_V62,
  K_EV_BMS_TRACTION_3OUT_V62,
} from "./build_v62_multicore_fpga_mcu_colab.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const ALL6_SPECS = [
  { id: "K1", dom: 1, fn: "hills_grade_1000", arity: 4, numOut: 1, src: K_GRADE_1000_SOURCE.trim() },
  { id: "K2", dom: 2, fn: "iot_kalman_anomaly_2out", arity: 4, numOut: 2, src: K_IOT_SENSOR_2OUT_V62 },
  { id: "K3", dom: 3, fn: "aiot_auto_cbf_shield", arity: 5, numOut: 1, src: K_AIOT_CBF_V62 },
  { id: "K4", dom: 4, fn: "robot_foc_cbf_3out", arity: 5, numOut: 3, src: K_ROBOT_FOC_3OUT_V62 },
  { id: "K5", dom: 5, fn: "ev_bms_traction_cbf_3out", arity: 5, numOut: 3, src: K_EV_BMS_TRACTION_3OUT_V62 },
  { id: "K6", dom: 6, fn: "aero_pdg_glideslope", arity: 4, numOut: 1, src: K_AERO_PDG_V62 },
];

function approxTokens(s) {
  return (s.match(/[A-Za-z0-9_]+|[^\sA-Za-z0-9_]/g) || []).length;
}

async function evalLocalNodeLanes(lanes, vecsByArity) {
  const nodeOut = {};
  for (const lp of lanes) {
    const vecs = vecsByArity[lp.arity];
    const jsUrl = `data:text/javascript;base64,${Buffer.from(lp.js, "utf8").toString("base64")}`;
    const jsMod = await import(jsUrl);
    const jsFn = jsMod[lp.fn];
    const w1 = await WebAssembly.instantiate(Buffer.from(lp.wasm_b64, "base64"));
    const wFn = w1.instance.exports[lp.fn];
    const ws = await WebAssembly.instantiate(Buffer.from(lp.wasm_simd128_b64, "base64"));
    const n = vecs.length;
    const strideB = n * 4;
    const needB = (lp.arity + 1) * strideB + 4096;
    if (needB > ws.instance.exports.memory.buffer.byteLength) {
      ws.instance.exports.memory.grow(Math.ceil((needB - ws.instance.exports.memory.buffer.byteLength) / 65536));
    }
    const mem = new Int32Array(ws.instance.exports.memory.buffer);
    const jsRes = new Array(n);
    const wasmRes = new Array(n);
    for (let i = 0; i < n; i++) {
      const row = vecs[i];
      for (let a = 0; a < lp.arity; a++) mem[a * n + i] = row[a];
      jsRes[i] = jsFn(...row) | 0;
      wasmRes[i] = wFn(...row) | 0;
    }
    ws.instance.exports[`batch_simd4_${lp.fn}`](0, strideB, lp.arity * strideB, n >> 2);
    const simdRes = Array.from(mem.slice(lp.arity * n, (lp.arity + 1) * n));
    nodeOut[lp.fn] = { js: jsRes, wasm: wasmRes, wasm_simd128: simdRes };
  }
  return nodeOut;
}

async function main() {
  if (HILLS_VERSION !== "6.3.0" || HILLS_V63_VERSION !== "6.3.0") {
    throw new Error(`Expected HILLS v6.3.0, got ${HILLS_VERSION}`);
  }

  // Deterministic 4,096 stratified + boundary vectors for arity 4 and arity 5
  const vecsByArity = {};
  for (const ar of [4, 5]) {
    const rows = [];
    rows.push(new Array(ar).fill(0));
    rows.push([0x7f7f7f7f, 0x7f7f7f7f, 46341, 10000, 196608].slice(0, ar));
    rows.push([-2147483648, 0x01020304, 655360, 32768, -262144].slice(0, ar));
    rows.push([0x10203040, 0x05060708, 65536, 655360, 65536].slice(0, ar));
    let s = 0x9e3779b9 >>> 0;
    const xs = () => {
      s ^= (s << 13) >>> 0;
      s ^= s >>> 17;
      s ^= (s << 5) >>> 0;
      s = s >>> 0;
      return s;
    };
    while (rows.length < 4096) {
      const r = [];
      for (let a = 0; a < ar; a++) r.push((xs() % 1200000) - 600000);
      rows.push(r);
    }
    vecsByArity[ar] = rows;
  }

  const lanes = [];
  const tokenStats = [];
  const autoDispatchAudit = {};

  for (const sp of ALL6_SPECS) {
    const res = compileNarrowWaistV63(sp.src, "hills", null, {
      pipelineStages: 4,
      batchSize: 1_000_000_000,
      env: { hasGpu: true, cpuThreads: 8 },
    });
    const pSmall = analyzeEmpiricalSiliconProfileV63(res.ir, 256, { hasGpu: false, isBrowserWasm: true, cpuThreads: 8 });
    const pMedWasm = analyzeEmpiricalSiliconProfileV63(res.ir, 1_000_000, { hasGpu: false, isBrowserWasm: true, cpuThreads: 8 });
    const pLargeWasm = analyzeEmpiricalSiliconProfileV63(res.ir, 8_000_000, { hasGpu: false, isBrowserWasm: true, cpuThreads: 8 });
    const pMedCpu = analyzeEmpiricalSiliconProfileV63(res.ir, 500_000, { hasGpu: false, isBrowserWasm: false, cpuThreads: 8 });
    const pGpu1B = analyzeEmpiricalSiliconProfileV63(res.ir, 1_000_000_000, { hasGpu: true, isBrowserWasm: false, cpuThreads: 8 });
    autoDispatchAudit[sp.fn] = {
      rtl_class: pGpu1B.rtl_lowering_class,
      batch_256_browser: pSmall.recommended_substrate,
      batch_1m_browser_no_cold_workers: pMedWasm.recommended_substrate,
      batch_8m_browser_workers: pLargeWasm.recommended_substrate,
      batch_500k_cpu8: pMedCpu.recommended_substrate,
      batch_1b_gpu: pGpu1B.recommended_substrate,
    };

    const srcToks = approxTokens(sp.src);
    let emittedToks = 0;
    const countObj = (obj) => {
      if (!obj) return;
      for (const v of Object.values(obj)) {
        if (typeof v === "string") emittedToks += approxTokens(v);
        else if (v instanceof Uint8Array) emittedToks += Math.ceil(v.byteLength / 2);
      }
    };

    if (sp.numOut === 1) {
      countObj(res.targets);
      countObj(res.multicore_targets);
      countObj(res.avionics_space_targets);
      lanes.push({
        id: sp.id,
        dom: sp.dom,
        kernel: sp.fn,
        lane: 0,
        numOut: 1,
        fn: sp.fn,
        arity: sp.arity,
        python: res.targets.python,
        js: res.targets.js,
        csharp: res.targets.csharp,
        wgsl: res.targets.wgsl,
        wasm_b64: Buffer.from(res.targets.wasm).toString("base64"),
        wasm_simd128_b64: Buffer.from(res.targets.wasm_simd128).toString("base64"),
      });
    } else {
      for (let j = 0; j < res.projected_lanes.length; j++) {
        const pl = res.projected_lanes[j];
        countObj(pl.targets);
        lanes.push({
          id: sp.id,
          dom: sp.dom,
          kernel: sp.fn,
          lane: j,
          numOut: sp.numOut,
          fn: pl.ir.name,
          arity: sp.arity,
          python: pl.targets.python,
          js: pl.targets.js,
          csharp: pl.targets.csharp,
          wgsl: pl.targets.wgsl,
          wasm_b64: Buffer.from(pl.targets.wasm).toString("base64"),
          wasm_simd128_b64: Buffer.from(pl.targets.wasm_simd128).toString("base64"),
        });
      }
      countObj(res.multicore_targets);
      countObj(res.avionics_space_targets);
    }

    tokenStats.push({
      id: sp.id,
      fn: sp.fn,
      num_outputs: sp.numOut,
      src_tokens: srcToks,
      emitted_v63_tokens: emittedToks,
      token_leverage_x: Number((emittedToks / srcToks).toFixed(2)),
      wcet_ops: res.static_budget.wcet_ops,
    });
  }

  const hallucinations = [
    { name: "unbounded_loop_trip_gt_64", code: "kernel h1(x: i32) -> i32 { let s: i32 = 0; for (i in 0..500) { s = sadd32(s, x); } return s; }" },
    { name: "int32_literal_overflow", code: "kernel h2(x: i32) -> i32 { return x + 9999999999; }" },
    { name: "wcet_budget_exceeded", budgetCap: 5, code: K_AIOT_CBF_V62 },
    { name: "unknown_unsafe_heap_op", code: "kernel h4(x: i32) -> i32 { return malloc(x); }" },
    { name: "float_nondeterministic_literal", code: "kernel h5(x: i32) -> i32 { return x * 0.3333333; }" },
  ];
  let caughtHallucinations = 0;
  for (const h of hallucinations) {
    let caught = false;
    try {
      compileNarrowWaistV63(h.code, "hills", null, h.budgetCap ? { budget: { max_ops: h.budgetCap } } : {});
    } catch (_e) {
      caught = true;
    }
    if (!caught) throw new Error(`Failed to catch hallucination: ${h.name}`);
    caughtHallucinations++;
  }

  const nodeOutputs = await evalLocalNodeLanes(lanes, vecsByArity);
  const outBundle = path.resolve(process.argv[2] || path.join(ROOT, ".local_scratch", "v63_local_bundle.json"));
  fs.mkdirSync(path.dirname(outBundle), { recursive: true });
  fs.writeFileSync(
    outBundle,
    JSON.stringify({
      hills_version: HILLS_VERSION,
      vecsByArity,
      lanes,
      nodeOutputs,
      tokenStats,
      caughtHallucinations,
      autoDispatchAudit,
      hasO1SecdedMask: HILLS_C99_RUNTIME_HEADER_V62.includes("0x55555555u") && HILLS_C99_RUNTIME_HEADER_V62.includes("0x26u"),
    }),
    "utf8"
  );
  console.log("EXPORT_LOCAL_V63_BUNDLE_OK|lanes=" + lanes.length + "|hallucinations=" + caughtHallucinations);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
