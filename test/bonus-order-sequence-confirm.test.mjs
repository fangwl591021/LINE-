import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {rewardFixture,ADMIN,OTHER,mapper} from './fixtures/reward-unit-directory.mjs';
import {handleBonusOrderSequence,handleBonusOrderSequenceConfirm} from '../worker/bonus-order-sequence.mjs';
import {sha256Text} from '../worker/hand-sign-application-definition.mjs';

// Fully verified single-order batch, mirroring the preview fixture in
// test/bonus-order-sequence.test.mjs: independent recruiter ADMIN, one
// paid annual order with a 2026-10 performance month and a verified
// 2026-09-10 to 2027-11-02 service year.
async function fixture(t){
 const f=rewardFixture();t.after(()=>f.sql.close());
 f.sql.exec("ALTER TABLE users ADD COLUMN member_number TEXT DEFAULT ''");
 f.sql.exec("ALTER TABLE users ADD COLUMN referrer_id TEXT DEFAULT ''");
 const schema=readFileSync(new URL('../migrations/0001_core_schema.sql',import.meta.url),'utf8');
 for(const name of ['orders','bonus_transactions'])f.sql.exec(schema.match(new RegExp('CREATE TABLE IF NOT EXISTS '+name+' \\([\\s\\S]*?\\);'))[0]);
 for(const name of ['0070_partner_bonus_v2','0074_partner_policy_11510','0075_partner_settlement_11510','0077_hand_sign_contracts','0079_partner_full_service_evidence','0082_partner_project_qualification','0087_partner_performance_date_candidates','0088_bonus_order_sequence_drafts','0089_bonus_release_control','0107_bonus_order_sequence_confirm_events'])f.sql.exec(readFileSync(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8'));
 f.sql.prepare("INSERT INTO bonus_release_control_events VALUES(1,1,0,?,'fixture','2026-11-14',?,'{}')").run(ADMIN,crypto.randomUUID());
 const appId=crypto.randomUUID(),hash='b'.repeat(64),number='20261026002';
 f.sql.prepare('UPDATE users SET member_number=?,crm_project_independent_at=? WHERE line_id=?').run(number,'2026-09-01T00:00:00.000Z',ADMIN);
 f.sql.prepare("INSERT INTO partner_bonus_v2_status_events VALUES(?,?,'project_approved',?,?)").run('project:'+crypto.randomUUID(),'','2026-09-01T00:00:00.000Z',JSON.stringify({target:ADMIN,waiveFee:false,independent:true,reason:'fixture',actor:ADMIN}));
 f.sql.prepare("INSERT INTO orders(order_id,buyer_id,buyer_name,order_type,payment_status,paid_at,bonus_status,bonus_policy_type,gross_amount,net_amount,tax_amount,tax_rate) VALUES('order-a',?,?,'tenant_annual_fee','paid','2026-09-05T00:00:00.000Z','review_required','cocreator-115.10-v3',6300,6000,300,5)").run(OTHER,'合成甲');
 f.sql.prepare("UPDATE orders SET recruiter_id=? WHERE order_id='order-a'").run(ADMIN);
 f.sql.prepare(`INSERT INTO partner_contract_enrollments(id,member_uid,policy_version,signed_at,effective_at,expires_at,document_sha256,evidence_ref,sponsor_uid,purchase_status,verified_by,verified_at,request_key,request_json)
  VALUES('contract',?,'cocreator-115.10-v3','2026-09-01T00:00:00.000Z','2026-09-01T00:00:00.000Z','2027-11-01T00:00:00.000Z',?,'proof','','not_purchased',?,'2026-09-01T00:00:00.000Z',?,'{}')`).run(ADMIN,hash,ADMIN,crypto.randomUUID());
 f.sql.exec("INSERT INTO partner_contract_11510_terms VALUES('contract','115.10','{}')");
 const signedJson=JSON.stringify({form_kind:'full',signer_uid:OTHER,fields:{performance_owner_member_number:number}}),signedHash=await sha256Text(signedJson);
 f.sql.prepare('INSERT INTO full_applications VALUES(?,?,?,?,?,?,?,?)').run(appId,OTHER,'fixture','fixture',signedJson,'{}',signedHash,'2026-09-02T00:00:00Z');
 f.sql.prepare('INSERT INTO full_application_reviews VALUES(?,?,?,?,?)').run(appId,ADMIN,'accepted','fixture','2026-09-03T00:00:00Z');
 const snap={classificationSource:'signed_order_review',applicationId:appId,verifiedBy:ADMIN,verifiedAt:'2026-09-04T00:00:00.000Z',verifiedMemberNumber:number,documentSha256:signedHash};
 f.sql.prepare('INSERT INTO partner_bonus_order_snapshots VALUES(?,?,?,?,?,?,?)').run('order-a','contract','cocreator-115.10-v3',ADMIN,OTHER,'2026-09-15T00:00:00.000Z',JSON.stringify(snap));
 f.sql.prepare("INSERT INTO partner_bonus_performance_date_events VALUES(?,?,1,'','','month','2026-10','fixture','2026-11-01T00:00:00Z',?,?, '{}')").run(crypto.randomUUID(),'order-a',ADMIN,crypto.randomUUID());
 f.sql.prepare("INSERT INTO partner_full_service_evidence VALUES(?,?,'open','order-a','2026-09-10T00:00:00.000Z','2027-11-02T00:00:00.000Z','proof','2026-09-10T00:00:00.000Z',?,?, '{}')").run(crypto.randomUUID(),OTHER,ADMIN,crypto.randomUUID());
 const auth=async(url,opts)=>{const v=opts.headers.Authorization.slice(7);return ['admin','user'].includes(v)?Response.json({userId:v==='admin'?ADMIN:OTHER}):new Response('',{status:401});};
 f.call=async(handler,path,{method='GET',data,token='admin'}={})=>{
  const response=await handler(new Request('https://test'+path,{method,headers:{Authorization:'Bearer '+token,...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined}),f.env,mapper,auth);
  return {http:response.status,...await response.json()};
 };
 f.draft=async()=>{
  const batchId=crypto.randomUUID(),data={batchId,expectedVersion:0,requestKey:crypto.randomUUID(),confirmedComplete:true,evidenceRef:'管理員提供的整理依據',periodFrom:'2026-10',periodTo:'2026-10',orderIds:['order-a']};
  const saved=await f.call(handleBonusOrderSequence,'/v1/admin/bonus-order-sequence',{method:'POST',data});
  assert.equal(saved.http,200,JSON.stringify(saved));assert.equal(saved.canConfirm,true,JSON.stringify(saved));
  return {batchId,version:saved.version,previewToken:saved.previewToken};
 };
 f.confirmData=(preview,changes={})=>({batchId:preview.batchId,expectedVersion:preview.version,expectedPreviewToken:preview.previewToken,confirmed:true,requestKey:crypto.randomUUID(),receipts:[{orderId:'order-a',receiptRef:'銀行轉帳憑證-001'}],...changes});
 return f;
}
test('confirmation creates review_required bonus records only, with no statement or deal confirmation',async t=>{
 const f=await fixture(t),preview=await f.draft();
 const result=await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm',{method:'POST',data:f.confirmData(preview)});
 assert.equal(result.http,200,JSON.stringify(result));
 assert.equal(result.batchId,preview.batchId);assert.equal(result.version,preview.version);assert.equal(result.status,'review_required');assert.equal(result.paid,false);assert.equal(result.orderCount,1);assert.equal(result.awardCount,1);assert.ok(Date.parse(result.confirmedAt));
 const tx=f.sql.prepare('SELECT * FROM bonus_transactions').all();
 assert.equal(tx.length,1);assert.equal(tx[0].beneficiary_id,ADMIN);assert.equal(tx[0].bonus_type,'direct_full');assert.equal(tx[0].amount,3000);assert.equal(tx[0].status,'review_required');assert.equal(tx[0].settled_at,'');
 const raw=JSON.parse(tx[0].raw_json);assert.equal(raw.batchId,preview.batchId);assert.equal(raw.receiptRef,'銀行轉帳憑證-001');assert.equal(raw.previewToken,preview.previewToken);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM partner_11510_statement_items').get().n,0);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM partner_bonus_deal_confirmations').get().n,0);
 const event=f.sql.prepare('SELECT * FROM bonus_order_sequence_confirm_events').get();
 assert.equal(event.status,'confirmed');assert.equal(event.recorded_by,ADMIN);assert.equal(event.version,preview.version);
});
test('same request key replays without duplicating awards; wrong token, receipts or batch state fail',async t=>{
 const f=await fixture(t),preview=await f.draft(),data=f.confirmData(preview);
 const first=await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm',{method:'POST',data});
 assert.equal(first.http,200,JSON.stringify(first));
 const replay=await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm',{method:'POST',data});
 assert.equal(replay.http,200,JSON.stringify(replay));assert.equal(replay.replayed,true);assert.equal(replay.awardCount,1);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM bonus_transactions').get().n,1);
 assert.equal((await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm',{method:'POST',data:f.confirmData(preview,{expectedPreviewToken:'0'.repeat(64)})})).http,409);
 assert.equal((await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm',{method:'POST',data:f.confirmData(preview,{receipts:[{orderId:'order-a',receiptRef:''}]})})).http,400);
 assert.equal((await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm',{method:'POST',data:f.confirmData(preview,{expectedVersion:99})})).http,409);
 const other=await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm',{method:'POST',data:f.confirmData(preview)});
 assert.equal(other.http,409);assert.equal(other.code,'BATCH_CONFIRMED');
 const status=await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm-status?batch_id='+preview.batchId+'&request_key='+data.requestKey);
 assert.equal(status.http,200,JSON.stringify(status));assert.equal(status.state,'confirmed');assert.equal(status.result.awardCount,1);assert.equal(status.safeToRetryNew,false);
 const unknown=await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm-status?batch_id='+preview.batchId+'&request_key='+crypto.randomUUID());
 assert.equal(unknown.state,'batch_confirmed');assert.equal(unknown.safeToRetryNew,false);
});
test('status reports unresolved for an unknown request, and cancel makes a new request key safe',async t=>{
 const f=await fixture(t),preview=await f.draft();
 const unknown=await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm-status?batch_id='+preview.batchId+'&request_key='+crypto.randomUUID());
 assert.equal(unknown.state,'unresolved');assert.equal(unknown.safeToRetryNew,false);
 const targetRequestKey=crypto.randomUUID();
 const cancelled=await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm-cancel',{method:'POST',data:{batchId:preview.batchId,targetRequestKey,reason:'憑證填錯，先取消重填',confirmed:true}});
 assert.equal(cancelled.http,200,JSON.stringify(cancelled));assert.equal(cancelled.state,'cancelled');assert.equal(cancelled.safeToRetryNew,true);
 const blocked=await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm',{method:'POST',data:f.confirmData(preview,{requestKey:targetRequestKey})});
 assert.equal(blocked.http,409);assert.equal(blocked.code,'REQUEST_CANCELLED');
 const retry=await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm',{method:'POST',data:f.confirmData(preview)});
 assert.equal(retry.http,200,JSON.stringify(retry));assert.equal(retry.awardCount,1);
 const status=await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm-status?batch_id='+preview.batchId+'&request_key='+targetRequestKey);
 assert.equal(status.state,'cancelled');assert.equal(status.safeToRetryNew,true);
});
test('cancelling an already confirmed request reports alreadyConfirmed and keeps the awards',async t=>{
 const f=await fixture(t),preview=await f.draft(),data=f.confirmData(preview);
 assert.equal((await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm',{method:'POST',data})).http,200);
 const cancelled=await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm-cancel',{method:'POST',data:{batchId:preview.batchId,targetRequestKey:data.requestKey,reason:'事後想取消',confirmed:true}});
 assert.equal(cancelled.http,200,JSON.stringify(cancelled));assert.equal(cancelled.state,'alreadyConfirmed');assert.equal(cancelled.safeToRetryNew,false);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM bonus_transactions').get().n,1);
 assert.equal((await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm-cancel',{method:'POST',data:{batchId:preview.batchId,targetRequestKey:data.requestKey,reason:'',confirmed:true}})).http,400);
});
test('ordinary users cannot confirm, and an unverified preview cannot be confirmed',async t=>{
 const f=await fixture(t),preview=await f.draft();
 assert.equal((await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm',{method:'POST',data:f.confirmData(preview),token:'user'})).http,403);
 f.sql.prepare("INSERT INTO bonus_transactions(tx_id,order_id,beneficiary_id,amount,status) VALUES('paid','order-a',?,1500,'paid')").run(ADMIN);
 const blocked=await f.call(handleBonusOrderSequenceConfirm,'/v1/admin/bonus-order-sequence-confirm',{method:'POST',data:f.confirmData(preview)});
 assert.equal(blocked.http,409);assert.equal(blocked.code,'PREVIEW_NOT_CONFIRMABLE');
});
