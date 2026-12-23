'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const securitySource = fs.readFileSync(
  path.join(__dirname, '..', 'public', 'js', 'security.js'),
  'utf8'
);

class MemoryStorage {
  constructor(failingKeys = []) {
    this.data = new Map();
    this.failingKeys = new Set(failingKeys);
  }
  get length() { return this.data.size; }
  key(index) { return Array.from(this.data.keys())[index] ?? null; }
  getItem(key) { return this.data.has(String(key)) ? this.data.get(String(key)) : null; }
  setItem(key, value) {
    key = String(key);
    if (this.failingKeys.has(key)) throw new Error('quota_exceeded');
    this.data.set(key, String(value));
  }
  removeItem(key) { this.data.delete(String(key)); }
  clear() { this.data.clear(); }
}

function createSecurity(storage = new MemoryStorage()) {
  const root = {
    localStorage: storage,
    Storage: MemoryStorage,
    NoorStore: {
      dump() {
        return { app: 'noor', version: 3, data: { settings: {}, tasks: [] } };
      }
    }
  };
  const context = vm.createContext({
    window: root,
    crypto: webcrypto,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    btoa,
    atob,
    setTimeout,
    clearTimeout,
    console
  });
  vm.runInContext(securitySource, context, { filename: 'public/js/security.js' });
  return { security: root.NoorSecurity, storage, root };
}

async function preparedVault(h) {
  const prepared = await h.security.prepareSetup('A strong test password 2026!');
  h.security.activate(
    prepared.key,
    'owner@example.test',
    prepared.wrap_salt,
    prepared.wrapped_key,
    0,
    true
  );
  return prepared;
}

test('cached vault metadata is readable before the storage wrapper is installed', () => {
  const storage = new MemoryStorage();
  const meta = {
    format: 'noor-vault-meta-v1',
    email: 'owner@example.test',
    wrap_salt: '0123456789abcdef0123456789abcdef',
    wrapped_key: { iv: 'AAAAAAAAAAAAAAAA', ciphertext: 'AA' },
    revision: 7
  };
  storage.setItem('noor_vault_meta_v1', JSON.stringify(meta));
  const h = createSecurity(storage);

  const loaded = h.security.getVaultMeta();
  assert.equal(loaded.email, meta.email);
  assert.equal(loaded.revision, 7);
  assert.equal(h.security.getEmail(), '');
});

test('AES-GCM vault payload round-trips and rejects a wrong password or modified ciphertext', async () => {
  const h = createSecurity();
  const prepared = await preparedVault(h);
  const payload = { privateNote: 'اختبار تشفير نور', count: 42 };
  const envelope = await h.security.encryptPayload(payload);

  assert.equal(JSON.stringify(await h.security.decryptPayload(envelope)), JSON.stringify(payload));

  await assert.rejects(
    h.security.unlockFromPassword('incorrect password', {
      email: 'owner@example.test',
      wrap_salt: prepared.wrap_salt,
      wrapped_key: prepared.wrapped_key,
      revision: 0
    }, true)
  );

  const damaged = Object.assign({}, envelope, {
    ciphertext: envelope.ciphertext.slice(0, -1) + (envelope.ciphertext.endsWith('A') ? 'B' : 'A')
  });
  await assert.rejects(h.security.decryptPayload(damaged));
  assert.equal(JSON.stringify(await h.security.decryptPayload(envelope)), JSON.stringify(payload));
});

test('a durable encrypted cache and its vault metadata are written before legacy plaintext is purged', async () => {
  const storage = new MemoryStorage();
  storage.setItem('noor_integrated_v1', '{"private":"legacy data"}');
  storage.setItem('legacy_preferences', 'private preference');
  const h = createSecurity(storage);
  await preparedVault(h);

  h.security.installEphemeralStorage({ preserveLegacy: true });
  assert.equal(storage.getItem('noor_integrated_v1'), '{"private":"legacy data"}');

  await h.security.makeSyncEnvelope();

  assert.ok(storage.data.has('noor_encrypted_cache_v1'));
  assert.ok(storage.data.has('noor_vault_meta_v1'));
  assert.equal(storage.data.has('noor_integrated_v1'), false);
  assert.equal(storage.data.has('legacy_preferences'), false);
  assert.equal(h.security.getEncryptedCacheInfo().pending, true);
});

test('failed encrypted-cache storage does not purge legacy plaintext', async () => {
  const storage = new MemoryStorage(['noor_encrypted_cache_v1']);
  storage.setItem('noor_integrated_v1', '{"private":"keep until encrypted"}');
  const h = createSecurity(storage);
  await preparedVault(h);
  h.security.installEphemeralStorage({ preserveLegacy: true });

  await assert.rejects(h.security.makeSyncEnvelope(), /encrypted_cache_write_failed/);
  assert.equal(storage.data.has('noor_integrated_v1'), true);
  assert.equal(storage.data.has('noor_encrypted_cache_v1'), false);
});

