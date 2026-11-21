# officeParser (vendored, MIT)

Browser-compatible parser for office formats: DOCX, XLSX, PPTX, ODT, ODS, ODP,
RTF, EPUB and CSV, into a rich AST. Used to clean up and re-render documents
inside the browser.

- **Upstream:** <https://github.com/harshankur/officeParser> (`harshankur/officeParser`)
- **Version:** 8.9.0 (published tarball `officeparser-8.9.0.tgz`, commit `3c53637`)
- **Licence:** MIT (see `LICENSE`)
- **Used for:** parsing the formats above, through `js/extract-office.js`
  which dynamic-imports `dist/officeparser.browser.slim.mjs`.
- **Why the slim bundle:** the slim ESM build is self-contained (no remote CDN
  URLs, no Tesseract OCR engine) so the app stays browser-only and offline-
  capable. OCR is a separate concern and lives in the `litert-ocr` tool.
- **Notes:** the bundle needs a full `Uint8Array` of the file. It is therefore
  guarded by a hard size cap (see `js/extract-reader.js`); files past the cap
  are rejected gracefully instead of exhausting low-end memory. The bundle
  also sets `decompressionLimits`/`maxTableCells` to conservative defaults on
  the adapter side where the library allows it.
