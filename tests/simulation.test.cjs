'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const storeSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'store.js'), 'utf8');
const runtimeSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'simulation-runtime.js'), 'utf8');

async function runSimulation(options) {
  const memory = new Map();
  const listeners = {};
  const messages = [];
  const parent = { postMessage(message) { messages.push(message); } };
  const context = vm.createContext({
    console,
    Date,
    Math,
    JSON,
    Promise,
    Map,
    Reflect,
    Number,
    String,
    Object,
    Array,
    RegExp,
    Error,
    setTimeout,
    clearTimeout
  });

  context.window = context;
  context.parent = parent;
  context.location = { protocol: 'file:' };
  context.localStorage = {
    getItem(key) { return memory.has(key) ? memory.get(key) : null; },
    setItem(key, value) { memory.set(key, String(value)); }
  };
  context.addEventListener = function (name, callback) { listeners[name] = callback; };

  vm.runInContext(runtimeSource, context, { filename: 'public/js/simulation-runtime.js' });
  vm.runInContext(storeSource, context, { filename: 'public/js/store.js' });
  await context.NoorStore.ready;

  const request = {
    source: 'noor-simulation-parent',
    type: 'run',
    id: 'test-run',
    startDate: options.startDate || '2027-01-01',
    days: options.days || 30,
    profile: options.profile || 'balanced',
    snapshot: options.snapshot || null
  };
  listeners.message({ source: parent, data: request });
  await new Promise(resolve => setImmediate(resolve));
  const response = messages.find(message => message.id === request.id);
  assert.ok(response, 'simulation runtime must return a response');
  if (!response.ok) throw new Error(response.error);
  return { result: response.result, context, memory, messages, request };
}

test('day simulation advances calendar days through the real store engine with clean daily idempotency', async () => {
  const { result } = await runSimulation({ startDate: '2027-01-01', days: 45, profile: 'balanced' });
  assert.equal(result.days.length, 45);
  assert.equal(result.days[0].date, '2027-01-01');
  assert.equal(result.days[44].date, '2027-02-14');
  assert.ok(result.summary.restDays >= 6);
  assert.ok(result.summary.barrierDays > 0);
  assert.equal(result.summary.idempotentDays, 45);
  assert.equal(result.summary.issueCount, 0);
  assert.equal(result.summary.healthPercent, 100);
  assert.equal(result.summary.snapshots, 45);
  assert.equal(result.summary.historicalSnapshots, 1);
});

test('pressure, balanced and disciplined profiles produce distinguishable outcomes', async () => {
  const [pressure, balanced, disciplined] = await Promise.all([
    runSimulation({ days: 14, profile: 'pressure' }),
    runSimulation({ days: 14, profile: 'balanced' }),
    runSimulation({ days: 14, profile: 'disciplined' })
  ]);
  assert.ok(pressure.result.summary.pending >= balanced.result.summary.pending);
  assert.ok(disciplined.result.summary.completed >= balanced.result.summary.completed);
});

test('simulation clones a supplied snapshot and never mutates the caller data', async () => {
  const seed = await runSimulation({ days: 3 });
  const snapshot = seed.context.NoorStore.dump();
  const original = JSON.stringify(snapshot);
  const { result } = await runSimulation({
    startDate: '2027-03-01',
    days: 10,
    profile: 'disciplined',
    snapshot
  });
  assert.equal(result.days.length, 10);
  assert.equal(JSON.stringify(snapshot), original);
});

test('invalid calendar dates and durations are rejected without running a simulation', async () => {
  for (const request of [
    { startDate: '2027-02-30', days: 7 },
    { startDate: '2027-01-01', days: 91 },
    { startDate: '2027-01-01', days: 0 }
  ]) {
    const memory = new Map();
    const listeners = {};
    const messages = [];
    const parent = { postMessage(message) { messages.push(message); } };
    const context = vm.createContext({ console, Date, Math, JSON, Promise, Map, Reflect, Number, String, Object, Array, RegExp, Error, setTimeout, clearTimeout });
    context.window = context;
    context.parent = parent;
    context.location = { protocol: 'file:' };
    context.localStorage = { getItem(key) { return memory.get(key) || null; }, setItem(key, value) { memory.set(key, String(value)); } };
    context.addEventListener = (name, callback) => { listeners[name] = callback; };
    vm.runInContext(runtimeSource, context, { filename: 'public/js/simulation-runtime.js' });
    vm.runInContext(storeSource, context, { filename: 'public/js/store.js' });
    await context.NoorStore.ready;
    listeners.message({ source: parent, data: { source: 'noor-simulation-parent', type: 'run', id: 'invalid', ...request } });
    await new Promise(resolve => setImmediate(resolve));
    const response = messages.find(message => message.id === 'invalid');
    assert.ok(response);
    assert.equal(response.ok, false);
  }
});


