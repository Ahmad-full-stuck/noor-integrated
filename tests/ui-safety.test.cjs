'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appSource = fs.readFileSync(
  path.join(__dirname, '..', 'public', 'js', 'app.js'),
  'utf8'
);
const storeSource = fs.readFileSync(
  path.join(__dirname, '..', 'public', 'js', 'store.js'),
  'utf8'
);

function extractHelper(name) {
  const start = appSource.indexOf('  function ' + name + '(');
  assert.notEqual(start, -1, 'helper ' + name + ' must exist');
  const end = appSource.indexOf('\n  }', start);
  assert.notEqual(end, -1, 'helper ' + name + ' must have a top-level closing brace');
  return appSource.slice(start, end + 4);
}

const helpers = vm.createContext({ URL });
vm.runInContext([
  extractHelper('esc'),
  extractHelper('jsString'),
  extractHelper('safeHttpUrl'),
  extractHelper('safeColor'),
  'globalThis.noorTestHelpers = { jsString: jsString, safeHttpUrl: safeHttpUrl, safeColor: safeColor };'
].join('\n'), helpers);

test('dynamic event arguments remain inert strings after HTML attribute decoding', () => {
  const payload = "') ;NoorApp.archiveEverything();//</button>\n\"quoted\"\\path\u2028";
  const encoded = helpers.noorTestHelpers.jsString(payload);

  assert.ok(encoded.startsWith('&quot;'));
  assert.ok(encoded.endsWith('&quot;'));
  assert.doesNotMatch(encoded, /</);
  assert.doesNotMatch(encoded, />/);

  const decodedAttribute = encoded
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

  let received = null;
  const handler = new Function('NoorApp', 'NoorApp.capture(' + decodedAttribute + ');');
  handler({ capture(value) { received = value; } });
  assert.equal(received, payload);
});

