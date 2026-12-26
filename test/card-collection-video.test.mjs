import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../css/home-discovery-20261110.css',import.meta.url),'utf8');
const js=readFileSync(new URL('../js/modules/home-discovery-20261110.js',import.meta.url),'utf8');

test('collection video appears above the existing controls and downloads only on entry',()=>{
  const collection=html.slice(html.indexOf('id="page-card"'),html.indexOf('id="page-card-detail"'));
  const header=html.slice(html.indexOf('id="home-profile-card"'),html.indexOf('id="page-home"'));
  const banner=header.slice(header.indexOf('id="collection-film-banner"'));
  assert.match(banner,/id="collection-film-banner" role="region" hidden/);
  assert.ok(html.indexOf('id="collection-film-play"')<html.indexOf('id="collected-card-camera-label"'));
  assert.doesNotMatch(collection,/id="collection-film-play"/);
  assert.match(banner,/<video\b[^>]*\bid="collection-film-play"[^>]*muted autoplay loop playsinline controls preload="none"/);
  assert.doesNotMatch(banner,/<video[^>]+\ssrc=/);
  const toolbar=banner.match(/<div class="tutorial-context-row collection-film-toolbar">([\s\S]*?)<\/div>/)?.[1]||'';
  assert.match(toolbar,/<strong>收藏名片<\/strong>/);
  assert.match(toolbar,/id="collection-film-sound"/);
  assert.match(toolbar,/data-tutorial-open="collection"/);
  assert.doesNotMatch(banner,/collection-film-controls/);
  assert.match(banner,/data-src="assets\/card-collection-intro-v1\.mp4"/);
  assert.match(banner,/poster="assets\/card-collection-intro-v1\.webp"/);
  assert.match(css,/#collection-film-play \{[^}]*aspect-ratio:16\/9;object-fit:contain/);
  assert.match(js,/initInlineFilm\('page-card','collection-film',\{releaseOnExit:true\}\)/);
  for(const path of ['assets/card-collection-intro-v1.mp4','assets/card-collection-intro-v1.webp'])assert.ok(existsSync(new URL('../'+path,import.meta.url)));
  const mp4=readFileSync(new URL('../assets/card-collection-intro-v1.mp4',import.meta.url));
  assert.ok(mp4.indexOf('moov')>0&&mp4.indexOf('moov')<mp4.indexOf('mdat'),'allow progressive streaming');
});
