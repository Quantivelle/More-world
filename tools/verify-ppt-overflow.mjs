/** Defensive length validation tests: real filler and native patched output. */
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { generatePresentation, parsePresentation } from "@office-open/pptx";

export async function verifyPptOverflow() {
  const root=fileURLToPath(new URL("../",import.meta.url));
  const source=readFileSync(join(root,"js/ppt.js"),"utf8");
  const checks=[]; const check=(label,ok)=>checks.push([label,Boolean(ok)]);
  const validate=new Function("warn",source.slice(source.indexOf("function fieldBudget("),source.indexOf("/**\n * Collect every string"))+";return validateMatchedText;")((warnings,message)=>warnings.push(message));
  // This is test data, not a runtime field vocabulary; each budget is tested
  // at its boundary and one word/character over, including unchanged text.
  const cases=[
    ["title","title",8],["title","subtitle",14],["title","date",8],
    ["section","section_title",8],["section","section_note",20],
    ["bullets","heading",8],["bullets","b1",14],
    ["twoCol","left_head",5],["twoCol","right_body",22],
    ["compare","right_head",5],["compare","left_body",22],
    ["stats","s1_label",5],["stats","s1_value",6,"chars"],
    ["timeline","t1",5],["timeline","t1_detail",10],["table","r1c1",8],
    ["quote","quote",30],["quote","author",6],
    ["closing","title",5],["closing","subtitle",10],["closing","contact",8],
    ["statement","text",30],["statement","attribution",6],
    ["heroNumber","value",8],["heroNumber","label",6],
    ["agenda","a1",8],["matrix2x2","tl_head",4],["matrix2x2","tl_body",12],["matrix2x2","axis_x_left",4],
    ["pyramid","tier1",6],["flow","s1",5],["flow","s1_detail",8],
    ["barChart","c1",4],["barChart","chart_title",8],
    ["qa","question",5],["qa","note",20],["qa","contact",8],
    ["splitCallout","b1",8],["splitCallout","callout_label",4],["gallery","cap1",5],
  ];
  for(const [kind,name,limit,unit] of cases) {
    const at=unit ? "x".repeat(limit) : Array(limit).fill("word").join(" ");
    const over=unit ? at+"x" : at+" word";
    const warnings=[];
    const unchanged=validate(kind,2,name,at,warnings);
    const result=validate(kind,2,name,over,warnings);
    const truncate=["statement","heroNumber","quote","qa"].includes(kind);
    const expected=`slide 2 field ${name}: '${over}' is ${limit+1} ${unit?"characters":"words"} (budget ${limit})`;
    check(`overflow: ${kind}.${name} boundary, diagnostic and ${truncate?"truncation":"pass-through"}`,unchanged===at && warnings.length===1 && warnings[0]===expected && result===(truncate?at+"…":over));
  }
  const warnings=[];
  check("overflow: unknown metadata skips validation without warning",validate(undefined,0,"title",Array(30).fill("word").join(" "),warnings).split(" ").length===30 && !warnings.length);
  check("overflow: validator failure never throws",validate("title",0,"title",null,warnings)===null);
  const spaced="  one\n\ttwo   three four five six seven eight nine  ";
  check("overflow: word count handles Unicode/line-break whitespace",validate("title",0,"title",spaced,warnings)===spaced && warnings[0]?.includes("is 9 words (budget 8)"));

  const g=readFileSync(join(root,"tools/make_pptx_templates.mjs"),"utf8");
  const {KINDS,fieldsFor,PALETTES,FONTS}=new Function(g.slice(g.indexOf("const W ="),g.indexOf("/* --------------------------------------------------------------- archetypes */"))+";return{KINDS,fieldsFor,PALETTES,FONTS}")();
  const kinds=["title","closing","statement","heroNumber","quote","qa","stats","bullets"];
  const bytes=await generatePresentation({slides:kinds.map((kind)=>KINDS[kind](fieldsFor(kind),PALETTES.midnight,FONTS.modern))},{outputType:"uint8array"});
  const entry={file:"overflow-fixture.pptx",slides:kinds.map((kind,index)=>({kind,index}))};
  const dir=mkdtempSync(join(tmpdir(),"ppt-overflow-"));
  const local=pathToFileURL(join(root,"node_modules/@office-open/pptx/dist/index.mjs")).href;
  const shim=source.replace(/"https:\/\/(?:esm\.sh\/@office-open\/pptx@0\.15\.1|cdn\.jsdelivr\.net\/npm\/@office-open\/pptx@0\.15\.1\/\+esm)"/g,JSON.stringify(local));
  const oldFetch=globalThis.fetch;
  let catalogMode="valid", catalogRequests=0;
  globalThis.fetch=async(url)=>{
    if(String(url).endsWith("ppt_catalog.json")) {
      catalogRequests++;
      if(catalogMode==="throw")throw Error("offline");
      if(catalogMode==="slow")return new Promise(()=>{});
      if(catalogMode==="unlisted")return{ok:true,json:async()=>({templates:[]})};
      if(catalogMode==="malformed")return{ok:true,json:async()=>({templates:"bad"})};
      return{ok:true,json:async()=>({templates:[entry]})};
    }
    if(String(url).endsWith(entry.file))return{ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
    return{ok:false,status:404};
  };
  const load=async(name)=>{const file=join(dir,name+".mjs");writeFileSync(file,shim);return(await import(pathToFileURL(file))).fillPptTemplate;};
  const textOf=async(result)=>{
    const parsed=await parsePresentation(result.blob), strings=[];
    const visit=(node)=>{if(typeof node==="string")strings.push(node);else if(Array.isArray(node))node.forEach(visit);else if(node&&typeof node==="object")for(const [k,v]of Object.entries(node))if(!["data","media","binary","blob"].includes(k))visit(v);};
    visit(parsed.slides);return strings;
  };
  const plan=(index,fields,kind)=>({template:entry.file,slides:[{index,fields,kind}]});
  try {
    const fill=await load("valid");
    const normal=await fill(plan(0,{title:"Normal title",subtitle:"Normal subtitle",date:"2026"}));
    check("overflow integration: normal deck has zero warnings and original return shape",normal.blob.size>0 && !normal.warnings.length && Object.keys(normal).sort().join(",")==="blob,fileName,warnings");
    const long=Array(30).fill("word").join(" ");
    const over=await fill(plan(0,{title:long}));
    check("overflow integration: 30-word title warns once, keeps raw value, deck survives",over.blob.size>0 && over.warnings.length===1 && (await textOf(over)).includes(long));
    const close=await fill(plan(1,{title:"one two three four five six"},"title"));
    check("overflow integration: catalog distinguishes closing from title, ignores spoofed plan kind",close.warnings.length===1 && close.warnings[0].endsWith("budget 5)"));
    for(const [kind,field,n] of [["statement","text",30],["heroNumber","value",8],["quote","quote",30],["qa","question",5]]) {
      const value=Array(n+1).fill("word").join(" ");
      const result=await fill(plan(kinds.indexOf(kind),{[field]:value}));
      check(`overflow integration: ${kind} patched text is truncated with ellipsis`,result.warnings.length===1 && (await textOf(result)).some((text)=>text.includes(Array(n).fill("word").join(" ")+"…")));
    }
    const stat=await fill(plan(6,{s1_value:"1234567"}));
    check("overflow integration: stats warns in characters, does not truncate",stat.warnings.length===1 && stat.warnings[0].includes("7 characters (budget 6)") && (await textOf(stat)).includes("1234567"));
    const unknown=await fill(plan(0,{title:"Fine",b4:long}));
    check("overflow integration: unknown field retains existing warning, not a length warning",unknown.warnings.length===1 && unknown.warnings[0]===`slide 0: field "b4" skipped: ${entry.file} has no {{b4}} on that slide`);
    const beforeMissing=catalogRequests;
    try{await fill({template:"missing.pptx",slides:[{fields:{title:long}}]});check("overflow integration: missing template throws existing error",false);}catch(e){check("overflow integration: missing template throws existing error",e.message==="Template not found: missing.pptx (HTTP 404)" && catalogRequests===beforeMissing);}
    for(const mode of ["throw","malformed","unlisted","slow"]) {
      catalogMode=mode;const fill=await load(mode);const result=await fill(plan(0,{title:long}));
      check(`overflow integration: ${mode} catalog cannot block deck or cause guesses`,result.blob.size>0 && !result.warnings.length && (await textOf(result)).includes(long));
    }
  } finally {globalThis.fetch=oldFetch;rmSync(dir,{recursive:true,force:true});}
  return checks;
}
