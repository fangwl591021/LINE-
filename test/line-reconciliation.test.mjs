import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {consumeLineReconciliation} from '../worker/line-reconciliation.mjs';

const reviewer='U'+'a'.repeat(32),assistant='U'+'b'.repeat(32),other='U'+'c'.repeat(32);
function fixture(t){
  const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
  sql.exec(readFileSync(new URL('../migrations/0101_line_reconciliation.sql',import.meta.url),'utf8'));
  sql.exec(`CREATE TABLE users(line_id TEXT PRIMARY KEY,name TEXT,role TEXT,member_number TEXT);
    CREATE TABLE orders(order_id TEXT,buyer_id TEXT,buyer_name TEXT,order_type TEXT,payment_status TEXT,gross_amount INTEGER,paid_at TEXT,created_at TEXT);
    CREATE TABLE partner_bonus_performance_date_events(order_id TEXT,version INTEGER,value TEXT);
    CREATE TABLE partner_bonus_deal_confirmations(order_id TEXT);
    INSERT INTO orders VALUES('order-abcd1234','buyer','測試會員','tenant_annual_fee','paid',6300,'2026-11-23T04:00:00Z','2026-11-23T04:00:00Z');
    INSERT INTO orders VALUES('order-efgh5678','buyer','測試會員','tenant_annual_fee','paid',6300,'2026-11-15T04:00:00Z','2026-11-15T04:00:00Z');`);
  for(const [uid,role] of [[reviewer,'reviewer'],[assistant,'assistant'],[other,'']]){
    sql.prepare('INSERT INTO users VALUES(?,?,?,?)').run(uid,'example','admin','');
    if(role)sql.prepare('INSERT INTO line_recon_actors VALUES(?,?)').run(uid,role);
  }
  sql.exec("INSERT INTO users VALUES('buyer','測試會員','user','20261111001')");
  const db={prepare(query){return {bind(...args){return {
    async first(){return sql.prepare(query).get(...args)||null;},
    async all(){return {results:sql.prepare(query).all(...args)};},
    async run(){
      assert.match(query,/^(?:INSERT INTO|UPDATE|DELETE FROM) line_recon_/);
      return {meta:{changes:Number(sql.prepare(query).run(...args).changes)}};
    }
  };}};}};
  const env={ACTMASTER_DB:db,OPENAI_API_KEY:'synthetic',LINE_CHANNEL_ACCESS_TOKEN:'fake-line'};
  const replies=[],calls=[];
  let serial=10000;
  const make=(uid,text,source='user')=>{
    const id=String(++serial);
    return {type:'message',replyToken:id,source:{type:source,userId:uid},message:text===null?{type:'image',id}:{type:'text',text,id}};
  };
  const fetcher=async(url,init)=>{
    calls.push(url);
    if(url.startsWith('https://api-data.line.me'))return new Response(Uint8Array.from([255,216,255]),{headers:{'content-type':'image/jpeg'}});
    assert.equal(url,'https://api.openai.com/v1/responses');
    const body=JSON.parse(init.body);
    assert.equal(body.store,false);assert.equal(body.input[0].content[0].type,'input_image');
    return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({
      rows:[{name:'測試會員',referrer:'測試推薦人',sequence:1,amount:3000,paid:'已付'}],statedTotal:3000
    })}]}]});
  };
  const send=events=>consumeLineReconciliation(Array.isArray(events)?events:[events],env,null,async payload=>{replies.push(payload.messages[0].text);return {success:true};},fetcher);
  return {sql,make,send,replies,calls,last:()=>replies.at(-1)};
}

test('does not expose drafts to other administrators or to groups and preserves unrelated messages',async t=>{
  const f=fixture(t), unrelated=f.make(other,'查 店家'), image=f.make(reviewer,null);
  assert.deepEqual(await f.send([f.make(other,'對帳 11 月'),f.make(reviewer,'對帳 11 月','group'),unrelated,image]),[unrelated,image]);
  assert.deepEqual(f.replies,[]);assert.deepEqual(f.calls,[]);
});

test('two allowlisted accounts share a monthly draft, see duplicates and select a paid order',async t=>{
  const f=fixture(t);
  await f.send(f.make(assistant,'對帳 2026-11'));
  const photo=f.make(assistant,null);
  await f.send(photo);await f.send(photo);
  assert.equal(f.calls.length,2);
  assert.match(f.last(),/多筆已收款/);
  await f.send(f.make(assistant,'測試會員用 11/23 那筆'));
  assert.match(f.last(),/abcd1234/);
  await f.send(f.make(reviewer,'對帳 2026-11'));
  assert.match(f.last(),/已選帳單 abcd1234/);
  await f.send(f.make(reviewer,'更正 測試會員 獎金 1500'));
  assert.match(f.last(),/明細減原圖差額 NT\$-1,500/);
  await f.send(f.make(assistant,'對帳草稿'));
  assert.match(f.last(),/小計 NT\$1,500/);
  await f.send(f.make(assistant,'確認入帳'));
  assert.match(f.last(),/請由 Tonyfang/);
  await f.send(f.make(reviewer,'確認入帳'));
  assert.match(f.last(),/admin\.html\?tab=bonus/);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM partner_bonus_deal_confirmations').get().n,0);
  await f.send(f.make(assistant,'離開對帳'));
  const next=f.make(assistant,null);assert.deepEqual(await f.send(next),[next]);
});
