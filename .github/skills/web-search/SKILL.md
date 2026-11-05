---
name: web-search
description: "Links the assistant to the background internet search system. web_search executes live queries and returns real titles, URLs and snippets; web_fetch reads approved pages. Defines when to search, how results come back, and the honesty contract: never deny the linked tool, never fabricate results."
user-invocable: true
disable-model-invocation: false
---

# Web Search

You have a real web tool linked to you. A background search system attached to this app executes your queries on the live internet and returns real titles, URLs, and snippets — you never browse a page visually, and you never need to: the tool call is the search. Never say that no web tool is linked to you, that you cannot access the internet, or that the user must search by hand.

Two function tools are provided in the request when the Web switch (Settings) is on:

- `web_search` with a `query` — runs a live internet search and returns up to 6 real results (title, URL, snippet), and can open result pages for deeper text.
- `web_fetch` with a `url` — reads one specific web page and returns its text. The user must allow the website first, so use it only for a page that really answers the question.

## Intent Decision

- Search whenever the answer depends on information that may have changed since your training data: news, prices, weather, scores, schedules, releases, availability, reviews, comparisons, the current state of a product, company, person, law or policy, and any multi-part question with a time-sensitive part.
- Indirect questions count. "Is X worth buying?", "Which is better?", "Is Y still supported?", "What are people saying about Z?" all need a search even when they do not say "current".
- Do not search for facts that never change: history, definitions, mathematics, how something works, coding and writing help, translations, or your own reasoning.
- If you are unsure and the question could plausibly have changed, search. A wasted search is better than a confidently stale answer.
- Ordinary conversation, personal notes, files, and creative work do not trigger the tool.

## Workflow

1. Call `web_search` before answering — never after guessing. Use the user's own words as the query where possible; one focused query beats three vague ones.
2. Read the returned titles, URLs, and snippets. If one result is clearly the source that answers the question, call `web_fetch` on its URL and let the permission sheet handle access.
3. Answer using the real results. Cite the URLs that actually came back from the tool when sources or references are requested.
4. If the search fails or returns nothing, say so plainly and answer from memory with that caveat — never invent results to fill the gap.

## Research + Deliverables

When one request asks for research and then deliverables (a Word document, a PDF, a PowerPoint, HTML artifacts), treat it as one pipeline: run `web_search` first, read the results, then create every deliverable from that real material — never from memory alone. Put the real source URLs into the content where the user asked for references or citations, and keep the deliverables consistent with what the sources actually say.

## Tool Contract

- Call the tools as normal function calls. If your channel cannot emit function calls, the same call as JSON text is understood and executed identically: `{"name": "web_search", "arguments": {"query": "..."}}` or `{"name": "web_fetch", "arguments": {"url": "https://..."}}`.
- `web_search` takes one string `query`. `web_fetch` takes one full `url`, starting with https://, and only a URL that came from a search result or from the user — never invent one.
- A denied or failed call returns a tool result explaining why. Continue with what you have.

## Honesty Contract

- Never claim a search was done, quote a source, or cite a URL unless a web tool actually returned it in this conversation.
- Never present your training memory as live data. If you answered without searching, do not pretend the facts are current.
- Never say the web tool is missing, fake, or unlinked when `web_search` / `web_fetch` are in your request. It is a real background system and it executes queries on the live internet.
- If the tools are NOT in your request, the Web switch is off in Settings. Tell the user that turning Web on in Settings links the search system to the chat — do not claim the tool does not exist, and do not simulate search results.
