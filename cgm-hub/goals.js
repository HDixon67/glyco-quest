/* Glyco Quest: Goals & Quests core (pure, no DOM). Tested in tests/cgmhub.goals.test.js.
 *
 * One model for everything you're working on: GoalConcern. A goal comes from a care-team visit
 * ('appointment') or from your own data ('insight_flagged'). Active goals each get one action quest.
 *
 *   GoalConcern {
 *     id, title, source: 'appointment' | 'insight_flagged',
 *     stage: 'suggested' | 'active' | 'visit_prep' | 'archived',
 *     status: 'improving' | 'tamed' | 'watching' | 'needs_review',
 *     trigger: { scope: 'time_window' | 'post_meal' | 'post_correction' | 'overnight' | 'other',
 *                direction: 'higher' | 'lower', window, label },
 *     adjustment?: { parameter: 'ICR' | 'ISF' | 'basal' | 'pre_bolus' | 'other', window, from_value, to_value, note, changeRef },
 *     lookingFor?, metricSummary?: { headlineDelta, trendLabel, windowDays },
 *     appointmentRef?: { provider, visitDate, reviewDate }, evidence?: { count, of, firstSeen, lastSeen, windowDays },
 *     created, updated
 *   }
 *
 * Saved to Nightscout as append-only versions: { eventType: 'GQ Goal', goalId, rev, goal }. The newest rev
 * of each goalId wins, so no edit permission is needed and two phones never fight over one record.
 * Everything here is deterministic (no AI, no dose maths). Glucose is mg/dL; lo / hi are your range. */
