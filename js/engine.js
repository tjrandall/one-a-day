window.OAD = window.OAD || {};

/**
 * Calculates and returns the pressure score for a given thread.
 * Delegates to the Thread domain object.
 */
OAD.pressure = function (thread, _suppressSideEffects, _visited) {
  if (!thread) return 0;
  if (typeof thread.getPressure === 'function') {
    return thread.getPressure(_suppressSideEffects, _visited);
  }
  return new window.OAD.Models.Thread(thread).getPressure(_suppressSideEffects, _visited);
};

OAD.getEisenhowerQuadrant = function (thread) {
  if (!thread) return 'Q4';
  if (typeof thread.getEisenhowerQuadrant === 'function') {
    return thread.getEisenhowerQuadrant();
  }
  return new window.OAD.Models.Thread(thread).getEisenhowerQuadrant();
};

OAD.suggestArea = function (title) {
  const lower = title.toLowerCase();
  for (const area in OAD.Config.areaKeywords) {
    const keywords = OAD.Config.areaKeywords[area];
    for (const keyword of keywords) {
      if (lower.indexOf(keyword.toLowerCase()) !== -1) {
        return area;
      }
    }
  }
  return OAD.Config.defaultArea || 'Personal Growth';
};

OAD.esc = function (str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

OAD.pressureClass = function (score) {
  var thresholds = (OAD.Config && OAD.Config.pressureThresholds) || { high: 60, mid: 30 };
  if (score >= thresholds.high) return 'p-high';
  if (score >= thresholds.mid)  return 'p-mid';
  return 'p-low';
};

OAD.daysUntil = function (dateStr) {
  if (!dateStr) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(dateStr);
  return Math.ceil((target - today) / 86400000);
};

OAD.formatDate = function (dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

OAD.formatTime = function (timeStr) {
  if (!timeStr) return '';
  const d = new Date('2000-01-01T' + timeStr + ':00');
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
};

// Combines a date string with an optional 'HH:MM' time into a real Date. No time set defaults
// to 23:59:59 of that date — this is what makes date-only threads behave exactly as before
// (not overdue until the calendar rolls to the next day), while a thread with a specific time
// becomes overdue the moment that time passes today, not at midnight.
OAD._combineDateTime = function (dateStr, timeStr) {
  if (!dateStr) return null;
  var t = (timeStr && /^\d{2}:\d{2}$/.test(timeStr)) ? timeStr + ':00' : '23:59:59';
  return new Date(dateStr + 'T' + t);
};

// Single source of truth for "is this thread's next action actually late right now" — replaces
// the next_action_date < todayStr string comparison duplicated across pressure(), the Daily
// View overdue buckets, and TOAT selection, so time-of-day awareness applies everywhere at once.
OAD.isActionOverdue = function (thread) {
  if (thread && typeof thread.isOverdue === 'function') {
    return thread.isOverdue();
  }
  var dt = OAD._combineDateTime(thread.next_action_date, thread.next_action_time);
  if (!dt) return false;
  return new window.OAD.Models.Thread(thread).isOverdue();
};

// Days-overdue equivalent, for pressure/label purposes. A thread with a specific time that's
// overdue same-day counts as at least 1 day overdue immediately — missing a hard-time
// commitment is already as serious as being "a day late," it shouldn't need to wait for the
// calendar to flip before pressure reflects that.
OAD.getOverdueDays = function (thread) {
  if (!thread) return 0;
  if (typeof thread.getDaysOverdue === 'function') {
    return thread.getDaysOverdue();
  }
  return new window.OAD.Models.Thread(thread).getDaysOverdue();
};

// "Has a hard external deadline, and it has passed" — deliberately distinct from
// isActionOverdue above (see Thread.isDeadlineOverdue()'s comment in js/models.js). Drives the
// "Overdue Tasks" bucket (OAD.Due.buckets) per ticket-overdue-filter-fix.md.
OAD.isDeadlineOverdue = function (thread) {
  if (thread && typeof thread.isDeadlineOverdue === 'function') {
    return thread.isDeadlineOverdue();
  }
  return new window.OAD.Models.Thread(thread).isDeadlineOverdue();
};

OAD.getDeadlineOverdueDays = function (thread) {
  if (!thread) return 0;
  if (typeof thread.getDeadlineDaysOverdue === 'function') {
    return thread.getDeadlineDaysOverdue();
  }
  return new window.OAD.Models.Thread(thread).getDeadlineDaysOverdue();
};

// Single source of truth for which children get nested under their parent's summary badge
// instead of listed flatly in the Overdue/Today/Week buckets.
//
// horizonStr (defaults to todayStr): a child is NEVER suppressed if it's overdue, or its
// next_action_date falls anywhere between today and horizonStr, inclusive. This used to be
// "overdue or due exactly today" only — which was a much worse bug than it looked: the This
// Week bucket's whole reason for existing is to surface things due in the next 7 days, so a
// child due in 2-6 days (not today, not overdue) was being suppressed out of the very list
// that exists to show it, with no compensating detail — the child-summary badge on the
// parent's row (below) shows only a subtask count + one "Next:" hint, and the parent itself
// often has no next_action_date of its own, so it may not render in This Week (or anywhere
// date-scoped) at all. Confirmed against real data: the two highest-pressure threads due that
// week (P85, P82) were both invisible in This Week this way. Callers pass their own bucket's
// horizon (e.g. the This Week bucket passes its own 7-days-out date) so "never suppress
// something this view exists to show" holds for whichever window is actually being rendered,
// while a child due well beyond that horizon (the original Bug 5 case) still safely nests
// under its parent's summary.
//
// focusUUID (optional): whatever OAD.getFocusUUID() currently returns is also never suppressed,
// for the same reason — Focus Now's selection functions don't consult this suppression rule at
// all, so without this exemption its own top pick could still slip past the horizon check in
// an edge case and be invisible in the very list it's supposedly summarized from.
OAD.computeSuppressedChildUUIDs = function (childrenByParentUUID, activeByUUID, todayStr, focusUUID, horizonStr) {
  var suppressed = new Set();
  var horizon = horizonStr || todayStr;
  Object.keys(childrenByParentUUID || {}).forEach(function (puuid) {
    var parent = activeByUUID[puuid];
    if (parent && parent.life_area === 'Patient') return;
    childrenByParentUUID[puuid].forEach(function (c) {
      if (OAD.isActionOverdue(c)) return;
      // A child whose own hard deadline has passed must stay individually visible for the
      // same reason an action-overdue child does — otherwise the deadline-based "Overdue
      // Tasks" bucket (OAD.Due.buckets, per ticket-overdue-filter-fix.md) could silently fold
      // a genuinely-overdue-by-deadline child into its parent's summary badge, reproducing the
      // exact Bug 4/5 failure mode this exemption list already exists to prevent — just for a
      // due-signal this function didn't know about yet.
      if (OAD.isDeadlineOverdue(c)) return;
      if (c.next_action_date && c.next_action_date <= horizon) return;
      if (focusUUID && c.uuid === focusUUID) return;
      suppressed.add(c.uuid);
    });
  });
  return suppressed;
};

// The uuid of whatever thread Focus Now is currently showing — the primary due-now/overdue
// pick if one exists, otherwise the "get ahead" upcoming suggestion. Centralized so every
// caller (rendering AND suppression) agrees on what "the current focus" means.
OAD.getFocusUUID = function (activeThreads) {
  var t = OAD.selectFocusThread(activeThreads) || OAD.selectFutureFocusSuggestion(activeThreads);
  return t ? t.uuid : null;
};

OAD.deadlineState = function (thread) {
  if (!thread) return null;
  if (typeof thread.getDeadlineState === 'function') {
    return thread.getDeadlineState();
  }
  return new window.OAD.Models.Thread(thread).getDeadlineState();
};

// ── Runway Risk — convergence check ──────────────────────────────────
// Separate signal type from pressure/deadlineState: not "how urgent does this feel," but
// "given where things actually sit in the pipeline, is the trajectory even mathematically
// capable of landing before the deadline." Additive, read-only — never writes anything.

OAD._classifyRunwayBenchmark = function (title) {
  var t = (title || '').toLowerCase();
  if (t.indexOf('federal') !== -1) return 'federal';
  if (t.indexOf('commercial') !== -1) return 'commercial';
  return null;
};

OAD._earliestActiveStage = function (trackThread) {
  var track = new window.OAD.Models.Track(trackThread);
  return track.getEarliestActiveStage();
};

OAD._estimateRemainingWeeks = function (stageIndex, benchmark) {
  // Temporary track to borrow the function for testing
  var track = new window.OAD.Models.Track({});
  track.getEarliestActiveStage = function() { return { stageIndex: stageIndex }; };
  return track.estimateRemainingWeeks(benchmark);
};

OAD.calculateRunwayRisk = function (goalThreadId) {
  var goalThread = OAD.getThread(goalThreadId);
  if (!goalThread || !goalThread.deadline) return null;

  var goalCtx = OAD.getGraphContext(goalThread.id);
  var categories = (goalCtx.enables || []).map(function (e) { return e.thread; }).filter(Boolean);

  var tracks = [];
  categories.forEach(function (category) {
    var categoryCtx = OAD.getGraphContext(category.id);
    var trackThreads = (categoryCtx.enables || []).map(function (e) { return e.thread; }).filter(Boolean);

    trackThreads.forEach(function (trackObj) {
      if (trackObj.status === 'closed') return;
      var track = new window.OAD.Models.Track(trackObj);
      var result = track.calculateRunwayRisk(goalThread);
      if (result) {
        result.categoryTitle = category.title;
        tracks.push(result);
      }
    });
  });

  return {
    deadline: goalThread.deadline,
    tracks: tracks,
    anyAtRisk: tracks.some(function (t) { return t.atRisk; })
  };
};

OAD._DAY_NAMES = (OAD.Config && OAD.Config.dayNames) || ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Today's date as a local-calendar-day string. Zeroes to local midnight before converting
// to ISO — plain `new Date().toISOString().slice(0,10)` converts the current instant
// straight to UTC, so once local time is late enough in the evening that UTC has already
// rolled to the next date, it silently returns tomorrow's date instead of today's. This bit
// Focus Now specifically (selectFocusThread/focusReason both did the unsafe conversion),
// while the dashboard/"This Week" views were already safe via this same zero-then-convert
// pattern — hence the same thread showing "due today" in one widget and its correct date in
// the other.
OAD.todayStr = function () {
  var d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString().slice(0, 10);
};

// One repeat rule for habits and cadences. A habit is a check-in against the
// rule. A cadence is an obligation against the same rule. next_due is the only
// next-occurrence field. Dates are local calendar days: arithmetic never goes
// through toISOString, which would shift the day east of UTC.
OAD.Repeat = (function () {
  var YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

  function parseDate(s) {
    if (typeof s !== 'string') return null;
    var m = YMD.exec(s);
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    var dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    return dt;
  }

  function formatDate(dt) {
    var y = dt.getFullYear();
    var mo = dt.getMonth() + 1;
    var d = dt.getDate();
    return y + '-' + (mo < 10 ? '0' : '') + mo + '-' + (d < 10 ? '0' : '') + d;
  }

  function addDays(dt, n) {
    var x = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
    x.setDate(x.getDate() + n);
    return x;
  }

  function shiftMonth(dt, n) {
    var m = dt.getMonth() + n;
    var y = dt.getFullYear() + Math.floor(m / 12);
    m = ((m % 12) + 12) % 12;
    return { y: y, m: m };
  }

  function monthSlot(y, m, monthDay) {
    if (monthDay === 'last') return new Date(y, m + 1, 0);
    var last = new Date(y, m + 1, 0).getDate();
    var d = monthDay > last ? last : monthDay;
    return new Date(y, m, d);
  }

  function dayNumber(dt) {
    return Math.round(Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate()) / 86400000);
  }

  function weeksBetween(a, b) {
    var aWeek = dayNumber(a) - a.getDay();
    var bWeek = dayNumber(b) - b.getDay();
    return Math.round((bWeek - aWeek) / 7);
  }

  function ordinal(n) {
    var v = n % 100;
    if (v >= 11 && v <= 13) return n + 'th';
    switch (n % 10) {
      case 1: return n + 'st';
      case 2: return n + 'nd';
      case 3: return n + 'rd';
      default: return n + 'th';
    }
  }

  function dayNames() {
    return OAD._DAY_NAMES || ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  }

  function parse(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var every = parseInt(raw.every, 10);
    if (!isFinite(every) || every < 1 || every > 365) return null;
    if (raw.unit !== 'day' && raw.unit !== 'week' && raw.unit !== 'month') return null;
    var days = [];
    if (raw.unit === 'week' && Array.isArray(raw.days_of_week)) {
      var seen = {};
      raw.days_of_week.forEach(function (d) {
        var n = parseInt(d, 10);
        if (n >= 0 && n <= 6 && !seen[n]) { seen[n] = true; days.push(n); }
      });
      days.sort(function (a, b) { return a - b; });
    }
    var monthDay = 1;
    if (raw.unit === 'month') {
      if (raw.month_day === 'last') monthDay = 'last';
      else {
        var md = parseInt(raw.month_day, 10);
        monthDay = (md >= 1 && md <= 31) ? md : 1;
      }
    }
    var ends = null;
    if (typeof raw.ends === 'string' && YMD.test(raw.ends)) ends = raw.ends;
    return {
      every: every,
      unit: raw.unit,
      days_of_week: days,
      month_day: monthDay,
      anchor: raw.anchor === 'completed' ? 'completed' : 'schedule',
      ends: ends
    };
  }

  function fromLegacy(thread) {
    if (!thread) return null;
    if (thread.thread_kind === 'habit') {
      var f = thread.frequency;
      if (f === 'custom') return null;
      if (f === 'every-other-day') return parse({ every: 2, unit: 'day', anchor: 'schedule' });
      if (f === 'weekly') return parse({ every: 1, unit: 'week', anchor: 'schedule' });
      if (f === 'every workday') return parse({ every: 1, unit: 'week', days_of_week: [1, 2, 3, 4, 5], anchor: 'schedule' });
      return parse({ every: 1, unit: 'day', anchor: 'schedule' });
    }
    if (thread.thread_kind === 'cadence') {
      var r = thread.recurrence;
      if (r === 'custom' || !r) return null;
      if (r === 'monthly-1st') return parse({ every: 1, unit: 'month', month_day: 1, anchor: 'schedule' });
      if (r === 'monthly-15th') return parse({ every: 1, unit: 'month', month_day: 15, anchor: 'schedule' });
      if (r === 'monthly-last') return parse({ every: 1, unit: 'month', month_day: 'last', anchor: 'schedule' });
      if (r === 'weekly') return parse({ every: 1, unit: 'week', anchor: 'completed' });
      if (r === 'weekly-days') return parse({ every: 1, unit: 'week', days_of_week: thread.days_of_week || [], anchor: 'schedule' });
      return null;
    }
    return null;
  }

  function honorEnd(rule, dt) {
    if (!dt) return null;
    var text = formatDate(dt);
    if (rule.ends && text > rule.ends) return null;
    return text;
  }

  function nextAfter(rule, fromStr) {
    rule = parse(rule);
    var from = parseDate(fromStr);
    if (!rule || !from) return null;
    var next = null;
    if (rule.unit === 'day') {
      next = addDays(from, rule.every);
    } else if (rule.unit === 'week' && !rule.days_of_week.length) {
      next = addDays(from, 7 * rule.every);
    } else if (rule.unit === 'week') {
      var limit = rule.every * 7 + 7;
      for (var i = 1; i <= limit; i++) {
        var candidate = addDays(from, i);
        if (rule.days_of_week.indexOf(candidate.getDay()) === -1) continue;
        if (weeksBetween(from, candidate) % rule.every === 0) { next = candidate; break; }
      }
    } else if (rule.unit === 'month') {
      var shifted = shiftMonth(from, rule.every);
      next = monthSlot(shifted.y, shifted.m, rule.month_day);
    }
    return honorEnd(rule, next);
  }

  function firstOnOrAfter(rule, dateStr) {
    rule = parse(rule);
    var date = parseDate(dateStr);
    if (!rule || !date) return null;
    var slot = null;
    if (rule.unit === 'day' || (rule.unit === 'week' && !rule.days_of_week.length)) {
      slot = date;
    } else if (rule.unit === 'week') {
      var limit = rule.every * 7 + 7;
      for (var i = 0; i <= limit; i++) {
        var candidate = addDays(date, i);
        if (rule.days_of_week.indexOf(candidate.getDay()) === -1) continue;
        if (weeksBetween(date, candidate) % rule.every === 0) { slot = candidate; break; }
      }
    } else if (rule.unit === 'month') {
      var here = monthSlot(date.getFullYear(), date.getMonth(), rule.month_day);
      if (here >= date) slot = here;
      else {
        var shifted = shiftMonth(date, rule.every);
        slot = monthSlot(shifted.y, shifted.m, rule.month_day);
      }
    }
    return honorEnd(rule, slot);
  }

  function previousSlot(rule, nextDueStr) {
    rule = parse(rule);
    var due = parseDate(nextDueStr);
    if (!rule || !due) return null;
    if (rule.unit === 'day') return formatDate(addDays(due, -rule.every));
    if (rule.unit === 'week' && !rule.days_of_week.length) return formatDate(addDays(due, -7 * rule.every));
    if (rule.unit === 'week') {
      var limit = rule.every * 7 + 7;
      for (var i = 1; i <= limit; i++) {
        var candidate = addDays(due, -i);
        if (rule.days_of_week.indexOf(candidate.getDay()) === -1) continue;
        if (weeksBetween(candidate, due) % rule.every === 0) return formatDate(candidate);
      }
      return null;
    }
    var shifted = shiftMonth(due, -rule.every);
    return formatDate(monthSlot(shifted.y, shifted.m, rule.month_day));
  }

  function advanceOnDone(rule, slotStr, todayStr) {
    rule = parse(rule);
    if (!rule || !slotStr) return null;
    var next = nextAfter(rule, slotStr);
    var guard = 0;
    while (next && todayStr && next <= todayStr && guard < 400) {
      next = nextAfter(rule, next);
      guard++;
    }
    return next;
  }

  function label(rule) {
    rule = parse(rule);
    if (!rule) return 'Set a repeat';
    var text;
    if (rule.unit === 'day') {
      text = rule.every === 1 ? 'Every day' : ('Every ' + rule.every + ' days');
    } else if (rule.unit === 'week') {
      var names = dayNames();
      var days = rule.days_of_week;
      var dayLabel = days.map(function (d) { return names[d]; }).join(', ');
      var weekday = days.length === 5 && days.join(',') === '1,2,3,4,5';
      if (rule.every === 1 && weekday) text = 'Every weekday';
      else if (rule.every === 1 && days.length) text = 'Every ' + dayLabel;
      else if (rule.every === 1) text = 'Every week';
      else if (days.length) text = 'Every ' + rule.every + ' weeks on ' + dayLabel;
      else text = 'Every ' + rule.every + ' weeks';
    } else {
      var when = rule.month_day === 'last' ? 'the last day' : ('the ' + ordinal(rule.month_day));
      text = rule.every === 1 ? ('Monthly on ' + when) : ('Every ' + rule.every + ' months on ' + when);
    }
    if (rule.ends) text += ' until ' + rule.ends;
    return text;
  }

  function changeNote(before, after) {
    var b = parse(before);
    var a = parse(after);
    if (!a && !b) return '';
    if (!!a === !!b && label(b) === label(a)) return '';
    if (!a) return 'Repeat cleared.';
    return 'Repeat set to ' + label(a) + '.';
  }

  // openedRaw is the rule the form showed when it opened. A title save that
  // leaves those controls alone keeps the stored rule and the stored next_due.
  // A typed next_due wins even when the rule also changed.
  function commit(thread, raw, typedNextDue, dateTouched, openedRaw) {
    var formRule = parse(raw);
    var openedRule = parse(openedRaw);
    var storedRule = parse(thread && thread.repeat);
    var formChanged = JSON.stringify(formRule) !== JSON.stringify(openedRule);
    var parsed = formChanged ? formRule : storedRule;
    var next = thread ? (thread.next_due || null) : null;
    if (dateTouched) next = typedNextDue || null;
    else if (formChanged) next = parsed ? firstOnOrAfter(parsed, OAD.todayStr()) : next;
    var days = thread && Array.isArray(thread.days_of_week) ? thread.days_of_week.slice() : [];
    if (parsed && parsed.unit === 'week') days = parsed.days_of_week.slice();
    return {
      repeat: parsed,
      next_due: next,
      days_of_week: days,
      note: changeNote(storedRule, parsed)
    };
  }

  function ensure(thread) {
    if (!thread) return null;
    if (thread.thread_kind !== 'habit' && thread.thread_kind !== 'cadence') return null;
    var parsed = parse(thread.repeat);
    if (!parsed) parsed = fromLegacy(thread);
    if (parsed) {
      thread.repeat = parsed;
      if (parsed.unit === 'week') thread.days_of_week = parsed.days_of_week.slice();
      if (!thread.next_due) thread.next_due = firstOnOrAfter(parsed, OAD.todayStr());
    } else {
      thread.repeat = null;
    }
    return thread.repeat;
  }

  return {
    parse: parse,
    fromLegacy: fromLegacy,
    ensure: ensure,
    nextAfter: nextAfter,
    previousSlot: previousSlot,
    firstOnOrAfter: firstOnOrAfter,
    advanceOnDone: advanceOnDone,
    label: label,
    changeNote: changeNote,
    commit: commit
  };
})();

// Weekdays on an ordinary thread, expanded into one thread per day.
// Repeat.ensure still ignores anything that is not a habit or a cadence,
// so the template does not grow a next_due. Generate is the only writer.
OAD.Schedule = {
  ruleFromDays: function (days) {
    if (!OAD.Repeat) return null;
    var rule = OAD.Repeat.parse({
      every: 1,
      unit: 'week',
      days_of_week: days || [],
      anchor: 'schedule'
    });
    if (!rule || !rule.days_of_week.length) return null;
    return rule;
  },

  checkedDays: function (thread) {
    var rule = thread && OAD.Repeat && OAD.Repeat.parse(thread.repeat);
    if (rule && rule.unit === 'week' && rule.days_of_week.length) return rule.days_of_week.slice();
    if (!thread || !Array.isArray(thread.days_of_week)) return [];
    return thread.days_of_week.map(function (d) { return parseInt(d, 10); }).filter(function (n) {
      return n >= 0 && n <= 6;
    });
  },

  _isDate: function (value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var p = value.split('-');
    var y = Number(p[0]);
    var m = Number(p[1]);
    var d = Number(p[2]);
    var dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  },

  dates: function (rule, start, end) {
    var out = [];
    if (!OAD.Repeat || !rule || !OAD.Schedule._isDate(start) || !OAD.Schedule._isDate(end) || start > end) return out;
    var cursor = OAD.Repeat.firstOnOrAfter(rule, start);
    var guard = 0;
    while (cursor && cursor <= end && guard < 4000) {
      out.push(cursor);
      var next = OAD.Repeat.nextAfter(rule, cursor);
      if (!next || next <= cursor) break;
      cursor = next;
      guard++;
    }
    return out;
  },

  exceptionsInRange: function (exceptions, start, end) {
    var seen = {};
    var out = [];
    (exceptions || []).forEach(function (ex) {
      if (!ex) return;
      var date = ex.date || '';
      var title = String(ex.title || '').trim();
      if (!OAD.Schedule._isDate(date) || !title) return;
      if (start && date < start) return;
      if (end && date > end) return;
      if (seen[date]) return;
      seen[date] = true;
      out.push({ date: date, title: title });
    });
    return out;
  },

  _marked: function (templateUuid, date) {
    return (OAD.DB.threads || []).some(function (thread) {
      if (!thread) return false;
      var meta = thread.metadata || {};
      if (meta.generated_from === templateUuid && meta.generated_date === date) return true;
      if (thread.parent_uuid === templateUuid && thread.next_action_date === date) return true;
      return false;
    });
  },

  plan: function (template, start, end, exceptions) {
    var result = { work: [], holidays: [], skippedWork: [], skippedHolidays: [] };
    if (!template || !template.uuid) return result;
    if (!OAD.Schedule._isDate(start) || !OAD.Schedule._isDate(end) || start > end) return result;
    var rule = OAD.Repeat && OAD.Repeat.parse(template.repeat);
    if (!rule || rule.unit !== 'week' || !rule.days_of_week.length) return result;
    var holidayList = OAD.Schedule.exceptionsInRange(exceptions, start, end);
    var holidayOn = {};
    holidayList.forEach(function (ex) { holidayOn[ex.date] = ex; });
    OAD.Schedule.dates(rule, start, end).forEach(function (date) {
      if (holidayOn[date]) return;
      if (OAD.Schedule._marked(template.uuid, date)) result.skippedWork.push(date);
      else result.work.push(date);
    });
    holidayList.forEach(function (ex) {
      if (OAD.Schedule._marked(template.uuid, ex.date)) result.skippedHolidays.push(ex);
      else result.holidays.push(ex);
    });
    return result;
  },

  _countPhrase: function (n, singular, plural) {
    return n + ' ' + (n === 1 ? singular : plural);
  },

  // Tue 12/1. The date is part of the title so a month of work days is not
  // twenty copies of the template, which CHE-010 reports as duplicates.
  dayLabel: function (date) {
    if (!OAD.Schedule._isDate(date)) return '';
    var p = date.split('-');
    var dt = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    var names = OAD._DAY_NAMES || ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return names[dt.getDay()] + ' ' + (dt.getMonth() + 1) + '/' + dt.getDate();
  },

  dayTitle: function (base, date) {
    var title = String(base || '').trim() || 'Work day';
    var label = OAD.Schedule.dayLabel(date);
    if (!label || title.slice(-label.length) === label) return title;
    return title + ' — ' + label;
  },

  // A generated day that still wears the template title gets the date.
  // A holiday keeps the title that was typed. An edited title stays edited.
  retitleCopies: function (threads) {
    var byUuid = {};
    (threads || []).forEach(function (thread) {
      if (thread && thread.uuid) byUuid[thread.uuid] = thread;
    });
    (threads || []).forEach(function (thread) {
      if (!thread || !thread.metadata) return;
      var from = thread.metadata.generated_from;
      var date = thread.metadata.generated_date;
      if (!from || !date || thread.day_impact === 'full') return;
      var parent = byUuid[from];
      if (!parent) return;
      var base = String(parent.title || '').trim();
      if (!base || thread.title !== base) return;
      var next = OAD.Schedule.dayTitle(base, date);
      if (!next || next === thread.title) return;
      thread.title = next;
      if (Array.isArray(thread.evolution_log)) {
        thread.evolution_log.push({
          date: (typeof OAD.todayStr === 'function') ? OAD.todayStr() : date,
          note: 'Title set to the day so it is not a duplicate of the schedule.'
        });
      }
    });
  },

  generate: function (template, start, end, exceptions) {
    var planned = OAD.Schedule.plan(template, start, end, exceptions);
    var created = [];
    var suppressed = OAD._suppressSaveDB;
    OAD._suppressSaveDB = true;
    try {
      planned.work.forEach(function (date) {
        var spec = {
          title: OAD.Schedule.dayTitle(template.title, date),
          status: 'open',
          priority: template.priority || 'medium',
          parent_uuid: template.uuid,
          next_action_date: date,
          day_impact: 'normal',
          deadline: null,
          repeat: null,
          days_of_week: [],
          thread_kind: null,
          next_due: null,
          metadata: { generated_from: template.uuid, generated_date: date }
        };
        if (template.life_area) spec.life_area = template.life_area;
        var thread = OAD.addThread(OAD.makeThread(spec));
        if (typeof OAD.syncParentEdge === 'function') OAD.syncParentEdge(thread, null);
        created.push(thread);
      });
      planned.holidays.forEach(function (ex) {
        var spec = {
          title: ex.title,
          status: 'open',
          priority: template.priority || 'medium',
          parent_uuid: null,
          next_action_date: ex.date,
          day_impact: 'full',
          deadline: null,
          repeat: null,
          days_of_week: [],
          thread_kind: null,
          next_due: null,
          metadata: { generated_from: template.uuid, generated_date: ex.date }
        };
        if (template.life_area) spec.life_area = template.life_area;
        created.push(OAD.addThread(OAD.makeThread(spec)));
      });
      if (created.length && OAD.Capacity && OAD.Capacity.syncEdges) OAD.Capacity.syncEdges();
    } finally {
      OAD._suppressSaveDB = suppressed;
    }
    if (created.length && template.id != null && typeof OAD.addEvolution === 'function') {
      var parts = [];
      if (planned.work.length) parts.push(OAD.Schedule._countPhrase(planned.work.length, 'work day', 'work days'));
      if (planned.holidays.length) parts.push(OAD.Schedule._countPhrase(planned.holidays.length, 'holiday', 'holidays'));
      OAD.addEvolution(template.id, 'Generated ' + parts.join(' and ') + ' from ' + start + ' through ' + end + '.');
    } else if (created.length && typeof OAD.saveDB === 'function') {
      OAD.saveDB();
    }
    return {
      created: created,
      work: planned.work,
      holidays: planned.holidays,
      skippedWork: planned.skippedWork,
      skippedHolidays: planned.skippedHolidays
    };
  }
};

OAD.nextCadenceDue = function (recurrence, fromDate, daysOfWeek) {
  var suffix = (OAD.Config && OAD.Config.timeSuffix) || 'T00:00:00';

  const ref = fromDate ? new Date(fromDate + suffix) : new Date();
  ref.setHours(0, 0, 0, 0);
  const y = ref.getFullYear();
  const m = ref.getMonth();

  // Recurrence values are schema constants (OAD.RECURRENCES in data.js, the cadence form's
  // <select> options) not config — see the note on OAD.Config in config.js for why.
  if (recurrence === 'monthly-1st')  return new Date(y, m + 1, 1).toISOString().slice(0, 10);
  if (recurrence === 'monthly-15th') {
    const candidate = new Date(y, m, 15);
    return (candidate > ref ? candidate : new Date(y, m + 1, 15)).toISOString().slice(0, 10);
  }
  if (recurrence === 'monthly-last') return new Date(y, m + 2, 0).toISOString().slice(0, 10);
  if (recurrence === 'weekly') {
    const next = new Date(ref);
    next.setDate(next.getDate() + 7);
    return next.toISOString().slice(0, 10);
  }
  if (recurrence === 'weekly-days') {
    const days = (daysOfWeek || []).filter(function (d) { return d >= 0 && d <= 6; });
    if (!days.length) {
      const next = new Date(ref);
      next.setDate(next.getDate() + 7);
      return next.toISOString().slice(0, 10);
    }
    // Walk forward from the day after `ref` — next due is always strictly after fromDate.
    for (let i = 1; i <= 7; i++) {
      const candidate = new Date(ref);
      candidate.setDate(candidate.getDate() + i);
      if (days.indexOf(candidate.getDay()) !== -1) return candidate.toISOString().slice(0, 10);
    }
  }
  return null;
};

OAD.prevCadenceDue = function (recurrence, daysOfWeek) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const y = today.getFullYear();
  const m = today.getMonth();
  const d = today.getDate();

  if (recurrence === 'monthly-1st')  return new Date(y, m, 1).toISOString().slice(0, 10);
  if (recurrence === 'monthly-15th') {
    return d >= 15
      ? new Date(y, m, 15).toISOString().slice(0, 10)
      : new Date(y, m - 1, 15).toISOString().slice(0, 10);
  }
  if (recurrence === 'monthly-last') return new Date(y, m, 0).toISOString().slice(0, 10);
  if (recurrence === 'weekly') {
    const prev = new Date(today);
    prev.setDate(prev.getDate() - 7);
    return prev.toISOString().slice(0, 10);
  }
  if (recurrence === 'weekly-days') {
    const days = (daysOfWeek || []).filter(function (dw) { return dw >= 0 && dw <= 6; });
    if (!days.length) return null;
    // Walk backward from today (inclusive) to find the most recent matching weekday.
    for (let i = 0; i <= 6; i++) {
      const candidate = new Date(today);
      candidate.setDate(candidate.getDate() - i);
      if (days.indexOf(candidate.getDay()) !== -1) return candidate.toISOString().slice(0, 10);
    }
  }
  return null;
};

