import {BRAND_STORE_HOST,brandedStoreUrl,decodeStoreCode,isStoreId} from '../js/modules/store-public-link.mjs';
import {handleStoreShop} from './store-shop.mjs';

const appOrigin = 'https://fangwl591021.github.io/LINE-/';
const htmlHeaders = {
  'Content-Type':'text/html; charset=utf-8',
  'Content-Language':'zh-Hant',
  'Cache-Control':'no-store',
  'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline' https://fangwl591021.github.io; img-src https:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
};
const esc = value => String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money = cents => 'NT$ '+(Number(cents)/100).toLocaleString('zh-TW');
const textPage = (message,status,head) => new Response(head?null:message,{
  status,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'},
});

function httpsImage(input) {
  try {
    const url=new URL(input);
    return url.protocol==='https:'&&!url.username&&!url.password?url.href:'';
  } catch { return ''; }
}
function productTarget(env,shopId,productId) {
  const liff=String(env.POINT_LIFF_ID||env.LIFF_ID||'1660923784-vViMTZ1y').trim();
  const link=new URL(/^\d+-[A-Za-z0-9]+$/.test(liff)?'https://liff.line.me/'+liff:new URL('index.html',appOrigin));
  link.searchParams.set('shopSection','store');
  link.searchParams.set('shopId',shopId);
  // The established LIFF product entry accepts UUIDs.
  if(isStoreId(productId))link.searchParams.set('shopItem',productId);
  return link.href;
}
function publicContact(shop) {
  const dial=String(shop.phone||'').replace(/[\s().-]/g,'');
  return `<section class="shop-company-info" aria-label="店家聯絡資訊"><dl>
    ${shop.phone?`<div><dt>電話</dt><dd>${/^\+?\d{8,15}$/.test(dial)?`<a href="tel:${dial}">${esc(shop.phone)}</a>`:esc(shop.phone)}</dd></div>`:''}
    ${shop.address?`<div><dt>地址</dt><dd>${esc(shop.address)}</dd></div>`:''}
    ${shop.hours?`<div><dt>營業時間</dt><dd>${esc(shop.hours)}</dd></div>`:''}
  </dl></section>`;
}
function productCard(env,shopId,product) {
  const image=httpsImage(product.image_url);
  return `<article class="brand-product">
    ${image?`<img src="${esc(image)}" alt="" loading="lazy" decoding="async">`:''}
    <h3>${esc(product.title)}</h3>
    <p class="shop-price">${money(product.price_cents)}</p>
    <p class="shop-meta">${product.purchase_mode==='online'?'可網購':'限店內購買'}</p>
    ${product.description?`<details><summary>商品說明</summary><p>${esc(product.description)}</p></details>`:''}
    <a class="shop-link" href="${esc(productTarget(env,shopId,product.id))}" aria-label="在點數通查看 ${esc(product.title)}">在點數通查看</a>
  </article>`;
}
function storePage(env,shop,products,path,after,next) {
  const canonical=brandedStoreUrl(shop.id);
  const image=httpsImage(shop.image_url);
  const shareImage=image||products.map(product=>httpsImage(product.image_url)).find(Boolean)||'';
  const title=shop.name+'｜點數通';
  const details=shop.description||shop.name+'的商品與聯絡資訊';
  const nextHref=next?path+'?'+new URLSearchParams({after:next}):'';
  return `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(details.slice(0,200))}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}">
<meta property="og:url" content="${esc(canonical)}"><meta property="og:description" content="${esc(details.slice(0,200))}">
${shareImage?`<meta property="og:image" content="${esc(shareImage)}">`:''}
<link rel="stylesheet" href="${appOrigin}css/store-shop.css?v=35">
<style>
  body{margin:0;background:#f4f7f6;color:#172d38;font-family:system-ui,sans-serif}
  .store-shop .brand-name{display:inline-block;padding:8px 0;color:#07634e;font-weight:750;text-decoration:none}
  .store-shop .brand-intro{padding-bottom:4px}
  .store-shop .brand-intro img{max-height:360px;object-fit:cover}
  .store-shop .brand-intro h1{font-size:clamp(1.5rem,4vw,2rem);overflow-wrap:anywhere}
  .store-shop .shop-company-info{padding:0 0 4px}
  .store-shop .shop-company-info dl{display:flex;flex-wrap:wrap;gap:12px 24px;margin:0 0 14px}
  .store-shop .shop-company-info dt{font-size:.82rem;color:#506960}
  .store-shop .shop-company-info dd{margin:4px 0 0;overflow-wrap:anywhere}
  .store-shop .shop-company-info a{color:#07634e}
  .store-shop .brand-products{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
  .store-shop .brand-product{margin:0;min-width:0;overflow-wrap:anywhere}
  .store-shop .brand-product img{aspect-ratio:4 / 3;object-fit:cover}
  .store-shop .brand-product .shop-link{max-width:calc(100% - 32px);text-align:center}
  .store-shop .brand-pagination{margin-top:16px}
  @media(min-width:740px){.store-shop .brand-products{grid-template-columns:repeat(3,minmax(0,1fr))}}
</style>
</head>
<body><main class="store-shop">
  <header><a class="brand-name" href="${appOrigin}">點數通</a></header>
  <article class="brand-intro">
    ${image?`<img src="${esc(image)}" alt="" decoding="async">`:''}
    <h1>${esc(shop.name)}</h1>
    ${shop.description?`<p>${esc(shop.description)}</p>`:''}
    ${publicContact(shop)}
  </article>
  <section aria-labelledby="shop-products"><h2 id="shop-products">商品與服務</h2>
    ${products.length?`<div class="brand-products">${products.map(product=>productCard(env,shop.id,product)).join('')}</div>`:'<p>目前尚未上架商品。</p>'}
    ${after||nextHref?`<nav class="shop-row brand-pagination" aria-label="商品分頁">
      ${after?`<a class="shop-link" href="${path}">回第一頁</a>`:''}
      ${nextHref?`<a class="shop-link" href="${esc(nextHref)}">下一頁</a>`:''}
    </nav>`:''}
  </section>
</main></body></html>`;
}

