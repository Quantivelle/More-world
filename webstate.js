"use strict";
/* ============================================================
   webstate.js — the state the Claude app keeps around the web
   search tools, cloned from base.apk.

   REA evidence:
     - the approval gate for reaching a domain:
         APPROVAL_OPTION_ONCE / _ALWAYS / _PER_CHAT / _SITE
         "Allow once" / "Allow for this website" / "Always allow for this
         website" / "Allow for this chat" / "Always allow" / "Deny"
         and CloudNetworkAccess(allowedDomains=…)
       reported with com.anthropic.claude.api.chat.RecordToolApprovalRequest
       -> tool_use_id, is_approved, approval_key, approval_option
     - the tool state between turns:
         com.anthropic.claude.api.chat.ToolState -> tool_name, content, view
     - the tuning signals the app measures on itself:
         FEEDBACK_TYPE_FLAG_WEB_SEARCH_OVERTRIGGER
         FEEDBACK_TYPE_FLAG_WEB_SEARCH_UNDERTRIGGER
         FEEDBACK_TYPE_FLAG_WEB_SEARCH_SOURCES
   ============================================================ */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = __dirname;
const APPROVAL_TIMEOUT_MS = 120000;

/* a website is the same website with or without "www.", a port, a trailing
   dot or a different letter case. Normalising here is what makes "Allow for
   this chat" keep working on the next request instead of asking again. */
function normaliseDomain(domain) {
  let d = String(domain || "").trim().toLowerCase();
  if (!d) return "";
  if (d.indexOf("://") !== -1) {
    try {
      d = new URL(d).hostname;
    } catch {}
  }
  d = d.replace(/:\d+$/, "").replace(/\.$/, "");
  d = d.replace(/^www\./, "").replace(/^m\./, "").replace(/^mobile\./, "");
  return d;
}

const APPROVAL_OPTIONS = {
  ONCE: "once",
  ALWAYS: "always",
  PER_CHAT: "per_chat",
  SITE: "site",
};

const FEEDBACK_TYPES = {
  OVERTRIGGER: "web_search_overtrigger",
  UNDERTRIGGER: "web_search_undertrigger",
  SOURCES: "web_search_sources",
};

let state = {
  allowedDomains: {}, // domain -> "always" (kept between runs)
  sessionDomains: {}, // domain -> "site" (this run only)
  chatDomains: {}, // chatId -> [domain] (allowed for this chat)
  searches: 0, // how many web searches this device made
  feedback: { web_search_overtrigger: 0, web_search_undertrigger: 0, web_search_sources: 0 },
  feedbackRecords: {}, // messageId -> { type, reason }
  toolStates: {}, // tool_use_id -> { tool_name, content, view }
};

/* where the file lives. the workspace first, a temp folder when the
   workspace cannot be written to (some sandboxes and locked-down setups) */
let FILE = process.env.OPENCHAT_STATE_FILE || path.join(ROOT, "webstate.json");

function writable(file) {
  try {
    if (fs.existsSync(file)) {
      fs.appendFileSync(file, "");
      return true;
    }
    fs.writeFileSync(file, "{}");
    return true;
  } catch {
    return false;
  }
}

if (!writable(FILE)) {
  const alt = path.join(os.tmpdir(), "openchat-webstate.json");
  if (writable(alt)) FILE = alt;
}

