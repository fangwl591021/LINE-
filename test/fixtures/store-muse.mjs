import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleMuse} from '../../worker/store-muse.mjs';
// Only the isolated actor c is a platform administrator.
export const storeInviteProfileView=row=>({role:row.line_id===uid('c')?'admin':'user'});
export const uid=k=>'U'+k.repeat(32);
export function fixture(t){
  const sql=new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  sql.exec(`CREATE TABLE users(line_id TEXT PRIMARY KEY,row_id TEXT,legacy_line_id TEXT,point_line_id TEXT,role TEXT,name TEXT,phone TEXT);
    CREATE TABLE user_identity_links(old_line_id TEXT,new_line_id TEXT,status TEXT);
    CREATE TABLE card_contacts(row_id TEXT PRIMARY KEY,profile_user_id TEXT,line_id TEXT,owner_user_id TEXT,
      visibility TEXT DEFAULT 'public',source_type TEXT DEFAULT 'self_profile',archived_at TEXT,merged_into_row_id TEXT,ai_review_status TEXT);
    CREATE TABLE exchange_zone_posts(post_handle TEXT PRIMARY KEY,author_user_id TEXT,status TEXT DEFAULT 'published',expires_at TEXT);
    CREATE TABLE card_social_likes(card_id TEXT,owner_user_id TEXT,liker_user_id TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE exchange_zone_post_likes(like_id INTEGER PRIMARY KEY AUTOINCREMENT,post_handle TEXT,user_id TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE ai_match_interests(interest_id INTEGER PRIMARY KEY AUTOINCREMENT,target_card_row_id TEXT,target_owner_user_id TEXT,sender_user_id TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE store_shop_stores(id TEXT PRIMARY KEY,owner_uid TEXT,name TEXT,status TEXT);
    CREATE TABLE store_shop_products(id TEXT,shop_id TEXT,title TEXT,description TEXT,image_url TEXT,price_cents INTEGER,
      redeem_type TEXT,redeem_value INTEGER,status TEXT,category TEXT,purchase_mode TEXT,shipping_fee_cents INTEGER,version INTEGER,updated_at TEXT);
    INSERT INTO store_shop_products(id,shop_id,title,status) VALUES('p','A','測試商品','active');
    CREATE TABLE store_commerce_orders(id TEXT,shop_id TEXT,payment_status TEXT,points_status TEXT,created_at TEXT,buyer_uid TEXT);
    CREATE TABLE store_shopline_orders(order_id TEXT,shop_id TEXT,state TEXT);
    INSERT INTO store_commerce_orders VALUES ('1','A','paid','none',datetime('now'),'private1'),('2','B','cancelled','none',datetime('now'),'private2');
    INSERT INTO store_shopline_orders VALUES ('2','B','expired');`);
  for(const [k,role] of [['a','store'],['b','店長'],['c','admin'],['d','member']]){
    sql.prepare('INSERT INTO users(line_id,role) VALUES(?,?)').run(uid(k),role);
    if(k==='a'||k==='b')sql.prepare("INSERT INTO store_shop_stores VALUES(?,?,'測試商店','active')").run(k.toUpperCase(),uid(k));
  }
  sql.exec(readFileSync(new URL('../../migrations/0113_store_muse.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../../migrations/0115_muse_shop_operations.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../../migrations/0114_muse_store_access.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../../migrations/0116_muse_opportunity_radar.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../../migrations/0117_muse_contact_requests.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../../migrations/0118_muse_reminder_summary.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../../migrations/0119_muse_contact_reply.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../../migrations/0120_muse_event_cursor.sql',import.meta.url),'utf8'));
  sql.exec(`CREATE TABLE member_chat_blocks(member_id TEXT,blocked_id TEXT);
    CREATE TABLE member_chat_preferences(member_id TEXT,accepting INTEGER);
    ALTER TABLE card_contacts ADD COLUMN name TEXT;
    ALTER TABLE card_contacts ADD COLUMN updated_at TEXT;
    ALTER TABLE card_contacts ADD COLUMN pool_eligible INTEGER DEFAULT 0;
    ALTER TABLE exchange_zone_posts ADD COLUMN title TEXT;`);
  const db={prepare(q){
    const s=sql.prepare(q);let args=[];
    return {bind(...a){args=a;return this;},async first(){return s.get(...args)||null;},
      async all(){return {success:true,results:s.all(...args)};},async run(){return s.run(...args);}};
  }};
  const model={};
  const fetcher=async(url,opts)=>{
    if(model.reply && url==='https://api.openai.com/v1/chat/completions')return model.reply(opts);
    const {headers}=opts;
    assert.equal(url,'https://api.line.me/v2/profile');
    const key=headers.Authorization.slice(7);
    return /^[abcd]$/.test(key)?Response.json({userId:uid(key)}):new Response('',{status:401});
  };
  async function call(path,user,data,shop,status=200){
    const headers={'content-type':'application/json'};
    if(user)headers.authorization='Bearer '+user;
    if(shop)headers['X-Workspace-Id']=shop;
    const req=new Request('https://test.invalid/api/muse/'+path,{headers,method:data===undefined?'GET':'POST',body:JSON.stringify(data)});
    const res=await handleMuse(req,{ACTMASTER_DB:db,EXCHANGE_ZONE_ACCESS_MODE:'open',OPENAI_API_KEY:model.reply?'fake':''},storeInviteProfileView,fetcher);
    const out=await res.json();
    if(status)assert.equal(res.status,status,path+' '+(out.code||''));
    return {...out,http:res.status};
  }
  const enable=(shop='A',enabled=true)=>call('admin/access','c',{enabled,owner_uid:uid(shop.toLowerCase())},shop);
  async function setup(shop='A'){
    await enable(shop);
    const issued=await call('binding/code',shop.toLowerCase(),{},shop);
    const bound=await call('bind',null,{code:issued.code});
    return {...bound,...issued,expiry:bound.expires_at};
  }
  const task=async(type='echo_test',payload={text:'測試'},u='a')=>(await call('tasks',u,{type,payload})).task.id;
  const finish=(id,token,lease,text='測試',status=200)=>call('tasks/'+id+'/complete',token,{claim_token:lease,result:{text}},null,status);
  return {call,enable,setup,task,finish,sql,db,fetcher,model};
}
