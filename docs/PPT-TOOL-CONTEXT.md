# PowerPoint Tool — Strategic Context Brief

**Audience:** an AI planner picking up design work on the deck generator.
**Status of the codebase:** green. `npm run check` clean, 74/74 templates fill with zero unfilled
placeholders and zero warnings, 49/49 app checks pass. Everything below was measured on the
checkout, not recalled.
**Purpose of this file:** give one reader the entire mental model — product, pipeline, contracts,
inventory, measured quality, and the decisions that are still open — so design work starts from
facts instead of re-discovery.

---

## 1. The one-paragraph situation

This is **OpenChat**, a zero-build, zero-dependency Node chat client (`server.js` serves static
files; `app.js` is one large browser script). It ships three document tools — Word, PDF, and
PowerPoint. The PowerPoint tool does **not** build slides at runtime. Instead a dev script bakes
**74 designed `.pptx` templates** into `templates/`, each carrying `{{placeholder}}` text runs. An
LLM picks one template id and writes content for each of its slides; the browser loads the pinned
`@office-open/pptx@0.15.1` library from a CDN and **replaces only the placeholder text**. The user
downloads a real, native `.pptx`.

That architecture is the single most important fact in this document. **Design happens at build
time, in `tools/make_pptx_templates.mjs`, and nowhere else.** The model cannot reflow, resize, or
choose fonts. Whatever the template looks like is what 74 decks' worth of users will see. Design
freedom therefore comes from *adding and refining slide compositions in the generator* — not from
prompting.

---

## 2. The pipeline, end to end

```
tools/make_pptx_templates.mjs          ← THE DESIGNER'S FILE (single source of truth)
   ├── PALETTES (14)  FONTS (5)
   ├── KINDS (10 layout builders)
   ├── ARCHETYPES (14 deck sequences)
   └── TEMPLATES (74 rows: id, name, category, useFor, archetype, palette, font)
                │  node tools/make_pptx_templates.mjs
                ▼
templates/<id>.pptx  +  templates/ppt_catalog.json      ← generated together, can never drift
                │  server.js serves them (PUBLIC_FILES + TEMPLATE_FILE_RE)
                ▼
app.js  ── loadPptCatalog() ──►  PPT_CATALOG_TEXT injected into PPT_TOOL_DOC (the system prompt)
        ◄── model replies with ONE pptx-fenced JSON: {template, filename, slides[{index, fields}]}
                ▼
app.js  columnPpt/buildPptPlan → js/ppt.js  fillPptTemplate(plan)
                │                    parse → per-slide known placeholders → one `replace` command per field
                │                    → patchPresentation(commands) → Blob
                ▼
   card under the reply: HTML preview drawn from the catalog palette + "Download" (nothing auto-downloads)
```

### Failure ladder (already built — do not weaken it)

1. `fillPptTemplate` patches **one batch**; if the library refuses, it retries **field by field** so
   one bad field never kills the deck (`js/ppt.js`, step 7).
2. A field the template does not contain is **warned and skipped**, never thrown.
3. If the filler module itself cannot load, `buildPptxInCode()` in `app.js` (~L7430) falls back to
   the legacy `pptx.js` (PptxGenJS, AI-authored `design` JSON) so the user still gets a file —
   but it **cannot use the chosen template**, and it produces a generic deck. This is the fallback,
   not the product. Any design work that only ships through `fillPptTemplate` should be assumed
   invisible on that path.
4. If the model writes fewer slides than the template has, a repair nudge (`app.js` ~L1905) asks it
   to re-emit the whole deck in one block. Template slide count is the contract.

---

## 3. File map — who owns what

