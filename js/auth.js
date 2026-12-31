/* ==================== 系統啟動與權限驗證 ==================== */

if (typeof window.addUserSocial !== 'function') {
  window.addUserSocial = function(type = 'LINE', url = '') {
    window.userSocials = Array.isArray(window.userSocials) ? window.userSocials : [];
    window.userSocials.push({ t: type, u: url });
    if (String(type || '').toUpperCase() === 'PROFILE_AVATAR') return;
    const list = document.getElementById('user-socials-list');
    if (!list) return;
    const idx = window.userSocials.length - 1;
    const row = document.createElement('div');
    row.className = 'grid grid-cols-[86px_1fr_auto] gap-2 items-center';
    row.innerHTML =
      '<select class="bg-slate-50 rounded-xl px-2 py-2 text-[13px] font-bold text-slate-600">' +
        ['LINE','FB','IG','YT','WEB'].map(v => '<option value="' + v + '"' + (v === type ? ' selected' : '') + '>' + v + '</option>').join('') +
      '</select>' +
      '<input type="text" class="bg-slate-50 rounded-xl px-3 py-2 text-[13px] text-slate-600 outline-none" value="' + String(url || '').replace(/"/g, '&quot;') + '" placeholder="連結網址">' +
      '<button type="button" class="px-2 py-2 rounded-xl bg-red-50 text-red-500 font-bold">刪除</button>';
    const select = row.querySelector('select');
    const input = row.querySelector('input');
    const remove = row.querySelector('button');
    select.onchange = () => { if (window.userSocials[idx]) window.userSocials[idx].t = select.value; };
    input.oninput = () => { if (window.userSocials[idx]) window.userSocials[idx].u = input.value; };
    remove.onclick = () => { window.userSocials[idx] = null; row.remove(); };
    list.appendChild(row);
  };
}

window.addUserSocial = function(type = 'LINE', url = '') {
  window.userSocials = Array.isArray(window.userSocials) ? window.userSocials : [];
  window.userSocials.push({ t: type, u: url });
  if (String(type || '').toUpperCase() === 'PROFILE_AVATAR') return;
  const list = document.getElementById('user-socials-list');
  if (!list) return;
  const idx = window.userSocials.length - 1;
  const row = document.createElement('div');
  row.className = 'user-social-row rounded-2xl bg-slate-50/70 border border-slate-200 p-3 space-y-2';
  row.dataset.socialIndex = String(idx);
  row.innerHTML =
    '<div class="flex items-center gap-2">' +
      '<select class="user-social-type min-w-0 flex-1 bg-white border border-blue-200 rounded-xl px-3 py-3 text-[14px] font-bold text-slate-700 outline-none focus:border-blue-500">' +
        ['LINE','FB','IG','YT','WEB'].map(v => '<option value="' + v + '"' + (v === type ? ' selected' : '') + '>' + v + '</option>').join('') +
      '</select>' +
      '<button type="button" class="shrink-0 px-3 py-3 rounded-xl bg-red-50 text-red-500 font-bold">刪除</button>' +
    '</div>' +
    '<input type="text" class="user-social-url w-full bg-white border border-blue-200 rounded-xl px-3 py-3 text-[14px] text-slate-700 outline-none focus:border-blue-500" value="' + String(url || '').replace(/"/g, '&quot;') + '" placeholder="連結網址">';
  const select = row.querySelector('select');
  const input = row.querySelector('input');
  const remove = row.querySelector('button');
  select.onchange = () => { if (window.userSocials[idx]) window.userSocials[idx].t = select.value; };
  input.oninput = () => { if (window.userSocials[idx]) window.userSocials[idx].u = input.value; };
  remove.onclick = () => { window.userSocials[idx] = null; row.remove(); };
  list.appendChild(row);
};

function parseSocialArrayForSettings(raw) {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw || '[]') : raw;
    return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
  } catch (e) {
    return [];
  }
}

function collectVisibleUserSocials() {
  const rows = Array.from(document.querySelectorAll('#user-socials-list .user-social-row'));
  return rows.map(row => ({
    t: String(row.querySelector('.user-social-type')?.value || '').trim() || 'WEB',
    u: String(row.querySelector('.user-social-url')?.value || '').trim()
  })).filter(item => item.u);
}

window.saveUserSettings = async function(event) {
  if (event) event.preventDefault();
  const btn = event?.currentTarget || null;
  const userId = window.currentUserProfile?.userId || window.currentUser?.userId || window.currentUser?.lineId || '';
  if (!userId) return window.showToast?.('找不到登入會員，請重新開啟 LIFF', true);

  const existingSocials = parseSocialArrayForSettings(window.currentUser?.socials || window.userSocials || []);
  const hiddenSocials = existingSocials.filter(item => String(item && item.t || '').toUpperCase() === 'PROFILE_AVATAR');
  const socials = [...hiddenSocials, ...collectVisibleUserSocials()];
  window.userSocials = socials.slice();

  const payload = {
    userId,
    name: window.currentUser?.name || window.currentUserProfile?.displayName || '',
    phone: window.currentUser?.phone || '',
    industry: window.currentUser?.industry || '',
    birthday: window.currentUser?.birthday || '',
    role: window.currentUser?.role || window.userRole || 'user',
    storeId: window.currentUser?.storeId || window.currentUser?.storeid || '',
    referrerId: window.currentUser?.referrerId || window.currentUser?.referrer_id || '',
    networkId: window.currentUser?.networkId || window.currentNetworkId || 'admin',
    socials: JSON.stringify(socials),
    tgToken: document.getElementById('setting-tg-token')?.value?.trim() || window.currentUser?.tgToken || '',
    tgChatId: document.getElementById('setting-tg-chatid')?.value?.trim() || window.currentUser?.tgChatId || ''
  };

  const originalHtml = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[18px]">refresh</span> 儲存中...';
  }

  try {
    const saved = await window.fetchAPI('updateUserProfile', payload, true);
    if (!saved || saved.error) throw new Error(saved?.error || '儲存失敗');
    const refreshed = await window.fetchAPI('checkUser', { userId }, true).catch(() => null);
    const info = refreshed && refreshed.isRegistered && refreshed.info
      ? refreshed.info
      : { ...(window.currentUser || {}), ...payload };
    info.socials = info.socials || payload.socials;
    window.applyRegisteredUserSession?.(info);
    try {
      localStorage.setItem('ACTMASTER_USER_' + userId, JSON.stringify({ info, savedAt: Date.now() }));
    } catch (e) {}
    window.showToast?.('設定已儲存');
  } catch (e) {
    window.showToast?.((e && e.message) || '設定儲存失敗', true);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = originalHtml || '<span class="material-symbols-outlined text-[18px]">save</span> 儲存';
    }
  }
};

function getReferralStorageKey(userId) {
  return 'ACTMASTER_FIRST_REF_' + String(userId || 'guest');
}

function readFirstReferral(userId) {
  try {
    return JSON.parse(localStorage.getItem(getReferralStorageKey(userId)) || 'null') || null;
  } catch (e) {
    return null;
  }
}

function writeFirstReferral(userId, referrerId, networkId) {
  if (!userId || !referrerId || referrerId === userId) return readFirstReferral(userId);
  const existing = readFirstReferral(userId);
  if (existing && (existing.referrerId || (existing.confirmed === true && existing.source === 'store-invite'))) return existing;
  const data = { referrerId, networkId: networkId || 'admin', savedAt: Date.now() };
  try {
    localStorage.setItem(getReferralStorageKey(userId), JSON.stringify(data));
  } catch (e) {}
  return data;
}

function pendingMotherRegistrationKey(userId) {
  return 'ACTMASTER_PENDING_MOTHER_REGISTRATION_' + String(userId || 'guest');
}

window.savePendingMotherRegistration = function(userId, payload, url) {
  if (!userId || !payload) return;
  try {
    localStorage.setItem(pendingMotherRegistrationKey(userId), JSON.stringify({
      payload,
      url: url || '',
      savedAt: Date.now()
    }));
  } catch (e) {}
  window.renderPendingMotherRegistration?.(userId);
};

window.clearPendingMotherRegistration = function(userId) {
  try {
    localStorage.removeItem(pendingMotherRegistrationKey(userId));
  } catch (e) {}
  window.renderPendingMotherRegistration?.(userId);
};

window.readPendingMotherRegistration = function(userId) {
  userId = String(userId || window.currentUserProfile?.userId || '').trim();
  if (!userId) return null;
  try {
    const pending = JSON.parse(localStorage.getItem(pendingMotherRegistrationKey(userId)) || 'null');
    if (!pending || !pending.payload || Date.now() - Number(pending.savedAt || 0) > 24 * 60 * 60 * 1000) return null;
    return pending;
  } catch (e) {
    return null;
  }
};

window.renderPendingMotherRegistration = function(userId) {
  const box = document.getElementById('mother-registration-pending');
  if (!box) return;
  const pending = window.readPendingMotherRegistration(userId);
  box.classList.toggle('hidden', !pending);
};

window.reopenPendingMotherRegistration = function(userId) {
  const pending = window.readPendingMotherRegistration(userId);
  if (pending && pending.url) {
    window.lastPendingMotherRegistrationCheckAt = 0;
    window.open(pending.url, '_blank', 'noopener');
  }
  else window.showToast?.('找不到母站註冊連結，請重新按儲存。', true);
};

window.cancelPendingMotherRegistration = function(userId) {
  window.clearPendingMotherRegistration(userId || window.currentUserProfile?.userId || '');
  window.showToast?.('已取消等待母站註冊。');
};

window.resumePendingMotherRegistration = async function(userId) {
  userId = String(userId || window.currentUserProfile?.userId || '').trim();
  if (!userId || typeof window.fetchAPI !== 'function') return null;
  const pending = window.readPendingMotherRegistration(userId);
  if (!pending) return null;
  window.renderPendingMotherRegistration(userId);
  const mother = await window.fetchAPI('queryPointBalanceFast', { userId, pointUserId: userId, point_type: 'gift_money' }, true).catch(e => ({ error: e && e.message ? e.message : String(e) }));
  if (!mother || mother.error || mother.success === false) return { pending: true, mother };
  const payload = { ...pending.payload, userId };
  const saved = await window.fetchAPI('registerUser', payload, true);
  if (!saved || saved.error) throw new Error(saved?.error || '子站會員資料同步失敗');
  const refreshed = await window.fetchAPI('checkUser', { userId }, true).catch(() => null);
  const info = refreshed && refreshed.isRegistered && refreshed.info
    ? refreshed.info
    : { ...payload, role: window.userRole || 'user' };
  window.applyRegisteredUserSession(info);
  try {
    localStorage.setItem('ACTMASTER_USER_' + userId, JSON.stringify({ info, savedAt: Date.now() }));
  } catch (e) {}
  window.clearPendingMotherRegistration(userId);
  window.showToast?.('母站註冊已確認，子站會員資料已同步。');
  return { completed: true, info };
};

window.checkPendingMotherRegistrationOnReturn = async function(options = {}) {
  const userId = String(options.userId || window.currentUserProfile?.userId || '').trim();
  if (!userId || !window.readPendingMotherRegistration(userId)) return null;
  const now = Date.now();
  const minInterval = Number(options.minIntervalMs || 8000);
  if (!options.force && window.lastPendingMotherRegistrationCheckAt && now - window.lastPendingMotherRegistrationCheckAt < minInterval) {
    return null;
  }
  window.lastPendingMotherRegistrationCheckAt = now;
  const result = await window.resumePendingMotherRegistration(userId).catch(e => {
    console.warn('Pending mother registration auto-check failed:', e);
    return null;
  });
  if (result && result.completed) {
    window.goPage?.('home', true);
    if (typeof window.loadHomeData === 'function') window.loadHomeData();
  } else if (result && result.pending) {
    window.renderPendingMotherRegistration?.(userId);
  }
  return result;
};

window.installPendingMotherRegistrationReturnWatcher = function() {
  if (window.pendingMotherRegistrationReturnWatcherInstalled) return;
  window.pendingMotherRegistrationReturnWatcherInstalled = true;
  window.addEventListener('focus', () => {
    window.checkPendingMotherRegistrationOnReturn?.();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) window.checkPendingMotherRegistrationOnReturn?.();
  });
};

function resolveReferralForRegistration(urlRef, urlNet) {
  const userId = window.currentUserProfile?.userId || '';
  const confirmed = window.storeInviteConfirmedAttribution;
  if (confirmed?.actorUserId === userId) {
    return { referrerId: confirmed.referrerId || '', networkId: confirmed.networkId || 'admin' };
  }
  const signed = window.verifiedFriendReferralContext;
  if (signed?.actorUserId === userId) {
    urlRef = signed.referrerId || '';
    urlNet = signed.networkId || 'admin';
  }
  const first = readFirstReferral(userId) || writeFirstReferral(userId, urlRef || '', urlNet || 'admin') || {};
  if (first.confirmed === true && first.source === 'store-invite') {
    return { referrerId: first.referrerId || '', networkId: first.networkId || 'admin' };
  }
  return {
    referrerId: first.referrerId || urlRef || '',
    networkId: first.networkId || urlNet || 'admin'
  };
}

function trackManualInputField(id) {
  const el = document.getElementById(id);
  if (!el || el.dataset.manualInputTracked === '1') return;
  el.dataset.manualInputTracked = '1';
  const markTouched = () => {
    el.dataset.userTouched = '1';
  };
  el.addEventListener('beforeinput', markTouched);
  el.addEventListener('input', markTouched);
  el.addEventListener('compositionend', markTouched);
  el.addEventListener('change', markTouched);
}

function assignRegistrationSelection(select, value) {
  const legacy = select.querySelector('option[data-registration-legacy]');
  if (legacy && legacy.value !== value) legacy.remove();
  if (value && !Array.from(select.options).some(option => option.value === value)) {
    const option = document.createElement('option');
    option.dataset.registrationLegacy = '';
    option.value = value;
    option.textContent = '既有資料・' + value;
    select.append(option);
  }
  select.value = value;
}

function setInputValueUnlessTouched(id, value) {
  const el = document.getElementById(id);
  if (!el) return;
  const next = String(value || '').trim();
  if (el.tagName === 'SELECT') {
    if (el.dataset.userTouched !== '1') assignRegistrationSelection(el, next);
    return;
  }
  if (!next) return;
  if (el.dataset.userTouched === '1' && String(el.value || '').trim()) return;
  el.value = id === 'profile-birthday' ? registrationBirthdayFromISO(next) : next;
}

window.prepareRegistrationInputs = function() {
  [
    'reg-name',
    'reg-phone',
    'reg-industry',
    'reg-birthday',
    'claim-name',
    'claim-phone',
    'claim-company',
    'claim-title',
    'profile-name',
    'profile-phone',
    'profile-industry',
    'profile-region',
    'profile-birthday'
  ].forEach(trackManualInputField);
  window.renderPendingMotherRegistration?.(window.currentUserProfile?.userId || '');
};

function removeAutoShareParamsFromUrl() {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('share');
    url.searchParams.delete('autoShare');
    url.searchParams.delete('action');
    window.history.replaceState({}, document.title, url.toString());
  } catch (e) {}
}

function buildCardShareConfig(card) {
  let cfg = {};
  const candidates = [
    card?.customConfig,
    card?.custom_config,
    card?.ecardConfig,
    card?.['自訂名片設定'],
    card?.['電子名片設定'],
    card?.['自訂版面'],
    card?.['名片設定']
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    if (typeof raw === 'object') {
      cfg = raw || {};
      break;
    }
    try {
      cfg = JSON.parse(String(raw)) || {};
      break;
    } catch (e) {}
  }
  if (window.CardLinksRuntime?.enabled()) cfg = window.CardLinks.project(cfg, card, true);
  return {
    ...cfg,
    layoutStyle: cfg.layoutStyle || cfg.layout || 'landscape',
    imgUrl: cfg.imgUrl || card?.['名片圖檔'] || '',
    imgUrlPortrait: cfg.imgUrlPortrait || '',
    imgUrlSquare: cfg.imgUrlSquare || '',
    imgRatioLandscape: cfg.imgRatioLandscape || '20:13',
    imgRatioPortrait: cfg.imgRatioPortrait || '2:3',
    imgRatioSquare: cfg.imgRatioSquare || '1:1',
    desc: cfg.desc || card?.['服務項目'] || '',
    descAlign: cfg.descAlign || 'center',
    descColor: cfg.descColor || '#666666',
    buttons: Array.isArray(cfg.buttons) ? cfg.buttons : []
  };
}

function buildPlainCardViewUrl(card, referrerId, networkId) {
  const cardId = card?.rowId || card?.['rowId'] || card?.id || '';
  if (!cardId) return '';
  if (window.buildPointLiffUrl) {
    return window.buildPointLiffUrl({
      shareCardId: cardId,
      ref: referrerId || '',
      net: networkId || 'admin'
    });
  }
  let url = 'https://liff.line.me/' + encodeURIComponent(window.POINT_LIFF_ID || window.LIFF_ID || '') +
    '?shareCardId=' + encodeURIComponent(cardId);
  if (referrerId) url += '&ref=' + encodeURIComponent(referrerId);
  if (networkId) url += '&net=' + encodeURIComponent(networkId);
  return url;
}

async function sharePlainCardViewUrl(card, referrerId, networkId) {
  const url = buildPlainCardViewUrl(card, referrerId, networkId);
  if (!url) return false;
  const text = '這是數位名片' + (card?.['姓名'] ? '：' + card['姓名'] : '') + '\n' + url;
  try {
    if (typeof liff !== 'undefined' && liff && liff.isLoggedIn && liff.isLoggedIn() && liff.isApiAvailable && liff.isApiAvailable('shareTargetPicker')) {
      await liff.shareTargetPicker([{ type: 'text', text }]);
      window.showToast?.('✅ 已用連結分享名片');
      return true;
    }
  } catch (e) {
    console.warn('[sharePlainCardViewUrl] shareTargetPicker failed:', e);
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      window.showToast?.('✅ 名片連結已複製');
      return true;
    }
  } catch (e) {}
  await window.appPrompt('請複製名片連結', url, { title: '名片連結', placeholder: '請複製此連結' });
  return true;
}

function appendCardAutoShareMode(url) {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    parsed.searchParams.set('share', '1');
    return parsed.toString();
  } catch (e) {
    return url + (url.includes('?') ? '&' : '?') + 'share=1';
  }
}

function routeSharedCardBadgeToPicker(flexMsg, shareUrl) {
  const actionUrl = appendCardAutoShareMode(shareUrl);
  if (!flexMsg || !actionUrl) return flexMsg;
  try {
    if (flexMsg.header && Array.isArray(flexMsg.header.contents) && flexMsg.header.contents.length) {
      const likeUrl = typeof window.buildECardLikeUrl === 'function' ? window.buildECardLikeUrl(shareUrl) : '';
      if (likeUrl && flexMsg.header.contents[0]) {
        flexMsg.header.contents[0].action = { type: 'uri', uri: likeUrl };
      }
      const shareButton = flexMsg.header.contents[flexMsg.header.contents.length - 1];
      const oldAction = shareButton.action || {};
      shareButton.action = shareButton.type === 'button'
        ? { type: 'uri', label: oldAction.label || '分享名片', uri: actionUrl }
        : { type: 'uri', uri: actionUrl };
    }
  } catch (e) {
    console.warn('[routeSharedCardBadgeToPicker] failed:', e);
  }
  return flexMsg;
}

async function loadCardByPublicId(cardId) {
  const rowId = String(cardId || '').trim();
  if (!rowId) return null;
  try {
    const result = await window.fetchAPI('getPublicCardById', { rowId }, true);
    const card = result && (result.card || result.data || result);
    if (card && (card.rowId || card.id || card.cardId)) return card;
  } catch (e) {
    console.warn('[loadCardByPublicId] public lookup failed:', e);
  }
  try {
    const cData = await window.fetchAPI('getCardContacts', { networkId: 'admin', role: 'admin', userId: '', limit: 500 }, true);
    const cards = Array.isArray(cData) ? cData : (Array.isArray(cData?.data) ? cData.data : []);
    return cards.find(c => String(c.rowId || c.id || c.cardId) === rowId) || null;
  } catch (e) {
    console.warn('[loadCardByPublicId] fallback lookup failed:', e);
    return null;
  }
}

async function buildFlexForCardLink(card, options = {}) {
  await window.CardLinksRuntime?.refresh(true);
  const referrerId = options.referrerId || window.currentUserProfile?.userId || '';
  const networkId = options.networkId || window.currentNetworkId || 'admin';
  const shareUrl = buildPlainCardViewUrl(card, referrerId, networkId);
  const shareConfig = buildCardShareConfig(card);
  const shareCardId = String(card?.rowId || card?.cardRowId || card?.id || '').trim();
  if (shareCardId && typeof window.fetchAPI === 'function') {
    try {
      const stats = await window.fetchAPI('getSocialLikeStats', { shareCardId, networkId }, true);
      const data = stats && (stats.data || stats);
      if (data && data.totalLikes !== undefined) shareConfig.socialLikeCount = Math.max(0, Number(data.totalLikes || 0) || 0);
    } catch (e) {
      console.warn('[buildFlexForCardLink] like count skipped:', e.message || e);
    }
  }
  let flexMsg = null;

  if (typeof window.buildLocalECardFlexMessage === 'function') {
    flexMsg = window.buildLocalECardFlexMessage(card, shareConfig, shareUrl);
  } else {
    flexMsg = await window.fetchAPI('buildFlexMessage', {
      card,
      config: shareConfig,
      referrerId,
      networkId,
      liffId: window.POINT_LIFF_ID || window.DEFAULT_LIFF_ID || window.LIFF_ID,
      socialLikeLiffId: window.SOCIAL_LIKE_LIFF_ID || window.LIKE_LIFF_ID
    }, false);
  }

  if (!flexMsg || flexMsg.error) {
    throw new Error(flexMsg?.error || '無法產生 LINE 名片訊息');
  }
  await enrichSharedCardLikeCount(flexMsg, card, networkId);
  routeSharedCardBadgeToPicker(flexMsg, shareUrl);
  return flexMsg;
}

async function enrichSharedCardLikeCount(flexMsg, card, networkId) {
  const cardId = String(card?.rowId || card?.cardRowId || card?.id || '').trim();
  if (!cardId || !flexMsg?.header?.contents?.[0]?.contents || typeof window.fetchAPI !== 'function') return flexMsg;
  try {
    const res = await window.fetchAPI('getSocialLikeStats', {
      shareCardId: cardId,
      networkId: networkId || window.currentNetworkId || 'admin'
    }, true);
    const data = res && (res.data || res);
    const count = String(Math.max(0, Number(data?.totalLikes || 0) || 0));
    const likeContents = flexMsg.header.contents[0].contents;
    if (likeContents[1] && likeContents[1].type === 'text') likeContents[1].text = count;
  } catch (e) {
    console.warn('[enrichSharedCardLikeCount] skipped:', e.message || e);
  }
  return flexMsg;
}

