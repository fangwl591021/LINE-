import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright');
const file=p=>readFile(new URL('../'+p,import.meta.url),'utf8');

test('樹狀列式沿用圖上的權限與代數，可複製、重查及切回收合的圖形',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:320,height:720}});
  const [js,css]=await Promise.all(['js/modules/contract-organization.js','css/contract-organization.css'].map(file));
  await page.setContent('<main></main>');
  await page.addScriptTag({content:js});await page.addStyleTag({content:css});
  await page.evaluate(()=>{
   window.Config={WORKER_URL:'https://fixture.test'};
   window.liff={getAccessToken:()=>'fixture',getContext:()=>({userId:'self'})};
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{window.copied=value;}}});
   window.calls=0;
   window.fetch=async url=>{
    window.calls++;
    const leaf={name:'會員丙',paymentStatus:'paid',children:[]};
    const first={name:'會員乙（老師）',independent:true,paymentStatus:'waived',children:[leaf]};
    const other={name:'會員丁\n<em>測試</em>',status:'reported',number:'4',paymentStatus:'unpaid',children:[]};
    const children=url.searchParams.get('depth')==='5'?[first,other]:[first];
    return Response.json({success:true,organization:{root:{name:'會員甲',hasChildren:true,children},paymentCounts:{paid:1,waived:1}}});
   };
   window.ContractOrganization.member();
  });
  const button=name=>page.getByRole('button',{name,exact:true});
  const text=page.locator('.org-outline');
  await button('收合下線').first().click();
  await button('樹狀列式').click();
  const expected='會員甲\n└─ 會員乙（老師）｜專案獨立、免年費\n   └─ 會員丙｜已付費';
  assert.equal(await text.textContent(),expected);
  assert.equal(await page.locator('.org-fee-summary').count(),1);
  assert.ok(await page.locator('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await button('複製列式').click();await page.getByText('已複製',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.copied),expected);
  await button('圖形').click();
  assert.equal(await page.getByText('會員乙（老師）',{exact:true}).isVisible(),false);
  await button('樹狀列式').click();
  assert.equal(await page.evaluate(()=>window.calls),1);
  await page.locator('dialog select').selectOption('5');
  await page.waitForFunction(()=>document.querySelector('.org-outline')?.textContent.includes('會員丁'));
  assert.equal(await text.textContent(),'會員甲\n├─ 會員乙（老師）｜專案獨立、免年費\n│  └─ 會員丙｜已付費\n└─ 會員丁 <em>測試</em>｜已加入未付費、名冊推薦待核對');
  assert.equal(await text.locator('em').count(),0);
  await page.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error('denied');};});
  await button('複製列式').click();
  await page.getByText('已選取列式，請手動複製').waitFor();
  assert.equal(await page.evaluate(()=>getSelection().toString()),await text.textContent());
  await button('關閉 ×').click();
  await page.setViewportSize({width:1280,height:800});
  await page.evaluate(()=>window.ContractOrganization.historical(document.querySelector('main'),
    {name:'舊制甲',children:[{name:'舊制乙',independent:true,placementSide:'right'}]},'placement'));
  await button('樹狀列式').click();
  assert.equal(await text.textContent(),'舊制甲\n└─ 舊制乙｜已獨立、右區');
 }finally{await browser.close();}
});

