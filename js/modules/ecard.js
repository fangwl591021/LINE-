// ✅ 宣告全域變數存放當前編輯的按鈕
window.currentEcardButtons = [];
window.currentEcardImgs = { landscape: '', portrait: '', square: '' };
window.currentEcardRatios = { landscape: '20:13', portrait: '400:600', square: '1:1' };
window.__ecardAutoSyncBound = window.__ecardAutoSyncBound || false;
window.currentEcardLinksV2 = false;
let ecardPortraitWebImage = null;

const ECardAutoDefaults = {
  lineUrl: 'https://lin.ee/y7h8BUF',
  addressUrl: 'https://www.google.com/maps',
  legacyIntroUrl: 'https://lihi2.me/yXhCf'
};

function readECardField(name, fallbackCard) {
  const input = document.getElementById('edit-' + name);
  const live = input ? String(input.value || '').trim() : '';
  if (live) return live;
  return String((fallbackCard || window.currentCard || {})[name] || '').trim();
}

function readECardCardValue(card, keys) {
  const source = card || window.currentCard || {};
  for (const key of keys) {
    const value = source[key];
    if (value !== undefined && value !== null && String(value).trim()) {
      return String(value).trim();
    }
  }
  return '';
}

function parseStoredECardConfig(card) {
  const source = card || {};
  const candidates = [
    source.customConfig,
    source.custom_config,
    source.ecardConfig,
    source['自訂名片設定'],
    source['電子名片設定'],
    source['自訂版面'],
    source['名片設定'],
    source['?芾???閮剖?']
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    if (typeof raw === 'object') return raw;
    try {
      const parsed = JSON.parse(String(raw));
      if (parsed && typeof parsed === 'object') return parsed;
    } catch (e) {}
  }
  return {};
}


