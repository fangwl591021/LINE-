(() => {
  const section = document.getElementById('home-shop-picks');
  if (!section) return;
  const strip = section.querySelector('.picks-strip');
  const nav = section.querySelector('.picks-nav');
  const [prev,next] = nav.querySelectorAll('button');
  const onHome = () => document.body.matches('.home-page:not(.business-home-v2-active)');
  let pending, dialog, wasHome = false;

  function updateNav() {
    if (strip.inert) return;
    const end = strip.scrollWidth - strip.clientWidth;
    nav.hidden = end <= 1;
    prev.disabled = strip.scrollLeft <= 1;
    next.disabled = strip.scrollLeft >= end - 1;
  }
  function move(direction) {
    const [first,second] = strip.children;
    if (second) strip.scrollBy({left:direction*(second.offsetLeft-first.offsetLeft)});
  }
  prev.onclick = () => move(-1);
  next.onclick = () => move(1);
  strip.addEventListener('scroll',updateNav,{passive:true});
  if (window.ResizeObserver) new ResizeObserver(updateNav).observe(strip);
  else window.addEventListener('resize',updateNav);

  async function openProduct(item, opener) {
    if (dialog?.open || !onHome()) return;
    const box = document.createElement('dialog');
    dialog = box;
    box.className = 'picks-detail';
    box.setAttribute('aria-label','商品詳情');
    box.innerHTML = '<header><strong>商品詳情</strong><button type="button" aria-label="關閉商品詳情">✕</button></header><div class="picks-content"></div>';
    box.querySelector('button').onclick = () => box.close();
    box.addEventListener('close',() => {
      box.remove();
      if (dialog === box) {
        dialog = null;
        if (onHome()) opener.focus({preventScroll:true});
      }
    },{once:true});
    document.body.append(box);
    box.showModal();
    const host = box.querySelector('.picks-content');
    const current = () => box.open && onHome();
    try {
      await window.mountStorefrontPopup(host,item.shop_id,current,item.id);
    } catch {
      if (current()) host.textContent = '商品暫時無法載入，請關閉後再試。';
    }
  }

  function tile(item) {
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = '<span class="picks-photo"></span><strong></strong><small></small><b></b>';
    const photo = button.firstChild;
    photo.textContent = item.shop_name.slice(0,1);
    if (/^https:\/\//i.test(item.image_url)) {
      const img = document.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.onerror = () => img.remove();
      img.src = item.image_url;
      photo.append(img);
    }
    const tag = document.createElement('span');
    tag.className = item.selected ? 'picked' : '';
    tag.textContent = item.selected ? '優選' : '新上架';
    photo.append(tag);
    photo.setAttribute('aria-hidden','true');
    button.querySelector('strong').textContent = item.title;
    button.querySelector('small').textContent = item.shop_name;
    button.querySelector('b').textContent = 'NT$ '+(item.price_cents/100).toLocaleString('zh-TW');
    button.onclick = () => openProduct(item,button);
    return button;
  }

  async function refresh() {
    const controller = new AbortController();
    pending = controller;
    // Match the image ratio and three text lines of the eventual cards.
    section.hidden = false;
    section.setAttribute('aria-busy','true');
    strip.inert = true;
    nav.hidden = true;
    strip.innerHTML = '<button disabled aria-hidden="true"><span class="picks-photo"></span><strong>&nbsp;</strong><small>&nbsp;</small><b>&nbsp;</b></button>'.repeat(6);
    const timer = setTimeout(() => controller.abort(),12000);
    try {
      const base = window.Config.WORKER_URL.replace(/\/+$/,'');
      const res = await fetch(base+'/v1/store-shop/home-picks',{cache:'no-store',signal:controller.signal});
      const data = await res.json();
      if (controller !== pending || !onHome()) return;
      if (!res.ok || !data.success || !Array.isArray(data.products)) throw Error();
      strip.replaceChildren(...data.products.slice(0,10).map(tile));
      section.hidden = !strip.children.length;
    } catch {
      if (pending === controller) section.hidden = true;
    } finally {
      clearTimeout(timer);
      if (pending === controller) {
        pending = null;
        section.removeAttribute('aria-busy');
        strip.inert = false;
        if (section.hidden) strip.replaceChildren();
        else updateNav();
      }
    }
  }
  function sync() {
    if (wasHome === onHome()) return;
    wasHome = onHome();
    if (wasHome) void refresh();
    else {
      pending?.abort();
      strip.replaceChildren();
      pending = null;
      dialog?.close();
      section.hidden = true;
    }
  }
  new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class']});
  sync();
})();
