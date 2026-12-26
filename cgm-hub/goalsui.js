/* Glyco Quest: 🎯 Goals & Quests tab. Top to bottom: next review banner, Active Concerns (cards with Spike or
 * Dip, the change made and one number), Quests Built From Goals, and the Lumi level bar (→ the XP shop).
 * Goals come from care-team visits (＋ Add Concern) or from your data (💡 suggested). Each active goal has one
 * action quest. Rules live in goals.js, storage in goalstore.js; this file draws the tab and sheets.
 * "Playful companions" (Settings) shows Lumi, Spike, Dip and XP; off = the same data, no characters or XP. */
(function () {
  'use strict';
  const C = window.CGMHubCore, G = window.CGMHubGoals, ST = window.CGMHubGoalStore;
  if (!C || !G || !ST) return;
  const { $, el } = C;
  const DAY = 864e5;
  const HS = () => window.CGMHubHomeSheets;
  const toast = (m) => HS() && HS().toast(m);
  const playful = () => C.S.playful !== false;
  const STATUS = { improving: ['Improving', 'mint'], tamed: ['Tamed', 'mint'], watching: ['Watching', 'honey'], needs_review: ['Needs review', 'coral'] };
  const PARAM = { ICR: '🍞 Carb ratio', ISF: '💧 Correction (ISF)', basal: '🌙 Long-acting', pre_bolus: '⏱️ Pre-bolus', other: '📝 Other' };
  const XP_DAY = 20, XP_WEEK = 100;
  const fmtDay = (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
  const dayInput = (t) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const fromDayInput = (v) => (v ? new Date(v + 'T12:00').getTime() : null);
  const btn = (label, cls, fn) => { const b = el('button', 'btn ' + (cls || ''), label); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const imgOr = (name, emoji, cls) => { if (!playful()) return el('span', 'gq-emo ' + (cls || ''), emoji); if (!name) return el('span', 'gq-emo ' + (cls || ''), emoji); const i = el('img', cls || ''); i.src = 'img/' + name + '.webp'; i.alt = ''; return i; };

  // ---------------------------------------------------------------- data
  let view = 'goals';
  let state = { goals: [], data: null, sugg: [], at: 0 };
  let loading = null;
  async function load (force) {
    if (loading) return loading;
    loading = (async () => {
      const now = Date.now();
      let goals = [];
      try { goals = await ST.all(force); } catch (e) { goals = state.goals; }
      let data = state.data;
      if (force || !data || now - state.at > 10 * 60e3) {
        try { const I = window.CGMHubInsights; data = I ? await I.loadData(now - 14 * DAY, now) : { series: C.entries, trs: C.treatments }; } catch (e) { data = { series: C.entries, trs: C.treatments }; }
      }
      const lo = C.toMg(C.S.low), hi = C.toMg(C.S.high);
      const series = data.series || [], trs = data.trs || [];
      for (const g of goals) {
        const h = G.history(g, series, trs, lo, hi, now, 14);
        g._hist = h; g.status = G.statusOf(g, h, now); g.metricSummary = G.summary(h); g._metric = G.metric(g, h, series, trs, now);
      }
      const have = goals.filter((g) => g.stage !== 'archived').map(G.keyOf);
      const sugg = G.detect(series, trs, lo, hi, now, { exclude: have.concat(ST.quietKeys(now)) });
      state = { goals, data, sugg, at: now, basalMin: G.usualBasalMin(trs, now) };
      recordQuestDays();
      return state;
    })();
    try { return await loading; } finally { loading = null; }
  }
  const active = () => state.goals.filter((g) => g.stage === 'active');
  function questsNow () {
    const now = Date.now(), trs = (state.data && state.data.trs) || [];
    return active().map((g) => {
      const q = G.questFor(g);
      const week = G.questWeek(q, g, now, trs, (d0) => ST.tapped(q.id, d0), { basalMin: state.basalMin });
      return { g, q, week, prog: G.progress(q, week) };
    });
  }

  // ---------------------------------------------------------------- XP (game.js asks awardsFor(day))
  const XPKEY = 'gq.goals.xp';
  const xpLog = () => { try { return JSON.parse(localStorage.getItem(XPKEY) || '{}'); } catch (e) { return {}; } };
  function recordQuestDays () {
    const log = xpLog(); let changed = false;
    for (const { q, g, week, prog } of questsNow()) {
      for (const d of week) {
        const k = ST.dayKey(d.day); log[k] = log[k] || {};
        const id = q.id;
        if (d.done && !log[k][id]) { log[k][id] = { xp: XP_DAY, label: 'Goal quest: ' + q.title }; changed = true; }
        if (!d.done && log[k][id] && !log[k][id].week) { delete log[k][id]; changed = true; }
      }
      // 5 of 7: once per quest per 7 days
      const today = ST.dayKey(Date.now());
      const recent = Object.keys(log).some((k) => log[k][q.id + '#week'] && Date.now() - new Date(k + 'T12:00').getTime() < 7 * DAY);
      if (prog.complete && !recent) { log[today] = log[today] || {}; log[today][q.id + '#week'] = { xp: XP_WEEK, label: 'Quest week done: ' + g.title, week: true }; changed = true; if (playful()) toast('🏆 Quest week done! +' + XP_WEEK + ' XP'); }
    }
    if (changed) { try { localStorage.setItem(XPKEY, JSON.stringify(log)); } catch (e) { /* full */ } if (window.CGMHubGame) window.CGMHubGame.render(); }
  }
  function awardsFor (k) {
    const d = xpLog()[k] || {};
    return Object.values(d).map((a) => ({ label: a.label, xp: a.xp, icon: a.week ? '🏆' : '🎯' }));
  }

  // ---------------------------------------------------------------- tab
  function pill (status) { const s = STATUS[status] || STATUS.watching; return el('span', 'gq-pill ' + s[1], s[0]); }
  const SHORT = { ICR: 'ICR', ISF: 'ISF', basal: 'Basal', pre_bolus: 'Pre-bolus', other: 'Change' };
  function adjText (a) {
    if (!a) return '';
    const p = PARAM[a.parameter] || PARAM.other;
    const w = a.window && G.WINDOWS[a.window] ? ' (' + G.WINDOWS[a.window][2].toLowerCase() + ')' : '';
    const ch = a.from_value || a.to_value ? ': ' + (a.from_value || '?') + ' → ' + (a.to_value || '?') : '';
    return p + w + ch + (!ch && a.note ? ': ' + a.note : '');
  }
  const adjShort = (a) => (a && (a.from_value || a.to_value) ? SHORT[a.parameter] + ' ' + (a.from_value || '?') + ' → ' + (a.to_value || '?') : a && a.parameter && a.parameter !== 'other' ? SHORT[a.parameter] + ' changed' : '');
  const ART = { higher: { tamed: 'spike-tamed', improving: 'spike-calm', watching: 'spike-sneak', needs_review: 'spike-talk' }, lower: { tamed: 'dip-tamed', improving: 'dip-cozy', watching: 'dip-sneak', needs_review: 'dip-talk' } };
  const artFor = (g) => (ART[g.trigger.direction] || ART.higher)[g.status] || 'spike-sneak';
  function metricText (g) {
    const m = g._metric; if (!m) return '';
    if (m.kind === 'peak') { const u = ' ' + C.unitLabel(); return m.from != null && m.to != null ? C.fmtBG(m.from) + ' → ' + C.fmtBG(m.to) + u : m.to != null ? 'Peak ~' + C.fmtBG(m.to) + u : 'Not enough data yet'; }
    const unit = g.trigger.scope === 'overnight' ? 'night' : 'day';
    if (m.n) return m.n + ' ' + (m.n === 1 ? unit : unit + 's') + ' with a low this week';
    return '0 lows last ' + m.days + ' ' + (m.days === 1 ? unit : unit + 's');
  }
  const TREND = { improving: ['📈', 'Improving'], tamed: ['🕊️', 'Tamed'], watching: ['👀', 'Watching'], needs_review: ['🩺', 'Time to review'] };
  function goalCard (g) {
    const b = el('button', 'gq-card ' + (g.status === 'tamed' ? 'tamed' : g.trigger.direction === 'lower' ? 'low' : 'high'));
    b.type = 'button';
    const top = el('div', 'gq-card-top');
    if (playful()) { const im = el('img', 'gq-card-art'); im.src = 'img/' + artFor(g) + '.webp'; im.alt = ''; top.appendChild(im); }
    top.appendChild(el('span', 'gq-card-title', g.title));
    const adj = adjShort(g.adjustment);
    if (adj) top.appendChild(el('span', 'gq-chg ' + (g.trigger.direction === 'lower' ? 'coral' : 'honey'), adj));
    b.appendChild(top);
    const mid = el('div', 'gq-card-mid');
    const mt = metricText(g);
    if (mt) mid.appendChild(el('span', 'gq-metric', mt));
    if (g.lookingFor) mid.appendChild(el('span', 'gq-goal', 'Goal: ' + g.lookingFor));
    b.appendChild(mid);
    const t = TREND[g.status] || TREND.watching;
    const foot = el('div', 'gq-card-foot'); foot.appendChild(el('span', null, t[0] + ' 7-day trend · ')); foot.appendChild(el('b', null, t[1]));
    if (g.status === 'tamed') foot.appendChild(el('span', 'gq-ask', ' · Archive it?'));
    b.appendChild(foot);
    b.addEventListener('click', () => openDetail(g));
    return b;
  }
  function nextReview () {
    const now = Date.now();
    const list = active().filter((g) => g.appointmentRef && g.appointmentRef.reviewDate).sort((a, b) => a.appointmentRef.reviewDate - b.appointmentRef.reviewDate);
    return list.find((g) => g.appointmentRef.reviewDate >= now - DAY) || list[list.length - 1] || null;
  }
  function render () {
    const root = $('gq-hub'); if (!root) return;
    const sc = state.sugg.length;
    // banner: the next review date from an appointment goal
    const nr = nextReview(), ban = $('gq-banner');
    ban.hidden = !nr;
    if (nr) { const r = nr.appointmentRef; ban.textContent = '📅 ' + (r.provider ? r.provider.split(',')[0] + ' · ' : '') + (r.reviewDate < Date.now() ? 'Review was ' : 'Review ') + fmtDay(r.reviewDate) + ' · tap for visit prep'; }
    const sb = $('gq-sugg-btn'); sb.hidden = !sc; sb.textContent = '💡 ' + sc + ' thing' + (sc === 1 ? '' : 's') + ' worth watching in your data ›';
    const act = active().sort((a, b) => (b.status === 'needs_review') - (a.status === 'needs_review'));
    $('gq-concerns-h').textContent = 'Active Concerns (' + act.length + ')';
    const gl = $('gq-goal-list'); gl.textContent = '';
    if (!act.length) {
      const e = el('div', 'gq-empty');
      e.appendChild(imgOr('lumi-quest', '🎯', 'gq-empty-img'));
      e.appendChild(el('p', null, 'No concerns yet. Tap ＋ Add Concern after an appointment' + (sc ? ', or start one from what your data shows.' : '.')));
      gl.appendChild(e);
    } else for (const g of act) gl.appendChild(goalCard(g));
    const ql = $('gq-quest-list'); ql.textContent = '';
    const qs = questsNow();
    if (!qs.length) ql.appendChild(el('p', 'muted small gq-empty', 'Each concern gets one small quest. They show up here.'));
    for (const { g, q, week, prog } of qs) ql.appendChild(questCard(g, q, week, prog));
    renderFooter();
  }
  function questCard (g, q, week, prog) {
    const c = el('div', 'gq-quest' + (prog.complete ? ' done' : ''));
    c.appendChild(el('span', 'gq-tag', '🎯 For ' + g.title));
    c.appendChild(el('div', 'gq-card-title', (prog.complete ? '✅ ' : '') + q.title));
    c.appendChild(el('div', 'gq-why', q.why));
    const row = el('div', 'gq-quest-row');
    const dots = el('div', 'gq-dots'); dots.setAttribute('aria-label', prog.done + ' of the last 7 days done');
    for (const d of week) { const s = el('span', 'gq-dot' + (d.done ? ' on' : '') + (d.before ? ' off' : '')); s.title = new Date(d.day).toLocaleDateString([], { weekday: 'short' }); dots.appendChild(s); }
    row.appendChild(dots);
    row.appendChild(el('span', 'gq-days', prog.done + ' of 7 days'));
    if (playful()) row.appendChild(el('span', 'gq-xp', (prog.complete ? '✓ ' : '') + '+' + XP_WEEK + ' XP'));
    c.appendChild(row);
    const today = week[week.length - 1];
    if (q.kind === 'manual') c.appendChild(btn(today.done ? '✓ Done today' : 'Done today', today.done ? 'slim gq-done on' : 'slim primary gq-done', () => { ST.tap(q.id, Date.now(), !today.done); recordQuestDays(); render(); if (!today.done && playful()) toast('🎯 +' + XP_DAY + ' XP'); }));
    else c.appendChild(el('div', 'gq-auto', today.done ? '✓ Done today · checks itself' : 'Checks itself from your logs'));
    return c;
  }
  function renderFooter () {
    const f = $('gq-footer'); if (!f) return;
    const Gm = window.CGMHubGame, s = Gm && Gm.state;
    f.hidden = !playful() || !Gm || !(Gm.G && Gm.G.on);
    if (f.hidden || !s) return;
    const L = s.level, cur = s.total - Gm.xpForLevel(L), need = Gm.xpForLevel(L + 1) - Gm.xpForLevel(L);
    f.textContent = '';
    f.appendChild(imgOr('lumi-thumbs', '✨', 'gq-foot-img'));
    const mid = el('div', 'gq-foot-mid');
    const LS = window.CGMHubLumiShop, bn = LS && LS.get ? LS.get().name : 'Lumi';
    mid.appendChild(el('div', 'gq-foot-lv', bn + ' · Level ' + L));
    const bar = el('div', 'gq-foot-bar'); const fill = el('span'); fill.style.width = Math.min(100, (cur / need) * 100) + '%'; bar.appendChild(fill); mid.appendChild(bar);
    mid.appendChild(el('div', 'gq-foot-xp', cur.toLocaleString() + ' / ' + need.toLocaleString() + ' XP' + (s.streak ? ' · 🔥 ' + s.streak : '')));
    f.appendChild(mid);
    f.appendChild(btn('Shop & Customize 🎒', 'slim', openShop));
  }
  function openShop () {
    $('gq-hub').hidden = true; $('gq-shop').hidden = false; window.scrollTo(0, 0);
    if (window.CGMHubGame) window.CGMHubGame.render();
    const LS = window.CGMHubLumiShop;
    if (LS && LS.render) { LS.render(); if (!LS.get().made) LS.openCreator(); }
  }
  function closeShop () { $('gq-shop').hidden = true; $('gq-hub').hidden = false; window.scrollTo(0, 0); }

  // ---------------------------------------------------------------- manage: everything, by stage
  function openManage () {
    HS().sheet('Manage concerns', (card) => {
      const a = el('div', 'hs-actions gq-acts');
      a.appendChild(btn('💡 Suggested (' + state.sugg.length + ')', 'slim', () => { HS().close(); openSuggested(); }));
      a.appendChild(btn('🩺 Visit prep', 'slim', () => { HS().close(); openPrep(); }));
      card.appendChild(a);
      const group = (title, list) => {
        card.appendChild(el('div', 'small b gq-prep-h', title + ' (' + list.length + ')'));
        if (!list.length) { card.appendChild(el('p', 'muted small', 'None.')); return; }
        for (const g of list) { const r = el('button', 'gq-prep-row'); r.type = 'button'; const top = el('div', 'gq-card-top'); top.appendChild(el('span', 'gq-card-title', g.title)); top.appendChild(pill(g.status)); r.appendChild(top); r.addEventListener('click', () => openDetail(g)); card.appendChild(r); }
      };
      group('Active', active());
      group('Saved for next visit', state.goals.filter((g) => g.stage === 'visit_prep'));
      group('Archived', state.goals.filter((g) => g.stage === 'archived'));
    }, 'gq-sheet');
  }

  // ---------------------------------------------------------------- goal detail
  function openDetail (g) {
    HS().sheet(g.title, (card) => {
      const top = el('div', 'gq-detail-top'); top.appendChild(pill(g.status));
      top.appendChild(el('span', 'muted small', (g.source === 'appointment' ? '🩺 From a care-team visit' : '💡 From your data') + (g.appointmentRef && g.appointmentRef.visitDate ? ' · ' + fmtDay(g.appointmentRef.visitDate) : '')));
      card.appendChild(top);
      if (g.status === 'tamed') {
        const t = el('div', 'gq-tamed');
        t.appendChild(imgOr(g.trigger.direction === 'lower' ? 'dip-tamed' : 'spike-tamed', '✨', 'gq-tamed-img'));
        t.appendChild(el('p', null, 'It didn’t happen on 10 of the last 14 days. Archive it? (Nothing is deleted.)'));
        t.appendChild(btn('📦 Archive it', 'primary slim', () => stage(g, 'archived', '📦 Archived. Nice work.')));
        card.appendChild(t);
      }
      if (g._hist) {
        card.appendChild(el('div', 'small b', 'Last 14 days'));
        const dots = el('div', 'gq-dots wide');
        for (const d of g._hist) { const s = el('span', 'gq-dot ' + (d.hit === true ? 'hit' : d.hit === false ? 'on' : 'off')); s.title = fmtDay(d.day) + ': ' + (d.hit === true ? 'it happened' : d.hit === false ? 'it didn’t' : 'not enough data'); dots.appendChild(s); }
        card.appendChild(dots);
        card.appendChild(el('p', 'muted small', '● happened · ● didn’t · ○ not enough data. ' + (g.metricSummary ? g.metricSummary.headlineDelta + '.' : '')));
      }
      const facts = el('ul', 'ob-list small');
      if (g.adjustment) facts.appendChild(el('li', null, 'Change made: ' + adjText(g.adjustment) + (g.adjustment.note && (g.adjustment.from_value || g.adjustment.to_value) ? ' (' + g.adjustment.note + ')' : '')));
      if (g.lookingFor) facts.appendChild(el('li', null, 'Looking for: ' + g.lookingFor));
      if (g.appointmentRef && g.appointmentRef.reviewDate) facts.appendChild(el('li', null, 'Check in: ' + fmtDay(g.appointmentRef.reviewDate)));
      if (g.evidence) facts.appendChild(el('li', null, 'Seen on ' + g.evidence.count + ' of ' + g.evidence.of + ' days (last ' + fmtDay(g.evidence.lastSeen) + ')'));
      const q = G.questFor(g); if (q) facts.appendChild(el('li', null, 'Quest: ' + q.title));
      if (facts.children.length) card.appendChild(facts);
      const acts = el('div', 'hs-actions gq-acts');
      if (g.stage !== 'active') acts.appendChild(btn('▶️ Make it a goal', 'primary', () => stage(g, 'active', '🎯 Goal started. Its quest is in Current Quests.')));
      if (g.stage !== 'visit_prep') acts.appendChild(btn('🩺 Save for next visit', '', () => stage(g, 'visit_prep', '🩺 Saved for your next visit. Its quest is paused.')));
      if (g.stage !== 'archived' && g.status !== 'tamed') acts.appendChild(btn('📦 Archive', '', () => stage(g, 'archived', '📦 Archived. Its quest stopped.')));
      card.appendChild(acts);
    }, 'gq-sheet');
  }
  async function stage (g, to, msg) {
    try { await ST.setStage(g, to); HS().close(); toast(msg); await load(); render(); } catch (e) { toast('⚠️ ' + e.message); }
  }

  // ---------------------------------------------------------------- suggested to watch
  function openSuggested () {
    HS().sheet('💡 Suggested to watch', (card) => {
      const head = el('div', 'gq-sugg-head'); head.appendChild(imgOr(null, '📋', 'gq-head-img'));
      head.appendChild(el('p', 'muted small', 'Patterns from your last 14 days, found with fixed rules (no AI). They’re things to look at, not medical advice. Check any change with your care team.'));
      card.appendChild(head);
      if (!state.sugg.length) { card.appendChild(el('p', null, 'Nothing stands out right now. 🎉')); return; }
      for (const g of state.sugg) {
        const c = el('div', 'gq-sugg');
        const top = el('div', 'gq-card-top'); top.appendChild(el('span', 'gq-card-title', g.title)); top.appendChild(el('span', 'gq-pill ' + (g.trigger.direction === 'lower' ? 'coral' : 'honey'), g.evidence.count + ' of ' + g.evidence.of + ' days'));
        c.appendChild(top);
        c.appendChild(el('div', 'gq-card-adj', 'Last seen ' + fmtDay(g.evidence.lastSeen) + ' · quest: ' + G.questFor(Object.assign({}, g, { stage: 'active' })).title));
        const a = el('div', 'hs-actions gq-acts');
        a.appendChild(btn('▶️ Start goal', 'primary slim', () => addSuggested(g, 'active', '🎯 Goal started. Its quest is in Current Quests.')));
        a.appendChild(btn('🩺 Next visit', 'slim', () => addSuggested(g, 'visit_prep', '🩺 Saved for your next visit.')));
        a.appendChild(btn('😴 Snooze a week', 'slim', () => { ST.snooze(g); afterSugg('😴 Snoozed for a week.'); }));
        a.appendChild(btn('✕ Dismiss', 'slim', () => { ST.dismiss(g); afterSugg('Dismissed for 30 days.'); }));
        c.appendChild(a);
        card.appendChild(c);
      }
    }, 'gq-sheet');
  }
  async function addSuggested (g, stageTo, msg) {
    const n = G.normalize(Object.assign({}, g, { id: 'g' + Date.now().toString(36), stage: stageTo, created: Date.now(), activeSince: stageTo === 'active' ? Date.now() : undefined }));
    try { await ST.save(n); afterSugg(msg); } catch (e) { toast('⚠️ ' + e.message); }
  }
  async function afterSugg (msg) { HS().close(); toast(msg); await load(); render(); if (state.sugg.length) openSuggested(); }

  // ---------------------------------------------------------------- ＋ log an appointment (one or more concerns)
  const AIMS = { higher: ['reduce highs', 'fewer spikes', 'stay in range'], lower: ['prevent lows', 'fewer lows', 'stay in range'] };
  const blank = () => ({ at: 'after_breakfast', dir: 'higher', note: '', param: '', changeRef: undefined, win: '', from: '', to: '', reason: '', aim: 'reduce highs', remind: true, days: 7 });
  async function openAddConcern () {
    let changes = [];
    try { const Ch = window.CGMHubChanges; if (Ch) changes = (await Ch.list()).filter((x) => Date.now() - x.t < 60 * DAY).slice(-8).reverse(); } catch (e) { /* none */ }
    const f = { items: [blank()] };
    HS().sheet('Log an appointment', (card) => {
      const head = el('div', 'gq-appt-head');
      head.appendChild(el('div', 'b', 'Appointment with care team'));
      const g2 = el('div', 'grid2');
      const who = el('select'); ['Endocrinologist', 'Diabetes nurse / educator', 'Dietitian', 'Family doctor', 'Other'].forEach((w) => { const o = el('option', null, w); o.value = w; who.appendChild(o); });
      const lw = el('label', 'field'); lw.append(el('span', null, 'Who'), who);
      const dt = el('input'); dt.type = 'date'; dt.value = dayInput(Date.now());
      const ld = el('label', 'field'); ld.append(el('span', null, 'Date'), dt);
      g2.append(lw, ld); head.appendChild(g2);
      card.appendChild(head);
      const list = el('div', 'gq-concerns'); card.appendChild(list);
      const paint = () => { list.textContent = ''; f.items.forEach((it, i) => list.appendChild(concernBlock(it, i, f, changes, paint, () => fromDayInput(dt.value) || Date.now()))); };
      paint();
      card.appendChild(btn('＋ Add another concern', 'link gq-add-more', () => { f.items.push(blank()); paint(); }));
      const msg = el('div', 'notice'); msg.hidden = true;
      card.appendChild(btn('Log Appointment & Start Tracking', 'primary gq-big', async (e) => {
        e.target.disabled = true;
        try {
          const visitDate = fromDayInput(dt.value) || Date.now();
          for (const it of f.items) {
            const tr = G.concernTrigger(it.at, it.dir);
            const atLabel = G.AT[it.at][0].toLowerCase();
            await ST.save(G.normalize({
              id: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), title: G.labelFor(tr), source: 'appointment', stage: 'active', trigger: tr,
              adjustment: it.param ? { parameter: it.param, window: it.win || null, from_value: it.from, to_value: it.to, note: it.reason, changeRef: it.changeRef } : undefined,
              lookingFor: it.aim.charAt(0).toUpperCase() + it.aim.slice(1) + (it.at === 'any' ? '' : ' ' + atLabel) + (it.note ? ' (' + it.note + ')' : ''),
              appointmentRef: { provider: who.value, visitDate, reviewDate: it.remind ? visitDate + it.days * DAY : null }, created: Date.now(), activeSince: Date.now(),
            }));
          }
          HS().close(); toast('🩺 ' + f.items.length + ' concern' + (f.items.length === 1 ? '' : 's') + ' logged. Quests are ready.');
          await load(); render();
        } catch (err) { msg.hidden = false; msg.className = 'notice danger'; msg.textContent = err.message; e.target.disabled = false; }
      }));
      card.appendChild(msg);
    }, 'gq-sheet');
  }
  const sel = (opts, val, on) => { const x = el('select'); for (const [v, l] of opts) { const o = el('option', null, l); o.value = v; x.appendChild(o); } x.value = val; x.addEventListener('change', () => on(x.value)); return x; };
  const txt = (val, ph, on, type) => { const x = el('input'); x.type = type || 'text'; x.value = val; if (ph) x.placeholder = ph; x.addEventListener('input', () => on(x.value)); return x; };
  const line = (...kids) => { const d = el('div', 'gq-line'); for (const k of kids) d.appendChild(typeof k === 'string' ? el('span', null, k) : k); return d; };
  function concernBlock (it, i, f, changes, paint, visitAt) {
    const wrap = el('div', 'gq-concern-set');
    if (f.items.length > 1) { const h = el('div', 'gq-card-top'); h.appendChild(el('b', null, 'Concern ' + (i + 1))); h.appendChild(btn('✕ Remove', 'link slim', () => { f.items.splice(i, 1); paint(); })); wrap.appendChild(h); }
    const AT_OPTS = Object.keys(G.AT).map((k) => [k, G.AT[k][0]]);
    // 1. concern
    const b1 = el('div', 'gq-step s1'); b1.appendChild(el('div', 'gq-step-h', '🔍 1. Concern / thing to watch'));
    b1.appendChild(line('Blood glucose at', sel(AT_OPTS, it.at, (v) => { it.at = v; })));
    const seg = el('div', 'gq-hl');
    for (const [d, l] of [['higher', 'Higher ▲'], ['lower', 'Lower ▼']]) { const x = btn(l, it.dir === d ? 'slim on' : 'slim', () => { it.dir = d; it.aim = AIMS[d][0]; paint(); }); x.setAttribute('aria-pressed', String(it.dir === d)); seg.appendChild(x); }
    b1.appendChild(line('is consistently', seg, 'than we want.'));
    const nl = el('label', 'field'); nl.append(el('span', null, 'Frequency / note'), txt(it.note, 'e.g. above 14 almost every morning', (v) => { it.note = v; })); b1.appendChild(nl);
    const chips = el('div', 'chips gq-chips');
    for (const k of ['overnight', 'after_lunch', 'post_correction', 'between_meals']) chips.appendChild(btn(G.AT[k][0], 'chip' + (it.at === k ? ' on' : ''), () => { it.at = k; paint(); }));
    b1.appendChild(chips);
    wrap.appendChild(b1);
    // 2. change made
    const b2 = el('div', 'gq-step s2'); b2.appendChild(el('div', 'gq-step-h', '⚙️ 2. Change made'));
    const Ch = window.CGMHubChanges, MAP = { ratio: 'ICR', isf: 'ISF', basal: 'basal' };
    const copts = [['', 'No change'], ['ICR', 'Carb ratio (ICR)'], ['ISF', 'Correction (ISF)'], ['basal', 'Long-acting (basal)'], ['pre_bolus', 'Pre-bolus timing'], ['other', 'Other']]
      .concat(changes.map((c, n) => ['c' + n, '📜 Logged ' + fmtDay(c.t) + ': ' + (Ch && Ch.KINDS[c.what] ? Ch.KINDS[c.what][1] : c.what) + ' ' + c.from + ' → ' + c.to]));
    const cur = it.changeRef ? 'c' + changes.findIndex((c) => c._id === it.changeRef) : it.param;
    b2.appendChild(line('Change', sel(copts, cur, (v) => {
      if (v.startsWith('c')) { const c = changes[Number(v.slice(1))]; it.param = MAP[c.what] || 'other'; it.from = c.from; it.to = c.to; it.reason = c.note || it.reason; it.changeRef = c._id; } else { it.param = v; it.changeRef = undefined; }
      paint();
    })));
    if (it.param) {
      b2.appendChild(line('at', sel([['', 'Any time'], ['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner'], ['morning', 'Morning'], ['evening', 'Evening'], ['overnight', 'Overnight']], it.win, (v) => { it.win = v; })));
      b2.appendChild(line('from', txt(it.from, 'e.g. 1:12', (v) => { it.from = v; }), 'to', txt(it.to, 'e.g. 1:10', (v) => { it.to = v; })));
      const rl = el('label', 'field'); rl.append(el('span', null, 'Reason / note'), txt(it.reason, 'e.g. morning spikes with cereal', (v) => { it.reason = v; })); b2.appendChild(rl);
    }
    wrap.appendChild(b2);
    // 3. looking for
    const b3 = el('div', 'gq-step s3'); b3.appendChild(el('div', 'gq-step-h', '🎯 3. Looking for (expected outcome)'));
    b3.appendChild(line('Looking for BG ' + (it.at === 'any' ? '' : G.AT[it.at][0].toLowerCase() + ' '), 'to', sel(AIMS[it.dir].map((x) => [x, x]), it.aim, (v) => { it.aim = v; })));
    const rem = el('label', 'gq-remind');
    const cb = el('input'); cb.type = 'checkbox'; cb.checked = it.remind; cb.addEventListener('change', () => { it.remind = cb.checked; });
    const days = sel([[3, '3 days'], [7, '7 days'], [14, '14 days']].map(([v, l]) => [String(v), l]), String(it.days), (v) => { it.days = Number(v); dl.textContent = '(' + fmtDay(visitAt() + it.days * DAY) + ')'; });
    const dl = el('span', 'muted small', '(' + fmtDay(visitAt() + it.days * DAY) + ')');
    rem.append(cb, el('span', null, 'Remind me to review in'), days, dl);
    b3.appendChild(rem);
    b3.appendChild(el('div', 'muted small', 'Lumi tracks your trend and shows how it went on the card.'));
    wrap.appendChild(b3);
    return wrap;
  }

  // ---------------------------------------------------------------- visit prep
  function prepText () {
    const p = G.visitPrep(state.goals.filter((g) => g.stage !== 'archived'));
    const line = (g) => '- ' + g.title + ' (' + (STATUS[g.status] || STATUS.watching)[0].toLowerCase() + (g.metricSummary ? ', ' + g.metricSummary.headlineDelta : '') + ')' + (g.adjustment ? ' · ' + adjText(g.adjustment) : '') + (g.lookingFor ? ' · looking for: ' + g.lookingFor : '');
    const out = [];
    if (p.active.length) out.push('From our last visit:', ...p.active.map(line));
    if (p.flagged.length) out.push('', 'New things to ask about:', ...p.flagged.map(line));
    if (p.ownGoals.length) out.push('', 'Things I’m working on:', ...p.ownGoals.map(line));
    return { p, text: out.join('\n') };
  }
  function openPrep () {
    HS().sheet('🩺 Next visit prep', (card) => {
      const head = el('div', 'gq-sugg-head'); head.appendChild(imgOr('lumi-doctor', '🩺', 'gq-head-img'));
      head.appendChild(el('p', 'muted small', 'Everything to bring up next time. It’s also in the 📄 doctor report.'));
      card.appendChild(head);
      const { p, text } = prepText();
      const group = (title, list) => {
        if (!list.length) return;
        card.appendChild(el('div', 'small b gq-prep-h', title));
        for (const g of list) {
          const c = el('div', 'gq-prep-row');
          const top = el('div', 'gq-card-top'); top.appendChild(el('span', 'gq-card-title', g.title)); top.appendChild(pill(g.status)); c.appendChild(top);
          c.appendChild(el('div', 'gq-card-adj', [g.metricSummary && g.metricSummary.headlineDelta, g.adjustment && adjText(g.adjustment), g.lookingFor && 'Looking for: ' + g.lookingFor].filter(Boolean).join(' · ')));
          card.appendChild(c);
        }
      };
      group('From your last visit', p.active); group('New things to ask about', p.flagged); group('Things you’re working on', p.ownGoals);
      if (!text) { card.appendChild(el('p', null, 'Nothing yet. Save a suggestion for your next visit, or add a concern after an appointment.')); return; }
      const a = el('div', 'hs-actions gq-acts');
      a.appendChild(btn('📋 Copy as text', 'slim', async () => { try { await navigator.clipboard.writeText(text); toast('📋 Copied'); } catch (e) { toast('Couldn’t copy on this phone.'); } }));
      if (window.CGMHubReport) a.appendChild(btn('📄 Open doctor report', 'slim primary', () => { HS().close(); window.CGMHubReport.open(); }));
      card.appendChild(a);
    }, 'gq-sheet');
  }

  // ---------------------------------------------------------------- playful companions
  function applyPlayful () {
    const on = playful();
    document.body.classList.toggle('gq-dataonly', !on);
    const t = $('set-playful'); if (t) t.checked = on;
    ['gq-buddy-toggle', 'game-toggle'].forEach((id) => { const x = $(id); if (x) { x.disabled = !on; x.closest('label').classList.toggle('muted', !on); } });
  }

  // ---------------------------------------------------------------- wiring
  function wire () {
    if (!$('gq-hub')) return;
    $('gq-sugg-btn').addEventListener('click', openSuggested);
    $('gq-add-btn').addEventListener('click', openAddConcern);
    $('gq-manage-btn').addEventListener('click', openManage);
    $('gq-banner').addEventListener('click', openPrep);
    $('gq-shop-back').addEventListener('click', closeShop);
    const t = $('set-playful');
    if (t) t.addEventListener('change', () => { C.S.playful = t.checked; C.saveSettings(); applyPlayful(); render(); });
    applyPlayful();
    let shown = false;
    const go = async (force) => { await load(force); render(); };
    new MutationObserver(() => { if (!$('view-game').hidden) { closeShop(); go(!shown); shown = true; } }).observe($('view-game'), { attributes: true, attributeFilter: ['hidden'] });
    // the 🔬 Scientist lab lives in Insights now (journey.js draws it)
    if (C.hooks.view) C.hooks.view.push((v) => { if (v === 'trends' && window.CGMHubJourney) window.CGMHubJourney.render(); });
  }
  wire();
  // Insights: "🎯 Make it a goal" (replaces the 7-day experiment button)
  function goalFor (ins) { return state.goals.find((g) => g.stage === 'active' && g.origin === 'insight:' + ins.id) || null; }
  async function fromInsight (ins) {
    const have = goalFor(ins);
    if (!have) { try { await ST.save(G.fromInsight(ins)); toast('🎯 It’s a goal now. Its quest is ready.'); } catch (e) { toast('⚠️ ' + e.message); return; } }
    C.go('game'); await load(); render();
  }
  window.CGMHubGoalsUI = { fromInsight, goalFor, openManage, openShop, load, render, awardsFor, openSuggested, openAddConcern, openPrep, prepText, renderFooter, get state () { return state; } };
})();
