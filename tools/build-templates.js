#!/usr/bin/env node
/*
 * build-templates.js — regenerates every Word template in templates/.
 *
 *   node tools/build-templates.js
 *
 * Zero dependencies: each .docx is a small OOXML package zipped with the
 * built-in zlib (deflate + a local CRC32). Every design speaks the SAME two
 * data shapes the app already fills:
 *
 *   document shape: { title, subtitle, date, author, intro,
 *                     sections[{ heading, body }], closing }
 *   invoice  shape: { title, number, date, from, to,
 *                     items[{ description, quantity, unitPrice, amount }],
 *                     subtotal, tax?, total, payment, notes }
 *
 * The id only picks the visual design, so the model can freely choose among
 * all designs without learning new fields. Output: templates/<id>.docx,
 * two legacy aliases (document-template.docx, invoice-template.docx) and
 * templates/catalog.json — which is also the catalog the AI reads.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const OUT = path.join(__dirname, "..", "templates");

/* ------------------------------------------------------------------ *
 * palettes — premium colour combinations (16)
 * ------------------------------------------------------------------ */
const PALETTES = {
  midnight:   { ink: "1B2A41", title: "16233A", accent: "2E5EAA", dark: "1F3F73", soft: "EDF2FA", line: "C7D4E8", muted: "5C6E88" },
  onyx:       { ink: "1D1D1B", title: "111110", accent: "B08D3F", dark: "16160F", soft: "F7F3E9", line: "DCD1B8", muted: "7C7057" },
  forest:     { ink: "1C2E24", title: "152419", accent: "2F7A55", dark: "1E4D38", soft: "ECF5EF", line: "C3DDD0", muted: "5B7A6A" },
  claret:     { ink: "2E1A1F", title: "231216", accent: "8E2F45", dark: "5E1F30", soft: "F8EEF0", line: "E3C9CF", muted: "86606A" },
  ocean:      { ink: "10313A", title: "0B242C", accent: "0E7C86", dark: "0A5560", soft: "E9F5F6", line: "BFDCDF", muted: "55777C" },
  slate:      { ink: "23272E", title: "1A1D22", accent: "46617F", dark: "2E4157", soft: "EEF1F5", line: "C9D2DD", muted: "626E7E" },
  amber:      { ink: "2B2115", title: "20180F", accent: "C07316", dark: "8A4F0C", soft: "FBF3E6", line: "E8D6BC", muted: "8A7355" },
  plum:       { ink: "2A1D33", title: "21162A", accent: "7A4A9E", dark: "553172", soft: "F3EEF8", line: "D9CCE7", muted: "7A6B8A" },
  mint:       { ink: "1D2E25", title: "15241C", accent: "4C9B77", dark: "357257", soft: "EDF7F1", line: "C6E0D2", muted: "5F7F6F" },
  sapphire:   { ink: "0F1E3D", title: "0A1730", accent: "1E56C8", dark: "143C90", soft: "ECF0FC", line: "C4CFF0", muted: "56658C" },
  terracotta: { ink: "33201A", title: "271812", accent: "B4552D", dark: "7C3A1E", soft: "F9EFE9", line: "E7D0C4", muted: "8A6E60" },
  graphite:   { ink: "242424", title: "161616", accent: "5A5A5A", dark: "333333", soft: "F1F1F1", line: "D4D4D4", muted: "767676" },
  indigo:     { ink: "221E3E", title: "1A1733", accent: "4B48C0", dark: "34328A", soft: "EFEEFB", line: "CFCEF0", muted: "6B69A0" },
  copper:     { ink: "2A211B", title: "1F1813", accent: "9A5B33", dark: "6E3E20", soft: "F7F0EA", line: "E3D2C3", muted: "8A7566" },
  teal:       { ink: "12302E", title: "0C2422", accent: "0F766E", dark: "0A544E", soft: "E9F5F3", line: "BFDCD8", muted: "567876" },
  royal:      { ink: "141B4D", title: "0E1440", accent: "3D4FD6", dark: "2A38A0", soft: "EEF0FC", line: "C8CEF2", muted: "5F6794" },
};

/* ------------------------------------------------------------------ *
 * typography (12 families, all Windows/Office safe)
 * ------------------------------------------------------------------ */
const FONTS = {
  humanist:   { body: "Calibri", title: "Calibri Light", head: "Calibri Light" },
  classic:    { body: "Georgia", title: "Georgia", head: "Georgia" },
  book:       { body: "Cambria", title: "Cambria", head: "Cambria" },
  garamond:   { body: "Garamond", title: "Garamond", head: "Garamond" },
  modern:     { body: "Trebuchet MS", title: "Century Gothic", head: "Century Gothic" },
  grotesque:  { body: "Verdana", title: "Century Gothic", head: "Century Gothic" },
  palatino:   { body: "Palatino Linotype", title: "Book Antiqua", head: "Book Antiqua" },
  constantia: { body: "Constantia", title: "Constantia", head: "Constantia" },
  timesx:     { body: "Times New Roman", title: "Times New Roman", head: "Times New Roman" },
  corbel:     { body: "Corbel", title: "Corbel", head: "Corbel" },
  franklin:   { body: "Franklin Gothic Book", title: "Century Gothic", head: "Century Gothic" },
  tahoma:     { body: "Tahoma", title: "Tahoma", head: "Tahoma" },
};

