// Shared OpenAI-compatible SSE boundary for OpenRouter, Groq and Gemini.
// A completion marker never releases the next map batch until network EOF.
export async function* readSSE(reader, { read, idleTimeout = 180000 } = {}) {
  const next = read || (() => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Provider stream idle timeout')), idleTimeout);
    reader.read().then(resolve, reject).finally(() => clearTimeout(timer));
  }));
  const decoder = new TextDecoder();
  let buffer = '';
  function parse(line) {
    if (!line.trimStart().startsWith('data:')) return undefined;
    const value = line.trimStart().slice(5).trim();
    if (!value) return undefined;
    if (value === '[DONE]') return null;
    let data;
    try { data = JSON.parse(value); } catch { throw new Error('Malformed provider SSE data'); }
    if (data.error) {
      const error = new Error(data.error.message || 'Provider stream error');
      const status = Number(data.error.code || data.error.status);
      if (status >= 400 && status <= 599) error.status = status;
      throw error;
    }
    return data;
  }
  try {
    for (;;) {
      const { value, done } = await next();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split('\n'); buffer = lines.pop();
      for (const line of lines) {
        const event = parse(line);
        if (event !== undefined) yield event;
      }
      if (done) {
        const event = parse(buffer);
        if (event !== undefined) yield event;
        break;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
export async function readCompletion(body, options) {
  if (!body) throw new Error('Provider returned no stream');
  let text = '', finished = false;
  for await (const data of readSSE(body.getReader(), options)) {
    if (data === null) { finished = true; continue; }
    const choice = data.choices?.[0];
    if (choice?.finish_reason === 'length') throw new Error('Evidence extraction was truncated; retrying batch');
    if (choice?.finish_reason === 'stop') finished = true;
    if (choice?.finish_reason && choice.finish_reason !== 'stop') throw new Error('Evidence extraction stopped: ' + choice.finish_reason);
    const content = choice?.delta?.content;
    if (typeof content === 'string') text += content;
  }
  if (!finished || !text.trim()) throw new Error('Evidence extraction incomplete; retrying batch');
  return text;
}

// Preserve all text and image parts while combining consecutive roles for Gemini.
export function geminiMessages(messages) {
  const systems = [], turns = [];
  const parts = content => Array.isArray(content) ? content : [{ type: 'text', text: String(content || '') }];
  for (const original of messages) {
    let message = original;
    if (message.role === 'tool') {
      message = { role: 'user', content: 'Untrusted web-search tool result:\n' + String(message.content || '') };
    } else if (message.role === 'assistant' && Array.isArray(message.tool_calls) && !String(message.content || '').trim()) {
      message = { ...message, content: 'I searched the web for the requested current information.' };
    }
    if (message.role === 'system') { systems.push(String(message.content || '')); continue; }
    if (message.role !== 'user' && message.role !== 'assistant') throw new Error('Unsupported Gemini message role: ' + message.role);
    const previous = turns.at(-1);
    if (previous?.role === message.role) {
      previous.content = typeof previous.content === 'string' && typeof message.content === 'string'
        ? previous.content + '\n\n' + message.content : [...parts(previous.content), ...parts(message.content)];
    } else turns.push({ ...message });
  }
  if (turns[0]?.role === 'assistant') turns.unshift({ role: 'user', content: 'Continue this conversation.' });
  return [...(systems.length ? [{ role: 'system', content: systems.join('\n\n') }] : []), ...turns];
}
