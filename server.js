'use strict';
/*
 * نور المتكامل — خادم محلي صفري الاعتماديات + قاعدة بيانات SQLite
 * ------------------------------------------------------------
 * - يخدم واجهة public/ (HTML/CSS/JS/الخطوط).
 * - يحفظ كل بيانات النظام في قاعدة SQLite (noor.db) داخل هذا المجلد:
 *     settings.snapshot_latest  → أحدث لقطة كاملة (كل الجداول/المجموعات)
 *     settings.snapshot_meta    → وقت الحفظ وحجم اللقطة
 *     snapshot_history          → سجل بكل عملية حفظ وعدد عناصر كل مجموعة
 * - الواجهة تدفع اللقطة تلقائياً بعد كل تعديل (/api/sync) وتسحبها عند الفتح.
 *
 * التشغيل: node server.js   (أو انقر start.bat / start.sh)
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

/* التحقق من إصدار Node (node:sqlite متوفر من 22.5 فقط) */
(function checkNode() {
  const parts = String(process.versions.node || '0').split('.').map(Number);
  if (parts[0] < 22 || (parts[0] === 22 && (parts[1] || 0) < 5)) {
    console.error('✗ نور المتكامل يتطلب Node.js ≥ 22.5. إصدارك الحالي: ' + process.versions.node);
    console.error('  حمّل الأحدث من https://nodejs.org ثم أعد المحاولة.');
    process.exit(1);
  }
})();
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.join(__dirname, 'public');
const DB_PATH = process.env.NOOR_DB ? path.resolve(process.env.NOOR_DB) : path.join(__dirname, 'noor.db');
const PORT = Number(process.env.PORT) || 3000;
const HOST = String(process.env.HOST || '127.0.0.1').trim().toLowerCase();
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);
if (!LOOPBACK_HOSTS.has(HOST)) {
  console.error('✗ لأمان بيانات نور، يعمل الخادم على جهازك فقط (127.0.0.1 أو ::1). لا تسمح بربطه بعنوان شبكي عام.');
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

/* ===== قاعدة البيانات ===== */
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT
  );
  CREATE TABLE IF NOT EXISTS snapshot_history (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    saved_at TEXT NOT NULL,
    bytes    INTEGER NOT NULL,
    counts   TEXT NOT NULL
  );