window.shareCardFromLink = async function(card, options = {}) {
  if (!card || window.__autoSharingCardFromLink) return false;
  window.__autoSharingCardFromLink = true;
  const referrerId = options.referrerId || window.currentUserProfile?.userId || '';
  const networkId = options.networkId || window.currentNetworkId || 'admin';

  try {
    const flexMsg = await buildFlexForCardLink(card, { referrerId, networkId });
    // Never silently send a static link for a video profile with missing media.
    if (flexMsg?.hero?.type === 'image') {
      const cfg = buildCardShareConfig(card);
      if (cfg.cardType === 'video' || cfg.cardVersion === 'video' || cfg.videoCard === true ||
          card.sourceType === 'video_profile' || card.source_type === 'video_profile' ||
          String(card.rowId || card.id || '').startsWith('CARD_VIDEO_')) {
        throw new Error('影音名片未載入影片，請重新開啟名片再分享。');
      }
    }
    const shared = await window.triggerFlexSharing(flexMsg, card['姓名'] || '數位名片');
    if (shared === false) {
      window.showToast?.('此環境無法開啟 LINE 通訊錄，請在 LINE 內重新開啟', true);
      return false;
    }
    return true;
  } catch (e) {
    console.warn('[shareCardFromLink] flex share failed:', e);
    window.showToast?.(e.message || '名片分享失敗，請稍後再試', true);
    return false;
  } finally {
    removeAutoShareParamsFromUrl();
    window.__autoSharingCardFromLink = false;
  }
};

async function sendCardToCurrentChat(card, options = {}) {
  const flexMsg = await buildFlexForCardLink(card, options);
  if (typeof liff === 'undefined' || !liff || typeof liff.sendMessages !== 'function') {
    throw new Error('此網址必須在 LINE 聊天室內開啟才能傳送');
  }
  if (liff.permission && typeof liff.permission.query === 'function') {
    let permissionState = '';
    try {
      const permission = await liff.permission.query('chat_message.write');
      permissionState = permission && permission.state;
      if (permissionState !== 'granted' && typeof liff.permission.requestAll === 'function') {
        await liff.permission.requestAll();
        const nextPermission = await liff.permission.query('chat_message.write');
        permissionState = nextPermission && nextPermission.state;
      }
    } catch (permissionError) {
      console.warn('[sendCardToCurrentChat] chat_message.write permission check failed:', permissionError);
    }
    if (permissionState && permissionState !== 'granted') {
      throw new Error('LIFF 尚未開啟聊天室傳送權限 chat_message.write，請先到 LINE Developers 補上權限');
    }
  }
  await liff.sendMessages([{
    type: 'flex',
    altText: (card?.['姓名'] || card?.name || '數位名片') + ' 的電子名片',
    contents: flexMsg
  }]);
  window.showToast?.('已傳送到目前聊天室');
  return true;
}

async function handleAutoShareCardEntry(shareCardId, refId, netId) {
  if (!shareCardId) return false;
  const loadingText = document.getElementById('loading-text');
  if (loadingText) loadingText.innerText = '正在開啟 LINE 分享...';

  try {
    const sc = await loadCardByPublicId(shareCardId);
    if (!sc) throw new Error('找不到要分享的名片');

    const shared = await window.shareCardFromLink(sc, {
      referrerId: window.currentUserProfile?.userId || refId || '',
      networkId: netId || 'admin'
    });
    if (shared && typeof window.closeActmasterLiffOrHome === 'function') {
      window.closeActmasterLiffOrHome(600);
    }
    return true;
  } catch (e) {
    console.warn('[handleAutoShareCardEntry] failed:', e);
    window.showToast?.(e.message || '分享名片失敗，請稍後再試', true);
    return false;
  } finally {
    const loadingScreen = document.getElementById('loading-screen');
    if (loadingScreen) loadingScreen.classList.add('hidden');
  }
}

async function handleLineOAKeywordShareEntry(ruleId) {
  const id = String(ruleId || '').trim();
  if (!id) return false;
  const loadingText = document.getElementById('loading-text');
  if (loadingText) loadingText.innerText = 'Opening share picker...';

  try {
    if (typeof liff === 'undefined' || !liff || !liff.isLoggedIn || !liff.isLoggedIn()) {
      throw new Error('Please open this share link in LINE LIFF.');
    }
    if (!liff.isApiAvailable || !liff.isApiAvailable('shareTargetPicker')) {
      throw new Error('This LIFF app does not support shareTargetPicker.');
    }

    const workerUrl = String(window.Config?.WORKER_URL || 'https://line-engine.fangwl591021.workers.dev').replace(/\/+$/, '');
    const res = await fetch(workerUrl + '/api/line-oa/keyword-share?ruleId=' + encodeURIComponent(id), {
      method: 'GET',
      headers: { 'Accept': 'application/json' }
    });
    const data = await res.json().catch(() => ({}));
    const message = data?.data?.message || data?.message;
    if (!res.ok || !data?.success || !message) {
      throw new Error(data?.error || 'Share content is unavailable.');
    }

    const shared = await liff.shareTargetPicker([message]);
    if (shared !== false && typeof window.closeActmasterLiffOrHome === 'function') {
      window.closeActmasterLiffOrHome(600);
    }
    return true;
  } catch (e) {
    console.warn('[handleLineOAKeywordShareEntry] failed:', e);
    window.showToast?.(e.message || 'Unable to open share picker.', true);
    return false;
  } finally {
    const loadingScreen = document.getElementById('loading-screen');
    if (loadingScreen) loadingScreen.classList.add('hidden');
  }
}

async function handleAutoSendCardEntry(shareCardId, refId, netId) {
  if (!shareCardId) return false;
  const loadingText = document.getElementById('loading-text');
  if (loadingText) loadingText.innerText = '正在傳送名片到聊天室...';

  try {
    const sc = await loadCardByPublicId(shareCardId);
    if (!sc) throw new Error('找不到要傳送的名片');
    const sent = await sendCardToCurrentChat(sc, {
      referrerId: window.currentUserProfile?.userId || refId || '',
      networkId: netId || 'admin'
    });
    if (sent && typeof window.closeActmasterLiffOrHome === 'function') {
      window.closeActmasterLiffOrHome(600);
    }
    return true;
  } catch (e) {
    console.warn('[handleAutoSendCardEntry] failed:', e);
    const message = String(e && (e.message || e) || '');
    if (message.includes('permission is not in LIFF app scope')) {
      window.showToast?.('LIFF 缺少 chat_message.write 權限，無法直接傳送到聊天室', true);
    } else {
      window.showToast?.(message || '傳送名片失敗，請稍後再試', true);
    }
    return false;
  } finally {
    removeAutoShareParamsFromUrl();
    const loadingScreen = document.getElementById('loading-screen');
    if (loadingScreen) loadingScreen.classList.add('hidden');
  }
}

function cardTextValue(card, keys, fallback = '') {
  for (const key of keys) {
    const value = card && card[key];
    if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
  }
  return fallback;
}

