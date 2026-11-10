/**
 * verify-pptx-templates.mjs — fills every template in the PowerPoint catalog
 * and proves no placeholder survives (development tool, not app code).
 *
 * It runs the real js/ppt.js module. That module imports the library from
 * esm.sh because the app has no build step, so this script copies it to a
 * temporary file with the specifier pointed at the locally installed copy —
 * the module's own logic is never modified.
 *
 * Run:  node tools/verify-pptx-templates.mjs
 */

import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOCAL_LIB = pathToFileURL(join(ROOT, "node_modules", "@office-open", "pptx", "dist", "index.mjs")).href;
/* the first pinned host in js/ppt.js — swapped for the local install */
const CDN_SPECIFIER = '"https://esm.sh/@office-open/pptx@0.15.1"';

let source;
try {
  source = readFileSync(join(ROOT, "js", "ppt.js"), "utf8");
} catch (error) {
  console.error("Cannot read js/ppt.js:", error.message);
  process.exit(1);
}
if (!source.includes(CDN_SPECIFIER)) {
  console.error("js/ppt.js no longer pins " + CDN_SPECIFIER + " — update this verifier to match.");
  process.exit(1);
}
/* every other pinned host is dropped too, so the run stays offline */
if (/cdn\.jsdelivr\.net\/npm\/@office-open\/pptx@/.test(source) === false) {
  console.error("js/ppt.js lost its fallback CDN — update this verifier to match.");
  process.exit(1);
}

const shimDir = mkdtempSync(join(tmpdir(), "ppt-verify-"));
const shimPath = join(shimDir, "ppt.local.mjs");
writeFileSync(
  shimPath,
  source
    .replace(CDN_SPECIFIER, JSON.stringify(LOCAL_LIB))
    .replace(/"https:\/\/cdn\.jsdelivr\.net\/npm\/@office-open\/pptx@0\.15\.1\/\+esm"/, JSON.stringify(LOCAL_LIB))
);

/* the module fetches "./templates/<file>" — serve it from disk */
globalThis.fetch = async (url) => {
  const rel = String(url == null ? "" : url).replace(/^\.\//, "");
  try {
    const buf = readFileSync(join(ROOT, rel));
    return {
      ok: true,
      status: 200,
      json: async () => JSON.parse(buf.toString("utf8")),
      arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    };
  } catch {
    return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
  }
};

const { fillPptTemplate } = await import(pathToFileURL(shimPath).href);
const { parsePresentation } = await import(LOCAL_LIB);

const SKIP_KEYS = new Set(["data", "media", "binary", "blob"]);
const PLACEHOLDER_RE = /\{\{([^{}]+)\}\}/g;

function collectStrings(node, out, seen) {
  if (typeof node === "string") { out.push(node); return; }
  if (Array.isArray(node)) { node.forEach((v) => collectStrings(v, out, seen)); return; }
  if (node && typeof node === "object" && !seen.has(node)) {
    seen.add(node);
    for (const key of Object.keys(node)) {
      if (SKIP_KEYS.has(key)) continue;
      collectStrings(node[key], out, seen);
    }
  }
}

async function placeholdersLeft(blob) {
  const parsed = await parsePresentation(blob);
  const strings = [];
  parsed.slides.forEach((slide) => collectStrings(slide, strings, new WeakSet()));
  const left = new Set();
  for (const text of strings) {
    PLACEHOLDER_RE.lastIndex = 0;
    let match;
    while ((match = PLACEHOLDER_RE.exec(text)) !== null) left.add(match[1].trim());
  }
  return { left: [...left], slides: parsed.slides.length };
}

const catalog = JSON.parse(readFileSync(join(ROOT, "templates", "ppt_catalog.json"), "utf8"));
let passed = 0;
const failures = [];

for (const entry of catalog.templates) {
  const plan = {
    template: entry.file,
    slides: entry.slides.map((slide) => ({
      index: slide.index,
      fields: Object.fromEntries(slide.fields.map((name) => [name, /_value$/.test(name) ? "42" : "Sample " + name.replace(/_/g, " ")])),
    })),
  };
  try {
    const result = await fillPptTemplate(plan);
    const { left, slides } = await placeholdersLeft(result.blob);
    if (!(result.blob && result.blob.size > 0)) failures.push(`${entry.id}: empty blob`);
    else if (left.length) failures.push(`${entry.id}: unfilled placeholders ${left.join(", ")}`);
    else if (slides !== entry.slideCount) failures.push(`${entry.id}: ${slides} slides, expected ${entry.slideCount}`);
    else if (result.warnings.length) failures.push(`${entry.id}: ${result.warnings.length} warnings — ${result.warnings[0]}`);
    else passed += 1;
  } catch (error) {
    failures.push(`${entry.id}: ${error && error.message ? error.message : String(error)}`);
  }
}

console.log(`templates: ${catalog.templates.length}`);
console.log(`PASS: ${passed}`);
console.log(`FAIL: ${failures.length}`);
failures.slice(0, 20).forEach((line) => console.log("  " + line));
process.exit(failures.length ? 1 : 0);
