(function () {
  'use strict';

  const MAX_PLAYING = 2;
  const coverPath = /^\/store-media\/cover\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.mp4$/i;
  const entries = new Map();
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let observer, mutations, scheduled = false, listenersBound = false;

  function safeUrl(value, managedVideo = false) {
    try {
      const url = new URL(typeof value === 'string' ? value : '');
      if (url.protocol !== 'https:' || url.username || url.password) return '';
      if (managedVideo && (!coverPath.test(url.pathname) || url.search || url.hash)) return '';
      return url.href;
    } catch { return ''; }
  }

  function element(shop, {className = '', alt = '', placeholder = true} = {}) {
    const source = safeUrl(shop?.cover_video_url ?? shop?.coverVideoUrl, true);
    if (!source) return null;
    const poster = safeUrl(shop?.image_url ?? shop?.imageUrl);
    const cover = document.createElement('span');
    cover.className = ['store-cover-media',className].filter(Boolean).join(' ');
    const video = document.createElement('video');
    video.dataset.storeCoverSrc = source;
    video.defaultMuted = true;
    video.muted = true;
    video.setAttribute('muted','');
    video.loop = true;
    video.playsInline = true;
    video.setAttribute('playsinline','');
    video.preload = 'none';
    video.disablePictureInPicture = true;
    video.disableRemotePlayback = true;
    video.setAttribute('aria-hidden','true');
    cover.append(video);
    if (poster) {
      const image = document.createElement('img');
      image.src = poster;
      image.alt = alt;
      image.loading = 'lazy';
      image.decoding = 'async';
      image.referrerPolicy = 'no-referrer';
      cover.append(image);
    }
    if (placeholder) {
      const fallback = document.createElement('span');
      fallback.className = 'store-cover-placeholder';
      fallback.textContent = '店家';
      fallback.setAttribute('aria-hidden','true');
      fallback.hidden = Boolean(poster);
      cover.append(fallback);
    }
    return cover;
  }

  function markup(shop, options) { return element(shop,options)?.outerHTML || ''; }

  function showPoster(entry) { entry.cover.removeAttribute('data-store-cover-playing'); }

  function stop(entry) {
    showPoster(entry);
    if (!entry.active) return;
    entry.active = false;
    entry.version++;
    const video = entry.video;
    video.pause();
    video.removeAttribute('src');
    video.removeAttribute('poster');
    video.load();
  }

  function failed(entry) {
    if (!entry.active) return;
    entry.failed = true;
    stop(entry);
    schedule();
  }

  function start(entry) {
    if (entry.active) return;
    entry.active = true;
    const attempt = ++entry.version;
    const video = entry.video;
    const poster = safeUrl(entry.cover.querySelector('img')?.getAttribute('src'));
    if (poster) video.poster = poster;
    video.muted = true;
    video.src = entry.source;
    try {
      Promise.resolve(video.play()).catch(() => {
        if (entry.version === attempt && entry.active) failed(entry);
      });
    } catch { failed(entry); }
  }

  function remove(entry) {
    stop(entry);
    observer?.unobserve(entry.cover);
    entry.listeners.abort();
    entries.delete(entry.cover);
  }

  function visible(entry, hasModal) {
    if (entry.failed || entry.ratio < .2 || !entry.cover.isConnected) return false;
    try { if (!entry.isCurrent()) return false; } catch { return false; }
    if (hasModal && !entry.cover.closest('dialog[open]')) return false;
    const box = entry.cover.getBoundingClientRect();
    if (!box.width || !box.height) return false;
    const left = Math.max(box.left,0), top = Math.max(box.top,0);
    const right = Math.min(box.right,window.innerWidth), bottom = Math.min(box.bottom,window.innerHeight);
    if (right <= left || bottom <= top) return false;
    // IO alone cannot detect a dialog or fixed overlay covering a shop tile.
    const hit = document.elementFromPoint((left+right)/2,(top+bottom)/2);
    // Some touch WebViews report the enclosing native photo button as the hit
    // target even when its video or poster fills that button.
    const photoButton = entry.cover.closest('button.shop-explore-photo');
    return Boolean(hit && (entry.cover.contains(hit) || hit === photoButton));
  }

  function sync() {
    scheduled = false;
    for (const entry of entries.values()) if (!entry.cover.isConnected) remove(entry);
    if (!entries.size) {
      observer?.disconnect();
      mutations?.disconnect();
      observer = undefined;
      mutations = undefined;
      return;
    }
    const candidates = [];
    if (!document.hidden && !reducedMotion?.matches) {
      let hasModal;
      try { hasModal = Boolean(document.querySelector('dialog:modal')); }
      catch { hasModal = Boolean(document.querySelector('dialog[open]')); }
      for (const entry of entries.values()) if (visible(entry,hasModal)) candidates.push(entry);
      candidates.sort((a,b) => b.ratio-a.ratio || Number(b.active)-Number(a.active));
    }
    const wanted = new Set(candidates.slice(0,MAX_PLAYING));
    for (const entry of entries.values()) if (!wanted.has(entry)) stop(entry);
    for (const entry of wanted) start(entry);
  }

  function schedule() {
    if (scheduled || !entries.size) return;
    scheduled = true;
    window.requestAnimationFrame(sync);
  }

  function stopAll() { for (const entry of entries.values()) stop(entry); }

  function setup() {
    if (!('IntersectionObserver' in window)) return false;
    if (!observer) {
      observer = new IntersectionObserver(records => {
        for (const record of records) {
          const entry = entries.get(record.target);
          if (entry) entry.ratio = record.isIntersecting ? record.intersectionRatio : 0;
        }
        schedule();
      },{threshold:[0,.2,.4,.6,.8,1]});
      mutations = new MutationObserver(schedule);
      mutations.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['open','hidden','style','class','inert']});
    }
    if (!listenersBound) {
      listenersBound = true;
      document.addEventListener('visibilitychange',() => document.hidden ? stopAll() : schedule());
      window.addEventListener('pagehide',stopAll);
      window.addEventListener('pageshow',schedule);
      document.addEventListener('scroll',schedule,{capture:true,passive:true});
      window.addEventListener('resize',schedule,{passive:true});
      const onMotion = () => { if (reducedMotion.matches) stopAll(); schedule(); };
      if (reducedMotion?.addEventListener) reducedMotion.addEventListener('change',onMotion);
      else reducedMotion?.addListener?.(onMotion);
    }
    return true;
  }

  function bind(host, isCurrent = () => host.isConnected) {
    if (!host?.querySelectorAll) return;
    const covers = [...host.querySelectorAll('.store-cover-media')];
    if (host.matches?.('.store-cover-media')) covers.unshift(host);
    if (!covers.length || !setup()) return;
    for (const cover of covers) {
      const previous = entries.get(cover);
      if (previous) { previous.isCurrent = isCurrent; continue; }
      const video = cover.querySelector('video[data-store-cover-src]');
      const source = safeUrl(video?.dataset.storeCoverSrc,true);
      if (!source) continue;
      const entry = {cover,video,source,isCurrent,ratio:0,active:false,failed:false,version:0,listeners:new AbortController()};
      const opts = {signal:entry.listeners.signal};
      entries.set(cover,entry);
      const image = cover.querySelector('img');
      const missing = () => {
        image?.remove();
        const placeholder = cover.querySelector('.store-cover-placeholder');
        if (placeholder) placeholder.hidden = false;
      };
      image?.addEventListener('error',missing,{...opts,once:true});
      if (image?.complete && !image.naturalWidth) missing();
      video.addEventListener('playing',() => {
        if (entry.active) cover.setAttribute('data-store-cover-playing','');
      },opts);
      video.addEventListener('waiting',() => showPoster(entry),opts);
      video.addEventListener('pause',() => showPoster(entry),opts);
      video.addEventListener('error',() => failed(entry),opts);
      observer.observe(cover);
    }
    schedule();
  }

  window.StoreCoverMedia = {element,markup,bind};
})();