/* ------------------------------------------------------------------ *
 * the 56 designs
 *  - document shape: layout = title-block style, h2 = heading style
 *  - invoice shape:  layout = title-block style, table = table style
 * ------------------------------------------------------------------ */
const DESIGNS = [
  /* ---------- document shape: reports, proposals, plans (14) ---------- */
  { id: "document", name: "Classic Report", shape: "document", category: "Report", style: "classic, quiet grey", useFor: "school and formal reports", pal: "graphite", font: "book", layout: "rule", h2: "plain" },
  { id: "report", name: "Modern Report", shape: "document", category: "Report", style: "modern navy, dark banner", useFor: "corporate and project reports", pal: "midnight", font: "humanist", layout: "banner", h2: "rule" },
  { id: "executive-summary", name: "Executive Summary", shape: "document", category: "Report", style: "concise corporate", useFor: "one-page leadership summaries", pal: "midnight", font: "constantia", layout: "split", h2: "caps" },
  { id: "research-report", name: "Research Report", shape: "document", category: "Report", style: "scholarly plum", useFor: "studies and research findings", pal: "plum", font: "constantia", layout: "boxed", h2: "rule" },
  { id: "financial-report", name: "Financial Report", shape: "document", category: "Report", style: "grounded copper", useFor: "quarterly and annual numbers", pal: "copper", font: "book", layout: "split", h2: "plain" },
  { id: "annual-review", name: "Annual Review", shape: "document", category: "Report", style: "regal, celebratory", useFor: "year-in-review documents", pal: "royal", font: "constantia", layout: "band", h2: "rule" },
  { id: "work-report", name: "Work Status Report", shape: "document", category: "Report", style: "utilitarian, crisp", useFor: "weekly status updates", pal: "graphite", font: "grotesque", layout: "minimal", h2: "plain" },
  { id: "white-paper", name: "White Paper", shape: "document", category: "Report", style: "authoritative slate", useFor: "thought-leadership papers", pal: "slate", font: "book", layout: "rule", h2: "caps" },
  { id: "case-study", name: "Case Study", shape: "document", category: "Report", style: "cool analytical", useFor: "customer and product cases", pal: "ocean", font: "classic", layout: "boxed", h2: "rule" },
  { id: "business-proposal", name: "Business Proposal", shape: "document", category: "Proposal", style: "confident forest", useFor: "client proposals", pal: "forest", font: "corbel", layout: "heroblock", h2: "plain" },
  { id: "project-proposal", name: "Project Proposal", shape: "document", category: "Proposal", style: "warm, persuasive serif", useFor: "internal project pitches", pal: "amber", font: "garamond", layout: "italic", h2: "plain" },
  { id: "sales-proposal", name: "Sales Proposal", shape: "document", category: "Proposal", style: "sharp sapphire", useFor: "deals and vendor pitches", pal: "sapphire", font: "modern", layout: "band", h2: "caps" },
  { id: "business-plan", name: "Business Plan", shape: "document", category: "Plan", style: "investor navy", useFor: "startups and funding rounds", pal: "sapphire", font: "humanist", layout: "banner", h2: "rule" },
  { id: "project-plan", name: "Project Plan", shape: "document", category: "Plan", style: "clear, structured slate", useFor: "schedules and workplans", pal: "slate", font: "humanist", layout: "bar", h2: "rule" },
  { id: "marketing-plan", name: "Marketing Plan", shape: "document", category: "Plan", style: "energetic claret", useFor: "campaigns and go-to-market", pal: "claret", font: "franklin", layout: "band", h2: "caps" },
  { id: "strategy-brief", name: "Strategy Brief", shape: "document", category: "Brief", style: "minimal executive", useFor: "decision-ready briefs", pal: "onyx", font: "palatino", layout: "minimal", h2: "caps" },
  { id: "project-brief", name: "Project Brief", shape: "document", category: "Brief", style: "practical amber", useFor: "kickoffs and scope notes", pal: "amber", font: "humanist", layout: "bar", h2: "rule" },
  { id: "creative-brief", name: "Creative Brief", shape: "document", category: "Brief", style: "bold noir & gold", useFor: "agencies and design teams", pal: "onyx", font: "franklin", layout: "heroblock", h2: "caps" },
  { id: "event-brief", name: "Event Brief", shape: "document", category: "Brief", style: "lively terracotta", useFor: "events and production teams", pal: "terracotta", font: "tahoma", layout: "band", h2: "plain" },
  { id: "meeting-agenda", name: "Meeting Agenda", shape: "document", category: "Agenda", style: "focused ocean blue", useFor: "meeting agendas", pal: "ocean", font: "humanist", layout: "rule", h2: "plain" },
  { id: "meeting-minutes", name: "Meeting Minutes", shape: "document", category: "Minutes", style: "tidy practical teal", useFor: "minutes and action records", pal: "teal", font: "tahoma", layout: "bar", h2: "plain" },
  { id: "internal-memo", name: "Internal Memo", shape: "document", category: "Memo", style: "direct, no-nonsense", useFor: "internal memos", pal: "graphite", font: "grotesque", layout: "minimal", h2: "bar" },
  { id: "policy-memo", name: "Policy Memo", shape: "document", category: "Memo", style: "institutional navy", useFor: "policy and compliance notes", pal: "midnight", font: "franklin", layout: "bar", h2: "rule" },
  { id: "project-memo", name: "Project Memo", shape: "document", category: "Memo", style: "practical slate", useFor: "project updates", pal: "slate", font: "tahoma", layout: "rule", h2: "plain" },
  { id: "cover-letter", name: "Cover Letter", shape: "document", category: "Letter", style: "elegant serif", useFor: "job applications", pal: "midnight", font: "classic", layout: "minimal", h2: "plain" },
  { id: "formal-letter", name: "Formal Letter", shape: "document", category: "Letter", style: "traditional times", useFor: "official correspondence", pal: "graphite", font: "timesx", layout: "rule", h2: "plain" },
  { id: "business-letter", name: "Business Letter", shape: "document", category: "Letter", style: "dependable slate", useFor: "client and partner letters", pal: "slate", font: "book", layout: "bar", h2: "plain" },
  { id: "client-letter", name: "Client Letter", shape: "document", category: "Letter", style: "friendly professional", useFor: "customer communication", pal: "ocean", font: "humanist", layout: "rule", h2: "plain" },
  { id: "personal-statement", name: "Personal Statement", shape: "document", category: "Letter", style: "refined italic plum", useFor: "applications and statements", pal: "plum", font: "garamond", layout: "italic", h2: "plain" },
  { id: "recommendation-letter", name: "Recommendation Letter", shape: "document", category: "Letter", style: "warm classic green", useFor: "references and endorsements", pal: "forest", font: "constantia", layout: "minimal", h2: "plain" },
  { id: "cv-resume", name: "CV / Resume", shape: "document", category: "Resume", style: "clean onyx & gold", useFor: "curricula vitae", pal: "onyx", font: "corbel", layout: "band", h2: "caps" },
  { id: "academic-cv", name: "Academic CV", shape: "document", category: "Resume", style: "scholarly midnight", useFor: "academia and research roles", pal: "midnight", font: "timesx", layout: "rule", h2: "caps" },
  { id: "modern-resume", name: "Modern Resume", shape: "document", category: "Resume", style: "fresh airy teal", useFor: "modern resumes", pal: "teal", font: "modern", layout: "banner", h2: "plain" },
  { id: "executive-resume", name: "Executive Resume", shape: "document", category: "Resume", style: "senior, elegant", useFor: "leadership resumes", pal: "claret", font: "palatino", layout: "minimal", h2: "plain" },
  { id: "company-profile", name: "Company Profile", shape: "document", category: "Profile", style: "premium midnight", useFor: "about-us and company decks", pal: "midnight", font: "constantia", layout: "banner", h2: "rule" },
  { id: "press-release", name: "Press Release", shape: "document", category: "Notice", style: "newswire classic", useFor: "announcements to media", pal: "graphite", font: "timesx", layout: "centered", h2: "plain" },
  { id: "notice", name: "Official Notice", shape: "document", category: "Notice", style: "high-visibility amber", useFor: "public and office notices", pal: "amber", font: "franklin", layout: "band", h2: "caps" },
  { id: "announcement", name: "Announcement", shape: "document", category: "Notice", style: "celebratory claret", useFor: "launches and good news", pal: "claret", font: "modern", layout: "heroblock", h2: "plain" },
  { id: "certificate", name: "Certificate", shape: "document", category: "Certificate", style: "gold-embossed noir", useFor: "awards and completions", pal: "onyx", font: "palatino", layout: "centered", h2: "plain" },
  { id: "award-citation", name: "Award Citation", shape: "document", category: "Certificate", style: "formal midnight", useFor: "citations and honours", pal: "midnight", font: "garamond", layout: "centered", h2: "plain" },
  { id: "syllabus", name: "Course Syllabus", shape: "document", category: "Education", style: "structured indigo", useFor: "courses and teaching", pal: "indigo", font: "constantia", layout: "rule", h2: "caps" },
  { id: "lesson-plan", name: "Lesson Plan", shape: "document", category: "Education", style: "practical teal", useFor: "classroom planning", pal: "teal", font: "humanist", layout: "bar", h2: "plain" },
  { id: "essay", name: "Essay", shape: "document", category: "Education", style: "classic academic", useFor: "essays and papers", pal: "royal", font: "timesx", layout: "centered", h2: "plain" },
  { id: "checklist", name: "Checklist & Action Plan", shape: "document", category: "Checklist", style: "crisp mint", useFor: "tasks and action trackers", pal: "mint", font: "grotesque", layout: "minimal", h2: "bar" },

  /* ---------- invoice shape: money documents (12) ---------- */
  { id: "invoice", name: "Classic Invoice", shape: "invoice", category: "Money", style: "classic grid", useFor: "invoices and bills", pal: "graphite", font: "book", layout: "rule", table: "grid" },
  { id: "modern-invoice", name: "Modern Invoice", shape: "invoice", category: "Money", style: "sleek navy banner", useFor: "modern invoices", pal: "midnight", font: "humanist", layout: "banner", table: "sleek" },
  { id: "minimal-invoice", name: "Minimal Invoice", shape: "invoice", category: "Money", style: "whisper-quiet lines", useFor: "minimal invoices", pal: "slate", font: "grotesque", layout: "minimal", table: "hairline" },
  { id: "bold-invoice", name: "Bold Invoice", shape: "invoice", category: "Money", style: "strong claret banner", useFor: "eye-catching invoices", pal: "claret", font: "franklin", layout: "banner", table: "filled" },
  { id: "elegant-invoice", name: "Elegant Invoice", shape: "invoice", category: "Money", style: "noir & gold, framed", useFor: "premium invoices", pal: "onyx", font: "palatino", layout: "centered", table: "boxed" },
  { id: "creative-invoice", name: "Creative Invoice", shape: "invoice", category: "Money", style: "expressive plum", useFor: "studios and creatives", pal: "plum", font: "corbel", layout: "bar", table: "sleek" },
  { id: "pro-forma-invoice", name: "Pro Forma Invoice", shape: "invoice", category: "Money", style: "maritime teal", useFor: "pro-forma and deposits", pal: "ocean", font: "humanist", layout: "rule", table: "hairline" },
  { id: "consulting-invoice", name: "Consulting Invoice", shape: "invoice", category: "Money", style: "grounded forest", useFor: "consultants and contractors", pal: "forest", font: "constantia", layout: "bar", table: "grid" },
  { id: "retail-invoice", name: "Retail Invoice", shape: "invoice", category: "Money", style: "warm amber", useFor: "shops and retail", pal: "amber", font: "tahoma", layout: "minimal", table: "filled" },
  { id: "quote", name: "Quotation", shape: "invoice", category: "Money", style: "crisp royal blue", useFor: "quotes and estimates for clients", pal: "royal", font: "humanist", layout: "rule", table: "boxed" },
  { id: "estimate", name: "Estimate", shape: "invoice", category: "Money", style: "earthy copper", useFor: "job estimates", pal: "copper", font: "book", layout: "bar", table: "grid" },
  { id: "receipt", name: "Receipt", shape: "invoice", category: "Money", style: "compact mint", useFor: "proof of payment", pal: "mint", font: "grotesque", layout: "centered", table: "hairline" },
];

