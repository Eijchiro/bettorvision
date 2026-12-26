// Small fetch helpers: timeout, retry, and a concurrency limit so free sources are not hammered.
const UA = 'Mozilla/5.0 (compatible; prop-research/0.1)';

export async function get(url, { text = false, tries = 3, timeout = 20000 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(timeout) });
      if (r.ok) return text ? await r.text() : await r.json();
      last = Object.assign(new Error(`HTTP ${r.status} from ${new URL(url).host}`), { status: r.status });
      if (r.status < 500 && r.status !== 429) break;
    } catch (e) { last = e; }
    await new Promise(s => setTimeout(s, 600 * (i + 1)));
  }
  throw last;
}

export async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}
