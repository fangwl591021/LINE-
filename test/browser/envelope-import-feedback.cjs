// Isolated mobile editor with real module files and a stubbed API. No AI or campaign writes.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');

async function check(browser,width,backend){
  const p=await browser.newPage({viewport:{width,height:680},isMobile:!backend,hasTouch:!backend});
  p.setDefaultTimeout(5000);
  const errors=[],calls=[];
  const read=f=>fs.readFileSync(f,'utf8');
  const html=read(backend?'admin.html':'index.html');
  const trigger=html.match(/<button[^>]*data-envelope-open[^>]*>[\s\S]*?<\/button>/)[0];
  const sample='新年抽紅包\n抽點數500\n中獎率50%\n抽點數300、30%\n抽點數200、20%';
  let release;
  const gate=new Promise(resolve=>{release=resolve});
  p.on('pageerror',e=>errors.push(e.message));
  p.on('dialog',d=>d.accept());
  await p.route('**/*',async r=>{
    const req=r.request(),u=new URL(req.url());
    if(u.origin!=='https://preview.test')return r.abort();
    if(u.pathname==='/')return r.fulfill({contentType:'text/html; charset=utf-8',body:
      '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+
      read('css/pointpass-envelopes.css')+read('css/home-utilities.css')+'</style><body class="home-page"><div id="page-home">'+trigger+
      '</div><script src="js/modules/pointpass-envelopes.js"></script>'});
    if(/^\/js\/modules\/(pointpass-envelopes\.js|envelope-(import|fields)\.mjs)$/.test(u.pathname))
      return r.fulfill({contentType:'text/javascript',body:read(u.pathname.slice(1))});
    if(u.pathname!=='/v1/red-envelope')return r.abort();
    if(req.method()==='GET')return r.fulfill({json:{success:true,admin:true,records:[],campaigns:[]}});
    calls.push([u.search,req.postDataJSON()]);
    if(calls.length===1){
      await gate;
      return r.fulfill({status:429,json:{success:false,error:'請間隔 15 秒再辨識，每天最多 60 次。'}});
    }
    if(calls.length===2)return r.abort();
    if(calls.length===3)return r.fulfill({status:422,json:{success:false,error:'找不到可帶入的活動或獎品。'}});
    return r.fulfill({json:{success:true,draft:{title:'新年抽紅包',prizes:[500,300,200].map(amount=>({kind:'credit',amount,quantity:null}))}}});
  });
  await p.clock.install();
  await p.addInitScript(()=>{window.liff={isLoggedIn:()=>true,getAccessToken:()=>'test'};});
  await p.goto('https://preview.test/');
  // In production initAdmin unhides the shortcut after authenticating a manager.
  if(backend)await p.locator('#nav-envelope-approval').evaluate(b=>b.classList.remove('hidden'));
  await p.locator('[data-envelope-open]').click();
  if(!backend)await p.getByText('管理核准').click();
  await p.getByText('建立全站活動').click();
  const box=p.locator('.pp-env'),copy=box.locator('textarea'),btn=box.locator('.pp-copy-actions button');
  const note=box.locator('.pp-note'),meter=box.locator('[role=progressbar]'),title=box.getByLabel('活動名稱');
  const visible=async el=>assert(await el.evaluate(n=>{
    const r=n.getBoundingClientRect(),v=n.closest('.pp-page').getBoundingClientRect();
    return r.height>0&&r.top>=v.top-1&&r.bottom<=v.bottom+1;
  }));
  await title.fill('原本標題');
  await copy.fill(sample);
  await btn.click();
  await meter.waitFor();
  await p.clock.fastForward(2000);
  await note.filter({hasText:/正在辨識.*[2-9] 秒/}).waitFor();
  assert(await btn.isDisabled());await visible(meter);await visible(note);
  await btn.evaluate(b=>b.click());
  release();
  await note.filter({hasText:/60 次/}).waitFor();
  assert.equal(calls.length,1);assert(await meter.isHidden());await visible(note);
  assert(await btn.isDisabled());assert.match(await btn.innerText(),/請等 \d+ 秒/);
  await p.clock.fastForward(16000);
  assert.equal(calls.length,1);assert(await btn.isEnabled());
  await btn.click();await note.filter({hasText:'連線中斷'}).waitFor();
  await p.evaluate(()=>{
    const original=window.fetch;
    window.fetch=()=>{window.fetch=original;return Promise.reject(new DOMException('timeout','TimeoutError'));};
  });
  await btn.click();await note.filter({hasText:'辨識逾時'}).waitFor();
  await btn.click();await note.filter({hasText:'找不到可帶入'}).waitFor();
  assert.equal(await copy.inputValue(),sample);assert.equal(await title.inputValue(),'原本標題');
  await p.clock.fastForward(16000);
  await btn.click();await box.locator('.pp-status').filter({hasText:'已帶入 3 種'}).waitFor();
  assert.equal(await title.inputValue(),'新年抽紅包');await visible(title);
  assert.equal(await box.locator('fieldset').count(),3);
  assert(await box.locator('input:invalid').count()>0);
  assert.equal(calls.length,4);
  for(const [path,payload] of calls){
    assert.equal(path,'?import=1');
    assert.deepEqual(payload,{scope:'platform',rows:[[sample]]});
  }
  assert.deepEqual(errors,[]);await p.close();
  console.log(width,'progress, cooldown, retry, retained input and draft passed');
}

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{await check(browser,390,false);await check(browser,320,false);await check(browser,1280,true);}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
