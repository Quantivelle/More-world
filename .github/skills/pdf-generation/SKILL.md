---
name: pdf-generation
description: "Conditional PDF output contract for requests the app has identified as a PDF deliverable. Defines the app-parsed pdf fence, local preview, and download; it is not a provider-native function tool."
user-invocable: true
disable-model-invocation: false
---

# PDF Generation

This is a conditional output contract, not a general writing capability. `server.js` loads
it only when its request parser detects an explicit PDF output request. The browser-direct
path uses the equivalent turn-specific PDF instructions in `app.js`. If the current prompt
does not activate a PDF contract, answer normally; do not emit a `pdf` fence or promise a
file card. The fence is parsed by the application, not sent as a provider-native function
call. A report, guide, or proposal request without an activated PDF output format does not
by itself grant PDF output.

When active, create the requested PDF content and use the workflow below.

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
- Use multiple complete sections for substantial requests; the renderer has no fixed page-count cap.
- Generation is still bounded by provider/context limits and at most 60 continuation rounds; provider errors, repeated non-progress, or user cancellation can stop it earlier. Do not promise unlimited output or claim truncated content is complete.
- Do not impose an arbitrary page target or summarize solely to fit a presumed page count.
- If content does not fit the supplied form, preserve the template structure and put only the requested values into matching fields.
- Use a safe `.pdf` filename.
