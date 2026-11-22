# Third-Party Notices

OpenChat ships browser-side file-extraction tools in `tools/`. This file is the
root-level license registry for those vendored components — OSS forks should
read this first. Each entry lists the library, version, license, and source URL.
Per-directory licenses and notices ship alongside each tool.

| Library | Version | License | Source |
| --- | --- | --- | --- |
| context-compression-engine | 1.0.0 | **AGPL-3.0-only** ⚠ | https://github.com/SimplyLiz/ContextCompressionEngine |
| clawpdf | 0.3.2 | MIT | https://github.com/openclaw/clawpdf |
| PDFium (vendored by clawpdf) | 7902 | BSD-3-Clause (PDFium Authors) + Apache-2.0 (included components) | https://github.com/paulocoutinhox/pdfium-lib/releases/tag/7902 — canonical license: https://pdfium.googlesource.com/pdfium/+/refs/heads/main/LICENSE |
| officeParser | 8.9.0 | MIT | https://github.com/harshankur/officeParser |
| litert-ocr | 0.2.2 | Apache License 2.0 | https://github.com/john-rocky/litert-ocr |
| LiteRT.js | 2.5.3 (runtime, not vendored) | Apache License 2.0 | https://github.com/google-ai-edge/litert-js |
| PP-OCRv6-Small-LiteRT (model, runtime fetch) | revision a9b2febf2022fdd48ac2b5522115d6db3f8e214e | Apache License 2.0 | https://huggingface.co/litert-community/PP-OCRv6-Small-LiteRT |

## clawpdf — MIT

`tools/clawpdf/` vendors **clawpdf 0.3.2** (MIT), which drives a Mozilla-PDF.js-style
browser build (the `pdfium.esm.js`/`pdfium.esm.wasm` runtime). Full MIT text:
`tools/clawpdf/LICENSE`.

## PDFium — BSD-3-Clause + Apache-2.0

The vendored WASM runtime inside `tools/clawpdf/vendor/` is Google's **PDFium**
via the `pdfium-lib` build (release 7902, asset `wasm.tgz`):

- BSD-style terms for the PDFium Authors (copyright 2014 The PDFium Authors)
- Apache License 2.0 for included components

Fuller texts and the Chromium/PDFium third-party notice:
- `tools/clawpdf/PDFIUM-LICENSE` (BSD-style terms + Apache-2.0 terms, verbatim)
- `tools/clawpdf/THIRD_PARTY_NOTICES.md` (vendored binary hash, loader provenance)

Canonical upstream license:
https://pdfium.googlesource.com/pdfium/+/refs/heads/main/LICENSE

## officeParser — MIT

`tools/officeParser/` vendors **officeParser 8.9.0** (MIT) as a Slim browser
bundle. Full MIT text: `tools/officeParser/LICENSE`.

## litert-ocr — Apache License 2.0

`tools/litert-ocr/` is provenance-only (not vendored — the runtime + model are
fetched at first-run time). Full Apache-2.0 text: `tools/litert-ocr/LICENSE`.
Upstream NOTICE (copied from the npm package, credits Google AI Edge Authors:
the ink.ts functions columnInkProfile, splitByInk, windowSeparator and the
	CJK_EDGE pattern are copied from samples/web_demos/chrome_extension/src-ocr/ocr-pipeline.js):
`tools/litert-ocr/NOTICE`.

At run time, the first-run fetch path pulls from jsDelivr / Hugging Face:
- LiteRT.js — `@litertjs/core` 2.5.3 (Apache-2.0), pinned at
  `https://cdn.jsdelivr.net/npm/@litertjs/core@2.5.3/...`
- PP-OCRv6-Small-LiteRT model — Hugging Face revision
  `a9b2febf2022fdd48ac2b5522115d6db3f8e214e` (Apache-2.0)
- WebGPU recognizer revision `63ecbbec38c1cf8338ff3f0e6bf967caf7d2d25d` (Apache-2.0)

## Emscripten loader

`pdfium.esm.js` (inside `tools/clawpdf/vendor/`) is an Emscripten-generated
loader from the pdfium-lib build, distributed as part of the PDFium runtime —
covered by the PDFium notices.

## Upstream attribution note

- clawpdf: MIT, Copyright (c) 2026 openclaw
- officeParser: MIT, Copyright (c) 2019 Harsh Ankur
- litert-ocr: Apache-2.0, Copyright 2026 john-rocky
- LiteRT.js: Apache-2.0, Copyright 2024-2026 Google
- PP-OCRv6-Small-LiteRT: Apache-2.0, converted from PaddlePaddle PP-OCRv6 Small
  (Apache-2.0) — see `tools/litert-ocr/NOTICE`

## context-compression-engine — AGPL-3.0-only ⚠

`vendor/context-compression-engine/` vendors **context-compression-engine 1.0.0**
(AGPL-3.0-only) verbatim from the published package `dist/`, with its `LICENSE`
alongside. It is loaded at runtime by `js/compress.js`.

**This licence does not match this project's MIT licence.** Shipping AGPL code
inside an MIT project is a conflict that must be resolved before public release
— relicense the project, get a different licence from the author, or replace the
engine. Recorded in `docs/CONTEXT-COMPRESSION.md` as well so the decision is not
lost. The vendored copy is otherwise unmodified.
