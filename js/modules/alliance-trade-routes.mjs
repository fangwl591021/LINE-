export const TRADE_CITIES = [
  {id:'wei',name:'魏・洛陽',flag:'魏旗'},
  {id:'shu',name:'蜀・成都',flag:'蜀旗'},
  {id:'wu',name:'吳・建業',flag:'吳旗'}
];

export const TRADE_VISIT_GOAL = 2;
const shopId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const memory = new Map();

function tradeKey(owner,city) {
  return 'alliance-trade-route:v1:'+owner+':'+city;
}

export function readTradeVisits(owner,city) {
  if (!owner) return new Set();
  const key = tradeKey(owner,city);
  let saved;
  try { saved = JSON.parse(window.localStorage.getItem(key) || 'null'); } catch {}
  const visits = new Set([...(memory.get(key) ?? []),...(Array.isArray(saved) ? saved : [])]
    .filter(id => typeof id==='string' && shopId.test(id)).map(id=>id.toLowerCase()));
  return new Set([...visits].slice(0,TRADE_VISIT_GOAL));
}

export function recordTradeVisit(owner,city,id) {
  const visits = readTradeVisits(owner,city);
  if (!owner || !shopId.test(id) || visits.size>=TRADE_VISIT_GOAL) return visits;
  visits.add(id.toLowerCase());
  const key = tradeKey(owner,city);
  memory.set(key,visits);
  try { window.localStorage.setItem(key,JSON.stringify([...visits])); } catch {}
  return visits;
}
