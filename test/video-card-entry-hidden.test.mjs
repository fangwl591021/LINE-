import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const mycard = readFileSync(new URL('../js/modules/mycard.js', import.meta.url), 'utf8');
const ecard = readFileSync(new URL('../js/modules/ecard.js', import.meta.url), 'utf8');

test('owner entry starts hidden until the session role is known and imported card entry stays hidden', () => {
  assert.match(index, /id="btn-open-my-video-card"[^>]*hidden aria-hidden="true" tabindex="-1"/);
  assert.match(index, /id="btn-open-ecard-video-card"[^>]*hidden aria-hidden="true" tabindex="-1"/);
  assert.match(index, /id="btn-open-my-video-card"[^>]*style="display:none"/);
  assert.match(index, /id="btn-open-ecard-video-card"[^>]*style="display:none!important"/);
  assert.match(index, /id="my-video-card-settings"/);
  assert.match(index, /id="ecard-video-card-settings"/);
  assert.match(mycard, /function openMyCardVideoFlow/);
  assert.match(mycard, /window\.openMyCardVideoFlow = openMyCardVideoFlow/);
  assert.match(ecard, /window\.openECardVideoFlow = function/);
  assert.doesNotMatch(mycard, /removeAttribute\(['"]hidden['"]\)/);
  assert.doesNotMatch(ecard, /removeAttribute\(['"]hidden['"]\)/);
  assert.match(mycard, /\{ value: 'video', label: '影音' \}/);
  assert.match(mycard, /grid grid-cols-3 gap-1/);
  assert.match(index, /js\/modules\/mycard\.js\?v=8\.99/);
});

test('only eligible personal card editors show video, regardless of page text or job title', () => {
  for (const role of ['admin','store','tenant','user','reward','redeem','', 'store_owner']) {
    const btn = {style:{},setAttribute(){}};
    const state = {recordMode:false};
    const context = vm.createContext({window:{currentUser:{role,title:'總管'}}, wysiwygState:state,
      $:()=>btn, currentWysiwygVersion:()=>'standard',layoutToCardVersion:v=>v, syncMyCardVideoPanelVisibility(){}});
    vm.runInContext(mycard.slice(mycard.indexOf('  function canUseMyCardVideoFlow'), mycard.indexOf('  function init()')) +
      mycard.slice(mycard.indexOf('  function renderWysiwygLayoutSelector'),mycard.indexOf('  async function setMyCardWysiwygLayout')),context);
    context.updateMyCardVideoButtonState();
    const allowed = ['admin','store','tenant'].includes(role);
    assert.equal(btn.hidden,!allowed);
    assert.equal(btn.disabled,!allowed);
    assert.equal(context.renderWysiwygLayoutSelector({},false).includes('影音'),allowed);
    state.recordMode=true;
    assert.doesNotMatch(context.renderWysiwygLayoutSelector({},true),/影音/);
  }
});
