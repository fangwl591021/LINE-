import {test} from 'node:test';
for(const role of ['redeem','扣點用戶','REDEEM'])test(role+' owns one merchant product with online redemption, safe retries and archive quota',async()=>{
 const {call,sql}=fixture();try{
  sql.prepare('UPDATE users SET role=? WHERE line_id=?').run(role,USER);
  const s=await call('/store',store({owner_uid:A,role:'admin'}),'c');assert.equal(s.status,200);assert.equal(s.product_limit,1);assert.equal(s.product_count,0);
  assert.equal(sql.prepare('SELECT owner_uid FROM store_shop_stores WHERE id=?').get(s.shop.id).owner_uid,USER);
  assert.equal((await call('?shop='+s.shop.id)).shop.merchant_enabled,1);
  const data=product({purchase_mode:'online',shipping_fee_cents:0,status:'draft',role:'admin'});
  const saved=await call('/product',data,'c');assert.equal(saved.status,200);assert.equal(saved.product_count,1);
  assert.equal((await call('/product',data,'c')).status,200);
  assert.equal((await call('/product',{...data,request_key:crypto.randomUUID()},'c')).status,400);
  const edited=await call('/product',{...saved.products[0],title:'本人上架',status:'active'},'c');assert.equal(edited.status,200);
  assert.equal((await call('?shop='+s.shop.id)).products.length,1);
  const discovered=await call('/products?q='+encodeURIComponent('本人上架'));
  assert.equal(discovered.products.length,1);assert.equal(discovered.products[0].shop.merchant_enabled,1);
  assert.equal((await call('/products?redeem=1')).products.length,1);
  assert.equal(sql.prepare('SELECT role FROM users WHERE line_id=?').get(USER).role,role);
  const archived=await call('/product',{...edited.products[0],status:'archived'},'c');assert.equal(archived.product_count,0);
  assert.equal((await call('/product',{...data,request_key:crypto.randomUUID()},'c')).status,200);
  assert.equal(sql.prepare('SELECT count(*) n FROM store_shop_products').get().n,2);
 }finally{sql.close();}
});

for(const role of ['redeem','扣點用戶'])test(role+' concurrent inserts cannot exceed one product',async()=>{
 const {call,sql}=fixture();try{
  sql.prepare('UPDATE users SET role=? WHERE line_id=?').run(role,USER);
  await call('/store',store(),'c');
  const results=await Promise.all([1,2].map(i=>call('/product',product({title:'商品'+i,redeem_type:'none',redeem_value:0,status:'draft'}),'c')));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
  assert.equal(sql.prepare("SELECT count(*) n FROM store_shop_products WHERE status!='archived'").get().n,1);
 }finally{sql.close();}
});

for(const role of ['redeem','扣點用戶','REDEEM'])test(role+' permits an undecided draft but requires an explicit positive policy before publication',async()=>{
 const {call,sql}=fixture();try{
  sql.prepare('UPDATE users SET role=? WHERE line_id=?').run(role,USER);
  const storeResult=await call('/store',store(),'c');
  const none=product({redeem_type:'none',redeem_value:0,purchase_mode:'online',shipping_fee_cents:0});
  assert.equal((await call('/product',none,'c')).status,400);assert.equal(sql.prepare('SELECT count(*) n FROM store_shop_products').get().n,0);
  const draft=await call('/product',{...none,status:'draft'},'c');assert.equal(draft.status,200);assert.equal(draft.products[0].redeem_type,'none');
  assert.equal((await call('?shop='+storeResult.shop.id)).products.length,0);
  const blocked=await call('/product',{...draft.products[0],status:'active'},'c');assert.equal(blocked.status,400);assert.match(blocked.error,/折抵政策/);
  const published=await call('/product',{...draft.products[0],status:'active',redeem_type:'percent',redeem_value:25},'c');assert.equal(published.status,200);
  const visible=(await call('?shop='+storeResult.shop.id)).products[0];assert.equal(visible.purchase_mode,'online');assert.equal(visible.redeem_type,'percent');assert.equal(visible.redeem_value,25);
  assert.equal((await call('/product',{...published.products[0],redeem_type:'none',redeem_value:0},'c')).status,400);
  assert.equal(sql.prepare('SELECT redeem_value FROM store_shop_products').get().redeem_value,25);
  assert.equal((await call('/product',{...published.products[0],status:'archived',redeem_type:'none',redeem_value:0},'c')).status,200);
  assert.equal(sql.prepare('SELECT role FROM users WHERE line_id=?').get(USER).role,role);
 }finally{sql.close();}
});

test('legacy active nonredeeming products are read unchanged and need explicit policy or draft when edited',async()=>{
 const {call,sql}=fixture();try{
  const s=await call('/store',store(),'a'),p=await call('/product',product({redeem_type:'none',redeem_value:0}),'a');
  sql.prepare("UPDATE users SET role='redeem' WHERE line_id=?").run(A);
  const before=JSON.stringify(sql.prepare('SELECT * FROM store_shop_products').get());
  assert.equal((await call('/manage',null,'a')).products[0].redeem_type,'none');assert.equal((await call('?shop='+s.shop.id)).products[0].redeem_type,'none');
  assert.equal(JSON.stringify(sql.prepare('SELECT * FROM store_shop_products').get()),before);
  assert.equal((await call('/product',{...p.products[0],title:'未設定折抵'},'a')).status,400);
  assert.equal(JSON.stringify(sql.prepare('SELECT * FROM store_shop_products').get()),before);
  assert.equal((await call('/product',{...p.products[0],status:'draft'},'a')).status,200);
 }finally{sql.close();}
});