function firstPhoneForTel(value) {
  if (window.CardLinks) return window.CardLinks.phoneNumbers(value)[0] || '';
  const raw = String(value || '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/＋/g, '+').trim();
  if (/fax|傳真|传真/i.test(raw)) return '';
  if (!raw) return '';
  const candidates = raw.match(/(?:\+?886|00886)?[\s().-]*0?9(?:[\s().-]*\d){8}|\+?\d(?:[\s().-]*\d){6,14}/g) || [];
  for (const candidate of candidates) {
    let phone = candidate.replace(/[^0-9+]/g, '');
    if (phone.startsWith('00886')) phone = '+886' + phone.slice(5);
    if (/^\+?\d{7,16}$/.test(phone)) return phone;
  }
  const compact = raw.replace(/[^0-9+]/g, '');
  if (/^09\d{18,}$/.test(compact)) return compact.slice(0, 10);
  if (/^\+?\d{7,16}$/.test(compact)) return compact;
  return '';
}
function normalizeTelValue(value) {
  const clean = firstPhoneForTel(value);
  return clean ? 'tel:' + clean : 'tel:XXXXXXXXXX';
}

function normalizeUrlValue(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const match = raw.match(/https?:\/\/[^\s,，;；]+/i);
  if (match) return match[0];
  if (/^line\.me|^lin\.ee/i.test(raw)) return 'https://' + raw;
  return '';
}

function normalizeECardDescriptionText(value) {
  return String(value || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildECardDescription(card, config) {
  const explicit = normalizeECardDescriptionText(config?.desc || readECardCardValue(card, ['profileDescription', 'services', 'description', 'desc', '\u670d\u52d9\u9805\u76ee']));
  if (explicit) return explicit;
  const company = readECardCardValue(card, ['companyName', 'company', '\u516c\u53f8\u540d\u7a31']);
  const department = readECardCardValue(card, ['department', '\u90e8\u9580']);
  const jobTitle = readECardCardValue(card, ['jobTitle', 'position', '\u8077\u7a31']);
  const position = [department, jobTitle].filter(Boolean).join(' ');
  if (company && position) return `任職於${company}，職務為${position}。歡迎透過名片上的聯絡方式洽詢。`;
  if (company) return `任職於${company}。歡迎透過名片上的聯絡方式洽詢。`;
  if (position) return `職務為${position}。歡迎透過名片上的聯絡方式洽詢。`;
  return '歡迎透過名片上的聯絡方式洽詢。';
}

function lineUrlFromSocialValue(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw);
    const entries = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object'
        ? Object.entries(parsed).map(([type, item]) => item && typeof item === 'object' ? { t:type, ...item } : { t:type, u:item })
        : [];
    for (const item of entries) {
      const type = String(item?.t || item?.type || item?.platform || item?.name || '').toLowerCase();
      const url = String(item?.u || item?.url || item?.uri || item?.value || item?.link || '').trim();
      if ((type.includes('line') || /^https?:\/\/(?:line\.me|lin\.ee)\//i.test(url)) && /^https?:\/\/(?:line\.me|lin\.ee)\//i.test(url)) return url;
    }
  } catch (e) {}
  const match = raw.match(/https?:\/\/(?:line\.me|lin\.ee)\/[^\s,，;；|｜"'<>}\]]+/i);
  if (match) return match[0];
  return /^(?:line\.me|lin\.ee)\//i.test(raw) ? 'https://' + raw : '';
}

function buildGoogleMapsUrl(address) {
  const cleanAddress = String(address || '').trim();
  return cleanAddress
    ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(cleanAddress)
    : ECardAutoDefaults.addressUrl;
}

function normalizeECardActionUriForSave(value) {
  const raw = String(value || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (!raw) return { value: '', error: '請輸入按鈕連結。' };

  if (/^mailto:/i.test(raw)) {
    const email = raw.replace(/^mailto:/i, '').trim();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { value: 'mailto:' + email };
    return { value: '', error: 'Email 格式錯誤，請確認 @ 與網域。' };
  }

  if (/^tel:/i.test(raw)) {
    const phone = firstPhoneForTel(raw.replace(/^tel:/i, ''));
    if (phone) return { value: 'tel:' + phone };
    return { value: '', error: '電話格式錯誤，請輸入 7 到 16 碼電話。' };
  }

  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) {
    return { value: 'mailto:' + raw };
  }

  const compactPhone = firstPhoneForTel(raw);
  if (compactPhone) {
    return { value: 'tel:' + compactPhone };
  }

  if (/^(https?:\/\/|line:\/\/)/i.test(raw)) {
    if (/\s/.test(raw)) return { value: '', error: '網址不能包含空白。' };
    return { value: raw };
  }

  if (/^(line\.me|lin\.ee|lihi\d?\.me|maps\.app\.goo\.gl|www\.)/i.test(raw) ||
      /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(raw)) {
    if (/\s/.test(raw)) return { value: '', error: '網址不能包含空白。' };
    return { value: 'https://' + raw };
  }

  return { value: '', error: '連結格式錯誤，請輸入網址、電話或 Email。' };
}

function normalizeECardButtonsForSave(buttons) {
  for (const button of (Array.isArray(buttons) ? buttons : [])) {
    const error = window.CardLinks?.phoneButtonError(button);
    if (error) throw new Error(error);
  }
  if (window.currentEcardLinksV2) return window.CardLinks.normalize(buttons, true);
  return (Array.isArray(buttons) ? buttons : []).map((button, index) => {
    const label = String(button?.l || '').trim();
    const uri = String(button?.u || '').trim();
    if (!label && !uri) return null;
    if (!label) throw new Error(`第 ${index + 1} 顆按鈕缺少文字。`);
    const normalized = normalizeECardActionUriForSave(uri);
    if (normalized.error) throw new Error(`第 ${index + 1} 顆按鈕「${label}」${normalized.error}`);
    return {
      l: label,
      u: normalized.value,
      c: /^#[0-9a-f]{6}$/i.test(button?.c || '') ? button.c : '#06C755'
    };
  }).filter(Boolean).slice(0, 4);
}

function getECardButtonKind(button, index) {
  const label = String(button?.l || '').toLowerCase();
  const url = String(button?.u || '').toLowerCase();
  if (label.includes('line') || label.includes('好友') || url.includes('lin.ee') || url.includes('line.me')) return 'line';
  if (label.includes('電話') || label.includes('手機') || url.startsWith('tel:')) return 'phone';
  if (label.includes('地址') || label.includes('地圖') || url.includes('google.com/maps')) return 'address';
  if (label.includes('包租公') || label.includes('簡介') || url.includes('lihi2.me')) return 'address';
  if (index === 0) return 'line';
  if (index === 1) return 'phone';
  if (index === 2) return 'address';
  return 'custom';
}

function buildAutoECardButtons(card, existingButtons) {
  // An explicit array is the user's choice, including deleting every button.
  if (Array.isArray(existingButtons)) return existingButtons.filter(button => !window.CardLinks?.phoneButtonError(button)).map(button => ({ ...button }));
  return buildRecognizedCardButtons(card);
}

function buildRecognizedCardButtons(card) {
  if (window.CardLinks) return window.CardLinks.recognized(card);
  const buttons = [], seen = new Set();
  const value = keys => readECardCardValue(card, keys);
  const add = (l, u, c) => {
    if (!u || seen.has(u)) return;
    seen.add(u); buttons.push({ l, u, c });
  };
  const parts = raw => String(raw || '').split(/[\n,，;；]+/).map(s => s.trim()).filter(Boolean);
  const phones = (raw, label, color) => parts(raw).forEach(part => {
    const phone = firstPhoneForTel(part);
    if (phone) add(label, 'tel:' + phone, color);
  });
  const website = raw => {
    const text = String(raw || '').trim();
    if (!text || /\s/.test(text) || (/^[a-z][a-z\d+.-]*:/i.test(text) && !/^https?:\/\//i.test(text))) return '';
    try {
      const url = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text);
      return /^https?:$/.test(url.protocol) && url.hostname.includes('.') && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
  };
  phones(value(['手機號碼', 'mobile', 'phone']), '行動電話', '#3B82F6');
  phones(value(['公司電話', 'companyPhone', 'officePhone', 'office_phone', 'company_phone', 'tel']), '公司電話', '#0891B2');
  parts(value(['電子郵件', 'Email', 'email'])).forEach(email => {
    email = email.replace(/^mailto:/i, '');
    if (/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) add('電子郵件', 'mailto:' + email, '#F59E0B');
  });
  parts(value(['公司網址', 'websiteUrl', 'website_url', 'website', 'Website'])).forEach(url => add('官方網站', website(url), '#64748B'));
  const address = value(['公司地址', 'address', 'companyAddress', 'company_address', '地址']);
  if (address) add('地圖導航', 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(address), '#1E293B');
  let socials = value(['社群帳號', 'socials', 'social', 'lineUrl', 'line_url']);
  try { socials = JSON.parse(socials); } catch { socials = socials ? [{ t: 'LINE', u: lineUrlFromSocialValue(socials) }] : []; }
  if (socials && !Array.isArray(socials) && typeof socials === 'object') {
    socials = Object.entries(socials).map(([t, item]) => typeof item === 'object' ? { t, ...item } : { t, u: item });
  }
  if (Array.isArray(socials)) socials.forEach(item => add(String(item.t || item.type || '社群連結'), website(item.u || item.url || item.uri), '#06C755'));
  return buttons;
}
window.buildRecognizedCardButtons = buildRecognizedCardButtons;


window.currentEcardVideoEnabled = window.currentEcardVideoEnabled || false;
window.currentEcardVideoUrl = window.currentEcardVideoUrl || '';
let ecardVideoEditCard = null;
let ecardVideoDimensions = null;
let ecardVideoPoster = null;

function readECardVideoUrl(config) {
  return String(config.videoUrl || config.video_url || config.heroVideoUrl || '').trim();
}

function isECardVideoRecord(card, config = parseStoredECardConfig(card)) {
  return !!readECardVideoUrl(config) || config.cardType === 'video' || config.cardVersion === 'video' ||
    config.videoCard === true || String(card?.rowId || '').startsWith('CARD_VIDEO_');
}

function getECardVideoPreview(config) {
  return cleanECardFlexImageUrl(window.getVideoCardPreview?.(config));
}

function getECardRoleText() {
  const profile = window.currentUserProfile || {};
  const current = window.currentUser || {};
  const candidates = [
    window.userRole,
    window.currentUserRole,
    profile.role,
    profile.userRole,
    profile.accountRole,
    profile.memberRole,
    profile.type,
    profile.identity,
    profile.permission,
    profile.roleLabel,
    profile.roleName,
    profile.title,
    current.role,
    current.userRole,
    current.accountRole,
    current.memberRole,
    current.type,
    current.identity,
    current.permission,
    current.roleLabel,
    current.roleName,
    current.title,
    profile.isTenant ? 'tenant' : '',
    current.isTenant ? 'tenant' : '',
    profile.isStoreManager ? 'store manager' : '',
    current.isStoreManager ? 'store manager' : '',
    profile.isStoreOwner ? 'store owner' : '',
    current.isStoreOwner ? 'store owner' : ''
  ];
  return candidates.filter(value => value !== null && value !== undefined && value !== '').join(' ').toLowerCase();
}

function canUseECardVideoFlow() {
  const text = getECardRoleText();
  return !!text && /admin|administrator|superadmin|tenant|store|shop|manager|merchant|vendor|dealer|owner|總管|管理員|租戶|店長|店家|商家|經銷商/.test(text);
}

window.updateECardVideoButtonState = function() {
  const allowed = !!window.canOpenOwnCardVideoFromDetail?.(window.currentCard);
  const btn = document.getElementById('btn-open-ecard-video-card');
  if (btn) {
    btn.hidden = !allowed;
    btn.style.display = allowed ? '' : 'none';
    btn.tabIndex = allowed ? 0 : -1;
    btn.setAttribute('aria-hidden', String(!allowed));
    btn.disabled = !allowed;
    btn.setAttribute('aria-disabled', allowed ? 'false' : 'true');
    btn.title = allowed ? '開啟影音名片' : '影音名片僅限總管與雙向店家使用';
    btn.className = allowed
      ? 'flex-1 py-2 rounded-lg bg-white text-blue-600 shadow-sm font-bold text-[12px] tracking-tight flex items-center justify-center gap-1 active:scale-95 transition-all'
      : 'flex-1 py-2 rounded-lg bg-slate-200 text-slate-400 font-bold text-[12px] tracking-tight flex items-center justify-center gap-1 cursor-not-allowed opacity-70 transition-all';
  }
  const section = document.getElementById('ecard-video-card-settings');
  if (section) {
    section.classList.toggle('hidden', !(allowed && window.currentEcardVideoEnabled));
    section.classList.toggle('opacity-45', !allowed);
  }
  const input = document.getElementById('v1-video-url');
  if (input) input.disabled = !allowed;
};

window.openECardVideoFlow = function(evt) {
  if (evt && evt.preventDefault) evt.preventDefault();
  window.updateECardVideoButtonState();
  if (!window.canOpenOwnCardVideoFromDetail?.(window.currentCard)) return;
  return window.openMyCardVideoFlow(evt, window.currentCard);
};

window.setECardVideoUrl = function(value, dimensions, poster) {
  if (!canUseECardVideoFlow() || !window.currentCard || ecardVideoEditCard !== window.currentCard ||
      !window.currentEcardVideoEnabled) return;
  const url = cleanECardFlexHttpsUri(value);
  if (!url) return;
  const videoDimensions = dimensions
    ? { url, width: dimensions.width, height: dimensions.height }
    : ecardVideoDimensions;
  ecardVideoDimensions = window.getVideoCardDimensions?.({ videoUrl: url, videoDimensions }) || null;
  ecardVideoPoster = poster;
  window.currentEcardVideoUrl = url;
  const input = document.getElementById('v1-video-url');
  if (input) input.value = url;
  if (typeof window.updateECardPreview === 'function') window.updateECardPreview();
};
window.syncECardButtonsFromFields = function(options = {}) {
  if (!window.currentCard && !options.card) return window.currentEcardButtons || [];
  window.currentEcardButtons = buildAutoECardButtons(options.card || window.currentCard, window.currentEcardButtons);
  if (options.render !== false) {
    window.renderV1Buttons();
    window.updateECardPreview();
  }
  return window.currentEcardButtons;
};

window.buildECardConfigFromFields = function() {
  if (document.getElementById('v1-video-url')?.dataset?.videoUploading === '1') {
    throw new Error('影片上傳中，請等上傳完成後再試。');
  }
  const layoutVal = document.querySelector('input[name="ecard-layout"]:checked')?.value || 'landscape';
  window.syncECardButtonsFromFields({ render: false });
  window.currentEcardButtons = normalizeECardButtonsForSave(window.currentEcardButtons);
  const storedConfig = parseStoredECardConfig(window.currentCard);
  const editingVideo = !!window.currentCard && ecardVideoEditCard === window.currentCard &&
    window.currentEcardVideoEnabled && canUseECardVideoFlow();
  const videoUrl = editingVideo ? window.currentEcardVideoUrl : readECardVideoUrl(storedConfig);
  const videoDimensions = editingVideo ? ecardVideoDimensions : storedConfig.videoDimensions;
  const videoConfig = { ...storedConfig, videoUrl, videoDimensions, thumbnailUrl: ecardVideoPoster || storedConfig.thumbnailUrl };
  const videoPreview = editingVideo && videoUrl ? getECardVideoPreview(videoConfig) : '';
  const portraitUrl = window.currentEcardImgs.portrait;
  const portraitWebImage = ecardPortraitWebImage && ecardPortraitWebImage.card === window.currentCard
    ? getMatchingPortraitWebImage(ecardPortraitWebImage.image, portraitUrl)
    : null;
  return {
    ...(window.currentEcardLinksV2 ? window.CardLinks.project(storedConfig, window.currentCard, true) : storedConfig),
    ...(window.currentEcardLinksV2 ? { _cardLinksEditing:'v2' } : {}),
    layoutStyle: layoutVal,
    imgUrl: videoPreview || window.currentEcardImgs.landscape,
    ...(videoPreview ? { thumbnailUrl: videoPreview, previewUrl: videoPreview } : {}),
    imgUrlPortrait: portraitUrl,
    // The server merges saved fields, so send null to clear an old pair.
    ...(portraitWebImage || storedConfig.portraitWebImage ? { portraitWebImage } : {}),
    imgUrlSquare: window.currentEcardImgs.square,
    imgRatioLandscape: '20:13',
    imgRatioPortrait: window.currentEcardRatios.portrait.replace('/', ':'),
    imgRatioSquare: '1:1',
    desc: document.getElementById('edit-服務項目')?.value || '',
    descAlign: window.currentDescAlign || 'start',
    descColor: document.getElementById('edit-desc-color')?.value || '#666666',
    cardType: videoUrl || isECardVideoRecord(window.currentCard, storedConfig) ? 'video' : 'v1',
    videoUrl,
    ...(editingVideo && (videoDimensions || storedConfig.videoDimensions) ? { videoDimensions } : {}),
    buttons: window.currentEcardButtons
  };
};

function cleanECardFlexUri(uri) {
  const normalized = normalizeECardActionUriForSave(uri);
  if (!normalized.error) return normalized.value;
  const value = String(uri || '').trim();
  if (/^https?:\/\//i.test(value)) return value;
  if (/^line:\/\//i.test(value)) return value;
  if (/^tel:/i.test(value)) {
    const phone = value.replace(/^tel:/i, '').replace(/[^0-9+]/g, '');
    return phone ? 'tel:' + phone : '';
  }
  if (/^(line\.me|lin\.ee|lihi\d?\.me)/i.test(value)) return 'https://' + value;
  return '';
}

function toAbsoluteECardUrl(url) {
  const value = String(url || '').trim();
  if (!value) return '';
  if (/^https:\/\/photoman\.fangwl591021\.workers\.dev\//i.test(value)) {
    return value.replace(/^https:\/\/photoman\.fangwl591021\.workers\.dev/i, 'https://pub-1e42b8765b1e4675bfb7be60f0e785ca.r2.dev');
  }
  if (/^https:\/\//i.test(value)) return value;
  if (/^\/\//.test(value)) return 'https:' + value;
  if (/^(line\.me|lin\.ee|lihi\d?\.me)/i.test(value)) return 'https://' + value;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return value;
  try {
    const path = window.location.pathname || '/LINE-/';
    const basePath = path.endsWith('/') ? path : path.replace(/\/[^/]*$/, '/');
    return new URL(value, window.location.origin + basePath).toString();
  } catch (e) {
    return value;
  }
}

function cleanECardFlexImageUrl(url) {
  const value = toAbsoluteECardUrl(url);
  return /^https:\/\//i.test(value) ? value : '';
}

function getMatchingPortraitWebImage(image, portraitUrl) {
  const shareUrl = String(portraitUrl || '').trim();
  const url = typeof image?.url === 'string' ? image.url.trim() : '';
  if (!shareUrl || image?.shareUrl !== shareUrl || url === shareUrl || !/^https:\/\//i.test(url)) return null;
  try {
    const parsed = new URL(url);
    return parsed.username || parsed.password ? null : { shareUrl, url };
  } catch {
    return null;
  }
}

function cleanECardFlexHttpsUri(uri) {
  const value = toAbsoluteECardUrl(uri);
  return /^https:\/\//i.test(value) ? value : '';
}

function buildECardHeroWithShareBadge(imgUrl, aspectRatio, badgeUrl) {
  const image = {
    type: 'image',
    url: imgUrl,
    size: 'full',
    aspectRatio,
    aspectMode: 'cover'
  };
  if (badgeUrl) image.action = { type: 'uri', uri: badgeUrl };

  const contents = [image];
  const shareActionUrl = appendECardShareMode(badgeUrl);
  if (shareActionUrl) {
    contents.push({
      type: 'box',
      layout: 'vertical',
      position: 'absolute',
      offsetTop: '12px',
      offsetEnd: '12px',
      backgroundColor: '#EF4444',
      cornerRadius: '20px',
      paddingTop: '6px',
      paddingBottom: '6px',
      paddingStart: '14px',
      paddingEnd: '14px',
      contents: [{
        type: 'text',
        text: '分享',
        color: '#FFFFFF',
        size: 'xs',
        weight: 'bold',
        align: 'center'
      }],
      action: { type: 'uri', uri: shareActionUrl }
    });
  }

  return {
    type: 'box',
    layout: 'vertical',
    paddingAll: '0px',
    contents
  };
}

function buildECardShareHeader(badgeUrl, likeCount) {
  const shareActionUrl = appendECardShareMode(badgeUrl);
  const likeActionUrl = buildECardLikeUrl(badgeUrl);
  if (!shareActionUrl) return undefined;
  return {
    type: 'box',
    layout: 'horizontal',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingAll: '8px',
    contents: [{
      type: 'box',
      layout: 'horizontal',
      alignItems: 'center',
      spacing: 'xs',
      backgroundColor: '#F1F5F9',
      width: '65px',
      height: '25px',
      cornerRadius: '6px',
      paddingStart: '8px',
      paddingEnd: '8px',
      contents: [
        { type: 'text', text: '\uD83D\uDC4D', size: 'xs', flex: 0 },
        { type: 'text', text: String(Math.max(0, Number(likeCount || 0) || 0)), weight: 'bold', color: '#334155', size: 'xs', flex: 1 }
      ],
      action: likeActionUrl ? { type: 'uri', uri: likeActionUrl } : undefined
    }, {
      type: 'box',
      layout: 'vertical',
      justifyContent: 'center',
      backgroundColor: '#EF4444',
      width: '65px',
      height: '25px',
      cornerRadius: '25px',
      contents: [{
        type: 'text',
        text: '分享',
        weight: 'bold',
        align: 'center',
        color: '#FFFFFF',
        size: 'xs'
      }],
      action: { type: 'uri', uri: shareActionUrl }
    }]
  };
}

function buildLocalECardFlexMessageLegacy(card, config, shareUrl) {
  if (readECardVideoUrl(config)) return buildLocalECardFlexMessage(card, config, shareUrl);
  const layoutStyle = String(config.layoutStyle || config.layout || 'landscape').trim();
  const rawImgUrl = (
    layoutStyle === 'portrait' ? (config.imgUrlPortrait || config.imgUrl || card['名片圖檔']) :
    layoutStyle === 'square' ? (config.imgUrlSquare || config.imgUrl || card['名片圖檔']) :
    (config.imgUrl || config.imgUrlLandscape || card['名片圖檔'])
  );
  const imgUrl = cleanECardFlexImageUrl(rawImgUrl) || 'https://images.unsplash.com/photo-1616628188550-808682f3926d?w=800&q=80';
  const aspectRatio = layoutStyle === 'portrait'
    ? (config.imgRatioPortrait || '400:600')
    : (layoutStyle === 'square' ? (config.imgRatioSquare || '1:1') : (config.imgRatioLandscape || '20:13'));
  const imageAspectMode = 'cover';
  const badgeUrl = cleanECardFlexHttpsUri(shareUrl || buildECardShareUrl(card.rowId || card.rowID || card.id || ''));
  const shareActionUrl = appendECardShareMode(badgeUrl);
  let buttons = (Array.isArray(config.buttons) ? config.buttons : [])
    .map(btn => ({
      label: String(btn?.l || '').trim(),
      uri: cleanECardFlexUri(btn?.u),
      color: btn?.c || '#06C755'
    }))
    .filter(btn => btn.label && btn.uri)
    .map(btn => ({
      type: 'button',
      style: 'primary',
      color: btn.color,
      height: 'sm',
      action: { type: 'uri', label: btn.label.substring(0, 40), uri: btn.uri }
    }));
  // Contact cards retain every reviewed contact action.

  return JSON.parse(JSON.stringify({
    type: 'bubble',
    size: layoutStyle === 'portrait' ? 'giga' : 'mega',
    header: {
      type: 'box',
      layout: 'vertical',
      paddingAll: '8px',
      contents: [{
        type: 'button',
        style: 'primary',
        color: '#EF4444',
        height: 'sm',
        action: shareActionUrl ? { type: 'uri', label: '分享名片', uri: shareActionUrl } : undefined
      }]
    },
    hero: {
      type: 'image',
      url: imgUrl,
      size: 'full',
      aspectRatio,
      aspectMode: imageAspectMode,
      action: badgeUrl ? { type: 'uri', uri: badgeUrl } : undefined
    },
    body: {
      type: 'box',
      layout: 'vertical',
      paddingAll: '15px',
      contents: [
        { type: 'text', text: String(config.title || card['姓名'] || ' ').trim() || ' ', weight: 'bold', size: 'xl', align: 'center', wrap: true },
        { type: 'text', text: buildECardDescription(card, config), size: 'sm', margin: 'md', color: config.descColor || '#666666', wrap: true, align: config.descAlign || 'start' }
      ]
    },
    footer: buttons.length ? { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '10px', contents: buttons } : undefined
  }));
}

function buildECardVideoWatchUrl(cardUrl, videoUrl) {
  try {
    const url = new URL(cardUrl);
    if (!url.searchParams.has('shareCardId') && !url.searchParams.has('webCardId')) return videoUrl;
    url.searchParams.set('web', '1');
    url.searchParams.delete('share');
    url.searchParams.delete('send');
    return url.toString();
  } catch {
    return videoUrl;
  }
}

function buildLocalECardFlexMessage(card, config, shareUrl) {
  const savedConfig = parseStoredECardConfig(card);
  config = Object.assign({}, savedConfig, config || {});
  const linksV2 = window.CardLinksRuntime?.enabled() === true;
  if (linksV2) config = window.CardLinks.project(config, card, true);
  const rawLayoutStyle = String(config.layoutStyle || config.layout || 'landscape').trim();
  const cleanVideoUrl = cleanECardFlexHttpsUri(readECardVideoUrl(config));
  const isVideoCard = !!cleanVideoUrl || config.cardType === 'video' || config.cardVersion === 'video' || config.videoCard === true;
  const layoutStyle = isVideoCard ? 'landscape' : rawLayoutStyle;
  const cardImageUrl = readECardCardValue(card, ['imageUrl', 'image_url', 'cardImage', 'card_image', '\u540d\u7247\u5716\u6a94']);
  const rawImgUrl = isVideoCard
    ? (config.thumbnailUrl || config.previewUrl || config.imgUrl || config.imgUrlLandscape || cardImageUrl || config.imgUrlSquare)
    : (layoutStyle === 'portrait'
      ? (config.imgUrlPortrait || config.imgUrl || cardImageUrl)
      : (layoutStyle === 'square'
        ? (config.imgUrlSquare || config.imgUrl || cardImageUrl)
        : (config.imgUrl || config.imgUrlLandscape || cardImageUrl)));
  const imgUrl = cleanECardFlexImageUrl(rawImgUrl) || 'https://images.unsplash.com/photo-1616628188550-808682f3926d?w=800&q=80';
  const aspectRatio = layoutStyle === 'portrait'
    ? (config.imgRatioPortrait || '400:600')
    : (layoutStyle === 'square' ? (config.imgRatioSquare || '1:1') : (config.imgRatioLandscape || '20:13'));
  const imageAspectMode = 'cover';
  const badgeUrl = cleanECardFlexHttpsUri(shareUrl || buildECardShareUrl(card.rowId || card.rowID || card.id || ''));
  const titleText = String(config.title || readECardCardValue(card, ['name', 'title', '\u59d3\u540d']) || '\u6578\u4f4d\u540d\u7247').trim() || '\u6578\u4f4d\u540d\u7247';
  const bodyText = buildECardDescription(card, config);
  const buttonSource = buildAutoECardButtons(card, config.buttons);
  let buttons = buttonSource
    .map(btn => ({
      label: String(btn?.l || btn?.label || '').trim(),
      uri: cleanECardFlexUri(btn?.u || btn?.url || btn?.uri),
      color: /^#[0-9a-f]{6}$/i.test(String(btn?.c || btn?.color || '')) ? (btn.c || btn.color) : '#06C755'
    }))
    .filter(btn => btn.label && btn.uri)
    .map(btn => ({
      type: 'button',
      style: 'primary',
      color: btn.color,
      height: 'sm',
      action: { type: 'uri', label: btn.label.substring(0, 40), uri: btn.uri }
    }));

  // Contact cards retain every reviewed contact action.

  if (linksV2) buttons = window.CardLinks.flexRows(config.buttons);
  let hero = {
    type: 'image',
    url: imgUrl,
    size: 'full',
    aspectRatio,
    aspectMode: imageAspectMode,
    action: badgeUrl ? { type: 'uri', uri: badgeUrl } : undefined
  };
  if (cleanVideoUrl) {
    const videoRatio = window.getVideoCardAspectRatio?.(config) || aspectRatio;
    const [width, height] = videoRatio.split(':').map(Number);
    const watchButton = {
      type: 'box',
      layout: 'vertical',
      paddingAll: '12px',
      contents: [{
        type: 'button',
        style: 'primary',
        height: 'sm',
        action: { type: 'uri', label: '觀看影片', uri: buildECardVideoWatchUrl(badgeUrl, cleanVideoUrl) }
      }]
    };
    hero = height > width * 3 ? watchButton : {
      type: 'video',
      url: cleanVideoUrl,
      previewUrl: getECardVideoPreview(config) || imgUrl,
      aspectRatio: videoRatio,
      altContent: watchButton
    };
  }
  const bubble = {
    type: 'bubble',
    size: layoutStyle === 'portrait' ? 'giga' : 'mega',
    header: buildECardShareHeader(badgeUrl, config.socialLikeCount),
    hero,
    body: {
      type: 'box',
      layout: 'vertical',
      paddingAll: '15px',
      contents: [
        {
          type: 'text',
          text: titleText,
          weight: 'bold',
          size: 'xl',
          align: 'center',
          wrap: true
        },
        {
          type: 'text',
          text: bodyText,
          size: 'sm',
          margin: 'md',
          color: /^#[0-9a-f]{6}$/i.test(String(config.descColor || '')) ? config.descColor : '#666666',
          wrap: true,
          align: ['start', 'end', 'center'].includes(config.descAlign) ? config.descAlign : 'start'
        }
      ]
    }
  };
  if (buttons.length) {
    bubble.footer = {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      paddingAll: '10px',
      contents: buttons
    };
  }
  return bubble;
}

window.buildLocalECardFlexMessage = buildLocalECardFlexMessage;

function bindECardFieldAutoSync() {
  if (window.__ecardAutoSyncBound) return;
  window.__ecardAutoSyncBound = true;
  document.addEventListener('input', function(evt) {
    const id = evt.target && evt.target.id;
    if (!['edit-手機號碼', 'edit-公司電話', 'edit-公司網址', 'edit-社群帳號', 'edit-服務項目'].includes(id)) return;
    if (typeof window.syncECardButtonsFromFields === 'function') {
      window.syncECardButtonsFromFields({ render: true });
    }
  });
}

/**
 * 載入名片設定到 UI (請確保在 cards.js 的 openCardDetail 中呼叫此函數)
 * 範例呼叫: window.initECardSettings(cardData);
 */
let ecardInitSequence = 0;
window.initECardSettings = async function(card) {
  if (!card) return;
  const sequence = ++ecardInitSequence;
  ecardPortraitWebImage = null;
  const enabled = !!(window.CardLinksRuntime && await window.CardLinksRuntime.refresh());
  if (sequence !== ecardInitSequence || (window.currentCard && String(window.currentCard.rowId || '') !== String(card.rowId || ''))) return;
  window.currentEcardLinksV2 = enabled;
  bindECardFieldAutoSync();

  // 1. 安全解析 JSON
  let cfg = parseStoredECardConfig(card);
  if (window.currentEcardLinksV2) cfg = window.CardLinks.project(cfg, card, true);

  window.currentEcardImgs = {
    landscape: cleanECardFlexImageUrl(cfg.imgUrl || card['名片圖檔'] || ''),
    portrait: cleanECardFlexImageUrl(cfg.imgUrlPortrait || ''),
    square: cleanECardFlexImageUrl(cfg.imgUrlSquare || '')
  };
  const portraitWebImage = getMatchingPortraitWebImage(cfg.portraitWebImage, window.currentEcardImgs.portrait);
  if (portraitWebImage) ecardPortraitWebImage = { card, image: portraitWebImage };
  
  window.currentEcardRatios = {
    landscape: cfg.imgRatioLandscape || '20:13',
    portrait: cfg.imgRatioPortrait || '400:600',
    square: cfg.imgRatioSquare || '1:1'
  };

  // 2. 版型設定 (優先取 JSON，預設 landscape)
  let layoutVal = cfg.layoutStyle || cfg.layout || 'landscape';
  let layoutRadio = document.querySelector(`input[name="ecard-layout"][value="${layoutVal}"]`);
  if (layoutRadio) layoutRadio.checked = true;

  // 3. 封面圖片 (優先取 JSON，若無則抓取傳統「名片圖檔」欄位作為備援)
  bindOtherECardImageInput(layoutVal);

  // 4. 影片設定
  window.currentEcardVideoUrl = readECardVideoUrl(cfg);
  ecardVideoPoster = window.currentEcardVideoUrl ? getECardVideoPreview(cfg) : null;
  window.currentEcardVideoEnabled = isECardVideoRecord(card, cfg);
  ecardVideoEditCard = window.currentEcardVideoEnabled ? (window.currentCard || card) : null;
  ecardVideoDimensions = window.getVideoCardDimensions?.({ ...cfg, videoUrl: window.currentEcardVideoUrl }) || null;
  const videoInput = document.getElementById('v1-video-url');
  if (videoInput) videoInput.value = window.currentEcardVideoUrl;
  if (typeof window.updateECardVideoButtonState === 'function') window.updateECardVideoButtonState();

  // 5. 按鈕列表
  window.currentEcardButtons = buildAutoECardButtons(card, cfg.buttons);
  window.renderV1Buttons();

  // 6. 強制刷新預覽畫面
  window.updateECardPreview();
  if (typeof window.updateECardVideoButtonState === 'function') {
    window.updateECardVideoButtonState();
    setTimeout(window.updateECardVideoButtonState, 300);
    setTimeout(window.updateECardVideoButtonState, 1000);
  }
};

/**
 * 渲染底部按鈕列表
 */
window.renderV1Buttons = function() {
  const container = document.getElementById('v1-buttons-list');
  if (!container) return;
  
  if (window.currentEcardButtons.length === 0) {
    container.innerHTML = '<p class="text-[12px] text-slate-400">尚未設定任何按鈕</p>';
  } else {
    container.innerHTML = window.currentEcardButtons.map((b, i) => `
      <div class="border-b border-slate-100 pb-4 mb-4 last:border-b-0 last:pb-0 last:mb-0 space-y-3">
        <div class="flex items-center justify-between gap-3">
          <p class="text-[13px] font-black text-slate-700">按鈕 ${i + 1}</p>
          <button type="button" onclick="window.currentEcardButtons.splice(${i},1); window.renderV1Buttons(); window.updateECardPreview()" class="w-11 h-11 text-red-500 bg-red-50 hover:bg-red-100 rounded-xl shrink-0 transition-colors flex items-center justify-center" aria-label="刪除按鈕"><span class="material-symbols-outlined text-[18px]">delete</span></button>
        </div>
        <label class="block">
          <span class="block text-[13px] font-bold text-slate-600 mb-2">按鈕顏色</span>
          <div class="grid grid-cols-[52px_minmax(0,1fr)] gap-3 items-center">
            <input type="color" value="${/^#[0-9a-f]{6}$/i.test(b.c || '') ? b.c : '#06C755'}" class="w-[52px] h-[52px] p-1 cursor-pointer rounded-xl shrink-0 border border-blue-300 bg-white" onchange="window.currentEcardButtons[${i}].c=this.value; var next=this.parentElement.querySelector('.button-color-text'); if(next) next.value=this.value; window.updateECardPreview()">
            <input type="text" value="${escapeHTML(b.c || '#06C755')}" placeholder="#06C755" class="button-color-text min-w-0 w-full text-base font-mono bg-white border border-blue-300 outline-none focus:ring-2 focus:ring-blue-500 rounded-xl px-4 py-3" oninput="window.currentEcardButtons[${i}].c=this.value; window.updateECardPreview()">
          </div>
        </label>
        <label class="block">
          <span class="block text-[13px] font-bold text-slate-600 mb-2">按鈕文字</span>
          <input type="text" value="${escapeHTML(b.l || '')}" placeholder="例如：加入LINE好友" class="min-w-0 w-full text-base font-bold bg-white border border-blue-300 outline-none focus:ring-2 focus:ring-blue-500 rounded-xl px-4 py-3" oninput="window.currentEcardButtons[${i}].l=this.value; window.updateECardPreview()">
        </label>
        <label class="block">
          <span class="block text-[13px] font-bold text-slate-600 mb-2">網址 / 電話 / LINE 連結</span>
          <input type="text" value="${escapeHTML(b.u || '')}" placeholder="https://... 或 tel:0927136847" class="min-w-0 w-full text-base font-mono bg-white border border-blue-300 outline-none focus:ring-2 focus:ring-blue-500 rounded-xl px-4 py-3" oninput="window.currentEcardButtons[${i}].u=this.value; window.updateECardPreview()">
        </label>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick="window.moveV1Button(${i}, -1)" ${i === 0 ? 'disabled' : ''} class="h-11 rounded-xl border border-blue-200 bg-white text-slate-600 flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed active:scale-95 transition-transform"><span class="material-symbols-outlined text-[20px]">keyboard_arrow_up</span></button>
          <button type="button" onclick="window.moveV1Button(${i}, 1)" ${i === window.currentEcardButtons.length - 1 ? 'disabled' : ''} class="h-11 rounded-xl border border-blue-200 bg-white text-slate-600 flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed active:scale-95 transition-transform"><span class="material-symbols-outlined text-[20px]">keyboard_arrow_down</span></button>
        </div>
      </div>
    `).join('');
  }
};

window.moveV1Button = function(index, direction) {
  const nextIndex = index + direction;
  if (!Array.isArray(window.currentEcardButtons)) return;
  if (nextIndex < 0 || nextIndex >= window.currentEcardButtons.length) return;
  const moved = window.currentEcardButtons.splice(index, 1)[0];
  window.currentEcardButtons.splice(nextIndex, 0, moved);
  window.renderV1Buttons();
  window.updateECardPreview();
};

/**
 * 新增按鈕
 */
window.addV1Button = function() {
  window.currentEcardButtons.push({ l: '新按鈕', u: '', c: '#06C755' });
  window.renderV1Buttons();
  window.updateECardPreview();
};

/**
 * 切換版型時觸發
 */
window.changeOtherLayout = function() {
  const layoutStyle = document.querySelector('input[name="ecard-layout"]:checked')?.value || 'landscape';
  bindOtherECardImageInput(layoutStyle);
  window.updateECardPreview();
};

function bindOtherECardImageInput(layoutStyle) {
  const imgInput = document.getElementById('v1-img-url');
  if (imgInput) {
    imgInput.value = window.currentEcardImgs[layoutStyle] || '';
    imgInput.oninput = function() {
      window.currentEcardImgs[layoutStyle] = this.value;
      if (layoutStyle === 'portrait' && ecardPortraitWebImage?.image.shareUrl !== this.value.trim()) {
        ecardPortraitWebImage = null;
      }
      window.updateECardPreview();
    };
  }
}

function ecardLayoutFromImageRatio(ratio, fallback) {
    const text = String(ratio || '').trim();
    const parts = text.match(/^(\d+(?:\.\d+)?)[/:](\d+(?:\.\d+)?)$/);
    const value = parts ? Number(parts[1]) / Number(parts[2]) : Number(text);
    if (text === '1:1' || text === '1/1' || (Number.isFinite(value) && Math.abs(value - 1) < 0.01)) return 'square';
    if (text === '400:600' || text === '400/600' || text === '2:3' || text === '2/3' || (Number.isFinite(value) && Math.abs(value - (400 / 600)) < 0.01)) return 'portrait';
    if (text === '20:13' || text === '20/13' || (Number.isFinite(value) && Math.abs(value - (20 / 13)) < 0.01)) return 'landscape';
    return fallback || 'landscape';
}

function selectOtherECardLayout(layout) {
    const target = document.querySelector('input[name="ecard-layout"][value="' + layout + '"]');
    if (target) target.checked = true;
}

window.getOtherECardUploadLayout = function(ratio) {
  const currentLayout = document.querySelector('input[name="ecard-layout"]:checked')?.value || 'landscape';
  return ecardLayoutFromImageRatio(ratio, currentLayout);
};

window.setOtherUploadImage = function(url, ratio, webUrl) {
  const layoutStyle = window.getOtherECardUploadLayout(ratio);
  const cleanUrl = cleanECardFlexImageUrl(url);
  selectOtherECardLayout(layoutStyle);
  window.currentEcardImgs[layoutStyle] = cleanUrl || url;
  if (layoutStyle === 'portrait') {
    const image = getMatchingPortraitWebImage({ shareUrl: cleanUrl, url: webUrl }, cleanUrl);
    ecardPortraitWebImage = image ? { card: window.currentCard, image } : null;
  }
  if (ratio) window.currentEcardRatios[layoutStyle] = ratio.replace(':', '/');
  bindOtherECardImageInput(layoutStyle);
  window.updateECardPreview();
};

/**
 * 渲染預覽畫面 (完全對應 index.html 的欄位)
 */
window.updateECardPreview = function() {
  const area = document.getElementById('ecard-preview-area');
  if (!area) return;

  const layoutStyle = document.querySelector('input[name="ecard-layout"]:checked')?.value || 'landscape';
  const name = document.getElementById('edit-姓名')?.value || '姓名';
  const imgUrl = cleanECardFlexImageUrl(window.currentEcardImgs[layoutStyle]) || 'https://images.unsplash.com/photo-1616628188550-808682f3926d?w=800&q=80';
  
  const descRaw = document.getElementById('edit-服務項目')?.value || '';
  const desc = descRaw.replace(/\n/g, '<br>');
  const color = document.getElementById('edit-desc-color')?.value || '#666666';
  
  let align = 'left';
  
  if (document.getElementById('align-start')?.classList.contains('bg-white')) align = 'left';
  if (document.getElementById('align-end')?.classList.contains('bg-white')) align = 'right';
  if (window.currentDescAlign === 'start') align = 'left';
  if (window.currentDescAlign === 'end') align = 'right';

  let ratio = '20/13';
  if (layoutStyle === 'portrait') ratio = window.currentEcardRatios.portrait.replace(':', '/') || '400/600';
  if (layoutStyle === 'square') ratio = '1/1';
  if (layoutStyle === 'landscape') ratio = '20/13';
  const videoUrl = window.currentCard && ecardVideoEditCard === window.currentCard && window.currentEcardVideoEnabled
    ? cleanECardFlexHttpsUri(window.currentEcardVideoUrl)
    : '';
  const videoConfig = { videoUrl, thumbnailUrl: ecardVideoPoster, videoDimensions: ecardVideoDimensions, imgRatioLandscape: window.currentEcardRatios.landscape };
  const poster = videoUrl ? getECardVideoPreview(videoConfig) || imgUrl : '';
  const videoRatio = (window.getVideoCardAspectRatio?.(videoConfig) || window.currentEcardRatios.landscape || '20:13').replace(':', '/');
  const media = videoUrl
    ? `<video class="block w-full object-contain" style="aspect-ratio:auto ${escapeHTML(videoRatio)}" src="${escapeHTML(videoUrl)}" poster="${escapeHTML(poster)}" onloadedmetadata="window.syncVideoCardPlaybackSize?.(this)" controls playsinline preload="metadata"></video>`
    : `<div class="w-full bg-slate-100 bg-cover bg-center" style="aspect-ratio: ${ratio}; background-image:url('${imgUrl}');"></div>`;

  const btnsHtml = window.currentEcardButtons.map(b => 
    `<div class="block py-3 rounded-xl text-white text-center text-[14px] font-black mb-2.5 shadow-sm" style="background:${b.c||'#06C755'}">${escapeHTML(b.l||'按鈕')}</div>`
  ).join('');

  area.innerHTML = `
    <div class="flex flex-col w-full">
      <div class="flex items-center justify-between gap-3 px-4 py-2 border-b border-slate-100 bg-white">
        <button type="button" data-social-like-button class="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-[12px] font-black text-slate-600 active:scale-95 transition-transform">
          <span class="material-symbols-outlined text-[16px] text-amber-500">thumb_up</span>
          <span data-social-like-count>0</span>
        </button>
        <div class="bg-[#EF4444] text-white text-[12px] font-bold px-4 py-1.5 rounded-full shadow-sm">分享</div>
      </div>
      <div class="relative w-full">
        ${media}
      </div>
      <div class="p-6 text-center">
        <div class="font-black text-[22px] text-slate-800 mb-2">${escapeHTML(name)}</div>
        <div class="text-[14px] leading-relaxed" style="color: ${color}; text-align: ${align};">${desc}</div>
      </div>
      ${btnsHtml ? `<div class="px-6 ${window.currentEcardLinksV2 ? 'card-links-grid' : ''}">${btnsHtml}</div>` : ''}
    </div>
  `;
  const cardId = window.currentCard?.rowId || window.currentCard?.cardRowId || window.currentCard?.id || '';
  if (cardId && typeof window.initSocialLikeWidget === 'function') {
    setTimeout(() => window.initSocialLikeWidget(cardId, window.currentNetworkId || 'admin'), 0);
  }
};

// 工具函數
function escapeHTML(str) {
  return String(str || '').replace(/[&<>'"]/g, t => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[t]));
}

/**
 * 儲存數位名片設定
 */
window.saveECardConfig = async function() {
  if (document.getElementById('v1-video-url')?.dataset.videoUploading === '1') return window.showToast?.('影片與縮圖上傳中，請稍候。', true);
  if (!window.currentCard) return;
  const btn = document.getElementById('btn-ecard-save');
  if (btn) {
    btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[18px]">refresh</span> 儲存中...';
    btn.disabled = true;
  }

  let cfg;
  try {
    if (window.CardLinksRuntime && await window.CardLinksRuntime.refresh(true) !== window.currentEcardLinksV2) throw new Error('名片版型已切換，請重新開啟編輯後再儲存。');
    cfg = window.buildECardConfigFromFields();
  } catch (e) {
    window.showToast(e.message || '按鈕連結格式錯誤，請修正後再儲存。', true);
    if (btn) {
      btn.innerHTML = '<span class="material-symbols-outlined text-[18px]">save</span> ?脣?';
      btn.disabled = false;
    }
    return;
  }
  const rowId = window.currentCard.rowId || window.currentCard["rowId"] || window.currentCard.id || "";
  if (!rowId) {
    window.showToast('⚠️ 儲存失敗：找不到名片編號，請重新整理後再試', true);
    if (btn) {
      btn.innerHTML = '<span class="material-symbols-outlined text-[18px]">save</span> 儲存';
      btn.disabled = false;
    }
    return;
  }

  const payloadData = {
    '名片圖檔': cfg.imgUrl,
    '服務項目': cfg.desc,
    '自訂名片設定': JSON.stringify(cfg)
  };

  try {
    const res = await window.fetchAPI('updateCard', { rowId, data: payloadData }, true);
    if (!res || res.error || res.success === false) {
      throw new Error((res && res.error) || '後端沒有確認儲存成功');
    }
    const savedCard = res.data || res;
    payloadData['自訂名片設定'] = savedCard.customConfig || savedCard.custom_config || savedCard['自訂名片設定'] || payloadData['自訂名片設定'];

    window.showToast('✅ 數位名片設定已成功儲存');

    window.currentCard['自訂名片設定'] = payloadData['自訂名片設定'];
    window.currentCard.customConfig = payloadData['自訂名片設定'];
    window.currentCard.custom_config = payloadData['自訂名片設定'];
    window.currentCard['名片圖檔'] = payloadData['名片圖檔'];
    window.currentCard.imageUrl = payloadData['名片圖檔'];
    window.currentCard['服務項目'] = payloadData['服務項目'];
    window.currentCard.services = payloadData['服務項目'];

    if (Array.isArray(window.allCards)) {
      const match = window.allCards.find(c => String(c.rowId || c["rowId"] || c.id || '') === String(rowId));
      if (match) {
        match['自訂名片設定'] = payloadData['自訂名片設定'];
        match.customConfig = payloadData['自訂名片設定'];
        match['名片圖檔'] = payloadData['名片圖檔'];
        match.imageUrl = payloadData['名片圖檔'];
        match['服務項目'] = payloadData['服務項目'];
        match.services = payloadData['服務項目'];
      }
    }
  } catch(e) {
    window.showToast('⚠️ 儲存失敗: ' + e.message, true);
  } finally {
    if (btn) {
      btn.innerHTML = '<span class="material-symbols-outlined text-[18px]">save</span> 儲存';
      btn.disabled = false;
    }
  }
};

/**
 * 傳送數位名片至 LINE
 * @param {string} btnId - 觸發按鈕的 ID
 */
window.shareECardToLine = async function(btnId) {
  if (!window.currentCard) {
    window.showToast('找不到名片資料', true);
    return;
  }

  const directRowId = window.currentCard.rowId || window.currentCard["rowId"] || window.currentCard.id || "";
  const directShareUrl = appendECardShareMode(buildECardShareUrl(directRowId));
  const isInLiffClient = typeof liff !== 'undefined' && liff && typeof liff.isInClient === 'function' && liff.isInClient();
  if (!isInLiffClient && directShareUrl) {
    // Keep navigation synchronous with the tap. Waiting first causes Android
    // WebViews to leave an about:blank popup behind.
    window.location.href = directShareUrl;
    return;
  }

  const btn = document.getElementById(btnId);
  const oriHtml = btn?.innerHTML;
  if (btn) {
    btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[18px]">refresh</span> 傳送中...';
    btn.disabled = true;
  }

  try {
    await window.CardLinksRuntime?.refresh(true);
    const rowId = window.currentCard.rowId || window.currentCard["rowId"] || window.currentCard.id || "";
    const fallbackUrl = buildECardShareUrl(rowId);
    const cfg = window.buildECardConfigFromFields();
    if (!cfg.imgUrl) cfg.imgUrl = window.currentCard['名片圖檔'] || '';
    if (!cfg.desc) cfg.desc = window.currentCard['服務項目'] || '';

    // 若在「聯絡資料」tab 點擊（ecard UI 可能未初始化），改用已存的設定
    if (!document.getElementById('v1-img-url')?.value) {
      try {
        const saved = JSON.parse(window.currentCard['自訂名片設定'] || '{}');
        Object.assign(cfg, saved);
        cfg.buttons = buildAutoECardButtons(window.currentCard, saved.buttons || cfg.buttons || []);
      } catch(e) {}
    }

    const flexMsg = buildLocalECardFlexMessage(window.currentCard, cfg, fallbackUrl);
    if (flexMsg) {
      routeECardFlexHeaderShareToPicker(flexMsg, fallbackUrl);
      window.__lastECardShareMessages = [{
        type: 'flex',
        altText: '\u60a8\u6536\u5230\u4e00\u5f35\u6578\u4f4d\u540d\u7247',
        contents: flexMsg
      }];
      window.getLastECardShareJson = function() {
        return JSON.stringify(window.__lastECardShareMessages, null, 2);
      };
      window.getLastECardSimulatorJson = function() {
        return JSON.stringify(flexMsg, null, 2);
      };
      console.log('[shareECardToLine] shareTargetPicker messages:', window.__lastECardShareMessages);
      const shared = await window.triggerFlexSharing(flexMsg, "您收到一張數位名片");
      if (shared !== true) {
        const reason = String(window.__lastFlexShareFailureReason || '');
        const canRelaunchInLiff = fallbackUrl && ['not_liff', 'not_logged_in', 'share_unavailable'].includes(reason);
        if (canRelaunchInLiff) {
          const pickerUrl = appendECardShareMode(fallbackUrl);
          window.showToast('正在開啟 LINE 通訊錄...');
          if (window.location && typeof window.location.assign === 'function') window.location.assign(pickerUrl);
          else window.location.href = pickerUrl;
        }
        return;
      }
    } else if (fallbackUrl) {
      window.showToast('無法產生 LINE 名片訊息，請稍後再試', true);
    }
  } catch(e) {
    window.showToast('⚠️ 傳送失敗: ' + (e.message || '請稍後再試'), true);
  } finally {
    if (btn) {
      btn.innerHTML = oriHtml;
      btn.disabled = false;
    }
  }
};

function buildECardShareUrl(rowId) {
  if (!rowId) return "";
  const params = {
    shareCardId: rowId,
    ref: window.currentUserProfile?.userId || "",
    net: window.currentNetworkId || "admin"
  };
  if (window.buildPointLiffUrl) return window.buildPointLiffUrl(params);

  let url = "https://liff.line.me/" + encodeURIComponent(window.POINT_LIFF_ID || window.LIFF_ID || "") +
    "?shareCardId=" + encodeURIComponent(rowId);
  if (params.ref) url += "&ref=" + encodeURIComponent(params.ref);
  if (params.net) url += "&net=" + encodeURIComponent(params.net);
  return url;
}

function appendECardShareMode(url) {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("share", "1");
    return parsed.toString();
  } catch (e) {
    return url + (url.includes("?") ? "&" : "?") + "share=1";
  }
}

function buildECardLikeUrl(url) {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    const cardId = parsed.searchParams.get("shareCardId") || parsed.searchParams.get("cardId") || "";
    if (cardId) {
      const likeLiffId = String(window.SOCIAL_LIKE_LIFF_ID || window.LIKE_LIFF_ID || "").trim();
      const direct = likeLiffId
        ? new URL("https://liff.line.me/" + encodeURIComponent(likeLiffId))
        : new URL("https://fangwl591021.github.io/LINE-/");
      direct.searchParams.set("likeCardId", cardId);
      if (likeLiffId) direct.searchParams.set("likeLiffId", likeLiffId);
      const ref = parsed.searchParams.get("ref");
      const net = parsed.searchParams.get("net");
      if (ref) direct.searchParams.set("ref", ref);
      if (net) direct.searchParams.set("net", net);
      return direct.toString();
    }
  } catch (e) {
    return "";
  }
  return "";
}

function routeECardFlexHeaderShareToPicker(flexMsg, shareUrl) {
  const actionUrl = appendECardShareMode(shareUrl);
  if (!flexMsg || !actionUrl) return flexMsg;
  try {
    if (flexMsg.header && Array.isArray(flexMsg.header.contents) && flexMsg.header.contents.length) {
      const likeUrl = buildECardLikeUrl(shareUrl);
      if (likeUrl && flexMsg.header.contents[0]) {
        flexMsg.header.contents[0].action = { type: "uri", uri: likeUrl };
      }
      const headerItem = flexMsg.header.contents[flexMsg.header.contents.length - 1];
      const action = headerItem.action || {};
      headerItem.action = headerItem.type === "button"
        ? { type: "uri", label: action.label || "分享名片", uri: actionUrl }
        : { type: "uri", uri: actionUrl };
    }
  } catch (e) {
    console.warn("[routeECardFlexHeaderShareToPicker] failed:", e);
  }
  return flexMsg;
}

window.buildECardLikeUrl = buildECardLikeUrl;

async function shareECardPlainLink(url, name) {
  const text = (name ? `這是 ${name} 的數位名片` : "這是我的數位名片") + "\n" + url;

  try {
    if (typeof liff !== "undefined" && liff && liff.isLoggedIn && liff.isLoggedIn() && liff.isApiAvailable && liff.isApiAvailable("shareTargetPicker")) {
      await liff.shareTargetPicker([{ type: "text", text }]);
      window.showToast("✅ 已用連結發送名片");
      return true;
    }
  } catch (e) {
    console.warn("[shareECardPlainLink] LIFF text share failed:", e);
  }

  if (navigator.clipboard && navigator.clipboard.writeText) {
    await navigator.clipboard.writeText(url);
    window.showToast("✅ 名片連結已複製");
    return true;
  }
  await window.appPrompt("請複製名片連結", url, { title: "名片連結", placeholder: "請複製此連結" });
  return true;
}
