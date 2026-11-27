---
name: pptx-generation
description: "Conditional PowerPoint/PPTX output contract for requests the app has identified as a presentation file. Defines the semantic-HTML pptx fence and browser-side editable export; not a provider-native function tool."
user-invocable: true
disable-model-invocation: false
---

# PowerPoint Generation

When the user explicitly requests a PowerPoint/presentation/slide-deck file and
this contract is active, emit semantic slide HTML inside one `pptx` fence. The
fence is an app-parsed text protocol, not a provider-native function call. The
application validates the markup, supplies layout and typography, and converts
the slides to editable PowerPoint shapes only when the user chooses Download.
Do not substitute an HTML artifact or Markdown outline for a requested `.pptx`.
Ordinary discussion about slide design does not require a file.

`server.js` loads this skill only when its request parser detects a PowerPoint,
PPTX, presentation, slide-deck, or slides output format. The browser-direct path
does not receive workspace skills; it uses the equivalent turn-specific
`PPT_TOOL_DOC` from `js/system-prompt-contracts.js`.

## One-reply workflow

1. Write a concise 2–4 line plan including `Theme: <name>`.
2. Emit exactly one `pptx` fence containing valid JSON with exactly the two
   keys `filename` and `html`. The `html` string contains all slide roots,
   concatenated in order. Use double-quoted JSON strings and escape quotes,
   backslashes and newlines correctly; no comments or trailing commas.
3. Follow the block with 1–3 concise sentences explaining the slides. Do not
   claim the file is ready before the application displays its card.

```pptx
{"filename":"clean-energy.pptx","html":"<div class='slide center' style='background:#F0FDF4;color:#14532D;'><h1 style='color:#16A34A;'>Clean Energy</h1><p>A practical overview</p></div>"}
```

Choose one theme and use its background, text and accent consistently:

| Theme | Background | Text | Accent |
| --- | --- | --- | --- |
| Midnight | `#111827` | `#F9FAFB` | `#3B82F6` |
| Obsidian | `#000000` | `#FFFFFF` | `#FBBF24` |
| Ocean | `#0F172A` | `#E2E8F0` | `#0EA5E9` |
| Crimson | `#2A0A0A` | `#FEF2F2` | `#EF4444` |
| Minimal | `#FFFFFF` | `#111827` | `#6366F1` |
| Vintage | `#FDF6E3` | `#334155` | `#D97706` |
| Pastel | `#FDF2F8` | `#4C0519` | `#EC4899` |
| Corporate | `#F3F4F6` | `#111827` | `#0284C7` |
| Nature | `#F0FDF4` | `#14532D` | `#16A34A` |
| Slate | `#1E293B` | `#F1F5F9` | `#10B981` |

## Semantic layouts

Every slide is a separate `<div class='slide'>` with its theme background and
text colour; add `center` to centered slides. The snippets show structure:
apply the selected root colours to each slide. The app supplies all sizing,
spacing, typography and layout CSS.

1. **Cover:** `<div class='slide center'><h1>Title</h1><p>Subtitle</p></div>`
2. **Agenda:** `<div class='slide'><h2>Title</h2><div class='cards'><div class='card'><h3>1. Item</h3></div><div class='card'><h3>2. Item</h3></div></div></div>`
3. **Section:** `<div class='slide center'><span class='huge'>02</span><h1>Section</h1></div>`
4. **Two-column:** `<div class='slide'><h2>Title</h2><div class='row'><div class='col'><h3>Left</h3><p>Body</p></div><div class='col'><h3>Right</h3><p>Body</p></div></div></div>`
5. **Three-card:** `<div class='slide'><h2>Title</h2><div class='cards'><div class='card'><h3>Card 1</h3><p>Body</p></div><div class='card'><h3>Card 2</h3><p>Body</p></div><div class='card'><h3>Card 3</h3><p>Body</p></div></div></div>`
6. **Stats:** `<div class='slide center'><span class='hero-number'>73%</span><p>Sentence</p></div>`
7. **Quote:** `<div class='slide center'><p class='quote'>Quote</p><p>— Author</p></div>`
8. **Timeline:** `<div class='slide'><h2>Title</h2><div class='timeline'><div style='border-top-color: YOUR_ACCENT;'><h4>Event 1</h4><p>Body</p></div><div style='border-top-color: YOUR_ACCENT;'><h4>Event 2</h4><p>Body</p></div></div></div>`
9. **Q&A:** `<div class='slide center'><span class='huge'>Q&amp;A</span><p>Prompt</p></div>`
10. **Closing:** `<div class='slide center'><h1>Title</h1><p>Message</p></div>`

Use the exact requested number of slides (1–50); count the roots before
sending. Choose appropriate layouts, not necessarily all ten. For a standard
six-slide deck without a specified order, use cover, agenda, section,
two-column, three-card and closing. Keep content concise and complete; retain
facts, units and percentages and use statistics or quotations only when
appropriate and accurate.

Use only `div`, `h1`, `h2`, `h3`, `h4`, `p`, `span`, `ul`, `ol`, `li` and the
classes `slide`, `center`, `row`, `col`, `cards`, `card`, `timeline`,
`hero-number`, `huge`, `quote`. Do not nest slide roots. A row has exactly two
columns, a cards group 1–4 cards and a timeline 2–4 events. Escape HTML text
such as `&` and `<`.

The only inline styles are six-digit hex colours from the selected theme:
`background` / `color` on slide roots, `color` on `h1`/`h2`/`h3`, and
`border-top-color` on timeline event divs. Never write sizing, positioning,
fonts or other CSS. No scripts, stylesheets, external assets, links, Markdown
(`##`, `**`) or LaTeX. Paragraphs are at most 15 words; do not repeat a
heading as its paragraph. Keep cards short enough to fit. If the requested
content cannot fit, explain the limitation instead of dropping slides or
facts.

## How it works

When active, the browser runtime includes the concise `PPT_TOOL_DOC` from
`js/system-prompt-contracts.js`; the legacy server runtime loads this workspace
skill conditionally. `extractPptxOps()` strictly parses the fenced JSON;
`validateSemanticPptxData()` and
`validateSemanticPptx()` check the fields, inert HTML structure, allowed
classes/styles, colours and limits. Invalid or incomplete JSON and unsafe or
invalid markup produce a visible error, not a partial card. The application
checks browser layout for obvious clipping and stores a validated HTML
snapshot with a `semantic-html-v1` format marker. Both Preview and Download
sanitize the snapshot and apply the same scoped CSS; `dom-to-pptx` converts it
only on Download. Existing saved `slide-data-v1` and legacy HTML decks remain
previewable and downloadable using their original styles.

Fonts are not embedded in the PPTX, so viewers may substitute unavailable
faces. Browser fit checks cannot guarantee perfect layout in every language,
font or PowerPoint viewer. No PPTX bytes are uploaded to the server.
