import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch {
  try { playwright = require('C:/Users/User/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'); } catch {}
}
const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
const index = read('index.html');
const entry = index.match(/<button id="alliance-quest-entry"[\s\S]*?<\/button>/)?.[0];
const homeServices = index.match(/<section id="home-ai-services"[\s\S]*?<\/section>/)?.[0];
const exchangeHeader = index.match(/<div id="page-exchange-zone"[\s\S]*?<\/header>/)?.[0];

test('the settings entry sits above the member number and both entries load the alliance scene', () => {
  assert.ok(entry?.includes('商盟征途'));
  assert.match(index,/<div id="page-admin-settings"[^>]*>\s*<div[^>]*>\s*<h2[^>]*>設定與參數<\/h2>\s*<\/div>\s*<div class="gbt-settings-entries">\s*<button id="alliance-quest-entry"[\s\S]*?<\/button>\s*<button id="good-buy-town-entry"[\s\S]*?<\/button>\s*<\/div>\s*<div[^>]*>[\s\S]*?id="profile-member-number"/);
  assert.equal([...index.matchAll(/id="alliance-quest-entry"/g)].length,1);
  assert.match(index,/<script src="js\/entry-features\.js\?v=\d+"/);
  assert.doesNotMatch(index,/<script[^>]+src="js\/modules\/alliance-quest\.js/);
  const lazy=read('js/entry-features.js');
  assert.match(lazy,/#alliance-quest-entry,#home-alliance-quest-entry/);
  assert.match(lazy,/import\('\.\/modules\/alliance-quest\.js\?v=\d+'\)/);
  assert.match(index,/href="css\/alliance-quest\.css\?v=\d+"/);
  assert.match(homeServices,/<button id="home-alliance-quest-entry"[\s\S]+?商盟征途<\/span>/);
  assert.doesNotMatch(homeServices,/星座運勢/);
});

test('invite leaderboard opens inside My Quest on a narrow phone, retries and expands', {skip:!playwright}, async t=>{
  const browser=await playwright.chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:320,height:568},isMobile:true,hasTouch:true});
  let attempts=0;
  await page.route('https://fixture.test/',route=>route.fulfill({contentType:'text/html; charset=utf-8',
    body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'+entry+homeServices}));
  await serveMusicFiles(page);
  const member={name:'合成帳號',referrals:3,fullReferrals:0,creditedDeals:0};
  await page.route('https://fixture.test/v1/alliance-quest',route=>
    route.fulfill({json:{self:member,items:[{...member,name:'已邀會員'}],nextPage:null}}));
  await page.route('**/v1/alliance-quest/line-audience',route=>route.fulfill({json:{followers:null}}));
  await page.route('**/v1/alliance-quest/invite-leaderboard',route=>{
    attempts++;
    assert.equal(route.request().headers().authorization,'Bearer alliance-token');
    if(attempts===1)return route.fulfill({status:503,json:{error:'Unavailable'}});
    return route.fulfill({json:{myInviteCount:3,items:Array.from({length:10},(_,i)=>({rank:i+1,name:'合成會員 '+(i+1),invites:100-i}))}});
  });
  await page.goto('https://fixture.test/');
  await page.evaluate(()=>{
    window.liff={isLoggedIn:()=>true,getAccessToken:()=> 'alliance-token'};
    window.Config={WORKER_URL:location.origin};
  });
  await page.addStyleTag({content:read('css/alliance-quest.css')});
  await page.addScriptTag({type:'module',url:'/js/modules/alliance-quest.js'});
  const heading=page.getByRole('heading',{name:'邀約加入排行榜'});
  assert.equal(attempts,0);
  assert.equal(await heading.count(),0);
  await page.locator('#home-alliance-quest-entry').tap();
  const board=page.locator('.alliance-dialog .invite-leaderboard');
  await board.getByRole('button',{name:'重新載入排行榜'}).tap();
  await board.locator('li').first().waitFor();
  assert.equal(await board.evaluate(el=>el.previousElementSibling.querySelector('h3').textContent),'我的合作戰績');
  const rows=board.locator('li');
  assert.equal(await rows.count(),3);
  assert.match(await board.locator('.invite-leaderboard-personal').innerText(),/我的成功邀約[\s\S]*3 人/);
  assert.match(await rows.first().innerText(),/合成會員 1[\s\S]*100 人/);
  await board.getByRole('button',{name:'展開排行榜'}).tap();
  assert.equal(await rows.count(),10);
  assert.ok(await board.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await board.getByRole('button',{name:'收合排行榜'}).tap();
  await page.getByRole('button',{name:'已邀會員'}).tap();
  assert.equal(await heading.count(),0);
  await page.getByRole('button',{name:'我的征途'}).tap();
  await heading.waitFor();
  assert.equal(await rows.count(),3);
  assert.equal(attempts,2);
  await page.locator('.alliance-dialog [data-close]').tap();
  await page.locator('#alliance-quest-entry').tap();
  await rows.first().waitFor();
  assert.equal(attempts,3);
});

test('homepage also displays the invite leaderboard without opening Alliance Quest', {skip:!playwright}, async t=>{
  const browser=await playwright.chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:320,height:568},isMobile:true,hasTouch:true});
  const markup=index.match(/<section id="home-invite-leaderboard"[\s\S]*?<\/section>/)[0];
  assert.ok(index.indexOf('id="home-ai-services"')<index.indexOf(markup));
  let reads=0;
  await page.route('https://fixture.test/',route=>route.fulfill({contentType:'text/html; charset=utf-8',
    body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>.hidden{display:none}</style>'+
    '<body class="home-page"><main id="page-home">'+homeServices+'<div style="height:1000px"></div>'+markup+'</main>'}));
  await serveMusicFiles(page);
  await page.route('**/v1/alliance-quest/invite-leaderboard',route=>{
    assert.equal(route.request().headers().authorization,'Bearer home-token');
    reads++;
    const items=reads===1?Array.from({length:4},(_,i)=>({rank:i+1,name:'首頁會員 '+(i+1),invites:10-i})):[];
    return route.fulfill({json:{myInviteCount:15,items}});
  });
  await page.goto('https://fixture.test/');
  await page.evaluate(()=>{
    window.liff={isLoggedIn:()=>true,getAccessToken:()=> 'home-token'};
    window.Config={WORKER_URL:location.origin};
  });
  await page.addStyleTag({content:read('css/alliance-quest.css')});
  await page.addScriptTag({url:'/js/modules/home-discovery-20261110.js'});
  assert.equal(reads,0);
  assert.equal(await page.locator('.alliance-dialog').count(),0);
  const board=page.locator('#home-invite-leaderboard');
  await board.scrollIntoViewIfNeeded();
  await board.locator('li').first().waitFor();
  assert.equal(reads,1);
  assert.equal(await board.locator('li').count(),3);
  await board.getByRole('button',{name:'展開排行榜'}).tap();
  assert.equal(await board.locator('li').count(),4);
  const home=page.locator('#page-home');
  await home.evaluate(el=>el.classList.add('hidden'));
  assert.equal(await board.locator('li').count(),0);
  await home.evaluate(el=>el.classList.remove('hidden'));
  await board.scrollIntoViewIfNeeded();
  await board.getByText('目前沒有符合公開條件的排名。').waitFor();
  assert.match(await board.locator('.invite-leaderboard-personal').innerText(),/我的成功邀約[\s\S]*15 人/);
});

async function serveMusicFiles(page) {
  await page.route('https://fixture.test/js/modules/**', route => {
    const path = new URL(route.request().url()).pathname.slice(1);
    return route.fulfill({contentType:'text/javascript',body:read(path)});
  });
  await page.route(/^https:\/\/fixture\.test\/assets\/alliance-(?:(?:market-(?:city-gates-v2|shop-ambience-v1)|home-(?:shu-path|luoyang-lanterns|river-evening)-v1)\.mp3|quest-three-kingdoms-v1\.webp)$/,route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      contentType:path.endsWith('.webp')?'image/webp':'audio/mpeg',
      body:readFileSync(new URL('..'+path,import.meta.url))
    });
  });
}

