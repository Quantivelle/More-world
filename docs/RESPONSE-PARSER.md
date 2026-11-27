# Response Parser — how fenced tool blocks are found and extracted

**Purpose:** reference for DOCX, PDF and PPTX output-block parsing in
`app.js`. These fences are application text protocols, not provider-native
function calls. Function names, rather than line numbers in older DOC/PDF
examples, are the stable anchors. The application source is canonical; see
`TOOL-INSTRUCTIONS.md` for availability and per-turn activation.

## 1. Architecture

Streaming detects labelled fences and hides machine data behind a skeleton.
Final processing extracts **PPTX first**, then memory, task, PDF and DOC
operations. DOC/PDF/task parsing is tolerant; PPTX uses strict `JSON.parse`
and returns `{ops, clean, summary, error}`. Invalid or incomplete PPTX data
is removed from `clean` but is reported to the user, never repaired into a
presentation. Object and markup validation happen in
`validateSemanticPptxData()` and `validateSemanticPptx()`.

## 2. Fence labels and rendering

`isDocFenceLang`, `isPdfFenceLang` and `isPptxFenceLang` reserve their labels;
`md()`, `visibleDocumentText()` and `visibleDocumentPlan()` hide labelled file
tool payloads even during streaming. `pptx`/`powerpoint` do not collide with
the `html` artifact label. Generic JSON is treated as a deck only when it has
clear deck markers; before those markers arrive it is indistinguishable from
ordinary JSON, which remains visible.

## 3. Streaming detection and continuations

`PPTX_FENCE_RE` recognizes a labelled deck as soon as its label arrives;
`extractPptxOps()` also recognizes clearly deck-shaped generic JSON. An
incomplete deck remains hidden while `unfinishedWork()` asks the model to
continue. The general response loop allows at most 60 continuation rounds and
can stop earlier on repeated non-progress, provider errors, or user cancellation;
this is a finite budget, not unlimited continuation. A completed deck is removed
before counting other fences, so triple backticks inside a JSON string are not
misread as Markdown fence markers. When the turn ends, an incomplete block is an
error unless the user stopped it. The final card refresh removes the skeleton on
success and failure.

---

## 4. `parseOpsBody()` — the tolerant DOC/PDF/task JSON parser (`app.js` L4395)

**PPTX does not use this parser.** For the other tools it is tolerant by
design: strict parse → repaired parse → truncated-JSON
salvage → one-op-per-line → fragment-in-prose. Accepts a single object
or an array of objects.

```js
function parseOpsBody(body) {
    const out = [];
    const raw = String(body == null ? "" : body).trim();
    if (!raw) return out;
    const push = (j) => {
      if (Array.isArray(j)) j.forEach((o) => o && typeof o === "object" && out.push(o));
      else if (j && typeof j === "object") out.push(j);
    };
    const attempt = (txt) => {
      if (!txt) return false;
      let candidates = [String(txt).trim()];
      const trimmed = String(txt).trim();
      if (/^[{[]/.test(trimmed) && typeof findJsonValueEnd === "function") {
        const end = findJsonValueEnd(trimmed, 0);
        if (end > 0) candidates.unshift(trimmed.slice(0, end));
      }
      for (const candidate of candidates) {
      try {
        push(JSON.parse(candidate));
        return true;
      } catch {}
      try {
        push(JSON.parse(repairJson(candidate)));        // trailing commas, single quotes
        return true;
      } catch {}
      /* the block was cut off mid-write: close what is still open and
         keep the head of the document rather than losing it entirely */
      try {
        push(JSON.parse(closeTruncatedJson(candidate))); // balances braces/quotes
        return true;
      } catch {}
      }
      return false;
    };
    if (attempt(raw)) return out;
    // one op per line
    const lines = raw.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("{") || l.startsWith("["));
    for (const l of lines) attempt(l);
    if (out.length) return out;
    // a json fragment hiding in prose
    const m = raw.match(/\[[\s\S]*\]|\{[\s\S]*\}/);
    if (m) attempt(m[0]);
    return out;
}
```

