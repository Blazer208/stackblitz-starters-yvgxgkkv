'use strict';
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root&&root.document)api.start(root);
})(typeof window==='object'?window:null,function(){
 const STATES=[
 ['AL','Alabama'],['AK','Alaska'],['AZ','Arizona'],['AR','Arkansas'],['CA','California'],
 ['CO','Colorado'],['CT','Connecticut'],['DE','Delaware'],['DC','District of Columbia'],
 ['FL','Florida'],['GA','Georgia'],['HI','Hawaii'],['ID','Idaho'],['IL','Illinois'],
 ['IN','Indiana'],['IA','Iowa'],['KS','Kansas'],['KY','Kentucky'],['LA','Louisiana'],
 ['ME','Maine'],['MD','Maryland'],['MA','Massachusetts'],['MI','Michigan'],['MN','Minnesota'],
 ['MS','Mississippi'],['MO','Missouri'],['MT','Montana'],['NE','Nebraska'],['NV','Nevada'],
 ['NH','New Hampshire'],['NJ','New Jersey'],['NM','New Mexico'],['NY','New York'],
 ['NC','North Carolina'],['ND','North Dakota'],['OH','Ohio'],['OK','Oklahoma'],
 ['OR','Oregon'],['PA','Pennsylvania'],['RI','Rhode Island'],['SC','South Carolina'],
 ['SD','South Dakota'],['TN','Tennessee'],['TX','Texas'],['UT','Utah'],['VT','Vermont'],
 ['VA','Virginia'],['WA','Washington'],['WV','West Virginia'],['WI','Wisconsin'],
 ['WY','Wyoming']
 ];
 // The live status authority remains each state's DOT/511 system. Not all states
 // publish a reusable public closure feed. These are verified direct map entry points.
 const MAPS={
  WY:'https://map.wyoroad.info/511-map/',
  ID:'https://511.idaho.gov/',
  CO:'https://www.cotrip.org/',
  MT:'https://www.511mt.net/',
  UT:'https://udottraffic.utah.gov/',
  OR:'https://www.tripcheck.com/',
  WA:'https://wsdot.wa.gov/traffic',
  WI:'https://511wi.gov/',
  IA:'https://511ia.org/',
  NE:'https://dot.nebraska.gov/travel/',
  MN:'https://511mn.org/',
  OH:'https://www.ohgo.com/',
  AR:'https://www.idrivearkansas.com/',
  FL:'https://fl511.com/'
 };
 function stateSource(code){
  const entry=STATES.find(s=>s[0]===code);
  if(!entry)return null;
  if(MAPS[code])return {url:MAPS[code],label:'Open official state DOT / 511 road map',direct:true};
  return {url:'https://highways.dot.gov/traffic-info/'+entry[1].toLowerCase().replace(/ /g,'-')+'-traffic-information',label:'Open U.S. DOT directory for this state',direct:false};
 }
 function filterAlerts(alerts,kind){
  if(!Array.isArray(alerts))return [];
  if(kind==='winter')return alerts.filter(a=>/snow|ice|winter|blizzard|freez|cold|frost|wind|chill/i.test(a.event||''));
  if(kind==='disaster')return alerts.filter(a=>/flood|tornado|hurricane|tropical|fire|smoke|dust|storm|tsunami|landslide|severe/i.test(a.event||''));
  return alerts;
 }
 function start(win){
  const doc=win.document;
  for(const root of doc.querySelectorAll('[data-road-conditions]')){
   const make=(tag,cls,text)=>{const e=doc.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
   root.textContent='';
   const box=make('section','rs-card road-conditions-widget');
   box.append(make('h2',null,'Road & Weather Conditions'));
   box.append(make('p','rs-small','Nationwide pre-trip safety check. Choose a state, then the kind of conditions. Road closures and restrictions must be confirmed on the official state DOT / 511 map.'));
   const fields=make('div','road-fields');
   const stateLabel=make('label',null,'Select a state');
   const state=make('select');state.id='roadState';state.setAttribute('aria-label','Select a state');
   const first=make('option',null,'Choose a state');first.value='';state.append(first);
   STATES.forEach(([code,name])=>{const o=make('option',null,name);o.value=code;state.append(o);});
   stateLabel.append(state);
   const kindLabel=make('label',null,'What do you want to check?');
   const kind=make('select');kind.id='roadKind';kind.setAttribute('aria-label','Choose road or weather conditions');
   [['all','All road and weather conditions'],['closures','Road closures & truck restrictions'],['winter','Winter storms, snow, ice & wind'],['disaster','Floods, wildfires & disasters']].forEach(([value,label])=>{const o=make('option',null,label);o.value=value;kind.append(o);});
   kindLabel.append(kind);fields.append(stateLabel,kindLabel);box.append(fields);
   const buttons=make('div','rs-tabs');const refresh=make('button','rs-btn rs-on','Refresh weather alerts');refresh.type='button';refresh.disabled=true;buttons.append(refresh);box.append(buttons);
   const links=make('div','road-source-links');box.append(links);
   const status=make('p','rs-small');status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.textContent='Select a state to view official road information.';box.append(status);
   const list=make('div','road-alert-results');box.append(list);
   box.append(make('p','rs-small','Important: Weather alerts are NOT confirmed road closures. No alert does not mean a road is open. Check state DOT restrictions, roadside signs and highway patrol instructions before driving.'));
   let sequence=0,loadedState='',loadedAlerts=[],available=false;
   const link=(text,url)=>{const a=make('a','rs-btn road-link',text);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;};
   function draw(){
    links.textContent='';list.textContent='';
    const code=state.value;if(!code)return;
    const src=stateSource(code);
    links.append(link(src.label,src.url));
    if(!src.direct)links.append(make('p','rs-small','The federal directory provides links to this state’s official road reports.'));
    if(kind.value==='disaster')links.append(link('FEMA current disasters','https://www.fema.gov/disaster/current'));
    if(kind.value==='closures')links.append(make('p','rs-small','Look for CLOSED, RESTRICTED, chain requirements, high-profile truck restrictions, and direction-specific closures on the DOT map.'));
    if(!available)return;
    const alerts=filterAlerts(loadedAlerts,kind.value);
    if(!alerts.length){list.append(make('p','rs-small','No matching active National Weather Service alerts were returned for this selection. This does not confirm that roads are open.'));return;}
    list.append(make('h3',null,'Active National Weather Service alerts ('+alerts.length+')'));
    alerts.slice(0,25).forEach(a=>{
     const item=make('article','road-alert');
     item.append(make('strong',null,(a.event||'Weather alert')+(a.severity?' — '+a.severity:'')));
     if(a.areaDesc)item.append(make('p','rs-small',a.areaDesc));
     if(a.headline)item.append(make('p',null,a.headline));
     if(a.ends){const t=new Date(a.ends);if(Number.isFinite(t.getTime()))item.append(make('p','rs-small','Ends: '+t.toLocaleString()));}
     if(a.url&&/^https:\/\/api\.weather\.gov\/alerts\//.test(a.url))item.append(link('NWS alert details',a.url));
     list.append(item);
    });
    if(alerts.length>25)list.append(make('p','rs-small','Showing the first 25 alerts; consult the NWS for the full list.'));
   }
   async function load(){
    const code=state.value;
    const ticket=++sequence;
    loadedState=code;loadedAlerts=[];available=false;refresh.disabled=!code;
    if(!code){links.textContent='';list.textContent='';status.textContent='Select a state to view official road information.';return;}
    status.textContent='Checking National Weather Service alerts for '+STATES.find(s=>s[0]===code)[1]+'…';
    draw();
    try{
     const response=await win.fetch('/api/road-weather-alerts?state='+encodeURIComponent(code),{credentials:'same-origin',cache:'no-store'});
     if(!response.ok)throw new Error('Weather alerts unavailable');
     const data=await response.json();
     if(ticket!==sequence)return;
     loadedAlerts=Array.isArray(data.alerts)?data.alerts:[];
     available=true;
     const checked=new Date(data.checkedAt);
     status.textContent='NWS weather alerts checked '+(Number.isFinite(checked.getTime())?checked.toLocaleString():'recently')+'. Official road status: open the DOT map.';
    }catch(err){
     if(ticket!==sequence)return;
     status.textContent='NWS alerts could not be loaded. Weather status is unknown; use the official DOT road map and NWS before driving.';
    }
    draw();
   }
   state.addEventListener('change',load);
   kind.addEventListener('change',draw);
   refresh.addEventListener('click',load);
   root.append(box);
  }
 }
 return {STATES,MAPS,stateSource,filterAlerts,start};
});