test('unsafe URL schemes are rejected while ordinary HTTP(S) links are retained', () => {
  const safe = helpers.noorTestHelpers.safeHttpUrl;
  assert.equal(safe('javascript:alert(1)'), '');
  assert.equal(safe('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(safe('https://user:password@example.com/private'), '');
  assert.equal(safe('https://token@example.com/path'), '');
  assert.equal(safe('file:///C:/private/noor.db'), '');
  assert.equal(safe('vbscript:msgbox(1)'), '');
  assert.equal(safe('https://example.com/path'), 'https://example.com/path');
  assert.equal(safe('http://example.com/?a=1&b=2'), 'http://example.com/?a=1&amp;b=2');
});

test('dynamic event attributes and external links use the safe encoders', () => {
  assert.doesNotMatch(appSource, /onclick="[^"]*\$\{[A-Za-z_$][\w$]*\.id\}/);
  assert.doesNotMatch(appSource, /href="\$\{esc\((?:p|l)\.link\)\}"/);
  assert.match(appSource, /onclick="NoorApp\.openProjectTasks\(\$\{jsString\(p\.id\)\}\)"/);
  assert.match(appSource, /href="\$\{safeHttpUrl\(l\.link\)\}"/);
  assert.ok(appSource.includes(" + esc(space) + '</button>'"));
  assert.ok(appSource.includes(" + esc(type) + '</button>'"));
  assert.ok(appSource.includes(" + esc(d) + '</button>'"));
});
test('timer resource URLs are not decoded a second time', () => {
  const start = appSource.indexOf('function openTimerResource(');
  const end = appSource.indexOf('\n  function timerPrimary(', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const resourceHandler = appSource.slice(start, end);
  assert.doesNotMatch(resourceHandler, /decodeURIComponent/);
  assert.ok(appSource.includes("NoorApp.openTimerResource(' + jsString(source.link)"));
});

test('style colors are restricted to six-digit hexadecimal values', () => {
  const safe = helpers.noorTestHelpers.safeColor;
  assert.equal(safe('#aBcD09'), '#aBcD09');
  assert.equal(safe('red; background:url(https://attacker.test)'), '#B85C38');
  assert.equal(safe('"></div><script>alert(1)</script>'), '#B85C38');
  assert.match(appSource, /--box-color:\$\{safeColor\(p\.color\)\}/);
});

test('imported IDs in option values and project cover URLs are escaped or validated', () => {
  assert.doesNotMatch(appSource, /<option value="\$\{(?:p|x)\.id\}/);
  assert.doesNotMatch(appSource, /<option value="' \+ (?:p|v|g|l|c)\.id \+ '/);
  assert.match(appSource, /<option value="\$\{esc\(p\.id\)\}/);
  assert.match(appSource, /<option value="' \+ esc\(v\.id\) \+ '/);
  assert.match(appSource, /safeHttpUrl\(p\.cover\)/);
});

test('goal timeline exposes automatic and manual scheduling without discarding saved dates', () => {
  assert.ok(appSource.includes('value="duration"'));
  assert.ok(appSource.includes('value="range"'));
  assert.ok(appSource.includes('schedule_mode: scheduleMode'));
  assert.ok(appSource.includes('g.measure'));
  assert.ok(appSource.includes('g.duration_days'));
  assert.ok(appSource.includes('معايير قياس الإنجاز أو الاختبار النهائي'));
  assert.ok(appSource.includes("function goalAutoStartPreview(goalId)"));
});

test('goal timeline supports pointer movement, keyboard dates and accessible ordering controls', () => {
  assert.ok(appSource.includes('data-goal-order-handle'));
  assert.ok(appSource.includes('data-goal-move="up"'));
  assert.ok(appSource.includes('data-goal-move="down"'));
  assert.ok(appSource.includes("event.altKey"));
  assert.ok(appSource.includes("event.key === 'ArrowRight'"));
  assert.ok(appSource.includes("event.key === 'ArrowLeft'"));
  assert.ok(appSource.includes("bar.addEventListener('pointerdown'"));
  assert.ok(appSource.includes("bar.addEventListener('pointerup'"));
  assert.ok(appSource.includes('tabindex="0" role="region" aria-label="الخط الزمني لتوزيع الأهداف"'));
  assert.ok(appSource.includes('S.reorderGoals(ids)'));
});

test('timeline layout uses its own horizontal scroller at narrow widths', () => {
  const polishSource = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'css', 'polish.css'),
    'utf8'
  );
  assert.match(polishSource, /\.goal-time-scroll\s*\{[^}]*overflow-x:\s*auto/s);
  assert.match(polishSource, /\.goal-time-canvas\s*\{[^}]*min-width:\s*760px/s);
  assert.match(polishSource, /\.goal-time-track\s*\{[^}]*touch-action:\s*auto/s);
  assert.match(polishSource, /\.goal-time-bar\s*\{[^}]*touch-action:\s*none/s);
  assert.match(polishSource, /\.goal-order-actions button\s*\{[^}]*min-width:\s*36px/s);
  assert.match(polishSource, /\.goal-time-axis\s*\{[^}]*margin-inline-end:\s*260px/s);
  const mobileRules = polishSource.slice(polishSource.indexOf('@media (max-width: 640px)'));
  assert.ok(mobileRules.includes('.goal-time-axis { width: calc(100% - 260px); margin-inline-start: 0; margin-inline-end: 260px; }'));
});

test('goal planning assets receive fresh cache versions after a behavior change', () => {
  const indexSource = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'index.html'),
    'utf8'
  );
  const lockSource = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'js', 'lock.js'),
    'utf8'
  );
  assert.ok(indexSource.includes('css/style.css?v=25'));
  assert.ok(indexSource.includes('css/auth.css?v=1'));
  assert.ok(indexSource.includes('js/security.js?v=1'));
  assert.ok(indexSource.includes('js/lock.js?v=18'));
  assert.ok(!indexSource.includes('css/polish.css'));
  assert.ok(lockSource.includes('js/store.js?v=28'));
  assert.ok(lockSource.includes('js/cloud-sync.js?v=3'));
  assert.ok(lockSource.includes('js/app.js?v=38'));
});

test('goal assessment shows goal-specific criteria and defaults to the goal end date', () => {
  assert.ok(appSource.includes('function goalEvaluationContext(goalId, goals)'));
  assert.ok(appSource.includes('id="e-goal-context" aria-live="polite"'));
  assert.ok(appSource.includes("selected.end_date || S.todayStr()"));
  assert.ok(appSource.includes("NoorApp.openGoalEval(' + jsString(g.id) + ')"));
  assert.ok(appSource.includes('value="" placeholder="0 إلى 100" required'));
  const polishSource = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'css', 'polish.css'),
    'utf8'
  );
  assert.match(polishSource, /\.goal-eval-context\s*\{[^}]*border-inline-start/s);
});

