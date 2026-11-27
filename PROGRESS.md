# OpenChat — progress and known gaps

**Last updated:** 2026-11-27

**Scope:** baseline scan of the current working tree and creation of the root agent/architecture/progress guides.

## Current status

The current checkout is a working, browser-first OpenChat app with a large implemented feature set and regression tests. This file records features present in source; it does not imply live-provider, cross-browser, or production deployment validation.

## Completed features present in the code

- **Chat and providers:** multi-chat UI, streaming responses, stop/edit/regenerate, provider model catalogs, Auto/manual model selection, free-model filtering, and compatible fallback across OpenRouter, Groq, and Gemini. Browser keys are stored locally and sent directly to their providers.
- **Persistence and customization:** IndexedDB-backed state/history, compatibility migration from older localStorage state, local chat exports, settings, appearance themes, keyboard shortcuts, command palette, and incognito mode.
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

## Verification

- `npm ci` — completed successfully using the lockfile. npm reported **2 dependency advisories (1 moderate, 1 high)**; automatic dependency upgrades were not applied.
- `npm run test:all` — **PASS** after dependencies were installed. This runs `npm run check`, project integration tests, and the RAG/client test suite. It verifies mocked/unit/integration flows, not real provider credentials, provider CORS, or live model quality.
- There is no `build`, `lint`, or TypeScript/type-check script in the current `package.json`. `npm run check` is the available syntax/regression gate. The test run emitted a non-fatal mocked-origin PDF catalog URL parse warning; the command still exited successfully.

## Known gaps and constraints

- The repository has no dedicated user-profile modal; the UI uses a shared sheet/dialog pattern.
- Browser-only mode intentionally disables the retained server web-search/tools path. Do not present web search as available in the current browser client.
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
