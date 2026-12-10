import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {readOrganizationPayments} from '../worker/contract-organization.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {handSignFixture,ADMIN,REWARD,OTHER} from './fixtures/hand-sign-applications.mjs';

async function organizationFixture(t) {
 const f=await handSignFixture(t);
 f.sql.exec(readFileSync(new URL('../migrations/0083_partner_org_roster.sql',import.meta.url),'utf8'));
 f.sql.exec(`ALTER TABLE users ADD COLUMN crm_project_independent_at TEXT;
  CREATE TABLE partner_contract_enrollments(member_uid,sponsor_uid);
  CREATE TABLE partner_bonus_deal_confirmations(buyer_uid,recruiter_uid,order_id,deal_type,confirmed_at);
  CREATE TABLE partner_bonus_order_snapshots(order_id,recruiter_uid);
  CREATE TABLE partner_attribution_events(id,target_uid,manager_uid,effective_at,verified_at);
  CREATE TABLE member_chat_blocks(member_id,blocked_id);
  CREATE TABLE orders(order_id,buyer_id,order_type,payment_status,gross_amount,recruiter_id,placement_parent_id,placement_side,paid_at,created_at);`);
 return f;
}

test('本人及管理員可依審核通過的簽署關係逐代讀取，排除加入來源及未核對訂單', async t=>{
 const f=await organizationFixture(t);
 f.sql.prepare('UPDATE users SET member_number=?,crm_project_independent_at=? WHERE line_id=?').run('20261001001','2026-11-09',REWARD);
 f.sql.prepare('UPDATE users SET member_number=? WHERE line_id=?').run('20261001002',OTHER);
 const scanOnly='U'+'e'.repeat(32);
 f.sql.prepare('INSERT INTO users(row_id,line_id,referrer_id,name,role) VALUES(?,?,?,?,?)').run(scanOnly,scanOnly,REWARD,'僅掃碼','user');
 const add=(id,child,number,decision)=>{
  const signed={attribution_mode:'applicant_performance_v1',fields:{performance_owner_member_number:number}};
  f.sql.prepare('INSERT INTO partner_applications VALUES(?,?,?,?,?,?,?,?)').run(id,child,'合成','合成',JSON.stringify(signed),'{}','0','2026-11-08');
  if(decision)f.sql.prepare('INSERT INTO partner_application_reviews VALUES(?,?,?,?,?)').run(id,ADMIN,decision,'','2026-11-09');
 };
 add('child',OTHER,'20261001001','accepted');
 add('pending',scanOnly,'20261001001');
 add('rejected',scanOnly,'20261001001','rejected');
 f.sql.prepare('INSERT INTO partner_contract_enrollments VALUES(?,?)').run(ADMIN,OTHER);
 const self=()=>f.call('partner','/organization',undefined,'reward');
 const result=await self();assert.equal(result.http,200);const root=result.organization.root;
 assert.equal(root.independent,true);assert.equal(root.children.length,1);
 assert.equal(root.children[0].number,'20261001002');assert.equal(root.children[0].credited,false);assert.equal(root.children[0].children[0].name,'管理員');
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE_PHONE|U[abcde]{32}|僅掃碼/);
 const admin=await f.call('partner','/admin/organization?target='+REWARD,undefined,'admin');assert.deepEqual(admin.organization,result.organization);
 assert.equal((await f.call('partner','/organization?target='+REWARD)).http,400);
 assert.equal((await f.call('partner','/admin/organization?target='+REWARD)).http,403);
 assert.equal((await f.call('partner','/organization',undefined,'invalid')).http,401);
 assert.equal((await f.call('partner','/organization?depth=-3')).http,400);
 f.sql.prepare('INSERT INTO partner_contract_enrollments VALUES(?,?)').run(REWARD,ADMIN);
 assert.equal((await self()).organization.root.children[0].children[0].children.length,0);
 f.sql.prepare('INSERT INTO partner_contract_enrollments VALUES(?,?)').run(OTHER,ADMIN);
 assert.equal((await self()).organization.root.children.length,0);
});

