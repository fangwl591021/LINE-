import {test} from 'node:test';
test('CVS profiles save without a residential address and remain self-only',async t=>{
 const f=fixture(t);
 for(const [index,carrier] of ['FAMILY','SEVEN'].entries()){
  const data=buyerProfile({version:index,carrier,store_info:carrier+' 123456 測試門市 測試路2號',city:'',district:'',address:''});
  const saved=await f.call('/buyer-profile',data);assert.equal(saved.status,200);
  assert.equal(saved.profile.carrier,carrier);assert.equal(saved.profile.store_info,data.store_info);
  assert.equal(saved.profile.address,'');
  assert.equal((await f.call('/buyer-profile',null,'d')).profile,null);
 }
 assert.equal((await f.call('/buyer-profile')).profile.carrier,'SEVEN');
 for(const extra of [{carrier:'UNKNOWN'},{carrier:'FAMILY',store_info:''},{carrier:'SEVEN',store_info:'x'.repeat(121)},{carrier:'SEVEN',store_info:'x\nY'}]){
  assert.equal((await f.call('/buyer-profile',buyerProfile({version:2,...extra}))).status,400);
 }
 assert.equal((await f.call('/buyer-profile')).profile.version,2);
});
test('CVS preference supplies an order snapshot but later profile edits do not change it',async t=>{
 const f=fixture(t);await f.setup();
 const {profile}=await f.call('/buyer-profile',buyerProfile({carrier:'FAMILY',store_info:'123456 全家測試店 測試路2號',city:'',district:'',address:''}));
 const payload=cart({customer:{...profile,note:''}});
 const quote=await f.call('/quote',payload);assert.equal(quote.status,200);
 const created=await f.call('/orders',{...payload,quote_hash:quote.quote_hash,request_key:crypto.randomUUID()});
 assert.equal(created.status,200);assert.equal(created.order.snapshot.customer.carrier,'FAMILY');
 await f.call('/buyer-profile',{...profile,consent:true,carrier:'SEVEN',store_info:'654321 7-11 測試店'});
 const history=await f.call('/orders');assert.equal(history.orders[0].snapshot.customer.store_info,profile.store_info);
 assert.equal(history.orders[0].snapshot.customer.carrier,'FAMILY');
});
test('delivery migration preserves existing postal profiles',t=>{
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec(readFileSync(new URL('../migrations/0037_store_buyer_profiles.sql',import.meta.url),'utf8'));
 sql.prepare('INSERT INTO store_buyer_profiles(owner_uid,name,phone,city,district,address,updated_at,consented_at) VALUES(?,?,?,?,?,?,?,?)').run('test','舊資料','0912345678','新北市','板橋區','原地址','now','now');
 sql.exec(readFileSync(new URL('../migrations/0038_store_buyer_delivery.sql',import.meta.url),'utf8'));
 const row=sql.prepare('SELECT * FROM store_buyer_profiles').get();
 assert.equal(row.address,'原地址');assert.equal(row.carrier,'POST');assert.equal(row.store_info,'');assert.equal(row.version,1);
});
const buyerProfile=(extra={})=>({version:0,consent:true,name:'網購小林',phone:'0912345678',email:'buyer@example.test',postal_code:'220',city:'新北市',district:'板橋區',address:'測試路1號2樓',...extra});
test('private buyer profile is self-only, opt-in and usable without enabling checkout',async t=>{
 const f=fixture(t);delete f.env.STORE_COMMERCE_ENABLED;
 assert.equal((await f.call('/buyer-profile',null,null)).status,401);
 assert.equal((await f.call('/buyer-profile',null,'bad')).status,401);
 assert.equal((await f.call('/buyer-profile')).profile,null);
 assert.equal((await f.call('/buyer-profile',buyerProfile({consent:false}))).status,400);
 const result=await f.call('/buyer-profile',buyerProfile({owner_uid:D,userId:D,role:'admin'}));assert.equal(result.status,200);
 assert.equal(result.profile.name,'網購小林');assert.equal(result.profile.version,1);
 assert(!('owner_uid' in result.profile));assert(!('consented_at' in result.profile));
 assert.equal((await f.call('/buyer-profile?owner_uid='+C,null,'d')).profile,null);
 assert.equal((await f.call('/buyer-profile?owner_uid='+C,null,'a')).profile,null);
 assert.equal(f.sql.prepare('SELECT owner_uid FROM store_buyer_profiles').get().owner_uid,C);
 assert.equal(f.sql.prepare('SELECT name FROM users WHERE line_id=?').get(C).name,'買家小陳');
 assert.equal((await f.call('/quote',cart())).status,503);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM store_commerce_orders').get().n,0);
});
test('buyer profile versions reject stale and simultaneous saves without overwriting',async t=>{
 const f=fixture(t);
 const results=await Promise.all(['甲','乙'].map(name=>f.call('/buyer-profile',buyerProfile({name}))));
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const p=(await f.call('/buyer-profile')).profile;
 const updated=await f.call('/buyer-profile',{...p,consent:true,name:'新資料'});assert.equal(updated.profile.version,2);
 assert.equal((await f.call('/buyer-profile',{...p,consent:true,name:'舊視窗'})).status,409);
 assert.equal((await f.call('/buyer-profile')).profile.name,'新資料');
 assert.equal(f.sql.prepare('SELECT count(*) n FROM store_buyer_profiles').get().n,1);
});
test('buyer profile validates contact, address, consent, version and bounded input',async t=>{
 const f=fixture(t);
 for(const extra of [{name:''},{phone:'123'},{email:'bad'},{postal_code:'1'},{city:''},{district:''},{address:''},{address:'a'.repeat(201)},{name:'x\nY'},{consent:'true'},{version:-1},{version:1.2}]){
  assert.equal((await f.call('/buyer-profile',buyerProfile(extra))).status,400,JSON.stringify(extra));
 }
 assert.equal((await f.call('/buyer-profile',buyerProfile({junk:'x'.repeat(21000)}))).status,413);
 const saved=await f.call('/buyer-profile',buyerProfile({phone:'+886 912-345-678'}));assert.equal(saved.profile.phone,'0912345678');
});
test('changing saved buyer profile never rewrites an existing order snapshot',async t=>{
 const f=fixture(t);await f.setup();
 await f.call('/buyer-profile',buyerProfile());
 const order=await f.order();const original=JSON.stringify(order.order.snapshot);
 await f.call('/buyer-profile',buyerProfile({version:1,name:'後來改名',address:'另個地址'}));
 const history=await f.call('/orders');assert.equal(JSON.stringify(history.orders[0].snapshot),original);
 assert.equal(history.orders[0].snapshot.buyer.name,'購買小陳');
});
test('merchant role matrix denies tenant and unknown roles for settings, order management and fulfillment',async t=>{
 const f=fixture(t);await f.setup();const {order}=await f.order();
 for(const role of ['store','admin','店長','總管']){
  f.sql.prepare('UPDATE users SET role=? WHERE line_id=?').run(role,A);
  assert.equal((await f.call('/settings',null,'a')).status,200,role);
 }
 for(const role of ['tenant','租戶','user','staff','manager','',null]){
  f.sql.prepare('UPDATE users SET role=? WHERE line_id=?').run(role,A);
  assert.equal((await f.call('/settings',null,'a')).status,403,role);
  assert.equal((await f.call('/settings',{role:'admin'},'a')).status,403,role);
  assert.equal((await f.call('/orders?scope=merchant',null,'a')).status,403,role);
  for(const action of ['verify_remittance','ship','complete'])assert.equal((await f.act(order,action,{},'a')).status,403,role+action);
  assert.equal((await f.call('/quote',cart())).status,404,role);
  assert.equal((await f.call('/orders',null,'a')).status,200,'customer history remains available');
 }
 assert.equal(f.sql.prepare('SELECT count(*) n FROM store_commerce_events').get().n,0);
 assert.equal(f.sql.prepare('SELECT payment_status FROM store_commerce_orders').get().payment_status,'pending');
});
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleStoreCommerce} from '../worker/store-commerce.mjs';
import {deliverStoreOrderLineNotices} from '../worker/store-order-line-notices.mjs';
import {deliverStoreOrderSaleEmail} from '../worker/store-order-sale-email.mjs';

