import { createChatClient } from './member-chat.js?v=19';
import { attachAllianceMusic } from './alliance-music.mjs?v=6';
import { advisorEventSearch } from './alliance-advisor-events.mjs?v=3';
import { mountCooperationHall } from './alliance-cooperation.mjs?v=1';

let proactiveCache;
const HIGH_MATCH_SCORE = 70;
const isHighScore = score => Number.isFinite(score) && score>=HIGH_MATCH_SCORE && score<=100;
const MARKET_RETURN_KEY = 'points-pass-alliance-market-return';
const MARKET_RETURN_VIEWS = ['hall','shops','strategist','strategist-hall','strategist-shops'];
const PARTNER_MATCH_REQUIREMENTS = '合作對象須完成會員註冊，並建立、公開自己的電子名片及開放聯絡，才能進入公開配對。';

function element(tag, value, className) {
  const node = document.createElement(tag);
  if (value) node.textContent = value;
  if (className) node.className = className;
  return node;
}
function action(label, handler, className) {
  const button = element('button',label,className);
  button.type = 'button';
  button.onclick = handler;
  return button;
}
function marketDetail(title, closeLabel, { parent,kind,opener } = {}) {
  const box = element('dialog','','market-detail');
  if (kind) box.classList.add('market-content-popup',`market-${kind}-popup`);
  box.setAttribute('aria-label',title);
  const header = element('header');
  const close = action(closeLabel,() => box.close());
  if (kind) {
    close.setAttribute('aria-label',`關閉${title}`);
    close.setAttribute('autofocus','');
  }
  header.append(element('h3',title),close);
  const body = element('div','','market-detail-body');
  box.append(header,body);
  if (kind === 'collected-card' || kind === 'card-review') {
    const toasts = element('div','','market-collected-card-toasts');
    toasts.dataset.collectedCardToasts = '';
    toasts.setAttribute('role','status');
    box.append(toasts);
  }
  box.addEventListener('close',() => {
    box.remove();
    if (parent?.open && opener?.isConnected) opener.focus({preventScroll:true});
  },{once:true});
  document.body.append(box);
  box.showModal();
  return {box,body,header};
}
function shuffledCards(items) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [shuffled[index],shuffled[other]] = [shuffled[other],shuffled[index]];
  }
  return shuffled;
}
function avatar(person) {
  const span = element('span',Array.from(person.name||'會員')[0],'market-avatar');
  try {
    const url = new URL(person.avatarUrl);
    if (url.protocol !== 'https:' || url.username || url.password) return span;
    const image = element('img');
    image.alt = '';
    image.referrerPolicy = 'no-referrer';
    image.loading = 'lazy';
    image.addEventListener('error',() => image.remove(),{once:true});
    image.src = url.href;
    span.append(image);
  } catch { /* A neutral initial represents any missing avatar. */ }
  return span;
}

function strategistSpeech(box,caption,artworkReady,{profileName, introduction}) {
  const name = Array.from(typeof profileName==='string' ? profileName.trim().replace(/\s+/g,' ') : '').slice(0,24).join('');
  const greeting = name ? `${name}，你好！` : '你好！';
  const message = greeting + introduction;
  const speech = element('p','','market-kongming-speech');
  const spoken = element('span',message,'market-kongming-spoken');
  const reserve = element('span',message,'market-kongming-reserve');
  const visible = element('span','','market-kongming-typed');
  reserve.setAttribute('aria-hidden','true');
  visible.setAttribute('aria-hidden','true');
  speech.append(spoken,reserve,visible);

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const letters = Array.from(message);
  let frame,start;
  function type(timestamp) {
    if (!box.open) return;
    start ??= timestamp;
    const count = reduceMotion.matches ? letters.length : Math.min(letters.length,1+Math.floor((timestamp-start)/33));
    visible.textContent = letters.slice(0,count).join('');
    if (count<letters.length) frame = requestAnimationFrame(type);
    else speech.removeAttribute('data-typing');
  }
  function reveal() {
    if (!box.open) return;
    caption.removeAttribute('data-waiting');
    if (reduceMotion.matches) {
      visible.textContent = message;
      return;
    }
    speech.setAttribute('data-typing','');
    frame = requestAnimationFrame(type);
  }
  // Leave the greeting usable even if an image request stalls.
  let revealTimer = setTimeout(reveal,3000);
  void artworkReady.then(() => {
    clearTimeout(revealTimer);
    if (!box.open || !caption.hasAttribute('data-waiting')) return;
    frame = requestAnimationFrame(() => { revealTimer = setTimeout(reveal,240); });
  });
  box.addEventListener('close',() => {
    cancelAnimationFrame(frame);
    clearTimeout(revealTimer);
  },{once:true});
  return speech;
}

function kongmingScene(box,speech) {
  const scene = element('div','','market-kongming');
  const artwork = element('div','','market-kongming-art');
  artwork.setAttribute('aria-hidden','true');
  for (const part of ['portrait','fan']) {
    const image = element('img','','market-kongming-'+part);
    image.alt = '';
    image.decoding = 'async';
    image.src = new URL('../../assets/alliance-kongming-'+part+'-v2.webp',import.meta.url).href;
    artwork.append(image);
  }
  const artworkReady = Promise.allSettled(Array.from(artwork.children,image => image.decode()));
  const caption = element('div','','market-kongming-caption');
  caption.setAttribute('data-waiting','');
  caption.append(element('strong','諸葛神算'),strategistSpeech(box,caption,artworkReady,speech));
  scene.append(artwork,caption);
  return scene;
}

function presentStrategist({box,body,header}, {
  profileName = window.currentUserProfile?.displayName,
  introduction = '告訴我你想找哪一類合作對象，我會先核對專業，再依分數推薦。'
} = {}) {
  body.classList.add('market-strategist');
  body.prepend(kongmingScene(box,{profileName,introduction}));
  const music = element('button','播放配樂');
  music.type = 'button';
  music.dataset.music = '';
  header.classList.add('market-strategist-header');
  header.insertBefore(music,header.querySelector('button'));
  attachAllianceMusic(box,music);
}

function operatingAdvice(person) {
  const toFollowUp = Math.max(0,person.referrals - person.fullReferrals);
  let network = ['發出第一批邀約','這週先找 3 位熟悉的客戶或同業。用專屬邀約連結邀請，並說明你想一起嘗試的合作。'];
  if (toFollowUp > 0) {
    network = [`跟進 ${toFollowUp} 位已加入、尚未開通的夥伴`,'先挑最有合作意願的一位，問對方目前卡在哪一步，再約一個跟進日期。'];
  } else if (person.fullReferrals > 0) {
    network = ['讓已開通的夥伴開始互推','先約一位已開通的夥伴，各選一項適合彼此客群的商品或服務，試做一週相互推薦。'];
  }

  let offer = ['整理一項代表性服務','用一句話說明你服務誰、能解決什麼問題，再準備一個實例讓合作方容易介紹你。'];
  if (person.shop) {
    offer = [`挑一項「${person.shop}」的主打商品`,'先檢查照片、價格、購物金折抵和交付方式，再請一位合作夥伴試著向客人推薦。'];
  } else if (person.full) {
    offer = ['準備第一項上架商品','從你最常成交的商品或服務開始，備好照片、價格、折抵方式和交付說明。'];
  }

  let deals = ['把洽談變成可追蹤的下一步','每次談完記下合作需求、負責人和回覆日期。到期先確認對方是否願意做一次小規模試合作。'];
  if (person.creditedDeals > 0) {
    deals = ['整理已奏效的成交做法','回顧一筆認列成交，記下邀約對象、提案和成交前最後一步，再用相同做法跟進下一位適合的夥伴。'];
  } else if (person.fullReferrals > 0) {
    deals = ['確認第一筆成交進度','若已有付款，先核對訂單的收款狀態和推薦歸屬。仍在洽談時，約好下一次聯絡與確認時間。'];
  }
  return [network,offer,deals];
}

