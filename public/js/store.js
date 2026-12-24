/* نور المتكامل — طبقة البيانات
   المصدر الدائم: قاعدة SQLite على الخادم (/api/sync) عبر جسر تلقائي.
   النسخة المحلية (localStorage) تعمل كنسخة فورية ودعم دون اتصال.
   كل الوظائف متزامنة، آمنة، ولا تعتمد على أي مكتبة خارجية. */
(function (global) {
  'use strict';

  var KEY = 'noor_integrated_v1';
  var WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  var MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

  var DEFAULTS = {
    daily_threshold: 50,
    reward_threshold: 80,
    daily_target_min: 180,
    weekly_target_min: 1200,
    pomodoro_min: 25,
    short_break_min: 5,
    long_break_min: 15,
    alarm_min: 1,
    cycles_per_long: 4,
    focus_min: 25,
    session_90_min: 90,
    timer_mode: 'pomodoro',
    rest_day: 6,
    barrier_limit: 5,
    barrier_cycle: 3,
    parallel_projects: 0,
    cycle_start: todayStr(),
    plan_start: todayStr()
  };

  function pad(n) { return String(n).padStart(2, '0'); }
  function padYear(n) { return String(n).padStart(4, '0'); }
  function todayStr(d) {
    var x = d || new Date();
    return padYear(x.getFullYear()) + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
  }
  function parseDay(s) {
    var p = String(s || '').split('-').map(Number);
    /* Date.UTC remaps years 0–99 to 1900–1999; setUTCFullYear preserves the literal year. */
    var date = new Date(0);
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCFullYear(p[0], (p[1] || 1) - 1, p[2] || 1);
    return date.getTime();
  }
  function addDays(s, n) {
    var d = new Date(parseDay(s) + n * 86400000);
    return padYear(d.getUTCFullYear()) + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function dayDiff(a, b) { return Math.round((parseDay(b) - parseDay(a)) / 86400000); }
  function validDateString(value) {
    var text = String(value || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
    var parts = text.split('-').map(Number);
    var date = new Date(0);
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCFullYear(parts[0], parts[1] - 1, parts[2]);
    return date.getUTCFullYear() === parts[0] &&
      date.getUTCMonth() === parts[1] - 1 && date.getUTCDate() === parts[2];
  }
  var MAX_GOAL_DURATION_DAYS = 36525;
  function checkedGoalDuration(value) {
    var rawDays = Number(value);
    if (!Number.isFinite(rawDays) || !Number.isInteger(rawDays)) throw new Error('مدة الهدف يجب أن تكون عدداً صحيحاً من الأيام');
    var days = rawDays;
    if (days < 1 || days > MAX_GOAL_DURATION_DAYS) {
      throw new Error('مدة الهدف يجب أن تكون بين يوم واحد و100 سنة');
    }
    return days;
  }
  function validateGoalRange(start, end) {
    if (!validDateString(start) || !validDateString(end) || end < start) {
      throw new Error('تحقق من تاريخ البداية والنهاية');
    }
    return checkedGoalDuration(dayDiff(start, end) + 1);
  }
  function isCycleDay(start, date, cycle) {
    cycle = Math.max(1, num(cycle, 3));
    var e = Math.max(0, dayDiff(start || date, date));
    return e > 0 && e % cycle === (cycle - 1);
  }
  function weekdayOf(s) { return new Date(parseDay(s)).getUTCDay(); }
  function weekStart(s) { return addDays(s, -((weekdayOf(s) + 6) % 7)); }
  function monthEnd(s) {
    if (!validDateString(String(s || ''))) throw new Error('تاريخ الشهر غير صالح');
    var parts = String(s).split('-').map(Number);
    var date = new Date(0);
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCFullYear(parts[0], parts[1], 0);
    return padYear(date.getUTCFullYear()) + '-' + pad(date.getUTCMonth() + 1) + '-' + pad(date.getUTCDate());
  }
  function fmtDateAr(s) {
    if (!validDateString(String(s || ''))) return '';
    var p = String(s).split('-').map(Number);
    var date = new Date(parseDay(s));
    return WEEKDAYS[date.getUTCDay()] + ' ' + p[2] + ' ' + MONTHS[p[1] - 1] + ' ' + padYear(p[0]);
  }
  function num(v, d) { var n = Number(v); return Number.isFinite(n) ? n : d; }
  function uid() { return Date.now() + '-' + Math.random().toString(36).slice(2, 8); }
  function now() { return new Date().toISOString(); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function fresh() {
    return {
      version: 1,
      settings: clone(DEFAULTS),
      tasks: [],          // {id,date,title,desc,project_id,done,carried,source,src_id,host_id,sort,subs,created_at,archived_at}
      projects: [],       // {id,name,type,goal_id,notes,color,active,study,sort,created_at,archived_at}
      project_tasks: [],  // {id,project_id,title,desc,days,times,done_count,mode,sort}
      values: [],         // {id,name,notes,created_at}
      goals: [],          // {id,value_id,title,why,measure,week,duration,weeks,created_at,archived_at}
      habits: [],         // {id,title,days,sort,archived_at}
      habit_occ: [],      // {id,habit_id,date,done}
      barrier_hosts: [],  // {id,title,used_at}
      barrier_tasks: [],  // {id,host_id,category,title,reminder,cycle,days,sort,used_at}
      sessions: [],       // {id,date,mode,minutes,planned,project_id,task_id,title,completed}
      desires: [],        // {id,text,week_start,target_pct,challenge_id,archived_at}
      challenges: [],     // {id,title,task_title,days,start,end,done_at,created_at,archived_at}
      experiences: [],    // {id,title,body,category,goal_id,tags,created_at,archived_at}
      goal_evals: [],     // {id,goal_id,date,score,notes,created_at}
      rest_tasks: [       // {id,title,sort,archived_at}
        { id: 'rest-1', title: 'قراءة قصيرة', sort: 1, archived_at: null },
        { id: 'rest-2', title: 'كتابة يوميات موجزة', sort: 2, archived_at: null },
        { id: 'rest-3', title: 'ترتيب مكان العمل', sort: 3, archived_at: null }
      ],
      snapshots: [],      // {id,date,stats,created_at} — سجل تاريخي لا يُحذف
      journal: [],        // {id,date,space,type,title,body,mood,tags,created_at}
      library: [],        // {id,title,kind,tags,notes,link,project_ids,created_at}
      captures: [],       // {id,date,text,converted,converted_to,created_at}
      updated_at: now()
    };
  }

  var db = fresh();

  function validateSubtaskRows(value, depth) {
    depth = depth || 0;
    if (depth > 8) return false;
    var rows;
    if (typeof value === 'string') {
      var rawText = value.trim();
      if (!rawText) return true;
      if (rawText.length > 100000) return false;
      if (rawText.charAt(0) === '[') {
        try {
          rows = JSON.parse(rawText);
          if (!Array.isArray(rows)) return false;
        } catch (_) { return false; }
      } else {
        rows = rawText.split(/\r?\n/).filter(function (line) { return !!line.trim(); });
      }
    } else if (Array.isArray(value)) {
      rows = value;
    } else {
      return false;
    }
    if (rows.length > 200) return false;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (typeof row === 'string') {
        if (row.length > 2000) return false;
        continue;
      }
      if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
      if (row.children !== undefined && !validateSubtaskRows(row.children, depth + 1)) return false;
      if (row.subtasks !== undefined && !validateSubtaskRows(row.subtasks, depth + 1)) return false;
      if (row.sources !== undefined) {
        if (!Array.isArray(row.sources) || row.sources.length > 50) return false;
        if (row.sources.some(function (source) {
          return !source || typeof source !== 'object' || Array.isArray(source);
        })) return false;
      }
    }
    return true;
  }

  function validateIntegratedData(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('بيانات النسخة غير صالحة.');
    }
    if (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)) {
      throw new Error('إعدادات النسخة غير صالحة.');
    }
    /* Reuse the same bounds as the settings screen. Empty legacy dates are
       left for backfill; non-empty invalid dates and out-of-range values fail. */
    var settingsToValidate = Object.assign({}, data.settings);
    /* Older builds used 99 to mean "no weekly rest day"; the current canonical value is 7. */
    if (Number(settingsToValidate.rest_day) === 99) settingsToValidate.rest_day = 7;
    ['plan_start', 'cycle_start'].forEach(function (key) {
      if (settingsToValidate[key] === '' || settingsToValidate[key] == null) delete settingsToValidate[key];
    });
    var normalizedSettings = validateSettingsPatch(settingsToValidate);
    data.settings = Object.assign({}, data.settings, normalizedSettings);

    var defaults = fresh();
    Object.keys(defaults).forEach(function (key) {
      if (key === 'settings' || !Array.isArray(defaults[key]) || data[key] === undefined) return;
      if (!Array.isArray(data[key])) throw new Error('نوع مجموعة البيانات غير صالح: ' + key);
      data[key].forEach(function (item) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          throw new Error('يوجد سجل غير صالح داخل مجموعة البيانات: ' + key);
        }
      });
    });

    (Array.isArray(data.tasks) ? data.tasks : []).forEach(function (task) {
      if (task.subs !== undefined && !Array.isArray(task.subs)) {
        throw new Error('قائمة الخطوات الفرعية لمهمة غير صالحة.');
      }
      if (task.subs !== undefined && !validateSubtaskRows(task.subs, 0)) {
        throw new Error('شجرة الخطوات الفرعية تحتوي بنية أو عمقاً غير صالح.');
      }
    });
    (Array.isArray(data.project_tasks) ? data.project_tasks : []).forEach(function (task) {
      if (task.subtasks !== undefined && !Array.isArray(task.subtasks)) {
        throw new Error('قائمة خطوات مهمة المشروع غير صالحة.');
      }
      if (task.subtasks !== undefined && !validateSubtaskRows(task.subtasks, 0)) {
        throw new Error('شجرة خطوات مهمة المشروع تحتوي بنية أو عمقاً غير صالح.');
      }
      if (task.sources !== undefined) {
        try { normalizeProjectTaskSources(task.sources); }
        catch (_) { throw new Error('مصادر مهمة المشروع غير صالحة.'); }
      }
    });
    (Array.isArray(data.projects) ? data.projects : []).forEach(function (project) {
      if (project.study !== undefined && !Array.isArray(project.study)) {
        throw new Error('قائمة الدراسة داخل مشروع غير صالحة.');
      }
      (project.study || []).forEach(function (subject) {
        if (!subject || typeof subject !== 'object' || Array.isArray(subject)) {
          throw new Error('مادة دراسية داخل المشروع غير صالحة.');
        }
        if (subject.tasks !== undefined && (!Array.isArray(subject.tasks) || subject.tasks.length > 500)) {
          throw new Error('مهام المادة الدراسية غير صالحة.');
        }
        if (subject.library_ids !== undefined && !Array.isArray(subject.library_ids)) {
          throw new Error('مصادر المادة الدراسية غير صالحة.');
        }
      });
    });
  }

  function replaceDatabase(next, shouldBackfill) {
    validateIntegratedData(next);
    var previous = db;
    db = next;
    try {
      if (shouldBackfill) backfill();
    } catch (error) {
      db = previous;
      throw error;
    }
  }

  function backfill() {
    var f = fresh();
    var hadSavedPlanStart = !!(db.settings && db.settings.plan_start);
    Object.keys(f).forEach(function (k) { if (db[k] === undefined) db[k] = f[k]; });
    Object.keys(DEFAULTS).forEach(function (k) { if (db.settings[k] === undefined) db.settings[k] = DEFAULTS[k]; });
    if (Number(db.settings.rest_day) === 99) db.settings.rest_day = 7;
    db.projects.forEach(function (p) {
      p.study = p.study || [];
      if (!p.start_date) p.start_date = String(p.created_at || todayStr()).slice(0, 10);
    });
    db.tasks.forEach(function (t) {
      t.subs = t.subs || [];
      if (t.source === 'project' && num(t.need, 1) > 1) {
        t.done_count = num(t.done_count, 0) || (t.done ? 1 : 0);
        t.need = 1;
        t.done = num(t.done_count, 0) >= 1 ? 1 : 0;
      }
    });
    var legacyDates = db.tasks.map(function (t) { return t.date; })
      .concat(db.journal.map(function (j) { return j.date; }))
      .concat(db.captures.map(function (c) { return c.date; }))
      .filter(function (d) { return String(d || '').length === 10; }).sort();
    if (!hadSavedPlanStart) db.settings.plan_start = legacyDates[0] || todayStr();
    db.goals.forEach(function (g, index) {
      if (!validDateString(g.start_date)) g.start_date = addDays(db.settings.plan_start, (Math.max(1, num(g.week, 1)) - 1) * 7);
      if (!validDateString(g.end_date) || g.end_date < g.start_date) {
        g.end_date = addDays(g.start_date, Math.max(1, num(g.weeks, 1)) * 7 - 1);
      }
      g.duration_days = Math.max(1, dayDiff(g.start_date, g.end_date) + 1);
      /* Existing goals stay in manual-range mode so their saved dates never move on migration. */
      if (g.schedule_mode !== 'duration' && g.schedule_mode !== 'range') g.schedule_mode = 'range';
      if (!Number.isFinite(Number(g.sort))) g.sort = (index + 1) * 100;
    });
    db.library.forEach(function (l) { if (l.archived_at === undefined) l.archived_at = null; });
    db.journal.forEach(function (j) { if (j.archived_at === undefined) j.archived_at = null; });
    db.captures.forEach(function (c) { if (c.converted_to === undefined) c.converted_to = ''; });
    db.barrier_hosts.forEach(function (h) { if (h.used_at === undefined) h.used_at = null; });
  }
  function load() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(KEY);
      if (raw) {
        var d = JSON.parse(raw);
        if (d && d.settings) { db = d; backfill(); }
      }
    } catch (e) { db = fresh(); }
  }

  var localSaveState = { ok: true, error: '' };
  function persistLocal() {
    try {
      if (!global.localStorage) throw new Error('localStorage unavailable');
      global.localStorage.setItem(KEY, JSON.stringify(db));
      localSaveState.ok = true;
      localSaveState.error = '';
      return true;
    } catch (e) {
      localSaveState.ok = false;
      localSaveState.error = String((e && e.message) || e || 'storage unavailable');
      return false;
    }
  }

  function save() {
    db.updated_at = now();
    persistLocal();
    schedulePush();
  }

  load();

  /* ===== الجسر مع قاعدة البيانات (SQLite عبر الخادم) =====
     - عند الفتح: يجلب أحدث لقطة من قاعدة البيانات إن وُجدت.
     - بعد كل تعديل: يدفع اللقطة كاملة إلى /api/sync (بترويسة X-Noor-Sync).
     - إذا تعذر الاتصال: تبقى النسخة المحلية وتُرسل تلقائياً عند العودة. */
  var syncState = {
    ok: false, saved_at: null, revision: 0, conflict: false, conflict_revision: null,
    pushing: null, pending: false, timer: null, listeners: []
  };

  function apiAvailable() {
    if (global.NOOR_CLOUD_MODE) return false;
    return typeof global.fetch === 'function' && global.location && /^https?:$/.test(global.location.protocol || '');
  }
  function hasUserData() {
    var keys = ['projects','project_tasks','values','goals','goal_evals','habits','barrier_hosts',
      'barrier_tasks','sessions','desires','challenges','experiences','journal','library','captures'];
    for (var i = 0; i < keys.length; i++) if ((db[keys[i]] || []).length) return true;
    return db.tasks.some(function (t) { return (t.source || 'manual') === 'manual'; });
  }
  function notifySync() {
    syncState.listeners.forEach(function (fn) { try { fn(syncState.ok); } catch (e) {} });
  }
  function onSyncChange(fn) {
    if (typeof fn !== 'function') return;
    syncState.listeners.push(fn);
    try { fn(syncState.ok); } catch (e) {}
  }
  function pushNow() {
    if (!apiAvailable()) { syncState.ok = false; notifySync(); return Promise.resolve(false); }
    if (syncState.conflict) return Promise.resolve(false);
    if (syncState.pushing) {
      syncState.pending = true;
      return syncState.pushing.then(function () { return syncState.pending ? pushNow() : true; });
    }
    if (syncState.timer) { clearTimeout(syncState.timer); syncState.timer = null; }
    var expectedRevision = Number(syncState.revision || 0);
    var payload = { app: 'noor', exported_at: now(), data: db };
    syncState.pushing = global.fetch('/api/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Noor-Sync': '1',
        'If-Match': String(expectedRevision)
      },
      body: JSON.stringify(payload)
    }).then(function (r) {
      if (r.status === 409) {
        return r.json().then(function (body) {
          var conflict = new Error('sync-conflict');
          conflict.status = 409;
          conflict.revision = Number(body && body.revision || 0);
          throw conflict;
        });
      }
      if (!r.ok) throw new Error('sync-status-' + r.status);
      return r.json();
    }).then(function (j) {
      syncState.revision = Number(j && j.revision || expectedRevision + 1);
      var shouldPushAgain = syncState.pending;
      syncState.conflict = false;
      syncState.conflict_revision = null;
      syncState.pending = false;
      syncState.ok = true;
      syncState.saved_at = (j && j.saved_at) || now();
      syncState.pushing = null;
      notifySync();
      if (shouldPushAgain) return pushNow();
      return true;
    }).catch(function (error) {
      syncState.ok = false;
      syncState.pushing = null;
      if (error && error.status === 409) {
        syncState.conflict = true;
        syncState.conflict_revision = Number(error.revision || 0);
        syncState.pending = true;
        notifySync();
        return false;
      }
      notifySync();
      if (syncState.pending) {
        syncState.pending = false;
        syncState.timer = setTimeout(function () { syncState.timer = null; pushNow(); }, 1000);
      }
      return false;
    });
    return syncState.pushing;
  }
  function schedulePush() {
    if (global.NOOR_CLOUD_MODE) {
      try { if (typeof global.NoorPersistHook === 'function') global.NoorPersistHook(); } catch (e) {}
      return;
    }
    if (!apiAvailable()) return;
    if (syncState.conflict) { syncState.pending = true; notifySync(); return; }
    if (syncState.timer) clearTimeout(syncState.timer);
    syncState.timer = setTimeout(function () { syncState.timer = null; pushNow(); }, 200);
  }
  function pullFromServer() {
    if (!apiAvailable()) return Promise.resolve(false);
    /* نسأل أولاً هل توجد لقطة محفوظة حتى لا يظهر خطأ 404 في الطرفية عند أول تشغيل */
    return global.fetch('/api/sync/info', { cache: 'no-store', headers: { 'X-Noor-Client': '1' } }).then(function (r) {
      if (!r.ok) throw new Error('sync-status-' + r.status);
      return r.json();
    }).then(function (info) {
      var infoRevision = Number(info && info.revision);
      syncState.revision = Number.isSafeInteger(infoRevision) && infoRevision >= 0 ? infoRevision : 0;
      syncState.conflict = false;
      syncState.conflict_revision = null;
      if (!info || !info.exists) return null;
      return global.fetch('/api/sync', { cache: 'no-store', headers: { 'X-Noor-Client': '1' } }).then(function (r) {
        if (r.status === 404) return null;
        if (!r.ok) throw new Error('sync-status-' + r.status);
        var header = r.headers && r.headers.get ? r.headers.get('X-Noor-Revision') : null;
        var revision = Number(header);
        if (header !== null && header !== undefined && Number.isSafeInteger(revision) && revision >= 0) {
          syncState.revision = revision;
        }
        return r.json();
      });
    }).then(function (remote) {
      var remoteData = remote && remote.data && remote.data.settings ? remote.data : null;
      var localHas = hasUserData();
      if (remoteData) {
        var remoteTs = String(remoteData.updated_at || remote.exported_at || '');
        var localTs = String(db.updated_at || '');
        if (!localHas || !localTs || remoteTs >= localTs) {
          replaceDatabase(clone(remoteData), true);
          persistLocal();
          syncState.ok = true;
          syncState.saved_at = remote.exported_at || null;
          syncState.conflict = false;
          syncState.conflict_revision = null;
          syncState.pending = false;
          notifySync();
          return true;
        }
      }
      syncState.ok = true;
      notifySync();
      if (localHas) return pushNow();
      return false;
    }).catch(function () {
      syncState.ok = false;
      notifySync();
      return false;
    });
  }
  var ready = pullFromServer();
  if (global.addEventListener) {
    global.addEventListener('online', function () { if (hasUserData()) pushNow(); });
  }

  function find(list, id) {
    if (id == null) return null;
    var key = String(id);
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === key) return list[i];
    return null;
  }
  function active(list) { return list.filter(function (x) { return !x.archived_at; }); }
  function nextSort(list) { return list.reduce(function (m, x) { return Math.max(m, Number(x.sort) || 0); }, 0) + 1; }
  function daysIn(s) {
    var seen = Object.create(null);
    return String(s == null ? '' : s).split(',').map(function (x) { return x.trim(); })
      .filter(function (x) { return /^[0-6]$/.test(x); }).map(Number)
      .filter(function (day) {
        if (seen[day]) return false;
        seen[day] = true;
        return true;
      });
  }
  function normalizeDays(value) {
    var raw = String(value == null ? '' : value).trim();
    if (!raw) return '';
    var parts = raw.split(','), seen = Object.create(null), days = [];
    parts.forEach(function (part) {
      var item = part.trim();
      if (!/^[0-6]$/.test(item)) throw new Error('الأيام يجب أن تكون أرقاماً من 0 إلى 6 دون قيم أخرى');
      var day = Number(item);
      if (!seen[day]) { seen[day] = true; days.push(day); }
    });
    return days.sort(function (a, b) { return a - b; }).join(',');
  }
  function normalizeProjectTaskSources(value) {
    if (value == null) return [];
    if (!Array.isArray(value) || value.length > 200) {
      throw new Error('قائمة مصادر المهمة غير صالحة أو تجاوزت الحد المسموح');
    }
    return value.map(function (source) {
      if (!source || typeof source !== 'object' || Array.isArray(source)) {
        throw new Error('يوجد مصدر غير صالح داخل المهمة');
      }
      if ((source.type != null && typeof source.type !== 'string') ||
          (source.title != null && typeof source.title !== 'string') ||
          (source.url != null && typeof source.url !== 'string')) {
        throw new Error('نوع بيانات مصدر المهمة غير صالح');
      }
      var type = source.type == null || source.type === '' ? 'link' : source.type;
      var title = String(source.title == null ? '' : source.title).trim();
      var url = String(source.url == null ? '' : source.url).trim();
      if (title.length > 2000 || url.length > 4096 || type.length > 80) {
        throw new Error('بيانات مصدر المهمة أطول من الحد المسموح');
      }
      if (!title && !url) return null;
      return { type: type, title: title, url: url };
    }).filter(Boolean);
  }
  function safeProjectTaskSources(value) {
    if (!Array.isArray(value)) return [];
    return value.filter(function (source) {
      return !!source && typeof source === 'object' && !Array.isArray(source);
    }).slice(0, 200).map(function (source) {
      return {
        type: String(source.type || 'link').slice(0, 80),
        title: String(source.title || '').slice(0, 2000),
        url: String(source.url || '').slice(0, 4096)
      };
    }).filter(function (source) { return source.title || source.url; });
  }
  function projectName(pid) {
    var p = find(db.projects, pid);
    return p ? p.name : '';
  }

  /* ===== الإعدادات ===== */
  function getSettings() { return clone(db.settings); }
  var SETTING_LIMITS = {
    daily_threshold: { min: 1, max: 100 },
    reward_threshold: { min: 0, max: 100 },
    daily_target_min: { min: 1, max: 1440 },
    weekly_target_min: { min: 1, max: 10080 },
    pomodoro_min: { min: 1, max: 240 },
    short_break_min: { min: 1, max: 180 },
    long_break_min: { min: 1, max: 360 },
    alarm_min: { min: 1, max: 1440 },
    cycles_per_long: { min: 1, max: 100 },
    focus_min: { min: 1, max: 240 },
    session_90_min: { min: 1, max: 1440 },
    rest_day: { min: 0, max: 7 },
    barrier_limit: { min: 1, max: 1000 },
    barrier_cycle: { min: 2, max: 36525 },
    parallel_projects: { min: 0, max: 1 }
  };
  function validateSettingsPatch(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new Error('مجموعة الإعدادات غير صالحة');
    }
    var patch = Object.assign({}, input);
    ['plan_start', 'cycle_start'].forEach(function (key) {
      if (patch[key] !== undefined) {
        var date = String(patch[key] || '');
        if (!validDateString(date)) throw new Error(key === 'plan_start' ? 'تاريخ بداية الخطة غير صالح' : 'تاريخ بداية دورة كسر الحدود غير صالح');
        patch[key] = date;
      }
    });
    Object.keys(SETTING_LIMITS).forEach(function (key) {
      if (patch[key] === undefined) return;
      var value = Number(patch[key]), rule = SETTING_LIMITS[key];
      if (!Number.isInteger(value) || value < rule.min || value > rule.max) {
        throw new Error('قيمة الإعداد ' + key + ' يجب أن تكون عدداً صحيحاً بين ' + rule.min + ' و' + rule.max);
      }
      patch[key] = value;
    });
    return patch;
  }
  function setSetting(key, value) {
    var patch = {};
    patch[key] = value;
    setSettings(patch);
  }
  function setSettings(obj) {
    var patch = validateSettingsPatch(obj);
    Object.assign(db.settings, patch);
    if (patch.plan_start !== undefined) reflowDurationGoals();
    save();
  }

  /* ===== المهام اليومية ===== */
  function checkedRepeatCount(value) {
    var count = Number(value);
    if (!Number.isInteger(count) || count < 1 || count > 36525) {
      throw new Error('عدد مرات التنفيذ يجب أن يكون عدداً صحيحاً بين 1 و36525');
    }
    return count;
  }
  function checkedProjectDuration(value) {
    var duration = Number(value == null || value === '' ? 0 : value);
    if (!Number.isInteger(duration) || duration < 0 || duration > 36525) {
      throw new Error('مدة المشروع يجب أن تكون عدداً صحيحاً بين 0 و36525 يوماً');
    }
    return duration;
  }
  function checkedChoice(value, choices, label, fallback) {
    var choice = value == null || value === '' ? fallback : String(value);
    if (choices.indexOf(choice) < 0) throw new Error(label + ' غير صالح');
    return choice;
  }
  function projectTaskDone(ptId) {
    var pt = find(db.project_tasks, ptId);
    return pt ? Math.max(0, num(pt.repeat_done, num(pt.done_count, 0))) : 0;
  }
  function projectTaskCompleted(pt) {
    if (!pt) return false;
    var repeatRequired = Math.max(1, num(pt.times, num(pt.repeat_required, 1)));
    var repeatsDone = projectTaskDone(pt.id);
    var stepsComplete = pt.subtasks_required === false || pt.subtasks_required === 0 ||
      pt.subtasks_required === '0' || requiredSubtasksComplete(pt.subtasks || []);
    return !!(pt.completed_at || (repeatsDone >= repeatRequired && stepsComplete));
  }
  function projectInDateRange(p, date) {
    var start = String(p.start_date || p.created_at || date).slice(0, 10);
    if (start && start > date) return false;
    var duration = Math.max(0, num(p.duration, 0));
    return !(duration > 0 && addDays(start || date, duration - 1) < date);
  }
  function projectCompleted(p) {
    var pts = db.project_tasks.filter(function (t) {
      return String(t.project_id) === String(p.id) && !t.archived_at;
    });
    if (p.type === 'عادة' && num(p.duration, 0) > 0) {
      var habitStart = String(p.start_date || p.created_at || todayStr()).slice(0, 10);
      return addDays(habitStart, num(p.duration, 0) - 1) < todayStr();
    }
    if (!pts.length) return !!p.completed_at;
    return pts.every(function (t) { return projectTaskCompleted(t); });
  }
  function syncProjectCompletion(projectId) {
    var project = find(db.projects, projectId);
    if (!project || project.archived_at) return;
    var tasks = db.project_tasks.filter(function (task) {
      return String(task.project_id) === String(projectId) && !task.archived_at;
    });
    /* لا نفرض اكتمال مشروع بلا مهام؛ يبقى قرار إنهائه يدوياً. */
    if (!tasks.length) return;
    project.completed_at = tasks.every(function (task) {
      return projectTaskCompleted(task);
    }) ? (project.completed_at || now()) : null;
  }
  function barrierTaskAvailable(task, date) {
    if (!task || task.archived_at) return false;
    var targetDate = String(date || todayStr());
    var days = daysIn(task.days);
    if (days.length && days.indexOf(weekdayOf(targetDate)) < 0) return false;
    var usedDate = validDateString(task.used_date) ? task.used_date : '';
    if (!usedDate && task.used_at) {
      var usedTimestamp = new Date(task.used_at);
      if (Number.isFinite(usedTimestamp.getTime())) usedDate = todayStr(usedTimestamp);
    }
    if (!usedDate) return true;
    var cycle = task.cycle || 'يومي';
    if (cycle === 'يومي') return usedDate < targetDate;
    if (cycle === 'أسبوعي') return weekStart(usedDate) < weekStart(targetDate);
    if (cycle === 'مرة واحدة') return false;
    /* Legacy unknown cycles safely fall back to daily recurrence. */
    return usedDate < targetDate;
  }
  function nextBarrierHost(weekday) {
    var list = active(db.barrier_hosts).sort(function (a, b) {
      return (a.sort || 0) - (b.sort || 0) || String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });
    if (!list.length) return null;
    var eligible = list.map(function (host) {
      return { host: host, task: nextBarrierTask(host.id, weekday) };
    }).filter(function (entry) { return !!entry.task; });
    if (!eligible.length) return null;
    /* اختر أول حاجز لديه مهمة مسموحة اليوم وغير مستخدمة؛ وإذا انتهت الدورة فابدأ من أول حاجز صالح. */
    return (eligible.find(function (entry) { return !entry.task.used_at; }) || eligible[0]).host;
  }
  function nextBarrierTask(hostId, weekday) {
    var limit = Math.max(1, num(db.settings.barrier_limit, 5));
    var list = active(db.barrier_tasks).filter(function (t) {
      return String(t.host_id) === String(hostId);
    }).sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); }).slice(0, limit);
    var date = todayStr();
    var allowed = list.filter(function (task) {
      var days = daysIn(task.days);
      return (!days.length || days.indexOf(weekday) >= 0) && barrierTaskAvailable(task, date);
    });
    if (!allowed.length) return null;
    return allowed[0];
  }
  function setBarrierProgress(taskId, done) {
    var t = find(db.tasks, taskId);
    if (!t || t.source !== 'barrier') return;
    var bt = find(db.barrier_tasks, t.src_id);
    var host = find(db.barrier_hosts, t.host_id);
    if (done) {
      if (bt) {
        bt.used_at = now();
        bt.used_date = todayStr();
      }
      if (host) host.used_at = now();
    } else {
      if (bt) {
        bt.used_at = null;
        bt.used_date = null;
      }
      if (host) host.used_at = null;
    }
    save();
  }
  function daily() {
    var today = todayStr();
    /* ثبّت آخر حالة لكل يوم مضى قبل نقل المهام المتأخرة إلى اليوم الحالي. */
    finalizePastSnapshots(today);
    var carried = 0, generated = 0, wd = weekdayOf(today);
    var isRest = Number(db.settings.rest_day) === wd;
    var cycle = Math.max(1, num(db.settings.barrier_cycle, 3));
    var elapsed = Math.max(0, dayDiff(db.settings.cycle_start || today, today));
    var isBarrier = !isRest && elapsed > 0 && elapsed % cycle === (cycle - 1);
    var projects = active(db.projects).sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); });
    var goalProjects = {};
    projects.forEach(function (p) {
      if (!p.goal_id) return;
      var k = String(p.goal_id);
      (goalProjects[k] = goalProjects[k] || []).push(p);
    });
    var parallelGoals = Number(db.settings.parallel_projects) === 1;
    function goalReady(p) {
      if (!p.goal_id || parallelGoals || p.flow === 'parallel') return true;
      var goal = find(db.goals, p.goal_id);
      if (goal && goal.archived_at) return false;
      var list = goalProjects[String(p.goal_id)] || [];
      var idx = list.findIndex(function (x) { return String(x.id) === String(p.id); });
      for (var i = 0; i < idx; i++) if (!projectCompleted(list[i])) return false;
      return true;
    }

    if (!isRest) {
      db.tasks.forEach(function (t) {
        var projectTask = (t.source || 'manual') === 'project' ? find(db.project_tasks, t.src_id) : null;
        var projectTaskDays = projectTask ? daysIn(projectTask.days) : [];
        var allowedProjectDay = !projectTask || !projectTaskDays.length || projectTaskDays.indexOf(wd) >= 0;
        if (t.date < today && !t.done && !t.archived_at && allowedProjectDay &&
            ['barrier', 'journal', 'study', 'project_habit'].indexOf(t.source || 'manual') < 0) {
          t.date = today; t.carried = 1; carried++;
        }
      });

      projects.forEach(function (p) {
        if (!p.active || p.completed_at || !projectInDateRange(p, today) || !goalReady(p)) return;
        var study = Array.isArray(p.study) ? p.study : [];
        if (p.type === 'عادة') {
          var projectHabitDays = daysIn(p.days);
          if (projectHabitDays.length && projectHabitDays.indexOf(wd) < 0) return;
          var existsHabitProject = db.tasks.some(function (t) {
            return t.date === today && t.source === 'project_habit' && String(t.src_id) === String(p.id);
          });
          if (!existsHabitProject) {
            db.tasks.push({
              id: uid(), date: today, title: p.name, desc: p.notes || 'عادة متكررة ضمن مدة المشروع.',
              project_id: p.id, source: 'project_habit', src_id: p.id,
              done: 0, carried: 0, sort: nextSort(db.tasks), created_at: now(), archived_at: null
            });
            generated++;
          }
          return;
        }
        if (p.type === 'دراسة' && study.length) {
          /* مهمة اليوم الدراسية تُولَّد مرة واحدة يومياً؛ المؤرشفة لا تعود */
          var existsStudy = db.tasks.some(function (t) {
            return t.date === today && t.source === 'study' && String(t.src_id) === String(p.id);
          });
          if (!existsStudy) {
            db.tasks.push({
              id: uid(), date: today, title: p.name + ' — جلسة دراسة',
              desc: study.map(function (s) { return s.name; }).join('، ') + '\nالمهام والتفاصيل داخل المؤقت.',
              project_id: p.id, source: 'study', src_id: p.id,
              done: 0, carried: 0, sort: nextSort(db.tasks), created_at: now(), archived_at: null
            });
            generated++;
          }
          return;
        }
        var pts = db.project_tasks.filter(function (t) {
          return String(t.project_id) === String(p.id) && !t.archived_at;
        }).sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); });
        pts.forEach(function (pt, idx) {
          if (projectTaskCompleted(pt)) return;
          var projectTaskDays = daysIn(pt.days);
          if (projectTaskDays.length && projectTaskDays.indexOf(wd) === -1) return;
          if (pt.mode !== 'parallel') {
            for (var j = 0; j < idx; j++) {
              var prev = pts[j];
              if (prev.mode === 'parallel') continue;
              if (!projectTaskCompleted(prev)) return;
            }
          }
          var exists = db.tasks.some(function (t) {
            return t.date === today && t.source === 'project' && String(t.src_id) === String(pt.id);
          });
          if (exists) return;
          db.tasks.push({
            id: uid(), date: today, title: pt.title, desc: pt.desc || '',
            project_id: p.id, source: 'project', src_id: pt.id,
            need: 1, done_count: 0,
            subs: normalizeSubs(pt.subtasks, pt.subtasks || []),
            subs_mode: pt.subtasks_mode || 'sequence',
            done: 0, carried: 0, sort: nextSort(db.tasks), created_at: now(), archived_at: null
          });
          generated++;
        });
      });

      if (isBarrier) {
        var host = nextBarrierHost(wd), bt = host ? nextBarrierTask(host.id, wd) : null;
        if (host && bt) {
          var existsB = db.tasks.some(function (t) {
            return t.date === today && t.source === 'barrier';
          });
          if (!existsB) {
            db.tasks.push({
              id: uid(), date: today,
              title: 'كسر الحدود' + (host ? ' — ' + host.title : '') + (bt ? ': ' + bt.title : ''),
              desc: 'تظهر كل ' + cycle + ' أيام. عند النجاح تنتقل الشارة إلى التالي، وعند الفشل تعود بعد دورة جديدة.',
              project_id: null, source: 'barrier', src_id: bt ? bt.id : null,
              host_id: host ? host.id : null,
              done: 0, carried: 0, sort: nextSort(db.tasks), created_at: now(), archived_at: null
            });
            generated++;
          }
        }
      }

      active(db.habits).forEach(function (h) {
        var habitDays = daysIn(h.days);
        if (habitDays.length && habitDays.indexOf(wd) === -1) return;
        var exists = db.habit_occ.some(function (o) { return o.habit_id === h.id && o.date === today; });
        if (!exists) {
          db.habit_occ.push({ id: uid(), habit_id: h.id, date: today, done: 0 });
          generated++;
        }
      });
    } else {
      active(db.rest_tasks).forEach(function (r) {
        var exists = db.tasks.some(function (t) {
          return t.date === today && t.source === 'rest' && String(t.src_id) === String(r.id);
        });
        if (exists) return;
        /* Keep an unfinished occurrence instead of generating a duplicate on the next rest day. */
        var pending = db.tasks.find(function (t) {
          return t.source === 'rest' && String(t.src_id) === String(r.id) &&
            !t.done && !t.archived_at && t.date < today;
        });
        if (pending) {
          pending.date = today;
          pending.carried = 1;
          carried++;
          return;
        }
        db.tasks.push({
          id: uid(), date: today, title: r.title, desc: 'مهام يوم العطلة — بسيطة تحفظ الاستمرارية.',
          project_id: null, source: 'rest', src_id: r.id,
          done: 0, carried: 0, sort: nextSort(db.tasks), created_at: now(), archived_at: null
        });
        generated++;
      });
    }

    var hasJournal = db.journal.some(function (j) { return j.date === today && j.type === 'يومية' && !j.archived_at; });
    var journalTask = db.tasks.find(function (t) { return t.date === today && t.source === 'journal'; });
    if (!journalTask) {
      db.tasks.push({
        id: uid(), date: today, title: 'كتابة يوميات اليوم',
        desc: 'دوّن أحداث اليوم ومشاعرك وقراراتك وأفكارك. بعد إنجازها تظهر المراجعة الدورية إن حان موعدها.',
        project_id: null, source: 'journal', src_id: null,
        done: hasJournal ? 1 : 0, carried: 0, sort: nextSort(db.tasks), created_at: now(), archived_at: null
      });
      generated++;
    } else if (!journalTask.archived_at && hasJournal && !journalTask.done) {
      journalTask.done = 1;
    }

    var tasks = db.tasks.filter(function (t) {
      if (t.date !== today || t.archived_at) return false;
      if (t.source === 'project' || t.source === 'study' || t.source === 'project_habit') {
        var owner = find(db.projects, t.project_id);
        return !!(owner && !owner.archived_at && owner.active && !owner.completed_at);
      }
      return true;
    })
      .sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); })
      .map(function (t) {
        return {
          id: t.id, date: t.date, title: t.title, desc: t.desc || '',
          project_id: t.project_id || null, project_name: projectName(t.project_id),
          source: t.source || 'manual', src_id: t.src_id || null, done: !!t.done, carried: !!t.carried,
          host_id: t.host_id || null, subs_mode: t.subs_mode || 'sequence', subs_required: t.subs_required !== false, subs_source: t.subs_source || '',
          challenge: (db.challenges || []).find(function (c) {
            return !c.archived_at &&
              (String(c.task_id || '') === String(t.id) ||
               (['project', 'study', 'project_habit'].indexOf(t.source) >= 0 && String(c.task_id || '') === String(t.src_id)));
          }) || null,
          project_repeat: (t.source === 'project' && t.src_id && find(db.project_tasks, t.src_id)) ? {
            required: Math.max(1, num(find(db.project_tasks, t.src_id).times, 1)),
            done: projectTaskDone(t.src_id)
          } : null,
          need: num(t.need, 1), done_count: num(t.done_count, 0),
          sort: t.sort || 0,
          subs: (function () {
            var parentTask = t.source === 'project' && t.src_id ? find(db.project_tasks, t.src_id) : null;
            var tree = normalizeSubs(parentTask ? parentTask.subtasks : t.subs, parentTask ? parentTask.subtasks : t.subs);
            function markLocked(items, mode) {
              return items.map(function (item, index) {
                var priorBlocked = mode === 'sequence' && items.slice(0, index).some(function (prior) {
                  return prior.required !== false && !subtaskComplete(prior);
                });
                item.locked = priorBlocked;
                item.children = markLocked(item.children || [], item.children_mode || mode);
                return item;
              });
            }
            return markLocked(tree, parentTask ? (parentTask.subtasks_mode || 'sequence') : (t.subs_mode || 'sequence'));
          })()
        };
      });

    var habits = db.habit_occ.filter(function (o) {
      var habit = find(db.habits, o.habit_id);
      return o.date === today && !!(habit && !habit.archived_at);
    }).map(function (o) {
      var h = find(db.habits, o.habit_id);
      return { id: o.id, habit_id: o.habit_id, title: h.title, done: !!o.done, date: o.date };
    });

    save();
    return {
      date: today, weekday: WEEKDAYS[wd], tasks: tasks, habits: habits,
      is_rest: isRest, is_barrier: isBarrier,
      meta: { carried: carried, generated: generated }
    };
  }

  function subtaskRows(value) {
    if (Array.isArray(value)) return value;
    if (typeof value !== 'string') return [];
    var raw = value.trim();
    if (!raw) return [];
    if (raw.charAt(0) === '[') {
      try { var parsed = JSON.parse(raw); if (Array.isArray(parsed)) return parsed; } catch (_) {}
    }
    return raw.split(/\r?\n/).map(function (title) { return { title: title.trim() }; }).filter(function (x) { return x.title; });
  }
  function normalizeSubtaskTree(value, existing, depth) {
    depth = depth || 0;
    if (depth > 8) return [];
    var incoming = subtaskRows(value);
    var previous = Array.isArray(existing) ? existing.filter(function (item) {
      return !!item && typeof item === 'object' && !Array.isArray(item);
    }) : [];
    return incoming.slice(0, 200).map(function (raw, index) {
      if (typeof raw === 'string') raw = { title: raw };
      if (!raw || typeof raw !== 'object') return null;
      var title = String(raw.title || raw.name || '').trim();
      if (!title) return null;
      var prior = (raw.id && previous.find(function (x) { return String(x.id) === String(raw.id); })) ||
        previous.find(function (x) { return String(x.title || '').trim() === title; }) || {};
      var optional = raw.optional !== undefined ? !!raw.optional :
        (raw.required !== undefined ? raw.required === false : !!prior.optional);
      var required = raw.required !== undefined ? !!raw.required : !optional;
      var children = raw.children !== undefined ? raw.children : (raw.subtasks !== undefined ? raw.subtasks : prior.children);
      var sources = Array.isArray(raw.sources) ? raw.sources : (Array.isArray(prior.sources) ? prior.sources : []);
      return {
        id: String(raw.id || prior.id || uid()),
        title: title,
        desc: raw.desc !== undefined ? String(raw.desc || '') : String(prior.desc || ''),
        done: raw.done !== undefined ? (raw.done ? 1 : 0) : (prior.done ? 1 : 0),
        required: required,
        optional: !required,
        children_mode: String(raw.children_mode || prior.children_mode || 'sequence') === 'parallel' ? 'parallel' : 'sequence',
        children: normalizeSubtaskTree(children, prior.children, depth + 1),
        sources: sources.filter(function (source) {
          return !!source && typeof source === 'object' && !Array.isArray(source);
        }).slice(0, 50).map(function (source) {
          return { type: String(source.type || 'link'), title: String(source.title || ''), url: String(source.url || '') };
        }).filter(function (source) { return source.title || source.url; }),
        source: String(raw.source !== undefined ? raw.source : (prior.source || '')),
        sort: index + 1
      };
    }).filter(Boolean);
  }
  function normalizeSubs(value, existing, opts) {
    opts = opts || {};
    var base = value === undefined ? (existing || []) : subtaskRows(value);
    var optional = opts.optional === undefined ? [] : subtaskRows(opts.optional).map(function (row) {
      if (typeof row === 'string') row = { title: row };
      return Object.assign({}, row, { optional: true, required: false });
    });
    return normalizeSubtaskTree(base.concat(optional), existing, 0).map(function (row, index) {
      if (opts.source && !row.source) row.source = String(opts.source);
      row.sort = index + 1;
      return row;
    });
  }
  function subtaskComplete(item) {
    return !!(item && item.done && requiredSubtasksComplete(item.children || []));
  }
  function requiredSubtasksComplete(list) {
    return (Array.isArray(list) ? list : []).every(function (item) {
      return item.required === false || item.optional || subtaskComplete(item);
    });
  }
  function toggleSubtaskTree(list, id, done, mode) {
    var items = Array.isArray(list) ? list : [];
    var found = false;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (String(item.id) === String(id)) {
        if (done && mode === 'sequence') {
          for (var j = 0; j < i; j++) {
            if (items[j].required !== false && !items[j].optional && !subtaskComplete(items[j])) {
              throw new Error('أنجز الخطوة السابقة أولاً');
            }
          }
          if (item.required !== false && !requiredSubtasksComplete(item.children || [])) {
            throw new Error('أكمل الخطوات الداخلية المطلوبة أولاً');
          }
        }
        item.done = done ? 1 : 0;
        item.completed_at = done ? now() : null;
        found = true;
        break;
      }
      var childMode = item.children_mode || mode || 'sequence';
      if (toggleSubtaskTree(item.children || [], id, done, childMode)) {
        found = true;
        break;
      }
    }
    return found;
  }
  function assertActiveDailyTask(task) {
    if (!task || task.archived_at) throw new Error('المهمة غير موجودة أو مؤرشفة');
    if (['project', 'study', 'project_habit'].indexOf(task.source) >= 0) {
      var owner = find(db.projects, task.project_id);
      if (!owner || owner.archived_at || owner.active === 0 || owner.active === false) {
        throw new Error('المشروع المرتبط بالمهمة غير موجود أو غير نشط');
      }
      if (task.source === 'project') {
        var definition = find(db.project_tasks, task.src_id);
        if (!definition || definition.archived_at) throw new Error('مهمة المشروع مؤرشفة أو غير موجودة');
      }
    }
    if (task.source === 'barrier') {
      var barrierTask = find(db.barrier_tasks, task.src_id);
      var barrierHost = find(db.barrier_hosts, task.host_id);
      if (!barrierTask || barrierTask.archived_at || !barrierHost || barrierHost.archived_at) {
        throw new Error('مهمة الحاجز أو الحاجز غير موجود أو مؤرشف');
      }
    }
    return task;
  }
  function activeProjectReference(projectId) {
    if (projectId == null || projectId === '') return null;
    var project = find(db.projects, projectId);
    if (!project || project.archived_at) throw new Error('المشروع المرتبط بالمهمة غير موجود أو مؤرشف');
    return String(project.id);
  }
  function addTask(b) {
    b = b || {};
    var title = String(b.title || '').trim();
    if (!title) throw new Error('عنوان المهمة مطلوب');
    var taskDate = String(b.date || todayStr());
    if (!validDateString(taskDate)) throw new Error('تاريخ المهمة غير صالح');
    var projectId = activeProjectReference(b.project_id);
    var taskSubsMode = checkedChoice(b.subs_mode, ['sequence', 'parallel'], 'طريقة ترتيب الخطوات الفرعية', 'sequence');
    var t = {
      id: uid(), date: taskDate, title: title, desc: String(b.desc || ''),
      project_id: projectId,
      source: 'manual', done: 0, carried: 0,
      subs: normalizeSubs(b.subs, [], { optional: b.optional_subs, source: b.subs_source, mode: b.subs_mode }),
      subs_mode: taskSubsMode, subs_source: String(b.subs_source || ''),
      sort: nextSort(db.tasks.filter(function (x) { return x.date === taskDate; })),
      created_at: now(), archived_at: null
    };
    db.tasks.push(t); save(); return clone(t);
  }
  function updateTask(id, b) {
    b = b || {};
    var t = find(db.tasks, id);
    assertActiveDailyTask(t);
    var nextTitle = b.title === undefined ? null : String(b.title || '').trim();
    if (nextTitle !== null && !nextTitle) throw new Error('عنوان المهمة مطلوب');
    var nextProjectId = b.project_id === undefined ? null : activeProjectReference(b.project_id);
    if (b.project_id !== undefined && ['project', 'study', 'project_habit'].indexOf(t.source) >= 0 &&
        String(nextProjectId || '') !== String(t.project_id || '')) {
      throw new Error('لا يمكن نقل مهمة مولّدة إلى مشروع آخر؛ عدّل المشروع الأصلي من قسم المشاريع');
    }
    var nextDate = null;
    if (b.date !== undefined) {
      nextDate = String(b.date || '');
      if (!validDateString(nextDate)) throw new Error('تاريخ المهمة غير صالح');
    }
    var nextSubsMode = b.subs_mode === undefined ? null
      : checkedChoice(b.subs_mode, ['sequence', 'parallel'], 'طريقة ترتيب الخطوات الفرعية', 'sequence');
    var parentProjectTask = t.source === 'project' && t.src_id ? find(db.project_tasks, t.src_id) : null;
    if (nextTitle !== null) t.title = nextTitle;
    if (b.desc !== undefined) t.desc = String(b.desc || '');
    if (b.project_id !== undefined) t.project_id = nextProjectId;
    if (nextDate !== null) t.date = nextDate;
    if (b.subs !== undefined || b.optional_subs !== undefined) {
      var nextSubs = normalizeSubs(b.subs === undefined ? t.subs : b.subs, t.subs,
        { optional: b.optional_subs, source: b.subs_source, mode: b.subs_mode });
      if (parentProjectTask) {
        parentProjectTask.subtasks = nextSubs;
        if (nextSubsMode !== null) parentProjectTask.subtasks_mode = nextSubsMode;
        if (parentProjectTask.subtasks_required !== false && !requiredSubtasksComplete(nextSubs)) parentProjectTask.completed_at = null;
        db.tasks.forEach(function (row) {
          if (row.source === 'project' && String(row.src_id) === String(parentProjectTask.id)) {
            row.subs = clone(nextSubs);
            row.subs_mode = parentProjectTask.subtasks_mode || 'sequence';
          }
        });
      } else t.subs = nextSubs;
    }
    if (nextSubsMode !== null) t.subs_mode = nextSubsMode;
    if (b.subs_source !== undefined) t.subs_source = String(b.subs_source || '');
    if (parentProjectTask) {
      if (b.title !== undefined) parentProjectTask.title = t.title;
      if (b.desc !== undefined) parentProjectTask.desc = t.desc;
    }
    save(); return clone(t);
  }
  function toggleTask(id, done) {
    var t = assertActiveDailyTask(find(db.tasks, id));
    if (typeof done !== 'boolean') throw new Error('حالة المهمة غير صالحة');
    var projectTask = t.source === 'project' && t.src_id ? find(db.project_tasks, t.src_id) : null;
    var requiredTree = projectTask ? projectTask.subtasks : t.subs;
    var subtasksRequired = !projectTask || (projectTask.subtasks_required !== false && projectTask.subtasks_required !== 0 && projectTask.subtasks_required !== '0');
    var wasDone = !!t.done, nextDone = !!done;
    if (wasDone === nextDone) return clone(t);
    if (nextDone && subtasksRequired && !requiredSubtasksComplete(requiredTree || [])) {
      throw new Error('أكمل جميع الخطوات الفرعية المطلوبة قبل إكمال المهمة الرئيسية');
    }
    if (nextDone && Math.max(1, num(t.need, 1)) > 1 && num(t.done_count, 0) < num(t.need, 1)) {
      throw new Error('أكمل عدد مرات التنفيذ المطلوب أولاً');
    }
    t.done = nextDone ? 1 : 0;
    if (projectTask) {
      var required = Math.max(1, num(projectTask.times, num(projectTask.repeat_required, 1)));
      var count = Math.max(0, num(projectTask.repeat_done, num(projectTask.done_count, 0)));
      projectTask.repeat_done = nextDone ? Math.min(required, count + 1) : Math.max(0, count - 1);
      projectTask.done_count = projectTask.repeat_done;
      var requiredStepsComplete = projectTask.subtasks_required === false || requiredSubtasksComplete(projectTask.subtasks || []);
      projectTask.completed_at = projectTask.repeat_done >= required && requiredStepsComplete
        ? (projectTask.completed_at || now()) : null;
      syncProjectCompletion(projectTask.project_id);
    }
    if (t.source === 'barrier') setBarrierProgress(id, nextDone);
    save(); return clone(t);
  }
  function repeatTask(id) {
    var t = assertActiveDailyTask(find(db.tasks, id));
    var need = Math.max(1, num(t.need, 1));
    t.done_count = Math.min(need, num(t.done_count, 0) + 1);
    t.done = t.done_count >= need ? 1 : 0;
    if (t.source === 'project' && t.src_id) {
      var parentTask = find(db.project_tasks, t.src_id);
      if (parentTask) parentTask.completed_at = projectTaskCompleted(parentTask) ? (parentTask.completed_at || now()) : null;
    }
    save(); return clone(t);
  }
  function toggleSubtask(taskId, subId, done) {
    var t = assertActiveDailyTask(find(db.tasks, taskId));
    if (typeof done !== 'boolean') throw new Error('حالة الخطوة الفرعية غير صالحة');
    var projectTask = t.source === 'project' && t.src_id ? find(db.project_tasks, t.src_id) : null;
    var subs = normalizeSubs(projectTask ? projectTask.subtasks : t.subs, projectTask ? projectTask.subtasks : t.subs);
    var mode = projectTask ? (projectTask.subtasks_mode || 'sequence') : (t.subs_mode || 'sequence');
    var hit = toggleSubtaskTree(subs, subId, done, mode);
    if (!hit) throw new Error('المهمة الفرعية غير موجودة');
    if (projectTask) {
      projectTask.subtasks = subs;
      if (projectTask.subtasks_required !== false && !requiredSubtasksComplete(subs)) {
        projectTask.completed_at = null;
        db.tasks.forEach(function (row) {
          if (row.source === 'project' && String(row.src_id) === String(projectTask.id)) row.done = 0;
        });
      }
      db.tasks.forEach(function (row) {
        if (row.source === 'project' && String(row.src_id) === String(projectTask.id) && !row.archived_at) {
          row.subs = clone(subs);
          row.subs_mode = mode;
        }
      });
    } else {
      t.subs = subs;
      if (!requiredSubtasksComplete(subs)) t.done = 0;
    }
    save(); return clone(t);
  }
  function toggleHabit(id, done) {
    var o = find(db.habit_occ, id);
    if (!o) throw new Error('العادة غير موجودة');
    var habit = find(db.habits, o.habit_id);
    if (!habit || habit.archived_at) throw new Error('العادة غير موجودة أو مؤرشفة');
    if (typeof done !== 'boolean') throw new Error('حالة العادة غير صالحة');
    o.done = done ? 1 : 0; save(); return clone(o);
  }
  function archiveTask(id) {
    var t = find(db.tasks, id);
    if (!t || t.archived_at) throw new Error('المهمة غير موجودة أو مؤرشفة');
    t.archived_at = now(); save();
  }
  function reorderTasks(ids) {
    if (!Array.isArray(ids)) throw new Error('قائمة ترتيب المهام غير صالحة');
    ids.forEach(function (id, i) {
      var task = find(db.tasks, id);
      if (task && !task.archived_at) task.sort = i + 1;
    });
    save();
  }

  /* ===== المشاريع ===== */
  function safeStudyTaskRows(tasks) {
    if (!Array.isArray(tasks)) return [];
    return tasks.filter(function (task) {
      return !!task && typeof task === 'object' && !Array.isArray(task) &&
        typeof task.title === 'string' && !!task.title.trim();
    }).map(clone);
  }
  function safeStudySubjects(study) {
    if (!Array.isArray(study)) return [];
    return study.filter(function (subject) {
      return !!subject && typeof subject === 'object' && !Array.isArray(subject);
    }).map(function (subject) {
      var linkedIds = Array.isArray(subject.library_ids) ? subject.library_ids : [];
      return {
        id: subject.id,
        name: String(subject.name || ''),
        duration: num(subject.duration, 0),
        tasks: safeStudyTaskRows(subject.tasks),
        library: db.library.filter(function (library) {
          return !!library && typeof library === 'object' && !library.archived_at &&
            linkedIds.some(function (id) { return String(id) === String(library.id); });
        }).map(function (library) {
          return { id: library.id, title: library.title, kind: library.kind, link: library.link || '' };
        })
      };
    });
  }
  function getProjects() {
    return active(db.projects).map(function (p) {
      return {
        id: p.id, name: p.name, type: p.type || 'عام', goal_id: p.goal_id || null, start_date: p.start_date || '', days: p.days || '',
        goal_title: p.goal_id ? (find(db.goals, p.goal_id) || {}).title || '' : '',
        notes: p.notes || '', color: p.color || '#B85C38',
        author: p.author || '', rating: num(p.rating, 0), cover: p.cover || '',
        file: p.file || '', file_name: p.file_name || '', video_url: p.video_url || '',
        completed_at: p.completed_at || (p.type === 'عادة' && projectCompleted(p) ? 'completed' : null),
        auto_completed: !p.completed_at && p.type === 'عادة' && projectCompleted(p),
        active: !!p.active,
        goal_archived: !!(p.goal_id && find(db.goals, p.goal_id) && find(db.goals, p.goal_id).archived_at),
        link: p.link || '', summary: p.summary || '', subjects: p.subjects || '',
        study: safeStudySubjects(p.study),
        duration: num(p.duration, 0), days: p.days || '', flow: p.flow || 'sequence',
        library: db.library.filter(function (l) { return !l.archived_at && (p.library_ids || []).indexOf(l.id) >= 0; })
          .map(function (l) { return { id: l.id, title: l.title, kind: l.kind, link: l.link || '' }; }),
        active: !!p.active, sort: p.sort || 0, focused: !!p.focused,
        tasks: db.project_tasks.filter(function (t) { return String(t.project_id) === String(p.id) && !t.archived_at; })
          .sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); })
          .map(function (t) {
            return {
              id: t.id, title: t.title, desc: t.desc || '', days: t.days || '', days_arr: daysIn(t.days),
              times: num(t.times, num(t.repeat_required, 1)), done_count: projectTaskDone(t.id), mode: t.mode || 'sequence',
              repeat_required: num(t.times, num(t.repeat_required, 1)), repeat_done: projectTaskDone(t.id),
              subtasks: normalizeSubs(t.subtasks, t.subtasks || []), subtasks_mode: t.subtasks_mode || 'sequence',
              subtasks_required: t.subtasks_required !== false,
              sources: Array.isArray(t.sources) ? clone(t.sources) : [],
              completed_at: t.completed_at || (projectTaskCompleted(t) ? 'completed' : null), hours: num(t.hours, 0)
            };
          })
      };
    }).sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); });
  }
  function addProject(b) {
    b = b || {};
    var name = String(b.name || '').trim();
    if (!name) throw new Error('اسم المشروع مطلوب');
    if (b.goal_id) {
      var linkedGoal = find(db.goals, b.goal_id);
      if (!linkedGoal || linkedGoal.archived_at) throw new Error('الهدف المرتبط بالمشروع غير موجود أو مؤرشف');
    }
    var projectStart = String(b.start_date || todayStr());
    if (!validDateString(projectStart)) throw new Error('تاريخ بداية المشروع غير صالح');
    var projectType = String(b.type || 'عام').trim();
    if (!projectType) throw new Error('نوع المشروع مطلوب');
    var projectDuration = checkedProjectDuration(b.duration);
    var projectDays = normalizeDays(b.days);
    if (projectType === 'عادة' && projectDuration < 1) throw new Error('مدة مشروع العادة يجب أن تكون يوماً واحداً على الأقل');
    if (projectType === 'عادة' && !projectDays) throw new Error('حدد أيام ظهور العادة');
    var projectFlow = checkedChoice(b.flow, ['sequence', 'parallel'], 'طريقة ترتيب المشروع', 'sequence');
    var projectLibraryIds = normalizedProjectLibraryIds(b.library_ids);
    var p = {
      id: uid(), name: name, type: projectType, goal_id: b.goal_id ? String(b.goal_id) : null,
      notes: String(b.notes || ''), color: b.color || '#B85C38',
      link: String(b.link || ''), summary: String(b.summary || ''), subjects: String(b.subjects || ''),
      author: String(b.author || ''), rating: Math.min(5, Math.max(0, num(b.rating, 0))),
      cover: String(b.cover || ''), file: String(b.file || ''), file_name: String(b.file_name || ''),
      video_url: String(b.video_url || ''), completed_at: null,
      study: [],
      duration: projectDuration, days: projectDays, start_date: projectStart, flow: projectFlow,
      library_ids: projectLibraryIds,
      active: 1, sort: nextSort(db.projects), focused: !!b.focused, created_at: now(), archived_at: null
    };
    db.projects.push(p);
    projectLibrarySync(p.id, [], p.library_ids);
    save(); return clone(p);
  }
  function updateProject(id, b) {
    b = b || {};
    var p = find(db.projects, id);
    if (!p || p.archived_at) throw new Error('المشروع غير موجود أو مؤرشف');
    var nextName = b.name === undefined ? p.name : String(b.name || '').trim();
    if (!nextName) throw new Error('اسم المشروع مطلوب');
    var nextType = b.type === undefined ? (p.type || 'عام') : String(b.type || '').trim();
    if (!nextType) throw new Error('نوع المشروع مطلوب');
    var nextStart = b.start_date === undefined ? String(p.start_date || todayStr()) : String(b.start_date || '');
    if (!validDateString(nextStart)) throw new Error('تاريخ بداية المشروع غير صالح');
    var nextDuration = checkedProjectDuration(b.duration === undefined ? p.duration : b.duration);
    if (nextType !== 'دراسة' && Array.isArray(p.study) && p.study.length) {
      throw new Error('لا يمكن تغيير نوع مشروع يحتوي مواد دراسية؛ احذف المواد أو انقلها أولاً');
    }
    var nextDays = normalizeDays(b.days === undefined ? p.days : b.days);
    var nextFlow = checkedChoice(b.flow === undefined ? p.flow : b.flow, ['sequence', 'parallel'], 'طريقة ترتيب المشروع', 'sequence');
    if (b.goal_id) {
      var linkedGoal = find(db.goals, b.goal_id);
      if (!linkedGoal || linkedGoal.archived_at) throw new Error('الهدف المرتبط بالمشروع غير موجود أو مؤرشف');
    }
    if (nextType === 'عادة' && nextDuration < 1) throw new Error('مدة مشروع العادة يجب أن تكون يوماً واحداً على الأقل');
    if (nextType === 'عادة' && !nextDays) throw new Error('حدد أيام ظهور العادة');
    var nextLibraryIds = b.library_ids === undefined ? null : normalizedProjectLibraryIds(b.library_ids);

    p.name = nextName;
    p.type = nextType;
    p.start_date = nextStart;
    p.duration = nextDuration;
    p.days = nextDays;
    p.flow = nextFlow;
    ['notes','color','active','goal_id','link','summary','subjects','author','rating','cover','file','file_name','video_url','completed_at','focused'].forEach(function (k) {
      if (b[k] !== undefined) p[k] = (k === 'goal_id' && b[k]) ? String(b[k]) : b[k];
    });
    if (nextLibraryIds !== null) {
      projectLibrarySync(p.id, p.library_ids || [], nextLibraryIds);
      p.library_ids = nextLibraryIds;
    }
    save(); return clone(p);
  }
  function archiveProject(id) {
    var p = find(db.projects, id);
    if (!p || p.archived_at) throw new Error('المشروع غير موجود أو مؤرشف');
    var at = now();
    p.archived_at = at;
    db.project_tasks.forEach(function (task) {
      if (String(task.project_id) === String(id) && !task.archived_at) {
        task.archived_at = at;
        task.archived_with_project = String(id);
      }
    });
    db.tasks.forEach(function (task) {
      if (String(task.project_id) === String(id) &&
          (task.source === 'project' || task.source === 'study' || task.source === 'project_habit') && !task.archived_at) {
        task.archived_at = at;
        task.archived_with_project = String(id);
      }
    });
    save();
  }
  function normalizedProjectLibraryIds(value) {
    if (value == null) return [];
    if (!Array.isArray(value)) throw new Error('قائمة المصادر المرتبطة بالمشروع غير صالحة');
    var seen = Object.create(null);
    return value.map(function (raw) {
      var id = String(raw == null ? '' : raw).trim();
      if (!id) throw new Error('معرّف مصدر مرتبط غير صالح');
      var library = find(db.library, id);
      if (!library || library.archived_at) throw new Error('المصدر المرتبط بالمشروع غير موجود أو مؤرشف');
      return String(library.id);
    }).filter(function (id) {
      if (seen[id]) return false;
      seen[id] = true;
      return true;
    });
  }
  function projectLibrarySync(projectId, oldIds, nextIds) {
    (oldIds || []).forEach(function (libId) {
      if ((nextIds || []).some(function (id) { return String(id) === String(libId); })) return;
      var oldLibrary = find(db.library, libId);
      if (oldLibrary) oldLibrary.project_ids = (oldLibrary.project_ids || []).filter(function (id) { return String(id) !== String(projectId); });
    });
    (nextIds || []).forEach(function (libId) {
      var library = find(db.library, libId);
      if (!library) throw new Error('المصدر المرتبط بالمشروع غير موجود');
      library.project_ids = library.project_ids || [];
      if (!library.project_ids.some(function (id) { return String(id) === String(projectId); })) library.project_ids.push(String(projectId));
    });
  }
  function linkLibraryToProject(projectId, libId) {
    var p = find(db.projects, projectId), l = find(db.library, libId);
    if (!p || p.archived_at || !l || l.archived_at) throw new Error('المشروع أو المصدر غير موجود أو مؤرشف');
    p.library_ids = p.library_ids || [];
    if (p.library_ids.indexOf(l.id) < 0) p.library_ids.push(l.id);
    l.project_ids = l.project_ids || [];
    if (l.project_ids.indexOf(p.id) < 0) l.project_ids.push(p.id);
    save();
  }
  function unlinkLibraryFromProject(projectId, libId) {
    var p = find(db.projects, projectId), l = find(db.library, libId);
    if (!p || p.archived_at || !l || l.archived_at) {
      throw new Error('المشروع أو المصدر غير موجود أو مؤرشف');
    }
    var projectHasLink = (p.library_ids || []).some(function (x) { return String(x) === String(libId); });
    var libraryHasLink = (l.project_ids || []).some(function (x) { return String(x) === String(projectId); });
    if (!projectHasLink && !libraryHasLink) throw new Error('المصدر غير مرتبط بهذا المشروع');
    p.library_ids = (p.library_ids || []).filter(function (x) { return String(x) !== String(libId); });
    l.project_ids = (l.project_ids || []).filter(function (x) { return String(x) !== String(projectId); });
    save();
  }
  function getProject(id) {
    var p = find(db.projects, id);
    return p ? getProjects().find(function (x) { return String(x.id) === String(p.id); }) || null : null;
  }
  function studyTasks(value, old) {
    var oldArr = Array.isArray(old) ? old.filter(function (item) {
      return !!item && typeof item === 'object' && !Array.isArray(item);
    }) : [];
    var used = Object.create(null);
    return String(value || '').split(/\r?\n/).map(function (x) { return x.trim(); })
      .filter(Boolean).map(function (title) {
        /* اربط حالة الإنجاز بعنوان المهمة لا بموضع السطر؛ إعادة الترتيب لا تنقل علامة الصح لمهمة أخرى. */
        var index = oldArr.findIndex(function (previous, i) {
          return !used[i] && String(previous.title || '').trim() === title;
        });
        var previous = index >= 0 ? oldArr[index] : {};
        if (index >= 0) used[index] = true;
        return { id: previous.id || uid(), title: title, done: !!previous.done };
      });
  }
  function assertActiveStudyProject(projectId) {
    var project = find(db.projects, projectId);
    if (!project || project.archived_at) throw new Error('المشروع غير موجود أو مؤرشف');
    if (project.type !== 'دراسة') throw new Error('يجب أن يكون المشروع من نوع دراسة');
    return project;
  }
  function addStudySubject(projectId, b) {
    b = b || {};
    var p = assertActiveStudyProject(projectId);
    var name = String(b.name || '').trim();
    if (!name) throw new Error('اسم المادة مطلوب');
    var duration = checkedProjectDuration(b.duration);
    var libraryIds = normalizedProjectLibraryIds(b.library_ids);
    var tasks = studyTasks(b.tasks, []);
    if (!Array.isArray(p.study)) p.study = [];
    p.study = p.study.filter(function (item) { return !!item && typeof item === 'object' && !Array.isArray(item); });
    var subject = {
      id: uid(), name: name, duration: duration,
      tasks: tasks, library_ids: libraryIds
    };
    p.study.push(subject); save(); return clone(subject);
  }
  function updateStudySubject(projectId, subjectId, b) {
    b = b || {};
    var p = assertActiveStudyProject(projectId);
    var subject = (Array.isArray(p.study) ? p.study : []).find(function (x) {
      return !!x && typeof x === 'object' && !Array.isArray(x) && String(x.id) === String(subjectId);
    });
    if (!subject) throw new Error('المادة غير موجودة');
    var nextName = b.name === undefined ? subject.name : String(b.name || '').trim();
    if (!nextName) throw new Error('اسم المادة مطلوب');
    var nextDuration = checkedProjectDuration(b.duration === undefined ? subject.duration : b.duration);
    var nextTasks = b.tasks === undefined ? subject.tasks : studyTasks(b.tasks, subject.tasks);
    var nextLibraryIds = b.library_ids === undefined ? subject.library_ids : normalizedProjectLibraryIds(b.library_ids);
    subject.name = nextName;
    subject.duration = nextDuration;
    subject.tasks = nextTasks;
    subject.library_ids = nextLibraryIds;
    save(); return clone(subject);
  }
  function deleteStudySubject(projectId, subjectId) {
    var p = assertActiveStudyProject(projectId);
    var subject = (Array.isArray(p.study) ? p.study : []).find(function (x) {
      return !!x && typeof x === 'object' && !Array.isArray(x) && String(x.id) === String(subjectId);
    });
    if (!subject) throw new Error('المادة غير موجودة');
    p.study = (Array.isArray(p.study) ? p.study : []).filter(function (x) {
      return !!x && typeof x === 'object' && !Array.isArray(x) && String(x.id) !== String(subjectId);
    });
    save();
  }
  function toggleStudyTask(projectId, subjectId, taskId) {
    var p = assertActiveStudyProject(projectId);
    var subject = (Array.isArray(p.study) ? p.study : []).find(function (x) {
      return !!x && typeof x === 'object' && !Array.isArray(x) && String(x.id) === String(subjectId);
    });
    if (!subject) throw new Error('المادة غير موجودة');
    var task = (Array.isArray(subject.tasks) ? subject.tasks : []).find(function (x) {
      return !!x && typeof x === 'object' && !Array.isArray(x) && String(x.id) === String(taskId);
    });
    if (!task) throw new Error('مهمة المادة غير موجودة');
    task.done = !task.done;
    save(); return clone(task);
  }
  function addProjectTask(projectId, b) {
    b = b || {};
    var owner = find(db.projects, projectId);
    if (!owner || owner.archived_at) throw new Error('المشروع غير موجود أو مؤرشف');
    var title = String(b.title || '').trim();
    if (!title) throw new Error('عنوان المهمة مطلوب');
    var repeatCount = checkedRepeatCount(b.repeat_required !== undefined
      ? b.repeat_required : (b.times !== undefined ? b.times : 1));
    var taskDays = normalizeDays(b.days);
    var taskMode = checkedChoice(b.mode, ['sequence', 'parallel'], 'طريقة ترتيب المهمة', 'sequence');
    var subtasksMode = checkedChoice(b.subtasks_mode, ['sequence', 'parallel'], 'طريقة ترتيب الخطوات الفرعية', 'sequence');
    if (b.subtasks_required !== undefined && typeof b.subtasks_required !== 'boolean') {
      throw new Error('خيار إلزام الخطوات الفرعية غير صالح');
    }
    var t = {
      id: uid(), project_id: String(projectId), title: title, desc: String(b.desc || ''),
      days: taskDays,
      times: repeatCount,
      repeat_required: repeatCount,
      repeat_done: 0, done_count: 0, mode: taskMode,
      subtasks: normalizeSubs(b.subtasks, []),
      subtasks_mode: subtasksMode,
      subtasks_required: b.subtasks_required !== false,
      sources: normalizeProjectTaskSources(b.sources),
      completed_at: null, hours: Math.max(0, num(b.hours, 0)),
      sort: nextSort(db.project_tasks.filter(function (x) { return String(x.project_id) === String(projectId); }))
    };
    db.project_tasks.push(t);
    syncProjectCompletion(projectId);
    save(); return clone(t);
  }
  function updateProjectTask(id, b) {
    b = b || {};
    var t = find(db.project_tasks, id);
    if (!t) throw new Error('المهمة غير موجودة');
    var parent = find(db.projects, t.project_id);
    if (t.archived_at || !parent || parent.archived_at) throw new Error('المهمة أو المشروع غير نشط');
    var nextRepeatCount = b.times !== undefined || b.repeat_required !== undefined
      ? checkedRepeatCount(b.repeat_required !== undefined ? b.repeat_required : b.times)
      : null;
    var nextDays = b.days === undefined ? null : normalizeDays(b.days);
    var nextMode = b.mode === undefined ? null : checkedChoice(b.mode, ['sequence', 'parallel'], 'طريقة ترتيب المهمة', 'sequence');
    var nextSubtasksMode = b.subtasks_mode === undefined ? null
      : checkedChoice(b.subtasks_mode, ['sequence', 'parallel'], 'طريقة ترتيب الخطوات الفرعية', 'sequence');
    var nextSources = b.sources === undefined ? null : normalizeProjectTaskSources(b.sources);
    var nextTitle = b.title === undefined ? null : String(b.title || '').trim();
    if (nextTitle !== null && !nextTitle) throw new Error('عنوان المهمة مطلوب');
    if (b.subtasks_required !== undefined && typeof b.subtasks_required !== 'boolean') {
      throw new Error('خيار إلزام الخطوات الفرعية غير صالح');
    }
    if (nextTitle !== null) t.title = nextTitle;
    ['desc','completed_at','subtasks_required'].forEach(function (k) { if (b[k] !== undefined) t[k] = b[k]; });
    if (nextMode !== null) t.mode = nextMode;
    if (nextSubtasksMode !== null) t.subtasks_mode = nextSubtasksMode;
    if (nextDays !== null) t.days = nextDays;
    if (nextRepeatCount !== null) {
      t.times = nextRepeatCount;
      t.repeat_required = t.times;
      if (projectTaskDone(id) < t.times) t.completed_at = null;
    }
    if (b.subtasks !== undefined) t.subtasks = normalizeSubs(b.subtasks, t.subtasks || []);
    if (nextSources !== null) t.sources = nextSources;
    if (b.hours !== undefined) t.hours = Math.max(0, num(b.hours, 0));
    if (t.subtasks_required !== false && !requiredSubtasksComplete(t.subtasks || [])) t.completed_at = null;
    syncProjectCompletion(t.project_id);
    save(); return clone(t);
  }
  function reorderProjectTasks(projectId, ids) {
    var project = find(db.projects, projectId);
    if (!project || project.archived_at) throw new Error('المشروع غير موجود أو مؤرشف');
    if (!Array.isArray(ids)) throw new Error('قائمة ترتيب مهام المشروع غير صالحة');
    ids.forEach(function (id, i) {
      var task = find(db.project_tasks, id);
      if (task && !task.archived_at && String(task.project_id) === String(projectId)) task.sort = i + 1;
    });
    save();
  }
  function archiveProjectTask(id) {
    var t = find(db.project_tasks, id);
    if (!t || t.archived_at) throw new Error('المهمة غير موجودة أو مؤرشفة');
    var at = now();
    t.archived_at = at;
    delete t.archived_with_project;
    db.tasks.forEach(function (task) {
      if (task.source === 'project' && String(task.src_id) === String(id) && !task.archived_at) {
        task.archived_at = at;
        task.archived_with_project_task = String(id);
      }
    });
    syncProjectCompletion(t.project_id);
    save();
  }
  function toggleProjectTask(id) {
    var t = find(db.project_tasks, id);
    var owner = t && find(db.projects, t.project_id);
    if (!t || t.archived_at || !owner || owner.archived_at || owner.active === 0 || owner.active === false) {
      throw new Error('مهمة المشروع أو المشروع غير موجود أو مؤرشف');
    }
    var requiredCount = Math.max(1, num(t.times, num(t.repeat_required, 1)));
    var currentCount = Math.min(requiredCount, projectTaskDone(id));

    /* النقرة الواحدة تسجل تنفيذًا واحدًا فقط؛ لا تُكمل التكرار كله دفعة واحدة. */
    if (t.completed_at || currentCount >= requiredCount) {
      t.repeat_done = Math.max(0, currentCount - 1);
      t.done_count = t.repeat_done;
      t.completed_at = null;
    } else {
      if (t.subtasks_required !== false && !requiredSubtasksComplete(t.subtasks || [])) {
        throw new Error('أكمل الخطوات الفرعية المطلوبة أولاً');
      }
      t.repeat_done = currentCount + 1;
      t.done_count = t.repeat_done;
      t.completed_at = t.repeat_done >= requiredCount ? now() : null;
    }
    syncProjectCompletion(t.project_id);
    save(); return clone(t);
  }
  function setProjectComplete(id, done) {
    var p = find(db.projects, id);
    if (!p || p.archived_at) throw new Error('المشروع غير موجود أو مؤرشف');
    if (typeof done !== 'boolean') throw new Error('حالة المشروع غير صالحة');
    p.completed_at = done ? (p.completed_at || now()) : null;
    save(); return clone(p);
  }

  /* ===== القيم والأهداف ===== */
  function getValues() { return clone(active(db.values)); }
  function addValue(b) {
    var name = String(b.name || '').trim();
    if (!name) throw new Error('اسم القيمة مطلوب');
    var v = { id: uid(), name: name, notes: String(b.notes || ''), created_at: now(), archived_at: null };
    db.values.push(v); save(); return clone(v);
  }
  function updateValue(id, b) {
    b = b || {};
    var v = find(db.values, id);
    if (!v || v.archived_at) throw new Error('القيمة غير موجودة أو مؤرشفة');
    var nextName = b.name === undefined ? v.name : String(b.name || '').trim();
    if (!nextName) throw new Error('اسم القيمة مطلوب');
    v.name = nextName;
    if (b.notes !== undefined) v.notes = String(b.notes || '');
    save(); return clone(v);
  }
  function archiveValue(id) {
    var value = find(db.values, id);
    if (!value || value.archived_at) throw new Error('القيمة غير موجودة أو مؤرشفة');
    value.archived_at = now();
    save();
  }
  function goalOrder(a, b) {
    return num(a.sort, 0) - num(b.sort, 0) ||
      String(a.created_at || '').localeCompare(String(b.created_at || '')) ||
      String(a.id || '').localeCompare(String(b.id || ''));
  }
  function reflowDurationGoals() {
    var cursor = validDateString(db.settings.plan_start) ? db.settings.plan_start : todayStr();
    active(db.goals).filter(function (g) { return g.schedule_mode === 'duration'; })
      .sort(goalOrder).forEach(function (g) {
        var duration = checkedGoalDuration(g.duration_days || (dayDiff(g.start_date || cursor, g.end_date || addDays(cursor, 6)) + 1));
        g.duration_days = duration;
        g.start_date = cursor;
        g.end_date = addDays(cursor, duration - 1);
        cursor = addDays(g.end_date, 1);
      });
  }
  function getGoals() {
    return active(db.goals).slice().sort(goalOrder).map(function (g) {
      var v = find(db.values, g.value_id);
      return {
        id: g.id, value_id: g.value_id || null, value_name: v ? v.name : '',
        title: g.title, why: g.why || '', measure: g.measure || '',
        start_date: g.start_date || '', end_date: g.end_date || '',
        schedule_mode: g.schedule_mode || 'range', sort: num(g.sort, 0),
        duration_days: g.schedule_mode === 'undated' ? null : Math.max(1, num(g.duration_days, dayDiff(g.start_date || todayStr(), g.end_date || addDays(g.start_date || todayStr(), 6)) + 1)),
        week: g.week || 1, duration: g.duration || 'days', weeks: g.weeks || 1,
        created_at: g.created_at,
        projects: active(db.projects).filter(function (p) { return p.goal_id === g.id; }).length,
        evals: db.goal_evals.filter(function (e) { return String(e.goal_id) === String(g.id); }).length,
        last_score: (function () {
          var latest = db.goal_evals.filter(function (e) { return String(e.goal_id) === String(g.id); })
            .sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); })[0];
          return latest ? num(latest.score, 0) : null;
        })()
      };
    });
  }
  function nextGoalSort() {
    return db.goals.reduce(function (max, g) { return Math.max(max, num(g.sort, 0)); }, 0) + 100;
  }
  function addGoal(b) {
    b = b || {};
    var title = String(b.title || '').trim();
    if (!title) throw new Error('عنوان الهدف مطلوب');
    if (b.value_id) {
      var linkedValue = find(db.values, b.value_id);
      if (!linkedValue || linkedValue.archived_at) throw new Error('القيمة المرتبطة بالهدف غير موجودة أو مؤرشفة');
    }
    var scheduleMode = b.schedule_mode === undefined
      ? 'range' : checkedChoice(b.schedule_mode, ['duration', 'range', 'undated'], 'طريقة توزيع الهدف', 'range');
    var goalWeek = b.week === undefined ? 1 : checkedGoalDuration(b.week);
    var goalWeeks = b.weeks === undefined ? 1 : checkedGoalDuration(b.weeks);
    var start = '', duration = 0, end = '';
    if (scheduleMode !== 'undated') {
      start = scheduleMode === 'duration'
        ? (validDateString(db.settings.plan_start) ? db.settings.plan_start : todayStr())
        : String(b.start_date || todayStr()).slice(0, 10);
      if (scheduleMode === 'duration') {
        duration = checkedGoalDuration(b.duration_days === undefined ? 7 : b.duration_days);
        end = addDays(start, duration - 1);
      } else {
        end = String(b.end_date || addDays(start, b.duration_days === undefined ? 6 : checkedGoalDuration(b.duration_days) - 1)).slice(0, 10);
        duration = validateGoalRange(start, end);
      }
    }
    var g = {
      id: uid(), value_id: b.value_id ? String(b.value_id) : null, title: title,
      why: String(b.why || ''), measure: String(b.measure || ''),
      schedule_mode: scheduleMode, duration_days: duration, sort: nextGoalSort(),
      start_date: start, end_date: end,
      week: goalWeek, duration: b.duration || 'days', weeks: goalWeeks,
      created_at: now(), archived_at: null
    };
    db.goals.push(g);
    if (scheduleMode === 'duration') reflowDurationGoals();
    save(); return clone(g);
  }
  function updateGoal(id, b) {
    b = b || {};
    var g = find(db.goals, id);
    if (!g || g.archived_at) throw new Error('الهدف غير موجود');
    if (b.value_id) {
      var linkedValue = find(db.values, b.value_id);
      if (!linkedValue || linkedValue.archived_at) throw new Error('القيمة المرتبطة بالهدف غير موجودة أو مؤرشفة');
    }
    var nextTitle = b.title === undefined ? null : String(b.title || '').trim();
    if (nextTitle !== null && !nextTitle) throw new Error('عنوان الهدف مطلوب');
    var scheduleMode = b.schedule_mode === undefined
      ? (g.schedule_mode || 'range')
      : checkedChoice(b.schedule_mode, ['duration', 'range', 'undated'], 'طريقة توزيع الهدف', 'range');
    var nextWeek = b.week === undefined ? null : checkedGoalDuration(b.week);
    var nextWeeks = b.weeks === undefined ? null : checkedGoalDuration(b.weeks);
    var start = '', duration = 0, end = '';
    if (scheduleMode !== 'undated') {
      start = b.start_date !== undefined ? String(b.start_date) : String(g.start_date || todayStr());
      if (!validDateString(start)) throw new Error('تاريخ بداية الهدف غير صالح');
      if (scheduleMode === 'duration') {
        duration = checkedGoalDuration(b.duration_days !== undefined
          ? b.duration_days : (g.duration_days || dayDiff(start, g.end_date || addDays(start, 6)) + 1));
        end = addDays(start, duration - 1);
      } else {
        end = b.end_date !== undefined ? String(b.end_date) : String(g.end_date || addDays(start, (g.duration_days || 7) - 1));
        duration = validateGoalRange(start, end);
      }
    }
    if (nextTitle !== null) g.title = nextTitle;
    ['why','measure','duration'].forEach(function (k) { if (b[k] !== undefined) g[k] = b[k]; });
    g.schedule_mode = scheduleMode;
    g.duration_days = duration;
    g.start_date = start;
    g.end_date = end;
    if (b.value_id !== undefined) g.value_id = b.value_id ? String(b.value_id) : null;
    if (nextWeek !== null) g.week = nextWeek;
    if (nextWeeks !== null) g.weeks = nextWeeks;
    if (scheduleMode === 'duration') reflowDurationGoals();
    save(); return clone(g);
  }
  function reorderGoals(ids) {
    if (!Array.isArray(ids)) throw new Error('قائمة ترتيب الأهداف غير صالحة');
    var activeGoals = active(db.goals);
    var seen = Object.create(null);
    var ordered = [];
    ids.forEach(function (id) {
      var goal = activeGoals.find(function (g) { return String(g.id) === String(id); });
      if (goal && !seen[String(goal.id)]) {
        seen[String(goal.id)] = true;
        ordered.push(goal);
      }
    });
    activeGoals.filter(function (g) { return !seen[String(g.id)]; }).sort(goalOrder).forEach(function (g) { ordered.push(g); });
    ordered.forEach(function (g, index) { g.sort = (index + 1) * 100; });
    reflowDurationGoals();
    save();
    return clone(getGoals());
  }
  function autoScheduleGoals() {
    reflowDurationGoals();
    save();
    return clone(getGoals());
  }
  function archiveGoal(id) {
    var goal = find(db.goals, id);
    if (!goal || goal.archived_at) throw new Error('الهدف غير موجود أو مؤرشف');
    goal.archived_at = now();
    save();
  }
  function getGoalEvals(goalId) {
    return db.goal_evals.filter(function (e) { return !goalId || String(e.goal_id) === String(goalId); })
      .sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); }).map(clone);
  }
  function addGoalEval(b) {
    if (!b.goal_id) throw new Error('الهدف مطلوب');
    var goal = find(db.goals, b.goal_id);
    if (!goal || goal.archived_at) throw new Error('الهدف غير موجود أو مؤرشف');
    var score = Number(b.score);
    if (!Number.isFinite(score) || score < 0 || score > 100) throw new Error('النسبة يجب أن تكون بين 0 و 100');
    var date = String(b.date || todayStr());
    if (!validDateString(date)) throw new Error('تاريخ التقييم غير صالح');
    var e = { id: uid(), goal_id: String(b.goal_id), date: date, score: score, notes: String(b.notes || ''), created_at: now() };
    db.goal_evals.push(e); save(); return clone(e);
  }

  /* ===== العادات ===== */
  function getHabits() { return clone(active(db.habits)); }
  function addHabit(b) {
    b = b || {};
    var title = String(b.title || '').trim();
    if (!title) throw new Error('عنوان العادة مطلوب');
    var h = { id: uid(), title: title, days: normalizeDays(b.days), sort: nextSort(db.habits), archived_at: null };
    db.habits.push(h); save(); return clone(h);
  }
  function updateHabit(id, b) {
    b = b || {};
    var h = find(db.habits, id);
    if (!h || h.archived_at) throw new Error('العادة غير موجودة أو مؤرشفة');
    var nextDays = b.days === undefined ? null : normalizeDays(b.days);
    if (b.title !== undefined) h.title = String(b.title || '').trim() || h.title;
    if (nextDays !== null) h.days = nextDays;
    save(); return clone(h);
  }
  function archiveHabit(id) {
    var h = find(db.habits, id);
    if (!h || h.archived_at) throw new Error('العادة غير موجودة أو مؤرشفة');
    h.archived_at = now();
    save();
  }

  /* ===== كسر الحدود ===== */
  function getBarriers() {
    var hosts = clone(active(db.barrier_hosts));
    var limit = num(db.settings.barrier_limit, 5), today = todayStr();
    hosts.forEach(function (h) {
      h.tasks = db.barrier_tasks.filter(function (t) { return t.host_id === h.id && !t.archived_at; })
        .sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); })
        .map(function (t) {
          return {
            id: t.id, category: t.category, title: t.title, reminder: t.reminder,
            cycle: t.cycle || 'يومي', days: t.days || '', used_at: t.used_at || null,
            used_date: t.used_date || null, available: barrierTaskAvailable(t, today)
          };
        });
      h.remaining = h.tasks.filter(function (task) { return task.available; }).length;
      h.limit = limit;
    });
    return hosts;
  }
  function addBarrierHost(b) {
    b = b || {};
    var title = String(b.title || '').trim();
    if (!title) throw new Error('اسم الحاجز مطلوب');
    var h = { id: uid(), title: title, sort: nextSort(db.barrier_hosts), created_at: now(), archived_at: null, used_at: null };
    db.barrier_hosts.push(h); save(); return clone(h);
  }
  function addBarrierTask(hostId, b) {
    b = b || {};
    var host = find(db.barrier_hosts, hostId);
    if (!host || host.archived_at) throw new Error('الحاجز غير موجود أو مؤرشف');
    var title = String(b.title || '').trim();
    if (!title) throw new Error('عنوان المهمة مطلوب');
    var category = checkedChoice(b.category, ['عام', 'خوف', 'تسويف', 'طاقة'], 'تصنيف الحاجز', 'عام');
    var taskCycle = checkedChoice(b.cycle, ['يومي', 'أسبوعي', 'مرة واحدة'], 'دورة الحاجز', 'يومي');
    var reminder = String(b.reminder || '');
    if (reminder.length > 1000) throw new Error('التذكير أطول من الحد المسموح');
    var taskDays = normalizeDays(b.days);
    var t = {
      id: uid(), host_id: String(hostId), category: category, title: title,
      reminder: reminder, cycle: taskCycle, days: taskDays,
      sort: nextSort(db.barrier_tasks), used_at: null, used_date: null
    };
    db.barrier_tasks.push(t); save(); return clone(t);
  }
  function useBarrierTask(id) {
    var t = find(db.barrier_tasks, id);
    var host = t && find(db.barrier_hosts, t.host_id);
    if (!t || t.archived_at || !host || host.archived_at) throw new Error('مهمة الحاجز غير موجودة أو مؤرشفة');
    if (!barrierTaskAvailable(t, todayStr())) throw new Error('هذه المهمة استُخدمت بالفعل خلال دورتها الحالية');
    t.used_at = now();
    t.used_date = todayStr();
    host.used_at = t.used_at;
    save();
  }
  function resetBarrierTask(id) {
    var t = find(db.barrier_tasks, id);
    var host = t && find(db.barrier_hosts, t.host_id);
    if (!t || t.archived_at || !host || host.archived_at) throw new Error('مهمة الحاجز غير موجودة أو مؤرشفة');
    if (!t.used_at) throw new Error('مهمة الحاجز غير مستخدمة حالياً');
    t.used_at = null;
    t.used_date = null;
    save();
  }

  /* ===== المؤقت والجلسات ===== */
  function addSession(b) {
    b = b || {};
    var sessionDate = String(b.date || todayStr());
    if (!validDateString(sessionDate)) throw new Error('تاريخ الجلسة غير صالح');
    var sessionMode = checkedChoice(b.mode, ['pomodoro', 'ninety', 'countdown', 'alarm', 'short', 'long'], 'نوع الجلسة', 'pomodoro');
    var actualSeconds = b.actual_seconds !== undefined
      ? Number(b.actual_seconds)
      : (b.minutes !== undefined ? Number(b.minutes) * 60 : 0);
    if (!Number.isFinite(actualSeconds) || actualSeconds < 0) throw new Error('مدة الجلسة الفعلية غير صالحة');
    var plannedSeconds = b.planned_seconds !== undefined
      ? Number(b.planned_seconds)
      : (b.planned !== undefined ? Number(b.planned) * 60 : actualSeconds);
    if (!Number.isFinite(plannedSeconds) || plannedSeconds < 0) throw new Error('مدة الجلسة المخططة غير صالحة');
    var projectId = b.project_id ? String(b.project_id) : null;
    if (projectId && !find(db.projects, projectId)) throw new Error('المشروع المرتبط بالجلسة غير موجود');
    var taskId = b.task_id ? String(b.task_id) : null;
    if (taskId && !find(db.tasks, taskId)) throw new Error('المهمة المرتبطة بالجلسة غير موجودة');
    var completed = 1;
    if (b.completed !== undefined) {
      if (b.completed === true || b.completed === 1 || b.completed === '1') completed = 1;
      else if (b.completed === false || b.completed === 0 || b.completed === '0') completed = 0;
      else throw new Error('حالة إكمال الجلسة غير صالحة');
    }
    var s = {
      id: uid(), date: sessionDate, mode: sessionMode,
      minutes: actualSeconds / 60, planned: plannedSeconds / 60,
      actual_seconds: actualSeconds, planned_seconds: plannedSeconds,
      project_id: projectId, task_id: taskId,
      title: String(b.title || ''), completed: completed,
      created_at: now()
    };
    db.sessions.push(s); save(); return clone(s);
  }
  function getSessions(limit) {
    return db.sessions.slice().sort(function (a, b) {
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    })
      .slice(0, limit || 50).map(function (s) {
        var minutes = num(s.minutes, 0);
        var planned = num(s.planned, minutes);
        return {
          id: s.id, date: s.date, mode: s.mode, minutes: minutes,
          planned: planned,
          actual_seconds: s.actual_seconds === undefined ? minutes * 60 : num(s.actual_seconds, 0),
          planned_seconds: s.planned_seconds === undefined ? planned * 60 : num(s.planned_seconds, 0),
          completed: s.completed !== 0,
          project_id: s.project_id || null, project_name: projectName(s.project_id),
          task_id: s.task_id || null, title: s.title || ''
        };
      });
  }
  function getDesires() {
    return active(db.desires).map(function (d) {
      var linked = find(db.challenges, d.challenge_id);
      /* An archived or missing challenge no longer blocks an otherwise earned reward.
         Keep the stored historical ID so restoring that challenge restores the link too. */
      var c = linked && !linked.archived_at ? linked : null;
      return {
        id: d.id, text: d.text, week_start: d.week_start || weekStart(todayStr()),
        target_pct: num(d.target_pct, 80), challenge_id: c ? d.challenge_id : null,
        challenge_title: c ? c.title : '', challenge_done: c ? !!c.done_at : false,
        archived_at: d.archived_at || null
      };
    });
  }
  function addDesire(b) {
    b = b || {};
    var text = String(b.text || '').trim();
    if (!text) throw new Error('الرغبة مطلوبة');
    var rawTarget = b.target_pct === undefined ? 80 : Number(b.target_pct);
    if (!Number.isInteger(rawTarget) || rawTarget < 1 || rawTarget > 100) {
      throw new Error('النسبة المستهدفة يجب أن تكون عدداً صحيحاً بين 1 و100');
    }
    var weekStartDate = String(b.week_start || weekStart(todayStr()));
    if (!validDateString(weekStartDate)) throw new Error('تاريخ بداية أسبوع الرغبة غير صالح');
    if (b.challenge_id) {
      var linkedChallenge = find(db.challenges, b.challenge_id);
      if (!linkedChallenge || linkedChallenge.archived_at) throw new Error('التحدي المرتبط بالرغبة غير موجود أو مؤرشف');
    }
    var d = {
      id: uid(), text: text, week_start: weekStartDate,
      target_pct: rawTarget, challenge_id: b.challenge_id ? String(b.challenge_id) : null,
      archived_at: null
    };
    db.desires.push(d); save(); return clone(d);
  }
  function archiveDesire(id) {
    var desire = find(db.desires, id);
    if (!desire || desire.archived_at) throw new Error('الرغبة غير موجودة أو مؤرشفة');
    desire.archived_at = now();
    save();
  }

  /* ===== التحديات ===== */
  function getChallenges() {
    return active(db.challenges).map(function (c) {
      var left = c.end ? dayDiff(todayStr(), c.end) : null;
      return {
        id: c.id, title: c.title, task_id: c.task_id || null,
        task_title: c.task_title || (function () {
          var t = find(db.tasks, c.task_id) || find(db.project_tasks, c.task_id) || find(db.projects, c.task_id);
          return t ? (t.title || t.name || '') : '';
        })(), days: num(c.days, 30),
        start: c.start || '', end: c.end || '', left: left == null ? null : Math.max(0, left),
        done: !!c.done_at, done_at: c.done_at || null, created_at: c.created_at
      };
    });
  }
  function validChallengeTaskReference(taskId) {
    if (taskId == null || taskId === '') return true;
    var id = String(taskId);
    var dailyTask = find(db.tasks, id);
    if (dailyTask && !dailyTask.archived_at) return true;
    var projectTask = find(db.project_tasks, id);
    if (projectTask && !projectTask.archived_at) {
      var owner = find(db.projects, projectTask.project_id);
      return !!(owner && !owner.archived_at);
    }
    var project = find(db.projects, id);
    return !!(project && !project.archived_at);
  }
  function addChallenge(b) {
    b = b || {};
    var title = String(b.title || '').trim();
    if (!title) throw new Error('عنوان التحدي مطلوب');
    var rawDays = b.days === undefined ? 30 : Number(b.days);
    if (!Number.isInteger(rawDays) || rawDays < 1 || rawDays > 36525) {
      throw new Error('مدة التحدي يجب أن تكون عدداً صحيحاً بين يوم واحد و100 سنة');
    }
    var start = String(b.start || todayStr());
    if (!validDateString(start)) throw new Error('تاريخ بداية التحدي غير صالح');
    var end = String(b.end || addDays(start, rawDays - 1));
    if (!validDateString(end) || end < start) throw new Error('تاريخ نهاية التحدي غير صالح');
    if (b.task_id && !validChallengeTaskReference(b.task_id)) {
      throw new Error('المهمة المرتبطة بالتحدي غير موجودة أو مؤرشفة');
    }
    var c = {
      id: uid(), title: title, task_id: b.task_id ? String(b.task_id) : null, task_title: String(b.task_title || ''), days: rawDays,
      start: start, end: end,
      done_at: null, created_at: now(), archived_at: null
    };
    db.challenges.push(c); save(); return clone(c);
  }
  function updateChallenge(id, b) {
    b = b || {};
    var c = find(db.challenges, id);
    if (!c || c.archived_at) throw new Error('التحدي غير موجود');
    if (b.task_id && !validChallengeTaskReference(b.task_id)) {
      throw new Error('المهمة المرتبطة بالتحدي غير موجودة أو مؤرشفة');
    }
    var nextTitle = b.title === undefined ? null : String(b.title || '').trim();
    if (nextTitle !== null && !nextTitle) throw new Error('عنوان التحدي مطلوب');
    var nextDays = b.days === undefined ? c.days : Number(b.days);
    if (!Number.isInteger(nextDays) || nextDays < 1 || nextDays > 36525) {
      throw new Error('مدة التحدي يجب أن تكون عدداً صحيحاً بين يوم واحد و100 سنة');
    }
    var nextEnd = b.days === undefined ? c.end : addDays(c.start || todayStr(), nextDays - 1);
    if (!validDateString(c.start || todayStr()) || !validDateString(nextEnd) || nextEnd < c.start) {
      throw new Error('نطاق تاريخ التحدي غير صالح');
    }
    if (nextTitle !== null) c.title = nextTitle;
    if (b.task_title !== undefined) c.task_title = String(b.task_title || '');
    if (b.task_id !== undefined) c.task_id = b.task_id ? String(b.task_id) : null;
    if (b.days !== undefined) {
      c.days = nextDays;
      c.end = nextEnd;
    }
    save(); return clone(c);
  }
  function toggleChallenge(id, done) {
    var c = find(db.challenges, id);
    if (!c || c.archived_at) throw new Error('التحدي غير موجود أو مؤرشف');
    if (typeof done !== 'boolean') throw new Error('حالة التحدي غير صالحة');
    c.done_at = done ? now() : null;
    save(); return clone(c);
  }
  function archiveChallenge(id) {
    var c = find(db.challenges, id);
    if (!c || c.archived_at) throw new Error('التحدي غير موجود أو مؤرشف');
    c.archived_at = now();
    save();
  }

  /* ===== التجارب والتصنيفات ===== */
  function getExperiences(category, goalId) {
    var stored = active(db.experiences).filter(function (e) {
      return (!category || e.category === category) && (!goalId || String(e.goal_id) === String(goalId));
    }).map(function (e) {
      var item = clone(e); item.record_source = 'experience'; return item;
    });
    /* الأفكار والمعرفة تبقى في سجل التدوين الأصلي وتُعرض هنا كرابط مشتق فقط. */
    var linked = active(db.journal).filter(function (j) {
      return (j.type === 'فكرة' || j.type === 'معرفة') &&
        (!category || (j.type === 'فكرة' ? 'أفكار وأجوبة' : 'معرفة') === category) && !goalId;
    }).map(function (j) {
      return {
        id: j.id, title: j.title || j.type, body: j.body || '',
        category: j.type === 'فكرة' ? 'أفكار وأجوبة' : 'معرفة',
        goal_id: null, tags: j.tags || '', created_at: j.created_at || '',
        record_source: 'journal', source_space: j.space || 'وعي ذاتي'
      };
    });
    return stored.concat(linked).sort(function (a, b) {
      return (b.created_at || '').localeCompare(a.created_at || '');
    });
  }
    function addExperience(b) {
    var title = String(b.title || '').trim();
    if (!title) throw new Error('عنوان التجربة مطلوب');
    if (b.goal_id) {
      var linkedGoal = find(db.goals, b.goal_id);
      if (!linkedGoal || linkedGoal.archived_at) throw new Error('الهدف المرتبط بالتجربة غير موجود أو مؤرشف');
    }
    var e = {
      id: uid(), title: title, body: String(b.body || ''), category: b.category || 'تجربة',
      goal_id: b.goal_id ? String(b.goal_id) : null, tags: String(b.tags || ''),
      created_at: now(), archived_at: null
    };
    db.experiences.push(e); save(); return clone(e);
  }
  function archiveExperience(id) {
    var e = find(db.experiences, id);
    if (e) {
      if (e.archived_at) throw new Error('التجربة مؤرشفة بالفعل');
      e.archived_at = now();
      save();
      return;
    }
    var journalRecord = find(db.journal, id);
    if (journalRecord && (journalRecord.type === 'فكرة' || journalRecord.type === 'معرفة')) {
      if (journalRecord.archived_at) throw new Error('التجربة مؤرشفة بالفعل');
      journalRecord.archived_at = now();
      save();
      return;
    }
    throw new Error('التجربة غير موجودة');
  }

  /* ===== يوم العطلة ===== */
  function getRestTasks() { return clone(active(db.rest_tasks)); }
  function addRestTask(b) {
    var title = String(b.title || '').trim();
    if (!title) throw new Error('عنوان المهمة مطلوب');
    var r = { id: uid(), title: title, sort: nextSort(db.rest_tasks), archived_at: null };
    db.rest_tasks.push(r); save(); return clone(r);
  }
  function archiveRestTask(id) {
    var r = find(db.rest_tasks, id);
    if (!r || r.archived_at) throw new Error('مهمة العطلة غير موجودة أو مؤرشفة');
    var at = now();
    r.archived_at = at;
    db.tasks.forEach(function (task) {
      if (task.source === 'rest' && String(task.src_id) === String(id) &&
          task.date === todayStr() && !task.archived_at) {
        task.archived_at = at;
        task.archived_with_rest_task = String(id);
      }
    });
    save();
  }

  /* ===== التدوين والمعرفة ===== */
  function getJournal(type, space) {
    var out = db.journal.filter(function (x) {
      return !x.archived_at && (!type || x.type === type) && (!space || x.space === space);
    }).map(function (x) {
      var c = clone(x); c.source = 'journal'; c.source_id = c.id; return c;
    });
    if ((!type || type === 'التقاط') && (!space || space === 'وعي ذاتي')) {
      active(db.captures).forEach(function (c) {
        out.push({
          id: 'cap-' + c.id, date: c.date, type: 'التقاط', title: 'التقاط سريع',
          body: c.text, mood: '', created_at: c.created_at, source: 'capture', source_id: c.id
        });
      });
    }
    return out.sort(function (a, b) {
      return (b.date || '').localeCompare(a.date || '') || (b.created_at || '').localeCompare(a.created_at || '');
    });
  }
  function syncJournalTaskForDate(date, resetWhenEmpty) {
    var activeEntry = db.journal.some(function (entry) {
      return entry.date === date && entry.type === 'يومية' && !entry.archived_at;
    });
    var task = db.tasks.find(function (item) {
      return item.date === date && item.source === 'journal' && !item.archived_at;
    });
    if (!task) return;
    if (activeEntry) task.done = 1;
    else if (resetWhenEmpty) task.done = 0;
  }
  function addJournal(b) {
    b = b || {};
    var body = String(b.body || '').trim();
    if (!body) throw new Error('المحتوى مطلوب');
    var journalDate = String(b.date || todayStr());
    if (!validDateString(journalDate)) throw new Error('تاريخ التدوينة غير صالح');
    var journalType = checkedChoice(b.type, [
      'يومية', 'مشاعر', 'قرار', 'فكرة', 'معرفة', 'مراجعة أسبوعية', 'مراجعة شهرية'
    ], 'نوع التدوينة', 'يومية');
    var journalSpace = checkedChoice(b.space, [
      'وعي ذاتي', 'تجميع معرفة', 'مشاريع'
    ], 'مساحة التدوينة', 'وعي ذاتي');
    var periodDay = null;
    if (b.period_day != null) {
      periodDay = Number(b.period_day);
      if (!Number.isInteger(periodDay) || periodDay < 1 || periodDay > 36525) {
        throw new Error('يوم الفترة يجب أن يكون عدداً صحيحاً بين 1 و36525');
      }
    }
    var periodStart = String(b.period_start || '');
    var periodEnd = String(b.period_end || '');
    if (periodStart && !validDateString(periodStart)) throw new Error('تاريخ بداية الفترة غير صالح');
    if (periodEnd && !validDateString(periodEnd)) throw new Error('تاريخ نهاية الفترة غير صالح');
    if (periodStart && periodEnd && periodEnd < periodStart) throw new Error('نهاية الفترة تسبق بدايتها');
    var j = {
      id: uid(), date: journalDate, type: journalType,
      title: String(b.title || ''), body: body, mood: String(b.mood || ''),
      space: journalSpace, tags: String(b.tags || ''),
      period_day: periodDay,
      period_start: periodStart, period_end: periodEnd,
      created_at: now()
    };
    db.journal.push(j);
    if (j.type === 'يومية') syncJournalTaskForDate(j.date, false);
    save(); return clone(j);
  }
  function archiveJournal(id) {
    var key = String(id);
    if (key.indexOf('cap-') === 0) {
      var capture = find(db.captures, key.slice(4));
      if (!capture || capture.archived_at) throw new Error('الالتقاط غير موجود أو مؤرشف');
      capture.archived_at = now();
    } else {
      var entry = find(db.journal, key);
      if (!entry || entry.archived_at) throw new Error('التدوينة غير موجودة أو مؤرشفة');
      entry.archived_at = now();
      if (entry.type === 'يومية') syncJournalTaskForDate(entry.date, true);
    }
    save();
  }
  function deleteJournal(id) {
    var key = String(id);
    if (key.indexOf('cap-') === 0) {
      var captureId = key.slice(4);
      if (!find(db.captures, captureId)) throw new Error('الالتقاط غير موجود');
      db.captures = db.captures.filter(function (x) { return String(x.id) !== captureId; });
    } else {
      var entry = find(db.journal, key);
      if (!entry) throw new Error('التدوينة غير موجودة');
      var entryDate = entry.date;
      var wasDaily = entry.type === 'يومية';
      db.journal = db.journal.filter(function (x) { return String(x.id) !== key; });
      if (wasDaily && entryDate) syncJournalTaskForDate(entryDate, true);
    }
    save();
  }

  /* ===== المكتبة ===== */
  function getLibrary() { return clone(active(db.library)); }
  function archiveLibrary(id) {
    var library = find(db.library, id);
    if (!library || library.archived_at) throw new Error('المصدر غير موجود أو مؤرشف');
    library.archived_at = now();
    save();
  }
  function normalizedLibraryProjectIds(value) {
    if (value == null) return [];
    if (!Array.isArray(value)) throw new Error('قائمة المشاريع المرتبطة بالمصدر غير صالحة');
    var seen = Object.create(null);
    return value.map(function (raw) {
      var id = String(raw == null ? '' : raw).trim();
      if (!id) throw new Error('معرّف مشروع مرتبط غير صالح');
      var project = find(db.projects, id);
      if (!project || project.archived_at) throw new Error('المشروع المرتبط بالمصدر غير موجود أو مؤرشف');
      return String(project.id);
    }).filter(function (id) {
      if (seen[id]) return false;
      seen[id] = true;
      return true;
    });
  }
  function addLibrary(b) {
    b = b || {};
    var title = String(b.title || '').trim();
    if (!title) throw new Error('العنوان مطلوب');
    var projectIds = normalizedLibraryProjectIds(b.project_ids);
    var l = {
      id: uid(), title: title, kind: b.kind || 'كتاب', tags: String(b.tags || ''),
      notes: String(b.notes || ''), link: String(b.link || ''),
      author: String(b.author || ''), rating: Math.min(5, Math.max(0, num(b.rating, 0))),
      summary: String(b.summary || ''), cover: String(b.cover || ''),
      file: String(b.file || ''), file_name: String(b.file_name || ''), video_url: String(b.video_url || ''),
      completed_at: null,
      project_ids: projectIds, created_at: now()
    };
    db.library.push(l);
    (l.project_ids || []).forEach(function (pid) {
      var p = find(db.projects, pid);
      if (p) { p.library_ids = p.library_ids || []; if (p.library_ids.indexOf(l.id) < 0) p.library_ids.push(l.id); }
    });
    save(); return clone(l);
  }
  function updateLibrary(id, b) {
    b = b || {};
    var l = find(db.library, id);
    if (!l || l.archived_at) throw new Error('المصدر غير موجود أو مؤرشف');
    var nextTitle = b.title === undefined ? l.title : String(b.title || '').trim();
    if (!nextTitle) throw new Error('عنوان المصدر مطلوب');
    var nextProjectIds = b.project_ids === undefined ? null : normalizedLibraryProjectIds(b.project_ids);
    l.title = nextTitle;
    ['kind','tags','notes','link','author','summary','cover','file','file_name','video_url'].forEach(function (k) {
      if (b[k] !== undefined) l[k] = String(b[k] == null ? '' : b[k]);
    });
    if (b.rating !== undefined) l.rating = Math.min(5, Math.max(0, num(b.rating, 0)));
    if (nextProjectIds !== null) {
      var next = nextProjectIds;
      db.projects.forEach(function (p) {
        p.library_ids = p.library_ids || [];
        var has = p.library_ids.indexOf(l.id) >= 0, want = next.indexOf(String(p.id)) >= 0;
        if (want && !has) p.library_ids.push(l.id);
        if (!want && has) p.library_ids = p.library_ids.filter(function (x) { return String(x) !== String(l.id); });
      });
      l.project_ids = next;
    }
    save(); return clone(l);
  }
  function toggleLibraryComplete(id) {
    var library = find(db.library, id);
    if (!library || library.archived_at) throw new Error('المصدر غير موجود أو مؤرشف');
    library.completed_at = library.completed_at ? null : now();
    save(); return clone(library);
  }
  function deleteLibrary(id) {
    var library = find(db.library, id);
    if (!library) throw new Error('المصدر غير موجود');
    db.library = db.library.filter(function (item) { return String(item.id) !== String(id); });
    db.projects.forEach(function (project) {
      project.library_ids = (project.library_ids || []).filter(function (linkedId) { return String(linkedId) !== String(id); });
      (project.study || []).forEach(function (subject) {
        subject.library_ids = (subject.library_ids || []).filter(function (linkedId) { return String(linkedId) !== String(id); });
      });
    });
    save();
  }

  /* ===== الالتقاط السريع ===== */
  function addCapture(text) {
    var t = String(text || '').trim();
    if (!t) throw new Error('لا يوجد نص للحفظ');
    var c = { id: uid(), date: todayStr(), text: t, converted: 0, converted_to: '', created_at: now() };
    db.captures.push(c); save(); return clone(c);
  }
  function getCaptures() { return clone(active(db.captures).slice().reverse().slice(0, 30)); }
  function archiveCapture(id) {
    var capture = find(db.captures, id);
    if (!capture || capture.archived_at) throw new Error('الالتقاط غير موجود');
    capture.archived_at = now();
    save();
    return clone(capture);
  }
  function convertCapture(id, destination) {
    var c = find(db.captures, id);
    if (!c || c.archived_at) throw new Error('الالتقاط غير موجود أو مؤرشف');
    var first = String(c.text).split('\n')[0].trim().slice(0, 120) || 'ملاحظة سريعة';
    var entryId = uid(), createdAt = now(), today = todayStr(), record;
    if (destination === 'مهمة') {
      record = {
        id: entryId, date: today, title: first, desc: c.text, project_id: null,
        source: 'manual', done: 0, carried: 0, subs: [], subs_mode: 'sequence', subs_source: '',
        sort: nextSort(db.tasks.filter(function (t) { return t.date === today; })),
        created_at: createdAt, archived_at: null
      };
      db.tasks.push(record);
    } else if (destination === 'فكرة' || destination === 'مشاعر') {
      record = {
        id: entryId, date: today, type: destination, title: first, body: c.text,
        mood: '', space: 'وعي ذاتي', tags: '', created_at: createdAt, archived_at: null
      };
      db.journal.push(record);
    } else if (destination === 'تجربة') {
      record = {
        id: entryId, title: first, body: c.text, category: 'تجربة',
        goal_id: null, tags: '', created_at: createdAt, archived_at: null
      };
      db.experiences.push(record);
    } else if (destination === 'مشروع') {
      record = {
        id: entryId, name: first, type: 'عام', goal_id: null, notes: c.text,
        color: '#B85C38', link: '', summary: '', subjects: '', author: '', rating: 0,
        cover: '', file: '', file_name: '', video_url: '', completed_at: null, study: [],
        duration: 0, start_date: today, flow: 'sequence', library_ids: [],
        active: 1, sort: nextSort(db.projects), focused: false,
        created_at: createdAt, archived_at: null
      };
      db.projects.push(record);
    } else if (destination === 'معلومة') {
      record = {
        id: entryId, title: first, kind: 'مرجع', tags: '', notes: c.text,
        link: '', author: '', rating: 0, summary: '', cover: '', file: '',
        file_name: '', video_url: '', completed_at: null, project_ids: [],
        created_at: createdAt, archived_at: null
      };
      db.library.push(record);
    } else {
      throw new Error('جهة التحويل غير معروفة');
    }
    db.captures = db.captures.filter(function (item) { return String(item.id) !== String(c.id); });
    save();
    return clone(record);
  }

  /* ===== الإحصائيات ===== */
  function habitOccurrenceCountsForDate(occurrence, date) {
    if (!occurrence || occurrence.date !== date) return false;
    var habit = find(db.habits, occurrence.habit_id);
    if (!habit) return true; // Keep legacy orphaned history visible rather than silently deleting it.
    if (!habit.archived_at) return true;
    var archivedAt = new Date(habit.archived_at);
    if (!Number.isFinite(archivedAt.getTime())) return false;
    return date < todayStr(archivedAt);
  }
  function calculateDayCompletion(date) {
    var tasks = db.tasks.filter(function (t) { return t.date === date && !t.archived_at; });
    var habits = db.habit_occ.filter(function (o) { return habitOccurrenceCountsForDate(o, date); });
    var total = tasks.length + habits.length;
    var done = tasks.filter(function (t) { return t.done; }).length + habits.filter(function (o) { return o.done; }).length;
    var sessions = db.sessions.filter(function (session) { return session.date === date; });
    var isBreak = function (session) { return ['break', 'short', 'long', 'short_break', 'long_break'].indexOf(session.mode) >= 0; };
    var durationSeconds = function (session) {
      return session.actual_seconds === undefined
        ? Math.max(0, num(session.minutes, 0) * 60)
        : Math.max(0, num(session.actual_seconds, 0));
    };
    var focusSeconds = sessions.filter(function (session) { return !isBreak(session); })
      .reduce(function (sum, session) { return sum + durationSeconds(session); }, 0);
    var breakSessions = sessions.filter(isBreak);
    var breakSeconds = breakSessions.reduce(function (sum, session) { return sum + durationSeconds(session); }, 0);
    var subs = tasks.reduce(function (a, t) {
      var required = (t.subs || []).filter(function (s) { return !s.optional; });
      a.total += required.length;
      a.done += required.filter(function (s) { return s.done; }).length;
      return a;
    }, { total: 0, done: 0 });
    return {
      date: date, total: total, done: done, pct: total ? Math.round(done / total * 100) : 0,
      minutes: Math.round(focusSeconds / 6) / 10,
      break_minutes: Math.round(breakSeconds / 6) / 10,
      focus_seconds: focusSeconds, break_seconds: breakSeconds,
      sessions: sessions.length, break_sessions: breakSessions.length, subs: subs
    };
  }
  function dayCompletion(date) {
    var target = String(date || todayStr()).slice(0, 10);
    if (target < todayStr()) {
      var saved = db.snapshots.find(function (snapshot) { return snapshot.date === target && snapshot.stats; });
      if (saved) {
        return Object.assign({
          date: target, break_minutes: 0, focus_seconds: null, break_seconds: null,
          sessions: 0, break_sessions: 0, subs: { total: 0, done: 0 }
        }, clone(saved.stats), { date: target });
      }
    }
    return calculateDayCompletion(target);
  }
  function finalizePastSnapshots(beforeDate) {
    var dates = Object.create(null);
    function collect(date) {
      var value = String(date || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(value) && value < beforeDate) dates[value] = true;
    }
    db.tasks.forEach(function (task) { if (!task.archived_at) collect(task.date); });
    db.habit_occ.forEach(function (occurrence) { collect(occurrence.date); });
    db.sessions.forEach(function (session) { collect(session.date); });
    Object.keys(dates).sort().forEach(function (date) {
      var snapshot = db.snapshots.find(function (item) { return item.date === date; });
      /* لا تعِد كتابة اليوم الذي ثُبّت سابقاً؛ قد تكون بيانات مهمته تغيّرت بعد ذلك. */
      if (snapshot && snapshot.finalized_at) return;
      var finalStats = calculateDayCompletion(date);
      if (snapshot) {
        snapshot.stats = finalStats;
        snapshot.finalized_at = now();
      } else {
        db.snapshots.push({ id: uid(), date: date, stats: finalStats, created_at: now(), finalized_at: now() });
      }
    });
  }
  function getSnapshots() { return clone(db.snapshots.slice().sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); })); }
  function saveSnapshot() {
    var t = todayStr();
    var current = db.snapshots.find(function (s) { return s.date === t; });
    if (current) current.stats = dayCompletion(t);
    else db.snapshots.push({ id: uid(), date: t, stats: dayCompletion(t), created_at: now() });
    save();
  }
  function planDayForDate(date) {
    var start = db.settings.plan_start || todayStr();
    var target = String(date || todayStr()).slice(0, 10);
    return Math.max(1, dayDiff(start, target) + 1);
  }
  function planDay() {
    return planDayForDate(todayStr());
  }
  function reviewTypeForDate(date) {
    var day = planDayForDate(date);
    if (day % 28 === 0) return 'مراجعة شهرية';
    if (day % 7 === 0) return 'مراجعة أسبوعية';
    return '';
  }
  function hasReviewForDate(date) {
    var target = String(date || todayStr()).slice(0, 10);
    var type = reviewTypeForDate(target);
    if (!type) return false;
    return db.journal.some(function (entry) {
      return !entry.archived_at && entry.type === type &&
        entry.date === target && (entry.space || 'وعي ذاتي') === 'وعي ذاتي';
    });
  }
  function emptyPeriodStats() {
    return {
      from: '', to: '', total: 0, done: 0, pct: 0,
      minutes: 0, break_minutes: 0, sessions: 0, break_sessions: 0
    };
  }
  function periodStats(from, to) {
    if (!validDateString(from) || !validDateString(to) || to < from) {
      throw new Error('نطاق التقرير يحتوي تاريخاً غير صالح');
    }
    if (dayDiff(from, to) > 36525) throw new Error('نطاق التقرير يتجاوز 100 سنة');
    var total = 0, done = 0, focusSeconds = 0, breakSeconds = 0;
    var sessions = 0, breakSessions = 0;
    var date = from, guard = 0;
    while (date <= to && guard < 36600) {
      var day = dayCompletion(date);
      total += num(day.total, 0);
      done += num(day.done, 0);
      focusSeconds += day.focus_seconds == null ? num(day.minutes, 0) * 60 : num(day.focus_seconds, 0);
      breakSeconds += day.break_seconds == null ? num(day.break_minutes, 0) * 60 : num(day.break_seconds, 0);
      sessions += num(day.sessions, 0);
      breakSessions += num(day.break_sessions, 0);
      date = addDays(date, 1);
      guard++;
    }
    return {
      from: from, to: to, total: total, done: done,
      pct: total ? Math.round(done / total * 100) : 0,
      minutes: Math.round(focusSeconds / 6) / 10,
      break_minutes: Math.round(breakSeconds / 6) / 10,
      sessions: sessions, break_sessions: breakSessions
    };
  }
  function compareRanges(fromA, toA, fromB, toB) {
    [fromA, toA, fromB, toB].forEach(function (d) {
      if (!validDateString(String(d || ''))) throw new Error('حدد تواريخ صحيحة للفترتين');
    });
    if (fromA > toA || fromB > toB) throw new Error('تاريخ البداية يجب ألا يتجاوز تاريخ النهاية');
    return {
      a: periodStats(fromA, toA),
      b: periodStats(fromB, toB)
    };
  }
  function comparison() {
    var t = todayStr();
    var ws = weekStart(t), prevWs = addDays(ws, -7);
    var monthStart = t.slice(0, 7) + '-01';
    var previousMonthLast = monthStart === '0000-01-01' ? null : addDays(monthStart, -1);
    var previousMonthStart = previousMonthLast ? previousMonthLast.slice(0, 7) + '-01' : null;
    var yearNumber = Number(t.slice(0, 4));
    var year = padYear(yearNumber);
    var previousYear = yearNumber > 0 ? padYear(yearNumber - 1) : null;
    return {
      week: { current: periodStats(ws, t), previous: periodStats(prevWs, addDays(ws, -1)) },
      month: {
        current: periodStats(monthStart, monthEnd(monthStart)),
        previous: previousMonthStart
          ? periodStats(previousMonthStart, previousMonthLast)
          : emptyPeriodStats()
      },
      year: {
        current: periodStats(year + '-01-01', year + '-12-31'),
        previous: previousYear
          ? periodStats(previousYear + '-01-01', previousYear + '-12-31')
          : emptyPeriodStats()
      }
    };
  }
  function goalStats() {
    return active(db.goals).map(function (g) {
      var evs = db.goal_evals.filter(function (e) { return String(e.goal_id) === String(g.id); })
        .sort(function (a, b) { return (a.date || '').localeCompare(b.date || ''); });
      var first = evs.length ? num(evs[0].score, 0) : null;
      var last = evs.length ? num(evs[evs.length - 1].score, 0) : null;
      return {
        id: g.id, title: g.title, start_date: g.start_date || '', end_date: g.end_date || '',
        duration_days: g.schedule_mode === 'undated' ? null : Math.max(1, dayDiff(g.start_date || todayStr(), g.end_date || addDays(g.start_date || todayStr(), 6)) + 1),
        weeks: num(g.weeks, 1), start_week: num(g.week, 1),
        evals: evs.length, first: first, last: last,
        delta: first == null || last == null ? null : last - first,
        projects: active(db.projects).filter(function (p) { return String(p.goal_id) === String(g.id); }).length
      };
    });
  }
  function projectStats() {
    return active(db.projects).map(function (p) {
      var projectTasks = active(db.project_tasks).filter(function (t) { return String(t.project_id) === String(p.id); });
      var habitTasks = db.tasks.filter(function (t) { return t.source === 'project_habit' && String(t.project_id) === String(p.id) && !t.archived_at; });
      var studyTasks = safeStudySubjects(p.study).reduce(function (all, subject) {
        return all.concat(subject.tasks.map(function (task) { return { done: !!task.done }; }));
      }, []);
      var total = projectTasks.length + studyTasks.length + habitTasks.length;
      var done = projectTasks.filter(function (t) { return projectTaskCompleted(t); }).length +
        studyTasks.filter(function (t) { return t.done; }).length + habitTasks.filter(function (t) { return t.done; }).length;
      var minutes = db.sessions.filter(function (session) {
        return String(session.project_id) === String(p.id) &&
          ['break', 'short', 'long', 'short_break', 'long_break'].indexOf(session.mode) < 0;
      }).reduce(function (sum, session) {
        var seconds = session.actual_seconds === undefined
          ? num(session.minutes, 0) * 60 : num(session.actual_seconds, 0);
        return sum + seconds;
      }, 0) / 60;
      return {
        id: p.id, name: p.name, type: p.type, duration: num(p.duration, 0),
        tasks: total, done: done, study_tasks: studyTasks.length,
        study_done: studyTasks.filter(function (t) { return t.done; }).length,
        minutes: Math.round(minutes * 10) / 10, resources: (p.library_ids || []).filter(function (id) {
          return !!find(db.library, id) && !find(db.library, id).archived_at;
        }).length
      };
    });
  }
  function learningStats() {
    var counts = {};
    active(db.library).forEach(function (l) { counts[l.kind || 'مرجع'] = (counts[l.kind || 'مرجع'] || 0) + 1; });
    return {
      library: counts,
      experiences: active(db.experiences).length + db.journal.filter(function (j) { return !j.archived_at && (j.type === 'فكرة' || j.type === 'معرفة'); }).length,
      summaries: active(db.projects).filter(function (p) { return String(p.summary || '').trim(); }).length,
      ideas: db.journal.filter(function (j) { return !j.archived_at && j.type === 'فكرة'; }).length,
      knowledge: db.journal.filter(function (j) { return !j.archived_at && j.type === 'معرفة'; }).length
    };
  }
  function stats() {
    var today = todayStr();
    var days = [];
    for (var i = 6; i >= 0; i--) days.push(dayCompletion(addDays(today, -i)));
    var prev = [];
    for (var k = 13; k >= 7; k--) prev.push(dayCompletion(addDays(today, -k)));
    var sum = function (arr, key) { return arr.reduce(function (m, d) { return m + (num(d[key], 0)); }, 0); };
    var weekMinutes = sum(days, 'minutes'), prevMinutes = sum(prev, 'minutes');
    var weekDone = sum(days, 'done'), prevDone = sum(prev, 'done');
    var all = db.tasks.filter(function (t) { return !t.archived_at; });
    var overdue = all.filter(function (t) { return t.date < today && !t.done; }).length;
    var streak = 0;
    var threshold = num(db.settings.daily_threshold, 50);
    for (var j = 0; j < 400; j++) {
      var c = dayCompletion(addDays(today, -j));
      if (c.total && c.pct >= threshold) streak++;
      else if (j > 0) break;
    }
    saveSnapshot();
    var pctChange = prevDone ? Math.round((weekDone - prevDone) / prevDone * 100) : (weekDone ? 100 : 0);
    var cmp = comparison();
    return {
      today: dayCompletion(today), week: days, prevWeek: prev, weekPct: cmp.week.current.pct,
      weekMinutes: weekMinutes, prevWeekMinutes: prevMinutes,
      weekDone: weekDone, prevWeekDone: prevDone, pctChange: pctChange,
      totalTasks: all.length, doneTasks: all.filter(function (t) { return t.done; }).length,
      overdue: overdue, streak: streak,
      projects: active(db.projects).length, goalsCount: active(db.goals).length,
      sessions: db.sessions.length, challenges: active(db.challenges).length,
      experiences: active(db.experiences).length, snapshots: db.snapshots.length,
      habits: active(db.habits).length, barriers: active(db.barrier_hosts).length,
      library: active(db.library).length,
      dailyTarget: num(db.settings.daily_target_min, 180),
      weeklyTarget: num(db.settings.weekly_target_min, 1200),
      restDay: num(db.settings.rest_day, 6), planDay: planDay(),
      comparisons: cmp, goals: goalStats(), byProject: projectStats(), learning: learningStats(),
      barrierDay: isCycleDay(db.settings.cycle_start, today, db.settings.barrier_cycle)
    };
  }

  /* ===== الأرشيف/التصدير/الاستيراد ===== */
  function getArchive() {
    var out = [];
    db.tasks.filter(function (t) { return t.archived_at; }).forEach(function (t) { out.push({ id: t.id, type: 'مهمة', title: t.title, date: t.archived_at }); });
    db.project_tasks.filter(function (t) { return t.archived_at; }).forEach(function (t) { out.push({ id: t.id, type: 'مهمة مشروع', title: t.title, date: t.archived_at }); });
    db.journal.filter(function (j) { return j.archived_at; }).forEach(function (j) { out.push({ id: j.id, type: 'تدوينة', title: j.title || j.type, date: j.archived_at }); });
    db.library.filter(function (l) { return l.archived_at; }).forEach(function (l) { out.push({ id: l.id, type: 'مصدر', title: l.title, date: l.archived_at }); });
    db.captures.filter(function (c) { return c.archived_at; }).forEach(function (c) { out.push({ id: c.id, type: 'التقاط', title: String(c.text || '').slice(0, 100), date: c.archived_at }); });
    db.projects.filter(function (p) { return p.archived_at; }).forEach(function (p) { out.push({ id: p.id, type: 'مشروع', title: p.name, date: p.archived_at }); });
    db.goals.filter(function (g) { return g.archived_at; }).forEach(function (g) { out.push({ id: g.id, type: 'هدف', title: g.title, date: g.archived_at }); });
    db.values.filter(function (v) { return v.archived_at; }).forEach(function (v) { out.push({ id: v.id, type: 'قيمة', title: v.name, date: v.archived_at }); });
    db.habits.filter(function (h) { return h.archived_at; }).forEach(function (h) { out.push({ id: h.id, type: 'عادة', title: h.title, date: h.archived_at || '' }); });
    db.desires.filter(function (d) { return d.archived_at; }).forEach(function (d) { out.push({ id: d.id, type: 'رغبة', title: d.text, date: d.archived_at }); });
    db.challenges.filter(function (x) { return x.archived_at; }).forEach(function (x) { out.push({ id: x.id, type: 'تحدٍ', title: x.title, date: x.archived_at }); });
    db.experiences.filter(function (x) { return x.archived_at; }).forEach(function (x) { out.push({ id: x.id, type: 'تجربة', title: x.title, date: x.archived_at }); });
    db.rest_tasks.filter(function (x) { return x.archived_at; }).forEach(function (x) { out.push({ id: x.id, type: 'مهمة عطلة', title: x.title, date: x.archived_at }); });
    return out.sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });
  }
  function restoreArchived(type, id) {
    var tables = {
      'مهمة': db.tasks, 'مهمة مشروع': db.project_tasks, 'مشروع': db.projects,
      'هدف': db.goals, 'قيمة': db.values, 'عادة': db.habits, 'رغبة': db.desires,
      'تحدٍ': db.challenges, 'تجربة': db.experiences, 'مهمة عطلة': db.rest_tasks,
      'تدوينة': db.journal, 'مصدر': db.library, 'التقاط': db.captures
    };
    var item = find(tables[type] || [], id);
    if (!item) throw new Error('العنصر المؤرشف غير موجود');
    if (!item.archived_at) throw new Error('العنصر ليس مؤرشفاً');
    var restoredArchiveStamp = item.archived_at;
    if (type === 'مهمة مشروع') {
      var ownerProject = find(db.projects, item.project_id);
      if (!ownerProject || ownerProject.archived_at) {
        throw new Error('استعد المشروع أولاً قبل استعادة مهمة داخله');
      }
    }
    item.archived_at = null;
    if (type === 'تدوينة' && item.type === 'يومية') syncJournalTaskForDate(item.date, false);
    if (type === 'مهمة مشروع') {
      delete item.archived_with_project;
      db.tasks.forEach(function (task) {
        if (task.source === 'project' && String(task.src_id) === String(id) &&
            String(task.archived_with_project_task || '') === String(id)) {
          task.archived_at = null;
          delete task.archived_with_project_task;
        }
      });
    }
    if (type === 'مهمة عطلة') {
      db.tasks.forEach(function (task) {
        if (task.source === 'rest' && String(task.src_id) === String(id) && task.date === todayStr() &&
            String(task.archived_with_rest_task || '') === String(id)) {
          task.archived_at = null;
          delete task.archived_with_rest_task;
        }
      });
    }
    if (type === 'مشروع') {
      db.project_tasks.forEach(function (task) {
        var explicitlyGrouped = String(task.archived_with_project || '') === String(id);
        var legacyGrouped = !task.archived_with_project && task.archived_at === restoredArchiveStamp;
        if (String(task.project_id) === String(id) && (explicitlyGrouped || legacyGrouped)) {
          task.archived_at = null;
          delete task.archived_with_project;
        }
      });
      db.tasks.forEach(function (task) {
        var explicitlyGrouped = String(task.archived_with_project || '') === String(id);
        var legacyGrouped = !task.archived_with_project && task.archived_at === restoredArchiveStamp;
        if (String(task.project_id) === String(id) &&
            ['project', 'study', 'project_habit'].indexOf(task.source) >= 0 &&
            (explicitlyGrouped || legacyGrouped)) {
          task.archived_at = null;
          delete task.archived_with_project;
        }
      });
      syncProjectCompletion(id);
    }
    if (type === 'مهمة مشروع') syncProjectCompletion(item.project_id);
    save();
    return clone(item);
  }
  function legacyRows(value) { return Array.isArray(value) ? value : []; }
  function legacyId(value, fallback) {
    return value && value.id != null ? String(value.id) : String(fallback);
  }
  function legacyDate(value, fallback) {
    var candidate = String(value || fallback || todayStr()).slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(candidate) ? candidate : todayStr();
  }
  function migrateLegacySnapshot(snapshot) {
    var old = snapshot && snapshot.data && snapshot.data.settings ? snapshot.data : snapshot;
    if (!old || !old.settings || typeof old.settings !== 'object') {
      throw new Error('صيغة خزنة نور القديمة غير صالحة؛ لم تُعدّل أي بيانات.');
    }
    var next = fresh();
    next.settings = Object.assign({}, next.settings, clone(old.settings));
    if (!next.settings.plan_start) next.settings.plan_start = next.settings.start_date || todayStr();
    if (!next.settings.cycle_start) next.settings.cycle_start = next.settings.plan_start;
    next.updated_at = String(old.updated_at || (snapshot && snapshot.exported_at) || now());
    /* النسخة الأصلية محفوظة بالكامل داخل الخزنة الجديدة حتى لو اختلفت الحقول بين الإصدارين. */
    next.legacy_import_v1 = clone(snapshot);
    next.migrations = Object.assign({}, next.migrations || {}, {
      noorLegacyVaultV2ToIntegratedV3: true,
      migrated_at: now(),
      source_version: Number(snapshot && snapshot.version || 2)
    });

    next.values = legacyRows(old.values).map(function (x, i) {
      return Object.assign({}, x, {
        id: legacyId(x, 'legacy-value-' + i),
        name: String(x.name || x.title || x.text || 'قيمة قديمة'),
        notes: String(x.notes || x.description || ''),
        archived_at: x.archived_at || null
      });
    });

    var evalRows = legacyRows(old.goal_evals).slice();
    next.goals = legacyRows(old.goals).map(function (x, i) {
      var row = Object.assign({}, x, {
        id: legacyId(x, 'legacy-goal-' + i),
        title: String(x.title || x.name || 'هدف قديم'),
        value_id: x.value_id == null ? null : String(x.value_id),
        why: String(x.why || x.reason || ''),
        measure: String(x.measure || x.criteria || x.test || ''),
        start_date: legacyDate(x.start_date, addDays(next.settings.plan_start, (Math.max(1, num(x.week, 1)) - 1) * 7)),
        end_date: legacyDate(x.end_date, addDays(legacyDate(x.start_date, next.settings.plan_start), Math.max(1, num(x.duration_days, num(x.weeks, 1) * 7)) - 1)),
        week: num(x.week, 1),
        weeks: num(x.weeks, num(x.duration_weeks, 1)),
        archived_at: x.archived_at || null
      });
      var history = legacyRows(x.evaluation_history || x.evaluations || x.evals);
      history.forEach(function (e, j) {
        evalRows.push(Object.assign({}, e, {
          id: legacyId(e, 'legacy-goal-eval-' + row.id + '-' + j),
          goal_id: row.id
        }));
      });
      var subs = legacyRows(old.subgoals).filter(function (s) {
        return String(s.goal_id || s.parent_id || '') === String(row.id);
      });
      if (subs.length) row.legacy_subgoals = clone(subs);
      return row;
    });
    next.goal_evals = evalRows.map(function (x, i) {
      return Object.assign({}, x, {
        id: legacyId(x, 'legacy-goal-eval-' + i),
        goal_id: String(x.goal_id || x.parent_id || ''),
        date: legacyDate(x.date, x.created_at),
        score: Math.max(0, Math.min(100, num(x.score, num(x.percent, num(x.result, 0))))),
        notes: String(x.notes || x.note || '')
      });
    });

    next.projects = legacyRows(old.projects).map(function (x, i) {
      var row = Object.assign({}, x, {
        id: legacyId(x, 'legacy-project-' + i),
        name: String(x.name || x.title || 'مشروع قديم'),
        type: String(x.type || x.kind || 'عام'),
        goal_id: x.goal_id == null ? null : String(x.goal_id),
        notes: String(x.notes || x.description || ''),
        summary: String(x.summary || ''),
        link: String(x.link || ''),
        video_url: String(x.video_url || ''),
        start_date: legacyDate(x.start_date, x.created_at),
        duration: Math.max(0, num(x.duration, 0)),
        flow: x.flow || (x.task_mode === 'parallel' || x.parallel_with_goal ? 'parallel' : 'sequence'),
        study: Array.isArray(x.study) ? clone(x.study) : (Array.isArray(x.subjects) ? clone(x.subjects) : []),
        library_ids: Array.isArray(x.library_ids) ? x.library_ids.map(String) : [],
        active: x.active === undefined ? (x.archived_at ? 0 : 1) : (x.active ? 1 : 0),
        archived_at: x.archived_at || (x.archived ? now() : null)
      });
      return row;
    });

    next.project_tasks = legacyRows(old.project_tasks).map(function (x, i) {
      var required = Math.max(1, num(x.times, num(x.repeat_required, num(x.required_count, 1))));
      var legacyOccurrenceDone = legacyRows(old.tasks).filter(function (dailyTask) {
        return String(dailyTask.src_id || dailyTask.source_id || '') === String(x.id) &&
          (dailyTask.source === 'project' || dailyTask.source === undefined) && !!dailyTask.done;
      }).length;
      var completed = Math.max(0, num(x.repeat_done, num(x.done_count, num(x.completed_count, legacyOccurrenceDone))));
      completed = Math.max(completed, legacyOccurrenceDone);
      if (x.completed_at && completed < required) completed = required;
      completed = Math.min(required, completed);
      return Object.assign({}, x, {
        id: legacyId(x, 'legacy-project-task-' + i),
        project_id: String(x.project_id || x.projectId || ''),
        title: String(x.title || x.name || 'مهمة مشروع قديمة'),
        desc: String(x.desc || x.description || ''),
        days: String(x.days || ''),
        times: required,
        repeat_required: required,
        repeat_done: completed,
        done_count: completed,
        mode: String(x.mode || x.task_mode || 'sequence'),
        subtasks: normalizeSubs(x.subtasks !== undefined ? x.subtasks : x.subs, []),
        subtasks_mode: String(x.subtasks_mode || 'sequence') === 'parallel' ? 'parallel' : 'sequence',
        subtasks_required: x.subtasks_required !== false && x.subtasks_required !== 0 && x.subtasks_required !== '0',
        sources: Array.isArray(x.sources) ? clone(x.sources) : [],
        hours: Math.max(0, num(x.hours, 0)),
        completed_at: x.completed_at || null,
        archived_at: x.archived_at || (x.archived ? now() : null),
        legacy_subtasks: clone(x.subtasks || x.subs || [])
      });
    });

    next.tasks = legacyRows(old.tasks).map(function (x, i) {
      var subs = x.subs !== undefined ? x.subs : x.subtasks;
      if (typeof subs === 'string') { try { subs = JSON.parse(subs || '[]'); } catch (_) { subs = []; } }
      return Object.assign({}, x, {
        id: legacyId(x, 'legacy-task-' + i),
        date: legacyDate(x.date, x.created_at),
        title: String(x.title || x.name || 'مهمة قديمة'),
        desc: String(x.desc || x.description || ''),
        project_id: x.project_id == null ? null : String(x.project_id),
        src_id: x.src_id == null ? (x.source_id == null ? null : String(x.source_id)) : String(x.src_id),
        source: String(x.source || 'manual'),
        done: x.done ? 1 : 0,
        carried: x.carried ? 1 : 0,
        subs_mode: String(x.subs_mode || x.subtasks_mode || 'sequence'),
        subs_source: String(x.subs_source || x.subtask_source || ''),
        subs: normalizeSubs(subs, []),
        sort: num(x.sort, i + 1),
        archived_at: x.archived_at || (x.archived ? now() : null)
      });
    });

    var habitRows = legacyRows(old.habits).slice();
    legacyRows(old.simple_habits).forEach(function (h, i) {
      habitRows.push(Object.assign({}, h, { id: 'legacy-simple-habit-' + legacyId(h, i) }));
    });
    next.habits = habitRows.map(function (x, i) {
      return Object.assign({}, x, {
        id: legacyId(x, 'legacy-habit-' + i),
        title: String(x.title || x.name || 'عادة قديمة'),
        days: String(x.days || (Array.isArray(x.allowed_days) ? x.allowed_days.join(',') : '')),
        sort: num(x.sort, i + 1),
        archived_at: x.archived_at || (x.archived ? now() : null)
      });
    });

    next.habit_occ = legacyRows(old.habit_occ).map(function (x, i) {
      return Object.assign({}, x, {
        id: legacyId(x, 'legacy-habit-occ-' + i),
        habit_id: String(x.habit_id || x.id || ''),
        date: legacyDate(x.date),
        done: x.done ? 1 : 0
      });
    });
    var simpleDone = old.simple_habit_done && typeof old.simple_habit_done === 'object' ? old.simple_habit_done : {};
    Object.keys(simpleDone).forEach(function (key) {
      var match = key.match(/^noor_sh_done_(\d{4}-\d{2}-\d{2})_(.+)$/);
      if (!match) return;
      var date = match[1], id = match[2];
      var habit = next.habits.find(function (h) { return String(h.id).indexOf(id) >= 0 || String(h.id) === id; });
      if (habit) next.habit_occ.push({ id: 'legacy-habit-done-' + date + '-' + id, habit_id: habit.id, date: date, done: String(simpleDone[key]) === '1' ? 1 : 0 });
    });

    next.barrier_hosts = legacyRows(old.barrier_hosts).map(function (x, i) {
      return Object.assign({}, x, {
        id: legacyId(x, 'legacy-barrier-host-' + i),
        title: String(x.title || x.name || 'حاجز قديم'),
        archived_at: x.archived_at || null,
        used_at: x.used_at || null
      });
    });
    next.barrier_tasks = legacyRows(old.barrier_tasks).map(function (x, i) {
      return Object.assign({}, x, {
        id: legacyId(x, 'legacy-barrier-task-' + i),
        host_id: String(x.host_id || x.barrier_host_id || (next.barrier_hosts[0] && next.barrier_hosts[0].id) || ''),
        category: String(x.category || ''),
        title: String(x.title || x.name || 'مهمة حاجز قديمة'),
        reminder: String(x.reminder || ''),
        cycle: x.cycle || 'يومي',
        days: String(x.days || ''),
        sort: num(x.sort, i + 1),
        used_at: x.used_at || null,
        archived_at: x.archived_at || null
      });
    });
    next.legacy_barrier_done = clone(old.barrier_done || {});
    next.legacy_simple_habit_done = clone(old.simple_habit_done || {});

    next.sessions = legacyRows(old.sessions).map(function (x, i) {
      var minutes = Math.max(0, num(x.minutes, num(x.actual_seconds, 0) / 60));
      return Object.assign({}, x, {
        id: legacyId(x, 'legacy-session-' + i),
        date: legacyDate(x.date, x.created_at),
        mode: String(x.mode || 'pomodoro'),
        minutes: minutes,
        planned: Math.max(0, num(x.planned, num(x.planned_minutes, minutes))),
        project_id: x.project_id == null ? null : String(x.project_id),
        task_id: x.task_id == null ? null : String(x.task_id),
        completed: x.completed === undefined ? (x.status === 'completed' ? 1 : 0) : (x.completed ? 1 : 0)
      });
    });

    next.desires = legacyRows(old.desires).map(function (x, i) {
      return Object.assign({}, x, {
        id: legacyId(x, 'legacy-desire-' + i),
        text: String(x.text || x.title || ''),
        week_start: x.week_start || weekStart(todayStr()),
        target_pct: num(x.target_pct, 80),
        challenge_id: x.challenge_id == null ? null : String(x.challenge_id),
        archived_at: x.archived_at || null
      });
    });

    next.challenges = legacyRows(old.challenges).map(function (x, i) {
      return Object.assign({}, x, {
        id: legacyId(x, 'legacy-challenge-' + i),
        title: String(x.title || x.name || 'تحدٍ قديم'),
        task_id: x.task_id == null ? null : String(x.task_id),
        task_title: String(x.task_title || ''),
        days: Math.max(1, num(x.days, 1)),
        start: legacyDate(x.start || x.start_date, x.created_at),
        end: legacyDate(x.end || x.end_date, addDays(x.start || x.start_date || todayStr(), Math.max(1, num(x.days, 1)) - 1)),
        done_at: x.done_at || x.completed_at || null,
        /* نحتفظ بالتواريخ التي لم يعد الإصدار الجديد يعرضها كحقل مستقل. */
        done_dates: clone(x.done_dates || []),
        archived_at: x.archived_at || null
      });
    });

    next.experiences = [];
    var api = old.api && typeof old.api === 'object' ? old.api : {};
    var expRows = legacyRows(old.experiences).concat(legacyRows(api.experiences));
    var seenExperiences = {};
    expRows.forEach(function (x, i) {
      var key = String(x.id == null ? JSON.stringify(x) : x.id);
      if (seenExperiences[key]) return;
      seenExperiences[key] = true;
      next.experiences.push(Object.assign({}, x, {
        id: legacyId(x, 'legacy-experience-' + i),
        title: String(x.title || x.name || x.text || 'تجربة قديمة'),
        body: String(x.body || x.text || x.notes || ''),
        category: String(x.category || x.category_name || 'تجربة'),
        goal_id: x.goal_id == null ? null : String(x.goal_id),
        tags: String(x.tags || ''),
        archived_at: x.archived_at || null
      }));
    });

    next.journal = [];
    function addLegacyJournal(x, id, type, space) {
      var body = String(x.body || x.text || x.content || x.answer || x.notes || '').trim();
      var title = String(x.title || x.question || '');
      if (!body && !title) return;
      next.journal.push({
        id: legacyId(x, id),
        date: legacyDate(x.date, x.created_at),
        type: String(type || x.type || x.sub || 'يومية'),
        title: title,
        body: body,
        mood: String(x.mood || ''),
        space: String(space || x.space || 'وعي ذاتي'),
        tags: String(x.tags || ''),
        created_at: String(x.created_at || x.date || now()),
        archived_at: x.archived_at || null
      });
    }
    legacyRows(old.journal).forEach(function (x, i) {
      addLegacyJournal(x, 'legacy-journal-' + i, x.type, x.space);
    });
    legacyRows(old.posts).forEach(function (x, i) {
      var kind = String(x.kind || x.type || x.sub || '');
      if (/^(كتاب|فيديو|كورس|مقال|مرجع|مصدر)$/.test(kind) && (x.link || x.url || x.cover || x.author)) {
        next.library.push(Object.assign({}, x, {
          id: legacyId(x, 'legacy-library-post-' + i),
          title: String(x.title || x.name || kind),
          kind: kind,
          notes: String(x.notes || x.summary || x.text || x.content || ''),
          link: String(x.link || x.url || ''),
          author: String(x.author || ''),
          rating: num(x.rating, 0),
          summary: String(x.summary || ''),
          cover: String(x.cover || ''),
          file: String(x.file || ''),
          file_name: String(x.file_name || ''),
          video_url: String(x.video_url || x.url || ''),
          project_ids: Array.isArray(x.project_ids) ? x.project_ids.map(String) : [],
          created_at: String(x.created_at || now()),
          archived_at: x.archived_at || null
        }));
      } else {
        addLegacyJournal(x, 'legacy-post-' + i, x.sub || x.type || 'تدوينة', x.space || 'وعي ذاتي');
      }
    });

    var journalObject = old.journal && !Array.isArray(old.journal) && typeof old.journal === 'object' ? old.journal : null;
    if (journalObject) {
      var questions = legacyRows(journalObject.questions);
      var entries = journalObject.entries || [];
      if (!Array.isArray(entries) && entries && typeof entries === 'object') {
        entries = Object.keys(entries).map(function (date) { return Object.assign({ date: date }, entries[date]); });
      }
      legacyRows(entries).forEach(function (entry, ei) {
        var date = legacyDate(entry.date, entry.created_at);
        legacyRows(entry.answers).forEach(function (answer, ai) {
          var q = questions.find(function (item) { return String(item.id) === String(answer.questionId || answer.question_id); }) || {};
          var answerText = String(answer.answer || answer.text || '');
          if (!answerText && answer.source_type && answer.source_id) {
            var bucket = answer.source_type === 'feeling' ? api.feelings :
              (answer.source_type === 'decision' ? api.decisions : api.experiences);
            var source = legacyRows(bucket).find(function (item) { return String(item.id) === String(answer.source_id); });
            if (source) answerText = String(source.text || source.body || '');
          }
          if (!answer.source_id) {
            addLegacyJournal({
              id: 'legacy-answer-' + date + '-' + (answer.questionId || ai),
              date: date, created_at: entry.created_at || date,
              title: q.title || q.question || q.text || 'إجابة يومية',
              body: answerText
            }, 'legacy-answer-' + date + '-' + (answer.questionId || ai),
            q.type === 'feeling' ? 'مشاعر' :
              (q.type === 'decision' ? 'قرار' : (q.type === 'experience' ? 'فكرة' : (q.type || 'يومية'))),
            q.space || q.category || 'وعي ذاتي');
          }
        });
      });
    }
    legacyRows(api.feelings).forEach(function (x, i) { addLegacyJournal(x, 'legacy-feeling-' + i, 'مشاعر', 'وعي ذاتي'); });
    legacyRows(api.decisions).forEach(function (x, i) { addLegacyJournal(x, 'legacy-decision-' + i, 'قرار', 'وعي ذاتي'); });

    next.captures = [];
    legacyRows(old.notes).forEach(function (x, i) {
      var text = String(x.text || x.body || x.title || '').trim();
      if (text) next.captures.push({
        id: legacyId(x, 'legacy-capture-' + i),
        date: legacyDate(x.date, x.created_at),
        text: text, converted: 0, converted_to: '',
        created_at: String(x.created_at || now()),
        archived_at: x.archived_at || null
      });
    });
    legacyRows(old.captures).forEach(function (x, i) {
      if (!next.captures.some(function (c) { return String(c.id) === String(x.id); })) {
        next.captures.push(Object.assign({}, x, {
          id: legacyId(x, 'legacy-capture-existing-' + i),
          date: legacyDate(x.date, x.created_at),
          text: String(x.text || x.body || ''),
          converted_to: x.converted_to || ''
        }));
      }
    });

    if (Array.isArray(old.library)) {
      old.library.forEach(function (x, i) {
        var id = legacyId(x, 'legacy-library-existing-' + i);
        if (next.library.some(function (l) { return String(l.id) === id; })) return;
        next.library.push(Object.assign({}, x, {
          id: id,
          title: String(x.title || x.name || ''),
          kind: String(x.kind || x.type || 'مصدر'),
          project_ids: Array.isArray(x.project_ids) ? x.project_ids.map(String) : [],
          archived_at: x.archived_at || null
        }));
      });
    }
    if (Array.isArray(old.rest_tasks)) next.rest_tasks = clone(old.rest_tasks);
    if (Array.isArray(old.snapshots)) next.snapshots = clone(old.snapshots);
    if (Array.isArray(old.period_records)) next.period_records = clone(old.period_records);
    next.legacy_exp_categories = clone(old.exp_categories || api.exp_categories || []);
    return next;
  }

  function dump() {
    return { app: 'noor', version: 3, exported_at: now(), data: clone(db) };
  }
  function restore(snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) throw new Error('النسخة غير صالحة');
    var incoming = snapshot.data && snapshot.data.settings ? snapshot.data : snapshot;
    if (!incoming || !incoming.settings || typeof incoming.settings !== 'object' || Array.isArray(incoming.settings)) {
      throw new Error('بيانات النسخة لا تحتوي على إعدادات صالحة');
    }
    var isLegacy = snapshot.app === 'noor' && Number(snapshot.version || 0) < 3;
    var next = isLegacy ? migrateLegacySnapshot(snapshot) : clone(incoming);
    replaceDatabase(next, !isLegacy);
    persistLocal();
    return dump();
  }
  function hasData() {
    var keys = ['tasks','projects','project_tasks','values','goals','goal_evals','habits','habit_occ',
      'barrier_hosts','barrier_tasks','sessions','desires','challenges','experiences','journal','library','captures'];
    return keys.some(function (key) { return Array.isArray(db[key]) && db[key].length > 0; });
  }

    function exportData() { return JSON.stringify(db, null, 2); }
  function importData(json) {
    var d;
    try { d = typeof json === 'string' ? JSON.parse(json) : json; }
    catch (_) { throw new Error('تعذرت قراءة الملف: صيغة JSON غير صالحة.'); }
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('ملف غير صالح');
    /* Catalog files are additive. Never route them through full-backup restore. */
    if (d.format === 'noor-merge-v1') return mergeData(d);
    if (d.app === 'noor' && d.data && d.data.settings) {
      restore(d);
      /* restore also applies remote sync data; only user import schedules a new cloud save. */
      save();
    } else {
      var incoming = d.data && d.data.settings ? d.data : d;
      if (!incoming.settings || typeof incoming.settings !== 'object' || Array.isArray(incoming.settings)) {
        throw new Error('ملف غير صالح');
      }
      replaceDatabase(clone(incoming), true);
      save();
    }
  }

  function mergeData(json) {
    var incoming = typeof json === 'string' ? JSON.parse(json) : json;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming) ||
        incoming.format !== 'noor-merge-v1' || !Array.isArray(incoming.values) ||
        incoming.values.length < 1 || incoming.values.length > 100) {
      throw new Error('ملف الدمج غير صالح أو لا يطابق صيغة نور.');
    }
    function normalizeCatalogName(value) {
      return String(value || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
    }
    var valuesAdded = 0, goalsAdded = 0, valuesSkipped = 0, goalsSkipped = 0;
    incoming.values.forEach(function (group) {
      if (!group || typeof group !== 'object' || Array.isArray(group) ||
          typeof group.name !== 'string' || !group.name.trim() || group.name.length > 160 ||
          !Array.isArray(group.goals) || group.goals.length > 200) {
        throw new Error('توجد قيمة أو قائمة أهداف غير صالحة داخل ملف الدمج.');
      }
      group.goals.forEach(function (title) {
        if (typeof title !== 'string' || !title.trim() || title.length > 240) {
          throw new Error('توجد تسمية هدف غير صالحة داخل ملف الدمج.');
        }
      });
    });
    incoming.values.forEach(function (group) {
      var valueName = group.name.trim();
      var normalizedValueName = normalizeCatalogName(valueName);
      var value = active(db.values).find(function (item) {
        return normalizeCatalogName(item.name) === normalizedValueName;
      });
      if (!value) {
        value = { id: uid(), name: valueName, notes: '', created_at: now(), archived_at: null };
        db.values.push(value);
        valuesAdded++;
      } else {
        valuesSkipped++;
      }
      group.goals.forEach(function (rawTitle) {
        var title = rawTitle.trim();
        var normalizedTitle = normalizeCatalogName(title);
        var exists = active(db.goals).some(function (goal) {
          return String(goal.value_id || '') === String(value.id) &&
            normalizeCatalogName(goal.title) === normalizedTitle;
        });
        if (exists) { goalsSkipped++; return; }
        db.goals.push({
          id: uid(), value_id: String(value.id), title: title,
          why: '', measure: '', schedule_mode: 'undated',
          duration_days: 0, sort: nextGoalSort(),
          start_date: '', end_date: '',
          week: 1, duration: 'days', weeks: 1,
          created_at: now(), archived_at: null
        });
        goalsAdded++;
      });
    });
    if (valuesAdded || goalsAdded) save();
    return {
      values_added: valuesAdded, goals_added: goalsAdded,
      values_skipped: valuesSkipped, goals_skipped: goalsSkipped
    };
  }

  function resetAll() { db = fresh(); save(); }

  global.NoorStore = {
    WEEKDAYS: WEEKDAYS, MONTHS: MONTHS,
    todayStr: todayStr, fmtDateAr: fmtDateAr, weekStart: weekStart, addDays: addDays,
    getSettings: getSettings, setSetting: setSetting, setSettings: setSettings,
    daily: daily, addTask: addTask, updateTask: updateTask, toggleTask: toggleTask, repeatTask: repeatTask,
    toggleSubtask: toggleSubtask, toggleHabit: toggleHabit, archiveTask: archiveTask, reorderTasks: reorderTasks,
    getProjects: getProjects, getProject: getProject, addProject: addProject, updateProject: updateProject,
    archiveProject: archiveProject, addProjectTask: addProjectTask,
    updateProjectTask: updateProjectTask, reorderProjectTasks: reorderProjectTasks, archiveProjectTask: archiveProjectTask,
    toggleProjectTask: toggleProjectTask, setProjectComplete: setProjectComplete,
    addStudySubject: addStudySubject, updateStudySubject: updateStudySubject,
    deleteStudySubject: deleteStudySubject, toggleStudyTask: toggleStudyTask,
    linkLibraryToProject: linkLibraryToProject, unlinkLibraryFromProject: unlinkLibraryFromProject,
    getValues: getValues, addValue: addValue, updateValue: updateValue, archiveValue: archiveValue,
    getGoals: getGoals, addGoal: addGoal, updateGoal: updateGoal, reorderGoals: reorderGoals, autoScheduleGoals: autoScheduleGoals, archiveGoal: archiveGoal,
    getGoalEvals: getGoalEvals, addGoalEval: addGoalEval,
    getHabits: getHabits, addHabit: addHabit, updateHabit: updateHabit, archiveHabit: archiveHabit,
    getBarriers: getBarriers, addBarrierHost: addBarrierHost, addBarrierTask: addBarrierTask,
    useBarrierTask: useBarrierTask, resetBarrierTask: resetBarrierTask,
    addSession: addSession, getSessions: getSessions,
    getDesires: getDesires, addDesire: addDesire, archiveDesire: archiveDesire,
    getChallenges: getChallenges, addChallenge: addChallenge, updateChallenge: updateChallenge,
    toggleChallenge: toggleChallenge, archiveChallenge: archiveChallenge,
    getExperiences: getExperiences, addExperience: addExperience, archiveExperience: archiveExperience,
    getRestTasks: getRestTasks, addRestTask: addRestTask, archiveRestTask: archiveRestTask,
    getJournal: getJournal, addJournal: addJournal, archiveJournal: archiveJournal, deleteJournal: deleteJournal,
    getLibrary: getLibrary, addLibrary: addLibrary, updateLibrary: updateLibrary, toggleLibraryComplete: toggleLibraryComplete, archiveLibrary: archiveLibrary, deleteLibrary: deleteLibrary,
    addCapture: addCapture, getCaptures: getCaptures, archiveCapture: archiveCapture, convertCapture: convertCapture,
    stats: stats, getSnapshots: getSnapshots, planDay: planDay,
    reviewTypeForDate: reviewTypeForDate, hasReviewForDate: hasReviewForDate,
    comparison: comparison, compareRanges: compareRanges, goalStats: goalStats, projectStats: projectStats, learningStats: learningStats,
    getArchive: getArchive, restoreArchived: restoreArchived,
    exportData: exportData, importData: importData, mergeData: mergeData, dump: dump, restore: restore, hasData: hasData, resetAll: resetAll,
    ready: ready,
    whenReady: function (cb) { ready.then(cb, cb); },
    sync: {
      now: pushNow,
      onChange: onSyncChange,
      status: function () {
         return {
           ok: syncState.ok, saved_at: syncState.saved_at, revision: syncState.revision,
           conflict: syncState.conflict, conflict_revision: syncState.conflict_revision,
           pushing: !!syncState.pushing, pending: syncState.pending,
           local_ok: localSaveState.ok, local_error: localSaveState.error
         };
       }
    }
  };
})(window);
