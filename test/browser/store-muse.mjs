import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fixture,uid,storeInviteProfileView} from '../fixtures/store-muse.mjs';
import {handleMuse} from '../../worker/store-muse.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=new URL('../../',import.meta.url);
const browser=await chromium.launch({channel:'chrome',headless:true});
const id='22222222-2222-4222-8222-222222222222';
try{
 for(const width of [375,1280]){
  const page=await browser.newPage({viewport:{width,height:840},isMobile:width<600});
  page.setDefaultTimeout(5500);
  const {db,fetcher,sql,call}=fixture({after(){}});
  sql.prepare("UPDATE store_shop_stores SET id=? WHERE id='A'").run(id);
  const shop={id,name:'合成商店',owner_role:'store',owner_uid:uid('a'),status:'active'};
  const unexpected=[];
  page.on('pageerror',()=>unexpected.push('JS'));
  page.on('dialog',d=>d.accept());
  await page.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),path=u.pathname;
    if(u.origin!=='https://test.invalid')return route.abort();
    if(path.startsWith('/api/muse/')){
      const r=await handleMuse(new Request(u,{method:req.method(),headers:req.headers(),body:req.postData()??undefined}),{ACTMASTER_DB:db},storeInviteProfileView,fetcher);
      return route.fulfill({status:r.status,contentType:'application/json',body:await r.text()});
    }
    if(req.method()!=='GET'){unexpected.push('write');return route.abort();}
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/css/store-shop.css"><main id="shopRoot" class="store-shop shop-lifestyle shop-points-theme"></main><script src="/js/modules/store-shop.js"></script>'});
    if(path==='/v1/store-shop/admin/stores')return route.fulfill({json:{success:true,shops:[shop],summary:{total:1,active:1,draft:0},filtered_total:1}});
    if(path==='/v1/store-shop/manage')return route.fulfill({json:{success:true,shop,products:[],product_limit:20,product_count:0}});
    if(path.startsWith('/v1/store-commerce/'))return route.fulfill({json:{success:true,settings:{}}});
    if(/^\/(js|css)\//.test(path))return route.fulfill({contentType:path.endsWith('.css')?'text/css':'text/javascript',body:readFileSync(new URL(path.slice(1),root))});
    return route.abort();
  });
  async function visit(admin){
    await page.goto('https://test.invalid');
    await page.evaluate(({admin,userId})=>{
      window.currentPage='store-shop';window.userRole=admin?'admin':'store';
      window.liff={isLoggedIn:()=>true,getAccessToken:()=>admin?'c':'a'};
      window.currentUser=window.currentUserProfile={retailSellerEligible:true,userId};
      const root=document.getElementById('shopRoot');root.dataset.worker='https://test.invalid';
      window.StoreShop.mount(root,false,'','','',admin?'admin-stores':'manage');
    },{admin,userId:uid(admin?'c':'a')});
  }
  const press=name=>page.getByRole('button',{name,exact:true}).click();
  const visible=name=>page.getByText(name,{exact:false}).first().waitFor();
  const click=key=>page.locator('[data-muse="'+key+'"]').click();
  await visit(true);await press('Muse 開通設定');await press('開通本店 Muse');await visible('關閉本店 Muse');
  await visit(false);await press('Muse 助理');await click('issue');
  const code=await page.locator('[data-code]').inputValue();
  const {token}=await call('bind',null,{code});
  await click('refresh');await click('echo');await visible('等待領取');
  const echo=await call('tasks/claim',token,{});
  await call('tasks/'+echo.task.id+'/complete',token,{claim_token:echo.claim_token,result:{text:echo.task.payload.text}});
  await click('refresh');await visible('已完成');
  await click('new');await page.locator('[data-kind]').selectOption('product_copy');
  await page.locator('[data-text]').fill('測試商品');await click('send');await visible('等待領取');
  const job=await call('tasks/claim',token,{});
  await call('tasks/'+job.task.id+'/complete',token,{claim_token:job.claim_token,result:{text:'測試文案 <b>文字</b>'}});
  await click('pending');await visible('測試文案 <b>文字</b>');
  assert.ok(await page.locator('[data-body]').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await click('approve:0');await visible('已保存核准文字');
  await click('history');await visible('已採用');
  await click('binding');await click('revoke');await visible('已撤銷');
  await click('back');await visible('Muse 助理');
  assert.deepEqual(unexpected,[]);
  console.log('Synthetic Muse admin, owner and receiver approved on viewport',width);
  await page.close();sql.close();
 }
}finally{await browser.close();}