test('the designated viewer can search and open another member chart without admin access', async t => {
 const f=await organizationFixture(t);
 const set=f.sql.prepare('UPDATE users SET member_number=?,name=? WHERE line_id=?');
 set.run('20260514001','合成查閱員',REWARD);
 set.run('20261001002','合成營運人員',OTHER);
 set.run('20261001003','合成會員甲',ADMIN);
 const lookup='/organization/members?q='+encodeURIComponent('營運');
 const otherChart='/organization?memberNumber=20261001002&depth=5';

 const self=await f.call('partner','/organization');
 assert.equal(self.canBrowse,false);
 assert.equal(self.organization.root.number,'20261001002');
 assert.equal((await f.call('partner',lookup)).http,403);
 assert.equal((await f.call('partner',otherChart)).http,403);
 assert.equal((await f.call('partner',lookup,undefined,'invalid')).http,401);
 const read=path=>f.call('partner',path,undefined,'reward');
 assert.equal((await read('/organization')).canBrowse,true);
 assert.deepEqual((await read(lookup)).members,[{name:'合成營運人員',memberNumber:'20261001002'}]);
 assert.deepEqual((await read('/organization/members?q=20261001002')).members,(await read(lookup)).members);
 assert.deepEqual((await read('/organization/members?q=%25')).members,[]);
 assert.equal((await read('/organization/members?q=')).http,400);
 assert.equal((await read('/organization?memberNumber=20261001000')).http,404);
 assert.equal((await read('/organization?memberNumber='+OTHER)).http,400);
 assert.equal((await read(lookup+'&q=20261001002')).http,400);
 assert.equal((await f.call('partner',lookup,{q:'營運'},'reward')).http,405);
 const chart=await read(otherChart);
 assert.equal(chart.http,200);assert.equal(chart.organization.depth,5);
 assert.equal(chart.organization.root.number,'20261001002');
 assert.doesNotMatch(JSON.stringify(chart),new RegExp(OTHER));
 assert.equal((await read('/admin/organization?target='+OTHER)).http,403);

 set.run('20260514001','同編號的舊帳號',OTHER);
 assert.equal((await read(lookup)).http,403);
 f.sql.prepare("INSERT INTO user_identity_links VALUES(?,?,'active')").run(OTHER,REWARD);
 assert.equal((await read('/organization')).canBrowse,true);
 assert.equal((await f.call('partner',lookup)).http,403);
 assert.deepEqual((await read('/organization/members?q=20260514001')).members,[{name:'合成查閱員',memberNumber:'20260514001'}]);
});

test('confirmed roster lines remain visible only in their roster and do not become credited deals', async t => {
 const f=await organizationFixture(t);
 f.sql.prepare('INSERT INTO partner_org_roster VALUES(?,?,?,?,?)').run(REWARD,OTHER,REWARD,'合成','匯入；名冊推薦關係已確認：2026-12-03');
 f.sql.prepare('INSERT INTO partner_bonus_deal_confirmations(buyer_uid,recruiter_uid) VALUES(?,?)').run(OTHER,REWARD);
 const view=()=>f.call('partner','/organization',undefined,'reward');
 const first=(await view()).organization.root.children[0];
 assert.equal(first.status,'roster_confirmed');assert.equal(first.credited,false);
 assert.equal((await f.call('partner','/organization',undefined,'admin')).organization.root.children.length,0);
 f.sql.prepare('INSERT INTO partner_contract_enrollments VALUES(?,?)').run(OTHER,ADMIN);
 assert.equal((await view()).organization.root.children.length,0);
});

