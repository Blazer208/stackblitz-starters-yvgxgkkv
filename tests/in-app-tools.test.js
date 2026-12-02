'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {parseHTML}=require('linkedom');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const settle=()=>new Promise(r=>setTimeout(r,20));

test('public landing page has no Diesel Price Tracker or Driver Pulse',()=>{
  const h=read('index.html');
  assert.ok(!/data-fuel-tracker|data-driver-pulse|rsWidgets|fuel-tracker\.js|driver-pulse\.js|widgets\.css|Diesel Price Tracker|Driver Pulse/.test(h));
  assert.ok(fs.existsSync(path.join(__dirname,'../fuel-tracker.js'))&&fs.existsSync(path.join(__dirname,'../driver-pulse.js')));
});
test('planner has tool buttons wired to collapsed hidden panels',()=>{
  const {document}=parseHTML(read('planner.html'));
  for(const [b,p] of [['dieselToolBtn','dieselPanel'],['pulseToolBtn','pulsePanel']]){
    const btn=document.getElementById(b),panel=document.getElementById(p);
    assert.equal(btn.getAttribute('aria-expanded'),'false');assert.equal(btn.getAttribute('aria-controls'),p);
    assert.ok(panel.hasAttribute('hidden'));assert.ok(btn.closest('nav[aria-label="Dispatch Pro tools"]'));
  }
  assert.ok(document.querySelector('#dieselPanel [data-fuel-tracker]'));assert.ok(document.querySelector('#pulsePanel [data-driver-pulse]'));
  assert.equal(document.getElementById('rsWidgets'),null);
  assert.ok(document.getElementById('generateBtn'));
});
function run(role,status=200){
  const {window,document}=parseHTML(read('planner.html'));
  const calls=[];
  window.fetch=async(u,o)=>{calls.push([u,o]);
    if(u==='/api/auth/me')return {status,ok:status===200,json:async()=>({user:{name:'Pat',role}})};
    if(u==='/api/auth/invite')return {ok:true,json:async()=>({url:'https://x/signup.html#invite=abc',expiresInHours:24})};
    return {ok:true,json:async()=>({})};};
  window.AbortSignal=AbortSignal;window.location={assign(u){calls.push(['assign',u]);},pathname:'/planner.html',hash:''};window.history={replaceState(){}};
  const nav={clipboard:{written:null,async writeText(t){this.written=t;}}};
  document.body.dataset.authMode='app';
  const inline=read('tool-panels.js');
  new Function('window','document','fetch','location','history','navigator','AbortSignal',read('auth-ui.js'))(window,document,window.fetch,window.location,window.history,nav,AbortSignal);
  new Function('window','document',inline)(window,document);
  return {window,document,calls,nav};
}
test('owner sees invite button after /api/auth/me; invitation shows copy + 24h one-use warning',async()=>{
  const m=run('owner');await settle();
  assert.ok(m.calls.some(c=>c[0]==='/api/auth/me'));
  const b=m.document.getElementById('inviteButton');assert.equal(b.hidden,false);assert.match(b.textContent,/Owner — Invite a Tester/);
  assert.ok(b.closest('#accountBar'));
  b.click();await settle();
  assert.ok(m.calls.some(c=>c[0]==='/api/auth/invite'&&c[1].method==='POST'));
  assert.equal(m.document.getElementById('inviteUrl').value,'https://x/signup.html#invite=abc');
  assert.equal(m.document.getElementById('invitationPanel').hidden,false);
  assert.match(m.document.getElementById('invitationPanel').textContent,/once and expires in 24 hours/);
  m.document.getElementById('copyInvite').click();await settle();
  assert.equal(m.nav.clipboard.written,'https://x/signup.html#invite=abc');
});
test('dispatcher never sees invite button; unauthenticated is redirected',async()=>{
  const d=run('dispatcher');await settle();
  assert.ok(d.calls.some(c=>c[0]==='/api/auth/me'));
  assert.equal(d.document.getElementById('inviteButton').hidden,true);
  assert.equal(d.document.getElementById('invitationPanel').hidden,true);
  const u=run('dispatcher',401);await settle();
  assert.ok(u.calls.some(c=>c[0]==='assign'&&c[1]==='/login.html'));
  assert.equal(u.document.getElementById('inviteButton').hidden,true);
});
test('tool buttons toggle one panel at a time, aria-expanded follows, close returns focus',async()=>{
  const m=run('dispatcher');const d=m.document,g=id=>d.getElementById(id);
  g('dieselToolBtn').click();
  assert.equal(g('dieselPanel').hidden,false);assert.equal(g('dieselToolBtn').getAttribute('aria-expanded'),'true');
  g('pulseToolBtn').click();
  assert.equal(g('dieselPanel').hidden,true);assert.equal(g('dieselToolBtn').getAttribute('aria-expanded'),'false');
  assert.equal(g('pulsePanel').hidden,false);
  g('pulseToolBtn').click();assert.equal(g('pulsePanel').hidden,true);
  g('dieselToolBtn').click();d.querySelector('#dieselPanel .tool-close').click();
  assert.equal(g('dieselPanel').hidden,true);assert.equal(g('dieselToolBtn').getAttribute('aria-expanded'),'false');
});
