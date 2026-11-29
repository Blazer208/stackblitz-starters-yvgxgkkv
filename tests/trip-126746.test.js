const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const policy=require('../stop-policy');
const html=fs.readFileSync(path.join(__dirname,'../planner.html'),'utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
const NOTES='US-20 / ID-87 / MT-87 / US-287 / MT-84 / US-191 / I-90 / I-94 / I-694 / I-94 / I-41 / WI-100';
const PICKUP={lat:43.4416,lng:-112.0900},DELIVERY={lat:42.9114,lng:-87.9200};
const geo={'3916 W 65th S, Idaho Falls, ID 83402':PICKUP,'9950 S Reinhart Dr, Oak Creek, WI 53154':DELIVERY};
const miles=(a,b)=>Math.hypot((b.lat-a.lat)*69,(b.lng-a.lng)*69*Math.cos((a.lat+b.lat)*Math.PI/360));
function harness(notes=NOTES){
 const values={yard:'3916 W 65th S, Idaho Falls, ID 83402',pickup:'3916 W 65th S, Idaho Falls, ID 83402',delivery:'9950 S Reinhart Dr, Oak Creek, WI 53154',trip:'126746',driver:'T',truck:'237',trailer:'5203',commodity:'Potatoes',weight:'42,000 lb',maxHours:'9',avgSpeed:'55',network:'Pilot / Flying J only',notes,departureTime:'2026-08-16T06:00',deliveryTime:'2026-08-25T09:00',overallFeet:'75',widthInches:'102',heightInches:'162',grossWeight:'80000',trailerFeet:'53'};
 const el={};for(const [id,value] of Object.entries(values))el[id]={value,handlers:{},dataset:{},addEventListener(){}};
 for(const id of ['status','generated','plan','verificationHost','verifiedNavigation','generateBtn','printReport'])el[id]={innerHTML:'',textContent:'',disabled:false,classList:{add(){},remove(){}},setAttribute(){},prepend(){},scrollIntoView(){}};
 const ctx=vm.createContext({...policy,document:{getElementById:id=>el[id],createElement:()=>({}),querySelector:()=>null,querySelectorAll:()=>[]},sessionStorage:{getItem:()=>null},window:{},console,AbortSignal,setTimeout,Blob,alert(m){throw Error(m)}});
 vm.runInContext(script,ctx);
 const routes=[];
 ctx.geocode=async a=>{const g=geo[a]||ctx.__extra?.[a];return g&&{...g,address:a};};
 ctx.routeThrough=async pts=>{routes.push(pts);let m=0;for(let i=1;i<pts.length;i++)m+=miles(pts[i-1],pts[i])*1.15;return {distance:m*1609.344,duration:m/55*3600,geometry:null};};
 // Directory stops placed on the northern corridor, one roughly every 150 miles.
 const dir=[];const via=vm.runInContext('DISPATCH_NORTHERN_CORRIDOR',ctx);
 const line=[PICKUP,...via,DELIVERY];
 for(let i=0;i<line.length-1;i++)for(let t=0;t<1;t+=0.35){const a=line[i],b=line[i+1];dir.push({lat:a.lat+(b.lat-a.lat)*t+.02,lng:a.lng+(b.lng-a.lng)*t,name:'Pilot Travel Center #'+(100+dir.length),brand:'Pilot',address:(100+dir.length)+' Truck Rd, Town'+dir.length+', ST'});}
 ctx.fetchTimed=async(url,o={})=>{
  if(url.includes('/api/automatic-stop-candidates')||url.includes('/api/osm-truck-stops'))return {ok:true,json:async()=>({stops:dir})};
  if(url.endsWith('-directory'))return {ok:true,json:async()=>({stops:[]})};
  throw Error('unexpected '+url);
 };
 return {ctx,el,routes,dir};
}
test('planner form has no cycle-hours or available-time-clock input; HOS warnings remain',()=>{
 assert.doesNotMatch(html,/id="cycle"/);
 assert.doesNotMatch(html,/Cycle hours available|Available Time Clock/i);
 assert.match(html,/HOS WARNING/);
 assert.match(html,/Planned driving and break exceed the duty window/);
 assert.match(html,/id="maxHours"/);
});
test('dispatcher northern corridor is recognised and ordered from Idaho Falls to Wisconsin',()=>{
 const {ctx}=harness();
 vm.runInContext('lastCorridorOrigin=null;lastCorridorDest=null',ctx);
 ctx.__pick=PICKUP;ctx.__del=DELIVERY;
 vm.runInContext('lastCorridorOrigin=__pick;lastCorridorDest=__del',ctx);
 const names=Array.from(vm.runInContext('corridorWaypoints(__pick,__del)',ctx)).map(v=>v.name);
 assert.deepEqual(names.map(n=>n.split(',')[0]),['Ennis','Bozeman','Billings','Miles City','Dickinson','Bismarck','Fargo','Minneapolis','Eau Claire']);
 const lng=Array.from(vm.runInContext('corridorWaypoints(__pick,__del)',ctx)).map(v=>v.lng);
 assert.ok(lng.slice(2).every((x,i)=>x>lng[i+1]),'eastbound order');
});
test('waypoints behind a mid-trip stop are not revisited and none are used without the company route',()=>{
 const {ctx}=harness();ctx.__pick=PICKUP;ctx.__del=DELIVERY;ctx.__mid={lat:46.8,lng:-100.8};
 vm.runInContext('lastCorridorOrigin=__pick;lastCorridorDest=__del',ctx);
 const ahead=Array.from(vm.runInContext('corridorWaypoints(__mid,__del)',ctx)).map(v=>v.name.split(',')[0]);
 assert.deepEqual(ahead,['Fargo','Minneapolis','Eau Claire']);
 assert.equal(vm.runInContext('corridorWaypoints(__pick,__del,"I-80 / I-90")',ctx).length,0);
});
test('Trip 126746 plans through the northern corridor with real ordered stops within the 9 hour limit',async()=>{
 const {ctx,routes}=harness();
 ctx.selectTruckStop=ctx.selectTruckStop;
 await ctx.buildGenericPlan();
 const stops=Array.from(vm.runInContext('lastPlanStops',ctx));
 assert.equal(stops[0].address,'3916 W 65th S, Idaho Falls, ID 83402');
 assert.equal(stops.at(-1).address,'9950 S Reinhart Dr, Oak Creek, WI 53154');
 assert.ok(stops.some(s=>s.kind==='break')&&stops.some(s=>s.kind==='rest'));
 // every stop is on the northern corridor, never the southern I-80 corridor (lat < 42.5 mid-trip)
 for(const s of stops.slice(1,-1)){assert.ok(s.lat>43.3,s.name+' is off the northern corridor');assert.ok(s.address&&Number.isFinite(s.lat));}
 // eastbound progress is monotonic
 for(let i=2;i<stops.length;i++)assert.ok(stops[i].lng>stops[i-1].lng-0.5,'stop order');
 let day=0;for(const s of stops.slice(1)){day+=s.driveHours;assert.ok(day<=9.0001,'daily limit');if(s.kind==='rest')day=0;}
 assert.ok(routes.some(r=>r.length>2&&r.some(p=>Math.abs(p.lat-45.680)<.01)),'router was forced through Bozeman');
 assert.match(ctx.document.getElementById('generated').innerHTML,/HOS reminder/);
});
test('GPX, Google and Apple targets list every stop in order, and print has all addresses',async()=>{
 const {ctx}=harness();await ctx.buildGenericPlan();
 const stops=Array.from(vm.runInContext('lastPlanStops',ctx));
 vm.runInContext('save=(t,n,ty)=>{globalThis.gpx=t};downloadRouteGPX()',ctx);
 const rtepts=[...ctx.gpx.matchAll(/<rtept lat="([^"]+)" lon="([^"]+)"/g)];
 assert.equal(rtepts.length,stops.length);
 rtepts.forEach((m,i)=>{assert.equal(+m[1],stops[i].lat);assert.equal(+m[2],stops[i].lng);});
 const g=decodeURIComponent(vm.runInContext('googleWholeTripUrl(lastPlanStops)',ctx));
 for(const s of stops)assert.ok(g.includes(s.lat+','+s.lng));
 const apple=vm.runInContext('appleLegLinks(lastPlanStops)',ctx);
 for(const s of stops.slice(1))assert.ok(decodeURIComponent(apple).includes(s.lat+','+s.lng));
 ctx.document.getElementById('generated').textContent='x';ctx.document.getElementById('plan').textContent='Professional Driver Trip Plan';
 vm.runInContext('renderTripMapPins=()=>{};printProfessionalPlan()',ctx);
 const print=ctx.document.getElementById('printReport').innerHTML;
 for(const s of stops)assert.ok(print.includes(ctx.esc(s.address)));
 assert.ok(/DAY 2/.test(print)||/Day 2/i.test(print));
});
test('changing a stop recalculates, and an unusable replacement keeps the original plan',async()=>{
 const {ctx,dir}=harness();await ctx.buildGenericPlan();
 const before=Array.from(vm.runInContext('lastPlanStops',ctx));
 const firstBreak=before.findIndex(s=>s.kind==='break'||s.kind==='rest');
 // usable replacement: another corridor stop ~ same distance
 const alt=dir.find(d=>!before.some(s=>s.address===d.address)&&miles(PICKUP,d)>=185&&miles(PICKUP,d)<=235);
 assert.ok(alt,'test needs an alternate');
 ctx.__extra={[alt.address]:{lat:alt.lat,lng:alt.lng}};
 // buildPlan wrapper requires button & controls: reuse real buildPlan
 const ok=await ctx.revisePlannedStop(0,{address:alt.address,name:alt.name});
 assert.equal(ok,true,ctx.document.getElementById('status').innerHTML);
 const after=Array.from(vm.runInContext('lastPlanStops',ctx));
 assert.ok(after.some(s=>s.address===alt.address));assert.equal(after.at(-1).address,before.at(-1).address);
 // unusable replacement: 5 miles from pickup, far too short
 const bad={lat:PICKUP.lat+.1,lng:PICKUP.lng+.1};
 ctx.__extra[ 'Bad Rd, Idaho Falls, ID']=bad;
 const snapshot=JSON.stringify(vm.runInContext('lastPlanStops',ctx).map(s=>s.address));
 const res=await ctx.revisePlannedStop(0,{address:'Bad Rd, Idaho Falls, ID',name:'Bad Stop'});
 assert.equal(res,false);
 assert.equal(JSON.stringify(vm.runInContext('lastPlanStops',ctx).map(s=>s.address)),snapshot);
 assert.match(ctx.document.getElementById('status').innerHTML,/original plan retained/);
});
test('a replacement listed in the stop directory uses its known coordinates when the public geocoder cannot find it',async()=>{
 const {ctx,dir}=harness();await ctx.buildGenericPlan();
 const before=Array.from(vm.runInContext('lastPlanStops',ctx));
 const alt=dir.find(d=>!before.some(s=>s.address===d.address)&&miles(PICKUP,d)>=185&&miles(PICKUP,d)<=235);
 assert.ok(alt);
 const original=ctx.fetchTimed;
 ctx.fetchTimed=async(url,o)=>url.endsWith('-directory')?{ok:true,json:async()=>({stops:[{...alt}]})}:original(url,o);
 // geocoder knows nothing about the address
 assert.equal(await ctx.geocode(alt.address),undefined);
 const ok=await ctx.revisePlannedStop(0,{address:alt.address,name:alt.name});
 assert.equal(ok,true,ctx.document.getElementById('status').innerHTML);
 assert.ok(Array.from(vm.runInContext('lastPlanStops',ctx)).some(s=>s.address===alt.address));
});
