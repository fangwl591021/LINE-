import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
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
  let films=0;
  page.on('pageerror',()=>unexpected.push('JS'));
  page.on('dialog',d=>d.accept());
  await page.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),path=u.pathname;
    if(u.origin!=='https://test.invalid')return route.abort();
    if(path==='/assets/muse-tutorial-mile-v7.jpg')return route.fulfill({contentType:'image/jpeg',body:readFileSync(new URL(path.slice(1),root))});
    if(path==='/assets/muse-tutorial-mile-v7.mp4'){
      films++;
      const file=readFileSync(new URL(path.slice(1),root));
      const start=Number(/^bytes=(\d+)-/.exec(req.headers().range||'')?.[1]||0);
      return route.fulfill({status:206,contentType:'video/mp4',headers:{'Accept-Ranges':'bytes','Content-Range':'bytes '+start+'-'+(file.length-1)+'/'+file.length},body:file.subarray(start)});
    }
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
  await visit(true);await press('Muse 開通設定');await visible('關閉本店 Muse');
  if(width===1280){
    await press('關閉本店 Muse');await visible('開通本店 Muse');
    await press('開通本店 Muse');await visible('關閉本店 Muse');
  }
  await visit(false);await press('Muse 助理');await visible('手機綁定教學');
  const fits=async()=>assert.ok(await page.locator('.mu-panel').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await fits();
  assert.equal(films,0);
  const watch=async()=>{
    await click('tutorial');
    const modal=page.getByRole('dialog',{name:'Muse 手機綁定教學'});
    await modal.waitFor();
    await page.waitForFunction(()=>document.querySelector('.mu-film video')?.currentTime>0);
    const box=await modal.boundingBox();
    assert.ok(box.x>=0&&box.x+box.width<=width+1&&box.y>=0&&box.y+box.height<=841);
    assert.equal(await modal.locator('video').evaluate(v=>v.videoWidth===1080&&v.videoHeight===1920&&v.playsInline&&v.controls),true);
    return modal;
  };
  const popup=await watch();
  const player=await popup.locator('video').elementHandle();
  await press('關閉教學影片');
  assert.equal(await player.evaluate(v=>v.paused&&!v.isConnected&&!v.hasAttribute('src')),true);
  assert.equal(await page.locator('.mu-film').count(),0);
  await watch();await page.keyboard.press('Escape');await popup.waitFor({state:'detached'});
  await page.locator('summary').filter({hasText:'電腦接收程式綁定'}).click();
  await click('issue');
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
  // A second, fully intercepted page behaves like the phone connector's OAuth browser.
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{
    async writeText(value){if(window.deny)throw Error('denied');window.copied=value;}
  }}));
  const copied=()=>page.evaluate(()=>window.copied);
  await click('mobile');await click('copy-instruction');
  const instruction=await page.locator('[data-prompt]').inputValue();
  assert.ok(!/(?:muse_|oa_|mb_|mc_)[0-9a-f]{32}/.test(instruction));
  assert.equal(await copied(),instruction);
  assert.ok(instruction.includes('https://test.invalid/api/muse/mcp/pp_'));
  assert.ok(!instruction.includes(id));
  await fits();
  const ref=instruction.match(/pp_[0-9a-f]{32}/)[0];
  const oauth=await browser.newPage({viewport:{width,height:840},isMobile:width<600});
  oauth.setDefaultTimeout(8000);
  let returned,checks=0;
  await oauth.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url());
    if(url.origin==='https://agent.meta.ai'){
      returned=url.searchParams;return r.fulfill({contentType:'text/html',body:'<p>done</p>'});
    }
    if(url.origin!=='https://test.invalid'||!url.pathname.startsWith('/api/muse/oauth/'))return r.abort();
    // Interrupt one check while switching apps. The owner must never have to approve twice.
    if(url.pathname==='/api/muse/oauth/check'&&++checks===1)return r.abort('internetdisconnected');
    const res=await handleMuse(new Request(url,{method:req.method(),headers:req.headers(),body:req.postData()??undefined}),{ACTMASTER_DB:db},storeInviteProfileView,fetcher);
    await r.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()});
  });
  const verifier=randomBytes(32).toString('base64url'),redirect='https://agent.meta.ai/api/hatch/oauth/callback';
  const challenge=createHash('sha256').update(verifier).digest('base64url');
  const params=new URLSearchParams({response_type:'code',client_id:ref,redirect_uri:redirect,state:'synthetic-state',
    code_challenge:challenge,code_challenge_method:'S256'});
  await oauth.goto('https://test.invalid/api/muse/oauth/authorize?'+params);
  await oauth.locator('#go').click();
  await oauth.locator('#num').filter({hasText:/^\d{6}$/}).waitFor();
  await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
  await visible(await oauth.locator('#num').textContent());
  await click('confirm-phone');await visible('等待 Muse 完成授權');
  await oauth.locator('#msg').filter({hasText:'正在重試'}).waitFor();
  if(width===375)await oauth.locator('#resume').click();
  else await oauth.evaluate(()=>window.dispatchEvent(new Event('online')));
  await oauth.locator('p').filter({hasText:'done'}).waitFor();
  assert.equal(returned.get('state'),'synthetic-state');
  const tokenReply=await handleMuse(new Request('https://test.invalid/api/muse/oauth/token',{
    method:'POST',body:new URLSearchParams({client_id:ref,redirect_uri:redirect,code_verifier:verifier,
      grant_type:'authorization_code',code:returned.get('code')})}),{ACTMASTER_DB:db},storeInviteProfileView,fetcher);
  assert.equal(tokenReply.status,200);
  assert.ok(checks>=2);
  await visible('已綁定');
  await page.locator('[data-reminder]').selectOption('muse');
  await click('ops-save');await visible('下一步，請 Muse 建立排程');
  await click('ops-copy');assert.match(await copied(),/check_reminders.*check_event_details/);await fits();
  assert.match(await copied(),/card_views.*mall_views.*product_views.*post_views.*likes.*interests/);
  const instructions=(await copied()).replaceAll('\r\n','\n');
  const guide=readFileSync(new URL('docs/muse-assistant.md',root),'utf8').replaceAll('\r\n','\n');
  const cardRules=guide.split('### AI 商機雷達通知卡')[1].split('```text\n')[1].split('\n```')[0];
  assert.ok(instructions.endsWith(cardRules),'Copied radar instructions match the merchant guide');
  assert.doesNotMatch(instructions,/只報 new 大於零/);
  for(const phrase of ['唯一一個','每 15 分鐘','notify=true','notify=false','三頁互動卡','YYYY/MM/DD HH:mm','n / 3',
    '第 1 頁｜📊 營運動態','六項都列出','new 和 total','第 2 頁｜🏆 熱門項目','本次無新增具名聯繫',
    'product_name','post_title','reply_draft','AI 回覆草稿・待確認','參考回覆・待確認','收件夾 → 商機聯繫',
    '不自行聯絡客戶','第 3 頁｜💡 營運建議','左右滑動','上一頁／下一頁','頁面指示點','整行紅字加粗']){
    assert.ok(cardRules.includes(phrase),phrase);
  }
  await visible('AI 商機雷達');
  sql.prepare("INSERT INTO muse_product_drafts VALUES('draft',?,?,?,'request_1',?,'pending_approval',unixepoch(),unixepoch()+600,NULL,NULL,NULL,NULL)")
    .run(id,uid('a'),ref+'.linked',JSON.stringify({title:'測試茶飲',description:'<b>商品文字</b>',price_twd:60}));
  await click('pending');await visible('<b>商品文字</b>');await fits();
  await click('return:0');await visible('已退回新品');
  await click('binding');await click('ops-off');await visible('未授權');
  const before=sql.prepare('SELECT count(*) n FROM muse_tasks').get().n;
  await click('daily');
  const daily=await copied();
  for(const tool of ['connection_status','claim_task','complete_task','echo_only','task_id','batch'])assert.ok(daily.includes(tool));
  assert.ok(!daily.includes(ref)&&!daily.includes(id)&&!daily.includes('https://'));
  for(const [i,text] of ['確認連線','測試連線','處理交辦'].entries()){
    await click('phrase:'+i);assert.equal(await copied(),text);
  }
  assert.equal(sql.prepare('SELECT count(*) n FROM muse_tasks').get().n,before);
  await page.evaluate(()=>window.deny=true);
  await click('daily');
  assert.equal(await page.locator('[data-daily]').evaluate(t=>t.value.slice(t.selectionStart,t.selectionEnd)),daily);
  await click('phrase:2');
  assert.equal(await page.locator('[data-feedback] textarea').inputValue(),'處理交辦');
  await page.evaluate(()=>window.deny=false);
  await fits();
  await click('echo');await visible('等待領取');await click('phrase:1');assert.equal(await copied(),'測試連線');
  await click('new');await page.locator('[data-kind]').selectOption('product_copy');
  await page.locator('[data-text]').fill('測試商品');await click('send');await visible('處理交辦');
  await click('phrase:2');assert.equal(await copied(),'處理交辦');await fits();
  await click('failed');await visible('目前沒有失敗的任務');await click('binding');
  await click('revoke');await visible('已撤銷');
  await oauth.close();
  await click('mobile');await visible('等待 Muse 提出配對');
  sql.prepare("UPDATE muse_tokens SET expires_at=unixepoch()-1 WHERE workspace_id=?").run(id);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await visible('這次配對已逾時');
  await press('重新配對 Muse');await visible('等待 Muse 提出配對');
  assert.ok(!(await page.locator('[data-prompt]').inputValue()).includes(ref));
  await click('back');await visible('Muse 助理');
  assert.deepEqual(unexpected,[]);
  console.log('Synthetic Muse admin, owner and receiver approved on viewport',width);
  await page.close();sql.close();
 }
}finally{await browser.close();}
