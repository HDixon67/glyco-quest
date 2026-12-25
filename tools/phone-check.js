#!/usr/bin/env node
/* Glyco Quest phone check: opens the app at phone size against a FAKE Nightscout, runs an optional
 * step, prints what's on screen and any page errors, and saves a screenshot.
 *
 *   node tools/phone-check.js --scenario low --out /tmp/shot.png
 *   node tools/phone-check.js --scenario normal --eval "window.CGMHubLowTreat.recheckSheet()" --show ".hs-recheck"
 *   node tools/phone-check.js --scenario down --native Recheck,Timer
 *
 * Options
 *   --scenario  low | normal | high | rising | falling | down | empty   (default normal)
 *   --treatments <file.json>  Nightscout-style treatments to serve (created_at, eventType, insulin, carbs...)
 *   --settings  <file.json>   extra settings merged over the defaults (meds, basalUnits, ...)
 *   --eval "<js>"             run in the page after it loads (await allowed)
 *   --show "<css>"            print the text of this element after --eval
 *   --native A,B              pretend to be the Android app with these plugins (calls are logged, not run)
 *   --out <file.png>          screenshot path (default: phone-check.png in the current folder)
 *   --wait <ms>               extra wait after --eval (default 600)
 * Needs Playwright (require('playwright')) and a Chromium it can launch. No real data is touched:
 * every Nightscout request goes to a made-up address that this script answers itself.
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) args[a.slice(2)] = process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[++i] : true;
}
const ROOT = path.join(__dirname, '..', 'cgm-hub');
const NS = 'https://fake-ns.example';
const scenario = args.scenario || 'normal';
const readJson = (f) => (f ? JSON.parse(fs.readFileSync(f, 'utf8')) : null);

// glucose (mg/dL) for a reading `m` minutes ago, per scenario
const CURVES = {
  normal: () => 110, low: () => 63, high: () => 245, empty: null, down: null,
  rising: (m) => Math.max(70, 180 - m * 0.8), falling: (m) => Math.min(200, 90 + m * 0.8),
};
const DIRS = { rising: 'FortyFiveUp', falling: 'FortyFiveDown' };

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [], posted = [];
  page.on('pageerror', (e) => errors.push(e.message));

  const treatments = readJson(args.treatments) || [];
  await page.route(NS + '/**', (route) => {
    const req = route.request(), u = req.url(), now = Date.now();
    if (scenario === 'down') return route.fulfill({ status: 503, body: 'no healthy upstream' });
    if (req.method() !== 'GET') { try { posted.push(JSON.parse(req.postData() || 'null')); } catch (e) { /* ignore */ } return route.fulfill({ json: [{}] }); }
    if (/entries/.test(u)) {
      const f = CURVES[scenario], list = [];
      if (f) for (let m = 0; m <= 6 * 60; m += 5) list.push({ date: now - m * 60e3, sgv: Math.round(f(m)), direction: DIRS[scenario] || 'Flat' });
      return route.fulfill({ json: list });
    }
    if (/treatments/.test(u)) {
      const et = /find\[eventType\]=([^&]+)/.exec(decodeURIComponent(u));
      return route.fulfill({ json: et ? treatments.filter((t) => t.eventType === decodeURIComponent(et[1].replace(/\+/g, ' '))) : treatments });
    }
    return route.fulfill({ json: {} });
  });

  const settings = Object.assign({
    url: NS, token: 'x', units: 'mmol', round: 0.5, low: 4, high: 10, confirmed: true, dia: 4,
    sched: { ratio: [{ t: '00:00', v: 10 }], isf: [{ t: '00:00', v: 2 }], target: [{ t: '00:00', v: 6 }] },
  }, readJson(args.settings) || {});
  const native = typeof args.native === 'string' ? args.native.split(',').map((s) => s.trim()).filter(Boolean) : [];
  await page.addInitScript(([s, plugins]) => {
    localStorage.setItem('cgmhub.settings.v1', JSON.stringify(s));
    if (plugins.length) {
      window.__nativeCalls = [];
      const P = {};
      for (const name of plugins) P[name] = new Proxy({}, { get: (_, fn) => async (o) => { window.__nativeCalls.push([name, fn, o]); return {}; } });
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: P };
    }
  }, [settings, native]);

  await page.goto(`http://127.0.0.1:${port}/index.html`);
  await page.waitForTimeout(4000);
  let evalResult;
  if (args.eval) {
    try { evalResult = await page.evaluate(`(async () => { return (${args.eval}); })()`); } catch (e) { errors.push('eval: ' + e.message); }
    await page.waitForTimeout(Number(args.wait) || 600);
  }
  const out = {
    scenario,
    bgNow: await page.evaluate(() => (document.querySelector('#bg-now') || {}).textContent || null),
    eval: evalResult === undefined ? undefined : evalResult,
    show: args.show ? await page.evaluate((sel) => { const e = document.querySelector(sel); return e ? e.innerText.replace(/\n+/g, ' | ') : '(not found)'; }, args.show) : undefined,
    nativeCalls: native.length ? await page.evaluate(() => window.__nativeCalls) : undefined,
    posted: posted.length ? posted : undefined,
    errors,
  };
  const shot = typeof args.out === 'string' ? args.out : 'phone-check.png';
  await page.screenshot({ path: shot });
  console.log(JSON.stringify(out, null, 2));
  console.log('screenshot: ' + path.resolve(shot));
  await browser.close();
  server.close();
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error(e); server.close(); process.exit(2); });
