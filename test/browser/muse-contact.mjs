import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=new URL('../../',import.meta.url);
const browser=await chromium.launch({channel:'chrome',headless:true});
const id='22222222-2222-4222-8222-222222222222';
try{
 for(const width of [375,1280])for(const kind of ['product','post']){
  const page=await browser.newPage({viewport:{width,height:840},isMobile:width<600});
  const views=[],errors=[],requests=[],messages=[];
  let draftView=false;
  const draft=kind==='product'?'您好，茶禮盒是自用還是送禮呢？':'您好，想了解哪種客製包裝？';
  const subject=kind==='product'?'茶禮盒':'客製包裝';
  let paused=false;page.setDefaultTimeout(5000);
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
    if(path==='/api/muse/radar/contact'){
      const headers={'access-control-allow-origin':'*','access-control-allow-headers':'Authorization,Content-Type'};
      if(req.method()==='OPTIONS')return route.fulfill({headers,status:204});
      assert.equal(req.headers().authorization,'Bearer fake');
      const data=req.postDataJSON();requests.push(data);
      if(paused)return route.fulfill({status:403,headers,json:{success:false,code:'CONTACT_INCOMING_DISABLED'}});
      const item={name:'測試會員',kind:'product',subject:'試用商品',purpose:'interest',id:7,created:1800123456};
      if(draftView)Object.assign(item,{kind,subject,reply_draft:draft,draft_source:'ai'});
      return route.fulfill({headers,json:{success:true,items:[item],threadId:id,preview:{recipientName:'收件店家',displayName:item.name,muse:true,museShop:'合成店',subject:item.subject,card:'test-only'},confirmation:'mock'}});
    }
    if(u.origin!=='https://test.invalid')return route.abort();
    if(path.startsWith('/v1/member-chat/')){
      if(req.method()==='POST'&&path.endsWith('/messages')){
        assert.equal(path,'/v1/member-chat/threads/'+id+'/messages');
        messages.push(req.postDataJSON());
        return route.fulfill({json:{success:true,item:{seq:1,mine:true,body:messages[0].body}}});
      }
      return route.fulfill({json:{success:true,items:[],peer:{name:'測試會員'},accepting:true,blocked:false}});
    }
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/css/store-shop.css"><main id="shopRoot" class="store-shop shop-lifestyle shop-points-theme"></main><link rel="stylesheet" href="/css/muse-contact.css"><script src="/js/modules/muse-contact.js"></script><script src="/js/modules/muse-radar.js"></script><script src="/js/modules/store-shop.js"></script>'});
    if(path==='/v1/store-shop/products'){
      const product={id:'p2',title:'商品二',shop:{id,name:'合成店'},description:'長文'.repeat(350),price_cents:6000,purchase_mode:'online',redeem_type:'none'};
      return route.fulfill({json:{success:true,products:[product]}});
    }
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

  const click=label=>page.getByRole('button',{name:label,exact:true}).first().click();
  await click('留下名片');
  await page.getByText('查看公開名片').waitFor();
  assert((await page.locator('dialog').innerText()).includes('合成店'));
  assert(await page.locator('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth&&d.getBoundingClientRect().right<=innerWidth));
  await click('關閉');
  assert.deepEqual(requests.map(r=>r.op),['preview']);
  paused=true;
  await click('我有興趣');
  await page.getByText(/勾選「接受新聯絡」/).waitFor();
  assert.equal(await page.getByText('同意並送出').count(),0);
  await click('關閉');
  paused=false;
  const previewInterest=async (selector,productId)=>{
    const interest=page.locator(selector).getByRole('button',{name:'我有興趣',exact:true});
    assert.equal(await interest.count(),1);
    assert.ok(await interest.evaluate(b=>b.offsetHeight>=44&&b.scrollWidth<=b.clientWidth&&b.getBoundingClientRect().right<=innerWidth));
    await interest.click();
    await page.getByText('同意並送出').waitFor();
    assert.deepEqual(requests.at(-1),{op:'preview',kind:'product',id:productId,purpose:'interest'});
    await click('關閉');
    assert.ok(requests.every(r=>r.op==='preview'));
  };
  await previewInterest('.shop-product-card','p1');
  await page.locator('button.shop-product-title').click();
  assert.equal(await page.locator('.shop-product-detail').getByRole('button',{name:'我有興趣'}).count(),1);
  if(kind==='product'){
    await page.evaluate(()=>{window.savedView=window.observeMuseView;window.observeMuseView=undefined;});
    await page.locator('.shop-bar [data-do="discover"]').first().evaluate(b=>b.click());
    await page.locator('[data-discovered-product]').waitFor();
    await previewInterest('[data-discovered-product]','p2');
    await page.locator('button.shop-product-title').click();
    await page.locator('.shop-product-detail').waitFor();
    assert.equal(await page.locator('.shop-price + .shop-product-contact').count(),1);
    await previewInterest('.shop-product-detail','p2');
    await page.evaluate(()=>{window.observeMuseView=window.savedView;});
  }
  await click('我有興趣');
  await page.getByText('同意並送出').waitFor();
  assert.equal(await page.getByText('查看公開名片').count(),0);
  assert.match(await page.locator('dialog').innerText(),/商品名稱和回覆草稿/);
  await click('同意並送出');
  await page.getByText('已送給 收件店家').waitFor();
  assert.deepEqual(requests.at(-1),{op:'submit',kind:'product',id:kind==='product'?'p2':'p1',purpose:'interest',consent:'contact-v1',confirmation:'mock'});
  await click('關閉');
  await page.evaluate(async()=>{
    document.body.innerHTML='<section id="mct-inbox"></section>';
    window.openMemberChatNotification=p=>window.opened=p.get('memberChat');
    await window.MuseContacts.inbox();
  });
  await page.getByText('測試會員').waitFor();
  await click('私訊聯繫');
  await page.waitForFunction(()=>window.opened);
  assert.equal(await page.evaluate(()=>window.opened),id);
  await page.evaluate(async()=>{await window.MuseContacts.inbox(true);});
  await click('我的商機寄件紀錄  ▾'.replace('  ',' '));
  page.once('dialog',d=>d.accept());
  await click('撤回');
  await page.waitForFunction(()=>!document.querySelector('#mct-inbox article'));
  assert.deepEqual(requests.at(-1),{op:'withdraw',id:7});
  draftView=true;
  await page.addScriptTag({url:'/js/modules/exchange-zone.js'});
  await page.evaluate(async()=>{
    document.body.innerHTML='<section id="mct-inbox"></section><section id="page-exchange-zone"><div id="exchange-zone-panel"></div><div id="exchange-zone-chat"></div><div id="exchange-zone-feed"></div></section>';
    window.fetchAPI=async()=>({success:true,access:{allowed:true,mode:'open'}});
    await window.MuseContacts.inbox();
  });
  await page.getByText('AI 回覆草稿').waitFor();
  await page.getByText(subject,{exact:true}).waitFor();
  assert(await page.locator('#mct-inbox').evaluate(d=>d.scrollWidth<=d.clientWidth));
  await click('帶入草稿並編輯');
  await page.waitForFunction(()=>document.querySelector('.mc-compose:not([hidden]) button')?.disabled===false);
  assert.equal(await page.locator('#mc-body').inputValue(),draft);
  assert.equal(messages.length,0);
  await page.locator('#mc-body').fill('店主修改後的回覆');
  page.once('dialog',d=>{assert.match(d.message(),/測試會員.*店主修改後的回覆/s);return d.dismiss();});
  await click('確認傳送');
  assert.equal(messages.length,0);
  page.once('dialog',d=>d.accept());
  await click('確認傳送');
  await page.waitForFunction(()=>document.querySelector('#mc-body').value==='');
  assert.deepEqual(messages.map(x=>x.body),['店主修改後的回覆']);
  await page.evaluate(()=>window.closeExchangeMemberChat());
  await click('自行撰寫');
  await page.waitForFunction(()=>document.querySelector('.mc-compose:not([hidden]) button')?.disabled===false);
  assert.equal(await page.locator('#mc-body').inputValue(),'');
  await page.evaluate(()=>window.closeExchangeMemberChat());
  assert.equal(messages.length,1);
  await page.evaluate(()=>{
    document.body.innerHTML='<div class="carriage-store-body"></div><article></article><div id="ro-card-container"></div>';
    for(const [sel,kind] of [['.carriage-store-body','shop'],['article','post'],['#ro-card-container','card']])
      window.observeMuseView(document.querySelector(sel),kind,'abc');
  });
  assert.equal(await page.getByRole('button',{name:'留下名片'}).count(),3);
  await click('請店家聯繫我');await page.getByText('同意並送出').waitFor();await click('關閉');
  assert.equal(requests.at(-1).op,'preview');
  assert.deepEqual(errors,[]);
  console.log('Confirmed consent, cancel, inbox, private chat navigation and withdrawal',width,kind);
  await page.close();
 }
}finally{await browser.close();}
