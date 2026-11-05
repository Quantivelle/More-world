"use strict";
/* ============================================================
   webdecide.js — the decision system that decides when to search
   the web, cloned from the Claude Android app (base.apk) and made
   stricter about the indirect and the complicated questions.

   REA evidence (com.anthropic.claude, the shipped APK):
     - resources.arsc, exact user facing copy:
         web_search_title             = "Web search"
         web_search_description       = "Claude will automatically search the web
                                        when it determines it needs current
                                        information"
         search_tool_searching_web    = "Searching the web…"
         search_tool_searched_web     = "Searched the web"
         search_tool_searching_for_query = "Searching for “%1$s”…"
         search_tool_searched_for_query  = "Searched for “%1$s”"
         search_tool_searching_sources   = "Searching sources…"
         search_tool_searched_sources    = "Searched sources"
         ccr_verb_searching_web      = "Searching web"
         ccr_verb_searched_web       = "Searched web"
         ccr_tool_action_search_web  = "search the web"
         ccr_tool_action_search_web_for = "search the web for"
         ccr_usage_card_web_searches = "Web searches"
         web_fetch_sheet_title       = "Fetched link"
     - the settings the app keeps (kotlinx.serialization serial names):
         com.anthropic.claude.api.account.AccountSettings
                                     -> enabled_web_search
         com.anthropic.claude.api.chat.ChatConversationSettings
                                     -> enabled_web_search
         com.anthropic.claude.api.chat.UpdatableChatConversationSettings
                                     -> enabled_web_search
         AccountNewChatDefaults(offersWebSearchSetting=…)
     - the request the app sends:
         com.anthropic.claude.api.chat.ChatCompletionRequest
              -> prompt, timezone, model, attachments, files, rendering_mode,
                 input_mode, tools, parent_message_uuid, create_conversation_params,
                 tool_states, effort, thinking_mode, completion_request_id,
                 turn_message_uuids
         com.anthropic.claude.api.chat.tool.Tool.KnownTool -> name, type
       so the web search travels as a server tool {name:"web_search",
       type:"web_search_v0"} inside "tools", never as a separate flag.
     - the tool input the model produces:
         com.anthropic.claude.tool.model.SearchToolInput -> query
     - the tool row kinds (enum, class Lwo4;):
         GENERIC, SHELL, FILE_READ, FILE_WRITE, FILE_EDIT, FILE_SEARCH,
         WEB_SEARCH, WEB_FETCH, AGENT, DISPLAY_CARD, TASK_LIST, SKILL, QUESTION
     - the tools the app treats specially (class Lvhk;):
         web_fetch, conversation_search, project_knowledge_search
     - the approval gate for reaching a domain:
         APPROVAL_OPTION_ONCE / _ALWAYS / _PER_CHAT / _SITE
         "Allow once" / "Allow for this website" / "Always allow for this website"
         "Allow Claude to %1$s %2$s?" / "Deny"
         and CloudNetworkAccess(allowedDomains=…)
       recorded with com.anthropic.claude.api.chat.RecordToolApprovalRequest
       -> tool_use_id, is_approved, approval_key, approval_option
     - the state the tool keeps between turns:
         com.anthropic.claude.api.chat.ToolState -> tool_name, content, view
     - the tuning signals the app measures on itself:
         FEEDBACK_TYPE_FLAG_WEB_SEARCH_OVERTRIGGER
         FEEDBACK_TYPE_FLAG_WEB_SEARCH_UNDERTRIGGER
         FEEDBACK_TYPE_FLAG_WEB_SEARCH_SOURCES
         SEARCH_TOOL_INVOCATION / RESEARCH_TOOL_INVOCATION
     - the availability gate:
         selection_web_search_availability and the CLOUD_WEB_SEARCH_DETECT
         capability probe.

   How the decision is made
   -----------------------
   The original leaves the decision to the model: the app hands the model a
   web_search tool and the model calls it when it needs current information.
   The app never searches by itself.

   This clone keeps that, and adds a local reader in front of it that works
   out what KIND of question it is, so the right thing happens:

     "offline" - the answer does not change (history, definitions, how a
                 mechanism works, writing, translating, coding). The web is
                 not on the table at all.
     "defer"   - the app is not sure. The web IS on the table and the model
                 decides. This is where the open-ended questions land.
     "search"  - the message is likely to need something that changes over
                 time. The web is on the table and the model is told so.

   The reader is not one keyword list. It combines:

     - direct signals:    "what is the news today", "weather in Berlin"
     - live signals:      prices, scores, rates, stocks, schedules, weather
     - present-state:     "is X still supported", "is X open now"
     - evaluation:        "is X worth buying", "should I switch", "which is
                           better", "any good", "reviews", "vs"
     - recent change:     new laws, policies, releases, updates, tariffs
     - named roles:      "who is the current CEO/president/coach"
     - practical time:   visas, flights, opening hours, "near me"
     - freshness:        current/future years, "this year", "as of today",
                         yesterday/tomorrow/this week, version numbers
     - complexity:       more than one changing part in the same question
     - context:          a short follow-up after a search stays on the web

   and it subtracts what never changes:

     - history markers, definitions, explanations of mechanisms
     - coding and writing tasks (unless the user explicitly asks to search)
     - math, creative writing, greetings, personal questions

   Every signal has a weight, and the reason that fired is reported back so
   the System panel can say why. The hint the model receives follows the
   same rubric, so a model that ignores a direct keyword still knows when
   its own knowledge may be stale.
   ============================================================ */

/* ---------- the copy, taken from the app's own resources ---------- */
const COPY = {
  title: "Web search",
  description: "OpenChat will automatically search the web when it determines it needs current information",
  searching: "Searching the web…",
  searched: "Searched the web",
  searchingFor: 'Searching for “%s”…',
  searchedFor: 'Searched for “%s”',
  searchingSources: "Searching sources…",
  searchedSources: "Searched sources",
  searchingShort: "Searching web",
  searchedShort: "Searched web",
  action: "search the web",
  actionFor: "search the web for",
  usage: "Web searches",
  fetchSheetTitle: "Fetched link",
  approvalOnce: "Allow once",
  approvalChat: "Allow for this chat",
  approvalSession: "Allow for this session",
  approvalAlways: "Always allow",
  approvalSite: "Allow for this website",
  approvalAlwaysSite: "Always allow for this website",
  approvalDeny: "Deny",
  approvalHeader: "Allow OpenChat to %1$s %2$s?",
  approvalHeaderNoContent: "Allow OpenChat to %1$s?",
};

