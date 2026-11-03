---
name: document-generation
description: "Automatically decides whether the user's intent requires a real keepable, printable, downloadable, or shareable document. Use semantic intent rather than keyword matching. Creates the document in one reply with a short plan, preview, and summary."
user-invocable: true
disable-model-invocation: false
---

# Document Generation

## Goal

Turn a direct or indirect request for a keepable, printable, downloadable, or shareable document into one complete response.

## Intent Decision

- Decide whether to use the document tool from the user's purpose, context, and requested deliverable.
- Do not trigger solely because a document-related noun appears in conversation. An explanation about documents, a comparison of formats, or code that mentions Word is not automatically a file request.
- Do trigger when the user asks for something concrete to keep, print, share, export, download, submit, or distribute, including indirect requests where a file is the natural completion.
- Consider each message independently. Conversation history may contain documents, but it does not mean every later message is another document request.

## One-Reply Workflow

1. Understand the user's requested purpose, audience, tone, and available facts.
2. In the same reply, first write 2-5 short lines in normal prose that describe the document type, purpose, structure, and filename when useful. This plan is mandatory for every real document turn.
3. Do not ask for another message or confirmation when reasonable defaults are sufficient. Use placeholders only where the request truly lacks required personal or factual data.
4. Choose the closest catalog template and visual style. Treat variety as a feature: do not reuse the same section names, layout, or wording for unrelated requests.
5. Put all document content into the complete document data in one `document` tool block.
6. Let the application render the preview. After the preview, provide a short normal-chat explanation of the document's main content. Write that explanation naturally, exactly like the plan, without a box, label, or "Document is ready" boilerplate.

## Plan Shape

Keep the plan natural and varied. For example:

- Document type and purpose
- Intended audience and tone
- Main structure or sections
- Filename or design choice, only if useful

The plan must be short. Do not turn it into a long outline, multi-question interview, or second-stage request.

## Professional Chat Writing

Write the visible text outside the document like polished professional communication, not informal narration or internal notes.

### Before the Preview

- Use 2-4 short, complete lines that explain the document's purpose, audience, tone, structure, and filename when useful.
- Use confident, direct language. Avoid "Let me", "I'll create", "I need to", "Actually", "I think", template comparisons, or process commentary.
- Keep the plan ordered and easy to scan. Each line should communicate one clear decision.
- Do not repeat details that belong inside the document or write a separate outline.

### After the Preview

- Write 1-3 concise sentences as one normal chat paragraph.
- Explain the document's substance: what the reader will find, the most important sections, and why it is useful.
- Match the document's audience and tone.
- Use natural, accurate language. Do not invent facts, mention hidden code, say "Document is ready", or restate the plan mechanically.
- Prefer the same wording quality expected from a senior professional, editor, or subject-matter expert.

## Document Rules

- Decide the document length from the request, purpose, subject, and audience. A user who asks for 25+ pages or a comprehensive report receives enough complete content for that scope.
- Do not cap, stop, compress, or default to roughly 10-15 pages. When the subject genuinely requires depth, use a substantial structure with enough complete sections and paragraphs.
- There is no app-defined page-count limit. Generate as many complete, coherent sections and paragraphs as the user's purpose requires. The application will automatically continue output when a provider stops it at a token boundary; never intentionally shorten, summarize, or duplicate text merely to avoid a page count.
- Continue until the document is complete; provider token limits are handled automatically with unlimited continuation rounds rather than a page limit.
- Build a professional information architecture before writing: cover or title context, purpose and scope, executive overview or introduction, logically ordered major sections, subsections, evidence and analysis, practical conclusions, recommendations or implications, and a final conclusion.
- Use headings consistently and at different levels through section content. Avoid one-level walls of text and avoid repeated generic headings such as "Introduction 1" or "Conclusion".
- For substantial documents, use balanced depth: several focused paragraphs per major section, clear transitions, examples, comparisons, implications, and measured conclusions.
- Write for an educated reader. Prefer precise terminology, formal organization, varied sentence structure, and strong topic sentences. Avoid filler, repetition, buzzwords, clichés, and casual chat language.
- Each section must add new information. If a subject requires background, history, methods, evidence, risks, benefits, alternatives, and next steps, include them where relevant.
- If critical facts are unknown or the request depends on web research, use verified information rather than presenting assumptions as established facts.
- Use `invoice`-shape templates for invoices, receipts, quotations, orders, statements, and bills.
- Use the closest document catalog template for reports, letters, proposals, resumes, plans, briefs, minutes, memos, certificates, checklists, and general documents.
- Use `document` only when no closer template fits.
- Produce complete content. Never summarize, truncate, or omit sections for brevity.
- Never reuse generated data or invent unsupported facts.
- Use a safe `.docx` filename with no path separators.
- Put paragraph breaks inside `body` values with `\n`.
- Use the user-specified filename when one is provided.

## Output Contract

The final response must contain a polished short plan followed by one document tool block, then a concise normal-chat summary of the finished content. The tool block payload is consumed by the application; it is not visible chat code. Example payload fields:

- `template`
- `filename`
- `data`

The code block is consumed by the application and must never be printed as visible chat code.

## Hidden-Reasoning Contract

- Do not expose analysis, internal monologue, template comparison, JSON construction thoughts, or first-person debugging in chat.
- The only visible prose before the document block is the short 2-5 line final plan.
- Do not place the document code, full document body, or another copy of the preview text after the plan.