Helpers it relies on (same file): `repairJson()` (trailing-comma /
single-quote repair), `closeTruncatedJson()` (brace/quote balancer for
cut-off streams), `findJsonValueEnd()` (§5).

---

## 5. Shape guard + balanced-JSON scanner (`app.js` L5941–5975)

```js
/* a parsed object that really is a document call, not another tool's op */
const isDocOpPayload = (o) =>
    !!o && typeof o === "object" && o.data && typeof o.data === "object" && !!(o.template || o.filename || o.kind);

/* the document calls in an answer — the block itself never reaches the chat */
function findJsonValueEnd(text, start) {
    if (start < 0 || start >= text.length) return -1;
    const open = text[start];
    if (open !== "{" && open !== "[") return -1;
    const closeFor = { "{": "}", "[": "]" };
    const stack = [closeFor[open]];
    let inString = false;
    let escaped = false;
    for (let i = start + 1; i < text.length; i++) {
      const c = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') inString = false;
        continue;
      }
      if (c === '"') {
        inString = true;
      } else if (c === "{" || c === "[") {
        stack.push(closeFor[c]);
      } else if (c === "}" || c === "]") {
        if (c === stack[stack.length - 1]) {
          stack.pop();
          if (!stack.length) return i + 1;
        } else {
          return -1;
        }
      }
    }
    return -1;
}
```

`findJsonValueEnd` finds where a balanced `{...}` / `[...]` value ends
starting at `start`, skipping braces inside strings. Used for bare-marker
payloads (no fence) and for trimming trailing garbage before parsing.

---

## 6. `extractPdfOps()` (`app.js` L5977 — the simpler template)

Fenced block → ops; unclosed-fence fallback; summary = text after the
block; `clean` has the block removed and whitespace collapsed.

```js
function extractPdfOps(text) {
    const original = String(text == null ? "" : text);
    let s = original;
    const out = [];
    s = s.replace(/```[ \t]*(?:pdf|pdf-form|pdfform)[ \t]*\r?\n?([\s\S]*?)```/gi, (m, body) => {
      const ops = parseOpsBody(body).filter((o) => o && typeof o === "object");
      ops.forEach((o) => out.push(o));
      return ops.length ? "" : m;
    });
    if (!out.length) {
      const open = original.match(/```[ \t]*(?:pdf|pdf-form|pdfform)[ \t]*\r?\n/i);
      if (open) {
        const payload = original.slice(open.index + open[0].length).replace(/```[\s\S]*$/, "");
        parseOpsBody(payload).filter((o) => o && typeof o === "object").forEach((o) => out.push(o));
        if (out.length) s = s.slice(0, open.index).trim();
      }
    }
    const payloadEnd = out.length ? (() => {
      const m = original.match(/```[ \t]*(?:pdf|pdf-form|pdfform)[ \t]*\r?\n?([\s\S]*?)```/i);
      return m ? (m.index + m[0].length) : original.length;
    })() : -1;
    const summary = payloadEnd >= 0 ? original.slice(payloadEnd).replace(/```[\s\S]*$/g, "").replace(/\s+/g, " ").trim() : "";
    return { ops: out, clean: s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(), summary };
}
```

---

## 7. `extractDocOps()` (`app.js` L6004–6132 — hardened, 5 shapes)

1. The documented ```` ```document ```` fence (label aliases:
   `document|docx|word|doc|files`).
