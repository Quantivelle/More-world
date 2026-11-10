# PR description note — barChart v1

**Honest limit:** `barChart` is a designed mockup, not a live chart. The five
bar heights and 0–100 ticks are fixed placeholder geometry. The browser filler
replaces category/value strings verbatim; it does not perform arithmetic or
scale bars to the supplied values. A visible slide disclaimer states this.

When numerical accuracy matters, pair the mockup with the existing `table`
kind or a factual results slide. For real data-scaled bars, users must edit the
PPTX themselves or use `table`. There is no `barChart-fact` kind.

The plot is aligned to `colX(2)` / `span(9)`. With the user's approved local
chart-internals exception, its five bars are equally sized inside that plot,
with 0.25 cm gaps rather than individual slide-grid spans. The middle bar is
fixed at 8 cm and highlighted in `accent2`; the others use `accent`. Ink
boundaries keep bar edges visible in palettes whose accent2 has low contrast.
Chart title uses ink for readable contrast rather than low-contrast muted
palette colors. Text sizes are restricted to 30, 13 and 10 pt.

No production templates or archetypes are added in this step. Include this
limitation prominently when opening a PR; this file does not create a PR.
