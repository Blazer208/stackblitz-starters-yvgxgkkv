const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {STOP_POLICY,stopWindow,brandOf,allowedBrand,normalizeMatches}=require('../stop-policy');
const script=fs.readFileSync(require('node:path').join(__dirname,'../planner.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
function fixture(distance=1100){
 const values={manualStops:'',yard:'Start',pickup:'Start',delivery:'End',trip:'127532',driver:'Test',truck:'1',trailer:'1',commodity:'General freight',maxHours:'10',avgSpeed:'55',network:'Pilot / Flying J only',notes:'I-80',departureTime:'2026-10-13T06:00',deliveryTime:'2026-10-20T08:00',overallFeet:'75',widthInches:'102',heightInches:'162',grossWeight:'80000',trailerFeet:'53'};
 const elements={};for(const [id,value]of Object.entries(values))elements[id]={value,handlers:{},dataset:{},addEventListener(type,fn){this.handlers[type]=fn;}};
 for(const id of ['status','generated','plan','verificationHost','verifiedNavigation','generateBtn'])elements[id]={innerHTML:'',textContent:'',disabled:false,prepend(){},scrollIntoView(){}};
 elements.require300={checked:false,value:'',handlers:{},dataset:{},addEventListener(type,fn){this.handlers[type]=fn;}};
 const context=vm.createContext({STOP_POLICY,stopWindow,brandOf,allowedBrand,document:{getElementById:id=>elements[id],createElement:()=>({}),querySelector:()=>({before(){}})},sessionStorage:{getItem:()=>null},window:{},console,AbortSignal,setTimeout,Blob});
 vm.runInContext(script,context);
 const actualSelect=context.selectTruckStop;
 context.geocode=async address=>({lat:40,lng:address==='End'?distance:0});
 context.routeThrough=async points=>({distance:Math.abs(points[1].lng-points[0].lng)*1609.344,duration:Math.abs(points[1].lng-points[0].lng)/55*3600});
 context.selectTruckStop=async(origin,dest,kind,network,hoursLeft)=>{
   const miles=Math.min(250,Math.floor(hoursLeft*55));
   if(miles<=0)throw new Error('No hours');
   return {lat:40,lng:origin.lng+miles,name:kind==='break'?'Pilot':'Love\'s',address:'100 Truck Rd',kind,miles,driveHours:miles/55};
 };
 return {context,elements,actualSelect};
}
function attachSyntheticAutoRouting(context,distanceMiles=1100){
 context.geocode=async address=>({lat:40,lng:address==='End'?distanceMiles/50:0,address});
 context.routeThrough=async points=>{
  let miles=0;for(let i=1;i<points.length;i++)miles+=Math.abs(points[i].lng-points[i-1].lng)*50;
  return {distance:miles*1609.344,duration:miles/55*3600,geometry:null,truckRestrictionsChecked:false};
 };
 context.fetchTimed=async(url,options={})=>{
  if(url.includes('/api/automatic-stop-candidates')){
   const {points,kind,targetMiles}=JSON.parse(options.body),[origin,destination]=points;
   const remaining=Math.abs(destination.lng-origin.lng)*50,miles=Math.min(targetMiles,Math.max(0,remaining-30));
   const brand=kind==='break'?'Pilot':'Flying J';
   return {ok:true,json:async()=>({stops:[{name:brand+' Synthetic Stop',brand,address:Math.round(miles)+' Synthetic Mile Rd',lat:origin.lat,lng:origin.lng+miles/50}]})};
  }
  if(url.endsWith('-directory'))return {ok:true,json:async()=>({stops:[]})};
  throw new Error('Unexpected synthetic test request: '+url);
 };
}
test('default stop spacing and approved fuel networks',()=>{
 assert.deepEqual(STOP_POLICY,{minMiles:200,targetMiles:250,maxMiles:300});
 assert.deepEqual(stopWindow('break',9,55),{minMiles:200,maxMiles:300,targetMiles:250});
 assert.deepEqual(stopWindow('rest',9,55),{minMiles:200,maxMiles:300,targetMiles:250});
 assert.deepEqual(stopWindow('break',5,55),{minMiles:175,maxMiles:275,targetMiles:250});
 assert.equal(brandOf('Flying J Travel Center #123'),'Flying J');
 assert.equal(allowedBrand("Love's",'break','Pilot / Flying J only'),true);
 assert.equal(allowedBrand("Love's",'rest','Pilot / Flying J only'),true);
});
test('print preview opens for a built plan without the removed strategy field',()=>{
 const {context,elements}=fixture();
 elements.weight={value:'41,127 lb'};
 elements.generated.textContent='A built trip';
 elements.plan.textContent='Professional Driver Trip Plan';
 const classes=new Set();
 elements.printReport={innerHTML:'',classList:{add(c){classes.add(c)}},setAttribute(k,v){this[k]=v},scrollIntoView(){}};
 context.document.querySelectorAll=()=>[];
 vm.runInContext("lastPlanStops=[{name:'Start',address:'100 Main St',kind:'pickup'},{name:'End',address:'200 Main St',kind:'delivery'}]",context);
 context.printProfessionalPlan();
 assert.ok(classes.has('previewOpen'));
 assert.equal(elements.printReport['aria-hidden'],'false');
 assert.match(elements.printReport.innerHTML,/Print \/ Save as PDF/);
 assert.match(elements.printReport.innerHTML,/41,127 lb/);
 assert.doesNotMatch(elements.printReport.innerHTML,/41,127 lb lb/);
 assert.match(elements.printReport.innerHTML,/Directions QR/);
 assert.match(elements.printReport.innerHTML,/Google Maps QR/);
});
test('commodity text does not impose a special first stop',async()=>{
 const {context,elements,actualSelect}=fixture(1100);context.selectTruckStop=actualSelect;attachSyntheticAutoRouting(context,1100);
 elements.commodity.value='Whiskey';
 await context.buildGenericPlan();
 const first=Array.from(vm.runInContext('lastPlanStops',context)).find(s=>s.kind==='break');
 assert.ok(first.miles>=200&&first.miles<=300);
 assert.doesNotMatch(elements.generated.innerHTML,/Alcohol-load rule/);
});
test('provider matches require actual street addresses and coordinate/mileage data',()=>{
 const item={POILocation:{PlaceName:'@Pilot Travel Center',Address:{StreetAddress:'100 Main St',City:'Test',State:'WY',Zip:'82001'},Coords:{Lat:'41',Lon:'-105'}},DistanceFromOrigin:{Value:251,DistanceUnits:0}};
 const result=normalizeMatches({POISearchMatches:[item,item,{...item,POILocation:{...item.POILocation,Address:{City:'Test'}}}]},'break','Pilot / Flying J only');
 assert.equal(result.length,1);assert.equal(result[0].miles,251);
 assert.throws(()=>normalizeMatches({},'break','Pilot / Flying J only'));
});
test('multi-day trip uses two stops and keeps every leg within 300 miles',async()=>{
 const {context,elements}=fixture();await context.buildGenericPlan();
 const stops=vm.runInContext('lastPlanStops',context);
 assert.deepEqual(Array.from(stops,s=>s.kind||'pickup'),['pickup','break','rest','break','rest','delivery']);
 assert.ok(stops.slice(1).every(s=>s.miles<=300));
 assert.match(elements.generated.innerHTML,/DAY 3/);assert.match(elements.generated.innerHTML,/1100.0 mi/);
 assert.doesNotMatch(elements.generated.innerHTML,/Cedar Rapids|North Platte/);
});
test('automatic planner selects stops within the 200–300 mile target window',async()=>{
 const {context,elements,actualSelect}=fixture(1100);context.selectTruckStop=actualSelect;attachSyntheticAutoRouting(context,1100);
 await context.buildGenericPlan();
 const stops=Array.from(vm.runInContext('lastPlanStops',context));
 const planned=stops.filter(s=>s.kind==='break'||s.kind==='rest');
 assert.equal(planned.length,4);
 assert.ok(planned.every(s=>s.miles>=200&&s.miles<=300),JSON.stringify(planned.map(s=>s.miles)));
 assert.match(elements.generated.innerHTML,/200–300 estimated road miles/);
 assert.match(elements.generated.innerHTML,/DAY 3/);
});
test('trips under 650 miles schedule one break/fuel stop when the route fits one driving day',async()=>{
 const {context,elements,actualSelect}=fixture(550);context.selectTruckStop=actualSelect;attachSyntheticAutoRouting(context,550);
 await context.buildGenericPlan();
 const stops=Array.from(vm.runInContext('lastPlanStops',context));
 assert.deepEqual(stops.map(s=>s.kind||'pickup'),['pickup','break','delivery']);
 assert.ok(stops[1].miles>=200&&stops[1].miles<=300);
 assert.match(elements.generated.innerHTML,/under 650 estimated road miles include one scheduled 30-minute break\/fuel stop/);
});
test('a clock-limited trip under 650 miles keeps one break/fuel stop plus a required overnight',async()=>{
 const {context,actualSelect}=fixture(620);context.selectTruckStop=actualSelect;attachSyntheticAutoRouting(context,620);
 await context.buildGenericPlan();
 const stops=Array.from(vm.runInContext('lastPlanStops',context));
 assert.equal(stops.filter(s=>s.kind==='break').length,1);
 assert.equal(stops.filter(s=>s.kind==='rest').length,1);
 assert.equal(stops.at(-1).kind,'delivery');
});
test('a trip under 650 miles stops for review if the available clock needs a second break/fuel stop',async()=>{
 const {context,elements,actualSelect}=fixture(649);context.selectTruckStop=actualSelect;attachSyntheticAutoRouting(context,649);
 elements.maxHours.value='5.5';
 await assert.rejects(context.buildGenericPlan(),/Trips under 650 estimated road miles are limited to one 30-minute break\/fuel stop/);
 assert.equal(elements.generated.innerHTML,'');
});
test('short delivery under 650 miles gets one in-route break/fuel stop without an overnight',async()=>{
 const {context,elements,actualSelect}=fixture(150);context.selectTruckStop=actualSelect;attachSyntheticAutoRouting(context,150);
 await context.buildGenericPlan();
 const stops=Array.from(vm.runInContext('lastPlanStops',context));
 assert.deepEqual(stops.map(s=>s.kind||'pickup'),['pickup','break','delivery']);
 assert.ok(stops[1].miles<150);
 assert.match(elements.generated.innerHTML,/under 650 estimated road miles include one scheduled 30-minute break\/fuel stop/);
 assert.doesNotMatch(elements.generated.innerHTML,/DAY 2/);
});
test('plan carries an HOS reminder instead of a cycle-hours input',async()=>{
 const {context,elements}=fixture();
 await context.buildGenericPlan();
 assert.equal(elements.cycle,undefined);
 assert.match(elements.generated.innerHTML,/HOS reminder: this plan does not know your remaining cycle hours/);
});
test('provider failure clears stale exports and always releases the generate button',async()=>{
 const {context,elements}=fixture();context.selectTruckStop=async()=>{throw new Error('Truck-stop license unavailable');};
 vm.runInContext('lastPlanStops=[{name:"Old stop"}];',context);elements.generated.innerHTML='Old trip';
 await context.buildPlan();assert.equal(vm.runInContext('lastPlanStops.length',context),0);
 assert.equal(elements.generateBtn.disabled,false);assert.equal(elements.generated.innerHTML,'');
 assert.match(elements.status.innerHTML,/Truck-stop license unavailable/);
});
test('invalid driving inputs fail instead of being silently coerced',async()=>{
 const {context,elements}=fixture();elements.maxHours.value='12';
 await assert.rejects(context.buildGenericPlan(),/1–11/);
});

test('Milwaukee Springville planner stages in Utah before next-morning delivery instead of 205-mile final leg',async()=>{
 const {context,elements}=fixture(1455);
 elements.delivery.value='2224 W 500 N, Springville, UT 84663';
 context.geocode=async address=>({lat:40,lng:/Springville/.test(address)?1455:0});
 context.routeThrough=async points=>{
   const mile=p=>p.name?.includes('Springville staging')?1445:p.lng;
   let distance=0;for(let i=1;i<points.length;i++)distance+=Math.abs(mile(points[i])-mile(points[i-1]));
   return {distance:distance*1609.344,duration:distance/55*3600};
 };
 await context.buildGenericPlan();
 const stops=Array.from(vm.runInContext('lastPlanStops',context));
 const stage=stops.at(-2),delivery=stops.at(-1);
 assert.equal(stage.kind,'rest');
 assert.match(stage.address,/Springville, UT/);
 assert.equal(delivery.kind,'delivery');
 assert.ok(delivery.miles<30);
 assert.ok(stage.driveHours<8);
 assert.match(elements.generated.innerHTML,/DAY 4/);
});

test('curved road corridor sends intermediate route points to the candidate service',async()=>{
 const {context,actualSelect}=fixture(1000);
 context.selectTruckStop=actualSelect;
 const start={lat:43.45,lng:-112.1},end={lat:42.9,lng:-87.95};
 const stop={lat:45.7737,lng:-111.1983,name:'Pilot Belgrade',brand:'Pilot',address:'561 Business Hub Dr, Belgrade, MT 59714'};
 let searched;
 context.routeThrough=async points=>{
   if(points.length===2&&points[1].lng===end.lng)return {distance:1537*1609.344,duration:28*3600,geometry:{type:'LineString',coordinates:[[-112.1,43.45],[-111.2,45.77],[-108.4168,45.816],[-100.7285,46.829],[-94.14972,45.49716],[-87.95,42.9]]}};
   if(points.length===3)return {distance:1540*1609.344,duration:28.1*3600};
   return {distance:220*1609.344,duration:4*3600};
 };
 context.fetchTimed=async(url,options)=>{searched=JSON.parse(options.body).points;return {ok:true,json:async()=>({stops:[stop]})};};
 const result=await context.selectTruckStop(start,end,'break','Pilot / Flying J only',7.75,55);
 assert.equal(result.address,stop.address);
 assert.ok(searched.length>2&&searched.length<=25);
 assert.ok(searched.some(p=>p.lat>45.5),'search follows the northward bend rather than the straight line');
 assert.ok(result.driveHours<=7.75);
});
