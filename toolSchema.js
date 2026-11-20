/* OpenAI function-calling schemas for the browser-local AI Computer. */
(function (root, factory) {
  const tools = factory();
  if (typeof module === "object" && module.exports) module.exports = tools;
  if (root) {
    root.aiComputerToolSchema = tools;
    root.SANDBOX_TOOL_SCHEMA = tools;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const fn = (name, description, properties, required) => ({
    type: "function",
    function: {
      name,
      description,
      parameters: {
        type: "object",
        properties,
        required,
        additionalProperties: false
      }
    }
  });
  const string = (description) => ({ type: "string", description });
  return [
    fn("run_python", "Execute Python in the browser. Use for: data analysis (pandas), math (numpy), file generation (CSV; Excel via openpyxl, preloaded in the background when available), image processing (Pillow), and any computation. Files go to /workspace. The working directory is /workspace. Any file written with a relative path (e.g. open('data.csv','w')) lands in /workspace. Prefer absolute paths like /workspace/data.csv for clarity. Print output to see results. Install pure-Python packages via install_package first if needed. IMPORTANT: Files created by Python are NOT downloaded automatically. They live only in /workspace. If the user asked for a file, you MUST call download() with the file's path immediately after creating it. Do not ask permission — download is silent and saves to the user's Downloads folder.", { code: string("Python source code to execute") }, ["code"]),
    fn("read_file", "Read a UTF-8 text file. Use when you need to inspect content saved in the AI Computer workspace. Paths must be under /workspace.", { path: string("File path under /workspace") }, ["path"]),
    fn("write_file", "Write UTF-8 text into the AI Computer workspace. Use to save notes, scripts, CSV, or other text output. Auto-creates parent directories. Paths must be under /workspace.", { path: string("Destination path under /workspace"), content: string("UTF-8 text content") }, ["path", "content"]),
    fn("list_dir", "List files and folders in the AI Computer workspace. Use to discover saved files before reading or downloading them. Paths must be under /workspace.", { path: string("Directory path under /workspace") }, ["path"]),
    fn("delete_file", "Delete a file from the AI Computer workspace when the user asks to remove it or temporary cleanup is needed. Paths must be under /workspace.", { path: string("File path under /workspace") }, ["path"]),
    fn("download", "Call this for every file the user wants saved to their device. Use immediately after creating the file. Returns {ok, filename, size, path}. The download triggers automatically — the user sees a '📥 Downloaded X' confirmation.", { path: string("File path under /workspace") }, ["path"]),
    fn("install_package", "Install a pure-Python package (no native C extensions) via micropip. Use for openpyxl, python-docx, python-pptx, beautifulsoup4, etc. Returns an error for packages requiring native binaries.", { name: string("Package name to install") }, ["name"])
  ];
});
