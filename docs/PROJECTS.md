# Projects

A project is a workspace for a body of material — files and standing
instructions — that every chat inside it is answered against. A project chat
never appears in the main chat list.

## What a project holds

| Field | Meaning |
| --- | --- |
| `name` | Shown in the drawer, the chat header, the composer bar and the sheet. |
| `color` | One of `PJ_ACCENTS`, chosen in the sheet. Empty means derive it from the id. |
| `instructions` | Free text, applied to **every** reply in the project. |
| `files[]` | Metadata rows; the text lives on the row, the bytes live in IndexedDB. |

Files are read **on the device** by the extractor registry in `js/extract.js`.
Raw file bytes are not uploaded while a project is being built. When a project chat
uses its context, the extracted text included in the system prompt is sent to the
selected provider so it can answer; local extraction is not provider privacy.

## How the context reaches the model

`projectContextBlock(chat)` builds one block that is appended to the system
prompt of every turn in a project chat (`systemPrompt`). It contains, in order:

1. a header naming the project and the "these files are already here, never ask
   for a re-upload" framing;
2. the project's standing instructions;
3. the chat's own note, when it has one;
4. every readable file as `【File: NAME】 … 【End of file】`, with `【… — excerpt】`
   and a "left out for length" line when the character budget cut it;
5. closing rules: answer for this project and this chat only, never invent.

Limits: `PROJECT_MAX_FILES = 40`, `PROJ_FILE_TEXT_CAP = 16000` characters per
file, `PROJ_CONTEXT_BUDGET = 60000` characters across the block. Files over the
budget are still **listed** — only their bodies are shortened, so the model
always knows the full inventory.

## Titles

`generateChatTitle` sends the same block — capped to 6,000 characters with
`projectContextBlock(chat, { budget: 6000 })` — plus `TITLE_SYSTEM`. The system
prompt tells the model that the project material is *background only*:

> Never copy their wording, never name the project, never reproduce their
> phrasing or tone — the title must sound like the user, not like the project
> material.

That is what keeps the title from taking on the taste of the project files. The
call runs ~700 ms after the first user message, at `temperature: 0.2` with
`max_tokens: 24`, and only applies if the chat is still untitled. A title the
user typed by hand sets `titled = true` and is never replaced. The chat menu's
**Name this chat with AI** action re-runs it on demand.

## Isolation

`projectOf(chat)` resolves a chat's project. `isMainChat(chat)` is true only for
chats with no project, and `renderList` filters the main list with it, so a
project chat cannot leak into it. Deleting a project reassigns its chats back to
main instead of destroying them.

## Storage

The metadata (including each file's extracted text, capped at 200k characters)
rides along in the normal `localStorage` payload. The original bytes are kept
per project in IndexedDB (`openchat-project-files` / store `files`, key
`projectId:fileId`) so **Save a copy** and **Read it again** keep working. If the
browser storage budget gets tight, `save()` trims stored file text to 4,000
characters per file — the row still names the file.

## Verifying it

```
npm run check          # syntax + the existing suites
npm run test:projects  # full stack: page + server + mock model
```

`test:projects` boots `test/mock-model.cjs` (an OpenAI-compatible SSE mock) and
the real `server.js` with `OR_BASE` pointed at it, then drives the page with
jsdom: it checks turn-specific prompt contracts, creates a project through the
sheet, attaches a real file, sends a turn, and asserts project context, title
prompt, streamed answer, isolation and save round-trip behavior. `jsdom` is a
declared dev dependency and is installed by `npm ci`; the test still skips cleanly
if development dependencies were intentionally omitted.
