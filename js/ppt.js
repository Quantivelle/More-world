/**
 * js/ppt.js — fill an existing PowerPoint template, entirely in the browser.
 *
 * One public function, `fillPptTemplate(plan)`, takes the JSON plan the model
 * produces, loads a .pptx from ./templates/, replaces every `{{placeholder}}`
 * it can match, and returns the finished file. No server, no build step, no
 * DOM: the caller decides what to do with the Blob.
 *
 * Nothing here builds slides. The deck's design, layout, fonts and images all
 * come from the template file; this module only swaps text.
 */

/** MIME type of a finished PowerPoint file. */
const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

/* Pinned on purpose: the `commands` patch API exists only in 0.15.x — 0.14.6
   has no `commands` at all. Never drop this version. */
const LIBRARY_URL = "https://esm.sh/@office-open/pptx@0.15.1";

/* Keys that hold embedded bytes or base64 payloads (images, media). Scanning
   them would walk megabytes and match binary noise as text. */
const SKIP_KEYS = new Set(["data", "media", "binary", "blob"]);

/** Matches `{{anything without braces}}`. */
const PLACEHOLDER_RE = /\{\{([^{}]+)\}\}/g;

/** Readable text for any thrown value. */
function describe(error) {
  if (error && error.message) return error.message;
  return String(error);
}

/** Record a warning and surface it in the console; never throws. */
function warn(warnings, message) {
  warnings.push(message);
  console.warn("[ppt] " + message);
  return warnings;
}

/**
 * Collect every string inside a parse tree of unknown shape.
 * Handles strings, arrays and plain objects; skips byte-holding keys;
 * survives reference cycles; ignores numbers, booleans, null and functions.
 */
function collectStrings(node, out, seen) {
  if (typeof node === "string") {
    out.push(node);
    return out;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectStrings(item, out, seen);
    return out;
  }
  if (node && typeof node === "object") {
    if (seen.has(node)) return out; // cyclic reference — already visited
    seen.add(node);
    for (const key of Object.keys(node)) {
      if (SKIP_KEYS.has(key)) continue;
      collectStrings(node[key], out, seen);
    }
  }
  return out;
}

/** Every `{{placeholder}}` name present anywhere in one parsed slide. */
function placeholdersOnSlide(slide) {
  const names = new Set();
  for (const text of collectStrings(slide, [], new WeakSet())) {
    PLACEHOLDER_RE.lastIndex = 0; // shared regex — reset per string
    let match;
    while ((match = PLACEHOLDER_RE.exec(text)) !== null) {
      const name = match[1].trim();
      if (name) names.add(name);
    }
  }
  return names;
}

/** Import the pinned library once per module load. */
async function loadLibrary() {
  try {
    const mod = await import(LIBRARY_URL);
    const api = mod && mod.default && mod.default.parsePresentation ? mod.default : mod;
    if (typeof api.parsePresentation !== "function" || typeof api.patchPresentation !== "function") {
      throw new Error("the library did not export parsePresentation / patchPresentation");
    }
    return api;
  } catch (error) {
    throw new Error(`Could not load the PowerPoint library from ${LIBRARY_URL}: ${describe(error)}`);
  }
}

/**
 * Fill a .pptx template with the values in `plan`.
 *
 * The plan the model must produce:
 *
 *   {
 *     "template": "sample.pptx",
 *     "slides": [
 *       { "index": 0, "fields": { "title": "Quarterly Review", "subtitle": "Q3 2026" } }
 *     ]
 *   }
 *
 * - `template` (string, required): a file name inside ./templates/. It must be
 *   a bare file name — no "/", no "\", no "." or "..".
 * - `slides` (array, required): one entry per slide to fill.
 * - `slides[].index` (integer, required): zero-based slide number in the
 *   template. Out-of-range and non-integer indexes are warned and skipped.
 * - `slides[].fields` (object, required): keys are placeholder names **without**
 *   the braces; values are the replacement text. `null` / `undefined` values
 *   are warned and skipped. Numbers and booleans are converted to text.
 *
 * @param {{template: string, slides: Array<{index: number, fields: Object}>}} plan
 * @returns {Promise<{blob: Blob, fileName: string, warnings: string[]}>}
 *   The finished file, its download name, and every warning raised. The
 *   warnings array is always present so the UI can say "3 fields skipped"
 *   instead of failing.
 * @throws {Error} `Template not found: <name>` — the file is missing or
 *   unreachable (also used when `template` is not a usable name).
 * @throws {Error} `Invalid template: no slides` — the file parsed but has no
 *   slide array.
 * @throws {Error} `No valid placeholders to fill` — nothing in the plan
 *   matched the template.
 * @throws {Error} `Patch failed: <message>` — the library refused the patch.
 */
