import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import test from 'node:test';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright');
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
const ids=['a','b','c'].map(character=>'U'+character.repeat(32));

test('後台組織圖可重查已選會員，接受貼上的會員資料並區分同名',async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    const [module,chart]=await Promise.all(['js/modules/admin-organization-root.js','js/modules/contract-organization.js'].map(read));
    for(const file of ['admin.html','admin-v2.html']) {
      const source=await read(file);
      const input=source.match(/<input id="org-root-search"[^>]+>/)[0];
      const type=source.match(/<select id="org-tree-type"[\s\S]*?<\/select>/)[0];
      const controller=source.slice(source.indexOf('    function searchOrgMembers()'),source.indexOf('    function getUserId(',source.indexOf('    function normalizeOrgNodes(')));
      const page=await browser.newPage();
      page.setDefaultTimeout(6000);
      const requests=[];
      await page.route('https://fixture.test/',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:input+type+
        '<div id="org-root-results"></div><select id="org-tree-depth"><option value="2">2 層</option></select>'+
        '<button type="button" onclick="loadOrganizationTree()">查詢</button><main id="org-tree-body"></main>'}));
      await page.route('https://fixture.test/v1/partner-contracts/annual-order-buyers**',route=>{
        const q=new URL(route.request().url()).searchParams.get('q');
        requests.push(q);
        const matches=q==='同名'?[{name:'同名',memberNumber:'20200101002',userId:ids[1]},{name:'同名',memberNumber:'20200101003',userId:ids[2]}]:
          [{name:'未載入會員',memberNumber:'20200101002',userId:ids[1]}];
        return route.fulfill({json:{success:true,more:false,members:matches}});
      });
      await page.goto('https://fixture.test/');
      await page.addScriptTag({content:chart});
      await page.evaluate(ids=>{
        window.Config={WORKER_URL:'https://fixture.test'};
        window.liff={getAccessToken:()=>'fixture-token'};
        window.allUsersData=[{userId:ids[0],name:'測試可人',phone:'0900000000',memberNumber:'20200101001'}];
        window.ContractOrganization.render=(element,options)=>{
          const result=document.createElement('p');
          result.textContent=options.target+' / '+options.view;
          element.replaceChildren(result);
        };
        window.fetchAPI=async (action,payload)=>{
          if(action!=='mlmGetOrganizationTree'||payload.memberId!==ids[2]) throw Error('Unexpected legacy chart request');
          const children=[{name:'合成已付費會員',paymentStatus:'paid'}];
          if(payload.treeType==='sponsor')children.push({name:'合成未付費會員',paymentStatus:'unpaid'});
          return {root:{name:'合成起點',paymentStatus:'waived',children},paymentCounts:{paid:1,unpaid:children.length-1}};
        };
      },ids);
      await page.addScriptTag({content:module+'\n'+controller});
      const field=page.getByRole('searchbox',{name:'搜尋組織圖會員'});
      const output=page.locator('#org-tree-body');
      await field.fill('測試可人');
      await page.getByRole('button',{name:/測試可人/}).click();
      await field.focus();
      await page.getByRole('button',{name:'查詢',exact:true}).click();
      await output.getByText(ids[0]+' / referral',{exact:true}).waitFor();
      assert.deepEqual(requests,[]);
      await page.locator('#org-tree-type').selectOption('current-placement');
      await output.getByText(ids[0]+' / placement',{exact:true}).waitFor();
      await field.fill('測試可人 / 0900000000 / '+ids[0]);
      await field.press('Enter');
      await page.waitForFunction(()=>document.querySelector('#org-root-search').value==='測試可人 / 20200101001');
      await field.fill('20200101002');
      await field.press('Enter');
      await output.getByText(ids[1]+' / placement',{exact:true}).waitFor();
      assert.ok(requests.includes('20200101002'));
      await field.fill('同名');
      await field.press('Enter');
      await page.getByText('找到多位會員，請選擇一位').waitFor();
      assert.equal(await output.textContent(),ids[1]+' / placement');
      await page.getByRole('button',{name:/同名.*20200101003/}).click();
      await page.getByRole('button',{name:'查詢',exact:true}).click();
      await output.getByText(ids[2]+' / placement',{exact:true}).waitFor();
      for(const [value,title,unpaid] of [['sponsor','舊制推薦與加入來源',1],['placement','舊制安置組織',0]]) {
        await page.locator('#org-tree-type').selectOption(value);
        await output.getByText(title,{exact:true}).waitFor();
        const fees=output.getByRole('region',{name:'本圖下線付費統計'});
        assert.equal(await fees.locator('.org-fee-paid dd').textContent(),'1 位');
        assert.equal(await fees.locator('.org-fee-unpaid dd').textContent(),unpaid+' 位');
        assert.equal(await output.locator('.org-person .org-fee-paid').count(),1);
        assert.equal(await output.locator('.org-person .org-fee-unpaid').count(),unpaid);
      }
      await page.close();
    }
  } finally { await browser.close(); }
});
