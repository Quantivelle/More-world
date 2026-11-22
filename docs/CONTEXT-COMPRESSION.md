# Context Compression

The app can shorten old prose in a conversation before it is sent to the
model. This document explains what runs, why, what it is not allowed to do,
and how to turn it off.

## Why Headroom was rejected

[Headroom](https://github.com/headroomlabs-ai/headroom) is a Python proxy: it
sits between the client and the provider as a server. OpenChat is a pure
browser app with a deliberately thin server — the browser does the work, the
server only proxies the model call and never sees stored conversations. Adding
a Python proxy would mean a new runtime, a new deployment, a second place where
user content lives, and it would break the "works on a low-end device with no
backend" promise.

So the compression runs **in the browser**, inside the page, with no network
call of its own.

## The engine

[`context-compression-engine`](https://github.com/SimplyLiz/ContextCompressionEngine)
1.0.0 — pure JavaScript, zero dependencies, deterministic, no API calls. It is
**vendored** at `vendor/context-compression-engine/` rather than pulled from a
CDN, so the app keeps working offline and never loads executable code from a
third party at runtime. `js/compress.js` is the thin layer around it.

> **Licence:** the engine is **AGPL-3.0-only**. This project is MIT. Vendoring
> AGPL code into an MIT repository is a licence conflict that must be resolved
> before this ships publicly — either by relicensing the project, obtaining a
> different licence from the author, or replacing the engine with an
> MIT/Apache implementation. This is recorded here so the decision is not lost.
> `THIRD-PARTY-NOTICES.md` lists the component.

## How it works

```
build messages[]  →  ccCompress()  →  verify every message  →  post to /api/chat
                          │                    │
                          │                    └── a message that fails the check
                          │                        is sent verbatim
                          └── originals kept in chat.compressedOriginals
```

`ccCompress` (in `js/compress.js`) is called from `stream()` in `app.js`, after
the message array is built and before the first request. Continuations and
retries reuse the compressed array.

### Guardrails

| Rule | Where |
| --- | --- |
| The `system` role is never handed to the engine | `ccCompress` splits it out first |
| The last **4** conversation turns are re-attached verbatim | `CC_RECENCY` |
| No single message may compress harder than **3x** | `CC_MAX_RATIO` |
| A message must save at least **4%** to be worth rewriting | `CC_MIN_SAVING` |
| Messages under **120** characters are left alone | `CC_MIN_CHARS` |
| Multimodal content (arrays) and tool turns are never touched | eligibility filter |
| **No checkable fact may disappear** | `ccLostFacts()` |

The last rule is the important one. The engine summarises prose, and its own
summaries are **not** guaranteed to keep every detail. Measured on this
codebase, it dropped a `99.95%` SLA figure (its entity regex puts `\b` after
`%`, which can never match, so percentages are never captured) and an email
address inside a long message.

So before a summary is allowed onto the wire, a fact digest is taken from the
original — money, plain numbers, percentages, ids (`#A-4471`), ISO dates and
times, emails, URLs, month-and-day dates, quoted phrases, ALLCAPS acronyms,
`Label:` keys and content words of 7+ letters — and every one of them must
still be present in the summary. If any single fact is missing, that message is
sent verbatim.

That makes the layer lossy in form and lossless in facts: it can only ever save
space on messages where nothing checkable was lost. On fact-dense text
(contracts, figures) it therefore refuses to compress at all, which is the
intended behaviour.

### What it actually saves

Measured by `npm run test:compress` on a realistic multi-file project
conversation (an 11-file `PROJECT CONTEXT` block plus 8 turns of prose):

| | |
| --- | --- |
| Chars | 32,972 → 29,252 |
| Tokens (est.) | ~9,421 → ~8,358 |
| Saving | **11.3%** |
| Engine ratio | 2.27x on the messages it did rewrite |

End to end (`npm run test:compress:e2e`, a 20-turn chat with the mock model):
**24%** of the conversation turns, 2.31x.

The ceiling is structural, not a tuning problem: the two biggest things in a
project chat — the file context (in the system prompt) and the recent turns —
are exactly the two things the guardrails forbid touching. Only mid-history
prose is eligible, and the fact guard refuses much of that.

Measured on a **fact-dense** version of the same conversation (the same 11-file
block, but turns that name figures like `$184,500` and `99.95%`):

| | |
| --- | --- |
| Chars | 19,320 → 19,320 |
| Saving | **0.0%** |
| Latency | 23 ms |

Nothing was compressed at all — and here the refusal comes from the **engine**,
not from the fact guard: it classifies money and percentages as structured
content and leaves those messages verbatim. The guard added no extra refusals
in that run.

So the honest summary is:

- prose-heavy history → **11–24%** saved
- figure-dense history → **0%**, by design, because the alternative is losing a
  number
- the file context, which is usually the largest part of a project prompt, is
  never touched

**If the bytes that matter are files plus a long tail of recent turns, no
summary engine can help much.** A real budget cut would have to come from
retrieval (send only the files a turn needs) rather than from paraphrasing
prose.

## Restoration

Every accepted compression stores, on the chat record:

```js
chat.compressedOriginals = [{
  at, ratio, pct,
  messages,   // the complete original array
  verbatim,   // just the turns that were rewritten, keyed by position
}]
```

The newest 10 entries are kept. `ccRestore(store)` returns a copy of
`store.messages`, so restoration is byte-for-byte by construction. No UI reads
this yet — it is the input for a future "show original" affordance.

## The indicator

One quiet line in the message meta row, in the same faint tone the timestamp
uses:

> Context compressed ~24%

It describes the turn that was just sent. The premium file UI is untouched.

## Disabling it

- Per user, persisted: `S.settings.compress = false` turns the layer off and
  every send goes out byte-for-byte as built. `ccCompress` returns the input
  array untouched.
- Per call: `ccCompress(messages, { enabled: false })`.
- If `js/compress.js` or the vendored engine fails to load for any reason, the
  bridge in `app.js` returns the messages unchanged. A missing module can never
  break a send.

## Tests

```
npm run test:compress        # 27 checks: 11-file scenario, restore, guard, cap, latency
npm run test:compress:e2e    # full stack with jsdom; skips cleanly without it
```

The unit suite asserts the requirements directly: all 11 file names and both
chapter titles still reach the model, the system prompt is byte-identical, the
last 4 messages are byte-identical, `uncompress()` round-trips byte-for-byte,
no message exceeds 3x, and a full compression finishes in about **2 ms** on a
32,972-character conversation (budget: 50 ms).