export async function fillPptTemplate(plan) {
  const warnings = [];

  if (!plan || typeof plan !== "object") {
    throw new Error("Invalid plan: expected an object with template and slides");
  }

  /* 1 — template name. "./templates/" is relative to the page, so a bare file
     name is required: anything else could walk out of the folder. */
  const rawName = typeof plan.template === "string" ? plan.template.trim() : "";
  const unsafe = !rawName || rawName === "." || rawName === ".." ||
    rawName.includes("/") || rawName.includes("\\");
  if (unsafe) {
    throw new Error(`Template not found: ${plan.template === undefined ? "" : String(plan.template)}`);
  }
  const templateUrl = "./templates/" + rawName;

  /* 2 — fetch */
  let response;
  try {
    response = await fetch(templateUrl);
  } catch (error) {
    throw new Error(`Template not found: ${rawName} (${describe(error)})`);
  }
  if (!response.ok) {
    throw new Error(`Template not found: ${rawName} (HTTP ${response.status})`);
  }

  let bytes;
  try {
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    throw new Error(`Invalid template: ${rawName} could not be read (${describe(error)})`);
  }

  /* 3 — parse. `patchPresentation` re-parses `data` itself, so the raw bytes
     are kept for step 7 and only a copy is handed to the parser. */
  const { parsePresentation, patchPresentation } = await loadLibrary();

  let parsed;
  try {
    parsed = await parsePresentation(new Blob([bytes], { type: PPTX_MIME }));
  } catch (error) {
    throw new Error(`Invalid template: ${rawName} could not be parsed (${describe(error)})`);
  }

  /* 4 — the slide array is the only thing the rest of the code trusts */
  if (!Array.isArray(parsed.slides)) {
    throw new Error("Invalid template: no slides");
  }
  if (parsed.slides.length === 0) {
    throw new Error("Invalid template: no slides");
  }

  /* Which placeholders actually exist, per slide. Used to turn a hallucinated
     placeholder into a warning instead of a failed deck: one unmatched
     replace command aborts the whole patch. */
  const known = parsed.slides.map((slide) => placeholdersOnSlide(slide));

  /* 5 — walk the plan and build one replace command per field */
  const entries = Array.isArray(plan.slides) ? plan.slides : [];
  if (entries.length === 0) {
    warn(warnings, "plan.slides is missing or empty — nothing to fill");
  }

  const commands = [];
  for (const entry of entries) {
    /* 5a — slide index */
    const index = entry ? entry.index : undefined;
    if (!Number.isInteger(index) || index < 0 || index >= parsed.slides.length) {
      warn(
        warnings,
        `slide skipped: index ${JSON.stringify(index)} is not a slide in ${rawName} (0 to ${parsed.slides.length - 1})`
      );
      continue;
    }

    const fields = entry.fields;
    if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
      warn(warnings, `slide ${index} skipped: "fields" is missing or is not an object`);
      continue;
    }

    /* 5b — one command per field */
    for (const placeholder of Object.keys(fields)) {
      const value = fields[placeholder];

      if (value === null || value === undefined) {
        warn(warnings, `slide ${index}: field "${placeholder}" skipped: no value supplied`);
        continue;
      }
      if (typeof value === "object") {
        warn(warnings, `slide ${index}: field "${placeholder}" skipped: value is an object, expected text`);
        continue;
      }
      if (!known[index].has(placeholder)) {
        warn(
          warnings,
          `slide ${index}: field "${placeholder}" skipped: ${rawName} has no {{${placeholder}}} on that slide`
        );
        continue;
      }

      try {
        commands.push({
          type: "replace",
          at: { field: "slides", route: [{ index }], text: { placeholder } },
          value: String(value),
        });
      } catch (error) {
        warn(warnings, `slide ${index}: field "${placeholder}" skipped: ${describe(error)}`);
      }
    }
  }

  /* 6 — nothing usable */
  if (commands.length === 0) {
    throw new Error("No valid placeholders to fill");
  }

  /* 7 — one patch call with every surviving command */
  let result;
  try {
    result = await patchPresentation({ data: bytes, commands });
  } catch (error) {
    console.error("[ppt] patchPresentation threw. input:", { data: `${bytes.byteLength} bytes`, commands }, error);
    throw new Error(`Patch failed: ${describe(error)}`);
  }

  /* 8 — validate, wrap, return */
  if (!(result instanceof Uint8Array)) {
    throw new Error(`Patch failed: expected a Uint8Array, received ${typeof result}`);
  }

  return {
    blob: new Blob([result], { type: PPTX_MIME }),
    fileName: "filled-" + Date.now() + ".pptx",
    warnings,
  };
}
