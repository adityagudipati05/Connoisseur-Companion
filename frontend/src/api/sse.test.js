import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSseStream, parseSseFrame } from './sse.js';

function streamFromChunks(chunks) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
      }
      controller.close();
    },
  });
}

test('parseSseFrame parses event type and JSON data', () => {
  const frame = parseSseFrame('event: tool_call\ndata: {"id":"1","name":"recommend_by_vibe"}');
  assert.deepEqual(frame, {
    type: 'tool_call',
    data: { id: '1', name: 'recommend_by_vibe' },
  });
});

test('parseSseStream handles chunks split mid-frame, mid-line, and across CRLF', async () => {
  const chunks = [
    'event: status\r\nda',
    'ta: {"message":"Thinking","step":1}\r',
    '\n\r\n: keepalive comment\n\nevent: tool_call\n',
    'data: {"id":"c1","name":"save_favorite",',
    '"args":{"restaurant_name":"Iron & Embers"}}\n\nevent: done\ndata: {}\n\n',
  ];

  const events = [];
  await parseSseStream(streamFromChunks(chunks), (ev) => events.push(ev));

  assert.equal(events.length, 3);
  assert.deepEqual(events[0], {
    type: 'status',
    data: { message: 'Thinking', step: 1 },
  });
  assert.deepEqual(events[1], {
    type: 'tool_call',
    data: { id: 'c1', name: 'save_favorite', args: { restaurant_name: 'Iron & Embers' } },
  });
  assert.deepEqual(events[2], {
    type: 'done',
    data: {},
  });
});

test('parseSseStream flushes trailing frame without double newline and multi-byte UTF-8 split', async () => {
  const encoder = new TextEncoder();
  const full = encoder.encode('event: final\ndata: {"content":"Café — crème brûlée 🍜"}\n\n');
  // Split right in the middle of a multi-byte UTF-8 sequence
  const part1 = full.slice(0, 32);
  const part2 = full.slice(32);
  const trailing = encoder.encode('event: done\ndata: {}');

  const events = [];
  await parseSseStream(streamFromChunks([part1, part2, trailing]), (ev) => events.push(ev));

  assert.equal(events.length, 2);
  assert.equal(events[0].type, 'final');
  assert.equal(events[0].data.content, 'Café — crème brûlée 🍜');
  assert.deepEqual(events[1], { type: 'done', data: {} });
});