// Human-readable recurrence label. A parsed repeat rule wins. Objects that
// still only have the old token keep the weekly-days expansion.
OAD.formatRecurrence = function (c) {
  if (c && OAD.Repeat) {
    var rule = OAD.Repeat.parse(c.repeat);
    if (rule) return OAD.Repeat.label(rule);
  }
  if (c && c.recurrence === 'weekly-days' && (c.days_of_week || []).length) {
    const sorted = c.days_of_week.slice().sort(function (a, b) { return a - b; });
    return 'weekly-days (' + sorted.map(function (d) { return OAD._DAY_NAMES[d]; }).join(', ') + ')';
  }
  return c ? c.recurrence : '';
};

// Returns bidirectional graph context for a thread.
// blocks[]   — threads this thread is blocking (outbound blocks edges)
// blockedBy[] — threads blocking this one (reverse lookup: other threads' blocks edges pointing here)
// enables[], relates[] — other outbound edge types
OAD.getGraphContext = function (threadId) {
  var thread = OAD.getThread(threadId);
  if (!thread) return { blocks: [], blockedBy: [], enables: [], relates: [] };
  if (typeof thread.getGraphContext === 'function') {
    return thread.getGraphContext();
  }
  return new window.OAD.Models.Thread(thread).getGraphContext();
};

