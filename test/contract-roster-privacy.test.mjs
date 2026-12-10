import test from 'node:test';
import assert from 'node:assert/strict';
import {organizationFixture,ADMIN,REWARD,OTHER} from './fixtures/contract-organization.mjs';
test('手繪名冊按本人隔離，未核對的分支僅列指定成員，契約優先，不產生業績',async t=>{
 const f=await organizationFixture(t);
 const put=(key,parent,alias='')=>f.sql.prepare('INSERT INTO partner_org_roster VALUES(?,?,?,?,?)').run(REWARD,key,parent,alias,'fixture');
 put(OTHER,REWARD);put('alias:one',OTHER,'待核稱呼');put('alias:two','','方向待核');
 f.sql.prepare('INSERT INTO partner_contract_enrollments VALUES(?,?)').run(ADMIN,OTHER);
 const self=async()=>(await f.call('partner','/organization',undefined,'reward')).organization;
 put('alias:sponsor','@upline','指定上線');
 let chart=await self();assert.equal(chart.reportedUpline,'指定上線');assert.deepEqual(chart.unplaced,['方向待核']);
 let branch=chart.root.children[0];assert.equal(branch.status,'reported');assert.equal(branch.credited,false);
 assert.deepEqual(branch.children.map(x=>x.name),['待核稱呼']);
 const outsider=(await f.call('partner','/organization')).organization;assert.equal(outsider.reportedUpline,null);assert.deepEqual(outsider.unplaced,[]);assert.doesNotMatch(JSON.stringify(outsider),/待核稱呼/);
 put(ADMIN,OTHER);chart=await self();branch=chart.root.children[0];assert.equal(branch.children.find(x=>x.name==='管理員').status,'verified');
 f.sql.prepare('INSERT INTO partner_contract_enrollments VALUES(?,?)').run(OTHER,ADMIN);assert.deepEqual((await self()).root.children,[]);
 f.sql.prepare('INSERT INTO partner_contract_enrollments VALUES(?,?)').run(REWARD,OTHER);assert.equal((await self()).reportedUpline,null);
});

async function confirmedBranch(t) {
 const f=await organizationFixture(t);
 const rootNumber='20261001001',sponsorNumber='20261001002';
 const [sponsor,first,second,applicant,pending,third]='def012'.split('').map(c=>'U'+c.repeat(32));
 const number=f.sql.prepare('UPDATE users SET member_number=? WHERE line_id=?');
 number.run('20260514001',REWARD);
 number.run(rootNumber,OTHER);
 const member=f.sql.prepare("INSERT INTO users(row_id,line_id,name,member_number,referrer_id,role) VALUES(?,?,?,?,?,'user')");
 member.run(sponsor,sponsor,'第一代會員',sponsorNumber,OTHER);
 member.run(first,first,'名冊甲','20261001003',sponsor);
 member.run(second,second,'名冊乙','20261001004',sponsor);
 member.run(applicant,applicant,'核准申請人','20261001005',sponsor);
 member.run(pending,pending,'待核會員','20261001006',sponsor);
 member.run(third,third,'第三代會員','20261001007',first);
 const confirmed='合成；名冊推薦關係已確認：2026-12-03；';
 const roster=f.sql.prepare('INSERT INTO partner_org_roster VALUES(?,?,?,?,?)');
 roster.run(OTHER,sponsor,OTHER,'',confirmed);
 roster.run(sponsor,first,sponsor,'',confirmed);
 roster.run(sponsor,second,sponsor,'',confirmed);
 roster.run(sponsor,pending,sponsor,'','待核');
 roster.run(sponsor,'alias:only',sponsor,'未綁定別名',confirmed);
 const fee=f.sql.prepare("INSERT INTO orders(order_id,buyer_id,order_type,payment_status,gross_amount,recruiter_id) VALUES(?,?,'tenant_annual_fee','paid',6300,?)");
 for(const [i,uid] of [first,second,applicant].entries()) fee.run('annual-'+i,uid,sponsor);
 f.sql.prepare('INSERT INTO full_applications VALUES(?,?,?,?,?,?,?,?)').run('approved',applicant,'合成','合成',
  JSON.stringify({form_kind:'full',fields:{assisted_partner:sponsorNumber}}),'{}','0','2026-11-08');
 f.sql.prepare('INSERT INTO full_application_reviews VALUES(?,?,?,?,?)').run('approved',ADMIN,'accepted','','2026-11-09');
 const read=async(token,depth=2)=>{
  const path=token==='admin'?'/admin/organization?target='+OTHER:token==='reward'?'/organization?memberNumber='+rootNumber:'/organization?view=referral';
  const result=await f.call('partner',path+'&depth='+depth,undefined,token);
  assert.equal(result.http,200);
  assert.equal(result.organization.root.number,rootNumber);
  return result.organization;
 };
 return {sql:f.sql,read,sponsor,first,second,third};
}