`);

function getKV(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}
function setKV(key, value) {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

/* ===== أدوات ===== */
const SECURITY_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
});
function responseHeaders(extra) {
  return Object.assign({}, SECURITY_HEADERS, extra || {});
}
function sendJSON(res, code, obj) {
  res.writeHead(code, responseHeaders({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  }));
  res.end(JSON.stringify(obj));
}
function readBody(req, limitBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      if (tooLarge) return; // Drain the request without retaining any more bytes.
      size += chunk.length;
      if (limitBytes && size > limitBytes) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return reject(new Error('الحمولة كبيرة جداً'));
      resolve(Buffer.concat(chunks));
    });
    req.on('aborted', () => reject(new Error('تم إلغاء الطلب')));
    req.on('error', reject);
  });
}
function safeJoin(base, target) {
  const p = path.normalize(path.join(base, target));
  if (p !== base && !p.startsWith(base + path.sep)) return null;
  return p;
}
function currentSnapshotRevision() {
  let meta = null;
  try {
    const raw = getKV('snapshot_meta');
    if (raw) meta = JSON.parse(raw);
  } catch (_) {}
  const storedValue = meta && meta.revision;
  if (storedValue !== undefined && storedValue !== null &&
      (typeof storedValue === 'number' || (typeof storedValue === 'string' && /^(0|[1-9]\\d*)$/.test(storedValue)))) {
    const stored = Number(storedValue);
    if (Number.isSafeInteger(stored) && stored >= 0) return stored;
  }
  const history = db.prepare('SELECT COALESCE(MAX(id), 0) AS revision FROM snapshot_history').get();
  const fallback = Number(history && history.revision);
  return Number.isSafeInteger(fallback) && fallback >= 0 ? fallback : 0;
}
function countsOf(data) {
  const out = {};
  Object.keys(data).forEach((k) => { if (Array.isArray(data[k])) out[k] = data[k].length; });
  return out;
}
function isAllowedRequestHost(req) {
  const rawHost = String(req.headers.host || '').trim();
  if (!rawHost) return false;
  try {
    const parsed = new URL('http://' + rawHost);
    const rawHostname = parsed.hostname.toLowerCase();
    const hostname = rawHostname.startsWith('[') && rawHostname.endsWith(']')
      ? rawHostname.slice(1, -1) : rawHostname;
    const declaredPort = Number(parsed.port || 80);
    const socketPort = Number(req.socket && req.socket.localPort || PORT);
    return LOOPBACK_HOSTS.has(hostname) && declaredPort === socketPort &&
      !parsed.username && !parsed.password && parsed.pathname === '/' &&
      !parsed.search && !parsed.hash;
  } catch (_) { return false; }
}
const SNAPSHOT_COLLECTIONS = new Set([
  'tasks', 'projects', 'project_tasks', 'values', 'goals', 'goal_evals',
  'habits', 'habit_occ', 'barrier_hosts', 'barrier_tasks', 'sessions',
  'desires', 'challenges', 'experiences', 'rest_tasks', 'snapshots',
  'journal', 'library', 'captures'
]);
function isRecord(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function isValidSubtaskRows(value, depth = 0) {
  if (depth > 8) return false;
  let rows;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return true;
    if (text.length > 100000) return false;
    if (text.startsWith('[')) {
      try {
        rows = JSON.parse(text);
        if (!Array.isArray(rows)) return false;
      } catch (_) { return false; }
    } else {
      rows = text.split(/\r?\n/).filter(line => line.trim());
    }
  } else if (Array.isArray(value)) {
    rows = value;
  } else {
    return false;
  }
  if (rows.length > 200) return false;
  for (const row of rows) {
    if (typeof row === 'string') {
      if (row.length > 2000) return false;
      continue;
    }
    if (!isRecord(row)) return false;
    if (row.children !== undefined && !isValidSubtaskRows(row.children, depth + 1)) return false;
    if (row.subtasks !== undefined && !isValidSubtaskRows(row.subtasks, depth + 1)) return false;
    if (row.sources !== undefined &&
        (!Array.isArray(row.sources) || row.sources.length > 50 || row.sources.some(source => !isRecord(source)))) return false;
  }
  return true;
}
function isValidSnapshotData(data) {
  if (!isRecord(data) || !isRecord(data.settings)) return false;
  for (const key of SNAPSHOT_COLLECTIONS) {
    if (data[key] === undefined) continue;
    if (!Array.isArray(data[key]) || data[key].some(item => !isRecord(item))) return false;
  }
  for (const task of data.tasks || []) {
    if (task.subs !== undefined && (!Array.isArray(task.subs) || !isValidSubtaskRows(task.subs))) return false;
  }
  for (const project of data.projects || []) {
    if (project.study !== undefined && !Array.isArray(project.study)) return false;
    if (project.library_ids !== undefined && !Array.isArray(project.library_ids)) return false;
    for (const subject of project.study || []) {
      if (!isRecord(subject)) return false;
      if (subject.tasks !== undefined && (!Array.isArray(subject.tasks) || subject.tasks.length > 500 ||
          subject.tasks.some(task => !isRecord(task) || typeof task.title !== 'string' || !task.title.trim()))) return false;
      if (subject.library_ids !== undefined &&
          (!Array.isArray(subject.library_ids) || subject.library_ids.some(id => typeof id !== 'string' && typeof id !== 'number'))) return false;
    }
  }
  for (const task of data.project_tasks || []) {
    if (task.subtasks !== undefined && (!Array.isArray(task.subtasks) || !isValidSubtaskRows(task.subtasks))) return false;
    if (task.sources !== undefined &&
        (!Array.isArray(task.sources) || task.sources.length > 200 ||
         task.sources.some(source => !isRecord(source) ||
           (source.title !== undefined && typeof source.title !== 'string') ||
           (source.url !== undefined && typeof source.url !== 'string') ||
           (source.type !== undefined && typeof source.type !== 'string') ||
           String(source.title || '').length > 2000 ||
           String(source.url || '').length > 4096 ||
           String(source.type || '').length > 80))) return false;
  }
  return true;
}

/* ===== واجهة البرمجة ===== */
async function handleApi(req, res, url) {
  const { pathname } = url;

  if (req.method === 'GET' && pathname === '/api/health') {
    const ok = !!db.prepare('SELECT 1 AS ok').get();
    return sendJSON(res, 200, { ok: true, db: ok ? 'connected' : 'error' });
  }

  if (req.method === 'GET' && pathname === '/api/sync/info') {
    if (req.headers['x-noor-client'] !== '1') return sendJSON(res, 403, { error: 'طلب واجهة غير معرّف' });
    let meta = { exists: false };
    try {
      const raw = getKV('snapshot_meta');
      if (raw) meta = JSON.parse(raw);
    } catch (_) { meta = { exists: false }; }
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) meta = { exists: false };
    meta.exists = !!getKV('snapshot_latest');
    meta.revision = currentSnapshotRevision();
    meta.db_ok = !!db.prepare('SELECT 1 AS ok').get();
    const hist = db.prepare('SELECT COUNT(*) AS n FROM snapshot_history').get();
    meta.saves = hist ? hist.n : 0;
    return sendJSON(res, 200, meta);
  }

  if (req.method === 'GET' && pathname === '/api/sync') {
    if (req.headers['x-noor-client'] !== '1') return sendJSON(res, 403, { error: 'طلب واجهة غير معرّف' });
    const raw = getKV('snapshot_latest');
    if (!raw) return sendJSON(res, 404, { error: 'لا توجد بيانات محفوظة بعد' });
    res.writeHead(200, responseHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Noor-Revision': String(currentSnapshotRevision())
    }));
    return res.end(raw);
  }

  /* الدفع: ترويسة مخصصة تحمي المسار، وIf-Match يمنع استبدال نسخة أحدث بصمت. */
  if (req.method === 'POST' && pathname === '/api/sync') {
    if (req.headers['x-noor-sync'] !== '1') return sendJSON(res, 403, { error: 'مرفوض' });
    const match = req.headers['if-match'];
    if (match === undefined) {
      return sendJSON(res, 428, { error: 'رقم النسخة مطلوب قبل الحفظ', code: 'revision_required' });
    }
    if (typeof match !== 'string' || !/^(0|[1-9]\d*)$/.test(match) || !Number.isSafeInteger(Number(match))) {
      return sendJSON(res, 400, { error: 'رقم النسخة غير صالح', code: 'invalid_revision' });
    }
    const expectedRevision = Number(match);
    let buf;
    try { buf = await readBody(req, 64 * 1024 * 1024); }
    catch (e) { return sendJSON(res, 413, { error: 'الحمولة كبيرة جداً' }); }
    let body;
    try { body = JSON.parse(buf.toString('utf8')); }
    catch (e) { return sendJSON(res, 400, { error: 'JSON غير صالح' }); }
    if (!body || body.app !== 'noor' || !isValidSnapshotData(body.data)) {
      return sendJSON(res, 400, { error: 'بنية لقطة البيانات غير صالحة' });
    }
    const savedAt = new Date().toISOString();
    const json = JSON.stringify(body);
    const counts = countsOf(body.data);
    const bytes = Buffer.byteLength(json, 'utf8');
    let nextRevision = 0;
    try {
      /* BEGIN IMMEDIATE serializes concurrent writers before the compare-and-swap. */
      db.exec('BEGIN IMMEDIATE');
      const currentRevision = currentSnapshotRevision();
      if (expectedRevision !== currentRevision) {
        db.exec('ROLLBACK');
        return sendJSON(res, 409, {
          error: 'توجد نسخة أحدث على الخادم؛ لم يتم استبدالها',
          code: 'revision_conflict',
          revision: currentRevision
        });
      }
      if (currentRevision >= Number.MAX_SAFE_INTEGER) {
        db.exec('ROLLBACK');
        return sendJSON(res, 409, { error: 'تجاوز رقم النسخة الحد الآمن', code: 'revision_exhausted', revision: currentRevision });
      }
      nextRevision = currentRevision + 1;
      setKV('snapshot_latest', json);
      setKV('snapshot_meta', JSON.stringify({
        exists: true, revision: nextRevision, saved_at: savedAt, exported_at: body.exported_at || null,
        bytes: bytes, counts: counts
      }));
      db.prepare('INSERT INTO snapshot_history (saved_at, bytes, counts) VALUES (?, ?, ?)')
        .run(savedAt, bytes, JSON.stringify(counts));
      /* الاحتفاظ بآخر 200 عملية حفظ فقط */
      db.exec('DELETE FROM snapshot_history WHERE id NOT IN (SELECT id FROM snapshot_history ORDER BY id DESC LIMIT 200)');
      db.exec('COMMIT');
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch (_) {}
      throw error;
    }
    return sendJSON(res, 200, { ok: true, revision: nextRevision, saved_at: savedAt, counts: counts });
  }

  return sendJSON(res, 404, { error: 'غير موجود' });
}

/* ===== الملفات الثابتة ===== */
function notFound(res, msg, headOnly) {
  res.writeHead(404, responseHeaders({ 'Content-Type': 'text/html; charset=utf-8' }));
  const html = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>نُور — 404</title></head>' +
    '<body style="font-family:Tajawal,system-ui,sans-serif;background:#F4F4F0;color:#111;display:flex;min-height:100vh;align-items:center;justify-content:center">' +
    '<div style="text-align:center;border:2px solid #111;padding:24px 32px"><h1>٤٠٤</h1><p>' + (msg || 'الصفحة غير موجودة') +
    '</p><a href="/" style="color:#B85C38">العودة إلى نور</a></div></body></html>';
  res.end(headOnly ? undefined : html);
}
function serveIndex(res, headOnly) {
  fs.readFile(path.join(ROOT, 'index.html'), (err, buf) => {
    if (err) { res.writeHead(500, responseHeaders()); return res.end(headOnly ? undefined : 'لا يوجد index.html'); }
    res.writeHead(200, responseHeaders({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }));
    res.end(headOnly ? undefined : buf);
  });
}
function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, responseHeaders({ 'Content-Type': 'text/plain; charset=utf-8', 'Allow': 'GET, HEAD' }));
    return res.end('Method Not Allowed');
  }
  const headOnly = req.method === 'HEAD';
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch (_) { return notFound(res, 'مسار غير صالح', headOnly); }
  if (pathname === '/') pathname = '/index.html';

  /* ملفات قاعدة البيانات وملفات التشغيل لا تُقدَّم للتنقل */
  if (pathname === '/noor.db' || pathname.startsWith('/noor.db-') ||
      pathname === '/server.js' || pathname === '/package.json' ||
      pathname.startsWith('/backups/') || pathname === '/start.bat' || pathname === '/start.sh' ||
      pathname === '/README.md') {
    return notFound(res, 'غير موجود', headOnly);
  }

  const filePath = safeJoin(ROOT, pathname);
  if (!filePath) {
    res.writeHead(403, responseHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
    return res.end(headOnly ? undefined : 'Forbidden');
  }

  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      if (!path.extname(pathname)) return serveIndex(res, headOnly);
      return notFound(res, 'الملف غير موجود', headOnly);
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, responseHeaders({
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    }));
    if (headOnly) return res.end();
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => { try { res.destroy(); } catch (_) {} });
    stream.pipe(res);
  });
}

/* ===== الخادم ===== */
const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); }
  catch (_) { return sendJSON(res, 400, { error: 'مسار الطلب غير صالح' }); }
  if (!isAllowedRequestHost(req)) return sendJSON(res, 403, { error: 'المضيف غير مسموح' });
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch((e) => sendJSON(res, 500, { error: String((e && e.message) || e) }));
    return;
  }
  serveStatic(req, res, url);
});

server.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE') {
    console.error('✗ المنفذ ' + PORT + ' مستخدم بالفعل. أغلق النسخة الأخرى أو اضبط PORT.');
  } else {
    console.error('تعذر التشغيل:', (e && e.message) || e);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log('\n  نور المتكامل يعمل على: http://' + HOST + ':' + PORT + '/');
  console.log('  قاعدة البيانات: ' + DB_PATH + '\n');
});

function shutdown(signal, exitCode) {
  const code = Number.isInteger(exitCode) ? exitCode : 0;
  console.log('\n  جارٍ الإيقاف (' + signal + ')...');
  try { server.close(() => { try { db.close(); } catch (_) {} process.exit(code); }); }
  catch (_) { try { db.close(); } catch (_) {} process.exit(code); }
  const forceExit = setTimeout(() => process.exit(code), 800);
  if (typeof forceExit.unref === 'function') forceExit.unref();
}
process.on('SIGINT', () => shutdown('SIGINT', 0));
process.on('SIGTERM', () => shutdown('SIGTERM', 0));
process.on('uncaughtException', (e) => {
  console.error('خطأ غير متوقع — إيقاف آمن للخادم:', (e && e.stack) || e);
  shutdown('UNCAUGHT_EXCEPTION', 1);
});
