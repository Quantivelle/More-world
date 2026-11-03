const fs = require("node:fs");
const path = require("node:path");
const PDFDocument = require("pdfkit");
const { PDFDocument: PDFLibDocument } = require("pdf-lib");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "templates");
fs.mkdirSync(OUT, { recursive: true });

const PALETTES = {
  midnight: ["#172A3A", "#3B82F6", "#EAF1F8"],
  navy: ["#102A43", "#2563EB", "#EEF4FF"],
  forest: ["#163A2D", "#2D7A5E", "#EDF7F2"],
  plum: ["#432C4A", "#8A5A96", "#F4EEF6"],
  copper: ["#4A3027", "#B7795A", "#F8F1EC"],
  royal: ["#282C6A", "#5965B8", "#F1F2FC"],
  sapphire: ["#183153", "#3B6FC4", "#EDF3FC"],
  slate: ["#2E3A46", "#64748B", "#F1F5F9"],
  ocean: ["#173C4A", "#2587A4", "#EDF7FA"],
  claret: ["#542A36", "#A94B63", "#FAF0F3"],
  amber: ["#573C18", "#C58A32", "#FBF5E9"],
  onyx: ["#242424", "#555555", "#F3F3F3"],
  emerald: ["#164A3A", "#2FA678", "#ECF8F4"],
  ruby: ["#571F2A", "#B8465A", "#FBF0F2"],
  teal: ["#17494A", "#299A9A", "#EDF8F8"],
};

