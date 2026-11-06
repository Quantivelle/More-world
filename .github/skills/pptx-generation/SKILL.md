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
2. Emit exactly one fenced block using the label pptx with the complete deck as designer JSON (see below).
3. The application builds the .pptx and renders one app preview card. Nothing downloads by itself; the user presses Download whenever they want the file.
4. After the card, write 1-3 concise sentences as one normal chat paragraph explaining the deck's content and practical value.

## Deck payload — the designer JSON

The block contains one JSON object in exactly this shape and nothing else:

```pptx
{"design":{"headingFont":"Georgia","bodyFont":"Arial","colors":{"bg":"FFFFFF","ink":"1A1A2E","muted":"6B7280","accent":"E94560","accent2":"0F3460"}},"slides":[{"layout":"title","title":"Q1 Review","subtitle":"Acme Corp"},{"layout":"bullets","title":"Highlights","body":"• Revenue +18%\n• Costs flat"},{"layout":"closing","title":"Thank You","subtitle":"Questions welcome"}]}
```

- Top-level keys are exactly `design` and `slides`. If the user names the file, add top-level `"filename":"name.pptx"` (ends in .pptx, no path separators); otherwise omit it — the app derives the name from the title slide.
- Write complete slide content for every slide. Never leave placeholder text, TODOs, generic labels, or "content here" notes.
- Match the slide count and tone to the request: a pitch deck, a lecture, and a status update need different depth. Substantial requests deserve enough slides to cover the material.
- Output valid JSON only inside the block. Do not put the JSON in chat prose, and never claim the deck is ready before the app card exists.

## Design rules

Choose fonts and colors to match the topic's tone.

- `design.headingFont` — one of: Georgia, Arial, Calibri, Cambria, Garamond, Segoe UI, Trebuchet MS.
- `design.bodyFont` — one of: Arial, Calibri, Verdana, Segoe UI, Helvetica, Trebuchet MS.
- `design.colors` — `bg`, `ink`, `muted`, `accent`, `accent2`, each a 6-digit hex without `#`.
- Corporate/finance → Georgia or Cambria headings, navy/charcoal palette, restrained accent. Tech/startup → Segoe UI, near-black ink, one vivid accent. Academic → Georgia/Garamond, muted earth tones. Creative/consumer → warmer accents, higher saturation. Health/wellness → soft greens and blues.
- Always keep ink↔bg contrast high (dark ink on light bg, or light ink on dark bg).
- Never use pure black (#000000) or pure white text on mid-tones.

## Slide rules

- Use these layouts only: title, section, bullets, two-col, text-image, quote, stats, comparison, timeline, table, image-full, closing.
- First slide is always "title". Last slide is always "closing".
- Insert "section" dividers when the deck exceeds 8 content slides.
- Use "stats" only when you have exactly 3 numeric KPIs. Use "comparison" only for exactly 2 sides. Use "timeline" only for 4 milestones.
- Use "quote" at most once per deck. Use "image-full" at most once.
- Vary layouts — never use "bullets" for more than 3 consecutive slides.
- Fill every placeholder key that the chosen layout requires (table below). Omit keys that layout does not use.
- Maximum 6 bullet points per slide, each under 14 words.

## Layout placeholder keys

| layout | required placeholder keys |
| --- | --- |
| title | title, subtitle |
| section | title |
| bullets | title, body |
| two-col | title, left, right |
| text-image | title, body, image |
| quote | quote, author |
| stats | title, s1label, s1value, s2label, s2value, s3label, s3value |
| comparison | title, leftHead, rightHead, leftBody, rightBody |
| timeline | title, n1, n2, n3, n4 |
| table | title, body |
| image-full | title, caption |
| closing | title, subtitle |

Every value is a string. `body`, `left`, `right`, `leftBody`, `rightBody` may hold several lines separated by `\n` (bullet lines start with `• `). `image` names the picture the slide needs (the placeholder marks where it belongs). The app warns and continues if a key is missing — but always fill them.

## Example

```pptx
{"design":{"headingFont":"Georgia","bodyFont":"Arial","colors":{"bg":"FFFFFF","ink":"1A1A2E","muted":"6B7280","accent":"E94560","accent2":"0F3460"}},"slides":[{"layout":"title","title":"Q3 Strategy Review","subtitle":"Acme Corp — November 2026"},{"layout":"bullets","title":"Highlights","body":"• Revenue up 18% quarter over quarter\n• Operating costs held flat against plan\n• Two EU markets opened on schedule"},{"layout":"stats","title":"Key Numbers","s1label":"Revenue","s1value":"$4.2M","s2label":"Margin","s2value":"31%","s3label":"Churn","s3value":"2.1%"},{"layout":"comparison","title":"Build vs. partner","leftHead":"Build in-house","rightHead":"Partner","leftBody":"• Full control of the stack\n• Slower time to market\n• Ongoing hiring cost","rightBody":"• Faster launch\n• Shared roadmap\n• Predictable pricing"},{"layout":"closing","title":"Thank You","subtitle":"Questions welcome"}]}
```

## Output Contract

The final response is a polished short plan, then exactly one pptx tool block, then a concise normal-chat summary of the finished deck. The tool block payload is consumed by the application; it is not visible chat code.

## Hidden-Reasoning Contract

- Do not expose analysis, internal monologue, slide-by-slide construction thoughts, or first-person debugging in chat.
- The only visible prose before the block is the short 2-5 line final plan.
