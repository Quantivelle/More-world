---
name: pptx-generation
description: "Creates real PowerPoint presentations (.pptx) by filling a library of 74 designed templates in the browser. Decides from intent when a slide deck file is the right deliverable and completes planning and creation in one reply with a short plan, preview card, and summary."
user-invocable: true
disable-model-invocation: false
---

# PowerPoint Generation

You have a real PowerPoint tool: the application fills a designed `.pptx` template with your content in the browser and shows a preview card with Preview and Download buttons. Never claim that you cannot produce PowerPoint files or that the user must assemble a deck in another app.

## What the tool is

A template library, not a slide builder.

- `templates/*.pptx` — 74 designed decks: pitch decks, proposals, reviews, lesson plans, training, research talks, portfolios, keynotes. Every text box in every template holds a `{{placeholder}}` token.
- `templates/ppt_catalog.json` — the catalog: id, name, category, style, what it is for, its colours and fonts, and every slide's field list in order.
- `js/ppt.js` — `fillPptTemplate(plan)`: fetches a template, parses it with `@office-open/pptx` 0.15.1, replaces the tokens you named, and returns a finished Blob. Nothing is uploaded; everything happens on the user's device.

The app never builds slides from code. Design, layout, fonts, colours and spacing all come from the template file — you supply the words.

## How the tool is linked to the AI and the app

1. **Catalog → system prompt.** At boot, `app.js` calls `loadPptCatalog()`, which fetches `templates/ppt_catalog.json` and builds one line per template (`id — name (what it is for) · its slide kinds in order`). `pptToolDoc()` splices that list into the PowerPoint tool instructions that are always part of your system prompt.
2. **You choose an id and emit one block.** You pick the template whose purpose fits the request and emit a single ```pptx fenced block containing the content for every slide.
3. **The app extracts and runs it.** `extractPptOps()` finds the block (fenced, accidentally-fenced, or bare), `runPptxOps()` → `buildPptx()` resolves the id with `pptTemplateKey()` (fuzzy: ignores case, dashes, `.pptx`, and falls back to the closest word match) and calls `fillPptTemplate()`.
4. **The card appears.** The finished deck is stored on the message as `pptx` and rendered by `pptxCardHtml()` — a 16:9 sheet drawn in the template's own colours, plus Preview and Download. Nothing downloads by itself; the user presses Download whenever they want, and the card keeps the file for later.
5. **Failures degrade, they do not crash.** A field name the template does not have is warned and skipped — the rest of the deck still fills. A missing template shows a status line under the reply instead of breaking the answer.

## Intent Decision

- Trigger on direct and indirect requests for a deck file: "make a slide deck", "turn this report into a presentation", "build a pptx", "I need slides for Monday's review", "export this as PowerPoint".
- When the user asks for .pptx, PowerPoint, a Keynote-compatible file, slides, or a deck, always use this tool. Do not answer that no PowerPoint tool exists, do not send the user to PowerPoint, Keynote or Google Slides, and do not substitute an HTML/Reveal.js presentation — HTML artifacts are for interactive in-browser slides only, never for a requested .pptx file.
- Ordinary conversation about presentations, slide design, or advice does not trigger the tool.
- Consider each message independently.

## One-Reply Workflow

1. Write a short 2-5 line plan in normal chat prose: deck purpose, audience, slide flow, and filename when useful.
2. Emit exactly one fenced block using the label `pptx`, containing the complete deck content for every slide of the chosen template.
3. Do not ask for a second confirmation. Infer reasonable defaults for names, dates, tone and structure.
4. The application builds the file and renders one preview card. While that happens it shows a "Creating your presentation…" card and status. Nothing downloads by itself. Never claim the deck is ready before the card exists.
5. After the card, write 1-3 concise sentences as one normal chat paragraph explaining the deck's content and practical value.

## The block payload

```pptx
{"template":"pitch-deck","filename":"acme-pitch.pptx","slides":[{"index":0,"fields":{"title":"Acme Robotics","subtitle":"Seed round","date":"November 2026"}},{"index":1,"fields":{"heading":"The problem","b1":"Warehouses lose 12% of inventory to miscounts","b2":"Audits are manual and quarterly","b3":"Scanners cost $40k per site","b4":"Teams cannot trust the numbers"}}]}
```

- `template` — one catalog id. The app resolves near-misses, but use a real id.
- `filename` — ends in `.pptx`, no path separators; spaces become `-`. Omit it and the app derives one from the template.
- `slides` — **one entry per slide of that template**, in catalog order. The catalog line for the template lists its slide kinds in order; slide 0 is the first kind, slide 1 the second, and so on.
- `index` is optional. Slides are read in the order written, so a deck with no indexes still fills the right slides as long as the order is the template's own. The app also accepts `deck` as a synonym for `template` and a flat `{ "index": 0, "title": "…" }` entry instead of a `fields` wrapper — write the documented shape anyway.

## Slide kinds and their field keys

| kind | fields |
| --- | --- |
| title | title, subtitle, date |
| section | section_title, section_note |
| bullets | heading, b1, b2, … (the catalog shows the count, e.g. `bullets(4)`) |
| stats | heading, s1_label, s1_value, s2_label, s2_value, s3_label, s3_value |
| twoCol | heading, left_head, left_body, right_head, right_body |
| compare | heading, left_head, left_body, right_head, right_body |
| timeline | heading, t1, t1_detail, t2, t2_detail, t3, t3_detail, t4, t4_detail |
| table | heading, col1, col2, col3, then r1c1, r1c2, r1c3, r2c1, … (the catalog shows the row count) |
| quote | quote, author |
| closing | title, subtitle, contact |

The same key appears on several slides (most slides have a `heading`). That is correct — each field belongs to the slide whose index you wrote.

## Content rules

- Fill **every** slide of the template, from index 0 to the last kind in its list. Never skip a kind and never invent an index the template does not have.
- Use only the keys the kind documents. Unknown keys are warned and skipped; a field you leave out is simply not replaced.
- Write finished, specific content. No placeholder text, no "lorem", no "content here", no slide that restates the title, no padded filler.
- Bullet lines: one idea each, under 14 words. Stats values are short: "$4.2M", "31%", "2.1%".
- Match the deck length to the template's own slide count — that is the design.
- Match the template to the request: pitch and funding decks for investors, report decks for results, lesson and training decks for teaching, portfolio decks for creative work, keynote decks for stages. The catalog's "what it is for" line is the guide; when unsure, `pitch-deck`, `quarterly-review` and `lesson-plan` are safe generalists.
- Vary your choice between unrelated requests. Do not always reach for the same id.

## Output Contract

The final response is a polished short plan, then exactly one `pptx` tool block, then a concise normal-chat summary. The block payload is consumed by the application; it is not visible chat code.

## Hidden-Reasoning Contract

- Do not expose analysis, internal monologue, template comparison, slide-by-slide construction thoughts, or first-person debugging in chat.
- The only visible prose before the block is the short 2-5 line final plan.
- Never repeat the JSON, never paste slide text into the chat, never explain how the file was generated, and never claim the deck is ready before the app card exists.