test('secondary text and olive interactive surfaces maintain readable contrast', () => {
  const polishSource = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'css', 'polish.css'),
    'utf8'
  );
  assert.ok(polishSource.includes('--surface: #FBFAF6;'));
  assert.ok(polishSource.includes('--ink-4: #6D6E65;'));
  assert.ok(polishSource.includes('--text-muted: #6D6E65;'));
  assert.ok(polishSource.includes('--accent-hover: #62694F;'));

  function luminance(hex) {
    const values = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255);
    const channels = values.map(value =>
      value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4)
    );
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  }
  function contrast(a, b) {
    const x = luminance(a), y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }

  const surface = '#FBFAF6';
  assert.ok(contrast('#6D6E65', surface) >= 4.5);
  assert.ok(contrast('#FBFAF6', '#62694F') >= 4.5);
  assert.ok(polishSource.includes('.muted {\n  opacity: 1;'));
  assert.ok(polishSource.includes('.btn-primary {\n  background: var(--accent-hover);'));
  const barStart = polishSource.indexOf('.goal-time-bar {');
  const barEnd = polishSource.indexOf('\n}', barStart);
  assert.ok(barStart >= 0 && barEnd > barStart);
  assert.ok(polishSource.slice(barStart, barEnd).includes('background: var(--accent-hover);'));
  assert.ok(polishSource.includes('width: 36px;\n  height: 36px;\n  min-width: 36px;'));
  assert.ok(polishSource.includes('.goal-order-actions button { width: 40px; height: 40px; min-width: 40px; }'));
});


test('projects view mirrors scheduler sequencing, parallel overrides and current eligibility', () => {
  assert.ok(appSource.includes("Number(S.getSettings().parallel_projects) === 1"));
  assert.ok(appSource.includes("p.flow !== 'parallel'"));
  assert.ok(appSource.includes("stage = 'upcoming'"));
  assert.ok(appSource.includes("stage = 'expired'"));
  assert.ok(appSource.includes("p.goal_archived"));
  assert.ok(appSource.includes("p._stage_label"));
});

test('project tasks expose metadata, reorder controls and canonical resource links', () => {
  assert.ok(appSource.includes('function projectTaskMeta(task)'));
  assert.ok(appSource.includes("task.mode === 'parallel'"));
  assert.ok(appSource.includes('bindProjectDnD(pid)'));
  assert.ok(appSource.includes('function moveProjectTask(projectId, taskId, direction)'));
  assert.ok(appSource.includes('NoorApp.openLibReader('));
});

test('library search, capture inbox and quick navigation remain reachable', () => {
  assert.ok(appSource.includes('function searchLibrary(value)'));
  assert.ok(appSource.includes('id="libSearchInput"'));
  assert.ok(appSource.includes('function archiveCapture(id)'));
  assert.ok(appSource.includes('NoorApp.openCaptureList()'));
  assert.ok(appSource.includes("if (state.fabOpen && wrap && !wrap.contains(event.target)) toggleFab()"));
});


test('day simulation lab is removed from the interface and application runtime', () => {
  const indexSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const lockSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'lock.js'), 'utf8');

  assert.ok(!indexSource.includes('data-page="simulation"'));
  assert.ok(!indexSource.includes('simulation.css'));
  assert.ok(!indexSource.includes('مختبر الأيام'));
  assert.ok(!lockSource.includes('simulation-runtime.js'));
  assert.ok(!lockSource.includes('simulation.css'));
  assert.ok(!appSource.includes('renderSimulation'));
  assert.ok(!appSource.includes('startSimulation'));
  assert.ok(!appSource.includes('simulation-runtime.js'));
  assert.ok(!appSource.includes('simulationTimer'));
  assert.ok(!appSource.includes('simulationConfig'));
});

test('journal filters have compact square controls and statistics remain inside safe content bounds', () => {
  const indexSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const styleSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'style.css'), 'utf8');

  assert.ok(indexSource.includes('css/style.css?v=24'));
  assert.ok(appSource.includes('<div class="filter-bar">'));
  assert.ok(appSource.includes('NoorApp.filterJournalSpace'));
  assert.ok(appSource.includes('NoorApp.filterJournal'));
  assert.ok(appSource.includes('<div class="lib-hero stats-metrics-grid">'));
  assert.ok(appSource.includes('class="card lib-stat-card stats-metric-card'));
  assert.ok(appSource.includes('class="lib-stat-num stats-metric-value"'));
  assert.ok(styleSource.includes('body[data-page="stats"] .content-area'));
  assert.ok(styleSource.includes('grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr))'));
  assert.ok(styleSource.includes('padding: 18px clamp(16px, 1.8vw, 22px) !important;'));
  assert.ok(styleSource.includes('font-size: clamp(28px, 2.65vw, 38px);'));
  assert.ok(styleSource.includes('font-size: 14px;'));
  assert.ok(styleSource.includes('overflow: hidden;'));
  assert.ok(styleSource.includes('.filter-bar button {'));
  assert.ok(styleSource.includes('appearance: none;'));
  assert.ok(styleSource.includes('.filter-bar button.active {'));
  assert.ok(styleSource.includes('background: var(--text);'));
});

