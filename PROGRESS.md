# OpenChat — comprehensive status and project log

**Updated:** 2026-12-02

**Current product in this repository:** browser-first OpenChat for multi-provider chat and local file extraction. The proposed Class 9 online-class platform is a future direction, not the current product.

## Status at a glance

| Area | Current status |
|---|---|
| Plain browser UI | Implemented in `index.html`, `style.css`, and `app.js`; the app is not a new learning-platform shell. |
| Browser BYOK providers | Implemented through `js/client-runtime.js`; keys use localStorage and are **not encrypted**. |
| Persistence | Existing IndexedDB/localStorage paths are implemented; no general `StorageManager.js` module exists. |
| Local server | `server.js` serves static assets and retains local/legacy API routes. The repository is not currently serverless. |
| Chat, projects, files | Existing implementation; file-agent and retrieval pipelines removed. |
| Notes/quiz/Class 9 lesson content | No dedicated implementation found in this checkout. |
| `NoteTaker`, `QuizEngine`, `AIChatInterface`, `BYOKManager` | These modules do not exist in the current tracked source. |
| Automated checks | Scripts exist for syntax/regressions and Node tests; they do not prove real-provider, real-device, or deployment behavior. |

## Implemented feature inventory (source-level audit)

This is an inventory of features present in code/docs, not a claim that every production scenario has been validated.

- **Chat shell and state:** multi-chat UI, conversation history, streaming/stop/edit/regenerate flows, model selection, settings, accessibility/presentation controls, responsive drawer/sheets, command palette, and incognito mode.
- **Provider runtime:** browser-owned BYOK requests for OpenRouter, Groq, and Gemini, model catalog/cache and provider fallback behavior. The `app.js` server compatibility path remains separate. Browser keys are localStorage values; they are not encrypted.
- **Projects:** project workspaces with instructions, local reference files and project-specific chats/context. Project context and storage behavior are described in `docs/PROJECTS.md`.
- **Files:** locally extracted text/PDF/Office chat attachments are sent directly in context; project-file extraction and consent/capability-dependent OCR remain.
- **Retrieval:** browser file-agent, RAG, embeddings and map/reduce code removed. Old index records remain until explicit cleanup to preserve compatibility with the shared chat-state database.
- **Output:** browser-side DOCX/PDF and editable PPTX-related workflows, template catalogs, validation, previews/download cards, and HTML artifact pane paths.
- **Productivity/tooling:** local memory, task/reminder UI, project tools, voice/microphone integration, server-side optional web-search/tool flows, and local data management controls exist in parts of the app. Verify the exact feature path before claiming behavior or expanding it.
- **Static/service assets:** PWA manifest/icon, vendored parser/runtime distributions, template sets and license notices. `sw.js` is legacy cleanup logic; it is not active offline support.
- **Tests and developer tooling:** pipeline, extraction, template, static-route, project, prompt-contract, provider/runtime and attachment tests; template generation/verification scripts.

## 2026-12-02 — Static-host search fallback

- Added browser-direct search for static hosts such as GitHub Pages. It queries English Wikipedia and Wikinews, not the general web, and requests a separate confirmation explaining the destinations and 500-character query limit. Search is switched off when the destination changes between the local server and Wikimedia. The same-origin Node search remains the preferred path when available.
- Snippets remain untrusted, source links are displayed, and unavailable or empty searches block the model request. A partial source failure is disclosed. Browser requests omit credentials and referrers, and Stop aborts both searches and prevents the model call; Wikimedia and model providers may retain requests. Static searches are not added to the local-service search counter/cache.
- Verification: after restoring the changes on the new branch, `npm run test:all` passed (51 client/attachment/fallback/search tests plus root suites), including mocked static and server paths, consent and destination migration, source links, failures, timeouts, attachments and cancellation. `git diff --check` passed. Wikimedia API responses for example queries were retrieved via the page-fetch tool in the earlier workspace, but live browser CORS and provider requests were not tested. Wikipedia and Wikinews coverage, freshness, accuracy, rate limits and availability are outside OpenChat's control.

## 2026-12-02 — Restore opt-in web search

