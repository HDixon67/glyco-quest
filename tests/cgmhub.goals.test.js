'use strict';
/* Glyco Quest Goals & Quests core (goals.js): the GoalConcern model, Nightscout versions, folding in visits
 * and experiments, the day check, tamed / improving, the Things to Watch flagger and the quests. */
const assert = require('assert');
const G = require('../cgm-hub/goals.js');

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const LO = 70, HI = 180;
const at = (d, h, m) => new Date(2026, 11, d, h, m || 0).getTime(); // Dec d, local time
const NOW = at(26, 12);
// 5-minute readings from a to b at value fn(t)
function cgm (a, b, fn) { const out = []; for (let t = a; t < b; t += 5 * MIN) out.push({ t, mg: typeof fn === 'function' ? fn(t) : fn }); return out; }
// 14 days of flat 120 mg/dL
function flat (from, to) { return cgm(at(from, 0), at(to, 0) + DAY, 120); }
// overwrite readings in [a, b) with value v
function spike (series, a, b, v) { for (const p of series) if (p.t >= a && p.t < b) p.mg = v; return series; }

describe('Glyco Quest goals (goals.js)', function () {
  describe('model', function () {
    it('normalize fills defaults and builds a label from the trigger', function () {
      const g = G.normalize({ trigger: { scope: 'time_window', direction: 'higher', window: 'morning' } });
      assert.strictEqual(g.title, 'Morning highs');
      assert.strictEqual(g.stage, 'suggested');
      assert.strictEqual(g.status, 'watching');
      assert.strictEqual(g.source, 'insight_flagged');
      assert.ok(g.id);
      assert.strictEqual(G.normalize({ stage: 'nonsense' }).stage, 'suggested');
      assert.strictEqual(G.normalize({ trigger: { scope: 'overnight', direction: 'lower' } }).title, 'Overnight lows');
      assert.strictEqual(G.normalize({ trigger: { scope: 'post_meal', direction: 'higher', window: 'dinner' } }).title, 'Highs after dinner');
    });
    it('keeps the adjustment (old → new) as text', function () {
      const g = G.normalize({ adjustment: { parameter: 'ICR', window: 'breakfast', from_value: 10, to_value: 8 } });
      assert.deepStrictEqual([g.adjustment.parameter, g.adjustment.from_value, g.adjustment.to_value], ['ICR', '10', '8']);
      assert.strictEqual(G.normalize({ adjustment: { parameter: 'dose' } }).adjustment.parameter, 'other');
    });
  });

  describe('Nightscout versions', function () {
    it('the newest rev of each goal wins; deleted goals drop out', function () {
      const g = G.normalize({ id: 'g1', title: 'Morning highs', stage: 'active' });
      const v1 = G.toTreatment(g, 1, at(20, 9));
      const v2 = G.toTreatment(G.setStage(g, 'archived', at(22, 9)), 2, at(22, 9));
      const other = G.toTreatment(G.normalize({ id: 'g2', title: 'Lows after dinner' }), 1, at(21, 9));
      assert.strictEqual(v1.eventType, 'GQ Goal');
      const out = G.fromTreatments([v2, v1, other, { eventType: 'Note' }]);
      assert.strictEqual(out.length, 2);
      assert.strictEqual(out.find((x) => x.id === 'g1').stage, 'archived');
      assert.strictEqual(out.find((x) => x.id === 'g1').rev, 2);
      const del = Object.assign(G.toTreatment(g, 3, at(23, 9)), { deleted: true });
      assert.strictEqual(G.fromTreatments([v1, v2, del, other]).length, 1);
    });
  });

  describe('folding in visits and experiments', function () {
    it('reads what a typed concern is about', function () {
      assert.deepStrictEqual(G.inferTrigger('Morning highs'), { scope: 'time_window', direction: 'higher', window: 'morning' });
      assert.deepStrictEqual(G.inferTrigger('lows overnight'), { scope: 'overnight', direction: 'lower', window: 'overnight' });
      assert.deepStrictEqual(G.inferTrigger('Spikes after breakfast'), { scope: 'post_meal', direction: 'higher', window: 'breakfast' });
      assert.strictEqual(G.inferTrigger('lows after corrections').scope, 'post_correction');
      assert.strictEqual(G.inferTrigger('check feet').scope, 'other');
    });
    it('open visit watch items become active appointment goals; done ones are skipped', function () {
      const v = { t: at(10, 14), who: ['Endocrinologist'], changes: [], raw: { settings: [{ kind: 'ratio', from: '1:10', to: '1:8', text: 'Breakfast 1:10 → 1:8' }] },
        watch: [{ id: 'w1', text: 'Morning highs', checkDays: 14, status: 'watching' }, { id: 'w2', text: 'Old thing', status: 'done' }, { id: 'w3', text: '  ' }] };
      const out = G.fromVisits([v]);
      assert.strictEqual(out.length, 1);
      const g = out[0];
      assert.strictEqual(g.id, 'visit-w1');
      assert.deepStrictEqual([g.source, g.stage, g.origin], ['appointment', 'active', 'visit']);
      assert.strictEqual(g.adjustment.parameter, 'ICR');
      assert.strictEqual(g.adjustment.to_value, '1:8');
      assert.strictEqual(g.appointmentRef.provider, 'Endocrinologist');
      assert.strictEqual(g.appointmentRef.reviewDate, at(10, 14) + 14 * DAY);
    });
    it('a running experiment becomes an active goal; a finished one does not', function () {
      const g = G.fromExperiment({ id: 'nightlows', title: 'Overnight lows', text: 'Check before bed', start: '2026-12-20' });
      assert.deepStrictEqual([g.stage, g.trigger.scope, g.trigger.direction], ['active', 'overnight', 'lower']);
      assert.strictEqual(G.fromExperiment({ id: 'nightlows', finished: true }), null);
    });
    it('a saved goal beats a folded-in one with the same id', function () {
      const saved = [G.normalize({ id: 'visit-w1', stage: 'archived' })];
      const out = G.merge(saved, [G.normalize({ id: 'visit-w1', stage: 'active' }), G.normalize({ id: 'visit-w2', stage: 'active' })]);
      assert.strictEqual(out.length, 2);
      assert.strictEqual(out.find((x) => x.id === 'visit-w1').stage, 'archived');
    });
  });

  describe('did it happen on a day?', function () {
    const morningHigh = G.normalize({ trigger: { scope: 'time_window', direction: 'higher', window: 'morning' } });
    it('30+ min over your high in the window counts; 20 min does not', function () {
      const s = spike(flat(25, 25), at(25, 7), at(25, 7, 30), 220);
      assert.strictEqual(G.dayHit(morningHigh, at(25, 0), s, [], LO, HI), true);
      const s2 = spike(flat(25, 25), at(25, 7), at(25, 7, 20), 220);
      assert.strictEqual(G.dayHit(morningHigh, at(25, 0), s2, [], LO, HI), false);
    });
    it('not enough readings = cannot tell', function () {
      assert.strictEqual(G.dayHit(morningHigh, at(25, 0), cgm(at(25, 6), at(25, 7), 220), [], LO, HI), null);
    });
    it('a low treat counts as a low even if you never dropped under the line', function () {
      const g = G.normalize({ trigger: { scope: 'overnight', direction: 'lower' } });
      const treat = { t: at(25, 3), carbs: 15, eventType: 'Carb Correction', notes: 'juice' };
      assert.strictEqual(G.dayHit(g, at(25, 0), flat(25, 25), [treat], LO, HI), true);
      assert.strictEqual(G.dayHit(g, at(25, 0), flat(25, 25), [], LO, HI), false);
    });
    it('after a meal: only meals in the slot count; no meal = cannot tell', function () {
      const g = G.normalize({ trigger: { scope: 'post_meal', direction: 'higher', window: 'breakfast' } });
      const meal = { t: at(25, 8), carbs: 50, insulin: 5, eventType: 'Meal Bolus' };
      const s = spike(flat(25, 25), at(25, 9), at(25, 10), 230);
      assert.strictEqual(G.dayHit(g, at(25, 0), s, [meal], LO, HI), true);
      assert.strictEqual(G.dayHit(g, at(25, 0), flat(25, 25), [meal], LO, HI), false);
      assert.strictEqual(G.dayHit(g, at(25, 0), s, [], LO, HI), null);
      const dinner = Object.assign({}, meal, { t: at(25, 18) });
      assert.strictEqual(G.dayHit(g, at(25, 0), s, [dinner], LO, HI), null);
    });
    it('a correction that never brings you down counts as a correction high', function () {
      const g = G.normalize({ trigger: { scope: 'post_correction', direction: 'higher' } });
      const corr = { t: at(25, 14), insulin: 2, carbs: 0, eventType: 'Correction Bolus' };
      assert.strictEqual(G.dayHit(g, at(25, 0), spike(flat(25, 25), at(25, 13), at(25, 19), 240), [corr], LO, HI), true);
      assert.strictEqual(G.dayHit(g, at(25, 0), spike(flat(25, 25), at(25, 13), at(25, 15), 240), [corr], LO, HI), false);
    });
  });

  describe('status', function () {
    const g = Object.assign(G.normalize({ trigger: { scope: 'time_window', direction: 'higher', window: 'morning' } }), { activeSince: 0 });
    const hist = (pattern) => pattern.split('').map((c, i) => ({ day: i, hit: c === 'x' ? true : c === '.' ? false : null }));
    it('tamed when it did not happen on 10+ of the last 14 days', function () {
      assert.strictEqual(G.statusOf(g, hist('xx..x.........'), NOW), 'tamed');
      assert.strictEqual(G.statusOf(g, hist('xxxxx.........'), NOW), 'improving');
    });
    it('improving when this week has fewer days with it than last week', function () {
      assert.strictEqual(G.statusOf(g, hist('xxxxx.xx.x.x..'), NOW), 'improving');
      assert.strictEqual(G.statusOf(g, hist('xxxxxxxxxxxxxx'), NOW), 'watching');
    });
    it('needs review once the review date passes (unless tamed)', function () {
      const r = Object.assign(G.normalize({ trigger: g.trigger, appointmentRef: { reviewDate: NOW - DAY } }), { activeSince: 0 });
      assert.strictEqual(G.statusOf(r, hist('xxxxxxxxxxxxxx'), NOW), 'needs_review');
    });
    it('a goal that just started is never tamed (only days since it started count)', function () {
      const days = Array.from({ length: 14 }, (_, i) => ({ day: at(13 + i, 0), hit: false })); // Dec 13–26, all quiet
      assert.notStrictEqual(G.statusOf(Object.assign({}, g, { activeSince: at(24, 9) }), days, NOW), 'tamed');
      assert.strictEqual(G.statusOf(Object.assign({}, g, { activeSince: at(13, 9) }), days, NOW), 'tamed');
    });
    it('summary says how many days a week, then vs last week', function () {
      const s = G.summary(hist('xxxx...xx.....'));
      assert.strictEqual(s.headlineDelta, '4 → 2 days a week');
      assert.strictEqual(s.trendLabel, 'Fewer than last week');
      assert.strictEqual(G.summary(hist('??????????????')).headlineDelta, 'Not enough data yet');
    });
  });

  describe('Things to Watch (flagger)', function () {
    function twoWeeks () { return flat(13, 26); }
    it('finds morning highs that happen most days, and nothing in flat data', function () {
      const s = twoWeeks();
      for (let d = 13; d <= 26; d++) if (d % 3) spike(s, at(d, 7), at(d, 9), 230);
      const out = G.detect(s, [], LO, HI, NOW);
      assert.ok(out.length >= 1);
      assert.strictEqual(out[0].trigger.window, 'morning');
      assert.strictEqual(out[0].trigger.direction, 'higher');
      assert.ok(out[0].evidence.count >= 5);
      assert.strictEqual(G.detect(twoWeeks(), [], LO, HI, NOW).length, 0);
    });
    it('lows outrank highs and need fewer days (3)', function () {
      const s = twoWeeks();
      for (let d = 13; d <= 26; d++) if (d % 3) spike(s, at(d, 15), at(d, 17), 230); // afternoon highs most days
      for (const d of [15, 19, 23]) spike(s, at(d, 3), at(d, 3, 20), 60); // 3 overnight lows
      const out = G.detect(s, [], LO, HI, NOW);
      assert.strictEqual(out[0].trigger.scope, 'overnight');
      assert.strictEqual(out[0].trigger.direction, 'lower');
      assert.ok(out.some((g) => g.trigger.window === 'midday' && g.trigger.direction === 'higher'));
    });
    it('skips goals you already have, snoozed or dismissed', function () {
      const s = twoWeeks();
      for (let d = 13; d <= 26; d++) if (d % 3) spike(s, at(d, 7), at(d, 9), 230);
      const have = G.normalize({ trigger: { scope: 'time_window', direction: 'higher', window: 'morning' } });
      const out = G.detect(s, [], LO, HI, NOW, { exclude: [G.keyOf(have)] });
      assert.ok(!out.some((g) => g.trigger.window === 'morning' && g.trigger.scope === 'time_window' && g.trigger.direction === 'higher'));
    });
    it('returns at most 3, one per time of day', function () {
      const s = twoWeeks();
      for (let d = 13; d <= 26; d++) { spike(s, at(d, 1), at(d, 2), 230); spike(s, at(d, 7), at(d, 9), 230); spike(s, at(d, 13), at(d, 15), 230); spike(s, at(d, 18), at(d, 20), 230); spike(s, at(d, 22), at(d, 23), 230); }
      const out = G.detect(s, [], LO, HI, NOW);
      assert.strictEqual(out.length, 3);
      assert.strictEqual(new Set(out.map((g) => g.trigger.window)).size, 3);
    });
  });

  describe('quests', function () {
    it('only active goals get a quest, linked by goalId', function () {
      const g = G.normalize({ id: 'g1', stage: 'active', trigger: { scope: 'post_meal', direction: 'higher', window: 'breakfast' } });
      const q = G.questFor(g);
      assert.strictEqual(q.goalId, 'g1');
      assert.strictEqual(q.check, 'prebolus');
      assert.strictEqual(q.kind, 'auto');
      assert.match(q.title, /breakfast/);
      assert.strictEqual(G.questFor(G.setStage(g, 'archived')), null);
      assert.strictEqual(G.questFor(G.setStage(g, 'visit_prep')), null);
    });
    it('every trigger gets an action quest, never a dose change', function () {
      for (const scope of G.SCOPES) for (const direction of ['higher', 'lower']) {
        const q = G.questFor(G.normalize({ stage: 'active', trigger: { scope, direction } }));
        assert.ok(q && q.title, scope + ' ' + direction);
        assert.doesNotMatch(q.title + q.why, /increase|decrease|change your (dose|ratio)/i);
      }
    });
    it('pre-bolus: a bolus 5–45 min before a carb-only meal, or a logged pre-bolus', function () {
      const q = G.questFor(G.normalize({ stage: 'active', trigger: { scope: 'post_meal', direction: 'higher', window: 'breakfast' } }));
      const day = at(25, 0);
      const bolus = { t: at(25, 7, 45), insulin: 5, carbs: 0, eventType: 'Meal Bolus' };
      const food = { t: at(25, 8), carbs: 50, insulin: 0, eventType: 'Carb Correction' };
      assert.strictEqual(G.questDone(q, day, [bolus, food]), true);
      assert.strictEqual(G.questDone(q, day, [{ t: at(25, 8), insulin: 5, carbs: 50, eventType: 'Meal Bolus' }]), false);
      assert.strictEqual(G.questDone(q, day, [{ t: at(25, 8), insulin: 5, eventType: 'Meal Bolus', raw: { preBolusMin: 15 } }]), true);
    });
    it('no stacking: a correction within 3 h of other rapid insulin fails the day', function () {
      const q = G.questFor(G.normalize({ stage: 'active', trigger: { scope: 'post_correction', direction: 'lower' } }));
      const meal = { t: at(25, 12), insulin: 5, carbs: 50, eventType: 'Meal Bolus' };
      assert.strictEqual(G.questDone(q, at(25, 0), [meal, { t: at(25, 13), insulin: 2, carbs: 0 }]), false);
      assert.strictEqual(G.questDone(q, at(25, 0), [meal, { t: at(25, 16), insulin: 2, carbs: 0 }]), true);
    });
    it('long-acting on time: within an hour of your usual time', function () {
      const q = G.questFor(G.normalize({ stage: 'active', trigger: { scope: 'overnight', direction: 'higher' } }));
      const dose = (h, m) => ({ t: at(25, h, m), insulin: 20, eventType: 'Temp Basal', notes: 'Long-acting' });
      assert.strictEqual(G.questDone(q, at(25, 0), [dose(22, 30)], { basalMin: 22 * 60 }), true);
      assert.strictEqual(G.questDone(q, at(25, 0), [dose(23, 30)], { basalMin: 22 * 60 }), false);
      assert.strictEqual(G.questDone(q, at(25, 0), [], { basalMin: 22 * 60 }), false);
      assert.strictEqual(G.questDone(q, at(25, 0), [dose(9, 0)]), true);
    });
    it('manual quests do not check themselves; 5 of 7 days completes it', function () {
      const q = G.questFor(G.normalize({ stage: 'active', trigger: { scope: 'overnight', direction: 'lower' } }));
      assert.strictEqual(q.kind, 'manual');
      assert.strictEqual(G.questDone(q, at(25, 0), []), null);
      const days = [1, 1, 0, 1, 1, 0, 1].map((d) => ({ done: !!d }));
      assert.deepStrictEqual(G.progress(q, days), { done: 5, target: 5, of: 7, complete: true });
    });
  });

  describe('visit prep', function () {
    it('groups appointment goals, saved-for-visit items and your own goals', function () {
      const gs = [
        G.normalize({ id: 'a', source: 'appointment', stage: 'active' }),
        G.normalize({ id: 'b', source: 'insight_flagged', stage: 'visit_prep' }),
        G.normalize({ id: 'c', source: 'insight_flagged', stage: 'active' }),
        G.normalize({ id: 'd', source: 'appointment', stage: 'archived' }),
      ];
      const p = G.visitPrep(gs);
      assert.deepStrictEqual([p.active.map((g) => g.id), p.flagged.map((g) => g.id), p.ownGoals.map((g) => g.id)], [['a'], ['b'], ['c']]);
    });
  });

  describe('quest week', function () {
    it('days before the goal started do not count; manual days come from your taps', function () {
      const g = G.normalize({ stage: 'active', trigger: { scope: 'overnight', direction: 'lower' }, activeSince: at(24, 9) });
      const q = G.questFor(g);
      const tapped = (d0) => d0 === at(25, 0);
      const wk = G.questWeek(q, g, NOW, [], tapped);
      assert.strictEqual(wk.length, 7);
      assert.deepStrictEqual(wk.map((d) => d.before), [true, true, true, true, false, false, false]);
      assert.deepStrictEqual(wk.map((d) => d.done), [false, false, false, false, false, true, false]);
    });
    it('usual long-acting time is the median of the last 14 days (needs 3 doses)', function () {
      const dose = (d, h, m) => ({ t: at(d, h, m), insulin: 20, notes: 'Long-acting' });
      assert.strictEqual(G.usualBasalMin([dose(23, 22, 0), dose(24, 22, 30), dose(25, 21, 50)], NOW), 22 * 60);
      assert.strictEqual(G.usualBasalMin([dose(25, 22, 0)], NOW), null);
    });
  });

  describe('card number, appointment form, insights', function () {
    it('highs: average daily peak last week vs the week before', function () {
      const g = G.normalize({ trigger: { scope: 'time_window', direction: 'higher', window: 'morning' } });
      const s = flat(13, 26);
      for (let d = 13; d <= 19; d++) spike(s, at(d, 7), at(d, 8), 300);
      for (let d = 20; d <= 26; d++) spike(s, at(d, 7), at(d, 8), 200);
      const h = G.history(g, s, [], LO, HI, NOW, 14);
      const m = G.metric(g, h, s, [], NOW);
      assert.deepStrictEqual([m.kind, Math.round(m.from), Math.round(m.to)], ['peak', 300, 200]);
    });
    it('lows: days with a low this week, or quiet days since the last one', function () {
      const g = G.normalize({ trigger: { scope: 'overnight', direction: 'lower' } });
      const hist = (p) => p.split('').map((c, i) => ({ day: i, hit: c === 'x' ? true : c === '.' ? false : null }));
      assert.deepStrictEqual(G.metric(g, hist('..x.....x.....'), [], [], NOW), { kind: 'lows', n: 1, days: 7 });
      assert.deepStrictEqual(G.metric(g, hist('..x..x........'), [], [], NOW), { kind: 'lows', n: 0, days: 8 });
    });
    it('"Blood glucose at After breakfast is consistently Higher" → highs after breakfast', function () {
      const tr = G.concernTrigger('after_breakfast', 'higher');
      assert.deepStrictEqual(tr, { direction: 'higher', scope: 'post_meal', window: 'breakfast' });
      assert.strictEqual(G.labelFor(tr), 'Highs after breakfast');
      assert.strictEqual(G.labelFor(G.concernTrigger('overnight', 'lower')), 'Overnight lows');
      assert.strictEqual(G.concernTrigger('nonsense', 'lower').scope, 'other');
    });
    it('an Insights pattern becomes an active goal with its slot', function () {
      const g = G.fromInsight({ id: 'meallows', title: 'Lows after lunch', slot: 'lunch', experiment: 'Keep a snack ready' }, NOW);
      assert.deepStrictEqual([g.stage, g.trigger.scope, g.trigger.direction, g.trigger.window, g.origin], ['active', 'post_meal', 'lower', 'lunch', 'insight:meallows']);
      assert.strictEqual(G.questFor(g).title, 'Keep a snack ready 2–3 h after lunch');
    });
  });
});
