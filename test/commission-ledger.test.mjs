import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {rewardFixture,ADMIN,REWARD,OTHER,mapper} from './fixtures/reward-unit-directory.mjs';
import {readCommissionLedger} from '../worker/commission-ledger.mjs';
import {handlePartnerContracts} from '../worker/partner-bonus-v2.mjs';

function fixture(t){
 const f=rewardFixture();t.after(()=>f.sql.close());
 f.sql.exec("ALTER TABLE users ADD COLUMN member_number TEXT DEFAULT ''");
 const schema=readFileSync(new URL('../migrations/0001_core_schema.sql',import.meta.url),'utf8');
 for(const name of ['orders','bonus_transactions'])f.sql.exec(schema.match(new RegExp('CREATE TABLE IF NOT EXISTS '+name+' \\([\\s\\S]*?\\);'))[0]);
 for(const name of ['0070_partner_bonus_v2','0075_partner_settlement_11510','0077_hand_sign_contracts','0087_partner_performance_date_candidates'])f.sql.exec(readFileSync(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8'));
 f.sql.prepare("UPDATE users SET member_number=?,name=? WHERE line_id=?").run('20261026002','管理員',ADMIN);
 f.sql.prepare("UPDATE users SET member_number=?,name=? WHERE line_id=?").run('20261026003','經銷商乙',REWARD);
 f.sql.prepare("UPDATE users SET name=? WHERE line_id=?").run('買家丙',OTHER);
 const order=f.sql.prepare("INSERT INTO orders(order_id,buyer_id,buyer_name,order_type,payment_status,paid_at,gross_amount,created_at) VALUES(?,?,?,'tenant_annual_fee','paid',?,6300,?)");
 order.run('order-1',OTHER,'買家丙','2026-10-05T00:00:00Z','2026-10-01T00:00:00Z');
 order.run('order-2',OTHER,'買家丙','2026-11-02T00:00:00Z','2026-11-01T00:00:00Z');
 f.sql.prepare("INSERT INTO partner_bonus_deal_confirmations VALUES('order-1',?,?,'tenant_annual_fee','proof','','2026-10-06T00:00:00Z',?,1,?,'{}',?,'{}')").run(ADMIN,OTHER,ADMIN,JSON.stringify({performanceReportingDate:{month:'2026-10'}}),crypto.randomUUID());
 f.sql.prepare("INSERT INTO partner_bonus_deal_confirmations VALUES('order-2',?,?,'tenant_annual_fee','proof','','2026-11-03T00:00:00Z',?,1,?,'{}',?,'{}')").run(ADMIN,OTHER,ADMIN,JSON.stringify({performanceReportingDate:{month:'2026-11'}}),crypto.randomUUID());
 const tx=f.sql.prepare("INSERT INTO bonus_transactions(tx_id,order_id,beneficiary_id,bonus_type,amount,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)");
 tx.run('tx-1','order-1',ADMIN,'direct_full',3000,'review_required','2026-10-06T00:00:00Z','2026-10-06T00:00:00Z');
 tx.run('tx-2','order-2',ADMIN,'direct_full',3000,'payable','2026-11-03T00:00:00Z','2026-11-03T00:00:00Z');
 tx.run('tx-3','order-1',REWARD,'first_two_passup',1500,'frozen','2026-10-06T00:00:00Z','2026-10-06T00:00:00Z');
 tx.run('tx-9','order-1','U'+'z'.repeat(32),'direct_full',500,'review_required','2026-10-06T00:00:00Z','2026-10-06T00:00:00Z');
 // Hand-signed applications: ADMIN accepted with complete bank fields;
 // REWARD has an application but no review yet.
 const bankFields={bank_name:'合成銀行',bank_code:'007',bank_branch:'板橋分行',bank_account_holder:'管理員',bank_account:'12345678901'};
 const appA=crypto.randomUUID(),appR=crypto.randomUUID();
 f.sql.prepare('INSERT INTO full_applications VALUES(?,?,?,?,?,?,?,?)').run(appA,ADMIN,'合成商號','管理員',JSON.stringify({form_kind:'partner',fields:bankFields}),'{}','a'.repeat(64),'2026-09-01T00:00:00Z');
 f.sql.prepare('INSERT INTO full_application_reviews VALUES(?,?,?,?,?)').run(appA,ADMIN,'accepted','ok','2026-09-02T00:00:00Z');
 f.sql.prepare('INSERT INTO full_applications VALUES(?,?,?,?,?,?,?,?)').run(appR,REWARD,'乙商號','經銷商乙',JSON.stringify({form_kind:'partner',fields:bankFields}),'{}','b'.repeat(64),'2026-09-05T00:00:00Z');
 // One confirmed bank payment for ADMIN, via a 2026-10 statement.
 f.sql.prepare("INSERT INTO partner_11510_statements VALUES('s-1',?,'2026-10','2026-11-01T00:00:00Z','2026-11-01T00:00:00Z','fixture','2026-11-05T15:59:59.999Z','2026-11-12T00:00:00Z',0,3000,?)").run(ADMIN,ADMIN);
 f.sql.prepare("INSERT INTO partner_11510_payments VALUES('p-1','s-1','2026-11-05T00:00:00Z','REF-1',3000,'[]','2026-11-05T00:00:00Z',?)").run(ADMIN);
 // ADMIN holds a contract, so historicalRoster is false; REWARD has awards
 // but no contract row, so historicalRoster is true.
 f.sql.prepare(`INSERT INTO partner_contract_enrollments(id,member_uid,policy_version,signed_at,effective_at,expires_at,document_sha256,evidence_ref,sponsor_uid,purchase_status,verified_by,verified_at,request_key,request_json)
  VALUES('contract',?,'cocreator-115.10-v3','2026-09-01T00:00:00Z','2026-09-01T00:00:00Z','2027-11-01T00:00:00Z',?,'proof','','not_purchased',?,'2026-09-01T00:00:00Z',?,'{}')`).run(ADMIN,'c'.repeat(64),ADMIN,crypto.randomUUID());
 f.read=(query='')=>readCommissionLedger(f.db,new URLSearchParams(query));
 f.routed=async(query='')=>{
  const response=await handlePartnerContracts(new Request('https://test/v1/partner-contracts/commission-ledger'+query,{headers:{Authorization:'Bearer admin'}}),f.env,mapper,async()=>Response.json({userId:ADMIN}));
  return {http:response.status,...await response.json()};
 };
 return f;
}
test('summary shows bank data only from the latest accepted application',async t=>{
 const f=fixture(t),result=await f.read('mode=summary');
 assert.equal(result.success,true);assert.equal(result.legacySource,false);assert.equal(result.total,2);assert.equal(result.pageSize,30);
 assert.deepEqual(result.unresolved,{awards:1,payments:0});
 const admin=result.rows.find(r=>r.memberId===ADMIN),reward=result.rows.find(r=>r.memberId===REWARD);
 assert.deepEqual(admin.bank,{name:'合成銀行',code:'007',branch:'板橋分行',holder:'管理員',account:'12345678901'});
 assert.equal(admin.bankStatus,'accepted');assert.equal(admin.bankReview,'accepted');assert.equal(admin.bankSignedAt,'2026-09-01T00:00:00Z');assert.equal(admin.bankApplicationId.length,36);
 assert.equal(admin.applicationName,'管理員');assert.equal(admin.applicationUnit,'合成商號');
 assert.equal(admin.awardCount,2);assert.deepEqual(admin.statusAmounts,{payable:3000,review_required:3000});
 assert.equal(admin.paymentCount,1);assert.equal(admin.paymentAmount,3000);assert.equal(admin.legacyPaymentCount,0);assert.equal(admin.legacyPaymentAmount,0);
 assert.equal(admin.historicalRoster,false);
 assert.equal(reward.bank,null);assert.equal(reward.bankStatus,'pending');assert.equal(reward.bankReview,'pending');assert.equal(reward.bankWarning,'手簽申請待審核');
 assert.equal(reward.awardCount,1);assert.equal(reward.paymentCount,0);assert.equal(reward.historicalRoster,true);
});
test('fallback bank details use their own review and signed application provenance',async t=>{
 const f=fixture(t);
 const full=f.sql.prepare('SELECT id FROM full_applications WHERE owner_uid=?').get(ADMIN);
 f.sql.prepare('UPDATE full_applications SET snapshot_json=? WHERE id=?')
  .run(JSON.stringify({form_kind:'full',fields:{}}),full.id);

 const partnerId=crypto.randomUUID(),signedAt='2026-09-10T00:00:00Z';
 const fields={bank_name:'合成銀行',bank_code:'007',bank_branch:'板橋分行',bank_account_holder:'受益人',bank_account:'12345678901'};
 f.sql.prepare('INSERT INTO partner_applications VALUES(?,?,?,?,?,?,?,?)')
  .run(partnerId,ADMIN,'夥伴商號','受益人',JSON.stringify({form_kind:'partner',fields}),'{}','c'.repeat(64),signedAt);
 const review=f.sql.prepare('INSERT OR REPLACE INTO partner_application_reviews VALUES(?,?,?,?,?)');
 for(const decision of ['pending','rejected','accepted']){
  if(decision!=='pending')review.run(partnerId,ADMIN,decision,'fixture','2026-09-11T00:00:00Z');
  const {rows}=await f.read('mode=summary'),row=rows.find(r=>r.memberId===ADMIN);
  assert.equal(row.bankStatus,decision);
  assert.equal(row.bankReview,decision);
  assert.equal(row.bankApplicationId,partnerId);
  assert.equal(row.bankSignedAt,signedAt);
  assert.equal(row.applicationName,'受益人');
  assert.equal(row.applicationUnit,'夥伴商號');
  assert.deepEqual(row.bank,decision==='accepted'?
   {name:fields.bank_name,code:fields.bank_code,branch:fields.bank_branch,holder:fields.bank_account_holder,account:fields.bank_account}:
   null);
 }
});
test('awards and payments modes page the same derived records',async t=>{
 const f=fixture(t);
 const awards=await f.read('mode=awards&month=2026-10');
 assert.deepEqual(awards.rows.map(r=>r.txId),['tx-3','tx-1']);assert.equal(awards.total,2);
 assert.equal(awards.rows[0].performanceMonth,'2026-10');assert.equal(awards.rows[0].buyerName,'買家丙');
 const payments=await f.read('mode=payments');
 assert.equal(payments.total,1);assert.equal(payments.rows[0].source,'confirmed');assert.equal(payments.rows[0].paymentRef,'REF-1');assert.equal(payments.rows[0].statementId,'s-1');assert.equal(payments.rows[0].amount,3000);
 assert.equal((await f.read('mode=payments&month=2026-10')).total,0);
 assert.equal((await f.read('mode=awards&member='+REWARD)).total,1);
});
test('the partner-contracts route serves the ledger for a store admin',async t=>{
 const f=fixture(t),result=await f.routed('?mode=summary');
 assert.equal(result.http,200,JSON.stringify(result));assert.equal(result.total,2);
});
