/**
 * pptx.js — PowerPoint presentation generation, entirely on the user's device.
 *
 * A self-contained ES module: no build step, no server, no Node.js APIs.
 * PptxGenJS is pulled once from jsDelivr, so the project stays lightweight
 * and nothing is uploaded anywhere.
 */

const PPTX_CDN = "https://cdn.jsdelivr.net/npm/@bapunhansdah/pptxgenjs/dist/pptxgen.bundle.js";

let pptxLibPromise = null;

/** Load the PptxGenJS bundle once and hand back its global constructor. */
function loadPptxGen() {
  if (pptxLibPromise) return pptxLibPromise;
  pptxLibPromise = new Promise((resolve, reject) => {
    try {
      if (typeof window !== "undefined" && window.PptxGenJS) {
        resolve(window.PptxGenJS);
        return;
      }
      const script = document.createElement("script");
      script.src = PPTX_CDN;
      script.onload = () => {
        if (window.PptxGenJS) resolve(window.PptxGenJS);
        else reject(new Error("PptxGenJS loaded but its global is missing"));
      };
      script.onerror = () => reject(new Error("could not load PptxGenJS from the CDN"));
      document.head.appendChild(script);
    } catch (error) {
      reject(error);
    }
  });
  return pptxLibPromise;
}

/**
 * Build a .pptx deck from slide data and return the finished Blob.
 *
 * Every slide creation, shape addition, and the write call are wrapped in
 * their own try/catch: a non-critical element logs a warning and the rest of
 * the deck keeps building. Only a missing library, a dead master, or a failed
 * write is fatal.
 *
 * @param {object} data `{ slides: [{ title, body }, ...] }`
 * @returns {Promise<{ blob: Blob, slides: number }>}
 */
export async function generatePptx(data) {
  const PptxGenJS = await loadPptxGen();

  const slides = data && Array.isArray(data.slides) ? data.slides : null;
  if (!slides || !slides.length) throw new Error("the deck has no slides");

  let pptx;
  try {
    pptx = new PptxGenJS();
  } catch (error) {
    throw new Error(
      "could not create the presentation: " + (error && error.message ? error.message : error)
    );
  }

  // ---- the PRO master: background, title area, accent line, footer ----
  const objects = [];
  const addMasterObject = (label, factory) => {
    try {
      objects.push(factory());
    } catch (error) {
      console.warn("[pptx] master element " + label + " skipped:", error);
    }
  };

  addMasterObject("title placeholder", () => ({
    placeholder: {
      options: {
        name: "title",
        type: "title",
        x: 0.6,
        y: 0.35,
        w: 8.8,
        h: 0.9,
        fontSize: 26,
        bold: true,
        color: "1A1A2E",
        fontFace: "Arial",
      },
    },
  }));
  addMasterObject("body placeholder", () => ({
    placeholder: {
      options: {
        name: "body",
        type: "body",
        x: 0.6,
        y: 1.5,
        w: 8.8,
        h: 4.4,
        fontSize: 14,
        color: "333333",
      },
    },
  }));
  addMasterObject("accent line", () => ({
    rect: { x: 0.6, y: 1.25, w: 2.0, h: 0.04, fill: { color: "E94560" } },
  }));
  addMasterObject("footer", () => ({
    text: {
      text: "Confidential",
      options: {
        x: 0.5,
        y: 5.15,
        w: 9,
        h: 0.2,
        fontSize: 9,
        color: "999999",
        align: "center",
      },
    },
  }));

  try {
    pptx.defineSlideMaster({
      title: "PRO",
      background: { color: "F7F7F5" },
      objects,
    });
  } catch (error) {
    throw new Error(
      "could not define the slide master: " + (error && error.message ? error.message : error)
    );
  }

  // ---- one slide per entry ----
  let slidesBuilt = 0;
  for (const entry of slides) {
    const item = entry && typeof entry === "object" ? entry : {};
    const title = item.title == null ? "" : String(item.title);
    const body = item.body == null ? "" : String(item.body);
    let slide = null;
    try {
      slide = pptx.addSlide({ masterName: "PRO" });
    } catch (error) {
      console.warn("[pptx] addSlide failed (continuing):", error);
      continue;
    }
    slidesBuilt++;
    try {
      slide.addText(title, { placeholder: "title" });
    } catch (error) {
      console.warn("[pptx] title fill failed (continuing):", error);
    }
    try {
      slide.addText(body, { placeholder: "body" });
    } catch (error) {
      console.warn("[pptx] body fill failed (continuing):", error);
    }
  }

  if (!slidesBuilt) throw new Error("no slides could be built");

  // ---- write the deck to a Blob ----
  let blob;
  try {
    blob = await pptx.write({ outputType: "blob" });
  } catch (error) {
    throw new Error(
      "could not write the .pptx: " + (error && error.message ? error.message : error)
    );
  }
  if (!blob || typeof blob.size !== "number") throw new Error("the saved .pptx is empty");

  return { blob, slides: slidesBuilt };
}

/**
 * Save a Blob on the user's device with a temporary anchor element
 * (same pattern as docx.js / pdf.js).
 */
export async function downloadBlob(blob, filename) {
  if (!blob || !filename) throw new Error("A blob and filename are required.");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  link.style.position = "fixed";
  link.style.opacity = "0";
  link.style.pointerEvents = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
