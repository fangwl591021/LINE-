import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch {
  try { playwright = require('C:/Users/User/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'); } catch {}
}
const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
const index = read('index.html');
const entry = index.match(/<button id="alliance-quest-entry"[\s\S]*?<\/button>/)?.[0];

test('member-area entry loads the alliance scene scripts', () => {
  assert.ok(entry?.includes('商盟征途'));
  assert.match(index,/details-profile-registration[\s\S]+?<button id="alliance-quest-entry"/);
  assert.match(index,/src="js\/modules\/alliance-quest\.js\?v=2"/);
  assert.match(index,/href="css\/alliance-quest\.css\?v=1"/);
});

test('phone waterfall switches members and chapters, returns focus, and discards other-account data', {skip:!playwright}, async t => {
  const browser = await playwright.chromium.launch({headless:true,channel:'chrome'});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:320,height:568},hasTouch:true,isMobile:true});
  const basePerson = { industry:'餐飲',joinedAt:'2026-12-01',full:false,referrals:0,fullReferrals:0,creditedDeals:0 };
  const payload = {
    items:[{...basePerson,name:'若琳',shop:'青禾茶坊',full:true,referrals:12,fullReferrals:4,creditedDeals:3,publicCardId:'card-1',
      avatarUrl:'https://profile.line-scdn.net/avatar'}, {...basePerson,name:'志明'}, {...basePerson,name:'家豪',full:true}],
    nextPage:1
  };
  await page.route('https://fixture.test/**', route => route.fulfill({
    contentType:'text/html',
    body:`<!doctype html><html lang="zh-Hant"><meta name="viewport" content="width=device-width,initial-scale=1">${entry}</html>`
  }));
  await page.route('https://profile.line-scdn.net/avatar', route => route.abort());
  await page.goto('https://fixture.test/');
  await page.addStyleTag({content:read('css/alliance-quest.css')});
  await page.evaluate(data => {
    window.token = 'token-1';
    window.Config = {WORKER_URL:'https://worker.fixture.test/'};
    window.liff = {isLoggedIn:() => Boolean(window.token),getAccessToken:() => window.token};
    window.fetch = async (url, options) => {
      if (window.token !== options.headers.Authorization.slice(7)) throw Error('Wrong account');
      return Response.json(url.searchParams.has('page') ? {items:[{...data.items[1],name:'新夥伴'}],nextPage:null} : data);
    };
  },payload);
  await page.addScriptTag({content:read('js/modules/alliance-quest.js')});
  const opener = page.locator('#alliance-quest-entry');
  await opener.tap();
  await page.getByText('青禾茶坊',{exact:true}).waitFor();
  assert.deepEqual(await page.locator('.alliance-member-name').allTextContents(),['若琳','家豪','志明']);
  assert.match(await page.locator('[aria-current=step]').innerText(),/拓商/);
  for (const button of [page.getByRole('button',{name:'返回',exact:true}),page.getByRole('button',{name:'志明',exact:true})]) {
    assert.equal(await button.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
  }
  for (const width of [320,390,1280]) {
    await page.setViewportSize({width,height:600});
    const layout = await page.locator('.alliance-layout').evaluate(el => ({
      ratio:el.firstElementChild.clientWidth/el.clientWidth,
      overflow:el.lastElementChild.scrollWidth-el.lastElementChild.clientWidth,
      header:el.previousElementSibling.getBoundingClientRect().top
    }));
    assert.ok(Math.abs(layout.ratio-.2)<.02);
    assert.ok(layout.overflow<=1);
    assert.ok(layout.header>=0);
  }
  await page.getByRole('button',{name:'志明',exact:true}).tap();
  assert.match(await page.locator('.alliance-profile').innerText(),/志明/);
  assert.match(await page.locator('[aria-current=step]').innerText(),/結識/);
  assert.equal(await page.getByRole('link',{name:'查看會員名片',exact:true}).count(),0);
  await page.getByRole('button',{name:'更多',exact:true}).tap();
  await page.getByRole('button',{name:'新夥伴',exact:true}).waitFor();
  await page.getByRole('button',{name:'家豪',exact:true}).tap();
  assert.match(await page.locator('[aria-current=step]').innerText(),/會盟/);
  await page.getByRole('button',{name:'返回',exact:true}).tap();
  await page.locator('dialog').waitFor({state:'detached'});
  assert.equal(await page.evaluate(() => document.activeElement.id),'alliance-quest-entry');
  await opener.tap();
  await page.getByRole('button',{name:'志明',exact:true}).waitFor();
  await page.evaluate(() => { window.token = 'token-2'; });
  await page.getByRole('button',{name:'志明',exact:true}).tap();
  await page.locator('dialog').waitFor({state:'detached'});
});