test('the regular import route safely detects merge catalogs and protects full backups', () => {
  assert.match(storeSource, /if \(d\.format === 'noor-merge-v1'\) return mergeData\(d\)/);
  assert.ok(appSource.includes("parsed.format === 'noor-merge-v1'"));
  assert.ok(appSource.includes('استيراد نسخة احتياطية كاملة؟'));
  assert.ok(appSource.includes('هذا النوع من الملفات يستبدل بيانات الخزنة الحالية بالكامل'));
  assert.ok(appSource.includes('دمج دون استبدال'));
});

test('viewport and layout include safe insets for notched mobile screens', () => {
  const indexSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const styleSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'style.css'), 'utf8');
  assert.ok(indexSource.includes('viewport-fit=cover'));
  assert.ok(styleSource.includes('padding-block-start: env(safe-area-inset-top, 0px)'));
  assert.ok(styleSource.includes('padding-block-end: env(safe-area-inset-bottom, 0px)'));
  assert.ok(styleSource.includes('body[data-page="stats"] .content-area'));
  assert.ok(styleSource.includes('env(safe-area-inset-right, 0px)'));
  assert.ok(styleSource.includes('env(safe-area-inset-left, 0px)'));
});

test('encrypted cloud synchronization retains ownership of its connection indicator', () => {
  assert.match(appSource, /if \(!global\.NOOR_CLOUD_MODE\)/);
  assert.match(appSource, /if \(!global\.NOOR_CLOUD_MODE && S\.sync && S\.sync\.onChange\)/);
});

test('settings expose the no-rest-day option inside the actual rest-day selector', () => {
  const start = appSource.indexOf('id="s-rest"');
  assert.ok(start >= 0, 'rest-day selector must exist');
  const end = appSource.indexOf('</select></div>', start);
  assert.ok(end > start, 'rest-day selector must close');
  const selector = appSource.slice(start, end);
  assert.ok(selector.includes('value="7"'), 'selector must offer value 7');
  assert.ok(selector.includes('دون يوم عطلة'), 'value 7 must be labelled clearly');
});

test('local Node sync conflicts are visible rather than reported as ordinary offline status', () => {
  assert.match(appSource, /persistence\.conflict/);
  assert.ok(appSource.includes('تعارض مزامنة: توجد نسخة أحدث على الخادم'));
});

test('daily task editor locks the project selector for generated project tasks', () => {
  assert.match(appSource, /var canRelinkProject = !t \|\| \(t\.source \|\| 'manual'\) === 'manual'/);
  assert.ok(appSource.includes("(canRelinkProject ? '' : ' disabled')"));
  assert.ok(appSource.includes('يرتبط المشروع بهذه المهمة تلقائياً'));
});


test('starter values catalog contains exactly nine values and 98 title-only goals', () => {
  const catalog = JSON.parse(fs.readFileSync(
    path.join(__dirname, '..', 'public', 'data', 'ahmad-goals.json'),
    'utf8'
  ));
  assert.equal(catalog.format, 'noor-merge-v1');
  assert.equal(catalog.values.length, 9);
  assert.equal(catalog.values.reduce((sum, value) => sum + value.goals.length, 0), 98);
  assert.equal(catalog.values[8].name, 'المهاري');
  assert.equal(catalog.values[8].goals.length, 49);
  for (const value of catalog.values) {
    assert.ok(value.name.trim());
    for (const goal of value.goals) {
      assert.equal(typeof goal, 'string');
      assert.ok(goal.trim());
    }
  }
});

test('vision page exposes the explicit non-destructive starter-goals action', () => {
  assert.ok(appSource.includes('NoorApp.importStarterGoals()'));
  assert.ok(appSource.includes("fetch('/data/ahmad-goals.json'"));
  assert.ok(appSource.includes('S.mergeData(catalog)'));
});
