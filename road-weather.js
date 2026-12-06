'use strict';
const CODES=new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '));
const cache=new Map();
async function getAlerts(state, fetchFn=globalThis.fetch){
 if(!CODES.has(state))throw Object.assign(new Error('Choose a valid state'),{status:400});
 const entry=cache.get(state);
 if(entry&&Date.now()-entry.time<120000)return entry.value;
 const endpoint='https://api.weather.gov/alerts/active?area='+state;
 const response=await fetchFn(endpoint,{headers:{Accept:'application/geo+json','User-Agent':'RouteStride-Driver-Safety (https://github.com/Blazer208/stackblitz-starters-yvgxgkkv)'},signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw new Error('National Weather Service temporarily unavailable');
 const data=await response.json();
 if(!Array.isArray(data.features))throw new Error('Unexpected weather response');
 const alerts=data.features.map(x=>{
  const p=x.properties||{};
  const take=(value,n=300)=>typeof value==='string'?value.slice(0,n):'';
  return {event:take(p.event,120),severity:take(p.severity,40),areaDesc:take(p.areaDesc,280),
   headline:take(p.headline,500),ends:take(p.ends,80),
   url:typeof p.id==='string'&&p.id.startsWith('https://api.weather.gov/alerts/')?p.id:''};
 }).slice(0,100);
 const value={state,source:'National Weather Service',checkedAt:new Date().toISOString(),alerts,possiblyTruncated:data.features.length>100};
 cache.set(state,{time:Date.now(),value});
 return value;
}
module.exports={CODES,getAlerts};
