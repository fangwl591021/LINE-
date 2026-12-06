const DAY = 86400000;
const timeFormat = new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',dateStyle:'medium',timeStyle:'short'});
const regions = /(新北|台北|基隆|桃園|新竹|苗栗|台中|彰化|南投|雲林|嘉義|台南|高雄|屏東|宜蘭|花蓮|台東|澎湖|金門|連江|線上)(?:市|縣)?/g;
const normalize = value => String(value??'').normalize('NFKC').replaceAll('臺','台').toLowerCase();
const taipeiDay = instant => new Date(instant+8*3600000).toISOString().slice(0,10);

function eventInstant(value) {
  const time = String(value??'').trim().replaceAll('/','-').replace(' ','T');
  if (!time) return NaN;
  if (/(?:Z|[+-]\d\d:\d\d)$/i.test(time)) return Date.parse(time);
  return Date.parse((time.includes('T') ? time : time+'T00:00')+'+08:00');
}

function requestedDays(value,now) {
  const today = taipeiDay(now);
  const exact = value.match(/(?:(\d{4})[-/年])?(\d{1,2})[-/月](\d{1,2})(?:日)?/);
  if (exact) {
    const monthDay = `${exact[2].padStart(2,'0')}-${exact[3].padStart(2,'0')}`;
    const year = exact[1] || Number(today.slice(0,4)) + Number(monthDay<today.slice(5));
    const day = `${year}-${monthDay}`;
    return {phrase:exact[0],from:day,to:day};
  }
  const phrase = value.match(/今天|明天|後天|(?:這|本|下)週末|週末|(?:這|本|下)(?:個)?(?:星期|禮拜|週|月)/)?.[0];
  if (!phrase) return {};
  const day = new Date(today+'T00:00:00Z');
  let from = day.getTime(),to = from;
  if (phrase.endsWith('月')) {
    const month = day.getUTCMonth()+(phrase.startsWith('下')?1:0);
    from = Date.UTC(day.getUTCFullYear(),month,1);
    to = Date.UTC(day.getUTCFullYear(),month+1,0);
  } else if (phrase.endsWith('天')) {
    from += DAY*['今天','明天','後天'].indexOf(phrase);
    to = from;
  } else {
    from -= ((day.getUTCDay()+6)%7)*DAY;
    if (phrase.startsWith('下')) from += 7*DAY;
    to = from+6*DAY;
    if (phrase.endsWith('週末')) from += 5*DAY;
  }
  return {phrase,from:new Date(from).toISOString().slice(0,10),to:new Date(to).toISOString().slice(0,10)};
}

export function findAdvisorActivities(events,question,now=Date.now()) {
  const value = normalize(question);
  const days = requestedDays(value,now);
  const places = [...value.matchAll(regions)].map(match=>match[1]);
  const terms = value.replace(days.phrase||/^$/,' ').replace(regions,' ')
    .replace(/請幫我|有沒有|我想|尋找|想找|推薦|請問|找|參加|有哪些|活動|近期|最近|在|的|附近|市區|[縣市](?=\s|$)/g,' ')
    .replace(/(交流聯誼|人脈交流|交流|聯誼|人脈|聚會|茶會)(?=\s|$)/g,' $1 ')
    .split(/[\s\p{P}\p{S}]+/u).filter(Boolean).slice(0,10);
  const matchesTerm = (body,term) => body.includes(term) ||
    (/^(交流|人脈|聯誼|交流聯誼|人脈交流)$/.test(term) && /交流|人脈|聯誼|聚會|媒合|茶會|商會|聚餐/.test(body));
  return events.flatMap(event=>{
    const start = eventInstant(event.startsAt),end = eventInstant(event.endsAt);
    if (!event.id || !event.title || !Number.isFinite(start) || (Number.isFinite(end)?end<now:taipeiDay(start)<taipeiDay(now))) return [];
    const day = taipeiDay(start);
    const venue = normalize(event.location);
    const searchable = normalize([event.title,event.category,event.description,event.location].join(' '));
    if ((days.from && (day<days.from || day>days.to)) ||
        (places.length && !places.some(place=>venue.includes(place) || (place==='線上' && /線上|zoom|google meet/.test(searchable)))) ||
        !terms.every(term=>matchesTerm(searchable,term))) return [];
    return [{...event,start}];
  }).sort((a,b)=>a.start-b.start).slice(0,12);
}

async function searchPlatform(question,signal) {
  const [member,publicEvents] = await Promise.allSettled([
    window.readAdvisorMemberEvents?.(signal),
    window.readAdvisorPublicActivities?.()
  ]);
  const sources = [member,publicEvents].filter(result=>result.status==='fulfilled' && Array.isArray(result.value));
  if (!sources.length) throw Error('站內活動暫時無法載入，請稍後再試。');
  const events = [
    ...(Array.isArray(member.value)?member.value.filter(event=>event.status==='active').map(event=>({...event,source:'member'})):[]),
    ...(Array.isArray(publicEvents.value)?publicEvents.value.map(event=>({...event,source:'platform'})):[])
  ];
  return {events:findAdvisorActivities(events,question),partial:sources.length<2};
}

