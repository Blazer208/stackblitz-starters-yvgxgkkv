'use strict';
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && root.document) api.start(root);
})(typeof window === 'object' ? window : null, function () {
  const GROUPS = [
    { id: 'energy', label: 'Energy', options: ['Low', 'OK', 'High'] },
    { id: 'focus', label: 'Focus', options: ['Low', 'OK', 'High'] },
    { id: 'fatigue', label: 'Fatigue', options: ['None', 'Some', 'A lot'] },
    { id: 'stress', label: 'Stress', options: ['Low', 'Some', 'High'] }
  ];
  const HOS = 'Your hours-of-service limits stay the same: this never suggests driving past them.';
  // Pure: answers -> supportive, driver-controlled suggestions. Nothing is sent anywhere.
  function guidance(a) {
    const tips = [];
    if (a.fatigue === 'A lot' || (a.fatigue === 'Some' && a.energy === 'Low')) tips.push('Tired is a safety signal, not a failing. When you can do it safely, pull into legal parking for a 20–30 minute nap, then walk and drink water before rolling again. If you feel drowsy now, stop at the next safe place rather than waiting for the planned stop.');
    else if (a.fatigue === 'Some') tips.push('A little fatigue is normal. You might use your next planned break to stretch and have water.');
    if (a.focus === 'Low') tips.push('If focus is low, consider a short break soon, fresh air, and some cab quiet.');
    if (a.stress === 'High') tips.push('High stress: a few slow breaths at your next stop can help. Calling someone you trust is fine too.');
    if (a.energy === 'Low' && a.fatigue !== 'A lot') tips.push('Low energy: a snack with protein and a short walk tend to help more than another coffee.');
    if (!tips.length) tips.push('Sounds steady. Keep up your usual breaks and water.');
    return { tips, note: HOS + ' You decide when to stop. This is general wellness information, not medical advice.' };
  }
  function start(win) {
    const doc = win.document;
    const roots = Array.from(doc.querySelectorAll('[data-driver-pulse]'));
    if (!roots.length) return;
    const KEY = 'rs-driver-pulse-hidden';
    let hidden = false;
    try { hidden = win.localStorage.getItem(KEY) === '1'; } catch (e) { /* storage unavailable */ }
    const answers = {};
    const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    function render(result) {
      for (const r of roots) {
        r.textContent = '';
        const sec = el('section', 'rs-card'); sec.setAttribute('aria-labelledby', 'rsPulseTitle');
        const h = el('h2', null, 'Driver Pulse'); h.id = 'rsPulseTitle'; sec.append(h);
        if (hidden) {
          sec.append(el('p', 'rs-small', 'Driver Pulse is hidden.'));
          const b = el('button', 'rs-btn', 'Show Driver Pulse'); b.type = 'button'; b.addEventListener('click', () => { hidden = false; try { win.localStorage.removeItem(KEY); } catch (e) {} render(); }); sec.append(b);
          r.append(sec); continue;
        }
        sec.append(el('p', 'rs-small', 'Optional 10-second check-in. Private: your answers stay on this device, are not sent or saved anywhere, and nothing in your trip depends on them.'));
        if (result) {
          const ul = el('ul', 'rs-list'); result.tips.forEach(t => ul.append(el('li', null, t)));
          const live = el('div'); live.setAttribute('role', 'status'); live.append(ul, el('p', 'rs-small', result.note)); sec.append(live);
          const again = el('button', 'rs-btn', 'Done'); again.type = 'button'; again.addEventListener('click', () => { for (const k in answers) delete answers[k]; render(); }); sec.append(again);
        } else {
          for (const g of GROUPS) {
            const fs = el('fieldset', 'rs-fs'); fs.append(el('legend', null, g.label));
            g.options.forEach(o => {
              const lab = el('label', 'rs-opt'); const i = el('input'); i.type = 'radio'; i.name = 'pulse-' + g.id; i.value = o;
              i.addEventListener('change', () => { answers[g.id] = o; });
              lab.append(i, ' ', o); fs.append(lab);
            });
            sec.append(fs);
          }
          const go = el('button', 'rs-btn rs-on', 'Show suggestions'); go.type = 'button'; go.addEventListener('click', () => render(guidance(answers)));
          const skip = el('button', 'rs-btn', 'Skip'); skip.type = 'button'; skip.addEventListener('click', () => { for (const k in answers) delete answers[k]; hidden = true; try { win.localStorage.setItem(KEY, '1'); } catch (e) {} render(); });
          const row = el('div', 'rs-tabs'); row.append(go, skip); sec.append(row);
        }
        r.append(sec);
      }
    }
    render();
  }
  return { start, guidance, GROUPS, HOS };
});
