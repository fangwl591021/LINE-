import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../css/home-discovery-20261110.css',import.meta.url),'utf8');

test('home video is inline, requests audio on entry and keeps native controls and the shop action',()=>{
  const promo=html.slice(html.indexOf('id="home-promo-carousel"'),html.indexOf('id="home-system-ticker"'));
  assert.doesNotMatch(promo,/home-promo-slide|<dialog|<video[^>]+\ssrc=/);
  assert.match(promo,/id="home-mall-banner"[^>]*onclick="window\.openHomeShopCategory\(''\)"/);
  assert.doesNotMatch(promo,/<video[^>]*\smuted/);
  assert.match(promo,/autoplay loop playsinline controls preload="none"/);
  for(const path of ['assets/home-explore-16x9.webp','assets/home-explore-v1.mp4']){
    assert.ok(promo.includes(path)&&existsSync(new URL('../'+path,import.meta.url)));
  }
  const video=readFileSync(new URL('../assets/home-explore-v1.mp4',import.meta.url));
  assert.ok(video.indexOf('moov')>0&&video.indexOf('moov')<video.indexOf('mdat'));
  assert.match(css,/#home-film-play \{[^}]*aspect-ratio:16\/9;object-fit:contain/);
});
test('both kinds of activity cards share the enlarged cover treatment',()=>{
  assert.match(css,/\.home-public-activity-cover,\.me-home-card \.me-thumbnail\)[^{]*\{[^}]*aspect-ratio:4\/3/);
  assert.match(css,/flex-basis:min\(84%,340px\)/);
});
