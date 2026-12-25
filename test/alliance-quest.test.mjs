import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { handleAllianceQuest } from '../worker/alliance-quest.mjs';
import { islandVisitorDirectorySql, islandVisitorDirectoryArgs } from '../worker/member-chat.mjs';
import { findAdvisorActivities } from '../js/modules/alliance-advisor-events.mjs';

const uid = n => 'U'+n.toString(16).padStart(32,'0');
const path = 'https://line.test/v1/alliance-quest';

function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec(`
    CREATE TABLE users(row_id TEXT,line_id TEXT,name TEXT,role TEXT,industry TEXT,referrer_id TEXT,member_joined_at TEXT,member_number TEXT);
    CREATE TABLE user_identity_links(old_line_id TEXT,new_line_id TEXT,status TEXT);
    CREATE TABLE member_chat_blocks(member_id TEXT,blocked_id TEXT);
    CREATE TABLE member_chat_preferences(member_id TEXT,accepting INTEGER);
    CREATE TABLE card_contacts(row_id TEXT,line_id TEXT,profile_user_id TEXT,owner_user_id TEXT,
      source_type TEXT,visibility TEXT,pool_eligible INT,ai_review_status TEXT,archived_at TEXT,merged_into_row_id TEXT,updated_at TEXT,
      name TEXT,english_name TEXT,company_name TEXT,title TEXT,custom_config TEXT,tags TEXT,services TEXT);
    CREATE TABLE store_shop_stores(id TEXT,name TEXT,owner_uid TEXT,status TEXT,updated_at TEXT);
    CREATE TABLE orders(order_id TEXT,paid_at TEXT,payment_status TEXT,order_type TEXT,buyer_id TEXT DEFAULT '');
    CREATE TABLE partner_bonus_deal_confirmations(order_id TEXT,recruiter_uid TEXT);
    CREATE TABLE bonus_transactions(order_id TEXT,beneficiary_id TEXT,source_user_id TEXT,bonus_type TEXT,status TEXT,raw_json TEXT);
    CREATE TABLE line_oa_threads(thread_id TEXT,user_id TEXT,source_type TEXT,picture_url TEXT,updated_at TEXT);
    CREATE TABLE partner_onboarding_ai_usage(actor_uid TEXT PRIMARY KEY,usage_day TEXT,attempts INTEGER,next_allowed_at INTEGER);
  `);
  const add = (id,name,role='user',ref=1,date='2026-12-02') =>
    sql.prepare('INSERT INTO users VALUES (?,?,?,?,?,?,?,?)').run('row-'+id,uid(id),name,role,'餐飲',uid(ref),date,'20261202'+String(id).padStart(3,'0'));
  add(1,'邀約者','user',0);
  add(2,'開通夥伴','store',1,'2026-11-01');
  add(3,'已加入夥伴');
  add(4,'另一組會員','store',3);
  add(5,'管理員','admin');
  add(6,'隱藏夥伴','store');
  add(7,'未命名','store');
  add(8,'第二代甲','店長',2);
  add(9,'第二代乙','user',2);
  add(10,'另一組邀約者','user',0);
  add(15,'舊直接推薦','user',11);
  sql.prepare("INSERT INTO user_identity_links VALUES (?,?,'active')").run(uid(11),uid(1));
  sql.exec("INSERT INTO member_chat_blocks VALUES ('row-6','row-1')");
  const card = sql.prepare("INSERT INTO card_contacts(row_id,line_id,profile_user_id,owner_user_id,source_type,visibility,pool_eligible,ai_review_status,archived_at,merged_into_row_id,updated_at,name,english_name) VALUES (?,?,'','','self_profile',?,1,'passed','','','2026-12-01','','')");
  card.run('public-card',uid(2),'public');
  card.run('private-card',uid(3),'private');
  sql.prepare("INSERT INTO store_shop_stores VALUES ('shop1','公開茶坊',?,'active','2026-12-01')").run(uid(2));
  sql.prepare("INSERT INTO store_shop_stores VALUES ('shop2','私人草稿',?,'draft','2026-12-01')").run(uid(3));
  sql.prepare("INSERT INTO line_oa_threads VALUES ('t1',?,'user','https://profile.line-scdn.net/demo-avatar','2026-12-01')").run(uid(2));
  sql.exec("INSERT INTO orders(order_id,paid_at,payment_status,order_type) VALUES ('paid','2026-11-04T06:00:00Z','paid','tenant_annual_fee'), ('cancelled','2026-11-18T06:00:00Z','cancelled','tenant_annual_fee')");
  for (const id of ['paid','cancelled']) sql.prepare('INSERT INTO partner_bonus_deal_confirmations VALUES (?,?)').run(id,uid(2));
  function prepare(query,args=[]) {
    return {
      bind(...values) { return prepare(query,values); },
      async first() { return sql.prepare(query).get(...args) ?? null; },
      async all() { return { success:true, results:sql.prepare(query).all(...args) }; },
      async run() { return { success:true,meta:sql.prepare(query).run(...args) }; }
    };
  }
  const env={ ACTMASTER_DB:{ prepare } };
  const fetcher = async (_,options) => {
    const token = options.headers.Authorization.split(' ')[1];
    return token === 'expired' ? new Response(null,{status:401}) : Response.json({
      userId:uid(Number(token)),pictureUrl:'https://profile.line-scdn.net/own-avatar'
    });
  };
  const api = (query='',token='1',method='GET') => handleAllianceQuest(new Request(path+query,{
    method, headers:token ? { Authorization:'Bearer '+token } : {}
  }),env,fetcher);
  return { sql,add,api,env,fetcher };
}