function cardButtonUrlForWeb(url) {
  const value = String(url || '').trim();
  if (!value) return '#';
  if (/^tel:/i.test(value) || /^mailto:/i.test(value) || /^https?:\/\//i.test(value) || /^line:\/\//i.test(value)) return value;
  if (/^09\d{8}$/.test(value.replace(/[\s-]/g, ''))) return 'tel:' + value.replace(/[\s-]/g, '');
  return value;
}

async function renderStandaloneWebCardPage(webCardId, refId, netId) {
  return renderElectronicCardPage(() => loadCardByPublicId(webCardId), refId, netId);
}

function marketCardMediaUrl(value, protocols) {
  try {
    const url = new URL(value);
    return protocols.includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

async function loadMarketElectronicCard(webCardId) {
  const token = liff.getAccessToken();
  if (!token) throw new Error('請重新登入 LINE 後再查看名片。');
  const base = window.Config?.WORKER_URL || WORKER_URL;
  const url = new URL('/v1/member-chat/market/card',base);
  url.searchParams.set('handle',webCardId);
  const response = await fetch(url,{
    headers:{Authorization:'Bearer '+token},
    cache:'no-store',
    signal:AbortSignal.timeout(18000)
  });
  const result = await response.json();
  if (liff.getAccessToken()!==token) throw new Error('LINE 登入身分已變更，請重新開啟名片。');
  if (!response.ok || !result.success || !result.card) throw new Error(result.error || '目前無法查看這張電子名片。');
  return marketElectronicCard(webCardId, result.card);
}

function marketElectronicCard(webCardId, card) {
  const image = marketCardMediaUrl(card.imageUrl,['https:']);
  return {
    rowId:webCardId,name:card.name,companyName:card.companyName,title:card.title,services:card.services,
    customConfig:{
      layoutStyle:card.layout,imgUrl:image,imgUrlPortrait:image,imgUrlSquare:image,
      desc:card.description,descColor:card.descriptionColor,descAlign:card.descriptionAlign,
      buttons:(card.buttons || []).map(button=>({
        l:button.label,c:button.color,u:marketCardMediaUrl(button.url,['https:','tel:','mailto:'])
      })).filter(button=>button.u)
    }
  };
}

window.renderMarketElectronicCard = function(content, handle, loadCard, isCurrent) {
  return renderElectronicCard(content, async () => marketElectronicCard(handle, await loadCard()), '', 'admin', isCurrent);
};

async function renderElectronicCardPage(loadCard, refId, netId, { market = '' } = {}) {
  const app = document.getElementById('app') || document.body;
  const loadingScreen = document.getElementById('loading-screen');
  if (loadingScreen) loadingScreen.classList.add('hidden');
  document.body.classList.remove('home-page');
  let content = app;
  if (market) {
    app.innerHTML = '<header class="shrink-0 bg-white border-b border-slate-200 px-4 py-2"><a data-market-card-back class="inline-flex min-h-11 items-center rounded-xl px-3 font-bold text-slate-800">‹ 返回</a></header><div data-market-card-page class="min-h-0 flex-1 overflow-y-auto"></div>';
    content = app.querySelector('[data-market-card-page]');
    const back = app.querySelector('[data-market-card-back]');
    const backUrl = new URL(location.pathname, location.origin);
    backUrl.searchParams.set('marketReturn', market);
    back.href = backUrl.href;
  }
  return renderElectronicCard(content, loadCard, refId, netId);
}

async function renderElectronicCard(content, loadCard, refId, netId, isCurrent = () => true) {
  content.innerHTML = '<main class="min-h-screen bg-[#eef2f7] px-4 py-4"><div role="status" class="max-w-[320px] mx-auto rounded-3xl bg-white p-5 text-center font-black text-slate-500 shadow-sm">名片載入中...</div></main>';

  try {
    const card = await loadCard();
    if (!card) throw new Error('找不到這張名片');
    if (!isCurrent()) return false;
    await window.CardLinksRuntime?.refresh(true);
    if (!isCurrent()) return false;

    const cfg = buildCardShareConfig(card);
    const videoUrl = String(cfg.videoUrl || cfg.video_url || cfg.heroVideoUrl || '').trim();
    const isVideoCard = !!videoUrl || cfg.cardType === 'video' || cfg.cardVersion === 'video' || cfg.videoCard === true;
    const layout = isVideoCard ? 'landscape' : (cfg.layoutStyle || 'landscape');
    const ratio = String(
      layout === 'portrait' ? (cfg.imgRatioPortrait || '400:600') :
      layout === 'square' ? (cfg.imgRatioSquare || '1:1') :
      (cfg.imgRatioLandscape || '20:13')
    ).replace(':', '/');
    const videoRatio = (window.getVideoCardAspectRatio?.(cfg) || ratio).replace(':', '/');
    const imgUrl = isVideoCard
      ? (cfg.thumbnailUrl || cfg.previewUrl || cfg.imgUrl || cfg.imgUrlLandscape || card['名片圖檔'] || cfg.imgUrlSquare || '')
      : (layout === 'portrait'
        ? (cfg.imgUrlPortrait || cfg.imgUrl || card['名片圖檔'] || '')
        : layout === 'square'
          ? (cfg.imgUrlSquare || cfg.imgUrl || card['名片圖檔'] || '')
          : (cfg.imgUrl || card['名片圖檔'] || ''));
    const webCoverUrl = layout === 'portrait' ? window.getCardPortraitWebUrl?.(cfg) : '';
    const defaultCoverUrl = 'https://placehold.co/800x520?text=Card';
    const mediaHtml = isVideoCard && videoUrl
      ? '<video src="' + window.escapeHTML(videoUrl) + '" poster="' + window.escapeHTML(window.getVideoCardPreview?.(cfg) || imgUrl) + '" class="block w-full object-contain" style="aspect-ratio:auto ' + window.escapeHTML(videoRatio) + ';" onloadedmetadata="window.syncVideoCardPlaybackSize?.(this)" controls playsinline preload="metadata"></video>'
      : '<img src="' + window.escapeHTML(webCoverUrl || imgUrl || defaultCoverUrl) + '" data-cover-fallback="' + window.escapeHTML(webCoverUrl && imgUrl ? imgUrl : defaultCoverUrl) + '" class="block w-full object-contain bg-slate-100" style="aspect-ratio:' + window.escapeHTML(ratio) + ';" onerror="this.onerror=null;this.src=this.dataset.coverFallback;">';
    const name = (window.CardLinksRuntime?.enabled() && cfg.title) || cardTextValue(card, ['姓名', 'name', 'displayName'], '數位名片');
    const company = cardTextValue(card, ['公司名稱', 'companyName', 'company'], '');
    const title = cardTextValue(card, ['職稱', 'title', 'industry'], '');
    const desc = String(cfg.desc || cardTextValue(card, ['服務項目', 'services', 'description'], '')).trim();
    const cardId = card.rowId || card.cardRowId || card.id || '';
    const shareUrl = appendCardAutoShareMode(buildPlainCardViewUrl(card, refId || '', netId || 'admin'));
    const buttons = Array.isArray(cfg.buttons) ? cfg.buttons : [];
    const buttonHtml = buttons.map(button => {
      const label = window.escapeHTML(button.l || button.label || '連結');
      const url = cardButtonUrlForWeb(button.u || button.url || '');
      const color = /^#[0-9a-f]{6}$/i.test(button.c || '') ? button.c : '#1e293b';
      return '<a href="' + window.escapeHTML(url) + '" target="_blank" rel="noopener" class="block w-full rounded-xl px-3 py-2 text-center text-white text-[14px] font-black shadow-sm" style="background:' + color + '">' + label + '</a>';
    }).join('');

    content.innerHTML =
      '<main class="min-h-screen bg-[#eef2f7] px-4 py-4">' +
        '<section class="max-w-[320px] mx-auto overflow-hidden rounded-[20px] border border-slate-200 bg-white shadow-md">' +
          '<div class="flex items-center justify-between gap-3 px-4 py-2 border-b border-slate-100 bg-white">' +
            '<button type="button" data-social-like-button class="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-[12px] font-black text-slate-600 active:scale-95 transition-transform">' +
              '<span class="material-symbols-outlined text-[16px] text-amber-500">thumb_up</span>' +
              '<span data-social-like-count>0</span>' +
            '</button>' +
            '<a href="' + window.escapeHTML(shareUrl) + '" class="rounded-full bg-red-500 px-3.5 py-1 text-[12px] font-black text-white shadow-sm">分享</a>' +
          '</div>' +
          '<div class="relative border-b border-slate-100">' +
            mediaHtml +
          '</div>' +
          '<div class="px-4 py-4 text-center">' +
            '<h1 class="text-[22px] font-black text-slate-900 leading-tight">' + window.escapeHTML(name) + '</h1>' +
            '<p class="mt-1.5 text-[12px] font-bold text-slate-500">' + window.escapeHTML([company, title].filter(Boolean).join(' / ')) + '</p>' +
            (desc ? '<div class="mt-3 rounded-2xl bg-slate-50 px-3.5 py-3.5 text-[13px] font-bold leading-6 whitespace-pre-wrap" style="color:' + window.escapeHTML(cfg.descColor || '#475569') + ';text-align:' + window.escapeHTML(cfg.descAlign || 'center') + ';">' + window.escapeHTML(desc) + '</div>' : '') +
            (buttonHtml ? '<div class="mt-4 ' + (window.CardLinksRuntime?.enabled() ? 'card-links-grid' : 'space-y-1.5') + '">' + buttonHtml + '</div>' : '') +
          '</div>' +
        '</section>' +
      '</main>';
    setTimeout(() => {
      if (isCurrent()) window.observeMuseView?.(content.firstElementChild,'card',cardId);
      if (isCurrent()) window.initSocialLikeWidget?.(cardId, netId || 'admin', content);
    }, 0);
    return true;
  } catch (e) {
    if (isCurrent()) content.innerHTML = '<main class="min-h-screen bg-[#eef2f7] px-4 py-4"><div role="status" class="max-w-[320px] mx-auto rounded-3xl bg-white p-5 text-center font-black text-red-500 shadow-sm">' + window.escapeHTML(e.message || '名片載入失敗') + '</div></main>';
    return false;
  }
}

const PRIVACY_TERMS_URL = 'https://aiwe.cc/index.php/term/';

window.openPrivacyTermsModal = function() {
  const modal = document.getElementById('privacy-terms-modal');
  const frame = document.getElementById('privacy-terms-iframe');
  if (frame && frame.getAttribute('src') !== PRIVACY_TERMS_URL) frame.setAttribute('src', PRIVACY_TERMS_URL);
  if (modal) modal.classList.remove('hidden');
};

window.closePrivacyTermsModal = function() {
  document.getElementById('privacy-terms-modal')?.classList.add('hidden');
};

window.requirePrivacyTermsAgreement = function(checkboxId) {
  const checkbox = document.getElementById(checkboxId);
  if (!checkbox || checkbox.checked) return true;
  window.showToast?.('請先閱讀並勾選同意個資聲明', true);
  try { checkbox.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { checkbox.scrollIntoView(); }
  checkbox.focus?.();
  return false;
};

function registrationBirthdayToISO(value, today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' })) {
  const input = String(value || '').normalize('NFKC').trim();
  if (!input) return '';
  const digits = /^\d{4}-\d{2}-\d{2}$/.test(input) ? input.replaceAll('-', '') : input;
  if (!/^\d{6,8}$/.test(digits)) {
    throw new Error('生日請填民國 6～7 碼，或西元年月日，例如 591021、1970-10-21');
  }
  const inputYear = Number(digits.slice(0, -4));
  const year = digits.length === 8 ? inputYear : inputYear + 1911;
  const iso = `${String(year).padStart(4, '0')}-${digits.slice(-4, -2)}-${digits.slice(-2)}`;
  const date = new Date(`${iso}T00:00:00Z`);
  if (inputYear < 1 || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== iso) {
    throw new Error('生日日期不正確，請確認年、月、日');
  }
  if (iso > today) throw new Error('生日不能晚於今天');
  return iso;
}

function registrationBirthdayFromISO(value) {
  const iso = String(value || '').trim();
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!parts) return iso;
  const rocYear = Number(parts[1]) - 1911;
  if (rocYear < 1) return iso; // Never erase an unsupported stored value.
  return String(rocYear).padStart(2, '0') + parts[2] + parts[3];
}

async function registrationEmailRequest(token, email) {
  if (!token || window.liff?.getAccessToken?.()!==token) throw Error('請重新登入後儲存 Email');
  const base = window.Config?.WORKER_URL || window.WORKER_URL;
  const response = await fetch(new URL('/v1/full-applications/notification-email',base),{
    method:email===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(email===undefined?{}:{'Content-Type':'application/json'})},
    body:email===undefined?undefined:JSON.stringify({email}), cache:'no-store',signal:AbortSignal.timeout(12000)
  });
  const result = await response.json();
  if (window.liff?.getAccessToken?.()!==token) throw Error('登入狀態已變更，請重新登入');
  if (!response.ok || !result.success) throw Error(result.error || 'Email 資料暫時無法儲存');
  return result.email;
}

let memberLineContactRequestId = 0;
function memberLineContactAccount() {
  return { owner: window.currentUserProfile?.userId || '', token: window.liff?.getAccessToken?.() || '' };
}

async function registrationLineContactRequest(account, lineContact) {
  const current = () => {
    const active = memberLineContactAccount();
    return account.owner && account.token && account.owner === active.owner && account.token === active.token;
  };
  if (!current()) throw Error('請重新登入後再使用 LINE ID 設定');
  const base = window.Config?.WORKER_URL || window.WORKER_URL;
  const response = await fetch(new URL('/v1/member-chat/line-contact', base), {
    method: lineContact === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + account.token, ...(lineContact === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: lineContact === undefined ? undefined : JSON.stringify({ lineContact }),
    credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(12000)
  });
  const result = await response.json();
  if (!current()) throw Error('登入狀態已變更，請重新登入');
  if (!response.ok || !result.success || typeof result.lineContact !== 'string') throw Error(result.error || 'LINE ID 暫時無法讀取或儲存');
  return result.lineContact;
}

function bindMemberLineContactInput(input, owner) {
  if (!input?.dataset || input.dataset.lineContactOwner === owner) return;
  input.value = '';
  input.dataset.lineContactOwner = owner;
  delete input.dataset.lineContactEdited;
}

function displayMemberLineContact(link) {
  return /^https:\/\/line\.me\/ti\/p\/~([a-z0-9_.-]{4,20})$/i.exec(link)?.[1] || link;
}

function editMemberLineContact(input) {
  memberLineContactRequestId++;
  input.dataset.lineContactOwner = memberLineContactAccount().owner;
  input.dataset.lineContactEdited = '1';
}

async function loadMemberLineContact() {
  const input = document.getElementById('profile-line-contact');
  const account = memberLineContactAccount();
  bindMemberLineContactInput(input, account.owner);
  if (!input || !account.owner || !account.token || input.dataset.lineContactEdited) return;
  const requestId = ++memberLineContactRequestId;
  try {
    const link = await registrationLineContactRequest(account);
    if (requestId === memberLineContactRequestId && input.dataset.lineContactOwner === account.owner) input.value = displayMemberLineContact(link);
  } catch { /* The optional field can be edited immediately and reloaded on focus. */ }
}

async function loadMemberResidenceRegion() {
  const select = document.getElementById('profile-region');
  if (!select) return;
  const account = memberLineContactAccount();
  if (select.dataset.regionOwner !== account.owner) {
    select.dataset.regionOwner = account.owner;
    delete select.dataset.regionLoadedFor;
    delete select.dataset.userTouched;
    assignRegistrationSelection(select, '');
  }
  if (!account.owner || !account.token || select.dataset.regionLoadedFor === account.owner || select.dataset.userTouched === '1') return;
  trackManualInputField('profile-region');
  try {
    const base = window.Config?.WORKER_URL || window.WORKER_URL;
    const response = await fetch(new URL('/v1/member-profile/region', base), {
      headers: { Authorization: 'Bearer ' + account.token },
      credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(8000)
    });
    const result = await response.json();
    const active = memberLineContactAccount();
    if (!response.ok || typeof result.region !== 'string' || active.owner !== account.owner ||
        active.token !== account.token || select.dataset.userTouched === '1') return;
    assignRegistrationSelection(select, result.region);
    select.dataset.regionLoadedFor = account.owner;
  } catch { /* Retry on the next visit or when the field receives focus. */ }
}

async function validateRegistrationLineContact(input, value) {
  const { normalizeLineContact } = await import('./modules/member-chat-line-contact.js?v=1');
  if (normalizeLineContact(value) !== null) return true;
  input.focus();
  window.showToast('請輸入有效的 LINE ID 或 LINE 加好友網址', true);
  return false;
}

window.submitRegistration = async function() {
  const name = document.getElementById('reg-name').value.trim();
  const phone = document.getElementById('reg-phone').value.trim();
  const industry = document.getElementById('reg-industry').value;
  const residenceRegion = document.getElementById('reg-region')?.value || '';
  const emailInput = document.getElementById('reg-email');
  const email = emailInput?.value?.trim() || '';
  const lineContactInput = document.getElementById('reg-line-contact');
  const lineContact = lineContactInput?.value?.trim() || '';
  const lineContactAccount = memberLineContactAccount();
  if (email && !emailInput.reportValidity()) return;
  const emailToken = email ? window.liff?.getAccessToken?.() : '';
  if (!name || !phone) return window.showToast('姓名與手機為必填', true);
  let birthday;
  try {
    birthday = registrationBirthdayToISO(document.getElementById('reg-birthday').value);
  } catch (error) {
    window.showToast(error.message, true);
    document.getElementById('reg-birthday').focus();
    return;
  }
  if (!window.requirePrivacyTermsAgreement('reg-privacy-agree')) return;

  const btn = document.getElementById('btn-register');
  if (btn.disabled) return;
  btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[18px]">refresh</span> 註冊中...';
  btn.disabled = true;

  try {
    if (lineContact && !await validateRegistrationLineContact(lineContactInput, lineContact)) {
      btn.innerHTML = '開始使用 <span class="material-symbols-outlined">arrow_forward</span>';
      btn.disabled = false;
      return;
    }
    const urlParams = typeof window.readActmasterInitialParams === 'function'
      ? window.readActmasterInitialParams()
      : new URLSearchParams(window.location.search);
    const refId = urlParams.get('ref') || '';
    const netId = urlParams.get('net') || 'admin';
    const referral = resolveReferralForRegistration(refId, netId);

    const payload = {
      userId: window.currentUserProfile.userId,
      memberRegistrationForm: true,
      name: name,
      phone: phone,
      industry,
      birthday,
      '推薦人': refId,
      referrerId: referral.referrerId,
      networkId: referral.networkId
    };

    const res = await window.fetchAPI('registerUser', {
      ...payload, ...(residenceRegion ? { residenceRegion } : {})
    }, true);
    const d1Info = res?.info || res?.user || res?.data?.info || (res?.isRegistered ? payload : null);
    if (res && (res.rowId || res.userId || res.isRegistered || d1Info)) {
      const nextInfo = { ...payload, ...(d1Info || {}) };
      window.applyRegisteredUserSession(nextInfo);
      try {
        localStorage.setItem('ACTMASTER_USER_' + payload.userId, JSON.stringify({ info: nextInfo, savedAt: Date.now() }));
      } catch (e) {}
      if (email) {
        try { await registrationEmailRequest(emailToken,email); }
        catch (error) { throw Error('會員已建立，Email 尚未儲存。'+error.message); }
      }
      if (lineContact) {
        try { await registrationLineContactRequest(lineContactAccount, lineContact); }
        catch (error) { throw Error('會員已建立，LINE ID 尚未儲存。'+error.message); }
      }
      window.showToast('會員資料已建立');
      setTimeout(() => window.location.reload(), 800);
      return;
    }
    if (res && res.rowId) {
      window.showToast('✅ 註冊成功！');
      setTimeout(() => window.location.reload(), 1000);
    } else {
      throw new Error('註冊失敗');
    }
  } catch(e) {
    window.showToast('系統錯誤:' + e.message, true);
    btn.innerHTML = '開始使用 <span class="material-symbols-outlined">arrow_forward</span>';
    btn.disabled = false;
  }
};

window.saveProfileRegistration = async function(event, options = {}) {
  const btn = event?.currentTarget || document.getElementById('btn-save-profile-registration');
  const userId = window.getSocialLikeActorId();
  const name = (document.getElementById('profile-name')?.value || '').trim();
  const phone = (document.getElementById('profile-phone')?.value || '').trim();
  const emailInput = document.getElementById('profile-email');
  const email = emailInput?.value?.trim() || '';
  const lineContactInput = document.getElementById('profile-line-contact');
  const lineContactAccount = memberLineContactAccount();
  bindMemberLineContactInput(lineContactInput, lineContactAccount.owner);
  const saveLineContact = Boolean(lineContactInput?.dataset?.lineContactEdited);
  const lineContact = lineContactInput?.value?.trim() || '';
  const saveEmail = Boolean(email || emailInput?.dataset?.emailEdited);
  if (email && !emailInput.reportValidity()) return false;
  const emailToken = saveEmail ? window.liff?.getAccessToken?.() : '';
  const industry = (document.getElementById('profile-industry')?.value || '').trim();
  const regionInput = document.getElementById('profile-region');
  const residenceRegion = regionInput?.value || '';
  const saveRegion = regionInput?.dataset?.userTouched === '1' && regionInput.dataset.regionOwner === lineContactAccount.owner;

  if (!userId) { window.showToast('請先重新登入後再補完資料', true); return false; }
  if (!name || !phone) { window.showToast('真實姓名與手機號碼必填', true); return false; }
  let birthday;
  try {
    birthday = registrationBirthdayToISO(document.getElementById('profile-birthday')?.value || '');
  } catch (error) {
    window.showToast(error.message, true);
    document.getElementById('profile-birthday')?.focus();
    return false;
  }
  if (!window.requirePrivacyTermsAgreement('profile-privacy-agree')) return false;
  const isCurrent = typeof options.isCurrent === 'function' ? options.isCurrent : () => true;
  if (!isCurrent()) return false;

  const originalHtml = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[18px]">refresh</span> 儲存中...';
  }

  try {
    if (saveLineContact && lineContact && !await validateRegistrationLineContact(lineContactInput, lineContact)) return false;
    const urlParams = typeof window.readActmasterInitialParams === 'function'
      ? window.readActmasterInitialParams()
      : new URLSearchParams(window.location.search);
    const referral = resolveReferralForRegistration(urlParams.get('ref') || '', urlParams.get('net') || window.currentNetworkId || 'admin');
    const payload = {
      userId,
      memberRegistrationForm: true,
      name,
      phone,
      industry,
      birthday,
      referrerId: window.currentUser?.referrerId || referral.referrerId || '',
      networkId: window.currentUser?.networkId || referral.networkId || window.currentNetworkId || 'admin'
    };

    const check = await window.fetchAPI('checkUser', { userId }, true);
    if (!isCurrent()) return false;
    if (options.island && (!check || check.success === false || check.error || typeof check.isRegistered !== 'boolean')) throw new Error('會員狀態未確認，請稍後重試。');
    const action = check && check.isRegistered ? 'updateUserProfile' : 'registerUser';
    const saved = await window.fetchAPI(action, { ...payload, ...(saveRegion ? { residenceRegion } : {}) }, true);
    if (!saved || saved.success === false || saved.error) throw new Error(saved?.error || '儲存失敗');
    if (!isCurrent()) return false;

    const refreshed = await window.fetchAPI('checkUser', { userId }, true);
    if (!isCurrent()) return false;
    const confirmed = !!(refreshed && refreshed.success !== false && !refreshed.error && refreshed.isRegistered === true && refreshed.info && typeof refreshed.info === 'object' && !Array.isArray(refreshed.info));
    if (options.island && !confirmed) throw new Error('會員資料已送出，但尚未取得確認；請重新整理後再試。');
    if (options.island) {
      const knownIds = [userId,window.currentUserProfile?.userId,window.currentUserProfile?.lineId,window.currentUser?.userId,window.currentUser?.lineId,window.currentUser?.pointLineId,window.currentUser?.point_line_id].map(value=>String(value||'').trim()).filter(Boolean);
      const confirmedIds = [refreshed.info.userId,refreshed.info.lineId,refreshed.info.line_id,refreshed.info.requestedUserId,refreshed.info.canonicalUserId].map(value=>String(value||'').trim()).filter(Boolean);
      if (!confirmedIds.some(id=>knownIds.includes(id))) throw new Error('無法確認目前會員的資料，請重新登入後再試。');
    }
    const info = refreshed && refreshed.isRegistered && refreshed.info
      ? refreshed.info
      : { ...(window.currentUser || {}), ...payload, role: window.userRole || 'user' };
    window.applyRegisteredUserSession(info);
    if (saveRegion && regionInput.value === residenceRegion &&
        memberLineContactAccount().owner === lineContactAccount.owner) {
      delete regionInput.dataset.userTouched;
      regionInput.dataset.regionLoadedFor = lineContactAccount.owner;
      if (!residenceRegion) assignRegistrationSelection(regionInput, '');
    }
    try {
      localStorage.setItem('ACTMASTER_USER_' + userId, JSON.stringify({ info, savedAt: Date.now() }));
    } catch (e) {}
    if (saveEmail) {
      try {
        const address = await registrationEmailRequest(emailToken,email);
        if (!isCurrent()) return false;
        if (emailInput.value.trim()===email) {
          emailInput.value=address;
          delete emailInput.dataset.emailEdited;
          emailInput.dataset.loadedFor=window.currentUserProfile?.userId || '';
        }
      } catch (error) { throw Error('會員資料已更新，Email 尚未儲存。'+error.message); }
    }
    if (saveLineContact) {
      try {
        const link = await registrationLineContactRequest(lineContactAccount, lineContact);
        if (!isCurrent()) return false;
        if (lineContactInput.dataset.lineContactOwner === lineContactAccount.owner && lineContactInput.value.trim() === lineContact) {
          memberLineContactRequestId++;
          lineContactInput.value = displayMemberLineContact(link);
          delete lineContactInput.dataset.lineContactEdited;
        }
      } catch (error) { throw Error('會員資料已更新，LINE ID 尚未儲存。'+error.message); }
    }
    window.showToast(action === 'registerUser' ? '會員資料已建立' : '會員資料已更新');
    return confirmed;
  } catch (e) {
    window.showToast(e.message || '會員資料儲存失敗', true);
    return false;
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = originalHtml || '<span class="material-symbols-outlined text-[18px]">save</span> 建立 / 儲存會員資料';
    }
  }
};

window.loadMemberApplicationEmail = async function(input) {
  const token = window.liff?.getAccessToken?.();
  const owner = window.currentUserProfile?.userId;
  if (!token || !owner || (input.dataset.loadedFor===owner)) return;
  if (input.dataset.loadedFor) { input.value=''; delete input.dataset.emailEdited; }
  try {
    const email = await registrationEmailRequest(token);
    if (owner!==window.currentUserProfile?.userId || input.dataset.emailEdited) return;
    input.value = email;
    input.dataset.loadedFor = owner;
  } catch { /* Email may be filled or retried independently of profile loading. */ }
};

window.editMemberLineContact = editMemberLineContact;
window.loadMemberLineContact = loadMemberLineContact;
window.loadMemberResidenceRegion = loadMemberResidenceRegion;
window.syncProfileRegistrationIndustry = value => setInputValueUnlessTouched('profile-industry', value);

window.submitClaimRegistration = async function() {
  const name = document.getElementById('claim-name').value.trim();
  const phone = document.getElementById('claim-phone').value.trim();
  if (!name || !phone) return window.showToast('姓名與手機為必填', true);
  if (!window.requirePrivacyTermsAgreement('claim-privacy-agree')) return;

  const btn = document.getElementById('btn-claim-register');
  btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[18px]">refresh</span> 處理綁定中...';
  btn.disabled = true;

  try {
    const rowId = document.getElementById('claim-row-id').value;
    const referral = resolveReferralForRegistration(
      document.getElementById('claim-ref-id').value || '',
      document.getElementById('claim-net-id').value || 'admin'
    );
    const payload = {
      userId: window.currentUserProfile.userId,
      claimRowId: rowId,
      '姓名': name,
      '手機號碼': phone,
      '公司名稱': document.getElementById('claim-company').value.trim(),
      '職稱': document.getElementById('claim-title').value.trim(),
      referrerId: referral.referrerId,
      networkId: referral.networkId
    };

    const res = await window.fetchAPI('claimCardAndRegister', payload, true);
    if (res) {
      await window.ensureClaimedCardUserProfile(payload);
      window.showToast('✅ 名片認領並註冊成功！');
      await window.loadAllData();
      window.goPage('admin-settings');
      if (typeof window.focusMyECardSection === 'function') window.focusMyECardSection();
    }
  } catch(e) {
    window.showToast('綁定失敗:' + e.message, true);
    btn.innerHTML = '確認認領並啟用名片 <span class="material-symbols-outlined">how_to_reg</span>';
    btn.disabled = false;
  }
};

window.buildUserProfileFromClaimCard = function(card, fallback = {}) {
  card = card || {};
  fallback = fallback || {};
  const name = fallback.name || fallback['姓名'] || card['姓名'] || window.currentUserProfile?.displayName || '';
  const phone = fallback.phone || fallback['手機號碼'] || card['手機號碼'] || card['公司電話'] || '';
  const company = fallback.company || fallback['公司名稱'] || card['公司名稱'] || '';
  const title = fallback.title || fallback['職稱'] || card['職稱'] || '';

  return {
    userId: window.currentUserProfile?.userId || fallback.userId || '',
    name: name,
    phone: phone,
    industry: title || company,
    birthday: fallback.birthday || '',
    '推薦人': fallback.referrerId || fallback['推薦人'] || '',
    networkId: fallback.networkId || card['歸屬網'] || 'admin',
    claimedCardRowId: fallback.claimRowId || card.rowId || '',
    companyName: company,
    title: title
  };
};

window.ensureClaimedCardUserProfile = async function(source) {
  const profile = window.buildUserProfileFromClaimCard(source, source);
  if (!profile.userId || !profile.name || !profile.phone) return null;

  const check = await window.fetchAPI('checkUser', { userId: profile.userId }, true);
  const action = (check && check.isRegistered) ? 'updateUserProfile' : 'registerUser';
  const res = await window.fetchAPI(action, profile, true);

  if (res && !res.error) {
    const refreshed = await window.fetchAPI('checkUser', { userId: profile.userId }, true);
    if (refreshed && refreshed.isRegistered && refreshed.info) {
      window.applyRegisteredUserSession(refreshed.info);
      try {
        localStorage.setItem('ACTMASTER_USER_' + profile.userId, JSON.stringify({ info: refreshed.info, savedAt: Date.now() }));
      } catch (e) {}
    }
  }

  return res;
};

window.autoClaimCardFromLink = async function(claimCardId, refId, netId) {
  if (!claimCardId || !window.currentUserProfile?.userId) throw new Error('Missing claim context');

  const cardForClaim = await window.fetchAPI('getCardForClaim', { claimRowId: claimCardId }, true);
  if (!cardForClaim || cardForClaim.error) throw new Error((cardForClaim && cardForClaim.error) || '找不到名片');

  const referral = resolveReferralForRegistration(refId || '', netId || cardForClaim.networkId || cardForClaim['歸屬網'] || 'admin');
  const payload = {
    claimRowId: claimCardId,
    userId: window.currentUserProfile.userId,
    name: cardForClaim.name || cardForClaim['姓名'] || window.currentUserProfile.displayName || '',
    phone: cardForClaim.mobile || cardForClaim.phone || cardForClaim['手機號碼'] || cardForClaim.officePhone || cardForClaim['公司電話'] || '',
    companyName: cardForClaim.companyName || cardForClaim['公司名稱'] || '',
    title: cardForClaim.title || cardForClaim['職稱'] || '',
    referrerId: referral.referrerId,
    networkId: referral.networkId
  };

  const claimRes = await window.fetchAPI('claimCardAndRegister', payload, true);
  if (!claimRes || claimRes.error) throw new Error((claimRes && claimRes.error) || '名片綁定失敗');

  const profileSource = window.buildUserProfileFromClaimCard(cardForClaim, {
    ...payload,
    referrerId: referral.referrerId,
    networkId: referral.networkId
  });
  await window.ensureClaimedCardUserProfile(profileSource);

  const refreshed = await window.fetchAPI('checkUser', { userId: window.currentUserProfile.userId }, true);
  if (refreshed && refreshed.isRegistered && refreshed.info) {
    window.applyRegisteredUserSession(refreshed.info);
    try {
      localStorage.setItem('ACTMASTER_USER_' + window.currentUserProfile.userId, JSON.stringify({ info: refreshed.info, savedAt: Date.now() }));
    } catch (e) {}
  }

  return { claimRes, cardForClaim };
};

window.recoverRegisteredUserFromBoundCard = async function(userId) {
  userId = userId || window.currentUserProfile?.userId || '';
  if (!userId) return null;

  try {
    const cardsRes = await window.fetchAPI('getCardContacts', { networkId: 'admin', role: 'admin', userId: '' }, true);
    const cards = Array.isArray(cardsRes) ? cardsRes : (cardsRes && (cardsRes.data || cardsRes.cards)) || [];
    const boundCard = cards.find(card => {
      const lineId = String(card['LINE ID'] || card.lineId || card.userId || card['User ID'] || '').trim();
      return lineId && lineId === userId;
    });
    if (!boundCard) return null;

    const profile = window.buildUserProfileFromClaimCard(boundCard, {
      userId: userId,
      claimRowId: boundCard.rowId || boundCard['rowId'] || boundCard['Row ID'] || '',
      networkId: boundCard['歸屬網'] || boundCard.networkId || 'admin'
    });

    const res = await window.fetchAPI('registerUser', {
      ...profile,
      profileStatus: profile.phone ? 'active' : 'bound_card',
      source: 'bound_card'
    }, true);
    if (res && res.error) throw new Error(res.error);

    const refreshed = await window.fetchAPI('checkUser', { userId: userId }, true);
    const info = (refreshed && refreshed.isRegistered && refreshed.info) ? refreshed.info : profile;
    window.applyRegisteredUserSession(info);
    try {
      localStorage.setItem('ACTMASTER_USER_' + userId, JSON.stringify({ info: info, savedAt: Date.now() }));
    } catch (e) {}
    return info;
  } catch (e) {
    console.warn('Bound-card registration recovery failed:', e);
    return null;
  }
};

window.findCachedLegacyUser = function(currentUserId) {
  try {
    const candidates = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith('ACTMASTER_USER_')) continue;
      const oldUserId = key.replace('ACTMASTER_USER_', '');
      if (!oldUserId || oldUserId === currentUserId) continue;
      const cached = JSON.parse(localStorage.getItem(key) || 'null');
      if (!cached || !cached.info) continue;
      candidates.push({
        oldUserId,
        info: cached.info,
        savedAt: Number(cached.savedAt || 0)
      });
    }
    candidates.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    return candidates[0] || null;
  } catch (e) {
    return null;
  }
};

window.recoverRegisteredUserFromLegacyCache = async function(userId) {
  userId = userId || window.currentUserProfile?.userId || '';
  if (!userId || typeof window.fetchAPI !== 'function') return null;
  const cached = window.findCachedLegacyUser(userId);
  if (!cached || !cached.oldUserId || !cached.info) return null;

  try {
    const res = await window.fetchAPI('linkUserIdentity', {
      oldUserId: cached.oldUserId,
      name: cached.info.name || '',
      phone: cached.info.phone || ''
    }, true);
    const info = res && (res.info || res.data?.info);
    if (!info) return null;

    window.applyRegisteredUserSession(info);
    try {
      localStorage.setItem('ACTMASTER_USER_' + userId, JSON.stringify({ info, savedAt: Date.now() }));
      localStorage.removeItem('ACTMASTER_USER_' + cached.oldUserId);
    } catch (e) {}
    return info;
  } catch (e) {
    console.warn('Legacy identity recovery failed:', e);
    return null;
  }
};

window.recordShareCardVisitOnce = async function(params) {
  if (!params || !params.shareCardId || !window.currentUserProfile?.userId) return null;

  const visitorId = window.currentUserProfile.userId;
  const referrerId = params.referrerId || '';
  if (referrerId && referrerId === visitorId) return null;

  const localKey = 'ACTMASTER_SHARE_VISIT_' + visitorId;
  try {
    if (localStorage.getItem(localKey)) return null;
  } catch (e) {}

  try {
    const res = await window.fetchAPI('recordShareCardVisit', {
      visitorId: visitorId,
      shareCardId: params.shareCardId,
      referrerId: referrerId,
      networkId: params.networkId || 'admin',
      firstTouchOnly: true
    }, true);

    if (res && !res.error) {
      try {
        localStorage.setItem(localKey, JSON.stringify({
          shareCardId: params.shareCardId,
          referrerId: referrerId,
          networkId: params.networkId || 'admin',
          savedAt: Date.now()
        }));
      } catch (e) {}
    }
    return res;
  } catch (e) {
    console.warn('[recordShareCardVisitOnce] skipped:', e.message || e);
    return null;
  }
};

window.showSocialLikeThanks = function(message) {
  let box = document.getElementById('social-like-thanks-pop');
  if (!box) {
    box = document.createElement('div');
    box.id = 'social-like-thanks-pop';
    box.className = 'fixed inset-x-0 top-[42%] z-[12000] mx-auto w-fit max-w-[210px] rounded-2xl bg-slate-900 px-4 py-2.5 text-center text-white text-[14px] font-black shadow-xl transition-opacity duration-200';
    document.body.appendChild(box);
  }
  box.textContent = message || '感謝您的支持';
  box.style.opacity = '1';
  box.classList.remove('hidden');
  clearTimeout(window.__socialLikeThanksTimer);
  window.__socialLikeThanksTimer = setTimeout(() => {
    box.style.opacity = '0';
    setTimeout(() => box.classList.add('hidden'), 220);
  }, 2000);
};

window.updateSocialLikeWidget = function(data) {
  const total = Number(data && (data.totalLikes ?? data.count ?? data.likes) || 0);
  const cardIds = new Set([
    data && data.cardId,
    data && data.shareCardId,
    data && data.rowId,
    data && data.requestedCardId
  ].map(value => String(value || '').trim()).filter(Boolean));
  const matchesCard = el => !cardIds.size || !el.dataset.socialLikeCardId || cardIds.has(el.dataset.socialLikeCardId);
  document.querySelectorAll('[data-social-like-count]').forEach(el => {
    if (matchesCard(el)) el.textContent = String(total);
  });
  document.querySelectorAll('[data-social-like-button]').forEach(btn => {
    if (!matchesCard(btn)) return;
    const liked = !!(data && (data.likedToday || data.alreadyLikedToday));
    btn.dataset.likedToday = liked ? '1' : '0';
    btn.classList.toggle('bg-blue-50', liked);
    btn.classList.toggle('text-blue-600', liked);
    btn.classList.toggle('border-blue-100', liked);
  });
};

window.loadSocialLikeStats = async function(cardId, networkId) {
  if (!cardId || typeof window.fetchAPI !== 'function') return null;
  try {
    const res = await window.fetchAPI('getSocialLikeStats', {
      shareCardId: cardId,
      networkId: networkId || 'admin',
      userId: window.currentUserProfile?.userId || window.currentUser?.userId || ''
    }, true);
    const data = res && (res.data || res);
    if (data) window.updateSocialLikeWidget(data);
    return data;
  } catch (e) {
    console.warn('[loadSocialLikeStats] failed:', e.message || e);
    return null;
  }
};

