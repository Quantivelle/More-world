/**
 * pptx.js — PowerPoint presentation generation, entirely on the user's device.
 *
 * A self-contained ES module: no build step, no server, no Node.js APIs.
 * PptxGenJS is pulled once from jsDelivr, so the project stays lightweight
 * and nothing is uploaded anywhere.
 *
 * The AI designs each deck (template, fonts, sizes, colors) through the
 * `design` object; every value is validated and clamped to professional
 * bounds, and every slide is auto-fitted so content always stays inside the
 * slide with a small professional gap on all four sides.
 */

const PPTX_CDN = "https://cdn.jsdelivr.net/npm/@bapunhansdah/pptxgenjs@1.1.3/dist/pptxgen.bundle.js";

let pptxLibPromise = null;

/** Load the PptxGenJS bundle once and hand back its global constructor. */
function loadPptxGen() {
  if (pptxLibPromise) return pptxLibPromise;
  pptxLibPromise = new Promise((resolve, reject) => {
    try {
      if (typeof window !== "undefined" && window.PptxGenJS) {
        resolve(window.PptxGenJS);
        return;
      }
      const script = document.createElement("script");
      script.src = PPTX_CDN;
      script.onload = () => {
        if (window.PptxGenJS) resolve(window.PptxGenJS);
        else reject(new Error("PptxGenJS loaded but its global is missing"));
      };
      script.onerror = () => reject(new Error("could not load PptxGenJS from the CDN"));
      document.head.appendChild(script);
    } catch (error) {
      reject(error);
    }
  });
  return pptxLibPromise;
}

/* ============================================================
   the design system: templates the AI picks, values it may set
   ============================================================ */

export const SLIDE_W = 13.333; // LAYOUT_WIDE, documented in the fork types
export const SLIDE_H = 7.5;

/* four-side professional gaps: nothing may ever sit outside these */
export const GUTTER = {
  left: 0.7,
  right: 0.7,
  top: 0.5,
  bottom: 0.5,
  get boxX() { return GUTTER.left; },
  get boxW() { return SLIDE_W - GUTTER.left - GUTTER.right; },
  get titleY() { return GUTTER.top; },
  get titleH() { return 0.85; },
  get accentY() { return GUTTER.top + GUTTER.titleH + 0.07; },
  get bodyY() { return GUTTER.top + GUTTER.titleH + 0.33; },
  get footH() { return 0.24; },
  get footY() { return SLIDE_H - GUTTER.bottom - GUTTER.footH; },
  get bodyH() { return GUTTER.footY - 0.19 - GUTTER.top - GUTTER.titleH - 0.33; },
};

/* curated professional templates - each one a complete, coherent look */
export const TEMPLATES = {
  executive: {
    background: "F7F7F5", titleColor: "1A1A2E", textColor: "333333", accent: "E94560",
    fontTitle: "Arial", fontBody: "Arial", titleSize: 28, bodySize: 15, footer: "Confidential",
  },
  ocean: {
    background: "F3F7FA", titleColor: "0B3C5D", textColor: "22333B", accent: "1D7874",
    fontTitle: "Georgia", fontBody: "Calibri", titleSize: 28, bodySize: 15, footer: "Confidential",
  },
  noir: {
    background: "14161A", titleColor: "F5F5F5", textColor: "D7DAE0", accent: "F2B138",
    fontTitle: "Georgia", fontBody: "Arial", titleSize: 28, bodySize: 15, footer: "",
  },
  minimal: {
    background: "FFFFFF", titleColor: "111111", textColor: "3A3A3A", accent: "8A8A8A",
    fontTitle: "Arial", fontBody: "Arial", titleSize: 26, bodySize: 14, footer: "",
  },
  forest: {
    background: "F4F7F2", titleColor: "1E3B2F", textColor: "2E4034", accent: "4E7A51",
    fontTitle: "Georgia", fontBody: "Calibri", titleSize: 28, bodySize: 15, footer: "Confidential",
  },
  royal: {
    background: "F7F5FA", titleColor: "2C1A4D", textColor: "3B2E5A", accent: "7A3E9D",
    fontTitle: "Georgia", fontBody: "Calibri", titleSize: 28, bodySize: 15, footer: "Confidential",
  },
};