/* ------------------------------------------------------------------ *
 * small XML helpers — single-brace tags, exactly like the originals
 * ------------------------------------------------------------------ */
const esc = (s) =>
  String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/* one run: { t = text, b, i, color, sz (half-points), caps, font, letter } */
function run(t, o) {
  o = o || {};
  const rPr =
    (o.font ? `<w:rFonts w:ascii="${o.font}" w:hAnsi="${o.font}" w:cs="${o.font}"/>` : "") +
    (o.b ? "<w:b/>" : "") +
    (o.i ? "<w:i/>" : "") +
    (o.caps ? "<w:caps/>" : "") +
    (o.letter ? `<w:spacing w:val="${o.letter}"/>` : "") +
    (o.color ? `<w:color w:val="${o.color}"/>` : "") +
    (o.sz ? `<w:sz w:val="${o.sz}"/><w:szCs w:val="${o.sz}"/>` : "");
  return `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
}

/* one paragraph: runs first, then the paragraph properties. The second
   argument may start with a style name ("Title", "Meta<w:pBdr>…") which is
   turned into a proper <w:pStyle/> child — Word needs it first in pPr. */
function para(r, p) {
  let inner = p || "";
  const m = inner && /^([A-Za-z][A-Za-z0-9]*)([\s\S]*)$/.exec(inner);
  if (m) inner = `<w:pStyle w:val="${m[1]}"/>` + m[2];
  return `<w:p>${inner ? `<w:pPr>${inner}</w:pPr>` : ""}${r}</w:p>`;
}

const border = (side, sz, color, space) =>
  `<w:${side} w:val="single" w:sz="${sz}" w:space="${space == null ? 6 : space}" w:color="${color}"/>`;

/* ------------------------------------------------------------------ *
 * styles.xml — restyled per design (fonts, colours, heading flavour)
 * ------------------------------------------------------------------ */
function stylesXml(d) {
  const P = PALETTES[d.pal];
  const F = FONTS[d.font];
  const isInvoice = d.shape === "invoice";

  /* title block flavour per layout */
  const T = {
    banner:    { size: 46, bold: true, jc: "left" },
    heroblock: { size: 46, bold: true, jc: "left" },
    rule:      { size: 48, bold: true, jc: "left" },
    bar:       { size: 46, bold: true, jc: "left" },
    band:      { size: 44, bold: true, jc: "left" },
    centered:  { size: 52, bold: true, jc: "center" },
    boxed:     { size: 44, bold: true, jc: "left" },
    italic:    { size: 46, bold: false, jc: "left", italic: true },
    split:     { size: 48, bold: true, jc: "left" },
    minimal:   { size: 56, bold: false, jc: "left" },
  }[d.layout] || { size: 48, bold: true, jc: "left" };

  const centered = d.layout === "centered";
  const metaJc = centered ? "center" : "left";

  /* heading flavour */
  const H = {
    plain: { size: 26, color: P.accent, caps: false, letter: 0 },
    rule:  { size: 26, color: P.accent, caps: false, letter: 0, rule: true },
    caps:  { size: 23, color: P.accent, caps: true, letter: 36 },
    bar:   { size: 26, color: P.title, caps: false, letter: 0, bar: true },
  }[d.h2 || "plain"];

  const h2P =
    `<w:spacing w:before="240" w:after="80"/><w:keepNext/><w:outlineLvl w:val="1"/>` +
    (H.rule ? `<w:pBdr>${border("bottom", 8, P.accent, 4)}</w:pBdr>` : "") +
    (H.bar ? `<w:pBdr>${border("left", 24, P.accent, 8)}</w:pBdr><w:ind w:left="180"/>` : "");

  const h2R =
    `<w:rFonts w:ascii="${F.head}" w:hAnsi="${F.head}" w:cs="${F.head}"/>` +
    `<w:b/>` +
    (H.caps ? "<w:caps/>" : "") +
    (H.letter ? `<w:spacing w:val="${H.letter}"/>` : "") +
    `<w:sz w:val="${H.size}"/><w:szCs w:val="${H.size}"/><w:color w:val="${H.color}"/>`;

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W}">
  <w:docDefaults>
    <w:rPrDefault><w:rPr>
      <w:rFonts w:ascii="${F.body}" w:hAnsi="${F.body}" w:eastAsia="${F.body}" w:cs="${F.body}"/>
      <w:sz w:val="22"/><w:szCs w:val="22"/><w:color w:val="${P.ink}"/><w:lang w:val="en-US"/>
    </w:rPr></w:rPrDefault>
    <w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/><w:qFormat/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>
    <w:pPr><w:spacing w:before="0" w:after="80"/><w:outlineLvl w:val="0"/><w:jc w:val="${T.jc}"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="${F.title}" w:hAnsi="${F.title}" w:cs="${F.title}"/>${T.bold ? "<w:b/>" : ""}${T.italic ? "<w:i/>" : ""}<w:sz w:val="${T.size}"/><w:szCs w:val="${T.size}"/><w:color w:val="${P.title}"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Subtitle">
    <w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>
    <w:pPr><w:spacing w:after="40"/><w:jc w:val="${centered ? "center" : "left"}"/></w:pPr>
    <w:rPr><w:i/><w:sz w:val="26"/><w:szCs w:val="26"/><w:color w:val="${P.muted}"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Meta">
    <w:name w:val="Meta"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>
    <w:pPr><w:spacing w:after="200"/><w:jc w:val="${metaJc}"/></w:pPr>
    <w:rPr><w:sz w:val="19"/><w:szCs w:val="19"/><w:color w:val="${P.muted}"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>
    <w:pPr><w:spacing w:before="260" w:after="90"/><w:keepNext/><w:outlineLvl w:val="0"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="${F.head}" w:hAnsi="${F.head}" w:cs="${F.head}"/><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/><w:color w:val="${P.accent}"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>
    <w:pPr>${h2P}</w:pPr>
    <w:rPr>${h2R}</w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Spacer">
    <w:name w:val="Spacer"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>
    <w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr>
    <w:rPr><w:sz w:val="4"/><w:szCs w:val="4"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Right">
    <w:name w:val="Right"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>
    <w:pPr><w:spacing w:after="40"/><w:jc w:val="right"/></w:pPr>
    <w:rPr><w:sz w:val="21"/><w:szCs w:val="21"/><w:color w:val="${P.ink}"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Small">
    <w:name w:val="Small"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>
    <w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>
    <w:rPr><w:sz w:val="19"/><w:szCs w:val="19"/><w:color w:val="${P.muted}"/></w:rPr>
  </w:style>
</w:styles>`;
}

