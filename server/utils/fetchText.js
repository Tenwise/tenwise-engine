import { safeFetch } from './urlGuard.js';

// Fetches documents for the parsers (feeds, article pages) through safeFetch,
// which re-validates every redirect hop. The parsing libraries then work on
// the text, so they never make network requests of their own.

const DEFAULT_MAX_BYTES = 15 * 1024 * 1024;

const charsetFromContentType = (contentType) => /charset\s*=\s*"?([^";\s]+)/i.exec(contentType || '')?.[1];
const charsetFromXmlProlog = (head) => /^\s*<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i.exec(head)?.[1];

function decoderFor(label) {
  try {
    return new TextDecoder(label || 'utf-8');
  } catch {
    return new TextDecoder('utf-8'); // unknown charset label
  }
}

/**
 * Decodes a response body using the charset from the Content-Type header,
 * else from an XML declaration, else UTF-8.
 */
export function decodeBody(bytes, contentType) {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  return decoderFor(charsetFromContentType(contentType) || charsetFromXmlProlog(head)).decode(bytes);
}

/**
 * The body's bytes, read as they arrive and given up once more than maxBytes
 * have come (the error 'Response too large'). The bytes are counted after
 * Content-Encoding is undone, so a small compressed body that would expand
 * past the cap never sits whole in memory, and a missing or understated
 * Content-Length doesn't matter.
 */
export async function readCapped(res, maxBytes) {
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    size += next.value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error('Response too large');
    }
    chunks.push(next.value);
  }
  return Buffer.concat(chunks, size);
}

// Throws `error` for a response that won't be read, cancelling its body first:
// an unread body holds the connection open until it is collected (SEC1-L17).
async function refuse(res, error) {
  await res.body?.cancel().catch(() => {});
  throw error;
}

/**
 * Requests `url` (a GET unless `method` says otherwise, with an optional
 * `body`) and resolves to { text, url } (url = the final URL after
 * redirects). Throws on a non-2xx status (the error carries `status`), a
 * timeout, or a body over maxBytes. `request` is safeFetch's single-hop call
 * (tests pass a stub).
 */
export async function fetchText(url, { method, headers = {}, body, timeoutMs = 15000, maxBytes = DEFAULT_MAX_BYTES, request } = {}) {
  const res = await safeFetch(url, { method, headers, body, signal: AbortSignal.timeout(timeoutMs) }, request);
  if (!res.ok) await refuse(res, Object.assign(new Error(`Status code ${res.status}`), { status: res.status }));
  if (Number(res.headers.get('content-length')) > maxBytes) await refuse(res, new Error('Response too large'));
  const bytes = await readCapped(res, maxBytes);
  return { text: decodeBody(bytes, res.headers.get('content-type')), url: res.url || url };
}
