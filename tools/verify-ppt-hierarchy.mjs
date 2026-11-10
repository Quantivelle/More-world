/** Rule 3: semantic dominant/body roles; secondary headings and step numbers
 * are not body. Count every run (including fixed labels) for the size cap. */
export const HIERARCHY_ROLES = {
  title:["title","subtitle"],section:["section_title","section_note"],
  bullets:["heading","b1"],twoCol:["heading","left_body"],
  compare:["heading","right_body"],stats:["s1_value","s1_label"],
  timeline:["heading","t1_detail"],table:["heading","r1c1"],
  quote:["quote","author"],closing:["title","subtitle"],
  statement:["text","attribution"],heroNumber:["value","label"],
  agenda:["heading","a1"],qa:["question","note"],
  matrix2x2:["heading","tl_body"],pyramid:["heading","tier1"],
  flow:["heading","s1"],barChart:["heading","chart_title"],
  splitCallout:["heading","b1"],gallery:["heading","cap1"]
};
export function measureHierarchy(api,catalog) {
  const {KINDS,fieldsFor,PALETTES,FONTS}=api;
  const runs=s=>s.children.flatMap(c=>c.shape.textBody?.paragraphs.flatMap(p=>p.children)||[]);
  const rows=Object.entries(KINDS).map(([kind,builder])=>{
    const [dominant,body]=HIERARCHY_ROLES[kind];
    let ratio=Infinity,maxSizes=0,mainSize=0,bodySize=0,variants=0;
    const configs=[fieldsFor(kind),...catalog.templates.flatMap(e=>e.slides.filter(s=>s.kind===kind).map(s=>s.fields))];
    const unique=[...new Map(configs.map(c=>[JSON.stringify(c),c])).values()];
    for(const names of unique) for(const p of Object.values(PALETTES)) for(const f of Object.values(FONTS)) {
      const rr=runs(builder(names,p,f));
      const main=rr.find(r=>r.text.includes(`{{${dominant}}}`));
      const support=rr.find(r=>r.text.includes(`{{${body}}}`));
      const value=main && support ? main.size/support.size : 0;
      if(value<ratio){ratio=value;mainSize=main?.size||0;bodySize=support?.size||0;}
      maxSizes=Math.max(maxSizes,new Set(rr.map(r=>r.size)).size);variants++;
    }
    return {kind,mainSize,bodySize,ratio,maxSizes,variants,pass:ratio>=2.2 && maxSizes<=3};
  });
  return {rows,pass:rows.every(r=>r.pass)};
}
