'use strict';
/* Glyco Quest glucose summary numbers (glucstats.js): time in range, GMI, CV, low/high events.
 * Hand-checked values. "KNOWN ISSUE" pins current behaviour that may differ from clinical
 * guidance, so changing it is a visible decision. */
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

    it('back in range between two lows makes two events', function () {
      const s = all(series([3.5, 3.6, 5, 3.7, 6]));
      assert.strictEqual(s.lows.count, 2);
      assert.strictEqual(s.lows.dur, 5 * MIN);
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

    it('KNOWN ISSUE: one low reading counts as a low event (clinical guidance asks for 15 min or more)', function () {
      const s = all(series([6, 3.8, 6]));
      assert.strictEqual(s.lows.count, 1);
      assert.strictEqual(s.lows.dur, 0);
    });
  });
});
