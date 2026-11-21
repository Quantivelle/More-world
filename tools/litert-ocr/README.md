# litert-ocr (provenance record, Apache-2.0)

Browser-local OCR for photos, scans and screenshots.

- **Upstream:** <https://github.com/john-rocky/litert-ocr> (`john-rocky/litert-ocr`)
- **Version:** 0.2.2 (published tarball, commit `667c24f`)
- **Licence:** Apache-2.0 (see `LICENSE`, `NOTICE`)

Not vendored, and intentionally so: the library is a thin wrapper around a
34 MB model (Hugging Face, `litert-community/PP-OCRv6-Small-LiteRT`) and a
LiteRT.js 2.5.3 runtime (jsDelivr) that it downloads on first use and caches
in the Cache API. Vendoring the wrapper would change none of that, so the
image tool (`js/extract-image.js`) loads the pinned published build from the
CDN:

```js
const { createWorker } = await import("https://cdn.jsdelivr.net/npm/litert-ocr@0.2.2/+esm");
```

as the CDN-pinned dynamic import the rest of the app uses
(`docx.js`, `pdf.js`, the PPTX exporter). First use downloads ~34–80 MB of
model/runtime files; it is then cached. The wrapper keeps every file on
device — images never leave the browser.

- `README.source.md` is the upstream README (provenance record).
