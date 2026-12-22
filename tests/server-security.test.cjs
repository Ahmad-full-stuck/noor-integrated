'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('local data server refuses non-loopback network binding', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'noor-server-security-'));
  const databasePath = path.join(directory, 'must-not-be-created.db');
  try {
    const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'server.js')], {
      cwd: directory,
      encoding: 'utf8',
      timeout: 10000,
      env: {
        ...process.env,
        HOST: '0.0.0.0',
        PORT: '31876',
        NOOR_DB: databasePath
      }
    });

    assert.equal(result.status, 1, 'network binding must fail closed');
    assert.match(result.stderr, /127\.0\.0\.1/);
    assert.equal(fs.existsSync(databasePath), false, 'the server must stop before opening the data file');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
