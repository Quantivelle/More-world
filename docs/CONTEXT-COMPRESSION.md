# Context Compression

The app can shorten old prose in a conversation before it is sent to the
model. This document explains what runs, why, what it is not allowed to do,
and how to turn it off.

## Why there is no library

The first implementation used
[`context-compression-engine`](https://github.com/SimplyLiz/ContextCompressionEngine),
which worked but is **AGPL-3.0-only**. This project is MIT. Vendoring AGPL code
into an MIT repository is a licence conflict, so it was removed.

The permissive alternatives were checked and rejected on fit, not just licence:

| Candidate | Licence | Why not |
| --- | --- | --- |
| `context-compression-engine` | **AGPL-3.0-only** | Licence conflict with MIT |
| `@llmtrim/js` | MPL-2.0 | Not MIT/Apache **and** ships WebAssembly — wrong shape for a low-end device |

[Headroom](https://github.com/headroomlabs-ai/headroom) was rejected earlier for
a different reason: it is a Python proxy. OpenChat keeps the work in the
browser, so there is no new runtime, no second deployment and no extra place
where user content lives.

So the compressor lives in `js/compress.js`, under this project's own MIT
licence. It is about 300 lines of plain JavaScript with no dependencies, no
network call and no WebAssembly.

## How it works

It is **extractive**: it only ever removes whole sentences. It never rewrites,
paraphrases or invents one, so the result is always a subset of the original —
which is what makes the safety check cheap and the behaviour auditable.

```
message  →  split into sentences
         →  score each by overlap with the current request + recent turns
         →  keep sentences that hold a hard fact (always)
         →  fill up to ~62% of the length with the highest-scoring rest
         →  restore original sentence order
         →  verify: no fact lost, ratio ≤ 3x, saving ≥ 4%
         →  else send the original, untouched
```

A shortened message ends with `[…]` so the model can see it is reading an
extract rather than a complete turn.

## The guardrails

| Rule | Value / behaviour |
| --- | --- |
| The `system` role never enters the compressor | so project file context is never touched |
| The last **4** conversation turns are re-attached verbatim | `CC_RECENCY` |
| No message may compress past **3x** | `CC_MAX_RATIO` |
| A message must save at least **4%** | `CC_MIN_SAVING` |
| Messages under **120** characters are left alone | `CC_MIN_CHARS` |
| Multimodal arrays and tool turns are skipped | eligibility filter |
| **No hard fact may disappear** | `ccLostHardFacts()` |

### What counts as a hard fact

Money, plain numbers, percentages, decimals, ordinals (`15th`), versions
(`2.4.1`), ids (`#A-4471`), ISO dates, times (`09:30`), emails, URLs, month-name
dates in five languages, quoted phrases, ALLCAPS acronyms (`SLA`, `NDA`) and
capitalised proper nouns (`Acme Corp`, `Priya Raman`).

A sentence holding any of these is **kept unconditionally**. On top of that,
the finished message is re-checked: if a single hard fact is missing from the
result, the whole message is sent verbatim instead.

Content words are *importance*, not facts — they influence the score, but they
do not block a sentence from being dropped. Treating them as facts would make
every prose sentence undeletable and the compressor useless.

Number shapes are matched most-specific-first, and **no `\b` is placed after a
unit**: a word boundary cannot follow `%`. That is exactly the bug that let the
old engine drop `99.95%`, and it is the reason the guard is written the way it
is.

## What it actually saves

Measured by `npm run test:compress`:

| Scenario | Chars | Saving |
| --- | --- | --- |
| Prose-heavy project chat (17 msgs) | 5,202 → 4,056 | **22.0%** |
| Same over 20 turns, end to end | 11,474 → 10,604 | **~7.6%** of turns |
| Fact-dense project chat (17 msgs) | 32,972 → 32,972 | **0.0%** |

The last row is the honest one. When every sentence carries a figure, every
sentence is mandatory and nothing is dropped. That is the intended trade: **a
number is worth more than a saved token.**

The ceiling is structural. The two biggest parts of a project prompt are the
file context (in the system prompt) and the recent turns, and the guardrails
protect both by design. Only mid-history prose is eligible. **If the bytes that
matter are files plus a long tail of recent turns, no extractive compressor can
help much** — a real budget cut would have to come from retrieval (send only the
files a turn needs).

## Restoration

Every accepted compression stores, on the chat record:

```js
chat.compressedOriginals = [{
  at, ratio, pct,
  messages,   // the complete original array
  verbatim,   // just the turns that were shortened, keyed by position
}]
```

The newest 10 entries are kept. `ccRestore(store)` returns a copy of
`store.messages`, so restoration is byte-for-byte by construction. No UI reads
this yet — it is the input for a future "show original" affordance.

## The indicator

One quiet line in the message meta row, in the same faint tone the timestamp
uses:

> Context compressed ~22%

It describes the turn that was just sent. The premium file UI is untouched
(`style.css` gained one rule for `.cmp-note`).

## Disabling it

- Per user: `S.settings.compress = false` turns the layer off and every send
  goes out exactly as built.
- Per call: `ccCompress(messages, { enabled: false })`.
- If `js/compress.js` cannot be imported, the bridge in `app.js` returns the
  messages unchanged. A missing module can never break a send.

## Tests

```
npm run test:compress        # 42 checks
npm run test:compress:e2e    # full stack with jsdom; skips cleanly without it
```

The unit suite asserts the requirements directly: all 11 file names and both
chapter titles still reach the model, the system prompt is byte-identical, the
last 4 messages are byte-identical, `ccRestore()` round-trips byte-for-byte, no
message exceeds 3x, the output is a strict subset (no invented words), and a
full compression of a 32,972-character conversation finishes in about **2 ms**
(budget: 50 ms).
