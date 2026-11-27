# AGENTS.md — working rules for OpenChat

## Read first and keep current

Before writing or editing code, read **all three** root project guides:

1. `AGENTS.md` — engineering rules and workflow.
2. `ARCHITECTURE.md` — current stack, file map, and runtime boundaries.
3. `PROGRESS.md` — completed work, verification, and known gaps.

Then inspect the relevant implementation, tests, and feature documentation. Treat the current source as authoritative when older notes disagree. In particular, `docs/client-providers.md` describes the current browser-owned provider path, and the final “Agentic file tools (current raw-upload path)” section of `docs/browser-rag.md` supersedes earlier notes about automatic staging for new chat uploads.

At the end of **every completed task**, update `PROGRESS.md` with the outcome and verification, and review all three guides. Update `ARCHITECTURE.md` when the file map, stack, data flow, or shipped features change; update this file when durable engineering rules change. Never leave known stale information in the guides or make artificial no-op edits.

## Scope and preservation

- Make the smallest change that completes the requested task. Do not combine unrelated cleanup, redesign, or refactoring with a feature change.
- Preserve existing behavior unless the user explicitly asks to change it. Trace callers, state/persistence paths, and existing regression tests before changing shared code.
- Keep one task to one responsibility. If a request bundles unrelated work, ask the user to split it or handle only the specifically approved item.
- For a read-only/Architect Mode request, inspect and propose a file-by-file plan only. Do not edit files until the user explicitly approves implementation. After approval, execute only the approved step(s).
- Do not switch, rename, create, or push another branch. Do not commit or push unless asked.

## Strict engineering constraints

### 200-Line Rule

> No single component or logic file may exceed 200 lines. If a file grows larger, split it into smaller sub-components.

### Separation of Concerns

> Keep UI styling, business logic/calculations, and API/database calls in separate files.

### Single-Responsibility Prompts

Use narrowly scoped requests rather than broad “polish everything” tasks. For example:

1. “Fix mobile padding on Header.jsx only.”
2. “Add hover transitions to buttons in Hero.jsx only.”
3. “Check Footer.jsx for overflow on 375px screens.”

Those names are examples from another style of app; in OpenChat, substitute the actual files and one specific responsibility. Do not introduce React/JSX solely to match the examples.

**Existing baseline warning:** this repository predates these rules and already has oversized files, notably `app.js` (11,218 lines), `server.js` (1,322), `websearch.js` (1,261), and `webdecide.js` (1,075) at the 2026-11-27 audit. Do not make these files larger by default. For new code, use small responsibility-focused modules (≤200 lines). When an existing oversized file must change, keep the patch narrow and extract the new responsibility into a small module where practical; do not launch an unrelated mass refactor. Record any remaining size debt in `PROGRESS.md`.

## Verification after code edits

> After every code edit, run the build command and linter in the terminal to verify there are zero syntax or type errors.

This repository currently has **no `build`, `lint`, or type-check script** and no TypeScript configuration. Do not claim those checks ran. Use the closest existing checks after each code-editing change:

- `npm run check` — syntax checks plus the root document, PPTX, extraction, and static-route regression suites.
- `npm run test:all` — `check`, project integration tests, and the RAG/client test suite.
- Run the narrowest relevant test as well when one exists (for example `npm run test:projects`, `npm run test:pptx`, or `npm run test:extract`).

If dependencies are absent, say so; `npm ci` installs the lockfile-defined development dependencies. Report exact commands and outcomes, including any non-fatal warnings. Documentation-only edits do not require a code build, but still run `git diff --check` before finishing.

## Bug reports: investigate before editing

When a bug is reported, first use the Rubber Duck workflow. Use this exact prompt (replace only the bracketed placeholders):

> The [feature] is broken when I [action]. Do NOT edit any files yet. Trace the code path, add console.log statements if needed, explain the exact root cause of the bug, and propose a minimal fix.

Do not edit until the cause and minimal fix have been explained and the user approves the fix. Add or update a regression test for the reported behavior when practical.

## Browser and network evidence

Always ask for or copy the **exact** browser console error or Network-panel failure into the chat; do not accept “it doesn't work” as the only evidence. Preserve the exact URL/path, HTTP status, response text, and relevant console stack (redact credentials and personal data). Do not invent a browser error or claim to have inspected a browser when no browser evidence was supplied.

## Security

- Never put API keys, tokens, passwords, or private user data in source, docs, test output, or chat. Use environment variables for local launch scripts and keep secret files out of Git.
- If a committed credential is discovered, do not echo it. Remove the literal from the working tree when a minimal safe change is clear, advise the user to revoke/rotate it, and explain that a normal commit does not erase Git history. Do not rewrite history without explicit approval.
- Provider keys stored by this app in browser `localStorage` are not encrypted. Do not describe them as encrypted or server-private.

## Copy/paste workflow prompts

### Architect Mode (read-only)

> I want to add a user profile modal. Read ARCHITECTURE.md, check the existing modal components, and write a step-by-step plan of which files you will create or edit. Do not write any code yet.

Review the proposed files and risks. If safe, approve one step at a time with:

> Approved. Execute step 1.

### If context is being forgotten

> Stop before editing. Re-read AGENTS.md, ARCHITECTURE.md, and PROGRESS.md. Summarize the current task, the non-negotiable constraints, the existing behavior that must remain unchanged, the files in scope, and the required tests. Do not guess or make changes until that summary is correct.

### If an existing feature may be broken

Use the exact Rubber Duck prompt above. Include the exact browser console/Network error if the issue is visible in the browser. Require a root-cause explanation and a minimal fix before approving edits.

### If more work gets bundled into the task

> Handle only this one task: [single change] in [specific file(s)]. Do not polish, refactor, or change unrelated features. Preserve [existing behavior]. If another file or a broader change is required, stop and propose the smallest plan before editing. After the edit, run the available checks and report the exact results.