for(const role of ['store','店長'])test(role+' allows 20 including drafts, rejects 21st and archive frees capacity',async()=>{
 const {call,sql}=fixture();try{
  sql.prepare('UPDATE users SET role=? WHERE line_id=?').run(role,A);
  await call('/store',store(),'a');
  for(let i=0;i<20;i++)assert.equal((await call('/product',product({title:'商品'+i,status:i%2?'draft':'active'}),'a')).status,200);
  const full=await call('/manage',null,'a');assert.equal(full.product_limit,20);assert.equal(full.product_count,20);
  assert.equal((await call('/product',product(),'a')).status,400);
  assert.equal((await call('/product',{...full.products[0],status:'archived'},'a')).status,200);
  assert.equal((await call('/product',product({purchase_mode:'online',shipping_fee_cents:0}),'a')).status,200);
  assert.equal((await call('/manage',null,'a')).product_count,20);
 }finally{sql.close();}
});

test('full-plan concurrent inserts at 19 cannot exceed 20 products',async()=>{
 const {call,sql}=fixture();try{
  await call('/store',store(),'a');for(let i=0;i<19;i++)assert.equal((await call('/product',product(),'a')).status,200);
  const results=await Promise.all([1,2].map(i=>call('/product',product({title:'競態'+i}),'a')));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);assert.equal((await call('/manage',null,'a')).product_count,20);
 }finally{sql.close();}
});

test('operational administrator keeps unlimited products with complete private/public pagination',async()=>{
 const {call,sql}=fixture();try{
  const token='b',s=(await call('/store',store(),token)).shop;
  for(let i=0;i<102;i++)assert.equal((await call('/product',product({title:'商品'+i}),token)).status,200);
  const first=await call('/manage',null,token);assert.equal(first.product_limit,null);assert.equal(first.product_count,102);assert.equal(first.products.length,100);assert.ok(first.product_next);
  const next=await call('/manage?product_after='+first.product_next,null,token);
  assert.equal(next.products.length,2);assert.equal(next.product_next,'');assert.equal(new Set([...first.products,...next.products].map(p=>p.id)).size,102);
  const pub=await call('?shop='+s.id),pubNext=await call('?shop='+s.id+'&product_after='+pub.product_next);
  assert.equal(pub.shop.merchant_enabled,1);assert.equal(pub.shop.has_active_products,1);assert.equal(pub.products.length,100);assert.equal(pubNext.products.length,2);assert.equal(pubNext.product_next,'');
 }finally{sql.close();}
});

test('demotion to redeem preserves products and allows archiving until the one-product allowance is restored',async()=>{
 const {call,sql}=fixture();try{
  await call('/store',store(),'a');await call('/product',product(),'a');
  const saved=await call('/product',product(),'a');sql.prepare("UPDATE users SET role='redeem' WHERE line_id=?").run(A);
  assert.equal((await call('/manage',null,'a')).product_count,2);
  assert.equal((await call('/product',product(),'a')).status,400);
  assert.equal((await call('/product',{...saved.products[0],title:'修改'},'a')).status,409);
  assert.equal((await call('/product',{...saved.products[1],status:'archived'},'a')).status,200);
  assert.equal((await call('/product',{...saved.products[0],title:'修改'},'a')).status,200);
  assert.equal(sql.prepare('SELECT count(*) n FROM store_shop_products').get().n,2);
 }finally{sql.close();}
});

for(const role of ['user','用戶','reward','贈點用戶','REWARD'])test(role+' cannot manage or expose a retail catalog and existing data is preserved',async()=>{
 const {call,sql}=fixture();try{
  const s=await call('/store',store(),'a');await call('/product',product(),'a');
  sql.prepare('UPDATE users SET role=? WHERE line_id=?').run(role,A);
  const before=sql.prepare('SELECT total_changes() n').get().n;
  for(const path of ['/manage','/sales'])assert.equal((await call(path,null,'a')).status,403);
  for(const path of ['/store','/product','/product-ocr','/store-ai-draft'])assert.equal((await call(path,{role:'admin',owner_uid:B},'a')).status,403);
  assert.equal((await call('?shop='+s.shop.id)).status,404);assert.equal((await call()).shops.length,0);assert.equal((await call('/products')).products.length,0);
  assert.equal(sql.prepare('SELECT count(*) n FROM store_shop_stores').get().n,1);assert.equal(sql.prepare('SELECT count(*) n FROM store_shop_products').get().n,1);
  assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
 }finally{sql.close();}
});

