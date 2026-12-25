/* Glyco Quest: keep Nightscout from overwriting logs.
 * Nightscout treats two treatments with the same eventType AND exactly the same created_at as one, and keeps
 * only the last. "Took them all" for yesterday's 11 PM meds sent three Medication logs at 23:00:00.000, so two
 * were lost. uniqueTime() nudges created_at by a few milliseconds (never more than a second) so every log is
 * kept. Used only for med logs (apiPostTreatment(t, { unique: true })): importers rely on the overwrite.
 * Pure function, tested in tests/cgmhub.uniqtime.test.js. */
(function (root) {
  'use strict';
  // t: the treatment to send; used: a Set of 'eventType|ms' already sent this session (updated);
  // rnd: () => 0..1 (Math.random). Returns a copy with a created_at nobody else in this session has.
  function uniqueTime (t, used, rnd) {
    if (!t || !t.created_at) return t;
    let ms = Date.parse(t.created_at);
    if (!isFinite(ms)) return t;
    const r = rnd || Math.random;
    // a round time (picked in a time box, or "yesterday at 9:00") is likely to clash with other logs
    // saved for the same time on another day or phone: move it a random 1–999 ms
    if (ms % 1000 === 0) ms += 1 + Math.floor(r() * 999);
    const type = t.eventType || '';
    while (used.has(type + '|' + ms)) ms += 1;
    used.add(type + '|' + ms);
    return Object.assign({}, t, { created_at: new Date(ms).toISOString() });
  }
  const api = { uniqueTime };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CGMHubUniqTime = api;
})(typeof window !== 'undefined' ? window : this);
