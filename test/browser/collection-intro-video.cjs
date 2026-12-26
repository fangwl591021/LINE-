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
          body:`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/css/home-discovery-20261110.css"><style>*{box-sizing:border-box}body{margin:0}.hidden,[hidden]{display:none!important}.flex{display:flex}.relative{position:relative}</style><body class="home-page"><div id="page-home">${home}</div>${collection}<script src="/js/modules/home-discovery-20261110.js"></script></body>`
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
      assert.equal(videoRequests,0,'hidden collection must not download its video');
      await page.evaluate(()=>{
        document.getElementById('page-home').classList.add('hidden');
        document.getElementById('page-card').classList.remove('hidden');
        document.body.classList.remove('home-page');
      });
      await page.waitForFunction(()=>{const v=document.getElementById('collection-film-play');return v.currentTime>.15&&!v.paused;},null,{timeout:10000});
      assert.equal(await homePlayer.evaluate(v=>v.paused),true);
      assert.deepEqual(await video.evaluate(v=>[v.videoWidth,v.videoHeight,v.muted]),[1280,720,true]);
      const frame=await video.boundingBox();
      assert.ok(Math.abs(frame.width/frame.height-16/9)<.015);
      const scan=await page.locator('#collected-card-camera-label').boundingBox();
      assert.ok(scan&&frame.y+frame.height<=scan.y,'video precedes collection controls');
      assert.equal(await page.getByRole('button',{name:'相簿上傳'}).isVisible(),true);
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
