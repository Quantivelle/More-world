# File Graph, Trace and Answer Rating

Three small features that make the app explain itself. All three are
first-party, MIT, dependency-free, and run entirely in the browser. Nothing in
this document sends user content anywhere new.

| Feature | Where it lives | What it costs |
| --- | --- | --- |
| **File graph** | `js/graph.js`, "Graph view" in the attachment popover | ~44 ms for 3 documents, built only when opened |
| **Trace** | `js/trace.js`, "View trace" under an answer | a few dozen object pushes, < 1 ms |
| **Rating** | `js/evaluate.js`, opt-in switch in Settings | **one extra model call per answer** — off by default |

## A note on Map-Reduce

This work was planned as an integration with an existing Map-Reduce retriever.
**There is no retriever in this repository.** `js/retriever.js` has never
existed, and no branch, commit or pull request in the project's history
contains a Map-Reduce implementation.

That matters for what the graph is *for*. The app does not retrieve a subset of
documents per question: `projectContextBlock()` already sends every project
file, up to `PROJ_CONTEXT_BUDGET` (60,000 chars) with `PROJ_FILE_TEXT_CAP`
(16,000) per file. So the graph is not a budget or retrieval mechanism. It is
an **explanation** aid — a way to see what the attached documents have in
common before asking a summary question.

## 1. File graph

`fgBuild(files)` returns plain data:

```js
{
  keywords: [{ word, weight, files }],  // every keyword and where it appears
  nodes:    [{ id, name, size }],       // one per file with text
  edges:    [{ a, b, weight }],         // shared-keyword count, strongest first
  topics:   [{ word, files }],          // keywords found in 2+ files, ranked
  insufficient: false
}
```

Keywords are scored by where they appear — a heading counts 6, a `Label:`
prefix 5, an ACRONYM 4, a repeated prose word 1. Words shorter than
`FG_MIN_WORD` (4) are ignored, the list is capped at `FG_MAX_KEYWORDS` (18),
and **a graph needs at least `FG_MIN_FILES` (2) documents**: with one file
`insufficient` is `true` and the panel says so instead of drawing a meaningless
picture.

No canvas, no WebGL, no layout algorithm and no library. The panel is a
ranked list of shared topics, each naming the files it ties together, plus the
closest pair. It is built lazily — opening the popover costs nothing, and the
work happens only when the button is pressed.

### What the graph refuses to claim

Two failure modes are worse than having no graph at all, and both are handled
in `fgBuild()` and covered by tests:

- **The same document attached twice.** It is counted once (`duplicates`
  reports how many were dropped). Without that, the graph drew an edge from a
  file to itself and called it a shared topic between two documents.
- **Text with no word boundaries** — a language that does not space its words,
  or an image-only scan. Those files are listed as `unreadable`, and the panel
  names them instead of calling the documents "unrelated". A set where
  *nothing* could be read says "nothing to compare" rather than pretending the
  files disagree.
- **Empty files.** "Still being read" is decided by whether the extraction
  promise has *settled* — not by whether the text is empty. An empty or
  image-only file that finished extracting used to be reported as "still
  reading" forever; it is now named as having no text.

It also cannot segment scripts without spaces (Chinese, Japanese, Thai), which
is a real limitation of a dependency-free tokeniser, so it is reported rather
than papered over.

**Why not a visual node map?** A force-directed drawing needs a canvas or SVG
layout pass, is unreadable at 40 files on a small screen, and cannot be
verified by a test. A ranked list of topics answers the question the graph was
for ("what do these documents share?") and is text, so it is testable.

## 2. Trace

A turn records what it actually did. Each span is
`{ step, detail, status, ms }`, where `status` is `ok`, `skip` or `fail`:

```
Prepare   4 messages · 900 chars                            0 ms
Compress  2 turn(s) shortened · 18% saved                   9 ms
Send      to mock/free                                      0 ms
Answer    1832 chars                                     1240 ms
```

Spans are appended where the work happens in `stream()`, **including the tool
phase**: a turn that builds a Word file, a PDF or slides records a timed
`Build document` / `Build PDF` / `Build slides` span *after* the model has
stopped writing. Those helpers catch their own errors and return `null`, so the
span's status is taken from the **result** — a failed build is recorded as
`fail`, never as `ok`. The list is capped at `TRACE_MAX_SPANS` (60). When the answer finishes the trace is frozen onto the
message (`assistant.trace`) as plain data — no timers, no functions — so it
survives a reload with the rest of the chat. "View trace" under the answer
opens the existing sheet with the list.

Three properties are deliberate:

1. **It is not telemetry.** Nothing is sent, logged or stored outside the
   chat's own saved state, and nothing is reported to the model.