| File | Role | May a designer change it? |
|---|---|---|
| `tools/make_pptx_templates.mjs` | **The design system.** Palettes, fonts, 10 layout builders, 14 archetypes, 74 template rows. Also regenerates the catalog. | **Yes — this is the work.** |
| `templates/*.pptx`, `templates/ppt_catalog.json` | Build output. Generated, committed. | Never hand-edit; regenerate. |
| `js/ppt.js` | Browser filler. Pinned lib, guard rules, warning logic. | Only with a very good reason; it is the load-bearing runtime. |
| `app.js` L4239–4292 | `PPT_TOOL_DOC` — the model-facing instruction + field vocabulary. | Yes, when kinds or rules change. |
| `app.js` L4295–4380 | Catalog load, id normalisation, catalog→prompt text. | Rarely. |
| `app.js` L6634–6835 | HTML deck preview (`pptDeckPreviewHtml`). Must mirror the pptx layouts. | Yes — it must be updated with any new kind, or the card lies. |
| `app.js` ~L7410–7560 | Filler loader, plan build, code-built fallback. | No. |
| `tools/verify-pptx-templates.mjs` | Fills all 74, asserts no placeholder survives, slide count matches, zero warnings. | **No — extend only.** |
| `tools/verify-ppt-app.mjs` | Lifts functions out of `app.js` text and tests payload parsing. | Extend only. |
| `pptx.js` | Legacy PptxGenJS deck builder (designer JSON path / fallback). | Frozen unless the fallback is being redesigned. |
| `sanity_ppt_*.html`, `sanity_pptx_import.html` | Browser manuals: catalog→fill, fill+download, parse, import. | Yes, they are the visual QA harness. |

### Commands

```bash
npm install                       # devDeps only: @office-open/pptx 0.15.1, easy-template-x, pdf-lib, pdfkit
npm run check                     # node --check on every JS/mjs file
npm run generate:pptx-templates   # rebuild all 74 .pptx + ppt_catalog.json   ← after every design edit
npm run verify:pptx-templates     # fill all 74, assert 0 placeholders left, 0 warnings
npm run verify:ppt                # 49 app-level parser checks
npm start                         # serve; open sanity_ppt_catalog.html for visual QA
```

**Nothing is done until `generate:pptx-templates` then `verify:pptx-templates` both pass.**

---

## 4. The design system as it exists today

### Canvas

`sldSz cx=12192000 cy=6858000` EMU → **13.333 × 7.5 in → 16:9 exactly**.
At 1920×1080 px rendering that is **2 px per point** (960 pt wide). Use that conversion when
thinking in pixels: a 26 pt heading is 52 px on a 1920 canvas.

Margins are a single constant: `M = 2.2 cm` on a 33.867 cm slide = **6.5 % each side**, content
width `CW = 29.467 cm`. There is **no gutter token and no column system** — every builder hard-codes
fractions: `(CW - 1.2)/2 = 14.13`, `(CW - 2.4)/3 = 9.29`, `(CW - 3.0)/4 = 7.17 cm`.
Every content slide also carries a 0.75 cm full-bleed accent rule at the bottom (`footer()`).

### Palettes (14)

`midnight, graphite, ocean, indigo, plum, forest, emerald, teal, copper, amber, slate, sunset, ruby, blush`

Each is `{bg, ink, muted, accent, accent2, surface}`. **`bg` is always `FFFFFF`** — all 74 templates
are light-background documents with dark ink; `accent`/`ink` are used as dark full-bleed panels on
title / section / quote / closing slides. There is no dark theme and no tinted-background option.

### Font sets (5)

| set | heading | body |
|---|---|---|
| `classic` | Georgia | Arial |
| `modern` | Segoe UI | Calibri |
| `editorial` | Cambria | Calibri |
| `refined` | Garamond | Verdana |
| `technical` | Trebuchet MS | Trebuchet MS |

All are **system fonts that render identically in PowerPoint, Keynote and Google Slides**. That is a
deliberate premium-vs-safety trade-off: no embedded fonts, no download dependency, no reflow risk —
but also no distinctive typography. Any proposal to add a display face must account for the fact
that the deck may open on a machine that has never seen it.

