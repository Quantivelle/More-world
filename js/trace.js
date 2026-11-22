/* ============================================================
   TRACE — what the app actually did for one answer
   ============================================================

   First-party, MIT, zero dependencies. This is a plain in-memory log of
   the steps a turn went through, so the user can see what happened in the
   background. It is not telemetry: nothing here is ever sent anywhere, and
   the log is discarded when the chat is closed.

   A span is { step, detail, status, ms, at }.
*/

const TRACE_MAX_SPANS = 60;

/** A log for one turn. Cheap to create, cheap to append to. */
function traceStart() {
  return { spans: [], t0: Date.now() };
}

/**
 * Record one step.
 * @param {object} trace   from traceStart()
 * @param {string} step    short name, e.g. "Retrieval"
 * @param {string} detail  what it did, e.g. "11 files, 48 KB"
 * @param {string} status  "ok" | "skip" | "fail"
 * @param {number} [ms]    duration; defaults to the time since the last span
 */
function traceSpan(trace, step, detail, status = "ok", ms) {
  if (!trace || !Array.isArray(trace.spans)) return;
  if (trace.spans.length >= TRACE_MAX_SPANS) return;
  const now = Date.now();
  const last = trace.spans.length ? trace.spans[trace.spans.length - 1].end : trace.t0;
  const duration = Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : Math.max(0, now - last);
  trace.spans.push({
    step: String(step || "step").slice(0, 40),
    detail: String(detail || "").slice(0, 160),
    status: status === "fail" || status === "skip" ? status : "ok",
    ms: duration,
    at: now,
    end: now,
  });
}

/** Time a synchronous or awaited call and record it as one span. */
async function traceDo(trace, step, detail, fn) {
  const t = Date.now();
  try {
    const result = await fn();
    traceSpan(trace, step, detail, "ok", Date.now() - t);
    return result;
  } catch (err) {
    traceSpan(trace, step, (err && err.message) || "failed", "fail", Date.now() - t);
    throw err;
  }
}

/** Total elapsed time across the spans. */
function traceTotal(trace) {
  if (!trace || !Array.isArray(trace.spans)) return 0;
  return trace.spans.reduce((n, s) => n + (Number(s.ms) || 0), 0);
}

/**
 * A one-line summary for the collapsed panel: "6 steps · 412 ms".
 */
function traceSummary(trace) {
  const n = trace && Array.isArray(trace.spans) ? trace.spans.length : 0;
  if (!n) return "No trace";
  return n + (n === 1 ? " step" : " steps") + " · " + traceTotal(trace) + " ms";
}

/** Shape the trace for storage on a message. Never throws. */
function traceFreeze(trace) {
  if (!trace || !Array.isArray(trace.spans) || !trace.spans.length) return null;
  return trace.spans.slice(0, TRACE_MAX_SPANS).map((s) => ({
    step: s.step,
    detail: s.detail,
    status: s.status,
    ms: s.ms,
  }));
}

export { traceStart, traceSpan, traceDo, traceTotal, traceSummary, traceFreeze, TRACE_MAX_SPANS };
