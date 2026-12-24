'use strict';
/* Glyco Quest glucose summary numbers (glucstats.js): time in range, GMI, CV, low/high events.
 * Hand-checked values. Lows: any amount of time under the line counts, and so does a low you
 * caught with a treat before the line (Heidi's rule, Dec 2026). */
const assert = require('assert');
const G = require('../cgm-hub/glucstats.js');

const MG = 18.0182, MIN = 60000;
const LO = 4.0 * MG, HI = 10.0 * MG;
// readings every 5 min from t=0, values in mmol/L
const series = (mmols) => mmols.map((v, i) => ({ t: i * 5 * MIN, mg: v * MG }));
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-6);
const all = (xs) => G.stats(xs, -Infinity, Infinity, LO, HI);

describe('Glyco Quest glucose stats (glucstats.js)', function () {
  it('no readings gives null, not zeros', function () {
    assert.strictEqual(all([]), null);
    assert.strictEqual(G.stats(series([5, 6]), 1e12, 2e12, LO, HI), null);
  });

  it('time in range, low and high add up to 100%', function () {
    const s = all(series([3.5, 5, 6, 7, 11, 12, 8, 3.9, 6, 6]));
    assert.ok(near(s.pLow, 20)); // 3.5, 3.9
    assert.ok(near(s.pHigh, 20)); // 11, 12
    assert.ok(near(s.pIn, 60));
    assert.ok(near(s.pLow + s.pIn + s.pHigh, 100));
  });

  it('the range limits themselves count as in range (4.0 and 10.0)', function () {
    const s = all([{ t: 0, mg: LO }, { t: 5 * MIN, mg: HI }]);
    assert.strictEqual(s.pIn, 100);
    assert.strictEqual(s.lows.count, 0);
    assert.strictEqual(s.highs.count, 0);
  });

  it('GMI: a mean of 154 mg/dL (8.6 mmol/L) is 7.0%', function () {
    const s = all([{ t: 0, mg: 154 }, { t: 5 * MIN, mg: 154 }]);
    assert.ok(near(s.gmi, 3.31 + 0.02392 * 154));
    assert.strictEqual(s.gmi.toFixed(1), '7.0');
  });

  it('CV: steady glucose is 0%, and 100 ± 36 mg/dL is 36%', function () {
    assert.ok(near(all([{ t: 0, mg: 120 }, { t: 1, mg: 120 }]).cv, 0));
    const s = all([{ t: 0, mg: 64 }, { t: 1, mg: 136 }]);
    assert.ok(near(s.mean, 100));
    assert.ok(near(s.cv, 36));
  });

  it('mean, min, max and time span', function () {
    const s = all(series([4, 6, 8]));
    assert.ok(near(s.mean, 6 * MG));
    assert.ok(near(s.min, 4 * MG));
    assert.ok(near(s.max, 8 * MG));
    assert.strictEqual(s.spanMs, 10 * MIN);
    assert.strictEqual(s.n, 3);
  });

  it('readings out of order are sorted first', function () {
    const xs = series([5, 3, 3, 5]).reverse();
    const s = all(xs);
    assert.strictEqual(s.lows.count, 1);
    assert.strictEqual(s.lows.dur, 5 * MIN);
  });

  it('only readings inside the time window count (both ends included)', function () {
    const xs = series([3, 5, 6, 7, 12]); // t = 0, 5, 10, 15, 20 min
    const s = G.stats(xs, 5 * MIN, 15 * MIN, LO, HI);
    assert.strictEqual(s.n, 3);
    assert.strictEqual(s.pIn, 100);
  });

  describe('low and high events', function () {
    it('one run of lows is one event, lasting first to last low reading', function () {
      const s = all(series([6, 3.8, 3.5, 3.6, 5]));
      assert.strictEqual(s.lows.count, 1);
      assert.strictEqual(s.lows.dur, 10 * MIN);
    });

    it('a short trip back over the line (20 min or less) is still the same low', function () {
      const s = all(series([3.5, 3.6, 4.2, 3.7, 6]));
      assert.strictEqual(s.lows.count, 1);
      assert.strictEqual(s.lows.dur, 15 * MIN);
    });

    it('back over the line for more than 20 min, then low again: two lows', function () {
      const s = all(series([3.5, 5, 5, 5, 5, 3.7]));
      assert.strictEqual(s.lows.count, 2);
    });

    it('a gap over 20 minutes in the readings splits a low into two events', function () {
      const xs = [{ t: 0, mg: 3.5 * MG }, { t: 5 * MIN, mg: 3.5 * MG }, { t: 30 * MIN, mg: 3.5 * MG }, { t: 35 * MIN, mg: 3.5 * MG }];
      const s = all(xs);
      assert.strictEqual(s.lows.count, 2);
      assert.strictEqual(s.lows.dur, 10 * MIN);
    });

    it('a 20 minute gap exactly does not split it', function () {
      const s = all([{ t: 0, mg: 3.5 * MG }, { t: 20 * MIN, mg: 3.5 * MG }]);
      assert.strictEqual(s.lows.count, 1);
      assert.strictEqual(s.lows.dur, 20 * MIN);
    });

    it('a low still going at the end of the window is counted', function () {
      const s = all(series([6, 3.5, 3.4]));
      assert.strictEqual(s.lows.count, 1);
      assert.strictEqual(s.lows.dur, 5 * MIN);
    });

    it('highs work the same way', function () {
      const s = all(series([8, 11, 12, 9, 14]));
      assert.strictEqual(s.highs.count, 2);
      assert.strictEqual(s.highs.dur, 5 * MIN);
    });

    it('any amount of time counts: one low reading is a low', function () {
      const s = all(series([6, 3.8, 6]));
      assert.strictEqual(s.lows.count, 1);
      assert.strictEqual(s.lows.dur, 0);
    });
  });

  describe('lows you caught with a treat (it would have been a low)', function () {
    const treat = (t, o) => Object.assign({ t, carbs: 15, insulin: 0, eventType: 'Carb Correction', notes: '' }, o);
    const withT = (xs, trs) => G.stats(xs, -Infinity, Infinity, LO, HI, trs);

    it('a treat with no reading under the line around it counts as a caught low', function () {
      const xs = series([6, 5, 4.4, 4.2, 4.6, 5.5, 6.5]);
      const s = withT(xs, [treat(15 * MIN)]);
      assert.strictEqual(s.lows.count, 1);
      assert.strictEqual(s.lows.caught, 1);
      assert.strictEqual(s.lows.dur, 0);
      assert.strictEqual(s.pLow, 0, 'time under the line is still only real readings');
      const e = G.lowEpisodes(xs, [treat(15 * MIN)], LO)[0];
      assert.strictEqual(e.caught, true);
      assert.ok(Math.abs(e.nadir - 4.2 * MG) < 1e-9, 'lowest reading near the treat');
    });

    it('a treat for a real low is part of that low, not an extra one', function () {
      const s = withT(series([5, 3.8, 3.6, 4.5, 6]), [treat(10 * MIN)]);
      assert.strictEqual(s.lows.count, 1);
      assert.strictEqual(s.lows.caught, 0);
      assert.strictEqual(G.lowEpisodes(series([5, 3.8, 3.6, 4.5, 6]), [treat(10 * MIN)], LO)[0].treats.length, 1);
    });

    it('a treat up to 30 min before a low reading belongs to that low', function () {
      const xs = series([5, 4.5, 4.3, 4.2, 4.1, 4.1, 4.0, 3.9]); // 3.9 at 35 min
      assert.strictEqual(withT(xs, [treat(5 * MIN)]).lows.count, 1);
      assert.strictEqual(withT(xs, [treat(5 * MIN)]).lows.caught, 0);
    });

    it('two treats within 30 min for the same dip are one caught low', function () {
      const s = withT(series([5, 4.4, 4.3, 4.5, 4.4, 5, 6, 6]), [treat(5 * MIN), treat(25 * MIN)]);
      assert.strictEqual(s.lows.count, 1);
      assert.strictEqual(s.lows.caught, 1);
    });

    it('treats far apart are separate caught lows', function () {
      const xs = series(new Array(40).fill(5));
      assert.strictEqual(withT(xs, [treat(0), treat(120 * MIN)]).lows.caught, 2);
    });

    it('food with insulin, or ordinary carbs, is not a low treat', function () {
      const xs = series(new Array(10).fill(6));
      const meal = { t: 5 * MIN, carbs: 40, insulin: 4, eventType: 'Meal Bolus', notes: 'juice with lunch' };
      const snack = { t: 5 * MIN, carbs: 20, insulin: 0, eventType: 'Snack', notes: 'apple' };
      assert.strictEqual(withT(xs, [meal, snack]).lows.count, 0);
    });

    it('treats logged from the low button, or named like a treat, count', function () {
      assert.strictEqual(G.isTreat({ carbs: 15, insulin: 0, raw: { lowTreat: true } }), true);
      assert.strictEqual(G.isTreat({ carbs: 16, insulin: 0, eventType: 'Snack', notes: '4 glucose tabs' }), true);
      assert.strictEqual(G.isTreat({ carbs: 12, insulin: 0, eventType: 'Snack', notes: 'Skittles' }), true);
    });

    it('treats outside the time window are ignored', function () {
      const xs = series(new Array(10).fill(6));
      assert.strictEqual(G.stats(xs, 0, 45 * MIN, LO, HI, [treat(2 * 3600e3)]).lows.count, 0);
    });

    it('without treatments it still works (readings only)', function () {
      assert.strictEqual(G.stats(series([6, 3.8, 6]), -Infinity, Infinity, LO, HI).lows.caught, 0);
    });
  });
});
