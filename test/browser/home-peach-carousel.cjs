const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
const banner=html.slice(html.indexOf('      <section id="home-promo-carousel"'),html.indexOf('      <div id="home-system-ticker"'));
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [320,390,1280]){
   const page=await browser.newPage({viewport:{width,height:850},hasTouch:width<600});
   let requests=0;
   await page.route('https://home.test/**',async route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:`<!doctype html><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/css/home-discovery-20261110.css"><body class="home-page"><div id="page-home">${banner}</div><script>window.openStoreShop=(...args)=>{window.lastShop=args};</script><script src="/js/modules/home-discovery-20261110.js"></script></body>`});
    if(url.pathname.endsWith('.mp4'))requests++;
    return route.fulfill({path:'.'+url.pathname});
   });
   await page.goto('https://home.test/');
   assert.equal(requests,0);
   const poster=await page.locator('#home-film-play').boundingBox();
   assert.ok(Math.abs(poster.width/poster.height-1020/292)<0.02);
   await page.mouse.click(poster.x+poster.width*.68,poster.y+poster.height*.83);
   assert.equal(await page.evaluate(()=>window.lastShop[3]),'partners');
   assert.equal(requests,0);
   await page.mouse.click(poster.x+poster.width*.50,poster.y+poster.height*.58);
   await page.waitForFunction(()=>document.querySelector('video').currentTime>0.15,null,{timeout:8000});
   const video=page.locator('video');
   assert.deepEqual(await video.evaluate(v=>[v.videoWidth,v.videoHeight,v.muted]),[1280,720,false]);
   await page.locator('#home-film-close').click();
   assert.equal(await video.getAttribute('src'),null);
   await page.locator('#home-film-play').click();
   await page.keyboard.press('Escape');
   await page.waitForFunction(()=>!document.querySelector('video').hasAttribute('src'));
   await page.close();
   console.log('PASS',width,'storefront, playback, close and escape');
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
