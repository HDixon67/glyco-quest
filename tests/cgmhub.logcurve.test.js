'use strict';
const assert = require('assert');
const L = require('../cgm-hub/logcurve.js');
const MIN = 60000, HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 11, 14, 13, 30);
// readings every 5 min from fn(minutes after T0)
const series = (fromM, toM, fn) => { const out = []; for (let m = fromM; m <= toM; m += 5) out.push({ t: T0 + m * MIN, mg: fn(m) }); return out; };

describe('Glucose after a log', function () {
  it('finds the start, the peak and the readings at 1, 2 and 3 h', function () {
    // rises to 200 at 90 min, then back down
    const e = series(-30, 240, (m) => (m <= 90 ? 120 + Math.max(0, m) * (80 / 90) : 200 - (m - 90) * 0.6));
    const r = L.after(e, T0, { now: T0 + 5 * HOUR });
    assert.strictEqual(r.start.mg, 120);
    assert.strictEqual(r.peak.t, T0 + 90 * MIN);
    assert.strictEqual(Math.round(r.peak.mg), 200);
    assert.deepStrictEqual(r.cells.map((c) => Math.round(c.r.mg)), [173, 182, 146]);
    assert.ok(r.done);
    assert.strictEqual(L.change(r, r.peak), 80);
  });

  it('marks times still to come as waiting', function () {
    const e = series(-30, 70, () => 140);
    const r = L.after(e, T0, { now: T0 + 70 * MIN });
    assert.deepStrictEqual(r.cells.map((c) => c.wait), [false, true, true]);
    assert.ok(!r.done);
  });

  it('uses the last reading before the log as the start, not one after', function () {
    const e = [{ t: T0 - 4 * MIN, mg: 110 }, { t: T0 + 1 * MIN, mg: 150 }];
    assert.strictEqual(L.after(e, T0, { now: T0 + HOUR }).start.mg, 110);
  });

  it('with no reading near the start, start is empty and changes are null', function () {
    const e = series(40, 200, () => 150);
    const r = L.after(e, T0, { now: T0 + 5 * HOUR });
    assert.strictEqual(r.start, null);
    assert.strictEqual(L.change(r, r.cells[0].r), null);
  });

  it('a gap in readings shows as no reading for that time', function () {
    const e = series(-30, 50, () => 130).concat(series(150, 240, () => 130));
    const r = L.after(e, T0, { now: T0 + 5 * HOUR });
    assert.strictEqual(r.cells[1].r, null);
    assert.ok(r.cells[0].r && r.cells[2].r);
  });

  it('the meal’s own bolus (within 45 min) does not count as something else', function () {
    const e = series(-30, 240, () => 150);
    const r = L.after(e, T0, { now: T0 + 5 * HOUR, others: [{ t: T0 - 15 * MIN }, { t: T0 + 20 * MIN }] });
    assert.strictEqual(r.cutAt, null);
  });

  it('a later snack cuts the window: peak and low stop there and later cells are muddied', function () {
    const e = series(-30, 240, (m) => (m < 100 ? 150 : 250));
    const r = L.after(e, T0, { now: T0 + 5 * HOUR, others: [{ t: T0 + 100 * MIN }] });
    assert.strictEqual(r.cutAt, T0 + 100 * MIN);
    assert.strictEqual(r.peak.mg, 150);
    assert.deepStrictEqual(r.cells.map((c) => c.muddied), [false, true, true]);
  });

  it('finds the lowest point after insulin', function () {
    const e = series(-30, 240, (m) => 220 - Math.max(0, Math.min(m, 150)) * 0.8);
    const r = L.after(e, T0, { now: T0 + 5 * HOUR });
    assert.strictEqual(r.low.mg, 100);
    assert.strictEqual(r.low.t, T0 + 150 * MIN);
  });
});
