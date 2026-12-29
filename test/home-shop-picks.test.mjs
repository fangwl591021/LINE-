import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {handleHomeShopPicks} from '../worker/home-shop-picks.mjs';

function fixture(t){
  const sql=new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  const admin='U'+'a'.repeat(32),member='U'+'b'.repeat(32);
  sql.exec(`CREATE TABLE users(row_id TEXT,line_id TEXT,legacy_line_id TEXT,point_line_id TEXT,role TEXT,name TEXT,phone TEXT);
    CREATE TABLE user_identity_links(old_line_id TEXT,new_line_id TEXT,status TEXT);
    CREATE TABLE store_shop_stores(id TEXT PRIMARY KEY,name TEXT,status TEXT,owner_uid TEXT,image_url TEXT);
    CREATE TABLE store_shop_products(id TEXT PRIMARY KEY,shop_id TEXT,title TEXT,image_url TEXT,price_cents INTEGER,status TEXT,updated_at TEXT);
    CREATE TABLE app_meta(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT);
    INSERT INTO users VALUES('admin','${admin}','','','admin','Admin',''),('member','${member}','','','user','Member','');
    INSERT INTO app_meta VALUES('system_ticker','keep','');`);
  for(let i=1;i<=13;i++){
    sql.prepare("INSERT INTO store_shop_stores VALUES(?,?,'active',?,'cover')").run('s'+i,'店'+i,admin);
    sql.prepare("INSERT INTO store_shop_products VALUES(?,?,?,'',5000,'active',?)").run('p'+i,'s'+i,'商品'+i,'2026-12-'+String(i).padStart(2,'0'));
  }
  sql.exec("INSERT INTO store_shop_products VALUES('older','s1','舊款','photo',3500,'active','2025-09-01')");
  const db={prepare:query=>({bind:(...args)=>({
    all:()=>({results:sql.prepare(query).all(...args)}),
    run:()=>({meta:sql.prepare(query).run(...args)})
  })})};
  const call=async (body,token='admin')=>{
    const req=new Request('https://example.test/v1/store-shop/'+(body?'admin/':'')+'home-picks',body?{
      method:'POST',headers:token?{Authorization:'Bearer '+token}:{},body:JSON.stringify(body)
    }:{});
    return handleHomeShopPicks(req,{ACTMASTER_DB:db},r=>r,async()=>Response.json({userId:token==='admin'?admin:member}));
  };
  return {call,sql,get:async()=> (await (await call()).json()).products};
}

test('home picks prioritize chosen products and fill ten distinct shops, never exposing private fields',async t=>{
  const {call,get,sql}=fixture(t);
  const before=await get();
  assert.equal(before.length,10);
  assert.equal(before[0].id,'p13');
  assert.equal(before[0].image_url,'cover');
  assert.equal((await call({version:0,ids:['older','p4']})).status,200);
  const rows=await get();
  assert.deepEqual(rows.slice(0,3).map(p=>p.id),['older','p4','p13']);
  assert.equal(new Set(rows.map(p=>p.shop_id)).size,10);
  assert.equal(rows.filter(p=>p.selected).length,2);
  assert.equal(rows[0].image_url,'photo');
  assert.deepEqual(Object.keys(rows[0]).sort(),['id','image_url','price_cents','selected','shop_id','shop_name','title']);
  sql.exec("UPDATE store_shop_products SET status='archived' WHERE id='older';UPDATE store_shop_stores SET status='draft' WHERE id='s4';UPDATE store_shop_stores SET owner_uid=(SELECT line_id FROM users WHERE role='user') WHERE id='s13'");
  const remaining=await get();
  assert.equal(remaining.length,10);
  assert(!remaining.some(p=>p.selected||['s4','s13'].includes(p.shop_id)));
  assert.equal((await call({version:1,ids:['p4']})).status,409);
  assert.equal((await call({version:1,ids:['p13']})).status,409);
  assert.equal((await call({version:1,ids:[]})).status,200);
  sql.exec("UPDATE store_shop_products SET status='draft'");
  assert.deepEqual(await get(),[]);
  assert.equal(sql.prepare("SELECT value FROM app_meta WHERE key='system_ticker'").get().value,'keep');
});

test('only an authenticated administrator can select, enforcing capacity, eligibility and revision',async t=>{
  const {call,get}=fixture(t);
  const body={version:0,ids:['p3']};
  assert.equal((await call(body,'')).status,401);
  assert.equal((await call({...body,role:'admin'},'member')).status,403);
  for(const ids of [['p1','p1'],[null],Array.from({length:11},(_,i)=>'p'+(i+1))]){
    assert.equal((await call({version:0,ids})).status,400);
  }
  for(const ids of [['older','p1'],['missing']])assert.equal((await call({version:0,ids})).status,409);
  assert.equal((await call(body)).status,200);
  assert.equal((await call({...body,ids:['p2']})).status,409);
  assert.equal((await get())[0].id,'p3');
});
