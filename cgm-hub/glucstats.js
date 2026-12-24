/* Glyco Quest: glucose summary numbers (Home tiles, Insights).
 * Pure function, no DOM. Readings in mg/dL: [{t, mg}]; lo / hi are the range limits in mg/dL.
 *   in range = lo ≤ mg ≤ hi, low = mg < lo, high = mg > hi
 *   GMI (estimated A1c) = 3.31 + 0.02392 × mean mg/dL (Bergenstal 2018)
 *   CV = SD / mean × 100 (population SD)
 *   low / high events = runs of readings outside range; a gap over 20 min ends a run */
(function (root) {
  'use strict';
  const MIN = 60000;
  function stats (entries, from, to, lo, hi) {
    const xs = entries.filter((e) => e.t >= from && e.t <= to).sort((a, b) => a.t - b.t);
    const n = xs.length;
    if (!n) return null;
    let sum = 0, sum2 = 0, nLow = 0, nHigh = 0, min = Infinity, max = -Infinity;
    for (const e of xs) {
      sum += e.mg; sum2 += e.mg * e.mg;
      if (e.mg < lo) nLow++; else if (e.mg > hi) nHigh++;
      min = Math.min(min, e.mg); max = Math.max(max, e.mg);
    }
    const mean = sum / n;
    const sd = Math.sqrt(Math.max(0, sum2 / n - mean * mean));
    function runs (test) {
      let count = 0, dur = 0, start = null, last = null;
      for (const e of xs) {
        if (test(e.mg)) {
          if (start === null || e.t - last > 20 * MIN) { if (start !== null) dur += last - start; count++; start = e.t; }
          last = e.t;
        } else if (start !== null) { dur += last - start; start = null; }
      }
      if (start !== null) dur += last - start;
      return { count, dur };
    }
    return {
      n, mean, cv: (sd / mean) * 100, min, max,
      pLow: (nLow / n) * 100, pHigh: (nHigh / n) * 100, pIn: ((n - nLow - nHigh) / n) * 100,
      lows: runs((mg) => mg < lo), highs: runs((mg) => mg > hi),
      gmi: 3.31 + 0.02392 * mean,
      spanMs: xs[n - 1].t - xs[0].t,
    };
  }
  const api = { stats };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CGMHubGlucStats = api;
})(typeof window !== 'undefined' ? window : this);
