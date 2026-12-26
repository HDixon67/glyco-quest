/* Glyco Quest: 🎒 Lumi's XP Shop + 🎨 Create Your Buddy.
 * Spend XP on things for Lumi to wear, hold or keep at camp, and on perks (streak freezes).
 * Spending never lowers your level: level comes from total XP earned, the shop spends from the "wallet".
 * Items unlocked by level in the old wardrobe stay owned for free. Art: img/item-*.webp and
 * img/camp-*.webp from docs/glyco-quest-art-list.md; until a file exists the emoji shows instead. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CGMHubLumiShop = Object.assign(root.CGMHubLumiShop || {}, api);
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // [id, name, slot, emoji, price (XP) or 0 for free, level needed (0 = none), old wardrobe emoji]
  const CATALOG = [
    ['sprout-leaf', 'Sprout leaf', 'head', '🌱', 0, 0],
    ['shades', 'Round glasses', 'face', '👓', 0, 0, '🕶️'],
    ['bow', 'Bow', 'head', '🎀', 100, 0, '🎀'],
    ['flower-crown', 'Flower crown', 'head', '🌸', 150, 0, '🌸'],
    ['headphones', 'Cozy headphones', 'head', '🎧', 200, 0, '🎧'],
    ['top-hat', 'Top hat', 'head', '🎩', 250, 0, '🎩'],
    ['nightcap', 'Star nightcap', 'head', '🌙', 300, 0],
    ['explorer-hat', 'Explorer hat', 'head', '🤠', 350, 0],
    ['crown', 'Gold crown', 'head', '👑', 0, 15, '👑'],
    ['witch-hat', 'Witch hat', 'head', '🧙', 0, 18],
    ['scarf', 'Red knit scarf', 'outfit', '🧣', 100, 0, '🧣'],
    ['raincoat', 'Yellow raincoat', 'outfit', '🧥', 250, 0],
    ['starlight-cape', 'Starlight cape', 'outfit', '🦸', 350, 0],
    ['rainbow-aura', 'Rainbow glow', 'head', '🌈', 0, 21, '🌈'],
    ['juice-box', 'Juice box', 'held', '🧃', 150, 0],
    ['lantern', 'Lantern', 'held', '🏮', 200, 0],
    ['wand', 'Starry wand', 'held', '🪄', 400, 0, '🪄'],
    ['rocket', 'Rocket', 'held', '🚀', 0, 25, '🚀'],
    ['tent', 'Little tent', 'camp', '⛺', 0, 0],
    ['fairy-lights', 'Fairy lights', 'camp', '✨', 250, 0],
    ['campfire', 'Campfire', 'camp', '🔥', 300, 0],
    ['hammock', 'Hammock', 'camp', '🛏️', 400, 0],
    ['telescope', 'Telescope', 'camp', '🔭', 500, 0],
    ['mushroom-house', 'Mushroom house', 'camp', '🍄', 0, 20],
  ].map(([id, name, slot, emoji, price, level, old]) => ({ id, name, slot, emoji, price, level, old: old || null, img: (slot === 'camp' ? 'camp-' : 'item-') + id }));
  const BY_ID = Object.fromEntries(CATALOG.map((x) => [x.id, x]));
  // one item per type: wearing another from the same type swaps it out
  const SLOTS = ['head', 'face', 'outfit', 'held'];
  const SLOT_NAME = { head: 'Head', face: 'Face', outfit: 'Neck & back', held: 'Hand', camp: 'Camp' };
  // items with a full-size "paper doll" layer drawn on the same canvas as lumi-base (img/layer-<id>.webp)
  const LAYERS = ['starlight-cape', 'raincoat', 'scarf', 'headphones', 'crown', 'shades', 'wand', 'lantern', 'juice-box'];
  const Z = { outfit: 3, head: 4, face: 6, held: 7 };
  const ZI = { crown: 5 };
  // items split in two: a back piece behind Lumi (img/layer-<id>-back.webp) + the front piece above her
  const BACKS = ['starlight-cape'];
  // shop categories and wardrobe tabs group the smaller slots
  const GROUP = { head: 'head', face: 'face', outfit: 'outfit', held: 'held', camp: 'camp' };
  const CATS = [['all', 'All'], ['head', '🎩 Head'], ['face', '👓 Face'], ['outfit', '🧣 Neck & back'], ['held', '🪄 Hand'], ['camp', '⛺ Camp'], ['perks', '❄️ Perks']];

  // The buddy, kept inside the game state (G.lumi) so it rides along with XP in backups.
  function buddy (G) {
    const b = G.lumi || {};
    return { name: b.name || 'Lumi', head: b.head || null, face: b.face || null, outfit: b.outfit || b.neck || null, held: b.held || null, camp: Array.isArray(b.camp) ? b.camp : [], owned: Array.isArray(b.owned) ? b.owned : [], made: !!b.made };
  }
  const isFree = (it) => !it.price && !it.level;
  // owned = bought, free, or reached by level (old wardrobe items stay yours)
  function owns (b, it, level) { return isFree(it) || b.owned.includes(it.id) || (it.level > 0 && level >= it.level) ; }
  // old level unlocks (bow L3, scarf L5 …) → owned once, at no cost
  const OLD_LEVEL = { '🎀': 3, '🧣': 5, '🎩': 7, '🌸': 9, '🕶️': 11, '🎧': 13, '👑': 15, '🪄': 18, '🌈': 21, '🚀': 25 };
  function grandfather (b, level, equipped) {
    const add = CATALOG.filter((it) => it.old && OLD_LEVEL[it.old] <= level && !b.owned.includes(it.id)).map((it) => it.id);
    const out = Object.assign({}, b, { owned: b.owned.concat(add) });
    if (equipped && !b.made) { const it = CATALOG.find((x) => x.old === equipped); if (it && owns(out, it, level)) out[it.slot === 'camp' ? 'held' : it.slot] = it.id; }
    return out;
  }
  // what happens when you tap an item: 'wear' | 'remove' | 'buy' | 'locked' | 'short'
  function action (b, it, level, wallet) {
    if (owns(b, it, level)) {
      if (it.slot === 'camp') return b.camp.includes(it.id) ? 'remove' : 'wear';
      return b[it.slot] === it.id ? 'remove' : 'wear';
    }
    if (it.level && level < it.level) return 'locked';
    return wallet >= it.price ? 'buy' : 'short';
  }
  function swapped (b, it) { if (it.slot === 'camp') return null; const cur = b[it.slot]; return cur && cur !== it.id ? BY_ID[cur] || null : null; }
  function apply (b, it, act) {
    const n = Object.assign({}, b, { owned: b.owned.slice(), camp: b.camp.slice() });
    if (act === 'buy') { if (!n.owned.includes(it.id)) n.owned.push(it.id); act = 'wear'; }
    if (it.slot === 'camp') { if (act === 'wear' && !n.camp.includes(it.id)) n.camp.push(it.id); if (act === 'remove') n.camp = n.camp.filter((x) => x !== it.id); } else if (act === 'wear') n[it.slot] = it.id; else if (act === 'remove') n[it.slot] = null;
    return n;
  }
  const worn = (b) => SLOTS.map((s) => b[s] && BY_ID[b[s]]).filter(Boolean);

  // ---------------------------------------------------------------- UI (browser only)
  function ui () {
    if (typeof document === 'undefined' || !window.CGMHubCore) return;
    const C = window.CGMHubCore;
    const $ = (id) => document.getElementById(id);
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const btn = (label, cls, fn) => { const b = el('button', 'btn ' + (cls || ''), label); b.type = 'button'; b.addEventListener('click', fn); return b; };
    const Gm = () => window.CGMHubGame;
    const HS = () => window.CGMHubHomeSheets;
    const toast = (m) => (HS() ? HS().toast(m) : C.showMsg && C.showMsg(m));
    // art if the file exists, else the emoji
    function art (name, emoji, cls) {
      const i = el('img', cls); i.alt = ''; i.src = 'img/' + name + '.webp';
      i.addEventListener('error', () => { const s = el('span', (cls || '') + ' ls-emo', emoji); s.setAttribute('aria-hidden', 'true'); i.replaceWith(s); }, { once: true });
      return i;
    }
    let cat = 'all';
    const st = () => { const g = Gm(); const s = g && g.state; return { G: g ? g.G : {}, level: s ? s.level : 1, wallet: s ? s.wallet : 0 }; };
    function get () { const { G, level } = st(); let b = buddy(G); const g = grandfather(b, level, G.equipped); if (g.owned.length !== b.owned.length || (!b.made && g.head !== b.head)) { G.lumi = Object.assign({}, G.lumi, g); Gm().save(); b = buddy(G); } return b; }
    function put (b) { const g = Gm(); g.G.lumi = b; g.save(); }

    // Lumi with what she's wearing, layered (emoji until the art arrives)
    function avatar (b, big) {
      const box = el('div', 'ls-ava' + (big ? ' big' : ''));
      box.appendChild(art('lumi-base', '🌱', 'ls-base'));
      for (const it of worn(b)) { const layer = LAYERS.includes(it.id); const w = art(layer ? 'layer-' + it.id : it.img, it.emoji, (layer ? 'ls-layer' : 'ls-wear') + ' s-' + it.slot + ' i-' + it.id); w.style.zIndex = ZI[it.id] || Z[it.slot] || 4; box.appendChild(w); if (BACKS.includes(it.id)) { const bk = art('layer-' + it.id + '-back', '', 'ls-layer s-back'); bk.style.zIndex = 1; box.appendChild(bk); } }
      if (b.camp.length) { const c = el('div', 'ls-camp'); for (const id of b.camp.slice(0, 5)) { const it = BY_ID[id]; if (it) c.appendChild(art(it.img, it.emoji, 'ls-campitem')); } box.appendChild(c); }
      return box;
    }
    function buy (it, after) {
      const { wallet } = st();
      if (!confirm('Spend ' + it.price + ' XP on ' + it.name + '? Your level stays the same.')) return;
      if (wallet < it.price) return;
      const g = Gm(); g.G.spent = (g.G.spent || 0) + it.price;
      put(apply(get(), it, 'buy'));
      toast('🎉 ' + it.name + ' is yours!');
      g.render(); setTimeout(after, 50);
    }
    function tap (it, after) {
      const { level, wallet } = st(); const b = get();
      const a = action(b, it, level, wallet);
      if (a === 'buy') return buy(it, after);
      if (a === 'locked') return toast('🔒 Unlocks at level ' + it.level);
      if (a === 'short') return toast('💰 ' + (it.price - wallet) + ' more XP to go');
      const off = a === 'wear' ? swapped(b, it) : null;
      put(apply(b, it, a)); after();
      if (off) toast('🔄 Swapped the ' + off.name.toLowerCase() + ' for the ' + it.name.toLowerCase() + ' (one ' + SLOT_NAME[it.slot].toLowerCase() + ' item at a time)');
    }
    function itemCard (it, b, level, wallet, after, compact) {
      const a = action(b, it, level, wallet);
      const c = el('button', 'ls-item' + (a === 'remove' ? ' on' : '') + (a === 'locked' ? ' locked' : '') + (compact ? ' compact' : ''));
      c.type = 'button';
      c.appendChild(art(it.img, it.emoji, 'ls-item-art'));
      c.appendChild(el('span', 'ls-item-name', it.name));
      if (!compact) c.appendChild(el('span', 'ls-slot', SLOT_NAME[it.slot]));
      const tag = a === 'remove' ? '✓ Wearing' : a === 'wear' ? (isFree(it) ? 'Free' : 'Owned') : a === 'locked' ? '🔒 Level ' + it.level : it.price + ' XP';
      c.appendChild(el('span', 'ls-price ' + (a === 'buy' ? 'can' : a === 'short' ? 'short' : ''), it.slot === 'camp' && a === 'remove' ? '✓ At camp' : tag));
      c.setAttribute('aria-pressed', String(a === 'remove'));
      c.addEventListener('click', () => tap(it, after));
      return c;
    }
    function perks (grid, wallet) {
      const g = Gm(), G = g.G, k = g.todayKey();
      const FREEZE = 300, MAX = 3, have = G.freezeBank || 0;
      const f = el('div', 'ls-item ls-perk');
      f.appendChild(art('perk-streak-freeze', '❄️', 'ls-item-art'));
      f.appendChild(el('span', 'ls-item-name', 'Streak freeze'));
      f.appendChild(el('span', 'ls-item-sub', have ? have + ' of ' + MAX + ' saved' : 'Saves your streak on a missed day'));
      const b = btn(have >= MAX ? 'Bank full' : FREEZE + ' XP', 'slim' + (wallet >= FREEZE && have < MAX ? ' primary' : ''), () => {
        if (!confirm('Spend ' + FREEZE + ' XP on a streak freeze? Your level stays the same.')) return;
        G.spent = (G.spent || 0) + FREEZE; G.freezeBank = have + 1; g.save(); toast('❄️ Streak freeze saved!'); g.render(); setTimeout(render, 50);
      });
      b.disabled = wallet < FREEZE || have >= MAX;
      f.appendChild(b); grid.appendChild(f);
      const s = el('label', 'ls-item ls-perk');
      s.appendChild(el('span', 'ls-item-art ls-emo', '🛋️'));
      s.appendChild(el('span', 'ls-item-name', 'Low-spoon day'));
      s.appendChild(el('span', 'ls-item-sub', 'Free. A check-in keeps your streak today.'));
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!(G.spoon && G.spoon[k]);
      cb.addEventListener('change', () => { G.spoon = G.spoon || {}; G.spoon[k] = cb.checked; g.save(); g.render(); });
      s.appendChild(cb); grid.appendChild(s);
    }
    function render () {
      const top = $('ls-top'); if (!top || !Gm()) return;
      const { level, wallet } = st(); const b = get();
      top.textContent = '';
      const wal = el('div', 'ls-wallet');
      wal.appendChild(el('span', 'ls-coins', '💰 ' + wallet.toLocaleString() + ' XP to spend'));
      wal.appendChild(el('span', 'ls-lv', 'Level ' + level));
      top.appendChild(wal);
      const card = el('div', 'ls-me');
      card.appendChild(avatar(b));
      const mid = el('div', 'ls-me-mid');
      mid.appendChild(el('div', 'ls-me-name', b.name + '’s outfit'));
      const w = worn(b);
      mid.appendChild(el('div', 'ls-me-sub', w.length ? w.map((x) => x.name).join(' · ') : 'Nothing on yet'));
      mid.appendChild(btn('🎨 Wardrobe', 'slim', openCreator));
      card.appendChild(mid);
      top.appendChild(card);
      const chips = $('ls-chips'); chips.textContent = '';
      for (const [k, l] of CATS) { const c = btn(l, 'chip' + (cat === k ? ' on' : ''), () => { cat = k; render(); }); c.setAttribute('role', 'tab'); c.setAttribute('aria-selected', String(cat === k)); chips.appendChild(c); }
      const grid = $('ls-grid'); grid.textContent = '';
      if (cat === 'perks' || cat === 'all') perks(grid, wallet);
      if (cat !== 'perks') for (const it of CATALOG) if (cat === 'all' || GROUP[it.slot] === cat) grid.appendChild(itemCard(it, b, level, wallet, render));
    }

    // 🎨 Create Your Buddy (also the wardrobe)
    const TABS = [['head', 'Head'], ['face', 'Face'], ['outfit', 'Neck'], ['held', 'Hand'], ['camp', 'Camp']];
    function openCreator () {
      let tab = 'head';
      const first = !get().made;
      HS().sheet(first ? 'Create your buddy' : 'Wardrobe', (card) => {
        const prev = el('div', 'ls-prev'); card.appendChild(prev);
        const nm = el('label', 'field'); const inp = el('input'); inp.type = 'text'; inp.maxLength = 20; inp.value = get().name; inp.placeholder = 'Lumi';
        nm.append(el('span', null, 'Buddy’s name'), inp); card.appendChild(nm);
        const tabs = el('div', 'gq-hl ls-tabs'); card.appendChild(tabs);
        const grid = el('div', 'ls-grid compact'); card.appendChild(grid);
        const paint = () => {
          const { level, wallet } = st(); const b = get();
          prev.textContent = ''; prev.appendChild(avatar(b, true));
          prev.appendChild(el('div', 'muted small', '💰 ' + wallet.toLocaleString() + ' XP to spend · Level ' + level));
          tabs.textContent = '';
          for (const [k, l] of TABS) { const t = btn(l, 'slim' + (tab === k ? ' on' : ''), () => { tab = k; paint(); }); t.setAttribute('aria-pressed', String(tab === k)); tabs.appendChild(t); }
          grid.textContent = '';
          for (const it of CATALOG) if (GROUP[it.slot] === tab) grid.appendChild(itemCard(it, b, level, wallet, paint, true));
        };
        paint();
        card.appendChild(btn(first ? 'Save & meet ' + (get().name) : 'Save', 'primary gq-big', () => {
          const b = get(); b.name = inp.value.trim().slice(0, 20) || 'Lumi'; b.made = true; put(b);
          HS().close(); toast(first ? '🌱 Say hi to ' + b.name + '!' : '✨ Looking good, ' + b.name + '!');
          render(); if (window.CGMHubGoalsUI) window.CGMHubGoalsUI.renderFooter();
        }));
      }, 'gq-sheet ls-sheet');
    }
    window.CGMHubLumiShop = Object.assign(window.CGMHubLumiShop || {}, { render, openCreator, get: get });
  }
  if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ui); else ui(); }

  return { CATALOG, BY_ID, CATS, SLOTS, SLOT_NAME, LAYERS, GROUP, swapped, buddy, owns, grandfather, action, apply, worn, isFree };
});