window.getSocialLikeActorId = function() {
  const lineId = String(window.currentUserProfile?.userId || window.currentUser?.userId || '').trim();
  if (lineId) return lineId;
  try {
    const key = 'ACTMASTER_SOCIAL_LIKER_ID';
    let id = localStorage.getItem(key);
    if (!id) {
      id = 'anon_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
      localStorage.setItem(key, id);
    }
    return id;
  } catch (e) {
    return 'anon_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }
};

window.recordSocialLike = async function(cardId, networkId) {
  const userId = window.getSocialLikeActorId();
  if (!cardId) return;
  if (!userId) {
    window.showToast?.('請先登入 LINE 後再按讚', true);
    return;
  }
  cardId = String(cardId || '').trim();
  const buttons = document.querySelectorAll('[data-social-like-button]');
  const activeButtons = Array.from(buttons).filter(btn => !btn.dataset.socialLikeCardId || btn.dataset.socialLikeCardId === cardId);
  activeButtons.forEach(btn => { btn.disabled = true; btn.classList.add('opacity-70'); });
  try {
    const res = await window.fetchAPI('recordSocialLike', {
      shareCardId: cardId,
      likerUserId: userId,
      networkId: networkId || 'admin'
    }, false);
    if (!res || res.success === false || res.error) {
      throw new Error((res && res.error) || '按讚失敗，請稍後再試');
    }
    const data = res && (res.data || res);
    if (data) window.updateSocialLikeWidget(data);
    window.showSocialLikeThanks(data && data.alreadyLikedToday ? '今天已經收到您的支持' : '感謝您的支持');
    return data;
  } catch (e) {
    console.warn('[recordSocialLike] failed:', e.message || e);
    window.showToast?.(e.message || '按讚失敗，請稍後再試', true);
  } finally {
    activeButtons.forEach(btn => { btn.disabled = false; btn.classList.remove('opacity-70'); });
  }
};

window.initSocialLikeWidget = function(cardId, networkId, root = document) {
  if (!cardId) return;
  const bindCardId = String(cardId || '').trim();
  root.querySelectorAll('[data-social-like-button]').forEach(btn => {
    if (btn.dataset.socialLikeCardId && btn.dataset.socialLikeCardId !== bindCardId) return;
    btn.dataset.cardId = bindCardId;
    btn.dataset.socialLikeCardId = bindCardId;
    btn.onclick = function(evt) {
      evt.preventDefault();
      evt.stopPropagation();
      window.recordSocialLike(bindCardId, networkId || 'admin');
    };
  });
  root.querySelectorAll('[data-social-like-count]').forEach(el => {
    if (!el.dataset.socialLikeCardId) el.dataset.socialLikeCardId = bindCardId;
  });
  window.loadSocialLikeStats(bindCardId, networkId || 'admin');
};

window.handleAutoSocialLikeEntry = async function(cardId, networkId) {
  if (!cardId) return false;
  const loadingScreen = document.getElementById('loading-screen');
  if (loadingScreen) loadingScreen.classList.add('hidden');
  const app = document.getElementById('app');
  if (app) {
    app.innerHTML =
      '<main class="min-h-screen bg-[#eef2f7] flex items-center justify-center px-6">' +
        '<section class="w-full max-w-[320px] rounded-3xl bg-white p-6 text-center shadow-xl">' +
          '<div class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-[28px]">👍</div>' +
          '<h1 class="text-[20px] font-black text-slate-900">感謝您的支持</h1>' +
          '<p class="mt-2 text-[13px] font-bold text-slate-500">正在為這張名片加上支持紀錄</p>' +
        '</section>' +
      '</main>';
  }
  await window.recordSocialLike(cardId, networkId || 'admin');
  return true;
};

window.showSocialLikeThanks = function(message) {
  let box = document.getElementById('social-like-thanks-pop');
  if (!box) {
    box = document.createElement('div');
    box.id = 'social-like-thanks-pop';
    document.body.appendChild(box);
  }
  box.className = 'fixed inset-x-0 top-[42%] z-[12000] mx-auto w-fit max-w-[210px] rounded-2xl bg-slate-900 px-4 py-2.5 text-center text-white text-[14px] font-black shadow-xl transition-opacity duration-200';
  const text = String(message || '').includes('今天') ? '今天已收到支持' : '感謝您的支持';
  box.textContent = text;
  box.style.opacity = '1';
  box.classList.remove('hidden');
  clearTimeout(window.__socialLikeThanksTimer);
  window.__socialLikeThanksTimer = setTimeout(() => {
    box.style.opacity = '0';
    setTimeout(() => box.classList.add('hidden'), 220);
  }, 2000);
};

window.showSocialLikeThanks = function() {
  let box = document.getElementById('social-like-thanks-pop');
  if (!box) {
    box = document.createElement('div');
    box.id = 'social-like-thanks-pop';
    document.body.appendChild(box);
  }
  if (!document.getElementById('social-like-pop-style')) {
    const style = document.createElement('style');
    style.id = 'social-like-pop-style';
    style.textContent = '@keyframes socialLikePop{0%{opacity:0;transform:scale(.72) translateY(10px)}18%{opacity:1;transform:scale(1.05) translateY(0)}32%,82%{opacity:1;transform:scale(1) translateY(0)}100%{opacity:0;transform:scale(.96) translateY(-4px)}}#social-like-thanks-pop img{background:transparent!important;border:0!important;box-shadow:none!important;animation:socialLikePop 2s ease-out both}';
    document.head.appendChild(style);
  }
  box.className = 'fixed inset-x-0 top-[22%] z-[12000] mx-auto w-[270px] max-w-[82vw] pointer-events-none transition-opacity duration-200';
  box.innerHTML = '<img src="https://s3.us-west-1.wasabisys.com/aitw/2026/06/6d0759e75079125c1b9d76165099d7d8.png" alt="感謝支持" class="block w-full h-auto">';
  box.style.opacity = '1';
  box.classList.remove('hidden');
  clearTimeout(window.__socialLikeThanksTimer);
  window.__socialLikeThanksTimer = setTimeout(() => {
    box.style.opacity = '0';
    setTimeout(() => box.classList.add('hidden'), 220);
  }, 2000);
};

window.handleAutoSocialLikeEntry = async function(cardId, networkId) {
  if (!cardId) return false;
  const loadingScreen = document.getElementById('loading-screen');
  if (loadingScreen) loadingScreen.classList.add('hidden');
  await window.recordSocialLike(cardId, networkId || 'admin');
  setTimeout(() => {
    try {
      if (typeof liff !== 'undefined' && liff && typeof liff.closeWindow === 'function') liff.closeWindow();
    } catch (e) {}
  }, 1800);
  return true;
};

window.handleInstantSocialLikeEntry = async function(cardId, networkId) {
  if (!cardId) return false;
  const loadingScreen = document.getElementById('loading-screen');
  if (loadingScreen) loadingScreen.classList.add('hidden');
  const data = await window.recordSocialLike(cardId, networkId || 'admin');
  if (!data) return false;
  setTimeout(() => {
    try {
      if (typeof liff !== 'undefined' && liff && typeof liff.closeWindow === 'function') liff.closeWindow();
    } catch (e) {}
  }, 1900);
  return true;
};

window.applyRegisteredUserSession = function(info, options = {}) {
  if (!info) return;

  window.currentUser = { ...info };
  window.renderProfileMemberNumber?.();
  const rewardOnlyRole = ['reward', '贈點用戶', 'redeem', '扣點用戶'].includes(String(window.currentUser.role || '').trim().toLowerCase());
  if (!rewardOnlyRole && typeof window.isHardAdminUser === 'function' && window.isHardAdminUser(window.currentUserProfile?.userId || window.currentUser.userId, window.currentUser)) {
    window.currentUser.role = 'admin';
    window.currentUser.networkId = window.currentUser.networkId || 'admin';
  }
  window.userRole = window.currentUser.role || 'user';
  const normalizedRole = String(window.userRole || '').toLowerCase();
  const sessionUserId = String(
    window.currentUser.userId ||
    window.currentUser.lineId ||
    window.currentUserProfile?.userId ||
    ''
  ).trim();
  if (normalizedRole === 'admin') {
    window.currentNetworkId = 'admin';
  } else if (normalizedRole === 'store' || normalizedRole === 'tenant') {
    window.currentNetworkId = sessionUserId || window.currentUser.networkId || 'admin';
  } else {
    window.currentNetworkId = window.currentUser.networkId || window.currentUser.referrerId || window.currentUser.referrer_id || 'admin';
  }
  window.currentStoreId = window.currentUser.storeid || window.currentUser.storeId || ((normalizedRole === 'store' || normalizedRole === 'tenant') ? window.currentNetworkId : '');

  const bottomNav = document.getElementById('bottom-nav');
  if (bottomNav) bottomNav.classList.remove('hidden');
  window.applyUserPermissions();
  if (!options.skipHome && typeof window.refreshInboxBadge === 'function') window.refreshInboxBadge();

  const profileName = document.getElementById('profile-name');
  const profilePhone = document.getElementById('profile-phone');
  const profileIndustry = document.getElementById('profile-industry');
  const profileBirthday = document.getElementById('profile-birthday');
  if (profileName) setInputValueUnlessTouched('profile-name', window.currentUser.name || '');
  if (profilePhone) setInputValueUnlessTouched('profile-phone', window.currentUser.phone || '');
  if (profileIndustry) setInputValueUnlessTouched('profile-industry', window.currentUser.industry || '');
  if (profileBirthday) setInputValueUnlessTouched('profile-birthday', window.currentUser.birthday || '');

  window.userSocials = [];
  const socialsList = document.getElementById('user-socials-list');
  if (socialsList) socialsList.innerHTML = '';

  if (window.currentUser.socials) {
    try {
      const arr = JSON.parse(window.currentUser.socials);
      if (Array.isArray(arr)) arr.forEach(s => {
        if (s && String(s.t || '').toUpperCase() !== 'PROFILE_AVATAR') window.addUserSocial(s.t, s.u);
      });
    } catch(e){}
  } else {
    window.addUserSocial('LINE', '');
  }

  const tgToken = document.getElementById('setting-tg-token');
  const tgChatId = document.getElementById('setting-tg-chatid');
  if (tgToken && window.currentUser.tgToken) tgToken.value = window.currentUser.tgToken;
  if (tgChatId && window.currentUser.tgChatId) tgChatId.value = window.currentUser.tgChatId;
  if (!options.skipHome && typeof window.refreshHomeProfileCard === 'function') window.refreshHomeProfileCard();
  window.updateStorePointCashierVisibility?.();
};

window.setPointWalletStatus = function(status, data = {}) {
  window.pointWalletStatus = status || 'idle';
  if (status === 'ready') {
    const balance = Number(data.balance ?? data.latestBalance ?? data.typedBalance);
    if (!Number.isFinite(balance)) return;
    window.pointWalletData = {
      ...(window.pointWalletData || {}),
      ...data,
      status: 'ready',
      source: data.source || 'mother',
      balance,
      list: Array.isArray(data.list) ? data.list : (Array.isArray(window.pointWalletData?.list) ? window.pointWalletData.list : []),
      loadedAt: Date.now(),
      updatedAt: data.updatedAt || new Date().toISOString()
    };
  } else if (status === 'loading') {
    if (!window.pointWalletData || window.pointWalletData.status !== 'ready') window.pointWalletData = null;
  } else if (status === 'error') {
    window.pointWalletError = data.error || data.message || 'Point balance unavailable';
  }
};

window.renderPointBalanceState = function(status, data = {}) {
  const resolvedStatus = status || window.pointWalletStatus || (window.pointWalletData?.status === 'ready' ? 'ready' : 'idle');
  const balance = data.balance ?? window.pointWalletData?.balance;
  const isReady = resolvedStatus === 'ready' && balance !== null && balance !== undefined && Number.isFinite(Number(balance));
  const text = isReady ? Number(balance).toLocaleString('zh-TW') : (resolvedStatus === 'error' ? '無法讀取' : '讀取中');

  document.querySelectorAll('#home-profile-points').forEach(el => {
    el.textContent = text;
    el.classList.toggle('text-slate-400', !isReady);
    el.classList.toggle('text-pink-500', isReady);
  });

  const walletBalance = document.getElementById('points-wallet-balance');
  if (walletBalance) walletBalance.textContent = text;

  const badge = document.getElementById('point-balance-badge');
  if (badge) {
    badge.textContent = isReady ? `${Number(balance).toLocaleString('zh-TW')} 購物金` : text;
    badge.classList.remove('hidden');
    badge.classList.toggle('text-red-600', resolvedStatus === 'error');
    badge.classList.toggle('text-emerald-700', resolvedStatus !== 'error');
  }
};

window.refreshPointBalanceBadge = async function() {
  const badge = document.getElementById('point-balance-badge');
  const userId = window.currentUserProfile?.userId || '';
  if (!badge || !userId || typeof window.fetchAPI !== 'function') return;

  try {
    window.setPointWalletStatus('loading');
    window.renderPointBalanceState('loading');
    const data = await window.fetchPointWalletData_();
    if (!data) {
      window.setPointWalletStatus('error', { error: 'Point balance unavailable' });
      window.renderPointBalanceState('error');
      return;
    }
    window.renderPointBalanceState('ready', data);
    if (typeof window.refreshHomeProfileCard === 'function') window.refreshHomeProfileCard();
  } catch (e) {
    window.setPointWalletStatus('error', { error: e.message || String(e) });
    window.renderPointBalanceState('error');
    console.warn('[points] query skipped:', e.message || e);
  }
};

window.fetchPointWalletData_ = async function(force = false) {
  const userId = window.currentUserProfile?.userId || '';
  if (!userId || typeof window.fetchAPI !== 'function') return null;
  if (!force && window.pointWalletData && Date.now() - (window.pointWalletData.loadedAt || 0) < 60000) {
    return window.pointWalletData;
  }
  const pointUserId = window.resolvePointUserIdForCurrentProfile?.(userId) || userId;
  let res = await window.fetchAPI(force ? 'queryUserPoints' : 'queryPointBalanceFast', {
    userId,
    pointUserId,
    pt_uid: pointUserId,
    page: 1,
    per_page: force ? 100 : 20,
    point_type: 'gift_money'
  }, true);
  if ((!res || res.error) && !force) {
    res = await window.fetchAPI('queryUserPoints', {
      userId,
      pointUserId,
      pt_uid: pointUserId,
      page: 1,
      per_page: 100,
      point_type: 'gift_money'
    }, true).catch(() => null);
  }
  if (!res || res.error) return null;
  const data = res.data || res;
  const balance = Number(data.balance ?? data.latestBalance ?? data.typedBalance);
  if (!Number.isFinite(balance)) return null;
  window.pointWalletData = {
    ...data,
    walletDisplayOwner: userId,
    status: 'ready',
    source: data.source || 'mother',
    balance,
    list: Array.isArray(data.list) ? data.list : [],
    queriedLineUserId: data.queriedLineUserId || pointUserId,
    balanceByType: data.balanceByType || null,
    loadedAt: Date.now(),
    updatedAt: data.updatedAt || new Date().toISOString()
  };
  window.pointWalletStatus = 'ready';
  return window.pointWalletData;
};

window.openPointsWallet = function() {
  if (typeof window.goPage === 'function') window.goPage('points-wallet');
};

window.loadPointsWallet = async function(force = false) {
  const qrOwner = window.currentUserProfile?.userId;
  window.renderPointsWalletQr?.(null);
  const balanceEl = document.getElementById('points-wallet-balance');
  const listEl = document.getElementById('points-wallet-list');
  if (!balanceEl || !listEl) return;

  window.updateStorePointCashierVisibility?.();

  if (force) window.pointWalletData = null;
  window.setPointWalletStatus('loading');
  window.renderPointBalanceState('loading');
  listEl.innerHTML = '<div class="py-10 text-center text-slate-400 text-sm font-bold">載入購物金紀錄中...</div>';

  const data = await window.fetchPointWalletData_(force);
  if (qrOwner === window.currentUserProfile?.userId) window.renderPointsWalletQr?.(data, qrOwner);
  if (!data) {
    window.setPointWalletStatus('error', { error: 'Point wallet unavailable' });
    window.renderPointBalanceState('error');
    listEl.innerHTML = '<div class="py-10 text-center text-red-400 text-sm font-bold">暫時無法取得購物金紀錄</div>';
    return;
  }

  window.renderPointBalanceState('ready', data);
  const rows = (Array.isArray(data.list) ? data.list : []).slice(0, 30);
  if (!rows.length) {
    listEl.innerHTML = '<div class="py-10 text-center text-slate-400 text-sm font-bold">目前沒有購物金異動紀錄</div>';
    return;
  }

  const formatTime = (value) => {
    if (typeof window.formatDisplayTime === 'function') return window.formatDisplayTime(value);
    return String(value || '').replace('T', ' ').slice(0, 16);
  };
  const getAmount = (row) => Number(row.get_point ?? row.point ?? row.amount ?? row.points ?? 0) || 0;
  const getTitle = (row) => String(row.event_name || row.eventName || row.title || row.name || '購物金異動').trim();
  const getTime = (row) => row.created_at || row.createdAt || row.time || row.date || '';
  const getSourceDetail = (row) => {
    const content = String(row.event_content || row.eventContent || row.content || '').trim();
    const shopName = String(row.child_shop_name || row.childShopName || row.shop_name || row.shopName || '').trim();
    const remark = String(row.shop_remark || row.shopRemark || '').trim();
    const sourceFromRemark = (remark.match(/(?:^|[;\s])source=([^;]+)/) || [])[1] || '';
    const source = shopName || sourceFromRemark.trim();
    if (content && content.includes('來源：')) return content;
    if (source && content) return `來源：${source}｜${content}`;
    if (source) return `來源：${source}`;
    return content;
  };

  listEl.innerHTML = rows.map(row => {
    const amount = getAmount(row);
    const positive = amount >= 0;
    const amountText = (positive ? '+' : '') + Number(amount).toLocaleString('zh-TW');
    const detail = getSourceDetail(row);
    return `
      <div class="flex items-center justify-between gap-4 px-5 py-5 border-b border-slate-100 last:border-b-0">
        <div class="min-w-0">
          <div class="text-[16px] font-black text-slate-900 leading-snug">${window.escapeHTML(getTitle(row))}</div>
          ${detail ? `<div class="text-[12px] text-slate-500 font-bold mt-1 leading-snug">${window.escapeHTML(detail)}</div>` : ''}
          <div class="text-[13px] text-slate-400 font-medium mt-2">${window.escapeHTML(formatTime(getTime(row)))}</div>
        </div>
        <div class="shrink-0 text-[22px] font-black ${positive ? 'text-[#06C755]' : 'text-slate-400'}">${window.escapeHTML(amountText)}</div>
      </div>
    `;
  }).join('');

  window.renderPointBalanceState('ready', data);
};

let storePointRewardScan = null;

window.normalizeStorePointRewardPhone = function(value) {
  const raw = String(value || '').trim();
  if (!/^[+\d\s()-]+$/.test(raw)) return '';
  const phone = raw.replace(/[\s()-]/g, '').replace(/^\+886(?=9)/, '0');
  return /^09\d{8}$/.test(phone) ? phone : '';
};

window.isRewardOnlyPointCashier = function() {
  const role = String(window.userRole || window.currentUser?.role || '').trim().toLowerCase();
  return role === 'reward' || role === '贈點用戶';
};

window.isRedeemOnlyPointCashier = function() {
  return ['redeem', '扣點用戶'].includes(String(window.userRole || window.currentUser?.role || '').trim().toLowerCase());
};

window.invalidateStorePointRewardScan = function() {
  storePointRewardScan = null;
  window.__storePointLookupRevision = (window.__storePointLookupRevision || 0) + 1;
};

window.updateStorePointCashierPermissions = function() {
  const rewardOnly = window.isRewardOnlyPointCashier();
  const redeemOnly = !!window.isRedeemOnlyPointCashier?.();
  if (storePointRewardScan && (!rewardOnly || storePointRewardScan.owner !== window.currentUserProfile?.userId)) {
    window.invalidateStorePointRewardScan();
    window.renderStorePointCustomer?.(null);
  }
  const input = document.getElementById('store-point-customer');
  if (input) {
    if (!input.__rewardScanInputBound) {
      input.addEventListener('input', () => {
        if (storePointRewardScan || window.isRewardOnlyPointCashier()) {
          window.invalidateStorePointRewardScan();
          window.renderStorePointCustomer?.(null);
        }
      });
      input.__rewardScanInputBound = true;
    }
    input.disabled = false;
    input.readOnly = false;
    input.classList.remove('hidden');
    input.inputMode = rewardOnly ? 'tel' : 'text';
    input.placeholder = rewardOnly ? '輸入手機號碼，例如 0912345678' : '輸入手機號碼，或按右下掃碼';
  }
  document.getElementById('store-point-redeem-option')?.classList.toggle('hidden', rewardOnly);
  document.getElementById('store-point-reward-option')?.classList.toggle('hidden', redeemOnly);
  const lookup = document.getElementById('store-point-customer-lookup');
  if (lookup) { lookup.disabled = false; lookup.classList.remove('hidden'); }
  document.getElementById('store-point-customer-scan')?.classList.remove('col-span-2');
  const modes = document.getElementById('store-point-modes');
  modes?.classList.toggle('grid-cols-1', rewardOnly || redeemOnly);
  modes?.classList.toggle('grid-cols-2', !rewardOnly && !redeemOnly);
  document.querySelectorAll('input[name="store-point-mode"]').forEach(radio => {
    radio.disabled = (rewardOnly && radio.value !== 'reward') || (redeemOnly && radio.value !== 'redeem');
    if (rewardOnly) radio.checked = radio.value === 'reward';
    if (redeemOnly) radio.checked = radio.value === 'redeem';
  });
  const deduct = document.getElementById('store-point-deduct');
  if (deduct) {
    deduct.disabled = rewardOnly;
    if (rewardOnly) deduct.value = '0';
  }
  if (rewardOnly) document.getElementById('store-point-deduct-wrap')?.classList.add('hidden');
  const text = (id, value) => { const node = document.getElementById(id); if (node) node.textContent = value; };
  text('store-point-cashier-help', rewardOnly ? '可掃描會員錢包 QR 或輸入手機號碼，確認會員後消費贈點，不能扣點。' : '掃描客戶 QR 碼或輸入電話可折抵扣點或消費贈點。');
  text('store-point-customer-label', rewardOnly ? '會員手機號碼 / 掃描會員錢包 QR' : '客戶帳號 / 手機 / QR 內容');
  text('store-point-cashier-free-help', rewardOnly ? '僅限消費贈點，不扣操作點數；不能扣除會員點數。' : '店家送出折抵扣點或消費贈點不扣操作點數。');
  if (redeemOnly) {
    text('store-point-cashier-help', '掃描會員 QR 或輸入手機，核對會員與折抵點數後送出；不能贈點。');
    text('store-point-cashier-free-help', '僅開放消費折抵，不扣操作點數；不能贈點。');
  }
};

window.canUseStorePointCashier = function() {
  const rawRole = String(window.userRole || window.currentUser?.role || '').trim();
  const role = rawRole.toLowerCase();
  return window.isRewardOnlyPointCashier()
    || window.isRedeemOnlyPointCashier?.()
    || window.hasAdminRights === true
    || role === 'admin'
    || role === 'store'
    || role === 'tenant'
    || rawRole === '總管'
    || rawRole === '店長'
    || rawRole === '租戶';
};

window.canUsePointSyncDiagnostics = function() {
  const rawRole = String(window.userRole || window.currentUser?.role || '').trim();
  const role = rawRole.toLowerCase();
  return role === 'admin' || rawRole === '總管';
};

window.updatePointSyncDiagnosticVisibility = function() {
  const panel = document.getElementById('point-sync-diagnostics');
  if (!panel) return;
  panel.classList.toggle('hidden', !window.canUsePointSyncDiagnostics());
};

window.updateStorePointCashierVisibility = function() {
  window.updatePointSyncDiagnosticVisibility?.();
  window.updateStorePointCashierPermissions?.();
  const panel = document.getElementById('store-point-cashier');
  if (!panel) return;
  const canUse = window.canUseStorePointCashier();
  panel.classList.toggle('hidden', !canUse);
  const body = document.getElementById('store-point-cashier-body');
  if (canUse && body && !body.classList.contains('hidden')) window.loadStorePointCashierLogs?.();
  window.updateStorePointPreview?.();
};

window.toggleStorePointCashier = function() {
  window.updateStorePointCashierPermissions?.();
  const body = document.getElementById('store-point-cashier-body');
  const icon = document.getElementById('store-point-cashier-icon');
  if (!body) return;
  const willOpen = body.classList.contains('hidden');
  body.classList.toggle('hidden', !willOpen);
  if (icon) icon.textContent = willOpen ? 'expand_less' : 'expand_more';
  if (willOpen) window.loadStorePointCashierLogs?.();
};

function pointSyncHtml(value) {
  return window.escapeHTML ? window.escapeHTML(value ?? '') : String(value ?? '');
}

function pointSyncNumber(value) {
  return Number(value || 0).toLocaleString('zh-TW');
}

function renderPointSyncJobs(jobs) {
  const rows = Array.isArray(jobs) ? jobs : [];
  if (!rows.length) {
    return '<div class="rounded-2xl bg-slate-50 border border-slate-100 px-4 py-3 text-[13px] text-slate-400 font-bold text-center">沒有同步佇列紀錄</div>';
  }
  return rows.slice(0, 8).map(job => {
    const status = String(job.status || 'pending');
    const color = status === 'synced' ? 'text-emerald-600 bg-emerald-50' : (status === 'failed' ? 'text-red-600 bg-red-50' : 'text-amber-700 bg-amber-50');
    const points = Number(job.points || 0);
    return '<div class="rounded-2xl border border-slate-100 bg-white px-4 py-3">' +
      '<div class="flex items-center justify-between gap-3">' +
        '<div class="min-w-0">' +
          '<div class="text-[13px] font-black text-slate-900 truncate">' + pointSyncHtml(job.source || '-') + '</div>' +
          '<div class="text-[11px] font-bold text-slate-400 mt-1 truncate">' + pointSyncHtml(job.jobId || '') + '</div>' +
        '</div>' +
        '<div class="text-right shrink-0">' +
          '<div class="text-[15px] font-black ' + (points >= 0 ? 'text-emerald-600' : 'text-red-500') + '">' + (points >= 0 ? '+' : '') + pointSyncNumber(points) + '</div>' +
          '<div class="inline-flex mt-1 rounded-full px-2 py-0.5 text-[10px] font-black ' + color + '">' + pointSyncHtml(status) + '</div>' +
        '</div>' +
      '</div>' +
      (job.lastError ? '<div class="mt-2 rounded-xl bg-red-50 px-3 py-2 text-[12px] font-bold text-red-600">' + pointSyncHtml(job.lastError) + '</div>' : '') +
    '</div>';
  }).join('');
}

window.renderPointSyncDiagnosis = function(data) {
  const summaryEl = document.getElementById('point-sync-summary');
  const resultEl = document.getElementById('point-sync-result');
  if (!summaryEl || !resultEl) return;
  const mother = data?.mother || {};
  const local = data?.local || {};
  const sync = data?.sync || {};
  const search = data?.searchIndex || {};
  const summary = data?.summary || {};
  const status = String(summary.status || '');
  summaryEl.className = 'rounded-2xl border px-4 py-3 text-[13px] font-black leading-relaxed ' + (
    status.includes('missing') || status.includes('local_only') ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'
  );
  summaryEl.textContent = '狀態：' + (status || '-') + '；可操作 ' + pointSyncNumber(summary.operableBalance) + ' 點；已知合計 ' + pointSyncNumber(summary.totalKnownBalance) + ' 點；建議：' + (summary.recommendedAction || '-');
  resultEl.innerHTML =
    '<div class="grid grid-cols-2 gap-2">' +
      '<div class="rounded-2xl bg-slate-50 border border-slate-100 p-3"><div class="text-[11px] font-black text-slate-400">母站</div><div class="text-[22px] font-black text-slate-900">' + (mother.available ? pointSyncNumber(mother.balance) : '失敗') + '</div><div class="text-[11px] font-bold text-red-500 truncate">' + pointSyncHtml(mother.error || '') + '</div></div>' +
      '<div class="rounded-2xl bg-slate-50 border border-slate-100 p-3"><div class="text-[11px] font-black text-slate-400">本系統</div><div class="text-[22px] font-black text-slate-900">' + pointSyncNumber(local.balance) + '</div><div class="text-[11px] font-bold text-slate-400">' + (local.indexed ? '索引存在' : '索引缺失') + '</div></div>' +
      '<div class="rounded-2xl bg-slate-50 border border-slate-100 p-3"><div class="text-[11px] font-black text-slate-400">待同步</div><div class="text-[22px] font-black text-amber-600">' + pointSyncNumber(sync.pendingPoints) + '</div><div class="text-[11px] font-bold text-slate-400">pending ' + pointSyncNumber(sync.pendingCount) + ' / failed ' + pointSyncNumber(sync.failedCount) + '</div></div>' +
      '<div class="rounded-2xl bg-slate-50 border border-slate-100 p-3"><div class="text-[11px] font-black text-slate-400">搜尋索引</div><div class="text-[22px] font-black text-slate-900">' + pointSyncNumber(search.candidateCount) + '</div><div class="text-[11px] font-bold text-slate-400">候選筆數</div></div>' +
    '</div>' +
    '<div class="rounded-2xl bg-slate-900 text-white px-4 py-3 text-[12px] font-mono break-all">UID：' + pointSyncHtml(data?.pointUserId || '-') + '</div>' +
    '<div class="space-y-2">' + renderPointSyncJobs(sync.jobs) + '</div>';
};

window.runPointSyncDiagnosis = async function() {
  if (!window.canUsePointSyncDiagnostics()) return window.showToast?.('只有總管可使用點數診斷。', true);
  const input = document.getElementById('point-sync-query');
  const summaryEl = document.getElementById('point-sync-summary');
  const query = String(input?.value || '').trim();
  if (!query) return window.showToast?.('請輸入 UID、手機或姓名。', true);
  if (summaryEl) {
    summaryEl.className = 'rounded-2xl bg-blue-50 border border-blue-100 px-4 py-3 text-[13px] text-blue-700 font-black leading-relaxed';
    summaryEl.textContent = '診斷中...';
  }
  const res = await window.fetchAPI('diagnosePointSync', { query, userId: window.currentUserProfile?.userId || '' }, true);
  if (!res || res.error) {
    if (summaryEl) {
      summaryEl.className = 'rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-[13px] text-red-600 font-black leading-relaxed';
      summaryEl.textContent = res?.error || '診斷失敗';
    }
    return window.showToast?.(res?.error || '診斷失敗', true);
  }
  window.renderPointSyncDiagnosis(res);
};

window.processPointSyncJobsFromPanel = async function(btn) {
  if (!window.canUsePointSyncDiagnostics()) return window.showToast?.('只有總管可使用點數同步。', true);
  const oldText = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = '處理中';
    btn.classList.add('opacity-70');
  }
  try {
    const query = String(document.getElementById('point-sync-query')?.value || '').trim();
    const payload = { limit: 10, maxRetry: 5 };
    if (query) payload.query = query;
    const res = await window.fetchAPI('processPointSyncJobs', payload, true);
    if (!res || res.error) throw new Error(res?.error || '同步處理失敗');
    window.showToast?.('已處理 ' + pointSyncNumber(res.processed) + ' 筆，同步 ' + pointSyncNumber(res.synced) + ' 筆。', false);
    if (query) await window.runPointSyncDiagnosis();
  } catch (e) {
    window.showToast?.(e.message || '同步處理失敗', true);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = oldText || '同步';
      btn.classList.remove('opacity-70');
    }
  }
};