function load() {
  try {
    if (fs.existsSync(FILE)) {
      const raw = JSON.parse(fs.readFileSync(FILE, "utf8"));
      if (raw && typeof raw === "object") {
        const allowed = {};
        for (const [k, v] of Object.entries(raw.allowedDomains || {})) {
          const d = normaliseDomain(k);
          if (d) allowed[d] = v;
        }
        const chats = {};
        for (const [c, list] of Object.entries(raw.chatDomains || {})) {
          const clean = [];
          for (const domain of Array.isArray(list) ? list : []) {
            const d = normaliseDomain(domain);
            if (d && !clean.includes(d)) clean.push(d);
          }
          if (clean.length) chats[String(c)] = clean;
        }
        state = {
          allowedDomains: allowed,
          sessionDomains: {},
          chatDomains: chats,
          searches: Number(raw.searches) || 0,
          feedback: { ...state.feedback, ...(raw.feedback || {}) },
          feedbackRecords: raw.feedbackRecords && typeof raw.feedbackRecords === "object" ? raw.feedbackRecords : {},
          toolStates: raw.toolStates && typeof raw.toolStates === "object" ? raw.toolStates : {},
        };
      }
    }
  } catch {}
}

function save() {
  try {
    fs.writeFileSync(FILE, JSON.stringify(state, null, 1));
  } catch {}
}

load();

/* ---------- the pending approvals ---------- */
const pending = new Map();
let seq = 0;

/**
 * Ask the user whether the assistant may reach a website.
 * Resolves with { approved, option }.
 */
function requestApproval(req) {
  const id = "ap_" + Date.now().toString(36) + "_" + (++seq).toString(36);
  const requested = Number(req.timeoutMs);
  const timeoutMs = requested > 0 ? Math.min(requested, 10 * 60 * 1000) : APPROVAL_TIMEOUT_MS;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve({ approved: false, option: APPROVAL_OPTIONS.ONCE, timedOut: true });
    }, timeoutMs);
    const domain = normaliseDomain(req.domain);
    pending.set(id, { ...req, domain, id, resolve, timer });
    if (typeof req.notify === "function") {
      try {
        req.notify(id);
      } catch {}
    }
  });
}

function resolveApproval(id, approved, option) {
  const p = pending.get(id);
  if (!p) return false;
  pending.delete(id);
  clearTimeout(p.timer);
  const opt = option || APPROVAL_OPTIONS.ONCE;
  if (approved) allowDomain(p.domain, opt, p.chatId);
  p.resolve({ approved: !!approved, option: opt });
  return true;
}

function pendingApprovals() {
  return [...pending.values()].map((p) => ({
    id: p.id,
    url: p.url,
    domain: p.domain,
    toolName: p.toolName,
    toolUseId: p.toolUseId,
  }));
}

/* ---------- the allowed domains ----------
   four scopes, exactly like the app:
     once     - this one fetch only
     per_chat - this website for this chat
     site     - this website for this session
     always   - this website, also the next time the app starts
*/
function allowDomain(domain, scope, chatId) {
  const d = normaliseDomain(domain);
  if (!d) return;
  if (scope === APPROVAL_OPTIONS.ALWAYS) {
    state.allowedDomains[d] = APPROVAL_OPTIONS.ALWAYS;
    save();
    return;
  }
  if (scope === APPROVAL_OPTIONS.SITE) {
    if (!state.sessionDomains) state.sessionDomains = {};
    state.sessionDomains[d] = APPROVAL_OPTIONS.SITE;
    return;
  }
  if (scope === APPROVAL_OPTIONS.PER_CHAT) {
    const c = String(chatId || "");
    if (!c) return;
    if (!state.chatDomains) state.chatDomains = {};
    if (!state.chatDomains[c]) state.chatDomains[c] = [];
    if (!state.chatDomains[c].includes(d)) state.chatDomains[c].push(d);
    save();
  }
}

function isDomainAllowed(domain, chatId) {
  const d = normaliseDomain(domain);
  if (!d) return false;
  if (state.allowedDomains && state.allowedDomains[d]) return true;
  if (state.sessionDomains && state.sessionDomains[d]) return true;
  const c = String(chatId || "");
  if (c && state.chatDomains && state.chatDomains[c] && state.chatDomains[c].includes(d)) return true;
  return false;
}

