/* نور المتكامل — طبقة الواجهة */
(function (global) {
  'use strict';

  var S = global.NoorStore;
  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };

  var state = {
    page: 'today',
    timer: { mode: 'pomodoro', total: 0, left: 0, running: false, iv: null, endAt: 0, cycles: 0, projectId: null, taskId: null, subjectId: null, title: '' },
    fabOpen: false, captureOpen: false, journalFilter: '', journalSpace: '', experienceFilter: '', libSearch: '',
    simulation: null, simulationTimer: null, simulationRunId: 0,
    simulationConfig: { days: 30, profile: 'balanced', source: null }
  };

  var PAGE = {
    today:    { title: 'اليوم', desc: 'مهامك اليومية، العادات، وما يجب تنفيذه الآن' },
    vision:   { title: 'الرؤية', desc: 'القيم والأهداف: ما تريد أن تكون عليه، ولماذا، وكيف تقيسه' },
    projects: { title: 'المشاريع', desc: 'خططك ومهامها المتكررة حسب الأيام' },
    timer:    { title: 'المؤقت', desc: 'جلسات تركيز بومودورو وفترات راحة وتسجيل الوقت' },
    stats:    { title: 'الإحصائيات', desc: 'قياس الأداء اليومي والأسبوعي والتطوير المستمر' },
    journal:  { title: 'التدوين', desc: 'يوميات، مشاعر، قرارات، أفكار، وتجميع معرفة' },
    library:  { title: 'المكتبة', desc: 'مصادرك ومراجعك الشخصية المرتبطة بالمشاريع' },
    archive:  { title: 'الأرشيف', desc: 'كل ما أرشفته من مهام ومشاريع وأهداف وقيم' },
    experiences: { title: 'التجارب', desc: 'تجاربك وتصنيفاتها، مرتبطة بالأهداف أو مستقلة' },
    simulation: { title: 'مختبر الأيام', desc: 'شاهد أثر قراراتك اليومية عبر أسابيع كاملة في محاكاة آمنة' }
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function jsString(value) {
    var literal = JSON.stringify(String(value == null ? '' : value));
    literal = literal.replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029')
      .replace(/</g, '\\u003c');
    return esc(literal);
  }
  function safeHttpUrl(value) {
    var raw = String(value == null ? '' : value).trim();
    if (!raw) return '';
    try {
      var parsed = new URL(raw);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
      /* Never persist or render links that embed usernames, passwords or access tokens. */
      if (parsed.username || parsed.password) return '';
      return esc(parsed.href);
    } catch (_) { return ''; }
  }
  function safeColor(value) {
    var color = String(value == null ? '' : value).trim();
    return /^#[0-9a-f]{6}$/i.test(color) ? color : '#B85C38';
  }
  function nl2br(s) { return esc(s).replace(/\n/g, '<br>'); }
  function toast(msg, type) {
    var t = document.createElement('div');
    t.className = 'toast ' + (type || 'ok');
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(function () { t.classList.add('hide'); setTimeout(function () { t.remove(); }, 350); }, 2600);
  }
  function tryFn(fn) {
    try { fn(); } catch (e) { toast(e.message || 'خطأ', 'bad'); }
  }

  /* أصوات خفيفة من مصدر المحتوى المتكامل — بلا ملفات خارجية */
  function soundEnabled() {
    try { return localStorage.getItem('noor_sound') !== '0'; } catch (e) { return true; }
  }
  function toggleSound() {
    var next = !soundEnabled();
    try { localStorage.setItem('noor_sound', next ? '1' : '0'); } catch (e) {}
    syncSoundButton();
    toast(next ? 'الأصوات مفعّلة' : 'الأصوات مكتومة');
    if (next) play('tap');
  }
  function syncSoundButton() {
    var b = $('#soundBtn'), label = $('#soundLabel'), on = soundEnabled();
    if (label) label.textContent = on ? 'صوت' : 'كتم';
    if (b) b.title = on ? 'كتم الأصوات' : 'تفعيل الأصوات';
  }
  function tone(freq, ms, type, vol, delay) {
    if (!soundEnabled()) return;
    var Ctx = global.AudioContext || global.webkitAudioContext;
    if (!Ctx) return;
    try {
      var ctx = new Ctx();
      var osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.value = freq || 440;
      gain.gain.value = vol == null ? 0.05 : vol;
      osc.connect(gain); gain.connect(ctx.destination);
      var at = ctx.currentTime + (delay || 0);
      gain.gain.setValueAtTime(gain.gain.value, at);
      gain.gain.exponentialRampToValueAtTime(0.001, at + ms / 1000);
      osc.start(at); osc.stop(at + ms / 1000 + 0.02);
      setTimeout(function () { try { ctx.close(); } catch (e) {} }, ms + 120);
    } catch (e) {}
  }
  function play(name) {
    if (name === 'done') { tone(660, 180, 'sine', .07, 0); tone(880, 240, 'sine', .06, .16); }
    else if (name === 'start') tone(520, 90, 'sine', .04, 0);
    else if (name === 'tap') tone(720, 55, 'sine', .03, 0);
  }
  function openModal(title, html) {
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = html;
    $('#modalOverlay').classList.remove('hidden');
    var first = $('#modalBody input, #modalBody textarea, #modalBody select');
    if (first) setTimeout(function () { first.focus(); }, 30);
  }
  function closeModal() { $('#modalOverlay').classList.add('hidden'); }
  function confirmBox(title, msg, onOk) {
    openModal(title, '<p>' + nl2br(msg) + '</p><div class="modal-actions">' +
      '<button class="btn btn-danger" id="cfm-ok">تأكيد</button>' +
      '<button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button></div>');
    $('#cfm-ok').onclick = function () { closeModal(); onOk(); };
  }

  function go(page) {
    closeModal();
    if (state.page === 'simulation' && page !== 'simulation') stopSimulationPlayback();
    state.page = page;
    document.body.dataset.page = page; /* الصفحة الحالية — لتخصيص الهوية البصرية */
    $$('.nav-item').forEach(function (b) { b.classList.toggle('active', b.dataset.page === page); });
    var meta = PAGE[page] || PAGE.today;
    $('#page-title').textContent = meta.title;
    $('#page-desc').textContent = meta.desc;
    var render = {
      today: renderToday, vision: renderVision, projects: renderProjects, timer: renderTimer,
      stats: renderStats, journal: renderJournal, library: renderLibrary, archive: renderArchive,
      experiences: renderExperiences, simulation: renderSimulation
    }[page];
    $('#content').innerHTML = '<div class="loading">جارٍ التحميل…</div>';
    try { render(); } catch (e) { $('#content').innerHTML = '<div class="error-box">' + esc(e.message) + '</div>'; }
    updateTop();
    if (page !== 'timer') stopTimerTicking();
  }

  function updateTop() {
    var dateEl = $('#top-date');
    if (dateEl) dateEl.textContent = S.fmtDateAr(S.todayStr());
    var st = S.stats();
    if (!global.NOOR_CLOUD_MODE) {
      var persistence = S.sync && S.sync.status ? S.sync.status() : null;
      if (persistence && persistence.conflict) {
        $('#statusText').textContent = 'تعارض مزامنة: توجد نسخة أحدث على الخادم. صدّر بياناتك المحلية قبل إعادة تحميل الصفحة للمراجعة';
      } else if (persistence && persistence.local_ok === false && !persistence.ok) {
        $('#statusText').textContent = 'تحذير: تعذر حفظ التغييرات على الجهاز أو الخادم';
      } else {
        $('#statusText').textContent = 'اليوم: ' + st.today.done + '/' + st.today.total + ' — ' + st.today.pct + '%';
      }
    }
  }
  function updateClock() {
    var el = $('#top-clock');
    if (!el) return;
    var d = new Date();
    el.textContent = pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  function challengeCard() {
    var challenges = S.getChallenges();
    return '<div class="card"><div class="card-head"><span class="card-title">التحديات</span>' +
      '<button class="btn btn-sm" onclick="NoorApp.openChallenge()">+ تحدٍ</button></div><div class="card-body">' +
      challenges.map(function (c) {
        return '<div class="list-row"><div class="main"><strong>' + esc(c.title) + '</strong>' +
          '<div class="muted">' + (c.task_title ? 'المهمة: ' + esc(c.task_title) + ' — ' : '') +
          (c.done ? 'مكتمل' : 'المتبقي: ' + c.left + ' يوم') + ' — ' + esc(c.end) + '</div></div>' +
          '<div class="mini-actions">' +
          '<button class="icon-btn" onclick="NoorApp.openChallenge(' + jsString(c.id) + ')">✎</button>' +
          (c.done ? '<span class="chip chip-done">تم</span>' :
            '<button class="btn btn-sm" onclick="NoorApp.toggleChallenge(' + jsString(c.id) + ',true)">أكملت</button>') +
          '<button class="icon-btn danger" onclick="NoorApp.archiveChallenge(' + jsString(c.id) + ')">✕</button></div></div>';
      }).join('') || '<div class="muted">لا توجد تحديات بعد. ضع شارة تحدٍ على مهمة وحدد مدتها.</div>' +
      '</div></div>';
  }

  /* ================= اليوم ================= */
  function renderToday() {
    var d = S.daily();
    var meta = [];
    if (d.meta.carried) meta.push('<span class="chip chip-warn">منقول: ' + d.meta.carried + '</span>');
    if (d.meta.generated) meta.push('<span class="chip chip-auto">مولّد: ' + d.meta.generated + '</span>');
    var st = S.stats();

    var html =
      '<div class="page-head"><div><h2 class="page-title">' + esc(d.weekday) + '، ' + esc(S.fmtDateAr(d.date)) + '</h2>' +
      '<p class="page-sub">أنجز ما تستطيع، واترك الباقي لغدٍ دون تأنيب.</p></div>' +
      '<button class="btn btn-lg" onclick="NoorApp.openTask()">+ مهمة جديدة</button></div>' +
      '<div class="meta-line">' + meta.join('') +
        (d.is_rest ? '<span class="chip chip-rest">يوم عطلة — مهام خفيفة</span>' : '') +
        (d.is_barrier ? '<span class="chip chip-challenge">يوم كسر الحدود</span>' : '') +
        '<span class="chip chip-ok">إنجاز اليوم: ' + st.today.pct + '%</span></div>' +
      '<div class="grid grid-3" style="margin-bottom:20px">' +
        statBox(st.today.done, 'مهام منجزة') + statBox(st.today.minutes + ' د', 'وقت التركيز اليوم') + statBox(st.streak, 'سلسلة الأيام') +
      '</div>';

    html += challengeCard();

    if (d.habits.length) {
      html += '<div class="card"><div class="card-head"><span class="card-title">العادات اليومية</span></div><div class="card-body">' +
        d.habits.map(function (h) {
          return '<div class="list-row"><button class="task-check" style="' + (h.done ? 'background:var(--green);border-color:var(--green);color:#fff' : '') + '" title="تبديل العادة" onclick="NoorApp.toggleHabit(' + jsString(h.id) + ',' + (!h.done) + ')"></button>' +
            '<div class="main"><strong>' + esc(h.title) + '</strong></div>' +
            '<button class="icon-btn danger" onclick="NoorApp.archiveHabit(' + jsString(h.habit_id) + ')" title="إلغاء">✕</button></div>';
        }).join('') + '</div></div>';
    }

    var pendingTasks = d.tasks.filter(function (task) { return !task.done; });
    var completedTasks = d.tasks.filter(function (task) { return !!task.done; });
    html += '<div class="task-list" id="task-list">';
    if (!pendingTasks.length) {
      html += '<div class="empty-box"><strong>' + (completedTasks.length ? 'أنهيت مهام اليوم' : 'لا توجد مهام اليوم') + '</strong><p>' +
        (completedTasks.length ? 'لم يتبق شيء في قائمة التنفيذ. يمكنك مراجعة ما أنجزته أسفل الصفحة.' : 'أضف مهمة أو أنشئ مشروعًا بمهام متكررة لتظهر هنا تلقائيًا.') + '</p></div>';
    } else {
      pendingTasks.forEach(function (t) {
        html += '<div class="task" data-id="' + esc(t.id) + '">' +
          '<button class="task-check" title="إتمام المهمة" onclick="NoorApp.toggleTask(' + jsString(t.id) + ',true)"></button>' +
          '<div class="task-main" onclick="NoorApp.openTask(' + jsString(t.id) + ')">' +
            '<div class="task-title">' + esc(t.title) + '</div>' +
            (t.desc ? '<div class="task-desc">' + nl2br(t.desc) + '</div>' : '') +
            '<div class="task-chips">' +
              (t.project_name ? '<span class="chip chip-proj">' + esc(t.project_name) + '</span>' : '') +
              (t.carried ? '<span class="chip chip-warn">منقول من الأمس</span>' : '') +
              (t.source === 'project' ? '<span class="chip chip-auto">من مشروع</span>' : '') +
              (t.source === 'rest' ? '<span class="chip chip-rest">عطلة</span>' : '') +
              (t.source === 'barrier' ? '<span class="chip chip-challenge">كسر حد</span>' : '') +
              (t.source === 'journal' ? '<span class="chip chip-auto">يوميات</span>' : '') +
              (t.source === 'study' ? '<span class="chip chip-proj">دراسة</span>' : '') +
              (t.source === 'project_habit' ? '<span class="chip chip-rest">عادة متكررة</span>' : '') +
              (t.challenge ? '<span class="chip chip-challenge">' + (t.challenge.done ? 'تحدٍ مكتمل: ' : 'تحدٍ: ') + esc(t.challenge.title) + '</span>' : '') +
              (t.subs_mode === 'sequence' && t.subs.length > 1 ? '<span class="chip">خطوات متسلسلة</span>' : '') +
              (t.project_repeat && t.project_repeat.required > 1 ? '<span class="chip chip-auto">تكرار: ' + t.project_repeat.done + ' / ' + t.project_repeat.required + '</span>' : (t.need > 1 ? '<span class="chip chip-auto">تكرار: ' + t.done_count + ' / ' + t.need + '</span>' : '')) +
            '</div>' +
            (t.subs && t.subs.length ? renderDailySubtasks(t.id, t.subs, 0) : '') +
            '</div>' +
          '<div class="task-actions">' +
            (t.need > 1 ? '<button class="btn btn-sm" onclick="NoorApp.repeatTask(' + jsString(t.id) + ')" title="تسجيل تكرار">مرة</button>' : '') +
            '<button class="icon-btn" onclick="NoorApp.openTask(' + jsString(t.id) + ')" title="تعديل">✎</button>' +
            '<button class="icon-btn danger" onclick="NoorApp.archiveTask(' + jsString(t.id) + ')" title="أرشفة">✕</button>' +
            '<span class="grip" draggable="true" title="ترتيب"><i></i><i></i><i></i><i></i><i></i><i></i></span>' +
          '</div></div>';
      });
    }
    html += '</div>';
    if (completedTasks.length) {
      html += '<details class="completed-day"><summary><span>منجزات اليوم</span><span class="completed-day__count">' +
        completedTasks.length + ' منجزة</span></summary><div class="completed-day__list">';
      completedTasks.forEach(function (task) {
        html += '<div class="completed-day__row"><span class="completed-day__mark">✓</span>' +
          '<div class="completed-day__main"><strong>' + esc(task.title) + '</strong>' +
          (task.project_name ? '<small>' + esc(task.project_name) + '</small>' : '') + '</div>' +
          '<button class="btn btn-sm btn-ghost" onclick="NoorApp.toggleTask(' + jsString(task.id) + ',false)" title="إعادة المهمة إلى قائمة اليوم">تراجع</button></div>';
      });
      html += '</div></details>';
    }
    $('#content').innerHTML = html;
    bindDnD();
  }
  function statBox(num, label) {
    return '<div class="stat-box"><div class="stat-num">' + esc(num) + '</div><div class="stat-label">' + esc(label) + '</div></div>';
  }
  function bindDnD() {
    var list = $('#task-list');
    if (!list) return;
    var dragId = null;
    $$('.grip').forEach(function (g) {
      g.addEventListener('dragstart', function (e) {
        dragId = g.closest('.task').dataset.id;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', dragId);
      });
    });
    $$('.task').forEach(function (card) {
      card.addEventListener('dragover', function (e) { e.preventDefault(); card.classList.add('drag-over'); });
      card.addEventListener('dragleave', function () { card.classList.remove('drag-over'); });
      card.addEventListener('drop', function (e) {
        e.preventDefault(); card.classList.remove('drag-over');
        if (!dragId || dragId === card.dataset.id) return;
        var cards = Array.prototype.slice.call(list.querySelectorAll('.task'));
        var from = cards.findIndex(function (c) { return c.dataset.id === dragId; });
        var to = cards.findIndex(function (c) { return c.dataset.id === card.dataset.id; });
        if (from < 0 || to < 0) return;
        var moved = cards.splice(from, 1)[0];
        cards.splice(to, 0, moved);
        tryFn(function () { S.reorderTasks(cards.map(function (c) { return c.dataset.id; })); });
        renderToday();
      });
    });
  }

  function subtaskEditorRow(item, index, scope, level) {
    item = item || {};
    scope = scope || 'task';
    level = level || 0;
    var children = Array.isArray(item.children) ? item.children : [];
    return '<div class="noor-subtask-editor-row" data-subtask-row data-subtask-level="' + level + '" data-subtask-id="' + esc(item.id || '') + '">' +
      '<div class="noor-subtask-editor-head"><span class="noor-subtask-order">' + (index + 1) + '</span>' +
      '<input class="input" data-subtask-title value="' + esc(item.title || '') + '" placeholder="عنوان الخطوة">' +
      '<button type="button" class="icon-btn danger" onclick="NoorApp.removeNestedSubtaskRow(this,' + jsString(scope) + ')" title="حذف الخطوة">✕</button></div>' +
      '<textarea class="input" data-subtask-desc rows="2" placeholder="تفاصيل الخطوة وملاحظاتها">' + esc(item.desc || '') + '</textarea>' +
      '<input class="input" data-subtask-source value="' + esc(item.source || '') + '" placeholder="مصدر أو مرجع (اختياري)">' +
      '<div class="noor-subtask-editor-options"><label><input type="checkbox" data-subtask-required ' + (item.required === false || item.optional ? '' : 'checked') + '> مطلوبة</label>' +
      '<label><input type="checkbox" data-subtask-done ' + (item.done ? 'checked' : '') + '> منجزة</label>' +
      '<label>تنفيذ الخطوات داخلها <select class="input" data-subtask-children-mode><option value="sequence" ' + (item.children_mode !== 'parallel' ? 'selected' : '') + '>متسلسل</option><option value="parallel" ' + (item.children_mode === 'parallel' ? 'selected' : '') + '>مستقل</option></select></label></div>' +
      '<div class="noor-subtask-editor-children" data-subtask-children>' +
        children.map(function (child, i) { return subtaskEditorRow(child, i, scope, level + 1); }).join('') +
      '</div><button type="button" class="btn btn-xs btn-ghost noor-subtask-add-child" onclick="NoorApp.addNestedSubtaskRow(this,' + jsString(scope) + ')">+ خطوة داخلها</button></div>';
  }
  function subtaskEditorRoot(scope) {
    return scope === 'project' ? '#pt-subtasks-list' : '#t-subtasks-list';
  }
  function renumberNestedSubtasks(scope) {
    var root = $(subtaskEditorRoot(scope));
    if (!root) return;
    function walk(box, depth) {
      if (!box) return;
      Array.prototype.slice.call(box.children).filter(function (row) { return row.hasAttribute('data-subtask-row'); }).forEach(function (row, index) {
        row.dataset.subtaskLevel = String(depth);
        var label = row.querySelector(':scope > .noor-subtask-editor-head .noor-subtask-order');
        if (label) label.textContent = String(index + 1);
        walk(row.querySelector(':scope > [data-subtask-children]'), depth + 1);
      });
    }
    walk(root, 0);
  }
  function addNestedSubtaskRow(button, scope) {
    var parent = button && button.closest('[data-subtask-row]');
    var box = parent ? parent.querySelector(':scope > [data-subtask-children]') : $(subtaskEditorRoot(scope));
    if (!box) return;
    var rows = Array.prototype.slice.call(box.children).filter(function (row) { return row.hasAttribute('data-subtask-row'); });
    box.insertAdjacentHTML('beforeend', subtaskEditorRow(null, rows.length, scope, parent ? Number(parent.dataset.subtaskLevel || 0) + 1 : 0));
    renumberNestedSubtasks(scope);
  }
  function removeNestedSubtaskRow(button, scope) {
    var row = button && button.closest('[data-subtask-row]');
    if (row) row.remove();
    renumberNestedSubtasks(scope);
  }
  function collectNestedSubtasks(box) {
    if (!box) return [];
    return Array.prototype.slice.call(box.children).filter(function (row) { return row.hasAttribute('data-subtask-row'); }).map(function (row) {
      function child(selector) { return row.querySelector(':scope > ' + selector); }
      var title = child('.noor-subtask-editor-head [data-subtask-title]');
      var desc = child('[data-subtask-desc]');
      var source = child('[data-subtask-source]');
      var required = child('.noor-subtask-editor-options [data-subtask-required]');
      var done = child('.noor-subtask-editor-options [data-subtask-done]');
      var mode = child('[data-subtask-children-mode]');
      return {
        id: row.dataset.subtaskId || '',
        title: title ? title.value.trim() : '',
        desc: desc ? desc.value.trim() : '',
        source: source ? source.value.trim() : '',
        required: !!(required && required.checked),
        done: !!(done && done.checked),
        children_mode: mode ? mode.value : 'sequence',
        children: collectNestedSubtasks(child('[data-subtask-children]'))
      };
    }).filter(function (item) { return !!item.title; });
  }
  function renderSubtaskPreview(items, depth) {
    depth = depth || 0;
    if (!items || !items.length) return '';
    return '<div class="noor-subtask-preview-level" style="--subtask-depth:' + depth + '">' +
      items.map(function (item, index) {
        return '<div class="noor-subtask-preview-item ' + (item.done ? 'is-done' : '') + '">' +
          '<span class="noor-subtask-preview-mark">' + (item.done ? '✓' : String(index + 1)) + '</span>' +
          '<span>' + esc(item.title) + '</span>' +
          (item.required === false || item.optional ? '<small>اختيارية</small>' : '') +
          '</div>' + renderSubtaskPreview(item.children || [], depth + 1);
      }).join('') + '</div>';
  }
  function renderDailySubtasks(taskId, items, depth) {
    depth = depth || 0;
    if (!items || !items.length) return '';
    return '<div class="noor-daily-subtasks" style="--subtask-depth:' + depth + '">' +
      items.map(function (item) {
        return '<div class="subtask-line ' + (item.done ? 'done' : '') + (item.locked ? ' locked' : '') + '" style="--subtask-depth:' + depth + '">' +
          '<button ' + (item.locked ? 'disabled' : '') + ' onclick="event.stopPropagation();NoorApp.toggleSubtask(' + jsString(taskId) + ',' + jsString(item.id) + ',' + (!item.done) + ')" title="' + (item.locked ? 'أكمل الخطوة السابقة أولاً' : 'تبديل') + '"></button>' +
          '<span>' + esc(item.title) + '</span>' +
          (item.optional || item.required === false ? '<span class="chip">اختياري</span>' : '') +
          (item.source ? '<span class="chip chip-auto">' + esc(item.source) + '</span>' : '') +
          '</div>' + renderDailySubtasks(taskId, item.children || [], depth + 1);
      }).join('') + '</div>';
  }

  function openTask(id) {
    var tasks = S.daily().tasks;
    var t = id ? tasks.find(function (x) { return String(x.id) === String(id); }) : null;
    var projects = S.getProjects();
    var canRelinkProject = !t || (t.source || 'manual') === 'manual';
    openModal(t ? 'تعديل المهمة' : 'مهمة جديدة',
      '<div class="field"><label>العنوان</label><input class="input" id="t-title" value="' + esc(t ? t.title : '') + '" placeholder="ماذا تريد أن تنجز؟"></div>' +
      '<div class="field"><label>ملاحظات</label><textarea class="input" id="t-desc" rows="3">' + esc(t ? t.desc : '') + '</textarea></div>' +
      '<div class="field"><label>طريقة تنفيذ الخطوات الرئيسية</label><select class="input" id="t-submode">' +
        '<option value="sequence"' + (!t || t.subs_mode !== 'parallel' ? ' selected' : '') + '>متسلسلة — بالترتيب</option>' +
        '<option value="parallel"' + (t && t.subs_mode === 'parallel' ? ' selected' : '') + '>مستقلة — بأي ترتيب</option></select></div>' +
      '<div class="field"><label>الخطوات الفرعية داخل المهمة</label><div id="t-subtasks-list">' +
        (t && t.subs ? t.subs.map(function (s, i) { return subtaskEditorRow(s, i, 'task', 0); }).join('') : '') +
      '</div><button type="button" class="btn btn-xs btn-ghost" onclick="NoorApp.addNestedSubtaskRow(this,\'task\')">+ إضافة خطوة فرعية</button>' +
      '<p class="count">يمكن إضافة خطوات داخل كل خطوة، وتحديد المطلوب والاختياري وترتيب التنفيذ في كل مستوى.</p></div>' +
      '<div class="field"><label>مصدر عام للخطوات (اختياري)</label><input class="input" id="t-subsource" value="' + esc(t ? t.subs_source || '' : '') + '"></div>' +
      '<div class="field"><label>المشروع</label><select class="input" id="t-project"' + (canRelinkProject ? '' : ' disabled') + '><option value="">بدون مشروع</option>' +
        projects.map(function (p) { return '<option value="' + esc(p.id) + '"' + (t && String(t.project_id) === String(p.id) ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') +
      '</select>' + (canRelinkProject ? '' : '<p class="muted">يرتبط المشروع بهذه المهمة تلقائياً من تعريفها الأصلي، ويمكن تغيير ذلك من قسم المشاريع.</p>') + '</div>' +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.saveTask(' + (t ? jsString(t.id) : 'null') + ')">حفظ</button>' +
      '<button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button></div>');
  }
  function saveTask(id) {
    var title = $('#t-title').value.trim();
    if (!title) return toast('اكتب عنوان المهمة', 'bad');
    var b = {
      title: title, desc: $('#t-desc').value.trim(), project_id: $('#t-project').value || null,
      subs: collectNestedSubtasks($('#t-subtasks-list')), subs_mode: $('#t-submode').value,
      subs_source: $('#t-subsource').value.trim()
    };
    tryFn(function () {
      if (id) S.updateTask(id, b); else S.addTask(b);
      closeModal(); toast('تم الحفظ'); renderToday(); updateTop();
    });
  }

  function toggleTask(id, done) {
    tryFn(function () {
      S.toggleTask(id, done);
      if (state.page === 'timer') renderTimer(); else renderToday();
      updateTop();
    });
  }
  function repeatTask(id) {
    tryFn(function () { S.repeatTask(id); renderToday(); updateTop(); });
  }
  function toggleSubtask(taskId, subId, done) {
    tryFn(function () { S.toggleSubtask(taskId, subId, done); renderToday(); updateTop(); });
  }
  function toggleHabit(id, done) { tryFn(function () { S.toggleHabit(id, done); renderToday(); updateTop(); }); }
  function archiveTask(id) {
    confirmBox('أرشفة المهمة', 'ستُزال المهمة من اليوم وتُحفظ في الأرشيف. هل تتابع؟', function () {
      tryFn(function () { S.archiveTask(id); renderToday(); updateTop(); toast('تمت الأرشفة'); });
    });
  }

  /* ================= الرؤية ================= */
  function renderVision() {
    var values = S.getValues(), goals = S.getGoals();
    var html = '<div class="page-head"><div><h2 class="page-title">القيم والأهداف</h2>' +
      '<p class="page-sub">القيم هي ما تريد أن تتصف به؛ الأهداف هي الطريق إليها.</p></div>' +
      '<div><button class="btn btn-ghost" onclick="NoorApp.openValue()">+ قيمة</button> ' +
      '<button class="btn" onclick="NoorApp.openGoal()">+ هدف</button></div></div>';

    html += '<div class="card"><div class="card-head"><span class="card-title">القيم</span><span class="count">' + values.length + '</span></div><div class="card-body">';
    html += values.length ? values.map(function (v) {
      return '<div class="list-row"><div class="main"><strong>' + esc(v.name) + '</strong>' +
        (v.notes ? '<div class="muted">' + nl2br(v.notes) + '</div>' : '') + '</div>' +
        '<span class="chip chip-auto">' + goals.filter(function (g) { return String(g.value_id) === String(v.id); }).length + ' هدف</span>' +
        '<div class="mini-actions"><button class="icon-btn" onclick="NoorApp.openValue(' + jsString(v.id) + ')">✎</button>' +
        '<button class="icon-btn danger" onclick="NoorApp.archiveValue(' + jsString(v.id) + ')">✕</button></div></div>';
    }).join('') : '<div class="empty-box"><strong>لا توجد قيم بعد</strong><p>ابدأ بما تريد أن يُقال عنك.</p></div>';
    html += '</div></div>';

    html += '<div class="card"><div class="card-head"><span class="card-title">الأهداف</span><span class="count">' + goals.length + '</span></div><div class="card-body">';
    html += goals.length ? goals.map(function (g) {
      return '<div class="list-row goal-summary-row"><div class="main"><strong>' + esc(g.title) + '</strong>' +
        '<div class="muted">' + (g.value_name ? 'قيمة: ' + esc(g.value_name) + ' — ' : '') +
        (g.why ? 'لماذا: ' + esc(g.why) + ' — ' : '') +
        (g.measure ? 'معايير: ' + nl2br(g.measure) + ' — ' : '') +
        'المدة: ' + esc(g.duration_days) + ' يوم · ' + (g.schedule_mode === 'duration' ? 'توزيع تلقائي' : 'مدى يدوي') +
        (g.last_score == null ? '' : ' · آخر تقييم: ' + esc(g.last_score) + '%') + '</div></div>' +
        '<span class="chip chip-proj">' + esc(g.projects || 0) + ' مشروع</span>' +
        '<div class="mini-actions"><button class="btn btn-sm btn-ghost" onclick="NoorApp.openGoalEval(' + jsString(g.id) + ')">تقييم</button>' +
        '<button class="icon-btn" aria-label="تعديل الهدف" onclick="NoorApp.openGoal(' + jsString(g.id) + ')">✎</button>' +
        '<button class="icon-btn danger" aria-label="أرشفة الهدف" onclick="NoorApp.archiveGoal(' + jsString(g.id) + ')">✕</button></div></div>';
    }).join('') : '<div class="empty-box"><strong>لا توجد أهداف بعد</strong><p>اربط كل هدف بقيمة وحدد معيار إنجازه.</p></div>';
    html += '</div></div>';

    html += goalTimeline(goals);

    html += '<div class="card"><div class="card-head"><span class="card-title">العادات المتكررة</span>' +
      '<button class="btn btn-sm" onclick="NoorApp.openHabit()">+ عادة</button></div><div class="card-body">' +
      S.getHabits().map(function (h) {
        return '<div class="list-row"><div class="main"><strong>' + esc(h.title) + '</strong><div class="muted">' + esc(daysLabel(h.days)) + '</div></div>' +
          '<div class="mini-actions"><button class="icon-btn" onclick="NoorApp.openHabit(' + jsString(h.id) + ')">✎</button>' +
          '<button class="icon-btn danger" onclick="NoorApp.archiveHabit(' + jsString(h.id) + ')">✕</button></div></div>';
      }).join('') || '<div class="muted">لا توجد عادات بعد.</div>' + '</div></div>';

    html += '<div class="card"><div class="card-head"><span class="card-title">كسر الحدود</span>' +
      '<button class="btn btn-sm" onclick="NoorApp.openBarrierHost()">+ حاجز</button></div><div class="card-body">' +
      S.getBarriers().map(function (b) {
        return '<div class="list-row"><div class="main"><strong>' + esc(b.title) + '</strong>' +
          '<div class="muted">المتبقي من المهام: ' + b.remaining + '</div></div>' +
          '<button class="btn btn-sm" onclick="NoorApp.openBarrierTask(' + jsString(b.id) + ')">+ مهمة</button></div>' +
          b.tasks.map(function (t) {
            return '<div class="list-row" style="padding-right:30px"><div class="main"><strong>' + esc(t.title) + '</strong>' +
              '<div class="muted">' + esc(t.category) + ' — ' + esc(t.cycle) + (t.reminder ? ' — تذكير: ' + esc(t.reminder) : '') + '</div></div>' +
              (t.used_at ? '<button class="btn btn-sm btn-ghost" onclick="NoorApp.resetBarrierTask(' + jsString(t.id) + ')">إعادة</button>' :
                '<button class="btn btn-sm" onclick="NoorApp.useBarrierTask(' + jsString(t.id) + ')">استخدم</button>') + '</div>';
          }).join('');
      }).join('') || '<div class="muted">لا توجد حواجز بعد.</div>' + '</div></div>';

    html += challengeCard();

    html += '<div class="card"><div class="card-head"><span class="card-title">تقييمات الأهداف</span>' +
      '<button class="btn btn-sm" onclick="NoorApp.openGoalEval()">+ تقييم</button></div><div class="card-body">' +
      S.getGoalEvals().slice(0, 10).map(function (e) {
        var g = goals.find(function (x) { return String(x.id) === String(e.goal_id); });
        return '<div class="list-row"><div class="main"><strong>' + esc(g ? g.title : 'هدف مؤرشف') + '</strong>' +
          '<div class="muted">' + esc(e.date) + (e.notes ? ' — ' + esc(e.notes) : '') + '</div></div>' +
          '<span class="chip chip-ok">' + e.score + '%</span></div>';
      }).join('') || '<div class="muted">لا توجد تقييمات بعد. سجل نسبة التحقق بعد انتهاء مدة الهدف.</div>' + '</div></div>';

    html += '<div class="card"><div class="card-head"><span class="card-title">مهام يوم العطلة</span>' +
      '<button class="btn btn-sm" onclick="NoorApp.openRestTask()">+ مهمة</button></div><div class="card-body">' +
      S.getRestTasks().map(function (r) {
        return '<div class="list-row"><div class="main"><strong>' + esc(r.title) + '</strong></div>' +
          '<button class="icon-btn danger" onclick="NoorApp.archiveRestTask(' + jsString(r.id) + ')">✕</button></div>';
      }).join('') || '<div class="muted">لا توجد مهام للعطلة بعد.</div>' + '</div></div>';

    $('#content').innerHTML = html;
    bindGoalDnD();
  }
  function goalTimeline(goals) {
    if (!goals.length) {
      return '<div class="card goal-timeline"><div class="card-head"><span class="card-title">التوزيع الزمني للأهداف</span></div><div class="card-body"><div class="empty-box"><strong>ابدأ بتوزيع أهدافك</strong><p>يمكنك تحديد مدة يوزعها نور تلقائياً، أو اختيار فترة زمنية بنفسك.</p></div></div></div>';
    }
    var ordered = goals.slice().sort(function (a, b) {
      return Number(a.sort || 0) - Number(b.sort || 0) || String(a.start_date).localeCompare(String(b.start_date));
    });
    var starts = ordered.map(function (g) { return g.start_date || S.todayStr(); }).sort();
    var ends = ordered.map(function (g) { return g.end_date || S.addDays(g.start_date || S.todayStr(), 6); }).sort();
    var minDate = starts[0], maxDate = ends[ends.length - 1];
    var startMs = new Date(minDate + 'T00:00:00Z').getTime();
    var endMs = new Date(maxDate + 'T00:00:00Z').getTime();
    var totalDays = Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);
    var stepMonths = totalDays <= 120 ? 1 : (totalDays <= 730 ? 3 : 12);
    var cursor = new Date(startMs);
    cursor.setUTCDate(1);
    if (stepMonths === 12) cursor.setUTCMonth(0);
    else if (stepMonths === 3) cursor.setUTCMonth(Math.floor(cursor.getUTCMonth() / 3) * 3);
    while (cursor.getTime() < startMs) cursor.setUTCMonth(cursor.getUTCMonth() + stepMonths);
    var ticks = [];
    for (var guard = 0; cursor.getTime() <= endMs && guard < 100; guard++) {
      var tickMs = cursor.getTime();
      var tickDate = cursor.getUTCFullYear() + '-' + String(cursor.getUTCMonth() + 1).padStart(2, '0') + '-01';
      var label = stepMonths === 12
        ? String(cursor.getUTCFullYear())
        : (S.MONTHS ? S.MONTHS[cursor.getUTCMonth()] : String(cursor.getUTCMonth() + 1)) + ' ' + cursor.getUTCFullYear();
      var position = (tickMs - startMs) / Math.max(1, endMs - startMs) * 100;
      if (position > 1 && position < 99) {
        ticks.push('<span class="goal-time-tick" style="left:' + position.toFixed(2) + '%">' + esc(label) + '</span>');
      }
      cursor.setUTCMonth(cursor.getUTCMonth() + stepMonths);
    }
    var today = S.todayStr();
    var todayMs = new Date(today + 'T00:00:00Z').getTime();
    var todayLeft = (todayMs - startMs) / 86400000 / totalDays * 100;
    var todayMarker = todayLeft >= 0 && todayLeft <= 100
      ? '<i class="goal-today-marker" style="left:' + todayLeft.toFixed(3) + '%" aria-hidden="true"></i>' : '';
    var lanes = ordered.map(function (g) {
      var from = g.start_date || S.todayStr();
      var to = g.end_date || S.addDays(from, 6);
      var offset = Math.max(0, Math.round((new Date(from + 'T00:00:00Z').getTime() - startMs) / 86400000));
      var length = Math.max(1, Math.round((new Date(to + 'T00:00:00Z').getTime() - new Date(from + 'T00:00:00Z').getTime()) / 86400000) + 1);
      var left = Math.max(0, Math.min(100, offset / totalDays * 100));
      var width = Math.max(0.6, Math.min(100 - left, length / totalDays * 100));
      var mode = g.schedule_mode === 'duration' ? 'تلقائي' : 'يدوي';
      var title = g.title + ' — ' + from + ' إلى ' + to + '، ' + length + ' يوم';
      return '<div class="goal-time-row" data-goal-id="' + esc(g.id) + '">' +
        '<div class="goal-time-label" draggable="true" tabindex="0" role="group" data-goal-order-handle aria-label="ترتيب الهدف ' + esc(g.title) + '، استخدم Alt مع السهمين للأعلى والأسفل">' +
          '<span class="goal-order-grip" aria-hidden="true">⠿</span>' +
          '<span class="goal-time-name"><strong>' + esc(g.title) + '</strong><small>' + esc(from) + ' — ' + esc(to) + ' · ' + length + ' يوم · ' + mode + '</small></span>' +
          '<span class="goal-order-actions"><button type="button" data-goal-move="up" aria-label="تحريك ' + esc(g.title) + ' للأعلى" title="للأعلى">↑</button><button type="button" data-goal-move="down" aria-label="تحريك ' + esc(g.title) + ' للأسفل" title="للأسفل">↓</button></span>' +
        '</div>' +
        '<div class="goal-time-track" data-total-days="' + totalDays + '" dir="ltr">' + todayMarker +
          '<button type="button" class="goal-time-bar" data-goal-id="' + esc(g.id) + '" data-start-date="' + esc(from) + '" data-duration-days="' + length + '"' +
            ' style="left:' + left.toFixed(3) + '%;width:' + width.toFixed(3) + '%"' +
            ' role="slider" aria-label="تحريك مدة الهدف ' + esc(g.title) + '"' +
            ' aria-valuemin="0" aria-valuemax="' + Math.max(1, totalDays - length) + '" aria-valuenow="' + Math.max(0, offset) + '"' +
            ' aria-valuetext="' + esc(from + ' إلى ' + to) + '" aria-keyshortcuts="ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight"' +
            ' title="اسحب يميناً أو يساراً لتحريك المدة، أو استخدم الأسهم للتعديل">' +
            '<span>' + esc(g.title) + '</span>' +
          '</button>' +
        '</div>' +
      '</div>';
    }).join('');
    var automaticCount = ordered.filter(function (g) { return g.schedule_mode === 'duration'; }).length;
    return '<div class="card goal-timeline"><div class="card-head"><div><span class="card-title">التوزيع الزمني للأهداف</span><span class="goal-timeline-sub">رتّب الأهداف بالسحب، وحرّك الشريط لتغيير موعده مع الحفاظ على مدته.</span></div>' +
      '<div class="goal-timeline-actions">' +
        (automaticCount ? '<button class="btn btn-sm btn-ghost" type="button" data-auto-schedule-goals>إعادة توزيع الأهداف التلقائية</button>' : '') +
        '<span class="count">المدة: ' + totalDays + ' يوم</span>' +
      '</div></div>' +
      '<div class="card-body"><div class="goal-time-scroll" tabindex="0" role="region" aria-label="الخط الزمني لتوزيع الأهداف"><div class="goal-time-canvas">' +
        '<div class="goal-time-axis"><span>' + esc(minDate) + '</span>' + ticks.join('') + '<span>' + esc(maxDate) + '</span></div>' +
        lanes +
      '</div></div><p class="goal-timeline-help">الهدف التلقائي يبدأ من بداية الخطة ويأتي بعد الهدف التلقائي السابق حسب ترتيب القائمة. الأهداف اليدوية تبقى في تواريخها المحددة. على الهاتف مرر من محور التاريخ أو المساحة الفارغة أفقياً، واسحب الشريط نفسه لتحريك الهدف.</p></div></div>';
  }
  function bindGoalDnD() {
    var timeline = document.querySelector('.goal-timeline');
    if (!timeline) return;
    var draggingId = null;
    function moveGoalToIndex(id, nextIndex) {
      var ids = Array.prototype.map.call(timeline.querySelectorAll('.goal-time-row'), function (item) { return item.dataset.goalId; });
      var from = ids.indexOf(String(id));
      if (from < 0) return;
      var target = Math.max(0, Math.min(ids.length - 1, Number(nextIndex)));
      if (target === from) return;
      ids.splice(from, 1);
      ids.splice(target, 0, String(id));
      tryFn(function () {
        S.reorderGoals(ids);
        renderVision();
        toast('تم تحديث ترتيب الأهداف');
      });
    }
    var orderHandles = timeline.querySelectorAll('[data-goal-order-handle]');
    Array.prototype.forEach.call(orderHandles, function (handle) {
      handle.addEventListener('keydown', function (event) {
        if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
        event.preventDefault();
        var row = handle.closest('.goal-time-row');
        if (!row) return;
        var ids = Array.prototype.map.call(timeline.querySelectorAll('.goal-time-row'), function (item) { return item.dataset.goalId; });
        var index = ids.indexOf(row.dataset.goalId);
        moveGoalToIndex(row.dataset.goalId, index + (event.key === 'ArrowUp' ? -1 : 1));
      });
      handle.querySelectorAll('[data-goal-move]').forEach(function (button) {
        button.addEventListener('click', function (event) {
          event.preventDefault();
          event.stopPropagation();
          var row = handle.closest('.goal-time-row');
          if (!row) return;
          var ids = Array.prototype.map.call(timeline.querySelectorAll('.goal-time-row'), function (item) { return item.dataset.goalId; });
          var index = ids.indexOf(row.dataset.goalId);
          moveGoalToIndex(row.dataset.goalId, index + (button.dataset.goalMove === 'up' ? -1 : 1));
        });
      });
      handle.addEventListener('dragstart', function (event) {
        if (event.target && event.target.closest && event.target.closest('button')) { event.preventDefault(); return; }
        var row = handle.closest('.goal-time-row');
        draggingId = row ? row.dataset.goalId : null;
        if (!draggingId) return;
        handle.classList.add('is-dragging');
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', draggingId);
        }
      });
      handle.addEventListener('dragend', function () {
        draggingId = null;
        handle.classList.remove('is-dragging');
        timeline.querySelectorAll('.goal-time-row').forEach(function (row) { row.classList.remove('drop-target'); });
      });
    });
    timeline.querySelectorAll('.goal-time-row').forEach(function (row) {
      row.addEventListener('dragover', function (event) {
        if (!draggingId || row.dataset.goalId === draggingId) return;
        event.preventDefault();
        row.classList.add('drop-target');
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      });
      row.addEventListener('dragleave', function () { row.classList.remove('drop-target'); });
      row.addEventListener('drop', function (event) {
        if (!draggingId || row.dataset.goalId === draggingId) return;
        event.preventDefault();
        var ids = Array.prototype.map.call(timeline.querySelectorAll('.goal-time-row'), function (item) { return item.dataset.goalId; });
        var from = ids.indexOf(draggingId), to = ids.indexOf(row.dataset.goalId);
        if (from < 0 || to < 0) return;
        ids.splice(from, 1);
        ids.splice(to, 0, draggingId);
        tryFn(function () {
          S.reorderGoals(ids);
          renderVision();
          toast('تم تحديث ترتيب الأهداف والتوزيع التلقائي');
        });
      });
    });
    var autoButton = timeline.querySelector('[data-auto-schedule-goals]');
    if (autoButton) autoButton.addEventListener('click', function () {
      confirmBox('إعادة توزيع الأهداف التلقائية',
        'سيعيد نور ترتيب الأهداف المحددة بالمدة بدءاً من بداية الخطة، وفق ترتيبها الحالي. لن تتغير الأهداف ذات المدى اليدوي.',
        function () {
          tryFn(function () { S.autoScheduleGoals(); renderVision(); toast('تمت إعادة التوزيع'); });
        });
    });
    timeline.querySelectorAll('.goal-time-bar').forEach(function (bar) {
      var pointer = null;
      bar.addEventListener('pointerdown', function (event) {
        if (event.button !== undefined && event.button !== 0) return;
        var track = bar.parentElement;
        pointer = {
          id: event.pointerId,
          startX: event.clientX,
          width: Math.max(1, track.getBoundingClientRect().width),
          totalDays: Math.max(1, Number(track.dataset.totalDays) || 1),
          delta: 0,
          moved: false
        };
        try { bar.setPointerCapture(event.pointerId); } catch (_) {}
        bar.classList.add('is-moving');
        event.preventDefault();
      });
      bar.addEventListener('pointermove', function (event) {
        if (!pointer || (pointer.id !== undefined && event.pointerId !== pointer.id)) return;
        pointer.delta = event.clientX - pointer.startX;
        if (Math.abs(pointer.delta) > 3) pointer.moved = true;
        if (pointer.moved) bar.style.transform = 'translateX(' + pointer.delta + 'px)';
      });
      function finishMove(event, cancelled) {
        if (!pointer || (event && pointer.id !== undefined && event.pointerId !== pointer.id)) return;
        var drag = pointer;
        pointer = null;
        bar.style.transform = '';
        bar.classList.remove('is-moving');
        if (cancelled || !drag.moved) return;
        var dayShift = Math.round(drag.delta / drag.width * drag.totalDays);
        if (!dayShift) return;
        var id = bar.dataset.goalId;
        var start = S.addDays(bar.dataset.startDate, dayShift);
        var duration = Math.max(1, Number(bar.dataset.durationDays) || 1);
        var end = S.addDays(start, duration - 1);
        tryFn(function () {
          S.updateGoal(id, { schedule_mode: 'range', start_date: start, end_date: end, duration_days: duration });
          renderVision();
          toast('تم تحريك الهدف مع الحفاظ على مدته');
        });
      }
      bar.addEventListener('pointerup', function (event) { finishMove(event, false); });
      bar.addEventListener('pointercancel', function (event) { finishMove(event, true); });
      bar.addEventListener('lostpointercapture', function (event) { if (pointer) finishMove(event, false); });
      bar.addEventListener('keydown', function (event) {
        var shift = event.shiftKey ? 7 : 1;
        var days = event.key === 'ArrowRight' ? shift : (event.key === 'ArrowLeft' ? -shift : 0);
        if (!days) return;
        event.preventDefault();
        var start = S.addDays(bar.dataset.startDate, days);
        var duration = Math.max(1, Number(bar.dataset.durationDays) || 1);
        tryFn(function () {
          S.updateGoal(bar.dataset.goalId, {
            schedule_mode: 'range',
            start_date: start,
            end_date: S.addDays(start, duration - 1),
            duration_days: duration
          });
          renderVision();
          toast('تم تعديل موعد الهدف');
        });
      });
    });
  }
    function daysLabel(days) {
    var arr = String(days || '').split(',').map(Number).filter(function (x) { return x >= 0 && x <= 6; });
    return arr.length ? arr.map(function (x) { return S.WEEKDAYS[x]; }).join('، ') : 'كل يوم';
  }
  function dayPicker(selected) {
    var sel = String(selected || '').split(',').map(Number);
    return '<div class="field"><label>الأيام</label><div>' + S.WEEKDAYS.map(function (name, i) {
      return '<label style="display:inline-flex;gap:4px;align-items:center;margin-left:12px;font-size:13px">' +
        '<input type="checkbox" name="days" value="' + i + '"' + (sel.indexOf(i) >= 0 ? ' checked' : '') + '> ' + name + '</label>';
    }).join('') + '</div></div>';
  }
  function pickedDays() {
    return $('input[name="days"]:checked').map(function (x) { return x.value; }).join(',');
  }
  function projectDaysPicker(selected) {
    var values = String(selected || '').split(',').map(Number);
    return '<div class="field"><label>أيام ظهور العادة (يُستخدم هذا الحقل عند اختيار نوع «عادة»)</label><div class="project-day-picker">' +
      S.WEEKDAYS.map(function (name, i) {
        return '<label><input type="checkbox" name="project-days" value="' + i + '"' + (values.indexOf(i) >= 0 ? ' checked' : '') + '> ' + esc(name) + '</label>';
      }).join('') + '</div><p class="muted">تظهر العادة في الأيام المحددة فقط طوال مدة المشروع.</p></div>';
  }
  function pickedProjectDays() {
    return $('input[name="project-days"]:checked').map(function (x) { return x.value; }).join(',');
  }

  function openValue(id) {
    var v = id ? S.getValues().find(function (x) { return String(x.id) === String(id); }) : null;
    openModal(v ? 'تعديل القيمة' : 'قيمة جديدة',
      '<div class="field"><label>الاسم</label><input class="input" id="v-name" value="' + esc(v ? v.name : '') + '"></div>' +
      '<div class="field"><label>ملاحظات</label><textarea class="input" id="v-notes" rows="3">' + esc(v ? v.notes : '') + '</textarea></div>' +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.saveValue(' + (v ? jsString(v.id) : 'null') + ')">حفظ</button>' +
      '<button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button></div>');
  }
  function saveValue(id) {
    var name = $('#v-name').value.trim();
    if (!name) return toast('اكتب اسم القيمة', 'bad');
    tryFn(function () { if (id) S.updateValue(id, { name: name, notes: $('#v-notes').value }); else S.addValue({ name: name, notes: $('#v-notes').value }); closeModal(); renderVision(); });
  }
  function archiveValue(id) { confirmBox('أرشفة القيمة', 'ستُنقل القيمة إلى الأرشيف.', function () { tryFn(function () { S.archiveValue(id); renderVision(); }); }); }

  function goalAutoStartPreview(goalId) {
    var goals = S.getGoals().filter(function (goal) {
      return goal.schedule_mode === 'duration';
    }).sort(function (a, b) { return Number(a.sort || 0) - Number(b.sort || 0); });
    var cursor = S.getSettings().plan_start || S.todayStr();
    for (var i = 0; i < goals.length; i++) {
      if (goalId && String(goals[i].id) === String(goalId)) return cursor;
      cursor = S.addDays(cursor, Math.max(1, Number(goals[i].duration_days) || 1));
    }
    return cursor;
  }
  function syncGoalScheduleForm(excludeId) {
    var mode = $('#g-schedule-mode'), durationFields = $('#g-duration-fields'), rangeFields = $('#g-range-fields');
    var hint = $('#g-schedule-hint');
    if (!mode || !durationFields || !rangeFields) return;
    var automatic = mode.value === 'duration';
    durationFields.hidden = !automatic;
    rangeFields.hidden = automatic;
    if (hint) hint.textContent = automatic
      ? 'يبدأ الهدف بعد الأهداف التلقائية السابقة، وفق ترتيبها، ومن بداية خطة نور.'
      : 'حدد تاريخ البداية والنهاية بنفسك. سيحافظ نور على هذه الفترة كما اخترتها.';
    var preview = $('#g-auto-start-preview');
    if (preview) preview.textContent = goalAutoStartPreview(excludeId);
  }
  function openGoal(id) {
    var g = id ? S.getGoals().find(function (x) { return String(x.id) === String(id); }) : null;
    var values = S.getValues();
    var scheduleMode = g ? (g.schedule_mode || 'range') : 'duration';
    var start = g ? g.start_date : S.todayStr();
    var end = g ? g.end_date : S.addDays(start, 6);
    var duration = g ? g.duration_days : 7;
    openModal(g ? 'تعديل الهدف' : 'هدف جديد',
      '<div class="field"><label for="g-title">العنوان</label><input class="input" id="g-title" value="' + esc(g ? g.title : '') + '"></div>' +
      '<div class="field"><label for="g-value">القيمة</label><select class="input" id="g-value"><option value="">بدون قيمة</option>' +
        values.map(function (v) { return '<option value="' + esc(v.id) + '"' + (g && g.value_id === v.id ? ' selected' : '') + '>' + esc(v.name) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="g-why">لماذا تريد تحقيقه؟</label><textarea class="input" id="g-why" rows="2">' + esc(g ? g.why : '') + '</textarea></div>' +
      '<div class="field"><label for="g-measure">معايير قياس الإنجاز أو الاختبار النهائي</label><textarea class="input" id="g-measure" rows="3" placeholder="اكتب كل معيار في سطر مستقل، أو صف الاختبار الذي ستقيس به تقدمك عند نهاية المدة.">' + esc(g ? g.measure : '') + '</textarea><p class="muted">تُستخدم هذه المعايير لتقدير مقدار ما حققته من الهدف، وليس لمجرد تحديد إن كان مكتملاً أم لا.</p></div>' +
      '<div class="field"><label for="g-schedule-mode">طريقة توزيع الهدف</label><select class="input" id="g-schedule-mode">' +
        '<option value="duration"' + (scheduleMode === 'duration' ? ' selected' : '') + '>تحديد مدة — يوزعها نور تلقائياً</option>' +
        '<option value="range"' + (scheduleMode === 'range' ? ' selected' : '') + '>تحديد المدى الزمني بنفسي</option>' +
      '</select><p class="muted" id="g-schedule-hint"></p></div>' +
      '<div id="g-duration-fields"><div class="field"><label for="g-duration">مدة الهدف بالأيام</label><input class="input" type="number" min="1" max="36525" step="1" id="g-duration" value="' + esc(duration) + '"></div>' +
        '<div class="field-static goal-auto-preview">موعد البداية التلقائي المتوقع: <strong id="g-auto-start-preview"></strong></div></div>' +
      '<div id="g-range-fields"><div class="grid grid-2"><div class="field"><label for="g-start">تاريخ البداية</label><input class="input" type="date" id="g-start" value="' + esc(start) + '"></div>' +
        '<div class="field"><label for="g-end">تاريخ النهاية</label><input class="input" type="date" id="g-end" value="' + esc(end) + '"></div></div></div>' +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.saveGoal(' + (g ? jsString(g.id) : 'null') + ')">حفظ</button>' +
      '<button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button></div>');
    $('#g-schedule-mode').addEventListener('change', function () { syncGoalScheduleForm(id); });
    syncGoalScheduleForm(id);
  }
  function saveGoal(id) {
    var title = $('#g-title').value.trim();
    var scheduleMode = $('#g-schedule-mode').value;
    if (!title) return toast('اكتب عنوان الهدف', 'bad');
    var b = {
      title: title,
      value_id: $('#g-value').value || null,
      why: $('#g-why').value.trim(),
      measure: $('#g-measure').value.trim(),
      schedule_mode: scheduleMode
    };
    if (scheduleMode === 'duration') {
      var duration = Number($('#g-duration').value);
      if (!Number.isInteger(duration) || duration < 1 || duration > 36525) return toast('اجعل مدة الهدف بين يوم واحد و100 سنة', 'bad');
      b.duration_days = duration;
    } else {
      var start = $('#g-start').value, end = $('#g-end').value;
      if (!start || !end || end < start) return toast('تحقق من تاريخ البداية والنهاية', 'bad');
      b.start_date = start;
      b.end_date = end;
      b.duration_days = Math.round((new Date(end + 'T00:00:00Z') - new Date(start + 'T00:00:00Z')) / 86400000) + 1;
    }
    tryFn(function () {
      if (id) S.updateGoal(id, b); else S.addGoal(b);
      closeModal();
      renderVision();
    });
  }
    function archiveGoal(id) { confirmBox('أرشفة الهدف', 'ستُنقل كل بيانات الهدف إلى الأرشيف.', function () { tryFn(function () { S.archiveGoal(id); renderVision(); }); }); }

  function openHabit(id) {
    var h = id ? S.getHabits().find(function (x) { return String(x.id) === String(id); }) : null;
    openModal(h ? 'تعديل العادة' : 'عادة جديدة',
      '<div class="field"><label>العنوان</label><input class="input" id="h-title" value="' + esc(h ? h.title : '') + '"></div>' +
      dayPicker(h ? h.days : '') +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.saveHabit(' + (h ? jsString(h.id) : 'null') + ')">حفظ</button>' +
      '<button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button></div>');
  }
  function saveHabit(id) {
    var title = $('#h-title').value.trim();
    if (!title) return toast('اكتب عنوان العادة', 'bad');
    tryFn(function () {
      if (id) S.updateHabit(id, { title: title, days: pickedDays() }); else S.addHabit({ title: title, days: pickedDays() });
      closeModal();
      if (state.page === 'today') renderToday(); else renderVision();
    });
  }
  function archiveHabit(id) {
    tryFn(function () {
      S.archiveHabit(id);
      if (state.page === 'today') renderToday(); else renderVision();
    });
  }

  function openBarrierHost() {
    openModal('حاجز جديد', '<div class="field"><label>اسم الحاجز</label><input class="input" id="bh-title" placeholder="مثال: الخوف من الفشل"></div>' +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.saveBarrierHost()">حفظ</button><button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button></div>');
  }
  function saveBarrierHost() {
    var title = $('#bh-title').value.trim();
    if (!title) return toast('اكتب اسم الحاجز', 'bad');
    tryFn(function () { S.addBarrierHost({ title: title }); closeModal(); renderVision(); });
  }
  function openBarrierTask(hostId) {
    openModal('مهمة كسر حد',
      '<div class="field"><label>العنوان</label><input class="input" id="bt-title"></div>' +
      '<div class="grid grid-2"><div class="field"><label>التصنيف</label><select class="input" id="bt-cat"><option>عام</option><option>خوف</option><option>تسويف</option><option>طاقة</option></select></div>' +
      '<div class="field"><label>الدورة</label><select class="input" id="bt-cycle"><option>يومي</option><option>أسبوعي</option><option>مرة واحدة</option></select></div></div>' +
      '<div class="field"><label>التذكير</label><input class="input" id="bt-reminder" placeholder="نص التذكير"></div>' +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.saveBarrierTask(' + jsString(hostId) + ')">حفظ</button><button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button></div>');
  }
  function saveBarrierTask(hostId) {
    var title = $('#bt-title').value.trim();
    if (!title) return toast('اكتب العنوان', 'bad');
    tryFn(function () {
      S.addBarrierTask(hostId, { title: title, category: $('#bt-cat').value, cycle: $('#bt-cycle').value, reminder: $('#bt-reminder').value.trim() });
      closeModal(); renderVision();
    });
  }
  function useBarrierTask(id) { tryFn(function () { S.useBarrierTask(id); renderVision(); toast('تم استخدام المهمة'); }); }
  function resetBarrierTask(id) { tryFn(function () { S.resetBarrierTask(id); renderVision(); }); }

  function openChallenge(id) {
    var c = id ? S.getChallenges().find(function (x) { return String(x.id) === String(id); }) : null;
    var options = {};
    S.daily().tasks.forEach(function (t) {
      var stableId = ['project', 'study', 'project_habit'].indexOf(t.source) >= 0 && t.src_id ? t.src_id : t.id;
      options[String(stableId)] = { id: stableId, title: t.title };
    });
    S.getProjects().forEach(function (p) {
      if (p.type === 'دراسة' || p.type === 'عادة') {
        options[String(p.id)] = { id: p.id, title: p.name + (p.type === 'دراسة' ? ' — جلسة الدراسة' : ' — العادة المتكررة') };
      }
      (p.tasks || []).forEach(function (task) {
        options[String(task.id)] = { id: task.id, title: p.name + ' — ' + task.title };
      });
    });
    var taskOptions = Object.keys(options).map(function (key) { return options[key]; })
      .sort(function (a, b) { return String(a.title).localeCompare(String(b.title), 'ar'); });
    openModal(c ? 'تعديل التحدي' : 'تحدٍ جديد',
      '<div class="field"><label>عنوان التحدي</label><input class="input" id="c-title" value="' + esc(c ? c.title : '') + '"></div>' +
      '<div class="field"><label>المهمة التي ترتبط بها الشارة</label><select class="input" id="c-task"><option value="">اختر المهمة المرتبطة</option>' +
        taskOptions.map(function (t) {
          return '<option value="' + esc(t.id) + '"' + (c && String(c.task_id || '') === String(t.id) ? ' selected' : '') + '>' + esc(t.title) + '</option>';
        }).join('') + '</select><p class="muted">تبقى الشارة مرتبطة بنفس المهمة أو المشروع المتكرر، حتى عند توليد سجل يوم جديد.</p></div>' +
      '<div class="field"><label>مدة التحدي بالأيام</label><input class="input" type="number" min="1" id="c-days" value="' + (c ? c.days : 30) + '"></div>' +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.saveChallenge(' + (c ? jsString(c.id) : 'null') + ')">حفظ</button>' +
      '<button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button></div>');
  }
  function saveChallenge(id) {
    var title = $('#c-title').value.trim(), taskId = $('#c-task').value;
    if (!title) return toast('اكتب عنوان التحدي', 'bad');
    if (!taskId) return toast('حدد المهمة المرتبطة بالتحدي', 'bad');
    var b = { title: title, task_id: taskId, days: $('#c-days').value };
    tryFn(function () {
      if (id) S.updateChallenge(id, b); else S.addChallenge(b);
      closeModal(); if (state.page === 'today') renderToday(); if (state.page === 'vision') renderVision();
    });
  }
    function toggleChallenge(id, done) {
    tryFn(function () {
      S.toggleChallenge(id, done);
      if (state.page === 'vision') renderVision(); else renderToday();
      toast('تم تسجيل التحدي');
    });
  }
  function archiveChallenge(id) {
    confirmBox('أرشفة التحدي', 'ستُنقل التحدي إلى الأرشيف.', function () {
      tryFn(function () {
        S.archiveChallenge(id);
        if (state.page === 'vision') renderVision(); else renderToday();
      });
    });
  }

  function goalEvaluationContext(goalId, goals) {
    var goal = goals.find(function (item) { return String(item.id) === String(goalId); });
    var context = $('#e-goal-context');
    if (!context) return goal || null;
    if (!goal) {
      context.innerHTML = '<p class="muted">اختر هدفاً لعرض معاييره.</p>';
      return null;
    }
    context.innerHTML = '<strong>معايير الهدف</strong>' +
      '<div>' + (goal.measure ? nl2br(goal.measure) : '<span class="muted">لم تُحدد معايير بعد. يمكنك إضافتها من تعديل الهدف.</span>') + '</div>' +
      '<small>الفترة المحددة: ' + esc(goal.start_date) + ' — ' + esc(goal.end_date) + ' · ' + esc(goal.duration_days) + ' يوم</small>';
    return goal;
  }
  function openGoalEval(goalId) {
    var goals = S.getGoals();
    if (!goals.length) return toast('أضف هدفًا أولًا', 'bad');
    var selected = goals.find(function (goal) { return String(goal.id) === String(goalId || ''); }) || goals[0];
    openModal('تقييم مدى تحقيق الهدف',
      '<div class="field"><label for="e-goal">الهدف</label><select class="input" id="e-goal">' +
        goals.map(function (g) { return '<option value="' + esc(g.id) + '"' + (String(g.id) === String(selected.id) ? ' selected' : '') + '>' + esc(g.title) + '</option>'; }).join('') + '</select></div>' +
      '<div class="goal-eval-context" id="e-goal-context" aria-live="polite"></div>' +
      '<div class="grid grid-2"><div class="field"><label for="e-score">نسبة ما تحقق (%)</label><input class="input" type="number" min="0" max="100" step="1" id="e-score" value="" placeholder="0 إلى 100" required></div>' +
      '<div class="field"><label for="e-date">تاريخ التقييم</label><input class="input" type="date" id="e-date" value="' + esc(selected.end_date || S.todayStr()) + '" required></div></div>' +
      '<p class="muted">استخدم معايير الهدف والاختبار النهائي لتقدير درجة ما تحقق، لا لتحديد نجاحه أو فشله فقط.</p>' +
      '<div class="field"><label for="e-notes">ملاحظات التقييم</label><textarea class="input" id="e-notes" rows="3" placeholder="ما الذي تحقق فعلياً؟ وما الذي بقي؟"></textarea></div>' +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.saveGoalEval()">حفظ التقييم</button><button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button></div>');
    goalEvaluationContext(selected.id, goals);
    $('#e-goal').addEventListener('change', function () {
      var goal = goalEvaluationContext(this.value, goals);
      if (goal) $('#e-date').value = goal.end_date || S.todayStr();
    });
  }
  function saveGoalEval() {
    var scoreText = $('#e-score').value.trim();
    var date = $('#e-date').value;
    if (scoreText === '' || !Number.isFinite(Number(scoreText)) || Number(scoreText) < 0 || Number(scoreText) > 100) {
      return toast('أدخل نسبة صحيحة بين 0 و100', 'bad');
    }
    if (!date) return toast('حدد تاريخ التقييم', 'bad');
    tryFn(function () {
      S.addGoalEval({ goal_id: $('#e-goal').value, score: Number(scoreText), date: date, notes: $('#e-notes').value.trim() });
      closeModal();
      if (state.page === 'stats') renderStats(); else renderVision();
      toast('تم حفظ التقييم');
    });
  }

  function openRestTask() {
    openModal('مهمة يوم العطلة', '<div class="field"><label>العنوان</label><input class="input" id="r-title" placeholder="مهمة بسيطة تحفظ الاستمرارية"></div>' +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.saveRestTask()">حفظ</button><button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button></div>');
  }
  function saveRestTask() {
    var title = $('#r-title').value.trim();
    if (!title) return toast('اكتب العنوان', 'bad');
    tryFn(function () { S.addRestTask({ title: title }); closeModal(); renderVision(); });
  }
  function archiveRestTask(id) { tryFn(function () { S.archiveRestTask(id); renderVision(); }); }

  /* ================= المشاريع ================= */
  /* ================= المشاريع — تشريح بطاقة الفهرس (المكتبة/المشاريع/المؤقت) ================= */
  function projectTypeInfo(k) {
    var map = {
      'عام': { icon: '📁', title: 'عام' }, 'كتاب': { icon: '📕', title: 'كتاب' },
      'فيديو': { icon: '🎬', title: 'فيديو' }, 'عادة': { icon: '🔁', title: 'عادة متكررة' },
      'كورس': { icon: '🎓', title: 'كورس' }, 'دراسة': { icon: '📚', title: 'دراسة' }
    };
    return map[k] || map['عام'];
  }
  /* المشاريع تبقى في قسم المشاريع؛ المكتبة تحفظ مصادر مستقلة مرتبطة بها عند الحاجة. */
  var LIBRARY_TYPES = [];
  function projectFocusMinutes(pid) {
    var since = S.weekStart(S.todayStr());
    return S.getSessions(500).reduce(function (sum, s) {
      return sum + (String(s.project_id) === String(pid) && s.mode !== 'break' && String(s.date || '') >= since ? (Number(s.minutes) || 0) : 0);
    }, 0);
  }
  /* نسخة منقولة من الأصل: بطاقات المشاريع مع تركيز الأسبوع والطابور والتركيز والتركيز الدقيق */
  function renderProjects() {
    var all = S.getProjects(), goals = S.getGoals(), today = S.todayStr();
    var parallelAll = Number(S.getSettings().parallel_projects) === 1;
    var active = [], queued = [], outside = [], done = [], blockedGoals = Object.create(null);
    all.forEach(function (p) {
      if (p.completed_at) { done.push(p); return; }
      var sequential = !!p.goal_id && !parallelAll && p.flow !== 'parallel';
      var key = sequential ? String(p.goal_id) : '';
      var startDate = p.start_date || '';
      var endDate = p.duration > 0 && startDate ? S.addDays(startDate, p.duration - 1) : '';
      var stage = 'active';
      if (!p.active) stage = 'paused';
      else if (sequential && p.goal_archived) stage = 'goalArchived';
      else if (startDate && today < startDate) stage = 'upcoming';
      else if (endDate && today > endDate) stage = 'expired';
      else if (sequential && blockedGoals[key]) stage = 'queued';
      p._stage = stage;
      p._stage_label = ({active:'ضمن مدة التنفيذ',queued:'بانتظار المشروع السابق',upcoming:'لم يبدأ بعد',expired:'انتهت المدة — يحتاج مراجعة',paused:'موقوف مؤقتاً',goalArchived:'الهدف مؤرشف'})[stage];
      if (sequential) blockedGoals[key] = true;
      if (stage === 'active') active.push(p);
      else if (stage === 'queued') queued.push(p);
      else outside.push(p);
    });
    var pcard = function (p) {
      var pt = projectTypeInfo(p.type), g = goals.find(function (x) { return String(x.id) === String(p.goal_id); });
      var isMedia = ['كتاب','فيديو','كورس'].indexOf(p.type) >= 0;
      var remaining = (p.tasks || []).filter(function (t) { return !t.completed_at; }).length;
      var total = p.type === 'دراسة' ? (p.study || []).reduce(function (n,s) { return n + (s.tasks || []).length; },0) : (p.tasks || []).length;
      var completed = p.type === 'دراسة' ? (p.study || []).reduce(function (n,s) { return n + (s.tasks || []).filter(function(t){return t.done;}).length; },0) : (p.tasks || []).filter(function(t){return !!t.completed_at;}).length;
      var progress = total ? Math.round(completed / total * 100) : 0;
      var focus = projectFocusMinutes(p.id);
      var startDate = p.start_date || '', endDate = p.duration > 0 && startDate ? S.addDays(startDate,p.duration-1) : '';
      var meta = p.type === 'عادة' ? 'عادة متكررة' : (p.type === 'دراسة' ? completed + ' / ' + total + ' مهمة دراسية' : remaining + ' مهمة متبقية');
      var cover = isMedia && safeHttpUrl(p.cover) ? '<div class="pcard-cover"><img src="' + safeHttpUrl(p.cover) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest(\'.pcard-cover\').style.display=\'none\'"></div>' : '';
      var rating = p.rating > 0 ? '<span class="stars" title="' + p.rating + ' من 5">' + libStarsHTML(p.rating) + '</span>' : '';
      var mediaMeta = (isMedia && (p.author || p.rating > 0)) ? '<div class="pcard-meta">' + (p.author ? '<span class="pcard-author">' + esc(pt.icon) + ' ' + esc(p.author) + '</span>' : '') + rating + '</div>' : '';
      var weekTag = p.type === 'عادة' ? ('أيام: ' + daysLabel(p.days)) : (startDate ? startDate + (endDate ? ' — ' + endDate : ' — مفتوح') : '');
      var statusClass = p._stage === 'active' ? 'gold' : (p._stage === 'queued' ? 'blue' : 'gray');
      return `<div class="card pcard${p.focused ? ' pcard-focused' : ''}" style="--box-color:${safeColor(p.color)}" onclick="NoorApp.openProjectTasks(${jsString(p.id)})">` +
        cover + '<div class="pcard-top"><div class="item-ic">' + esc(pt.icon) + '</div><div class="item-body"><div class="item-title">' + esc(p.name) + (p.focused ? ' <span class="tag gold">مركّز</span>' : '') + '</div><div class="item-sub">' + esc(p.notes || (g ? 'هدف: ' + g.title : '') || 'مشروع تركيز') + '</div>' + mediaMeta + '</div></div>' +
        '<div class="pcard-tags"><span class="chip chip-gray">' + esc(pt.icon) + ' ' + esc(pt.title) + '</span><span class="tag ' + statusClass + '">' + esc(p._stage_label) + '</span>' +
        (weekTag ? '<span class="tag gray">' + esc(weekTag) + '</span>' : '') +
        '<span class="tag gray">' + esc(meta) + '</span>' + ((p.library && p.library.length) ? '<span class="tag blue">📎 ' + p.library.length + ' مصدر</span>' : '') +
        (safeHttpUrl(p.link) ? '<a class="tag blue" href="' + safeHttpUrl(p.link) + '" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">🔗 رابط</a>' : '') +
        '<span class="muted">' + focus + ' د تركيز هذا الأسبوع</span></div>' +
        (total ? '<div class="pcard-progress"><div class="pcard-progress-head"><span>إنجاز المهام</span><strong>' + completed + ' / ' + total + ' · ' + progress + '%</strong></div><div class="pcard-progress-track"><span style="width:' + progress + '%"></span></div></div>' : '') +
        '<div class="pcard-actions"><button class="btn btn-xs btn-ghost" onclick="event.stopPropagation();NoorApp.toggleProjectComplete(' + jsString(p.id) + ')">✓ إنجاز</button>' +
        (p.type === 'دراسة' ? '<button class="btn btn-xs btn-ghost" onclick="event.stopPropagation();NoorApp.openProjectMaterials(' + jsString(p.id) + ')">📚 المواد</button>' : '') +
        '<button class="btn btn-xs ' + (p.focused ? 'btn-success' : 'btn-ghost') + '" onclick="event.stopPropagation();NoorApp.toggleProjectFocus(' + jsString(p.id) + ')">' + (p.focused ? 'مركّز' : 'تركيز') + '</button>' +
        '<button class="btn btn-xs btn-ghost" onclick="event.stopPropagation();NoorApp.openProject(' + jsString(p.id) + ')">✎</button><button class="btn btn-xs btn-danger" onclick="event.stopPropagation();NoorApp.archiveProject(' + jsString(p.id) + ')">✕</button></div></div>';
    };
    var html = '<div class="page-head"><div><h2 class="page-title">المشاريع</h2><p class="page-sub">المشاريع المتاحة وفق مدة التنفيذ وتسلسلها وإعدادات التزامن.</p></div><button class="btn btn-lg" onclick="NoorApp.openProject()">+ مشروع جديد</button></div>';
    html += active.length ? '<div class="projects-section-title"><strong>قيد التنفيذ</strong><span>' + active.length + ' مشروع</span></div><div class="grid-2">' + active.map(pcard).join('') + '</div>' : '<div class="card"><div class="empty"><div class="e-ic">📂</div><p>لا توجد مشاريع متاحة للتنفيذ الآن.</p></div></div>';
    if (queued.length) html += '<details class="card project-secondary-group"><summary>⏳ مشاريع في انتظار التسلسل (' + queued.length + ')</summary><div class="grid-2 project-secondary-grid">' + queued.map(pcard).join('') + '</div></details>';
    if (outside.length) html += '<details class="card project-secondary-group"><summary>مشاريع لم تبدأ أو موقوفة أو تحتاج مراجعة (' + outside.length + ')</summary><p class="project-secondary-note">تبقى محفوظة، لكنها لا تولّد مهاماً يومية في حالتها الحالية.</p><div class="grid-2 project-secondary-grid">' + outside.map(pcard).join('') + '</div></details>';
    if (done.length) html += '<h3 class="card-title mt projects-done-title">المشاريع المنجزة ✓</h3>' + done.map(function(p){return '<div class="card pdone-item" onclick="NoorApp.openProjectTasks(' + jsString(p.id) + ')"><div class="item-ic">✅</div><div class="item-body"><div class="item-title">' + esc(p.name) + '</div><div class="item-sub">' + (p.auto_completed ? 'انتهت مدة العادة المحددة' : 'مشروع منجز') + '</div></div>' + (p.auto_completed ? '' : '<button class="btn btn-xs btn-ghost" onclick="event.stopPropagation();NoorApp.toggleProjectComplete(' + jsString(p.id) + ')">↺</button>') + '</div>';}).join('');
    $('#content').innerHTML = html;
  }

  /* نافذة المشروع: تفاصيله وموارده ومهامه القابلة لإعادة الترتيب. */
  function projectTaskMeta(task) {
    var parts = [];
    parts.push(task.completed_at ? 'منجزة' : (task.mode === 'parallel' ? 'يمكن تنفيذها بالتوازي' : 'بعد المهمة السابقة'));
    if (task.days) parts.push('أيام الظهور: ' + daysLabel(task.days));
    if (task.times > 1) parts.push('التكرار: ' + (task.done_count || 0) + ' / ' + task.times);
    return parts.join(' · ');
  }

  function openProjectTasks(pid) {
    var p = S.getProject(pid);
    if (!p) return;
    var pt = projectTypeInfo(p.type);
    var tasks = p.tasks || [];
    var doneTasks = tasks.filter(function (task) { return !!task.completed_at; }).length;
    var linked = p.library || [];
    var autoCompleted = !!p.auto_completed;
    var taskRows = tasks.map(function (t, idx) {
      return '<div class="settings-item project ptask" data-pid="' + esc(p.id) + '" data-id="' + esc(t.id) + '" draggable="true">' +
        '<button class="pt-check' + (t.completed_at ? ' done' : '') + '" onclick="NoorApp.toggleProjectTask(' + jsString(t.id) + ',' + jsString(p.id) + ')" title="' + (t.completed_at ? 'إلغاء علامة الإنجاز' : 'وضع علامة صح — منجزة') + '" aria-label="' + (t.completed_at ? 'إلغاء إنجاز المهمة' : 'إنجاز المهمة') + '" draggable="false">' + (t.completed_at ? '✓' : '') + '</button>' +
        '<span class="ptask-number" aria-label="المهمة رقم ' + (idx + 1) + '">' + (idx + 1) + '</span>' +
        '<div class="ptask-main"><strong class="item-title">' + esc(t.title) + '</strong>' +
        '<div class="ptask-meta">' + esc(projectTaskMeta(t)) + '</div>' +
        (t.desc ? '<div class="ptask-description">' + nl2br(t.desc) + '</div>' : '') +
        (t.subtasks && t.subtasks.length ? '<div class="pt-subtask-preview">' + renderSubtaskPreview(t.subtasks, 0) + '</div>' : '') +
        '</div><div class="item-actions ptask-actions"><div class="ptask-order">' +
        (idx > 0 ? '<button type="button" class="icon-btn" onclick="NoorApp.moveProjectTask(' + jsString(p.id) + ',' + jsString(t.id) + ',-1)" title="رفع المهمة" aria-label="رفع المهمة">↑</button>' : '') +
        (idx < tasks.length - 1 ? '<button type="button" class="icon-btn" onclick="NoorApp.moveProjectTask(' + jsString(p.id) + ',' + jsString(t.id) + ',1)" title="خفض المهمة" aria-label="خفض المهمة">↓</button>' : '') +
        '</div><button class="icon-btn" onclick="NoorApp.openProjectTask(' + jsString(p.id) + ',' + jsString(t.id) + ')" title="تعديل" aria-label="تعديل المهمة" draggable="false">✎</button>' +
        '<button class="icon-btn danger" onclick="NoorApp.archiveProjectTaskFromModal(' + jsString(t.id) + ',' + jsString(p.id) + ')" title="أرشفة" aria-label="أرشفة المهمة" draggable="false">✕</button></div>' +
        '<span class="ptask-grip" aria-hidden="true" title="اسحب لإعادة الترتيب">⠿</span></div>';
    }).join('');

    openModal(p.name,
      '<div class="project-detail-head">' +
        '<span class="item-ic" style="--box-color:' + safeColor(p.color) + '">' + esc(pt.icon) + '</span>' +
        '<div class="project-detail-main"><div class="project-detail-badges">' +
          '<span class="chip chip-xs">' + esc(pt.icon) + ' ' + esc(pt.title) + '</span>' +
          (p.completed_at ? '<span class="chip chip-xs chip-done">' + (autoCompleted ? '✓ انتهت مدة العادة' : '✓ مُنجز') + '</span>' : '') +
          (p.goal_title ? '<span class="chip chip-xs chip-auto">🎯 ' + esc(p.goal_title) + '</span>' : '') +
          '</div><div class="project-detail-count">' + tasks.length + ' مهمة · ' + doneTasks + ' منجزة' + (p.duration ? ' · ' + p.duration + ' يوم' : '') + '</div>' +
          (p.notes ? '<p class="project-detail-notes">' + nl2br(p.notes) + '</p>' : '') +
        '</div><div class="project-detail-actions">' +
          (autoCompleted ? '' : (p.completed_at
            ? '<button class="btn btn-xs" onclick="NoorApp.toggleProjectComplete(' + jsString(p.id) + ')">↺ إلغاء الإنجاز</button>'
            : '<button class="btn btn-xs btn-success" onclick="NoorApp.toggleProjectComplete(' + jsString(p.id) + ')">✓ إنجاز</button>')) +
          '<button class="btn btn-xs" onclick="NoorApp.openProject(' + jsString(p.id) + ')">✎ تعديل</button>' +
          '<button class="btn btn-xs btn-ghost" onclick="NoorApp.archiveProject(' + jsString(p.id) + ')">أرشفة</button>' +
        '</div></div>' +
      (p.summary ? '<div class="lib-detail-summary-box project-detail-summary">' + nl2br(p.summary) + '</div>' : '') +
      (safeHttpUrl(p.link) ? '<p class="project-detail-link"><a class="btn btn-xs btn-ghost" href="' + safeHttpUrl(p.link) + '" target="_blank" rel="noopener noreferrer">🔗 فتح رابط المشروع</a></p>' : '') +
      (linked.length ? '<div class="st-sec">📎 مصادر مرتبطة</div><div class="st-list project-resource-list">' + linked.map(function (resource) {
        return '<button type="button" class="st-row st-proj st-source-btn" onclick="NoorApp.openLibReader(' + jsString(resource.id) + ')" aria-label="فتح المصدر ' + esc(resource.title) + '"><span class="item-title">' + esc(resource.title) + '</span><span class="item-meta">' + esc(resource.kind) + '</span><span class="source-open-label">فتح ↗</span></button>';
      }).join('') + '</div>' : '') +
      (p.type === 'دراسة' && (p.study || []).length ? '<div class="st-sec">📚 مواد الدراسة</div><div class="st-list project-resource-list">' + p.study.map(function (subject) {
        return '<div class="st-row st-proj"><span class="item-title">' + esc(subject.name) + '</span><span class="item-meta">' + (subject.tasks || []).length + ' مهمة' + (subject.duration ? ' · ' + subject.duration + ' يوم' : '') + '</span></div>';
      }).join('') + '</div>' : '') +
      '<div class="project-task-heading"><strong>مهام المشروع</strong><span>' + doneTasks + ' / ' + tasks.length + ' منجزة</span></div>' +
      '<p class="count project-task-hint">تُولّد المهام اليومية وفق أيام الظهور والترتيب ونمط التنفيذ. يمكنك سحبها أو استخدام الأسهم لإعادة ترتيبها.</p>' +
      '<div class="pt-list">' + (taskRows || '<div class="empty-box"><strong>لا مهام داخلية بعد</strong><p>أضف أول مهمة — ستظهر في أول يوم مسموح تلقائياً.</p></div>') + '</div>' +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.openProjectTask(' + jsString(p.id) + ')">+ مهمة جديدة</button>' +
      '<button class="btn btn-ghost" onclick="NoorApp.closeModal()">إغلاق</button></div>');
    bindProjectDnD(pid);
  }

  /* وضع علامة الصح على مهمة المشروع — تحدّث النافذة والمشروع، وتُنجز المشروع تلقائياً عند اكتمال كل مهامه */
  function toggleProjectTask(tid, pid) {
    tryFn(function () {
      var t = S.toggleProjectTask(tid);
      play(t.completed_at ? 'success' : 'tick');
      var p = S.getProject(pid);
      if (p) {
        var list = p.tasks || [];
        var all = list.length > 0 && list.every(function (x) { return !!x.completed_at; });
        if (all && !p.completed_at) { S.setProjectComplete(pid, true); toast('✓ اكتملت كل المهام — انتقل المشروع إلى المنجزة'); }
        else if (!all && p.completed_at) { S.setProjectComplete(pid, false); toast('أُلغي إنجاز المشروع'); }
        else toast(t.completed_at ? '✓ عُلّمت المهمة كمنجزة' : 'أُلغي إنجاز المهمة');
      }
      openProjectTasks(pid);
      if (state.page === 'projects' || state.page === 'stats') refreshProjectsOrStats();
      updateTop();
    });
  }
  function refreshProjectsOrStats() {
    if (state.page === 'projects') renderProjects();
    else if (state.page === 'stats') renderStats();
  }
  /* بوّابة الإكمال: عند إنجاز المشروع أول مرة يُفتح نموذج الملخص والتقييم (اختياريان) ثم ينتقل للمنجزة */
  function starInputHTML(v) {
    v = Math.max(0, Math.min(5, Math.round(Number(v) || 0)));
    var h = '<div class="star-pick">';
    for (var i = 1; i <= 5; i++) h += `<span class="star-opt${i <= v ? ' on' : ''}" data-v="${i}" onclick="NoorApp.setStarPick(this)">★</span>`;
    return h + '<input type="hidden" id="star-val" value="' + v + '"></div>';
  }
  function setStarPick(el) {
    var v = Number(el.dataset.v);
    $$('.star-opt').forEach(function (s, idx) { s.classList.toggle('on', idx < v); });
    var inp = $('#star-val'); if (inp) inp.value = v;
    play('tick');
  }
  function openProjectCompleteModal(id) {
    var p = S.getProject(id);
    if (!p) return toast('المشروع غير موجود', 'bad');
    var media = ['كتاب', 'كورس', 'فيديو', 'دراسة'].indexOf(p.type) >= 0;
    openModal('✓ إنجاز: ' + p.name,
      '<p class="count" style="margin-bottom:10px">قاعدة الإكمال الصارم: اكتب ملخصك لما أنجزت' + (media ? ' وقيّم بالنجوم' : '') + ' — ثم ينتقل المشروع ببطاقته إلى المنجزة.</p>' +
      '<div class="field"><label>الملخص (ماذا تعلمت؟ ما الذي تحقق؟)</label><textarea class="input" id="pc-summary" rows="4" placeholder="اكتب ملخصًا واضحًا…">' + esc(p.summary || '') + '</textarea></div>' +
      (media ? '<div class="field"><label>التقييم بالنجوم</label>' + starInputHTML(p.rating) + '</div>' : '') +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.submitProjectComplete(' + jsString(p.id) + ')">✓ إنجاز المشروع</button>' +
      '<button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button></div>');
  }
  function submitProjectComplete(id) {
    var p = S.getProject(id);
    if (!p) return toast('المشروع غير موجود', 'bad');
    var ta = $('#pc-summary');
    var summary = (ta && ta.value.trim()) || 'تم إنجاز هذا المشروع وجمعُّه في المعرفة.';
    var media = ['كتاب', 'كورس', 'فيديو', 'دراسة'].indexOf(p.type) >= 0;
    var rating = $('#star-val') ? Number($('#star-val').value || 0) : (p.rating || 0);
    tryFn(function () {
      S.updateProject(id, { summary: summary, rating: media ? rating : (p.rating || 0) });
      S.setProjectComplete(id, true);
      play('success');
      toast('أُنجز المشروع بالكامل ✓ وانتقل لتجميع المعرفة');
      closeModal();
      rerenderAfterProjectChange();
      updateTop();
    });
  }
  function rerenderAfterProjectChange() {
    if (state.page === 'projects') renderProjects();
    else if (state.page === 'stats') renderStats();
    else if (state.page === 'library') renderLibrary();
    else if (state.page === 'archive') renderArchive();
  }
  function toggleProjectComplete(id) {
    tryFn(function () {
      var p = S.getProject(id);
      if (!p) return;
      /* البوابة: عند الإنجاز أول مرة يُفتح نموذج بسيط (الملخص والتقييم اختياريان) */
      if (p.auto_completed) { toast('انتهت مدة هذه العادة المحددة ولا يمكن إلغاء اكتمالها من هنا'); return; }
      if (!p.completed_at) { openProjectCompleteModal(id); return; }
      S.setProjectComplete(id, false);
      play('tick');
      toast('أُلغي إنجاز المشروع');
      if (!$('#modalOverlay').classList.contains('hidden')) openProjectTasks(id);
      rerenderAfterProjectChange();
      updateTop();
    });
  }
  function toggleProjectFocus(id) {
    tryFn(function () {
      var p = S.getProject(id);
      if (!p) return toast('المشروع غير موجود', 'bad');
      S.updateProject(id, { focused: !p.focused });
      play('tick');
      toast(p.focused ? 'خرج المشروع من وضع التركيز' : '🎯 المشروع الآن قيد التركيز');
      if (state.page === 'projects') renderProjects();
      if (!$('#modalOverlay').classList.contains('hidden') && state.page !== 'projects') openProjectTasks(id);
    });
  }
  /* مواد المشروع الدراسي: قائمة المواد ومهامها مع الإضافة والتعديل داخل نافذة واحدة */
  function openProjectMaterials(pid) {
    var p = S.getProject(pid);
    if (!p) return;
    if (p.type !== 'دراسة') return toast('اجعل نوع المشروع دراسة أولًا', 'bad');
    var subs = p.study || [];
    openModal('📚 مواد: ' + p.name,
      (subs.length ? subs.map(function (s) {
        var list = s.tasks || [];
        var dn = list.filter(function (t) { return t.done; }).length;
        return '<div class="settings-item">' +
          '<div style="flex:1;min-width:0">' +
            '<div class="item-title">' + esc(s.name) + '</div>' +
            '<div class="item-meta">' + list.length + ' مهمة · ' + dn + ' منجزة' + (s.duration ? ' · ' + s.duration + ' يوم' : '') + '</div>' +
            (list.length ? '<div class="subtasks">' + list.map(function (st) {
              return '<div class="subtask-line ' + (st.done ? 'done' : '') + '"><button title="تبديل مهمة المادة" onclick="NoorApp.toggleStudyTask(' + jsString(p.id) + ',' + jsString(s.id) + ',' + jsString(st.id) + ')">' + (st.done ? '✓' : '') + '</button><span>' + esc(st.title) + '</span></div>';
            }).join('') + '</div>' : '') +
          '</div>' +
          '<div class="item-actions">' +
            '<button class="icon-btn" onclick="NoorApp.openStudySubject(' + jsString(p.id) + ',' + jsString(s.id) + ')" title="تعديل">✎</button>' +
            '<button class="icon-btn danger" onclick="NoorApp.deleteStudySubject(' + jsString(p.id) + ',' + jsString(s.id) + ')" title="حذف">✕</button>' +
          '</div>' +
        '</div>';
      }).join('') : '<div class="empty-box"><strong>لا مواد بعد</strong><p>أضف أول مادة دراسية ومهامها.</p></div>') +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.openStudySubject(' + jsString(p.id) + ')">+ مادة جديدة</button>' +
      '<button class="btn btn-ghost" onclick="NoorApp.closeModal()">إغلاق</button></div>');
  }
  function archiveProjectTaskFromModal(tid, pid) {
    tryFn(function () {
      S.archiveProjectTask(tid);
      var p = S.getProject(pid);
      if (p && !(p.tasks || []).length) S.setProjectComplete(pid, false);
      openProjectTasks(pid);
      if (state.page === 'projects') renderProjects();
    });
  }
  function bindProjectDnD(projectId) {
    var dragId = null;
    $('.ptask').filter(function (card) {
      return String(card.dataset.pid) === String(projectId);
    }).forEach(function (card) {
      card.addEventListener('dragstart', function (event) {
        dragId = card.dataset.id;
        card.classList.add('dragging');
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', dragId);
        }
      });
      card.addEventListener('dragover', function (event) {
        event.preventDefault();
        card.classList.add('drop-target');
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      });
      card.addEventListener('dragleave', function () { card.classList.remove('drop-target'); });
      card.addEventListener('dragend', function () {
        card.classList.remove('dragging');
        $('.ptask').forEach(function (row) { row.classList.remove('drop-target'); });
      });
      card.addEventListener('drop', function (event) {
        event.preventDefault();
        card.classList.remove('drop-target');
        if (!dragId || dragId === card.dataset.id) return;
        var rows = Array.prototype.slice.call(card.parentElement.querySelectorAll('.ptask'));
        var from = rows.findIndex(function (row) { return row.dataset.id === dragId; });
        var to = rows.findIndex(function (row) { return row.dataset.id === card.dataset.id; });
        if (from < 0 || to < 0) return;
        var moved = rows.splice(from, 1)[0];
        rows.splice(to, 0, moved);
        var ids = rows.map(function (row) { return row.dataset.id; });
        tryFn(function () {
          S.reorderProjectTasks(projectId, ids);
          openProjectTasks(projectId);
          if (state.page === 'projects') renderProjects();
        });
        dragId = null;
      });
    });
  }
  function moveProjectTask(projectId, taskId, direction) {
    var project = S.getProject(projectId);
    if (!project || !Array.isArray(project.tasks)) return;
    var ids = project.tasks.map(function (task) { return String(task.id); });
    var from = ids.indexOf(String(taskId));
    var to = from + (Number(direction) < 0 ? -1 : 1);
    if (from < 0 || to < 0 || to >= ids.length) return;
    var moved = ids.splice(from, 1)[0];
    ids.splice(to, 0, moved);
    tryFn(function () {
      S.reorderProjectTasks(projectId, ids);
      openProjectTasks(projectId);
      if (state.page === 'projects') renderProjects();
    });
  }
  function openProject(id) {
    var p = id ? S.getProjects().find(function (x) { return String(x.id) === String(id); }) : null;
    var goals = S.getGoals();
    var types = ['عام','كتاب','فيديو','كورس','دراسة','عادة'];
    openModal(p ? 'تعديل المشروع' : 'مشروع جديد',
      '<div class="field"><label>الاسم</label><input class="input" id="p-name" value="' + esc(p ? p.name : '') + '"></div>' +
      '<div class="grid grid-2"><div class="field"><label>النوع</label><select class="input" id="p-type">' +
        types.map(function (t) { return '<option' + (p && p.type === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>الهدف</label><select class="input" id="p-goal"><option value="">بدون هدف</option>' +
        goals.map(function (g) { return '<option value="' + esc(g.id) + '"' + (p && p.goal_id === g.id ? ' selected' : '') + '>' + esc(g.title) + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="field"><label>ملاحظات المشروع نفسه</label><textarea class="input" id="p-notes" rows="3">' + esc(p ? p.notes : '') + '</textarea></div>' +
      projectDaysPicker(p ? p.days : '') +
      '<div class="grid grid-2"><div class="field"><label>تاريخ بداية المشروع</label><input class="input" type="date" id="p-start" value="' + esc(p ? (p.start_date || S.todayStr()) : S.todayStr()) + '"></div><div class="field"><label>المدة بالأيام (0 = مفتوحة)</label><input class="input" type="number" min="0" id="p-duration" value="' + (p ? p.duration : 0) + '"></div></div>' +
      '<div class="field"><label>طريقة ظهور مشاريع الهدف</label><select class="input" id="p-flow"><option value="sequence"' + (p && p.flow === 'sequence' ? ' selected' : '') + '>متسلسل</option><option value="parallel"' + (p && p.flow === 'parallel' ? ' selected' : '') + '>متزامن</option></select></div>' +

      '<div class="field"><label>رابط المشروع (فيديو/كورس/مصدر)</label><input class="input" id="p-link" value="' + esc(p ? p.link : '') + '" placeholder="https://..."></div>' +
      '<div class="field"><label>المواد الدراسية (إن كان مشروع دراسة)</label><input class="input" id="p-subjects" value="' + esc(p ? p.subjects : '') + '" placeholder="الرياضيات، الفيزياء"></div>' +
      '<div class="grid grid-2"><div class="field"><label>المؤلف / المتحدث</label><input class="input" id="p-author" value="' + esc(p ? (p.author || '') : '') + '"></div>' +
      '<div class="field"><label>التقييم (من 5 نجوم)</label><input class="input" id="p-rating" type="number" min="0" max="5" step="1" value="' + (p ? (p.rating || 0) : 0) + '"></div></div>' +
      '<div class="field"><label>رابط صورة الغلاف (اختياري)</label><input class="input" id="p-cover" dir="ltr" value="' + esc(p ? (p.cover || '') : '') + '" placeholder="https://..."></div>' +
      '<div class="field"><label>ملخص المشروع وتعلمك منه</label><textarea class="input" id="p-summary" rows="4">' + esc(p ? p.summary : '') + '</textarea></div>' +
      '<div class="field"><label>اللون</label><input class="input" type="color" id="p-color" value="' + esc(p ? p.color : '#B85C38') + '"></div>' +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.saveProject(' + (p ? jsString(p.id) : 'null') + ')">حفظ</button>' +
      '<button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button></div>');
  }
  function saveProject(id) {
    var name = $('#p-name').value.trim();
    if (!name) return toast('اكتب اسم المشروع', 'bad');
    var projectType = $('#p-type').value;
    var projectDays = pickedProjectDays();
    var projectDuration = Number($('#p-duration').value || 0);
    if (projectType === 'عادة' && !projectDays) return toast('حدد أيام ظهور العادة', 'bad');
    if (projectType === 'عادة' && projectDuration < 1) return toast('حدد مدة تنتهي بعدها العادة', 'bad');
    var b = {
      name: name, type: projectType, goal_id: $('#p-goal').value || null,
      notes: $('#p-notes').value.trim(), color: $('#p-color').value,
      duration: projectDuration, start_date: $('#p-start').value, days: projectDays, flow: $('#p-flow').value,
      link: $('#p-link').value.trim(), subjects: $('#p-subjects').value.trim(),
      summary: $('#p-summary').value.trim(),
      author: $('#p-author') ? $('#p-author').value.trim() : '',
      rating: $('#p-rating') ? $('#p-rating').value : 0,
      cover: $('#p-cover') ? $('#p-cover').value.trim() : ''
    };
    tryFn(function () { if (id) S.updateProject(id, b); else S.addProject(b); closeModal(); rerenderAfterProjectChange(); toast(id ? 'تم حفظ التعديلات' : 'أُضيف المشروع'); });
  }
  function archiveProject(id) { confirmBox('أرشفة المشروع', 'ستُحفظ كل مهامه في الأرشيف.', function () { tryFn(function () { S.archiveProject(id); renderProjects(); }); }); }
  function openProjectTask(projectId, id) {
    var p = S.getProjects().find(function (x) { return String(x.id) === String(projectId); });
    if (!p) return;
    var t = id ? (p.tasks || []).find(function (x) { return String(x.id) === String(id); }) : null;
    openModal(t ? 'تعديل مهمة المشروع' : 'مهمة جديدة للمشروع',
      '<div class="field"><label>المشروع</label><div class="field-static">' + esc(p.name) + '</div></div>' +
      '<div class="field"><label>العنوان</label><input class="input" id="pt-title" value="' + esc(t ? t.title : '') + '"></div>' +
      '<div class="field"><label>الوصف</label><textarea class="input" id="pt-desc" rows="2">' + esc(t ? t.desc : '') + '</textarea></div>' +
      '<div class="grid grid-2"><div class="field"><label>عدد مرات الإنجاز المطلوبة</label><input class="input" type="number" min="1" max="999" id="pt-times" value="' + (t ? t.times : 1) + '"><small class="count">المنجز: ' + (t ? t.done_count : 0) + '</small></div>' +
      '<div class="field"><label>ترتيب ظهور المهمة</label><select class="input" id="pt-mode"><option value="sequence"' + (!t || t.mode !== 'parallel' ? ' selected' : '') + '>بعد المهمة السابقة</option><option value="parallel"' + (t && t.mode === 'parallel' ? ' selected' : '') + '>بالتوازي</option></select></div></div>' +
      dayPicker(t ? t.days : '') +
      '<div class="field"><label>طريقة تنفيذ الخطوات الفرعية</label><select class="input" id="pt-subtasks-mode"><option value="sequence"' + (!t || t.subtasks_mode !== 'parallel' ? ' selected' : '') + '>متسلسلة — بالترتيب</option><option value="parallel"' + (t && t.subtasks_mode === 'parallel' ? ' selected' : '') + '>مستقلة — بأي ترتيب</option></select></div>' +
      '<div class="field"><label class="pt-subtask-required"><input type="checkbox" id="pt-subtasks-required"' + (!t || t.subtasks_required ? ' checked' : '') + '> لا تُعد المهمة منجزة حتى تكتمل الخطوات المطلوبة</label></div>' +
      '<div class="field"><label>الخطوات الفرعية داخل المهمة</label><div id="pt-subtasks-list">' +
        (t && t.subtasks ? t.subtasks.map(function (s, i) { return subtaskEditorRow(s, i, 'project', 0); }).join('') : '') +
      '</div><button type="button" class="btn btn-xs btn-ghost" onclick="NoorApp.addNestedSubtaskRow(this,\'project\')">+ إضافة خطوة فرعية</button>' +
      '<p class="count">يمكن تعشيق الخطوات لعدة مستويات. تبقى كلها داخل المهمة الرئيسية ولا تتحول إلى صفوف مستقلة في قائمة اليوم.</p></div>' +
      (p.type === 'دراسة' ? '<div class="field"><label>ساعات المهمة المخططة</label><input class="input" type="number" min="0" step="0.5" id="pt-hours" value="' + (t ? t.hours || 0 : 0) + '"></div>' : '') +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.saveProjectTask(' + jsString(projectId) + ',' + (t ? jsString(t.id) : 'null') + ')">حفظ</button>' +
      '<button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button></div>');
  }
  function saveProjectTask(projectId, id) {
    var title = $('#pt-title').value.trim();
    if (!title) return toast('اكتب العنوان', 'bad');
    var allowedDays = pickedDays();
    if (!allowedDays) return toast('حدد يوماً واحداً على الأقل لظهور المهمة', 'bad');
    var b = {
      title: title, desc: $('#pt-desc').value.trim(), days: allowedDays,
      times: Math.max(1, Math.min(999, parseInt($('#pt-times').value, 10) || 1)),
      mode: $('#pt-mode').value,
      subtasks: collectNestedSubtasks($('#pt-subtasks-list')),
      subtasks_mode: $('#pt-subtasks-mode').value,
      subtasks_required: !!$('#pt-subtasks-required').checked
    };
    if ($('#pt-hours')) b.hours = Math.max(0, parseFloat($('#pt-hours').value) || 0);
    tryFn(function () {
      if (id) S.updateProjectTask(id, b); else S.addProjectTask(projectId, b);
      if (state.page === 'projects' || state.page === 'today') {
        if (state.page === 'projects') renderProjects(); else renderToday();
      }
      updateTop();
      if (!$('#modalOverlay').classList.contains('hidden')) openProjectTasks(projectId); else closeModal();
    });
  }

  function archiveProjectTask(id) {
    var pid = null;
    S.getProjects().forEach(function (p) { if ((p.tasks || []).some(function (t) { return String(t.id) === String(id); })) pid = p.id; });
    tryFn(function () {
      S.archiveProjectTask(id);
      if (!pid) return;
      if (!$('#modalOverlay').classList.contains('hidden')) openProjectTasks(pid);
      if (state.page === 'projects') renderProjects();
      updateTop();
    });
  }

  function openProjectResources(projectId) {
    var p = S.getProjects().find(function (x) { return String(x.id) === String(projectId); });
    if (!p) return;
    var linked = p.library.map(function (l) { return String(l.id); });
    var available = S.getLibrary().filter(function (l) { return linked.indexOf(String(l.id)) < 0; });
    openModal('ربط مصادر بالمشروع',
      '<p class="muted">المشروع: ' + esc(p.name) + '</p>' +
      '<div class="field"><label>اختر مصدرًا من مكتبتك</label><select class="input" id="res-lib">' +
        available.map(function (l) { return '<option value="' + esc(l.id) + '">' + esc(l.title) + ' — ' + esc(l.kind) + '</option>'; }).join('') +
      '</select></div>' +
      (available.length ? '' : '<div class="muted">كل مصادرك مرتبطة بهذا المشروع بالفعل.</div>') +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.saveProjectResources(' + jsString(projectId) + ')">ربط</button>' +
      '<button class="btn btn-ghost" onclick="NoorApp.closeModal()">إغلاق</button></div>');
  }
  function saveProjectResources(projectId) {
    var lib = $('#res-lib');
    if (!lib || !lib.value) return toast('لا توجد مصادر متاحة', 'bad');
    tryFn(function () { S.linkLibraryToProject(projectId, lib.value); closeModal(); renderProjects(); toast('تم ربط المصدر'); });
  }
  function unlinkProjectResource(projectId, libId) {
    confirmBox('إلغاء الربط', 'سيبقى المصدر في المكتبة ويُزال من هذا المشروع فقط.', function () {
      tryFn(function () { S.unlinkLibraryFromProject(projectId, libId); renderProjects(); });
    });
  }
  function openStudySubject(projectId, id) {
    var p = S.getProject(projectId);
    if (!p || p.type !== 'دراسة') return toast('اجعل نوع المشروع دراسة أولًا', 'bad');
    var s = id ? p.study.find(function (x) { return String(x.id) === String(id); }) : null;
    var selected = s ? s.library.map(function (l) { return String(l.id); }) : [];
    openModal(s ? 'تعديل المادة' : 'مادة دراسية جديدة',
      '<div class="field"><label>اسم المادة</label><input class="input" id="su-name" value="' + esc(s ? s.name : '') + '" placeholder="الرياضيات"></div>' +
      '<div class="field"><label>مدة المادة (أيام، 0 = دون تحديد)</label><input class="input" type="number" min="0" id="su-duration" value="' + (s ? s.duration : 0) + '"></div>' +
      '<div class="field"><label>مهام المادة (سطر لكل مهمة)</label><textarea class="input" id="su-tasks" rows="5">' +
        esc(s ? s.tasks.map(function (t) { return t.title; }).join('\n') : '') + '</textarea></div>' +
      '<div class="field"><label>مصادر المادة من المكتبة</label><select class="input" id="su-library" multiple size="4">' +
        S.getLibrary().map(function (l) {
          return '<option value="' + esc(l.id) + '"' + (selected.indexOf(String(l.id)) >= 0 ? ' selected' : '') + '>' + esc(l.title) + ' — ' + esc(l.kind) + '</option>';
        }).join('') + '<option value="7"' + (Number(s.rest_day) === 7 ? ' selected' : '') + '>دون يوم عطلة</option></select></div>' +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.saveStudySubject(' + jsString(projectId) + ',' + (s ? jsString(s.id) : 'null') + ')">حفظ</button>' +
      '<button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button></div>');
  }
  function saveStudySubject(projectId, id) {
    var name = $('#su-name').value.trim();
    if (!name) return toast('اكتب اسم المادة', 'bad');
    var b = {
      name: name, duration: $('#su-duration').value, tasks: $('#su-tasks').value,
      library_ids: Array.prototype.slice.call($('#su-library').selectedOptions).map(function (o) { return o.value; })
    };
    tryFn(function () {
      if (id) S.updateStudySubject(projectId, id, b); else S.addStudySubject(projectId, b);
      toast('تم حفظ المادة'); renderProjects(); openProjectMaterials(projectId);
    });
  }
  function deleteStudySubject(projectId, id) {
    confirmBox('حذف المادة', 'ستُحذف المادة ومهامها من المشروع فقط.', function () {
      tryFn(function () { S.deleteStudySubject(projectId, id); renderProjects(); openProjectMaterials(projectId); });
    });
  }
  function toggleStudyTask(projectId, subjectId, taskId) {
    tryFn(function () {
      S.toggleStudyTask(projectId, subjectId, taskId);
      if (state.page === 'timer') renderTimer(); else { renderProjects(); openProjectMaterials(projectId); }
    });
  }

  /* ================= المؤقت ================= */
  /* ================= المؤقت — بطاقة الفهرس: تبويبات + قرص حلقي + أزرار داكنة ================= */
  var TIMER_TABS = [['pomodoro', 'بومودورو'], ['ninety', 'جلسة 90 دقيقة'], ['countdown', 'عد تنازلي'], ['alarm', 'منبه']];
  var TIMER_MODE_AR = {
    pomodoro: 'بومودورو', ninety: 'جلسة 90 دقيقة', countdown: 'عد تنازلي', alarm: 'منبه',
    short: 'استراحة قصيرة', long: 'استراحة طويلة'
  };
  function timerModeIcon(m) {
    var s = '<svg class="tm-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
    if (m === 'pomodoro') return s + '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M9 3h6"/><path d="M12 1v2"/></svg>';
    if (m === 'countdown') return s + '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
    return s + '<path d="M6 3 L3 6"/><path d="M18 3 L21 6"/><path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7Z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>';
  }
  function renderTimer() {
    var projects = S.getProjects(), st = S.stats(), t = state.timer, s = S.getSettings();
    if (!t.total) { t.total = Number(s.focus_min || 25) * 60; t.left = t.total; }
    var modeLabel = TIMER_MODE_AR[t.mode] || 'بومودورو';
    var stageMode = t.mode === 'short' ? 'short_break' : t.mode === 'long' ? 'long_break' : t.mode;
    var project = projects.find(function (p) { return String(p.id) === String(t.projectId); });
    var subject = (project && project.type === 'دراسة' && project.study.length)
      ? (project.study.find(function (x) { return String(x.id) === String(t.subjectId); }) || project.study[0]) : null;
    var dayTasks = S.daily().tasks.filter(function (x) { return !t.projectId || String(x.project_id) === String(t.projectId); });
    var todaySessions = S.getSessions(80).filter(function (x) { return x.date === S.todayStr(); });
    var studyWorkspace = '';
    if (subject) {
      var subjectTasks = subject.tasks || [];
      var subjectSources = subject.library || [];
      studyWorkspace = '<div class="card timer-study-workspace"><div class="card-head"><h3 class="card-title">مادة الدراسة: ' + esc(subject.name) + '</h3><span class="count">' + subjectTasks.filter(function (x) { return x.done; }).length + ' / ' + subjectTasks.length + ' مهمة</span></div>' +
        '<div class="card-body"><div class="timer-study-columns"><section><h4>مهام المادة</h4>' +
        (subjectTasks.length ? subjectTasks.map(function (task) {
          return '<div class="timer-study-task"><button class="task-check" ' + (task.done ? 'aria-label="منجزة"' : '') + ' onclick="NoorApp.toggleStudyTask(' + jsString(project.id) + ',' + jsString(subject.id) + ',' + jsString(task.id) + ')">' + (task.done ? '✓' : '') + '</button><span class="' + (task.done ? 'done' : '') + '">' + esc(task.title) + '</span></div>';
        }).join('') : '<p class="muted">لا توجد مهام داخل هذه المادة.</p>') +
        '</section><section><h4>مصادر المادة</h4>' +
        (subjectSources.length ? subjectSources.map(function (source) {
          return '<div class="timer-study-source"><span>' + esc(source.title) + ' <small>' + esc(source.kind || '') + '</small></span>' +
            (source.link ? '<button class="btn btn-sm btn-ghost" onclick="NoorApp.openTimerResource(' + jsString(source.link) + ',' + jsString(source.title) + ')">فتح داخل المؤقت</button>' : '<span class="muted">لا يوجد رابط</span>') + '</div>';
        }).join('') : '<p class="muted">اربط مصادر من المكتبة بهذه المادة لتظهر هنا.</p>') +
        '</section></div></div></div>';
    } else if (project && project.library && project.library.length) {
      studyWorkspace = '<div class="card timer-study-workspace"><div class="card-head"><h3 class="card-title">مصادر المشروع</h3><span class="count">' + project.library.length + ' مصدر</span></div><div class="card-body">' +
        project.library.map(function (source) { return '<div class="timer-study-source"><span>' + esc(source.title) + ' <small>' + esc(source.kind || '') + '</small></span>' +
          (source.link ? '<button class="btn btn-sm btn-ghost" onclick="NoorApp.openTimerResource(' + jsString(source.link) + ',' + jsString(source.title) + ')">فتح داخل المؤقت</button>' : '<span class="muted">لا يوجد رابط</span>') + '</div>'; }).join('') +
        '</div></div>';
    }
    var startLabel = t.running ? 'إيقاف مؤقت' : ((t.left > 0 && t.left < t.total) ? 'متابعة' : (t.mode === 'alarm' ? 'تفعيل المنبه' : 'ابدأ'));
    var cycles = [1, 2, 3, 4];
    $('#content').innerHTML = `
      <div class="timer-wrap">
        <div class="timer-main">
          <div class="card">
            <div class="mode-tabs">
              ${TIMER_TABS.map(function (m) {
                return `<button class="mode-tab ${t.mode === m[0] ? 'active' : ''}" onclick="NoorApp.timerMode(${jsString(m[0])})">${timerModeIcon(m[0])}<span>${m[1]}</span></button>`;
              }).join('')}
            </div>
            <div class="timer-stage mode-${stageMode}${t.running ? ' running' : ''}" id="timer-stage">
              <svg viewBox="0 0 100 100" aria-hidden="true">
                <circle class="ring-bg" cx="50" cy="50" r="41.5"></circle>
                <circle class="ring-fill" id="timer-ring" cx="50" cy="50" r="41.5"></circle>
              </svg>
              <div class="timer-display" id="timer-display">${clock(t.left)}</div>
            </div>
            <div class="timer-status">
              <span class="chip chip-proj">${timerModeIcon(t.mode)} ${esc(modeLabel)}</span>
              ${(t.mode === 'pomodoro' || t.mode === 'short' || t.mode === 'long') ? `<span class="cycle-dots" title="الجلسات نحو الاستراحة الطويلة">${cycles.map(function (i) { return `<i class="${i <= (t.cycles % 4 || 1) ? 'on' : ''}"></i>`; }).join('')}</span>` : ''}
            </div>
            <div class="timer-controls">
              <button class="btn btn-lg" id="timer-start" onclick="NoorApp.timerPrimary()">${startLabel}</button>
              <button class="btn btn-lg btn-ghost" onclick="NoorApp.timerReset()">إعادة</button>
              ${(t.running || (t.left > 0 && t.left < t.total)) ? '<button class="btn btn-lg btn-ghost" onclick="NoorApp.timerStop()">إنهاء وتسجيل</button>' : ''}
            </div>
            <div class="cycle-info" id="timer-task-label">${t.running ? 'الجلسة جارية…' : (t.title ? esc(t.title) : 'اختر مشروعاً أو مهمة ثم اضغط «ابدأ»')}</div>
            <div class="timer-opts">
              <div class="field"><label>المشروع (اختياري)</label>
                <select class="input" id="timer-project" onchange="NoorApp.timerProjectChanged()">
                  <option value="">— بدون مشروع —</option>
                  ${projects.map(function (p) { return `<option value="${esc(p.id)}"${String(t.projectId) === String(p.id) ? ' selected' : ''}>${esc(p.name)}</option>`; }).join('')}
                </select>
              </div>
              ${subject ? `<div class="field"><label>المادة</label>
                <select class="input" id="timer-subject" onchange="NoorApp.timerSubjectChanged()">
                  ${project.study.map(function (x) { return `<option value="${esc(x.id)}"${String(subject.id) === String(x.id) ? ' selected' : ''}>${esc(x.name)}</option>`; }).join('')}
                </select>
              </div>` : ''}
              <div class="field"><label>مهمة اليوم (اختياري)</label>
                <select class="input" id="timer-task" onchange="NoorApp.timerTaskChanged()">
                  <option value="">— بدون مهمة —</option>
                  ${dayTasks.map(function (x) { return `<option value="${esc(x.id)}"${t.taskId === x.id ? ' selected' : ''}>${esc(x.title)}</option>`; }).join('')}
                </select>
              </div>
              <div class="field"><label>ماذا تعمل الآن؟</label><input class="input" id="timer-title" value="${esc(t.title)}" placeholder="عنوان الجلسة"></div>
              <div class="field"><label>عدد الدقائق</label><input class="input" id="timer-minutes" type="number" min="1" max="240" value="${Math.max(1, Math.round(t.total / 60))}" onchange="NoorApp.timerSetMinutes(this.value)"></div>
              <div class="field"><label>اختصارات سريعة</label><div class="day-opts">
                ${[5, 10, 15, 25, 45, 60].map(function (n) { return `<button type="button" class="btn mini-btn" onclick="NoorApp.timerSetMinutes(${n})">${n} د</button>`; }).join('')}
              </div></div>
            </div>
          </div>
          <div class="card">
            <div class="card-head"><h3 class="card-title">جلسات اليوم</h3><span class="count">${st.today.minutes} دقيقة تركيز · ${st.today.break_minutes || 0} د استراحة</span></div>
            <div class="card-body" style="padding-top:6px">
              ${todaySessions.length ? todaySessions.map(function (x) {
                var mlabel = x.mode === 'pomodoro' ? 'بومودورو' : (x.mode === 'countdown' ? 'تركيز' : (x.mode === 'alarm' ? 'منبه' : ((x.mode === 'short' || x.mode === 'long') ? 'استراحة' : (x.mode === 'ninety' ? 'جلسة 90' : x.mode))));
                return `<div class="session-row"><span class="chip ${x.completed ? 'chip-proj' : 'chip-warn'}">${esc(mlabel)}</span><span>${esc(x.title || x.project_name || 'جلسة تركيز')}</span><span class="muted">${sessionDurationLabel(x.actual_seconds, x.minutes)} / ${sessionDurationLabel(x.planned_seconds, x.planned)}</span></div>`;
              }).join('') : '<div class="empty-box"><strong>لا جلسات بعد اليوم</strong><p>ابدأ أول جلسة تركيز — ستُسجَّل هنا تلقائياً.</p></div>'}
            </div>
          </div>
          <div class="card">
            <div class="card-head"><h3 class="card-title">مهام الجلسة</h3><span class="count">${dayTasks.length} مهمة</span></div>
            <div class="card-body" style="padding-top:6px">
              ${dayTasks.length ? `<div class="st-list">${dayTasks.map(function (x) {
                return `<div class="st-row st-proj"><button class="task-check" style="width:26px;height:26px" title="تبديل المهمة" onclick="NoorApp.toggleTask(${jsString(x.id)},${!x.done})"></button><span class="item-title" style="font-size:var(--fs-base)">${esc(x.title)}</span>${x.done ? '<span class="chip chip-done">تم</span>' : ''}</div>`;
              }).join('')}</div>` : '<div class="empty-box"><strong>لا مهام لهذا المشروع اليوم</strong><p>أضف مهمة أو اختر مشروعاً آخر.</p></div>'}
            </div>
          </div>
          ${studyWorkspace}
        </div>
      </div>`;
    startTimerTicking();
    updateTimerRing();
  }
  function openTimerResource(urlValue, titleValue) {
    var url = String(urlValue || '').trim();
    var title = String(titleValue || 'المصدر');
    var safeOriginalUrl = safeHttpUrl(url);
    if (!safeOriginalUrl) return toast('رابط المصدر غير صالح', 'bad');
    var mediaUrl = url;
    var yt = libYtId(url);
    if (yt) mediaUrl = 'https://www.youtube.com/embed/' + yt + '?rel=0';
    var safeMediaUrl = safeHttpUrl(mediaUrl);
    if (!safeMediaUrl) return toast('رابط عرض المصدر غير صالح', 'bad');
    openModal(title, '<div class="timer-resource-frame-wrap"><iframe class="timer-resource-frame" src="' + safeMediaUrl + '" title="' + esc(title) + '" loading="lazy" sandbox="allow-scripts" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></div>' +
      '<p class="muted">إذا منع الموقع العرض داخل نور، استخدم الرابط الأصلي.</p><a class="btn btn-sm btn-ghost" href="' + safeOriginalUrl + '" target="_blank" rel="noopener noreferrer">فتح المصدر خارج نور</a>');
  }
  function timerPrimary() {
    var t = state.timer;
    if (t.running) return timerPause();
    timerStart();
  }
  function timerSetMinutes(n) {
    var t = state.timer;
    if (t.running) return;
    n = Math.max(1, Math.min(240, Number(n) || 25));
    t.total = n * 60; t.left = t.total;
    renderTimer();
    updateTimerRing();
  }
  function sessionDurationLabel(seconds, fallbackMinutes) {
    var total = Math.max(0, Math.round(seconds == null ? Number(fallbackMinutes || 0) * 60 : Number(seconds) || 0));
    var minutes = Math.floor(total / 60), remainder = total % 60;
    if (!minutes) return remainder + ' ث';
    return minutes + ' د' + (remainder ? ' ' + remainder + ' ث' : '');
  }
  function clock(sec) { sec = Math.max(0, Math.floor(sec)); return pad2(Math.floor(sec / 60)) + ':' + pad2(sec % 60); }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function updateTimerRing() {
    var stage = $('#timer-stage'), ring = $('#timer-ring'), t = state.timer;
    if (!stage || !ring || !t.total) return;
    var remain = Math.max(0, Math.min(1, t.left / t.total));
    var circumference = 2 * Math.PI * 41.5;
    ring.style.strokeDasharray = circumference.toFixed(1);
    ring.style.strokeDashoffset = (circumference * (1 - remain)).toFixed(1);
    var modeClass = t.mode === 'short' ? 'short_break' : t.mode === 'long' ? 'long_break' : t.mode;
    stage.className = 'timer-stage mode-' + modeClass + (t.running ? ' running' : '');
  }
  function startTimerTicking() {
    stopTimerTicking();
    if (state.timer.running) {
      state.timer.iv = setInterval(function () {
        var t = state.timer;
        t.left = Math.max(0, Math.round((t.endAt - Date.now()) / 1000));
        var el = $('#timer-display');
        if (el) el.textContent = clock(t.left);
        updateTimerRing();
        if (t.left <= 0) finishTimer();
      }, 250);
    }
  }
  function stopTimerTicking() { if (state.timer.iv) { clearInterval(state.timer.iv); state.timer.iv = null; } }
  function timerStart() {
    var t = state.timer;
    var sel = $('#timer-project'), taskSel = $('#timer-task'), inp = $('#timer-title'), m = $('#timer-minutes');
    if (sel) t.projectId = sel.value || null;
    var subSel = $('#timer-subject'); if (subSel) t.subjectId = subSel.value || null;
    if (taskSel) t.taskId = taskSel.value || null;
    if (inp) t.title = inp.value.trim();
    if (m && !t.running) {
      var mins = Math.max(1, Math.min(240, Number(m.value || 25)));
      t.total = mins * 60; t.left = t.total;
    }
    if (!t.total) { t.total = Number(S.getSettings().focus_min || 25) * 60; t.left = t.total; }
    t.endAt = Date.now() + t.left * 1000;
    t.running = true;
    play('start'); renderTimer(); updateTop();
  }
  function timerProjectChanged() {
    var t = state.timer, sel = $('#timer-project');
    t.projectId = sel ? sel.value || null : null;
    t.taskId = null; t.subjectId = null;
    renderTimer();
  }
  function timerSubjectChanged() {
    var sel = $('#timer-subject');
    state.timer.subjectId = sel ? sel.value || null : null;
    renderTimer();
  }
  function timerTaskChanged() {
    var t = state.timer, sel = $('#timer-task');
    t.taskId = sel ? sel.value || null : null;
    if (t.taskId) {
      var task = S.daily().tasks.find(function (x) { return String(x.id) === String(t.taskId); });
      if (task) {
        t.title = task.title;
        var inp = $('#timer-title'); if (inp) inp.value = task.title;
      }
    }
  }
  function timerPause() {
    var t = state.timer;
    if (!t.running) return;
    t.left = Math.max(0, Math.round((t.endAt - Date.now()) / 1000));
    t.running = false; stopTimerTicking();
    renderTimer(); updateTop();
  }
  function timerReset() {
    var t = state.timer;
    t.running = false; stopTimerTicking();
    t.total = Number(S.getSettings().focus_min || 25) * 60; t.left = t.total;
    renderTimer(); updateTop();
  }
  function timerMode(mode) {
    var s = S.getSettings();
    var t = state.timer;
    t.running = false; stopTimerTicking();
    t.mode = mode;
    if (mode === 'short') t.total = Number(s.short_break_min || 5) * 60;
    else if (mode === 'long') t.total = Number(s.long_break_min || 15) * 60;
    else if (mode === 'ninety') t.total = Number(s.session_90_min || 90) * 60;
    else if (mode === 'countdown') t.total = Number(s.focus_min || 25) * 60;
    else if (mode === 'alarm') t.total = Number(s.alarm_min || 1) * 60;
    else { t.mode = 'pomodoro'; t.total = Number(s.focus_min || 25) * 60; }
    t.left = t.total;
    renderTimer();
    updateTimerRing();
  }
  function finishTimer() {
    var t = state.timer;
    var completedMode = t.mode;
    var completedSeconds = Math.max(0, Math.round(t.total));
    t.running = false; stopTimerTicking();
    play('done');
    toast('انتهت الجلسة');
    /* سجّل جلسات التركيز والاستراحات المكتملة بدقة؛ المنبه ليس وقت عمل أو راحة. */
    if (completedMode !== 'alarm') {
      tryFn(function () {
        S.addSession({
          mode: completedMode,
          actual_seconds: completedSeconds, planned_seconds: completedSeconds,
          minutes: completedSeconds / 60, planned: completedSeconds / 60,
          project_id: t.projectId, task_id: t.taskId, title: t.title, completed: 1
        });
      });
    }
    if (completedMode === 'pomodoro') {
      t.cycles++;
      var settings = S.getSettings();
      if (t.cycles % Number(settings.cycles_per_long || 4) === 0) timerMode('long');
      else timerMode('short');
    } else {
      timerMode('pomodoro');
    }
    renderTimer(); updateTop();
  }
  function timerStop() {
    var t = state.timer;
    if (!t.total || t.left === t.total) return toast('لم تبدأ الجلسة بعد', 'bad');
    if (t.mode === 'alarm') {
      t.running = false; stopTimerTicking();
      timerMode('pomodoro'); renderTimer(); updateTop();
      return toast('تم إيقاف المنبه');
    }
    var remainingSeconds = t.running
      ? Math.max(0, Math.round((t.endAt - Date.now()) / 1000))
      : Math.max(0, num(t.left, 0));
    var actualSeconds = Math.max(1, Math.round(t.total - remainingSeconds));
    tryFn(function () {
      S.addSession({
        mode: t.mode, actual_seconds: actualSeconds, planned_seconds: t.total,
        minutes: actualSeconds / 60, planned: t.total / 60,
        project_id: t.projectId, task_id: t.taskId, title: t.title, completed: 0
      });
      t.running = false; stopTimerTicking();
      t.total = Number(S.getSettings().focus_min || 25) * 60; t.left = t.total; t.mode = 'pomodoro';
      renderTimer(); updateTop(); toast('تم تسجيل الوقت الجزئي بدقته الفعلية');
    });
  }
  function cardHead(icon, title, sub, chip) {
    return '<div class="card-head"><div class="pcard-top"><span class="item-ic">' + icon + '</span><div class="item-body"><h3 class="item-title">' + title + '</h3>' + (sub ? '<div class="item-sub">' + sub + '</div>' : '') + '</div></div>' + (chip ? '<span class="chip chip-gray">' + chip + '</span>' : '') + '</div>';
  }
  function compareCustomStats() {
    var fromA = $('#compare-a-from').value, toA = $('#compare-a-to').value;
    var fromB = $('#compare-b-from').value, toB = $('#compare-b-to').value;
    tryFn(function () {
      var result = S.compareRanges(fromA, toA, fromB, toB);
      var a = result.a, b = result.b;
      var delta = a.pct - b.pct;
      var minutesDelta = a.minutes - b.minutes;
      var breakDelta = (a.break_minutes || 0) - (b.break_minutes || 0);
      $('#customCompareResult').innerHTML =
        '<div class="custom-compare-grid">' +
          '<div><span class="muted">الفترة الأولى</span><strong>' + esc(a.from) + ' — ' + esc(a.to) + '</strong><b>' + a.pct + '%</b><span>' + a.done + ' / ' + a.total + ' مهام · ' + a.minutes + ' د تركيز · ' + (a.break_minutes || 0) + ' د استراحة · ' + a.sessions + ' جلسة</span></div>' +
          '<div><span class="muted">الفترة الثانية</span><strong>' + esc(b.from) + ' — ' + esc(b.to) + '</strong><b>' + b.pct + '%</b><span>' + b.done + ' / ' + b.total + ' مهام · ' + b.minutes + ' د تركيز · ' + (b.break_minutes || 0) + ' د استراحة · ' + b.sessions + ' جلسة</span></div>' +
        '</div><div class="custom-compare-delta">فرق الإنجاز: ' + (delta > 0 ? '+' : '') + delta + ' نقطة مئوية · فرق وقت التركيز: ' +
        (minutesDelta > 0 ? '+' : '') + minutesDelta + ' دقيقة · فرق الاستراحة: ' + (breakDelta > 0 ? '+' : '') + breakDelta + ' دقيقة</div>';
    });
  }

  /* ================= مختبر محاكاة الأيام ================= */
  function stopSimulationPlayback() {
    if (state.simulationTimer) clearInterval(state.simulationTimer);
    state.simulationTimer = null;
    if (state.simulation) state.simulation.playing = false;
  }
  function runSimulationInSandbox(request) {
    return new Promise(function (resolve, reject) {
      var frame = document.createElement('iframe');
      var id = 'noor-simulation-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
      var done = false, timeout = null;
      frame.title = 'مساحة محاكاة معزولة';
      frame.tabIndex = -1;
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;inset-inline-start:-10000px;top:0;border:0';
      function cleanup() {
        if (done) return;
        done = true;
        if (timeout) clearTimeout(timeout);
        global.removeEventListener('message', onMessage);
        frame.remove();
      }
      function onMessage(event) {
        var data = event.data;
        if (event.source !== frame.contentWindow || !data || data.source !== 'noor-simulation-result' || data.id !== id) return;
        cleanup();
        if (!data.ok) reject(new Error(data.error || 'تعذرت المحاكاة.'));
        else resolve(data.result);
      }
      global.addEventListener('message', onMessage);
      timeout = setTimeout(function () {
        cleanup();
        reject(new Error('لم يستجب محرك المحاكاة. أعد المحاولة بعد تحديث الصفحة.'));
      }, 20000);
      frame.addEventListener('error', function () {
        cleanup();
        reject(new Error('تعذر إنشاء مساحة المحاكاة المعزولة.'));
      });
      frame.addEventListener('load', function () {
        try {
          frame.contentWindow.postMessage(Object.assign({
            source: 'noor-simulation-parent', type: 'run', id: id
          }, request), '*');
        } catch (error) {
          cleanup();
          reject(error);
        }
      }, { once: true });
      var base = new URL('.', global.location.href).href;
      var safeBase = base.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
      frame.srcdoc = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><base href="' + safeBase + '"></head><body>' +
        '<script src="js/simulation-runtime.js?v=2"><\/script>' +
        '<script src="js/store.js?v=27"><\/script></body></html>';
      document.body.appendChild(frame);
    });
  }
  function simulationConfig() {
    var cfg = state.simulationConfig || (state.simulationConfig = { days: 30, profile: 'balanced', source: null });
    var hasData = !!(S.hasData && S.hasData());
    if (!cfg.source) cfg.source = hasData ? 'plan' : 'demo';
    if (!hasData && cfg.source === 'plan') cfg.source = 'demo';
    return cfg;
  }
  function setSimulationDays(days) {
    if (state.simulation && state.simulation.loading) return;
    var allowed = [7, 14, 30, 90];
    if (allowed.indexOf(Number(days)) < 0) return;
    simulationConfig().days = Number(days);
    renderSimulation();
  }
  function setSimulationProfile(profile) {
    if (state.simulation && state.simulation.loading) return;
    if (['pressure', 'balanced', 'disciplined'].indexOf(profile) < 0) return;
    simulationConfig().profile = profile;
    renderSimulation();
  }
  function setSimulationSource(source) {
    if (state.simulation && state.simulation.loading) return;
    if (source !== 'demo' && source !== 'plan') return;
    if (source === 'plan' && !(S.hasData && S.hasData())) return toast('لا توجد بيانات كافية لمحاكاة خطتك بعد', 'bad');
    simulationConfig().source = source;
    renderSimulation();
  }
  function startSimulation() {
    var cfg = simulationConfig();
    var dateInput = $('#simStartDate');
    var startDate = dateInput ? dateInput.value : S.todayStr();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return toast('اختر تاريخ بداية صحيحاً', 'bad');
    if (cfg.source === 'plan' && startDate !== S.todayStr()) return toast('محاكاة خطتك تبدأ من حالة اليوم؛ استخدم السيناريو التجريبي لتجربة تاريخ آخر', 'bad');
    if (cfg.source === 'plan' && !(S.hasData && S.hasData())) return toast('لا توجد بيانات لمحاكاتها', 'bad');
    if (state.simulation && state.simulation.loading) return;
    stopSimulationPlayback();
    var runId = ++state.simulationRunId;
    state.simulation = {
      loading: true, error: '', rows: [], index: 0, playing: false, summary: null,
      config: { startDate: startDate, days: cfg.days, profile: cfg.profile, source: cfg.source }
    };
    renderSimulation();
    var snapshot = cfg.source === 'plan' ? S.dump() : null;
    runSimulationInSandbox({
      startDate: startDate,
      days: cfg.days,
      profile: cfg.profile,
      snapshot: snapshot
    }).then(function (result) {
      if (!state.simulation || state.simulationRunId !== runId) return;
      state.simulation.loading = false;
      state.simulation.rows = result.days || [];
      state.simulation.summary = result.summary || null;
      state.simulation.issues = result.issues || [];
      state.simulation.index = 0;
      renderSimulation();
    }).catch(function (error) {
      if (!state.simulation || state.simulationRunId !== runId) return;
      state.simulation.loading = false;
      state.simulation.error = error && error.message ? error.message : 'حدث خطأ غير متوقع أثناء المحاكاة.';
      renderSimulation();
    });
  }
  function selectSimulationDay(index) {
    if (!state.simulation || !state.simulation.rows.length) return;
    stopSimulationPlayback();
    state.simulation.index = Math.max(0, Math.min(state.simulation.rows.length - 1, Number(index) || 0));
    renderSimulation();
  }
  function stepSimulation(direction) {
    if (!state.simulation || !state.simulation.rows.length) return;
    var next = state.simulation.index + Number(direction || 0);
    if (next < 0) next = 0;
    if (next >= state.simulation.rows.length) {
      stopSimulationPlayback();
      next = state.simulation.rows.length - 1;
    }
    state.simulation.index = next;
    renderSimulation();
  }
  function toggleSimulationPlayback() {
    if (!state.simulation || !state.simulation.rows.length) return;
    if (state.simulation.playing) {
      stopSimulationPlayback();
      renderSimulation();
      return;
    }
    if (state.simulation.index >= state.simulation.rows.length - 1) state.simulation.index = 0;
    state.simulation.playing = true;
    renderSimulation();
    state.simulationTimer = setInterval(function () {
      if (!state.simulation) return stopSimulationPlayback();
      if (state.simulation.index >= state.simulation.rows.length - 1) {
        stopSimulationPlayback();
        renderSimulation();
        return;
      }
      state.simulation.index++;
      renderSimulation();
    }, 650);
  }
  function resetSimulation() {
    stopSimulationPlayback();
    state.simulationRunId++;
    state.simulation = null;
    renderSimulation();
  }
  function renderSimulation() {
    var cfg = simulationConfig();
    var hasData = !!(S.hasData && S.hasData());
    var sim = state.simulation;
    var rows = sim && sim.rows ? sim.rows : [];
    var summary = sim && sim.summary;
    var selected = rows.length ? rows[Math.max(0, Math.min(rows.length - 1, sim.index || 0))] : null;
    var daysButtons = [7, 14, 30, 90].map(function (days) {
      return '<button class="sim-choice' + (cfg.days === days ? ' active' : '') + '" aria-pressed="' + String(cfg.days === days) + '" ' + (sim && sim.loading ? 'disabled' : '') + ' onclick="NoorApp.setSimulationDays(' + days + ')">' + days + ' يوم</button>';
    }).join('');
    var profiles = [
      { id: 'pressure', title: 'ضغط وتراكم', note: 'إنجاز 25٪ تقريباً', icon: '↘' },
      { id: 'balanced', title: 'إيقاع متوازن', note: 'إنجاز 65٪ تقريباً', icon: '◐' },
      { id: 'disciplined', title: 'انضباط عالٍ', note: 'إنجاز 90٪ تقريباً', icon: '↗' }
    ];
    var profileButtons = profiles.map(function (item) {
      return '<button class="sim-profile' + (cfg.profile === item.id ? ' active' : '') + '" aria-pressed="' + String(cfg.profile === item.id) + '" ' + (sim && sim.loading ? 'disabled' : '') + ' onclick="NoorApp.setSimulationProfile(\'' + item.id + '\')"><span class="sim-profile-mark">' + item.icon + '</span><span><strong>' + item.title + '</strong><small>' + item.note + '</small></span></button>';
    }).join('');
    var sourceButtons = '<button class="sim-source' + (cfg.source === 'plan' ? ' active' : '') + '" aria-pressed="' + String(cfg.source === 'plan') + '" onclick="NoorApp.setSimulationSource(\'plan\')" ' + (!hasData || (sim && sim.loading) ? 'disabled' : '') + '><strong>نسخة من خطتي</strong><small>انسخ بياناتك داخل مساحة مؤقتة معزولة</small></button>' +
      '<button class="sim-source' + (cfg.source === 'demo' ? ' active' : '') + '" aria-pressed="' + String(cfg.source === 'demo') + '" onclick="NoorApp.setSimulationSource(\'demo\')" ' + (sim && sim.loading ? 'disabled' : '') + '><strong>سيناريو تجريبي</strong><small>نظام افتراضي غني بالأحداث والمهام</small></button>';
    var sourceNote = cfg.source === 'plan'
      ? 'ستُستخدم نسخة مؤقتة من خطتك وإعداداتك ومشاريعك، دون تعديل الخزنة الأصلية.'
      : 'سيُنشأ سيناريو مستقل يتضمن مشروعاً متسلسلاً ومشروعاً متوازياً وعادات وراحة وتحديات.';
    var configuredStartDate = sim && sim.config ? sim.config.startDate : S.todayStr();
    if (cfg.source === 'plan') configuredStartDate = S.todayStr();
    var config = '<div class="sim-config-grid">' +
      '<label class="sim-field"><span>بداية الرحلة</span><input class="input" id="simStartDate" type="date" ' + (cfg.source === 'plan' || (sim && sim.loading) ? 'disabled ' : '') + 'value="' + esc(configuredStartDate) + '"></label>' +
      '<div class="sim-field"><span>مدى المحاكاة</span><div class="sim-choice-row">' + daysButtons + '</div></div>' +
      '</div><div class="sim-field"><span>أسلوب التنفيذ الافتراضي</span><div class="sim-profile-grid">' + profileButtons + '</div></div>' +
      '<div class="sim-field"><span>مصدر البيانات</span><div class="sim-source-grid">' + sourceButtons + '</div><p class="sim-source-note">' + sourceNote + '</p></div>' +
      '<div class="sim-actions"><button class="btn btn-lg" onclick="NoorApp.startSimulation()" ' + (sim && sim.loading ? 'disabled' : '') + '>' + (sim && sim.loading ? 'جارٍ بناء الرحلة…' : 'ابدأ محاكاة الأيام') + '</button>' +
      (sim ? '<button class="btn btn-ghost" onclick="NoorApp.resetSimulation()">إعادة ضبط المختبر</button>' : '') + '</div>';
    var resultMarkup = '';
    if (sim && sim.loading) {
      resultMarkup = '<div class="card sim-loading"><div class="sim-loader-orbit"><span></span><span></span><span></span></div><strong>نور يعيد ترتيب الزمن…</strong><p>يجري تشغيل محرك الأيام على بيانات معزولة وفحص التكرار والترحيل.</p></div>';
    } else if (sim && sim.error) {
      resultMarkup = '<div class="card sim-error" role="alert"><strong>لم تكتمل المحاكاة</strong><p>' + esc(sim.error) + '</p></div>';
    } else if (summary && selected) {
      var healthClass = summary.issueCount ? 'warn' : 'ok';
      var timeline = rows.map(function (day, index) {
        return '<button class="sim-day' + (index === sim.index ? ' selected' : '') + (day.isRest ? ' rest' : '') + '" onclick="NoorApp.selectSimulationDay(' + index + ')" aria-label="' + esc(day.weekday + ' ' + day.date) + '">' +
          '<span class="sim-day-number">' + (index + 1) + '</span><span class="sim-day-week">' + esc(day.weekday.slice(0, 2)) + '</span>' +
          '<span class="sim-day-meter"><i style="width:' + day.taskPercent + '%"></i></span><small>' + day.taskPercent + '%</small></button>';
      }).join('');
      var tasks = selected.tasks.map(function (task) {
        return '<div class="sim-task-row"><span class="sim-task-state ' + (task.done ? 'done' : 'pending') + '">' + (task.done ? '✓' : '·') + '</span><span class="sim-task-name">' + esc(task.title) + '</span>' +
          (task.carried ? '<small class="sim-task-tag">مُرحّلة</small>' : '') + '</div>';
      }).join('') || '<p class="muted">لا توجد مهام ظاهرة في هذا اليوم.</p>';
      var activeSummary = '<div class="sim-stat-grid">' +
        '<div class="sim-stat"><strong>' + summary.generated + '</strong><span>عناصر مولّدة</span></div>' +
        '<div class="sim-stat"><strong>' + summary.carried + '</strong><span>عملية ترحيل</span></div>' +
        '<div class="sim-stat"><strong>' + summary.completed + '</strong><span>إنجازات مسجلة</span></div>' +
        '<div class="sim-stat"><strong>' + summary.restDays + '</strong><span>أيام راحة</span></div>' +
      '</div>';
      var checks = '<div class="sim-health ' + healthClass + '"><span class="sim-health-mark">' + (summary.issueCount ? '!' : '✓') + '</span><div><strong>' +
        (summary.issueCount ? 'ظهرت ملاحظات تحتاج مراجعة' : 'اجتازت الرحلة فحوص الاتساق') + '</strong><small>' +
        summary.idempotentDays + ' من ' + summary.days + ' يوماً لم يُنشئ تكراراً عند إعادة فتحه · ' +
        summary.issueCount + ' ملاحظة · ' + summary.snapshots + ' لقطة تاريخية</small></div><b>' + summary.healthPercent + '%</b></div>';
      resultMarkup = '<section class="sim-results">' +
        '<div class="sim-results-head"><div><span class="sim-overline">رحلتك عبر الزمن</span><h3>' + summary.days + ' يوماً في دقائق</h3><p>' + esc(S.fmtDateAr(summary.startDate)) + ' — ' + esc(S.fmtDateAr(summary.endDate)) + '</p></div>' +
        '<div class="sim-score"><strong>' + summary.averageCompletion + '%</strong><span>متوسط الإنجاز اليومي</span></div></div>' +
        activeSummary + checks +
        '<div class="card sim-timeline-card"><div class="sim-section-head"><div><h3>شريط الأيام</h3><p>اختر يوماً أو شغّل الرحلة لتشاهد الأحداث بالتتابع</p></div><span>' + (sim.index + 1) + ' / ' + rows.length + '</span></div>' +
        '<div class="sim-timeline-progress"><i style="width:' + Math.round((sim.index + 1) / rows.length * 100) + '%"></i></div>' +
        '<div class="sim-day-grid">' + timeline + '</div>' +
        '<div class="sim-play-controls"><button class="btn btn-ghost" onclick="NoorApp.stepSimulation(-1)" ' + (sim.index === 0 ? 'disabled' : '') + '>اليوم السابق</button>' +
        '<button class="btn sim-play-btn" onclick="NoorApp.toggleSimulationPlayback()">' + (sim.playing ? 'إيقاف مؤقت' : (sim.index === rows.length - 1 ? 'إعادة التشغيل' : 'تشغيل الرحلة')) + '</button>' +
        '<button class="btn btn-ghost" onclick="NoorApp.stepSimulation(1)" ' + (sim.index >= rows.length - 1 ? 'disabled' : '') + '>اليوم التالي</button></div></div>' +
        '<div class="sim-selected-day"><div class="sim-selected-head"><div><span class="sim-overline">اليوم ' + (selected.index + 1) + '</span><h3>' + esc(selected.weekday) + '</h3><p>' + esc(S.fmtDateAr(selected.date)) + '</p></div>' +
        '<div class="sim-day-badges">' + (selected.isRest ? '<span class="sim-badge rest">يوم راحة</span>' : '') + (selected.isBarrier ? '<span class="sim-badge barrier">كسر الحدود</span>' : '') + '</div></div>' +
        '<div class="sim-selected-stats"><div><strong>' + selected.tasksDone + '/' + selected.tasksTotal + '</strong><span>مهام مكتملة</span></div>' +
        '<div><strong>' + selected.generated + '</strong><span>عناصر جديدة</span></div><div><strong>' + selected.carried + '</strong><span>مهام مُرحّلة</span></div>' +
        '<div><strong>' + selected.backlog + '</strong><span>متأخرة بنهاية اليوم</span></div></div>' +
        '<div class="sim-task-list"><h4>ما ظهر في هذا اليوم</h4>' + tasks + '</div></div>' +
        (sim.issues && sim.issues.length ? '<div class="card sim-issues"><h3>ملاحظات الفحص</h3>' + sim.issues.map(function (issue) { return '<p><strong>' + esc(issue.date) + '</strong> — ' + esc(issue.message) + '</p>'; }).join('') + '</div>' : '') +
        '<p class="sim-disclaimer">هذه تجربة افتراضية لا تتنبأ بسلوكك الحقيقي. نسبة الإنجاز المختارة هي فرضية للمقارنة، وليست تقييماً لك.</p>' +
        '</section>';
    }
    $('#content').innerHTML = '<div class="page-head sim-page-head"><div><span class="sim-overline">مختبر آمن · محرك نور الحقيقي</span><h2 class="page-title">ماذا يحدث لو مرّت الأيام؟</h2>' +
      '<p class="page-sub">اختبر أسبوعاً أو شهراً أو 90 يوماً. شاهد كيف تتغير المهام والمشاريع والعادات عندما يتغير إيقاع التنفيذ.</p></div>' +
      '<div class="sim-seal"><span>◈</span><strong>بياناتك الأصلية<br>خارج التجربة</strong></div></div>' +
      '<div class="card sim-config-card"><div class="sim-section-head"><div><h3>جهّز التجربة</h3><p>اختر التاريخ والمدة وطريقة التنفيذ</p></div><span class="sim-live-label"><i></i> مساحة معزولة</span></div>' + config + '</div>' +
      resultMarkup;
  }

  function renderStats() {
    var st = S.stats(), s = S.getSettings(), max = Math.max(1, st.weekMinutes, st.weeklyTarget);
    var dailyTarget = Math.max(1, Math.round(st.weeklyTarget / 7));
    var bars = st.week.map(function (d) {
      var h = Math.max(2, Math.min(100, Math.round(d.minutes / max * 100)));
      var cls = d.minutes >= dailyTarget ? 'ok' : (d.minutes > 0 ? 'mid' : 'bad');
      return '<div class="wb-col"><div class="wb-track"><div class="wb-fill ' + cls + '" style="height:' + h + '%" title="' + d.minutes + ' دقيقة"></div></div>' +
        '<div class="wb-day">' + esc(d.date.slice(5)) + '</div><div class="wb-val">' + d.minutes + ' د</div></div>';
    }).join('');
    var comparisonRows = [
      ['هذا الأسبوع', 'الأسبوع السابق', st.comparisons.week],
      ['هذا الشهر', 'الشهر السابق', st.comparisons.month],
      ['هذه السنة', 'السنة السابقة', st.comparisons.year]
    ].map(function (r) {
      var a = r[2].current, b = r[2].previous;
      var diff = a.pct - b.pct;
      return '<tr><td>' + r[0] + ' / ' + r[1] + '</td><td>' + a.pct + '% / ' + b.pct + '%</td>' +
        '<td>' + a.minutes + ' / ' + b.minutes + ' د' + '<small class="muted" style="display:block">استراحات: ' + (a.break_minutes || 0) + ' / ' + (b.break_minutes || 0) + ' د</small></td><td>' + (diff >= 0 ? '+' : '') + diff + '%</td></tr>';
    }).join('');
    var learn = st.learning.library;
    var learnRows = Object.keys(learn).map(function (k) {
      return '<tr><td>' + esc(k) + '</td><td>' + learn[k] + '</td></tr>';
    }).join('') +
      '<tr><td>تجارب موثقة</td><td>' + st.learning.experiences + '</td></tr>' +
      '<tr><td>ملخصات مشاريع</td><td>' + st.learning.summaries + '</td></tr>' +
      '<tr><td>أفكار ومعرفة</td><td>' + (st.learning.ideas + st.learning.knowledge) + '</td></tr>';
    var snapshots = S.getSnapshots().map(function (x) {
      return '<tr><td>' + esc(x.date) + '</td><td>' + x.stats.done + ' / ' + x.stats.total + '</td>' +
        '<td>' + x.stats.pct + '%</td><td>' + x.stats.minutes + ' د' + '<small class="muted" style="display:block">استراحة: ' + (x.stats.break_minutes || 0) + ' د</small></td></tr>';
    }).join('') || '<tr><td colspan="4" class="muted">لا توجد لقطات تاريخية بعد. تُحفظ تلقائياً عند فتح الإحصائيات.</td></tr>';
    var weekPct = Math.min(100, Math.round(st.weekMinutes / Math.max(1, st.weeklyTarget) * 100));
    var dayPct = Math.max(0, Math.min(100, Number(st.today.pct) || 0));
    var compareEndA = S.todayStr();
    var compareStartA = S.weekStart(compareEndA);
    var compareStartB = S.addDays(compareStartA, -7);
    var compareEndB = S.addDays(compareEndA, -7);

    $('#content').innerHTML = `
      <div class="page-head">
        <div>
          <h2 class="page-title">الإحصائيات</h2>
          <p class="page-sub">أين أنت الآن — قياس هادئ ليومك وأسبوعك</p>
        </div>
      </div>
      <div class="lib-hero">
        <div class="card lib-stat-card lib-stat-total">
          <span class="lib-stat-num">${st.today.pct}%</span>
          <span class="lib-stat-label">✅ إنجاز اليوم</span>
          <div class="progress"><div class="progress-fill" style="width:${dayPct}%"></div></div>
          <span class="count">${st.today.done} من ${st.today.total} مهمة</span>
        </div>
        <div class="card lib-stat-card">
          <span class="lib-stat-num">${st.streak}</span>
          <span class="lib-stat-label">🔥 سلسلة الأيام</span>
          <div class="progress"><div class="progress-fill" style="width:${Math.min(100, (Number(st.streak) || 0) * 10)}%"></div></div>
          <span class="count">${st.overdue} مهمة متأخرة</span>
        </div>
        <div class="card lib-stat-card">
          <span class="lib-stat-num">${st.weekMinutes}<small>دقيقة</small></span>
          <span class="lib-stat-label">⏱ تركيز الأسبوع</span>
          <div class="progress"><div class="progress-fill" style="width:${weekPct}%"></div></div>
          <span class="count">الهدف ${st.weeklyTarget} د · ${weekPct}%</span>
        </div>
        <div class="card lib-stat-card">
          <span class="lib-stat-num">${st.planDay}</span>
          <span class="lib-stat-label">📅 يوم النظام</span>
          <div class="progress"><div class="progress-fill" style="width:${Math.min(100, (Number(st.challenges) || 0) * 20)}%"></div></div>
          <span class="count">${st.challenges} تحديات نشطة</span>
        </div>
      </div>

      <div class="card">
        ${cardHead('📊', 'وقت التركيز خلال 7 أيام', 'دقائق التركيز في كل يوم', 'الهدف: ' + st.weeklyTarget + ' د — التغير: ' + st.pctChange + '%')}
        <div class="card-body">
          <div class="wb-wrap">${bars}</div>
          <div class="progress" style="margin-top:16px"><div class="progress-fill" style="width:${weekPct}%"></div></div>
        </div>
      </div>

      <div class="card">
        ${cardHead('⚖️', 'المقارنات الزمنية', 'هذا الأسبوع والشهر والسنة مقابل ما قبله', '')}
        <div class="card-body">
          <table><tr><th>الفترة</th><th>الإنجاز</th><th>الوقت</th><th>التغير</th></tr>${comparisonRows}</table>
        </div>
      </div>

      <div class="card">
        ${cardHead('🗓', 'مقارنة فترتين مخصصتين', 'حدد تاريخ بداية ونهاية لكل فترة وقارن الإنجاز والوقت', '')}
        <div class="card-body">
          <div class="grid grid-2 custom-compare-fields">
            <div class="field"><label>بداية الفترة الأولى</label><input class="input" type="date" id="compare-a-from" value="${esc(compareStartA)}"></div>
            <div class="field"><label>نهاية الفترة الأولى</label><input class="input" type="date" id="compare-a-to" value="${esc(compareEndA)}"></div>
            <div class="field"><label>بداية الفترة الثانية</label><input class="input" type="date" id="compare-b-from" value="${esc(compareStartB)}"></div>
            <div class="field"><label>نهاية الفترة الثانية</label><input class="input" type="date" id="compare-b-to" value="${esc(compareEndB)}"></div>
          </div>
          <div class="meta-line"><button class="btn" onclick="NoorApp.compareCustomStats()">قارن الفترتين</button></div>
          <div id="customCompareResult" class="custom-compare-result" aria-live="polite"><p class="muted">اختر الفترتين واضغط «قارن الفترتين» لعرض الفرق الفعلي بينهما.</p></div>
        </div>
      </div>

      <div class="card">
        ${cardHead('🎯', 'إحصائيات الأهداف', 'مدد الأهداف وتقييماتها وتغيرها', '')}
        <div class="card-body">
          <table>
            <tr><th>الهدف</th><th>المدة</th><th>التقييمات</th><th>التغير</th></tr>
            ${st.goals.map(function (g) {
              return '<tr><td>' + esc(g.title) + '</td><td>' + esc(g.start_date) + ' — ' + esc(g.end_date) + ' (' + g.duration_days + ' يوم)</td><td>' + g.evals + '</td>' +
                '<td>' + (g.delta == null ? '—' : (g.delta >= 0 ? '+' : '') + g.delta + '%') + '</td></tr>';
            }).join('') || '<tr><td colspan="4" class="muted">لا توجد أهداف بعد.</td></tr>'}
          </table>
        </div>
      </div>

      <div class="card">
        ${cardHead('📁', 'إحصائيات المشاريع والوقت', 'المهام المنجزة ودقائق التركيز لكل مشروع', '')}
        <div class="card-body">
          <table>
            <tr><th>المشروع</th><th>النوع</th><th>المهام (ومنها الدراسة)</th><th>الوقت الفعلي</th></tr>
            ${st.byProject.map(function (p) {
              return '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.type) + '</td><td>' + p.done + ' / ' + p.tasks + '</td><td>' + p.minutes + ' د</td></tr>';
            }).join('') || '<tr><td colspan="4" class="muted">لا توجد مشاريع بعد.</td></tr>'}
          </table>
        </div>
      </div>

      <div class="card">
        ${cardHead('📚', 'التعلم والمعرفة', 'ما جمعته من مصادر وتجارب وملخصات', '')}
        <div class="card-body">
          <table><tr><th>العنصر</th><th>العدد</th></tr>${learnRows}</table>
        </div>
      </div>

      <div class="card">
        ${cardHead('🎁', 'الرغبات والمكافآت', 'رغباتك ونسبة استحقاقها', S.getDesires().length + ' رغبة')}
        <div class="card-body">
          <div style="margin-bottom:10px"><button class="btn btn-sm" onclick="NoorApp.openDesire()">+ رغبة</button></div>
          ${S.getDesires().map(function (d) {
            var ready = st.weekPct >= d.target_pct && (!d.challenge_id || d.challenge_done);
            return '<div class="desire-line"><span class="desire-line-text">' + esc(d.text) + '</span>' +
              (ready ? '<span class="chip chip-ok">مستحقة</span>' : '<span class="chip chip-warn">قيد العمل</span>') +
              '<span class="desire-line-actions"><button class="icon-btn danger" onclick="NoorApp.archiveDesire(' + jsString(d.id) + ')" title="أرشفة">✕</button></span></div>';
          }).join('') || '<div class="empty-box"><strong>لا توجد رغبات بعد</strong><p>أضف رغبة واربطها بنسبة إنجاز أسبوعية.</p></div>'}
        </div>
      </div>

      <div class="card">
        ${cardHead('🗂', 'السجل التاريخي المحفوظ', 'لقطات دورية لأرقامك', '')}
        <div class="card-body">
          <table><tr><th>التاريخ</th><th>مهام</th><th>إنجاز</th><th>وقت</th></tr>${snapshots}</table>
        </div>
      </div>

      <div class="card">
        ${cardHead('🧭', 'مؤشرات إضافية', 'أرقام مختصرة عن يومك', '')}
        <div class="card-body">
          <table><tr><th>القياس</th><th>القيمة</th><th>الهدف</th></tr>
            <tr><td>مهام اليوم</td><td>${st.today.done} / ${st.today.total}</td><td>${s.daily_threshold}%</td></tr>
            <tr><td>خطوات فرعية منجزة</td><td>${st.today.subs.done} / ${st.today.subs.total}</td><td>—</td></tr>
            <tr><td>وقت التركيز / الاستراحة</td><td>${st.today.minutes} / ${st.today.break_minutes || 0} د</td><td>${st.dailyTarget} د تركيز</td></tr>
            <tr><td>العادات / الحواجز / المكتبة</td><td>${st.habits} / ${st.barriers} / ${st.library}</td><td>—</td></tr>
            <tr><td>إجمالي المهام</td><td>${st.doneTasks} / ${st.totalTasks}</td><td>—</td></tr>
          </table>
        </div>
      </div>`;
  }
  function openDesire() {
    openModal('رغبة جديدة', '<div class="field"><label>ما الذي تريد الحصول عليه؟</label><input class="input" id="d-text"></div>' +
      '<div class="field"><label>النسبة المستهدفة (%)</label><input class="input" type="number" min="1" max="100" id="d-target" value="80"></div>' +
      '<div class="field"><label>تحدٍ مرتبط بالمكافأة (اختياري)</label><select class="input" id="d-challenge"><option value="">بدون تحدٍ</option>' +
        S.getChallenges().map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.title) + '</option>'; }).join('') + '</select></div>' +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.saveDesire()">حفظ</button><button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button></div>');
  }
  function saveDesire() {
    var text = $('#d-text').value.trim();
    if (!text) return toast('اكتب الرغبة', 'bad');
    tryFn(function () {
      S.addDesire({ text: text, target_pct: $('#d-target').value, challenge_id: $('#d-challenge').value || null });
      closeModal(); renderStats();
    });
  }
  function archiveDesire(id) { tryFn(function () { S.archiveDesire(id); renderStats(); }); }

  /* ================= التدوين ================= */
  function renderJournal() {
    var types = ['يومية','مشاعر','قرار','فكرة','معرفة','مراجعة أسبوعية','مراجعة شهرية','التقاط'];
    var spaces = ['وعي ذاتي','تجميع معرفة','مشاريع'];
    var entries = S.getJournal(state.journalFilter, state.journalSpace);
    var today = S.todayStr();
    var planDay = S.planDay();
    var journalDone = S.daily().tasks.some(function (t) { return t.source === 'journal' && t.done; });
    var reviewType = S.reviewTypeForDate(today);
    var reviewSaved = reviewType && S.hasReviewForDate(today);
    var html = '<div class="page-head"><div><h2 class="page-title">التدوين الشامل</h2>' +
      '<p class="page-sub">مساحة الوعي الذاتي وتجميع المعرفة ومساحة المشاريع.</p></div>' +
      '<div><button class="btn btn-ghost" onclick="NoorApp.openCaptureList()">الالتقاطات</button> ' +
      '<button class="btn" onclick="NoorApp.openJournal(\'يومية\',\'وعي ذاتي\')">+ تدوينة</button></div></div>';

    if (reviewType && !journalDone) {
      html += '<div class="review-banner"><div><strong>مراجعتك الدورية جاهزة بعد يوميات اليوم</strong>' +
        '<p>اليوم ' + planDay + ' من الخطة. أكمل يومياتك أولاً، ثم ستظهر مراجعة ' + (reviewType === 'مراجعة شهرية' ? 'الدورة الشهرية ذات 28 يوماً' : 'الأسبوع') + ' هنا.</p></div>' +
        '<button class="btn btn-ghost" onclick="NoorApp.go(\'today\')">اذهب إلى مهام اليوم</button></div>';
    } else if (reviewType && journalDone && !reviewSaved) {
      html += '<div class="review-banner"><div><strong>' + (reviewType === 'مراجعة شهرية' ? 'راجع شهرك وقيم نفسك' : 'راجع أسبوعك') + ' — يوم الخطة ' + planDay + '</strong>' +
        '<p>راجع الإنجازات والمشاريع والنتائج والأفكار والعقبات، ثم حدد ما تريد تطويره في الفترة التالية.</p></div>' +
        '<button class="btn" onclick="NoorApp.openJournal(' + jsString(reviewType) + ',\'وعي ذاتي\')">ابدأ المراجعة</button></div>';
    } else if (reviewType && journalDone && reviewSaved) {
      html += '<div class="review-banner review-banner--done"><div><strong>اكتملت مراجعة هذه الفترة</strong>' +
        '<p>حُفظت كمعلومة أصلية في اليوميات، ويمكنك الرجوع إليها من سجل المراجعات.</p></div>' +
        '<button class="btn btn-ghost" onclick="NoorApp.filterJournal(' + jsString(reviewType) + ')">عرض المراجعة المحفوظة</button></div>';
    }

    html += '<div class="grid grid-3" style="margin-bottom:20px">' +
      '<div class="card"><div class="card-head"><span class="card-title">مساحة الوعي الذاتي</span></div><div class="card-body">' +
        '<div class="meta-line"><button class="btn btn-sm" onclick="NoorApp.openJournal(\'يومية\',\'وعي ذاتي\')">يوميات</button>' +
        '<button class="btn btn-sm" onclick="NoorApp.openJournal(\'مشاعر\',\'وعي ذاتي\')">مشاعر</button>' +
        '<button class="btn btn-sm" onclick="NoorApp.openJournal(\'قرار\',\'وعي ذاتي\')">قرارات</button>' +
        '<button class="btn btn-sm" onclick="NoorApp.openJournal(\'فكرة\',\'وعي ذاتي\')">أفكار وأجوبة</button>' +
        '<button class="btn btn-sm btn-ghost" onclick="NoorApp.go(\'vision\')">الأهداف والقيم</button></div></div></div>' +
      '<div class="card"><div class="card-head"><span class="card-title">مساحة تجميع المعرفة</span></div><div class="card-body">' +
        '<div class="meta-line"><button class="btn btn-sm" onclick="NoorApp.openJournal(\'معرفة\',\'تجميع معرفة\')">معلومة</button>' +
        '<button class="btn btn-sm btn-ghost" onclick="NoorApp.go(\'experiences\')">التجارب</button>' +
        '<button class="btn btn-sm btn-ghost" onclick="NoorApp.go(\'library\')">الكتب والكورسات</button>' +
        '<button class="btn btn-sm btn-ghost" onclick="NoorApp.go(\'projects\')">المشاريع المنجزة</button></div></div></div>' +
      '<div class="card"><div class="card-head"><span class="card-title">مساحة المشاريع</span>' +
        '<button class="btn btn-sm" onclick="NoorApp.go(\'projects\')">كل المشاريع</button></div><div class="card-body">' +
        (S.getProjects().length ? S.getProjects().map(function (p) {
          return '<div class="list-row"><div class="main"><strong>' + esc(p.name) + '</strong><div class="muted">' + esc(p.type) + '</div></div></div>';
        }).join('') : '<div class="muted">لا توجد مشاريع بعد.</div>') + '</div></div>' +
      '</div>';

    html += '<div class="filter-bar"><button class="' + (!state.journalSpace ? 'active' : '') + '" onclick="NoorApp.filterJournalSpace(\'\')">كل المساحات</button>' +
      spaces.map(function (space) {
        return '<button class="' + (state.journalSpace === space ? 'active' : '') + '" onclick="NoorApp.filterJournalSpace(' + jsString(space) + ')">' + esc(space) + '</button>';
      }).join('') + '</div>';
    html += '<div class="filter-bar"><button class="' + (!state.journalFilter ? 'active' : '') + '" onclick="NoorApp.filterJournal(\'\')">الكل</button>' +
      types.map(function (type) {
        return '<button class="' + (state.journalFilter === type ? 'active' : '') + '" onclick="NoorApp.filterJournal(' + jsString(type) + ')">' + esc(type) + '</button>';
      }).join('') + '</div>';

    html += entries.length ? entries.map(function (j) {
      var relatedRecords = j.type === 'يومية' ? S.getJournal('', j.space || 'وعي ذاتي').filter(function (record) {
        return record.source === 'journal' && record.date === j.date &&
          ['مشاعر', 'قرار', 'فكرة', 'معرفة'].indexOf(record.type) >= 0;
      }) : [];
      var relatedHtml = relatedRecords.length ? '<div class="journal-linked-records"><strong>سجلات مرتبطة بهذا اليوم</strong>' +
        relatedRecords.map(function (record) {
          return '<button class="journal-linked-record" onclick="NoorApp.filterJournal(' + jsString(record.type) + ')"><span class="chip">' + esc(record.type) + '</span><span>' + esc(record.title || record.type) + '</span><small>السجل الأصلي محفوظ في قسمه</small></button>';
        }).join('') + '</div>' : '';
      return '<div class="card journal-entry"><div class="card-head"><span class="card-title">' + esc(j.title || j.type) + '</span>' +
        '<span class="chip">' + esc(j.type) + '</span></div><div class="card-body">' +
        '<div class="muted">' + esc(S.fmtDateAr(j.date)) + (j.space ? ' — ' + esc(j.space) : '') +
          (j.mood ? ' — المزاج: ' + esc(j.mood) : '') +
          (j.source === 'capture' ? ' — من التقاط سريع' : '') + '</div>' +
        (j.tags ? '<div class="meta-line" style="margin-top:6px">' + String(j.tags).split(',').map(function (x) {
          return '<span class="chip chip-auto">' + esc(x.trim()) + '</span>';
        }).join('') + '</div>' : '') +
        '<p class="journal-entry__body">' + nl2br(j.body) + '</p>' + relatedHtml +
        '<div class="journal-entry__actions"><button class="btn btn-sm btn-ghost" onclick="NoorApp.archiveJournal(' + jsString(j.id) + ')">أرشفة</button></div>' +
        '</div></div>';
    }).join('') : '<div class="empty-box"><strong>لا توجد تدوينات</strong><p>سجل يومك، مشاعرك، قراراتك، وأفكارك.</p></div>';
    $('#content').innerHTML = html;
  }
  function openJournal(preset, space) {
    var types = ['يومية','مشاعر','قرار','فكرة','معرفة','مراجعة أسبوعية','مراجعة شهرية'];
    var isReview = preset === 'مراجعة أسبوعية' || preset === 'مراجعة شهرية';
    var prompts = [
      'ما أهم ما أنجزته خلال الفترة؟',
      'كيف كان تقدمك في الأهداف والمشاريع والمهام؟',
      'ماذا تقول الأرقام والإحصائيات عن أدائك؟',
      'ما الأفكار أو المعلومات أو الدروس التي اكتسبتها؟',
      'ما المشكلات والعقبات التي واجهتك؟',
      'ما أوجه القصور في خطتك أو طريقة تنفيذك؟',
      'ما الذي يحتاج إلى إعادة تنظيم أو تعديل؟',
      'كيف يمكن تحسين نظام نور وطريقة استخدامك له؟',
      'ما القرارات والتغييرات التي ستطبقها في الفترة القادمة؟',
      'ملاحظات حرة أو أمور تريد العودة إليها لاحقاً.'
    ];
    var reviewFields = isReview ? '<div class="review-form-intro"><strong>' +
      (preset === 'مراجعة شهرية' ? 'مراجعة دورة 28 يوماً' : 'مراجعة أسبوعية') +
      '</strong><p>اكتب ما تراه مهماً. يمكنك ترك أي سؤال دون إجابة؛ تُحفظ المراجعة كلها كسجل واحد داخل اليوميات.</p></div>' +
      '<div class="review-form-grid">' + prompts.map(function (prompt, i) {
        return '<div class="field review-prompt"><label for="review-answer-' + i + '">' +
          '<span class="review-prompt__number">' + String(i + 1).padStart(2, '0') + '</span>' + esc(prompt) +
          '</label><textarea class="input" id="review-answer-' + i + '" data-review-answer data-review-prompt="' + esc(prompt) +
          '" rows="3" placeholder="اكتب ملاحظاتك هنا..."></textarea></div>';
      }).join('') + '</div>' : '<div class="field"><label>المحتوى</label><textarea class="input" id="j-body" rows="8"></textarea></div>';
    openModal(isReview ? 'مراجعة دورية' : 'تدوينة جديدة',
      '<div class="grid grid-2"><div class="field"><label>النوع</label><select class="input" id="j-type" ' + (isReview ? 'disabled' : '') + '>' +
      types.map(function (t) { return '<option' + (preset === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>التاريخ</label><input class="input" type="date" id="j-date" value="' + S.todayStr() + '"' + (isReview ? 'readonly' : '') + '></div></div>' +
      '<div class="field"><label>المساحة</label><select class="input" id="j-space" ' + (isReview ? 'disabled' : '') + '>' +
      ['وعي ذاتي','تجميع معرفة','مشاريع'].map(function (item) {
        return '<option' + ((space || 'وعي ذاتي') === item ? ' selected' : '') + '>' + item + '</option>';
      }).join('') + '</select></div>' +
      '<div class="field"><label>العنوان</label><input class="input" id="j-title" value="' + (isReview ? esc(preset) : '') + '"></div>' +
      (isReview ? '' : '<div class="field"><label>المزاج (اختياري)</label><input class="input" id="j-mood"></div>' +
        '<div class="field"><label>الوسوم (افصل بفاصلة)</label><input class="input" id="j-tags" placeholder="عمل، تعلم، صحة"></div>') +
      reviewFields +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.saveJournal()">حفظ</button><button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button></div>');
  }
  function saveJournal() {
    var type = $('#j-type').value;
    var reviewAnswers = $$('[data-review-answer]');
    var body = reviewAnswers.length
      ? reviewAnswers.map(function (field) {
          var answer = field.value.trim();
          return answer ? '**' + field.getAttribute('data-review-prompt') + '**\n' + answer : '';
        }).filter(Boolean).join('\n\n')
      : ($('#j-body') ? $('#j-body').value.trim() : '');
    if (!body) return toast(reviewAnswers.length ? 'اكتب إجابة واحدة على الأقل' : 'اكتب المحتوى', 'bad');
    tryFn(function () {
      S.addJournal({
        type: type, date: $('#j-date').value || S.todayStr(), title: $('#j-title').value.trim(),
        mood: $('#j-mood') ? $('#j-mood').value.trim() : '',
        tags: $('#j-tags') ? $('#j-tags').value : '',
        body: body, space: $('#j-space').value,
        period_day: type === 'مراجعة أسبوعية' || type === 'مراجعة شهرية' ? S.planDay() : null
      });
      closeModal();
      renderJournal();
      if (reviewAnswers.length) toast('حُفظت المراجعة ضمن يومياتك');
    });
  }
  function filterJournal(type) { state.journalFilter = type; renderJournal(); }
  function filterJournalSpace(space) { state.journalSpace = space; renderJournal(); }
  function deleteJournal(id) { confirmBox('حذف التدوينة', 'سيُحذف السجل نهائيًا.', function () { tryFn(function () { S.deleteJournal(id); renderJournal(); }); }); }
  function archiveJournal(id) { confirmBox('أرشفة التدوينة', 'ستبقى محفوظة ويمكن استعادتها من الأرشيف.', function () { tryFn(function () { S.archiveJournal(id); renderJournal(); renderArchive(); }); }); }
  function openCaptureList() {
    var caps = S.getCaptures();
    var dests = ['فكرة','مهمة','تجربة','مشروع','معلومة','مشاعر'];
    openModal('صندوق الالتقاطات', caps.map(function (c) {
      return '<div class="capture-item"><div class="list-row"><div class="main">' + nl2br(c.text) +
        '<div class="muted">' + esc(c.date) + '</div></div>' +
        (c.converted ? '<span class="chip chip-ok">تم تحويله إلى ' + esc(c.converted_to || 'عنصر') + '</span>' : '') + '</div>' +
        (c.converted ? '' : '<div class="meta-line">' + dests.map(function (d) {
          return '<button class="btn btn-sm btn-ghost" onclick="NoorApp.convertCapture(' + jsString(c.id) + ',' + jsString(d) + ')">إلى ' + esc(d) + '</button>';
        }).join('') + '</div>') + '</div>' +
        '<div class="capture-item-actions"><button class="btn btn-xs btn-ghost" onclick="NoorApp.archiveCapture(' + jsString(c.id) + ')">أرشفة الالتقاط</button></div></div>';
    }).join('') || '<div class="empty-box"><strong>الصندوق فارغ</strong><p>استخدم الالتقاط السريع لحفظ الأفكار قبل تصنيفها.</p></div>');
  }
  function archiveCapture(id) {
    confirmBox('أرشفة الالتقاط', 'سيُنقل الالتقاط إلى الأرشيف ويمكن استعادته لاحقاً.', function () {
      tryFn(function () { S.archiveCapture(id); openCaptureList(); renderArchive(); });
    });
  }
  function convertCapture(id, destination) {
    tryFn(function () {
      S.convertCapture(id, destination);
      toast('تم التحويل إلى ' + destination);
      openCaptureList();
      if (state.page === 'journal') renderJournal();
      if (state.page === 'today') renderToday();
    });
  }

  /* ================= المكتبة ================= */
  /* ================= المكتبة الشخصية — بطاقات إحصاء علوية + شبكة أغلفة (نسخة المكتبة الذهبية) ================= */
  var LIB_SECTIONS = [
    { key: 'كتاب', ic: '📕', title: 'الكتب', desc: 'اقرأ داخل التطبيق — كتاب بعد كتاب' },
    { key: 'فيديو', ic: '🎬', title: 'الفيديوهات المعرفية', desc: 'تعلّم مستقل — قناة معرفية شخصية' },
    { key: 'كورس', ic: '🎓', title: 'الكورسات', desc: 'شغّل الدروس والقوائم من هنا بلا تشتيت' },
    { key: 'مقال', ic: '📝', title: 'المقالات والمراجع', desc: 'مقالات ومراجع تحفظها للرجوع إليها' }
  ];
  var LIB_COVER_TONES = ['#B85C38', '#2D5B7A', '#4A7C59', '#7A5C9C', '#B8860B', '#A8456B'];
  /* كما في الأصل: مشروع بنوع كتاب/فيديو/كورس يُعرض في المكتبة لا في المشاريع */
  function projectAsLibItem(p) {
    return {
      id: p.id, title: p.name, kind: p.type, author: p.author || '', rating: p.rating || 0,
      cover: p.cover || '', link: p.link || '', file: p.file || '', file_name: p.file_name || '',
      video_url: p.video_url || '', summary: p.summary || '', notes: '', tags: '',
      project_ids: [], completed_at: p.completed_at || null, _project: true
    };
  }
  function libItemsAll() { return S.getLibrary(); }
  function libFindAny(id) {
    return S.getLibrary().find(function (x) { return String(x.id) === String(id); }) || null;
  }
  function libSectionOf(kind) {
    return kind === 'مرجع' ? 'مقال' : (LIB_SECTIONS.some(function (s) { return s.key === kind; }) ? kind : 'مقال');
  }
  function libYtId(url) {
    var m = /(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([A-Za-z0-9_-]{11})/.exec(String(url || ''));
    return m ? m[1] : null;
  }
  function libStarsHTML(rating) {
    var n = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
    return '★'.repeat(n) + '☆'.repeat(5 - n);
  }
  function libCoverHTML(l, big) {
    var cls = big ? 'lib-cover-big' : 'lib-cover';
    if (safeHttpUrl(l.cover)) return `<img class="${cls}" src="${safeHttpUrl(l.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer">`;
    var isVid = l.kind === 'فيديو' || l.kind === 'كورس';
    if (isVid) {
      var yt = libYtId(l.video_url || l.link || l.file || '');
      if (yt) return `<div class="${cls} lib-cover-video"><img src="https://i.ytimg.com/vi/${yt}/hqdefault.jpg" alt="" loading="lazy" onerror="this.parentElement.classList.add('no-thumb')">${big ? '<span class="lib-play-badge">▶</span>' : ''}</div>`;
    }
    /* غلاف الكتاب = أول صفحة من ملف PDF (كما في النسخة الأصلية) */
    var pf = l.file || ((/\.pdf($|\?)/i.test(String(l.link || ''))) ? l.link : '');
    if (pf && /\.pdf($|\?)/i.test(pf) && safeHttpUrl(pf)) {
      var psrc = safeHttpUrl(pf + '#page=1&toolbar=0&navpanes=0&scrollbar=0&statusbar=0&view=FitH');
      return `<div class="${cls} lib-cover-pdf"><iframe src="${psrc}" title="أول صفحة — ${esc(l.title)}" scrolling="no" loading="lazy" sandbox="allow-scripts" referrerpolicy="no-referrer" tabindex="-1" aria-hidden="true"></iframe></div>`;
    }
    var sec = libSectionOf(l.kind);
    var idx = LIB_SECTIONS.findIndex(function (s) { return s.key === sec; });
    var numId = Number(String(l.id).replace(/\D/g, '')) || String(l.id || '').length || 0;
    var tone = LIB_COVER_TONES[(idx + numId) % LIB_COVER_TONES.length];
    var info = LIB_SECTIONS[idx] || LIB_SECTIONS[0];
    return `<div class="${cls} lib-cover-tone" style="background:${tone}"><span>${info.ic}</span><i>${esc(l.title)}</i>${isVid ? '<b class="lib-tone-play">▶</b>' : ''}</div>`;
  }
  function libCardHTML(l) {
    var done = !!l.completed_at;
    var sec = libSectionOf(l.kind);
    var info = LIB_SECTIONS.find(function (s) { return s.key === sec; }) || LIB_SECTIONS[0];
    var isVid = l.kind === 'فيديو' || l.kind === 'كورس';
    var yt = libYtId(l.link);
    var hasOpen = !!(l.file || l.link);
    var hasThumb = !!(l.cover || yt || (l.file && /\.pdf($|\?)/i.test(l.file)));
    var rating = l.rating > 0 ? `<div class="lib-stars">${libStarsHTML(l.rating)}</div>` : '';
    var summary = (done && l.summary) ? `<p class="lib-summary">${esc(l.summary.length > 120 ? l.summary.slice(0, 120) + '…' : l.summary)}</p>` : '';
    var searchText = [l.title,l.kind,l.author,l.tags,l.notes,l.summary].join(' ').toLocaleLowerCase();
    return `
    <button type="button" class="lib-card ${done ? 'lib-done' : ''}" data-search="${esc(searchText)}" onclick="${l._project && !hasOpen ? `NoorApp.openProjectTasks(${jsString(l.id)})` : `NoorApp.openLibReader(${jsString(l.id)})`}" title="اضغط لفتح ${esc(l.title)}" aria-label="فتح ${esc(l.title)}">
      <div class="lib-card-cover">${libCoverHTML(l)}${isVid && hasOpen && hasThumb ? `<span class="vid-badge">▶</span>` : ''}</div>
      <div class="lib-card-body">
        <div class="lib-card-type">${info.ic} ${esc(l.kind || 'كتاب')}</div>
        <h4 class="lib-card-title">${esc(l.title)}</h4>
        ${l.author ? `<div class="lib-card-author">${esc(l.author)}</div>` : ''}
        ${rating}
        ${summary}
        <div class="lib-card-footer">
          <span class="lib-card-file">${hasOpen ? (isVid && yt ? '▶ مشاهدة' : (l.file ? '📖 ملف' : '🔗 رابط')) : ''}</span>
          ${done ? '<span class="lib-card-done">✓ مُنجز</span>' : ''}
        </div>
      </div>
    </button>`;
  }
  function libFilter(k) {
    state.libSection = k || '';
    renderLibrary();
  }
  function searchLibrary(value) {
    var query = String(value || '').trim().toLocaleLowerCase(), visible = 0;
    $('.lib-card').forEach(function (card) {
      var match = !query || String(card.dataset.search || '').indexOf(query) >= 0;
      card.hidden = !match;
      if (match) visible++;
    });
    var count = $('#libSearchCount'); if (count) count.textContent = visible + ' عنصر';
    var empty = $('#libSearchEmpty'); if (empty) empty.classList.toggle('hidden', !query || visible > 0);
  }
  function renderLibrary() {
    var items = libItemsAll();
    var sec = state.libSection && LIB_SECTIONS.some(function (s) { return s.key === state.libSection; }) ? state.libSection : null;
    var shown = sec ? items.filter(function (l) { return libSectionOf(l.kind) === sec; }) : items;
    var activeSec = LIB_SECTIONS.find(function (s) { return s.key === sec; });
    var counts = LIB_SECTIONS.map(function (s) {
      var list = items.filter(function (l) { return libSectionOf(l.kind) === s.key; });
      return { key: s.key, ic: s.ic, title: s.title, n: list.length, done: list.filter(function (l) { return !!l.completed_at; }).length };
    });
    var totalAll = items.length;
    var doneAll = items.filter(function (l) { return !!l.completed_at; }).length;
    var heroCards = `
      <div class="lib-hero">
        <div class="card lib-stat-card lib-stat-total">
          <span class="lib-stat-num">${totalAll}</span>
          <span class="lib-stat-label">📚 عنصر في مكتبتك</span>
          <div class="progress"><div class="progress-fill" style="width:${totalAll ? Math.round(doneAll / totalAll * 100) : 0}%"></div></div>
          <span class="count">${doneAll} مكتمل · ${totalAll ? Math.round(doneAll / totalAll * 100) : 0}%</span>
        </div>
        ${counts.map(function (c) {
          return `<button class="card lib-stat-card ${sec === c.key ? 'on' : ''}" onclick="NoorApp.libFilter(${jsString(sec === c.key ? '' : c.key)})">
            <span class="lib-stat-num">${c.n}</span>
            <span class="lib-stat-label">${c.ic} ${c.title}</span>
            <div class="progress"><div class="progress-fill" style="width:${c.n ? Math.round(c.done / c.n * 100) : 0}%"></div></div>
            <span class="count">${c.done} مكتمل من ${c.n}</span>
          </button>`;
        }).join('')}
      </div>`;
    var body;
    if (!shown.length) {
      body = `<div class="card"><div class="empty">
        <div class="e-ic">${activeSec ? activeSec.ic : '📖'}</div>
        <h3 class="card-title" style="justify-content:center">${activeSec ? activeSec.title : 'مكتبتك فارغة'}</h3>
        <p>${activeSec ? activeSec.desc : 'أضف أول كتاب أو فيديو أو كورس وابدأ رحلة القراءة والمشاهدة'}</p>
        <div class="lib-empty-actions">
          <button class="btn btn-primary" onclick="NoorApp.openLibrary()">+ إضافة عنصر للمكتبة</button>
        </div>
      </div></div>`;
    } else {
      body = `<div class="lib-grid" id="libGrid">${shown.map(libCardHTML).join('')}</div><div class="empty-box lib-search-empty hidden" id="libSearchEmpty"><strong>لم نعثر على مصدر مطابق</strong><p>جرّب كلمة أخرى أو امسح البحث.</p></div>`;
    }
    $('#content').innerHTML = `
      <div class="page-head">
        <div>
          <h2 class="page-title">المكتبة الشخصية</h2>
          <p class="page-sub">بيئة معزولة للقراءة والمشاهدة — اقرأ الكتاب وشغّل الدرس من هنا، والمكتمل يظهر ملخصه وتقييمه</p>
        </div>
        <div class="page-actions">
          <button class="btn btn-primary" onclick="NoorApp.openLibrary()">+ إضافة</button>
        </div>
      </div>
      <div class="lib-search-row"><label class="sr-only" for="libSearchInput">البحث في المكتبة</label><input id="libSearchInput" class="input" type="search" placeholder="ابحث عن كتاب أو فيديو أو مصدر..." oninput="NoorApp.searchLibrary(this.value)"><span id="libSearchCount" class="count">${shown.length} عنصر</span></div>
      ${heroCards}
      ${body}`;
  }
  function openLibrary(idOrPreset) {
    var item = null, preset = '';
    if (idOrPreset) {
      item = S.getLibrary().find(function (x) { return String(x.id) === String(idOrPreset); }) || null;
      if (!item) preset = String(idOrPreset);
    }
    var kinds = ['كتاب', 'فيديو', 'كورس', 'مقال', 'مرجع'];
    var curKind = item ? item.kind : (preset || 'كتاب');
    var projects = S.getProjects();
    var linked = item ? (item.project_ids || []).map(String) : [];
    openModal(item ? 'تعديل عنصر المكتبة' : 'إضافة إلى المكتبة', `
      <div class="field"><label>العنوان</label><input class="input" id="l-title" value="${item ? esc(item.title) : ''}"></div>
      <div class="grid grid-2">
        <div class="field"><label>النوع</label><select class="input" id="l-kind">${kinds.map(function (k) { return `<option${k === curKind ? ' selected' : ''}>${k}</option>`; }).join('')}</select></div>
        <div class="field"><label>المؤلف / المتحدث</label><input class="input" id="l-author" value="${item ? esc(item.author || '') : ''}"></div>
      </div>
      <div class="grid grid-2">
        <div class="field"><label>التقييم (من 5 نجوم)</label><input class="input" id="l-rating" type="number" min="0" max="5" step="1" value="${item ? Math.max(0, Math.min(5, Number(item.rating) || 0)) : 0}"></div>
        <div class="field"><label>رابط صورة الغلاف (اختياري)</label><input class="input" id="l-cover" dir="ltr" value="${item ? esc(item.cover || '') : ''}" placeholder="https://..."></div>
      </div>
      <div class="field"><label>الرابط أو ملف PDF (رابط يوتيوب يُشغَّل داخل النظام)</label><input class="input" id="l-link" dir="ltr" value="${item ? esc(item.link || '') : ''}" placeholder="https://..."></div>
      <div class="field"><label>ملخص الكتاب / أهم ما تعلمته</label><textarea class="input" id="l-summary" rows="3">${item ? esc(item.summary || '') : ''}</textarea></div>
      <div class="grid grid-2">
        <div class="field"><label>الوسوم</label><input class="input" id="l-tags" value="${item ? esc(item.tags || '') : ''}" placeholder="وسم1، وسم2"></div>
        <div class="field"><label>اربط بالمشاريع (اختياري)</label><select class="input" id="l-projects" multiple size="3">${projects.map(function (p) { return `<option value="${esc(p.id)}"${linked.indexOf(String(p.id)) >= 0 ? ' selected' : ''}>${esc(p.name)}</option>`; }).join('')}</select></div>
      </div>
      <div class="field"><label>ملاحظات</label><textarea class="input" id="l-notes" rows="2">${item ? esc(item.notes || '') : ''}</textarea></div>
      <div class="modal-actions">
        <button class="btn" onclick="NoorApp.saveLibrary(${item ? jsString(item.id) : 'null'})">${item ? 'حفظ التعديلات' : 'حفظ'}</button>
        <button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button>
      </div>`);
  }
  function saveLibrary(id) {
    var title = $('#l-title').value.trim();
    if (!title) return toast('اكتب العنوان', 'bad');
    var b = {
      title: title, kind: $('#l-kind').value, author: $('#l-author').value.trim(),
      rating: Math.max(0, Math.min(5, parseInt($('#l-rating').value, 10) || 0)),
      cover: $('#l-cover').value.trim(), link: $('#l-link').value.trim(),
      summary: $('#l-summary').value.trim(), tags: $('#l-tags').value.trim(), notes: $('#l-notes').value.trim(),
      project_ids: Array.prototype.slice.call($('#l-projects').selectedOptions).map(function (o) { return o.value; })
    };
    tryFn(function () {
      if (id) S.updateLibrary(id, b); else S.addLibrary(b);
      closeModal(); renderLibrary(); toast(id ? 'تم حفظ التعديلات' : 'أُضيف إلى المكتبة');
    });
  }
  function deleteLibrary(id) { confirmBox('أرشفة المصدر', 'سيُنقل المصدر إلى الأرشيف ويمكن استعادته لاحقاً.', function () { tryFn(function () { S.archiveLibrary(id); renderLibrary(); renderArchive(); }); }); }

  /* نافذة القراءة/المشاهدة المعزولة: غلاف + تفاصيل + مشغل PDF/يوتيوب + زر الإنجاز */
  function openLibReader(id) {
    var l = libFindAny(id);
    if (!l) return;
    var sec = libSectionOf(l.kind);
    var info = LIB_SECTIONS.find(function (s) { return s.key === sec; }) || LIB_SECTIONS[0];
    var yt = libYtId(l.video_url || l.link || l.file || '');
    var ytEmbed = (yt && (l.kind === 'فيديو' || l.kind === 'كورس')) ? `https://www.youtube.com/embed/${yt}?rel=0` : null;
    var isPdf = /\.pdf($|\?)/i.test(String(l.link || '')) || /\.pdf($|\?)/i.test(String(l.file || ''));
    var media = '';
    if (ytEmbed) media = `<div class="lib-video-wrap"><iframe class="lib-frame" src="${ytEmbed}" title="${esc(l.title)}" allow="accelerometer;autoplay;encrypted-media;picture-in-picture;fullscreen" allowfullscreen></iframe></div>`;
    else if (isPdf && safeHttpUrl(l.file || l.link)) media = `<iframe class="lib-frame" src="${safeHttpUrl(l.file || l.link)}" title="${esc(l.title)}" loading="lazy" sandbox="allow-scripts"></iframe>`;
    openModal(l.title, `
      <div class="lib-detail-head">
        <div class="lib-detail-cover-lg">${libCoverHTML(l, true)}</div>
        <div class="lib-detail-info">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <span class="chip">${info.ic} ${esc(l.kind || 'كتاب')}</span>
            ${l.completed_at ? '<span class="chip" style="background:var(--green);color:var(--white)">✓ مُنجز</span>' : ''}
            ${l.rating > 0 ? `<span class="lib-stars">${libStarsHTML(l.rating)}</span>` : ''}
          </div>
          ${l.author ? `<div class="lib-detail-author">✍️ ${esc(l.author)}</div>` : ''}
          ${l.summary ? `<div class="lib-detail-summary-box">${nl2br(l.summary)}</div>` : ''}
          ${l.notes ? `<div class="lib-detail-summary">${nl2br(l.notes)}</div>` : ''}
          ${l.tags ? `<div class="meta-line">${String(l.tags).split(',').map(function (t) { t = t.trim(); return t ? `<span class="chip chip-auto">${esc(t)}</span>` : ''; }).join('')}</div>` : ''}
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">
            ${safeHttpUrl(l.link) ? `<a class="btn btn-xs btn-ghost" href="${safeHttpUrl(l.link)}" target="_blank" rel="noopener noreferrer">🔗 فتح الرابط الأصلي</a>` : ''}
            ${l._project ? `<button class="btn btn-xs btn-ghost" onclick="NoorApp.openProjectTasks(${jsString(l.id)})">📋 مهام المشروع</button>` : ''}
            <button class="btn btn-xs ${l.completed_at ? '' : 'btn-success'}" onclick="NoorApp.toggleLibraryComplete(${jsString(l.id)})">${l.completed_at ? '↺ إلغاء الإنجاز' : '✓ إنجاز'}</button>
            <button class="btn btn-xs" onclick="NoorApp.openLibrary(${jsString(l.id)})">✎ تعديل</button>
            <button class="btn btn-xs btn-ghost" onclick="NoorApp.deleteLibrary(${jsString(l.id)})">أرشفة</button>
          </div>
        </div>
      </div>
      ${media}`);
  }
  function toggleLibraryComplete(id) {
    tryFn(function () {
      var l = libFindAny(id);
      if (!l) return;
      if (l._project) {
        if (!l.completed_at) { openProjectCompleteModal(id); return; }
        S.setProjectComplete(id, false);
        play('tick'); toast('أُلغي الإنجاز');
        rerenderAfterProjectChange();
        openLibReader(id);
        updateTop();
        return;
      }
      var r = S.toggleLibraryComplete(id);
      play(r.completed_at ? 'success' : 'tick');
      toast(r.completed_at ? '✓ عُلّم العنصر كمنجز' : 'أُلغي الإنجاز');
      openLibReader(id);
      if (state.page === 'library') renderLibrary();
    });
  }
  /* ================= التجارب والتصنيفات ================= */
  function renderExperiences() {
    var all = S.getExperiences();
    var cats = {};
    all.forEach(function (e) { cats[e.category] = (cats[e.category] || 0) + 1; });
    var list = state.experienceFilter ? all.filter(function (e) { return e.category === state.experienceFilter; }) : all;
    var goals = S.getGoals();
    $('#content').innerHTML =
      '<div class="page-head"><div><h2 class="page-title">التجارب والتصنيفات</h2>' +
      '<p class="page-sub">توثيق ما تعلمته، مع أو بلا ارتباط بالأهداف.</p></div>' +
      '<button class="btn" onclick="NoorApp.openExperience()">+ تجربة</button></div>' +
      '<div class="filter-bar"><button class="' + (!state.experienceFilter ? 'active' : '') + '" onclick="NoorApp.filterExperiences(\'\')">كل التصنيفات</button>' +
      Object.keys(cats).map(function (c) {
        return '<button class="' + (state.experienceFilter === c ? 'active' : '') + '" onclick="NoorApp.filterExperiences(' + jsString(c) + ')">' + esc(c) + ' (' + cats[c] + ')</button>';
      }).join('') + '</div>' +
      (list.length ? list.map(function (e) {
        var g = goals.find(function (x) { return String(x.id) === String(e.goal_id); });
        return '<div class="card experience"><div class="card-head"><span class="card-title">' + esc(e.title) + '</span>' +
          '<span class="chip">' + esc(e.category) + '</span></div><div class="card-body">' +
          '<div class="muted">' + (e.record_source === 'journal' ? 'مرجع إلى السجل الأصلي في الوعي الذاتي' : (g ? 'هدف: ' + esc(g.title) : 'تجربة مستقلة')) +
          (e.tags ? ' — ' + esc(e.tags) : '') + '</div>' +
          '<p style="margin-top:10px">' + nl2br(e.body) + '</p>' +
          '<button class="btn btn-sm btn-danger" style="margin-top:10px" onclick="NoorApp.archiveExperience(' + jsString(e.id) + ')">أرشفة</button>' +
          '</div></div>';
      }).join('') : '<div class="empty-box"><strong>لا توجد تجارب بعد</strong><p>سجل أول درس تعلمته من حياتك أو مشاريعك.</p></div>');
  }
  function openExperience() {
    openModal('تجربة جديدة',
      '<div class="field"><label>العنوان</label><input class="input" id="x-title"></div>' +
      '<div class="grid grid-2"><div class="field"><label>التصنيف</label><input class="input" id="x-cat" value="تجربة" list="x-cats"><datalist id="x-cats">' +
        ['تجربة','درس','ملاحظة','طريقة','خطأ','نجاح'].map(function (c) { return '<option value="' + c + '">'; }).join('') + '</datalist></div>' +
      '<div class="field"><label>الهدف (اختياري)</label><select class="input" id="x-goal"><option value="">بدون هدف</option>' +
        S.getGoals().map(function (g) { return '<option value="' + esc(g.id) + '">' + esc(g.title) + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="field"><label>الوسوم</label><input class="input" id="x-tags"></div>' +
      '<div class="field"><label>ما الذي تعلمته؟</label><textarea class="input" id="x-body" rows="6"></textarea></div>' +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.saveExperience()">حفظ</button>' +
      '<button class="btn btn-ghost" onclick="NoorApp.closeModal()">إلغاء</button></div>');
  }
  function saveExperience() {
    var title = $('#x-title').value.trim(), body = $('#x-body').value.trim();
    if (!title || !body) return toast('اكتب العنوان والمحتوى', 'bad');
    tryFn(function () {
      S.addExperience({
        title: title, body: body, category: $('#x-cat').value.trim() || 'تجربة',
        goal_id: $('#x-goal').value || null, tags: $('#x-tags').value
      });
      closeModal(); renderExperiences(); toast('تم حفظ التجربة');
    });
  }
  function filterExperiences(cat) { state.experienceFilter = cat; renderExperiences(); }
  function archiveExperience(id) {
    confirmBox('أرشفة التجربة', 'ستُنقل التجربة إلى الأرشيف.', function () {
      tryFn(function () { S.archiveExperience(id); renderExperiences(); });
    });
  }

  /* ================= الأرشيف ================= */
  /* ================= الأرشيف — صفوف بطاقة الفهرس ================= */
  function restoreArchived(type, id) {
    tryFn(function () {
      S.restoreArchived(type, id);
      renderArchive();
      toast('تمت استعادة العنصر');
    });
  }
  function renderArchive() {
    var items = S.getArchive();
    var iconOf = function (t) {
      return t === 'مشروع' ? '📁' : (t === 'عادة' ? '🔁' : (t === 'تدوينة' ? '📓' : (t === 'تجربة' ? '🧪' : (t === 'مصدر' ? '📚' : (t === 'مهمة مشروع' ? '✓' : '□')))));
    };
    var rows = items.map(function (x) {
      return '<div class="card archive-row">' +
        '<div class="archive-main">' +
          '<span class="item-ic">' + iconOf(x.type) + '</span>' +
          '<div class="item-body"><h4 class="item-title">' + esc(x.title) + '</h4>' +
          '<span class="item-sub">' + esc(S.fmtDateAr(String(x.date).slice(0, 10))) + '</span></div>' +
          '<span class="chip chip-gray">' + esc(x.type) + '</span>' +
          '<button class="btn btn-sm btn-ghost" onclick="NoorApp.restoreArchived(' + jsString(x.type) + ',' + jsString(x.id) + ')">استعادة</button>' +
        '</div>' +
      '</div>';
    }).join('');
    $('#content').innerHTML = '<div class="page-head"><div><h2 class="page-title">الأرشيف</h2>' +
      '<p class="page-sub">العناصر المؤرشفة من النظام — يمكنك استعادتها دون إعادة إدخالها.</p></div>' +
      '<button class="btn btn-ghost" onclick="NoorApp.exportData()">تصدير البيانات</button></div>' +
      (items.length ? '<div class="archive-list">' + rows + '</div>' :
        '<div class="card"><div class="empty"><div class="e-ic">🗄</div><p>الأرشيف فارغ — ستظهر هنا العناصر التي تؤرشفها.</p></div></div>');
  }
    /* ================= الإعدادات ================= */
  function openSettings() {
    var s = S.getSettings();
    openModal('الإعدادات',
      '<div class="grid grid-2">' +
        '<div class="field"><label>بداية خطة نور</label><input class="input" type="date" id="s-plan-start" value="' + esc(s.plan_start || S.todayStr()) + '"></div>' +
        '<div class="field"><label>هدف اليوم (%)</label><input class="input" type="number" id="s-daily" value="' + esc(s.daily_threshold) + '"></div>' +
        '<div class="field"><label>هدف المكافأة (%)</label><input class="input" type="number" id="s-reward" value="' + esc(s.reward_threshold) + '"></div>' +
        '<div class="field"><label>هدف الوقت يوميًا (د)</label><input class="input" type="number" id="s-dmin" value="' + esc(s.daily_target_min) + '"></div>' +
        '<div class="field"><label>هدف الوقت أسبوعيًا (د)</label><input class="input" type="number" id="s-wmin" value="' + esc(s.weekly_target_min) + '"></div>' +
        '<div class="field"><label>مدة التركيز (د)</label><input class="input" type="number" id="s-focus" value="' + esc(s.focus_min) + '"></div>' +
        '<div class="field"><label>جلسة 90 دقيقة (د)</label><input class="input" type="number" id="s-90" value="' + esc(s.session_90_min) + '"></div>' +
        '<div class="field"><label>المنبه (د)</label><input class="input" type="number" min="1" id="s-alarm" value="' + esc(s.alarm_min) + '"></div>' +
        '<div class="field"><label>مشاريع الهدف نفسه</label><select class="input" id="s-parallel">' +
          '<option value="0"' + (Number(s.parallel_projects) !== 1 ? ' selected' : '') + '>متسلسلة (واحد في الوقت)</option>' +
          '<option value="1"' + (Number(s.parallel_projects) === 1 ? ' selected' : '') + '>متزامنة عند الطلب</option></select></div>' +
        '<div class="field"><label>يوم العطلة</label><select class="input" id="s-rest">' + S.WEEKDAYS.map(function (w, i) {
          return '<option value="' + i + '"' + (Number(s.rest_day) === i ? ' selected' : '') + '>' + w + '</option>';
        }).join('') + '<option value="7"' + (Number(s.rest_day) === 7 ? ' selected' : '') + '>دون يوم عطلة</option></select></div>' +
        '<div class="field"><label>بداية دورة كسر الحدود</label><input class="input" type="date" id="s-cycle" value="' + esc(s.cycle_start) + '"></div>' +
        '<div class="field"><label>تكرار كسر الحدود (أيام)</label><input class="input" type="number" min="2" id="s-bcycle" value="' + esc(s.barrier_cycle) + '"></div>' +
        '<div class="field"><label>استراحة قصيرة (د)</label><input class="input" type="number" id="s-short" value="' + esc(s.short_break_min) + '"></div>' +
        '<div class="field"><label>استراحة طويلة (د)</label><input class="input" type="number" id="s-long" value="' + esc(s.long_break_min) + '"></div>' +
        '<div class="field"><label>دورات قبل الاستراحة الطويلة</label><input class="input" type="number" id="s-cycles" value="' + esc(s.cycles_per_long) + '"></div>' +
        '<div class="field"><label>حد مهام كسر الحدود</label><input class="input" type="number" id="s-barrier" value="' + esc(s.barrier_limit) + '"></div>' +
      '</div>' +
      '<div class="modal-actions"><button class="btn" onclick="NoorApp.saveSettings()">حفظ</button>' +
      '<button class="btn btn-ghost" onclick="NoorApp.importData()">استيراد</button>' +
      '<button class="btn btn-danger" onclick="NoorApp.resetAll()">🗑 إعادة ضبط</button>' +
      '<button class="btn btn-ghost" onclick="NoorApp.closeModal()">إغلاق</button></div>' +
      '<input type="file" id="s-file" accept="application/json" class="hidden">');
  }
  function saveSettings() {
    tryFn(function () {
      S.setSettings({
        daily_threshold: $('#s-daily').value, reward_threshold: $('#s-reward').value,
        daily_target_min: $('#s-dmin').value, weekly_target_min: $('#s-wmin').value,
        focus_min: $('#s-focus').value, session_90_min: $('#s-90').value,
        alarm_min: $('#s-alarm').value, parallel_projects: $('#s-parallel').value,
        rest_day: $('#s-rest').value, cycle_start: $('#s-cycle').value, plan_start: $('#s-plan-start').value, barrier_cycle: $('#s-bcycle').value,
        short_break_min: $('#s-short').value,
        long_break_min: $('#s-long').value, cycles_per_long: $('#s-cycles').value,
        barrier_limit: $('#s-barrier').value
      });
      state.timer.total = Number($('#s-focus').value || 25) * 60;
      state.timer.left = state.timer.total;
      closeModal(); toast('تم حفظ الإعدادات');
    });
  }
  function exportData() {
    var blob = new Blob([S.exportData()], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'noor-backup-' + S.todayStr() + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
  }
  function importData() {
    var f = $('#s-file');
    f.onchange = function () {
      var file = f.files[0];
      if (!file) return;
      var r = new FileReader();
      r.onload = function () { tryFn(function () { S.importData(r.result); closeModal(); go(state.page); toast('تم الاستيراد'); }); };
      r.readAsText(file);
    };
    f.click();
  }
  function resetAll() {
    confirmBox('إعادة ضبط', 'سيُحذف كل البيانات الحالية نهائيًا. تأكد من التصدير أولًا.', function () {
      tryFn(function () { S.resetAll(); closeModal(); go('today'); toast('تمت إعادة الضبط'); });
    });
  }

  /* ================= واجهات مساعدة ================= */
  function toggleSidebar() {
    var hidden = document.body.classList.toggle('hide-sidebar');
    var footer = document.querySelector('.sidebar-footer .sb-txt');
    if (footer) footer.textContent = hidden ? 'إظهار القائمة' : 'إخفاء القائمة';
  }
  function toggleFab() {
    var wrap = $('#fabWrap');
    state.fabOpen = wrap.classList.toggle('open');
    $('#fabMain').setAttribute('aria-expanded', String(state.fabOpen));
  }
  function buildFab() {
    /* مربعات الهوية: حرف عربي مختصر داخل مربع بدل الإيموجي */
    var items = [
      ['ل', 'التقاط سريع', 'فكرة أو ملاحظة فورية', 'NoorApp.toggleCapture()'],
      ['م', 'مهمة اليوم', 'أضف مهمة لليوم', 'NoorApp.openTask()'],
      ['ع', 'عادة جديدة', 'عادة تتكرر', 'NoorApp.openHabit()'],
      ['ش', 'مشروع', 'مشروع تركيز', 'NoorApp.openProject()'],
      ['ي', 'تدوينة يومية', 'دوّن عن يومك', 'NoorApp.openJournal(\'يومية\',\'وعي ذاتي\')'],
      ['ف', 'فكرة جديدة', 'دوّن فكرة أو إجابة', 'NoorApp.openJournal(\'فكرة\',\'وعي ذاتي\')'],
      ['ت', 'كتابة تجربة', 'تجربة تعلمتها', 'NoorApp.openExperience()'],
      ['ك', 'كتاب + ملخص', 'كتاب بتقييم وملخص', 'NoorApp.openLibrary(\'كتاب\')'],
      ['ق', 'قيمة عليا', 'قيمة أساسية', 'NoorApp.openValue()'],
      ['هـ', 'هدف سنوي', 'هدف كبير', 'NoorApp.openGoal()'],
      ['ب', 'إضافة معلومة', 'فائدة سريعة', 'NoorApp.openLibrary(\'مرجع\')'],
      ['خ', 'تفريغ المشاعر', 'فضفضة سريعة', 'NoorApp.openJournal(\'مشاعر\',\'وعي ذاتي\')'],
      ['م', 'المكتبة الشخصية', 'قفز لقسم المكتبة', 'NoorApp.go(\'library\')'],
      ['ر', 'رغبة ومكافأة', 'اربطها بتحدٍ أسبوعي', 'NoorApp.openDesire()'],
      ['ح', 'تحدٍ جديد', 'تحدٍ أسبوعي', 'NoorApp.openChallenge()'],
      ['س', 'مهمة عطلة', 'مهام يوم الراحة', 'NoorApp.openRestTask()']
    ];
    $('#fabMenu').innerHTML = items.map(function (x) {
      return '<button class="fab-item" onclick="' + x[3] + '">' +
        '<span class="fab-item-ic">' + x[0] + '</span>' +
        '<span class="fab-item-body"><span class="fm-t">' + x[1] + '</span><span class="fm-d">' + x[2] + '</span></span></button>';
    }).join('');
  }
  function toggleCapture() {
    var box = $('#captureBox');
    if (!box) return;
    state.captureOpen = !state.captureOpen;
    if (state.captureOpen && state.fabOpen) toggleFab();
    box.classList.toggle('hidden', !state.captureOpen);
    var count = $('#captureCount');
    if (count) count.textContent = S.getCaptures().length;
    if (state.captureOpen) $('#captureText').focus();
  }
  function saveCapture() {
    var text = $('#captureText').value.trim();
    if (!text) return toast('لا يوجد نص', 'bad');
    tryFn(function () {
      S.addCapture(text);
      $('#captureText').value = ''; toggleCapture(); toast('تم الحفظ في صندوق الالتقاطات');
      if (state.page === 'journal') renderJournal();
    });
  }
  function saveCaptureAsTask() {
    var text = $('#captureText').value.trim();
    if (!text) return toast('لا يوجد نص', 'bad');
    tryFn(function () {
      var title = text.split(/\r?\n/)[0].trim().slice(0, 120) || 'مهمة جديدة';
      S.addTask({ title: title, desc: text });
      $('#captureText').value = ''; toggleCapture(); toast('تمت إضافة المهمة مباشرة');
      if (state.page === 'today') renderToday();
      if (state.page === 'journal') renderJournal();
      updateTop();
    });
  }

  /* ================= التهيئة ================= */
  function init() {
    buildFab();
    syncSoundButton();
    updateClock();
    setInterval(updateClock, 1000);
    var fabMenu = $('#fabMenu');
    if (fabMenu) fabMenu.addEventListener('click', function () { if (state.fabOpen) toggleFab(); });
    $$('.nav-item').forEach(function (b) { b.addEventListener('click', function () { go(b.dataset.page); }); });
    $('#modalOverlay').addEventListener('click', function (e) { if (e.target === $('#modalOverlay')) closeModal(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeModal(); if (state.captureOpen) toggleCapture(); if (state.fabOpen) toggleFab(); } });
    document.addEventListener('click', function (event) {
      var wrap = $('#fabWrap');
      if (state.fabOpen && wrap && !wrap.contains(event.target)) toggleFab();
    });
    /* مربع الحالة: أخضر = البيانات محفوظة في قاعدة البيانات */
    if (!global.NOOR_CLOUD_MODE && S.sync && S.sync.onChange) S.sync.onChange(function (ok) {
      var dot = $('#statusDot');
      if (!dot) return;
      var persistence = S.sync.status ? S.sync.status() : { local_ok: true };
      var localOk = persistence.local_ok !== false;
      dot.classList.toggle('connected', ok);
      dot.classList.toggle('warn', !localOk);
      dot.title = !localOk
        ? (ok ? 'تعذر حفظ نسخة الجهاز؛ البيانات محفوظة في قاعدة البيانات' : 'تعذر حفظ التغييرات محلياً أو في قاعدة البيانات')
        : (ok ? 'البيانات محفوظة في قاعدة البيانات' : 'قاعدة البيانات غير متاحة؛ البيانات محفوظة محلياً');
    });
    var started = false;
    function start() { if (started) return; started = true; go('today'); }
    if (S.ready && typeof S.ready.then === 'function') S.ready.then(start, start);
    else start();
  }

  global.NoorApp = {
    go: go, init: init, closeModal: closeModal, toggleSidebar: toggleSidebar,
    toggleSound: toggleSound, syncSoundButton: syncSoundButton,
    toggleFab: toggleFab, toggleCapture: toggleCapture, saveCapture: saveCapture, saveCaptureAsTask: saveCaptureAsTask,
    openTask: openTask, saveTask: saveTask, toggleTask: toggleTask, repeatTask: repeatTask,
    toggleSubtask: toggleSubtask, toggleHabit: toggleHabit, archiveTask: archiveTask,
    openValue: openValue, saveValue: saveValue, archiveValue: archiveValue,
    openGoal: openGoal, saveGoal: saveGoal, archiveGoal: archiveGoal,
    openGoalEval: openGoalEval, saveGoalEval: saveGoalEval,
    openHabit: openHabit, saveHabit: saveHabit, archiveHabit: archiveHabit,
    openBarrierHost: openBarrierHost, saveBarrierHost: saveBarrierHost,
    openBarrierTask: openBarrierTask, saveBarrierTask: saveBarrierTask,
    useBarrierTask: useBarrierTask, resetBarrierTask: resetBarrierTask,
    openChallenge: openChallenge, saveChallenge: saveChallenge,
    toggleChallenge: toggleChallenge, archiveChallenge: archiveChallenge,
    openRestTask: openRestTask, saveRestTask: saveRestTask, archiveRestTask: archiveRestTask,
    openProject: openProject, saveProject: saveProject, archiveProject: archiveProject,
    openProjectTasks: openProjectTasks, toggleProjectTask: toggleProjectTask, toggleProjectComplete: toggleProjectComplete,
    archiveProjectTaskFromModal: archiveProjectTaskFromModal,
    openProjectTask: openProjectTask, saveProjectTask: saveProjectTask, archiveProjectTask: archiveProjectTask,
    addNestedSubtaskRow: addNestedSubtaskRow, removeNestedSubtaskRow: removeNestedSubtaskRow,
    openProjectResources: openProjectResources, saveProjectResources: saveProjectResources,
    unlinkProjectResource: unlinkProjectResource,
    openStudySubject: openStudySubject, saveStudySubject: saveStudySubject,
    deleteStudySubject: deleteStudySubject, toggleStudyTask: toggleStudyTask,
    toggleProjectFocus: toggleProjectFocus, moveProjectTask: moveProjectTask, openProjectMaterials: openProjectMaterials,
    openProjectCompleteModal: openProjectCompleteModal, submitProjectComplete: submitProjectComplete, setStarPick: setStarPick,
    timerStart: timerStart, timerPause: timerPause, timerReset: timerReset, timerMode: timerMode,
    timerStop: timerStop, timerPrimary: timerPrimary, timerSetMinutes: timerSetMinutes,
    timerProjectChanged: timerProjectChanged, timerTaskChanged: timerTaskChanged,
    timerSubjectChanged: timerSubjectChanged, openTimerResource: openTimerResource,
    openDesire: openDesire, saveDesire: saveDesire, archiveDesire: archiveDesire, compareCustomStats: compareCustomStats,
    openJournal: openJournal, saveJournal: saveJournal, filterJournal: filterJournal,
    deleteJournal: deleteJournal, archiveJournal: archiveJournal, restoreArchived: restoreArchived, openCaptureList: openCaptureList, archiveCapture: archiveCapture, convertCapture: convertCapture,
    filterJournalSpace: filterJournalSpace,
    openLibrary: openLibrary, saveLibrary: saveLibrary, deleteLibrary: deleteLibrary, searchLibrary: searchLibrary,
    openLibReader: openLibReader, toggleLibraryComplete: toggleLibraryComplete, libFilter: libFilter,
    openExperience: openExperience, saveExperience: saveExperience,
    filterExperiences: filterExperiences, archiveExperience: archiveExperience,
    openSettings: openSettings, saveSettings: saveSettings, exportData: exportData, importData: importData, resetAll: resetAll,
    startSimulation: startSimulation, setSimulationDays: setSimulationDays, setSimulationProfile: setSimulationProfile,
    setSimulationSource: setSimulationSource, selectSimulationDay: selectSimulationDay, stepSimulation: stepSimulation,
    toggleSimulationPlayback: toggleSimulationPlayback, resetSimulation: resetSimulation
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
