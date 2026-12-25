/* Glyco Quest: 🍷 alcohol. Log drinks, see what your glucose did for the 24 h after, and get a bedtime
 * reminder on nights you drank (alcohol can drop you many hours later, often overnight).
 * Drinks are saved as a Nightscout Note { alcohol: { type, drinks } } with no carbs, so they never change
 * carbs on board or a bolus. Pure helpers are exported for tests (tests/cgmhub.alcohol.test.js). */
(function (root) {
  'use strict';
  const MIN = 60000, HOUR = 60 * MIN;
  const TYPES = [
    ['beer', '🍺', 'Beer'], ['wine', '🍷', 'Wine'], ['bubbly', '🥂', 'Bubbly'],
    ['cider', '🍏', 'Cider / cooler'], ['cocktail', '🍹', 'Cocktail'], ['spirit', '🥃', 'Shot / spirit'],
  ];
  const typeOf = (k) => TYPES.find((x) => x[0] === k) || ['other', '🍸', 'Drink'];
  const AFTER = 24 * HOUR; // how long alcohol can keep pulling glucose down

  // a drink entry: logged here, or an older note that says alcohol
  function drinksOf (t) {
    const a = t.raw && t.raw.alcohol;
    if (a && Number(a.drinks) > 0) return Number(a.drinks);
    return 0;
  }
  const isAlcohol = (t) => drinksOf(t) > 0;

  // drinks from `from` to `to`
  const drinksIn = (trs, from, to) => trs.filter((t) => isAlcohol(t) && t.t >= from && t.t <= to).reduce((a, t) => a + drinksOf(t), 0);

  // bedtime card: show from 8 PM to 6 AM when you've logged drinks in the last 12 h
  // (and until you tap Got it). Returns { drinks, first, last } or null.
  function nudge (trs, now, dismissedAt) {
    const h = new Date(now).getHours();
    if (!(h >= 20 || h < 6)) return null;
    const list = trs.filter((t) => isAlcohol(t) && t.t <= now && now - t.t <= 12 * HOUR).sort((a, b) => a.t - b.t);
    if (!list.length) return null;
    const last = list[list.length - 1].t;
    if (dismissedAt && dismissedAt >= last) return null;
    return { drinks: list.reduce((a, t) => a + drinksOf(t), 0), first: list[0].t, last };
  }

  // what glucose did in the 24 h after a drink: readings [{t, mg}] in mg/dL, lo = low line in mg/dL
  function after (readings, t, lo, now) {
    const end = Math.min(t + AFTER, now != null ? now : Infinity);
    const xs = readings.filter((p) => p.t >= t && p.t <= end).sort((a, b) => a.t - b.t);
    if (!xs.length) return null;
    let low = xs[0];
    for (const p of xs) if (p.mg < low.mg) low = p;
    const firstLow = xs.find((p) => p.mg < lo) || null;
    const start = readings.filter((p) => Math.abs(p.t - t) <= 15 * MIN).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0] || xs[0];
    return { start: start.mg, lowest: low.mg, lowestAt: low.t, hoursToLowest: (low.t - t) / HOUR, wentLow: !!firstLow, firstLowAt: firstLow ? firstLow.t : null, done: end >= t + AFTER, until: end };
  }

  // when the phone reminder goes off: 10 PM on the night you drank, or 1 h after your last drink if that's
  // later. Drinks logged more than 12 h ago (or a time in the past) get no reminder: null.
  function bedtimeAt (lastDrink, now) {
    if (!(lastDrink <= now + 5 * MIN) || now - lastDrink > 12 * HOUR) return null;
    const d = new Date(lastDrink);
    if (d.getHours() < 6) d.setDate(d.getDate() - 1); // after midnight still counts as last night
    d.setHours(22, 0, 0, 0);
    const at = Math.max(d.getTime(), lastDrink + HOUR);
    return at > now ? at : null;
  }

  const api = { TYPES, typeOf, AFTER, drinksOf, isAlcohol, drinksIn, nudge, after, bedtimeAt };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.CGMHubAlcohol = api;

  // ---------------------------------------------------------------- browser
  const C = root.CGMHubCore;
  if (!C) return;
  const { $, el } = C;
  const NUDGE_KEY = 'gq.alc.nudge.v1';
  let pick = 'beer', count = 1;

  function renderPick () {
    const box = $('alc-types'); if (!box) return;
    box.textContent = '';
    for (const [k, ic, label] of TYPES) {
      const b = el('button', 'chip' + (k === pick ? ' on' : ''), ic + ' ' + label);
      b.type = 'button'; b.setAttribute('aria-pressed', String(k === pick));
      b.addEventListener('click', () => { pick = k; renderPick(); });
      box.appendChild(b);
    }
    $('alc-count').textContent = String(count);
    $('alc-save').textContent = 'Save ' + count + ' ' + typeOf(pick)[2].toLowerCase().replace(/ \/.*$/, '') + (count === 1 ? '' : count > 1 && pick !== 'wine' && pick !== 'bubbly' ? 's' : '');
  }

  const fmtH = (h) => (h < 1 ? Math.round(h * 60) + ' min' : (Math.round(h * 10) / 10) + ' h');
  function summary (t) {
    const a = after(C.entries, t.t, C.toMg(C.S.low), Date.now());
    if (!a) return 'No readings after this yet.';
    const s = a.start - a.lowest < 9 // under 0.5 mmol/L below where you started
      ? 'No drop so far (lowest ' + C.fmtBG(a.lowest) + ')'
      : 'Lowest ' + C.fmtBG(a.lowest) + ' at ' + C.clockTime(a.lowestAt) + ' (' + fmtH(a.hoursToLowest) + ' after)';
    return s + (a.wentLow ? ' · 🔻 went low' : '') + (a.done ? '' : ' · still watching');
  }
  function chart (t) {
    if (!root.CGMHubMini) return;
    const ty = typeOf(t.raw.alcohol.type);
    root.CGMHubMini.open(ty[1] + ' ' + drinksOf(t) + ' ' + ty[2].toLowerCase() + ' · 24 h after', t.t - HOUR, Math.min(Date.now(), t.t + AFTER), { mark: t.t, sub: summary(t) });
  }

  // drinks from the last 14 days (the app only keeps 36 h of logs in memory)
  let past = [];
  async function loadPast () {
    if (C.S.demo) return;
    try {
      const raw = await C.apiGet('/api/v1/treatments.json', { 'find[eventType]': 'Note', 'find[created_at][$gte]': new Date(Date.now() - 14 * 24 * HOUR).toISOString(), count: '1000' });
      past = C.normTreatments(raw).filter(isAlcohol);
      renderRecent(true);
    } catch (e) { /* offline: show what's in memory */ }
  }
  function renderRecent (noLoad) {
    const box = $('alc-recent'); if (!box) return;
    if (!noLoad) loadPast();
    box.textContent = '';
    const seen = new Set();
    const list = C.treatments.filter(isAlcohol).concat(past).filter((t) => { const k = t._id || t.t; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => b.t - a.t).slice(0, 8);
    if (!list.length) { box.appendChild(el('p', 'muted small', 'Drinks you log show up here. Tap one to see your glucose for the 24 h after.')); return; }
    box.appendChild(el('div', 'small b', 'Recent · tap to see the 24 h after'));
    const ul = el('ul', 'ob-list');
    for (const t of list) {
      const ty = typeOf(t.raw.alcohol.type);
      const li = el('li', 'lows-item');
      li.appendChild(el('span', 'mm-time', new Date(t.t).toLocaleDateString([], { weekday: 'short' }) + ' ' + C.clockTime(t.t)));
      li.appendChild(el('span', 'grow', ty[1] + ' ' + drinksOf(t) + ' × ' + ty[2] + ' · ' + summary(t)));
      li.tabIndex = 0; li.setAttribute('role', 'button');
      li.addEventListener('click', () => chart(t)); li.addEventListener('keydown', (e) => { if (e.key === 'Enter') chart(t); });
      ul.appendChild(li);
    }
    box.appendChild(ul);
  }

  function open () { pick = (C.S.alcType && typeOf(C.S.alcType)[0] !== 'other') ? C.S.alcType : pick; count = 1; $('alc-time').value = C.toLocalInput(new Date()); renderPick(); renderRecent(); }

  async function save () {
    const when = $('alc-time').value ? new Date($('alc-time').value) : new Date();
    const ty = typeOf(pick);
    try {
      await C.apiPostTreatment({ eventType: 'Note', created_at: when.toISOString(), enteredBy: 'CGM Hub', notes: ty[1] + ' Alcohol: ' + count + ' × ' + ty[2], alcohol: { type: pick, drinks: count } });
      C.S.alcType = pick; if (C.saveSettings) C.saveSettings();
      phoneReminder(when.getTime());
      C.showMsg('alc-msg', '✅ Saved. Alcohol can lower your glucose for up to 24 h, so watch tonight and tomorrow morning.' + (C.S.demo ? ' (demo only)' : ''), 'ok');
      await C.refresh(false);
      renderRecent(true); renderNudge();
    } catch (e) { C.showMsg('alc-msg', e.message, 'danger'); }
  }

  // Android app: a real notification at bedtime (needs the app build with Recheck.bedtime)
  const Recheck = root.Capacitor && root.Capacitor.Plugins && root.Capacitor.Plugins.Recheck;
  async function phoneReminder (drinkAt) {
    if (!Recheck || !Recheck.bedtime) return;
    const now = Date.now();
    const last = Math.max(drinkAt, ...C.treatments.filter(isAlcohol).map((t) => t.t).filter((t) => t <= now + 5 * MIN));
    const at = bedtimeAt(last, now);
    if (!at) return;
    const total = C.treatments.filter((t) => isAlcohol(t) && last - t.t <= 12 * HOUR && t.t <= last).reduce((a, t) => a + drinksOf(t), 0) || count;
    try {
      await Recheck.bedtime({ at, title: '🍷 Before bed: ' + total + (total === 1 ? ' drink' : ' drinks') + ' tonight',
        text: 'Alcohol can drop you hours later, often overnight. Have a snack with some carbs, check you’re not trending down, and keep your Libre low alarm on.' });
    } catch (e) { /* older app build: the Home card still shows */ }
  }

  function renderNudge () {
    const box = $('alc-nudge'); if (!box) return;
    const n = nudge(C.treatments, Date.now(), Number(localStorage.getItem(NUDGE_KEY)) || 0);
    box.hidden = !n;
    if (!n) return;
    $('alc-nudge-text').textContent = '🍷 ' + n.drinks + (n.drinks === 1 ? ' drink' : ' drinks') + ' tonight (last at ' + C.clockTime(n.last) + '). Alcohol can drop you hours later, often overnight. Before bed: have a snack with some carbs, check you’re not trending down, and keep your Libre low alarm on.';
  }

  function wire () {
    if (!$('alc-save')) return;
    $('alc-minus').addEventListener('click', () => { count = Math.max(1, count - 1); renderPick(); });
    $('alc-plus').addEventListener('click', () => { count = Math.min(20, count + 1); renderPick(); });
    $('alc-save').addEventListener('click', save);
    $('alc-nudge-ok').addEventListener('click', () => {
      const n = nudge(C.treatments, Date.now(), 0); if (n) localStorage.setItem(NUDGE_KEY, String(n.last));
      if (Recheck && Recheck.cancelBedtime) Recheck.cancelBedtime().catch(() => {});
      renderNudge();
    });
    $('alc-nudge-chart').addEventListener('click', () => { const t = C.treatments.filter(isAlcohol).sort((a, b) => b.t - a.t)[0]; if (t) chart(t); });
    C.hooks.render.push(renderNudge);
    setInterval(renderNudge, 10 * MIN);
  }
  wire();
  Object.assign(api, { open, renderNudge, renderRecent, chart });
})(typeof window !== 'undefined' ? window : this);
