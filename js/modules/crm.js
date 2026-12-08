/* ==================== CRM 客戶關係管理模組 ==================== */

// 全域狀態
window.crmContactsCache = [];
window.crmCurrentFilters = { search: '', store: '', tag: '' };
window.crmCurrentPersonPhone = null;

// 預設標籤(快選)
window.CRM_DEFAULT_TAGS = ['VIP', '待跟進', '拒接'];
window.CRM_STATUS_OPTIONS = ['新名片', '已初次聯繫', '已發送資料', '已邀約', '已報名活動', '已到場', '已成交', '已流失', '暫緩追蹤'];
const CRM_FATE_TAG_FIELDS = [
  { label: '個性', key: 'personality', zh: '個性', icon: 'psychology', tone: 'bg-indigo-50 text-indigo-700 border-indigo-100' },
  { label: '興趣', key: 'hobbies', zh: '興趣', icon: 'interests', tone: 'bg-sky-50 text-sky-700 border-sky-100' },
  { label: '財富', key: 'wealth', zh: '財富', icon: 'payments', tone: 'bg-amber-50 text-amber-800 border-amber-100' },
  { label: '健康', key: 'health', zh: '健康', icon: 'health_and_safety', tone: 'bg-emerald-50 text-emerald-700 border-emerald-100' },
  { label: '事業', key: 'career', zh: '事業', icon: 'work', tone: 'bg-rose-50 text-rose-700 border-rose-100' }
];

