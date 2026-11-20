/* ============================================================
   toolSchema.js — OpenAI/OpenRouter function-calling definitions
   for the v86 browser sandbox. Pass SANDBOX_TOOL_SCHEMA as the
   `tools` array in a chat completion and route the returned
   tool_calls to sandbox.js:

     exec        → sandbox.exec(args.command)
     read_file   → sandbox.readFile(args.path)
     write_file  → sandbox.writeFile(args.path, args.content)
     list_dir    → sandbox.listDir(args.path)
     download    → sandbox.downloadFile(args.path)

   No upload tool exists: files enter the VM only via write_file.
   All paths must be absolute POSIX paths; /workspace is the
   conventional working directory.
   ============================================================ */

export const SANDBOX_TOOL_SCHEMA = [
  {
    type: "function",
    function: {
      name: "exec",
      description:
        "Run a single-line Linux shell command (busybox: coreutils, find, grep, sed, awk, tar, curl-less wget, base64, ...) inside the user's browser VM. Use this for any computation, data transformation, file inspection, package-free scripting, or verifying results. stdout and stderr are merged on the serial console and returned in `stdout`; `exit` carries the command's exit code. Do NOT use for interactive programs (no stdin beyond the command line) or for commands that never terminate.",
      parameters: {
        type: "object",
        properties: {
          command: {
            type: "string",
            description:
              "The command line to run, e.g. `uname -a`, `cat /workspace/a.txt`, `ls -la /workspace`. Must be a single line.",
          },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description:
        "Read a file from the VM filesystem (utf-8 text). Use this after exec-based operations to check what a command produced, or when the user asks about a file in the sandbox. For binary files this still returns the bytes as text — prefer exec with base64 for binaries.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Absolute path inside the VM, e.g. /workspace/a.txt.",
          },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description:
        "Create or overwrite a file inside the VM filesystem with the given utf-8 content. Use this to stage inputs (code, data, configs, documents) before running them with exec. Parent directories are created automatically. Prefer this over echo/cat heredocs via exec.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Absolute path inside the VM, e.g. /workspace/main.py.",
          },
          content: {
            type: "string",
            description: "Full content to write (utf-8).",
          },
        },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_dir",
      description:
        "List a directory inside the VM (`ls -la`). Use this to discover what exists in /workspace before reading or modifying files, and to confirm that exec-created files actually landed where expected.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Absolute directory path inside the VM, e.g. /workspace.",
          },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "download",
      description:
        "Download a file from the VM to the user's machine (triggers a browser download). Use this when the user wants to keep a file produced inside the sandbox — reports, generated documents, results. The VM filesystem is ephemeral, so offer this for anything worth keeping.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Absolute path of the VM file to download, e.g. /workspace/report.pdf.",
          },
        },
        required: ["path"],
      },
    },
  },
];

export default SANDBOX_TOOL_SCHEMA;