test('simulation freezes the requested date before legacy data backfill', async () => {
  const first = await runSimulation({ startDate: '2027-01-01', days: 1, profile: 'disciplined' });
  const snapshot = first.context.NoorStore.dump();
  const project = snapshot.data.projects[0];
  project.start_date = '';
  delete project.created_at;
  snapshot.data.tasks = [];
  snapshot.data.habit_occ = [];
  snapshot.data.snapshots = [];
  snapshot.data.project_tasks.forEach(task => {
    task.completed_at = null;
    task.repeat_done = 0;
    task.done_count = 0;
  });

  const replay = await runSimulation({
    startDate: '1900-01-01',
    days: 1,
    profile: 'balanced',
    snapshot
  });
  const projectTask = replay.result.days[0].tasks.some(task => task.source === 'project');
  assert.equal(projectTask, true);
  assert.equal(replay.result.days[0].date, '1900-01-01');
  assert.equal(replay.result.summary.issueCount, 0);
});


test('simulation crosses leap day and month boundaries without skipping or duplicating dates', async () => {
  const { result } = await runSimulation({ startDate: '2028-02-27', days: 4, profile: 'balanced' });
  assert.deepEqual(
    Array.from(result.days, day => day.date),
    ['2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01']
  );
  assert.equal(result.summary.issueCount, 0);
  assert.equal(result.summary.snapshots, 4);
  assert.equal(result.summary.idempotentDays, 4);
});


test('the maximum 90-day journey keeps every daily snapshot and the year transition', async () => {
  const { result } = await runSimulation({ startDate: '2027-10-15', days: 90, profile: 'balanced' });
  assert.equal(result.days.length, 90);
  assert.equal(result.days[89].date, '2028-01-12');
  assert.equal(result.summary.snapshots, 90);
  assert.equal(result.summary.idempotentDays, 90);
  assert.equal(result.summary.issueCount, 0);
});



test('90-day profiles stay distinct and carried rest tasks never duplicate', async () => {
  const [pressure, balanced, disciplined] = await Promise.all([
    runSimulation({ startDate: '2027-01-01', days: 90, profile: 'pressure' }),
    runSimulation({ startDate: '2027-01-01', days: 90, profile: 'balanced' }),
    runSimulation({ startDate: '2027-01-01', days: 90, profile: 'disciplined' })
  ]);

  for (const scenario of [pressure, balanced, disciplined]) {
    assert.equal(scenario.result.summary.days, 90);
    assert.equal(scenario.result.summary.idempotentDays, 90);
    assert.equal(scenario.result.summary.snapshots, 90);
    assert.equal(scenario.result.summary.issueCount, 0);
    assert.equal(scenario.result.summary.healthPercent, 100);
  }

  assert.ok(pressure.result.summary.averageCompletion < balanced.result.summary.averageCompletion);
  assert.ok(balanced.result.summary.averageCompletion < disciplined.result.summary.averageCompletion);
  assert.ok(pressure.result.summary.averageCompletion >= 15);
  assert.ok(pressure.result.summary.averageCompletion <= 35);
  assert.ok(balanced.result.summary.averageCompletion >= 55);
  assert.ok(balanced.result.summary.averageCompletion <= 75);
  assert.ok(disciplined.result.summary.averageCompletion >= 80);
  assert.ok(disciplined.result.summary.averageCompletion <= 98);
});

test('simulation crosses from year 0099 into 0100 with valid daily snapshots', async () => {
  const { result } = await runSimulation({ startDate: '0099-12-30', days: 5, profile: 'balanced' });
  assert.deepEqual(
    Array.from(result.days, day => day.date),
    ['0099-12-30', '0099-12-31', '0100-01-01', '0100-01-02', '0100-01-03']
  );
  assert.equal(result.summary.snapshots, 5);
  assert.equal(result.summary.idempotentDays, 5);
  assert.equal(result.summary.issueCount, 0);
  assert.equal(result.summary.healthPercent, 100);
});