test('一致的核准申請、會員推薦及已收款年費單自動顯示第一代成員', async t=>{
 const f=await organizationFixture(t);
 const referrerNumber='20261001001';
 f.sql.prepare('UPDATE users SET member_number=? WHERE line_id=?').run(referrerNumber,REWARD);
 f.sql.prepare('UPDATE users SET member_number=?,referrer_id=? WHERE line_id=?').run('20261001002',REWARD,OTHER);
 const view=async()=>{
  const response=await f.call('partner','/organization',undefined,'reward');
  assert.equal(response.http,200);
  return response.organization.root.children;
 };
 f.sql.prepare('INSERT INTO orders(order_id,buyer_id,order_type,payment_status,gross_amount,recruiter_id) VALUES(?,?,?,?,?,?)').run('annual',OTHER,'tenant_annual_fee','pending_payment',6300,REWARD);
 f.sql.prepare('INSERT INTO full_applications VALUES(?,?,?,?,?,?,?,?)').run('application',OTHER,'合成','合成',
  JSON.stringify({form_kind:'full',fields:{assisted_partner:referrerNumber}}),'{}','0','2026-11-08');
 const setPayment=f.sql.prepare('UPDATE orders SET payment_status=? WHERE order_id=?');
 setPayment.run('paid','annual');
 assert.deepEqual(await view(),[]);
 f.sql.prepare('INSERT INTO full_application_reviews VALUES(?,?,?,?,?)').run('application',ADMIN,'accepted','','2026-11-09');
 setPayment.run('pending_payment','annual');
 assert.deepEqual(await view(),[]);
 setPayment.run('paid','annual');
 const children=await view();
 assert.equal(children.length,1);
 assert.equal(children[0].number,'20261001002');
 assert.equal(children[0].status,'roster_confirmed');
 assert.equal(children[0].credited,false);
 assert.equal(f.sql.prepare('SELECT count(*) AS total FROM partner_org_roster').get().total,0);
 f.sql.prepare('INSERT INTO partner_bonus_deal_confirmations(buyer_uid,recruiter_uid,order_id) VALUES(?,?,?)').run(OTHER,ADMIN,'annual');
 assert.deepEqual(await view(),[]);
 f.sql.prepare('DELETE FROM partner_bonus_deal_confirmations').run();
 f.sql.prepare('INSERT INTO partner_contract_enrollments VALUES(?,?)').run(OTHER,ADMIN);
 assert.deepEqual(await view(),[]);
});

test('組織圖依已核對的推薦帳號及名冊獨立標示呈現', async t=>{
 const f=await organizationFixture(t);
 const alias='U'+'d'.repeat(32), aliasNumber='20200101003';
 const setNumber=f.sql.prepare('UPDATE users SET member_number=? WHERE line_id=?');
 setNumber.run('20200101001',REWARD);
 setNumber.run('20200101002',OTHER);
 setNumber.run('20200101004',ADMIN);
 f.sql.prepare('INSERT INTO users(row_id,line_id,name,member_number,role) VALUES(?,?,?,?,?)').run(alias,alias,'另一帳號',aliasNumber,'user');
 const sign=(id,child,parentNumber)=>{
  const signed={attribution_mode:'applicant_performance_v1',fields:{performance_owner_member_number:parentNumber}};
  f.sql.prepare('INSERT INTO partner_applications VALUES(?,?,?,?,?,?,?,?)').run(id,child,'合成','合成',JSON.stringify(signed),'{}','0','2026-11-08');
  f.sql.prepare('INSERT INTO partner_application_reviews VALUES(?,?,?,?,?)').run(id,ADMIN,'accepted','','2026-11-09');
 };
 sign('direct',REWARD,'20200101004');
 sign('alias',OTHER,aliasNumber);
 const roster=f.sql.prepare('INSERT INTO partner_org_roster VALUES(?,?,?,?,?)');
 roster.run(ADMIN,REWARD,ADMIN,'','名冊；名冊獨立已確認：2026-12-10；');
 roster.run(ADMIN,OTHER,REWARD,'','名冊；名冊推薦帳號已核對：'+aliasNumber+'；');
 f.sql.prepare('INSERT INTO orders(order_id,buyer_id,order_type,payment_status,gross_amount,recruiter_id) VALUES(?,?,?,?,?,?)').run('annual-known',OTHER,'tenant_annual_fee','paid',6300,REWARD);
 const chart=async(token='reward')=>(await f.call('partner','/organization',undefined,token)).organization.root;
 assert.deepEqual((await chart()).children,[]);
 f.sql.prepare('INSERT INTO partner_bonus_deal_confirmations(buyer_uid,recruiter_uid,order_id,deal_type) VALUES(?,?,?,?)').run(OTHER,REWARD,'annual-known','manual_roster_receipt');
 const own=await chart();
 assert.equal(own.rosterIndependent,true);
 assert.equal(own.independent,false);
 assert.deepEqual(own.children.map(child=>child.number),['20200101002']);
 assert.equal(own.children[0].credited,true);
 const team=await chart('admin');
 assert.deepEqual(team.children[0],own);
 f.sql.prepare('INSERT INTO partner_contract_enrollments VALUES(?,?)').run(OTHER,alias);
 assert.deepEqual((await chart()).children,[]);
});