### The 10 slide kinds (the entire composition vocabulary)

| kind | composition | shapes | sizes used |
|---|---|---|---|
| `title` | dark accent panel, accent2 spine, 40 pt title / 18 / 12 | 5 | 40/18/12 |
| `section` | dark ink panel, 34 pt title + note | 4 | 34/15 |
| `bullets` | 26 pt heading + N bullet lines ("• " typed into the run) | 6–8 | 26/15 |
| `twoCol` | heading + two surface cards (title + body each) | 9 | 26/17/13 |
| `stats` | heading + three cards, 34 pt value over 13 pt label | 15 | 26/34/13 |
| `compare` | heading + one accent card vs one surface card | 9 | 26/18/13 |
| `timeline` | heading + horizontal rule + four cards, numbered keylines | 20 | 26/15/12 |
| `table` | heading + drawn header row + zebra rows + text boxes (**not** a real table) | ~21 | 26/13/12 |
| `quote` | dark accent panel, 24 pt italic pull-quote + attribution | 4 | 24/14 |
| `closing` | dark ink panel, 36 pt + subtitle + contact | 5 | 36/16/12 |

Two facts worth holding onto:

- **`twoCol` and `compare` are the same geometry** with a different fill on the left card. Ten named
  kinds are really **nine distinct compositions**.
- **`table` is drawn with rectangles**, not `<a:tbl>`. This is why the "no placeholder inside tables"
  v1 rule is satisfiable at all — and it is also why the table cannot be restyled as a native table
  later without breaking the filler.

### The 14 archetypes and their 74 skins

An archetype is a fixed slide sequence (`[kind, prefix, extra]` tuples). Every template is
`archetype × palette × font`, so the catalog is **14 deck designs wearing 74 name/palette skins**
(avg 8.4 slides, 7–10 range, 623 slides total).

| archetype | templates | archetype | templates |
|---|---|---|---|
| report | 10 | launch | 3 |
| pitch | 8 | case | 2 |
| portfolio | 8 | keynote | 2 |
| sales | 7 | webinar | 1 |
| training | 7 | strategy | 5 |
| project | 6 | marketing | 5 |
| lesson | 5 | research | 5 |

Kind frequency across all 623 slides: `bullets 132 (21.2 %)`, `twoCol 82`, `title 74`,
`closing 74`, `stats 70`, `timeline 61`, `table 56`, `compare 30`, `quote 25`, `section 19`.

**All 14 archetypes open with `title`, then either a `section` divider or `bullets`, and every one
of the 74 templates reaches a `bullets` slide by index 2** (55 at index 1, 19 at index 2). Eleven of
the 14 archetypes use `bullets` twice. That is a structural fact, and it is the core of the premium
audit in §7.

---

## 5. The placeholder contract (do not break)

### Runtime plan shape

```json
{ "template": "pitch-deck",
  "filename": "acme-pitch.pptx",
  "slides": [ { "index": 0, "fields": { "title": "…", "subtitle": "…", "date": "…" } } ] }
```