// Returns life-area heat data: [{name, count, avgPressure, stalled}] sorted by avgPressure desc.
OAD.getLifeAreaHeat = function () {
  var collection = new window.OAD.Models.ThreadCollection(OAD.DB.threads || []);
  return collection.getLifeAreaHeat();
};

// Selects the single highest-priority actionable thread for the "Focus Now" card.
// Prefers threads with a next action set; falls back to highest pressure overall.
OAD.isBlocked = function (thread) {
  if (!thread) return false;
  if (typeof thread.isBlocked === 'function') {
    return thread.isBlocked();
  }
  return new window.OAD.Models.Thread(thread).isBlocked();
};

// Graph Views — pure predicate matching a thread against a saved view's field filters + optional edge rule.
OAD.matchesSavedView = function (thread, view) {
  if (!thread || !view) return false;
  if (view.statuses && view.statuses.length && view.statuses.indexOf(thread.status) === -1) return false;
  if (view.priorities && view.priorities.length && view.priorities.indexOf(thread.priority) === -1) return false;
  if (view.life_areas && view.life_areas.length && view.life_areas.indexOf(thread.life_area) === -1) return false;
  if (view.edge_rule && view.edge_rule.type) {
    var ctx = OAD.getGraphContext(thread.id);
    switch (view.edge_rule.type) {
      case 'blocked_by_open':
        // ctx.blockedBy holds raw Thread objects (unlike ctx.blocks/enables/relates, which are wrapped {label,uuid,thread}).
        if (!(ctx.blockedBy || []).some(function (b) { return b.status !== 'closed'; })) return false;
        break;
      case 'has_blocks':
        if (!(ctx.blocks || []).length) return false;
        break;
      case 'no_blockers':
        if ((ctx.blockedBy || []).length) return false;
        break;
    }
  }
  return true;
};

