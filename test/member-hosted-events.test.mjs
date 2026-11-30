import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {fixture,UIDS} from './helpers/member-events-fixture.mjs';
import {handleMemberEvents} from '../worker/member-hosted-events.mjs';
const ongoing=f=>({...f.input(),startsAt:new Date(Date.now()-1800000).toISOString(),endsAt:new Date(Date.now()+7200000).toISOString(),registrationClosesAt:new Date(Date.now()+3600000).toISOString()});

test('mixed publishing paths share quota atomically, preserve one slot for a series, and list only the owner’s official events',async t=>{
  const f=fixture(t);
  f.sql.exec("DROP TABLE activities; CREATE TABLE activities(activity_id TEXT PRIMARY KEY,name TEXT,type TEXT,start_time TEXT,end_time TEXT,creator_id TEXT,status TEXT,series_id TEXT DEFAULT '');");
  f.sql.exec(readFileSync(new URL('../migrations/0097_shared_activity_hosting_quota.sql',import.meta.url),'utf8'));
  const start=new Date(Date.now()+8*3600000+86400000).toISOString().slice(0,16).replace('T',' ');
  const end=new Date(Date.now()+8*3600000+90000000).toISOString().slice(0,16).replace('T',' ');
  const insert=f.sql.prepare("INSERT INTO activities VALUES(?,'合成活動','課程',?,?,?,?,?)");
  const write=(id,uid=UIDS.host,root='',status='上架',ends=end)=>insert.run(id,start,ends,uid,status,root);
  write('series',UIDS.old);
  write('date-one',UIDS.old,'series');
  write('date-two',UIDS.old,'series');
  write('draft',UIDS.host,'','下架');
  write('expired',UIDS.host,'','上架','2020-10-08 08:00');
  write('other-owner',UIDS.other);
  assert.equal((await f.api('/eligibility',{member:'old'})).activeCount,1);
  const hosting=await f.api('/hosting',{member:'old'});
  assert.deepEqual(hosting.official.map(event=>event.id),['draft','expired','series']);
  assert.equal(hosting.official.find(event=>event.id==='series').ongoing,1);
  assert.equal((await f.api('/hosting',{member:'guest'})).official.length,0);

  const event=await f.create();
  assert.throws(()=>write('full'),/hosted_event_active/);
  assert.throws(()=>f.sql.prepare("UPDATE activities SET status='上架' WHERE activity_id='draft'").run(),/hosted_event_active/);
  f.sql.prepare("UPDATE activities SET end_time=? WHERE activity_id='series'").run(end);
  const quota=await f.api('/eligibility');
  assert.deepEqual([quota.limit,quota.activeCount,quota.canHost],[2,2,false]);
  assert.equal((await f.api('/events',{data:f.input()})).code,'hosted_event_active');

  await f.api('/'+event.id+'/cancel-event',{data:{requestKey:crypto.randomUUID(),revision:0}});
  f.sql.prepare("UPDATE activities SET status='上架' WHERE activity_id='draft'").run();
  assert.equal((await f.api('/eligibility')).activeCount,2);
  f.sql.prepare("UPDATE activities SET status='下架' WHERE activity_id='series'").run();
  assert.equal((await f.api('/eligibility')).activeCount,1);
  await f.create();
  assert.equal((await f.api('/eligibility')).activeCount,2);
  assert.throws(()=>write('denied',UIDS.guest),/hosted_event_active/);
  for(const id of ['admin1','admin2','admin3'])write(id,UIDS.other);
  assert.equal((await f.api('/eligibility',{member:'other'})).canHost,true);
});

