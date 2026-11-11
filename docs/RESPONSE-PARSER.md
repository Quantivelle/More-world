# Response Parser — how fenced tool blocks are found and extracted

**Purpose:** reference for the fenced-tool-block parsers in `app.js` —
DOCX, PDF and PPTX. Shows the exact regexes and methods each tool uses.
**Scope:** `app.js` with the HTML-to-PPTX pipeline live. Line numbers refer
to that revision and drift; the function names are the stable anchor.

---

## 1. Architecture in one line

Streaming detection via `*_FENCE_RE` (cheap regex on the accumulator) →
final extraction via `extractDocOps` / `extractPdfOps` (fence-label regex
+ `parseOpsBody` JSON parser + `isDocOpPayload` shape guard). Every
extractor returns `{ ops, clean, summary }`:

- `ops` — parsed payload objects, in order.
- `clean` — chat-visible text with the block(s) stripped.
- `summary` — prose found AFTER the block (becomes the card note).

---

## 2. Fence-label helpers + render-side hiding

```js
// app.js L523-527
const isDocFenceLang = (lang) => {
    const l = String(lang || "").toLowerCase().trim();
    return l === "files" || /^(?:doc|docx|docu|document|word|worddoc|worddocument)$/.test(l);
};
const isPdfFenceLang = (lang) => /^(?:pdf|pdf-form|pdfform)$/.test(String(lang || "").toLowerCase().trim());
```

Inside the `md()` renderer (L620–621) tool fences are never rendered —
not even mid-stream:

```js
if (isDocFenceLang(lang)) continue;
if (isPdfFenceLang(lang)) continue;
```

The PPTX parser has the equivalent — `isPptxFenceLang` — plus a shape
guard, `isPptxOpPayload`. It never competes with the artifact language,
because the deck fence label is `pptx`, not `html` (see §9).

---

## 3. Streaming-detection regexes

```js
// app.js L6002
const PDF_FENCE_RE = /```[ \t]*(?:pdf|pdf-form|pdfform)\b/i;

// app.js L6353 — also matches a bare `document` marker line before JSON
const DOC_FENCE_RE =
    /(?:```[ \t]*(?:document|docx|word|doc|files)\b|(?:^|\n)[ \t]*(?:document|docx|word|doc|files)[ \t]*(?:\r?\n[ \t]*)?(?=[{\[]))/i;
```

Used in the stream `paintFrame` (L1963–1980) to flip into "document turn"
mode (hide JSON, show plan + skeleton card):

```js
const detected = DOC_FENCE_RE.test(acc) || extractDocOps(acc).ops.length > 0 ||
    typeof extractPdfOps === "function" && (PDF_FENCE_RE.test(acc) || extractPdfOps(acc).ops.length > 0);
docTurn = detected;
...
const pdfParsed = typeof extractPdfOps === "function" ? extractPdfOps(acc).ops : [];
const parsed = extractDocOps(acc).ops;
const fallbackPlan = parsed.length ? deriveDocumentPlan(parsed[0]) : "";
...
if (pdfDetected) showPdfCreating(assistant, live, chat);
else showDocCreating(assistant, live, chat);
```

---

## 4. `parseOpsBody()` — the shared JSON parser (`app.js` L4395)

Tolerant by design: strict parse → repaired parse → truncated-JSON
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

## 8. The call chain (where extraction runs)

Final extraction in `stream()`'s `finally` (`app.js` L2399–2405),
chained so each stage strips from the previous stage's `clean`:

```js
const { memory: memOps, clean: afterMem } = extractOps(acc);
const { ops: taskOps, clean: stripped } = extractTaskOps(afterMem);
const { ops: pdfOps, clean: afterPdf, summary: pdfSummary } = typeof extractPdfOps === "function"
    ? extractPdfOps(stripped)
    : { ops: [], clean: stripped, summary: "" };
const { ops: docOps, clean: afterDoc, summary: documentSummary } = extractDocOps(afterPdf);
let clean = afterDoc;
```

then the builders (L2456–2467):

```js
let builtDoc = null;
if (docOps.length) {
    showDocCreating(assistant, null, chat);
    builtDoc = await runDocOps(docOps, chat, assistant, documentSummary);
}
let builtPdf = null;
if (pdfOps.length) {
    if (typeof showPdfCreating === "function") showPdfCreating(assistant, null, chat);
    builtPdf = await runPdfOps(pdfOps, chat, assistant, pdfSummary);
}
```

Same strip-everywhere rule the HTML extractor must join:
`keepFileToolBlocks()` (L585, preserves file fences across tool rounds),
`visibleDocumentText()` (L4477, strips tool blocks before
clipboard/speech/export), `visibleDocumentPlan()` (L6356, hides the
block while streaming but keeps the plan).

---

## 9. The ```html collision — how it was solved

The original plan was to reuse the ```html fence for decks, which would
have collided head-on with the artifact renderer: every ```html block
becomes an interactive artifact in the chat. A deck emitted that way would
have been swallowed as an artifact (or vice versa), and the "prose, not a
tool call" rule from §7 would have had no way to tell them apart.

**The label was changed instead.** Decks use `pptx` (or `powerpoint`),
which no other tool claims:

```js
const isPptxFenceLang = (lang) => /^(?:pptx|powerpoint)$/.test(String(lang || "").toLowerCase().trim());
```

Consequences, all shipped:

- **No artifact conflict.** ```html keeps meaning "artifact", untouched by
  the deck path. `md()` skips `pptx` the same way it skips `doc`/`pdf`:

  ```js
  if (isPptxFenceLang(lang)) continue;
  ```

- **A shape guard still exists**, because a shape guard is cheap and the
  cost of being wrong is a garbage card. `isPptxOpPayload` accepts only a
  payload carrying real slide HTML:

  ```js
  const isPptxOpPayload = (o) =>
    !!o && typeof o === "object" && typeof o.html === "string" && o.html.trim().length > 0;
  ```

  Anything else — prose in a ```pptx block, a payload with no `html` — is
  left alone with `return m`, exactly like `extractDocOps`.

- **A second, narrower guard exists for the wrong-label fallback.** Models
  sometimes emit the payload under ```json. `extractPptxOps` recovers that,
  but only when the payload *looks like a deck*:

  ```js
  const looksLikeSlideDeck = (o) =>
    /\.pptx$/i.test(String(o.filename || "").trim()) ||
    /class\s*=\s*["']slide["']/i.test(String(o.html || "")) ||
    /width:\s*960px/i.test(String(o.html || ""));
  ```

  This is what keeps an ordinary ```json block that merely happens to carry
  an `"html"` key from being converted into a presentation. The fallback
  also runs only when the specific pass found nothing (`if (!out.length)`).

- **Order in the `finally` chain** is `pdf → doc → pptx`, each stage
  stripping from the previous stage's `clean`, so `pptx` is the last
  extractor and its `clean` is the visible text. Artifact scanning is
  unaffected because it only ever looks at ```html.

The regression suite pins all of this: `test-pptx-pipeline.cjs` asserts
that an html artifact is not a deck, that unrelated chat JSON survives,
and that a mislabelled deck is still recovered (`npm run test:pptx`).
