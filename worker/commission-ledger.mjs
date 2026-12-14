// Commission ledger: GET /v1/partner-contracts/commission-ledger (routed
// through handlePartnerContracts in worker/partner-bonus-v2.mjs). Read-only.
//
// Bank data comes from the beneficiary's latest hand-signed application
// (full_applications + full_application_reviews, latest signed_at first).
// Only an accepted review with complete bank fields yields bank data.
// Fallback: partner_applications + partner_application_reviews, because the
// bank_* fields are defined for the partner kind in
// worker/hand-sign-application-definition.mjs. The live flow also writes
// partner-kind snapshots to reward_applications; whether production bank
// data lives there must be checked against one real application before
// deploy (see docs/contracts/bonus-reports.md, known limitation L2).
// legacySource is always false: the old monthly-settlement source has not
// been established yet. Legacy payment counts/amounts are therefore 0.
import {performanceMonthCase} from './bonus-reporting.mjs';
import {ShopError} from './store-shop.mjs';
const PAGE_SIZE=30;
const STATUSES=['review_required','frozen','payable','paid','reversed','service_ineligible','cancelled'];
const fail=(message,status=400)=>{throw new ShopError(message,status);};
const all=async(db,sql,...args)=>{const r=await db.prepare(sql).bind(...args).all();if(r.success===false||!Array.isArray(r.results))throw Error('Read failed');return r.results;};
const first=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).first())??null;
const monthOk=v=>v===''||/^20\d\d-(0[1-9]|1[0-2])$/.test(v);
const money=v=>{const n=Number(v||0);return Number.isFinite(n)?n:0;};
function awardsBase(){
 const perf=performanceMonthCase(
  "CASE WHEN json_valid(c.facts_json) THEN json_extract(c.facts_json,'$.performanceReportingDate.month') END",
  'e.precision','e.value','c.confirmed_at','b.created_at');
 return `SELECT b.tx_id AS txId,b.order_id AS orderId,b.beneficiary_id AS memberId,b.bonus_type AS bonusType,b.amount,b.status,${perf} AS performanceMonth,b.created_at AS createdAt,b.settled_at AS settledAt,u.name AS memberName,u.member_number AS memberNumber,o.buyer_name AS buyerName,o.buyer_id AS buyerId
 FROM bonus_transactions b LEFT JOIN users u ON u.line_id=b.beneficiary_id
 LEFT JOIN orders o ON o.order_id=b.order_id
 LEFT JOIN partner_bonus_deal_confirmations c ON c.order_id=b.order_id
 LEFT JOIN partner_bonus_performance_date_events e ON e.order_id=b.order_id AND e.version=(SELECT MAX(x.version) FROM partner_bonus_performance_date_events x WHERE x.order_id=b.order_id)`;
}
function paymentsBase(){
 return `SELECT p.id AS paymentId,s.target_uid AS memberId,p.paid_at AS paidAt,'confirmed' AS source,p.amount,p.payment_ref AS paymentRef,p.statement_id AS statementId,p.recorded_at AS recordedAt,u.name AS memberName,u.member_number AS memberNumber
 FROM partner_11510_payments p JOIN partner_11510_statements s ON s.id=p.statement_id LEFT JOIN users u ON u.line_id=s.target_uid`;
}
function parseFilters(params){
 const mode=params.get('mode')||'summary';
 if(!['summary','awards','payments'].includes(mode))fail('總帳模式不正確');
 const month=params.get('month')||'';
 if(!monthOk(month))fail('月份格式不正確');
 const member=params.get('member')||'';
 const q=(params.get('q')||'').trim();
 let page=Number(params.get('page')||'1');
 if(!Number.isSafeInteger(page)||page<1)page=1;
 return {mode,month,member,q,page};
}
// Latest application per member from one source table pair. Returns a Map
// memberId -> {applicationId, signedAt, review, applicantName, unitName, bank:{...}|null, bankComplete}.
async function latestApplications(db,table,reviewTable,memberIds){
 if(!memberIds.length)return new Map();
 const rows=await all(db,`SELECT a.id,a.owner_uid AS memberId,a.unit_name AS unitName,a.applicant_name AS applicantName,a.signed_at AS signedAt,COALESCE(r.decision,'pending') AS review,
  json_extract(a.snapshot_json,'$.fields.bank_name') AS bankName,json_extract(a.snapshot_json,'$.fields.bank_code') AS bankCode,json_extract(a.snapshot_json,'$.fields.bank_branch') AS bankBranch,json_extract(a.snapshot_json,'$.fields.bank_account_holder') AS bankHolder,json_extract(a.snapshot_json,'$.fields.bank_account') AS bankAccount
  FROM ${table} a LEFT JOIN ${reviewTable} r ON r.application_id=a.id
  WHERE a.owner_uid IN (SELECT value FROM json_each(?)) ORDER BY a.signed_at DESC,a.id DESC`,JSON.stringify(memberIds));
 const map=new Map();
 for(const r of rows){
  if(map.has(r.memberId))continue;
  const bankComplete=[r.bankName,r.bankCode,r.bankBranch,r.bankHolder,r.bankAccount].every(v=>typeof v==='string'&&!!v.trim())&&/^\d{3}$/.test(String(r.bankCode).trim())&&/^\d{5,30}$/.test(String(r.bankAccount).replace(/[ -]/g,''));
  map.set(r.memberId,{applicationId:r.id,signedAt:r.signedAt||'',review:r.review||'pending',applicantName:r.applicantName||'',unitName:r.unitName||'',
   bank:bankComplete?{name:String(r.bankName).trim(),code:String(r.bankCode).trim(),branch:String(r.bankBranch).trim(),holder:String(r.bankHolder).trim(),account:String(r.bankAccount).replace(/[ -]/g,'')}:null,bankComplete});
 }
 return map;
}
async function bankForMembers(db,memberIds){
 const primary=await latestApplications(db,'full_applications','full_application_reviews',memberIds);
 const missing=memberIds.filter(id=>{const a=primary.get(id);return !a||!a.bank;});
 const fallback=missing.length?await latestApplications(db,'partner_applications','partner_application_reviews',missing):new Map();
 const out=new Map();
 for(const id of memberIds){
  const a=primary.get(id),b=fallback.get(id);
  // Select one application for bank details, review and source metadata.
  // A review on the primary application cannot approve a fallback account.
  const chosen=[a,b].find(application=>application?.bank)??a??b??null;
  const bank=chosen?.bank||null;
  let bankStatus='pending',bankWarning='尚無手簽申請';
  if(chosen){
   bankStatus=chosen.review;
   if(chosen.review==='accepted')bankWarning=bank?'':'銀行資料不完整，請重新核對';
   else if(chosen.review==='rejected')bankWarning='手簽申請已退件，請重新核對';
   else bankWarning='手簽申請待審核';
  }
  out.set(id,{bank:chosen?.review==='accepted'?bank:null,bankStatus,bankWarning,bankSignedAt:chosen?.signedAt||'',bankReview:chosen?.review||'pending',bankApplicationId:chosen?.applicationId||'',applicationName:chosen?.applicantName||'',applicationUnit:chosen?.unitName||''});
 }
 return out;
}
export async function readCommissionLedger(db,params){
 const f=parseFilters(params);
 const awardsInner=`SELECT * FROM (${awardsBase()}) WHERE 1=1${f.month?' AND performanceMonth=?':''}`;
 const awardsArgs=f.month?[f.month]:[];
 const paymentsInner=`SELECT * FROM (${paymentsBase()}) WHERE 1=1${f.month?" AND strftime('%Y-%m',paidAt,'+8 hours')=?":''}`;
 const paymentsArgs=f.month?[f.month]:[];
 const unresolvedAwards=await first(db,`SELECT COUNT(*) AS n FROM (${awardsInner}) WHERE memberName IS NULL`,...awardsArgs);
 const unresolvedPayments=await first(db,`SELECT COUNT(*) AS n FROM (${paymentsInner}) WHERE memberName IS NULL`,...paymentsArgs);
 const unresolved={awards:Number(unresolvedAwards?.n||0),payments:Number(unresolvedPayments?.n||0)};
 const like=f.q?`%${f.q}%`:null;
 const awardFilter=(alias)=>{const w=[];if(f.member)w.push(`${alias}.memberId=?`);if(like)w.push(`(${alias}.memberName LIKE ? OR ${alias}.memberNumber LIKE ? OR ${alias}.memberId LIKE ? OR ${alias}.orderId LIKE ? OR ${alias}.txId LIKE ?)`);return w;};
 if(f.mode==='awards'){
  const w=['a.memberName IS NOT NULL',...awardFilter('a')],args=[...awardsArgs];
  const where=`SELECT * FROM (${awardsInner}) a${w.length?' WHERE '+w.join(' AND '):''}`;
  if(f.member)args.push(f.member);
  if(like)args.push(like,like,like,like,like);
  const total=Number((await first(db,`SELECT COUNT(*) AS n FROM (${where})`,...args))?.n||0);
  const rows=await all(db,`${where} ORDER BY createdAt DESC,txId DESC LIMIT ? OFFSET ?`,...args,PAGE_SIZE,(f.page-1)*PAGE_SIZE);
  return {success:true,mode:'awards',month:f.month,rows:rows.map(r=>({memberId:r.memberId,memberName:r.memberName||'',memberNumber:r.memberNumber||'',buyerName:r.buyerName||'',performanceMonth:r.performanceMonth||null,bonusType:r.bonusType,amount:money(r.amount),status:r.status,orderId:r.orderId,txId:r.txId,createdAt:r.createdAt,settledAt:r.settledAt||''})),total,page:f.page,pageSize:PAGE_SIZE,legacySource:false,unresolved};
 }
 if(f.mode==='payments'){
  const w=['memberName IS NOT NULL'],args=[...paymentsArgs];
  if(f.member){w.push('memberId=?');args.push(f.member);}
  if(like){w.push('(memberName LIKE ? OR memberNumber LIKE ? OR memberId LIKE ? OR paymentRef LIKE ? OR statementId LIKE ?)');args.push(like,like,like,like,like);}
  const where=`SELECT * FROM (${paymentsInner})${w.length?' WHERE '+w.join(' AND '):''}`;
  const total=Number((await first(db,`SELECT COUNT(*) AS n FROM (${where})`,...args))?.n||0);
  const rows=await all(db,`${where} ORDER BY paidAt DESC,paymentId DESC LIMIT ? OFFSET ?`,...args,PAGE_SIZE,(f.page-1)*PAGE_SIZE);
  return {success:true,mode:'payments',month:f.month,rows:rows.map(r=>({memberId:r.memberId,memberName:r.memberName||'',memberNumber:r.memberNumber||'',paidAt:r.paidAt,source:'confirmed',amount:money(r.amount),paymentRef:r.paymentRef||'',statementId:r.statementId,paymentId:r.paymentId,recordedAt:r.recordedAt||''})),total,page:f.page,pageSize:PAGE_SIZE,legacySource:false,unresolved};
 }
 // summary: members with awards or confirmed payments (resolved identities only)
 const awardMembers=await all(db,`SELECT DISTINCT memberId,memberName,memberNumber FROM (${awardsInner}) WHERE memberName IS NOT NULL ORDER BY memberId`,...awardsArgs);
 const paymentMembers=await all(db,`SELECT DISTINCT memberId,memberName,memberNumber FROM (${paymentsInner}) WHERE memberName IS NOT NULL ORDER BY memberId`,...paymentsArgs);
 const byId=new Map();
 for(const r of [...awardMembers,...paymentMembers])if(!byId.has(r.memberId))byId.set(r.memberId,{memberId:r.memberId,memberName:r.memberName||'',memberNumber:r.memberNumber||''});
 let members=[...byId.values()];
 if(f.member)members=members.filter(m=>m.memberId===f.member);
 if(like){const q=f.q.toLowerCase();members=members.filter(m=>(m.memberName||'').toLowerCase().includes(q)||(m.memberNumber||'').includes(f.q)||m.memberId.toLowerCase().includes(q));}
 const total=members.length;
 const pageMembers=members.slice((f.page-1)*PAGE_SIZE,f.page*PAGE_SIZE);
 const ids=pageMembers.map(m=>m.memberId);
 const banks=await bankForMembers(db,ids);
 const contracts=await all(db,`SELECT DISTINCT member_uid FROM partner_contract_enrollments WHERE member_uid IN (SELECT value FROM json_each(?))`,JSON.stringify(ids));
 const hasContract=new Set(contracts.map(r=>r.member_uid));
 const rows=[];
 for(const m of pageMembers){
  const agg=await all(db,`SELECT status,COUNT(*) AS count,COALESCE(SUM(amount),0) AS amount FROM (${awardsInner}) WHERE memberId=? GROUP BY status`,...awardsArgs,m.memberId);
  const statusAmounts={};let awardCount=0;
  for(const r of agg){statusAmounts[r.status]=money(r.amount);awardCount+=Number(r.count);}
  const pay=await first(db,`SELECT COUNT(*) AS count,COALESCE(SUM(amount),0) AS amount FROM (${paymentsInner}) WHERE memberId=?`,...paymentsArgs,m.memberId);
  const bank=banks.get(m.memberId)||{bank:null,bankStatus:'pending',bankWarning:'尚無手簽申請',bankSignedAt:'',bankReview:'pending',bankApplicationId:'',applicationName:'',applicationUnit:''};
  rows.push({memberId:m.memberId,memberName:m.memberName,memberNumber:m.memberNumber,applicationName:bank.applicationName,applicationUnit:bank.applicationUnit,bank:bank.bank,bankStatus:bank.bankStatus,bankWarning:bank.bankWarning,bankSignedAt:bank.bankSignedAt,bankReview:bank.bankReview,bankApplicationId:bank.bankApplicationId,historicalRoster:!hasContract.has(m.memberId),awardCount,statusAmounts,paymentCount:Number(pay?.count||0),paymentAmount:money(pay?.amount),legacyPaymentCount:0,legacyPaymentAmount:0});
 }
 return {success:true,mode:'summary',month:f.month,rows,total,page:f.page,pageSize:PAGE_SIZE,legacySource:false,unresolved};
}
