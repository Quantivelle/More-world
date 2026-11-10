/**
 * make_pptx_templates.mjs — builds the PowerPoint template library (dev tool).
 *
 * Writes every .pptx template listed in TEMPLATES into ./templates/ and
 * regenerates ./templates/ppt_catalog.json from the very same definitions, so
 * the catalog can never drift from the files on disk.
 *
 * Every text box holds a `{{placeholder}}` token. At runtime the app only
 * replaces those tokens — it never builds slides (see js/ppt.js).
 *
 * Run:  node tools/make_pptx_templates.mjs
 */

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generatePresentation } from "@office-open/pptx";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TEMPLATE_DIR = join(ROOT, "templates");
const CATALOG_PATH = join(TEMPLATE_DIR, "ppt_catalog.json");

/* 16:9 slide in centimetres (PowerPoint's widescreen size). */
const W = 33.867;
const H = 19.05;
const M = 2.2; // side margin
const CW = W - M * 2; // content width

/* 12-column grid. GUTTER is calibrated at 1.2 (the legacy card gap) so
   span(6)/span(4)/colX reproduce the original hard-coded geometry exactly —
   (CW-1.2)/2 === span(6) and (CW-2.4)/3 === span(4) down to the emitted
   "cm" string. span(12) === CW by construction. */
const GUTTER = 1.2;
const COL = (CW - 11 * GUTTER) / 12;
const span = (n) => n * COL + (n - 1) * GUTTER; // width of an n-column track
const colX = (i) => M + i * (COL + GUTTER); // left edge of column i (0-based)


// Exact legacy tracks: retain unrounded values until cm() serialization.
const TIMELINE_COL = (CW - 3.0) / 4;
const spanTimeline = (n) => n * TIMELINE_COL + (n - 1) * 1.0;
const timelineX = (i) => M + i * (TIMELINE_COL + 1.0);
const TABLE_COLS = [{ x: M, w: 9.4 }, { x: M + 9.9, w: 9.4 }, { x: M + 19.8, w: 8.4 }];
const tableColX = (k) => TABLE_COLS[k].x;
const tableColW = (k) => TABLE_COLS[k].w;
const barSlotW = () => (span(9) - 4 * 0.25) / 5;
const barSlotX = (i) => colX(2) + i * (barSlotW() + 0.25);

// Sidecar only: never serialize audit roles/tracks into slide objects or XML.
const GRID_AUDIT = new WeakMap();

/* ------------------------------------------------------------------ palettes */
/* bg/ink/muted/accent/accent2 mirror the designer JSON the deck tool uses,
   plus `surface` for cards and panel fills. */
const PALETTES = {
  midnight: { bg: "FFFFFF", ink: "101828", muted: "667085", accent: "0F2A4A", accent2: "3B82F6", surface: "EEF2F7" },
  graphite: { bg: "FFFFFF", ink: "1F2933", muted: "7B8794", accent: "344054", accent2: "98A2B3", surface: "F2F4F7" },
  ocean:    { bg: "FFFFFF", ink: "0B2545", muted: "5C7A99", accent: "13315C", accent2: "2E8BC0", surface: "EAF1F8" },
  indigo:   { bg: "FFFFFF", ink: "1E1B4B", muted: "6D6A9C", accent: "312E81", accent2: "6366F1", surface: "EEF0FB" },
  plum:     { bg: "FFFFFF", ink: "2B1233", muted: "7C5A86", accent: "4A1D5C", accent2: "9333EA", surface: "F5ECF9" },
  forest:   { bg: "FFFFFF", ink: "102A1F", muted: "5C7A66", accent: "14452F", accent2: "2F855A", surface: "EAF4EE" },
  emerald:  { bg: "FFFFFF", ink: "062C22", muted: "5E8073", accent: "065F46", accent2: "10B981", surface: "E7F6F0" },
  teal:     { bg: "FFFFFF", ink: "062A2E", muted: "5A7F85", accent: "0F5C63", accent2: "14B8A6", surface: "E6F6F5" },
  copper:   { bg: "FFFFFF", ink: "2B1A10", muted: "8A6A55", accent: "7C3A12", accent2: "C2703A", surface: "F8EDE4" },
  amber:    { bg: "FFFFFF", ink: "2B2006", muted: "8A7434", accent: "7A5A0B", accent2: "D99A1F", surface: "FBF2DC" },
  slate:    { bg: "FFFFFF", ink: "0F172A", muted: "64748B", accent: "1E293B", accent2: "0EA5E9", surface: "F1F5F9" },
  sunset:   { bg: "FFFFFF", ink: "2B1220", muted: "8A5A6B", accent: "9D174D", accent2: "F97316", surface: "FCE9EF" },
  ruby:     { bg: "FFFFFF", ink: "2B0F14", muted: "8A5A62", accent: "8E1B2E", accent2: "E11D48", surface: "FBE9EC" },
  blush:    { bg: "FFFFFF", ink: "2A1A1F", muted: "8C6E76", accent: "7E3A4C", accent2: "D8A0AE", surface: "FAEFF2" },
};

const FONTS = {
  classic:   { heading: "Georgia", body: "Arial" },
  modern:    { heading: "Segoe UI", body: "Calibri" },
  editorial: { heading: "Cambria", body: "Calibri" },
  refined:   { heading: "Garamond", body: "Verdana" },
  technical: { heading: "Trebuchet MS", body: "Trebuchet MS" },
};

/* ------------------------------------------------------------------ helpers */
const cm = (value) => `${Number(value.toFixed(3))}cm`;
const token = (name) => `{{${name}}}`;

/** A filled rectangle. `fill` is a 6-digit hex with no "#". */
function box({ x, y, w, h, fill, geometry = "rect", grid = null }) {
  const child = {
    shape: {
      properties: { geometry, ...(fill ? { fill } : {}) },
      x: cm(x),
      y: cm(y),
      width: cm(w),
      height: cm(h),
    },
  };
  GRID_AUDIT.set(child, { role: "card", ...grid });
  return child;
}

// Per-palette 13pt correction; never modify the palette definitions themselves.
const READABLE_13 = new Map(["graphite", "emerald", "teal", "ocean"].map((name) =>
  [PALETTES[name].muted, PALETTES[name].ink]
));

// Text on an accent2 fill uses white (or the palette's ink-inverse) unless muted is verified ≥ 4.5:1 at that exact size for that exact palette.
// Keep verified passing ink; approved black fallback covers ocean/indigo where neither white nor ink reaches 4.5:1 at regular 14pt.
const ACCENT2_LABEL_COLORS = new Map(Object.entries(PALETTES).map(([name, p]) =>
  [p.accent2, ({ ocean: "000000", indigo: "000000", plum: "FFFFFF", forest: "FFFFFF", ruby: "FFFFFF" })[name] || p.ink]
));