test('carriage visits persist for verified LINE accounts across sessions and merge old journeys', async t => {
  const {sql,env,fetcher} = fixture(t);
  sql.exec(readFileSync(new URL('../migrations/0106_alliance_carriage_visits.sql',import.meta.url),'utf8'));
  sql.exec('CREATE TABLE point_redemption_partners(partner_handle TEXT UNIQUE)');
  const shop = '10000000-0000-4000-8000-00000000000a';
  const partner = '20000000-0000-4000-8000-00000000000b';
  const missing = '30000000-0000-4000-8000-00000000000c';
  sql.prepare("INSERT INTO store_shop_stores VALUES (?,'已撤下的店面',?,'draft','2026-12-01')").run(shop,uid(2));
  sql.prepare('INSERT INTO point_redemption_partners VALUES (?)').run('partner_'+partner.replaceAll('-',''));
  const call = (token,body,query='') => handleAllianceQuest(new Request(path+'/carriage-visits'+query,{
    method:body===undefined?'GET':'POST',headers:token?{Authorization:'Bearer '+token}:{},
    body:body===undefined?undefined:JSON.stringify(body)
  }),env,fetcher);
  assert.equal((await call('expired')).status,401);
  assert.equal((await call('999')).status,403);
  assert.equal((await call('1',undefined,'?uid='+uid(4))).status,400);
  assert.equal((await call('1',{uid:uid(4),visits:[['wei',shop]]})).status,400);
  assert.equal((await call('1',{visits:[['other',shop]]})).status,400);
  assert.equal((await call('1',{visits:Array.from({length:97},()=>['wei',shop])})).status,400);
  const received = [['wei',shop],['shu',shop.toUpperCase()],['wei',partner],['wei',missing]];
  const expected = [['shu',shop],['wei',shop],['wei',partner]];
  for (const token of ['11','1']) {
    const response = await call(token,{visits:received});
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{uid:uid(Number(token)),visits:expected});
  }
  assert.deepEqual(await (await call('1')).json(),{uid:uid(1),visits:expected});
  assert.deepEqual(await (await call('4')).json(),{uid:uid(4),visits:[]});
  assert.equal(sql.prepare('SELECT count(*) AS total FROM alliance_carriage_visits').get().total,3);
});

