'use strict';
const {randomUUID}=require('node:crypto');
const TYPES=new Set(['carrier','broker','shipper']);
function clean(v,max){return typeof v==='string'&&v.length<=max?v.trim().replace(/\s+/g,' '):'';}
function createCompanyReviews(auth){
 const db=auth.db;
 db.exec(`CREATE TABLE IF NOT EXISTS company_feedback_v1(
 id TEXT PRIMARY KEY, author_id TEXT NOT NULL, company TEXT NOT NULL, company_key TEXT NOT NULL,
 kind TEXT NOT NULL, location TEXT NOT NULL, identifier TEXT NOT NULL, rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
 comment TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','published','rejected')),
 created_at INTEGER NOT NULL, UNIQUE(author_id,company_key));
 CREATE INDEX IF NOT EXISTS feedback_status_v1 ON company_feedback_v1(status,created_at);`);
 const fields='id,company,kind,location,identifier,rating,comment,status,created_at';
 const all=db.prepare('SELECT '+fields+' FROM company_feedback_v1 WHERE status=? AND instr(lower(company || \' \' || location || \' \' || identifier),lower(?))>0 AND (?=\'\' OR kind=?) ORDER BY created_at DESC LIMIT 100');
 const mine=db.prepare('SELECT '+fields+' FROM company_feedback_v1 WHERE author_id=? ORDER BY created_at DESC LIMIT 100');
 const pending=db.prepare('SELECT '+fields+' FROM company_feedback_v1 WHERE status=\'pending\' ORDER BY created_at ASC LIMIT 100');
 function send(res,status,body){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body));}
 async function read(req){let size=0,parts=[];for await(const chunk of req){const b=Buffer.from(chunk);size+=b.length;if(size>8192)throw Error('large');parts.push(b);}return JSON.parse(Buffer.concat(parts).toString('utf8'));}
 return async function handle(req,res,urlPath){
  if(urlPath!='/api/company-feedback')return false;
  const respond=(code,value)=>{send(res,code,value);return true;};
  try{
   const user=auth.userFor(req);if(!user)return respond(401,{error:'Sign in required'});
   if(!auth.limit('feedback:'+user.id,120,60000))return respond(429,{error:'Too many requests'});
   if(req.method==='GET'){
    const p=new URL(req.url,'http://localhost').searchParams;
    const q=clean(p.get('q')||'',120),kind=p.get('kind')||'';
    if(kind&&!TYPES.has(kind))return respond(400,{error:'Invalid company type'});
    return respond(200,{reviews:all.all('published',q,kind,kind),mine:mine.all(user.id),isOwner:user.role==='owner',pending:user.role==='owner'?pending.all():[]});
   }
   if(req.method!=='POST')return respond(405,{error:'Use GET or POST'});
   if(!auth.sameOrigin(req))return respond(403,{error:'Invalid origin'});
   if(!String(req.headers['content-type']||'').startsWith('application/json'))return respond(415,{error:'Use application/json'});
   if(!auth.limit('feedback-write:'+user.id,25,3600000))return respond(429,{error:'Hourly submission limit reached'});
   let b;try{b=await read(req);}catch{return respond(400,{error:'Invalid request or request too large'});}
   if(!b||typeof b!=='object')return respond(400,{error:'Invalid request'});
   if(b.action==='moderate'||b.action==='remove'){
    const id=clean(b.id,64);if(!id)return respond(400,{error:'Invalid review'});
    if(b.action==='moderate'){
     if(user.role!=='owner')return respond(403,{error:'Owner access required'});
     if(!['published','rejected'].includes(b.status))return respond(400,{error:'Invalid status'});
     const r=db.prepare('UPDATE company_feedback_v1 SET status=? WHERE id=?').run(b.status,id);
     return respond(r.changes?200:404,r.changes?{ok:true}:{error:'Review not found'});
    }
    const r=user.role==='owner'?db.prepare('DELETE FROM company_feedback_v1 WHERE id=?').run(id):db.prepare('DELETE FROM company_feedback_v1 WHERE id=? AND author_id=?').run(id,user.id);
    return respond(r.changes?200:404,r.changes?{ok:true}:{error:'Review not found'});
   }
   if(b.action!=='submit')return respond(400,{error:'Invalid action'});
   const company=clean(b.company,120),kind=b.kind,location=clean(b.location,120),identifier=clean(b.identifier||'',40),comment=clean(b.comment,1500),rating=b.rating;
   if(!company||!location||!TYPES.has(kind)||!Number.isInteger(rating)||rating<1||rating>5||comment.length<10||b.attested!==true)return respond(400,{error:'Company, type, location, rating, firsthand review (10–1500 characters) and confirmation required.'});
   if(b.identifier&&(!identifier||!/^[A-Za-z0-9 -]+$/.test(identifier)))return respond(400,{error:'Use a valid USDOT, MC or business identifier'});
   const key=[kind,identifier?identifier.replace(/[^A-Za-z0-9]/g,''):company+'|'+location].join('|').toLowerCase();
   db.prepare(`INSERT INTO company_feedback_v1 VALUES(?,?,?,?,?,?,?,?,?,?,?)
   ON CONFLICT(author_id,company_key) DO UPDATE SET company=excluded.company,location=excluded.location,identifier=excluded.identifier,rating=excluded.rating,comment=excluded.comment,status='pending',created_at=excluded.created_at`).run(randomUUID(),user.id,company,key,kind,location,identifier,rating,comment,'pending',Date.now());
   return respond(201,{ok:true,status:'pending'});
  }catch(e){console.error('Company feedback unavailable',e.code||e.name);return respond(503,{error:'Company feedback temporarily unavailable'});}
 };
}
module.exports={createCompanyReviews};
