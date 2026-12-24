'use strict';
/* Glyco Quest carb ratio (ICR) and correction factor (ISF) verdicts (verdicts.js).
 * These decide what Insights / Explore say about your settings, so lows must never be hidden
 * and "fits" needs enough clean events. Events are in mg/dL, the shape Explore makes. */
const assert = require('assert');
const V = require('../cgm-hub/verdicts.js');

const MG = V.MG, HOUR = 3600e3;
const mm = (x) => x * MG;
// local time, so time-of-day blocks behave the same in any time zone
const at = (d, h) => new Date(2026, 11, d, h, 0).getTime();
// a clean lunch: starts in range, right dose for the carbs, no earlier insulin
function meal (o) {
  const pre = o.pre != null ? o.pre : 6;
  const hrs = o.at || [7.5, 7, 6.5, 6.2];
  return Object.assign({ t: at(o.day || 1, o.h || 12), kind: 'meal', pre: mm(pre), carbs: 60, units: 6, icrSet: 10, isfSet: mm(2),
    at: { 1: mm(hrs[0]), 2: mm(hrs[1]), 3: mm(hrs[2]), 4: mm(hrs[3]) }, endBg: null, stacked: false }, o.e);
}
function corr (o) {
  const hrs = o.at || [9, 7, 6, 6];
  return Object.assign({ t: at(o.day || 1, o.h || 15), kind: 'corr', pre: mm(o.pre || 10), carbs: 0, units: o.units || 2, isfSet: mm(2),
    at: { 1: mm(hrs[0]), 2: mm(hrs[1]), 3: mm(hrs[2]), 4: mm(hrs[3]) }, endBg: null, stacked: false }, o.e);
}

