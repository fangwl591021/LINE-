// Real index/auth/core/navigation/activity rendering. Synthetic LIFF/API only; no production writes.
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const require=createRequire(import.meta.url);
let playwright;try{playwright=require('playwright');}catch{playwright=require('C:/Users/User/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');}
const read=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
const liveAssets=process.argv.includes('--live-assets'),assetReads=new Map();
function readAsset(path) {
  if(!liveAssets)return read(path);
  if(!assetReads.has(path))assetReads.set(path,(async()=>{
    const url=new URL(path,'https://fangwl591021.github.io/LINE-/');url.searchParams.set('batch-acceptance',String(Date.now()));
    const response=await fetch(url,{signal:AbortSignal.timeout(20000)});
    assert.ok(response.ok,'Deployed asset '+path);return response.text();
  })());
  return assetReads.get(path);
}
const tailwind=await (await fetch('https://cdn.tailwindcss.com',{signal:AbortSignal.timeout(20000)})).text();
const html=(await readAsset('index.html')).replace('</head>','<style>.material-symbols-outlined{font-size:0!important;display:inline-block;width:24px;min-width:24px;height:24px}</style></head>');
const scripts=new Set(['js/config.js','js/login-bootstrap.js','js/core.js','js/navigation.js','js/modules/activities.js','js/modules/admin.js','js/modules/home.js','js/modules/activity-registration.js','js/modules/activity-entry.js','js/auth.js']);
scripts.add('js/modules/activity-batches.js');
scripts.add('js/modules/activity-checkin.js');
scripts.add('js/vendor/qrcode-generator-2.0.4.mjs');
scripts.add('js/vendor/jsQR.js');
const actor='U'+'a'.repeat(32),ref='U'+'b'.repeat(32),id='ACT_fcfc401d-d559-4d0e-bbf4-73ff21973e09';
const query=`?a=${id}&r=${ref}&n=admin&v=a`;
const activity={activityId:id,networkId:'admin',status:'上架',activityName:'秋日交流活動',activityType:'交流',startTime:'2026-10-01T10:00',price:100,imageUrl:'https://fixture.invalid/dm.svg',description:'測試活動內容 <img src=x onerror=alert(1)>'};
const registrations=[
  {rowId:'latest',activityId:id,activityName:'最新報名',createdAt:'2026-09-28T03:00:00Z',startTime:'2026-10-01T03:00:00Z',status:'active'},
  {rowId:'middle',activityId:'B',activityName:'先前報名',createdAt:'2026-09-27T03:00:00Z',startTime:'2026-12-01T03:00:00Z',status:'checkedin'},
  {rowId:'oldest',activityId:'C',activityName:'最早報名',createdAt:'2026-09-26T03:00:00Z',startTime:'2026-11-01T03:00:00Z',status:'cancelled'}
];
const browser=await playwright.chromium.launch({headless:true,channel:'chrome'});
const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:'Asia/Taipei'});
const out=join(tmpdir(),'member-hosting-calendar-roster'+(liveAssets?'-live-assets':'')+'-20261009');mkdirSync(out,{recursive:true});
const calls=[],memberReads=[],memberWrites=[],errors=[],blocked=[];
const memberRegistrations=['活動','課程'].map((category,index)=>({id:`ca095158-0aa4-41af-9ddd-569d62d6d18${index}`,title:'已報名會員'+category,category,
  status:'active',visibility:'platform',startsAt:'2027-10-01T02:00:00Z',endsAt:'2027-10-01T04:00:00Z',organizerName:'合成主辦',feeText:'免費',
  registrationCount:1,registrationStatus:'registered',registeredAt:'2026-10-09T02:00:00Z'}));
const hostedEvents=[{...memberRegistrations[0],id:'50145127-cc64-4611-a19d-01978f26bcf2',title:'我的已結束活動',isOwner:true,startsAt:'2026-10-08T06:00:00Z',endsAt:'2026-10-08T08:00:00Z',registrationCount:2,checkedInCount:1,cancelledCount:1},
  {...memberRegistrations[0],id:'ebad670f-79c6-4eab-ab61-4354d07b9b99',title:'我的已取消活動',status:'cancelled',isOwner:true,startsAt:'2026-10-08T06:00:00Z',endsAt:'2026-10-08T08:00:00Z'}];
const rosterRows=[{displayName:'最新來賓',status:'registered',registeredAt:'2026-10-08T03:00:00Z'},
  {displayName:'已到場來賓',status:'registered',checkedInAt:'2026-10-08T06:30:00Z',registeredAt:'2026-10-07T03:00:00Z'},
  {displayName:'取消的來賓',status:'cancelled',registeredAt:'2026-10-06T03:00:00Z'}];
