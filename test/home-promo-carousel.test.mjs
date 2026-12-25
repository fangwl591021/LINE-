import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const source=readFileSync(new URL('../js/modules/home-discovery-20261110.js',import.meta.url),'utf8');

test('the film is user initiated and the storefront remains a separate action',()=>{
  const promo=html.slice(html.indexOf('id="home-promo-carousel"'),html.indexOf('id="home-system-ticker"'));
  assert.doesNotMatch(promo,/home-promo-slide|autoplay|<video[^>]+\ssrc=/);
  assert.match(promo,/id="home-mall-banner"[^>]*onclick="window\.openHomeShopCategory\(''\)"/);
  assert.match(promo,/controls playsinline preload="none"/);
  for(const path of ['assets/home-explore-v1.webp','assets/home-explore-v1.mp4']){
    assert.ok(promo.includes(path)&&existsSync(new URL('../'+path,import.meta.url)));
  }
  const video=readFileSync(new URL('../assets/home-explore-v1.mp4',import.meta.url));
  assert.ok(video.indexOf('moov')>0&&video.indexOf('moov')<video.indexOf('mdat'));
});

test('opening, retry, background pause, close and storefront release the film',()=>{
  const element=()=>({dataset:{},addEventListener(key,fn){this[key]=fn;}});
  const play=element(),close=element(),shops=element(),retry=element(),error={querySelector:()=>retry};
  let starts=0,pauses=0,visits=0;
  const film={...element(),dataset:{src:'movie.mp4'},play(){starts++;return Promise.resolve();},
    pause(){pauses++;},hasAttribute(key){return key in this;},removeAttribute(key){delete this[key];},load(){}};
  const dialog={...element(),addEventListener(key,fn){this['on'+key]=fn;},open:false,showModal(){this.open=true;},close(){this.open=false;},
    querySelector:key=>({'video':film,'#home-film-close':close,'#home-film-error':error,'#home-film-shops':shops})[key]};
  const document={...element(),getElementById:key=>key==='home-film-play'?play:dialog};
  const window={...element(),openHomeShopCategory(){visits++;}};
  const code=source.slice(source.indexOf('function initHomeFilm()'),source.indexOf('function initHomeInviteLeaderboard()'));
  vm.runInNewContext(code+'initHomeFilm();',{window,document});
  assert.equal(starts,0);
  play.click();assert.equal(film.src,'movie.mp4');assert.equal(starts,1);
  document.hidden=true;document.visibilitychange();assert.equal(pauses,1);
  document.hidden=false;retry.click();assert.equal(starts,2);
  close.click();assert.equal(film.src,undefined);
  play.click();shops.click();assert.equal(visits,1);assert.equal(film.src,undefined);
  play.click();window.pagehide();assert.equal(film.src,undefined);
});
