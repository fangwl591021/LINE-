import { TRADE_CITIES } from './alliance-trade-routes.mjs?v=1';
import { normalizeLineContact } from './member-chat-line-contact.js';

const ROUTE = [
  [31,69.4],[38,70],[45,70.1],[52,70.1],[59,70.3],[66,69.8],[73,68.3],[77.1,64.3],
  [78.2,59],[78,53.3],[77.4,47.8],[76.8,42.4],[76.2,36.6],[75.4,31.3],[71.4,26.4],[65.3,23.5],
  [58.4,22.6],[51.4,22.4],[44.4,22.4],[37.5,22.4],[30.5,23.1],[24.2,26],[20.8,30.8],[20.1,36.3],
  [19.7,42],[19.5,47.8],[19.2,53.4],[19.3,59.2],[20.8,64.6],[24.8,68.1],[28,69]
];
const SHOP_STEPS = [7,14,21,28,0,5,10,12,16,18,24,26];
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const WAGON = new URL('../../assets/alliance-carriage-wagon-v2.webp',import.meta.url).href;
const WHEEL = new URL('../../assets/alliance-carriage-wheel-v2.webp',import.meta.url).href;
const AXIAL_HORSE = new URL('../../assets/alliance-carriage-horse-axial-v1.webp',import.meta.url).href;
const TROT_FRAMES = 4;
const PIPS = [[4],[2,6],[2,4,6],[0,2,6,8],[0,2,4,6,8],[0,2,3,5,6,8]];
const DICE_FRAME_MS = 80;
const DICE_FRAME_COUNT = 16;
const HEADING_VIEWS = [['right',-25],['up',-90],['left',-155],['down',90]];
const memory = new Map();
let active;

function element(tag,text='',className='') {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
}

function button(text,handler,className='') {
  const el = element('button',text,className);
  el.type = 'button';
  el.onclick = handler;
  return el;
}

function publicStoreUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol==='https:' && !url.username && !url.password) return url.href;
  } catch {}
  return '';
}

function storePhoto(imageUrl) {
  const url = publicStoreUrl(imageUrl);
  if (!url) return null;
  const photo = element('img','','carriage-store-photo');
  photo.src = url;
  photo.alt = '';
  photo.referrerPolicy = 'no-referrer';
  photo.addEventListener('error',()=>photo.remove(),{once:true});
  return photo;
}

function storeElectronicCard(shop,name) {
  const card = element('article','','carriage-store-card-content');
  const photo = storePhoto(shop.image_url);
  if (photo) card.append(photo);
  card.append(element('h3',name));
  if (shop.description) card.append(element('p',shop.description));
  if (shop.address) card.append(element('p',shop.address));
  const dial = String(shop.phone || '').replace(/[\s().-]/g,'');
  const address = String(shop.address || '').trim();
  const map = publicStoreUrl(shop.maps_url) || (address ? 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(address) : '');
  const contacts = element('div','','carriage-store-card-links');
  for (const [label,href] of [
    ['聯絡 LINE',normalizeLineContact(shop.line_url)],
    ['撥打電話',/^\+?\d{8,15}$/.test(dial) ? 'tel:'+dial : ''],
    ['店家網站',publicStoreUrl(shop.website_url)],
    ['查看地圖',map]
  ]) {
    if (!href) continue;
    const link = element('a',label);
    link.href = href;
    if (!href.startsWith('tel:')) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    contacts.append(link);
  }
  if (contacts.childElementCount) card.append(contacts);
  return card;
}

const point = (el,[x,y]) => { el.style.left = x+'%'; el.style.top = y+'%'; };
const keyFor = (owner,city) => 'alliance-carriage:v1:'+owner+':'+city;
const carriageScale = y => 0.73+y*0.003;

const routeIndex = step => (step+ROUTE.length)%ROUTE.length;
const turnFrom = (heading,base) => (heading-base+540)%360-180;

