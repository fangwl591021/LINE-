/* ==================== 圖片裁切共用模組 ==================== */

function createSafeCropper(imgElement, ratio) {
  if (!imgElement) return null;

  const parent = imgElement.parentElement;
  if (parent) {
    parent.classList.remove('flex', 'items-center', 'justify-center', 'p-4');
    parent.style.display = 'block';
    parent.style.width = '100%';
    parent.style.height = '100%';
    parent.style.position = 'relative';
  }

  imgElement.style.display = 'block';
  imgElement.style.maxWidth = '100%';
  imgElement.style.maxHeight = '100%';

  const freeRatio = ratio === null || ratio === undefined || Number.isNaN(Number(ratio));

  return new Cropper(imgElement, {
    aspectRatio: freeRatio ? NaN : ratio,
    viewMode: 1,
    dragMode: 'move',
    autoCropArea: 0.92,
    cropBoxMovable: true,
    cropBoxResizable: true,
    toggleDragModeOnDblclick: true,
    zoomable: true,
    zoomOnTouch: true,
    zoomOnWheel: true,
    wheelZoomRatio: 0.08,
    movable: true,
    scalable: true,
    responsive: true,
    restore: false,
    guides: true,
    center: true,
    highlight: false,
    background: false
  });
}

function getCropperByScope(scope) {
  return scope === 'active' ? activeCropperInstance : cropperInstance;
}

const cropperOutputRatioState = { default: 'free', active: 'free' };

function cropperScopeKey(scope) {
  return scope === 'active' ? 'active' : 'default';
}

function normalizeCropperRatio(ratio) {
  if (ratio === null || ratio === undefined || ratio === 'free') return 'free';
  const text = String(ratio).trim();
  const parts = text.match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/);
  const value = parts ? Number(parts[1]) / Number(parts[2]) : Number(ratio);
  if (!Number.isFinite(value) || value <= 0) return 'free';
  if (Math.abs(value - 1) < 0.01) return '1:1';
  if (Math.abs(value - (20 / 13)) < 0.01) return '20:13';
  if (Math.abs(value - (400 / 600)) < 0.01 || Math.abs(value - (2 / 3)) < 0.01) return '400:600';
  if (Math.abs(value - (16 / 9)) < 0.01) return '16:9';
  return value;
}

function cropperAspectRatioValue(ratio) {
  const normalized = normalizeCropperRatio(ratio);
  if (normalized === 'free') return NaN;
  if (normalized === '1:1') return 1;
  if (normalized === '20:13') return 20 / 13;
  if (normalized === '400:600') return 400 / 600;
  if (normalized === '16:9') return 16 / 9;
  const value = Number(normalized);
  return Number.isFinite(value) && value > 0 ? value : NaN;
}

function cropperCanvasOptions(scope, fallbackSize) {
  const key = cropperScopeKey(scope);
  const ratio = cropperOutputRatioState[key] || 'free';
  const common = {
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high'
  };
  if (ratio === '1:1') return { ...common, width: 1000, height: 1000 };
  if (ratio === '20:13') return { ...common, width: 1200, height: 780 };
  if (ratio === '400:600') return { ...common, width: 400, height: 600 };
  if (ratio === '16:9') return { ...common, width: 1280, height: 720 };
  const size = fallbackSize || 1000;
  return { ...common, maxWidth: size, maxHeight: size };
}

function cardCoverSelectionOptions({ width, height }, maxWidth, maxHeight) {
  const longest = Math.max(width, height);
  if (!(width > 0 && height > 0 && Number.isFinite(longest))) return null;
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  // In Cropper.js 1.5.13, maxWidth/maxHeight first downscale the full source.
  // Explicit output dimensions preserve the pixels inside the selected region.
  return { width: width * scale, height: height * scale, imageSmoothingEnabled: true, imageSmoothingQuality: 'high' };
}

function encodeDetailedCardCover(canvas) {
  for (const quality of [0.94, 0.90, 0.86]) {
    const jpeg = canvas.toDataURL('image/jpeg', quality);
    if (jpeg.startsWith('data:image/jpeg;base64,') && jpeg.length <= 1333300) return jpeg;
  }
  return '';
}

window.getCardPortraitWebUrl = function(config) {
  const image = config?.portraitWebImage;
  if (!image?.shareUrl || image.shareUrl !== config.imgUrlPortrait || typeof image.url !== 'string') return '';
  try {
    const parsed = new URL(image.url);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.href : '';
  } catch {
    return '';
  }
};

window.zoomCropper = function(delta, scope) {
  const instance = getCropperByScope(scope);
  if (!instance) return;
  try {
    instance.zoom(Number(delta) || 0);
  } catch (e) {
    console.warn('[zoomCropper] failed:', e);
  }
};

window.resetCropperView = function(scope) {
  const instance = getCropperByScope(scope);
  if (!instance) return;
  try {
    instance.reset();
  } catch (e) {
    console.warn('[resetCropperView] failed:', e);
  }
};

const cropperFlipState = { default: { x: 1, y: 1 }, active: { x: 1, y: 1 } };

function cropperStateKey(scope) {
  return scope === 'active' ? 'active' : 'default';
}

window.rotateCropper = function(degrees, scope) {
  const instance = getCropperByScope(scope);
  if (!instance) return;
  try {
    instance.rotate(Number(degrees) || 0);
  } catch (e) {
    console.warn('[rotateCropper] failed:', e);
  }
};

window.flipCropper = function(axis, scope) {
  const instance = getCropperByScope(scope);
  if (!instance) return;
  const key = cropperStateKey(scope);
  try {
    if (axis === 'y') {
      cropperFlipState[key].y *= -1;
      instance.scaleY(cropperFlipState[key].y);
    } else {
      cropperFlipState[key].x *= -1;
      instance.scaleX(cropperFlipState[key].x);
    }
  } catch (e) {
    console.warn('[flipCropper] failed:', e);
  }
};

window.setCropperAspectRatio = function(ratio, scope) {
  const instance = getCropperByScope(scope);
  if (!instance) return;
  const nextRatio = cropperAspectRatioValue(ratio);
  cropperOutputRatioState[cropperScopeKey(scope)] = normalizeCropperRatio(ratio);
  try {
    instance.setAspectRatio(Number.isNaN(nextRatio) ? NaN : nextRatio);
  } catch (e) {
    console.warn('[setCropperAspectRatio] failed:', e);
  }
};

window.cancelCrop = function() {
  const modal = document.getElementById('cropper-modal');
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }
  if (cropperInstance) {
    cropperInstance.destroy();
    cropperInstance = null;
  }
  cropperFlipState.default = { x: 1, y: 1 };
  cropperOutputRatioState.default = 'free';
  const img = document.getElementById('cropper-image');
  if (img) img.src = '';
  if (typeof window.clearPendingCollectedCardOcr === 'function') window.clearPendingCollectedCardOcr();
};

