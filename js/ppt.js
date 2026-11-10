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
   has no `commands` at all. Never drop this version.
   Two hosts serve the very same pinned build: if one is blocked or rate
   limited, the other is tried before the deck is declared unbuildable. */
const LIBRARY_VERSION = "0.15.1";
const LIBRARY_URLS = [
  "https://esm.sh/@office-open/pptx@0.15.1",
  "https://cdn.jsdelivr.net/npm/@office-open/pptx@0.15.1/+esm",
];
const LIBRARY_URL = LIBRARY_URLS[0];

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

/* Length checks need kind metadata, not a second placeholder vocabulary.
   The catalog is advisory: missing, malformed or slow metadata must never
   stop an otherwise fillable template. Cache successful metadata only. */
let lengthCatalog = null;
async function kindsForTemplate(file) {
  let timer, controller;
  try {
    if (!lengthCatalog) {
      controller = typeof AbortController === "function" ? new AbortController() : null;
      const pending = (async () => {
        const response = await fetch("./templates/ppt_catalog.json", controller ? { signal: controller.signal } : {});
        if (!response.ok) return null;
        const catalog = await response.json();
        return catalog && Array.isArray(catalog.templates) ? catalog : null;
      })();
      lengthCatalog = await Promise.race([
        pending,
        new Promise((resolve) => { timer = setTimeout(() => { resolve(null); if (controller) controller.abort(); }, 1500); }),
      ]);
    }
    const entry = lengthCatalog && lengthCatalog.templates.find((entry) => entry && entry.file === file);
    const kinds = new Map();
    if (entry && Array.isArray(entry.slides)) entry.slides.forEach((slide, position) => {
      if (slide && typeof slide.kind === "string") kinds.set(Number.isInteger(slide.index) ? slide.index : position, slide.kind);
    });
    return kinds;
  } catch {
    return new Map();
  } finally {
    clearTimeout(timer);
  }
}

/** Budgets apply only AFTER a field matches an existing template token.
    This switch describes limits, not a duplicate list of placeholder names. */
function fieldBudget(kind, name) {
  switch (kind) {
    case "title": return name === "title" || name === "date" ? 8 : name === "subtitle" ? 14 : null;
    case "section": return name === "section_title" ? 8 : name === "section_note" ? 20 : null;
    case "bullets": return /^b\d+$/.test(name) ? 14 : name === "heading" ? 8 : null;
    case "twoCol":
    case "compare": return /_head$/.test(name) ? 5 : /_body$/.test(name) ? 22 : null;
    case "stats": return /_label$/.test(name) ? 5 : /_value$/.test(name) ? { chars: 6 } : null;
    case "timeline": return /^t\d+_detail$/.test(name) ? 10 : /^t\d+$/.test(name) ? 5 : null;
    case "table": return /^r\d+c\d+$/.test(name) ? 8 : null;
    case "quote": return name === "quote" ? 30 : name === "author" ? 6 : null;
    case "closing": return name === "title" ? 5 : name === "subtitle" ? 10 : name === "contact" ? 8 : null;
    case "statement": return name === "text" ? 30 : name === "attribution" ? 6 : null;
    case "heroNumber": return /(?:^|_)value$/.test(name) ? 8 : /(?:^|_)label$/.test(name) ? 6 : null;
    case "agenda": return /^a\d+(?:_detail)?$/.test(name) ? 8 : null;
    case "matrix2x2": return /_head$/.test(name) ? 4 : /_body$/.test(name) ? 12 : /^axis_/.test(name) ? 4 : null;
    case "pyramid": return /^tier\d+$/.test(name) ? 6 : null;
    case "flow": return /^s\d+_detail$/.test(name) ? 8 : /^s\d+$/.test(name) ? 5 : null;
    case "barChart": return /^c\d+$/.test(name) ? 4 : name === "chart_title" ? 8 : null;
    case "qa": return name === "question" ? 5 : name === "note" ? 20 : name === "contact" ? 8 : null;
    case "splitCallout": return /^b[123]$/.test(name) ? 8 : name === "callout_label" ? 4 : null;
    case "gallery": return /^cap\d+$/.test(name) ? 5 : null;
    default: return null;
  }
}

