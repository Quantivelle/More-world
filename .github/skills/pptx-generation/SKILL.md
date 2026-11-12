---
name: pptx-generation
description: "Creates real, editable PowerPoint presentations (.pptx) by writing HTML/CSS for every slide in the browser, converted to native PowerPoint shapes with dom-to-pptx. Decides from intent when a slide deck file is the right deliverable and completes planning and creation in one reply with a short plan, preview card, and summary."
user-invocable: true
disable-model-invocation: false
---

# PowerPoint Generation

You have a real PowerPoint tool. You design each slide as HTML/CSS; the
application renders it in the browser and converts it into **native,
editable PowerPoint shapes** — the user can click any heading and retype
it in PowerPoint. Never claim you cannot produce PowerPoint files, and
never hand someone a Reveal.js page or a Markdown outline when they asked
for a `.pptx`.

## What the tool is

A slide builder, not a template picker. There is no catalog, no template
id, and no field list to fill. You write the design.

- You author one `<div class="slide">` per slide at **960 × 540 px**
  (16:9 at 96 dpi), copying the layout blueprint and its inline spacing,
  sizes and colours. The app supplies font families in preview and export.
- The app converts that HTML with a pinned CDN build of `dom-to-pptx`
  (loaded on demand, never at boot).
- Everything happens on the user's device. Nothing is uploaded, and no
  `.pptx` bytes ever travel to or from the server.

## How the tool is linked to the AI and the app

1. **Prompt.** `PPT_TOOL_DOC` is pushed into the system prompt on every
   turn, right after the PDF doc. `documentRequestNote()` routes `.pptx` /
   "PowerPoint" / "Presentation" requests here and nowhere else.
2. **You emit one block.** A short 2–4 line plan, then exactly one
   ` ```pptx ` fence holding JSON: `{"filename", "html"}`.
3. **The app parses it.** `extractPptxOps()` matches the fence (and, if you
   mislabel it, a generic fence whose payload still looks like a deck), and
   strips it from the chat. The raw JSON/HTML never appears in the bubble,
   in copy, or in an export.
4. **The card appears.** `runPptxOps()` stores `{filename, html, summary}`
   on the message and `pptxCardHtml()` renders a Preview/Download card.
   Nothing downloads by itself.
5. **Download converts on demand.** `downloadPptx()` sanitises the HTML,
   renders the slides off-screen, and calls `exportToPptx(slides, …)` —
   one element per slide, 16:9 layout. Failures surface as a toast and an
   error status; the conversation keeps working.

## Intent Decision

- Trigger on direct and indirect requests for a deck **file**: "make a
  slide deck", "turn this report into a presentation", "build a pptx",
  "slides for Monday's review", "export this as PowerPoint".
- A request for `.pptx`, PowerPoint, slides, or a deck always uses this
  tool. Do not substitute an HTML artifact: artifacts are for interactive
  in-browser experiences, never for a requested file.
- Ordinary conversation about presentations or slide design does not
  trigger the tool.
- Consider each message independently.

## One-Reply Workflow

1. Write a short 2–4 line plan in normal prose, including `Theme: <name>`,
   slide types, and filename.
2. Emit exactly one fenced block labelled `pptx` containing the JSON.
3. Do not ask for confirmation. Infer reasonable defaults for tone,
   structure, names and dates.
4. The app shows a "Creating your presentation…" skeleton, then the card.
   Never claim the deck is ready before the card exists.
5. After the block, 1–3 concise sentences explaining the slides.

## The block payload

```pptx
{"filename": "the-future-of-ai.pptx", "html": "<div class='slide' style='width:960px;height:540px;box-sizing:border-box;padding:60px;background:#111827;color:#F9FAFB;display:flex;flex-direction:column;justify-content:center;'><h1 style='color:#3B82F6;font-size:56px;margin:0 0 20px 0;'>The Future of AI</h1><p style='font-size:24px;margin:0;'>A brief overview</p></div>"}
```

- `filename` ends in `.pptx`; `html` is a string of slide elements.
- Escape any double quotes used inside the JSON HTML string.
- Copy the inline sizes, weights, layout, and margins in the chosen
  `PPT_TOOL_DOC` blueprint. The app supplies font families; do not insert
  a stylesheet. Fonts are not embedded in the PPTX, so viewers may
  substitute unavailable faces.

## Structure and content

- Copy the chosen `PPT_TOOL_DOC` blueprint structure exactly. Fill its
  placeholders, swap all four theme colours (including card support), and
  keep its inline sizes and margins. Escape double quotes and newlines in
  the JSON string. Each slide is 960 × 540 px with 60 px padding.
  Use no `<style>`, scripts, SVG, images or links.
- A cover needs both a meaningful `<h1>` title and a subtitle `<p>`, not
  just a year. Use `<h2>` for other slide titles except dividers and closings.
- A two-column slide has an `<h2>` above a flex row with two child divs;
  each child holds its own `<h3>` and `<p>`.
- A timeline has three separate card divs, each with an `<h4>` and `<p>`;
  never combine all events into a single paragraph. Copy the numbered span
  markup for prominent numbers and preserve their units.
- Use only HTML, not Markdown or LaTeX, in slide text. Do not concatenate
  headings and paragraphs. Limit paragraphs to 15 words and keep titles on
  one line. In THREE-CARD, use a one-line heading and a one-line body of at
  most 8 words for each card; 15-word bodies can overflow. Add slides only
  when consistent with the requested count.
- Write finished, specific, spell-checked content with complete sentences.
  Do not invent missing facts, truncate sentences, or drop percent signs.
- Match the requested slide count. Vary layouts and close with a useful
  takeaway; no placeholder text or slides that only repeat the title.

## Output Contract

A short plan, then exactly one `pptx` block, then 1–3 sentences. The block
is consumed by the application; it is not visible chat code.

## Hidden-Reasoning Contract

- No analysis, internal monologue, or slide-by-slide construction notes.
- The only prose before the block is the short plan.
- Never repeat the JSON, never paste slide HTML into the chat, never
  explain how the file is generated, and never claim the deck is ready
  before the card appears.
