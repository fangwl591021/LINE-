import {loadTownShops} from './good-buy-town-shops.js?v=1&storeCoverVideo=1';

const route = [
  [26,25],[42,24],[58,24],[74,25],
  [76.5,42],[76.5,58],[74.5,74.5],[58,75.2],
  [42,75.2],[25.5,74.5],[23.5,58],[23.5,42]
];
const walkerImage = new URL('../../assets/good-buy-town-walker-v1.webp',import.meta.url).href;

function element(tag,text='',className='') {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(label,action,className) {
  const node = element('button',label,className);
  node.type = 'button';
  node.addEventListener('click',action);
  return node;
}

function icon(name) {
  const node = element('span',name,'material-symbols-outlined');
  node.setAttribute('aria-hidden','true');
  return node;
}

function place(node,slot) {
  const [x,y] = route[slot];
  node.style.setProperty('--gbtd-x',x+'%');
  node.style.setProperty('--gbtd-y',y+'%');
}

function faceWalker(walker,from,to) {
  const [x,y] = route[from];
  const dx = route[to][0]-x, dy = route[to][1]-y;
  walker.dataset.facing = Math.abs(dx)>=Math.abs(dy)
    ? (dx>=0 ? 'right' : 'left') : (dy>=0 ? 'forward' : 'back');
}

function batch(items,previous) {
  const unique = [...new Map(items.map(shop=>[shop.id.toLowerCase(),shop])).values()];
  for (let index=unique.length-1; index>0; index--) {
    const swap = Math.floor(Math.random()*(index+1));
    [unique[index],unique[swap]] = [unique[swap],unique[index]];
  }
  const prior = new Set(previous.map(shop=>shop.id.toLowerCase()));
  return [...unique.filter(shop=>!prior.has(shop.id.toLowerCase())),
    ...unique.filter(shop=>prior.has(shop.id.toLowerCase()))].slice(0,route.length);
}

function pause(milliseconds,signal) {
  if (signal.aborted) return Promise.resolve();
  return new Promise(resolve=>{
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort',finish);
      resolve();
    };
    const timer = setTimeout(finish,milliseconds);
    signal.addEventListener('abort',finish,{once:true});
  });
}