test('the three-city trade mission visits two distinct rendered shops and returns to the original map', {skip:!playwright}, async t => {
  const browser = await playwright.chromium.launch({headless:true,channel:'chrome'});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:320,height:640},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  const shops = [1,2].map(n=>({id:'00000000-0000-4000-8000-00000000000'+n,name:'商路測試店 '+n,
    status:'active',category:'食',merchant_enabled:0}));
  const merchantReads = new Map();
  let failFirstLoad = true;
  await page.route('https://fixture.test/',route=>route.fulfill({contentType:'text/html; charset=utf-8',
    body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>.hidden{display:none}</style>'+
      '<main id="page-admin-settings">'+entry+'</main><main id="page-business-richman" class="hidden"></main><main id="page-store-shop" class="hidden"></main>'}));
  await serveMusicFiles(page);
  await page.route('https://fixture.test/css/**',route=>route.fulfill({contentType:'text/css',
    body:read(new URL(route.request().url()).pathname.slice(1))}));
  await page.route('**/v1/alliance-quest',route=>route.fulfill({json:{
    self:{name:'商路測試會員',referrals:0,fullReferrals:0,creditedDeals:0},items:[],nextPage:null
  }}));
  await page.route('**/v1/alliance-quest/*',route=>route.fulfill({json:{followers:10,items:[]}}));
  await page.route('**/v1/store-shop?**',route=>{
    const request=route.request(),params=new URL(request.url()).searchParams;
    assert.equal(request.method(),'GET');
    assert.equal(request.headers().authorization,undefined);
    if(params.has('seed'))return route.fulfill({json:{success:true,shops}});
    const shop=shops.find(s=>s.id===params.get('shop'));
    const calls=(merchantReads.get(shop.id)||0)+1;
    merchantReads.set(shop.id,calls);
    if(calls===2 && failFirstLoad){
      failFirstLoad=false;
      return route.fulfill({status:503,json:{error:'暫時讀取失敗'}});
    }
    return route.fulfill({json:{success:true,shop,products:[]}});
  });
  await page.goto('https://fixture.test/');
  await page.evaluate(()=>{
    window.currentPage='admin-settings';
    window.currentUserProfile={userId:'U'+'a'.repeat(32)};
    window.liff={isLoggedIn:()=>true,getAccessToken:()=>window.currentUserProfile.userId};
    window.Config={WORKER_URL:location.origin};
    window.goPage=page=>{
      window.currentPage=page;
      for(const panel of document.querySelectorAll('main[id^=page-]'))panel.classList.toggle('hidden',panel.id!=='page-'+page);
    };
    crypto.getRandomValues=array=>array.fill(0);
  });
  await page.addStyleTag({url:'/css/alliance-quest.css'});
  for(const file of ['business-richman.js','store-richman.js','store-shop-entry.js'])await page.addScriptTag({url:'/js/modules/'+file});
  await page.addScriptTag({type:'module',url:'/js/modules/alliance-quest.js'});
  const opener=page.locator('#alliance-quest-entry');
  const map=page.getByRole('dialog',{name:'商盟征途'});
  const cities=map.locator('button[data-trade-city]');
  const board=map.locator('.alliance-board-trade summary');
  const wei=map.locator('[data-board-trade-city=wei]');
  const shu=map.locator('[data-board-trade-city=shu]');
  const progress=page.locator('#business-richman-trade-progress');
  const roll=page.getByRole('button',{name:'擲骰前進'});
  await opener.tap();
  await board.waitFor();
  assert.ok(await cities.evaluateAll(marks=>marks.every(mark=>{
    const bounds=mark.getBoundingClientRect();
    return bounds.height>=44 && bounds.left>=0 && bounds.right<=innerWidth;
  })));
  await board.tap();
  await wei.tap();
  await page.getByRole('heading',{name:'魏・洛陽商路'}).waitFor();
  assert.match(await progress.innerText(),/0／2/);
  await roll.tap();
  await page.getByText('暫時讀取失敗',{exact:true}).waitFor();
  await page.getByRole('button',{name:'← 返回棋盤',exact:true}).tap();
  assert.match(await progress.innerText(),/0／2/);
  await roll.tap();
  const finishFirst = page.getByRole('button',{name:'完成走訪・返回棋盤'});
  await finishFirst.waitFor({timeout:20000});
  const visitedOnce=await page.locator('.shop-store-intro h2').innerText();
  await finishFirst.tap();
  assert.match(await progress.innerText(),/1／2/);
  await page.getByRole('button',{name:/商盟地圖/}).tap();
  await wei.waitFor();
  assert.match(await wei.innerText(),/1\/2/);
  assert.match(await shu.innerText(),/0\/2/);
  await wei.tap();
  await roll.tap();
  const finishSecond = page.getByRole('button',{name:'點亮魏旗並回商盟地圖'});
  await finishSecond.waitFor({timeout:20000});
  const visitedTwice=await page.locator('.shop-store-intro h2').innerText();
  assert.notEqual(visitedOnce,visitedTwice);
  await finishSecond.tap();
  await map.getByText('棋盤商路已點亮魏旗',{exact:true}).waitFor();
  assert.equal(await wei.getAttribute('class').then(value=>value.includes('is-lit')),true);
  assert.deepEqual(new Set(await page.evaluate(()=>JSON.parse(localStorage.getItem(
    'alliance-trade-route:v1:'+window.currentUserProfile.userId+':wei'
  )))),new Set(shops.map(shop=>shop.id)));
  assert.match(await shu.innerText(),/0\/2/);
  assert.equal(await page.evaluate(()=>[window.currentPage,document.activeElement.dataset.boardTradeCity]).then(value=>value.join(',')),'admin-settings,wei');
  await map.getByRole('button',{name:'返回',exact:true}).tap();
  await opener.tap();
  await board.tap();
  assert.match(await wei.getAttribute('aria-label'),/已點亮魏旗/);
  await map.getByRole('button',{name:'返回',exact:true}).tap();
  await page.evaluate(()=>{window.currentUserProfile.userId='U'+'b'.repeat(32);});
  await opener.tap();
  await board.tap();
  assert.match(await wei.innerText(),/0\/2/);
});