2. Document-shaped JSON under ANY fence label (e.g. ```` ```json ````) —
   guarded by `isDocOpPayload` so ordinary code is left alone.
3. Bare `document` marker line + JSON, no fence (bounded by
   `findJsonValueEnd`).
4. ```json / ```js labeled fences carrying template+data.
5. Truncated stream: unclosed fence at end — salvaged through
   `parseOpsBody` → `closeTruncatedJson` (plus a generic-fence variant).

Summary = prose after the consumed block, via
`normalizeDocumentSummary()` (strips fences, "ready" boilerplate, caps
length). Full source:

```js
function extractDocOps(text) {
    const out = [];
    const original = String(text == null ? "" : text);
    let s = String(text == null ? "" : text);
    s = s.replace(/```[ \t]*(?:document|docx|word|doc|files)[ \t]*\r?\n?([\s\S]*?)```/gi, (m, body) => {
      const ops = parseOpsBody(body);
      if (!ops.length) return m; // prose, not a tool call -> leave the block alone
      ops.forEach((o) => out.push(o));
      return "";
    });
    /* Accept a model that correctly emits document-shaped JSON under a
       generic or accidental fence label (for example ```json). Do not strip
       ordinary JSON, code examples, arrays, or task blocks. */
    s = s.replace(/```[^\r\n]*\r?\n([\s\S]*?)```/gi, (m, body) => {
      const ops = parseOpsBody(body).filter(isDocOpPayload);
      if (!ops.length) return m;
      ops.forEach((o) => out.push(o));
      return "";
    });
    /* Some models omit the fence and emit the marker as a plain line:
       document
       {"template":"document",...}
       This format must be stripped too, otherwise the raw JSON leaks into chat. */
    while (true) {
      const plain = /(?:^|\n)[ \t]*(?:document|docx|word|doc|files)[ \t]*(?:\r?\n[ \t]*)?(?=[{\[])/gi.exec(s);
      if (!plain) break;
      const payloadStart = plain.index + plain[0].length;
      let payloadEnd = findJsonValueEnd(s, payloadStart);
      if (payloadEnd < 0) payloadEnd = s.length;
      const ops = parseOpsBody(s.slice(payloadStart, payloadEnd)).filter(isDocOpPayload);
      if (!ops.length) break;
      ops.forEach((o) => out.push(o));
      s = s.slice(0, plain.index) + s.slice(payloadEnd);
      s = s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    }
    /* some models label the block ```json — a payload carrying a template and
       its data is still a document call, so it must not stay in the chat */
    s = s.replace(/```[ \t]*(?:json|json5|javascript|js)[ \t]*\r?\n?([\s\S]*?)```/gi, (m, body) => {
      const ops = parseOpsBody(body).filter(isDocOpPayload);
      if (!ops.length) return m;
      ops.forEach((o) => out.push(o));
      return "";
    });
    /* the answer was cut off mid-block (token cap, provider stop): an
       unclosed fence at the end still carries the call — parse what
       arrived and salvage the truncated JSON */
    if (!out.length) {
      const open = s.match(/```[ \t]*(?:document|docx|word|doc)[ \t]*\r?\n/i);
      if (open && !/```/.test(s.slice(open.index + 3))) {
        parseOpsBody(s.slice(open.index + open[0].length))
          .filter((o) => o && (o.template || o.data))
          .forEach((o) => out.push(o));
        if (out.length) s = s.slice(0, open.index);
      }
    }
    if (!out.length) {
      const generic = s.match(/```[^\r\n]*\r?\n([\s\S]*)$/);
      if (generic && /["']?(template|filename|kind)["']?\s*:/.test(generic[1])) {
        parseOpsBody(generic[1])
          .filter(isDocOpPayload)
          .forEach((o) => out.push(o));
        if (out.length) {
          const start = s.search(/```[^\r\n]*\r?\n/);
          if (start >= 0) s = s.slice(0, start).trim();
        }
      }
    }
    let payloadEnd = -1;
    const fenceRe = /```[^\r\n]*\r?\n([\s\S]*?)```/gi;
    let fenceMatch;
    while ((fenceMatch = fenceRe.exec(original))) {
      const fenceOps = parseOpsBody(fenceMatch[1]).filter(isDocOpPayload);
      if (fenceOps.length) {
        payloadEnd = fenceMatch.index + fenceMatch[0].length;
        break;
      }
    }
    if (payloadEnd < 0) {
      const plainRe = /(?:^|\n)[ \t]*(?:document|docx|word|doc|files)[ \t]*(?:\r?\n[ \t]*)?(?=[{\[])/gi;
      const plainMatch = plainRe.exec(original);
      if (plainMatch) {
        const payloadStart = plainMatch.index + plainMatch[0].length;
        const end = findJsonValueEnd(original, payloadStart);
        if (end > payloadStart && parseOpsBody(original.slice(payloadStart, end)).filter(isDocOpPayload).length) {
          payloadEnd = end;
        }
      }
    }
    if (payloadEnd < 0) {
      const genericOpen = original.search(/```[^\r\n]*\r?\n/i);
      if (genericOpen >= 0 && !/```/.test(original.slice(genericOpen + 3))) {
        payloadEnd = original.length;
      }
    }
    let summary = "";
    if (out.length && payloadEnd >= 0) {
      summary = original
        .slice(payloadEnd)
        .replace(/^[ \t]*```[ \t]*(?:json|document|docx|word|doc)?[ \t]*\r?\n?/i, "")
        .replace(/```[ \t]*$/gm, "")
        .replace(/```[\s\S]*$/g, "")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
    }
    return {
      ops: out,
      summary: normalizeDocumentSummary(summary),
      clean: s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(),
    };
}
```

---

## 8. Final extraction order

In `stream()`'s final processing, `extractPptxOps(acc)` runs first. Its
`clean` goes to `extractOps` → `extractTaskOps` → `extractPdfOps` →
`extractDocOps`. This order prevents the tolerant parsers from interpreting
fields or prose inside slide HTML as a different tool call. The resulting
`clean` becomes the visible answer. Builders run on their own parsed ops.

PPTX parse errors or thrown validation/layout errors set `assistant.error`
and `retryable`, record `pptxerror`, replace any success prose with an error,
and leave no PPTX card. The final status cannot become `done`; the skeleton
is removed. A user-stopped incomplete turn stays stopped. Network failures
also remove pending deck data before rendering plain error text.

`keepFileToolBlocks()` preserves labelled file fences across tool rounds;
`visibleDocumentText()` strips deck data first for clipboard, speech, export
and model history; `visibleDocumentPlan()` hides it while streaming.

## 9. Strict PPTX parsing and compatibility

`extractPptxOps()` scans complete fences and uses `JSON.parse` on the entire
payload. It rejects malformed JSON, missing closing fences, oversized bodies
and multiple deck blocks. It deliberately does not use `parseOpsBody()`,
`repairJson()` or `closeTruncatedJson()`. `findPptxFenceClose()` does not
interpret backticks inside a JSON string as closing fences and recognizes a
standalone closing fence even after an unterminated string.

A `json`, `json5`, `javascript`, `js` or unlabeled fence is claimed only when
`looksLikeSlideDeck()` / `looksLikeSlideDeckText()` find deck markers;
claimed generic blocks are still strict JSON. A normal HTML artifact or
unrelated JSON stays untouched. The supported new payload has exactly
`{filename, html}`; the ten semantic layouts, allowed classes and theme
colours are in `PPT_TOOL_DOC` and the skill.

`validateSemanticPptx()` parses the markup in an inert template, rejects
unsupported elements, attributes, classes and CSS, and stores a validated
snapshot with the `semantic-html-v1` marker. Existing `slide-data-v1` and
unmarked HTML snapshots are not parsed as new model output: preview and
download continue to support them with their original CSS. Both paths
sanitize before DOM insertion. During state loading, a raw PPTX block from
an interrupted reply is kept intact but removed from the input to tolerant
Word/PDF recovery; it is not automatically built. `npm run test:pptx` covers
strict parsing, validation errors, mixed file blocks, legacy snapshots and
export wiring.
