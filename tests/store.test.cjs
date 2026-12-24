'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const storeSource = fs.readFileSync(
  path.join(__dirname, '..', 'public', 'js', 'store.js'),
  'utf8'
);

function createStore(DateCtor = Date, initialState = null, options = {}) {
  const values = new Map();
  if (initialState) values.set('noor_integrated_v1', JSON.stringify(initialState));
  const fakeWindow = {
    NOOR_CLOUD_MODE: !!options.cloudMode,
    NoorPersistHook: options.persistHook,
    localStorage: options.localStorage || {
      getItem(key) { return values.has(key) ? values.get(key) : null; },
      setItem(key, value) { values.set(key, String(value)); }
    },
    location: options.location || { protocol: 'file:' },
    fetch: options.fetch,
    addEventListener() {}
  };
  const context = vm.createContext({
    window: fakeWindow,
    console,
    Date: DateCtor,
    Math,
    JSON,
    Promise,
    Map,
    setTimeout,
    clearTimeout
  });
  vm.runInContext(storeSource, context, { filename: 'public/js/store.js' });
  return fakeWindow.NoorStore;
}

async function freshStore() {
  const store = createStore();
  await store.ready;
  return store;
}

test('calendar arithmetic preserves four-digit years below 0100', async () => {
  const store = await freshStore();
  assert.equal(store.addDays('0099-12-31', 1), '0100-01-01');
  assert.equal(store.addDays('0001-02-28', 1), '0001-03-01');
  assert.equal(store.addDays('0004-02-28', 1), '0004-02-29');
  assert.equal(store.addDays('0000-02-28', 1), '0000-02-29');
});

test('plan day uses a stable start date, not the earliest later entry', async () => {
  const store = await freshStore();
  const originalDay = store.planDay();
  const past = store.addDays(store.todayStr(), -20);
  store.addJournal({ date: past, type: 'فكرة', body: 'معلومة قديمة' });
  store.addCapture('التقاط أقدم');
  assert.equal(store.planDay(), originalDay);
});

test('converting quick capture moves it to one canonical record', async () => {
  const store = await freshStore();
  const capture = store.addCapture('فكرة أصلية\nتفصيل إضافي');
  store.convertCapture(capture.id, 'فكرة');
  const data = JSON.parse(store.exportData());
  assert.equal(data.captures.some(item => item.id === capture.id), false);
  assert.equal(data.journal.filter(item => item.body === 'فكرة أصلية\nتفصيل إضافي').length, 1);
  assert.equal(store.getJournal('فكرة', 'وعي ذاتي').length, 1);
});

test('required subtasks must be completed in sequence before the parent task', async () => {
  const store = await freshStore();
  const parent = store.addTask({
    title: 'المهمة الرئيسية',
    subs: 'الخطوة الأولى\nالخطوة الثانية',
    subs_mode: 'sequence'
  });
  const [first, second] = parent.subs;
  assert.throws(() => store.toggleTask(parent.id, true), /الخطوات الفرعية المطلوبة/);
  assert.throws(() => store.toggleSubtask(parent.id, second.id, true), /الخطوة السابقة/);
  store.toggleSubtask(parent.id, first.id, true);
  store.toggleSubtask(parent.id, second.id, true);
  store.toggleTask(parent.id, true);
  const current = store.daily().tasks.find(item => item.id === parent.id);
  assert.equal(current.done, true);
});

test('repeat-task progress accumulates one eligible-day execution across multiple days', async () => {
  const store = await freshStore();
  const project = store.addProject({ name: 'مشروع اختبار' });
  store.addProjectTask(project.id, {
    title: 'قراءة خمس صفحات',
    days: '0,1,2,3,4,5,6',
    times: 3
  });
  const today = store.todayStr();
  for (let occurrence = 0; occurrence < 3; occurrence++) {
    const task = store.daily().tasks.find(item => item.source === 'project' && item.project_id === project.id);
    assert.ok(task);
    assert.equal(task.need, 1);
    store.toggleTask(task.id, true);
    if (occurrence < 2) store.updateTask(task.id, { date: store.addDays(today, -(occurrence + 1)) });
  }
  const stats = store.stats().byProject.find(item => item.id === project.id);
  assert.equal(stats.done, 1);
  assert.equal(store.getProjects().find(item => item.id === project.id).tasks[0].done_count, 3);
  const history = JSON.parse(store.exportData()).tasks.filter(item => item.source === 'project' && item.src_id === store.getProjects().find(item => item.id === project.id).tasks[0].id);
  assert.equal(history.length, 3);
  store.daily();
  assert.equal(JSON.parse(store.exportData()).tasks.filter(item => item.source === 'project' && item.src_id === history[0].src_id).length, 3);
});

test('duration-based goals are automatically placed from plan start and preserve each duration', async () => {
  const store = await freshStore();
  const planStart = store.getSettings().plan_start;
  const first = store.addGoal({
    title: 'الهدف الأول',
    schedule_mode: 'duration',
    duration_days: 365
  });
  const second = store.addGoal({
    title: 'الهدف الثاني',
    schedule_mode: 'duration',
    duration_days: 548
  });

  const goals = store.getGoals();
  assert.equal(goals.find(goal => goal.id === first.id).start_date, planStart);
  assert.equal(goals.find(goal => goal.id === first.id).end_date, store.addDays(planStart, 364));
  assert.equal(goals.find(goal => goal.id === second.id).start_date, store.addDays(planStart, 365));
  assert.equal(goals.find(goal => goal.id === second.id).end_date, store.addDays(planStart, 912));
  assert.equal(goals.find(goal => goal.id === second.id).duration_days, 548);
});

test('reordering goals recalculates only automatic goals and keeps manual ranges unchanged', async () => {
  const store = await freshStore();
  const start = store.getSettings().plan_start;
  const first = store.addGoal({ title: 'آلي قصير', schedule_mode: 'duration', duration_days: 10 });
  const second = store.addGoal({ title: 'آلي طويل', schedule_mode: 'duration', duration_days: 30 });
  const manual = store.addGoal({
    title: 'موعد يدوي',
    schedule_mode: 'range',
    start_date: '2032-03-10',
    end_date: '2032-04-08'
  });

  store.reorderGoals([second.id, manual.id, first.id]);
  const goals = store.getGoals();
  const longGoal = goals.find(goal => goal.id === second.id);
  const shortGoal = goals.find(goal => goal.id === first.id);
  const manualGoal = goals.find(goal => goal.id === manual.id);

  assert.equal(longGoal.start_date, start);
  assert.equal(longGoal.duration_days, 30);
  assert.equal(shortGoal.start_date, store.addDays(start, 30));
  assert.equal(shortGoal.duration_days, 10);
  assert.equal(manualGoal.start_date, '2032-03-10');
  assert.equal(manualGoal.end_date, '2032-04-08');
  assert.equal(manualGoal.schedule_mode, 'range');
});

test('moving a goal on the timeline switches it to a manual range without changing its duration', async () => {
  const store = await freshStore();
  const start = store.getSettings().plan_start;
  const goal = store.addGoal({ title: 'هدف قابل للتحريك', schedule_mode: 'duration', duration_days: 42 });
  const movedStart = store.addDays(start, 120);
  const movedEnd = store.addDays(movedStart, 41);

  store.updateGoal(goal.id, {
    schedule_mode: 'range',
    start_date: movedStart,
    end_date: movedEnd,
    duration_days: 42
  });

  const moved = store.getGoals().find(item => item.id === goal.id);
  assert.equal(moved.start_date, movedStart);
  assert.equal(moved.end_date, movedEnd);
  assert.equal(moved.duration_days, 42);
  assert.equal(moved.schedule_mode, 'range');
});

test('manual goal durations follow the selected date range and reject invalid ranges', async () => {
  const store = await freshStore();
  const goal = store.addGoal({
    title: 'هدف يدوي',
    schedule_mode: 'range',
    start_date: '2027-01-01',
    end_date: '2027-01-31'
  });
  assert.equal(store.getGoals().find(item => item.id === goal.id).duration_days, 31);
  assert.throws(() => store.addGoal({
    title: 'مدى غير صحيح',
    schedule_mode: 'range',
    start_date: '2027-02-01',
    end_date: '2027-01-31'
  }), /تاريخ البداية والنهاية/);
  assert.throws(() => store.addGoal({
    title: 'تاريخ مستحيل',
    schedule_mode: 'range',
    start_date: '2027-02-30',
    end_date: '2027-03-10'
  }), /تاريخ البداية والنهاية/);
  assert.throws(() => store.addGoal({
    title: 'مدة مفرطة',
    schedule_mode: 'duration',
    duration_days: 36526
  }), /100 سنة/);
});

test('legacy goals retain their existing dates and migrate to manual timeline mode', async () => {
  const legacy = {
    version: 1,
    settings: { plan_start: '2027-01-01' },
    tasks: [], projects: [], project_tasks: [], values: [],
    goals: [{
      id: 'legacy-goal',
      title: 'هدف قديم',
      start_date: '2027-02-01',
      end_date: '2027-04-01',
      created_at: '2027-01-01T00:00:00.000Z'
    }],
    habits: [], habit_occ: [], barrier_hosts: [], barrier_tasks: [],
    sessions: [], desires: [], challenges: [], experiences: [], goal_evals: [],
    rest_tasks: [], snapshots: [], journal: [], library: [], captures: []
  };
  const store = createStore(Date, legacy);
  await store.ready;
  const goal = store.getGoals().find(item => item.id === 'legacy-goal');
  assert.equal(goal.start_date, '2027-02-01');
  assert.equal(goal.end_date, '2027-04-01');
  assert.equal(goal.duration_days, 60);
  assert.equal(goal.schedule_mode, 'range');
});

test('changing plan start reflows only duration-based goals and preserves manual dates', async () => {
  const store = await freshStore();
  const originalStart = store.getSettings().plan_start;
  const first = store.addGoal({ title: 'آلي أول', schedule_mode: 'duration', duration_days: 5 });
  const second = store.addGoal({ title: 'آلي ثانٍ', schedule_mode: 'duration', duration_days: 12 });
  const manual = store.addGoal({
    title: 'موعد مستقل',
    schedule_mode: 'range',
    start_date: '2034-05-10',
    end_date: '2034-06-08'
  });
  const nextStart = store.addDays(originalStart, 90);

  store.setSettings({ plan_start: nextStart });

  const goals = store.getGoals();
  assert.equal(goals.find(goal => goal.id === first.id).start_date, nextStart);
  assert.equal(goals.find(goal => goal.id === first.id).end_date, store.addDays(nextStart, 4));
  assert.equal(goals.find(goal => goal.id === second.id).start_date, store.addDays(nextStart, 5));
  assert.equal(goals.find(goal => goal.id === second.id).end_date, store.addDays(nextStart, 16));
  assert.equal(goals.find(goal => goal.id === manual.id).start_date, '2034-05-10');
  assert.equal(goals.find(goal => goal.id === manual.id).end_date, '2034-06-08');

  const anotherStart = store.addDays(nextStart, 10);
  store.setSetting('plan_start', anotherStart);
  assert.equal(store.getGoals().find(goal => goal.id === first.id).start_date, anotherStart);
});
test('goal evaluations retain a scored assessment against the selected goal', async () => {
  const store = await freshStore();
  const goal = store.addGoal({
    title: 'هدف له معيار واضح',
    schedule_mode: 'range',
    start_date: '2027-02-01',
    end_date: '2027-02-28',
    measure: 'اختبار نهائي\nإنجاز ثلاثة مخرجات'
  });
  const evaluation = store.addGoalEval({
    goal_id: goal.id,
    score: 72,
    date: '2027-02-28',
    notes: 'تحقق معظم المعيار'
  });
  const saved = store.getGoalEvals(goal.id);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].score, 72);
  assert.equal(saved[0].date, '2027-02-28');
  assert.equal(saved[0].goal_id, goal.id);
  assert.equal(store.getGoals().find(item => item.id === goal.id).last_score, 72);
});

test('goal evaluations reject missing goals, archived goals, invalid percentages and invalid dates', async () => {
  const store = await freshStore();
  const goal = store.addGoal({ title: 'هدف للاختبار' });
  assert.throws(() => store.addGoalEval({ goal_id: 'missing-goal', score: 50 }), /الهدف غير موجود/);
  assert.throws(() => store.addGoalEval({ goal_id: goal.id, score: -1 }), /بين 0 و 100/);
  assert.throws(() => store.addGoalEval({ goal_id: goal.id, score: 101 }), /بين 0 و 100/);
  assert.throws(() => store.addGoalEval({ goal_id: goal.id, score: 'not-a-number' }), /بين 0 و 100/);
  assert.throws(() => store.addGoalEval({ goal_id: goal.id, score: 50, date: '2027-02-30' }), /تاريخ التقييم غير صالح/);
  store.archiveGoal(goal.id);
  assert.throws(() => store.addGoalEval({ goal_id: goal.id, score: 50 }), /الهدف غير موجود أو مؤرشف/);
});

test('challenge badge is attached to the stable task identifier', async () => {
  const store = await freshStore();
  const task = store.addTask({ title: 'مهمة مرتبطة بتحدٍ' });
  const challenge = store.addChallenge({ title: 'تحدي الإنجاز', task_id: task.id, days: 5 });
  const current = store.daily().tasks.find(item => item.id === task.id);
  assert.equal(current.challenge.id, challenge.id);
});

test('archived library records disappear from the active library and can be restored', async () => {
  const store = await freshStore();
  const source = store.addLibrary({ title: 'مصدر اختبار', kind: 'كتاب' });
  store.archiveLibrary(source.id);
  assert.equal(store.getLibrary().some(item => item.id === source.id), false);
  assert.equal(store.getArchive().some(item => item.id === source.id && item.type === 'مصدر'), true);
  store.restoreArchived('مصدر', source.id);
  assert.equal(store.getLibrary().some(item => item.id === source.id), true);
});

