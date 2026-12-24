import {closeMemberChat, createChatClient, openMemberChat} from './member-chat.js?v=20';
import {isStoreId} from './store-public-link.mjs';
import {loadTownShops, mountTownShops} from './good-buy-town-shops.js?v=1&storeCoverVideo=1';
import {mountTownPeople} from './good-buy-town-people.js?v=1';
import {mountTownDice} from './good-buy-town-dice.js?v=2&storeCoverVideo=1';

const mapImage = new URL('../../assets/good-buy-town-map.webp',import.meta.url).href;
const mapVideo = new URL('../../assets/good-buy-town-street-v1.mp4',import.meta.url).href;
const base = () => window.Config?.WORKER_URL || window.WORKER_URL || '';
const token = () => window.liff?.isLoggedIn?.() ? window.liff.getAccessToken?.() : '';
const memberId = () => window.currentUserProfile?.userId || '';
const visitsKey = 'pointpass-good-buy-walk-v1:';
const formatNumber = new Intl.NumberFormat('zh-TW');
let activeTown;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function icon(name) {
  const node = element('span',name,'material-symbols-outlined');
  node.setAttribute('aria-hidden','true');
  return node;
}

function button(label, action, className) {
  const node = element('button',label,className);
  node.type = 'button';
  if (action) node.addEventListener('click',action);
  return node;
}

function status(text) {
  const node = element('p',text,'gbt-status');
  node.setAttribute('role','status');
  return node;
}

function visitSet(owner) {
  try {
    const ids = owner && JSON.parse(localStorage.getItem(visitsKey+owner) || '[]');
    return new Set(Array.isArray(ids) ? ids.filter(isStoreId) : []);
  } catch { return new Set(); }
}

function feature(label, detail, symbol, action) {
  const node = button('',action,'gbt-feature');
  const tile = element('span','','gbt-feature-icon');
  tile.append(icon(symbol));
  const copy = element('span');
  copy.append(element('strong',label),element('small',detail));
  node.append(tile,copy,icon('chevron_right'));
  return node;
}

