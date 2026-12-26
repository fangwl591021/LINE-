/* ==================== 導航與模式切換 ==================== */

function mountNativeBusinessCardCameraInput(labelId, inputId, handlerName) {
  const label = document.getElementById(labelId);
  if (!label) return null;
  const current = document.getElementById(inputId);
  if (current) current.remove();
  const fresh = document.createElement('input');
  fresh.type = 'file';
  fresh.id = inputId;
  fresh.accept = 'image/*';
  fresh.capture = 'environment';
  fresh.hidden = true;
  fresh.onchange = function(event) {
    const handler = window[handlerName];
    if (typeof handler === 'function') handler(event.currentTarget);
  };
  label.appendChild(fresh);
  return fresh;
}

window.refreshBusinessCardCameraInputs = function(scope) {
  if (!scope || scope === 'collected') {
    mountNativeBusinessCardCameraInput('collected-card-camera-label', 'cameraInput', 'recognizeCard');
  }
  if (!scope || scope === 'mycard') {
    mountNativeBusinessCardCameraInput('my-card-camera-label', 'myCameraInput', 'recognizeMyCard');
  }
};
window.renderProfileMemberNumber = function() {
  const target = document.getElementById('profile-member-number');
  if (!target) return;
  const actor = String(window.currentUserProfile?.userId || '').trim();
  const user = window.currentUser;
  const owner = String(user?.requestedUserId || user?.userId || user?.lineId || '').trim();
  const number = String(user?.memberNumber || '').trim();
  target.textContent = actor && owner === actor && /^\d{11,}$/.test(number) ? number : '尚未取得會員編號';
};
window.goPage = function(page, isInitLoad = false) {
  if (page === 'profile') page = 'admin-settings';
  if (window.currentPage === 'business-island' && page !== 'business-island' && typeof window.leaveBusinessIsland === 'function') window.leaveBusinessIsland();
  if (page === 'admin-settings' && window.currentPage !== 'admin-settings') {
    const registration = document.getElementById('details-profile-registration');
    if (registration?.closest('#page-admin-settings')) registration.open = true;
  }
  window.previousPage = window.currentPage || '';
  window.currentPage = page;
  const sharedBannerPages = new Set(['home', 'card', 'customers', 'admin-settings', 'card-detail']);
  const showSharedBanner = sharedBannerPages.has(page);
  document.body.classList.toggle('home-page', page === 'home');
  document.body.classList.toggle('store-shop-page', page === 'store-shop');
  document.body.classList.toggle('business-island-page', page === 'business-island');
  document.body.classList.toggle('shared-front-banner-page', showSharedBanner);
  document.body.classList.toggle('collection-page', page === 'card');
  document.getElementById('main')?.classList.toggle('space-y-6', page !== 'card');
  const collectionFilm = document.getElementById('collection-film-banner');
  if (collectionFilm) collectionFilm.hidden = page !== 'card';

  document.querySelectorAll('[id^="page"]').forEach(el => el.classList.add('hidden'));
  const targetPage = document.getElementById('page-' + page);
  if (targetPage) targetPage.classList.remove('hidden');
  const sharedBanner = document.getElementById('home-profile-card');
  if (sharedBanner) sharedBanner.classList.toggle('hidden', !showSharedBanner);

  if (page === 'card') window.refreshBusinessCardCameraInputs('collected');
  else if (page === 'admin-settings') window.refreshBusinessCardCameraInputs('mycard');
  if (page === 'admin-settings') {
    window.renderProfileMemberNumber();
    void window.loadMemberLineContact?.();
    void window.loadMemberResidenceRegion?.();
  }

  if (!isInitLoad) {
    if (page === 'admin-activities') window.loadAdminActivities();
    else if (page === 'home') window.loadUserActivities();
    else if (page === 'card' && typeof window.loadCardData === 'function') window.loadCardData({ render: true, harvest: true });
    else if (page === 'customers' && typeof window.initCustomersPage === 'function') window.initCustomersPage();
    else if (page === 'matchmake' && typeof window.initMatchmakePage === 'function') window.initMatchmakePage();
    else if (page === 'admin-stats') window.loadAdminStats();
    else if (page === 'my-activities') window.loadMyActivities();
    else if (page === 'inbox' && typeof window.loadInbox === 'function') window.loadInbox();
    else if (page === 'platform-shop' && typeof window.loadPlatformShop === 'function') window.loadPlatformShop();
    else if (page === 'partner-directory' && typeof window.loadPartnerDirectory === 'function') window.loadPartnerDirectory();
    else if (page === 'exchange-zone' && typeof window.loadExchangeZone === 'function') window.loadExchangeZone();
    else if (page === 'business-richman' && typeof window.initBusinessRichman === 'function') window.initBusinessRichman();
    else if (page === 'business-island' && typeof window.initBusinessIsland === 'function') window.initBusinessIsland();
    else if (page === 'admin-partners' && typeof window.loadAdminPointRedemptionPartners === 'function') window.loadAdminPointRedemptionPartners();
    else if (page === 'admin-announcements' && typeof window.loadAdminAnnouncements === 'function') window.loadAdminAnnouncements();
    else if (page === 'admin-crm') window.loadCrm();
    else if (page === 'tenant-upgrade' && typeof window.initTenantUpgradePage === 'function') window.initTenantUpgradePage();
    else if (page === 'points-wallet' && typeof window.loadPointsWallet === 'function') window.loadPointsWallet();
    else if ((page === 'register' || page === 'claim-register') && typeof window.prepareRegistrationInputs === 'function') window.prepareRegistrationInputs();
    else if (page === 'admin-settings') {
      if (currentUser) {
        const pn = document.getElementById('profile-name');
        if (pn && !(pn.dataset.userTouched === '1' && String(pn.value || '').trim())) pn.value = currentUser.name || '';
        const pp = document.getElementById('profile-phone');
        if (pp && !(pp.dataset.userTouched === '1' && String(pp.value || '').trim())) pp.value = String(currentUser.phone || '').replaceAll(String.fromCharCode(8203), '').replaceAll("'", "");
        window.syncProfileRegistrationIndustry?.(currentUser.industry);
        const pb = document.getElementById('profile-birthday');
        if (pb && !(pb.dataset.userTouched === '1' && String(pb.value || '').trim())) pb.value = currentUser.birthday || '';
      }
      window.userSocials = [];
      try {
        if (currentUser && currentUser.socials) window.userSocials = JSON.parse(currentUser.socials);
      } catch(e){}

      window.applyUserPermissions();
      if (typeof window.refreshTenantUpgradeCard === 'function') window.refreshTenantUpgradeCard();

      if (typeof window.loadCardData === 'function') {
        window.loadCardData({ render: false }).then(() => {
          if (typeof window.initMyECard === 'function') window.initMyECard();
          if (typeof window.initSettingsPage === 'function') window.initSettingsPage();
        });
      }

      if (userRole === 'admin' && allSystemUsers.length === 0) window.loadAllUsers();
    }
  }

  const bottomNav = document.getElementById('bottom-nav');
  const bottomNavAdmin = document.getElementById('bottom-nav-admin');

  if (page === 'register' || page === 'admin-stats' || page === 'my-act-detail' || page === 'admin-checkin' || page === 'points-wallet') {
    if (bottomNav) bottomNav.classList.add('hidden');
    if (bottomNavAdmin) bottomNavAdmin.classList.add('hidden');
  } else if (page === 'home') {
    if (bottomNav) bottomNav.classList.remove('hidden');
    if (bottomNavAdmin) bottomNavAdmin.classList.add('hidden');
  } else {
    if (currentViewMode === 'admin') {
      if (bottomNav) bottomNav.classList.add('hidden');
      if (bottomNavAdmin) bottomNavAdmin.classList.remove('hidden');
    } else {
      if (bottomNav) bottomNav.classList.remove('hidden');
      if (bottomNavAdmin) bottomNavAdmin.classList.add('hidden');
    }
  }

  document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('nav-active'));
  const stdBtn = document.getElementById('nav-btn-' + page);
  if (stdBtn) stdBtn.classList.add('nav-active');

  const admBtn = document.getElementById('admin-nav-btn-' + page);
  if (admBtn) admBtn.classList.add('nav-active');
};

