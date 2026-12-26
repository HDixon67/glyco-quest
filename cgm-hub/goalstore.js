/* Glyco Quest: Goals & Quests storage (browser). Loads your goals from Nightscout ('GQ Goal' versions),
 * folds in open visit watch items and a running Insights experiment, and saves changes as a new version.
 * Snooze / dismiss timers and quest taps stay on this phone (localStorage), so they never nag another phone.
 * The rules live in goals.js; this file only moves data. */
(function () {
  'use strict';
  const C = window.CGMHubCore, G = window.CGMHubGoals;
  if (!C || !G) return;
  const LOCAL = 'gq.goals.local';
  const DAY = 864e5;
  const SNOOZE_DAYS = 7, DISMISS_DAYS = 30; // cooldowns so a dismissed suggestion doesn't come straight back

  // ---------- this phone only ----------
  function local () { try { return Object.assign({ snooze: {}, taps: {} }, JSON.parse(localStorage.getItem(LOCAL) || '{}')); } catch (e) { return { snooze: {}, taps: {} }; } }
  function saveLocal (L) { try { localStorage.setItem(LOCAL, JSON.stringify(L)); } catch (e) { /* full or private mode */ } }
  // snooze / dismiss a suggestion by what it's about (keyOf), so a new suggestion for the same thing stays quiet too
  function snooze (goal, days) { const L = local(); L.snooze[G.keyOf(goal)] = Date.now() + (days || SNOOZE_DAYS) * DAY; saveLocal(L); }
  function dismiss (goal) { snooze(goal, DISMISS_DAYS); }
  function quietKeys (now) { const L = local(); now = now || Date.now(); return Object.keys(L.snooze).filter((k) => L.snooze[k] > now); }
  // manual quest taps: { questId: { 'YYYY-MM-DD': true } }
  const dayKey = (t) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  function tapped (questId, t) { return !!((local().taps[questId] || {})[dayKey(t)]); }
  function tap (questId, t, on) { const L = local(); const q = L.taps[questId] = L.taps[questId] || {}; if (on === false) delete q[dayKey(t)]; else q[dayKey(t)] = true; saveLocal(L); }

  // ---------- Nightscout ----------
  let cache = null;
  async function savedGoals (force) {
    if (C.S.demo || !C.S.url) return (cache && cache.list) || [];
    if (cache && !force && Date.now() - cache.at < 5 * 60e3) return cache.list;
    const raw = await C.apiGet('/api/v1/treatments.json', { 'find[eventType]': G.TYPE, count: '500' });
    cache = { at: Date.now(), list: G.fromTreatments(raw) };
    return cache.list;
  }
  // everything: saved goals + open visit watch items + a running experiment (saved versions win)
  async function all (force) {
    const saved = await savedGoals(force);
    let derived = [];
    try { const V = window.CGMHubVisits; if (V && V.list) derived = derived.concat(G.fromVisits(await V.list(force))); } catch (e) { /* visits are optional */ }
    const Gm = window.CGMHubGame;
    const ex = Gm && G.fromExperiment(Gm.experiment);
    if (ex) derived.push(ex);
    return G.merge(saved, derived);
  }
  // save a goal: a new version with the next rev (append-only, so no edit permission is needed)
  async function save (goal) {
    const list = await savedGoals();
    const prev = list.find((g) => g.id === goal.id);
    const rev = (prev ? prev.rev || 1 : 0) + 1;
    const doc = G.toTreatment(goal, rev);
    await C.apiPostTreatment(doc);
    const saved = Object.assign(G.normalize(doc.goal), { rev });
    if (cache) cache.list = cache.list.filter((g) => g.id !== goal.id).concat([saved]);
    else cache = { at: Date.now(), list: [saved] };
    return saved;
  }
  const setStage = (goal, stage) => save(G.setStage(goal, stage));

  window.CGMHubGoalStore = { all, savedGoals, save, setStage, snooze, dismiss, quietKeys, tapped, tap, dayKey, SNOOZE_DAYS, DISMISS_DAYS, _reset: () => { cache = null; } };
})();