test('malformed salt, base64 and AES-GCM IV are rejected before decryption', async () => {
  const h = createSecurity();
  const prepared = await preparedVault(h);

  await assert.rejects(
    h.security.unlockFromPassword('A strong test password 2026!', {
      email: 'owner@example.test',
      wrap_salt: 'a'.repeat(100000),
      wrapped_key: prepared.wrapped_key,
      revision: 0
    }, true),
    /invalid_salt/
  );

  await assert.rejects(
    h.security.decryptPayload({ encrypted: true, v: 1, iv: 'AA', ciphertext: '' }),
    /invalid_iv/
  );
  await assert.rejects(
    h.security.decryptPayload({ encrypted: true, v: 1, iv: 'AAAAAAAAAAAAAAAA', ciphertext: '%%%%' }),
    /invalid_base64/
  );
});
test('switching vault accounts never imports the previous account legacy plaintext', async () => {
  const storage = new MemoryStorage();
  storage.setItem('noor_vault_meta_v1', JSON.stringify({
    format: 'noor-vault-meta-v1',
    email: 'first@example.test',
    wrap_salt: '0123456789abcdef0123456789abcdef',
    wrapped_key: { iv: 'AAAAAAAAAAAAAAAA', ciphertext: 'AA' },
    revision: 3
  }));
  storage.setItem('noor_encrypted_cache_v1', JSON.stringify({
    format: 'noor-local-cache-v1',
    email: 'first@example.test',
    revision: 3,
    pending: false,
    payload: { encrypted: true, v: 1, iv: 'AAAAAAAAAAAAAAAA', ciphertext: 'AA' }
  }));
  storage.setItem('noor_integrated_v1', '{"private":"first account legacy data"}');
  storage.setItem('old_account_preference', 'first account only');

  const h = createSecurity(storage);
  h.security.installEphemeralStorage({ preserveLegacy: true });
  assert.equal(storage.getItem('noor_integrated_v1'), '{"private":"first account legacy data"}');

  const prepared = await h.security.prepareSetup('A strong test password 2026!');
  h.security.activate(
    prepared.key,
    'second@example.test',
    prepared.wrap_salt,
    prepared.wrapped_key,
    0,
    true
  );

  assert.equal(h.security.getEmail(), 'second@example.test');
  assert.equal(h.security.getVaultMeta().email, 'second@example.test');
  assert.equal(storage.getItem('noor_integrated_v1'), null);
  assert.equal(storage.getItem('old_account_preference'), null);
  assert.equal(storage.data.has('noor_integrated_v1'), false);
  assert.equal(storage.data.has('noor_encrypted_cache_v1'), true, 'the first account encrypted backup remains available');
  assert.equal(h.security.getEncryptedCacheInfo(), null, 'the first account cache is not exposed to the second account');
});

test('restoring encrypted client state replaces stale volatile keys and ignores protected keys', () => {
  const h = createSecurity();
  h.security.installEphemeralStorage();
  h.root.localStorage.setItem('old_device_filter', 'today');
  h.root.localStorage.setItem('noor_sound', '0');
  h.root.localStorage.setItem('noor_dirty', '1');

  h.security.restoreVolatile({
    new_device_filter: 'projects',
    noor_sound: '1',
    noor_dirty: '0',
    noor_vault_meta_v1: 'must stay protected',
    noor_encrypted_cache_v1: 'must stay protected'
  });

  assert.equal(h.root.localStorage.getItem('old_device_filter'), null);
  assert.equal(h.root.localStorage.getItem('new_device_filter'), 'projects');
  assert.equal(h.root.localStorage.getItem('noor_sound'), '1');
  assert.equal(h.root.localStorage.getItem('noor_dirty'), null);
  assert.equal(h.storage.getItem('noor_vault_meta_v1'), null);
  assert.equal(h.storage.getItem('noor_encrypted_cache_v1'), null);

  h.root.localStorage.setItem('current_device_filter', 'today');
  h.security.restoreVolatile([]);
  assert.equal(h.root.localStorage.getItem('current_device_filter'), 'today',
    'an invalid array payload must not erase valid in-memory state');
});

test('vault revision remains nonnegative and safe across metadata and activation', async () => {
  const h = createSecurity();
  const prepared = await h.security.prepareSetup('A strong test password 2026!');
  h.security.activate(prepared.key, 'owner@example.test', prepared.wrap_salt, prepared.wrapped_key, 5, true);
  assert.equal(h.security.getRevision(), 5);

  h.security.setVaultMeta('owner@example.test', prepared.wrap_salt, prepared.wrapped_key, -1);
  assert.equal(h.security.getRevision(), 5, 'negative metadata must not lower the active revision');
  h.security.setRevision(-10);
  assert.equal(h.security.getRevision(), 5, 'negative server values must be ignored');
  h.security.setRevision('1.5');
  assert.equal(h.security.getRevision(), 5, 'fractional strings must be ignored');
  h.security.setRevision(Number.MAX_SAFE_INTEGER + 1);
  assert.equal(h.security.getRevision(), 5, 'unsafe integers must be ignored');

  h.security.activate(prepared.key, 'owner@example.test', prepared.wrap_salt, prepared.wrapped_key, -1, true);
  assert.equal(h.security.getRevision(), 0, 'activation must fall back to the initial safe revision');
  h.security.setRevision('12');
  assert.equal(h.security.getRevision(), 12);

  h.storage.setItem('noor_vault_meta_v1', JSON.stringify({
    format: 'noor-vault-meta-v1', email: 'owner@example.test',
    wrap_salt: prepared.wrap_salt, wrapped_key: prepared.wrapped_key, revision: -1
  }));
  assert.equal(h.security.getVaultMeta().revision, 0,
    'corrupt vault metadata must normalize to the initial safe revision');

  h.storage.setItem('noor_encrypted_cache_v1', JSON.stringify({
    format: 'noor-local-cache-v1', email: 'owner@example.test',
    revision: -1, pending: true, payload: { encrypted: true, v: 1, iv: 'AA', ciphertext: 'AA' }
  }));
  assert.equal(h.security.getEncryptedCacheInfo(), null,
    'a cache with a negative revision must not enter conflict reconciliation');
  assert.equal(await h.security.readEncryptedCache(), null,
    'a cache with an invalid revision must not be decrypted or applied');
});