- `template` is a **bare file name** under `./templates/` — no `/`, no `\`, no `.`/`..`
  (path-traversal guard in `js/ppt.js`). The model may send a bare id; `pptTemplateKey()` resolves it.
- `slides[].index` is zero-based and **optional** — missing indexes fall back to array position.
- Unknown field → **warned and skipped**. `null`/object values → warned and skipped. Nothing throws.
- Field names are **per kind, never per template or position** (`fieldsFor()`). Two `bullets` slides
  in one deck reuse `b1…b4`; correctness comes solely from the slide index.

### Field vocabulary (also published to the model in `PPT_TOOL_DOC`)

| kind | fields |
|---|---|
| title | `title, subtitle, date` |
| section | `section_title, section_note` |
| bullets | `heading, b1…bN` (N = 3 or 4) |
| stats | `heading, s1_label, s1_value, s2_label, s2_value, s3_label, s3_value` |
| twoCol / compare | `heading, left_head, left_body, right_head, right_body` |
| timeline | `heading, t1, t1_detail … t4, t4_detail` |
| table | `heading, col1, col2, col3, r1c1…rNc3` (N = 4) |
| quote | `quote, author` |
| closing | `title, subtitle, contact` |

### Verified placeholder hygiene (measured on the 74 built decks)

- **3,652 runs contain a placeholder. Zero runs contain two placeholders.** The continuous-keystroke
  rule is satisfied everywhere; autocorrect cannot split a token because no token shares a run with
  another token.
- Prefixes *are* allowed in the same run: `bullets` uses `"• {{b1}}"` and `quote` uses
  `“{{quote}}”`, and both fill correctly through `patchPresentation`. This is a **proven capability**
  — a designer can put ornament, numbering, or units in the run beside a token.
- **Zero pictures, charts, native tables, groups, connectors, or OLE objects** in all 623 slides.
  The v1 constraint is currently met by construction, not by luck.
- No slide carries a duplicated field name.

### Library pin

`@office-open/pptx@0.15.1`, loaded from esm.sh with jsDelivr as the second host, imported lazily.
**The `commands`/`patchPresentation` API exists only in 0.15.x** — `0.14.6` has no `commands`. The
verifier hard-fails if the pinned specifier changes. Never "upgrade for security" without re-proving
the replace API.

### Serving constraints

`server.js` exposes only `PUBLIC_FILES` (now including `js/ppt.js`) plus anything matching
`TEMPLATE_FILE_RE = /^templates\/[a-z0-9][a-z0-9_-]*(\.docx|\.pdf|\.pptx|\.json)$/` and
`JS_FILE_RE = /^js\/[a-z0-9][a-z0-9._-]*\.js$/`.
So: **template ids must be lowercase `a–z 0–9 _ -` only**, and a new module must be added to
`PUBLIC_FILES` *and* `sw.js` precache or it will 404 in production.

---

## 6. What the tool does well today (do not regress)

- Real, native, editable `.pptx` — no HTML screenshots, no images of slides.
- Fully offline-capable runtime apart from the pinned library CDN; no server-side generation.
- Deterministic design: the deck a user downloads matches the card preview, because both read the
  same catalog entry (`colors`, `fonts`, `slides[]`).
- Graceful degradation at four levels (see §2). A bad model reply still yields a file.
- Catalog generated from the same source as the binaries — the model's slide map can never disagree
  with the file on disk.
- Consistent typographic discipline: every slide uses ≤ 3 font sizes (verified), and all text is a
  single run in a single paragraph, so PowerPoint never applies unexpected inherits.

---

## 7. Audit against the Premium Contract (six rules)

This is the honest gap analysis. Verdicts are based on measurement, with the method named.

| # | Rule | Verdict | Evidence |
|---|---|---|---|
| 1 | **Grid** — 12 columns, fixed margins, nothing free-floating | **FAIL** | One margin constant `M=2.2 cm (6.5 %)`, then hard-coded fractions `(CW−1.2)/2`, `(CW−2.4)/3`, `(CW−3.0)/4`. With a 12-col / 0.4 cm-gutter module the unit is 2.09 cm; implemented widths (14.13 / 9.29 / 7.17) are 6.76 / 4.44 / 3.43 modules — no integer alignment, no shared gutter token. Cards start at `M + i*(w+1.2)` where 1.2 ≠ 0.4×3. |
| 2 | **Whitespace** ≥ 15–20 % | **PASS, but for the wrong reason** | Measured empty area by shape bounding box: 44.8 % (twoCol/compare) to 72.5 % (section) — all ≥ 20 %. But `bullets` reserves oversized boxes and still leaves a **dead band**: bullets begin at y=5.5 cm and end at 13.3 cm on a 19.05 cm slide, with the footer at 18.3 cm — **a 5.0 cm band, 26 % of slide height, is empty at the bottom only**. The deck is not airy-balanced; it is top-heavy and underfilled. Real ink coverage on those slides is **4.6 %**. |
| 3 | **Hierarchy** — one dominant element per slide | **FAIL on 5 of 9 compositions** | `title` (40 pt), `stats` (34 pt values), `quote` (24 pt pull-quote), `section`/`closing` have a hero. `bullets`, `twoCol`, `compare`, `table`, `timeline` are **equal-weight card grids** where the only large object is a 26 pt label. Heading-to-body ratio is 26:15 = **1.73×**; premium decks run 2.2–3×. Every content slide in all 74 templates uses the identical 26/15/13 scale, so no slide type feels distinct. |
| 4 | **Contrast** — dark on light, 3-metre squint | **PASS with two caveats** | Text pairs are dark-on-white or white-on-dark; `bg` is always `FFFFFF`. Caveat A: the 13 pt `muted` label colour drops below 4.5:1 in `graphite` (3.66), `emerald` (4.36), `teal` (4.37), `ocean` (4.47). Caveat B: `accent2` as a *graphic* (0.18–0.32 cm rules, timeline rule) falls below the 3:1 non-text threshold in 7 palettes (`blush` 2.20, `amber` 2.44, `teal` 2.49, `emerald` 2.54, `graphite` 2.58, `slate` 2.77, `sunset` 2.80). |
| 5 | **Type scale** — max 3 sizes/slide | **PASS** | Verified from `sz=` attributes in all 623 slides: max 3, most slides 3, `bullets`/`quote`/`section` 2. Only 5 system font sets, none decorative. |
| 6 | **No default layouts** — no Title-and-Content as primary composition | **FAIL** | `bullets` **is** "Title and Content with a bullet list", and it is the **most common slide in the library: 132 / 623 = 21.2 %**. Every one of the 74 templates reaches a `bullets` slide by index 2 (55 at index 1, 19 at index 2), and 11 of 14 archetypes use it twice. There are no hero-image, hero-number-dashboard, 2×2 matrix, pyramid, agenda, or full-bleed statement archetypes at all. |

### The structural blocker behind rules 1, 3 and 6

Ten kinds that resolve to nine distinct compositions, all text-only, all built from the same two moves
(*dark panel with big text* or *equal cards on white*). A premium marketplace template earns its
price on **visual variety**: image masks, big-number stat pages, chart mockups, icon systems,
section dividers with numbering, asymmetric splits, full-bleed statement slides.

**No sequence of edits inside the current 10 kinds can reach that.** Raising craft buys maybe 15 %;
the ceiling is the taxonomy. That is the strategic decision in §9, and it should be made before any
redesign sprint starts.

### The one runtime risk no design change can fix

Every text box is emitted with `<a:bodyPr/>` — **no autofit, no shrink-on-overflow, no clipping**
(verified: 3,652 occurrences, all empty). Box heights are fixed geometry. Content length is governed
*only* by prose in the prompt ("under 14 words" for bullets). A model that writes a 30-word bullet
overflows visually into the next element and the deck stops looking premium, no matter how good the
template is. Any premium standard has to include either a validation pass on value length in
`js/ppt.js`, or deliberately generous box geometry, or both.

---

## 8. Facts that will otherwise be re-discovered the hard way

1. Editing a template by hand is pointless — `templates/` is generated and the catalog is regenerated
   in the same run. Change the generator or the change evaporates on the next build.
2. The HTML card preview (`pptDeckPreviewHtml`, `app.js` L6634+) is a **hand-written mirror** of the
   pptx layouts. Add a kind and forget this, and the card shows a deck the user does not download.
3. `PPT_TOOL_DOC` (L4239) is the *only* place the model learns the field vocabulary. A new kind is
   invisible to the model until that table is updated, however good the template is.
4. Template ids are restricted to lowercase `[a-z0-9_-]` by the static-file regex.
5. Image-heavy designs are impossible on the content path: the filler replaces text only. A picture
   in a template is decorative furniture, identical in every user's deck — usable for brand marks
   and texture, useless for content.
6. The legacy `pptx.js` path still exists and still ships if the filler fails to load. It uses a
   completely different `design` JSON and PptxGenJS. Do not confuse the two systems.
7. `sanity_ppt_catalog.html` is the fastest end-to-end visual check: it fills every catalog entry in
   the browser and reports per-template failures. Use it before trusting a green CLI.
8. 74 templates is a **merchandising** number, not a design number. 14 designs × palettes.

---

## 9. Open decisions — the planner must choose, not guess

| # | Decision | Options | Recommendation |
|---|---|---|---|
| D1 | **Ceiling: craft or taxonomy?** | (a) refine the 10 kinds only; (b) expand kinds to 20–24; (c) both, kinds first | **(c), kinds first.** Rules 1/3/6 are structural. |
| D2 | **Grid system** | (a) keep fractions; (b) introduce a real 12-col module: `M`, `gutter=0.4 cm`, `col=(CW−11·g)/12`, and rewrite every builder as `span(n)` | **(b).** It is the cheapest change that makes rule 1 true and makes future layouts additive instead of bespoke. |
| D3 | **What replaces `bullets` as the workhorse** | (a) keep bullets but cap at 3 lines and demote to 15 %; (b) replace with *statement + 3 supports*; (c) replace with numbered key-lines / agenda rows | **(b)+(c).** `bullets` must stop being the default composition, but "list of ideas" is a real need — give it a designed form. |
| D4 | **Hero archetypes to add first** | hero-number dashboard (one 96–120 pt figure + 2 supports), image/mask split, 2×2 matrix, pyramid/stack, agenda-numbered, full-bleed statement, KPI row with sparkline placeholders | Prioritise **hero-number** and **full-bleed statement** — they carry rules 3 and 6 at once and need no images. |
| D5 | **Palette and typography ambition** | (a) keep 14 palettes × system fonts; (b) fewer palettes, more typographic contrast (weight/tracking/size jumps), optional display face with a documented fallback stack | **(b)-leaning.** 14 palettes is breadth without distinction; contrast inside one palette is what reads as premium. |
| D6 | **Overflow policy** | (a) prompt instruction only; (b) length validation + truncation warning in `js/ppt.js`; (c) geometry sized for worst case, plus (b) | **(c).** Otherwise every layout is one verbose model away from looking broken. |

### If a requested slide fits no archetype

Do not improvise geometry. Name the nearest existing kind, say explicitly that the request exceeds
the current taxonomy, and ask for a new blueprint (composition + fields + which archetypes use it).
That rule exists because every improvised layout becomes 74 decks' worth of damage.

---

## 10. Definition of done for any design change

1. Geometry expressed in grid spans, not magic numbers; margins unchanged at `M`.
2. Whitespace ≥ 20 % **and** balanced — no single dead band > 15 % of height.
3. One dominant element per slide; heading-to-body ratio ≥ 2.2×; ≤ 3 sizes per slide.
4. All text pairs ≥ 4.5:1 (body) / ≥ 3:1 (large and graphics) — check the specific palette, not the average.
5. Every fillable string is exactly one `{{token}}` inside one run, one paragraph; no token inside a
   table, chart, group, or picture.
6. `npm run check` → `npm run generate:pptx-templates` → `npm run verify:pptx-templates` (74/74,
   0 warnings) → `npm run verify:ppt` (49/49) → visual pass in `sanity_ppt_catalog.html`.
7. `PPT_TOOL_DOC` field table updated, `pptDeckPreviewHtml` updated, catalog regenerated.
8. Slide count per archetype 7–10 unless the blueprint says otherwise; the model is told to fill
   every slide, so a bloated archetype becomes a bloated deck.
