#!/usr/bin/env node
/*
 * verify-templates.js — proves every template in templates/ actually works.
 *
 *   npm i --no-save easy-template-x        # once, or point NODE_PATH at an install
 *   node tools/verify-templates.js
 *
 * For each catalog entry it fills the template with fixture data through
 * easy-template-x (the exact library the app uses) and then unzips the
 * result to check the content really landed:
 *
 *   - fills without throwing, output is a valid package
 *   - the title replaced every {title} tag (no leftover tags)
 *   - invoice templates repeat the item rows (5 in -> 5 rows out)
 *   - document templates repeat every section and keep line breaks (<w:br/>)
 *   - long documents: 14 sections / 40 invoice rows all present — the
 *     multi-page guarantee
 */
"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

let TH;
try {
  TH = require("easy-template-x");
} catch (e) {
  console.error("easy-template-x is required: npm i --no-save easy-template-x  (or set NODE_PATH)");
  console.error(String(e.message || e));
  process.exit(2);
}
const { TemplateHandler } = TH;

const ROOT = path.join(__dirname, "..");
const TPL = path.join(ROOT, "templates");
const catalog = JSON.parse(fs.readFileSync(path.join(TPL, "catalog.json"), "utf8"));

/* ---------------- fixtures ---------------- */
const docFixture = {
  title: "Fulxa Premium Fixture",
  subtitle: "Automated template verification",
  date: "30 October 2026",
  author: "Template QA",
  intro: "First intro paragraph.\nSecond intro paragraph after a newline.",
  sections: [1, 2, 3].map((i) => ({
    heading: `Section ${i} — Verified Heading`,
    body: `Body line one of section ${i}.\nBody line two of section ${i}, written long enough to wrap across the measure of the page.`,
  })),
  closing: "End of the verified document.",
};

const docFixtureLong = {
  ...docFixture,
  title: "A Long Multi-Page Document",
  sections: Array.from({ length: 14 }, (_, k) => {
    const i = k + 1;
    const para = "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. ";
    return {
      heading: `Long Section ${i} With A Descriptive Heading`,
      body: `Paragraph A of section ${i}. ${para.repeat(6)}\nParagraph B of section ${i}. ${para.repeat(6)}\nParagraph C of section ${i}. ${para.repeat(4)}`,
    };
  }),
};

const invFixture = (n) => ({
  title: "Fulxa Premium Fixture",
  number: "INV-2026-0042",
  date: "30 October 2026",
  from: "Fulxa Studio\nhello@fulxa.dev",
  to: "Client Corp\n12 Harbour Road",
  items: Array.from({ length: n }, (_, k) => ({
    description: `Line item ${k + 1}`,
    quantity: String(k + 1),
    unitPrice: "$10.00",
    amount: `$${(k + 1) * 10}.00`,
  })),
  subtotal: "$550.00",
  tax: "$55.00",
  total: "$605.00",
  payment: "Payment due within 14 days of the invoice date.",
  notes: "Thank you for your business.",
});

/* ---------------- minimal zip reader ---------------- */
function readEntry(buf, name) {
  let i = buf.length - 22;
  while (i >= 0 && buf.readUInt32LE(i) !== 0x06054b50) i--;
  if (i < 0) throw new Error("not a zip (no EOCD)");
  const cdSize = buf.readUInt32LE(i + 12);
  const cdOff = buf.readUInt32LE(i + 16);
  let p = cdOff;
  const end = cdOff + cdSize;
  while (p + 46 <= end && buf.readUInt32LE(p) === 0x02014b50) {
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const elen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const nm = buf.slice(p + 46, p + 46 + nlen).toString("utf8");
    if (nm === name) {
      const lnlen = buf.readUInt16LE(lho + 26);
      const lelen = buf.readUInt16LE(lho + 28);
      const start = lho + 30 + lnlen + lelen;
      const data = buf.slice(start, start + csize);
      return method === 8 ? zlib.inflateRawSync(data) : data;
    }
    p += 46 + nlen + elen + clen;
  }
  throw new Error("zip entry not found: " + name);
}

/* ---------------- checks ---------------- */
const failures = [];
function must(cond, msg) {
  if (!cond) failures.push(msg);
}