test('merchant role matrix protects management, writes, sales and DM, not public browsing',async()=>{
 const {sql,call}=fixture();
 try{
  const created=await call('/store',store(),'a'),id=created.shop.id;
  for(const role of ['store','admin','店長','總管','ADMIN','redeem','扣點用戶']){
   sql.prepare('UPDATE users SET role=? WHERE line_id=?').run(role,A);
   assert.equal((await call('/manage',null,'a')).status,200,role);
   assert.equal((await call('?shop='+id)).status,200,role);
  }
  for(const role of ['tenant','租戶','staff','manager','administrator','',null]){
   sql.prepare('UPDATE users SET role=? WHERE line_id=?').run(role,A);
   for(const path of ['/manage','/sales'])assert.equal((await call(path,null,'a')).status,403,role+path);
   for(const path of ['/store','/product','/product-ocr'])assert.equal((await call(path,{role:'admin',owner_uid:A},'a')).status,403,role+path);
   assert.equal((await call('?shop='+id)).status,404,role);
  }
  assert.equal(sql.prepare('SELECT count(*) n FROM store_shop_products').get().n,0);
  assert.equal(sql.prepare('SELECT count(*) n FROM store_shop_stores').get().n,1);
  assert.equal((await call()).status,200);
 }finally{sql.close();}
});
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleStoreShop,normalizeProduct,normalizeStore} from '../worker/store-shop.mjs';
import {listingTestEnv,listingTestFetch} from './fixtures/store-listing-review.mjs';

const A='U'+'a'.repeat(32), B='U'+'b'.repeat(32), USER='U'+'c'.repeat(32);
function fixture() {
  const sql=new DatabaseSync(':memory:');
  sql.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(line_id TEXT PRIMARY KEY,role TEXT,name TEXT DEFAULT '',point_line_id TEXT DEFAULT '',legacy_line_id TEXT DEFAULT '',row_id TEXT DEFAULT '');");
  sql.prepare('INSERT INTO users(line_id,role) VALUES (?,?)').run(A,'store');
  sql.prepare('INSERT INTO users(line_id,role) VALUES (?,?)').run(B,'admin');
  sql.prepare('INSERT INTO users(line_id,role) VALUES (?,?)').run(USER,'user');
  sql.exec(readFileSync(new URL('../migrations/0029_store_shop_catalog.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0109_store_cover_video.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0031_store_product_category.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0030_store_cashier_requests.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0033_store_shop_sales_index.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0035_store_product_purchase_mode.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0064_store_product_shipping.sql',import.meta.url),'utf8'));
  const db={prepare(query){return {bind(...args){return {async first(){return sql.prepare(query).get(...args)||null;},async all(){return {results:sql.prepare(query).all(...args)};},async run(){const result=sql.prepare(query).run(...args);return {meta:{changes:Number(result.changes)}};}};}};}};
  const env=listingTestEnv(sql,db);
  const fetcher=listingTestFetch(async(url,options)=>{
    assert.equal(url,'https://api.line.me/v2/profile');
    const token=options.headers.Authorization.slice(7);
    return ['a','b','c'].includes(token)?Response.json({userId:{a:A,b:B,c:USER}[token]}):new Response('',{status:401});
  });
  async function call(path='',data,token) {
    const headers={}; if(token) headers.Authorization=`Bearer ${token}`;
    const response=await handleStoreShop(new Request(`https://example.test/v1/store-shop${path}`,{method:data?'POST':'GET',headers,body:data?JSON.stringify(data):undefined}),env,fetcher);
    return {status:response.status,...await response.json()};
  }
  return {sql,call};
}
const store=(extra={})=>({name:'測試店面',description:'第一行\n第二行',status:'active',version:0,...extra});
const product=(extra={})=>({title:'商品',price_cents:19900,redeem_type:'fixed',redeem_value:30,status:'active',request_key:crypto.randomUUID(),...extra});

test('company introduction, phone, address and one product persist through the existing owner/review flow; public browsing writes nothing',async()=>{
 const {call,sql}=fixture();try{
  sql.prepare("UPDATE users SET role='redeem' WHERE line_id=?").run(USER);
  const company={name:'合成品牌有限公司',description:'提供手作禮盒與包裝設計服務。',phone:'02-2345-6789',address:'台北市合成路 1 號'};
  const saved=await call('/store',store(company),'c');assert.equal(saved.status,200);
  for(const [key,value]of Object.entries(company))assert.equal((await call('/manage',null,'c')).shop[key],value);
  const item=product({title:'手作禮盒',redeem_type:'percent',redeem_value:10});assert.equal((await call('/product',item,'c')).status,200);
  assert.equal((await call('/product',{...item,request_key:crypto.randomUUID()},'c')).status,400);
  assert.equal((await call('/store',{...store(company),version:saved.shop.version})).status,401);
  const before=sql.prepare('SELECT total_changes() n').get().n;
  const pub=await call('?shop='+saved.shop.id);assert.equal(pub.status,200);assert.equal(pub.products.length,1);assert.equal(pub.shop.merchant_enabled,1);
  for(const [key,value]of Object.entries(company))assert.equal(pub.shop[key],value);
  assert.equal('owner_uid'in pub.shop,false);assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
  const blocked=await call('/store',{...store(company),name:'販售毒品',version:saved.shop.version},'c');assert.equal(blocked.status,422);
  assert.equal((await call('?shop='+saved.shop.id)).shop.name,company.name);
 }finally{sql.close();}
});

