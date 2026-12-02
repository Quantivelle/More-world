# Project and chat context

OpenChat is a browser-first chat application. `index.html` loads `js/client-runtime.js` then `app.js`. Chat history and project state use the existing IndexedDB `openchat-rag` state store; provider keys are separately stored unencrypted in localStorage. Projects and their files remain in existing stores. `app.js` adds the selected project's existing context to the simple assistant prompt; chat attachments are extracted locally and sent as labelled user-message text. See `PROJECTS.md`, `FILE-EXTRACTION.md` and `client-providers.md` for limits and storage details.

The browser file-agent, RAG worker and map/reduce paths have been removed. Old index records are not automatically deleted. Browser web tool calling, automatic AI title and automatic memory reflection are paused. `npm run test:all` exercises the retained project, extraction, provider and history paths using mocks; optional real-browser tests require separately installed Playwright and Chromium.
