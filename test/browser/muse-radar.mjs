import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=new URL('../../',import.meta.url);
const browser=await chromium.launch({channel:'chrome',headless:true});
const id='22222222-2222-4222-8222-222222222222';
try{
 for(const width of [375,1280]){
  const page=await browser.newPage({viewport:{width,height:840},isMobile:width<600});
  const views=[],errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),path=u.pathname;
    if(u.origin==='https://line-engine.fangwl591021.workers.dev'&&path==='/api/muse/radar/views'){
      if(req.method()==='POST'){
        assert.equal(req.headers().authorization,'Bearer fake');
        views.push(...req.postDataJSON().views);
      }
      return route.fulfill({json:{success:true},headers:{'access-control-allow-origin':'*','access-control-allow-headers':'Authorization,Content-Type'}});
    }
    if(u.origin!=='https://test.invalid')return route.abort();
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<!DOCTYPE html><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/css/store-shop.css"><main id="shopRoot" class="store-shop shop-lifestyle shop-points-theme"></main><script src="/js/modules/muse-radar.js"></script><script src="/js/modules/store-shop.js"></script>'});
    if(path==='/v1/store-shop')return route.fulfill({json:{success:true,shop:{id,name:'測試商店',status:'active'},products:[{id:'p1',title:'測試紅茶',price_cents:6000,status:'active',purchase_mode:'in_store',redeem_type:'none'}]}});
    if(/^\/(js|css)\//.test(path))return route.fulfill({contentType:path.endsWith('.css')?'text/css':'text/javascript',body:readFileSync(new URL(path.slice(1),root))});
    return route.abort();
  });
  await page.goto('https://test.invalid');
  await page.evaluate(id=>{
    window.currentPage='store-shop';window.userRole='member';
    window.liff={isLoggedIn:()=>true,getAccessToken:()=>'fake'};
    window.currentUser=window.currentUserProfile={userId:'fake'};
    const root=document.getElementById('shopRoot');root.dataset.worker='https://test.invalid';
    window.StoreShop.mount(root,false,'','','','store',id);
  },id);
  await page.locator('.shop-store-intro').waitFor({timeout:4500});
  await page.waitForTimeout(2250);
  assert.deepEqual(views,[{kind:'shop',id}]);
  await page.locator('button.shop-product-title').click();
  await page.locator('.shop-product-detail').waitFor({timeout:4500});
  await page.waitForTimeout(2200);
  assert.deepEqual(views[1],{kind:'product',id:'p1'});
  await page.evaluate(()=>{
    document.body.innerHTML='<article id="linger">停留</article><article id="fast">滑過</article><article hidden>隱藏</article>';
    for(const el of document.querySelectorAll('article'))window.observeMuseView(el,'post',el.id||'hidden');
    setTimeout(()=>document.getElementById('fast').remove(),450);
  });
  await page.waitForTimeout(2250);
  assert.deepEqual(views.slice(2),[{kind:'post',id:'linger'}]);
  await page.evaluate(()=>{
    window.observeMuseView(document.getElementById('linger'),'card','switch');
    setTimeout(()=>{window.liff.getAccessToken=()=>'another';},400);
  });
  await page.waitForTimeout(2000);
  assert.equal(views.length,3);assert.deepEqual(errors,[]);
  console.log('Shop, product, visibility, quick scroll and account switch passed',width);
  await page.close();
 }
}finally{await browser.close();}
