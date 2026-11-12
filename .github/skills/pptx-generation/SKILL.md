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
  (16:9 at 96 dpi), using inline styles only.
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

1. Write a short 2–4 line plan in normal prose: visual theme, slide types,
   filename.
2. Emit exactly one fenced block labelled `pptx` containing the JSON.
3. Do not ask for confirmation. Infer reasonable defaults for tone,
   structure, names and dates.
4. The app shows a "Creating your presentation…" skeleton, then the card.
   Never claim the deck is ready before the card exists.
5. After the block, 1–3 concise sentences explaining the slides.

## The block payload

```pptx
{"filename": "the-future-of-ai.pptx", "html": "<div class=\"slide\" style=\"width: 960px; height: 540px; background: #111827; color: #F9FAFB; display: flex; flex-direction: column; justify-content: center; padding: 60px; font-family: 'Inter', 'Arial', sans-serif; box-sizing: border-box; overflow: hidden;\"><h1 style=\"font-family: 'Montserrat', 'Arial', sans-serif; font-size: 56px; font-weight: bold; letter-spacing: -0.02em; line-height: 1.15; margin: 0 0 20px 0; color: #3B82F6;\">The Future of AI</h1><p style=\"font-family: 'Inter', 'Arial', sans-serif; font-size: 24px; font-weight: normal; letter-spacing: 0; line-height: 1.45; margin: 0; color: #9CA3AF;\">A brief overview</p></div>"}
```

- `filename` — ends in `.pptx`, no path separators. The app sanitises it.
- `html` — a **string** of one or more `<div class="slide">` elements.
- Use double-quoted HTML style attributes, escaped in JSON as `\"`, so the
  single-quoted font-family names do not terminate the style attribute.

## Slide rules

1. Every slide: `width: 960px; height: 540px; box-sizing: border-box;`,
   `padding: 60px; overflow: hidden;`, and inline styles. No `<html>`,
   `<head>`, `<body>`, `<style>`, or `<script>`.
2. Flexbox for layout. No keyframes, no animations, no complex grid.
3. No external assets: no `<img>`, `<link>`, or `<svg>` in the slide HTML.
   Use solid CSS colours, `border-radius`, and type for visual interest.
4. Headings use `font-family: 'Montserrat', 'Arial', sans-serif;` and
   `font-weight: bold; letter-spacing: -0.02em; line-height: 1.15;`. Body
   text uses `font-family: 'Inter', 'Arial', sans-serif;` and
   `font-weight: normal; letter-spacing: 0; line-height: 1.45;`. The page
   supplies the primary fonts; do not add a font stylesheet to the slide
   HTML. Fonts are not embedded in the PPTX, so the viewer may substitute
   unavailable faces.
5. Backgrounds, borders and text all become native shapes.
6. ~0.75 pt per px: a 56 px heading becomes ~42 pt. Anything under 16 px
   reads as a caption in PowerPoint.

## Design standards

- **A dominant element per slide.** One huge number, one bold quote, one
  split screen — never a wall of text.
- **Sophisticated palette.** Dark mode with one vibrant accent, or
  minimalist white with deep ink and a single saturated accent. Pick the
  palette in the plan and keep it across every slide.
- **Generous whitespace.** Keep 60 px slide padding. Let the type breathe.
- **No default bullets.** Use flex rows, big numerals, and short lines.
- **Limit text:** ≤ 4 points per slide, ≤ 15 words per point.
- **Consistent rhythm.** Repeated margins, one type scale, one accent.
- **Vary the layout** between slides: hero, split, stat trio, quote,
  timeline — do not repeat the same arrangement.

## Content rules

- Write finished, specific content. No placeholder text, no "lorem", no
  "content here", no slide that merely restates the title.
- Match the slide count to the request ("3-slide deck" means three
  `<div class="slide">` elements — not three plus a cover).
- Titles are claims, not labels ("Warehouses lose 12% a year", not
  "Problem").
- Close with something useful: a takeaway, a next step, or a question.

## Output Contract

A short plan, then exactly one `pptx` block, then 1–3 sentences. The block
is consumed by the application; it is not visible chat code.

## Hidden-Reasoning Contract

- No analysis, internal monologue, or slide-by-slide construction notes.
- The only prose before the block is the short plan.
- Never repeat the JSON, never paste slide HTML into the chat, never
  explain how the file is generated, and never claim the deck is ready
  before the card appears.