window.loadStorePointCashierLogs = async function(force = false) {
  const listEl = document.getElementById('store-point-cashier-log-list');
  if (!listEl || !window.canUseStorePointCashier() || typeof window.fetchAPI !== 'function') return;
  if (!force && window.storePointCashierLogsCache && Date.now() - (window.storePointCashierLogsCache.loadedAt || 0) < 30000) {
    renderStorePointCashierLogs(window.storePointCashierLogsCache.list || []);
    return;
  }

  listEl.innerHTML = '<div class="rounded-2xl bg-slate-50 border border-slate-100 px-4 py-3 text-[13px] text-slate-400 font-bold text-center">載入收銀紀錄中...</div>';
  try {
    const res = await window.fetchAPI('listStorePointCashierLogs', {
      userId: window.currentUserProfile?.userId || '',
      limit: 10
    }, true);
    if (!res || res.error) throw new Error(res?.error || '收銀紀錄讀取失敗');
    const data = res.data || res;
    if (data.needsSelection && Array.isArray(data.candidates)) {
      window.renderStorePointCustomer(null);
      window.renderStorePointCustomerCandidates(data.candidates);
      window.showToast?.('找到多筆客戶，請先選擇正確對象', false);
      return data;
    }
    const rows = Array.isArray(data.list) ? data.list : [];
    window.storePointCashierLogsCache = { list: rows, loadedAt: Date.now() };
    renderStorePointCashierLogs(rows);
  } catch (e) {
    listEl.innerHTML = `<div class="rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-[13px] text-red-500 font-bold text-center">${window.escapeHTML(e.message || '收銀紀錄讀取失敗')}</div>`;
  }
};

function renderStorePointCashierLogs(rows) {
  const listEl = document.getElementById('store-point-cashier-log-list');
  if (!listEl) return;
  if (!Array.isArray(rows) || !rows.length) {
    listEl.innerHTML = '<div class="rounded-2xl bg-slate-50 border border-slate-100 px-4 py-3 text-[13px] text-slate-400 font-bold text-center">目前沒有店家收銀紀錄</div>';
    return;
  }
  const formatTime = (value) => {
    if (typeof window.formatDisplayTime === 'function') return window.formatDisplayTime(value);
    return String(value || '').replace('T', ' ').slice(0, 16);
  };
  listEl.innerHTML = rows.map(row => {
    const directGift = row.mode === 'reward' && Number(row.amount) === 0 && Number(row.points) > 0;
    const directDebit = row.mode === 'redeem' && Number(row.amount) === 0 && Number(row.points) < 0;
    const mode = row.mode === 'reward' ? (directGift ? '贈送點數' : '消費贈點') : (directDebit ? '扣除點數' : '消費折抵');
    const positive = row.mode === 'reward';
    const pointText = (positive ? '+' : '-') + Number(Math.abs(row.points || row.changedPoints || 0)).toLocaleString('zh-TW') + ' 點';
    const customer = row.customerName || row.customerPhone || row.customerPointUserId || '客戶';
    const amount = Number(row.amount || 0).toLocaleString('zh-TW');
    const payable = Number(row.payableAmount || row.payable_amount || 0).toLocaleString('zh-TW');
    return `
      <div class="rounded-2xl bg-slate-50 border border-slate-100 px-4 py-3">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="text-[14px] font-black text-slate-900 truncate">${window.escapeHTML(customer)}</div>
            <div class="text-[12px] font-bold text-slate-500 mt-1">${window.escapeHTML(mode)}${directGift || directDebit ? '' : `｜消費 NT$${window.escapeHTML(amount)}${positive ? '' : `｜應收 NT$${window.escapeHTML(payable)}`}`}</div>
            <div class="text-[11px] font-bold text-slate-400 mt-1">${window.escapeHTML(formatTime(row.createdAt || row.created_at))}</div>
          </div>
          <div class="shrink-0 text-[15px] font-black ${positive ? 'text-[#06C755]' : 'text-blue-600'}">${window.escapeHTML(pointText)}</div>
        </div>
      </div>
    `;
  }).join('');
}

window.getStorePointMode = function() {
  if (window.isRewardOnlyPointCashier?.()) return 'reward';
  if (window.isRedeemOnlyPointCashier?.()) return 'redeem';
  return document.querySelector('input[name="store-point-mode"]:checked')?.value || 'redeem';
};

window.readPointUidFromParams = function(params) {
  const source = params || (typeof window.readActmasterInitialParams === 'function'
    ? window.readActmasterInitialParams()
    : new URLSearchParams(window.location.search || ''));
  const keys = ['pt_uid', 'wallet_uid', 'pointUserId', 'LINE_user_id', 'lineUserId', 'uid'];
  for (const key of keys) {
    const found = String(source.get(key) || '').trim();
    if (found) return found;
  }
  return '';
};

window.storePointUidBridge = function(userId, pointUid) {
  const localUserId = String(userId || '').trim();
  const uid = String(pointUid || '').trim();
  if (!localUserId || !uid) return '';
  try {
    localStorage.setItem('ACTMASTER_POINT_UID_' + localUserId, uid);
  } catch (e) {}
  return uid;
};

window.resolvePointUserIdForCurrentProfile = function(userId, params) {
  const localUserId = String(userId || window.currentUserProfile?.userId || '').trim();
  if (!localUserId) return '';
  let cached = '';
  try {
    cached = String(localStorage.getItem('ACTMASTER_POINT_UID_' + localUserId) || '').trim();
  } catch (e) {}
  const fromParams = window.readPointUidFromParams?.(params) || '';
  if (fromParams) return window.storePointUidBridge(localUserId, fromParams);
  return cached || localUserId;
};

window.classifyStorePointInput = function(value) {
  const raw=String(value||'').trim();
  if(!raw) return {kind:'empty'};
  if(!/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(raw)) return {kind:'customer',value:raw};
  try {
    const url=new URL(raw);
    if(url.protocol!=='https:'||url.username||url.password) return {kind:'invalid'};
    if(url.searchParams.has('shopQr')) {
      const token=url.searchParams.get('shopQr');
      const trusted=url.hostname==='liff.line.me'&&url.pathname==='/'+(window.DEFAULT_LIFF_ID||'1660923784-vViMTZ1y');
      return trusted&&/^[0-9a-f]{64}$/.test(token)?{kind:'memberProduct',value:token}:{kind:'invalid'};
    }
    const productId=url.searchParams.get('shopProduct');
    if(productId!==null) {
      const trusted=(url.hostname==='liff.line.me'&&url.pathname==='/'+(window.DEFAULT_LIFF_ID||'1660923784-vViMTZ1y'))
        ||(url.hostname==='fangwl591021.github.io'&&['/LINE-/','/LINE-/index.html'].includes(url.pathname));
      return trusted&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(productId)
        ? {kind:'product',value:productId} : {kind:'invalid'};
    }
    for(const key of ['pt_uid','wallet_uid','pointUserId','LINE_user_id','lineUserId','userId','uid','ref']) {
      const id=String(url.searchParams.get(key)||'').trim();
      if(/^[a-z0-9_+@.-]{1,100}$/i.test(id)) return {kind:'customer',value:id};
    }
  } catch {}
  return {kind:'invalid'};
};

window.extractPointCustomerId = function(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const classified=window.classifyStorePointInput(raw);
  if(classified.kind!=='customer') return '';
  if(classified.value!==raw) return classified.value;

  try {
    const url = new URL(raw, window.location.origin);
    const keys = ['pt_uid', 'wallet_uid', 'pointUserId', 'LINE_user_id', 'lineUserId', 'userId', 'uid', 'ref'];
    for (const key of keys) {
      const found = String(url.searchParams.get(key) || '').trim();
      if (found) return found;
    }
  } catch (e) {}

  const match = raw.match(/\bU[0-9a-fA-F]{20,64}\b/);
  return match ? match[0] : raw;
};

window.loadQrDecoder = function() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  if (window.__jsQrLoading) return window.__jsQrLoading;
  window.__jsQrLoading = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js';
    script.async = true;
    script.onload = () => resolve(window.jsQR);
    script.onerror = () => reject(new Error('QR 解碼器載入失敗'));
    document.head.appendChild(script);
  });
  return window.__jsQrLoading;
};

window.decodeStorePointQrFile = async function(file) {
  if (!file) return '';

  if ('BarcodeDetector' in window) {
    try {
      const detector = new BarcodeDetector({ formats: ['qr_code'] });
      const image = await createImageBitmap(file);
      const codes = await detector.detect(image);
      const raw = codes?.[0]?.rawValue || '';
      if (raw) return raw;
    } catch (e) {
      console.warn('[storePointQr] BarcodeDetector failed, fallback to jsQR:', e);
    }
  }

  const jsQR = await window.loadQrDecoder();
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const maxSize = 1400;
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: 'attemptBoth' });
  return code?.data || '';
};

window.fillStorePointCustomerFromQr = function(raw) {
  const customerId = String(raw||'').trim();
  const target = document.getElementById('store-point-customer');
  const rewardOnly = window.isRewardOnlyPointCashier?.();
  if (rewardOnly) {
    window.updateStorePointCashierPermissions?.();
    window.invalidateStorePointRewardScan();
    window.renderStorePointCustomer?.(null);
    if (!window.currentUserProfile?.userId || !/^U[0-9a-fA-F]{20,64}$/.test(customerId)) {
      if (target) target.value = '';
      window.showToast?.('請掃描會員錢包 QR；手機號碼請改用輸入查找，不能使用商品碼或手動帳號。', true);
      return '';
    }
  }
  if (target) {
    target.value = customerId;
    target.dispatchEvent(new Event('input', { bubbles: true }));
  }
  if (rewardOnly) storePointRewardScan = { owner: window.currentUserProfile.userId, walletQr: customerId, inputValue: customerId, customerUserId: '', rewardScanToken: '' };
  window.lookupStorePointCustomer?.();
  return customerId;
};

window.closeStorePointScanner = function() {
  window.__storePointScannerRevision=(window.__storePointScannerRevision||0)+1;
  window.__storePointScannerActive = false;
  if (window.__storePointScannerStream) {
    window.__storePointScannerStream.getTracks().forEach(track => track.stop());
    window.__storePointScannerStream = null;
  }
  const video = document.getElementById('store-point-scanner-video');
  if (video) video.srcObject = null;
  document.getElementById('store-point-scanner-modal')?.classList.add('hidden');
};

window.openStorePointScanner = async function() {
  const modal = document.getElementById('store-point-scanner-modal');
  const video = document.getElementById('store-point-scanner-video');
  const status = document.getElementById('store-point-scanner-status');
  const canvas = document.getElementById('store-point-scanner-canvas');
  if (!modal || !video || !canvas) return window.showToast?.('掃描器尚未載入', true);

  window.closeStorePointScanner();
  const revision=window.__storePointScannerRevision;
  const rewardOnly = window.isRewardOnlyPointCashier?.(), owner = window.currentUserProfile?.userId;
  const current = () => revision === window.__storePointScannerRevision && (!rewardOnly || (owner === window.currentUserProfile?.userId && window.isRewardOnlyPointCashier?.()));
  modal.classList.remove('hidden');
  if (status) status.textContent = '正在開啟相機...';

  try {
    const jsQR = await window.loadQrDecoder();
    if(!current())return;
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 1280 }
      },
      audio: false
    });
    if(!current()){stream.getTracks().forEach(track=>track.stop());return;}
    window.__storePointScannerStream = stream;
    window.__storePointScannerActive = true;
    video.srcObject = stream;
    await video.play();
    if(!current()){window.closeStorePointScanner();return;}
    if (status) status.textContent = rewardOnly ? '請將會員錢包 QR 放入框內，僅可消費贈點。' : '請將商品或客戶點數 QR 放入框內。';

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const scanFrame = () => {
      if (!window.__storePointScannerActive||!current()) { if (rewardOnly && !current()) window.closeStorePointScanner(); return; }
      if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth && video.videoHeight) {
        const size = Math.min(video.videoWidth, video.videoHeight);
        const sx = Math.max(0, Math.floor((video.videoWidth - size) / 2));
        const sy = Math.max(0, Math.floor((video.videoHeight - size) / 2));
        canvas.width = size;
        canvas.height = size;
        ctx.drawImage(video, sx, sy, size, size, 0, 0, size, size);
        const imageData = ctx.getImageData(0, 0, size, size);
        const code = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: 'attemptBoth' });
        if (code?.data) {
          window.fillStorePointCustomerFromQr(code.data);
          window.closeStorePointScanner();
          return;
        }
      }
      requestAnimationFrame(scanFrame);
    };
    requestAnimationFrame(scanFrame);
  } catch (e) {
    const msg = e?.name === 'NotAllowedError'
      ? '相機權限被拒絕，請允許相機或改用相簿辨識。'
      : (e.message || (rewardOnly ? '無法開啟掃描器，請改用相簿辨識會員錢包 QR。' : '無法開啟掃描器，請改用相簿辨識或貼上 UID。'));
    if(!current())return;
    window.__storePointScannerStream?.getTracks().forEach(track=>track.stop());
    window.__storePointScannerStream=null;
    window.__storePointScannerActive=false;
    if (status) status.textContent = msg;
    window.showToast?.(msg, true);
  }
};

