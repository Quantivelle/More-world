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
function box({ x, y, w, h, fill, geometry = "rect" }) {
  return {
    shape: {
      properties: { geometry, ...(fill ? { fill } : {}) },
      x: cm(x),
      y: cm(y),
      width: cm(w),
      height: cm(h),
    },
  };
}

/** One text box: one paragraph, one run, no fill. */
function text({ x, y, w, h, value, size = 14, font, color, bold = false, italic = false, align = "left" }) {
  return {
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
}

/** Bottom accent rule every content slide carries. */
const footer = (p) => box({ x: 0, y: H - 0.75, w: W, h: 0.75, fill: p.accent });

/* --------------------------------------------------------------- slide kinds */
/* Each builder receives the placeholder names in order and returns a slide. */

function titleSlide([title, subtitle, date], p, f) {
  return {
    background: { fill: p.accent },
    children: [
      box({ x: M, y: 5.9, w: 0.32, h: 5.6, fill: p.accent2 }),
      text({ x: M + 1.1, y: 5.7, w: CW - 1.1, h: 4.6, value: token(title), size: 40, font: f.heading, color: p.bg, bold: true }),
      text({ x: M + 1.1, y: 10.6, w: CW - 1.1, h: 1.8, value: token(subtitle), size: 18, font: f.body, color: p.bg }),
      text({ x: M + 1.1, y: 12.9, w: CW - 1.1, h: 1.2, value: token(date), size: 12, font: f.body, color: p.bg }),
      box({ x: 0, y: H - 0.75, w: W, h: 0.75, fill: p.accent2 }),
    ],
  };
}

function sectionSlide([title, subtitle], p, f) {
  return {
    background: { fill: p.ink },
    children: [
      box({ x: M, y: 8.4, w: 3.2, h: 0.22, fill: p.accent2 }),
      text({ x: M, y: 9.0, w: CW, h: 3.4, value: token(title), size: 34, font: f.heading, color: p.bg, bold: true }),
      text({ x: M, y: 12.4, w: CW, h: 1.6, value: token(subtitle), size: 15, font: f.body, color: p.bg }),
      box({ x: 0, y: H - 0.75, w: W, h: 0.75, fill: p.accent2 }),
    ],
  };
}

function bulletsSlide([heading, ...bullets], p, f) {
  const children = [
    box({ x: M, y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
    text({ x: M, y: 2.7, w: CW, h: 2.1, value: token(heading), size: 26, font: f.heading, color: p.ink, bold: true }),
  ];
  const per = Math.min(1.95, (H - 6.6) / Math.max(bullets.length, 1));
  bullets.forEach((name, i) => {
    children.push(
      text({
        x: M + 0.35,
        y: 5.5 + i * per,
        w: CW - 0.35,
        h: per,
        value: "• " + token(name),
        size: 15,
        font: f.body,
        color: p.ink,
      })
    );
  });
  children.push(footer(p));
  return { background: { fill: p.bg }, children };
}

function twoColSlide([heading, lh, lb, rh, rb], p, f) {
  const cardW = (CW - 1.2) / 2;
  return {
    background: { fill: p.bg },
    children: [
      box({ x: M, y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
      text({ x: M, y: 2.7, w: CW, h: 2.1, value: token(heading), size: 26, font: f.heading, color: p.ink, bold: true }),
      box({ x: M, y: 5.6, w: cardW, h: 9.6, fill: p.surface }),
      box({ x: M + cardW + 1.2, y: 5.6, w: cardW, h: 9.6, fill: p.surface }),
      text({ x: M + 0.7, y: 6.2, w: cardW - 1.4, h: 1.6, value: token(lh), size: 17, font: f.heading, color: p.accent, bold: true }),
      text({ x: M + 0.7, y: 8.0, w: cardW - 1.4, h: 6.4, value: token(lb), size: 13, font: f.body, color: p.ink }),
      text({ x: M + cardW + 1.9, y: 6.2, w: cardW - 1.4, h: 1.6, value: token(rh), size: 17, font: f.heading, color: p.accent, bold: true }),
      text({ x: M + cardW + 1.9, y: 8.0, w: cardW - 1.4, h: 6.4, value: token(rb), size: 13, font: f.body, color: p.ink }),
      footer(p),
    ],
  };
}

function statsSlide([heading, l1, v1, l2, v2, l3, v3], p, f) {
  const cardW = (CW - 2.4) / 3;
  const rows = [
    [l1, v1],
    [l2, v2],
    [l3, v3],
  ];
  const children = [
    box({ x: M, y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
    text({ x: M, y: 2.7, w: CW, h: 2.1, value: token(heading), size: 26, font: f.heading, color: p.ink, bold: true }),
  ];
  rows.forEach(([label, value], i) => {
    const x = M + i * (cardW + 1.2);
    children.push(
      box({ x, y: 6.0, w: cardW, h: 7.4, fill: p.surface }),
      box({ x, y: 6.0, w: cardW, h: 0.22, fill: p.accent }),
      text({ x: x + 0.8, y: 7.2, w: cardW - 1.6, h: 3.2, value: token(value), size: 34, font: f.heading, color: p.accent, bold: true }),
      text({ x: x + 0.8, y: 10.6, w: cardW - 1.6, h: 2.2, value: token(label), size: 13, font: f.body, color: p.muted })
    );
  });
  children.push(footer(p));
  return { background: { fill: p.bg }, children };
}

function compareSlide([heading, lh, lb, rh, rb], p, f) {
  const cardW = (CW - 1.2) / 2;
  return {
    background: { fill: p.bg },
    children: [
      box({ x: M, y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
      text({ x: M, y: 2.7, w: CW, h: 2.1, value: token(heading), size: 26, font: f.heading, color: p.ink, bold: true }),
      box({ x: M, y: 5.6, w: cardW, h: 9.6, fill: p.accent }),
      box({ x: M + cardW + 1.2, y: 5.6, w: cardW, h: 9.6, fill: p.surface }),
      text({ x: M + 0.7, y: 6.2, w: cardW - 1.4, h: 1.8, value: token(lh), size: 18, font: f.heading, color: p.bg, bold: true }),
      text({ x: M + 0.7, y: 8.2, w: cardW - 1.4, h: 6.2, value: token(lb), size: 13, font: f.body, color: p.bg }),
      text({ x: M + cardW + 1.9, y: 6.2, w: cardW - 1.4, h: 1.8, value: token(rh), size: 18, font: f.heading, color: p.accent, bold: true }),
      text({ x: M + cardW + 1.9, y: 8.2, w: cardW - 1.4, h: 6.2, value: token(rb), size: 13, font: f.body, color: p.ink }),
      footer(p),
    ],
  };
}

function timelineSlide([heading, t1, d1, t2, d2, t3, d3, t4, d4], p, f) {
  const cardW = (CW - 3.0) / 4;
  const rows = [
    [t1, d1],
    [t2, d2],
    [t3, d3],
    [t4, d4],
  ];
  const children = [
    box({ x: M, y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
    text({ x: M, y: 2.7, w: CW, h: 2.1, value: token(heading), size: 26, font: f.heading, color: p.ink, bold: true }),
    box({ x: M, y: 7.4, w: CW, h: 0.18, fill: p.accent2 }),
  ];
  rows.forEach(([title, detail], i) => {
    const x = M + i * (cardW + 1.0);
    children.push(
      box({ x, y: 6.2, w: cardW, h: 7.2, fill: p.surface }),
      box({ x: x + 0.6, y: 6.9, w: 1.6, h: 1.6, fill: p.accent }),
      text({ x: x + 0.7, y: 8.9, w: cardW - 1.4, h: 1.6, value: token(title), size: 15, font: f.heading, color: p.accent, bold: true }),
      text({ x: x + 0.7, y: 10.6, w: cardW - 1.4, h: 2.4, value: token(detail), size: 12, font: f.body, color: p.ink })
    );
  });
  children.push(footer(p));
  return { background: { fill: p.bg }, children };
}

function tableSlide([heading, c1, c2, c3, ...cells], p, f) {
  const rows = Math.max(1, Math.floor(cells.length / 3));
  const colX = [M, M + 9.9, M + 19.8];
  const colW = [9.4, 9.4, 8.4];
  const top = 5.6;
  const rowH = Math.min(1.9, (H - top - 1.6) / rows);
  const children = [
    box({ x: M, y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
    text({ x: M, y: 2.7, w: CW, h: 2.1, value: token(heading), size: 26, font: f.heading, color: p.ink, bold: true }),
    box({ x: M, y: top, w: CW, h: rowH, fill: p.accent }),
  ];
  [c1, c2, c3].forEach((name, i) => {
    children.push(
      text({ x: colX[i] + 0.5, y: top + 0.35, w: colW[i] - 1, h: rowH - 0.6, value: token(name), size: 13, font: f.heading, color: p.bg, bold: true })
    );
  });
  for (let r = 0; r < rows; r += 1) {
    const y = top + rowH * (r + 1);
    if (r % 2 === 0) children.push(box({ x: M, y, w: CW, h: rowH, fill: p.surface }));
    for (let c = 0; c < 3; c += 1) {
      const name = cells[r * 3 + c];
      if (!name) continue;
      children.push(
        text({ x: colX[c] + 0.5, y: y + 0.3, w: colW[c] - 1, h: rowH - 0.5, value: token(name), size: 12, font: f.body, color: p.ink })
      );
    }
  }
  children.push(footer(p));
  return { background: { fill: p.bg }, children };
}

function quoteSlide([quote, author], p, f) {
  return {
    background: { fill: p.accent },
    children: [
      box({ x: M, y: 5.4, w: 0.32, h: 8.2, fill: p.accent2 }),
      text({ x: M + 1.2, y: 5.4, w: CW - 2.4, h: 6.4, value: "“" + token(quote) + "”", size: 24, font: f.heading, color: p.bg, italic: true }),
      text({ x: M + 1.2, y: 12.2, w: CW - 2.4, h: 1.6, value: token(author), size: 14, font: f.body, color: p.bg }),
      box({ x: 0, y: H - 0.75, w: W, h: 0.75, fill: p.accent2 }),
    ],
  };
}

function closingSlide([title, subtitle, contact], p, f) {
  return {
    background: { fill: p.ink },
    children: [
      box({ x: M, y: 6.2, w: 3.2, h: 0.22, fill: p.accent2 }),
      text({ x: M, y: 6.9, w: CW, h: 3.6, value: token(title), size: 36, font: f.heading, color: p.bg, bold: true }),
      text({ x: M, y: 10.8, w: CW, h: 1.8, value: token(subtitle), size: 16, font: f.body, color: p.bg }),
      text({ x: M, y: 13.0, w: CW, h: 1.4, value: token(contact), size: 12, font: f.body, color: p.bg }),
      box({ x: 0, y: H - 0.75, w: W, h: 0.75, fill: p.accent2 }),
    ],
  };
}

const KINDS = {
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
    case "title":
      return ["title", "subtitle", "date"];
    case "section":
      return ["section_title", "section_note"];
    case "bullets": {
      const n = extra || 4;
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
    ["bullets", "problem", 4],
    ["bullets", "solution", 4],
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
    ["bullets", "situation", 4],
    ["twoCol", "options"],
    ["compare", "choice"],
    ["stats", "targets"],
    ["timeline", "plan"],
    ["bullets", "risks", 4],
    ["closing", "close"],
  ],
  report: [
    ["title", "cover"],
    ["bullets", "summary", 4],
    ["stats", "metrics"],
    ["table", "data", 4],
    ["twoCol", "analysis"],
    ["bullets", "findings", 4],
    ["compare", "options"],
    ["timeline", "next"],
    ["closing", "close"],
  ],
  marketing: [
    ["title", "cover"],
    ["bullets", "audience", 3],
    ["twoCol", "positioning"],
    ["stats", "goals"],
    ["timeline", "campaign"],
    ["table", "budget", 4],
    ["bullets", "channels", 4],
    ["quote", "insight"],
    ["closing", "close"],
  ],
  launch: [
    ["title", "cover"],
    ["bullets", "product", 4],
    ["stats", "market"],
    ["twoCol", "audience"],
    ["timeline", "launch"],
    ["table", "plan", 4],
    ["bullets", "messages", 3],
    ["closing", "close"],
  ],
  sales: [
    ["title", "cover"],
    ["bullets", "needs", 4],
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
    ["bullets", "objectives", 4],
    ["twoCol", "materials"],
    ["timeline", "agenda"],
    ["bullets", "activities", 4],
    ["table", "schedule", 4],
    ["closing", "close"],
  ],
  training: [
    ["title", "cover"],
    ["section", "overview"],
    ["bullets", "goals", 4],
    ["twoCol", "modules"],
    ["timeline", "session"],
    ["table", "plan", 4],
    ["bullets", "practice", 3],
    ["closing", "close"],
  ],
  webinar: [
    ["title", "cover"],
    ["bullets", "agenda", 4],
    ["twoCol", "topic"],
    ["stats", "audience"],
    ["timeline", "run"],
    ["quote", "takeaway"],
    ["closing", "close"],
  ],
  research: [
    ["title", "cover"],
    ["section", "background"],
    ["bullets", "questions", 3],
    ["twoCol", "method"],
    ["table", "results", 4],
    ["stats", "findings"],
    ["bullets", "discussion", 4],
    ["closing", "close"],
  ],
  case: [
    ["title", "cover"],
    ["bullets", "context", 3],
    ["twoCol", "challenge"],
    ["bullets", "approach", 4],
    ["stats", "results"],
    ["quote", "voice"],
    ["timeline", "learnings"],
    ["closing", "close"],
  ],
  project: [
    ["title", "cover"],
    ["bullets", "scope", 4],
    ["timeline", "phases"],
    ["table", "deliverables", 4],
    ["twoCol", "team"],
    ["stats", "budget"],
    ["bullets", "risks", 3],
    ["closing", "close"],
  ],
  portfolio: [
    ["title", "cover"],
    ["bullets", "about", 3],
    ["table", "work", 4],
    ["twoCol", "skills"],
    ["stats", "impact"],
    ["quote", "voice"],
    ["closing", "close"],
  ],
  keynote: [
    ["title", "cover"],
    ["section", "opening"],
    ["bullets", "ideas", 4],
    ["stats", "evidence"],
    ["quote", "pivot"],
    ["twoCol", "shift"],
    ["timeline", "action"],
    ["bullets", "invitation", 3],
    ["closing", "close"],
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
    const names = fieldsFor(kind, extra);
    slides.push(KINDS[kind](names, palette, fonts));
    index.push({ index: i, kind, fields: names });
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
      useFor,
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
