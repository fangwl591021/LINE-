import { boundedText } from './partner-onboarding-ai.mjs';
import { activityDay, activityPlaces, matchesActivityPlace, normalizeActivityText, requestedActivityDays } from '../js/modules/alliance-event-criteria.mjs';

const iEvents = 'https://ievents.iii.org.tw/';
const accupass = 'https://www.accupass.com';
const taipeiTime = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const accupassCities = {
  'taipei city':'臺北市','new taipei city':'新北市','keelung city':'基隆市','taoyuan city':'桃園市',
  'hsinchu city':'新竹市','hsinchu county':'新竹縣','yilan county':'宜蘭縣','miaoli county':'苗栗縣',
  'taichung city':'臺中市','changhua county':'彰化縣','nantou county':'南投縣','yunlin county':'雲林縣',
  'chiayi city':'嘉義市','chiayi county':'嘉義縣','tainan city':'臺南市','kaohsiung city':'高雄市',
  'pingtung county':'屏東縣','hualien county':'花蓮縣','taitung county':'臺東縣','penghu county':'澎湖縣',
  'kinmen county':'金門縣','lienchiang county':'連江縣'
};
const commercial = /(?:商務|商業|產業|企業|創業|廠商).{0,12}(?:交流|媒合|小聚|座談)|(?:交流|媒合).{0,10}(?:產業|企業|商機)|商務交流|商機媒合/;
const networking = /人脈|產業交流|企業交流|商務交流|交流會|交流小聚|社群小聚|分組交流|專案媒合|跨域交流/;
const education = /課程|培訓|實作|工作坊|讀書會|講座|學習|教學|技術小聚|應用論壇/;
const topics = [
  {pattern:/^(?:商務交流|商業交流|商務人脈|創業交流|產業交流)$/,keyword:'產業交流',matches:value=>commercial.test(value)},
  {pattern:/^(?:ai學習|ai課程|ai工作坊|ai共學|生成式ai課程|人工智慧課程)$/,keyword:'AI課程',
    matches:value=>(/\bAI\b|人工智慧|ChatGPT|Gemini|生成式/i.test(value) && education.test(value))},
  {pattern:/^(?:人脈交流|拓展人脈|人脈聚會|人脈小聚|人脈)$/,keyword:'交流會',matches:value=>networking.test(value)}
];
const notAnEvent = /場地(?:出租|租借)|辦公室(?:出租|租賃)|黃金門牌|課程諮詢|已取消|取消舉辦|活動取消/;

function accupassRows(markup) {
  // Read the public page's serialized search cards as data. Never execute page scripts.
  const parts = [];
  for (const [,chunk] of markup.matchAll(/<script\b[^>]*>\s*self\.__next_f\.push\((\[[\s\S]*?\])\)\s*<\/script>/g)) {
    try {
      const [type,value] = JSON.parse(chunk);
      if (type===1 && typeof value==='string') parts.push(value);
    } catch { /* Ignore unrelated script records. */ }
  }
  for (const record of parts.join('').split('\n')) {
    if (!record.includes('"initialSearchedEvents"')) continue;
    let page;
    try { page = JSON.parse(record.slice(record.indexOf(':')+1)); } catch { continue; }
    const pending = [page];
    while (pending.length) {
      const value = pending.pop();
      if (!value || typeof value!=='object') continue;
      if (Array.isArray(value.initialSearchedEvents)) return value.initialSearchedEvents;
      for (const child of Object.values(value)) if (child && typeof child==='object') pending.push(child);
    }
  }
  throw Error('ACCUPASS public search cards unavailable');
}

function accupassListings(markup,now) {
  return accupassRows(markup).slice(0,40).flatMap(row=>{
    if (!row || row.isAD || row.isExternalLink || !/^\d{18,24}$/.test(row.eventIdNumber||'') ||
        /cancel/i.test(String(row.eventStatus||''))) return [];
    const title = typeof row.name==='string' ? row.name.trim().slice(0,150) : '';
    const start = Date.parse(row.startDateTime);
    if (!title || !Number.isFinite(start) || start<now) return [];
    const end = Date.parse(row.endDateTime);
    const date = activityDay(start);
    const time = taipeiTime.format(start)+(end>start && activityDay(end)===date?'–'+taipeiTime.format(end):'');
    const venue = typeof row.location==='string' ? row.location.trim().slice(0,150) : '';
    const city = venue.toLowerCase();
    const location = row.eventPlaceType==='Online' ? '線上' : (Object.hasOwn(accupassCities,city)?accupassCities[city]:venue);
    const description = Array.isArray(row.tags) ? row.tags.slice(0,10).map(tag=>typeof tag?.name==='string'?tag.name:'').join(' ') : '';
    return [{title,date,time,location,organizer:'',url:accupass+'/event/'+row.eventIdNumber,description}];
  });
}

function plain(markup='') {
  const entities = {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
  return markup.replace(/<[^>]*>/g,' ').replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,5}|#x[\da-f]{1,5});/gi,(entity,key)=>{
    if (!key.startsWith('#')) return entities[key.toLowerCase()]||entity;
    const code = key[1].toLowerCase()==='x' ? parseInt(key.slice(2),16) : Number(key.slice(1));
    return code>31 && code<=0x10ffff && !(code>=0xd800 && code<=0xdfff) ? String.fromCodePoint(code) : ' ';
  }).replace(/\s+/g,' ').trim();
}