function parseMaybeJson(value) {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed) return value;
  try {
    return JSON.parse(trimmed);
  } catch (e) {
    return value;
  }
}

function pickFirstValue(source, keys) {
  if (!source || typeof source !== 'object') return '';
  for (const key of keys) {
    const value = source[key];
    if (value !== undefined && value !== null && String(value).trim() !== '') return value;
  }
  return '';
}

function unwrapOcrCardData(ocrRes) {
  const candidates = [
    ocrRes?.data?.cardData,
    ocrRes?.data?.card,
    ocrRes?.data,
    ocrRes?.cardData,
    ocrRes?.card,
    ocrRes?.result,
    ocrRes
  ];

  for (const candidate of candidates) {
    const parsed = parseMaybeJson(candidate);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  }
  return {};
}

function normalizeOcrCardData(ocrRes) {
  const source = unwrapOcrCardData(ocrRes);
  const normalized = {};
  const fieldMap = {
    '姓名': ['姓名', 'name', 'Name', 'fullName', 'full_name'],
    '英文名': ['英文名', 'englishName', 'english_name', 'EnglishName'],
    '職稱': ['職稱', 'title', 'Title', 'jobTitle', 'job_title'],
    '部門': ['部門', 'department', 'Department'],
    '公司名稱': ['公司名稱', 'companyName', 'company_name', 'company', 'Company', 'organization'],
    '統一編號': ['統一編號', 'taxId', 'tax_id', 'vatNumber'],
    '手機號碼': ['手機號碼', '手機', 'mobile', 'mobilePhone', 'phone', 'Phone'],
    '公司電話': ['公司電話', '電話', 'officePhone', 'office_phone', 'tel', 'telephone'],
    '分機': ['分機', 'extension', 'ext'],
    '傳真': ['傳真', 'fax', 'Fax'],
    '電子郵件': ['電子郵件', 'email', 'Email', 'mail'],
    '公司網址': ['公司網址', 'website', 'Website', 'url', 'companyUrl'],
    '社群帳號': ['社群帳號', 'socials', 'social', 'socialMedia'],
    '公司地址': ['公司地址', 'address', 'Address', 'companyAddress'],
    '生日': ['生日', 'birthday', 'Birthday'],
    '服務項目': ['服務項目', 'services', 'service', 'description', 'desc'],
    '名片圖檔': ['名片圖檔', 'imageUrl', 'image_url', 'uploadedImgUrl', 'imgUrl'],
    '自訂名片設定': ['自訂名片設定', 'customConfig', 'custom_config', 'config']
  };

  Object.entries(fieldMap).forEach(([target, aliases]) => {
    let value = pickFirstValue(source, aliases);
    if (target === '名片圖檔' && !value) value = pickFirstValue(ocrRes, aliases);
    if (target === '自訂名片設定' && value && typeof value === 'object') value = JSON.stringify(value);
    if (value !== undefined && value !== null && String(value).trim() !== '') normalized[target] = value;
  });

  Object.entries(source).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== '' && normalized[key] === undefined) {
      normalized[key] = value;
    }
  });

  return normalized;
}

function hasOcrContent(cardData) {
  return ['姓名', '英文名', '公司名稱', '職稱', '手機號碼', '公司電話', '電子郵件', '公司地址', '服務項目']
    .some((key) => String(cardData?.[key] || '').trim() !== '');
}

function normalizeOwnCardText(value) {
  return String(value || '').trim().replace(/\s+/g, '').toLowerCase();
}

function normalizeOwnCardPhone(value) {
  let text = String(value || '').replace(/[^\d+]/g, '');
  if (text.startsWith('+886')) text = '0' + text.slice(4);
  else if (text.startsWith('886')) text = '0' + text.slice(3);
  return text.replace(/[^\d]/g, '');
}

function collectOwnCardValues(source, depth = 0, values = []) {
  if (source === undefined || source === null || depth > 2) return values;
  if (typeof source === 'string' || typeof source === 'number') {
    const text = String(source).trim();
    if (text) values.push(text);
    return values;
  }
  if (Array.isArray(source)) {
    source.forEach((item) => collectOwnCardValues(item, depth + 1, values));
    return values;
  }
  if (typeof source === 'object') {
    Object.values(source).forEach((item) => collectOwnCardValues(item, depth + 1, values));
  }
  return values;
}

function getCurrentOwnCardIdentity() {
  const user = window.currentUser || {};
  const profile = window.currentUserProfile || {};
  const userId = String(profile.userId || user.userId || user.lineId || '').trim();
  const names = [
    user.name,
    user.displayName,
    profile.displayName,
    profile.name
  ].map(normalizeOwnCardText).filter((value, index, arr) => value.length >= 2 && arr.indexOf(value) === index);
  const phones = [
    user.phone,
    user.mobile,
    user.tel,
    user.userPhone,
    profile.phone,
    profile.mobile,
    profile.tel
  ].map(normalizeOwnCardPhone).filter((value, index, arr) => value.length >= 7 && arr.indexOf(value) === index);
  return { userId, names, phones };
}

function phonesLookSame(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  return a.length >= 9 && b.length >= 9 && a.slice(-9) === b.slice(-9);
}

function looksLikeOwnCardUpload(cardData) {
  if (window.currentUserCard) return { matched: false, reason: 'already_has_self_card' };
  const identity = getCurrentOwnCardIdentity();
  if (!identity.userId) return { matched: false, reason: 'missing_user' };
  const values = collectOwnCardValues(cardData);
  const cardPhones = values.map(normalizeOwnCardPhone).filter((value) => value.length >= 7);
  const phoneMatch = identity.phones.find((phone) => cardPhones.some((candidate) => phonesLookSame(phone, candidate)));
  if (phoneMatch) return { matched: true, reason: 'phone' };

  // Name-only matching is intentionally conservative; it is used only when the member profile has no phone.
  if (!identity.phones.length) {
    const cardTexts = values.map(normalizeOwnCardText).filter(Boolean);
    const nameMatch = identity.names.find((name) => cardTexts.includes(name));
    if (nameMatch) return { matched: true, reason: 'name' };
  }
  return { matched: false, reason: 'no_match' };
}

