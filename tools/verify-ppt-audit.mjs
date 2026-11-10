import { measureHierarchy } from "./verify-ppt-hierarchy.mjs";
/** Step 6 audit: template frequency, bounding-box whitespace, hierarchy, contrast. */
import { measureGridAlignment, verifyGridGuardrails } from "./verify-ppt-grid.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function measurePptAudit() {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const source = readFileSync(root + "tools/make_pptx_templates.mjs", "utf8");
  const api = new Function(source.slice(source.indexOf("const W ="), source.indexOf("async function main()")) + "\nreturn { KINDS, fieldsFor, PALETTES, FONTS, ARCHETYPES, buildDeck };")();
  const { KINDS, fieldsFor, PALETTES, FONTS, ARCHETYPES } = api;
  const catalog = JSON.parse(readFileSync(root + "templates/ppt_catalog.json", "utf8"));
  const hierarchy = measureHierarchy(api, catalog);
  const checks = [];
  const check = (label, value) => checks.push([label, Boolean(value)]);
  for (const r of hierarchy.rows) {
    console.log(`Rule 3 ${r.kind}: ${r.mainSize}/${r.bodySize} = ${r.ratio.toFixed(3)}x; ${r.maxSizes} sizes; ${r.variants} variants. ${r.pass ? "PASS" : "FAIL"}.`);
    check(`hierarchy: ${r.kind} dominant/body >=2.2x and <=3 sizes`, r.pass);
  }
  const grid = measureGridAlignment();
  console.log(grid.summary);
  for (const row of grid.rows) {
    console.log(`Rule 1 ${row.kind}: ${row.aligned} aligned, ${row.unaligned} unaligned, ${row.exceptions} documented exceptions, ${row.decorations} decorations, ${row.insets} inset children. ${row.pass ? "PASS" : "FAIL"}.`);
    for (const failure of row.failures) console.log("  " + failure);
    check(`grid: ${row.kind} measured outer edges and shape-specific exceptions`, row.pass);
  }
  for (const [label, pass] of verifyGridGuardrails()) check(label, pass);
  const counts = {};
  let total = 0;
  for (const entry of catalog.templates) for (const slide of entry.slides) {
    counts[slide.kind] = (counts[slide.kind] || 0) + 1; total += 1;
  }
  const frequency = Object.entries(counts).sort(([a],[b])=>a.localeCompare(b)).map(([kind,count])=>({kind,count,percent:count/total*100}));
  check("audit: bullets frequency <=10%", (counts.bullets || 0)/total <= .1);
  check("audit: no early archetype bullets remain", Object.values(ARCHETYPES).every((rows)=>rows.slice(1,3).every(([kind])=>kind!=="bullets")));
  check("audit: all catalog bullets capped at three", catalog.templates.every((e)=>e.slides.filter((s)=>s.kind==="bullets").every((s)=>JSON.stringify(s.fields)===JSON.stringify(["heading","b1","b2","b3"]))));
  check("audit: agenda catalog excludes reserved detail fields", catalog.templates.every((e)=>e.slides.filter((s)=>s.kind==="agenda").every((s)=>s.fields.length>=5 && !s.fields.some((f)=>f.endsWith("_detail")))));
  const p = PALETTES.midnight, f = FONTS.modern;
  const slide = KINDS.bullets(fieldsFor("bullets", 5),p,f);
  const rects = slide.children.map(({shape:s})=>({x:parseFloat(s.x),y:parseFloat(s.y),w:parseFloat(s.width),h:parseFloat(s.height)}));
  // Exact union area, not a sum that double-counts overlapping text and cards.
  const xs = [...new Set(rects.flatMap((r)=>[r.x,r.x+r.w]))].sort((a,b)=>a-b);
  let occupied = 0;
  for (let i=0;i<xs.length-1;i++) {
    const ranges = rects.filter((r)=>r.x<xs[i+1] && r.x+r.w>xs[i]).map((r)=>[r.y,r.y+r.h]).sort((a,b)=>a[0]-b[0]);
    let sum=0, end=-Infinity;
    for (const [a,b] of ranges) {sum+=Math.max(0,b-Math.max(a,end));end=Math.max(end,b);}
    occupied += (xs[i+1]-xs[i])*sum;
  }
  const emptyPercent = 100*(1-occupied/(33.867*19.05));
  const ranges = rects.map((r)=>[r.y,r.y+r.h]).sort((a,b)=>a[0]-b[0]);
  let end=0,maxBand=0;
  for(const [a,b] of ranges){maxBand=Math.max(maxBand,a-end);end=Math.max(end,b);}
  maxBand=Math.max(maxBand,19.05-end);
  check("audit: bullets empty bounding area 40–60%", emptyPercent>=40 && emptyPercent<=60);
  check("audit: bullets no full-width dead band >15%", maxBand/19.05<=.15);
  const runs = (slide)=>slide.children.flatMap((c)=>c.shape.textBody?.paragraphs.flatMap((p)=>p.children)||[]);
  const bruns=runs(slide);
  check("audit: bullets 32pt bold heading, 14pt supports, three tokens", bruns[0].size===32 && bruns[0].bold && bruns.filter((r)=>/^\{\{b/.test(r.text)).length===3 && bruns.slice(1).every((r)=>r.size===14));
  const ys = slide.children.filter((c)=>c.shape.textBody?.paragraphs[0].children[0].text.startsWith("{{b")).map((c)=>[parseFloat(c.shape.y),parseFloat(c.shape.height)]);
  check("audit: bullets body spans y=5..17", ys[0][0]===5 && ys.at(-1)[0]+ys.at(-1)[1]===17);
  for (const kind of ["twoCol","compare","table","timeline","barChart"]) {
    const r=runs(KINDS[kind](fieldsFor(kind),p,f));
    const heading=r.find((r)=>r.text==="{{heading}}");
    // Subheadings are not body: twoCol/compare body 13, table/timeline 12.
    const bodySize = kind === "table" || kind === "timeline" ? 12 : 13;
    check(`audit: ${kind} 30pt heading, body hierarchy >=2.2x, <=3 sizes`, heading.size===30 && heading.size/bodySize>=2.2 && new Set(r.map((r)=>r.size)).size<=3);
  }
  const lum = (hex)=>hex.match(/../g).map((x)=>parseInt(x,16)/255).map((x)=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0);
  const ratio = (a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
  const contrasts = [];
  for(const name of ["graphite","emerald","teal","ocean"]) {
    const p=PALETTES[name];
    const label=runs(KINDS.stats(fieldsFor("stats"),p,f)).find((r)=>r.text==="{{s1_label}}");
    const onSurface=ratio(label.fill,p.surface),onWhite=ratio(label.fill,p.bg);
    contrasts.push({palette:name,color:label.fill,surface:p.surface,onSurface,onWhite,originalSurface:ratio(p.muted,p.surface)});
    check(`audit: ${name} 13pt muted remapped to ink, contrast >=4.5:1`, label.fill===p.ink && onSurface>=4.5 && onWhite>=4.5);
  }
  const app = readFileSync(root + "app.js", "utf8");
  const mirrorSource = app.slice(app.indexOf("  function pptContentKindPreviewHtml("),app.indexOf("  function pptDeckPreviewHtml("));
  const esc = (value)=>String(value ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/"/g,"&quot;");
  const preview = new Function("esc",mirrorSource+";return pptContentKindPreviewHtml;")(esc);
  for (const kind of ["bullets","quote","twoCol","compare","table","timeline","stats"]) {
    let mirrored = true;
    for (const p of Object.values(PALETTES)) for (const f of Object.values(FONTS)) {
      const names=fieldsFor(kind), fields=Object.fromEntries(names.map((n)=>[n,n]));
      const slide=KINDS[kind](names,p,f), html=preview(kind,fields,p,f);
      const positions=[...html.matchAll(/left:([\d.]+)%;top:([\d.]+)%;width:([\d.]+)%;height:([\d.]+)%/g)];
      for (const {shape:s} of slide.children) {
        const dims=[s.x,s.y,s.width,s.height].map(parseFloat);
        mirrored &&= positions.some((m)=>dims.every((n,i)=>Math.abs(n-Number(m[i+1])*(i%2?19.05:33.867)/100)<.00051));
        for (const paragraph of s.textBody?.paragraphs || []) for (const r of paragraph.children) {
          mirrored &&= html.includes(`color:#${r.fill}`) && html.includes(`font-family:${esc(r.font)}`) && html.includes(`font-size:${r.size*100/960}cqw`);
        }
      }
    }
    check(`audit: ${kind} preview mirrors geometry, fonts and corrected colors (70 combinations)`,mirrored);
  }
  // Protect all palette definitions and unrelated text sizes against the remap.
  for(const name of ["midnight","indigo","plum","forest","copper","amber","slate","sunset","ruby","blush"]) {
    const p=PALETTES[name];
    check(`audit: ${name} muted remains unchanged`, runs(KINDS.stats(fieldsFor("stats"),p,f)).find((r)=>r.text==="{{s1_label}}").fill===p.muted);
  }
  return {hierarchy,checks,frequency,total,emptyPercent,maxBand,maxBandPercent:maxBand/19.05*100,contrasts};
}
