// Operational finance report: GET /v1/admin/finance-report. Read-only.
// Month basis is always a Taipei month: paid amounts use paid_at, pending
// amounts use created_at. Non-TWD annual fees are excluded and counted in
// anomalies.nonTwd. Trend covers the requested month and the 5 months
// before it (6 months total). Orders page size is 100; export is capped at
// 5,000 rows by the frontend. Legacy payments have no source yet, so the
// legacy figures are 0 and legacyMissingDate is 0.
import {authorizeStoreAdmin,DirectoryError} from './store-admin.mjs';
import {ShopError} from './store-shop.mjs';
import {partnerContractContext11510} from './partner-bonus-v2.mjs';
import {performanceMonthCase,taipeiMonth} from './bonus-reporting.mjs';
const PATH='/v1/admin/finance-report';
const PAGE_SIZE=100;
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
const fail=(code,message,status=400)=>{throw new DirectoryError(code,message,status);};
const all=async(db,sql,...args)=>{const r=await db.prepare(sql).bind(...args).all();if(r.success===false||!Array.isArray(r.results))throw Error('Read failed');return r.results;};
const first=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).first())??null;
const money=v=>{const n=Number(v||0);return Number.isFinite(n)?n:0;};
const cents=v=>Math.round(money(v))/100;
const monthOk=v=>v===''||/^20\d\d-(0[1-9]|1[0-2])$/.test(v);
function prevMonths(month,n){
 const [y,m]=month.split('-').map(Number);const out=[];
 for(let i=n-1;i>=0;i--){const d=new Date(Date.UTC(y,m-1-i,1));out.push(d.toISOString().slice(0,7));}
 return out;
}
export async function handleAdminFinanceReport(request,env,profileMapper,fetcher=fetch){
 const url=new URL(request.url);if(url.pathname!==PATH)return null;
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(request.method!=='GET')return reply({success:false,code:'METHOD_NOT_ALLOWED',error:'不支援此操作'},405);
 try{
  const {uid,db,actor}=await authorizeStoreAdmin(request,env,profileMapper,fetcher);
  if(uid!==actor.line_id)fail('IDENTITY_CONFLICT','請以總管目前 LINE 身分登入',403);
  const ctx=partnerContractContext11510(db,uid,actor);await ctx.policyIdentity(db,uid);
  const q=url.searchParams;
  if([...q.keys()].some(k=>!['month','page'].includes(k)))fail('INVALID_REQUEST','查詢條件不正確');
  const month=q.get('month')||'';
  if(!monthOk(month))fail('INVALID_REQUEST','月份格式不正確');
  let page=Number(q.get('page')||'1');
  if(!Number.isSafeInteger(page)||page<1)page=1;
  const monthFilter=(column)=>month?` AND strftime('%Y-%m',${column},'+8 hours')=?`:'';
  const monthArgs=month?[month]:[];
  // --- annual fees (tenant_annual_fee + tenant_renewal_fee, TWD only) ---
  const annualWhere=`order_type IN ('tenant_annual_fee','tenant_renewal_fee') AND currency='TWD'`;
  const paid=await first(db,`SELECT COUNT(*) AS count,COALESCE(SUM(gross_amount),0) AS amount FROM orders WHERE ${annualWhere} AND payment_status='paid'${monthFilter('paid_at')}`,...monthArgs);
  const pending=await first(db,`SELECT COUNT(*) AS count,COALESCE(SUM(gross_amount),0) AS amount FROM orders WHERE ${annualWhere} AND payment_status='pending_payment'${monthFilter('created_at')}`,...monthArgs);
  const annualMissingDate=await first(db,`SELECT COUNT(*) AS n FROM orders WHERE ${annualWhere} AND ((payment_status='paid' AND (paid_at IS NULL OR paid_at='')) OR (payment_status='pending_payment' AND (created_at IS NULL OR created_at='')))`);
  const nonTwd=await first(db,`SELECT COUNT(*) AS n FROM orders WHERE order_type IN ('tenant_annual_fee','tenant_renewal_fee') AND currency<>'TWD'`);
  // --- confirmed performance: paid + deal confirmation, by performance month ---
  const perf=performanceMonthCase(
   "CASE WHEN json_valid(c.facts_json) THEN json_extract(c.facts_json,'$.performanceReportingDate.month') END",
   'e.precision','e.value','c.confirmed_at','o.created_at');
  const perfRows=await all(db,`SELECT o.order_id AS orderId,o.gross_amount AS amount,${perf} AS performanceMonth FROM orders o JOIN partner_bonus_deal_confirmations c ON c.order_id=o.order_id LEFT JOIN partner_bonus_performance_date_events e ON e.order_id=o.order_id AND e.version=(SELECT MAX(x.version) FROM partner_bonus_performance_date_events x WHERE x.order_id=o.order_id) WHERE o.order_type IN ('tenant_annual_fee','tenant_renewal_fee') AND o.currency='TWD' AND o.payment_status='paid'`);
  const performanceMissingMonth=perfRows.filter(r=>!r.performanceMonth).length;
  const performanceInScope=month?perfRows.filter(r=>r.performanceMonth===month):perfRows;
  const performance={count:performanceInScope.length,amount:performanceInScope.reduce((n,r)=>n+money(r.amount),0)};
  // --- store commerce ---
  const commerceRows=await all(db,`SELECT payment_status AS status,total_cents AS totalCents,received_cents AS receivedCents,paid_at AS paidAt,created_at AS createdAt FROM store_commerce_orders`);
  const commerceMissingDate=commerceRows.filter(r=>(r.status==='paid'&&!r.paidAt)||((r.status==='reported'||r.status==='pending')&&!r.createdAt)).length;
  const commerceMonth=r=>r.status==='paid'?taipeiMonth(r.paidAt):taipeiMonth(r.createdAt);
  const commerceInScope=month?commerceRows.filter(r=>commerceMonth(r)===month):commerceRows;
  const commerceSum=(status,amountFn)=>{const rows=commerceInScope.filter(r=>r.status===status);return {count:rows.length,amount:rows.reduce((n,r)=>n+amountFn(r),0)};};
  const commerce={paid:commerceSum('paid',r=>cents(r.receivedCents)),reported:commerceSum('reported',r=>cents(r.totalCents)),pending:commerceSum('pending',r=>cents(r.totalCents))};
  // --- bonus transactions by status (performance month filter when given) ---
  const bonusPerf=performanceMonthCase(
   "CASE WHEN json_valid(c.facts_json) THEN json_extract(c.facts_json,'$.performanceReportingDate.month') END",
   'e.precision','e.value','c.confirmed_at','b.created_at');
  const bonusRows=await all(db,`SELECT b.status,${bonusPerf} AS performanceMonth,COUNT(*) AS count,COALESCE(SUM(b.amount),0) AS amount FROM bonus_transactions b LEFT JOIN partner_bonus_deal_confirmations c ON c.order_id=b.order_id LEFT JOIN partner_bonus_performance_date_events e ON e.order_id=b.order_id AND e.version=(SELECT MAX(x.version) FROM partner_bonus_performance_date_events x WHERE x.order_id=b.order_id) GROUP BY b.status,performanceMonth`);
  const bonusMissingMonth=await first(db,`SELECT COUNT(*) AS n FROM bonus_transactions b LEFT JOIN partner_bonus_deal_confirmations c ON c.order_id=b.order_id LEFT JOIN partner_bonus_performance_date_events e ON e.order_id=b.order_id AND e.version=(SELECT MAX(x.version) FROM partner_bonus_performance_date_events x WHERE x.order_id=b.order_id) WHERE ${bonusPerf} IS NULL`);
  const bonusMap=new Map();
  for(const r of bonusRows){
   if(month&&r.performanceMonth!==month)continue;
   const entry=bonusMap.get(r.status)||{status:r.status,count:0,amount:0};
   entry.count+=Number(r.count);entry.amount+=money(r.amount);bonusMap.set(r.status,entry);
  }
  const bonus=[...bonusMap.values()].sort((a,b)=>String(a.status).localeCompare(String(b.status)));
  // --- payments: confirmed bank payments vs legacy (no source yet) ---
  const paymentRows=await all(db,`SELECT p.paid_at AS paidAt,p.amount FROM partner_11510_payments p JOIN partner_11510_statements s ON s.id=p.statement_id`);
  const paymentMissingDate=paymentRows.filter(r=>!r.paidAt).length;
  const paymentsInScope=month?paymentRows.filter(r=>taipeiMonth(r.paidAt)===month):paymentRows;
  const payments={confirmed:{count:paymentsInScope.length,amount:paymentsInScope.reduce((n,r)=>n+money(r.amount),0)},legacy:{count:0,amount:0}};
  // --- trend: annual paid by Taipei month, requested month + 5 before it ---
  const trendMonth=month||taipeiMonth(new Date().toISOString());
  const trendMonths=prevMonths(trendMonth,6);
  const trendPaid=await all(db,`SELECT strftime('%Y-%m',paid_at,'+8 hours') AS m,COUNT(*) AS count,COALESCE(SUM(gross_amount),0) AS amount FROM orders WHERE ${annualWhere} AND payment_status='paid' AND strftime('%Y-%m',paid_at,'+8 hours') IN (SELECT value FROM json_each(?)) GROUP BY m`,JSON.stringify(trendMonths));
  const trendByMonth=new Map(trendPaid.map(r=>[r.m,{month:r.m,count:Number(r.count),amount:money(r.amount)}]));
  const trend=trendMonths.map(m=>trendByMonth.get(m)||{month:m,count:0,amount:0});
  // --- orders list (annual + renewal), month basis paid_at / created_at ---
  const orderWhere=`o.order_type IN ('tenant_annual_fee','tenant_renewal_fee') AND o.currency='TWD'${month?` AND CASE WHEN o.payment_status='paid' THEN strftime('%Y-%m',o.paid_at,'+8 hours') ELSE strftime('%Y-%m',o.created_at,'+8 hours') END=?`:''}`;
  const orderArgs=month?[month]:[];
  const orderTotal=Number((await first(db,`SELECT COUNT(*) AS n FROM orders o WHERE ${orderWhere}`,...orderArgs))?.n||0);
  const orderRows=await all(db,`SELECT o.order_id AS orderId,o.buyer_name AS buyerName,o.order_type AS orderType,o.gross_amount AS amount,o.payment_status AS paymentStatus,o.bonus_status AS bonusStatus,o.created_at AS createdAt,o.paid_at AS paidAt FROM orders o WHERE ${orderWhere} ORDER BY o.created_at DESC,o.order_id DESC LIMIT ? OFFSET ?`,...orderArgs,PAGE_SIZE,(page-1)*PAGE_SIZE);
  const data={month,annual:{paid:{count:Number(paid?.count||0),amount:money(paid?.amount)},pending:{count:Number(pending?.count||0),amount:money(pending?.amount)}},performance,commerce,bonus,payments,
   anomalies:{annualMissingDate:Number(annualMissingDate?.n||0),nonTwd:Number(nonTwd?.n||0),commerceMissingDate,paymentMissingDate,legacyMissingDate:0,performanceMissingMonth,bonusMissingMonth:Number(bonusMissingMonth?.n||0)},
   trend,orders:{rows:orderRows.map(r=>({...r,amount:money(r.amount)})),total:orderTotal,page,pageSize:PAGE_SIZE}};
  return reply({success:true,data});
 }catch(error){
  if(error instanceof DirectoryError)return reply({success:false,code:error.code,error:error.message},error.status);
  if(error instanceof ShopError)return reply({success:false,code:'INVALID_REQUEST',error:error.message},error.status);
  return reply({success:false,code:'FINANCE_UNAVAILABLE',error:'目前無法讀取財務報表，請稍後重試'},503);
 }
}