function buildSelfProfileCardPayload(cardData) {
  const userId = String(window.currentUserProfile?.userId || window.currentUser?.userId || window.currentUser?.lineId || '').trim();
  return {
    ...cardData,
    userId,
    lineId: userId,
    'LINE ID': userId,
    creatorId: userId,
    ['\u5efa\u6a94\u8005ID']: userId,
    sourceType: 'self_profile',
    ['\u540d\u7247\u4f86\u6e90']: 'self_profile',
    ['\u5efa\u6a94\u4eba/\u5099\u8a3b']: '\u6211\u7684\u5c08\u5c6c\u540d\u7247\uff08\u7531\u540d\u7247\u9177\u8f49\u5165\uff09'
  };
}

function describeCardSaveResult(saveRes, baseMessage) {
  const award = saveRes && saveRes.pointAward ? saveRes.pointAward : null;
  const points = Number((saveRes && saveRes.awardedPoints) || (award && award.awarded ? award.points : 0) || 0);
  let message = baseMessage || '名片已儲存';
  if (points > 0) {
    message += '，已贈送 ' + points + ' 點';
  } else if (award && award.reason === 'already_awarded') {
    message += '，此名片已領過贈點';
  } else if (award && award.error) {
    message += '，贈點暫未完成';
  }
  return message;
}

function refreshPointsAfterCardSave() {
  if (typeof window.refreshPointBalanceBadge === 'function') {
    setTimeout(() => window.refreshPointBalanceBadge(), 500);
    setTimeout(() => window.refreshPointBalanceBadge(), 1800);
  }
}

function getCardAwardedPoints(saveRes) {
  const award = saveRes && saveRes.pointAward ? saveRes.pointAward : null;
  return Number((saveRes && saveRes.awardedPoints) || (award && award.awarded ? award.points : 0) || 0);
}

