/* Noor — isolated day simulation runtime.
   Runs the real store engine in an opaque-origin iframe with no cloud sync. */
(function (global) {
  'use strict';

  var NativeDate = global.Date;
  var simulationDate = localDate(new NativeDate());

  function pad(value) { return String(value).padStart(2, '0'); }
  function localDate(value) {
    return String(value.getFullYear()).padStart(4, '0') + '-' + pad(value.getMonth() + 1) + '-' + pad(value.getDate());
  }
  function fixedTime() { return simulationDate + 'T12:00:00'; }

  function SimulationDate() {
    if (!new.target) return new NativeDate(fixedTime()).toString();
    var args = arguments.length ? Array.prototype.slice.call(arguments) : [fixedTime()];
    return Reflect.construct(NativeDate, args, new.target);
  }
  SimulationDate.prototype = NativeDate.prototype;
  Object.setPrototypeOf(SimulationDate, NativeDate);
  SimulationDate.now = function () { return new NativeDate(fixedTime()).getTime(); };
  SimulationDate.parse = NativeDate.parse;
  SimulationDate.UTC = NativeDate.UTC;

  global.Date = SimulationDate;
  global.NOOR_CLOUD_MODE = true;

  function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
    var parsed = new NativeDate(value + 'T12:00:00');
    return Number.isFinite(parsed.getTime()) && localDate(parsed) === value;
  }

  function seedDemo(store, startDate, days) {
    var endDate = store.addDays(startDate, Math.max(27, days - 1));
    store.setSettings({
      plan_start: startDate,
      cycle_start: startDate,
      rest_day: 6,
      barrier_cycle: 3,
      parallel_projects: 0
    });

    var goal = store.addGoal({
      title: 'بناء مسار تعلّم ثابت',
      schedule_mode: 'range',
      start_date: startDate,
      end_date: endDate,
      measure: 'تطبيق ما أتعلمه وإنتاج مخرجات ملموسة'
    });
    var project = store.addProject({
      name: 'مسار تطوير المهارة',
      type: 'عام',
      goal_id: goal.id,
      start_date: startDate,
      duration: Math.max(30, days),
      flow: 'sequence',
      color: '#777D61',
      notes: 'مشروع تجريبي لاختبار ترتيب المهام وتتابعها.'
    });
    store.addProjectTask(project.id, {
      title: 'تعلّم مفهوم جديد وطبّقه',
      days: '0,1,2,3,4,5,6',
      mode: 'sequence'
    });
    store.addProjectTask(project.id, {
      title: 'اكتب خلاصة قصيرة لما تعلّمته',
      days: '0,1,2,3,4,5,6',
      mode: 'sequence'
    });
    store.addProjectTask(project.id, {
      title: 'تطبيق عملي مستقل',
      days: '0,1,2,3,4,5,6',
      mode: 'parallel'
    });

    store.addProject({
      name: 'ترتيب مساحة العمل',
      type: 'عام',
      start_date: startDate,
      duration: Math.max(14, days),
      flow: 'parallel',
      color: '#A77559',
      notes: 'مشروع مستقل يعمل بالتوازي.'
    });

    store.addHabit({ title: 'حركة وتمرين 15 دقيقة', days: '0,1,2,3,4,5,6' });
    store.addHabit({ title: 'قراءة مركّزة', days: '0,1,2,3,4,5,6' });

    var barrier = store.addBarrierHost({ title: 'مواجهة التسويف' });
    store.addBarrierTask(barrier.id, {
      title: 'ابدأ بالمهمة التي تؤجلها',
      category: 'انضباط',
      days: '0,1,2,3,4,5,6'
    });

    store.addTask({
      title: 'مهمة مؤجلة من اليوم السابق',
      desc: 'تختبر المحاكاة كيف يتعامل النظام مع المهمة غير المكتملة.',
      date: store.addDays(startDate, -1)
    });
    store.addTask({
      title: 'تحديد أهم ثلاث أولويات',
      desc: 'مهمة يومية تجريبية لقياس نسبة الإنجاز.',
      date: startDate
    });
  }

  function completionRate(profile) {
    return ({ pressure: 0.25, balanced: 0.65, disciplined: 0.9 })[profile] || 0.65;
  }

  function completeSubtasks(store, taskId, items) {
    (items || []).forEach(function (item) {
      if (item.required === false || item.done) return;
      completeSubtasks(store, taskId, item.children || []);
      if (!item.done) store.toggleSubtask(taskId, item.id, true);
    });
  }

  function uniqueGeneratedRecords(data, date) {
    var tracked = ['project', 'study', 'project_habit', 'journal', 'rest', 'barrier'];
    var seen = Object.create(null);
    var duplicates = [];
    (data.tasks || []).forEach(function (task) {
      if (task.date !== date || tracked.indexOf(task.source) < 0) return;
      var key = task.source + ':' + String(task.src_id == null ? '' : task.src_id);
      if (seen[key]) duplicates.push(key);
      seen[key] = true;
    });
    var seenHabits = Object.create(null);
    (data.habit_occ || []).forEach(function (item) {
      if (item.date !== date) return;
      var key = String(item.habit_id);
      if (seenHabits[key]) duplicates.push('habit:' + key);
      seenHabits[key] = true;
    });
    return duplicates;
  }

  function simulate(request) {
    var store = global.NoorStore;
    if (!store) throw new Error('لم يتم تحميل محرك بيانات نور داخل مساحة المحاكاة.');
    var startDate = String(request.startDate || '');
    var days = Number(request.days);
    if (!validDate(startDate)) throw new Error('تاريخ بداية المحاكاة غير صالح.');
    if (!Number.isInteger(days) || days < 1 || days > 90) throw new Error('مدة المحاكاة يجب أن تكون بين يوم و90 يوماً.');
    /* Backfill legacy records against the requested simulated day, not the real device date. */
    simulationDate = startDate;
    if (request.snapshot) {
      var packed = JSON.stringify(request.snapshot);
      if (packed.length > 8 * 1024 * 1024) throw new Error('حجم نسخة البيانات كبير جداً لتشغيل المحاكاة بأمان.');
      store.restore(request.snapshot);
    } else {
      seedDemo(store, startDate, days);
    }

    var rate = completionRate(request.profile);
    var rows = [];
    var issues = [];
    var previousDate = '';
    /* Fractional credit keeps small daily lists close to the selected completion rate. */
    var taskCompletionCredit = 0;
    var habitCompletionCredit = 0;

    for (var index = 0; index < days; index++) {
      var date = store.addDays(startDate, index);
      if (previousDate && date !== store.addDays(previousDate, 1)) {
        issues.push({ date: date, message: 'انقطاع في تسلسل التواريخ.' });
      }
      previousDate = date;
      simulationDate = date;

      var initialDay = store.daily();
      var pendingTasks = initialDay.tasks.filter(function (task) { return !task.done; });
      var taskQuota = pendingTasks.length * rate + taskCompletionCredit;
      var targetTasks = Math.min(pendingTasks.length, Math.floor(taskQuota + 1e-9));
      taskCompletionCredit = taskQuota - targetTasks;
      var completed = 0;
      pendingTasks.slice(0, targetTasks).forEach(function (task) {
        try {
          completeSubtasks(store, task.id, task.subs);
          store.toggleTask(task.id, true);
          completed++;
        } catch (_) {
          /* A task blocked by its own required steps remains open in this scenario. */
        }
      });

      var pendingHabits = initialDay.habits.filter(function (habit) { return !habit.done; });
      var habitQuota = pendingHabits.length * rate + habitCompletionCredit;
      var targetHabits = Math.min(pendingHabits.length, Math.floor(habitQuota + 1e-9));
      habitCompletionCredit = habitQuota - targetHabits;
      pendingHabits.slice(0, targetHabits).forEach(function (habit) {
        store.toggleHabit(habit.id, true);
      });

      var completedDay = store.daily();
      var snapshotData = JSON.parse(store.exportData());
      var duplicates = uniqueGeneratedRecords(snapshotData, date);
      if (duplicates.length) {
        issues.push({ date: date, message: 'تكرار في السجلات اليومية: ' + duplicates.join('، ') });
      }

      var repeatedDay = store.daily();
      var idempotent = repeatedDay.meta.generated === 0 &&
        repeatedDay.tasks.length === completedDay.tasks.length &&
        repeatedDay.habits.length === completedDay.habits.length;
      if (!idempotent) issues.push({ date: date, message: 'إعادة فتح اليوم أنشأت سجلات إضافية.' });

      var taskDone = repeatedDay.tasks.filter(function (task) { return task.done; }).length;
      var taskPending = repeatedDay.tasks.length - taskDone;
      var habitDone = repeatedDay.habits.filter(function (habit) { return habit.done; }).length;
      var backlog = snapshotData.tasks.filter(function (task) {
        return !task.archived_at && !task.done && task.date < date;
      }).length;
      var dayStats = store.stats();

      rows.push({
        index: index,
        date: date,
        weekday: completedDay.weekday,
        isRest: completedDay.is_rest,
        isBarrier: completedDay.is_barrier,
        generated: initialDay.meta.generated,
        carried: initialDay.meta.carried,
        tasksTotal: repeatedDay.tasks.length,
        tasksDone: taskDone,
        tasksPending: taskPending,
        taskPercent: repeatedDay.tasks.length ? Math.round(taskDone / repeatedDay.tasks.length * 100) : 0,
        habitsTotal: repeatedDay.habits.length,
        habitsDone: habitDone,
        backlog: backlog,
        snapshotCount: store.getSnapshots().length,
        idempotent: idempotent,
        tasks: repeatedDay.tasks.slice(0, 12).map(function (task) {
          return { title: task.title, done: !!task.done, carried: !!task.carried, source: task.source };
        }),
        completedByScenario: completed,
        dayPercent: dayStats.today.pct
      });
    }

    var totalGenerated = rows.reduce(function (sum, row) { return sum + row.generated; }, 0);
    var totalCarried = rows.reduce(function (sum, row) { return sum + row.carried; }, 0);
    var totalDone = rows.reduce(function (sum, row) { return sum + row.tasksDone; }, 0);
    var totalPending = rows.reduce(function (sum, row) { return sum + row.tasksPending; }, 0);
    var restDays = rows.filter(function (row) { return row.isRest; }).length;
    var barrierDays = rows.filter(function (row) { return row.isBarrier; }).length;
    var idempotentDays = rows.filter(function (row) { return row.idempotent; }).length;
    var averageCompletion = rows.length
      ? Math.round(rows.reduce(function (sum, row) { return sum + row.taskPercent; }, 0) / rows.length)
      : 0;
    var snapshots = store.getSnapshots();
    var periodSnapshots = snapshots.filter(function (item) {
      return item.date >= startDate && item.date <= (rows.length ? rows[rows.length - 1].date : startDate);
    }).length;
    var historicalSnapshots = snapshots.length - periodSnapshots;
    if (periodSnapshots !== days) {
      issues.push({
        date: startDate,
        message: 'عدد اللقطات التاريخية داخل الفترة لا يطابق عدد أيام المحاكاة.'
      });
    }
    var totalChecks = rows.length * 3 + 1;

    return {
      startDate: startDate,
      endDate: rows.length ? rows[rows.length - 1].date : startDate,
      days: rows,
      summary: {
        days: rows.length,
        generated: totalGenerated,
        carried: totalCarried,
        completed: totalDone,
        pending: totalPending,
        restDays: restDays,
        barrierDays: barrierDays,
        averageCompletion: averageCompletion,
        idempotentDays: idempotentDays,
        checks: totalChecks,
        issues: issues,
        issueCount: issues.length,
        healthPercent: issues.length ? Math.max(0, 100 - Math.round(issues.length / Math.max(1, totalChecks) * 100)) : 100,
        projects: store.getProjects().length,
        goals: store.getGoals().length,
        habits: store.getHabits().length,
        snapshots: periodSnapshots,
        historicalSnapshots: historicalSnapshots
      },
      issues: issues
    };
  }

  global.addEventListener('message', function (event) {
    if (event.source !== global.parent) return;
    var request = event.data;
    if (!request || request.source !== 'noor-simulation-parent' || request.type !== 'run') return;
    try {
      if (global.NoorStore && global.NoorStore.ready && typeof global.NoorStore.ready.then === 'function') {
        global.NoorStore.ready.then(function () { send(true); }, function (error) { send(false, error); });
      } else {
        send(true);
      }
    } catch (error) {
      send(false, error);
    }

    function send(ready, error) {
      try {
        if (!ready) throw error || new Error('تعذر تهيئة محرك المحاكاة.');
        var result = simulate(request);
        global.parent.postMessage({
          source: 'noor-simulation-result',
          id: request.id,
          ok: true,
          result: result
        }, '*');
      } catch (failure) {
        global.parent.postMessage({
          source: 'noor-simulation-result',
          id: request.id,
          ok: false,
          error: String(failure && failure.message || failure)
        }, '*');
      }
    }
  });
})(window);
