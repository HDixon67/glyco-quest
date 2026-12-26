'use strict';
/* Glyco Quest alcohol (alcohol.js): what counts as a drink, the bedtime card, and the 24 h after. */
const assert = require('assert');
const A = require('../cgm-hub/alcohol.js');

const MG = 18.0182, MIN = 60000, HOUR = 60 * MIN;
const at = (d, h, m) => new Date(2026, 11, d, h, m || 0).getTime(); // local time
const drink = (t, n, type) => ({ t, raw: { alcohol: { type: type || 'wine', drinks: n } }, carbs: 0, insulin: 0, eventType: 'Note' });

describe('Glyco Quest alcohol (alcohol.js)', function () {
  it('a drink is a note with alcohol drinks above 0; carbs are never added', function () {
    assert.strictEqual(A.drinksOf(drink(0, 2)), 2);
    assert.strictEqual(A.isAlcohol({ t: 0, raw: { notes: 'wine' } }), false);
    assert.strictEqual(A.isAlcohol(drink(0, 0)), false);
    assert.strictEqual(drink(0, 3).carbs, 0);
  });

  it('adds up drinks in a time window', function () {
    const trs = [drink(at(1, 19), 2), drink(at(1, 21), 1, 'beer'), drink(at(2, 19), 4), { t: at(1, 20), carbs: 30, raw: {} }];
    assert.strictEqual(A.drinksIn(trs, at(1, 0), at(1, 23, 59)), 3);
  });

  it('every drink type has an icon and a name; unknown types fall back to "Drink"', function () {
    for (const [k, ic, name] of A.TYPES) assert.ok(k && ic && name);
    assert.strictEqual(A.typeOf('mead')[2], 'Drink');
  });

  describe('bedtime card', function () {
    const trs = [drink(at(10, 19), 2), drink(at(10, 21, 30), 1)];
    it('shows from 8 PM to 6 AM when you drank in the last 12 h, with the total', function () {
      const n = A.nudge(trs, at(10, 23));
      assert.strictEqual(n.drinks, 3);
      assert.strictEqual(n.last, at(10, 21, 30));
      assert.ok(A.nudge(trs, at(11, 2)), 'still there at 2 AM');
      assert.ok(A.nudge(trs, at(10, 20)), 'starts at 8 PM');
    });
    it('not in the daytime', function () {
      assert.strictEqual(A.nudge(trs, at(10, 19, 59)), null);
      assert.strictEqual(A.nudge(trs, at(11, 6)), null);
    });
    it('not if the drinks were more than 12 h ago, or nothing was logged', function () {
      assert.strictEqual(A.nudge([drink(at(10, 9), 2)], at(10, 22)), null);
      assert.strictEqual(A.nudge([], at(10, 22)), null);
    });
    it('drinks logged for later are ignored until their time', function () {
      assert.strictEqual(A.nudge([drink(at(10, 23), 1)], at(10, 22)), null);
    });
    it('"Got it" hides it, but a new drink after that brings it back', function () {
      assert.strictEqual(A.nudge(trs, at(10, 23), at(10, 21, 30)), null);
      const more = trs.concat(drink(at(10, 23, 15), 1));
      assert.strictEqual(A.nudge(more, at(10, 23, 30), at(10, 21, 30)).drinks, 4);
    });
  });

  describe('the 24 h after a drink', function () {
    // every 15 min from 9 PM: 7.0, dips to 3.8 at 3 AM, back to 6
    const t0 = at(10, 21);
    const readings = [];
    for (let i = 0; i <= 24 * 4; i++) {
      const t = t0 + i * 15 * MIN, h = i / 4;
      const v = h < 6 ? 7 - (3.2 * h) / 6 : h < 8 ? 3.8 + (h - 6) : 6;
      readings.push({ t, mg: v * MG });
    }
    it('finds the lowest point, when, and whether it went low', function () {
      const a = A.after(readings, t0, 4 * MG, t0 + 30 * HOUR);
      assert.ok(Math.abs(a.lowest - 3.8 * MG) < 1e-9);
      assert.strictEqual(a.lowestAt, at(11, 3));
      assert.strictEqual(a.hoursToLowest, 6);
      assert.strictEqual(a.wentLow, true);
      assert.ok(Math.abs(a.start - 7 * MG) < 1e-9);
      assert.strictEqual(a.done, true);
    });
    it('only looks 24 h ahead', function () {
      const late = readings.concat({ t: t0 + 25 * HOUR, mg: 2.5 * MG });
      assert.ok(Math.abs(A.after(late, t0, 4 * MG, t0 + 30 * HOUR).lowest - 3.8 * MG) < 1e-9);
    });
    it('before 24 h have passed it says it is still watching', function () {
      const a = A.after(readings, t0, 4 * MG, t0 + 2 * HOUR);
      assert.strictEqual(a.done, false);
      assert.strictEqual(a.wentLow, false);
    });
    it('no readings after: null', function () {
      assert.strictEqual(A.after(readings, t0 + 40 * HOUR, 4 * MG), null);
    });
  });

  describe('phone reminder time', function () {
    it('10 PM on the night you drank', function () {
      assert.strictEqual(A.bedtimeAt(at(10, 19), at(10, 19, 5)), at(10, 22));
    });
    it('1 h after the last drink if that is later than 10 PM', function () {
      assert.strictEqual(A.bedtimeAt(at(10, 21, 40), at(10, 21, 45)), at(10, 22, 40));
      assert.strictEqual(A.bedtimeAt(at(11, 0, 30), at(11, 0, 35)), at(11, 1, 30), 'after midnight');
    });
    it('a drink logged after the fact still gets 10 PM if that is ahead', function () {
      assert.strictEqual(A.bedtimeAt(at(10, 15), at(10, 20)), at(10, 22));
    });
    it('no reminder when that time has passed, or for drinks over 12 h ago', function () {
      assert.strictEqual(A.bedtimeAt(at(10, 19), at(10, 23)), null);
      assert.strictEqual(A.bedtimeAt(at(9, 19), at(10, 21)), null);
    });
    it('no reminder for drinks logged for later than now', function () {
      assert.strictEqual(A.bedtimeAt(at(10, 23), at(10, 20)), null);
    });
  });

  describe('drinks with carbs (one log with Food & Bolus)', function () {
    it('carbs for N cans of a saved drink', function () {
      assert.strictEqual(A.carbsFor({ carbs: 14.5 }, 2), 29);
      assert.strictEqual(A.carbsFor({ carbs: 0 }, 3), 0);
      assert.strictEqual(A.carbsFor(null, 1), 0);
    });
    it('the food line names the drink, with a count when more than one', function () {
      assert.strictEqual(A.foodName('Dillon’s Gin Cocktail', 1), 'Dillon’s Gin Cocktail');
      assert.strictEqual(A.foodName('Dillon’s Gin Cocktail', 2), '2 × Dillon’s Gin Cocktail');
    });
    it('the drink goes on the Food & Bolus log that has its carbs and names it, and nowhere else', function () {
      const p = { type: 'cocktail', drinks: 2, name: 'Dillon’s Gin Cocktail' };
      const meal = { eventType: 'Meal Bolus', carbs: 29, insulin: 2, notes: '2 × Dillon’s Gin Cocktail' };
      assert.strictEqual(A.attach(meal, p), true);
      assert.deepStrictEqual(meal.alcohol, { type: 'cocktail', drinks: 2, name: 'Dillon’s Gin Cocktail' });
      assert.strictEqual(A.drinksOf({ raw: meal }), 2, 'it counts as 2 drinks for the bedtime card and charts');
      const other = { eventType: 'Meal Bolus', carbs: 60, insulin: 6, notes: 'Pasta' };
      assert.strictEqual(A.attach(other, p), false);
      assert.strictEqual(other.alcohol, undefined);
      assert.strictEqual(A.attach({ eventType: 'Correction Bolus', insulin: 1, notes: '2 × Dillon’s Gin Cocktail' }, p), false, 'no carbs, no drink');
    });
    it('My drinks: newest first, one per name, keeps the carbs', function () {
      let l = A.addDrink([], { name: 'Dillon’s Gin Cocktail', type: 'cocktail', carbs: 14.5, serv: '355 ml' });
      l = A.addDrink(l, { name: 'Nutrl', type: 'cider', carbs: 0 });
      l = A.addDrink(l, { name: 'dillon’s gin cocktail', type: 'cocktail', carbs: 15 });
      assert.deepStrictEqual(l.map((d) => [d.name, d.carbs]), [['dillon’s gin cocktail', 15], ['Nutrl', 0]]);
      assert.strictEqual(A.addDrink(l, { name: '  ', carbs: 5 }).length, 2);
      assert.strictEqual(A.addDrink([], { name: 'X', type: 'nonsense', carbs: 1 })[0].type, 'cider');
    });
  });
});