function crmText(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function crmFateValue(person, field) {
  return crmText(person && (person[field.key] || person[field.zh]));
}

function crmHasFateTags(person) {
  return CRM_FATE_TAG_FIELDS.some(field => {
    const value = crmFateValue(person, field);
    return value && value !== '待分析' && value !== 'undefined';
  });
}

function crmFateSummaryHtml(person) {
  const available = CRM_FATE_TAG_FIELDS
    .map(field => {
      const value = crmFateValue(person, field);
      return { field, value };
    })
    .filter(item => item.value && item.value !== '待分析' && item.value !== 'undefined')
    .slice(0, 3);
  if (!available.length) {
    return '<span class="inline-flex items-center rounded-full bg-slate-100 text-slate-500 px-2 py-1 text-[12px] font-bold">五大標籤待補</span>';
  }
  return available.map(item =>
    '<span class="inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[12px] font-bold max-w-full ' + item.field.tone + '">' +
      '<span class="material-symbols-outlined text-[14px]">' + item.field.icon + '</span>' +
      '<span class="truncate">' + window.escapeJS(item.field.label + '：' + item.value) + '</span>' +
    '</span>'
  ).join('');
}

function crmFateDetailHtml(person) {
  const cards = CRM_FATE_TAG_FIELDS.map(field => {
    const value = crmFateValue(person, field);
    const display = value && value !== 'undefined' ? value : '待補標籤，請先補漏或重新運算。';
    const muted = !value || value === 'undefined' || value === '待分析';
    return '<div class="min-w-[180px] flex-1 rounded-xl border px-3 py-2.5 ' + field.tone + '">' +
      '<div class="flex items-center gap-1.5 mb-1">' +
        '<span class="material-symbols-outlined text-[16px]">' + field.icon + '</span>' +
        '<p class="text-[12px] font-black">' + window.escapeJS(field.label) + '</p>' +
      '</div>' +
      '<p class="text-[12px] leading-relaxed font-bold line-clamp-3 ' + (muted ? 'text-slate-400' : '') + '">' + window.escapeJS(display) + '</p>' +
    '</div>';
  }).join('');
  return '<div class="rounded-2xl bg-slate-50 border border-slate-100 p-3">' +
    '<div class="flex items-center justify-between mb-2">' +
      '<p class="text-[15px] font-black text-slate-800 flex items-center gap-1"><span class="material-symbols-outlined text-[18px] text-pink-500">auto_awesome</span> 五大標籤</p>' +
      '<span class="text-[12px] font-bold ' + (crmHasFateTags(person) ? 'text-emerald-600 bg-emerald-50' : 'text-amber-700 bg-amber-50') + ' rounded-full px-2 py-1">' +
        (crmHasFateTags(person) ? '已有資料' : '待補漏') +
      '</span>' +
    '</div>' +
    '<div class="flex gap-2 overflow-x-auto pb-1">' + cards + '</div>' +
  '</div>';
}

// ============ 載入 CRM 主頁 ============
window.loadCrm = async function() {
  const container = document.getElementById('crm-list');
  if (!container) return;

  container.innerHTML = '<div class="text-center py-10"><span class="material-symbols-outlined animate-spin text-3xl text-slate-300">refresh</span><p class="text-sm text-slate-400 font-bold mt-2">載入聯絡人中...</p></div>';

  try {
    const res = await window.fetchAPI('getCrmContacts', {}, true);
    if (res && Array.isArray(res)) {
      window.crmContactsCache = res;
      window.renderCrmStoreFilter();
      window.renderCrmList();
    } else {
      throw new Error('無法取得聯絡人');
    }
  } catch (e) {
    container.innerHTML = '<div class="text-center py-10 text-red-400 text-sm font-bold">載入失敗:' + e.message + '</div>';
  }
};

// ============ 渲染 store 篩選器(只 admin 看得到) ============
window.renderCrmStoreFilter = function() {
  const wrapper = document.getElementById('crm-store-filter-wrapper');
  if (!wrapper) return;

  if (userRole !== 'admin') {
    wrapper.classList.add('hidden');
    return;
  }
  wrapper.classList.remove('hidden');

  // 撈出所有不重複的 store
  const storeSet = {};
  window.crmContactsCache.forEach(p => {
    if (p.ownerName || p.ownerStoreId) {
      const key = p.ownerNetwork || 'admin';
      if (!storeSet[key]) {
        storeSet[key] = (p.ownerName || '未命名') + (p.ownerStoreId ? ' (' + p.ownerStoreId + ')' : '');
      }
    }
  });

  const select = document.getElementById('crm-store-filter');
  if (!select) return;
  select.innerHTML = '<option value="">所有商家</option>' +
    Object.keys(storeSet).map(k =>
      '<option value="' + window.escapeJS(k) + '">' + window.escapeJS(storeSet[k]) + '</option>'
    ).join('');
};

// ============ 渲染列表 ============
window.renderCrmList = function() {
  const container = document.getElementById('crm-list');
  if (!container) return;

  let filtered = window.crmContactsCache;

  // 搜尋
  const q = window.crmCurrentFilters.search.toLowerCase().trim();
  if (q) {
    filtered = filtered.filter(p =>
      String(p.name || '').toLowerCase().includes(q) ||
      String(p.phone || '').toLowerCase().includes(q) ||
      String(p.email || '').toLowerCase().includes(q) ||
      String(p.company || '').toLowerCase().includes(q) ||
      String(p.tags || '').toLowerCase().includes(q) ||
      CRM_FATE_TAG_FIELDS.some(field => crmFateValue(p, field).toLowerCase().includes(q))
    );
  }

  // 商店篩選
  if (window.crmCurrentFilters.store) {
    filtered = filtered.filter(p => p.ownerNetwork === window.crmCurrentFilters.store);
  }

  // 標籤篩選
  if (window.crmCurrentFilters.tag) {
    filtered = filtered.filter(p => String(p.tags || '').includes(window.crmCurrentFilters.tag));
  }

  // 計數顯示
  const countEl = document.getElementById('crm-count');
  if (countEl) countEl.textContent = filtered.length;

  if (filtered.length === 0) {
    container.innerHTML = '<div class="text-center py-10 bg-slate-50 rounded-2xl border-2 border-dashed border-slate-200"><span class="material-symbols-outlined text-4xl text-slate-300 mb-2">search_off</span><p class="text-slate-400 font-bold text-sm">找不到符合條件的聯絡人</p></div>';
    return;
  }

  container.innerHTML = filtered.map(p => {
    const initial = (p.name || '?').charAt(0);
    const lastTime = p.lastActivityTime ? window.formatDisplayTime(p.lastActivityTime).substring(0, 10) : '';
    const tagList = String(p.tags || '').split(',').filter(t => t.trim());

    const tagsHtml = tagList.map(t =>
      '<span class="bg-blue-50 text-blue-600 text-[10px] px-1.5 py-0.5 rounded font-bold">' + window.escapeJS(t.trim()) + '</span>'
    ).join('');
    const crmStatus = p.crmStatus || '新名片';
    const crmType = p.crmType || '待判斷';
    const nextAction = p.crmNextAction || '初次聯繫';

    // admin 顯示歸屬商家
    const storeBadge = (userRole === 'admin' && p.ownerName)
      ? '<span class="bg-purple-50 text-purple-600 text-[10px] px-1.5 py-0.5 rounded font-bold flex items-center gap-1"><span class="material-symbols-outlined text-[10px]">storefront</span>' + window.escapeJS(p.ownerName) + '</span>'
      : '';

    return '<div class="bg-white p-4 rounded-2xl shadow-sm border border-slate-100 mb-3 active:bg-slate-50 transition-colors cursor-pointer" onclick="window.openCrmPerson(\'' + window.escapeJS(p.phone) + '\')">' +
      '<div class="flex items-start gap-3">' +
        '<div class="w-10 h-10 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center font-black text-lg shrink-0 border border-blue-100">' + window.escapeJS(initial) + '</div>' +
        '<div class="flex-1 min-w-0">' +
          '<div class="flex items-center gap-2 mb-1 flex-wrap">' +
            '<p class="font-black text-slate-800">' + window.escapeJS(p.name || '未命名') + '</p>' +
            storeBadge +
          '</div>' +
          '<p class="text-[12px] text-slate-500 font-mono">' + window.escapeJS(p.phone) + '</p>' +
          (p.company ? '<p class="text-[12px] text-slate-500 truncate">' + window.escapeJS(p.company) + (p.title ? ' · ' + window.escapeJS(p.title) : '') + '</p>' : '') +
          '<div class="flex items-center gap-1.5 mt-1.5 flex-wrap">' +
            '<span class="bg-pink-50 text-pink-600 text-[10px] px-1.5 py-0.5 rounded font-bold">' + window.escapeJS(crmStatus) + '</span>' +
            '<span class="bg-amber-50 text-amber-700 text-[10px] px-1.5 py-0.5 rounded font-bold">' + window.escapeJS(crmType) + '</span>' +
            tagsHtml +
            (p.activityCount > 0 ? '<span class="bg-orange-50 text-orange-600 text-[10px] px-1.5 py-0.5 rounded font-bold flex items-center gap-1"><span class="material-symbols-outlined text-[10px]">event</span>' + p.activityCount + ' 場</span>' : '') +
            (lastTime ? '<span class="text-[10px] text-slate-400">最近 ' + lastTime + '</span>' : '') +
          '</div>' +
          '<p class="mt-1.5 text-[12px] text-slate-400 font-bold truncate">下一步：' + window.escapeJS(nextAction) + '</p>' +
        '</div>' +
        '<span class="material-symbols-outlined text-slate-300">chevron_right</span>' +
      '</div>' +
    '</div>';
  }).join('');
};

// ============ 搜尋處理 ============
window.crmSearch = function() {
  const q = document.getElementById('crm-search-input').value;
  window.crmCurrentFilters.search = q;
  window.renderCrmList();
};

window.crmFilterByStore = function() {
  const v = document.getElementById('crm-store-filter').value;
  window.crmCurrentFilters.store = v;
  window.renderCrmList();
};

// ============ 開啟個人詳細頁 ============
window.openCrmPerson = function(phone) {
  const person = window.crmContactsCache.find(p => p.phone === phone);
  if (!person) return window.showToast('找不到聯絡人', true);

  window.crmCurrentPersonPhone = phone;
  const container = document.getElementById('crm-person-content');
  if (!container) return;

  const tagList = String(person.tags || '').split(',').map(t => t.trim()).filter(t => t);
  const statusOptionsHtml = window.CRM_STATUS_OPTIONS.map(status =>
    '<option value="' + window.escapeJS(status) + '"' + (status === (person.crmStatus || '新名片') ? ' selected' : '') + '>' + window.escapeJS(status) + '</option>'
  ).join('');

  // 標籤按鈕區
  const allTags = [...new Set([...window.CRM_DEFAULT_TAGS, ...tagList])];
  const tagsBtnHtml = allTags.map(t => {
    const active = tagList.includes(t);
    return '<button onclick="window.toggleCrmTag(\'' + window.escapeJS(t) + '\')" class="px-3 py-1.5 rounded-full text-[12px] font-bold transition-all ' +
      (active ? 'bg-blue-500 text-white shadow-sm' : 'bg-slate-100 text-slate-600') +
      '">' + window.escapeJS(t) + (active ? ' ✓' : '') + '</button>';
  }).join('');

  // 活動歷程
  const actsHtml = (person.activities || []).length === 0
    ? '<div class="text-center text-slate-400 text-sm py-6">尚未參加過活動</div>'
    : person.activities.map(a => {
        const time = window.formatDisplayTime(a.time);
        const statusBadge = a.checkedIn ?
          '<span class="bg-emerald-700 text-white text-[10px] px-2 py-0.5 rounded font-bold">已簽到</span>' :
          (a.paid === '已繳費' ?
            '<span class="bg-blue-50 text-blue-600 text-[10px] px-2 py-0.5 rounded font-bold">已繳費</span>' :
            '<span class="bg-slate-100 text-slate-500 text-[10px] px-2 py-0.5 rounded font-bold">' + (a.paid || '已報名') + '</span>');
        return '<div class="px-4 py-3 border-b border-slate-50 last:border-0 flex justify-between items-center">' +
          '<div>' +
            '<p class="font-bold text-[14px] text-slate-800">' + window.escapeJS(a.activityName || '未命名') + '</p>' +
            '<p class="text-[12px] text-slate-400 mt-0.5">' + (time ? time.substring(0, 16) : '時間未定') + '</p>' +
          '</div>' +
          statusBadge +
        '</div>';
      }).join('');

  container.innerHTML =
    '<div class="bg-white rounded-3xl shadow-sm border border-slate-100 p-5 mb-4">' +
      '<div class="flex items-start gap-4 mb-4">' +
        '<div class="w-16 h-16 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center font-black text-2xl shrink-0 border border-blue-100">' + window.escapeJS(person.name?.charAt(0) || '?') + '</div>' +
        '<div class="flex-1 min-w-0">' +
          '<h2 class="text-lg font-black text-slate-800">' + window.escapeJS(person.name || '未命名') + '</h2>' +
          '<p class="text-[13px] text-slate-500 font-mono">' + window.escapeJS(person.phone) + '</p>' +
          (person.company ? '<p class="text-[13px] text-slate-500 mt-0.5">' + window.escapeJS(person.company) + '</p>' : '') +
          (userRole === 'admin' && person.ownerName ? '<div class="mt-2 inline-flex items-center gap-1 text-[11px] text-purple-600 bg-purple-50 px-2 py-0.5 rounded font-bold"><span class="material-symbols-outlined text-[14px]">storefront</span>歸屬:' + window.escapeJS(person.ownerName) + '</div>' : '') +
        '</div>' +
      '</div>' +

      '<div class="grid grid-cols-1 gap-3 mb-4">' +
        '<div class="rounded-2xl bg-pink-50 border border-pink-100 p-4">' +
          '<p class="text-[12px] font-black text-pink-600 mb-2">AI 業務建議</p>' +
          '<p class="text-[14px] text-slate-700 font-bold leading-relaxed">' + window.escapeJS(person.crmAiSuggestion || '建議先補上備註與客戶類型，再安排下一步。') + '</p>' +
        '</div>' +
        crmFateDetailHtml(person) +
        '<div class="grid grid-cols-2 gap-2">' +
          '<div class="rounded-2xl bg-amber-50 border border-amber-100 p-3">' +
            '<p class="text-[11px] font-black text-amber-700">客戶類型</p>' +
            '<p class="mt-1 text-[14px] font-black text-slate-800">' + window.escapeJS(person.crmType || '待判斷') + '</p>' +
          '</div>' +
          '<div class="rounded-2xl bg-blue-50 border border-blue-100 p-3">' +
            '<p class="text-[11px] font-black text-blue-600">下一步</p>' +
            '<p class="mt-1 text-[14px] font-black text-slate-800">' + window.escapeJS(person.crmNextAction || '初次聯繫') + '</p>' +
          '</div>' +
        '</div>' +
        '<div class="rounded-2xl bg-slate-50 border border-slate-100 p-3">' +
          '<label class="block text-[11px] font-black text-slate-500 mb-2">客戶狀態</label>' +
          '<select onchange="window.updateCrmStatus(this.value)" class="w-full bg-white rounded-xl border border-slate-100 px-3 py-2.5 text-[14px] font-black text-slate-700 outline-none">' + statusOptionsHtml + '</select>' +
        '</div>' +
      '</div>' +

      '<div class="flex gap-2 mb-4">' +
        (person.phone ? '<a href="tel:' + person.phone + '" class="flex-1 bg-[#06C755] text-white py-2.5 rounded-xl text-[13px] font-bold flex justify-center items-center gap-1 active:scale-95 transition-transform"><span class="material-symbols-outlined text-[16px]">call</span> 撥打</a>' : '') +
        (person.email ? '<a href="mailto:' + person.email + '" class="flex-1 bg-blue-500 text-white py-2.5 rounded-xl text-[13px] font-bold flex justify-center items-center gap-1 active:scale-95 transition-transform"><span class="material-symbols-outlined text-[16px]">mail</span> Email</a>' : '') +
      '</div>' +

      '<div class="border-t border-slate-100 pt-4">' +
        '<p class="text-[13px] font-black text-slate-700 mb-2 flex items-center gap-1"><span class="material-symbols-outlined text-[16px]">label</span> 標籤管理</p>' +
        '<div class="flex flex-wrap gap-2 mb-3" id="crm-tags-container">' + tagsBtnHtml + '</div>' +
        '<div class="flex gap-2">' +
          '<input id="crm-new-tag" type="text" placeholder="新增自訂標籤..." class="flex-1 bg-slate-50 border-none rounded-lg p-2.5 text-[13px] focus:ring-2 focus:ring-blue-500/30 outline-none">' +
          '<button onclick="window.addCrmCustomTag()" class="bg-blue-500 text-white px-4 rounded-lg text-[13px] font-bold active:scale-95">+ 新增</button>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<div class="bg-white rounded-3xl shadow-sm border border-slate-100 overflow-hidden">' +
      '<div class="px-5 py-3 bg-slate-50/50 border-b border-slate-100">' +
        '<p class="text-[13px] font-black text-slate-700 flex items-center gap-1"><span class="material-symbols-outlined text-[16px]">event</span> 活動參與歷程 (' + (person.activities || []).length + ')</p>' +
      '</div>' +
      actsHtml +
    '</div>';

  window.goPage('crm-person');
};

// ============ 切換標籤 ============
window.toggleCrmTag = async function(tag) {
  const person = window.crmContactsCache.find(p => p.phone === window.crmCurrentPersonPhone);
  if (!person) return;

  const tagList = String(person.tags || '').split(',').map(t => t.trim()).filter(t => t);
  const idx = tagList.indexOf(tag);

  if (idx >= 0) {
    tagList.splice(idx, 1);  // 移除
  } else {
    tagList.push(tag);  // 新增
  }

  const newTagStr = tagList.join(',');

  try {
    const res = await window.fetchAPI('updateCrmTag', {
      phone: person.phone,
      tags: newTagStr,
      name: person.name
    }, true);

    if (res && !res.error) {
      person.tags = newTagStr;
      window.openCrmPerson(person.phone);  // 重新渲染
      window.showToast('✅ 標籤已更新');
    } else {
      throw new Error(res.error || '更新失敗');
    }
  } catch (e) {
    window.showToast('⚠️ ' + e.message, true);
  }
};

window.updateCrmStatus = async function(status) {
  const person = window.crmContactsCache.find(p => p.phone === window.crmCurrentPersonPhone);
  if (!person) return window.showToast('找不到聯絡人', true);
  try {
    const res = await window.fetchAPI('updateCrmContact', {
      rowId: person.rowId || person.cardRowId,
      crmStatus: status
    }, true);
    if (!res || res.error) throw new Error(res?.error || '更新失敗');
    const updated = res.data || res;
    Object.assign(person, updated);
    window.renderCrmList();
    window.showToast('客戶狀態已更新');
  } catch (e) {
    window.showToast('狀態更新失敗：' + (e.message || e), true);
  }
};

// ============ 新增自訂標籤 ============
window.addCrmCustomTag = function() {
  const input = document.getElementById('crm-new-tag');
  if (!input) return;
  const tag = input.value.trim();
  if (!tag) return;
  if (tag.includes(',')) return window.showToast('標籤不能包含逗號', true);

  input.value = '';
  window.toggleCrmTag(tag);
};

// ============ 個人邀約連結 (放在設定頁上方) ============
let storeInviteDialog = null;
const inviteElement = id => document.getElementById(id);
const inviteAccessToken = () => window.liff?.isLoggedIn?.() ? String(window.liff.getAccessToken?.() || '') : '';
function matchesInviteSession(state) {
  return currentUserProfile?.userId === state.userId && inviteAccessToken() === state.token;
}
function requireInviteSession(state) {
  if (!state || state !== storeInviteDialog || inviteElement('invite-link-modal')?.classList.contains('hidden')) return false;
  if (matchesInviteSession(state)) return true;
  window.closeInviteModal();
  window.showToast('LINE 登入狀態已變更，請重新開啟邀約連結。', true);
  return false;
}
function checkInviteSessionOnReturn() {
  if (!document.hidden) requireInviteSession(storeInviteDialog);
}
window.addEventListener('focus', checkInviteSessionOnReturn);
window.addEventListener('pageshow', checkInviteSessionOnReturn);
document.addEventListener('visibilitychange', checkInviteSessionOnReturn);

function setInviteShareOutput(url) {
  const content = inviteElement('invite-share-content');
  if (content) content.hidden = !url;
  const input = inviteElement('invite-link-input');
  if (input) input.value = url;
  const image = inviteElement('invite-qr-img');
  if (image) {
    image.hidden = !url;
    if (url) image.src = 'https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=2&data=' + encodeURIComponent(url);
    else image.removeAttribute('src');
  }
  for (const id of ['invite-copy-button','invite-share-button']) {
    const button = inviteElement(id);
    if (button) button.disabled = !url;
  }
}

function renderInviteDestination(state, url, status, {error = false, manage = false} = {}) {
  if (!requireInviteSession(state)) return;
  state.url = url;
  setInviteShareOutput(url);
  const manageButton = inviteElement('invite-manage-button');
  if (manageButton) manageButton.hidden = !manage;
  for (const mode of ['function','store']) inviteElement('invite-destination-' + mode)?.setAttribute('aria-pressed', String(state.mode === mode));
  const statusEl = inviteElement('invite-destination-status');
  if (statusEl) {
    statusEl.textContent = status;
    statusEl.classList.toggle('text-red-600', error);
  }
  const description = inviteElement('invite-description');
  if (description) description.textContent = state.mode === 'store'
    ? '直接瀏覽我的店家商品。LINE 登入後自動記錄邀請歸屬，不必另填註冊；已有歸屬不變。'
    : '分享此連結邀請朋友進入原功能頁，沿用既有邀請歸屬規則。';
}

window.showInviteLink = function(destination = 'function') {
  if (!currentUserProfile) return window.showToast('請先登入', true);

  const myUserId = currentUserProfile.userId;
  const myStoreId = currentUser?.storeid || '';

  const tracking = (myStoreId ? myStoreId + '_' : '') + myUserId.substring(0, 10);
  // Personal and store invitations retain separate destinations.
  const modal = document.getElementById('invite-link-modal');
  const trackingEl = document.getElementById('invite-tracking-info');

  if (trackingEl) trackingEl.textContent = '追蹤碼:' + tracking;
  storeInviteDialog?.controller?.abort();
  storeInviteDialog = {userId:myUserId, token:inviteAccessToken(), mode:'function', url:'', request:0};
  if (modal) modal.classList.remove('hidden');
  return window.selectInviteDestination(destination === 'store' ? 'store' : 'function');
};

window.selectInviteDestination = async function(destination) {
  const state = storeInviteDialog;
  if (!requireInviteSession(state)) return;
  state.controller?.abort();
  const request = ++state.request;
  state.mode = destination === 'store' ? 'store' : 'function';
  if (state.mode === 'function') {
    renderInviteDestination(state, '', '正在產生個人邀請連結…');
    const controller = new AbortController();
    state.controller = controller;
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      if (!state.token) throw new Error('請先登入，再產生個人邀請連結。');
      if (typeof window.createSignedFriendInvite !== 'function') throw new Error('邀請功能尚未載入，請重新整理。');
      const url = await window.createSignedFriendInvite({ signal: controller.signal });
      if (state.request !== request || !requireInviteSession(state)) return;
      renderInviteDestination(state, url, '原功能頁邀請');
    } catch (error) {
      if (state.request === request) renderInviteDestination(state, '', error.name === 'AbortError' ? '產生邀請連結逾時，請再點一次「原功能頁」重試。' : error.message, {error:true});
    } finally {
      clearTimeout(timeout);
    }
    return;
  }
  renderInviteDestination(state, '', '正在確認已公開的店面…');
  const controller = new AbortController();
  state.controller = controller;
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const {token} = state;
    if (!token) throw new Error('請先登入，再產生商城邀請連結。');
    const base = String(window.Config?.WORKER_URL || '').replace(/\/+$/, '');
    if (!base || !window.StoreInviteRoute) throw new Error('商城入口尚未載入，請重新整理後再試。');
    const response = await fetch(base + '/v1/store-shop/manage', {
      method:'GET', headers:{Authorization:'Bearer ' + token}, cache:'no-store', signal:controller.signal
    });
    if (!response.ok) throw new Error('無法讀取店面，請稍後重試；若已登出請重新登入。');
    const result = await response.json();
    if (state.request !== request || !requireInviteSession(state)) return;
    if (!result.success) throw new Error('無法讀取店面，請稍後重試。');
    const shop = result.shop;
    if (!shop || shop.status !== 'active') {
      const status = shop
        ? '「' + (shop.name || '我的店面') + '」' + (shop.status === 'draft' ? '目前是草稿。' : '尚未公開。') + '公開店面後即可產生邀約 QR 和網址。'
        : '你還沒有店面。建立並公開店面後即可產生邀約 QR 和網址。';
      renderInviteDestination(state, '', status, {manage:true});
      return;
    }
    if (!window.StoreInviteRoute.isShopId(shop.id)) throw new Error('店面資料不完整，請重新整理後再試。');
    state.shopName = String(shop.name || '我的店家商城');
    const url = String(result.store_invite_url || '');
    if (!/^https:\/\/shop\.smartmenu\.tw\/t\/[A-Za-z0-9_-]{21}[AQgw]$/.test(url)) {
      throw new Error('商城連結無法產生，請重新整理後再試。');
    }
    renderInviteDestination(state, url, state.shopName + '｜店家商城');
  } catch (error) {
    if (state.request === request) renderInviteDestination(state, '', error.name === 'AbortError' ? '讀取逾時，請再點一次「店家商城」重試。' : error.message, {error:true});
  } finally {
    clearTimeout(timeout);
  }
};