/* ---------- the settings keys the app keeps ---------- */
const SETTINGS = {
  account: "enabled_web_search",
  conversation: "enabled_web_search",
  newChatDefaults: "offersWebSearchSetting",
};

/* ---------- the server tools ---------- */
const TOOLS = {
  webSearch: { name: "web_search", type: "web_search_v0", verb: "search the web for" },
  webFetch: { name: "web_fetch", type: "web_fetch_v0", verb: "fetch" },
  userLocation: { name: "user_location", type: "user_location_v0", verb: "look up" },
  userTime: { name: "user_time", type: "user_time_v0", verb: "read" },
};

/* ---------- the tool row kinds (enum Lwo4;) ---------- */
const TOOL_ROW_KINDS = [
  "GENERIC",
  "SHELL",
  "FILE_READ",
  "FILE_WRITE",
  "FILE_EDIT",
  "FILE_SEARCH",
  "WEB_SEARCH",
  "WEB_FETCH",
  "AGENT",
  "DISPLAY_CARD",
  "TASK_LIST",
  "SKILL",
  "QUESTION",
  "SCHEDULED_TASK",
  "UNSPECIFIED",
];

/* ---------- the approval options (APPROVAL_OPTION_*) ---------- */
const APPROVAL_OPTIONS = {
  ONCE: "once",
  ALWAYS: "always",
  PER_CHAT: "per_chat",
  SITE: "site",
};

/* ---------- the feedback the app measures on itself ---------- */
const FEEDBACK_TYPES = {
  OVERTRIGGER: "web_search_overtrigger",
  UNDERTRIGGER: "web_search_undertrigger",
  SOURCES: "web_search_sources",
};

/* ---------- the tool the model gets, in OpenRouter's function format ---------- */
const WEB_SEARCH_TOOL = {
  type: "function",
  function: {
    name: TOOLS.webSearch.name,
    description:
      "Search the web for current information. Use it whenever the answer depends on something that can change: news, prices, weather, scores, schedules, release dates, availability, reviews, recommendations, comparisons, the state of a product, service, company, person, law or policy right now, or anything the user asks you to look up. Also use it for indirect questions that imply the present (\"is X worth it\", \"should I buy Y\", \"which is better\", \"is X still supported\"). Do NOT use it for things that never change: definitions, history, mathematics, how a mechanism works, or your own reasoning. Search first instead of guessing a link - you get back titles, URLs and snippets, and you can read a page afterwards with web_fetch.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "The search query. Use the same words the user used where possible.",
        },
      },
      required: ["query"],
    },
  },
};

/* the second tool: fetching one specific page. It needs the domain approval
   the original asks for (APPROVAL_OPTION_* / CloudNetworkAccess). */
const WEB_FETCH_TOOL = {
  type: "function",
  function: {
    name: TOOLS.webFetch.name,
    description:
      "Read one specific web page and return its text. The web search only gives you titles and snippets, so use this when a result looks like the page that really answers the question. The user has to allow the website first, so only ask for a page you really need. Never invent a URL.",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "The full URL of the page to read." },
      },
      required: ["url"],
    },
  },
};

/* ============================================================
   the vocabulary
   ============================================================ */

/* the user explicitly asks to go and look */
const LOOKUP = [
  "search the web", "search online", "search the internet", "look up", "look it up",
  "look this up", "find online", "find it online", "check online", "check the web",
  "on the internet", "web search", "find me a link", "a link to", "a source for",
  "cite", "citation", "references for", "latest news about", "google it", "google",
  "search for", "browse the web", "browse online", "verify online", "fact check",
  "fact-check", "find out online", "check the latest", "do a search",
  "use internet", "use the internet", "use web", "use the web", "using internet",
  "using the internet", "using the web", "via the internet", "via the web",
  "via internet", "from the internet", "from the web", "on the web", "on internet",
  "internet for", "web for", "internet to", "web to", "internet and", "web and",
  "references", "reference", "refers", "refer to", "refer me", "sources",
  "with sources", "my sources", "cite sources", "citations", "bibliography",
  "research online", "research on the web", "find on the internet", "find on the web",
  "information from the internet", "information from the web", "data from the web",
  "according to the web", "according to the internet",
];

/* the question asks for right now */
const NOW = [
  "today", "tonight", "right now", "now", "current", "currently", "at the moment",
  "this morning", "this afternoon", "this evening", "today's", "todays", "tonight's",
  "as of now", "as of today", "as of this", "this minute", "so far today",
  "at present", "presently", "nowadays", "these days", "this year", "this week",
  "this month", "this season", "this quarter", "right away", "at this time",
];

/* the question asks for the newest thing */
const LATEST = [
  "latest", "newest", "most recent", "up to date", "up-to-date", "just released",
  "just announced", "just launched", "recently", "recent", "current version",
  "latest version", "latest release", "last release", "current release",
  "so far this year", "in the last few days", "over the past few days",
  "past week", "past month", "past year", "newly released", "newly launched",
  "new release", "new update", "current state", "current status", "current situation",
];

/* the question asks for the news */
const NEWS = [
  "news", "headline", "headlines", "what's happening", "whats happening",
  "announcement", "press release", "update on", "updates on", "developments",
  "what happened", "news about", "in the news", "breaking news", "breaking",
  "latest news", "top stories", "what's new", "whats new", "current events",
  "situation in", "state of the world", "any updates", "any news", "story so far",
  "election", "elections", "vote", "votes", "voting", "recall", "recalls",
];