// Graph Views — filters threads against a saved view, then sorts by its sort_field/sort_dir.
OAD.applySavedView = function (threads, view) {
  var list = (threads || []).filter(function (t) { return OAD.matchesSavedView(t, view); });
  var field = (view && view.sort_field) || 'pressure';
  var dir = (view && view.sort_dir === 'asc') ? 1 : -1;
  list.sort(function (a, b) {
    var av, bv;
    if (field === 'pressure') { av = OAD.pressure(a); bv = OAD.pressure(b); }
    else if (field === 'deadline' || field === 'next_action_date') { av = a[field] || '9999-99-99'; bv = b[field] || '9999-99-99'; }
    else { av = (a.title || '').toLowerCase(); bv = (b.title || '').toLowerCase(); }
    if (av < bv) return -dir;
    if (av > bv) return dir;
    return 0;
  });
  return list;
};

// activeThreads (optional): a precomputed, pressure-scored active-thread list (the shape
// OAD.Due.activeThreads() returns). Pass it when the caller already has one, so this doesn't
// trigger a second full pressure-scoring pass over every active thread; omit it to have this
// compute its own (behavior-identical to always omitting it).
OAD.selectFocusThread = function (activeThreads) {
  var todayStr = OAD.todayStr();
  var isWaitingActioned = function (t) { return t.status === 'waiting' && t.user_action_complete; };
  var allActive = activeThreads || OAD.Due.activeThreads();
  var byScoreDesc = function (a, b) { return b._score - a._score; };

  // Focus Now means "what should I work on right now" — scope to today + overdue first.
  // Previously this sorted the ENTIRE active backlog by raw pressure with no date filter at
  // all, so a thread due next week could outrank something due today just by having a higher
  // pressure score anywhere in the backlog.
  var dueNow = allActive.filter(function (t) { return t.next_action_date && t.next_action_date <= todayStr; });

  // Primary: not blocked, not waiting+actioned
  var candidates = dueNow
    .filter(function (t) { return !OAD.isBlocked(t) && !isWaitingActioned(t); })
    .slice()
    .sort(byScoreDesc);

  // Secondary: allow blocked threads (still excludes waiting+actioned)
  if (!candidates.length) {
    candidates = dueNow
      .filter(function (t) { return !isWaitingActioned(t); })
      .slice()
      .sort(byScoreDesc);
  }

  // Last resort: include waiting+actioned threads if nothing else qualifies
  if (!candidates.length) {
    candidates = dueNow.slice().sort(byScoreDesc);
  }

  if (!candidates.length) return null;
  var actionable = candidates.filter(function (t) { return t.next_action || t.next_action_date; });
  return actionable.length ? actionable[0] : candidates[0];
};

// When nothing is due today or overdue, Focus Now has nothing to actively recommend — but
// offers the nearest upcoming item as an optional "get ahead" suggestion, distinct from an
// actual recommendation. Nearest date first, tie-broken by pressure. Mirrors the spirit of
// TOAT's celebrate-when-empty pattern: an empty Focus Now is good news, not a dead end.
// activeThreads (optional): see OAD.selectFocusThread's header comment — same deduplication
// purpose.
OAD.selectFutureFocusSuggestion = function (activeThreads) {
  var todayStr = OAD.todayStr();
  var allActive = activeThreads || OAD.Due.activeThreads();
  var upcoming = allActive.filter(function (t) { return t.next_action_date && t.next_action_date > todayStr; });
  if (!upcoming.length) return null;
  upcoming = upcoming.slice().sort(function (a, b) {
    if (a.next_action_date !== b.next_action_date) return a.next_action_date < b.next_action_date ? -1 : 1;
    return b._score - a._score;
  });
  return upcoming[0];
};

// Builds a human-readable reason string explaining why a thread is the focus.
OAD.focusReason = function (t) {
  var todayStr = OAD.todayStr();
  var parts = [];
  var s = (OAD.Config && OAD.Config.focusReasonStrings) || {};
  
  if (t.status === 'stalled')  parts.push(s.stalled || 'stalled');
  if (t.status === 'waiting' && t.user_action_complete) parts.push(s.ballInCourt || 'ball in their court');
  else if (t.status === 'waiting') parts.push(s.waitingOnResponse || 'waiting on response');
  
  if (OAD.isActionOverdue(t)) {
    parts.push(OAD.getOverdueDays(t) + (s.overdueSuffix || 'd overdue'));
  } else if (OAD.TemporalStatus.isDueToday(t, new Date())) {
    parts.push((s.dueToday || 'due today') + (t.next_action_time ? (s.at || ' at ') + OAD.formatTime(t.next_action_time) : ''));
  }
  
  if (!t.assumption_verified && t.current_assumption) parts.push(s.unverifiedAssumption || 'unverified assumption');
  
  var ctx = OAD.getGraphContext(t.id);
  if (ctx.blocks.length)     parts.push((s.blockingPrefix || 'blocking ') + ctx.blocks.length + (ctx.blocks.length !== 1 ? (s.threadPlural || ' threads') : (s.threadSingular || ' thread')));
  if (ctx.blockedBy.length)  parts.push((s.blockedByPrefix || 'blocked by ') + ctx.blockedBy.length + (ctx.blockedBy.length !== 1 ? (s.threadPlural || ' threads') : (s.threadSingular || ' thread')));
  
  var ds = OAD.deadlineState(t);
  if (ds && !ds.onTrack)     parts.push(ds.behindBy + (ds.behindBy !== 1 ? (s.sessionPlural || ' sessions') : (s.sessionSingular || ' session')) + (s.behindDeadlineSuffix || ' behind deadline'));
  else if (ds && ds.daysRemaining <= 7) parts.push((s.deadlineInPrefix || 'deadline in ') + ds.daysRemaining + (s.daysSuffix || 'd'));
  
  if (window.OAD && OAD.Config && OAD.Config.demoMode && OAD._demoRole && OAD.isOffDay && t.next_action_date) {
    if (OAD.isOffDay(t.next_action_date, OAD._demoRole)) {
      parts.push(s.shiftCollision || '⚠ SHIFT COLLISION');
    }
  }
  
  return parts.join(s.separator || ' · ') || t.priority + (s.prioritySuffix || ' priority');
};

// Returns the sum of pressure scores for all active threads (demo-scoped, excluding
// dormant/inbox — same definition as everywhere else via OAD.Due.activeThreadsRaw) whose
// next_action_date matches dateStr. Uses pressure(t, true) — the _suppressSideEffects flag
// prevents getDayLoad from being called recursively, giving a stable base score for each peer
// thread. Must consume the RAW (unscored) active list, never OAD.Due.activeThreads() — that
// calls OAD.pressure() unsuppressed on every thread, which would call back into getDayLoad
// and recurse infinitely.
OAD.getDayLoad = function (dateStr) {
  var collection = new window.OAD.Models.ThreadCollection(OAD.DB.threads || []);
  return collection.getDayLoad(dateStr);
};

// Mechanical score for how far a tendency-evidence cluster sits past the minimum evidentiary bar
// (OAD.Config.personaPromotionThresholds) — NOT a calibrated probability the trait is true, and
// deliberately not named "confidence" for that reason. Computed entirely from ledger counts; the
// LLM never sees or produces this number, so a reader always knows this specific figure is real
// arithmetic over real data, not model interpretation.
//
// min(), not average, across the three dimensions: a cluster that's huge on occurrence_count and
// span_days but sits at exactly the floor on distinct_thread_count is precisely the "one hard
// thread, not a real tendency" case this whole design exists to catch. An average would let two
// strong dimensions paper over one weak one; min() means the weakest dimension always caps the
// score. Saturates at 2x each threshold (comfortably past the bar, not "more must mean truer") —
// exactly at the gate, every ratio is 0.5, so a cluster that just barely cleared reads 0.5, not
// some falsely precise 0.72.
OAD.tendencyEvidenceStrength = function (occurrenceCount, distinctThreadCount, spanDays, thresholds) {
  var t = thresholds || (OAD.Config && OAD.Config.personaPromotionThresholds) || { minOccurrences: 3, minDistinctThreads: 2, minSpanDays: 14 };
  function ratio(value, threshold) {
    if (!threshold) return 0;
    return Math.max(0, Math.min(1, value / (threshold * 2)));
  }
  return Math.min(
    ratio(occurrenceCount, t.minOccurrences),
    ratio(distinctThreadCount, t.minDistinctThreads),
    ratio(spanDays, t.minSpanDays)
  );
};

// Groups un-consumed tendency_evidence rows by life_area (the simplest deterministic grouping
// available on every thread already — no separate clustering inference of its own to introduce
// as a new drift surface) and returns only the clusters that clear ALL three
// personaPromotionThresholds. This is the statistical gate between "a signal happened" and "this
// is eligible to be proposed as a persona trait" — per the tendency-detection redesign, nothing
// downstream may skip this gate to go straight from one excuse to a persona write.
OAD.evaluateTendencyCandidates = function () {
  var thresholds = (OAD.Config && OAD.Config.personaPromotionThresholds) || { minOccurrences: 3, minDistinctThreads: 2, minSpanDays: 14 };
  var evidence = ((OAD.DB.persona && OAD.DB.persona.tendency_evidence) || []).filter(function (e) { return !e.consumed; });

  var byArea = {};
  evidence.forEach(function (e) {
    (byArea[e.life_area] = byArea[e.life_area] || []).push(e);
  });

  var candidates = [];
  Object.keys(byArea).forEach(function (area) {
    var rows = byArea[area];
    var occurrenceCount = rows.length;
    var distinctThreadCount = new Set(rows.map(function (r) { return r.thread_uuid; })).size;
    var dates = rows.map(function (r) { return new Date(r.date + 'T00:00:00').getTime(); });
    var spanDays = Math.round((Math.max.apply(null, dates) - Math.min.apply(null, dates)) / 86400000);

    if (occurrenceCount < thresholds.minOccurrences) return;
    if (distinctThreadCount < thresholds.minDistinctThreads) return;
    if (spanDays < thresholds.minSpanDays) return;

    candidates.push({
      life_area: area,
      occurrence_count: occurrenceCount,
      distinct_thread_count: distinctThreadCount,
      span_days: spanDays,
      evidence_row_ids: rows.map(function (r) { return r.id; }),
      evidence_thread_uuids: Array.from(new Set(rows.map(function (r) { return r.thread_uuid; }))),
      excuse_texts: rows.map(function (r) { return r.excuse_text; }).filter(Boolean),
      first_observed: rows.reduce(function (min, r) { return r.date < min ? r.date : min; }, rows[0].date),
      last_observed: rows.reduce(function (max, r) { return r.date > max ? r.date : max; }, rows[0].date),
      evidence_strength: OAD.tendencyEvidenceStrength(occurrenceCount, distinctThreadCount, spanDays, thresholds)
    });
  });

  return candidates;
};

