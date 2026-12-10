// Bonus report: GET /v1/partner-contracts/bonus-report (routed through
// handlePartnerContracts in worker/partner-bonus-v2.mjs).
// Read-only. performanceMonth comes from worker/bonus-reporting.mjs.
// legacySource is always false: the old monthly-settlement source has not
// been established yet, and the frontend already shows that warning.
import {performanceMonthCase} from './bonus-reporting.mjs';
import {ShopError} from './store-shop.mjs';
const PAGE_SIZE=100;
const STATUSES=['review_required','frozen','payable','paid','reversed','service_ineligible','cancelled'];
const fail=(message,status=400)=>{throw new ShopError(message,status);};
const all=async(db,sql,...args)=>{const r=await db.prepare(sql).bind(...args).all();if(r.success===false||!Array.isArray(r.results))throw Error('Read failed');return r.results;};
const first=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).first())??null;
const monthOk=v=>v===''||/^20\d\d-(0[1-9]|1[0-2])$/.test(v);
function baseSelect(){
 const perf=performanceMonthCase(
  "CASE WHEN json_valid(c.facts_json) THEN json_extract(c.facts_json,'$.performanceReportingDate.month') END",
  'e.precision','e.value','c.confirmed_at','b.created_at');
 return `SELECT b.tx_id AS txId,b.order_id AS orderId,b.beneficiary_id AS memberId,b.bonus_type AS bonusType,b.amount,b.status,${perf} AS performanceMonth,b.created_at AS createdAt,b.updated_at AS updatedAt,b.settled_at AS settledAt,b.note,u.name AS memberName,u.member_number AS memberNumber
 FROM bonus_transactions b LEFT JOIN users u ON u.line_id=b.beneficiary_id
 LEFT JOIN partner_bonus_deal_confirmations c ON c.order_id=b.order_id
 LEFT JOIN partner_bonus_performance_date_events e ON e.order_id=b.order_id AND e.version=(SELECT MAX(x.version) FROM partner_bonus_performance_date_events x WHERE x.order_id=b.order_id)`;
}
function filtered(db,params){
 const mode=params.get('mode')||'summary';
 const basis=params.get('basis')||'performance';
 if(!['summary','details'].includes(mode))fail('報表模式不正確');
 if(basis!=='performance')fail('報表基準不正確');
 const month=params.get('month')||'';
 if(!monthOk(month))fail('月份格式不正確');
 const status=params.get('status');
 if(status!==null&&status!==''&&!STATUSES.includes(status))fail('獎金狀態不正確');
 const member=params.get('member')||'';
 const q=(params.get('q')||'').trim();
 let page=Number(params.get('page')||'1');
 if(!Number.isSafeInteger(page)||page<1)page=1;
 const where=['1=1'],args=[];
 if(month){where.push('performanceMonth=?');args.push(month);}
 if(status){where.push('status=?');args.push(status);}
 if(member){where.push('memberId=?');args.push(member);}
 if(q){where.push('(memberName LIKE ? OR memberNumber LIKE ? OR memberId LIKE ? OR orderId LIKE ? OR txId LIKE ?)');const like=`%${q}%`;args.push(like,like,like,like,like);}
 return {mode,month,status:status||'',member,q,page,where:where.join(' AND '),args};
}
export async function readBonusReport(db,params){
 const f=filtered(db,params);
 const inner=`SELECT * FROM (${baseSelect()}) WHERE ${f.where}`;
 const totalsRows=await all(db,`SELECT status,COUNT(*) AS count,COALESCE(SUM(amount),0) AS amount FROM (${inner}) GROUP BY status ORDER BY status`,...f.args);
 const totals=totalsRows.map(r=>({status:r.status,count:Number(r.count),amount:Number(r.amount)}));
 if(f.mode==='details'){
  const totalRow=await first(db,`SELECT COUNT(*) AS n FROM (${inner})`,...f.args);
  const total=Number(totalRow?.n||0);
  const rows=await all(db,`${inner} ORDER BY createdAt DESC,txId DESC LIMIT ? OFFSET ?`,...f.args,PAGE_SIZE,(f.page-1)*PAGE_SIZE);
  return {success:true,mode:'details',basis:'performance',month:f.month,rows:rows.map(r=>({...r,amount:Number(r.amount)})),totals,total,page:f.page,pageSize:PAGE_SIZE,legacySource:false};
 }
 const memberRows=await all(db,`SELECT DISTINCT memberId FROM (${inner}) ORDER BY memberId LIMIT ? OFFSET ?`,...f.args,PAGE_SIZE,(f.page-1)*PAGE_SIZE);
 const totalRow=await first(db,`SELECT COUNT(DISTINCT memberId) AS n FROM (${inner})`,...f.args);
 const total=Number(totalRow?.n||0);
 const members=memberRows.map(r=>r.memberId);
 let rows=[];
 if(members.length){
  const agg=await all(db,`SELECT memberId,memberName,memberNumber,status,COUNT(*) AS count,COALESCE(SUM(amount),0) AS amount FROM (${inner}) WHERE memberId IN (SELECT value FROM json_each(?)) GROUP BY memberId,status ORDER BY memberId,status`,...f.args,JSON.stringify(members));
  const byMember=new Map();
  for(const r of agg){
   if(!byMember.has(r.memberId))byMember.set(r.memberId,{memberId:r.memberId,memberName:r.memberName||'',memberNumber:r.memberNumber||'',count:0,statusAmounts:{}});
   const entry=byMember.get(r.memberId);entry.count+=Number(r.count);entry.statusAmounts[r.status]=Number(r.amount);
  }
  rows=members.map(id=>byMember.get(id)).filter(Boolean);
 }
 return {success:true,mode:'summary',basis:'performance',month:f.month,rows,totals,total,page:f.page,pageSize:PAGE_SIZE,legacySource:false};
}