test('archiving a project also stops its generated tasks; restoring it restores its task definitions', async () => {
  const store = await freshStore();
  const project = store.addProject({ name: 'مشروع مؤرشف' });
  const definition = store.addProjectTask(project.id, { title: 'مهمة مشروع', days: '0,1,2,3,4,5,6' });
  const task = store.daily().tasks.find(item => item.source === 'project' && item.src_id === definition.id);
  assert.ok(task);
  store.archiveProject(project.id);
  assert.equal(store.daily().tasks.some(item => item.id === task.id), false);
  store.restoreArchived('مشروع', project.id);
  assert.equal(store.getProjects().some(item => item.id === project.id), true);
  assert.equal(store.getProjects().find(item => item.id === project.id).tasks.some(item => item.id === definition.id), true);
});

test('barrier task belongs to the selected barrier host', async () => {
  const store = await freshStore();
  const today = store.todayStr();
  store.setSettings({
    rest_day: 7,
    barrier_cycle: 3,
    cycle_start: store.addDays(today, -2),
    barrier_limit: 5
  });
  const firstHost = store.addBarrierHost({ title: 'الحاجز الأول' });
  const secondHost = store.addBarrierHost({ title: 'الحاجز الثاني' });
  store.addBarrierTask(firstHost.id, { title: 'مهمة الحاجز الأول' });
  store.addBarrierTask(secondHost.id, { title: 'مهمة الحاجز الثاني' });
  const barrier = store.daily().tasks.find(item => item.source === 'barrier');
  assert.ok(barrier);
  assert.match(barrier.title, /الحاجز الأول/);
  assert.match(barrier.title, /مهمة الحاجز الأول/);
  assert.doesNotMatch(barrier.title, /مهمة الحاجز الثاني/);
});

test('custom date comparison validates ranges and returns both period records', async () => {
  const store = await freshStore();
  const today = store.todayStr();
  const currentFrom = store.addDays(today, -6);
  const previousFrom = store.addDays(currentFrom, -7);
  const result = store.compareRanges(currentFrom, today, previousFrom, store.addDays(today, -7));
  assert.equal(result.a.from, currentFrom);
  assert.equal(result.b.to, store.addDays(today, -7));
  assert.throws(() => store.compareRanges(today, currentFrom, previousFrom, today), /البداية يجب ألا يتجاوز/);
});

test('the current-day historical snapshot refreshes after new work', async () => {
  const store = await freshStore();
  store.stats();
  const before = store.getSnapshots().find(item => item.date === store.todayStr()).stats.total;
  store.addTask({ title: 'مهمة جديدة بعد اللقطة' });
  store.stats();
  const after = store.getSnapshots().find(item => item.date === store.todayStr()).stats.total;
  assert.equal(after, before + 1);
});


test('task carryover freezes the previous day and keeps weekly and period history intact', async () => {
  const instant = new Date('2026-12-23T12:00:00.000Z').getTime();
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [instant])); }
    static now() { return instant; }
  }

  const store = createStore(FixedDate);
  await store.ready;
  const today = store.todayStr();
  const yesterday = store.addDays(today, -1);
  store.setSettings({ rest_day: 7 });
  const overdue = store.addTask({ title: 'مهمة اليوم السابق', date: yesterday });
  store.addSession({ date: yesterday, mode: 'countdown', actual_seconds: 95, planned_seconds: 600 });
  store.addSession({ date: yesterday, mode: 'short', actual_seconds: 300, planned_seconds: 300 });

  const current = store.daily();
  assert.ok(current.tasks.some(item => item.id === overdue.id && item.carried));
  assert.equal(JSON.parse(store.exportData()).tasks.find(item => item.id === overdue.id).date, today);

  const archivedDay = store.getSnapshots().find(item => item.date === yesterday);
  assert.ok(archivedDay, 'the prior day should be finalized before task dates change');
  assert.equal(archivedDay.stats.total, 1);
  assert.equal(archivedDay.stats.done, 0);
  assert.equal(archivedDay.stats.minutes, 1.6);
  assert.equal(archivedDay.stats.break_minutes, 5);
  assert.equal(archivedDay.stats.sessions, 2);
  assert.equal(archivedDay.stats.break_sessions, 1);

  const weeklyDay = store.stats().week.find(item => item.date === yesterday);
  assert.equal(weeklyDay.total, 1);
  assert.equal(weeklyDay.done, 0);
  const period = store.compareRanges(yesterday, yesterday, yesterday, yesterday).a;
  assert.equal(period.total, 1);
  assert.equal(period.done, 0);
  assert.equal(period.minutes, 1.6);
  assert.equal(period.break_minutes, 5);

  store.toggleTask(overdue.id, true);
  assert.equal(store.stats().today.done, 1);
  const historicalAgain = store.stats().week.find(item => item.date === yesterday);
  assert.equal(historicalAgain.total, 1);
  assert.equal(historicalAgain.done, 0, 'completing the carried task today must not rewrite yesterday');

  store.archiveTask(overdue.id);
  store.daily();
  const afterArchive = store.stats().week.find(item => item.date === yesterday);
  assert.equal(afterArchive.total, 1);
  assert.equal(afterArchive.done, 0, 'reopening the day must not rewrite a finalized snapshot after archiving');
});

test('habit projects generate only on configured weekdays and stop after their duration', async () => {
  const store = await freshStore();
  const weekday = new Date().getDay();
  const skippedDay = (weekday + 1) % 7;
  const habit = store.addProject({
    name: 'تمرين يومي',
    type: 'عادة',
    duration: 10,
    start_date: store.todayStr(),
    days: String(skippedDay)
  });
  assert.equal(store.daily().tasks.some(item => item.source === 'project_habit' && item.project_id === habit.id), false);
  store.updateProject(habit.id, { days: '0,1,2,3,4,5,6' });
  assert.equal(store.daily().tasks.some(item => item.source === 'project_habit' && item.project_id === habit.id), true);
  const challenge = store.addChallenge({ title: 'تحدي العادة', task_id: habit.id, days: 3 });
  const linkedHabitTask = store.daily().tasks.find(item => item.source === 'project_habit' && item.project_id === habit.id);
  assert.equal(linkedHabitTask.challenge.id, challenge.id);

  const habitGoal = store.addGoal({
    title: 'هدف العادات',
    start_date: store.todayStr(),
    end_date: store.addDays(store.todayStr(), 30)
  });
  const completedHabit = store.addProject({
    name: 'عادة انتهت مدتها',
    type: 'عادة',
    goal_id: habitGoal.id,
    duration: 1,
    start_date: store.addDays(store.todayStr(), -2),
    days: '0,1,2,3,4,5,6'
  });
  const nextProject = store.addProject({
    name: 'المشروع التالي',
    type: 'عام',
    goal_id: habitGoal.id
  });
  store.addProjectTask(nextProject.id, { title: 'مهمة المشروع التالي', days: '0,1,2,3,4,5,6' });
  const tasks = store.daily().tasks;
  assert.equal(tasks.some(item => item.project_id === completedHabit.id && item.source === 'project_habit'), false);
  assert.equal(tasks.some(item => item.project_id === nextProject.id && item.source === 'project'), true);
});

test('an empty project blocks the next project until it is explicitly completed', async () => {
  const store = await freshStore();
  const goal = store.addGoal({ title: 'هدف التسلسل', start_date: store.todayStr(), end_date: store.addDays(store.todayStr(), 30) });
  const first = store.addProject({ name: 'المشروع الأول بلا مهام', goal_id: goal.id });
  const second = store.addProject({ name: 'المشروع الثاني', goal_id: goal.id });
  store.addProjectTask(second.id, { title: 'مهمة الثاني', days: '0,1,2,3,4,5,6' });
  let tasks = store.daily().tasks;
  assert.equal(tasks.some(item => item.project_id === second.id && item.source === 'project'), false);
  store.setProjectComplete(first.id, true);
  tasks = store.daily().tasks;
  assert.equal(tasks.some(item => item.project_id === second.id && item.source === 'project'), true);
});


test('journal ideas appear in the experience view by reference and archive the original record', async () => {
  const store = await freshStore();
  const entry = store.addJournal({
    type: 'فكرة',
    space: 'وعي ذاتي',
    title: 'فكرة مرتبطة بالمعرفة',
    body: 'هذا هو السجل الأصلي للفكرة'
  });
  const view = store.getExperiences().find(item => item.id === entry.id);
  assert.ok(view);
  assert.equal(view.record_source, 'journal');
  assert.equal(view.body, entry.body);
  const data = JSON.parse(store.exportData());
  assert.equal(data.experiences.some(item => item.id === entry.id), false);
  store.archiveExperience(entry.id);
  assert.equal(store.getJournal('فكرة', 'وعي ذاتي').some(item => item.id === entry.id), false);
  assert.equal(store.getArchive().some(item => item.id === entry.id && item.type === 'تدوينة'), true);
});


test('secure-vault v2 snapshots migrate into the integrated schema and retain the complete source backup', async () => {
  const store = await freshStore();
  const legacy = {
    app: 'noor', version: 2, exported_at: '2026-12-19T14:00:00.000Z',
    data: {
      settings: { plan_start: '2026-12-01', rest_day: 5 },
      values: [{ id: 11, title: 'طالب علم' }],
      goals: [{ id: 21, value_id: 11, title: 'إكمال المرحلة', criteria: 'اختبار نهاية المرحلة', start_date: '2026-12-01', end_date: '2027-05-31' }],
      projects: [{ id: 31, goal_id: 21, name: 'مشروع كتاب', type: 'كتاب', notes: 'تفاصيل الكتاب' }],
      project_tasks: [{ id: 41, project_id: 31, title: 'قراءة خمس صفحات', repeat_required: 5, repeat_done: 2 }],
      tasks: [{ id: 51, date: '2026-12-19', project_id: 31, src_id: 41, source: 'project', title: 'قراءة خمس صفحات', done: 0 }],
      sessions: [{ id: 61, date: '2026-12-19', mode: 'pomodoro', minutes: 25, project_id: 31 }],
      notes: [{ id: 71, text: 'فكرة التقطتها', created_at: '2026-12-19T12:00:00Z' }],
      posts: [{ id: 81, title: 'مراجعة الكتاب', text: 'أهم ما تعلمته', space: 'تجميع المعرفة', created_at: '2026-12-19T12:30:00Z' }],
      challenges: [{ id: 91, title: 'تحدي القراءة', days: 7, start: '2026-12-15', done_dates: ['2026-12-16'] }],
      journal: { questions: [{ id: 1, type: 'feeling', title: 'كيف شعرت؟' }], entries: [{ date: '2026-12-19', answers: [{ questionId: 1, answer: 'شعرت بالهدوء' }] }] },
      api: {
        feelings: [{ id: 101, date: '2026-12-19', text: 'شعور محفوظ' }],
        decisions: [{ id: 102, date: '2026-12-19', text: 'قرار محفوظ' }],
        experiences: [{ id: 103, created_at: '2026-12-19T13:00:00Z', text: 'تجربة محفوظة', category_name: 'تعلم' }]
      }
    }
  };
  store.restore(legacy);
  const data = JSON.parse(store.exportData());
  assert.equal(store.getValues()[0].name, 'طالب علم');
  assert.equal(store.getGoals()[0].title, 'إكمال المرحلة');
  assert.equal(store.getProjects()[0].name, 'مشروع كتاب');
  assert.equal(data.project_tasks[0].times, 5);
  assert.equal(data.project_tasks[0].done_count, 2);
  assert.equal(store.getSessions(10)[0].minutes, 25);
  assert.equal(store.getCaptures()[0].text, 'فكرة التقطتها');
  assert.ok(store.getJournal().some(x => x.body === 'شعرت بالهدوء'));
  assert.ok(store.getJournal().some(x => x.body === 'شعور محفوظ'));
  assert.ok(store.getJournal().some(x => x.body === 'قرار محفوظ'));
  assert.ok(store.getExperiences().some(x => x.body === 'تجربة محفوظة'));
  assert.ok(data.legacy_import_v1);
  assert.equal(data.migrations.noorLegacyVaultV2ToIntegratedV3, true);
  const roundTrip = store.dump();
  assert.equal(roundTrip.version, 3);
  store.restore(roundTrip);
  const after = JSON.parse(store.exportData());
  assert.equal(after.projects.length, 1);
  assert.equal(after.journal.filter(x => x.body === 'شعور محفوظ').length, 1);
  assert.ok(after.legacy_import_v1);
});