test('public shop flag counts only its own active products, not drafts, archives or other stores',async()=>{
 const {call,sql}=fixture();try{
  const a=(await call('/store',store({name:'只有店家'}),'a')).shop;
  const b=(await call('/store',store({name:'有商品'}),'b')).shop;
  assert.equal((await call('?shop='+a.id)).shop.has_active_products,0);
  await call('/product',product({status:'draft'}),'a');
  await call('/product',product({status:'archived'}),'a');
  const other=(await call('/product',product(),'b')).products[0];
  assert.equal((await call('?shop='+a.id)).shop.has_active_products,0);
  assert.equal((await call('?shop='+b.id)).shop.has_active_products,1);
  const listed=await call();
  assert.equal(listed.shops.find(s=>s.id===a.id).has_active_products,0);
  assert.equal(listed.shops.find(s=>s.id===b.id).has_active_products,1);
  assert.ok(listed.shops.every(s=>!('owner_uid'in s)));
  sql.prepare("UPDATE store_shop_products SET status='draft' WHERE id=?").run(other.id);
  assert.equal((await call('?shop='+b.id)).shop.has_active_products,0);
  for(const mode of ['in_store','online']){
   sql.prepare("UPDATE store_shop_products SET status='active',purchase_mode=? WHERE id=?").run(mode,other.id);
   const last=await call('?shop='+b.id+'&product_after=ffffffff-ffff-ffff-ffff-ffffffffffff');
   assert.equal(last.products.length,0);assert.equal(last.shop.has_active_products,1,mode);
  }
  sql.prepare("UPDATE store_shop_products SET status='archived' WHERE id=?").run(other.id);
  assert.equal((await call()).shops.find(s=>s.id===b.id).has_active_products,0);
 }finally{sql.close();}
});

test('sales buyers: canonical aliases, ambiguous and missing names, no raw identity and no duplicate totals',async()=>{
  const {call,sql}=fixture();await call('/store',store(),'a');await call('/store',store(),'b');
  const p=(await call('/product',product(),'a')).products[0];
  const q=(await call('/product',product(),'b')).products[0];
  const canonical='U'+'d'.repeat(32);
  sql.prepare('UPDATE users SET name=?,point_line_id=?,legacy_line_id=?,row_id=? WHERE line_id=?').run('<img src=x onerror=alert(1)> 林測試',canonical,'legacy-buyer','row-buyer',USER);
  const insert=(actor,productId,customer)=>sql.prepare('INSERT INTO store_cashier_requests(actor_id,request_id,customer_id,fingerprint,status,updated_at) VALUES(?,?,?,?,?,?)')
    .run(actor,crypto.randomUUID(),customer,JSON.stringify({productId,mode:'redeem',amount:100,deductPoints:10}),'succeeded','2026-09-10 08:00:00');
  for(const alias of [USER,canonical,'legacy-buyer','row-buyer'])insert(A,p.id,alias);
  insert(A,p.id,'missing-buyer');insert(B,q.id,canonical);
  const path='/sales?start=2026-09-10&end=2026-09-10';
  const report=await call(path,null,'a');
  assert.equal(report.summary.count,5);
  assert.equal(report.records.filter(r=>r.buyerStatus==='matched').length,4);
  const known=report.records.find(r=>r.buyerStatus==='matched');
  assert.equal(known.buyerName,'<img src=x onerror=alert(1)> 林測試');
  assert.match(known.buyerRef,/^[A-F0-9]{12}$/);
  const missing=report.records.find(r=>r.buyerStatus==='missing');assert.equal(missing.buyerName,'');assert.match(missing.buyerRef,/^[A-F0-9]{12}$/);
  for(const secret of [USER,canonical,'legacy-buyer','row-buyer','missing-buyer'])assert(!JSON.stringify(report).includes(secret));
  const again=await call(path,null,'a');assert.deepEqual(again.records,report.records);
  const other=await call(path,null,'b');assert(!report.records.some(r=>r.buyerRef===other.records[0].buyerRef));
  sql.prepare('UPDATE users SET legacy_line_id=? WHERE line_id=?').run(canonical,USER); // same row matching two columns remains unique
  assert.equal((await call(path,null,'b')).records[0].buyerStatus,'matched');
  sql.prepare('INSERT INTO users(line_id,role,name,point_line_id) VALUES(?,?,?,?)').run('U'+'e'.repeat(32),'user','錯誤的人',canonical);
  const conflict=await call(path,null,'b');assert.equal(conflict.records[0].buyerStatus,'ambiguous');assert.equal(conflict.records[0].buyerName,'');assert.equal(conflict.summary.count,1);
  sql.close();
});