function parsePointBalanceText(text) {
  const num = Number(String(text || '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(num) ? num : null;
}

function readCurrentPointBalance() {
  const badge = document.getElementById('point-balance-badge');
  return badge ? parsePointBalanceText(badge.textContent) : null;
}

async function queryCurrentPointBalance() {
  const badge = document.getElementById('point-balance-badge');
  const userId = window.currentUserProfile?.userId || '';
  if (!userId || typeof window.fetchAPI !== 'function') return null;

  const pointUserId = window.resolvePointUserIdForCurrentProfile?.(userId) || userId;
  const res = await window.fetchAPI('queryUserPoints', {
    userId,
    pointUserId,
    pt_uid: pointUserId,
    page: 1,
    per_page: 100
  }, true);
  const data = res && (res.data || res);
  const balance = Number(data && data.balance);
  if (!Number.isFinite(balance)) return null;
  if (badge) {
    badge.textContent = balance.toLocaleString('zh-TW') + ' 購物金';
    badge.classList.remove('hidden');
  }
  return balance;
}

function showAwardFromBalanceChange(beforeBalance) {
  if (beforeBalance === null || beforeBalance === undefined) return;
  setTimeout(async () => {
    try {
      const afterBalance = await queryCurrentPointBalance();
      if (afterBalance === null) return;
      const diff = Math.round(afterBalance - Number(beforeBalance));
      if (diff >= 10) showPointAwardCelebration(10);
    } catch (err) {
      console.warn('[showAwardFromBalanceChange] point check skipped:', err);
    }
  }, 700);
}

function showPointAwardCelebration(points, source = 'card') {
  const amount = Number(points) || 0;
  if (amount <= 0) return;
  const isDailyCheckin = source === 'daily-checkin';

  const oldPopup = document.getElementById('point-award-celebration');
  if (oldPopup) oldPopup.remove();

  const popup = document.createElement('div');
  popup.id = 'point-award-celebration';
  popup.className = 'fixed inset-0 z-[10050] flex items-center justify-center bg-slate-950/45 backdrop-blur-sm px-6';
  popup.innerHTML = `
    <div class="w-full max-w-[340px] rounded-[28px] bg-white p-6 text-center shadow-2xl border border-emerald-100">
      <div class="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
        <span class="material-symbols-outlined text-[34px]">redeem</span>
      </div>
      <div class="text-[24px] font-black text-slate-900">${(isDailyCheckin ? '簽到成功，獲得 ' : '\u606d\u559c\u7372\u5f97 ') + amount + ' 購物金'}</div>
      <div class="mt-2 text-[14px] font-bold leading-6 text-slate-500">${isDailyCheckin ? '每日簽到獎勵' : '\u65b0\u589e\u4e0d\u91cd\u8907\u540d\u7247\u6210\u529f'}</div>
      <button id="point-award-close" type="button" class="mt-5 w-full rounded-2xl bg-emerald-600 py-3 text-[16px] font-black text-white shadow-lg active:scale-[0.98] transition-transform">
        ${'\u592a\u597d\u4e86'}
      </button>
    </div>
  `;

  const closePopup = () => {
    clearTimeout(timer);
    popup.remove();
  };
  const timer = setTimeout(closePopup, 3200);
  popup.addEventListener('click', (event) => {
    if (event.target === popup) closePopup();
  });
  document.body.appendChild(popup);
  const closeBtn = document.getElementById('point-award-close');
  if (closeBtn) closeBtn.addEventListener('click', closePopup);
}

function normalizeSavedCard(saveRes, cardPayload) {
  const merged = {
    ...(cardPayload && typeof cardPayload === 'object' ? cardPayload : {}),
    ...(saveRes && typeof saveRes === 'object' ? saveRes : {})
  };
  if (saveRes && saveRes.data && typeof saveRes.data === 'object') Object.assign(merged, saveRes.data);

  const rowId = merged.rowId || merged.row_id || merged["rowId"] || (cardPayload && (cardPayload.rowId || cardPayload["rowId"]));
  if (rowId) {
    merged.rowId = rowId;
    merged["rowId"] = rowId;
  }
  if (!merged.updated_at && !merged.created_at && !merged.updatedAt) merged.updatedAt = new Date().toISOString();
  const hasAllFateTags = ["personality", "hobbies", "wealth", "health", "career"]
    .every(key => String(merged[key] || "").trim());
  if (!hasAllFateTags && !merged.fateAnalysisStatus) merged.fateAnalysisStatus = "queued";
  return merged;
}

function putSavedCardOnTop(saveRes, cardPayload) {
  const savedCard = normalizeSavedCard(saveRes, cardPayload);
  const rowId = savedCard.rowId || savedCard["rowId"];
  if (!rowId) return savedCard;

  if (!Array.isArray(window.allCards)) window.allCards = [];
  window.allCards = window.allCards.filter(card => String(card && (card.rowId || card["rowId"])) !== String(rowId));
  window.allCards.unshift(savedCard);
  if (typeof allCards !== 'undefined') allCards = window.allCards;
  if (typeof window.renderCardList === 'function') window.renderCardList(window.allCards);
  return savedCard;
}

function refreshCardsAfterSave(savedCard) {
  if (typeof window.loadCardData !== 'function') return;
  window.loadCardData({ force: true, render: false })
    .then(() => putSavedCardOnTop(savedCard, savedCard))
    .catch(err => console.warn('[refreshCardsAfterSave] refresh skipped:', err));
}

let cardOcrProgressTimer = null;
let cardOcrProgressValue = 0;
let cardOcrProgressCap = 92;

function ensureCardOcrProgressPopup(requestedHost) {
  let popup = document.getElementById('card-ocr-progress-popup');
  const host = requestedHost || popup?.parentElement || window.getCollectedCardOverlayHost?.() || document.body;
  if (popup && popup.parentElement !== host) host.appendChild(popup);
  if (popup) return popup;

  popup = document.createElement('div');
  popup.id = 'card-ocr-progress-popup';
  popup.className = 'fixed inset-0 z-[9999] hidden items-center justify-center bg-slate-950/55 backdrop-blur-sm px-6';
  popup.innerHTML = `
    <div class="w-full max-w-[360px] rounded-[28px] bg-white shadow-2xl p-6 text-center border border-slate-100">
      <div class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-blue-50 text-blue-600">
        <span class="material-symbols-outlined animate-spin text-[28px]">progress_activity</span>
      </div>
      <div id="card-ocr-progress-title" class="text-[18px] font-black text-slate-900">名片辨識中</div>
      <div id="card-ocr-progress-message" class="mt-2 text-[13px] font-bold text-slate-500">正在準備圖片...</div>
      <div class="mt-5 h-3 w-full overflow-hidden rounded-full bg-slate-100">
        <div id="card-ocr-progress-bar" class="h-full rounded-full bg-blue-600 transition-all duration-500 ease-out" style="width: 0%"></div>
      </div>
      <div id="card-ocr-progress-percent" class="mt-3 text-[28px] font-black tabular-nums text-slate-900">0%</div>
      <div class="mt-2 text-[12px] font-bold text-slate-400">請勿重複上傳或關閉頁面</div>
    </div>
  `;
  host.appendChild(popup);
  return popup;
}

function updateCardOcrProgress(percent, message, title) {
  const popup = ensureCardOcrProgressPopup();
  cardOcrProgressValue = Math.max(cardOcrProgressValue, Math.min(100, Math.round(percent)));
  popup.classList.remove('hidden');
  popup.classList.add('flex');

  const titleEl = document.getElementById('card-ocr-progress-title');
  const messageEl = document.getElementById('card-ocr-progress-message');
  const barEl = document.getElementById('card-ocr-progress-bar');
  const percentEl = document.getElementById('card-ocr-progress-percent');

  if (titleEl && title) titleEl.textContent = title;
  if (messageEl && message) messageEl.textContent = message;
  if (barEl) barEl.style.width = cardOcrProgressValue + '%';
  if (percentEl) percentEl.textContent = cardOcrProgressValue + '%';
}

function showCardOcrProgress(title, host = window.getCollectedCardOverlayHost?.() || document.body) {
  clearInterval(cardOcrProgressTimer);
  ensureCardOcrProgressPopup(host);
  cardOcrProgressValue = 3;
  cardOcrProgressCap = 92;
  updateCardOcrProgress(3, '正在壓縮並上傳名片照片...', title || '名片辨識中');

  cardOcrProgressTimer = setInterval(() => {
    if (cardOcrProgressValue < cardOcrProgressCap) {
      const step = cardOcrProgressValue < 45 ? 3 : 1;
      updateCardOcrProgress(cardOcrProgressValue + step);
    }
  }, 900);
}

function setCardOcrProgressStage(percent, message) {
  updateCardOcrProgress(percent, message);
}

function hideCardOcrProgress(doneMessage) {
  clearInterval(cardOcrProgressTimer);
  cardOcrProgressTimer = null;

  if (doneMessage) updateCardOcrProgress(100, doneMessage);

  const popup = document.getElementById('card-ocr-progress-popup');
  setTimeout(() => {
    if (popup) {
      popup.classList.add('hidden');
      popup.classList.remove('flex');
    }
  }, doneMessage ? 500 : 0);
}

let pendingCollectedCardOcr = null;
window.clearPendingCollectedCardOcr = function() {
  pendingCollectedCardOcr = null;
};

function extractOcrLocalization(ocrRes) {
  return ocrRes?.localization || ocrRes?.data?.localization || ocrRes?.cardLocalization || ocrRes?.data?.cardLocalization || null;
}

function collectedCardClippedEdgesText(edges) {
  const labels = { left: '左側', right: '右側', top: '上方', bottom: '下方' };
  return (Array.isArray(edges) ? edges : []).map(edge => labels[edge] || edge).filter(Boolean).join('、');
}

function applyCollectedCardImage(cardData, imageUrl) {
  if (!imageUrl) return cardData;
  cardData['名片圖檔'] = imageUrl;
  let config = parseMaybeJson(cardData['自訂名片設定']);
  if (!config || typeof config !== 'object' || Array.isArray(config)) config = {};
  config.imgUrl = imageUrl;
  config.imgUrlLandscape = imageUrl;
  config.isPrivate = true;
  cardData['自訂名片設定'] = JSON.stringify(config);
  return cardData;
}

async function uploadCollectedCardCrop(base64Image) {
  if (!base64Image) return '';
  setCardOcrProgressStage(82, '正在儲存 AI 裁切後的名片圖片...');
  const uploadRes = await window.fetchAPI('uploadImageToR2', { base64Image }, true);
  const url = uploadRes?.url || uploadRes?.data?.url || '';
  if (!url) throw new Error(uploadRes?.error || '裁切後名片圖片儲存失敗');
  return url;
}

async function saveCollectedCardFromOcr(ocrRes, processedImageDataUrl, mode) {
  const cardData = normalizeOcrCardData(ocrRes);
  if (!hasOcrContent(cardData)) {
    console.warn('[saveCollectedCardFromOcr] OCR returned no usable card fields:', ocrRes);
    throw new Error('AI 有回應，但沒有辨識到姓名、公司或聯絡資料，請換一張更清楚的名片照片');
  }
  if (processedImageDataUrl) {
    const processedUrl = await uploadCollectedCardCrop(processedImageDataUrl);
    applyCollectedCardImage(cardData, processedUrl);
  }

  const cardPayload = {
    ...cardData,
    userId: '',
    creatorId: window.currentUserProfile?.userId || '',
    '建檔者ID': window.currentUserProfile?.userId || '',
    '建檔人/備註': '掃描建立 by ' + (window.currentUser?.name || '')
  };
  setCardOcrProgressStage(90, '正在產生電子名片並寫入收藏...');
  const pointBalanceBeforeSave = readCurrentPointBalance();
  const saveRes = await window.fetchAPI('saveCard', cardPayload, true);
  if (!saveRes || !saveRes.rowId) throw new Error(saveRes?.error || '儲存失敗');

  const savedCard = putSavedCardOnTop(saveRes, cardPayload);
  const awardedPoints = getCardAwardedPoints(saveRes);
  hideCardOcrProgress(mode === 'manual' ? '人工校正與名片建立完成' : 'AI 裁切、辨識與名片建立完成');
  window.showToast(describeCardSaveResult(saveRes, '客戶名片建立成功'));
  if (awardedPoints > 0) showPointAwardCelebration(awardedPoints);
  else showAwardFromBalanceChange(pointBalanceBeforeSave);
  refreshPointsAfterCardSave();
  if (typeof window.goPage === 'function') window.goPage('card');
  refreshCardsAfterSave(savedCard);
  return savedCard;
}

function openCollectedCardCropperFromDataUrl(dataUrl, pendingOcr) {
  cropperOutputRatioState.default = 'free';
  pendingCollectedCardOcr = pendingOcr || null;
  window.lastCardUploadImage = dataUrl;
  const modal = document.getElementById('cropper-modal');
  const img = document.getElementById('cropper-image');
  if (!modal || !img) throw new Error('找不到名片裁切器');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  img.onload = () => {
    const confirmBtn = document.getElementById('btn-confirm-crop');
    if (confirmBtn) {
      confirmBtn.setAttribute('onclick', 'window.confirmCrop()');
      confirmBtn.innerHTML = pendingCollectedCardOcr ? '確認人工裁切並建立名片' : '確認裁切';
      confirmBtn.disabled = false;
    }
    if (cropperInstance) cropperInstance.destroy();
    setTimeout(() => {
      try {
        cropperInstance = createSafeCropper(img, NaN);
      } catch (err) {
        console.error('[openCropper] Cropper init failed:', err);
        cropperInstance = null;
        window.showToast('裁切器載入失敗，請重新選擇照片', true);
      }
    }, 150);
  };
  img.src = dataUrl;
}

window.openCropper = function(input) {
  const file = input?.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = event => openCollectedCardCropperFromDataUrl(String(event.target?.result || ''), null);
  reader.onerror = () => window.showToast('名片圖片讀取失敗', true);
  reader.readAsDataURL(file);
  input.value = '';
};

window.recognizeCard = async function(input) {
  const file = input?.files?.[0];
  if (!file) return;
  input.value = '';
  pendingCollectedCardOcr = null;
  showCardOcrProgress('AI 名片智慧建立中');
  try {
    if (!window.cardVisionCrop || typeof window.cardVisionCrop.normalizeInput !== 'function') {
      throw new Error('AI 名片裁切模組尚未載入，請重新整理後再試');
    }
    setCardOcrProgressStage(10, '正在正規化照片解析度...');
    const workingImage = await window.cardVisionCrop.normalizeInput(file, { maxSide: 2200, maxChars: 1800000 });
    window.lastCardUploadImage = workingImage;
    setCardOcrProgressStage(25, 'AI 正在同時辨識文字與名片外框...');
    const ocrRes = await window.fetchAPI('recognizeCardWithGPT4o', { base64Image: workingImage, deferImageUpload: true }, true);
    if (!ocrRes || ocrRes.error) throw new Error(ocrRes?.error || 'AI 辨識失敗');
    const cardData = normalizeOcrCardData(ocrRes);
    if (!hasOcrContent(cardData)) throw new Error('AI 沒有辨識到可用的名片資料，請換一張更清楚的照片');
    const localization = window.cardVisionCrop.normalizeLocalization(extractOcrLocalization(ocrRes));
    if (localization.incomplete) {
      const clipped = collectedCardClippedEdgesText(localization.clippedEdges);
      throw new Error('名片未完整入鏡' + (clipped ? '（缺少：' + clipped + '）' : '') + '，請稍微拉遠重新拍攝');
    }
    setCardOcrProgressStage(68, 'OCR 完成，正在自動分離並拉正名片...');
    const cropResult = await window.cardVisionCrop.cropDataUrl(workingImage, localization, { maxSide: 2200, maxChars: 900000 });
    if (!cropResult) {
      hideCardOcrProgress();
      openCollectedCardCropperFromDataUrl(workingImage, ocrRes);
      window.showToast('AI 已完成文字辨識；外框定位信心不足，請手動微調一次', true);
      return;
    }
    console.log('[recognizeCard] one-pass OCR and crop:', cropResult.method, localization.cropConfidence);
    await saveCollectedCardFromOcr(ocrRes, cropResult.dataUrl, 'auto');
  } catch (err) {
    hideCardOcrProgress();
    window.showToast(err.message || '名片建立失敗', true);
  }
};

window.confirmCrop = async function() {
  const btn = document.getElementById('btn-confirm-crop');
  btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[18px] align-middle">refresh</span> 處理中...';
  btn.disabled = true;

  let base64Image = window.lastCardUploadImage || '';

  if (cropperInstance) {
    let size = 1000;
    let quality = 0.8;
    base64Image = cropperInstance.getCroppedCanvas(cropperCanvasOptions('default', size)).toDataURL('image/jpeg', quality);

    while (base64Image.length > 660000 && quality > 0.3) {
      quality -= 0.15;
      base64Image = cropperInstance.getCroppedCanvas(cropperCanvasOptions('default', size)).toDataURL('image/jpeg', quality);
    }
  }

  if (!base64Image) {
    btn.innerHTML = '確認裁切';
    btn.disabled = false;
    return window.showToast('找不到可辨識的圖片，請重新選擇照片', true);
  }

  const cachedOcr = pendingCollectedCardOcr;
  window.cancelCrop();
  showCardOcrProgress(cachedOcr ? '人工裁切結果儲存中' : '客戶名片建立中');
  window.showToast(cachedOcr ? '正在儲存裁切後的名片...' : 'AI 正在辨識客戶名片...');

  try {
    setCardOcrProgressStage(18, cachedOcr ? '沿用剛才的 OCR，不重複呼叫 AI...' : '正在上傳照片並送入 OCR...');
    const ocrRes = cachedOcr || await window.fetchAPI('recognizeCardWithGPT4o', { base64Image }, true);
    if (!ocrRes || ocrRes.error) throw new Error(ocrRes?.error || 'AI 辨識失敗');
    console.log('[confirmCrop] OCR result:', ocrRes);
    setCardOcrProgressStage(72, 'OCR 完成，正在整理名片欄位...');
    await saveCollectedCardFromOcr(ocrRes, cachedOcr ? base64Image : '', cachedOcr ? 'manual' : 'legacy');
  } catch (err) {
    hideCardOcrProgress();
    window.showToast(err.message, true);
  }
};

window.openMyCardCropper = function(input) {
  const file = input.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (e) => {
    window.lastMyCardUploadImage = e.target.result;
    const modal = document.getElementById('cropper-modal');
    const img = document.getElementById('cropper-image');

    modal.classList.remove('hidden');
    modal.classList.add('flex');

    img.onload = () => {
      const confirmBtn = document.getElementById('btn-confirm-crop');
      if (confirmBtn) {
        confirmBtn.setAttribute('onclick', 'window.confirmMyCardCrop()');
        confirmBtn.innerHTML = '確認裁切';
        confirmBtn.disabled = false;
      }

      if (cropperInstance) cropperInstance.destroy();
      setTimeout(() => {
        try {
          cropperInstance = createSafeCropper(img, NaN);
        } catch (err) {
          console.error('[openMyCardCropper] Cropper init failed:', err);
          cropperInstance = null;
          window.showToast('裁切器載入失敗，可直接按確認進行辨識', true);
        }
      }, 150);
    };

    img.src = e.target.result;
    input.value = '';
  };
  reader.readAsDataURL(file);
};

window.recognizeMyCard = function(input) {
  return window.openMyCardCropper(input);
};

window.confirmMyCardCrop = async function() {
  const btn = document.getElementById('btn-confirm-crop');
  btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[18px] align-middle">refresh</span> 處理中...';
  btn.disabled = true;

  let base64Image = window.lastMyCardUploadImage || '';

  if (cropperInstance) {
    let size = 1000;
    let quality = 0.8;
    base64Image = cropperInstance.getCroppedCanvas(cropperCanvasOptions('default', size)).toDataURL('image/jpeg', quality);

    while (base64Image.length > 660000 && quality > 0.3) {
      quality -= 0.15;
      base64Image = cropperInstance.getCroppedCanvas(cropperCanvasOptions('default', size)).toDataURL('image/jpeg', quality);
    }
  }

  if (!base64Image) {
    btn.innerHTML = '確認裁切';
    btn.disabled = false;
    return window.showToast('找不到可辨識的圖片，請重新選擇照片', true);
  }

  window.cancelCrop();
  showCardOcrProgress('專屬名片建立中');
  window.showToast('AI 正在辨識專屬名片...');

  try {
    setCardOcrProgressStage(18, '正在上傳照片並送入 OCR...');
    const ocrRes = await window.fetchAPI('recognizeCardWithGPT4o', { base64Image }, true);
    if (!ocrRes || ocrRes.error) throw new Error(ocrRes?.error || 'AI 辨識失敗');
    console.log('[confirmMyCardCrop] OCR result:', ocrRes);
    setCardOcrProgressStage(72, 'OCR 完成，正在整理名片欄位...');

    const cardData = normalizeOcrCardData(ocrRes);
    if (!hasOcrContent(cardData)) {
      console.warn('[confirmMyCardCrop] OCR returned no usable card fields:', ocrRes);
      throw new Error('AI 有回應，但沒有辨識到姓名、公司或聯絡資料，請換一張更清楚的名片照片');
    }

    const cardPayload = {
      ...cardData,
      userId: currentUserProfile.userId,
      lineId: currentUserProfile.userId,
      'LINE ID': currentUserProfile.userId,
      creatorId: currentUserProfile.userId,
      '建檔者ID': currentUserProfile.userId,
      '建檔人/備註': '我的專屬名片'
    };

    setCardOcrProgressStage(86, '正在產生名片並寫入資料庫...');
    const saveRes = await window.fetchAPI('saveCard', cardPayload, true);
    if (saveRes && saveRes.rowId) {
      const savedCard = putSavedCardOnTop(saveRes, cardPayload);
      hideCardOcrProgress('專屬名片建立完成');
      window.showToast(describeCardSaveResult(saveRes, '專屬名片建立成功'));
      refreshPointsAfterCardSave();
      currentUserCard = savedCard;
      if (typeof window.initMyECard === 'function') window.initMyECard();
      refreshCardsAfterSave(savedCard);
    } else {
      throw new Error('儲存失敗');
    }
  } catch (err) {
    hideCardOcrProgress();
    window.showToast(err.message, true);
  }
};

window.uploadCustomImageToR2 = function(inputEl, targetInputId, forcedRatio = null) {
  const file = inputEl.files[0];
  if (!file) return;

  window.currentUploadTargetId = targetInputId;

  // 預設不鎖比例，讓 Banner、名片封面、活動圖都能自由拉伸裁切框。
  const uploadRatio = forcedRatio !== null ? forcedRatio : NaN;
  cropperOutputRatioState.default = normalizeCropperRatio(uploadRatio);

  const reader = new FileReader();
  reader.onload = (e) => {
    const modal = document.getElementById('cropper-modal');
    const img = document.getElementById('cropper-image');

    modal.classList.remove('hidden');
    modal.classList.add('flex');

    img.onload = () => {
      const confirmBtn = document.getElementById('btn-confirm-crop');
      if (confirmBtn) {
        confirmBtn.setAttribute('onclick', 'window.confirmCustomImageCrop()');
        confirmBtn.innerHTML = '確認裁切';
        confirmBtn.disabled = false;
      }

      if (cropperInstance) cropperInstance.destroy();
      cropperFlipState.default = { x: 1, y: 1 };
      setTimeout(() => {
        cropperInstance = createSafeCropper(img, uploadRatio);
      }, 150);
    };

    img.src = e.target.result;
    inputEl.value = '';
  };
  reader.readAsDataURL(file);
};

window.confirmCustomImageCrop = async function() {
  if (!cropperInstance) return;
  const targetInputId = window.currentUploadTargetId;
  const targetInput = document.getElementById(targetInputId);
  if (!targetInput) return window.showToast('找不到圖片欄位，請重新開啟。', true);
  if (targetInput.disabled) return;
  const btn = document.getElementById('btn-confirm-crop');
  btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[18px] align-middle">refresh</span> 處理中...';
  btn.disabled = true;

  const selectedRatio = normalizeCropperRatio(cropperOutputRatioState.default);
  const isCardCover = targetInputId === 'my-v1-img-url' || targetInputId === 'v1-img-url';
  const keepCoverDetail = isCardCover && (selectedRatio === '400:600' || selectedRatio === 'free');
  const selection = keepCoverDetail ? cropperInstance.getData() : null;
  const portraitCover = keepCoverDetail && (targetInputId === 'my-v1-img-url'
    ? normalizeCropperRatio(window.getMyCardUploadAspectRatio?.() ?? selectedRatio) === '400:600'
    : window.getOtherECardUploadLayout?.(selection.width / selection.height) === 'portrait');
  const options = keepCoverDetail
    ? cardCoverSelectionOptions(selection, portraitCover ? 800 : 1024, portraitCover ? 1200 : 1024)
    : cropperCanvasOptions('default', 800);
  const canvas = options && cropperInstance.getCroppedCanvas(options);
  if (!canvas?.width || !canvas.height) {
    btn.disabled = false;
    btn.textContent = '確認裁切';
    return window.showToast('請選好裁切範圍後再試。', true);
  }
  const imgRatio = selectedRatio !== 'free'
    ? selectedRatio
    : Math.round(canvas.width) + ':' + Math.round(canvas.height);
  // Flex image dimensions must fit inside 1024 × 1024.
  const lineCanvas = portraitCover && canvas.height > 1024
    ? cropperInstance.getCroppedCanvas(cardCoverSelectionOptions(selection, 800, 1024))
    : canvas;
  const hasWebCover = lineCanvas !== canvas;
  const webCover = hasWebCover ? encodeDetailedCardCover(canvas) : '';
  let base64Image = '';
  if (keepCoverDetail) {
    base64Image = encodeDetailedCardCover(lineCanvas);
  } else {
    let quality = 0.8;
    base64Image = canvas.toDataURL('image/jpeg', quality);
    while (base64Image.length > 660000 && quality > 0.3) {
      quality -= 0.15;
      base64Image = canvas.toDataURL('image/jpeg', quality);
    }
  }

  if (keepCoverDetail && (!base64Image || (hasWebCover && !webCover))) {
    btn.disabled = false;
    btn.textContent = '確認裁切';
    return window.showToast('封面圖片太大，請調整裁切範圍或換一張圖片。', true);
  }
  if (!keepCoverDetail && base64Image.length > 800000) {
    window.cancelCrop();
    return window.showToast('圖片檔案過大無法壓縮，請選擇其他圖片', true);
  }

  window.cancelCrop();

  const originalVal = targetInput.value;
  targetInput.value = '圖片上傳中...';
  targetInput.disabled = true;

  window.showToast('圖片上傳中...');

  try {
    const actorId = window.currentUserProfile?.userId;
    const activeCard = window.currentCard;
    const activeUserCard = window.currentUserCard;
    const [res, webRes] = await Promise.all([
      window.fetchAPI('uploadImageToR2', { base64Image }, true),
      hasWebCover ? window.fetchAPI('uploadImageToR2', { base64Image: webCover }, true) : null
    ]);
    if (isCardCover && (window.currentUserProfile?.userId !== actorId || window.currentCard !== activeCard ||
      (targetInputId === 'my-v1-img-url' && window.currentUserCard !== activeUserCard) ||
      !targetInput.isConnected || targetInput.value !== '圖片上傳中...')) {
      if (targetInput.value === '圖片上傳中...') targetInput.value = '';
      return;
    }
    if (res?.url && (!hasWebCover || webRes?.url)) {
      targetInput.value = res.url;
      window.showToast('圖片已成功上傳');

      if (targetInputId === 'my-v1-img-url') {
        if (typeof window.setMyUploadImage === 'function') window.setMyUploadImage(res.url, imgRatio, webRes?.url);
      } else if (targetInputId === 'v1-img-url') {
        if (typeof window.setOtherUploadImage === 'function') window.setOtherUploadImage(res.url, imgRatio, webRes?.url);
      } else if (targetInputId === 'input-store-banner') {
        const preview = document.getElementById('setting-preview-banner');
        if (preview) preview.src = res.url;
      } else if (targetInputId === 'home-profile-avatar-url') {
        if (typeof window.setHomeProfileAvatar === 'function') window.setHomeProfileAvatar(res.url);
      }
    } else {
      throw new Error(res?.error || webRes?.error || '上傳失敗');
    }
  } catch (err) {
    if (targetInput.value === '圖片上傳中...') targetInput.value = originalVal;
    window.showToast(err.message, true);
  } finally {
    targetInput.disabled = false;
  }
};

window.openActiveCropper = function(input, targetMode) {
  const file = input.files[0];
  if (!file) return;
  currentActiveCropTarget = targetMode;
  const ratioModeId = ({ quick: 'q', full: 'f', series: 's' })[targetMode] || targetMode;
  const ratioSelect = document.getElementById('in-image-ratio-' + ratioModeId);
  const selectedRatio = ratioSelect ? ratioSelect.value : 'free';
  const activeRatioValue = cropperAspectRatioValue(selectedRatio);
  cropperOutputRatioState.active = normalizeCropperRatio(selectedRatio);

  const reader = new FileReader();
  reader.onload = (e) => {
    const modal = document.getElementById('section-image-cropper');
    const img = document.getElementById('active-cropper-image');
    if (!img || !modal) return;

    modal.classList.remove('hidden');
    modal.classList.add('flex');

    img.onload = () => {
      if (activeCropperInstance) activeCropperInstance.destroy();
      setTimeout(() => {
        activeCropperInstance = createSafeCropper(img, activeRatioValue);
        img.style.opacity = '1';
      }, 150);
    };

    img.src = e.target.result;
    img.style.opacity = '0';
    input.value = '';
  };
  reader.readAsDataURL(file);
};

window.cancelActiveCrop = function() {
  if (activeCropperInstance) {
    activeCropperInstance.destroy();
    activeCropperInstance = null;
  }
  cropperOutputRatioState.active = 'free';
  const modal = document.getElementById('section-image-cropper');
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }
  const img = document.getElementById('active-cropper-image');
  if (img) {
    img.src = '';
    img.style.opacity = '0';
  }
};

window.confirmActiveCrop = function() {
  if (!activeCropperInstance) return;

  let size = 800;
  let quality = 0.8;
  let canvas = activeCropperInstance.getCroppedCanvas(cropperCanvasOptions('active', size));
  let base64 = canvas.toDataURL('image/jpeg', quality);

  while (base64.length > 660000 && quality > 0.3) {
    quality -= 0.15;
    canvas = activeCropperInstance.getCroppedCanvas(cropperCanvasOptions('active', size));
    base64 = canvas.toDataURL('image/jpeg', quality);
  }

  if (base64.length > 800000) {
    window.cancelActiveCrop();
    return window.showToast('圖片檔案過大無法壓縮，請選擇其他圖片', true);
  }

  window.cancelActiveCrop();

  const modeId = currentActiveCropTarget;
  const ratioModeId = ({ quick: 'q', full: 'f', series: 's' })[modeId] || modeId;
  const previewImg = document.getElementById('image-preview-' + modeId);
  const placeholder = document.getElementById('preview-placeholder-' + modeId);
  const urlInput = document.getElementById('in-image-url-' + modeId);
  let ratioInput = document.getElementById('in-image-ratio-' + ratioModeId);
  if (!ratioInput && urlInput && urlInput.parentElement) {
    ratioInput = document.createElement('input');
    ratioInput.type = 'hidden';
    ratioInput.id = 'in-image-ratio-' + ratioModeId;
    urlInput.parentElement.appendChild(ratioInput);
  }

  if (previewImg && placeholder && urlInput) {
    previewImg.src = base64;
    previewImg.classList.remove('hidden');
    placeholder.classList.add('hidden');
    urlInput.value = base64;
    if (ratioInput && canvas && canvas.width && canvas.height) {
      ratioInput.value = canvas.width + ':' + canvas.height;
    }
  } else {
    alert('系統找不到對應的預覽區塊 (' + modeId + ')，請重新整理');
  }
};
function validVideoCardSize(width, height) {
  return [width, height].every(value => Number.isInteger(value) && value >= 1 && value <= 8192);
}

window.getVideoCardDimensions = function(config) {
  const dimensions = config?.videoDimensions;
  const url = String(config?.videoUrl || config?.video_url || config?.heroVideoUrl || '').trim();
  if (!url || dimensions?.url !== url || !validVideoCardSize(dimensions.width, dimensions.height)) return null;
  return dimensions;
};

window.getVideoCardAspectRatio = function(config) {
  const dimensions = window.getVideoCardDimensions(config);
  if (dimensions) return dimensions.width + ':' + dimensions.height;
  const ratio = String(config?.imgRatioLandscape || '');
  return /^[1-9]\d{0,4}[:/][1-9]\d{0,4}$/.test(ratio) ? ratio.replace('/', ':') : '20:13';
};

window.getVideoCardPreview = function(config) {
  const saved = [config?.thumbnailUrl, config?.previewUrl, config?.imgUrl].find(value =>
    typeof value === 'string' && /^https:\/\//i.test(value) && !value.includes('/transparent-preview.png') && value !== config.videoUrl
  );
  if (saved) return saved;
  // Existing cards may only have a dimension-matched transparent placeholder.
  const url = 'https://line-engine.fangwl591021.workers.dev/v1/card-videos/transparent-preview.png';
  const dimensions = window.getVideoCardDimensions(config);
  return dimensions ? url + '?w=' + dimensions.width + '&h=' + dimensions.height : url;
};

window.syncVideoCardPlaybackSize = function(video) {
  const { videoWidth: width, videoHeight: height, currentSrc: url } = video;
  if (!url || !validVideoCardSize(width, height)) return;
  video.style.aspectRatio = width + ' / ' + height;
};

async function readVideoCardFirstFrame(file) {
  const { firstFrame } = await import('./store-cover-video-upload.mjs?v=5');
  const url = URL.createObjectURL(file);
  try {
    const frame = await firstFrame(url, {withDimensions:true});
    if (!validVideoCardSize(frame.width, frame.height) || frame.jpeg.length > 1300000) throw new Error('縮圖尺寸不符');
    return frame;
  } catch {
    throw new Error('無法擷取影片首張畫面，請確認 MP4 可正常播放後再試。');
  } finally {
    URL.revokeObjectURL(url);
  }
}

window.uploadVideoToR2 = async function(inputEl, targetInputId) {
  const file = inputEl && inputEl.files ? inputEl.files[0] : null;
  if (!file) return;
  inputEl.value = '';

  const maxBytes = 100_000_000;
  const isMp4 = file.type === 'video/mp4' || /\.mp4$/i.test(file.name || '');
  if (!isMp4) return window.showToast && window.showToast('目前僅支援 MP4 影片檔', true);
  if (!file.size || file.size > maxBytes) return window.showToast?.('請選擇 100 MB 以內的 MP4 影片', true);

  const targetInput = document.getElementById(targetInputId);
  if (!targetInput || targetInput.disabled || targetInput.dataset.videoUploading === '1') return;
  const ownCard = targetInputId === 'my-v1-video-url';
  const getContext = () => ownCard ? window.getMyVideoUploadContext?.() : window.currentCard;
  const context = getContext();
  const token = window.liff?.getAccessToken?.();
  if (!context || !token) return window.showToast?.('請從 LINE 開啟有權編輯的影音名片', true);
  const workerUrl = (window.Config && window.Config.WORKER_URL) || window.WORKER_URL || '';
  if (!workerUrl) return window.showToast && window.showToast('找不到 Worker 上傳端點', true);

  const isCurrent = () => getContext() === context && window.liff?.getAccessToken?.() === token;
  targetInput.dataset.videoUploading = '1';

  try {
    window.showToast?.('正在擷取影片第一張畫面…');
    const { jpeg, width, height } = await readVideoCardFirstFrame(file);
    const dimensions = { width, height };
    if (!isCurrent()) return;
    window.showToast?.('影片上傳中，請勿關閉視窗...');
    const uploadUrl = workerUrl.replace(/\/$/, '') + '/v1/card-videos';
    const res = await fetch(uploadUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'video/mp4', 'X-Card-Video-Size': String(file.size), Authorization: 'Bearer ' + token },
      body: file
    });
    const data = await res.json().catch(() => null);
    if (!isCurrent()) return;
    if (!res.ok || !data || data.success === false) {
      throw new Error((data && data.error) || '影片上傳失敗');
    }
    const result = data.data || data;
    if (!result.url) throw new Error('影片上傳失敗：未取得網址');
    const image = await window.fetchAPI('uploadImageToR2', {base64Image:jpeg}, true);
    if (!isCurrent()) return;
    const poster = image?.url || image?.data?.url;
    if (image?.success === false || !/^https:\/\//i.test(poster || '')) {
      throw new Error('影片縮圖上傳失敗，請重新選擇影片。');
    }
    targetInput.value = result.url;
    if (targetInputId === 'v1-video-url' && typeof window.setECardVideoUrl === 'function') {
      window.setECardVideoUrl(result.url, dimensions, poster);
    } else if (ownCard) {
      window.applyMyVideoCardMedia?.(result.url, dimensions, poster);
    }
    window.showToast?.('影片已上傳，請按「儲存」更新影音名片');
  } catch (err) {
    if (isCurrent()) window.showToast?.(err?.message || '影片上傳失敗', true);
  } finally {
    delete targetInput.dataset.videoUploading;
  }
};
