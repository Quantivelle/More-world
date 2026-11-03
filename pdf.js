/**
 * pdf.js - AI-authored, document-style PDF generation.
 *
 * PDFs are drawn directly in the browser. There are no fillable AcroForm
 * boxes, fixed templates, or app-defined page limits.
 */
import { PDFDocument, StandardFonts, rgb } from "https://cdn.jsdelivr.net/npm/pdf-lib@latest/+esm";

const PDF_MIME = "application/pdf";

const PALETTES = {
  midnight: { dark: rgb(23/255,42/255,58/255), accent: rgb(59/255,130/255,246/255), paper: rgb(1,1,1) },
  navy: { dark: rgb(16/255,42/255,67/255), accent: rgb(37/255,99/255,235/255), paper: rgb(1,1,1) },
  forest: { dark: rgb(22/255,58/255,45/255), accent: rgb(45/255,122/255,94/255), paper: rgb(1,1,1) },
  plum: { dark: rgb(67/255,44/255,74/255), accent: rgb(138/255,90/255,150/255), paper: rgb(1,1,1) },
  copper: { dark: rgb(74/255,48/255,39/255), accent: rgb(183/255,121/255,90/255), paper: rgb(1,1,1) },
  royal: { dark: rgb(40/255,44/255,106/255), accent: rgb(89/255,101/255,184/255), paper: rgb(1,1,1) },
  sapphire: { dark: rgb(24/255,49/255,83/255), accent: rgb(59/255,111/255,196/255), paper: rgb(1,1,1) },
  slate: { dark: rgb(46/255,58/255,70/255), accent: rgb(100/255,116/255,139/255), paper: rgb(1,1,1) },
  ocean: { dark: rgb(23/255,60/255,74/255), accent: rgb(37/255,135/255,164/255), paper: rgb(1,1,1) },
  claret: { dark: rgb(84/255,42/255,54/255), accent: rgb(169/255,75/255,99/255), paper: rgb(1,1,1) },
  amber: { dark: rgb(87/255,60/255,24/255), accent: rgb(197/255,138/255,50/255), paper: rgb(1,1,1) },
  onyx: { dark: rgb(36/255,36/255,36/255), accent: rgb(85/255,85/255,85/255), paper: rgb(1,1,1) },
  emerald: { dark: rgb(22/255,74/255,58/255), accent: rgb(47/255,166/255,120/255), paper: rgb(1,1,1) },
  ruby: { dark: rgb(87/255,31/255,42/255), accent: rgb(184/255,70/255,90/255), paper: rgb(1,1,1) },
  teal: { dark: rgb(23/255,73/255,74/255), accent: rgb(41/255,154/255,154/255), paper: rgb(1,1,1) },
};

function sanitizePdfText(value) {
  return String(value || "")
    .replace(/\uFFFD/g, "?")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2018\u2019\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201F]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ")
    .replace(/\u2022/g, "*")
    .replace(/[\u2000-\u200A\u202F\u205F]/g, " ")
    .replace(/[\u2070-\u209F]/g, "") // unsupported small numeric/symbol glyphs
    .replace(/[^\u0009\u000A\u000D\u0020-\u007E\u00A0-\u00FF]/g, "?");
}

function text(value, fallback = "") {
  if (value === undefined || value === null) return fallback;
  if (typeof value === "string") return sanitizePdfText(value.trim());
  if (typeof value === "number" || typeof value === "boolean") return sanitizePdfText(String(value));
  return "";
}

function paragraphs(value) {
  return text(value).replace(/\r/g, "").split(/\n+/).map((line) => line.trim()).filter(Boolean);
}

function wrapText(value, maxWidth, font, size) {
  const source = text(value).replace(/\r/g, "").replace(/[ \t]+/g, " ");
  if (!source) return [];
  const chunks = source.split("\n");
  const lines = [];
  chunks.forEach((chunk, chunkIndex) => {
    const words = chunk.trim().split(/\s+/);
    let line = "";
    words.forEach((word) => {
      const candidate = line ? line + " " + word : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth || !line) line = candidate;
      else {
        lines.push(line);
        line = word;
      }
    });
    if (line) lines.push(line);
    else if (chunkIndex === 0) lines.push("");
  });
  return lines;
}

