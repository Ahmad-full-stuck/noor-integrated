/* Noor authentication gate — encrypted cloud vault + local Node/file mode. */
(function () {
  'use strict';
  var state = { setup: false, busy: false, booted: false, local: false };
  var loaded = Object.create(null);
  var $ = function (id) { return document.getElementById(id); };
  var lock = $('noorLock'), form = $('lockForm'), msg = $('lockMsg');

  function localMode() {
    return location.protocol === 'file:' || location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1' || location.hostname === '::1';
  }
  function message(text, bad) {
    if (!msg) return;
    msg.textContent = text || ''; msg.hidden = !text;
    msg.classList.toggle('is-error', !!bad);
  }
  function busy(value, label) {
    state.busy = !!value;
    var button = $('lockSubmit');
    if (button) { button.disabled = state.busy; if (label) button.textContent = label; }
    if (form) form.setAttribute('aria-busy', state.busy ? 'true' : 'false');
  }
  function setMode(setup) {
    state.setup = !!setup;
    $('lockTitle').textContent = setup ? 'إنشاء خزنتك الجديدة' : 'مرحباً بعودتك';
    $('lockSub').textContent = setup
      ? 'أنشئ حسابك الأول لبدء مساحة التخطيط والعمل والمعرفة.'
      : 'أدخل بيانات حسابك لفتح خزنتك المشفّرة.';
    $('lockMode').textContent = 'اتصال آمن ومشفّر';
    $('lockPasswordLabel').textContent = setup ? 'كلمة مرور جديدة' : 'كلمة المرور';
    $('lockInput').autocomplete = setup ? 'new-password' : 'current-password';
    $('lockInput').placeholder = setup ? '14 محرفاً أو أكثر' : 'أدخل كلمة المرور';
    $('lockConfirmWrap').hidden = !setup;
    $('lockConfirm').required = setup;
    $('lockConfirm').value = '';
    $('lockSubmit').textContent = setup ? 'إنشاء الخزنة وبدء الاستخدام' : 'دخول آمن';
    $('lockHint').textContent = setup
      ? 'احتفظ بعبارة المرور الجديدة؛ فهي تحمي مفتاح تشفير بياناتك.'
      : 'يُفك مفتاح التشفير داخل جهازك ولا يُحفظ مكشوفاً.';
    $('lockInput').minLength = setup ? 14 : 1;
    document.title = setup ? 'إنشاء خزنة جديدة — نُور' : 'فتح الخزنة — نُور';
    message('', false);
  }
  function addPasswordToggle(id) {
    var input = $(id);
    if (!input || input.dataset.toggleInstalled === '1') return;
    var wrap = document.createElement('div'); wrap.className = 'noor-lock__input-wrap';
    input.parentNode.insertBefore(wrap, input); wrap.appendChild(input);
    var button = document.createElement('button'); button.type = 'button';
    button.className = 'noor-password-toggle'; button.textContent = 'إظهار';
    button.setAttribute('aria-label', 'إظهار كلمة المرور');
    button.addEventListener('click', function () {
      var show = input.type === 'password'; input.type = show ? 'text' : 'password';
      button.textContent = show ? 'إخفاء' : 'إظهار';
      button.setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
      input.focus();
    });
    wrap.appendChild(button); input.dataset.toggleInstalled = '1';
  }
  function loadScript(path) {
    if (loaded[path]) return loaded[path];
    loaded[path] = new Promise(function (resolve, reject) {
      var script = document.createElement('script'); script.src = path; script.async = false;
      script.onload = function () { resolve(true); };
      script.onerror = function () { delete loaded[path]; reject(new Error('تعذر تحميل مكوّن نور: ' + path)); };
      document.body.appendChild(script);
    });
    return loaded[path];
  }
  async function bootLocal() {
    if (state.booted) return true;
    state.local = true;
    global.NOOR_CLOUD_MODE = false;
    document.documentElement.classList.remove('noor-auth-required');
    document.body.classList.add('noor-unlocked', 'noor-local');
    if (lock) lock.hidden = true;
    await loadScript('js/store.js?v=27');
    await loadScript('js/app.js?v=34');
    global.NOOR_APP_READY = true;
    state.booted = true;
    return true;
  }
  async function bootCloud() {
    if (state.booted) return true;
    var sec = global.NoorSecurity;
    if (!sec || !sec.isUnlocked || !sec.isUnlocked()) throw new Error('لم يتم فتح مفتاح الخزنة داخل الجهاز.');
    global.NOOR_CLOUD_MODE = true;
    sec.installEphemeralStorage({ preserveLegacy: true });
    if (lock) lock.classList.add('noor-lock--out');
    await loadScript('js/store.js?v=27');
    if (!global.NoorStore) throw new Error('تعذر تحميل قاعدة بيانات نور.');
    await loadScript('js/cloud-sync.js?v=3');
    var loadedSnapshot = await global.NoorStore.ready;
    if (!loadedSnapshot && !(global.NoorStore.hasData && global.NoorStore.hasData())) {
      throw new Error('لم أتمكن من استعادة بيانات الخزنة. لم أفتح مساحة فارغة حتى لا تختلط ببياناتك.');
    }
    await loadScript('js/app.js?v=34');
    global.NOOR_APP_READY = true;
    state.booted = true;
    if (lock) { lock.classList.add('noor-lock--out'); lock.hidden = true; }
    document.documentElement.classList.remove('noor-auth-required');
    document.body.classList.add('noor-app-ready', 'noor-unlocked');
    var account = $('noor-account-control'); if (account) account.hidden = false;
    var email = $('noor-account-email'); if (email) email.textContent = sec.getEmail ? sec.getEmail() : '';
    return true;
  }
  async function requestJSON(url, options) {
    var response = await fetch(url, Object.assign({
      credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' }
    }, options || {}));
    var body = await response.json().catch(function () { return {}; });
    if (!response.ok || body.ok === false) {
      var error = new Error(body.error || 'تعذر إكمال الطلب.');
      error.status = response.status; error.code = body.code || ''; throw error;
    }
    return body;
  }
  function post(path, payload) {
    return requestJSON(path, { method: 'POST', body: JSON.stringify(payload || {}) });
  }
  async function setupAccount(email, password) {
    var sec = global.NoorSecurity;
    var prepared = await sec.prepareSetup(password);
    var result = await post('/api/auth/setup', {
      email: email, password: password, wrap_salt: prepared.wrap_salt, wrapped_key: prepared.wrapped_key
    });
    sec.activate(prepared.key, result.email, result.wrap_salt, result.wrapped_key, result.revision || 0, true);
    sec.setVaultMeta(result.email, result.wrap_salt, result.wrapped_key, result.revision || 0);
    sec.setOnline(true);
    global.NOOR_OFFLINE = false;
    try { await sec.rememberDeviceKey(); } catch (e) { console.warn('[Noor] trusted device key not stored', e); }
    await bootCloud();
  }
  async function loginOnline(email, password) {
    var sec = global.NoorSecurity;
    var result = await post('/api/auth/login', { email: email, password: password });
    await sec.unlockFromPassword(password, {
      email: result.email, wrap_salt: result.wrap_salt,
      wrapped_key: result.wrapped_key, revision: result.revision || 0
    }, true);
    sec.setVaultMeta(result.email, result.wrap_salt, result.wrapped_key, result.revision || 0);
    sec.setOnline(true); global.NOOR_OFFLINE = false;
    try { await sec.rememberDeviceKey(); } catch (e) { console.warn('[Noor] trusted device key not stored', e); }
    await bootCloud();
  }
  async function unlockTrusted(meta, online) {
    if (!meta || !meta.email) return false;
    var sec = global.NoorSecurity;
    var ok = await sec.restoreTrustedUnlock(meta, !!online);
    if (!ok) return false;
    sec.setOnline(!!online);
    if (!online) {
      var cached = await sec.readEncryptedCache();
      if (!cached || cached.format !== 'noor-secure-v1') return false;
    }
    await bootCloud();
    return true;
  }
  async function loginOffline(email, password) {
    var meta = global.NoorSecurity.getVaultMeta();
    if (!meta || String(meta.email || '').toLowerCase() !== email) {
      throw new Error('لا توجد خزنة لهذا الحساب محفوظة على هذا الجهاز.');
    }
    await global.NoorSecurity.unlockFromPassword(password, meta, false);
    var cached = await global.NoorSecurity.readEncryptedCache();
    if (!cached || cached.format !== 'noor-secure-v1') throw new Error('لا توجد نسخة مشفّرة صالحة على هذا الجهاز؛ اتصل بالإنترنت لفتح الخزنة.');
    global.NoorSecurity.setOnline(false); global.NOOR_OFFLINE = true;
    await bootCloud();
  }
  async function statusCheck() {
    try {
      var status = await requestJSON('/api/auth/status', { method: 'GET', headers: {} });
      if (status.setup_required) { setMode(true); return; }
      if (status.authenticated) {
        var meta = global.NoorSecurity.getVaultMeta();
        if (meta && String(meta.email || '').toLowerCase() === String(status.email || '').toLowerCase()) {
          try { if (await unlockTrusted(meta, true)) return; } catch (_) {}
        }
      }
      setMode(false);
      if (status.email && $('lockEmail') && !$('lockEmail').value) $('lockEmail').value = status.email;
    } catch (error) {
      var meta = global.NoorSecurity.getVaultMeta();
      if (meta && meta.email) {
        try { if (await unlockTrusted(meta, false)) return; } catch (_) {}
      }
      setMode(false);
      $('lockMode').textContent = 'الخادم غير متاح';
      message('تعذر التحقق من الخادم. تحقق من الاتصال ثم أعد المحاولة.', true);
    }
  }
  async function submitForm(event) {
    event.preventDefault();
    if (state.busy) return;
    var email = String($('lockEmail').value || '').trim().toLowerCase();
    var password = String($('lockInput').value || '');
    var confirmation = String($('lockConfirm').value || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      message('اكتب بريداً إلكترونياً صحيحاً.', true); $('lockEmail').focus(); return;
    }
    if (state.setup && password.length < 14) {
      message('اجعل كلمة المرور 14 محرفاً على الأقل.', true); $('lockInput').focus(); return;
    }
    if (!password.trim() || password.length > 128) { message('تحقق من كلمة المرور المدخلة.', true); return; }
    if (state.setup && password !== confirmation) {
      message('تأكيد كلمة المرور غير مطابق.', true); $('lockConfirm').focus(); return;
    }
    busy(true, state.setup ? 'جارٍ إنشاء الخزنة…' : 'جارٍ فتح الخزنة…');
    try {
      if (state.setup) await setupAccount(email, password);
      else {
        try { await loginOnline(email, password); }
        catch (error) {
          if (!error.status || error.status >= 500) await loginOffline(email, password);
          else throw error;
        }
      }
    } catch (error) {
      console.error('[Noor] authentication failed:', error);
      message(error.message || 'تعذر إكمال العملية. أعد المحاولة.', true);
      busy(false, state.setup ? 'إنشاء الخزنة وبدء الاستخدام' : 'دخول آمن');
      return;
    }
    busy(false, 'تم فتح الخزنة');
  }
  function wireAccountActions() {
    var button = $('noor-account-button'), menu = $('noor-account-menu');
    if (button && menu) {
      button.addEventListener('click', function (event) { event.stopPropagation(); menu.hidden = !menu.hidden; });
      document.addEventListener('click', function (event) { if (!menu.contains(event.target) && event.target !== button) menu.hidden = true; });
    }
    var logout = $('noor-logout');
    if (logout) logout.addEventListener('click', async function () {
      if (!global.confirm('هل تريد قفل الخزنة وتسجيل الخروج؟')) return;
      try { await post('/api/auth/logout', {}); } catch (_) {}
      try { await global.NoorSecurity.forgetDeviceKey(); } catch (_) {}
      global.location.reload();
    });
    var change = $('noor-change-password'), dialog = $('noor-security-dialog');
    if (change && dialog) change.addEventListener('click', function () { if (menu) menu.hidden = true; dialog.showModal(); });
    var close = $('noor-password-close');
    if (close && dialog) close.addEventListener('click', function () { dialog.close(); });
    var passwordForm = $('noor-password-form');
    if (passwordForm) passwordForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      var current = $('noor-current-password').value;
      var next = $('noor-new-password').value;
      var repeated = $('noor-confirm-password').value;
      var status = $('noor-password-status'), submit = $('noor-password-submit');
      if (next.length < 14) { status.textContent = 'كلمة المرور الجديدة يجب ألا تقل عن 14 محرفاً.'; status.classList.add('error'); return; }
      if (next !== repeated) { status.textContent = 'تأكيد كلمة المرور غير مطابق.'; status.classList.add('error'); return; }
      submit.disabled = true; status.classList.remove('error'); status.textContent = 'جارٍ تحديث الحماية…';
      try {
        await global.NoorSecurity.changePassword(current, next);
        try { await global.NoorSecurity.rememberDeviceKey(); } catch (_) {}
        status.textContent = 'تم تحديث كلمة المرور بنجاح.'; passwordForm.reset();
      } catch (error) {
        status.textContent = error.message || 'تعذر تغيير كلمة المرور.'; status.classList.add('error');
      } finally { submit.disabled = false; }
    });
  }
  function start() {
    if (localMode()) { bootLocal().catch(function (e) { message(e.message, true); }); return; }
    global.NOOR_CLOUD_MODE = true;
    global.NoorSecurity.installEphemeralStorage({ preserveLegacy: true });
    document.documentElement.classList.add('noor-auth-required');
    addPasswordToggle('lockInput'); addPasswordToggle('lockConfirm');
    if (form) form.addEventListener('submit', submitForm);
    wireAccountActions(); statusCheck();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