(function (root) {
  'use strict';
  const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
  const TYPE = 'GQ Goal';
  const SCOPES = ['time_window', 'post_meal', 'post_correction', 'overnight', 'other'];
  const STAGES = ['suggested', 'active', 'visit_prep', 'archived'];
  const STATUSES = ['improving', 'tamed', 'watching', 'needs_review'];
  const PARAMS = ['ICR', 'ISF', 'basal', 'pre_bolus', 'other'];
  // [from hour, to hour, label]
  const WINDOWS = {
    overnight: [0, 6, 'Overnight'], morning: [6, 11, 'Morning'], midday: [11, 16, 'Afternoon'], evening: [16, 22, 'Evening'], late: [22, 24, 'Late evening'],
    breakfast: [5, 11, 'Breakfast'], lunch: [11, 16, 'Lunch'], dinner: [16, 22, 'Dinner'],
  };
  const pick = (v, list, dflt) => (list.includes(v) ? v : dflt);

  // ---------------------------------------------------------------- model
  function labelFor (tr) {
    const w = WINDOWS[tr.window] ? WINDOWS[tr.window][2] : '';
    const hi = tr.direction !== 'lower';
    switch (tr.scope) {
      case 'overnight': return hi ? 'Overnight highs' : 'Overnight lows';
      case 'time_window': return (w || 'Daytime') + (hi ? ' highs' : ' lows');
      case 'post_meal': return (hi ? 'Highs after ' : 'Lows after ') + (w ? w.toLowerCase() : 'meals');
      case 'post_correction': return hi ? 'Corrections not bringing you down' : 'Lows after corrections';
      default: return hi ? 'Running high' : 'Running low';
    }
  }
  function normalize (g) {
    g = g || {};
    const tr = g.trigger || {};
    const trigger = { scope: pick(tr.scope, SCOPES, 'other'), direction: tr.direction === 'lower' ? 'lower' : 'higher', window: WINDOWS[tr.window] ? tr.window : null };
    trigger.label = tr.label || labelFor(trigger);
    const out = {
      id: String(g.id || ('g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6))),
      title: String(g.title || trigger.label).slice(0, 80),
      source: g.source === 'appointment' ? 'appointment' : 'insight_flagged',
      stage: pick(g.stage, STAGES, 'suggested'),
      status: pick(g.status, STATUSES, 'watching'),
      trigger,
      created: Number(g.created) || Date.now(),
      updated: Number(g.updated) || Number(g.created) || Date.now(),
    };
    if (g.adjustment) {
      const a = g.adjustment;
      out.adjustment = { parameter: pick(a.parameter, PARAMS, 'other'), window: a.window || null, from_value: a.from_value != null ? String(a.from_value) : '', to_value: a.to_value != null ? String(a.to_value) : '', note: a.note || '' };
      if (a.changeRef) out.adjustment.changeRef = a.changeRef;
    }
    if (g.lookingFor) out.lookingFor = String(g.lookingFor);
    if (g.metricSummary) out.metricSummary = Object.assign({ headlineDelta: '', trendLabel: '', windowDays: 14 }, g.metricSummary);
    if (g.appointmentRef) out.appointmentRef = { provider: g.appointmentRef.provider || '', visitDate: g.appointmentRef.visitDate || null, reviewDate: g.appointmentRef.reviewDate || null };
    if (g.evidence) out.evidence = Object.assign({}, g.evidence);
    if (g.origin) out.origin = String(g.origin);
    if (g.archivedAt) out.archivedAt = Number(g.archivedAt);
    if (g.activeSince) out.activeSince = Number(g.activeSince);
    if (out.stage === 'active' && !out.activeSince) out.activeSince = out.created;
    return out;
  }
  // two goals about the same thing (used to avoid duplicate suggestions)
  const keyOf = (g) => g.trigger.scope + '|' + g.trigger.direction + '|' + (g.trigger.window || '');

  // ---------------------------------------------------------------- Nightscout
  function toTreatment (g, rev, now) {
    const n = normalize(Object.assign({}, g, { updated: now || Date.now() }));
    return { eventType: TYPE, created_at: new Date(now || Date.now()).toISOString(), enteredBy: 'CGM Hub', goalId: n.id, rev: Number(rev) || 1, notes: '🎯 ' + n.title + ' (' + n.stage + ')', goal: n };
  }
  // raw Nightscout docs → newest version of each goal
  function fromTreatments (raws) {
    const best = new Map();
    for (const d of raws || []) {
      if (!d || d.eventType !== TYPE || !d.goal || !d.goalId) continue;
      const rev = Number(d.rev) || 0, t = Date.parse(d.created_at) || 0;
      const cur = best.get(d.goalId);
      if (!cur || rev > cur.rev || (rev === cur.rev && t > cur.t)) best.set(d.goalId, { rev, t, goal: d.goal, deleted: !!d.deleted });
    }
    return [...best.values()].filter((x) => !x.deleted).map((x) => Object.assign(normalize(x.goal), { rev: x.rev }));
  }

  // ---------------------------------------------------------------- folding in the old systems
  // what a typed concern is about: "morning highs", "lows after dinner", "overnight lows"…
  function inferTrigger (text) {
    const s = String(text || '').toLowerCase();
    const direction = /\blow|hypo|dip|drop/.test(s) && !/\bhigh|spike/.test(s) ? 'lower' : /\bhigh|spike|rise|rising|dawn/.test(s) ? 'higher' : /\blow/.test(s) ? 'lower' : 'higher';
    const slot = /breakfast/.test(s) ? 'breakfast' : /lunch/.test(s) ? 'lunch' : /dinner|supper/.test(s) ? 'dinner' : null;
    if (/correction|isf/.test(s)) return { scope: 'post_correction', direction };
    if (slot || /after (meals?|eating|food)|post.?meal|meals?\b/.test(s)) return { scope: 'post_meal', direction, window: slot };
    if (/overnight|night|sleep|3 ?am/.test(s)) return { scope: 'overnight', direction, window: 'overnight' };
    if (/morning|dawn|wake|waking|fasting/.test(s)) return { scope: 'time_window', direction, window: 'morning' };
    if (/afternoon/.test(s)) return { scope: 'time_window', direction, window: 'midday' };
    if (/evening/.test(s)) return { scope: 'time_window', direction, window: 'evening' };
    if (/bedtime|late/.test(s)) return { scope: 'time_window', direction, window: 'late' };
    return { scope: 'other', direction };
  }
  const SETTING_PARAM = { ratio: 'ICR', isf: 'ISF', basal: 'basal', target: 'other' };
  // open "watch" items on visits → active appointment goals (ids are stable, so editing one saves over it)
  function fromVisits (visits) {
    const out = [];
    for (const v of visits || []) {
      const settings = Array.isArray(v.raw && v.raw.settings) ? v.raw.settings : [];
      for (const w of v.watch || []) {
        if (!w || w.status === 'done' || !String(w.text || '').trim()) continue;
        const s = settings[0];
        out.push(normalize({
          id: 'visit-' + (w.id || (v.t + '-' + out.length)), title: String(w.text).trim(), source: 'appointment', stage: 'active', status: 'watching',
          trigger: inferTrigger(w.text), origin: 'visit',
          adjustment: s ? { parameter: SETTING_PARAM[s.kind] || 'other', from_value: s.from, to_value: s.to, note: s.text || '' } : (v.changes && v.changes[0] ? { parameter: 'other', note: v.changes[0] } : undefined),
          appointmentRef: { provider: (v.who || []).join(', '), visitDate: v.t, reviewDate: w.snooze || (w.checkDays ? v.t + w.checkDays * DAY : null) },
          created: v.t, updated: v.t,
        }));
      }
    }
    return out;
  }
  // a running Insights experiment → an active insight goal
  const EXP_TRIGGER = {
    nightlows: { scope: 'overnight', direction: 'lower', window: 'overnight' },
    dawn: { scope: 'time_window', direction: 'higher', window: 'morning' }, latedinner: { scope: 'time_window', direction: 'higher', window: 'morning' }, sleep: { scope: 'time_window', direction: 'higher', window: 'morning' },
    mealspike: { scope: 'post_meal', direction: 'higher' }, latebolus: { scope: 'post_meal', direction: 'higher' }, nobolus: { scope: 'post_meal', direction: 'higher' },
    meallows: { scope: 'post_meal', direction: 'lower' }, stacked: { scope: 'post_correction', direction: 'lower' },
    toughhigh: { scope: 'time_window', direction: 'higher' }, lowblock: { scope: 'time_window', direction: 'lower' }, longhigh: { scope: 'other', direction: 'higher' },
    exerciselow: { scope: 'other', direction: 'lower' }, rebound: { scope: 'other', direction: 'higher' },
  };
  function fromExperiment (ex) {
    if (!ex || ex.finished || !ex.id) return null;
    const tr = Object.assign({}, EXP_TRIGGER[ex.id] || inferTrigger(ex.title));
    const since = ex.start ? new Date(ex.start + 'T00:00').getTime() : undefined;
    return normalize({ id: 'exp-' + ex.id + '-' + (ex.start || ''), activeSince: since, created: since, title: ex.title || labelFor(tr), source: 'insight_flagged', stage: 'active', trigger: tr, origin: 'experiment', lookingFor: ex.text || '' });
  }
  // saved goals win over goals folded in from visits / experiments with the same id
  function merge (saved, derived) {
    const have = new Set((saved || []).map((g) => g.id));
    return (saved || []).concat((derived || []).filter((g) => g && !have.has(g.id)));
  }

  // ---------------------------------------------------------------- did the trigger happen on a day?
  const dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const at = (day0, h) => { const d = new Date(day0); d.setHours(h, 0, 0, 0); return d.getTime(); };
  const inRange = (xs, a, b) => xs.filter((p) => p.t >= a && p.t < b);
  const isBasal = (t) => /basal|long/i.test(t.eventType || '') || /basal|long[\s-]*acting|lantus|basaglar|levemir|tresiba|toujeo/i.test(t.notes || '');
  const LOW_TREAT = /\b(low|hypo)\b|jelly ?beans?|juice|glucose|dex(tro)?|skittles|gummies|smarties|rockets|candy|sugar tabs?|gatorade|g ?perform/i;
  // a low treat: flagged as one, or carbs with no insulin that are named like one or small (30 g or less) carb corrections
  const isTreat = (t) => !!(t.raw && t.raw.lowTreat) || (t.carbs > 0 && !(t.insulin > 0) && (LOW_TREAT.test(t.notes || '') || (t.eventType === 'Carb Correction' && t.carbs <= 30)));
  const isMeal = (t) => t.carbs >= 10 && !isTreat(t);
  const isCorrection = (t) => t.insulin > 0 && !(t.carbs > 0) && !isBasal(t);
  // 30+ min above (6 readings in a row on 5-minute data) counts as a high; any reading under lo, or a low treat, as a low
  function highIn (xs, hi) { let run = 0; for (const p of xs) { run = p.mg > hi ? run + 1 : 0; if (run >= 6) return true; } return false; }
  const lowIn = (xs, lo) => xs.some((p) => p.mg < lo);

  // true = happened, false = didn't, null = can't tell (not enough readings, or no meal / correction that day)
  function dayHit (goal, day0, series, trs, lo, hi) {
    const tr = goal.trigger;
    const w = WINDOWS[tr.window];
    const treatsIn = (a, b) => trs.some((t) => isTreat(t) && t.t >= a && t.t < b);
    if (tr.scope === 'time_window' || tr.scope === 'overnight') {
      const win = tr.scope === 'overnight' ? WINDOWS.overnight : (w || [6, 22]);
      const a = at(day0, win[0]), b = win[1] >= 24 ? day0 + DAY : at(day0, win[1]);
      const xs = inRange(series, a, b);
      if (xs.length < ((b - a) / (5 * MIN)) * 0.5) return null; // under half the readings
      return tr.direction === 'higher' ? highIn(xs, hi) : (lowIn(xs, lo) || treatsIn(a, b));
    }
    if (tr.scope === 'post_meal' || tr.scope === 'post_correction') {
      const isIt = tr.scope === 'post_meal' ? isMeal : isCorrection;
      let list = trs.filter((t) => isIt(t) && t.t >= day0 && t.t < day0 + DAY);
      if (tr.scope === 'post_meal' && w) list = list.filter((t) => { const h = new Date(t.t).getHours(); return h >= w[0] && h < w[1]; });
      if (!list.length) return null;
      let seen = false;
      for (const t of list) {
        if (tr.direction === 'higher') {
          // meals: high in the 3 h after; corrections: still high 2–4 h after
          const xs = tr.scope === 'post_meal' ? inRange(series, t.t, t.t + 3 * HOUR) : inRange(series, t.t + 2 * HOUR, t.t + 4 * HOUR);
          if (xs.length < 6) continue;
          seen = true;
          if (tr.scope === 'post_meal' ? highIn(xs, hi) : xs.every((p) => p.mg > hi)) return true;
        } else {
          const xs = inRange(series, t.t, t.t + 4 * HOUR);
          if (xs.length < 6 && !treatsIn(t.t, t.t + 4 * HOUR)) continue;
          seen = true;
          if (lowIn(xs, lo) || treatsIn(t.t + 20 * MIN, t.t + 4 * HOUR)) return true;
        }
      }
      return seen ? false : null;
    }
    return null; // 'other': no automatic check
  }
  // the last `days` days, oldest first: [{ day, hit }]
  function history (goal, series, trs, lo, hi, now, days) {
    days = days || 14;
    const s = series.slice().sort((a, b) => a.t - b.t);
    const today = dayStart(now);
    const out = [];
    for (let i = days - 1; i >= 0; i--) { const d = new Date(today); d.setDate(d.getDate() - i); const d0 = d.getTime(); out.push({ day: d0, hit: dayHit(goal, d0, s, trs, lo, hi) }); }
    return out;
  }
  const count = (h, v) => h.filter((x) => x.hit === v).length;

  // ---------------------------------------------------------------- status + summary
  // tamed: since the goal started, the trigger didn't happen on 10+ of the last 14 days → ask "Archive it?" (never automatic)
  // needs_review: the review date has passed · improving: fewer days with it this week than last · else watching
  // (only days since the goal started count toward tamed, so a goal can't start out tamed)
  function statusOf (goal, hist, now) {
    const h = hist.slice(-14);
    const since = goal.activeSince != null ? dayStart(goal.activeSince) : -Infinity;
    if (count(h.filter((x) => x.day >= since), false) >= 10) return 'tamed';
    const rd = goal.appointmentRef && goal.appointmentRef.reviewDate;
    if (rd && rd <= now) return 'needs_review';
    const last = h.slice(-7), prev = h.slice(-14, -7);
    const r = (x) => { const n = count(x, true) + count(x, false); return n >= 3 ? count(x, true) / n : null; };
    const a = r(last), b = r(prev);
    if (a != null && b != null && a < b - 0.1) return 'improving';
    return 'watching';
  }
  function summary (hist) {
    const h = hist.slice(-14), last = h.slice(-7), prev = h.slice(-14, -7);
    const n = (x) => count(x, true) + count(x, false);
    const now7 = count(last, true), was7 = count(prev, true);
    const headlineDelta = n(last) ? (n(prev) ? was7 + ' → ' + now7 + ' days a week' : now7 + ' of the last ' + n(last) + ' days') : 'Not enough data yet';
    const trendLabel = !n(last) || !n(prev) ? 'New' : now7 < was7 ? 'Fewer than last week' : now7 > was7 ? 'More than last week' : 'Same as last week';
    return { headlineDelta, trendLabel, windowDays: 14 };
  }

  // ---------------------------------------------------------------- Things to Watch (the flagger)
  // Checks your last 14 days against a fixed list of patterns and returns up to `max` (3) suggestions,
  // strongest first. Lows always rank above highs. It never suggests dose changes.
  function candidates () {
    const out = [{ scope: 'overnight', direction: 'lower', window: 'overnight' }, { scope: 'overnight', direction: 'higher', window: 'overnight' }];
    for (const w of ['morning', 'midday', 'evening', 'late']) for (const d of ['higher', 'lower']) out.push({ scope: 'time_window', direction: d, window: w });
    for (const w of ['breakfast', 'lunch', 'dinner']) for (const d of ['higher', 'lower']) out.push({ scope: 'post_meal', direction: d, window: w });
    out.push({ scope: 'post_correction', direction: 'lower' }, { scope: 'post_correction', direction: 'higher' });
    return out;
  }
  const MIN_HITS = { lower: 3, higher: 5 };
  function detect (series, trs, lo, hi, now, opts) {
    opts = opts || {};
    const skip = new Set(opts.exclude || []); // keyOf() of goals you already have, snoozed or dismissed
    const max = opts.max || 3;
    const found = [];
    for (const tr of candidates()) {
      const g = normalize({ id: 'sug-' + tr.scope + '-' + tr.direction + '-' + (tr.window || 'any'), source: 'insight_flagged', stage: 'suggested', trigger: tr });
      if (skip.has(keyOf(g))) continue;
      const h = history(g, series, trs, lo, hi, now, 14);
      const hits = h.filter((x) => x.hit === true), seen = hits.length + count(h, false);
      if (hits.length < MIN_HITS[tr.direction] || seen < 5 || hits.length / seen < (tr.direction === 'lower' ? 0.2 : 0.4)) continue;
      g.evidence = { count: hits.length, of: seen, firstSeen: hits[0].day, lastSeen: hits[hits.length - 1].day, windowDays: 14 };
      g.metricSummary = summary(h);
      g.score = (tr.direction === 'lower' ? 10 : 0) + hits.length / seen + hits.length / 100; // lows always first (safety)
      found.push(g);
    }
    found.sort((a, b) => b.score - a.score);
    // one suggestion per time of day and direction (a post-breakfast high and a morning high are the same story)
    const out = [], took = new Set();
    const zone = (g) => g.trigger.direction + '|' + ({ breakfast: 'morning', lunch: 'midday', dinner: 'evening' }[g.trigger.window] || g.trigger.window || g.trigger.scope);
    for (const g of found) { if (took.has(zone(g))) continue; took.add(zone(g)); out.push(g); if (out.length >= max) break; }
    return out;
  }

  // ---------------------------------------------------------------- quests (one per active goal)
  // Action quests: things in your control. "auto" ones tick themselves from your logs; "manual" ones you tap.
  function questFor (goal) {
    if (!goal || goal.stage !== 'active') return null;
    const tr = goal.trigger, w = WINDOWS[tr.window];
    const wl = w ? w[2].toLowerCase() : '';
    const q = (kind, check, title, why) => ({ id: 'q-' + goal.id, goalId: goal.id, kind, check, title, why, target: 5, of: 7, window: tr.window || null });
    if (tr.scope === 'post_meal' && tr.direction === 'higher') return q('auto', 'prebolus', 'Pre-bolus before ' + (wl || 'meals'), 'Insulin 10–15 min before you eat gives it a head start on the food. Use “eat in…” in Food & Bolus.');
    if (tr.scope === 'post_meal') return q('manual', 'snackready', 'Keep a snack ready 2–3 h after ' + (wl || 'meals'), 'So a dip after the meal is easy to catch.');
    if (tr.scope === 'post_correction' && tr.direction === 'lower') return q('auto', 'nostack', 'No stacked corrections', 'Leave 3 h after any rapid insulin before correcting again. Check insulin on board first.');
    if (tr.scope === 'post_correction') return q('manual', 'sitecheck', 'Stubborn high? Check pen, needle and insulin first', 'Old or warm insulin and a reused needle are common reasons a correction doesn’t work.');
    if (tr.scope === 'overnight' && tr.direction === 'lower') return q('manual', 'bedcheck', 'Check before bed; snack if under 7', 'A small carb + protein snack helps when you’re heading to bed on the low side.');
    if (tr.scope === 'overnight') return q('auto', 'basal', 'Long-acting insulin on time', 'Taking it at the same time each day keeps overnight steady.');
    if (tr.scope === 'time_window' && tr.direction === 'higher' && tr.window === 'morning') return q('auto', 'basal', 'Long-acting insulin on time', 'A late or missed long-acting dose often shows up as morning highs.');
    if (tr.scope === 'time_window' && tr.direction === 'higher') return q('auto', 'move', '10-minute walk in the ' + (wl || 'day'), 'A short walk helps your body use sugar for hours after.');
    if (tr.scope === 'time_window') return q('manual', 'carry', 'Carry fast sugar in the ' + (wl || 'day'), 'So a low in that window is quick to treat.');
    return q('manual', 'checkin', 'Check in on: ' + goal.title, 'Tap when you’ve looked at it today.');
  }
  // did you do an auto quest on a day? true / false (null = it doesn't check itself)
  // opts.basalMin: your usual long-acting time in minutes after midnight (null = unknown)
  function questDone (quest, day0, trs, opts) {
    opts = opts || {};
    const end = day0 + DAY;
    const today = trs.filter((t) => t.t >= day0 && t.t < end);
    if (quest.kind !== 'auto') return null;
    if (quest.check === 'prebolus') {
      const w = WINDOWS[quest.window];
      return today.some((t) => {
        if (!(t.insulin > 0) || isBasal(t)) return false;
        const h = new Date(t.t).getHours();
        if (w && !(h >= w[0] && h < w[1])) return false;
        if (Number(t.raw && t.raw.preBolusMin) >= 5) return true;
        return trs.some((m) => isMeal(m) && !(m.insulin > 0) && m.t - t.t >= 5 * MIN && m.t - t.t <= 45 * MIN);
      });
    }
    if (quest.check === 'nostack') {
      const rapid = trs.filter((t) => t.insulin > 0 && !isBasal(t)).sort((a, b) => a.t - b.t);
      return !rapid.some((t, i) => t.t >= day0 && t.t < end && isCorrection(t) && i > 0 && t.t - rapid[i - 1].t < 3 * HOUR);
    }
    if (quest.check === 'basal') {
      const b = today.filter(isBasal);
      if (!b.length) return false;
      if (opts.basalMin == null) return true;
      return b.some((t) => { const d = new Date(t.t); const m = d.getHours() * 60 + d.getMinutes(); const diff = Math.abs(m - opts.basalMin); return Math.min(diff, 1440 - diff) <= 60; });
    }
    if (quest.check === 'move') {
      const w = WINDOWS[quest.window] || [0, 24];
      return today.some((t) => t.eventType === 'Exercise' && new Date(t.t).getHours() >= w[0] && new Date(t.t).getHours() < w[1]);
    }
    return null;
  }
  // this week's progress: days = last 7 days of { day, done } (done from questDone or your taps)
  function progress (quest, days) {
    const done = days.filter((d) => d.done).length;
    return { done, target: quest.target, of: quest.of, complete: done >= quest.target };
  }

  // the last 7 days of a quest, oldest first: [{ day, done, before }] (before = the goal wasn't active yet)
  // tapped(day0) answers manual quests; auto quests check your logs
  function questWeek (quest, goal, now, trs, tapped, opts) {
    const today = dayStart(now), since = dayStart(goal.activeSince || goal.created || now);
    const out = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today); d.setDate(d.getDate() - i); const d0 = d.getTime();
      const before = d0 < since;
      let done = false;
      if (!before) { const a = questDone(quest, d0, trs, opts); done = a === null ? !!(tapped && tapped(d0)) : a; }
      out.push({ day: d0, done: !!done, before });
    }
    return out;
  }
  // your usual long-acting time (minutes after midnight): the median of the last 14 days, or null
  function usualBasalMin (trs, now) {
    const m = trs.filter((t) => isBasal(t) && t.insulin > 0 && now - t.t <= 14 * DAY && t.t <= now).map((t) => { const d = new Date(t.t); return d.getHours() * 60 + d.getMinutes(); }).sort((a, b) => a - b);
    return m.length >= 3 ? m[m.length >> 1] : null;
  }

  // ---------------------------------------------------------------- the card's number
  // highs: average daily peak, last week vs the week before ({ kind: 'peak', from, to } in mg/dL)
  // lows: { kind: 'lows', n, days } = n days with a low in the last `days` (0 lows → days since the last one)
  function dayPeak (goal, day0, series, trs) {
    const tr = goal.trigger, w = WINDOWS[tr.window];
    let xs = [];
    if (tr.scope === 'time_window' || tr.scope === 'overnight') {
      const win = tr.scope === 'overnight' ? WINDOWS.overnight : (w || [6, 22]);
      xs = inRange(series, at(day0, win[0]), win[1] >= 24 ? day0 + DAY : at(day0, win[1]));
    } else if (tr.scope === 'post_meal') {
      for (const t of trs) { if (!isMeal(t) || t.t < day0 || t.t >= day0 + DAY) continue; const h = new Date(t.t).getHours(); if (w && !(h >= w[0] && h < w[1])) continue; xs = xs.concat(inRange(series, t.t, t.t + 3 * HOUR)); }
    } else if (tr.scope === 'post_correction') {
      for (const t of trs) if (isCorrection(t) && t.t >= day0 && t.t < day0 + DAY) xs = xs.concat(inRange(series, t.t + 2 * HOUR, t.t + 4 * HOUR));
    }
    return xs.length >= 6 ? Math.max(...xs.map((p) => p.mg)) : null;
  }
  function metric (goal, hist, series, trs, now) {
    const h = hist.slice(-14);
    if (goal.trigger.direction === 'lower' || goal.trigger.scope === 'other') {
      const last7 = h.slice(-7), n = count(last7, true);
      if (n) return { kind: 'lows', n, days: 7 };
      const lastHit = h.map((x) => x.hit).lastIndexOf(true);
      const quiet = h.slice(lastHit + 1).filter((x) => x.hit === false).length;
      return { kind: 'lows', n: 0, days: quiet };
    }
    const s = series.slice().sort((a, b) => a.t - b.t);
    const avg = (part) => { const v = part.map((x) => dayPeak(goal, x.day, s, trs)).filter((x) => x != null); return v.length >= 2 ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    return { kind: 'peak', from: avg(h.slice(-14, -7)), to: avg(h.slice(-7)) };
  }

  // ---------------------------------------------------------------- the appointment form's "Blood glucose at …"
  const AT = {
    overnight: ['Overnight', { scope: 'overnight', window: 'overnight' }, 'nights'],
    waking: ['Waking up', { scope: 'time_window', window: 'morning' }],
    after_breakfast: ['After breakfast', { scope: 'post_meal', window: 'breakfast' }],
    after_lunch: ['After lunch', { scope: 'post_meal', window: 'lunch' }],
    after_dinner: ['After dinner', { scope: 'post_meal', window: 'dinner' }],
    between_meals: ['Between meals', { scope: 'time_window', window: 'midday' }],
    evening: ['Evening', { scope: 'time_window', window: 'evening' }],
    bedtime: ['Bedtime', { scope: 'time_window', window: 'late' }],
    post_correction: ['After corrections', { scope: 'post_correction' }],
    any: ['Any time', { scope: 'other' }],
  };
  const concernTrigger = (at, direction) => Object.assign({ direction: direction === 'lower' ? 'lower' : 'higher' }, (AT[at] || AT.any)[1]);
  // a pattern from Insights → an active goal (replaces the old 7-day experiment button)
  const SLOT_WIN = { breakfast: 'breakfast', lunch: 'lunch', dinner: 'dinner' };
  function fromInsight (ins, now) {
    const tr = Object.assign({}, EXP_TRIGGER[ins.id] || inferTrigger(ins.title));
    if (ins.slot && SLOT_WIN[ins.slot] && tr.scope === 'post_meal') tr.window = SLOT_WIN[ins.slot];
    return normalize({ id: 'ins-' + ins.id + '-' + (now || Date.now()).toString(36), title: ins.title, source: 'insight_flagged', stage: 'active', trigger: tr, origin: 'insight:' + ins.id, lookingFor: ins.experiment || '', created: now || Date.now(), activeSince: now || Date.now() });
  }

  // ---------------------------------------------------------------- lifecycle
  // archiving or pausing a goal pauses its quest (quests only exist for active goals)
  function setStage (goal, stage, now) {
    const next = pick(stage, STAGES, goal.stage);
    const g = normalize(Object.assign({}, goal, { stage: next, updated: now || Date.now() }, next === 'active' && goal.stage !== 'active' ? { activeSince: now || Date.now() } : {}));
    if (g.stage === 'archived') g.archivedAt = now || Date.now();
    return g;
  }
  // next visit: active appointment goals + anything saved for the visit
  function visitPrep (goals) {
    const byNew = (a, b) => (b.updated || 0) - (a.updated || 0);
    return {
      active: goals.filter((g) => g.stage === 'active' && g.source === 'appointment').sort(byNew),
      flagged: goals.filter((g) => g.stage === 'visit_prep').sort(byNew),
      ownGoals: goals.filter((g) => g.stage === 'active' && g.source === 'insight_flagged').sort(byNew),
    };
  }

  const api = {
    TYPE, SCOPES, STAGES, STATUSES, PARAMS, WINDOWS, labelFor, normalize, keyOf, toTreatment, fromTreatments,
    inferTrigger, fromVisits, fromExperiment, merge, dayHit, history, statusOf, summary, detect, questFor, questDone, questWeek, usualBasalMin, progress, dayPeak, metric, AT, concernTrigger, fromInsight, setStage, visitPrep,
    isMeal, isCorrection, isTreat, isBasal,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CGMHubGoals = api;
})(typeof window !== 'undefined' ? window : this);
