/** Step 8: published catalog contracts and native-template/preview parity. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parsePresentation } from "@office-open/pptx";

export async function verifyPptCatalog() {
  const root=fileURLToPath(new URL("../",import.meta.url));
  const source=readFileSync(root+"app.js","utf8");
  const catalog=JSON.parse(readFileSync(root+"templates/ppt_catalog.json","utf8"));
  const entries=catalog.templates;
  const checks=[];const check=(label,value)=>checks.push([label,Boolean(value)]);
  const orders={thesis:["title","agenda","statement","matrix2x2","statement","flow","pyramid","heroNumber","barChart","agenda","closing"],researchProject:["title","agenda","statement","statement","flow","flow","barChart","statement","closing"],minimal:["title","agenda","section","heroNumber","splitCallout","timeline","closing"]};
  check("catalog: 90 unique lowercase template IDs",entries.length===90 && catalog.count===90 && new Set(entries.map((e)=>e.id)).size===90 && entries.every((e)=>/^[a-z0-9_-]+$/.test(e.id)));
  for(const [kind,order] of Object.entries(orders)) {
    const selected=entries.filter((e)=>e.archetype===kind);
    check(`catalog: ${kind} exact order and count`,selected.length===(kind==="minimal"?4:6) && selected.every((e)=>JSON.stringify(e.kinds)===JSON.stringify(order) && e.slideCount===order.length));
    const palettes=kind==="thesis"?["midnight","ocean","plum"]:kind==="researchProject"?["forest","emerald","teal"]:["slate","blush"];
    const fonts=kind==="thesis"?["Cambria","Segoe UI"]:kind==="researchProject"?["Georgia","Garamond"]:["Segoe UI","Trebuchet MS"];
    check(`catalog: ${kind} approved palette/font product`,palettes.every((p)=>fonts.every((f)=>selected.some((e)=>e.palette===p && e.fonts.heading===f))));
  }
  check("catalog: all static-chart adopters disclose mockup limitation",entries.filter((e)=>e.kinds.includes("barChart")).every((e)=>e.useFor.includes("not a live chart") && e.useFor.includes("static placeholder geometry")));
  const note="The filler replaces text only. These two kinds use colored placeholder blocks where a real image would go in a premium deck. A user who wants real photos must edit the downloaded .pptx in PowerPoint/Keynote/Google Slides.";
  check("catalog: colored-block adopters disclose text-only filler",entries.filter((e)=>e.kinds.includes("splitCallout") || e.kinds.includes("gallery")).every((e)=>e.useFor.includes(note)));
  check("catalog: gallery adopters carry explicit manual-photo marker",entries.filter((e)=>e.kinds.includes("gallery")).every((e)=>e.useFor.includes("(visual placeholder — user edits pptx to add photos)")));
  const gen=readFileSync(root+"tools/make_pptx_templates.mjs","utf8");
  const {fieldsFor}=new Function(gen.slice(gen.indexOf("const W ="),gen.indexOf("async function main()"))+";return{fieldsFor}")();
  const kinds=["statement","heroNumber","agenda","qa","matrix2x2","pyramid","flow","barChart","splitCallout","gallery"];
  check("catalog: all ten new kind vocabularies documented exactly once",kinds.every((kind)=>{
    const row=source.split("\n").filter((line)=>line.startsWith("- "+kind+" ->"));
    return row.length===1 && fieldsFor(kind).every((field)=>row[0].includes(field));
  }));
  check("catalog: model guidance prefers archetype and purpose over bullets",source.includes("prefer a template whose archetype fits the deck type".replace(/^p/,"P")) && source.includes("pyramid for architecture, barChart for one chart, matrix2x2 for frameworks"));

  const esc=(s)=>String(s??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  const functions=source.slice(source.indexOf("  function pptSlideFromFields("),source.indexOf("  function pptxPreviewHtml("));
  const preview=new Function("esc","pptTemplateEntry",functions+";return pptDeckPreviewHtml;")(esc,(id)=>entries.find((e)=>e.id===id));
  // Compare all 16 native template binaries with the actual card branch.
  // This verifies OOXML geometry, backgrounds, text runs, fonts and sizes;
  // it does not pretend to be a PowerPoint application's font renderer.
  for(const entry of entries.filter((e)=>Object.hasOwn(orders,e.archetype))) {
    const native=await parsePresentation(new Blob([readFileSync(root+"templates/"+entry.file)]));
    const plan={slides:entry.slides.map((s)=>({index:s.index,fields:Object.fromEntries(s.fields.map((name)=>[name,"Test"]))}))};
    const html=preview({template:entry.id,plan});
    const slides=html.split(/<div class="ps-slide"/).slice(1);
    let parity=slides.length===native.slides.length;
    for(let i=0;i<slides.length;i++) {
      const slide=native.slides[i], html=slides[i];
      parity &&= html.includes(`background:#${slide.background.fill.color.value}`);
      const elements=[...html.matchAll(/<div style="([^"]*)">([\s\S]*?)<\/div>/g)];
      parity &&= elements.length===slide.children.length;
      for(let j=0;j<slide.children.length;j++) {
        const s=slide.children[j].shape,m=elements[j];if(!s||!m){parity=false;continue;}
        const pos=m[1].match(/left:([\d.]+)%;top:([\d.]+)%;width:([\d.]+)%;height:([\d.]+)%/);
        parity &&= Boolean(pos) && [s.x,s.y,s.width,s.height].every((v,k)=>Math.abs(v/360000-Number(pos[k+1])*(k%2?19.05:33.867)/100)<.00051);
        if(s.textBody) {
          const paragraph=s.textBody.paragraphs[0],r=paragraph.children[0];
          const text=r.text.replace(/\{\{[^{}]+\}\}/g,"Test");
          parity &&= m[2]===esc(text) && m[1].includes(`font-size:${r.size*100/960}cqw`) && m[1].includes(`color:#${r.fill.color.value}`) && m[1].includes(`font-family:${esc(r.font)}`) && m[1].includes(`text-align:${paragraph.properties.alignment}`);
        }else{
          parity &&= m[1].includes(`background:#${s.properties.fill.color.value}`);
          if(s.properties.geometry==="roundRect")parity &&= m[1].includes("border-radius:");
        }
      }
    }
    check(`catalog: ${entry.id} native geometry/text/styles match actual card`,parity);
  }
  return checks;
}