// 切換管理模式
window.toggleAdminMode = function() {
  if (currentViewMode === 'admin') {
    currentViewMode = 'user';
    window.showToast('已切換至【前台用戶模式】');
    document.getElementById('header-admin-badge').classList.add('hidden');
    window.goPage('home');
  } else {
    currentViewMode = 'admin';
    window.showToast('已切換至【後台管理模式】');
    document.getElementById('header-admin-badge').classList.remove('hidden');
    window.goPage('admin-activities');
  }

  const btnText = document.getElementById('admin-switch-text');
  if (btnText) btnText.textContent = currentViewMode === 'admin' ? '切換至前台 (一般用戶)' : '切換至後台 (管理模式)';

  const adminTools = document.getElementById('admin-tools-container');
  if (currentViewMode === 'admin') {
    if (adminTools) adminTools.classList.remove('hidden');
  } else {
    if (adminTools) adminTools.classList.add('hidden');
  }
};

// 名片詳細頁的 Tab 切換
window.switchTab = function(tab) {
  const requestedTab = tab;
  const activeTab = (tab === 'info' || tab === 'edit') ? 'personal' : tab;
  ['personal','tags','ecard'].forEach(t => {
    const content = document.getElementById('tab-content-' + t);
    if (content) content.classList.toggle('hidden', t !== activeTab);
    const btn = document.getElementById('tab-' + t);
    if (!btn) return;
    if (t === activeTab) {
      btn.classList.add('text-blue-600', 'border-b-2', 'border-blue-600');
      btn.classList.remove('text-slate-400', 'border-transparent');
    } else {
      btn.classList.remove('text-blue-600', 'border-b-2', 'border-blue-600');
      btn.classList.add('text-slate-400', 'border-transparent');
    }
  });
  if (activeTab === 'personal') {
    const defaultPanel = requestedTab === 'edit' ? 'edit' : 'info';
    window.openPersonalDataPanel?.(defaultPanel);
  }
  if (activeTab === 'ecard') {
    window.renderECardSettings();
    window.updateECardPreview();
  }
  if (activeTab === 'tags' && typeof window.renderCardFateTags === 'function') {
    window.renderCardFateTags();
  }
};