const FONT_WHITELIST = [
  "Arial", "Calibri", "Georgia", "Verdana", "Tahoma",
  "Trebuchet MS", "Times New Roman", "Courier New", "Helvetica",
];

const isHex = (v) => /^[0-9a-f]{6}$/i.test(String(v || "").trim());

const clampNum = (v, lo, hi, fallback) => {
  const n = Number(v);
  if (!isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
};

/**
 * Resolve the AI's `design` into a complete, safe theme.
 * Unknown template -> "executive". Bad values -> clamped or fallback.
 * Exported so the app preview can render the exact same theme.
 */
export function resolveDesign(design) {
  const d = design && typeof design === "object" ? design : {};
  const wanted = String(d.template || "").toLowerCase().trim();
  const preset = TEMPLATES[wanted] || TEMPLATES.executive;
  const pickFont = (v, fallback) => {
    const s = String(v == null ? "" : v).trim();
    const hit = FONT_WHITELIST.find((f) => f.toLowerCase() === s.toLowerCase());
    return hit || fallback;
  };
  return {
    template: TEMPLATES[wanted] ? wanted : "executive",
    background: isHex(d.background) ? String(d.background).toUpperCase() : preset.background,
    titleColor: isHex(d.titleColor) ? String(d.titleColor).toUpperCase() : preset.titleColor,
    textColor: isHex(d.textColor) ? String(d.textColor).toUpperCase() : preset.textColor,
    accent: isHex(d.accent) ? String(d.accent).toUpperCase() : preset.accent,
    fontTitle: pickFont(d.fontTitle, preset.fontTitle),
    fontBody: pickFont(d.fontBody, preset.fontBody),
    titleSize: clampNum(d.titleSize, 20, 36, preset.titleSize),
    bodySize: clampNum(d.bodySize, 11, 20, preset.bodySize),
    footer: d.footer == null ? preset.footer : String(d.footer).slice(0, 60),
  };
}

/* ============================================================
   the fitting engine: nothing may cross the slide edges
   ============================================================ */

/* average glyph width of proportional fonts, in em - a safe over-estimate */
const CHAR_EM = 0.52;
const LINE_EM = 1.22;
/* the text box keeps a hair of internal padding so glyph edges never
   touch the gutter line */
const TEXT_PAD = 0.14;

/** How many wrapped lines `text` needs at font size `fs` inside width `w`. */
export function countLines(text, w, fs) {
  const cpl = Math.max(6, Math.floor(((w - TEXT_PAD) * 72) / (CHAR_EM * fs)));
  let lines = 0;
  for (const seg of String(text == null ? "" : text).split(/\r?\n/)) {
    const len = seg.trim() ? seg.length : 1;
    lines += Math.max(1, Math.ceil(len / cpl));
  }
  return lines;
}

/** Height in inches a block of `lines` lines takes at font size `fs`. */
function blockHeight(lines, fs) {
  return (lines * LINE_EM * fs) / 72;
}

/** Largest size <= base at which `text` fits in the box; min is the floor. */
export function fitSize(text, w, h, base, min) {
  let fs = Math.round(base);
  const floor = Math.round(min);
  while (fs > floor) {
    if (blockHeight(countLines(text, w, fs), fs) <= h) return fs;
    fs--;
  }
  return floor;
}

/**
 * Split `body` into whole-line chunks; each chunk fits the box at `size`.
 * Used when even the floor size cannot hold everything: the slide is
 * continued on a follow-up slide rather than shrinking into the floor or
 * losing content. The first chunk keeps the original title; continuations
 * get "(cont.)".
 */
export function splitBody(body, w, h, size) {
  const lines = String(body == null ? "" : body).split(/\r?\n/);
  const chunks = [];
  let current = [];
  let currentH = 0;
  const lineH = blockHeight(1, size);
  for (const line of lines) {
    const h1 = blockHeight(countLines(line, w, size), size);
    if (current.length && currentH + h1 > h) {
      chunks.push(current.join("\n"));
      current = [];
      currentH = 0;
    }
    current.push(line);
    currentH += h1;
    // a single monster line that cannot fit anywhere: hard-slice by chars
    if (currentH > h && current.length === 1) {
      const cpl = Math.max(6, Math.floor(((w - TEXT_PAD) * 72) / (CHAR_EM * size)));
      let rest = line;
      while (rest.length > cpl) {
        chunks.push(rest.slice(0, cpl));
        rest = rest.slice(cpl);
      }
      current = rest ? [rest] : [];
      currentH = rest ? lineH : 0;
    }
  }
  if (current.length) chunks.push(current.join("\n"));
  return chunks.length ? chunks : [""];
}

/**
 * Fit one slide's text: shrink the body down to the readable floor first;
 * only when even the floor cannot hold everything does the body continue on
 * extra slides. Returns a list of `{ title, body, titleSize, bodySize }`.
 */
export function fitSlide(title, body, design) {
  const d = design && typeof design === "object" ? design : resolveDesign(null);
  const w = GUTTER.boxW;
  const titleSize = fitSize(title, w, GUTTER.titleH, d.titleSize, 15);
  const whole = String(body == null ? "" : body);
  const fitsAt = (fs) => countLines(whole, w, fs) * LINE_EM * fs / 72 <= GUTTER.bodyH;
  let fs = Math.round(d.bodySize);
  while (fs > 9 && !fitsAt(fs)) fs--;
  if (fitsAt(fs)) return [{ title, body: whole, titleSize, bodySize: fs }];
  // even at the readable floor it does not fit: split at a comfortable size
  const splitSize = Math.min(d.bodySize, 12);
  const bodyChunks = splitBody(whole, w, GUTTER.bodyH, splitSize).filter((c, i, a) => c.trim() || a.length === 1);
  const out = [];
  for (let i = 0; i < bodyChunks.length; i++) {
    const chunk = bodyChunks[i];
    const contTitle = i === 0 ? title : (title ? title + " (cont.)" : "");
    out.push({
      title: contTitle,
      body: chunk,
      titleSize: i === 0 ? titleSize : fitSize(contTitle, w, GUTTER.titleH, d.titleSize, 15),
      bodySize: fitSize(chunk, w, GUTTER.bodyH, splitSize, 9),
    });
  }
  return out.length ? out : [{ title, body: "", titleSize, bodySize: d.bodySize }];
}

/** Fit a whole deck (design resolved once). */
export function fitDeck(slides, design) {
  const d = resolveDesign(design);
  const out = [];
  for (const entry of Array.isArray(slides) ? slides : []) {
    const item = entry && typeof entry === "object" ? entry : {};
    const title = item.title == null ? "" : String(item.title);
    const body = item.body == null ? "" : String(item.body);
    if (typeof item.titleSize === "number" && typeof item.bodySize === "number") {
      out.push({ title, body, titleSize: item.titleSize, bodySize: item.bodySize });
      continue;
    }
    for (const s of fitSlide(title, body, d)) out.push(s);
  }
  return out;
}

/**
 * Build a .pptx deck from slide data and return the finished Blob.
 *
 * Every slide creation, shape addition, and the write call are wrapped in
 * their own try/catch: a non-critical element logs a warning and the rest of
 * the deck keeps building. Only a missing library, a dead master, or a failed
 * write is fatal.
 *
 * @param {object} data `{ slides: [{ title, body }], design: {...} }`
 * @returns {Promise<{ blob: Blob, slides: number }>}
 */
export async function generatePptx(data) {
  const PptxGenJS = await loadPptxGen();

  const slides = data && Array.isArray(data.slides) ? data.slides : null;
  if (!slides || !slides.length) throw new Error("the deck has no slides");
  /* designer JSON: any slide naming a layout goes through the 12 masters */
  if (slides.some((s) => s && typeof s === "object" && s.layout)) {
    return generateLayoutDeck(data);
  }
  const design = resolveDesign(data && data.design);
  const fitted = fitDeck(slides, design);

  let pptx;
  try {
    pptx = new PptxGenJS();
  } catch (error) {
    throw new Error(
      "could not create the presentation: " + (error && error.message ? error.message : error)
    );
  }

  // ---- 16:9 wide canvas, documented in the fork types ----
  try {
    pptx.layout = "LAYOUT_WIDE";
  } catch (error) {
    console.warn("[pptx] layout LAYOUT_WIDE skipped:", error);
  }

  // ---- the master: background, accent line, footer (theme-colored) ----
  const objects = [];
  const addMasterObject = (label, factory) => {
    try {
      objects.push(factory());
    } catch (error) {
      console.warn("[pptx] master element " + label + " skipped:", error);
    }
  };

  addMasterObject("accent line", () => ({
    rect: {
      x: GUTTER.boxX,
      y: GUTTER.accentY,
      w: 2.2,
      h: 0.045,
      fill: { color: design.accent },
    },
  }));
  if (design.footer) {
    addMasterObject("footer", () => ({
      text: {
        text: design.footer,
        options: {
          x: GUTTER.boxX,
          y: GUTTER.footY,
          w: GUTTER.boxW,
          h: GUTTER.footH,
          fontSize: 9,
          color: "999999",
          align: "center",
          fontFace: design.fontBody,
        },
      },
    }));
  }

  try {
    pptx.defineSlideMaster({
      title: "PRO",
      background: { color: design.background },
      objects,
    });
  } catch (error) {
    throw new Error(
      "could not define the slide master: " + (error && error.message ? error.message : error)
    );
  }

  // ---- one slide per fitted entry: every box inside the gutters ----
  let slidesBuilt = 0;
  for (const entry of fitted) {
    const item = entry && typeof entry === "object" ? entry : {};
    const title = item.title == null ? "" : String(item.title);
    const body = item.body == null ? "" : String(item.body);
    const titleSize = Number(item.titleSize) || design.titleSize;
    const bodySize = Number(item.bodySize) || design.bodySize;
    let slide = null;
    try {
      slide = pptx.addSlide({ masterName: "PRO" });
    } catch (error) {
      console.warn("[pptx] addSlide failed (continuing):", error);
      continue;
    }
    slidesBuilt++;
    if (title) {
      try {
        slide.addText(title, {
          x: GUTTER.boxX,
          y: GUTTER.titleY,
          w: GUTTER.boxW,
          h: GUTTER.titleH,
          fontSize: titleSize,
          bold: true,
          color: design.titleColor,
          fontFace: design.fontTitle,
          align: "left",
          valign: "top",
          margin: 0,
        });
      } catch (error) {
        console.warn("[pptx] title failed (continuing):", error);
      }
    }
    if (body) {
      try {
        slide.addText(body, {
          x: GUTTER.boxX,
          y: GUTTER.bodyY,
          w: GUTTER.boxW,
          h: GUTTER.bodyH,
          fontSize: bodySize,
          color: design.textColor,
          fontFace: design.fontBody,
          align: "left",
          valign: "top",
          margin: 0,
        });
      } catch (error) {
        console.warn("[pptx] body failed (continuing):", error);
      }
    }
  }

  if (!slidesBuilt) throw new Error("no slides could be built");

  // ---- write the deck to a Blob (bytes fallback on strict platforms) ----
  let blob;
  try {
    blob = await pptx.write({ outputType: "blob" });
  } catch (error) {
    try {
      const bytes = await pptx.write();
      blob = new Blob([bytes]);
    } catch (error2) {
      throw new Error(
        "could not write the .pptx: " + (error && error.message ? error.message : error)
      );
    }
  }
  if (!blob || typeof blob.size !== "number") throw new Error("the saved .pptx is empty");

  return { blob, slides: slidesBuilt };
}

/**
 * Save a Blob on the user's device with a temporary anchor element
 * (same pattern as docx.js / pdf.js).
 */
export async function downloadBlob(blob, filename) {
  if (!blob || !filename) throw new Error("A blob and filename are required.");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  link.style.position = "fixed";
  link.style.opacity = "0";
  link.style.pointerEvents = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

/* ============================================================
   layout-deck system: the designer JSON

   {"design":{"headingFont":"...","bodyFont":"...",
     "colors":{"bg":"......","ink":"......","muted":"......",
               "accent":"......","accent2":"......"}},
    "slides":[{"layout":"<name>","<placeholderKey>":"value"}, ...]}

   Every design value is validated first (colors, font whitelist, WCAG
   contrast); each slide fills exactly the placeholder keys its layout
   requires (LAYOUTS), with safe fallbacks so one bad slide never stops
   the deck.
   ============================================================ */

/** Layout-deck log line: fallbacks, substitutions, warnings. */
function deckLog(msg) {
  try {
    console.warn("[deck] " + msg);
  } catch (error) {
    /* logging must never break the build */
  }
}

/** Every layout's required placeholder keys. */
export const LAYOUTS = {
  "title": ["title", "subtitle"],
  "section": ["title"],
  "bullets": ["title", "body"],
  "two-col": ["title", "left", "right"],
  "text-image": ["title", "body", "image"],
  "quote": ["quote", "author"],
  "stats": ["title", "s1label", "s1value", "s2label", "s2value", "s3label", "s3value"],
  "comparison": ["title", "leftHead", "rightHead", "leftBody", "rightBody"],
  "timeline": ["title", "n1", "n2", "n3", "n4"],
  "table": ["title", "body"],
  "image-full": ["title", "caption"],
  "closing": ["title", "subtitle"],
};

const LAYOUT_FONT_WHITELIST = ["Arial", "Calibri", "Georgia", "Times New Roman", "Verdana",
  "Trebuchet MS", "Cambria", "Garamond", "Segoe UI", "Helvetica", "Courier New"];

const DESIGN_DEFAULTS = {
  headingFont: "Georgia",
  bodyFont: "Arial",
  colors: { bg: "FFFFFF", ink: "1A1A2E", muted: "6B7280", accent: "E94560", accent2: "0F3460" },
  sizes: {
    title: 40, section: 36, slideTitle: 28, subtitle: 18,
    body: 15, quote: 24, author: 14, statValue: 26, statLabel: 12,
    head: 16, node: 13, caption: 13, footer: 9,
  },
};

/** WCAG relative luminance of a 6-digit hex color. */
function relLum(hex) {
  const ch = (c) => {
    c = c / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

/** WCAG contrast ratio between two 6-digit hex colors. */
function contrastRatio(hexA, hexB) {
  const l1 = relLum(hexA);
  const l2 = relLum(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/**
 * Validate every design value; each substitution is logged.
 * Colors must be 6 hex digits (else the token default), fonts must be on
 * the whitelist (else Arial), sizes clamp to 8-96, and ink-vs-bg contrast
 * below WCAG 4.5 forces ink to 111111.
 */
export function sanitizeDesign(d) {
  const src = d && typeof d === "object" ? d : {};
  const out = {
    headingFont: DESIGN_DEFAULTS.headingFont,
    bodyFont: DESIGN_DEFAULTS.bodyFont,
    colors: Object.assign({}, DESIGN_DEFAULTS.colors),
    sizes: Object.assign({}, DESIGN_DEFAULTS.sizes),
  };

  const pickFont = (raw, key) => {
    const s = String(raw == null ? "" : raw).trim();
    const hit = LAYOUT_FONT_WHITELIST.find((f) => f.toLowerCase() === s.toLowerCase());
    if (!hit) {
      deckLog("substituted " + key + ": '" + s + "' -> 'Arial' (font not in whitelist)");
      return "Arial";
    }
    return hit;
  };
  out.headingFont = pickFont(src.headingFont, "headingFont");
  out.bodyFont = pickFont(src.bodyFont, "bodyFont");

  const srcColors = src.colors && typeof src.colors === "object" ? src.colors : {};
  for (const key of Object.keys(DESIGN_DEFAULTS.colors)) {
    const raw = srcColors[key];
    const s = String(raw == null ? "" : raw).trim();
    if (/^[0-9A-Fa-f]{6}$/.test(s)) {
      out.colors[key] = s.toUpperCase();
    } else {
      deckLog("substituted colors." + key + ": '" + s + "' -> '" + DESIGN_DEFAULTS.colors[key] + "' (not a 6-digit hex color)");
      out.colors[key] = DESIGN_DEFAULTS.colors[key];
    }
  }

  /* absent sizes default silently; provided-but-invalid substitute + log */
  const srcSizes = src.sizes && typeof src.sizes === "object" ? src.sizes : {};
  for (const key of Object.keys(DESIGN_DEFAULTS.sizes)) {
    const raw = srcSizes[key];
    if (raw === undefined || raw === null || raw === "") {
      out.sizes[key] = DESIGN_DEFAULTS.sizes[key];
      continue;
    }
    const n = Number(raw);
    if (isFinite(n) && n >= 8 && n <= 96) {
      out.sizes[key] = n;
    } else {
      deckLog("substituted sizes." + key + ": '" + raw + "' -> '" + DESIGN_DEFAULTS.sizes[key] + "' (size out of 8-96 bounds)");
      out.sizes[key] = DESIGN_DEFAULTS.sizes[key];
    }
  }

  const ratio = contrastRatio(out.colors.ink, out.colors.bg);
  if (ratio < 4.5) {
    deckLog("substituted colors.ink: '" + out.colors.ink + "' -> '111111' (contrast vs bg " + ratio.toFixed(2) + " < 4.5)");
    out.colors.ink = "111111";
  }
  return out;
}

/** One placeholder in a slide master. */
const mPh = (name, type, x, y, w, h, opts) => ({
  placeholder: { options: Object.assign({ name, type, x, y, w, h }, opts || {}) },
});
/** One filled rectangle in a slide master. */
const mRect = (x, y, w, h, color) => ({ rect: { x, y, w, h, fill: { color } } });
/** One static text run in a slide master. */
const mTxt = (str, x, y, w, h, opts) => ({
  text: { text: str, options: Object.assign({ x, y, w, h }, opts || {}) },
});

/**
 * Define the 12 slide masters from the sanitized design. 10 x 5.625 in
 * canvas; every value comes from D. Each master carries the "Confidential"
 * footer and a slide number; one failed master is logged and skipped.
 */
function buildLayoutMasters(pptx, D) {
  const C = D.colors;
  const S = D.sizes;
  const footerObj = mTxt("Confidential", 0.6, 5.3, 4, 0.2, {
    fontFace: D.bodyFont, fontSize: S.footer, color: C.muted,
  });
  const slideNumber = {
    x: 9.0, y: 5.3, w: 0.8, h: 0.2,
    fontFace: D.bodyFont, fontSize: S.footer, color: C.muted, align: "right",
  };
  const titleAt = (x, y, w, h, size, color, extra) =>
    mPh("title", "title", x, y, w, h, Object.assign(
      { fontFace: D.headingFont, bold: true, color: color || C.ink, fontSize: size }, extra || {}
    ));
  const bodyPh = (name, x, y, w, h, size, extra) =>
    mPh(name, "body", x, y, w, h, Object.assign(
      { fontFace: D.bodyFont, color: C.ink, fontSize: size }, extra || {}
    ));

  const masters = [
    {
      title: "title", background: { color: C.bg }, slideNumber,
      objects: [
        mRect(1.0, 3.1, 1.6, 0.06, C.accent),
        titleAt(1.0, 1.9, 8.0, 1.2, S.title),
        bodyPh("subtitle", 1.0, 3.2, 8.0, 0.6, S.subtitle),
        footerObj,
      ],
    },
    {
      title: "section", background: { color: C.bg }, slideNumber,
      objects: [
        mRect(0, 0, 10, 5.625, C.accent),
        titleAt(1.0, 2.2, 8.0, 1.0, S.section, C.bg),
        footerObj,
      ],
    },
    {
      title: "bullets", background: { color: C.bg }, slideNumber,
      objects: [
        mRect(0.6, 1.28, 1.8, 0.04, C.accent),
        titleAt(0.6, 0.35, 8.8, 0.9, S.slideTitle),
        bodyPh("body", 0.6, 1.5, 8.8, 3.9, S.body),
        footerObj,
      ],
    },
    {
      title: "two-col", background: { color: C.bg }, slideNumber,
      objects: [
        mRect(4.95, 1.5, 0.02, 3.9, C.accent2),
        titleAt(0.6, 0.35, 8.8, 0.9, S.slideTitle),
        bodyPh("left", 0.6, 1.5, 4.2, 3.9, S.body),
        bodyPh("right", 5.2, 1.5, 4.2, 3.9, S.body),
        footerObj,
      ],
    },
    {
      title: "text-image", background: { color: C.bg }, slideNumber,
      objects: [
        mRect(0.6, 1.28, 1.8, 0.04, C.accent),
        titleAt(0.6, 0.35, 8.8, 0.9, S.slideTitle),
        bodyPh("body", 0.6, 1.5, 4.6, 3.9, S.body),
        mPh("image", "pic", 5.4, 1.5, 4.0, 3.9, {}),
        footerObj,
      ],
    },
    {
      title: "quote", background: { color: C.bg }, slideNumber,
      objects: [
        mRect(1.0, 1.4, 0.05, 2.6, C.accent),
        mRect(9.0, 1.4, 0.05, 2.6, C.accent),
        bodyPh("quote", 1.0, 1.6, 8.0, 2.2, S.quote, { italic: true }),
        bodyPh("author", 1.0, 4.0, 8.0, 0.4, S.author),
        footerObj,
      ],
    },
    {
      title: "stats", background: { color: C.bg }, slideNumber,
      objects: [
        mRect(0.6, 1.8, 2.6, 2.4, C.accent2),
        mRect(3.6, 1.8, 2.6, 2.4, C.accent2),
        mRect(6.6, 1.8, 2.6, 2.4, C.accent2),
        titleAt(0.6, 0.35, 8.8, 0.9, S.slideTitle),
        bodyPh("s1label", 0.8, 2.15, 2.2, 0.45, S.statLabel, { color: C.bg }),
        bodyPh("s1value", 0.8, 2.65, 2.2, 1.3, S.statValue, { color: C.bg, bold: true }),
        bodyPh("s2label", 3.8, 2.15, 2.2, 0.45, S.statLabel, { color: C.bg }),
        bodyPh("s2value", 3.8, 2.65, 2.2, 1.3, S.statValue, { color: C.bg, bold: true }),
        bodyPh("s3label", 6.8, 2.15, 2.2, 0.45, S.statLabel, { color: C.bg }),
        bodyPh("s3value", 6.8, 2.65, 2.2, 1.3, S.statValue, { color: C.bg, bold: true }),
        footerObj,
      ],
    },
    {
      title: "comparison", background: { color: C.bg }, slideNumber,
      objects: [
        mRect(0.6, 1.5, 4.2, 0.5, C.accent),
        mRect(5.2, 1.5, 4.2, 0.5, C.accent),
        titleAt(0.6, 0.35, 8.8, 0.9, S.slideTitle),
        bodyPh("leftHead", 0.6, 1.5, 4.2, 0.5, S.head, { fontFace: D.headingFont, bold: true }),
        bodyPh("rightHead", 5.2, 1.5, 4.2, 0.5, S.head, { fontFace: D.headingFont, bold: true }),
        bodyPh("leftBody", 0.6, 2.1, 4.2, 3.3, S.body),
        bodyPh("rightBody", 5.2, 2.1, 4.2, 3.3, S.body),
        footerObj,
      ],
    },
    {
      title: "timeline", background: { color: C.bg }, slideNumber,
      objects: [
        mRect(0.6, 2.35, 8.8, 0.03, C.accent2),
        titleAt(0.6, 0.35, 8.8, 0.9, S.slideTitle),
        bodyPh("n1", 0.6, 2.6, 2.1, 1.2, S.node),
        bodyPh("n2", 3.0, 2.6, 2.1, 1.2, S.node),
        bodyPh("n3", 5.4, 2.6, 2.1, 1.2, S.node),
        bodyPh("n4", 7.8, 2.6, 2.1, 1.2, S.node),
        footerObj,
      ],
    },
    {
      title: "table", background: { color: C.bg }, slideNumber,
      objects: [
        titleAt(0.6, 0.35, 8.8, 0.9, S.slideTitle),
        bodyPh("body", 0.6, 1.5, 8.8, 3.9, S.body),
        footerObj,
      ],
    },
    {
      title: "image-full", background: { color: C.bg }, slideNumber,
      objects: [
        mRect(0, 0, 10, 5.625, C.ink),
        titleAt(0.6, 0.35, 8.8, 0.9, S.slideTitle, C.bg),
        bodyPh("caption", 0.6, 4.7, 8.8, 0.5, S.caption, { color: C.bg }),
        footerObj,
      ],
    },
    {
      title: "closing", background: { color: C.bg }, slideNumber,
      objects: [
        mRect(4.4, 3.05, 1.2, 0.04, C.accent),
        titleAt(2.5, 2.3, 5.0, 0.8, S.title, C.ink, { align: "center" }),
        bodyPh("subtitle", 2.5, 3.1, 5.0, 0.5, S.subtitle, { align: "center" }),
        footerObj,
      ],
    },
  ];

  let built = 0;
  for (const m of masters) {
    try {
      pptx.defineSlideMaster(m);
      built++;
    } catch (error) {
      deckLog("WARNING master '" + m.title + "' failed: " + ((error && error.message) || error));
    }
  }
  return built;
}

/**
 * Build a layout deck from designer JSON. Unknown or missing layouts fall
 * back to "bullets"; missing placeholder values become "" (warned); every
 * addText and every slide runs in its own try/catch ("SKIP slide <i>").
 */
export async function generateLayoutDeck(data) {
  const PptxGenJS = await loadPptxGen();

  const slides = data && Array.isArray(data.slides) ? data.slides : null;
  if (!slides || !slides.length) throw new Error("the deck has no slides");
  const D = sanitizeDesign(data && data.design);

  let pptx;
  try {
    pptx = new PptxGenJS();
  } catch (error) {
    throw new Error("could not create the presentation: " + (error && error.message ? error.message : error));
  }
  try {
    pptx.layout = "LAYOUT_16x9"; /* 10 x 5.625 in */
  } catch (error) {
    deckLog("WARNING layout LAYOUT_16x9 skipped: " + ((error && error.message) || error));
  }

  buildLayoutMasters(pptx, D);

  let built = 0;
  for (let i = 0; i < slides.length; i++) {
    const spec = slides[i];
    try {
      let name = spec && spec.layout;
      if (!name || !Array.isArray(LAYOUTS[name])) {
        deckLog("FALLBACK: " + (name == null || name === "" ? "(missing)" : String(name)) + " -> bullets");
        name = "bullets";
      }
      const slide = pptx.addSlide({ masterName: name });
      for (const key of LAYOUTS[name]) {
        try {
          let value = spec ? spec[key] : undefined;
          if (value === undefined || value === null) {
            deckLog("WARNING slide " + i + " missing '" + key + "', using \"\"");
            value = "";
          }
          slide.addText(value, { placeholder: key });
        } catch (error) {
          deckLog("WARNING slide " + i + " placeholder '" + key + "' failed: " + ((error && error.message) || error));
        }
      }
      built++;
    } catch (error) {
      deckLog("SKIP slide " + i);
      deckLog("WARNING slide " + i + " failed: " + ((error && error.message) || error));
    }
  }

  let blob;
  try {
    blob = await pptx.write({ outputType: "blob" });
  } catch (error) {
    throw new Error("could not write the presentation: " + (error && error.message ? error.message : error));
  }
  return { blob, slides, built };
}
