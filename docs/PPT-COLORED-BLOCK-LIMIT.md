# splitCallout and gallery — catalog adoption requirement

The filler replaces text only. These two kinds use colored placeholder blocks
where a real image would go in a premium deck. A user who wants real photos must
edit the downloaded .pptx in PowerPoint/Keynote/Google Slides.

Do not market these layouts as containing photos. They consist solely of text
and colored rounded rectangles, with no picture objects or picture placeholders.
Gallery is for explicitly requested documentation only.

## Step 8 requirement

No production templates adopt either kind yet. When they do, append the full
honesty note above to each adopting template's `useFor` source value in
`tools/make_pptx_templates.mjs`; regenerate the catalog rather than editing JSON.
For gallery, also include exactly:

> (visual placeholder — user edits pptx to add photos)

The temporary QA catalog entries already carry these disclosures.

## Approved geometry and accessibility

Gallery uses span(3) blocks at colX(0/4/8), retaining the wider grid gaps rather
than the conflicting 0.3 cm specification. Each 4 cm block has its caption
0.8 cm below it. Captions use ink instead of low-contrast muted palette colors.
SplitCallout uses span(7) text and a span(5) accent2 block; the 18 pt callout
label uses ink, which passes the 3:1 large-text threshold across all palettes.
