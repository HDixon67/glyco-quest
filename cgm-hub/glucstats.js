/* Glyco Quest: glucose summary numbers (Home tiles, Insights).
 * Pure function, no DOM. Readings in mg/dL: [{t, mg}]; lo / hi are the range limits in mg/dL.
 *   in range = lo ≤ mg ≤ hi, low = mg < lo, high = mg > hi
 *   GMI (estimated A1c) = 3.31 + 0.02392 × mean mg/dL (Bergenstal 2018)
 *   CV = SD / mean × 100 (population SD)
 *   high events = runs of readings over range; a gap over 20 min ends a run
 *   low events = lowEpisodes(): any time under your low line counts (even one reading), plus lows you
 *     caught: a low treat with no reading under the line around it (it would have been a low) */
(function (root) {
  'use strict';
  const MIN = 60000;
  const LOW_TREAT = /\b(low|hypo)\b|jelly ?beans?|juice|glucose|dex(tro)?|skittles|gummies|smarties|rockets|candy|sugar tabs?|gatorade|g ?perform/i;
  // a low treat: logged from the low button, or carbs with no insulin that look like a treat
  const isTreat = (t) => !!(t.raw && t.raw.lowTreat) || (t.carbs > 0 && !(t.insulin > 0) && (t.eventType === 'Carb Correction' || LOW_TREAT.test(t.notes || '')));

  // Every low, any length. readings: [{t, mg}], treats: normalised treatments (non-treats are ignored),
  // lo: low line in mg/dL. A low ends once you've been back over the line for more than 20 min.
  // A treat with no reading under the line from 30 min before to 30 min after is a "caught" low.
  // Returns [{start, last, n, nadir, nadirAt, caught, treats}] sorted by time; n = readings under the line.
  function lowEpisodes (readings, treats, lo) {
    const s = readings.slice().sort((a, b) => a.t - b.t);
    const eps = [];
    let cur = null;
    for (const p of s) {
      if (!(p.mg < lo)) continue;
      if (cur && p.t - cur.last <= 20 * MIN) { cur.last = p.t; cur.n++; if (p.mg < cur.nadir) { cur.nadir = p.mg; cur.nadirAt = p.t; } }
      else { cur = { start: p.t, last: p.t, n: 1, nadir: p.mg, nadirAt: p.t, caught: false, treats: [] }; eps.push(cur); }
    }
    const tr = (treats || []).filter(isTreat).sort((a, b) => a.t - b.t);
    let caught = null;
    for (const x of tr) {
      const real = eps.find((e) => !e.caught && x.t >= e.start - 30 * MIN && x.t <= e.last + 30 * MIN);
      if (real) { real.treats.push(x); continue; }
      if (caught && x.t - caught.last <= 30 * MIN) { caught.last = x.t; caught.treats.push(x); continue; }
      let nadir = Infinity, nadirAt = x.t;
      for (const p of s) if (p.t >= x.t - 30 * MIN && p.t <= x.t + 30 * MIN && p.mg < nadir) { nadir = p.mg; nadirAt = p.t; }
      caught = { start: x.t, last: x.t, n: 0, nadir: isFinite(nadir) ? nadir : null, nadirAt, caught: true, treats: [x] };
      eps.push(caught);
    }
    return eps.sort((a, b) => a.start - b.start);
  }

  // entries: readings in mg/dL; treats (optional): treatments, for lows you caught with a treat
  function stats (entries, from, to, lo, hi, treats) {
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
      lows: (() => {
        const eps = lowEpisodes(xs, (treats || []).filter((t) => t.t >= from && t.t <= to), lo);
        return { count: eps.length, dur: eps.reduce((a, e) => a + (e.last - e.start), 0), caught: eps.filter((e) => e.caught).length };
      })(),
      highs: runs((mg) => mg > hi),
      gmi: 3.31 + 0.02392 * mean,
      spanMs: xs[n - 1].t - xs[0].t,
    };
  }
  const api = { stats, lowEpisodes, isTreat, LOW_TREAT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CGMHubGlucStats = api;
})(typeof window !== 'undefined' ? window : this);
