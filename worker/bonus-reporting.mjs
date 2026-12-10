// Shared performance-month derivation for bonus reports. Read-only: this
// module never writes, confirms, settles or pays anything.
//
// Priority (first usable value wins):
//  1. the deal confirmation's facts_json $.performanceReportingDate.month
//     (a confirmed deal's reporting month, written by confirmDeal);
//  2. the latest performance-date event month for the order, unless the
//     latest event is a withdrawal (precision 'none'), which is ignored so
//     an old month is never reused after a withdrawal;
//  3. the confirmed_at Taipei month;
//  4. the created_at Taipei month (order creation for awards, bonus
//     transaction creation for bonus rows without a deal).
// A missing month is reported as null and counted as "待核對" by callers;
// it is never silently replaced by another month.
export function taipeiMonth(value){
 if(typeof value!=='string'||!value)return '';
 const at=Date.parse(value);
 return Number.isFinite(at)?new Date(at+8*3600000).toISOString().slice(0,7):'';
}
const MONTH=/^20\d\d-(0[1-9]|1[0-2])$/;
export function derivePerformanceMonth({factsMonth='',datePrecision='',dateValue='',confirmedAt='',createdAt=''}={}){
 if(typeof factsMonth==='string'&&MONTH.test(factsMonth))return factsMonth;
 if(typeof datePrecision==='string'&&datePrecision!=='none'&&typeof dateValue==='string'&&MONTH.test(dateValue.slice(0,7))){
  const day=datePrecision==='month'?1:Number(dateValue.slice(8,10)||1);
  if(datePrecision==='month'||(day>=1&&day<=31))return dateValue.slice(0,7);
 }
 return taipeiMonth(confirmedAt)||taipeiMonth(createdAt)||null;
}
// SQL CASE expression with the same priority, for use inside report queries.
// The caller supplies SQL expressions for the five inputs, in this order:
// facts_month, date_precision, date_value, confirmed_at, created_at.
export function performanceMonthCase(factsMonth,datePrecision,dateValue,confirmedAt,createdAt){
 const monthOf=value=>`CASE WHEN ${value} GLOB '20[0-9][0-9]-[0-1][0-9]' THEN substr(${value},1,7) ELSE '' END`;
 return `(CASE WHEN ${monthOf(factsMonth)}<>'' THEN ${monthOf(factsMonth)} `+
  `WHEN ${datePrecision}<>'none' AND ${monthOf(dateValue)}<>'' THEN ${monthOf(dateValue)} `+
  `WHEN strftime('%Y-%m',${confirmedAt},'+8 hours')<>'' THEN strftime('%Y-%m',${confirmedAt},'+8 hours') `+
  `WHEN strftime('%Y-%m',${createdAt},'+8 hours')<>'' THEN strftime('%Y-%m',${createdAt},'+8 hours') ELSE NULL END)`;
}
// Latest performance-date event (or null) for one order, without importing
// the confirmDeal blocking logic from partner-bonus-v2.mjs. A withdrawal
// (precision 'none') is returned as-is so callers can ignore its old month.
export async function readLatestPerformanceDate(db,orderId){
 const row=await db.prepare('SELECT precision,value FROM partner_bonus_performance_date_events WHERE order_id=? ORDER BY version DESC LIMIT 1').bind(orderId).first();
 if(!row)return null;
 return {precision:row.precision||'',value:row.value||''};
}
export async function derivePerformanceMonthForOrder(db,orderId){
 const [confirmation,event,order]=await Promise.all([
  db.prepare("SELECT confirmed_at, CASE WHEN json_valid(facts_json) THEN json_extract(facts_json,'$.performanceReportingDate.month') END AS facts_month FROM partner_bonus_deal_confirmations WHERE order_id=?").bind(orderId).first(),
  readLatestPerformanceDate(db,orderId),
  db.prepare('SELECT created_at FROM orders WHERE order_id=?').bind(orderId).first()
 ]);
 if(!order&&!confirmation&&!event)return null;
 let factsMonth='';
 try{factsMonth=confirmation?.facts_month||'';}catch{factsMonth='';}
 return derivePerformanceMonth({factsMonth,datePrecision:event?.precision||'',dateValue:event?.value||'',confirmedAt:confirmation?.confirmed_at||'',createdAt:order?.created_at||''});
}
