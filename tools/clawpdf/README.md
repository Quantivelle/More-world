# clawpdf (vendored, MIT)

Zero-dependency PDFium WebAssembly bindings for browser text extraction.

- **Upstream:** <https://github.com/openclaw/clawpdf> (`openclaw/clawpdf`)
- **Version:** 0.3.x (published tarball `clawpdf-0.3.2.tgz`, commit `bbc549d`)
- **Licence:** MIT (see `LICENSE`)
- **Used for:** browser-local PDF text extraction, through `js/extract-pdf.js`
  which loads `dist/browser.js` as a module. `dist/` is the browser-ready ESM
  build from the published npm package (not hand-edited); the Node CLI entry
  (`cli.js`) and the `adapters/` helper are intentionally not vendored.
- **Notes:** the PDFium WebAssembly runtime is vendored in `dist/vendor/`;
  `dist/browser.js` resolves it relative to itself, so the directory must
  stay served as a whole (`server.js` allowlists `tools/clawpdf/dist/**`).
  Text is always extracted with `mode: "text"` and a page cap to keep low-end
  devices in memory; images are never rendered unless a caller asks.
