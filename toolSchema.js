/* OpenAI function-calling schemas for the browser-local AI Computer. */
(function (root, factory) {
  const tools = factory();
  if (typeof module === "object" && module.exports) module.exports = tools;
  if (root) root.aiComputerToolSchema = tools;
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
    fn("run_python", "Execute Python. Returns stdout/stderr. Pre-loaded: numpy, pandas, openpyxl, Pillow. Install more via install_package. Use for computation, data analysis, file manipulation.", { code: string("Python source code to execute") }, ["code"]),
    fn("read_file", "Read text file from /workspace.", { path: string("File path under /workspace") }, ["path"]),
    fn("write_file", "Write text to /workspace. Auto-creates dirs. Persists across reloads.", { path: string("Destination path under /workspace"), content: string("UTF-8 text content") }, ["path", "content"]),
    fn("list_dir", "List files under /workspace.", { path: string("Directory path under /workspace") }, ["path"]),
    fn("delete_file", "Delete file under /workspace.", { path: string("File path under /workspace") }, ["path"]),
    fn("download", "Download file from /workspace to user's device.", { path: string("File path under /workspace") }, ["path"]),
    fn("install_package", "Install pure-Python package via micropip. Returns {ok, version} or error.", { name: string("Package name to install") }, ["name"])
  ];
});