test('sales: owner-only, successful product transactions, Taiwan dates, safe history and no writes',async()=>{
  const {call,sql}=fixture();
  await call('/store',store(),'a');await call('/store',store(),'b');
  const p=(await call('/product',product(),'a')).products[0];
  const other=(await call('/product',product(),'b')).products[0];
  const insert=(actor,id,time,status='succeeded',extra={})=>sql.prepare('INSERT INTO store_cashier_requests(actor_id,request_id,customer_id,fingerprint,status,updated_at) VALUES(?,?,?,?,?,?)')
    .run(actor,crypto.randomUUID(),crypto.randomUUID(),JSON.stringify({productId:id,mode:'redeem',amount:8800,deductPoints:800,raw:'PRIVATE-CUSTOMER',qrHash:'PRIVATE-HASH',...extra}),status,time);
  insert(A,p.id,'2026-09-09 16:00:00'); // Taiwan September 10, exactly midnight
  insert(A,p.id,'2026-09-10 15:59:59');
  insert(A,p.id,'2026-09-09 15:59:59');
  insert(A,p.id,'2026-09-10 16:00:00');
  for(const state of ['pending','sending','unknown','failed'])insert(A,p.id,'2026-09-10 08:00:00',state);
  insert(A,p.id,'2026-09-10 08:00:00','succeeded',{mode:'reward'});
  insert(A,'','2026-09-10 08:00:00');
  insert(B,other.id,'2026-09-10 08:00:00');
  insert(A,other.id,'2026-09-10 08:00:00'); // even incorrect ownership metadata cannot leak another shop
  insert(A,p.id,'2026-09-10 08:00:00','succeeded',{amount:'8800'});
  sql.prepare("INSERT INTO store_cashier_requests VALUES(?,?,?,'broken JSON','succeeded',NULL,CURRENT_TIMESTAMP,?)").run(A,crypto.randomUUID(),'private','2026-09-10 08:00:00');
  sql.prepare("UPDATE store_shop_products SET status='archived',title='Renamed',price_cents=1 WHERE id=?").run(p.id);
  sql.prepare("UPDATE store_shop_stores SET status='draft' WHERE owner_uid=?").run(A);
  const before=sql.prepare('SELECT total_changes() AS n').get().n;
  const path='/sales?start=2026-09-10&end=2026-09-10&userId='+B+'&shop='+other.shop_id;
  assert.equal((await call(path)).status,401);
  assert.equal((await call(path,null,'invalid')).status,401);
  assert.equal((await call(path,null,'c')).status,403);
  const report=await call(path,null,'a');
  assert.equal(report.status,200);
  assert.deepEqual(report.summary,{count:2,amount:17600,points:1600,payable:16000});
  assert.equal(report.records[0].confirmedAt,'2026-09-10T15:59:59Z');
  assert.equal(report.records[0].productTitle,'Renamed'); // amount comes from transaction, never current price
  assert.equal(report.records[0].amount,8800);
  assert.equal(report.hasNext,false);
  assert.doesNotMatch(JSON.stringify(report),/PRIVATE|customer_id|owner_uid|fingerprint|result_json/);
  assert.equal((await call(path,null,'b')).summary.count,1);
  assert.equal(sql.prepare('SELECT total_changes() AS n').get().n,before);
  sql.prepare("UPDATE users SET role='staff' WHERE line_id=?").run(A);
  assert.equal((await call(path,null,'a')).status,403);
  sql.close();
});

test('sales: bounded dates, inclusive leap day, deterministic pages, whole-range totals and empty results',async()=>{
  const {call,sql}=fixture();await call('/store',store(),'a');
  const p=(await call('/product',product(),'a')).products[0];
  for(let i=0;i<45;i++)sql.prepare('INSERT INTO store_cashier_requests(actor_id,request_id,customer_id,fingerprint,status,updated_at) VALUES(?,?,?,?,?,?)')
    .run(A,crypto.randomUUID(),'private',JSON.stringify({productId:p.id,mode:'redeem',amount:100,deductPoints:100}),'succeeded','2028-02-28 16:00:00');
  const query='/sales?start=2028-02-29&end=2028-02-29';
  const pages=await Promise.all([0,1,2,3].map(page=>call(query+'&page='+page,null,'a')));
  assert.deepEqual(pages.map(p=>p.records.length),[20,20,5,0]);
  assert.deepEqual(pages.map(p=>p.hasNext),[true,true,false,false]);
  assert.equal(new Set(pages.flatMap(p=>p.records.map(r=>r.transactionId))).size,45);
  for(const page of pages)assert.deepEqual(page.summary,{count:45,amount:4500,points:4500,payable:0});
  for(const params of ['','start=2026-02-29&end=2026-03-01','start=2026-09-11&end=2026-09-10','start=2026-01-01&end=2027-01-02','start=2026-01-01&end=2026-01-01&page=-1','start=2026-01-01&end=2026-01-01&page=1.5']) {
    assert.equal((await call('/sales?'+params,null,'a')).status,400,params);
  }
  const empty=await call('/sales?start=2026-09-10&end=2026-09-10',null,'a');
  assert.deepEqual(empty.summary,{count:0,amount:0,points:0,payable:0});assert.deepEqual(empty.records,[]);
  assert.equal((await call(query,null,'b')).status,404); // no shop
  sql.close();
});

