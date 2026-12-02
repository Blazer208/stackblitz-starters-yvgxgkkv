/* Diesel Price Tracker: honest source links until station-level licensed data is configured. */
(() => {
 'use strict';
 const root=document.querySelector('[data-diesel-tracker]');
 if(!root)return;
 const heading=document.createElement('h2');heading.textContent='Diesel Price Tracker';
 const info=document.createElement('p');
 info.textContent='Route-specific pump prices are not yet connected. Do not use national averages as station quotes.';
 const links=[
  ['U.S. Energy Information Administration — weekly on-highway diesel averages','https://www.eia.gov/petroleum/gasdiesel/'],
  ['Pilot Flying J locations','https://locations.pilotflyingj.com/'],
  ["Love's locations",'https://www.loves.com/locations'],
  ['TA locations','https://www.ta-petro.com/location/']
 ];
 const list=document.createElement('ul');
 for(const [name,url] of links){
  const li=document.createElement('li'),a=document.createElement('a');
  a.textContent=name;a.href=url;a.target='_blank';a.rel='noopener noreferrer';li.append(a);list.append(li);
 }
 const note=document.createElement('p');
 note.textContent='Future route prices must include provider, price per gallon, timestamp, fuel tax basis, and applicable fleet discounts before recommending a stop.';
 root.replaceChildren(heading,info,list,note);
})();