/* ------------------------------------------------------------------ *
 * footer — design name + live page numbers, so long documents read well
 * ------------------------------------------------------------------ */
function footerXml(d) {
  const P = PALETTES[d.pal];
  const f = (instr) =>
    `<w:fldSimple w:instr=" ${instr} "><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="${P.muted}"/></w:rPr><w:t>1</w:t></w:r></w:fldSimple>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="${W}">
<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="40" w:after="0"/><w:pBdr>${border("top", 4, P.line, 6)}</w:pBdr></w:pPr>` +
  `<w:r><w:rPr><w:sz w:val="16"/><w:color w:val="${P.muted}"/></w:rPr><w:t xml:space="preserve">${esc(d.name)} — page </w:t></w:r>` +
  f("PAGE") +
  `<w:r><w:rPr><w:sz w:val="16"/><w:color w:val="${P.muted}"/></w:rPr><w:t xml:space="preserve"> of </w:t></w:r>` +
  f("NUMPAGES") +
  `</w:p>
</w:ftr>`;
}

/* ------------------------------------------------------------------ *
 * document.xml — document shape (the classic five-part structure)
 * ------------------------------------------------------------------ */
function documentBody(d) {
  const P = PALETTES[d.pal];
  const band = (fill, inner) =>
    para(inner, `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/><w:spacing w:before="0" w:after="0"/><w:ind w:left="200" w:right="200"/>`);
  const white = { color: "FFFFFF", b: true };

  const out = [];

  switch (d.layout) {
    case "banner":
      out.push(band(P.dark, run("{title}", { ...white, sz: 46 })));
      out.push(band(P.accent, run("{subtitle}", { color: "FFFFFF", sz: 24 })));
      out.push(para(run("{date}{#author} · {author}{/author}"), "Meta"));
      break;
    case "heroblock":
      out.push(band(P.dark, run("{title}", { ...white, sz: 46 })));
      out.push(band(P.dark, run("{subtitle}", { color: "FFFFFF", sz: 24, i: false })));
      out.push(band(P.accent, run("{date}{#author} · {author}{/author}", { color: "FFFFFF", sz: 19 })));
      break;
    case "rule":
      out.push(para(run("{title}"), "Title"));
      out.push(para("", `<w:pBdr>${border("bottom", 24, P.accent, 6)}</w:pBdr><w:spacing w:before="0" w:after="160"/>`));
      out.push(para(run("{subtitle}"), "Subtitle"));
      out.push(para(run("{date}{#author} · {author}{/author}"), "Meta"));
      break;
    case "bar":
      out.push(para(run("{title}"), `Title<w:pBdr>${border("left", 30, P.accent, 10)}</w:pBdr><w:ind w:left="220"/>`));
      out.push(para(run("{subtitle}"), `Subtitle<w:ind w:left="220"/>`));
      out.push(para(run("{date}{#author} · {author}{/author}"), "Meta"));
      break;
    case "band":
      out.push(band(P.soft, run("{title}", { color: P.dark, b: true, sz: 44 })));
      out.push(para(run("{subtitle}"), "Subtitle"));
      out.push(para(run("{date}{#author} · {author}{/author}"), "Meta"));
      break;
    case "centered":
      out.push(para(run("{title}"), "Title"));
      out.push(para("", `<w:pBdr>${border("bottom", 6, P.accent, 8)}</w:pBdr><w:spacing w:before="0" w:after="140"/>`));
      out.push(para(run("{subtitle}"), "Subtitle"));
      out.push(para(run("{date}{#author} · {author}{/author}"), "Meta"));
      break;
    case "boxed":
      out.push(
        para(run("{title}"), `Title<w:pBdr>${border("top", 6, P.accent, 8)}${border("left", 6, P.accent, 8)}${border("bottom", 6, P.accent, 8)}${border("right", 6, P.accent, 8)}</w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="${P.soft}"/><w:ind w:left="180" w:right="180"/>`)
      );
      out.push(para(run("{subtitle}"), "Subtitle"));
      out.push(para(run("{date}{#author} · {author}{/author}"), "Meta"));
      break;
    case "italic":
      out.push(para(run("{title}", { i: true }), "Title"));
      out.push(para("", `<w:pBdr>${border("bottom", 6, P.accent, 6)}</w:pBdr><w:spacing w:before="0" w:after="140"/>`));
      out.push(para(run("{subtitle}", { i: true }), "Subtitle"));
      out.push(para(run("{date}{#author} · {author}{/author}"), "Meta"));
      break;
    case "split":
      out.push(para(run("{title}"), "Title"));
      out.push(para(run("{date}{#author} · {author}{/author}"), `Meta<w:pBdr>${border("top", 12, P.accent, 6)}</w:pBdr><w:jc w:val="right"/>`));
      out.push(para(run("{subtitle}"), "Subtitle"));
      break;
    case "minimal":
    default:
      out.push(para(run("{title}"), "Title"));
      out.push(para(run("{subtitle}"), "Subtitle"));
      out.push(para(run("{date}{#author} · {author}{/author}"), "Meta"));
      break;
  }

  /* the shared five-part body — identical tags in every design */
  out.push(para(run("{intro}")));
  out.push(para(run("{#sections}"), "Spacer"));
  out.push(para(run("{heading}"), "Heading2"));
  out.push(para(run("{body}")));
  out.push(para(run("{/sections}"), "Spacer"));
  out.push(para(run("{closing}"), "Small"));
  return out.join("\n");
}