function curveCoordinate(before,from,to,after,t) {
  // Catmull–Rom passes through the original route points and rounds the bends between them.
  const startSlope = (to-before)/2;
  const endSlope = (after-from)/2;
  return from + t*(startSlope+t*(3*(to-from)-2*startSlope-endSlope+t*(2*(from-to)+startSlope+endSlope)));
}

function sampleRoad(ride,direction) {
  const path = [{point:ROUTE[ride[0]],length:0}];
  for (const index of ride.slice(1)) {
    const from = ROUTE[routeIndex(index-direction)], to = ROUTE[index];
    const before = ROUTE[routeIndex(index-2*direction)], after = ROUTE[routeIndex(index+direction)];
    for (let sample=1; sample<=8; sample++) {
      const t = sample/8;
      const next = from.map((value,axis)=>curveCoordinate(before[axis],value,to[axis],after[axis],t));
      const previous = path.at(-1);
      const length = previous.length + Math.hypot(next[0]-previous.point[0],(next[1]-previous.point[1])*1.25);
      path.push({point:next,length});
    }
  }
  return path;
}

function stateFor(owner,city) {
  const key = keyFor(owner,city);
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key) || 'null'); } catch {}
  saved ??= memory.get(key);
  return {
    seed:/^[0-9a-f]{16}$/.test(saved?.seed) ? saved.seed : '',
    step:Number.isInteger(saved?.step) && saved.step>=0 && saved.step<ROUTE.length ? saved.step : 0,
    direction:saved?.direction===-1 ? -1 : 1,
    dice:Array.isArray(saved?.dice) && saved.dice.length===2 && saved.dice.every(n=>Number.isInteger(n)&&n>=1&&n<=6) ? saved.dice : [1,1],
    visits:[...new Set((Array.isArray(saved?.visits)?saved.visits:[])
      .filter(id=>typeof id==='string'&&UUID.test(id)).map(id=>id.toLowerCase()))],
    stopId:typeof saved?.stopId==='string' && UUID.test(saved.stopId) ? saved.stopId : ''
  };
}

function save(owner,city,state) {
  const key = keyFor(owner,city);
  state.visits = [...new Set([...stateFor(owner,city).visits,...state.visits])];
  const copy = structuredClone(state);
  memory.set(key,copy);
  try { localStorage.setItem(key,JSON.stringify(copy)); } catch {}
}

export function countVisitedCarriageStores(owner) {
  if (!owner) return 0;
  const visits = TRADE_CITIES.flatMap(({id})=>stateFor(owner,id).visits);
  return new Set(visits.map(shopId=>shopId.toLowerCase())).size;
}

function carriageApiUrl(path,params) {
  const base = window.Config?.WORKER_URL || (typeof WORKER_URL==='undefined'?'':WORKER_URL);
  if (!base) throw Error('商城服務尚未載入。');
  const url = new URL(path,base);
  url.search = new URLSearchParams(params);
  return url;
}

async function requestCarriageJson(url,timeoutMs,{signal,...options}={}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort',abort,{once:true});
  const timer = setTimeout(abort,timeoutMs);
  try {
    const response = await fetch(url,{credentials:'omit',cache:'no-store',...options,signal:controller.signal});
    return {ok:response.ok,data:await response.json()};
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort',abort);
  }
}