describe('Glyco Quest ICR / ISF verdicts (verdicts.js)', function () {
  describe('time-of-day blocks', function () {
    it('each hour lands in the right block', function () {
      const want = { 0: 'overnight', 5: 'overnight', 6: 'morning', 10: 'morning', 11: 'midday', 15: 'midday', 16: 'evening', 21: 'evening', 22: 'late', 23: 'late' };
      for (const h in want) assert.strictEqual(V.blockOf(at(1, Number(h))), want[h], 'hour ' + h);
    });

    it('byBlock gives one verdict per block that has events', function () {
      const out = V.byBlock([meal({ h: 8 }), meal({ h: 12 }), meal({ h: 13, day: 2 })], (l) => ({ n: l.length }));
      assert.deepStrictEqual(out.map((b) => [b.block, b.n]), [['morning', 1], ['midday', 2]]);
    });
  });

  describe('one event', function () {
    it('lowest point includes the hourly readings and the reported nadir', function () {
      assert.strictEqual(V.outcome(meal({})).nadir, mm(6));
      assert.strictEqual(V.outcome(meal({ e: { nadir: mm(5) } })).nadir, mm(5));
    });

    it('4.2 or lower, a low, or a treat counts as low-interrupted', function () {
      assert.strictEqual(V.outcome(meal({ at: [6, 4.2, 5, 6] })).lowInterrupted, true);
      assert.strictEqual(V.outcome(meal({ at: [6, 4.3, 5, 6] })).lowInterrupted, false);
      assert.strictEqual(V.outcome(meal({ e: { lowIn: true } })).lowInterrupted, true);
      assert.strictEqual(V.outcome(meal({ e: { cutTreat: true } })).lowInterrupted, true);
    });

    it('end change uses 4 h, or the last reading if the event was cut short (never dropped)', function () {
      assert.ok(Math.abs(V.outcome(meal({ at: [8, 8, 8, 9] })).delta - mm(3)) < 1e-9);
      const cut = meal({ e: { at: { 1: mm(8) }, endBg: mm(7) } });
      assert.ok(Math.abs(V.outcome(cut).delta - mm(1)) < 1e-9);
    });

    it('early dip of 2.0+ then back near the start by 3–4 h is a rebound', function () {
      assert.strictEqual(V.outcome(meal({ pre: 7, at: [5, 4.9, 6.5, 7] })).rebound, true);
      assert.strictEqual(V.outcome(meal({ pre: 7, at: [5.5, 5.5, 6.5, 7] })).rebound, false, 'dip under 2.0');
      assert.strictEqual(V.outcome(meal({ pre: 7, at: [5, 4.9, 5, 5] })).rebound, false, 'stayed down');
      assert.strictEqual(V.outcome(meal({ pre: 7, at: [5, 4.1, 6.5, 7] })).rebound, false, 'a low is not a rebound');
    });
  });

  describe('overlapping insulin (stacked)', function () {
    it('a dose in the 4 h before marks the event; 4 h or more before does not', function () {
      const fresh = (h) => { const e = meal({ h }); delete e.stacked; return e; };
      const l = V.markStacked([fresh(8), fresh(11), fresh(16)]);
      assert.deepStrictEqual(l.map((e) => e.stacked), [false, true, false]);
    });

    it('keeps a stacked value that was already set', function () {
      const l = V.markStacked([meal({ h: 8, e: { stacked: true } })]);
      assert.strictEqual(l[0].stacked, true);
      const e = meal({ h: 9 }); delete e.stacked;
      assert.strictEqual(V.markStacked([meal({ h: 8 }), e])[1].stacked, true);
    });
  });

  describe('carb ratio (ICR)', function () {
    it('three clean meals ending near the start: fits', function () {
      const r = V.icrVerdict([meal({ day: 1 }), meal({ day: 2 }), meal({ day: 3 })]);
      assert.strictEqual(r.clean.length, 3);
      assert.strictEqual(r.verdict.cls, 'ok');
      assert.match(r.verdict.text, /fits/);
    });

    it('fewer than 3 clean meals: not enough data', function () {
      const r = V.icrVerdict([meal({ day: 1 }), meal({ day: 2 })]);
      assert.strictEqual(r.verdict.cls, 'none');
      assert.match(r.verdict.text, /2 of 3/);
    });

    it('not enough data still warns if a clean meal went low', function () {
      const r = V.icrVerdict([meal({ day: 1, at: [6, 3.9, 5, 6] }), meal({ day: 2 })]);
      assert.strictEqual(r.verdict.cls, 'warn');
      assert.match(r.verdict.text, /dipped to 3\.9/);
    });

    it('each reason a meal is not clean is listed', function () {
      const r = V.icrVerdict([
        meal({ e: { kind: 'mealcorr' } }),
        meal({ pre: 11 }),
        meal({ pre: 4.4 }),
        meal({ e: { icrSet: null } }),
        meal({ e: { stacked: true } }),
        meal({ e: { units: 8 } }),
      ]);
      const why = r.rows.map((x) => x.why.join('; '));
      assert.match(why[0], /correction/);
      assert.match(why[1], /11\.0/);
      assert.match(why[2], /4\.4/);
      assert.match(why[3], /no carb ratio/);
      assert.match(why[4], /earlier dose/);
      assert.match(why[5], /extra insulin/);
      assert.strictEqual(r.clean.length, 0);
    });

    it('start limits 4.5 and 9.0 are allowed', function () {
      const r = V.icrVerdict([meal({ pre: 4.5 }), meal({ pre: 9.0 })]);
      assert.strictEqual(r.clean.length, 2);
    });

    it('dose tolerance: ±10% plus 0.5 u is still the right dose', function () {
      // 60 g / 10 = 6 u; extra above 6 × 1.1 + 0.5 = 7.1 u
      assert.strictEqual(V.icrVerdict([meal({ e: { units: 7.1 } })]).rows[0].dose.extra, false);
      assert.strictEqual(V.icrVerdict([meal({ e: { units: 7.2 } })]).rows[0].dose.extra, true);
      // short below 6 × 0.9 − 0.5 = 4.9 u (noted, but still clean)
      const short = V.icrVerdict([meal({ e: { units: 4.8 } })]).rows[0];
      assert.strictEqual(short.dose.short, true);
      assert.strictEqual(short.clean, true);
    });

    it('lows are never hidden: every low counts in the wider picture, clean or not', function () {
      const r = V.icrVerdict([meal({ pre: 11, at: [6, 3.5, 5, 6] }), meal({ day: 2 }), meal({ day: 3, e: { stacked: true }, at: [5, 4.0, 5, 6] })]);
      assert.strictEqual(r.wider.n, 3);
      assert.strictEqual(r.wider.lows, 2);
      assert.strictEqual(r.wider.lowsExplained.length, 2);
    });

    it('a quarter or more of clean meals going low: too strong, never "fits"', function () {
      const l = [1, 2, 3].map((d) => meal({ day: d })).concat(meal({ day: 4, at: [6, 4.0, 5, 6] }));
      const r = V.icrVerdict(l);
      assert.strictEqual(r.verdict.cls, 'warn');
      assert.match(r.verdict.text, /1 of 4 went low/);
    });

    it('half or more rebound: a timing tip, not a ratio change', function () {
      const reb = (d) => meal({ day: d, pre: 7, at: [5, 4.9, 6.5, 7] });
      const r = V.icrVerdict([reb(1), reb(2), meal({ day: 3 })]);
      assert.strictEqual(r.verdict.cls, 'tip');
      assert.match(r.verdict.text, /timing/);
    });

    it('typically ending over 2.0 above the start: ratio may be too weak', function () {
      const r = V.icrVerdict([1, 2, 3].map((d) => meal({ day: d, at: [9, 9.5, 9, 8.5] })));
      assert.strictEqual(r.verdict.cls, 'warn');
      assert.match(r.verdict.text, /2\.5 above.*too weak/);
    });

    it('typically ending over 2.0 below the start: ratio may be strong', function () {
      const r = V.icrVerdict([1, 2, 3].map((d) => meal({ day: d, pre: 8.5, at: [7, 6.5, 6.2, 6.0] })));
      assert.strictEqual(r.verdict.cls, 'warn');
      assert.match(r.verdict.text, /2\.5 below.*strong/);
    });

    it('custom start range is used when given', function () {
      const r = V.icrVerdict([meal({ pre: 10 })], { lo: mm(4), hi: mm(12) });
      assert.strictEqual(r.clean.length, 1);
    });
  });

  describe('correction factor (ISF)', function () {
    it('drop per unit uses the lowest point', function () {
      const r = V.isfVerdict([corr({ pre: 10, units: 2, at: [9, 7, 6, 6] })]);
      assert.ok(Math.abs(r.rows[0].perU - mm(2)) < 1e-9);
    });

    it('carbs, earlier insulin, no ISF or no insulin make it not clean', function () {
      const r = V.isfVerdict([corr({ e: { carbs: 15 } }), corr({ e: { stacked: true } }), corr({ e: { isfSet: null } }), corr({ e: { units: 0 } })]);
      const why = r.rows.map((x) => x.why.join('; '));
      assert.match(why[0], /carbs/); assert.match(why[1], /earlier dose/); assert.match(why[2], /no ISF/); assert.match(why[3], /no insulin/);
      assert.strictEqual(r.clean.length, 0);
    });

    it('stopped before 2 h is not clean, unless it went low', function () {
      const short = corr({ e: { at: { 1: mm(8) } } });
      assert.match(V.isfVerdict([short]).rows[0].why.join(), /stopped after 1\.0 h/);
      const low = corr({ e: { at: { 1: mm(3.8) } } });
      assert.strictEqual(V.isfVerdict([low]).rows[0].clean, true);
    });

    it('a correction that lands as the setting expects: fits (it is meant to end lower)', function () {
      // 10.0 → 6.2 with 2 u and ISF 2.0: 1 u dropped 1.9. Was wrongly called "too strong" before.
      const r = V.isfVerdict([1, 2, 3].map((d) => corr({ day: d, pre: 10, units: 2, at: [9, 7.5, 6.5, 6.2] })));
      assert.strictEqual(r.clean.length, 3);
      assert.strictEqual(r.verdict.cls, 'ok');
      assert.match(r.verdict.text, /1 u drops you 1\.9, close to your setting of 2\.0.*fits/);
    });

    it('a correction with almost no drop: too weak', function () {
      const r = V.isfVerdict([1, 2, 3].map((d) => corr({ day: d, pre: 8, units: 2, at: [7.5, 6.8, 6.4, 6.4] })));
      assert.strictEqual(r.verdict.cls, 'warn');
      assert.match(r.verdict.text, /only drops you 0\.8 .*too weak/);
    });

    it('a quarter or more going low (or treated) is too strong, even if the average drop looks right', function () {
      const ok = (d) => corr({ day: d, pre: 10, units: 2, at: [9, 7.5, 6.5, 6.2] });
      const r = V.isfVerdict([ok(1), ok(2), ok(3), corr({ day: 4, pre: 10, units: 2, at: [8, 6, 5, 5], e: { cutTreat: true } })]);
      assert.strictEqual(r.verdict.cls, 'warn');
      assert.match(r.verdict.text, /1 of 4 went low.*too strong/);
    });

    it('boundaries: 0.75× and 1.25× the setting still fit', function () {
      const one = (drop) => [1, 2, 3].map((d) => corr({ day: d, pre: 10, units: 1, at: [10, 10 - drop, 10 - drop, 10 - drop] }));
      assert.strictEqual(V.isfVerdict(one(2.5)).verdict.cls, 'ok');
      assert.strictEqual(V.isfVerdict(one(1.5)).verdict.cls, 'ok');
      assert.strictEqual(V.isfVerdict(one(2.6)).verdict.cls, 'warn');
      assert.strictEqual(V.isfVerdict(one(1.4)).verdict.cls, 'warn');
    });

    it('drops much more than the setting: corrections too strong', function () {
      const r = V.isfVerdict([1, 2, 3].map((d) => corr({ day: d, pre: 12, units: 2, at: [10, 8, 6.5, 6.5] })));
      assert.strictEqual(r.verdict.cls, 'warn');
      assert.match(r.verdict.text, /too strong/);
    });

    it('drops much less than the setting: corrections too weak', function () {
      const r = V.isfVerdict([1, 2, 3].map((d) => corr({ day: d, pre: 12, units: 2, at: [11.5, 11, 10.5, 10.5] })));
      assert.strictEqual(r.verdict.cls, 'warn');
      assert.match(r.verdict.text, /too weak/);
    });

    it('one or two clean corrections far from the setting: an early hint', function () {
      const r = V.isfVerdict([corr({ pre: 12, units: 1, at: [9, 7, 6.5, 6.5] })]);
      assert.strictEqual(r.verdict.cls, 'warn');
      assert.match(r.verdict.text, /Early hint \(only 1 of 3/);
    });
  });
});