test('ended hosting roster remains readable only to its canonical owner, including checked-in and cancelled history',async t=>{
  const f=fixture(t),e=await f.create();await f.api('/'+e.id+'/register',{member:'guest',data:{}});await f.api('/'+e.id+'/register',{member:'other',data:{}});
  await f.api('/'+e.id+'/cancel',{member:'other',data:{}});
  f.sql.prepare("UPDATE member_event_registrations SET checked_in_at='2020-10-08T06:30:00.000Z' WHERE member_id='guest'").run();
  f.sql.prepare("UPDATE member_hosted_events SET starts_at='2020-10-08T06:00:00.000Z',ends_at='2020-10-08T08:00:00.000Z',registration_closes_at='2020-10-08T06:00:00.000Z' WHERE id=?").run(e.id);
  const result=await f.api('/'+e.id+'/registrations');assert.equal(result.httpStatus,200);assert.equal(result.event.registrationCount,1);assert.equal(result.event.checkedInCount,1);assert.equal(result.event.cancelledCount,1);assert.equal(result.registrations.length,2);
  for(const member of ['guest','other'])assert.equal((await f.api('/'+e.id+'/registrations',{member})).httpStatus,403);
  assert.equal((await f.api('/'+e.id+'/registrations',{member:'old'})).httpStatus,200);
  assert.equal((await f.api('/'+e.id+'/registrations',{member:null})).httpStatus,401);
});

test('category create/update stays on the same event and keeps registrations, tickets, media and owner',async t=>{
  const f=fixture(t),data={...f.input(),category:'合作商業交流',coverUrl:'https://example.com/dm.jpg'},e=await f.create(data);
  await f.api('/'+e.id+'/register',{member:'guest',data:{}});await f.api('/'+e.id+'/ticket',{member:'guest',data:{}});
  const before=f.sql.prepare('SELECT * FROM member_hosted_events WHERE id=?').get(e.id),registrations=f.sql.prepare('SELECT * FROM member_event_registrations').all();
  const update={...data,category:' 課程 ',revision:e.revision,requestKey:crypto.randomUUID()};
  const saved=await f.api('/'+e.id+'/update',{data:update});assert.equal(saved.success,true);assert.equal(saved.event.category,'課程');assert.equal(saved.event.id,e.id);
  const after=f.sql.prepare('SELECT * FROM member_hosted_events WHERE id=?').get(e.id);
  for(const name of Object.keys(before))if(!['category','revision','last_key','updated_at'].includes(name))assert.equal(after[name],before[name],name);
  assert.deepEqual(f.sql.prepare('SELECT * FROM member_event_registrations').all(),registrations);
  assert.equal((await f.api('/'+e.id+'/update',{data:update})).event.revision,1);
  const overview=await f.api('/overview',{member:'guest'});assert.equal(overview.sessions[0].category,'課程');assert.equal(overview.my[0].category,'課程');assert.equal((await f.api('/overview')).hosting[0].category,'課程');
  assert.equal((await f.api('/'+e.id+'/update',{member:'guest',data:{...update,revision:1,requestKey:crypto.randomUUID()}})).httpStatus,403);
  assert.equal((await f.api('/'+e.id+'/update',{data:{...update,requestKey:crypto.randomUUID()}})).code,'STALE_EVENT');
});

test('category default is backward compatible; old edit clients preserve a saved custom category',async t=>{
  const f=fixture(t),data=f.input(),e=await f.create(data);assert.equal(e.category,'活動');
  await f.api('/'+e.id+'/update',{data:{...data,category:'自訂交流',revision:0,requestKey:crypto.randomUUID()}});
  const saved=await f.api('/'+e.id+'/update',{data:{...data,title:'舊版更新名稱',revision:1,requestKey:crypto.randomUUID()}});
  assert.equal(saved.event.category,'自訂交流');assert.equal(saved.event.title,'舊版更新名稱');
});

test('invalid categories are rejected without writing an event or changing an existing one',async t=>{
  const f=fixture(t);for(const category of ['', '  ',null,2,{},[], '字'.repeat(41)]){
    assert.equal((await f.api('/events',{data:{...f.input(),category}})).code,'INVALID_INPUT');
    assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM member_hosted_events').get().n,0);
  }
  const data=f.input(),e=await f.create(data),before=f.sql.prepare('SELECT * FROM member_hosted_events').get();
  assert.equal((await f.api('/'+e.id+'/update',{data:{...data,category:' ',revision:0,requestKey:crypto.randomUUID()}})).code,'INVALID_INPUT');
  assert.deepEqual(f.sql.prepare('SELECT * FROM member_hosted_events').get(),before);
});

