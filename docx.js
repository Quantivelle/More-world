/**
 * docx.js — Word document generation, entirely on the user's device.
 *
 * A self-contained ES module: no build step, no server, no Node.js APIs.
 * The library itself is pulled once from jsDelivr, so the project stays
 * lightweight and nothing is uploaded anywhere.
 */

import { TemplateHandler } from "https://cdn.jsdelivr.net/npm/easy-template-x@7.0.1/+esm";

/** MIME type of a finished Word document. */
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * Fill a .docx template with `data` and download the result.
 *
 * The template is fetched from `templateUrl` with the Fetch API and turned
 * straight into a Blob, so a file:// page, GitHub Pages or this app's own
 * server all behave the same way. Processing happens in the browser and the
 * finished document is handed to {@link downloadBlob}.
 *
 * @param {string} templateUrl Relative or absolute URL of the .docx template
 *   (for example "./document-template.docx").
 * @param {object} data Values for the template's tags. Missing tags are
 *   replaced with an empty string; arrays repeat their block of the template.
 * @returns {Promise<Blob>} The generated document — nothing downloads by
 *   itself; the caller saves it with {@link downloadBlob} when the user asks.
 * @throws {Error} If the template cannot be fetched (404, offline) or the
 *   data does not fit the template.
 */
export async function generateDocxFromUrl(templateUrl, data) {
  const response = await fetch(templateUrl);
  if (!response.ok) {
    throw new Error(`Could not load the template (${response.status}) from ${templateUrl}`);
  }
  const templateBlob = await response.blob();

  const handler = new TemplateHandler();
  const processed = await handler.process(templateBlob, data || {});

  // the library reports the result as application/zip — re-tag it as Word so
  // anything that sniffs the type (email clients, drive previews) recognises it
  const docxBlob =
    processed && processed.type === DOCX_MIME
      ? processed
      : new Blob([processed], { type: DOCX_MIME });

  // no download here: the document goes back to the caller, which shows it
  // on a card and only saves the file when the user presses Download
  return docxBlob;
}

/**
 * Save a Blob on the user's device with a temporary anchor element.
 *
 * The link is appended to the document before it is clicked (a detached
 * anchor can silently fail to download in some browsers), removed right
 * after, and its object URL is released as soon as the download has been
 * handed over.
 *
 * @param {Blob} blob The content to save.
 * @param {string} filename Name the file is saved as.
 * @returns {Promise<void>} Resolves once the download has been triggered.
 */
export async function downloadBlob(blob, filename) {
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
  // revoking synchronously can cancel the download in some browsers
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