window.closeInviteModal = function() {
  storeInviteDialog?.controller?.abort();
  storeInviteDialog = null;
  setInviteShareOutput('');
  document.getElementById('invite-link-modal')?.classList.add('hidden');
};

window.openInviteStoreManagement = function() {
  const state = storeInviteDialog;
  if (!requireInviteSession(state) || inviteElement('invite-manage-button')?.hidden !== false) return;
  if (typeof window.openStoreShop !== 'function') return window.showToast('商城管理尚未載入，請稍後再試。', true);
  const returnPage = window.currentPage || 'admin-settings';
  window.closeInviteModal();
  return window.openStoreShop('', '', '', 'manage', '', {
    backLabel:'返回邀約連結',
    onBack() {
      if (!matchesInviteSession(state)) return window.goPage('home');
      window.goPage(returnPage);
      return window.showInviteLink('store');
    }
  });
};

window.copyInviteLink = async function() {
  const state = storeInviteDialog;
  const input = document.getElementById('invite-link-input');
  if (!state?.url || !requireInviteSession(state) || input?.value !== state.url) return;
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(state.url);
    else {
      input.select();
      if (!document.execCommand('copy')) throw new Error('copy failed');
    }
    window.showToast('✅ 邀約連結已複製');
  } catch { window.showToast('無法自動複製，請長按上方網址複製。', true); }
};

window.shareInviteLink = async function() {
  const state = storeInviteDialog;
  const input = document.getElementById('invite-link-input');
  if (!state?.url || !requireInviteSession(state) || input?.value !== state.url || !state.token) return;
  const url = state.url;
  const text = state.mode === 'store'
    ? '🛍 邀請您逛逛「' + state.shopName + '」\n直接查看店家商品；網購商品可登入後選購。\n\n' + url
    : '✨ 邀請您加入我們的商務社群\n' + (currentUser?.name || '我') + ' 為您準備了專屬名片庫與商機配對\n\n' + url;
  try {
    const result = await liff.shareTargetPicker([{ type: "text", text: text }]);
    if (result) window.showToast('✅ 邀約連結已發送');
  } catch (e) {
    window.showToast('發送失敗', true);
  }
};
