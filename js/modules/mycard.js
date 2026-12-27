// js/modules/mycard.js
// Classic-script safe digital card module.
(function() {
  'use strict';

  var moduleConfig = window.Config || {
    LIFF_ID: window.LIFF_ID || '',
    WORKER_URL: window.WORKER_URL || '',
    API_URL: (window.WORKER_URL || '').replace(/\/$/, '')
  };

  var moduleCore = window.Core || {
    showLoading: function(show) {
      var loader = document.getElementById('global-loader');
      if (!loader) return;
      loader.classList.toggle('hidden', !show);
      loader.classList.toggle('flex', !!show);
    }
  };

  var moduleAuth = window.Auth || {
    getUserId: function() { return (window.currentUserProfile && window.currentUserProfile.userId) || (window.currentUser && window.currentUser.userId) || ''; },
    getUserProfile: function() { return window.currentUserProfile || null; }
  };

  var currentCardData = null;
  var myEcardButtons = [];
  var myEcardStateLoaded = false;
  var myEcardImgs = { landscape: '', portrait: '', square: '' };
  var myEcardPortraitWebImage = null;
  var myEcardRatios = { landscape: '20:13', portrait: '400:600', square: '1:1' };
  var wysiwygState = { cfg: null, field: '', buttonIndex: -1, recordMode: false };
  // A text-only campaign session reuses the video canvas and field editor, but
  // never resolves, selects or saves a member's personal card record.
  var videoCardTextSession = null;
  var cardBusinessRequest = null;
  var cardBusinessDraft = null;
  var cardLinksEditingV2 = false;
  function cardLinksConfig(cfg, card) {
    if (!cardLinksEditingV2 || !window.CardLinks) return cfg;
    var projected = window.CardLinks.project(cfg, card, true);
    projected._cardLinksEditing = 'v2';
    return projected;
  }
  async function refreshCardLinksMode() {
    cardLinksEditingV2 = !!(window.CardLinksRuntime && await window.CardLinksRuntime.refresh(true));
  }
  async function checkCardLinksSaveMode() {
    if (!window.CardLinksRuntime) return;
    if (await window.CardLinksRuntime.refresh(true) !== cardLinksEditingV2) throw new Error('名片版型已切換；草稿仍保留，請重新開啟編輯器後再儲存。');
  }
  var myVideoDraftApplied = false;
  var myVideoDraftCache = null;
  var myVideoDimensions = null;
  var myVideoModeRequested = false;
  var videoReturnCard = null;
  var videoOpenSequence = 0;
  var myVideoModeSuppressed = false;
  var introTemplate = '請填寫公司/店家介紹\n請填寫公司/店家服務項目\n請填寫公司/店家特色\n請填寫優惠資訊\n建議 4-5 行，每行 16 字內';
  var templateCoverUrl = 'assets/rental-template-cover.png';
  var templateAddressUrl = 'https://www.google.com/maps';

  function firstPhoneForTel(value) {
    if (window.CardLinks) return window.CardLinks.phoneNumbers(value)[0] || '';
    var raw = String(value || '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/＋/g, '+').trim();
    if (/fax|傳真|传真/i.test(raw)) return '';
    if (!raw) return '';
    var candidates = raw.match(/(?:\+?886|00886)?[\s().-]*0?9(?:[\s().-]*\d){8}|\+?\d(?:[\s().-]*\d){6,14}/g) || [];
    for (var i = 0; i < candidates.length; i++) {
      var phone = candidates[i].replace(/[^0-9+]/g, '');
      if (phone.indexOf('00886') === 0) phone = '+886' + phone.slice(5);
      if (/^\+?\d{7,16}$/.test(phone)) return phone;
    }
    var compact = raw.replace(/[^0-9+]/g, '');
    if (/^09\d{18,}$/.test(compact)) return compact.slice(0, 10);
    if (/^\+?\d{7,16}$/.test(compact)) return compact;
    return '';
  }

  function getTemplateButtons(phone) {
    var cleanPhone = firstPhoneForTel(phone);
    return [
      { l: '加LINE好友', u: 'https://lin.ee/y7h8BUF', c: '#06C755' },
      { l: '行動電話', u: cleanPhone ? 'tel:' + cleanPhone : 'tel:XXXXXXXXXX', c: '#3b82f6' },
      { l: '店家地址', u: templateAddressUrl, c: '#1e293b' }
    ];
  }

  function $(selector) {
    return document.querySelector(selector);
  }

  function placeMyECardSectionAfterSocials() {
    var socials = document.getElementById('details-user-socials');
    var myCard = document.getElementById('details-my-ecard');
    if (!socials || !myCard || socials.nextElementSibling === myCard) return;
    socials.insertAdjacentElement('afterend', myCard);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', placeMyECardSectionAfterSocials);
  } else {
    placeMyECardSectionAfterSocials();
  }

  function $all(selector) {
    return Array.prototype.slice.call(document.querySelectorAll(selector));
  }

  function escapeHTML(value) {
    return String(value || '').replace(/[&<>"']/g, function(ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }

  function escapeAttr(value) {
    return escapeHTML(value).replace(/`/g, '&#96;');
  }

  function safeCssColor(value, fallback) {
    var raw = String(value || '').trim();
    return /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(raw) ? raw : (fallback || '#06C755');
  }

  function normalizeMyCardActionUriForSave(value) {
    var raw = String(value || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    if (!raw) return { value: '', error: '請輸入按鈕連結。' };

    if (/^mailto:/i.test(raw)) {
      var mailtoEmail = raw.replace(/^mailto:/i, '').trim();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mailtoEmail)) return { value: 'mailto:' + mailtoEmail };
      return { value: '', error: 'Email 格式錯誤，請確認 @ 與網域。' };
    }

    if (/^tel:/i.test(raw)) {
      var telPhone = firstPhoneForTel(raw.replace(/^tel:/i, ''));
      if (telPhone) return { value: 'tel:' + telPhone };
      return { value: '', error: '電話格式錯誤，請輸入 7 到 16 碼電話。' };
    }

    // 優先保留安全的通訊協定 (例如 https, http, line, sms, liff 等)，避免被誤判為電話號碼
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
      if (/^(javascript|vbscript|data|file):/i.test(raw)) return { value: '', error: '不支援此連結格式。' };
      if (/\s/.test(raw)) return { value: '', error: '網址不能包含空白。' };
      return { value: raw };
    }

    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) {
      return { value: 'mailto:' + raw };
    }

    // 檢查是否為無協定網域 (例如 www.example.com)，需在判斷裸電話號碼之前
    if (/^(line\.me|lin\.ee|lihi\d?\.me|maps\.app\.goo\.gl|www\.)/i.test(raw) ||
        /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(raw)) {
      if (/\s/.test(raw)) return { value: '', error: '網址不能包含空白。' };
      return { value: 'https://' + raw };
    }

    // 最後才嘗試提取裸電話號碼
    var compactPhone = firstPhoneForTel(raw);
    if (compactPhone) {
      return { value: 'tel:' + compactPhone };
    }

    return { value: '', error: '連結格式錯誤，請輸入網址、電話或 Email。' };
  }

  function normalizeMyCardButtons(buttons) {
    if (!Array.isArray(buttons)) return [];
    return buttons
      .map(function(button) {
        if (!button || typeof button !== 'object') return null;
        return {
          l: String(button.l || button.label || button.text || button.title || '').trim(),
          u: String(button.u || button.url || button.uri || button.link || '').trim(),
          c: safeCssColor(button.c || button.color || button.backgroundColor || button.bgColor, '#06C755')
        };
      })
      .filter(function(button) { return !!(button && (button.l || button.u)) && !window.CardLinks?.phoneButtonError(button); })
      .slice(0, wysiwygState.recordMode || cardLinksEditingV2 ? undefined : 4);
  }

  function normalizeMyCardButtonsForSave(buttons) {
    if (!Array.isArray(buttons)) return [];
    buttons.forEach(function(button) {
      var error = window.CardLinks?.phoneButtonError(button);
      if (error) throw new Error(error);
    });
    if (cardLinksEditingV2) return window.CardLinks.normalize(buttons, true);
    return buttons.slice(0, wysiwygState.recordMode ? undefined : 4).map(function(button, index) {
      button = button && typeof button === 'object' ? button : {};
      var label = String(button.l || button.label || button.text || button.title || '').trim();
      var uri = String(button.u || button.url || button.uri || button.link || '').trim();
      if (!label && !uri) throw new Error('第 ' + (index + 1) + ' 顆按鈕是空白的，請使用刪除按鈕移除。');
      button = {
        l: label,
        u: uri,
        c: safeCssColor(button.c || button.color || button.backgroundColor || button.bgColor, '#06C755')
      };
      if (!button.l) throw new Error('第 ' + (index + 1) + ' 顆按鈕缺少文字。');
      var normalized = normalizeMyCardActionUriForSave(button.u);
      if (normalized.error) throw new Error('第 ' + (index + 1) + ' 顆按鈕「' + button.l + '」' + normalized.error);
      return {
        l: button.l,
        u: normalized.value,
        c: safeCssColor(button.c, '#06C755')
      };
    });
  }

  function normalizeId(value) {
    return String(value || '').trim();
  }

  function getCurrentUserIdCandidates() {
    var values = [
      moduleAuth.getUserId && moduleAuth.getUserId(),
      getDirectLineUserId(),
      window.currentUserProfile && window.currentUserProfile.userId,
      window.currentUserProfile && window.currentUserProfile.lineId,
      window.currentUserProfile && window.currentUserProfile.sub,
      window.currentUser && window.currentUser.userId,
      window.currentUser && window.currentUser.lineId,
      window.currentUser && window.currentUser.line_id,
      window.currentUser && window.currentUser.pointLineId,
      window.currentUser && window.currentUser.point_line_id
    ];
    var seen = {};
    return values.map(normalizeId).filter(function(value) {
      if (!value || seen[value]) return false;
      seen[value] = true;
      return true;
    });
  }

  function getCardSourceType(card) {
    return normalizeId(
      card && (card.sourceType || card.source_type || card['名片來源'])
    );
  }

  function getCurrentOwnerUserId() {
    var fromCandidates = getCurrentUserIdCandidates()[0];
    if (fromCandidates) return fromCandidates;
    // fallback: 直接讀全域，避免 moduleAuth 在初始化時鎖死空值
    return (window.currentUserProfile && window.currentUserProfile.userId) ||
      (window.currentUser && window.currentUser.userId) ||
      (window.currentUser && window.currentUser.lineId) ||
      '';
  }

  function isEditableOwnCard(card, version) {
    if (!card) return false;
    if (card.archivedAt || card.archived_at || card.mergedIntoRowId || card.merged_into_row_id) return false;
    var userId = getCurrentOwnerUserId();
    if (!userId) return false;
    var sourceType = getCardSourceType(card);
    if (sourceType === 'private_import' || sourceType === 'referral_placeholder') return false;
    var lineId = normalizeId(card.lineId || card.line_id || card['LINE ID']);
    var ownerId = normalizeId(card.ownerUserId || card.owner_user_id || card.ownerId);
    var profileId = normalizeId(card.profileUserId || card.profile_user_id || card.profileId);
    var creatorId = normalizeId(card.creatorId || card.creator_id);
    var belongsToUser = lineId === userId || ownerId === userId || profileId === userId;
    if (!belongsToUser && !lineId && !ownerId && !profileId && sourceType === 'self_profile') {
      belongsToUser = creatorId === userId;
    }
    if (!belongsToUser) return false;
    var targetVersion = normalizeCardVersion(version || getTargetCardVersion());
    if (targetVersion === 'video') return sourceType === 'video_profile' || isCardVersion(card, 'video');
    if (sourceType === 'video_profile') return false;
    return sourceType === 'self_profile' || sourceType === '';
  }

  function parseMyCardSocials(raw) {
    var value = raw;
    if (!value) return [];
    if (typeof value === 'string') {
      try {
        value = JSON.parse(value);
      } catch (e) {
        return [{ t: 'LINE', u: value }];
      }
    }
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object') {
      return Object.keys(value).map(function(key) {
        var item = value[key];
        if (item && typeof item === 'object') return Object.assign({ t: key }, item);
        return { t: key, u: item };
      });
    }
    return [];
  }

  function lineUrlFromMyCard(card) {
    var socials = parseMyCardSocials(readCardValue(card, ['socials', 'socials_json', '\u793e\u7fa4\u5e33\u865f']));
    for (var i = 0; i < socials.length; i++) {
      var item = socials[i] || {};
      var type = String(item.t || item.type || item.platform || item.name || '').toLowerCase();
      var url = String(item.u || item.url || item.uri || item.value || item.link || '').trim();
      if (!url) continue;
      if (type.indexOf('line') >= 0 || /^https?:\/\/(line\.me|lin\.ee)\//i.test(url) || /^line:\/\//i.test(url)) return url;
    }
    var website = String(readCardValue(card, ['website', 'companyUrl', '\u516c\u53f8\u7db2\u5740']) || '').trim();
    if (/^https?:\/\/(line\.me|lin\.ee)\//i.test(website) || /^line:\/\//i.test(website)) return website;
    return '';
  }

  function mapUrlFromMyCardAddress(address) {
    var value = String(address || '').trim();
    if (!value) return '';
    if (/^https?:\/\//i.test(value)) return value;
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(value);
  }

  function autoMyCardButtons(card) {
    var buttons = [];
    var lineUrl = lineUrlFromMyCard(card);
    var phone = firstPhoneForTel(readCardValue(card, ['mobile', 'phone', 'officePhone', 'office_phone', '\u624b\u6a5f\u865f\u78bc', '\u624b\u6a5f']));
    var addressUrl = mapUrlFromMyCardAddress(readCardValue(card, ['address', '\u5730\u5740']));
    if (lineUrl) buttons.push({ l: '\u52a0LINE\u597d\u53cb', u: lineUrl, c: '#06C755' });
    if (phone) buttons.push({ l: '\u884c\u52d5\u96fb\u8a71', u: 'tel:' + phone, c: '#3B82F6' });
    if (addressUrl) buttons.push({ l: '\u5e97\u5bb6\u5730\u5740', u: addressUrl, c: '#1E293B' });
    return buttons.slice(0, 4);
  }

  function readCardValue(card, keys) {
    var source = card || {};
    for (var i = 0; i < keys.length; i++) {
      var value = source[keys[i]];
      if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
    }
    return '';
  }

  function fallbackMyCardDescription(card) {
    return readCardValue(card, [
      'desc',
      'description',
      'services',
      'service',
      'serviceItems',
      '服務項目',
      '服務內容',
      '名片服務說明',
      '自我介紹',
      '介紹',
      '職稱',
      '公司名稱'
    ]);
  }

  function show(el, visible) {
    if (el) el.classList.toggle('hidden', !visible);
  }

  function getLayout() {
    var checked = $('input[name="my-ecard-layout"]:checked');
    return checked ? checked.value : 'landscape';
  }

  function getActiveMyCardLayout() {
    if (wysiwygState && wysiwygState.cfg && wysiwygState.cfg.layoutStyle) {
      return normalizeWysiwygLayout(wysiwygState.cfg.layoutStyle);
    }
    return getLayout();
  }

  function layoutFromImageRatio(ratio, fallback) {
    var text = String(ratio || '').trim();
    var parts = text.match(/^(\d+(?:\.\d+)?)[/:](\d+(?:\.\d+)?)$/);
    var value = parts ? Number(parts[1]) / Number(parts[2]) : Number(text);
    if (text === '1:1' || text === '1/1' || (Number.isFinite(value) && Math.abs(value - 1) < 0.01)) return 'square';
    if (text === '400:600' || text === '400/600' || text === '2:3' || text === '2/3' || (Number.isFinite(value) && Math.abs(value - (400 / 600)) < 0.01)) return 'portrait';
    if (text === '20:13' || text === '20/13' || (Number.isFinite(value) && Math.abs(value - (20 / 13)) < 0.01)) return 'landscape';
    return fallback || getLayout();
  }

  function selectMyECardLayout(layout) {
    var target = $('input[name="my-ecard-layout"][value="' + layout + '"]');
    if (target) target.checked = true;
  }

  function syncCurrentImageInput() {
    var imgInput = $('#my-v1-img-url');
    if (!imgInput) return;
    var layout = getActiveMyCardLayout();
    myEcardImgs[layout] = imgInput.value || '';
  }

  function getVideoUrlInput() {
    var input = $('#my-v1-video-url');
    return input ? String(input.value || '').trim() : '';
  }

  function isVideoModeEnabled() {
    var toggle = $('#my-v1-video-enabled');
    return !!(toggle && toggle.checked);
  }

  function isMyCardVideoEditingMode() {
    if (myVideoModeSuppressed) return false;
    if (myVideoModeRequested) return true;
    try {
      var params = new URLSearchParams(window.location.search || '');
      return params.get('videoCard') === '1' || params.get('video') === '1' || params.get('cardVersion') === 'video' || params.get('version') === 'video';
    } catch (e) {
      return false;
    }
  }

  function syncMyCardVideoPanelVisibility() {
    var allowed = canUseMyCardVideoFlow();
    var editingVideo = isMyCardVideoEditingMode();
    var section = $('#my-video-card-settings');
    if (section) {
      section.classList.toggle('hidden', !editingVideo);
      section.classList.toggle('opacity-45', !allowed);
    }
    var toggle = $('#my-v1-video-enabled');
    var input = $('#my-v1-video-url');
    if (toggle) {
      toggle.disabled = !allowed || !editingVideo;
      if (!allowed) toggle.checked = false;
    }
    if (input) input.disabled = !allowed || !editingVideo;
    $('#my-ecard-image-settings')?.classList.toggle('hidden', editingVideo);
  }

  function applyVideoConfigToFields(cfg) {
    var videoInput = $('#my-v1-video-url');
    var videoToggle = $('#my-v1-video-enabled');
    var videoUrl = cfg && cfg.videoUrl ? String(cfg.videoUrl) : '';
    myVideoDimensions = window.getVideoCardDimensions?.(cfg) || null;
    if (videoInput) videoInput.value = videoUrl;
    if (videoToggle) videoToggle.checked = !!(cfg && cfg.cardType === 'video' && videoUrl);
  }

  function syncVideoFieldsFromConfig(cfg) {
    applyVideoConfigToFields(cfg);
    syncMyCardVideoPanelVisibility();
  }

  function syncVideoConfig(cfg) {
    cfg = cfg || {};
    var videoInput = $('#my-v1-video-url');
    var videoToggle = $('#my-v1-video-enabled');
    if (!videoInput && !videoToggle) {
      return cfg;
    }
    var editingVideo = isMyCardVideoEditingMode();
    var videoUrl = getVideoUrlInput() || (editingVideo && cfg.videoUrl ? String(cfg.videoUrl).trim() : '');
    if (editingVideo && videoUrl) {
      cfg.cardType = 'video';
      cfg.cardVersion = 'video';
      cfg.videoUrl = videoUrl;
      cfg.videoDimensions = matchedMyVideoDimensions(cfg, videoUrl);
    } else if (!videoToggle && cfg.cardType === 'video' && cfg.videoUrl) {
      return cfg;
    } else {
      if (cfg.cardType === 'video') cfg.cardType = 'v1';
      delete cfg.videoUrl;
      delete cfg.videoDimensions;
    }
    return cfg;
  }

  function normalizeCardVersion(value) {
    var text = String(value || '').trim().toLowerCase();
    if (text === 'video' || text === 'video_card' || text === 'movie') return 'video';
    if (text === 'poster' || text === 'portrait' || text === 'giga' || text === '400:600') return 'poster';
    if (text === 'square' || text === '1:1') return 'square';
    return 'standard';
  }

  function layoutToCardVersion(layout) {
    if (layout === 'portrait') return 'poster';
    if (layout === 'square') return 'square';
    return 'standard';
  }

  function versionToLayout(version) {
    if (version === 'poster') return 'portrait';
    if (version === 'square') return 'square';
    return 'landscape';
  }

  function isMyCardVideoContext() {
    if (myVideoModeSuppressed) return false;
    if (myVideoModeRequested) return true;
    try {
      var params = new URLSearchParams(window.location.search || '');
      if (params.get('videoCard') === '1' || params.get('video') === '1') return true;
      if (params.get('cardVersion') === 'video' || params.get('version') === 'video') return true;
    } catch (e) {}
    return !!getMyVideoDraftId();
  }

  function getTargetCardVersion() {
    return isMyCardVideoContext() ? 'video' : layoutToCardVersion(getActiveMyCardLayout());
  }

  function cardVersionFromCard(card) {
    if (!card) return '';
    var rowId = String(getCardRowId(card) || '').toUpperCase();
    var cfg = parseCardConfig(card);
    if (rowId.indexOf('CARD_VIDEO_') === 0) return 'video';
    if (rowId.indexOf('CARD_POSTER_') === 0) return 'poster';
    if (rowId.indexOf('CARD_SQUARE_') === 0) return 'square';
    if (rowId.indexOf('CARD_STD_') === 0) return 'standard';
    if (cfg.cardVersion || cfg.card_version) return normalizeCardVersion(cfg.cardVersion || cfg.card_version);
    if (getCardSourceType(card) === 'video_profile' && String(cfg.cardType || '').toLowerCase() === 'video') return 'video';
    if (cfg.videoCard === true || cfg.videoStorageKind === 'dedicated_video_card' || String(cfg.cardVariant || '').toLowerCase() === 'video_card') return 'video';
    return normalizeCardVersion(cfg.layoutStyle || cfg.layout || 'standard');
  }

  function isCardVersion(card, version) {
    return cardVersionFromCard(card) === normalizeCardVersion(version);
  }

  function findLoadedMyCardByVersion(version) {
    var target = normalizeCardVersion(version);
    var pools = [];
    if (Array.isArray(window.allCards)) pools = pools.concat(window.allCards);
    if (Array.isArray(window.myCards)) pools = pools.concat(window.myCards);
    if (window.currentUserCard) pools.push(window.currentUserCard);
    if (target === 'video') {
      for (var k = 0; k < pools.length; k += 1) {
        var videoRowId = String(getCardRowId(pools[k]) || '').toUpperCase();
        if (videoRowId.indexOf('CARD_VIDEO_') === 0 && isEditableOwnCard(pools[k], target)) return pools[k];
      }
    }
    for (var i = 0; i < pools.length; i += 1) {
      if (pools[i] && isCardVersion(pools[i], target) && isEditableOwnCard(pools[i], target)) return pools[i];
    }
    return null;
  }

  function findLoadedOwnedNonVideoCard() {
    var pools = [];
    if (Array.isArray(window.allCards)) pools = pools.concat(window.allCards);
    if (Array.isArray(window.myCards)) pools = pools.concat(window.myCards);
    if (window.currentUserCard) pools.push(window.currentUserCard);
    for (var i = 0; i < pools.length; i += 1) {
      var card = pools[i];
      if (card && cardVersionFromCard(card) !== 'video' && isEditableOwnCard(card, 'standard')) return card;
    }
    return null;
  }

  function addLoadedMyCard(card) {
    if (!card) return;
    var rowId = getCardRowId(card);
    if (Array.isArray(window.allCards) && rowId && !findLoadedMyCardByRowId(rowId)) window.allCards.unshift(card);
  }

  function setActiveMyCard(card) {
    if (!card) return null;
    currentCardData = card;
    window.currentUserCard = card;
    addLoadedMyCard(card);
    return card;
  }

  async function resolveMyCardVersion(version, createIfMissing) {
    if (typeof window.fetchAPI !== 'function') return null;
    var userIds = getCurrentUserIdCandidates();
    if (!userIds.length) return null;
    var normalizedVersion = normalizeCardVersion(version);
    var failure;
    for (var i = 0; i < userIds.length; i += 1) {
      var userId = userIds[i];
      var res = await window.fetchAPI('resolveMyCardVersion', {
        userId: userId,
        lineUserId: userId,
        version: normalizedVersion,
        layout: versionToLayout(normalizedVersion),
        createIfMissing: !!createIfMissing
      }, true);
      var data = res && (res.data || res);
      if (res && res.error) failure = res;
      var card = data && data.card;
      if (card && !card.error) {
        addLoadedMyCard(card);
        return card;
      }
    }
    if (normalizedVersion === 'video' && createIfMissing && failure) {
      var message = '影音名片暫時無法載入，請稍後再試。';
      if (failure.authRelogin || /missing or invalid LINE token|expired LINE token/i.test(failure.error)) {
        message = 'LINE 登入已失效，請重新登入後再試。';
      } else if (String(failure.error).includes('影音名片權限')) {
        message = '影音名片僅限總管與雙向店家使用。';
      } else if (failure.error === 'Card not found') {
        message = '找不到可編輯的影音名片，請重新開啟「我的名片」。';
      }
      throw Object.assign(new Error(message), { videoOpenMessage: message });
    }
    return null;
  }

  function parseCardConfig(card) {
    var source = card || {};
    var candidates = [
      source.customConfig,
      source.custom_config,
      source.ecardConfig,
      source['\u81ea\u8a02\u540d\u7247\u8a2d\u5b9a'], // 自訂名片設定
      source['\u96fb\u5b50\u540d\u7247\u8a2d\u5b9a'], // 電子名片設定
      source['\u81ea\u8a02\u7248\u9762'],          // 自訂版面
      source['\u540d\u7247\u8a2d\u5b9a']             // 名片設定
    ];
    for (var i = 0; i < candidates.length; i++) {
      var raw = candidates[i];
      if (!raw) continue;
      if (typeof raw === 'object') return cardLinksConfig(raw, source);
      try {
        var parsed = JSON.parse(String(raw));
        if (parsed && typeof parsed === 'object') return cardLinksConfig(parsed, source);
      } catch (e) {}
    }
    var keys = Object.keys(source);
    for (var j = 0; j < keys.length; j++) {
      var value = source[keys[j]];
      if (typeof value !== 'string' || value.indexOf('{') < 0) continue;
      try {
        var inferred = JSON.parse(value);
        if (inferred && typeof inferred === 'object' && (
          Array.isArray(inferred.buttons) ||
          Array.isArray(inferred.footerBtns) ||
          inferred.imgUrl ||
          inferred.imgUrlPortrait ||
          inferred.layoutStyle ||
          inferred.cardType ||
          inferred.title ||
          inferred.desc
        )) {
          return cardLinksConfig(inferred, source);
        }
      } catch (e) {}
    }
    return cardLinksConfig({}, source);
  }

  function canUseMyCardVideoFlow() {
    // Same role aliases as SecurityModule.normalizeRole. The server checks the LINE actor.
    var role = String(window.currentUser?.role || window.userRole || '').trim().toLowerCase();
    return ['admin', '總管', 'store', 'tenant', '店長', '租戶'].includes(role);
  }

  // 首頁「我的名片」和收藏名片共用詳情頁。能編輯收藏資料不代表是本人名片。
  function canOpenOwnCardVideoFromDetail(card) {
    if (!card || card !== window.currentCard || !canUseMyCardVideoFlow() || !canEditCardRecord(card)) return false;
    var source = getCardSourceType(card);
    if (!source && normalizeId(card.lineId || card.line_id || card['LINE ID']) !== getCurrentOwnerUserId()) return false;
    return isEditableOwnCard(card, isCardVersion(card, 'video') ? 'video' : 'standard');
  }

  function updateMyCardVideoButtonState() {
    var allowed = canUseMyCardVideoFlow();
    var btn = $('#btn-open-my-video-card');
    if (btn) {
      btn.hidden = !allowed;
      btn.style.display = allowed ? '' : 'none';
      btn.tabIndex = allowed ? 0 : -1;
      btn.setAttribute('aria-hidden', String(!allowed));
      btn.disabled = !allowed;
      btn.setAttribute('aria-disabled', allowed ? 'false' : 'true');
      btn.title = allowed ? '開啟影音名片' : '影音名片僅限總管與雙向店家';
      btn.className = allowed
        ? 'flex-1 py-2 rounded-lg bg-white text-blue-600 shadow-sm font-bold text-[12px] tracking-tight flex items-center justify-center gap-1 active:scale-95 transition-all'
        : 'flex-1 py-2 rounded-lg bg-slate-200 text-slate-400 font-bold text-[12px] tracking-tight flex items-center justify-center gap-1 cursor-not-allowed opacity-70 transition-all';
    }
    syncMyCardVideoPanelVisibility();
    if (!allowed && typeof updatePreview === 'function') updatePreview();
  }

  function init() {
    bindOnce(document, 'change', 'input[name="my-ecard-layout"]', handleLayoutChange);
    bindOnce(document, 'click', '#btn-add-v1-button', addV1Button);
    bindOnce(document, 'click', '#btn-share-my-card', function(evt) { shareMyCard(evt.currentTarget); });
    bindOnce(document, 'click', '#btn-open-my-wysiwyg-card', function(evt) { openMyCardWysiwyg(evt); });
    bindOnce(document, 'click', '#btn-show-qrcode', showMyQRCode);
    bindOnce(document, 'click', '#edit-card-image-btn', function() {
      var input = $('#edit-card-image-input');
      if (input) input.click();
    });
    bindOnce(document, 'change', '#edit-card-image-input', function(evt) {
      if (typeof window.openMyCardCropper === 'function') {
        window.openMyCardCropper(evt.currentTarget);
      } else if (window.showToast) {
        window.showToast('圖片裁切模組尚未載入', true);
      }
    });
    injectWysiwygButton();
    updateMyCardVideoButtonState();
    setTimeout(updateMyCardVideoButtonState, 300);
    setTimeout(updateMyCardVideoButtonState, 1000);
  }

  function bindOnce(root, eventName, selector, handler) {
    var key = 'mycardBound_' + eventName + '_' + selector;
    if (root[key]) return;
    root[key] = true;
    root.addEventListener(eventName, function(evt) {
      var target = evt.target && evt.target.closest(selector);
      if (target) handler.call(target, evt);
    });
  }

  async function resolveCurrentUserCard(force) {
    var targetVersion = getTargetCardVersion();
    var videoDraft = null;
    if (isWysiwygMyCardRequest() && getMyVideoDraftId()) {
      try {
        videoDraft = await loadMyVideoDraftForDirectEdit();
      } catch (e) {
        console.warn('[mycard] video draft preload failed:', e);
      }
    }

    if (typeof window.loadCardData === 'function') {
      try {
        await window.loadCardData({ render: false, force: !!force, initPanels: false });
      } catch (e) {
        console.warn('[mycard] loadCardData failed:', e);
      }
    }

    if (typeof window.syncUserCardMatch === 'function') {
      window.syncUserCardMatch();
    }

    var requestedRowId = getRequestedMyCardRowId();
    if (!requestedRowId && videoDraft && videoDraft.rowId) requestedRowId = String(videoDraft.rowId || '').trim();
    if (requestedRowId) {
      var requestedCard = findLoadedMyCardByRowId(requestedRowId);
      if (requestedCard) {
        if (isEditableOwnCard(requestedCard, targetVersion) && (!wysiwygState.cfg || isCardVersion(requestedCard, targetVersion))) {
          return setActiveMyCard(requestedCard);
        }
      }
      if (typeof window.fetchAPI === 'function') {
        try {
          var cardRes = await window.fetchAPI('getPublicCardById', { rowId: requestedRowId }, true);
          var card = cardRes && (cardRes.card || cardRes.data || cardRes);
          if (card && !card.error) {
            if (isEditableOwnCard(card, targetVersion) && (!wysiwygState.cfg || isCardVersion(card, targetVersion))) {
              return setActiveMyCard(card);
            }
          }
        } catch (e) {
          console.warn('[mycard] requested card fallback failed:', e);
        }
      }
      if (videoDraft && videoDraft.card) {
        var draftCardRowId = getCardRowId(videoDraft.card);
        if (!draftCardRowId || draftCardRowId === requestedRowId) {
          return setActiveMyCard(videoDraft.card);
        }
      }
    }

    var versionCard = await resolveMyCardVersion(targetVersion, false);
    if (isEditableOwnCard(versionCard, targetVersion)) {
      return setActiveMyCard(versionCard);
    }
    versionCard = findLoadedMyCardByVersion(targetVersion);
    if (isEditableOwnCard(versionCard, targetVersion)) {
      return setActiveMyCard(versionCard);
    }
    if (targetVersion !== 'video') {
      var legacyCard = findLoadedOwnedNonVideoCard();
      if (legacyCard) return setActiveMyCard(legacyCard);
    }
    return null;
  }

  async function load() {
    await refreshCardLinksMode();
    updateMyCardVideoButtonState();
    moduleCore.showLoading(true);

    var emptyState = $('#my-ecard-empty-state');
    var editState = $('#my-ecard-edit-state');

    myVideoModeRequested = isMyCardVideoContext();
    currentCardData = await resolveCurrentUserCard(true);
    if (cardVersionFromCard(currentCardData) !== 'video') myVideoModeRequested = false;

    if (!currentCardData) {
      show(emptyState, true);
      show(editState, false);
      moduleCore.showLoading(false);
      return;
    }

    show(emptyState, false);
    show(editState, true);

    var cfg = parseCardConfig(currentCardData);
    myEcardImgs = {
      landscape: cfg.imgUrl || currentCardData['名片圖檔'] || '',
      portrait: cfg.imgUrlPortrait || '',
      square: cfg.imgUrlSquare || ''
    };
    myEcardPortraitWebImage = cfg.portraitWebImage || null;
    myEcardRatios = {
      landscape: cfg.imgRatioLandscape || '20:13',
      portrait: cfg.imgRatioPortrait || '400:600',
      square: cfg.imgRatioSquare || '1:1'
    };
    myEcardButtons = normalizeMyCardButtons(Array.isArray(cfg.buttons) ? cfg.buttons : cfg.footerBtns);
    myEcardStateLoaded = true;

    var layout = cfg.layoutStyle || 'landscape';
    var radio = $('input[name="my-ecard-layout"][value="' + layout + '"]');
    if (radio) radio.checked = true;

    var imgInput = $('#my-v1-img-url');
    if (imgInput) imgInput.value = myEcardImgs[getLayout()] || '';
    applyVideoConfigToFields(cfg);

    renderButtons();
    updatePreview();
    moduleCore.showLoading(false);
  }

  function hydrateMyECardStateFromCurrentCard() {
    if (!currentCardData) return;
    var cfg = parseCardConfig(currentCardData);
    myEcardImgs = {
      landscape: cfg.imgUrl || currentCardData['名片圖檔'] || '',
      portrait: cfg.imgUrlPortrait || '',
      square: cfg.imgUrlSquare || ''
    };
    myEcardPortraitWebImage = cfg.portraitWebImage || null;
    myEcardRatios = {
      landscape: cfg.imgRatioLandscape || '20:13',
      portrait: cfg.imgRatioPortrait || '400:600',
      square: cfg.imgRatioSquare || '1:1'
    };
    myEcardButtons = normalizeMyCardButtons(Array.isArray(cfg.buttons) ? cfg.buttons : cfg.footerBtns);
    myEcardStateLoaded = true;
    var layout = cfg.layoutStyle || 'landscape';
    var radio = $('input[name="my-ecard-layout"][value="' + layout + '"]');
    if (radio) radio.checked = true;
    var imgInput = $('#my-v1-img-url');
    if (imgInput) imgInput.value = myEcardImgs[getLayout()] || '';
    applyVideoConfigToFields(cfg);
  }

  async function handleLayoutChange() {
    myVideoModeRequested = false;
    myVideoModeSuppressed = true;
    syncCurrentImageInput();
    var version = layoutToCardVersion(getLayout());
    var card = await resolveMyCardVersion(version, false);
    if (!isEditableOwnCard(card, version)) card = findLoadedMyCardByVersion(version);
    if (isEditableOwnCard(card, version) && cardVersionFromCard(card) !== 'video') {
      setActiveMyCard(card);
      hydrateMyECardStateFromCurrentCard();
    }
    var imgInput = $('#my-v1-img-url');
    if (imgInput) imgInput.value = myEcardImgs[getLayout()] || '';
    updateMyCardVideoButtonState();
    updatePreview();
  }

  function focusMyECardSection() {
    var details = document.getElementById('details-my-ecard');
    if (details) {
      details.open = true;
      setTimeout(function() {
        details.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    }
  }

  function isQuicklyMyCardRequest() {
    try {
      var params = new URLSearchParams(window.location.search || '');
      return params.get('quickly') === '1' || params.get('mode') === 'my-card';
    } catch (e) {
      return false;
    }
  }

  function isWysiwygMyCardRequest() {
    try {
      var params = new URLSearchParams(window.location.search || '');
      return params.get('mode') === 'wysiwyg-card' || params.get('edit') === 'wysiwyg-card';
    } catch (e) {
      return false;
    }
  }

  function getRequestedMyCardRowId() {
    try {
      var params = new URLSearchParams(window.location.search || '');
      return String(params.get('rowId') || params.get('cardId') || '').trim();
    } catch (e) {
      return '';
    }
  }

  function findLoadedMyCardByRowId(rowId) {
    var target = String(rowId || '').trim();
    if (!target) return null;
    var pools = [];
    if (Array.isArray(window.allCards)) pools = pools.concat(window.allCards);
    if (Array.isArray(window.myCards)) pools = pools.concat(window.myCards);
    if (window.currentUserCard) pools.push(window.currentUserCard);
    for (var i = 0; i < pools.length; i += 1) {
      var card = pools[i];
      if (card && getCardRowId(card) === target) return card;
    }
    return null;
  }

  function injectWysiwygButton() {
    var editState = document.getElementById('my-ecard-edit-state');
    if (!editState || document.getElementById('btn-open-my-wysiwyg-card')) return;
    var preview = document.getElementById('my-ecard-preview-area');
    var button = document.createElement('button');
    button.id = 'btn-open-my-wysiwyg-card';
    button.type = 'button';
    button.className = 'w-full bg-blue-600 text-white py-3 rounded-xl font-bold text-[13px] shadow-sm active:scale-95 transition-transform flex justify-center items-center gap-2';
    button.innerHTML = '<span class="material-symbols-outlined text-[18px]">touch_app</span> 所見即所得編輯';
    if (preview && preview.parentNode) preview.parentNode.insertBefore(button, preview);
    else editState.insertBefore(button, editState.firstChild);
  }

  function ensureQuicklyPanel() {
    var details = document.getElementById('details-my-ecard');
    if (!details) return null;
    var content = details.querySelector('div.p-5');
    if (!content) return null;
    var panel = document.getElementById('my-ecard-quickly-panel');
    if (panel) return panel;
    panel = document.createElement('div');
    panel.id = 'my-ecard-quickly-panel';
    panel.className = 'rounded-2xl border border-blue-100 bg-blue-50 px-4 py-3 text-[13px] text-blue-800 font-bold leading-relaxed';
    panel.innerHTML =
      '<div class="flex items-start gap-2">' +
        '<span class="material-symbols-outlined text-blue-600 text-[20px] shrink-0">bolt</span>' +
        '<div class="min-w-0">' +
          '<div class="text-blue-900 font-black">quickly 快速編輯</div>' +
          '<div class="mt-1">先補封面圖、介紹文字與按鈕連結；儲存後就沿用原本電子名片分享流程。</div>' +
        '</div>' +
      '</div>';
    content.insertBefore(panel, content.firstChild);
    return panel;
  }

  function openQuicklyMyCard() {
    if (typeof window.goPage === 'function') window.goPage('admin-settings');
    ensureQuicklyPanel();
    focusMyECardSection();
    if (typeof window.initMyECard === 'function') {
      window.initMyECard().then(function() {
        ensureQuicklyPanel();
        focusMyECardSection();
      }).catch(function(e) {
        console.warn('[openQuicklyMyCard] init failed:', e);
      });
    }
  }

  function scheduleQuicklyMyCardOpen() {
    if (!isQuicklyMyCardRequest() && !isWysiwygMyCardRequest()) return;
    if (isWysiwygMyCardRequest() && typeof window.goPage === 'function') {
      try {
        window.goPage('admin-settings');
      } catch (e) {
        console.warn('[mycard] direct wysiwyg goPage failed:', e);
      }
    }
    if (isWysiwygMyCardRequest()) {
      var modal = ensureWysiwygModal();
      modal.classList.remove('hidden');
      var preview = document.getElementById('my-card-wysiwyg-preview');
      if (preview) {
        preview.innerHTML = '<div class="min-h-[70vh] flex items-center justify-center text-center text-slate-300 font-black">名片編輯器載入中...</div>';
      }
    }
    var tries = 0;
    var timer = setInterval(function() {
      tries += 1;
      if (isWysiwygMyCardRequest() && isMyCardVideoEditingMode()) {
        if (modal?.classList.contains('hidden')) return clearInterval(timer);
        if (!moduleAuth.getUserId() || !window.currentUser?.role) {
          if (tries < 60) return;
          clearInterval(timer);
          if (preview) preview.textContent = '尚未取得 LINE 登入資料，請重新開啟影音名片。';
          return;
        }
        if (!canUseMyCardVideoFlow()) {
          clearInterval(timer);
          if (preview) preview.textContent = '影音名片僅限總管與雙向店家使用。';
          return;
        }
      }
      if (typeof window.goPage === 'function' && document.getElementById('details-my-ecard')) {
        clearInterval(timer);
        if (isWysiwygMyCardRequest()) {
          openMyCardWysiwyg();
        } else {
          openQuicklyMyCard();
        }
      } else if (tries > 30) {
        clearInterval(timer);
        if (isWysiwygMyCardRequest()) {
          openMyCardWysiwyg();
        }
      }
    }, 300);
  }

  function getMyVideoUploadContext() {
    if (!isMyCardVideoEditingMode() || !canUseMyCardVideoFlow() || videoCardTextSession) return null;
    return wysiwygState.cfg || currentCardData;
  }

  function matchedMyVideoDimensions(cfg, videoUrl) {
    return window.getVideoCardDimensions?.({ videoUrl: videoUrl, videoDimensions: myVideoDimensions }) ||
      window.getVideoCardDimensions?.(Object.assign({}, cfg, { videoUrl: videoUrl })) || null;
  }

  function applyMyVideoCardMedia(videoUrl, dimensions, poster) {
    var cleanVideoUrl = String(videoUrl || '').trim();
    if (!cleanVideoUrl || !getMyVideoUploadContext()) return false;
    myVideoDimensions = dimensions ? { url: cleanVideoUrl, width: dimensions.width, height: dimensions.height } : null;
    var thumbnailUrl = window.getVideoCardPreview({ videoUrl: cleanVideoUrl, videoDimensions: myVideoDimensions, thumbnailUrl: poster });

    var videoInput = $('#my-v1-video-url');
    var videoToggle = $('#my-v1-video-enabled');
    var imgInput = $('#my-v1-img-url');

    if (videoInput) videoInput.value = cleanVideoUrl;
    if (videoToggle) videoToggle.checked = true;
    myEcardImgs.landscape = thumbnailUrl;
    if (imgInput) imgInput.value = thumbnailUrl;
    if (wysiwygState.cfg) {
      Object.assign(wysiwygState.cfg, {
        cardType: 'video', cardVersion: 'video', layoutStyle: 'landscape', videoUrl: cleanVideoUrl,
        videoDimensions: myVideoDimensions,
        imgUrl: thumbnailUrl, thumbnailUrl: thumbnailUrl, previewUrl: thumbnailUrl
      });
      closeMyCardWysiwygEditor();
      renderMyCardWysiwyg();
    }

    updatePreview();
    return true;
  }

  function getMyVideoDraftId() {
    try {
      var params = new URLSearchParams(window.location.search || '');
      return String(params.get('videoDraft') || params.get('myVideoDraft') || '').trim();
    } catch (e) {
      return '';
    }
  }

  function getDirectLineUserId() {
    try {
      var params = new URLSearchParams(window.location.search || '');
      return String(params.get('lineUserId') || params.get('pt_uid') || params.get('userId') || '').trim();
    } catch (e) {
      return '';
    }
  }

  async function loadMyVideoDraftForDirectEdit() {
    var jobId = getMyVideoDraftId();
    if (!jobId || myVideoDraftCache || typeof window.fetchAPI !== 'function') return myVideoDraftCache;
    var userId = moduleAuth.getUserId() || getDirectLineUserId() || (window.currentUserProfile && window.currentUserProfile.userId) || '';
    var res = await window.fetchAPI('getMyVideoDraft', {
      jobId: jobId,
      userId: userId,
      lineUserId: userId
    }, true);
    var draft = res && (res.data || res);
    if (!draft || res.error || res.success === false) throw new Error((res && res.error) || '影片草稿讀取失敗');
    myVideoDraftCache = draft;
    return draft;
  }

  async function applyMyVideoDraftToWysiwyg(cfg) {
    var jobId = getMyVideoDraftId();
    if (!jobId || myVideoDraftApplied || !cfg || cfg.videoUrl) return cfg;
    myVideoDraftApplied = true;
    if (typeof window.fetchAPI !== 'function') return cfg;
    try {
      var draft = await loadMyVideoDraftForDirectEdit();
      var videoUrl = String(draft.videoUrl || '').trim();
      var thumbnailUrl = window.getVideoCardPreview(draft);
      if (!videoUrl) throw new Error('影片草稿缺少影片網址');
      cfg.cardType = 'video';
      cfg.videoUrl = videoUrl;
      if (thumbnailUrl) {
        cfg.imgUrl = thumbnailUrl;
        cfg.thumbnailUrl = thumbnailUrl;
        cfg.previewUrl = thumbnailUrl;
        myEcardImgs.landscape = thumbnailUrl;
        var imgInput = $('#my-v1-img-url');
        if (imgInput) imgInput.value = thumbnailUrl;
      }
      applyVideoConfigToFields(cfg);
      if (window.showToast) window.showToast('已載入影片，請編輯內容後儲存。');
    } catch (e) {
      console.warn('[mycard] video draft apply failed:', e);
      if (window.showToast) window.showToast('影片草稿讀取失敗：' + (e.message || '請重新輸入我的影片'), true);
    }
    return cfg;
  }

  async function openMyCardDetail(evt) {
    if (evt && evt.preventDefault) evt.preventDefault();
    moduleCore.showLoading(true);
    try {
      currentCardData = await resolveCurrentUserCard(true);
      if (!currentCardData) {
        if (window.showToast) window.showToast('找不到您的名片資料，請先重新整理或建立名片。', true);
        return;
      }
      if (typeof window.openCardDetail === 'function') {
        window.openCardDetail(currentCardData);
      }
    } finally {
      moduleCore.showLoading(false);
    }
  }

  async function openMyCardEntry(evt) {
    if (evt && evt.preventDefault) evt.preventDefault();
    moduleCore.showLoading(true);
    try {
      currentCardData = await resolveCurrentUserCard(true);
      var details = document.getElementById('details-my-ecard');
      if (currentCardData) {
        if (details) details.open = false;
        if (typeof window.openCardDetail === 'function') {
          window.openCardDetail(currentCardData);
        }
        return;
      }
      if (details) {
        if (typeof window.goPage === 'function') window.goPage('admin-settings');
        focusMyECardSection();
        if (typeof window.initMyECard === 'function') {
          window.initMyECard().then(function() {
            focusMyECardSection();
          }).catch(function(e) {
            console.warn('[openMyCardEntry] init setup failed:', e);
          });
        }
      }
      if (window.showToast) window.showToast('請先建立專屬名片');
    } finally {
      moduleCore.showLoading(false);
    }
  }

  function getCardRowId(card) {
    return card && (
      card.rowId ||
      card['rowId'] ||
      card['Row ID'] ||
      card['列號'] ||
      card._rowNumber ||
      card.id ||
      card.cardId ||
      ''
    );
  }

  async function ensureCurrentCardRowId() {
    var rowId = getCardRowId(currentCardData);
    if (rowId) return rowId;

    if (typeof window.loadCardData === 'function') {
      await window.loadCardData({ render: false, initPanels: false });
      if (typeof window.syncUserCardMatch === 'function') window.syncUserCardMatch();
      currentCardData = window.currentUserCard || currentCardData;
      rowId = getCardRowId(currentCardData);
    }

    return rowId;
  }

  function buildMyCardShareUrl(rowId) {
    var cardId = rowId || getCardRowId(currentCardData);
    var referrerId = moduleAuth.getUserId();
    var networkId = window.currentNetworkId || 'admin';
    if (window.buildPointLiffUrl) {
      return window.buildPointLiffUrl({
        shareCardId: cardId,
        ref: referrerId,
        net: networkId
      });
    }

    var liffId = moduleConfig.POINT_LIFF_ID || window.POINT_LIFF_ID || moduleConfig.LIFF_ID;
    var url = 'https://liff.line.me/' + encodeURIComponent(liffId) + '?shareCardId=' + encodeURIComponent(cardId || '');
    if (referrerId) url += '&ref=' + encodeURIComponent(referrerId);
    if (networkId) url += '&net=' + encodeURIComponent(networkId);
    return url;
  }

  function appendShareMode(url) {
    if (!url) return '';
    try {
      var parsed = new URL(url);
      parsed.searchParams.set('share', '1');
      return parsed.toString();
    } catch (e) {
      return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'share=1';
    }
  }

  function appendSendMode(url) {
    if (!url) return '';
    try {
      var parsed = new URL(url);
      parsed.searchParams.delete('share');
      parsed.searchParams.set('action', 'send');
      return parsed.toString();
    } catch (e) {
      return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'action=send';
    }
  }

  function setUrlParam(url, key, value) {
    if (!url) return '';
    try {
      var parsed = new URL(url);
      if (value === null || value === undefined || value === '') parsed.searchParams.delete(key);
      else parsed.searchParams.set(key, value);
      return parsed.toString();
    } catch (e) {
      var separator = url.indexOf('?') >= 0 ? '&' : '?';
      return url + separator + encodeURIComponent(key) + '=' + encodeURIComponent(value || '');
    }
  }

  function buildMyCardWebUrl(rowId) {
    var cardId = rowId || getCardRowId(currentCardData);
    var referrerId = moduleAuth.getUserId();
    var networkId = window.currentNetworkId || 'admin';
    var url = window.location.origin + window.location.pathname + '?webCardId=' + encodeURIComponent(cardId || '');
    if (referrerId) url += '&ref=' + encodeURIComponent(referrerId);
    if (networkId) url += '&net=' + encodeURIComponent(networkId);
    return url;
  }

  function buildMyCardCopyUrls(rowId) {
    var baseUrl = buildMyCardShareUrl(rowId);
    return {
      buttons: baseUrl,
      send: appendSendMode(baseUrl),
      share: appendShareMode(baseUrl),
      web: buildMyCardWebUrl(rowId)
    };
  }

  function copyTextToClipboard(text, fallbackLabel) {
    if (!text) {
      if (window.showToast) window.showToast('沒有可複製的網址', true);
      return Promise.resolve(false);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function() {
        if (window.showToast) window.showToast((fallbackLabel || '網址') + '已複製');
        return true;
      }).catch(function() {
        void window.appPrompt('請複製' + (fallbackLabel || '網址'), text, { title: '複製連結', placeholder: '請複製此連結' });
        return true;
      });
    }
    void window.appPrompt('請複製' + (fallbackLabel || '網址'), text, { title: '複製連結', placeholder: '請複製此連結' });
    return Promise.resolve(true);
  }

  async function copyMyCardUrlVariant(kind) {
    try {
      var rowId = await ensureCurrentCardRowId();
      if (!rowId) throw new Error('找不到名片編號，請先儲存名片');
      var urls = buildMyCardCopyUrls(rowId);
      var labels = {
        buttons: '三按鈕操作網址',
        send: '傳送操作網址',
        share: '分享操作網址',
        web: 'WEB版網址'
      };
      await copyTextToClipboard(urls[kind] || urls.buttons, labels[kind] || '名片網址');
    } catch (e) {
      if (window.showToast) window.showToast(e.message || '複製網址失敗', true);
    }
  }

  function routeFlexHeaderShareToPicker(flexMsg, shareUrl) {
    var actionUrl = appendShareMode(shareUrl);
    if (!flexMsg || !actionUrl) return flexMsg;
    try {
      if (flexMsg.header && Array.isArray(flexMsg.header.contents) && flexMsg.header.contents[0]) {
        var headerItem = flexMsg.header.contents[0];
        var action = headerItem.action || {};
        headerItem.action = headerItem.type === 'button'
          ? { type: 'uri', label: action.label || '分享名片', uri: actionUrl }
          : { type: 'uri', uri: actionUrl };
      }
    } catch (e) {
      console.warn('[routeFlexHeaderShareToPicker] failed:', e);
    }
    return flexMsg;
  }

  async function sharePlainCardLink(shareUrl, cardName) {
    var text = '這是我的數位名片';
    if (cardName) text += '：' + cardName;
    text += '\n' + shareUrl;

    try {
      if (typeof liff !== 'undefined' && liff && liff.isLoggedIn && liff.isLoggedIn() && liff.isApiAvailable && liff.isApiAvailable('shareTargetPicker')) {
        await liff.shareTargetPicker([{ type: 'text', text: text }]);
        if (window.showToast) window.showToast('✅ 已用連結發送名片');
        return true;
      }
    } catch (e) {
      console.warn('[sharePlainCardLink] LIFF text share failed:', e);
    }

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        if (window.showToast) window.showToast('✅ 名片連結已複製');
        return true;
      }
    } catch (e) {
      console.warn('[sharePlainCardLink] Clipboard failed:', e);
    }

    void window.appPrompt('請複製名片連結', shareUrl, { title: '名片連結', placeholder: '請複製此連結' });
    return true;
  }

  function renderButtons() {
    var list = $('#my-v1-buttons-list');
    if (!list) return;

    if (!myEcardButtons.length) {
      list.innerHTML = '<p class="text-[12px] text-slate-400 pb-2">尚未設定任何按鈕</p>';
      return;
    }

    list.innerHTML = myEcardButtons.map(function(button, index) {
      var colorValue = /^#[0-9a-f]{6}$/i.test(button.c || '') ? button.c : '#06C755';
      return '<div class="border-b border-slate-100 pb-4 mb-4 last:border-b-0 last:pb-0 last:mb-0 space-y-3">' +
        '<div class="flex items-center justify-between gap-3">' +
          '<p class="text-[13px] font-black text-slate-700">按鈕 ' + (index + 1) + '</p>' +
          '<button type="button" onclick="window.removeMyV1Button(' + index + ')" class="w-11 h-11 text-red-500 bg-red-50 hover:bg-red-100 rounded-xl shrink-0 transition-colors flex items-center justify-center" aria-label="刪除按鈕">' +
            '<span class="material-symbols-outlined text-[18px]">delete</span>' +
          '</button>' +
        '</div>' +
        '<label class="block">' +
          '<span class="block text-[13px] font-bold text-slate-600 mb-2">按鈕顏色</span>' +
          '<div class="grid grid-cols-[52px_minmax(0,1fr)] gap-3 items-center">' +
            '<input type="color" data-my-v1-button-index="' + index + '" data-my-v1-button-field="c" value="' + escapeHTML(colorValue) + '" class="w-[52px] h-[52px] p-1 cursor-pointer rounded-xl shrink-0 border border-blue-300 bg-white" onchange="window.updateMyV1Button(' + index + ', \'c\', this.value); var next=this.parentElement.querySelector(\'.button-color-text\'); if(next) next.value=this.value;">' +
            '<input type="text" data-my-v1-button-index="' + index + '" data-my-v1-button-field="c" value="' + escapeHTML(button.c || colorValue) + '" placeholder="#06C755" autocomplete="off" spellcheck="false" class="button-color-text min-w-0 w-full text-base font-mono bg-white border border-blue-300 outline-none focus:ring-2 focus:ring-blue-500 rounded-xl px-4 py-3" oninput="window.updateMyV1Button(' + index + ', \'c\', this.value)">' +
          '</div>' +
        '</label>' +
        '<label class="block">' +
          '<span class="block text-[13px] font-bold text-slate-600 mb-2">按鈕文字</span>' +
          '<input type="text" data-my-v1-button-index="' + index + '" data-my-v1-button-field="l" value="' + escapeHTML(button.l || '') + '" placeholder="例如：加入LINE好友" autocomplete="off" class="min-w-0 w-full text-base font-bold bg-white border border-blue-300 outline-none focus:ring-2 focus:ring-blue-500 rounded-xl px-4 py-3" oninput="window.updateMyV1Button(' + index + ', \'l\', this.value)">' +
        '</label>' +
        '<label class="block">' +
          '<span class="block text-[13px] font-bold text-slate-600 mb-2">網址 / 電話 / LINE 連結</span>' +
          '<input type="text" data-my-v1-button-index="' + index + '" data-my-v1-button-field="u" value="' + escapeHTML(button.u || '') + '" placeholder="https://... 或 tel:0927136847" autocomplete="off" autocapitalize="none" spellcheck="false" class="min-w-0 w-full text-base font-mono bg-white border border-blue-300 outline-none focus:ring-2 focus:ring-blue-500 rounded-xl px-4 py-3" oninput="window.updateMyV1Button(' + index + ', \'u\', this.value)">' +
        '</label>' +
        '<div class="grid grid-cols-2 gap-2">' +
          '<button type="button" onclick="window.moveMyV1Button(' + index + ', -1)" ' + (index === 0 ? 'disabled' : '') + ' class="h-11 rounded-xl border border-blue-200 bg-white text-slate-600 flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed active:scale-95 transition-transform"><span class="material-symbols-outlined text-[20px]">keyboard_arrow_up</span></button>' +
          '<button type="button" onclick="window.moveMyV1Button(' + index + ', 1)" ' + (index === myEcardButtons.length - 1 ? 'disabled' : '') + ' class="h-11 rounded-xl border border-blue-200 bg-white text-slate-600 flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed active:scale-95 transition-transform"><span class="material-symbols-outlined text-[20px]">keyboard_arrow_down</span></button>' +
        '</div>' +
      '</div>';
    }).join('');
  }

  function syncButtonEditorDrafts() {
    var list = $('#my-v1-buttons-list');
    if (!list) return;
    $all('#my-v1-buttons-list [data-my-v1-button-index][data-my-v1-button-field]').forEach(function(input) {
      var index = Number(input.getAttribute('data-my-v1-button-index'));
      var field = input.getAttribute('data-my-v1-button-field');
      if (!Number.isInteger(index) || index < 0 || !myEcardButtons[index] || !/^[luc]$/.test(field || '')) return;
      myEcardButtons[index][field] = input.value;
    });
  }

  function addV1Button() {
    syncButtonEditorDrafts();
    myEcardButtons.push({ l: '新按鈕', u: '', c: '#06C755' });
    renderButtons();
    updatePreview();
  }

  function updateButton(index, field, value) {
    if (!myEcardButtons[index]) return;
    myEcardButtons[index][field] = value;
    updatePreview();
  }

  function removeButton(index) {
    syncButtonEditorDrafts();
    myEcardButtons.splice(index, 1);
    renderButtons();
    updatePreview();
  }

  function moveButton(index, direction) {
    syncButtonEditorDrafts();
    var nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= myEcardButtons.length) return;
    var moved = myEcardButtons.splice(index, 1)[0];
    myEcardButtons.splice(nextIndex, 0, moved);
    renderButtons();
    updatePreview();
  }

  function updatePreview() {
    if (videoCardTextSession) return;
    var preview = $('#my-ecard-preview-area');
    if (!preview) return;

    show(preview, true);
    syncCurrentImageInput();
    var layout = getLayout();
    var profile = moduleAuth.getUserProfile() || {};
    var imgUrl = myEcardImgs[layout] || 'https://images.unsplash.com/photo-1616628188550-808682f3926d?w=800&q=80';
    var cfg = parseCardConfig(currentCardData);
    var name = cfg.title || (currentCardData && currentCardData['姓名']) || profile.displayName || '姓名';
    var desc = cfg.desc || fallbackMyCardDescription(currentCardData);
    var color = cfg.descColor || '#666666';
    var align = cfg.descAlign || 'start';
    var ratio = layout === 'portrait' ? (myEcardRatios.portrait || '400:600').replace(':', '/') : (layout === 'square' ? '1/1' : (myEcardRatios.landscape || '20:13').replace(':', '/'));
    var videoUrl = getVideoUrlInput() || cfg.videoUrl || '';
    var videoEnabled = isMyCardVideoEditingMode() && isVideoModeEnabled() && !!videoUrl;
    var videoConfig = Object.assign({}, cfg, { videoUrl: videoUrl, videoDimensions: matchedMyVideoDimensions(cfg, videoUrl), thumbnailUrl: myEcardImgs.landscape || cfg.thumbnailUrl });
    var mediaHtml = videoEnabled
      ? '<video class="w-full object-contain" style="aspect-ratio:auto ' + escapeHTML((window.getVideoCardAspectRatio?.(videoConfig) || ratio).replace(':', '/')) + ';" src="' + escapeHTML(videoUrl) + '" poster="' + escapeHTML(window.getVideoCardPreview(videoConfig)) + '" onloadedmetadata="window.syncVideoCardPlaybackSize?.(this)" controls playsinline muted></video>'
      : '<div class="w-full bg-slate-100 bg-cover bg-center" style="aspect-ratio:' + ratio + ';background-image:url(&quot;' + escapeHTML(imgUrl) + '&quot;);"></div>';
    var buttonHtml = myEcardButtons.map(function(button) {
      return '<div class="block py-3 rounded-xl text-white text-center text-[14px] font-black mb-2.5 shadow-sm" style="background:' + escapeHTML(button.c || '#06C755') + '">' + escapeHTML(button.l || '按鈕') + '</div>';
    }).join('');

    preview.innerHTML =
      '<div class="flex flex-col w-full">' +
      '<div class="flex items-center justify-between gap-3 px-4 py-2 border-b border-slate-100 bg-white">' +
        '<button type="button" data-social-like-button class="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-[12px] font-black text-slate-600 active:scale-95 transition-transform">' +
          '<span class="material-symbols-outlined text-[16px] text-amber-500">thumb_up</span>' +
          '<span data-social-like-count>0</span>' +
        '</button>' +
        '<div class="bg-[#EF4444] text-white text-[12px] font-bold px-4 py-1.5 rounded-full shadow-sm">分享</div>' +
      '</div>' +
      '<div class="relative w-full">' +
        mediaHtml +
      '</div>' +
      '<div class="p-6 text-center">' +
        '<div class="font-black text-[22px] text-slate-800 mb-2">' + escapeHTML(name) + '</div>' +
        '<div class="text-[14px] leading-relaxed" style="color:' + escapeHTML(color) + ';text-align:' + escapeHTML(align) + ';">' + escapeHTML(desc).replace(/\n/g, '<br>') + '</div>' +
      '</div>' +
      (buttonHtml ? '<div class="px-6 ' + (cardLinksEditingV2 ? 'card-links-grid' : '') + '">' + buttonHtml + '</div>' : '') +
    '</div>';
    initMyCardSocialLikeWidget();
  }

  function initMyCardSocialLikeWidget() {
    var card = window.currentUserCard || currentCardData || {};
    var cardId = String(card.rowId || card.cardRowId || card.id || card['rowId'] || '').trim();
    if (cardId && typeof window.initSocialLikeWidget === 'function') {
      setTimeout(function() {
        window.initSocialLikeWidget(cardId, window.currentNetworkId || 'admin');
      }, 0);
    }
  }

  function syncMyPortraitWebImage(cfg) {
    if (window.getCardPortraitWebUrl?.({ imgUrlPortrait: cfg.imgUrlPortrait, portraitWebImage: myEcardPortraitWebImage })) {
      cfg.portraitWebImage = myEcardPortraitWebImage;
    } else if (cfg.portraitWebImage && !window.getCardPortraitWebUrl?.(cfg)) {
      cfg.portraitWebImage = null;
    }
  }

  function setMyUploadImage(url, ratio, webUrl) {
    var _wysiwygModal = document.getElementById('my-card-wysiwyg-modal');
    var wysiwygOpen = !!(wysiwygState && wysiwygState.cfg && _wysiwygModal && !_wysiwygModal.classList.contains('hidden'));
    var layout = wysiwygOpen
      ? normalizeWysiwygLayout(wysiwygState.cfg.layoutStyle || getActiveMyCardLayout())
      : (ratio ? layoutFromImageRatio(ratio, getLayout()) : getLayout());
    var cleanUrl = String(url || '').trim();
    if (!cleanUrl) return;

    selectMyECardLayout(layout);
    myEcardImgs[layout] = cleanUrl;
    if (layout === 'portrait') myEcardPortraitWebImage = webUrl ? { shareUrl: cleanUrl, url: webUrl } : null;
    if (ratio) myEcardRatios[layout] = String(ratio).replace(':', '/');

    var imgInput = $('#my-v1-img-url');
    if (imgInput) imgInput.value = cleanUrl;
    if (wysiwygOpen) {
      wysiwygState.cfg.layoutStyle = layout;
      if (layout === 'portrait') {
        wysiwygState.cfg.imgUrlPortrait = cleanUrl;
        syncMyPortraitWebImage(wysiwygState.cfg);
      } else if (layout === 'square') wysiwygState.cfg.imgUrlSquare = cleanUrl;
      else {
        wysiwygState.cfg.imgUrl = cleanUrl;
        if (currentWysiwygVersion(wysiwygState.cfg) === 'video') {
          wysiwygState.cfg.thumbnailUrl = cleanUrl;
          wysiwygState.cfg.previewUrl = cleanUrl;
        }
      }
      if (layout === 'portrait') wysiwygState.cfg.imgRatioPortrait = String(ratio || '400:600').replace('/', ':');
      else if (layout === 'square') wysiwygState.cfg.imgRatioSquare = '1:1';
      else wysiwygState.cfg.imgRatioLandscape = String(ratio || myEcardRatios.landscape || '20:13').replace('/', ':');
      writeCurrentCardConfig(wysiwygState.cfg);
      renderMyCardWysiwyg();
      var wysiwygImageInput = document.getElementById('my-wysiwyg-image-input');
      if (wysiwygImageInput) wysiwygImageInput.value = cleanUrl;
      closeMyCardWysiwygEditor();
    }
    updatePreview();
  }

  function applyCurrentVersionMediaToConfig(cfg, targetVersion, layout) {
    cfg = cfg || {};
    targetVersion = normalizeCardVersion(targetVersion);
    layout = normalizeWysiwygLayout(layout || versionToLayout(targetVersion));
    if (targetVersion === 'poster') {
      cfg.imgUrlPortrait = myEcardImgs.portrait || cfg.imgUrlPortrait || '';
      cfg.imgRatioPortrait = String(myEcardRatios.portrait || cfg.imgRatioPortrait || '400:600').replace('/', ':');
      syncMyPortraitWebImage(cfg);
    } else if (targetVersion === 'square') {
      cfg.imgUrlSquare = myEcardImgs.square || cfg.imgUrlSquare || '';
      cfg.imgRatioSquare = '1:1';
    } else {
      var landscapeUrl = targetVersion === 'video'
        ? window.getVideoCardPreview(Object.assign({}, cfg, {thumbnailUrl: myEcardImgs.landscape || cfg.thumbnailUrl}))
        : (myEcardImgs.landscape || cfg.imgUrl || '');
      cfg.imgUrl = landscapeUrl;
      cfg.imgRatioLandscape = String(myEcardRatios.landscape || cfg.imgRatioLandscape || '20:13').replace('/', ':');
      if (targetVersion === 'video') {
        cfg.thumbnailUrl = landscapeUrl;
        cfg.previewUrl = landscapeUrl;
      }
    }
    return cfg;
  }
  function activeImageForCardVersion(cfg, version) {
    cfg = cfg || {};
    if (version === 'poster') return cfg.imgUrlPortrait || cfg.imgUrl || '';
    if (version === 'square') return cfg.imgUrlSquare || cfg.imgUrl || '';
    if (version === 'video') return cfg.thumbnailUrl || cfg.previewUrl || cfg.imgUrl || '';
    return cfg.imgUrl || cfg.imgUrlPortrait || cfg.imgUrlSquare || '';
  }

  async function saveMyECardConfig(evt) {
    syncButtonEditorDrafts();
    if (evt && evt.preventDefault) evt.preventDefault();
    if ($('#my-v1-video-url')?.dataset.videoUploading === '1') {
      window.showToast?.('影片上傳中，完成後即可儲存。', true);
      return false;
    }
    if ($('#my-v1-img-url')?.disabled) {
      window.showToast?.('封面圖片上傳中，完成後即可儲存。', true);
      return false;
    }
    var btn = $('#btn-save-my-ecard');
    if (btn && btn.dataset.myEcardSaving === '1') return;
    var originalHtml = btn ? btn.innerHTML : '';
    if (btn) {
      btn.dataset.myEcardSaving = '1';
      btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[18px]">refresh</span> \u5132\u5b58\u4e2d...';
      btn.disabled = true;
    }

    try {
      await checkCardLinksSaveMode();
      // Keep the editor's revision and draft. Refetching here masks stale writes.
      if (!currentCardData) currentCardData = await resolveCurrentUserCard(true);
      if (!currentCardData) throw new Error('\u627e\u4e0d\u5230\u53ef\u5132\u5b58\u7684\u5c08\u5c6c\u540d\u7247');

      syncCurrentImageInput();
      var layout = getActiveMyCardLayout();
      selectMyECardLayout(layout);
      var targetVersion = isMyCardVideoContext() ? 'video' : layoutToCardVersion(layout);
      if (!isCardVersion(currentCardData, targetVersion)) {
        var versionCard = await resolveMyCardVersion(targetVersion, true);
        if (versionCard) {
          setActiveMyCard(versionCard);
        }
      }
      if (targetVersion === 'video' && (!canUseMyCardVideoFlow() || !isEditableOwnCard(currentCardData, 'video') || !isCardVersion(currentCardData, 'video'))) {
        throw new Error('請重新開啟本人的影音名片');
      }
      if (targetVersion !== 'video' && isCardVersion(currentCardData, 'video')) throw new Error('請重新選擇圖片名片');
      var cfg = parseCardConfig(currentCardData);
      if (wysiwygState.cfg && !wysiwygState.recordMode) cfg = Object.assign({}, wysiwygState.cfg);
      cfg.cardVersion = targetVersion;
      cfg.layoutStyle = layout;
      syncVideoConfig(cfg);
      applyCurrentVersionMediaToConfig(cfg, targetVersion, layout);
      cfg.buttons = normalizeMyCardButtonsForSave(myEcardButtons);
      myEcardButtons = cfg.buttons.slice();
      if (targetVersion === 'video' && !cfg.videoUrl) {
        window.showToast?.('請先上傳 MP4 影片', true);
        return false;
      }
      if (targetVersion !== 'video') {
        if (cfg.cardType === 'video') cfg.cardType = 'v1';
        delete cfg.cardVariant;
        delete cfg.videoCard;
        delete cfg.videoStorageKind;
        delete cfg.videoUrl;
        delete cfg.videoDimensions;
        delete cfg.videoPosterUrl;
      }

      var rowId = await ensureCurrentCardRowId();
      if (!rowId) throw new Error('找不到名片編號，請重新整理後再試');
      var activeImageUrl = activeImageForCardVersion(cfg, targetVersion);
      var res = await window.fetchAPI('updateCard', {
        rowId: rowId,
        userId: (window.currentUserProfile && window.currentUserProfile.userId) || '',
        data: {
          '名片圖檔': activeImageUrl,
          '自訂名片設定': JSON.stringify(cfg)
        }
      }, true);
      if (res && !res.error && res.success !== false) {
        var savedCard = res.data || res;
        var rawCfg = savedCard.customConfig || savedCard.custom_config || savedCard['自訂名片設定'] || JSON.stringify(cfg);
        currentCardData['名片圖檔'] = activeImageUrl;
        currentCardData['自訂名片設定'] = rawCfg;
        currentCardData.customConfig = rawCfg;
        currentCardData.custom_config = rawCfg;
        setActiveMyCard(currentCardData);
        wysiwygState.cfg = parseCardConfig(currentCardData);
        if (window.showToast) window.showToast('✅ 專屬名片設定已儲存');
        return true;
      } else {
        throw new Error((res && res.error) || '儲存失敗');
      }
    } catch (e) {
      if (window.showToast) window.showToast('⚠️ 儲存失敗: ' + e.message, true);
      return false;
    } finally {
      if (btn) {
        btn.innerHTML = originalHtml;
        btn.disabled = false;
        delete btn.dataset.myEcardSaving;
      }
    }
  }

  function buildCurrentShareConfig() {
    var cfg = parseCardConfig(currentCardData);
    if (!myEcardStateLoaded && Array.isArray(cfg.buttons)) {
      myEcardButtons = normalizeMyCardButtons(cfg.buttons);
    }
    var liveLayout = { value: getActiveMyCardLayout() };
    syncCurrentImageInput();
    if (liveLayout) {
      var liveVersion = isMyCardVideoContext() ? 'video' : layoutToCardVersion(liveLayout.value || cfg.layoutStyle || 'landscape');
      cfg.cardVersion = liveVersion;
      cfg.layoutStyle = liveLayout.value || cfg.layoutStyle || 'landscape';
      syncVideoConfig(cfg);
      applyCurrentVersionMediaToConfig(cfg, liveVersion, cfg.layoutStyle);
      cfg.buttons = normalizeMyCardButtonsForSave(myEcardButtons);
      myEcardButtons = cfg.buttons.slice();
      if (liveVersion !== 'video') {
        if (cfg.cardType === 'video') cfg.cardType = 'v1';
        delete cfg.cardVariant;
        delete cfg.videoCard;
        delete cfg.videoStorageKind;
        delete cfg.videoUrl;
        delete cfg.videoDimensions;
        delete cfg.videoPosterUrl;
      }
    }
    return cfg;
  }

  function writeCurrentCardConfig(cfg) {
    if (videoCardTextSession) return;
    if (!currentCardData || !cfg) return;
    var raw = JSON.stringify(cfg);
    currentCardData.customConfig = raw;
    currentCardData.custom_config = raw;
    currentCardData['自訂名片設定'] = raw;
    if (!wysiwygState.recordMode) window.currentUserCard = currentCardData;
  }

  function getWysiwygConfig() {
    var cfg = buildCurrentShareConfig();
    var profile = moduleAuth.getUserProfile() || {};
    var name = readCardValue(currentCardData, ['name', '姓名', 'displayName']) || profile.displayName || '';
    var desc = fallbackMyCardDescription(currentCardData) || '';
    cfg.title = String(cfg.title || name || '').trim();
    cfg.desc = String(cfg.desc || desc || '').trim();
    cfg.layoutStyle = cfg.layoutStyle || getLayout();
    cfg.imgUrl = cfg.imgUrl || myEcardImgs.landscape || '';
    cfg.imgUrlPortrait = cfg.imgUrlPortrait || myEcardImgs.portrait || '';
    cfg.imgUrlSquare = cfg.imgUrlSquare || myEcardImgs.square || '';
    cfg.imgRatioLandscape = cfg.imgRatioLandscape || '20:13';
    cfg.imgRatioPortrait = cfg.imgRatioPortrait || '400:600';
    cfg.imgRatioSquare = cfg.imgRatioSquare || '1:1';
    cfg.descAlign = cfg.descAlign || 'start';
    cfg.descColor = cfg.descColor || '#666666';
    cfg.buttons = Array.isArray(myEcardButtons) && myEcardButtons.length
      ? normalizeMyCardButtons(myEcardButtons)
      : normalizeMyCardButtons(Array.isArray(cfg.buttons) ? cfg.buttons : cfg.footerBtns);
    if (!cfg.buttons.length && !wysiwygState.recordMode && !cardLinksEditingV2) cfg.buttons = autoMyCardButtons(currentCardData);
    myEcardButtons = cfg.buttons.slice();
    return cfg;
  }

  function currentWysiwygImage(cfg) {
    if (currentWysiwygVersion(cfg) === 'video') return cfg.thumbnailUrl || cfg.previewUrl || cfg.imgUrl || cfg.videoPosterUrl || myEcardImgs.landscape || '';
    var layout = normalizeWysiwygLayout(cfg.layoutStyle || getLayout());
    if (layout === 'portrait') return cfg.imgUrlPortrait || cfg.imgUrl || myEcardImgs.portrait || '';
    if (layout === 'square') return cfg.imgUrlSquare || cfg.imgUrl || myEcardImgs.square || '';
    return cfg.imgUrl || myEcardImgs.landscape || '';
  }

  function normalizeWysiwygLayout(layout) {
    if (layout === 'portrait' || layout === 'giga') return 'portrait';
    if (layout === 'square' || layout === '1:1') return 'square';
    return 'landscape';
  }

  function wysiwygLayoutRatio(layout, cfg) {
    layout = normalizeWysiwygLayout(layout);
    if (layout === 'portrait') return String((cfg && cfg.imgRatioPortrait) || '400:600').replace(':', '/');
    if (layout === 'square') return '1/1';
    return String((cfg && cfg.imgRatioLandscape) || '20:13').replace(':', '/');
  }

  function currentWysiwygVersion(cfg) {
    if (isMyCardVideoEditingMode() && cfg && (cfg.cardType === 'video' || cfg.videoCard === true || cfg.cardVersion === 'video' || cfg.videoStorageKind === 'dedicated_video_card')) return 'video';
    return layoutToCardVersion(normalizeWysiwygLayout((cfg && cfg.layoutStyle) || getLayout()));
  }

  function renderWysiwygLayoutSelector(cfg, inModal) {
    var current = currentWysiwygVersion(cfg);
    if (current === 'video') return '';
    var options = [
      { value: 'landscape', label: '標準' },
      { value: 'portrait', label: '滿版' },
      { value: 'square', label: '正方' }
    ];
    var showVideo = wysiwygState.recordMode ? canOpenOwnCardVideoFromDetail(currentCardData) : canUseMyCardVideoFlow();
    if (showVideo) options.push({ value: 'video', label: '影音' });
    var wrapClass = inModal ? 'space-y-2' : 'max-w-[390px] mx-auto mb-3';
    var labelClass = inModal ? 'text-[13px] font-black text-slate-600' : 'text-[12px] font-black text-slate-300 mb-2';
    var shellClass = inModal ? 'grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1' : 'grid grid-cols-3 gap-1 rounded-2xl bg-white/10 p-1';
    if (options.length === 4) shellClass = shellClass.replace('grid-cols-3', 'grid-cols-4');
    var html = '<div class="' + wrapClass + '">' +
      '<div class="' + labelClass + '">名片版型</div>' +
      '<div class="' + shellClass + '">';
    html += options.map(function(option) {
      var optionVersion = option.value === 'video' ? 'video' : layoutToCardVersion(option.value);
      var active = optionVersion === current;
      var cls = active
        ? 'bg-white text-blue-600 shadow-sm'
        : (inModal ? 'text-slate-500' : 'text-slate-300');
      return '<button type="button" onclick="window.setMyCardWysiwygLayout(\'' + option.value + '\')" class="min-h-[42px] rounded-xl px-2 text-[12px] font-black active:scale-95 ' + cls + '">' + option.label + '</button>';
    }).join('');
    return html + '</div></div>';
  }

  async function setMyCardWysiwygLayout(layout) {
    var cfg = wysiwygState.cfg;
    if (!cfg) return;
    if (layout === 'video') {
      return openMyCardVideoFlow();
    }
    videoOpenSequence++;
    myVideoModeRequested = false;
    myVideoModeSuppressed = true;
    layout = normalizeWysiwygLayout(layout);
    var version = layoutToCardVersion(layout);
    if (!wysiwygState.recordMode) {
      var card = await resolveMyCardVersion(version, false);
      if (!isEditableOwnCard(card, version)) card = findLoadedMyCardByVersion(version);
      if (isEditableOwnCard(card, version) && cardVersionFromCard(card) !== 'video') {
        setActiveMyCard(card);
        hydrateMyECardStateFromCurrentCard();
        cfg = parseCardConfig(card);
        wysiwygState.cfg = cfg;
      }
    }
    cfg.layoutStyle = layout;
    cfg.cardVersion = version;
    if (cfg.cardType === 'video') cfg.cardType = 'v1';
    delete cfg.cardVariant;
    delete cfg.videoCard;
    delete cfg.videoStorageKind;
    delete cfg.videoUrl;
    delete cfg.videoPosterUrl;
    if (layout === 'portrait') cfg.imgRatioPortrait = cfg.imgRatioPortrait || '400:600';
    if (layout === 'square') cfg.imgRatioSquare = cfg.imgRatioSquare || '1:1';
    if (layout === 'landscape') cfg.imgRatioLandscape = cfg.imgRatioLandscape || '20:13';
    selectMyECardLayout(layout);
    var imgInput = $('#my-v1-img-url');
    if (imgInput) imgInput.value = currentWysiwygImage(cfg);
    writeCurrentCardConfig(cfg);
    updateMyCardVideoButtonState();
    updatePreview();
    renderMyCardWysiwyg();
    if (wysiwygState.field === 'image') renderWysiwygEditor('image', wysiwygState.buttonIndex);
  }

  function renderMyCardCopyUrlPanelHtml() {
    return '<div class="max-w-[390px] mx-auto mt-3 rounded-2xl border border-white/10 bg-white/5 p-3 text-left">' +
      '<div class="text-[12px] font-black text-slate-200 mb-2">網址取用資訊</div>' +
      '<div class="grid grid-cols-2 gap-2">' +
        '<button type="button" onclick="window.copyMyCardUrlVariant(\'buttons\')" class="rounded-xl bg-white/10 px-3 py-2.5 text-[12px] font-black text-white active:scale-95">三按鈕操作</button>' +
        '<button type="button" onclick="window.copyMyCardUrlVariant(\'send\')" class="rounded-xl bg-white/10 px-3 py-2.5 text-[12px] font-black text-white active:scale-95">傳送操作</button>' +
        '<button type="button" onclick="window.shareMyCard(this, { currentEditor: true })" class="rounded-xl bg-white/10 px-3 py-2.5 text-[12px] font-black text-white active:scale-95">分享名片</button>' +
        '<button type="button" onclick="window.copyMyCardUrlVariant(\'web\')" class="rounded-xl bg-white/10 px-3 py-2.5 text-[12px] font-black text-white active:scale-95">WEB版網址</button>' +
      '</div>' +
    '</div>';
  }

  async function openMyCardVideoFlow(evt, detailCard) {
    if (evt && evt.preventDefault) evt.preventDefault();
    var sourceCard = wysiwygState.recordMode ? currentCardData : detailCard;
    if ((wysiwygState.recordMode || detailCard) && !canOpenOwnCardVideoFromDetail(sourceCard)) return;
    if (!canUseMyCardVideoFlow()) {
      window.showToast?.('影音名片僅限總管與雙向店家使用。', true);
      return;
    }
    var sequence = ++videoOpenSequence;
    var previous = currentCardData;
    var owner = getCurrentOwnerUserId();
    var isCurrent = function() {
      return sequence === videoOpenSequence && !videoCardTextSession && owner === getCurrentOwnerUserId() &&
        (sourceCard ? canOpenOwnCardVideoFromDetail(sourceCard) : !wysiwygState.recordMode && canUseMyCardVideoFlow());
    };
    try {
      var videoCard = await resolveMyCardVersion('video', true);
      if (!isCurrent() || currentCardData !== previous) return;
      if (!isEditableOwnCard(videoCard, 'video') || !isCardVersion(videoCard, 'video')) throw new Error('影音名片尚未就緒');
      var returnCard = sourceCard || previous;
      if (returnCard && !isCardVersion(returnCard, 'video')) videoReturnCard = returnCard;
      closeMyCardWysiwygEditor();
      wysiwygState.recordMode = false;
      myVideoModeRequested = true;
      myVideoModeSuppressed = false;
      setActiveMyCard(videoCard);
      syncMyCardVideoPanelVisibility();
      return openMyCardWysiwyg(evt, videoCard, { isCurrent: isCurrent });
    } catch (e) {
      if (isCurrent()) window.showToast?.(e?.videoOpenMessage || '影音名片暫時無法載入，請稍後再試。', true);
    }
  }

  async function openMyCardWysiwyg(evt, resolvedCard, options) {
    var editorCurrent=options && typeof options.isCurrent==='function'?options.isCurrent:function(){return true;};
    if(!editorCurrent())return;
    if (evt && evt.preventDefault) evt.preventDefault();
    wysiwygState.recordMode = false;
    var directWysiwyg = isWysiwygMyCardRequest();
    if (directWysiwyg) ensureWysiwygModal().classList.remove('hidden');
    else moduleCore.showLoading(true);
    try {
      await refreshCardLinksMode();
      if(!editorCurrent())return;
      if (isMyCardVideoEditingMode() && !canUseMyCardVideoFlow()) throw new Error('影音名片僅限總管與雙向店家使用');
      var selectedCard = resolvedCard || await resolveCurrentUserCard(true);
      if (!editorCurrent()) return;
      currentCardData = selectedCard;
      if (!currentCardData && isMyCardVideoEditingMode() && canUseMyCardVideoFlow()) {
        var newVideoCard = await resolveMyCardVersion('video', true);
        if (editorCurrent() && isEditableOwnCard(newVideoCard, 'video')) setActiveMyCard(newVideoCard);
      }
      if (isMyCardVideoEditingMode() && currentCardData && (!isEditableOwnCard(currentCardData, 'video') || !isCardVersion(currentCardData, 'video'))) {
        throw new Error('請重新開啟本人的影音名片');
      }
      if(!editorCurrent())return;
      if (!currentCardData) {
        var preview = document.getElementById('my-card-wysiwyg-preview');
        if (directWysiwyg && preview) {
          preview.innerHTML = '<div class="min-h-[60vh] flex items-center justify-center p-6 text-center text-red-300 font-black leading-relaxed">找不到可編輯的專屬名片。請先回首頁確認名片存在，再重新點開編輯連結。</div>';
        }
        if (window.showToast) window.showToast('找不到可編輯的專屬名片，請先建立名片', true);
        return;
      }
      myEcardStateLoaded = false;
      hydrateMyECardStateFromCurrentCard();
      syncMyCardVideoPanelVisibility();
      wysiwygState.cfg = await applyMyVideoDraftToWysiwyg(getWysiwygConfig());
      if(!editorCurrent())return;
      writeCurrentCardConfig(wysiwygState.cfg);
      ensureWysiwygModal().classList.remove('hidden');
      renderMyCardWysiwyg();
    } catch (e) {
      console.warn('[mycard] open wysiwyg failed:', e);
      var errorPreview = document.getElementById('my-card-wysiwyg-preview');
      if (directWysiwyg && errorPreview) {
        var reason = escapeHTML(e && e.message ? e.message : '未知錯誤');
        errorPreview.innerHTML = '<div class="min-h-[60vh] flex items-center justify-center p-6 text-center text-red-300 font-black leading-relaxed">名片編輯器載入失敗<br><span class="text-[13px] text-red-200">' + reason + '</span></div>';
      }
      if (window.showToast) window.showToast(e?.videoOpenMessage || '名片編輯器載入失敗', true);
    } finally {
      if (!directWysiwyg) moduleCore.showLoading(false);
    }
  }

  function canEditCardRecord(card) {
    return !!(card && typeof window.canEditCardRecord === 'function' && window.canEditCardRecord(card));
  }

  async function openCardRecordWysiwyg(card, evt) {
    videoOpenSequence++;
    if (evt && evt.preventDefault) evt.preventDefault();
    if (!canEditCardRecord(card)) {
      if (window.showToast) window.showToast('此名片已認領，您目前沒有編輯權限', true);
      return;
    }
    if (!getCardRowId(card)) {
      if (window.showToast) window.showToast('找不到名片編號，請重新整理後再試', true);
      return;
    }

    const panel = window.getCollectedCardOverlayHost?.();
    await refreshCardLinksMode();
    if (panel && (window.getCollectedCardOverlayHost?.() !== panel || window.currentCard !== card)) return;
    currentCardData = card;
    window.currentCard = card;
    wysiwygState.recordMode = true;
    myEcardStateLoaded = false;
    hydrateMyECardStateFromCurrentCard();
    var storedConfig = parseCardConfig(card);
    if (!Array.isArray(storedConfig.buttons) && !Array.isArray(storedConfig.footerBtns)) {
      myEcardButtons = window.buildRecognizedCardButtons(card);
    }
    wysiwygState.cfg = getWysiwygConfig();
    writeCurrentCardConfig(wysiwygState.cfg);
    const modal = ensureWysiwygModal();
    if (panel && modal.parentElement !== panel) {
      panel.appendChild(modal);
      panel.addEventListener('close', () => {
        closeMyCardWysiwyg();
        modal.remove();
      }, { once:true });
    }
    modal.classList.remove('hidden');
    renderMyCardWysiwyg();
  }

  function setMyCardWysiwygAlign(align) {
    if (!wysiwygState.cfg) return;
    var descInput = document.getElementById('my-wysiwyg-desc-input');
    if (descInput) wysiwygState.cfg.desc = String(descInput.value || '').trim();
    var colorInput = document.getElementById('my-wysiwyg-desc-color');
    if (colorInput) wysiwygState.cfg.descColor = safeCssColor(colorInput.value, '#666666');
    wysiwygState.cfg.descAlign = align === 'left' ? 'start' : (align === 'right' ? 'end' : (align || 'center'));
    renderWysiwygEditor('desc');
  }

  function ensureWysiwygStyleV2() {
    if (document.getElementById('my-card-wysiwyg-style-v2')) return;
    var style = document.createElement('style');
    style.id = 'my-card-wysiwyg-style-v2';
    style.textContent = [
      '.my-wysiwyg-target{position:relative;border:2px dashed rgba(0,185,0,.55);border-radius:12px;cursor:pointer;transition:background-color .18s,border-color .18s,box-shadow .18s;}',
      '.my-wysiwyg-target:hover,.my-wysiwyg-target:active{background-color:rgba(0,185,0,.10);border-color:#00b900;box-shadow:0 0 0 4px rgba(0,185,0,.08);}',
      '.my-wysiwyg-edit-icon{position:absolute;top:-10px;right:-10px;width:28px;height:28px;border-radius:999px;background:#00b900;color:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 8px 20px rgba(15,23,42,.22);pointer-events:none;z-index:5;}',
      '.my-wysiwyg-edit-icon .material-symbols-outlined{font-size:17px;line-height:1;}',
      '.my-wysiwyg-card-shell{max-width:390px;margin:0 auto 24px;border-radius:18px;overflow:hidden;background:#fff;border:1px solid #dbe3ef;box-shadow:0 18px 40px rgba(15,23,42,.20);}',
      '.my-wysiwyg-modal-pop{animation:myWysiwygPop .18s ease-out;}',
      '@keyframes myWysiwygPop{from{transform:scale(.96);opacity:.2}to{transform:scale(1);opacity:1}}'
    ].join('');
    document.head.appendChild(style);
  }

  function ensureWysiwygModal() {
    var modal = document.getElementById('my-card-wysiwyg-modal');
    if (modal) {
      ensureWysiwygStyleV2();
      return modal;
    }
    ensureWysiwygStyleV2();
    modal = document.createElement('div');
    modal.id = 'my-card-wysiwyg-modal';
    modal.className = 'hidden fixed inset-0 z-[2100] bg-[#1A1B1E] text-white';
    modal.innerHTML =
      '<div class="h-full flex flex-col">' +
        '<div class="shrink-0 bg-[#1A1B1E]/95 border-b border-white/10 px-4 py-3 flex items-center justify-between">' +
          '<div>' +
            '<div class="text-[12px] font-black text-green-400">WYSIWYG</div>' +
            '<h3 class="text-lg font-black text-white">所見即所得編輯</h3>' +
          '</div>' +
          '<div class="flex items-center gap-2">' +
            '<button type="button" onclick="window.saveMyCardWysiwyg(this)" class="h-10 px-4 rounded-full bg-[#06C755] text-white text-[14px] font-black active:scale-95">儲存</button>' +
            '<button type="button" onclick="window.closeMyCardWysiwyg()" class="w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center active:scale-95"><span class="material-symbols-outlined">close</span></button>' +
          '</div>' +
        '</div>' +
        '<div class="flex-1 overflow-y-auto px-3 py-5 bg-[#1A1B1E]">' +
          '<div id="my-card-wysiwyg-preview"></div>' +
        '</div>' +
        '<div class="shrink-0 border-t border-white/10 bg-[#1A1B1E] px-4 py-3 text-center text-[12px] font-bold text-slate-300">點圖片、文字或按鈕即可直接修改。</div>' +
      '</div>' +
      '<div id="my-card-wysiwyg-editor-modal" class="hidden fixed inset-0 z-[2110] bg-black/75 backdrop-blur-sm px-4 py-6 items-center justify-center">' +
        '<div class="my-wysiwyg-modal-pop w-full max-w-sm rounded-[24px] bg-white text-slate-900 p-5 shadow-2xl" style="max-height:calc(100dvh - 3rem);overflow-y:auto;">' +
          '<div class="flex items-center justify-between gap-3 border-b border-slate-100 pb-3 mb-4">' +
            '<h3 id="my-card-wysiwyg-editor-title" class="text-lg font-black"></h3>' +
            '<button type="button" onclick="window.closeMyCardWysiwygEditor()" class="w-9 h-9 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center active:scale-95"><span class="material-symbols-outlined">close</span></button>' +
          '</div>' +
          '<div id="my-card-wysiwyg-editor-body"></div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);
    return modal;
  }

  function videoCardTextCurrent(session) {
    try { return videoCardTextSession === session && !session.closed && session.isCurrent() === true; }
    catch (error) { return false; }
  }

  function videoCardTextStatus(message) {
    var status = document.getElementById('my-video-card-text-status');
    if (status) status.textContent = message || '';
  }

  function closeVideoCardTextSession(session, force) {
    if (videoCardTextSession !== session || session.closed || (session.busy && !force)) return false;
    session.closed = true;
    clearInterval(session.timer);
    closeMyCardWysiwygEditor();
    videoCardTextSession = null;
    wysiwygState = session.previousState;
    session.modal.classList.add('hidden');
    var preview = document.getElementById('my-card-wysiwyg-preview');
    if (preview) preview.innerHTML = session.previousPreview;
    var heading = session.modal.querySelector('h3');
    if (heading) heading.textContent = session.previousHeading;
    if (session.hint) session.hint.textContent = session.previousHint;
    var panel = document.getElementById('my-card-wysiwyg-editor-body');
    if (panel) panel.replaceChildren();
    if (typeof session.onClose === 'function') session.onClose();
    return true;
  }

  function renderVideoCardTextCanvas() {
    var session = videoCardTextSession;
    if (!session || !videoCardTextCurrent(session)) return;
    var cfg = session.cfg, preview = document.getElementById('my-card-wysiwyg-preview');
    if (!preview) return;
    preview.innerHTML = '<div class="my-wysiwyg-card-shell" data-video-card-text-canvas>' +
      '<video class="w-full bg-slate-100" style="display:block;width:100%;aspect-ratio:9/16;object-fit:contain" src="' + escapeAttr(cfg.videoUrl) + '" poster="' + escapeAttr(cfg.thumbnailUrl) + '" controls playsinline></video>' +
      '<div class="p-5 text-center"><button type="button" data-video-card-text-title onclick="window.editMyCardWysiwygField(\'title\')" class="my-wysiwyg-target block w-full rounded-xl px-3 py-3 font-black text-[22px] text-slate-800" style="overflow-wrap:anywhere">' + escapeHTML(cfg.title) + '</button>' +
      '<button type="button" data-video-card-text-desc onclick="window.editMyCardWysiwygField(\'desc\')" class="my-wysiwyg-target block w-full mt-3 rounded-xl px-3 py-3 text-[15px] leading-relaxed whitespace-pre-wrap text-slate-600" style="white-space:pre-wrap;overflow-wrap:anywhere;text-align:left">' + escapeHTML(cfg.desc) + '</button></div>' +
      '<div class="px-5 pb-5">' + cfg.buttons.map(function(button) { return '<div class="rounded-xl py-3 mb-2 text-center text-white font-black" style="background:' + escapeAttr(safeCssColor(button.c, '#087657')) + '">' + escapeHTML(button.l || button.label || '') + '</div>'; }).join('') + '</div></div>' +
      '<p class="text-center text-[12px] text-slate-300">點標題或說明修改；影片、加入與分享流程維持原設定。儲存後才會更新。</p>' +
      (typeof session.onShare === 'function' ? '<button type="button" data-video-card-text-share onclick="window.shareVideoCardTextEditor(this)" class="block mx-auto mt-3 rounded-xl bg-[#087657] text-white font-black px-5 py-3">分享已儲存的影音名片</button>' : '') +
      '<p id="my-video-card-text-status" role="status" aria-live="polite" class="text-center text-[13px] text-slate-200 mt-3" style="white-space:pre-wrap"></p>';
  }

  function openVideoCardTextEditor(options) {
    options = options || {};
    if (typeof options.isCurrent !== 'function' || typeof options.onSave !== 'function' || options.isCurrent() !== true) throw new Error('登入或編輯頁面已變更，請重新開啟');
    if (videoCardTextSession) {
      if (videoCardTextSession.busy) throw new Error('資料正在儲存，請稍候');
      closeVideoCardTextSession(videoCardTextSession, true);
    }
    var modal = ensureWysiwygModal();
    if (!modal.classList.contains('hidden')) throw new Error('請先關閉目前的名片編輯器');
    var heading = modal.querySelector('h3'), hint = modal.firstElementChild && modal.firstElementChild.lastElementChild;
    var session = {
      cfg: {title:String(options.title || ''),desc:String(options.desc || ''),videoUrl:String(options.videoUrl || ''),thumbnailUrl:String(options.thumbnailUrl || ''),buttons:(Array.isArray(options.buttons)?options.buttons:[]).map(function(button) { return {l:String(button.l || button.label || ''),c:safeCssColor(button.c || button.color, '#087657')}; })},
      modal:modal, previousState:wysiwygState, previousPreview:document.getElementById('my-card-wysiwyg-preview').innerHTML,
      previousHeading:heading && heading.textContent || '',hint:hint,previousHint:hint && hint.textContent || '',
      isCurrent:options.isCurrent,onSave:options.onSave,onShare:options.onShare,onClose:options.onClose,busy:false,closed:false
    };
    videoCardTextSession = session;
    wysiwygState = {cfg:session.cfg,field:'',buttonIndex:-1,recordMode:false};
    if (heading) heading.textContent = '人脈島影音名片';
    if (hint) hint.textContent = '只修改標題與說明，使用原影片名片編輯方式。';
    modal.classList.remove('hidden');
    renderVideoCardTextCanvas();
    session.timer = setInterval(function() { if (!videoCardTextCurrent(session)) closeVideoCardTextSession(session, true); }, 500);
    return {close:function() { return closeVideoCardTextSession(session, true); }};
  }

  async function saveVideoCardTextSession(session, button) {
    if (!videoCardTextCurrent(session) || session.busy) return false;
    var data = {title:session.cfg.title.trim(),desc:session.cfg.desc.trim()};
    if (!data.title || data.title.length > 80 || !data.desc || data.desc.length > 800) {
      videoCardTextStatus('標題請填1～80字，說明請填1～800字。'); return false;
    }
    session.busy = true;
    if (button) button.disabled = true;
    videoCardTextStatus('儲存中…');
    try {
      await session.onSave(data);
      if (!videoCardTextCurrent(session)) return false;
      session.busy = false;
      closeVideoCardTextSession(session, true);
      return true;
    } catch (error) {
      if (videoCardTextCurrent(session)) videoCardTextStatus((error && error.message || '儲存失敗') + ' 草稿仍保留，請核對後再試。');
      return false;
    } finally {
      session.busy = false;
      if (button && button.isConnected) button.disabled = false;
    }
  }

  window.shareVideoCardTextEditor = async function(button) {
    var session = videoCardTextSession;
    if (!session || !videoCardTextCurrent(session) || session.busy || typeof session.onShare !== 'function') return false;
    session.busy = true;
    if (button) button.disabled = true;
    try { await session.onShare(); return videoCardTextCurrent(session); }
    catch (error) { if (videoCardTextCurrent(session)) videoCardTextStatus(error && error.message || '分享暫時無法完成'); return false; }
    finally { session.busy = false; if (button && button.isConnected) button.disabled = false; }
  };

  function renderMyCardWysiwyg() {
    if (videoCardTextSession) return renderVideoCardTextCanvas();
    var preview = document.getElementById('my-card-wysiwyg-preview');
    if (!preview || !wysiwygState.cfg) return;
    var cfg = wysiwygState.cfg;
    var activeVersion = currentWysiwygVersion(cfg);
    var layout = activeVersion === 'video' ? 'landscape' : (cfg.layoutStyle || getLayout());
    var ratio = wysiwygLayoutRatio(layout, cfg);
    var shareImgUrl = currentWysiwygImage(cfg);
    var webImgUrl = layout === 'portrait' ? window.getCardPortraitWebUrl?.(cfg) : '';
    var imgUrl = webImgUrl || shareImgUrl;
    var buttons = Array.isArray(cfg.buttons) ? cfg.buttons : [];
    var displayDesc = cfg.desc || fallbackMyCardDescription(currentCardData);
    var isVideoEditor = activeVersion === 'video';
    var hasVideo = !!cfg.videoUrl && (cfg.cardType === 'video' || isVideoEditor);
    var videoRatio = (window.getVideoCardAspectRatio?.(cfg) || ratio).replace(':', '/');
    var fallbackImg = 'https://placehold.co/800x520?text=Cover';
    var heroMediaHtml = isVideoEditor || hasVideo
      ? (hasVideo
        ? '<video class="block w-full object-cover" style="aspect-ratio:auto ' + escapeAttr(videoRatio) + ';" src="' + escapeAttr(cfg.videoUrl) + '" poster="' + escapeAttr(window.getVideoCardPreview?.(cfg) || shareImgUrl) + '" onloadedmetadata="window.syncVideoCardPlaybackSize?.(this)" controls playsinline preload="metadata"></video>'
        : '<div class="min-h-28 grid place-items-center text-slate-500 text-sm">請上傳 MP4 影片</div>')
      : '<img src="' + escapeAttr(imgUrl || fallbackImg) + '" data-cover-fallback="' + escapeAttr(webImgUrl && shareImgUrl ? shareImgUrl : fallbackImg) + '" class="w-full bg-slate-100" style="' + (wysiwygState.recordMode ? 'display:block;width:100%;height:auto;object-fit:contain;' : 'object-fit:cover;aspect-ratio:' + escapeAttr(ratio) + ';') + '" onerror="this.onerror=null;this.src=this.dataset.coverFallback;">';
    var buttonHtml = buttons.map(function(button, index) {
      return '<button type="button" onclick="window.editMyCardWysiwygButton(' + index + ')" class="my-wysiwyg-target w-full py-3 rounded-xl text-white text-center text-[15px] font-black mb-2.5 shadow-sm active:scale-95" style="background:' + escapeAttr(safeCssColor(button.c, '#06C755')) + '">' +
        '<span class="my-wysiwyg-edit-icon"><span class="material-symbols-outlined">link</span></span>' +
        escapeHTML(button.l || '按鈕') +
      '</button>';
    }).join('');
    preview.innerHTML =
      renderWysiwygLayoutSelector(cfg, false) +
      '<div class="my-wysiwyg-card-shell">' +
        '<div class="flex items-center justify-between gap-3 px-4 py-2 border-b border-slate-100 bg-white">' +
          '<button type="button" data-social-like-button class="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-[12px] font-black text-slate-600 active:scale-95 transition-transform">' +
            '<span class="material-symbols-outlined text-[16px] text-amber-500">thumb_up</span>' +
            '<span data-social-like-count>0</span>' +
          '</button>' +
          '<button type="button" data-my-card-wysiwyg-share onclick="window.shareMyCard(this, { currentEditor: true })" class="bg-red-500 text-white text-[12px] font-black px-4 py-1.5 rounded-full shadow-sm active:scale-95 transition-transform">分享</button>' +
        '</div>' +
        '<div class="relative">' +
          (isVideoEditor ? heroMediaHtml +
            '<button type="button" onclick="window.editMyCardWysiwygField(\'image\')" class="block mx-auto my-3 px-4 py-2 min-h-11 rounded-xl bg-emerald-700 text-white text-sm font-bold">上傳 MP4 影片</button>' :
          hasVideo ? heroMediaHtml : '<button type="button" onclick="window.editMyCardWysiwygField(\'image\')" class="my-wysiwyg-target block w-full text-left active:opacity-90 rounded-none border-0">' +
            '<span class="my-wysiwyg-edit-icon" style="top:12px;right:12px;"><span class="material-symbols-outlined">image</span></span>' +
            heroMediaHtml +
          '</button>') +
        '</div>' +
        '<div class="px-6 py-5 text-center">' +
          '<button type="button" onclick="window.editMyCardWysiwygField(\'title\')" class="my-wysiwyg-target block w-full text-[24px] font-black text-slate-900 rounded-xl px-2 py-1">' +
            '<span class="my-wysiwyg-edit-icon"><span class="material-symbols-outlined">edit</span></span>' +
            escapeHTML(cfg.title || '姓名') +
          '</button>' +
            '<button type="button" onclick="window.editMyCardWysiwygField(\'desc\')" class="my-wysiwyg-target block w-full mt-3 text-[15px] leading-relaxed whitespace-pre-wrap rounded-xl px-3 py-3" style="color:' + escapeAttr(safeCssColor(cfg.descColor, '#666666')) + ';text-align:' + escapeAttr(cfg.descAlign || 'start') + ';">' +
            '<span class="my-wysiwyg-edit-icon"><span class="material-symbols-outlined">notes</span></span>' +
            escapeHTML(displayDesc || '點這裡編輯名片說明').replace(/\n/g, '<br>') +
          '</button>' +
          '<button type="button" data-card-business-shortcut onclick="window.startMyCardBusinessCopy()" class="w-full mt-2 py-3 rounded-xl bg-emerald-600 text-white text-[14px] font-black">✨ AI 美化介紹 · 4～5 行</button>' +
          '<p class="mt-2 text-[12px] text-slate-500">從這張名片發想業務簡介、市場優勢和自我介紹。核對草稿後再儲存。</p>' +
        '</div>' +
        '<div class="px-5 pb-5"><div class="' + (cardLinksEditingV2 ? 'card-links-grid' : '') + '">' + buttonHtml + '</div>' +
          (cardLinksEditingV2 ? '<button type="button" onclick="window.completeMyCardLinks()" class="w-full my-3 py-3 rounded-xl border border-emerald-300 text-emerald-700 text-[14px] font-black">補齊名片聯絡連結</button>' : '') +
          '<button type="button" onclick="window.addMyCardWysiwygButton()" class="w-full py-3 rounded-xl border border-dashed border-blue-300 bg-blue-50 text-blue-600 text-[14px] font-black active:scale-95">+ 新增按鈕</button>' +
        '</div>' +
      '</div>' +
      '<p class="text-center text-[12px] text-slate-300 font-bold mt-3">這是編輯畫布。儲存後才會更新名片設定。</p>';
    preview.insertAdjacentHTML('beforeend', renderMyCardCopyUrlPanelHtml());
    initMyCardSocialLikeWidget();
  }

  function cardBusinessInput(card, cfg, serviceText) {
    return {
      name: readCardValue(card, ['name', '姓名', 'displayName']),
      company: readCardValue(card, ['company', 'company_name', 'companyName', '公司名稱']),
      jobTitle: readCardValue(card, ['jobTitle', 'title', '職稱']),
      phone: readCardValue(card, ['mobile', 'phone', '手機號碼', '手機']),
      companyPhone: readCardValue(card, ['officePhone', 'office_phone', 'companyPhone', '公司電話']),
      website: readCardValue(card, ['website', 'companyUrl', '公司網址']),
      address: readCardValue(card, ['address', '地址']),
      socials: parseMyCardSocials(readCardValue(card, ['socials', 'socials_json', '社群帳號'])),
      service: typeof serviceText === 'string' ? serviceText : cfg.desc || readCardValue(card, ['services', '服務項目'])
    };
  }

  window.startMyCardBusinessCopy = async function() {
    if (!currentCardData || !wysiwygState.cfg) return;
    if (cardBusinessRequest && !cardBusinessRequest.done && cardBusinessRequest.valid()) return;
    renderWysiwygEditor('desc');
    await generateMyCardBusinessCopy(document.getElementById('my-card-business-generate'));
  };

  function cardBusinessMessage(message) {
    var status = document.getElementById('my-card-business-status');
    if (status) status.textContent = message;
  }

  async function generateMyCardBusinessCopy(btn, mode) {
    if (!currentCardData || !wysiwygState.cfg || wysiwygState.field !== 'desc') return;
    if (cardBusinessRequest && !cardBusinessRequest.done && cardBusinessRequest.valid()) return;
    var input = document.getElementById('my-wysiwyg-desc-input');
    var brief = document.getElementById('my-card-business-brief');
    var panel = document.getElementById('my-card-business-result');
    if (!input || !brief || !panel) return;
    var card = currentCardData, cfg = wysiwygState.cfg, actor = moduleAuth.getUserId();
    var research = mode === 'research';
    var before = input.value, hint = brief.value;
    var context = JSON.stringify(cardBusinessInput(card, cfg, before));
    var request = { valid: function() {
      var modal = document.getElementById('my-card-wysiwyg-editor-modal');
      return cardBusinessRequest === request && card === currentCardData && cfg === wysiwygState.cfg &&
        actor === moduleAuth.getUserId() && wysiwygState.field === 'desc' && modal && !modal.classList.contains('hidden') &&
        document.getElementById('my-wysiwyg-desc-input') === input && input.value === before && brief.value === hint &&
        JSON.stringify(cardBusinessInput(card, cfg, input.value)) === context;
    }};
    cardBusinessRequest = request; cardBusinessDraft = null;
    panel.replaceChildren();
    var buttons = [btn, document.getElementById('my-card-business-generate'), document.getElementById('my-card-business-research')].filter(Boolean);
    buttons.forEach(function(button) { button.disabled = true; });
    cardBusinessMessage(research ? '正在搜尋官網與公開社群、核對業務來源…' : '正在依名片內容發想業務簡介、市場優勢和自我介紹…');
    try {
      var details = JSON.parse(context);
      var payloadCard = research ? details : {draftMode: 'from_card', company: details.company, jobTitle: details.jobTitle, service: details.service};
      var result = await window.fetchAPI('generateCardCopy', {card: payloadCard, brief: hint}, true);
      if (!request.valid()) return;
      if (!result || result.success === false) throw new Error(result && result.error || 'AI 草稿暫時無法完成');
      var data = result.data || result;
      if (typeof data.service !== 'string' || !data.service.trim()) throw new Error('未取得可用的業務介紹');
      var preview = document.createElement('p');
      preview.className = 'whitespace-pre-wrap text-sm leading-relaxed';
      preview.textContent = data.service;
      if (data.draftMode === 'from_card') {
        [
          ['業務簡介', data.business],
          ['市場優勢・可主打特色', data.advantage || '可補上你和同業不同的做法或代表案例，再發想。']
        ].forEach(function(item) {
          var heading = document.createElement('h3');
          heading.className = 'mt-3 text-sm font-black text-emerald-800'; heading.textContent = item[0];
          var paragraph = document.createElement('p');
          paragraph.className = 'whitespace-pre-wrap text-sm leading-relaxed'; paragraph.textContent = item[1];
          panel.appendChild(heading); panel.appendChild(paragraph);
        });
        var intro = document.createElement('h3');
        intro.className = 'mt-3 text-sm font-black text-emerald-800'; intro.textContent = '自我介紹・可帶入名片';
        panel.appendChild(intro);
      }
      panel.appendChild(preview);
      (data.sources || []).slice(0,6).forEach(function(source) {
        try {
          var url = new URL(source.url);
          if (url.protocol !== 'https:' || url.username || url.password) return;
          var link = document.createElement('a');
          link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer';
          link.className = 'block text-xs text-blue-700 underline break-all mt-2';
          link.textContent = (source.title || url.hostname) + ' ↗'; panel.appendChild(link);
        } catch (e) {}
      });
      var use = document.createElement('button');
      use.type = 'button'; use.textContent = '核對後帶入說明';
      use.className = 'w-full py-3 mt-3 rounded-xl bg-emerald-600 text-white font-black';
      use.onclick = applyMyCardBusinessCopy;
      panel.appendChild(use);
      cardBusinessDraft = {request: request, service: data.service};
      cardBusinessMessage((data.draftMode === 'from_card' ? '依這張名片與補充內容發想。請核對草稿，再選擇是否帶入自我介紹。' : '草稿尚未帶入或儲存。') + (data.needsSourceReview ? '部分內容來自搜尋索引，請開啟來源確認。' : '') + (data.warnings || []).join(' '));
    } catch (e) {
      if (request.valid()) cardBusinessMessage((e.message || 'AI 搜尋失敗') + ' 原說明未變更。');
    } finally {
      if (cardBusinessRequest === request) buttons.forEach(function(button) { if (button.isConnected) button.disabled = false; });
      if (cardBusinessRequest === request && !request.valid()) cardBusinessMessage('編輯內容已變更，未套用過期草稿；可重新搜尋。');
      // Retain the request identity for the explicit apply/race check, but
      // allow retry after a completed request without charging duplicate clicks.
      request.done = true;
    }
  }

  function applyMyCardBusinessCopy() {
    if (!cardBusinessDraft || !cardBusinessDraft.request.valid()) {
      cardBusinessMessage('名片或文字已變更，這份草稿不再適用；請重新搜尋。'); return;
    }
    document.getElementById('my-wysiwyg-desc-input').value = cardBusinessDraft.service;
    cardBusinessDraft = null;
    document.getElementById('my-card-business-result').replaceChildren();
    cardBusinessMessage('已帶入文字框；請按「套用」，再按名片上方「儲存」才會更新。');
  }

  function renderWysiwygEditor(type, index) {
    var textOnlySession = typeof videoCardTextSession !== 'undefined' ? videoCardTextSession : null;
    if (textOnlySession && (!videoCardTextCurrent(textOnlySession) || textOnlySession.busy || !['title', 'desc'].includes(type))) return;
    cardBusinessRequest = null; cardBusinessDraft = null;
    var modal = document.getElementById('my-card-wysiwyg-editor-modal');
    var title = document.getElementById('my-card-wysiwyg-editor-title');
    var panel = document.getElementById('my-card-wysiwyg-editor-body');
    if (!modal || !panel || !wysiwygState.cfg) return;
    var cfg = wysiwygState.cfg;
    wysiwygState.field = type;
    wysiwygState.buttonIndex = typeof index === 'number' ? index : -1;
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    if (type === 'image') {
      if (currentWysiwygVersion(cfg) === 'video') {
        if (title) title.textContent = '上傳影音名片影片';
        panel.innerHTML =
          '<p class="text-sm text-slate-600 mb-4">支援 100 MB 以內的 MP4。系統會擷取影片的第一張畫面作為縮圖。</p>' +
          '<button type="button" onclick="window.openMyCardWysiwygVideoUpload()" class="w-full min-h-11 rounded-xl bg-blue-600 text-white font-bold">選擇 MP4 檔案</button>';
        return;
      }
      if (title) title.textContent = '更換封面圖片';
      panel.innerHTML =
        '<div class="space-y-3">' +
          renderWysiwygLayoutSelector(cfg, true) +
          '<label class="block text-[13px] font-black text-slate-600">圖片網址</label>' +
          '<input id="my-wysiwyg-image-input" value="' + escapeAttr(currentWysiwygImage(cfg)) + '" class="w-full rounded-xl border border-blue-300 px-4 py-3 font-mono text-[13px] outline-none focus:ring-2 focus:ring-blue-500">' +
          '<div class="grid grid-cols-2 gap-2">' +
            '<button type="button" onclick="window.openMyCardWysiwygImageUpload()" class="py-3 rounded-xl bg-slate-900 text-white font-black active:scale-95">上傳裁切</button>' +
            '<button type="button" onclick="window.applyMyCardWysiwygEditor()" class="py-3 rounded-xl bg-blue-600 text-white font-black active:scale-95">套用</button>' +
          '</div>' +
        '</div>';
    } else if (type === 'title') {
      if (title) title.textContent = '修改姓名/標題';
      panel.innerHTML =
        '<div class="space-y-3">' +
          '<label class="block text-[13px] font-black text-slate-600">姓名或標題</label>' +
          '<input id="my-wysiwyg-title-input" value="' + escapeAttr(cfg.title || '') + '"' + (textOnlySession ? ' maxlength="80"' : '') + ' class="w-full rounded-xl border border-blue-300 px-4 py-3 text-[16px] font-black outline-none focus:ring-2 focus:ring-blue-500">' +
          '<button type="button" onclick="window.applyMyCardWysiwygEditor()" class="w-full py-3 rounded-xl bg-blue-600 text-white font-black active:scale-95">套用</button>' +
        '</div>';
    } else if (type === 'desc') {
      if (title) title.textContent = '修改名片說明';
      var descAlign = cfg.descAlign || 'start';
      if (textOnlySession) {
        panel.innerHTML = '<div class="space-y-3"><label class="block text-[13px] font-black text-slate-600">說明文字（最多800字）</label>' +
          '<textarea id="my-wysiwyg-desc-input" rows="5" maxlength="800" class="w-full rounded-xl border border-blue-300 px-4 py-3 text-[15px] leading-relaxed outline-none focus:ring-2 focus:ring-blue-500">' + escapeHTML(cfg.desc || '') + '</textarea>' +
          '<button type="button" onclick="window.applyMyCardWysiwygEditor()" class="w-full py-3 rounded-xl bg-blue-600 text-white font-black">套用</button></div>';
        return;
      }
      panel.innerHTML =
        '<div class="space-y-3">' +
          '<label class="block text-[13px] font-black text-slate-600">說明文字</label>' +
          '<textarea id="my-wysiwyg-desc-input" rows="5" class="w-full rounded-xl border border-blue-300 px-4 py-3 text-[15px] leading-relaxed outline-none focus:ring-2 focus:ring-blue-500">' + escapeHTML(cfg.desc || '') + '</textarea>' +
          '<div class="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-2">' +
            '<button type="button" id="my-card-business-generate" onclick="window.generateMyCardBusinessCopy(this)" class="w-full py-3 rounded-xl bg-emerald-600 text-white font-black disabled:opacity-50">依名片內容產生草稿</button>' +
            '<p class="text-xs text-slate-600">整理業務簡介、市場優勢和 4～5 行短句自我介紹。預覽後可把自我介紹帶入編輯，再決定是否儲存。</p>' +
            '<input id="my-card-business-brief" maxlength="800" aria-label="補充名片資料" placeholder="補充服務／特色／代表案例（選填，不必重填名片）" class="w-full rounded-lg border p-2 text-sm">' +
            '<button type="button" id="my-card-business-research" onclick="window.generateMyCardBusinessCopy(this, \'research\')" class="w-full min-h-11 px-2 rounded-xl border border-emerald-200 text-emerald-800 font-bold disabled:opacity-50">另外搜尋公開業務資料</button>' +
            '<p id="my-card-business-status" role="status" aria-live="polite" class="text-xs text-slate-600"></p>' +
            '<div id="my-card-business-result"></div>' +
          '</div>' +
          '<div class="grid grid-cols-3 gap-2">' +
            '<button type="button" onclick="window.setMyCardWysiwygAlign(\'left\')" class="my-wysiwyg-align-btn py-2.5 rounded-xl border font-black ' + (descAlign === 'left' || descAlign === 'start' ? 'border-blue-500 bg-blue-50 text-blue-600' : 'border-slate-200 bg-white text-slate-600') + '">靠左</button>' +
            '<button type="button" onclick="window.setMyCardWysiwygAlign(\'center\')" class="my-wysiwyg-align-btn py-2.5 rounded-xl border font-black ' + (descAlign === 'center' ? 'border-blue-500 bg-blue-50 text-blue-600' : 'border-slate-200 bg-white text-slate-600') + '">置中</button>' +
            '<button type="button" onclick="window.setMyCardWysiwygAlign(\'right\')" class="my-wysiwyg-align-btn py-2.5 rounded-xl border font-black ' + (descAlign === 'right' || descAlign === 'end' ? 'border-blue-500 bg-blue-50 text-blue-600' : 'border-slate-200 bg-white text-slate-600') + '">靠右</button>' +
          '</div>' +
          '<div class="grid grid-cols-[56px_minmax(0,1fr)] gap-3 items-center">' +
            '<input id="my-wysiwyg-desc-color" type="color" value="' + escapeAttr(safeCssColor(cfg.descColor, '#666666')) + '" class="w-14 h-12 rounded-xl border border-blue-300 bg-white p-1">' +
            '<button type="button" onclick="window.applyMyCardWysiwygEditor()" class="py-3 rounded-xl bg-blue-600 text-white font-black active:scale-95">套用</button>' +
          '</div>' +
        '</div>';
    } else if (type === 'button') {
      var btn = cfg.buttons[index] || { l: '', u: '', c: '#06C755' };
      if (title) title.textContent = '設定按鈕 ' + (index + 1);
      panel.innerHTML =
        '<div class="space-y-3">' +
          '<div class="flex items-center justify-between gap-3">' +
            '<label class="text-[13px] font-black text-slate-600">按鈕 ' + (index + 1) + '</label>' +
            '<button type="button" onclick="window.removeMyCardWysiwygButton()" class="px-3 py-2 rounded-xl bg-red-50 text-red-500 text-[12px] font-black">刪除</button>' +
          '</div>' +
          '<input id="my-wysiwyg-button-label" value="' + escapeAttr(btn.l || '') + '" placeholder="按鈕文字" class="w-full rounded-xl border border-blue-300 px-4 py-3 font-black outline-none focus:ring-2 focus:ring-blue-500">' +
          '<input id="my-wysiwyg-button-url" value="' + escapeAttr(btn.u || '') + '" placeholder="網址 / tel: / line://" class="w-full rounded-xl border border-blue-300 px-4 py-3 font-mono text-[13px] outline-none focus:ring-2 focus:ring-blue-500">' +
          (cardLinksEditingV2 ? '<div class="grid grid-cols-2 gap-2"><button type="button" onclick="window.moveMyCardWysiwygButton(-1)" class="py-2 border rounded-xl">往前移</button><button type="button" onclick="window.moveMyCardWysiwygButton(1)" class="py-2 border rounded-xl">往後移</button></div><p class="text-[12px] text-slate-500">Email：LINE 名片直接開啟 Gmail 網頁撰寫郵件，收件人自動帶入，不經選擇頁、不呼叫 App。</p>' : '') +
          '<div class="grid grid-cols-[56px_minmax(0,1fr)] gap-3">' +
            '<input id="my-wysiwyg-button-color" type="color" value="' + escapeAttr(safeCssColor(btn.c, '#06C755')) + '" class="w-14 h-12 rounded-xl border border-blue-300 bg-white p-1">' +
            '<button type="button" onclick="window.applyMyCardWysiwygEditor()" class="py-3 rounded-xl bg-blue-600 text-white font-black active:scale-95">套用</button>' +
          '</div>' +
        '</div>';
    }
  }

  function closeMyCardWysiwyg() {
    if (videoCardTextSession) return closeVideoCardTextSession(videoCardTextSession, false);
    var modal = document.getElementById('my-card-wysiwyg-modal');
    if (modal) modal.classList.add('hidden');
    closeMyCardWysiwygEditor();
    wysiwygState.recordMode = false;
    wysiwygState.cfg = null;
    videoOpenSequence++;
    if (myVideoModeRequested && videoReturnCard) {
      myVideoModeRequested = false;
      myVideoModeSuppressed = true;
      if (isEditableOwnCard(videoReturnCard, 'standard')) {
        setActiveMyCard(videoReturnCard);
        hydrateMyECardStateFromCurrentCard();
        syncMyCardVideoPanelVisibility();
        updatePreview();
      }
    }
    videoReturnCard = null;
    if (isWysiwygMyCardRequest() && typeof liff !== 'undefined' && liff && typeof liff.closeWindow === 'function') {
      try { liff.closeWindow(); } catch (e) {}
    }
  }

  function closeMyCardWysiwygEditor() {
    cardBusinessRequest = null; cardBusinessDraft = null;
    var modal = document.getElementById('my-card-wysiwyg-editor-modal');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function editMyCardWysiwygField(field) {
    renderWysiwygEditor(field);
  }

  function editMyCardWysiwygButton(index) {
    renderWysiwygEditor('button', index);
  }

  function applyMyCardWysiwygEditor() {
    if (videoCardTextSession) {
      var session = videoCardTextSession;
      if (!videoCardTextCurrent(session) || session.busy || !['title', 'desc'].includes(wysiwygState.field)) return;
      var input = document.getElementById('my-wysiwyg-' + wysiwygState.field + '-input');
      if (input) session.cfg[wysiwygState.field] = String(input.value || '').trim();
      renderVideoCardTextCanvas();
      return closeMyCardWysiwygEditor();
    }
    var cfg = wysiwygState.cfg;
    if (!cfg) return;
    if (wysiwygState.field === 'image') {
      var imgInput = document.getElementById('my-wysiwyg-image-input');
      var url = imgInput ? String(imgInput.value || '').trim() : '';
      var version = currentWysiwygVersion(cfg);
      var layout = version === 'video' ? 'landscape' : normalizeWysiwygLayout(cfg.layoutStyle || getLayout());
      if (version === 'video') {
        cfg.imgUrl = url;
        cfg.thumbnailUrl = url;
        cfg.previewUrl = url;
      } else if (layout === 'portrait') {
        cfg.imgUrlPortrait = url;
        syncMyPortraitWebImage(cfg);
      } else if (layout === 'square') cfg.imgUrlSquare = url;
      else cfg.imgUrl = url;
      myEcardImgs[layout] = url;
      var oldInput = document.getElementById('my-v1-img-url');
      if (oldInput) oldInput.value = url;
    } else if (wysiwygState.field === 'title') {
      var titleInput = document.getElementById('my-wysiwyg-title-input');
      cfg.title = titleInput ? String(titleInput.value || '').trim() : cfg.title;
    } else if (wysiwygState.field === 'desc') {
      var descInput = document.getElementById('my-wysiwyg-desc-input');
      cfg.desc = descInput ? String(descInput.value || '').trim() : cfg.desc;
      var colorInput = document.getElementById('my-wysiwyg-desc-color');
      if (colorInput) cfg.descColor = safeCssColor(colorInput.value, '#666666');
    } else if (wysiwygState.field === 'button') {
      var buttonIndex = wysiwygState.buttonIndex;
      if (!Array.isArray(cfg.buttons)) cfg.buttons = [];
      if (buttonIndex >= 0 && cfg.buttons[buttonIndex]) {
        cfg.buttons[buttonIndex] = {
          l: (document.getElementById('my-wysiwyg-button-label') || {}).value || '',
          u: (document.getElementById('my-wysiwyg-button-url') || {}).value || '',
          c: (document.getElementById('my-wysiwyg-button-color') || {}).value || '#06C755'
        };
        myEcardButtons = normalizeMyCardButtons(cfg.buttons);
        renderButtons();
      }
    }
    writeCurrentCardConfig(cfg);
    updatePreview();
    renderMyCardWysiwyg();
    closeMyCardWysiwygEditor();
  }

  function addMyCardWysiwygButton() {
    if (videoCardTextSession) return;
    var cfg = wysiwygState.cfg;
    if (!cfg) return;
    if (!Array.isArray(cfg.buttons)) cfg.buttons = [];
    if (!wysiwygState.recordMode && !cardLinksEditingV2 && cfg.buttons.length >= 4) {
      if (window.showToast) window.showToast('最多 4 個按鈕', true);
      return;
    }
    cfg.buttons.push({ l: '新增按鈕', u: '', c: '#06C755' });
    myEcardButtons = normalizeMyCardButtons(cfg.buttons);
    writeCurrentCardConfig(cfg);
    renderButtons();
    updatePreview();
    renderMyCardWysiwyg();
    renderWysiwygEditor('button', cfg.buttons.length - 1);
  }

  function removeMyCardWysiwygButton() {
    if (videoCardTextSession) return;
    var cfg = wysiwygState.cfg;
    var index = wysiwygState.buttonIndex;
    if (!cfg || !Array.isArray(cfg.buttons) || index < 0) return;
    cfg.buttons.splice(index, 1);
    myEcardButtons = normalizeMyCardButtons(cfg.buttons);
    writeCurrentCardConfig(cfg);
    renderButtons();
    updatePreview();
    renderMyCardWysiwyg();
    closeMyCardWysiwygEditor();
  }

  window.completeMyCardLinks = function() {
    if (videoCardTextSession) return;
    if (!cardLinksEditingV2 || !wysiwygState.cfg) return;
    var cfg = wysiwygState.cfg;
    cfg.buttons = window.CardLinks.mergeRecognized(cfg.buttons, currentCardData);
    myEcardButtons = cfg.buttons.slice();
    writeCurrentCardConfig(cfg);
    renderButtons(); updatePreview(); renderMyCardWysiwyg();
  };
  window.moveMyCardWysiwygButton = function(direction) {
    if (videoCardTextSession) return;
    var cfg = wysiwygState.cfg, index = wysiwygState.buttonIndex, next = index + direction;
    if (!cfg || next < 0 || next >= cfg.buttons.length) return;
    applyMyCardWysiwygEditor();
    var moved = cfg.buttons.splice(index, 1)[0];
    cfg.buttons.splice(next, 0, moved);
    myEcardButtons = cfg.buttons.slice(); writeCurrentCardConfig(cfg);
    renderButtons(); updatePreview(); renderMyCardWysiwyg(); renderWysiwygEditor('button', next);
  };

  function getMyCardUploadAspectRatio() {
    var layout = normalizeWysiwygLayout((wysiwygState && wysiwygState.cfg && wysiwygState.cfg.layoutStyle) || getLayout());
    if (layout === 'portrait') return 400 / 600;
    if (layout === 'square') return 1;
    return 20 / 13;
  }

  function openMyCardWysiwygImageUpload() {
    var input = document.getElementById('file-my-v1-img');
    if (!input) {
      if (window.showToast) window.showToast('找不到圖片上傳元件', true);
      return;
    }
    closeMyCardWysiwygEditor();
    input.click();
  }

  function openMyCardWysiwygVideoUpload() {
    if (!getMyVideoUploadContext()) {
      window.showToast?.('此帳號沒有影音名片上傳權限', true);
      return;
    }
    document.getElementById('file-my-v1-video')?.click();
  }

  async function saveCardRecordWysiwyg() {
    if ($('#my-v1-img-url')?.disabled) {
      window.showToast?.('封面圖片上傳中，完成後即可儲存。', true);
      return false;
    }
    const card = currentCardData;
    const panel = window.getCollectedCardOverlayHost?.();
    const isCurrent = () => !panel || (window.getCollectedCardOverlayHost?.() === panel && window.currentCard === card);
    if (!canEditCardRecord(currentCardData)) {
      if (window.showToast) window.showToast('此名片已認領，編輯權限已轉交給認領者', true);
      return false;
    }
    var rowId = getCardRowId(currentCardData);
    if (!rowId) {
      if (window.showToast) window.showToast('找不到名片編號，請重新整理後再試', true);
      return false;
    }

    try {
      await checkCardLinksSaveMode();
      if (!isCurrent()) return false;
      var cfg = wysiwygState.cfg || getWysiwygConfig();
      cfg.layoutStyle = normalizeWysiwygLayout(cfg.layoutStyle || 'landscape');
      cfg.cardVersion = layoutToCardVersion(cfg.layoutStyle);
      cfg.buttons = normalizeMyCardButtonsForSave(cfg.buttons || myEcardButtons);
      myEcardButtons = cfg.buttons.slice();
      var rawCfg = JSON.stringify(cfg);
      var activeImageUrl = activeImageForCardVersion(cfg, cfg.cardVersion);
      var payloadData = {
        '名片圖檔': activeImageUrl,
        '自訂名片設定': rawCfg
      };
      var res = await window.fetchAPI('updateCard', { rowId: rowId, data: payloadData }, true);
      if (!isCurrent()) return false;
      if (!res || res.error || res.success === false) {
        throw new Error((res && res.error) || '儲存失敗');
      }
      var savedCard = res.data || res;
      rawCfg = savedCard.customConfig || savedCard.custom_config || savedCard['自訂名片設定'] || rawCfg;
      payloadData['自訂名片設定'] = rawCfg;

      Object.keys(payloadData).forEach(function(key) { currentCardData[key] = payloadData[key]; });
      currentCardData.customConfig = rawCfg;
      currentCardData.custom_config = rawCfg;
      window.currentCard = currentCardData;
      ['allCards', 'harvestCards', 'cardListRenderSource'].forEach(function(poolName) {
        var pool = window[poolName];
        if (!Array.isArray(pool)) return;
        var match = pool.find(function(item) { return String(getCardRowId(item)) === String(rowId); });
        if (!match) return;
        Object.keys(payloadData).forEach(function(key) { match[key] = payloadData[key]; });
        match.customConfig = rawCfg;
        match.custom_config = rawCfg;
      });
      if (panel) window.openCardDetail?.(card);
      if (window.showToast) window.showToast('✅ 名片版面已儲存');
      return true;
    } catch (e) {
      if (window.showToast) window.showToast('⚠️ 儲存失敗: ' + (e.message || '未知錯誤'), true);
      return false;
    }
  }

  async function saveMyCardWysiwyg(btn) {
    if (videoCardTextSession) return saveVideoCardTextSession(videoCardTextSession, btn);
    if (wysiwygState.cfg) {
      writeCurrentCardConfig(wysiwygState.cfg);
      myEcardButtons = normalizeMyCardButtons(wysiwygState.cfg.buttons);
      renderButtons();
      updatePreview();
    }
    var originalHtml = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '儲存中...';
    }
    try {
      var saved = wysiwygState.recordMode
        ? await saveCardRecordWysiwyg()
        : await saveMyECardConfig();
      if (saved !== false) closeMyCardWysiwyg();
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalHtml;
      }
    }
  }

  async function generateCardFromProfile(evt, options) {
    var scopedCurrent = options && typeof options.isCurrent === 'function' ? options.isCurrent : function() { return true; };
    if (!scopedCurrent()) return false;
    var btn = evt && (evt.currentTarget || evt.target);
    var originalHtml = btn ? btn.innerHTML : '';
    var profile = moduleAuth.getUserProfile() || {};
    var user = window.currentUser || {};
    var userId = moduleAuth.getUserId();
    var name = user.name || profile.displayName || '';
    var phone = user.phone || user.mobile || '';
    var company = user.companyName || user.company || '';
    var title = user.industry || user.title || '';

    if (!userId) {
      if (window.showToast) window.showToast('尚未取得 LINE 登入資料，請重新整理後再試', true);
      return;
    }
    if (!name) {
      if (window.showToast) window.showToast('找不到姓名，請先完成個人資料設定', true);
      return;
    }
    if (!phone) {
      if (window.showToast) window.showToast('找不到手機號碼，請先在個人資料設定填寫手機', true);
      focusMyECardSection();
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[18px]">refresh</span> 生成中...';
    }

    try {
      var coverUrl = templateCoverUrl;
      var cfg = {
        layoutStyle: 'landscape',
        imgUrl: coverUrl,
        imgUrlPortrait: '',
        imgUrlSquare: '',
        imgRatioLandscape: '20:13',
        imgRatioPortrait: '400:600',
        imgRatioSquare: '1:1',
        desc: introTemplate,
        descAlign: 'start',
        descColor: '#666666',
        buttons: getTemplateButtons(phone),
        isPrivate: !!(options && options.island),
        templateDraft: true,
        templateVersion: 'rental-intro-1'
      };
      var cardPayload = {
        '姓名': name,
        '手機號碼': phone,
        '公司名稱': company,
        '職稱': title,
        '服務項目': introTemplate,
        '名片圖檔': coverUrl,
        'LINE ID': userId,
        '歸屬網': window.currentNetworkId || user.networkId || 'admin',
        '建檔者ID': userId,
        '建檔人/備註': '使用 LINE 資料生成',
        '自訂名片設定': JSON.stringify(cfg),
        userId: userId,
        creatorId: userId,
        sourceType: 'self_profile',
        visibility: 'private',
        poolEligible: 0,
        aiReviewStatus: 'pending'
      };

      if (!scopedCurrent()) return false;
      var saveRes = await window.fetchAPI('saveCard', cardPayload, true);
      if (!saveRes || saveRes.success === false || saveRes.error) throw new Error((saveRes && saveRes.error) || '建立名片失敗');
      if (!scopedCurrent()) return false;

      cardPayload.rowId = saveRes.rowId || saveRes.id || saveRes.RowID || '';
      window.currentUserCard = cardPayload;
      currentCardData = cardPayload;
      myEcardStateLoaded = true;
      if (Array.isArray(window.allCards)) window.allCards.unshift(cardPayload);
      if (window.showToast) window.showToast('✅ 已使用 LINE 資料建立專屬名片');
      if (options && options.island) { await openMyCardWysiwyg(evt,cardPayload,{isCurrent:scopedCurrent}); return scopedCurrent(); }
      if (typeof window.loadAllData === 'function') await window.loadAllData({ render: false });
      if (!scopedCurrent()) return false;
      await load();
      if (!scopedCurrent()) return false;
      await openMyCardDetail();
      if (!scopedCurrent()) return false;
      if (typeof window.renderCardList === 'function') window.renderCardList(window.allCards || []);
      return true;
    } catch (e) {
      if (window.showToast) window.showToast('生成名片失敗：' + (e.message || '請稍後再試'), true);
      return false;
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalHtml;
      }
    }
  }

  var islandCardFlight = null;
  var islandUploadPrepared = null;
  function islandCardFence(options) {
    var uid=normalizeId(moduleAuth.getUserId()),token=window.liff && window.liff.getAccessToken ? window.liff.getAccessToken() : '';
    return function() { return !!uid && !!token && uid===normalizeId(moduleAuth.getUserId()) && token===(window.liff && window.liff.getAccessToken ? window.liff.getAccessToken() : '') && (!options || typeof options.isCurrent!=='function' || options.isCurrent()); };
  }
  async function resolveIslandOwnStaticCard(valid) {
    if (!valid() || typeof window.fetchAPI!=='function') throw new Error('請重新登入後再試。');
    var ids=getCurrentUserIdCandidates(),res=await window.fetchAPI('resolveMyCardVersion',{userId:moduleAuth.getUserId(),lineUserId:moduleAuth.getUserId(),version:'standard',layout:'landscape',createIfMissing:false},true);
    if (!valid()) return undefined;
    if (res && res.success===false && res.error==='Card not found') return null;
    var data=res && (res.data || res),card=data && data.card;
    if (!res || res.success===false || res.error || !card || !getCardRowId(card)) throw new Error('尚未確認本人名片，請重新整理後再試。');
    var owners=[card.profileUserId,card.profile_user_id,card.profileId,card.lineId,card.line_id,card['LINE ID'],card.ownerUserId,card.owner_user_id].map(normalizeId).filter(Boolean);
    var owned=owners.some(function(id){return ids.indexOf(id)!==-1;}) || (!owners.length && ids.indexOf(normalizeId(card.creatorId || card.creator_id))!==-1);
    if (getCardSourceType(card)!=='self_profile' || cardVersionFromCard(card)==='video' || card.archivedAt || card.archived_at || card.mergedIntoRowId || card.merged_into_row_id || !owned) throw new Error('無法確認可編輯的本人靜態名片，請重新整理。');
    return card;
  }
  function createIslandCardFromProfile(evt, options) {
    if (islandCardFlight) return islandCardFlight;
    var valid=islandCardFence(options);
    islandCardFlight=(async function(){
      var card=await resolveIslandOwnStaticCard(valid);
      if (!valid() || card===undefined) return false;
      if (card) { setActiveMyCard(card); await openMyCardWysiwyg(evt,card,{isCurrent:valid}); return valid(); }
      var user=window.currentUser || {};
      if (!String(user.name || '').trim() || !String(user.phone || user.mobile || '').trim()) throw new Error('請先確認並儲存真實姓名與手機號碼。');
      return await generateCardFromProfile(evt,{island:true,isCurrent:valid});
    })().finally(function(){islandCardFlight=null;});
    return islandCardFlight;
  }
  async function prepareIslandCardUpload(options) {
    var valid=islandCardFence(options),card=await resolveIslandOwnStaticCard(valid);
    if (!valid() || card===undefined) return false;
    if (card) { setActiveMyCard(card); hydrateMyECardStateFromCurrentCard();show($('#my-ecard-empty-state'),false);show($('#my-ecard-edit-state'),true); }
    else { show($('#my-ecard-empty-state'),true);show($('#my-ecard-edit-state'),false); }
    islandUploadPrepared={valid:valid,card:card,input:document.getElementById(card?'file-my-v1-img':'myGalleryInput')};
    if (!islandUploadPrepared.input) throw new Error('名片圖片上傳入口尚未載入，請重試。');
    return true;
  }
  function selectIslandCardUpload(evt, options) {
    var prepared=islandUploadPrepared;
    if (!prepared || !prepared.valid() || (options && typeof options.isCurrent==='function' && !options.isCurrent()) || !prepared.input.isConnected) throw new Error('上傳目標已變更，請重新進入上傳名片。');
    if (options && options.editOnly) {
      if (!prepared.card) throw new Error('請先上傳自己的名片，或用 LINE 資料生成。');
      return openMyCardWysiwyg(evt,prepared.card,{isCurrent:prepared.valid});
    }
    prepared.input.click(); // Keep the picker in the direct user gesture, including iPhone Safari.
    return true;
  }

  async function applyMyCardTemplate(evt) {
    if (!currentCardData) {
      if (window.showToast) window.showToast('尚未建立專屬名片', true);
      return;
    }

    var btn = evt && (evt.currentTarget || evt.target);
    var originalHtml = btn ? btn.innerHTML : '';
    var cfg = parseCardConfig(currentCardData);
    cfg.desc = introTemplate;
    cfg.descAlign = 'start';
    cfg.descColor = cfg.descColor || '#666666';
    cfg.imgUrl = templateCoverUrl;
    cfg.buttons = getTemplateButtons(currentCardData['手機號碼'] || (window.currentUser && window.currentUser.phone));
    cfg.isPrivate = true;
    cfg.templateDraft = true;
    cfg.templateVersion = 'rental-intro-1';

    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[18px]">refresh</span> 套用中...';
    }

    try {
      var rowId = await ensureCurrentCardRowId();
      if (!rowId) throw new Error('找不到名片，請重新整理後再試');
      var res = await window.fetchAPI('updateCard', {
        rowId: rowId,
        userId: (window.currentUserProfile && window.currentUserProfile.userId) || '',
        data: {
          '服務項目': introTemplate,
          '名片圖檔': cfg.imgUrl,
          '自訂名片設定': JSON.stringify(cfg)
        }
      }, true);

      if (!res || res.error) throw new Error((res && res.error) || '套用失敗');
      currentCardData['服務項目'] = introTemplate;
      currentCardData['名片圖檔'] = cfg.imgUrl;
      currentCardData['自訂名片設定'] = JSON.stringify(cfg);
      currentCardData.rowId = currentCardData.rowId || rowId;
      window.currentUserCard = currentCardData;
      myEcardImgs.landscape = cfg.imgUrl;
      myEcardButtons = cfg.buttons.slice();
      myEcardStateLoaded = true;
      renderButtons();
      updatePreview();
      if (window.showToast) window.showToast('✅ 已套用介紹模板');
    } catch (e) {
      if (window.showToast) window.showToast('套用模板失敗：' + (e.message || '請稍後再試'), true);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalHtml;
      }
    }
  }

  async function attachUnifiedLikeCountToConfig(cfg, rowId) {
    if (!cfg || !rowId || typeof window.fetchAPI !== 'function') return cfg;
    try {
      var res = await window.fetchAPI('getSocialLikeStats', {
        shareCardId: rowId,
        networkId: window.currentNetworkId || 'admin',
        userId: (window.currentUserProfile && window.currentUserProfile.userId) || ''
      }, true);
      var data = res && (res.data || res);
      if (data && data.totalLikes !== undefined) cfg.socialLikeCount = Math.max(0, Number(data.totalLikes || 0) || 0);
    } catch (e) {
      console.warn('[mycard] unified like count skipped:', e && (e.message || e));
    }
    return cfg;
  }
  async function shareMyCard(btn, options) {
    var useCurrentEditorCard = !!(options && options.currentEditor && currentCardData && wysiwygState.cfg);
    if (!useCurrentEditorCard) currentCardData = await resolveCurrentUserCard(true) || currentCardData;
    if (!currentCardData) {
      if (window.showToast) window.showToast('尚未建立專屬名片', true);
      return;
    }

    var originalHtml = btn ? btn.innerHTML : '';
    if (btn) btn.disabled = true;
    try {
      if (useCurrentEditorCard) await checkCardLinksSaveMode();
      else await refreshCardLinksMode();
      var rowId = await ensureCurrentCardRowId();
      if (!rowId) throw new Error('找不到名片編號，請重新整理後再試');
      currentCardData.rowId = currentCardData.rowId || rowId;
      var shareUrl = buildMyCardShareUrl(rowId);
      // Outside the canvas, share the fetched saved version, never a stale
      // button array left behind by a different card or a rollback toggle.
      var editorConfig = useCurrentEditorCard ? Object.assign({}, wysiwygState.cfg) : parseCardConfig(currentCardData);
      var shareConfig = await attachUnifiedLikeCountToConfig(editorConfig, rowId);
      var flexMsg = typeof window.buildLocalECardFlexMessage === 'function'
        ? window.buildLocalECardFlexMessage(currentCardData, shareConfig, shareUrl)
        : await window.fetchAPI('buildFlexMessage', {
          card: currentCardData,
          config: shareConfig,
          referrerId: moduleAuth.getUserId(),
          networkId: window.currentNetworkId,
          liffId: moduleConfig.POINT_LIFF_ID || window.POINT_LIFF_ID || moduleConfig.LIFF_ID
        }, true);
      if (flexMsg && !flexMsg.error) {
        routeFlexHeaderShareToPicker(flexMsg, shareUrl);
        window.__lastMyCardShareMessages = [{
          type: 'flex',
          altText: '\u60a8\u6536\u5230\u4e00\u5f35\u6578\u4f4d\u540d\u7247',
          contents: flexMsg
        }];
        var shared = await window.triggerFlexSharing(flexMsg, currentCardData['姓名'] || '數位名片');
        if (shared === false) return;
      } else {
        throw new Error((flexMsg && flexMsg.error) || '建立分享訊息失敗');
      }
    } catch (e) {
      console.warn('[shareMyCard] Flex share failed:', e);
      if (window.showToast) window.showToast('發送失敗: ' + e.message, true);
    } finally {
      if (btn) {
        btn.innerHTML = originalHtml;
        btn.disabled = false;
      }
    }
  }

  function showMyQRCode() {
    if (!currentCardData) return;
    var modal = $('#qr-modal');
    var img = $('#qr-code-img');
    var loading = $('#qr-loading');
    var title = $('#qr-modal-title');
    var desc = $('#qr-modal-desc');
    var shareBtn = $('#qr-modal-share-btn');
    if (title) title.textContent = '我的專屬行動名片';
    if (desc) desc.innerHTML = '請邀請對方使用 LINE 掃描上方條碼<br>立即互換名片並綁定商機推薦';
    if (shareBtn) shareBtn.classList.remove('hidden');
    if (modal) modal.classList.remove('hidden');
    show(img, false);
    show(loading, true);

    var badgeUrl = buildMyCardShareUrl(currentCardData.rowId || '');
    var qrUrl = 'https://quickchart.io/qr?text=' + encodeURIComponent(badgeUrl) + '&size=300&margin=2';
    if (img) {
      img.onload = function() {
        show(loading, false);
        show(img, true);
      };
      img.src = qrUrl;
    }
  }

  var api = {
    openVideoCardTextEditor: openVideoCardTextEditor,
    createIslandCardFromProfile: createIslandCardFromProfile,
    prepareIslandCardUpload: prepareIslandCardUpload,
    selectIslandCardUpload: selectIslandCardUpload,
    init: init,
    load: load,
    openMyCardEntry: openMyCardEntry,
    openMyCardDetail: openMyCardDetail,
    openQuicklyMyCard: openQuicklyMyCard,
    openMyCardWysiwyg: openMyCardWysiwyg,
    openCardRecordWysiwyg: openCardRecordWysiwyg,
    openMyCardVideoFlow: openMyCardVideoFlow,
    shareMyCard: shareMyCard,
    showMyQRCode: showMyQRCode,
    updateButton: updateButton,
    removeButton: removeButton,
    moveButton: moveButton
  };

  window.MyCardModule = api;
  window.initMyECard = function() { api.init(); return api.load(); };
  window.openMyCardEntry = openMyCardEntry;
  window.openMyCardDetail = openMyCardDetail;
  window.openQuicklyMyCard = openQuicklyMyCard;
  window.openMyCardWysiwyg = openMyCardWysiwyg;
  window.generateMyCardBusinessCopy = generateMyCardBusinessCopy;
  window.openCardRecordWysiwyg = openCardRecordWysiwyg;
  window.openMyCardVideoFlow = openMyCardVideoFlow;
  window.canOpenOwnCardVideoFromDetail = canOpenOwnCardVideoFromDetail;
  window.updateMyCardVideoButtonState = updateMyCardVideoButtonState;
  window.closeMyCardWysiwyg = closeMyCardWysiwyg;
  window.closeMyCardWysiwygEditor = closeMyCardWysiwygEditor;
  window.editMyCardWysiwygField = editMyCardWysiwygField;
  window.editMyCardWysiwygButton = editMyCardWysiwygButton;
  window.setMyCardWysiwygLayout = setMyCardWysiwygLayout;
  window.setMyCardWysiwygAlign = setMyCardWysiwygAlign;
  window.applyMyCardWysiwygEditor = applyMyCardWysiwygEditor;
  window.addMyCardWysiwygButton = addMyCardWysiwygButton;
  window.removeMyCardWysiwygButton = removeMyCardWysiwygButton;
  window.copyMyCardUrlVariant = copyMyCardUrlVariant;
  window.openMyCardWysiwygImageUpload = openMyCardWysiwygImageUpload;
  window.openMyCardWysiwygVideoUpload = openMyCardWysiwygVideoUpload;
  window.getMyVideoUploadContext = getMyVideoUploadContext;
  window.getMyCardUploadAspectRatio = getMyCardUploadAspectRatio;
  window.saveMyCardWysiwyg = saveMyCardWysiwyg;
  window.changeMyLayout = handleLayoutChange;
  window.focusMyECardSection = focusMyECardSection;
  window.addMyV1Button = addV1Button;
  window.updateMyV1Button = updateButton;
  window.removeMyV1Button = removeButton;
  window.moveMyV1Button = moveButton;
  window.updateMyECardPreview = updatePreview;
  window.setMyUploadImage = setMyUploadImage;
  window.saveMyECardConfig = saveMyECardConfig;
  window.applyMyVideoCardMedia = applyMyVideoCardMedia;
  window.generateCardFromProfile = generateCardFromProfile;
  window.applyMyCardTemplate = applyMyCardTemplate;
  window.showMyQRCode = showMyQRCode;
  window.shareMyCard = shareMyCard;
  // While the shared canvas is showing an independent campaign, older global
  // personal-card controls cannot redirect it into a resolver/save/share path.
  function personalCardAction(action) {
    return function() { if (videoCardTextSession) return false; return action.apply(this, arguments); };
  }
  Object.keys(api).forEach(function(name) {
    if (name !== 'openVideoCardTextEditor') api[name] = personalCardAction(api[name]);
  });
  ['openMyCardEntry','openMyCardDetail','openQuicklyMyCard','openMyCardWysiwyg','generateMyCardBusinessCopy','openCardRecordWysiwyg','openMyCardVideoFlow',
    'updateMyCardVideoButtonState','setMyCardWysiwygLayout','setMyCardWysiwygAlign','copyMyCardUrlVariant','openMyCardWysiwygImageUpload','changeMyLayout',
    'focusMyECardSection','addMyV1Button','updateMyV1Button','removeMyV1Button','moveMyV1Button','setMyUploadImage','saveMyECardConfig',
    'applyMyVideoCardMedia','generateCardFromProfile','applyMyCardTemplate','showMyQRCode','shareMyCard','startMyCardBusinessCopy'].forEach(function(name) {
    if (typeof window[name] === 'function') window[name] = personalCardAction(window[name]);
  });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scheduleQuicklyMyCardOpen);
  } else {
    scheduleQuicklyMyCardOpen();
  }
})();