export async function syncVisitedCarriageStores(owner,access) {
  const url = carriageApiUrl('/v1/alliance-quest/carriage-visits');
  async function exchange(visits) {
    const headers = {Authorization:'Bearer '+access};
    if (visits) headers['Content-Type'] = 'application/json';
    const {ok,data:result} = await requestCarriageJson(url,12000,{
      method:visits?'POST':'GET',headers,body:visits?JSON.stringify({visits}):undefined
    });
    if (!ok || result?.uid!==owner || !Array.isArray(result.visits)) throw Error('拜訪紀錄暫時無法同步。');
    return result.visits;
  }
  let synced = await exchange();
  const known = new Set(synced.map(visit=>visit.join(':')));
  const pending = TRADE_CITIES.flatMap(({id})=>stateFor(owner,id).visits
    .filter(shopId=>!known.has(id+':'+shopId)).map(shopId=>[id,shopId]));
  for (let start=0; start<pending.length; start+=96) synced = await exchange(pending.slice(start,start+96));
  for (const {id} of TRADE_CITIES) {
    const state = stateFor(owner,id);
    state.visits.push(...synced.filter(([city])=>city===id).map(([,shopId])=>shopId));
    if (state.visits.length) save(owner,id,state);
  }
  active?.dispatchEvent(new CustomEvent('carriage-visits-synced',{detail:owner}));
  const imported = new Set(synced.map(visit=>visit.join(':')));
  return {
    count:new Set(synced.map(([,shopId])=>shopId)).size,
    hasUnmatched:pending.some(visit=>!imported.has(visit.join(':')))
  };
}

async function catalog(params,signal) {
  const url = carriageApiUrl('/v1/store-shop',params);
  try {
    const {ok,data} = await requestCarriageJson(url,15000,{signal});
    if (ok && data?.success===true) return data;
  } catch {}
  throw Error('商城暫時無法讀取。');
}

function landmarkFor(stops,step) {
  const distance = stop => Math.min(routeIndex(stop.step-step),routeIndex(step-stop.step));
  return stops.reduce((closest,stop)=>distance(stop)<distance(closest)?stop:closest,stops[0]);
}