test('project subtasks retain nested structure, ordering, required gates, and reversible repeat progress', async () => {
  const store = await freshStore();
  const project = store.addProject({ name: 'مشروع الخطوات المتدرجة' });
  const definition = store.addProjectTask(project.id, {
    title: 'تنفيذ المهمة المتدرجة',
    days: '0,1,2,3,4,5,6',
    times: 2,
    subtasks_mode: 'sequence',
    subtasks_required: true,
    subtasks: [{
      id: 'root-a', title: 'الخطوة الرئيسية الأولى', required: true, children_mode: 'sequence',
      children: [
        { id: 'child-a', title: 'الخطوة الداخلية الأولى', required: true, children: [
          { id: 'deep-a', title: 'التفصيل المتداخل الأول', required: true },
          { id: 'deep-b', title: 'التفصيل المتداخل الثاني', required: true }
        ] },
        { id: 'child-b', title: 'الخطوة الداخلية الثانية', required: true }
      ]
    }]
  });

  let daily = store.daily();
  let occurrence = daily.tasks.find(item => item.source === 'project' && item.src_id === definition.id);
  assert.ok(occurrence, 'the project task should be scheduled for today');
  assert.throws(() => store.toggleTask(occurrence.id, true), /الخطوات الفرعية المطلوبة/);
  assert.throws(() => store.toggleSubtask(occurrence.id, 'deep-b', true), /الخطوة السابقة/);
  store.toggleSubtask(occurrence.id, 'deep-a', true);
  store.toggleSubtask(occurrence.id, 'deep-b', true);
  assert.throws(() => store.toggleSubtask(occurrence.id, 'child-b', true), /الخطوة السابقة/);
  store.toggleSubtask(occurrence.id, 'child-a', true);
  store.toggleSubtask(occurrence.id, 'child-b', true);
  store.toggleSubtask(occurrence.id, 'root-a', true);
  store.toggleTask(occurrence.id, true);

  let projectTask = store.getProjects().find(item => item.id === project.id).tasks[0];
  assert.equal(projectTask.repeat_done, 1);
  assert.equal(projectTask.completed_at, null, 'the project task still needs its second occurrence');
  assert.equal(projectTask.subtasks[0].children[0].children.length, 2);

  store.toggleTask(occurrence.id, false);
  projectTask = store.getProjects().find(item => item.id === project.id).tasks[0];
  assert.equal(projectTask.repeat_done, 0, 'unchecking the occurrence must decrement its progress');

  daily = store.daily();
  occurrence = daily.tasks.find(item => item.source === 'project' && item.src_id === definition.id);
  store.toggleTask(occurrence.id, true);
  projectTask = store.getProjects().find(item => item.id === project.id).tasks[0];
  assert.equal(projectTask.repeat_done, 1);
});


test('project task creation preserves nested subtasks, repeat target and linked sources', async () => {
  const store = await freshStore();
  const project = store.addProject({ name: 'مشروع حفظ التفاصيل' });
  const definition = store.addProjectTask(project.id, {
    title: 'المهمة ذات الخطوات',
    times: 4,
    subtasks_mode: 'sequence',
    subtasks_required: true,
    subtasks: [{ id: 'root', title: 'الخطوة الأم', children: [
      { id: 'child', title: 'الخطوة الداخلية', required: true }
    ] }],
    sources: [{ title: 'مرجع المهمة', url: 'https://example.com' }]
  });
  const task = store.getProjects().find(item => item.id === project.id).tasks[0];
  assert.equal(task.id, definition.id);
  assert.equal(task.repeat_required, 4);
  assert.equal(task.repeat_done, 0);
  assert.equal(task.subtasks[0].children[0].title, 'الخطوة الداخلية');
  assert.equal(task.subtasks_mode, 'sequence');
  assert.equal(task.subtasks_required, true);
  assert.equal(task.sources[0].title, 'مرجع المهمة');
});

test('marking a repeated project task from its project page records one execution per click', async () => {
  const store = await freshStore();
  const project = store.addProject({ name: 'مشروع التكرار' });
  const definition = store.addProjectTask(project.id, {
    title: 'قراءة صفحات',
    days: '0,1,2,3,4,5,6',
    times: 3
  });
  store.toggleProjectTask(definition.id);
  let task = store.getProjects().find(item => item.id === project.id).tasks[0];
  assert.equal(task.repeat_done, 1);
  assert.equal(task.completed_at, null);
  store.toggleProjectTask(definition.id);
  task = store.getProjects().find(item => item.id === project.id).tasks[0];
  assert.equal(task.repeat_done, 2);
  assert.equal(task.completed_at, null);
  store.toggleProjectTask(definition.id);
  task = store.getProjects().find(item => item.id === project.id).tasks[0];
  assert.equal(task.repeat_done, 3);
  assert.ok(task.completed_at);
  store.toggleProjectTask(definition.id);
  task = store.getProjects().find(item => item.id === project.id).tasks[0];
  assert.equal(task.repeat_done, 2);
  assert.equal(task.completed_at, null);
});

test('weekly and 28-day monthly reviews follow the saved plan day and remain journal records', async () => {
  const store = await freshStore();
  const start = store.todayStr();
  store.setSettings({ plan_start: start });
  assert.equal(store.reviewTypeForDate(store.addDays(start, 6)), 'مراجعة أسبوعية');
  assert.equal(store.reviewTypeForDate(store.addDays(start, 13)), 'مراجعة أسبوعية');
  assert.equal(store.reviewTypeForDate(store.addDays(start, 20)), 'مراجعة أسبوعية');
  const day28 = store.addDays(start, 27);
  assert.equal(store.reviewTypeForDate(day28), 'مراجعة شهرية');
  assert.equal(store.reviewTypeForDate(store.addDays(start, 28)), '');

  store.addJournal({ type: 'مراجعة شهرية', date: day28, body: 'مراجعة الدورة', space: 'وعي ذاتي', period_day: 28 });
  assert.equal(store.hasReviewForDate(day28), true);
  assert.equal(store.getJournal('مراجعة شهرية', 'وعي ذاتي').some(item => item.date === day28 && item.period_day === 28), true);
});


test('restoring a project does not undo an independently archived project task', async () => {
  const store = await freshStore();
  const project = store.addProject({ name: 'مشروع مع مهمة مؤرشفة مستقلاً' });
  const archivedFirst = store.addProjectTask(project.id, { title: 'مهمة أرشفت منفردة', days: '0,1,2,3,4,5,6' });
  const restoredWithProject = store.addProjectTask(project.id, { title: 'مهمة أرشفت مع المشروع', days: '0,1,2,3,4,5,6' });

  store.archiveProjectTask(archivedFirst.id);
  await new Promise(resolve => setTimeout(resolve, 5));
  store.archiveProject(project.id);
  const before = JSON.parse(store.exportData());
  const projectArchiveStamp = before.projects.find(item => item.id === project.id).archived_at;
  const separatelyArchived = before.project_tasks.find(item => item.id === archivedFirst.id);
  const archivedAsPartOfProject = before.project_tasks.find(item => item.id === restoredWithProject.id);
  assert.notEqual(separatelyArchived.archived_at, projectArchiveStamp);
  assert.equal(separatelyArchived.archived_with_project, undefined);
  assert.equal(archivedAsPartOfProject.archived_with_project, project.id);

  store.restoreArchived('مشروع', project.id);
  const after = JSON.parse(store.exportData());
  assert.ok(after.project_tasks.find(item => item.id === archivedFirst.id).archived_at);
  assert.equal(after.project_tasks.find(item => item.id === restoredWithProject.id).archived_at, null);
  assert.equal(after.project_tasks.find(item => item.id === restoredWithProject.id).archived_with_project, undefined);
});

test('reordering study tasks preserves completion on the matching task, not its old row index', async () => {
  const store = await freshStore();
  const project = store.addProject({ name: 'مشروع الدراسة', type: 'دراسة' });
  const subject = store.addStudySubject(project.id, {
    name: 'الفيزياء',
    tasks: 'الرياضيات\nالفيزياء'
  });
  const initial = store.getProjects().find(item => item.id === project.id).study[0].tasks;
  const physics = initial.find(item => item.title === 'الفيزياء');
  const mathematics = initial.find(item => item.title === 'الرياضيات');
  store.toggleStudyTask(project.id, subject.id, physics.id);
  store.updateStudySubject(project.id, subject.id, { tasks: 'الفيزياء\nالرياضيات' });

  const reordered = store.getProjects().find(item => item.id === project.id).study[0].tasks;
  assert.equal(reordered.find(item => item.title === 'الفيزياء').id, physics.id);
  assert.equal(reordered.find(item => item.title === 'الفيزياء').done, true);
  assert.equal(reordered.find(item => item.title === 'الرياضيات').id, mathematics.id);
  assert.equal(reordered.find(item => item.title === 'الرياضيات').done, false);
});

test('focus and break sessions preserve exact seconds and are reported separately', async () => {
  const store = await freshStore();
  const project = store.addProject({ name: 'مشروع وقت دقيق' });
  store.addSession({
    mode: 'countdown', actual_seconds: 95, planned_seconds: 600,
    project_id: project.id, completed: 0
  });
  store.addSession({
    mode: 'short', actual_seconds: 300, planned_seconds: 300,
    project_id: project.id, completed: 1
  });

  const sessions = store.getSessions(10);
  const focus = sessions.find(item => item.mode === 'countdown');
  assert.equal(focus.actual_seconds, 95);
  assert.equal(focus.planned_seconds, 600);
  assert.equal(focus.minutes, 95 / 60);

  const stats = store.stats();
  assert.equal(stats.today.minutes, 1.6);
  assert.equal(stats.today.break_minutes, 5);
  assert.equal(stats.today.sessions, 2);
  assert.equal(stats.today.break_sessions, 1);
  assert.equal(stats.byProject.find(item => item.id === project.id).minutes, 1.6);
});

test('barrier selection skips hosts with no task allowed today and uses the next eligible host', async () => {
  const store = await freshStore();
  const today = store.todayStr();
  const weekday = new Date(today + 'T00:00:00Z').getUTCDay();
  const otherDay = (weekday + 1) % 7;
  store.setSettings({
    rest_day: 7,
    barrier_cycle: 3,
    cycle_start: store.addDays(today, -2),
    barrier_limit: 5
  });
  const first = store.addBarrierHost({ title: 'حاجز لا يسمح اليوم' });
  const second = store.addBarrierHost({ title: 'حاجز يسمح اليوم' });
  store.addBarrierTask(first.id, { title: 'مهمة يوم آخر', days: String(otherDay) });
  store.addBarrierTask(second.id, { title: 'المهمة المسموحة', days: String(weekday) });

  const barrier = store.daily().tasks.find(item => item.source === 'barrier');
  assert.ok(barrier);
  assert.equal(barrier.host_id, second.id);
  assert.match(barrier.title, /المهمة المسموحة/);
  assert.doesNotMatch(barrier.title, /مهمة يوم آخر/);
});

test('barrier does not generate an empty challenge when no barrier task is allowed today', async () => {
  const store = await freshStore();
  const today = store.todayStr();
  const weekday = new Date(today + 'T00:00:00Z').getUTCDay();
  const otherDay = (weekday + 1) % 7;
  store.setSettings({
    rest_day: 7,
    barrier_cycle: 3,
    cycle_start: store.addDays(today, -2),
    barrier_limit: 5
  });
  const host = store.addBarrierHost({ title: 'حاجز غير متاح اليوم' });
  store.addBarrierTask(host.id, { title: 'مهمة مؤجلة ليوم آخر', days: String(otherDay) });
  assert.equal(store.daily().tasks.some(item => item.source === 'barrier'), false);
});


test('time-limited habit projects become automatically complete when their duration ends', async () => {
  const store = await freshStore();
  const today = store.todayStr();
  const habit = store.addProject({
    name: 'عادة محددة المدة',
    type: 'عادة',
    start_date: store.addDays(today, -4),
    duration: 3,
    days: '0,1,2,3,4,5,6'
  });
  const projected = store.getProject(habit.id);
  assert.equal(projected.auto_completed, true);
  assert.ok(projected.completed_at);
  assert.equal(store.daily().tasks.some(task => task.source === 'project_habit' && task.project_id === habit.id), false);
});

test('archiving a quick capture removes it from the inbox and preserves restore access', async () => {
  const store = await freshStore();
  const capture = store.addCapture('فكرة أريد تصنيفها لاحقاً');
  store.archiveCapture(capture.id);
  assert.equal(store.getCaptures().some(item => item.id === capture.id), false);
  assert.ok(store.getArchive().some(item => item.id === capture.id && item.type === 'التقاط'));
  store.restoreArchived('التقاط', capture.id);
  assert.ok(store.getCaptures().some(item => item.id === capture.id));
});



test('an unfinished rest-day item is carried forward instead of duplicated on the next rest day', async () => {
  let current = '2027-01-02T12:00:00';
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [current])); }
    static now() { return new Date(current).getTime(); }
  }

  const store = createStore(ClockDate);
  await store.ready;
  store.setSettings({ rest_day: 6, cycle_start: '2027-01-02', barrier_cycle: 3 });
  const definition = store.addRestTask({ title: 'ترتيب مساحة الراحة' });

  const firstRest = store.daily();
  assert.equal(firstRest.tasks.filter(t => t.source === 'rest' && t.src_id === definition.id).length, 1);

  current = '2027-01-08T12:00:00';
  store.daily();
  current = '2027-01-09T12:00:00';
  const nextRest = store.daily();
  assert.equal(nextRest.tasks.filter(t => t.source === 'rest' && t.src_id === definition.id).length, 1);

  current = '2027-01-10T12:00:00';
  const nextWorkday = store.daily();
  const visible = nextWorkday.tasks.filter(t => t.source === 'rest' && t.src_id === definition.id);
  assert.equal(visible.length, 1);
  assert.equal(visible[0].date, '2027-01-10');

  const stored = JSON.parse(store.exportData()).tasks.filter(
    t => t.source === 'rest' && t.src_id === definition.id && !t.archived_at
  );
  assert.equal(stored.length, 1);
});

test('malformed restore is rejected without replacing the current working data', async () => {
  const store = await freshStore();
  store.addTask({ title: 'بيانات حالية يجب أن تبقى' });
  const before = JSON.stringify(store.dump().data);
  const malformed = store.dump();
  malformed.data.tasks = { not: 'an array' };

  assert.throws(() => store.restore(malformed), /نوع مجموعة البيانات غير صالح/);
  assert.equal(JSON.stringify(store.dump().data), before);
});

test('malformed import rows and nested task steps are rejected atomically', async () => {
  const store = await freshStore();
  store.addTask({ title: 'لا تستبدل هذه المهمة' });
  const before = JSON.stringify(store.dump().data);
  const invalidRows = store.dump();
  invalidRows.data.tasks = [null];
  assert.throws(() => store.importData(invalidRows), /سجل غير صالح/);
  assert.equal(JSON.stringify(store.dump().data), before);

  const invalidNested = store.dump();
  invalidNested.data.tasks[0].subs = { broken: true };
  assert.throws(() => store.restore(invalidNested), /الخطوات الفرعية/);
  assert.equal(JSON.stringify(store.dump().data), before);
});