window.updateStorePointPreview = function() {
  window.updateStorePointCashierPermissions?.();
  const preview = document.getElementById('store-point-preview');
  const amountInput = document.getElementById('store-point-amount');
  const deductWrap = document.getElementById('store-point-deduct-wrap');
  const deductInput = document.getElementById('store-point-deduct');
  if (!preview || !amountInput) return;

  const amount = Math.floor(Number(amountInput.value || 0));
  const mode = window.getStorePointMode();
  const canAutoBindReward = !!(window.storePointCustomer && window.storePointCustomer.canAutoBindPointAccount && mode === 'reward');
  if (window.storePointCustomer && window.storePointCustomer.canAdjust === false) {
    if (window.storePointCustomer.canAutoBindPointAccount && mode === 'reward') {
      preview.className = 'rounded-2xl bg-amber-50 border border-amber-200 p-4 text-[14px] text-amber-800 font-bold leading-relaxed';
      preview.textContent = '\u6bcd\u7ad9\u5c1a\u672a\u627e\u5230\u9019\u500b\u9ede\u6578\u6703\u54e1\uff0c\u8acb\u5148\u6383\u63cf\u5ba2\u6236\u9ede\u6578 QR \u6216\u5b8c\u6210\u9ede\u6578\u901a\u7d81\u5b9a\u3002';
      if (deductWrap) deductWrap.classList.add('hidden');
      return;
    }
    return window.showToast?.(window.storePointCustomer.message || '此客戶尚未綁定點數會員，不能直接扣點', true);
  }
  if (deductWrap) deductWrap.classList.toggle('hidden', mode === 'reward');
  if (!amount || amount <= 0) {
    preview.className = 'rounded-2xl bg-blue-50 border border-blue-100 p-4 text-[14px] text-slate-700 font-bold leading-relaxed';
    preview.textContent = '請先輸入消費金額。';
    return;
  }

  if (mode === 'reward') {
    preview.className = 'rounded-2xl bg-emerald-50 border border-emerald-100 p-4 text-[14px] text-slate-700 font-bold leading-relaxed';
    preview.innerHTML = `消費金額 NT$${amount.toLocaleString('zh-TW')}，將贈送客戶 <b class="text-[#06C755]">${amount.toLocaleString('zh-TW')} 點</b>；店家免費操作。`;
    return;
  }

  const requestedDeduct = Math.max(0, Math.floor(Number(deductInput?.value || 0)));
  const customerBalance = Number(window.storePointCustomer?.balance || 0);
  const actualDeduct = requestedDeduct;
  const payable = amount - actualDeduct;
  preview.className = 'rounded-2xl bg-blue-50 border border-blue-100 p-4 text-[14px] text-slate-700 font-bold leading-relaxed';
  preview.innerHTML = actualDeduct > 0
    ? `本次折抵 <b class="text-blue-600">${actualDeduct.toLocaleString('zh-TW')} 點</b>${customerBalance ? `，目前可用 ${customerBalance.toLocaleString('zh-TW')} 點` : ''}，預估應收 NT$${Math.max(0, payable).toLocaleString('zh-TW')}，店家免費操作。`
    : `請手動輸入本次要折抵的點數${customerBalance ? `，目前可用 ${customerBalance.toLocaleString('zh-TW')} 點` : ''}。店家免費操作。`;
};

window.renderStorePointCustomerCandidates = function(candidates) {
  const listEl = document.getElementById('store-point-customer-candidates');
  if (!listEl) return;
  const rows = Array.isArray(candidates) ? candidates : [];
  window.storePointCustomerCandidates = rows;
  if (!rows.length) {
    listEl.classList.add('hidden');
    listEl.innerHTML = '';
    return;
  }
  listEl.classList.remove('hidden');
  listEl.innerHTML = rows.map((item, index) => {
    const name = item.name || '未命名';
    const meta = [item.phone, item.industry, item.needsBinding ? '尚未綁定點數會員' : '可查點數'].filter(Boolean).join(' / ');
    const disabled = item.needsBinding || !item.customerPointUserId;
    return `
      <button type="button" onclick="window.selectStorePointCustomerCandidate(${index})" class="w-full rounded-2xl border ${disabled ? 'border-amber-200 bg-amber-50' : 'border-slate-100 bg-white'} px-4 py-3 text-left active:scale-[0.99] transition-transform">
        <div class="flex items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="text-[14px] font-black text-slate-900 truncate">${window.escapeHTML ? window.escapeHTML(name) : name}</div>
            <div class="text-[12px] font-bold ${disabled ? 'text-amber-700' : 'text-slate-500'} mt-1 truncate">${window.escapeHTML ? window.escapeHTML(meta || '-') : (meta || '-')}</div>
          </div>
          <span class="material-symbols-outlined text-[20px] ${disabled ? 'text-amber-500' : 'text-blue-500'}">${disabled ? 'info' : 'chevron_right'}</span>
        </div>
      </button>
    `;
  }).join('');
};

window.selectStorePointCustomerCandidate = async function(index) {
  if (window.isRewardOnlyPointCashier?.()) return window.showToast?.('贈點用戶請掃描會員錢包 QR。', true);
  const item = Array.isArray(window.storePointCustomerCandidates) ? window.storePointCustomerCandidates[index] : null;
  if (!item) return;
  if (item.needsBinding || !item.customerPointUserId) {
    window.renderStorePointCustomer({
      ...item,
      customerUserId: '',
      customerPointUserId: '',
      balance: null,
      canAdjust: false,
      message: '此候選尚未綁定點數會員，請請客戶先用 LINE 授權或掃客戶點數 QR。'
    });
    window.showToast?.('此候選尚未綁定點數會員，不能直接扣點', true);
    return;
  }
  const input = document.getElementById('store-point-customer');
  if (input) input.value = item.customerPointUserId;
  window.renderStorePointCustomerCandidates([]);
  await window.lookupStorePointCustomer();
};

window.renderStorePointCustomer = function(customer) {
  const card = document.getElementById('store-point-customer-card');
  const avatar = document.getElementById('store-point-customer-avatar');
  const name = document.getElementById('store-point-customer-name');
  const meta = document.getElementById('store-point-customer-meta');
  const balance = document.getElementById('store-point-customer-balance');
  const bindHint = document.getElementById('store-point-bind-hint');
  if (!card) return;
  if (!customer) {
    window.storePointCustomer = null;
    card.classList.add('hidden');
    if (bindHint) {
      bindHint.classList.add('hidden');
      bindHint.textContent = '';
    }
    window.renderStorePointCustomerCandidates?.([]);
    return;
  }
  window.storePointCustomer = customer;
  if (avatar) {
    avatar.src = customer.avatarUrl || customer.card?.imageUrl || 'https://ui-avatars.com/api/?name=' + encodeURIComponent(customer.name || 'U') + '&background=E2E8F0&color=334155';
  }
  if (name) name.textContent = customer.name || '未命名用戶';
  if (meta) {
    const metaParts = [customer.phone, customer.industry].filter(Boolean);
    meta.textContent = customer.needsBinding
      ? (metaParts.length ? metaParts.join(' / ') + ' / 尚未綁定點數會員' : '尚未綁定點數會員')
      : (metaParts.length ? metaParts.join(' / ') : (customer.customerPointUserId || '-'));
  }
  if (balance) {
    const hasBalance = customer.balance !== null && customer.balance !== undefined && Number.isFinite(Number(customer.balance));
    balance.textContent = customer.needsBinding
      ? '尚未綁定'
      : (hasBalance ? Number(customer.balance).toLocaleString('zh-TW') + ' 點' : '無法讀取');
  }
  if (bindHint) {
    bindHint.className = 'hidden rounded-2xl border px-4 py-3 text-[13px] font-black leading-relaxed';
    if (customer.needsBinding && customer.canAutoBindPointAccount) {
      bindHint.className = 'rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-black leading-relaxed text-amber-800';
      bindHint.textContent = '\u5df2\u627e\u5230\u672c\u5730\u5ba2\u6236\uff0c\u4f46\u6bcd\u7ad9\u5c1a\u672a\u627e\u5230\u9ede\u6578\u6703\u54e1\u3002\u8acb\u6383\u63cf\u5ba2\u6236\u9ede\u6578 QR \u6216\u8acb\u5ba2\u6236\u5148\u5b8c\u6210\u9ede\u6578\u901a\u7d81\u5b9a\u3002';
    } else if (customer.localPointOnly) {
      bindHint.className = 'rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-[13px] font-black leading-relaxed text-blue-800';
      bindHint.innerHTML = '\u6bcd\u7ad9\u9322\u5305\u66ab\u6642\u4e0d\u53ef\u7528\uff0c\u672c\u6b21\u4f7f\u7528\u672c\u5730\u9ede\u6578\u9322\u5305\u8655\u7406\u3002' +
        (customer.motherRegistrationUrl ? '<a class="mt-2 inline-flex rounded-xl bg-white px-3 py-2 text-blue-700 shadow-sm" href="' + encodeURI(customer.motherRegistrationUrl) + '" target="_blank" rel="noopener">開啟母站註冊</a>' : '');
    } else if (customer.balanceSource === 'mother+local') {
      bindHint.className = 'rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] font-black leading-relaxed text-emerald-800';
      bindHint.textContent = '母站可操作 ' + Number(customer.motherBalance || 0).toLocaleString('zh-TW') + ' 點；本系統待同步 ' + Number(customer.localBalance || 0).toLocaleString('zh-TW') + ' 點；合計 ' + Number(customer.totalBalance || customer.balance || 0).toLocaleString('zh-TW') + ' 點。';
    } else if (customer.localWalletRepaired) {
      bindHint.className = 'rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] font-black leading-relaxed text-emerald-800';
      bindHint.textContent = '會員帳號已確認；點數異動以送出後的入帳結果為準。';
    } else {
      bindHint.classList.add('hidden');
      bindHint.textContent = '';
    }
  }
  card.classList.remove('hidden');
  window.updateStorePointPreview?.();
};

window.prepareStorePointCashierSession = async function(customer) {
  if (window.isRewardOnlyPointCashier?.()) return null;
  if (!customer || customer.needsBinding || !/^U[0-9a-fA-F]{20,64}$/.test(customer.customerPointUserId || '')) return null;
  const activeCustomerId = customer.customerPointUserId;
  try {
    const res = await window.fetchAPI('prepareStorePointCashierSession', { customerUserId: activeCustomerId }, true);
    if (!res || res.error) {
      if (window.storePointCustomer && window.storePointCustomer.customerPointUserId === activeCustomerId) {
        window.storePointCustomer.cashierPreparing = false;
      }
      return null;
    }
    const data = res.data || res;
    if (!window.storePointCustomer || window.storePointCustomer.customerPointUserId !== activeCustomerId) return data;
    window.storePointCustomer = {
      ...window.storePointCustomer,
      cashierSessionId: data.cashierSessionId || '',
      cashierPreparedAt: data.cashierPreparedAt || '',
      cashierReady: data.cashierReady === true,
      cashierPreparing: false,
      actorCanOperate: data.actorCanOperate
    };
    return data;
  } catch (e) {
    if (window.storePointCustomer && window.storePointCustomer.customerPointUserId === activeCustomerId) {
      window.storePointCustomer.cashierPreparing = false;
    }
    return null;
  }
};

window.lookupStorePointCustomer = async function() {
  if (!window.canUseStorePointCashier()) return null;
  const input = document.getElementById('store-point-customer');
  const ticket=window.__storePointLookupRevision=(window.__storePointLookupRevision||0)+1;
  const raw=String(input?.value||'').trim();
  const rewardOnly = window.isRewardOnlyPointCashier?.();
  const rewardPhone = rewardOnly ? window.normalizeStorePointRewardPhone(raw) : '';
  if (rewardOnly && rewardPhone && window.currentUserProfile?.userId) {
    input.value = rewardPhone;
    storePointRewardScan = { owner: window.currentUserProfile.userId, customerPhone: rewardPhone, inputValue: rewardPhone, customerUserId: '', rewardScanToken: '' };
  }
  const rewardScan = rewardOnly ? storePointRewardScan : null;
  const validRewardScan = () => !!rewardScan && storePointRewardScan === rewardScan
    && rewardScan.owner === window.currentUserProfile?.userId
    && window.isRewardOnlyPointCashier?.() && rewardScan.inputValue === String(input?.value || '').trim();
  const classified=window.classifyStorePointInput(raw);
  window.storePointCustomer=null;
  window.renderStorePointCustomer(null);
  if (rewardOnly && (!validRewardScan() || !(rewardScan.customerPhone === rewardPhone && /^09\d{8}$/.test(rewardPhone) || /^U[0-9a-fA-F]{20,64}$/.test(rewardScan.walletQr)))) {
    window.invalidateStorePointRewardScan();
    window.showToast?.('請掃描會員錢包 QR 或輸入有效手機號碼，不支援商品碼或手動帳號。', true);
    return null;
  }
  if(classified.kind==='product'||classified.kind==='memberProduct') {
    if(input) input.value='';
    window.closeStorePointScanner?.();
    try { if(classified.kind==='memberProduct') await window.openStoreShop('',classified.value); else await window.openStoreShop(classified.value); }
    catch(e) { window.showToast?.('商品入口開啟失敗，請重新掃碼：'+(e.message||e),true); }
    return null;
  }
  if(classified.kind==='invalid') {
    window.showToast?.('這不是可辨識的商品或客戶點數 QR，請確認後重新掃描。',true);
    return null;
  }
  const customerUserId = window.extractPointCustomerId(input?.value || '');
  if (!customerUserId) {
    window.renderStorePointCustomer(null);
    return null;
  }
  if (input && input.value !== customerUserId) input.value = customerUserId;
  try {
    const res = await window.fetchAPI('getStorePointCustomer', { customerUserId, ...(rewardOnly ? (rewardPhone ? { customerPhone: rewardPhone } : { walletQr: rewardScan.walletQr }) : {}) }, true);
    if(ticket!==window.__storePointLookupRevision||window.extractPointCustomerId(input?.value||'')!==customerUserId) return null;
    if (rewardOnly && !validRewardScan()) return null;
    if (!res || res.error) throw new Error(res?.error || '查無客戶資料');
    const data = res.data || res;
    if (rewardOnly && (!data.rewardScanToken || !data.customerPointUserId || data.needsSelection || data.needsBinding || !Number.isFinite(data.rewardScanExpiresAt) || data.rewardScanExpiresAt <= Date.now())) {
      throw new Error(data.needsSelection ? '此手機號碼對應多位會員，請改掃會員錢包 QR。' : data.needsBinding ? '此會員尚未綁定點數帳戶，請先完成綁定。' : '會員身分尚未確認或確認已逾時，請重新掃描 QR 或查找手機號碼。');
    }
    if (data.needsSelection && Array.isArray(data.candidates)) {
      window.renderStorePointCustomer(null);
      window.renderStorePointCustomerCandidates(data.candidates);
      window.showToast?.('找到多筆客戶，請先選擇正確對象', false);
      return data;
    }
    if (!data.needsBinding && !/^U[0-9a-fA-F]{20,64}$/.test(data.customerPointUserId || '')) {
      throw new Error('查無已綁定的會員，請客戶登入平台並確認會員手機，或改掃會員錢包 QR');
    }
    if (input && !rewardPhone && data.customerPointUserId && !data.needsBinding && input.value !== data.customerPointUserId) {
      input.value = data.customerPointUserId;
    }
    if (rewardOnly) {
      rewardScan.inputValue = String(input?.value || '').trim();
      rewardScan.customerUserId = data.customerPointUserId;
      rewardScan.rewardScanToken = data.rewardScanToken;
      rewardScan.rewardScanExpiresAt = data.rewardScanExpiresAt;
    }
    window.renderStorePointCustomer(data);
    if (data.needsBinding) window.showToast?.(data.message || '找到名片，但尚未綁定點數會員', true);
    return data;
  } catch (e) {
    if(ticket!==window.__storePointLookupRevision) return null;
    window.renderStorePointCustomer(null);
    window.showToast?.('客戶資料查詢失敗：' + (e.message || e), true);
    return null;
  }
};

window.resetStorePointCashier = function() {
  window.invalidateStorePointRewardScan?.();
  const body = document.getElementById('store-point-cashier-body');
  const icon = document.getElementById('store-point-cashier-icon');
  const customerInput = document.getElementById('store-point-customer');
  const amountInput = document.getElementById('store-point-amount');
  const deductInput = document.getElementById('store-point-deduct');
  const preview = document.getElementById('store-point-preview');
  if (body) body.classList.add('hidden');
  if (icon) icon.textContent = 'expand_more';
  if (customerInput) customerInput.value = '';
  if (amountInput) amountInput.value = '';
  if (deductInput) deductInput.value = '';
  window.updateStorePointCashierPermissions?.();
  window.renderStorePointCustomer(null);
  if (preview) {
    preview.className = 'rounded-2xl bg-blue-50 border border-blue-100 p-4 text-[14px] text-slate-700 font-bold leading-relaxed';
    preview.textContent = '請先輸入消費金額。';
  }
};

window.scanStorePointQr = async function(input) {
  const file = input?.files?.[0];
  if (!file) return;
  const revision=window.__storePointScannerRevision||0,owner=window.currentUserProfile?.userId;
  const rewardOnly = window.isRewardOnlyPointCashier?.();
  const current=()=>revision===(window.__storePointScannerRevision||0)&&owner===window.currentUserProfile?.userId&&(!rewardOnly||window.isRewardOnlyPointCashier?.());
  try {
    const raw = await window.decodeStorePointQrFile(file);
    if(!current())return;
    if (!raw) throw new Error('沒有讀到 QR 內容');
    window.fillStorePointCustomerFromQr(raw);
    window.closeStorePointScanner?.();
  } catch (e) {
    if(!current())return;
    window.showToast?.((e.message || 'QR 讀取失敗') + (rewardOnly ? '，請重新掃描會員錢包 QR。' : '，可改用貼上客戶 UID。'), true);
  } finally {
    if (input?.files?.[0]===file) input.value = '';
  }
};

window.submitStorePointCashier = async function(btn) {
  if (!window.canUseStorePointCashier()) {
    return window.showToast?.('目前帳號沒有會員收銀機操作權限', true);
  }
  const customerInput = document.getElementById('store-point-customer');
  const amountInput = document.getElementById('store-point-amount');
  const deductInput = document.getElementById('store-point-deduct');
  const preview = document.getElementById('store-point-preview');
  const customerUserId = window.storePointCustomer?.customerPointUserId
    || window.storePointCustomer?.bindCustomerUserId
    || window.extractPointCustomerId(customerInput?.value || '');
  const amount = Math.floor(Number(amountInput?.value || 0));
  const rewardOnly = window.isRewardOnlyPointCashier?.();
  const deductPoints = rewardOnly ? 0 : Math.floor(Number(deductInput?.value || 0));
  const mode = window.getStorePointMode();
  const canAutoBindReward = !!(window.storePointCustomer && window.storePointCustomer.canAutoBindPointAccount && mode === 'reward');

  if (rewardOnly && (mode !== 'reward' || !storePointRewardScan
    || storePointRewardScan.owner !== window.currentUserProfile?.userId
    || storePointRewardScan.inputValue !== String(customerInput?.value || '').trim()
    || storePointRewardScan.customerUserId !== customerUserId
    || !storePointRewardScan.rewardScanToken
    || !Number.isFinite(storePointRewardScan.rewardScanExpiresAt)
    || storePointRewardScan.rewardScanExpiresAt <= Date.now()
    || storePointRewardScan.rewardScanToken !== window.storePointCustomer?.rewardScanToken)) {
    window.invalidateStorePointRewardScan();
    window.renderStorePointCustomer?.(null);
    return window.showToast?.('請重新掃描會員錢包 QR 或查找手機號碼確認顧客，贈點用戶不能扣點。', true);
  }

  if (!customerUserId) return window.showToast?.('請先掃描或輸入客戶帳號', true);
  if (!/^U[0-9a-fA-F]{20,64}$/.test(customerUserId)) {
    return window.showToast?.('查無已綁定的會員，請客戶登入平台並確認會員手機，或改掃會員錢包 QR', true);
  }
  if (!amount || amount <= 0) return window.showToast?.('請輸入正確消費金額', true);

  if (mode !== 'reward' && (!deductPoints || deductPoints <= 0)) return window.showToast?.('請輸入本次折抵點數。', true);

  if (window.storePointCustomer && window.storePointCustomer.canAdjust === false && !canAutoBindReward) {
    return window.showToast?.(window.storePointCustomer.message || '此客戶尚未綁定點數會員，不能直接扣點', true);
  }

  const oldText = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = '處理中...';
    btn.classList.add('opacity-70');
  }

  try {
    const res = await window.submitSafeCashier({
      customerUserId,
      amount,
      deductPoints,
      mode,
      cashierSessionId: window.storePointCustomer?.cashierSessionId || '',
      ...(rewardOnly ? { rewardScanToken: storePointRewardScan.rewardScanToken } : {}),
      autoBindPointAccount: canAutoBindReward
    });
    if (!res || res.error) throw new Error(res?.error || '點數處理失敗');
    const data = res.data || res;
    if (data.localPointOnly || (data.customerPointSource && data.customerPointSource !== 'mother')) {
      throw new Error('本次未確認母站入帳，請稍後重試。');
    }
    const changed = Number(data.changedPoints || Math.abs(data.points || 0)).toLocaleString('zh-TW');
    const payable = Number(data.payableAmount || 0).toLocaleString('zh-TW');
    const message = data.mode === 'reward'
      ? `已完成消費贈點：${changed} 點，母站已入帳`
      : `已完成折抵：${changed} 點，應收 NT$${payable}，母站已入帳`;
    if (preview) {
      preview.className = 'rounded-2xl bg-emerald-50 border border-emerald-100 p-4 text-[14px] text-slate-700 font-bold leading-relaxed';
      preview.textContent = message;
    }
    window.showToast?.(message, false);
    window.pointWalletData = null;
    window.storePointCashierLogsCache = null;
    Promise.resolve(window.refreshPointBalanceBadge?.()).catch(() => null);
    Promise.resolve(window.loadStorePointCashierLogs?.(true)).catch(() => null);
    window.resetStorePointCashier?.();
  } catch (e) {
    const msg = e.message || e || '點數處理失敗';
    if (preview) {
      preview.className = 'rounded-2xl bg-red-50 border border-red-100 p-4 text-[14px] text-red-600 font-bold leading-relaxed';
      preview.textContent = msg;
    }
    window.showToast?.('點數處理失敗：' + msg, true);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = oldText || '確認送出';
      btn.classList.remove('opacity-70');
    }
  }
};

window.claimDailyPointCheckin = async function(btn) {
  if (!window.currentUserProfile?.userId || typeof window.fetchAPI !== 'function') {
    return window.showToast?.('請先登入後再簽到', true);
  }
  const statusEl = document.getElementById('daily-checkin-status');
  const oldHtml = btn ? btn.innerHTML : '';
  let keepDisabled = false;
  if (btn) {
    btn.disabled = true;
    const label = btn.querySelector?.('.home-quick-label');
    if (label) label.textContent = '\u8655\u7406\u4e2d';
    else btn.textContent = '\u8655\u7406\u4e2d';
    btn.classList.add('opacity-70');
  }
  try {
    const userId = window.currentUserProfile.userId;
    let pointUserId = '';
    try {
      const params = typeof window.readActmasterInitialParams === 'function'
        ? window.readActmasterInitialParams()
        : new URLSearchParams(window.location.search || '');
      pointUserId = window.resolvePointUserIdForCurrentProfile?.(userId, params) || userId;
    } catch (e) {
      pointUserId = userId;
    }
    const res = await window.fetchAPI('dailyPointCheckin', { userId, pointUserId, pt_uid: pointUserId }, true);
    if (!res || res.success === false || res.error) {
      throw new Error(res?.error || '每日簽到失敗');
    }
    const data = res && (res.data || res);
    const awardedPoints = Number(data?.points || data?.awardedPoints || data?.changedPoints || 10);
    const message = data?.alreadyChecked
      ? '今天已領取過簽到購物金'
      : `簽到成功，已獲得 ${Number.isFinite(awardedPoints) ? awardedPoints : 10} 購物金`;
    keepDisabled = false;
    if (statusEl) statusEl.textContent = data?.alreadyChecked ? '今天已領取過簽到購物金。' : message;
    if (typeof window.showPointAwardCelebration === 'function' && data?.awarded) window.showPointAwardCelebration(Number.isFinite(awardedPoints) ? awardedPoints : 10, 'daily-checkin');
    else window.showToast?.(message, false);
    window.pointWalletData = null;
    if (data?.balance !== undefined) {
      window.pointWalletData = {
        balance: Number(data.balance || 0),
        list: [],
        loadedAt: Date.now()
      };
    }
    if (data?.awarded) await new Promise(resolve => setTimeout(resolve, 1000));
    await window.loadPointsWallet(true);
    await window.refreshPointBalanceBadge?.();
  } catch (e) {
    const msg = e.message || e || '每日簽到失敗';
    if (statusEl) statusEl.textContent = String(msg);
    window.showToast?.('每日簽到失敗：' + msg, true);
  } finally {
    if (btn) {
      btn.disabled = false;
      if (oldHtml) btn.innerHTML = oldHtml;
      else btn.textContent = '\u7c3d\u5230\u8d08\u9ede';
      btn.classList.remove('opacity-70');
    }
  }
};