test('carriage store interest reaches the selected public store owner and retries with the same key', async t => {
  const {sql,env,fetcher} = fixture(t);
  const live = '00000000-0000-4000-8000-000000000001';
  const draft = '00000000-0000-4000-8000-000000000002';
  const disabled = '00000000-0000-4000-8000-000000000003';
  const addShop = sql.prepare("INSERT INTO store_shop_stores VALUES (?,?,?,?,'2026-12-01')");
  addShop.run(live,'路口茶坊',uid(4),'active');
  addShop.run(draft,'店家草稿',uid(2),'draft');
  addShop.run(disabled,'資格失效',uid(3),'active');
  env.LINE_CHANNEL_ACCESS_TOKEN = 'test-channel-token';
  const pushes = [];
  let nextPush = () => new Response(null,{status:502});
  const post = (query, token='1', method='POST', body) => handleAllianceQuest(
    new Request(path+'/store-interest?'+query,{method,body,headers:token ? {Authorization:'Bearer '+token} : {}}),
    env,async (url,options)=>{
      if (url==='https://api.line.me/v2/profile') return fetcher(url,options);
      assert.equal(url,'https://api.line.me/v2/bot/message/push');
      assert.equal(options.headers.Authorization,'Bearer test-channel-token');
      pushes.push({body:JSON.parse(options.body),key:options.headers['X-Line-Retry-Key']});
      return nextPush();
    });
  assert.equal((await post('','', 'OPTIONS')).headers.get('Access-Control-Allow-Methods'),'POST, OPTIONS');
  assert.equal((await post('shop='+live,'1','GET')).status,405);
  assert.equal((await post('shop='+live,'','POST','')).status,401);
  assert.equal((await post('shop='+live,'999')).status,403);
  assert.equal((await post('shop='+live+'&to='+uid(2))).status,400);
  assert.equal((await post('shop='+draft)).status,404);
  assert.equal((await post('shop='+disabled)).status,404);
  assert.equal(pushes.length,0);
  assert.equal((await post('shop='+live,'1','POST',JSON.stringify({sender:uid(2),to:uid(2)}))).status,503);
  nextPush = () => new Response(null,{status:409,headers:{'x-line-accepted-request-id':'original'}});
  const retry = await post('shop='+live,'11');
  assert.deepEqual(await retry.json(),{success:true});
  assert.deepEqual(pushes[0],pushes[1]);
  assert.match(pushes[0].key,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.equal(pushes[0].body.to,uid(4));
  assert.match(pushes[0].body.messages[0].text,/邀約者.*路口茶坊.*我有興趣/);
  nextPush = () => new Response(null,{status:200});
  assert.equal((await post('shop='+live,'5')).status,200);
  assert.notEqual(pushes[0].key,pushes[2].key);
});

test('invite leaderboard counts direct verified invitations and displays only published names and scores', async t => {
  const {add,api,sql}=fixture(t);
  const endpoint='/invite-leaderboard';
  const publish=sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,visibility,pool_eligible,ai_review_status,updated_at,name) VALUES (?,?,'self_profile','public',0,'pending','2026-12-02',?)");
  add(11,'邀約者的舊帳號','user',0);
  sql.prepare('UPDATE users SET row_id=? WHERE line_id=?').run(uid(111),uid(11));
  add(16,'舊帳號資料列的直邀','user',111);
  publish.run('p1',uid(111),'公開邀約者');
  publish.run('p2',uid(2),'公開店家');
  publish.run('p6',uid(6),'已封鎖');
  publish.run('p20',uid(20),'同分會員');
  publish.run('p30',uid(30),'第三組會員');
  add(20,'公開前的名稱','user',0);add(21,'邀約二十一','user',20);add(22,'邀約二十二','user',20);
  add(30,'第三組','user',0);add(31,'邀約三十一','user',30);
  add(40,'舊的重複邀約','user',1);add(41,'移轉後的邀約','user',0);
  sql.prepare("INSERT INTO user_identity_links VALUES (?,?,'active')").run(uid(40),uid(41));
  for(let i=51;i<=56;i++)add(i,'私人直邀'+i,'user',10);
  for(let i=61;i<=66;i++)add(i,'封鎖直邀'+i,'user',6);
  sql.prepare("UPDATE users SET referrer_id=? WHERE line_id=?").run(uid(1),uid(1));
  assert.equal((await api(endpoint,'')).status,401);
  assert.equal((await api(endpoint,'999')).status,403);
  assert.equal((await api(endpoint+'?page=1')).status,400);
  assert.equal((await api(endpoint,'1','POST')).status,405);
  const response=await api(endpoint);
  assert.equal(response.status,200);
  assert.match(response.headers.get('Cache-Control'),/private, no-store/);
  const {items,myInviteCount}=await response.json();
  assert.equal(myInviteCount,5);
  assert.deepEqual(items,[
    {name:'公開邀約者',invites:5,rank:1},
    {name:'公開店家',invites:2,rank:2},
    {name:'同分會員',invites:2,rank:2},
    {name:'第三組會員',invites:1,rank:4},
  ]);
  assert.equal((await (await api()).json()).self.referrals,items[0].invites);
  sql.prepare("UPDATE card_contacts SET visibility='private' WHERE row_id='p1'").run();
  assert.equal((await (await api(endpoint)).json()).items.some(row=>row.name==='公開邀約者'),false);
  sql.prepare("UPDATE card_contacts SET visibility='private'").run();
  assert.deepEqual(await (await api(endpoint)).json(),{myInviteCount:5,items:[]});
});