window.closePersonalDataPanels = function() {
  ['info','edit'].forEach(function(kind) {
    const panel = document.getElementById('tab-content-' + kind);
    const key = kind === 'info' ? 'contact' : 'edit';
    const chevron = document.getElementById('personal-' + key + '-chevron');
    const toggle = document.getElementById('personal-' + key + '-toggle');
    if (panel) panel.classList.add('hidden');
    if (chevron) chevron.style.transform = '';
    if (toggle) toggle.classList.remove('ring-2', 'ring-blue-100', 'border-blue-300');
  });
};

window.openPersonalDataPanel = function(kind) {
  const target = kind === 'edit' ? 'edit' : 'info';
  window.closePersonalDataPanels();
  const targetPanel = document.getElementById('tab-content-' + target);
  if (!targetPanel) return;
  targetPanel.classList.remove('hidden');
  const key = target === 'info' ? 'contact' : 'edit';
  const chevron = document.getElementById('personal-' + key + '-chevron');
  const toggle = document.getElementById('personal-' + key + '-toggle');
  if (chevron) chevron.style.transform = 'rotate(180deg)';
  if (toggle) toggle.classList.add('ring-2', 'ring-blue-100', 'border-blue-300');
};

window.togglePersonalDataPanel = function(kind) {
  const target = kind === 'edit' ? 'edit' : 'info';
  const targetPanel = document.getElementById('tab-content-' + target);
  if (!targetPanel) return;
  const wasOpen = !targetPanel.classList.contains('hidden');
  window.closePersonalDataPanels();
  if (wasOpen) return;
  targetPanel.classList.remove('hidden');
  const key = target === 'info' ? 'contact' : 'edit';
  const chevron = document.getElementById('personal-' + key + '-chevron');
  const toggle = document.getElementById('personal-' + key + '-toggle');
  if (chevron) chevron.style.transform = 'rotate(180deg)';
  if (toggle) toggle.classList.add('ring-2', 'ring-blue-100', 'border-blue-300');
};

// 建立活動的 Tab 切換
window.switchActiveTab = function(tabId) {
  ['quick', 'full', 'series'].forEach(id => {
    document.getElementById('tab-content-' + id).classList.add('hidden');
    const btn = document.getElementById('tab-btn-' + id);
    btn.className = 'flex-1 py-2.5 rounded-xl text-[14px] font-bold text-slate-500 transition-all hover:text-slate-700 bg-transparent';
  });
  document.getElementById('tab-content-' + tabId).classList.remove('hidden');
  document.getElementById('tab-btn-' + tabId).className = 'flex-1 py-2.5 rounded-xl text-[14px] font-bold bg-white text-blue-600 shadow-sm transition-all';
};