test('手機會員入口與後台呈現同代並排、上下連線，可收合及重查',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const [index,js,css,admin,v2]=await Promise.all(['index.html','js/modules/contract-organization.js','css/contract-organization.css','admin.html','admin-v2.html'].map(file));
  const button=index.match(/<button[^>]+id="member-organization-entry"[\s\S]*?<\/button>/)[0];
  for(const source of [admin,v2]){assert.match(source,/value="contract" selected/);assert.match(source,/ContractOrganization\.render\(body/);}
  await page.route('https://fixture.test/',r=>r.fulfill({contentType:'text/html',body:button+'<main></main>'}));
  await page.goto('https://fixture.test/');await page.addScriptTag({content:js});await page.addStyleTag({content:css});
  await page.evaluate(()=>{window.Config={WORKER_URL:'https://fixture.test'};window.liff={getAccessToken:()=>'test',getContext:()=>({userId:'self'})};});
  const n=(name,children=[])=>({name,children,hasChildren:children.length>0});
  const urls=[];
  await page.route('**/v1/partner-applications/**',route=>{
   const url=new URL(route.request().url());urls.push(url);
   if(url.searchParams.get('view')==='placement') return route.fulfill({json:{success:true,organization:{root:n('本人')}}});
   return route.fulfill({json:{success:true,organization:{reportedUpline:'上線甲',unplaced:['丙'],
    paymentCounts:{paid:1,unpaid:2,waived:0,unknown:0,directOnly:{paid:0,unpaid:4,waived:0}},
    root:n('本人',[{...n('甲',[n('孫')]),number:'20261101001',rosterIndependent:true,originalReferrer:'原推薦甲',currentManager:'管理乙',paymentStatus:'paid'},{...n('乙'),status:'reported',number:'20261101003',paymentStatus:'unpaid'}])}}});
  });
  await page.locator('#member-organization-entry').click();
  const boxes=page.locator('dialog .org-person');
  await boxes.filter({hasText:'本人'}).waitFor();
  const fees=page.getByRole('region',{name:'本圖下線付費統計'});
  assert.equal(await fees.getByText('1 位',{exact:true}).isVisible(),true);
  assert.equal(await fees.getByText('2 位',{exact:true}).isVisible(),true);
  assert.equal(await fees.getByText('已加入未付費 4 位',{exact:false}).isVisible(),true);
  assert.equal(await boxes.filter({hasText:'已獨立'}).getByText('已付費',{exact:true}).isVisible(),true);
  assert.equal(await page.getByText('已獨立',{exact:true}).count(),1);
  assert.equal(await page.getByText('名冊推薦・待核對').count(),1);assert.equal(await page.getByText('推薦方向待核對：丙').count(),1);
  const rect=async(name)=>boxes.filter({has:page.getByText(name,{exact:true})}).boundingBox();
  const [root,a,b,grand]=await Promise.all(['本人','甲','乙','孫'].map(rect));
  assert.ok((await page.locator('dialog .org-upline').boundingBox()).y<root.y);
  assert.ok(a.y>root.y && a.y===b.y && b.x>a.x && grand.y>a.y);
  assert.equal(await page.locator('.org-chart-scroll').evaluate(s=>s.clientWidth<=390),true);
  await boxes.filter({has:page.getByText('甲',{exact:true})}).getByRole('button').click();
  assert.equal(await page.getByText('孫',{exact:true}).isVisible(),false);
  await page.locator('dialog select').selectOption('5');
  await page.waitForFunction(()=>document.querySelector('dialog .org-person strong')?.textContent==='本人');
  assert.equal(urls.at(-1).searchParams.get('depth'),'5');assert.equal(urls.at(-1).searchParams.has('target'),false);
  assert.equal(await page.getByRole('button',{name:'搜尋會員'}).isVisible(),false);
  await page.getByText('推薦與歸屬',{exact:true}).click();
  assert.equal(await page.getByText('原推薦人 原推薦甲',{exact:true}).isVisible(),true);
  assert.equal(await page.getByText('管理歸屬 管理乙',{exact:true}).isVisible(),true);
  await page.getByRole('button',{name:'安置圖'}).click();
  await page.getByText('尚無安置紀錄',{exact:true}).waitFor();
  assert.equal(urls.at(-1).searchParams.get('depth'),'5');
  assert.equal(urls.at(-1).searchParams.get('view'),'placement');
  await page.getByRole('button',{name:'直推圖'}).click();
  await boxes.filter({hasText:'已獨立'}).waitFor();
  await page.getByText('關閉 ×').click();await page.locator('dialog').waitFor({state:'detached'});
  await page.evaluate(()=>window.ContractOrganization.render(document.querySelector('main'),{target:'fixture',depth:2}));
  assert.equal(urls.at(-1).pathname,'/v1/partner-applications/admin/organization');
  assert.equal(urls.at(-1).searchParams.get('target'),'fixture');

  const first='20261001001', second='20261001002';
  const people={
    [first]:{...n('圖上成員'),number:first},
    [second]:{...n('其他組織的會員'),number:second},
  };
  await page.route('**/v1/partner-applications/organization**',route=>{
    const url=new URL(route.request().url());urls.push(url);
    if(url.pathname.endsWith('/members')) {
      const members=url.searchParams.get('q')===second?[{name:people[second].name,memberNumber:second}]:[];
      return route.fulfill({json:{success:true,members}});
    }
    const root=people[url.searchParams.get('memberNumber')]||{...n('本人',[people[first]]),number:'20260514001'};
    return route.fulfill({json:{success:true,canBrowse:true,organization:{root}}});
  });
  await page.locator('#member-organization-entry').click();
  await page.getByRole('button',{name:'查看 圖上成員 的組織圖'}).click();
  await page.getByRole('heading',{name:'圖上成員的組織圖'}).waitFor();
  assert.equal(urls.at(-1).searchParams.get('memberNumber'),first);
  await page.getByRole('searchbox',{name:'姓名或會員編號'}).fill('找不到');
  await page.getByRole('button',{name:'搜尋會員'}).click();
  await page.getByText('找不到符合的會員').waitFor();
  await page.getByRole('searchbox',{name:'姓名或會員編號'}).fill(second);
  await page.getByRole('button',{name:'搜尋會員'}).click();
  await page.getByRole('button',{name:'其他組織的會員 · '+second}).click();
  await page.getByRole('heading',{name:'其他組織的會員的組織圖'}).waitFor();
  assert.equal(urls.at(-1).searchParams.get('memberNumber'),second);
  await page.locator('dialog select').selectOption('5');
  await page.getByText('其他組織的會員',{exact:true}).waitFor({state:'visible'});
  assert.equal(urls.at(-1).searchParams.get('memberNumber'),second);
  assert.equal(urls.at(-1).searchParams.get('depth'),'5');
  await page.getByRole('button',{name:'安置圖'}).click();
  await page.getByText('尚無安置紀錄',{exact:true}).waitFor();
  assert.equal(urls.at(-1).searchParams.get('memberNumber'),second);
  assert.equal(urls.at(-1).searchParams.get('view'),'placement');
  await page.getByRole('button',{name:'回到我的組織圖'}).click();
  await page.locator('dialog .org-person').getByText('本人',{exact:true}).waitFor();
  assert.equal(urls.at(-1).searchParams.has('memberNumber'),false);
 }finally{await browser.close();}
});