window.openAllianceAdvisor = function(parent,person,opener,isCurrent) {
  if (!isCurrent()) return;
  const panel = marketDetail('諸葛神算','‹ 返回',{parent,opener});
  const {box,body} = panel;
  const session = new AbortController();
  const options = {signal:session.signal};
  const checkSession = () => {
    if (isCurrent()) return;
    box.close();
    if (parent.open) parent.close();
  };
  box.addEventListener('close',() => session.abort(),{once:true});
  parent.addEventListener('close',() => box.close(),{...options,once:true});
  document.addEventListener('visibilitychange',checkSession,options);
  window.addEventListener('focus',checkSession,options);
  window.addEventListener('pagehide',() => box.close(),options);

  const summary = element('section','','market-advisor-summary');
  const facts = element('p',[person.admin ? '總管' : person.full ? '雙向店家' : '會員',person.industry,person.shop].filter(Boolean).join(' · '));
  const counters = element('dl','','alliance-counters');
  const count = new Intl.NumberFormat('zh-TW');
  for (const [label,value] of [['成功邀約',person.referrals],['雙向開通',person.fullReferrals],['認列成交',person.creditedDeals]]) {
    const metric = element('div','','alliance-metric');
    metric.append(element('dt',label),element('dd',count.format(value)));
    counters.append(metric);
  }
  summary.append(element('h4','你的商盟現況'),facts,counters);
  const advice = element('section','','market-advisor-advice');
  const steps = element('ol');
  for (const [title,description] of operatingAdvice(person)) {
    const step = element('li');
    step.append(element('strong',title),element('p',description));
    steps.append(step);
  }
  advice.append(element('h4','經營建議'),steps);
  body.append(advisorEventSearch({box,parent,isCurrent}),summary,advice);
  presentStrategist(panel,{
    profileName:person.name,
    introduction:'想拓展哪一類人脈？告訴我主題、地區或時間，我幫你找交流活動。'
  });
};

function attachShopStreetMotion(scene,dialog,shouldYieldNetwork) {
  const video = scene.querySelector('video');
  const toggle = scene.querySelector('button');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let paused = false;
  let download, mediaUrl, failed = false;
  const canShow = () => dialog.open && !scene.hidden && !reducedMotion.matches;
  const canPlay = () => canShow() && !document.hidden && !paused;
  const updateToggle = () => {
    toggle.textContent = video.paused ? '▶' : 'Ⅱ';
    toggle.setAttribute('aria-label',video.paused ? '播放好店街動畫' : '暫停好店街動畫');
  };
  function cancelDownload() {
    const pending = download;
    download = undefined;
    pending?.abort();
  }
  async function loadVideo() {
    const pending = new AbortController();
    download = pending;
    const timeout = setTimeout(() => pending.abort(),12000);
    try {
      const asset = new URL('../../assets/alliance-market-shop-street-motion-v1.mp4',import.meta.url);
      const response = await fetch(asset,{signal:pending.signal,credentials:'omit',priority:'low'});
      if (!response.ok) throw Error('Street animation unavailable');
      const blob = await response.blob();
      if (download !== pending || !canPlay()) return;
      mediaUrl = URL.createObjectURL(blob);
      video.src = mediaUrl;
      sync();
    } catch {
      if (download === pending) failed = true;
    } finally {
      clearTimeout(timeout);
      if (download === pending) download = undefined;
    }
  }
  function sync() {
    scene.toggleAttribute('data-static',!canShow());
    if (!canPlay()) {
      cancelDownload();
      video.pause();
      return;
    }
    if (video.error) return;
    if (!mediaUrl) {
      if (shouldYieldNetwork()) cancelDownload();
      else if (!download && !failed) void loadVideo();
      return;
    }
    void video.play().catch(error => {
      if (error.name==='NotAllowedError' && canShow()) {
        updateToggle();
        toggle.hidden = false;
      }
    });
  }
  video.addEventListener('playing',() => {
    if (!canPlay()) { video.pause(); return; }
    video.setAttribute('data-frame','');
    toggle.hidden = false;
    updateToggle();
  });
  video.addEventListener('pause',updateToggle);
  video.addEventListener('error',() => {
    video.removeAttribute('data-frame');
    toggle.hidden = true;
  });
  toggle.onclick = () => {
    paused = !video.paused;
    sync();
  };
  document.addEventListener('visibilitychange',sync);
  reducedMotion.addEventListener('change',sync);
  dialog.addEventListener('close',() => {
    document.removeEventListener('visibilitychange',sync);
    reducedMotion.removeEventListener('change',sync);
    cancelDownload();
    video.pause();
    video.removeAttribute('src');
    video.load();
    if (mediaUrl) URL.revokeObjectURL(mediaUrl);
  },{once:true});
  return sync;
}

function strategistRules() {
  const section = element('section','','market-strategist-rules');
  section.setAttribute('aria-label','配對規則');
  const rules = element('ul');
  for (const text of [
    PARTNER_MATCH_REQUIREMENTS,
    '留空時，顯示 70 分以上的公開配對與自己的收藏配對，依分數排序。',
    '你的收藏僅自己可見。',
    '有輸入時依你的需求配對。智慧配對沒有結果時，會接著搜尋相關公開名片。'
  ]) rules.append(element('li',text));
  section.append(element('h4','配對規則'),rules);
  return section;
}

function proactiveBrief(card) {
  const compact = value => typeof value === 'string' ? value.trim().replace(/\s+/g,' ').slice(0,84) : '';
  for (const raw of [card['自訂名片設定'],card.customConfig,card.custom_config]) {
    try {
      const config = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const intent = config?.businessIntent;
      if (!compact(intent?.seek) && !compact(intent?.offer)) continue;
      const details = [['seek','正在尋找'],['offer','可提供'],['collaboration','合作方式']]
        .map(([key,label]) => [label,compact(intent?.[key])])
        .filter(([,value]) => value)
        .map(([label,value]) => `${label}：${value}`);
      if (details.length) return {need:details.join('；'),source:'公開名片的業務需求'};
    } catch { /* A legacy alias may still contain the saved intent. */ }
  }
  const services = [card['主要業種'] || card.industry,card['職稱'] || card.title,card['服務項目'] || card.services]
    .map(compact).filter(value => value && !['-','無','未填寫','未設定'].includes(value));
  if (!services.length) return null;
  return {
    need:`我的行業與服務：${[...new Set(services)].join('、')}。尋找服務互補、能共享客群或共同推廣的合作對象。`,
    source:'公開名片的業種與服務'
  };
}