test('名冊獨立後，兩位付費直推轉入上一層，續約、第三人和專案獨立不重複轉入', async t=>{
 const f=await organizationFixture(t);
 const second='U'+'d'.repeat(32), third='U'+'e'.repeat(32);
 const person=f.sql.prepare('INSERT INTO users(row_id,line_id,name,role) VALUES(?,?,?,?)');
 person.run('second-row',second,'會員乙','user');
 person.run('third-row',third,'會員丙','user');
 const refer=f.sql.prepare('INSERT INTO partner_contract_enrollments VALUES(?,?)');
 refer.run(REWARD,ADMIN);
 for(const member of [OTHER,second,third]) refer.run(member,REWARD);
 const fee=f.sql.prepare("INSERT INTO orders VALUES(?,?,?,'paid',6300,?,?,?,?,'')");
 fee.run('first',OTHER,'tenant_annual_fee',REWARD,REWARD,'left','2026-11-20');
 fee.run('duplicate',OTHER,'tenant_annual_fee',REWARD,'','','2026-11-21');
 fee.run('renewed','second-row','tenant_renewal_fee',REWARD,'','','2026-11-22');
 const read=async(view='placement',token='admin')=>{
   const response=await f.call('partner','/organization?depth=3&view='+view,undefined,token);
   assert.equal(response.http,200);
   return response.organization;
 };
 const roster=f.sql.prepare('INSERT INTO partner_org_roster VALUES(?,?,?,?,?)');
 roster.run(ADMIN,REWARD,ADMIN,'','名冊；名冊獨立已確認：2026-12-10；');
 assert.equal((await read()).root.children.length,0);
 fee.run('second','second-row','tenant_annual_fee',REWARD,'','','2026-12-09');
 fee.run('third',third,'tenant_annual_fee',REWARD,'','','2026-12-10T05:00:00Z');
 const before=f.sql.prepare('SELECT total_changes() AS total').get().total;
 const chart=await read();
 assert.equal(chart.paymentCounts.paid,2);
 assert.deepEqual(chart.root.children.map(n=>n.name).sort(),['一般會員','會員乙'].sort());
 const direct=await read('referral');
 const sponsor=direct.root.children[0];
 assert.equal(sponsor.transferredCount,2);
 assert.equal(sponsor.children.length,3);
 assert.equal(sponsor.children.find(n=>n.name==='會員丙').placementTransferred,false);
 for(const n of chart.root.children) {
   assert.equal(n.placementTransferred,true);
   assert.equal(n.placementParent,chart.root.name);
   assert.equal(n.originalReferrer,sponsor.name);
   assert.equal(n.currentManager,'');
   assert.equal(n.placementSide,'');
   assert.equal(n.credited,false);
 }
 const own=(await read('placement','reward')).root;
 assert.equal(own.transferredCount,2);
 assert.equal(own.hasChildren,false);
 assert.equal(own.children.length,0);
 assert.equal((await read('placement','user')).root.placementParent,chart.root.name);
 assert.equal(f.sql.prepare('SELECT total_changes() AS total').get().total,before);
 assert.doesNotMatch(JSON.stringify(chart),/U[abcde]{32}|PRIVATE_PHONE/);

 // A new explicit assignment takes priority without promoting the third member.
 fee.run('moved',OTHER,'tenant_renewal_fee',REWARD,third,'right','2027-01-02');
 assert.deepEqual((await read()).root.children.map(n=>n.name),['會員乙']);
 f.sql.prepare("UPDATE orders SET payment_status='refunded' WHERE order_id='second'").run();
 f.sql.prepare("UPDATE orders SET paid_at='2026-12-10T16:01:00Z' WHERE order_id='third'").run();
 assert.equal((await read()).root.children.length,0);
 f.sql.prepare("UPDATE orders SET payment_status='paid' WHERE order_id='second'").run();
 f.sql.prepare("UPDATE users SET crm_project_independent_at='2026-01-01' WHERE line_id=?").run(REWARD);
 assert.equal((await read()).root.children.length,0);
 f.sql.prepare('UPDATE users SET crm_project_independent_at=NULL WHERE line_id=?').run(REWARD);
 f.sql.prepare('UPDATE partner_org_roster SET parent_key=? WHERE node_key=?').run(third,REWARD);
 assert.equal((await read()).root.children.length,0);
});