test('product categories persist, validate and preserve older clients without category',async()=>{
  const {call,sql}=fixture(); await call('/store',store(),'a');
  for(const category of ['食','宿','遊','購','行','服務','製造']) {
    const data=product({category,title:category});
    assert.equal((await call('/product',data,'a')).status,200);
    assert.equal((await call('/product',data,'a')).status,200);
  }
  for(const category of ['其他','<script>',12,{},['食']]) assert.equal((await call('/product',product({category}),'a')).status,400);
  const p=(await call('/manage',null,'a')).products.find(p=>p.category==='食');
  const old={...p,title:'舊版修改'}; delete old.category;
  assert.equal((await call('/product',old,'a')).status,200);
  const updated=(await call('/manage',null,'a')).products.find(x=>x.id===p.id);
  assert.equal(updated.category,'食'); assert.equal(updated.version,p.version+1);
  await call('/store',store(),'b');
  assert.equal((await call('/product',{...updated,category:'購'},'b')).status,409);
  assert.equal((await call('/product',{...p,category:'購'},'a')).status,409);
  await call('/product',product({title:'舊商品'}),'a');
  assert.equal((await call('/manage',null,'a')).products.find(p=>p.title==='舊商品').category,'');
  sql.close();
});

test('industry filter uses store category independently of products, combines search and pagination',async()=>{
  const {call,sql}=fixture();
  for(let i=0;i<43;i++) {
    const id=String(i).padStart(3,'0');
    sql.prepare('INSERT INTO users(line_id,role) VALUES (?,?)').run('uid'+id,'store');
    sql.prepare("INSERT INTO store_shop_stores(id,owner_uid,name,category,status,updated_at) VALUES (?,?,?,?,'active','now')").run(id,'uid'+id,'shop'+id,i===42?'購':'食');
    for(let j=0;j<2;j++)sql.prepare("INSERT INTO store_shop_products(id,shop_id,title,price_cents,status,updated_at,request_key,category) VALUES (?,?,?,100,?,'now',?,'食')").run(id+'p'+j,id,'商品',i===42?'draft':'active',crypto.randomUUID());
  }
  const first=await call('?category='+encodeURIComponent('食')); assert.equal(first.shops.length,40);
  const next=await call('?category='+encodeURIComponent('食')+'&after='+first.next); assert.equal(next.shops.length,2);
  assert.equal(new Set([...first.shops,...next.shops].map(s=>s.id)).size,42);
  assert.equal((await call('?category='+encodeURIComponent('食')+'&q=shop005')).shops.length,1);
  assert.equal((await call('?category='+encodeURIComponent('宿'))).shops.length,0);
  assert.equal((await call('?category=invalid')).status,400);
  sql.prepare("UPDATE store_shop_products SET status='archived' WHERE shop_id='005'").run();
  assert.equal((await call('?category='+encodeURIComponent('食')+'&q=shop005')).shops.length,1);
  sql.prepare("DELETE FROM store_shop_products WHERE shop_id='005'").run();
  assert.equal((await call('?category='+encodeURIComponent('食')+'&q=shop005')).shops.length,1);
  sql.close();
});

test('category migration preserves existing product data and restricts new values',()=>{
  const sql=new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('../migrations/0029_store_shop_catalog.sql',import.meta.url),'utf8'));
  sql.exec("INSERT INTO store_shop_stores(id,owner_uid,name,updated_at) VALUES ('s','u','店家','now'); INSERT INTO store_shop_products(id,shop_id,title,price_cents,updated_at,request_key) VALUES ('p','s','舊商品',880000,'now','key');");
  const before={...sql.prepare('SELECT * FROM store_shop_products').get()};
  sql.exec(readFileSync(new URL('../migrations/0031_store_product_category.sql',import.meta.url),'utf8'));
  const {category,...after}=sql.prepare('SELECT * FROM store_shop_products').get();
  assert.equal(category,''); assert.deepEqual(after,before);
  assert.throws(()=>sql.exec("UPDATE store_shop_products SET category='invalid'"));sql.close();
});

