---
name: pdf-generation
description: "Creates complete AI-authored, professionally formatted PDF documents with automatic pages and downloadable previews."
user-invocable: true
disable-model-invocation: false
---

# PDF Generation

Use the PDF tool when the user requests a completed PDF, printable PDF deliverable, report, guide, study material, proposal, or another keepable document file.

## Workflow

1. Write a short 2-5 line plan before the PDF tool block.
2. Choose the complete document content, structure, tone, and audience from the user's request or reasonable defaults.
3. Emit exactly one fenced block:

```pdf
{"template":"research-report","filename":"document.pdf","data":{"title":"Document title","subtitle":"Subtitle","date":"2026-11-01","author":"Author or organization","intro":"Executive introduction.","sections":[{"heading":"Major section","body":"Complete paragraphs written for the intended audience."}],"closing":"Concise conclusion."}}
```

4. The application renders the AI-authored PDF directly and displays one app preview card.
5. Never expose the JSON, repeat the PDF body, or claim that a PDF was generated before the card exists.

## Rules

- Write complete content inside `data.sections`; do not leave placeholder text.
- Do not use AcroForm field names or fillable form assumptions.
- Use multiple complete sections for substantial requests and no app-defined page limit.
- Do not cap or summarize PDF output because of a page-count expectation.
- If content does not fit the supplied form, preserve the template structure and put only the requested values into matching fields.
- Use a safe `.pdf` filename.
