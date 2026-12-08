import { TRADE_CITIES, TRADE_VISIT_GOAL } from './alliance-trade-routes.mjs?v=1';

const ROUTE = [
  [28,91],[34,88],[39,84],[42,80],[39,78],[37,75],[41,73],[48,70],
  [52,67],[51,64],[44,61],[37,58],[35,56],[37,53],[42,51],[46,49],
  [52,46],[58,45],[64,44],[67,41],[69,38],[65,37],[59,35],[51,33],
  [43,33],[37,31],[35,29],[39,27],[46,24],[52,23],[60,21]
];
const DESTINATIONS = [
  {step:6,x:84,y:69}, {step:12,x:17,y:48}, {step:19,x:83,y:36},
  {step:24,x:57,y:23}, {step:27,x:16,y:18}
];
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const IMAGE = new URL('../../assets/alliance-carriage-token-v1.webp',import.meta.url).href;
const PIPS = [[4],[2,6],[2,4,6],[0,2,6,8],[0,2,4,6,8],[0,2,3,5,6,8]];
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

const point = (el,[x,y]) => { el.style.left = x+'%'; el.style.top = y+'%'; };
const keyFor = (owner,city) => 'alliance-carriage:v1:'+owner+':'+city;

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
    visits:[...new Set((Array.isArray(saved?.visits)?saved.visits:[]).filter(id=>typeof id==='string'&&UUID.test(id)))].slice(0,TRADE_VISIT_GOAL),
    arrived:Boolean(saved?.arrived)
  };
}

function save(owner,city,state) {
  const key = keyFor(owner,city), copy = structuredClone(state);
  memory.set(key,copy);
  try { localStorage.setItem(key,JSON.stringify(copy)); } catch {}
}

export function carriageVisitCount(owner,cityId) {
  return owner ? stateFor(owner,cityId).visits.length : 0;
}