/* the question asks for a number that moves */
const LIVE = [
  "weather", "forecast", "temperature in", "humidity", "rain today", "snow today",
  "score", "standings", "fixture", "fixtures", "who won", "match result",
  "final score", "stock price", "share price", "market cap", "exchange rate",
  "currency rate", "inflation", "interest rate", "unemployment rate", "gold price",
  "oil price", "bitcoin price", "ethereum price", "crypto price", "live score",
  "livescore", "who is winning", "box score", "poll results", "exit poll", "tally",
  "price of", "cost of", "the score", "the latest price", "rate of", "gas price",
  "fuel price", "housing price", "rent price", "market doing", "market today",
  "how is the market", "how are the markets", "s&p", "nasdaq", "dow jones",
  "bitcoin", "ethereum", "cryptocurrency", "crypto", "bitcoin worth",
];

/* the question asks whether something is worth having right now - the
   indirect case: nobody says "current", they ask what is good today */
const EVALUATION = [
  "worth buying", "worth it", "worth the money", "worth the price",
  "should i buy", "should we buy", "should i get", "should i use",
  "should i switch", "should i upgrade", "should i wait", "should i invest",
  "should i download", "should i install", "is it worth", "which is better",
  "which one is better", "which one should", "better than", "good idea",
  "bad idea", "any good", "any better", "any point in", "is it safe",
  "any advice on", "reviews", "review", "rating", "ratings", "reddit",
  "worth buying now", " vs ", " versus ", "best option", "best choice",
  "worth the", "any recommendation", "is buying", "or wait", "or should i",
  "what do you think of", "what do you think about", "thoughts on",
  "opinions on", "people saying", "feedback on", "experience with",
  "good buy", "best value", "safe to buy", "recommend a", "recommend the",
  "recommendation", "recommendations", "good stock", "stock to buy",
  "reliable", "reliability", "is it any good", "is it good",
];

/* the question is about a recent event */
const RECENT_EVENT = [
  "the last", "last night", "last night's", "last week", "last week's",
  "last month", "last month's", "yesterday", "yesterday's", "earlier today",
  "this morning", "this afternoon", "this evening", "the other day",
];

/* the answer depends on something that has recently changed */
const RECENT_CHANGE = [
  "new law", "new rule", "new rules", "new tax", "new taxes", "new policy",
  "new regulation", "new regulations", "amendment", "policy change",
  "price change", "price increase", "price drop", "recently changed",
  "after the update", "since the update", "after the change", "since the change",
  "this year's", "rate hike", "rate cut", "interest rate decision",
  "recently passed", "just passed", "newly", "just came into force", "took effect",
  "take effect", "takes effect", "taking effect", "effective from", "effective today", "has changed", "have changed", "did change",
  "what changed", "what's changed", "whats changed", "new version", "new update",
  "just launched", "just released", "just announced", "newly released",
  "newly launched", "new model", "new iphone", "new galaxy", "new pixel",
  "tariff", "tariffs", "sanctions", "rule change",
];

/* the question asks whether something is still there */
const AVAILABILITY = [
  "still available", "still supported", "still working", "still in stock",
  "still open", "still running", "still operating", "still active",
  "still in effect", "still in force", "in stock", "out of stock", "on sale",
  "discount", "shipping", "available now", "does it support", "still free",
  "free tier", "still possible", "any restrictions", "not working anymore",
  "still works", "buy it", "worth buying", "any good", "any better",
  "still going", "is it down", "is down", "service status", "outage",
  "end of support", "end of life", "deprecated", "discontinued",
  "system requirements", "compatible with", "supported until", "support ends",
  "can i still", "can we still",
];

/* the question is about a version of something */
const VERSION = [
  "changelog", "release notes", "breaking change", "compatibility", "which version",
  "what version", "version support", "end of support", "api change", "migration",
  "deprecation", "end of life", "deprecated", "eol", "still supported",
  "supported version", "update to version", "patch version", "major version",
  "latest release", "current release", "new version", "patch notes", "beta version",
  "release candidate", "sdk version", "api version",
];

/* the question asks for a plan or a time */
const SCHEDULE = [
  "schedule", "upcoming", "next match", "next game", "lineup", "release date",
  "when does", "when is", "when will", "when can", "opening hours", "open now",
  "opens at", "closes at", "showtimes", "timetable", "who's playing", "airing",
  "streaming now", "now streaming", "where to watch", "what time", "what's on",
  "events", "fixture list", "kick off", "start time", "launch date", "come out",
  "coming out", "comes out", "tour dates",
];

/* the question asks for a figure that is counted now */
const POPULATION = [
  "how many people", "population of", "how many users", "how many downloads",
  "how many subscribers", "market share", "user count", "number of users",
  "how many people live", "how many employees", "how many customers",
  "how many members", "net worth", "valuation", "revenue of", "how many players",
];

/* money and markets */
const FINANCE = [
  "stock price", "share price", "market cap", "exchange rate", "inflation",
  "interest rate", "tariff", "tariffs", "recession", "gdp", "cpi", "cost of living",
  "mortgage rate", "bond yield", "stock market", "bull market", "bear market",
  "crypto prices", "bitcoin price", "ethereum price", "gold price", "oil price",
  "consumer price", "tax rate", "taxes", "salary", "wage", "wages", "job market",
  "housing market", "gold", "oil", "interest rates", "the fed", "federal reserve",
  "rate hike", "rate cut",
];

/* the question is about a competition or a team */
const SPORTS = [
  "the match", "the game", "match tonight", "game tonight", "tournament",
  "league", "championship", "world cup", "olympics", "olympic games",
  "premier league", "champions league", "nba", "nfl", "mlb", "nhl", "ipl",
  "cricket", "football", "soccer", "tennis", "formula 1", "f1", "grand prix",
  "playoffs", "playoff", "final", "semifinal", "semi-final", "derby",
];

/* where the user is, right now */
const LOCAL = [
  "near me", "nearby", "in my area", "around me", "open now", "closes at",
  "opens at", "opening hours", "closest", "directions to", "traffic",
  "local time", "weather in", "restaurants in", "hotels in", "best restaurant",
  "gas station", "pharmacy", "atm near", "store hours",
];

/* travelling and other practical, changing rules */
const PRACTICAL = [
  "visa", "passport", "travel advisory", "entry requirements", "do i need a visa",
  "currency exchange", "travel insurance", "flight status", "flight delay",
  "train status", "train delay", "bus schedule", "ferry schedule", "my flight",
  "airport delays", "border rules", "quarantine", "vaccination requirements",
  "weather warning", "emergency alert", "road closure", "live traffic",
];