/** One text box: one paragraph, one run, no fill. */
function text({ x, y, w, h, value, size = 14, font, color, bold = false, italic = false, align = "left", grid = null }) {
  if (size === 13) color = READABLE_13.get(color) || color;
  const child = {
    shape: {
      properties: { geometry: "rect" },
      x: cm(x),
      y: cm(y),
      width: cm(w),
      height: cm(h),
      textBody: {
        paragraphs: [
          {
            properties: { alignment: align },
            children: [{ text: value, size, bold, italic, font, fill: color }],
          },
        ],
      },
    },
  };
  GRID_AUDIT.set(child, { role: "content block", ...grid });
  return child;
}

/** Bottom accent rule every content slide carries. */
const footer = (p) => box({ x: 0, y: H - 0.75, w: W, h: 0.75, fill: p.accent });

/* --------------------------------------------------------------- slide kinds */
/* Each builder receives the placeholder names in order and returns a slide. */

function titleSlide([title, subtitle, date], p, f) {
  return {
    // off-grid: full-bleed panel — slide background, not grid-tracked.
    background: { fill: p.accent },
    children: [
      box({ grid: { role: "decoration" }, x: colX(0), y: 5.9, w: 0.32, h: 5.6, fill: p.accent2 }),
      text({ grid: { x: colX(0), w: span(12) }, x: colX(0) + 1.1, y: 5.7, w: span(12) - 1.1, h: 4.6, value: token(title), size: 40, font: f.heading, color: p.bg, bold: true }),
      text({ grid: { x: colX(0), w: span(12) }, x: colX(0) + 1.1, y: 10.6, w: span(12) - 1.1, h: 1.8, value: token(subtitle), size: 18, font: f.body, color: p.bg }),
      text({ grid: { x: colX(0), w: span(12) }, x: colX(0) + 1.1, y: 12.9, w: span(12) - 1.1, h: 1.2, value: token(date), size: 12, font: f.body, color: p.bg }),
      box({ x: 0, y: H - 0.75, w: W, h: 0.75, fill: p.accent2 }),
    ],
  };
}

function sectionSlide([title, subtitle], p, f) {
  return {
    // off-grid: full-bleed panel — slide background, not grid-tracked.
    background: { fill: p.ink },
    children: [
      box({ grid: { role: "decoration" }, x: colX(0), y: 8.4, w: 3.2, h: 0.22, fill: p.accent2 }),
      text({ x: colX(0), y: 9.0, w: span(12), h: 3.4, value: token(title), size: 34, font: f.heading, color: p.bg, bold: true }),
      text({ x: colX(0), y: 12.4, w: span(12), h: 1.6, value: token(subtitle), size: 15, font: f.body, color: p.bg }),
      box({ x: 0, y: H - 0.75, w: W, h: 0.75, fill: p.accent2 }),
    ],
  };
}