test('carriage allows free visits, revisits and new shops without ending the route', {skip:!playwright}, async t => {
  const browser = await playwright.chromium.launch({headless:true,channel:'chrome'});
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:320,height:640},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  const shops = Array.from({length:13},(_,n)=>({
    id:'00000000-0000-4000-8000-'+String(n+1).padStart(12,'0'),name:'馬車測試店 '+(n+1),status:'active'
  }));
  const visited = [];
  const notices = [];
  const productId = '11111111-1111-4111-8111-111111111111';
  const product = {id:productId,title:'店家商品',price_cents:5000,description:'商品詳細介紹',purchase_mode:'online'};
  let wrongProductShop = true;
  let failFirst = true;
  let catalogueSize = shops.length;
  const sharedVisits = new Map();
  const syncRoute = route=>{
    const request = route.request(), owner = request.headers().authorization.slice('Bearer '.length);
    const records = sharedVisits.get(owner) || new Map();
    if (request.method()==='POST') {
      for (const visit of request.postDataJSON().visits) records.set(visit.join(':'),visit);
      sharedVisits.set(owner,records);
    }
    return route.fulfill({json:{uid:owner,visits:[...records.values()]}});
  };
  await page.route('https://fixture.test/',route=>route.fulfill({contentType:'text/html; charset=utf-8',
    body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'+entry}));
  await serveMusicFiles(page);
  await page.route('https://fixture.test/assets/alliance-carriage-*.webp',route=>route.fulfill({
    contentType:'image/webp',body:readFileSync(new URL('..'+new URL(route.request().url()).pathname,import.meta.url))
  }));
  await page.route('https://fixture.test/css/**',route=>route.fulfill({contentType:'text/css',
    body:read(new URL(route.request().url()).pathname.slice(1))}));
  await page.route('**/v1/alliance-quest',route=>route.fulfill({json:{self:{
    name:'馬車測試會員',referrals:0,fullReferrals:0,creditedDeals:0},
    items:[{name:'邀約夥伴',referrals:0,fullReferrals:0,creditedDeals:0}],nextPage:null}}));
  await page.route('**/v1/alliance-quest/*',route=>route.fulfill({json:{followers:10,items:[]}}));
  await page.route('**/v1/alliance-quest/carriage-visits',syncRoute);
  await page.route('**/v1/alliance-quest/store-interest?**',route=>{
    const request=route.request();
    assert.equal(request.method(),'POST');
    assert.equal(request.headers().authorization,'Bearer U'+'a'.repeat(32));
    assert.equal(request.postData(),null);
    notices.push(new URL(request.url()).searchParams.get('shop'));
    if (notices.length===1) return route.fulfill({status:503,json:{error:'通知暫時無法確認，請稍後重試。'}});
    return route.fulfill({json:{success:true}});
  });
  await page.route('**/v1/store-shop?**',route=>{
    const request=route.request(),params=new URL(request.url()).searchParams;
    assert.equal(request.method(),'GET');
    assert.equal(request.headers().authorization,undefined);
    if (params.has('seed')) {
      const ordered=params.get('seed')==='0000000800000009' ? [shops.at(-1),...shops.slice(0,-1)] : shops;
      return route.fulfill({json:{success:true,shops:ordered.slice(0,catalogueSize)}});
    }
    const shop=shops.find(item=>item.id===params.get('shop'));
    if (failFirst) { failFirst=false; return route.fulfill({status:503,json:{}}); }
    visited.push(shop.id);
    const cardFields = shop===shops[2] ? {listing_only:1,phone:'(02) 2345-6789',line_url:'https://lin.ee/example',
      website_url:'javascript:alert(1)',address:'測試店地址'} : {};
    return route.fulfill({json:{success:true,shop:{...shop,description:'店面簡介',...cardFields},products:shop===shops[2]?[]:[product],
      product_next:shop===shops[0]?'more-products':null}});
  });
  await page.route('**/v1/store-shop/products?**',route=>{
    const request = route.request();
    assert.equal(request.method(),'GET');
    assert.equal(request.headers().authorization,undefined);
    assert.equal(new URL(request.url()).searchParams.get('id'),productId);
    const shop = wrongProductShop ? shops[1] : shops[0];
    wrongProductShop = false;
    return route.fulfill({json:{success:true,products:[{...product,shop}]}});
  });
  await page.goto('https://fixture.test/');
  await page.evaluate(shopIds=>{
    delete AbortSignal.any;
    delete AbortSignal.timeout;
    window.currentUserProfile={userId:'U'+'a'.repeat(32)};
    window.liff={isLoggedIn:()=>true,getAccessToken:()=>window.currentUserProfile.userId};
    window.Config={WORKER_URL:location.origin};
    crypto.getRandomValues=array=>{array.set([2,3]);return array;};
    window.openStoreRichman=()=>{throw Error('The carriage flow may not call the original game');};
    localStorage.setItem('alliance-carriage:v1:'+window.currentUserProfile.userId+':wu',JSON.stringify({visits:[shopIds[0]]}));
    localStorage.setItem('alliance-carriage:v1:U'+'b'.repeat(32)+':shu',JSON.stringify({visits:[shopIds[3]]}));
  },shops.map(shop=>shop.id));
  await page.addStyleTag({url:'/css/alliance-quest.css'});
  await page.addStyleTag({url:'/css/alliance-carriage-route.css'});
  await page.addScriptTag({url:'/js/modules/business-richman.js'});
  await page.addScriptTag({url:'/js/modules/store-shop-entry.js'});
  await page.addScriptTag({type:'module',url:'/js/modules/alliance-quest.js'});
  await page.locator('#alliance-quest-entry').tap();
  const alliance=page.getByRole('dialog',{name:'商盟征途'});
  const original=alliance.locator('[data-board-trade-city=shu]');
  const launch=alliance.locator('[data-trade-city=shu]');
  await launch.waitFor();
  assert.deepEqual(await alliance.locator('.alliance-city-mark small').allTextContents(),Array(3).fill('自由參訪'));
  const counter=alliance.locator('[data-carriage-visited-stores]');
  assert.equal(await counter.textContent(),'1');
  assert.equal(await counter.evaluate(el=>el.previousElementSibling.textContent),'已拜訪店家');
  await alliance.getByRole('button',{name:'邀約夥伴'}).tap();
  await alliance.getByRole('heading',{name:'邀約夥伴'}).waitFor();
  assert.equal(await counter.count(),0);
  await alliance.getByRole('button',{name:'我的征途'}).tap();
  await launch.tap();
  const scene=page.getByRole('dialog',{name:'馬車商路',exact:true});
  await scene.getByRole('heading',{name:'蜀・成都馬車商路',exact:true}).waitFor();
  const dice=scene.getByRole('button',{name:'擲骰前進'});
  const marker=scene.getByRole('img',{name:'馬車所在位置'});
  const enter=scene.getByRole('button',{name:'進入店家',exact:true});
  const arrival=scene.locator('.carriage-arrival');
  await scene.getByText('本局有 12 家沿途店家。',{exact:true}).waitFor();
  assert.equal(await scene.locator('.carriage-dot.is-shop').count(),12);
  const cubes = scene.locator('.carriage-controls .br-dice');
  assert.equal(await cubes.count(),2);
  assert.equal(await cubes.locator('.br-dice-face').count(),12);
  assert.equal(await cubes.first().evaluate(el=>getComputedStyle(el).transformStyle),'preserve-3d');
  assert.equal(await cubes.first().locator('.br-face-5 .br-dot').count(),5);
  assert.match(await cubes.first().locator('.br-face-5').evaluate(el=>getComputedStyle(el).backgroundImage),/linear-gradient/);
  assert.equal(await dice.evaluate(el=>Boolean(el.closest('.carriage-board'))),true);
  assert.equal(await arrival.isVisible(),false);
  assert.equal(await marker.getAttribute('data-heading'),'right');
  assert.doesNotMatch(await scene.textContent(),/馬車測試店/);
  await marker.locator('.carriage-wagon').evaluate(img=>img.decode());
  const start=await marker.evaluate(img=>img.style.top);
  await dice.tap();
  assert.equal(await scene.getByRole('img',{name:'3 加 4 點'}).isVisible(),true);
  assert.equal(await scene.locator('.br-dice-total').textContent(),'3 + 4 = 7 點');
  assert.equal(await scene.locator('.br-dice.rolling').count(),0);
  assert.notEqual(await marker.evaluate(el=>el.style.top),start);
  assert.equal(await marker.locator('.carriage-horse').evaluate(el=>el.style.backgroundPositionX),'0%');
  assert.equal(await marker.evaluate(el=>el.style.getPropertyValue('--carriage-wheel-angle')),'');
  await arrival.getByText('馬車測試店 1',{exact:true}).waitFor();
  assert.equal(await marker.getAttribute('data-heading'),'up');
  assert.match(await marker.locator('.carriage-horse').evaluate(el=>getComputedStyle(el).backgroundImage),/horse-axial-v1/);
  await enter.tap();
  await page.getByText('商城暫時無法讀取。',{exact:true}).waitFor();
  const interest=page.getByRole('button',{name:'我有興趣',exact:true});
  assert.equal(await interest.isEnabled(),false);
  assert.equal(await page.getByRole('button',{name:'完成走訪',exact:true}).isEnabled(),false);
  await page.getByRole('button',{name:'‹ 返回商路',exact:true}).tap();
  await scene.getByText('已走訪 0 家店',{exact:true}).waitFor();
  await enter.tap();
  const viewProduct = page.getByRole('button',{name:/店家商品.*查看商品/});
  assert.equal(await page.getByRole('button',{name:'查看電子名片',exact:true}).count(),0);
  const productPopup = page.getByRole('dialog',{name:'商品詳情',exact:true});
  const closeProduct = productPopup.getByRole('button',{name:'‹ 返回店面',exact:true});
  await viewProduct.tap();
  await productPopup.getByText('商品目前無法查看，請返回重新選擇。',{exact:true}).waitFor();
  await closeProduct.tap();
  await viewProduct.tap();
  await productPopup.getByRole('heading',{name:'店家商品',exact:true}).waitFor();
  await productPopup.getByText('商品詳細介紹',{exact:true}).waitFor();
  assert.equal(await productPopup.getByRole('button',{name:'購買本商品',exact:true}).isVisible(),true);
  await closeProduct.tap();
  assert.equal(await viewProduct.evaluate(el=>document.activeElement===el),true);
  assert.equal(await page.getByRole('button',{name:'查看全部商品',exact:true}).isVisible(),true);
  const finish=page.locator('.carriage-store footer').getByRole('button',{name:'完成走訪',exact:true});
  assert.equal((await finish.boundingBox()).y,(await interest.boundingBox()).y);
  await interest.tap();
  await page.getByText('通知暫時無法確認，請稍後重試。',{exact:true}).waitFor();
  await interest.tap();
  await page.getByText('已透過 LINE 送出興趣通知。',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'已送出通知',exact:true}).isEnabled(),false);
  assert.deepEqual(notices,[shops[0].id,shops[0].id]);
  await page.getByRole('button',{name:'‹ 返回商路',exact:true}).tap();
  await scene.getByText('已走訪 0 家店',{exact:true}).waitFor();
  await enter.tap();
  await page.getByRole('button',{name:'已送出通知',exact:true}).waitFor();
  await finish.tap();
  await scene.getByText('已走訪 1 家店',{exact:true}).waitFor();
  await scene.getByRole('button',{name:'‹ 商盟地圖',exact:true}).tap();
  await counter.filter({hasText:/^1$/}).waitFor();
  await launch.tap();
  await scene.getByText('已走訪 1 家店',{exact:true}).waitFor();
  await dice.tap();
  await arrival.getByText('馬車測試店 2',{exact:true}).waitFor();
  await enter.tap();
  await page.getByText('店家商品',{exact:false}).waitFor();
  assert.equal(await finish.getAttribute('aria-describedby'),'carriage-visit-hint');
  await page.getByText('完成走訪後可繼續擲骰。',{exact:true}).waitFor();
  await finish.tap();
  await scene.getByText('已走訪 2 家店',{exact:true}).waitFor();
  await scene.getByRole('button',{name:'‹ 商盟地圖',exact:true}).tap();
  await counter.filter({hasText:/^2$/}).waitFor();
  assert.match(await launch.getAttribute('aria-label'),/自由參訪/);
  assert.match(await original.textContent(),/0\/2/);
  assert.deepEqual(visited,[shops[0].id,shops[0].id,shops[1].id]);
  assert.equal(await page.evaluate(()=>Object.keys(localStorage).some(key=>key.startsWith('alliance-trade-route:'))),false);
  await launch.tap();
  await scene.getByText('已走訪 2 家店',{exact:true}).waitFor();
  await arrival.getByText('馬車測試店 2',{exact:true}).waitFor();
  await enter.tap();
  await page.getByText('店家商品',{exact:false}).waitFor();
  await finish.tap();
  await scene.getByText('已走訪 2 家店',{exact:true}).waitFor();
  await dice.tap();
  await arrival.getByText('馬車測試店 3',{exact:true}).waitFor();
  await enter.tap();
  await page.getByText('這家店目前沒有上架商品。',{exact:true}).waitFor();
  const cardEntry = page.getByRole('button',{name:'查看電子名片',exact:true});
  const cardPopup = page.getByRole('dialog',{name:'店家電子名片',exact:true});
  await cardEntry.tap();
  await cardPopup.getByRole('heading',{name:'馬車測試店 3',exact:true}).waitFor();
  await cardPopup.getByText('店面簡介',{exact:true}).waitFor();
  assert.equal(await cardPopup.getByRole('link',{name:'聯絡 LINE'}).getAttribute('href'),'https://lin.ee/example');
  assert.equal(await cardPopup.getByRole('link',{name:'撥打電話'}).getAttribute('href'),'tel:0223456789');
  assert.equal(await cardPopup.getByRole('link',{name:'店家網站'}).count(),0);
  assert.equal(new URL(await cardPopup.getByRole('link',{name:'查看地圖'}).getAttribute('href')).searchParams.get('query'),'測試店地址');
  await cardPopup.getByRole('button',{name:'關閉電子名片'}).tap();
  await cardPopup.waitFor({state:'hidden'});
  assert.equal(await cardEntry.evaluate(el=>document.activeElement===el),true);
  assert.deepEqual(visited,[shops[0].id,shops[0].id,shops[1].id,shops[1].id,shops[2].id]);
  await finish.tap();
  await scene.getByText('已走訪 3 家店',{exact:true}).waitFor();
  await page.evaluate(()=>{
    crypto.getRandomValues=array=>{
      array.set([8,9]);
      crypto.getRandomValues=next=>{next.set([2,3]);return next;};
      return array;
    };
  });
  await scene.getByRole('button',{name:'換一批店家',exact:true}).tap();
  await scene.getByText('本局有 12 家沿途店家。',{exact:true}).waitFor();
  assert.equal(await arrival.isVisible(),false);
  assert.equal(await page.evaluate(()=>{
    const saved=JSON.parse(localStorage.getItem('alliance-carriage:v1:'+window.currentUserProfile.userId+':shu'));
    return saved.seed;
  }),'0000000800000009');
  await scene.getByRole('button',{name:'‹ 商盟地圖',exact:true}).tap();
  await counter.filter({hasText:/^3$/}).waitFor();
  await launch.tap();
  await scene.getByText('已走訪 3 家店',{exact:true}).waitFor();
  catalogueSize = 0;
  await scene.getByRole('button',{name:'吳・建業',exact:true}).tap();
  await scene.getByText('目前沒有公開店家。',{exact:true}).waitFor();
  assert.equal(await dice.isEnabled(),false);
  catalogueSize = 1;
  await scene.getByRole('button',{name:'重新載入店家',exact:true}).tap();
  await scene.getByText('本局有 1 家沿途店家。',{exact:true}).waitFor();
  await dice.tap();
  await arrival.getByText('馬車測試店 1',{exact:true}).waitFor();
  await enter.tap();
  await page.getByText('店家商品',{exact:false}).waitFor();
  await finish.tap();
  await scene.getByText('已走訪 1 家店',{exact:true}).waitFor();
  catalogueSize = shops.length;
  await scene.getByRole('button',{name:'魏・洛陽',exact:true}).tap();
  await scene.getByText('已走訪 0 家店',{exact:true}).waitFor();

  await page.emulateMedia({reducedMotion:'no-preference'});
  const weiKey='alliance-carriage:v1:U'+'a'.repeat(32)+':wei';
  await page.evaluate(key=>{
    const saved=JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key,JSON.stringify({...saved,step:28}));
  },weiKey);
  await scene.getByRole('button',{name:'吳・建業',exact:true}).tap();
  await scene.getByRole('button',{name:'魏・洛陽',exact:true}).tap();
  await marker.evaluate(el=>{
    window.rideFrames=[];
    const horse=el.querySelector('.carriage-horse');
    const track=new MutationObserver(()=>window.rideFrames.push([
      el.style.left,el.style.top,horse.style.backgroundPositionX,el.style.getPropertyValue('--carriage-wheel-angle')
    ]));
    track.observe(el,{subtree:true,attributes:true,attributeFilter:['style']});
  });
  const beforeRoll = await marker.evaluate(el=>[el.style.left,el.style.top]);
  const rollStartedAt = Date.now();
  await dice.tap();
  await scene.getByText('擲骰中…',{exact:true}).waitFor();
  assert.deepEqual(await marker.evaluate(el=>[el.style.left,el.style.top]),beforeRoll);
  assert.equal(await dice.isEnabled(),false);
  assert.equal(await scene.locator('.br-dice.rolling').count(),2);
  assert.equal(await cubes.first().evaluate(el=>getComputedStyle(el).animationName),'brDiceRoll');
  await scene.getByText('3 + 4 = 7 點',{exact:true}).waitFor();
  assert.deepEqual(await cubes.evaluateAll(dice=>dice.map(el=>el.style.transform)),[
    'rotateX(0deg) rotateY(-90deg)','rotateX(0deg) rotateY(90deg)'
  ]);
  await scene.getByText('馬車前進 7 步',{exact:true}).waitFor();
  assert.ok(Date.now()-rollStartedAt>=1050,'the carriage waits for the original dice to finish rolling');
  const rideStartedAt = Date.now();
  assert.equal(await arrival.isVisible(),false);
  assert.doesNotMatch(await scene.textContent(),/馬車測試店/);
  await enter.waitFor();
  assert.ok(Date.now()-rideStartedAt>=1350,'the seven-step carriage ride allows time to see the motion');
  const frames=await page.evaluate(()=>window.rideFrames);
  assert.ok(new Set(frames.map(([x,y])=>x+','+y)).size>15,'the cart moves continuously between route points');
  assert.deepEqual(new Set(frames.map(frame=>frame[2]).filter(cel=>cel!=='0%')),new Set(['25%','50%','75%','100%']));
  assert.ok(new Set(frames.map(frame=>frame[3]).filter(Boolean)).size>15,'the wheels turn as the cart travels');
  assert.equal(frames.at(-1)[2],'0%','the horse is standing once the cart stops');
  assert.equal(frames.at(-1)[3],frames.at(-2)[3],'the wheel angle stays fixed at the stop');
  const park=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),weiKey);
  assert.equal(park.step,4,'the ride wraps across the start of the circuit');
  assert.equal(park.stopId,shops[5].id);

  await dice.tap();
  await scene.getByText('馬車前進 7 步',{exact:true}).waitFor();
  assert.equal(await arrival.isVisible(),false);
  await scene.getByRole('button',{name:'‹ 商盟地圖',exact:true}).tap();
  await alliance.locator('[data-trade-city=wei]').tap();
  assert.equal(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).step,weiKey),4);
  await arrival.getByText('馬車測試店 6',{exact:true}).waitFor();
  assert.equal(await scene.locator('.carriage-dot.is-current').evaluate(el=>el.style.top),'70.3%');
  assert.equal(await marker.getAttribute('data-heading'),'right');

  await page.evaluate(()=>{
    const key='alliance-carriage:v1:'+window.currentUserProfile.userId+':wu';
    const saved=JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key,JSON.stringify({...saved,step:25}));
  });
  await scene.getByRole('button',{name:'吳・建業',exact:true}).tap();
  assert.equal(await marker.getAttribute('data-heading'),'down');
  assert.equal(await marker.locator('.carriage-horse').evaluate(el=>getComputedStyle(el).backgroundPositionY),'100%');
  assert.equal(await marker.locator('.carriage-wagon-axial').evaluate(el=>getComputedStyle(el).visibility),'visible');
  assert.ok(Math.abs(await marker.evaluate(el=>parseFloat(el.style.getPropertyValue('--carriage-turn'))))<6,
    'the south-facing carriage stays aligned on the straight left lane');
  const wuKey='alliance-carriage:v1:U'+'a'.repeat(32)+':wu';
  await dice.tap();
  await scene.getByText('擲骰中…',{exact:true}).waitFor();
  await scene.getByRole('button',{name:'‹ 商盟地圖',exact:true}).tap();
  await alliance.locator('[data-trade-city=wu]').tap();
  await scene.getByText('本局有 12 家沿途店家。',{exact:true}).waitFor();
  assert.equal(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).step,wuKey),25);

  const second = await browser.newPage({viewport:{width:1280,height:850},reducedMotion:'reduce'});
  await second.route('https://fixture.test/',route=>route.fulfill({contentType:'text/html; charset=utf-8',
    body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'+entry}));
  await serveMusicFiles(second);
  await second.route('**/v1/alliance-quest',route=>route.fulfill({json:{self:{
    name:'同一會員在電腦登入',referrals:0,fullReferrals:0,creditedDeals:0},items:[],nextPage:null}}));
  await second.route('**/v1/alliance-quest/carriage-visits',syncRoute);
  await second.goto('https://fixture.test/');
  await second.evaluate(()=>{
    window.currentUserProfile={userId:'U'+'a'.repeat(32)};
    window.liff={isLoggedIn:()=>true,getAccessToken:()=>window.currentUserProfile.userId};
    window.Config={WORKER_URL:location.origin};
  });
  assert.equal(await second.evaluate(()=>Object.keys(localStorage).length),0);
  await second.addScriptTag({type:'module',url:'/js/modules/alliance-quest.js'});
  await second.locator('#alliance-quest-entry').click();
  await second.locator('[data-carriage-visited-stores]').filter({hasText:/^3$/}).waitFor();
  assert.deepEqual(await second.evaluate(()=>{
    const city = id=>JSON.parse(localStorage.getItem('alliance-carriage:v1:'+window.currentUserProfile.userId+':'+id)).visits.length;
    return [city('shu'),city('wu')];
  }),[3,1]);
});

test('phone waterfall switches members and chapters, returns focus, and discards other-account data', {skip:!playwright}, async t => {
  const browser = await playwright.chromium.launch({headless:true,channel:'chrome'});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:320,height:568},hasTouch:true,isMobile:true,reducedMotion:'no-preference'});
  const basePerson = { industry:'餐飲',joinedAt:'2026-12-01',full:false,referrals:0,fullReferrals:0,creditedDeals:0 };
  const payload = {
    self:{...basePerson,name:'我的測試帳號',memberNumber:'20261202001',full:true,shop:'我的示例店',referrals:3,fullReferrals:2,creditedDeals:1},
    items:[{...basePerson,name:'若琳',shop:'青禾茶坊',full:true,referrals:12,fullReferrals:4,creditedDeals:3,publicCardId:'card-1',
      avatarUrl:'https://profile.line-scdn.net/avatar'}, {...basePerson,name:'志明',joinedAt:''}, {...basePerson,name:'家豪',full:true}],
    nextPage:1
  };
  await page.route('https://fixture.test/**', route => route.fulfill({
    contentType:'text/html; charset=utf-8',
    body:`<!doctype html><html lang="zh-Hant"><meta name="viewport" content="width=device-width,initial-scale=1"><style>.hidden{display:none}</style>${entry}${homeServices}
      ${exchangeHeader}<div id="exchange-zone-chat"></div><div id="exchange-zone-feed"></div></aside></div></html>`
  }));
  await page.route('https://profile.line-scdn.net/avatar', route => route.abort());
  await serveMusicFiles(page);
  await page.goto('https://fixture.test/');
  await page.addStyleTag({content:read('css/alliance-quest.css')});
  await page.addStyleTag({content:read('css/alliance-market.css')});
  await page.evaluate(data => {
    window.token = 'token-1';
    window.Config = {WORKER_URL:'https://worker.fixture.test/'};
    window.liff = {isLoggedIn:() => Boolean(window.token),getAccessToken:() => window.token};
    window.currentUserProfile = {userId:'synthetic-member'};
    window.fetchAPI = async () => ({access:{allowed:true,mode:'open'}});
    window.openExchangeMemberChat = async tab => { window.openedExchangeTab = tab; };
    window.readAdvisorMemberEvents = async () => [{
      id:'member-test',title:'台北 AI 創業茶會',category:'交流聯誼',status:'active',location:'台北市大安區',startsAt:'2099-12-08T03:00:00Z'
    }];
    window.readAdvisorPublicActivities = async () => [{
      id:'public-test',title:'AI 創業交流展',category:'活動',location:'新北市板橋區',startsAt:'2099-12-10T11:00'
    }];
    window.openMemberEvents = (view,id,options) => { window.advisorActivity = {view,id,parent:options.parent.getAttribute('aria-label')}; };
    window.fetch = async (url, options) => {
      if (window.token !== options.headers.Authorization.slice(7)) throw Error('Wrong account');
      if (url.pathname === '/v1/alliance-quest/line-audience') {
        return Response.json({followers:2368,date:'2026-12-04'});
      }
      if (url.pathname === '/v1/alliance-quest/events/web') {
        window.advisorSearch = JSON.parse(options.body);
        return Response.json({events:[{title:'誠遠商務中心人脈交流餐會',date:'2026-12-17',time:'18:30–21:30',
          url:'https://www.accupass.com/event/2611230514031623957339',location:'臺北市'}]});
      }
      if (url.pathname === '/v1/alliance-quest/invite-leaderboard') return Response.json({items:[]});
      if (url.pathname === '/v1/partner-applications/organization') {
        window.organizationPath = url.pathname+url.search;
        return Response.json({success:true,organization:{root:{name:data.self.name,number:data.self.memberNumber,children:[{name:'正式推薦人選',credited:true,children:[]}],hasChildren:true}}});
      }
      if (window.emptyInvites) return Response.json({...data,self:{...data.self,full:false,shop:'',referrals:0,fullReferrals:0,creditedDeals:0},items:[],nextPage:null});
      return Response.json(url.searchParams.has('page') ? {items:[{...data.items[1],name:'新夥伴'}],nextPage:null} : data);
    };
  },payload);
  await page.addScriptTag({content:read('js/modules/contract-organization.js')});
  await page.addScriptTag({content:read('js/modules/exchange-zone-core.js')});
  await page.addScriptTag({type:'module',url:'/js/modules/alliance-quest.js'});
  await page.addScriptTag({type:'module',url:'/js/modules/alliance-market.js'});
  const opener = page.locator('#alliance-quest-entry');
  await opener.tap();
  await page.getByRole('heading',{name:'我的測試帳號'}).waitFor();
  const mine = page.getByRole('button',{name:'我的征途'});
  assert.equal(await mine.getAttribute('aria-pressed'),'true');
  await page.getByText('2,368 人',{exact:true}).waitFor();
  await page.getByText('商盟總人口數',{exact:true}).waitFor();
  await page.bringToFront();
  const construction = page.locator('.alliance-building-map');
  await construction.scrollIntoViewIfNeeded();
  assert.equal(await construction.evaluate(map=>getComputedStyle(map).pointerEvents),'none');
  await page.getByText('三國通商 · 點城池開啟馬車商路',{exact:true}).waitFor();
  await page.waitForFunction(() => {
    const map = document.querySelector('.alliance-building-map');
    return map?.getContext('2d').getImageData(0,0,map.width,map.height).data.some((value,index)=>index%4===3 && value>0);
  },null,{polling:150});
  await page.emulateMedia({reducedMotion:'reduce'});
  await construction.waitFor({state:'hidden'});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await construction.waitFor();
  assert.deepEqual(await page.locator('.alliance-city-mark > :first-child').allTextContents(),['魏・洛陽','蜀・成都','吳・建業']);
  const mapBottom = await construction.evaluate(el=>el.parentElement.getBoundingClientRect().bottom);
  const cities = await page.locator('.alliance-city-mark').evaluateAll(buttons=>buttons.map(button=>{
    const {left,top,height} = button.getBoundingClientRect();
    return [left,top,height];
  }));
  assert.equal(new Set(cities.map(([,top])=>top)).size,1);
  assert.ok(cities.every(([,top,height])=>top>=mapBottom && height>=44));
  assert.ok(cities[0][0]<cities[1][0] && cities[1][0]<cities[2][0]);
  assert.ok(await page.locator('.alliance-city').evaluate(map=>map.getBoundingClientRect().bottom < map.nextElementSibling.getBoundingClientRect().top));
  assert.match(await page.locator('.alliance-profile').innerText(),/20261202001/);
  await page.locator('.alliance-profile').getByText('加入日期 2026年12月1日',{exact:true}).waitFor();
  assert.deepEqual(await page.locator('.alliance-step-status').allTextContents(),['已完成','已完成','已完成']);
  assert.deepEqual(await page.locator('.alliance-metric dd').allTextContents(),['3','2','1','0']);
  const buttons = page.locator('.alliance-person-actions button');
  assert.deepEqual(await buttons.allTextContents(),['組織網','情報區','找軍師']);
  assert.ok(await buttons.evaluateAll(items => items.every(button => {
    const bounds = button.getBoundingClientRect();
    return bounds.top===items[0].getBoundingClientRect().top && bounds.height>=44 && button.scrollWidth<=button.clientWidth;
  })));
  const advisorButton = page.getByRole('button',{name:'找軍師',exact:true});
  const advisor = page.getByRole('dialog',{name:'諸葛神算'});
  await advisorButton.tap();
  await advisor.getByRole('heading',{name:'你的商盟現況'}).waitFor();
  assert.match(await advisor.locator('.market-kongming-spoken').textContent(),/^我的測試帳號，你好！/);
  assert.deepEqual(await advisor.locator('.alliance-metric dd').allTextContents(),['3','2','1']);
  assert.deepEqual(await advisor.locator('.market-advisor-advice li strong').allTextContents(),[
    '跟進 1 位已加入、尚未開通的夥伴','挑一項「我的示例店」的主打商品','整理已奏效的成交做法'
  ]);
  const question = advisor.getByRole('textbox',{name:'想找什麼樣的交流活動？'});
  await question.fill('台北 AI 創業交流活動');
  await advisor.getByRole('button',{name:'找站內活動',exact:true}).tap();
  await advisor.getByText('台北 AI 創業茶會',{exact:true}).waitFor();
  assert.equal(await advisor.getByText('AI 創業交流展',{exact:true}).count(),0);
  await advisor.getByRole('button',{name:'查看活動',exact:true}).tap();
  assert.deepEqual(await page.evaluate(()=>window.advisorActivity),{view:'catalog',id:'member-test',parent:'諸葛神算'});
  assert.equal(await page.evaluate(()=>window.advisorSearch),undefined);
  await question.fill('北部人脈交流');
  await advisor.getByRole('button',{name:'搜尋網路活動',exact:true}).tap();
  const direct = advisor.getByRole('link',{name:'到 ACCUPASS 活動通搜尋'});
  assert.equal(new URL(await direct.getAttribute('href')).searchParams.get('q'),'北部人脈交流');
  await advisor.getByText('誠遠商務中心人脈交流餐會',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.advisorSearch),{query:'北部人脈交流'});
  assert.equal(await advisor.getByRole('link',{name:/活動原頁/}).getAttribute('href'),'https://www.accupass.com/event/2611230514031623957339');
  await advisor.getByRole('button',{name:/返回/}).tap();
  await advisor.waitFor({state:'detached'});
  assert.equal(await advisorButton.evaluate(button => document.activeElement===button),true);
  await page.getByRole('button',{name:'組織網'}).tap();
  const org = page.getByRole('dialog',{name:'我的組織圖'});
  await org.getByText('正式推薦人選').waitFor();
  assert.equal(await page.evaluate(()=>window.organizationPath),'/v1/partner-applications/organization?depth=3&view=referral');
  await org.getByRole('button',{name:'樹狀列式'}).tap();
  assert.ok((await org.locator('.org-outline').textContent()).endsWith('\n└─ 正式推薦人選'));
  await org.getByRole('button',{name:'圖形',exact:true}).tap();
  await org.getByText('正式推薦人選',{exact:true}).waitFor();
  await org.getByRole('button',{name:'關閉 ×'}).tap();
  await org.waitFor({state:'detached'});
  assert.equal(await mine.getAttribute('aria-pressed'),'true');
  await page.getByRole('button',{name:'若琳',exact:true}).tap();
  await page.getByText('青禾茶坊',{exact:true}).waitFor();
  await page.locator('.alliance-journey li').first().getByText('會員加入日 2026年12月1日',{exact:true}).waitFor();
  const card = page.locator('.alliance-profile').getByRole('link',{name:'查看會員名片',exact:true});
  assert.equal(new URL(await card.getAttribute('href')).searchParams.get('webCardId'),'card-1');
  assert.equal(await page.getByText('邀約紀錄',{exact:true}).count(),0);
  assert.deepEqual(await page.locator('.alliance-member-name').allTextContents(),['我的征途','若琳','家豪','志明']);
  assert.match(await page.locator('[aria-current=step]').innerText(),/拓商/);
  for (const button of [page.getByRole('button',{name:'返回',exact:true}),page.getByRole('button',{name:'志明',exact:true})]) {
    assert.equal(await button.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
  }
  for (const width of [320,390,1280]) {
    await page.setViewportSize({width,height:600});
    const layout = await page.locator('.alliance-layout').evaluate(el => ({
      ratio:el.firstElementChild.clientWidth/el.clientWidth,
      overflow:el.lastElementChild.scrollWidth-el.lastElementChild.clientWidth,
      header:el.previousElementSibling.getBoundingClientRect().top
    }));
    assert.ok(Math.abs(layout.ratio-.2)<.02);
    assert.ok(layout.overflow<=1);
    assert.ok(layout.header>=0);
  }
  await page.getByRole('button',{name:'志明',exact:true}).tap();
  assert.match(await page.locator('.alliance-profile').innerText(),/志明/);
  assert.match(await page.locator('[aria-current=step]').innerText(),/結識/);
  assert.equal(await page.locator('.alliance-join-date').count(),0);
  assert.equal(await page.getByRole('link',{name:'查看會員名片',exact:true}).count(),0);
  assert.equal(await page.locator('.alliance-person-actions').count(),0);
  await page.getByRole('button',{name:'更多',exact:true}).tap();
  await page.getByRole('button',{name:'新夥伴',exact:true}).waitFor();
  await page.getByRole('button',{name:'家豪',exact:true}).tap();
  assert.match(await page.locator('[aria-current=step]').innerText(),/會盟/);
  await mine.tap();
  assert.equal(await mine.getAttribute('aria-pressed'),'true');
  await page.getByRole('button',{name:'返回',exact:true}).tap();
  await page.locator('dialog').waitFor({state:'detached'});
  assert.equal(await page.evaluate(() => document.activeElement.id),'alliance-quest-entry');
  const homeOpener = page.locator('#home-ai-services').getByRole('button',{name:'商盟征途',exact:true});
  await homeOpener.tap();
  const homeDialog = page.getByRole('dialog',{name:'商盟征途'});
  await homeDialog.getByRole('heading',{name:'我的測試帳號'}).waitFor();
  await homeDialog.getByRole('button',{name:'返回',exact:true}).tap();
  await homeDialog.waitFor({state:'detached'});
  assert.equal(await page.evaluate(() => document.activeElement.id),'home-alliance-quest-entry');
  await opener.tap();
  await page.getByRole('button',{name:'志明',exact:true}).waitFor();
  await page.evaluate(() => { window.token = 'token-2'; });
  await page.getByRole('button',{name:'志明',exact:true}).tap();
  await page.locator('dialog').waitFor({state:'detached'});
  await page.evaluate(()=>{window.emptyInvites=true;});
  await opener.tap();
  await page.getByText('暫無邀約').waitFor();
  assert.deepEqual(await page.locator('.alliance-metric dd').allTextContents(),['0','0','0','0']);
  await advisorButton.tap();
  await advisor.getByText('發出第一批邀約',{exact:true}).waitFor();
  await advisor.getByText('整理一項代表性服務',{exact:true}).waitFor();
  await advisor.getByText('把洽談變成可追蹤的下一步',{exact:true}).waitFor();
  assert.equal(await advisor.getByText('我的示例店',{exact:false}).count(),0);
  await page.evaluate(() => {
    window.token = 'token-3';
    window.dispatchEvent(new Event('focus'));
  });
  await page.locator('.market-detail[aria-label="諸葛神算"]').waitFor({state:'detached'});
  await page.locator('.alliance-dialog').waitFor({state:'detached'});
  await opener.tap();
  await page.getByRole('button',{name:'情報區',exact:true}).tap();
  await page.locator('dialog').waitFor({state:'detached'});
  const exchange = page.locator('#page-exchange-zone');
  const back = exchange.getByRole('button',{name:/返回上頁/});
  await back.waitFor();
  assert.equal(await page.evaluate(()=>window.openedExchangeTab),'threads');
  await back.tap();
  await exchange.waitFor({state:'hidden'});
  await page.getByRole('heading',{name:'我的測試帳號'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'情報區',exact:true}).evaluate(button=>document.activeElement===button),true);
  await page.getByRole('button',{name:'情報區',exact:true}).tap();
  await exchange.locator('#exchange-zone-panel-close').tap();
  await exchange.waitFor({state:'hidden'});
  assert.equal(await page.locator('.alliance-dialog').count(),0);
});