let emptyRoster=false,failRoster=false,holdHistory=false,releaseHistory,historyHeld,calendarHostingAllowed=true;
const documents=[];
let holdMember=true,releaseMember,failActivity=false,holdActivity=false,releaseActivity;
let friendScenario=false;
let registrationMember=null,registrationFailure=false,registrationTimeout=false,joinFailure=false;
page.on('pageerror',e=>errors.push(e.message));
await page.addInitScript(({actor})=>{
  window.__pages=[];
  localStorage.setItem('ACTMASTER_USER_'+actor,JSON.stringify({savedAt:Date.now(),info:{userId:actor,role:'admin'}}));
}, {actor});
await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.hostname==='cdn.tailwindcss.com')return route.fulfill({contentType:'text/javascript',body:tailwind});
  if(url.hostname==='static.line-scdn.net')return route.fulfill({contentType:'text/javascript',body:`window.liff={init:async()=>{if(${friendScenario})history.replaceState(null,'',location.pathname);},isLoggedIn:()=>true,isInClient:()=>true,getProfile:async()=>({userId:'${actor}',displayName:'合成會員'}),getAccessToken:()=>'synthetic-token',getFriendship:async()=>{window.__friendReads=(window.__friendReads||0)+1;return {friendFlag:!${friendScenario}||sessionStorage.getItem('fixture-friend')==='1'};}};`});
  if(url.hostname==='line-engine.fangwl591021.workers.dev'&&url.pathname==='/v1/friend-referral/issue'&&req.method()==='POST'){
    assert.equal(req.postDataJSON().token,'synthetic-token');
    return route.fulfill({contentType:'application/json',body:JSON.stringify({success:true,url:'https://shop.smartmenu.tw/i/ERERESIiQzOERFVVVVVVVQ'})});
  }
  if(url.hostname==='line-engine.fangwl591021.workers.dev'&&url.pathname.startsWith('/v1/member-events/')) {
    assert.equal(req.headers().authorization,'Bearer synthetic-token');
    const path=url.pathname.replace('/v1/member-events','');let data;
    if(req.method()==='GET'){
      memberReads.push(path+url.search);
      if(path==='/overview')data={sessions:[],my:memberRegistrations,hosting:hostedEvents,hostingAllowed:calendarHostingAllowed};
      else if(path==='/hosting')data={official:[]};
      else if(path==='/eligibility'){
        const activeCount=hostedEvents.filter(e=>e.status==='active'&&Date.parse(e.endsAt)>Date.now()).length;
        data={activeCount,limit:2,canHost:activeCount<2};
      }
      else if(path.endsWith('/registrations')&&hostedEvents.some(e=>path==='/'+e.id+'/registrations')){
        if(failRoster)return route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({success:false,error:'僅本場主辦可查看'})});
        const offset=Number(url.searchParams.get('offset'));
        const event=hostedEvents.find(e=>path.startsWith('/'+e.id));
        data={event:emptyRoster?{...event,registrationCount:0,checkedInCount:0,cancelledCount:0}:event,registrations:emptyRoster?[]:offset?rosterRows.slice(2):rosterRows.slice(0,2),nextOffset:emptyRoster||offset?null:100};
      }else if(hostedEvents.some(e=>path==='/'+e.id))data={event:hostedEvents.find(e=>path==='/'+e.id),registration:null};
      else{blocked.push(req.method()+' '+url.href);return route.abort();}
    }else if(req.method()==='POST'&&path==='/events'){
      const draft=req.postDataJSON();assert.equal(draft.title,'新辦活動日曆測試');assert.equal(draft.category,'交流聯誼');assert.equal(draft.visibility,'platform');assert.equal(draft.startsAt,'2027-10-15T06:30:00.000Z');assert.equal(draft.endsAt,'2027-10-15T08:00:00.000Z');
      assert.match(draft.requestKey,/^[0-9a-f-]{36}$/);memberWrites.push({path,draft});
      const event={...draft,id:'c33c4f2d-1a1b-434b-9622-21a3dc0df63c',status:'active',isOwner:true,organizerName:'合成主辦',registrationCount:0,checkedInCount:0,cancelledCount:0};
      hostedEvents.push(event);data={event};
    }else{blocked.push(req.method()+' '+url.href);return route.abort();}
    return route.fulfill({contentType:'application/json',body:JSON.stringify({success:true,...data})});
  }
  if(req.method()==='POST'&&url.hostname==='line-engine.fangwl591021.workers.dev') {
    const {action,payload}=req.postDataJSON();calls.push({action,payload});
    assert.ok(payload,'Expected an activity API payload for '+action+' at '+url.pathname);
    assert.equal(payload.lineAccessToken,'synthetic-token');assert.equal(payload.userId,actor);
    let data;
    if(action==='checkUser') {
      if(holdMember){holdMember=false;await new Promise(resolve=>{releaseMember=resolve;});}
      data=friendScenario?(registrationMember?{isRegistered:true,info:registrationMember}:{isRegistered:false,info:null}):{isRegistered:true,info:{userId:actor,name:'合成會員',role:'user',networkId:'other-network'}};
    } else if(action==='getActivityById') {
      assert.equal(payload.activityId,id);assert.equal(payload.networkId,'admin');
      if(holdActivity){holdActivity=false;await new Promise(resolve=>{releaseActivity=resolve;});}
      if(failActivity)return route.fulfill({contentType:'application/json',body:JSON.stringify({success:false,error:'合成網路失敗'})});
      data=activity;
    } else if(action==='registerUser') {
      assert.equal(payload.activityRegistration,true);assert.equal(payload.privacyAgreed,true);
      assert.equal(payload.activityId,id);assert.equal(payload.activityNetworkId,'admin');assert.equal(payload.referrerId,ref);
      if(registrationFailure)return route.fulfill({contentType:'application/json',body:JSON.stringify({success:false,error:'合成註冊失敗'})});
      registrationMember={userId:actor,name:payload.name,phone:payload.phone,networkId:payload.networkId,referrerId:payload.referrerId,role:'user'};
      if(registrationTimeout)return route.fulfill({contentType:'application/json',body:JSON.stringify({success:false,error:'合成回應逾時，請重試'})});
      data={isRegistered:true,info:registrationMember};
    } else if(action==='joinActivity') {
      assert.equal(payload.userName,registrationMember.name);assert.equal(payload.userPhone,registrationMember.phone);
      if(joinFailure)return route.fulfill({contentType:'application/json',body:JSON.stringify({success:false,error:'合成報名失敗'})});
      if(payload.batchIds?.length) {
        const slot=activity.batches.find(b=>b.activityId===payload.batchIds[0]);
        registrations[0]={...registrations[0],batchId:slot.activityId,activityName:activity.activityName+'｜'+slot.batchName,startTime:slot.startTime,amount:slot.price};
      }
      data={rowId:'latest',activityId:id,existed:false};
    } else if(action==='getMyActivities'){
      if(holdHistory){holdHistory=false;await new Promise(resolve=>{releaseHistory=resolve;historyHeld();});}data=registrations;
    }
    else if(action==='getPublicActivities') {
      // Homepage roots do not have loaded dates; entering detail must read them first.
      const {batches,...root}=activity;
      data=[root,{...root,activityId:id+'_single',isBatch:false,activityName:'單場交流活動'}];
    }
    else if(action==='listPersonalTasks')data=[];
    else {blocked.push(action);return route.abort();}
    return route.fulfill({contentType:'application/json',body:JSON.stringify({success:true,data})});
  }
  if(url.href===activity.imageUrl)return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#eef7f2"/><rect width="600" height="80" fill="#007b62"/><text x="200" y="52" fill="white" font-size="40">DM TOP</text><text x="150" y="460" fill="#007b62" font-size="52">FULL POSTER</text><rect y="820" width="600" height="80" fill="#007b62"/><text x="140" y="875" fill="white" font-size="40">DM BOTTOM</text></svg>'});
  if(req.resourceType()==='image')return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')});
  if(url.hostname==='localhost') {
    if(url.pathname==='/'){documents.push(url.href);return route.fulfill({contentType:'text/html',body:html});}
    const path=url.pathname.slice(1);
    let body=scripts.has(path)?await readAsset(path):'';
    if(path==='js/navigation.js')body+='\nconst originalGoPage=window.goPage;window.goPage=function(...args){window.__pages.push(args[0]);return originalGoPage(...args);};';
    return route.fulfill({contentType:path.endsWith('.css')?'text/css':'text/javascript',body});
  }
  if(/fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com|code\.jquery\.com/.test(url.hostname))return route.fulfill({body:''});
  blocked.push(url.href);return route.abort();
});
try {
  await page.goto('http://localhost/'+query,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('#activity-entry-status')?.textContent.includes('確認登入'));
  await page.locator('#loading-screen').waitFor({state:'hidden'});
  assert.equal(await page.locator('#page-home').isVisible(),false);
  assert.deepEqual(calls.map(x=>x.action),['checkUser']);
  assert.ok(releaseMember);releaseMember();
  await page.getByRole('button',{name:'我要報名',exact:true}).waitFor({timeout:7000});
  assert.deepEqual(calls.map(x=>x.action),['checkUser','getActivityById']);
  assert.equal(await page.evaluate(()=>currentUser.role),'user','confirmed session instead of admin cache');
  assert.equal(await page.evaluate(()=>currentNetworkId),'other-network');
  assert.equal(await page.evaluate(()=>__pages.includes('home')),false);
  assert.equal(await page.locator('#my-act-detail-content img').count(),1,'only DM image, description is escaped');
  assert.equal(await page.locator('#header-site-name').textContent(),'AI商脈');
  for(const width of [320,390,1440]) {
    await page.setViewportSize({width,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const dm=await page.getByAltText('活動 DM').boundingBox();assert.ok(Math.abs(dm.height/dm.width-1.5)<0.01,'full portrait DM ratio');
    await page.getByRole('button',{name:'我要報名',exact:true}).click({trial:true});
    await page.locator('#page-my-act-detail > div > button').click({trial:true});
    await page.screenshot({path:join(out,`activity-${width}.png`),fullPage:true});
  }
  failActivity=true;
  await page.goto('http://localhost/?liff.state='+encodeURIComponent(query),{waitUntil:'domcontentloaded'});
  await page.locator('#activity-entry-retry').waitFor({state:'visible'});
  assert.match(await page.locator('#activity-entry-status').textContent(),/無法讀取/);
  assert.equal(await page.getByRole('button',{name:'我要報名',exact:true}).count(),0);
  failActivity=false;await page.locator('#activity-entry-retry').click();
  await page.getByRole('button',{name:'我要報名',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>__pages.includes('home')),false);
  holdActivity=true;
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('#activity-entry-status')?.textContent==='正在讀取活動內容…');
  // Use init navigation here to avoid unrelated home APIs; tests above use real auth/nav/rendering.
  await page.evaluate(()=>goPage('home',true));
  assert.ok(releaseActivity);releaseActivity();
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(()=>currentPage),'home');
  assert.equal(await page.locator('#page-my-act-detail').isVisible(),false);
  // The homepage shortcut directly expands the real existing registration panel.
  await page.evaluate(async()=>{await window.loadUserActivities();window.goPage('home',true);});
  const filters=page.locator('#home-activity-filters');
  assert.deepEqual((await filters.getByRole('button').allTextContents()).slice(0,2),['我的報名','全部']);
  await filters.getByRole('button',{name:'我的報名',exact:true}).click();
  assert.equal(await page.evaluate(()=>currentPage),'my-activities');
  await page.waitForFunction(()=>document.querySelector('#my-activities-list')?.textContent.includes('最新報名'));
  assert.equal(await page.locator('#activity-records-panel').isVisible(),true,'no extra expand click');
  assert.equal(await page.locator('#home-member-registration-link').isVisible(),true);
  // Registration list keeps the API's newest-first order, and controls target that row.
  const list=page.locator('#my-activities-list');
  assert.deepEqual(await list.locator('.truncate').allTextContents(),registrations.map(r=>r.activityName));
  for(const width of [390,1440]) {
    await page.setViewportSize({width,height:844});
    await page.screenshot({path:join(out,`history-${width}.png`),fullPage:true});
  }
  await list.getByText('最新報名',{exact:true}).click();
  assert.equal(await page.locator('#my-act-detail-content h3').textContent(),'最新報名');
  await page.getByRole('button',{name:/出示核銷 QR/}).click();
  await page.locator('#qr-code-img').waitFor({state:'visible'});
  const pixels=await page.locator('#qr-code-img').screenshot();
  await page.addScriptTag({url:'http://localhost/js/vendor/jsQR.js'});
  const decoded=await page.evaluate(async src=>{
    const img=new Image();img.src=src;await img.decode();
    const canvas=document.createElement('canvas');canvas.width=canvas.height=640;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,640,640);ctx.drawImage(img,0,0,640,640);
    return window.jsQR(ctx.getImageData(0,0,640,640).data,640,640)?.data;
  },'data:image/png;base64,'+pixels.toString('base64'));
  assert.ok(decoded,'existing history QR remains decodable with the current local renderer');
  const verify=new URL(decoded);
  assert.equal(verify.searchParams.get('verifyCheckin'),'latest');assert.equal(verify.searchParams.get('activityId'),id);
  await page.evaluate(()=>document.getElementById('qr-modal').classList.add('hidden'));
  // Cancel is declined, so this browser fixture cannot mutate any registration.
  await page.evaluate(()=>{window.__cancelPrompt='';window.appConfirm=async message=>{window.__cancelPrompt=message;return false;};});
  await page.getByRole('button',{name:'取消報名',exact:true}).click();
  assert.match(await page.evaluate(()=>__cancelPrompt),/最新報名/);
  // New/unregistered friend: real gate + Continue navigation with LIFF cleaning query parameters.
  friendScenario=true;
  for(const entry of [query+'&point_friend=1','?code=synthetic-code&liff.state='+encodeURIComponent(query)]) {
    await page.evaluate(()=>sessionStorage.removeItem('fixture-friend'));
    const before=calls.length;
    await page.goto('http://localhost/'+entry,{waitUntil:'domcontentloaded'});
    await page.locator('#point-friendship-modal').waitFor({state:'visible'});
    assert.equal(await page.evaluate(()=>__pages.includes('home')),false);
    assert.equal(calls.length,before,'not a friend: no member or activity API, even with marker');
    await page.getByRole('button',{name:'已加入，繼續進入',exact:true}).click();
    await page.getByText('尚未確認加入，請先加入官方帳號後再按一次。',{exact:true}).waitFor();
    assert.equal(calls.length,before);
    await page.evaluate(()=>sessionStorage.setItem('fixture-friend','1'));
    await page.getByRole('button',{name:'已加入，繼續進入',exact:true}).click();
    await page.getByRole('button',{name:'我要報名',exact:true}).waitFor({timeout:7000});
    assert.deepEqual(calls.slice(before).map(c=>c.action),['checkUser','getActivityById']);
    assert.equal(await page.locator('#my-act-detail-content h3').textContent(),activity.activityName);
    assert.equal(await page.evaluate(()=>currentUser.isRegistered),false);
    assert.equal(await page.evaluate(()=>__pages.includes('home')),false);
    assert.ok(await page.evaluate(()=>__friendReads>=1),'returned page rechecks real friendship');
    const returned=new URL(documents.at(-1));
    assert.equal(returned.origin,'http://localhost');assert.equal(returned.searchParams.get('activityId'),id);
    assert.equal(returned.searchParams.get('net'),'admin');assert.equal(returned.searchParams.get('ref'),ref);
    assert.equal(returned.searchParams.get('via'),'a');assert.equal(returned.searchParams.get('point_friend'),'1');
    assert.deepEqual([...returned.searchParams.keys()].sort(),['activityId','net','point_friend','ref','via']);
  }
  assert.ok(calls.every(x=>['checkUser','getActivityById','getPublicActivities','getMyActivities','listPersonalTasks'].includes(x.action)),'opening pages never writes');
  const signup=page.getByRole('button',{name:'我要報名',exact:true});
  await signup.click();await page.locator('#activity-registration-modal').waitFor({state:'visible'});
  assert.equal(await page.locator('#activity-reg-name').inputValue(),'合成會員');
  for(const width of [320,390,1440]){
    await page.setViewportSize({width,height:660});
    await page.getByRole('button',{name:'註冊並報名',exact:true}).click({trial:true});
    await page.getByRole('button',{name:'關閉報名資料',exact:true}).click({trial:true});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:join(out,`signup-${width}.png`),fullPage:true});
  }
  await page.getByRole('button',{name:'取消',exact:true}).click();assert.ok(!calls.some(c=>c.action==='registerUser'));
  await signup.click();await page.locator('#activity-reg-name').fill('報名測試');await page.locator('#activity-reg-phone').fill('0912-345-678');
  await page.getByRole('button',{name:'註冊並報名',exact:true}).click();assert.ok(!calls.some(c=>c.action==='registerUser'),'explicit consent required');
  await page.locator('#activity-reg-agree').check();registrationFailure=true;
  await page.getByRole('button',{name:'註冊並報名',exact:true}).click();
  await page.locator('#activity-registration-modal [data-error]').filter({hasText:'合成註冊失敗'}).waitFor();assert.ok(!calls.some(c=>c.action==='joinActivity'));
  registrationFailure=false;registrationTimeout=true;
  await page.getByRole('button',{name:'註冊並報名',exact:true}).click();
  await page.locator('#activity-registration-modal [data-error]').filter({hasText:'合成回應逾時'}).waitFor();
  assert.ok(!calls.some(c=>c.action==='joinActivity'));
  const registrationsSent=calls.filter(c=>c.action==='registerUser').length;
  registrationTimeout=false;joinFailure=true;
  await page.getByRole('button',{name:'註冊並報名',exact:true}).click();
  await page.locator('#activity-registration-modal').waitFor({state:'detached'});
  await page.waitForFunction(()=>document.body.textContent.includes('會員資料已確認，但活動報名未完成'));
  assert.equal(calls.filter(c=>c.action==='registerUser').length,registrationsSent,'retry reads created member, no duplicate signup');
  joinFailure=false;await signup.click();await page.getByRole('button',{name:'返回報名資料',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>currentPage),'my-act-detail');assert.equal(await page.locator('#my-act-detail-content h3').textContent(),activity.activityName);
  assert.equal(await page.evaluate(()=>__pages.includes('home')),false);
  assert.equal(calls.filter(c=>c.action==='registerUser').length,registrationsSent);
  const completeDm=await page.getByAltText('活動 DM').boundingBox();assert.ok(Math.abs(completeDm.height/completeDm.width-1.5)<0.01);
  await page.evaluate(()=>applyStoreSettingsToHome({siteName:'AI工坊',networkId:currentNetworkId}));assert.equal(await page.locator('#header-site-name').textContent(),'AI商脈');
  await page.evaluate(()=>applyStoreSettingsToHome({siteName:'租戶自訂',networkId:currentNetworkId}));assert.equal(await page.locator('#header-site-name').textContent(),'租戶自訂');
  // Homepage series CTA routes into the real detail selector, never a direct signup.
  // Homepage public cards must be platform-visible after direct-entry scope is left.
  activity.visibility='platform';activity.isBatch=true;activity.batches=[{activityId:id+'_B01',batchName:'上午梯次',startTime:'2026-10-01 10:00',price:100,status:'上架'},
    {activityId:id+'_B02',batchName:'晚間梯次',startTime:'2026-10-01 19:00',price:200,status:'上架'},
    {activityId:id+'_B03',batchName:'已下架梯次',status:'下架',price:100}];
  await page.evaluate(async()=>{await window.loadUserActivities();window.homeActivityFilter='全部';window.renderHomeActivities();window.goPage('home',true);});
  const cards=page.locator('#user-activities-list');
  assert.equal(await cards.getByRole('button',{name:'選擇梯次',exact:true}).count(),1);
  assert.equal(await cards.getByRole('button',{name:'報名',exact:true}).count(),1);
  for(const width of [320,390,1440]) {
    await page.setViewportSize({width,height:844});
    assert.deepEqual((await filters.getByRole('button').allTextContents()).slice(0,2),['我的報名','全部']);
    const allBox=await filters.getByRole('button',{name:'全部',exact:true}).boundingBox();
    const mineBox=await filters.getByRole('button',{name:'我的報名',exact:true}).boundingBox();
    assert.ok(mineBox.x<allBox.x&&mineBox.x>=0&&Math.abs(mineBox.y-allBox.y)<1&&allBox.x+allBox.width<=width,'shortcut leftmost before all, both on screen');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await filters.screenshot({path:join(out,`registration-tab-${width}.png`)});
    assert.ok(await cards.getByRole('button',{name:'選擇梯次',exact:true}).evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    await cards.screenshot({path:join(out,`series-home-${width}.png`)});
  }
  const beforeEntry=calls.length;
  holdActivity=true;releaseActivity=null;
  await cards.getByRole('button',{name:'選擇梯次',exact:true}).click();
  await page.getByText('讀取梯次中…',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>currentPage),'my-act-detail');
  await page.getByRole('button',{name:'我要報名',exact:true}).click();
  await page.waitForFunction(()=>document.body.textContent.includes('梯次尚未載入完成，請稍候或按「重新讀取梯次」'));
  assert.deepEqual(calls.slice(beforeEntry).map(c=>c.action),['getActivityById']);
  assert.ok(releaseActivity);releaseActivity();
  await page.waitForFunction(()=>document.getElementById('activity-batch-choices')?.dataset.ready==='true');
  assert.equal(await page.locator('#activity-batch-choices input').count(),2);
  const beforeJoin=calls.filter(c=>c.action==='joinActivity').length;
  await page.getByRole('button',{name:'我要報名',exact:true}).click();assert.equal(calls.filter(c=>c.action==='joinActivity').length,beforeJoin);
  // Let the asserted transient errors expire normally before the layout evidence.
  await page.waitForTimeout(3400);
  for(const width of [320,390,1440]) {await page.setViewportSize({width,height:844});await page.locator('#activity-batch-choices').scrollIntoViewIfNeeded();
    assert.ok(await page.locator('#activity-batch-choices').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    await page.screenshot({path:join(out,`series-${width}.png`)});}
  await page.locator('#activity-batch-choices input').nth(0).check();await page.locator('#activity-batch-choices input').nth(1).check();
  // A cached homepage onclick may still call joinPublicActivity. Hidden checked dates cannot submit.
  await page.evaluate(()=>window.goPage('home',true));
  failActivity=true;
  const beforeCachedEntry=calls.length;
  await page.evaluate(id=>window.joinPublicActivity(id,document.querySelector('#user-activities-list button')),id);
  await page.getByRole('button',{name:'重新讀取梯次',exact:true}).waitFor();
  assert.deepEqual(calls.slice(beforeCachedEntry).map(c=>c.action),['getActivityById']);
  assert.equal(await page.evaluate(()=>currentPage),'my-act-detail');
  assert.equal(await page.locator('#activity-batch-choices input').count(),0);
  await page.getByRole('button',{name:'我要報名',exact:true}).click();
  assert.equal(calls.filter(c=>c.action==='joinActivity').length,beforeJoin);
  failActivity=false;
  await page.getByRole('button',{name:'重新讀取梯次',exact:true}).click();
  await page.waitForFunction(()=>document.getElementById('activity-batch-choices')?.dataset.ready==='true');
  assert.equal(await page.locator('#activity-batch-choices input:checked').count(),0);
  await page.locator('#activity-batch-choices input').nth(0).check();await page.locator('#activity-batch-choices input').nth(1).check();
  await page.getByRole('button',{name:'我要報名',exact:true}).click();
  await page.waitForFunction(()=>window.currentPage==='my-act-detail' && document.querySelector('#my-act-detail-content h3')?.textContent.includes('上午梯次'));
  assert.match(await page.locator('#my-act-detail-content').textContent(),/2026.*10.*01.*10:00/);
  assert.deepEqual(calls.filter(c=>c.action==='joinActivity').at(-1).payload.batchIds,[id+'_B01',id+'_B02']);
  assert.equal(calls.filter(c=>c.action==='joinActivity').at(-1).payload.activityId,id);
  assert.equal(calls.filter(c=>c.action==='joinActivity').at(-1).payload.networkId,'admin');
  // Keep the member activity/course engine separate; use its real authenticated read-only modal.
  await page.addStyleTag({content:await readAsset('css/member-hosted-events.css')});
  await page.addScriptTag({content:await readAsset('js/modules/member-event-dm.js')});
  await page.addScriptTag({content:await readAsset('js/modules/member-hosted-events.js')});
  await page.addScriptTag({content:await readAsset('js/modules/unified-activity-publishing.js')});
  await page.evaluate(()=>window.goPage('home',true));
  const writesBeforeShortcut=calls.filter(c=>['joinActivity','registerUser'].includes(c.action)).length;
  for(const width of [320,390,1440]) {
    await page.setViewportSize({width,height:844});
    await filters.getByRole('button',{name:'我的報名',exact:true}).click();
    await page.locator('#home-member-registration-link').click();
    const dialog=page.getByRole('dialog',{name:'會員辦活動',exact:true});
    await dialog.getByText('已報名會員課程',{exact:true}).waitFor();
    assert.equal(await dialog.getByRole('button',{name:'我的報名',exact:true}).getAttribute('aria-pressed'),'true');
    assert.equal(await dialog.locator('.me-card').count(),2);
    assert.ok((await dialog.locator('.me-card').allTextContents()).every(text=>text.includes('已報名')));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:join(out,`member-history-${width}.png`),fullPage:true});
    await dialog.getByRole('button',{name:'關閉會員活動',exact:true}).click();
    assert.equal(await page.locator('#activity-records-panel').isVisible(),true);
    assert.equal(await page.locator('#home-member-registration-link').count(),1);
    await page.getByRole('button',{name:'返回',exact:true}).first().click();
    await page.waitForFunction(()=>window.currentPage==='home');
  }
  assert.equal(calls.filter(c=>['joinActivity','registerUser'].includes(c.action)).length,writesBeforeShortcut,'shortcuts never register');
  assert.ok(memberReads.length>=3,'real member overview API, authenticated synthetic fixture');
  // Hosting cards expose the existing owner-only roster, even for ended/cancelled events.
  for(const width of [320,390,1440]){
    await page.setViewportSize({width,height:844});await page.evaluate(()=>window.openMemberEvents('hosting'));
    const dialog=page.getByRole('dialog',{name:'會員辦活動',exact:true});await dialog.getByText('我的已結束活動',{exact:true}).waitFor();
    assert.equal(await dialog.getByRole('button',{name:'報名名冊',exact:true}).count(),2);
    await page.screenshot({path:join(out,`hosting-${width}.png`),fullPage:true});
    await dialog.locator('.me-card').filter({hasText:'我的已結束活動'}).getByRole('button',{name:'報名名冊',exact:true}).click();
    await dialog.getByText('最新來賓',{exact:true}).waitFor();assert.match(await dialog.textContent(),/有效報名 2.*已核銷 1.*未到 1.*已取消 1/);
    assert.deepEqual(await dialog.locator('.me-card strong').allTextContents(),['最新來賓','已到場來賓']);
    await page.screenshot({path:join(out,`roster-${width}.png`),fullPage:true});
    await dialog.getByRole('button',{name:'下一頁',exact:true}).click();await dialog.getByText('取消的來賓',{exact:true}).waitFor();
    await dialog.getByRole('button',{name:'重新整理名單',exact:true}).click();await dialog.getByText('取消的來賓',{exact:true}).waitFor();
    await dialog.getByRole('button',{name:'上一頁',exact:true}).click();await dialog.getByText('最新來賓',{exact:true}).waitFor();
    await dialog.getByRole('button',{name:'開啟核銷掃描器',exact:true}).click();await dialog.getByText('開始掃描',{exact:true}).waitFor();
    await dialog.getByRole('button',{name:'‹ 返回',exact:true}).click();await dialog.getByText('最新來賓',{exact:true}).waitFor();
    await dialog.getByRole('button',{name:'‹ 返回',exact:true}).click();await dialog.getByText('我的已結束活動',{exact:true}).waitFor();
    assert.equal(await dialog.getByRole('button',{name:'我辦的活動',exact:true}).getAttribute('aria-pressed'),'true');
    await dialog.getByRole('button',{name:'活動列表',exact:true}).click();await dialog.getByText('目前沒有紀錄',{exact:true}).waitFor();
    assert.equal(await dialog.getByRole('button',{name:'報名名冊',exact:true}).count(),0);
    await dialog.getByRole('button',{name:'我的報名',exact:true}).click();await dialog.getByText('已報名會員課程',{exact:true}).waitFor();
    assert.equal(await dialog.getByRole('button',{name:'報名名冊',exact:true}).count(),0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await dialog.getByRole('button',{name:'關閉會員活動',exact:true}).click();
  }
  await page.setViewportSize({width:390,height:844});await page.evaluate(()=>window.openMemberEvents('hosting'));
  const hostDialog=page.getByRole('dialog',{name:'會員辦活動',exact:true});await hostDialog.getByText('我的已結束活動',{exact:true}).waitFor();
  emptyRoster=true;await hostDialog.locator('.me-card').first().getByRole('button',{name:'報名名冊',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.me-body')?.textContent.includes('尚無報名'));
  assert.match(await hostDialog.textContent(),/有效報名 0.*已核銷 0.*未到 0.*已取消 0/);
  await hostDialog.getByRole('button',{name:'‹ 返回',exact:true}).click();await hostDialog.getByText('我的已結束活動',{exact:true}).waitFor();
  emptyRoster=false;failRoster=true;await hostDialog.locator('.me-card').first().getByRole('button',{name:'報名名冊',exact:true}).click();await hostDialog.getByText('僅本場主辦可查看',{exact:true}).waitFor();
  assert.equal(await hostDialog.getByText('最新來賓',{exact:true}).count(),0);failRoster=false;
  assert.equal(memberWrites.length,0,'viewing records/scanner/calendar does not publish or redeem');
  // The hosting list opens the publisher directly, independently of private history.
  const historyBefore=calls.filter(c=>c.action==='getMyActivities').length;
  await hostDialog.getByRole('button',{name:'＋ 辦活動',exact:true}).click();
  const publishingForm=hostDialog.locator('form.me-form');await publishingForm.waitFor();
  assert.equal(calls.filter(c=>c.action==='getMyActivities').length,historyBefore);
  assert.equal(memberWrites.length,0);
  for(const width of [320,390,1440]){await page.setViewportSize({width,height:844});assert.equal(await publishingForm.isVisible(),true);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:join(out,`hosting-draft-${width}.png`),fullPage:true});}
  await hostDialog.getByRole('button',{name:'關閉會員活動',exact:true}).click();
  holdHistory=true;
  const historyStarted=new Promise(resolve=>{historyHeld=resolve;});
  await page.evaluate(()=>{window.goPage('my-activities');});
  await page.waitForFunction(()=>document.getElementById('my-activities-list')?.textContent.includes('載入中'));
  await historyStarted;
  assert.ok(releaseHistory);assert.equal(calls.filter(c=>c.action==='getMyActivities').length,historyBefore+1);
  releaseHistory();await page.waitForFunction(title=>document.getElementById('my-activities-list')?.textContent.includes(title),registrations[0].activityName);
  await page.evaluate(()=>{window.toggleAgendaForm(false);window.personalAgendaMonth=new Date(2026,9,1);window.selectPersonalAgendaDate('2026-10-08');});
  await page.getByText('我的已結束活動',{exact:true}).waitFor();assert.equal(await page.getByText('我的已取消活動',{exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>personalAgendaTasks.filter(r=>r.taskId==='50145127-cc64-4611-a19d-01978f26bcf2').length),1);
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:join(out,'calendar-history-390.png'),fullPage:true});
  // Explicit create still reviews dates and visibility before any synthetic write, then projects once.
  await page.addStyleTag({content:await readAsset('css/activity-visibility.css')});await page.addScriptTag({content:await readAsset('js/modules/activity-visibility.js')});
  await page.evaluate(()=>window.toggleAgendaForm(true));
  const agendaType=page.getByRole('combobox',{name:'辦活動類型',exact:true});
  const agendaDm=page.locator('#personal-agenda-form .me-dm-import');
  await agendaType.waitFor();
  assert.equal(await agendaType.inputValue(),'');
  assert.deepEqual(await agendaType.locator('option').allTextContents(),['個人行程（私人）','活動','課程','交流聯誼','其他']);
  assert.equal(await agendaDm.isVisible(),false);
  for(const width of [320,390,1440]){
    await page.setViewportSize({width,height:844});
    const box=await agendaType.boundingBox();assert.ok(box&&box.height>=44&&box.x+box.width<=width);
  }
  await page.setViewportSize({width:390,height:844});
  await agendaType.selectOption('課程');assert.equal(await agendaDm.isVisible(),true);
  await agendaType.selectOption('');assert.equal(await agendaDm.isVisible(),false);
  assert.equal(await page.locator('#agenda-related').isEnabled(),true);
  await page.getByRole('button',{name:'儲存行程',exact:true}).waitFor();
  await agendaType.selectOption('交流聯誼');assert.equal(await page.locator('#agenda-related').isEnabled(),false);
  await page.locator('#personal-agenda-form [data-host-quota]').filter({hasText:'未結束活動 0／2 場'}).waitFor();
  await page.screenshot({path:join(out,'agenda-type-dropdown-390.png'),fullPage:true});
  await page.locator('#agenda-title').fill('新辦活動日曆測試');
  await page.locator('#agenda-start').fill('2027-10-15T14:30');await page.locator('#agenda-end').fill('2027-10-15T16:00');
  await page.locator('#agenda-location').fill('合成會議室');await page.locator('#agenda-notes').fill('平台活動草稿與行事曆投影測試');
  await page.getByRole('button',{name:'確認活動草稿',exact:true}).click();
  const reviewDialog=page.getByRole('dialog',{name:'確認活動草稿',exact:true});await reviewDialog.waitFor();assert.equal(await reviewDialog.locator('[name=startsAt]').inputValue(),'2027-10-15T14:30');
  assert.equal(await reviewDialog.locator('[name=category]').inputValue(),'交流聯誼');
  await reviewDialog.getByRole('button',{name:'交流聯誼',exact:true}).waitFor();
  assert.equal(memberWrites.length,0);await reviewDialog.getByRole('button',{name:'確認發布活動',exact:true}).click();
  const visibility=page.getByRole('dialog',{name:'是否公開這個活動？',exact:true});await visibility.waitFor();
  await visibility.getByRole('button',{name:'取消，返回修改',exact:true}).click();assert.equal(memberWrites.length,0);
  await reviewDialog.getByRole('button',{name:'確認發布活動',exact:true}).click();await visibility.waitFor();
  await visibility.locator('[data-scope=platform]').click();await page.locator('.me-dialog h2').filter({hasText:'新辦活動日曆測試'}).waitFor();
  assert.equal(memberWrites.length,1);assert.ok(!calls.some(c=>c.action==='savePersonalTask'),'one event, no private duplicate');
  await page.getByRole('button',{name:'關閉會員活動',exact:true}).click();
  await page.evaluate(()=>{window.personalAgendaMonth=new Date(2027,9,1);window.selectPersonalAgendaDate('2027-10-15');});
  await page.getByText('新辦活動日曆測試',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>personalAgendaTasks.filter(r=>r.taskId==='c33c4f2d-1a1b-434b-9622-21a3dc0df63c').length),1);
  assert.ok(await page.locator('#personal-agenda-calendar-grid button').filter({hasText:/^15$/}).locator('i').count());
  await page.screenshot({path:join(out,'calendar-created-390.png'),fullPage:true});
  await page.evaluate(()=>window.toggleAgendaForm(true));
  assert.equal(await agendaType.inputValue(),'');
  calendarHostingAllowed=false;
  await page.evaluate(()=>window.loadPersonalAgenda());
  await agendaType.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'儲存行程',exact:true}).waitFor();
  assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
  console.log(JSON.stringify({result:'PASS',liveAssets,assets:[...assetReads.keys()],widths:[320,390,1440],apis:[...new Set(calls.map(x=>x.action))],productionWrites:0,automaticWrites:0,myRegistrationShortcut:true,memberActivityAndCourseHistory:true,hostingCalendarNavigation:true,hostingRosterAndReturn:true,endedCalendarHistory:true,syntheticExplicitHostPublish:true,homepageSeriesSelection:true,seriesLoadingAndRetry:true,hiddenChoicesCannotSubmit:true,syntheticExplicitSignup:true,screenshots:out}));
} catch(error) {
  console.error(JSON.stringify({state:await page.evaluate(()=>({page:window.currentPage,choices:document.getElementById('activity-batch-choices')?.textContent,records:document.getElementById('my-activities-list')?.textContent,agenda:document.getElementById('personal-agenda-list')?.textContent})),calls:calls.slice(-8).map(c=>c.action),memberReads:memberReads.slice(-8),memberWrites,errors,blocked}));
  await page.screenshot({path:join(out,'failure.png'),fullPage:true});
  throw error;
} finally {await browser.close();}