- Restored the composer globe and Settings switch. Search requires explicit opt-in (old disabled-feature settings migrate to off); each text message sends its first 500 characters to the same-origin service, which requests keyless search-provider snippets without opening result pages. Returned snippets are treated as untrusted and passed to the model; source links appear under the answer and survive reload. This is one search plus one answer, not a model-directed tool loop.
- Search failures stop the answer rather than silently claiming a search; users can retry or switch search off. Stop prevents the model request, although an already-started server-side search may finish in the background. At that time static hosting without the Node API reported the feature unavailable; this was superseded by the static-host fallback above. API keys and attached file contents are not sent in the search query. Search services and the AI provider receive their respective data and may retain it.
- Verification: `npm run test:all` passed again after restoring the changes on the current branch (44 client, attachment, fallback and search-route tests plus the root suites); `git diff --check` passed. `npm ci` reported 2 dependency vulnerabilities (1 moderate, 1 high). Earlier, in the original workspace, `node --test test/client-runtime.test.mjs test/websearch-route.test.mjs` passed; `OPENCHAT_LAYOUT_URL=http://127.0.0.1:5178/ OPENCHAT_CHROMIUM_PATH=/tmp/chromium LD_LIBRARY_PATH=/tmp/browserlibs/lib node --test test/websearch.browser.test.mjs test/layout.browser.test.mjs test/simple-upload.browser.test.mjs` passed there, including search UI at 320px and 1024px and real PDF extraction. Search/providers were mocked. Live external search and real provider/CORS behavior could not be verified in this restricted network environment. External results can be inaccurate or adversarial, and citation quality depends on the model.

## 2026-12-02 — Shared conversation across providers

- Retained the existing provider-independent local chat and memory stores. The model picker now explains that chat history and selected saved memories go to each provider used. Manual selection, Auto and compatible fallback carry the current conversation and extracted attachment text without creating another chat; normal memory switches and chat isolation remain in force.
- Fixed regeneration of older turns to select saved memory using the history through that turn, not later messages. Captured model-selection settings before asynchronous catalog loading so a later picker change does not reroute an in-flight request.
- Verification: `node --test test/client-runtime.test.mjs` passed (33 tests), including manual OpenRouter → Groq → Gemini switching, Auto, fallback, reload, attachment context, separate-chat isolation, global/per-chat memory-off controls, earlier-turn regeneration and in-flight selection with mocked APIs/fake IndexedDB. `npm run test:all` passed (including 39 client/attachment/fallback tests). `git diff --check` passed.
- Limits: selected saved memories are capped at eight, are not automatically learned, and are not synced across devices. Full context is subject to provider context windows and extraction limits; no hidden summarization or mid-stream failover is introduced. Provider requests share included conversation and memory with those external services. Tests do not establish live provider/CORS behavior.

## 2026-12-02 — Simplify file chat and remove retrieval engines

- Removed the browser file-agent, RAG, BM25, embedding and map/reduce modules and vendored Transformers binaries. Kept the shared `openchat-rag` database and old records intact; legacy staged text has read-only compatibility where complete and available.
- Chat attachments now use existing local extractors and send labelled full extracted text directly. Context checks use a conservative UTF-8 byte estimate; incomplete and unreadable extraction is blocked. Default extraction caps still apply, including a 120,000-character cap and conservative rejection at the PDF page limit. Image input remains provider-dependent.
- Simplified the browser prompt and removed automatic continuation requests and browser web tool calling. The separate server compatibility chat was also reduced to one streamed request using native OpenRouter fallback, without skill injection or tool/continuation loops. Automatic AI titles and memory reflection are paused; manual memory generation remains. The simple prompt no longer advertises structured document/task/artifact contracts. Stored chats, project/memory data, key storage, model selection and compatible provider fallback remain.
- Verification: `npm run test:all` passed; `OPENCHAT_LAYOUT_URL=http://127.0.0.1:5174/ OPENCHAT_CHROMIUM_PATH=/tmp/chromium LD_LIBRARY_PATH=/tmp/browserlibs/lib node --test test/simple-upload.browser.test.mjs test/layout.browser.test.mjs` passed, including real extraction of a generated PDF, mocked provider response, history reload and responsive layout checks. Provider fallback and legacy staged-state checks use mocks/fake IndexedDB. No live provider or cross-browser/device verification was performed.
- Known limits: token counting is conservative rather than exact; context and parser safety limits can reject a file that might fit. Existing old index records remain until explicit deletion. Legacy Node endpoints are separate from the browser path.

## 2026-12-02 — Sidebar, Memory and Archive redesign