test('phone starts shared music and shows the strategist portrait before the greeting', {skip:!playwright}, async t => {
  const browser = await playwright.chromium.launch({headless:true,channel:'chrome'});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:320,height:640},hasTouch:true,isMobile:true});
  await page.addInitScript(() => {
    window.audioInstances = [];
    const NativeAudio = window.Audio;
    window.Audio = function () {
      const audio = new NativeAudio();
      audioInstances.push(audio);
      return audio;
    };
  });
  await page.route('https://fixture.test/', route => route.fulfill({
    contentType:'text/html',
    body:'<!doctype html><html lang="zh-Hant"><meta name="viewport" content="width=device-width,initial-scale=1">'+entry+'</html>'
  }));
  await serveMusicFiles(page);
  let releasePortrait;
  const portraitReady = new Promise(resolve => { releasePortrait = resolve; });
  await page.route('https://fixture.test/assets/alliance-kongming-*-v2.webp', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes('portrait')) await portraitReady;
    return route.fulfill({contentType:'image/webp',body:readFileSync(new URL('..'+path,import.meta.url))});
  });
  await page.goto('https://fixture.test/');
  await page.addStyleTag({content:read('css/alliance-quest.css')});
  await page.addStyleTag({content:read('css/alliance-market.css')});
  await page.addScriptTag({type:'module',url:'/js/modules/alliance-quest.js'});
  await page.addScriptTag({type:'module',url:'/js/modules/alliance-market.js'});
  assert.equal(await page.evaluate(() => audioInstances.length),0);

  const opener = page.locator('#alliance-quest-entry');
  await opener.tap();
  const journey = page.getByRole('dialog',{name:'商盟征途'});
  await journey.getByRole('button',{name:'關閉配樂'}).waitFor();
  await page.waitForFunction(() => audioInstances[0].currentTime > 0 && !audioInstances[0].paused);
  assert.equal(await page.evaluate(() => audioInstances.length),1);
  assert.equal(await journey.locator('header').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  assert.match(await page.evaluate(()=>audioInstances[0].currentSrc),/alliance-(?:market-city-gates-v2|home-.+-v1)\.mp3$/);

  await journey.getByRole('button',{name:'商盟集市'}).tap();
  const market = page.getByRole('dialog',{name:'商盟集市'});
  await market.getByRole('button',{name:'關閉配樂'}).waitFor();
  await market.getByRole('button',{name:'諸葛神算',exact:true}).tap();
  const strategist = page.getByRole('dialog',{name:'諸葛神算'});
  const caption = strategist.locator('.market-kongming-caption');
  const speech = caption.locator('.market-kongming-speech');
  await caption.locator('strong').waitFor({state:'hidden'});
  assert.equal(await speech.locator('.market-kongming-typed').textContent(),'');
  await page.evaluate(() => {
    const portrait = document.querySelector('.market-kongming-portrait');
    const caption = document.querySelector('.market-kongming-caption');
    const check = () => {
      if (!portrait.complete || !portrait.naturalWidth) return requestAnimationFrame(check);
      window.portraitVisibleBeforeGreeting = getComputedStyle(caption).visibility === 'hidden';
    };
    requestAnimationFrame(check);
  });
  releasePortrait();
  await caption.locator('strong').waitFor();
  assert.equal(await page.evaluate(()=>window.portraitVisibleBeforeGreeting),true);
  await speech.locator('.market-kongming-typed').filter({hasText:/你好！/}).waitFor();
  const completedText = await speech.locator('.market-kongming-spoken').textContent();
  await speech.locator('.market-kongming-typed').filter({hasText:completedText}).waitFor();
  await strategist.getByRole('button',{name:'關閉配樂'}).tap();
  await page.waitForFunction(() => audioInstances[0].paused);
  await strategist.getByRole('button',{name:/返回/}).tap();
  await market.getByRole('button',{name:'播放配樂'}).waitFor();
  await market.getByRole('button',{name:/返回/}).tap();
  await journey.getByRole('button',{name:'播放配樂'}).waitFor();
  assert.equal(await page.evaluate(() => audioInstances.length),1);
  await journey.getByRole('button',{name:'返回',exact:true}).tap();
  await page.waitForFunction(() => !audioInstances[0].getAttribute('src'));
  await opener.tap();
  await journey.getByRole('button',{name:'播放配樂'}).waitFor();
  assert.equal(await page.evaluate(() => audioInstances[1].paused),true);
  await journey.getByRole('button',{name:'播放配樂'}).tap();
  await page.waitForFunction(() => audioInstances[1].currentTime > 0 && !audioInstances[1].paused);
  await journey.getByRole('button',{name:'返回',exact:true}).tap();
  await page.waitForFunction(() => audioInstances[1].paused && !audioInstances[1].getAttribute('src'));
});

