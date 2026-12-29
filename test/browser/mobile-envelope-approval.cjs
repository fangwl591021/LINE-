// Run from the project root with Playwright and Chrome installed.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const read=file=>require('node:fs').readFileSync(file,'utf8');

async function check(browser,{admin=true,shop=false,oa=false,width=390,touch=true,backend=false,third}){
  const p=await browser.newPage({viewport:{width,height:width===844?390:800},hasTouch:touch,isMobile:touch});
  p.setDefaultTimeout(4000);
  const html=read(backend?'admin.html':'index.html');
  const trigger=html.match(/<button[^>]*data-envelope-open[^>]*>[\s\S]*?<\/button>/)[0];
  const now=Date.now(),posts=[];
  const campaign={id:'test',revision:3,state:'pending',title:'核准測試',store_name:'測試店家',
    chance:100,attempts:1,remaining:2,starts:now,ends:now+600000,expires:now+1200000,
    prizes:[{kind:'coupon',name:'優惠券',quantity:2}]};
  await p.route('**/*',r=>{
    const req=r.request(),url=new URL(req.url());
    if(url.origin!=='https://preview.test')return r.abort();
    if(url.pathname==='/')return r.fulfill({contentType:'text/html; charset=utf-8',body:
      '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+
      read('css/pointpass-envelopes.css')+'</style><body class="home-page"><div id="page-home">'+trigger+'</div>'});
    if(url.pathname!=='/v1/red-envelope')return r.abort();
    if(req.method()==='POST'){
      posts.push(req.postDataJSON());
      campaign.state='active';
      return r.fulfill({json:{success:true}});
    }
    return r.fulfill({json:{success:true,admin,shop:shop?{name:'測試店家'}:null,records:[],
      campaigns:url.search==='?manage=1'?[campaign]:[]}});
  });
  await p.goto('https://preview.test/'+(oa?'?redEnvelope=1':''));
  await p.evaluate(()=>{window.liff={isLoggedIn:()=>true,getAccessToken:()=>'test'};});
  await p.addScriptTag({path:'js/modules/pointpass-envelopes.js'});
  if(!oa)await p.locator('[data-envelope-open]').click();
  const nav=p.locator('dialog nav button');
  await nav.first().waitFor();
  assert.deepEqual(await nav.allTextContents(),['抽紅包','我的紀錄',...(third?[third]:[])]);
  await nav.nth(1).click();
  await p.getByText('還沒有抽獎紀錄。').waitFor();
  if(third)await nav.last().click();
  if(third&&admin){
    const queue=p.getByRole('region',{name:'抽紅包核准區'});
    const approve=queue.getByText('核准上架');
    await approve.waitFor();
    p.once('dialog',d=>d.dismiss());
    await approve.click();
    assert.equal(posts.length,0);
    p.once('dialog',d=>d.accept());
    await approve.click();
    await queue.getByText('目前沒有待核准的活動。').waitFor();
    assert.deepEqual(posts,[{action:'state',state:'active',id:'test',revision:3}]);
  }else{
    if(third)await p.getByText('查驗兌換碼').waitFor();
    assert.equal(await p.getByText('核准上架').count(),0);
    assert.equal(posts.length,0);
  }
  await p.close();
}

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    for(const options of [
      {third:'管理核准'},{oa:true,shop:true,width:320,third:'管理核准'},
      {width:844,third:'管理核准'},{width:1280,touch:false},{width:540,touch:false},{admin:false},
      {admin:false,shop:true,third:'店家管理'},{backend:true,third:'總管管理'}
    ])await check(browser,options);
    console.log('Envelope approval role and entry checks passed');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
