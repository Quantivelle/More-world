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

Six shapes are recognised. Everything else is returned untouched.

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
of fields on the same separator. This is the shape that extracted files
actually have, so it is what makes an attachment compressible:

- A **header row** is detected and used for the field names instead of
  requiring labels on every line. This is what a CSV, a TSV and a markdown
  table look like. (`id,customer,region,amount` → `id|customer|region|amount`.)
- A **markdown rule row** (`| --- | --- |`) is recognised as formatting and
  skipped, so it is not tabulated as data.
- Outer pipes are stripped before splitting, so `| a | b |` is two fields, not
  three with a stray pipe in the first.
- Separators are tried in order of how unambiguous they are: ` | `, ` — `,
  ` – `, ` ; `, ` :: `, tab, two spaces, `;`, `,`, `|`, and finally a single
  space. A bare space is only accepted for a **wide** row (4+ fields), so
  ordinary prose cannot qualify.
- Labels are understood as both `Label: value` and `label=value`, which is
  what a log line looks like (`level=info service=api latency=20ms`).

**3. JSON lines.** One object per line (`{"id":1,...}` repeated), the shape many
exporters, logs and tool results emit. The objects are tabulated by the same
verified path as a JSON array, and any text above or below the run is kept
byte-identical.

**4. Headerless exports.** `1001|Acme|north|500.00` repeated, with no header row
and no labels. There is nothing to hoist — but the columns repeat the same few
values, so interning them still pays. This route requires a wide block (3+
columns), at least 16 rows, and at least half the columns repeating. Bullets and
code are excluded by pattern, because both split into repetitive-looking
columns once you split on a space.

**5. Multi-line records.** A heading line followed by indented `key: value`
lines, repeated. No single line holds a record, so the line table cannot see
it:

```
Item 7
  region: north
  amount: 1007
  status: paid
```

Requires ≥6 records with exactly the same keys, and is verified by decoding
before use.

## Files and other context

An attached file is compressed **where it is appended to the request**, not by
the history pass. The reason is the freeze rule: an attachment almost always
rides on the newest user message, and the last 4 messages are verbatim, so the
history pass could never reach it. A file's text is bulk data rather than
words the user typed, so it is offered to the codec on its own.

- The user's typed words and the file's name are never altered.
- A file the codec cannot describe is passed through exactly as extracted.
- The saving is folded into the figure on the answer, and the note says it was
  the attachment that was tabulated, rather than claiming earlier messages
  were rewritten.

This matters in practice: before file text was routed this way, a chat whose
only bulk data was an attachment always read **No compression needed** — which
was true of the chat history and completely misleading about the request.

## The safety rules

Every one of these is enforced in code and covered by a test.

- The **`system` prompt is never touched**.
- **Ordinary conversation is never rewritten.** The last few messages are
  protected from being re-encoded as conversational text — but a message that
  is mostly PAYLOAD is packed wherever it sits, including the newest one. That
  distinction matters: bulk data almost always arrives on the newest message,
  so freezing it by age meant the one message worth compressing was the one
  never looked at.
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
| JSON array, pretty (120 records) | 15 252 | 2 400 | **84%** |
| JSON lines, one object per line | 6 849 | 1 507 | **78%** |
| log lines, 120 | 9 249 | 2 312 | **75%** |
| JSON array, compact (120) | 7 571 | 1 968 | **74%** |
| PDF labelled lines, 120 | 8 059 | 2 821 | **65%** |
| multi-line records, 120 | 6 489 | 2 920 | **55%** |
| markdown table, 120 rows | 2 694 | 1 267 | **53%** |
| headerless semicolon rows | 2 849 | 1 795 | **37%** |
| headerless pipe rows | 3 195 | 2 140 | **33%** |
| emoji/accented table | 3 449 | 2 483 | **28%** |
| TSV, 120 rows | 1 706 | 1 245 | **27%** |
| CSV, 120 rows + header | 3 888 | 3 033 | **22%** |
| code block | 789 | 789 | 0% — left alone |
| plain prose | 2 760 | 2 760 | 0% — left alone |
| bullet list | 529 | 529 | 0% — left alone |

Every one of those was decoded and compared to its source; no number was lost.

A CSV gains less than a PDF export of the same data because a CSV is already
close to a table: the field names appear once and there is no `amount:` label
repeating on every line. The gain there is the interning of repeated values
(`north`, `paid`), not the removal of labels.

In the real send path (server + mock model, jsdom): a 12 181-char invoice
message went out at 3 463 chars, the meta row read `Compressed 72%`, the
system prompt and the last four messages were byte-identical, and `INV-*` /
date values were all still on the wire. Switching it off put the raw JSON back.

The row text is exactly `Compressed N%` — there is no `Structural compression:`
prefix, and the note sits on the **answer**, not on the question that carried
the file. Hover it for what was packed.

## Where the level is shown

Every answer's meta row states the outcome, because silence is
indistinguishable from a broken switch:

| row text | meaning |
|---|---|
| `Compressed 57%` | the request went out smaller; hover for whether it was earlier messages or an attached file |
| `No compression needed` | the request had nothing repetitive to tabulate, so everything was sent verbatim |
| `Compression off` | the switch in Settings is off |

It is stored on the **assistant** message (`m.structural`), not the question.

**In real time.** The figure is known before the answer starts, because
compression runs before the request goes out. So the row is painted the moment
the answer appears, not when the turn ends, and it is repainted when the turn
settles — finished, stopped or failed — so it survives a reload. Watching a
long answer arrive, you can see how much of the request was packed before the
first word is written.

This was a real bug: the first version recorded the saving on the *asking* user
message and repainted it before the answer streamed, so the next render threw
it away. Users could not see the level on any response.

## What it does not do

- It does not read meaning. It cannot tell which records matter; it keeps all
  of them, every time.
- It will not help a conversation of ordinary prose — there is nothing
  periodic to encode. The saving is for **data**, not for chat.
- It does not touch code, and it does not touch the system prompt.
- It does not rewrite the user's typed words, and it never changes a file's
  name. Only a file's extracted text is re-encoded, and only when the result
  decodes back to the same values.
- Image-only attachments have no text to pack. A scanned PDF with no text
  layer yields nothing to compress, and is sent as extracted.
