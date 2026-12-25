'use strict';
/* Nightscout keeps only one treatment per eventType + exact created_at. uniqtime.js makes each log's time
 * unique (by at most a second) so "Took them all" and "Log all" never lose logs. */
const assert = require('assert');
const U = require('../cgm-hub/uniqtime.js');

const med = (name, at) => ({ eventType: 'Medication', created_at: at, medName: name });
const fixed = () => 0.5; // "random" 500 ms

describe('Glyco Quest unique log times (uniqtime.js)', function () {
  it('three meds for yesterday at 11 PM get three different times (the bug that lost two)', function () {
    const used = new Set();
    const at = '2026-12-24T02:30:00.000Z';
    const out = ['Magnesium Glycinate', 'Omega', 'Sertraline'].map((n) => U.uniqueTime(med(n, at), used, fixed));
    const times = out.map((t) => t.created_at);
    assert.strictEqual(new Set(times).size, 3);
    for (const t of times) {
      const d = Date.parse(t) - Date.parse(at);
      assert.ok(d >= 1 && d < 1000, 'moved less than a second: ' + d);
    }
    assert.deepStrictEqual(out.map((t) => t.medName), ['Magnesium Glycinate', 'Omega', 'Sertraline']);
  });

  it('taps in the same millisecond ("Log all") get different times', function () {
    const used = new Set();
    const at = '2026-12-25T13:27:44.859Z';
    const a = U.uniqueTime(med('Vyvanse', at), used, fixed), b = U.uniqueTime(med('B Complex', at), used, fixed);
    assert.strictEqual(a.created_at, at, 'an un-round time is left alone the first time');
    assert.strictEqual(b.created_at, '2026-12-25T13:27:44.860Z');
  });

  it('different kinds of log may share a time (Nightscout keeps both)', function () {
    const used = new Set();
    const at = '2026-12-25T13:27:44.859Z';
    U.uniqueTime(med('Vyvanse', at), used, fixed);
    assert.strictEqual(U.uniqueTime({ eventType: 'Note', created_at: at }, used, fixed).created_at, at);
  });

  it('a round time is moved 1–999 ms, so it doesn\'t clash with an older log at the same time', function () {
    assert.strictEqual(U.uniqueTime(med('Omega', '2026-12-24T02:30:00.000Z'), new Set(), () => 0).created_at, '2026-12-24T02:30:00.001Z');
    assert.strictEqual(U.uniqueTime(med('Omega', '2026-12-24T02:30:00.000Z'), new Set(), () => 0.999).created_at, '2026-12-24T02:30:00.999Z');
  });

  it('never changes anything else, and returns a copy', function () {
    const t = Object.assign(med('Omega', '2026-12-24T02:30:00.000Z'), { notes: 'Omega 1000mg', backfilled: true });
    const out = U.uniqueTime(t, new Set(), fixed);
    assert.notStrictEqual(out, t);
    assert.strictEqual(t.created_at, '2026-12-24T02:30:00.000Z', 'the original is untouched');
    assert.deepStrictEqual(Object.assign({}, out, { created_at: t.created_at }), t);
  });

  it('leaves logs with no or a broken time alone', function () {
    const a = { eventType: 'Note' };
    assert.strictEqual(U.uniqueTime(a, new Set()), a);
    const b = { eventType: 'Note', created_at: 'not a date' };
    assert.strictEqual(U.uniqueTime(b, new Set()), b);
  });
});