- Rebuilt the drawer with labeled navigation, search, clear archive state/return, visible chat options and responsive empty states. Archive includes project chats with project context while preserving project membership and existing chat actions.
- Reorganized Memory around accessible switches, categories, search and clear privacy guidance. Added confirmations for individual deletion, sensitive-edit checks and correct category counts; preserved the existing `openchat.memory.v1` format. Manual generation now runs for the current chat and reports success/failure; automatic and manual writes respect incognito and per-chat memory-off settings. In-flight reflection results are discarded if memory changes.
- Verification: `node --test test/client-runtime.test.mjs` passed focused runtime tests; `npm run test:all` passed; `OPENCHAT_LAYOUT_URL=http://127.0.0.1:5173/ OPENCHAT_CHROMIUM_PATH=/tmp/chromium LD_LIBRARY_PATH=/tmp/browserlibs/lib node --test test/layout.browser.test.mjs` passed at 320×480, 320, 360, 768, 860, 1024 and 1440px (new workspace checks cover 320×480, 320, 360, 768 and 1024px); `git diff --check` passed. Chromium and Playwright were provisioned temporarily for this check. `npm ci` reported 2 dependency vulnerabilities (1 moderate, 1 high).
- Limits: provider generation was tested with mocked responses, not live services. Real devices and other browsers were not tested. Memory sensitivity detection is heuristic; local deletion cannot undo provider disclosure, and browser storage can fail or be evicted.

## 2026-12-02 — Chat layout alignment

- Fixed the mobile grid’s min-content overflow and put the welcome and thread in the same row above the composer. Desktop balances the open sidebar against the chat when space permits, retaining at least 440px for chat; an artifact uses a full-screen pane at 860–999px when the drawer is open to avoid a squeezed composer.
- Added optional Chromium layout regression coverage for empty/conversation/project views, sidebar states, artifact panes, scrolling, and composer bounds at 320px (including 480px height), 360px, 768px, 860px, 1024px and 1440px.
- Verification: `OPENCHAT_LAYOUT_URL=http://127.0.0.1:5173/ OPENCHAT_CHROMIUM_PATH=/tmp/chromium LD_LIBRARY_PATH=/tmp/browserlibs/lib node --test test/layout.browser.test.mjs` passed with a locally provisioned headless Chromium and temporary Playwright dependencies; `npm run test:all` and `git diff --check` passed.
- Limits: real-device and other-browser rendering were not tested. At narrower desktop widths the sidebar prevents exact viewport centering without making the composer too narrow; chat is centered as closely as space allows.

## 2026-12-02 — Settings redesign

- Reorganized Settings into AI & tools, Appearance, Data, and Help sections, with responsive navigation, compact appearance pickers, clearer provider guidance and native keyboard-accessible switches. Preserved the existing data-management actions and preference/storage owners.
- Corrected live text-size labels to retain units, and updated the Web search description when the local service fails.
- Verification: `node --test test/client-runtime.test.mjs` and `npm run test:all` passed; `git diff --check` passed. `npm ci` reported 2 dependency vulnerabilities.
- Limits: JSDOM/mocked-service tests do not establish real-browser visual rendering, device-width behavior or live provider/search integration.

## 2026-12-02 — Data Management redesign

- Rebuilt the Settings section with responsive workspace counts, a scoped Markdown export, clearly grouped review/removal controls, and an explicit reset area. Updated export feedback and confirmations to describe their actual scope, including shared retrieval indexes and local search availability.
- Preserved existing storage owners, deletion routines, native confirmations and management views; the export remains a partial Markdown copy, not a restorable backup.
- Verification: `node --test test/client-runtime.test.mjs` passed (27 tests); `npm run test:all` passed; `git diff --check` passed. `npm ci` reported 2 dependency vulnerabilities.
- Limits: no real-browser visual/device-width validation was available; tests use JSDOM and mocked services, not live provider or search services.

## 2026-12-02 — Provider setup card redesign

- Replaced the basic provider-key dialog with a responsive setup card, provider links, format-only progress, key visibility controls, clearer validation, privacy/cost guidance, and keyboard focus handling.
- Preserved browser-local unencrypted key storage, provider routing, the requirement for all three keys, and the option to browse without sending. Format status does not verify a credential.
- Verification: `node --test test/client-runtime.test.mjs` passed (24 tests); `npm run check` passed. `npm ci` installed test dependencies (reported 2 dependency vulnerabilities). The first test attempt failed before installation because `jsdom` was missing.
- Limits: no live provider credentials, real-browser visual review, or device-width checks were performed.

