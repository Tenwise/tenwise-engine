import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFaviconCache, fetchIcon, iconLinksInHtml, isValidHostname } from './favicon.js';

test('isValidHostname accepts DNS names and rejects everything else', () => {
  assert.ok(isValidHostname('www.theverge.com'));
  assert.ok(isValidHostname('news.ycombinator.com'));
  for (const bad of ['localhost', '127.0.0.1', '[::1]', 'example.com:8080', 'a/b.com', 'user@example.com', '', '..', 'x'.repeat(260) + '.com']) {
    assert.equal(isValidHostname(bad), false, bad);
  }
});

test('iconLinksInHtml resolves icon links and prefers ones near 32px', () => {
  const html = `<head>
    <link rel="apple-touch-icon" href="/apple.png">
    <link rel="icon" sizes="192x192" href="/big.png">
    <link rel="shortcut icon" href="https://cdn.example.com/fav.ico">
    <link rel="icon" sizes="32x32" href="icons/32.png">
    <link rel="stylesheet" href="/site.css">
  </head>`;
  assert.deepEqual(iconLinksInHtml(html, 'https://example.com/blog/'), [
    'https://example.com/blog/icons/32.png',
    'https://cdn.example.com/fav.ico',
    'https://example.com/big.png',
    'https://example.com/apple.png',
  ]);
});

test('iconLinksInHtml returns nothing for a page without icons', () => {
  assert.deepEqual(iconLinksInHtml('<html><head></head></html>', 'https://example.com/'), []);
});

test('createFaviconCache serves stored icons and remembers recent misses without fetching', async () => {
  const rows = new Map([
    ['has.example', { type: 'image/png', body: Buffer.from('png'), fetchedAt: new Date().toISOString() }],
    ['none.example', { type: null, body: null, fetchedAt: new Date().toISOString() }],
  ]);
  const writes = [];
  const cache = createFaviconCache({ read: (h) => rows.get(h), write: (h, icon) => writes.push([h, icon]) });
  assert.deepEqual(await cache.get('has.example'), { type: 'image/png', body: Buffer.from('png') });
  assert.equal(await cache.get('none.example'), null);
  assert.deepEqual(writes, []);
});

test('fetchIcon cancels the body of an answer that isn\'t an image, and reads one that is (SEC1-L17)', async () => {
  let cancelled = 0;
  const stream = () => new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(1024)); }, cancel() { cancelled += 1; } });
  assert.equal(await fetchIcon('https://e.example/favicon.ico', async () => new Response(stream(), { headers: { 'content-type': 'text/html' } })), null);
  assert.equal(await fetchIcon('https://e.example/favicon.ico', async () => new Response(stream(), { status: 404, headers: { 'content-type': 'image/png' } })), null);
  assert.equal(cancelled, 2);
  const icon = await fetchIcon('https://e.example/i.png', async () => new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'content-type': 'image/png' } }));
  assert.equal(icon.type, 'image/png');
  assert.equal(icon.body.length, 4);
});
