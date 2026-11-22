# Structural compression

A lossless re-encoder for the two payload shapes this app actually sends: a
list of records, and a long block of consistently-shaped lines. First-party,
MIT, no dependency, no network, no WebAssembly, no model.

`js/structure.js` · `test-structure.cjs` · meta-row note `.st-note` ·
Settings → **Structural compression**

## Why not `@llmtrim/js`

Measured before writing this, on `@llmtrim/js@0.13.4`:

| | result |
|---|---|
| Download | 3.21 MB wasm (1.11 MB gzipped) — ~2.3× this entire app |
| JSON in a `user` message (120 records) | **0%** — no stage applied |
| JSON in a `tool` message | 72% — but this app never sends `tool` messages |
| Code block, `agent`/`code` | "79%" by **rewriting the code** into `const total{} = …` placeholders |
| Default preset on a document | **1 of 40 lines survived** (86% of the text dropped) |
| Short conversation, `agent` | **−2% to −24%** (payload grew) |
| System prompt | the library **appends** to it |

The engine is real and well built, but its effective path is agent tool-calls,
which this app does not have. The useful idea — `json-crush` — is reimplemented
here under rules that cannot lose a value.

## What it does

Two shapes are recognised. Everything else is returned untouched.

**1. Records.** A JSON array of flat objects, either as the whole message or
embedded in prose:

```
▦ id|customer|region|amount|currency|due|status ⚑ south=①,north=②,USD=③,paid=④
INV-1001|Customer B1|①|537.25|③|2026-02-02|④
```

The field names move into the header once instead of repeating on every row,
and values that repeat many times (`USD`, `paid`, `north`) become one-character
symbols defined in the header. Rows that are identical collapse to `×50`.

**2. Line lists.** A run of ≥8 consecutive lines splitting into the same number
of fields on the same separator, where fields carry a label
(`region north` or `region: north`). The label is hoisted into the header.

## The safety rules

Every one of these is enforced in code and covered by a test.

- The **`system` prompt is never touched**.
- The **last 4 messages are frozen**, verbatim.
- A message must save **≥6%** or it is left byte-identical.
- A table is only emitted if it is **shorter** than the original.
- **Round-trip verification.** `stCompress` decodes its own output and compares
  it to the original before using it. Any mismatch → the original is sent.
  This is not an assertion in a comment; it caught a real bug during
  development (two columns both interning to `①`).
- Unknown fields, nested objects and non-scalar values make a record
  un-tabular → the message is left alone.
- A value containing the separator, a newline or a tab is refused.
- Floats keep exact precision; nothing is rounded (`1/3` and `-98765.4321`
  both survive).
- Hostile input — `null`, `""`, `[[]]`, `[{},{}]`, a 50 000-row array — never
  throws.

## Measured

| payload | before | after | saved |
|---|---|---|---|
| 120 invoice records (JSON) | 15 537 | 5 625 | **64%** |
| 500 inventory rows (JSON) | 33 201 | 9 350 | **72%** |
| 120 records embedded in prose | 15 565 | 5 653 | **64%** |
| 40-line pipe-separated export | 2 793 | 1 831 | **34%** |
| 50 identical records | 2 401 | 55 | **98%** |
| code block | 789 | 789 | 0% — left alone |
| plain prose | 1 100 | 1 100 | 0% — left alone |
| log lines with a repeated prefix | 2 989 | 2 989 | 0% — left alone |

In the real send path (server + mock model, jsdom): a 12 181-char invoice
message went out at 3 463 chars, the meta row read
`Structural compression: 52% saved`, the system prompt and the last four
messages were byte-identical, and `INV-*` / date values were all still on the
wire. Switching it off put the raw JSON back.

## Where the level is shown

Every answer's meta row states the outcome, because silence is
indistinguishable from a broken switch:

| row text | meaning |
|---|---|
| `Compressed 57%` | one or more earlier messages went out as a table; hover for how many |
| `No compression needed` | the request had nothing repetitive to tabulate, so everything was sent verbatim |
| `Compression off` | the switch in Settings is off |

It is stored on the **assistant** message (`m.structural`), not the question,
and the row is repainted when the turn settles — finished, stopped or failed —
so it appears without a reload and survives one.

This was a real bug: the first version recorded the saving on the *asking* user
message and repainted it before the answer streamed, so the next render threw
it away. Users could not see the level on any response.

## What it does not do

- It does not read meaning. It cannot tell which records matter; it keeps all
  of them, every time.
- It will not help a conversation of ordinary prose — there is nothing
  periodic to encode. The saving is for **data**, not for chat.
- It does not touch code, and it does not touch the system prompt.