/* people and roles that change hands */
const PEOPLE_NOW = [
  "current ceo", "current president", "prime minister", "current prime minister",
  "chancellor", "mayor of", "governor of", "ceo of", "president of",
  "leader of", "head of state", "head of government", "coach of", "manager of",
  "owner of", "captain of", "world champion", "current champion",
  "richest person", "most followed", "highest paid", "who is leading",
];

/* software and releases */
const SOFTWARE = [
  "release notes", "changelog", "breaking change", "api version", "sdk version",
  "latest version", "current version", "new version", "update to", "migration guide",
  "deprecation", "end of life", "eol", "supported until", "support ends",
  "compatible with", "system requirements", "download link", "installer",
  "patch notes", "release candidate", "stable version", "nightly build",
];

/* laws, rules and the things they change */
const LEGAL = [
  "new law", "new policy", "new regulation", "bill passed", "court ruling",
  "supreme court", "legislation", "tariff", "ban", "sanctions", "compliance",
  "gdpr", "hipaa", "tax rule", "tax law", "regulation change", "new rules",
  "government announced", "government policy",
];

/* culture and entertainment, where "new" means "out now" */
const CULTURE = [
  "box office", "streaming now", "now streaming", "new movie", "new film",
  "new series", "new season", "new album", "new song", "concert", "tour dates",
  "tickets", "trending", "viral", "what's trending", "new game", "game release",
  "patch notes", "early access",
];

/* health guidance that is revised */
const HEALTH = [
  "latest guidance", "vaccine", "booster", "outbreak", "health advisory",
  "who recommends", "cdc", "nih", "guidelines", "new variant", "covid",
  "flu season", "allergy season", "health warning",
];

/* ---------- the negative vocabulary: these do not change ---------- */
const HISTORY = [
  "history of", "historical", "who invented", "who discovered", "who wrote",
  "who painted", "who composed", "who founded", "who developed", "who designed",
  "who directed", "first president", "first emperor", "first king", "first queen",
  "origin of", "originated", "etymology", "ancient", "medieval", "back then",
  "originally", "was born", "born in", "died in", "biography of", "century ago",
  "in the 19th century", "in the 18th century", "in roman times", "world war",
  "cold war", "industrial revolution",
  "in 1999", "in 2000", "in 2001", "in 2002", "in 2003", "in 2004", "in 2005",
];

const DEFINITION = [
  "definition of", "meaning of", "what does the word", "etymology of",
  "what is meant by", "what is the capital", "what are the capitals",
  "called in spanish", "in german", "explain", "what does it mean", "define",
  "describe how", "concept of",
];

const MECHANISM = [
  "how does", "why does", "why is", "what causes", "difference between",
  "explain how", "how come", "how it works", "why do", "what is the difference",
  "pros and cons of", "how to improve", "steps to", "how do i", "how can i",
  "how should i", "what makes",
];

const WORK = [
  "write", "rewrite", "refactor", "translate", "summarise", "summarize",
  "proofread", "brainstorm", "poem", "story", "joke", "regex", "unit test",
  "debug", "convert", "rename", "lint", "compile", "code", "function", "class",
  "algorithm", "script", "snippet", "stack trace", "syntax error", "refactor this",
  "review my", "add a test", "fix the bug", "type error", "compiler", "import",
  "typescript", "python", "sql", "css", "html", "javascript", "react", "api endpoint",
  "improve my", "fix my", "make this", "build me", "create a", "generate a",
  "outline", "draft", "essay", "letter", "email",
];

const MATH = [
  "calculate", "solve", "equation", "derivative", "integral", "proof", "theorem",
  "square root", "factorial", "prime number", "percentage of", "percent of",
  "how much is", "how many is", "what is the sum", "what is the product",
];

const CREATIVE = [
  "poem", "story", "joke", "lyrics", "song", "novel", "screenplay", "short story",
  "fiction", "fairytale", "fairy tale", "rap", "haiku", "slogan", "tagline",
];

const PERSONAL = [
  "who are you", "what can you do", "how are you", "your name", "are you a",
  "what model are you", "who made you", "about yourself", "your favorite",
];

/* the user says not to */
const NEGATION = [
  "don't search", "do not search", "no search", "without searching",
  "don't use the web", "do not use the web", "no internet", "offline",
  "don't look it up", "do not look it up", "from your knowledge",
  "without the web", "don't browse", "do not browse", "no browsing",
  "without browsing", "don't use the internet", "do not use the internet",
];

/* ---------- the weights ---------- */
const SIGNALS = [
  {
    id: "explicit",
    weight: 14,
    words: LOOKUP,
    patterns: [
      /* the research verb: "research X", "research on this topic", "research it" -
         but not the noun phrase "a research paper/report/..." which is writing help */
      /\bresearch\s+(?!paper\b|report\b|proposal\b|methodology\b|methods?\b|design\b|essay\b|abstract\b|statement\b|writing\b|topic\b[^.]*\b(?:write|draft)\b)/,
      /\b(?:do|make|run|carry\s+out|conduct|perform|start|need|want)\s+(?:some\s+|more\s+|a\s+bit\s+of\s+|the\s+)?research\b/,
      /\b(?:look\s+into|dig\s+into|read\s+up\s+on|find\s+out\s+about|get\s+to\s+the\s+bottom\s+of)\b/,
      /\b(?:find|gather|collect|get|need|want)\s+(?:me\s+|us\s+)?(?:some\s+|more\s+|the\s+|any\s+)?(?:information|info|data|sources|references|material)\s+(?:on|about|regarding|for)\b/,
      /* common misspellings of the research / internet intent words */
      /\b(?:reserach|resarch|reasearch|reaserch|reseach|reserch)\b/,
      /\b(?:use|using|via|through|with|from|over|on)\s+(?:the\s+)?(?:internet|internt|web|online|www)\b/,
    ],
  },
  { id: "now", weight: 6, words: NOW, patterns: [/\b(?:as\s+of|currently|presently|at\s+this\s+time)\b/] },
  { id: "latest", weight: 6, words: LATEST },
  { id: "news", weight: 5, words: NEWS },
  { id: "live", weight: 5, words: LIVE },
  { id: "evaluation", weight: 7, words: EVALUATION },
  { id: "recentChange", weight: 5, words: RECENT_CHANGE },
  { id: "recentEvent", weight: 4, words: RECENT_EVENT },
  { id: "availability", weight: 5, words: AVAILABILITY },
  { id: "version", weight: 5, words: VERSION },
  { id: "schedule", weight: 4, words: SCHEDULE },
  { id: "population", weight: 4, words: POPULATION },
  { id: "finance", weight: 5, words: FINANCE },
  { id: "sports", weight: 4, words: SPORTS },
  { id: "local", weight: 6, words: LOCAL },
  { id: "practical", weight: 5, words: PRACTICAL },
  { id: "peopleNow", weight: 5, words: PEOPLE_NOW },
  { id: "software", weight: 5, words: SOFTWARE },
  { id: "legal", weight: 5, words: LEGAL },
  { id: "culture", weight: 4, words: CULTURE },
  { id: "health", weight: 4, words: HEALTH },
];