// This hostname is public storefront only. It never reaches any LINE or account APIs.
export async function handleBrandedStorePage(request,env) {
  const url=new URL(request.url);
  if(url.hostname!==BRAND_STORE_HOST)return null;
  const head=request.method==='HEAD';
  if(!head&&request.method!=='GET')return textPage('這個網址只提供公開店面瀏覽。',405,false);
  if(url.pathname==='/robots.txt')return textPage('User-agent: *\nAllow: /s/\nDisallow: /i/\nDisallow: /t/\n',200,head);
  const code=url.pathname.match(/^\/s\/([A-Za-z0-9_-]+)$/)?.[1];
  const id=decodeStoreCode(code);
  const unavailable=()=>textPage('找不到公開店面，店家可能尚未公開或已下架。',404,head);
  if(!id)return unavailable();
  const after=url.searchParams.get('after')||'';
  if(after.length>80||/[\u0000-\u001f\u007f]/.test(after))return textPage('商品分頁網址不正確。',400,head);
  const catalogUrl=new URL('/v1/store-shop',url.origin);
  catalogUrl.searchParams.set('shop',id);
  if(after)catalogUrl.searchParams.set('product_after',after);
  const catalog=await handleStoreShop(new Request(catalogUrl),env);
  if(catalog.status===404)return unavailable();
  if(!catalog.ok)return textPage('暫時無法載入店面，請稍後重試。',503,head);
  const {shop,products,product_next}=await catalog.json();
  if(shop?.id!==id||shop.listing_only||shop.status!=='active')return unavailable();
  const visible=products.filter(product=>product.shop_id===id&&product.status==='active');
  return new Response(head?null:storePage(env,shop,visible,url.pathname,after,product_next),{headers:htmlHeaders});
}