function first(data, keys, fallback = "") {
  for (const key of keys) {
    const value = data && data[key];
    if (value !== undefined && value !== null && String(value).trim()) return text(value);
  }
  return fallback;
}

function drawWrapped(page, value, options) {
  const { x, y, width, font, size, lineHeight, color } = options;
  const lines = wrapText(value, width, font, size);
  let cursor = y;
  for (const line of lines) {
    if (cursor < 48) return { lines, y: cursor, continued: lines.slice(lines.indexOf(line)).join("\n") };
    page.drawText(line, { x, y: cursor, size, font, color });
    cursor -= lineHeight;
  }
  return { lines, y: cursor, continued: "" };
}

function normalizedSections(data) {
  const source = Array.isArray(data.sections) ? data.sections : [];
  const normalized = source.map((section) => ({
    heading: first(section || {}, ["heading", "Heading", "title", "Title"]),
    body: first(section || {}, ["body", "Body", "content", "Content", "text", "Text"]),
  })).filter((section) => section.heading || section.body);
  if (normalized.length) return normalized;
  const fallback = [];
  for (let index = 1; index <= 24; index++) {
    const heading = first(data, [`Section${index}Heading`, `section${index}Heading`, `section${index}Title`]);
    const body = first(data, [`Section${index}Body`, `section${index}Body`, `section${index}Content`]);
    if (heading || body) fallback.push({ heading, body });
  }
  return fallback;
}

function inferPalette(templateKey, data) {
  const requested = text(data.theme || data.palette || data.color).toLowerCase();
  if (PALETTES[requested]) return PALETTES[requested];
  if (/emerald|impact|grant/.test(templateKey) && PALETTES.emerald) return PALETTES.emerald;
  if (/plum|creative|design|appreciation/.test(templateKey) && PALETTES.plum) return PALETTES.plum;
  if (/copper|financial|quotation/.test(templateKey) && PALETTES.copper) return PALETTES.copper;
  if (/navy|business|academic|executive/.test(templateKey) && PALETTES.navy) return PALETTES.navy;
  return PALETTES.sapphire;
}

