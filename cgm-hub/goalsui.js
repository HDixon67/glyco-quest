/* Glyco Quest: 🎯 Goals & Quests tab. One focus layer at a time: Active Goals | Current Quests.
 * Goals come from care-team visits (＋ Add concern) or from your data (💡 Suggested to watch). Each active goal
 * has one action quest. Rules live in goals.js, storage in goalstore.js; this file draws the tab and sheets.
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
        g._hist = h; g.status = G.statusOf(g, h, now); g.metricSummary = G.summary(h);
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
  function adjText (a) {
    if (!a) return '';
    const p = PARAM[a.parameter] || PARAM.other;
    const w = a.window && G.WINDOWS[a.window] ? ' (' + G.WINDOWS[a.window][2].toLowerCase() + ')' : '';
    const ch = a.from_value || a.to_value ? ': ' + (a.from_value || '?') + ' → ' + (a.to_value || '?') : '';
    return p + w + ch + (!ch && a.note ? ': ' + a.note : '');
  }
  function goalCard (g) {
    const b = el('button', 'gq-card');
    b.type = 'button';
    const top = el('div', 'gq-card-top');
    top.appendChild(el('span', 'gq-card-title', g.title));
    top.appendChild(pill(g.status));
    b.appendChild(top);
    b.appendChild(el('div', 'gq-card-delta', g.metricSummary ? g.metricSummary.headlineDelta + (g.metricSummary.trendLabel && g.metricSummary.trendLabel !== 'New' ? ' · ' + g.metricSummary.trendLabel.toLowerCase() : '') : ''));
    if (g.adjustment) b.appendChild(el('div', 'gq-card-adj', adjText(g.adjustment)));
    if (g.status === 'tamed') b.appendChild(el('div', 'gq-card-tamed', '✨ Quiet for 10 of 14 days. Archive it?'));
    b.addEventListener('click', () => openDetail(g));
    return b;
  }
  function render () {
    const root = $('gq-hub'); if (!root) return;
    const sc = state.sugg.length;
    const segG = $('gq-seg-goals'), segQ = $('gq-seg-quests');
    segG.setAttribute('aria-selected', String(view === 'goals')); segQ.setAttribute('aria-selected', String(view === 'quests'));
    segG.classList.toggle('on', view === 'goals'); segQ.classList.toggle('on', view === 'quests');
    $('gq-sugg-count').textContent = sc ? String(sc) : ''; $('gq-sugg-count').hidden = !sc;
    $('gq-pane-goals').hidden = view !== 'goals'; $('gq-pane-quests').hidden = view !== 'quests';
    $('gq-sugg-btn').textContent = '💡 Suggested' + (sc ? ' (' + sc + ')' : '');
    // goals
    const gl = $('gq-goal-list'); gl.textContent = '';
    const act = active().sort((a, b) => (a.status === 'needs_review' ? -1 : 0) - (b.status === 'needs_review' ? -1 : 0));
    if (!act.length) {
      const e = el('div', 'gq-empty');
      e.appendChild(imgOr('lumi-quest', '🎯', 'gq-empty-img'));
      e.appendChild(el('p', null, sc ? 'No goals yet. Your data has ' + sc + ' thing' + (sc === 1 ? '' : 's') + ' worth watching.' : 'No goals yet. Add a concern from a care-team visit, or check back once there’s 2 weeks of data.'));
      gl.appendChild(e);
    } else for (const g of act) gl.appendChild(goalCard(g));
    const prep = state.goals.filter((g) => g.stage === 'visit_prep');
    const pl = $('gq-prep-line');
    pl.hidden = !prep.length;
    pl.textContent = '🩺 ' + prep.length + ' saved for your next visit';
    // quests
    const ql = $('gq-quest-list'); ql.textContent = '';
    const qs = questsNow();
    if (!qs.length) ql.appendChild(el('p', 'muted small gq-empty', 'Quests come from your active goals. Start a goal and its quest shows up here.'));
    for (const { g, q, week, prog } of qs) ql.appendChild(questCard(g, q, week, prog));
    const gameOn = !!(window.CGMHubGame && window.CGMHubGame.G && window.CGMHubGame.G.on);
    $('gq-extras').hidden = !playful() || !gameOn;
    $('gq-buddy').hidden = !playful() || !gameOn;
    renderFooter();
  }
  function questCard (g, q, week, prog) {
    const c = el('div', 'gq-quest' + (prog.complete ? ' done' : ''));
    const top = el('div', 'gq-card-top');
    top.appendChild(el('span', 'gq-card-title', (prog.complete ? '✅ ' : '') + q.title));
    top.appendChild(el('span', 'gq-pill ' + (prog.complete ? 'mint' : 'plain'), prog.done + '/' + prog.target));
    c.appendChild(top);
    c.appendChild(el('div', 'gq-card-adj', 'For: ' + g.title));
    const dots = el('div', 'gq-dots'); dots.setAttribute('aria-label', prog.done + ' of the last 7 days done');
    for (const d of week) { const s = el('span', 'gq-dot' + (d.done ? ' on' : '') + (d.before ? ' off' : '')); s.title = new Date(d.day).toLocaleDateString([], { weekday: 'short' }); dots.appendChild(s); }
    c.appendChild(dots);
    c.appendChild(el('p', 'muted small', q.why));
    const today = week[week.length - 1];
    if (q.kind === 'manual') {
      const b = btn(today.done ? '✓ Done today (tap to undo)' : 'Done today', today.done ? 'slim' : 'slim primary', () => { ST.tap(q.id, Date.now(), !today.done); recordQuestDays(); render(); if (!today.done && playful()) toast('🎯 +' + XP_DAY + ' XP'); });
      c.appendChild(b);
    } else c.appendChild(el('div', 'muted small', today.done ? '✓ Done today. Checks itself from your logs.' : 'Checks itself from your logs.'));
    return c;
  }
  function renderFooter () {
    const f = $('gq-footer'); if (!f) return;
    const Gm = window.CGMHubGame, s = Gm && Gm.state;
    f.hidden = !playful() || !Gm || !(Gm.G && Gm.G.on);
    if (f.hidden || !s) return;
    const L = s.level, cur = s.total - Gm.xpForLevel(L), need = Gm.xpForLevel(L + 1) - Gm.xpForLevel(L);
    f.textContent = '';
    f.appendChild(imgOr('lumi-face', '✨', 'gq-foot-img'));
    const mid = el('div', 'gq-foot-mid');
    mid.appendChild(el('div', 'gq-foot-lv', 'Lumi · Level ' + L));
    const bar = el('div', 'gq-foot-bar'); const fill = el('span'); fill.style.width = Math.min(100, (cur / need) * 100) + '%'; bar.appendChild(fill); mid.appendChild(bar);
    f.appendChild(mid);
    f.appendChild(btn('🛍️ Shop', 'slim', () => { const d = $('gq-buddy'); d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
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

  // ---------------------------------------------------------------- ＋ add concern (one visit, one or more concerns)
  const blank = () => ({ title: '', parameter: '', window: '', from: '', to: '', note: '', lookingFor: '', review: '' });
  async function openAddConcern () {
    let changes = [];
    try { const Ch = window.CGMHubChanges; if (Ch) changes = (await Ch.list()).filter((x) => Date.now() - x.t < 60 * DAY).slice(-8).reverse(); } catch (e) { /* none */ }
    const f = { provider: '', date: dayInput(Date.now()), items: [blank()] };
    HS().sheet('＋ Add concern', (card) => {
      const head = el('div', 'gq-sugg-head'); head.appendChild(imgOr(null, '🗓️', 'gq-head-img'));
      head.appendChild(el('p', 'muted small', 'From an appointment: what to watch, what changed, and what you’re looking for. Add as many as came up.'));
      card.appendChild(head);
      const g2 = el('div', 'grid2');
      const who = el('select'); ['Endocrinologist', 'Diabetes nurse / educator', 'Dietitian', 'Family doctor', 'Other'].forEach((w) => { const o = el('option', null, w); o.value = w; who.appendChild(o); });
      const lw = el('label', 'field'); lw.append(el('span', null, 'Who'), who);
      const dt = el('input'); dt.type = 'date'; dt.value = f.date;
      const ld = el('label', 'field'); ld.append(el('span', null, 'Visit date'), dt);
      g2.append(lw, ld); card.appendChild(g2);
      const list = el('div', 'gq-concerns'); card.appendChild(list);
      const paint = () => {
        list.textContent = '';
        f.items.forEach((it, i) => list.appendChild(concernBlock(it, i, f, changes, paint)));
      };
      paint();
      card.appendChild(btn('＋ Add another concern', 'link', () => { f.items.push(blank()); paint(); }));
      const msg = el('div', 'notice'); msg.hidden = true;
      card.appendChild(btn('Save', 'primary', async (e) => {
        const items = f.items.filter((x) => x.title.trim());
        if (!items.length) { msg.hidden = false; msg.className = 'notice warn'; msg.textContent = 'Add at least one concern (e.g. “Morning highs”).'; return; }
        e.target.disabled = true;
        try {
          const visitDate = fromDayInput(dt.value) || Date.now();
          for (const it of items) {
            const tr = it.window ? Object.assign(G.inferTrigger(it.title), it.window === 'overnight' ? { scope: 'overnight', window: 'overnight' } : { window: it.window }) : G.inferTrigger(it.title);
            await ST.save(G.normalize({
              id: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), title: it.title.trim(), source: 'appointment', stage: 'active', trigger: tr,
              adjustment: it.parameter ? { parameter: it.parameter, window: it.window || null, from_value: it.from, to_value: it.to, note: it.note, changeRef: it.changeRef } : undefined,
              lookingFor: it.lookingFor.trim(), appointmentRef: { provider: who.value, visitDate, reviewDate: fromDayInput(it.review) }, created: Date.now(), activeSince: Date.now(),
            }));
          }
          HS().close(); toast('🩺 ' + items.length + ' goal' + (items.length === 1 ? '' : 's') + ' added. Quests are ready.');
          await load(); render();
        } catch (err) { msg.hidden = false; msg.className = 'notice danger'; msg.textContent = err.message; e.target.disabled = false; }
      }));
      card.appendChild(msg);
    }, 'gq-sheet');
  }
  function concernBlock (it, i, f, changes, paint) {
    const b = el('div', 'gq-concern');
    const head = el('div', 'gq-card-top'); head.appendChild(el('b', null, 'Concern ' + (i + 1)));
    if (f.items.length > 1) head.appendChild(btn('✕', 'link slim', () => { f.items.splice(i, 1); paint(); }));
    b.appendChild(head);
    const input = (label, key, ph, type) => { const l = el('label', 'field'); const x = el('input'); x.type = type || 'text'; x.value = it[key]; if (ph) x.placeholder = ph; x.addEventListener('input', () => { it[key] = x.value; }); l.append(el('span', null, label), x); return l; };
    b.appendChild(input('Concern / thing to watch', 'title', 'e.g. Morning highs'));
    // change made: pick a logged setting change, or type it
    const sel = el('select');
    const o0 = el('option', null, 'No change / not sure'); o0.value = ''; sel.appendChild(o0);
    const Ch = window.CGMHubChanges;
    const MAP = { ratio: 'ICR', isf: 'ISF', basal: 'basal' };
    changes.forEach((c, n) => { const o = el('option', null, '📜 ' + fmtDay(c.t) + ': ' + (Ch && Ch.KINDS[c.what] ? Ch.KINDS[c.what][1] : c.what) + ' ' + c.from + ' → ' + c.to); o.value = 'c' + n; sel.appendChild(o); });
    Object.keys(PARAM).forEach((k) => { const o = el('option', null, PARAM[k] + ' (type it)'); o.value = 'p:' + k; sel.appendChild(o); });
    sel.value = it.changeRef ? 'c' + changes.findIndex((c) => c._id === it.changeRef) : it.parameter ? 'p:' + it.parameter : '';
    const typed = el('div', 'grid2'); typed.hidden = !it.parameter || !!it.changeRef;
    typed.append(input('Old', 'from', 'e.g. 1:10'), input('New', 'to', 'e.g. 1:8'));
    sel.addEventListener('change', () => {
      const v = sel.value;
      if (v.startsWith('c')) { const c = changes[Number(v.slice(1))]; it.parameter = MAP[c.what] || 'other'; it.from = c.from; it.to = c.to; it.note = c.note || ''; it.changeRef = c._id; typed.hidden = true; }
      else if (v.startsWith('p:')) { it.parameter = v.slice(2); it.changeRef = undefined; it.from = ''; it.to = ''; typed.hidden = false; paint(); return; }
      else { it.parameter = ''; it.changeRef = undefined; typed.hidden = true; }
    });
    const lc = el('label', 'field'); lc.append(el('span', null, 'Change made'), sel); b.appendChild(lc);
    b.appendChild(typed);
    const win = el('select');
    [['', 'Any time'], ['morning', 'Morning'], ['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['midday', 'Afternoon'], ['dinner', 'Dinner'], ['evening', 'Evening'], ['late', 'Late evening'], ['overnight', 'Overnight']].forEach(([v, l]) => { const o = el('option', null, l); o.value = v; win.appendChild(o); });
    win.value = it.window; win.addEventListener('change', () => { it.window = win.value; });
    const lw = el('label', 'field'); lw.append(el('span', null, 'When does it happen?'), win); b.appendChild(lw);
    b.appendChild(input('Looking for', 'lookingFor', 'e.g. waking under 8 most days'));
    b.appendChild(input('Check-in date (optional)', 'review', '', 'date'));
    return b;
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
    $('gq-seg-goals').addEventListener('click', () => { view = 'goals'; render(); });
    $('gq-seg-quests').addEventListener('click', () => { view = 'quests'; render(); });
    $('gq-sugg-btn').addEventListener('click', openSuggested);
    $('gq-add-btn').addEventListener('click', openAddConcern);
    $('gq-prep-btn').addEventListener('click', openPrep);
    $('gq-prep-line').addEventListener('click', openPrep);
    const t = $('set-playful');
    if (t) t.addEventListener('change', () => { C.S.playful = t.checked; C.saveSettings(); applyPlayful(); render(); });
    applyPlayful();
    let shown = false;
    const go = async (force) => { await load(force); render(); };
    new MutationObserver(() => { if (!$('view-game').hidden) { go(!shown); shown = true; } }).observe($('view-game'), { attributes: true, attributeFilter: ['hidden'] });
  }
  wire();
  window.CGMHubGoalsUI = { load, render, awardsFor, openSuggested, openAddConcern, openPrep, prepText, renderFooter, get state () { return state; } };
})();