test('後台與指定查閱員從上線展開已確認分支，保留名冊及付費申請的實際推薦人',async t=>{
 const {sql,read,first,third}=await confirmedBranch(t);
 sql.prepare('INSERT INTO partner_contract_enrollments VALUES(?,?)').run(third,first);
 const before=sql.prepare('SELECT total_changes() AS n').get().n;
 for(const token of ['admin','reward']){
  const chart=await read(token);
  const branch=chart.root.children[0];
  assert.equal(branch.status,'roster_confirmed');
  assert.equal(branch.hasChildren,true);
  assert.deepEqual(branch.children.map(n=>n.name).sort(),['名冊甲','名冊乙','核准申請人'].sort());
  assert.equal(chart.paymentCounts.paid,3);
  for(const node of branch.children){
   assert.equal(node.status,'roster_confirmed');
   assert.equal(node.originalReferrer,branch.name);
   assert.equal(node.paymentStatus,'paid');
   assert.equal(node.credited,false);
   assert.deepEqual(node.children,[]);
  }
  assert.doesNotMatch(JSON.stringify(chart),/待核會員|未綁定別名|第三代會員|PRIVATE_PHONE|U[0-9a-f]{32}/);
  const deeper=await read(token,3);
  const firstMember=deeper.root.children[0].children.find(n=>n.name==='名冊甲');
  assert.deepEqual(firstMember.children.map(n=>n.name),['第三代會員']);
 }
 assert.equal(sql.prepare('SELECT total_changes() AS n').get().n,before);
});

test('一般會員不可跨名冊，未核對的分支也不向有查閱權的人展開其他名冊',async t=>{
 const {sql,read,sponsor}=await confirmedBranch(t);
 const check=async token=>{
  const chart=await read(token);
  const branch=chart.root.children[0];
  assert.equal(branch.hasChildren,false);
  assert.deepEqual(branch.children,[]);
  assert.equal(chart.paymentCounts.paid,0);
  assert.doesNotMatch(JSON.stringify(chart),/名冊甲|名冊乙|核准申請人|待核會員|未綁定別名/);
 };
 await check('user');
 sql.prepare("UPDATE partner_org_roster SET source_ref='待核' WHERE root_uid=? AND node_key=?").run(OTHER,sponsor);
 await check('admin');
 await check('reward');
});

test('跨圖不沿衝突的契約推薦或不一致的實收推薦人展開',async t=>{
 const {sql,read,second}=await confirmedBranch(t);
 sql.prepare('INSERT INTO partner_contract_enrollments VALUES(?,?)').run(second,ADMIN);
 sql.prepare("UPDATE orders SET recruiter_id=? WHERE order_id='annual-2'").run(ADMIN);
 const chart=await read('admin');
 assert.deepEqual(chart.root.children[0].children.map(n=>n.name),['名冊甲']);
 assert.equal(chart.paymentCounts.paid,1);
});

test('起點的已核准付費直推不因其他名冊重複出現在第二代',async t=>{
 const {sql,read,first}=await confirmedBranch(t);
 sql.prepare('UPDATE users SET referrer_id=? WHERE line_id=?').run(OTHER,first);
 sql.prepare("UPDATE orders SET recruiter_id=? WHERE order_id='annual-0'").run(OTHER);
 sql.prepare('INSERT INTO full_applications VALUES(?,?,?,?,?,?,?,?)').run('root-app',first,'合成','合成',
  JSON.stringify({form_kind:'full',fields:{assisted_partner:'20261001001'}}),'{}','0','2026-11-08');
 sql.prepare('INSERT INTO full_application_reviews VALUES(?,?,?,?,?)').run('root-app',ADMIN,'accepted','','2026-11-09');
 const chart=await read('admin');
 assert.deepEqual(chart.root.children.map(n=>n.name),['第一代會員','名冊甲']);
 assert.deepEqual(chart.root.children[0].children.map(n=>n.name),['名冊乙','核准申請人']);
 assert.equal(chart.paymentCounts.paid,3);
});
