'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const cloudSyncSource = fs.readFileSync(
  path.join(__dirname, '..', 'public', 'js', 'cloud-sync.js'),
  'utf8'
);

function createHarness(options = {}) {
  const calls = [];
  const listeners = Object.create(null);
  const timers = new Map();
  const cacheHistory = [];
  let timerId = 0;
  let envelopeId = 0;
  let revision = 1;
  let cached = null;
  let resolvePost = null;

  const snapshot = {
    format: 'noor-secure-v1',
    data: { app: 'noor', version: 3, data: { settings: {}, updated_at: '2026-12-22T00:00:00.000Z' } },
    client_state: {}
  };
  const serverEnvelope = { fromServer: true };

  function rememberEncrypted(envelope, nextRevision, pending) {
    revision = Number(nextRevision);
    cached = { envelope, revision, pending: !!pending };
    cacheHistory.push({ envelope, revision, pending: !!pending });
  }

  const security = {
    isOnline: () => true,
    setOnline() {},
    isUnlocked: () => true,
    getRevision: () => revision,
    setRevision(value) { revision = Number(value); },
    decryptPayload: async () => snapshot,
    restoreVolatile() {},
    rememberEncrypted,
    readEncryptedCache: async () => null,
    getEncryptedCacheInfo: () => cached && ({ revision: cached.revision, pending: cached.pending }),
    backupEncryptedCache() {},
    makeSyncEnvelope: async () => {
      const envelope = { localSequence: ++envelopeId };
      rememberEncrypted(envelope, revision, true);
      return envelope;
    }
  };

  const store = {
    sync: null,
    hasData: () => false,
    restore() {},
    dump: () => ({ data: { updated_at: '2026-12-22T00:00:00.000Z' } })
  };

  const document = { getElementById: () => null };
  const localValues = new Map();
  const localStorage = {
    getItem(key) { return localValues.has(key) ? localValues.get(key) : null; },
    setItem(key, value) { localValues.set(key, String(value)); },
    removeItem(key) { localValues.delete(key); }
  };

  function response(data, status = 200, headers = {}) {
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => data,
      headers: { get: key => headers[String(key).toLowerCase()] || null }
    };
  }

  async function fetch(url, init = {}) {
    calls.push({ url, init });
    if (url === '/api/sync/info') return response({ exists: true, revision: 1 });
    if (url === '/api/sync' && !init.method) return response(serverEnvelope, 200, { 'x-noor-revision': '1' });
    if (url === '/api/sync' && init.method === 'POST') {
      if (options.deferPost) {
        return new Promise(resolve => { resolvePost = () => resolve(response({ ok: true, revision: 2 })); });
      }
      return response({ ok: true, revision: 2 });
    }
    throw new Error('Unexpected test request: ' + url);
  }

  const fakeWindow = {
    NoorSecurity: security,
    NoorStore: store,
    addEventListener(name, fn) { (listeners[name] = listeners[name] || []).push(fn); },
    updateNoorCloudStatus() {}
  };
  const context = vm.createContext({
    window: fakeWindow,
    document,
    localStorage,
    fetch,
    console,
    setTimeout(fn, delay) { const id = ++timerId; timers.set(id, { fn, delay }); return id; },
    clearTimeout(id) { timers.delete(id); }
  });
  vm.runInContext(cloudSyncSource, context, { filename: 'public/js/cloud-sync.js' });

  return {
    calls, listeners, timers, cacheHistory, security, store, get cached() { return cached; },
    get revision() { return revision; },
    get resolvePost() { return resolvePost; },
    async ready() { await store.ready; },
    fire(name) { (listeners[name] || []).forEach(fn => fn({ persisted: true })); },
    app: fakeWindow.NoorCloudSync
  };
}

test('pagehide stores a queued edit encrypted locally instead of firing a competing keepalive write', async () => {
  const h = createHarness();
  await h.ready();
  const requestsBeforeClose = h.calls.length;

  h.app.queuePush();
  assert.equal(h.app.status().pending, true);
  h.fire('pagehide');
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(h.calls.length, requestsBeforeClose, 'closing the page must not create another network write');
  assert.ok(h.cached);
  assert.equal(h.cached.pending, true);
  assert.equal(h.cached.envelope.localSequence, 1);
  assert.equal(h.timers.size, 0, 'the delayed push timer must be cancelled before close');
});

test('a pagehide snapshot is preserved when an older in-flight request succeeds, including BFCache restore', async () => {
  const h = createHarness({ deferPost: true });
  await h.ready();

  const inFlight = h.app.pushNow();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.calls.filter(call => call.init.method === 'POST').length, 1);
  const writeCall = h.calls.find(call => call.init.method === 'POST');
  assert.equal(writeCall.init.headers['X-Noor-Sync'], '1');
  assert.equal(writeCall.init.headers['If-Match'], '1');
  assert.equal(typeof h.resolvePost, 'function');

  h.app.queuePush();
  h.fire('pagehide');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.cached.envelope.localSequence, 2);
  assert.equal(h.cached.pending, true);

  h.fire('pageshow');
  h.resolvePost();
  assert.equal(await inFlight, true);

  assert.equal(h.revision, 2);
  assert.equal(h.cached.envelope.localSequence, 2, 'the latest close snapshot must not be replaced by the older request body');
  assert.equal(h.cached.revision, 2, 'rebase the pending local snapshot on the accepted remote revision');
  assert.equal(h.cached.pending, true);
  assert.equal(h.app.status().pending, true, 'the restored page should queue a follow-up sync');
});

test('encrypted sync identifies the Noor client on both private read requests', async () => {
  const h = createHarness();
  await h.ready();
  const reads = h.calls.filter(call =>
    call.url === '/api/sync/info' || (call.url === '/api/sync' && !call.init.method)
  );
  assert.equal(reads.length, 2);
  for (const call of reads) {
    assert.equal(call.init.headers && call.init.headers['X-Noor-Client'], '1');
    assert.equal(call.init.cache, 'no-store');
    assert.equal(call.init.credentials, 'same-origin');
  }
});
