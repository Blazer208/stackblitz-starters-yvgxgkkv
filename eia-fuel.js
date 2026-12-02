'use strict';

// Weekly U.S. Energy Information Administration (EIA) retail price survey.
// Source page is public government data: https://www.eia.gov/petroleum/gasdiesel/
// EIA publishes national, regional (PADD) and only a handful of state averages.
// Prices are weekly survey averages (Monday), NOT today's pump price and NOT per-stop prices.
const SOURCE_URL = 'https://www.eia.gov/petroleum/gasdiesel/';
const STATES = new Set(['Alabama','Alaska','Arizona','Arkansas','California','Colorado','Connecticut','Delaware','Florida','Georgia','Hawaii','Idaho','Illinois','Indiana','Iowa','Kansas','Kentucky','Louisiana','Maine','Maryland','Massachusetts','Michigan','Minnesota','Mississippi','Missouri','Montana','Nebraska','Nevada','New Hampshire','New Jersey','New Mexico','New York','North Carolina','North Dakota','Ohio','Oklahoma','Oregon','Pennsylvania','Rhode Island','South Carolina','South Dakota','Tennessee','Texas','Utah','Vermont','Virginia','Washington','West Virginia','Wisconsin','Wyoming']);
const strip = s => String(s).replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

function isoFromShort(value) {
  const m = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(value);
  if (!m) throw new Error('Invalid survey date');
  const d = new Date(Date.UTC(2000 + +m[3], +m[1] - 1, +m[2]));
  if (d.getUTCMonth() !== +m[1] - 1 || d.getUTCDate() !== +m[2]) throw new Error('Invalid survey date');
  return d.toISOString().slice(0, 10);
}
function isoFromLong(value) {
  const m = /^([A-Za-z]+) (\d{1,2}), (\d{4})$/.exec(value || '');
  const mi = m ? MONTHS.indexOf(m[1]) : -1;
  if (mi < 0) throw new Error('Invalid release date');
  return new Date(Date.UTC(+m[3], mi, +m[2])).toISOString().slice(0, 10);
}
function price(text) {
  const v = Number(text);
  if (!/^\d\.\d{3}$/.test(text) || !Number.isFinite(v) || v < 1 || v > 12) throw new Error('Implausible price');
  return v;
}

function parseTable(tableHtml) {
  const rows = tableHtml.match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
  let dates = null; const out = { national: null, regions: [], states: [] };
  for (const row of rows) {
    const ths = (row.match(/<th\b[^>]*>[\s\S]*?<\/th>/gi) || []).map(strip).filter(Boolean);
    if (ths.length >= 3 && ths.every(t => /^\d{2}\/\d{2}\/\d{2}$|year ago|week ago/.test(t) || t === 'Change from')) {
      const d = ths.filter(t => /^\d{2}\/\d{2}\/\d{2}$/.test(t)); if (d.length === 3) dates = d.map(isoFromShort);
      continue;
    }
    const tds = (row.match(/<td\b[^>]*>[\s\S]*?<\/td>/gi) || []).map(strip);
    if (tds.length < 4 || !/^\d\.\d{3}$/.test(tds[3])) continue;
    const name = tds[0];
    const entry = { name, twoWeeksAgo: price(tds[1]), weekAgo: price(tds[2]), current: price(tds[3]) };
    if (name === 'U.S.') out.national = entry;
    else if (/PADD|less California/.test(name)) out.regions.push(entry);
    else if (STATES.has(name)) out.states.push(entry);
  }
  if (!dates || dates.some((d, i) => i && d <= dates[i - 1])) throw new Error('Survey dates missing');
  return { ...out, surveyDate: dates[2] };
}

function parseEiaPage(html) {
  if (typeof html !== 'string' || html.length < 2000 || html.length > 2000000) throw new Error('Invalid EIA response');
  const releases = [...html.matchAll(/(Gasoline|Diesel Fuel) Release Date:<\/span>\s*<span class="date">([^<]+)</g)];
  const rel = n => { const m = releases.find(r => r[1] === n); return m ? isoFromLong(m[2].trim()) : null; };
  const tables = html.match(/<table\b[\s\S]*?<\/table>/gi) || [];
  const gasoline = [], diesel = [];
  let current = null;
  for (const t of tables) {
    const cap = /<caption>([\s\S]*?)<\/caption>/i.exec(t);
    if (cap) { const c = strip(cap[1]); if (/Regular Gasoline/i.test(c)) current = gasoline; else if (/On-Highway Diesel/i.test(c)) current = diesel; else if (!/^States?$/i.test(c)) current = null; }
    if (current) current.push(parseTable(t));
  }
  if (!gasoline.length || !diesel.length) throw new Error('EIA tables not found');
  const merge = list => {
    const first = list[0];
    if (!first.national) throw new Error('National price missing');
    const states = list.flatMap(x => x.states), regions = list.flatMap(x => x.regions);
    if (list.some(x => x.surveyDate !== first.surveyDate)) throw new Error('Mismatched survey dates');
    return { surveyDate: first.surveyDate, national: first.national, regions, states };
  };
  const g = merge(gasoline), d = merge(diesel);
  return {
    gasoline: { ...g, product: 'Regular gasoline, all formulations, retail, all taxes included', releaseDate: rel('Gasoline') },
    diesel: { ...d, product: 'On-highway diesel, retail, all taxes included', releaseDate: rel('Diesel Fuel') }
  };
}

function createFuelService({ fetchImpl = (...a) => fetch(...a), now = () => Date.now(), ttlMs = 6 * 3600000, maxStaleDays = 21 } = {}) {
  let cache = null, inflight = null;
  async function refresh() {
    const res = await fetchImpl(SOURCE_URL, { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'RouteStride/1.0 (weekly fuel price averages)', Accept: 'text/html' } });
    if (!res.ok) throw new Error('EIA HTTP ' + res.status);
    const parsed = parseEiaPage(await res.text());
    cache = { at: now(), parsed };
    return cache;
  }
  function shape(entry, refreshedOk) {
    const ageDays = (now() - Date.parse(entry.parsed.diesel.surveyDate + 'T00:00:00Z')) / 86400000;
    if (ageDays > maxStaleDays) throw new Error('Data too old');
    return {
      status: refreshedOk && ageDays <= 10 ? 'fresh' : 'stale',
      granularity: 'weekly-survey',
      source: { name: 'U.S. Energy Information Administration (EIA) Gasoline and Diesel Fuel Update', url: SOURCE_URL, methodologyUrl: 'https://www.eia.gov/petroleum/gasdiesel/diesel_proc-methods.php' },
      checkedAt: new Date(entry.at).toISOString(),
      ...entry.parsed,
      notice: 'Weekly survey averages published by EIA for the survey date shown. They are not today\'s pump prices and not prices at any specific stop. EIA publishes national and regional averages and only some states; other states are not available here.'
    };
  }
  return {
    async getPrices() {
      if (cache && now() - cache.at < ttlMs) return shape(cache, true);
      try {
        inflight = inflight || refresh().finally(() => { inflight = null; });
        return shape(await inflight, true);
      } catch (e) {
        if (cache) return shape(cache, false);
        throw e;
      }
    }
  };
}

module.exports = { createFuelService, parseEiaPage, SOURCE_URL };
