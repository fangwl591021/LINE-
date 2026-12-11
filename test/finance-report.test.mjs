import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {rewardFixture,ADMIN,OTHER,mapper} from './fixtures/reward-unit-directory.mjs';
import {handleAdminFinanceReport} from '../worker/admin-finance-report.mjs';

function fixture(t){
 const f=rewardFixture();t.after(()=>f.sql.close());
 f.sql.exec("ALTER TABLE users ADD COLUMN member_number TEXT DEFAULT ''");
 const schema=readFileSync(new URL('../migrations/0001_core_schema.sql',import.meta.url),'utf8');
 for(const name of ['orders','bonus_transactions'])f.sql.exec(schema.match(new RegExp('CREATE TABLE IF NOT EXISTS '+name+' \\([\\s\\S]*?\\);'))[0]);
 for(const name of ['0070_partner_bonus_v2','0075_partner_settlement_11510','0087_partner_performance_date_candidates'])f.sql.exec(readFileSync(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8'));
 f.sql.exec(`CREATE TABLE store_commerce_orders(id TEXT PRIMARY KEY,payment_status TEXT NOT NULL,total_cents INTEGER NOT NULL,received_cents INTEGER NOT NULL,paid_at TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT '')`);
 const order=f.sql.prepare("INSERT INTO orders(order_id,buyer_id,buyer_name,order_type,payment_status,paid_at,gross_amount,currency,created_at,bonus_status) VALUES(?,?,?,'tenant_annual_fee',?,?,?,?,?,'not_generated')");
 order.run('annual-paid',OTHER,'買家丙','paid','2026-10-05T00:00:00Z',6300,'TWD','2026-10-01T00:00:00Z');
 order.run('annual-pending',OTHER,'買家丙','pending_payment','',6300,'TWD','2026-10-20T00:00:00Z');
 order.run('annual-usd',OTHER,'買家丙','paid','2026-10-06T00:00:00Z',6300,'USD','2026-10-02T00:00:00Z');
 f.sql.prepare("INSERT INTO orders(order_id,buyer_id,buyer_name,order_type,payment_status,paid_at,gross_amount,currency,created_at,bonus_status) VALUES(?,?,?,'tenant_renewal_fee','paid','2026-11-02T00:00:00Z',6300,'TWD','2026-11-01T00:00:00Z','not_generated')").run('renewal-paid',OTHER,'買家丙');
 f.sql.prepare("INSERT INTO partner_bonus_deal_confirmations VALUES('annual-paid',?,?,'tenant_annual_fee','proof','','2026-10-06T00:00:00Z',?,1,?,'{}',?,'{}')").run(ADMIN,OTHER,ADMIN,JSON.stringify({performanceReportingDate:{month:'2026-10'}}),crypto.randomUUID());
 const tx=f.sql.prepare("INSERT INTO bonus_transactions(tx_id,order_id,beneficiary_id,bonus_type,amount,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)");
 tx.run('tx-1','annual-paid',ADMIN,'direct_full',3000,'review_required','2026-10-06T00:00:00Z','2026-10-06T00:00:00Z');
 tx.run('tx-2','annual-pending',ADMIN,'direct_full',1500,'payable','2026-10-21T00:00:00Z','2026-10-21T00:00:00Z');
 const shop=f.sql.prepare("INSERT INTO store_commerce_orders VALUES(?,?,?,?,?,?)");
 shop.run('shop-paid','paid',100000,100000,'2026-10-07T00:00:00Z','2026-10-03T00:00:00Z');
 shop.run('shop-reported','reported',50000,0,'','2026-10-08T00:00:00Z');
 shop.run('shop-pending','pending',20000,0,'','2026-10-09T00:00:00Z');
 shop.run('shop-nov','paid',70000,70000,'2026-11-04T00:00:00Z','2026-11-01T00:00:00Z');
 f.sql.prepare("INSERT INTO partner_11510_statements VALUES('s-1',?,'2026-10','2026-11-01T00:00:00Z','2026-11-01T00:00:00Z','fixture','2026-11-05T15:59:59.999Z','2026-11-12T00:00:00Z',0,3000,?)").run(ADMIN,ADMIN);
 f.sql.prepare("INSERT INTO partner_11510_payments VALUES('p-1','s-1','2026-11-05T00:00:00Z','REF-1',3000,'[]','2026-11-05T00:00:00Z',?)").run(ADMIN);
 f.call=async(query='')=>{
  const response=await handleAdminFinanceReport(new Request('https://test/v1/admin/finance-report'+query,{headers:{Authorization:'Bearer admin'}}),f.env,mapper,async()=>Response.json({userId:ADMIN}));
  return {http:response.status,...await response.json()};
 };
 return f;
}
test('October finance report separates annual, performance, commerce, bonus and payments',async t=>{
 const f=fixture(t),result=await f.call('?month=2026-10&page=1');
 assert.equal(result.http,200,JSON.stringify(result));
 const d=result.data;
 assert.equal(d.month,'2026-10');
 assert.deepEqual(d.annual,{paid:{count:1,amount:6300},pending:{count:1,amount:6300}});
 assert.deepEqual(d.performance,{count:1,amount:6300});
 assert.deepEqual(d.commerce,{paid:{count:1,amount:1000},reported:{count:1,amount:500},pending:{count:1,amount:200}});
 assert.deepEqual(d.bonus,[{status:'payable',count:1,amount:1500},{status:'review_required',count:1,amount:3000}]);
 assert.deepEqual(d.payments,{confirmed:{count:0,amount:0},legacy:{count:0,amount:0}});
 assert.deepEqual(d.anomalies,{annualMissingDate:0,nonTwd:1,commerceMissingDate:0,paymentMissingDate:0,legacyMissingDate:0,performanceMissingMonth:0,bonusMissingMonth:0});
 assert.equal(d.trend.length,6);assert.deepEqual(d.trend[5],{month:'2026-10',count:1,amount:6300});assert.deepEqual(d.trend[0],{month:'2026-05',count:0,amount:0});
 assert.equal(d.orders.total,2);assert.equal(d.orders.page,1);assert.equal(d.orders.pageSize,100);
 assert.deepEqual(d.orders.rows.map(r=>r.orderId),['annual-pending','annual-paid']);
});
test('unfiltered report covers all months and counts the November payment',async t=>{
 const f=fixture(t),result=await f.call('?page=1');
 assert.equal(result.http,200,JSON.stringify(result));
 const d=result.data;
 assert.deepEqual(d.annual,{paid:{count:2,amount:12600},pending:{count:1,amount:6300}});
 assert.deepEqual(d.payments,{confirmed:{count:1,amount:3000},legacy:{count:0,amount:0}});
 assert.equal(d.orders.total,3);
 assert.equal(d.trend.length,6);
});
test('invalid month and non-admin requests fail closed',async t=>{
 const f=fixture(t);
 assert.equal((await f.call('?month=2026-13')).http,400);
 const response=await handleAdminFinanceReport(new Request('https://test/v1/admin/finance-report?month=2026-10',{headers:{Authorization:'Bearer user'}}),f.env,mapper,async()=>Response.json({userId:OTHER}));
 assert.equal(response.status,403);
});