function scoredMatches(result, limit = 5) {
  const scores = result.data.filter(match => match?.rowId && Number.isFinite(match.score) && match.score>=0 && match.score<=100);
  const distinct = new Map();
  for (const match of scores.sort((a,b) => b.score-a.score)) {
    const handle = String(match.rowId);
    if (!distinct.has(handle)) distinct.set(handle,{
      handle,score:match.score,reason:typeof match.reason==='string' ? match.reason.trim() : ''
    });
    if (distinct.size===limit) break;
  }
  let notice = '';
  if (result.quotaDeferred) notice = '配對服務的使用額度已達上限，顯示規則與既有配對結果。';
  else if (result.aiFailed) notice = 'AI 暫時無法完成分析，已改用規則與既有配對結果。';
  else if (result.fallback) notice = '顯示既有與規則配對結果。';
  return {top:[...distinct.values()],notice};
}

async function readCollectionRecommendations(chat) {
  const response = await window.readCollectedMatchCards();
  const cards = Array.isArray(response) ? response : response?.data;
  if (response?.success===false || !Array.isArray(cards)) throw Error('暫時無法讀取自己的收藏名片。');
  const ranked = cards.flatMap(card => {
    const match = card?.aiMatch;
    const name = card?.name || card?.['姓名'] || card?.englishName || card?.['英文名'];
    if (!card?.rowId || !name || match?.status!=='completed' || !isHighScore(match.score) || !['ai','rules'].includes(match.source)) return [];
    return [{
      name,company:card.companyName || card['公司名稱'],title:card.title || card['職稱'],
      score:Math.round(match.score),reason:match.reason,collection:card
    }];
  }).sort((a,b)=>b.score-a.score);
  const eligible = [];
  for (let offset = 0; offset < ranked.length && eligible.length < 5; offset += 20) {
    const batch = ranked.slice(offset,offset+20);
    const { excluded } = await chat.request('/market/collection-recommendation-exclusions',{handles:batch.map(match=>match.collection.rowId)});
    if (!Array.isArray(excluded)) throw Error('暫時無法確認收藏推薦資格。');
    const skip = new Set(excluded);
    eligible.push(...batch.filter(match=>!skip.has(match.collection.rowId)));
  }
  return eligible.slice(0,5);
}

window.restoreAllianceMarket = function(destination) {
  if (!MARKET_RETURN_VIEWS.includes(destination)) return false;
  const uid = window.currentUserProfile?.userId;
  let saved;
  try {
    saved = JSON.parse(sessionStorage.getItem(MARKET_RETURN_KEY) || 'null');
    sessionStorage.removeItem(MARKET_RETURN_KEY);
  } catch { /* The destination still works when storage is unavailable. */ }
  const state = uid && saved?.uid===uid && saved.view===destination && saved.until>Date.now() ? saved : {};
  window.openAllianceMarket(undefined,{...state,view:destination});
  return true;
};

async function openPrivateCollection(mode,opener,{parent,getClient,detail,external}) {
  let chat;
  try { chat = getClient(); }
  catch (error) { return window.showToast?.(error.message,true); }
  const {box,body} = detail('我的名片冊','×',{kind:'collection',opener});
  const scope = new AbortController();
  const isCurrent = () => {
    if (!box.open || !parent.open) return false;
    if (chat.current()) return true;
    box.close();
    return false;
  };
  box.addEventListener('close',() => { scope.abort(); body.replaceChildren(); },{once:true});
  document.addEventListener('visibilitychange',isCurrent,{signal:scope.signal});
  window.addEventListener('focus',isCurrent,{signal:scope.signal});
  window.addEventListener('pagehide',() => box.close(),{signal:scope.signal});
  const status = element('p','載入收藏名片中…');
  status.setAttribute('role','status');
  body.append(status);
  try {
    const {mountAllianceCollection} = await import('./alliance-collection.js?v=2');
    if (isCurrent()) mountAllianceCollection(body,{mode,isCurrent,openCard});
  } catch {
    if (isCurrent()) status.textContent = '暫時無法開啟名片冊，請重新開啟。';
  }

  function openCard(card,cardOpener,callbacks) {
    const scroll = body.scrollTop;
    const popup = detail('名片詳細資料','×',{kind:'collected-card',opener:cardOpener});
    const detailCurrent = () => popup.box.open && isCurrent();
    const closeDetail = () => popup.box.close();
    let reviewBox;
    scope.signal.addEventListener('abort',closeDetail,{once:true});
    popup.box.addEventListener('close',() => {
      scope.signal.removeEventListener('abort',closeDetail);
      reviewBox?.close();
      if (isCurrent()) {
        callbacks.onClose();
        body.scrollTop = scroll;
      }
    },{once:true});
    popup.box.addEventListener('cancel',event => {
      if (popup.box.querySelector('.app-notify-layer,#akaffit-scan-draft,#akaffit-card-review,#my-card-wysiwyg-modal:not(.hidden)')) event.preventDefault();
    });
    const mounted = window.mountCollectedCardDetail?.(card,{
      body:popup.body,host:popup.box,isCurrent:detailCurrent,sameSession:() => chat.current(),
      onCard(updated) {
        popup.header.querySelector('h3').textContent = updated['姓名'] || updated['英文名'] || updated.name || '名片詳細資料';
        callbacks.onCard(updated);
      },
      onDelete:callbacks.onDelete,review,
      navigateToRecommendation() {
        if (!detailCurrent()) return false;
        popup.box.close();
        box.close();
        external(() => window.goPage?.('matchmake'));
        return true;
      }
    });
    if (!mounted) popup.body.append(element('p','目前無法開啟這張收藏名片。'));

    function review(rowId) {
      if (!detailCurrent() || reviewBox?.open) return;
      const view = detail('編輯收藏名片','×',{
        kind:'card-review',opener:popup.body.querySelector('[data-edit-cardcool]')
      });
      reviewBox = view.box;
      const reviewCurrent = () => view.box.open && detailCurrent();
      void window.renderCardCoolReviewPage('',rowId,{
        container:view.body,isCurrent:reviewCurrent,close:() => view.box.close(),
        onSaved:() => refreshCollectedCard(rowId,detailCurrent)
      });
    }
  }

  async function refreshCollectedCard(rowId,detailCurrent) {
    try {
      const result = await window.readCollectedMatchCards();
      if (!detailCurrent()) return;
      const cards = Array.isArray(result) ? result : result?.data;
      const card = window.getAllianceCollectionRows(cards,'latest').find(row => String(row.card.rowId || row.card.row_id) === rowId)?.card;
      if (card) window.openCardDetail(card);
    } catch {
      if (detailCurrent()) window.showToast?.('名片已儲存，請重新開啟名片冊載入最新資料。');
    }
  }
}

window.openTownPrivateCollection = function(townDialog,opener) {
  if (!townDialog?.open || !townDialog.isConnected || document.querySelector('.good-buy-town-private-popup[open]')) return;
  let chat;
  return openPrivateCollection('latest',opener,{
    parent:townDialog,
    getClient() {
      chat = createChatClient({
        base:window.Config?.WORKER_URL || window.WORKER_URL,
        isCurrent:() => townDialog.open && townDialog.isConnected
      });
      return chat;
    },
    detail(title,closeLabel,options) {
      const panel = marketDetail(title,closeLabel,{parent:townDialog,...options});
      panel.box.classList.add('good-buy-town-private-popup');
      if (options.kind === 'collection') {
        const closeWithTown = () => panel.box.close();
        townDialog.addEventListener('close',closeWithTown,{once:true});
        panel.box.addEventListener('close',() => {
          townDialog.removeEventListener('close',closeWithTown);
          chat.close();
        },{once:true});
      }
      return panel;
    },
    external(handler) {
      if (townDialog.open) townDialog.close();
      handler();
    }
  });
};

