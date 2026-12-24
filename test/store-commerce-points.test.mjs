import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {commerceMarker} from '../worker/store-commerce-mother.mjs';
import {handleStoreCommerce} from '../worker/store-commerce.mjs';
import {confirmedCommercePointReceipt} from '../worker/store-commerce-points.mjs';
import {handleBrandedStorePage} from '../worker/store-branded-page.mjs';
import {brandedStoreUrl,decodeStoreCode} from '../js/modules/store-public-link.mjs';
const A='U'+'a'.repeat(32),B='U'+'b'.repeat(32),C='U'+'c'.repeat(32),P='U'+'d'.repeat(32);
function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());sql.exec('PRAGMA foreign_keys=ON;CREATE TABLE users(line_id TEXT PRIMARY KEY,role TEXT,name TEXT);');
 for(const [id,role] of [[A,'store'],[B,'user'],[C,'store']])sql.prepare('INSERT INTO users VALUES(?,?,?)').run(id,role,role);
 for(const name of ['0029_store_shop_catalog.sql','0109_store_cover_video.sql','0030_store_cashier_requests.sql','0031_store_product_category.sql','0034_store_commerce.sql','0035_store_product_purchase_mode.sql','0064_store_product_shipping.sql','0037_store_buyer_profiles.sql','0038_store_buyer_delivery.sql','0062_store_commerce_points.sql'])sql.exec('BEGIN;'+readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8')+';COMMIT;');
 sql.prepare("INSERT INTO store_shop_stores(id,owner_uid,name,status,updated_at) VALUES('shop',?,'測試商店','active','now')").run(A);
 sql.exec("INSERT INTO store_shop_products(id,shop_id,title,price_cents,redeem_type,redeem_value,status,purchase_mode,updated_at,request_key) VALUES('p','shop','測試商品',10000,'full',0,'active','online','now','p');INSERT INTO store_commerce_settings(shop_id,enabled,bank_name,bank_code,bank_account,bank_holder,shipping_fee_cents,free_shipping_cents,updated_at) VALUES('shop',1,'測試','004','123456','測試',6000,0,'now');");
 const state={balance:500,identity:P,reads:0,writes:[],ledger:new Map(),failure:'',failFinalize:false};
 const db={prepare(s){return {bind(...args){return {sync(){if(state.claimHook&&s.startsWith("UPDATE store_commerce_point_operations SET status='sending'"))state.claimHook();if(state.failFinalize&&s.startsWith('UPDATE store_commerce_point_operations SET status=')){state.failFinalize=false;throw Error('simulated finalize failure');}return {meta:{changes:Number(sql.prepare(s).run(...args).changes)}};},async run(){return this.sync();},async first(){return sql.prepare(s).get(...args)||null;},async all(){return {results:sql.prepare(s).all(...args)};}};}};},async batch(items){sql.exec('BEGIN');try{const out=items.map(x=>x.sync());sql.exec('COMMIT');return out;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const env={ACTMASTER_DB:db,STORE_COMMERCE_ENABLED:'true',STORE_COMMERCE_POINTS_ENABLED:'true'};
 const points={contract:{version:'commerce-ledger-v1',rawLedgerVerification:true,atMostOnceCallerRequired:true},async read(uid){assert.equal(uid,B);state.reads++;if(state.readHook)await state.readHook();if(state.failure==='read')throw Error('offline');return {identity:state.identity,balance:state.balance};},async lookup(o){return state.ledger.get(o.id)||null;},async adjust(o){state.writes.push(o);if(state.adjustHook)await state.adjustHook();if(state.failure==='throw')throw Error('lost response');if(state.failure==='false')return {success:false};const before=state.balance;state.balance+=o.points;const receipt={success:true,source:'mother',mother_receipt_id:String(1000+state.writes.length),event_content:commerceMarker(o),operation_id:o.id,order_id:o.order_id,point_identity:o.point_identity,point_type:'gift_money',kind:o.kind,points:o.points,balance_before:before,balance_after:state.balance,...(o.kind==='refund'?{original_operation_id:o.original_operation_id}:{})};state.ledger.set(o.id,receipt);return state.receiptHook?state.receiptHook(receipt):receipt;}};
 async function call(path,data,uid=B,headers={}){
  const request=new Request('https://test.invalid/v1/store-commerce'+path,{method:data?'POST':'GET',
   headers:{...(uid?{Authorization:'Bearer '+uid}:{}),'CF-Connecting-IP':'192.0.2.5',...headers},
   body:data?JSON.stringify(data):undefined});
  const fetcher=async(url,init)=>url==='https://api.line.me/v2/profile'?Response.json({userId:uid}):state.paymentGateway(url,init);
  const r=await handleStoreCommerce(request,env,fetcher,points);return {status:r.status,...await r.json()};
 }
 const cart=(extra={})=>({shipping_rule_version:2,shop_id:'shop',payment_method:'REMITTANCE',points_used:50,items:[{id:'p',quantity:1}],buyer:{name:'甲',phone:'0912345678',email:''},customer:{name:'甲',phone:'0912345678',carrier:'POST',city:'台北市',district:'中正區',address:'測試路1號'},...extra});
 async function data(extra={}){const input=cart(extra),r=await call('/quote',input);assert.equal(r.status,200,r.error);return {...input,quote_hash:r.quote_hash,request_key:crypto.randomUUID()};}
 async function order(extra={}){const input=await data(extra),r=await call('/orders',input);assert.equal(r.status,200,r.error);return {...r,input};}
 const action=(o,a,extra={},uid=B)=>call('/orders/action',{order_id:o.id,version:o.version,action:a,request_key:crypto.randomUUID(),...extra},uid);
 return {sql,db,state,env,points,call,cart,data,order,action};
}

const configCard={version:0,environment:'sandbox',merchant_id:'TestShop-1',api_key:'TEST-api-key-122',sign_key:'TEST-sign-key-988',enabled:true};
const cardInput={payment_method:'SHOPLINE',billing:{city:'台北市',district:'中正區',address:'測試路1號'}};
async function cardFixture(t,environment='sandbox'){
 const f=fixture(t);
 f.sql.exec(readFileSync(new URL('../migrations/0103_store_shopline.sql',import.meta.url),'utf8'));
 f.sql.prepare("INSERT INTO store_shop_stores(id,owner_uid,name,status,updated_at) VALUES('shop-2',?,'第二店','active','now')").run(C);
 f.env.STORE_SHOPLINE_ENCRYPTION_KEY='a1'.repeat(32);
 f.env.STORE_SHOPLINE_CHECKOUT_ENV=environment;
 const r=await f.call('/shopline/settings',{...configCard,environment},A);
 assert.equal(r.status,200,r.error);
 const payment={sessionId:'se_fixture_123',sessionUrl:`https://api${environment==='sandbox'?'-sandbox':''}.shoplinepayments.com/checkout/session?sessionToken=fixture`,status:'CREATED'};
 const requests=[];
 f.state.paymentGateway=async(url,init)=>{
  const input=JSON.parse(init.body);
  requests.push({url,headers:init.headers,input});
  if(url.endsWith('/create'))Object.assign(payment,{referenceId:input.referenceId,amount:input.amount});
  return Response.json(payment);
 };
 return {...f,payment,requests};
}
async function signedNotify(f,type,data,signKey=configCard.sign_key) {
 const event={id:crypto.randomUUID(),type,data},timestamp=String(Date.now());
 const enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(signKey),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const bytes=await crypto.subtle.sign('HMAC',key,enc.encode(timestamp+'.'+JSON.stringify(event)));
 const sign=Buffer.from(bytes).toString('hex');
 return f.call('/shopline/notify',event,null,{timestamp,sign,merchantId:configCard.merchant_id});
}

test('廠商金流 independently encrypts credentials and enforces shop and version ownership',async t=>{
 const f=await cardFixture(t);
 const stored=f.sql.prepare('SELECT * FROM store_shopline_accounts').get();
 assert(!stored.credentials.includes(configCard.api_key));
 assert(!stored.credentials.includes(configCard.sign_key));
 const publicSettings=(await f.call('/shopline/settings',null,A)).settings;
 assert.equal(publicSettings.key_configured,true);
 assert.equal(publicSettings.checkout_enabled,true);
 assert(!JSON.stringify(publicSettings).includes(configCard.api_key));
 assert.equal((await f.call('/shopline/settings',null,B)).status,403);
 assert.equal((await f.call('/shopline/settings?shop=shop',null,C)).settings.merchant_id,'');
 assert.equal((await f.call('/shopline/settings',configCard,C)).status,409);
 assert.equal((await f.call('/shopline/settings',configCard,A)).status,409);
 assert.equal((await f.call('/shopline/settings',{...configCard,version:1,api_key:'',sign_key:'',enabled:false},A)).settings.enabled,false);
 assert.equal((await f.call('/quote',f.cart(cardInput))).status,409);
});

test('administrator can maintain own store orders and payment settings while using the same ownership boundary',async t=>{
 const f=await cardFixture(t);
 const otherOrder=(await f.order(cardInput)).order;
 await f.call('/shopline/start',{order_id:otherOrder.id});
 f.sql.prepare("UPDATE users SET role='admin' WHERE line_id=?").run(C);
 f.sql.exec(`INSERT INTO store_commerce_settings VALUES('shop-2',1,'測試','004','123456','測試',0,0,1,'now');
  INSERT INTO store_shop_products(id,shop_id,title,price_cents,redeem_type,redeem_value,status,purchase_mode,updated_at,request_key)
    VALUES('p2','shop-2','總管商品',10000,'none',0,'active','online','now','p2');`);
 const ownCart={shop_id:'shop-2',items:[{id:'p2',quantity:1}],points_used:0};
 const ownOrder=(await f.order(ownCart)).order;
 const routedSettings=(await f.call('/shopline/settings?shop=shop',null,C)).settings;
 assert.equal(routedSettings.shop_id,'shop-2');
 assert.equal(routedSettings.merchant_id,'');
 assert.equal((await f.call('/shopline/settings?shop=shop',configCard,C)).status,409);
 const settingsInput={...configCard,merchant_id:'Admin-Own',shop_id:'shop'};
 const saved=await f.call('/shopline/settings?shop=shop',settingsInput,C);
 assert.equal(saved.status,200,saved.error);
 assert.equal(saved.settings.shop_id,'shop-2');
 assert.equal(saved.settings.checkout_enabled,false);
 assert.equal((await f.call('/payment-options?shop_id=shop-2')).payments.includes('SHOPLINE'),false);
 assert.equal((await f.call('/quote',f.cart({...cardInput,...ownCart}))).status,409);
 assert(!JSON.stringify(saved).includes(configCard.api_key));
 assert.equal((await f.call('/shopline/settings',null,A)).settings.merchant_id,configCard.merchant_id);
 assert.deepEqual((await f.call('/orders?scope=merchant&shop=shop',null,C)).orders.map(order=>order.id),[ownOrder.id]);
 assert.equal((await f.call('/orders/detail?scope=merchant&order_id='+otherOrder.id,null,C)).status,404);
 assert.equal((await f.call('/shopline/transactions?shop=shop',null,C)).transactions.length,0);
 f.sql.prepare("UPDATE users SET role='總管' WHERE line_id=?").run(C);
 const reopened=await f.call('/shopline/settings',null,C);
 assert.equal(reopened.settings.merchant_id,'Admin-Own');
 assert.equal((await f.call('/shopline/settings',{...settingsInput,version:1,enabled:false,api_key:'',sign_key:''},C)).settings.enabled,false);
});

test('card checkout uses verified points and net cash, never creates two sessions or cross-shop records',async t=>{
 const f=await cardFixture(t);
 const quote=await f.call('/quote',f.cart(cardInput));
 assert.equal(quote.snapshot.total_cents,11000);
 assert.deepEqual(f.state.writes,[]);
 const {order,input}=await f.order(cardInput);
 assert.equal(order.payment_method,'SHOPLINE');
 assert.equal(order.snapshot.bank,undefined);
 assert.equal(order.snapshot.billing,undefined);
 assert.equal(order.points_status,'debited');
 assert.equal((await f.call('/orders',input)).order.id,order.id);
 assert.deepEqual(f.state.writes.map(entry=>entry.points),[-50]);
 const start={order_id:order.id};
 assert.equal((await f.call('/shopline/start',start,C)).status,404);
 const results=await Promise.all([f.call('/shopline/start',start),f.call('/shopline/start',start)]);
 assert(results.some(result=>result.checkout_url===f.payment.sessionUrl));
 const creates=f.requests.filter(call=>call.url.endsWith('/create'));
 assert.equal(creates.length,1);
 const {headers,input:sent}=creates[0];
 assert.equal(headers.merchantId,configCard.merchant_id);
 assert.equal(sent.amount.value,11000);
 assert.equal(sent.order.products.reduce((sum,p)=>sum+p.quantity*p.amount.value,0),11000);
 assert(new URL(sent.returnUrl).searchParams.get('commerceOrder')===order.id);
 assert.equal((await f.call('/shopline/start',start)).checkout_url,f.payment.sessionUrl);
 assert.equal((await f.action(order,'report_remittance',{last5:'12345'})).status,409);
 assert.equal((await f.action(order,'cancel')).status,409);
 assert.equal((await f.call('/shopline/transactions',null,A)).transactions.length,1);
 assert.equal((await f.call('/shopline/transactions?shop=shop',null,C)).transactions.length,0);
 assert.equal((await f.call('/orders?q=測試商品&scope=merchant',null,A)).orders.length,1);
 assert.equal((await f.call('/orders?q=測試商品&scope=merchant',null,C)).orders.length,0);
});

test('signed card notification checks original shop, currency and amount and does not count payment twice',async t=>{
 const f=await cardFixture(t),{order}=await f.order(cardInput);
 await f.call('/shopline/start',{order_id:order.id});
 const event={referenceOrderId:f.payment.referenceId,sessionId:f.payment.sessionId,tradeOrderId:'trade_test',status:'SUCCEEDED',
  order:{merchantId:configCard.merchant_id,referenceOrderId:f.payment.referenceId},payment:{paidAmount:{value:11000,currency:'TWD'}}};
 assert.equal((await signedNotify(f,'trade.succeeded',event,'wrong-sign-key')).status,401);
 assert.equal((await signedNotify(f,'trade.succeeded',{...event,order:{...event.order,merchantId:'different'}})).status,409);
 assert.equal((await signedNotify(f,'trade.succeeded',{...event,payment:{paidAmount:{value:1,currency:'TWD'}}})).status,409);
 assert.equal((await f.call('/orders/detail?order_id='+order.id)).order.payment_status,'pending');
 assert.equal((await signedNotify(f,'trade.succeeded',event)).status,200);
 assert.equal((await signedNotify(f,'trade.succeeded',event)).status,200);
 const detail=(await f.call('/orders/detail?order_id='+order.id)).order;
 assert.equal(detail.payment_status,'paid');
 assert.equal(detail.received_cents,11000);
 assert.equal(detail.version,order.version+1);
 assert.deepEqual(f.state.writes.map(entry=>entry.points),[-50]);
 assert.equal((await f.action(detail,'ship',{tracking_number:'test-shipment'},A)).order.fulfillment_status,'shipped');
});

test('provider result unknown blocks duplicate create and cancellation until signed session recovery and expiry',async t=>{
 const f=await cardFixture(t),{order}=await f.order(cardInput),gateway=f.state.paymentGateway;
 f.state.paymentGateway=async(url,init)=>{await gateway(url,init);throw Error('response lost');};
 assert.equal((await f.call('/shopline/start',{order_id:order.id})).status,503);
 assert.equal((await f.call('/shopline/start',{order_id:order.id})).status,503);
 assert.equal(f.requests.filter(x=>x.url.endsWith('/create')).length,1);
 assert.equal((await f.action(order,'cancel')).status,409);
 f.state.paymentGateway=gateway;
 assert.equal((await signedNotify(f,'session.created',f.payment)).status,200);
 f.payment.status='EXPIRED';
 f.payment.paymentDetails=[{status:'PENDING'}];
 assert.equal((await f.call('/shopline/reconcile',{order_id:order.id})).status,200);
 assert.equal((await f.action(order,'cancel')).status,409);
 f.payment.paymentDetails=[{status:'FAILED'}];
 assert.equal((await signedNotify(f,'session.expired',f.payment)).status,200);
 const result=await f.action(order,'cancel_merchant',{confirmed:true},A);
 assert.equal(result.status,200,result.error);
 assert.equal(result.order.points_status,'refunded');
 assert.equal(result.order.payment_status,'cancelled');
 assert.deepEqual(f.state.writes.map(entry=>entry.points),[-50,50]);
});

test('a confirmed production card payment queues both sale emails while sandbox queues none',async t=>{
 for(const environment of ['sandbox','production']){
  const f=await cardFixture(t,environment);
  f.sql.exec(readFileSync(new URL('../migrations/0105_store_order_sale_email.sql',import.meta.url),'utf8'));
  assert.equal((await f.call('/order-email/settings',{email:'store@example.test',version:0},A)).status,200);
  const buyer={...f.cart().buyer,email:'buyer@example.test'};
  const {order}=await f.order({...cardInput,buyer});
  assert.equal((await f.call('/shopline/start',{order_id:order.id})).status,200);
  const event={referenceOrderId:f.payment.referenceId,sessionId:f.payment.sessionId,tradeOrderId:'trade_test',status:'SUCCEEDED',
    order:{merchantId:configCard.merchant_id,referenceOrderId:f.payment.referenceId},payment:{paidAmount:{value:11000,currency:'TWD'}}};
  assert.equal((await signedNotify(f,'trade.succeeded',event)).status,200);
  assert.equal((await signedNotify(f,'trade.succeeded',event)).status,200);
  const jobs=f.sql.prepare('SELECT audience FROM store_order_sale_email_jobs WHERE order_id=? ORDER BY audience').all(order.id);
  assert.deepEqual(jobs.map(row=>row.audience),environment==='production'?['buyer','merchant']:[]);
 }
});

test('card zero-dollar, disabled checkout and uncertain point debit never reach the payment gateway',async t=>{
 const f=await cardFixture(t);
 f.sql.exec('UPDATE store_commerce_settings SET shipping_fee_cents=0');
 const free=(await f.order({...cardInput,points_used:100})).order;
 assert.equal(free.payment_status,'paid');
 assert.equal((await f.call('/shopline/start',{order_id:free.id})).status,409);
 f.state.failure='throw';
 const unknown=(await f.order(cardInput)).order;
 assert.equal(unknown.points_status,'unknown');
 assert.equal((await f.call('/shopline/start',{order_id:unknown.id})).status,409);
 delete f.env.STORE_SHOPLINE_CHECKOUT_ENV;
 assert.equal((await f.call('/quote',f.cart(cardInput))).status,409);
 assert.equal(f.requests.length,0);
});

test('a store change never inherits the former owner payment credentials',async t=>{
 const f=await cardFixture(t),{order}=await f.order(cardInput);
 f.sql.prepare("UPDATE store_shop_stores SET owner_uid=? WHERE id='shop-2'").run(P);
 f.sql.prepare("UPDATE store_shop_stores SET owner_uid=? WHERE id='shop'").run(C);
 const next=(await f.call('/shopline/settings',null,C)).settings;
 assert.equal(next.version,1);
 assert.equal(next.key_configured,false);
 assert.equal((await f.call('/quote',f.cart(cardInput))).status,409);
 assert.equal((await f.call('/shopline/start',{order_id:order.id})).status,503);
 assert.equal((await f.call('/shopline/settings',{...configCard,version:1,api_key:'',sign_key:''},C)).status,400);
 assert.equal((await f.call('/shopline/settings',{...configCard,version:1,merchant_id:'successor-merchant'},C)).status,200);
});

test('public short store URL redirects to exactly one active store, including after renaming',async t=>{
 const f=fixture(t),id='11111111-2222-4333-8444-555555555555';
 f.sql.prepare("INSERT INTO users VALUES(?, 'store', '新店主')").run(C.replace(/c/g,'e'));
 f.sql.prepare("INSERT INTO store_shop_stores(id,owner_uid,name,status,updated_at) VALUES(?,?,?,'active','now')").run(id,C.replace(/c/g,'e'),'店名');
 const code=Buffer.from(id.replaceAll('-',''),'hex').toString('base64url');
 const open=value=>handleStoreCommerce(new Request('https://example.test/s/'+value),f.env);
 let response=await open(code);
 assert.equal(response.status,302);
 assert.equal(response.headers.get('Location'),'https://fangwl591021.github.io/LINE-/store-shop.html?shop='+id);
 f.sql.prepare("UPDATE store_shop_stores SET name='改名' WHERE id=?").run(id);
 assert.equal((await open(code)).status,302);
 assert.equal((await open('not-a-store')).status,404);
 f.sql.prepare("UPDATE store_shop_stores SET status='draft' WHERE id=?").run(id);
 assert.equal((await open(code)).status,404);
});

test('廠商專區 returns one stable URL for its active store and the branded host serves only public storefronts',async t=>{
 const f=fixture(t);
 f.sql.exec(readFileSync(new URL('../migrations/0103_store_shopline.sql',import.meta.url),'utf8'));
 const id='473a1679-adc7-4535-8fdd-40f4132da64f';
 const product='11111111-2222-4333-8444-555555555555';
 const expected='https://shop.smartmenu.tw/s/RzoWea3HRTWP3UD0Ey2mTw';
 f.sql.prepare("INSERT INTO store_shop_stores(id,owner_uid,name,status,updated_at,phone) VALUES(?,?,?,'active','now','02-2345-6789')").run(id,C,'示範 <店面>');
 const addProduct=f.sql.prepare("INSERT INTO store_shop_products(id,shop_id,title,price_cents,redeem_type,redeem_value,status,purchase_mode,updated_at,request_key) VALUES(?,?,?,120000,'none',0,?,'online','now',?)");
 addProduct.run(product,id,'公開商品','active',product);
 addProduct.run('draft',id,'保留草稿','draft','draft');
 assert.equal(brandedStoreUrl(id),expected);
 assert.notEqual(brandedStoreUrl(product),expected);
 assert.equal(decodeStoreCode('RzoWea3HRTWP3UD0Ey2mTx'),'');
 assert.equal((await f.call('/shopline/settings',null,C)).settings.public_store_url,expected);
 assert.notEqual((await f.call('/shopline/settings?shop='+id,null,A)).settings.public_store_url,expected);
 const open=(target=expected,method='GET')=>handleBrandedStorePage(new Request(target,{method}),f.env);
 const response=await open(expected+'?shop=shop');
 assert.equal(response.status,200);
 assert.equal(response.headers.get('Location'),null);
 assert.match(response.headers.get('Content-Type'),/^text\/html/);
 const html=await response.text();
 assert(html.includes('rel="canonical" href="'+expected+'"'));
 assert(html.includes('示範 &lt;店面&gt;'));
 assert(html.includes('公開商品'));
 assert(html.includes('shopId='+id+'&amp;shopItem='+product));
 assert(!html.includes('保留草稿'));
 assert(!html.includes('測試商品'));
 assert(!html.includes(C));
 const head=await open(expected,'HEAD');
 assert.equal(head.status,200);
 assert.equal(await head.text(),'');
 assert.equal((await open(expected,'POST')).status,405);
 assert.equal((await open('https://shop.smartmenu.tw/v1/store-commerce/shopline/settings')).status,404);
 assert.equal(await open(expected.replace('shop.smartmenu.tw','smartmenu.tw')),null);
 f.sql.prepare("UPDATE store_shop_stores SET name='改名後',status='active' WHERE id=?").run(id);
 assert.equal((await f.call('/shopline/settings',null,C)).settings.public_store_url,expected);
 assert((await (await open()).text()).includes('改名後'));
 f.sql.prepare("UPDATE store_shop_stores SET status='draft' WHERE id=?").run(id);
 assert.equal((await f.call('/shopline/settings',null,C)).settings.public_store_url,'');
 assert.equal((await open()).status,404);
});

test('redemption-only merchants use the existing debit and cancellation refund exactly once',async t=>{
 for(const role of ['redeem','扣點用戶','REDEEM']){
  const f=fixture(t);f.sql.prepare('UPDATE users SET role=? WHERE line_id=?').run(role,A);
  const {order,input}=await f.order();assert.equal(order.points_status,'debited');assert.equal(f.state.balance,450);
  assert.equal((await f.call('/orders',input)).order.id,order.id);assert.equal(f.state.writes.length,1);
  const cancelled=await f.action(order,'cancel');assert.equal(cancelled.order.points_status,'refunded');assert.equal(f.state.balance,500);
  assert.deepEqual(f.state.writes.map(o=>o.points),[-50,50]);
 }
});

test('pickup zero shipping and point cancellation preserve original immutable amounts',async t=>{
 const f=fixture(t);f.sql.exec("UPDATE store_shop_stores SET address='新北市測試路1號',phone='0223456789'; UPDATE store_shop_products SET shipping_fee_cents=8000");
 const {order}=await f.order({customer:{name:'甲',phone:'0912345678',carrier:'PICKUP',store_info:'偽造自取地點'}});
 assert.equal(order.snapshot.shipping_fee_cents,0);assert.equal(order.total_cents,5000);assert.equal(order.points_status,'debited');assert.equal(f.state.balance,450);
 assert.equal(order.snapshot.customer.pickup_address,'新北市測試路1號');
 assert.equal((await f.action(order,'cancel')).order.points_status,'refunded');assert.equal(f.state.balance,500);assert.equal(f.state.writes.length,2);
});

test('pickup merchant downgrade after order lock prevents any external debit',async t=>{
 const f=fixture(t);f.sql.exec("UPDATE store_shop_stores SET address='新北市測試路1號',phone='0223456789'");
 const input=await f.data({customer:{name:'甲',phone:'0912345678',carrier:'PICKUP'}});let reads=0;
 f.state.readHook=()=>{if(++reads===2)f.sql.prepare("UPDATE users SET role='redeem' WHERE line_id=?").run(A);};
 const result=await f.call('/orders',input);assert.equal(result.order.points_status,'failed');assert.equal(result.order.payment_status,'cancelled');assert.equal(f.state.writes.length,0);
});

test('permission revoked at the durable sending claim never calls the point provider',async t=>{
 for(const pickup of [false,true]){
  const f=fixture(t);f.sql.exec("UPDATE store_shop_stores SET address='真實取貨地址',phone='0223456789'");
  const data=await f.data(pickup?{customer:{name:'甲',phone:'0912345678',carrier:'PICKUP'}}:{});
  f.state.claimHook=()=>{delete f.state.claimHook;f.sql.prepare('UPDATE users SET role=? WHERE line_id=?').run(pickup?'redeem':'reward',A);};
  const result=await f.call('/orders',data);assert.equal(result.status,200);assert.equal(result.order.points_status,'pending');assert.equal(f.state.writes.length,0);
  assert.equal(f.sql.prepare('SELECT status FROM store_commerce_point_operations').get().status,'pending');
  assert.equal(f.sql.prepare('SELECT status FROM store_cashier_requests').get().status,'pending');
 }
});

test('explicit product shipping is cash-only and cancellation returns only original points',async t=>{
 const f=fixture(t);f.sql.exec('UPDATE store_shop_products SET shipping_fee_cents=8000');
 const q=await f.call('/quote',f.cart({points_used:101,shipping_fee_cents:0}));assert.equal(q.status,400);
 const priced=await f.call('/quote',f.cart({points_used:100,shipping_fee_cents:0}));assert.equal(priced.snapshot.total_cents,8000);assert.equal(f.state.writes.length,0);
 let {order}=await f.order({points_used:100});assert.equal(order.total_cents,8000);assert.equal(order.snapshot.items[0].configured_shipping_fee_cents,8000);assert.deepEqual(f.state.writes.map(o=>o.points),[-100]);
 f.sql.exec('UPDATE store_shop_products SET shipping_fee_cents=0,version=version+1');
 order=(await f.action(order,'cancel')).order;assert.equal(order.points_status,'refunded');assert.equal(order.snapshot.shipping_fee_cents,8000);assert.deepEqual(f.state.writes.map(o=>o.points),[-100,100]);assert.equal(f.state.balance,500);
});
test('gate, verified own wallet, product policy and shipping cannot be spoofed',async t=>{
 const f=fixture(t);delete f.env.STORE_COMMERCE_POINTS_ENABLED;assert.equal((await f.call('/capabilities',null,null)).points_enabled,false);assert.equal((await f.call('/quote',f.cart())).status,400);assert.equal((await f.call('/wallet')).status,503);
 f.env.STORE_COMMERCE_POINTS_ENABLED='true';assert.equal((await f.call('/wallet')).balance,500);assert.equal((await f.call('/wallet',null,null)).status,401);
 for(const v of [-1,1.5,'50',1000001,101])assert.notEqual((await f.call('/quote',f.cart({points_used:v,customerUserId:P,balance:999999}))).status,200);
 for(const [type,value,expected] of [['none',0,0],['fixed',30,60],['percent',25,50],['full',0,200]]){f.sql.prepare('UPDATE store_shop_products SET redeem_type=?,redeem_value=?,version=version+1').run(type,value);const r=await f.call('/quote',f.cart({points_used:0,items:[{id:'p',quantity:2}]}));assert.equal(r.snapshot.max_points,expected);}
 const q=await f.call('/quote',f.cart({points_used:100}));assert.equal(q.snapshot.total_cents,6000);assert.equal(q.snapshot.shipping_fee_cents,6000);assert.equal(f.state.writes.length,0);assert(!JSON.stringify(q).includes(P));
});
test('confirmation debits once, returns the original order after lost response, and snapshots net cash',async t=>{
 const f=fixture(t),input=await f.data();const responses=await Promise.all([f.call('/orders',input),f.call('/orders',input)]);
 assert.equal(f.state.writes.length,1);assert.equal(f.state.balance,450);assert.equal(responses[0].order.id,responses[1].order.id);
 const again=await f.call('/orders',input);assert.equal(again.order.points_status,'debited');assert.equal(again.order.total_cents,11000);assert.equal(again.order.snapshot.discount_cents,5000);assert.equal(f.state.writes.length,1);
 assert.equal((await f.call('/orders',{...input,points_used:40})).status,409);
 assert.equal((await f.call('/orders/lookup?request_key='+input.request_key)).order.id,again.order.id);
 assert.equal((await f.call('/orders/lookup?request_key='+input.request_key,null,C)).order,null);assert(!JSON.stringify(again).includes(P));
});
test('full points and free shipping are paid without requesting bank remittance',async t=>{
 const f=fixture(t);
 for(const file of ['0103_store_shopline.sql','0105_store_order_sale_email.sql'])f.sql.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 assert.equal((await f.call('/order-email/settings',{email:'store@example.test',version:0},A)).status,200);
 f.sql.exec('UPDATE store_commerce_settings SET shipping_fee_cents=0');
 const {order}=await f.order({points_used:100,buyer:{...f.cart().buyer,email:'buyer@example.test'}});
 assert.equal(order.total_cents,0);assert.equal(order.payment_status,'paid');assert.equal(order.received_cents,0);assert.equal(order.points_status,'debited');
 assert.equal((await f.action(order,'report_remittance',{last5:'12345'})).status,409);
 assert.deepEqual(f.sql.prepare('SELECT audience FROM store_order_sale_email_jobs WHERE order_id=? ORDER BY audience').all(order.id)
  .map(row=>row.audience),['buyer','merchant']);
});
test('unknown external debit is locked, cannot retry, cancel, pay or create another order',async t=>{
 for(const failure of ['throw','false']){const f=fixture(t);f.state.failure=failure;const {order,input}=await f.order();assert.equal(order.points_status,'unknown');
 assert.equal((await f.call('/orders',input)).order.points_status,'unknown');assert.equal(f.state.writes.length,1);
 assert.equal((await f.call('/orders',await f.data())).status,409);
 assert.equal((await f.action(order,'cancel')).status,409);assert.equal((await f.action(order,'report_remittance',{last5:'12345'})).status,409);
 assert.equal(f.sql.prepare('SELECT status FROM store_cashier_requests').get().status,'unknown');}
});
test('external success followed by database failure never reissues a debit',async t=>{
 const f=fixture(t),data=await f.data();f.state.adjustHook=()=>{f.state.failFinalize=true;};assert.equal((await f.call('/orders',data)).status,503);
 assert.equal((await f.call('/orders',data)).order.points_status,'pending');assert.equal(f.state.writes.length,1);
 assert.equal(f.sql.prepare('SELECT status FROM store_commerce_point_operations').get().status,'sending');
});

test('a mismatched final order state retains the shared lock rather than releasing it',async t=>{
 const f=fixture(t),data=await f.data();f.state.adjustHook=()=>{f.sql.exec("UPDATE store_commerce_orders SET points_status='refunding'");};
 assert.equal((await f.call('/orders',data)).status,503);assert.equal((await f.call('/orders',data)).order.points_status,'refunding');
 assert.equal(f.state.writes.length,1);assert.equal(f.sql.prepare('SELECT status FROM store_cashier_requests').get().status,'sending');
 assert.equal((await f.call('/orders',await f.data())).status,409);
});

test('different order keys cannot both debit while the first external write is in progress',async t=>{
 const f=fixture(t),first=await f.data(),second=await f.data();let release,entered;
 const externalStarted=new Promise(resolve=>{entered=resolve;});const resume=new Promise(resolve=>{release=resolve;});
 f.state.adjustHook=async()=>{entered();await resume;};const active=f.call('/orders',first);await externalStarted;
 try{assert.equal((await f.call('/orders',second)).status,409);assert.equal(f.state.writes.length,1);}finally{release();}
 assert.equal((await active).order.points_status,'debited');assert.equal(f.state.balance,450);
});

test('refund confirmed externally but final persistence fails never reissues a refund',async t=>{
 const f=fixture(t),{order}=await f.order();const body={order_id:order.id,version:order.version,action:'cancel',request_key:crypto.randomUUID()};
 f.state.adjustHook=()=>{f.state.failFinalize=true;};assert.equal((await f.call('/orders/action',body)).status,503);
 assert.equal((await f.call('/orders/action',body)).order.points_status,'refunding');assert.deepEqual(f.state.writes.map(o=>o.points),[-50,50]);
 assert.equal(f.sql.prepare("SELECT status FROM store_commerce_point_operations WHERE kind='refund'").get().status,'sending');
 assert.equal((await f.action((await f.call('/orders')).orders[0],'report_remittance',{last5:'12345'})).status,409);
});
test('recheck after lock rejects insufficient balance or changed identity before any write',async t=>{
 for(const kind of ['balance','identity','role','read']){const f=fixture(t),data=await f.data();let reads=0;f.state.readHook=()=>{if(++reads===2){if(kind==='balance')f.state.balance=1;if(kind==='identity')f.state.identity=C;if(kind==='role')f.sql.prepare("UPDATE users SET role='user' WHERE line_id=?").run(A);if(kind==='read')f.state.failure='read';}};
 const r=await f.call('/orders',data);assert.equal(r.order.points_status,'failed',kind);assert.equal(r.order.payment_status,'cancelled');assert.equal(f.state.writes.length,0);assert.equal(f.sql.prepare('SELECT status FROM store_cashier_requests').get().status,'failed');}
});
test('shared cashier lock rejects online checkout atomically without changing cashier behavior',async t=>{
 const f=fixture(t),data=await f.data();f.sql.prepare("INSERT INTO store_cashier_requests(actor_id,request_id,customer_id,fingerprint,status) VALUES(?,?,?,'{}','pending')").run(A,crypto.randomUUID(),P);
 assert.equal((await f.call('/orders',data)).status,409);assert.equal(f.sql.prepare('SELECT count(*) n FROM store_commerce_orders').get().n,0);assert.equal(f.state.writes.length,0);
 f.sql.exec("UPDATE store_cashier_requests SET status='succeeded'");assert.equal((await f.call('/orders',data)).status,200);
});
test('unreported cancellation refunds exactly original points once, including concurrent cancellation',async t=>{
 const f=fixture(t),{order}=await f.order();const body={order_id:order.id,version:order.version,action:'cancel',request_key:crypto.randomUUID()};
 const results=await Promise.all([f.call('/orders/action',body),f.call('/orders/action',body)]);assert(results.every(r=>r.status===200));
 assert.equal((await f.call('/orders/action',body)).order.points_status,'refunded');assert.equal(f.state.writes.length,2);assert.deepEqual(f.state.writes.map(o=>o.points),[-50,50]);assert.equal(f.state.balance,500);
 assert.equal((await f.call('/orders')).orders[0].payment_status,'cancelled');assert.equal((await f.call('/orders/action',{...body,request_key:crypto.randomUUID()})).status,409);
});
test('refund failure stays locked and cannot be mistaken for cancelled or retried',async t=>{
 const f=fixture(t),{order}=await f.order();f.state.failure='throw';const r=await f.action(order,'cancel');assert.equal(r.order.points_status,'refund_unknown');assert.equal(r.order.payment_status,'pending');
 assert.equal((await f.action(r.order,'cancel')).status,409);assert.equal((await f.call('/orders',await f.data())).status,409);assert.equal(f.state.writes.length,2);
});
test('merchant-only full refund requires paid, unshipped order and explicit cash confirmation',async t=>{
 const f=fixture(t);let {order}=await f.order();order=(await f.action(order,'report_remittance',{last5:'12345'})).order;assert.equal((await f.action(order,'cancel')).status,409);
 order=(await f.action(order,'verify_remittance',{received_cents:order.total_cents,confirmed:true},A)).order;
 const extra={confirmed:true,returned_cash_cents:order.received_cents};assert.equal((await f.action(order,'refund',extra,C)).status,404);assert.equal((await f.action(order,'refund',extra)).status,403);
 assert.equal((await f.action(order,'refund',{...extra,confirmed:false},A)).status,400);assert.equal((await f.action(order,'refund',{...extra,returned_cash_cents:1},A)).status,409);
 const refund=await f.action(order,'refund',extra,A);assert.equal(refund.order.points_status,'refunded');assert.equal(refund.order.payment_status,'cancelled');assert.equal(f.state.balance,500);
});
test('new point gate closes new debits but does not strand an existing pending refund',async t=>{
 const f=fixture(t),{order}=await f.order();delete f.env.STORE_COMMERCE_POINTS_ENABLED;assert.equal((await f.call('/quote',f.cart())).status,400);assert.equal((await f.action(order,'cancel')).order.points_status,'refunded');
});
test('an enabled dashboard flag alone cannot advertise, query or debit an unverified mother service',async t=>{
 for(const contract of [null,{}, {version:'commerce-ledger-v1',rawLedgerVerification:true}, {version:'wrong',rawLedgerVerification:true,atMostOnceCallerRequired:true}, {version:'commerce-ledger-v1',rawLedgerVerification:'true',atMostOnceCallerRequired:true}]){
  const f=fixture(t);f.points.contract=contract;
  assert.equal((await f.call('/capabilities',null,null)).points_enabled,false);
  assert.equal((await f.call('/wallet')).status,503);
  assert.equal((await f.call('/quote',f.cart())).status,400);
  const plain=await f.order({points_used:0});assert.equal(plain.order.points_status,'none');
  assert.equal(f.state.reads,0);assert.equal(f.state.writes.length,0);
 }
});

test('receipt validation refuses mismatched transactions, identities, types, directions and unsafe balances',()=>{
 const op={id:'operation',order_id:'order',point_identity:P,kind:'debit',points:-50};
 const receipt={success:true,source:'mother',mother_receipt_id:'1',event_content:commerceMarker(op),operation_id:op.id,order_id:op.order_id,point_identity:P,point_type:'gift_money',kind:'debit',points:-50,balance_before:100,balance_after:50};
 assert.equal(confirmedCommercePointReceipt(receipt,op),true);
 for(const bad of [{success:true},{operation_id:'other'},{order_id:'other'},{point_identity:C},{point_type:'system_point'},{kind:'refund'},{points:50},{balance_before:'100'},{balance_after:51},{balance_before:49,balance_after:-1},{balance_before:Number.MAX_SAFE_INTEGER+1,balance_after:50},{balance_after:null}]){
  const value=Object.keys(bad).length===1&&bad.success===true?bad:{...receipt,...bad};
  assert.equal(confirmedCommercePointReceipt(value,op),false,JSON.stringify(bad));
 }
 const refund={...op,kind:'refund',points:50,original_operation_id:'debit-1'};
 const refunded={...receipt,kind:'refund',event_content:commerceMarker(refund),points:50,balance_before:50,balance_after:100,original_operation_id:'debit-1'};
 assert.equal(confirmedCommercePointReceipt(refunded,refund),true);
 assert.equal(confirmedCommercePointReceipt({...refunded,original_operation_id:'other'},refund),false);
 assert.equal(confirmedCommercePointReceipt(refunded,{...refund,original_operation_id:undefined}),false);
});

test('bare success or a wrong receipt leaves debit unknown and never reissues it',async t=>{
 for(const change of [()=>({success:true}),r=>({...r,operation_id:'other'}),r=>({...r,point_identity:C}),r=>({...r,points:999}),r=>({...r,balance_after:r.balance_after+1})]){
  const f=fixture(t);f.state.receiptHook=change;const {order,input}=await f.order();
  assert.equal(order.points_status,'unknown');assert.equal(order.payment_status,'pending');
  assert.equal((await f.call('/orders',input)).order.points_status,'unknown');assert.equal(f.state.writes.length,1);
  assert.equal(f.sql.prepare('SELECT status FROM store_cashier_requests').get().status,'unknown');
  assert.equal((await f.action(order,'cancel')).status,409);
 }
});

test('refund must link the confirmed debit; unrelated mother success stays locked',async t=>{
 const f=fixture(t),{order}=await f.order();f.state.receiptHook=r=>({...r,original_operation_id:'unrelated'});
 const result=await f.action(order,'cancel');assert.equal(result.order.points_status,'refund_unknown');
 const [debit,refund]=f.state.writes;assert.equal(refund.original_operation_id,debit.id);
 assert.equal((await f.action(result.order,'cancel')).status,409);assert.equal(f.state.writes.length,2);
 assert.equal(f.sql.prepare("SELECT status FROM store_cashier_requests WHERE request_id=?").get(refund.id).status,'unknown');
});

test('refund with an unavailable safety contract rejects before creating an operation and never uses the legacy writer',async t=>{
 const f=fixture(t),{order}=await f.order();f.points.contract=null;
 assert.equal((await f.action(order,'cancel')).status,503);
 assert.equal((await f.call('/orders')).orders[0].points_status,'debited');
 assert.equal(f.sql.prepare('SELECT count(*) n FROM store_commerce_point_operations').get().n,1);
 assert.equal(f.state.writes.length,1);
});

test('ledger uses the verified mother receipt balance rather than its earlier read estimate',async t=>{
 const f=fixture(t);f.state.adjustHook=()=>{f.state.balance+=25;};const {order}=await f.order();
 assert.equal(order.points_status,'debited');
 const op=f.sql.prepare('SELECT * FROM store_commerce_point_operations').get();
 assert.equal(op.balance_before,525);assert.equal(op.balance_after_estimate,475);
});
test('migration preserves old snapshots, foreign-key events, pagination indexes and checks',()=>{
 const sql=new DatabaseSync(':memory:');try{sql.exec('PRAGMA foreign_keys=ON;');for(const n of ['0029_store_shop_catalog.sql','0034_store_commerce.sql'])sql.exec(readFileSync(new URL('../migrations/'+n,import.meta.url),'utf8'));
 sql.exec("INSERT INTO store_shop_stores(id,owner_uid,name,updated_at) VALUES('s','owner','店','now');INSERT INTO store_commerce_orders(id,shop_id,buyer_uid,request_key,request_hash,snapshot_json,total_cents,created_at,updated_at) VALUES('old','s','buyer','key','hash','{}',100,'now','now');INSERT INTO store_commerce_events VALUES('e','old','buyer','event-key','hash','cancel',2,'now');");
 const before={...sql.prepare('SELECT * FROM store_commerce_orders').get()};sql.exec('BEGIN;'+readFileSync(new URL('../migrations/0062_store_commerce_points.sql',import.meta.url),'utf8')+';COMMIT;');const {points_status,...after}=sql.prepare('SELECT * FROM store_commerce_orders').get();assert.deepEqual(after,before);assert.equal(points_status,'none');assert.equal(sql.prepare('SELECT count(*) n FROM store_commerce_events').get().n,1);assert.equal(sql.prepare('PRAGMA foreign_key_check').all().length,0);assert.equal(sql.prepare("SELECT count(*) n FROM sqlite_master WHERE type='index' AND name LIKE 'store_commerce_orders_%'").get().n,2);assert.throws(()=>sql.exec("UPDATE store_commerce_orders SET total_cents=-1"));}finally{sql.close();}
});

test('a lost debit finalization recovers only by exact read-only receipt, even with checkout paused',async t=>{
 const f=fixture(t),data=await f.data();f.state.adjustHook=()=>{f.state.failFinalize=true;};assert.equal((await f.call('/orders',data)).status,503);
 delete f.env.STORE_COMMERCE_ENABLED;delete f.env.STORE_COMMERCE_POINTS_ENABLED;
 const r=await f.call('/orders/lookup?request_key='+data.request_key);assert.equal(r.order.points_status,'debited');
 assert.equal(f.state.writes.length,1);assert.equal(f.sql.prepare('SELECT status FROM store_cashier_requests').get().status,'succeeded');
 assert.equal(f.sql.prepare('SELECT mother_receipt_id FROM store_commerce_point_operations').get().mother_receipt_id,'1001');
 const again=await f.call('/orders/reconcile',{order_id:r.order.id});assert.equal(again.order.points_status,'debited');assert.equal(f.state.writes.length,1);
});
test('lost refund finalization recovers without a second return or permission to ship',async t=>{
 const f=fixture(t),{order}=await f.order();f.state.adjustHook=()=>{f.state.failFinalize=true;};assert.equal((await f.action(order,'cancel')).status,503);
 const r=await f.call('/orders/reconcile',{order_id:order.id});assert.equal(r.order.points_status,'refunded');assert.equal(r.order.payment_status,'cancelled');
 assert.deepEqual(f.state.writes.map(o=>o.points),[-50,50]);assert.equal(f.state.balance,500);
 assert.equal((await f.action(r.order,'ship',{tracking_number:'TEST'},A)).status,409);
});
test('missing or mismatched reconciliation cannot unlock or cause another mother write',async t=>{
 for(const kind of ['missing','wrong','read']){
  const f=fixture(t);f.state.failure='throw';const {order}=await f.order();
  f.points.lookup=async()=>{if(kind==='read')throw Error('offline');return kind==='wrong'?{success:true,points:-50,mother_receipt_id:'1'}:null;};
  for(let i=0;i<2;i++)assert.equal((await f.call('/orders/reconcile',{order_id:order.id})).order.points_status,'unknown');
  assert.equal(f.state.writes.length,1);assert.equal(f.sql.prepare('SELECT status FROM store_cashier_requests').get().status,'unknown');
 }
});
test('reconciliation is buyer or current shop owner only, never client identity fallback',async t=>{
 const f=fixture(t);f.state.failure='throw';const {order}=await f.order();let reads=0;f.points.lookup=async()=>{reads++;return null;};
 assert.equal((await f.call('/orders/reconcile',{order_id:order.id},null)).status,401);
 assert.equal((await f.call('/orders/reconcile',{order_id:order.id,buyer_uid:B,point_identity:P},C)).status,404);
 assert.equal((await f.call('/orders/reconcile',{order_id:order.id,scope:'merchant'},B)).status,403);
 assert.equal(reads,0);assert.equal((await f.call('/orders/reconcile',{order_id:order.id,scope:'merchant'},A)).status,200);assert.equal(reads,1);
});
test('refund cannot use a changed identity or an unverified original debit',async t=>{
 const f=fixture(t),{order}=await f.order();f.state.ledger.clear();
 const r=await f.action(order,'cancel');assert.equal(r.order.points_status,'refund_unknown');assert.equal(f.state.writes.length,1);
 assert.equal((await f.action(r.order,'cancel')).status,409);assert.equal(f.state.balance,450);
});
test('an absent shared lock prevents the sending claim and external deduction',async t=>{
 const f=fixture(t),data=await f.data();let reads=0;f.state.readHook=()=>{if(++reads===2)f.sql.exec('DELETE FROM store_cashier_requests');};
 const r=await f.call('/orders',data);assert.equal(r.order.points_status,'pending');assert.equal(f.state.writes.length,0);
 assert.equal((await f.call('/orders/reconcile',{order_id:r.order.id})).order.points_status,'pending');assert.equal(f.state.writes.length,0);
});