test('importing a modern Noor backup schedules the encrypted cloud persistence hook', async () => {
  let persistCalls = 0;
  const store = createStore(Date, null, {
    cloudMode: true,
    persistHook() { persistCalls++; }
  });
  await store.ready;
  const backup = store.dump();
  backup.data.settings.plan_start = store.addDays(store.todayStr(), -30);

  store.importData(backup);
  assert.equal(persistCalls, 1);
  assert.equal(store.getSettings().plan_start, backup.data.settings.plan_start);
});

test('adding a task to a completed project reopens it and makes the new task eligible', async () => {
  const store = await freshStore();
  const project = store.addProject({ name: 'مشروع قابل للتمديد' });
  const first = store.addProjectTask(project.id, { title: 'المهمة الأولى', days: '0,1,2,3,4,5,6' });
  const firstOccurrence = store.daily().tasks.find(item => item.source === 'project' && item.src_id === first.id);
  assert.ok(firstOccurrence);
  store.toggleProjectTask(first.id);
  assert.ok(store.getProject(project.id).completed_at);

  const second = store.addProjectTask(project.id, { title: 'المهمة المضافة لاحقاً', days: '0,1,2,3,4,5,6' });
  assert.equal(store.getProject(project.id).completed_at, null);
  assert.ok(store.daily().tasks.some(item => item.source === 'project' && item.src_id === second.id));
});

test('raising a completed project task repeat target reopens its parent project', async () => {
  const store = await freshStore();
  const project = store.addProject({ name: 'مشروع التكرار' });
  const task = store.addProjectTask(project.id, { title: 'تنفيذ مرتين', days: '0,1,2,3,4,5,6', times: 1 });
  const occurrence = store.daily().tasks.find(item => item.source === 'project' && item.src_id === task.id);
  assert.ok(occurrence);
  store.toggleProjectTask(task.id);
  assert.ok(store.getProject(project.id).completed_at);

  store.updateProjectTask(task.id, { times: 2 });
  assert.equal(store.getProject(project.id).completed_at, null);
});

test('project and barrier task definitions cannot be attached to missing or archived parents', async () => {
  const store = await freshStore();
  assert.throws(() => store.addProjectTask('missing-project', { title: 'مهمة يتيمة' }), /المشروع غير موجود/);
  assert.throws(() => store.addBarrierTask('missing-host', { title: 'مهمة حاجز يتيمة' }), /الحاجز غير موجود/);

  const project = store.addProject({ name: 'مشروع مؤرشف' });
  store.archiveProject(project.id);
  assert.throws(() => store.addProjectTask(project.id, { title: 'مهمة داخل مشروع مؤرشف' }), /المشروع غير موجود/);
});

test('task, journal and project date inputs reject impossible calendar dates', async () => {
  const store = await freshStore();
  const task = store.addTask({ title: 'مهمة بتاريخ صالح' });
  const originalDate = task.date;
  assert.throws(() => store.addTask({ title: 'مهمة بتاريخ مستحيل', date: '2027-02-30' }), /تاريخ المهمة غير صالح/);
  assert.throws(() => store.updateTask(task.id, { title: 'عنوان لا يجب أن يُحفظ', date: '2027-02-30' }), /تاريخ المهمة غير صالح/);
  const unchanged = store.dump().data.tasks.find(item => item.id === task.id);
  assert.equal(unchanged.date, originalDate);
  assert.equal(unchanged.title, 'مهمة بتاريخ صالح');

  assert.throws(() => store.addJournal({ body: 'تدوينة بتاريخ مستحيل', date: '2027-02-30' }), /تاريخ التدوينة غير صالح/);
  assert.throws(() => store.addProject({ name: 'مشروع بتاريخ مستحيل', start_date: '2027-02-30' }), /تاريخ بداية المشروع غير صالح/);
});

test('a malformed newer server snapshot cannot replace valid local data', async () => {
  const local = {
    version: 3,
    settings: { plan_start: '2026-01-01' },
    tasks: [{ id: 'local-safe-task', title: 'المهمة المحلية السليمة', date: '2026-01-02', source: 'manual', done: 0 }],
    updated_at: '2026-01-02T00:00:00.000Z'
  };
  const fetch = async url => {
    if (url === '/api/sync/info') {
      return { ok: true, status: 200, json: async () => ({ exists: true }) };
    }
    if (url === '/api/sync') {
      return {
        ok: true, status: 200,
        json: async () => ({
          app: 'noor', version: 3, exported_at: '2099-01-01T00:00:00.000Z',
          data: { settings: { plan_start: '2099-01-01' }, tasks: { damaged: true }, updated_at: '2099-01-01T00:00:00.000Z' }
        })
      };
    }
    throw new Error('Unexpected request: ' + url);
  };

  const store = createStore(Date, local, { location: { protocol: 'http:' }, fetch });
  await store.ready;
  const saved = store.dump().data;
  assert.ok(Array.isArray(saved.tasks));
  assert.equal(saved.tasks.length, 1);
  assert.equal(saved.tasks[0].id, 'local-safe-task');
  assert.equal(saved.settings.plan_start, '2026-01-01');
});

test('linked goals, projects, experiences and desires reject missing or archived parent records', async () => {
  const store = await freshStore();
  const value = store.addValue({ name: 'قيمة مرتبطة' });
  const goal = store.addGoal({ title: 'هدف صالح', value_id: value.id });
  const project = store.addProject({ name: 'مشروع صالح', goal_id: goal.id });
  assert.equal(store.getProject(project.id).goal_id, goal.id);

  const archivedValue = store.addValue({ name: 'قيمة مؤرشفة' });
  store.archiveValue(archivedValue.id);
  assert.throws(() => store.addGoal({ title: 'هدف بلا قيمة صالحة', value_id: archivedValue.id }), /القيمة المرتبطة/);
  assert.throws(() => store.addProject({ name: 'مشروع بلا هدف صالح', goal_id: 'missing-goal' }), /الهدف المرتبط بالمشروع/);
  assert.throws(() => store.addExperience({ title: 'تجربة بلا هدف صالح', goal_id: 'missing-goal' }), /الهدف المرتبط بالتجربة/);

  const task = store.addTask({ title: 'مهمة للتحدي' });
  const challenge = store.addChallenge({ title: 'تحدٍ صحيح', task_id: task.id, start: '2027-01-01', days: 7 });
  const desire = store.addDesire({ text: 'رغبة مرتبطة', challenge_id: challenge.id });
  assert.equal(desire.challenge_id, challenge.id);
  assert.throws(() => store.addDesire({ text: 'رغبة يتيمة', challenge_id: 'missing-challenge' }), /التحدي المرتبط بالرغبة/);
  assert.throws(() => store.addChallenge({ title: 'تحدٍ بمهمة مفقودة', task_id: 'missing-task' }), /المهمة المرتبطة بالتحدي/);
});

test('challenge dates and durations are validated before an existing challenge is changed', async () => {
  const store = await freshStore();
  const task = store.addTask({ title: 'مهمة مرتبطة' });
  const challenge = store.addChallenge({ title: 'تحدٍ قائم', task_id: task.id, start: '2027-01-01', days: 7 });
  assert.equal(challenge.end, '2027-01-07');

  assert.throws(() => store.addChallenge({ title: 'تاريخ غير صالح', start: '2027-02-30', days: 7 }), /تاريخ بداية التحدي/);
  assert.throws(() => store.addChallenge({ title: 'مدة غير صحيحة', days: 1.5 }), /مدة التحدي/);
  assert.throws(() => store.updateChallenge(challenge.id, { title: 'عنوان يجب ألا يحفظ', days: 0 }), /مدة التحدي/);

  const unchanged = store.getChallenges().find(item => item.id === challenge.id);
  assert.equal(unchanged.title, 'تحدٍ قائم');
  assert.equal(unchanged.days, 7);
  assert.equal(unchanged.end, '2027-01-07');
});

test('archived generated daily occurrences stay hidden for that date and regenerate only on the next eligible date', async () => {
  let current = '2027-01-01T12:00:00';
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [current])); }
    static now() { return new Date(current).getTime(); }
  }

  const workdayStore = createStore(ClockDate);
  await workdayStore.ready;
  workdayStore.setSettings({ rest_day: 0 });
  const project = workdayStore.addProject({ name: 'مشروع أرشفة اليوم', days: '0,1,2,3,4,5,6' });
  const definition = workdayStore.addProjectTask(project.id, { title: 'مهمة تتكرر يومياً', days: '0,1,2,3,4,5,6' });
  const first = workdayStore.daily().tasks.find(item => item.source === 'project' && item.src_id === definition.id);
  assert.ok(first);
  const journalFirst = workdayStore.daily().tasks.find(item => item.source === 'journal');
  assert.ok(journalFirst);

  workdayStore.archiveTask(first.id);
  workdayStore.archiveTask(journalFirst.id);
  const sameDay = workdayStore.daily().tasks;
  assert.equal(sameDay.some(item => item.source === 'project' && item.src_id === definition.id), false);
  assert.equal(sameDay.some(item => item.source === 'journal'), false);

  current = '2027-01-02T12:00:00';
  const nextDay = workdayStore.daily().tasks;
  assert.equal(nextDay.filter(item => item.source === 'project' && item.src_id === definition.id).length, 1);
  assert.equal(nextDay.filter(item => item.source === 'journal').length, 1);

  current = '2027-01-02T12:00:00';
  const restStore = createStore(ClockDate);
  await restStore.ready;
  restStore.setSettings({ rest_day: 6 });
  const restDefinition = restStore.addRestTask({ title: 'مهمة عطلة مؤرشفة' });
  const restFirst = restStore.daily().tasks.find(item => item.source === 'rest' && item.src_id === restDefinition.id);
  assert.ok(restFirst);
  restStore.archiveTask(restFirst.id);
  assert.equal(restStore.daily().tasks.some(item => item.source === 'rest' && item.src_id === restDefinition.id), false);

  current = '2027-01-09T12:00:00';
  assert.equal(restStore.daily().tasks.filter(item => item.source === 'rest' && item.src_id === restDefinition.id).length, 1);
});

test('library project links reject archived or missing projects without partially editing the source', async () => {
  const store = await freshStore();
  const project = store.addProject({ name: 'مشروع المكتبة النشط' });
  const archivedProject = store.addProject({ name: 'مشروع المكتبة المؤرشف' });
  store.archiveProject(archivedProject.id);

  assert.throws(() => store.addLibrary({ title: 'مصدر برابط مفقود', project_ids: ['missing-project'] }), /المشروع المرتبط بالمصدر/);
  assert.throws(() => store.addLibrary({ title: 'مصدر برابط مؤرشف', project_ids: [archivedProject.id] }), /المشروع المرتبط بالمصدر/);

  const library = store.addLibrary({ title: 'مرجع صالح', project_ids: [project.id, project.id] });
  assert.deepEqual(library.project_ids, [project.id]);
  assert.ok(store.getProject(project.id).library.some(item => item.id === library.id));

  assert.throws(() => store.updateLibrary(library.id, { title: 'عنوان لا يجب أن يحفظ', project_ids: ['missing-project'] }), /المشروع المرتبط بالمصدر/);
  const unchanged = store.getLibrary().find(item => item.id === library.id);
  assert.equal(unchanged.title, 'مرجع صالح');
  assert.deepEqual(unchanged.project_ids, [project.id]);
  assert.throws(() => store.linkLibraryToProject(archivedProject.id, library.id), /المشروع أو المصدر غير موجود أو مؤرشف/);
});

test('project task repetition targets must be whole positive counts and updates must be atomic', async () => {
  const store = await freshStore();
  const project = store.addProject({ name: 'مشروع التكرار المنضبط' });
  assert.throws(() => store.addProjectTask(project.id, { title: 'عدد كسري', times: 1.5 }), /عدد مرات التنفيذ/);
  assert.throws(() => store.addProjectTask(project.id, { title: 'عدد صفري', times: 0 }), /عدد مرات التنفيذ/);
  const task = store.addProjectTask(project.id, { title: 'تنفيذ صحيح', times: 2 });
  assert.equal(task.times, 2);
  assert.throws(() => store.updateProjectTask(task.id, { title: 'عنوان جزئي لا يحفظ', times: 1.5 }), /عدد مرات التنفيذ/);
  const unchanged = store.getProjects().find(item => item.id === project.id).tasks.find(item => item.id === task.id);
  assert.equal(unchanged.title, 'تنفيذ صحيح');
  assert.equal(unchanged.times, 2);
});

test('desire target percentages reject blank, fractional and out-of-range values', async () => {
  const store = await freshStore();
  assert.throws(() => store.addDesire({ text: 'نسبة فارغة', target_pct: '' }), /النسبة المستهدفة/);
  assert.throws(() => store.addDesire({ text: 'نسبة كسرية', target_pct: 80.5 }), /النسبة المستهدفة/);
  assert.throws(() => store.addDesire({ text: 'نسبة أكبر من الحد', target_pct: 101 }), /النسبة المستهدفة/);
  assert.throws(() => store.addDesire({ text: 'تاريخ أسبوع غير صالح', week_start: '2027-02-30' }), /تاريخ بداية أسبوع الرغبة/);
  const valid = store.addDesire({ text: 'رغبة صحيحة', target_pct: 80 });
  assert.equal(valid.target_pct, 80);
  assert.equal(store.getDesires().find(item => item.id === valid.id).target_pct, 80);
});

