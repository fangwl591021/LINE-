const DAY = 86400000;
const cities = /(新北|台北|基隆|桃園|新竹|苗栗|台中|彰化|南投|雲林|嘉義|台南|高雄|屏東|宜蘭|花蓮|台東|澎湖|金門|連江|線上)(?:市|縣)?/g;
const regionalCities = {
  北部:['台北','新北','基隆','桃園','新竹','宜蘭'],
  中部:['苗栗','台中','彰化','南投','雲林'],
  南部:['嘉義','台南','高雄','屏東'],
  東部:['花蓮','台東']
};
const regions = /北部|北台灣|中部|中台灣|南部|南台灣|東部|東台灣/g;
export const normalizeActivityText = value => String(value??'').normalize('NFKC').replaceAll('臺','台').toLowerCase();
export const activityDay = instant => new Date(instant+8*3600000).toISOString().slice(0,10);

export function activityPlaces(query) {
  const explicit = [...query.matchAll(cities)].map(match=>match[1]);
  const regional = [...query.matchAll(regions)].flatMap(([region])=>regionalCities[region[0]+'部']);
  const places = explicit.some(place=>place!=='線上') ? explicit : [...explicit,...regional];
  return {places:[...new Set(places)],remaining:query.replace(regions,' ').replace(cities,' ')};
}

export function matchesActivityPlace(places,location,body='') {
  const venue = normalizeActivityText(location);
  return !places.length || places.some(place=>venue.includes(place) ||
    (place==='線上' && /線上|\bonline\b|zoom|google meet/.test(normalizeActivityText(body))));
}

export function requestedActivityDays(value,now) {
  const today = activityDay(now);
  const exact = value.match(/(?:(\d{4})[-/年])?(\d{1,2})[-/月](\d{1,2})(?:日)?/);
  if (exact) {
    const monthDay = exact[2].padStart(2,'0')+'-'+exact[3].padStart(2,'0');
    const year = exact[1] || Number(today.slice(0,4)) + Number(monthDay<today.slice(5));
    const day = year+'-'+monthDay;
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