// Composite "how will this day actually feel" score for the This Week's Load widget —
// distinct from getDayLoad() above, which is a pure pressure-sum feeding pressure()'s own
// cross-load multiplier and must stay that way to avoid a new feedback loop. This adds:
//   - edge-weight: total connection degree (in+out, all edge types) for threads due that
//     day — a proxy for coordination/complexity that's deliberately separate from urgency
//     (pressure already reflects urgency inherited through blocking chains; this captures
//     raw entanglement regardless of type, which pressure doesn't).
//   - cadence-weight: cadences have no pressure score of their own (binary done/overdue),
//     but a due cadence is still a real commitment, so it gets a flat configurable weight.
// Weights come from OAD.Config.weekLoadWeights — see js/config.js for the golden-rule note.
OAD.calculateDayLoadScore = function (dateStr) {
  if (!dateStr) return 0;
  var weights = (OAD.Config && OAD.Config.weekLoadWeights) || {};
  var edgeMultiplier = weights.edgeMultiplier != null ? weights.edgeMultiplier : 2;
  var cadenceWeight  = weights.cadenceWeight  != null ? weights.cadenceWeight  : 20;

  var pressureSum = OAD.getDayLoad(dateStr);

  var dayThreads = OAD.Due.activeThreadsRaw()
    .filter(function (t) { return OAD.TemporalStatus.isDueToday(t, new Date(dateStr + 'T12:00:00')); });
  var edgeSum = dayThreads.reduce(function (sum, t) {
    var ctx = OAD.getGraphContext(t.id);
    return sum + ctx.blocks.length + ctx.blockedBy.length + ctx.enables.length + ctx.relates.length;
  }, 0);

  var cadenceCount = (OAD.getVisibleCadences ? OAD.getVisibleCadences() : OAD.DB.cadences || [])
    .filter(function (c) { return OAD.Due.isCadenceDueOn(c, dateStr); }).length;

  return pressureSum + (edgeSum * edgeMultiplier) + (cadenceCount * cadenceWeight);
};

// Maps a composite score to the Clear/Busy/Heavy label — thresholds are configurable
// (OAD.Config.weekLoadWeights), never hardcoded in this function.
OAD.getDayLoadLabel = function (score) {
  var weights = (OAD.Config && OAD.Config.weekLoadWeights) || {};
  var busyThreshold  = weights.busyThreshold  != null ? weights.busyThreshold  : 50;
  var heavyThreshold = weights.heavyThreshold != null ? weights.heavyThreshold : 150;
  if (score >= heavyThreshold) return 'heavy';
  if (score >= busyThreshold) return 'busy';
  return 'clear';
};

// Cadence-threads are hydrated as plain Thread instances (js/data.js _normalizeDB's uniform
// _hydrate pass, and OAD.makeThread's own constructor), which already HAVE an isOverdue() —
// the base Thread one, checking next_action_date, not next_due. Unlike the old standalone
// Cadence class (nothing else ever had an isOverdue to collide with), a naive "does it already
// have the method" guard would silently call the wrong one on every real cadence-thread. Only
// skip the fresh wrap when it's already specifically a RecurringThread — same lazy-wrap-on-demand
// pattern as Track, just guarded correctly against a same-named method from a shared base class.
OAD.cadenceOverdue = function (cadence) {
  if (!cadence) return false;
  if (cadence instanceof window.OAD.Models.RecurringThread) {
    return cadence.isOverdue();
  }
  return new window.OAD.Models.RecurringThread(cadence).isOverdue();
};

OAD.cadenceDoneThisPeriod = function (c) {
  if (!c) return false;
  if (c instanceof window.OAD.Models.RecurringThread) {
    return c.isDoneThisPeriod();
  }
  return new window.OAD.Models.RecurringThread(c).isDoneThisPeriod();
};

OAD._cyclesCache = null;
OAD._cyclesCacheTime = 0;

OAD.detectCycles = function (force) {
  var graph = new window.OAD.Models.Graph(OAD.DB.threads || []);
  if (OAD._cyclesCache) {
    graph._cyclesCache = OAD._cyclesCache;
    graph._cyclesCacheTime = OAD._cyclesCacheTime;
  }
  var result = graph.detectCycles(force);
  OAD._cyclesCache = graph._cyclesCache;
  OAD._cyclesCacheTime = graph._cyclesCacheTime;
  return result;
};

OAD.calculateCriticalPath = function (threadId, visited) {
  var graph = new window.OAD.Models.Graph(OAD.DB.threads || []);
  return graph.calculateCriticalPath(threadId, visited);
};

// ── Capacity assistant ────────────────────────────────────────────────
// A thread with day_impact 'full', 'partial', or 'windshield' occupies one
// day (its next action date, or its deadline when the next action is empty).
// That day is lost desk time. It is not a block of hours. Pressure does not
// follow it. windshield still allows a call, dictation, or audio.
//
// The banner names a day only when occupied days inside the 6-day window
// leave one clear day, or none. A clear day is today or later, and before
// the deadline. Today still counts in the evening. Two or more clear days
// are a normal runway: the thread stays where its next action already is,
// and the TOAT chooses today's thread. The banner does not. Partial and
// windshield days are not clear desk days. The banner stays quiet past 21
// days. Edges are not horizon-limited: a marked day connects to whatever
// open deliverable actually falls in its window.

OAD.Capacity = {
  HORIZON_DAYS: 21,
  WINDOW_DAYS: 6
};

OAD.Capacity._addDays = function (iso, n) {
  var p = String(iso || '').split('-');
  if (p.length < 3) return '';
  var dt = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  if (isNaN(dt.getTime())) return '';
  dt.setDate(dt.getDate() + n);
  var m = dt.getMonth() + 1;
  var d = dt.getDate();
  return dt.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d;
};

OAD.Capacity._isDate = function (iso) {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso || '');
};

OAD.Capacity._label = function (iso) {
  var p = String(iso || '').split('-');
  var dt = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return days[dt.getDay()] + ' ' + (dt.getMonth() + 1) + '/' + dt.getDate();
};

OAD.Capacity._occupied = function (thread) {
  var date = (thread && thread.next_action_date) || (thread && thread.deadline) || '';
  return OAD.Capacity._isDate(date) ? date : '';
};

// 'normal' is a scheduled work day. It is not occupied. Blank is an empty day.
OAD.Capacity._isLostImpact = function (impact) {
  return impact === 'full' || impact === 'partial' || impact === 'windshield';
};

// A call, dictation, or audio task can sit on a windshield day. The day brief
// stamps day_fit when it parks one there. The channel and the next action
// are the same signal when someone dates the thread by hand.
OAD.Capacity._fitsWindshield = function (thread) {
  if (!thread) return false;
  if (thread.day_fit === 'windshield') return true;
  var channel = String(thread.next_action_channel || '').toLowerCase();
  if (channel === 'phone' || channel === 'call' || channel === 'voice' || channel === 'audio') return true;
  return /\b(call|phone|dial|dictate)\b/i.test(thread.next_action || '');
};

OAD.Capacity._isCapacity = function (thread) {
  if (!thread || thread.status !== 'open') return false;
  if (!OAD.Capacity._isLostImpact(thread.day_impact)) return false;
  return !!OAD.Capacity._occupied(thread);
};

OAD.Capacity._isDeliverable = function (thread) {
  if (!thread || thread.status !== 'open') return false;
  if (OAD.Capacity._isLostImpact(thread.day_impact)) return false;
  var kind = thread.thread_kind;
  if (kind === 'habit' || kind === 'idea' || kind === 'cadence') return false;
  return OAD.Capacity._isDate(thread.deadline);
};

OAD.Capacity._lostDays = function (threads) {
  var byDate = {};
  (threads || []).forEach(function (thread) {
    if (!OAD.Capacity._isCapacity(thread)) return;
    var date = OAD.Capacity._occupied(thread);
    if (!byDate[date]) byDate[date] = { date: date, impact: thread.day_impact, threads: [] };
    if (thread.day_impact === 'full') byDate[date].impact = 'full';
    else if (thread.day_impact === 'windshield' && byDate[date].impact !== 'full') byDate[date].impact = 'windshield';
    byDate[date].threads.push(thread);
  });
  return byDate;
};

// Clear days before the deadline, oldest first, inside the 6-day window.
// With today, a date before today is dropped. Without today, the day brief
// still receives the two clear days nearest the deadline so a move off an
// occupied day lands where it did before this banner rule.
OAD.Capacity._loadDays = function (deadline, lostByDate, today) {
  var found = [];
  var i;
  for (i = 1; i <= OAD.Capacity.WINDOW_DAYS; i++) {
    var date = OAD.Capacity._addDays(deadline, -i);
    if (today && date < today) break;
    var lost = lostByDate[date];
    if (lost && OAD.Capacity._isLostImpact(lost.impact)) continue;
    found.push(date);
  }
  found.reverse();
  if (!today) return found.slice(-2);
  return found;
};

OAD.Capacity._isLate = function (thread, deadline, loadDays, lostByDate) {
  if (loadDays && loadDays.length >= 2) return false;
  var next = thread.next_action_date || '';
  if (!OAD.Capacity._isDate(next)) return true;
  var onLost = lostByDate[next];
  if (onLost && !(onLost.impact === 'windshield' && OAD.Capacity._fitsWindshield(thread))) return true;
  if (next === deadline) return true;
  if (!loadDays || !loadDays.length) return true;
  return next > loadDays[0];
};

OAD.Capacity.analyze = function (threads, todayStr) {
  var list = threads || [];
  var today = todayStr || '';
  var horizon = today ? OAD.Capacity._addDays(today, OAD.Capacity.HORIZON_DAYS) : '';
  var lost = OAD.Capacity._lostDays(list);
  var byDeadline = {};
  list.forEach(function (thread) {
    if (!OAD.Capacity._isDeliverable(thread)) return;
    var deadline = thread.deadline;
    if (today && (deadline < today || (horizon && deadline > horizon))) return;
    if (!byDeadline[deadline]) {
      var windowStart = OAD.Capacity._addDays(deadline, -OAD.Capacity.WINDOW_DAYS);
      var capacity = [];
      Object.keys(lost).forEach(function (date) {
        if (date >= windowStart && date <= deadline) {
          lost[date].threads.forEach(function (cap) { capacity.push(cap); });
        }
      });
      byDeadline[deadline] = {
        deadline: deadline,
        loadDays: OAD.Capacity._loadDays(deadline, lost, today),
        capacity: capacity,
        late: []
      };
    }
    var cluster = byDeadline[deadline];
    if (cluster.capacity.length && OAD.Capacity._isLate(thread, deadline, cluster.loadDays, lost)) {
      cluster.late.push(thread);
    }
  });
  var clusters = Object.keys(byDeadline).sort().map(function (date) { return byDeadline[date]; })
    .filter(function (cluster) { return cluster.late.length > 0; });
  var lateIds = {};
  clusters.forEach(function (cluster) {
    cluster.late.forEach(function (thread) { if (thread.uuid) lateIds[thread.uuid] = true; });
  });
  var onLostDays = [];
  if (today) {
    list.forEach(function (thread) {
      if (!thread || thread.status !== 'open') return;
      if (OAD.Capacity._isLostImpact(thread.day_impact)) return;
      var kind = thread.thread_kind;
      if (kind === 'habit' || kind === 'idea' || kind === 'cadence') return;
      var next = thread.next_action_date || '';
      if (!lost[next]) return;
      if (lost[next].impact === 'windshield' && OAD.Capacity._fitsWindshield(thread)) return;
      if (next < today || (horizon && next > horizon)) return;
      if (thread.uuid && lateIds[thread.uuid]) return;
      onLostDays.push(thread);
    });
  }
  return { clusters: clusters, onLostDays: onLostDays, lostDays: lost };
};