/** Advisory only. Always returns usable text, including if validation fails. */
function validateMatchedText(kind, index, name, value, warnings) {
  try {
    const budget = fieldBudget(kind, name);
    if (budget == null) return value;
    const words = value.trim().match(/\S+/gu) || [];
    const characters = typeof budget === "object";
    const limit = characters ? budget.chars : budget;
    const count = characters ? Array.from(value).length : words.length;
    if (count <= limit) return value;
    warn(warnings, `slide ${index} field ${name}: '${value}' is ${count} ${characters ? "characters" : "words"} (budget ${limit})`);
    if (["statement", "heroNumber", "quote", "qa"].includes(kind)) {
      return (characters ? Array.from(value).slice(0, limit).join("") : words.slice(0, limit).join(" ")) + "…";
    }
  } catch {
    // No validation or diagnostic failure may prevent the patch/download.
  }
  return value;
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

/** Import the pinned library once per module load, trying each host in turn. */
async function loadLibrary() {
  const failures = [];
  for (const url of LIBRARY_URLS) {
    try {
      const mod = await import(url);
      const api = mod && mod.default && mod.default.parsePresentation ? mod.default : mod;
      if (typeof api.parsePresentation !== "function" || typeof api.patchPresentation !== "function") {
        throw new Error("the library did not export parsePresentation / patchPresentation");
      }
      return api;
    } catch (error) {
      failures.push(`${url}: ${describe(error)}`);
    }
  }
  throw new Error(`Could not load the PowerPoint library (${LIBRARY_VERSION}) from any host — ${failures.join(" | ")}`);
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
  const slideKinds = await kindsForTemplate(rawName);

  /* 5 — walk the plan and build one replace command per field */
  const entries = Array.isArray(plan.slides) ? plan.slides : [];
  if (entries.length === 0) {
    warn(warnings, "plan.slides is missing or empty — nothing to fill");
  }

  const commands = [];
  for (let position = 0; position < entries.length; position += 1) {
    const entry = entries[position];
    if (!entry || typeof entry !== "object") {
      warn(warnings, `slide ${position} skipped: not an object`);
      continue;
    }

    /* 5a — slide index. A model that forgets "index" still gets a deck: the
       slides are taken in the order they were written. */
    const givenIndex = entry.index;
    const index = Number.isInteger(givenIndex) && givenIndex >= 0 ? givenIndex : position;
    if (index < 0 || index >= parsed.slides.length) {
      warn(
        warnings,
        `slide skipped: index ${JSON.stringify(index)} is not a slide in ${rawName} (0 to ${parsed.slides.length - 1})`
      );
      continue;
    }

    /* 5b — fields. The documented shape is { index, fields } but a flat
       { index, title, subtitle } is accepted too: every key except index and
       kind is read as a placeholder name. */
    let fields = entry.fields;
    if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
      const flat = {};
      for (const key of Object.keys(entry)) {
        if (key === "index" || key === "kind") continue;
        flat[key] = entry[key];
      }
      fields = Object.keys(flat).length ? flat : null;
    }
    if (!fields) {
      warn(warnings, `slide ${index} skipped: no fields supplied`);
      continue;
    }

    /* 5c — one command per field */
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
          value: validateMatchedText(slideKinds.get(index), index, placeholder, String(value), warnings),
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

  /* 7 — patch every field. One call is the fast path; if the library refuses
     the batch, the fields are applied one at a time so a single bad field
     only costs that field and never the whole deck. */
  let result;
  try {
    result = await patchPresentation({ data: bytes, commands });
  } catch (batchError) {
    console.error("[ppt] batch patch threw. input:", { data: `${bytes.byteLength} bytes`, commands }, batchError);
    warn(warnings, `the batch patch was refused (${describe(batchError)}) — filling field by field`);
    let current = bytes;
    for (const command of commands) {
      try {
        const patched = await patchPresentation({ data: current, commands: [command] });
        if (patched instanceof Uint8Array && patched.byteLength) current = patched;
        else warn(warnings, `field "${command.at && command.at.text && command.at.text.placeholder}" skipped: no file came back`);
      } catch (error) {
        const placeholder = command.at && command.at.text && command.at.text.placeholder;
        warn(warnings, `field "${placeholder}" skipped: ${describe(error)}`);
      }
    }
    if (current === bytes) throw new Error(`Patch failed: ${describe(batchError)}`);
    result = current;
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

/** Reserved field vocabulary for the new kinds; token discovery remains authoritative. */
export function fieldsFor(kind) {
  switch (kind) {
    case "splitCallout":
      return ["heading", "b1", "b2", "b3", "callout_label"];
    case "gallery":
      return ["heading", "cap1", "cap2", "cap3", "cap4", "cap5", "cap6"];

    case "barChart":
      return ["heading", "chart_title", "c1", "v1", "c2", "v2", "c3", "v3", "c4", "v4", "c5", "v5"];

    case "pyramid":
      return ["heading", "tier1", "tier2", "tier3", "tier4"];
    case "flow":
      return ["heading", "s1", "s1_detail", "s2", "s2_detail", "s3", "s3_detail", "s4", "s4_detail", "s5", "s5_detail"];

    case "statement":
      return ["text", "attribution", "eyebrow"];
    case "heroNumber":
      return ["heading", "value", "label", "s1_label", "s1_value", "s2_label", "s2_value"];
    case "agenda":
      return ["heading", "a1", "a1_detail", "a2", "a2_detail", "a3", "a3_detail", "a4", "a4_detail", "a5", "a5_detail", "a6", "a6_detail"];
    case "qa":
      return ["question", "note", "contact"];
    case "matrix2x2":
      return ["heading", "axis_x_left", "axis_x_right", "axis_y_top", "axis_y_bottom", "tl_head", "tl_body", "tr_head", "tr_body", "bl_head", "bl_body", "br_head", "br_body"];
    default: return [];
  }
}
