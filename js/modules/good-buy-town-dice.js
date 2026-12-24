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

async function loadAllShops(signal,current) {
  const shops = new Map(), cursors = new Set();
  let after = '';
  do {
    if (cursors.has(after)) throw Error('店家分頁重複');
    cursors.add(after);
    const page = await loadTownShops({after,signal});
    if (!current()) return;
    for (const shop of page.items) shops.set(shop.id.toLowerCase(),shop);
    after = page.next;
  } while (after);
  return [...shops.values()];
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
    if (!current() || moving || loading) return;
    const shop = state.arrivals[state.position];
    if (shop) openShop(shop,enter,true,()=>{
      if (current()) refreshVisits();
    });
  },'gbtd-enter');
  arrivalCopy.append(arrivalMeta,shopName);
  arrival.append(arrivalCover,arrivalCopy,enter);
  const status = element('p','','gbtd-status');
  status.setAttribute('role','status');
  const retry = button('重新載入店家',()=>void loadBoard(),'gbtd-secondary gbtd-retry');
  shell.append(board,arrival,status,retry);
  panel.replaceChildren(shell);

  let moving = false, loading = false, coverKey = '';
  state.shops ??= [];
  state.position ??= 0;
  state.dice ??= [1,1];
  state.round ??= 0;
  // Keep only the last arrival at each stop. Stops never restrict the next draw.
  state.arrivals ??= [];

  function refreshVisits() {
    for (const [index,stop] of Array.from(stops.children).entries()) {
      const shop = state.arrivals[index];
      const visited = !!shop && isVisited(shop.id);
      stop.toggleAttribute('data-visited',visited);
      stop.querySelector('.gbtd-stop-icon').textContent = visited ? 'check_circle' : 'storefront';
      stop.setAttribute('aria-label',`第 ${index+1} 站${shop ? '，上次抵達 '+shop.name : ''}${visited ? '，已拜訪' : ''}`);
    }
    const shop = state.arrivals[state.position];
    arrivalMeta.textContent = shop && isVisited(shop.id) ? '已拜訪 · 可以再次進入' : '到站囉！';
  }

  function select(position) {
    board.dataset.position = String(position);
    for (const [index,stop] of Array.from(stops.children).entries()) {
      stop.toggleAttribute('data-current',index===position);
    }
    if (state.shops.length) {
      place(walker,position);
      walker.setAttribute('aria-label',`所在位置，第 ${position+1} 站`);
    }
  }

  function updateControls() {
    const shop = state.arrivals[state.position];
    roll.disabled = moving || loading || !state.shops.length;
    enter.disabled = moving || loading;
    walker.hidden = !state.shops.length;
    arrival.hidden = moving || loading || !shop;
    roll.textContent = moving ? '前進中…' : '擲骰前進';
    round.textContent = `第 ${Math.max(1,state.round)} 回合`;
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
    const slots = state.shops.length ? route : [];
    stops.replaceChildren(...slots.map((_,index)=>{
      const stop = element('li','','gbtd-stop');
      stop.dataset.index = String(index);
      place(stop,index);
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

  async function loadBoard() {
    if (!current() || moving || loading) return;
    loading = true;
    retry.hidden = true;
    status.textContent = '正在安排沿途店家…';
    updateControls();
    try {
      const shops = await loadAllShops(signal,current);
      if (!current()) return;
      state.shops = shops;
      status.textContent = state.shops.length ? '每次擲骰，從全鎮隨機選一家店。' : '目前沒有可走訪的公開店家。';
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

  function walkTo(from,to,first,last) {
    const [x,y] = route[from];
    const dx = route[to][0]-x, dy = route[to][1]-y;
    // Every third stop is a corner. Ease only at turns and the ends of the walk.
    const start = first ? 1 : from%3===0 ? .55 : 0;
    const end = last ? 1 : to%3===0 ? .55 : 0;
    const duration = 580*Math.hypot(dx,dy)/16 + 90*(start+end);
    faceWalker(walker,from,to);
    return new Promise(resolve=>{
      let frame;
      const began = performance.now();
      function finish() {
        cancelAnimationFrame(frame);
        signal.removeEventListener('abort',finish);
        walkerStrip.style.removeProperty('transform');
        resolve();
      }
      function tick(now) {
        if (reducedMotion.matches || signal.aborted) return finish();
        const t = Math.max(0,Math.min(1,(now-began)/duration));
        const progress = t+t*(1-t)*(end*t-start*(1-t));
        walker.style.setProperty('--gbtd-x',(x+dx*progress)+'%');
        walker.style.setProperty('--gbtd-y',(y+dy*progress)+'%');
        // One full stride per stop, starting and ending on the standing frame.
        const pose = (1+Math.round(progress*4))%4;
        walkerStrip.style.transform = 'translateX('+(-25*pose)+'%)';
        if (t===1) finish();
        else frame = requestAnimationFrame(tick);
      }
      signal.addEventListener('abort',finish,{once:true});
      frame = requestAnimationFrame(tick);
    });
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
    const steps = values[0]+values[1], length = route.length;
    const destination = (state.position+steps)%length;
    let arrived = false;
    try {
      if (reducedMotion.matches) dice.show(values);
      else if (!await dice.roll(values,current)) return;
      if (!current()) return;
      status.textContent = `前進 ${steps} 站…`;
      roll.textContent = '前進中…';
      board.setAttribute('data-moving','');
      for (let step=1; step<=steps && !reducedMotion.matches; step++) {
        const before = (state.position+step-1)%length;
        const position = (state.position+step)%length;
        await walkTo(before,position,step===1,step===steps);
        if (!current()) return;
        select(position);
      }
      if (!current()) return;
      state.arrivals[destination] = state.shops[Math.floor(Math.random()*state.shops.length)];
      Object.assign(state,{position:destination,dice:values,round:state.round+1});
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
  if (!state.shops.length) void loadBoard();
  else status.textContent = state.round ? '停靠完成，請選擇是否進入店家。' : '每次擲骰，從全鎮隨機選一家店。';
}
