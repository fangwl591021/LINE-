import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright');
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const root=new URL('../../',import.meta.url), index=read('index.html');
const section=index.slice(index.indexOf('<div id="page-exchange-zone"'),index.indexOf('<!-- ==================== 合作店家目錄'));
const configStart=index.indexOf('tailwind.config');
const config=index.slice(index.lastIndexOf('<script>',configStart),index.indexOf('</script>',configStart)+9);
const fonts=(index.match(/<link[^>]+href="https:\/\/fonts.googleapis.com[^>]+>/g)||[]).join('');
const html=`<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="https://cdn.tailwindcss.com?plugins=forms,container-queries"></script>${config}${fonts}${(index.match(/<style[\s\S]*?<\/style>/g)||[]).join('')}<link rel="stylesheet" href="/css/styles.css"><link rel="stylesheet" href="/css/exchange-zone.css"><body>${section}<script src="/js/modules/exchange-zone.js"></script></body></html>`;
const tailwind=await (await fetch('https://cdn.tailwindcss.com?plugins=forms,container-queries')).text();
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 for(const width of [390,1000]){
  const page=await browser.newPage({viewport:{width,height:950},hasTouch:width===390});
  const errors=[];let uploads=0,failUpload=false,posterBytes,posterTries=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://cdn.tailwindcss.com**',route=>route.fulfill({contentType:'application/javascript',body:tailwind}));
  await page.route('https://exchange.test/**',async route=>{
   const path=new URL(route.request().url()).pathname;
   if(path==='/v1/exchange-zone/media'){
    assert.equal(route.request().headers()['authorization'],'Bearer synthetic-token');
    const posterFor=new URL(route.request().url()).searchParams.get('posterFor');
    if(posterFor){
     assert.equal(posterFor,'exchange-media/video.mp4');
     assert.equal(route.request().headers()['content-type'],'image/jpeg');
     posterBytes=route.request().postDataBuffer();assert.equal(posterBytes.readUInt16BE(0),0xffd8);
     if(++posterTries===1)return route.fulfill({status:503,json:{success:false}});
     return route.fulfill({status:201,json:{success:true,poster:'https://exchange.test/'+posterFor+'.poster.jpg'}});
    }
    uploads++;
    if(failUpload){failUpload=false;return route.fulfill({status:503,json:{success:false,error:'合成上傳失敗'}});}
    const type=route.request().headers()['content-type']==='video/mp4'?'video':'image';
    const key=type==='video'?'exchange-media/video.mp4':'exchange-media/photo.webp';
    return route.fulfill({status:201,json:{success:true,media:{key,type,url:'https://exchange.test/'+key}}});
   }
   if(path==='/exchange-media/video.mp4.poster.jpg')return route.fulfill({contentType:'image/jpeg',body:posterBytes});
   if(path==='/exchange-media/photo.webp')return route.fulfill({contentType:'image/webp',body:readFileSync(new URL('assets/home-explore-16x9.webp',root))});
   if(path==='/exchange-media/video.mp4')return route.fulfill({contentType:'video/mp4',body:readFileSync(new URL('assets/card-collection-intro-v1.mp4',root))});
   if(path==='/')return route.fulfill({contentType:'text/html',body:html});
   const mime=path.endsWith('.css')?'text/css':path.endsWith('.js')||path.endsWith('.mjs')?'text/javascript':path.endsWith('.webp')?'image/webp':path.endsWith('.mp4')?'video/mp4':'application/octet-stream';
   try{return route.fulfill({contentType:mime,body:readFileSync(new URL(path.slice(1),root))});}catch{return route.fulfill({status:404,body:''});}
  });
  await page.addInitScript(()=>{
   window.currentUserProfile={userId:'synthetic-owner'};window.Config={WORKER_URL:'https://exchange.test/'};window.liff={isLoggedIn:()=>true,getAccessToken:()=> 'synthetic-token'};
   window.toasts=[];window.showToast=text=>window.toasts.push(text);window.appConfirm=async()=>true;
   const access={mode:'open',allowed:true,canPublish:true,publishCost:10,contactTags:['合作邀約','商品服務']};
   window.posts=[{postHandle:'sample',title:'店家好康｜一起探索好店',body:'分享在地好店與會員專屬好康。\n歡迎對商品有興趣的朋友交流。',author:{name:'示範店家'},publishedAt:'2026-12-26T10:00:00Z',contactTags:['商品服務'],media:[{type:'image',url:'https://exchange.test/assets/home-explore-16x9.webp'},{type:'image',url:'https://exchange.test/assets/card-collection-intro-v1.webp'},{type:'video',url:'https://exchange.test/exchange-media/video.mp4'}],couponAvailable:true,couponTitle:'會員體驗折抵券',couponStatus:'available',coupon:{title:'會員體驗折抵券',description:'到店消費享優惠',expiresAt:'2099-12-31',canRedeem:true},canEdit:false,likeCount:3}];
   window.writes=[];window.fetchAPI=async(action,payload)=>{
    if(action==='getExchangeZoneAccess')return{success:true,access,cardIssue:payload.checkOwnCard&&!window.cardReady?'REVIEW_REQUIRED':''};
    if(action==='reviewCardSafety'&&payload.reviewOwnExchangeCard){
     if(!window.tried){window.tried=true;return {success:false,error:'暫時無法驗證審核結果'};}
     window.cardReady=true;return {exchangeCardReady:true};
    }
    if(payload.toggleLike&&!window.cardReady)return{success:false,error:'本人名片尚未通過 AI 審核；通過後即可開始交流'};
    if(action==='listExchangeZonePosts')return{success:true,access,posts:window.posts.filter(p=>!payload.ownOnly||p.canEdit)};
    if(action==='getExchangeZonePost')return{success:true,post:window.posts.find(p=>p.postHandle===payload.postHandle)};
    if(action==='publishExchangeZonePost'||action==='updateExchangeZonePost'){
     window.writes.push({action,payload});
     const post={postHandle:'new',title:payload.title,body:payload.body,author:{name:'合成作者'},publishedAt:'2026-12-26T10:00:00Z',contactTags:payload.contactTags,canEdit:true,cardAvailable:false,media:payload.media.map(m=>({...m,url:'https://exchange.test/'+m.key,poster:m.type==='video'?'https://exchange.test/'+m.key+'.poster.jpg':undefined})),couponAvailable:!!payload.coupon?.enabled,couponTitle:payload.coupon?.title,couponStatus:'available',coupon:payload.coupon?.enabled?{...payload.coupon,isOwner:true,canRedeem:false}:null};
     window.posts=[post,...window.posts.filter(p=>p.postHandle!=='new')];return {success:true,postHandle:'new',chargedPoints:action==='publishExchangeZonePost'?10:0,aiReview:{passed:true}};
    }
    return {success:true};
   };
  });
  await page.goto('https://exchange.test/');await page.waitForFunction(()=>typeof window.openExchangeZone==='function');await page.evaluate(()=>window.openExchangeZone());
  await page.locator('[data-exchange-post-handle="sample"] .exchange-wall-copy').waitFor();
  assert.equal(await page.locator('#exchange-tab-public').textContent(),'動態牆');
  const tutorial=page.locator('#exchange-wall-tutorial');
  const playing=()=>page.waitForFunction(()=>{const v=document.querySelector('#exchange-wall-tutorial');return !v.paused&&v.currentTime>0;},null,{timeout:8000});
  await playing();
  assert.ok(await tutorial.evaluate(v=>{
   const r=v.getBoundingClientRect();
   return v.muted&&v.playsInline&&v.controls&&v.videoWidth===1280&&v.videoHeight===720&&
    Math.abs(r.width/r.height-16/9)<.01&&r.top>=document.querySelector('#exchange-zone-title').getBoundingClientRect().bottom&&
    r.bottom<=document.querySelector('#exchange-zone-compose-button').getBoundingClientRect().top;
  }));
  await page.locator('#exchange-tab-mine').click();
  await tutorial.waitFor({state:'hidden'});
  assert.ok(await tutorial.evaluate(v=>v.paused));
  await page.locator('#exchange-tab-public').click();
  await playing();
  await page.locator('#exchange-zone-feed').evaluate(el=>el.scrollTop=el.scrollHeight);
  await page.waitForFunction(()=>document.querySelector('#exchange-wall-tutorial').paused,null,{timeout:3000});
  await page.locator('#exchange-zone-feed').evaluate(el=>el.scrollTop=0);
  console.log('PASS wall tutorial',width,'muted inline playback, placement, tab switching, scroll pause');
  assert.equal(await page.locator('.exchange-wall-photos img').count(),2);assert.equal(await page.locator('.exchange-wall-media video').getAttribute('preload'),'none');
  assert.equal(await page.locator('.exchange-wall-coupon').count(),1);
  const copy=page.locator('[data-exchange-post-handle="sample"] .exchange-wall-copy');
  const lineCount=el=>el.getBoundingClientRect().height/parseFloat(getComputedStyle(el).lineHeight);
  assert.ok(await copy.evaluate(lineCount)<10);
  const originalBody=await copy.textContent();
  for(const body of [Array.from({length:15},(_,i)=>'第'+(i+1)+'行').join('\n'),'歡迎參加交流活動，一起認識好夥伴。'.repeat(40)]){
   await page.evaluate(async body=>{window.posts[0].body=body;await window.loadExchangeZone();},body);
   assert.ok(Math.abs(await copy.evaluate(lineCount)-10)<0.1);
   await page.locator('[data-exchange-post-handle="sample"] footer [data-wall-open]').click();
   const detail=page.locator('#exchange-zone-drawer-content article').first();
   assert.equal(await detail.textContent(),body);
   assert.ok(await detail.evaluate(lineCount)>10);
   await page.locator('#exchange-zone-drawer-close').click();
   await page.locator('#exchange-zone-drawer').waitFor({state:'hidden'});
  }
  await page.evaluate(async body=>{window.posts[0].body=body;await window.loadExchangeZone();},originalBody);
  await page.locator('.exchange-wall-coupon').click();await page.locator('[data-exchange-coupon-detail]').waitFor();await page.locator('#exchange-zone-drawer-close').click();await page.locator('#exchange-zone-drawer').waitFor({state:'hidden'});
  await page.locator('#exchange-zone-compose-button').click();await page.locator('#exchange-zone-compose-form').waitFor();await page.locator('[name="couponEnabled"]').waitFor();
  await page.locator('[name="title"]').fill('合成媒體貼文');await page.locator('[name="body"]').fill('合成測試可同時上架圖片、影片、文案與優惠券。');
  await page.locator('[data-media-input]').setInputFiles([{name:'test.webp',mimeType:'image/webp',buffer:readFileSync(new URL('assets/home-explore-16x9.webp',root))},{name:'test.mp4',mimeType:'video/mp4',buffer:readFileSync(new URL('assets/card-collection-intro-v1.mp4',root))}]);
  assert.equal(await page.locator('[data-media-preview] .exchange-media-preview').count(),2);
  await page.locator('[name="couponEnabled"]').check();await page.locator('[name="couponTitle"]').fill('測試優惠券');await page.locator('[name="couponDescription"]').fill('合成測試優惠');await page.locator('[name="couponExpiresAt"]').fill('2099-12-31');
  const review=page.locator('[data-review-own-card]');
  await review.waitFor();assert.ok(await page.locator('#exchange-zone-publish-button').isDisabled());
  await review.click();await page.getByText('暫時無法驗證審核結果').waitFor();
  assert.ok(await page.locator('#exchange-zone-publish-button').isDisabled());
  await review.click();await page.getByText('名片 AI 審核已通過').waitFor();
  assert.equal(await page.locator('[name="title"]').inputValue(),'合成媒體貼文');
  assert.equal(await page.locator('[data-media-preview] .exchange-media-preview').count(),2);
  assert.equal(await page.evaluate(()=>window.writes.length),0);assert.equal(uploads,0);
  await page.waitForFunction(()=>document.querySelector('[data-media-preview] video')?.poster.startsWith('data:image/jpeg;base64,'));
  failUpload=true;await page.locator('#exchange-zone-publish-button').click();await page.locator('#exchange-zone-compose-error').waitFor();assert.equal(await page.evaluate(()=>window.writes.length),0);
  await page.locator('#exchange-zone-publish-button').click();await page.getByText('縮圖上傳失敗，請重試，影片已保留。').waitFor();
  assert.equal(uploads,3);assert.equal(await page.evaluate(()=>window.writes.length),0);
  await page.locator('#exchange-zone-publish-button').click();await page.locator('#exchange-zone-success-close').waitFor();const [write]=await page.evaluate(()=>window.writes);
  assert.equal(write.action,'publishExchangeZonePost');assert.equal(write.payload.media.length,2);assert.equal(write.payload.coupon.title,'測試優惠券');assert.equal(uploads,3);
  await page.locator('#exchange-zone-success-close').click();await page.locator('#exchange-zone-drawer').waitFor({state:'hidden'});
  const video=page.locator('[data-exchange-post-handle="new"] video');
  assert.equal(posterTries,2);
  assert.equal(await video.evaluate(async v=>{const img=new Image();img.src=v.poster;await img.decode();return v.paused&&img.width>100&&v.poster.endsWith('.mp4.poster.jpg');}),true);
  await video.evaluate(async v=>{v.muted=true;await v.play();v.pause();});
  await page.locator('[data-exchange-post-handle="new"] [data-wall-open]').last().click();await page.locator('#exchange-zone-edit-button').waitFor();
  assert.match(await page.locator('#exchange-zone-drawer-content video').getAttribute('poster'),/poster[.]jpg$/);
  await page.locator('#exchange-zone-edit-button').click();
  assert.match(await page.locator('[data-media-preview] video').getAttribute('poster'),/poster[.]jpg$/);
  assert.equal(await page.locator('[data-media-preview] .exchange-media-preview').count(),2);await page.locator('[data-remove-media="1"]').click();
  await page.locator('#exchange-zone-publish-button').click();await page.locator('#exchange-zone-success-close').waitFor();const saved=await page.evaluate(()=>window.writes.at(-1));assert.equal(saved.action,'updateExchangeZonePost');assert.equal(saved.payload.media.length,1);assert.equal(uploads,3);assert.equal(saved.payload.coupon.title,'測試優惠券');
  await page.locator('#exchange-zone-success-close').click();await page.locator('#exchange-zone-drawer').waitFor({state:'hidden'});
  assert.ok(await page.locator('[data-exchange-post-handle="new"] .exchange-wall-photos img').isVisible());assert.deepEqual(errors,[]);
  if(process.env.EXCHANGE_WALL_SCREENSHOT&&width===390)await page.screenshot({path:process.env.EXCHANGE_WALL_SCREENSHOT});
  await page.evaluate(()=>{window.cardReady=false;});
  await page.locator('[data-exchange-like="sample"]').first().click();await review.waitFor();
  await review.click();await page.getByText('請返回貼文，再按一次讚。').waitFor();
  assert.equal(await page.evaluate(()=>window.writes.length),2);
  console.log('PASS wall',width,'upload retry, publish with mixed media/coupon, edit and remove, no re-upload');await page.close();
 }
}finally{await browser.close()}