test('local storage failures are surfaced and clear after persistence recovers', async () => {
  let failWrites = true;
  const values = new Map();
  const localStorage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) {
      if (failWrites) throw new Error('quota exceeded');
      values.set(key, String(value));
    }
  };
  const store = createStore(Date, null, { localStorage });
  await store.ready;
  store.addTask({ title: 'مهمة أثناء امتلاء التخزين' });
  assert.equal(store.sync.status().local_ok, false);
  assert.match(store.sync.status().local_error, /quota exceeded/);

  failWrites = false;
  store.addTask({ title: 'مهمة بعد استعادة التخزين' });
  assert.equal(store.sync.status().local_ok, true);
  assert.equal(store.sync.status().local_error, '');
  assert.ok(JSON.parse(values.get('noor_integrated_v1')).tasks.some(item => item.title === 'مهمة بعد استعادة التخزين'));
});

test('archiving a linked challenge releases its reward condition and restoring it restores the link', async () => {
  const store = await freshStore();
  const task = store.addTask({ title: 'مهمة التحدي' });
  const challenge = store.addChallenge({ title: 'تحدٍ مشروط', task_id: task.id, days: 7 });
  const desire = store.addDesire({ text: 'مكافأة مرتبطة', target_pct: 80, challenge_id: challenge.id });

  const before = store.getDesires().find(item => item.id === desire.id);
  assert.equal(before.challenge_id, challenge.id);
  assert.equal(before.challenge_done, false);

  store.archiveChallenge(challenge.id);
  const whileArchived = store.getDesires().find(item => item.id === desire.id);
  assert.equal(whileArchived.challenge_id, null);
  assert.equal(whileArchived.challenge_title, '');

  store.restoreArchived('تحدٍ', challenge.id);
  const afterRestore = store.getDesires().find(item => item.id === desire.id);
  assert.equal(afterRestore.challenge_id, challenge.id);
  assert.equal(afterRestore.challenge_title, 'تحدٍ مشروط');
  assert.equal(afterRestore.challenge_done, false);
});

test('settings validation rejects impossible values atomically before changing any preference', async () => {
  const store = await freshStore();
  const before = store.getSettings();
  assert.throws(() => store.setSettings({ focus_min: 40, rest_day: 8 }), /rest_day/);
  assert.deepEqual(store.getSettings(), before);

  assert.throws(() => store.setSettings({ daily_threshold: 101 }), /daily_threshold/);
  assert.throws(() => store.setSettings({ reward_threshold: -1 }), /reward_threshold/);
  assert.throws(() => store.setSettings({ barrier_cycle: 1 }), /barrier_cycle/);
  assert.throws(() => store.setSettings({ cycles_per_long: 2.5 }), /cycles_per_long/);
  assert.throws(() => store.setSettings({ parallel_projects: 2 }), /parallel_projects/);
  assert.throws(() => store.setSettings({ cycle_start: '2027-02-30' }), /تاريخ بداية دورة كسر الحدود/);
  assert.equal(store.getSettings().focus_min, before.focus_min);
  assert.equal(store.getSettings().rest_day, before.rest_day);
});

test('settings accept valid form strings and normalize their stored types', async () => {
  const store = await freshStore();
  store.setSettings({
    daily_threshold: '65',
    rest_day: '5',
    barrier_cycle: '4',
    parallel_projects: '1',
    cycle_start: '2027-01-03'
  });
  const settings = store.getSettings();
  assert.equal(settings.daily_threshold, 65);
  assert.equal(settings.rest_day, 5);
  store.setSetting('rest_day', '7');
  assert.equal(store.getSettings().rest_day, 7);
  assert.equal(store.daily().is_rest, false);
  assert.equal(settings.barrier_cycle, 4);
  assert.equal(settings.parallel_projects, 1);
  assert.equal(settings.cycle_start, '2027-01-03');
});

test('restoring an archived unfinished project task reopens a project that became complete', async () => {
  const store = await freshStore();
  const project = store.addProject({ name: 'مشروع استعادة المهمة' });
  const first = store.addProjectTask(project.id, { title: 'مهمة مكتملة', days: '0,1,2,3,4,5,6' });
  const second = store.addProjectTask(project.id, { title: 'مهمة غير مكتملة', days: '0,1,2,3,4,5,6' });
  store.toggleProjectTask(first.id);
  assert.equal(store.getProject(project.id).completed_at, null);

  store.archiveProjectTask(second.id);
  assert.ok(store.getProject(project.id).completed_at);

  const restored = store.restoreArchived('مهمة مشروع', second.id);
  assert.equal(store.getProject(project.id).completed_at, null);
  assert.equal(restored.archived_at, null);
  assert.ok(store.daily().tasks.some(item => item.source === 'project' && item.src_id === second.id));
});

test('an empty habit day selection means every day and daily generation remains idempotent', async () => {
  const instant = new Date('2027-01-04T12:00:00.000Z').getTime();
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [instant])); }
    static now() { return instant; }
  }
  const store = createStore(FixedDate);
  await store.ready;
  store.setSettings({ rest_day: 7 });
  const habit = store.addHabit({ title: 'عادة يومية بلا تحديد أيام' });
  const first = store.daily();
  assert.equal(first.habits.filter(item => item.habit_id === habit.id).length, 1);
  const second = store.daily();
  assert.equal(second.habits.filter(item => item.habit_id === habit.id).length, 1);
  assert.equal(store.dump().data.habit_occ.filter(item => item.habit_id === habit.id).length, 1);
});

test('weekday inputs are normalized strictly and rejected atomically when malformed', async () => {
  const store = await freshStore();
  const habit = store.addHabit({ title: 'عادة بأيام متكررة', days: '5,2,2' });
  assert.equal(habit.days, '2,5');
  assert.throws(() => store.addHabit({ title: 'يوم غير صالح', days: '2abc' }), /أرقاماً من 0 إلى 6/);
  assert.throws(() => store.updateHabit(habit.id, { title: 'عنوان جزئي', days: '7' }), /أرقاماً من 0 إلى 6/);
  const unchanged = store.getHabits().find(item => item.id === habit.id);
  assert.equal(unchanged.title, 'عادة بأيام متكررة');
  assert.equal(unchanged.days, '2,5');

  const project = store.addProject({ name: 'مشروع الأيام' });
  assert.throws(() => store.addProjectTask(project.id, { title: 'مهمة يوم خطأ', days: '1,9' }), /أرقاماً من 0 إلى 6/);
  const host = store.addBarrierHost({ title: 'حاجز الأيام' });
  assert.throws(() => store.addBarrierTask(host.id, { title: 'مهمة حاجز يوم خطأ', days: '-1' }), /أرقاماً من 0 إلى 6/);
});

test('archived habits disappear from today and return without duplicate occurrences when restored', async () => {
  const instant = new Date('2027-01-04T12:00:00.000Z').getTime();
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [instant])); }
    static now() { return instant; }
  }
  const store = createStore(FixedDate);
  await store.ready;
  store.setSettings({ rest_day: 7 });
  const habit = store.addHabit({ title: 'عادة تظهر اليوم' });
  const first = store.daily().habits.find(item => item.habit_id === habit.id);
  assert.ok(first);

  store.archiveHabit(habit.id);
  assert.equal(store.daily().habits.some(item => item.habit_id === habit.id), false);
  store.restoreArchived('عادة', habit.id);

  const restored = store.daily().habits.filter(item => item.habit_id === habit.id);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].id, first.id);
});

test('archiving and restoring a rest-task definition hides and restores only its current-day occurrence', async () => {
  const instant = new Date('2027-01-04T12:00:00.000Z').getTime();
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [instant])); }
    static now() { return instant; }
  }
  const store = createStore(FixedDate);
  await store.ready;
  store.setSettings({ rest_day: 1 });
  const definition = store.addRestTask({ title: 'مهمة عطلة قابلة للاستعادة' });
  const first = store.daily().tasks.find(item => item.source === 'rest' && item.src_id === definition.id);
  assert.ok(first);

  store.archiveRestTask(definition.id);
  assert.equal(store.daily().tasks.some(item => item.source === 'rest' && item.src_id === definition.id), false);
  store.restoreArchived('مهمة عطلة', definition.id);
  const restored = store.daily().tasks.filter(item => item.source === 'rest' && item.src_id === definition.id);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].id, first.id);
});

test('restoring a project restores the occurrences archived by that project without duplicates', async () => {
  const store = await freshStore();
  store.setSetting('rest_day', 7);
  const project = store.addProject({ name: 'مشروع استعادة كل عناصره' });
  const definition = store.addProjectTask(project.id, { title: 'مهمة اليوم', days: '0,1,2,3,4,5,6' });
  const first = store.daily().tasks.find(item => item.source === 'project' && item.src_id === definition.id);
  assert.ok(first);

  store.archiveProject(project.id);
  assert.equal(store.daily().tasks.some(item => item.source === 'project' && item.src_id === definition.id), false);
  store.restoreArchived('مشروع', project.id);

  const restored = store.daily().tasks.filter(item => item.source === 'project' && item.src_id === definition.id);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].id, first.id);
});

test('archiving a daily journal entry reopens the journal task until an active entry exists', async () => {
  const store = await freshStore();
  const entry = store.addJournal({ body: 'سجل اليوم' });
  const first = store.daily().tasks.find(item => item.source === 'journal');
  assert.ok(first && first.done);

  store.archiveJournal(entry.id);
  const afterArchive = store.daily().tasks.find(item => item.source === 'journal');
  assert.ok(afterArchive);
  assert.equal(afterArchive.done, false);

  store.restoreArchived('تدوينة', entry.id);
  assert.equal(store.daily().tasks.find(item => item.source === 'journal').done, true);
  store.archiveJournal(entry.id);
  assert.equal(store.daily().tasks.find(item => item.source === 'journal').done, false);

  const second = store.addJournal({ body: 'سجل اليوم بعد التعديل' });
  const afterNewEntry = store.daily().tasks.find(item => item.source === 'journal');
  assert.equal(afterNewEntry.done, true);
  store.deleteJournal(second.id);
  assert.equal(store.daily().tasks.find(item => item.source === 'journal').done, false);
});

test('project duration, schedule flow and project-task modes are strictly validated and atomic', async () => {
  const store = await freshStore();
  assert.throws(() => store.addProject({ name: 'مدة سالبة', duration: -1 }), /مدة المشروع/);
  assert.throws(() => store.addProject({ name: 'مدة كسرية', duration: 1.5 }), /مدة المشروع/);
  assert.throws(() => store.addProject({ name: 'ترتيب مجهول', flow: 'random' }), /طريقة ترتيب المشروع/);
  assert.throws(() => store.addProject({ name: 'عادة بلا مدة', type: 'عادة', days: '0,1' }), /مدة مشروع العادة/);
  assert.throws(() => store.addProject({ name: 'عادة بلا أيام', type: 'عادة', duration: 7 }), /حدد أيام ظهور العادة/);

  const project = store.addProject({ name: 'مشروع صالح', duration: 0, flow: 'sequence' });
  assert.throws(() => store.updateProject(project.id, { name: 'اسم يجب ألا يحفظ', duration: 1.25 }), /مدة المشروع/);
  assert.throws(() => store.updateProject(project.id, { name: 'اسم يجب ألا يحفظ', flow: 'unknown' }), /طريقة ترتيب المشروع/);
  assert.equal(store.getProject(project.id).name, 'مشروع صالح');

  assert.throws(() => store.addProjectTask(project.id, { title: 'ترتيب غير معروف', mode: 'fast' }), /طريقة ترتيب المهمة/);
  assert.throws(() => store.addProjectTask(project.id, { title: 'خطوات غير معروفة', subtasks_mode: 'fast' }), /طريقة ترتيب الخطوات الفرعية/);
  const task = store.addProjectTask(project.id, { title: 'مهمة سليمة', days: '0,1,2,3,4,5,6' });
  assert.throws(() => store.updateProjectTask(task.id, { title: 'اسم جزئي لا يحفظ', mode: 'fast' }), /طريقة ترتيب المهمة/);
  const unchanged = store.getProject(project.id).tasks.find(item => item.id === task.id);
  assert.equal(unchanged.title, 'مهمة سليمة');
  assert.equal(unchanged.mode, 'sequence');
});

test('manual task subtask mode rejects unknown values without partial edits', async () => {
  const store = await freshStore();
  const task = store.addTask({ title: 'مهمة بخطوات' });
  assert.throws(() => store.updateTask(task.id, { title: 'عنوان لا يحفظ', subs_mode: 'random' }), /طريقة ترتيب الخطوات الفرعية/);
  assert.equal(store.dump().data.tasks.find(item => item.id === task.id).title, 'مهمة بخطوات');
  assert.throws(() => store.addTask({ title: 'مهمة بنمط مجهول', subs_mode: 'random' }), /طريقة ترتيب الخطوات الفرعية/);
});

test('project and library source links remain reciprocal and reject invalid updates atomically', async () => {
  const store = await freshStore();
  const library = store.addLibrary({ title: 'مرجع للمشروع' });
  const project = store.addProject({ name: 'مشروع مرتبط بالمكتبة', library_ids: [library.id, library.id] });
  assert.equal(JSON.stringify(project.library_ids), JSON.stringify([library.id]));
  assert.equal(JSON.stringify(store.getLibrary().find(item => item.id === library.id).project_ids), JSON.stringify([project.id]));
  assert.equal(store.getProject(project.id).library.length, 1);

  const archivedLibrary = store.addLibrary({ title: 'مصدر مؤرشف' });
  store.archiveLibrary(archivedLibrary.id);
  assert.throws(() => store.updateProject(project.id, {
    name: 'اسم لا يجب أن يحفظ',
    library_ids: [archivedLibrary.id]
  }), /المصدر المرتبط بالمشروع/);
  assert.equal(store.getProject(project.id).name, 'مشروع مرتبط بالمكتبة');
  assert.equal(JSON.stringify(store.getProject(project.id).library.map(item => item.id)), JSON.stringify([library.id]));

  store.updateProject(project.id, { library_ids: [] });
  assert.equal(store.getProject(project.id).library.length, 0);
  assert.equal(store.getLibrary().find(item => item.id === library.id).project_ids.length, 0);
});

