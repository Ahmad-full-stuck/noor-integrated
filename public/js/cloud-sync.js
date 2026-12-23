/* Noor encrypted cloud sync bridge for the modern integrated store. */
(function (global) {
  'use strict';
  var security = global.NoorSecurity;
  var store = global.NoorStore;
  var state = {
    pushing: false, pendingPush: false, applyingRemote: false, reconciling: false,
    conflict: false, conflictServerRevision: 0, remoteSnapshot: null,
    retryTimer: null, pushTimer: null, ok: false, lastError: '',
    pageClosing: false, pagehideSnapshotPromise: null
  };

  function status() {
    return {
      ok: state.ok, pushing: state.pushing,
      pending: !!(state.pushing || state.pendingPush || state.pushTimer),
      conflict: state.conflict, online: security.isOnline(), error: state.lastError
    };
  }
  function notify() {
    if (store.sync && store.sync.listeners) store.sync.listeners.slice().forEach(function (fn) {
      try { fn(state.ok); } catch (_) {}
    });
  }
  function paint(label, ok) {
    var dot = document.getElementById('statusDot');
    if (dot) { dot.classList.toggle('connected', !!ok); dot.classList.toggle('warn', !ok); dot.title = label || ''; }
    state.ok = !!ok; notify();
    if (global.updateNoorCloudStatus) global.updateNoorCloudStatus(label, ok ? 'ok' : 'warn');
  }
  function markDirty() { try { localStorage.setItem('noor_dirty', '1'); } catch (_) {} }
  function clearDirty() { try { localStorage.removeItem('noor_dirty'); } catch (_) {} }
  function isValidSnapshot(s) {
    return !!(s && s.format === 'noor-secure-v1' && s.data &&
      s.data.app === 'noor' && s.data.data && s.data.data.settings);
  }
  function openConflict() {
    var dialog = document.getElementById('noor-conflict-dialog');
    if (dialog && !dialog.open) { try { dialog.showModal(); } catch (_) { dialog.setAttribute('open', ''); } }
  }
  function closeConflict() {
    var dialog = document.getElementById('noor-conflict-dialog');
    if (dialog && dialog.open) dialog.close();
  }
  async function readRemote() {
    var infoResponse = await fetch('/api/sync/info', {
      cache: 'no-store', credentials: 'same-origin', headers: { 'X-Noor-Client': '1' }
    });
    if (!infoResponse.ok) {
      var e = new Error(infoResponse.status === 401 ? 'انتهت جلسة الدخول. افتح الخزنة مجدداً.' : 'تعذر قراءة حالة المزامنة.');
      e.status = infoResponse.status; throw e;
    }
    var info = await infoResponse.json();
    if (!info || !info.exists) return { info: info || {}, envelope: null, snapshot: null, revision: Number(info && info.revision || 0) };
    var response = await fetch('/api/sync', {
      cache: 'no-store', credentials: 'same-origin', headers: { 'X-Noor-Client': '1' }
    });
    if (!response.ok) throw new Error('تعذر تحميل النسخة المشفّرة من الخادم.');
    var envelope = await response.json();
    var snapshot = await security.decryptPayload(envelope);
    if (!isValidSnapshot(snapshot)) throw new Error('بنية النسخة المشفّرة غير معروفة؛ لم يتم تعديل أي بيانات.');
    return {
      info: info, envelope: envelope, snapshot: snapshot,
      revision: Number(response.headers.get('X-Noor-Revision') || info.revision || 0)
    };
  }
  async function applySnapshot(snapshot, envelope, revision, pending) {
    state.applyingRemote = true;
    try {
      store.restore(snapshot.data);
      security.restoreVolatile(snapshot.client_state || {});
      security.setRevision(Number(revision || 0));
      if (envelope) security.rememberEncrypted(envelope, Number(revision || 0), !!pending);
      if (!pending) clearDirty();
    } finally {
      state.applyingRemote = false;
    }
  }
  async function cacheCurrentAsPending() {
    var encrypted = await security.makeSyncEnvelope();
    security.rememberEncrypted(encrypted, security.getRevision(), true);
    markDirty();
    return encrypted;
  }
  async function reconcile() {
    if (state.reconciling) return false;
    state.reconciling = true;
    try {
      if (!security.isOnline()) {
        var offline = await security.readEncryptedCache();
        if (offline && isValidSnapshot(offline)) {
          await applySnapshot(offline, null, security.getRevision(), true);
          paint('العمل دون اتصال — النسخة المحلية مشفّرة', false);
          return true;
        }
        if (store.hasData && store.hasData()) {
          await cacheCurrentAsPending();
          paint('دون اتصال — حُفظت بيانات الجهاز مشفّرة', false);
          return true;
        }
        paint('الخادم غير متاح — لم تُحمّل البيانات', false);
        return false;
      }

      var remote = await readRemote();
      if (!remote.snapshot) {
        var cachedNew = await security.readEncryptedCache();
        if (cachedNew && isValidSnapshot(cachedNew)) {
          await applySnapshot(cachedNew, null, remote.revision, true);
        } else if (store.hasData && store.hasData()) {
          await cacheCurrentAsPending();
        }
        security.setRevision(remote.revision);
        paint('الخزنة جاهزة — جارٍ حفظ النسخة الأولى', false);
        await pushNow();
        return true;
      }

      var cacheInfo = security.getEncryptedCacheInfo();
      if (cacheInfo && cacheInfo.pending) {
        var cached = await security.readEncryptedCache();
        if (cached && isValidSnapshot(cached)) {
          security.backupEncryptedCache();
          await applySnapshot(cached, null, Number(cacheInfo.revision || 0), true);
          if (Number(cacheInfo.revision || 0) !== remote.revision) {
            state.conflict = true;
            state.conflictServerRevision = remote.revision;
            state.remoteSnapshot = remote;
            paint('تعارض مزامنة — النسختان محفوظتان', false);
            openConflict();
            return true;
          }
          security.setRevision(remote.revision);
          await pushNow();
          return true;
        }
      }

      if (store.hasData && store.hasData()) {
        /* لا نختار بين نسخة محلية غير مشفرة ونسخة خادم بصمت. نحفظ المحلية مشفرة ونطلب قراراً صريحاً. */
        var localTimestamp = String((store.dump().data || {}).updated_at || '');
        var remoteTimestamp = String(remote.snapshot.data.data.updated_at || '');
        await cacheCurrentAsPending();
        state.conflict = true;
        state.conflictServerRevision = remote.revision;
        state.remoteSnapshot = remote;
        paint('مراجعة النسخ مطلوبة — بيانات الجهاز محفوظة', false);
        openConflict();
        return true;
      }

      var wasLegacy = Number(remote.snapshot.data.version || 0) < 3;
      await applySnapshot(remote.snapshot, remote.envelope, remote.revision, false);
      paint('مزامنة مشفّرة ومكتملة', true);
      if (wasLegacy) {
        /* لا تتم ترقية الخزنة إلا بعد حفظ نسخة D1 احتياطية مستقلة. */
        markDirty();
        await pushNow();
      }
      return true;
    } catch (error) {
      state.lastError = error && error.message ? error.message : 'تعذرت المزامنة الآمنة.';
      if (error && error.status === 401) {
        security.setOnline(false);
        paint('انتهت الجلسة — سجّل الدخول مجدداً', false);
      } else {
        security.setOnline(false);
        paint('تعذرت المزامنة — بيانات الجهاز لم تُحذف', false);
        scheduleRetry();
      }
      console.error('[Noor] encrypted sync reconcile failed:', error);
      return false;
    } finally {
      state.reconciling = false;
    }
  }
  async function pushNow() {
    if (!security.isUnlocked() || state.applyingRemote || state.conflict || state.pageClosing) return false;
    if (!security.isOnline()) {
      try { await cacheCurrentAsPending(); paint('دون اتصال — نسخة مشفّرة محفوظة على الجهاز', false); } catch (_) {}
      return false;
    }
    if (state.pushing) { state.pendingPush = true; return false; }
    state.pushing = true; markDirty();
    try {
      var expected = Number(security.getRevision() || 0);
      var encrypted = await security.makeSyncEnvelope();
      var response = await fetch('/api/sync', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Noor-Sync': '1', 'If-Match': String(expected) },
        body: JSON.stringify(encrypted)
      });
      var result = await response.json().catch(function () { return {}; });
      if (response.ok && result.ok) {
        var revision = Number(result.revision || expected + 1);
        security.setRevision(revision);
        if (state.pagehideSnapshotPromise) {
          /* احتفظ بأحدث حالة محلية التُقطت أثناء الإغلاق، ولا تستبدلها بالحمولة الأقدم قيد الإرسال. */
          var latestOnClose = await state.pagehideSnapshotPromise;
          if (latestOnClose) {
            security.rememberEncrypted(latestOnClose, revision, true);
          } else {
            /* فشل إنشاء لقطة الإغلاق لا يبرر إعلان النسخة القديمة كمحفوظة. */
            security.rememberEncrypted(encrypted, revision, true);
          }
          markDirty();
          state.pagehideSnapshotPromise = null;
        } else {
          security.rememberEncrypted(encrypted, revision, false);
          clearDirty();
        }
        security.setOnline(true); state.lastError = '';
        paint('مزامنة مشفّرة ومكتملة', true);
        return true;
      }
      if (response.status === 409 || result.code === 'revision_conflict') {
        var conflictEnvelope = state.pagehideSnapshotPromise
          ? await state.pagehideSnapshotPromise : encrypted;
        security.rememberEncrypted(conflictEnvelope || encrypted, expected, true);
        if (state.pagehideSnapshotPromise) state.pagehideSnapshotPromise = null;
        security.backupEncryptedCache();
        state.conflict = true;
        state.remoteSnapshot = await readRemote().catch(function () { return null; });
        state.conflictServerRevision = state.remoteSnapshot ? state.remoteSnapshot.revision : Number(result.revision || 0);
        paint('تعارض مزامنة — لم تُستبدل أي نسخة', false);
        openConflict(); return false;
      }
      if (response.status === 401) {
        security.setOnline(false);
        var authError = new Error('انتهت الجلسة. سجّل الدخول مجدداً.'); authError.status = 401; throw authError;
      }
      throw new Error(result.error || 'تعذر حفظ النسخة المشفّرة.');
    } catch (error) {
      state.lastError = error.message || 'تعذر الاتصال بالخادم';
      if (error.status !== 401) {
        security.setOnline(false);
        try {
          if (state.pagehideSnapshotPromise) await state.pagehideSnapshotPromise;
          else await cacheCurrentAsPending();
        } catch (_) {}
        paint('تعذر الاتصال — النسخة المشفّرة محفوظة محلياً', false);
        scheduleRetry();
      } else paint('انتهت الجلسة — سجّل الدخول مجدداً', false);
      return false;
    } finally {
      state.pushing = false;
      if (state.pendingPush && !state.conflict) { state.pendingPush = false; queuePush(); }
    }
  }
  function queuePush() {
    if (state.applyingRemote || state.conflict || state.pageClosing || !security.isUnlocked()) return;
    if (state.pushTimer) clearTimeout(state.pushTimer);
    state.pushTimer = setTimeout(function () {
      state.pushTimer = null;
      if (security.isOnline()) pushNow();
      else cacheCurrentAsPending().then(function () { paint('دون اتصال — نسخة مشفّرة محفوظة على الجهاز', false); }).catch(function () {});
    }, 260);
  }
  function scheduleRetry() {
    if (state.retryTimer || !security.isUnlocked()) return;
    state.retryTimer = setTimeout(function () {
      state.retryTimer = null;
      if (state.conflict) return;
      security.setOnline(true);
      reconcile();
    }, 5000);
  }
  async function resolveConflict(choice) {
    if (!state.conflict) return false;
    if (choice === 'server') {
      var remote = state.remoteSnapshot || await readRemote();
      if (!remote || !remote.snapshot) throw new Error('تعذر قراءة نسخة الخادم.');
      var legacy = Number(remote.snapshot.data.version || 0) < 3;
      await applySnapshot(remote.snapshot, remote.envelope, remote.revision, false);
      state.conflict = false; state.remoteSnapshot = null; state.conflictServerRevision = 0;
      security.setOnline(true); clearDirty(); closeConflict();
      paint('تم اعتماد نسخة الخادم', true);
      if (legacy) { markDirty(); return await pushNow(); }
      return true;
    }
    if (choice === 'local') {
      if (!state.remoteSnapshot) state.remoteSnapshot = await readRemote();
      security.setRevision(Number(state.conflictServerRevision || state.remoteSnapshot.revision || 0));
      state.conflict = false; state.remoteSnapshot = null; closeConflict();
      return await pushNow();
    }
    if (choice === 'download') {
      security.backupEncryptedCache();
      var raw = localStorage.getItem('noor_encrypted_conflict_v1') || localStorage.getItem('noor_encrypted_cache_v1');
      if (!raw) throw new Error('لا توجد نسخة مشفّرة للتنزيل.');
      var url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
      var a = document.createElement('a'); a.href = url; a.download = 'noor-encrypted-device-backup.json'; a.click();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      return true;
    }
    return false;
  }
  function install() {
    global.NoorPersistHook = queuePush;
    global.addEventListener('online', function () {
      if (state.conflict) return;
      security.setOnline(true); reconcile();
    });
    global.addEventListener('pagehide', function () {
      state.pageClosing = true;
      var hadQueuedWrite = !!state.pushTimer;
      if (state.pushTimer) { clearTimeout(state.pushTimer); state.pushTimer = null; }
      var dirty = false;
      try { dirty = localStorage.getItem('noor_dirty') === '1'; } catch (_) {}
      if (!state.conflict && security.isUnlocked() && (hadQueuedWrite || state.pendingPush || dirty)) {
        /* لا نرسل keepalive منافساً عند الإغلاق؛ خزن النسخة المحلية مشفّرة ثم سوِّها عند الفتح التالي. */
        state.pagehideSnapshotPromise = cacheCurrentAsPending().catch(function () { return null; });
      }
    });
    global.addEventListener('pageshow', function () {
      if (!state.pageClosing) return;
      state.pageClosing = false;
      if (state.pushing && state.pagehideSnapshotPromise) {
        state.pendingPush = true;
        return;
      }
      var pendingAtClose = state.pagehideSnapshotPromise;
      state.pagehideSnapshotPromise = null;
      if (pendingAtClose && !state.conflict) {
        pendingAtClose.then(function () { return reconcile(); }).catch(function () {});
      }
    });
    var local = document.getElementById('noor-conflict-local');
    var server = document.getElementById('noor-conflict-server');
    var download = document.getElementById('noor-conflict-download');
    if (local) local.addEventListener('click', function () { resolveConflict('local').catch(function (e) { console.error(e); }); });
    if (server) server.addEventListener('click', function () { resolveConflict('server').catch(function (e) { console.error(e); }); });
    if (download) download.addEventListener('click', function () { resolveConflict('download').catch(function (e) { console.error(e); }); });
  }

  install();
  global.NoorCloudSync = { reconcile: reconcile, pushNow: pushNow, queuePush: queuePush, resolveConflict: resolveConflict, status: status };
  store.sync = {
    now: pushNow,
    onChange: function (fn) {
      if (typeof fn === 'function') { store.sync.listeners.push(fn); try { fn(state.ok); } catch (_) {} }
    },
    listeners: [],
    status: status
  };
  store.ready = reconcile();
})(window);