test('轉安置保留直推層級，安置圖在新上線下顯示兩位成員，原推薦人可查看已轉安置人數',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(5000);
  const pair=['會員甲','會員乙'].map((name,index)=>({
   name,number:'2026010100'+(index+1),children:[],paymentStatus:'paid',placementTransferred:true,
   originalReferrer:'原推薦人丙',placementParent:'安置人丁',currentManager:'管理人戊'
  }));
  const sponsor={name:'原推薦人丙',number:'20260101003',rosterIndependent:true,transferredCount:2,children:[]};
  await page.route('https://fixture.test/',route=>route.fulfill({contentType:'text/html',body:'<main></main>'}));
  await page.route('**/v1/partner-applications/**',route=>{
   const params=new URL(route.request().url()).searchParams;
   const placed=params.get('view')==='placement';
   const children=placed ? pair : [{...sponsor,children:pair,hasChildren:true}];
   const root=params.get('target')==='sponsor' ? sponsor : {name:'安置人丁',children,hasChildren:true};
   return route.fulfill({json:{success:true,organization:{root}}});
  });
  await page.goto('https://fixture.test/');
  await page.addScriptTag({content:await file('js/modules/contract-organization.js')});
  await page.addStyleTag({content:await file('css/contract-organization.css')});
  await page.evaluate(()=>{
   window.Config={WORKER_URL:'https://fixture.test'};
   window.liff={getAccessToken:()=>'fixture'};
   window.ContractOrganization.member();
  });
  const dialog=page.locator('dialog');
  await dialog.getByText('已轉安置 2 位',{exact:true}).waitFor();
  assert.equal(await dialog.getByText('第 2 代',{exact:true}).count(),2);
  assert.equal(await dialog.getByText('已轉安置',{exact:true}).count(),2);
  const first=dialog.locator('.org-person').filter({hasText:'會員甲'});
  assert.equal(await first.getByText('安置上線 安置人丁').isVisible(),true);
  await dialog.getByRole('button',{name:'安置圖'}).click();
  await first.getByText('轉入安置',{exact:true}).waitFor();
  assert.equal(await dialog.getByText('第 1 代',{exact:true}).count(),2);
  assert.equal(await dialog.getByText('原推薦人 原推薦人丙',{exact:true}).count(),2);
  assert.equal(await dialog.getByText('安置上線 安置人丁',{exact:true}).count(),2);
  assert.equal(await dialog.getByText('已付費',{exact:true}).count(),2);
  await first.getByText('管理歸屬',{exact:true}).click();
  assert.equal(await first.getByText('管理人戊',{exact:true}).isVisible(),true);
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await dialog.getByText('關閉 ×').click();
  await page.setViewportSize({width:1280,height:800});
  await page.evaluate(()=>window.ContractOrganization.render(document.querySelector('main'),{target:'sponsor',view:'placement'}));
  const admin=page.locator('main');
  assert.equal(await admin.getByText('安置圖',{exact:true}).isVisible(),true);
  assert.equal(await admin.getByText('已轉安置 2 位',{exact:true}).isVisible(),true);
  assert.equal(await admin.getByText('已獨立',{exact:true}).isVisible(),true);
  assert.equal(await admin.locator('.org-person').count(),1);
 }finally{await browser.close();}
});