OAD.Capacity.relatedPairs = function (threads) {
  var list = threads || [];
  var lost = OAD.Capacity._lostDays(list);
  var deliverables = list.filter(OAD.Capacity._isDeliverable);
  var pairs = [];
  var seen = {};
  Object.keys(lost).forEach(function (date) {
    lost[date].threads.forEach(function (cap) {
      deliverables.forEach(function (deliverable) {
        if (!cap.uuid || !deliverable.uuid || cap.uuid === deliverable.uuid) return;
        var start = OAD.Capacity._addDays(deliverable.deadline, -OAD.Capacity.WINDOW_DAYS);
        if (date < start || date > deliverable.deadline) return;
        var key = cap.uuid + '|' + deliverable.uuid;
        if (seen[key]) return;
        seen[key] = true;
        pairs.push({ from: cap, to: deliverable });
      });
    });
  });
  return pairs;
};

OAD.Capacity._displayTitle = function (thread) {
  var title = (thread && thread.title) || 'Untitled';
  title = String(title).replace(/\s+\(due \d{4}-\d{2}-\d{2}\)\s*$/i, '').trim();
  return title || 'Untitled';
};

OAD.Capacity._dayFacts = function (capacity) {
  var byDate = {};
  (capacity || []).forEach(function (thread) {
    var date = OAD.Capacity._occupied(thread);
    if (!date) return;
    if (!byDate[date]) byDate[date] = [];
    if (!byDate[date].some(function (item) { return item.uuid && item.uuid === thread.uuid; })) {
      byDate[date].push(thread);
    }
  });
  return Object.keys(byDate).sort().map(function (date) {
    var group = byDate[date];
    var full = group.some(function (thread) { return thread.day_impact === 'full'; });
    var miles = null;
    var minutes = null;
    group.forEach(function (thread) {
      if (miles == null && thread.travel_miles != null) miles = thread.travel_miles;
      if (minutes == null && thread.travel_minutes != null) minutes = thread.travel_minutes;
    });
    return {
      date: date,
      label: OAD.Capacity._label(date),
      full: full,
      windshield: !full && group.some(function (thread) { return thread.day_impact === 'windshield'; }),
      miles: miles,
      minutes: minutes,
      threads: group,
      titles: group.map(OAD.Capacity._displayTitle)
    };
  });
};

OAD.Capacity._relevantCapacity = function (analysis) {
  var seen = {};
  var caps = [];
  function add(thread) {
    if (!thread) return;
    if (thread.uuid && seen[thread.uuid]) return;
    if (thread.uuid) seen[thread.uuid] = true;
    caps.push(thread);
  }
  (analysis.clusters || []).forEach(function (cluster) {
    (cluster.capacity || []).forEach(add);
  });
  (analysis.onLostDays || []).forEach(function (thread) {
    var bucket = analysis.lostDays && analysis.lostDays[thread.next_action_date];
    if (bucket) bucket.threads.forEach(add);
  });
  return caps;
};

OAD.Capacity._leadText = function (capacity, name) {
  var who = name || 'T.J.';
  var greeting = 'Hey ' + who;
  if (!/[.!?]$/.test(greeting)) greeting += '.';
  var facts = OAD.Capacity._dayFacts(capacity);
  if (!facts.length) return greeting;
  var lines = facts.map(function (fact) {
    var titles = fact.titles.join(' and ');
    if (fact.full) return fact.label + ' is gone to ' + titles + '.';
    if (fact.windshield) {
      var travel = '';
      if (fact.miles != null) {
        travel = ', ' + fact.miles + ' miles';
        var phrase = OAD.Capacity._drivePhrase(fact.minutes);
        if (phrase) travel += ', about ' + phrase + ' of driving';
      }
      return fact.label + ' is a windshield day' + travel + '. ' + titles + '.';
    }
    return fact.label + ' is partly ' + titles + '.';
  });
  return greeting + ' ' + lines.join(' ');
};

OAD.Capacity._drivePhrase = function (minutes) {
  if (minutes == null || !isFinite(Number(minutes))) return '';
  var total = Math.round(Number(minutes));
  if (total < 60) return total + (total === 1 ? ' minute' : ' minutes');
  var hours = Math.floor(total / 60);
  var rem = total % 60;
  var hourWord = hours + (hours === 1 ? ' hour' : ' hours');
  if (rem < 8) return hourWord;
  return hourWord + ' ' + rem + ' minutes';
};

OAD.Capacity._planText = function (loadDays) {
  if (!loadDays || loadDays.length !== 1) return 'No clear day left before this deadline.';
  return OAD.Capacity._label(loadDays[0]) + ' is the last clear day before this deadline.';
};

OAD.Capacity._name = function () {
  var title = OAD.Config && OAD.Config.userGreetingTitle;
  if (title && String(title).trim()) return String(title).trim();
  return 'T.J.';
};

// A title in the banner is the thread. Plain text is how the notice used to
// force a trip to List to find the same row.
OAD.Capacity._threadControl = function (thread) {
  var title = OAD.esc(OAD.Capacity._displayTitle(thread));
  var uuid = thread && thread.uuid;
  if (!uuid || /[^A-Za-z0-9-]/.test(uuid)) return title;
  return '<button type="button" class="capacity-thread" onclick="OAD.openThreadFromNotice(\'' +
    uuid + '\')">' + title + '</button>';
};

OAD.Capacity._leadHtml = function (capacity, name) {
  var greeting = 'Hey ' + OAD.esc(name || 'T.J.');
  if (!/[.!?]$/.test(greeting)) greeting += '.';
  var facts = OAD.Capacity._dayFacts(capacity);
  if (!facts.length) return greeting;
  var lines = facts.map(function (fact) {
    var titles = (fact.threads || []).map(OAD.Capacity._threadControl).join(' and ');
    var label = OAD.esc(fact.label);
    if (fact.full) return label + ' is gone to ' + titles + '.';
    if (fact.windshield) {
      var travel = '';
      if (fact.miles != null) {
        travel = ', ' + OAD.esc(String(fact.miles)) + ' miles';
        var phrase = OAD.Capacity._drivePhrase(fact.minutes);
        if (phrase) travel += ', about ' + OAD.esc(phrase) + ' of driving';
      }
      return label + ' is a windshield day' + travel + '. ' + titles + '.';
    }
    return label + ' is partly ' + titles + '.';
  });
  return greeting + ' ' + lines.join(' ');
};

OAD.Capacity.bannerHtml = function (threads, todayStr) {
  var list = threads || (OAD.DB && OAD.DB.threads) || [];
  var today = todayStr || (typeof OAD.todayStr === 'function' ? OAD.todayStr() : '');
  if (!today) return '';
  var analysis = OAD.Capacity.analyze(list, today);
  if (!analysis.clusters.length && !(analysis.onLostDays || []).length) return '';
  var html = '<div class="capacity-banner" role="status">';
  html += '<p class="capacity-banner-lead">' +
    OAD.Capacity._leadHtml(OAD.Capacity._relevantCapacity(analysis), OAD.Capacity._name()) +
    '</p>';
  analysis.clusters.forEach(function (cluster) {
    html += '<section class="capacity-banner-block">';
    html += '<h3>Due ' + OAD.esc(OAD.Capacity._label(cluster.deadline)) + '</h3>';
    html += '<p>' + OAD.esc(OAD.Capacity._planText(cluster.loadDays)) + '</p>';
    html += '<ul>';
    cluster.late.forEach(function (thread) {
      html += '<li>' + OAD.Capacity._threadControl(thread) + '</li>';
    });
    html += '</ul></section>';
  });
  if ((analysis.onLostDays || []).length) {
    var grouped = {};
    analysis.onLostDays.forEach(function (thread) {
      var date = thread.next_action_date;
      if (!grouped[date]) grouped[date] = [];
      grouped[date].push(thread);
    });
    html += '<section class="capacity-banner-block">';
    html += '<h3>Still on a lost day</h3><ul>';
    Object.keys(grouped).sort().forEach(function (date) {
      grouped[date].forEach(function (thread) {
        html += '<li><span class="capacity-banner-when">' + OAD.esc(OAD.Capacity._label(date)) +
          ':</span> ' + OAD.Capacity._threadControl(thread) + '</li>';
      });
    });
    html += '</ul></section>';
  }
  html += '</div>';
  return html;
};

OAD.Capacity.syncEdges = function () {
  if (typeof OAD._ade004_capacity !== 'function') return 0;
  var changed = OAD._ade004_capacity();
  if (changed > 0 && typeof OAD.saveDB === 'function') OAD.saveDB();
  return changed;
};

// ── Auto-Dependency Engine (ADE) ──────────────────────────────────────
// Infers graph edges from thread data. Rules run in order; each checks
// the suppression list and skips duplicate edges before writing.

OAD._adeAddEdge = function (fromThread, toThread, edgeType, rule, confidence) {
  if (!fromThread || !toThread || fromThread.uuid === toThread.uuid) return false;
  var suppressions = OAD.DB.ade_suppressions || [];
  var suppressed = suppressions.some(function (s) {
    return s.from_uuid === fromThread.uuid && s.to_uuid === toThread.uuid && s.rule === rule;
  });
  if (suppressed) return false;
  fromThread.connections = fromThread.connections || [];
  // Deliberately matches on to_uuid ALONE, not (to_uuid, edgeType) — auto-generation exists to
  // fill gaps, not to assert a fact over one that's already there. The old (to_uuid, edgeType)
  // match meant that once a user (or a corrective import) reclassified an auto-generated edge to
  // a different, more accurate type, the next runADE() call would silently re-add a duplicate of
  // the original type right alongside it — the rule couldn't tell "no relationship exists yet"
  // apart from "a relationship exists, just not typed the way I'd have inferred." Found via a live
  // export review: a corrective import changed a `blocked_by` for `enables`, matching what the
  // thread's own next_action text already said, and runCHE()'s automatic post-import ADE pass
  // silently re-created the `enables` edge it had just been corrected away from. See CHE-011 below
  // for the permanent detection safety net for this class of bug.
  var exists = fromThread.connections.some(function (c) {
    return c.to_uuid === toThread.uuid;
  });
  if (exists) return false;
  fromThread.connections.push({
    uuid:              OAD._generateUUID(),
    to_uuid:           toThread.uuid,
    to_label:          toThread.title,
    edge_type:         edgeType,
    auto_generated:    true,
    rule:              rule,
    confidence:        confidence,
    confirmed_by_user: false,
    created_at:        new Date().toISOString()
  });
  return true;
};

// ADE-001: Sequential coursework — Week N blocks Week N+1; all weeks block Finals.
OAD._ade001_sequential = function () {
  var created = 0;
  var open = (OAD.DB.threads || []).filter(function (t) { return t.status !== 'closed'; });
  var weekPat  = /^(.*?)\bWeek\s+(\d+)\b/i;
  var finalPat = /\b(final exam|finals|final)\b/i;

  var groups = {};
  open.forEach(function (t) {
    if (!t.title) return;
    var m = t.title.match(weekPat);
    if (!m) return;
    var prefix = m[1].replace(/[-—:\s]+$/, '').trim().toLowerCase();
    if (!prefix) return;
    if (!groups[prefix]) groups[prefix] = { weeks: [], finals: [] };
    groups[prefix].weeks.push({ thread: t, n: parseInt(m[2], 10) });
  });
  open.forEach(function (t) {
    if (!t.title) return;
    if (!finalPat.test(t.title)) return;
    Object.keys(groups).forEach(function (prefix) {
      if (t.title.toLowerCase().indexOf(prefix) !== -1) {
        groups[prefix].finals.push(t);
      }
    });
  });

  // Rule ids and edge-type strings are schema constants (OAD.EDGE_TYPES in data.js,
  // getGraphContext's edge_type comparisons) not config — see the note on OAD.Config in
  // config.js for why.
  Object.keys(groups).forEach(function (prefix) {
    var g = groups[prefix];
    g.weeks.sort(function (a, b) { return a.n - b.n; });
    for (var i = 0; i < g.weeks.length - 1; i++) {
      if (g.weeks[i + 1].n === g.weeks[i].n + 1) {
        if (OAD._adeAddEdge(g.weeks[i].thread, g.weeks[i + 1].thread, 'blocks', 'ADE-001', 0.97)) created++;
      }
    }
    g.finals.forEach(function (f) {
      g.weeks.forEach(function (w) {
        if (OAD._adeAddEdge(w.thread, f, 'blocks', 'ADE-001', 0.97)) created++;
      });
    });
  });
  return created;
};