function bulletsSlide([heading, ...bullets], p, f) {
  const children = [
    box({ grid: { role: "decoration" }, x: colX(0), y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
    text({ x: colX(0), y: 2.7, w: span(12), h: 2.1, value: token(heading), size: 32, font: f.heading, color: p.ink, bold: true }),
  ];
  // Three short supports span y=5..17. The boxes are 2.4cm tall, separated
  // by 2.4cm gaps; this avoids both a full-width oversized body box and the
  // legacy bottom dead band. Step 7 handles warnings for extra payload keys.
  bullets.slice(0, 3).forEach((name, i) => {
    const y = 5 + i * 4.8;
    children.push(
      text({ grid: { role: "decoration" }, x: colX(0), y, w: 0.7, h: 2.4, value: "•", size: 14, font: f.body, color: p.ink }),
      text({ grid: { x: colX(0), w: span(12) }, x: colX(0) + 0.7, y, w: span(12) - 0.7, h: 2.4, value: token(name), size: 14, font: f.body, color: p.ink }),
    );
  });
  children.push(footer(p));
  return { background: { fill: p.bg }, children };
}

function twoColSlide([heading, lh, lb, rh, rb], p, f) {
  const cardW = span(6);
  const leftX = colX(0);
  const rightX = colX(6);
  return {
    background: { fill: p.bg },
    children: [
      box({ grid: { role: "decoration" }, x: M, y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
      text({ x: M, y: 2.7, w: CW, h: 2.1, value: token(heading), size: 30, font: f.heading, color: p.ink, bold: true }),
      box({ x: leftX, y: 5.6, w: cardW, h: 9.6, fill: p.surface }),
      box({ x: rightX, y: 5.6, w: cardW, h: 9.6, fill: p.surface }),
      text({ x: leftX + 0.7, y: 6.2, w: cardW - 1.4, h: 1.6, value: token(lh), size: 17, font: f.heading, color: p.accent, bold: true }),
      text({ x: leftX + 0.7, y: 8.0, w: cardW - 1.4, h: 6.4, value: token(lb), size: 13, font: f.body, color: p.ink }),
      text({ x: rightX + 0.7, y: 6.2, w: cardW - 1.4, h: 1.6, value: token(rh), size: 17, font: f.heading, color: p.accent, bold: true }),
      text({ x: rightX + 0.7, y: 8.0, w: cardW - 1.4, h: 6.4, value: token(rb), size: 13, font: f.body, color: p.ink }),
      footer(p),
    ],
  };
}

function statsSlide([heading, l1, v1, l2, v2, l3, v3], p, f) {
  const cardW = span(4);
  const rows = [
    [l1, v1],
    [l2, v2],
    [l3, v3],
  ];
  const children = [
    box({ grid: { role: "decoration" }, x: M, y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
    text({ x: M, y: 2.7, w: CW, h: 2.1, value: token(heading), size: 26, font: f.heading, color: p.ink, bold: true }),
  ];
  rows.forEach(([label, value], i) => {
    const x = colX(i * 4);
    children.push(
      box({ x, y: 6.0, w: cardW, h: 7.4, fill: p.surface }),
      box({ grid: { role: "decoration" }, x, y: 6.0, w: cardW, h: 0.22, fill: p.accent }),
      text({ x: x + 0.8, y: 7.2, w: cardW - 1.6, h: 3.2, value: token(value), size: 34, font: f.heading, color: p.accent, bold: true }),
      text({ x: x + 0.8, y: 10.6, w: cardW - 1.6, h: 2.2, value: token(label), size: 13, font: f.body, color: p.muted })
    );
  });
  children.push(footer(p));
  return { background: { fill: p.bg }, children };
}

function compareSlide([heading, lh, lb, rh, rb], p, f) {
  const cardW = span(6);
  const leftX = colX(0);
  const rightX = colX(6);
  return {
    background: { fill: p.bg },
    children: [
      box({ grid: { role: "decoration" }, x: M, y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
      text({ x: M, y: 2.7, w: CW, h: 2.1, value: token(heading), size: 30, font: f.heading, color: p.ink, bold: true }),
      box({ x: leftX, y: 5.6, w: cardW, h: 9.6, fill: p.accent }),
      box({ x: rightX, y: 5.6, w: cardW, h: 9.6, fill: p.surface }),
      text({ x: leftX + 0.7, y: 6.2, w: cardW - 1.4, h: 1.8, value: token(lh), size: 18, font: f.heading, color: p.bg, bold: true }),
      text({ x: leftX + 0.7, y: 8.2, w: cardW - 1.4, h: 6.2, value: token(lb), size: 13, font: f.body, color: p.bg }),
      text({ x: rightX + 0.7, y: 6.2, w: cardW - 1.4, h: 1.8, value: token(rh), size: 18, font: f.heading, color: p.accent, bold: true }),
      text({ x: rightX + 0.7, y: 8.2, w: cardW - 1.4, h: 6.2, value: token(rb), size: 13, font: f.body, color: p.ink }),
      footer(p),
    ],
  };
}

function timelineSlide([heading, t1, d1, t2, d2, t3, d3, t4, d4], p, f) {
  /* Legacy 4-card row: gap 1.0, card width 6.617. This row is NOT on the
     uniform grid (span(3) would be 6.467 with the 1.2 gutter), so its track
     values are kept verbatim for pixel identity; snapping to the grid would
     change card widths and positions. */
  const cardW = spanTimeline(1);
  const rows = [
    [t1, d1],
    [t2, d2],
    [t3, d3],
    [t4, d4],
  ];
  const children = [
    box({ grid: { role: "decoration" }, x: colX(0), y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
    text({ x: colX(0), y: 2.7, w: span(12), h: 2.1, value: token(heading), size: 30, font: f.heading, color: p.ink, bold: true }),
    box({ grid: { role: "decoration" }, x: colX(0), y: 7.4, w: span(12), h: 0.18, fill: p.accent2 }),
  ];
  rows.forEach(([title, detail], i) => {
    const x = timelineX(i);
    children.push(
      box({ x, y: 6.2, w: cardW, h: 7.2, fill: p.surface }),
      box({ grid: { role: "decoration" }, x: x + 0.6, y: 6.9, w: 1.6, h: 1.6, fill: p.accent }),
      text({ x: x + 0.7, y: 8.9, w: cardW - 1.4, h: 1.6, value: token(title), size: 15, font: f.heading, color: p.accent, bold: true }),
      text({ x: x + 0.7, y: 10.6, w: cardW - 1.4, h: 2.4, value: token(detail), size: 12, font: f.body, color: p.ink })
    );
  });
  children.push(footer(p));
  return { background: { fill: p.bg }, children };
}

function tableSlide([heading, c1, c2, c3, ...cells], p, f) {
  const rows = Math.max(1, Math.floor(cells.length / 3));
  /* Legacy table columns: unequal widths (9.4/9.4/8.4) on 0.5 gaps — not
     expressible on the uniform grid (span(4) would be 9.022 at colX(4i)),
     so the track values are kept verbatim for pixel identity. Named track helpers avoid shadowing the uniform grid's colX(). */
  const top = 5.6;
  const rowH = Math.min(1.9, (H - top - 1.6) / rows);
  const children = [
    box({ grid: { role: "decoration" }, x: colX(0), y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
    text({ x: colX(0), y: 2.7, w: span(12), h: 2.1, value: token(heading), size: 30, font: f.heading, color: p.ink, bold: true }),
    box({ x: colX(0), y: top, w: span(12), h: rowH, fill: p.accent }),
  ];
  [c1, c2, c3].forEach((name, i) => {
    children.push(
      text({ grid: { x: tableColX(i), w: tableColW(i) }, x: tableColX(i) + 0.5, y: top + 0.35, w: tableColW(i) - 1, h: rowH - 0.6, value: token(name), size: 13, font: f.heading, color: p.bg, bold: true })
    );
  });
  for (let r = 0; r < rows; r += 1) {
    const y = top + rowH * (r + 1);
    if (r % 2 === 0) children.push(box({ x: colX(0), y, w: span(12), h: rowH, fill: p.surface }));
    for (let c = 0; c < 3; c += 1) {
      const name = cells[r * 3 + c];
      if (!name) continue;
      children.push(
        text({ grid: { x: tableColX(c), w: tableColW(c) }, x: tableColX(c) + 0.5, y: y + 0.3, w: tableColW(c) - 1, h: rowH - 0.5, value: token(name), size: 12, font: f.body, color: p.ink })
      );
    }
  }
  children.push(footer(p));
  return { background: { fill: p.bg }, children };
}

function quoteSlide([quote, author], p, f) {
  return {
    // off-grid: full-bleed panel — slide background, not grid-tracked.
    background: { fill: p.accent },
    children: [
      box({ grid: { role: "decoration" }, x: colX(0), y: 5.4, w: 0.32, h: 8.2, fill: p.accent2 }),
      text({ grid: { x: colX(0), w: span(12) }, x: colX(0) + 1.2, y: 5.4, w: span(12) - 2.4, h: 6.4, value: "“" + token(quote) + "”", size: 32, font: f.heading, color: p.bg, italic: true }),
      text({ grid: { x: colX(0), w: span(12) }, x: colX(0) + 1.2, y: 12.2, w: span(12) - 2.4, h: 1.6, value: token(author), size: 14, font: f.body, color: p.bg }),
      box({ x: 0, y: H - 0.75, w: W, h: 0.75, fill: p.accent2 }),
    ],
  };
}

function closingSlide([title, subtitle, contact], p, f) {
  return {
    // off-grid: full-bleed panel — slide background, not grid-tracked.
    background: { fill: p.ink },
    children: [
      box({ grid: { role: "decoration" }, x: colX(0), y: 6.2, w: 3.2, h: 0.22, fill: p.accent2 }),
      text({ x: colX(0), y: 6.9, w: span(12), h: 3.6, value: token(title), size: 36, font: f.heading, color: p.bg, bold: true }),
      text({ x: colX(0), y: 10.8, w: span(12), h: 1.8, value: token(subtitle), size: 16, font: f.body, color: p.bg }),
      text({ x: colX(0), y: 13.0, w: span(12), h: 1.4, value: token(contact), size: 12, font: f.body, color: p.bg }),
      box({ x: 0, y: H - 0.75, w: W, h: 0.75, fill: p.accent2 }),
    ],
  };
}

function statementSlide([statement, attribution, eyebrow], p, f) {
  return { background: { fill: p.ink }, children: [
    text({ x: colX(1), y: 4, w: span(10), h: 1, value: token(eyebrow), size: 12, font: f.body, color: p.bg, align: "center" }),
    text({ x: colX(1), y: 6, w: span(10), h: 6, value: token(statement), size: 54, font: f.heading, color: p.bg, bold: true, align: "center" }),
    text({ x: colX(1), y: 13.5, w: span(10), h: 1.5, value: token(attribution), size: 18, font: f.body, color: p.bg, align: "center" }),
  ] };
}

function heroNumberSlide([heading, value, label, l1, v1, l2, v2], p, f) {
  const children = [
    text({ x: colX(0), y: 2.7, w: span(12), h: 2.1, value: token(heading), size: 26, font: f.heading, color: p.ink, bold: true }),
    text({ x: colX(0), y: 6, w: span(5), h: 6.5, value: token(value), size: 128, font: f.heading, color: p.ink, bold: true }),
    text({ x: colX(0), y: 13, w: span(5), h: 2, value: token(label), size: 13, font: f.body, color: p.ink }),
  ];
  // Three sizes only: support values share the 26 pt heading scale.
  [[l1, v1], [l2, v2]].forEach(([labelName, valueName], i) => {
    const x = colX(5), y = 5.5 + i * 5.8;
    children.push(
      box({ x, y, w: span(6), h: 5.5, fill: p.surface }),
      text({ x: x + 0.7, y: y + 0.7, w: span(6) - 1.4, h: 1.8, value: token(valueName), size: 26, font: f.heading, color: p.ink, bold: true }),
      text({ x: x + 0.7, y: y + 3, w: span(6) - 1.4, h: 1.6, value: token(labelName), size: 13, font: f.body, color: p.ink }),
    );
  });
  return { background: { fill: p.bg }, children };
}

function agendaSlide([heading, ...items], p, f) {
  const children = [text({ x: colX(0), y: 2.7, w: span(12), h: 2.1, value: token(heading), size: 32, font: f.heading, color: p.ink, bold: true })];
  // Detail vocabulary is reserved; v1 deliberately renders titles only.
  items.filter((_, i) => i % 2 === 0).slice(0, 6).forEach((name, i) => {
    const y = 5.5 + i * 2.1;
    children.push(
      text({ x: colX(0), y, w: span(1), h: 1.8, value: String(i + 1), size: 26, font: f.heading, color: p.ink, bold: true }),
      text({ x: colX(1), y, w: span(11), h: 1.8, value: token(name), size: 14, font: f.body, color: p.ink }),
    );
  });
  return { background: { fill: p.bg }, children };
}

function qaSlide([question, note, contact], p, f) {
  return { background: { fill: p.accent }, children: [
    text({ x: colX(1), y: 6, w: span(10), h: 3, value: token(question), size: 72, font: f.heading, color: p.bg, bold: true, align: "center" }),
    text({ x: colX(1), y: 9, w: span(10), h: 2, value: token(note), size: 18, font: f.body, color: p.bg, align: "center" }),
    text({ x: colX(1), y: 15, w: span(10), h: 1.2, value: token(contact), size: 12, font: f.body, color: p.bg, align: "center" }),
  ] };
}

function matrix2x2Slide([heading, xl, xr, yt, yb, ...cells], p, f) {
  const children = [text({ x: colX(0), y: 2.7, w: span(12), h: 1.3, value: token(heading), size: 30, font: f.heading, color: p.ink, bold: true })];
  // Axis labels use ink rather than low-contrast palette muted colors.
  [xl, xr].forEach((name, i) => children.push(text({ x: colX(1 + i * 5), y: 4.3, w: span(5), h: 1, value: token(name), size: 13, font: f.body, color: p.ink, align: "center" })));
  [yt, yb].forEach((name, i) => children.push(text({ x: colX(0), y: 7 + i * 5.8, w: span(1), h: 2.5, value: token(name), size: 13, font: f.body, color: p.ink })));
  for (let i = 0; i < 4; i += 1) {
    const x = colX(1 + (i % 2) * 5), y = 5.5 + Math.floor(i / 2) * 5.8;
    children.push(
      box({ x, y, w: span(5), h: 5.5, fill: p.surface }),
      text({ x: x + 0.7, y: y + 0.5, w: span(5) - 1.4, h: 1.2, value: token(cells[i * 2]), size: 17, font: f.heading, color: p.ink, bold: true }),
      text({ x: x + 0.7, y: y + 2, w: span(5) - 1.4, h: 3, value: token(cells[i * 2 + 1]), size: 13, font: f.body, color: p.ink }),
    );
  }
  return { background: { fill: p.bg }, children };
}

function pyramidSlide([heading, ...tiers], p, f) {
  const children = [text({ x: colX(0), y: 2.7, w: span(12), h: 2.1, value: token(heading), size: 32, font: f.heading, color: p.ink, bold: true })];
  // Four tiers only; tier1 is the narrow surface layer, tier4 the foundation.
  tiers.slice(0, 4).forEach((name, i) => {
    const w = span(5 + 2 * i), x = M + (CW - w) / 2, y = 5.5 + i * 2.4;
    const fill = i % 2 === 0 ? p.accent : p.surface;
    children.push(
      // off-grid: centered grid span — odd spans centered within span(12).
      box({ grid: { exception: "centered grid span", span: 5 + 2 * i }, x, y, w, h: 2.2, fill, geometry: "roundRect" }),
      // off-grid: centered grid span — label inherits this tier’s outer track.
      text({ grid: { exception: "centered grid span", span: 5 + 2 * i, x, w }, x: x + 0.4, y: y + 0.5, w: w - 0.8, h: 1.2, value: token(name), size: 14, font: f.body, color: i % 2 === 0 ? p.bg : p.ink, align: "center" }),
    );
  });
  return { background: { fill: p.bg }, children };
}

function flowSlide([heading, ...steps], p, f) {
  const children = [text({ x: colX(0), y: 2.7, w: span(12), h: 2.1, value: token(heading), size: 32, font: f.heading, color: p.ink, bold: true })];
  // Approved v1: four span(3) tracks, 1.2 cm gutters. Details and step5
  // remain vocabulary-only; no fourth size or fractional grid tracks.
  steps.filter((_, i) => i % 2 === 0).slice(0, 4).forEach((name, i) => {
    const x = colX(i * 3), w = span(3);
    children.push(
      box({ x, y: 6.5, w, h: 2, fill: p.accent }),
      text({ x: x + 0.4, y: 6.7, w: w - 0.8, h: 1.5, value: String(i + 1).padStart(2, "0"), size: 28, font: f.heading, color: p.bg, bold: true, align: "center" }),
      text({ x, y: 9, w, h: 3, value: token(name), size: 14, font: f.body, color: p.ink, align: "center" }),
    );
    // Separate short bars, not a continuous timeline rule or connectors.
    if (i < 3) children.push(box({ grid: { role: "decoration" }, x: x + w + (GUTTER - 0.4) / 2, y: 7.425, w: 0.4, h: 0.15, fill: p.accent }));
  });
  return { background: { fill: p.bg }, children };
}

function barChartSlide([heading, chartTitle, ...pairs], p, f) {
  // Designed mockup, NOT a live chart. Never parse the v1..v5 tokens: content
  // arrives after build, and the filler must not alter this fixed geometry.
  const heights = [4.4, 6.2, 8, 5.1, 3.3];
  const plotX = colX(2), plotW = span(9), baseline = 15.5;
  // off-grid: chart internal — bar slots use their exact, calibrated local track.
  // Approved local exception: equal slots inside the grid-aligned plot.
  const barW = barSlotW();
  const children = [
    text({ x: colX(0), y: 2.7, w: span(12), h: 2.1, value: token(heading), size: 30, font: f.heading, color: p.ink, bold: true }),
    // Ink is used instead of low-contrast muted colors in some palettes.
    text({ x: plotX, y: 5, w: plotW, h: 1, value: token(chartTitle), size: 13, font: f.body, color: p.ink }),
    box({ grid: { role: "decoration" }, x: plotX - 0.04, y: 7.5, w: 0.04, h: 8.04, fill: p.ink }),
    box({ grid: { role: "decoration" }, x: plotX, y: baseline, w: plotW, h: 0.04, fill: p.ink }),
  ];
  [0, 25, 50, 75, 100].forEach((tick, i) => {
    const y = baseline - i * 2;
    children.push(
      text({ x: colX(0), y: y - 0.35, w: span(2), h: 0.7, value: String(tick), size: 10, font: f.body, color: p.ink, align: "right" }),
      box({ grid: { role: "decoration" }, x: plotX - 0.15, y, w: 0.15, h: 0.04, fill: p.ink }),
    );
  });
  heights.forEach((h, i) => {
    const x = barSlotX(i), y = baseline - h;
    // Ink backing gives even low-contrast accent2 a visible boundary.
    children.push(
      box({ x, y, w: barW, h, fill: p.ink }),
      box({ x: x + 0.04, y: y + 0.04, w: barW - 0.08, h: h - 0.08, fill: i === 2 ? p.accent2 : p.accent }),
      text({ x, y: y - 1, w: barW, h: 0.9, value: token(pairs[i * 2 + 1]), size: 13, font: f.body, color: p.ink, align: "center" }),
      text({ x, y: baseline + 0.35, w: barW, h: 1.1, value: token(pairs[i * 2]), size: 10, font: f.body, color: p.ink, align: "center" }),
    );
  });
  children.push(text({ x: plotX, y: 17.2, w: plotW, h: 0.9, value: "Illustrative bar heights — not scaled to values", size: 10, font: f.body, color: p.ink }));
  return { background: { fill: p.bg }, children };
}

function splitCalloutSlide([heading, b1, b2, b3, calloutLabel], p, f) {
  // Colored block only: the filler replaces text, never inserts photos.
  const children = [
    text({ x: colX(0), y: 2.7, w: span(7), h: 2.1, value: token(heading), size: 32, font: f.heading, color: p.ink, bold: true }),
    box({ x: colX(7), y: 5.5, w: span(5), h: 10, fill: p.accent2, geometry: "roundRect" }),
    text({ x: colX(7) + 0.7, y: 9.7, w: span(5) - 1.4, h: 1.6, value: token(calloutLabel), size: 14, font: f.heading, color: ACCENT2_LABEL_COLORS.get(p.accent2), align: "center" }),
  ];
  [b1, b2, b3].forEach((name, i) => {
    const y = 5.5 + i * 3;
    children.push(
      text({ grid: { role: "decoration" }, x: colX(0), y, w: 0.8, h: 2.2, value: "•", size: 14, font: f.body, color: p.ink }),
      text({ grid: { x: colX(0), w: span(7) }, x: colX(0) + 0.8, y, w: span(7) - 0.8, h: 2.2, value: token(name), size: 14, font: f.body, color: p.ink }),
    );
  });
  return { background: { fill: p.bg }, children };
}

function gallerySlide([heading, ...captions], p, f) {
  const children = [text({ x: colX(0), y: 2.7, w: span(12), h: 2.1, value: token(heading), size: 28, font: f.heading, color: p.ink, bold: true })];
  // Approved grid positions take precedence over the conflicting 0.3 cm gap.
  // These decorative blocks are not pictures or picture placeholders.
  captions.slice(0, 6).forEach((name, i) => {
    const x = colX((i % 3) * 4), y = i < 3 ? 5.5 : 11.5;
    children.push(
      box({ x, y, w: span(3), h: 4, fill: i % 2 === 0 ? p.surface : p.accent2, geometry: "roundRect" }),
      // Ink keeps small captions readable across every palette.
      text({ x, y: y + 4.8, w: span(3), h: 1.1, value: token(name), size: 12, font: f.body, color: p.ink }),
    );
  });
  return { background: { fill: p.bg }, children };
}

const KINDS = {
  splitCallout: splitCalloutSlide,
  gallery: gallerySlide,
  barChart: barChartSlide,
  pyramid: pyramidSlide,
  flow: flowSlide,
  statement: statementSlide,
  heroNumber: heroNumberSlide,
  agenda: agendaSlide,
  qa: qaSlide,
  matrix2x2: matrix2x2Slide,

  title: titleSlide,
  section: sectionSlide,
  bullets: bulletsSlide,
  twoCol: twoColSlide,
  stats: statsSlide,
  compare: compareSlide,
  timeline: timelineSlide,
  table: tableSlide,
  quote: quoteSlide,
  closing: closingSlide,
};

/* ------------------------------------------------------------ field naming */
/* Placeholder names depend on the slide KIND only, never on the template or
   the slide position. Two slides of the same kind in one deck therefore share
   placeholder names — that is safe because every replace command is scoped to
   one slide index, and it keeps the model's field vocabulary small: ten kinds,
   ten field lists, whatever template it picks. */
function fieldsFor(kind, extra) {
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

    case "title":
      return ["title", "subtitle", "date"];
    case "section":
      return ["section_title", "section_note"];
    case "bullets": {
      const n = Math.min(3, extra || 3);
      return ["heading", ...Array.from({ length: n }, (_, i) => `b${i + 1}`)];
    }
    case "twoCol":
      return ["heading", "left_head", "left_body", "right_head", "right_body"];
    case "stats":
      return ["heading", "s1_label", "s1_value", "s2_label", "s2_value", "s3_label", "s3_value"];
    case "compare":
      return ["heading", "left_head", "left_body", "right_head", "right_body"];
    case "timeline":
      return ["heading", "t1", "t1_detail", "t2", "t2_detail", "t3", "t3_detail", "t4", "t4_detail"];
    case "table": {
      const rows = extra || 4;
      const names = ["heading", "col1", "col2", "col3"];
      for (let r = 1; r <= rows; r += 1) {
        for (let c = 1; c <= 3; c += 1) names.push(`r${r}c${c}`);
      }
      return names;
    }
    case "quote":
      return ["quote", "author"];
    case "closing":
      return ["title", "subtitle", "contact"];
    default:
      throw new Error("unknown slide kind: " + kind);
  }
}

/* --------------------------------------------------------------- archetypes */
/* A deck's slide order. [kind, prefix, extra] — prefix names the fields. */
const ARCHETYPES = {
  pitch: [
    ["title", "cover"],
    ["statement", "problem"],
    ["statement", "solution"],
    ["stats", "market"],
    ["twoCol", "product"],
    ["stats", "traction"],
    ["twoCol", "model"],
    ["compare", "competition"],
    ["timeline", "roadmap"],
    ["closing", "close"],
  ],
  strategy: [
    ["title", "cover"],
    ["section", "context"],
    ["statement", "situation"],
    ["twoCol", "options"],
    ["compare", "choice"],
    ["stats", "targets"],
    ["timeline", "plan"],
    ["bullets", "risks", 3],
    ["closing", "close"],
  ],
  report: [
    ["title", "cover"],
    ["agenda", "summary", 4],
    ["stats", "metrics"],
    ["table", "data", 4],
    ["twoCol", "analysis"],
    ["bullets", "findings", 3],
    ["compare", "options"],
    ["timeline", "next"],
    ["closing", "close"],
  ],
  marketing: [
    ["title", "cover"],
    ["agenda", "audience", 4],
    ["twoCol", "positioning"],
    ["stats", "goals"],
    ["timeline", "campaign"],
    ["table", "budget", 4],
    ["bullets", "channels", 3],
    ["quote", "insight"],
    ["closing", "close"],
  ],
  launch: [
    ["title", "cover"],
    ["statement", "product"],
    ["stats", "market"],
    ["twoCol", "audience"],
    ["timeline", "launch"],
    ["table", "plan", 4],
    ["bullets", "messages", 3],
    ["closing", "close"],
  ],
  sales: [
    ["title", "cover"],
    ["agenda", "needs", 4],
    ["twoCol", "offer"],
    ["stats", "value"],
    ["compare", "options"],
    ["table", "pricing", 4],
    ["quote", "proof"],
    ["timeline", "steps"],
    ["closing", "close"],
  ],
  lesson: [
    ["title", "cover"],
    ["agenda", "objectives", 4],
    ["twoCol", "materials"],
    ["timeline", "agenda"],
    ["bullets", "activities", 3],
    ["table", "schedule", 4],
    ["flow", "process"],
    ["qa", "discussion"],
    ["closing", "close"],
  ],
  training: [
    ["title", "cover"],
    ["section", "overview"],
    ["agenda", "goals", 4],
    ["twoCol", "modules"],
    ["timeline", "session"],
    ["table", "plan", 4],
    ["bullets", "practice", 3],
    ["closing", "close"],
  ],
  webinar: [
    ["title", "cover"],
    ["agenda", "agenda", 4],
    ["twoCol", "topic"],
    ["stats", "audience"],
    ["timeline", "run"],
    ["quote", "takeaway"],
    ["closing", "close"],
  ],
  research: [
    ["title", "cover"],
    ["statement", "thesis"],
    ["matrix2x2", "framework"],
    ["section", "background"],
    ["agenda", "questions", 4],
    ["twoCol", "method"],
    ["table", "results", 4],
    ["stats", "findings"],
    ["bullets", "discussion", 3],
    ["closing", "close"],
  ],
  case: [
    ["title", "cover"],
    ["statement", "context"],
    ["twoCol", "challenge"],
    ["bullets", "approach", 3],
    ["stats", "results"],
    ["quote", "voice"],
    ["timeline", "learnings"],
    ["closing", "close"],
  ],
  project: [
    ["title", "cover"],
    ["agenda", "scope", 4],
    ["timeline", "phases"],
    ["table", "deliverables", 4],
    ["twoCol", "team"],
    ["stats", "budget"],
    ["bullets", "risks", 3],
    ["barChart", "results"],
    ["flow", "workflow"],
    ["closing", "close"],
  ],
  portfolio: [
    ["title", "cover"],
    ["statement", "about"],
    ["table", "work", 4],
    ["twoCol", "skills"],
    ["stats", "impact"],
    ["quote", "voice"],
    ["closing", "close"],
  ],
  keynote: [
    ["title", "cover"],
    ["section", "opening"],
    ["agenda", "ideas", 4],
    ["stats", "evidence"],
    ["quote", "pivot"],
    ["twoCol", "shift"],
    ["timeline", "action"],
    ["bullets", "invitation", 3],
    ["closing", "close"],
  ],
  thesis: [
    ["title", "thesis_1"],
    ["agenda", "thesis_2", 4],
    ["statement", "thesis_3"],
    ["matrix2x2", "thesis_4"],
    ["statement", "thesis_5"],
    ["flow", "thesis_6"],
    ["pyramid", "thesis_7"],
    ["heroNumber", "thesis_8"],
    ["barChart", "thesis_9"],
    ["agenda", "thesis_10", 4],
    ["closing", "thesis_11"],
  ],
  researchProject: [
    ["title", "researchproject_1"],
    ["agenda", "researchproject_2", 4],
    ["statement", "researchproject_3"],
    ["statement", "researchproject_4"],
    ["flow", "researchproject_5"],
    ["flow", "researchproject_6"],
    ["barChart", "researchproject_7"],
    ["statement", "researchproject_8"],
    ["closing", "researchproject_9"],
  ],
  minimal: [
    ["title", "minimal_1"],
    ["agenda", "minimal_2", 4],
    ["section", "minimal_3"],
    ["heroNumber", "minimal_4"],
    ["splitCallout", "minimal_5"],
    ["timeline", "minimal_6"],
    ["closing", "minimal_7"],
  ],

};

/* ---------------------------------------------------------------- templates */
/* id, name, category, style, useFor, archetype, palette, font set */
const TEMPLATES = [
  ["pitch-deck", "Pitch Deck", "Pitch", "midnight navy", "investor and stakeholder pitches", "pitch", "midnight", "modern"],
  ["investor-deck", "Investor Deck", "Pitch", "indigo, confident", "funding conversations with investors", "pitch", "indigo", "modern"],
  ["startup-pitch", "Startup Pitch", "Pitch", "sunset, energetic", "early-stage startup storytelling", "pitch", "sunset", "technical"],
  ["fundraising-deck", "Fundraising Deck", "Pitch", "plum, bold", "raise rounds and capital plans", "pitch", "plum", "modern"],
  ["seed-round", "Seed Round Deck", "Pitch", "ruby, urgent", "pre-seed and seed fundraising", "pitch", "ruby", "technical"],
  ["series-a", "Series A Deck", "Pitch", "ocean, established", "growth-stage funding rounds", "pitch", "ocean", "classic"],

  ["business-proposal", "Business Proposal", "Business", "corporate navy", "formal proposals to clients", "sales", "midnight", "classic"],
  ["strategy-deck", "Strategy Deck", "Strategy", "indigo, analytical", "corporate and product strategy", "strategy", "indigo", "classic"],
  ["board-update", "Board Update", "Business", "graphite, restrained", "board and leadership updates", "report", "graphite", "classic"],
  ["quarterly-review", "Quarterly Review", "Business", "midnight, precise", "quarterly business results", "report", "midnight", "modern"],
  ["annual-report-deck", "Annual Report Deck", "Report", "forest, established", "yearly results and highlights", "report", "forest", "classic"],
  ["executive-summary", "Executive Summary", "Report", "slate, concise", "one-glance leadership summaries", "report", "slate", "modern"],
  ["company-overview", "Company Overview", "Business", "ocean, open", "introducing the company", "pitch", "ocean", "modern"],
  ["business-plan", "Business Plan", "Business", "copper, grounded", "full business plans", "strategy", "copper", "classic"],
  ["growth-plan", "Growth Plan Deck", "Strategy", "emerald, upward", "growth and scaling plans", "strategy", "emerald", "modern"],
  ["market-entry", "Market Entry Plan", "Strategy", "teal, exploratory", "entering a new market", "strategy", "teal", "modern"],
  ["kpi-review", "KPI Review", "Report", "midnight, measured", "performance against targets", "report", "midnight", "technical"],
  ["financial-review", "Financial Review", "Report", "copper, monetary", "financial results and budgets", "report", "copper", "classic"],
  ["performance-review", "Performance Review", "Business", "slate, neutral", "team and individual reviews", "report", "slate", "classic"],
  ["audit-findings", "Audit Findings", "Report", "graphite, formal", "audit results and remediation", "report", "graphite", "classic"],

  ["marketing-plan", "Marketing Plan", "Marketing", "sunset, vibrant", "campaign and channel planning", "marketing", "sunset", "modern"],
  ["campaign-brief", "Campaign Brief", "Marketing", "ruby, direct", "briefing a campaign", "marketing", "ruby", "modern"],
  ["go-to-market", "Go-To-Market Plan", "Marketing", "emerald, practical", "launching into a market", "marketing", "emerald", "modern"],
  ["social-strategy", "Social Media Strategy", "Marketing", "plum, social", "organic and paid social plans", "marketing", "plum", "technical"],
  ["content-plan-deck", "Content Plan Deck", "Marketing", "amber, editorial", "editorial calendars and content", "marketing", "amber", "editorial"],
  ["brand-story", "Brand Story Deck", "Marketing", "blush, warm", "brand narrative and positioning", "portfolio", "blush", "editorial"],
  ["product-launch", "Product Launch", "Product", "teal, forward", "launching a new product", "launch", "teal", "modern"],
  ["launch-announcement", "Launch Announcement", "Product", "indigo, announcement", "public launch messaging", "launch", "indigo", "modern"],
  ["feature-release", "Feature Release Deck", "Product", "ocean, iterative", "release notes as slides", "launch", "ocean", "technical"],
  ["product-roadmap", "Product Roadmap", "Product", "slate, structured", "roadmap reviews with stakeholders", "project", "slate", "technical"],

  ["sales-deck", "Sales Deck", "Sales", "midnight, trusted", "outbound and inbound sales", "sales", "midnight", "modern"],
  ["sales-pitch", "Sales Pitch", "Sales", "ocean, persuasive", "short persuasive sales pitches", "sales", "ocean", "modern"],
  ["client-proposal", "Client Proposal", "Sales", "graphite, professional", "proposals to named clients", "sales", "graphite", "classic"],
  ["partnership-deck", "Partnership Deck", "Sales", "copper, warm", "partner and reseller pitches", "sales", "copper", "classic"],
  ["pricing-deck", "Pricing Proposal", "Sales", "forest, clear", "pricing and packaging talks", "sales", "forest", "modern"],
  ["account-review", "Account Review", "Sales", "slate, balanced", "quarterly account reviews", "sales", "slate", "classic"],

  ["lesson-plan", "Lesson Plan", "Education", "emerald, classroom", "classroom lessons and units", "lesson", "emerald", "classic"],
  ["lecture-deck", "Lecture Deck", "Education", "indigo, academic", "university lectures", "lesson", "indigo", "editorial"],
  ["course-outline", "Course Outline", "Education", "teal, structured", "course and syllabus walkthroughs", "lesson", "teal", "classic"],
  ["seminar-slides", "Seminar Slides", "Education", "graphite, formal", "seminars and study groups", "lesson", "graphite", "editorial"],
  ["workshop-deck", "Workshop Deck", "Education", "amber, hands-on", "interactive workshops", "training", "amber", "modern"],
  ["training-guide", "Training Guide", "Training", "ocean, instructional", "employee and skills training", "training", "ocean", "modern"],
  ["onboarding-deck", "Onboarding Deck", "Training", "forest, welcoming", "new joiner onboarding", "training", "forest", "modern"],
  ["coaching-deck", "Coaching Deck", "Training", "blush, supportive", "coaching and mentoring sessions", "training", "blush", "classic"],

  ["research-presentation", "Research Presentation", "Research", "slate, rigorous", "conference research talks", "research", "slate", "editorial"],
  ["thesis-defense", "Thesis Defense", "Research", "graphite, formal", "thesis and dissertation defence", "research", "graphite", "editorial"],
  ["literature-review", "Literature Review Deck", "Research", "plum, scholarly", "surveying published work", "research", "plum", "editorial"],
  ["white-paper-deck", "White Paper Deck", "Research", "midnight, authoritative", "long-form findings as slides", "research", "midnight", "classic"],
  ["survey-results", "Survey Results", "Research", "teal, data-led", "survey and poll findings", "research", "teal", "technical"],
  ["case-study-deck", "Case Study Deck", "Research", "copper, narrative", "customer and field case studies", "case", "copper", "classic"],

  ["project-proposal", "Project Proposal", "Project", "ocean, plan-led", "proposing a new project", "project", "ocean", "modern"],
  ["project-status", "Project Status", "Project", "slate, status", "periodic project reporting", "report", "slate", "technical"],
  ["project-plan", "Project Plan", "Project", "forest, organised", "project scope and sequencing", "project", "forest", "modern"],
  ["sprint-review", "Sprint Review", "Project", "amber, iterative", "agile sprint reviews", "project", "amber", "technical"],
  ["postmortem", "Incident Postmortem", "Project", "ruby, candid", "incident reviews and learnings", "project", "ruby", "technical"],
  ["roadmap-deck", "Roadmap Deck", "Project", "indigo, sequenced", "multi-quarter roadmaps", "strategy", "indigo", "technical"],

  ["portfolio-deck", "Portfolio Deck", "Creative", "blush, expressive", "creative and design portfolios", "portfolio", "blush", "editorial"],
  ["design-review", "Design Review", "Creative", "plum, critical", "design critiques and reviews", "portfolio", "plum", "modern"],
  ["creative-brief", "Creative Brief", "Creative", "sunset, brief", "briefing creative work", "portfolio", "sunset", "modern"],
  ["photography-deck", "Photography Portfolio", "Creative", "graphite, gallery", "photo and visual portfolios", "portfolio", "graphite", "editorial"],
  ["architecture-deck", "Architecture Deck", "Creative", "slate, structural", "architecture and space proposals", "portfolio", "slate", "editorial"],

  ["conference-keynote", "Conference Keynote", "Events", "indigo, stage", "keynote talks and plenaries", "keynote", "indigo", "modern"],
  ["event-recap", "Event Recap", "Events", "amber, retrospective", "post-event summaries", "case", "amber", "modern"],
  ["awards-deck", "Awards Presentation", "Events", "copper, celebratory", "award ceremonies and nominations", "portfolio", "copper", "editorial"],
  ["team-introduction", "Team Introduction", "People", "ocean, friendly", "introducing a team or department", "portfolio", "ocean", "modern"],
  ["meeting-agenda", "Meeting Agenda Deck", "Business", "slate, practical", "running structured meetings", "lesson", "slate", "modern"],
  ["town-hall", "Town Hall Deck", "Business", "midnight, all-hands", "all-hands and company updates", "keynote", "midnight", "modern"],
  ["webinar-deck", "Webinar Deck", "Events", "plum, broadcast", "webinars and online sessions", "webinar", "plum", "modern"],

  ["health-program", "Health Program Deck", "Health", "emerald, clinical", "public health programmes", "training", "emerald", "modern"],
  ["wellness-workshop", "Wellness Workshop", "Health", "teal, calm", "wellbeing sessions at work", "training", "teal", "modern"],
  ["community-outreach", "Community Outreach", "Nonprofit", "sunset, community", "outreach and awareness drives", "project", "sunset", "modern"],
  ["impact-report", "Impact Report", "Nonprofit", "forest, mission", "charity and impact reporting", "report", "forest", "classic"],
  ["volunteer-brief", "Volunteer Brief", "Nonprofit", "amber, welcoming", "briefing volunteers", "training", "amber", "classic"],
  ["nonprofit-pitch", "Nonprofit Pitch", "Nonprofit", "ruby, cause", "donor and grant pitches", "pitch", "ruby", "classic"],
  // Step 8: palette/font variants, 6 thesis + 6 researchProject + 4 minimal.
  ["thesis-midnight-editorial", "Thesis Defense — Editorial", "Research", "midnight, editorial", "thesis defenses, dissertations, and academic frameworks", "thesis", "midnight", "editorial"],
  ["thesis-midnight-modern", "Thesis Defense — Modern", "Research", "midnight, modern", "thesis defenses, dissertations, and academic frameworks", "thesis", "midnight", "modern"],
  ["thesis-ocean-editorial", "Dissertation Review — Editorial", "Research", "ocean, editorial", "thesis defenses, dissertations, and academic frameworks", "thesis", "ocean", "editorial"],
  ["thesis-ocean-modern", "Dissertation Review — Modern", "Research", "ocean, modern", "thesis defenses, dissertations, and academic frameworks", "thesis", "ocean", "modern"],
  ["thesis-plum-editorial", "Academic Framework — Editorial", "Research", "plum, editorial", "thesis defenses, dissertations, and academic frameworks", "thesis", "plum", "editorial"],
  ["thesis-plum-modern", "Academic Framework — Modern", "Research", "plum, modern", "thesis defenses, dissertations, and academic frameworks", "thesis", "plum", "modern"],
  ["research-project-forest-classic", "Research Project — Classic", "Research", "forest, classic", "research projects, study proposals, methods and findings", "researchProject", "forest", "classic"],
  ["research-project-forest-refined", "Research Project — Refined", "Research", "forest, refined", "research projects, study proposals, methods and findings", "researchProject", "forest", "refined"],
  ["research-project-emerald-classic", "Study Proposal — Classic", "Research", "emerald, classic", "research projects, study proposals, methods and findings", "researchProject", "emerald", "classic"],
  ["research-project-emerald-refined", "Study Proposal — Refined", "Research", "emerald, refined", "research projects, study proposals, methods and findings", "researchProject", "emerald", "refined"],
  ["research-project-teal-classic", "Research Findings — Classic", "Research", "teal, classic", "research projects, study proposals, methods and findings", "researchProject", "teal", "classic"],
  ["research-project-teal-refined", "Research Findings — Refined", "Research", "teal, refined", "research projects, study proposals, methods and findings", "researchProject", "teal", "refined"],
  ["minimal-slate-modern", "Minimal Brief — Modern", "Business", "slate, modern", "concise introductions and minimal executive briefs", "minimal", "slate", "modern"],
  ["minimal-slate-technical", "Minimal Brief — Technical", "Business", "slate, technical", "concise introductions and minimal executive briefs", "minimal", "slate", "technical"],
  ["minimal-blush-modern", "Minimal Introduction — Modern", "Business", "blush, modern", "concise introductions and minimal executive briefs", "minimal", "blush", "modern"],
  ["minimal-blush-technical", "Minimal Introduction — Technical", "Business", "blush, technical", "concise introductions and minimal executive briefs", "minimal", "blush", "technical"],

];

/* -------------------------------------------------------------------- build */
function buildDeck(archetypeName, paletteName, fontName) {
  const archetype = ARCHETYPES[archetypeName];
  if (!archetype) throw new Error("unknown archetype: " + archetypeName);
  const palette = PALETTES[paletteName];
  if (!palette) throw new Error("unknown palette: " + paletteName);
  const fonts = FONTS[fontName];
  if (!fonts) throw new Error("unknown font set: " + fontName);

  const slides = [];
  const index = [];
  archetype.forEach(([kind, prefix, extra], i) => {
    const vocabulary = fieldsFor(kind, extra);
    // Agenda's v1 builder renders titles only; keep reserved detail fields
    // out of the generated catalog. Pass paired names to preserve its ABI.
    const names = kind === "agenda" ? vocabulary.slice(0, 1 + (extra || 6) * 2) : vocabulary;
    const slide = KINDS[kind](names, palette, fonts);
    slides.push(slide);
    const used = new Set();
    for (const child of slide.children) for (const paragraph of child.shape?.textBody?.paragraphs || []) {
      for (const run of paragraph.children) for (const match of run.text.matchAll(/\{\{([^{}]+)\}\}/g)) used.add(match[1]);
    }
    index.push({ index: i, kind, fields: names.filter((name) => used.has(name)) });
  });
  return { slides, index };
}

async function main() {
  mkdirSync(TEMPLATE_DIR, { recursive: true });
  const catalog = [];

  for (const [id, name, category, style, useFor, archetype, paletteName, fontName] of TEMPLATES) {
    const { slides, index } = buildDeck(archetype, paletteName, fontName);
    let bytes;
    try {
      bytes = await generatePresentation({ slides }, { outputType: "uint8array" });
    } catch (error) {
      throw new Error(`template ${id} could not be built: ${error && error.message ? error.message : String(error)}`);
    }
    if (!(bytes instanceof Uint8Array)) {
      throw new Error(`template ${id}: generatePresentation returned ${Object.prototype.toString.call(bytes)}`);
    }
    const file = `${id}.pptx`;
    writeFileSync(join(TEMPLATE_DIR, file), bytes);
    catalog.push({
      id,
      name,
      file,
      type: "pptx",
      category,
      style,
      useFor: useFor + (index.some((slide) => slide.kind === "barChart")
        ? " HONEST LIMIT: barChart is a designed mockup, not a live chart. Bar heights and ticks are static placeholder geometry; filled values do not rescale bars. Pair with a table or a factual results slide when numeric accuracy matters; users must edit the PPTX for real data-scaled bars."
        : "") + (index.some((slide) => ["splitCallout", "gallery"].includes(slide.kind))
        ? " The filler replaces text only. These two kinds use colored placeholder blocks where a real image would go in a premium deck. A user who wants real photos must edit the downloaded .pptx in PowerPoint/Keynote/Google Slides."
        : "") + (index.some((slide) => slide.kind === "gallery")
        ? " (visual placeholder — user edits pptx to add photos)" : ""),
      palette: paletteName,
      /* the app renders its card preview from these, so the on-screen card
         matches the deck the user downloads */
      colors: PALETTES[paletteName],
      fonts: FONTS[fontName],
      archetype,
      slideCount: slides.length,
      kinds: index.map((entry) => entry.kind),
      slides: index,
    });
  }

  writeFileSync(CATALOG_PATH, JSON.stringify({ version: 1, type: "pptx", count: catalog.length, templates: catalog }, null, 2) + "\n");
  console.log(`wrote ${catalog.length} templates and ${CATALOG_PATH}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
