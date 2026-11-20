/* Regression checks for the universal Python document analyzer and streamed uploads. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const app = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
const worker = fs.readFileSync(path.join(__dirname, "sandbox-worker.js"), "utf8");
const server = fs.readFileSync(path.join(__dirname, "server.js"), "utf8");
const sandboxSkill = fs.readFileSync(path.join(__dirname, ".github/skills/universal-file-analysis/SKILL.md"), "utf8");
const checks = [];
function check(name, condition) {
  checks.push({ name, condition: Boolean(condition) });
  console.log(`  ${condition ? "ok" : "FAIL"} ${name}`);
}

const promptStart = app.indexOf("const SANDBOX_TOOL_DOC = `");
const promptEnd = app.indexOf("const PDF_TOOL_DOC = `", promptStart);
const prompt = app.slice(promptStart, promptEnd);
check("analyzer prompt streams uploads into /uploads/", /streamed in chunks[\s\S]*?under \/uploads\//.test(prompt));
check("analyzer prompt handles multiple uploaded files", /multiple files/.test(prompt));
check("analyzer prompt explicitly supports 500 MB uploads", /500 MB/.test(prompt));
check("large-file prompt recommends chunked analysis, not whole-file reads", /chunksize[\s\S]*?read_bytes\(\)[\s\S]*?read_csv\(\) without chunksize/.test(prompt));
check("PDF prompt treats a missing Root object as a parse failure, not an empty document", /pypdf\.errors\.PdfReadError[\s\S]*?Cannot find Root object[\s\S]*?fresh, uncorrupted copy/.test(prompt));
check("PDF prompt requires every page in order rather than page zero only", /inspect every page in order[\s\S]*?never read only reader\.pages\[0\][\s\S]*?enumerate\(reader\.pages, start=1\)/.test(prompt));
check("PDF prompt preserves line layout and reports page/line locations", /extraction_mode="layout"[\s\S]*?splitlines\(\)[\s\S]*?page and line numbers/.test(prompt));
check("PDF prompt reports empty/scanned pages and incomplete coverage honestly", /empty\/scanned pages/.test(prompt) && /Do not claim complete scanning/.test(prompt) && /OCR is required/.test(prompt));
check("sandbox invocation contract exposes browser-local AI Computer function tools", /AI Computer:[\s\S]*?persistent \/workspace filesystem[\s\S]*?run_python, read_file, write_file, list_dir, delete_file, download, and install_package/.test(prompt) && /For user-supplied non-image attachments[\s\S]*?execution payload[\s\S]*?strips it before display/.test(prompt));
check("sandbox contract routes stdout and stderr as private tool output for synthesis", /Python stdout\/stderr comes back as tool output[\s\S]*?evidence-based final answer/.test(prompt) && /sandboxResults\.length && !stopped/.test(app));
check("sandbox execution results are synthesized by AI and never rendered as raw terminal output", /if \(sandboxResults\.length && !stopped\)[\s\S]*?SANDBOX RESULT SYNTHESIS[\s\S]*?const finalText = \(unfinishedPython/.test(app) && !/pythonOutputHtml/.test(app) && !/assistant\.pythonOutput =/.test(app) && /sandboxreview: \{ state: "thinking"/.test(app));
check("AI synthesis streams into the reply with live status instead of waiting invisibly", /reviewResponse\.body\.getReader\(\)[\s\S]*?touchStep\(assistant, "sandboxreview", "AI is composing the answer/.test(app) && /needsSandboxFileAnalysis && !sandboxSynthesisVisible \? "" : md\(slice, \{ hideAllCode: true \}\)/.test(app));
check("sandbox system prompt requires attached files to be analyzed instead of ignored", /CURRENT-TURN ATTACHMENTS[\s\S]*?MUST emit one complete python code fence/.test(app) && /systemPrompt\(chat, opts\.systemExtra, taskDone && taskDone\.note, opts\.uploadFiles \|\| \[\]\)/.test(app));
check("dedicated file-analysis skill documents routing, uploads and page coverage", /name: universal-file-analysis/.test(sandboxSkill) && /Python sandbox IS available/.test(sandboxSkill) && /streams the original files into the Python worker/.test(sandboxSkill) && /enumerate\(reader\.pages, start=1\)/.test(sandboxSkill));
check("relevant non-image attachments are routed to Python while small talk is excluded", /needsSandboxFileAnalysis = hasNonImageAttachment && Boolean\(requestText\.trim\(\)\) && !smallTalkOnly/.test(app) && /function isSmallTalkRequest/.test(app) && /do not wait for the user to name the tool or say 'analyze'/.test(app));
check("tool prompts and workspace skills are scoped; file-generation prompts are request-gated", /if \(S\.settings\.web && \(explicitWebRequest \|\| !hasUploadedNonImage\)\)/.test(app) && /if \(wantsArtifact\) parts\.push\(ARTIFACT_TOOL_DOC\)/.test(app) && /if \(!hasExplicitFileOutputIntent\(text\)\) return ""/.test(app) && /name === "universal-file-analysis"\) return attachmentAnalysisTurn/.test(server));
check("sandbox-only requests discard unrelated generated document, task, memory and artifact tool blocks", app.includes("const memOps = sandboxOnlyTurn ? [] : parsedMemOps") && app.includes("const taskOps = sandboxOnlyTurn ? [] : parsedTaskOps") && app.includes("const docOps = sandboxOnlyTurn ? [] : parsedDocOps") && app.includes("let clean = sandboxOnlyTurn"));
const fileIntentStart = app.indexOf("function requestedFileOutputFormat");
const fileIntentEnd = app.indexOf("function systemPrompt", fileIntentStart);
const fileOutputIntent = vm.runInNewContext("(() => { " + app.slice(fileIntentStart, fileIntentEnd) + "; return hasExplicitFileOutputIntent; })()");
check("tool intent avoids generating a PDF for a request to summarize an attached PDF", !fileOutputIntent("Generate a summary of the attached PDF") && fileOutputIntent("Create a PowerPoint summarizing the attached PDF") && fileOutputIntent("Generate a PDF report from this spreadsheet"));
check("file analysis skips unrelated web decisions and generic task-trigger phrases", /!opts\.trigger && !smallTalkOnly && \(!hasNonImageAttachment \|\| explicitWebRequest\)/.test(app) && /TASK_HINT_RE =[^;]*wake\\s\+me\)\\b/i.test(app) && !/TASK_HINT_RE =[\\s\\S]*?tell\\s\+me\|let\\s\+me/.test(app));
check("initial prompt directs autonomous file analysis without unnecessary clarification", /AUTONOMOUS FILE-ANALYSIS MODE[\s\S]*?do not ask what they want done[\s\S]*?Return runnable Python in a complete/.test(app));
check("raw Python code and intermediate assistant text stay hidden during attachment analysis", /lb\.innerHTML = needsSandboxFileAnalysis && !sandboxSynthesisVisible \? "" : md\(slice, \{ hideAllCode: true \}\)/.test(app) && /Starting the Python runtime while the analysis code is prepared/.test(app));
check("a model refusal triggers one explicit retry and no-analysis warning rather than a silent skip", /sandboxFileRetries < 1[\s\S]*?Do not say the analysis tool is unavailable[\s\S]*?one runnable Python block/.test(app) && /The attached files were not analyzed because the model did not return an executable Python block after retry/.test(app));
check("server loads only the workspace skill relevant to the current tool scope", /loadWorkspaceSkills\(\)\.filter\(\(skill\)/.test(server) && /name === "universal-file-analysis"\) return attachmentAnalysisTurn/.test(server) && /name === "web-search"\) return !!payload\.web/.test(server) && /sys\.content \+=/.test(server));
check("prompt documents optional pure-Python packages", /Install additional pure-Python packages on demand with install_package[\s\S]*?python-docx/.test(prompt));
check("AI Computer is explicitly general-purpose for workspace file generation", /general-purpose for Python computation, data processing, and workspace file generation\/manipulation/.test(prompt));
check("Word and PowerPoint generation is directed to dedicated app tools", /Use the dedicated Word and presentation app tools/.test(prompt));
check("sandbox prompt no longer directs document-generation workflows", !/For a PowerPoint, output a complete Python script|For PDF generation, prefer fpdf2/.test(prompt));

check("Python package installs are deferred until source imports need those libraries", /type === "prepare"[\s\S]*?preparePythonDependencies\(code, requestId\)/.test(worker) && /modules: \[\"pandas\"\][\s\S]*?pip: \[\"pandas\"\]/.test(worker) && /modules: \[\"pptx\"\][\s\S]*?pip: \[\"python-pptx\"\]/.test(worker) && !/micropip\.install\(\[[\s\S]*?\]\);\s*\n\s*\}/.test(worker));
check("Python sandbox startup does not block on analysis libraries, micropip, or optional QuickJS", /if \(!pyodide\)[\s\S]*?loadPyodide\([\s\S]*?respond\(requestId, \{ type: \"ready\" \}\)/.test(worker) && !/if \(!pyodide\)[\s\S]*?loadPackage\(\"micropip\"\)/.test(worker) && /async function ensureQuickJs\(\)/.test(worker) && /type === \"quickjs-basic\"\)[\s\S]*?await ensureQuickJs\(\)/.test(worker));
check("worker upload handler uses a stream reader and writes chunks to VFS", /type === "upload"[\s\S]*?file\.stream\(\)\.getReader\(\)[\s\S]*?reader\.read\(\)[\s\S]*?pyodide\.FS\.write\(stream, value/.test(worker));
check("worker relies on the VFS stream offset instead of passing a null position", /pyodide\.FS\.write\(stream, value, offset, value\.byteLength - offset\)/.test(worker));
check("worker upload handler creates /uploads and isolates duplicate filenames", /const uploadsDir = "\/uploads"[\s\S]*?while \(exists\(filePath\)\)/.test(worker));
check("worker removes partial uploads and exposes uploaded-file cleanup", /pyodide\.FS\.unlink\(filePath\)[\s\S]*?type === "cleanup-uploads"[\s\S]*?pyodide\.FS\.unlink\(path\)/.test(worker));

check("main thread uploads every selected File before Python execution", /for \(const file of uploadFiles\)[\s\S]*?sandboxRequest\("upload", \{ file \}[\s\S]*?sandboxRequest\("prepare", \{ code: source \}[\s\S]*?sandboxRequest\("run", \{ code: source \}/.test(app));
check("sandbox startup begins as soon as Python analysis starts streaming and reports each phase", /sandboxstarting: \{ state: "writing", text: "Starting Python Sandbox\.\.\."/.test(app) && /sandbox: \{ state: "writing", text: "Preparing Python analysis\.\.\."/.test(app) && /Starting the Python runtime while the analysis code is prepared[\s\S]*?void ensureSandboxReady\(180000, assistant, chat\)/.test(app) && /message\.type === "status"[\s\S]*?pending\.onStatus\(message\)[\s\S]*?if \(!pending\) return/.test(app) && /Downloading Python runtime/.test(worker) && /Installing Python libraries/.test(worker));
check("silent model streams no longer leave file analysis stuck indefinitely", /const readStreamChunk = \(\) => new Promise[\s\S]*?The model is still preparing its response[\s\S]*?180000[\s\S]*?ctrl\.abort\(\)/.test(app) && /streamIdleTimeout/.test(app));
check("main thread forwards selected attachment File objects into Python execution", /const attachmentItems = pending\.slice\(\)[\s\S]*?const uploadFiles = attachmentItems\.map\(\(p\) => p\.file\)\.filter\(Boolean\)[\s\S]*?opts\.uploadFiles = uploadFiles/.test(app) && /runPythonInSandbox\(pythonCode, chat, assistant, opts\.uploadFiles \|\| \[\]\)/.test(app));
check("editing restores persisted attachment bytes and exposes remove/replace chips", /async function editMessage\(m\)[\s\S]*?restoreAttachmentFiles\(m\.id\) : \[\][\s\S]*?pending = restoredItems\.concat\(pending\)[\s\S]*?renderEditAttachmentChip/.test(app) && /async function persistAttachmentFiles[\s\S]*?store\.put\(\{ id: messageId, files \}\)/.test(app));
check("edited messages update attachment metadata and stored blobs instead of silently retaining stale files", /msg\.attachments = attachmentMeta[\s\S]*?persistAttachmentFiles\(msg\.id, attachmentItems\)/.test(app) && /msg\.images = imgs\.map[\s\S]*?else delete msg\.images/.test(app));
check("file-only messages can be sent and chat history stores attachment metadata", /if \(!content && !pending\.length\) return;/.test(app) && /userMsg\.attachments = attachmentMeta/.test(app));
check("AI receives the file manifest in the actual user message with sandbox access guidance", /Attached files:/.test(app) && /streamed to \/uploads\//.test(app) && /File bytes are not retained in saved chat history/.test(app));
check("attached filenames and sizes are visible in the chat bubble", /files\.className = "msg-attachments"[\s\S]*?label\.textContent = attachment\.name/.test(app) && /\.msg-attachment\{/.test(fs.readFileSync(path.join(__dirname, "style.css"), "utf8")));
check("attachment UI retains original File objects without eagerly parsing them", /file: f, dataURL: null[\s\S]*?ready for sandbox analysis/.test(app) && !/const ex = await extractFile\(f\)/.test(app));
check("image preview work is awaited before send so attachments cannot be silently omitted", /pending\.push\(item\)[\s\S]*?item\.ready = readAsDataURL\(f\)/.test(app) && /await Promise\.all\(pending\.map\(\(item\) => item && item\.ready\)\.filter\(Boolean\)\)/.test(app));
check("main thread requests uploaded-file cleanup after each run", /sandboxRequest\("cleanup-uploads"/.test(app));
check("main thread keeps upload progress messages on the active request", /message.type === "upload_progress"[\s\S]*?pending.onProgress/.test(app) && /setStatusFor\(chat, "sandbox", `Uploading \$\{progress.filename\}\.\.\./.test(app));
check("main thread gives large-file analyses an extended bounded execution timeout", /uploadBytes >= 500 \* 1024 \* 1024 \? 15 \* 60 \* 1000/.test(app));
check("missing PDF Root-object errors become a useful re-upload message", /Cannot find Root object in pdf[\s\S]*?verify that it opens in a PDF reader and re-upload a clean copy/.test(app));

async function exerciseWorkerUpload() {
  const disk = new Map();
  const mockFS = {
    mkdir() {},
    open(filePath) { disk.set(filePath, { chunks: [], size: 0 }); return { path: filePath, position: 0 }; },
    write(stream, bytes, offset, length, position) {
      if (position === null) throw new Error("explicit null position is not supported by the VFS");
      const record = disk.get(stream.path);
      const start = position === undefined ? stream.position : position;
      if (start !== record.size) throw new Error("non-sequential VFS write");
      record.chunks.push(bytes.subarray(offset, offset + length));
      record.size += length;
      stream.position = start + length;
      return length;
    },
    close() {},
    stat(filePath) {
      if (filePath === "/uploads") return { mode: 16384 };
      if (!disk.has(filePath)) throw Object.assign(new Error("missing"), { errno: 44 });
      return { mode: 32768, size: disk.get(filePath).size };
    },
    readdir(dir) { return [".", "..", ...Array.from(disk.keys()).filter((key) => key.startsWith(dir + "/")).map((key) => key.slice(dir.length + 1))]; },
    isDir(mode) { return (mode & 16384) === 16384; },
    unlink(filePath) { if (!disk.delete(filePath)) throw new Error("missing"); },
    rmdir() {},
  };
  const posted = [];
  const packageCalls = [];
  const installedPackages = [];
  let messageHandler;
  const self = {
    addEventListener(type, handler) { if (type === "message") messageHandler = handler; },
    postMessage(message) { posted.push(message); },
  };
  const mockPyodide = {
    FS: mockFS,
    async loadPackage(names) { packageCalls.push(...(Array.isArray(names) ? names : [names])); },
    pyimport() { return { async install(names) { installedPackages.push(...names); }, destroy() {} }; },
  };
  const context = { self, mockPyodide, console, Uint8Array, TextDecoder, TextEncoder, setTimeout, clearTimeout };
  vm.runInNewContext(worker.replace("let pyodide = null;", "let pyodide = mockPyodide;"), context, { filename: "sandbox-worker.js" });
  const makeFile = (name, chunks) => ({ name, size: chunks.reduce((sum, chunk) => sum + chunk.length, 0), stream: () => {
    let i = 0;
    return { getReader: () => ({
      async read() { return i < chunks.length ? { done: false, value: new Uint8Array(chunks[i++]) } : { done: true }; },
      async cancel() {}, releaseLock() {},
    }) };
  } });
  const dispatch = async (data) => {
    await messageHandler({ data });
    return posted[posted.length - 1];
  };
  const plainPreparation = await dispatch({ requestId: 10, type: "prepare", code: "print('hello')" });
  check("stdlib-only Python runs do not load any packages", plainPreparation.type === "prepared" && packageCalls.length === 0 && installedPackages.length === 0);
  const pandasPreparation = await dispatch({ requestId: 11, type: "prepare", code: "import pandas as pd\\nprint(pd.__version__)" });
  check("only requested analysis packages are installed and cached", pandasPreparation.type === "prepared" && packageCalls.includes("numpy") && packageCalls.includes("micropip") && installedPackages.join(",") === "pandas");
  const repeatedPreparation = await dispatch({ requestId: 12, type: "prepare", code: "import pandas as pd" });
  check("previously prepared libraries are not loaded again", repeatedPreparation.type === "prepared" && installedPackages.join(",") === "pandas" && packageCalls.filter((name) => name === "numpy").length === 1);
  const first = await dispatch({ requestId: 1, type: "upload", file: makeFile("report.csv", [[97, 44], [98, 10]]) });
  const csvBytes = disk.get(first.path).chunks.flatMap((chunk) => Array.from(chunk));
  check("worker streams all chunks into a readable uploaded VFS file", first.type === "upload_success" && first.path === "/uploads/report.csv" && csvBytes.join(",") === "97,44,98,10");
  const second = await dispatch({ requestId: 2, type: "upload", file: makeFile("report.csv", [[120]]) });
  check("worker safely assigns distinct paths for duplicate uploaded names", second.path === "/uploads/report (2).csv" && disk.size === 2);
  const largeFile = { name: "large.csv", size: 5 * 1024 * 1024 + 1, stream: () => ({ getReader: () => {
    let sent = false;
    return { async read() {
      if (sent) return { done: true };
      sent = true;
      return { done: false, value: new Uint8Array(5 * 1024 * 1024 + 1) };
    }, async cancel() {}, releaseLock() {} };
  } }) };
  const progressStart = posted.length;
  const large = await dispatch({ requestId: 3, type: "upload", file: largeFile });
  const progress = posted.slice(progressStart).find((message) => message.type === "upload_progress");
  check("worker reports progress at 5 MiB intervals during large uploads", large.type === "upload_success" && progress && progress.requestId === 3 && progress.bytesWritten >= 5 * 1024 * 1024 && progress.totalSize === largeFile.size);
  const invalidPdf = await dispatch({ requestId: 4, type: "upload", file: makeFile("broken.pdf", [[210, 177, 103, 90, 230, 185, 84, 132, 37, 80, 68, 70, 45, 49]]) });
  check("worker rejects PDFs whose first bytes are corrupt even if a later signature appears", invalidPdf.type === "error" && /does not begin with a %PDF- signature/.test(invalidPdf.message) && !disk.has("/uploads/broken.pdf"));
  const truncated = await dispatch({ requestId: 5, type: "upload", file: { ...makeFile("truncated.csv", [[97, 98]]), size: 10 } });
  check("worker rejects truncated transfers and removes their partial VFS file", truncated.type === "error" && /Upload size mismatch/.test(truncated.message) && !disk.has("/uploads/truncated.csv"));
  const cleaned = await dispatch({ requestId: 6, type: "cleanup-uploads" });
  check("worker cleanup removes uploaded files from the VFS", cleaned.type === "uploads-cleaned" && cleaned.filesRemoved === 3 && disk.size === 0);
}

(async () => {
  try {
    await exerciseWorkerUpload();
  } catch (error) {
    check("worker upload handler executes in the regression harness", false);
    console.error(error);
  }
  const failures = checks.filter((entry) => !entry.condition);
  console.log(`\n${checks.length - failures.length} passed, ${failures.length} failed`);
  if (failures.length) process.exitCode = 1;
})();