export function openGoodBuyTown(opener = document.activeElement) {
  if (activeTown?.open) { activeTown.focus(); return activeTown; }
  const owner = memberId(), sessionToken = token();
  const dialog = element('dialog','','gbt-dialog');
  dialog.setAttribute('aria-label','好買鎮');
  const header = element('header','','gbt-app-top');
  const body = element('div','','gbt-content');
  const nav = element('nav','','gbt-tabs');
  nav.setAttribute('aria-label','好買鎮主選單');
  dialog.append(header,body,nav);
  const panels = new Set();
  let view = '', request, chat, visits = visitSet(owner);
  let townMotionPaused = false;
  let walkMode = 'dice';
  const diceState = {};
  const current = () => dialog.open && memberId() === owner && token() === sessionToken;
  const goHome = () => show('town');

  function closeOnAccountChange() { if (dialog.open && !current()) dialog.close(); }
  document.addEventListener('visibilitychange',closeOnAccountChange);
  dialog.addEventListener('close',() => {
    request?.abort();
    if (chat?.open) closeMemberChat();
    for (const child of panels) if (child.open) child.close();
    document.removeEventListener('visibilitychange',closeOnAccountChange);
    if (activeTown === dialog) activeTown = null;
    dialog.remove();
    if (opener?.isConnected) opener.focus({preventScroll:true});
  },{once:true});

  function childPanel(label, trigger) {
    const box = element('dialog','','gbt-detail');
    box.setAttribute('aria-label',label);
    const bar = element('header','','gbt-detail-top');
    const close = button('×',() => box.close(),'gbt-close');
    close.setAttribute('aria-label','關閉'+label);
    bar.append(element('h2',label),close);
    const content = element('section','','gbt-detail-body');
    box.append(bar,content);
    panels.add(box);
    document.body.append(box);
    box.addEventListener('close',() => {
      panels.delete(box);
      box.remove();
      if (current() && trigger?.isConnected) trigger.focus({preventScroll:true});
    },{once:true});
    box.showModal();
    return {box,content,isCurrent:() => current() && box.open};
  }

  function showError(error, target = body) {
    const notice = target.querySelector(':scope > .gbt-error') || status('');
    notice.classList.add('gbt-error');
    if (!notice.isConnected) target.prepend(notice);
    notice.textContent = error?.message || '暫時無法開啟，請稍後再試。';
  }

  async function openWallet() {
    try {
      const {openStoreWalletPopup} = await import('./store-wallet-popup.js?v=5');
      if (current()) openStoreWalletPopup({isCurrent:current});
    } catch (error) { if (current()) showError(error); }
  }

  function openMessages(threadId = '') {
    try { chat = openMemberChat({base:base(),tab:'threads',threadId}); }
    catch (error) { showError(error); }
  }

  async function openChat(person, trigger) {
    if (trigger.disabled) return;
    trigger.disabled = true;
    let client;
    try {
      client = createChatClient({base:base(),isCurrent:() => current() && trigger.isConnected});
      const {card} = await client.request('/market/card?'+new URLSearchParams({handle:person.handle}));
      if (!card) throw Error('目前無法聯絡這張電子名片。');
      const {id} = await client.request('/threads',{cardHandle:person.handle});
      if (id && client.current()) {
        trigger.disabled = false;
        trigger.focus({preventScroll:true});
        openMessages(id);
      }
    } catch (error) { if (current() && trigger.isConnected) showError(error); }
    finally { client?.close(); trigger.disabled = false; }
  }

  async function openPublicCard(person, trigger) {
    const {box,content,isCurrent} = childPanel('電子名片',trigger);
    content.classList.add('gbt-card-body');
    let client;
    try {
      if (typeof window.renderMarketElectronicCard !== 'function') throw Error('暫時無法顯示電子名片。');
      client = createChatClient({base:base(),isCurrent});
      box.addEventListener('close',() => client.close(),{once:true});
      await window.renderMarketElectronicCard(content,person.handle,async () => {
        const {card} = await client.request('/market/card?'+new URLSearchParams({handle:person.handle}));
        if (!card) throw Error('這張電子名片目前未開放。');
        return card;
      },client.current);
    } catch (error) { if (isCurrent()) content.replaceChildren(status(error.message)); }
  }

  async function openShop(shop, trigger, walking = false, onVisit) {
    if (!isStoreId(shop.id)) return;
    const {box,content,isCurrent} = childPanel(shop.productId ? '商品詳情' : '店家資訊',trigger);
    const host = element('div');
    content.append(host);
    const loaded = id => {
      if (!walking || id !== shop.id || !isCurrent()) return;
      const footer = element('footer','','gbt-detail-footer');
      const complete = button('完成走訪',() => {
        if (!isCurrent()) return;
        if (!owner || !sessionToken) { showError(Error('請先登入 LINE，再記錄走訪。'),footer); return; }
        const updated = new Set([...visitSet(owner),...visits,shop.id]);
        try { localStorage.setItem(visitsKey+owner,JSON.stringify([...updated])); }
        catch { showError(Error('暫時無法在此裝置儲存走訪紀錄。'),footer); return; }
        visits = updated;
        const progress = body.querySelector('.gbt-progress');
        if (progress) progress.textContent = '已拜訪 '+formatNumber.format(visits.size)+' 間店';
        const stop = trigger.closest('.gbt-stop');
        stop?.classList.add('gbt-stop-visited');
        const marker = stop?.querySelector('.material-symbols-outlined');
        if (marker) marker.textContent = 'check_circle';
        const badge = stop?.querySelector('.gbt-stop-badge');
        if (badge) badge.hidden = false;
        onVisit?.(shop.id);
        box.close();
      },'gbt-filled');
      footer.append(complete);
      box.append(footer);
    };
    try {
      if (typeof window.mountStorefrontPopup !== 'function') throw Error('暫時無法開啟店面。');
      await window.mountStorefrontPopup(host,shop.id,isCurrent,shop.productId || '',walking ? loaded : null);
    } catch (error) { if (isCurrent()) host.replaceChildren(status(error.message || '店家暫時無法開啟。')); }
  }

  function openEvents(event) {
    if (typeof window.openMemberEvents !== 'function') return showError(Error('活動暫時無法開啟，請稍後再試。'));
    window.openMemberEvents('catalog','',{title:'活動廣場',parent:dialog,opener:event.currentTarget});
  }

  function map() {
    const frame = element('div','','gbt-map');
    const image = element('img');
    image.src = mapImage;
    image.alt = '';
    image.decoding = 'async';
    frame.append(image);
    return frame;
  }

  function attachTownMotion(frame, signal) {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const video = element('video','','gbt-map-video');
    video.poster = mapImage;
    video.preload = 'none';
    video.defaultMuted = true;
    video.muted = true;
    video.playsInline = true;
    video.loop = true;
    video.setAttribute('aria-hidden','true');

    let inView = !('IntersectionObserver' in window);
    let autoplayBlocked = false, failed = false;
    const canPlay = () => current() && !signal.aborted && inView && !document.hidden &&
      !reducedMotion.matches && !townMotionPaused && !autoplayBlocked && !failed &&
      ![...document.querySelectorAll('dialog[open]')].some(other =>
        other !== dialog && (dialog.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING));

    const toggle = button('',() => {
      townMotionPaused = !video.paused;
      autoplayBlocked = false;
      sync();
    },'gbt-motion-toggle');
    const glyph = element('span');
    glyph.setAttribute('aria-hidden','true');
    toggle.append(glyph);
    frame.append(video,toggle);

    function updateToggle() {
      toggle.hidden = failed || reducedMotion.matches;
      glyph.textContent = video.paused ? '▶' : 'Ⅱ';
      toggle.setAttribute('aria-label',video.paused ? '播放小鎮動畫' : '暫停小鎮動畫');
    }

    function sync() {
      const playingAllowed = canPlay();
      video.autoplay = playingAllowed;
      if (!playingAllowed) {
        video.pause();
        if (reducedMotion.matches) video.removeAttribute('data-frame');
      } else {
        if (!video.hasAttribute('src')) video.src = mapVideo;
        if (video.paused) void video.play().catch(error => {
          if (error.name !== 'AbortError' && canPlay()) {
            autoplayBlocked = true;
            sync();
          }
        });
      }
      updateToggle();
    }

    video.addEventListener('playing',() => {
      if (canPlay()) video.setAttribute('data-frame','');
      else video.pause();
      updateToggle();
    },{signal});
    video.addEventListener('pause',updateToggle,{signal});
    video.addEventListener('error',() => {
      failed = true;
      video.removeAttribute('data-frame');
      sync();
    },{signal});
    document.addEventListener('visibilitychange',sync,{signal});
    reducedMotion.addEventListener('change',sync);

    const viewport = inView ? null : new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting && entry.intersectionRatio >= .15;
      sync();
    },{root:body,threshold:.15});
    viewport?.observe(frame);
    const overlays = new MutationObserver(sync);
    overlays.observe(document.body,{attributes:true,attributeFilter:['open'],subtree:true});

    signal.addEventListener('abort',() => {
      viewport?.disconnect();
      overlays.disconnect();
      reducedMotion.removeEventListener('change',sync);
      video.autoplay = false;
      video.pause();
      if (video.hasAttribute('src')) {
        video.removeAttribute('src');
        video.load();
      }
    },{once:true});
    sync();
  }

  function paintTown(signal) {
    const frame = map();
    frame.append(button('交流站',() => show('people'),'gbt-pin gbt-pin-people'),
      button('好店街',() => show('shops'),'gbt-pin gbt-pin-shops'),
      button('活動廣場',openEvents,'gbt-pin gbt-pin-events'));
    const next = element('section','','gbt-options');
    next.append(element('h3','今天去哪裡？'),
      feature('小鎮散步','擲骰探索、自由參訪','footprint',() => show('walk')),
      feature('找合作夥伴','依專長與合作需求找人','handshake',() => show('match')));
    body.append(frame,next);
    attachTownMotion(frame,signal);
  }

  function paintWalk(signal,isCurrent) {
    const title = element('div','','gbt-page-title');
    title.append(element('h2','小鎮散步'));
    const modes = element('div','','gbt-segmented gbt-walk-modes');
    modes.setAttribute('role','group');
    modes.setAttribute('aria-label','散步模式');
    for (const [key,label] of [['dice','擲骰探索'],['free','自由參訪']]) {
      const mode = button(label,() => {
        if (walkMode === key) return;
        walkMode = key;
        show('walk',true);
        body.querySelector('[data-walk-mode="'+key+'"]')?.focus({preventScroll:true});
      });
      mode.dataset.walkMode = key;
      mode.setAttribute('aria-pressed',String(walkMode === key));
      modes.append(mode);
    }
    body.append(title,modes);
    const progress = element('span','已拜訪 '+formatNumber.format(visits.size)+' 間店','gbt-progress');
    progress.setAttribute('role','status');
    if (walkMode === 'dice') {
      progress.classList.add('gbt-dice-progress');
      const panel = element('section');
      body.append(progress,panel);
      void mountTownDice(panel,{signal,isCurrent,state:diceState,openShop,isVisited:id => visits.has(id)});
      return;
    }
    const frame = map();
    frame.classList.add('gbt-walk-map');
    frame.append(progress);
    void paintFreeWalk(frame,signal,isCurrent);
  }

  async function paintFreeWalk(frame,signal,isCurrent) {
    const section = element('section','','gbt-walk-list');
    const message = status('載入可走訪的店家…');
    section.append(element('h3','沿途好店'),message);
    body.append(frame,section);
    let cursor = '';
    const shown = new Set();
    async function addShops() {
      try {
        const {items,next} = await loadTownShops({after:cursor,signal});
        if (!isCurrent()) return;
        cursor = next;
        for (const shop of items) {
          if (shown.has(shop.id)) continue;
          shown.add(shop.id);
          const visited = visits.has(shop.id);
          const stop = element('div','','gbt-stop');
          const visit = button('前往',() => openShop(shop,visit,true));
          visit.setAttribute('aria-label','前往 '+shop.name);
          const copy = element('span');
          const badge = element('small','已走訪','gbt-stop-badge');
          badge.hidden = !visited;
          copy.append(element('strong',shop.name),badge);
          stop.append(icon(visited ? 'check_circle' : 'location_on'),copy,visit);
          if (visited) stop.classList.add('gbt-stop-visited');
          section.insertBefore(stop,message);
        }
        message.textContent = shown.size ? '' : '目前沒有可走訪的公開店家。';
        if (cursor) message.append(button('載入更多',event => {
          event.currentTarget.disabled = true;
          void addShops();
        },'gbt-more'));
      } catch {
        if (!isCurrent()) return;
        message.textContent = '店家暫時無法載入。';
        message.append(button('重試',() => show('walk',true),'gbt-more'));
      }
    }
    await addShops();
  }

  function paintNav() {
    const active = view === 'match' ? 'people' : view;
    nav.replaceChildren(...[
      ['town','roofing','小鎮'],['shops','storefront','好店'],['people','group','找人'],['walk','footprint','散步']
    ].map(([key,symbol,label]) => {
      const tab = button('',() => show(key));
      tab.append(icon(symbol),element('span',label));
      if (active === key) tab.setAttribute('aria-current','page');
      return tab;
    }));
  }

  function show(key, refresh = false) {
    if (!current()) { if (dialog.open) dialog.close(); return; }
    if (view === key && !refresh) return;
    view = key;
    request?.abort();
    request = new AbortController();
    const signal = request.signal, isCurrent = () => current() && !signal.aborted;
    const label = key === 'town' ? element('h1','好買鎮') : button('〈 小鎮',goHome,'gbt-back');
    const close = button('×',() => dialog.close(),'gbt-close');
    close.setAttribute('aria-label','關閉好買鎮');
    const extra = element('span','','gbt-top-actions');
    if (key === 'shops') extra.append(button('我的購物金',openWallet,'gbt-quiet'));
    if (['town','people','match'].includes(key)) extra.append(button('訊息',() => openMessages(),'gbt-quiet'));
    extra.append(close);
    header.replaceChildren(label,extra);
    paintNav();
    body.replaceChildren();
    body.scrollTop = 0;
    if (key === 'town') paintTown(signal);
    if (key === 'shops') mountTownShops(body,{signal,isCurrent,openShop,showWalk:() => show('walk')});
    if (key === 'people' || key === 'match') mountTownPeople(body,{signal,isCurrent,partnerMode:key==='match',openPublicCard,openChat,
      openCollection: trigger => window.openTownPrivateCollection ? window.openTownPrivateCollection(dialog,trigger) : showError(Error('私人收藏暫時無法開啟。'))});
    if (key === 'walk') paintWalk(signal,isCurrent);
  }

  activeTown = dialog;
  document.body.append(dialog);
  dialog.showModal();
  goHome();
  return dialog;
}
