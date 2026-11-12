---
name: pptx-generation
description: "Creates editable PowerPoint presentations from validated JSON slide data and application-owned layouts. The browser converts the slides into native PowerPoint shapes on demand."
user-invocable: true
disable-model-invocation: false
---

# PowerPoint Generation

When a user asks for a presentation file, write slide **data**, not HTML.
The application validates your JSON, renders each slide from its own layouts
and themes, and converts the slides to native, editable PowerPoint shapes on
Download. Never substitute an HTML artifact or a Markdown outline for a
requested `.pptx` file. Ordinary conversation about slide design does not
require a file.

## One-reply workflow

1. Write a concise 2–4 line plan including `Theme: <name>` and the filename.
2. Emit exactly one fenced block labelled `pptx` with the JSON described
   below. Use valid JSON: double-quoted keys and strings, escaped quotes and
   backslashes, and no comments, trailing commas or single-quoted strings.
3. Follow the block with 1–3 concise sentences about the content. Do not
   claim the file is ready before the application displays its card.

```pptx
{"version":1,"filename":"clean-energy.pptx","theme":"Nature","slides":[{"layout":"cover","title":"Clean Energy","subtitle":"A practical overview"},{"layout":"three-card","title":"Priorities","cards":[{"heading":"Generate","body":"Expand renewable power."},{"heading":"Store","body":"Balance supply and demand."},{"heading":"Connect","body":"Modernize the grid."}]}]}
```

The top-level object has exactly four required keys: `version` is the number
`1`; `filename` is nonempty text of at most 100 characters (use `.pptx`);
`theme` is one of **Midnight, Obsidian, Ocean, Crimson, Minimal, Vintage,
Pastel, Corporate, Nature, Slate**; and `slides` is an array of 1–50 slide
objects. No other keys are accepted. The application supplies all colours,
fonts and layouts. It never accepts model-supplied HTML, CSS or custom styles
for a new deck.

## Layouts and validation limits

Every slide needs a `layout` and exactly the fields listed below. All text
fields must be nonempty single-line strings, without control characters.
Limits are **characters / whitespace-separated words**, with characters
counted as Unicode code points. Array sizes are enforced; do not add keys.

| `layout` | Required fields |
| --- | --- |
| `cover` | `title` 44/8; `subtitle` 90/15 |
| `agenda` | `title` 36/6; `items` 1–4 strings, each 64/10 |
| `section` | `number` 8/2 (a string like `"02"`); `title` 40/8 |
| `two-column` | `title` 36/6; exactly 2 `columns`, each `{heading, body}` with heading 30/5 and body 140/15 |
| `three-card` | `title` 36/6; exactly 3 `cards`, each `{heading, body}` with heading 28/5 and body 40/8 |
| `stat` | `value` 12/2 (a string, preserving units like `"73%"`); `description` 90/15 |
| `quote` | `quote` 140/15; `author` 50/8 |
| `timeline` | `title` 36/6; exactly 3 `events`, each `{heading, body}` with heading 28/5 and body 100/15 |
| `qa` | `title` 16/3 (for example `"Q&A"`); `prompt` 90/15 |
| `closing` | `title` 40/8; `message` 90/15 |

Keep three-card headings and bodies especially short: each should fit on one
line. Use plain text, not Markdown or LaTeX. Match the requested slide count
when it fits the 1–50 limit; vary the layouts and keep each slide focused.
Preserve facts, units, percentages and complete meaning. Use a statistic or
quote only when appropriate and accurate. Shorten the copy yourself rather
than relying on the app to truncate or repair it. If the requested content
cannot fit the limits, explain the limitation instead of emitting invalid
data.

## How it works

`PPT_TOOL_DOC` is included in the system prompt. `extractPptxOps()` strictly
parses the fenced JSON, then `validatePptxData()` checks the version,
fields, counts, theme and content limits. Invalid or incomplete JSON, invalid
slide data, extra fields and model-authored HTML result in a visible error;
they do not create a presentation card. The application escapes all slide
text and generates the ten layouts in code. It checks browser layout for
obvious clipping and reports an error instead of silently cutting text. It
stores the resulting markup with the message, shows the Preview/Download
card, and converts only on Download with `dom-to-pptx` in the browser.
Existing saved HTML decks remain previewable and downloadable.

Fonts are not embedded in the PPTX, so viewers may substitute unavailable
faces. The application limits content and uses fixed layouts, but these cannot
guarantee perfect fitting in every language, font or PowerPoint viewer. No
PPTX bytes are uploaded to the server.
