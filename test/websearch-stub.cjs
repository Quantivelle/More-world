// Preload deterministic search results while exercising the real HTTP route.
const search = require('../websearch.js');
search.isEnabled = () => true;
search.contextFor = async (query, options) => {
  if (!options.snippetsOnly || options.canRead) throw new Error('Expected snippets-only mode');
  if (query === 'fail') return null;
  return { text: 'Example result https://example.com/news', provider: 'fixture', results: 1,
    sources: [{ title: 'Example', url: 'https://example.com/news' }] };
};