test('goal updates reject blank titles, unsupported schedules and invalid week fields atomically', async () => {
  const store = await freshStore();
  const goal = store.addGoal({ title: 'هدف ثابت', schedule_mode: 'duration', duration_days: 14 });
  assert.throws(() => store.updateGoal(goal.id, { title: '   ' }), /عنوان الهدف/);
  assert.throws(() => store.updateGoal(goal.id, { title: 'عنوان لا يحفظ', schedule_mode: 'automatic' }), /طريقة توزيع الهدف/);
  assert.throws(() => store.updateGoal(goal.id, { title: 'عنوان لا يحفظ', week: 0 }), /مدة الهدف/);
  assert.throws(() => store.updateGoal(goal.id, { title: 'عنوان لا يحفظ', weeks: 1.5 }), /مدة الهدف/);
  const unchanged = store.getGoals().find(item => item.id === goal.id);
  assert.equal(unchanged.title, 'هدف ثابت');
  assert.equal(unchanged.schedule_mode, 'duration');
  assert.equal(unchanged.duration_days, 14);
});

test('archived challenges cannot be changed or toggled and invalid updates are atomic', async () => {
  const store = await freshStore();
  const task = store.addTask({ title: 'مهمة ترتبط بالتحدي' });
  const challenge = store.addChallenge({ title: 'تحدٍ صالح', task_id: task.id, days: 5 });
  assert.throws(() => store.updateChallenge(challenge.id, { title: '   ' }), /عنوان التحدي/);
  assert.equal(store.getChallenges().find(item => item.id === challenge.id).title, 'تحدٍ صالح');
  store.archiveChallenge(challenge.id);
  assert.throws(() => store.toggleChallenge(challenge.id, true), /التحدي غير موجود أو مؤرشف/);
  assert.throws(() => store.updateChallenge(challenge.id, { title: 'تعديل' }), /التحدي غير موجود/);
  assert.throws(() => store.archiveChallenge(challenge.id), /التحدي غير موجود أو مؤرشف/);
});

test('sessions reject invalid dates, modes, durations and missing references before creating records', async () => {
  const store = await freshStore();
  assert.throws(() => store.addSession({ date: '2027-02-30', mode: 'pomodoro', actual_seconds: 60 }), /تاريخ الجلسة/);
  assert.throws(() => store.addSession({ mode: 'unknown', actual_seconds: 60 }), /نوع الجلسة/);
  assert.throws(() => store.addSession({ mode: 'pomodoro', actual_seconds: -1 }), /مدة الجلسة الفعلية/);
  assert.throws(() => store.addSession({ mode: 'pomodoro', actual_seconds: 60, planned_seconds: 'bad' }), /مدة الجلسة المخططة/);
  assert.throws(() => store.addSession({ mode: 'pomodoro', actual_seconds: 60, project_id: 'missing-project' }), /المشروع المرتبط بالجلسة/);
  assert.throws(() => store.addSession({ mode: 'pomodoro', actual_seconds: 60, task_id: 'missing-task' }), /المهمة المرتبطة بالجلسة/);
  assert.equal(store.getSessions(100).length, 0);

  const task = store.addTask({ title: 'مهمة الجلسة' });
  const session = store.addSession({ date: store.todayStr(), mode: 'countdown', actual_seconds: 95, task_id: task.id, completed: false });
  assert.equal(session.actual_seconds, 95);
  assert.equal(session.planned_seconds, 95);
  assert.equal(session.completed, 0);
  assert.equal(store.getSessions(10)[0].task_id, task.id);
});

test('restore and import validate persisted settings with the same limits as the settings screen', async () => {
  const store = await freshStore();
  const original = store.dump();
  const task = store.addTask({ title: 'حماية البيانات عند استيراد إعداد تالف' });
  const invalid = store.dump();
  invalid.data.settings.rest_day = 98;
  assert.throws(() => store.restore(invalid), /قيمة الإعداد rest_day/);
  assert.equal(store.daily().tasks.some(item => item.id === task.id), true);

  const invalidThreshold = store.dump();
  invalidThreshold.data.settings.daily_threshold = -1;
  assert.throws(() => store.importData(invalidThreshold), /قيمة الإعداد daily_threshold/);
  assert.equal(store.daily().tasks.some(item => item.id === task.id), true);

  const validStringSettings = store.dump();
  validStringSettings.data.settings.rest_day = '7';
  validStringSettings.data.settings.daily_threshold = '65';
  store.restore(validStringSettings);
  assert.equal(store.getSettings().rest_day, 7);
  assert.equal(store.getSettings().daily_threshold, 65);

  const legacyMissingDate = store.dump();
  delete legacyMissingDate.data.settings.cycle_start;
  delete legacyMissingDate.data.settings.plan_start;
  assert.doesNotThrow(() => store.restore(legacyMissingDate));
  assert.ok(store.getSettings().plan_start);
  assert.ok(store.getSettings().cycle_start);
});

test('archiving a habit removes it from the same-day denominator but preserves earlier history', async () => {
  let instant = new Date('2027-01-04T12:00:00.000Z').getTime();
  class MovingDate extends Date {
    constructor(...args) { super(...(args.length ? args : [instant])); }
    static now() { return instant; }
  }
  const store = createStore(MovingDate);
  await store.ready;
  store.setSettings({ rest_day: 7 });
  const habit = store.addHabit({ title: 'عادة تحفظ سجلها التاريخي' });
  const occurrence = store.daily().habits.find(item => item.habit_id === habit.id);
  assert.ok(occurrence);
  store.toggleHabit(occurrence.id, true);
  const beforeArchive = store.stats().today;
  assert.equal(beforeArchive.total, 2); // The habit and the daily journal task.
  assert.equal(beforeArchive.done, 1);

  instant = new Date('2027-01-05T12:00:00.000Z').getTime();
  store.archiveHabit(habit.id);
  assert.throws(() => store.toggleHabit(occurrence.id, false), /العادة غير موجودة أو مؤرشفة/);
  store.daily();
  const afterArchive = store.stats();
  const priorDay = afterArchive.week.find(item => item.date === '2027-01-04');
  assert.ok(priorDay);
  assert.equal(priorDay.total, beforeArchive.total);
  assert.equal(priorDay.done, beforeArchive.done);
  assert.equal(afterArchive.today.total, 1); // Only the daily journal task remains.
});

test('study subjects validate duration and source links atomically and ignore archived projects', async () => {
  const store = await freshStore();
  const library = store.addLibrary({ title: 'مرجع فيزياء' });
  const archivedLibrary = store.addLibrary({ title: 'مرجع قديم' });
  store.archiveLibrary(archivedLibrary.id);
  const project = store.addProject({ name: 'خطة دراسة', type: 'دراسة' });

  assert.throws(() => store.addStudySubject(project.id, {
    name: 'مادة غير صالحة', duration: -1, library_ids: [library.id]
  }), /مدة المشروع/);
  assert.throws(() => store.addStudySubject(project.id, {
    name: 'مادة بمصدر غير موجود', library_ids: ['missing-library']
  }), /المصدر المرتبط بالمشروع/);
  assert.throws(() => store.addStudySubject(project.id, {
    name: 'مادة بمصدر مؤرشف', library_ids: [archivedLibrary.id]
  }), /المصدر المرتبط بالمشروع/);

  const subject = store.addStudySubject(project.id, {
    name: 'الفيزياء', duration: 0, tasks: 'الدرس الأول', library_ids: [library.id, library.id]
  });
  assert.throws(() => store.updateProject(project.id, { type: 'عام' }), /لا يمكن تغيير نوع مشروع يحتوي مواد دراسية/);
  assert.equal(store.getProject(project.id).type, 'دراسة');
  const originalTask = subject.tasks[0];
  assert.equal(subject.library_ids.length, 1);
  assert.equal(subject.library_ids[0], library.id);

  assert.throws(() => store.updateStudySubject(project.id, subject.id, {
    name: 'اسم جزئي لا يحفظ', duration: 1.5
  }), /مدة المشروع/);
  assert.throws(() => store.updateStudySubject(project.id, subject.id, {
    name: 'اسم جزئي لا يحفظ', library_ids: [archivedLibrary.id]
  }), /المصدر المرتبط بالمشروع/);
  const unchanged = store.getProject(project.id).study[0];
  assert.equal(unchanged.name, 'الفيزياء');
  assert.equal(unchanged.duration, 0);
  assert.equal(unchanged.tasks[0].id, originalTask.id);

  store.toggleStudyTask(project.id, subject.id, originalTask.id);
  assert.equal(store.getProject(project.id).study[0].tasks[0].done, true);
  const projectTask = store.addProjectTask(project.id, {
    title: 'مهمة بخيار إلزام صريح', subtasks_required: true
  });
  assert.equal(projectTask.subtasks_required, true);
  assert.throws(() => store.addProjectTask(project.id, {
    title: 'خيار إلزام نصي', subtasks_required: 'false'
  }), /خيار إلزام الخطوات الفرعية/);

  store.archiveProject(project.id);
  assert.throws(() => store.toggleStudyTask(project.id, subject.id, originalTask.id), /المشروع غير موجود أو مؤرشف/);
});

test('archived values, goals, desires and library entries cannot be edited twice; hard delete clears nested links', async () => {
  const store = await freshStore();
  const value = store.addValue({ name: 'قيمة قابلة للأرشفة' });
  store.archiveValue(value.id);
  assert.throws(() => store.updateValue(value.id, { name: 'تعديل بعد الأرشفة' }), /القيمة غير موجودة أو مؤرشفة/);
  assert.throws(() => store.archiveValue(value.id), /القيمة غير موجودة أو مؤرشفة/);

  const goal = store.addGoal({ title: 'هدف قابل للأرشفة' });
  store.archiveGoal(goal.id);
  assert.throws(() => store.archiveGoal(goal.id), /الهدف غير موجود أو مؤرشف/);
  assert.throws(() => store.updateGoal(goal.id, { title: 'تعديل بعد الأرشفة' }), /الهدف غير موجود/);

  const desire = store.addDesire({ text: 'رغبة قابلة للأرشفة' });
  store.archiveDesire(desire.id);
  assert.throws(() => store.archiveDesire(desire.id), /الرغبة غير موجودة أو مؤرشفة/);

  const library = store.addLibrary({ title: 'مرجع مرتبط' });
  const project = store.addProject({ name: 'مشروع بمرجع ومادة', type: 'دراسة', library_ids: [library.id] });
  const subject = store.addStudySubject(project.id, {
    name: 'مادة مرتبطة', tasks: 'قراءة المرجع', library_ids: [library.id]
  });
  store.deleteLibrary(library.id);
  const updatedProject = store.getProject(project.id);
  assert.equal(updatedProject.library.length, 0);
  const storedProject = JSON.parse(store.exportData()).projects.find(item => item.id === project.id);
  assert.equal(storedProject.library_ids.includes(library.id), false);
  assert.equal(storedProject.study[0].library_ids.includes(library.id), false);

  const archivedLibrary = store.addLibrary({ title: 'مصدر مؤرشف لا يعدل' });
  store.archiveLibrary(archivedLibrary.id);
  assert.throws(() => store.updateLibrary(archivedLibrary.id, { title: 'تعديل' }), /المصدر غير موجود أو مؤرشف/);
  assert.throws(() => store.toggleLibraryComplete(archivedLibrary.id), /المصدر غير موجود أو مؤرشف/);
  assert.throws(() => store.archiveLibrary(archivedLibrary.id), /المصدر غير موجود أو مؤرشف/);
});

test('archived daily tasks cannot be completed, repeated or edited through subtasks', async () => {
  const store = await freshStore();
  const task = store.addTask({
    title: 'مهمة مؤرشفة ذات خطوة',
    subs: [{ id: 'sub-archive-1', title: 'خطوة داخلية' }]
  });
  assert.ok(store.daily().tasks.some(item => item.id === task.id));
  const activeTask = store.addTask({ title: 'مهمة نشطة لفحص نوع حالة الإنجاز' });
  assert.throws(() => store.toggleTask(activeTask.id, 'true'), /حالة المهمة غير صالحة/);

  const originalSort = JSON.parse(store.exportData()).tasks.find(item => item.id === task.id).sort;
  store.archiveTask(task.id);
  assert.throws(() => store.archiveTask(task.id), /المهمة غير موجودة أو مؤرشفة/);
  assert.throws(() => store.toggleTask(task.id, true), /المهمة غير موجودة أو مؤرشفة/);
  assert.throws(() => store.repeatTask(task.id), /المهمة غير موجودة أو مؤرشفة/);
  assert.throws(() => store.toggleSubtask(task.id, 'sub-archive-1', true), /المهمة غير موجودة أو مؤرشفة/);
  store.reorderTasks([task.id]);
  assert.equal(JSON.parse(store.exportData()).tasks.find(item => item.id === task.id).sort, originalSort);
});

