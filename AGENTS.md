# AGENTS.md — Engineering rules for OpenChat

## Read first
Before any code change, read `AGENTS.md`, `ARCHITECTURE.md`, `PROGRESS.md`, then inspect the source, tests, and relevant feature docs. Source and tests are authoritative when documentation disagrees. In particular, consult `docs/client-providers.md` for current browser-owned provider behavior and the final current raw-upload section in `docs/browser-rag.md` for chat attachment behavior.

After each completed task, update `PROGRESS.md` with changes and exact verification; update `ARCHITECTURE.md` when the stack, file map, data flow, or shipped features change. Keep all three documents accurate—do not preserve requested-but-unverified claims as fact. Documentation-only changes require `git diff --check`; they do not require a code build.

## Project identity and scope
This checkout is **OpenChat**, an existing browser-first chat and document-workflow application. It is not currently a Class 9 course platform and does not contain the proposed `StorageManager.js`, `BYOKManager.js`, `NoteTaker`, `QuizEngine`, or `AIChatInterface` modules. Treat the educational platform as a possible future direction, not as shipped functionality. Do not implement application code unless explicitly requested.

## Non-negotiable technology boundaries
- Browser application code: semantic HTML5, CSS3, and ES2015+ vanilla JavaScript. No React, Vue, Angular, Svelte, JSX, or other UI frameworks; no new heavy runtime dependencies, bundlers, transpilers, or build-time framework.
- The project currently has a Node.js 18+ built-in HTTP server (`server.js`) and legacy server API routes. Do not describe the current repository as serverless or remove/replace server behavior under the guise of this rule. Any future static-only transition requires explicit scope and migration review. Do not add backend languages, databases, or paid services.
- Prefer browser-native APIs and existing vendored/pinned assets. Network-dependent services must be optional, disclosed, and have graceful failure paths. Keep the core usable without a paid account.
- User data belongs in browser storage. Do not add a remote persistence dependency. Respect existing IndexedDB schema and migration constraints.

## Coding and integration standards
- Use small, responsibility-focused ES modules for new logic; target at most 200 lines per new module. Keep presentation, business logic, and storage/network concerns separated. Existing legacy files already exceed this limit: avoid growing them and do not undertake broad refactors without approval.
- Use semantic landmarks and controls (`button`, `label`, `main`, headings); associate labels and inputs, preserve keyboard access, visible focus, and useful accessible names. Avoid clickable non-semantic elements.
- CSS uses BEM-style component names or clearly scoped utility names. Avoid global selectors that unintentionally restyle existing UI. Use existing design tokens and conventions where present; do not create competing systems.
- Preserve current script order and global contracts in `index.html`. Existing classic scripts and ES modules are not interchangeable: use `type="module"` for module entry points and relative imports; do not add inline module snippets or rely on implicit globals. The client runtime deliberately exposes `window.OpenChatClient`; do not add other globals absent a documented integration need.
- Avoid namespace pollution, duplicate event handlers, duplicate storage owners, and direct DOM mutation outside a feature's UI layer. Pass dependencies/data explicitly, scope selectors to feature roots, and clean up listeners, workers, timers, and object URLs.
- Follow current storage APIs and key/database names. Never rename or recreate `openchat-rag` or existing stores without a reviewed migration that preserves user data. Use IndexedDB for larger structured/blob data; localStorage only for small synchronous settings/compatibility values.
- Add/update focused tests for behavior and preserve regression suites. Do not silently change provider routing, prompt contracts, file limits, persistence semantics, or server routes.

## Design and low-end-device requirements
- Prefer system fonts (`system-ui`, `-apple-system`, `Segoe UI`, sans-serif) for new UI; do not add remote font dependencies without approval. Existing `index.html` currently loads hosted Inter/Montserrat—removing or replacing those is a separate compatibility/design change.
- Maintain readable contrast: default text/background should meet WCAG AA (4.5:1 body text; 3:1 large text and meaningful controls). Use existing theme tokens where possible; if introducing tokens, use a small high-contrast set (ink `#172033`, surface `#ffffff`, muted surface `#f3f5f8`, accent `#1d4ed8`, success `#166534`, danger `#b42318`) and ensure dark-theme equivalents.
- Design mobile-first. Validate at 320px, 360px, 768px, and 1024px widths; use fluid layout and avoid fixed-width content. These are validation targets, not permission to rewrite the existing responsive system.
- Avoid layout shifts, large shadows/blur, continuous animation, expensive filters, and unbounded DOM lists. Honor `prefers-reduced-motion`; animate transform/opacity rather than layout properties; defer heavy parsing/model work and provide progress/cancel affordances.
- The target is usable on low-end devices and slow networks. Keep initial payload small, lazy-load optional features, and never require remote fonts/models for core navigation.

## BYOK and privacy security
- Provider keys are secrets. Never log, display in telemetry, include in errors, prompts, URLs, source, fixtures, docs, or screenshots. Redact provider responses/errors before surfacing them.
- Current provider keys use browser `localStorage` and are **not encrypted**. Do not claim otherwise. Encryption at rest in the same browser app is not meaningful protection if the app can retrieve the key; Web Crypto wrapping requires a separately protected user-held secret and threat-model review. Do not invent “encrypt before storage” as a security guarantee.
- Keep keys client-side for direct-provider calls, transmit only to the selected provider over HTTPS, and never send them to this project's server unless that behavior is explicitly approved and documented. Explain provider retention, pricing, quotas, and CORS limitations to users.
- Validate inputs without echoing secret values. Use `textContent` for untrusted text, avoid unsafe HTML interpolation, and constrain fetch destinations to known provider endpoints; never construct provider URLs from arbitrary user-controlled hosts.
- Do not store student notes, identifiers, or API keys remotely. Provide clear local data deletion/export behavior for any future learning features.

## Do not touch without strict review
These are compatibility- and data-sensitive surfaces; inspect call sites/tests and propose a narrow plan before changing them:
- `app.js` — legacy monolithic application, boot order, UI behavior, and state orchestration.
- `server.js`, `static-resolve.cjs`, `websearch.js`, `webdecide.js`, `webstate.js` — server routes, static allowlist, and legacy integrations.
- `js/client-runtime.js` and `js/provider-stream.js` — browser provider transport and streaming.
- `js/attachment-context.js` — direct attachment context and legacy staged-text compatibility; the existing `openchat-rag` database still holds chat state.
- `index.html`, `style.css`, `sw.js` — boot order, global styling, and legacy service-worker cleanup behavior.
- `templates/` and `tools/*` vendored distributions — generated documents, templates, and third-party code.

“Do not touch” means no casual edits or broad refactoring; a specifically requested change may modify these after review, with focused tests and migration/safety checks as applicable.

## Verification
There is no build, lint, or type-check script. After code edits use the narrowest relevant tests and `npm run check`; use `npm run test:all` for broad changes. Report exact commands/results and do not claim checks that were not run. Do not run code-generation/template commands unless the task requires generated artifacts.

## Workflow boundaries
Make the smallest scoped change. Do not commit or push unless asked; stay on the current branch. For a read-only planning request, inspect and propose only. If behavior or migration risk is unclear, stop and ask before changing it.