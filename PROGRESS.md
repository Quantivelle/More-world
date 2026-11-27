# OpenChat — progress and known gaps

**Last updated:** 2026-11-27

**Scope:** baseline scan of the current working tree and creation of the root agent/architecture/progress guides.

## Current status

The current checkout is a working, browser-first OpenChat app with a large implemented feature set and regression tests. Browser-direct web search is conditionally available through the same-origin local search service, and Settings includes Data Management controls. This file records features present in source; it does not imply live-provider, cross-browser, or production deployment validation.

## Completed features present in the code

- **Chat and providers:** multi-chat UI, streaming responses, stop/edit/regenerate, provider model catalogs, Auto/manual model selection, free-model filtering, and compatible fallback across OpenRouter, Groq, and Gemini. Browser keys are stored locally and sent directly to their providers; optional browser `web_search` is gated by the Web setting, local service availability, and a per-request decision.
- **Persistence and customization:** IndexedDB-backed state/history, compatibility migration from older localStorage state, local chat exports, settings, Data Management controls, appearance themes, keyboard shortcuts, command palette, and incognito mode.
- **Projects:** project instructions, local reference files, project chats isolated from the main chat list, and project context included with requests.
- **File workflows:** raw chat uploads with model-directed bounded reads/search/evidence capture/report generation; older text-only RAG paths remain. Separate project-file extraction uses the PDF, Office, text, and image/OCR registry.
- **Local retrieval:** worker-backed BM25 keyword search, optional device-gated semantic embeddings, scoped IndexedDB chunks/vectors, and bounded synthesis/report pipelines.
- **Generated output:** browser-side DOCX from template catalogs, PDF generation, and validated semantic PPTX slides converted to editable PowerPoint on demand; previews, download cards, and HTML artifact previews.
- **Personal productivity:** on-device memory, task/reminder list, project workspaces, file Agent Log, and voice/microphone support.
- **Server and safety:** allowlisted static serving with path/traversal checks, retained legacy server API routes, parser/semantic validation, and automated tests for document, PPTX, project, extraction, provider, and RAG behavior.

## Work completed in this task

1. Scanned the tracked repository structure, package scripts, main app/server modules, client/provider and RAG/extraction modules, existing docs, and test inventory.
2. Added `AGENTS.md`, `ARCHITECTURE.md`, and this `PROGRESS.md` at the repository root. These are now the required pre-code reading and maintenance references.
3. **Security cleanup during the scan:** removed a credential-like hard-coded value from the tracked Windows Aider launcher and changed it to require `GEMINI_API_KEY` from the process environment. This does not remove the old value from Git history; revoke/rotate it in the provider console. No history rewrite was performed.
4. Added `js/system-prompt-contracts.js` and wired per-turn capability instructions into `app.js`, distinguishing browser-direct providers from the retained server path, local file-agent JSON commands from app-parsed output fences, and active actions from merely supported formats. Added explicit privacy, evidence, extraction, and bounded-loop guidance.
5. Updated the tool, extraction, project, provider, browser-RAG, response-parser, architecture, and skill documentation. New chat uploads are distinguished from retained text-only RAG; web access is described as legacy-server-only; generated-file prompts/docs describe a finite 60-continuation ceiling rather than unlimited output.
6. Replaced the template-era PPTX verifier with assertions for semantic slide HTML, current prompt/runtime wiring, parser order, Word/PDF pipelines, and static-path security. Added prompt-contract and integration assertions for active/inactive capabilities, project context, file limits, PPTX routing, and bounded document output.

## Verification

- `npm ci` — completed successfully using the lockfile. npm reported **2 dependency advisories (1 moderate, 1 high)**; automatic dependency upgrades were not applied.
- `npm run check` — **PASS** in the final `npm run test:all` run. Included document parser (98/98), PPTX pipeline (281/281), extraction (89/89), and vendored-route (143/143) checks plus JS syntax checks.
- `npm run test:projects` — **PASS**; turn-prompt/project integration checks completed with `fails: 0` and no page errors.
- `npm run test:prompts` — **PASS**, 6/6 contract tests.
- `npm run verify:ppt` — **PASS**, 43/43 current semantic PPTX checks.
- `npm run test:all` — **PASS**; includes `check`, project integration, prompt contracts, and the RAG/client suites (66/66 RAG/client tests).
- Test runs emit a non-fatal mocked-origin PDF catalog URL parse warning; the commands still exit successfully. These tests do not verify real provider credentials, provider CORS, live model quality, real OCR hardware, or cross-viewer PowerPoint rendering.
- There is no `build`, `lint`, or TypeScript/type-check script in the current `package.json`. `npm run check` is the available syntax/regression gate.

## Known gaps and constraints

- The repository has no dedicated user-profile modal; the UI uses a shared sheet/dialog pattern.
- Browser-direct mode uses a separately gated same-origin web-search service; it has no page-reading function. The retained server web-search/tools path remains separate.
- Browser provider keys are stored in `localStorage`, which is not encryption. Browser storage may be evicted; there is no cross-device sync.
- Chat raw-file access is bounded and model-directed; it does not guarantee exhaustive reading or perfect reports. PDF/Office/image byte ranges are not true random-access; OCR and optional semantic weights may require first-use network downloads and consent/capability support.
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
