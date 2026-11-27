# OpenChat — progress and known gaps

**Last updated:** 2026-11-27

**Scope:** current app status, baseline audit and simple-attachment rollback.

## Current status

The current checkout is a working, browser-first OpenChat app with a large implemented feature set and regression tests. This file records features present in source; it does not imply live-provider, cross-browser, or production deployment validation.

## Completed features present in the code

- **Chat and providers:** multi-chat UI, streaming responses, stop/edit/regenerate, provider model catalogs, Auto/manual model selection, free-model filtering, and compatible fallback across OpenRouter, Groq, and Gemini. Browser keys are stored locally and sent directly to their providers.
- **Persistence and customization:** IndexedDB-backed state/history, compatibility migration from older localStorage state, local chat exports, settings, appearance themes, keyboard shortcuts, command palette, and incognito mode.
- **Projects:** project instructions, local reference files, project chats isolated from the main chat list, and project context included with requests.
- **File workflows:** chat uploads use the existing local extraction registry and send raw text in context. Project-file extraction remains unchanged. No retrieval, embeddings, classifier, map/reduce or file-agent engine remains.
- **Generated output:** browser-side DOCX from template catalogs, PDF generation, and validated semantic PPTX slides converted to editable PowerPoint on demand; previews, download cards, and HTML artifact previews.
- **Personal productivity:** on-device memory, task/reminder list, project workspaces and voice/microphone support.
- **Server and safety:** allowlisted static serving with path/traversal checks, retained legacy server API routes, parser/semantic validation, and automated tests for document, PPTX, project, extraction, provider and attachment behavior.

## Baseline audit (before rollback)

1. Scanned the tracked repository structure, package scripts, main app/server modules, client/provider and RAG/extraction modules, existing docs, and test inventory.
2. Added `AGENTS.md`, `ARCHITECTURE.md`, and this `PROGRESS.md` at the repository root. These are now the required pre-code reading and maintenance references.
3. **Security cleanup during the scan:** removed a credential-like hard-coded value from the tracked Windows Aider launcher and changed it to require `GEMINI_API_KEY` from the process environment. This does not remove the old value from Git history; revoke/rotate it in the provider console. No history rewrite was performed.

## Baseline verification

- `npm ci` — completed successfully using the lockfile. npm reported **2 dependency advisories (1 moderate, 1 high)**; automatic dependency upgrades were not applied.
- `npm run test:all` — **PASS** after dependencies were installed. This runs `npm run check`, project integration tests, and the RAG/client test suite. It verifies mocked/unit/integration flows, not real provider credentials, provider CORS, or live model quality.
- There is no `build`, `lint`, or TypeScript/type-check script in the current `package.json`. `npm run check` is the available syntax/regression gate. The test run emitted a non-fatal mocked-origin PDF catalog URL parse warning; the command still exited successfully.

## Known gaps and constraints

- The repository has no dedicated user-profile modal; the UI uses a shared sheet/dialog pattern.
- Browser-only mode intentionally disables the retained server web-search/tools path. Do not present web search as available in the current browser client.
- Browser provider keys are stored in `localStorage`, which is not encryption. Browser storage may be evicted; there is no cross-device sync.
- Extraction retains existing device/output limits. Total context checking uses an estimate, not a model-specific tokenizer. OCR still needs its existing first-use network downloads and consent. Older raw-only/staged messages may need files reattached; history is retained, not silently deleted.
- No live-provider, billing, real-browser CORS, large-device-memory, or PowerPoint-viewer validation was run in this environment.
- Several existing source files exceed the new 200-line limit by a wide margin, particularly `app.js`, `server.js`, `websearch.js`, and `webdecide.js`. Avoid expanding them; splitting the legacy monolith is separate planned work and should be done in small approved steps.
- npm reported two dependency advisories during install; review with `npm audit` and update dependencies in a separate scoped task.
- The previously embedded launcher credential may remain reachable in Git history. Rotation/revocation is still required even though the working-tree copy has been removed.

## Future task log template

For each completed task, record:

```text
### YYYY-MM-DD — <short task name>
- Changed: <files/features>
- Preserved: <existing behavior protected>
- Verification: <commands and exact outcome>
- Follow-up/known limits: <items or “none”>
```

### 2026-11-27 — Roll back RAG, map/reduce and file-agent loops

- Changed: deleted `js/rag-*.js`, `js/file-agent.js`, their obsolete tests and
  vendored Transformers/ONNX assets. Shared SSE/Gemini helpers now live in
  `js/stream.js` without batch-completion logic; DONE cancels an open socket.
- Changed: `app.js` now extracts on upload with the existing extraction tools,
  waits only for extraction, appends `[Attached File: name]\n<text>` to the user
  message and makes a normal streaming request. Simplified the base prompt;
  removed retrieval status/progress UI and Agent Logs. Oversized context uses
  the exact requested error. Reported extraction truncation is not silently sent.
  Ordinary replies do not auto-continue; existing explicit document generation
  retains bounded continuations. Browser chat no longer schedules memory reflection
  completion calls after settling. Existing title/task behavior is otherwise retained.
- Changed: `js/client-runtime.js` only loses pipeline-specific request overrides
  and buffered extraction/agent retries; its keys, onboarding, model selection,
  catalog, bounded provider fallback and IndexedDB state implementation remain.
  Removed obsolete synthesis/extraction flags in `server.js`; updated static
  asset routes, `sw.js`, CSS, scripts and project test prompt matching.
- Preserved: PDF/DOCX/CSV/OCR adapters unchanged; provider onboarding and key
  storage unchanged; historical `openchat-rag` IndexedDB name/schema/state retained
  to avoid orphaning history; manual/Auto model choice and provider fallback retained.
- Documentation: updated README, attachment/provider docs, third-party notices,
  ARCHITECTURE and AGENTS. Reviewed all root guides. The main app/server remain
  oversized legacy files but shrink in this change; the new stream test is <200 lines.
- Verification: `npm ci` PASS (2 advisories: 1 moderate, 1 high; existing deprecation
  warnings). Initial client run lacked jsdom; installed locked dependencies and reran.
  Initial full run exposed the old TOOL SCOPE prompt assertion; corrected it to the
  new basic prompt. `npm run check` PASS; `npm run test:all` PASS: document 97,
  PPTX 281, extraction 89, static routes 103 checks, projects zero failures,
  client/provider/stream suite 17/17. `npm run test:client` also passed during work.
  The project suite emits its non-fatal mocked-origin PDF catalog URL warning.
  No build/lint/type-check scripts exist. `git diff --check` PASS.
- Coverage: real small PDF upload/extraction → raw text → mocked OR/Groq failures
  → Gemini reply; exact context-limit error with zero model calls; attachment/history
  reload followed by manual Gemini selection; unchanged onboarding/history/model
  tests; DONE socket cancellation and stream error propagation without retry loops.
- Limits: no live API keys, real-browser CORS or live-model answer validation.
  Existing extraction caps still apply. Old unused retrieval stores are not read or
  deleted. Browser OCR may still download its own required assets (not embeddings).
