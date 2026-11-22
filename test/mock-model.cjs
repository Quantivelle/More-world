/* a tiny OpenAI-compatible mock: records every request so the test can prove
   what the app sent (system prompt, title call, chat turn).

   /__seen   -> every JSON body the app posted, in order
   /__reset  -> forget them
   /__grader -> "score" (default) or "bad" — what the grader replies
   /models   -> one free model, so the app can boot without a real key
   /chat/completions -> an SSE reply (a title for the naming call, a
                        rubric line for the opt-in grader)
*/
const http = require("http");

const seen = [];
/* tests can make the grader ramble instead of scoring, to prove the app
   refuses an unusable grade rather than inventing one */
let graderMode = "score";
const PORT = Number(process.env.MOCK_PORT || 5312);

const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const url = req.url || "";
    if (url.startsWith("/__seen")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(seen));
      return;
    }
    if (url.startsWith("/__reset")) {
      seen.length = 0;
      res.writeHead(200, { "content-type": "application/json" });
      res.end("[]");
      return;
    }
    if (url.startsWith("/__grader")) {
      graderMode = url.includes("bad") ? "bad" : "score";
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ graderMode }));
      return;
    }
    if (url.startsWith("/models")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "mock/free", name: "Mock model", context_length: 128000 }] }));
      return;
    }
    if (url.startsWith("/chat/completions")) {
      const parsed = JSON.parse(body || "{}");
      seen.push(parsed);
      const all = JSON.stringify(parsed.messages || []);
      const isTitle = /You name a chat/.test(all);
      const isGrader = /You grade one answer/.test(all);
      const text = isTitle
        ? "Q3 pricing deck for Acme"
        : isGrader
        ? graderMode === "bad"
          ? "I am not able to grade this answer."
          : "SCORE: 4 | WHY: answers well"
        : "This is the answer for the project chat. It used the project files.";
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: "stop" }] })}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }
    res.writeHead(404);
    res.end();
  });
});

server.listen(PORT, "127.0.0.1", () => console.log("mock model on " + PORT));
