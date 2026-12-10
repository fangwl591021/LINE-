// Set CARD_CROP_TEST_VENDOR to a local copy of CropperJS 1.5.13 for offline runs.
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const root=path.resolve(__dirname,'../..');
const origin='https://fixture.test';
const vendor='https://cdnjs.cloudflare.com/ajax/libs/cropperjs/1.5.13/cropper.min.js';

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route(origin+'/',route=>route.fulfill({
      contentType:'text/html',
      body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><main></main>'
    }));
    await page.route(origin+'/js/**',route=>route.fulfill({
      contentType:'text/javascript',
      path:path.join(root,new URL(route.request().url()).pathname)
    }));
    await page.route(origin+'/legacy-front.png',route=>route.fulfill({status:404}));
    await page.goto(origin+'/');
    if(process.env.CARD_CROP_TEST_VENDOR)await page.addScriptTag({path:process.env.CARD_CROP_TEST_VENDOR});
    else await page.addScriptTag({url:vendor});
    const source=await page.evaluate(async()=>{
      await import('/js/modules/a-kaffit-card-scanner-adapter.js');
      window.Config={API_URL:location.origin};
      window.liff={getAccessToken:()=> 'LOCAL-ONLY'};
      window.currentUserProfile={userId:'LOCAL'};
      window.canEditCardRecord=()=>true;
      window.testCalls=[];
      window.fetchAPI=async(action,payload)=>{
        window.testCalls.push({action,payload});
        if(action==='uploadImageToR2')return {url:location.origin+'/cropped.png'};
        if(action==='updateCard')return {success:true,rowId:payload.rowId};
        throw Error('Unexpected API '+action);
      };
      window.openCardDetail=card=>{
        window.currentCard=card;
        document.querySelector('main').innerHTML=window.renderCollectedCardSides(card);
      };
      const canvas=document.createElement('canvas');
      canvas.width=800;canvas.height=500;
      const context=canvas.getContext('2d');
      context.fillStyle='#2a5845';
      context.fillRect(0,0,800,500);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      const beforeFetch=window.fetch;
      const imageUrl=location.origin+'/legacy-front.png';
      window.imageReads=[];
      window.fetch=async(input,options)=>{
        const url=new URL(input,location.href);
        if(url.href===imageUrl){
          window.imageReads.push({target:'legacy'});
          throw new TypeError('Failed to fetch (CORS)');
        }
        if(url.pathname==='/v1/collection-card-image'){
          window.imageReads.push({
            target:'worker',
            query:Object.fromEntries(url.searchParams),
            auth:new Headers(options.headers).get('Authorization')
          });
          return window.blockFallback?Response.json({error:'合成原圖不存在'},{status:404}):new Response(blob);
        }
        return beforeFetch(input,options);
      };
      const config={collectionImages:{front:imageUrl,back:''}};
      window.openCardDetail({rowId:'EXISTING_ONE',customConfig:JSON.stringify(config)});
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    const dialog=page.getByRole('dialog',{name:'正面圖片裁切'});
    const repair=page.locator('[data-repair-side="front"]');
    const save=dialog.locator('[data-save]');
    await repair.click();
    await dialog.locator('.cropper-container').waitFor();
    await page.waitForFunction(()=>document.querySelector('dialog [data-save]')?.disabled===false);
    assert.deepEqual(await page.evaluate(()=>window.imageReads),[
      {target:'legacy'},
      {target:'worker',query:{rowId:'EXISTING_ONE',side:'front'},auth:'Bearer LOCAL-ONLY'}
    ]);
    await dialog.locator('[data-cancel]').click();
    assert.deepEqual(await page.evaluate(()=>window.testCalls),[]);

    await page.evaluate(()=>{window.blockFallback=true;});
    await repair.click();
    await page.waitForFunction(()=>Boolean(document.querySelector('dialog [data-error]')?.textContent.trim()));
    assert.equal(await save.isEnabled(),false);
    assert.equal(await dialog.locator('[data-replace]').isEnabled(),true);
    await dialog.locator('[data-replace]').setInputFiles({
      name:'complete-front.png',
      mimeType:'image/png',
      buffer:Buffer.from(source)
    });
    await page.waitForFunction(()=>document.querySelector('dialog [data-save]')?.disabled===false);
    await save.click();
    await page.waitForFunction(()=>window.testCalls.some(call=>call.action==='updateCard'));
    const calls=await page.evaluate(()=>window.testCalls);
    assert.deepEqual(calls.map(call=>call.action),['uploadImageToR2','updateCard']);
    assert.equal(calls[1].payload.rowId,'EXISTING_ONE');
    assert.deepEqual(Object.keys(calls[1].payload.data),['自訂名片設定']);
    assert.deepEqual(errors,[]);
    console.log('PASS private image fallback, cancel without writes, and replacement after both reads fail');
  }finally{
    await browser.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
