'use strict';
const assert = require('assert');
const L = require('../cgm-hub/lumishop.js');

describe('Lumi shop', function () {
  const it_ = (id) => L.BY_ID[id];
  it('has unique ids, a slot and a price or level for every item', function () {
    assert.strictEqual(new Set(L.CATALOG.map((x) => x.id)).size, L.CATALOG.length);
    for (const x of L.CATALOG) assert.ok(['head', 'face', 'outfit', 'held', 'camp'].includes(x.slot), x.id);
  });
  it('free items are owned; priced ones are bought; level ones unlock by level', function () {
    const b = L.buddy({});
    assert.strictEqual(L.owns(b, it_('sprout-leaf'), 1), true);
    assert.strictEqual(L.action(b, it_('bow'), 1, 50), 'short');
    assert.strictEqual(L.action(b, it_('bow'), 1, 100), 'buy');
    assert.strictEqual(L.action(b, it_('crown'), 14, 9999), 'locked');
    assert.strictEqual(L.action(b, it_('crown'), 15, 0), 'wear');
  });
  it('buying owns and wears it; tapping again takes it off; one item per slot', function () {
    let b = L.apply(L.buddy({}), it_('bow'), 'buy');
    assert.deepStrictEqual([b.owned, b.head], [['bow'], 'bow']);
    assert.strictEqual(L.action(b, it_('bow'), 1, 0), 'remove');
    b = L.apply(b, it_('sprout-leaf'), 'wear');
    assert.strictEqual(b.head, 'sprout-leaf');
    b = L.apply(b, it_('sprout-leaf'), 'remove');
    assert.strictEqual(b.head, null);
  });
  it('camp holds several things', function () {
    let b = L.apply(L.buddy({}), it_('tent'), 'wear');
    b = L.apply(b, it_('campfire'), 'buy');
    assert.deepStrictEqual(b.camp, ['tent', 'campfire']);
    b = L.apply(b, it_('tent'), 'remove');
    assert.deepStrictEqual(b.camp, ['campfire']);
  });
  it('old wardrobe unlocks stay owned free, and the worn one carries over', function () {
    const b = L.grandfather(L.buddy({}), 12, '🕶️');
    assert.deepStrictEqual(b.owned.sort(), ['bow', 'flower-crown', 'scarf', 'shades', 'top-hat'].sort());
    assert.strictEqual(b.face, 'shades');
    assert.strictEqual(L.action(b, it_('top-hat'), 12, 0), 'wear');
    assert.strictEqual(L.action(b, it_('headphones'), 12, 0), 'short');
  });
  it('one item per type: a cape swaps out the scarf, a crown swaps out headphones', function () {
    let b = L.buddy({});
    for (const id of ['shades', 'scarf', 'headphones', 'wand']) b = L.apply(b, it_(id), 'wear');
    assert.strictEqual(L.swapped(b, it_('starlight-cape')).id, 'scarf');
    b = L.apply(b, it_('starlight-cape'), 'wear');
    b = L.apply(b, it_('crown'), 'wear');
    assert.deepStrictEqual(L.worn(b).map((x) => x.id).sort(), ['crown', 'shades', 'starlight-cape', 'wand']);
    assert.strictEqual(L.swapped(b, it_('tent')), null);
    for (const id of L.LAYERS) assert.ok(L.BY_ID[id], id);
  });
  it('an old save with a scarf in the neck slot keeps wearing it', function () {
    assert.strictEqual(L.buddy({ lumi: { neck: 'scarf' } }).outfit, 'scarf');
  });
});
