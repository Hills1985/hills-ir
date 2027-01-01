#!/usr/bin/env node
/**
 * HILLS v6.3.0 — Command-Line Interface (`hills`)
 * Author: Wing Hong Chan (Hong Kong, ORCID: 0009-0005-6666-8470)
 * License: MIT
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  HILLS_VERSION,
  compileNarrowWaistAll9,
  compileNarrowWaistV63,
  HILLS_CODE_TO_4D_KERNEL_SRC,
} from "../src/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const PKG_VERSION = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf-8")
).version;

const args = process.argv.slice(2);
const cmd = args[0] || "info";

if (cmd === "info" || cmd === "--version" || cmd === "-v") {
  console.log(JSON.stringify({
    name: "hills-ir",
    version: PKG_VERSION,
    core_version: HILLS_VERSION,
    author: "Wing Hong Chan (Hong Kong, ORCID: 0009-0005-6666-8470)",
    license: "MIT",
    frontends: ["hills", "python", "typescript", "c99", "java"],
    targets: [
      "wasm", "wasm_simd128", "c99", "c99_mcu32", "c99_simd_hal", "misra_c2023_c99", "c99_multicore_soa",
      "rust", "rust_multithread", "cuda_hal", "cuda_max_threads", "metal_msl", "wgsl",
      "python", "js", "go", "java", "kotlin", "swift", "csharp", "luau", "sqlite_c_ext",
      "verilog2005", "verilog_pipelined_axi", "verilog_stagecut_pe", "verilog_space_tmr",
      "verilog_space_perstage_scrub_tmr", "lean4_proof"
    ],
  }, null, 2));
  process.exit(0);
}

if (cmd === "demo-4d") {
  const bundle = compileNarrowWaistAll9(HILLS_CODE_TO_4D_KERNEL_SRC, "auto");
  const mod = await WebAssembly.instantiate(bundle.targets.wasm);
  const fn = mod.instance.exports[bundle.ir.name];
  const sample = fn(0, 0, 0, 0);
  console.log(JSON.stringify({
    kernel: bundle.ir.name,
    semanticSha256: bundle.semanticSha256,
    wasmBytes: bundle.targets.wasm.byteLength,
    sampleOriginQ16: sample,
  }));
  process.exit(0);
}

if (cmd === "compile") {
  const inFile = args[1];
  if (!inFile || !fs.existsSync(inFile)) {
    console.error("Usage: hills compile <source-file> [--target wasm|c99|rust|verilog2005|csharp|js|python|wgsl|luau] [--out <file>]");
    process.exit(2);
  }
  let target = "c99";
  let outFile = "";
  for (let i = 2; i < args.length; i++) {
    if (args[i] === "--target" && args[i + 1]) target = args[++i];
    else if (args[i] === "--out" && args[i + 1]) outFile = args[++i];
  }
  const src = fs.readFileSync(inFile, "utf8");
  const bundle = compileNarrowWaistV63(src, "auto");
  if (!(target in bundle.targets)) {
    console.error(`Unknown target '${target}'. Available: ${Object.keys(bundle.targets).join(", ")}`);
    process.exit(2);
  }
  const artifact = bundle.targets[target];
  if (outFile) {
    fs.writeFileSync(outFile, artifact);
    console.log(JSON.stringify({ ok: true, semanticSha256: bundle.semanticSha256, target, outFile }));
  } else if (artifact instanceof Uint8Array) {
    console.log(Buffer.from(artifact).toString("base64"));
  } else {
    process.stdout.write(String(artifact));
  }
  process.exit(0);
}

if (cmd === "import-hlp") {
  const inFile = args[1];
  const outIdx = args.indexOf("--out");
  const outFile = outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : "";
  if (!inFile || !fs.existsSync(inFile)) {
    console.error("Usage: hills import-hlp <model.safetensors|.pt|.onnx|.json> [--out <bundle.hlp.json>]");
    process.exit(2);
  }
  const pyCode = [
    "import json, sys, pathlib",
    "sys.path.insert(0, str(pathlib.Path(sys.argv[1]) / 'src'))",
    "import hills_importer as imp",
    "pkg = imp.import_model_to_hlp(sys.argv[2])",
    "txt = json.dumps(pkg, indent=2)",
    "if sys.argv[3]: pathlib.Path(sys.argv[3]).write_text(txt + '\\n', encoding='utf-8'); print(json.dumps({'ok': True, 'out': sys.argv[3], 'package_sha256': pkg['package_sha256'], 'semantic_sha256': pkg['semantic_sha256']}))",
    "else: print(txt)",
  ].join("; ");
  const r = spawnSync("python", ["-c", pyCode, REPO_ROOT, path.resolve(inFile), outFile ? path.resolve(outFile) : ""], { stdio: "inherit" });
  process.exit(r.status ?? 1);
}

if (cmd === "verify-hlp") {
  const inFile = args[1];
  if (!inFile || !fs.existsSync(inFile)) {
    console.error("Usage: hills verify-hlp <bundle.hlp.json>");
    process.exit(2);
  }
  const pyCode = [
    "import json, sys, pathlib",
    "sys.path.insert(0, str(pathlib.Path(sys.argv[1]) / 'src'))",
    "import hills_importer as imp",
    "res = imp.verify_hlp_package(sys.argv[2], check_js_runtime=True)",
    "print(json.dumps(res, indent=2))",
    "sys.exit(0 if res.get('valid') else 1)",
  ].join("; ");
  const r = spawnSync("python", ["-c", pyCode, REPO_ROOT, path.resolve(inFile)], { stdio: "inherit" });
  process.exit(r.status ?? 1);
}

console.error(`Unknown command '${cmd}'. Use: hills info | hills demo-4d | hills compile <file> | hills import-hlp <model> | hills verify-hlp <bundle.hlp.json>`);
process.exit(2);