function schedule(value) {
  const match = value.match(/\b(20\d\d)\/(\d\d)\/(\d\d)(?:\s+(\d\d:\d\d))?/);
  return match ? {date:`${match[1]}-${match[2]}-${match[3]}`,time:match[4]||''} : null;
}

function readKktixListings(markup) {
  if (!/<feed\b[^>]+xmlns="http:\/\/www\.w3\.org\/2005\/Atom"/i.test(markup)) throw Error('Invalid KKTIX feed');
  const events = [];
  for (const [,entry] of markup.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)) {
    const url = plain(entry.match(/<link\b[^>]*\bhref="([^"]+)"/i)?.[1]);
    if (!/^https:\/\/(?:[a-z\d-]+\.)?kktix\.(?:cc|com)\/events\/[a-z\d-]+$/i.test(url)) continue;
    const title = plain(entry.match(/<title>([\s\S]*?)<\/title>/i)?.[1]);
    const description = plain(entry.match(/<summary\b[^>]*>([\s\S]*?)<\/summary>/i)?.[1]);
    const content = entry.match(/<content\b[^>]*>([\s\S]*?)<\/content>/i)?.[1] || '';
    const time = schedule(plain(content));
    if (!time || !title) continue;
    const location = plain(content.match(/地點[：:]\s*([^\r\n]+)/)?.[1]);
    const organizer = plain(entry.match(/<author>\s*<name>([\s\S]*?)<\/name>/i)?.[1]);
    events.push({title,...time,url,location,organizer,description});
  }
  return events;
}

function readIEventsListings(markup) {
  const events = [];
  for (const [,card] of markup.matchAll(/<ul class="list-unstyled"[^>]*>([\s\S]*?)<\/ul>/gi)) {
    const links = [...card.matchAll(/<a href="(EventS\.aspx\?[^"]+)" class="title_xs_link"[^>]*>([\s\S]*?)<\/a>/gi)];
    if (links.length!==2 || links[0][1]!==links[1][1]) continue;
    const time = schedule(plain(links[1][2]));
    const title = plain(links[0][2]);
    const id = new URL(plain(links[0][1]),iEvents).searchParams.get('id');
    if (!time || !title || !/^\d{1,8}$/.test(id||'')) continue;
    const description = plain(card.match(/<li class="content_01"[^>]*>([\s\S]*?)<\/li>/i)?.[1]);
    events.push({title,...time,url:iEvents+'EventS.aspx?t=0&id='+id,location:'',organizer:'',description});
  }
  return events;
}

async function publicPage(url,signal,fetcher,timeout=3000,headers={}) {
  const response = await fetcher(url,{
    redirect:'manual',signal:AbortSignal.any([signal,AbortSignal.timeout(timeout)]),
    headers:{'Accept-Language':'zh-TW,zh;q=0.9',...headers},
    cf:{cacheEverything:true,cacheTtl:300}
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw Error('Public activity list unavailable');
  }
  return boundedText(response,600000);
}

function publicEventTopic(query) {
  const compact = query.toLowerCase().replace(/\s/g,'').replace(/^(?:幫我|我想|請)?(?:找|搜尋|推薦)/,'').replace(/活動$/,'');
  return topics.find(topic=>topic.pattern.test(compact));
}

export function publicActivityCriteria(query,now) {
  const value = normalizeActivityText(query);
  const days = requestedActivityDays(value,now);
  const {places,remaining} = activityPlaces(value.replace(days.phrase||/^$/,' '));
  return {places,days,topic:publicEventTopic(remaining.replace(/^(?:\s*的\s*)/,'').replace(/的(?=\s|$)/g,' '))};
}

export function matchesPublicActivity(event,{places,days}) {
  return (!days.from || (event.date>=days.from && event.date<=days.to)) &&
    matchesActivityPlace(places,event.location) && !notAnEvent.test(event.title+' '+(event.description||''));
}

function relevantEvents(events,criteria,now) {
  const today = activityDay(now);
  const relevant = events.filter(event=>event.date>=today && matchesPublicActivity(event,criteria) &&
    (!criteria.topic || criteria.topic.matches(event.title+' '+event.description)));
  return [...new Map(relevant.map(event=>[event.url,event])).values()].slice(0,8)
    .map(({description,...event})=>({...event,reason:''}));
}

export async function readPublicNetworkingEvents(query,criteria,now,signal,fetcher) {
  const {topic} = criteria;
  const search = new URL('/search',accupass);
  search.searchParams.set('q',query);
  const lookup = publicPage(search.href,signal,fetcher,4500,{
    Accept:'text/html','User-Agent':'PointsPassEvents/1.0 (+https://fangwl591021.github.io/LINE-/)'
  }).then(markup=>accupassListings(markup,now)).catch(()=>[]);
  const cancelFallback = new AbortController();
  let fallback;
  if (topic) {
    const backupSignal = AbortSignal.any([signal,cancelFallback.signal]);
    const feed = new URL('https://kktix.com/events.atom');
    feed.searchParams.set('search',topic.keyword);
    fallback = Promise.allSettled([publicPage(feed.href,backupSignal,fetcher).then(readKktixListings),
      publicPage(iEvents,backupSignal,fetcher).then(readIEventsListings)]);
  }
  const primary = relevantEvents(await lookup,criteria,now);
  if (primary.length) {
    cancelFallback.abort();
    return primary;
  }
  const sources = await fallback ?? [];
  const events = sources.flatMap(result=>result.status==='fulfilled'?result.value:[]);
  return relevantEvents(events.sort((a,b)=>a.date.localeCompare(b.date)),criteria,now);
}