async function searchWeb(query,controller) {
  const token = window.liff?.isLoggedIn?.() && window.liff.getAccessToken?.();
  const base = window.Config?.WORKER_URL || window.WORKER_URL || window.Config?.API_URL;
  if (!token || !base) throw Error('請從 LINE 重新登入後，再搜尋網路活動。');
  const timer = setTimeout(()=>controller.abort(),20000);
  try {
    const response = await fetch(new URL('/v1/alliance-quest/events/web',base),{
      method:'POST',credentials:'omit',cache:'no-store',signal:controller.signal,
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({query})
    });
    const data = await response.json();
    if (!response.ok || !Array.isArray(data.events)) throw Error(data.error||'網路活動暫時無法搜尋。');
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function appendText(parent,tag,text) {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}

function resultCard(event,web,box,parent,isCurrent) {
  const card = document.createElement('article');
  card.className = 'market-advisor-event';
  appendText(card,'strong',event.title);
  const time = web ? [event.date,event.time].filter(Boolean).join(' ') : timeFormat.format(event.start);
  appendText(card,'p',[time,event.location,event.organizer||event.organizerName].filter(Boolean).join(' · '));
  if (event.reason) appendText(card,'p',event.reason);
  if (web) {
    const url = new URL(event.url);
    if (url.protocol!=='https:' || url.username || url.password) return card;
    const link = appendText(card,'a','活動原頁 · '+url.hostname);
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  } else {
    const open = appendText(card,'button','查看活動');
    open.type = 'button';
    open.onclick = () => {
      if (!isCurrent() || !box.open) return;
      if (event.source==='member') {
        window.openMemberEvents?.('catalog',event.id,{title:'站內交流活動',parent:box,opener:open});
        return;
      }
      if (typeof window.openActivityDetail!=='function') return;
      parent.addEventListener('close',() => window.openActivityDetail(event.id),{once:true});
      box.close();
      parent.close();
    };
  }
  return card;
}

export function advisorEventSearch({box,parent,isCurrent}) {
  const panel = document.createElement('section');
  panel.className = 'market-advisor-search';
  appendText(panel,'h4','找交流活動');
  const form = appendText(panel,'form','');
  const label = appendText(form,'label','想找什麼樣的交流活動？');
  const input = appendText(label,'textarea','');
  input.placeholder = '例如：下週台北的 AI 創業交流';
  input.maxLength = 120;
  input.rows = 2;
  const buttons = appendText(form,'div','');
  buttons.className = 'market-actions';
  const platform = appendText(buttons,'button','找站內活動');
  platform.type = 'submit';
  platform.className = 'market-primary';
  const web = appendText(buttons,'button','搜尋網路活動');
  web.type = 'button';
  const note = appendText(form,'small','站內可留白查看近期場次。網路搜尋會使用此欄文字。');
  input.setAttribute('aria-describedby','market-advisor-event-note');
  note.id = 'market-advisor-event-note';
  const status = appendText(panel,'p','');
  status.setAttribute('role','status');
  status.className = 'market-advisor-search-status';
  const sources = appendText(panel,'div','');
  sources.className = 'market-advisor-event-sources';
  const results = appendText(panel,'div','');
  results.className = 'market-advisor-event-results';
  let pending;

  function clear() {
    pending?.abort();
    pending = null;
    platform.disabled = web.disabled = false;
    platform.removeAttribute('aria-busy');
    web.removeAttribute('aria-busy');
    results.replaceChildren();
    sources.replaceChildren();
    status.textContent = '';
  }

  async function find(useWeb) {
    if (!isCurrent() || !box.open) return;
    clear();
    const query = input.value.trim();
    if (useWeb && query.length<2) {
      status.textContent = '請先輸入活動主題、地區或日期。';
      input.focus();
      return;
    }
    if (useWeb) {
      const publicQuery = query.replace(/(?:https?:\/\/|www\.)\S+|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\bU[0-9a-f]{32}\b|(?:\+886[\s-]?|0)9(?:[\s-]?\d){8}/gi,' ').trim();
      if (publicQuery) {
        const url = new URL('https://www.accupass.com/search');
        url.searchParams.set('q',publicQuery);
        const link = appendText(sources,'a','到 ACCUPASS 活動通搜尋');
        link.href = url.href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
    }
    const controller = pending = new AbortController();
    const trigger = useWeb ? web : platform;
    trigger.disabled = true;
    trigger.setAttribute('aria-busy','true');
    status.textContent = useWeb ? '正在搜尋網路上的交流活動…' : '正在查詢站內交流活動…';
    const current = () => pending===controller && box.open && isCurrent();
    try {
      const {events,partial} = await (useWeb?searchWeb(query,controller):searchPlatform(query,controller.signal));
      if (!current()) return;
      const cards = events.map(event=>resultCard(event,useWeb,box,parent,isCurrent));
      results.replaceChildren(...cards);
      const coverage = partial ? (useWeb?'部分網路來源暫時無法讀取。':'部分站內活動暫時無法讀取。') : '';
      status.textContent = cards.length
        ? coverage+`找到 ${cards.length} 場${useWeb?'網路':'站內'}活動。`
        : coverage+(useWeb?'目前未取得可確認的場次，可查看活動通的結果。':'目前找不到符合條件的活動。可調整地區、時間或關鍵字。');
    } catch (error) {
      if (current()) status.textContent = ['TimeoutError','AbortError'].includes(error.name)
        ? '搜尋逾時，請稍後再試。' : (error.message||'搜尋暫時無法完成。');
    } finally {
      if (pending===controller) {
        pending = null;
        trigger.disabled = false;
        trigger.removeAttribute('aria-busy');
      }
    }
  }
  form.onsubmit = event => { event.preventDefault(); void find(false); };
  web.onclick = () => void find(true);
  input.addEventListener('input',clear);
  box.addEventListener('close',clear,{once:true});
  return panel;
}