/* ------------------------------------------------------------------ *
 * document.xml — invoice shape (same tags as the original invoice)
 * ------------------------------------------------------------------ */
function invoiceBody(d) {
  const P = PALETTES[d.pal];
  const out = [];
  const white = { color: "FFFFFF", b: true };
  const band = (fill, inner) =>
    para(inner, `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/><w:spacing w:before="0" w:after="0"/><w:ind w:left="200" w:right="200"/>`);

  switch (d.layout) {
    case "banner":
      out.push(band(P.dark, run("{title}", { ...white, sz: 44 })));
      out.push(band(P.accent, run("{number}{#date} · {date}{/date}", { color: "FFFFFF", sz: 19 })));
      break;
    case "centered":
      out.push(para(run("{title}"), "Title"));
      out.push(para("", `<w:pBdr>${border("bottom", 6, P.accent, 8)}</w:pBdr><w:spacing w:before="0" w:after="80"/>`));
      out.push(para(run("{number}{#date} · {date}{/date}"), "Meta"));
      break;
    case "bar":
      out.push(para(run("{title}"), `Title<w:pBdr>${border("left", 30, P.accent, 10)}</w:pBdr><w:ind w:left="220"/>`));
      out.push(para(run("{number}{#date} · {date}{/date}"), "Meta"));
      break;
    case "minimal":
      out.push(para(run("{title}"), "Title"));
      out.push(para(run("{number}{#date} · {date}{/date}"), "Meta"));
      break;
    case "rule":
    default:
      out.push(para(run("{title}"), "Title"));
      out.push(para("", `<w:pBdr>${border("bottom", 24, P.accent, 6)}</w:pBdr><w:spacing w:before="0" w:after="120"/>`));
      out.push(para(run("{number}{#date} · {date}{/date}"), "Meta"));
      break;
  }

  out.push(para(run("{from}", { sz: 20, color: P.muted })));
  out.push(para(run("{to}", { b: true })));
  out.push(invoiceTable(d));
  out.push(para(run("Subtotal: {subtotal}"), "Right"));
  out.push(para(run("{#tax}Tax: {tax}{/tax}"), "Right"));
  out.push(para(run("Total: {total}", { b: true, color: P.accent }), "Right"));
  out.push(para(run("{payment}"), "Small"));
  out.push(para(run("{notes}"), "Small"));
  return out.join("\n");
}

