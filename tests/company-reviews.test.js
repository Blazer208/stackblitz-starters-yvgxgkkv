'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {Readable}=require('node:stream');
const {createCompanyReviews}=require('../company-reviews');
test('company reviews: authorization, validation, moderation, search and privacy',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
 const handle=createCompanyReviews({db,userFor:r=>r.user,sameOrigin:r=>r.origin==='valid',limit:()=>true});
 const user={id:'driver1',role:'dispatcher'},other={id:'driver2',role:'dispatcher'},owner={id:'owner1',role:'owner'};
 async function call({method='GET',who=user,body,origin='valid',query=''}={}){
 const req=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);Object.assign(req,{method,user:who,origin,url:'/api/company-feedback'+query,headers:{'content-type':'application/json'}});
 let status,data;const res={writeHead(s){status=s},end(s){data=JSON.parse(s)}};
 assert.equal(await handle(req,res,'/api/company-feedback'),true);return {status,data};
 }
 const review={action:'submit',company:'Example Carrier',location:'Boise ID',kind:'carrier',identifier:'123456',rating:4,comment:'Good communication on my delivery.',attested:true};
 assert.equal((await call({who:null})).status,401);
 assert.equal((await call({method:'POST',origin:'bad',body:review})).status,403);
 assert.equal((await call({method:'POST',body:{...review,rating:6}})).status,400);
 assert.equal((await call({method:'POST',body:review})).status,201);
 assert.equal((await call({who:other})).data.reviews.length,0);
 const result=(await call({who:owner})).data;
 assert.equal(result.pending.length,1);
 const id=result.pending[0].id;
 assert.equal((await call({method:'POST',body:{action:'moderate',id,status:'published'}})).status,403);
 assert.equal((await call({method:'POST',who:owner,body:{action:'moderate',id,status:'published'}})).status,200);
 const found=(await call({who:other,query:'?q=123456&kind=carrier'})).data;
 assert.equal(found.reviews.length,1);assert.equal(found.pending.length,0);assert.equal(found.mine.length,0);
 assert.equal('author_id' in found.reviews[0],false);
 assert.equal((await call({who:other,query:'?q=notfound'})).data.reviews.length,0);
 assert.equal((await call({method:'POST',who:other,body:{action:'remove',id}})).status,404);
 assert.equal((await call({method:'POST',body:{...review,rating:5}})).status,201);
 assert.equal((await call({who:other})).data.reviews.length,0);
 assert.equal((await call()).data.mine.length,1);
 assert.equal((await call({method:'POST',body:{action:'remove',id}})).status,200);
 assert.equal((await call()).data.mine.length,0);
 }finally{db.close();}
});
