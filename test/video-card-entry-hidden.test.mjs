import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const mycard = readFileSync(new URL('../js/modules/mycard.js', import.meta.url), 'utf8');
const ecard = readFileSync(new URL('../js/modules/ecard.js', import.meta.url), 'utf8');

test('a decoded video keeps its captured poster and a legacy placeholder cannot hide it', () => {
  const code = readFileSync(new URL('../js/modules/cropper.js',import.meta.url),'utf8');
  const window = {};
  vm.runInNewContext(code.slice(code.indexOf('function validVideoCardSize'),code.indexOf('async function readVideoCardFirstFrame')), {window});
  const frame = 'https://example.org/poster.jpeg';
  const video = {currentSrc:'https://example.org/video.mp4',videoWidth:540,videoHeight:960,style:{},poster:frame};
  window.syncVideoCardPlaybackSize(video);
  assert.equal(video.poster,frame);
  assert.equal(video.style.aspectRatio,'540 / 960');
  const placeholder = window.getVideoCardPreview({});
  assert.equal(window.getVideoCardPreview({thumbnailUrl:placeholder,previewUrl:frame}),frame);
  assert.equal(window.getVideoCardPreview({thumbnailUrl:video.currentSrc,videoUrl:video.currentSrc}),placeholder);
});

test('owner entry starts hidden until the session role is known and imported card entry stays hidden', () => {
  assert.match(index, /id="btn-open-my-video-card"[^>]*hidden aria-hidden="true" tabindex="-1"/);
  assert.match(index, /id="btn-open-ecard-video-card"[^>]*hidden aria-hidden="true" tabindex="-1"/);
  assert.match(index, /id="btn-open-my-video-card"[^>]*style="display:none"/);
  assert.match(index, /id="btn-open-ecard-video-card"[^>]*style="display:none"/);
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
    const context = vm.createContext({window:{currentUser:{role,title:'總管'}}, wysiwygState:state, currentCardData:null,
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

test('home detail editor offers video for an editable personal card only, including the cover dialog', () => {
  const button = {style:{},setAttribute(){}};
  const window = {currentUser:{role:'store'},canEditCardRecord:()=>true};
  const context = vm.createContext({window,document:{getElementById:id=>id==='btn-open-ecard-video-card'?button:null},
    wysiwygState:{recordMode:true},getCurrentOwnerUserId:()=>'me',normalizeId:x=>String(x||'').trim(),
    isCardVersion:()=>false,normalizeCardVersion:v=>v,currentWysiwygVersion:()=>'standard',layoutToCardVersion:v=>v});
  const part=(start,end)=>mycard.slice(mycard.indexOf(start),mycard.indexOf(end,mycard.indexOf(start)));
  vm.runInContext(part('  function getCardSourceType','  function getCurrentOwnerUserId') +
    part('  function isEditableOwnCard','  function parseMyCardSocials') +
    part('  function canUseMyCardVideoFlow','  function updateMyCardVideoButtonState') +
    part('  function canEditCardRecord','  async function openCardRecordWysiwyg') +
    part('  function renderWysiwygLayoutSelector','  async function setMyCardWysiwygLayout') +
    'window.canOpenOwnCardVideoFromDetail = canOpenOwnCardVideoFromDetail;\n' +
    ecard.slice(ecard.indexOf('window.updateECardVideoButtonState ='),ecard.indexOf('window.setECardVideoUrl =')),context);
  const own = {sourceType:'self_profile',lineId:'me'};
  for (const [role,card,allowed] of [
    ['store',own,true],['admin',own,true],['user',own,false],['reward',own,false],
    ['store',{lineId:'me'},true],['store',{...own,lineId:'other'},false],
    ['store',{sourceType:'private_import',ownerUserId:'me'},false],
    ['admin',{ownerUserId:'me',creatorId:'me'},false]
  ]) {
    window.currentUser.role=role;
    window.currentCard=context.currentCardData=card;
    window.updateECardVideoButtonState();
    assert.equal(button.hidden,!allowed);
    let opened=null;
    window.openMyCardVideoFlow=(_,source)=>{opened=source;};
    window.openECardVideoFlow();
    assert.equal(opened,allowed?card:null);
    for (const modal of [true,false]) assert.equal(context.renderWysiwygLayoutSelector({},modal).includes('影音'),allowed);
  }
  window.currentCard=context.currentCardData=own;
  window.canEditCardRecord=()=>false;
  assert.equal(window.canOpenOwnCardVideoFromDetail(own),false);
});
