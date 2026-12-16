import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const project = process.env.POINTPASS_TEST_REPO || fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(join(project, 'package.json'));
let playwright;
try { playwright = require('playwright'); } catch {
  try { playwright = require('C:/Users/User/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'); } catch {}
}

const read = path => readFileSync(join(project, path), 'utf8');

test('find cooperation filters published opportunities and composes both messages on a narrow phone', {skip: !playwright}, async t => {
  const browser = await playwright.chromium.launch({headless:true, channel:'chrome'});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:320,height:640}, hasTouch:true, isMobile:true, reducedMotion:'reduce'});
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'https://fixture.test') return route.abort();
    if (url.pathname === '/') return route.fulfill({contentType:'text/html; charset=utf-8',
      body:'<!doctype html><html lang="zh-Hant"><meta name="viewport" content="width=device-width,initial-scale=1"><button id="entry">商盟集市</button></html>'});
    if (url.pathname.startsWith('/js/modules/')) return route.fulfill({contentType:'text/javascript',body:read(url.pathname.slice(1))});
    if (url.pathname.includes('/v1/member-chat/market')) return route.fulfill({json:{success:true,items:[]}});
    return route.fulfill({status:204, body:''});
  });
  await page.goto('https://fixture.test/');
  await page.addStyleTag({content:read('css/alliance-market.css')});
  await page.evaluate(() => {
    const posts = [
      {postHandle:'video', title:'找餐飲短影音拍攝團隊', excerpt:'台中市餐飲｜行銷影像，想找團隊拍短影音。', author:{name:'禾日餐飲'}, contactTags:['合作邀約']},
      {postHandle:'gifts', title:'徵企業禮盒通路夥伴', excerpt:'台北市零售通路，想找採購。', author:{name:'木禾茶點'}, contactTags:['合作邀約']},
      {postHandle:'other', title:'不應顯示的商品服務', excerpt:'產品訊息', author:{name:'其他店家'}, contactTags:['商品服務']},
      {postHandle:'hidden', title:'已隱藏的合作邀約', excerpt:'隱藏貼文', author:{name:'其他店家'}, contactTags:['合作邀約'], isHidden:true}
    ].map(post => ({isHidden:false,...post}));
    window.currentUserProfile = {userId:'synthetic-member'};
    window.Config = {WORKER_URL:'https://fixture.test'};
    window.liff = {isLoggedIn:() => true, getAccessToken:() => 'synthetic-token'};
    window.cooperationCalls = [];
    window.fetchAPI = async (action, payload, authenticated) => {
      if (!['listExchangeZonePosts','getExchangeZonePost','sendInboxMessage'].includes(action)) return {success:true};
      window.cooperationCalls.push({action,payload,authenticated});
      if (action === 'listExchangeZonePosts') return {success:true, posts, access:{allowed:true,mode:'open'}};
      if (action === 'getExchangeZonePost') {
        const post = posts.find(item => item.postHandle === payload.postHandle);
        return post ? {success:true,post:{...post,body:`${post.excerpt} 每週需要兩支短片。`}} : {success:false,error:'交流內容目前無法開啟。'};
      }
      return window.cooperationSendUnknown ? {success:true} : {messageId:'synthetic-letter'};
    };
    document.querySelector('#entry').onclick = () => window.openAllianceMarket();
  });
  await page.addScriptTag({content:read('js/modules/inbox.js')});
  await page.addScriptTag({type:'module',url:'/js/modules/alliance-market.js'});
  await page.locator('#entry').tap();
  const market = page.locator('.market-dialog');
  await market.getByRole('button',{name:'名片會館',exact:true}).tap();
  const cooperation = market.locator('[data-cooperation]');
  await cooperation.tap();

  const video = market.getByText('找餐飲短影音拍攝團隊',{exact:true});
  const gifts = market.getByText('徵企業禮盒通路夥伴',{exact:true});
  await video.waitFor();
  await gifts.waitFor();
  assert.equal(await market.getByText('不應顯示的商品服務',{exact:true}).count(),0);
  assert.equal(await market.getByText('已隱藏的合作邀約',{exact:true}).count(),0);
  assert.equal(await cooperation.getAttribute('aria-pressed'),'true');
  const marketWidth = await market.locator('.market-scroll').evaluate(el => el.scrollWidth - el.clientWidth);
  assert.ok(marketWidth <= 1,'the mobile list fits the scroll container horizontally');
  const firstRead = await page.evaluate(() => window.cooperationCalls[0]);
  assert.deepEqual(firstRead,{action:'listExchangeZonePosts',payload:{limit:50,ownOnly:false},authenticated:true});

  const search = market.getByRole('searchbox',{name:'搜尋合作邀約',exact:true});
  await search.fill('查無此需求');
  await search.press('Enter');
  await market.getByRole('button',{name:'清除篩選',exact:true}).tap();
  assert.equal(await search.inputValue(),'');
  await video.waitFor();

  const industry = market.getByRole('combobox',{name:/產業/});
  const region = market.getByRole('combobox',{name:/地區/});
  await industry.selectOption({label:'行銷影像'});
  await region.selectOption({label:'台中'});
  await video.waitFor();
  assert.equal(await gifts.isVisible(),false);

  const refer = market.getByRole('button',{name:'我認識適合的人',exact:true});
  await refer.tap();
  const referral = page.getByRole('dialog',{name:'引薦合作夥伴',exact:true});
  const referralDraft = referral.locator('textarea');
  await referralDraft.waitFor();
  assert.match(await referralDraft.inputValue(),/找餐飲短影音拍攝團隊/);
  assert.match(await referralDraft.inputValue(),/認識|介紹|引薦/);
  await referral.getByRole('button',{name:/關閉/,exact:false}).tap();
  await referral.waitFor({state:'hidden'});
  assert.equal(await refer.evaluate(el => el === document.activeElement),true);
  assert.equal(await industry.locator('option:checked').textContent(),'行銷影像');
  assert.equal(await region.locator('option:checked').textContent(),'台中');

  await market.getByRole('button',{name:'我能幫忙',exact:true}).tap();
  const reply = page.getByRole('dialog',{name:'聯絡店家',exact:true});
  const draft = reply.locator('textarea');
  await draft.waitFor();
  assert.match(await draft.inputValue(),/找餐飲短影音拍攝團隊/);
  assert.equal(await page.evaluate(() => window.cooperationCalls.filter(call => call.action === 'sendInboxMessage').length),0);
  await draft.fill('我能協助你們拍攝短影音。');
  await reply.getByRole('button',{name:'免費送出訊息',exact:true}).tap();
  await reply.getByText('站內信已送出，可到收件夾的寄件紀錄查看。',{exact:true}).waitFor();
  await page.waitForFunction(() => window.cooperationCalls.some(call => call.action === 'sendInboxMessage'));
  const calls = await page.evaluate(() => window.cooperationCalls);
  const sends = calls.filter(call => call.action === 'sendInboxMessage');
  assert.equal(sends.length,1);
  assert.equal(sends[0].authenticated,true);
  assert.equal(sends[0].payload.exchangePostHandle,'video');
  assert.equal(sends[0].payload.body,'我能協助你們拍攝短影音。');
  assert.equal(sends[0].payload.messageType,'message');
  assert.equal(sends[0].payload.receiverUserId,undefined);
  assert.match(sends[0].payload.title,/找餐飲短影音拍攝團隊/);
  assert.ok(calls.some(call => call.action === 'getExchangeZonePost' && call.payload.postHandle === 'video' && call.authenticated));

  await reply.getByRole('button',{name:/關閉/}).tap();
  await page.evaluate(() => { window.cooperationSendUnknown = true; });
  await refer.tap();
  await referral.getByRole('button',{name:'免費送出訊息',exact:true}).tap();
  await referral.getByText(/確認寄件紀錄/).waitFor();
  assert.equal(await referral.getByRole('button',{name:'免費送出訊息',exact:true}).isDisabled(),true);
  await referral.getByRole('button',{name:/關閉/}).tap();
  await market.getByRole('button',{name:'公開名片',exact:true}).tap();
  assert.equal(await market.getByRole('searchbox',{name:'搜尋合作邀約',exact:true}).isVisible(),false);
});
