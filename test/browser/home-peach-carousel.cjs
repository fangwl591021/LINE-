const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
const banner=html.slice(html.indexOf('      <section id="home-promo-carousel"'),html.indexOf('      <div id="home-system-ticker"'));
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--autoplay-policy=no-user-gesture-required']});
 try{
  for(const width of [320,390,1280]){
   const page=await browser.newPage({viewport:{width,height:850},hasTouch:width<600});
   await page.route('https://home.test/**',async route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:`<!doctype html><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/css/home-discovery-20261110.css"><body class="home-page"><div id="page-home">${banner}</div><script>window.openStoreShop=(...args)=>{window.lastShop=args};</script><script src="/js/modules/home-discovery-20261110.js"></script></body>`});
    return route.fulfill({path:'.'+url.pathname});
   });
   if(width===320)await page.addInitScript(()=>{
     const native=HTMLMediaElement.prototype.play;
     HTMLMediaElement.prototype.play=function(){
       if(!this.muted&&!this.dataset.blocked){this.dataset.blocked='1';return Promise.reject(new DOMException('Tap required','NotAllowedError'));}
       return native.call(this);
     };
   });
   await page.goto('https://home.test/');
   const video=page.locator('#home-film-play');
   const advancing=()=>page.waitForFunction(()=>{const v=document.querySelector('video');return !v.paused&&v.currentTime>0.15;},null,{timeout:8000});
   await advancing();
   const frame=await video.boundingBox();
   assert.ok(Math.abs(frame.width/frame.height-16/9)<0.01);
   assert.deepEqual(await video.evaluate(v=>[v.videoWidth,v.videoHeight,v.muted]),[1280,720,width===320]);
   await page.click('#home-film-sound');
   assert.equal(await video.evaluate(v=>v.muted),width!==320);
   await page.evaluate(()=>document.querySelector('#page-home').classList.add('hidden'));
   await page.waitForFunction(()=>document.querySelector('video').paused);
   await page.evaluate(()=>document.querySelector('#page-home').classList.remove('hidden'));
   await advancing();
   assert.equal(await video.evaluate(v=>v.muted),width!==320);
   await video.evaluate(v=>v.pause());
   await page.click('#home-mall-banner');
   assert.equal(await page.evaluate(()=>window.lastShop[3]),'partners');
   await page.close();
   console.log('PASS',width,'autoplay, 16:9, volume, pause, return and storefront');
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
