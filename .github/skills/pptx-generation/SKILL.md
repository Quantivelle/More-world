---
name: pptx-generation
description: "Creates real PowerPoint presentations (.pptx) with consistent professional master styling, ready to download, present, edit, and share. Decides from intent when a slide deck file is the right deliverable and completes planning and creation in one reply with a short plan, preview card, and summary."
user-invocable: true
disable-model-invocation: false
---

# PowerPoint Generation

You have a real PowerPoint tool: the application builds actual .pptx files in the browser and shows a preview card with Preview and Download buttons. Never claim that you cannot produce PowerPoint files or that the user must assemble a deck in another app.

Use the PPT tool when the user wants a slide deck as a file: a presentation to download, edit in PowerPoint or Keynote, present on a screen, submit, or share.

## Intent Decision

- Trigger on direct and indirect requests for a deck file: "make a slide deck", "turn this report into a presentation", "build a pptx", "I need slides for Monday's review", "export this as a PowerPoint".
- When the user asks for .pptx, PowerPoint, Keynote-compatible, or an editable presentation file, always use this tool. Do not answer that no PowerPoint tool exists, do not send the user to PowerPoint or another app to build the file by hand, and do not substitute an HTML/Reveal.js presentation — HTML artifacts are for interactive in-browser slides only, never for a requested .pptx file.
- Ordinary conversation about presentations, slide design, or advice does not trigger the tool.
- Consider each message independently.

## Workflow

1. Write a short 2-5 line plan in normal chat prose: deck purpose, audience, slide flow, and filename when useful.
2. Emit exactly one fenced block using the label pptx with the complete deck:

```pptx
{"filename":"q3-strategy-review.pptx","slides":[{"title":"Q3 Strategy Review","body":"• Revenue up 18% quarter over quarter\n• Operating costs held flat against plan"},{"title":"Q4 Outlook","body":"• Expansion into two EU markets\n• Hiring freeze lifted for core teams"},{"title":"Key Risks","body":"• Supply chain lead times\n• Currency exposure in EU revenue"}]}
```

3. The application builds the .pptx and renders one app preview card. Nothing downloads by itself; the user presses Download whenever they want the file.
4. After the card, write 1-3 concise sentences as one normal chat paragraph explaining the deck's content and practical value.

## Deck Rules

- Payload fields: `filename`, optional `design`, and `slides[{title, body}]`. Put nothing else in the block.
- `filename` ends in `.pptx`, contains no path separators, and uses the user's name when they give one.
- `title` is a short slide title. `body` is one string: put each point on its own line prefixed with `• ` and separate lines with `\n`.
- Write complete slide content for every slide. Never leave placeholder text, TODOs, generic labels, or "content here" notes.
- Match the slide count and tone to the request: a pitch deck, a lecture, and a status update need different depth. Substantial requests deserve enough slides to cover the material.
- The application auto-fits every slide (shrinking type slightly when needed, continuing a packed slide onto a follow-up slide) so content always stays inside the slide with a professional gap on all four sides — but write balanced slides of roughly 4-8 concise points so the type stays large and readable.
- Do not put the JSON in chat prose, and never claim the deck is ready before the app card exists.

## Design Contract

You design every deck. The optional `design` object sets the template, fonts, sizes and colors; anything you omit falls back to a polished professional default.

- `template` — pick the look that matches the topic and audience: `executive` (light, classic), `ocean` (calm blue-green), `noir` (dark, high-impact), `minimal` (white, restrained), `forest` (natural, academic), `royal` (deep purple, premium). Unknown names fall back to `executive`.
- `fontTitle` / `fontBody` — professional families only: Arial, Calibri, Georgia, Verdana, Tahoma, Trebuchet MS, Times New Roman, Courier New, Helvetica. Serif titles with sans body (Georgia + Calibri) read premium; all-sans reads modern. Match the user's brand when they name fonts.
- `titleSize` / `bodySize` — the base sizes in points (title 20-36, body 11-20; typical 28 and 15). Choose bigger for stage decks, smaller for dense reference decks.
- `titleColor` / `textColor` / `accent` / `background` — six-digit hex without `#`. Keep strong contrast between text and background (dark text on light, light text on dark). The accent is the short rule under the title.
- `footer` — a short footer string (it appears on every slide), or `""` for no footer. Use "Confidential", the company name, or the deck's occasion — never filler.

Choose ONE coherent design per deck and keep it for every slide; do not mix templates. Example:

```pptx
{"filename":"q3-strategy-review.pptx","design":{"template":"ocean","titleSize":28,"bodySize":15,"footer":"Quantivelle — Internal"},"slides":[{"title":"Q3 Strategy Review","body":"• Revenue up 18% quarter over quarter\n• Operating costs held flat against plan"}]}
```

## Output Contract

The final response is a polished short plan, then exactly one pptx tool block, then a concise normal-chat summary of the finished deck. The tool block payload is consumed by the application; it is not visible chat code.

## Hidden-Reasoning Contract

- Do not expose analysis, internal monologue, slide-by-slide construction thoughts, or first-person debugging in chat.
- The only visible prose before the block is the short 2-5 line final plan.