/* which scope covers a domain right now - the sheet says so */
function domainScope(domain, chatId) {
  const d = normaliseDomain(domain);
  if (!d) return "";
  if (state.allowedDomains && state.allowedDomains[d]) return APPROVAL_OPTIONS.ALWAYS;
  if (state.sessionDomains && state.sessionDomains[d]) return APPROVAL_OPTIONS.SITE;
  const c = String(chatId || "");
  if (c && state.chatDomains && state.chatDomains[c] && state.chatDomains[c].includes(d)) return APPROVAL_OPTIONS.PER_CHAT;
  return "";
}

/* every domain the user has opened with its scope. Called with no chatId
   it returns the plain list the System panel shows. */
function allowedDomains(chatId) {
  if (chatId === undefined) return Object.keys(state.allowedDomains || {});
  const out = {};
  for (const d of Object.keys(state.allowedDomains || {})) out[d] = APPROVAL_OPTIONS.ALWAYS;
  for (const d of Object.keys(state.sessionDomains || {})) if (!out[d]) out[d] = APPROVAL_OPTIONS.SITE;
  const c = String(chatId || "");
  const perChat = (state.chatDomains || {})[c] || [];
  for (const d of perChat) if (!out[d]) out[d] = APPROVAL_OPTIONS.PER_CHAT;
  return out;
}

/* ---------- how many searches this device made ---------- */
function addSearch(n) {
  state.searches = (state.searches || 0) + (Number(n) || 1);
  save();
  return state.searches;
}

function searchCount() {
  return state.searches || 0;
}

/* ---------- the feedback the app measures on itself ---------- */
function addFeedback(type) {
  const t = String(type || "");
  if (!(t in state.feedback)) return null;
  state.feedback[t] = (state.feedback[t] || 0) + 1;
  save();
  return state.feedback[t];
}

/* take one back - the user withdrew the rating */
function removeFeedback(type) {
  const t = String(type || "");
  if (!(t in state.feedback)) return null;
  state.feedback[t] = Math.max(0, (state.feedback[t] || 0) - 1);
  save();
  return state.feedback[t];
}

/* remember what a message was rated, so a withdrawal knows what to undo */
function setFeedbackRecord(messageId, type, reason) {
  const id = String(messageId || "");
  if (!id) return;
  if (type) state.feedbackRecords[id] = { type, reason: reason || "" };
  else delete state.feedbackRecords[id];
  save();
}

function feedbackRecord(messageId) {
  return state.feedbackRecords[String(messageId || "")] || null;
}

function feedbackProfile() {
  const f = state.feedback;
  return {
    overtrigger: f.web_search_overtrigger || 0,
    undertrigger: f.web_search_undertrigger || 0,
    sources: f.web_search_sources || 0,
  };
}

/* the thresholds the classifier uses, moved by what the user reported */
function decisionProfile() {
  const p = feedbackProfile();
  return { overtrigger: Math.min(2, p.overtrigger), undertrigger: Math.min(2, p.undertrigger) };
}

/* ---------- the tool state between turns ---------- */
function setToolState(toolUseId, toolName, content, view) {
  if (!toolUseId) return;
  state.toolStates[toolUseId] = { tool_name: toolName, content, view };
  if (Object.keys(state.toolStates).length > 200) {
    const k = Object.keys(state.toolStates);
    for (const key of k.slice(0, k.length - 200)) delete state.toolStates[key];
  }
  save();
}

function toolStates() {
  return state.toolStates;
}

module.exports = {
  APPROVAL_OPTIONS,
  FEEDBACK_TYPES,
  file: () => FILE,
  normaliseDomain,
  requestApproval,
  resolveApproval,
  pendingApprovals,
  allowDomain,
  isDomainAllowed,
  domainScope,
  allowedDomains,
  addSearch,
  searchCount,
  addFeedback,
  removeFeedback,
  setFeedbackRecord,
  feedbackRecord,
  feedbackProfile,
  decisionProfile,
  setToolState,
  toolStates,
};