2. **It is free.** The spans are array pushes on the send path; the panel is a
   render. There is no timer, no polling and no instrumentation library.
3. **It never blocks a send.** The trace helpers are synchronous shims that
   fall back to an internal recorder if `js/trace.js` has not loaded yet, so a
   slow or failed import degrades instead of breaking the turn.

A step that did not run is recorded as `skip` rather than omitted. An empty
trace is shown as "No trace recorded" rather than an empty box.

**The trace is closed once, at the very end of the turn.** Freezing it earlier
would miss every file build — and repainting the message by replacing its DOM
node would throw away the cards and listeners the tool phase had just created.
The meta row is therefore updated in place (`paintMeta`), from the same
`metaRowHtml` that a full render uses, so the two can never drift apart.

## 3. Answer rating

The grader asks for one line:

```
SCORE: <1-5> | WHY: <three words or fewer>
```

`evalParse()` accepts `SCORE: 4`, `score: 4 | why: ok` and a bare `4/5`. It
**returns `null`** for anything else — a refusal, an empty reply, a 0 or a 6.
A missing rating is always better than a confidently wrong one, and the tests
cover the refusal path end to end.

### Why it is opt-in

An automatic grader is a **third model call per answer** (the app already makes
a task-extraction call and sometimes a title call). On a free model that is a
rate-limit regression; on a paid key it is a cost regression. So it is behind
`S.settings.evaluate`, **default `false`**, surfaced as *Rate answers* in
Settings.

When enabled it runs *after* the answer is already on screen, so it never adds
latency to the reply the user is reading. It uses `max_tokens: 24`,
`temperature: 0.1` and a 20-second abort. Low scores are shown as a red `1/5`
or `2/5` badge so a weak answer is visible at a glance; the app does not
regenerate automatically.

## When the graph is reachable

A graph is only useful *after* you have asked the summary question — and that
was the original flaw: the attachment list is cleared on send, so the popover
and its Graph view button vanished exactly when the graph became interesting.

There are now two entry points, and both call one builder (`showGraphSheet`) so
they cannot drift apart:

1. **Before sending** — "Graph view" in the attachment popover.
2. **After sending** — a **Graph** link in the meta row of any message that
   carries file text. The files ride on the message (`msg.files`), so the panel
   still works after a reload.

## Accessibility and layout

- Opening the attachment popover moves focus **into** it, and closing it
  returns focus to the pill. Without that, the Graph view button was
  unreachable by keyboard.
- The meta row now wraps (`flex-wrap:wrap`, `column-gap:0`). It was a single
  nowrap line, so adding "View trace" and five stars overflowed a narrow phone.
- **A separator belongs to the value it introduces.** The row used to emit the
  bullet and the value as *separate* flex items, which is fine on one line and
  visibly wrong the moment it wraps — a lone "·" would start a line with
  nothing after it. Each entry is now a single item (`.mi`) holding its own
  bullet (`.msep`), so a break can only happen between whole entries. The
  rating and the trace link are `flex:none` so neither is squashed, and the
  link has a visible focus ring.

## What persists

Everything is stored on the message, not in transient page state, so a reload
keeps it all:

| Thing | Where it lives | Survives reload |
| --- | --- | --- |
| Trace steps | `msg.trace` | yes |
| Rating | `msg.rating` | yes |
| Graph source | `msg.files[].text` | yes |

The rating is the one field written **after** the turn has finished, seconds
later, when the grader replies. It therefore calls `save(true)` — a
write-through, not the usual 400 ms debounce — because a dropped debounce on a
quick tab close would silently lose the rating forever.

## Stored data is untrusted

Trace spans and file text live in the chat that gets written to disk, so they
can come back old, truncated or hand-edited. Nothing renders them raw:

- `sanitizeSpans()` drops anything that is not an object, turns a missing step
  into `step`, an unknown status into `ok`, and a bad or negative duration into
  `0`. Without it, a single `null` span **threw** and a malformed one printed
  `undefined` / `[object Object]`.
- The graph compares anonymous attachments by their text, so two unnamed files
  are compared rather than collapsed, while identical text is still recognised
  as the same document. (My first attempt at this fix let identical duplicates
  through; the four dedupe cases are now pinned by tests.)
- A message with no readable file text opens a sheet that says so, rather than
  an empty panel or only a toast that can be missed.

## What a full disk costs

Trace and file text are stored inside the chat, so a few long attachments can
fill the browser's storage on their own. Saving used to stop shrinking at one
chat, which meant a *single* oversized conversation saved **nothing** — the
settings, the projects and every rating went with it.

The save now gives things back in order of how little they are missed:

