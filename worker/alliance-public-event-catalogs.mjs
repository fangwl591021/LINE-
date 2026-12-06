import { boundedText } from './partner-onboarding-ai.mjs';

const iEvents = 'https://ievents.iii.org.tw/';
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

async function publicPage(url,signal,fetcher) {
  const response = await fetcher(url,{
    redirect:'manual',signal:AbortSignal.any([signal,AbortSignal.timeout(3000)]),
    cf:{cacheEverything:true,cacheTtl:300}
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw Error('Public activity list unavailable');
  }
  return boundedText(response,600000);
}

export function publicEventTopic(query) {
  const compact = query.toLowerCase().replace(/\s/g,'').replace(/^(?:幫我|我想|請)?(?:找|搜尋|推薦)/,'').replace(/活動$/,'');
  return topics.find(topic=>topic.pattern.test(compact));
}

export async function readPublicNetworkingEvents(topic,today,signal,fetcher) {
  const url = new URL('https://kktix.com/events.atom');
  url.searchParams.set('search',topic.keyword);
  const sources = await Promise.allSettled([
    publicPage(url.href,signal,fetcher).then(readKktixListings),
    publicPage(iEvents,signal,fetcher).then(readIEventsListings)
  ]);
  const events = sources.flatMap(result=>result.status==='fulfilled'?result.value:[]);
  const relevant = events.filter(event=>event.date>=today && !notAnEvent.test(event.title+' '+event.description) &&
    topic.matches(event.title+' '+event.description));
  const unique = [...new Map(relevant.map(event=>[event.url,event])).values()];
  return unique.sort((a,b)=>a.date.localeCompare(b.date)).slice(0,5).map(({description,...event})=>({...event,reason:''}));
}
