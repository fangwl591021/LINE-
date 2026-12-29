// Form values use Taipei wall time regardless of the browser's current time zone.
const pad=n=>String(n).padStart(2,'0');
const clean=value=>String(value??'').normalize('NFKC').trim();
export function formatTime(ms){
  const t=new Date(ms+28800000);
  return [t.getUTCFullYear(),pad(t.getUTCMonth()+1),pad(t.getUTCDate()),pad(t.getUTCHours())+':'+pad(t.getUTCMinutes())].join('/');
}
export function parseTime(value){
  const source=clean(value).replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)$/,'$1/$2/$3/$4:$5');
  const m=/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[T/]|\s+)\s*(\d{1,2}):(\d{2})(?::00)?$/.exec(source);
  if(!m)return NaN;
  const [year,month,day,hour,minute]=m.slice(1).map(Number);
  const ms=Date.UTC(year,month-1,day,hour,minute)-28800000;
  return formatTime(ms)===[year,pad(month),pad(day),pad(hour)+':'+pad(minute)].join('/')?ms:NaN;
}
const number=(v,max)=>{
  const s=clean(v).replace(/^([0-9]{1,3}(?:,[0-9]{3})+)$/,m=>m.replace(/,/g,''));
  return /^\d+$/.test(s)&&Number(s)>0&&Number(s)<=max?Number(s):null;
};
const name=v=>typeof v==='string'&&v.trim().length<=100?v.trim():'';
const time=v=>Number.isFinite(parseTime(v))?formatTime(parseTime(v)):'';
export function draftFields(raw,shop){
  if(!raw||!Array.isArray(raw.prizes)||raw.prizes.length>10||raw.overflow===true)
    throw Error('一場限 10 種獎品，請確認檔案只包含一場活動。');
  const draft={title:name(raw.title),starts:time(raw.starts),ends:time(raw.ends),expires:time(raw.expires),
    winChancePercent:number(clean(raw.winChancePercent).replace(/%$/,''),100),drawsPerMember:number(raw.drawsPerMember,9)};
  draft.prizes=raw.prizes.map(row=>{
    const kind=['product','coupon','credit'].includes(row?.kind)?row.kind:'';
    if(shop&&(kind==='credit'||row?.amount!=null&&clean(row.amount)))throw Error('店家只能提報商品與優惠券，請移除購物金後再匯入。');
    return {kind,name:kind==='credit'?'':name(row?.name),quantity:number(row?.quantity,10000),
      amount:kind==='credit'?number(row.amount,10000):null};
  });
  if(!Object.values(draft).some(v=>!Array.isArray(v)&&v)&&!draft.prizes.some(p=>p.name||p.amount))
    throw Error('找不到可帶入的活動或獎品，請換一份清楚的資料。');
  return draft;
}