/* patterns that catch the indirect questions no keyword list can reach */
const INDIRECT_PATTERNS = [
  { id: "worth", weight: 7, re: /\b(?:is|are|was|were)\b[^.!?]{0,90}\bworth\b/ },
  { id: "shouldBuy", weight: 7, re: /\bshould\s+(?:i|we)\b[^.!?]{0,80}\b(?:buy|get|switch|upgrade|wait|invest|sell|hold|choose|pick|use|try|download|install)\b/ },
  { id: "whichBetter", weight: 6, re: /\b(?:which|what)\b[^.!?]{0,80}\b(?:better|best|cheaper|faster|safer|more\s+reliable|recommended)\b/ },
  { id: "whichShould", weight: 6, re: /\bwhich\b[^.!?]{0,50}\bshould\s+(?:i|we)\b/ },
  { id: "shouldKnow", weight: 5, re: /\bshould\s+(?:i|we)\s+know\b/ },
  { id: "outYet", weight: 5, re: /\b(?:out|available|released)\s+yet\b/ },
  { id: "outNow", weight: 5, re: /\b(?:is|are|has|have)\b[^.!?]{0,50}\b(?:out|available|released|launched)\b\s*\??$/ },
  { id: "openOn", weight: 5, re: /\b(?:is|are)\b[^.!?]{0,50}\bopen\s+(?:today|tonight|tomorrow|on|at|during)\b/ },
  { id: "betterNow", weight: 5, re: /\b(?:is|are|does|do|has|have)\b[^.!?]{0,60}\b(?:better|improved|faster|slower|worse|cheaper)\b/ },
  { id: "whenOpen", weight: 5, re: /\bwhat\s+time\s+(?:does|do|is|are)\b/ },
  { id: "comparison", weight: 4, re: /\b(?:compare|compared\s+to|comparison|vs\.?|versus)\b/ },
  { id: "orWait", weight: 5, re: /\b(?:or\s+wait|wait\s+(?:for|until)|or\s+should\s+i|or\s+buy)\b/ },
  { id: "stillStatus", weight: 5, re: /\b(?:is|are|does|do|can|will)\b[^.!?]{0,80}\b(?:still|anymore|any\s+longer|currently|now)\b/ },
  { id: "hasChanged", weight: 4, re: /\b(?:has|have|did|does|do)\b[^.!?]{0,80}\b(?:changed|updated|released|announced|launched|raised|cut|passed|expired)\b/ },
  { id: "whatNew", weight: 5, re: /\bwhat(?:'s|s|\s+is)\s+(?:new|happening|going\s+on)\b/ },
  { id: "happenedTo", weight: 5, re: /\bwhat\s+(?:happened|happens)\s+(?:to|with)\b/ },
  { id: "howIsDoing", weight: 5, re: /\bhow\s+(?:is|are)\b[^.!?]{0,60}\b(?:doing|performing|holding\s+up|looking)\b/ },
  { id: "bestFor", weight: 4, re: /\b(?:best|top|cheapest|fastest|safest|most\s+popular|highest[- ]rated)\b[^.!?]{0,80}\b(?:for|in|of|to\s+buy|under|around)\b/ },
  { id: "bestProduct", weight: 5, re: /\b(?:best|top|cheapest|safest|new)\b[^.!?]{0,50}\b(?:phone|laptop|computer|camera|tv|television|monitor|headphones|earbuds|car|suv|truck|bike|mattress|vacuum|router|gpu|cpu|tablet|watch|smartwatch|printer|software|app|ai\s+model|llm|hosting|vpn|bank|credit\s+card|insurance|energy\s+provider|hotel|restaurant)\b/ },
  { id: "whereCanI", weight: 6, re: /\bwhere\s+(?:can|do|should|could)\s+(?:i|we)\b[^?]{0,60}\b(?:buy|get|watch|download|find|stream|book|order)\b/ },
  { id: "priceCost", weight: 4, re: /\b(?:price|prices|pricing|cost|costs|how\s+much)\b/ },
  { id: "deal", weight: 5, re: /\b(?:deal|deals|discount|discounts|coupon|coupons|promo|sale|offer|offers|in\s+stock|out\s+of\s+stock|sold\s+out|back\s+in\s+stock|price\s+drop)\b/ },
  { id: "reviews", weight: 4, re: /\b(?:reviews?|ratings?|user\s+feedback)\b/ },
  { id: "release", weight: 5, re: /\b(?:release\s+date|comes?\s+out|coming\s+out|launch\s+date|when\s+(?:does|is|will)\b[^?]{0,60}\b(?:release|launch|start|open|air|stream))\b/ },
  { id: "currentOffice", weight: 5, re: /\b(?:current|new|the)\s+(?:ceo|president|prime\s+minister|chancellor|mayor|governor)\b/ },
  { id: "whoIsRole", weight: 6, re: /\bwho\s+(?:is|'s|are)\s+(?:the\s+)?(?:current\s+)?(?:ceo|president|prime\s+minister|chancellor|mayor|governor|leader|owner|coach|manager)\b/ },
  { id: "whoWon", weight: 6, re: /\bwho\s+(?:won|is\s+winning|leads|is\s+leading)\b/ },
  { id: "newProduct", weight: 3, re: /\b(?:new|newly\s+(?:released|launched|announced)|just\s+(?:released|launched|announced))\b/ },
  { id: "versionNumber", weight: 3, re: /\b(?:iphone|galaxy|pixel|android|ios|ipados|macos|windows|ubuntu|chrome|firefox|node|nodejs|python|java|react|angular|vue|next\.js|gpt|claude|gemini|llama|mistral|sora|o[1-9])\s*[- ]?\d+(?:\.\d+)*\b/ },
  { id: "record", weight: 4, re: /\b(?:richest|wealthiest|most\s+valuable|most\s+popular|biggest|largest|tallest)\s+(?:person|people|man|woman|company|brand|city|country|building|economy|market)\b/ },
  { id: "currentSituation", weight: 4, re: /\b(?:situation|status|state\s+of|state\s+of\s+the\s+world|what's\s+going\s+on)\b/ },
  { id: "howMuchIs", weight: 3, re: /\bhow\s+much\s+is\b/ },
  { id: "ageNow", weight: 4, re: /\b(?:how\s+old\s+is|age\s+of|net\s+worth\s+of)\b/ },
  { id: "codeTask", weight: 8, re: /\b(?:write|refactor|debug|fix|create|generate|build|make|review|convert|translate)\b[^.!?]{0,80}\b(?:code|function|script|component|class|regex|query|test|program|algorithm|snippet|endpoint)\b/ },
];

const NEGATIVE_GROUPS = [
  { id: "history", weight: 6, words: HISTORY },
  { id: "definition", weight: 5, words: DEFINITION },
  { id: "mechanism", weight: 5, words: MECHANISM },
  { id: "work", weight: 6, words: WORK },
  { id: "math", weight: 6, words: MATH, patterns: [/\b\d+\s*[+\-*/^×÷=]\s*\d+\b/, /\b(?:what\s+is\s+)?\d+\s*(?:%|percent)\s+of\s+\d+/] },
  { id: "creative", weight: 6, words: CREATIVE },
  { id: "personal", weight: 8, words: PERSONAL },
  { id: "bestWay", weight: 4, words: ["best way", "good way", "right way", "proper way", "best approach"] },
];

const THRESHOLD = { search: 4, defer: 2, offline: -3 };

/* the rubric the model gets as a system hint - this is the same policy the
   local reader applies, written the way a routing prompt would say it */
const POLICY = `Web search policy:
- Use web_search whenever the answer depends on information that may have changed since your training data. This includes news, live data (prices, weather, scores, schedules, rates, stock levels), the current state or status of a product, service, company, person, law or policy, availability, reviews and buying advice, comparisons and recommendations, and any multi-part question with a time-sensitive part.
- Indirect questions count. "Is X worth buying?", "Should I switch to Y?", "Which is better?", "Is X still supported?", "Has the new law changed anything?", "What are people saying about Z?", "Any updates on W?" all need a search even when they do not say "current" or "latest".
- Do NOT search for facts that never change: history, definitions, mathematics, how a mechanism works, coding and writing help, translations, or your own reasoning.
- If you are unsure and the question could plausibly have changed, search. A wasted search is better than a confidently stale answer.
- The search returns titles, URLs and snippets. If a specific page is clearly the answer, call web_fetch for it - the user has to allow the website first. Never guess a URL.`;

/* ============================================================
   the reader
   ============================================================ */

function normalise(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[‘’“”]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

const isPlainWord = (w) => /^[a-z0-9][a-z0-9'-]*$/i.test(w);

function wordHit(text, w) {
  if (!w) return false;
  if (isPlainWord(w)) {
    const re = new RegExp("\\b" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i");
    return re.test(text);
  }
  return text.indexOf(w) !== -1;
}

function countHits(text, list) {
  const hits = [];
  for (const w of list) {
    if (wordHit(text, w)) hits.push(w);
  }
  return hits;
}

function countPatterns(text, patterns) {
  const hits = [];
  for (const p of patterns || []) {
    const m = text.match(p);
    if (m) hits.push(m[0].trim().slice(0, 80));
  }
  return hits;
}

/**
 * Is the web search feature allowed to be offered at all?
 * Mirrors the app: the switch (enabled_web_search) plus the capability
 * probe (selection_web_search_availability).
 * @param {{enabled?: boolean, available?: boolean, reason?: string}} s
 */
function availability(s = {}) {
  if (s.available === false) {
    return { available: false, offered: false, reason: s.reason || "the web search capability is not available here" };
  }
  const enabled = s.enabled !== false;
  return {
    available: true,
    offered: enabled,
    reason: enabled ? "the web search switch is on" : "the web search switch is off",
  };
}

function signalText(signal) {
  const hits = (signal.hits || []).slice(0, 3).join(", ");
  return hits || signal.id;
}

/**
 * Read the message and work out what kind of question it is.
 * @param {string} text the user's message
 * @param {{lastTurnSearched?: boolean, feedback?: object}} ctx
 */
function decide(text, ctx = {}) {
  const raw = String(text || "").trim();
  if (!raw) {
    return {
      decision: "offline",
      search: false,
      score: 0,
      confidence: 1,
      signals: [],
      reasons: ["the message was empty"],
      trigger: "",
    };
  }

  const lower = normalise(raw);
  const fb = ctx.feedback || {};
  const reasons = [];
  const signals = [];
  let current = 0;
  let negative = 0;
  let trigger = "";
  let explicit = false;
  let codeTask = false;

  /* ---------- the user says not to ---------- */
  const noSearch = countHits(lower, NEGATION);
  if (noSearch.length) {
    return {
      decision: "offline",
      search: false,
      score: 0,
      confidence: 1,
      signals: [],
      reasons: ["the message asks not to use the web (" + noSearch[0] + ")"],
      trigger: "declined",
    };
  }

  /* ---------- dates ---------- */
  const now = new Date();
  const thisYear = now.getFullYear();
  const years = [...lower.matchAll(/\b(19\d\d|20\d\d)\b/g)].map((m) => Number(m[1]));
  const recentYear = years.some((y) => y >= thisYear - 1);
  const futureYear = years.some((y) => y > thisYear);
  const oldYear = years.some((y) => y <= thisYear - 2);
  const oldButCurrent = /\b(?:still|currently|now|today|latest|since|until|as\s+of|in\s+effect|in\s+force|so\s+far)\b/.test(lower);
  /* "what happened in 1947" is a history question; "is the 2018 law still
     in force" is not - the current words above rescue it */
  const historicalFrame = oldYear && !recentYear && !oldButCurrent;
  const timeWords = /\b(?:today|tonight|yesterday|tomorrow|right now|this week|this month|this year|last week|last month|next week|next month|this morning|this afternoon|this evening)\b/.test(lower);
  const relativeTime = /\b(?:last night|last week|last month|this week|this month|this year|next week|next month|this weekend|past \d+ (?:days?|weeks?|months?)|in the last \d+ (?:days?|weeks?|months?))\b/.test(lower);

  /* ---------- positive signals ---------- */
  for (const g of SIGNALS) {
    if (historicalFrame && g.id !== "explicit") continue;
    if (g.id === "recentEvent" && historicalFrame) continue;
    /* "who was the first president" is history, not the current office */
    if (g.id === "peopleNow" && /\b(?:who\s+was|first|former|previous|late|old)\b/.test(lower) && !timeWords && !recentYear) continue;
    const hits = [...countHits(lower, g.words || []), ...countPatterns(lower, g.patterns)];
    if (!hits.length) continue;
    const weight = g.weight;
    current += weight;
    signals.push({ id: g.id, weight, hits: hits.slice(0, 3) });
    reasons.push(g.id + " (" + hits.slice(0, 3).join(", ") + ")");
    if (g.id === "explicit") explicit = true;
  }

  /* ---------- the indirect patterns ---------- */
  for (const p of INDIRECT_PATTERNS) {
    if (historicalFrame && p.id !== "codeTask") continue;
    const hits = countPatterns(lower, [p.re]);
    if (!hits.length) continue;
    current += p.weight;
    signals.push({ id: p.id, weight: p.weight, hits: hits.slice(0, 2) });
    reasons.push(p.id + " (" + hits[0] + ")");
    if (p.id === "codeTask") codeTask = true;
  }

  /* ---------- years ---------- */
  if (futureYear) {
    current += 3;
    signals.push({ id: "futureYear", weight: 3, hits: [String(years.find((y) => y > thisYear))] });
    reasons.push("a future year");
  } else if (recentYear) {
    current += 2;
    signals.push({ id: "year", weight: 2, hits: [String(years.find((y) => y >= thisYear - 1))] });
  } else if (oldYear) {
    negative += 6;
    signals.push({ id: "oldYear", weight: -6, hits: [String(years.find((y) => y <= thisYear - 2))] });
  }

  if (timeWords) {
    current += 2;
    signals.push({ id: "timeWords", weight: 2, hits: ["a current time word"] });
  }
  if (relativeTime) {
    current += 2;
    signals.push({ id: "relativeTime", weight: 2, hits: ["a relative time window"] });
  }

  /* ---------- negative signals ---------- */
  for (const g of NEGATIVE_GROUPS) {
    const hits = [...countHits(lower, g.words || []), ...countPatterns(lower, g.patterns)];
    if (!hits.length) continue;
    let weight = g.weight;
    /* "how does the new tax law affect X" is a current question, not a
       definition of a mechanism - the changing part wins */
    if (g.id === "mechanism" && (recentYear || futureYear || /\b(?:new|latest|recent|today|now|current|changed)\b/.test(lower))) {
      weight = 1;
    }
    /* pure arithmetic is never a web question, however much "how much"
       looks like a price */
    if (g.id === "math" && /\b\d+\s*[+\-*/^×÷=]\s*\d+\b/.test(lower)) {
      weight = 12;
    }
    negative += weight;
    signals.push({ id: g.id, weight: -weight, hits: hits.slice(0, 3) });
    if (g.id === "work") {
      /* a coding task that names current data still wants code, not a
         weather report - the deliverable is the program */
      if (codeTask || /\b(?:code|function|script|component|class|regex|query|test|program|algorithm|snippet|endpoint)\b/.test(lower)) {
        weight = 8;
        negative += 2;
      }
    }
  }

  /* ---------- complexity ---------- */
  const changing = signals.filter((s) => s.weight > 0 && s.id !== "year" && s.id !== "timeWords" && s.id !== "relativeTime" && s.id !== "futureYear");
  if (changing.length >= 2 && current >= 4) {
    current += 2;
    signals.push({ id: "complex", weight: 2, hits: [changing.length + " changing parts"] });
    reasons.push("several changing parts in one question");
  }
  const questionMarks = (raw.match(/\?/g) || []).length;
  if (questionMarks >= 2) {
    current += 1;
    signals.push({ id: "multiQuestion", weight: 1, hits: [questionMarks + " questions"] });
  }
  if (raw.length > 180 && current > 0) {
    current += 1;
    signals.push({ id: "longQuestion", weight: 1, hits: ["a long, detailed question"] });
  }

  /* ---------- a short follow-up keeps the decision of the turn before ---------- */
  if (ctx.lastTurnSearched && raw.length < 140) {
    const followUp = /^(and|also|what about|how about|then|then what|more|any more|same|ok|okay|so)\b/i.test(raw) ||
      /\b(?:it|that|this|they|them|those|there|he|she|him|her|same)\b/i.test(lower);
    if (followUp) {
      current += 4;
      signals.push({ id: "followup", weight: 4, hits: ["continues the question before"] });
      reasons.push("a follow-up to the search before");
    }
  }

  /* ---------- the feedback the app measures on itself ---------- */
  const adjust =
    Math.min(2, Number(fb.undertrigger) || 0) - Math.min(2, Number(fb.overtrigger) || 0);
  if (adjust) current += adjust;

  const score = current - negative;
  const top = signals.filter((s) => s.weight > 0).sort((a, b) => b.weight - a.weight)[0];
  trigger = top ? top.id : "";

  /* a greeting or a personal question never needs the web */
  if (raw.length < 40 && /^(hi|hello|hey|thanks|thank you|ok|okay|cool|nice|great|sure|yes|no|good morning|good night)\b/i.test(lower)) {
    return {
      decision: "offline",
      search: false,
      score,
      confidence: 1,
      signals,
      reasons: ["the message is conversational, not a question about the world"],
      trigger: "",
    };
  }

  /* the user explicitly asked to search: that settles it */
  if (explicit) {
    return {
      decision: "search",
      search: true,
      score,
      confidence: 1,
      signals,
      reasons: reasons.length ? reasons : ["the message asks for a web search"],
      trigger,
    };
  }

  /* a historical frame with no current signal is an offline answer */
  if (historicalFrame) {
    return {
      decision: "offline",
      search: false,
      score,
      confidence: 0.9,
      signals,
      reasons: ["the question is anchored in the past (" + years.find((y) => y <= thisYear - 2) + ")"],
      trigger: "",
    };
  }

  /* a coding task is offline even when the words mention fresh data */
  if (codeTask) {
    return {
      decision: "offline",
      search: false,
      score,
      confidence: 0.9,
      signals,
      reasons: ["the user wants code, not a web lookup"],
      trigger: "",
    };
  }

  /* ---------- the decision ---------- */
  if (current >= 4 && score >= 2) {
    return {
      decision: "search",
      search: true,
      score,
      confidence: Math.min(1, 0.55 + current / 20),
      signals,
      reasons: reasons.length ? reasons.slice(0, 4) : ["the answer needs current information"],
      trigger,
    };
  }
  if (current >= 3 && score >= 1 && signals.some((s) => s.weight >= 5)) {
    return {
      decision: "search",
      search: true,
      score,
      confidence: Math.min(1, 0.5 + current / 20),
      signals,
      reasons: reasons.length ? reasons.slice(0, 4) : ["the answer needs current information"],
      trigger,
    };
  }
  if (current >= 2 && score >= 0 && signals.some((s) => s.weight >= 4)) {
    return {
      decision: "search",
      search: true,
      score,
      confidence: 0.6,
      signals,
      reasons: reasons.length ? reasons.slice(0, 4) : ["the answer may have changed recently"],
      trigger,
    };
  }
  if (negative >= 4 && current < 4) {
    return {
      decision: "offline",
      search: false,
      score,
      confidence: 0.85,
      signals,
      reasons: ["the answer does not depend on changing information"],
      trigger: "",
    };
  }
  if (score <= THRESHOLD.offline || (negative >= 3 && current === 0)) {
    return {
      decision: "offline",
      search: false,
      score,
      confidence: 0.8,
      signals,
      reasons: ["the answer does not depend on changing information"],
      trigger: "",
    };
  }
  return {
    decision: "defer",
    search: false,
    score,
    confidence: 0.4,
    signals,
    reasons: ["the model decides whether it needs the web"],
    trigger: "",
  };
}

/* the text that explains the decision in the System status panel */
function explain(decision) {
  if (!decision) return "";
  if (decision.decision === "search") {
    return "Web search needed: " + (decision.reasons[0] || "the answer needs current information");
  }
  if (decision.decision === "defer") {
    return "The assistant decides: " + (decision.reasons[0] || "the web is on offer if it needs current information");
  }
  return "No web search: " + (decision.reasons[0] || "the answer does not depend on current information");
}

/* the hint the model gets, so it can judge the question as well */
function hint(decision) {
  if (!decision) return "";
  const parts = (decision.signals || [])
    .filter((s) => s.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 4)
    .map((s) => signalText(s));
  if (decision.decision === "search") {
    return (
      POLICY +
      "\n\nThis message looks time-sensitive (" +
      (parts.length ? parts.join(" / ") : "current information") +
      "). Call web_search before answering unless you are certain your own knowledge is current. Do not use it for facts that do not change."
    );
  }
  return (
    POLICY +
    "\n\nThe web is available for this message. If any part of the answer may have changed since your training data, call web_search before answering."
  );
}

/* the rubric alone, for the system prompt */
function policyPrompt() {
  return POLICY;
}

/* the query the app would search for - the user's own words, trimmed */
const FILLER = /^(can you|could you|would you|will you|please|kindly|hey|hi|hello|ok|okay|now|so)\s+/i;
const ASK = /^(tell me|show me|give me|find me|i want to know|i need to know|i was wondering|do you know|search for|look up|help me)\s+/i;

function buildQuery(text) {
  let q = String(text || "")
    .replace(/\s+/g, " ")
    .replace(/[?!.]+$/, "")
    .trim();
  let changed = true;
  while (changed) {
    changed = false;
    const before = q;
    q = q.replace(FILLER, "").replace(ASK, "");
    if (q !== before) changed = true;
  }
  q = q.replace(/\s+(please|thanks|thank you)$/i, "").trim();
  return q.length > 200 ? q.slice(0, 200) : q;
}

/* the tools the request carries while the switch is on */
function toolsFor(enabled) {
  if (!enabled) return [];
  return [WEB_SEARCH_TOOL, WEB_FETCH_TOOL];
}

module.exports = {
  COPY,
  SETTINGS,
  TOOLS,
  TOOL_ROW_KINDS,
  APPROVAL_OPTIONS,
  FEEDBACK_TYPES,
  WEB_SEARCH_TOOL,
  WEB_FETCH_TOOL,
  POLICY,
  availability,
  decide,
  explain,
  hint,
  policyPrompt,
  buildQuery,
  toolsFor,
  NOW,
  LATEST,
  NEWS,
  LIVE,
  LOOKUP,
  RECENT_CHANGE,
  RECENT_EVENT,
  AVAILABILITY,
  VERSION,
  SCHEDULE,
  POPULATION,
  FINANCE,
  SPORTS,
  LOCAL,
  PRACTICAL,
  SOFTWARE,
  LEGAL,
  CULTURE,
  HEALTH,
  HISTORY,
  DEFINITION,
  MECHANISM,
  WORK,
  MATH,
  CREATIVE,
  PERSONAL,
  NEGATION,
};