test('set-based leaderboard directory matches the original public and canonical ownership gates',t=>{
  const {sql,add}=fixture(t);
  const card=sql.prepare("INSERT INTO card_contacts(row_id,line_id,profile_user_id,owner_user_id,source_type,visibility,archived_at,merged_into_row_id,updated_at,name,english_name) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
  const put=(id,owner,name,visibility='public',stamp='2026-12-02',extra={})=>card.run(id,extra.lineId||owner,extra.profileId||'',extra.ownerId||'','self_profile',visibility,extra.archive||'',extra.merge||'',stamp,name,'');
  add(60,'最新私人版本');put('public-60',uid(60),'對外名字');put('private-60',uid(60),'私人名稱','private','2026-12-05');
  add(61,'私人與空名');put('public-61',uid(61),'合法公開');put('private-61',uid(61),'未命名','private','2026-12-05');
  add(62,'會員舊身分');add(63,'會員新身分');sql.prepare("INSERT INTO user_identity_links VALUES (?,?,'active')").run(uid(62),uid(63));put('old-public-62',uid(62),'舊號公開');
  add(64,'重複LINE身分');add(65,'身分衝突');sql.prepare("UPDATE users SET line_id=? WHERE row_id='row-65'").run(uid(64));put('duplicate-64',uid(64),'重複帳號');
  add(66,'拒絕聯繫');sql.prepare('INSERT INTO member_chat_preferences VALUES (?,0)').run('row-66');put('declined-66',uid(66),'拒絕聯繫');
  add(67,'公開版本已封存');put('archived-67',uid(67),'封存','public','2026-12-06',{archive:'2026-12-06'});
  add(68,'行聯歸屬衝突');add(69,'另一歸屬');sql.prepare("UPDATE users SET row_id=? WHERE line_id=?").run(uid(68),uid(69));put('ambiguous-68',uid(68),'歧義歸屬');
  add(70,'非本人卡歸屬');add(71,'實際名片主');put('profile-priority',uid(70),'歸屬採本人名片','public','2026-12-02',{profileId:uid(71)});
  add(72,'新舊衝突');add(73,'第一個連結');add(74,'第二個連結');sql.prepare("INSERT INTO user_identity_links VALUES (?,?,'active'),(?,?,'active')").run(uid(72),uid(73),uid(72),uid(74));put('conflict-72',uid(72),'未確認公開');
  put('actor-own',uid(1),'本人公開名稱');put('blocked-peer',uid(6),'不顯示');
  const actor={memberId:'row-1',ids:[uid(1),uid(11),'row-1'],user:{line_id:uid(1)}};
  const read=ranked=>sql.prepare('SELECT handle,peer,public_handle,name FROM ('+islandVisitorDirectorySql({includeViewer:true,useRankedPublicCards:ranked})+') ORDER BY peer,handle,public_handle').all(...islandVisitorDirectoryArgs(actor)).map(row=>({...row}));
  const expected=read(false),actual=read(true);
  assert.deepEqual(actual,expected);
  assert.ok(actual.some(x=>x.name==='對外名字'));
  assert.ok(actual.some(x=>x.name==='舊號公開'));
  assert.ok(actual.some(x=>x.name==='本人公開名稱'));
  assert.ok(actual.every(x=>!['歧義歸屬','重複帳號','未確認公開','合法公開','封存','不顯示','拒絕聯繫'].includes(x.name)));
});

test('advisor event matching needs the requested city, day and topic in Taiwan time', () => {
  const now = Date.parse('2026-12-06T01:00:00Z');
  const upcoming = {id:'match',title:'AI 創業人脈茶會',startsAt:'2026-12-10T10:00:00+08:00',location:'臺北市大安區'};
  const events = [upcoming,{...upcoming,id:'other-city',location:'新北市'},
    {...upcoming,id:'other-topic',title:'烘焙交流會'},{...upcoming,id:'ended',startsAt:'2026-12-05T02:00:00Z'},
    {...upcoming,id:'wrong-week',startsAt:'2026-12-15T10:00:00+08:00'}];
  assert.deepEqual(findAdvisorActivities(events,'下週臺北市的 AI 創業交流活動',now).map(event=>event.id),['match']);
  assert.deepEqual(findAdvisorActivities(events,'下週北部 AI 人脈交流',now).map(event=>event.id),['match','other-city']);
  assert.deepEqual(findAdvisorActivities(events,'2026年12月10日 新北 烘焙',now),[]);
  assert.equal(findAdvisorActivities(events,'',now).length,4);
});

test('advisor web research requires a verified member, shares a quota across aliases and renders only sourced upcoming events', async t => {
  const {env,sql,fetcher} = fixture(t);
  env.OPENAI_API_KEY = 'server-only-fixture';
  let calls = 0;
  const source = 'https://www.accupass.com/event/987654';
  const future = new Date(Date.now()+3*86400000).toISOString().slice(0,10);
  const upstream = async (url,options) => {
    if (url.startsWith('https://www.accupass.com/search')) return new Response(null,{status:503});
    if (!url.startsWith('https://api.openai.com/')) return fetcher(url,options);
    calls++;
    assert.equal(options.headers.Authorization,'Bearer server-only-fixture');
    assert.equal(options.redirect,'manual');
    const body = JSON.parse(options.body);
    assert.equal(body.store,false);
    assert.equal(body.tool_choice,'required');
    assert.deepEqual(Object.keys(JSON.parse(body.input)).sort(),['query','today']);
    assert.equal(JSON.parse(body.input).query,'台北創業交流');
    const row = (date,url)=>`${date} | 創業交流實作 | 19:00 | 台北市 | 測試主辦 | 可與創業者交換經驗。 | ${url}`;
    return Response.json({status:'completed',output:[
      {type:'web_search_call',status:'completed',action:{sources:[{url:source+'?utm_source=tool'},{url:'https://127.0.0.1/events/1'}]}},
      {type:'message',content:[{type:'output_text',text:[
        row(future,source.replace('www.','')+'?ref=listing'),row(future,source),row('2020-01-01',source),
        row('2099-02-31',source),row(future,'https://www.accupass.com/event/unseen'),row(future,'https://127.0.0.1/events/1'),
        row(future,source).replace('台北市','高雄市')
      ].join('\n')}]}
    ]});
  };
  const request = (token,query) => handleAllianceQuest(new Request(path+'/events/web',{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(query)
  }),env,upstream);
  assert.equal((await request('expired',{query:'台北創業交流'})).status,401);
  assert.equal((await request('1',{query:'台北創業交流',memberId:'row-5'})).status,400);
  const response = await request('11',{query:'台北創業交流 0912-345-678 sample@domain.tw'});
  assert.equal(response.status,200);
  assert.match(response.headers.get('Cache-Control'),/no-store/);
  assert.deepEqual((await response.json()).events.map(event=>event.url),[source]);
  assert.equal((await request('1',{query:'台北創業交流'})).status,429);
  assert.equal(calls,1);
  assert.equal(sql.prepare('SELECT actor_uid FROM partner_onboarding_ai_usage').get().actor_uid,'alliance-event-search:'+uid(1));
});

test('the three common web topics return current public readings without waiting for the model', async t => {
  const {env,fetcher,sql} = fixture(t);
  const future = new Date(Date.now()+3*86400000).toISOString().slice(0,10).replaceAll('-','/');
  const page = `<ul class="list-unstyled"><li><a href="EventS.aspx?t=0&amp;id=155" class="title_xs_link">產業交流暨商機媒合會</a></li>
    <li><a href="EventS.aspx?t=0&amp;id=155" class="title_xs_link">${future}</a></li><li class="content_01">企業主交流小聚</li></ul>`;
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><link rel="alternate" href="https://team.kktix.cc/events/ai-workshop"/>
    <title>生成式 AI 工作坊</title><content type="html">時間：${future} 14:30(+0800)
地點：台北市</content></entry></feed>`;
  const upstream = async (url,options) => {
    if (url.startsWith('https://www.accupass.com/search')) return new Response(null,{status:503});
    if (url.includes('ievents.iii.org.tw')) return new Response(page);
    if (url.includes('kktix.com/events.atom')) return new Response(atom);
    assert.ok(!url.includes('api.openai.com'));
    return fetcher(url,options);
  };
  for (const [query,source] of [['商務交流','ievents'],['AI 學習','kktix.cc'],['人脈交流','ievents']]) {
    const response = await handleAllianceQuest(new Request(path+'/events/web',{
      method:'POST',headers:{Authorization:'Bearer 1','Content-Type':'application/json'},body:JSON.stringify({query})
    }),env,upstream);
    assert.equal(response.status,200);
    assert.ok((await response.json()).events.some(event=>event.url.includes(source)),query);
  }
  assert.equal(sql.prepare('SELECT count(*) n FROM partner_onboarding_ai_usage').get().n,0);
});

test('北部人脈交流 returns matching public ACCUPASS cards without using the AI quota', async t => {
  const {env,fetcher,sql} = fixture(t);
  env.OPENAI_API_KEY = 'fixture-key';
  const date = offset=>new Date(Date.now()+offset*86400000).toISOString().slice(0,10);
  const restaurant = {
    eventIdNumber:'2611230514031623957339',name:'誠遠商務中心人脈交流餐會',
    location:'Taipei City',eventPlaceType:'Offline',
    startDateTime:date(3)+'T10:30:00Z',endDateTime:date(3)+'T13:30:00Z'
  };
  const build = (id,fields)=>({...restaurant,eventIdNumber:String(id).padStart(22,'3'),...fields});
  const rows = [restaurant,
    build(1,{location:'Kaohsiung City'}),
    build(2,{name:'音樂會'}),
    build(3,{name:'取消舉辦：人脈交流'}),
    build(4,{startDateTime:date(-3)+'T09:00:00Z'}),
    build(5,{location:'New Taipei City',startDateTime:date(4)+'T10:30:00Z'}),
    build(6,{isExternalLink:true}),
    build(7,{isAD:true})];
  const publicRecord = '7:'+JSON.stringify(['$','Component',null,{children:[
    '$','Cards',null,{initialSearchedEvents:rows}
  ]}])+'\n';
  const split = publicRecord.indexOf('initialSearchedEvents')+8;
  const markup = [publicRecord.slice(0,split),publicRecord.slice(split)]
    .map(record=>'<script>self.__next_f.push('+JSON.stringify([1,record])+')</script>').join('');
  const searches = [];
  const upstream = async (url,options) => {
    if (url.includes('ievents.iii.org.tw') || url.includes('kktix.com/events.atom')) return new Response(null,{status:503});
    if (url.startsWith('https://www.accupass.com/search')) {
      searches.push(new URL(url).searchParams.get('q'));
      assert.equal(options.headers.Authorization,undefined);
      return new Response(markup);
    }
    assert.ok(!url.startsWith('https://api.openai.com/'));
    return fetcher(url,options);
  };
  const query = text=>handleAllianceQuest(new Request(path+'/events/web',{
    method:'POST',headers:{Authorization:'Bearer 1','Content-Type':'application/json'},body:JSON.stringify({query:text})
  }),env,upstream);
  const response = await query('北部人脈交流');
  assert.equal(response.status,200);
  const body = await response.json();
  assert.equal(body.partial,false);
  assert.deepEqual(body.events.map(event=>event.location),['臺北市','新北市']);
  assert.equal(body.events[0].time,'18:30–21:30');
  assert.equal(body.events[0].url,'https://www.accupass.com/event/'+restaurant.eventIdNumber);
  const byDay = await query('北部人脈交流 '+date(4));
  assert.deepEqual((await byDay.json()).events.map(event=>event.location),['新北市']);
  const byCity = await query('臺北市人脈交流');
  assert.deepEqual((await byCity.json()).events.map(event=>event.location),['臺北市']);
  assert.deepEqual(searches,['北部人脈交流','北部人脈交流 '+date(4),'臺北市人脈交流']);
  assert.equal(sql.prepare('SELECT count(*) n FROM partner_onboarding_ai_usage').get().n,0);
});

test('Alliance map reads only LINE OA cumulative follower data and falls back to the latest ready day', async t => {
  const {env,fetcher} = fixture(t);
  env.LINE_CHANNEL_ACCESS_TOKEN = 'fixture-oa-token';
  const dates = [];
  const upstream = async (url,options) => {
    if (!url.includes('/insight/followers')) return fetcher(url,options);
    assert.equal(options.headers.Authorization,'Bearer fixture-oa-token');
    dates.push(new URL(url).searchParams.get('date'));
    return dates.length===1 ? Response.json({status:'unready',followers:null})
      : Response.json({status:'ready',followers:2368,blocks:42,targetedReaches:1688});
  };
  const unauthorized = await handleAllianceQuest(new Request(path+'/line-audience'),env,upstream);
  assert.equal(unauthorized.status,401);
  const response = await handleAllianceQuest(new Request(path+'/line-audience',{headers:{Authorization:'Bearer 1'}}),env,upstream);
  assert.equal(response.status,200);
  assert.equal(dates.length,2);
  assert.deepEqual(await response.json(),{followers:2368,date:dates[1].replace(/(\d{4})(\d\d)(\d\d)/,'$1-$2-$3')});
});

test('own referral roster uses canonical scope, sorts full merchants first, and exposes only summaries', async t => {
  const {sql,api} = fixture(t);
  const before = sql.prepare('SELECT total_changes() n').get().n;
  const response = await api();
  assert.equal(response.status,200);
  assert.match(response.headers.get('Cache-Control'),/no-store/);
  const {items,nextPage} = await response.json();
  assert.deepEqual(items.map(x=>x.name),['開通夥伴','已加入夥伴','管理員','舊直接推薦']);
  assert.deepEqual(items[0],{name:'開通夥伴',industry:'餐飲',shop:'公開茶坊',avatarUrl:'https://profile.line-scdn.net/demo-avatar',
    full:true,joinedAt:'2026-11-01',referrals:2,fullReferrals:1,creditedDeals:1,lastPaidAt:'2026-11-04T06:00:00Z',publicCardId:'public-card'});
  assert.equal(items[1].publicCardId,'');
  assert.equal(items[1].shop,'');
  assert.equal(items[2].full,false);
  assert.equal(nextPage,null);
  assert.deepEqual((await (await api('', '10')).json()).items,[]);
  assert.ok(!JSON.stringify(items).includes(uid(2)));
  assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
});

test('requires a fresh LINE profile, disallows subject overrides, and preserves merchant priority through pagination', async t => {
  const {add,api} = fixture(t);
  for(let n=40;n<69;n++) add(n,'店家'+n,'store');
  assert.equal((await api('','')).status,401);
  assert.equal((await api('','expired')).status,401);
  assert.equal((await api('?target='+uid(2))).status,400);
  assert.equal((await api('?page=0&page=1')).status,400);
  assert.equal((await api('','1','POST')).status,405);
  const first = await (await api()).json();
  assert.equal(first.items.length,24);
  assert.equal(first.nextPage,1);
  assert.ok(first.items.every(item=>item.full));
  const next = await (await api('?page=1')).json();
  assert.deepEqual(next.items.map(item=>item.full),[true,true,true,true,true,true,false,false,false]);
  assert.equal('self' in next,false);
  assert.equal(next.nextPage,null);
});

test('own stats follow verified aliases while empty invite lists still have a personal overview', async t => {
  const {sql,api} = fixture(t);
  sql.prepare("UPDATE users SET role='總管' WHERE line_id=?").run(uid(1));
  sql.exec("INSERT INTO orders(order_id,paid_at,payment_status,order_type) VALUES ('renewed','2026-12-02T05:00:00Z','paid','tenant_renewal_fee'), ('store','2026-12-03T05:00:00Z','paid','store')");
  const confirm = sql.prepare('INSERT INTO partner_bonus_deal_confirmations VALUES (?,?)');
  for (const id of ['renewed','cancelled','store']) confirm.run(id,uid(11));
  confirm.run('renewed',uid(1));
  const before = sql.prepare('SELECT total_changes() n').get().n;
  for (const token of ['1','11']) {
    const {self} = await (await api('',token)).json();
    assert.deepEqual(self,{
      name:'邀約者',memberNumber:'20261202001',industry:'餐飲',shop:'',avatarUrl:'https://profile.line-scdn.net/own-avatar',
      admin:true,full:false,joinedAt:'2026-12-02',referrals:4,fullReferrals:1,creditedDeals:1,lastPaidAt:'2026-12-02T05:00:00Z'
    });
  }
  const other = await (await api('','10')).json();
  assert.deepEqual(other.items,[]);
  assert.equal(other.self.name,'另一組邀約者');
  assert.equal(other.self.referrals,0);
  assert.equal(other.self.creditedDeals,0);
  assert.equal(other.self.lastPaidAt,'');
  assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
});

test('owner-verified paid historical deals count once for the member without writing bonuses', async t => {
  const {sql,api} = fixture(t);
  const source = JSON.stringify({source:'admin_legacy_import_v1',qualification:'owner_confirmed_for_these_orders'});
  const order = sql.prepare('INSERT INTO orders VALUES (?,?,?,?,?)');
  const bonus = sql.prepare('INSERT INTO bonus_transactions VALUES (?,?,?,?,?,?)');
  const assign = (id,beneficiary,facts=source,status='review_required',buyer=2,type='legacy_manual_direct') =>
    bonus.run(id,uid(beneficiary),uid(buyer),type,status,facts);
  order.run('historical-first','2026-11-15','paid','tenant_annual_fee',uid(2));
  order.run('historical-second','2026-11-16','paid','tenant_annual_fee',uid(3));
  assign('historical-first',1);
  assign('historical-first',11);
  assign('historical-second',11,source,'review_required',3);
  assign('historical-second',1,source,'review_required',3);
  const excluded = [
    ['void-bonus','paid','tenant_annual_fee',source,'reversed',2,'legacy_manual_direct'],
    ['unpaid','pending_payment','tenant_annual_fee',source,'review_required',2,'legacy_manual_direct'],
    ['refunded','refunded','tenant_annual_fee',source,'review_required',2,'legacy_manual_direct'],
    ['retail','paid','store',source,'review_required',2,'legacy_manual_direct'],
    ['bad-json','paid','tenant_annual_fee','{','review_required',2,'legacy_manual_direct'],
    ['unverified','paid','tenant_annual_fee','{"source":"admin_legacy_import_v1"}','review_required',2,'legacy_manual_direct'],
    ['different-buyer','paid','tenant_annual_fee',source,'review_required',3,'legacy_manual_direct'],
    ['other-award','paid','tenant_annual_fee',source,'review_required',2,'direct_split'],
    ['new-attribution','paid','tenant_annual_fee',source,'review_required',2,'legacy_manual_direct']
  ];
  for(const [id,payment,type,facts,status,buyer,award] of excluded) {
    order.run(id,'2026-11-20',payment,type,uid(2));
    assign(id,1,facts,status,buyer,award);
  }
  const confirm=sql.prepare('INSERT INTO partner_bonus_deal_confirmations VALUES (?,?)');
  confirm.run('historical-first',uid(1));
  confirm.run('new-attribution',uid(10));
  const before=sql.prepare('SELECT total_changes() n').get().n;
  for(const token of ['1','11']) {
    const response=await api('',token);
    assert.equal(response.status,200);
    const {self}=await response.json();
    assert.equal(self.creditedDeals,2);
    assert.equal(self.lastPaidAt,'2026-11-16');
  }
  const other=await (await api('','10')).json();
  assert.equal(other.self.creditedDeals,1);
  assert.equal(sql.prepare('SELECT total_changes() n').get().n,before);
});