function invoiceTable(d) {
  const P = PALETTES[d.pal];
  const T = d.table;

  /* borders per flavour */
  let borders;
  if (T === "grid" || T === "boxed") {
    const c = T === "boxed" ? P.accent : P.line;
    const sz = T === "boxed" ? 8 : 4;
    borders =
      `<w:tblBorders>` +
      ["top", "left", "bottom", "right", "insideH", "insideV"]
        .map((s) => `<w:${s} w:val="single" w:sz="${sz}" w:space="0" w:color="${c}"/>`)
        .join("") +
      `</w:tblBorders>`;
  } else if (T === "filled") {
    borders =
      `<w:tblBorders>` +
      `<w:top w:val="single" w:sz="4" w:space="0" w:color="${P.line}"/>` +
      `<w:bottom w:val="single" w:sz="4" w:space="0" w:color="${P.line}"/>` +
      `<w:insideH w:val="single" w:sz="4" w:space="0" w:color="${P.line}"/>` +
      `<w:left w:val="none" w:sz="0" w:space="0" w:color="auto"/>` +
      `<w:right w:val="none" w:sz="0" w:space="0" w:color="auto"/>` +
      `<w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/>` +
      `</w:tblBorders>`;
  } else {
    /* sleek + hairline: horizontal rhythm only */
    borders =
      `<w:tblBorders>` +
      `<w:top w:val="none" w:sz="0" w:space="0" w:color="auto"/>` +
      `<w:bottom w:val="single" w:sz="${T === "hairline" ? 4 : 8}" w:space="0" w:color="${T === "hairline" ? P.line : P.accent}"/>` +
      `<w:insideH w:val="single" w:sz="4" w:space="0" w:color="${P.line}"/>` +
      `<w:left w:val="none" w:sz="0" w:space="0" w:color="auto"/>` +
      `<w:right w:val="none" w:sz="0" w:space="0" w:color="auto"/>` +
      `<w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/>` +
      `</w:tblBorders>`;
  }

  /* header cell decoration */
  let headTc;
  if (T === "filled") headTc = `<w:shd w:val="clear" w:color="auto" w:fill="${P.dark}"/>`;
  else if (T === "grid" || T === "boxed") headTc = `<w:shd w:val="clear" w:color="auto" w:fill="${T === "boxed" ? P.soft : P.accent}"/>`;
  else headTc = `<w:shd w:val="clear" w:color="auto" w:fill="${P.soft}"/>`;
  const headColor = T === "filled" || (T === "grid") ? "FFFFFF" : T === "boxed" ? P.title : P.accent;
  const headR = { b: true, color: headColor, sz: 20 };

  const head = (label, right) =>
    `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/>${headTc}</w:tcPr>` +
    `<w:p><w:pPr>${right ? '<w:jc w:val="right"/>' : ""}</w:pPr>${run(label, headR)}</w:p></w:tc>`;

  const bodyCell = (tag, right) =>
    `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>` +
    `<w:p><w:pPr>${right ? '<w:jc w:val="right"/>' : ""}</w:pPr>${run(tag)}</w:p></w:tc>`;

  return (
    `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>${borders}` +
    `<w:tblCellMar><w:top w:w="70" w:type="dxa"/><w:left w:w="130" w:type="dxa"/><w:bottom w:w="70" w:type="dxa"/><w:right w:w="130" w:type="dxa"/></w:tblCellMar>` +
    `</w:tblPr>` +
    `<w:tblGrid><w:gridCol w:w="4400"/><w:gridCol w:w="1300"/><w:gridCol w:w="2100"/><w:gridCol w:w="2200"/></w:tblGrid>` +
    `<w:tr>${head("Description")}${head("Qty", true)}${head("Unit price", true)}${head("Amount", true)}</w:tr>` +
    `<w:tr>${bodyCell("{#items}{description}")}${bodyCell("{quantity}", true)}${bodyCell("{unitPrice}", true)}${bodyCell("{amount}{/items}", true)}</w:tr>` +
    `</w:tbl>`
  );
}