export function mountTownDice(panel,{signal,isCurrent,openShop,isVisited,state}) {
  if (typeof window.createBusinessRichmanDice !== 'function') {
    const message = element('p','骰子暫時無法載入，請重新開啟點數通。','gbtd-status');
    message.setAttribute('role','status');
    panel.replaceChildren(message);
    return;
  }

  const current = () => !signal.aborted && isCurrent();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const dice = window.createBusinessRichmanDice();
  const shell = element('section','','gbtd-shell');
  const toolbar = element('div','','gbtd-toolbar');
  const count = element('span');
  const shuffle = button('換一批店家',()=>void loadBoard(true),'gbtd-secondary');
  toolbar.append(count,shuffle);
  const board = element('div','','gbtd-board');
  board.setAttribute('role','group');
  board.setAttribute('aria-label','好買鎮擲骰路線');
  const stops = element('ol','','gbtd-stops');
  const walker = element('span','','gbtd-walker');
  const fallbackWalker = icon('directions_walk');
  fallbackWalker.classList.add('gbtd-walker-fallback');
  const walkerArt = element('span','','gbtd-walker-art');
  walkerArt.hidden = true;
  const walkerStrip = element('img','','gbtd-walker-strip');
  walkerStrip.alt = '';
  walkerStrip.addEventListener('load',()=>{
    if (!current()) return;
    walkerArt.hidden = false;
    fallbackWalker.hidden = true;
  },{once:true});
  walkerStrip.src = walkerImage;
  walkerArt.append(walkerStrip);
  walker.append(fallbackWalker,walkerArt);
  walker.dataset.facing = 'right';
  walker.setAttribute('role','img');
  const center = element('div','','gbtd-center');
  const round = element('span','','gbtd-round');
  const roll = button('擲骰前進',()=>void advance(),'gbtd-roll');
  center.append(round,dice.element,dice.total,roll);
  board.append(stops,center,walker);
  const arrival = element('section','','gbtd-arrival');
  const arrivalCover = element('span','','gbtd-arrival-cover');
  arrivalCover.setAttribute('aria-hidden','true');
  arrivalCover.append(icon('storefront'));
  const arrivalCopy = element('div','','gbtd-arrival-copy');
  const arrivalMeta = element('small');
  const shopName = element('strong','','gbtd-shop-name');
  const enter = button('進入店家',()=>{
    if (!current() || moving || loading || !state.landed) return;
    const shop = state.shops[state.position];
    if (shop) openShop(shop,enter,true,()=>{
      if (current()) refreshVisits();
    });
  },'gbtd-enter');
  arrivalCopy.append(arrivalMeta,shopName);
  arrival.append(arrivalCover,arrivalCopy,enter);
  const status = element('p','','gbtd-status');
  status.setAttribute('role','status');
  const retry = button('重新載入店家',()=>void loadBoard(false),'gbtd-secondary gbtd-retry');
  shell.append(toolbar,board,arrival,status,retry);
  panel.replaceChildren(shell);

  let moving = false, loading = false, coverKey = '';
  state.shops ??= [];
  state.position ??= 0;
  state.dice ??= [1,1];
  state.round ??= 0;
  state.landed ??= false;

  const slotFor = index => Math.floor(index*route.length/state.shops.length);

  function refreshVisits() {
    for (const [index,stop] of Array.from(stops.children).entries()) {
      const shop = state.shops[index];
      const visited = isVisited(shop.id);
      stop.toggleAttribute('data-visited',visited);
      stop.querySelector('.gbtd-stop-icon').textContent = visited ? 'check_circle' : 'storefront';
      stop.setAttribute('aria-label',`第 ${index+1} 站 ${shop.name}${visited ? '，已拜訪' : ''}`);
    }
    const shop = state.shops[state.position];
    arrivalMeta.textContent = shop && isVisited(shop.id) ? '已拜訪 · 可以再次進入' : '到站囉！';
  }

  function select(position) {
    board.dataset.position = String(position);
    for (const [index,stop] of Array.from(stops.children).entries()) {
      stop.toggleAttribute('data-current',index===position);
    }
    if (state.shops.length) {
      place(walker,slotFor(position));
      walker.setAttribute('aria-label',`所在位置，第 ${position+1} 站`);
    }
  }

  function updateControls() {
    count.textContent = `本局 ${state.shops.length} 間店`;
    roll.disabled = moving || loading || !state.shops.length;
    shuffle.disabled = moving || loading;
    shuffle.hidden = !state.shops.length;
    enter.disabled = moving || loading;
    walker.hidden = !state.shops.length;
    arrival.hidden = moving || loading || !state.landed || !state.shops.length;
    roll.textContent = moving ? '前進中…' : '擲骰前進';
    round.textContent = `第 ${Math.max(1,state.round+(state.landed ? 0 : 1))} 回合`;
    const shop = state.landed ? state.shops[state.position] : null;
    shopName.textContent = shop?.name || '';
    if (arrival.hidden) return;
    const nextCover = JSON.stringify([shop?.imageUrl || '',shop?.coverVideoUrl || '']);
    if (nextCover === coverKey) return;
    coverKey = nextCover;
    arrivalCover.querySelector('.store-cover-media, img')?.remove();
    const media = window.StoreCoverMedia?.element(shop,{placeholder:false});
    if (media) {
      arrivalCover.append(media);
      window.StoreCoverMedia.bind(arrivalCover,current);
    } else if (shop?.imageUrl) {
      const photo = element('img');
      photo.alt = '';
      photo.loading = 'lazy';
      photo.decoding = 'async';
      photo.referrerPolicy = 'no-referrer';
      photo.addEventListener('error',()=>photo.remove(),{once:true});
      photo.src = shop.imageUrl;
      arrivalCover.append(photo);
    }
  }

  function paint() {
    stops.replaceChildren(...state.shops.map((shop,index)=>{
      const stop = element('li','','gbtd-stop');
      stop.dataset.index = String(index);
      stop.dataset.shopId = shop.id;
      stop.title = shop.name;
      place(stop,slotFor(index));
      const symbol = icon('storefront');
      symbol.classList.add('gbtd-stop-icon');
      stop.append(element('span',String(index+1),'gbtd-stop-number'),symbol);
      return stop;
    }));
    refreshVisits();
    dice.show(state.dice);
    select(state.position);
    updateControls();
  }

  async function loadBoard(rotate) {
    if (!current() || moving || loading) return;
    loading = true;
    retry.hidden = true;
    status.textContent = '正在安排沿途店家…';
    updateControls();
    try {
      const cursor = rotate ? state.next || '' : '';
      let result = await loadTownShops({after:cursor,signal});
      if (!result.items.length && cursor && current()) result = await loadTownShops({signal});
      if (!current()) return;
      Object.assign(state,{shops:batch(result.items,rotate ? state.shops : []),next:result.next,
        position:0,dice:[1,1],landed:false,round:0});
      status.textContent = state.shops.length ? '擲骰決定下一站。' : '目前沒有可走訪的公開店家。';
      retry.hidden = Boolean(state.shops.length);
    } catch {
      if (!current()) return;
      status.textContent = '店家暫時無法載入，請再試一次。';
      retry.hidden = false;
    } finally {
      if (current()) {
        loading = false;
        paint();
      }
    }
  }

  async function advance() {
    if (!current() || moving || loading || !state.shops.length) return;
    moving = true;
    retry.hidden = true;
    updateControls();
    round.textContent = `第 ${state.round+1} 回合`;
    roll.textContent = '擲骰中…';
    status.textContent = '擲骰中…';
    const values = Array.from(crypto.getRandomValues(new Uint32Array(2)),value=>value%6+1);
    const steps = values[0]+values[1], length = state.shops.length;
    const destination = (state.position+steps)%length;
    let arrived = false;
    try {
      if (reducedMotion.matches) dice.show(values);
      else if (!await dice.roll(values,current)) return;
      if (!current()) return;
      status.textContent = `前進 ${steps} 站…`;
      roll.textContent = '前進中…';
      board.setAttribute('data-moving','');
      for (let step=1; step<=steps && length>1 && !reducedMotion.matches; step++) {
        const before = slotFor((state.position+step-1)%length);
        const position = (state.position+step)%length;
        const hops = (slotFor(position)-before+route.length)%route.length;
        const time = Math.max(55,250/hops);
        walker.style.setProperty('--gbtd-step-ms',time+'ms');
        for (let hop=1; hop<=hops; hop++) {
          if (!current()) return;
          faceWalker(walker,(before+hop-1)%route.length,(before+hop)%route.length);
          place(walker,(before+hop)%route.length);
          await pause(time,signal);
          if (!current()) return;
        }
        select(position);
      }
      if (!current()) return;
      Object.assign(state,{position:destination,dice:values,round:state.round+1,landed:true});
      arrived = true;
      status.textContent = '停靠完成，請選擇是否進入店家。';
    } catch {
      if (current()) status.textContent = '這次擲骰未完成，請再試一次。';
    } finally {
      if (current()) {
        moving = false;
        board.removeAttribute('data-moving');
        dice.show(state.dice);
        select(state.position);
        refreshVisits();
        updateControls();
        if (arrived) arrival.scrollIntoView({block:'nearest'});
      }
    }
  }

  paint();
  retry.hidden = true;
  if (!state.shops.length) void loadBoard(false);
  else status.textContent = state.landed ? '停靠完成，請選擇是否進入店家。' : '擲骰決定下一站。';
}