test('the shop street plays its own recorded audio and honors mute, visibility and return', {skip:!playwright}, async t => {
  const browser = await playwright.chromium.launch({headless:true,channel:'chrome'});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:320,height:640},hasTouch:true,isMobile:true});
  await page.addInitScript(() => {
    window.audioInstances = [];
    const NativeAudio = window.Audio;
    window.Audio = function () {
      const audio = new NativeAudio();
      audioInstances.push(audio);
      return audio;
    };
  });
  await page.route('https://fixture.test/**', route => route.fulfill({
    contentType:'text/html',
    body:'<!doctype html><html lang="zh-Hant"><meta name="viewport" content="width=device-width,initial-scale=1">'+entry+'</html>'
  }));
  await serveMusicFiles(page);
  await page.goto('https://fixture.test/');
  await page.addStyleTag({content:read('css/alliance-quest.css')});
  await page.addStyleTag({content:read('css/alliance-market.css')});
  await page.addScriptTag({type:'module',url:'/js/modules/alliance-quest.js'});
  await page.addScriptTag({type:'module',url:'/js/modules/alliance-market.js'});

  await page.locator('#alliance-quest-entry').tap();
  const journey = page.getByRole('dialog',{name:'商盟征途'});
  await journey.getByRole('button',{name:'商盟集市'}).tap();
  const market = page.locator('.market-dialog');
  const credit = market.locator('.market-shop-audio-credit');
  await credit.waitFor({state:'hidden'});
  await page.waitForFunction(() => audioInstances[0].currentTime > 0);
  const visitedTracks = new Set();
  for (let count = 0; count < 4; count++) {
    const previous = await page.evaluate(() => {
      const music = audioInstances[0];
      music.playbackRate = 12;
      return music.currentSrc;
    });
    assert.equal(visitedTracks.has(previous),false);
    visitedTracks.add(previous);
    await page.waitForFunction(url => {
      const music = audioInstances[0];
      return music.currentSrc!==url && !music.paused && music.currentTime>0;
    },previous);
  }
  assert.deepEqual([...visitedTracks].map(url=>new URL(url).pathname.split('/').at(-1)).sort(),[
    'alliance-home-luoyang-lanterns-v1.mp3','alliance-home-river-evening-v1.mp3',
    'alliance-home-shu-path-v1.mp3','alliance-market-city-gates-v2.mp3'
  ]);
  const playingMusic = await page.evaluate(() => audioInstances[0].currentSrc);
  await market.getByRole('button',{name:'好店街',exact:true}).tap();
  await market.getByRole('button',{name:'關閉音效'}).waitFor();
  await credit.waitFor();
  await page.waitForFunction(() => audioInstances[0].paused && audioInstances[1].currentTime > 0 && !audioInstances[1].paused);
  assert.match(await page.evaluate(() => audioInstances[1].currentSrc),/alliance-market-shop-ambience-v1\.mp3$/);
  assert.equal(await page.evaluate(() => audioInstances[1].loop),true);

  await page.evaluate(() => {
    Object.defineProperty(document,'hidden',{value:true,configurable:true});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction(() => audioInstances.every(audio => audio.paused));
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction(() => audioInstances[0].paused && !audioInstances[1].paused);

  await market.getByRole('button',{name:/返回/}).tap();
  await market.getByRole('button',{name:'關閉配樂'}).waitFor();
  await credit.waitFor({state:'hidden'});
  await page.waitForFunction(() => !audioInstances[0].paused && audioInstances[1].paused);
  assert.equal(await page.evaluate(() => audioInstances[0].currentSrc),playingMusic);
  await market.getByRole('button',{name:'好店街',exact:true}).tap();
  await market.getByRole('button',{name:'關閉音效'}).tap();
  await market.getByRole('button',{name:/返回/}).tap();
  await market.getByRole('button',{name:'播放配樂'}).waitFor();
  assert.equal(await page.evaluate(() => audioInstances.length === 2 && audioInstances.every(audio => audio.paused)),true);
  await market.getByRole('button',{name:/返回/}).tap();
  await journey.getByRole('button',{name:'返回',exact:true}).tap();
  await page.waitForFunction(() => audioInstances.every(audio => !audio.getAttribute('src')));
});

