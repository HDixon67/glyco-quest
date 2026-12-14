/* Glyco Quest: what your glucose actually did after a food or insulin log.
 * Pure maths (no screen code), so it can be tested: start reading, readings 1 h / 2 h / 3 h
 * after, the peak and the lowest point, and where something else logged later starts to
 * muddy the picture. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CGMHubLogCurve = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MIN = 60000, HOUR = 60 * MIN;
  const NEAR = 12 * MIN; // a reading this close counts as "at" that time

  function nearest (pts, t, maxGap) {
    let best = null, bd = (maxGap == null ? NEAR : maxGap) + 1;
    for (const p of pts) { const d = Math.abs(p.t - t); if (d < bd) { bd = d; best = p; } }
    return best;
  }

  /**
   * entries: [{t, mg}] any order. t0: the log's time.
   * opts.now, opts.hours (default 4), opts.offsets (minutes, default [60, 120, 180]),
   * opts.others: other logs [{t}] that change the curve (more food, more insulin, a low treat).
   *   Anything within opts.pairMin (default 45) minutes of t0 is treated as part of this log
   *   (the meal's own bolus or the bolus's own meal).
   */
  function after (entries, t0, opts) {
    opts = opts || {};
    const now = opts.now == null ? Date.now() : opts.now;
    const hours = opts.hours || 4;
    const offsets = opts.offsets || [60, 120, 180];
    const pairMin = opts.pairMin == null ? 45 : opts.pairMin;
    const end = t0 + hours * HOUR;
    const pts = (entries || []).filter((e) => e && typeof e.mg === 'number' && e.t >= t0 - 30 * MIN && e.t <= end).sort((a, b) => a.t - b.t);
    // starting reading: the last one at or before the log (up to 15 min), else the first just after
    const beforeOrAt = pts.filter((p) => p.t <= t0 && t0 - p.t <= 15 * MIN);
    const start = beforeOrAt.length ? beforeOrAt[beforeOrAt.length - 1] : nearest(pts.filter((p) => p.t > t0), t0, 10 * MIN);
    const later = (opts.others || []).filter((o) => o.t > t0 + pairMin * MIN && o.t < end).sort((a, b) => a.t - b.t);
    const cutAt = later.length ? later[0].t : null;
    const until = Math.min(end, now, cutAt || Infinity);
    const span = pts.filter((p) => p.t > t0 && p.t <= until && !(cutAt && p.t >= cutAt));
    let peak = null, low = null;
    for (const p of span) {
      if (!peak || p.mg > peak.mg) peak = p;
      if (!low || p.mg < low.mg) low = p;
    }
    const cells = offsets.map((m) => {
      const at = t0 + m * MIN;
      if (at > now + 2 * MIN) return { m, at, wait: true, r: null, muddied: false };
      const r = nearest(pts, at);
      return { m, at, wait: false, r, muddied: !!(cutAt && at > cutAt) };
    });
    const done = now >= end;
    return { t0, end, start, cells, peak, low, cutAt, until, done, pts };
  }

  // the change from the start, in mg/dL (null when there's no start or no reading)
  function change (res, r) { return res.start && r ? r.mg - res.start.mg : null; }

  return { after, change, nearest, MIN, HOUR };
});
