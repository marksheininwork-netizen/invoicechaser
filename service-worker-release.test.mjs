import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const script = readFileSync(new URL('./sw.js', import.meta.url), 'utf8');
const scope = 'https://example.test/invoicechaser/';

function setup(network, cache) {
  const handlers = {};
  const removed = [];
  const caches = {
    keys: async () => ['invoicechaser-shell-v4', 'invoicechaser-shell-v6', 'quotepilot-shell-v4', 'leadrescue-shell-v4'],
    delete: async key => removed.push(key),
    open: async name => {
      assert.equal(name, 'invoicechaser-shell-v6');
      return cache;
    }
  };
  const self = {
    registration: { scope },
    addEventListener(name, fn) { handlers[name] = fn; },
    clients: { claim: async () => {} }
  };
  runInNewContext(script, { self, caches, fetch: network, Response });
  return { handlers, removed };
}

test('updates only InvoiceChaser caches and does not intercept sibling apps', async () => {
  const { handlers, removed } = setup(async () => { throw new Error('offline'); }, {});
  let work;
  handlers.activate({ waitUntil: pending => { work = pending; } });
  await work;
  assert.deepEqual(removed, ['invoicechaser-shell-v4']);
  let answered = false;
  handlers.fetch({ request: { method: 'GET', url: 'https://example.test/quotepilot/', mode: 'navigate' }, respondWith: () => { answered = true; } });
  assert.equal(answered, false);
});

test('navigation prefers new content online and still opens its cached page offline', async () => {
  const cache = { match: async () => new Response('cached local support'), put: async () => {} };
  let online = true;
  const { handlers } = setup(async () => {
    if (online) return new Response('fresh local support');
    throw new Error('offline');
  }, cache);
  async function navigate() {
    let response;
    handlers.fetch({ request: { method: 'GET', url: scope + 'support.html', mode: 'navigate' }, respondWith: p => { response = p; } });
    return (await response).text();
  }
  assert.equal(await navigate(), 'fresh local support');
  online = false;
  assert.equal(await navigate(), 'cached local support');
});
