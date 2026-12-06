'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {parseHTML}=require('linkedom');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const road=require('../road-conditions');
const api=require('../road-weather');
test('state selector covers 50 states and DC with official road links',()=>{
 assert.equal(road.STATES.length,51);
 const codes=new Set(road.STATES.map(s=>s[0]));assert.equal(codes.size,51);
 for(const [code]of road.STATES){const source=road.stateSource(code);assert.ok(source.url.startsWith('https://'));assert.match(source.url,/dot\.gov|511|wyoroad|cotrip|tripcheck|udottraffic|wsdot|ohgo|idrivearkansas|fl511|nebraska/);}
 assert.equal(road.stateSource('WY').url,'https://map.wyoroad.info/511-map/');
 assert.equal(road.stateSource('ZZ'),null);
});
test('weather alert filters do not call weather a road closure',()=>{
 const alerts=[{event:'Winter Storm Warning'},{event:'Flood Warning'},{event:'High Wind Warning'}];
 assert.equal(road.filterAlerts(alerts,'closures').length,3);
 assert.equal(road.filterAlerts(alerts,'winter').length,2);
 assert.equal(road.filterAlerts(alerts,'disaster').length,2);
});
test('road conditions panel is behind a button in the authenticated planner',()=>{
 const index=read('index.html');
 assert.doesNotMatch(index,/road-conditions\.js|roadToolBtn|Road & Weather Conditions/);
 const planner=read('planner.html'),{document}=parseHTML(planner);
 const b=document.getElementById('roadToolBtn'),p=document.getElementById('roadPanel');
 assert.ok(b.closest('nav[aria-label="Dispatch Pro tools"]'));
 assert.equal(b.getAttribute('aria-expanded'),'false');
 assert.equal(b.getAttribute('aria-controls'),'roadPanel');
 assert.equal(p.hasAttribute('hidden'),true);
 assert.ok(p.querySelector('[data-road-conditions]'));
 assert.match(planner,/road-conditions\.js/);
});
test('NWS API validates states and normalizes alerts without treating them as road status',async()=>{
 await assert.rejects(api.getAlerts('ZZ',async()=>({ok:true})),/valid state/);
 let target='';
 const data=await api.getAlerts('WY',async(u)=>{target=u;return {ok:true,json:async()=>({features:[{properties:{event:'Blizzard Warning',severity:'Severe',areaDesc:'I-80 corridor',headline:'Heavy snow',ends:'2026-12-07T12:00:00Z',id:'https://api.weather.gov/alerts/urn:abc'}}]})};});
 assert.equal(target,'https://api.weather.gov/alerts/active?area=WY');
 assert.equal(data.alerts[0].event,'Blizzard Warning');
 assert.equal(Object.hasOwn(data,'roadStatus'),false);
});