window.openAllianceMarket = function(parent, restored = {}) {
  if (document.querySelector('.market-dialog[open]')) return;
  const opener = document.activeElement;
  const dialog = element('dialog','','market-dialog');
  dialog.setAttribute('aria-labelledby','market-title');
  dialog.innerHTML = `
    <header class="market-header"><button type="button" data-back>‹ 返回</button><h2 id="market-title">商盟集市</h2><button type="button" data-music>播放配樂</button></header>
    <div class="market-scroll">
      <img class="market-scene" data-teahouse width="1320" height="600" decoding="async" alt="古代茶樓裡，客人分桌喝茶交談，前景兩人交換紙名片。" hidden>
      <div class="market-shop-scene" data-shop-scene hidden>
        <img class="market-scene" data-shop-street width="1320" height="600" decoding="async" fetchpriority="low" alt="石板街兩側排列著食攤、果攤、布莊和陶器店，商販吆喝招客，行人穿梭其間。">
        <video class="market-shop-motion" loop muted playsinline preload="none" aria-hidden="true"></video>
        <button class="market-shop-motion-toggle" type="button" aria-label="播放好店街動畫" hidden>▶</button>
      </div>
      <small class="market-shop-audio-credit">叫賣錄音由 <a href="https://openmuseum.tw/muse/digi_object/c5b8fcd90a3f1fce2b1f03398b48f295" target="_blank" rel="noopener noreferrer">吳燦政</a> 採錄 · <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener noreferrer">CC BY 3.0</a> · 剪輯混音</small>
      <section class="market-upload" aria-label="收藏名片上傳" hidden>
        <header><h3>收藏名片</h3><button type="button" data-tutorial-open="collection" aria-haspopup="dialog">操作教學</button></header>
        <div class="market-upload-actions">
          <button type="button" data-market-upload="camera">拍照掃描</button>
          <button type="button" data-market-upload="gallery">相簿上傳</button>
          <input type="file" data-market-file="camera" accept="image/*" capture="environment" hidden>
          <input type="file" data-market-file="gallery" accept="image/*" hidden>
        </div>
        <p class="market-upload-message" role="status"></p>
      </section>
      <form class="market-search"><input aria-label="搜尋姓名、公司或專長" placeholder="搜尋姓名、公司或專長" type="search" maxlength="60"><button>搜尋</button></form>
      <section data-map>
        <div class="market-map" aria-label="集市地圖">
          <div class="market-street" aria-hidden="true">
            <span class="market-route market-traveler"></span>
            <span class="market-route market-traveler market-traveler-next"></span>
            <span class="market-route market-shopper"></span>
            <span class="market-route market-shopper market-shopper-next"></span>
            <span class="market-route market-cart"></span>
            <span class="market-route market-stallkeeper"></span>
            <span class="market-route market-stallkeeper market-stallkeeper-east"></span>
          </div>
          <button type="button" data-hall>名片會館</button><button type="button" data-shops>好店街</button><button type="button" data-strategist>諸葛神算</button>
          <button type="button" data-literary-gathering aria-haspopup="dialog">城門告示亭</button>
        </div>
        <button class="market-book" type="button" data-private>我的名片冊 <small>僅自己可見</small></button>
      </section>
      <section data-results hidden>
        <div class="market-filters" role="group" aria-label="商盟集市瀏覽方式">
          <button type="button" data-all aria-pressed="true">公開名片</button><button type="button" data-open aria-pressed="false" hidden>已開店</button><button type="button" data-product-street aria-pressed="false" hidden>商店街</button><button type="button" data-online aria-pressed="false" hidden>在線名單</button><button type="button" data-cooperation aria-pressed="false" hidden>找合作</button><button type="button" data-strategist hidden>諸葛神算</button>
          <div class="market-collection-shortcuts" data-collection-shortcuts role="group" aria-label="我的名片冊" hidden>
            <button type="button" data-collection-sort="latest" aria-haspopup="dialog">最新收藏</button><button type="button" data-collection-sort="match" aria-haspopup="dialog">配對排名</button>
          </div>
        </div>
        <div data-directory-results><p data-status role="status"></p><div class="market-results"></div><button type="button" data-more hidden>載入更多</button></div>
        <section data-cooperation-panel aria-label="找合作" hidden></section>
      </section>
    </div>`;
  const $ = selector => dialog.querySelector(selector);
  const title = $('#market-title'), teahouse = $('[data-teahouse]'), shopStreet = $('[data-shop-street]');
  const shopScene = $('[data-shop-scene]');
  const search = $('.market-search input'), map = $('[data-map]');
  const results = $('[data-results]'), rows = $('.market-results'), status = $('[data-status]'), more = $('[data-more]');
  const cooperationTab = $('[data-cooperation]'), directoryResults = $('[data-directory-results]');
  const productStreet = $('[data-product-street]');
  const collectionShortcuts = $('[data-collection-shortcuts]');
  const upload = $('.market-upload'), uploadMessage = $('.market-upload-message');
  const popups = new Set();
  let client, productRequest, generation = 0, filter = 'all', query = '', cursor = '', loading = false;
  const slowContentRequests = new Set();
  const syncShopStreetMotion = attachShopStreetMotion(shopScene,dialog,() => slowContentRequests.size > 0);
  const workerUrl = () => window.Config?.WORKER_URL || window.WORKER_URL || (typeof WORKER_URL === 'undefined' ? '' : WORKER_URL);
  const fetchContent = (input,options) => fetch(input,shopScene.hidden ? options : {...options,priority:'high'});

  async function readShopContent(read) {
    if (shopScene.hidden) return read();
    const timer = setTimeout(() => {
      slowContentRequests.add(timer);
      syncShopStreetMotion();
    },900);
    try { return await read(); }
    finally {
      clearTimeout(timer);
      if (slowContentRequests.delete(timer)) syncShopStreetMotion();
    }
  }

  const getClient = () => {
    if (client?.current()) return client;
    if (client) { dialog.close(); throw Error('登入身分已變更，請重新開啟。'); }
    client = createChatClient({base:workerUrl(),isCurrent:() => dialog.open,fetcher:fetchContent});
    return client;
  };
  const cooperationHall = mountCooperationHall($('[data-cooperation-panel]'),{detail,getClient});
  function external(handler) {
    dialog.close();
    if (parent?.open) parent.close();
    handler();
  }
  function showMap() {
    generation++;
    productRequest?.abort();
    cooperationHall.close();
    cooperationHall.reset();
    dialog.classList.remove('market-cooperation-active');
    search.form.hidden = false;
    directoryResults.hidden = false;
    filter = 'all';
    setSearchMode(false);
    title.textContent = '商盟集市';
    setSoundScene('music');
    teahouse.hidden = true;
    shopScene.hidden = true;
    upload.hidden = true;
    syncShopStreetMotion();
    map.hidden = false;
    results.hidden = true;
    search.value = '';
    $('.market-scroll').scrollTop = 0;
  }
  function detail(titleText, closeLabel = '關閉', {kind, opener} = {}) {
    const panel = marketDetail(titleText,closeLabel,{parent:dialog,kind,opener});
    const {box} = panel;
    popups.add(box);
    box.addEventListener('close',() => popups.delete(box),{once:true});
    return panel;
  }
  for (const button of upload.querySelectorAll('[data-market-upload]')) {
    const input = upload.querySelector(`[data-market-file="${button.dataset.marketUpload}"]`);
    let pickerClient;
    button.onclick = () => {
      uploadMessage.textContent = '';
      if (!window.__A_KAFFIT_FULL_CARD_WORKFLOW__) {
        uploadMessage.textContent = '名片掃描正在載入，請稍後再試。';
        return;
      }
      try { pickerClient = getClient(); }
      catch (error) { uploadMessage.textContent = error.message; return; }
      input.click();
    };
    input.addEventListener('cancel',() => { pickerClient = null; });
    input.addEventListener('change',() => {
      const session = pickerClient;
      pickerClient = null;
      if (!input.files?.length) return;
      if (upload.hidden || !session?.current()) {
        input.value = '';
        uploadMessage.textContent = '登入狀態已變更，請重新開啟名片會館。';
        return;
      }
      const {box,body,header} = detail('上傳收藏名片','×',{kind:'upload',opener:button});
      const scope = new AbortController();
      const isCurrent = () => box.open && !upload.hidden && session.current();
      const checkSession = () => { if (!isCurrent()) box.close(); };
      const close = header.querySelector('button');
      body.append(element('p','正在準備名片照片…'));
      box.addEventListener('close',() => scope.abort(),{once:true});
      box.addEventListener('cancel',event => { if (close.disabled) event.preventDefault(); });
      window.addEventListener('focus',checkSession,{signal:scope.signal});
      window.addEventListener('pagehide',() => box.close(),{signal:scope.signal});
      void window.recognizeCard(input,{
        host:box,isCurrent,
        onSaving(saving) { close.disabled = saving; },
        onFinish({saved,error}) {
          if (isCurrent() && (saved || error)) uploadMessage.textContent = saved ? '已儲存至收藏名片。' : error;
          box.close();
        }
      });
    });
  }
  const openCollection = (mode,opener) => openPrivateCollection(mode,opener,{parent:dialog,getClient,detail,external});
  const readPublicCard = (chat, handle, recommendation = false) => chat.request('/market/card?'+new URLSearchParams({handle,...(recommendation ? {recommendation:'1'} : {})}));
  async function openElectronicCard(person, opener) {
    const {box,body} = detail('電子名片','×',{kind:'card',opener});
    let cardClient;
    const current = () => dialog.open && box.open && (!cardClient || cardClient.current());
    try {
      await window.renderMarketElectronicCard(body,person.handle,async () => {
        getClient();
        cardClient = createChatClient({base:workerUrl(),isCurrent:() => dialog.open && box.open,fetcher:fetchContent});
        box.addEventListener('close',() => cardClient.close(),{once:true});
        const {card} = await readShopContent(() => readPublicCard(cardClient,person.handle));
        if (!card) throw Error('目前無法查看這張電子名片。');
        return card;
      },current);
    } finally {
      if (box.open && !current()) box.close();
    }
  }
  async function openStorefront(shopId, opener, productId = '') {
    const {box,body} = detail(productId ? '商品詳情' : '店面','×',{kind:'store',opener});
    try {
      const chat = getClient();
      await readShopContent(() => window.mountStorefrontPopup(body,shopId,() => box.open && chat.current(),productId));
    } catch (error) {
      if (box.open) {
        const status = element('p',error.message || '店面暫時無法載入。');
        status.setAttribute('role','status');
        body.replaceChildren(status);
      }
    }
  }
  function openLetter(person, draft = '你好，我在商盟集市看到你的名片，想和你聊聊合作。') {
    const {box,body} = detail('遞合作帖');
    const form = element('form');
    const label = element('label','給 '+person.name);
    const input = element('textarea');
    input.maxLength = 2000;
    input.rows = 5;
    input.required = true;
    input.value = draft;
    label.append(input);
    const response = element('p');
    response.setAttribute('role','status');
    const send = element('button','送出合作帖','market-primary');
    send.type = 'submit';
    form.append(label,response,send);
    body.append(form);
    let pending, sending = false;
    form.onsubmit = async event => {
      event.preventDefault();
      if (sending || !input.value.trim()) return;
      sending = true;
      send.disabled = true;
      input.readOnly = true;
      pending ||= {cardHandle:person.handle,body:input.value.trim(),clientId:crypto.randomUUID()};
      response.textContent = '正在送出…';
      try {
        const result = await getClient().request('/market/letters',pending);
        if (!dialog.open || !box.open) return;
        const success = element('p','合作帖已送出');
        success.setAttribute('role','status');
        body.replaceChildren(success,action('查看站內對話',() => {
          box.close();
          external(() => window.openExchangeZone?.({tab:'threads',threadId:result.id}));
        },'market-primary'));
      } catch (error) {
        if (box.open) {
          response.textContent = error.message;
          send.textContent = '重試送出';
          send.disabled = false;
        }
      } finally { sending = false; }
    };
  }
  async function requestMatches(query, ownId, signal) {
    let response;
    try {
      response = await fetch(workerUrl(),{
        method:'POST', cache:'no-store', credentials:'omit', signal,
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'matchmakeContacts',payload:{
          lineAccessToken:window.liff.getAccessToken(), poolScope:'public', relevanceMode:'alliance-public-v1', query, currentCardRowId:ownId
        }})
      });
    } catch (error) {
      if (signal.aborted) throw error;
      throw Error('暫時連不上配對服務，請確認網路後再試。');
    }
    const result = await response.json().catch(error => {
      if (signal.aborted) throw error;
      return null;
    });
    if (response.status===429) throw Error('配對服務暫時限制請求，請稍後再試。');
    if ([401,403].includes(response.status) || /Access Denied.*(?:LINE|TOKEN|AUTHENTIC)/i.test(result?.error || '')) {
      throw Error('LINE 登入狀態已變更，請重新開啟點數通再試。');
    }
    if (response.ok && result?.success===false && result.error==='目前沒有可配對的公開名片') {
      return {poolScope:'public',data:[]};
    }
    if (!response.ok || result?.success!==true) throw Error(result?.error || '暫時無法分析，請稍後再試。');
    if (result.poolScope!=='public' || !Array.isArray(result.data)) throw Error('暫時無法確認公開配對名單，請稍後再試。');
    return result;
  }
  function recommendationCard(match, index, need, collapsible) {
    const card = element(collapsible?'details':'article','','market-person');
    const heading = element(collapsible?'summary':'div','','market-recommend-heading');
    const name = `${index+1}. ${match.name}`;
    const business = [match.company,match.title].filter(Boolean).join('・');
    const body = collapsible ? element('div','','market-recommend-body') : card;
    if (collapsible) {
      card.classList.add('market-recommend-collapsible');
      const identity = element('span','','market-recommend-identity');
      identity.append(element('strong',name,'market-recommend-name'));
      if (business) identity.append(element('small',business,'market-recommend-business'));
      heading.append(identity);
    } else heading.append(element('h4',name));
    heading.append(element('strong',match.score===undefined?'公開名片':`${match.score}%`,'market-score'));
    card.append(heading);
    if (match.collection || match.score!==undefined) body.append(element('p',match.collection?'我的收藏 · 僅自己可見':'公開名片'));
    if (business && !collapsible) body.append(element('p',business));
    const analysis = element('div','','market-recommend-analysis');
    analysis.append(element('h5','合作分析'),element('p',match.reason || '可查看名片上的服務資料，再確認合作意願。'));
    if (match.offer) analysis.append(element('h5','對方公開服務'),element('p',match.offer));
    const buttons = element('div','','market-actions');
    const draft = need ? `你好，我在商盟集市看到你的名片。我正在找這方面的合作：${need}。想了解你的服務是否適合，方便聊聊嗎？` : undefined;
    if (match.collection) buttons.append(action('查看收藏名片',() => {
      if (!client?.current()) { dialog.close(); return; }
      for (const popup of popups) if (popup.open) popup.close();
      external(()=>window.openCardDetail?.(match.collection));
    }));
    else buttons.append(action('查看名片',event => openElectronicCard(match,event.currentTarget)),action('遞合作帖',() => openLetter(match,draft),'market-primary'));
    body.append(analysis,buttons);
    if (collapsible) card.append(body);
    return card;
  }
  async function verifyCards(chat, entries, recommendation = false) {
    const verify = async match => {
      try {
        const {card} = await readPublicCard(chat,match.handle,recommendation);
        if (!card?.name) return null;
        return {...match,name:card.name,company:card.companyName,title:card.title,offer:card.services || card.description};
      } catch (error) {
        if (error.status===404) return null;
        throw error;
      }
    };
    const verified = [];
    for (let offset = 0; offset < entries.length && verified.length < 5; offset += 5) {
      const cards = await Promise.all(entries.slice(offset,offset+5).map(verify));
      verified.push(...cards.filter(Boolean));
    }
    return verified.slice(0,5);
  }
  function openStrategist(restoredStrategy = undefined) {
    const panel = detail('諸葛神算','‹ 返回');
    const {box,body} = panel;
    const form = element('form');
    form.noValidate = true;
    const label = element('label','你想找什麼合作對象？');
    const input = element('textarea');
    input.rows = 3;
    input.maxLength = 300;
    input.required = true;
    input.placeholder = '例如：我是民宿，想找附近的餐廳一起推出住宿餐飲套票';
    if (typeof restoredStrategy?.need==='string') input.value = restoredStrategy.need.slice(0,300);
    label.append(input);
    let pending;
    const submit = element('button','分析合作對象','market-primary');
    submit.type = 'submit';
    const recommend = action('主動推薦',() => {
      const need = input.value.trim();
      void analyze(need,{automatic:!need,recommendation:true});
    });
    submit.setAttribute('aria-label','分析合作對象');
    recommend.setAttribute('aria-label','主動推薦');
    const buttons = element('div','','market-actions');
    buttons.append(recommend,submit);
    const heading = element('h4','推薦名單','market-strategist-results-title');
    const status = element('p','','market-strategist-status');
    status.setAttribute('role','status');
    const nextStep = element('div','','market-actions');
    nextStep.hidden = true;
    const inputError = element('p','','market-strategist-field-error');
    inputError.id = 'market-strategist-input-error';
    inputError.setAttribute('role','alert');
    input.setAttribute('aria-describedby',inputError.id);
    input.addEventListener('input',() => {
      inputError.textContent = '';
      input.removeAttribute('aria-invalid');
      if (pending?.automatic) updateControls('automatic');
    });
    const ranked = element('div','','market-results');
    form.append(label,inputError,buttons,status,nextStep);
    body.append(form,strategistRules(),heading,ranked);
    presentStrategist(panel);
    box.addEventListener('close',() => pending?.controller.abort(),{once:true});
    function showRequirement(code) {
      const registration = code==='MEMBER_REQUIRED' || code==='REGISTRATION_REQUIRED';
      if (!registration && code!=='OWN_CARD_REQUIRED') return false;
      status.textContent = registration ? '請先完成會員註冊，才能使用諸葛神算配對。' : '請先建立或認領自己的電子名片，才能使用諸葛神算配對。';
      const open = registration ? () => window.openProfileRegistrationPanel?.() : () => {
        window.goPage?.('admin-settings');
        window.focusMyECardSection?.();
      };
      nextStep.replaceChildren(action(registration?'前往會員註冊':'前往我的名片',() => {
        box.close();
        external(open);
      }));
      nextStep.hidden = false;
      return true;
    }
    function updateControls(mode = '') {
      const recommending = mode==='recommendation' || (mode==='automatic' && !input.value.trim());
      const searchingTypedNeed = mode==='manual' || mode==='recommendation';
      recommend.disabled = recommending || mode==='manual';
      submit.disabled = input.readOnly = searchingTypedNeed;
      recommend.textContent = recommending ? '主動推薦中…' : '主動推薦';
      submit.textContent = mode==='manual' ? '分析中…' : '分析合作對象';
      recommend.setAttribute('aria-busy',String(recommending));
      submit.setAttribute('aria-busy',String(mode==='manual'));
    }
    function showStrategyCards(matches,need,collapsible = false) {
      ranked.replaceChildren(...matches.map((match,index) => recommendationCard(match,index,need,collapsible)));
    }
    async function analyze(need,{automatic = false,recommendation = false} = {}) {
      if (automatic ? pending : !need || (pending && !pending.automatic)) return;
      pending?.controller.abort();
      pending = null;
      updateControls();
      nextStep.hidden = true;
      ranked.replaceChildren();
      if (window.currentUser?.isRegistered===false) {
        showRequirement('REGISTRATION_REQUIRED');
        return;
      }
      const own = window.currentUserCard;
      const ownId = own?.rowId || own?.row_id || own?.id;
      const filterReferrals = automatic || recommendation;
      const publicCard = ownId && own.visibility==='public';
      heading.textContent = automatic ? '推薦名單' : '分析結果';
      const isPlatformAdmin = window.userRole==='admin' || window.currentUser?.role==='admin';
      const canScore = publicCard && (isPlatformAdmin || [true,'true',1,'1'].includes(own.poolEligible ?? own.pool_eligible));
      const brief = automatic && publicCard ? proactiveBrief(own) : null;
      const query = brief?.need || need;
      const controller = new AbortController();
      const run = pending = {controller,automatic};
      updateControls(automatic ? 'automatic' : recommendation ? 'recommendation' : 'manual');
      const current = () => box.open && pending===run;
      const source = brief ? `依${brief.source}推薦。` : '';
      status.textContent = automatic ? '正在找高分合作對象…' : '正在搜尋符合需求的合作對象…';
      try {
        const chat = getClient();
        const checkResponse = () => {
          if (!current()) return false;
          if (!chat.current()) throw Error('LINE 登入狀態已變更，請重新開啟點數通再試。');
          return true;
        };
        if (!publicCard) {
          await chat.request('/me');
          if (!checkResponse()) return;
        }
        let collected = [], rankingNotice = '';
        if (automatic) {
          const [publicRead,collectionRead] = await Promise.allSettled([
            publicCard ? chat.request('/market/recommendations').then(result=>{
              if (!checkResponse()) return [];
              if (!Array.isArray(result.items)) throw Error('公開配對暫時無法讀取。');
              const highScores = result.items.filter(match=>match?.handle && isHighScore(match.score))
                .sort((a,b)=>b.score-a.score).slice(0,5);
              return verifyCards(chat,highScores,true);
            }) : Promise.resolve([]),
            readCollectionRecommendations(chat)
          ]);
          if (!checkResponse()) return;
          if (publicRead.status==='rejected') {
            if (showRequirement(publicRead.reason?.code)) return;
            rankingNotice += '公開配對暫時無法讀取。';
          }
          if (collectionRead.status==='fulfilled') collected = collectionRead.value;
          else rankingNotice += '收藏配對暫時無法讀取。';
          const verified = publicRead.value || [];
          if (verified.length) {
            showRankedRecommendations(verified,collected,rankingNotice);
            return;
          }
        }
        const key = automatic && canScore && query ? JSON.stringify([window.currentUserProfile.userId,ownId,query]) : '';
        let selection = key && proactiveCache?.key===key && proactiveCache.expires>Date.now() ? proactiveCache.selection : null;
        if (canScore && query && !selection) {
          const timer = setTimeout(() => controller.abort(),10000);
          try {
            selection = scoredMatches(await requestMatches(query,ownId,controller.signal),filterReferrals ? 25 : 5);
          } catch {
            selection = {top:[],notice:'智慧配對暫時無法完成。'};
          } finally {
            clearTimeout(timer);
          }
          if (!checkResponse()) return;
          if (key && selection.top.some(match=>isHighScore(match.score))) proactiveCache = {key,selection,expires:Date.now()+600000};
        }
        const scored = selection?.top || [];
        let matches = await verifyCards(chat,automatic ? scored.filter(match=>isHighScore(match.score)) : scored,filterReferrals);
        if (!checkResponse()) return;
        if (automatic) {
          if (matches.length || collected.length) showRankedRecommendations(matches,collected,rankingNotice);
          else status.textContent = `${rankingNotice || selection?.notice || ''}目前沒有可顯示的 70 分以上配對。可輸入合作需求再分析。${PARTNER_MATCH_REQUIREMENTS}`;
          return;
        }
        if (!matches.length) {
          heading.textContent = '公開名片結果';
          status.textContent = '正在搜尋相關的公開名片…';
          const fallback = await chat.request('/market/partners',{query,...(filterReferrals ? {recommendation:true} : {})});
          if (!checkResponse()) return;
          if (!Array.isArray(fallback.items)) throw Error('暫時無法確認公開名片，請稍後再試。');
          matches = await verifyCards(chat,fallback.items.slice(0,5),filterReferrals);
          if (!checkResponse()) return;
          if (matches.length) {
            status.textContent = `${selection?.notice || ''}從公開名片找到 ${matches.length} 位相關合作對象。`;
            showStrategyCards(matches,need,recommendation);
            return;
          }
          const emptyMessage = fallback.limited ? '本次搜尋範圍內沒有符合需求的公開名片。' : '目前找不到符合這項合作需求的公開名片。';
          status.textContent = `${selection?.notice || ''}${emptyMessage}${PARTNER_MATCH_REQUIREMENTS}`;
          return;
        }
        status.textContent = `${source}${selection.notice}${matches.length} 位推薦，依匹配分數排序。`;
        showStrategyCards(matches,need,recommendation);
      } catch (error) {
        if (current() && !showRequirement(error.code)) status.textContent = error.name==='AbortError' ? '分析逾時，請稍後再試。' : (error.message || '暫時無法分析，請稍後再試。');
      } finally {
        if (pending===run) {
          pending = null;
          updateControls();
        }
      }
    }
    function showRankedRecommendations(publicMatches,collected,notice) {
      const matches = [...publicMatches,...collected].sort((a,b)=>b.score-a.score);
      status.textContent = `${notice}${matches.length} 位高分推薦，依匹配分數排序。`;
      showStrategyCards(matches,'',true);
    }
    async function restoreRecommendations(snapshot) {
      if (!Array.isArray(snapshot?.items)) {
        status.textContent = '請選擇主動推薦或分析合作對象。';
        return;
      }
      const need = input.value.trim();
      const run = pending = {controller:new AbortController(),automatic:true};
      updateControls('automatic');
      status.textContent = '正在恢復原本的推薦名單…';
      const current = () => box.open && pending===run;
      try {
        const chat = getClient();
        const entries = snapshot.items.slice(0,5).filter(item=>typeof item?.handle==='string');
        const [publicRead,collectionRead] = await Promise.allSettled([
          verifyCards(chat,entries,!need || snapshot.recommendation===true),
          need ? Promise.resolve([]) : readCollectionRecommendations(chat)
        ]);
        if (!current() || !chat.current()) return;
        const matches = [...(publicRead.value || []),...(collectionRead.value || [])];
        if (!need) matches.sort((a,b)=>b.score-a.score);
        heading.textContent = need ? '分析結果' : '推薦名單';
        status.textContent = matches.length ? `已恢復 ${matches.length} 位可查看的合作對象。` : '原名單目前沒有可查看的名片，可重新推薦。';
        showStrategyCards(matches,need,!need);
      } catch (error) {
        if (current()) status.textContent = error.message || '暫時無法恢復推薦名單。';
      } finally {
        if (pending===run) { pending = null; updateControls(); }
      }
    }
    form.onsubmit = event => {
      event.preventDefault();
      const need = input.value.trim();
      if (!need) {
        inputError.textContent = '請先輸入想找的合作對象。';
        input.setAttribute('aria-invalid','true');
        input.focus();
        return;
      }
      void analyze(need);
    };
    if (restoredStrategy===undefined) void analyze('',{automatic:true});
    else void restoreRecommendations(restoredStrategy);
  }
  function personCard(person) {
    const card = element('article','','market-person');
    const copy = element('div');
    copy.append(element('h3',person.name));
    const business = [person.company,person.title].filter(Boolean).join('・');
    if (business) copy.append(element('p',business));
    if (person.shopId) copy.append(element('small','已開店','market-shop-tag'));
    const heading = element('div','','market-person-heading');
    heading.append(avatar(person),copy);
    card.append(heading);
    if (person.summary) card.append(element('p',person.summary,'market-summary'));
    const buttons = element('div','','market-actions');
    buttons.append(action('查看名片',event => openElectronicCard(person,event.currentTarget)),action('遞合作帖',() => openLetter(person),'market-primary'));
    if (person.shopId) buttons.append(action('看店面',event => openStorefront(person.shopId,event.currentTarget)));
    card.append(buttons);
    return card;
  }
  function productCard(product) {
    const card = element('article','','market-product');
    const link = action('',event => openStorefront(product.shop.id,event.currentTarget,product.id));
    const picture = element('span','','market-product-photo');
    const placeholder = element('span','暫無圖片');
    placeholder.setAttribute('aria-hidden','true');
    picture.append(placeholder);
    try {
      const url = new URL(product.image_url);
      if (url.protocol === 'https:' && !url.username && !url.password) {
        const image = element('img');
        image.alt = '';
        image.loading = 'lazy';
        image.decoding = 'async';
        image.referrerPolicy = 'no-referrer';
        image.addEventListener('error',() => image.remove(),{once:true});
        image.src = url.href;
        picture.append(image);
      }
    } catch { /* The empty image stays visible. */ }
    link.append(picture,element('span',product.title,'market-product-name'),element('span',product.shop.name,'market-product-store'),
      element('span',`NT$ ${(product.price_cents/100).toLocaleString('zh-TW')}`,'market-product-price'));
    card.append(link);
    return card;
  }
  async function publicProducts(params) {
    const url = new URL('/v1/store-shop/products',workerUrl());
    url.search = params;
    const request = new AbortController();
    productRequest = request;
    const timer = setTimeout(() => request.abort(),15000);
    try {
      const response = await fetchContent(url,{signal:request.signal,credentials:'omit'});
      const result = await response.json();
      if (!response.ok || result.success !== true || !Array.isArray(result.products)) throw Error('商品暫時無法載入。');
      return result;
    } finally {
      clearTimeout(timer);
      if (productRequest===request) productRequest = null;
    }
  }
  async function load(reset) {
    if (!reset && (loading || !cursor)) return;
    const ticket = ++generation;
    productRequest?.abort();
    if (reset) { rows.replaceChildren(); cursor = ''; }
    loading = true;
    more.disabled = true;
    more.hidden = true;
    const online = filter==='online';
    const products = filter==='products';
    const inCardHall = !teahouse.hidden;
    rows.classList.toggle('market-product-grid',products);
    status.textContent = products ? '載入商品中…' : online ? '確認在線名單…' : '載入公開名片…';
    try {
      const params = new URLSearchParams();
      if (query) params.set('q',query);
      if (filter==='shops') params.set('shops','1');
      if (online) params.set('online','1');
      if (cursor) params.set('after',cursor);
      const data = await readShopContent(() => products ? publicProducts(params) : getClient().request('/market?'+params));
      if (!dialog.open || ticket!==generation) return;
      if (products) rows.append(...data.products.map(productCard));
      else rows.append(...(inCardHall ? shuffledCards(data.items) : data.items).map(personCard));
      cursor = data.next || '';
      more.hidden = !cursor;
      more.textContent = products ? '載入更多商品' : online ? '繼續搜尋在線會員' : '載入更多';
      if (rows.children.length) status.textContent = '';
      else if (products) status.textContent = query ? '沒有符合條件的商品。' : '目前沒有公開上架的商品。';
      else if (!online) status.textContent = '沒有符合條件的公開名片。';
      else status.textContent = cursor ? '這批沒有符合條件的在線會員。' : '目前沒有符合條件的在線會員。';
    } catch (error) {
      if (dialog.open && ticket===generation) {
        status.textContent = products ? (error.name==='AbortError' ? '商品載入逾時。' : '商品暫時無法載入。') : error.message;
        status.append(action('重新載入',() => load(!cursor)));
      }
    } finally {
      if (ticket===generation) {
        loading = false;
        more.disabled = false;
      }
    }
  }
  function setSearchMode(products) {
    const label = products ? '搜尋商品或店名' : '搜尋姓名、公司或專長';
    search.placeholder = label;
    search.setAttribute('aria-label',label);
    search.maxLength = products ? 80 : 60;
  }
  function applyFilters(selected) {
    const products = selected==='products';
    const cooperation = selected==='cooperation';
    if (products !== (filter==='products')) search.value = '';
    filter = selected;
    search.form.hidden = cooperation;
    directoryResults.hidden = cooperation;
    dialog.classList.toggle('market-cooperation-active',cooperation);
    upload.hidden = cooperation || teahouse.hidden;
    setSearchMode(products);
    query = search.value.trim();
    $('[data-all]').setAttribute('aria-pressed',String(filter==='all'));
    $('[data-open]').setAttribute('aria-pressed',String(filter==='shops'));
    productStreet.setAttribute('aria-pressed',String(products));
    $('[data-online]').setAttribute('aria-pressed',String(filter==='online'));
    cooperationTab.setAttribute('aria-pressed',String(cooperation));
    if (cooperation) {
      generation++;
      productRequest?.abort();
      rows.replaceChildren();
      return cooperationHall.open();
    }
    cooperationHall.close();
    return load(true);
  }
  function enter(onlyShops) {
    title.textContent = onlyShops ? '好店街' : '名片會館';
    setSoundScene(onlyShops ? 'street' : 'music');
    teahouse.hidden = onlyShops;
    shopScene.hidden = !onlyShops;
    upload.hidden = onlyShops;
    productStreet.hidden = !onlyShops;
    $('[data-open]').hidden = !onlyShops;
    results.querySelector('[data-strategist]').hidden = !onlyShops;
    $('[data-online]').hidden = onlyShops;
    cooperationTab.hidden = onlyShops;
    collectionShortcuts.hidden = onlyShops;
    const scene = onlyShops ? shopStreet : teahouse;
    if (!scene.hasAttribute('src')) {
      const asset = onlyShops ? '../../assets/alliance-market-shop-street-v1.webp' : '../../assets/alliance-market-teahouse-v1.webp';
      scene.src = new URL(asset,import.meta.url).href;
    }
    map.hidden = true;
    results.hidden = false;
    $('.market-scroll').scrollTop = 0;
    const listing = applyFilters(onlyShops ? 'shops' : 'all');
    syncShopStreetMotion();
    return listing;
  }
  $('[data-back]').onclick = () => results.hidden ? dialog.close() : showMap();
  $('[data-hall]').onclick = () => enter(false);
  $('[data-shops]').onclick = () => enter(true);
  $('[data-literary-gathering]').onclick = event => {
    if (typeof window.openMemberEvents !== 'function') {
      window.showToast?.('活動列表暫時無法開啟，請重新整理再試。',true);
      return;
    }
    window.openMemberEvents('catalog','',{
      title:'城門告示亭',parent:dialog,opener:event.currentTarget,
      catalogScene:{
        src:new URL('../../assets/alliance-literary-gathering-v1.webp',import.meta.url).href,
        motionSrc:new URL('../../assets/alliance-literary-gathering-motion-v2.mp4',import.meta.url).href,
        alt:'古代商人在台上展示商品，台下來賓面向講者觀看。'
      }
    });
  };
  dialog.querySelectorAll('[data-strategist]').forEach(button => { button.onclick = () => openStrategist(); });
  $('[data-all]').onclick = () => teahouse.hidden ? enter(false) : applyFilters('all');
  $('[data-open]').onclick = () => applyFilters('shops');
  productStreet.onclick = () => applyFilters('products');
  $('[data-online]').onclick = () => applyFilters('online');
  cooperationTab.onclick = () => { if (filter !== 'cooperation') return applyFilters('cooperation'); };
  $('[data-private]').onclick = event => openCollection('latest',event.currentTarget);
  collectionShortcuts.querySelectorAll('[data-collection-sort]').forEach(button => {
    button.onclick = event => openCollection(button.dataset.collectionSort,event.currentTarget);
  });
  $('.market-search').onsubmit = event => {
    event.preventDefault();
    if (results.hidden) enter(false);
    else applyFilters(filter);
  };
  more.onclick = () => load(false);
  dialog.addEventListener('cancel',event => {
    if (!results.hidden) { event.preventDefault(); showMap(); }
  });
  const checkIdentity = () => { if (!document.hidden && client && !client.current() && dialog.open) dialog.close(); };
  document.addEventListener('visibilitychange',checkIdentity);
  dialog.addEventListener('close',() => {
    document.removeEventListener('visibilitychange',checkIdentity);
    productRequest?.abort();
    client?.close();
    cooperationHall.close();
    for (const box of popups) if (box.open) box.close();
    dialog.remove();
    if (parent?.open) opener?.focus();
  },{once:true});
  document.body.append(dialog);
  dialog.showModal();
  const fromShops = restored.view==='shops' || restored.view==='strategist-shops';
  const setSoundScene = attachAllianceMusic(dialog,$('[data-music]'),fromShops ? 'street' : 'music');
  if (fromShops || restored.view==='hall' || restored.view==='strategist-hall') {
    if (typeof restored.query==='string') search.value = restored.query.slice(0,60);
    void enter(fromShops).then(() => {
      if (dialog.open && !results.hidden && Number.isFinite(restored.scroll)) $('.market-scroll').scrollTop = restored.scroll;
    });
  }
  if (restored.view?.startsWith('strategist')) openStrategist(restored.strategy || null);
};
