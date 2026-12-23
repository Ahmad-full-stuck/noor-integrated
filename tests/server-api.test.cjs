'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

const serverPath = path.join(__dirname, '..', 'server.js');

async function unusedLoopbackPort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function waitForServer(child, url) {
  const deadline = Date.now() + 10000;
  let lastError = null;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error('Server exited during startup with code ' + child.exitCode);
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return response;
      lastError = new Error('Health response: ' + response.status);
    } catch (error) {
      lastError = error;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw lastError || new Error('Server startup timed out');
}

test('local HTTP API protects writes and durably restores a committed SQLite snapshot', { timeout: 20000 }, async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'noor-api-integration-'));
  const port = await unusedLoopbackPort();
  const base = 'http://127.0.0.1:' + port;
  const databasePath = path.join(directory, 'noor-test.db');
  const child = spawn(process.execPath, [serverPath], {
    cwd: directory,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      NOOR_DB: databasePath
    },
    stdio: 'ignore'
  });

  try {
    const health = await waitForServer(child, base + '/api/health');
    assert.deepEqual(await health.json(), { ok: true, db: 'connected' });
    const attackerHostStatus = await new Promise((resolve, reject) => {
      const request = http.request({
        hostname: '127.0.0.1', port, path: '/api/health', method: 'GET',
        headers: { Host: 'attacker.example' }
      }, response => { response.resume(); resolve(response.statusCode); });
      request.on('error', reject);
      request.end();
    });
    assert.equal(attackerHostStatus, 403, 'DNS-rebinding Host values must be rejected');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.equal(health.headers.get('referrer-policy'), 'same-origin');

    const page = await fetch(base + '/');
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.match(await page.text(), /<html lang="ar"/);

    const blockedMethod = await fetch(base + '/', { method: 'POST', body: 'not allowed' });
    assert.equal(blockedMethod.status, 405);
    assert.equal(blockedMethod.headers.get('allow'), 'GET, HEAD');
    const headPage = await fetch(base + '/', { method: 'HEAD' });
    assert.equal(headPage.status, 200);
    assert.equal(await headPage.text(), '');

    const unmarkedRead = await fetch(base + '/api/sync');
    assert.equal(unmarkedRead.status, 403);
    const missing = await fetch(base + '/api/sync', { headers: { 'X-Noor-Client': '1' } });
    assert.equal(missing.status, 404);
    const unmarkedInfo = await fetch(base + '/api/sync/info');
    assert.equal(unmarkedInfo.status, 403);

    const unauthorized = await fetch(base + '/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app: 'noor' })
    });
    assert.equal(unauthorized.status, 403);

    const malformed = await fetch(base + '/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Noor-Sync': '1', 'If-Match': '0' },
      body: '{not-json'
    });
    assert.equal(malformed.status, 400);

    const invalidSnapshot = await fetch(base + '/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Noor-Sync': '1', 'If-Match': '0' },
      body: JSON.stringify({ app: 'other', data: {} })
    });
    assert.equal(invalidSnapshot.status, 400);
    const malformedCollections = await fetch(base + '/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Noor-Sync': '1', 'If-Match': '0' },
      body: JSON.stringify({ app: 'noor', data: { settings: {}, tasks: { invalid: true } } })
    });
    assert.equal(malformedCollections.status, 400);

    const malformedNested = await fetch(base + '/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Noor-Sync': '1', 'If-Match': '0' },
      body: JSON.stringify({
        app: 'noor',
        data: {
          settings: {},
          tasks: [{ id: 'bad-nested', subs: [{ id: 'step', title: 'خطوة', sources: [null] }] }]
        }
      })
    });
    assert.equal(malformedNested.status, 400);
    const excessiveNestedDepth = await fetch(base + '/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Noor-Sync': '1', 'If-Match': '0' },
      body: JSON.stringify((function () {
        const snapshot = { app: 'noor', data: { settings: {}, tasks: [{ id: 'deep', subs: [] }] } };
        let node = { id: 'root', title: 'الجذر' };
        snapshot.data.tasks[0].subs = [node];
        for (let depth = 0; depth < 9; depth++) {
          node.children = [{ id: 'child-' + depth, title: 'خطوة ' + depth }];
          node = node.children[0];
        }
        return snapshot;
      })())
    });
    assert.equal(excessiveNestedDepth.status, 400);
    const malformedStudyTasks = await fetch(base + '/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Noor-Sync': '1', 'If-Match': '0' },
      body: JSON.stringify({
        app: 'noor',
        data: {
          settings: {},
          projects: [{
            id: 'study-project', type: 'دراسة',
            study: [{ id: 'subject', name: 'رياضيات', tasks: [null] }]
          }]
        }
      })
    });
    assert.equal(malformedStudyTasks.status, 400);
    const malformedProjectSources = await fetch(base + '/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Noor-Sync': '1', 'If-Match': '0' },
      body: JSON.stringify({
        app: 'noor',
        data: {
          settings: {},
          projects: [{ id: 'source-project', name: 'مشروع' }],
          project_tasks: [{
            id: 'source-task', project_id: 'source-project', title: 'مهمة',
            sources: [null]
          }]
        }
      })
    });
    assert.equal(malformedProjectSources.status, 400);

    const initialInfo = await fetch(base + '/api/sync/info', { headers: { 'X-Noor-Client': '1' } });
    const initialMeta = await initialInfo.json();
    assert.equal(initialMeta.exists, false);
    assert.equal(initialMeta.revision, 0);

    const snapshot = {
      app: 'noor',
      version: 3,
      exported_at: '2026-12-23T00:00:00.000Z',
      data: {
        settings: { plan_start: '2026-12-01' },
        tasks: [{ id: 'task-1', title: 'اختبار حفظ' }],
        projects: []
      }
    };
    const writeHeaders = { 'Content-Type': 'application/json', 'X-Noor-Sync': '1' };
    const missingRevision = await fetch(base + '/api/sync', {
      method: 'POST', headers: writeHeaders, body: JSON.stringify(snapshot)
    });
    assert.equal(missingRevision.status, 428);

    const written = await fetch(base + '/api/sync', {
      method: 'POST', headers: { ...writeHeaders, 'If-Match': '0' }, body: JSON.stringify(snapshot)
    });
    assert.equal(written.status, 200);
    const writeResult = await written.json();
    assert.equal(writeResult.ok, true);
    assert.equal(writeResult.revision, 1);
    assert.equal(writeResult.counts.tasks, 1);
    assert.equal(writeResult.counts.projects, 0);

    const restored = await fetch(base + '/api/sync', { headers: { 'X-Noor-Client': '1' } });
    assert.equal(restored.status, 200);
    assert.equal(restored.headers.get('x-noor-revision'), '1');
    assert.deepEqual(await restored.json(), snapshot);

    /* An old or damaged metadata row must not reset a durable save revision to zero. */
    const metadataDb = new DatabaseSync(databasePath);
    metadataDb.prepare('UPDATE settings SET value = ? WHERE key = ?').run('null', 'snapshot_meta');
    metadataDb.close();
    const recoveredInfoResponse = await fetch(base + '/api/sync/info', { headers: { 'X-Noor-Client': '1' } });
    const recoveredInfo = await recoveredInfoResponse.json();
    assert.equal(recoveredInfo.exists, true);
    assert.equal(recoveredInfo.revision, 1);

    const staleSnapshot = JSON.parse(JSON.stringify(snapshot));
    staleSnapshot.data.tasks[0].title = 'كتابة قديمة يجب ألا تستبدل النسخة';
    const staleWrite = await fetch(base + '/api/sync', {
      method: 'POST', headers: { ...writeHeaders, 'If-Match': '0' }, body: JSON.stringify(staleSnapshot)
    });
    assert.equal(staleWrite.status, 409);
    const staleResult = await staleWrite.json();
    assert.equal(staleResult.code, 'revision_conflict');
    assert.equal(staleResult.revision, 1);

    const stillCurrent = await fetch(base + '/api/sync', { headers: { 'X-Noor-Client': '1' } });
    assert.deepEqual(await stillCurrent.json(), snapshot);
    const nextSnapshot = JSON.parse(JSON.stringify(snapshot));
    nextSnapshot.data.tasks[0].title = 'كتابة جديدة تعتمد النسخة الأولى';
    const nextWrite = await fetch(base + '/api/sync', {
      method: 'POST', headers: { ...writeHeaders, 'If-Match': '1' }, body: JSON.stringify(nextSnapshot)
    });
    assert.equal(nextWrite.status, 200);
    const nextResult = await nextWrite.json();
    assert.equal(nextResult.revision, 2);

    const infoResponse = await fetch(base + '/api/sync/info', { headers: { 'X-Noor-Client': '1' } });
    const info = await infoResponse.json();
    assert.equal(info.exists, true);
    assert.equal(info.revision, 2);
    assert.equal(info.db_ok, true);
    assert.equal(info.saves, 2);
    assert.equal(info.counts.tasks, 1);

    for (const blockedPath of ['/noor.db', '/server.js', '/package.json', '/README.md']) {
      const blocked = await fetch(base + blockedPath);
      assert.equal(blocked.status, 404, blockedPath + ' must not be publicly served');
    }

    const traversal = await fetch(base + '/%2e%2e/server.js');
    assert.equal(traversal.status, 404);
    const traversalBody = await traversal.text();
    assert.equal(traversalBody.includes("require('node:"), false);
    assert.ok(fs.existsSync(databasePath));
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      await Promise.race([
        new Promise(resolve => child.once('exit', resolve)),
        new Promise(resolve => setTimeout(resolve, 1500))
      ]);
    }
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
