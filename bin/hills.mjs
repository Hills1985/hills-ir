#!/usr/bin/env node
/**
 * HILLS v4.1.0 — Command-Line Interface (`hills`)
 * Author: Wing Hong Chan (Independent Researcher, Hong Kong)
 * License: MIT
 */

import fs from "node:fs";
import {
  HILLS_VERSION,
  compileNarrowWaistAll9,
  HILLS_CODE_TO_4D_KERNEL_SRC,
} from "../src/index.mjs";

const args = process.argv.slice(2);
const cmd = args[0] || "info";

if (cmd === "info" || cmd === "--version" || cmd === "-v") {
  console.log(JSON.stringify({
    name: "hills-ir",
    version: HILLS_VERSION,
    author: "Wing Hong Chan (Independent Researcher, Hong Kong)",
    license: "MIT",
    frontends: ["hills", "python", "typescript", "c99"],
    targets: ["wasm", "csharp", "js", "python", "c99", "rust", "wgsl", "luau", "verilog2005"],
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
  const bundle = compileNarrowWaistAll9(src, "auto");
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

console.error(`Unknown command '${cmd}'. Use: hills info | hills demo-4d | hills compile <file>`);
process.exit(2);