## Current task completed: documentation audit and expansion

- Read the existing root guides, repository file inventory, README, `package.json` scripts, HTML script boot order, app/client runtime entry points, server route declarations, selected RAG/extraction module exports, storage references, tests, docs, and ignore rules.
- Reworked `AGENTS.md` with scope/stack constraints, existing-module integration rules, responsive/accessibility guidance, accurate BYOK security wording, protected compatibility-sensitive files, and verification requirements.
- Expanded `ARCHITECTURE.md` into a categorized repository/module map with boot, chat, file, persistence, server-route, assets, docs and test boundaries. Educational modules are explicitly plans, not current implementation.
- Expanded this logbook to separate verified source-level inventory from unimplemented platform proposals and unconfirmed reported issues.
- No application code or tests were changed by this documentation task.

## Planned work (not started; requires user instruction)

The earlier requested next-phase items remain proposals, not work in progress:

1. **Learning platform definition:** specify the Class 9 scope, lesson/content data model, accessibility, low-bandwidth behavior, progress tracking and local export/delete behavior; decide whether this is a new product direction or an extension of OpenChat.
2. **Notes module:** design a standalone UI/controller and schema using a reviewed existing persistence path; include autosave feedback, keyboard/screen-reader usability, recovery, and deletion/export behavior.
3. **AI tutoring interface:** design a view/adapter around the existing client runtime (do not create a second BYOK owner); make provider choice, costs, cancellation, network failure and data-sharing consent explicit.
4. **Quiz/assessment:** define pure scoring/validation logic, accessible UI, attempt/progress schema, and tests before adding a module.
5. **Low-end rendering:** profile first, reproduce any layout shifts, then target measured layout/paint costs and respect reduced-motion settings.

Do not start any of these merely because they appear in a plan; wait for explicit implementation approval and scope.

## Known limitations, risks, and unverified reports

- This checkout is not strictly HTML/CSS/vanilla JS only at runtime boundaries: it includes a Node.js static/API server and vendored/remote browser libraries. Do not remove or misrepresent existing behavior without an approved migration.
- There are no dedicated notes, quiz, lesson, class, `StorageManager`, `BYOKManager`, or `AIChatInterface` modules in the current tree.
- Keys in localStorage are not encrypted. Browser-local data is origin/profile-specific and may be evicted. External providers control their own quotas, retention, availability, CORS and potential billing.
- Current IndexedDB stores are compatibility-sensitive. A database/store rename or schema reset can orphan existing user data; migrations need explicit review and tests.
- Extractors can reject files at their format/size/page/character limits; OCR may require an optional download. See `docs/FILE-EXTRACTION.md`.
- Static hosting without the Node server cannot provide its same-origin web-search or legacy routes (the browser now provides the limited Wikimedia fallback described above). Real browser CORS/provider testing is not established by mocks.
- Legacy source such as `app.js` is very large; keep future changes narrow and modular, with no broad refactor bundled into a feature.
- The prompt's reported low-resolution CSS layout shift and key-validation UX issue were not reproduced during this source audit. They remain unverified reports, not confirmed defects.
- Optional OCR/network features can require first-use downloads and hardware capabilities; low-end-device performance needs real-device measurement.

## Available verification commands

Defined by `package.json` at audit time:

```sh
npm start                 # run local server
npm run check             # syntax checks plus document/PPTX/extraction/static-route suites
npm run test:projects     # project integration checks
npm run test:client       # provider, state and attachment tests
npm run test:all          # check + projects + client suite
npm run verify:ppt        # semantic PPTX contract checks
npm run test:pptx         # PPTX pipeline
npm run test:extract      # extraction pipeline
npm run verify:templates  # generated/template catalog validation
```

There is no general build, lint, TypeScript, or frontend bundler command. **These commands were not run for this documentation-only update.** The previous audit log recorded earlier successful test runs, but those results are historical and must not be presented as verification of current code unless rerun.

## Next action

Await the user's instruction selecting whether to (a) continue documenting, (b) plan the educational product architecture, or (c) begin one specific approved feature. Do not silently turn the current OpenChat application into a different product.

## Future task log template

```text
### YYYY-MM-DD — <short task name>
- Changed: <files/features>
- Preserved: <existing behavior protected>
- Verification: <exact commands and results, or “not run” with reason>
- Follow-up/known limits: <items or “none”>
```
