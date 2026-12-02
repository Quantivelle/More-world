// Anonymous, limited search for static hosts. These are not general web indexes.
const WIKIS = [
  { host: 'en.wikipedia.org', name: 'Wikipedia' },
  { host: 'en.wikinews.org', name: 'Wikinews' },
];

function plainSnippet(value) {
  return String(value || '').replace(/<[^>]*>/g, '')
    .replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, entity => ({
      '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ',
    })[entity]).replace(/\s+/g, ' ').trim().slice(0, 1000);
}

async function searchWiki(wiki, query, fetchImpl, signal, timeoutMs) {
  const url = new URL(`https://${wiki.host}/w/api.php`);
  for (const [key, value] of Object.entries({ action: 'query', list: 'search', srsearch: query,
    srlimit: '4', srprop: 'snippet|timestamp', format: 'json', formatversion: '2', origin: '*' })) {
    url.searchParams.set(key, value);
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);
  try {
    const response = await fetchImpl(url.href, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
    if (!response.ok) throw new Error('Search service unavailable');
    const data = await response.json();
    if (data.error || !Array.isArray(data.query?.search)) throw new Error('Invalid search response');
    return data.query.search.flatMap(hit => {
      if (!Number.isSafeInteger(hit.pageid) || hit.pageid <= 0 || typeof hit.title !== 'string') return [];
      const title = hit.title.replace(/\s+/g, ' ').trim().slice(0, 200);
      if (!title) return [];
      return [{ title, url: `https://${wiki.host}/?curid=${hit.pageid}`, snippet: plainSnippet(hit.snippet),
        source: wiki.name, timestamp: typeof hit.timestamp === 'string' ? hit.timestamp.slice(0, 30) : '' }];
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export async function browserSearch(query, { fetchImpl = globalThis.fetch, signal, timeoutMs = 10000 } = {}) {
  const text = String(query || '').trim().slice(0, 500);
  if (!text) throw new Error('Enter a message to search.');
  const attempts = await Promise.allSettled(WIKIS.map(wiki => searchWiki(wiki, text, fetchImpl, signal, timeoutMs)));
  if (signal?.aborted) throw new DOMException('Search stopped', 'AbortError');
  const available = attempts.filter(item => item.status === 'fulfilled');
  if (!available.length) throw new Error('Wikipedia and Wikinews search are unavailable. Check your connection or turn web search off.');
  const sources = available.flatMap(item => item.value).slice(0, 6);
  if (!sources.length) throw new Error('No Wikipedia or Wikinews results found. Try different words or turn web search off.');
  const incomplete = available.length < WIKIS.length;
  const header = 'Limited search: English Wikipedia and Wikinews only; not the entire web.' + (incomplete ? ' One source was unavailable.' : '');
  return { results: sources.length, sources, text: [header, ...sources.map(item =>
    `${item.source}: ${item.title}\n${item.url}\n${item.snippet}${item.timestamp ? '\nLast edited: ' + item.timestamp : ''}`)].join('\n\n'),
    limited: true, incomplete };
}
