import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {brandedStoreInviteUrl} from '../js/modules/store-public-link.mjs';
const read = file => readFileSync(new URL('../'+file, import.meta.url), 'utf8');
const crm = read('js/modules/crm.js');
const share = crm.slice(crm.indexOf('let storeInviteDialog = null;'));
const helper = read('js/modules/store-invite-route.js');
const shopId = '11111111-2222-4333-8444-555555555555';
const shop = {id:shopId, status:'active', name:'我的測試店'};
const personalUrl='https://shop.smartmenu.tw/i/ERERESIiQzOERFVVVVVVVQ';
const storeUrl=brandedStoreInviteUrl(shopId);
function setup() {
  const elements = new Map(), requests = [], copied = [], shared = [], toasts = [];
  const listeners = new Map();
  const addEventListener = (event,listener) => listeners.set(event,listener);
  function element(id) {
    if (!elements.has(id)) {
      const classes = new Set(id === 'invite-link-modal' ? ['hidden'] : []);
      elements.set(id, {value:'', src:'', hidden:false, disabled:false, textContent:'', attributes:{},
        classList:{contains:x=>classes.has(x), add:x=>classes.add(x), remove:x=>classes.delete(x),
          toggle:(x,on)=>on?classes.add(x):classes.delete(x)},
        setAttribute(key,value){this.attributes[key]=value;},removeAttribute(key){delete this[key];},select(){}});
    }
    return elements.get(id);
  }
  let token = 'test-token';
  const liff = {isLoggedIn:()=>!!token, getAccessToken:()=>token,
    shareTargetPicker:async messages=>{shared.push(messages);return {status:'success'};}};
  const window = {location:new URL('https://store.test/LINE-/index.html?code=secret&ref=old'), liff, addEventListener,
    Config:{WORKER_URL:'https://worker.test/'}, showToast:(...args)=>toasts.push(args),
    createSignedFriendInvite:async()=>personalUrl};
  const context = vm.createContext({window,liff,URL,URLSearchParams,AbortController,AbortSignal,setTimeout,clearTimeout,
    navigator:{clipboard:{writeText:async url=>copied.push(url)}}, document:{getElementById:element, addEventListener},
    currentUserProfile:{userId:'U_OWNER'}, currentUser:{name:'店主',storeid:'not-a-shop-uuid',role:'user'},
    currentNetworkId:'owner-network', LIFF_ID:'test',
    fetch:(url,options)=>new Promise(resolve=>requests.push({url,options,resolve})), console});
  vm.runInContext(helper+'\n'+share,context);
  function reply(index=0, payload={success:true,shop,store_invite_url:storeUrl}, ok=true) {
    requests[index].resolve({ok,json:async()=>payload});
  }
  return {window,context,element,requests,reply,copied,shared,toasts,setToken:value=>token=value,
    fire:event=>listeners.get(event)?.()};
}
test('default personal invitation uses a signed link; QR, copy and LINE all use that URL',async()=>{
  const s=setup();await s.window.showInviteLink();
  const url=s.element('invite-link-input').value;
  assert.equal(url,personalUrl);assert.equal(s.requests.length,0);
  assert.equal(s.element('invite-share-content').hidden,false);
  assert.equal(s.element('invite-manage-button').hidden,true);
  await s.window.copyInviteLink();await s.window.shareInviteLink();
  assert.equal(s.copied[0],url);assert.ok(s.shared[0][0].text.endsWith(url));
  assert.equal(new URL(s.element('invite-qr-img').src).searchParams.get('data'),url);
});
test('explicit store choice resolves own active store with a read-only authenticated lookup and one coherent URL',async()=>{
  const s=setup();const pending=s.window.showInviteLink('store');
  assert.equal(s.element('invite-link-input').value,'');assert.equal(s.element('invite-copy-button').disabled,true);
  assert.equal(s.element('invite-qr-img').hidden,true);
  assert.equal(s.element('invite-share-content').hidden,true);
  assert.equal(s.requests[0].url,'https://worker.test/v1/store-shop/manage');
  assert.equal(s.requests[0].options.method,'GET');assert.equal(s.requests[0].options.headers.Authorization,'Bearer test-token');
  assert.equal(s.requests[0].options.body,undefined);
  s.reply();await pending;
  const url=s.element('invite-link-input').value;
  assert.equal(url,storeUrl);
  assert.equal(s.element('invite-share-content').hidden,false);
  assert.equal(s.element('invite-copy-button').disabled,false);
  await s.window.copyInviteLink();await s.window.shareInviteLink();
  assert.equal(s.copied[0],url);assert.ok(s.shared[0][0].text.endsWith(url));
  assert.doesNotMatch(s.shared[0][0].text,/名片庫|商機配對/);
  assert.equal(new URL(s.element('invite-qr-img').src).searchParams.get('data'),url);
});