1. the oldest chats,
2. old turns inside the newest chat,
3. the extracted text of attachments (only ever used to redraw a graph on an
   already-answered message),
4. finally, older message bodies.

Turns, traces, ratings, settings and projects are kept ahead of attachment
text. A test fills storage with a 6 MB chat and asserts the conversation, its
ratings, its traces and the settings all survive, that the attachment text is
what got dropped, and that the payload fits the budget.

## The graph reads prose, not tokens

Files are written in prose, so one subject appears as "margin", "margins" and
"margin's". Matching them as different words meant the graph missed the thing
the user was looking for: two documents about margins reported only the generic
word they also happened to share. A small stemmer folds English inflection
(`margins`/`margin`, `policies`/`policy`, `analyses`/`analysis`, `running`/`run`)
while leaving short words alone. It is memoised, because it runs per token.

Topics are then **ranked by how much they explain**: a word in every file is
the weakest evidence there is, while a word bridging two of five is the pair it
explains. The list used to sort by raw spread, so the generic word always led.
The panel now says what each tie means — *in every file* vs *links 2 files* —
and the lead line names the shared words rather than only counting them.

The **lead pair** follows the same rule as the topic list. It used to be
chosen by edge weight (how many topics two files share) while topics were
ranked by strength, so the headline could name a pair tied only by the generic
word that every file has. Both now measure the same thing — the combined
strength of what a pair shares — and a test asserts the lead pair is always
the strongest tie in the set.

Performance is asserted twice, because the two numbers answer different
questions: a **cold** build (first of the session) pays once to warm the stem
cache and must stay under 150 ms, while every **warm** build is what the user
actually experiences and must stay under 50 ms. Forty large files: ~60 ms cold,
~20 ms warm.

## "No stars" has three meanings

Grading is opt-in, so an empty space where a rating belongs could mean three
very different things, and all three used to look identical. The row now says:

| State | What the row shows |
|---|---|
| never asked for | nothing |
| grading running | *Grading…* |
| the call returned no score | *Not graded* (with the reason on hover) |
| graded | stars + `N/5` |

Compression gained a switch too, and its saving is reported on the user's row
(`Context compressed ~6%`) as well as in the trace, so turning it on or off is
observable rather than a matter of faith.

## The slides build is part of the path too

Two defects made a deck turn lie about itself:

- A slides build can throw before returning a value, and the `catch` swallowed
  it. The trace showed four steps and no hint the deck was never built. It now
  records `Build slides` with the real reason.
- Any ```pptx fence counted as "the retired format", including the fence the
  app's own retry prompt asks for. A model that followed the instructions
  exactly had its deck discarded and was told it had used the old format.
  The signal is now the parser's rejection, not the fence.
- The retry also concatenated its prose twice (`"Here is the plan.Here is the
  plan."`) because `acc` carried over between rounds.

## Escape goes back where it came from

The attachment popover closed on Escape and then forced focus into the
composer, overriding the return-to-pill behaviour. A keyboard user who opened
the popover, tabbed to **Graph view** and changed their mind lost their place.
Focus now returns to the pill whenever the popover had it; the composer is only
the target when focus was elsewhere in the page.

The regression test asserts both directions, and reverting the fix reproduces
the failure (`focus -> input`), so the test is known not to be vacuous.

## A rating is either honest or absent

`ratingScore()` normalises a stored score once, in one place, so the stars and
the number beside them can never disagree. Before this they could: `99` drew a
full row of lit stars with no label at all, and `"4.4"` claimed "4.4/5" on a
1-5 scale. Anything not on the scale (0, 99, null, `"abc"`, `Infinity`) now
draws nothing rather than a misleading badge.

## Turning things off

| Want | Do |
| --- | --- |
| No graphs | don't press "Graph view" — nothing runs until you do |
| No ratings | leave *Rate answers* off (the default) |
| No traces | nothing to disable: traces are local, free, and never leave the chat |

## Tests

```bash
npm run test:graph        # 174 checks — the three modules in isolation
npm run test:graph:e2e    # 115 checks — the real page, real server, real send
```

The e2e suite boots `test/mock-model.cjs` and the real `server.js`, then:

- attaches files through the **real** `<input type=file>` handler and the real
  extractor — not a seeded list, because a shortcut is exactly how a broken
  feature hides;
- opens the graph and checks the shared topics are the real file names;
- sends a summary question and verifies the trace, that **no** grading call
  happens while the setting is off, that exactly one happens when it is on,
  and that a grader which refuses to commit produces no badge;
- lands a rating late and proves the answer streaming at that moment is not
  destroyed;
- asks for a Word document and checks the card is on screen *and* that the
  trace contains the timed `Build document` span.