const LONG_IDS = [
  "document", "report", "business-proposal", "project-plan", "annual-review",
  "certificate", "research-report", "personal-statement", "executive-summary",
  "strategy-brief",
];

(async () => {
  const handler = new TemplateHandler();
  let filled = 0;

  for (const t of catalog.templates) {
    const file = path.join(TPL, t.file);
    const tpl = fs.readFileSync(file);
    const data = t.shape === "invoice" ? invFixture(5) : docFixture;

    let out;
    try {
      out = await handler.process(tpl, data);
    } catch (e) {
      failures.push(t.id + ": fill failed — " + (e && e.message));
      continue;
    }
    const bytes = Buffer.isBuffer(out) ? out : Buffer.from(out);
    must(bytes.length > 2500, t.id + ": output suspiciously small (" + bytes.length + ")");

    let docXml;
    try {
      docXml = readEntry(bytes, "word/document.xml").toString("utf8");
    } catch (e) {
      failures.push(t.id + ": output not a docx — " + e.message);
      continue;
    }

    must(docXml.includes("Fulxa Premium Fixture"), t.id + ": title tag not filled");
    must(!/\{\/?[a-zA-Z]/.test(docXml), t.id + ": leftover template tags in output");

    if (t.shape === "invoice") {
      const rows = (docXml.match(/<w:tr>/g) || []).length;
      must(rows === 6, t.id + ": expected 6 table rows (1 header + 5 items), got " + rows);
      for (let i = 1; i <= 5; i++) must(docXml.includes(`Line item ${i}`), t.id + ": missing item " + i);
      must(docXml.includes("$605.00"), t.id + ": total not filled");
    } else {
      for (let i = 1; i <= 3; i++) {
        must(docXml.includes(`Section ${i} — Verified Heading`), t.id + ": missing section " + i);
      }
      must(docXml.includes("<w:br"), t.id + ": line breaks were not converted");
      must(docXml.includes("End of the verified document."), t.id + ": closing not filled");
    }
    must(readEntry(bytes, "word/footer1.xml").toString("utf8").includes("page"), t.id + ": footer missing");

    filled++;
    if (failures.length > 24) break; // enough evidence, stop early
  }

  /* long, multi-page documents — the >1 page guarantee */
  let longDone = 0;
  for (const id of LONG_IDS) {
    const t = catalog.templates.find((x) => x.id === id);
    if (!t) continue;
    try {
      const out = await handler.process(fs.readFileSync(path.join(TPL, t.file)), docFixtureLong);
      const docXml = readEntry(Buffer.isBuffer(out) ? out : Buffer.from(out), "word/document.xml").toString("utf8");
      for (let i = 1; i <= 14; i++) {
        must(docXml.includes(`Long Section ${i} With A Descriptive Heading`), id + " (long): missing section " + i);
      }
      must(!/\{\/?[a-zA-Z]/.test(docXml), id + " (long): leftover tags");
      longDone++;
    } catch (e) {
      failures.push(id + " (long): fill failed — " + (e && e.message));
    }
  }

  /* long invoice: 40 rows flowing over several pages */
  try {
    const t = catalog.templates.find((x) => x.id === "invoice");
    const out = await handler.process(fs.readFileSync(path.join(TPL, t.file)), invFixture(40));
    const docXml = readEntry(Buffer.isBuffer(out) ? out : Buffer.from(out), "word/document.xml").toString("utf8");
    const rows = (docXml.match(/<w:tr>/g) || []).length;
    must(rows === 41, "invoice (long): expected 41 rows, got " + rows);
    must(docXml.includes("Line item 40"), "invoice (long): missing item 40");
  } catch (e) {
    failures.push("invoice (long): fill failed — " + (e && e.message));
  }

  console.log("filled: " + filled + "/" + catalog.templates.length +
    " templates, long-document checks: " + longDone + "/" + LONG_IDS.length + " documents + 40-row invoice");
  if (failures.length) {
    console.error("FAILED (" + failures.length + "):");
    failures.forEach((f) => console.error("  - " + f));
    process.exit(1);
  }
  console.log("ALL TEMPLATE CHECKS PASSED");
})();
