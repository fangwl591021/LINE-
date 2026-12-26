const {chromium}=require('playwright');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
const home=html.slice(html.indexOf('      <section id="home-promo-carousel"'),html.indexOf('      <div id="home-system-ticker"'));
const collection=html.slice(html.indexOf('    <div id="page-card"'),html.indexOf('    <div id="page-card-detail"'));
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--autoplay-policy=no-user-gesture-required']});
  try{
    for(const width of [320,390,1280]){
      const page=await browser.newPage({viewport:{width,height:844},hasTouch:width<600});
      let videoRequests=0;
      await page.route('https://collection.test/**',async route=>{
        const url=new URL(route.request().url());
        if(url.pathname==='/')return route.fulfill({
          contentType:'text/html; charset=utf-8',
          body:`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/css/tutorial-center.css"><link rel="stylesheet" href="/css/home-discovery-20261110.css"><style>*{box-sizing:border-box}body{margin:0}#app{width:100%;max-width:448px;margin:auto}#main{padding-inline:16px}#main.space-y-6>:not([hidden])~:not([hidden]){margin-block:24px 0}#home-profile-card{height:100px;margin-inline:-16px}body.home-page #page-home{margin-top:0!important}#auxiliary-panel{height:4px;border-top:1px solid #eee}#page-card{margin-top:24px}#page-card>.bg-white{padding:12px 16px}.hidden,[hidden]{display:none!important}.flex{display:flex}.relative{position:relative}</style><body class="home-page shared-front-banner-page"><div id="app"><main id="main" class="space-y-6"><div class="hidden"></div><div id="home-profile-card"></div><div id="page-home">${home}</div><div id="auxiliary-panel" hidden></div>${collection}</main></div><script src="/js/modules/home-discovery-20261110.js"></script></body>`
        });
        if(url.pathname.endsWith('card-collection-intro-v1.mp4'))videoRequests++;
        const path='.'+url.pathname;
        if(fs.existsSync(path))return route.fulfill({path});
        return route.fulfill({status:404,body:''});
      });
      await page.goto('https://collection.test/');
      const homePlayer=page.locator('#home-film-play');
      const video=page.locator('#collection-film-play');
      await page.waitForFunction(()=>document.getElementById('home-film-play').currentTime>.15);
      const homeFrame=await homePlayer.boundingBox();
      const homeHeader=await page.locator('#home-profile-card').boundingBox();
      assert.equal(videoRequests,0,'hidden collection must not download its video');
      await page.evaluate(()=>{
        document.getElementById('page-home').classList.add('hidden');
        document.getElementById('page-card').classList.remove('hidden');
        document.body.classList.remove('home-page');
        document.getElementById('auxiliary-panel').hidden=false;
      });
      await page.waitForFunction(()=>{const v=document.getElementById('collection-film-play');return v.currentTime>.15&&!v.paused;},null,{timeout:10000});
      assert.equal(await homePlayer.evaluate(v=>v.paused),true);
      assert.deepEqual(await video.evaluate(v=>[v.videoWidth,v.videoHeight,v.muted]),[1280,720,true]);
      const frame=await video.boundingBox();
      assert.ok(Math.abs(frame.width/frame.height-16/9)<.015);
      const cardHeader=await page.locator('#home-profile-card').boundingBox();
      assert.ok(Math.abs(frame.x-homeFrame.x)<1&&Math.abs(frame.width-homeFrame.width)<1,'collection video has the same side margins and width as home');
      assert.ok(Math.abs((frame.y-cardHeader.y-cardHeader.height)-(homeFrame.y-homeHeader.y-homeHeader.height))<1,'collection video has the same space after the header');
      assert.ok(Math.abs(frame.y-cardHeader.y-cardHeader.height-6)<1,'collection video starts 6px after the navigation despite the auxiliary panel');
      assert.ok(Math.abs(cardHeader.y)<1,'collection navigation begins at the top of main');
      const scan=await page.locator('#collected-card-camera-label').boundingBox();
      assert.ok(scan&&frame.y+frame.height<=scan.y,'video precedes collection controls');
      assert.equal(await page.getByRole('button',{name:'相簿上傳'}).isVisible(),true);
      const toolbar=page.locator('.collection-film-toolbar');
      const row=await toolbar.evaluate(node=>{
        const box=n=>{const {x,y,width,height}=n.getBoundingClientRect();return {x,y,width,height}};
        return {row:box(node),children:[...node.children].map(box)};
      });
      assert.equal(row.children.length,3);
      const center=r=>r.y+r.height/2;
      assert.ok(row.children.every(r=>Math.abs(center(r)-center(row.row))<1));
      assert.ok(row.children.every(r=>r.x>=row.row.x-.5&&r.x+r.width<=row.row.x+row.row.width+.5));
      assert.ok(row.children.slice(1).every(r=>r.width>=44&&r.height>=44));
      await page.click('#collection-film-sound');
      assert.equal(await video.evaluate(v=>v.muted),false);
      await page.evaluate(()=>document.getElementById('page-card').classList.add('hidden'));
      await page.waitForFunction(()=>{const v=document.getElementById('collection-film-play');return v.paused&&!v.hasAttribute('src');});
      await page.evaluate(()=>document.getElementById('page-card').classList.remove('hidden'));
      await page.waitForFunction(()=>{const v=document.getElementById('collection-film-play');return v.currentTime>.15&&!v.paused&&v.muted;},null,{timeout:10000});
      assert.equal(await page.locator('#collection-film-sound').textContent(),'開啟聲音');
      console.log('PASS',width,'only visible video loads, 16:9, scan/upload below, sound, release and muted re-entry');
      await page.close();
    }
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