test('category migration preserves legacy ended event rows and does not trigger prohibited updates',t=>{
  const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());sql.exec("CREATE TABLE users(row_id TEXT PRIMARY KEY);INSERT INTO users VALUES('owner');");
  sql.exec(readFileSync(new URL('../migrations/0055_member_hosted_events.sql',import.meta.url),'utf8'));
  sql.prepare("INSERT INTO member_hosted_events(id,owner_id,create_key,title,description,location,starts_at,ends_at,registration_closes_at,created_at,updated_at) VALUES('legacy','owner','key','舊活動','說明','地點','2020-01-01T00:00:00Z','2020-01-01T01:00:00Z','2020-01-01T00:00:00Z','2020-01-01','2020-01-01')").run();
  const before=sql.prepare('SELECT * FROM member_hosted_events').get();sql.exec(readFileSync(new URL('../migrations/0057_member_event_category.sql',import.meta.url),'utf8'));
  assert.deepEqual({...sql.prepare('SELECT * FROM member_hosted_events').get()},{...before,category:'活動'});
  assert.throws(()=>sql.prepare("UPDATE member_hosted_events SET category='課程' WHERE id='legacy'").run(),/hosted_event_closed/);
});
test('registered canonical LINE identity only, no card gating, points or official/private agenda writes',async t=>{
  const f=fixture(t);assert.equal((await f.api('/overview',{member:''})).httpStatus,401);assert.equal((await f.api('/overview',{member:'invalid'})).httpStatus,401);
  const input=f.input();assert.equal((await f.api('/events',{data:{...input,ownerId:'other'}})).httpStatus,400);const e=await f.create(input);
  assert.equal((await f.api('/overview',{member:'old'})).hosting[0].id,e.id);assert.equal((await f.api('/overview',{member:'guest'})).sessions[0].isOwner,false);
  assert.equal((await f.api('/'+e.id+'/registrations',{member:'other'})).httpStatus,403);
  for(const table of ['points_ledger','activities','personal_tasks'])assert.equal(f.sql.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n,0);
  assert.ok(f.writes.every(q=>/member_(hosted_events|event_registrations)/.test(q)));f.setAuth(500);assert.equal((await f.api('/overview')).httpStatus,503);
  f.sql.exec(`INSERT INTO user_identity_links VALUES('${UIDS.host}','${UIDS.guest}','active')`);assert.equal((await f.api('/overview')).httpStatus,503); // auth is currently unavailable
  f.setAuth(200);assert.equal((await f.api('/overview')).httpStatus,409);
});