const templates = [
  ["business-report","Business Report","Report","executive navy","midnight","company reports and board updates"],
  ["annual-report","Annual Report","Report","premium royal layout","royal","yearly performance reports"],
  ["research-report","Research Report","Report","scholarly plum","plum","academic and research studies"],
  ["financial-report","Financial Report","Report","copper performance brief","copper","financial and investment reports"],
  ["project-status","Project Status Report","Report","crisp slate status dashboard","slate","project progress and delivery updates"],
  ["case-study","Case Study","Report","ocean editorial case study","ocean","customer and product outcomes"],
  ["white-paper","White Paper","Report","authoritative navy white paper","navy","thought leadership and technical analysis"],
  ["work-report","Work Report","Report","minimal professional workbook","onyx","weekly work summaries"],
  ["executive-summary","Executive Summary","Report","board-ready concise summary","midnight","leadership summaries and decisions"],
  ["impact-report","Impact Report","Report","emerald social impact","emerald","nonprofit and ESG reporting"],
  ["quarterly-review","Quarterly Review","Report","structured sapphire review","sapphire","quarterly performance reviews"],
  ["audit-report","Audit Report","Report","formal governance report","slate","compliance and audit findings"],
  ["business-proposal","Business Proposal","Proposal","forest premium proposal","forest","client business proposals"],
  ["project-proposal","Project Proposal","Proposal","warm amber project proposal","amber","internal and client project pitches"],
  ["sales-proposal","Sales Proposal","Proposal","sharp sapphire sales deck","sapphire","sales and vendor proposals"],
  ["consulting-proposal","Consulting Proposal","Proposal","modern executive consulting","navy","consulting engagements"],
  ["grant-proposal","Grant Proposal","Proposal","emerald institutional proposal","emerald","funding and grant applications"],
  ["design-proposal","Design Proposal","Proposal","creative plum design proposal","plum","branding and design services"],
  ["event-proposal","Event Proposal","Proposal","celebratory royal event proposal","royal","events and venue proposals"],
  ["partnership-proposal","Partnership Proposal","Proposal","collaborative ocean proposal","ocean","strategic partnership pitches"],
  ["business-plan","Business Plan","Plan","investor navy plan","navy","startups and funding plans"],
  ["marketing-plan","Marketing Plan","Plan","energetic claret campaign plan","claret","marketing strategy and campaigns"],
  ["project-plan","Project Plan","Plan","structured slate delivery plan","slate","project timelines and workplans"],
  ["launch-plan","Launch Plan","Plan","bold sapphire launch plan","sapphire","product and campaign launches"],
  ["content-plan","Content Plan","Plan","creative amber editorial plan","amber","content calendars and publishing plans"],
  ["growth-plan","Growth Plan","Plan","emerald growth strategy","emerald","growth and expansion plans"],
  ["recovery-plan","Recovery Plan","Plan","calm teal recovery plan","teal","operational recovery plans"],
  ["succession-plan","Succession Plan","Plan","premium onyx governance plan","onyx","leadership succession planning"],
  ["cover-letter","Cover Letter","Letter","classic formal cover letter","slate","job applications"],
  ["business-letter","Business Letter","Letter","corporate navy letter","navy","professional correspondence"],
  ["client-letter","Client Letter","Letter","polished sapphire client letter","sapphire","client notices and introductions"],
  ["formal-letter","Formal Letter","Letter","traditional royal letter","royal","formal and ceremonial correspondence"],
  ["recommendation-letter","Recommendation Letter","Letter","warm forest recommendation","forest","professional recommendations"],
  ["resignation-letter","Resignation Letter","Letter","minimal discreet resignation","onyx","employment resignation"],
  ["thank-you-letter","Thank You Letter","Letter","elegant plum appreciation","plum","personal and professional thanks"],
  ["welcome-letter","Welcome Letter","Letter","friendly emerald welcome","emerald","onboarding and membership welcome"],
  ["modern-resume","Modern Resume","Resume","premium sapphire resume","sapphire","modern professional resumes"],
  ["executive-resume","Executive Resume","Resume","executive onyx resume","onyx","senior leadership resumes"],
  ["creative-resume","Creative Resume","Resume","creative plum portfolio resume","plum","creative and design careers"],
  ["academic-cv","Academic CV","Resume","scholarly navy CV","navy","academic and research careers"],
  ["invoice-premium","Premium Invoice","Invoice","navy premium invoice","navy","professional service invoices"],
  ["invoice-modern","Modern Invoice","Invoice","modern sapphire invoice","sapphire","business invoices"],
  ["invoice-minimal","Minimal Invoice","Invoice","minimal monochrome invoice","onyx","clean invoices"],
  ["invoice-elegant","Elegant Invoice","Invoice","elegant plum invoice","plum","premium boutique invoices"],
  ["receipt-premium","Premium Receipt","Invoice","emerald polished receipt","emerald","payment receipts"],
  ["quotation-premium","Premium Quotation","Invoice","copper quotation sheet","copper","price quotations and estimates"],
  ["certificate-achievement","Achievement Certificate","Certificate","royal achievement certificate","royal","awards and achievement recognition"],
  ["certificate-completion","Completion Certificate","Certificate","emerald completion certificate","emerald","course and program completion"],
  ["certificate-appreciation","Appreciation Certificate","Certificate","plum appreciation certificate","plum","employee and volunteer appreciation"],
  ["certificate-employment","Employment Certificate","Certificate","formal navy employment certificate","navy","employment verification"],
  ["meeting-minutes","Meeting Minutes","Meeting","professional slate minutes","slate","formal meeting records"],
  ["meeting-agenda","Meeting Agenda","Meeting","structured sapphire agenda","sapphire","meeting agendas"],
  ["lesson-plan","Lesson Plan","Education","friendly teal lesson plan","teal","class and lesson planning"],
  ["syllabus-premium","Premium Syllabus","Education","academic navy syllabus","navy","course syllabi"],
  ["training-guide","Training Guide","Education","practical emerald guide","emerald","employee training"],
  ["event-program","Event Program","Event","royal event program","royal","ceremonies and conferences"],
  ["event-brief","Event Brief","Event","creative amber event brief","amber","event planning and coordination"],
  ["press-release","Press Release","Communication","media navy press release","navy","public announcements"],
  ["internal-memo","Internal Memo","Communication","corporate slate memo","slate","internal communication"],
  ["policy-memo","Policy Memo","Communication","formal onyx policy memo","onyx","policy and governance"],
  ["checklist-premium","Premium Checklist","Checklist","clean teal checklist","teal","operations and personal checklists"],
  ["contact-form","Contact Form","Form","accessible sapphire contact form","sapphire","contact and inquiry forms"],
  ["application-form","Application Form","Form","professional slate application","slate","applications and registrations"],
  ["feedback-form","Feedback Form","Form","friendly emerald feedback form","emerald","surveys and feedback"],
  ["intake-form","Client Intake Form","Form","premium plum intake form","plum","client intake and onboarding"],
];