test('安置圖只讀取有效安置，與原推薦和目前管理歸屬各按自己的資料顯示', async t=>{
 const f=await organizationFixture(t);
 const manager='U'+'e'.repeat(32);
 f.sql.prepare('INSERT INTO users(row_id,line_id,name,role) VALUES(?,?,?,?)').run(manager,manager,'合成管理人','user');
 f.sql.prepare('INSERT INTO partner_contract_enrollments VALUES(?,?)').run(OTHER,ADMIN);
 const place=f.sql.prepare('INSERT INTO orders VALUES(?,?,?,?,?,?,?,?,?,?)');
 place.run('first',OTHER,'tenant_annual_fee','paid',6300,ADMIN,ADMIN,'left','2026-01-01','2026-01-01');
 place.run('renewed',OTHER,'tenant_renewal_fee','paid',6300,ADMIN,REWARD,'right','2026-02-01','2026-02-01');
 place.run('reversed',OTHER,'tenant_renewal_fee','refunded',6300,ADMIN,ADMIN,'left','2026-03-01','2026-03-01');
 place.run('blank',manager,'tenant_annual_fee','paid',6300,REWARD,'','','2026-02-01','2026-02-01');
 f.sql.prepare('INSERT INTO partner_bonus_deal_confirmations VALUES(?,?,?,?,?)').run(OTHER,ADMIN,'first','tenant_annual_fee','2026-01-02');
 f.sql.prepare('INSERT INTO partner_bonus_order_snapshots VALUES(?,?)').run('first',ADMIN);
 const assign=f.sql.prepare('INSERT INTO partner_attribution_events VALUES(?,?,?,?,?)');
 assign.run('active',OTHER,manager,'2000-01-02','2000-01-01');
 assign.run('future',OTHER,ADMIN,'2099-01-02','2000-01-01');
 const query=(view,token)=>f.call('partner','/organization?depth=3&view='+view,undefined,token);
 const placed=await query('placement','reward');
 assert.equal(placed.http,200);
 assert.equal(placed.organization.root.children.length,1);
 const node=placed.organization.root.children[0];
 assert.equal(node.name,'一般會員');
 assert.equal(node.placementSide,'right');
 assert.equal(node.originalReferrer,'管理員');
 assert.equal(node.currentManager,'合成管理人');
 assert.equal(node.credited,false);
 assert.doesNotMatch(JSON.stringify(placed),/U[abce]{32}/);
 assert.deepEqual((await query('placement','admin')).organization.root.children,[]);
 const referral=(await query('referral','admin')).organization.root.children[0];
 assert.equal(referral.name,node.name);
 assert.equal(referral.credited,true);
 assert.deepEqual((await query('referral','reward')).organization.root.children,[]);
 assert.equal((await query('invalid','reward')).http,400);
 assert.equal((await f.call('partner','/organization?view=placement&view=referral',undefined,'reward')).http,400);
 assert.equal((await f.call('partner','/admin/organization?view=placement&target='+REWARD,undefined,'reward')).http,403);
 assert.equal((await f.call('partner','/admin/organization?view=placement&target='+REWARD,undefined,'admin')).organization.root.children[0].name,node.name);
});

