// Portable interval-draw rules. No database, user IDs, tenant roles or remote service.
export const positions = 9;
export class RuleError extends Error {}
export function requireRule(ok, message='請檢查活動設定') {
  if (!ok) throw new RuleError(message);
}
function integer(value,min,max) {
  requireRule(Number.isSafeInteger(value) && min<=value && value<=max, '數字需為 '+min+' 至 '+max+' 的整數');
  return value;
}
function label(value) {
  requireRule(typeof value==='string' && value.trim().length && value.trim().length<=100,'請填寫名稱，最多 100 字');
  return value.trim().normalize('NFC');
}
export function randomBelow(bound) {
  const value = new Uint32Array(1);
  const limit = 4294967296 - 4294967296 % bound;
  do { crypto.getRandomValues(value); } while (value[0]>=limit);
  return value[0]%bound;
}
// Smart Menu's interval format uses a shuffled order of indexes into a prize pool.
// Each win consumes the next index. A miss consumes one attempt only.
export function buildCampaign(input,now,random=randomBelow) {
  const {starts,ends,expires,prizes} = input;
  requireRule([starts,ends,expires].every(Number.isSafeInteger) && starts>=0 && starts<ends &&
    ends>now && ends<=expires && expires<=8640000000000000,'請確認開始、結束與兌換期限');
  requireRule(Array.isArray(prizes)&&prizes.length>=1&&prizes.length<=10,'請設定 1 至 10 種獎品');
  const unlimited=input.unlimited===true;
  const chance=integer(input.winChancePercent,1,100);
  const pool=prizes.map(p=>{
    requireRule(['product','coupon','credit'].includes(p?.kind),'獎品類型錯誤');
    if(unlimited){
      requireRule(p.kind==='credit'&&p.quantity==null,'不限量僅適用按機率發放的購物金');
      const amount=integer(p.amount,1,10000);
      return {kind:p.kind,name:'購物金 '+amount+' 點',amount,percent:integer(p.percent,1,100)};
    }
    const quantity=integer(p.quantity,1,10000);
    if(p.kind==='credit'){
      const amount=integer(p.amount,1,10000);
      return {kind:p.kind,name:'購物金 '+amount+' 點',amount,quantity};
    }
    return {kind:p.kind,name:label(p.name),quantity};
  });
  requireRule(new Set(pool.map(p=>p.name)).size===pool.length,'重複獎品請合併數量');
  const campaign={title:label(input.title),starts,ends,expires,prizes:pool,
    attempts:integer(input.drawsPerMember,1,positions),chance};
  if(unlimited){
    requireRule(pool.reduce((sum,p)=>sum+p.percent,0)===chance,'獎項機率合計須等於中獎率');
    return {...campaign,order:{mode:'unlimited'}};
  }
  requireRule(pool.reduce((sum,p)=>sum+p.quantity,0)<=10000,'單場獎品合計最多 10,000 份');
  const order=pool.flatMap((p,i)=>Array(p.quantity).fill(i));
  for(let i=order.length-1;i>0;i--){
    const j=random(i+1);
    [order[i],order[j]]=[order[j],order[i]];
  }
  return {...campaign,order};
}
export function resolveDraw(campaign,position,won,random=randomBelow){
  integer(position,1,positions);
  if(campaign.order.mode==='unlimited'){
    // Percentages are absolute, with the tail of the range reserved for misses.
    let roll=random(100);
    for(const prize of campaign.prizes){
      if(roll<prize.percent)return prize;
      roll-=prize.percent;
    }
    return null;
  }
  requireRule(won<campaign.order.length,'紅包已抽完');
  return random(100)<campaign.chance ? campaign.prizes[campaign.order[won]] : null;
}
