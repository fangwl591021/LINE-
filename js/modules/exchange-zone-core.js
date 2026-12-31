(function() {
  const state = {
    initialized: false,
    loading: false,
    listScope: 'public',
    listRequest: 0,
    drawerRequest: 0,
    publishing: false,
    mediaDraft: null,
    liking: new Set(),
    access: { mode: 'private', allowed: false, canManage: false, canPublish: false, publishCost: 10, publishDays: 0, contactTags: [] },
    panelOpen: false,
    panelTrigger: null,
    panelBack: null,
    panelCloseTimer: null,
    drawerOpen: false,
    lastTrigger: null,
    closeTimer: null
  };

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[char]));
  }

  function safeHttpsUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'https:' ? parsed.href : '';
    } catch (error) {
      return '';
    }
  }

  function safeActionUrl(value) {
    const raw = String(value || '').trim();
    if (/^tel:\+?[0-9#*(),. -]{5,40}$/i.test(raw)) return raw;
    if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(raw)) return raw;
    return safeHttpsUrl(raw);
  }

  function safeColor(value, fallback) {
    const raw = String(value || '').trim();
    return /^#[0-9a-f]{6}$/i.test(raw) ? raw : (fallback || '#06C755');
  }

  function formatDate(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    const date = new Date(raw.includes('T') ? raw : raw.replace(' ', 'T') + 'Z');
    if (Number.isNaN(date.getTime())) return raw.slice(0, 16);
    return new Intl.DateTimeFormat('zh-TW', {
      month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'
    }).format(date);
  }

  function initials(name) {
    const clean = String(name || '會員').trim();
    return escapeHtml(clean.slice(0, 1) || '會');
  }

  function avatar(author, sizeClass) {
    const name = String(author?.name || '會員').trim();
    const url = safeHttpsUrl(author?.avatarUrl);
    const classes = sizeClass || 'w-12 h-12';
    if (url) {
      return `<span class="${classes} relative overflow-hidden rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center text-[16px] font-black shrink-0" aria-hidden="true"><span>${initials(name)}</span><img data-exchange-avatar src="${escapeHtml(url)}" alt="" referrerpolicy="no-referrer" class="absolute inset-0 w-full h-full object-cover" hidden></span>`;
    }
    return `<span class="${classes} rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center text-[16px] font-black shrink-0" aria-hidden="true">${initials(name)}</span>`;
  }

  function bindAvatarImages(root) {
    for (const image of root.querySelectorAll('img[data-exchange-avatar]')) {
      const initial = image.previousElementSibling;
      const loaded = () => { initial.hidden = true; image.hidden = false; };
      const failed = () => { initial.hidden = false; image.remove(); };
      image.addEventListener('load', loaded, { once: true });
      image.addEventListener('error', failed, { once: true });
      if (image.complete) { if (image.naturalWidth > 0) loaded(); else failed(); }
    }
  }

  function tagsHtml(items) {
    const tags = Array.isArray(items) ? items.slice(0, 3) : [];
    if (!tags.length) return '';
    return `<span class="flex flex-wrap gap-1.5">${tags.map((tag) => `<span class="rounded-full bg-blue-50 border border-blue-100 px-2.5 py-1 text-[11px] font-black text-blue-700">${escapeHtml(tag)}</span>`).join('')}</span>`;
  }

  function likeButtonHtml(post, detail = false) {
    if (post?.isHidden) return '<span class="text-[13px] font-bold text-amber-700">已隱藏・前台不顯示</span>';
    const liked = post?.likedByMe === true;
    const count = Math.max(0, Number(post?.likeCount) || 0);
    const classes = liked
      ? 'border-blue-200 bg-blue-50 text-blue-700'
      : 'border-slate-200 bg-white text-slate-500';
    return `<button type="button" data-exchange-like="${escapeHtml(post?.postHandle || '')}" data-exchange-like-detail="${detail ? '1' : '0'}" aria-pressed="${liked ? 'true' : 'false'}" class="inline-flex items-center justify-center gap-1.5 rounded-full border px-3 py-2 text-[12px] font-black active:scale-[0.97] ${classes}"><span class="material-symbols-outlined text-[18px]">thumb_up</span><span>${liked ? '已按讚' : '按讚'}</span><span data-exchange-like-count>${count}</span></button>`;
  }

  function setStatus(message, isError) {
    const el = document.getElementById('exchange-zone-status');
    if (!el) return;
    el.textContent = String(message || '');
    el.classList.toggle('hidden', !message);
    el.classList.toggle('bg-red-50', Boolean(isError));
    el.classList.toggle('border-red-100', Boolean(isError));
    el.classList.toggle('text-red-700', Boolean(isError));
    el.classList.toggle('bg-amber-50', !isError);
    el.classList.toggle('border-amber-100', !isError);
    el.classList.toggle('text-amber-700', !isError);
  }

  function applyAccess(access) {
    const normalized = access && typeof access === 'object' ? access : {};
    state.access = {
      mode: ['private', 'pilot', 'open'].includes(String(normalized.mode || '').toLowerCase())
        ? String(normalized.mode).toLowerCase()
        : 'private',
      allowed: normalized.allowed === true,
      canManage: normalized.canManage === true,
      canPublish: normalized.canPublish === true,
      publishCost: Number(normalized.publishCost) || 10,
      publishDays: 0,
      contactTags: Array.isArray(normalized.contactTags) ? normalized.contactTags.slice(0, 8) : []
    };
    const button = document.getElementById('home-exchange-zone-button');
    if (button) button.classList.toggle('hidden', !state.access.allowed);
    const compose = document.getElementById('exchange-zone-compose-button');
    if (compose) compose.classList.toggle('hidden', !state.access.canPublish);
    const badge = document.getElementById('exchange-zone-private-badge');
    if (badge) {
      const labels = { private: '私人測試', pilot: '指定測試', open: '正式開放' };
      badge.textContent = labels[state.access.mode] || labels.private;
      badge.classList.toggle('hidden', state.access.mode === 'open');
    }
    return state.access;
  }

  window.refreshExchangeZoneAccess = async function() {
    const button = document.getElementById('home-exchange-zone-button');
    if (!window.currentUserProfile?.userId || typeof window.fetchAPI !== 'function') {
      if (button) button.classList.add('hidden');
      return applyAccess(null);
    }
    const result = await window.fetchAPI('getExchangeZoneAccess', {}, true);
    return applyAccess(result?.access);
  };

  window.openExchangeZone = async function(options = {}) {
    const access = state.access.allowed ? state.access : await window.refreshExchangeZoneAccess();
    if (!access.allowed) {
      window.showToast?.('交流專區尚未開放', true);
      return;
    }
    const root = document.getElementById('page-exchange-zone');
    const panel = document.getElementById('exchange-zone-panel');
    if (!root || !panel) return;
    if (state.panelCloseTimer) clearTimeout(state.panelCloseTimer);
    state.panelTrigger = document.activeElement;
    state.panelBack = typeof options.onBack === 'function' ? options.onBack : null;
    const back = document.getElementById('exchange-zone-panel-back');
    if (back) back.hidden = !state.panelBack;
    state.panelOpen = true;
    state.listScope = 'public';
    root.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');
    requestAnimationFrame(() => {
      panel.classList.remove('translate-x-full');
      document.getElementById('exchange-zone-panel-close')?.focus();
    });
    await window.selectExchangeZoneTab(options.tab || 'public', options);
  };

  window.selectExchangeZoneTab = async function(tab, options = {}) {
    if (!state.panelOpen || !['threads', 'members', 'public', 'mine'].includes(tab)) return;
    if (window.closeExchangeMemberChat?.({ confirm: true }) === false) return;
    state.listRequest++;
    pauseWallVideos();
    const root = document.getElementById('page-exchange-zone');
    const chat = document.getElementById('exchange-zone-chat'), feed = document.getElementById('exchange-zone-feed');
    const privateTab = ['threads', 'members'].includes(tab);
    root.dataset.exchangeTab = tab;
    document.querySelectorAll('[data-exchange-tab]').forEach(button => {
      const selected = button.dataset.exchangeTab === tab;
      button.setAttribute('aria-selected', String(selected)); button.tabIndex = selected ? 0 : -1;
      if (button.hasAttribute('data-exchange-scope')) button.setAttribute('aria-pressed', String(selected));
    });
    chat.hidden = !privateTab; feed.hidden = privateTab;
    const tutorial = document.getElementById('exchange-wall-tutorial');
    if (tutorial) {
      tutorial.hidden = tab !== 'public';
      if (!tutorial.hidden) {
        if (!tutorial.src) {
          tutorial.poster = tutorial.dataset.poster;
          tutorial.src = tutorial.dataset.src;
        }
        tutorial.muted = true;
        if (!document.hidden && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          tutorial.play().catch(() => {}); // Native controls remain available if autoplay is blocked.
        }
      }
    }
    (privateTab ? chat : feed).setAttribute('aria-labelledby', 'exchange-tab-' + tab);
    if (privateTab) {
      await window.openExchangeMemberChat?.(tab, options);
    } else {
      state.listScope = tab; feed.scrollTop = 0;
      await window.loadExchangeZone();
    }
  };

  window.closeExchangeZonePanel = function({returnToPrevious = false} = {}) {
    const root = document.getElementById('page-exchange-zone');
    const panel = document.getElementById('exchange-zone-panel');
    if (!root || !panel || !state.panelOpen) return;
    if (window.closeExchangeMemberChat?.({ confirm: true }) === false) return;
    const onBack = returnToPrevious ? state.panelBack : null;
    state.panelBack = null;
    if (state.drawerOpen) window.closeExchangeZoneDrawer?.();
    state.panelOpen = false;
    pauseWallVideos();
    state.listRequest++;
    panel.classList.add('translate-x-full');
    document.body.classList.remove('overflow-hidden');
    state.panelCloseTimer = setTimeout(() => {
      root.classList.add('hidden');
      const trigger = state.panelTrigger;
      state.panelTrigger = null;
      if (onBack) onBack();
      else trigger?.focus?.();
    }, 210);
  };

  // Backfilled frames for public videos published before poster uploads.
  // Match the entire storage key so unrelated videos never inherit a cover.
  const legacyWallFrames = new Map([
    ['d4cc127f3dded55182013e7770539922aff8dd6d6a40f5cbbf2fda294886a173', 'assets/exchange-home-intro-poster-v1.jpg']
  ]);
  async function restoreWallFrame(post) {
    const video = Array.isArray(post?.media) && post.media.find(item => item?.type === 'video');
    if (!video || !window.crypto?.subtle) return;
    try {
      const key = new URL(video.url).pathname.slice(1);
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
      const frame = legacyWallFrames.get(Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join(''));
      if (frame) video.poster = new URL(frame, document.baseURI).href;
    } catch { /* Keep the regular poster and native frame fallback. */ }
  }

  function wallMediaHtml(value) {
    const media = Array.isArray(value) ? value.filter(item => ['image', 'video'].includes(item?.type) && safeHttpsUrl(item?.url)).slice(0, 5) : [];
    if (!media.length) return '';
    const images = media.filter(item => item.type === 'image');
    const video = media.find(item => item.type === 'video');
    const poster = safeHttpsUrl(video?.poster) || safeHttpsUrl(images[0]?.url);
    return `<div class="exchange-wall-media">${images.length ? `<div class="exchange-wall-photos" data-count="${images.length}">${images.map((item, index) => `<img src="${escapeHtml(safeHttpsUrl(item.url))}" alt="貼文圖片 ${index + 1}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`).join('')}</div>` : ''}${video ? `<video controls playsinline preload="none" aria-label="貼文影片" ${poster ? `poster="${escapeHtml(poster)}"` : ''} src="${escapeHtml(safeHttpsUrl(video.url))}"></video>` : ''}</div>`;
  }

  function checkWallPosters(root) {
    root.querySelectorAll('.exchange-wall-media video').forEach(video => {
      const fallback = () => {
        if (!video.isConnected || !video.paused || video.currentTime || video.readyState >= 2) return;
        const photo = video.parentElement.querySelector('.exchange-wall-photos img')?.src;
        if (photo && photo !== video.poster) { video.poster = photo; return; }
        // Older uploads without a JPEG: request a paused starting frame only near the viewport.
        video.removeAttribute('poster');
        video.preload = 'metadata';
        video.src = video.src.split('#')[0] + '#t=0.001';
      };
      const check = () => {
        if (!video.poster) return fallback();
        const image = new Image();
        image.onerror = fallback;
        image.src = video.poster;
      };
      if (!window.IntersectionObserver) return check();
      const observer = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); check(); }
      });
      observer.observe(video);
    });
  }

  function wallCouponHtml(post) {
    if (!post?.couponAvailable) return '';
    const expired = post.couponStatus === 'expired';
    return `<button class="exchange-wall-coupon" type="button" data-wall-open><span class="material-symbols-outlined" aria-hidden="true">confirmation_number</span><span><small>${expired ? '優惠券已過期' : '會員優惠券'}</small><strong>${escapeHtml(post.couponTitle || '查看優惠券')}</strong></span><span class="material-symbols-outlined" aria-hidden="true">chevron_right</span></button>`;
  }

  function renderList(posts) {
    const list = document.getElementById('exchange-zone-list');
    const empty = document.getElementById('exchange-zone-empty');
    const count = document.getElementById('exchange-zone-count');
    const safePosts = Array.isArray(posts) ? posts : [];
    if (count) count.textContent = `${safePosts.length} 則`;
    if (empty) empty.classList.toggle('hidden', safePosts.length > 0);
    if (!list) return;
    list.innerHTML = safePosts.map((post) => {
      const author = post?.author || {};
      const title = String(post?.title || '未命名交流內容');
      const body = String(post?.body || post?.excerpt || '點擊查看內容');
      return `
        <article data-exchange-post-handle="${escapeHtml(post?.postHandle || '')}" class="exchange-wall-post">
          <header class="exchange-wall-author">
            ${avatar(author)}
            <div><strong>${escapeHtml(author.name || '會員')}</strong><time>${escapeHtml(formatDate(post?.publishedAt))}</time></div>
            ${post?.cardAvailable ? '<span class="material-symbols-outlined text-emerald-600" title="附電子名片">badge</span>' : ''}
          </header>
          <h3 class="exchange-wall-title">${escapeHtml(title)}</h3>
          <p class="exchange-wall-copy">${escapeHtml(body)}</p>
          <div class="exchange-wall-tags">${tagsHtml(post?.contactTags)}</div>
          ${wallMediaHtml(post?.media)}
          ${wallCouponHtml(post)}
          <footer class="exchange-wall-actions">
            ${likeButtonHtml(post, false)}
            <button type="button" data-wall-open>查看內容 <span class="material-symbols-outlined" aria-hidden="true">chevron_right</span></button>
          </footer>
        </article>`;
    }).join('');
    bindAvatarImages(list);
    checkWallPosters(list);
    list.querySelectorAll('[data-exchange-post-handle]').forEach(el=>window.observeMuseView?.(el,'post',el.dataset.exchangePostHandle));
  }

  function pauseWallVideos() {
    document.querySelectorAll('#exchange-wall-tutorial, #exchange-zone-list video, #exchange-zone-drawer-content video').forEach(video => video.pause());
  }

  window.loadExchangeZone = async function() {
    const request = ++state.listRequest;
    const owner = window.currentUserProfile?.userId;
    const ownOnly = state.listScope === 'mine';
    const current = () => request === state.listRequest && owner === window.currentUserProfile?.userId;
    state.loading = true;
    document.querySelectorAll('[data-exchange-scope]').forEach((button) => {
      const selected = button.dataset.exchangeScope === state.listScope;
      button.setAttribute('aria-pressed', String(selected));
      button.classList.toggle('bg-emerald-50', selected);
      button.classList.toggle('text-emerald-800', selected);
    });
    renderList([]);
    document.getElementById('exchange-zone-empty')?.classList.add('hidden');
    const hint = document.getElementById('exchange-zone-scope-hint');
    if (hint) hint.textContent = ownOnly ? '僅您可見的管理清單（最近 50 則），隱藏後可在這裡重新顯示。' : '最新公開貼文';
    setStatus('正在讀取交流內容…', false);
    try {
      const result = await window.fetchAPI('listExchangeZonePosts', { limit: ownOnly ? 50 : 30, ownOnly, wall: true }, true);
      if (!current()) return;
      if (result?.success !== true) throw new Error(result?.error || '交流內容讀取失敗');
      await Promise.all((result.posts || []).map(restoreWallFrame));
      if (!current()) return;
      if (result?.access) applyAccess(result.access);
      renderList(result?.posts || []);
      setStatus('', false);
    } catch (error) {
      if (!current()) return;
      renderList([]);
      setStatus(error?.message || '交流內容讀取失敗，請稍後再試', true);
    } finally {
      if (current()) state.loading = false;
    }
  };

  function updateLikeButtons(postHandle, result) {
    document.querySelectorAll(`[data-exchange-like="${CSS.escape(postHandle)}"]`).forEach((button) => {
      const liked = result?.likedByMe === true;
      const count = Math.max(0, Number(result?.likeCount) || 0);
      button.setAttribute('aria-pressed', liked ? 'true' : 'false');
      button.classList.toggle('border-blue-200', liked);
      button.classList.toggle('bg-blue-50', liked);
      button.classList.toggle('text-blue-700', liked);
      button.classList.toggle('border-slate-200', !liked);
      button.classList.toggle('bg-white', !liked);
      button.classList.toggle('text-slate-500', !liked);
      const labels = button.querySelectorAll('span');
      if (labels[1]) labels[1].textContent = liked ? '已按讚' : '按讚';
      const countEl = button.querySelector('[data-exchange-like-count]');
      if (countEl) countEl.textContent = String(count);
    });
  }

  // fetchAPI flattens some server errors to their message, including upload failures.
  function needsCardReview(result) {
    return result?.code === 'REVIEW_REQUIRED' || /本人名片.*AI 審核/.test(result?.error || result?.message || '');
  }

  function offerCardReview(box, owner, submit) {
    if (!box?.isConnected || !owner || owner !== window.currentUserProfile?.userId) return;
    box.className = 'rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-[14px] leading-6 text-emerald-900';
    box.innerHTML = '<p class="font-black">本人名片已儲存</p><p role="status">請先完成名片 AI 審核，再發文或按讚。送審不扣點，也不會變更公開設定。</p>' +
      '<button type="button" data-review-own-card class="mt-3 min-h-12 w-full rounded-xl bg-emerald-700 px-4 py-3 font-black text-white disabled:opacity-50">送出名片 AI 審核</button>';
    const action = box.querySelector('button');
    const message = box.querySelector('[role="status"]');
    if (submit) submit.disabled = true;
    const current = () => action.isConnected && owner === window.currentUserProfile?.userId && state.drawerOpen;
    action.addEventListener('click', async () => {
      if (action.disabled || !current()) return;
      action.disabled = true;
      action.textContent = '名片審核中…';
      try {
        const response = await window.fetchAPI('reviewCardSafety', { reviewOwnExchangeCard: true }, true);
        if (!current()) return;
        const result = response?.data || response;
        if (response?.success === false) throw new Error(response.error);
        if (result?.exchangeCardReady === true) {
          box.querySelector('p').textContent = '名片 AI 審核已通過';
          message.textContent = submit ? '可以繼續編輯及送出貼文。' : '請返回貼文，再按一次讚。';
          action.remove();
          if (submit) submit.disabled = false;
          return;
        }
        if (result?.exchangeCardReady === false) {
          message.textContent = ['請到「我的名片」修改後再送審。', ...(result.reasons || []), ...(result.suggestions || [])].join(' ');
        } else throw new Error('尚未取得審核結果，請稍後重試。');
      } catch (error) {
        if (current()) message.textContent = /Daily AI quota/.test(error?.message) ? '今日名片審核額度已用完，請明日再試。' : error?.message || '名片審核未完成，請稍後重試。';
      } finally {
        if (current()) { action.disabled = false; action.textContent = '重新送審'; }
      }
    });
  }

  async function toggleLike(postHandle, button) {
    const handle = String(postHandle || '').trim();
    if (!handle || state.liking.has(handle)) return;
    state.liking.add(handle);
    const owner = window.currentUserProfile?.userId;
    const request = state.drawerRequest;
    if (button) button.disabled = true;
    try {
      const result = await window.fetchAPI('updateExchangeZonePost', { postHandle: handle, toggleLike: true }, true);
      if (owner !== window.currentUserProfile?.userId) return;
      if (needsCardReview(result)) {
        if (request !== state.drawerRequest || !button?.isConnected || !state.panelOpen) return;
        if (!state.drawerOpen) showDrawer(button);
        const content = document.getElementById('exchange-zone-drawer-content');
        if (!button.closest('#exchange-zone-drawer-content')) {
          document.getElementById('exchange-zone-drawer-title').textContent = '名片審核';
          content.replaceChildren();
        }
        const box = content.querySelector('[data-like-review]') || document.createElement('div');
        if (!box.isConnected) {
          box.dataset.likeReview = '';
          content.prepend(box);
          offerCardReview(box, owner);
        }
        box.scrollIntoView({ block: 'nearest' });
        return;
      }
      if (result?.success === false) throw new Error(result.error || '按讚失敗');
      updateLikeButtons(handle, result);
    } catch (error) {
      window.showToast?.(error?.message || '按讚失敗，請稍後再試', true);
    } finally {
      state.liking.delete(handle);
      if (button) button.disabled = false;
    }
  }

  function renderDrawer(post) {
    const author = post?.author || {};
    const title = document.getElementById('exchange-zone-drawer-title');
    const content = document.getElementById('exchange-zone-drawer-content');
    if (title) title.textContent = String(post?.title || '交流內容');
    if (!content) return;
    const card = post?.card;
    const cardButtons = Array.isArray(card?.buttons) ? card.buttons.map((button) => {
      const url = safeActionUrl(button?.url);
      if (!url) return '';
      return `<a href="${escapeHtml(url)}" class="block w-full rounded-xl px-4 py-3 text-center text-[14px] font-black text-white shadow-sm active:scale-[0.98]" style="background:${escapeHtml(safeColor(button?.color, '#06C755'))}">${escapeHtml(button?.label || '聯絡')}</a>`;
    }).filter(Boolean).join('') : '';

    const compactImage = safeHttpsUrl(card?.imageUrl);
    const cardHtml = card ? `
      <section class="mt-6 rounded-3xl border border-emerald-100 bg-emerald-50/70 overflow-hidden">
        <div class="px-4 py-3 border-b border-emerald-100 flex items-center gap-2 text-emerald-800">
          <span class="material-symbols-outlined text-[20px]">badge</span>
          <h4 class="text-[13px] font-black">附上的公開名片</h4>
        </div>
        <div class="p-4 flex items-center gap-4 bg-white/70">
          ${compactImage ? `<img src="${escapeHtml(compactImage)}" alt="${escapeHtml(card.name || '電子名片')}" class="w-28 h-20 sm:w-32 sm:h-24 rounded-xl object-contain bg-white border border-slate-100 shrink-0">` : `<div class="w-24 h-20 rounded-xl bg-emerald-50 flex items-center justify-center shrink-0"><span class="material-symbols-outlined text-emerald-600 text-[30px]">badge</span></div>`}
          <div class="min-w-0 flex-1">
            <p class="truncate text-[17px] font-black text-slate-800">${escapeHtml(card.name || author.name || '會員')}</p>
            ${card.companyName ? `<p class="mt-1 truncate text-[12px] font-bold text-slate-600">${escapeHtml(card.companyName)}</p>` : ''}
            ${(card.department || card.title) ? `<p class="mt-1 truncate text-[12px] font-bold text-slate-500">${escapeHtml([card.department, card.title].filter(Boolean).join(' ・ '))}</p>` : ''}
          </div>
        </div>
        <div class="px-4 pb-4 bg-white/70">
          <button id="exchange-zone-card-toggle" type="button" aria-expanded="false" class="w-full min-h-11 rounded-xl border border-emerald-200 bg-emerald-50 px-4 text-[13px] font-black text-emerald-700 flex items-center justify-center gap-1.5 active:scale-[0.98]"><span class="material-symbols-outlined text-[19px]">expand_more</span><span>查看完整名片</span></button>
        </div>
        <div id="exchange-zone-card-full" class="hidden border-t border-emerald-100 bg-white">
          ${compactImage ? `<img src="${escapeHtml(compactImage)}" alt="${escapeHtml(card.name || '電子名片')}" class="w-full max-h-[280px] object-contain bg-white">` : ''}
          <div class="p-5">
            <p class="text-center text-[20px] font-black text-slate-800">${escapeHtml(card.name || author.name || '會員')}</p>
            ${(card.companyName || card.title || card.department) ? `<p class="mt-1 text-center text-[13px] font-bold text-slate-600">${escapeHtml([card.companyName, card.department, card.title].filter(Boolean).join(' ・ '))}</p>` : ''}
            ${card.description ? `<p class="mt-4 whitespace-pre-wrap break-words text-[13px] font-medium leading-6" style="color:${escapeHtml(safeColor(card.descriptionColor, '#475569'))};text-align:${['left', 'center', 'right'].includes(card.descriptionAlign) ? card.descriptionAlign : 'center'}">${escapeHtml(card.description)}</p>` : ''}
            ${cardButtons ? `<div class="mt-5 space-y-2.5">${cardButtons}</div>` : ''}
          </div>
        </div>
      </section>` : '';

    content.innerHTML = `
      <div class="flex items-center gap-3">
        ${avatar(author, 'w-12 h-12')}
        <div class="min-w-0">
          <p class="truncate text-[15px] font-black text-slate-800">${escapeHtml(author.name || '會員')}</p>
          <p class="mt-1 text-[11px] font-bold text-slate-400">${escapeHtml(formatDate(post?.publishedAt))}</p>
        </div>
      </div>
      <div class="mt-5">${tagsHtml(post?.contactTags)}</div>
      <article class="mt-5 rounded-2xl border border-amber-200 bg-amber-100 px-4 py-4 whitespace-pre-wrap break-words text-[15px] leading-7 font-medium text-slate-700">${escapeHtml(post?.body || '')}</article>
      ${wallMediaHtml(post?.media)}
      <div class="mt-4 flex items-center gap-2">
        ${likeButtonHtml(post, true)}
        ${!post?.canEdit ? `<button id="exchange-zone-inquiry-button" type="button" class="min-h-11 flex-1 rounded-full bg-[#06C755] px-4 text-[13px] font-black text-white flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98]"><span class="material-symbols-outlined text-[19px]">mail</span>有興趣・寄站內信</button>` : ''}
      </div>
      ${cardHtml}
      ${post?.canEdit ? `<button id="exchange-zone-edit-button" type="button" ${post.isHidden ? 'disabled title="請先重新顯示貼文，再編輯內容"' : ''} class="mt-6 w-full min-h-13 rounded-2xl border border-blue-200 bg-blue-50 px-4 text-[15px] font-black text-blue-700 flex items-center justify-center gap-2 active:scale-[0.98]"><span class="material-symbols-outlined text-[20px]">edit</span>${post.isHidden ? '隱藏中・暫停編輯' : '編輯這則內容'}</button>
      <button id="exchange-zone-visibility-button" type="button" aria-pressed="${post.isHidden ? 'true' : 'false'}" class="mt-3 w-full min-h-14 rounded-2xl border border-amber-200 bg-amber-50 px-4 text-[16px] font-black text-amber-800 flex items-center justify-center gap-2 disabled:opacity-50"><span class="material-symbols-outlined text-[22px]">${post.isHidden ? 'visibility' : 'visibility_off'}</span>${post.isHidden ? '重新顯示貼文' : '隱藏貼文'}</button>` : ''}`;

    bindAvatarImages(content);
    checkWallPosters(content);
    document.getElementById('exchange-zone-visibility-button')?.addEventListener('click', async (event) => {
      const button = event.currentTarget;
      const owner = window.currentUserProfile?.userId;
      const hidden = !post.isHidden;
      button.disabled = true;
      try {
        const confirmed = await window.appConfirm(hidden ? '隱藏後不會出現在前台，可到「我的貼文」重新顯示。內容會保留，不另扣點。' : '要讓這則貼文重新出現在前台嗎？不會再次扣點。', {
          title: hidden ? '隱藏貼文' : '重新顯示貼文', okText: '確認', cancelText: '取消'
        });
        if (!confirmed || !button.isConnected || owner !== window.currentUserProfile?.userId) return;
        const result = await window.fetchAPI('updateExchangeZonePost', { postHandle: post.postHandle, hidden }, true);
        if (result?.success !== true) throw new Error(result?.error || '顯示設定儲存失敗');
        if (owner !== window.currentUserProfile?.userId) return;
        window.showToast?.(hidden ? '已隱藏，可至「我的貼文」重新顯示' : '已重新顯示貼文');
        if (button.isConnected) window.closeExchangeZoneDrawer?.();
        await window.loadExchangeZone?.();
      } catch (error) {
        window.showToast?.(error?.message || '設定失敗，請稍後重試', true);
      } finally {
        button.disabled = false;
      }
    });

    document.getElementById('exchange-zone-inquiry-button')?.addEventListener('click', () => {
      if (typeof window.openInboxExchangeInquiry !== 'function') return window.showToast?.('收件夾尚未載入，請稍後重試', true);
      window.closeExchangeZoneDrawer?.();
      window.closeExchangeZonePanel?.();
      setTimeout(() => window.openInboxExchangeInquiry(post), 230);
    });
    document.getElementById('exchange-zone-edit-button')?.addEventListener('click', () => { if (!post.isHidden) renderCompose(post); });
    document.getElementById('exchange-zone-card-toggle')?.addEventListener('click', (event) => {
      const button = event.currentTarget;
      const full = document.getElementById('exchange-zone-card-full');
      if (!full) return;
      const expanded = button.getAttribute('aria-expanded') === 'true';
      button.setAttribute('aria-expanded', expanded ? 'false' : 'true');
      full.classList.toggle('hidden', expanded);
      const icon = button.querySelector('.material-symbols-outlined');
      const label = button.querySelector('span:last-child');
      if (icon) icon.textContent = expanded ? 'expand_more' : 'expand_less';
      if (label) label.textContent = expanded ? '查看完整名片' : '收合名片';
    });
  }

  function showDrawer(trigger) {
    clearMediaDraft();
    pauseWallVideos();
    state.drawerRequest += 1;
    const drawer = document.getElementById('exchange-zone-drawer');
    const panel = document.getElementById('exchange-zone-drawer-panel');
    const content = document.getElementById('exchange-zone-drawer-content');
    const title = document.getElementById('exchange-zone-drawer-title');
    if (!drawer || !panel) return;
    if (state.closeTimer) clearTimeout(state.closeTimer);
    state.lastTrigger = trigger || document.activeElement;
    state.drawerOpen = true;
    drawer.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');
    if (title) title.textContent = '讀取中';
    if (content) content.innerHTML = '<div class="py-16 text-center text-[13px] font-bold text-slate-400">正在讀取內容…</div>';
    requestAnimationFrame(() => {
      panel.classList.remove('translate-x-full');
      document.getElementById('exchange-zone-drawer-close')?.focus();
    });
  }

  function idempotencyKey() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID().replaceAll('-', '_');
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return `exchange_${Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')}`;
  }

  const fileMime = Object.freeze({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4' });
  function clearMediaDraft() {
    const draft = state.mediaDraft;
    if (!draft) return;
    draft.controller.abort();
    for (const item of draft.items) if (item.preview) URL.revokeObjectURL(item.preview);
    state.mediaDraft = null;
  }

  function renderMediaDraft() {
    const draft = state.mediaDraft;
    if (!draft) return;
    const target = draft.form.querySelector('[data-media-preview]');
    target.innerHTML = draft.items.map((item, index) => {
      const url = escapeHtml(item.preview || safeHttpsUrl(item.url));
      return `<div class="exchange-media-preview">${item.type === 'video' ? `<video controls playsinline preload="metadata" ${item.poster ? `poster="${escapeHtml(item.poster)}"` : ''} src="${url}"></video>` : `<img alt="附件圖片" src="${url}">`}<button type="button" data-remove-media="${index}" aria-label="移除附件 ${index + 1}" ${state.publishing ? 'disabled' : ''}>×</button></div>`;
    }).join('');
  }

  function setupMediaDraft(form, post) {
    clearMediaDraft();
    const existing = Array.isArray(post?.media) ? post.media.filter(item => item.key && safeHttpsUrl(item.url)).map(item => ({ key: item.key, type: item.type, url: item.url, poster: safeHttpsUrl(item.poster) })) : [];
    const draft = { form, items: existing, owner: window.currentUserProfile?.userId, controller: new AbortController() };
    state.mediaDraft = draft;
    form.querySelector('[data-media-input]').addEventListener('change', event => {
      if (state.publishing) return;
      const selected = Array.from(event.target.files || []);
      event.target.value = '';
      for (const file of selected) {
        const mime = String(file.type || fileMime[file.name.split('.').pop().toLowerCase()] || '').toLowerCase();
        const type = mime === 'video/mp4' ? 'video' : 'image';
        if (!Object.values(fileMime).includes(mime) || file.size === 0 || file.size > (type === 'video' ? 40 : 8) * 1024 * 1024) { window.showToast?.('請選擇 8 MB 內圖片或 40 MB 內 MP4 影片', true); continue; }
        if (draft.items.filter(item => item.type === type).length >= (type === 'video' ? 1 : 4)) { window.showToast?.('每則貼文最多 4 張圖片、1 部影片', true); continue; }
        const item = { type, file, mime, preview: URL.createObjectURL(file) };
        draft.items.push(item);
        if (type === 'video') {
          item.capture = import('./store-cover-video-upload.mjs?v=4')
            .then(module => module.firstFrame(item.preview))
            .then(poster => {
              if (state.mediaDraft !== draft || !draft.items.includes(item)) return;
              item.poster = poster;
              const preview = form.querySelector('[data-media-preview] video');
              if (preview) preview.poster = poster;
            }).catch(() => { /* Keep native video playback when the device cannot decode local MP4. */ });
        }
      }
      renderMediaDraft();
    });
    form.querySelector('[data-media-preview]').addEventListener('click', event => {
      const button = event.target.closest('[data-remove-media]');
      if (!button || state.publishing) return;
      const [item] = draft.items.splice(Number(button.dataset.removeMedia), 1);
      if (item?.preview) URL.revokeObjectURL(item.preview);
      renderMediaDraft();
    });
    renderMediaDraft();
  }

  async function uploadMediaDraft(draft, button) {
    if (!draft) return undefined;
    const needsPoster = item => item.type === 'video' && item.file && !item.posterSaved;
    if (!draft.items.some(item => !item.key || needsPoster(item))) return draft.items.map(({ key, type }) => ({ key, type }));
    const token = window.liff?.getAccessToken?.();
    if (!token) throw Error('請重新登入 LINE，再上傳媒體');
    const endpoint = new URL('/v1/exchange-zone/media', window.Config?.WORKER_URL || window.WORKER_URL);
    for (const [index, item] of draft.items.entries()) {
      if (item.key && !needsPoster(item)) continue;
      if (state.mediaDraft !== draft || draft.owner !== window.currentUserProfile?.userId) throw Error('上傳已取消');
      if (!item.key) {
        if (button) button.textContent = `媒體上傳 ${index + 1}/${draft.items.length}…`;
        const result = await fetch(endpoint, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': item.mime, 'X-Exchange-Media-Size': String(item.file.size) }, body: item.file, signal: draft.controller.signal });
        const data = await result.json();
        if (!result.ok || data?.success !== true || data.media?.type !== item.type || !data.media?.key) throw Error(data.error || '媒體上傳失敗，請重試');
        item.key = data.media.key;
        item.url = data.media.url;
      }
      if (needsPoster(item)) {
        if (button) button.textContent = '處理影片縮圖…';
        await item.capture;
        if (!item.poster) continue;
        if (state.mediaDraft !== draft || draft.owner !== window.currentUserProfile?.userId) throw Error('上傳已取消');
        const target = new URL(endpoint);
        target.searchParams.set('posterFor', item.key);
        const bytes = Uint8Array.from(atob(item.poster.split(',')[1]), c => c.charCodeAt(0));
        const saved = await fetch(target, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'image/jpeg', 'X-Exchange-Media-Size': String(bytes.length) }, body: bytes, signal: draft.controller.signal });
        if (!saved.ok || !(await saved.json()).poster) throw Error('縮圖上傳失敗，請重試，影片已保留。');
        item.posterSaved = true;
      }
    }
    return draft.items.map(({ key, type }) => ({ key, type }));
  }

  function renderCompose(existingPost) {
    const editing = Boolean(existingPost?.canEdit && existingPost?.postHandle);
    const title = document.getElementById('exchange-zone-drawer-title');
    const content = document.getElementById('exchange-zone-drawer-content');
    if (title) title.textContent = editing ? '編輯貼文' : '新增貼文';
    if (!content) return;
    const availableTags = state.access.contactTags.length
      ? state.access.contactTags
      : ['合作邀約', '商品服務', '活動邀請', '人才交流', '其他'];
    content.innerHTML = `
      <form id="exchange-zone-compose-form" class="space-y-5" autocomplete="off" data-form-type="other">
        <div data-wall-review class="hidden"></div>
        <input type="hidden" name="postHandle" value="${escapeHtml(editing ? existingPost.postHandle : '')}">
        <input type="hidden" name="idempotencyKey" value="${escapeHtml(idempotencyKey())}">
        <div class="rounded-2xl border border-amber-100 bg-amber-50 px-4 py-3 text-[13px] font-bold text-amber-800">
          ${editing ? '編輯不會再扣點；內容由您自行管理。' : `發布成功才扣 ${state.access.publishCost} 點；由您自行管理，刪除不退點。`}活動期間請自行填寫於內容。
        </div>
        <label class="block">
          <span class="text-[13px] font-black text-slate-700">標題</span>
          <input name="title" value="${escapeHtml(editing ? existingPost.title : '')}" required minlength="2" maxlength="80" autocomplete="off" inputmode="text" autocapitalize="sentences" data-form-type="other" data-1p-ignore data-lpignore="true" class="mt-2 w-full min-h-12 rounded-2xl border border-slate-200 bg-white px-4 text-[15px] font-bold text-slate-800 outline-none focus:border-emerald-400" placeholder="例如：尋找異業合作夥伴">
        </label>
        <label class="block">
          <span class="text-[13px] font-black text-slate-700">貼文文案</span>
          <textarea name="body" required minlength="10" maxlength="2000" rows="7" autocomplete="off" inputmode="text" autocapitalize="sentences" data-form-type="other" data-1p-ignore data-lpignore="true" class="mt-2 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-[15px] font-medium leading-6 text-slate-800 outline-none focus:border-emerald-400 resize-none" placeholder="請介紹您希望交流、合作或宣傳的內容">${escapeHtml(editing ? existingPost.body : '')}</textarea>
        </label>
        <section class="exchange-media-compose">
          <label class="exchange-media-upload"><span class="material-symbols-outlined" aria-hidden="true">add_photo_alternate</span><span>新增圖片／影片<small>最多 4 張圖片（各 8 MB）、1 部 MP4（40 MB）</small></span><input type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,.mp4" multiple data-media-input aria-label="上傳圖片或影片"></label>
          <div data-media-preview class="exchange-media-preview-grid"></div>
        </section>
        <fieldset>
          <legend class="text-[13px] font-black text-slate-700">聯絡標籤（最多 3 個）</legend>
          <div class="mt-2 flex flex-wrap gap-2">
            ${availableTags.map((tag) => `<label class="cursor-pointer"><input type="checkbox" name="contactTags" value="${escapeHtml(tag)}" ${editing && Array.isArray(existingPost.contactTags) && existingPost.contactTags.includes(tag) ? 'checked' : ''} class="peer sr-only"><span class="inline-flex rounded-full border border-slate-200 bg-white px-3 py-2 text-[12px] font-black text-slate-600 peer-checked:border-blue-300 peer-checked:bg-blue-50 peer-checked:text-blue-700">${escapeHtml(tag)}</span></label>`).join('')}
          </div>
        </fieldset>
        <label class="flex items-center justify-between gap-3 rounded-2xl border border-emerald-100 bg-emerald-50/60 px-4 py-3">
          <span><span class="block text-[13px] font-black text-slate-800">附上我的公開電子名片</span><span class="mt-1 block text-[11px] font-bold text-slate-500">只會使用您自己的公開名片</span></span>
          <input type="checkbox" name="attachMyCard" ${!editing || existingPost.cardAvailable ? 'checked' : ''} class="h-5 w-5 accent-emerald-500">
        </label>
        <div class="rounded-2xl border border-blue-100 bg-blue-50/70 px-4 py-3">
          <div class="flex items-start gap-2.5">
            <span class="material-symbols-outlined mt-0.5 text-[20px] text-blue-600" aria-hidden="true">auto_awesome</span>
            <span><span class="block text-[13px] font-black text-slate-800">AI 審核與建議</span><span class="mt-1 block text-[11px] font-bold leading-5 text-slate-500">送出後由 AI 審核文案；通過後發布並提供文案建議。</span></span>
          </div>
        </div>
        <div id="exchange-zone-ai-review-status" role="status" class="hidden rounded-2xl border px-4 py-3 text-[13px] font-bold"></div>
        <div id="exchange-zone-compose-error" role="alert" class="hidden rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-[13px] font-bold text-red-700"></div>
        <button id="exchange-zone-publish-button" type="submit" class="w-full min-h-14 rounded-2xl bg-emerald-500 text-white text-[15px] font-black flex items-center justify-center gap-2 active:scale-[0.98] disabled:opacity-50">
          <span class="material-symbols-outlined text-[21px]">send</span>
          ${editing ? 'AI 審核並儲存（不扣點）' : `AI 審核並發布・${state.access.publishCost} 點`}
        </button>
      </form>`;
    const form = content.querySelector('#exchange-zone-compose-form');
    setupMediaDraft(form, existingPost);
    const draft = state.mediaDraft;
    window.fetchAPI('getExchangeZoneAccess', { checkOwnCard: true }, true).then(result => {
      if (state.mediaDraft !== draft || state.publishing || form.querySelector('[data-wall-review] button, [data-wall-review] p')) return;
      if (result?.cardIssue === 'REVIEW_REQUIRED') {
        offerCardReview(form.querySelector('[data-wall-review]'), draft.owner, form.querySelector('[type="submit"]'));
      }
    }).catch(() => { /* Server qualification still runs before upload and publish. */ });
  }

  window.openExchangeZoneCompose = function(trigger) {
    if (!state.access.canPublish) {
      window.showToast?.('目前無法刊登交流內容', true);
      return;
    }
    showDrawer(trigger);
    renderCompose();
  };

  async function publishCompose(form) {
    if (state.publishing || form.querySelector('[data-review-own-card]')) return;
    const selectedTags = Array.from(form.querySelectorAll('[name="contactTags"]:checked')).map((input) => input.value);
    const errorBox = document.getElementById('exchange-zone-compose-error');
    const reviewBox = document.getElementById('exchange-zone-ai-review-status');
    if (selectedTags.length > 3) {
      if (errorBox) {
        errorBox.textContent = '聯絡標籤最多選擇 3 個';
        errorBox.classList.remove('hidden');
      }
      return;
    }
    const data = new FormData(form);
    const button = document.getElementById('exchange-zone-publish-button');
    const draft = state.mediaDraft;
    const owner = window.currentUserProfile?.userId;
    state.publishing = true;
    form.querySelector('[data-media-input]').disabled = true;
    renderMediaDraft();
    if (button) {
      button.disabled = true;
      button.textContent = 'AI 審核中…';
    }
    if (errorBox) errorBox.classList.add('hidden');
    if (reviewBox) reviewBox.classList.add('hidden');
    try {
      const editing = Boolean(String(data.get('postHandle') || ''));
      const media = await uploadMediaDraft(draft, button);
      if (owner !== window.currentUserProfile?.userId || !form.isConnected || state.mediaDraft !== draft) return;
      if (button) button.textContent = 'AI 審核中…';
      const result = await window.fetchAPI(editing ? 'updateExchangeZonePost' : 'publishExchangeZonePost', {
        postHandle: String(data.get('postHandle') || ''),
        title: String(data.get('title') || ''),
        body: String(data.get('body') || ''),
        contactTags: selectedTags,
        attachMyCard: data.get('attachMyCard') === 'on',
        idempotencyKey: String(data.get('idempotencyKey') || ''),
        media
      }, true);
      if (result?.success === false) {
        if (needsCardReview(result)) throw new Error('本人名片尚未通過 AI 審核');
        if (reviewBox && result?.aiReview) {
          const suggestions = Array.isArray(result.aiReview.suggestions) ? result.aiReview.suggestions : [];
          reviewBox.className = 'rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-bold text-amber-800';
          reviewBox.innerHTML = `<p class="font-black">AI 審核未通過</p><p class="mt-1 leading-5">${escapeHtml(result.aiReview.reason || result.error || '')}</p>${suggestions.length ? `<ul class="mt-2 list-disc space-y-1 pl-5">${suggestions.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}`;
        }
        throw new Error(result.error || '刊登失敗');
      }
      if (owner !== window.currentUserProfile?.userId || !form.isConnected) return;
      await window.loadExchangeZone?.();
      if (owner === window.currentUserProfile?.userId && form.isConnected) renderPublishSuccess(result, editing);
    } catch (error) {
      if (needsCardReview(error) && state.mediaDraft === draft && owner === window.currentUserProfile?.userId) {
        const box = form.querySelector('[data-wall-review]');
        offerCardReview(box, owner, button);
        box.scrollIntoView({ block: 'nearest' });
      } else if (errorBox) {
        errorBox.textContent = error?.message || '刊登失敗，請稍後再試';
        errorBox.classList.remove('hidden');
      }
    } finally {
      state.publishing = false;
      if (form.isConnected) { form.querySelector('[data-media-input]').disabled = false; renderMediaDraft(); }
      if (button) {
        button.disabled = !!form.querySelector('[data-review-own-card]');
        const editing = Boolean(String(new FormData(form).get('postHandle') || ''));
        button.innerHTML = `<span class="material-symbols-outlined text-[21px]">${editing ? 'save' : 'send'}</span>${editing ? 'AI 審核並儲存（不扣點）' : `AI 審核並發布・${state.access.publishCost} 點`}`;
      }
    }
  }

  function renderPublishSuccess(result, editing) {
    clearMediaDraft();
    const title = document.getElementById('exchange-zone-drawer-title');
    const content = document.getElementById('exchange-zone-drawer-content');
    if (title) title.textContent = editing ? '更新完成' : '刊登完成';
    if (!content) return;
    const duplicated = result?.alreadyPublished === true;
    const charged = duplicated ? 0 : Number(result?.chargedPoints || state.access.publishCost);
    const suggestions = Array.isArray(result?.aiReview?.suggestions) ? result.aiReview.suggestions : [];
    content.innerHTML = `
      <section class="min-h-full flex items-center justify-center py-8">
        <div class="w-full rounded-3xl border border-emerald-100 bg-emerald-50/70 px-5 py-8 text-center">
          <span class="material-symbols-outlined text-[64px] text-emerald-500" aria-hidden="true">check_circle</span>
          <h4 class="mt-3 text-2xl font-black text-slate-800">${editing ? '更新完成' : '刊登完成'}</h4>
          <p class="mt-3 text-[14px] font-bold leading-6 text-slate-600">${editing ? '內容已更新，本次沒有扣點，由您自行管理。' : (duplicated ? '這則內容先前已成功刊登，本次沒有重複扣點。' : `已扣除 ${charged} 點，內容已刊登，由您自行管理。`)}</p>
          ${result?.aiReview?.passed ? `<div class="mt-4 rounded-2xl border border-blue-100 bg-white/80 px-4 py-3 text-left text-[12px] font-bold leading-5 text-slate-600"><p class="font-black text-blue-700">AI 審核已通過</p>${suggestions.length ? `<ul class="mt-1 list-disc space-y-1 pl-5">${suggestions.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : '<p class="mt-1">目前沒有其他修改建議。</p>'}</div>` : ''}
          <button id="exchange-zone-success-close" type="button" class="mt-6 w-full min-h-13 rounded-2xl bg-emerald-500 px-4 text-[15px] font-black text-white active:scale-[0.98]">返回交流專區</button>
        </div>
      </section>`;
    document.getElementById('exchange-zone-success-close')?.addEventListener('click', () => window.closeExchangeZoneDrawer?.());
  }

  window.closeExchangeZoneDrawer = function() {
    const drawer = document.getElementById('exchange-zone-drawer');
    const panel = document.getElementById('exchange-zone-drawer-panel');
    if (!drawer || !panel || !state.drawerOpen) return;
    state.drawerOpen = false;
    clearMediaDraft();
    pauseWallVideos();
    state.drawerRequest += 1;
    panel.classList.add('translate-x-full');
    if (!state.panelOpen) document.body.classList.remove('overflow-hidden');
    state.closeTimer = setTimeout(() => {
      drawer.classList.add('hidden');
      if (state.lastTrigger && typeof state.lastTrigger.focus === 'function') state.lastTrigger.focus();
      state.lastTrigger = null;
    }, 210);
  };

  window.openExchangeZonePost = async function(postHandle, trigger) {
    const handle = String(postHandle || '').trim();
    if (!handle) return;
    showDrawer(trigger);
    const request = state.drawerRequest;
    const owner = window.currentUserProfile?.userId;
    const current = () => request === state.drawerRequest && owner === window.currentUserProfile?.userId && state.drawerOpen;
    try {
      const result = await window.fetchAPI('getExchangeZonePost', { postHandle: handle, ownOnly: state.listScope === 'mine' }, true);
      if (!current()) return;
      if (result?.success === false || !result?.post) throw new Error(result?.error || '找不到交流內容');
      await restoreWallFrame(result.post);
      if (!current()) return;
      renderDrawer(result.post);
      window.observeMuseView?.(document.getElementById('exchange-zone-drawer-content')?.firstElementChild,'post',handle);
    } catch (error) {
      if (!current()) return;
      const title = document.getElementById('exchange-zone-drawer-title');
      const content = document.getElementById('exchange-zone-drawer-content');
      if (title) title.textContent = '無法顯示';
      if (content) content.innerHTML = `<div class="rounded-2xl bg-red-50 border border-red-100 p-4 text-[13px] font-bold text-red-700">${escapeHtml(error?.message || '內容讀取失敗，請稍後再試')}</div>`;
    }
  };

  function initialize() {
    if (state.initialized) return;
    state.initialized = true;
    const tutorial = document.getElementById('exchange-wall-tutorial');
    if (tutorial) {
      document.addEventListener('visibilitychange', () => { if (document.hidden) tutorial.pause(); });
      if (window.IntersectionObserver) {
        new IntersectionObserver(([entry]) => {
          if (!entry.isIntersecting) tutorial.pause();
        }, { root: document.getElementById('exchange-zone-feed') }).observe(tutorial);
      }
    }
    document.querySelectorAll('[data-exchange-tab]').forEach((button) => {
      button.addEventListener('click', () => window.selectExchangeZoneTab(button.dataset.exchangeTab));
    });
    document.querySelector('.exchange-top-tabs')?.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      const buttons = [...event.currentTarget.querySelectorAll('[role=tab]')], index = buttons.indexOf(document.activeElement);
      if (index < 0) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next].focus(); buttons[next].click();
    });
    document.getElementById('exchange-zone-list')?.addEventListener('click', (event) => {
      const like = event.target.closest('[data-exchange-like]');
      if (like) {
        event.preventDefault();
        event.stopPropagation();
        toggleLike(like.dataset.exchangeLike, like);
        return;
      }
      if (event.target.closest('video, a')) return;
      const trigger = event.target.closest('[data-exchange-post-handle]');
      if (trigger) window.openExchangeZonePost(trigger.dataset.exchangePostHandle, trigger);
    });
    document.getElementById('exchange-zone-list')?.addEventListener('keydown', (event) => {
      if (!['Enter', ' '].includes(event.key)) return;
      if (event.target.closest('button, video, a')) return;
      const trigger = event.target.closest('[data-exchange-post-handle]');
      if (!trigger) return;
      event.preventDefault();
      window.openExchangeZonePost(trigger.dataset.exchangePostHandle, trigger);
    });
    document.getElementById('exchange-zone-drawer-content')?.addEventListener('click', (event) => {
      const like = event.target.closest('[data-exchange-like]');
      if (!like) return;
      event.preventDefault();
      toggleLike(like.dataset.exchangeLike, like);
    });
    document.getElementById('exchange-zone-compose-button')?.addEventListener('click', (event) => window.openExchangeZoneCompose(event.currentTarget));
    document.getElementById('exchange-zone-drawer-content')?.addEventListener('change', (event) => {
      if (!event.target.matches('[name="contactTags"]')) return;
      const checked = document.querySelectorAll('#exchange-zone-compose-form [name="contactTags"]:checked');
      if (checked.length > 3) event.target.checked = false;
    });
    document.getElementById('exchange-zone-drawer-content')?.addEventListener('submit', (event) => {
      if (event.target.id !== 'exchange-zone-compose-form') return;
      event.preventDefault();
      publishCompose(event.target);
    });
    document.getElementById('exchange-zone-drawer-close')?.addEventListener('click', () => window.closeExchangeZoneDrawer());
    document.getElementById('exchange-zone-drawer-backdrop')?.addEventListener('click', () => window.closeExchangeZoneDrawer());
    document.getElementById('exchange-zone-panel-close')?.addEventListener('click', () => window.closeExchangeZonePanel());
    document.getElementById('exchange-zone-panel-back')?.addEventListener('click', () => window.closeExchangeZonePanel({returnToPrevious:true}));
    document.getElementById('exchange-zone-panel-backdrop')?.addEventListener('click', () => window.closeExchangeZonePanel());
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (state.drawerOpen) window.closeExchangeZoneDrawer();
      else if (state.panelOpen) window.closeExchangeZonePanel();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
  else initialize();
})();