window.renderCardCoolReviewPage = async function(jobId, cardId = '', panel) {
  const app = panel?.container || document.getElementById('app') || document.body;
  const isCurrent = panel?.isCurrent || (() => true);
  const closeReview = panel?.close || (() => window.closeActmasterLiffOrHome?.(80));
  const returnLabel = panel ? '返回名片詳細資料' : '返回聊天室';
  if (!panel) {
    document.getElementById('loading-screen')?.classList.add('hidden');
    document.body.classList.remove('home-page');
  }

  const fieldDefs = [
    ['name', '姓名'],
    ['englishName', '英文姓名'],
    ['companyName', '公司名稱'],
    ['title', '職稱'],
    ['department', '部門'],
    ['mobile', '手機'],
    ['officePhone', '公司電話'],
    ['email', 'Email'],
    ['website', '網站'],
    ['address', '地址'],
    ['tags', '標籤']
  ];

  const renderShell = (inner) => {
    app.innerHTML = `
      <main class="${panel ? '' : 'min-h-screen'} bg-[#f8fafc] px-4 py-5 overflow-y-auto">
        <section class="max-w-md mx-auto bg-white border border-slate-200 rounded-3xl shadow-sm overflow-hidden">
          <div class="px-5 py-4 border-b border-slate-100">
            <div class="text-[12px] font-black text-blue-600 mb-1">收藏名片 OCR</div>
            <h1 class="text-[22px] font-black text-slate-900">核對名片資料</h1>
            <p class="text-[13px] font-bold text-slate-500 mt-1">請確認掃描結果，必要時修改後再儲存或發送到聊天室測試。</p>
          </div>
          <div id="cardcool-review-body" class="p-5">${inner}</div>
        </section>
      </main>
    `;
  };

  renderShell('<div class="py-12 text-center"><span class="material-symbols-outlined animate-spin text-4xl text-blue-600">autorenew</span><div class="mt-3 text-sm font-black text-slate-500">讀取名片資料...</div></div>');

  try {
    const draft = await window.fetchAPI('getCardCoolDraft', { jobId: String(jobId || ''), cardId: String(cardId || '') }, true);
    if (!isCurrent()) return;
    if (!draft || draft.success === false || draft.error) throw Error(draft?.error || '讀取失敗');
    const card = draft.card || {};
    const scannerName = draft.scanner && (draft.scanner.name || draft.scanner.userId) ? (draft.scanner.name || draft.scanner.userId) : '';
    const inputHtml = fieldDefs.map(([key, label]) => `
      <label class="block mb-4">
        <span class="block text-[12px] font-black text-slate-500 mb-1">${label}</span>
        <input data-cardcool-field="${key}" class="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-[15px] font-bold text-slate-900 outline-none focus:border-blue-500 focus:bg-white" value="${window.escapeHTML ? window.escapeHTML(card[key] || '') : String(card[key] || '')}">
      </label>
    `).join('');
    renderShell(`
      ${scannerName ? `<div class="mb-4 rounded-2xl border border-blue-100 bg-blue-50 px-4 py-3 text-[13px] font-black text-blue-700">掃描者：${window.escapeHTML ? window.escapeHTML(scannerName) : scannerName}</div>` : ''}
      ${inputHtml}
      <label class="block mb-5">
        <span class="block text-[12px] font-black text-slate-500 mb-1">名片說明</span>
        <textarea data-cardcool-field="services" rows="8" class="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-[15px] font-bold leading-7 text-slate-900 outline-none focus:border-blue-500 focus:bg-white">${window.escapeHTML ? window.escapeHTML(card.services || '') : String(card.services || '')}</textarea>
      </label>
      <button id="btn-cardcool-confirm" class="w-full rounded-2xl bg-blue-600 py-4 text-white text-[16px] font-black shadow-lg shadow-blue-600/20 active:scale-[0.99]">儲存並發送到聊天室</button>
      <button id="btn-cardcool-save-only" class="mt-3 w-full rounded-2xl bg-slate-900 py-4 text-white text-[16px] font-black active:scale-[0.99]">只儲存修改</button>
      <button id="btn-cardcool-close" class="mt-3 w-full rounded-2xl bg-slate-100 py-3 text-slate-600 text-[14px] font-black active:scale-[0.99]">${returnLabel}</button>
    `);

    const closeBtn = app.querySelector('#btn-cardcool-close');
    if (closeBtn) closeBtn.onclick = closeReview;
    let saving = false;
    const saveDraft = async (pushToChat, confirmBtn) => {
      if (saving || !isCurrent()) return;
      saving = true;
      const oldText = confirmBtn ? confirmBtn.textContent : '';
      if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.textContent = pushToChat ? '儲存並發送中...' : '儲存中...';
      }
      try {
        const reviewed = {};
        app.querySelectorAll('[data-cardcool-field]').forEach(el => {
          reviewed[el.getAttribute('data-cardcool-field')] = el.value || '';
        });
        const result = await window.fetchAPI('confirmCardCoolDraft', {
          jobId: String(jobId || ''),
          cardId: String(cardId || ''),
          card: reviewed,
          pushToChat
        }, true);
        if (!result || result.success === false || result.error) throw Error(result?.error || '名片儲存失敗');
        void panel?.onSaved?.();
        if (!isCurrent()) return;
        renderShell(`
          <div class="py-10 text-center">
            <div class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
              <span class="material-symbols-outlined text-3xl">check_circle</span>
            </div>
            <h2 class="text-xl font-black text-slate-900">名片已儲存</h2>
            <p class="mt-2 text-sm font-bold text-slate-500">${pushToChat ? '已推送到 LINE 聊天室。' : '修改已保存，未推送聊天室。'}</p>
            <button id="btn-cardcool-done-close" class="mt-6 w-full rounded-2xl bg-blue-600 py-4 text-white text-[16px] font-black">${returnLabel}</button>
          </div>
        `);
        const doneClose = app.querySelector('#btn-cardcool-done-close');
        if (doneClose) doneClose.onclick = closeReview;
        if (pushToChat && !panel) window.closeActmasterLiffOrHome?.(1600);
      } catch (e) {
        if (!isCurrent()) return;
        if (confirmBtn) {
          confirmBtn.disabled = false;
          confirmBtn.textContent = oldText || (pushToChat ? '儲存並發送到聊天室' : '只儲存修改');
        }
        window.showToast?.(e.message || '名片儲存失敗', true);
      } finally {
        saving = false;
      }
    };
    const confirmBtn = app.querySelector('#btn-cardcool-confirm');
    const saveOnlyBtn = app.querySelector('#btn-cardcool-save-only');
    if (confirmBtn) confirmBtn.onclick = () => saveDraft(true, confirmBtn);
    if (saveOnlyBtn) saveOnlyBtn.onclick = () => saveDraft(false, saveOnlyBtn);
  } catch (e) {
    if (!isCurrent()) return;
    renderShell(`<div class="rounded-2xl bg-red-50 border border-red-100 px-4 py-5 text-center text-sm font-black text-red-600">${window.escapeHTML ? window.escapeHTML(e.message || '讀取失敗') : '讀取失敗'}</div>`);
  }
};

window.acceptStoreInviteLogin = async function({ shopId, referrerId, actorUserId, accessToken }) {
  const sameActor = () => window.currentUserProfile?.userId === actorUserId &&
    typeof liff !== 'undefined' && liff.isLoggedIn?.() && liff.getAccessToken?.() === accessToken;
  if (!accessToken || !sameActor()) throw new Error('LINE 登入狀態已變更');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(String(Config.WORKER_URL || '').replace(/\/+$/, '') + '/v1/store-shop/invite/accept', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken },
      credentials: 'omit', cache: 'no-store', signal: controller.signal,
      body: JSON.stringify({ shopId, referrerId })
    });
    const result = await response.json().catch(() => null);
    if (!sameActor()) throw new Error('LINE 登入狀態已變更');
    const binding = result?.binding;
    const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
    const validInfo = result?.isRegistered === true && isObject(result.info) &&
      typeof (result.info.userId || result.info.lineId) === 'string' && !!(result.info.userId || result.info.lineId);
    const validMembership = validInfo || (result?.isRegistered === false && result.info === null && binding?.status === 'self');
    const validBinding = isObject(binding) && ['bound', 'existing', 'self'].includes(binding.status) &&
      typeof binding.referrerId === 'string' && typeof binding.networkId === 'string' &&
      (binding.status !== 'bound' || (!!binding.referrerId && !!binding.networkId)) &&
      (binding.status !== 'existing' || (validInfo && !!binding.networkId));
    const consistentInfo = !validInfo || (result.info.referrerId === binding?.referrerId && result.info.networkId === binding?.networkId);
    if (!response.ok || result?.success !== true || result.error || result.shopId !== shopId ||
        result.actorUserId !== actorUserId || !validBinding || !validMembership || !consistentInfo) {
      throw new Error('店家邀請歸屬尚未確認');
    }
    return result;
  } finally {
    clearTimeout(timeout);
  }
};

window.applyUnregisteredHomeSession = function(options = {}) {
  const profile = window.currentUserProfile || {};
  const userId = String(profile.userId || options.userId || '').trim();
  if (!userId) return false;

  const info = {
    userId,
    lineId: userId,
    name: profile.displayName || options.name || '',
    pictureUrl: profile.pictureUrl || '',
    role: 'user',
    networkId: options.networkId || options.referrerId || 'admin',
    referrerId: options.referrerId || '',
    points: Number(options.points || 0),
    isRegistered: false,
    needsMyCardSetup: true
  };

  window.applyRegisteredUserSession(info, { skipHome: !!options.skipHome });
  try {
    window.currentUser.needsMyCardSetup = true;
  } catch (e) {}
  // Store invitations may browse without registration or loading networking/card data.
  if (options.skipHome) return true;
  window.goPage('home', true);
  setTimeout(() => {
    if (typeof window.updateMyCardReminder === 'function') window.updateMyCardReminder();
    if (typeof window.loadHomeData === 'function') window.loadHomeData();
  }, 40);
  return true;
};

// A personal invite is recorded before the optional OA friendship prompt.
// This request never grants points.
window.recordFriendReferralBeforeGate = async function(params, context = {}) {
  const challenge = String(params?.get('friend_referral_challenge') || '').trim();
  if (!challenge || context.isFeatureRoute) return { status: 'skip' };
  if (challenge.length > 4096) return { status: 'ineligible' };
  let token = '';
  const actor = String(window.currentUserProfile?.userId || '');
  try {
    if (!window.liff?.isLoggedIn?.()) return { status: 'unavailable' };
    token = String(window.liff.getAccessToken?.() || '');
  } catch (_) { return { status: 'unavailable' }; }
  if (!token || !actor || !window.Config?.WORKER_URL) return { status: 'unavailable' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(String(window.Config.WORKER_URL).replace(/\/+$/, '') + '/v1/friend-referral/reserve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, challenge }),
      signal: controller.signal
    });
    if (!response.ok) return { status: 'unavailable' };
    const result = await response.json();
    if (!window.liff?.isLoggedIn?.() || window.liff.getAccessToken?.() !== token || window.currentUserProfile?.userId !== actor) return { status: 'unavailable' };
    if (result?.success === true && result?.reserved === true && /^U[0-9a-f]{32}$/i.test(String(result.referrerId || '')) &&
        typeof result.networkId === 'string' && result.networkId && result.networkId.length <= 128) {
      return { status: 'recorded', referrerId: result.referrerId, networkId: result.networkId };
    }
    return { status: 'ineligible', reason: String(result?.reason || '') };
  } catch (_) {
    return { status: 'unavailable' };
  } finally {
    clearTimeout(timer);
  }
};

window.ensureFriendReferralBeforeGate = async function(params, context = {}) {
  const ref = String(params?.get('ref') || '').trim();
  const challenge = String(params?.get('friend_referral_challenge') || '').trim();
  if (context.isFeatureRoute) return;
  if (!challenge) {
    if (/^U[0-9a-f]{32}$/i.test(ref)) window.showToast?.('這是舊邀請連結；分享獎勵請使用新的個人分享連結。', true);
    return;
  }
  // Preserve the verified reservation before the friendship gate, but do not
  // interrupt entry when an invitation is ineligible or temporarily unavailable.
  return await window.recordFriendReferralBeforeGate(params, context);
};

function cleanHandledFriendInviteUrl(challenge, result) {
  if (!challenge || !['recorded', 'ineligible'].includes(result?.status)) return;
  const url = new URL(window.location.href);
  if (url.searchParams.get('friend_referral_challenge') !== challenge) return;
  for (const key of ['friend_referral_challenge', 'ref', 'net']) url.searchParams.delete(key);
  try {
    window.history.replaceState(window.history.state, '', url.href);
  } catch (_) {}
}

window.reorderSettingsSections = function() {
  const page = document.getElementById('page-admin-settings');
  if (!page) return;

  const inviteButton = page.querySelector('button[onclick="window.showInviteLink()"]');
  const myCard = document.getElementById('details-my-ecard');
  const tenantPlan = document.getElementById('tenant-upgrade-card');
  const performance = document.getElementById('details-dealer-performance');

  if (inviteButton && myCard && myCard.previousElementSibling !== inviteButton) {
    inviteButton.insertAdjacentElement('afterend', myCard);
  }
  if (tenantPlan && tenantPlan.parentElement === page) page.appendChild(tenantPlan);
  if (performance && performance.parentElement === page) page.appendChild(performance);
  for (const id of ['member-organization-entry', 'dealer-account-entry']) {
    const entry = document.getElementById(id);
    if (entry && entry.parentElement === page) page.appendChild(entry);
  }
};