// Keep the one structural enables edge lined up with parent_uuid. Removes an
// unconfirmed ADE-002 edge from the previous parent, then adds one on the new
// parent. A connection the user confirmed stays where it is. Does not save.
OAD.syncParentEdge = function (child, previousParentUuid) {
  if (!child) return;
  var prev = previousParentUuid || null;
  var next = child.parent_uuid || null;
  if (prev && prev !== next) {
    var oldParent = OAD.getThreadByUUID(prev);
    if (oldParent && oldParent.connections) {
      oldParent.connections = oldParent.connections.filter(function (c) {
        if (!c || c.to_uuid !== child.uuid) return true;
        if (c.confirmed_by_user) return true;
        if (c.rule === 'ADE-002') return false;
        return true;
      });
    }
  }
  if (!next || child.status === 'closed' || typeof OAD._adeAddEdge !== 'function') return;
  var parent = OAD.getThreadByUUID(next);
  if (!parent || parent.status === 'closed') return;
  OAD._adeAddEdge(parent, child, 'enables', 'ADE-002', 1.0);
};

// ADE-002: parent_uuid → parent enables child (structural certainty).
OAD._ade002_parentChild = function () {
  var created = 0;
  (OAD.DB.threads || []).forEach(function (child) {
    if (!child.parent_uuid || child.status === 'closed') return;
    var parent = OAD.getThreadByUUID(child.parent_uuid);
    if (parent && parent.status !== 'closed') {
      if (OAD._adeAddEdge(parent, child, 'enables', 'ADE-002', 1.0)) created++;
    }
  });
  return created;
};

// ADE-003: Shared job/project identifier + prep→submit action word pattern.
OAD._ade003_sharedIdentifier = function () {
  var created = 0;
  var open = (OAD.DB.threads || []).filter(function (t) { return t.status !== 'closed'; });
  var ID_PAT    = /\b([A-Z]{2,5}[-\s][A-Z0-9]{2,}(?:-[A-Z0-9]+)*)\b/g;
  var PREP_PAT  = /\b(build|draft|prepare|review|create|write|complete)\b/i;
  var SUBM_PAT  = /\b(submit|apply|send|deliver|file|upload)\b/i;

  var byId = {};
  open.forEach(function (t) {
    if (!t.title) return;
    var re = new RegExp(ID_PAT.source, 'g'), m;
    while ((m = re.exec(t.title)) !== null) {
      var key = m[1].replace(/\s/g, '-').toUpperCase();
      if (!byId[key]) byId[key] = [];
      byId[key].push(t);
    }
  });

  Object.keys(byId).forEach(function (key) {
    var group = byId[key];
    if (group.length < 2) return;
    var preppers  = group.filter(function (t) { return PREP_PAT.test(t.title); });
    var submitters = group.filter(function (t) { return SUBM_PAT.test(t.title); });
    preppers.forEach(function (prep) {
      submitters.forEach(function (sub) {
        if (prep.uuid !== sub.uuid) {
          if (OAD._adeAddEdge(prep, sub, 'blocks', 'ADE-003', 0.92)) created++;
        }
      });
    });
  });
  return created;
};

// ADE-004: a lost day relates to each open deliverable whose deadline window
// contains that day. Relates, never blocks. An existing edge of any type to
// the same target is left alone. A stale auto edge is removed only while the
// target is still open. A link to work that has since closed stays, so the
// day does not become an unconnected thread the morning after.
OAD._ade004_capacity = function () {
  var changed = 0;
  var threads = OAD.DB.threads || [];
  var pairs = OAD.Capacity.relatedPairs(threads);
  var wanted = {};
  var byUuid = {};
  threads.forEach(function (thread) { if (thread.uuid) byUuid[thread.uuid] = thread; });
  pairs.forEach(function (pair) { wanted[pair.from.uuid + '|' + pair.to.uuid] = pair; });

  threads.forEach(function (thread) {
    if (!thread.connections || !thread.connections.length) return;
    var next = [];
    thread.connections.forEach(function (conn) {
      var auto = conn.rule === 'ADE-004' && conn.edge_type === 'relates' && !conn.confirmed_by_user;
      if (!auto || wanted[thread.uuid + '|' + conn.to_uuid]) {
        next.push(conn);
        return;
      }
      var target = byUuid[conn.to_uuid];
      if (target && target.status !== 'closed') {
        changed++;
        return;
      }
      next.push(conn);
    });
    if (next.length !== thread.connections.length) thread.connections = next;
  });

  pairs.forEach(function (pair) {
    if (OAD._adeAddEdge(pair.from, pair.to, 'relates', 'ADE-004', 0.9)) changed++;
  });
  return changed;
};

OAD.runADE = function () {
  var created = 0;
  created += OAD._ade001_sequential();
  created += OAD._ade002_parentChild();
  created += OAD._ade003_sharedIdentifier();
  created += OAD._ade004_capacity();
  if (created > 0) OAD.saveDB();
  return created;
};

// ── Configuration Health Engine (CHE) ────────────────────────────────
// Detects thread misconfiguration silently undermining pressure/scheduling.
// Phase 1: detection only (no auto-fix). Auto-fix is Phase 2.

OAD._parseNaturalDate = function (str) {
  if (!str) return null;
  if (typeof OAD.Mailroom === 'undefined' || typeof OAD.Mailroom.parseText !== 'function') return null;
  var results = OAD.Mailroom.parseText(str);
  return (results.dates && results.dates[0]) || null;
};

OAD._cheLeadDays = function (thread) {
  if (thread.lead_time_days != null) return thread.lead_time_days;
  var leads = (OAD.Config && OAD.Config.cheLeadDays) || {};
  return leads[thread.life_area] || leads['Default'] || 3;
};

OAD._cheTitleSimilarity = function (a, b) {
  var normalize = function (s) { return s.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(Boolean); };
  var wa = normalize(a), wb = normalize(b);
  var setA = {}, setB = {};
  wa.forEach(function (w) { setA[w] = true; });
  wb.forEach(function (w) { setB[w] = true; });
  var intersection = 0;
  Object.keys(setA).forEach(function (w) { if (setB[w]) intersection++; });
  var union = Object.keys(setA).length + Object.keys(setB).length - intersection;
  return union === 0 ? 1 : intersection / union;
};

OAD._makeHealthAlert = function (thread, severity, type, description, autoFixable, suggestedFix) {
  return {
    id:            OAD._generateUUID(),
    thread_uuid:   thread.uuid,
    thread_title:  thread.title,
    severity:      severity,
    type:          type,
    description:   description,
    detected_at:   new Date().toISOString(),
    auto_fixable:  !!autoFixable,
    suggested_fix: suggestedFix || null,
    dismissed:     false,
    dismissed_at:  null
  };
};

// CHE-001: Null deadline on thread whose closing_condition or title contains a parseable date.
OAD._che001_nullDeadline = function (thread) {
  if (thread.deadline || thread.status === 'closed') return null;
  var dateStr = OAD._parseNaturalDate(thread.closing_condition) || OAD._parseNaturalDate(thread.title);
  if (!dateStr) return null;
  return OAD._makeHealthAlert(
    thread, 'CRITICAL', 'CHE-001',
    'Deadline missing — "' + dateStr + '" was found in the thread but deadline is not set. The pressure algorithm is flying blind.',
    true,
    { uuid: thread.uuid, fields: { deadline: dateStr }, patch_source: 'CHE_AUTO_FIX', patch_rule: 'CHE-001', patch_applied_at: null }
  );
};

// CHE-002: work whose next action sits on the deadline has no time before it is due.
// A calendar day (day_impact full, partial, or windshield) is the appointment, so the
// same date is correct. Habits, ideas, and cadences are not this kind of work.
// lead_time_days 0 is an explicit opt-out on that thread. Life area is not the switch:
// Health paperwork still needs lead time, and a Health appointment does not.
OAD._che002_needsLeadTime = function (thread) {
  if (!thread) return false;
  if (thread.status === 'closed' || thread.status === 'dormant') return false;
  if (!thread.deadline || !thread.next_action_date) return false;
  if (thread.next_action_date !== thread.deadline) return false;
  if (thread.lead_time_days === 0) return false;
  if (OAD.Capacity && OAD.Capacity._isLostImpact(thread.day_impact)) return false;
  var kind = thread.thread_kind;
  if (kind === 'habit' || kind === 'idea' || kind === 'cadence') return false;
  return true;
};

OAD._che002_noLeadTime = function (thread) {
  if (!OAD._che002_needsLeadTime(thread)) return null;
  var leadDays = OAD._cheLeadDays(thread);
  var suggested = (OAD.Capacity && OAD.Capacity._addDays)
    ? OAD.Capacity._addDays(thread.deadline, -leadDays)
    : thread.deadline;
  var alert = OAD._makeHealthAlert(
    thread, 'CRITICAL', 'CHE-002',
    'No lead time. Next action is set to the deadline itself (' + thread.deadline + '). This work will surface the day it is due.',
    true,
    { uuid: thread.uuid, fields: { next_action_date: suggested }, patch_source: 'CHE_AUTO_FIX', patch_rule: 'CHE-002', patch_applied_at: null }
  );
  alert.fingerprint = thread.deadline + '|' + thread.next_action_date;
  return alert;
};

// CHE-006: Stale next_action_date on an open/waiting thread whose overall deadline status
// isn't already loudly visible elsewhere (Overdue Tasks). Unified with
// OAD.TemporalStatus.dataHygieneWarnings' 'drifted_next_action_masked_by_future_deadline' rule
// per ticket-flowqueue-temporal-and-schema.md — these were found to be two independent
// implementations of nearly the same signal (this one predates the new module and was missed on
// the first migration pass). Rather than force them into one identical trigger condition (a real
// investigation found they're legitimately different in scope — see below — not just
// accidentally different), this rule now composes from the same shared primitives instead of
// reimplementing its own date-string comparisons, so there's still only one real definition of
// "stale"/"overdue" underneath both:
//   - "stale" reuses OAD.TemporalStatus.isStalled, which also correctly excludes a waiting
//     thread that's ball-in-the-other-person's-court — CHE-006 previously excluded ALL waiting
//     threads outright (status !== 'open' bailed immediately), which was blunter than necessary
//     now that a more precise definition exists. This is a genuine, deliberate widening: a
//     waiting thread that's still actionable and has gone stale now gets flagged too.
//   - "already visible elsewhere" reuses OAD.TemporalStatus.isOverdue (deadline-based) — if the
//     thread is already surfacing prominently in Overdue Tasks, a second nudge here is noise,
//     not signal. This intentionally stays BROADER than dataHygieneWarnings' masking rule (which
//     only fires when a deadline is set and still comfortable) — CHE-006 also fires when there's
//     no deadline at all, since "stale with nothing else to catch it" is exactly the invisible
//     case this alert exists for, whether or not a deadline happens to be present.
OAD._che006_staleNextAction = function (thread, today) {
  if (thread.status !== 'open' && thread.status !== 'waiting') return null;
  if (!OAD.TemporalStatus.isStalled(thread, today)) return null;
  if (OAD.TemporalStatus.isOverdue(thread, today)) return null; // already loud via Overdue Tasks — CHE-003 territory
  var todayStr = OAD.todayStr();
  return OAD._makeHealthAlert(
    thread, 'WARNING', 'CHE-006',
    'Stale next action — "' + thread.next_action_date + '" is in the past. Thread shows as permanently overdue, eroding trust in the overdue signal.',
    true,
    { uuid: thread.uuid, fields: { next_action_date: todayStr }, patch_source: 'CHE_AUTO_FIX', patch_rule: 'CHE-006', patch_applied_at: null }
  );
};