async function catalog(params,signal) {
  const base = window.Config?.WORKER_URL || (typeof WORKER_URL==='undefined'?'':WORKER_URL);
  if (!base) throw Error('商城服務尚未載入。');
  const url = new URL('/v1/store-shop',base);
  url.search = new URLSearchParams(params);
  const response = await fetch(url,{credentials:'omit',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
  if (!response.ok) throw Error('商城暫時無法讀取。');
  const json = await response.json();
  if (json.success!==true) throw Error('商城暫時無法讀取。');
  return json;
}

function landmarkFor(stops,step) {
  const distance = x => Math.abs(x.step-step);
  return stops.reduce((closest,stop)=>distance(stop)<distance(closest)?stop:closest,stops[0]);
}

export function openAllianceCarriage({parent,opener,owner,cityId,isCurrent,onReturn}) {
  if (active?.open || !isCurrent()) return;
  const scene = active = element('dialog','','carriage-dialog');
  const life = new AbortController();
  scene.setAttribute('aria-label','馬車商路');
  const head = element('header','','carriage-header');
  const title = element('h2','馬車商路');
  head.append(button('‹ 商盟地圖',()=>scene.close()),title);
  const cities = element('nav','','carriage-cities');
  cities.setAttribute('aria-label','選擇城池');
  const progress = element('p','','carriage-progress');
  progress.setAttribute('role','status');
  const board = element('div','','carriage-board');
  const marker = element('img','','carriage-token');
  marker.src = IMAGE;
  marker.alt = '馬車所在位置';
  const dots = ROUTE.map(location=>{
    const dot = element('span','','carriage-dot');
    dot.setAttribute('aria-hidden','true');
    point(dot,location);
    board.append(dot);
    return dot;
  });
  const pins = element('div','','carriage-pins');
  board.append(pins,marker);
  const foot = element('footer','','carriage-footer');
  const status = element('p','','carriage-status');
  status.setAttribute('role','status');
  const controls = element('div','','carriage-actions');
  const dice = element('span','','carriage-dice');
  const diceFaces = Array.from({length:2},()=>{
    const die = element('span','','carriage-die');
    die.setAttribute('aria-hidden','true');
    for (let pip=0; pip<9; pip++) die.append(element('span'));
    dice.append(die);
    return die;
  });
  dice.setAttribute('role','img');
  const roll = button('擲骰前進',advance,'carriage-primary');
  const visit = button('走訪店家',()=>void browse(currentStop()),'carriage-primary');
  const retry = button('重新載入店家',()=>void select(city));
  controls.append(dice,roll,visit,retry);
  foot.append(status,controls);
  const main = element('div','','carriage-scroll');
  main.append(cities,progress,board);
  scene.append(head,main,foot);
  let city = TRADE_CITIES.find(route=>route.id===cityId) ?? TRADE_CITIES[0];
  let state, stops = [], loading, moving = false, generation = 0, shopDialog, completed;
  const current = () => scene.open && parent.open && isCurrent();
  const currentStop = () => state?.arrived ? landmarkFor(stops,state.step) : undefined;

  function paint() {
    const count = state.visits.length, finished = count===TRADE_VISIT_GOAL;
    const stop = currentStop();
    title.textContent = city.name+'馬車商路';
    progress.textContent = finished ? city.flag+'已點亮' : '已走訪 '+count+'／'+TRADE_VISIT_GOAL+' 家店';
    progress.classList.toggle('is-lit',finished);
    diceFaces.forEach((die,i)=>Array.from(die.children).forEach((pip,index)=>
      pip.classList.toggle('is-pip',PIPS[state.dice[i]-1].includes(index))));
    dice.setAttribute('aria-label',state.dice.join(' 加 ')+' 點');
    roll.disabled = moving || finished || stops.length<TRADE_VISIT_GOAL;
    visit.hidden = !stop || moving || finished || state.visits.includes(stop.shop.id);
    for (const tab of cities.children) {
      const selected = tab.dataset.city===city.id;
      const done = carriageVisitCount(owner,tab.dataset.city)===TRADE_VISIT_GOAL;
      tab.classList.toggle('is-lit',done);
      tab.setAttribute('aria-label',tab.textContent+(done?'，已點亮城旗':''));
      tab.setAttribute('aria-pressed',String(selected));
      tab.disabled = moving;
    }
    point(marker,ROUTE[state.step]);
    dots.forEach((dot,index)=>dot.classList.toggle('is-current',index===state.step));
    for (const pin of pins.children) {
      const reached = stop?.shop.id===pin.dataset.shop;
      const done = state.visits.includes(pin.dataset.shop);
      pin.disabled = !reached || moving || done || finished;
      pin.classList.toggle('is-here',reached);
      pin.classList.toggle('is-visited',done);
    }
  }

  async function select(choice) {
    if (!current() || moving) return;
    loading?.abort();
    const request = loading = new AbortController(), ticket = ++generation;
    city = choice;
    scene.dataset.city = city.id;
    state = stateFor(owner,city.id);
    if (!state.seed) state.seed = Array.from(crypto.getRandomValues(new Uint32Array(2)),n=>n.toString(16).padStart(8,'0')).join('');
    save(owner,city.id,state);
    stops = [];
    pins.replaceChildren();
    retry.hidden = true;
    status.textContent = '正在安排沿途店家…';
    paint();
    marker.scrollIntoView({block:'nearest'});
    try {
      const result = await catalog({seed:state.seed},request.signal);
      if (!current() || ticket!==generation) return;
      const shops = new Map();
      for (const shop of result.shops || []) {
        if (shop.status==='active' && UUID.test(shop.id) && typeof shop.name==='string' && shop.name.trim()) shops.set(shop.id,shop);
        if (shops.size===DESTINATIONS.length) break;
      }
      stops = [...shops.values()].map((shop,index)=>({...DESTINATIONS[index],shop}));
      for (const stop of stops) {
        const pin = button(stop.shop.name,()=>void browse(stop),'carriage-pin');
        pin.dataset.shop = stop.shop.id;
        point(pin,[stop.x,stop.y]);
        pins.append(pin);
      }
      status.textContent = state.visits.length===TRADE_VISIT_GOAL ? '這座城已完成，可以選擇另一座城。' :
        stops.length<TRADE_VISIT_GOAL ? '目前公開店家不足兩家，請稍後再試。' : '擲骰讓馬車沿商路前進。';
      retry.hidden = stops.length>=TRADE_VISIT_GOAL;
    } catch {
      if (!current() || ticket!==generation) return;
      status.textContent = '店家暫時無法載入，請重試。';
      retry.hidden = false;
    }
    paint();
  }

  async function advance() {
    if (!current() || roll.disabled || moving) return;
    const ticket = generation;
    moving = true;
    state.dice = Array.from(crypto.getRandomValues(new Uint32Array(2)),n=>n%6+1);
    const steps = state.dice[0]+state.dice[1];
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    state.arrived = false;
    status.textContent = '馬車前進 '+steps+' 步';
    paint();
    for (let n=0; n<steps; n++) {
      if (!current() || ticket!==generation) return;
      if (!ROUTE[state.step+state.direction]) state.direction *= -1;
      const before = ROUTE[state.step];
      state.step += state.direction;
      marker.classList.toggle('is-going-left',ROUTE[state.step][0]<before[0]);
      if (!reduced) {
        point(marker,ROUTE[state.step]);
        await new Promise(resolve=>setTimeout(resolve,138));
      }
    }
    if (!current() || ticket!==generation) return;
    moving = false;
    state.arrived = true;
    save(owner,city.id,state);
    const stop = currentStop();
    status.textContent = state.visits.includes(stop.shop.id) ? '已走訪 '+stop.shop.name+'，可以繼續擲骰。' : '停靠 '+stop.shop.name;
    paint();
    marker.scrollIntoView({block:'nearest'});
  }

  async function browse(stop) {
    if (!current() || moving || shopDialog?.open || currentStop()!==stop || !stop ||
        state.visits.length>=TRADE_VISIT_GOAL || state.visits.includes(stop.shop.id)) return;
    const focus = document.activeElement;
    const shop = shopDialog = element('dialog','','carriage-dialog carriage-store');
    shop.setAttribute('aria-label',stop.shop.name);
    const request = new AbortController();
    const header = element('header','','carriage-header');
    const shopTitle = element('h2',stop.shop.name);
    header.append(button('‹ 返回商路',()=>shop.close()),shopTitle);
    const body = element('div','載入店面中…','carriage-store-body');
    const shopFoot = element('footer','','carriage-footer');
    const done = button(state.visits.length+1===TRADE_VISIT_GOAL ? '點亮'+city.flag+'並回商盟地圖' : '完成走訪',()=>{
      if (!canRead() || done.disabled) return;
      done.disabled = true;
      const recorded = stateFor(owner,city.id).visits;
      state.visits = [...new Set([...recorded,...state.visits,stop.shop.id])].slice(0,TRADE_VISIT_GOAL);
      save(owner,city.id,state);
      shop.close();
      paint();
      if (state.visits.length===TRADE_VISIT_GOAL) {
        completed = city;
        scene.close();
      } else {
        status.textContent = '已走訪 '+stop.shop.name;
        roll.focus({preventScroll:true});
      }
    },'carriage-primary');
    done.disabled = true;
    shopFoot.append(done);
    shop.append(header,body,shopFoot);
    const canRead = () => current() && shop.open;
    shop.addEventListener('close',()=>{
      request.abort();
      shop.remove();
      if (shopDialog===shop) shopDialog = null;
      if (current() && focus?.isConnected && !focus.disabled && !focus.hidden) focus.focus({preventScroll:true});
    },{once:true});
    document.body.append(shop);
    shop.showModal();
    try {
      const result = await catalog({shop:stop.shop.id},request.signal);
      if (!canRead()) return;
      const data = result.shop;
      if (data?.id!==stop.shop.id || data.status!=='active') throw Error('這家店暫時無法走訪。');
      shopTitle.textContent = data.name || stop.shop.name;
      const photo = element('img','','carriage-store-photo');
      try {
        const url = new URL(data.image_url);
        if (url.protocol==='https:' && !url.username && !url.password) {
          photo.src = url.href; photo.alt = ''; photo.referrerPolicy = 'no-referrer';
          photo.addEventListener('error',()=>photo.remove(),{once:true});
        }
      } catch {}
      body.replaceChildren();
      if (photo.hasAttribute('src')) body.append(photo);
      if (data.description) body.append(element('p',data.description));
      if (Array.isArray(result.products) && result.products.length) {
        const list = element('ul','','carriage-products');
        for (const product of result.products) {
          const item = element('li',product.title);
          if (Number.isSafeInteger(product.price_cents)) item.append(element('strong','NT$ '+(product.price_cents/100).toLocaleString('zh-TW')));
          list.append(item);
        }
        body.append(element('h3','商品與服務'),list);
      } else if (!data.description) body.append(element('p','這家店目前沒有展示商品。'));
      done.disabled = false;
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
    if (parent.open && isCurrent()) {
      onReturn(completed);
      opener.focus({preventScroll:true});
    }
  },{once:true});
  document.body.append(scene);
  scene.showModal();
  void select(city);
}