/* ------------------------------------------------------------------ *
 * package parts
 * ------------------------------------------------------------------ */
const TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`;

const RELS_ROOT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`;

const RELS_DOC = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
</Relationships>`;

function coreProps(d) {
  const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${esc(d.name)}</dc:title>
  <dc:creator>OpenChat</dc:creator>
  <cp:lastModifiedBy>OpenChat</cp:lastModifiedBy>
  <dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>
</cp:coreProperties>`;
}

function documentXml(d) {
  const body = d.shape === "invoice" ? invoiceBody(d) : documentBody(d);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W}" xmlns:r="${R}">
<w:body>
${body}
<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>
</w:body>
</w:document>`;
}

/* ------------------------------------------------------------------ *
 * zip writer (deflate + local CRC32, no dependencies)
 * ------------------------------------------------------------------ */
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function zip(files) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const nameBuf = Buffer.from(f.name, "utf8");
    const raw = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, "utf8");
    const comp = zlib.deflateRawSync(raw, { level: 9 });
    const use = comp.length < raw.length ? comp : raw;
    const method = use === comp ? 8 : 0;
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0x21, 10);   // 00:00:00
    local.writeUInt16LE(0x5a21, 12); // 2024-01-01
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(use.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, use);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0, 8);
    cen.writeUInt16LE(method, 10);
    cen.writeUInt16LE(0x21, 12);
    cen.writeUInt16LE(0x5a21, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(use.length, 20);
    cen.writeUInt32LE(raw.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);

    offset += local.length + nameBuf.length + use.length;
  }

  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, cd, eocd]);
}

/* ------------------------------------------------------------------ *
 * main
 * ------------------------------------------------------------------ */
function buildPackage(d) {
  return zip([
    { name: "[Content_Types].xml", data: TYPES },
    { name: "_rels/.rels", data: RELS_ROOT },
    { name: "docProps/core.xml", data: coreProps(d) },
    { name: "word/document.xml", data: documentXml(d) },
    { name: "word/styles.xml", data: stylesXml(d) },
    { name: "word/footer1.xml", data: footerXml(d) },
    { name: "word/_rels/document.xml.rels", data: RELS_DOC },
  ]);
}

function main() {
  /* design sanity: unique ids, both classic ids present, both shapes */
  const ids = new Set();
  for (const d of DESIGNS) {
    if (ids.has(d.id)) throw new Error("duplicate id: " + d.id);
    ids.add(d.id);
    if (!PALETTES[d.pal]) throw new Error(d.id + ": unknown palette " + d.pal);
    if (!FONTS[d.font]) throw new Error(d.id + ": unknown font " + d.font);
    if (d.shape === "invoice" && !d.table) throw new Error(d.id + ": invoice without table style");
    if (d.shape === "document" && !d.layout) throw new Error(d.id + ": document without layout");
  }
  if (!ids.has("document") || !ids.has("invoice")) throw new Error("classic ids missing");
  if (DESIGNS.length < 56) throw new Error("need 56+ designs, have " + DESIGNS.length);

  fs.mkdirSync(OUT, { recursive: true });

  const catalog = [];
  for (const d of DESIGNS) {
    const buf = buildPackage(d);
    fs.writeFileSync(path.join(OUT, d.id + ".docx"), buf);
    catalog.push({
      id: d.id,
      name: d.name,
      shape: d.shape,
      category: d.category,
      style: d.style,
      useFor: d.useFor,
      file: d.id + ".docx",
      palette: d.pal,
    });
  }

  /* legacy aliases the fallback registry points at */
  const byId = Object.fromEntries(DESIGNS.map((d) => [d.id, d]));
  fs.writeFileSync(path.join(OUT, "document-template.docx"), buildPackage(byId.document));
  fs.writeFileSync(path.join(OUT, "invoice-template.docx"), buildPackage(byId.invoice));

  const docJson = {
    version: 1,
    count: catalog.length,
    shapes: {
      document: ["title", "subtitle", "date", "author", "intro", "sections[{heading,body}]", "closing"],
      invoice: ["title", "number", "date", "from", "to", "items[{description,quantity,unitPrice,amount}]", "subtotal", "tax", "total", "payment", "notes"],
    },
    templates: catalog,
  };
  fs.writeFileSync(path.join(OUT, "catalog.json"), JSON.stringify(docJson, null, 2) + "\n");

  const invoices = catalog.filter((t) => t.shape === "invoice").length;
  console.log(
    "templates: " + catalog.length + " designs (" +
    (catalog.length - invoices) + " document, " + invoices + " invoice) + 2 legacy aliases"
  );
}

main();