test('archived project tasks and projects cannot receive completion mutations', async () => {
  const store = await freshStore();
  const project = store.addProject({ name: 'مشروع يمنع التعديل المؤرشف' });
  const projectTask = store.addProjectTask(project.id, {
    title: 'مهمة مشروع نشطة', subtasks_required: false
  });
  const originalSort = JSON.parse(store.exportData()).project_tasks.find(item => item.id === projectTask.id).sort;
  store.archiveProjectTask(projectTask.id);
  assert.throws(() => store.toggleProjectTask(projectTask.id), /مهمة المشروع أو المشروع/);
  store.reorderProjectTasks(project.id, [projectTask.id]);
  assert.equal(JSON.parse(store.exportData()).project_tasks.find(item => item.id === projectTask.id).sort, originalSort);

  const another = store.addProject({ name: 'مشروع يؤرشف كاملاً' });
  store.archiveProject(another.id);
  assert.throws(() => store.setProjectComplete(another.id, true), /المشروع غير موجود أو مؤرشف/);
  assert.throws(() => store.setProjectComplete(another.id, 'true'), /المشروع غير موجود أو مؤرشف/);
  assert.throws(() => store.addProjectTask(another.id, { title: 'لا ينبغي إضافتها' }), /المشروع غير موجود أو مؤرشف/);
});

test('local Node sync uses revision compare-and-swap and stops retrying after a conflict', async () => {
  const calls = [];
  let posts = 0;
  function response(data, status = 200, headers = {}) {
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => data,
      headers: { get: key => headers[String(key).toLowerCase()] || null }
    };
  }
  const fetch = async (url, init = {}) => {
    calls.push({ url, init });
    if (url === '/api/sync/info') return response({ exists: false, revision: 5 });
    if (url === '/api/sync' && init.method === 'POST') {
      posts++;
      if (posts === 1) return response({ ok: true, revision: 6, saved_at: '2026-12-23T10:00:00.000Z' });
      return response({ error: 'revision conflict', code: 'revision_conflict', revision: 7 }, 409);
    }
    throw new Error('Unexpected local sync request: ' + url);
  };
  const store = createStore(Date, null, { location: { protocol: 'http:' }, fetch });
  await store.ready;
  assert.equal(store.sync.status().revision, 5);

  store.addTask({ title: 'حفظ محلي أول' });
  assert.equal(await store.sync.now(), true);
  const firstWrite = calls.find(call => call.init.method === 'POST');
  assert.equal(firstWrite.init.headers['X-Noor-Sync'], '1');
  assert.equal(firstWrite.init.headers['If-Match'], '5');
  assert.equal(store.sync.status().revision, 6);
  assert.equal(store.sync.status().conflict, false);

  store.addTask({ title: 'كتابة محلية قديمة' });
  assert.equal(await store.sync.now(), false);
  assert.equal(posts, 2);
  assert.equal(store.sync.status().conflict, true);
  assert.equal(store.sync.status().conflict_revision, 7);
  assert.equal(store.sync.status().pending, true);

  store.addTask({ title: 'تعديل محلي أثناء التعارض' });
  assert.equal(await store.sync.now(), false);
  assert.equal(posts, 2, 'stale local revisions must not be retried automatically');
});

test('local sync sends a follow-up snapshot when edits arrive during an in-flight save', async () => {
  const posts = [];
  const releases = [];
  const fetch = (url, init = {}) => {
    if (url === '/api/sync/info') {
      return Promise.resolve({ ok: true, json: async () => ({ exists: false, revision: 0 }) });
    }
    if (url === '/api/sync' && init.method === 'POST') {
      posts.push(JSON.parse(init.body));
      return new Promise(resolve => {
        releases.push(revision => resolve({
          ok: true, status: 200,
          json: async () => ({ ok: true, revision, saved_at: '2026-12-23T00:00:00.000Z' })
        }));
      });
    }
    throw new Error('Unexpected local sync request: ' + url);
  };
  const store = createStore(Date, null, {
    location: { protocol: 'http:' },
    fetch
  });
  await store.ready;

  const first = store.addTask({ title: 'اللقطة الأولى' });
  const firstWrite = store.sync.now();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(posts.length, 1);
  assert.equal(posts[0].data.tasks.some(item => item.id === first.id), true);

  const second = store.addTask({ title: 'تعديل أثناء الإرسال' });
  const queuedWrite = store.sync.now();
  assert.equal(store.sync.status().pending, true);
  releases[0](1);

  const deadline = Date.now() + 1500;
  while (posts.length < 2 && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.equal(posts.length, 2, 'the queued edit must produce another POST');
  assert.equal(posts[1].data.tasks.some(item => item.id === first.id), true);
  assert.equal(posts[1].data.tasks.some(item => item.id === second.id), true);

  releases[1](2);
  await Promise.all([firstWrite, queuedWrite]);
  assert.equal(store.sync.status().revision, 2);
  assert.equal(store.sync.status().pending, false);
  assert.equal(store.sync.status().ok, true);
});

test('restore rejects malformed nested subtask sources and excessive depth without replacing current data', async () => {
  const store = await freshStore();
  store.addTask({ title: 'مهمة سليمة باقية' });
  const before = JSON.stringify(store.dump().data);

  const invalidSource = store.dump();
  invalidSource.data.tasks[0].subs = [{
    id: 'sub-invalid-source', title: 'خطوة',
    sources: [null]
  }];
  assert.throws(() => store.restore(invalidSource), /شجرة الخطوات الفرعية/);
  assert.equal(JSON.stringify(store.dump().data), before);

  const tooDeep = store.dump();
  let node = { id: 'root', title: 'الجذر' };
  tooDeep.data.tasks[0].subs = [node];
  for (let depth = 0; depth < 9; depth++) {
    node.children = [{ id: 'child-' + depth, title: 'خطوة ' + depth }];
    node = node.children[0];
  }
  assert.throws(() => store.restore(tooDeep), /شجرة الخطوات الفرعية/);
  assert.equal(JSON.stringify(store.dump().data), before);
});

test('manual tasks reject missing or archived project links and keep edits atomic', async () => {
  const store = await freshStore();
  assert.throws(() => store.addTask({ title: 'مهمة بمشروع مفقود', project_id: 'missing-project' }), /المشروع المرتبط بالمهمة/);

  const project = store.addProject({ name: 'مشروع للربط' });
  const task = store.addTask({ title: 'مهمة مرتبطة', project_id: project.id });
  assert.equal(store.dump().data.tasks.find(item => item.id === task.id).project_id, project.id);

  const archived = store.addProject({ name: 'مشروع سيؤرشف' });
  store.archiveProject(archived.id);
  assert.throws(() => store.addTask({ title: 'مهمة بمشروع مؤرشف', project_id: archived.id }), /المشروع المرتبط بالمهمة/);
  assert.throws(() => store.updateTask(task.id, { title: 'عنوان جزئي لا يحفظ', project_id: 'missing-project' }), /المشروع المرتبط بالمهمة/);
  assert.throws(() => store.updateTask(task.id, { title: '   ' }), /عنوان المهمة/);
  const unchanged = store.dump().data.tasks.find(item => item.id === task.id);
  assert.equal(unchanged.title, 'مهمة مرتبطة');
  assert.equal(unchanged.project_id, project.id);
});

test('generated project occurrences cannot be detached from their source project through the daily editor', async () => {
  const store = await freshStore();
  const sourceProject = store.addProject({ name: 'المشروع الأصلي' });
  const otherProject = store.addProject({ name: 'مشروع بديل' });
  const definition = store.addProjectTask(sourceProject.id, {
    title: 'مهمة مرتبطة بالمصدر', days: '0,1,2,3,4,5,6'
  });
  const occurrence = store.daily().tasks.find(item => item.source === 'project' && item.src_id === definition.id);
  assert.ok(occurrence);
  assert.throws(() => store.updateTask(occurrence.id, {
    title: 'عنوان لا يجب حفظه', project_id: otherProject.id
  }), /لا يمكن نقل مهمة مولّدة/);
  const unchanged = store.daily().tasks.find(item => item.id === occurrence.id);
  assert.equal(unchanged.title, 'مهمة مرتبطة بالمصدر');
  assert.equal(unchanged.project_id, sourceProject.id);
  assert.equal(store.getProject(sourceProject.id).tasks.find(item => item.id === definition.id).title, 'مهمة مرتبطة بالمصدر');
});

test('project task sources are normalized and malformed source edits are atomic', async () => {
  const store = await freshStore();
  const project = store.addProject({ name: 'مشروع المصادر' });
  assert.throws(() => store.addProjectTask(project.id, {
    title: 'مهمة بمصدر مفقود', sources: [null]
  }), /مصدر غير صالح/);
  assert.throws(() => store.addProjectTask(project.id, {
    title: 'مهمة بمصدر طويل', sources: [{ title: 'مرجع', url: 'x'.repeat(4097) }]
  }), /أطول من الحد/);

  const task = store.addProjectTask(project.id, {
    title: 'مهمة لها مصدر',
    sources: [
      { title: 'مرجع أول', url: 'https://example.com' },
      { title: '', url: '' }
    ]
  });
  assert.equal(task.sources.length, 1);
  assert.equal(task.sources[0].title, 'مرجع أول');

  assert.throws(() => store.updateProjectTask(task.id, {
    title: 'عنوان لا يجب حفظه', sources: [null]
  }), /مصدر غير صالح/);
  const unchanged = store.getProject(project.id).tasks.find(item => item.id === task.id);
  assert.equal(unchanged.title, 'مهمة لها مصدر');
  assert.equal(unchanged.sources.length, 1);
  assert.equal(unchanged.sources[0].title, 'مرجع أول');
});

test('archive and restore operations reject repeated or invalid state transitions without changing timestamps', async () => {
  const store = await freshStore();
  const project = store.addProject({ name: 'مشروع حالة الأرشيف' });
  store.archiveProject(project.id);
  const archivedProject = store.dump().data.projects.find(item => item.id === project.id);
  const originalStamp = archivedProject.archived_at;
  assert.throws(() => store.archiveProject(project.id), /المشروع غير موجود أو مؤرشف/);
  assert.equal(store.dump().data.projects.find(item => item.id === project.id).archived_at, originalStamp);

  store.restoreArchived('مشروع', project.id);
  assert.throws(() => store.restoreArchived('مشروع', project.id), /العنصر ليس مؤرشفاً/);

  const experience = store.addExperience({ title: 'تجربة أرشيف', body: 'تفاصيل' });
  store.archiveExperience(experience.id);
  const experienceStamp = store.dump().data.experiences.find(item => item.id === experience.id).archived_at;
  assert.throws(() => store.archiveExperience(experience.id), /مؤرشفة بالفعل/);
  assert.equal(store.dump().data.experiences.find(item => item.id === experience.id).archived_at, experienceStamp);

  const idea = store.addJournal({ type: 'فكرة', title: 'فكرة أرشيف', body: 'محتوى' });
  store.archiveExperience(idea.id);
  assert.throws(() => store.archiveExperience(idea.id), /مؤرشفة بالفعل/);

  const capture = store.addCapture('التقاط لا يمكن تحويله بعد الأرشفة');
  store.archiveCapture(capture.id);
  assert.throws(() => store.convertCapture(capture.id, 'مهمة'), /غير موجود أو مؤرشف/);
  assert.throws(() => store.archiveJournal('cap-' + capture.id), /غير موجود أو مؤرشف/);

  const journal = store.addJournal({ type: 'يومية', body: 'يومية قابلة للأرشفة' });
  store.archiveJournal(journal.id);
  assert.throws(() => store.archiveJournal(journal.id), /غير موجودة أو مؤرشفة/);
});

test('library unlink repairs one-sided stale references and rejects missing or archived endpoints', async () => {
  const store = await freshStore();
  const project = store.addProject({ name: 'مشروع لفك المرجع' });
  const library = store.addLibrary({ title: 'مرجع لفك الربط', project_ids: [project.id] });
  store.unlinkLibraryFromProject(project.id, library.id);
  assert.equal(store.getProject(project.id).library.length, 0);
  assert.equal(store.getLibrary().find(item => item.id === library.id).project_ids.length, 0);

  assert.throws(() => store.unlinkLibraryFromProject(project.id, library.id), /غير مرتبط/);
  assert.throws(() => store.unlinkLibraryFromProject('missing-project', library.id), /غير موجود أو مؤرشف/);

  const archivedProject = store.addProject({ name: 'مشروع مؤرشف لفك الربط' });
  store.archiveProject(archivedProject.id);
  assert.throws(() => store.unlinkLibraryFromProject(archivedProject.id, library.id), /غير موجود أو مؤرشف/);
});

test('journal records accept only supported types, spaces and valid period ranges', async () => {
  const store = await freshStore();
  assert.throws(() => store.addJournal({ type: 'نوع مجهول', body: 'محتوى' }), /نوع التدوينة/);
  assert.throws(() => store.addJournal({ space: 'مساحة غير موجودة', body: 'محتوى' }), /مساحة التدوينة/);
  assert.throws(() => store.addJournal({ type: 'مراجعة شهرية', body: 'محتوى', period_day: 1.5 }), /يوم الفترة/);
  assert.throws(() => store.addJournal({ body: 'محتوى', period_start: '2027-02-30' }), /تاريخ بداية الفترة/);
  assert.throws(() => store.addJournal({ body: 'محتوى', period_start: '2027-02-10', period_end: '2027-02-01' }), /نهاية الفترة/);
  assert.throws(() => store.deleteJournal('missing-entry'), /التدوينة غير موجودة/);
  assert.throws(() => store.deleteJournal('cap-missing-capture'), /الالتقاط غير موجود/);

  const weekly = store.addJournal({
    type: 'مراجعة أسبوعية', space: 'وعي ذاتي', body: 'مراجعة الأسبوع',
    period_day: '7', period_start: '2027-01-01', period_end: '2027-01-07'
  });
  assert.equal(weekly.type, 'مراجعة أسبوعية');
  assert.equal(weekly.period_day, 7);
  assert.equal(weekly.period_end, '2027-01-07');
});

test('legacy no-rest sentinel 99 migrates to canonical value 7 when importing backups', async () => {
  const store = await freshStore();
  store.setSetting('rest_day', 7);
  const legacyBackup = store.dump();
  legacyBackup.data.settings.rest_day = 99;

  store.restore(legacyBackup);
  assert.equal(store.getSettings().rest_day, 7);
  assert.equal(store.daily().is_rest, false);

  const invalid = store.dump();
  invalid.data.settings.rest_day = 98;
  assert.throws(() => store.restore(invalid), /rest_day/);
  assert.equal(store.getSettings().rest_day, 7);
});

test('Arabic date formatting preserves literal early years and weekday without 1900 remapping', async () => {
  const store = await freshStore();
  assert.equal(store.fmtDateAr('0000-01-01'), 'السبت 1 يناير 0000');
  assert.equal(store.fmtDateAr('0099-01-01').slice(-4), '0099');
  assert.equal(store.fmtDateAr('2027-02-30'), '');
});

test('monthly and yearly comparisons use valid calendar boundaries, including leap February and year zero', async () => {
  function clockAt(iso) {
    const timestamp = new Date(iso).getTime();
    return class FixedDate extends Date {
      constructor(...args) { super(...(args.length ? args : [timestamp])); }
      static now() { return timestamp; }
    };
  }

  const leapYear = createStore(clockAt('2028-02-15T12:00:00.000Z'));
  await leapYear.ready;
  const leap = leapYear.comparison();
  assert.equal(leap.month.current.from, '2028-02-01');
  assert.equal(leap.month.current.to, '2028-02-29');
  assert.equal(leap.month.previous.from, '2028-01-01');
  assert.equal(leap.month.previous.to, '2028-01-31');
  assert.equal(leap.year.previous.from, '2027-01-01');
  assert.equal(leap.year.previous.to, '2027-12-31');

  const yearZero = createStore(clockAt('0000-02-15T12:00:00.000Z'));
  await yearZero.ready;
  const zero = yearZero.comparison();
  assert.equal(zero.month.current.to, '0000-02-29');
  assert.equal(zero.month.previous.from, '0000-01-01');
  assert.equal(zero.month.previous.to, '0000-01-31');
  assert.equal(zero.year.previous.total, 0);
  assert.equal(zero.year.previous.from, '');
});

test('custom report ranges reject impossible dates instead of parsing normalized dates', async () => {
  const store = await freshStore();
  assert.throws(() => store.compareRanges(
    '2027-02-30', '2027-03-01', '2027-03-01', '2027-03-02'
  ), /تواريخ صحيحة/);
  assert.throws(() => store.compareRanges(
    '2027-03-02', '2027-03-01', '2027-03-01', '2027-03-02'
  ), /البداية/);
});

test('legacy malformed study rows cannot crash project views, statistics or study updates', async () => {
  const base = await freshStore();
  const project = base.addProject({ name: 'مشروع بيانات قديمة', type: 'دراسة' });
  const initial = base.dump().data;
  const storedProject = initial.projects.find(item => item.id === project.id);
  storedProject.study = [
    null,
    { id: 'legacy-subject-empty', name: 'مادة قديمة', duration: 0, tasks: [null, 'not-a-task', { id: 'valid-task', title: 'درس صالح', done: true }], library_ids: [] },
    'invalid-subject'
  ];

  const store = createStore(Date, initial);
  await store.ready;
  const view = store.getProject(project.id);
  assert.equal(view.study.length, 1);
  assert.equal(view.study[0].name, 'مادة قديمة');
  assert.equal(view.study[0].tasks.length, 1);
  assert.equal(view.study[0].tasks[0].title, 'درس صالح');
  assert.equal(store.projectStats()[0].study_tasks, 1);
  assert.equal(store.stats().byProject[0].study_tasks, 1);

  const repaired = store.updateStudySubject(project.id, 'legacy-subject-empty', {
    name: 'مادة قديمة مُنقحة', tasks: 'درس جديد'
  });
  assert.equal(repaired.tasks.length, 1);
  assert.equal(store.getProject(project.id).study.length, 1);
});

test('study materials cannot be created or changed outside an active study project', async () => {
  const store = await freshStore();
  const ordinary = store.addProject({ name: 'مشروع عام لا يملك مواد' });
  assert.throws(() => store.addStudySubject(ordinary.id, { name: 'مادة غير مسموحة' }), /من نوع دراسة/);
  assert.throws(() => store.updateStudySubject(ordinary.id, 'missing', { name: 'مادة' }), /من نوع دراسة/);
  assert.throws(() => store.deleteStudySubject(ordinary.id, 'missing'), /من نوع دراسة/);
  assert.throws(() => store.toggleStudyTask(ordinary.id, 'missing', 'missing'), /من نوع دراسة/);

  const study = store.addProject({ name: 'مشروع دراسة نشط', type: 'دراسة' });
  assert.throws(() => store.deleteStudySubject(study.id, 'missing-subject'), /المادة غير موجودة/);
  assert.throws(() => store.toggleStudyTask(study.id, 'missing-subject', 'missing-task'), /المادة غير موجودة/);

  const archived = store.addProject({ name: 'مشروع دراسة مؤرشف', type: 'دراسة' });
  store.archiveProject(archived.id);
  assert.throws(() => store.addStudySubject(archived.id, { name: 'مادة مخفية' }), /المشروع غير موجود أو مؤرشف/);
});

test('barrier recurrence cycles distinguish daily, weekly and one-time usage', async () => {
  let current = new Date('2027-01-04T12:00:00.000Z').getTime();
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [current])); }
    static now() { return current; }
  }
  const store = createStore(ClockDate);
  await store.ready;
  const host = store.addBarrierHost({ title: 'حاجز الدورات' });
  const daily = store.addBarrierTask(host.id, { title: 'مهمة يومية', cycle: 'يومي' });
  const weekly = store.addBarrierTask(host.id, { title: 'مهمة أسبوعية', cycle: 'أسبوعي' });
  const once = store.addBarrierTask(host.id, { title: 'مهمة لمرة واحدة', cycle: 'مرة واحدة' });

  store.useBarrierTask(daily.id);
  store.useBarrierTask(weekly.id);
  store.useBarrierTask(once.id);
  assert.throws(() => store.useBarrierTask(daily.id), /استُخدمت بالفعل/);
  const sameDay = store.getBarriers()[0].tasks;
  assert.equal(sameDay.find(item => item.id === daily.id).available, false);
  assert.equal(sameDay.find(item => item.id === weekly.id).available, false);
  assert.equal(sameDay.find(item => item.id === once.id).available, false);
  assert.equal(store.getBarriers()[0].remaining, 0);

  current = new Date('2027-01-05T12:00:00.000Z').getTime();
  const nextDay = store.getBarriers()[0].tasks;
  assert.equal(nextDay.find(item => item.id === daily.id).available, true);
  assert.equal(nextDay.find(item => item.id === weekly.id).available, false);
  assert.equal(nextDay.find(item => item.id === once.id).available, false);

  current = new Date('2027-01-11T12:00:00.000Z').getTime();
  const nextWeek = store.getBarriers()[0].tasks;
  assert.equal(nextWeek.find(item => item.id === daily.id).available, true);
  assert.equal(nextWeek.find(item => item.id === weekly.id).available, true);
  assert.equal(nextWeek.find(item => item.id === once.id).available, false);

  store.resetBarrierTask(once.id);
  assert.equal(store.getBarriers()[0].tasks.find(item => item.id === once.id).available, true);
  assert.throws(() => store.resetBarrierTask(once.id), /غير مستخدمة/);
});