async function createTemplate(item, index) {
  const [id, name, category, style, palette, useFor] = item;
  const [dark, accent, light] = PALETTES[palette];
  const visualPath = path.join(OUT, `.${id}-visual.pdf`);
  await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 0, info: { Title: name, Author: "OpenChat", Subject: `${category} PDF template` } });
    const stream = fs.createWriteStream(visualPath);
    stream.on("finish", resolve);
    stream.on("error", reject);
    doc.pipe(stream);
    doc.rect(0, 722, 595, 120).fill(dark);
    doc.rect(0, 0, 12, 842).fill(accent);
    doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(22).text(name, 42, 50, { width: 430 });
    doc.fillColor(light).font("Helvetica").fontSize(8).text(`${category.toUpperCase()}  /  ${style.toUpperCase()}`, 42, 82);
    doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(8).text(String(index).padStart(2, "0"), 535, 50);
    doc.fillColor("#FFFFFF").font("Helvetica").fontSize(8).text("PREMIUM PDF TEMPLATE", 475, 82);

    doc.fillColor("#172033").font("Helvetica-Bold").fontSize(7.5).text("TITLE", 42, 155);
    doc.fillColor("#172033").font("Helvetica-Bold").fontSize(7.5).text("SUBTITLE", 42, 205);
    doc.text("DATE", 42, 255);
    doc.text("AUTHOR / ORGANIZATION", 344, 255);
    doc.text("INTRODUCTION / SUMMARY", 42, 305);

    if (category === "Invoice") {
      doc.text("NUMBER", 42, 385);
      doc.text("FROM", 210, 385);
      doc.text("TO", 42, 435);
      doc.text("ITEMS / LINE ITEMS", 42, 500);
      doc.text("SUBTOTAL", 42, 600);
      doc.text("TAX", 210, 600);
      doc.text("TOTAL", 390, 600);
      doc.text("NOTES", 42, 650);
    } else {
      for (let section = 1; section <= 3; section++) {
        const y = 375 + (section - 1) * 125;
        doc.fillColor(accent).text(`SECTION ${section}`, 42, y);
        doc.fillColor("#172033").font("Helvetica-Bold").fontSize(7.5).text(`HEADING`, 42, y + 34);
        doc.text("BODY", 42, y + 68);
      }
      doc.fillColor("#172033").text("CLOSING", 42, 750);
    }

    doc.fillColor("#74808D").font("Helvetica").fontSize(7)
      .text(`${name} | ${useFor}`, 42, 812)
      .text("Filled locally in your browser", 445, 812);
    doc.end();
  });

  const visualBytes = fs.readFileSync(visualPath);
  const pdf = await PDFLibDocument.load(visualBytes);
  const form = pdf.getForm();
  const field = (name, x, y, width, height) => {
    const f = form.createTextField(name);
    f.setText("");
    f.addToPage(pdf.getPages()[0], { x, y, width, height, borderColor: PDFLibDocument.rgb ? undefined : undefined });
  };
  field("Title", 42, 655, 511, 24);
  field("Subtitle", 42, 605, 511, 20);
  field("Date", 42, 555, 250, 22);
  field("Author", 344, 555, 209, 22);
  field("Intro", 42, 505, 511, 58);

  if (category === "Invoice") {
    field("Number", 42, 430, 150, 22);
    field("From", 210, 430, 343, 22);
    field("To", 42, 375, 511, 32);
    field("Items", 42, 315, 511, 46);
    field("Subtotal", 42, 250, 150, 22);
    field("Tax", 210, 250, 150, 22);
    field("Total", 390, 250, 163, 22);
    field("Notes", 42, 205, 511, 30);
  } else {
    for (let section = 1; section <= 3; section++) {
      const y = 415 - (section - 1) * 125;
      field(`Section${section}Heading`, 42, y, 511, 22);
      field(`Section${section}Body`, 42, y - 58, 511, 58);
    }
    field("Closing", 42, 70, 511, 24);
  }

  const saved = await pdf.save();
  fs.writeFileSync(path.join(OUT, `${id}.pdf`), saved);
  fs.unlinkSync(visualPath);
}

async function main() {
  const catalog = {
    version: 1,
    count: templates.length,
    shapes: {
      form: ["Title","Subtitle","Date","Author","Intro","Section1Heading","Section1Body","Section2Heading","Section2Body","Section3Heading","Section3Body","Closing"],
      invoice: ["Title","Subtitle","Date","Author","Intro","Number","From","To","Items","Subtotal","Tax","Total","Notes"]
    },
    templates: []
  };
  for (let i = 0; i < templates.length; i++) {
    await createTemplate(templates[i], i + 1);
    const [id,name,category,style,palette,useFor] = templates[i];
    catalog.templates.push({ id, name, shape: category === "Invoice" ? "invoice" : "form", category, style, useFor, file: `${id}.pdf`, palette, theme: palette });
  }
  fs.writeFileSync(path.join(OUT, "pdf_catalog.json"), JSON.stringify(catalog, null, 2) + "\n", "utf8");
  console.log(`Generated ${templates.length} PDF templates`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
