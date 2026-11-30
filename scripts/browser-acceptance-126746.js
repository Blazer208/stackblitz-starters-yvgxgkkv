'use strict';
// NON-PRODUCTION real-browser acceptance for Trip 126746.
// Starts an isolated local app with a throwaway account database, signs up a
// throwaway tester through the real signup page, then drives planner.html in
// Chromium against live public geocoder/road-estimate providers.
// This is NOT evidence about the production deployment or its accounts.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),{spawn}=require('node:child_process');
const {chromium}=require('playwright-core');
const {hash}=require('../auth');
const root=path.resolve(__dirname,'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'rs-browser-')),out=process.env.ACCEPTANCE_OUT||path.join(temp,'out');
fs.mkdirSync(out,{recursive:true});
const PORT=31950,base='http://127.0.0.1:'+PORT,setup=crypto.randomBytes(32).toString('base64url');
const fields={trip:'126746',driver:'Acceptance tester',truck:'237',trailer:'5203',yard:'3916 W 65th S, Idaho Falls, ID 83402',pickup:'3916 W 65th S, Idaho Falls, ID 83402',delivery:'9950 S Reinhart Dr, Oak Creek, WI 53154',maxHours:process.env.MAX_HOURS||'9',avgSpeed:'55',network:'Pilot / Flying J only',notes:'US-20 / ID-87 / MT-87 / US-287 / MT-84 / US-191 / I-90 / I-94 / I-694 / I-94 / I-41 / WI-100',departureTime:'2026-08-16T06:00',deliveryTime:'2026-08-20T09:00',overallFeet:'75',widthInches:'102',heightInches:'162',grossWeight:'80000',trailerFeet:'53',commodity:'Potatoes',weight:'42,000 lb'};
const child=spawn(process.execPath,['index.js'],{cwd:root,env:{...process.env,PORT:String(PORT),APP_ORIGIN:base,AUTH_DB_PATH:path.join(temp,'a.sqlite'),STOP_DIRECTORY_PATH:path.join(temp,'s.json'),OWNER_SETUP_TOKEN_HASH:hash(setup),TRIMBLE_API_KEY:''},stdio:['ignore','pipe','pipe']});
child.stderr.on('data',d=>process.stderr.write(d));
const step=m=>console.log('STEP',m);
async function main(){
 await new Promise((res,rej)=>{const t=setTimeout(()=>rej(Error('server startup timeout')),15000);child.stdout.on('data',d=>{if(String(d).includes('listening')){clearTimeout(t);res();}});child.once('exit',()=>rej(Error('server exited')));});
 const browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{});
 const ctx=await browser.newContext({viewport:{width:1280,height:900},acceptDownloads:true});
 // Throttle + cache public geocoder calls (usage policy: ~1 req/s).
 let last=0;const cache=new Map();
 await ctx.route('https://nominatim.openstreetmap.org/**',async route=>{
  const url=route.request().url();
  if(cache.has(url))return route.fulfill(cache.get(url));
  await new Promise(r=>setTimeout(r,Math.max(0,1100-(Date.now()-last))));last=Date.now();
  const r=await route.fetch({headers:{...route.request().headers(),'user-agent':'RouteStride browser acceptance (isolated, non-production)'}});
  const res={status:r.status(),headers:r.headers(),body:await r.body()};
  if(r.ok())cache.set(url,res);
  route.fulfill(res);
 });
 const page=await ctx.newPage();page.setDefaultTimeout(240000);
 const dialogs=[];page.on('dialog',d=>{dialogs.push(d.message());d.dismiss();});
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 step('unauthenticated planner is gated');
 await page.goto(base+'/planner.html');
 assert.ok(!(await page.locator('#generateBtn').isVisible().catch(()=>false)),'planner must not be usable without a session');
 step('signup through the real UI/API (throwaway account)');
 const r=await ctx.request.post(base+'/api/auth/signup',{headers:{Origin:base},data:{name:'Acceptance tester',email:'browser-acceptance@example.com',password:'Isolated '+crypto.randomBytes(16).toString('hex'),invite:setup}});
 assert.equal(r.status(),201,'signup');
 await page.goto(base+'/planner.html');
 assert.ok(await page.locator('#generateBtn').isVisible(),'planner visible after auth');
 for(const [k,v] of Object.entries(fields)){const el=page.locator('#'+k);if(await el.count())await el.fill(v).catch(async()=>{await el.selectOption({label:v}).catch(()=>{})});}
 step('generate trip (limit '+fields.maxHours+'h)');
 await page.click('#generateBtn');
 await page.waitForFunction(()=>lastPlanStops.length>1||/error/i.test(document.getElementById('status').innerText),null,{timeout:240000});
 const stops=await page.evaluate(()=>lastPlanStops.map(s=>({kind:s.kind,name:s.name,address:s.address,lat:s.lat,lng:s.lng,driveHours:s.driveHours,miles:s.miles})));
 if(stops.length<2)throw Error('Trip generation failed: '+await page.locator('#status').innerText());
 await page.screenshot({path:path.join(out,'plan.png'),fullPage:true});
 assert.equal(stops[0].address,fields.pickup);assert.equal(stops.at(-1).address,fields.delivery);
 assert.ok(stops.some(s=>s.kind==='break'),'fuel/break stop');assert.ok(stops.some(s=>s.kind==='rest'),'overnight stop');
 const limit=+fields.maxHours;let daily=0,cycle=0;
 for(const s of stops.slice(1)){assert.ok(s.address&&Number.isFinite(s.lat)&&Number.isFinite(s.lng),'stop has address+coords');daily+=s.driveHours;cycle+=s.driveHours;assert.ok(daily<=limit+1e-4,'daily limit');if(s.kind==='rest')daily=0;}
 assert.ok(cycle<=52.5,'cycle');
 step('navigation targets');
 const hrefs=await page.$$eval('#verifiedNavigation a',as=>as.map(a=>a.href));
 const navText=await page.locator('#verifiedNavigation').innerText();
 for(const t of ['Google Maps','Apple','QR','GPX'])assert.ok(navText.includes(t),'nav lacks '+t);
 const decoded=hrefs.map(h=>decodeURIComponent(h)).join('\n');
 for(const s of stops.slice(1))assert.ok(decoded.includes(s.address)||decoded.includes(String(s.lat).slice(0,6)),'nav target missing '+s.address);
 const qrImgs=await page.locator('#verifiedNavigation img, #verifiedNavigation canvas, #verifiedNavigation svg').count();
 assert.ok(qrImgs>0,'QR rendered');
 step('GPX download');
 const [dl]=await Promise.all([page.waitForEvent('download'),page.evaluate(()=>downloadRouteGPX())]);
 const gpxPath=path.join(out,'trip.gpx');await dl.saveAs(gpxPath);const gpx=fs.readFileSync(gpxPath,'utf8');
 const rtepts=[...gpx.matchAll(/<rtept lat="([^"]+)" lon="([^"]+)">/g)];
 assert.equal(rtepts.length,stops.length,'GPX rtept count');
 rtepts.forEach((m,i)=>{assert.ok(Math.abs(+m[1]-stops[i].lat)<1e-6&&Math.abs(+m[2]-stops[i].lng)<1e-6,'GPX order '+i);});
 assert.ok(/^<\?xml/.test(gpx)&&/<\/gpx>\s*$/.test(gpx),'GPX well formed');
 step('print preview + saved PDF');
 await page.evaluate(()=>{renderTripMapPins=()=>{};printProfessionalPlan();});
 const report=await page.locator('#printReport').innerText();
 for(const s of stops)assert.ok(report.includes(s.address),'print missing '+s.address);
 const pdfPath=path.join(out,'trip.pdf');
 await page.pdf({path:pdfPath,format:'Letter',printBackground:true});
 const pdf=fs.readFileSync(pdfPath);assert.ok(pdf.subarray(0,5).toString()==='%PDF-','PDF header');
 const pdfText=await (async()=>{ // verify content via the browser's print-media text
  await page.emulateMedia({media:'print'});const t=await page.evaluate(()=>document.body.innerText);await page.emulateMedia({media:'screen'});return t;})();
 for(const s of stops)assert.ok(pdfText.includes(s.address),'print-media text missing '+s.address);
 const days=(report.match(/Day\s+\d+/gi)||[]);assert.ok(new Set(days.map(d=>d.toLowerCase())).size>=2,'multiple days in report');
 step('replace a stop and recalculate');
 const before=JSON.stringify(stops.map(s=>s.address));
 const target=stops.findIndex(s=>s.kind==='break'||s.kind==='rest');
 const cand=stops.filter(s=>s.kind==='break'||s.kind==='rest');
 // Replace with a different directory stop near the same corridor point: use the 2nd-ranked candidate from the app's own directory.
 const alt=await page.evaluate(async(sel)=>{const dir=await loadRouteStrideDirectories();const s=lastPlanStops.filter(x=>x.kind==='break'||x.kind==='rest')[sel];
  const st=(s.address.match(/,\s*([A-Z]{2})\s+\d{5}/)||[])[1];
  const cands=dir.filter(d=>d.address&&!lastPlanStops.some(p=>p.address===d.address)&&d.state===st);
  const d2=x=>Number.isFinite(+x.lat)?Math.hypot(+x.lat-s.lat,+x.lng-s.lng):99;
  const near=cands.sort((x,y)=>d2(x)-d2(y))[0];
  return near?{name:near.name,address:near.address}:null;},0);
 assert.ok(alt,'no same-state directory stop to use as a replacement');
 let replaced;
 if(alt){const ok=await page.evaluate(([i,a])=>revisePlannedStop(i,a),[0,alt]);
  const after=await page.evaluate(()=>lastPlanStops.map(s=>s.address));
  if(ok){assert.ok(after.includes(alt.address),'replacement present');assert.notEqual(JSON.stringify(after),before);replaced='replaced '+alt.address;}
  else{assert.equal(JSON.stringify(after),before,'original retained after rejected replacement');replaced='rejected, original retained: '+alt.address;}
 }
 const unusable=await page.evaluate(()=>revisePlannedStop(0,{name:'Nowhere Truck Stop',address:'1 Nonexistent Rd, Hawaii'}).then(v=>v,()=>'err'));
 const afterBad=await page.evaluate(()=>lastPlanStops.map(s=>s.address));
 assert.equal(afterBad.length>=2,true,'plan survives an unusable replacement');
 assert.deepEqual(errors,[],'no page errors');
 await page.screenshot({path:path.join(out,'final.png'),fullPage:true});
 console.log('BROWSER ACCEPTANCE PASS (NON-PRODUCTION, isolated throwaway account)',JSON.stringify({limit:fields.maxHours,stops:stops.map(s=>[s.kind||'pickup',s.name,s.address,s.miles,s.driveHours]),cycle,replaced,out}));
 console.log('Not covered: production auth, physical truck restrictions/parking, mobile Apple/Google apps opening, human review.');
 await browser.close();
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{if(child.exitCode===null){await new Promise(r=>{child.once('exit',r);child.kill();});}if(!process.env.ACCEPTANCE_OUT)fs.rmSync(temp,{recursive:true,force:true});});
