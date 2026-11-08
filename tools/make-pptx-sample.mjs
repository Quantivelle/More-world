/**
 * make-pptx-sample.mjs — one-off fixture builder (development tool, not app code).
 *
 * Writes `templates/sample.pptx`: a three-slide deck whose text boxes hold
 * `{{placeholder}}` tokens. The PPT template-filling module needs a real
 * .pptx to parse, and this keeps that fixture reproducible from source
 * instead of committing an untraceable binary.
 *
 * It is the ONLY place in this repository that builds slides from code.
 * The shipped app never builds slides — it fills existing templates.
 *
 * Run:  node tools/make-pptx-sample.mjs
 */

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generatePresentation } from "@office-open/pptx";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A text box: `{{token}}` strings are what the filler replaces. */
function textBox(text, { x, y, width = "18cm", height = "2cm", size = 24 }) {
  return {
    shape: {
      // one paragraph, one run: `{{title}}` stays in a single text run, which
      // is what the patch command's placeholder matcher looks for
      textBody: {
        paragraphs: [{ children: [{ text, fontSize: size, color: "1A1A2E" }] }],
      },
      x,
      y,
      width,
      height,
    },
  };
}

/* Two fixtures so the catalog test has more than one template to loop over. */
const DECKS = [
  {
    file: "sample.pptx",
    slides: [
      {
        children: [
          textBox("{{title}}", { x: "2cm", y: "4cm", height: "3cm", size: 44 }),
          textBox("{{subtitle}}", { x: "2cm", y: "8cm", size: 24 }),
        ],
      },
      {
        children: [
          textBox("{{heading}}", { x: "2cm", y: "2cm", size: 32 }),
          textBox("• {{bullet_1}}", { x: "2cm", y: "5cm", size: 20 }),
          textBox("• {{bullet_2}}", { x: "2cm", y: "7cm", size: 20 }),
          textBox("Presented by the team", { x: "2cm", y: "10cm", size: 16 }),
        ],
      },
      {
        children: [
          textBox("{{closing}}", { x: "2cm", y: "4cm", height: "3cm", size: 40 }),
          // {{title}} appears twice in the deck on purpose: the scanner must dedupe
          textBox("{{title}} — {{date}}", { x: "2cm", y: "8cm", size: 20 }),
        ],
      },
    ],
  },
  {
    file: "sample-brief.pptx",
    slides: [
      {
        children: [
          textBox("{{title}}", { x: "2cm", y: "4cm", height: "3cm", size: 40 }),
          textBox("{{subtitle}}", { x: "2cm", y: "8cm", size: 22 }),
        ],
      },
      {
        children: [
          textBox("{{summary}}", { x: "2cm", y: "4cm", height: "4cm", size: 20 }),
        ],
      },
    ],
  },
];

for (const deck of DECKS) {
  const out = join(ROOT, "templates", deck.file);
  const bytes = await generatePresentation({ slides: deck.slides }, { outputType: "uint8array" });

  if (!(bytes instanceof Uint8Array)) {
    throw new Error(
      `generatePresentation returned ${Object.prototype.toString.call(bytes)}, expected Uint8Array`
    );
  }

  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, bytes);
  console.log(`wrote ${out} (${bytes.length} bytes, ${deck.slides.length} slides)`);
}
