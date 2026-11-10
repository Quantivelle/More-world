/** New kinds are not in the catalog until Step 8. Exercise them independently. */
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { generatePresentation, parsePresentation } from "@office-open/pptx";

export async function verifyNewPptKinds() {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const generator = readFileSync(join(root, "tools/make_pptx_templates.mjs"), "utf8");
  const start = generator.indexOf("const W =");
  const end = generator.indexOf("/* --------------------------------------------------------------- archetypes */");
  const { KINDS, fieldsFor, PALETTES, FONTS } = new Function(generator.slice(start, end) + "\nreturn { KINDS, fieldsFor, PALETTES, FONTS };")();
  const source = readFileSync(join(root, "app.js"), "utf8");
  const previewSource = source.slice(source.indexOf("  function pptNewKindPreviewHtml("), source.indexOf("  function pptDeckPreviewHtml("));
  const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const preview = new Function("esc", previewSource + "\nreturn pptNewKindPreviewHtml;")(esc);
  const dir = mkdtempSync(join(tmpdir(), "ppt-new-kinds-"));
  const localLib = pathToFileURL(join(root, "node_modules/@office-open/pptx/dist/index.mjs")).href;
  const filler = readFileSync(join(root, "js/ppt.js"), "utf8").replace(/"https:\/\/(?:esm\.sh\/@office-open\/pptx@0\.15\.1|cdn\.jsdelivr\.net\/npm\/@office-open\/pptx@0\.15\.1\/\+esm)"/g, JSON.stringify(localLib));
  writeFileSync(join(dir, "filler.mjs"), filler);
  const { fillPptTemplate, fieldsFor: runtimeFields } = await import(pathToFileURL(join(dir, "filler.mjs")));
  const results = [];
  const check = (label, condition) => results.push([label, Boolean(condition)]);
  const luminance = (hex) => {
    const c = hex.match(/../g).map((h) => parseInt(h, 16) / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return c[0] * .2126 + c[1] * .7152 + c[2] * .0722;
  };
  const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); };
  const kinds = ["statement", "heroNumber", "agenda", "qa", "matrix2x2", "pyramid", "flow", "barChart", "splitCallout", "gallery"];
  const oldFetch = globalThis.fetch;
  const fixtures = new Map();
  const entries = [];
  const blockHonesty = "The filler replaces text only. These two kinds use colored placeholder blocks where a real image would go in a premium deck. A user who wants real photos must edit the downloaded .pptx in PowerPoint/Keynote/Google Slides.";
  try {
    for (const kind of kinds) {
      const names = fieldsFor(kind);
      check(`${kind}: runtime vocabulary matches generator`, JSON.stringify(names) === JSON.stringify(runtimeFields(kind)));
      let valid = true, mirror = true, accessible = true;
      for (const p of Object.values(PALETTES)) for (const f of Object.values(FONTS)) {
        const slide = KINDS[kind](names, p, f);
        const sizes = new Set();
        const values = Object.fromEntries(names.map((n) => [n, n === "question" ? "Q&A" : n === "value" ? "42%" : n]));
        const html = preview(kind, values, p, f);
        for (const child of slide.children) {
          const shape = child.shape;
          const x = parseFloat(shape.x), y = parseFloat(shape.y), w = parseFloat(shape.width), h = parseFloat(shape.height);
          valid &&= x >= 0 && y >= 0 && x+w <= 33.868 && y+h <= 19.051;
          // Positions are rounded to 0.001 cm by the generator.
          const positions = [...html.matchAll(/left:([\d.]+)%;top:([\d.]+)%;width:([\d.]+)%;height:([\d.]+)%/g)];
          mirror &&= positions.some((m) => [x,y,w,h].every((v,i) => Math.abs(v - +m[i+1] * (i%2 ? 19.05 : 33.867)/100) < .00051));
          if (!shape.textBody) {
            mirror &&= html.includes(`background:#${shape.properties.fill}`);
            if (shape.properties.geometry === "roundRect") mirror &&= html.includes("border-radius:");
            continue;
          }
          const paragraphs = shape.textBody.paragraphs;
          const runs = paragraphs[0].children;
          valid &&= paragraphs.length === 1 && runs.length === 1;
          const run = runs[0]; sizes.add(run.size);
          valid &&= !run.text.includes("{{") || /^\{\{[^{}]+\}\}$/.test(run.text);
          const enclosing = slide.children.filter((c) => {
            const s = c.shape;
            return !s.textBody && s.properties.fill && parseFloat(s.x) <= x && parseFloat(s.y) <= y &&
              parseFloat(s.x) + parseFloat(s.width) >= x+w-.001 && parseFloat(s.y) + parseFloat(s.height) >= y+h-.001;
          }).at(-1);
          const bg = enclosing ? enclosing.shape.properties.fill : slide.background.fill;
          accessible &&= contrast(run.fill,bg) >= (kind === "splitCallout" && run.size === 18 ? 3 : 4.5);
          if (kind === "heroNumber" || kind === "matrix2x2") accessible &&= contrast(run.fill,p.surface) >= 4.5;
          mirror &&= html.includes(`font-family:${esc(run.font)}`) && html.includes(`font-size:${run.size*100/960}cqw`);
        }
        valid &&= sizes.size <= 3;
      }
      check(`${kind}: bounds, single-run tokens, <=3 sizes (70 palette/font combinations)`, valid);
      check(`${kind}: preview geometry, palette fonts and sizes mirrored`, mirror);
      check(`${kind}: text contrast meets WCAG size thresholds across all palettes`, accessible);
      if (kind === "pyramid") {
        const p = Object.values(PALETTES)[0], slide = KINDS[kind](names,p,FONTS.classic);
        const tiers = slide.children.filter((c) => !c.shape.textBody).map((c) => c.shape);
        check("pyramid: four rounded, centered tiers increase top to bottom", tiers.length === 4 && tiers.every((s,i) => s.properties.geometry === "roundRect" && Math.abs(parseFloat(s.x)+parseFloat(s.width)/2-33.867/2)<.001 && (i===0 || parseFloat(s.width)>parseFloat(tiers[i-1].width))));
      }
      if (kind === "flow") {
        const slide = KINDS[kind](names,Object.values(PALETTES)[0],FONTS.classic);
        const boxes = slide.children.filter((c) => !c.shape.textBody).map((c) => c.shape);
        check("flow: four chips plus three isolated bars, no timeline rule", boxes.length === 7 && boxes.filter((s) => s.height === "2cm").length === 4 && boxes.filter((s) => s.width === "0.4cm" && s.height === "0.15cm").length === 3);
        const tokens = JSON.stringify(slide).match(/\{\{([^{}]+)\}\}/g) || [];
        check("flow: only heading and four labels rendered; details and step5 reserved", tokens.join(",") === ["heading","s1","s2","s3","s4"].map((n)=>"{{"+n+"}}").join(","));
      }
      if (kind === "barChart") {
        const p = Object.values(PALETTES)[0], f = FONTS.classic;
        const slide = KINDS[kind](names,p,f);
        const bars = slide.children.filter((c) => !c.shape.textBody && [p.accent,p.accent2].includes(c.shape.properties.fill)).map((c)=>c.shape);
        const tallest = bars.filter((s)=>s.properties.fill === p.accent2);
        check("barChart: five static bars, unique 8cm hero uses accent2", bars.length === 5 && tallest.length === 1 && parseFloat(tallest[0].height) === 7.92 && bars.every((b)=>parseFloat(b.height)<=7.92));
        check("barChart: only rectangles and single-run text, no chart/table objects", slide.children.every((c)=>c.shape && c.shape.properties.geometry === "rect"));
        const low = Object.fromEntries(names.map((n)=>[n,/^v\d$/.test(n)?"1":"Short"]));
        const high = Object.fromEntries(names.map((n)=>[n,/^v\d$/.test(n)?"9000":"Short"]));
        const rects = (html) => [...html.matchAll(/<div style="([^"<>]+)"/g)].map((m)=>m[1]);
        check("barChart: preview geometry unchanged by numeric value strings", JSON.stringify(rects(preview(kind,low,p,f))) === JSON.stringify(rects(preview(kind,high,p,f))));
        check("barChart: slide and model docs explicitly disclose static mockup", JSON.stringify(slide).includes("Illustrative bar heights") && source.includes("HONEST LIMIT: barChart is a designed mockup, NOT a live chart"));
        check("barChart: dark boundaries maintain >=3:1 graphics contrast in all palettes", Object.values(PALETTES).every((p)=>contrast(p.ink,p.bg)>=3));
      }
      if (kind === "splitCallout" || kind === "gallery") {
        const slide = KINDS[kind](names,Object.values(PALETTES)[0],FONTS.classic);
        const blocks = slide.children.filter((c)=>!c.shape.textBody).map((c)=>c.shape);
        check(`${kind}: visible rounded blocks only, no picture placeholders`, blocks.length === (kind === "gallery" ? 6 : 1) && blocks.every((s)=>s.properties.fill && s.properties.geometry === "roundRect") && slide.children.every((c)=>Boolean(c.shape)));
        check(`${kind}: model documentation discloses text-only filler and manual photo edits`, source.includes(blockHonesty));
      }
      const bytes = await generatePresentation({ slides: [KINDS[kind](names, PALETTES.navy || Object.values(PALETTES)[0], FONTS.classic)] }, { outputType: "uint8array" });
      globalThis.fetch = async (url) => ({ ok: true, json: async () => ({templates:entries}), arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset+bytes.byteLength) });
      const fields = Object.fromEntries(names.filter((n) => !((kind === "agenda" || kind === "flow") && n.endsWith("_detail")) && !(kind === "flow" && n === "s5")).map((n) => [n, n === "question" ? "Q&A" : n === "value" ? "42%" : /^v\d$/.test(n) ? String(Number(n.slice(1)) * 19) : "Test " + n]));
      const file = `test-${kind.toLowerCase()}.pptx`;
      fixtures.set(file, bytes);
      entries.push({id: file.slice(0,-5), file, type: "pptx", useFor: ["splitCallout","gallery"].includes(kind) ? blockHonesty + (kind === "gallery" ? " (visual placeholder — user edits pptx to add photos)" : "") : "Temporary QA entry", slideCount: 1, slides: [{index:0,kind,fields:Object.keys(fields)}]});
      const result = await fillPptTemplate({ template: `test-${kind.toLowerCase()}.pptx`, slides: [{index:0,fields}] });
      const parsed = await parsePresentation(result.blob);
      check(`${kind}: native generate/fill round-trip, no surviving tokens or warnings`, !JSON.stringify(parsed.slides).includes("{{") && result.warnings.length === 0 && result.blob.size > 0);
    }
    // Run the actual sanity page module with throwaway catalog entries.
    // A minimal DOM captures status; this is fill QA, not browser visual QA.
    globalThis.fetch = async (url) => {
      const file = String(url).split("/").pop();
      if (file === "ppt_catalog.json") return {ok:true,json:async()=>({templates:entries})};
      const bytes = fixtures.get(file);
      return {ok:Boolean(bytes),status:bytes?200:404,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
    };
    const elements = {result:{textContent:""},note:{textContent:""}};
    const page = readFileSync(join(root,"sanity_ppt_catalog.html"),"utf8");
    const script = page.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
      .replace(/import \{ fillPptTemplate \} from "[^" ]+";/, "");
    const body = script.slice(0,script.lastIndexOf("    run().catch")) + "await run();";
    await new Function("document","fillPptTemplate",`return (async () => {${body}})();`)({getElementById:(id)=>elements[id]},fillPptTemplate);
    check(`sanity catalog harness: ${kinds.length} temporary kinds fill successfully`, elements.result.textContent.includes(`SUMMARY: ${kinds.length} passed, 0 failed`));
  } finally {
    globalThis.fetch = oldFetch;
    rmSync(dir, { recursive: true, force: true });
  }
  return results;
}
