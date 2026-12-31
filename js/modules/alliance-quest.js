import { attachAllianceMusic } from './alliance-music.mjs?v=6';
import { attachAllianceBuildingMap } from './alliance-building-map.mjs?v=3';
import { mountInviteLeaderboard } from './invite-leaderboard.mjs?v=2';
import { TRADE_CITIES, TRADE_VISIT_GOAL, readTradeVisits, recordTradeVisit } from './alliance-trade-routes.mjs?v=1';
import { countVisitedCarriageStores, openAllianceCarriage, syncVisitedCarriageStores } from './alliance-carriage-route.mjs?v=16&radar=1';

(() => {
  const entries = document.querySelectorAll('#alliance-quest-entry, #home-alliance-quest-entry');
  if (!entries.length) return;
  const dateFormat = new Intl.DateTimeFormat('zh-TW', { timeZone:'Asia/Taipei', dateStyle:'medium' });
  const numberFormat = new Intl.NumberFormat('zh-TW');
  let scene;

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function avatar(person) {
    const icon = node('span', Array.from(person.name || '會員').slice(0,2).join(''), 'alliance-avatar');
    icon.setAttribute('aria-hidden','true');
    if (person.avatarUrl) {
      const picture = node('img');
      picture.alt = '';
      picture.referrerPolicy = 'no-referrer';
      picture.decoding = 'async';
      picture.addEventListener('error', () => picture.remove(), { once:true });
      picture.src = person.avatarUrl;
      icon.append(picture);
    }
    return icon;
  }

  function formatDate(value) {
    if (!value) return '';
    const timestamp = value.replace(' ','T');
    const date = new Date(timestamp.length > 10 && !/(?:Z|[+-]\d{2}:\d{2})$/i.test(timestamp) ? timestamp+'Z' : timestamp);
    return Number.isFinite(date.getTime()) ? dateFormat.format(date) : '';
  }

  function showAudience(city, audience) {
    const badge = city.querySelector('.alliance-city-audience');
    if (!badge) return;
    const known = Number.isSafeInteger(audience?.followers) && audience.followers>=0;
    const count = known ? numberFormat.format(audience.followers)+' 人' : '統計暫未取得';
    badge.replaceChildren(node('span','商盟總人口數'),node('strong',count));
    if (known && audience.date) badge.append(node('small','截至 '+audience.date.replaceAll('-','/')));
  }

  function createCity(signal,onCarriage,onTradeRoute) {
    const city = node('div','','alliance-city');
    const status = node('p','三國通商 · 點城池開啟馬車商路','alliance-trade-instruction');
    status.setAttribute('role','status');
    city.append(status);
    const stage = node('div','','alliance-city-stage');
    stage.setAttribute('role','group');
    stage.setAttribute('aria-label','三國地圖・馬車商路');
    const map = node('div','','alliance-city-map');
    const cityLinks = node('nav','','alliance-city-links');
    cityLinks.setAttribute('aria-label','城池入口');
    const animation = node('canvas','','alliance-building-map');
    animation.setAttribute('aria-hidden','true');
    map.append(animation);
    const board = node('details','','alliance-board-trade');
    const boardRoutes = node('nav');
    boardRoutes.setAttribute('aria-label','棋盤商路城池');
    board.append(node('summary','棋盤商路'),boardRoutes);
    for (const route of TRADE_CITIES) {
      const mark = node('button','','alliance-city-mark alliance-city-mark-'+route.id);
      mark.type = 'button';
      mark.dataset.tradeCity = route.id;
      mark.setAttribute('aria-haspopup','dialog');
      mark.setAttribute('aria-label',route.name+'，馬車商路，自由參訪');
      const flag = node('span','⚑','alliance-trade-flag');
      flag.setAttribute('aria-hidden','true');
      mark.append(node('span',route.name),flag,node('small','自由參訪','alliance-visit-label'));
      mark.onclick = () => onCarriage(route,mark);
      cityLinks.append(mark);
      const boardRoute = node('button',route.name);
      boardRoute.type = 'button';
      boardRoute.dataset.boardTradeCity = route.id;
      boardRoute.onclick = () => onTradeRoute(route);
      boardRoutes.append(boardRoute);
    }
    stage.append(map,cityLinks);
    city.append(stage,node('span','','alliance-city-audience'),board);
    showAudience(city);
    attachAllianceBuildingMap(animation,signal);
    return city;
  }

  function paintBoardTradeFlags(city,owner) {
    for (const {id,name,flag} of TRADE_CITIES) {
      const boardRoute = city.querySelector('[data-board-trade-city="'+id+'"]');
      const boardCount = readTradeVisits(owner,id).size;
      const boardCompleted = boardCount===TRADE_VISIT_GOAL;
      boardRoute.classList.toggle('is-lit',boardCompleted);
      boardRoute.textContent = name+' '+(boardCompleted?'已點亮':boardCount+'/'+TRADE_VISIT_GOAL);
      boardRoute.setAttribute('aria-label',name+(boardCompleted?'，已點亮'+flag:`，已走訪 ${boardCount}／${TRADE_VISIT_GOAL} 家`));
    }
  }

  function renderPerson(target, person, ownActions, city, leaderboard) {
    const isSelf = Boolean(ownActions);
    const joinDate = formatDate(person.joinedAt);
    const profile = node('section','','alliance-card alliance-profile');
    const header = node('div','','alliance-profile-copy');
    const role = person.admin ? '總管' : person.full ? '雙向店家' : isSelf ? '已加入會員' : '已加入・尚未開通';
    header.append(node('h3',person.name),node('span',role,'alliance-badge'+(person.full||person.admin?'':' alliance-badge-muted')));
    if (isSelf && person.memberNumber) header.append(node('p','會員編號 '+person.memberNumber,'alliance-muted'));
    if (isSelf && joinDate) header.append(node('p','加入日期 '+joinDate,'alliance-muted'));
    if (person.shop) header.append(node('p',person.shop,'alliance-shop'));
    if (person.industry) header.append(node('p',person.industry,'alliance-muted'));
    if (!isSelf && person.publicCardId) {
      const card = node('a','查看會員名片','alliance-primary');
      const url = new URL(location.pathname,location.origin);
      url.searchParams.set('webCardId',person.publicCardId);
      card.href = url.href;
      card.target = '_blank';
      card.rel = 'noopener noreferrer';
      header.append(card);
    }
    profile.append(avatar(person),header);

    const journey = node('section','','alliance-card alliance-journey');
    journey.append(node('h3',isSelf?'我的完成狀態':'商盟旅程'));
    const chapters = node('ol');
    const chapter = !person.full ? 0 : person.creditedDeals > 0 ? 2 : 1;
    const completed = [true,person.full,person.creditedDeals>0];
    for (const [index,[title,description]] of [
      ['結識',isSelf?'加入點數通':'透過你的邀約加入'],
      ['會盟','開通雙向店家'],
      ['拓商','取得認列成交']
    ].entries()) {
      const step = node('li','','alliance-chapter');
      if (!isSelf && index === chapter) step.setAttribute('aria-current','step');
      const copy = node('span',description);
      if (!isSelf && index === 0 && joinDate) {
        copy.append(node('small','會員加入日 '+joinDate,'alliance-muted alliance-join-date'));
      }
      step.append(node('strong',title),copy);
      if (isSelf) step.append(node('span',completed[index]?'已完成':'未完成','alliance-step-status'+(completed[index]?' is-complete':'')));
      chapters.append(step);
    }
    journey.append(chapters);

    const performance = node('section','','alliance-card alliance-performance');
    const counters = node('dl','','alliance-counters'+(isSelf?' alliance-counters-own':''));
    const metrics = [['成功邀約',person.referrals],['雙向開通',person.fullReferrals],['認列成交',person.creditedDeals]];
    if (isSelf) metrics.push(['已拜訪店家',countVisitedCarriageStores(window.currentUserProfile?.userId),'carriageVisitedStores']);
    for (const [label,value,key] of metrics) {
      const metric = node('div','','alliance-metric');
      const count = node('dd',numberFormat.format(value));
      if (key) count.dataset[key] = '';
      metric.append(node('dt',label),count);
      counters.append(metric);
    }
    performance.append(node('h3',isSelf?'我的合作戰績':'合作戰績'),counters);
    if (isSelf) {
      const visitStatus = node('p','','alliance-muted');
      visitStatus.dataset.carriageSyncStatus = '';
      visitStatus.setAttribute('role','status');
      visitStatus.hidden = true;
      performance.append(visitStatus);
    }

    const records = node('section','','alliance-card');
    records.append(node('h3','近期成交'));
    const timeline = node('ul','','alliance-timeline');
    const paidDate = formatDate(person.lastPaidAt);
    timeline.append(node('li',paidDate?'最近一筆認列成交的收款日 '+paidDate:'目前沒有已認列的成交紀錄'));
    records.append(timeline);

    if (isSelf) {
      target.replaceChildren(city,profile,ownActions,journey,performance,leaderboard,records);
      if (!person.referrals && typeof window.showInviteLink === 'function') {
        const share = node('button','取得我的邀約連結','alliance-primary');
        share.type = 'button';
        share.onclick = () => {
          target.closest('dialog').close();
          window.showInviteLink();
        };
        records.append(share);
      }
      target.scrollTop = 0;
      return;
    }
    target.replaceChildren(city,profile,journey,performance,records);
    target.scrollTop = 0;
  }

  function currentToken() {
    return window.liff?.isLoggedIn?.() ? window.liff.getAccessToken?.() : '';
  }

  function open(opener, scrollTop, tradeReturn) {
    if (scene?.open) return;
    const dialog = scene = node('dialog','','alliance-dialog');
    dialog.setAttribute('aria-labelledby','alliance-title');
    dialog.innerHTML = `
      <header class="alliance-header">
        <button type="button" data-close autofocus><span aria-hidden="true">‹</span> 返回</button>
        <h2 id="alliance-title">商盟征途</h2>
        <button type="button" class="alliance-market-entry" data-market>商盟集市</button>
        <button type="button" data-music>播放配樂</button>
      </header>
      <div class="alliance-layout">
        <nav class="alliance-rail" aria-label="我的征途與邀約名單">
          <div class="alliance-self-slot" data-self></div>
          <h3>邀約名單</h3>
          <section data-full hidden><h4>雙向店家</h4></section>
          <section data-other hidden><h4>已加入</h4></section>
          <p data-empty hidden>暫無邀約</p>
          <button type="button" data-more hidden>更多</button>
        </nav>
        <div class="alliance-detail" aria-label="人物資料與戰績" aria-live="polite"></div>
      </div>`;
    const detail = dialog.querySelector('.alliance-detail');
    const more = dialog.querySelector('[data-more]');
    const full = dialog.querySelector('[data-full]');
    const other = dialog.querySelector('[data-other]');
    const selfSlot = dialog.querySelector('[data-self]');
    const session = new AbortController();
    const city = createCity(session.signal,launchCarriage,launchTradeRoute);
    let selected, pending = false, nextPage = 0;
    let token, audienceRequest, leaderboard;
    let visitSync = Promise.resolve();
    dialog.addEventListener('close', () => {
      session.abort();
      dialog.remove();
      if (scene === dialog) scene = null;
      if (opener.isConnected) opener.focus({ preventScroll:true });
    }, { once:true });
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.querySelector('[data-market]').onclick = () => window.openAllianceMarket?.(dialog);

    function syncVisits() {
      const owner = window.currentUserProfile?.userId, access = token;
      const sameAccount = () => currentToken()===access && window.currentUserProfile?.userId===owner;
      if (!owner || !access || !sameAccount()) return;
      function updateCount(count) {
        const metric = detail.querySelector('[data-carriage-visited-stores]');
        if (dialog.open && sameAccount() && metric) metric.textContent = numberFormat.format(count);
      }
      updateCount(countVisitedCarriageStores(owner));
      function updateStatus(text) {
        const status = detail.querySelector('[data-carriage-sync-status]');
        if (dialog.open && sameAccount() && status) {
          status.hidden = !text;
          status.textContent = text;
        }
      }
      visitSync = visitSync.then(async()=>{
        if (!sameAccount()) return;
        updateStatus('正在同步拜訪紀錄…');
        try {
          const {count,hasUnmatched} = await syncVisitedCarriageStores(owner,access);
          updateCount(count);
          updateStatus(hasUnmatched?'有舊店家已無法辨識，原紀錄保留在此裝置。':'');
        } catch {
          updateStatus('拜訪紀錄暫時無法同步，重新連線或開啟商盟征途時會重試。');
        }
      });
    }

    function launchCarriage(route,mark) {
      const owner = window.currentUserProfile?.userId;
      const isCurrent = () => Boolean(dialog.open && owner && token && currentToken()===token && window.currentUserProfile?.userId===owner);
      const status = city.querySelector('.alliance-trade-instruction');
      if (!isCurrent()) {
        status.textContent = '請重新登入 LINE 後，再開啟馬車商路。';
        return;
      }
      if (typeof window.createBusinessRichmanDice!=='function') {
        status.textContent = '骰子尚未載入，請重新開啟點數通。';
        return;
      }
      openAllianceCarriage({parent:dialog,opener:mark,owner,cityId:route.id,isCurrent,onVisit:syncVisits});
    }

    function launchTradeRoute(route) {
      const owner = window.currentUserProfile?.userId;
      const isCurrent = () => Boolean(owner && token && currentToken()===token && window.currentUserProfile?.userId===owner);
      const status = city.querySelector('.alliance-trade-instruction');
      if (!isCurrent()) { status.textContent = '請重新登入 LINE 後，再開啟商路任務。'; return; }
      if (typeof window.openStoreRichman !== 'function') { status.textContent = '商城大富翁尚未載入，請稍後再試。'; return; }
      const visited = readTradeVisits(owner,route.id);
      if (visited.size===TRADE_VISIT_GOAL) { status.textContent = '棋盤商路已點亮'+route.flag+'，可以選擇其他城池。'; return; }
      const previousPage = window.currentPage || 'home';
      const tradeRoute = {
        ...route,visited,isCurrent,goal:TRADE_VISIT_GOAL,
        visit(id) {
          if (!isCurrent()) return false;
          tradeRoute.visited = recordTradeVisit(owner,route.id,id);
          return tradeRoute.visited.size===TRADE_VISIT_GOAL;
        }
      };
      const onExit = completed => {
        if (!opener.isConnected || !isCurrent()) { window.goPage('home',true); return; }
        window.goPage(previousPage,true);
        open(opener,0,{...route,completed});
      };
      dialog.addEventListener('close',() => {
        if (isCurrent()) void window.openStoreRichman({tradeRoute,onExit});
      },{once:true});
      dialog.close();
    }

    function ownActions(person) {
      const actions = node('nav','','alliance-person-actions');
      actions.setAttribute('aria-label','我的功能');
      const organization = node('button','組織網','alliance-primary');
      const messages = node('button','情報區','alliance-primary');
      const advisor = node('button','找軍師','alliance-primary');
      advisor.setAttribute('aria-haspopup','dialog');
      messages.dataset.allianceUnreadButton = '情報區';
      const unread = node('span','','alliance-unread-count');
      unread.dataset.allianceUnread = '';
      unread.hidden = true;
      unread.setAttribute('aria-hidden','true');
      messages.append(unread);
      organization.type = messages.type = advisor.type = 'button';
      organization.onclick = () => {
        if (currentToken() !== token) return dialog.close();
        if (typeof window.ContractOrganization?.member === 'function') window.ContractOrganization.member();
        else window.showToast?.('組織圖尚未載入，請稍後再試。',true);
      };
      messages.onclick = () => {
        if (currentToken() !== token) return dialog.close();
        if (typeof window.openExchangeZone !== 'function') return window.showToast?.('交流專區尚未載入，請稍後再試。',true);
        const previousScroll = detail.scrollTop;
        const onBack = () => {
          if (opener.isConnected && currentToken() === token) open(opener,previousScroll);
        };
        dialog.addEventListener('close',() => void window.openExchangeZone({tab:'threads',onBack}),{once:true});
        dialog.close();
      };
      advisor.onclick = () => {
        if (currentToken() !== token) return dialog.close();
        if (typeof window.openAllianceAdvisor !== 'function') {
          return window.showToast?.('諸葛神算尚未載入，請稍後再試。',true);
        }
        window.openAllianceAdvisor(dialog,person,advisor,() => dialog.open && currentToken() === token);
      };
      actions.append(organization,messages,advisor);
      return actions;
    }

    function memberButton(person, isSelf=false) {
      const button = node('button','','alliance-member');
      button.type = 'button';
      button.setAttribute('aria-pressed','false');
      button.append(avatar(person),node('span',isSelf?'我的征途':person.name,'alliance-member-name'));
      button.onclick = () => {
        if (currentToken() !== token) return dialog.close();
        selected?.setAttribute('aria-pressed','false');
        selected = button;
        button.setAttribute('aria-pressed','true');
        renderPerson(detail,person,isSelf?ownActions(person):null,city,leaderboard);
        if (isSelf) syncVisits();
        window.syncMemberChatUnread?.();
      };
      return button;
    }

    function appendMember(person) {
      const list = person.full ? full : other;
      list.hidden = false;
      list.append(memberButton(person));
    }

    async function loadAudience(base,access) {
      try {
        const response = await fetch(new URL('/v1/alliance-quest/line-audience',base),{
          headers:{Authorization:'Bearer '+access},cache:'no-store',signal:session.signal
        });
        if (!response.ok) return;
        const figures = await response.json();
        if (!dialog.open || session.signal.aborted || currentToken()!==access) return;
        showAudience(city,figures);
      } catch {
        // The map and member profile can load when the statistics service is unavailable.
      }
    }

    async function load() {
      if (pending || nextPage === null) return;
      pending = true;
      more.disabled = true;
      if (!selected) detail.replaceChildren(node('p','載入我的征途…','alliance-message'));
      const request = new AbortController();
      const cancel = () => request.abort();
      session.signal.addEventListener('abort',cancel,{ once:true });
      const timer = setTimeout(cancel,18000);
      try {
        const access = currentToken();
        if (!access) throw Error('請先在 LINE 登入後，再開啟商盟征途。');
        if (token && token !== access) return dialog.close();
        token = access;
        const base = window.Config?.WORKER_URL || (typeof WORKER_URL === 'undefined' ? '' : WORKER_URL);
        if (!base) throw Error('邀約服務尚未載入，請重新開啟。');
        audienceRequest ??= loadAudience(base,access);
        const url = new URL('/v1/alliance-quest',base);
        if (nextPage) url.searchParams.set('page',nextPage);
        const response = await fetch(url,{ headers:{ Authorization:'Bearer '+access },cache:'no-store',signal:request.signal });
        const data = await response.json();
        if (!dialog.open || session.signal.aborted) return;
        if (currentToken() !== access) return dialog.close();
        if (!response.ok || !Array.isArray(data.items) || (!nextPage && !data.self?.name)) {
          throw Error(data.error || '目前無法載入我的征途。');
        }
        if (!nextPage) {
          leaderboard = node('section','','alliance-card');
          const board = mountInviteLeaderboard(leaderboard,()=>currentToken()===access?access:'',session.signal);
          void board.load();
          const button = memberButton(data.self,true);
          selfSlot.replaceChildren(button);
          dialog.querySelector('[data-empty]').hidden = data.items.length > 0;
          button.click();
          paintBoardTradeFlags(city,window.currentUserProfile?.userId);
          detail.scrollTop = scrollTop ?? 0;
          if (tradeReturn) {
            if (tradeReturn.completed) city.querySelector('.alliance-trade-instruction').textContent = '棋盤商路已點亮'+tradeReturn.flag;
            city.querySelector('.alliance-board-trade').open = true;
            city.querySelector('[data-board-trade-city="'+tradeReturn.id+'"]')?.focus({preventScroll:true});
          } else if (scrollTop!==undefined) detail.querySelector('[data-alliance-unread-button]')?.focus({preventScroll:true});
        }
        data.items.forEach(appendMember);
        nextPage = Number.isSafeInteger(data.nextPage) ? data.nextPage : null;
        more.hidden = nextPage === null;
        more.textContent = '更多';
      } catch (error) {
        if (!dialog.open || session.signal.aborted) return;
        if (selected) {
          more.hidden = false;
          more.textContent = '重試';
        } else {
          const retry = node('button','重新整理','alliance-primary');
          retry.type = 'button';
          retry.onclick = load;
          const message = node('div','','alliance-message');
          message.append(node('p',request.signal.aborted?'載入時間過長，請重試。':error.message),retry);
          detail.replaceChildren(message);
        }
      } finally {
        clearTimeout(timer);
        session.signal.removeEventListener('abort',cancel);
        pending = false;
        more.disabled = false;
      }
    }
    more.onclick = load;
    document.addEventListener('visibilitychange',() => {
      if (document.hidden || !token) return;
      if (currentToken()!==token) dialog.close();
      else syncVisits();
    },{ signal:session.signal });
    window.addEventListener('online',syncVisits,{signal:session.signal});
    document.body.append(dialog);
    dialog.showModal();
    window.trackAllianceMemberChatUnread?.(dialog);
    attachAllianceMusic(dialog, dialog.querySelector('[data-music]'));
    void load();
  }
  entries.forEach(entry => entry.addEventListener('click',() => open(entry)));
})();
