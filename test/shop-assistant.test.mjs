import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { assistantIntent, assistantReply } from '../worker/shop-assistant.mjs';
import { readMallSummary, consumeShopKeywords } from '../worker/store-line-keywords.mjs';

const [A,B,C,D]=['a','b','c','d'].map(x=>'U'+x.repeat(32));
const now=new Date('2026-09-11T05:00:00Z');
const event=(text,userId=C)=>({type:'message',source:{type:'user',userId},replyToken:'fake',message:{type:'text',text}});
function fixture(t) {
  const sql=new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  sql.exec('CREATE TABLE users(line_id TEXT,role TEXT,name TEXT)');
  for(const file of ['0029_store_shop_catalog.sql','0030_store_cashier_requests.sql','0034_store_commerce.sql','0035_store_product_purchase_mode.sql','0064_store_product_shipping.sql'])
    sql.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
  for(const [uid,role] of [[A,'store'],[B,'admin'],[C,'member'],[D,'redeem']])
    sql.prepare('INSERT INTO users VALUES(?,?,?)').run(uid,role,'測試會員');
  const a=crypto.randomUUID(),b=crypto.randomUUID();
  for(const [id,uid,name,address,pct] of [[a,A,'甲咖啡','桃園市中壢區',10],[b,B,'乙咖啡','臺北市大安區',20]]){
    const pid=crypto.randomUUID();
    sql.prepare("INSERT INTO store_shop_stores(id,owner_uid,name,status,updated_at,address,category,image_url) VALUES(?,?,?,'active','now',?,'餐飲','https://example.org/img.jpg')").run(id,uid,name,address);
    sql.prepare("INSERT INTO store_shop_products(id,shop_id,title,price_cents,status,updated_at,request_key,redeem_type,redeem_value) VALUES(?,?,'拿鐵',12500,'active','now',?,'percent',?)").run(pid,id,id,pct);
    sql.prepare("INSERT INTO store_cashier_requests(actor_id,request_id,customer_id,fingerprint,status,updated_at) VALUES(?,?,?,?,'succeeded','2026-09-10 16:00:00')").run(uid,id,C,JSON.stringify({mode:'redeem',productId:pid,amount:1000,deductPoints:100}));
  }
  for(const [id,paid,cents] of [[a,'2026-09-10T16:00:00Z',10000],[a,'2026-09-10T15:59:59Z',50200],[a,'2026-08-31T15:59:59Z',61000],[b,'2026-09-11T03:10:00Z',99900]])
    sql.prepare("INSERT INTO store_commerce_orders(id,shop_id,buyer_uid,request_key,request_hash,snapshot_json,total_cents,payment_status,received_cents,created_at,updated_at,paid_at) VALUES(?,?,?,?,'hash','{}',?,'paid',?,?,'now',?)").run(crypto.randomUUID(),id,C,paid,cents,cents,'2026-08-01T08:00:00Z',paid);
  const queries=[];
  const db={prepare(q){queries.push(q);assert.match(q.trim(),/^(SELECT|WITH)\b/);
    return {bind(...args){return {async first(){return sql.prepare(q).get(...args)||null;},async all(){return {results:sql.prepare(q).all(...args)};}}}}}};
  const env={ACTMASTER_DB:db,LINE_CHANNEL_SECRET:'example',LINE_CHANNEL_ACCESS_TOKEN:'fake'};
  const ask=(e,fetcher=()=>{throw Error('unexpected network');},when=now)=>assistantReply(e,assistantIntent(e),env,readMallSummary,when,fetcher,()=>0);
  return {env,sql,queries,a,b,ask};
}
const action=(card,type)=>card.footer.contents.find(b=>b.action.type===type)?.action;
test('assistant routing leaves prior keywords, irrelevant requests, and rooms alone',()=>{
  for(const text of ['777','888','246','商城業績','找商品 咖啡','廠商專區','我的名片','我的購物金','我有多少購物金','推薦好友','如何開店','推薦活動','找會員','我要查訂單 123','AI找店\n地址'])
    assert.equal(assistantIntent(event(text)),null,text);
  for(const type of ['group','room'])assert.equal(assistantIntent({...event('AI助理'),source:{type,userId:A}}),null);
  for(const text of ['今天的營業額是多少？','查一下我的業績','我今天生意如何','我的店家目前營運狀況','待核帳訂單','這個月業績如何','今天有幾筆訂單','今天賣了多少錢','目前有幾筆待出貨的訂單'])
    assert.equal(assistantIntent(event(text))?.kind,'sales',text);
  for(const text of ['中壢有哪些咖啡店','桃園有哪裡可以按摩','我想找會做LINE官方帳號的公司','有沒有提供洗冷氣服務的店家','附近有什麼好吃的'])
    assert.equal(assistantIntent(event(text))?.kind,'find',text);
});
test('Taiwan calendar, owner-only aggregates including admins, QR receivable distinct',async t=>{
  const {ask,queries,sql}=fixture(t);
  for(const uid of [C,D]){
    assert.doesNotMatch(JSON.stringify(await ask(event('AI助理',uid))),/營業概況/);
    assert.match((await ask(event('今天生意如何',uid))).contents.body.contents[1].text,/僅限/);
  }
  assert(!queries.some(q=>q.includes('store_commerce_orders')));
  const today=JSON.stringify(await ask(event('今天生意如何',A)));
  assert.match(today,/今日成立訂單 0 筆/);
  assert.match(today,/今日網購已核帳 1 筆，NT\$ 100/);
  assert.match(today,/折抵後應收 NT\$ 900/);
  assert.doesNotMatch(today,/999|乙咖啡/);
  assert.match(JSON.stringify(await ask(event('本月業績',A))),/本月網購已核帳 2 筆，NT\$ 602/);
  assert.match(JSON.stringify(await ask(event('上個月業績',A))),/上月網購已核帳 1 筆，NT\$ 610/);
  assert.match(JSON.stringify(await ask(event('我的營業概況',B))),/今日網購已核帳 1 筆，NT\$ 999/);
  sql.prepare('INSERT INTO users VALUES(?,?,?)').run(A,'admin','duplicate');
  assert.doesNotMatch(JSON.stringify(await ask(event('今天生意如何',A))),/已核帳/);
});
test('public results, location prompt, discounts and visibility',async t=>{
  const {ask,sql,a}=fixture(t);
  assert.match((await ask(event('附近有什麼好吃的'))).text,/地區/);
  const cards=(await ask(event('中壢有哪些咖啡店'))).contents.contents;
  assert.equal(cards.length,1);
  assert.match(JSON.stringify(cards),/10% · 12 點，試算應付 NT\$ 113/);
  assert(!JSON.stringify(cards).includes(A));
  assert(cards[0].hero);
  assert.equal(action(cards[0],'uri').uri.startsWith('https://shop.smartmenu.tw/'),true);
  assert.match(JSON.stringify((await ask(event('推薦折抵比例最高的餐廳'))).contents.contents[0]),/乙咖啡/);
  assert.equal((await ask(event('我有 3,000 購物金，可以去哪裡消費？'))).contents.contents.length,2);
  sql.prepare("UPDATE store_shop_products SET status='draft' WHERE shop_id=?").run(a);
  assert.doesNotMatch(JSON.stringify(await ask(event('AI找店 桃園 咖啡'))),/拿鐵|折抵 10%/);
  sql.prepare("UPDATE store_shop_stores SET status='draft' WHERE id=?").run(a);
  assert.doesNotMatch(JSON.stringify(await ask(event('AI找店 咖啡'))),/甲咖啡/);
  sql.prepare("UPDATE users SET role='member' WHERE line_id=?").run(B);
  assert.match((await ask(event('AI找店 咖啡'))).altText,/沒有符合/);
});
test('model suggests terms only, never renders generated store info or receives account data',async t=>{
  const {env,ask}=fixture(t);
  env.OPENAI_API_KEY='fake';
  let sent;
  const msg=await ask(event('AI找店 桃園 鮮奶咖'),async(url,init)=>{
    sent=JSON.parse(init.body).messages.at(-1).content;
    return Response.json({choices:[{message:{content:'{"terms":["拿鐵","虛構店家"]}'}}]});
  });
  assert.equal(sent,'鮮奶咖');
  assert.match(JSON.stringify(msg),/甲咖啡/);
  assert.doesNotMatch(JSON.stringify(msg),/乙咖啡|虛構店家/);
  assert.match((await ask(event('AI找店 桃園 鮮奶咖'),async()=>Response.error())).altText,/沒有符合/);
});
test('interest is member, store and owner bound, time-limited, retried once per local day',async t=>{
  const {ask,sql,a}=fixture(t);
  const card=(await ask(event('AI找店 桃園 咖啡'))).contents.contents[0];
  const data=action(card,'postback').data;
  const tap={...event(''),type:'postback',postback:{data}};
  const calls=[];
  const push=async(url,init)=>{
    calls.push({url,body:JSON.parse(init.body),key:init.headers['X-Line-Retry-Key']});
    return calls.length===1?new Response(null,{status:200}):new Response(null,{status:409,headers:{'x-line-accepted-request-id':'saved'}});
  };
  assert.match((await ask(tap,push)).text,/已送出/);
  assert.match((await ask(tap,push)).text,/不會重複/);
  assert.equal(calls[0].key,calls[1].key);
  assert.equal(calls[0].body.to,A);
  assert(!JSON.stringify(calls[0].body.messages).includes(C));
  assert.match((await ask({...tap,source:event('',D).source},push)).text,/失效/);
  assert.match((await ask(tap,push,new Date(+now+86400000))).text,/失效/);
  sql.prepare('UPDATE store_shop_stores SET owner_uid=? WHERE id=?').run(D,a);
  assert.match((await ask(tap,push)).text,/失效/);
  assert.equal(calls.length,2);
});
test('mixed message batches and fallback preserve single replies',async t=>{
  const {env}=fixture(t);
  const out=[],reply=async m=>out.push(m);
  const unknown=event('你好'),ask=event('AI助理');
  const rest=await consumeShopKeywords([ask,ask,unknown,{...ask,mode:'standby',replyToken:'s'},{...ask,replyToken:''}],env,reply);
  assert.deepEqual(rest,[unknown]);
  assert.equal(out.length,1);
  assert.match(out[0].messages[0].altText,/AI 助理/);
  await consumeShopKeywords([ask],{},reply);
  assert.match(out[1].messages[0].text,/稍後再試/);
});