const A='U'+'a'.repeat(32),B='U'+'b'.repeat(32),C='U'+'c'.repeat(32),D='U'+'d'.repeat(32);
function fixture(t) {
  const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
  sql.exec('PRAGMA foreign_keys=ON; CREATE TABLE users(line_id TEXT PRIMARY KEY,role TEXT,name TEXT);');
  for(const [uid,role,name] of [[A,'store','甲店長'],[B,'admin','乙店長'],[C,'user','買家小陳'],[D,'user','另一買家']])sql.prepare('INSERT INTO users VALUES(?,?,?)').run(uid,role,name);
  for(const file of ['0029_store_shop_catalog.sql','0031_store_product_category.sql','0034_store_commerce.sql','0035_store_product_purchase_mode.sql','0064_store_product_shipping.sql','0037_store_buyer_profiles.sql','0038_store_buyer_delivery.sql','0062_store_commerce_points.sql'])sql.exec('BEGIN;'+readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8')+';COMMIT;');
  for(const [id,uid] of [['shop-a',A],['shop-b',B]])sql.prepare("INSERT INTO store_shop_stores(id,owner_uid,name,status,updated_at) VALUES(?,?,?,'active','2026-09-10')").run(id,uid,id);
  for(const [id,shop] of [['p-a','shop-a'],['p-b','shop-b']])sql.prepare("INSERT INTO store_shop_products(id,shop_id,title,price_cents,status,updated_at,request_key) VALUES(?,?,?,880000,'active','2026-09-10',?)").run(id,shop,'眼鏡 '+id,id);
  sql.exec("UPDATE store_shop_products SET purchase_mode='online'");
  const hooks={};
  const db={prepare(query){return {bind(...args){return {
    sync(){if(hooks.beforeRun)hooks.beforeRun(query);const out=sql.prepare(query).run(...args);return {meta:{changes:Number(out.changes)}};},
    async run(){return this.sync();},async first(){return sql.prepare(query).get(...args)||null;},async all(){return {results:sql.prepare(query).all(...args)};}
  };}};},async batch(statements){sql.exec('BEGIN');try{const results=statements.map((s,i)=>{if(i===1&&hooks.failBatch)throw new Error('test batch failure');return s.sync();});sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}}};
  const env={ACTMASTER_DB:db,STORE_COMMERCE_ENABLED:'true'};
  const fetcher=async(url,options)=>{assert.equal(url,'https://api.line.me/v2/profile');const id={a:A,b:B,c:C,d:D}[options.headers.Authorization.slice(7)];return id?Response.json({userId:id}):new Response('',{status:401});};
  async function call(path,data,token='c') {
    const response=await handleStoreCommerce(new Request('https://example.test/v1/store-commerce'+path,{method:data?'POST':'GET',headers:token?{Authorization:'Bearer '+token}:{},body:data?JSON.stringify(data):undefined}),env,fetcher);
    return {status:response.status,...await response.json()};
  }
  const setup=async()=>{for(const token of ['a','b'])assert.equal((await call('/settings',config(),token)).status,200);};
  async function order(extra={},token='c'){const input={...cart(),...extra};const quote=await call('/quote',input,token);assert.equal(quote.status,200,quote.error);const data={...input,quote_hash:quote.quote_hash,request_key:crypto.randomUUID()};const result=await call('/orders',data,token);assert.equal(result.status,200,result.error);return {...result,data};}
  const act=(o,action,extra={},token='c')=>call('/orders/action',{order_id:o.id,version:o.version,request_key:crypto.randomUUID(),action,...extra},token);
  return {sql,db,env,hooks,call,setup,order,act};
}
const config=(extra={})=>({version:0,enabled:true,bank_name:'測試銀行',bank_code:'004',bank_holder:'測試店',bank_account:'123456789012',shipping_fee_cents:6000,free_shipping_cents:1000000,...extra});
const cart=(extra={})=>({shipping_rule_version:2,shop_id:'shop-a',items:[{id:'p-a',quantity:1}],payment_method:'REMITTANCE',points_used:0,buyer:{name:'購買小陳',phone:'0912345678',email:''},customer:{postal_code:'100',city:'台北市',district:'中正區',name:'收件小林',phone:'0912345678',carrier:'POST',address:'100 台北市測試路1號',store_info:'',note:''},...extra});

test('merchant entry reads its own settings without a shop list and offers a read-only retry',async t=>{
  const {mountCommerce}=await import('../js/modules/store-commerce.js');
  const f=fixture(t);await f.setup();
  const panel={innerHTML:'',querySelectorAll:()=>[],querySelector:s=>s==='.commerce-error'?{scrollIntoView(){}}:null};
  const host={isConnected:true,querySelector:()=>panel};
  const calls=[];
  let actor='b',unavailable=false;
  const substitute=(key,value)=>{
    const previous=Object.getOwnPropertyDescriptor(globalThis,key);
    t.after(()=>previous?Object.defineProperty(globalThis,key,previous):delete globalThis[key]);
    globalThis[key]=value;
  };
  substitute('window',{liff:{isLoggedIn:()=>true,getAccessToken:()=>actor}});
  substitute('document',{getElementById:()=>true});
  substitute('fetch',async(url,options)=>{
    const path=new URL(url).pathname.slice('/v1/store-commerce'.length);
    calls.push([options.method,path]);
    if(unavailable&&path==='/settings')return Response.json({error:'暫時無法使用'},{status:503});
    const data=await f.call(path,null,actor);
    return Response.json(data,{status:data.status});
  });
  const open=()=>mountCommerce(host,{base:'https://example.test',mode:'merchant',shop:{status:'active'},isCurrent:()=>true});
  await open();
  assert.deepEqual(calls,[['GET','/capabilities'],['GET','/settings']]);
  assert.match(panel.innerHTML,/本店收款與寄送/);
  assert.match(panel.innerHTML,/紅包獎項專區/);
  actor='a';unavailable=true;await open();
  assert.doesNotMatch(panel.innerHTML,/驗證線上商城設定|bank_account/);
  assert.match(panel.innerHTML,/重新載入設定/);
  unavailable=false;
  await panel.onclick({stopPropagation(){},target:{closest:()=>({dataset:{commerce:'retry-settings'}})}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(panel.innerHTML,/本店收款與寄送/);
  assert.match(panel.innerHTML,/紅包獎項專區/);
  f.sql.prepare("UPDATE users SET role='redeem' WHERE line_id=?").run(A);
  await open();
  assert.match(panel.innerHTML,/本店收款與寄送/);
  assert.doesNotMatch(panel.innerHTML,/紅包獎項專區/);
  assert.ok(calls.every(([method])=>method==='GET'));
});

const orderEmailPath='/order-email/settings';
function installSaleEmail(f) {
  for(const file of ['0103_store_shopline.sql','0105_store_order_sale_email.sql']){
    f.sql.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
  }
  f.env.FULL_APPLICATION_EMAIL_FROM='no-reply@example.test';
  return f.sql.prepare('SELECT order_id,audience,state FROM store_order_sale_email_jobs ORDER BY audience');
}

test('sale email settings belong to the current vendor owner and reject stale or invalid saves',async t=>{
  const f=fixture(t);
  installSaleEmail(f);
  assert.equal((await f.call(orderEmailPath,null,'')).status,401);
  assert.equal((await f.call(orderEmailPath,null,'c')).status,403);
  assert.deepEqual((await f.call(orderEmailPath,null,'a')).settings,{email:'',version:0});
  assert.equal((await f.call(orderEmailPath,{email:'bad,another@example.test',version:0},'a')).status,400);
  const saved=await f.call(orderEmailPath,{email:'shop@EXAMPLE.test',version:0},'a');
  assert.deepEqual(saved.settings,{email:'shop@example.test',version:1});
  assert.deepEqual((await f.call(orderEmailPath+'?shop=shop-a',null,'b')).settings,{email:'',version:0});
  assert.equal((await f.call(orderEmailPath,{email:'shop@example.test',version:0},'a')).status,409);
  assert.deepEqual((await f.call(orderEmailPath,{email:'shop@example.test',version:1},'a')).settings,saved.settings);
  assert.deepEqual((await f.call(orderEmailPath,{email:'',version:1},'a')).settings,{email:'',version:2});
});

test('paid remittance queues exactly one email per side after confirmation without backfilling',async t=>{
  const f=fixture(t);await f.setup();
  const buyer={...cart().buyer,email:'buyer@example.test'};
  const pay=async order=>{
    const reported=(await f.act(order,'report_remittance',{last5:'12345'})).order;
    return f.act(reported,'verify_remittance',{received_cents:order.total_cents,confirmed:true},'a');
  };
  assert.equal((await pay((await f.order({buyer})).order)).order.payment_status,'paid');
  const jobs=installSaleEmail(f);
  assert.deepEqual(jobs.all(),[]);
  await f.call(orderEmailPath,{email:'vendor@example.test',version:0},'a');
  const {order}=await f.order({buyer});
  const reported=(await f.act(order,'report_remittance',{last5:'12345'})).order;
  assert.deepEqual(jobs.all(),[]);
  const verify={action:'verify_remittance',order_id:order.id,version:reported.version,request_key:crypto.randomUUID(),
    received_cents:order.total_cents,confirmed:true};
  f.hooks.failBatch=true;
  assert.equal((await f.call('/orders/action',verify,'a')).status,503);
  delete f.hooks.failBatch;
  assert.deepEqual(jobs.all(),[]);
  for(const result of await Promise.all([f.call('/orders/action',verify,'a'),f.call('/orders/action',verify,'a')]))assert.equal(result.status,200);
  const sent=[];
  f.env.FULL_APPLICATION_EMAIL={send:async email=>{sent.push(email);return {messageId:'accepted-'+sent.length};}};
  await Promise.all([deliverStoreOrderSaleEmail(f.env),deliverStoreOrderSaleEmail(f.env)]);
  await deliverStoreOrderSaleEmail(f.env);
  assert.equal(sent.length,2);
  assert.deepEqual(jobs.all().map(row=>[row.audience,row.state]),[['buyer','submitted'],['merchant','submitted']]);
  for(const [to,section] of [['buyer@example.test','online-orders'],['vendor@example.test','online-manage']]){
    const email=sent.find(mail=>mail.to===to);
    const link=new URL(email.text.split('\n').at(-1));
    assert.equal(link.searchParams.get('shopSection'),section);
    assert.equal(link.searchParams.get('commerceOrder'),order.id);
    assert.doesNotMatch(email.text,/購買小陳|收件小林|0912345678/);
  }
});

test('sale email skips an old store address, retries an explicit rejection and avoids uncertain resend',async t=>{
  const f=fixture(t);await f.setup();
  const jobs=installSaleEmail(f);
  await f.call(orderEmailPath,{email:'old@example.test',version:0},'a');
  const pay=async()=>{
    const {order}=await f.order({buyer:{...cart().buyer,email:'buyer@example.test'}});
    const reported=(await f.act(order,'report_remittance',{last5:'12345'})).order;
    assert.equal((await f.act(reported,'verify_remittance',{received_cents:order.total_cents,confirmed:true},'a')).status,200);
  };
  await pay();
  await f.call(orderEmailPath,{email:'new@example.test',version:1},'a');
  const sent=[];
  f.env.FULL_APPLICATION_EMAIL={send:async email=>{
    sent.push(email.to);
    if(sent.length===1)throw Object.assign(Error(),{code:'E_RATE_LIMIT_EXCEEDED'});
    throw Error('transport unknown');
  }};
  const now=Math.ceil(Date.now()/1000);
  await deliverStoreOrderSaleEmail(f.env,now);
  assert.deepEqual(jobs.all().map(row=>[row.audience,row.state]),[['buyer','pending'],['merchant','skipped']]);
  for(const time of [now+121,now+5000])await deliverStoreOrderSaleEmail(f.env,time);
  assert.deepEqual(jobs.all().map(row=>row.state),['uncertain','skipped']);
  assert.deepEqual(sent,['buyer@example.test','buyer@example.test']);
});

function installOrderNotices(f) {
  f.sql.exec(readFileSync(new URL('../migrations/0099_store_order_line_notices.sql',import.meta.url),'utf8'));
  installBuyerOrderNotices(f);
  f.env.LINE_CHANNEL_ACCESS_TOKEN='synthetic-token';
  return f.sql.prepare('SELECT * FROM store_order_line_notices ORDER BY order_id');
}

function installBuyerOrderNotices(f) {
  f.sql.exec(readFileSync(new URL('../migrations/0100_store_order_buyer_line_notices.sql',import.meta.url),'utf8'));
}
const buyerNotice = (f,id) => f.sql.prepare('SELECT * FROM store_order_buyer_line_notices WHERE order_id=?').get(id);

test('new order notifies the shop owner and authenticated buyer with separate links and retries',async t=>{
  const f=fixture(t);await f.setup();
  await f.order();
  const jobs=installOrderNotices(f);
  assert.equal(jobs.all().length,0);
  await f.order({shop_id:'shop-b',items:[{id:'p-b',quantity:1}]}); // A separate admin account is not a full-plan store.
  f.sql.prepare("UPDATE users SET role='redeem' WHERE line_id=?").run(B);
  await f.order({shop_id:'shop-b',items:[{id:'p-b',quantity:1}]});
  f.sql.prepare("UPDATE users SET role='店長' WHERE line_id=?").run(B);
  const created=await f.order({shop_id:'shop-b',items:[{id:'p-b',quantity:1}],owner_uid:A,buyer_uid:D,recipient_uid:D});
  assert.equal((await f.call('/orders',created.data)).order.id,created.order.id);
  assert.deepEqual(jobs.all().map(job=>[job.order_id,job.owner_uid]),[[created.order.id,B]]);

  const calls=[];
  const fetcher=async(url,request)=>{calls.push({url,...request});return new Response('{}');};
  await Promise.all([deliverStoreOrderLineNotices(f.env,fetcher),deliverStoreOrderLineNotices(f.env,fetcher)]);
  assert.equal(calls.length,2);
  const buyer=buyerNotice(f,created.order.id);
  assert.equal(buyer.buyer_uid,C);
  assert.match(buyer.retry_key,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(buyer.retry_key,created.order.id);
  for(const [uid,section,key] of [[B,'online-manage',created.order.id],[C,'online-orders',buyer.retry_key]]){
    const sent=calls.find(call=>JSON.parse(call.body).to===uid);
    assert.equal(sent.url,'https://api.line.me/v2/bot/message/push');
    assert.equal(sent.headers['X-Line-Retry-Key'],key);
    const push=JSON.parse(sent.body);
    const message=push.messages[0];
    assert.equal(message.type,'flex');
    assert(message.contents.body.contents.some(item=>item.text==='shop-b'));
    const buttons=message.contents.footer.contents;
    const target=new URL(buttons[0].action.uri);
    assert.equal(target.searchParams.get('shopSection'),section);
    assert.equal(target.searchParams.get('commerceOrder'),created.order.id);
    assert.deepEqual(buttons.map(button=>button.action.label),uid===B?['查詢出貨狀況','標記已出貨','取消訂單']:['查詢出貨狀況']);
    if(uid===B)assert.deepEqual(buttons.slice(1).map(button=>new URL(button.action.uri).searchParams.get('commerceAction')),['ship','cancel']);
    assert.doesNotMatch(sent.body,/0912345678|購買小陳|123456789012/);
  }
  assert.equal(jobs.get().status,'sent');
  assert.equal(buyer.status,'sent');
  assert.equal((await f.call('/orders?scope=merchant',null,'a')).orders.some(order=>order.id===created.order.id),false);
  assert.equal((await f.call('/orders',null,'d')).orders.some(order=>order.id===created.order.id),false);
});

test('buyer migration leaves existing seller jobs and retry keys intact without backfilling',async t=>{
  const f=fixture(t);await f.setup();
  f.sql.exec(readFileSync(new URL('../migrations/0099_store_order_line_notices.sql',import.meta.url),'utf8'));
  const {order}=await f.order();
  f.sql.prepare('UPDATE store_order_line_notices SET attempts=1,target_url=? WHERE order_id=?')
    .run('https://liff.line.me/111-legacy?shopSection=online-manage',order.id);
  installBuyerOrderNotices(f);
  assert.equal(buyerNotice(f,order.id),undefined);
  f.env.LINE_CHANNEL_ACCESS_TOKEN='synthetic-token';
  const calls=[];
  await deliverStoreOrderLineNotices(f.env,async(_url,request)=>{
    calls.push(request);return new Response('{}');
  });
  assert.equal(calls.length,1);
  assert.equal(calls[0].headers['X-Line-Retry-Key'],order.id);
  assert.equal(JSON.parse(calls[0].body).to,A);
  assert.equal(JSON.parse(calls[0].body).messages[0].type,'template');
});

test('seller and buyer read the same live order status with self-only access and eligible cancellations',async t=>{
  const f=fixture(t);await f.setup();
  const {order}=await f.order();
  const buyer='/orders/detail?scope=buyer&order_id='+order.id;
  const seller='/orders/detail?scope=merchant&order_id='+order.id;
  assert.equal((await f.call(buyer,null,'d')).status,404);
  assert.equal((await f.call(seller,null,'b')).status,404);
  assert.equal((await f.call(buyer,null,null)).status,401);
  assert.equal((await f.call(seller,null,'a')).order.id,order.id);
  assert.equal((await f.act(order,'cancel_merchant',{},'a')).status,400);
  assert.equal((await f.act(order,'cancel_merchant',{confirmed:true},'b')).status,404);
  assert.equal((await f.act(order,'cancel_merchant',{confirmed:true},'a')).order.payment_status,'cancelled');
  assert.equal((await f.call(buyer)).order.payment_status,'cancelled');
  const next=(await f.order()).order;
  const reported=(await f.act(next,'report_remittance',{last5:'12345'})).order;
  assert.equal((await f.act(reported,'cancel_merchant',{confirmed:true},'a')).status,409);
  const paid=(await f.act(reported,'verify_remittance',{received_cents:reported.total_cents,confirmed:true},'a')).order;
  const shipped=(await f.act(paid,'ship',{tracking_number:'FIXTURE-TRACK'},'a')).order;
  assert.equal(shipped.fulfillment_status,'shipped');
  const tracked=await f.call('/orders/detail?scope=buyer&order_id='+next.id);
  assert.equal(tracked.order.tracking_number,'FIXTURE-TRACK');
  assert.equal(tracked.order.fulfillment_status,'shipped');
});

test('the notification uses the existing effective owner view after an account consolidation',async t=>{
  const f=fixture(t);await f.setup();
  f.sql.exec(`CREATE TABLE IF NOT EXISTS member_identity_consolidations(source_uid TEXT PRIMARY KEY,canonical_uid TEXT NOT NULL);
    CREATE VIEW IF NOT EXISTS store_effective_owners AS
    SELECT s.id AS shop_id,s.owner_uid AS original_owner_uid,COALESCE(c.canonical_uid,s.owner_uid) AS manager_uid
    FROM store_shop_stores s LEFT JOIN member_identity_consolidations c ON c.source_uid=s.owner_uid;`);
  const jobs=installOrderNotices(f);
  f.sql.prepare("UPDATE users SET role='store' WHERE line_id=?").run(D);
  f.sql.prepare('INSERT INTO member_identity_consolidations(source_uid,canonical_uid) VALUES(?,?)').run(A,D);
  const created=await f.order();
  assert.equal(jobs.get().order_id,created.order.id);
  assert.equal(jobs.get().owner_uid,D);
  const recipients=[];
  await deliverStoreOrderLineNotices(f.env,async(_url,request)=>{
    recipients.push(JSON.parse(request.body).to);return new Response('{}');
  });
  assert.deepEqual(recipients.sort(),[C,D]);
});

test('pending debit waits, retries preserve LINE key and destination, and cancelled or reassigned shops do not send',async t=>{
  const f=fixture(t);await f.setup();
  const jobs=installOrderNotices(f);
  const {order}=await f.order();
  f.sql.prepare("UPDATE store_commerce_orders SET points_status='unknown' WHERE id=?").run(order.id);
  const cancelled=(await f.order()).order;
  assert.equal((await f.act(cancelled,'cancel')).status,200);
  const now=jobs.all()[0].created_at+5;
  const calls=[];
  const fetcher=async(_url,request)=>{
    calls.push(request);
    if(JSON.parse(request.body).to===C && calls.filter(call=>JSON.parse(call.body).to===C).length===1)throw Error('synthetic timeout');
    return new Response('{}',{status:409,headers:{'x-line-accepted-request-id':'accepted'}});
  };
  await deliverStoreOrderLineNotices(f.env,fetcher,now);
  assert.equal(calls.length,0);
  assert.equal(jobs.all().find(job=>job.order_id===cancelled.id).status,'skipped');
  assert.equal(buyerNotice(f,cancelled.id).status,'skipped');
  f.sql.prepare("UPDATE store_commerce_orders SET points_status='debited' WHERE id=?").run(order.id);
  await deliverStoreOrderLineNotices(f.env,fetcher,now+1);
  assert.equal(jobs.all().find(job=>job.order_id===order.id).status,'sent');
  assert.equal(buyerNotice(f,order.id).status,'pending');
  f.env.POINT_LIFF_ID='111-revised';
  await deliverStoreOrderLineNotices(f.env,fetcher,now+62);
  assert.equal(calls.length,3);
  const buyerCalls=calls.filter(call=>JSON.parse(call.body).to===C);
  assert.equal(buyerCalls[0].body,buyerCalls[1].body);
  assert.equal(buyerCalls[0].headers['X-Line-Retry-Key'],buyerCalls[1].headers['X-Line-Retry-Key']);
  assert.equal(buyerNotice(f,order.id).status,'sent');

  const transferred=(await f.order()).order;
  f.sql.prepare("UPDATE users SET role='store' WHERE line_id=?").run(D);
  f.sql.prepare("UPDATE store_shop_stores SET owner_uid=? WHERE id='shop-a'").run(D);
  await deliverStoreOrderLineNotices(f.env,fetcher,now+63);
  assert.equal(calls.length,4);
  assert.equal(JSON.parse(calls.at(-1).body).to,C);
  assert.equal(jobs.all().find(job=>job.order_id===transferred.id).status,'skipped');
  assert.equal(buyerNotice(f,transferred.id).status,'sent');
});

test('free redemption merchants manage remittance orders while gift-only and ordinary accounts cannot sell',async t=>{
  for(const role of ['redeem','扣點用戶','REDEEM']){
    const f=fixture(t);f.sql.prepare('UPDATE users SET role=? WHERE line_id=?').run(role,A);
    const settings=await f.call('/settings',config(),'a');assert.equal(settings.status,200);assert.equal(settings.cooperation_plan.productLimit,1);assert.equal(settings.cooperation_plan.canPickup,false);
    let {order}=await f.order();assert.equal((await f.call('/orders?scope=merchant',null,'a')).orders[0].id,order.id);
    order=(await f.act(order,'report_remittance',{last5:'12345'})).order;
    order=(await f.act(order,'verify_remittance',{received_cents:order.total_cents,confirmed:true},'a')).order;
    order=(await f.act(order,'ship',{tracking_number:'POST-REDEEM'},'a')).order;
    order=(await f.act(order,'complete',{},'a')).order;assert.equal(order.fulfillment_status,'completed');
    f.sql.exec("UPDATE users SET role='reward' WHERE role!='user' AND line_id='"+A+"'");
    assert.equal((await f.call('/settings',null,'a')).status,403);assert.equal((await f.call('/quote',cart())).status,404);
    assert.equal((await f.call('/orders')).orders[0].snapshot.customer.carrier,'POST','historical buyer snapshots remain available');
  }
  for(const role of ['reward','贈點用戶','user','用戶']){
    const f=fixture(t);f.sql.prepare('UPDATE users SET role=? WHERE line_id=?').run(role,A);
    assert.equal((await f.call('/settings',config(),'a')).status,403);assert.equal((await f.call('/quote',cart())).status,404);
    assert.equal(f.sql.prepare('SELECT count(*) n FROM store_commerce_settings').get().n,0);
  }
});

const pickupCustomer=()=>({name:'取貨小林',phone:'0912345678',carrier:'PICKUP',city:'偽造城市',district:'偽造行政區',address:'偽造地址',store_info:'偽造門市',note:'下班後領取'});
test('full-plan pickup snapshots authoritative shop contacts and charges no shipping',async t=>{
  const f=fixture(t);await f.setup();
  f.sql.exec("UPDATE store_shop_stores SET name='真實店名',address='新北市板橋區測試路1號',phone='0223456789' WHERE id='shop-a'; UPDATE store_shop_products SET shipping_fee_cents=8000");
  const input=cart({customer:pickupCustomer(),items:[{id:'p-a',quantity:2}]}),quote=await f.call('/quote',input);
  assert.equal(quote.status,200);assert.equal(quote.snapshot.shipping_fee_cents,0);assert.equal(quote.snapshot.shipping_rule_version,2);
  assert.equal(quote.snapshot.items[0].configured_shipping_fee_cents,8000);assert.equal('line_shipping_fee_cents' in quote.snapshot.items[0],false);assert.equal('shipping_fee_cents' in quote.snapshot.items[0],false);
  assert.equal(quote.snapshot.total_cents,1760000);assert.equal(quote.snapshot.customer.address,'');
  assert.equal(quote.snapshot.customer.store_info,'真實店名｜新北市板橋區測試路1號｜0223456789');
  assert.equal(quote.snapshot.customer.pickup_address,'新北市板橋區測試路1號');assert.doesNotMatch(JSON.stringify(quote.snapshot),/偽造/);
  const created=await f.call('/orders',{...input,quote_hash:quote.quote_hash,request_key:crypto.randomUUID()});assert.equal(created.status,200);let order=created.order;
  assert.equal((await f.act(order,'ship',{},'a')).status,409);
  order=(await f.act(order,'report_remittance',{last5:'12345'})).order;
  order=(await f.act(order,'verify_remittance',{received_cents:order.total_cents,confirmed:true},'a')).order;
  order=(await f.act(order,'ship',{},'a')).order;assert.equal(order.fulfillment_status,'shipped');assert.equal(order.tracking_number,'');
  assert.equal((await f.act(order,'complete',{},'a')).status,400);
  order=(await f.act(order,'complete',{confirmed_pickup:true},'a')).order;assert.equal(order.fulfillment_status,'completed');
  f.sql.exec("UPDATE store_shop_stores SET name='已修改店名',address='新地址',phone='0200000000',version=version+1 WHERE id='shop-a'");
  assert.equal((await f.call('/orders')).orders[0].snapshot.customer.pickup_address,'新北市板橋區測試路1號');
});

test('pickup is not a redemption-store promise and role or contact changes block new orders',async t=>{
  const f=fixture(t);await f.setup();const input=cart({customer:pickupCustomer()});
  assert.equal((await f.call('/quote',input)).status,409,'pickup needs a real store address and phone');
  f.sql.exec("UPDATE store_shop_stores SET address='真實地址',phone='0223456789' WHERE id='shop-a'");
  for(const role of ['redeem','扣點用戶','REDEEM']){
    f.sql.prepare('UPDATE users SET role=? WHERE line_id=?').run(role,A);assert.equal((await f.call('/quote',input)).status,403);
  }
  f.sql.prepare("UPDATE users SET role='store' WHERE line_id=?").run(A);const quote=await f.call('/quote',input);assert.equal(quote.status,200);
  f.hooks.beforeRun=query=>{if(query.startsWith('INSERT INTO store_commerce_orders')){delete f.hooks.beforeRun;f.sql.prepare("UPDATE users SET role='redeem' WHERE line_id=?").run(A);}};
  assert.equal((await f.call('/orders',{...input,quote_hash:quote.quote_hash,request_key:crypto.randomUUID()})).status,409);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM store_commerce_orders').get().n,0);
});

test('settings and online order inserts recheck retail permission at the write boundary',async t=>{
  const f=fixture(t);f.sql.prepare("UPDATE users SET role='redeem' WHERE line_id=?").run(A);
  f.hooks.beforeRun=query=>{if(query.startsWith('INSERT INTO store_commerce_settings')){delete f.hooks.beforeRun;f.sql.prepare("UPDATE users SET role='reward' WHERE line_id=?").run(A);}};
  assert.equal((await f.call('/settings',config(),'a')).status,409);assert.equal(f.sql.prepare('SELECT count(*) n FROM store_commerce_settings').get().n,0);
  f.sql.prepare("UPDATE users SET role='redeem' WHERE line_id=?").run(A);await f.call('/settings',config(),'a');const quote=await f.call('/quote',cart());
  f.hooks.beforeRun=query=>{if(query.startsWith('INSERT INTO store_commerce_orders')){delete f.hooks.beforeRun;f.sql.prepare("UPDATE users SET role='reward' WHERE line_id=?").run(A);}};
  assert.equal((await f.call('/orders',{...cart(),quote_hash:quote.quote_hash,request_key:crypto.randomUUID()})).status,409);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM store_commerce_orders').get().n,0);
});

test('default release gate blocks transactions, settings prep and old receipts remain available',async t=>{
  const f=fixture(t);delete f.env.STORE_COMMERCE_ENABLED;
  assert.equal((await f.call('/capabilities',null,null)).enabled,false);
  assert.equal((await f.call('/settings',config(),'a')).status,200);
  assert.equal((await f.call('/quote',cart())).status,503);
  assert.equal((await f.call('/orders',{...cart(),request_key:crypto.randomUUID()})).status,503);
  assert.equal((await f.call('/orders')).orders.length,0);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM store_commerce_orders').get().n,0);
});
test('auth: no client UID, no anonymous settings, non-merchant and admin cross-shop denied',async t=>{
  const f=fixture(t);await f.setup();
  assert.equal((await f.call('/settings',null,null)).status,401);
  assert.equal((await f.call('/settings',null,'bad')).status,401);
  assert.equal((await f.call('/settings')).status,403);
  const result=await f.order();
  assert.equal((await f.act(result.order,'report_remittance',{last5:'12345',buyer_uid:C},'d')).status,404);
  assert.equal((await f.act(result.order,'verify_remittance',{received_cents:886000,confirmed:true},'b')).status,404);
  assert.equal((await f.call('/orders?scope=merchant&shop_id=shop-a',null,'b')).orders.length,0);
  assert.equal((await f.call('/orders?buyer_uid='+C,null,'d')).orders.length,0);
  assert(!JSON.stringify(await f.call('/orders')).includes(C));
});
test('settings are per-shop, versioned and not overwritten by stale forms',async t=>{
  const f=fixture(t);await f.setup();
  assert.equal((await f.call('/settings',config({version:1,bank_holder:'甲新戶名',shop_id:'shop-b'}),'a')).settings.bank_holder,'甲新戶名');
  assert.equal((await f.call('/settings',null,'b')).settings.bank_holder,'測試店');
  assert.equal((await f.call('/settings',config({version:1}),'a')).status,409);
  assert.equal((await f.call('/settings',config({version:2,bank_code:'abc'}),'a')).status,400);
});
test('server prices, shipping thresholds, one-shop cart and strict quantities',async t=>{
  const f=fixture(t);await f.setup();
  const first=await f.call('/quote',cart({price_cents:1,total_cents:1}));assert.equal(first.snapshot.total_cents,886000);
  assert.equal((await f.call('/quote',cart({items:[{id:'p-a',quantity:2}]}))).snapshot.shipping_fee_cents,0);
  for(const items of [[{id:'p-b',quantity:1}],[{id:'p-a',quantity:1},{id:'p-a',quantity:1}],[{id:'p-a',quantity:1.2}],[{id:'p-a',quantity:-1}],[{id:'p-a',quantity:'1'}]])assert.notEqual((await f.call('/quote',cart({items}))).status,200);
  assert.equal((await f.call('/quote',cart({points_used:800}))).status,400);
  assert.equal((await f.call('/quote',cart({payment_method:'LINEPAY'}))).status,400);
  assert.equal((await f.call('/quote',cart({customer:{...cart().customer,carrier:'FAMILY',store_info:''}}))).status,400);
});
test('quote invalidated by price/bank changes; snapshots remain immutable',async t=>{
  const f=fixture(t);await f.setup();const quoted=await f.call('/quote',cart());
  f.sql.exec("UPDATE store_shop_products SET price_cents=990000,version=version+1 WHERE id='p-a'");
  assert.equal((await f.call('/orders',{...cart(),quote_hash:quoted.quote_hash,request_key:crypto.randomUUID()})).status,409);
  const {order}=await f.order();const original=order.snapshot;
  await f.call('/settings',config({version:1,bank_account:'9876543210'}),'a');
  f.sql.exec("UPDATE store_shop_products SET title='新名稱',status='archived',version=version+1 WHERE id='p-a'");
  assert.deepEqual((await f.call('/orders')).orders[0].snapshot,original);
});
test('quote-to-insert race rejects concurrent product change without writing an order',async t=>{
  const f=fixture(t);await f.setup();const quote=await f.call('/quote',cart());
  f.hooks.beforeRun=query=>{if(query.startsWith('INSERT INTO store_commerce_orders')){delete f.hooks.beforeRun;f.sql.exec("UPDATE store_shop_products SET version=version+1 WHERE id='p-a'");}};
  assert.equal((await f.call('/orders',{...cart(),quote_hash:quote.quote_hash,request_key:crypto.randomUUID()})).status,409);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM store_commerce_orders').get().n,0);
});
test('duplicate and simultaneous submissions create one order; changed payload conflicts',async t=>{
  const f=fixture(t);await f.setup();const quote=await f.call('/quote',cart());const data={...cart(),quote_hash:quote.quote_hash,request_key:crypto.randomUUID()};
  const [a,b]=await Promise.all([f.call('/orders',data),f.call('/orders',data)]);assert.equal(a.status,200);assert.equal(b.status,200);assert.equal(a.order.id,b.order.id);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM store_commerce_orders').get().n,1);
  assert.equal((await f.call('/orders/lookup?request_key='+data.request_key)).order.id,a.order.id);
  assert.equal((await f.call('/orders/lookup?request_key='+data.request_key,null,'d')).order,null);
  assert.equal((await f.call('/orders',{...data,items:[{id:'p-a',quantity:2}]})).status,409);
  f.sql.exec("UPDATE store_shop_products SET status='archived'");
  assert.equal((await f.call('/orders',data)).order.id,a.order.id);
});
test('remittance report is not payment; verified exact amount precedes shipment and completion',async t=>{
  const f=fixture(t);await f.setup();let {order}=await f.order();
  assert.equal((await f.act(order,'ship',{tracking_number:'TEST'},'a')).status,409);
  assert.equal((await f.act(order,'verify_remittance',{received_cents:order.total_cents,confirmed:true},'a')).status,409);
  order=(await f.act(order,'report_remittance',{last5:'12345'})).order;assert.equal(order.payment_status,'reported');assert.equal(order.received_cents,0);
  assert.equal((await f.act(order,'cancel')).status,409);
  assert.equal((await f.act(order,'verify_remittance',{received_cents:order.total_cents,confirmed:false},'a')).status,400);
  assert.equal((await f.act(order,'verify_remittance',{received_cents:1,confirmed:true},'a')).status,409);
  order=(await f.act(order,'verify_remittance',{received_cents:order.total_cents,confirmed:true},'a')).order;
  assert.equal(order.payment_status,'paid');assert.equal(order.received_cents,order.total_cents);
  assert.equal((await f.act(order,'ship',{tracking_number:''},'a')).status,400);
  order=(await f.act(order,'ship',{tracking_number:'TEST-123'},'a')).order;assert.equal(order.fulfillment_status,'shipped');
  order=(await f.act(order,'complete',{},'a')).order;assert.equal(order.fulfillment_status,'completed');
  assert.equal(f.sql.prepare('SELECT count(*) n FROM store_commerce_events').get().n,4);
});
test('event idempotency, parallel CAS, rollback and actor-scoped audit',async t=>{
  const f=fixture(t);await f.setup();const {order}=await f.order();
  const data={order_id:order.id,version:1,action:'report_remittance',last5:'12345',request_key:crypto.randomUUID()};
  f.hooks.failBatch=true;assert.equal((await f.call('/orders/action',data)).status,503);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM store_commerce_events').get().n,0);assert.equal((await f.call('/orders')).orders[0].version,1);delete f.hooks.failBatch;
  const [a,b]=await Promise.all([f.call('/orders/action',data),f.call('/orders/action',data)]);assert.equal(a.status,200);assert.equal(b.status,200);
  assert.equal((await f.call('/orders/action',data)).order.version,2);
  assert.equal((await f.call('/orders/action',{...data,last5:'54321'})).status,409);
  assert.equal((await f.call('/orders/action',{...data,request_key:crypto.randomUUID()})).status,409);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM store_commerce_events').get().n,1);
});
test('unpaid cancellation does not refund or permit future payment/shipping',async t=>{
  const f=fixture(t);await f.setup();let {order}=await f.order();order=(await f.act(order,'cancel')).order;
  assert.equal(order.payment_status,'cancelled');assert.equal(order.received_cents,0);
  assert.equal((await f.act(order,'report_remittance',{last5:'12345'})).status,409);
});
test('in-store products reject quote and order, including a channel switch during insert',async t=>{
  const f=fixture(t);await f.setup();const priced=await f.call('/quote',cart());
  const data={...cart(),quote_hash:priced.quote_hash,request_key:crypto.randomUUID()};
  f.sql.exec("UPDATE store_shop_products SET purchase_mode='in_store' WHERE id='p-a'");
  assert.equal((await f.call('/quote',cart({purchase_mode:'online'}))).status,409);
  assert.equal((await f.call('/orders',data)).status,409);
  f.sql.exec("UPDATE store_shop_products SET purchase_mode='online' WHERE id='p-a'");
  f.hooks.beforeRun=query=>{if(query.startsWith('INSERT INTO store_commerce_orders')){delete f.hooks.beforeRun;f.sql.exec("UPDATE store_shop_products SET purchase_mode='in_store' WHERE id='p-a'");}};
  assert.equal((await f.call('/orders',data)).status,409);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM store_commerce_orders').get().n,0);
});

test('buyer and recipient are required, separately snapshotted, validated and scoped',async t=>{
  const f=fixture(t);await f.setup();const valid=cart();
  for(const buyer of [undefined,null,[],{...valid.buyer,name:''},{...valid.buyer,phone:'1234'},{...valid.buyer,email:'bad@'}]){
    assert.equal((await f.call('/quote',cart({buyer}))).status,400);
    assert.equal((await f.call('/orders',{...cart({buyer}),request_key:crypto.randomUUID()})).status,400);
  }
  for(const customer of [{...valid.customer,name:''},{...valid.customer,phone:'0212345678'},{...valid.customer,city:''},{...valid.customer,district:''},{...valid.customer,address:''},{...valid.customer,postal_code:'ab'}])assert.equal((await f.call('/quote',cart({customer}))).status,400);
  const {order}=await f.order({buyer:{name:'買家不同人',phone:'+886 912-345-678',email:'buyer@example.test'}});
  assert.deepEqual(order.snapshot.buyer,{name:'買家不同人',phone:'0912345678',email:'buyer@example.test'});
  assert.equal(order.snapshot.buyer_name,'買家不同人');assert.equal(order.snapshot.customer.name,'收件小林');
  const merchant=await f.call('/orders?scope=merchant',null,'a');assert.deepEqual(merchant.orders[0].snapshot.buyer,order.snapshot.buyer);
  assert.equal((await f.call('/orders',null,'d')).orders.length,0);
});

test('store pickup requires its own delivery info; contact changes invalidate quoted order',async t=>{
  const f=fixture(t);await f.setup();
  for(const carrier of ['FAMILY','SEVEN']){
    const customer={...cart().customer,carrier,city:'',district:'',address:'',store_info:'測試門市 123 台北市中正區測試路1號'};
    assert.equal((await f.call('/quote',cart({customer}))).status,200);
    assert.equal((await f.call('/quote',cart({customer:{...customer,store_info:''}}))).status,400);
  }
  const quoted=await f.call('/quote',cart());
  assert.equal((await f.call('/orders',{...cart(),buyer:{...cart().buyer,name:'改名'},quote_hash:quoted.quote_hash,request_key:crypto.randomUUID()})).status,409);
  const {order,data}=await f.order();
  assert.equal((await f.call('/orders',{...data,buyer:{...data.buyer,phone:'0999999999'}})).status,409);
  const old={...order.snapshot};delete old.buyer;delete old.customer.city;delete old.customer.district;
  f.sql.prepare('UPDATE store_commerce_orders SET snapshot_json=? WHERE id=?').run(JSON.stringify(old),order.id);
  assert.equal((await f.call('/orders')).orders[0].snapshot.buyer_name,old.buyer_name);
});

test('bounded request, pagination and retired merchant fail closed',async t=>{
  const f=fixture(t);await f.setup();assert.equal((await f.call('/quote',{...cart(),junk:'x'.repeat(21000)})).status,413);
  for(let i=0;i<21;i++)await f.order();const first=await f.call('/orders');assert.equal(first.orders.length,20);assert.equal(first.has_more,true);
  const last=await f.call('/orders?page=1');assert.equal(last.orders.length,1);assert(!first.orders.some(o=>o.id===last.orders[0].id));
  assert.equal((await f.call('/orders?page=-1')).status,400);
  f.sql.prepare("UPDATE users SET role='user' WHERE line_id=?").run(A);assert.equal((await f.call('/quote',cart())).status,404);assert.equal((await f.call('/orders?scope=merchant',null,'a')).status,403);
});
