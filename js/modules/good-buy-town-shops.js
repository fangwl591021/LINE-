const shopId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const productId = /^[a-z0-9-]{1,80}$/i;
const categories = [
  ['', '全部'], ['食', '餐飲'], ['購', '購物'], ['服務', '服務'], ['遊', '休閒'],
  ['宿', '住宿'], ['行', '交通'], ['製造', '製造']
];
const categoryLabels = new Map(categories);
const currency = new Intl.NumberFormat('zh-TW', { style:'currency', currency:'TWD' });

const str = value => typeof value === 'string' ? value.trim() : '';
const validId = (value, pattern) => typeof value === 'string' && pattern.test(value);

function safeCover(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch { /* Use the card's icon when the cover is unavailable. */ }
  return '';
}

async function readCatalog(path, options) {
  const base = window.Config?.WORKER_URL || window.WORKER_URL;
  if (!base) throw new Error('商城尚未載入');
  const url = new URL(path, base);
  const { query, category, after, signal } = options;
  const search = str(query).slice(0, 80);
  if (search) url.searchParams.set('q', search);
  if (category && categoryLabels.has(category)) url.searchParams.set('category', category);
  if (after) url.searchParams.set('after', after);

  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once:true });
  const timeout = setTimeout(abort, 9500);
  try {
    const response = await fetch(url, { credentials:'omit', cache:'no-store', signal:controller.signal });
    if (!response.ok) throw new Error('商城暫時無法載入');
    const data = await response.json();
    if (data.success !== true) throw new Error('商城暫時無法載入');
    return data;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

export async function loadTownShops({ query='', after='', category='', signal } = {}) {
  const result = await readCatalog('/v1/store-shop', { query, after, category, signal });
  if (!Array.isArray(result.shops)) throw new Error('目前無法取得店家清單');
  const seen = new Set();
  const items = [];
  for (const row of result.shops) {
    if (!validId(row?.id, shopId) || row.status !== 'active' || !str(row.name) || seen.has(row.id)) continue;
    seen.add(row.id);
    items.push({
      id:row.id, name:str(row.name), category:str(row.category), description:str(row.description),
      address:str(row.address), imageUrl:safeCover(row.image_url),
      coverVideoUrl:safeCover(row.cover_video_url),
      listingOnly:row.listing_only === 1, hasProducts:row.has_active_products === 1 || row.has_active_products === true
    });
  }
  return { items, next:str(result.next) };
}

async function loadProducts(options) {
  const result = await readCatalog('/v1/store-shop/products', options);
  if (!Array.isArray(result.products)) throw new Error('目前無法取得商品清單');
  const items = result.products.filter(row => validId(row?.shop?.id, shopId) && validId(row?.id, productId) && str(row.title));
  return { items:items.map(row => ({
    id:row.shop.id, productId:row.id, name:str(row.title), imageUrl:safeCover(row.image_url),
    shopName:str(row.shop.name), price:row.price_cents,
    acceptsPoints:row.shop.merchant_enabled === 1 && ['fixed','percent','full'].includes(row.redeem_type)
  })), next:str(result.next) };
}

function node(tag, label='', className='') {
  const item = document.createElement(tag);
  if (label) item.textContent = label;
  if (className) item.className = className;
  return item;
}

function button(label, action, className) {
  const item = node('button', label, className);
  item.type = 'button';
  item.addEventListener('click', action);
  return item;
}

function shopCard(item, openShop) {
  const card = button('', () => openShop(item, card), 'gbt-shop-card');
  const cover = node('span', '', 'gbt-shop-cover');
  cover.setAttribute('aria-hidden', 'true');
  const fallback = node('span', item.productId ? '商品' : categoryLabels.get(item.category) || '店家');
  cover.append(fallback);
  const media = !item.productId && window.StoreCoverMedia?.element(item,{placeholder:false});
  if (media) cover.append(media);
  else if (item.imageUrl) {
    const photo = node('img');
    photo.alt = '';
    photo.loading = 'lazy';
    photo.decoding = 'async';
    photo.referrerPolicy = 'no-referrer';
    photo.addEventListener('error', () => photo.remove(), { once:true });
    photo.src = item.imageUrl;
    cover.append(photo);
  }
  const copy = node('span', '', 'gbt-shop-copy');
  copy.append(node('strong', item.name));
  const meta = item.productId ? item.shopName : (categoryLabels.get(item.category) || item.category || item.address);
  if (meta) copy.append(node('small', meta, 'gbt-shop-meta'));
  if (item.productId && Number.isSafeInteger(item.price) && item.price >= 0) {
    copy.append(node('small', currency.format(item.price / 100), 'gbt-shop-meta'));
  }
  if (item.acceptsPoints) copy.append(node('span', '可折抵購物金', 'gbt-shop-badge'));
  else if (item.hasProducts) copy.append(node('span', '可查看商品', 'gbt-shop-badge'));
  card.append(cover, copy);
  return card;
}

export function mountTownShops(panel, { signal, isCurrent=()=>true, openShop, showWalk }) {
  const title = node('div', '', 'gbt-page-title');
  title.append(node('h3', '好店街'), node('p', '逛店、挑商品，查看店家的購物金優惠。'));
  const form = node('form', '', 'gbt-shop-search');
  const input = node('input');
  input.type = 'search';
  input.maxLength = 80;
  input.placeholder = '搜尋店家或商品';
  input.setAttribute('aria-label', '搜尋店家或商品');
  const search = node('button', '搜尋');
  search.type = 'submit';
  form.append(input, search);

  const filters = node('div', '', 'gbt-shop-filters');
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', '店家分類');
  let category = '';
  let revision = 0;
  const filterButtons = categories.map(([value, label]) => {
    const chip = button(label, () => {
      category = value;
      filterButtons.forEach(control => control.setAttribute('aria-pressed', String(control === chip)));
      refresh();
    });
    chip.setAttribute('aria-pressed', String(!value));
    filters.append(chip);
    return chip;
  });
  const results = node('div', '', 'gbt-shop-results');
  const walk = showWalk ? button('查看小鎮散步路線', showWalk, 'gbt-shop-walk') : null;
  panel.replaceChildren(title, form, filters, results, ...(walk ? [walk] : []));

  function showGroup(heading, load, query, filter, version) {
    const group = node('section', '', 'gbt-shop-list');
    const grid = node('div', '', 'gbt-shop-grid');
    const state = node('p', '', 'gbt-shop-empty');
    state.setAttribute('role', 'status');
    const pageControls = node('div', '', 'gbt-shop-pagination');
    const seen = new Set();
    group.append(node('h4', heading), grid, state, pageControls);
    results.append(group);

    async function page(after='') {
      const current = () => !signal?.aborted && isCurrent() && revision === version;
      if (!current()) return;
      pageControls.replaceChildren();
      state.textContent = `正在載入${heading}…`;
      try {
        const { items, next } = await load({ query, after, category:filter, signal });
        if (!current()) return;
        for (const item of items) {
          const key = item.productId || item.id;
          if (seen.has(key)) continue;
          seen.add(key);
          grid.append(shopCard(item, openShop));
        }
        window.StoreCoverMedia?.bind(grid,current);
        state.textContent = seen.size ? '' : `目前沒有符合的${heading}。`;
        if (next && next !== after) pageControls.append(button(`載入更多${heading}`, () => void page(next), 'gbt-shop-more'));
      } catch {
        if (!current()) return;
        state.textContent = `${heading}暫時無法載入。`;
        pageControls.append(button('重新載入', () => void page(after), 'gbt-shop-more'));
      }
    }
    void page();
  }

  function refresh() {
    const query = str(input.value);
    const version = ++revision;
    results.replaceChildren();
    showGroup('店家', loadTownShops, query, category, version);
    if (query) showGroup('商品', loadProducts, query, category, version);
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    refresh();
  });
  refresh();
}
