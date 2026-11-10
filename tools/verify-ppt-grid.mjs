/** Rule 1: measure emitted edges, not whether source contains decimal literals.
 * Sidecar roles are never serialized. Inset text is checked for containment in
 * its declared outer track/card, then that outer track's edges are measured.
 * A documented exception applies to one annotated child only, not a builder.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
export function loadGridDesign() {
  const source = readFileSync(ROOT + "tools/make_pptx_templates.mjs", "utf8");
  return new Function(source.slice(source.indexOf("const W ="), source.indexOf("async function main()")) +
    ";return { W,H,M,CW,KINDS,fieldsFor,PALETTES,FONTS,GRID_AUDIT,span,colX,spanTimeline,timelineX,TABLE_COLS,tableColX,tableColW,barSlotX,barSlotW };")();
}

export function measureGridAlignment(api = loadGridDesign()) {
  const { W,H,M,CW,KINDS,fieldsFor,PALETTES,FONTS,GRID_AUDIT,span,colX,spanTimeline,timelineX,TABLE_COLS,tableColX,tableColW,barSlotX,barSlotW } = api;
  const tolerance = 0.005;
  const near = (a,b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b) <= tolerance;
  const left = [0,M], right = [W,M+CW];
  for(let i=0;i<12;i++) {
    left.push(colX(i));
    for(let n=1;n<=12-i;n++) right.push(colX(i)+span(n));
  }
  for(let i=0;i<4;i++) {
    left.push(timelineX(i));
    for(let n=1;n<=4-i;n++) right.push(timelineX(i)+spanTimeline(n));
  }
  TABLE_COLS.forEach((_,k)=>{left.push(tableColX(k));right.push(tableColX(k)+tableColW(k));});
  for(let i=0;i<5;i++){left.push(barSlotX(i));right.push(barSlotX(i)+barSlotW());}
  const rows=[];
  for(const [kind,builder] of Object.entries(KINDS)) {
    const slide=builder(fieldsFor(kind),PALETTES.midnight,FONTS.modern);
    const row={kind,aligned:0,unaligned:0,exceptions:0,decorations:0,insets:0,missingRoles:0,failures:[]};
    const cards=[];
    for(const [index,child] of slide.children.entries()) {
      const shape=child.shape,meta=GRID_AUDIT.get(child);
      if(!shape || !meta || !["card","content block","decoration"].includes(meta.role)) {
        row.missingRoles++;row.failures.push(`shape ${index}: missing/invalid explicit audit role`);continue;
      }
      if(meta.role === "decoration") {row.decorations++;continue;}
      const r={x:parseFloat(shape.x),y:parseFloat(shape.y),w:parseFloat(shape.width),h:parseFloat(shape.height)};
      let track={x:r.x,w:r.w},contained=true;
      if(meta.x !== undefined || meta.w !== undefined) {
        track={x:meta.x,w:meta.w};
        contained=r.x >= track.x-tolerance && r.x+r.w <= track.x+track.w+tolerance;
        row.insets++;
      } else {
        // Only genuine enclosing cards qualify; no slide-wide blanket parent.
        const parent=cards.filter((c)=>r.x>=c.r.x-tolerance && r.x+r.w<=c.r.x+c.r.w+tolerance && r.y>=c.r.y-tolerance && r.y+r.h<=c.r.y+c.r.h+tolerance).at(-1);
        if(parent) {track=parent.track;row.insets++;}
      }
      const bounded=contained && [r.x,r.y,r.w,r.h,track.x,track.w].every(Number.isFinite) && r.w>0 && r.h>0 && r.x>=-tolerance && r.x+r.w<=W+tolerance && r.y>=-tolerance && r.y+r.h<=H+tolerance;
      const aligned=bounded && left.some((x)=>near(x,track.x)) && right.some((x)=>near(x,track.x+track.w));
      let exception=false;
      if(!aligned) {
        const source=builder.toString();
        if(meta.exception === "centered grid span") {
          // Approved narrowly scoped exception. The actual outer tier width,
          // centering, and contained label must satisfy the declared formula.
          exception=bounded && kind==="pyramid" && [5,7,9,11].includes(meta.span) &&
            source.includes("// off-grid: centered grid span") &&
            near(track.w,span(meta.span)) && near(track.x,M+(CW-span(meta.span))/2);
        } else if(meta.exception === "full-bleed panel") {
          exception=bounded && source.includes("// off-grid: full-bleed panel") && near(track.x,0) && near(track.w,W);
        } else if(meta.exception === "chart internal") {
          exception=bounded && kind==="barChart" && source.includes("// off-grid: chart internal") &&
            track.x>=colX(2)-tolerance && track.x+track.w<=colX(2)+span(9)+tolerance;
        }
      }
      if(aligned) row.aligned++;
      else {
        row.unaligned++;
        if(exception) row.exceptions++;
        else row.failures.push(`shape ${index} (${meta.role}): outer edges ${track.x.toFixed(3)}..${(track.x+track.w).toFixed(3)} cm${contained?"":"; content escapes declared outer track"}`);
      }
      if(meta.role==="card") cards.push({r,track});
    }
    row.pass=row.failures.length===0 && row.missingRoles===0 && row.unaligned===row.exceptions;
    rows.push(row);
  }
  const sum=(name)=>rows.reduce((n,r)=>n+r[name],0);
  const pass=rows.every((r)=>r.pass);
  const summary=`Rule 1: ${rows.length} builders, ${sum("aligned")} aligned shapes, ${sum("unaligned")} unaligned shapes, ${sum("exceptions")} documented exceptions. ${pass?"PASS":"FAIL"}.`;
  return {rows,pass,summary};
}

/** Negative tests ensure a comment cannot excuse an arbitrary displaced card. */
export function verifyGridGuardrails() {
  const checks=[];
  const changed=(kind,mutate)=>{
    const api=loadGridDesign(),original=api.KINDS[kind];
    const wrapped=(...args)=>{const slide=original(...args);mutate(slide,api);return slide;};
    wrapped.toString=()=>original.toString();api.KINDS[kind]=wrapped;
    return measureGridAlignment(api).rows.find((r)=>r.kind===kind);
  };
  checks.push(["grid guardrail: shifted outer card fails",!changed("twoCol",(slide)=>{const c=slide.children.find((c)=>c.shape.properties.fill && parseFloat(c.shape.height)>1);c.shape.x=`${parseFloat(c.shape.x)+0.02}cm`;}).pass]);
  checks.push(["grid guardrail: displaced centered tier is not excused",!changed("pyramid",(slide)=>{slide.children[1].shape.x=`${parseFloat(slide.children[1].shape.x)+0.02}cm`;}).pass]);
  checks.push(["grid guardrail: inset content escaping declared track fails",!changed("title",(slide)=>{slide.children[1].shape.x="0cm";}).pass]);
  checks.push(["grid guardrail: missing source exception comment fails",(()=>{const api=loadGridDesign(),fn=api.KINDS.pyramid;const wrapped=(...args)=>fn(...args);wrapped.toString=()=>fn.toString().replaceAll("// off-grid: centered grid span","// removed exception");api.KINDS.pyramid=wrapped;return !measureGridAlignment(api).rows.find((r)=>r.kind==="pyramid").pass;})()]);
  checks.push(["grid guardrail: missing audit role fails",!changed("statement",(slide,api)=>{api.GRID_AUDIT.delete(slide.children[0]);}).pass]);
  return checks;
}