test('barrier category and recurrence cycle choices reject unknown values before creating records', async () => {
  const store = await freshStore();
  const host = store.addBarrierHost({ title: 'حاجز خيارات' });
  assert.throws(() => store.addBarrierTask(host.id, { title: 'تصنيف غير صالح', category: 'مجهول' }), /تصنيف الحاجز/);
  assert.throws(() => store.addBarrierTask(host.id, { title: 'دورة غير صالحة', cycle: 'كل ساعة' }), /دورة الحاجز/);
  assert.throws(() => store.addBarrierTask(host.id, { title: 'تذكير طويل', reminder: 'x'.repeat(1001) }), /التذكير أطول/);
  assert.equal(store.getBarriers()[0].tasks.length, 0);
});


test('undated goals keep empty dates and can be edited without assigning a duration', async () => {
  const store = await freshStore();
  const value = store.addValue({ name: 'قيمة بلا جدول' });
  const goal = store.addGoal({ title: 'هدف غير مجدول', value_id: value.id, schedule_mode: 'undated' });
  const view = store.getGoals().find(item => item.id === goal.id);
  assert.equal(view.schedule_mode, 'undated');
  assert.equal(view.start_date, '');
  assert.equal(view.end_date, '');
  assert.equal(view.duration_days, null);
  store.updateGoal(goal.id, { title: 'هدف غير مجدول معدل', schedule_mode: 'undated' });
  const updated = store.getGoals().find(item => item.id === goal.id);
  assert.equal(updated.title, 'هدف غير مجدول معدل');
  assert.equal(updated.start_date, '');
  assert.equal(updated.end_date, '');
});

test('regular import detects a merge catalog and preserves the existing vault', async () => {
  const store = await freshStore();
  store.addTask({ title: 'مهمة يجب أن تبقى' });
  const value = store.addValue({ name: 'الرياضة' });
  const existingGoal = store.addGoal({
    title: 'مواي  تاي', value_id: value.id, schedule_mode: 'undated'
  });
  const catalog = {
    format: 'noor-merge-v1',
    values: [
      { name: 'الرياضة', goals: ['مواي تاي', 'ملاكمة'] },
      { name: 'الشخصية', goals: ['الثقة والجرأة'] }
    ]
  };

  const first = store.importData(JSON.stringify(catalog));
  assert.equal(first.values_added, 1);
  assert.equal(first.goals_added, 2);
  assert.equal(first.values_skipped, 1);
  assert.equal(first.goals_skipped, 1);
  assert.ok(store.daily().tasks.some(task => task.title === 'مهمة يجب أن تبقى'));
  assert.ok(store.getGoals().some(goal => goal.id === existingGoal.id));
  assert.equal(store.getValues().length, 2);
  assert.equal(store.getGoals().length, 3);

  const second = store.importData(catalog);
  assert.equal(second.values_added, 0);
  assert.equal(second.goals_added, 0);
  assert.equal(second.values_skipped, 2);
  assert.equal(second.goals_skipped, 3);
  assert.equal(store.getValues().length, 2);
  assert.equal(store.getGoals().length, 3);
});

test('invalid merge catalogs are rejected before any vault mutation', async () => {
  const store = await freshStore();
  store.addTask({ title: 'بيانات محفوظة' });
  const before = JSON.stringify(store.dump().data);
  const malformed = {
    format: 'noor-merge-v1',
    values: [
      { name: 'قيمة صالحة', goals: ['هدف صالح'] },
      { name: 'قيمة تالفة', goals: [null] }
    ]
  };
  assert.throws(() => store.importData(malformed), /تسمية هدف غير صالحة/);
  assert.equal(JSON.stringify(store.dump().data), before);
});

test('merge import preserves existing records and safely skips duplicates', async () => {
  const store = await freshStore();
  const existingValue = store.addValue({ name: 'الرياضة' });
  const existingGoal = store.addGoal({ title: 'ملاكمة', value_id: existingValue.id, schedule_mode: 'undated' });
  store.addTask({ title: 'مهمتي الموجودة' });
  const packageData = {
    format: 'noor-merge-v1',
    values: [
      { name: 'الرياضة', goals: ['ملاكمة', 'مواي تاي'] },
      { name: 'الشخصية', goals: ['الثقة والجرأة'] }
    ]
  };
  const first = store.mergeData(packageData);
  assert.equal(first.values_added, 1);
  assert.equal(first.goals_added, 2);
  assert.equal(store.getGoals().some(goal => goal.id === existingGoal.id), true);
  assert.equal(store.daily().tasks.some(task => task.title === 'مهمتي الموجودة'), true);
  const second = store.mergeData(packageData);
  assert.equal(second.values_added, 0);
  assert.equal(second.goals_added, 0);
  assert.equal(store.getValues().filter(value => value.name === 'الرياضة').length, 1);
  assert.equal(store.getGoals().filter(goal => goal.title === 'ملاكمة' && goal.value_id === existingValue.id).length, 1);
});


test('the complete real starter catalog imports all 9 values and 98 undated goals idempotently', async () => {
  const catalog = JSON.parse(fs.readFileSync(
    path.join(__dirname, '..', 'public', 'data', 'ahmad-goals.json'),
    'utf8'
  ));
  const store = await freshStore();
  store.addTask({ title: 'يجب ألا يتغير أي نشاط موجود' });

  const first = store.importData(catalog);
  assert.equal(first.values_added, 9);
  assert.equal(first.goals_added, 98);
  assert.equal(first.values_skipped, 0);
  assert.equal(first.goals_skipped, 0);
  assert.equal(store.getValues().length, 9);

  const importedGoals = store.getGoals();
  assert.equal(importedGoals.length, 98);
  assert.ok(importedGoals.every(goal => goal.schedule_mode === 'undated'));
  assert.ok(importedGoals.every(goal => goal.start_date === '' && goal.end_date === ''));
  assert.ok(importedGoals.every(goal => goal.duration_days === null));

  const idsBeforeSecondImport = importedGoals.map(goal => goal.id);
  const second = store.importData(catalog);
  assert.equal(second.values_added, 0);
  assert.equal(second.goals_added, 0);
  assert.equal(second.values_skipped, 9);
  assert.equal(second.goals_skipped, 98);
  assert.equal(JSON.stringify(store.getGoals().map(goal => goal.id)), JSON.stringify(idsBeforeSecondImport));
  assert.ok(store.daily().tasks.some(task => task.title === 'يجب ألا يتغير أي نشاط موجود'));
});
