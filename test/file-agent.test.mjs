import { test } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { createFileTools, runFileAgent } from '../js/file-agent.js';
import { readFile } from '../js/rag-store.js';
const file = text => ({ id: 'f1', name: 'Evidence.txt', size: new Blob([text]).size, file: new Blob([text]) });
const options = (extra = {}) => ({ jobId: crypto.randomUUID(), extract: () => assert.fail('No extraction for plain text'), retrieve: async (query, text) => text.includes(query) ? [{ text, score: 1 }] : [], reportRequest: async facts => 'Report: ' + facts, ...extra });
const command = (action, args) => JSON.stringify({ action, arguments: args });

test('no file bytes are read until the model explicitly requests a tool', async () => {
  const source = file('Cake temperature is 180 C.');
  let reads = 0; const slice = source.file.slice.bind(source.file);
  source.file.slice = (...args) => { reads++; return slice(...args); };
  const tools = createFileTools([source], options());
  assert.equal(reads, 0);
  let requests = 0;
  const result = await runFileAgent({ messages: [{ role: 'user', content: 'What temperature?' }], files: [source], tools,
    request: async messages => {
      requests++;
      if (requests === 1) { assert.equal(reads, 0); assert.match(JSON.stringify(messages), /read_file_chunk/); return command('read_file_chunk', { file_id: 'f1', start_byte: 0, end_byte: 100 }); }
      assert.match(JSON.stringify(messages), /180 C/);
      return command('answer', { text: 'Evidence.txt says 180 C.' });
    } });
  assert.equal(result, 'Evidence.txt says 180 C.'); assert.equal(reads, 1);
});
test('failed oversized chunk returns an observation; model retries with a smaller range', async () => {
  const source = file('Verified evidence'), tools = createFileTools([source], options());
  let step = 0;
  const result = await runFileAgent({ messages: [], files: [source], tools, request: async messages => {
    step++;
    if (step === 1) return command('read_file_chunk', { file_id: 'f1', start_byte: 0, end_byte: 9000 });
    if (step === 2) { assert.match(JSON.stringify(messages), /smaller chunks/); return command('read_file_chunk', { file_id: 'f1', start_byte: 0, end_byte: 100 }); }
    return command('answer', { text: 'Verified evidence from Evidence.txt' });
  } });
  assert.match(result, /Verified/); assert.equal(step, 3);
});
test('facts are durable, cited, and report generation is explicitly model requested', async () => {
  const source = file('Fact A'), config = options(), tools = createFileTools([source], config);
  const actions = [command('read_file_chunk', { file_id: 'f1', start_byte: 0, end_byte: 100 }), command('store_fact', { file_id: 'f1', fact: 'Fact A' }), command('generate_report', {})];
  const result = await runFileAgent({ messages: [], files: [source], tools, request: async () => actions.shift() });
  assert.match(result, /Report: \[Evidence.txt\] Fact A/);
  assert.equal((await readFile(config.jobId + ':fact:0')).text, 'Fact A');
});
test('lazy search returns matching file evidence; unavailable/large binary files yield errors not a crashed loop', async () => {
  const source = file('Saffron cake at 180 C.'), tools = createFileTools([source], options());
  const match = await tools.execute('search_files', { query: 'Saffron' });
  assert.equal(match.matches[0].file_id, 'f1');
  assert.equal((await tools.execute('read_file_chunk', { file_id: 'other', start_byte: 0, end_byte: 10 })).ok, false);
  const binary = createFileTools([{ id: 'pdf', name: 'Big.pdf', size: 67 * 1024 * 1024, file: {} }], options());
  const result = await binary.execute('read_file_chunk', { file_id: 'pdf', start_byte: 0, end_byte: 100 });
  assert.equal(result.ok, false); assert.match(result.error, /Smaller byte ranges cannot fix it/);
});
test('repeated errors and Stop cannot create unbounded or falsely completed runs', async () => {
  const source = file('text'), tools = createFileTools([source], options());
  await assert.rejects(runFileAgent({ messages: [], files: [source], tools, request: async () => command('read_file_chunk', { file_id: 'missing', start_byte: 0, end_byte: 1 }) }), /same failing call/);
  const ctrl = new AbortController(); ctrl.abort();
  await assert.rejects(runFileAgent({ messages: [], files: [source], tools, signal: ctrl.signal, request: () => assert.fail() }), { name: 'AbortError' });
});
test('facts cannot cite unread files; partial report coverage is disclosed outside model control', async () => {
  const source = file('Only part has been read.'), tools = createFileTools([source], options());
  assert.equal((await tools.execute('store_fact', { file_id: 'f1', fact: 'Guess' })).ok, false);
  await tools.execute('read_file_chunk', { file_id: 'f1', start_byte: 0, end_byte: 4 });
  await tools.execute('store_fact', { file_id: 'f1', fact: 'Only' });
  const result = await tools.execute('generate_report', {});
  assert.match(result.report, /not fully read in this run/);
});

test('byte-range reads finish split UTF-8 characters and expose the next safe offset', async () => {
  const source = file('Aहिंदी😀Z'), tools = createFileTools([source], options());
  let offset = 0, text = '';
  for (;;) {
    const result = await tools.execute('read_file_chunk', { file_id: 'f1', start_byte: offset, end_byte: offset + 2 });
    assert.equal(result.ok, true); text += result.text; offset = result.next_byte;
    if (result.eof) break;
  }
  assert.equal(text, 'Aहिंदी😀Z');
  assert.equal(offset, source.size);
});