export function openAllianceCarriage({parent,opener,owner,cityId,isCurrent,onVisit}) {
  if (active?.open || !isCurrent()) return;
  const scene = active = element('dialog','','carriage-dialog');
  const life = new AbortController();
  const notifiedShops = new Set();
  scene.setAttribute('aria-label','馬車商路');
  const head = element('header','','carriage-header');
  const title = element('h2','馬車商路');
  head.append(button('‹ 商盟地圖',()=>scene.close()),title);
  const cities = element('nav','','carriage-cities');
  cities.setAttribute('aria-label','選擇城池');
  const progress = element('p','','carriage-progress');
  progress.setAttribute('role','status');
  const board = element('div','','carriage-board');
  const marker = element('div','','carriage-token');
  marker.setAttribute('role','img');
  marker.setAttribute('aria-label','馬車所在位置');
  const horse = element('span','','carriage-horse');
  new Image().src = AXIAL_HORSE;
  horse.style.setProperty('--carriage-axial-horse','url("'+AXIAL_HORSE+'")');
  const wagon = element('img','','carriage-wagon');
  wagon.src = WAGON;
  wagon.alt = '';
  const axialWagon = element('span','','carriage-wagon-axial');
  const wheels = ['rear','front'].map(side=>{
    const hub = element('span','','carriage-wheel carriage-wheel-'+side);
    const rim = element('img');
    rim.src = WHEEL;
    rim.alt = '';
    hub.append(rim);
    return hub;
  });
  marker.append(horse,...wheels,wagon,axialWagon);
  const dots = ROUTE.map(location=>{
    const dot = element('span','','carriage-dot');
    dot.setAttribute('aria-hidden','true');
    point(dot,location);
    board.append(dot);
    return dot;
  });
  const foot = element('footer','','carriage-footer');
  const status = element('p','','carriage-status');
  status.setAttribute('role','status');
  const controls = element('div','','carriage-controls');
  const dice = element('span','','carriage-dice');
  const diceFaces = Array.from({length:2},()=>{
    const die = element('span','','carriage-die');
    die.setAttribute('aria-hidden','true');
    for (let pip=0; pip<9; pip++) die.append(element('span'));
    dice.append(die);
    return die;
  });
  dice.setAttribute('role','img');
  const roll = button('擲骰前進',advance,'carriage-roll');
  const arrival = element('aside','','carriage-arrival');
  arrival.hidden = true;
  const shopName = element('p','','carriage-arrival-name');
  shopName.setAttribute('aria-live','polite');
  const visit = button('進入店家',()=>void browse(currentStop()),'carriage-primary');
  arrival.append(shopName,visit);
  const retry = button('重新載入店家',()=>void select(city));
  const shuffle = button('換一批店家',()=>void select(city,{rotate:true}));
  controls.append(dice,roll);
  board.append(marker,controls,arrival);
  foot.append(status,retry,shuffle);
  const main = element('div','','carriage-scroll');
  main.append(cities,progress,board);
  scene.append(head,main,foot);
  let city = TRADE_CITIES.find(route=>route.id===cityId) ?? TRADE_CITIES[0];
  let state, stops = [], loading, moving = false, generation = 0, shopDialog;
  let wheelAngle = 0;
  const current = () => scene.open && parent.open && isCurrent();
  const currentStop = () => stops.find(stop=>stop.shop.id===state?.stopId);
  const paintVisits = () => {
    state.visits = stateFor(owner,city.id).visits;
    progress.textContent = '已走訪 '+state.visits.length+' 家店';
  };
  scene.addEventListener('carriage-visits-synced',event=>{
    if (event.detail===owner && current()) paintVisits();
  },{signal:life.signal});

  function drawDice(values) {
    diceFaces.forEach((die,i)=>Array.from(die.children).forEach((pip,index)=>
      pip.classList.toggle('is-pip',PIPS[values[i]-1].includes(index))));
  }

  function showDice(values) {
    drawDice(values);
    dice.setAttribute('aria-label',values.join(' 加 ')+' 點');
  }

  async function animateDice(isActive) {
    // The first Richman roll swapped both faces every 80 ms and settled on the 16th frame.
    for (let frame=1; frame<=DICE_FRAME_COUNT; frame++) {
      await new Promise(resolve=>setTimeout(resolve,DICE_FRAME_MS));
      if (!isActive()) return false;
      if (frame<DICE_FRAME_COUNT) drawDice(diceFaces.map(()=>1+Math.floor(Math.random()*6)));
    }
    return true;
  }

  function paint() {
    const stop = currentStop();
    title.textContent = city.name+'馬車商路';
    paintVisits();
    showDice(state.dice);
    roll.disabled = moving || stops.length===0;
    shuffle.disabled = moving;
    const canEnter = Boolean(stop && !moving);
    arrival.hidden = !canEnter;
    shopName.textContent = canEnter ? stop.shop.name : '';
    for (const dot of dots) dot.classList.remove('is-shop');
    for (const stop of stops) dots[stop.step].classList.add('is-shop');
    for (const tab of cities.children) {
      const selected = tab.dataset.city===city.id;
      tab.setAttribute('aria-pressed',String(selected));
      tab.disabled = moving;
    }
    placeCarriage(ROUTE[state.step]);
    faceAlong(ROUTE[routeIndex(state.step-state.direction)],ROUTE[routeIndex(state.step+state.direction)]);
    if (!moving) horse.style.backgroundPositionX = '0%';
    dots.forEach((dot,index)=>dot.classList.toggle('is-current',index===state.step));
  }

  function placeCarriage(position,lift=0) {
    point(marker,position);
    marker.style.setProperty('--carriage-scale',carriageScale(position[1]));
    marker.style.setProperty('--carriage-lift',lift+'px');
  }

  function faceAlong(from,to) {
    const heading = Math.atan2((to[1]-from[1])*1.25,to[0]-from[0])*180/Math.PI;
    const [view,base] = HEADING_VIEWS.reduce((best,candidate)=>
      Math.abs(turnFrom(heading,candidate[1])) < Math.abs(turnFrom(heading,best[1])) ? candidate : best);
    if (marker.dataset.heading!==view) marker.dataset.heading = view;
    marker.style.setProperty('--carriage-turn',turnFrom(heading,base)+'deg');
  }

  async function select(choice,{rotate=false}={}) {
    if (!current() || moving) return;
    loading?.abort();
    const request = loading = new AbortController(), ticket = ++generation;
    city = choice;
    scene.dataset.city = city.id;
    state = stateFor(owner,city.id);
    if (rotate) state.stopId = '';
    if (!state.seed || rotate) state.seed = Array.from(crypto.getRandomValues(new Uint32Array(2)),n=>n.toString(16).padStart(8,'0')).join('');
    save(owner,city.id,state);
    stops = [];
    retry.hidden = true;
    shuffle.hidden = true;
    status.textContent = '正在安排沿途店家…';
    paint();
    marker.scrollIntoView({block:'nearest'});
    try {
      const result = await catalog({seed:state.seed},request.signal);
      if (!current() || ticket!==generation) return;
      const shops = new Map();
      for (const shop of result.shops || []) {
        if (shop.status==='active' && UUID.test(shop.id) && typeof shop.name==='string' && shop.name.trim()) shops.set(shop.id,shop);
      }
      stops = [...shops.values()].slice(0,SHOP_STEPS.length).map((shop,index)=>({step:SHOP_STEPS[index],shop}));
      status.textContent = stops.length ? '本局有 '+stops.length+' 家沿途店家。' : '目前沒有公開店家。';
      retry.hidden = stops.length>0;
      shuffle.hidden = shops.size<=SHOP_STEPS.length;
    } catch {
      if (!current() || ticket!==generation) return;
      status.textContent = '店家暫時無法載入，請重試。';
      retry.hidden = false;
    }
    paint();
  }

  async function glide(ride,direction,isActive) {
    const path = sampleRoad(ride,direction), length = path.at(-1).length;
    const duration = 420+length*24;
    const roadPixels = board.clientWidth/100;
    const wheelRadius = wheels[1].offsetWidth/2;
    const stride = marker.offsetWidth*0.43;
    const start = performance.now();
    let sample = 1, lastDistance = 0;
    while (isActive()) {
      const now = await new Promise(requestAnimationFrame);
      if (!isActive()) return false;
      const t = Math.max(0,Math.min(1,(now-start)/duration));
      const traveled = length*t*t*(3-2*t);
      while (sample<path.length-1 && path[sample].length<traveled) sample++;
      const from = path[sample-1], to = path[sample];
      const fraction = (traveled-from.length)/(to.length-from.length);
      const position = from.point.map((value,axis)=>value+(to.point[axis]-value)*fraction);
      faceAlong(path[Math.max(0,sample-2)].point,path[Math.min(path.length-1,sample+1)].point);
      const pixels = traveled*roadPixels;
      const stridePhase = pixels/stride;
      const cel = 1+Math.floor(stridePhase*TROT_FRAMES)%TROT_FRAMES;
      horse.style.backgroundPositionX = cel*25+'%';
      const radius = wheelRadius*carriageScale(position[1]);
      wheelAngle = (wheelAngle+(pixels-lastDistance)/radius*180/Math.PI)%360;
      marker.style.setProperty('--carriage-wheel-angle',wheelAngle+'deg');
      lastDistance = pixels;
      const lift = 0.5*Math.abs(Math.sin(stridePhase*2*Math.PI))*Math.sin(Math.PI*t);
      placeCarriage(position,lift);
      if (t===1) return true;
    }
    return false;
  }

  async function advance() {
    if (!current() || roll.disabled || moving) return;
    const ticket = generation;
    const isActive = () => current() && ticket===generation;
    moving = true;
    const values = Array.from(crypto.getRandomValues(new Uint32Array(2)),n=>n%6+1);
    const steps = values[0]+values[1];
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    state.stopId = '';
    paint();
    if (!reduced) {
      status.textContent = '擲骰中…';
      dice.setAttribute('aria-label','擲骰中');
      if (!await animateDice(isActive)) return;
    }
    state.dice = values;
    showDice(state.dice);
    status.textContent = '馬車前進 '+steps+' 步';
    const ride = Array.from({length:steps+1},(_,n)=>routeIndex(state.step+n*state.direction));
    const arrivalStep = ride.at(-1);
    if (!reduced && !await glide(ride,state.direction,isActive)) return;
    if (!isActive()) return;
    moving = false;
    state.step = arrivalStep;
    const stop = landmarkFor(stops,state.step);
    state.stopId = stop.shop.id;
    save(owner,city.id,state);
    status.textContent = state.visits.includes(stop.shop.id) ? '來過這家店，可以再次進入。' : '馬車已停靠。';
    paint();
  }

  async function browse(stop) {
    if (!current() || moving || shopDialog?.open || !stop || currentStop()!==stop) return;
    let returnFocus = document.activeElement;
    const shop = shopDialog = element('dialog','','carriage-dialog carriage-store');
    shop.setAttribute('aria-label',stop.shop.name);
    const request = new AbortController();
    const header = element('header','','carriage-header');
    const shopTitle = element('h2',stop.shop.name);
    header.append(button('‹ 返回商路',()=>shop.close()),shopTitle);
    const body = element('div','載入店面中…','carriage-store-body');
    const shopFoot = element('footer','','carriage-footer');
    const visitHint = element('p','完成走訪後可繼續擲骰。','carriage-visit-hint');
    visitHint.id = 'carriage-visit-hint';
    const actions = element('div','','carriage-visit-actions');
    const interestStatus = element('p','','carriage-interest-status');
    interestStatus.setAttribute('role','status');
    const interest = button('我有興趣',async ()=>{
      if (!canRead() || interest.disabled) return;
      const liff = window.liff;
      const token = liff?.isLoggedIn?.() && liff.getAccessToken?.();
      if (!token) {
        interestStatus.textContent = '請先用 LINE 登入，再通知店家。';
        return;
      }
      interest.disabled = true;
      interestStatus.textContent = '正在通知店家…';
      const sameSession = () => canRead() && liff.getAccessToken?.()===token;
      try {
        const url = carriageApiUrl('/v1/alliance-quest/store-interest',{shop:stop.shop.id});
        const {ok,data:result} = await requestCarriageJson(url,25000,{
          method:'POST',headers:{Authorization:'Bearer '+token},signal:request.signal
        });
        if (!sameSession()) return;
        if (ok && result?.success===true) {
          notifiedShops.add(stop.shop.id);
          interest.textContent = '已送出通知';
          interestStatus.textContent = '已透過 LINE 送出興趣通知。';
          return;
        }
        interestStatus.textContent = result?.error || '通知暫時無法確認，請再試一次。';
      } catch {
        if (sameSession()) interestStatus.textContent = '通知暫時無法確認，請再試一次。';
      } finally {
        if (sameSession()) interest.disabled = notifiedShops.has(stop.shop.id);
      }
    });
    interest.disabled = true;
    const done = button('完成走訪',()=>{
      if (!canRead() || done.disabled) return;
      done.disabled = true;
      state.visits.push(stop.shop.id);
      save(owner,city.id,state);
      onVisit?.();
      returnFocus = roll;
      shop.close();
      paint();
      status.textContent = '已走訪 '+stop.shop.name;
    },'carriage-primary');
    done.disabled = true;
    done.setAttribute('aria-describedby',visitHint.id);
    actions.append(interest,done);
    shopFoot.append(visitHint,actions,interestStatus);
    shop.append(header,body,shopFoot);
    const canRead = () => current() && shop.open;
    let storePopup;
    function openStorePopup(opener,title,card=false) {
      if (!canRead() || storePopup?.open) return null;
      const popup = storePopup = element('dialog','','carriage-dialog');
      if (card) popup.classList.add('carriage-store-card');
      popup.setAttribute('aria-label',title);
      const popupHeader = element('header','','carriage-header');
      const close = button(card?'×':'‹ 返回店面',()=>popup.close());
      const heading = element('h2',title);
      if (card) {
        close.setAttribute('aria-label','關閉電子名片');
        popupHeader.append(heading,close);
      } else popupHeader.append(close,heading);
      const host = element('div','','carriage-popup-body');
      popup.append(popupHeader,host);
      popup.addEventListener('close',()=>{
        popup.remove();
        if (storePopup!==popup) return;
        storePopup = null;
        if (canRead()) opener.focus({preventScroll:true});
      },{once:true});
      shop.append(popup);
      popup.showModal();
      return {host,isCurrent:()=>canRead() && popup.open};
    }
    async function openCatalogue(opener,productId='') {
      const view = openStorePopup(opener,productId ? '商品詳情' : '店內商品');
      if (!view) return;
      const {host,isCurrent} = view;
      try {
        await window.mountStorefrontPopup(host,stop.shop.id,isCurrent,productId);
      } catch {
        if (isCurrent()) host.textContent = '商城暫時無法載入，請返回店面再試。';
      }
    }
    shop.addEventListener('close',()=>{
      request.abort();
      if (storePopup?.open) storePopup.close();
      shop.remove();
      if (shopDialog===shop) shopDialog = null;
      if (current() && returnFocus?.isConnected && !returnFocus.disabled && !returnFocus.hidden) returnFocus.focus({preventScroll:true});
    },{once:true});
    document.body.append(shop);
    shop.showModal();
    try {
      const result = await catalog({shop:stop.shop.id},request.signal);
      if (!canRead()) return;
      const data = result.shop;
      if (data?.id!==stop.shop.id || data.status!=='active') throw Error('這家店暫時無法走訪。');
      shopTitle.textContent = data.name || stop.shop.name;
      const photo = storePhoto(data.image_url);
      body.replaceChildren();
      if (photo) body.append(photo);
      if (data.description) body.append(element('p',data.description));
      const products = Array.isArray(result.products)
        ? result.products.filter(product=>typeof product?.id==='string' && /^[A-Za-z0-9-]{1,80}$/.test(product.id))
        : [];
      if (products.length) {
        const list = element('ul','','carriage-products');
        for (const product of products) {
          const item = element('li');
          const viewProduct = button('',event=>void openCatalogue(event.currentTarget,product.id));
          viewProduct.append(element('span',product.title));
          if (Number.isSafeInteger(product.price_cents)) viewProduct.append(element('strong','NT$ '+(product.price_cents/100).toLocaleString('zh-TW')));
          viewProduct.append(element('span','查看商品','carriage-product-action'));
          item.append(viewProduct);
          list.append(item);
        }
        body.append(element('h3','商品與服務'),list);
        if (result.product_next) body.append(button('查看全部商品',event=>void openCatalogue(event.currentTarget)));
      } else {
        const viewCard = button('查看電子名片',()=>{
          const view = openStorePopup(viewCard,'店家電子名片',true);
          if (view) view.host.append(storeElectronicCard(data,shopTitle.textContent));
        },'carriage-primary');
        body.append(element('p','這家店目前沒有上架商品。','carriage-no-products'),viewCard);
      }
      done.disabled = false;
      interest.disabled = notifiedShops.has(stop.shop.id);
      if (interest.disabled) interest.textContent = '已送出通知';
    } catch (error) {
      if (canRead()) body.textContent = error.message || '店面暫時無法載入，請返回商路再試。';
    }
  }

  for (const route of TRADE_CITIES) {
    const tab = button(route.name,()=>void select(route));
    tab.dataset.city = route.id;
    cities.append(tab);
  }
  const closeWithParent = () => { if (scene.open) scene.close(); };
  parent.addEventListener('close',closeWithParent,{signal:life.signal,once:true});
  document.addEventListener('visibilitychange',()=>{
    if (!document.hidden && !current()) closeWithParent();
  },{signal:life.signal});
  scene.addEventListener('close',()=>{
    life.abort();
    loading?.abort();
    if (shopDialog?.open) shopDialog.close();
    scene.remove();
    if (active===scene) active = null;
    if (parent.open && isCurrent()) opener.focus({preventScroll:true});
  },{once:true});
  document.body.append(scene);
  scene.showModal();
  void select(city);
}
