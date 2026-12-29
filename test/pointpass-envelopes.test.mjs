import {test} from 'node:test';
import {textRows} from '../js/modules/envelope-import.mjs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleEnvelopes} from '../worker/pointpass-envelopes.mjs';
import {buildCampaign,resolveDraw} from '../shared/red-envelope/engine.mjs';
import {consumeShopKeywords} from '../worker/store-line-keywords.mjs';

const uid=key=>'U'+key.repeat(32);
import {formatTime,parseTime,readTable,columns,draftFields} from '../js/modules/envelope-fields.mjs';
const setup=(t,pointService={},ai)=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users(row_id TEXT,line_id TEXT,legacy_line_id TEXT,point_line_id TEXT,role TEXT,name TEXT,phone TEXT);
    CREATE TABLE user_identity_links(old_line_id TEXT,new_line_id TEXT,status TEXT);
    CREATE TABLE store_shop_stores(id TEXT PRIMARY KEY,name TEXT,status TEXT,owner_uid TEXT);`);
  for(const [key,role] of Object.entries({a:'admin',b:'user',c:'store',d:'store',e:'user'})){
    db.prepare("INSERT INTO users VALUES(?,?,'',?,?,?,'')").run(key,uid(key),key==='b'?uid('f'):'',role,key);
    if(role==='store')db.prepare("INSERT INTO store_shop_stores VALUES(?,?,'active',?)").run(key,key,uid(key));
  }
  db.exec(readFileSync('migrations/0111_pointpass_envelopes.sql','utf8'));
  db.exec(readFileSync('migrations/0112_envelope_offers.sql','utf8'));
  db.exec('CREATE TABLE store_shop_products(id TEXT PRIMARY KEY,shop_id TEXT,title TEXT,image_url TEXT,status TEXT)');
  const ACTMASTER_DB={prepare:q=>({bind:(...args)=>({
    first:()=>db.prepare(q).get(...args),all:()=>({results:db.prepare(q).all(...args)}),
    run:()=>({meta:db.prepare(q).run(...args)})
  })})};
  db.exec(readFileSync('migrations/0041_partner_onboarding_ai_usage.sql','utf8'));
  const call=async(user,input,expected=200,path='')=>{
    const post=typeof input==='object';
    const req=new Request('https://example.test/v1/red-envelope'+(post?path:input||''),{
      method:post?'POST':'GET',headers:user?{Authorization:'Bearer '+user}:{},body:post?JSON.stringify(input):undefined});
    const res=await handleEnvelopes(req,{ACTMASTER_DB,OPENAI_API_KEY:ai?'fixture':''},r=>r,pointService,
      async(url,opts)=>url==='https://api.openai.com/v1/responses'?ai(JSON.parse(opts.body)):Response.json({userId:uid(user)}));
    const data=await res.json();
    assert.equal(res.status,expected,JSON.stringify(data).slice(0,120));
    return data;
  };
  return {call,db};
};
const game=()=>({action:'create',scope:'shop',id:crypto.randomUUID(),title:'週末小確幸',starts:Date.now()-100,
  ends:Date.now()+3600000,expires:Date.now()+7200000,drawsPerMember:1,winChancePercent:100,
  prizes:[{kind:'coupon',name:'飲品兌換券',quantity:2}]});
const publish=id=>({action:'state',id,state:'active',revision:1});
const draw=(id,position=1)=>({action:'draw',id,position});
test('joint awards remain private until selected and approved, with separate provider receipts, lists and redemption',async t=>{
  const {call,db}=setup(t);
  db.exec("INSERT INTO store_shop_products VALUES('latte','c','拿鐵','https://example.test/img.jpg','active')");
  const offer={action:'propose',id:crypto.randomUUID(),name:'招待券',productId:'latte',terms:'限到店',kind:'product',quantity:1,expires:Date.now()+86400000};
  await call('b',offer,403);await call('d',offer,409);
  await call('c',{...offer,kind:'credit'},400);
  await call('c',offer);
  const second={...offer,id:crypto.randomUUID(),productId:null,kind:'coupon',expires:offer.expires+86400000};
  await call('d',second);
  const unused={...second,id:crypto.randomUUID()};
  await call('d',unused);
  await call('b','?offers=mine',403);await call('c','?offers=select',403);
  const mine=await call('c','?offers=mine');
  assert.equal(mine.offers.length,1);assert.equal(mine.products[0].title,'拿鐵');
  assert.equal(mine.offers[0].image_url,mine.products[0].image_url);
  assert.equal((await call('a','?offers=select')).offers.length,3);
  assert.equal((await call('b')).campaigns.length,0);
  const joint={...game(),action:'joint',offerIds:[offer.id,second.id]};
  await call('c',joint,403);
  await call('a',{...joint,ends:offer.expires+1000},400);
  await call('a',{...joint,offerIds:[offer.id,offer.id]},400);
  await call('a',joint);
  await call('a',{...joint,id:crypto.randomUUID()},409);
  await call('c',{action:'withdraw',id:offer.id},409);
  await call('c',{action:'withdraw',id:unused.id},409);
  assert.equal((await call('a','?offers=select')).offers.length,1);
  await call('d',{action:'withdraw',id:unused.id});
  assert.equal((await call('a','?offers=select')).offers.length,0);
  assert.equal((await call('b')).campaigns.length,0);
  assert.equal((await call('c','?offers=mine')).offers[0].state,'pending');
  await call('a',publish(joint.id));
  const listed=(await call('b')).campaigns[0];
  assert.equal(listed.prizes.length,2);assert(!JSON.stringify(listed).includes(offer.id));
  assert.equal(listed.remaining,2);
  db.exec("UPDATE store_shop_stores SET status='draft' WHERE id='c'");
  await call('b',draw(joint.id),409);
  db.exec("UPDATE store_shop_stores SET status='active' WHERE id='c'");
  for(const user of ['b','e']){
    const {record}=await call(user,draw(joint.id));
    const provider=record.store_name,other=provider==='c'?'d':'c';
    assert.equal(record.expires,provider==='c'?offer.expires:second.expires);
    assert.equal(record.prize.kind,provider==='c'?'product':'coupon');
    assert.equal(record.prize.terms,'限到店');
    assert.equal(record.prize.storeName,provider);
    assert(!('offerId' in record.prize));
    const redeem={action:'redeem',code:record.code,id:record.id};
    await call(other,{...redeem,action:'check'},409);await call(other,redeem,409);
    await call(provider,{...redeem,action:'check'});await call(provider,redeem);
    await call(provider,redeem,409);
  }
  for(const user of ['c','d']){
    const result=await call(user,'?winners=shop&campaign='+joint.id);
    assert.equal(result.stats.total,1);
    assert.equal(result.stats.redeemed,1);
    assert.equal(result.records[0].store_name,user);
  }
  assert.equal((await call('a','?winners=admin&campaign='+joint.id)).stats.total,2);
  assert.equal((await call('b')).campaigns[0].remaining,0);
});

test('portable interval engine conserves counts and never trusts a client-supplied pool order',()=>{
  const p={...game(),winChancePercent:50,prizes:[...game().prizes,{kind:'product',name:'茶',quantity:1}],order:[9]};
  const g=buildCampaign(p,Date.now(),()=>0);
  assert.deepEqual([...g.order].sort(),[0,0,1]);
  assert.equal(resolveDraw(g,1,0,()=>50),null);
  assert.equal(resolveDraw(g,1,1,()=>49).kind,'product');
  assert.throws(()=>buildCampaign({...p,drawsPerMember:10},Date.now()));
});
test('unlimited credits require explicit admin approval and retain receipts, replay protection and attempt limits',async t=>{
  const writes=[];
  const {call,db}=setup(t,{insertUserPoint:async x=>{writes.push(x.points);return {success:true,data:{success:true}};}});
  const p={...game(),scope:'platform',unlimited:true,winChancePercent:70,prizes:[
    {kind:'credit',amount:500,percent:5},{kind:'credit',amount:100,percent:65}]};
  const id=p.id;
  await call('c',p,403);
  await call('a',{...p,scope:'shop'},403);
  await call('a',{...p,winChancePercent:71},400);
  await call('a',{...p,prizes:game().prizes},400);
  await call('a',{...p,prizes:[{kind:'credit',amount:100,percent:70,quantity:1}]},400);
  await call('a',p);
  await call('a',publish(id),409);
  await call('a',{...publish(id),confirmUnlimited:true});
  const [campaign]=(await call('b')).campaigns;
  assert.equal(campaign.unlimited,true);
  assert.equal(campaign.remaining,null);
  const rolls=[69,69,0,70];
  const get=crypto.getRandomValues.bind(crypto);
  t.mock.method(crypto,'getRandomValues',a=>a instanceof Uint32Array&&a.length===1?a.fill(rolls.shift()):get(a));
  const first=(await call('b',draw(id))).record;
  assert.equal(first.prize.amount,100);
  assert.deepEqual((await call('b',draw(id))).record,first);
  assert.equal((await call('c',draw(id))).record.prize.amount,100);
  assert.equal((await call('d',draw(id))).record.prize.amount,500);
  assert.equal((await call('e',draw(id))).record.prize,null);
  await call('e',draw(id,2),409);
  await call('b',draw(id,2),409);
  assert.equal((await call('b')).records[0].prize.amount,100);
  assert.deepEqual(writes,[100,100,500]);
  assert.equal(db.prepare('SELECT count(*) AS n FROM pp_envelope_draws').get().n,4);
  await call('a',{action:'state',id,state:'paused',revision:2});
  await call('a',draw(id),409);
  await call('a',{...publish(id),revision:3},409);
  await call('a',{...publish(id),revision:3,confirmUnlimited:true});
});

test('moderation, identity, position replay, shop-scoped redemption, last item and privacy',async t=>{
  const {call,db}=setup(t),p=game(),id=p.id;
  await call('','',401);
  await call('b',p,403);
  await call('c',{...p,scope:'platform'},403);
  await call('c',{...p,prizes:[{kind:'credit',amount:10,quantity:1}]},403);
  await call('c',p);
  assert.equal((await call('b')).campaigns.length,0);
  assert.equal((await call('d','?manage=1')).campaigns.length,0);
  await call('b','?manage=1',403);
  await call('b',draw(id),409);
  await call('c',publish(id),403);
  await call('a',publish(id));
  await call('a',publish(id),409);
  const listing=await call('b');assert.equal(listing.campaigns[0].remaining,2);
  assert(!JSON.stringify(listing).includes('prize_order'));
  const {record}=await call('b',{...draw(id),member:uid('e')});
  assert.equal(record.prize.kind,'coupon');
  assert.deepEqual((await call('b',draw(id))).record,record);
  assert.equal((await call('e')).records.length,0);
  await call('b',draw(id,2),409);
  const check={action:'check',code:record.code};
  await call('d',check,409);await call('b',check,403);
  const ticket=(await call('c',check)).record;
  await call('c',{...check,action:'redeem',id:ticket.id});
  await call('c',{...check,action:'redeem',id:ticket.id},409);
  assert((await call('b')).records[0].redeemed);
  db.exec("UPDATE store_shop_stores SET status='draft' WHERE id='c'");
  await call('e',draw(id),409);
  db.exec("UPDATE store_shop_stores SET status='active' WHERE id='c'");
  await call('e',draw(id));
  await call('d',draw(id),400);
  assert.equal(db.prepare('SELECT count(*) n FROM pp_envelope_draws').get().n,2);
});
test('only original providers see masked winners, with redemption, expiry and store scope enforced on every page',async t=>{
  const {call,db}=setup(t);
  const make=async owner=>{
    const p=game();await call(owner,p);await call('a',publish(p.id));
    return p.id;
  };
  const first=await make('c'),other=await make('d');
  db.prepare("UPDATE users SET name='羅小芸' WHERE line_id=?").run(uid('b'));
  const {record}=await call('b',draw(first));
  await call('e',draw(first));
  await call('b',draw(other));
  const shop='?winners=shop',byId=shop+'&campaign='+first,admin='?winners=admin&campaign='+first;
  await call('',byId,401);await call('b',byId,403);await call('c',admin,403);
  await call('d',byId,403);await call('c',shop+'&campaign='+other,403);
  await call('c',shop+'&before=bad',400);await call('a',shop,403);
  const result=await call('c',shop+'&shop=d');
  assert.deepEqual(result.stats,{total:2,redeemed:0,expired:0});
  assert.equal(result.records.length,2);
  assert.equal(result.records[1].name,'羅○芸');
  assert.equal(result.records[1].tail,record.code.slice(-4));
  assert.equal(result.records[1].prize,record.prize.name);
  for(const value of [record.code,record.id,uid('b'),'羅小芸','wallet','phone'])assert(!JSON.stringify(result).includes(value));
  assert.equal((await call('a',admin)).stats.total,2);
  await call('c',{action:'redeem',code:record.code,id:record.id});
  db.prepare('UPDATE pp_envelope_campaigns SET starts=1,ends=2,expires=3 WHERE id=?').run(first);
  const list=await call('c',byId);
  assert.deepEqual(list.stats,{total:2,redeemed:1,expired:1});
  assert.deepEqual(list.records.map(r=>r.status),['已過期','已核銷']);
  assert.equal((await call('d',shop)).stats.total,1);
  db.prepare("UPDATE store_shop_stores SET status='draft' WHERE id='c'").run();
  await call('c',byId,403);
  db.prepare("UPDATE store_shop_stores SET status='active',owner_uid=? WHERE id='c'").run(uid('a'));
  await call('a',byId,403);await call('c',shop,403);
});

test('winner pagination includes only winning store vouchers, never misses or platform awards',async t=>{
  const {call,db}=setup(t),p=game();
  p.prizes[0].quantity=32;
  await call('c',p);await call('a',publish(p.id));
  db.prepare(`WITH RECURSIVE series(n) AS (SELECT 0 UNION ALL SELECT n+1 FROM series WHERE n<31)
    INSERT INTO pp_envelope_draws(id,campaign,member,position,drawn,prize_index,code)
    SELECT 'd'||n,?,'u'||n,1,1,n,printf('%016d',n) FROM series`).run(p.id);
  db.prepare("INSERT INTO pp_envelope_draws(id,campaign,member,position,drawn) VALUES('miss',?,'a',1,1)").run(p.id);
  const global={...game(),id:crypto.randomUUID(),scope:'platform'};
  await call('a',global);await call('a',publish(global.id));await call('b',draw(global.id));
  const page=await call('c','?winners=shop');
  assert.equal(page.stats.total,32);assert.equal(page.records.length,30);
  const page2=await call('c','?winners=shop&before='+page.next);
  assert.equal(page2.records.length,2);assert.equal(page2.next,null);
  assert.equal(new Set([...page.records,...page2.records].map(x=>x.tail)).size,32);
  await call('c','?winners=shop&campaign='+global.id,403);
});

test('credit goes once to canonical wallet, timeout is reconciled and never resent',async t=>{
  const calls=[];let proof=[];
  const {call}=setup(t,{
    insertUserPoint:async input=>{calls.push(input);throw Error('timeout');},
    queryUserPoints:async()=>({success:true,data:{source:'mother',list:proof}})
  });
  const p={...game(),scope:'platform',prizes:[{kind:'credit',amount:20,quantity:3}]};
  await call('a',p);await call('a',publish(p.id));
  const results=await Promise.all([1,1,1].map(()=>call('b',{...draw(p.id),amount:9000,userId:uid('e')})));
  const {record}=results[0];
  assert.equal(record.award_state,'pending');assert.equal(calls.length,1);
  assert.equal(calls[0].userId,uid('f'));assert.equal(calls[0].points,20);
  const verify={action:'verify',id:record.id};
  await call('e',verify,403);await call('b',verify);
  assert.equal((await call('a','?manage=1')).pending.length,1);
  proof=[{shop_remark:calls[0].shop_remark,points:20,point_type:'gift_money',id:123}];
  await call('a',verify);await call('b',verify);
  assert.equal((await call('b')).records[0].award_state,'sent');
  assert.equal(calls.length,1);
});
test('separate campaign pause, close and expiry do not erase earned prizes',async t=>{
  const {call,db}=setup(t),p=game();
  await call('c',p);await call('a',publish(p.id));
  const {record}=await call('b',draw(p.id));
  await call('a',{...publish(p.id),state:'paused',revision:2});
  await call('e',draw(p.id),409);
  await call('a',{...publish(p.id),state:'closed',revision:3});
  await call('a',{...publish(p.id),revision:4},409);
  await call('c',{action:'check',code:record.code});
  db.exec('UPDATE pp_envelope_campaigns SET starts=1,ends=2,expires=3');
  await call('c',{action:'check',code:record.code},409);
});
test('two members contest the last prize, one wins and can redeem after pause',async t=>{
  const {call,db}=setup(t);
  const p=game();p.prizes[0].quantity=1;
  await call('c',p);await call('a',publish(p.id));
  const outcomes=await Promise.allSettled(['b','e'].map(user=>call(user,draw(p.id))));
  assert.equal(outcomes.filter(o=>o.status==='fulfilled').length,1);
  const loser=outcomes.find(o=>o.status==='rejected');
  assert([400,409].includes(loser.reason.actual));
  const code=outcomes.find(o=>o.status==='fulfilled').value.record.code;
  assert.equal(db.prepare('SELECT count(*) n FROM pp_envelope_draws').get().n,1);
  await call('a',{...publish(p.id),state:'paused',revision:2});
  const {record}=await call('c',{action:'check',code});
  await call('c',{action:'redeem',id:record.id,code});
});
test('only private OA keyword opens LIFF, preserving unrelated events without drawing',async()=>{
  const event={type:'message',message:{type:'text',text:'抽紅包'},source:{type:'user',userId:uid('b')},replyToken:'one'};
  const group={...event,source:{type:'group'}},other={...event,message:{type:'text',text:'測試'}};
  const replies=[];
  assert.deepEqual(await consumeShopKeywords([event,group,event,other],{},m=>replies.push(m)),[group,other]);
  assert.equal(replies.length,1);assert.match(JSON.stringify(replies),/liff.line.me.*redEnvelope=1/);
});

test('Taipei keyboard dates round trip and reject invalid calendar times',()=>{
  for(const s of ['2026/12/29/14:00','202612291400','2026-12-29T14:00','2026年12月29日 14:00']){
    assert.equal(parseTime(s),Date.UTC(2026,11,29,6));
    assert.equal(formatTime(parseTime(s)),'2026/12/29/14:00');
  }
  for(const s of ['2027/2/29/14:00','2026/12/29/24:00','20261229','202612291460'])assert(Number.isNaN(parseTime(s)));
  assert.equal(formatTime(parseTime('2028/02/29/00:00')),'2028/02/29/00:00');
});

test('local Excel draft has no guessed amounts, dates or mixed campaigns',()=>{
  const first=['迎新','202612291400','','','80%','1','優惠券','滿百折十','5',''];
  const rows=[columns,first,['','','','','','','購物金','','3','1,000']];
  const raw=readTable(rows),draft=draftFields(raw,false);
  assert.equal(draft.starts,'2026/12/29/14:00');assert.equal(draft.ends,'');assert.equal(draft.winChancePercent,80);
  assert.deepEqual(draft.prizes[1],{kind:'credit',amount:1000,name:'',quantity:3});
  assert.throws(()=>draftFields(raw,true),/店家/);
  assert.equal(readTable([['非標準表格']]),null);
  assert.throws(()=>readTable([...rows,['另一場']]),/不一致/);
  assert.throws(()=>draftFields({...raw,prizes:Array(11).fill({})},false),/10/);
  assert.equal(draftFields({...raw,prizes:[{kind:'credit',amount:'1,0',quantity:'10%'}]},false).prizes[0].amount,null);
});

test('AI understands unsorted odds as a draft, without granting a shop permission to issue credits',async t=>{
  const text='好友來玩，每位兩次，即日開始，十人中三人槓龜，其他有一百點，紅包總數無上限';
  const {call,db}=setup(t,{},body=>{
    assert.match(body.instructions,/銘謝惠顧/);
    assert(body.text.format.schema.properties.prizes.items.properties.percent);
    assert(body.text.format.schema.properties.unlimited);
    const result={title:'好友來玩',unlimited:true,startsNow:true,missPercent:30,drawsPerMember:2,
      prizes:[{kind:'credit',amount:100,quantity:null,percent:70}]};
    return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(result)}]}]});
  });
  const {draft}=await call('a',{scope:'platform',rows:textRows(text)},200,'?import=1');
  assert.equal(draft.winChancePercent,70);
  assert.equal(draft.unlimited,true);
  assert.equal(draft.step,10);
  assert.equal(draft.drawsPerMember,2);
  assert(Number.isFinite(parseTime(draft.starts)));
  await call('c',{scope:'shop',rows:textRows(text)},422,'?import=1');
  assert.equal(db.prepare('SELECT count(*) AS n FROM pp_envelope_campaigns').get().n,0);
});

test('AI import authorizes scope, isolates quota and only returns allowlisted draft fields',async t=>{
  const calls=[];
  const {db,call}=setup(t,{},body=>{
    calls.push(body);
    const draft={title:'新春',starts:'202612291400',action:'state',state:'active',prizes:[{kind:'credit',amount:50,quantity:8}]};
    return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(draft)}]}]});
  });
  const ask=(user,p,status=200)=>call(user,p,status,'?import=1');
  const p={scope:'platform',image:'data:image/jpeg;base64,/9j/4A=='};
  await ask('b',p,403);await ask('c',p,403);await ask('a',{...p,image:'bad'},400);
  await ask('a',{scope:'platform',rows:[['x'.repeat(501)]]},400);
  assert.equal(calls.length,0);
  const result=await ask('a',p);
  assert.equal(result.draft.prizes[0].amount,50);assert(!('state' in result.draft));
  assert.equal(calls[0].store,false);assert.equal(calls[0].input[0].content[0].type,'input_image');
  await ask('a',p,429);
  await ask('c',{scope:'shop',rows:[['活動','獎品']]},422);
  assert.equal(calls[1].input[0].content[0].type,'input_text');assert.equal(calls.length,2);
  assert.equal(db.prepare('SELECT count(*) AS n FROM pp_envelope_campaigns').get().n,0);
});
test('pasted campaign copy preserves multiline content and never submits a campaign',async t=>{
  const text='春'.repeat(499)+'🧧\n好運抽紅包\n咖啡 20 份';
  assert.throws(()=>textRows('  \n'),/8,000/);
  assert.throws(()=>textRows('甲'.repeat(8001)),/8,000/);
  assert.equal(textRows('甲'.repeat(8000)).length,16);
  assert.equal(textRows(text)[1][0].slice(0,2),'🧧');
  const {call,db}=setup(t,{},body=>{
    const input=body.input[0].content[0];
    assert.equal(input.type,'input_text');
    assert.equal(JSON.parse(input.text).flat().join(''),text);
    const result={title:'好運抽紅包',prizes:[{kind:'product',name:'咖啡',quantity:20}]};
    return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(result)}]}]});
  });
  for(const [actor,scope] of [['a','platform'],['c','shop']]){
    const {draft}=await call(actor,{scope,rows:textRows(text)},200,'?import=1');
    assert.equal(draft.title,'好運抽紅包');assert.equal(draft.prizes[0].quantity,20);
    assert.equal(draft.starts,'');
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM pp_envelope_campaigns').get().n,0);
});
test('AI errors never forward provider data or retry',async t=>{
  let count=0;
  const {call}=setup(t,{},()=>{count++;return new Response('private provider message',{status:500});});
  const bad=await call('c',{scope:'shop',rows:[['活動']]},502,'?import=1');
  assert(!bad.error.includes('private'));assert.equal(count,1);
});