test('my messages shares the unread count, hides zero and clears the previous account', {skip:!playwright}, async t => {
  const browser = await playwright.chromium.launch({headless:true,channel:'chrome'});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:320,height:640},hasTouch:true,isMobile:true});
  const exchangeEntry = index.match(/<button id="home-exchange-zone-button"[\s\S]*?<\/button>/)?.[0];
  assert.ok(exchangeEntry);
  await page.route('https://fixture.test/', route => route.fulfill({
    contentType:'text/html; charset=utf-8',
    body:'<meta name="viewport" content="width=device-width,initial-scale=1">'+entry+
      '<section id="page-home" hidden>'+exchangeEntry+'</section>'
  }));
  await serveMusicFiles(page);
  await page.goto('https://fixture.test/');
  await page.addStyleTag({content:read('css/alliance-quest.css')});
  await page.evaluate(() => {
    window.currentUserProfile = {userId:'member-a'};
    window.currentPage = 'card';
    window.Config = {WORKER_URL:'https://worker.fixture.test'};
    window.testToken = 'token-a';
    window.liff = {isLoggedIn:()=>true,getAccessToken:()=>window.testToken};
    window.unread = 4;
    window.unreadRequests = 0;
    document.querySelector('#home-exchange-zone-button').classList.remove('hidden');
    window.fetch = async (input,options={}) => {
      const url = new URL(input,location.href);
      if (url.pathname==='/v1/alliance-quest') return Response.json({
        success:true,self:{name:'本人',referrals:0,fullReferrals:0,creditedDeals:0},items:[]
      });
      if (url.pathname==='/v1/member-chat/unread' && !url.search && options.method==='GET') {
        window.unreadRequests++;
        return Response.json({success:true,unread:window.unread});
      }
      throw Error('Unexpected request to '+url.pathname);
    };
  });
  await page.addScriptTag({url:'/js/modules/member-chat-unread.js'});
  await page.addScriptTag({type:'module',url:'/js/modules/alliance-quest.js'});
  assert.equal(await page.evaluate(()=>window.unreadRequests),0);
  await page.locator('#alliance-quest-entry').tap();
  const unread = page.locator('[data-alliance-unread]');
  const button = page.locator('[data-alliance-unread-button]');
  await page.getByRole('button',{name:'情報區，未讀私訊 4 則'}).waitFor();
  assert.equal(await unread.textContent(),'4');
  assert.equal(await unread.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(188, 30, 46)');
  assert.equal(await page.evaluate(()=>window.unreadRequests),1);
  await page.evaluate(() => { window.unread=137; return window.refreshMemberChatUnread(); });
  assert.equal(await unread.textContent(),'99+');
  assert.equal(await button.getAttribute('aria-label'),'情報區，未讀私訊 137 則');
  await page.evaluate(() => { window.unread=0; return window.refreshMemberChatUnread(); });
  assert.equal(await unread.isVisible(),false);
  await page.evaluate(() => { window.unread=2; return window.refreshMemberChatUnread(); });
  assert.equal(await unread.textContent(),'2');
  await page.evaluate(() => {
    window.currentUserProfile={userId:'member-b'};
    window.testToken='token-b';
    return window.syncMemberChatUnread();
  });
  assert.equal(await unread.isVisible(),false);
  assert.equal(await button.getAttribute('aria-label'),'情報區');
  assert.equal(await page.evaluate(()=>window.unreadRequests),4);
});
