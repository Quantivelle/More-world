/* ============================================================
   EVALUATION — a quality signal on one answer
   ============================================================

   First-party, MIT, zero dependencies.

   IMPORTANT: this costs one extra model call per answer. The app already
   makes a task-extraction call and a title call on some turns, so a third
   automatic call would be a real regression in latency and (on paid keys)
   in money. It is therefore **opt-in**: `S.settings.evaluate` defaults to
   false, and nothing is called until the user turns it on in Settings.

   The call itself is deliberately tiny: a strict rubric, 4 output tokens,
   temperature 0. It returns a 1-5 score and a one-word reason.
*/

const EVAL_SYSTEM = `You grade one answer to one user question.

Score it 1 to 5:
5 — fully answers the question, consistent with the context, nothing invented
4 — answers it well, minor gaps
3 — partially answers, or hedges without need
2 — barely addresses the question, or misses the point
1 — wrong, empty, or contradicts the context

Judge only against the question and the context you are given. Do not reward length.

Reply with ONE line, exactly:
SCORE: <1-5> | WHY: <three words or fewer, no punctuation>`;

const EVAL_MAX_CONTEXT = 6000; // characters of context sent to the grader
const EVAL_MAX_ANSWER = 4000;

/** Build the grader request for one finished answer. */
function evalMessages({ question, answer, context }) {
  const q = String(question || "").slice(0, 2000);
  const a = String(answer || "").slice(0, EVAL_MAX_ANSWER);
  const c = String(context || "").slice(0, EVAL_MAX_CONTEXT);
  const user = c
    ? `QUESTION:\n${q}\n\nCONTEXT SUPPLIED TO THE ANSWERER:\n${c}\n\nANSWER TO GRADE:\n${a}`
    : `QUESTION:\n${q}\n\nANSWER TO GRADE:\n${a}`;
  return [
    { role: "system", content: EVAL_SYSTEM },
    { role: "user", content: user },
  ];
}

/**
 * Parse the grader's reply. Returns null when it did not answer in the
 * expected shape — a missing rating is better than a wrong one.
 */
function evalParse(text) {
  const s = String(text || "");
  const m = s.match(/SCORE\s*[:=]\s*([1-5])/i) || s.match(/\b([1-5])\s*(?:\/\s*5)?\b/);
  if (!m) return null;
  const score = Number(m[1]);
  if (!(score >= 1 && score <= 5)) return null;
  const w = s.match(/WHY\s*[:=]\s*([^\n|]+)/i);
  let why = w ? w[1].trim() : "";
  why = why.replace(/[.;,]+$/, "").slice(0, 40);
  return { score, why };
}

/** The single-character label shown next to the answer. */
function evalLabel(score) {
  const n = Number(score);
  if (!(n >= 1 && n <= 5)) return "";
  return n === 5 ? "5/5" : n === 4 ? "4/5" : n === 3 ? "3/5" : n === 2 ? "2/5" : "1/5";
}

export { evalMessages, evalParse, evalLabel, EVAL_SYSTEM };
