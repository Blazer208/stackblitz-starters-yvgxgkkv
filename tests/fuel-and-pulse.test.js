'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { parseHTML } = require('linkedom');
const { parseEiaPage, createFuelService } = require('../eia-fuel');
const tracker = require('../fuel-tracker');
const pulse = require('../driver-pulse');
const root = path.join(__dirname, '..');
const fixture = fs.readFileSync(path.join(__dirname, 'fixtures', 'eia-gasdiesel.html'), 'utf8');
const settle = () => new Promise(r => setTimeout(r, 20));

test('EIA parser reads national, regional and published state weekly averages with survey date', () => {
  const d = parseEiaPage(fixture);
  assert.equal(d.diesel.surveyDate, '2026-11-30'); assert.equal(d.diesel.releaseDate, '2026-12-01');
  assert.equal(d.diesel.national.current, 5.474); assert.equal(d.gasoline.national.current, 3.505);
  assert.equal(d.gasoline.states.find(s => s.name === 'Texas').current, 3.007);
  assert.equal(d.diesel.states.map(s => s.name).join(), 'California');
  assert.ok(d.gasoline.states.length < 50 && d.diesel.states.length < 50);
});
test('parser rejects malformed or implausible data instead of inventing values', () => {
  assert.throws(() => parseEiaPage('<html></html>'));
  assert.throws(() => parseEiaPage(fixture.replace('<td>5.474</td>', '<td>0.474</td>')));
  assert.throws(() => parseEiaPage(fixture.replace(/<caption>U\.S\. On-Highway[\s\S]*?<\/caption>/, '')));
});
test('service labels weekly data, caches, serves stale on failure, and refuses very old data', async () => {
  let t = Date.parse('2026-12-02T12:00:00Z'), calls = 0, fail = false;
  const svc = createFuelService({ now: () => t, fetchImpl: async () => { calls++; if (fail) throw new Error('down'); return { ok: true, text: async () => fixture }; } });
  const a = await svc.getPrices(); await svc.getPrices();
  assert.equal(calls, 1); assert.equal(a.status, 'fresh'); assert.equal(a.granularity, 'weekly-survey');
  assert.match(a.source.url, /eia\.gov/); assert.match(a.notice, /not today's pump prices/);
  t += 7 * 3600000; fail = true;
  assert.equal((await svc.getPrices()).status, 'stale');
  t = Date.parse('2026-12-20T12:00:00Z');
  assert.equal((await svc.getPrices()).status, 'stale');
  t = Date.parse('2027-02-01T00:00:00Z');
  await assert.rejects(svc.getPrices());
  await assert.rejects(createFuelService({ fetchImpl: async () => ({ ok: false, status: 500 }) }).getPrices());
});
test('fuel cost estimate is arithmetic on labeled inputs only', () => {
  const e = tracker.estimateCost({ miles: 1300, mpg: 6.5, pricePerGallon: 5 });
  assert.equal(e.gallons, 200); assert.equal(e.cost, 1000);
  assert.equal(tracker.estimateCost({ miles: 0, mpg: 6.5, pricePerGallon: 5 }), null);
  assert.equal(tracker.estimateCost({ miles: 100, mpg: 1, pricePerGallon: 5 }), null);
});
test('route summary never invents per-stop prices, uses state or region averages as context', () => {
  const data = parseEiaPage(fixture);
  const sum = tracker.routeSummary({ stops: [
    { kind: 'break', name: 'Pilot Travel Center #1092', address: '1 Main St, Cedar Rapids, IA 52404' },
    { kind: 'rest', name: "Love's #625", brand: "Love's", address: 'Sidney, NE 69162' },
    { kind: 'break', name: 'Flying J #764', address: '9 Road, Rock Springs, WY 82901' },
    { kind: 'pickup', name: 'Shipper', address: 'x, WI 53212' }] }, data);
  assert.equal(sum.rows.length, 3); assert.equal(sum.canCompareStops, false);
  assert.ok(sum.rows.every(r => r.verifiedPrice === null));
  assert.deepEqual(sum.rows.map(r => r.operator), ['pilot', 'loves', 'flyingj']);
  assert.equal(sum.rows[0].average.scope, 'region'); assert.match(sum.rows[0].average.name, /Midwest/);
  assert.equal(tracker.averageFor(data, 'gasoline', 'TX').scope, 'state');
  assert.equal(tracker.averageFor(data, 'diesel', 'CA').price, 7.184);
  assert.equal(tracker.averageFor(data, 'diesel', null), null);
});
function mount(html, route) {
  const { window } = parseHTML(html);
  window.localStorage = { s: new Map(), getItem(k) { return this.s.get(k) || null; }, setItem(k, v) { this.s.set(k, v); }, removeItem(k) { this.s.delete(k); } };
  const calls = []; window.fetch = async (u, o) => { calls.push([u, o]); return { ok: true, json: async () => ({ ...parseEiaPage(fixture), status: 'fresh', checkedAt: '2026-12-02T12:00:00Z', source: { url: 'https://www.eia.gov/petroleum/gasdiesel/' } }) }; };
  window.CustomEvent = window.CustomEvent || class { constructor(t, i) { this.type = t; this.detail = i.detail; } };
  if (route) window.routeStridePlan = route;
  return { window, calls };
}
test('Nationwide tab shows weekly labels and source; route tab shows price-not-available with official links', async () => {
  const m = mount('<html><body><div data-fuel-tracker></div></body></html>');
  tracker.start(m.window); await settle();
  let text = m.window.document.body.textContent;
  assert.match(text, /WEEKLY survey, survey date November 30, 2026/); assert.match(text, /\$5\.474/); assert.match(text, /Texas \(state\)/);
  assert.match(text, /not available here, not zero/);
  assert.ok(m.window.document.querySelector('a[href="https://www.eia.gov/petroleum/gasdiesel/"]'));
  for (const b of ['Pilot', 'Flying J', "Love's", 'TA', 'Petro']) assert.ok(text.includes(b));
  m.window.dispatchEvent(Object.assign(new m.window.Event('routestride:plan'), { detail: { totalMiles: 1300, stops: [{ kind: 'break', name: 'Pilot #1', address: 'A, Cedar Rapids, IA 52404' }] } }));
  await settle(); text = m.window.document.body.textContent;
  assert.match(text, /price not available — check operator/); assert.match(text, /Not this stop's price/);
  assert.match(text, /1300 mi ÷ 6\.5 MPG = 200 gal/); assert.match(text, /does not rank or recommend/);
  assert.ok(m.window.document.querySelector('a[href="https://www.pilotflyingj.com/"]'));
  assert.ok(!/cheapest|save \$|today's price/i.test(text));
});
test('tracker shows a clear unavailable state when the proxy fails', async () => {
  const m = mount('<html><body><div data-fuel-tracker></div></body></html>'); m.window.fetch = async () => ({ ok: false });
  tracker.start(m.window); await settle();
  assert.match(m.window.document.body.textContent, /temporarily unavailable/);
});
test('Driver Pulse is optional, private (no network, no storage of answers), skippable, and respects HOS', () => {
  const m = mount('<html><body><div data-driver-pulse></div></body></html>'); let fetched = 0; m.window.fetch = () => { fetched++; };
  pulse.start(m.window);
  const doc = m.window.document;
  assert.equal(doc.querySelectorAll('input[type=radio]').length, 12); assert.equal(doc.querySelectorAll('fieldset legend').length, 4);
  assert.match(doc.body.textContent, /not sent or saved anywhere/);
  doc.querySelector('input[name=pulse-fatigue][value="A lot"]').dispatchEvent(new m.window.Event('change'));
  [...doc.querySelectorAll('button')].find(b => b.textContent === 'Show suggestions').click();
  assert.match(doc.body.textContent, /nap/); assert.match(doc.body.textContent, /never suggests driving past/);
  assert.equal(fetched, 0); assert.equal(m.window.localStorage.s.size, 0);
  [...doc.querySelectorAll('button')].find(b => b.textContent === 'Done').click();
  [...doc.querySelectorAll('button')].find(b => b.textContent === 'Skip').click();
  assert.match(doc.body.textContent, /hidden/); assert.equal(m.window.localStorage.s.get('rs-driver-pulse-hidden'), '1');
  assert.ok(![...m.window.localStorage.s.values()].some(v => /fatigue|A lot/i.test(v)));
});
test('guidance is nonjudgmental and never urges exceeding hours of service', () => {
  for (const f of ['None', 'Some', 'A lot']) for (const e of ['Low', 'OK', 'High']) {
    const g = pulse.guidance({ fatigue: f, energy: e, focus: 'Low', stress: 'High' });
    assert.ok(g.tips.length && /hours-of-service/.test(g.note));
    assert.ok(!/push through|keep driving|exceed|you should be ashamed/i.test(g.tips.join(' ')));
  }
});
test('no lottery references remain in shipped pages, scripts or messages', () => {
  const files = fs.readdirSync(root).filter(f => /\.(html|js|css|json|md|yml)$/.test(f) && f !== 'package-lock.json');
  for (const f of files.concat(['.github/workflows/test.yml'])) assert.doesNotMatch(fs.readFileSync(path.join(root, f), 'utf8'), /lottery|powerball|mega millions/i, f);
  assert.ok(!fs.existsSync(path.join(root, 'lottery.js')));
});
