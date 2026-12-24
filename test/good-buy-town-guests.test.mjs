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
const entry = index.match(/<div class="gbt-settings-entries">[\s\S]*?<\/div>/)[0];
const script = index.match(/<script type="module">\s+const townEntry = [\s\S]+?<\/script>/)[0];
const styles = index.match(/<link rel="stylesheet" href="css\/good-buy-town[^"]+">/g).join('');
const html = '<meta name="viewport" content="width=device-width,initial-scale=1">'+styles+
  '<style>*{box-sizing:border-box}.material-symbols-outlined{display:inline-block;overflow:hidden;white-space:nowrap;max-width:1.15em}</style>'+
  entry+script;

test('town home shows only the authenticated invite roster, with independent navigation', {skip:!playwright},async t => {
  const browser = process.env.TOWN_WEBKIT ? await playwright.webkit.launch() :
    await playwright.chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  for (const width of [320,390,1280]) {
    const page = await browser.newPage({viewport:{width,height:width===320 ? 568 : 820},isMobile:width<500,hasTouch:true});
    page.setDefaultTimeout(5000);
    const requests = [], errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    let mode = 'failure';
    const shop = {name:'山上麵包坊的王店長',shop:'山上麵包坊',full:true,industry:'烘焙',joinedAt:'2026-10-10 17:00:00',
      avatarUrl:'https://town.test/avatar.webp',referrals:12,fullReferrals:4,creditedDeals:2};
    const others = Array.from({length:16},(_,i)=>({name:'來客'+(i+1),full:false}));
    await page.route('**/*',route=>{
      const req = route.request(), url = new URL(req.url()), path = url.pathname.slice(1);
      if (!path) return route.fulfill({contentType:'text/html;charset=utf-8',body:html});
      if (path.startsWith('js/')) return route.fulfill({contentType:'text/javascript',body:file(path)});
      if (path.startsWith('css/')) return route.fulfill({contentType:'text/css',body:file(path)});
      if (path.endsWith('.webp')) return route.fulfill({contentType:'image/webp',body:file('assets/good-buy-town-map.webp')});
      if (path !== 'v1/alliance-quest') return route.abort();
      requests.push([url.search,req.headers().authorization]);
      if (mode==='failure') return route.fulfill({status:503,json:{}});
      if (mode==='empty') return route.fulfill({json:{self:{name:'本人'},items:[],nextPage:null}});
      return route.fulfill({json:url.search ? {items:[...others.slice(10)],nextPage:null} :
        {self:{name:'本人'},items:[shop,...others.slice(0,10)],nextPage:1}});
    });
    await page.goto('https://town.test/');
    await page.evaluate(()=>{
      window.Config={WORKER_URL:location.origin};
      window.currentUserProfile={userId:'my-account'};
      window.liff={isLoggedIn:()=>true,getAccessToken:()=> 'test-access'};
    });
    await page.locator('#good-buy-town-entry').tap();
    const rail = page.locator('.gbt-guests'), main = page.locator('.gbt-content');
    const self = rail.getByRole('button',{name:'我的小鎮'});
    await main.locator('.gbt-map').waitFor();
    await rail.getByText('載入失敗').waitFor();
    mode = 'normal';
    await rail.getByText('重試').tap();
    await rail.getByText(shop.name).waitFor();
    assert.deepEqual(await rail.locator('h3').allTextContents(),['雙向店家','已加入']);
    assert.equal(await rail.locator('.gbt-guest img').count(),1);
    const bounds = await rail.boundingBox(), right = await main.boundingBox();
    assert.ok(bounds.x+bounds.width <= right.x+1 && bounds.width < right.width/3);
    assert.ok(await page.locator('.gbt-dialog,.gbt-guests,.gbt-guest-list,.gbt-content').evaluateAll(nodes=>nodes.every(n=>n.scrollWidth<=n.clientWidth+1)));
    const top = (await self.boundingBox()).y;
    await rail.getByText(shop.name).tap();
    await main.getByRole('heading',{name:shop.name}).waitFor();
    assert.deepEqual(await main.locator('dd').allTextContents(),['12','4','2']);
    assert.equal(await main.locator('.gbt-map').isVisible(),false);
    await rail.getByText('更多').tap();
    await rail.getByText('來客16').tap();
    assert.equal((await self.boundingBox()).y,top);
    assert.equal(await main.locator('h2').textContent(),'來客16');
    assert.equal(await main.getByText(shop.shop,{exact:true}).count(),0);
    await main.getByText('返回我的小鎮').tap();
    await main.locator('.gbt-map').waitFor();
    await rail.getByText('來客15').tap();
    await self.tap();
    assert.equal(await main.locator('.gbt-map').isVisible(),true);
    assert.deepEqual(requests,[['','Bearer test-access'],['','Bearer test-access'],['?page=1','Bearer test-access']]);
    await main.getByText('好店街',{exact:true}).tap();
    assert.equal(await rail.isVisible(),false);
    assert.ok((await main.boundingBox()).width > right.width+50);
    mode = 'empty';
    await page.locator('.gbt-back').tap();
    await rail.getByText('尚無訪客').waitFor();
    assert.equal(await rail.locator('.gbt-guest').count(),1);
    await page.evaluate(()=>{window.currentUserProfile.userId='other';document.dispatchEvent(new Event('visibilitychange'));});
    await page.locator('.gbt-dialog').waitFor({state:'detached'});
    assert.deepEqual(errors,[]);
    await page.close();
    t.diagnostic(width+'px passed');
  }
});