test('start-only events close at Taipei midnight, retain the unspecified flag and can later be given an end',async t=>{
  const f=fixture(t);
  const data={...f.input(),startsAt:'2099-12-16T11:00:00.000Z',endsAt:'',registrationClosesAt:''};
  const late=await f.api('/events',{data:{...data,registrationClosesAt:'2099-12-16T16:01:00.000Z'}});
  assert.equal(late.code,'INVALID_DATE');
  const event=await f.create(data);
  assert.equal(event.endsAt,'2099-12-16T16:00:00.000Z');
  assert.equal(event.endTimeUnspecified,true);
  assert.equal(event.registrationClosesAt,data.startsAt);
  assert.equal((await f.create(data)).id,event.id);
  assert.equal((await f.api('/overview',{member:'guest'})).sessions[0].endTimeUnspecified,true);
  const result=await f.api('/'+event.id+'/update',{data:{...data,endsAt:'2099-12-17T00:30:00.000Z',revision:0,requestKey:crypto.randomUUID()}});
  assert.equal(result.success,true);
  assert.equal(result.event.endsAt,'2099-12-17T00:30:00.000Z');
  assert.equal(result.event.endTimeUnspecified,undefined);
});
test('merchant create retries are idempotent and cancelled events cannot reopen',async t=>{
  const f=fixture(t),data=f.input(),e=await f.create(data);assert.equal((await f.create(data)).id,e.id);
  await f.create();
  assert.equal((await f.api('/events',{data:f.input()})).code,'hosted_event_active');assert.equal((await f.api('/eligibility')).canHost,false);
  await f.api('/'+e.id+'/cancel-event',{data:{requestKey:crypto.randomUUID(),revision:0}});assert.equal((await f.api('/eligibility')).canHost,true);await f.create();
  assert.throws(()=>f.sql.prepare("UPDATE member_hosted_events SET status='active' WHERE id=?").run(e.id),/hosted_event_closed/);
});
test('ordinary members are blocked from hosting but can view and register',async t=>{
  const f=fixture(t), e=await f.create();
  const quota=await f.api('/eligibility',{member:'guest'});
  assert.deepEqual([quota.limit,quota.activeCount,quota.canHost],[0,0,false]);
  for(const [path,data] of [['/events',f.input()],['/dm-draft',{}]]){
    const denied=await f.api(path,{member:'guest',data});
    assert.deepEqual([denied.httpStatus,denied.code],[403,'HOSTING_NOT_ALLOWED']);
  }
  assert.throws(()=>f.sql.prepare(`INSERT INTO member_hosted_events
    (id,owner_id,create_key,title,description,location,starts_at,ends_at,registration_closes_at,capacity,fee_text,created_at,updated_at)
    SELECT ?,'guest',?,title,description,location,starts_at,ends_at,registration_closes_at,capacity,fee_text,created_at,updated_at
    FROM member_hosted_events WHERE id=?`).run(crypto.randomUUID(),crypto.randomUUID(),e.id),/hosted_event_active/);
  assert.equal((await f.api('/overview',{member:'guest'})).hostingAllowed,false);
  assert.equal((await f.api('/overview')).hostingAllowed,true);
  assert.equal((await f.api('/'+e.id,{member:'guest'})).event.id,e.id);
  assert.equal((await f.api('/'+e.id+'/register',{member:'guest',data:{}})).success,true);
});
test('full merchants have two unfinished slots, admin is unlimited and releases are atomic',async t=>{
  const f=fixture(t);
  f.sql.prepare("UPDATE users SET role='店長' WHERE row_id='host'").run();
  const requests=Array.from({length:3},()=>f.input());
  const results=await Promise.all(requests.map((data,i)=>f.api('/events',{member:i===2?'old':'host',data})));
  assert.equal(results.filter(x=>x.success).length,2);
  assert.equal(results.filter(x=>x.code==='hosted_event_active').length,1);
  const full=await f.api('/eligibility',{member:'old'});
  assert.deepEqual([full.limit,full.activeCount,full.canHost],[2,2,false]);
  const existing=results.findIndex(x=>x.success),saved=results[existing].event;
  assert.equal((await f.create(requests[existing])).id,saved.id);
  assert.equal((await f.api('/'+saved.id+'/update',{data:{...requests[existing],requestKey:crypto.randomUUID(),title:'調整現有活動',revision:0}})).success,true);
  assert.equal((await f.api('/'+saved.id+'/cancel-event',{data:{requestKey:crypto.randomUUID(),revision:1}})).success,true);
  assert.equal((await f.api('/eligibility')).activeCount,1);
  await f.create();
  const unlimited=await Promise.all(Array.from({length:4},()=>f.api('/events',{member:'other',data:f.input()})));
  assert.equal(unlimited.filter(x=>x.success).length,4);
  const admin=await f.api('/eligibility',{member:'other'});
  assert.deepEqual([admin.limit,admin.activeCount,admin.canHost],[null,4,true]);
});
test('strict fields, capacity, invalid dates, future deadline and safe cover validation',async t=>{
  const f=fixture(t);for(const bad of [{title:''},{description:''},{location:''},{capacity:-1},{capacity:1.5},{capacity:10001},{capacity:'2'},{startsAt:'2026-02-31T06:00:00.000Z'},{endsAt:'2020-01-01T00:00:00.000Z'},{registrationClosesAt:'2100-01-01T00:00:00.000Z'},{coverUrl:'javascript:alert(1)'},{coverUrl:'https://user:secret@example.com/a'}])assert.equal((await f.api('/events',{data:{...f.input(),...bad}})).httpStatus,400,JSON.stringify(bad));
  assert.equal((await f.api('/events',{data:{...f.input(),registrationClosesAt:'2020-01-01T00:00:00.000Z'}})).code,'PAST_EVENT');
  assert.equal((await f.api('/events',{data:{...f.input(),description:'字'.repeat(20000)}})).httpStatus,413);
  f.setBadWrite(true);assert.equal((await f.api('/events',{data:f.input()})).httpStatus,503);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM member_hosted_events').get().n,0);
});
test('capacity last seat, cancellation/rejoin and duplicate registered retries',async t=>{
  const f=fixture(t),e=await f.create({...f.input(),capacity:1});const r=await Promise.all([f.api('/'+e.id+'/register',{member:'guest',data:{}}),f.api('/'+e.id+'/register',{member:'other',data:{}})]);assert.equal(r.filter(x=>x.success).length,1);assert.equal(r.filter(x=>x.code==='hosted_event_full').length,1);
  const winner=r[0].success?'guest':'other',loser=winner==='guest'?'other':'guest';assert.equal((await f.api('/'+e.id+'/register',{member:winner,data:{}})).duplicate,true);
  assert.equal((await f.api('/'+e.id+'/cancel',{member:winner,data:{}})).success,true);assert.equal((await f.api('/'+e.id+'/register',{member:loser,data:{}})).success,true);assert.equal((await f.api('/'+e.id+'/register',{member:winner,data:{}})).code,'hosted_event_full');
  const current=(await f.api('/'+e.id)).event;assert.equal(current.registrationCount,1);assert.equal(current.cancelledCount,1);
});
test('deadline/cancellation/ending checked at write, updates owned and revision guarded',async t=>{
  const f=fixture(t),data=f.input(),e=await f.create(data);await f.api('/'+e.id+'/register',{member:'guest',data:{}});await f.api('/'+e.id+'/register',{member:'other',data:{}});
  assert.equal((await f.api('/'+e.id+'/update',{data:{...data,requestKey:crypto.randomUUID(),revision:0,capacity:1}})).code,'hosted_capacity_too_small');
  assert.equal((await f.api('/'+e.id+'/update',{member:'guest',data:{...data,revision:0}})).httpStatus,403);
  const update={...data,title:'更新標題',revision:0,requestKey:crypto.randomUUID()};assert.equal((await f.api('/'+e.id+'/update',{data:update})).event.revision,1);assert.equal((await f.api('/'+e.id+'/update',{data:update})).event.revision,1);
  assert.equal((await f.api('/'+e.id+'/update',{data:{...update,requestKey:crypto.randomUUID()}})).code,'STALE_EVENT');
  f.sql.prepare("UPDATE member_hosted_events SET registration_closes_at='2020-01-01T00:00:00.000Z' WHERE id=?").run(e.id);await f.api('/'+e.id+'/cancel',{member:'guest',data:{}});assert.equal((await f.api('/'+e.id+'/register',{member:'guest',data:{}})).code,'hosted_registration_closed');
  await f.api('/'+e.id+'/cancel-event',{data:{requestKey:crypto.randomUUID(),revision:1}});assert.equal((await f.api('/'+e.id+'/register',{data:{}})).code,'hosted_registration_closed');
});
test('random hashed rotating tickets, owner-only one-time redemption and expired/wrong/cancelled denial',async t=>{
  const f=fixture(t),e=await f.create(ongoing(f));await f.api('/'+e.id+'/register',{member:'guest',data:{}});
  const first=await f.api('/'+e.id+'/ticket',{member:'guest',data:{}}),second=await f.api('/'+e.id+'/ticket',{member:'guest',data:{}});assert.notEqual(first.ticket,second.ticket);
  assert.ok(Date.parse(second.expiresAt)-Date.now()>295000);const stored=f.sql.prepare('SELECT * FROM member_event_registrations').get();assert.match(stored.ticket_hash,/^[a-f0-9]{64}$/);assert.notEqual(stored.ticket_hash,second.ticket.split(':')[2]);
  assert.equal((await f.api('/'+e.id+'/redeem',{data:{ticket:first.ticket}})).httpStatus,409);assert.equal((await f.api('/'+e.id+'/redeem',{member:'other',data:{ticket:second.ticket}})).httpStatus,403);
  f.sql.exec("UPDATE member_event_registrations SET ticket_expires_at='2020-01-01T00:00:00.000Z'");assert.equal((await f.api('/'+e.id+'/redeem',{data:{ticket:second.ticket}})).httpStatus,409);
  const current=await f.api('/'+e.id+'/ticket',{member:'guest',data:{}});assert.equal((await f.api('/'+e.id+'/redeem',{data:{ticket:current.ticket}})).duplicate,false);assert.equal((await f.api('/'+e.id+'/redeem',{data:{ticket:current.ticket}})).duplicate,true);
  assert.equal((await f.api('/'+e.id+'/cancel',{member:'guest',data:{}})).httpStatus,409);assert.equal((await f.api('/'+e.id+'/ticket',{member:'guest',data:{}})).httpStatus,409);assert.equal((await f.api('/'+e.id)).event.checkedInCount,1);
  const wrong=current.ticket.replace(e.id,crypto.randomUUID());assert.equal((await f.api('/'+e.id+'/redeem',{data:{ticket:wrong}})).code,'WRONG_TICKET');
});
test('before start cannot redeem, cancelled registration or event invalidates valid ticket',async t=>{
  const f=fixture(t),e=await f.create();await f.api('/'+e.id+'/register',{member:'guest',data:{}});const ticket=(await f.api('/'+e.id+'/ticket',{member:'guest',data:{}})).ticket;
  assert.equal((await f.api('/'+e.id+'/redeem',{data:{ticket}})).httpStatus,409);await f.api('/'+e.id+'/cancel',{member:'guest',data:{}});assert.equal((await f.api('/'+e.id+'/redeem',{data:{ticket}})).httpStatus,409);await f.api('/'+e.id+'/register',{member:'guest',data:{}});const renewed=(await f.api('/'+e.id+'/ticket',{member:'guest',data:{}})).ticket;
  await f.api('/'+e.id+'/cancel-event',{data:{requestKey:crypto.randomUUID(),revision:0}});assert.equal((await f.api('/'+e.id+'/redeem',{data:{ticket:renewed}})).httpStatus,409);
});
test('roster latest first, own pagination, public summaries never expose UID/phone/email/ticket hashes',async t=>{
  const f=fixture(t),e=await f.create();await f.api('/'+e.id+'/register',{member:'guest',data:{}});await f.api('/'+e.id+'/register',{member:'other',data:{}});f.sql.prepare("UPDATE member_event_registrations SET registered_at='2026-10-06 13:00:00' WHERE member_id='guest'").run();f.sql.prepare("UPDATE member_event_registrations SET registered_at='2026-10-06 14:00:00' WHERE member_id='other'").run();
  const roster=await f.api('/'+e.id+'/registrations');assert.equal(roster.registrations[0].displayName,'其他主辦');assert.equal(roster.nextOffset,null);assert.equal((await f.api('/'+e.id+'/registrations?offset=-1')).httpStatus,400);
  const overview=await f.api('/overview',{member:'guest'});assert.doesNotMatch(JSON.stringify(overview),/owner_id|member_id|ticket_hash|phone|email|U[a-f0-9]{32}/);assert.equal(overview.my.length,1);
});
test('route isolation, CORS and kill switch, no runtime schema creation',async t=>{
  const f=fixture(t);assert.equal(await handleMemberEvents(new Request('https://point.test/v1/ai-advance/dashboard'),f.env),null);assert.equal((await f.api('/overview',{method:'OPTIONS',member:''})).httpStatus,204);assert.equal((await f.api('/overview',{method:'DELETE'})).httpStatus,405);
  f.env.MEMBER_EVENTS_DISABLED='1';assert.equal((await f.api('/overview')).httpStatus,503);
  const code=readFileSync(new URL('../worker/member-hosted-events.mjs',import.meta.url),'utf8');assert.doesNotMatch(code,/CREATE TABLE|Math\.random|gift_money|message\/push|OPENAI_API_KEY/);
});
