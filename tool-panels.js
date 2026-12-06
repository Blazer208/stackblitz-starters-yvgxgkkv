'use strict';
(function(){
 const pairs=[['dieselToolBtn','dieselPanel'],['pulseToolBtn','pulsePanel'],['roadToolBtn','roadPanel']];
 function setOpen(btn,panel,open){btn.setAttribute('aria-expanded',String(open));panel.hidden=!open;}
 pairs.forEach(([b,pn])=>{const btn=document.getElementById(b),panel=document.getElementById(pn);if(!btn||!panel)return;
  btn.addEventListener('click',()=>{const open=btn.getAttribute('aria-expanded')!=='true';
   pairs.forEach(([b2,p2])=>setOpen(document.getElementById(b2),document.getElementById(p2),false));
   setOpen(btn,panel,open);if(open&&panel.scrollIntoView)panel.scrollIntoView({block:'nearest'});});
  panel.querySelector('.tool-close').addEventListener('click',()=>{setOpen(btn,panel,false);btn.focus();});
  panel.addEventListener('keydown',e=>{if(e.key==='Escape'){setOpen(btn,panel,false);btn.focus();}});
 });
})();
