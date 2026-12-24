'use strict';

const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const pages = ['today', 'vision', 'projects', 'timer', 'stats', 'journal', 'library', 'archive', 'experiences'];
const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'small-laptop', width: 1024, height: 768 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 390, height: 844 },
  { name: 'small-mobile', width: 320, height: 700 }
];

function availablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(error => error ? reject(error) : resolve(address.port));
    });
  });
}

async function waitForServer(url, child, readOutput) {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) {
      throw new Error('Noor test server exited early.\n' + readOutput());
    }
    try {
      const response = await fetch(url + '/api/health', { cache: 'no-store' });
      const body = await response.json();
      if (response.ok && body.ok === true && body.db === 'connected') return;
    } catch (_) {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('Noor test server did not become healthy.\n' + readOutput());
}

(async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'noor-browser-smoke-'));
  const port = await availablePort();
  const baseUrl = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: Object.assign({}, process.env, {
      HOST: '127.0.0.1',
      PORT: String(port),
      NOOR_DB: path.join(tempDir, 'noor-test.db')
    }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk.toString(); });
  child.stderr.on('data', chunk => { output += chunk.toString(); });

  let browser;
  try {
    await waitForServer(baseUrl, child, () => output);
    browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error') pageErrors.push('console: ' + message.text());
    });

    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.body.classList.contains('noor-unlocked') && window.NOOR_APP_READY === true, null, { timeout: 10000 });
      const meta = await page.locator('meta[name="viewport"]').getAttribute('content');
      assert.match(meta || '', /viewport-fit=cover/, 'viewport must respect device safe areas');

      for (const key of pages) {
        await page.locator('.nav-item[data-page="' + key + '"]').click();
        await page.waitForFunction(expected => document.body.dataset.page === expected, key, { timeout: 5000 });
        await page.waitForFunction(() => {
          const content = document.getElementById('content');
          return !!content && !content.querySelector('.loading');
        }, null, { timeout: 8000 });

        const title = (await page.locator('#page-title').textContent() || '').trim();
        const bodyText = (await page.locator('#content').innerText()).trim();
        const renderError = await page.locator('#content .error-box').count();
        assert.ok(title, viewport.name + ': ' + key + ' page title must render');
        assert.ok(bodyText.length > 0, viewport.name + ': ' + key + ' page must not be blank');
        assert.equal(renderError, 0, viewport.name + ': ' + key + ' page must not show a render error');

        const dimensions = await page.evaluate(() => {
          const doc = document.documentElement;
          const content = document.querySelector('.content-area');
          const rect = content ? content.getBoundingClientRect() : null;
          return {
            viewport: window.innerWidth,
            document: doc.scrollWidth,
            contentLeft: rect ? rect.left : null,
            contentRight: rect ? rect.right : null
          };
        });
        assert.ok(
          dimensions.document <= dimensions.viewport + 1,
          viewport.name + ': ' + key + ' page overflows horizontally: ' + JSON.stringify(dimensions)
        );
        assert.ok(
          dimensions.contentLeft >= -1 && dimensions.contentRight <= dimensions.viewport + 1,
          viewport.name + ': ' + key + ' content escapes the safe viewport: ' + JSON.stringify(dimensions)
        );
      }
    }

    assert.deepEqual(pageErrors, [], 'browser console/page errors must be empty');

    // Do not let the layout-test tab race the isolated import tab for the same server revision.
    await page.waitForFunction(() => {
      const status = window.NoorStore && window.NoorStore.sync && window.NoorStore.sync.status();
      return status && status.ok === true && !status.pushing && !status.pending && !status.conflict;
    }, null, { timeout: 10000 });
    await context.close();

    // Verify the user's exact merge-import path in a separate, disposable browser profile.
    const importContext = await browser.newContext({ reducedMotion: 'reduce' });
    const importPage = await importContext.newPage();
    const importErrors = [];
    importPage.on('pageerror', error => importErrors.push(error.message));
    importPage.on('console', message => {
      if (message.type() === 'error') importErrors.push('console: ' + message.text());
    });
    await importPage.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
    await importPage.waitForFunction(
      () => document.body.classList.contains('noor-unlocked') && window.NOOR_APP_READY === true,
      null,
      { timeout: 10000 }
    );
    await importPage.waitForFunction(() => {
      const status = window.NoorStore && window.NoorStore.sync && window.NoorStore.sync.status();
      return status && status.ok === true && !status.pushing && !status.pending && !status.conflict;
    }, null, { timeout: 10000 });

    await importPage.evaluate(() => {
      const store = window.NoorStore;
      const value = store.addValue({ name: 'الرياضة' });
      store.addGoal({ title: 'مواي تاي', value_id: value.id, schedule_mode: 'undated' });
      store.addTask({ title: 'مهمة اختبار يجب أن تبقى' });
    });

    const catalogBuffer = await fs.readFile(path.join(root, 'public', 'data', 'ahmad-goals.json'));
    const importCatalog = async () => {
      await importPage.locator('button[onclick="NoorApp.openSettings()"]').click();
      await importPage.getByRole('button', { name: 'استيراد ملف' }).click();
      await importPage.locator('#s-file').setInputFiles({
        name: 'ahmad-goals.json',
        mimeType: 'application/json',
        buffer: catalogBuffer
      });
      try {
        await importPage.waitForFunction(() => {
          const store = window.NoorStore;
          return store.getValues().length === 9 && store.getGoals().length === 98;
        }, null, { timeout: 8000 });
      } catch (error) {
        const diagnostic = await importPage.evaluate(() => ({
          storeReady: !!window.NoorStore,
          values: window.NoorStore ? window.NoorStore.getValues().map(value => value.name) : [],
          goals: window.NoorStore ? window.NoorStore.getGoals().length : null,
          modalTitle: document.getElementById('modalTitle')?.textContent || '',
          modalText: document.getElementById('modalBody')?.innerText || '',
          toastText: document.getElementById('toasts')?.innerText || '',
          fileInput: !!document.getElementById('s-file')
        }));
        throw new Error('Catalog import did not finish. UI diagnostic: ' + JSON.stringify(diagnostic) + '. ' + error.message);
      }
    };

    await importCatalog();
    const afterFirstMerge = await importPage.evaluate(() => {
      const store = window.NoorStore;
      return {
        values: store.getValues().length,
        goals: store.getGoals().length,
        retainedTask: store.dump().data.tasks.some(task => task.title === 'مهمة اختبار يجب أن تبقى'),
        retainedExistingGoal: store.getGoals().filter(goal => goal.title === 'مواي تاي').length
      };
    });
    assert.equal(afterFirstMerge.values, 9, 'catalog import should yield nine unique values');
    assert.equal(afterFirstMerge.goals, 98, 'catalog import should yield 98 unique goals');
    assert.equal(afterFirstMerge.retainedTask, true, 'catalog import must preserve unrelated existing tasks');
    assert.equal(afterFirstMerge.retainedExistingGoal, 1, 'catalog import must skip an existing goal rather than duplicate it');

    await importCatalog();
    const afterSecondMerge = await importPage.evaluate(() => ({
      values: window.NoorStore.getValues().length,
      goals: window.NoorStore.getGoals().length
    }));
    assert.deepEqual(afterSecondMerge, { values: 9, goals: 98 }, 'repeating the same merge must be idempotent');

    // A full backup is a different operation: it must ask before replacing the vault.
    await importPage.locator('button[onclick="NoorApp.openSettings()"]').click();
    const fullBackup = await importPage.evaluate(() => window.NoorStore.exportData());
    await importPage.getByRole('button', { name: 'استيراد ملف' }).click();
    await importPage.locator('#s-file').setInputFiles({
      name: 'noor-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(fullBackup, 'utf8')
    });
    await importPage.getByText('استيراد نسخة احتياطية كاملة؟', { exact: true }).waitFor({ timeout: 5000 });
    const beforeCancel = await importPage.evaluate(() => ({
      values: window.NoorStore.getValues().length,
      goals: window.NoorStore.getGoals().length
    }));
    assert.deepEqual(beforeCancel, { values: 9, goals: 98 }, 'full-backup selection must not mutate data before confirmation');
    await importPage.getByRole('button', { name: 'إلغاء' }).click();
    const afterCancel = await importPage.evaluate(() => ({
      values: window.NoorStore.getValues().length,
      goals: window.NoorStore.getGoals().length
    }));
    assert.deepEqual(afterCancel, { values: 9, goals: 98 }, 'canceling full-backup replacement must preserve the vault');
    assert.deepEqual(importErrors, [], 'import flow must not raise browser errors');
    await importContext.close();
    console.log('Browser smoke passed: ' + pages.length + ' sections × ' + viewports.length + ' viewport sizes, plus safe merge-import and full-backup confirmation.');
  } finally {
    if (browser) await browser.close();
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise(resolve => child.once('exit', resolve));
    }
    await fs.rm(tempDir, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
