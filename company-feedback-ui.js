'use strict';
const $=id=>document.getElementById(id);
const message=t=>{$('message').textContent=t;};
const kinds={carrier:'Trucking company',broker:'Freight broker',shipper:'Shipper'};
let isOwner=false,requestCount=0;
async function api(body){
 const params=new URLSearchParams({q:$('query').value,kind:$('filter').value});
 const res=await fetch('/api/company-feedback'+(body?'':'?'+params),body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
 if(res.status===401){location.href='/login.html';throw Error('Sign in required');}
 const data=await res.json();if(!res.ok)throw Error(data.error||'Unable to complete request');return data;
}
function el(tag,value){const n=document.createElement(tag);n.textContent=value;return n;}
function literal(tag,value){const n=el(tag,value);n.setAttribute('translate','no');return n;}
function action(label,body){const b=el('button',label);b.type='button';b.className='secondary';b.onclick=async()=>{if(body.action==='remove'&&!confirm('Remove this review?'))return;b.disabled=true;try{await api(body);await refresh();message('Review updated.');}catch(e){message(e.message);}finally{b.disabled=false;}};return b;}
function show(target,rows,mode){const parent=$(target);parent.replaceChildren();if(!rows.length){parent.append(el('p','No reviews to display.'));return;}
 for(const r of rows){const a=document.createElement('article');a.append(literal('h3',r.company),el('p',kinds[r.kind]),literal('p',[r.location,r.identifier].filter(Boolean).join(' • ')),el('p','Rating: '+r.rating+' / 5'),literal('p',r.comment),el('small',new Date(r.created_at).toLocaleDateString()+(mode==='mine'?' • '+r.status:'')));
 if(mode==='pending'){a.append(document.createElement('br'),action('Publish',{action:'moderate',id:r.id,status:'published'}),action('Reject',{action:'moderate',id:r.id,status:'rejected'}));}
 if(mode==='mine'||(mode==='published'&&isOwner)){a.append(document.createElement('br'),action('Remove',{action:'remove',id:r.id}));}
 parent.append(a);
 }}
async function refresh(){const n=++requestCount;const d=await api();if(n!==requestCount)return;isOwner=d.isOwner;$('owner').hidden=!isOwner;show('reviews',d.reviews,'published');show('mine',d.mine,'mine');show('pending',d.pending,'pending');}
$('search').addEventListener('submit',async e=>{e.preventDefault();try{await refresh();message('Search updated.');}catch(e){message(e.message);}});
$('submit').addEventListener('submit',async e=>{e.preventDefault();const form=e.currentTarget,b=form.querySelector('button');b.disabled=true;const values=Object.fromEntries(new FormData(form));try{await api({...values,action:'submit',rating:Number(values.rating),attested:values.attested==='on'});form.reset();await refresh();message('Review submitted for owner moderation.');}catch(e){message(e.message);}finally{b.disabled=false;}});
refresh().catch(e=>message(e.message));