export async function generateFilledPdf(templateUrl, data = {}) {
  void templateUrl;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("PDF content data is required.");
  }

  let pdfDoc;
  try {
    pdfDoc = await PDFDocument.create();
  } catch (error) {
    throw new Error(`Could not create the PDF: ${error && error.message ? error.message : error}`);
  }

  let regular, bold, italic, serif, serifBold;
  try {
    regular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    italic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
    serif = await pdfDoc.embedFont(StandardFonts.TimesRoman);
    serifBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
  } catch (error) {
    throw new Error(`Could not load PDF fonts: ${error && error.message ? error.message : error}`);
  }

  const palette = inferPalette(text(data.template || ""), data);
  const muted = rgb(0.36,0.40,0.44);
  const title = first(data, ["title", "Title", "name", "Name"], "Untitled document");
  const subtitle = first(data, ["subtitle", "Subtitle"]);
  const date = first(data, ["date", "Date"]);
  const author = first(data, ["author", "Author", "organization", "organisation"]);
  const intro = first(data, ["intro", "Intro", "summary", "executiveSummary", "Executive Summary"]);
  const closing = first(data, ["closing", "Closing", "conclusion", "Conclusion"]);
  const sections = normalizedSections(data);
  const isInvoice = /invoice|receipt|quotation|quote|bill|statement/i.test([templateUrl, data.kind, data.template, data.documentType].join(" "));

  let fieldCount = 0;
  const addPage = (continuation = false) => {
    const page = pdfDoc.addPage([595.28,841.89]);
    page.drawRectangle({ x: 0, y: 0, width: 595.28, height: 841.89, color: palette.paper });
    page.drawRectangle({ x: 0, y: 0, width: 11, height: 841.89, color: palette.accent });
    if (!continuation) {
      page.drawRectangle({ x: 0, y: 716, width: 595.28, height: 126, color: palette.dark });
      page.drawText(text(data.category || data.template || "PREMIUM PDF", "PREMIUM PDF").toUpperCase().slice(0, 36), {
        x: 42, y: 816, size: 8, font: bold, color: rgb(1,1,1),
      });
    } else {
      page.drawRectangle({ x: 0, y: 788, width: 595.28, height: 54, color: palette.dark });
      page.drawText(title.toUpperCase(), { x: 42, y: 807, size: 10, font: bold, color: rgb(1,1,1) });
    }
    fieldCount++;
    return page;
  };

  const firstPage = addPage(false);
  firstPage.drawText(title, { x: 42, y: 755, size: 28, font: serifBold, color: rgb(1,1,1), maxWidth: 510 });
  if (subtitle) firstPage.drawText(subtitle, { x: 42, y: 728, size: 11, font: regular, color: rgb(0.88,0.92,0.96), maxWidth: 510 });

  let y = 684;
  const meta = [date && `Date  ${date}`, author && `Author  ${author}`].filter(Boolean);
  if (meta.length) {
    firstPage.drawText(meta.join("   |   "), { x: 42, y, size: 9, font: bold, color: palette.dark });
    y -= 24;
  }
  if (intro) {
    firstPage.drawText("SUMMARY", { x: 42, y, size: 8, font: bold, color: palette.accent });
    y -= 16;
    const result = drawWrapped(firstPage, intro, { x:42, y, width:511, font:serif, size:11, lineHeight:16, color:rgb(0.12,0.15,0.18) });
    y = result.y - 18;
  }

  function ensureSpace(heightNeeded) {
    if (y >= 70 + heightNeeded) return;
    const page = addPage(true);
    y = 738;
    return page;
  }

  function drawSection(section, sectionIndex) {
    if (section.heading) {
      ensureSpace(70);
      const activePage = pdfDoc.getPages()[pdfDoc.getPageCount()-1];
      activePage.drawRectangle({ x:42, y:y-3, width:34, height:3, color:palette.accent });
      activePage.drawText(section.heading, { x:42, y:y-22, size:16, font:serifBold, color:palette.dark, maxWidth:511 });
      y -= 42;
    }
    if (section.body) {
      const source = text(section.body);
      const paragraphsInBody = paragraphs(source);
      for (const paragraph of paragraphsInBody.length ? paragraphsInBody : [""]) {
        const lines = wrapText(paragraph, 511, serif, 11);
        for (const line of lines) {
          if (y < 70) {
            addPage(true);
            y = 738;
          }
          const activePage = pdfDoc.getPages()[pdfDoc.getPageCount()-1];
          activePage.drawText(line, { x:42, y, size:11, font:serif, color:rgb(0.12,0.15,0.18), maxWidth:511 });
          y -= 16;
        }
        y -= 9;
      }
      y -= 15;
    }
    sectionIndex;
  }

  if (isInvoice) {
    const page = firstPage;
    let invoiceY = y;
    const number = first(data, ["number", "Number", "invoiceNumber", "reference"]);
    const from = first(data, ["from", "From", "issuer", "company"]);
    const to = first(data, ["to", "To", "client", "recipient"]);
    page.drawText("FROM", { x:42, y:invoiceY, size:8, font:bold, color:palette.accent });
    page.drawText(from || "-", { x:42, y:invoiceY-18, size:10, font:regular, color:palette.dark });
    page.drawText("BILL TO", { x:300, y:invoiceY, size:8, font:bold, color:palette.accent });
    page.drawText(to || "-", { x:300, y:invoiceY-18, size:10, font:regular, color:palette.dark });
    if (number) page.drawText("DOCUMENT NO.  " + number, { x:300, y:invoiceY-42, size:9, font:bold, color:palette.dark });
    invoiceY -= 72;
    page.drawRectangle({ x:42, y:invoiceY-8, width:511, height:24, color:palette.dark });
    page.drawText("DESCRIPTION", { x:52, y:invoiceY, size:8, font:bold, color:rgb(1,1,1) });
    page.drawText("QTY", { x:365, y:invoiceY, size:8, font:bold, color:rgb(1,1,1) });
    page.drawText("AMOUNT", { x:485, y:invoiceY, size:8, font:bold, color:rgb(1,1,1) });
    invoiceY -= 34;
    const items = Array.isArray(data.items) ? data.items : Array.isArray(data.Items) ? data.Items : [];
    for (const item of items) {
      if (invoiceY < 150) {
        const next = addPage(true);
        invoiceY = 738;
        next.drawText("ITEMS CONTINUED", { x:42, y:invoiceY, size:8, font:bold, color:palette.accent });
        invoiceY -= 24;
      }
      const description = typeof item === "object" ? first(item, ["description","name","text"]) : text(item);
      const quantity = typeof item === "object" ? first(item, ["quantity","qty"], "") : "";
      const amount = typeof item === "object" ? first(item, ["amount","total","unitPrice"], "") : "";
      const active = pdfDoc.getPages()[pdfDoc.getPageCount()-1];
      active.drawText(description || "-", { x:52, y:invoiceY, size:9, font:regular, color:palette.dark, maxWidth:290 });
      active.drawText(quantity, { x:365, y:invoiceY, size:9, font:regular, color:palette.dark });
      active.drawText(amount, { x:485, y:invoiceY, size:9, font:regular, color:palette.dark });
      invoiceY -= 28;
    }
    const subtotal = first(data, ["subtotal","Subtotal"]);
    const tax = first(data, ["tax","Tax"]);
    const total = first(data, ["total","Total"]);
    const notes = first(data, ["notes","Notes","payment","Payment"]);
    const totals = pdfDoc.getPages()[pdfDoc.getPageCount()-1];
    if (invoiceY < 120) { const next=addPage(true); invoiceY=738; }
    const activeTotals = pdfDoc.getPages()[pdfDoc.getPageCount()-1];
    activeTotals.drawText(`SUBTOTAL  ${subtotal || "-"}`, { x:390, y:invoiceY, size:9, font:bold, color:palette.dark });
    activeTotals.drawText(`TAX       ${tax || "-"}`, { x:390, y:invoiceY-20, size:9, font:regular, color:muted });
    activeTotals.drawRectangle({ x:390, y:invoiceY-50, width:163, height:20, color:palette.accent });
    activeTotals.drawText(`TOTAL     ${total || "-"}`, { x:398, y:invoiceY-44, size:10, font:bold, color:rgb(1,1,1) });
    if (notes) drawWrapped(activeTotals, notes, { x:42,y:invoiceY-12,width:300,font:italic,size:9,lineHeight:13,color:muted });
  } else {
    sections.forEach((section, index) => drawSection(section, index));
    if (closing) {
      ensureSpace(60);
      const page = pdfDoc.getPages()[pdfDoc.getPageCount()-1];
      page.drawRectangle({ x:42, y:y-12, width:511, height:1, color:rgb(0.82,0.84,0.86) });
      y -= 30;
      drawWrapped(page, closing, { x:42,y,width:511,font:italic,size:10,lineHeight:15,color:muted });
    }
  }

  const pageCount = pdfDoc.getPageCount();
  for (let index=0; index<pageCount; index++) {
    const page = pdfDoc.getPages()[index];
    page.drawText(`${index+1} / ${pageCount}`, { x:515, y:24, size:8, font:regular, color:muted });
    page.drawText("AI-authored document", { x:42, y:24, size:8, font:regular, color:muted });
  }

  try {
    pdfDoc.setTitle(title);
    if (author) pdfDoc.setAuthor(author);
    if (subtitle) pdfDoc.setSubject(subtitle);
  } catch (error) {
    console.warn("PDF metadata could not be set.", error);
  }

  let filledBytes;
  try {
    filledBytes = await pdfDoc.save();
  } catch (error) {
    throw new Error(`Could not save the PDF: ${error && error.message ? error.message : error}`);
  }
  if (!filledBytes || filledBytes.byteLength === 0) throw new Error("The saved PDF has no bytes.");
  return { blob: new Blob([filledBytes], { type: PDF_MIME }), fields: [] };
}

export async function downloadBlob(blob, filename) {
  if (!blob || !filename) throw new Error("A PDF blob and filename are required.");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  link.style.position = "fixed";
  link.style.opacity = "0";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
