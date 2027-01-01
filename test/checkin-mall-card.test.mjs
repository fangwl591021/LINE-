import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {buildCheckinMallCard,isCheckinMallEvent,supplementCheckinMallCards,handleCheckinMall} from '../worker/checkin-mall-card.mjs';
import {storeInviteProfileView} from '../workerbackup.js';
import {consumeIslandVideoKeywords} from '../worker/island-video-card.mjs';
import {personalShareLink} from '../worker/island-entry.mjs';
const A='U'+'1'.repeat(32),B='U'+'2'.repeat(32),ADMIN='Uf729764dbb5b652a5a90a467320bea29';
const NOW=Date.parse('2026-10-19T04:00:00Z');
const event=(extra={})=>({type:'message',mode:'active',source:{type:'user',userId:A},timestamp:NOW,webhookEventId:'evt-1',replyToken:'mother-only',message:{type:'text',text:'會員打卡',id:'msg-1'},...extra});
function fixture(t){
  const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
  sql.exec(`PRAGMA foreign_keys=ON;CREATE TABLE users(row_id TEXT PRIMARY KEY,line_id TEXT UNIQUE,legacy_line_id TEXT DEFAULT '',point_line_id TEXT DEFAULT '',role TEXT,name TEXT DEFAULT '',phone TEXT DEFAULT '');CREATE TABLE user_identity_links(old_line_id TEXT,new_line_id TEXT,status TEXT);`);
  sql.exec(readFileSync(new URL('../migrations/0063_checkin_mall_cards.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0071_checkin_chat_dashboard.sql',import.meta.url),'utf8'));
  sql.exec('BEGIN');try{sql.exec(readFileSync(new URL('../migrations/0073_checkin_mall_event_cards.sql',import.meta.url),'utf8'));sql.exec('COMMIT');}catch(error){sql.exec('ROLLBACK');throw error;}
  for(const [uid,role] of [[A,'user'],[B,'store'],[ADMIN,'admin']])sql.prepare('INSERT INTO users(row_id,line_id,role,name) VALUES(?,?,?,?)').run(uid,uid,role,uid===ADMIN?'方萬隆':'測試會員');
  const writes=[],pushes=[],reads=[];let fail='',push='ok',point='ok',channel='1660923784',expires=1000;
  const prepare=(query,args=[])=>({bind(...values){return prepare(query,values);},async first(){return sql.prepare(query).get(...args)||null;},async all(){return {success:true,results:sql.prepare(query).all(...args)};},async run(){
    assert.match(query,/^\s*((INSERT OR IGNORE INTO|UPDATE) checkin_mall_|INSERT INTO checkin_chat_dashboard_snapshots)/);writes.push(query);
    if(fail&&query.includes(fail))throw Error('private database error');
    const result=sql.prepare(query).run(...args);return {success:true,meta:{changes:Number(result.changes)}};
  }});
  const db={prepare,withSession(){return this;}};
  const env={ACTMASTER_DB:db,CHECKIN_MALL_CARD_ENABLED:'true',LINE_CHANNEL_ACCESS_TOKEN:'fixture-push-key'};
  const points={async read(uid){reads.push(uid);if(point==='failed')throw Error('private mother key');return {identity:uid,balance:point==='zero'?0:12857};}};
  const fetcher=async(url,options)=>{
    if(url.startsWith('https://api.line.me/oauth2/v2.1/verify?')){const token=new URL(url).searchParams.get('access_token');return UID(token)?Response.json({client_id:channel,expires_in:expires}):Response.json({}, {status:401});}
    if(url==='https://api.line.me/v2/profile'){const uid=options.headers.Authorization.slice(7);return UID(uid)?Response.json({userId:uid,displayName:uid===B?'<img src=x onerror=alert(1)>':'測試會員'}):Response.json({}, {status:401});}
    assert.equal(url,'https://api.line.me/v2/bot/message/push');assert.equal(options.redirect,'manual');assert(options.signal);pushes.push({payload:JSON.parse(options.body),key:options.headers['X-Line-Retry-Key']});
    if(push==='timeout')throw Error('lost response');
    return new Response('{}',{status:push==='ok'?200:push==='accepted'?409:Number(push),headers:push==='accepted'?{'x-line-accepted-request-id':'accepted-request'}:{}});
  };
  const send=(events=[event()],forward={success:true},now=NOW)=>supplementCheckinMallCards(events,env,forward,points,fetcher,now);
  const call=async(path='/entry',data,uid=A,method=data?'POST':'GET',now=NOW)=>{
    const request=new Request('https://worker.test/v1/checkin-mall'+path,{method,headers:{...(uid?{Authorization:'Bearer '+uid}:{}),'Content-Type':'application/json'},...(data!==undefined?{body:typeof data==='string'?data:JSON.stringify(data)}:{})});
    const response=await handleCheckinMall(request,env,storeInviteProfileView,fetcher,now);return {status:response.status,...await response.json()};
  };
  return {sql,env,db,send,call,points,fetcher,pushes,reads,writes,setPoint:v=>point=v,setPush:v=>push=v,setFail:v=>fail=v,setChannel:v=>channel=v,setExpires:v=>expires=v,
    card:()=>sql.prepare('SELECT * FROM checkin_mall_cards').get(),count:table=>sql.prepare('SELECT COUNT(*) n FROM '+table).get().n};
}
const UID=value=>/^U[0-9a-f]{32}$/i.test(value||'');
test('event-scoped migration preserves members and card omits removed rows, fixed gains and false success',t=>{
  const f=fixture(t);assert.equal(f.count('users'),3);const card=buildCheckinMallCard({},crypto.randomUUID(),12857,NOW),raw=JSON.stringify(card);
  assert.match(raw,/12,857 元/);assert.match(raw,/前往商城/);assert.doesNotMatch(raw,/打卡贈點|剩餘會員點數|轉換為購物金|打卡成功|＋10|replyToken|mother-only/);
  const buttons=card.contents.contents[0].footer.contents[0].contents;assert.equal(buttons.length,2);
  for(const button of buttons){const url=new URL(button.action.uri);assert.equal(url.host,'liff.line.me');assert.equal(url.searchParams.get('shopSection'),'list');assert(!url.href.includes(A));}
});
test('only exact signed active one-to-one check-in candidates can supplement; gates and failed forward do nothing',async t=>{
  const f=fixture(t),wrong=[event({mode:'standby'}),event({source:{type:'group',userId:A}}),event({message:{type:'text',text:'請會員打卡'}}),event({source:{type:'user',userId:'bad'}}),event({timestamp:NOW-86400000}),event({timestamp:NOW+600000}),event({webhookEventId:'',message:{type:'text',text:'會員打卡'}})];
  await f.send(wrong);await f.send([event()],{success:false});await f.send([event()],{success:true,skipped:true});f.env.CHECKIN_MALL_CARD_ENABLED='false';await f.send();
  assert.equal(f.writes.length,0);assert.equal(f.reads.length,0);assert.equal(f.pushes.length,0);assert.equal(isCheckinMallEvent(event()),true);
});
test('same event concurrent redeliveries push once; distinct events for the same member/day each send one fresh card',async t=>{
  const f=fixture(t);await Promise.all(Array.from({length:8},()=>f.send()));
  assert.equal(f.pushes.length,1);assert.equal(f.reads.length,1);assert.equal(f.pushes[0].payload.to,A);assert(!('replyToken'in f.pushes[0].payload));assert.match(f.pushes[0].key,/^[0-9a-f-]{36}$/);assert.equal(f.card().state,'accepted');
  await Promise.all(Array.from({length:8},(_,i)=>f.send([event({webhookEventId:'event-'+i})])));assert.equal(f.pushes.length,9);assert.equal(f.reads.length,9);assert.equal(f.count('checkin_mall_cards'),9);assert.equal(new Set(f.sql.prepare('SELECT id FROM checkin_mall_cards').all().map(row=>row.id)).size,9);assert.equal(new Set(f.pushes.map(item=>item.key)).size,9);assert.ok(f.pushes.every(item=>item.payload.messages.length===1&&item.payload.messages[0].contents.type==='carousel'));
  await f.send();assert.equal(f.pushes.length,9);assert.equal(f.reads.length,9);
  await f.send([event({timestamp:NOW+86400000,webhookEventId:'next-day'})],{success:true},NOW+86400000);assert.equal(f.pushes.length,10);
});
test('mother read failure produces unavailable instead of false zero; an authoritative zero remains visible',async t=>{
  const f=fixture(t);f.setPoint('failed');await f.send();const raw=JSON.stringify(f.pushes[0]);assert.match(raw,/暫時無法取得/);assert.doesNotMatch(raw,/\b0 元|打卡成功|private mother key/);
  f.setPoint('zero');await f.send([event({source:{type:'user',userId:B},webhookEventId:'b'})]);assert.match(JSON.stringify(f.pushes[1]),/0 元/);
});
for(const [push,state] of [['timeout','unknown'],['500','unknown'],['429','failed'],['accepted','accepted']])test('push '+push+' persists '+state+' and never retries on duplicate',async t=>{
  const f=fixture(t);f.setPush(push);await f.send();await f.send();assert.equal(f.pushes.length,1);assert.equal(f.reads.length,1);assert.equal(f.card().state,state);const first=f.card();f.setPush('ok');f.setPoint('zero');await f.send([event({webhookEventId:'new-'+push})]);assert.equal(f.pushes.length,2);assert.equal(f.reads.length,2);assert.equal(f.count('checkin_mall_cards'),2);assert.notEqual(f.pushes[0].key,f.pushes[1].key);assert.equal(f.sql.prepare('SELECT state FROM checkin_mall_cards WHERE id=?').get(first.id).state,state);assert.match(JSON.stringify(f.pushes[1].payload),/0 元/);
});
test('claim failure and persistence failure after LINE acceptance cannot duplicate sends or touch points',async t=>{
  const f=fixture(t);f.setFail('INSERT');await f.send();assert.equal(f.pushes.length,0);f.setFail('accepted_at');await f.send();await f.send();assert.equal(f.pushes.length,1);assert.equal(f.card().state,'sending');assert.equal(f.count('users'),3);
});
test('click identifies real opener rather than recipient; one-minute dedup, action separation and day boundaries',async t=>{
  const f=fixture(t);await f.send();const data={cardId:f.card().id,action:'mall'};
  assert.equal((await f.call('/entry',data,B)).status,200);assert.equal((await f.call('/entry',data,B)).duplicate,true);
  await f.call('/entry',{...data,action:'details'},B);await f.call('/entry',data,A);
  assert.equal(f.count('checkin_mall_clicks'),3);assert.equal(f.sql.prepare('SELECT actor_uid FROM checkin_mall_clicks ORDER BY id LIMIT 1').get().actor_uid,B);
  assert.equal((await f.call('/entry',data,B,'POST',NOW+60000)).duplicate,false);assert.equal(f.count('checkin_mall_clicks'),4);
});
test('anonymous/expired/wrong-channel tokens, forged fields, invalid cards and GET never record a named entry',async t=>{
  const f=fixture(t);await f.send();const data={cardId:f.card().id,action:'mall'};
  for(const token of ['', 'bad'])assert.equal((await f.call('/entry',data,token)).status,401);
  f.setChannel('other');assert.equal((await f.call('/entry',data)).status,401);f.setChannel('1660923784');f.setExpires(0);assert.equal((await f.call('/entry',data)).status,401);f.setExpires(10);
  assert.equal((await f.call('/entry',{...data,userId:A},B)).status,400);assert.equal((await f.call('/entry',{...data,cardId:crypto.randomUUID()})).status,404);
  assert.equal((await f.call('/entry',undefined,A)).status,405);assert.equal((await f.call('/entry?uid='+A,data,B)).status,400);assert.equal((await f.call('/entry','x'.repeat(9000))).status,413);assert.equal(f.count('checkin_mall_clicks'),0);
});
test('read-only report is current hard-admin only; summary matches bounded keyset pages and no recipient/wallet exposure',async t=>{
  const f=fixture(t);await f.send();for(let i=0;i<54;i++)await f.call('/entry',{cardId:f.card().id,action:'mall'},B,'POST',NOW+i*60000);
  for(const uid of [A,B,'bad',''])assert([401,403].includes((await f.call('/report',undefined,uid)).status));
  const result=await f.call('/report',undefined,ADMIN);assert.equal(result.status,200);assert.equal(result.summary.entries,54);assert.equal(result.summary.people,1);assert.equal(result.rows.length,50);assert(result.next);
  const more=await f.call('/report?after='+result.next,undefined,ADMIN);assert.equal(more.rows.length,4);assert.equal(more.next,'');assert(!result.rows.some(x=>more.rows.some(y=>x.id===y.id)));
  const raw=JSON.stringify(result);assert(!raw.includes(A));assert(!raw.includes('12857'));assert(!raw.includes('phone'));const n=f.writes.length;await f.call('/report',undefined,ADMIN);assert.equal(f.writes.length,n);
  f.sql.prepare("UPDATE users SET role='reward' WHERE line_id=?").run(ADMIN);assert.equal((await f.call('/report',undefined,ADMIN)).status,403);
});
test('report rejects excessive/impossible ranges, duplicate keys, injection, and noninteger cursor',async t=>{
  const f=fixture(t);for(const query of ['from=2026-01-01&to=2026-10-19','from=2026-02-30&to=2026-03-01','after=0','after=1%27+OR+1=1','from=2026-10-19&from=2026-10-18','role=admin'])assert.equal((await f.call('/report?'+query,undefined,ADMIN)).status,400,query);
  assert.equal(f.writes.length,0);
});
function checkinWebhook(t) {
  const f=fixture(t),source=readFileSync(new URL('../workerbackup.js',import.meta.url),'utf8');
  const segment=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);assert(i>0&&j>i);return source.slice(i,j);};
  const noop={reply:async()=>false},forward=[],replies=[],credits=[],waits=[];
  const scope={Response,JSON,console,isCheckinMallEvent,AdminPointModule:{localBalance:async()=>credits.length*10},Date:class extends Date{static now(){return NOW;}},
    setTimeout:(cb,ms)=>{waits.push(ms);cb();},supplementCheckinMallCards:(events,env,result,points)=>supplementCheckinMallCards(events,env,result,points,f.fetcher,NOW),storeCommercePointService:f.points,
    consumeShopKeywords:async e=>e,consumeLineReconciliation:async e=>e,consumeIslandVideoKeywords,personalShareLink,
    signRemainingShopEvents:async raw=>'resigned:'+raw,LineOAMyVideoKeywordModule:noop,LineOACardCoolKeywordModule:noop,ReferralFriendKeywordModule:noop,LineOAStoreSearchKeywordModule:noop,LineOAKeywordRuleModule:{replyPayload:async()=>null}};
  const sql=f.sql;
  sql.exec('CREATE TABLE point_awards(award_id TEXT PRIMARY KEY,user_id,card_id,award_type,points,point_type,status,response_json,updated_at)');
  const prepare=(q,p=[])=>({bind(...args){return prepare(q,args);},async run(){return {meta:sql.prepare(q).run(...p)};}});
  const db={prepare:q=>/point_awards/.test(q)?prepare(q):f.db.prepare(q)};
  const env={...f.env,ACTMASTER_DB:db};
  scope.D1ReadModule={text:x=>String(x||''),first:async(_,q,p)=>sql.prepare(q).get(...p),
    findUserByIdentity:async(_,uid)=>uid===A?{user:{line_id:A,point_line_id:B}}:{user:null}};
  const point=scope.PointModule=vm.runInNewContext('({'+
    segment('  async resolvePointUserId(env,','  async resolvePointUserIds(')+
    segment('  taipeiDate() {','  async ensureSubsitePointWalletOnJoin(')+
    segment('  async dailyCheckin(payload,','  async findCustomerByPhone(')+'})',scope);
  Object.assign(point,{ensureAwardTable:async()=>{},queryUserPoints:async()=>({success:true,data:{balance:credits.length*10}}),
    insertUserPoint:async p=>{credits.push(p);return {success:true};}});
  const handler=vm.runInNewContext('({'+segment('  async handleMemberCheckin(','  async isAiPaused(env, threadId) {')+'})',scope);
  Object.assign(handler,{text:v=>String(v||''),verifySignature:async(_,s)=>s==='valid',consumeMyCardEvents:async e=>e,ensure:async()=>{},saveEvent:async()=>{},followPointOnboardingJob:async()=>{},
    forwardToSecondSystem:async(raw,sig)=>{forward.push({raw,sig});return {success:true};},replySimpleMyCard:async()=>false,filterAutoReplyPayload:async()=>null,forwardToGas:async()=>({skipped:true}),
    replyLine:async payload=>{replies.push(payload.messages[0].text);return {success:true};}});
  const post=async(events=[event()],sig='valid')=>{
    const jobs=[],request=new Request('https://worker.test/line-webhook',{method:'POST',headers:{'x-line-signature':sig},body:JSON.stringify({destination:'channel',events},null,2)});
    const r=await handler.handleWebhook(request,env,{waitUntil:p=>jobs.push(p)});
    await Promise.all(jobs);return r.status;
  };
  return {...f,env,handler,point,credits,forward,replies,post,waits,home:()=>point.dailyCheckin({authenticatedUserId:A},env)};
}
test('signed check-in replies before CRM initialization, archives once and skips unrelated keyword handlers',async t=>{
  const f=checkinWebhook(t),saved=[];
  let unlock,other=0;
  f.handler.ensure=()=>new Promise(resolve=>{unlock=resolve;});
  f.handler.saveEvent=async(_,e)=>saved.push(e.webhookEventId);
  f.handler.consumeMyCardEvents=async events=>{other++;return events;};
  const pending=f.post();
  await new Promise(resolve=>setImmediate(resolve));
  try {
    assert.match(f.replies[0],/簽到成功/);
    assert.deepEqual(f.waits,[]);assert.deepEqual(saved,[]);assert.equal(other,0);
  } finally {unlock();await pending;}
  assert.deepEqual(saved,['evt-1']);assert.equal(f.credits.length,1);
});
test('slow ledger retries the read only, and never reports success without confirmation',async t=>{
  for(const visible of [true,false]){
    const f=checkinWebhook(t);let reads=0;
    f.point.queryUserPoints=async(_,env,onlyGift)=>{
      if(onlyGift!==true)throw Error('unexpected full wallet query');
      return {success:true,data:{balance:++reads===3&&visible?10:0}};
    };
    await f.post();assert.equal(reads,3);assert.equal(f.credits.length,1);
    assert.deepEqual(f.waits,[1600]);assert.match(f.replies[0],visible?/簽到成功/:/無法確認/);
    if(!visible){await f.post();assert.equal(f.credits.length,1);assert.equal(f.pushes.length,0);}
  }
});
test('ready award schema avoids DDL for chat and keeps homepage checks intact',async t=>{
  const f=checkinWebhook(t);let checks=0;
  f.sql.exec('ALTER TABLE point_awards ADD COLUMN created_at;CREATE UNIQUE INDEX idx_point_awards_unique_card_scan ON point_awards(user_id,card_id,award_type)');
  f.point.ensureAwardTable=async()=>{checks++;};
  await f.post();assert.equal(checks,0);assert.equal(f.credits.length,1);
  await f.home();assert.equal(checks,1);assert.equal(f.credits.length,1);
});
test('member check-in is child-owned and uses the homepage point identity and daily key',async t=>{
  const f=checkinWebhook(t);
  assert.equal(await f.post([event()],'invalid'),401);assert.equal(f.credits.length,0);
  assert.equal(await f.post([event(),event()]),200);
  assert.equal(f.replies.length,1);assert.match(f.replies[0],/簽到成功.*10 點/);
  assert.equal((await f.home()).data.alreadyChecked,true);
  await f.post([event({webhookEventId:'second'})]);
  assert.match(f.replies[1],/今天已簽到/);assert.equal(f.forward.length,0);
  assert.equal(f.credits.length,1);assert.equal(f.credits[0].userId,B);assert.equal(f.credits[0].points,10);
  assert.equal(f.count('point_awards'),1);assert.equal(f.pushes.length,2);assert.equal(f.pushes[0].payload.messages[0].contents.type,'carousel');
});
test('home first and concurrent home/chat requests reserve only one daily award, independent of carousel',async t=>{
  for(const parallel of [false,true]){
    const f=checkinWebhook(t);f.env.CHECKIN_MALL_CARD_ENABLED='false';
    if(parallel)await Promise.all([f.home(),f.post(),f.post()]);
    else {await f.home();await f.post();assert.match(f.replies[0],/今天已簽到/);}
    assert.equal(f.credits.length,1);assert.equal(f.count('point_awards'),1);assert.equal(f.pushes.length,0);assert.equal(f.forward.length,0);
  }
});
test('uncertain write is never reported as a success or retried by chat',async t=>{
  const f=checkinWebhook(t);let calls=0;
  f.point.insertUserPoint=async()=>{calls++;throw Error('uncertain');};
  await f.post();await f.post([event({webhookEventId:'retry'})]);
  assert.equal(calls,1);assert.equal(f.replies.length,2);assert(f.replies.every(s=>s.includes('無法確認')));
  assert.equal(f.pushes.length+f.forward.length,0);
});
test('reject stale, group, invalid and replayed check-ins, require membership, re-sign only untouched events',async t=>{
  const f=checkinWebhook(t),other=event({webhookEventId:'other',message:{id:'other',type:'text',text:'會員打卡說明'}});
  for(const extra of [{source:{type:'group',userId:A}},{mode:'standby'},{timestamp:NOW-86400000},{source:{type:'user',userId:'bad'}},{deliveryContext:{isRedelivery:true}},{replyToken:''}]){
    await f.post([event(extra)]);
  }
  assert.equal(f.replies.length,0);assert.equal(f.forward.length,0);
  await f.post([event({source:{type:'user',userId:B}})]);assert.match(f.replies[0],/註冊/);assert.equal(f.credits.length,0);
  await f.post([event(),other]);assert.equal(f.forward.length,1);assert.equal(f.credits.length,1);
  assert.deepEqual(JSON.parse(f.forward[0].raw).events,[other]);assert.equal(f.forward[0].sig,'resigned:'+f.forward[0].raw);
  await f.post([other]);assert.equal(f.forward[1].sig,'valid');
});