test('friend invitation cancellation has no success toast and copy does not invoke LINE sharing',async()=>{
  const s=setup();await s.window.showInviteLink();
  await s.window.copyInviteLink();
  assert.equal(s.copied.length,1);assert.equal(s.shared.length,0);
  const before=s.toasts.length;
  s.window.liff.shareTargetPicker=async()=>undefined;
  await s.window.shareInviteLink();
  assert.equal(s.toasts.length,before,'cancelled picker must not report sent');
  assert.equal(s.requests.length,0,'functional invitation does not read or publish a shop');
});

test('friend invitation sharing failure reports failure instead of sent',async()=>{
  const s=setup();await s.window.showInviteLink();
  s.window.liff.shareTargetPicker=async()=>{throw Error('synthetic share unavailable');};
  await s.window.shareInviteLink();
  assert.deepEqual(s.toasts,[['發送失敗',true]]);
  assert.equal(s.requests.length,0);
});
test('missing, draft, archived and invalid stores show the appropriate state without empty share controls',async()=>{
  for (const [invalid,message,manage] of [
    [null,/還沒有店面/,true],
    [{...shop,status:'draft'},/我的測試店.*草稿/,true],
    [{...shop,status:'archived'},/尚未公開/,true],
    [{...shop,id:'not-a-shop'},/資料不完整/,false]
  ]) {
    const s=setup();const pending=s.window.showInviteLink('store');s.reply(0,{success:true,shop:invalid});await pending;
    assert.equal(s.element('invite-link-input').value,'');assert.equal(s.element('invite-copy-button').disabled,true);
    assert.equal(s.element('invite-share-content').hidden,true);
    assert.equal(s.element('invite-manage-button').hidden,!manage);
    assert.match(s.element('invite-destination-status').textContent,message);
    await s.window.copyInviteLink();await s.window.shareInviteLink();
    assert.equal(s.copied.length+s.shared.length,0);assert.equal(s.requests.length,1);
  }
});
test('management opens from the draft state and returns to a fresh lookup for the same account',async()=>{
  const s=setup(), navigation=[];
  let returnFromManagement;
  s.window.currentPage='admin-settings';
  s.window.openStoreShop=(product,qr,member,section,id,options)=>{
    assert.equal(section,'manage');
    assert.equal(options.backLabel,'返回邀約連結');
    returnFromManagement=options.onBack;
  };
  s.window.goPage=page=>navigation.push(page);
  const draft=s.window.showInviteLink('store');
  s.reply(0,{success:true,shop:{...shop,status:'draft'}});await draft;
  s.window.openInviteStoreManagement();
  assert.ok(s.element('invite-link-modal').classList.contains('hidden'));
  const refreshed=returnFromManagement();
  s.reply(1);await refreshed;
  assert.equal(s.element('invite-link-input').value,storeUrl);
  assert.equal(s.element('invite-manage-button').hidden,true);
  s.context.currentUserProfile={userId:'U_OTHER'};
  await returnFromManagement();
  assert.deepEqual(navigation,['admin-settings','home']);
  assert.equal(s.requests.length,2);
});
test('switching back to functional invite cancels lookup and late response cannot replace its QR/link',async()=>{
  const s=setup();const pending=s.window.showInviteLink('store');await s.window.selectInviteDestination('function');
  const original=s.element('invite-link-input').value;assert.equal(s.requests[0].options.signal.aborted,true);
  s.reply();await pending;assert.equal(s.element('invite-link-input').value,original);
  assert.equal(new URL(s.element('invite-qr-img').src).searchParams.get('data'),original);
});
test('close, reopen, account changes and token changes discard late store responses',async()=>{
  for (const action of ['close','reopen','account','token']) {
    const s=setup();const pending=s.window.showInviteLink('store');
    if(action==='close')s.window.closeInviteModal();
    if(action==='reopen'){s.window.closeInviteModal();await s.window.showInviteLink();}
    if(action==='account')s.context.currentUserProfile={userId:'U_OTHER'};
    if(action==='token')s.setToken('different-token');
    const before=s.element('invite-link-input').value;s.reply();await pending;
    assert.equal(s.element('invite-link-input').value,before);assert.doesNotMatch(before,/store-shop.html/);
  }
});
test('second store lookup wins and HTTP failures never leave the previous destination shareable',async()=>{
  const s=setup();const first=s.window.showInviteLink('store');const second=s.window.selectInviteDestination('store');
  s.reply(1);await second;
  const staleShop={...shop,id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'};
  s.reply(0,{success:true,shop:staleShop,store_invite_url:brandedStoreInviteUrl(staleShop.id)});await first;
  assert.equal(s.element('invite-link-input').value,storeUrl);
  const third=s.window.selectInviteDestination('store');s.reply(2,{error:'private provider details'},false);await third;
  assert.equal(s.element('invite-link-input').value,'');assert.doesNotMatch(s.element('invite-destination-status').textContent,/private provider/);
});
test('logged out and tampered input cannot share or perform an owner lookup',async()=>{
  const s=setup();s.setToken('');await s.window.showInviteLink('store');assert.equal(s.requests.length,0);
  assert.match(s.element('invite-destination-status').textContent,/請先登入/);
  s.setToken('test-token');await s.window.showInviteLink();s.element('invite-link-input').value='https://evil.test/';
  await s.window.copyInviteLink();await s.window.shareInviteLink();assert.equal(s.copied.length+s.shared.length,0);
});
test('a new LINE token invalidates old store and personal links even while the member profile is still cached',async()=>{
  for (const mode of ['function','store']) {
    for (const action of ['copyInviteLink','shareInviteLink']) {
      const s=setup();
      const pending=s.window.showInviteLink(mode);
      if (mode==='store') s.reply();
      await pending;
      assert.ok(s.element('invite-link-input').value);
      s.setToken('another-account-token');
      await s.window[action]();
      assert.equal(s.copied.length+s.shared.length,0);
      assert.equal(s.element('invite-link-input').value,'');
      assert.equal(s.element('invite-qr-img').src,undefined);
      assert.equal(s.element('invite-share-content').hidden,true);
      assert.equal(s.element('invite-link-modal').classList.contains('hidden'),true);
      assert.match(s.toasts.at(-1)[0],/登入狀態已變更/);
    }
  }
});
test('returning to a tab after an account change clears the old QR; reopening loads the second owner',async()=>{
  const s=setup();
  const first=s.window.showInviteLink('store');
  s.reply();await first;
  s.fire('visibilitychange');
  assert.equal(s.element('invite-link-input').value,storeUrl,'the same session can return to its QR');
  s.context.currentUserProfile={userId:'U_OTHER'};
  s.setToken('second-account-token');
  s.fire('focus');
  assert.equal(s.element('invite-link-input').value,'');
  assert.equal(s.element('invite-link-modal').classList.contains('hidden'),true);
  const second=s.window.showInviteLink('store');
  assert.equal(s.requests[1].options.headers.Authorization,'Bearer second-account-token');
  const otherShop={...shop,id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'第二位店家的商城'};
  const otherUrl=brandedStoreInviteUrl(otherShop.id);
  s.reply(1,{success:true,shop:otherShop,store_invite_url:otherUrl});await second;
  await s.window.shareInviteLink();
  assert.equal(s.element('invite-link-input').value,otherUrl);
  assert.ok(s.shared[0][0].text.endsWith(otherUrl));
  s.setToken('');
  s.fire('pageshow');
  assert.equal(s.element('invite-link-input').value,'');
});
test('main and public pages load the same helper before their consumers; lazy store version is synchronized',()=>{
  const html=read('index.html'),publicHtml=read('store-shop.html'),entry=read('js/modules/store-shop-entry.js');
  const helper=html.indexOf('js/modules/store-invite-route.js?v=1');
  assert.ok(helper>=0);
  for(const consumer of ['js/modules/store-shop-entry.js?v=81','js/entry-features.js?v=1','js/auth.js?v=11.09'])
    assert.ok(helper<html.indexOf(consumer),consumer);
  const features=read('js/entry-features.js');
  assert.ok(features.includes("import('./modules/crm.js?v=7.9&invite=5')"));
  assert.ok(features.includes("'showInviteLink'"));
  assert.ok(!html.includes('js/modules/crm.js'));
  assert.ok(publicHtml.indexOf('js/modules/store-invite-route.js?v=1')<publicHtml.indexOf('js/modules/store-shop.js?v=78'));
  assert.match(entry,/store-shop\.js\?v=78/);
  assert.doesNotMatch(publicHtml,/js\/auth|sdk\.line|liff\.init|modules\/home|modules\/cardmaster/);
  for(const id of ['invite-destination-function','invite-destination-store','invite-copy-button','invite-share-button','invite-destination-status'])assert.ok(html.includes('id="'+id+'"'));
  assert.match(html,/aria-label="關閉邀約連結"/);
});
