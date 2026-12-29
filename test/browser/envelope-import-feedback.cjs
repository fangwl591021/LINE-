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
  const prompts=[];
  p.on('dialog',d=>{prompts.push(d.message());return d.accept();});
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
    if(req.method()==='GET'){
      const pending=calls[5]?.[1];
      const campaigns=pending?[{...pending,attempts:1,store_name:'點數通',chance:70,state:calls[6]?'active':'pending',revision:1,remaining:null,positions:[]}]:[];
      return r.fulfill({json:{success:true,admin:true,records:[],campaigns}});
    }
    calls.push([u.search,req.postDataJSON()]);
    if(calls.length===1){
      await gate;
      return r.fulfill({status:429,json:{success:false,error:'請間隔 15 秒再辨識，每天最多 60 次。'}});
    }
    if(calls.length===2)return r.abort();
    if(calls.length===3)return r.fulfill({status:422,json:{success:false,error:'找不到可帶入的活動或獎品。'}});
    return r.fulfill({json:{success:true,draft:{title:'新年抽紅包',prizes:[500,300,200].map(amount=>({kind:'credit',amount,quantity:null}))}}});
  });
  await p.clock.install({time:new Date('2026-12-29T23:06:00+08:00')});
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
  const ratioCopy='好友點數紅包\n即日起至2027/1/31/23:59\n500點、10%\n300點、40%\n200點、10%\n100點、40%';
  // Local recognition must work even while the previous AI attempt is cooling down.
  await copy.fill(ratioCopy);
  assert.equal(await btn.innerText(),'直接帶入表單');
  await btn.click();
  const total=box.getByLabel('紅包總數（包）');
  await total.waitFor();
  assert.equal(await title.inputValue(),'好友點數紅包');
  assert.equal(await box.getByLabel('截止',{exact:true}).inputValue(),'2027/01/31/23:59');
  assert.equal(await total.inputValue(),'');
  assert(await box.locator('form .pp-wide').first().isHidden());
  await total.fill('13');
  assert.equal(await total.evaluate(n=>n.checkValidity()),false);
  await box.getByText('100 包',{exact:true}).click();
  await box.getByText('共 100 包，購物金上限 23,000 點').waitFor();
  assert.equal(calls.length,4);
  await copy.fill('好友點數紅包\n即日起至2027/1/31/23:59\n500點、5%\n300點、15%\n200點、10%\n100點、40%\n0點、30%');
  await btn.click();
  await box.getByText('中獎率 70% · 銘謝惠顧 30%',{exact:true}).waitFor();
  await box.getByText('100 抽',{exact:true}).click();
  await box.getByText('共 70 包，購物金上限 13,000 點').waitFor();
  assert.equal(await box.getByLabel('中獎率 (%)').isEditable(),false);
  assert.equal(calls.length,4);
  await box.getByText('送出待審核').click();
  await box.getByText('已送出，待總管核准。').waitFor();
  assert.equal(calls.length,5);
  const [query,body]=calls[4];
  assert.equal(query,'');
  assert.equal(body.action,'create');
  assert.equal(body.scope,'platform');
  assert.equal(body.winChancePercent,70);
  assert.equal(body.drawsPerMember,1);
  assert.equal(body.ends,Date.parse('2027-01-31T23:59:00+08:00'));
  assert.equal(body.ends,body.expires);
  assert.deepEqual(body.prizes,[500,300,200,100].map((amount,i)=>({kind:'credit',amount,quantity:[5,15,10,40][i]})));
  assert(!body.unlimited);
  await box.getByText('建立全站活動').click();
  await copy.fill('好友點數紅包\n即日起至2027/1/31/23:59\n500點、5%\n300點、15%\n200點、10%\n100點、40%\n0點、30%\n不限量');
  await btn.click();
  await box.getByText('不限量 · 購物金總額無上限',{exact:true}).waitFor();
  assert.equal(await box.getByLabel('備獎換算基準（抽）').count(),0);
  assert.equal(await box.getByLabel('每人抽幾次').inputValue(),'1');
  assert.equal(calls.length,5);
  await box.getByText('送出待審核').click();
  await box.getByText('已送出，待總管核准。').waitFor();
  assert.equal(calls[5][1].unlimited,true);
  assert.equal(calls[5][1].winChancePercent,70);
  assert.deepEqual(calls[5][1].prizes,[500,300,200,100].map((amount,i)=>({kind:'credit',amount,percent:[5,15,10,40][i]})));
  await box.getByText('核准上架',{exact:true}).click();
  await box.getByText('暫停',{exact:true}).waitFor();
  assert.match(prompts.at(-1),/購物金總額無上限/);
  assert.equal(calls[6][1].confirmUnlimited,true);
  assert.deepEqual(errors,[]);await p.close();
  console.log(width,'progress, cooldown, retry, retained input and draft passed');
}

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{await check(browser,390,false);await check(browser,320,false);await check(browser,1280,true);}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
