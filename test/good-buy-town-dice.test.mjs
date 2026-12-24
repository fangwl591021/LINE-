import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch {
  try { playwright = require('C:/Users/User/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'); } catch {}
}
const file = path => readFileSync(new URL('../'+path,import.meta.url));
const index = file('index.html').toString();
const html = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<style>*{box-sizing:border-box}.material-symbols-outlined{display:inline-block;overflow:hidden;white-space:nowrap;max-width:1.15em}</style>'+
  index.match(/<link rel="stylesheet" href="css\/good-buy-town[^"]+">/g).join('')+
  index.match(/<div class="gbt-settings-entries">[\s\S]*?<\/div>/)[0]+
  index.match(/<script src="js\/modules\/business-richman\.js[^"]*"><\/script>/)[0]+
  index.match(/<script type="module">\s+const townEntry = [\s\S]+?<\/script>/)[0];

test('each town roll draws from all active shops, independently of the twelve stops', {skip:!playwright},async t=>{
  const browser = process.env.TOWN_WEBKIT ? await playwright.webkit.launch() :
    await playwright.chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(8000);
  const shops = Array.from({length:49},(_,i)=>({
    id:'aaaaaaaa-bbbb-4ccc-8ddd-'+String(i+1).padStart(12,'0'),name:'小店'+(i+1),status:'active'
  }));
  const requests = [], errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  let scenario = 'error';
  await page.route('**/*',route=>{
    const url = new URL(route.request().url()), path = url.pathname.slice(1);
    if (!path) return route.fulfill({contentType:'text/html;charset=utf-8',body:html});
    if (path.startsWith('js/')) return route.fulfill({contentType:'text/javascript',body:file(path)});
    if (path.startsWith('css/')) return route.fulfill({contentType:'text/css',body:file(path)});
    if (path.endsWith('.webp')) return route.fulfill({contentType:'image/webp',body:file(path)});
    if (path==='v1/alliance-quest') return route.fulfill({json:{items:[]}});
    if (path!=='v1/store-shop') return route.abort();
    const after = url.searchParams.get('after');
    requests.push(after);
    if (!after) return route.fulfill({json:{success:true,shops:shops.slice(0,40),next:'second'}});
    if (scenario==='error') return route.fulfill({status:503,json:{}});
    if (scenario==='loop') return route.fulfill({json:{success:true,shops:[],next:'second'}});
    return route.fulfill({json:{success:true,shops:[...shops.slice(40),shops[0],
      {...shops[1],id:shops[1].id.toUpperCase()},{...shops[2],status:'inactive',name:'下架'}],next:''}});
  });
  await page.goto('https://town.test/');
  await page.evaluate(()=>{
    window.Config={WORKER_URL:location.origin};
    window.currentUserProfile={userId:'tester'};
    window.liff={isLoggedIn:()=>true,getAccessToken:()=> 'fixture'};
    window.mountStorefrontPopup=(host,id,current,product,loaded)=>{host.textContent=id;loaded(id);};
    crypto.getRandomValues=values=>values.fill(5); // Two sixes always land on the same stop.
  });
  await page.locator('#good-buy-town-entry').tap();
  await page.locator('.gbt-tabs button').filter({hasText:'散步'}).tap();
  const retry=page.locator('.gbtd-retry'), roll=page.locator('.gbtd-roll'), name=page.locator('.gbtd-shop-name');
  await retry.waitFor();
  assert.ok(await roll.isDisabled());
  scenario='loop';
  await retry.tap();
  await retry.waitFor();
  assert.ok(await roll.isDisabled());
  scenario='ok';
  await retry.tap();
  await page.locator('.gbtd-roll:enabled').waitFor();
  assert.deepEqual(requests,[null,'second',null,'second',null,'second']);
  assert.equal(await page.locator('.gbtd-stop').count(),12);
  assert.doesNotMatch(await page.locator('.gbtd-shell').textContent(),/換一批店家|本局|小店/);
  const draws=await page.evaluate(()=>{
    const results=[];
    for (let i=0;i<49;i++) {
      Math.random=()=>(i+0.5)/49;
      document.querySelector('.gbtd-roll').click();
      results.push(document.querySelector('.gbtd-shop-name').textContent);
    }
    return results;
  });
  assert.deepEqual(draws,shops.map(shop=>shop.name));
  assert.equal(await page.locator('.gbtd-board').getAttribute('data-position'),'0');
  for (let visit=0;visit<2;visit++) {
    if (visit) await roll.tap();
    await page.locator('.gbtd-enter').tap();
    assert.equal(await page.locator('.gbt-detail-body').textContent(),shops[48].id);
    await page.getByText('完成走訪').tap();
    assert.equal(await page.locator('.gbt-progress').textContent(),'已拜訪 1 間店');
  }
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.evaluate(()=>{
    crypto.getRandomValues=values=>values.fill(0);
    Math.random=()=>0;
    const board=document.querySelector('.gbtd-board');
    const strip=board.querySelector('.gbtd-walker-strip');
    const poses=new Set();
    let start;
    new MutationObserver(()=>{
      if (board.hasAttribute('data-moving')) start=performance.now();
      else window.walkResult={ms:performance.now()-start,poses:poses.size};
    }).observe(board,{attributes:true,attributeFilter:['data-moving']});
    new MutationObserver(()=>{
      if (strip.style.transform) poses.add(strip.style.transform);
    }).observe(strip,{attributes:true,attributeFilter:['style']});
  });
  await roll.tap();
  assert.equal(await name.isVisible(),false);
  await name.waitFor();
  const walk=await page.evaluate(()=>window.walkResult);
  t.diagnostic('Two-stop walk: '+Math.round(walk.ms)+'ms, '+walk.poses+' poses');
  assert.ok(walk.ms>=1200,'Allow a complete stride per stop, excluding dice time');
  assert.equal(walk.poses,4);
  assert.equal(await name.textContent(),shops[0].name);
  assert.equal(await page.locator('.gbtd-board').getAttribute('data-position'),'2');
  assert.equal(requests.length,6);
  await roll.tap();
  await page.locator('.gbtd-board[data-moving]').waitFor();
  await page.locator('[data-walk-mode="free"]').tap();
  await page.locator('[data-walk-mode="dice"]').tap();
  assert.equal(await name.textContent(),shops[0].name);
  assert.equal(await page.locator('.gbtd-board').getAttribute('data-position'),'2');
  assert.deepEqual(errors,[]);
});
