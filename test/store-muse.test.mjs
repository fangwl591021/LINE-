import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handleMuse,sweepMuse} from '../worker/store-muse.mjs';
import {handleStoreShop} from '../worker/store-shop.mjs';
import worker from '../worker-entry.mjs';
import {exchange,runReceiver,localResult,museAdapter} from '../tools/muse-receiver.mjs';
import {fileURLToPath} from 'node:url';
import {uid,fixture,storeInviteProfileView} from './fixtures/store-muse.mjs';

test('full stores and admin-owned stores can start mobile pairing without a manual grant',async t=>{
  const {call,sql}=fixture(t);
  sql.prepare("INSERT INTO store_shop_stores VALUES('C',?,'總管自營','active')").run(uid('c'));
  for(const owner of ['a','b','c']){
    const id=owner.toUpperCase();
    assert.equal((await call('admin/access','c',undefined,id)).shop.enabled,1);
    assert.equal((await call('binding',owner)).binding.state,'unbound');
    assert.equal(sql.prepare('SELECT count(*) n FROM muse_tokens WHERE workspace_id=?').get(id).n,0);
    assert.match((await call('binding/mobile',owner,{},id)).binding_id,/^pp_/);
    const row=sql.prepare('SELECT * FROM muse_tokens WHERE workspace_id=?').get(id);
    assert.equal(row.owner_uid,uid(owner));
    assert.equal(row.requires_vendor,1);
    assert.deepEqual(JSON.parse(row.audit_json).map(e=>e.event),['auto_enabled','issued']);
  }
  await call('binding/mobile','c',{},'A',403);
  await call('binding/mobile','a',{},'B',403);
});
test('automatic grants follow owner role, manual blocks survive re-entry and shop selection',async t=>{
  const {call,enable,sql}=fixture(t);
  const {code}=await call('binding/code','a',{});
  const {token}=await call('bind',null,{code});
  sql.exec("UPDATE users SET role='redeem' WHERE role='store'");
  await call('tasks/claim',token,{},null,401);
  await call('binding','a',undefined,null,403);
  assert.equal((await call('admin/access','c',undefined,'A')).shop.enabled,0);
  await enable('A');
  await call('tasks/claim',token,{},null,401);
  assert.equal((await call('binding','a')).binding.state,'unbound');
  await enable('A',false);
  sql.exec("UPDATE users SET role='store' WHERE role='redeem'");
  await enable('B',false);
  await call('binding/mobile','b',{},'B',403);
  sql.prepare("INSERT INTO store_shop_stores VALUES('A2',?,'第二店','active')").run(uid('a'));
  const list=await call('binding','a',undefined,null,409);
  assert.deepEqual(list.shops.map(s=>s.enabled),[0,1]);
  await call('binding/mobile','a',{},null,409);
  await call('binding/mobile','a',{},'A',403);
  await call('binding/mobile','a',{},'A2');
});
test('redemption-only store stays off by default, no inferred administrator, ordinary storefront remains reachable',async t=>{
  const {call,db,sql,fetcher}=fixture(t);
  sql.exec("UPDATE users SET role='redeem' WHERE role='store'");
  await call('binding','a',undefined,null,403);
  await call('admin/access','a',{enabled:true,owner_uid:uid('a')},'A',403);
  await call('binding','c',undefined,'A',403);
  await call('binding','d',undefined,'A',403);
  await call('binding','invalid',undefined,null,401);
  await call('binding?network_id=admin','a',undefined,null,400);
  assert.equal(sql.prepare('SELECT count(*) n FROM muse_tokens').get().n,0);
  assert.equal(await handleMuse(new Request('https://test.invalid/v1/store-shop'),{}),null);
  assert.equal((await handleStoreShop(new Request('https://test.invalid/v1/store-shop',{method:'OPTIONS'}),{ACTMASTER_DB:db},fetcher)).status,204);
  const normal=await handleStoreShop(new Request('https://test.invalid/v1/store-shop/manage',{headers:{Authorization:'Bearer a'}}),{ACTMASTER_DB:db},fetcher);
  assert.equal(normal.status,200);
  assert.equal((await normal.json()).products[0].title,'測試商品');
  const route=await worker.fetch(new Request('https://test.invalid/api/muse/tasks',{method:'OPTIONS'}),{ACTMASTER_DB:db},{});
  assert.equal(route.status,204);
  assert.match(route.headers.get('Access-Control-Allow-Headers'),/X-Workspace-Id/);
});
test('two stores: once-only code, hash storage, atomic claim, completion replay, 403 and revoke 401',async t=>{
  const {setup,call,sql,task,finish}=fixture(t);
  const a=await setup(),b=await setup('B');
  assert.ok(Math.abs(a.expires_at-Date.now()/1000-300)<5);
  assert.ok(Math.abs(a.expiry-Date.now()/1000-90*86400)<5);
  await call('bind',null,{code:a.code},null,401);
  await call('binding/code','a',{},null,409);
  const id=await task();
  await call('tasks/'+id,'b',undefined,null,403);
  await call('tasks/claim',b.token,{task_id:id},null,403);
  await call('tasks/claim',a.token,{},'B',403);
  await call('tasks',a.token,undefined,null,403);
  await call('tasks/claim','a',{},null,401);
  const both=await Promise.all([call('tasks/claim',a.token,{}),call('tasks/claim',a.token,{})]);
  assert.equal(both.filter(r=>!!r.task).length,1);
  const hit=both.find(r=>r.task);
  assert.equal(hit.task.workspace_id,'A');
  assert.equal(hit.task.id,id);
  assert.ok(Math.abs(hit.task.lease_expires_at-Date.now()/1000-900)<5);
  await finish(id,b.token,hit.claim_token,'測試',403);
  await finish(id,a.token,hit.claim_token,'錯誤',409);
  const pair=await Promise.all([finish(id,a.token,hit.claim_token),finish(id,a.token,hit.claim_token)]);
  assert.equal(pair.filter(r=>r.replayed).length,1);
  const detail=(await call('tasks/'+id,'a')).task;
  assert.equal(detail.result.text,'測試');
  assert.equal(detail.history.length,2);
  assert.equal(detail.claims.length,1);
  assert.equal(detail.status,'completed');
  const stored=JSON.stringify([sql.prepare('SELECT * FROM muse_tokens').all(),sql.prepare('SELECT * FROM muse_tasks').all(),detail]);
  assert.ok(![a.token,a.code,hit.claim_token].some(v=>stored.includes(v)));
  await call('binding/revoke','a',{binding_id:b.binding_id},null,409);
  await call('binding/revoke','a',{binding_id:a.binding_id});
  await call('tasks/claim',a.token,{},null,401);
  await finish(id,a.token,hit.claim_token,'測試',401);
  await call('binding/code','a',{});
});
test('draft adoption is owner-only, mutually exclusive and inert',async t=>{
  const {call,setup,task,finish,sql}=fixture(t);
  const {token}=await setup();await setup('B');
  const before=()=>JSON.stringify(['users','store_shop_stores','store_shop_products','store_commerce_orders','store_shopline_orders'].map(table=>sql.prepare('SELECT * FROM '+table).all()));
  const original=before();
  for(const type of ['cs_reply_draft','product_copy','promo_copy']){
    const id=await task(type);
    const {claim_token}=await call('tasks/claim',token,{task_id:id});
    await finish(id,token,claim_token,'草稿');
    await finish(id,token,claim_token,'不同',409);
    const pending=(await call('tasks/pending-approval','a')).tasks;
    assert.equal(pending.length,1);
    assert.equal(pending[0].adopted_copy,null);
    assert.equal(before(),original);
    const url='tasks/'+id+'/';
    await call(url+'approve','b',{},null,403);
    await call(url+'approve','c',{},'A',403);
    await call(url+'approve',token,{},null,403);
    const ok=type!=='cs_reply_draft';
    const action=url+(ok?'approve':'reject');
    await call(action,'a',ok?{}:{note:'改寫'});
    assert.ok((await call(action,'a',{})).replayed);
    await call(url+(ok?'reject':'approve'),'a',{},null,409);
    const row=(await call('tasks/'+id,'a')).task;
    assert.equal(row.adopted_copy,ok?'草稿':null);
    assert.equal(row.review_note,ok?null:'改寫');
    assert.equal(before(),original);
  }
});
test('summaries expose only store-scoped aggregates and validated stock',async t=>{
  const {call,setup,task}=fixture(t);const {token}=await setup();
  for(const type of ['daily_briefing','low_stock_alert']){
    const id=await task(type,type==='daily_briefing'?{}:{stock:[{name:'茶',quantity:1,threshold:1}]});
    const payload=(await call('tasks/claim',token,{task_id:id})).task.payload;
    assert.equal(payload.today.orders,1);assert.equal(payload.today.paid_orders,1);
    assert.equal(payload.today.cancelled_orders,0);
    assert.equal(payload.today.expired_orders,0);
    assert.ok(!JSON.stringify(payload).includes('private'));
    if(type==='low_stock_alert')assert.equal(payload.stock[0].low,true);
  }
  await call('tasks','a',{type:'publish'},null,400);
  await call('tasks','a',{type:'promo_copy',payload:{text:'促銷',send:true}},null,400);
});
test('lease recycling, retry cap, 7 day expiry, stale leases',async t=>{
  const {call,setup,task,finish,sql,db}=fixture(t);const {token}=await setup();
  const id=await task();let stale;
  assert.ok(Math.abs((await call('tasks/'+id,'a')).task.expires_at-Date.now()/1000-604800)<5);
  for(let i=1;i<=3;i++){
    const lease=await call('tasks/claim',token,{});
    assert.equal(lease.task.attempts,i);
    if(stale)await finish(id,token,stale,'測試',409);
    stale=lease.claim_token;
    sql.exec("UPDATE muse_tasks SET lease_expires_at=unixepoch()-1");
    await sweepMuse(db);
  }
  assert.equal((await call('tasks/claim',token,{})).task,null);
  assert.equal((await call('tasks?status=failed','a')).tasks[0].execution_result,'retry_limit');
  const late=await task('promo_copy');
  const lease=await call('tasks/claim',token,{});
  await finish(late,token,lease.claim_token);
  sql.exec("UPDATE muse_tasks SET expires_at=unixepoch()-1 WHERE status='pending_approval'");
  await call('tasks/'+late+'/approve','a',{},null,409);
  assert.equal((await call('tasks/'+late,'a')).task.execution_result,'expired');
});
test('owner, issuer, role and shop selection are checked again for every operation',async t=>{
  const {call,setup,task,enable,sql}=fixture(t);
  const {token}=await setup();await task();
  sql.exec("UPDATE users SET role='member' WHERE role='store'");
  await call('tasks/claim',token,{},null,401);
  await call('binding','a',undefined,null,403);
  sql.exec("UPDATE users SET role='store' WHERE role='member'");
  sql.prepare("INSERT INTO store_shop_stores VALUES('C',?,'測試商店','active')").run(uid('a'));
  const pick=await call('binding','a',undefined,null,409);
  assert.equal(pick.shops.length,2);
  await call('tasks','a',{type:'daily_briefing'},null,409);
  await call('binding','a',undefined,'A');
  await call('binding','a',undefined,'B',403);
  await enable('A',false);
  await call('tasks/claim',token,{},null,401);
  await enable('A');
  await call('tasks/claim',token,{},null,401);
  const invitation=await call('binding/code','a',{},'A');const fresh=await call('bind',null,{code:invitation.code});
  sql.prepare("UPDATE store_shop_stores SET owner_uid=? WHERE id='A'").run(uid('b'));
  await call('tasks/claim',fresh.token,{},null,401);
  await call('tasks','b',undefined,'A',403);
  await call('admin/access','c',{enabled:true,owner_uid:uid('b')},'A');
  assert.equal((await call('tasks','b',undefined,'A')).tasks.length,0);
});
test('concurrent binding, rotation and expiry',async t=>{
  const {call,enable,sql}=fixture(t);await enable();
  const prev=await call('binding/code','a',{}),next=await call('binding/code','a',{});
  await call('bind',null,{code:prev.code},null,401);
  sql.exec("UPDATE muse_tokens SET expires_at=unixepoch()-1");
  await call('bind',null,{code:next.code},null,401);
  const {code}=await call('binding/code','a',{});
  const both=await Promise.all([1,2].map(()=>call('bind',null,{code},null,0)));
  assert.deepEqual(both.map(r=>r.http).sort(),[200,401]);
  sql.exec("UPDATE muse_tokens SET expires_at=unixepoch()-1");
  await call('tasks/claim',both.find(r=>r.token).token,{},null,401);
});
test('receiver exchanges, polls with backoff, replays a dropped response and stops on revocation',async t=>{
  const {call,db,enable,task,fetcher}=fixture(t);await enable();
  const {code,binding_id}=await call('binding/code','a',{});
  let dropped=false,retained='',claimed=0;
  const transport=async(url,init)=>{
    assert.equal(init.redirect,'error');
    assert.equal(new URL(url).search,'');
    const result=await handleMuse(new Request(url,init),{ACTMASTER_DB:db},storeInviteProfileView,fetcher);
    if(url.endsWith('/claim'))claimed++;
    if(url.endsWith('/complete')){
      if(!dropped){dropped=true;retained=init.body;throw Error('simulated lost response');}
      assert.ok(init.body===retained);
    }
    return result;
  };
  const auth=await exchange('https://test.invalid',code,transport);
  const id=await task('promo_copy');let handled=0;
  const waits=[];
  const state=await runReceiver(auth,{transport,wait:async ms=>{
    waits.push(ms);
    if(waits.length===4)await call('binding/revoke','a',{binding_id});
    if(waits.length>5)throw Error('unexpected retries');
  },processTask:async job=>{
    handled++;assert.deepEqual(Object.keys(job),['id','type','payload']);
    return localResult(job);
  }});
  assert.equal(handled,1);assert.equal(state,'revoked');
  assert.equal(claimed,5);assert.deepEqual(waits,[2000,2000,4000,8000]);
  const pending=(await call('tasks/'+id,'a')).task;
  assert.equal(pending.status,'pending_approval');
  assert.equal(pending.attempts,1);
  assert.equal(pending.adopted_copy,null);
  await assert.rejects(exchange('http://test.invalid',code,transport));
});
test('receiver does not pass a foreign job to an adapter',async()=>{
  let entered=false;
  const state=await runReceiver({origin:'https://test.invalid',workspace_id:'a',expires_at:Date.now()/1000+1800},{
    transport:async()=>Response.json({success:true,task:{workspace_id:'different'}}),
    processTask:()=>{entered=true;}
  });
  assert.equal(state,'scope');
  assert.ok(!entered);
});
test('stdio integration receives job fields only and returns plain copy',async()=>{
  const fn=museAdapter(fileURLToPath(new URL('./fixtures/muse-stdio.mjs',import.meta.url)));
  assert.equal(await fn({id:'example',type:'product_copy',payload:{text:'新品'}},AbortSignal.timeout(5000)),'合成草稿 新品');
});
test('all six tasks work through a single isolated receiver without publishing',async t=>{
  const {call,db,setup,task,fetcher,sql}=fixture(t);
  const {token,expiry,binding_id}=await setup();
  const ids=[];
  for(const kind of ['echo_test','daily_briefing','low_stock_alert','product_copy','promo_copy','cs_reply_draft'])ids.push(await task(kind));
  const transport=(url,init)=>handleMuse(new Request(url,init),{ACTMASTER_DB:db},storeInviteProfileView,fetcher);
  const state=await runReceiver({origin:'https://test.invalid',token,workspace_id:'A',expires_at:expiry},{
    transport,wait:async()=>{await call('binding/revoke','a',{binding_id});}
  });
  assert.equal(state,'revoked');
  const rows=(await call('tasks','a')).tasks;
  assert.equal(rows.length,6);
  for(const [i,id] of ids.entries()){
    const row=rows.find(v=>v.id===id);
    assert.equal(row.status,i<3?'completed':'pending_approval');
    assert.equal(row.adopted_copy,null);
    if(i===2)assert.match(row.result.text,/未提供庫存/);
  }
  const events=JSON.parse(sql.prepare("SELECT audit_json FROM muse_tokens WHERE workspace_id='A'").get().audit_json);
  assert.deepEqual(events.map(e=>e.event),['enabled','issued','bound','revoked']);
});
