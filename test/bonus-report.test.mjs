import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {rewardFixture,ADMIN,REWARD,OTHER,mapper} from './fixtures/reward-unit-directory.mjs';
import {readBonusReport} from '../worker/bonus-report.mjs';
import {handlePartnerContracts} from '../worker/partner-bonus-v2.mjs';

function fixture(t){
 const f=rewardFixture();t.after(()=>f.sql.close());
 f.sql.exec("ALTER TABLE users ADD COLUMN member_number TEXT DEFAULT ''");
 const schema=readFileSync(new URL('../migrations/0001_core_schema.sql',import.meta.url),'utf8');
 for(const name of ['orders','bonus_transactions'])f.sql.exec(schema.match(new RegExp('CREATE TABLE IF NOT EXISTS '+name+' \\([\\s\\S]*?\\);'))[0]);
 for(const name of ['0070_partner_bonus_v2','0087_partner_performance_date_candidates'])f.sql.exec(readFileSync(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8'));
 f.sql.prepare("UPDATE users SET member_number=?,name=? WHERE line_id=?").run('20261026002','管理員',ADMIN);
 f.sql.prepare("UPDATE users SET member_number=?,name=? WHERE line_id=?").run('20261026003','經銷商乙',REWARD);
 f.sql.prepare("UPDATE users SET name=? WHERE line_id=?").run('買家丙',OTHER);
 const order=f.sql.prepare("INSERT INTO orders(order_id,buyer_id,buyer_name,order_type,payment_status,paid_at,gross_amount,created_at) VALUES(?,?,?,'tenant_annual_fee',?,?,6300,?)");
 order.run('order-1',OTHER,'買家丙','paid','2026-10-05T00:00:00Z','2026-10-01T00:00:00Z');
 order.run('order-2',OTHER,'買家丙','paid','2026-11-02T00:00:00Z','2026-11-01T00:00:00Z');
 order.run('order-3',OTHER,'買家丙','pending_payment','','2026-11-10T00:00:00Z');
 order.run('order-4',OTHER,'買家丙','pending_payment','','2026-11-20T00:00:00Z');
 const confirm=f.sql.prepare("INSERT INTO partner_bonus_deal_confirmations VALUES(?,?,?,'tenant_annual_fee','proof','',?, ?,1,?,'{}',?,'{}')");
 confirm.run('order-1',ADMIN,OTHER,'2026-10-06T00:00:00Z',ADMIN,JSON.stringify({performanceReportingDate:{month:'2026-10'}}),crypto.randomUUID());
 confirm.run('order-2',ADMIN,OTHER,'2026-11-03T00:00:00Z',ADMIN,JSON.stringify({performanceReportingDate:{month:'2026-11'}}),crypto.randomUUID());
 const dateEvent=f.sql.prepare("INSERT INTO partner_bonus_performance_date_events VALUES(?,?,?,'','','month',?,'fixture','2026-11-01T00:00:00Z',?,?, '{}')");
 dateEvent.run(crypto.randomUUID(),'order-3',1,'2026-10',ADMIN,crypto.randomUUID());
 const withdraw=f.sql.prepare("INSERT INTO partner_bonus_performance_date_events VALUES(?,?,2,'month','2026-10','none','','fixture','2026-11-02T00:00:00Z',?,?, '{}')");
 withdraw.run(crypto.randomUUID(),'order-3',ADMIN,crypto.randomUUID());
 // ^ latest event for order-3 is a withdrawal (precision 'none'): its old
 // 2026-10 month must be ignored, so tx-3 falls back to its created month.
 const dateEvent4=f.sql.prepare("INSERT INTO partner_bonus_performance_date_events VALUES(?,?,1,'','','month','2026-10','fixture','2026-11-01T00:00:00Z',?,?, '{}')");
 dateEvent4.run(crypto.randomUUID(),'order-4',ADMIN,crypto.randomUUID());
 const tx=f.sql.prepare("INSERT INTO bonus_transactions(tx_id,order_id,beneficiary_id,bonus_type,amount,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)");
 tx.run('tx-1','order-1',ADMIN,'direct_full',3000,'review_required','2026-10-06T00:00:00Z','2026-10-06T00:00:00Z');
 tx.run('tx-2','order-2',ADMIN,'direct_full',3000,'payable','2026-11-03T00:00:00Z','2026-11-03T00:00:00Z');
 tx.run('tx-3','order-3',REWARD,'direct_split',1500,'paid','2026-11-15T00:00:00Z','2026-11-15T00:00:00Z');
 tx.run('tx-4','order-1',REWARD,'first_two_passup',1500,'frozen','2026-10-06T00:00:00Z','2026-10-06T00:00:00Z');
 tx.run('tx-5','order-4',REWARD,'direct_full',1500,'review_required','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z');
 f.read=(query='')=>readBonusReport(f.db,new URLSearchParams(query));
 f.routed=async(query='')=>{
  const response=await handlePartnerContracts(new Request('https://test/v1/partner-contracts/bonus-report'+query,{headers:{Authorization:'Bearer admin'}}),f.env,mapper,async()=>Response.json({userId:ADMIN}));
  return {http:response.status,...await response.json()};
 };
 return f;
}
test('summary aggregates by member with performance months from facts, date events and creation',async t=>{
 const f=fixture(t),result=await f.read('mode=summary&basis=performance');
 assert.equal(result.success,true);assert.equal(result.legacySource,false);assert.equal(result.total,2);assert.equal(result.pageSize,100);
 const admin=result.rows.find(r=>r.memberId===ADMIN),reward=result.rows.find(r=>r.memberId===REWARD);
 assert.equal(admin.count,2);assert.deepEqual(admin.statusAmounts,{payable:3000,review_required:3000});
 assert.equal(reward.count,3);assert.deepEqual(reward.statusAmounts,{frozen:1500,paid:1500,review_required:1500});
 assert.deepEqual(result.totals,[{status:'frozen',count:1,amount:1500},{status:'paid',count:1,amount:1500},{status:'payable',count:1,amount:3000},{status:'review_required',count:2,amount:4500}]);
});
test('month filter uses the derived performance month, including the withdrawal fallback',async t=>{
 const f=fixture(t);
 const oct=await f.read('mode=details&basis=performance&month=2026-10');
 assert.deepEqual(oct.rows.map(r=>r.txId),['tx-5','tx-4','tx-1']);assert.equal(oct.total,3);
 assert.equal(oct.rows.find(r=>r.txId==='tx-5').performanceMonth,'2026-10');
 const nov=await f.read('mode=details&basis=performance&month=2026-11');
 assert.deepEqual(nov.rows.map(r=>r.txId),['tx-3','tx-2']);assert.equal(nov.total,2);
 assert.equal(nov.rows.find(r=>r.txId==='tx-3').performanceMonth,'2026-11');
 const octSummary=await f.read('mode=summary&basis=performance&month=2026-10');
 assert.equal(octSummary.total,2);
 assert.deepEqual(octSummary.totals,[{status:'frozen',count:1,amount:1500},{status:'review_required',count:2,amount:4500}]);
});
test('status, member and free-text filters narrow the same derived set',async t=>{
 const f=fixture(t);
 assert.equal((await f.read('mode=details&status=paid')).total,1);
 assert.equal((await f.read('mode=summary&member='+REWARD)).total,1);
 assert.equal((await f.read('mode=summary&q=經銷商')).total,1);
 assert.equal((await f.read('mode=details&q=tx-2')).total,1);
 assert.equal((await f.read('mode=details&page=99')).rows.length,0);
});
test('the partner-contracts route serves the report for a store admin',async t=>{
 const f=fixture(t),result=await f.routed('?mode=summary&basis=performance');
 assert.equal(result.http,200,JSON.stringify(result));assert.equal(result.total,2);
});