document.addEventListener('DOMContentLoaded', async () => {
  let allowLoginBackground = false;
  try {
    if (window.__ACTMASTER_INSTANT_LIKE_HANDLED) return;
    if (typeof window.prepareRegistrationInputs === 'function') window.prepareRegistrationInputs();
    window.reorderSettingsSections();
    const initialUrlParams = window.LoginBootstrap?.initialParams || (typeof window.readActmasterInitialParams === 'function'
      ? window.readActmasterInitialParams()
      : new URLSearchParams(window.location.search));
    const venueKeys = new Set(['venueQr','liff.state','liff.referrer','code','state','liffClientId','liffRedirectUri','friendship_status_changed']);
    const venueCode = initialUrlParams.get('venueQr') || '';
    const directVenueQr = /^[0-9a-f]{32}$/i.test(venueCode) && initialUrlParams.getAll('venueQr').length === 1 &&
      [...initialUrlParams.keys()].every(key => venueKeys.has(key));
    const initialStoreInviteTarget = window.StoreInviteRoute?.readTarget(initialUrlParams) || '';
    const directStoreManage = window.prepareStoreManageEntry?.(initialUrlParams) === true;
    const directActivity = window.ActivityEntry?.readTarget(initialUrlParams);
    const activityEntryRequest = directActivity ? window.ActivityEntry.prepare(directActivity) : null;
    const instantLikeCardId = initialUrlParams.get('likeCardId');
    const webCardId = initialUrlParams.get('webCardId') || (
      initialUrlParams.get('web') === '1' ? initialUrlParams.get('shareCardId') : ''
    );
    const marketWebCard = webCardId && initialUrlParams.get('fromMarket') === '1';
    if (webCardId && !marketWebCard) {
      await renderStandaloneWebCardPage(
        webCardId,
        initialUrlParams.get('ref') || '',
        initialUrlParams.get('net') || 'admin'
      );
      return;
    }
    window.LoginBootstrap?.stage('connecting');
    if (window.LoginBootstrap?.initPromise) {
      const initialized = await window.LoginBootstrap.initPromise;
      if (!initialized.ok) throw initialized.error;
      if (initialized.value === false) return;
    } else if (typeof window.initActmasterLiff === 'function') {
      if (await window.initActmasterLiff(LIFF_ID, { withLoginOnExternalBrowser: true }) === false) return;
    } else {
      await liff.init({ liffId: LIFF_ID });
    }

    if (!liff.isLoggedIn()) {
      if (typeof window.ensureActmasterLiffLogin === 'function') {
        window.ensureActmasterLiffLogin({ redirectUri: window.location.href });
      } else {
        liff.login({ redirectUri: window.location.href });
      }
      return;
    }

    if (marketWebCard) {
      const view = initialUrlParams.get('marketView');
      const market = ['hall', 'shops', 'strategist', 'strategist-hall', 'strategist-shops'].includes(view) ? view : 'hall';
      await renderElectronicCardPage(() => loadMarketElectronicCard(webCardId), '', 'admin', { market });
      return;
    }

    if (initialUrlParams.get('peopleIslandCard') === '1') {
      const island = await import('./modules/people-island-card.js?v=6');
      await island.mountPeopleIslandCard({ params: initialUrlParams, embedded: true });
      document.getElementById('loading-screen')?.classList.add('hidden');
      return;
    }

    const earlyLineoaKeywordShareId = initialUrlParams.get('lineoaKeywordShare') || initialUrlParams.get('keywordShareRuleId') || '';
    if (earlyLineoaKeywordShareId) {
      await handleLineOAKeywordShareEntry(earlyLineoaKeywordShareId);
      return;
    }

    // Only overlap the read. Friendship prompts/gates still run after profile.
    const friendshipRead = typeof window.readActmasterPointFriendship === 'function'
      ? Promise.resolve().then(() => window.readActmasterPointFriendship()).catch(() => null)
      : null;
    window.LoginBootstrap?.stage('profile');
    window.currentUserProfile = typeof window.getActmasterLiffProfile === 'function'
      ? await window.getActmasterLiffProfile()
      : await liff.getProfile();

    const isFriendReferralFeatureRoute = Boolean(initialStoreInviteTarget || directStoreManage || directActivity || directVenueQr ||
      initialUrlParams.get('shareCardId') || initialUrlParams.get('claim') ||
      initialUrlParams.get('likeCardId') || initialUrlParams.get('peopleIslandCard') === '1');
    const friendReferral = await window.ensureFriendReferralBeforeGate?.(initialUrlParams, { isFeatureRoute: isFriendReferralFeatureRoute });
    if (friendReferral?.status === 'recorded' && !isFriendReferralFeatureRoute) {
      writeFirstReferral(window.currentUserProfile.userId, friendReferral.referrerId, friendReferral.networkId);
    }

    window.LoginBootstrap?.stage('friendship');
    if (
      typeof window.ensureActmasterPointFriendship === 'function' &&
      !(await window.ensureActmasterPointFriendship({ initialCheck: friendshipRead }))
    ) {
      return;
    }

    // 🟢 【關鍵修復】在此處攔截 window.fetchAPI，自動為所有 API 請求注入 lineAccessToken 以通過 workerbackup.js 嚴格驗證
    if (typeof window.fetchAPI === 'function' && !window.__fetchApiEnhanced) {
      const originalFetch = window.fetchAPI;
      window.fetchAPI = async function(action, payload, showLoading) {
        const enhancedPayload = payload ? { ...payload } : {};
        if (typeof liff !== 'undefined' && liff.isLoggedIn && liff.isLoggedIn()) {
          try {
            enhancedPayload.lineAccessToken = liff.getAccessToken();
            // 確保有 userId，避免某些舊 Payload 遺漏導致後端配對錯誤
            if (!enhancedPayload.userId && window.currentUserProfile?.userId) {
              enhancedPayload.userId = window.currentUserProfile.userId;
            }
          } catch(e) {}
        }
        return originalFetch.call(this, action, enhancedPayload, showLoading);
      };
      window.__fetchApiEnhanced = true;
    }
    if (!initialStoreInviteTarget && !directActivity && !directVenueQr) window.installPendingMotherRegistrationReturnWatcher?.();

    const avatarImg = document.getElementById('avatar');
    if (avatarImg && window.currentUserProfile.pictureUrl) {
      avatarImg.src = window.currentUserProfile.pictureUrl;
      avatarImg.classList.remove('hidden');
    }
    if (!initialStoreInviteTarget && !directStoreManage && !directActivity && !directVenueQr && typeof window.refreshHomeProfileCard === 'function') window.refreshHomeProfileCard();
    if (!initialStoreInviteTarget && !directStoreManage && !directActivity && !directVenueQr) setTimeout(() => {
      const aggregateWalletReady = window.subsiteHomeFastData?.wallet?.status === 'ready';
      if (window.pointWalletStatus !== 'ready' && !aggregateWalletReady) {
        window.refreshPointBalanceBadge?.();
      }
    }, 8000);

    const urlParams = (directActivity && initialUrlParams) || window.LoginBootstrap?.initialParams || (typeof window.readActmasterInitialParams === 'function'
      ? window.readActmasterInitialParams()
      : new URLSearchParams(window.location.search));
    if (initialUrlParams.get('friend_referral_challenge') && !isFriendReferralFeatureRoute) {
      const verified = friendReferral?.status === 'recorded' ? friendReferral : null;
      window.verifiedFriendReferralContext = {
        actorUserId: window.currentUserProfile.userId,
        referrerId: verified?.referrerId || '', networkId: verified?.networkId || 'admin'
      };
      if (verified) {
        urlParams.set('ref', verified.referrerId);
        urlParams.set('net', verified.networkId);
      } else {
        urlParams.delete('ref');
        urlParams.delete('net');
      }
      cleanHandledFriendInviteUrl(initialUrlParams.get('friend_referral_challenge'), friendReferral);
    }
    const storeInviteTarget = window.StoreInviteRoute?.readTarget(urlParams) || '';
    if (instantLikeCardId) {
      await window.handleInstantSocialLikeEntry?.(instantLikeCardId, initialUrlParams.get('net') || 'admin');
      return;
    }
    const wantsCardCoolList = urlParams.get('mode') === 'cardcool-list';
    if (urlParams.get('mode') === 'cardcool-review') {
      await window.renderCardCoolReviewPage(urlParams.get('jobId') || '', urlParams.get('cardId') || urlParams.get('rowId') || '');
      return;
    }
    const wantsLineOAMonitor = (
      urlParams.get('open') === 'monitor' ||
      urlParams.get('monitor') === '1' ||
      urlParams.get('lineoaMonitor') === '1'
    );
    if (wantsLineOAMonitor) {
      let accessToken = '';
      try {
        if (typeof liff !== 'undefined' && liff.isLoggedIn && liff.isLoggedIn()) {
          accessToken = liff.getAccessToken();
        }
      } catch (e) {}
      const monitorUid = String(
        urlParams.get('pt_uid') ||
        urlParams.get('uid') ||
        urlParams.get('userId') ||
        urlParams.get('LINE_user_id') ||
        urlParams.get('lineUserId') ||
        urlParams.get('pointUserId') ||
        urlParams.get('wallet_uid') ||
        window.currentUserProfile?.userId ||
        ''
      ).trim();
      const query = monitorUid ? '?pt_uid=' + encodeURIComponent(monitorUid) : '';
      const hash = accessToken ? '#lineoa_token=' + encodeURIComponent(accessToken) : '';
      window.location.replace('https://line-engine.fangwl591021.workers.dev/monitor' + query + hash);
      return;
    }
    if (urlParams.get('admin') === '1' || urlParams.get('adminPage') === '1') {
      const adminParams = new URLSearchParams({from_liff:'1', t:String(Date.now())});
      const adminTab = urlParams.get('tab');
      if (['checkin-chat-dashboard', 'bonus', 'bonus-report', 'commission-ledger'].includes(adminTab)) adminParams.set('tab', adminTab);
      window.location.replace('admin.html?' + adminParams.toString());
      return;
    }
    const shareCardId = urlParams.get('shareCardId');
    const likeCardId = urlParams.get('likeCardId');
    const lineoaKeywordShareId = urlParams.get('lineoaKeywordShare') || urlParams.get('keywordShareRuleId') || '';
    const shouldSendCardToChat = shareCardId && (
      urlParams.get('send') === '1' ||
      urlParams.get('action') === 'send'
    );
    const shouldAutoShareCard = shareCardId && (
      urlParams.get('share') === '1' ||
      urlParams.get('autoShare') === '1' ||
      urlParams.get('action') === 'share'
    );
    const claimCardId = urlParams.get('claim');
    const refId = urlParams.get('ref') || '';
    const netId = urlParams.get('net') || 'admin';

    if (likeCardId) {
      await window.handleAutoSocialLikeEntry?.(likeCardId, netId);
      return;
    }

    if (lineoaKeywordShareId) {
      await handleLineOAKeywordShareEntry(lineoaKeywordShareId);
      return;
    }

    if (shouldSendCardToChat) {
      await handleAutoSendCardEntry(shareCardId, refId, netId);
      return;
    }

    if (shouldAutoShareCard) {
      await handleAutoShareCardEntry(shareCardId, refId, netId);
      return;
    }

    const loadingScreen = document.getElementById('loading-screen');
    if (loadingScreen && !storeInviteTarget) {
      if (directStoreManage) window.showStoreManagePending(false, urlParams.get('shopSection'));
      else if (!directActivity) window.goPage('home', true);
      loadingScreen.classList.add('hidden');
    }
    const pointUid = window.readPointUidFromParams?.(urlParams) || '';
    if (pointUid) {
      try {
        window.storePointUidBridge?.(window.currentUserProfile.userId, pointUid);
      } catch (e) {}
      setTimeout(() => window.refreshPointBalanceBadge?.(), 200);
    }
    if (refId && !storeInviteTarget) writeFirstReferral(window.currentUserProfile.userId, refId, netId);
    const authCacheKey = 'ACTMASTER_USER_' + window.currentUserProfile.userId;
    let usedCachedUser = false;
    let cachedUserInfo = null;

    if (!storeInviteTarget && !directStoreManage && !directActivity && !directVenueQr && !shareCardId && !claimCardId) {
      try {
        const cached = JSON.parse(localStorage.getItem(authCacheKey) || 'null');
        const isFresh = cached && cached.info && cached.savedAt && (Date.now() - cached.savedAt < 6 * 60 * 60 * 1000);
        if (isFresh) {
          cachedUserInfo = cached.info;
          window.applyRegisteredUserSession(cachedUserInfo);
          window.goPage(wantsCardCoolList ? 'card' : 'home', true);
          setTimeout(() => {
            if (wantsCardCoolList && typeof window.loadCardData === 'function') {
              window.loadCardData({ render: true, harvest: true, force: true });
            } else if (typeof window.loadHomeData === 'function') {
              window.loadHomeData();
            }
          }, 40);
          usedCachedUser = true;
        }
      } catch (e) {}
    }

    const storeInviteActorId = storeInviteTarget ? window.currentUserProfile.userId : '';
    let storeInviteAccessToken = '';
    if (storeInviteTarget) {
      try { storeInviteAccessToken = liff.isLoggedIn?.() ? liff.getAccessToken?.() || '' : ''; } catch (e) {}
    }
    window.LoginBootstrap?.stage('member');
    const activityEntryCurrent = directActivity ? window.ActivityEntry.sessionGuard(activityEntryRequest) : null;
    const checkRes = await window.fetchAPI('checkUser', { userId: window.currentUserProfile.userId }, true);
    if (directVenueQr) {
      const venueUrl = new URL(window.location.href);
      venueUrl.search = new URLSearchParams({venueQr:venueCode.toLowerCase()});
      window.history.replaceState(window.history.state,'',venueUrl);
      const returnHome = () => window.location.replace(new URL('.', window.location.href));
      const showEntryMessage = (message, buttonLabel, action) => {
        window.goPage('store-shop', true);
        const root = document.getElementById('page-store-shop');
        root.innerHTML = '<section class="store-chat-entry"><h2>到店收銀</h2><p role="status"></p><button type="button" data-venue-action></button> <button type="button" data-venue-close>返回首頁</button></section>';
        root.querySelector('p').textContent = message;
        const button = root.querySelector('[data-venue-action]');
        button.textContent = buttonLabel;
        button.onclick = action;
        root.querySelector('[data-venue-close]').onclick = returnHome;
      };
      const confirmed = checkRes && !checkRes.error && checkRes.success !== false;
      if (confirmed && checkRes.isRegistered === false) {
        window.applyUnregisteredHomeSession?.({referrerId:'',networkId:'admin',skipHome:true});
        showEntryMessage('完成點數通會員註冊後，即可繼續到店收銀。','會員註冊',() => {
          window.goPage('register',true);
          const back = document.createElement('button');
          back.type = 'button';
          back.className = 'w-full text-sm underline';
          back.textContent = '返回到店收銀';
          back.onclick = () => window.location.reload();
          document.getElementById('btn-register')?.after(back);
        });
        return;
      }
      if (confirmed && checkRes.isRegistered === true && checkRes.info && typeof checkRes.info === 'object' && !Array.isArray(checkRes.info)) {
        try {
          window.applyRegisteredUserSession(checkRes.info,{skipHome:true});
          const {openStoreVenueQrBuyer} = await import('./modules/store-venue-qr-buyer.js?v=1');
          if (openStoreVenueQrBuyer(venueCode.toLowerCase(),{base:window.WORKER_URL,userId:window.currentUserProfile.userId,onClose:returnHome})) return;
        } catch (_) { /* Keep the direct entry available for retry. */ }
      }
      showEntryMessage('暫時無法開啟到店收銀，請確認網路後重試。','重新載入',() => window.location.reload());
      return;
    }
    if (urlParams.get('peopleIsland') === '1') {
      const island = await import('./modules/people-island-card.js?v=6');
      if (await island.routePeopleIslandSetup({ params: urlParams, checkRes, refId, netId })) return;
    }
    if (directActivity) {
      if (!activityEntryCurrent()) return;
      const confirmed = checkRes && !checkRes.error && checkRes.success !== false &&
        (checkRes.isRegistered === false || (checkRes.isRegistered === true && checkRes.info &&
          typeof checkRes.info === 'object' && !Array.isArray(checkRes.info)));
      if (!confirmed) { window.ActivityEntry.showPending(true); return; }
      if (checkRes.isRegistered) {
        window.applyRegisteredUserSession(checkRes.info, { skipHome: true });
        try { localStorage.setItem(authCacheKey, JSON.stringify({info:checkRes.info,savedAt:Date.now()})); } catch (_) {}
      } else {
        window.applyUnregisteredHomeSession?.({ referrerId: refId, networkId: netId, skipHome: true });
      }
      await window.ActivityEntry.open(directActivity);
      return;
    }
    if (directStoreManage && (!checkRes || checkRes.error || checkRes.success === false || typeof checkRes.isRegistered !== 'boolean' || (checkRes.isRegistered && (!checkRes.info || typeof checkRes.info !== 'object' || Array.isArray(checkRes.info))))) {
      window.showStoreManagePending(true, urlParams.get('shopSection'));
      return;
    }
    const chatStoreSection = urlParams.get('shopSection');
    if (directStoreManage && window.isStoreChatSection?.(chatStoreSection)) {
      if (checkRes.isRegistered) window.applyRegisteredUserSession(checkRes.info, {skipHome:true});
      else window.applyUnregisteredHomeSession?.({referrerId:refId,networkId:netId,skipHome:true});
      await window.openStoreChatEntry(chatStoreSection,checkRes.isRegistered);
      return;
    }
    allowLoginBackground = !storeInviteTarget && !!checkRes && !checkRes.error && checkRes.success !== false
      && typeof checkRes.isRegistered === 'boolean'
      && (!checkRes.isRegistered || (checkRes.info && typeof checkRes.info === 'object' && !Array.isArray(checkRes.info)));

    // A store invite binds only its verified attribution; it does not complete a personal profile or create a card.
    // Confirm membership before applying roles; a stale cache or an unavailable check is not authority.
    if (storeInviteTarget) {
      const confirmed = checkRes && !checkRes.error && checkRes.success !== false &&
        (checkRes.isRegistered === false || (checkRes.isRegistered === true && checkRes.info &&
          typeof checkRes.info === 'object' && !Array.isArray(checkRes.info)));
      if (!confirmed) {
        if (loadingScreen) loadingScreen.classList.remove('hidden');
        window.showActmasterStartupFailure?.();
        window.showToast?.('暫時無法確認會員狀態，請重新連線；不需要重新註冊。', true);
        return;
      }
      let storeSession = checkRes;
      let acceptedInvite = null;
      try {
        if (window.currentUserProfile?.userId !== storeInviteActorId || !storeInviteAccessToken ||
            !liff.isLoggedIn?.() || liff.getAccessToken?.() !== storeInviteAccessToken) {
          throw new Error('LINE 登入狀態已變更');
        }
        if (refId && !/^U[0-9a-f]{32}$/i.test(refId)) throw new Error('店家邀請資料格式有誤');
        if (refId && refId !== storeInviteActorId) {
          acceptedInvite = await window.acceptStoreInviteLogin({
            shopId: storeInviteTarget, referrerId: refId,
            actorUserId: storeInviteActorId, accessToken: storeInviteAccessToken
          });
          storeSession = acceptedInvite;
          if (acceptedInvite.isRegistered) {
            window.storeInviteConfirmedAttribution = {
              actorUserId: storeInviteActorId,
              referrerId: acceptedInvite.binding.referrerId, networkId: acceptedInvite.binding.networkId
            };
            try {
              localStorage.setItem(getReferralStorageKey(storeInviteActorId), JSON.stringify({
                referrerId: acceptedInvite.binding.referrerId, networkId: acceptedInvite.binding.networkId,
                confirmed: true, source: 'store-invite', savedAt: Date.now()
              }));
              localStorage.setItem(authCacheKey, JSON.stringify({ info: acceptedInvite.info, savedAt: Date.now() }));
            } catch (e) {}
          }
        }
      } catch (error) {
        if (loadingScreen) loadingScreen.classList.remove('hidden');
        window.showActmasterStartupFailure?.();
        window.showToast?.('店家邀請歸屬尚未確認，請重新連線；不需要重新註冊。', true);
        return;
      }
      if (storeSession.isRegistered) window.applyRegisteredUserSession(storeSession.info, { skipHome: true });
      else {
        const referral = acceptedInvite ? acceptedInvite.binding : resolveReferralForRegistration(refId, netId);
        window.applyUnregisteredHomeSession?.({
          referrerId: referral.referrerId === window.currentUserProfile.userId ? '' : referral.referrerId,
          networkId: referral.networkId,
          skipHome: true
        });
      }
      await window.openStoreShop('', '', '', 'store', storeInviteTarget);
      if (loadingScreen) loadingScreen.classList.add('hidden');
      return;
    }

    if (shareCardId && typeof window.recordShareCardVisitOnce === 'function') {
      window.recordShareCardVisitOnce({
        shareCardId: shareCardId,
        referrerId: refId,
        networkId: netId
      });
    }

    document.getElementById('loading-screen').classList.add('hidden');

    // 🔒 未註冊用戶邏輯
    if (!checkRes || checkRes.error || !checkRes.isRegistered) {
      const resumedMotherRegistration = await window.resumePendingMotherRegistration?.(window.currentUserProfile.userId).catch(e => {
        console.warn('Pending mother registration resume failed:', e);
        return null;
      });
      if (resumedMotherRegistration && resumedMotherRegistration.completed) {
        allowLoginBackground = true;
        window.goPage('home', true);
        if (typeof window.loadHomeData === 'function') window.loadHomeData();
        return;
      }
      if (resumedMotherRegistration && resumedMotherRegistration.pending) {
        const details = document.getElementById('details-profile-registration');
        if (details) details.open = true;
        window.renderPendingMotherRegistration?.(window.currentUserProfile.userId);
      }
      if (usedCachedUser && cachedUserInfo && !shareCardId && !claimCardId) {
        // Preserve the existing cached-session fallback; queued reads still
        // require the same live LINE token and server-side access checks.
        allowLoginBackground = true;
        console.warn('Auth check did not confirm membership; keeping cached session:', checkRes && (checkRes.error || checkRes.source || 'not_registered'));
        return;
      }
      if (checkRes && checkRes.error) {
        console.error("Auth check failed:", checkRes.error);
        const recovered = await window.recoverRegisteredUserFromBoundCard(window.currentUserProfile.userId);
        if (recovered) {
          allowLoginBackground = true;
          window.goPage('home', true);
          if (typeof window.loadHomeData === 'function') window.loadHomeData();
          return;
        }
        window.showToast("連線異常，請重新整理", true);
        return;
      }

      if (!claimCardId) {
        const recovered = await window.recoverRegisteredUserFromLegacyCache(window.currentUserProfile.userId)
          || await window.recoverRegisteredUserFromBoundCard(window.currentUserProfile.userId);
        if (recovered) {
          allowLoginBackground = true;
          window.goPage('home', true);
          if (typeof window.loadHomeData === 'function') window.loadHomeData();
          return;
        }
      }

      if (claimCardId) {
        try {
          await window.autoClaimCardFromLink(claimCardId, refId, netId);
          window.showToast('名片已綁定，資料之後可再補');
          window.goPage('admin-settings');
          if (typeof window.focusMyECardSection === 'function') window.focusMyECardSection();
          return;
        } catch(e) {
          window.showToast(e.message || '名片綁定失敗', true);
          window.applyUnregisteredHomeSession?.({ referrerId: refId, networkId: netId });
        }
      } else {
        const homeActor = window.currentUserProfile.userId;
        const enteredHome = window.applyUnregisteredHomeSession?.({ referrerId: refId, networkId: netId });
        if (enteredHome && checkRes?.isRegistered === false && checkRes.success !== false &&
            !resumedMotherRegistration?.pending && !shareCardId && !directStoreManage) {
          window.showFirstHomeRegistrationGuide?.(homeActor, urlParams);
        }
      }

      if (shareCardId) {
        try {
          const cData = await window.fetchAPI('getCardContacts', { networkId: 'admin', role: 'admin', userId: '' }, true);
          if (cData && Array.isArray(cData)) {
            const sc = cData.find(c => String(c.rowId) === String(shareCardId));
            if (sc) {
              if (shouldAutoShareCard) {
                await window.shareCardFromLink(sc, { referrerId: window.currentUserProfile?.userId || refId, networkId: netId });
                return;
              }
              window.roCardData = sc;
              let cfg = {};
              try { cfg = JSON.parse(sc['自訂名片設定'] || '{}'); } catch(e){}
              let cfgParams = {
                imgUrl: cfg.imgUrl || sc['名片圖檔'] || '',
                imgRatio: cfg.imgRatioLandscape || '20:13',
                buttons: cfg.buttons || [],
                descAlign: cfg.descAlign || 'center',
                descColor: cfg.descColor || '#666666',
                layoutStyle: cfg.layoutStyle || 'landscape'
              };
              document.getElementById('ro-card-container').innerHTML = window.getPreviewHTML(sc, 'ro', cfgParams);
              document.getElementById('readonly-card-modal').classList.remove('hidden');
              window.observeMuseView?.(document.getElementById('ro-card-container'),'card',sc.rowId);
            }
          }
        } catch(e){}
      }
      return;
    }

    // 🔓 已註冊用戶邏輯
    window.applyRegisteredUserSession(checkRes.info, { skipHome: directStoreManage });
    if (await window.openMemberChatNotification?.(urlParams)) return;
    const shopSection = urlParams.get('shopSection');
    if(['applicationReview','applicationKind','applicationId'].some(key=>urlParams.has(key))){
      const reviewEntry=window.readSignedApplicationReviewEntry?.(urlParams);
      if(!reviewEntry){window.showToast?.('申請通知連結格式不正確，請從合作申請清單開啟',true);return;}
      if(!['admin','總管'].includes(String(window.userRole||'').toLowerCase())){window.showToast?.('請使用平台管理員帳號登入後查看此申請',true);return;}
      const clean=new URL(location.href);for(const key of ['applicationReview','applicationKind','applicationId'])clean.searchParams.delete(key);history.replaceState(null,'',clean.href);
      await window.openStoreShop('', '', '', 'mine', '', {applicationReview:reviewEntry});return;
    }
    const cashierEntryConflict = shopSection === 'cashier' && ['checkin','nfcAct','nfcCheckin','verifyCheckin','checkinRowId','registrationId'].some(key => urlParams.get(key));
    const directSingleProduct = shopSection === 'new-product' && directStoreManage;
    if ((directSingleProduct || ['list','mine','manage','sales','online-manage','online-orders','cashier'].includes(shopSection)) && !cashierEntryConflict && !shareCardId && !claimCardId && !likeCardId && !urlParams.get('shopQr') && !urlParams.get('memberProduct') && !urlParams.get('shopProduct')) {
      await window.openStoreShop('', '', '', shopSection);
      return;
    }
    if (!shareCardId && !claimCardId && !likeCardId && (urlParams.get('shopQr')||urlParams.get('memberProduct'))) {
      const qrToken=urlParams.get('shopQr')||'',memberProduct=urlParams.get('memberProduct')||'';
      const clean=new URL(location.href);clean.searchParams.delete('shopQr');clean.searchParams.delete('memberProduct');
      history.replaceState(null,'',clean.href);
      await window.openStoreShop('',qrToken,memberProduct);return;
    }
    if (urlParams.get('shopProduct') && !shareCardId && !claimCardId && !likeCardId) {
      await window.openStoreShop(urlParams.get('shopProduct'));
      return;
    }
    try {
      localStorage.setItem(authCacheKey, JSON.stringify({ info: checkRes.info, savedAt: Date.now() }));
    } catch (e) {}

    // ✅ 先顯示首頁，不等資料載入
    if (!shareCardId && !claimCardId && !usedCachedUser) {
      window.goPage(wantsCardCoolList ? 'card' : 'home', true);
    }
    if (urlParams.has('marketReturn') && window.restoreAllianceMarket?.(urlParams.get('marketReturn'))) {
      const clean = new URL(location.href);
      clean.searchParams.delete('marketReturn');
      history.replaceState(history.state, '', clean.href);
    }

    // ✅ 背景非同步載入，不阻塞首頁第一幀；一般首頁只載活動，不碰名片庫圖片。
    const startBackgroundDataLoad = () => {
      const dataLoad = (wantsCardCoolList && typeof window.loadCardData === 'function')
        ? window.loadCardData({ render: true, harvest: true, force: true })
        : (shareCardId || claimCardId)
          ? window.loadAllData()
          : window.loadHomeData();

      dataLoad.then(() => {
      if (shareCardId) {
        const sc = window.allCards.find(c => String(c.rowId) === String(shareCardId));
        if (sc) {
          if (shouldAutoShareCard) {
            window.shareCardFromLink(sc, { referrerId: window.currentUserProfile?.userId || refId, networkId: netId })
              .catch(e => window.showToast?.(e.message || '分享失敗，請稍後再試', true));
          } else {
            window.openCardDetail(sc);
          }
        } else {
          window.showToast('找不到該名片', true);
          window.goPage('home');
        }
      } else if (claimCardId) {
        window.fetchAPI('getCardForClaim', { claimRowId: claimCardId }, true).then(cardForClaim => {
          if (cardForClaim && cardForClaim.error) throw new Error(cardForClaim.error);
          const claimReferral = resolveReferralForRegistration(refId, netId || cardForClaim?.['歸屬網'] || 'admin');
          return window.fetchAPI('claimCardAndRegister', {
            claimRowId: claimCardId,
            userId: window.currentUserProfile.userId,
            '姓名': cardForClaim?.['姓名'] || window.currentUser?.name || window.currentUserProfile.displayName || '',
            '手機號碼': cardForClaim?.['手機號碼'] || cardForClaim?.['公司電話'] || window.currentUser?.phone || '',
            '公司名稱': cardForClaim?.['公司名稱'] || '',
            '職稱': cardForClaim?.['職稱'] || '',
            referrerId: claimReferral.referrerId,
            networkId: claimReferral.networkId
          }, true).then(claimRes => ({ claimRes, cardForClaim }));
        }).then(({ claimRes, cardForClaim }) => {
          if (claimRes && claimRes.error) {
            window.showToast('認領失敗: ' + claimRes.error, true);
            window.goPage('home');
          } else if (claimRes) {
            window.ensureClaimedCardUserProfile(window.buildUserProfileFromClaimCard(cardForClaim, {
              userId: window.currentUserProfile.userId,
              claimRowId: claimCardId,
              referrerId: resolveReferralForRegistration(refId, netId || cardForClaim?.['歸屬網'] || 'admin').referrerId,
              networkId: resolveReferralForRegistration(refId, netId || cardForClaim?.['歸屬網'] || 'admin').networkId
            })).then(() => window.loadAllData()).then(() => {
              window.showToast('✅ 成功認領名片並同步會員資料！');
              window.goPage('admin-settings');
              if (typeof window.focusMyECardSection === 'function') window.focusMyECardSection();
            });
          }
        }).catch(e => {
          window.showToast(e.message || '該名片已被認領或無法存取', true);
          window.goPage('home');
        });
      }
      });
    };

    if (!usedCachedUser || shareCardId || claimCardId) {
      setTimeout(startBackgroundDataLoad, (shareCardId || claimCardId) ? 0 : 120);
    }

  } catch (err) {
    allowLoginBackground = false;
    if (window.recoverActmasterInvalidLiffAuthorization?.(err)) return;
    if (window.recoverActmasterStartupOnce?.(err)) return;
    if (typeof window.showActmasterStartupFailure === 'function') {
      window.showActmasterStartupFailure();
    } else {
      document.getElementById('loading-text').innerText = "系統暫時無法連線";
    }
    console.error(err);
  } finally {
    window.LoginBootstrap?.finish(allowLoginBackground);
  }
});
