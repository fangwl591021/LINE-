import {recordMuseShopInterest} from '../worker/muse-shop-operations.mjs';
import {deliverMuseOwnerDigest,sweepMuse} from '../worker/store-muse.mjs';
import {listingPolicyVersion,listingReviewPromptVersion,listingCategories,readListingReviewSnapshot} from '../worker/store-listing-review.mjs';
import {normalizeProduct} from '../worker/store-shop.mjs';
import {test} from 'node:test';
import {createHash,randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {fixture,uid} from './fixtures/store-muse.mjs';
import worker from '../worker-entry.mjs';
const origin='https://test.invalid',api='/api/muse/',redirect='https://agent.meta.ai/api/hatch/oauth/callback';
async function mobile(t,shop='A',f=fixture(t),auto=true){
  const {db,call,enable}=f;
  const owner=shop.toLowerCase();
  if(auto)await enable(shop);
  const {binding_id:ref}=await call('binding/mobile',owner,{},shop);
  assert.match(ref,/^pp_[a-f0-9]{32}$/);
  const path=api+'mcp/'+ref;
  const send=(target,body,headers={})=>worker.fetch(new Request(origin+target,{
    method:body==null?'GET':'POST',body:body==null?undefined:body instanceof URLSearchParams?body:JSON.stringify(body),
    headers:{...(body instanceof URLSearchParams?{}:{'Content-Type':'application/json'}),Origin:origin,...headers}
  }),{ACTMASTER_DB:db},{});
  const verifier=randomBytes(32).toString('base64url');
  const challenge=createHash('sha256').update(verifier).digest('base64url');
  const query=new URLSearchParams({response_type:'code',client_id:ref,scope:'mcp:read mcp:write',state:'test123',
    redirect_uri:redirect,code_challenge_method:'S256',code_challenge:challenge,resource:origin+path}).toString();
  const pair=(action,extra={})=>send(api+'oauth/'+action,{query,ref,...extra});
  const exchange=(code,extra={})=>send(api+'oauth/token',new URLSearchParams({client_id:ref,redirect_uri:redirect,
    grant_type:'authorization_code',code,code_verifier:verifier,resource:origin+path,...extra}));
  const status=async()=> (await call('binding',owner,undefined,shop)).binding;
  const confirm=async()=>call('binding/confirm',owner,{binding_id:(await status()).binding_id},shop);
  async function connect(){
    const {code}=await (await pair('request')).json();
    await confirm();
    const token=await (await exchange(code)).json();
    assert.equal(token.expires_in,7776000);return token.access_token;
  }
  const rpc=(token,method,params={})=>send(path,{jsonrpc:'2.0',id:3,method,params},{Authorization:'Bearer '+token});
  const tool=async(token,name,args={})=>{
    const r=await rpc(token,'tools/call',{name,arguments:args});
    assert.equal(r.status,200);
    return JSON.parse((await r.json()).result.content[0].text);
  };
  return {...f,ref,path,send,query,exchange,pair,status,confirm,connect,rpc,tool};
}

test('public MCP discovery, mobile client registration and trusted OAuth return only',async t=>{
  const {ref,send,path,query}=await mobile(t);
  const auth=await send(path,{method:'initialize'});
  assert.equal(auth.status,401);assert.ok(auth.headers.get('www-authenticate').includes('oauth-protected-resource'+path));
  const metadata=await (await send('/.well-known/oauth-protected-resource'+path)).json();
  assert.equal(metadata.resource,origin+path);
  const issuer=await (await send('/.well-known/oauth-authorization-server')).json();
  assert.deepEqual(issuer.code_challenge_methods_supported,['S256']);
  assert.equal((await send(api+'oauth/register',{redirect_uris:[redirect]})).status,201);
  assert.equal((await send(api+'oauth/register',{redirect_uris:[redirect+'.invalid']})).status,400);
  const u=api+'oauth/authorize?';
  const form=await send(u+query);
  assert.equal(form.status,200);assert.match(form.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  for(const q of [query+'&redirect_uri='+redirect,query.replace('S256','plain'),query.replace('agent.meta.ai','example.org'),
    query.replace('client_id='+ref,'client_id=no'),query.replace('state=test123','state='),query.replace('mcp%3Awrite','admin')]){
    assert.equal((await send(u+q)).status,400);
  }
  assert.equal((await send(path,{}, {Origin:'https://bad.invalid'})).status,403);
  assert.equal((await send(api+'oauth/request',{query,ref},{Origin:'https://bad.invalid'})).status,400);
});

test('no grant from public instruction alone, PKCE, shop confirmation, single-use and revocation',async t=>{
  const {pair,call,confirm,query,ref,exchange,status,sql,rpc}=await mobile(t);
  assert.equal((await exchange('oa_'+'a'.repeat(64))).status,400);
  const {code,number}=await (await pair('request')).json();
  assert.match(number,/^\d{6}$/);
  assert.equal((await status()).binding_id,ref+'.ask.'+number);
  assert.equal((await pair('request')).status,403);
  assert.equal((await exchange(code)).status,400);
  assert.equal((await (await pair('check',{code})).json()).approved,false);
  const confirmData={binding_id:(await status()).binding_id};
  await call('binding/confirm','b',confirmData,'A',403);
  await call('binding/confirm','c',confirmData,'A',403);
  await confirm();
  await call('binding/confirm','a',confirmData,'A',409);
  assert.equal((await (await pair('check',{code})).json()).approved,true);
  for(const patch of [{code_verifier:'x'.repeat(43)},{redirect_uri:redirect+'.bad'},{client_id:'pointpass'},
    {resource:origin+api+'mcp/pp_'+'a'.repeat(32)}]){
    assert.equal((await exchange(code,patch)).status,400);
  }
  const both=await Promise.all([exchange(code),exchange(code)]);
  assert.deepEqual(both.map(r=>r.status).sort(),[200,400]);
  const {access_token:token}=await both.find(r=>r.ok).json();
  assert.equal((await status()).state,'bound');
  const stored=JSON.stringify(sql.prepare('select * from muse_tokens').all());
  for(const val of [code,token,query])assert.ok(!stored.includes(val));
  await call('binding/revoke','a',{binding_id:(await status()).binding_id});
  assert.equal((await rpc(token,'tools/list')).status,401);
});

test('mobile cancellation, supersession and 5 minute expiry invalidate handoff',async t=>{
  const f=fixture(t);
  for(const action of ['cancel','rotate','expire','disable']){
    const {pair,sql,exchange,status,confirm,enable,call}=await mobile(t,'A',f);
    const {code}=await (await pair('request')).json();
    await confirm();
    if(action==='cancel')assert.equal((await pair('cancel',{code})).status,200);
    if(action==='rotate')await call('binding/mobile','a',{});
    if(action==='expire')sql.exec('UPDATE muse_tokens SET expires_at=unixepoch()-1');
    if(action==='disable')await enable('A',false);
    assert.equal((await pair('check',{code})).status,403);
    assert.equal((await exchange(code)).status,400);
    if(action==='cancel')assert.equal((await status()).state,'revoked');
  }
});

test('two store MCP echo and draft lifecycle hides credentials and preserves approval',async t=>{
  const f=fixture(t);
  const a=await mobile(t,'A',f,false),b=await mobile(t,'B',f,false);
  const ta=await a.connect(),tb=await b.connect();
  assert.equal((await a.rpc(tb,'tools/list')).status,403);
  const init=await (await a.rpc(ta,'initialize',{protocolVersion:'2025-06-18'})).json();
  assert.equal(init.result.protocolVersion,'2025-06-18');
  const tools=(await (await a.rpc(ta,'tools/list')).json()).result.tools;
  assert.deepEqual(tools.map(x=>x.name),['connection_status','claim_task','complete_task','check_reminders','check_event_details']);
  assert.equal((await a.tool(ta,'connection_status')).connected,true);
  const draft=await a.task('promo_copy',{text:'商品促銷'});
  assert.equal((await a.tool(ta,'claim_task',{echo_only:true})).task,null);
  const echo=await a.task();
  const item=await a.tool(ta,'claim_task',{echo_only:true});
  assert.equal(item.task_id,echo);
  assert.ok(!/claim_token|muse_|mc_|owner_uid|workspace_id/.test(JSON.stringify(item)));
  const result={task_id:echo,batch:item.batch,text:item.payload.text};
  assert.equal((await b.rpc(tb,'tools/call',{name:'complete_task',arguments:result})).status,403);
  assert.equal((await a.tool(ta,'complete_task',result)).task.status,'completed');
  assert.ok((await a.tool(ta,'complete_task',result)).replayed);
  const job=await a.tool(ta,'claim_task');
  assert.equal(job.task_id,draft);
  assert.equal((await a.tool(ta,'complete_task',{task_id:draft,batch:job.batch,text:'滿額贈'})).task.status,'pending_approval');
  assert.equal((await a.call('tasks/'+draft,'a')).task.adopted_copy,null);
  await a.call('tasks/'+draft+'/approve','a',{});
  assert.equal((await a.call('tasks/'+draft,'a')).task.adopted_copy,'滿額贈');
});

const novel={title:'紅茶',price_twd:60,description:'台灣茶葉',image_description:'白瓷茶杯',request_key:'request_01'};
async function operations(t,mode='off'){
  const a=await mobile(t),{sql,db,call}=a;
  sql.exec(`ALTER TABLE store_shop_stores ADD COLUMN version INTEGER DEFAULT 1;
   ALTER TABLE store_commerce_orders ADD COLUMN fulfillment_status TEXT DEFAULT 'unfulfilled';
   ALTER TABLE store_commerce_orders ADD COLUMN paid_at TEXT;
   ALTER TABLE store_commerce_orders ADD COLUMN total_cents INTEGER;
   ALTER TABLE store_commerce_orders ADD COLUMN snapshot_json TEXT;
   ALTER TABLE store_shop_products ADD COLUMN request_key TEXT;
   CREATE UNIQUE INDEX ureq ON store_shop_products(shop_id,request_key);
   CREATE TABLE store_cashier_requests(actor_id TEXT,status TEXT,updated_at TEXT,fingerprint TEXT);
   CREATE TABLE store_listing_reviews(scope TEXT,content_hash TEXT,policy_version TEXT,decision TEXT,review_json TEXT,reviewed_at INTEGER);
   INSERT INTO store_shop_products(id,shop_id,title,status) VALUES('p2','B','外店','active');
   UPDATE store_commerce_orders SET total_cents=3000,paid_at=datetime('now'),payment_status='paid',
   snapshot_json='{"phone":"private3","points_used":12,"items":[{"id":"p","title":"紅茶","quantity":2}]}';`);
  db.batch=async q=>{
    sql.exec('BEGIN');
    try{const out=[];for(const s of q)out.push({meta:await s.run()});sql.exec('COMMIT');return out;}
    catch(e){sql.exec('ROLLBACK');throw e;}
  };
  const token=await a.connect(),binding_id=a.ref+'.linked';
  const owner=(op,data={},status)=>call('shop/'+op,'a',{binding_id,...data},'A',status);
  const invoke=(name,args)=>a.tool(token,name,args);
  const grant=(reminder='off',enabled=true)=>owner('permissions',{enabled,reminder});
  if(mode!==null)await grant(mode);
  return {...a,owner,token,binding_id,grant,invoke};
}
test('operations require owner opt-in per binding, expose no customer fields, filter both sale channels and store',async t=>{
  const a=await operations(t,null);
  const list=async()=> (await (await a.rpc(a.token,'tools/list')).json()).result.tools.map(k=>k.name);
  assert.equal((await list()).length,5);
  const denied=()=>a.rpc(a.token,'tools/call',{name:'query_orders_summary'});
  assert.equal((await denied()).status,403);
  await a.call('shop/permissions','b',{binding_id:a.binding_id,enabled:true,reminder:'off'},'A',403);
  await a.grant();
  assert.equal((await list()).length,10);
  const orders=await a.invoke('query_orders_summary');
  assert.equal(orders.new_today,1);assert.equal(orders.awaiting_shipment,1);
  for(const productId of ['p','p2'])a.sql.prepare("INSERT INTO store_cashier_requests VALUES(?,'succeeded',datetime('now'),?)")
    .run(uid('a'),JSON.stringify({productId,amount:60,deductPoints:6,mode:'redeem'}));
  const sales=await a.invoke('query_sales_summary',{start:orders.taipei_date,end:orders.taipei_date});
  assert.equal(sales.online.paid_cents,3000);assert.equal(sales.online.redeemed_points,12);
  assert.equal(sales.in_store.payable_cents,5400);
  assert.deepEqual(sales.online.top_products,[{title:'紅茶',quantity:2}]);
  const items=await a.invoke('query_product_list');
  assert.equal(items.products.length,1);assert.equal(items.inventory_available,false);
  assert.doesNotMatch(JSON.stringify({orders,sales,items}),/private|phone|外店|buyer_uid/);
  assert.ok((await (await a.rpc(a.token,'tools/call',{name:'query_sales_summary',arguments:{start:'2026-02-30',end:'2026-03-01'}})).json()).result.isError);
  await a.grant('off',false);
  assert.equal((await denied()).status,403);
});
test('draft replay, isolation, review required, explicit owner publication exactly once',async t=>{
  const a=await operations(t),b=await mobile(t,'B',a),bt=await b.connect();
  await a.call('shop/permissions','b',{binding_id:b.ref+'.linked',enabled:true,reminder:'off'},'B');
  const d=await a.invoke('draft_product',novel),id=d.draft_id;
  assert.equal((await a.invoke('draft_product',novel)).draft_id,id);
  const count=()=>a.sql.prepare("SELECT count(*) n FROM store_shop_products WHERE shop_id='A'").get().n;
  assert.equal(count(),1);assert.equal((await a.owner('products')).drafts[0].content.price_twd,60);
  assert.equal((await a.call('binding','a',undefined,'A')).waiting,1);
  assert.equal((await b.rpc(bt,'tools/call',{name:'query_product_drafts',arguments:{draft_id:id}})).status,403);
  await a.call('shop/publish','b',{binding_id:b.ref+'.linked',id},'B',403);
  await a.call('shop/publish',a.token,{binding_id:a.binding_id,id},null,403);
  assert.equal((await a.owner('publish',{id},409)).code,'MUSE_LISTING_REVIEW');
  assert.equal(count(),1);
  const value=normalizeProduct({title:novel.title,description:novel.description,price_cents:6000,status:'active',redeem_type:'none',redeem_value:0});
  const snapshot=await readListingReviewSnapshot(value,{name:'測試商店'});
  const key=createHash('sha256').update(JSON.stringify({content_hash:snapshot.hash,prompt:listingReviewPromptVersion})).digest('hex');
  a.sql.prepare("INSERT INTO store_listing_reviews VALUES(?,?,?,'allow',?,?)").run('product:A:'+id,key,listingPolicyVersion,
    JSON.stringify({decision:'allow',checked_categories:listingCategories,image_count:0,issues:[]}),Date.now()-20);
  assert.equal((await a.owner('publish',{id})).status,'approved');
  assert.equal((await a.owner('publish',{id})).replayed,true);
  assert.equal(count(),2);
  assert.equal((await a.invoke('query_product_drafts',{draft_id:id})).drafts[0].status,'approved');
  const d2=await a.invoke('draft_product',{...novel,request_key:'request_02'});
  await a.owner('reject',{id:d2.draft_id,note:'換圖'});
  await a.owner('publish',{id:d2.draft_id},409);assert.equal(count(),2);
});
test('scheduled Muse checks do not duplicate alerts, stop on revoke and cannot cross shops',async t=>{
  const a=await operations(t,'muse');
  const check=()=>a.invoke('check_reminders');
  assert.equal((await check()).notify,true);
  assert.equal((await check()).notify,false);
  const order=s=>a.sql.prepare("INSERT INTO store_commerce_orders(id,shop_id,payment_status) VALUES('3',?,'pending')").run(s);
  order('B');assert.equal((await check()).notify,false);
  order('A');assert.equal((await Promise.all([check(),check()])).filter(i=>i.notify).length,1);
  await a.invoke('draft_product',novel);assert.equal((await check()).operations.pending_approvals,1);
  await a.call('binding/revoke','a',{binding_id:a.binding_id},'A');
  assert.equal((await a.rpc(a.token,'tools/call',{name:'check_reminders'})).status,401);
});
test('daily summary only at Taipei 09 for current consenting owner, once a day, never for customer',async t=>{
  const a=await operations(t),messages=[];
  const send=async(url,o)=>{messages.push(JSON.parse(o.body));return Response.json({});};
  const tick=(d=1,h=1)=>deliverMuseOwnerDigest({ACTMASTER_DB:a.db,LINE_CHANNEL_ACCESS_TOKEN:'fake'},send,new Date(Date.UTC(2026,8,d,h)));
  await tick();await a.grant('line');await tick(1,0);assert.equal(messages.length,0);
  await Promise.all([tick(),tick()]);await tick();assert.equal(messages.length,1);
  assert.equal((await a.call('binding','a',undefined,'A')).operations.delivery,'accepted');
  assert.equal(messages[0].to,uid('a'));assert.doesNotMatch(JSON.stringify(messages),/private/);
  await a.grant();await tick(2);assert.equal(messages.length,1);
  await a.grant('line');await a.call('binding/revoke','a',{binding_id:a.binding_id},'A');
  await tick(3);assert.equal(messages.length,1);
});


function radarSeed(a){
  a.sql.exec("UPDATE users SET name='測試會員' WHERE name IS NULL");
  for(const k of ['a','b']){
    a.sql.prepare('INSERT INTO card_contacts(row_id,line_id) VALUES(?,?)').run('card'+k,uid(k));
    a.sql.prepare('INSERT INTO exchange_zone_posts(post_handle,author_user_id) VALUES(?,?)').run('post'+k,uid(k));
  }
  return {
    views:[{kind:'shop',id:'A'},{kind:'product',id:'p'},{kind:'card',id:'carda'},{kind:'post',id:'posta'}],
    send:(views,user='d',status=200)=>a.call('radar/views',user,{views},null,status),
    check:()=>a.invoke('check_reminders'),
    like:(k,actor)=>{
      a.sql.prepare('INSERT INTO card_social_likes(card_id,owner_user_id,liker_user_id) VALUES(?,?,?)').run('card'+k,uid(k),uid(actor));
      a.sql.prepare('INSERT INTO exchange_zone_post_likes(post_handle,user_id) VALUES(?,?)').run('post'+k,uid(actor));
      a.sql.prepare('INSERT INTO ai_match_interests(target_card_row_id,target_owner_user_id,sender_user_id) VALUES(?,?,?)')
        .run('card'+k,uid(k),uid(actor));
    }
  };
}
test('radar: opt-in watermark, per-store delta, all eight signals, no PII or duplicate reminders',async t=>{
  const a=await operations(t),{views,send,check,like}=radarSeed(a);
  like('a','c');await send(views);
  await a.grant('muse');
  const b=await mobile(t,'B',a),bt=await b.connect();
  await a.call('shop/permissions','b',{binding_id:b.ref+'.linked',enabled:true,reminder:'muse'},'B');
  const bCheck=()=>b.tool(bt,'check_reminders');
  await check();await bCheck();
  assert.equal((await check()).notify,false);
  await send(views,'a');like('a','a');
  assert.equal((await check()).notify,false);
  await Promise.all([send(views),send(views)]);
  await send([...views,...views]);
  like('a','d');
  await recordMuseShopInterest(a.db,uid('d'),'A');
  await recordMuseShopInterest(a.db,uid('d'),'A');
  assert.equal((await bCheck()).notify,false);
  const results=await Promise.all([check(),check()]);
  assert.equal(results.filter(r=>r.notify).length,1);
  const alert=results.find(r=>r.notify);
  const one={new:1,total:1};
  assert.deepEqual(alert.radar,{card_views:one,product_views:one,post_views:one,mall_views:one,
    likes:{new:2,total:4},interests:{new:2,total:3},top_items:[{type:'product',name:'測試商品',new_views:1}]});
  assert.doesNotMatch(JSON.stringify(alert),/U[a-f]{32}|carda|private|posta|stamp|cursor/);
  assert.equal((await check()).notify,false);
  like('b','d');await send([{kind:'shop',id:'B'}]);
  assert.equal((await check()).notify,false);
  const cross=await bCheck();assert.equal(cross.radar.mall_views.new,1);assert.equal(cross.radar.likes.new,2);
  assert.equal((await bCheck()).notify,false);
  a.sql.exec('UPDATE muse_radar_events SET created_at=created_at-901');
  await send(views);assert.equal((await check()).radar.card_views.new,1);
  await a.grant('off');await send(views,'b');like('a','b');
  await a.grant('muse');const renewed=await check();assert.ok(Object.values(renewed.radar).every(n=>Array.isArray(n)?!n.length:n.new===0));
});
test('radar: forbidden fake signals, non-public resources, disabled stores, ambiguous ownership and revoke',async t=>{
  const a=await operations(t,'muse'),{views,send,check,like}=radarSeed(a);
  await check();
  await send(views,null,401);await send(views,a.token,403);
  await send([{kind:'shop_interest',id:'A'}],'d',400);
  await send([{kind:'post',id:'posta',owner_uid:uid('b')}],'d',400);
  await send(Array(9).fill(views[0]),'d',400);
  a.sql.exec("UPDATE card_contacts SET source_type='scanned'; UPDATE exchange_zone_posts SET status='hidden'; UPDATE store_shop_products SET status='draft';UPDATE store_shop_stores SET status='draft'");
  await send(views);like('a','c');assert.equal((await check()).notify,false);
  a.sql.exec("UPDATE card_contacts SET source_type='self_profile';UPDATE exchange_zone_posts SET status='published'");
  a.sql.prepare("INSERT INTO store_shop_stores(id,owner_uid,name,status) VALUES('A2',?,'Second','active')").run(uid('a'));
  await send(views);like('a','d');assert.equal((await check()).notify,false);
  a.sql.exec("DELETE FROM store_shop_stores WHERE id='A2';UPDATE store_shop_stores SET status='active'");
  await send(views);assert.equal((await check()).radar.card_views.new,1);
  await a.call('binding/revoke','a',{binding_id:a.binding_id},'A');
  const n=()=>a.sql.prepare('SELECT count(*) n FROM muse_radar_events').get().n;
  const before=n();await send(views,'b');assert.equal(n(),before);
  a.sql.exec('UPDATE muse_radar_events SET created_at=created_at-604801');await sweepMuse(a.db);assert.equal(n(),0);
});
async function contactFixture(t){
  const a=await operations(t,'muse');
  radarSeed(a);
  a.sql.exec(`UPDATE users SET row_id='row'||line_id,name='會員'||substr(line_id,2,1);
    UPDATE exchange_zone_posts SET title='測試貼文';
    UPDATE card_contacts SET name='測試名片',ai_review_status='passed',pool_eligible=1;`);
  a.sql.prepare("INSERT INTO card_contacts(row_id,line_id,visibility) VALUES('privateD',?,'private')").run(uid('d'));
  await a.invoke('check_reminders');
  const call=(who,data,status=200)=>a.call('radar/contact',who,data,null,status);
  const list=async who=>(await call(who,{op:'list',sent:false,before:0})).items;
  const confirm=async target=>{
    const {confirmation}=await call('d',{op:'preview',...target});
    return {...target,op:'submit',consent:'contact-v1',confirmation};
  };
  return {...a,api:a.call,call,list,confirm};
}
test('explicit contact requires confirmed recipient, splits inbox and Muse fields, never reveals a private card',async t=>{
  const a=await contactFixture(t),{call,list,confirm}=a;
  await call(null,{op:'list',sent:false,before:0},401);
  await call('d',{op:'preview',kind:'shop',id:'A',purpose:'card'},403);
  const x=await confirm({kind:'shop',id:'A',purpose:'interest'});
  await call('d',{...x,consent:''},409);
  await call('d',{...x,id:'B'},409);
  await call('d',{...x,recipient:'B'},400);
  assert.equal((await list('a')).length,0);
  await call('d',x);await call('d',x,429);
  const [item]=await list('a');
  assert.equal(item.card,'');assert.equal(item.name,'會員d');assert.deepEqual(await list('b'),[]);
  assert.equal((await call('a',{op:'unread'})).unread,1);
  for(const op of ['seen','withdraw','reply'])await call('b',{op,id:item.id},403);
  await call('a',{op:'seen',id:item.id});
  a.sql.exec(`CREATE TABLE member_chat_threads(id TEXT PRIMARY KEY,member_a TEXT,member_b TEXT,UNIQUE(member_a,member_b));
    ALTER TABLE card_contacts ADD COLUMN english_name TEXT;`);
  const reply=await call('a',{op:'reply',id:item.id});
  assert.match(reply.threadId,/^[0-9a-f-]{36}$/);
  assert.deepEqual(Object.keys(reply).sort(),['http','success','threadId']);
  assert.equal((await call('a',{op:'unread'})).unread,0);
  const checks=await Promise.all([a.invoke('check_reminders'),a.invoke('check_reminders')]);
  assert.equal(checks.filter(c=>c.notify).length,1);
  assert.deepEqual(checks.find(c=>c.notify).contacts,[{name:'會員d',source_type:'商城',intent:'我有興趣，請聯繫我'}]);
  assert.doesNotMatch(JSON.stringify([item,checks]),/privateD|U[a-f]{32}|rowU/);
  await call('d',{op:'withdraw',id:item.id});assert.deepEqual(await list('a'),[]);
});
test('public card consent, blocked pairs, withdrawal, unbinding and expiration filter named requests',async t=>{
  const a=await contactFixture(t),{call,list,confirm,sql}=a;
  sql.exec("UPDATE card_contacts SET visibility='public',pool_eligible=1,ai_review_status='passed' WHERE row_id='privateD'");
  for(const [kind,id] of [['post','posta'],['card','carda'],['product','p']]){
    const x=await confirm({kind,id,purpose:'card'});
    await call('d',x);
  }
  const items=await list('a');assert.equal(items.length,3);assert(items.every(x=>x.card==='privateD'));
  await call('d',{op:'withdraw',id:items[0].id});
  sql.exec("UPDATE card_contacts SET visibility='private' WHERE row_id='privateD'");
  assert.deepEqual(await list('a'),[]);assert.equal((await a.invoke('check_reminders')).notify,false);
  sql.exec("UPDATE card_contacts SET visibility='public' WHERE row_id='privateD'");
  sql.prepare("INSERT INTO member_chat_blocks VALUES(?,?)").run('row'+uid('a'),'row'+uid('d'));
  assert.deepEqual(await list('a'),[]);await call('a',{op:'reply',id:items[1].id},403);
  const sent=await call('d',{op:'list',sent:true,before:0});
  assert.equal(sent.items.length,2);assert(!('seen' in sent.items[0]));
  await call('d',{op:'withdraw',id:items[1].id});
  sql.exec("DELETE FROM member_chat_blocks;UPDATE store_commerce_orders SET fulfillment_status='shipped'");
  await a.grant('off');await a.grant('muse');
  assert.equal((await a.invoke('check_reminders')).notify,false);
  sql.exec('UPDATE muse_contact_requests SET created_at=created_at-2592001');
  await sweepMuse(a.db);assert.equal(sql.prepare('SELECT count(*) n FROM muse_contact_requests').get().n,0);
});
test('radar: discover empty input, require owner opt-in, reject extra fields and invalid credentials',async t=>{
  const a=await operations(t,null);
  const spec=(await (await a.rpc(a.token,'tools/list')).json()).result.tools.find(x=>x.name==='check_reminders');
  assert.equal(spec.annotations.readOnlyHint,true);
  assert.deepEqual(spec.inputSchema,{type:'object',properties:{},required:[],additionalProperties:false});
  const call=async args=>(await (await a.rpc(a.token,'tools/call',{name:'check_reminders',arguments:args})).json()).result;
  const disabled=await call({});
  assert.ok(disabled.isError);assert.match(disabled.content[0].text,/授權/);
  assert.doesNotMatch(JSON.stringify(disabled),/測試商店|contacts|operations/);
  await a.grant('muse');
  assert.ok((await call({shop_id:'B'})).isError);
  assert.equal(a.sql.prepare('SELECT checked_at FROM muse_shop_access').get().checked_at,0);
  assert.equal((await a.rpc('muse_bad','tools/call',{name:'check_reminders'})).status,401);
});
test('radar: 24h first check, totals after cleanup, public names only and new views while checking',async t=>{
  const a=await operations(t,'muse'),{sql}=a,{views,send,like,check}=radarSeed(a);
  await send(views,'c');like('a','c');
  sql.exec(`UPDATE muse_radar_events SET created_at=unixepoch()-86401;
    UPDATE card_social_likes SET created_at=datetime('now','-2 days');
    UPDATE exchange_zone_post_likes SET created_at=datetime('now','-2 days');
    UPDATE ai_match_interests SET created_at=datetime('now','-2 days');
    UPDATE card_contacts SET name='公開名片'; UPDATE exchange_zone_posts SET title='公開貼文';`);
  await send(views);like('a','d');
  const first=await check();
  assert.equal(first.shop_name,'測試商店');
  assert.match(first.checked_at,/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+08:00$/);
  assert.ok(Math.abs(Date.now()-Date.parse(first.checked_at))<5000);
  for(const k of ['mall_views','card_views','post_views','product_views','interests'])assert.deepEqual(first.radar[k],{new:1,total:2});
  assert.deepEqual(first.radar.likes,{new:2,total:4});
  assert.deepEqual(first.radar.top_items.map(x=>x.name),['公開名片','公開貼文','測試商品']);
  assert.deepEqual(first.contacts,[]);
  sql.exec("UPDATE muse_radar_events SET created_at=unixepoch()-700000");await sweepMuse(a.db);
  assert.deepEqual((await check()).radar.mall_views,{new:0,total:2});
  await send(views);
  const prepare=a.db.prepare;
  a.db.prepare=q=>{
    if(q.startsWith('UPDATE muse_shop_access SET radar_cursor')){
      a.db.prepare=prepare;
      sql.exec("INSERT INTO muse_radar_events(revision,kind,stamp) SELECT revision,'shop','another' FROM muse_shop_access");
    }
    return prepare(q);
  };
  assert.deepEqual((await check()).radar.mall_views,{new:2,total:4});
  assert.deepEqual((await check()).radar.mall_views,{new:0,total:4});
});
test('radar: consent and order arrive together, subsequent stock persists with only the checkpoint changed',async t=>{
  const a=await contactFixture(t),{sql,confirm,call}=a;
  await call('d',await confirm({kind:'product',id:'p',purpose:'interest'}));
  sql.exec(`INSERT INTO store_commerce_orders(id,shop_id,payment_status) VALUES
    ('new','A','pending'),('other','B','pending'),('cancel','A','cancelled');
    INSERT INTO muse_contact_requests(sender,recipient,workspace,revision,kind,resource,subject,purpose,display_name,card_id,consent)
    SELECT sender,recipient,workspace,'',kind,resource,subject,purpose,'不可見',card_id,consent FROM muse_contact_requests;`);
  const changes=()=>sql.prepare('SELECT total_changes() n').get().n;
  const start=changes();
  const first=await a.invoke('check_reminders'),second=await a.invoke('check_reminders');
  assert.equal(changes()-start,2);
  assert.deepEqual(first.operations,{new_orders:1,pending_shipments:1,pending_approvals:0});
  assert.deepEqual(second.operations,first.operations);
  assert.deepEqual(first.contacts,[{name:'會員d',source_type:'商品',intent:'我有興趣，請聯繫我',product_name:'測試商品',
    draft_source:'template',reply_draft:'您好，謝謝您對「測試商品」感興趣！請問您想先了解商品特色，還是訂購方式？'}]);
  assert.deepEqual(second.contacts,[]);assert.equal(second.notify,false);
  assert.equal(sql.prepare('SELECT sum(notified+seen) n FROM muse_contact_requests').get().n,0);
});


test('contact: the public wall, views, likes and opt-in follow author visibility, not a legacy expiry',async t=>{
  const a=await contactFixture(t),{sql,call,confirm,list}=a;
  sql.exec("UPDATE exchange_zone_posts SET expires_at='2025-01-01' WHERE post_handle='posta'");
  const target={kind:'post',id:'posta',purpose:'interest'};
  const submit=await confirm(target);
  assert.equal((await list('a')).length,0);
  sql.exec("UPDATE exchange_zone_posts SET status='hidden'");
  await call('d',submit,403);
  sql.exec("UPDATE exchange_zone_posts SET status='published'; UPDATE users SET name='未命名' WHERE name='會員a'");
  await call('d',submit,403);
  sql.exec("UPDATE users SET name='會員a' WHERE name='未命名'");
  await call('d',submit);
  await a.api('radar/views','d',{views:[{kind:'post',id:'posta'}]},null);
  sql.prepare("INSERT INTO exchange_zone_post_likes(post_handle,user_id) VALUES('posta',?)").run(uid('d'));
  assert.equal((await list('a')).length,1);
  assert.deepEqual(await list('b'),[]);
  const alert=await a.invoke('check_reminders');
  assert.deepEqual(alert.contacts,[{name:'會員d',source_type:'貼文',intent:'我有興趣，請聯繫我',
    post_title:'測試貼文',reply_draft:'您好，謝謝您對這篇貼文感興趣！請問您最想了解哪個部分？我可以針對您的需求再做介紹。',draft_source:'template'}]);
  assert.equal(alert.radar.post_views.new,1);
  assert.equal(alert.radar.likes.new,1);
  assert.deepEqual((await a.invoke('check_reminders')).contacts,[]);
});
test('event details: explicit authorization, strict inputs, revoke and reset',async t=>{
  const a=await operations(t,null);
  const name='check_event_details';
  const spec=(await (await a.rpc(a.token,'tools/list')).json()).result.tools.find(s=>s.name===name);
  assert.equal(spec.annotations.readOnlyHint,true);
  assert.equal(spec.inputSchema.additionalProperties,false);
  assert.deepEqual(Object.keys(spec.inputSchema.properties),['since','until','types','limit']);
  const call=async args=>(await (await a.rpc(a.token,'tools/call',{name,arguments:args})).json()).result;
  const denied=await call({});
  assert.ok(denied.isError);assert.match(denied.content[0].text,/Muse 每 15 分鐘檢查/);
  await a.grant('muse');
  for(const args of [{shop_id:'B'},{visitor:'any'},{name:'x'},{types:[]},{types:['other']},{types:['like','like']},
    {limit:-1},{limit:1.2},{since:'2026-02-30T12:00:00Z'},{until:'2026-02-01'},{since:'2026-01-05T04:00:00Z',until:'2026-01-05T00:00:00Z'}])
    assert.ok((await call(args)).isError,JSON.stringify(args));
  const cursor=()=>a.sql.prepare('SELECT last_event_cursor v FROM muse_shop_access').get().v;
  assert.equal(cursor(),'');
  await a.invoke(name);assert.ok(cursor());
  await a.grant('line');assert.equal(cursor(),'');assert.ok((await call({})).isError);
  await a.call('binding/revoke','a',{binding_id:a.binding_id},'A');
  assert.equal((await a.rpc(a.token,'tools/call',{name})).status,401);
});
test('event details: shop scope and anonymous events even for a consenting member, separate reminder progress',async t=>{
  const a=await contactFixture(t),{sql,call,confirm}=a;
  const b=await mobile(t,'B',{...a,call:a.api}),bt=await b.connect();
  await a.api('shop/permissions','b',{binding_id:b.ref+'.linked',enabled:true,reminder:'muse'},'B');
  const details=args=>a.invoke('check_event_details',args);
  const before=sql.prepare('SELECT * FROM muse_shop_access WHERE workspace_id=?').get('A');
  const first=await details();assert.deepEqual(first.events,[]);
  assert.equal(first.next_cursor,first.window.to);
  const views=[{kind:'post',id:'posta'},{kind:'product',id:'p'},{kind:'card',id:'carda'},{kind:'shop',id:'A'},{kind:'product',id:'p2'}];
  await a.api('radar/views','d',{views},null);
  sql.prepare("INSERT INTO exchange_zone_post_likes(post_handle,user_id) VALUES('posta',?)").run(uid('d'));
  sql.prepare("INSERT INTO card_social_likes(card_id,owner_user_id,liker_user_id) VALUES('carda',?,?)").run(uid('a'),uid('d'));
  sql.prepare("INSERT INTO ai_match_interests(target_card_row_id,target_owner_user_id,sender_user_id) VALUES('carda',?,?)").run(uid('a'),uid('d'));
  await recordMuseShopInterest(a.db,uid('d'),'A');
  await call('d',await confirm({kind:'product',id:'p',purpose:'interest'}));
  const result=await details();
  assert.equal(result.window.from,first.next_cursor);
  assert.equal(result.events.length,9);
  assert.deepEqual(result.events.map(v=>v.type).sort(),['card_view','interest','interest','interest','like','like','mall_view','post_view','product_view']);
  assert.equal(result.events.find(e=>e.type==='post_view').item_name,'測試貼文');
  for(const e of result.events){
    assert.match(e.occurred_at,/T\d\d:\d\d:\d\d\+08:00$/);
    assert.deepEqual(Object.keys(e),['occurred_at','type','item_name','visitor']);
    if(e.type!=='interest'||e.item_name!=='測試商品')assert.equal(e.visitor,null);
    else assert.deepEqual(e.visitor,{name:'會員d',intent:'我有興趣，請聯繫我'});
  }
  assert.doesNotMatch(JSON.stringify(result),/U[a-f]{32}|外店|row_id|stamp|carda|posta|private|reply_draft/);
  const other=await b.tool(bt,'check_event_details');
  assert.deepEqual(other.events.map(e=>e.item_name),['外店']);
  assert.deepEqual((await details()).events,[]);
  const after=sql.prepare('SELECT * FROM muse_shop_access WHERE workspace_id=?').get('A');
  assert.deepEqual({...after,last_event_cursor:''},{...before});
  const alert=await a.invoke('check_reminders');
  assert.equal(alert.notify,true);assert.equal(alert.contacts.length,1);
  assert.deepEqual((await details()).events,[]);
  await call('d',{op:'withdraw',id:(await a.list('a'))[0].id});
  assert.ok((await details({since:first.window.from})).events.every(e=>e.visitor===null));
});
test('event details: Taiwan interval, same second pagination, source filtering and concurrent checks',async t=>{
  const a=await contactFixture(t),{sql}=a;
  const check=args=>a.invoke('check_event_details',args);
  const at=sql.prepare('SELECT unixepoch()-10 n').get().n;
  const put=sql.prepare("INSERT INTO muse_radar_events(revision,kind,stamp,resource,created_at) SELECT revision,?,?,'posta',? FROM muse_shop_access");
  for(let i=0;i<102;i++)put.run('post','hidden'+i,at);
  put.run('shop','before',at-2);put.run('shop','in',at);put.run('shop','after',at+1);
  const time=n=>new Date((n+28800)*1000).toISOString().slice(0,19)+'+08:00';
  const args={since:time(at-1),until:time(at),types:['post_view'],limit:500};
  const first=await check(args);
  assert.equal(first.events.length,100);assert.ok(first.has_more);
  assert.ok(first.events.every(e=>e.type==='post_view'&&e.occurred_at===time(at)&&e.visitor===null));
  assert.equal(first.window.to,first.next_cursor);
  const second=await check({...args,since:first.next_cursor});
  assert.equal(second.events.length,2);assert.equal(second.has_more,false);
  put.run('post','late',at);
  const pages=await Promise.all([check(),check()]);
  const all=pages.flatMap(p=>p.events);
  assert.equal(all.filter(e=>e.type==='post_view').length,1);
  assert.equal(all.filter(e=>e.type==='mall_view').length,2);
  assert.deepEqual((await check()).events,[]);
  const history=await check({since:new Date((at-1)*1000).toISOString(),until:time(at),types:['mall_view']});
  assert.equal(history.events.length,1);assert.equal(history.events[0].occurred_at,time(at));
});
test('product: a confirmed interest keeps the product name and private draft across renames and one reminder',async t=>{
  const a=await contactFixture(t),{model,call,confirm,sql,list}=a;
  const prompts=[],reply='您好，謝謝您喜歡我們的茶禮盒！請問是要自用還是送禮呢？';
  model.reply=opts=>{
    prompts.push(JSON.parse(opts.body));
    return Response.json({choices:[{message:{content:JSON.stringify({reply})}}]});
  };
  sql.exec("UPDATE store_shop_products SET title='茶禮盒',description='private details'");
  const x=await confirm({kind:'product',id:'p',purpose:'interest'});
  await call('d',{...x,id:'p2'},409);
  await call('d',{...x,consent:''},409);
  assert.equal(prompts.length,0);
  await call('d',x);await call('d',x,429);
  assert.equal(prompts.length,1);
  assert.equal(prompts[0].store,false);
  assert.deepEqual(JSON.parse(prompts[0].messages[1].content),{product_name:'茶禮盒',intent:'有興趣，請聯繫我'});
  sql.exec("UPDATE store_shop_products SET title='新商品名' WHERE id='p'");
  const [item]=await list('a');
  assert.equal(item.product_name,'茶禮盒');assert.equal(item.reply_draft,reply);
  assert.deepEqual(await list('b'),[]);
  const sent=await call('d',{op:'list',sent:true,before:0});
  assert.equal(sent.items[0].reply_draft,undefined);
  const alert=await a.invoke('check_reminders');
  assert.equal(alert.notify,true);
  assert.match(alert.reminder_guidance,/product_name/);
  assert.deepEqual(alert.contacts,[{name:'會員d',source_type:'商品',intent:'我有興趣，請聯繫我',
    product_name:'茶禮盒',reply_draft:reply,draft_source:'ai'}]);
  assert.deepEqual((await a.invoke('check_reminders')).contacts,[]);
  assert.equal(prompts.length,1);
  await call('d',{op:'withdraw',id:item.id});
  assert.deepEqual(await list('a'),[]);
});
test('product: Workers-compatible draft request never follows a redirect and logs only safe fallback metadata',async t=>{
  const {model,call,confirm,list,invoke}=await contactFixture(t);
  const logs=[],modes=[];
  t.mock.method(console,'warn',line=>logs.push(line));
  model.reply=opts=>{
    modes.push(opts.redirect);
    return Response.redirect('https://example.invalid/private',307);
  };
  await call('d',await confirm({kind:'product',id:'p',purpose:'interest'}));
  assert.deepEqual(modes,['manual']);
  assert.deepEqual(logs.map(line=>JSON.parse(line)),[
    {event:'muse_contact_draft_fallback',kind:'product',reason:'redirect',status:307}
  ]);
  assert.equal((await list('a'))[0].draft_source,'template');
  assert.equal((await invoke('check_reminders')).contacts[0].draft_source,'template');
  assert.deepEqual((await invoke('check_reminders')).contacts,[]);
});
test('product: provider and output failures never log content or discard a confirmed interest',async t=>{
  const logs=[];
  t.mock.method(console,'warn',line=>logs.push(line));
  for(const [reason,status,respond] of [
    ['provider',429,()=>new Response('private provider error',{status:429})],
    ['timeout',0,()=>{throw new DOMException('private timeout','TimeoutError');}],
    ['request',0,()=>{throw new TypeError('private network error');}],
    ['response_format',0,()=>new Response('invalid private response')],
    ['reply_filtered',0,()=>Response.json({choices:[{message:{content:JSON.stringify({reply:'請提供密碼？'})}}]})]
  ]){
    const {model,call,confirm,list}=await contactFixture(t);
    model.reply=respond;
    await call('d',await confirm({kind:'product',id:'p',purpose:'interest'}));
    assert.equal((await list('a'))[0].draft_source,'template');
    assert.deepEqual(logs.splice(0).map(line=>JSON.parse(line)),[
      {event:'muse_contact_draft_fallback',kind:'product',reason,status}
    ]);
  }
});
test('product: revalidate after AI, no drafts for card-only or ungranted contacts',async t=>{
  const a=await contactFixture(t),{model,call,confirm,sql,list}=a;
  const target={kind:'product',id:'p',purpose:'interest'};
  let ai=0;
  model.reply=()=>{ai++;sql.exec("UPDATE store_shop_products SET title='已改名' WHERE id='p'");return Response.error();};
  await call('d',await confirm(target),409);
  assert.deepEqual(await list('a'),[]);
  assert.equal(ai,1);
  sql.exec("UPDATE card_contacts SET visibility='public',pool_eligible=1,ai_review_status='passed' WHERE row_id='privateD'");
  await call('d',await confirm({...target,purpose:'card'}));
  assert.equal((await a.invoke('check_reminders')).contacts[0].reply_draft,undefined);
  await a.grant('off');
  await call('d',await confirm(target));
  assert.equal((await list('a'))[0].reply_draft,undefined);
  assert.equal(ai,1);
});
test('post: only confirmed opt-in drafts from the public title, matching the inbox and one read-only reminder',async t=>{
  const a=await contactFixture(t),{model,call,confirm,sql,list}=a;
  const prompts=[],reply='您好！想請問您偏好哪一種包裝風格？';
  model.reply=opts=>{
    prompts.push(JSON.parse(opts.body));
    return Response.json({choices:[{message:{content:JSON.stringify({reply})}}]});
  };
  sql.exec("UPDATE exchange_zone_posts SET title='客製包裝' WHERE post_handle='posta'");
  const x=await confirm({kind:'post',id:'posta',purpose:'interest'});
  await call('d',{...x,confirmation:'bad'},409);
  assert.equal(prompts.length,0);
  await call('d',x);await call('d',x,429);
  assert.equal(prompts.length,1);
  assert.equal(prompts[0].store,false);
  assert.deepEqual(JSON.parse(prompts[0].messages[1].content),{title:'客製包裝',intent:'有興趣，請聯繫我'});
  sql.exec("UPDATE exchange_zone_posts SET title='後續改名'");
  const [inbox]=await list('a');
  assert.equal(inbox.reply_draft,reply);assert.equal(inbox.post_title,'客製包裝');
  assert.deepEqual(await list('b'),[]);
  const sent=await call('d',{op:'list',sent:true,before:0});
  assert.equal(sent.items[0].reply_draft,undefined);
  const before=sql.prepare('SELECT * FROM muse_contact_requests').all();
  const alert=await a.invoke('check_reminders');
  assert.equal(alert.notify,true);
  assert.deepEqual(alert.contacts,[{name:'會員d',source_type:'貼文',intent:'我有興趣，請聯繫我',
    post_title:'客製包裝',reply_draft:reply,draft_source:'ai'}]);
  assert.match(alert.reminder_guidance,/手動傳送/);
  assert.deepEqual((await a.invoke('check_reminders')).contacts,[]);
  assert.deepEqual(sql.prepare('SELECT * FROM muse_contact_requests').all(),before);
  assert.equal(prompts.length,1);
  await call('d',{op:'withdraw',id:inbox.id});
  assert.deepEqual(await list('a'),[]);
});
test('post: AI failure preserves request, changed recipient settings during generation prevent submission',async t=>{
  const {model,call,confirm,sql,list}=await contactFixture(t);
  const x=await confirm({kind:'post',id:'posta',purpose:'interest'});
  model.reply=()=>{sql.exec("UPDATE exchange_zone_posts SET status='hidden'");return Response.error();};
  await call('d',x,403);
  assert.deepEqual(await list('a'),[]);
  sql.exec("UPDATE exchange_zone_posts SET status='published'");
  model.reply=()=>{throw Error('timeout');};
  await call('d',x);
  assert.equal((await list('a'))[0].draft_source,'template');
});
test('contact: distinguish own settings and account errors without disclosing a block or peer preferences',async t=>{
  const {call,sql}=await contactFixture(t);
  const reason=async who=>(await call(who,{op:'preview',kind:'shop',id:'A',purpose:'interest'},403)).code;
  assert.equal(await reason('a'),'CONTACT_SELF');
  sql.prepare('INSERT INTO member_chat_preferences VALUES(?,0)').run('row'+uid('d'));
  assert.equal(await reason('d'),'CONTACT_INCOMING_DISABLED');
  sql.prepare('UPDATE member_chat_preferences SET member_id=?').run('row'+uid('a'));
  assert.equal(await reason('d'),'CONTACT_CLOSED');
  sql.exec('DELETE FROM member_chat_preferences');
  sql.prepare('INSERT INTO member_chat_blocks VALUES(?,?)').run('row'+uid('a'),'row'+uid('d'));
  assert.equal(await reason('d'),'CONTACT_CLOSED');
  sql.exec('DELETE FROM member_chat_blocks');
  sql.prepare("INSERT INTO user_identity_links VALUES(?,?,'active')").run(uid('d'),uid('c'));
  assert.equal(await reason('d'),'CONTACT_CURRENT_ACCOUNT_REQUIRED');
  sql.prepare("DELETE FROM users WHERE line_id=?").run(uid('d'));
  assert.equal(await reason('d'),'CONTACT_MEMBER_REQUIRED');
  assert.equal(sql.prepare('SELECT count(*) n FROM muse_contact_requests').get().n,0);
});