test('付款統計依有效收款、免收及正式帳號對應去重，圖外直邀另列', async t=>{
 const f=await organizationFixture(t);
 const [old,waived,unpaid,refunded,joined,paidInvite,blocked]='def0123'.split('').map(c=>'U'+c.repeat(32));
 f.sql.prepare('UPDATE users SET member_number=?,referrer_id=? WHERE line_id=?').run('20200101001',REWARD,OTHER);
 const add=f.sql.prepare('INSERT INTO users(row_id,line_id,name,member_number,role,referrer_id) VALUES(?,?,?,?,?,?)');
 for (const [index,uid] of [old,waived,unpaid,refunded,joined,paidInvite,blocked].entries()) {
  add.run(uid,uid,'測試會員 '+index,'2020010200'+(index+1),'user',REWARD);
 }
 f.sql.prepare('INSERT INTO user_identity_links VALUES(?,?,?)').run(old,OTHER,'active');
 f.sql.prepare('INSERT INTO member_chat_blocks VALUES(?,?)').run(blocked,REWARD);
 const link=f.sql.prepare('INSERT INTO partner_contract_enrollments VALUES(?,?)');
 for (const child of [OTHER,old,waived,unpaid,refunded]) link.run(child,REWARD);
 f.sql.prepare('INSERT INTO partner_org_roster VALUES(?,?,?,?,?)').run(REWARD,'alias-only',REWARD,'紙本稱呼','合成來源');
 const order=f.sql.prepare('INSERT INTO orders(order_id,buyer_id,order_type,payment_status,gross_amount) VALUES(?,?,?,?,?)');
 order.run('original',old,'tenant_annual_fee','paid',6300);
 order.run('renewal',old,'tenant_renewal_fee','paid',6300);
 order.run('waived',waived,'tenant_annual_fee','project_waived',0);
 order.run('pending',unpaid,'tenant_annual_fee','pending_payment',6300);
 order.run('refunded',refunded,'tenant_annual_fee','refunded',6300);
 order.run('invite',paidInvite,'tenant_annual_fee','paid',6300);
 order.run('self',REWARD,'tenant_annual_fee','paid',6300);
 const read=view=>f.call('partner','/organization?view='+view,undefined,'reward');
 const result=await read('referral');
 assert.equal(result.http,200);
 const org=result.organization;
 assert.equal(org.root.paymentStatus,'paid');
 assert.deepEqual(org.paymentCounts,{paid:1,unpaid:2,waived:1,unknown:1,directOnly:{paid:1,unpaid:1,waived:0}});
 assert.equal(org.root.children.find(child=>child.number==='20200101001').paymentStatus,'paid');
 assert.equal(org.root.children.find(child=>child.name==='紙本稱呼').paymentStatus,'unknown');
 assert.doesNotMatch(JSON.stringify(result),/buyer_id|gross_amount|U[abcdef0-3]{32}/);
 assert.deepEqual((await read('placement')).organization.paymentCounts,{paid:0,unpaid:0,waived:0,unknown:0,directOnly:{paid:0,unpaid:0,waived:0}});
});



test('兩種舊制組織圖統計圖內會員，同一會員只計一次', async t=>{
 const f=await organizationFixture(t);
 const root='U'+'d'.repeat(32);
 f.sql.prepare('INSERT INTO users(row_id,line_id,member_number,name) VALUES(?,?,?,?)').run('root-row',root,'20261101001','合成起點');
 f.sql.prepare('UPDATE users SET referrer_id=?,member_number=? WHERE line_id=?').run(root,'20261101002',REWARD);
 f.sql.prepare('UPDATE users SET referrer_id=?,member_number=? WHERE line_id=?').run(root,'20261101003',OTHER);
 f.sql.prepare("INSERT INTO orders(order_id,buyer_id,order_type,payment_status,gross_amount,recruiter_id,placement_parent_id) VALUES(?,?,'tenant_annual_fee','paid',6300,?,?)")
  .run('合成收款',REWARD,root,root);
 f.sql.exec('CREATE TABLE bonus_transactions(beneficiary_id,amount,status)');
 const source=readFileSync(new URL('../workerbackup.js',import.meta.url),'utf8').replaceAll('\r\n','\n');
 const start=source.indexOf('  async getOrganizationTree(payload, env) {',source.indexOf('const D1FinanceModule = {'));
 const end=source.indexOf('\n};\n\nconst PaymentModule',start);
 const module=runInNewContext('({'+source.slice(start,end)+'})',{
  readOrganizationPayments,D1ReadModule:{all:(_,sql)=>f.sql.prepare(sql).all()}
 });
 module.hasD1=env=>Boolean(env.ACTMASTER_DB);
 module.text=(value,fallback='')=>String(value??'').trim()||fallback;
 const env={ACTMASTER_DB:{prepare:sql=>({bind:(...params)=>({all:async()=>({results:f.sql.prepare(sql).all(...params)})})})}};
 const read=treeType=>module.getOrganizationTree({memberId:root,treeType,depth:3,authenticatedRole:'admin'},env);

 const sponsor=(await read('sponsor')).data;
 assert.deepEqual(sponsor.paymentCounts,{paid:1,unpaid:1,waived:0,unknown:0,directOnly:{paid:0,unpaid:0,waived:0}});
 assert.equal(sponsor.root.children.filter(n=>n.memberId===REWARD&&n.paymentStatus==='paid').length,2);
 assert.equal(sponsor.root.children.find(n=>n.memberId===OTHER).paymentStatus,'unpaid');
 const placement=(await read('placement')).data;
 assert.equal(placement.paymentCounts.paid,1);
 assert.equal(placement.paymentCounts.unpaid,0);
 assert.equal(placement.root.children[0].paymentStatus,'paid');
 const blocked=await module.getOrganizationTree({memberId:root,authenticatedUserId:OTHER},env);
 assert.equal(blocked.success,false);
});
