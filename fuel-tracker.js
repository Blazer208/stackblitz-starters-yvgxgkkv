'use strict';
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && root.document) api.start(root);
})(typeof window === 'object' ? window : null, function () {
  const API = '/api/fuel-prices';
  const EIA_URL = 'https://www.eia.gov/petroleum/gasdiesel/';
  const OPERATORS = [
    { id: 'pilot', label: 'Pilot', url: 'https://www.pilotflyingj.com/' },
    { id: 'flyingj', label: 'Flying J', url: 'https://www.pilotflyingj.com/' },
    { id: 'loves', label: "Love's", url: 'https://www.loves.com/' },
    { id: 'ta', label: 'TA', url: 'https://www.ta-petro.com/' },
    { id: 'petro', label: 'Petro', url: 'https://www.ta-petro.com/' }
  ];
  const ABBR = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
  // EIA PADD sub-region (name as published on the EIA page) for each state.
  const REGION = {};
  const put = (name, states) => states.split(',').forEach(s => { REGION[s] = name; });
  put('New England (PADD1A)', 'CT,ME,MA,NH,RI,VT');
  put('Central Atlantic (PADD1B)', 'DE,MD,NJ,NY,PA');
  put('Lower Atlantic (PADD1C)', 'FL,GA,NC,SC,VA,WV');
  put('Midwest (PADD2)', 'IL,IN,IA,KS,KY,MI,MN,MO,NE,ND,OH,OK,SD,TN,WI');
  put('Gulf Coast (PADD3)', 'AL,AR,LA,MS,NM,TX');
  put('Rocky Mountain (PADD4)', 'CO,ID,MT,UT,WY');
  put('West Coast (PADD5)', 'AK,AZ,CA,HI,NV,OR,WA');
  const DEFAULT_MPG = 6.5;

  function stateFromAddress(address) {
    const m = /,\s*([A-Z]{2})\s+\d{5}(?:-\d{4})?\s*$/.exec(String(address || '').trim()) || /,\s*([A-Z]{2})\s*$/.exec(String(address || '').trim());
    return m && ABBR[m[1]] ? m[1] : null;
  }
  function operatorOf(text) {
    const t = String(text || '');
    if (/flying\s*j/i.test(t)) return 'flyingj';
    if (/pilot/i.test(t)) return 'pilot';
    if (/love'?s/i.test(t)) return 'loves';
    if (/petro\b/i.test(t)) return 'petro';
    if (/\bTA\b|travelcenters/i.test(t)) return 'ta';
    return null;
  }
  const operator = id => OPERATORS.find(o => o.id === id);

  // Averages for a state: the state's own EIA figure if EIA publishes it, else its EIA region.
  function averageFor(data, product, abbr) {
    const set = data && data[product]; if (!set || !abbr) return null;
    const own = set.states.find(s => s.name === ABBR[abbr]);
    if (own) return { scope: 'state', name: own.name, price: own.current };
    if (product === 'diesel' && abbr === 'CA') return null;
    const regionName = REGION[abbr];
    const regional = set.regions.find(r => r.name === regionName);
    if (regional) return { scope: 'region', name: regional.name, price: regional.current };
    return null;
  }
  function estimateCost({ miles, mpg, pricePerGallon }) {
    const m = Number(miles), e = Number(mpg), p = Number(pricePerGallon);
    if (!(m > 0) || !(e >= 3 && e <= 15) || !(p > 0)) return null;
    const gallons = m / e;
    return { gallons, cost: gallons * p, miles: m, mpg: e, pricePerGallon: p };
  }
  function routeSummary(plan, data) {
    const stops = (plan && plan.stops || []).filter(s => s && (s.kind === 'break' || s.kind === 'rest' || s.kind === 'fuel'));
    const rows = stops.map(s => {
      const abbr = stateFromAddress(s.address);
      const op = operatorOf((s.brand || '') + ' ' + (s.name || ''));
      return { name: s.name || 'Stop', address: s.address || '', state: abbr, operator: op, average: averageFor(data, 'diesel', abbr),
        // Verified per-stop pump prices are not available from any source this app uses.
        verifiedPrice: null, officialUrl: op ? operator(op).url : null };
    });
    const states = [...new Set(rows.map(r => r.state).filter(Boolean))];
    return { rows, states, canCompareStops: false };
  }
  const fmt = n => '$' + n.toFixed(3);
  const dateLabel = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

  function start(win) {
    const doc = win.document;
    const roots = Array.from(doc.querySelectorAll('[data-fuel-tracker]'));
    if (!roots.length) return;
    let data = null, error = null, plan = win.routeStridePlan || null, tab = plan ? 'route' : 'nationwide';
    let mpg = DEFAULT_MPG;
    const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const link = (href, text) => { const a = el('a', null, text); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };

    function sourceBlock() {
      const p = el('p', 'rs-small');
      if (!data) return p;
      p.append('Source: ', link(data.source.url, 'U.S. EIA Gasoline and Diesel Fuel Update'),
        ' — WEEKLY survey, survey date ' + dateLabel(data.diesel.surveyDate) + ' (released ' + (data.diesel.releaseDate ? dateLabel(data.diesel.releaseDate) : 'date unavailable') + '). Checked by Route Stride ' + new Date(data.checkedAt).toLocaleString('en-US') + '.');
      if (data.status === 'stale') p.append(el('strong', null, ' Data may be out of date: EIA could not be reached or the survey is more than 10 days old.'));
      return p;
    }
    function nationwidePanel() {
      const box = el('div');
      const t = el('table', 'rs-table');
      t.append(el('caption', null, 'EIA weekly average retail price, dollars per gallon, all taxes included'));
      const head = el('tr'); ['Area', 'Diesel (on-highway)', 'Regular gasoline'].forEach(h => { const th = el('th', null, h); th.scope = 'col'; head.append(th); }); t.append(head);
      const row = (label, d, g) => { const tr = el('tr'); const th = el('th', null, label); th.scope = 'row'; tr.append(th, el('td', null, d ? fmt(d.current) : 'Not available'), el('td', null, g ? fmt(g.current) : 'Not available')); t.append(tr); };
      row('U.S. national', data.diesel.national, data.gasoline.national);
      for (const r of data.diesel.regions) row(r.name, r, data.gasoline.regions.find(x => x.name === r.name));
      const stateNames = [...new Set([...data.diesel.states, ...data.gasoline.states].map(s => s.name))];
      for (const n of stateNames) row(n + ' (state)', data.diesel.states.find(s => s.name === n), data.gasoline.states.find(s => s.name === n));
      box.append(t, el('p', 'rs-small', 'EIA publishes only national, regional and a few state averages. Any state not listed is not available here, not zero: check the operator or EIA.'));
      return box;
    }
    function routePanel() {
      const box = el('div');
      if (!plan || !plan.stops || !plan.stops.length) {
        box.append(el('p', null, 'No planned route yet. Plan a trip in the Trip Planner (sign in required) and route-specific fuel information appears here. The Nationwide tab has the current averages.'));
        return box;
      }
      const sum = routeSummary(plan, data);
      const list = el('ul', 'rs-list');
      for (const r of sum.rows) {
        const li = el('li');
        li.append(el('strong', null, r.name), el('div', 'rs-small', r.address));
        li.append(el('div', null, 'Pump price: price not available — check operator.'));
        if (r.officialUrl) li.append(' ', link(r.officialUrl, 'Official ' + operator(r.operator).label + ' site'));
        if (r.average) li.append(el('div', 'rs-small', 'Context only — EIA weekly diesel average for ' + r.average.name + (r.average.scope === 'region' ? ' (region; EIA does not publish this state)' : '') + ': ' + fmt(r.average.price) + '. Not this stop\'s price.'));
        else li.append(el('div', 'rs-small', 'No EIA average is published for this stop\'s location.'));
        list.append(li);
      }
      box.append(el('h3', null, 'Fuel stops on your route'), list,
        el('p', 'rs-small', 'No verified current per-stop prices are available, so Route Stride does not rank or recommend stops by price and shows no savings.'));
      // Cost estimate
      const miles = Number(plan.totalMiles);
      if (miles > 0) {
        const national = data.diesel.national.current;
        const out = el('p', 'rs-estimate'); out.setAttribute('aria-live', 'polite');
        const label = el('label', null, 'Truck MPG (assumption) '); const inp = el('input'); inp.type = 'number'; inp.min = '3'; inp.max = '15'; inp.step = '0.1'; inp.value = String(mpg); label.append(inp);
        const draw = () => { const e = estimateCost({ miles, mpg, pricePerGallon: national }); out.textContent = e ? 'Estimated fuel cost: about $' + e.cost.toFixed(0) + ' = ' + miles.toFixed(0) + ' mi ÷ ' + e.mpg + ' MPG = ' + e.gallons.toFixed(0) + ' gal × ' + fmt(national) + ' (EIA U.S. weekly diesel average, survey ' + dateLabel(data.diesel.surveyDate) + '). Planning estimate only; actual pump prices, discounts and fuel cards differ.' : 'Enter an MPG between 3 and 15 for an estimate.'; };
        inp.addEventListener('input', () => { mpg = Number(inp.value); draw(); });
        draw(); box.append(label, out);
      }
      return box;
    }
    function render() {
      for (const r of roots) {
        r.textContent = '';
        const sec = el('section', 'rs-card'); sec.setAttribute('aria-labelledby', 'rsFuelTitle');
        const h = el('h2', null, 'Diesel Price Tracker'); h.id = 'rsFuelTitle'; sec.append(h);
        const tabs = el('div', 'rs-tabs'); tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', 'Price view');
        for (const [id, text] of [['route', 'Your route'], ['nationwide', 'Nationwide']]) {
          const b = el('button', 'rs-btn' + (tab === id ? ' rs-on' : ''), text); b.type = 'button'; b.setAttribute('aria-pressed', String(tab === id));
          b.addEventListener('click', () => { tab = id; render(); }); tabs.append(b);
        }
        sec.append(tabs);
        if (error) {
          sec.append(el('p', null, 'Price averages are temporarily unavailable. Check '), link(EIA_URL, 'EIA directly'));
          if (tab === 'route' && plan) sec.append(routeOperatorLinks());
        } else if (!data) sec.append(el('p', null, 'Loading EIA weekly averages…'));
        else { sec.append(tab === 'route' ? routePanel() : nationwidePanel(), sourceBlock()); }
        sec.append(operatorLinks());
        r.append(sec);
      }
    }
    function operatorLinks() {
      const p = el('p', 'rs-small'); p.append('Check prices with the operator: ');
      OPERATORS.forEach((o, i) => { if (i) p.append(' · '); p.append(link(o.url, o.label)); });
      return p;
    }
    function routeOperatorLinks() { return operatorLinks(); }
    win.addEventListener('routestride:plan', e => { plan = e.detail; tab = 'route'; render(); });
    render();
    win.fetch(API, { headers: { Accept: 'application/json' } }).then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)))
      .then(j => { data = j; render(); }).catch(() => { error = true; render(); });
  }
  return { start, stateFromAddress, operatorOf, averageFor, estimateCost, routeSummary, REGION, OPERATORS, DEFAULT_MPG };
});