// Only real prizes go into inventory. The engine rolls the win chance separately.
export function importFields(raw,shop,now){
  if(!Array.isArray(raw?.prizes)||raw.overflow)return draftFields(raw,shop);
  const prizes=[],misses=[];
  if(raw.missPercent!=null)misses.push(raw.missPercent);
  for(const p of raw.prizes){
    if(p?.kind==='credit'&&p.amount===0){
      if(p.percent==null)throw Error('0 點代表銘謝惠顧，請確認未中獎機率。');
      misses.push(p.percent);
    }else prizes.push(p);
  }
  if(misses.some(x=>!Number.isInteger(x)||x<0||x>100))throw Error('請確認銘謝惠顧的百分比。');
  const miss=misses.reduce((n,x)=>n+x,0);
  if(miss>=100)throw Error('活動至少要有 1% 的中獎機會。');
  if(misses.length&&raw.winChancePercent!=null&&raw.winChancePercent!==100-miss)
    throw Error('中獎率與銘謝惠顧合計應為 100%。');
  const draft=draftFields({...raw,prizes,starts:raw.startsNow?formatTime(now):raw.starts,
    winChancePercent:misses.length?100-miss:raw.winChancePercent},shop);
  if(raw.unlimited===true&&(shop||!prizes.length||prizes.some(p=>p.kind!=='credit'||p.percent==null)))
    throw Error('不限量適用於總管設定的點數紅包，請確認每個獎項的中獎機率。');
  if(!prizes.some(p=>p.percent!=null))return draft;
  if(prizes.some(p=>p.kind!=='credit'||p.quantity!=null))
    throw Error('商品、優惠券或已指定份數的獎品，請核對各獎項份數與整體中獎率。');
  if(prizes.some(p=>!Number.isInteger(p.amount)||p.amount<1||p.amount>10000||
    !Number.isInteger(p.percent)||p.percent<1||p.percent>100))
    throw Error('每個中獎紅包限 1 至 10,000 點，機率須為整數百分比。');
  const sum=prizes.reduce((s,p)=>s+p.percent,0);
  const chance=draft.winChancePercent??100;
  if(sum!==chance)throw Error('獎項比例合計 '+sum+'%，與中獎率 '+chance+'% 不符，請確認銘謝惠顧比例。');
  if(new Set(prizes.map(p=>p.amount)).size!==prizes.length)throw Error('相同點數請合併比例。');
  const gcd=(a,b)=>b?gcd(b,a%b):a;
  return {...draft,unlimited:raw.unlimited===true,expires:draft.expires||draft.ends,winChancePercent:chance,drawsPerMember:draft.drawsPerMember??1,
    prizes:prizes.map(({amount,percent})=>({kind:'credit',amount,percent})),
    step:100/prizes.reduce((d,p)=>gcd(d,p.percent),100)};
}

export const columns=['活動名稱','開始','截止','兌換期限','中獎率 (%)','每人抽幾次','獎品類型','獎品名稱及使用條件','份數','每份購物金'];
const aliases=[
  ['活動名稱','活動標題'],['開始','開始時間','活動開始','活動開始時間'],['截止','截止時間','活動截止','結束時間','活動結束時間'],
  ['兌換期限','兌換截止','兌換截止時間','核銷期限'],['中獎率','中獎機率'],['每人抽幾次','抽獎次數','每人次數','每人抽獎次數'],
  ['獎品類型','類型','獎項類別'],['獎品名稱及使用條件','獎品','獎項','獎品名稱','品名','獎項名稱'],['份數','數量','獎品數量'],['每份購物金','購物金','購物金點數','每份點數']
];
const header=v=>aliases.findIndex(a=>a.includes(clean(v).replace(/[\s()%]/g,'')));
const kindOf=v=>({優惠券:'coupon',折價券:'coupon',商品:'product',實體商品:'product',購物金:'credit'})[clean(v)];
// Non-standard sheets are offered to the AI only after a separate confirmation.
export function readTable(rows){
  const keys=rows[0]?.map(header)||[];
  if(!keys.includes(8)||!keys.includes(6)||!keys.some(i=>i===7||i===9)||keys.includes(-1))return null;
  if(new Set(keys).size!==keys.length)throw Error('欄位名稱重複，請使用範例表格。');
  const meta=Array(6).fill(''),prizes=[];
  for(const row of rows.slice(1)){
    if(row.length>keys.length&&row.slice(keys.length).some(clean))return null;
    const val=i=>clean(row[keys.indexOf(i)]);
    for(let i=0;i<6;i++){
      const v=val(i);
      if(v&&meta[i]&&v!==meta[i])throw Error('活動資料不一致，請一次匯入一場。');
      if(v)meta[i]=v;
    }
    if([6,7,8,9].some(val)){
      const kind=kindOf(val(6));
      if(!kind||kind!=='credit'&&val(9))return null;
      prizes.push({kind,name:val(7),quantity:val(8),amount:val(9)});
    }
  }
  const [title,starts,ends,expires,winChancePercent,drawsPerMember]=meta;
  return {title,starts,ends,expires,winChancePercent,drawsPerMember,prizes};
}
