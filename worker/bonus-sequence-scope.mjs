import {dateBounds} from './bonus-sequence-evidence.mjs';
const RESET='2026-10',RESET_UTC=Date.parse('2026-10-01T00:00:00+08:00');
function taipeiMonth(value){const at=Date.parse(value);return Number.isFinite(at)?new Date(at+8*3600000).toISOString().slice(0,7):'';}
function monthBounds(month){if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(month||''))return null;const [y,m]=month.split('-').map(Number);return {start:Date.UTC(y,m-1,1)-8*3600000,end:Date.UTC(y,m,1)-8*3600000};}
// Read-only screen for records the system knows. The administrator's explicit
// statement supplies the scope declaration, not proof of off-system facts.
//
// appendAfterConfirmed: when the administrator attested that every new order
// in this batch comes after the already-confirmed deals, an existing
// confirmation is only excused when its own performance interval ends before
// the earliest selected order's performance interval starts. A missing date
// can never be treated as "earlier", and confirmations inside or after the
// batch period still block. Without the attestation, PR #345 behaviour is
// unchanged: any existing confirmation in scope blocks the preview.
export function assessSequenceScope(d,orders,awards){
 const reasons=[];
 if(d.confirmedComplete!==true||d.periodFrom!==RESET)reasons.push('ORDERING_SCOPE_UNVERIFIED');
 if(orders.length>500||awards.length>500)reasons.push('SCOPE_REQUIRES_NARROWER_REVIEW');
 const selected=new Set(d.orderIds);
 const selectedStarts=orders.filter(row=>selected.has(row.order_id)).map(row=>dateBounds(row.precision,row.value)?.start);
 const earliestSelected=selectedStarts.length&&selectedStarts.every(start=>Number.isFinite(start))?Math.min(...selectedStarts):null;
 const attestedEarlier=bounds=>d.appendAfterConfirmed===true&&bounds&&Number.isFinite(earliestSelected)&&bounds.end<=earliestSelected;
 for(const row of orders){
  const bounds=dateBounds(row.precision,row.value),m=bounds?row.value.slice(0,7):'';
  const oldWithoutDate=!m&&Number.isFinite(Date.parse(row.confirmed_at))&&Date.parse(row.confirmed_at)<RESET_UTC;
  if(!m&&!oldWithoutDate){reasons.push('SCOPE_ORDER_DATE_UNVERIFIED');continue;}
  if(oldWithoutDate||m<RESET)continue;
  const alreadyHandled=!!(row.confirmed_at||row.has_awards||row.has_statement);
  const existingBounds=bounds||(row.confirmed_at?monthBounds(taipeiMonth(row.confirmed_at)):null);
  if(m<=d.periodTo&&!selected.has(row.order_id)&&!(alreadyHandled&&attestedEarlier(existingBounds)))reasons.push('SCOPE_ORDER_MISSING');
  if(alreadyHandled&&!attestedEarlier(existingBounds))reasons.push('EXISTING_CONFIRMATION_IMPACT');
 }
 for(const row of awards){
  const m=row.reporting_month?(/^20\d\d-(0[1-9]|1[0-2])$/.test(row.reporting_month)?row.reporting_month:''):taipeiMonth(row.confirmed_at);
  if(!m||m>=RESET){if(!attestedEarlier(monthBounds(m)))reasons.push('EXISTING_CONFIRMATION_IMPACT');}
 }
 return [...new Set(reasons)];
}
