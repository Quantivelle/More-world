/**
 * static-resolve.cjs — pure path-resolution for the static file server.
 *
 * Kept in a tiny, dependency-free module so the traversal behavior can be
 * tested without booting the whole server: tests drive requests through this
 * helper and assert the resulting status.
 *
 * Rules:
 *  - Everything is matched on the exact (case-sensitive) relative path.
 *  - Percent-decoding failures and null bytes → 400.
 *  - Any `..` segment at all → 403 (never a silent resolve-and-hope).
 *  - Regex allowlists on the matched path → 404 on anything else.
 *  - After resolution, the path must still be inside the project root — the
 *    real-path check uses fs.realpath so a symlink inside the allowed folders
 *    cannot smuggle a file from outside the root.
 *
 * Returns:
 *   { status: 200, filePath: string }   — file exists and is inside root
 *   { status: 400 }                       — undecodable path / null bytes
 *   { status: 403 }                       — traversal attempt
 *   { status: 404 }                       — no allowlist match / not found
 */

const path = require("node:path");
const fs = require("node:fs");

/* Only the files the app really needs are public. Everything else in the
   project - keys, state, source, models - stays behind the server. */
const PUBLIC_FILES = new Set([
  "index.html",
  "app.js",
  "style.css",
  "manifest.webmanifest",
  "icon.svg",
  "sw.js",
  "docx.js",
  "pdf.js",
]);
const TEMPLATE_FILE_RE = /^templates\/[a-z0-9][a-z0-9_-]*(?:\.docx|\.pdf|\.json)$/;
const JS_FILE_RE = /^js\/[a-z0-9][a-z0-9._-]*\.js$/;
/* the vendored compression engine: a flat directory of ES modules, nothing
   executable from the server's point of view, and no .json (its scoped
   package.json must not be reachable) */
const VENDOR_ENGINE_RE = /^vendor\/context-compression-engine\/[a-z0-9][a-z0-9._-]*\.js$/;
const VENDORED_LIBRARY_RE = /^tools\/(?:clawpdf|officeParser|litert-ocr)\/dist\/[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*\.(?:js|mjs|wasm)$/;

function isInside(root, target) {
  const rel = path.relative(root, target);
  return !!rel && rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel);
}

function resolveStaticPath(root, requestedName, options = {}) {
  const checkFile = options.checkFile ?? ((p) => {
    try {
      const st = fs.statSync(p);
      if (!st.isFile()) return false;
      return true;
    } catch {
      return false;
    }
  });
  const realpath = options.realpath ?? ((p) => {
    try {
      return fs.realpathSync(p);
    } catch {
      return null;
    }
  });

  if (requestedName == null) return { status: 400 };

  // Any leading slashes/backslashes are stripped, so the helper is robust to
  // callers that pass a URL path verbatim.
  const name = String(requestedName);
  if (name.includes("\0")) return { status: 400 };
  const normalized = name.replace(/^[/\\]+/, "").replace(/\\/g, "/");

  // Anything that climbs out of the root has no business here.
  const segments = normalized.split("/");
  if (segments.some((s) => s === "..")) return { status: 403 };

  let file = "";
  if (PUBLIC_FILES.has(normalized)) file = path.join(root, normalized);
  else if (TEMPLATE_FILE_RE.test(normalized)) file = path.join(root, normalized);
  else if (JS_FILE_RE.test(normalized)) file = path.join(root, normalized);
  else if (VENDOR_ENGINE_RE.test(normalized)) file = path.join(root, normalized);
  else if (VENDORED_LIBRARY_RE.test(normalized)) file = path.join(root, normalized);
  else return { status: 404 };

  // Exact-case, exact path — do not touch "case variations".
  const resolved = path.resolve(file);
  if (!isInside(path.resolve(root), resolved)) return { status: 403 };

  // Real path must also be inside the real root: a symlink inside the allowed
  // folders cannot smuggle in a file from outside the project root.
  const realRoot = realpath(path.resolve(root));
  if (!realRoot) return { status: 404 };
  const real = realpath(resolved);
  if (!real) return { status: 404 };
  if (!isInside(realRoot, real)) return { status: 403 };

  if (!checkFile(real)) return { status: 404 };

  return { status: 200, filePath: real };
}

module.exports = { resolveStaticPath, PUBLIC_FILES, TEMPLATE_FILE_RE, JS_FILE_RE, VENDORED_LIBRARY_RE };
