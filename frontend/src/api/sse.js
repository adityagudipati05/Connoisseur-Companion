import { ApiError, apiUrl, parseErrorResponse } from './client.js';

export function parseSseFrame(rawFrame) {
  const lines = rawFrame.split('\n');
  let eventType = 'message';
  const dataLines = [];
  let hasField = false;

  for (const line of lines) {
    if (!line || line.startsWith(':')) continue;
    const colonIdx = line.indexOf(':');
    const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
    let value = colonIdx === -1 ? '' : line.slice(colonIdx + 1);
    if (value.startsWith(' ')) value = value.slice(1);

    if (field === 'event') {
      eventType = value || 'message';
      hasField = true;
    } else if (field === 'data') {
      dataLines.push(value);
      hasField = true;
    }
  }

  if (!hasField) return null;

  const rawData = dataLines.join('\n');
  let data = rawData;
  if (rawData) {
    try {
      data = JSON.parse(rawData);
    } catch {
      data = rawData;
    }
  } else {
    data = {};
  }

  return { type: eventType, data };
}

export async function parseSseStream(stream, onEvent, signal) {
  if (!stream) {
    throw new ApiError(0, 'stream_unavailable', 'Response body stream is not available.');
  }

  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  const flushFrames = (isFinal = false) => {
    buffer = buffer.replace(/\r\n/g, '\n');
    let sepIdx;
    while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
      const rawFrame = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);
      const parsed = parseSseFrame(rawFrame);
      if (parsed) onEvent(parsed);
    }
    if (isFinal) {
      const trailing = buffer.replace(/\r$/, '').trim();
      if (trailing) {
        const parsed = parseSseFrame(trailing);
        if (parsed) onEvent(parsed);
      }
      buffer = '';
    }
  };

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => {});
        throw new DOMException('Aborted', 'AbortError');
      }
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        flushFrames(true);
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      flushFrames(false);
    }
  } finally {
    reader.releaseLock();
  }
}

export async function streamChat({ body, onEvent, signal }) {
  let res;
  try {
    res = await fetch(apiUrl('/api/chat/stream'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError(
      0,
      'network_error',
      'Unable to reach the backend server for streaming chat.',
      { cause: err?.message || String(err) }
    );
  }

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  await parseSseStream(res.body, onEvent, signal);
}