test('store management requires verified token and database role, never payload claims',async()=>{
  const {call,sql}=fixture();
  assert.equal((await call('/store',store())).status,401);
  sql.prepare("UPDATE users SET role='staff' WHERE line_id=?").run(USER);
  assert.equal((await call('/store',store({role:'admin',userId:A}),'c')).status,403);
  assert.equal((await call('/manage',null,'invalid')).status,401);
  assert.equal((await call('/store',store(),'a')).status,200);
  sql.prepare("UPDATE users SET role='staff' WHERE line_id=?").run(A);
  assert.equal((await call('/manage',null,'a')).status,403);
  assert.equal((await call()).shops.length,0);
  sql.close();
});
test('create is explicit, owned by actor and public responses do not expose identity',async()=>{
  const {call,sql}=fixture();
  assert.equal((await call('/manage',null,'a')).shop,null);
  const created=await call('/store',store({owner_uid:B}),'a');
  assert.equal(created.shop.version,1); assert.equal(created.shop.owner_uid,undefined);
  assert.equal(sql.prepare('SELECT owner_uid FROM store_shop_stores').get().owner_uid,A);
  assert.equal((await call()).shops[0].owner_uid,undefined);
  assert.equal((await call('/manage',null,'b')).shop,null);
  assert.equal((await call('/store',store(),'a')).status,409);
  sql.close();
});
test('cross-shop product updates and stale updates cannot overwrite',async()=>{
  const {call,sql}=fixture();
  await call('/store',store(),'a'); await call('/store',store(),'b');
  const created=await call('/product',product(),'a'); const p=created.products[0];
  assert.equal((await call('/product',{...p,title:'stolen'},'b')).status,409);
  assert.equal((await call('/product',{...p,title:'new'},'a')).status,200);
  assert.equal((await call('/product',{...p,title:'stale'},'a')).status,409);
  assert.equal((await call('/manage',null,'a')).products[0].title,'new');
  sql.close();
});
test('product retries are idempotent and no private retry keys are exposed',async()=>{
  const {call,sql}=fixture(); await call('/store',store(),'a');
  const data=product(); await call('/product',data,'a'); const retry=await call('/product',data,'a');
  assert.equal(retry.products.length,1); assert.equal(retry.products[0].request_key,undefined);
  assert.equal((await call('/product',{...data,title:'different retry'},'a')).status,409);
  sql.close();
});
test('draft and archived products are hidden and draft stores are not public',async()=>{
  const {call,sql}=fixture(); const s=(await call('/store',store(),'a')).shop;
  await call('/product',product({status:'draft'}),'a');
  const p=(await call('/product',product(),'a')).products.find(p=>p.status==='active');
  assert.equal((await call('?shop='+s.id)).products.length,1);
  await call('/product',{...p,status:'archived'},'a');
  assert.equal((await call('?shop='+s.id)).products.length,0);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM store_shop_products').get().n,2);
  assert.equal((await call('/store',{...s,status:'draft'},'a')).status,200);
  assert.equal((await call('?shop='+s.id)).status,404);
  assert.equal((await call()).shops.length,0); sql.close();
});
test('input validation rejects hostile URLs, invalid prices and discount limits',()=>{
  for(const url of ['javascript:alert(1)','data:image/png;base64,AA','http://example.com/x','https://user:pass@example.com/x']) assert.throws(()=>normalizeStore(store({image_url:url})));
  for(const n of [-1,NaN,Infinity,1.5,'123']) assert.throws(()=>normalizeProduct(product({price_cents:n})));
  assert.throws(()=>normalizeProduct(product({redeem_type:'percent',redeem_value:101})));
  assert.throws(()=>normalizeProduct(product({redeem_type:'none',redeem_value:1})));
  assert.throws(()=>normalizeStore(store({name:'x'.repeat(81)})));
  assert.equal(normalizeStore(store()).description,'第一行\n第二行');
});
test('malformed or oversized data and unknown methods fail safely',async()=>{
  const {call,sql}=fixture(); await call('/store',store(),'a');
  assert.equal((await call('/product',product({description:'x'.repeat(17000)}),'a')).status,413);
  assert.equal((await call('/checkout',{},'a')).status,404); sql.close();
});
test('public catalog pagination never loses a store and filters search',async()=>{
  const {call,sql}=fixture();
  const insertUser=sql.prepare('INSERT INTO users(line_id,role) VALUES (?,?)');
  const insertShop=sql.prepare("INSERT INTO store_shop_stores(id,owner_uid,name,category,status,updated_at) VALUES (?,?,?,'food','active','now')");
  for(let i=0;i<42;i++){const id=String(i).padStart(3,'0');insertUser.run('uid'+id,'store');insertShop.run(id,'uid'+id,'name'+id);}
  const first=await call(); assert.equal(first.shops.length,40);
  const next=await call('?after='+first.next); assert.equal(next.shops.length,2);
  assert.equal((await call('?q=name005')).shops.length,1);sql.close();
});
test('purchase mode migration preserves legacy fields and defaults to in-store',()=>{
  const sql=new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('../migrations/0029_store_shop_catalog.sql',import.meta.url),'utf8'));
  sql.exec("INSERT INTO store_shop_stores(id,owner_uid,name,updated_at) VALUES('s','u','店','now'); INSERT INTO store_shop_products(id,shop_id,title,price_cents,updated_at,request_key) VALUES('p','s','舊商品',880000,'now','key');");
  const before={...sql.prepare('SELECT * FROM store_shop_products').get()};
  sql.exec(readFileSync(new URL('../migrations/0035_store_product_purchase_mode.sql',import.meta.url),'utf8'));
  const {purchase_mode,...after}=sql.prepare('SELECT * FROM store_shop_products').get();
  assert.equal(purchase_mode,'in_store');assert.deepEqual(after,before);
  assert.throws(()=>sql.exec("UPDATE store_shop_products SET purchase_mode='both'"));sql.close();
});