// CHE-012: Next Action hasn't been touched since Current Assumption was last revised — the
// thread's stated next step may no longer reflect its own most recent reasoning. Requires BOTH
// timestamps to actually exist (legacy threads predating this tracking get null from
// OAD._normalizeDB, js/data.js) — silence, not a false positive, when either is unknown. Both
// stamped centrally by OAD.updateThread whenever the corresponding field's value actually
// changes, so this covers manual edits, the Pushback/Complete Action wizards, and import sync
// alike — no second stamping site to drift.
OAD._che012_staleNextActionVsAssumption = function (thread) {
  if (thread.status === 'closed') return null;
  if (!thread.next_action_updated_at || !thread.current_assumption_updated_at) return null;
  if (new Date(thread.next_action_updated_at) >= new Date(thread.current_assumption_updated_at)) return null;
  return OAD._makeHealthAlert(
    thread, 'WARNING', 'CHE-012',
    'Next action was last updated ' + thread.next_action_updated_at.slice(0, 10) + ', but Current Assumption changed more recently (' + thread.current_assumption_updated_at.slice(0, 10) + ') — the next step may no longer match the latest thinking.',
    false, null
  );
};

// CHE-013: closing_condition_type 'action' means the thread's own definition of "done" IS an
// action, not an external outcome — an empty or too-short next_action here means there's no real
// defined next step for a thread that specifically needs one to ever close.
OAD._che013_missingActionStep = function (thread) {
  if (thread.status === 'closed') return null;
  if (thread.closing_condition_type !== 'action') return null;
  var minLength = (OAD.Config && OAD.Config.cheMinNextActionLength) || 8;
  var text = (thread.next_action || '').trim();
  if (text.length >= minLength) return null;
  return OAD._makeHealthAlert(
    thread, 'WARNING', 'CHE-013',
    (text ? 'Next action ("' + text + '") is too short' : 'Next action is empty') + ' for a thread whose closing condition IS an action — there\'s no real defined next step for something that specifically needs one to ever close.',
    false, null
  );
};

// CHE-014: Next Action's own text mentions an explicit date that disagrees with the structured
// next_action_date/deadline actually driving the thread's scheduling — the text and the fields
// tell two different stories about when this happens. Reuses OAD._parseNaturalDate — the same
// date-in-text extraction CHE-001 already uses, not a new mechanism — so this only fires on an
// explicit date mentioned in the text. It deliberately does NOT attempt to detect vague urgency
// language ("ASAP", "...") with a keyword list; that's a semantic judgment call, a genuinely
// different mechanism (would need an LLM), not built here.
OAD._che014_urgencyContradiction = function (thread) {
  if (thread.status === 'closed') return null;
  var mentioned = OAD._parseNaturalDate(thread.next_action);
  if (!mentioned) return null;
  var minGapDays = (OAD.Config && OAD.Config.cheContradictionMinGapDays) || 14;
  var mentionedDt = new Date(mentioned + 'T00:00:00');

  var fields = [
    { label: 'next_action_date', value: thread.next_action_date },
    { label: 'deadline', value: thread.deadline }
  ];
  for (var i = 0; i < fields.length; i++) {
    var f = fields[i];
    if (!f.value || f.value === mentioned) continue;
    var fieldDt = new Date(f.value + 'T00:00:00');
    var gapDays = Math.round((fieldDt - mentionedDt) / 86400000);
    if (gapDays >= minGapDays) {
      return OAD._makeHealthAlert(
        thread, 'WARNING', 'CHE-014',
        'Next action mentions ' + mentioned + ', but ' + f.label + ' is set to ' + f.value + ' (' + gapDays + ' days later) — the text and the field disagree about when this actually happens.',
        false, null
      );
    }
  }
  return null;
};

// A generated work day and its template are one schedule, not two copies.
OAD._che010_sameSchedule = function (a, b) {
  var fromA = a && a.metadata && a.metadata.generated_from;
  var fromB = b && b.metadata && b.metadata.generated_from;
  if (fromA && fromB && fromA === fromB) return true;
  if (fromA && b && fromA === b.uuid) return true;
  if (fromB && a && fromB === a.uuid) return true;
  return false;
};

// CHE-010: Duplicate or near-duplicate open/waiting thread titles (>85% Jaccard similarity).
OAD._che010_duplicateTitles = function (threads) {
  var alerts = [];
  var active = threads.filter(function (t) { return t.status === 'open' || t.status === 'waiting'; });
  var seen = {};
  for (var i = 0; i < active.length; i++) {
    for (var j = i + 1; j < active.length; j++) {
      var a = active[i], b = active[j];
      if (!a.title || !b.title) continue;
      if (OAD._che010_sameSchedule(a, b)) continue;
      if (OAD._cheTitleSimilarity(a.title, b.title) >= 0.85) {
        var key = [a.uuid, b.uuid].sort().join('|');
        if (seen[key]) continue;
        seen[key] = true;
        var alert = OAD._makeHealthAlert(
          a, 'INFO', 'CHE-010',
          'Possible duplicate. "' + a.title + '" and "' + b.title + '" are ' +
            Math.round(OAD._cheTitleSimilarity(a.title, b.title) * 100) + '% similar.',
          false, null
        );
        alert.related_uuid = b.uuid;
        alerts.push(alert);
      }
    }
  }
  return alerts;
};

// CHE-011: A thread has multiple connections to the same target with different edge types (e.g.
// both `blocked_by` and `enables` pointing at the same to_uuid) — the graph asserting two
// different relationships to the same thread at once. Permanent safety net for the class of bug
// fixed at the source in OAD._adeAddEdge above (an auto-generation rule re-asserting its own edge
// type after a user had already reclassified it) — this check doesn't depend on knowing which
// rule or code path caused the duplication, so it also catches anything already sitting in the
// data from before that fix landed, or any future path that makes the same mistake.
// Detection-only (auto_fixable: false), like CHE-010 — deciding which of several conflicting
// edges reflects the real relationship needs a human, not a field patch, and applyHealthAlertFix
// only knows how to assign fields, not remove connections.
OAD._che011_conflictingEdges = function (thread) {
  if (thread.status === 'closed') return [];
  var byTarget = {};
  (thread.connections || []).forEach(function (c) {
    (byTarget[c.to_uuid] = byTarget[c.to_uuid] || []).push(c);
  });
  var alerts = [];
  Object.keys(byTarget).forEach(function (toUuid) {
    var edges = byTarget[toUuid];
    var types = {};
    edges.forEach(function (c) { types[c.edge_type] = true; });
    if (Object.keys(types).length <= 1) return;
    var toLabel = edges[0].to_label || toUuid;
    alerts.push(OAD._makeHealthAlert(
      thread, 'WARNING', 'CHE-011',
      'Conflicting edges — "' + thread.title + '" has ' + edges.length + ' connections to "' + toLabel +
        '" with different types (' + Object.keys(types).sort().join(', ') + '). Review which one reflects the real relationship.',
      false, null
    ));
  });
  return alerts;
};

OAD._collectHealthAlerts = function (threads, today) {
  var fresh = [];
  (threads || []).forEach(function (t) {
    var a;
    a = OAD._che001_nullDeadline(t);  if (a) fresh.push(a);
    a = OAD._che002_noLeadTime(t);    if (a) fresh.push(a);
    a = OAD._che006_staleNextAction(t, today); if (a) fresh.push(a);
    OAD._che011_conflictingEdges(t).forEach(function (a2) { fresh.push(a2); });
    a = OAD._che012_staleNextActionVsAssumption(t); if (a) fresh.push(a);
    a = OAD._che013_missingActionStep(t); if (a) fresh.push(a);
    a = OAD._che014_urgencyContradiction(t); if (a) fresh.push(a);
  });
  OAD._che010_duplicateTitles(threads || []).forEach(function (a) { fresh.push(a); });
  return fresh;
};

// Dismiss survives the next runCHE, which mints a new id every pass.
// CHE-002 includes the two dates, so a later day that is still equal comes back.
// CHE-010 is the pair. Everything else is the rule plus the thread.
OAD._healthAlertKey = function (alert) {
  if (!alert) return '';
  var type = alert.type || '';
  var uuid = alert.thread_uuid || '';
  if (type === 'CHE-010') {
    return type + '|' + [uuid, alert.related_uuid || ''].sort().join('|');
  }
  if (type === 'CHE-002') {
    return type + '|' + uuid + '|' + (alert.fingerprint || '');
  }
  return type + '|' + uuid;
};

OAD.visibleHealthAlerts = function () {
  var today = new Date();
  today.setHours(0, 0, 0, 0);
  var dismissed = {};
  var storedByKey = {};
  (OAD.DB.health_alerts || []).forEach(function (a) {
    var key = OAD._healthAlertKey(a);
    if (a.dismissed) dismissed[key] = true;
    else if (!storedByKey[key]) storedByKey[key] = a;
  });
  return OAD._collectHealthAlerts(OAD.DB.threads || [], today).filter(function (a) {
    return !dismissed[OAD._healthAlertKey(a)];
  }).map(function (a) {
    return storedByKey[OAD._healthAlertKey(a)] || a;
  });
};

OAD.runCHE = function () {
  var today = new Date(); today.setHours(0, 0, 0, 0);

  // Keep dismissed alerts, and do not mint a fresh copy of the same finding.
  var dismissed = (OAD.DB.health_alerts || []).filter(function (a) { return a.dismissed; });
  var dismissedKeys = {};
  dismissed.forEach(function (a) { dismissedKeys[OAD._healthAlertKey(a)] = true; });
  var fresh = OAD._collectHealthAlerts(OAD.DB.threads || [], today).filter(function (a) {
    return !dismissedKeys[OAD._healthAlertKey(a)];
  });

  OAD.DB.health_alerts = dismissed.concat(fresh);
  OAD.saveDB();
  return fresh.length;
};

OAD.dismissHealthAlert = function (alertId) {
  var alert = (OAD.DB.health_alerts || []).find(function (a) { return a.id === alertId; });
  if (!alert) return;
  alert.dismissed = true;
  alert.dismissed_at = new Date().toISOString();
  OAD.saveDB();
};

OAD.applyHealthAlertFix = function (alertId) {
  var alert = (OAD.DB.health_alerts || []).find(function (a) { return a.id === alertId; });
  if (!alert || !alert.auto_fixable || !alert.suggested_fix) return false;
  var fix = alert.suggested_fix;
  var thread = OAD.DB.threads.find(function (t) { return t.uuid === fix.uuid; });
  if (!thread) return false;
  Object.assign(thread, fix.fields);
  fix.patch_applied_at = new Date().toISOString();
  OAD.addEvolution(thread.id, '[CHE auto-fix ' + alert.type + '] ' + alert.description);
  alert.dismissed = true;
  alert.dismissed_at = new Date().toISOString();
  OAD.saveDB();
  return true;
};

// Register per-thread CHE check on create/update
OAD._afterSaveCallbacks.push(function (thread) {
  if (typeof OAD.runCHE !== 'function') return;
  // Debounce: defer to next tick so bulk operations don't thrash
  clearTimeout(OAD._cheDebounce);
  OAD._cheDebounce = setTimeout(function () { OAD.runCHE(); OAD._updateCHEBadge(); }, 50);
});