test('sales channel persists, rejects invalid values, and legacy clients preserve selection',async()=>{
  const {call,sql}=fixture();const s=(await call('/store',store(),'a')).shop;
  const p=(await call('/product',product(),'a')).products[0];assert.equal(p.purchase_mode,'in_store');
  const online=(await call('/product',{...p,purchase_mode:'online'},'a')).products[0];assert.equal(online.purchase_mode,'online');
  assert.equal((await call('?shop='+s.id)).products[0].purchase_mode,'online');
  const {purchase_mode,...legacy}=online;
  const saved=(await call('/product',{...legacy,title:'舊版改名'},'a')).products[0];assert.equal(saved.purchase_mode,'online');
  assert.equal((await call('/product',{...online,purchase_mode:'in_store'},'a')).status,409);
  assert.equal((await call('/product',{...saved,purchase_mode:'in_store'},'b')).status,400);
  for(const value of ['both','',null,1])assert.equal((await call('/product',product({purchase_mode:value}),'a')).status,400);
  assert.equal((await call('/product',{...saved,purchase_mode:'in_store'},'a')).products[0].purchase_mode,'in_store');sql.close();
});

test('store version conflicts preserve newer data',async()=>{
  const {call,sql}=fixture(); const s=(await call('/store',store(),'a')).shop;
  assert.equal((await call('/store',{...s,name:'new'},'a')).status,200);
  assert.equal((await call('/store',{...s,name:'stale'},'a')).status,409);
  assert.equal((await call('/manage',null,'a')).shop.name,'new'); sql.close();
});

test('initial full shop imports only own active standard card and keeps draft private after save',async t=>{
 const {call,sql}=fixture();t.after(()=>sql.close());
 sql.exec("CREATE TABLE app_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL)");
 sql.exec("CREATE TABLE card_contacts(row_id TEXT,line_id TEXT,owner_user_id TEXT,profile_user_id TEXT,source_type TEXT,company_name TEXT,address TEXT,mobile TEXT,office_phone TEXT,fax TEXT,services TEXT,custom_config TEXT,image_url TEXT,tax_id TEXT,archived_at TEXT,merged_into_row_id TEXT,updated_at TEXT)");
 const insert=sql.prepare("INSERT INTO card_contacts(row_id,profile_user_id,source_type,company_name,services,office_phone,tax_id,custom_config,archived_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)");
 for(const [id,owner,type,archived]of [['CARD_STD_other',B,'self_profile',''],['scan',A,'scan',''],['CARD_STD_archived',A,'self_profile','old'],['CARD_STD_empty','','self_profile',''],['CARD_POSTER_2',A,'self_profile','']]){
   insert.run(id,owner,type,'無關店面','其他資料','','','{}',archived,'2');
 }
 insert.run('CARD_STD_1',A,'self_profile','合成商行','手作陶器','03-3151679 / FAX 03-3150997','12345678','{"imgUrl":"https://example.test/card.jpg"}','','1');
 const path='/manage?card_prefill=1';
 assert.equal((await call(path)).status,401);
 assert.equal((await call(path,null,'b')).card_prefill,undefined);
 const draft=await call(path+'&owner_uid='+B,null,'a');assert.equal(draft.shop,null);
 assert.deepEqual(draft.card_prefill,{name:'合成商行',description:'手作陶器',address:'',phone:'033151679',tax_id:'12345678',image_url:'https://example.test/card.jpg'});
 assert.equal((await call('/manage',null,'a')).card_prefill,undefined);
 assert.equal(sql.prepare('SELECT count(*) n FROM store_shop_stores').get().n,0);
 const saved=await call('/store',store({name:'自訂店名',status:'draft'}),'a');
 assert.equal(saved.shop.status,'draft');assert.equal((await call('?shop='+saved.shop.id)).status,404);
 const reopened=await call(path,null,'a');assert.equal(reopened.card_prefill,undefined);assert.equal(reopened.shop.name,'自訂店名');
 const imported=await call('/my-card?owner_uid='+B,null,'a');
 assert.deepEqual(imported.card,draft.card_prefill);
 assert.equal((await call('/my-card')).status,401);assert.equal((await call('/my-card',null,'b')).status,403);
 assert.equal(sql.prepare('SELECT name FROM store_shop_stores WHERE owner_uid=?').get(A).name,'自訂店名');
 sql.prepare("INSERT INTO app_meta VALUES(?,'enabled')").run('store_shop_card_import:'+B);
 const granted=await call(path,null,'b');assert.equal(granted.can_import_own_card,true);assert.equal(granted.cooperation_plan.id,'admin');
 assert.equal(granted.card_prefill.name,'無關店面');
 assert.equal((await call('/my-card?owner_uid='+A,null,'b')).card.name,'無關店面');
 sql.prepare("UPDATE users SET role='admin' WHERE line_id=?").run(USER);
 assert.equal((await call(path+'&owner_uid='+B,null,'c')).can_import_own_card,false);
 assert.equal((await call('/my-card?owner_uid='+B,null,'c')).status,403);
 sql.prepare("UPDATE users SET role='redeem' WHERE line_id=?").run(B);
 assert.equal((await call('/my-card',null,'b')).status,403);
 sql.prepare('UPDATE users SET role=? WHERE line_id=?').run('redeem',A);
 assert.equal((await call('/my-card',null,'a')).status,403);
});
