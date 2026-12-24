import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {renderExploreView,renderExploreCards} from '../js/modules/store-explore-view.js';

const shops=[{id:'shop-one',name:'合成餐飲店',category:'食',address:'合成地區一號',description:'依實際店家介紹顯示',image_url:''},{id:'shop-two',name:'合成服務店',category:'服務',address:'合成地區二號',description:'預約服務',image_url:''}];

test('explore view keeps real search values, supported categories and existing operation routes',()=>{
  const html=renderExploreView({shops,q:'板橋',category:'製造',next:'page-next',walletLabel:'9,970 點'});
  assert.match(html,/^<section class="shop-explore-view"[^>]*>\s*<section class="shop-explore-wallet"/);
  assert.match(html,/data-form="search"/);assert.match(html,/name="q"[^>]*value="板橋"/);assert.match(html,/name="category"[^>]*value="製造"/);
  for(const category of ['','食','服務','購','宿','遊','行','製造'])assert.ok(html.includes('data-category="'+category+'"'));
  assert.doesNotMatch(html,/data-category="健康|健康樂齡|附近好店|精選店家/);
  for(const action of ['wallet','spending-history','online-orders','region','view','next','explore-filter','explore-favorite'])assert.ok(html.includes('data-do="'+action+'"'),action);
  assert.match(html,/data-id="page-next" data-query="板橋" data-category="製造"/);
  assert.match(html,/data-explore-balance>9,970 點</);assert.match(html,/本頁 2 家/);
  assert.match(html,/本頁名稱 A–Z/);assert.doesNotMatch(html,/共 40|10%|20%|會員人數/);
});

test('shop data and form values cannot escape markup or image attributes',()=>{
  const unsafe='\"><img src=x onerror=alert(1)><script>bad()</script>&';
  const html=renderExploreView({shops:[{id:unsafe,name:unsafe,category:unsafe,address:unsafe,description:unsafe,image_url:'javascript:alert(1)'}],q:unsafe,category:unsafe,next:unsafe,walletLabel:unsafe});
  assert.doesNotMatch(html,/<script|<img src=x|onerror="|src="javascript:/);assert.match(html,/&lt;script&gt;bad\(\)&lt;\/script&gt;&amp;/);
  assert.match(html,/data-id="&quot;&gt;&lt;img/);assert.match(html,/探索在地好店/);
  let photoCalls=0;renderExploreCards([{...shops[0],image_url:'https://user:secret@example.test/a.png'}],{photo:()=>{photoCalls++;return '<img>';}});
  assert.equal(photoCalls,0,'unsafe credential-bearing images never reach the supplied image renderer');
});

test('favorites are caller-owned state and unknown totals or redemption values are never invented',()=>{
  const original=JSON.stringify(shops),html=renderExploreView({shops,favoriteIds:['shop-two'],filter:'favorites',sort:'name'});
  assert.match(html,/本機收藏/);assert.match(html,/目前裝置/);assert.match(html,/data-id="shop-two" aria-pressed="true" aria-label="取消收藏合成服務店"/);
  assert.match(html,/data-id="shop-one" aria-pressed="false" aria-label="收藏合成餐飲店"/);
  assert.match(html,/value="name" selected/);assert.match(html,/依店家設定/);assert.doesNotMatch(html,/\d+%/);assert.equal(JSON.stringify(shops),original);
  assert.match(renderExploreView({shops,total:42}),/共 42 家/);assert.match(renderExploreView({shops,total:0}),/本頁 2 家/);
  assert.match(renderExploreView({shops:[]}),/登入查看/);assert.doesNotMatch(renderExploreView({shops:[]}),/data-explore-balance>0/);
});

test('card rendering uses only real supplied shops and complete safe images',()=>{
  const html=renderExploreCards([{...shops[0],image_url:'https://images.example.test/a.png'}]);
  assert.equal((html.match(/<article /g)||[]).length,1);assert.match(html,/src="https:\/\/images\.example\.test\/a\.png"/);assert.match(html,/loading="lazy"/);
  assert.match(html,/合成餐飲店/);assert.match(html,/合成地區一號/);assert.match(html,/依實際店家介紹顯示/);assert.match(html,/前往店家/);
  assert.equal(renderExploreCards([]),'');
});


const read = name => readFileSync(new URL('../'+name,import.meta.url),'utf8');

test('explore cover accepts its enclosing native button hit but rejects overlays and other cards',()=>{
  const source=read('js/modules/store-cover-media.js');
  const start=source.indexOf('function visible('),end=source.indexOf('function sync(',start);
  assert.ok(start>=0&&end>start);
  const photoButton={},poster={},otherButton={},overlay={};
  let hit=poster;
  const visible=vm.runInNewContext(source.slice(start,end)+';visible',{
    document:{elementFromPoint:()=>hit},window:{innerWidth:390,innerHeight:844}
  });
  const cover={isConnected:true,getBoundingClientRect:()=>({left:0,top:0,right:180,bottom:120,width:180,height:120}),
    contains:node=>node===poster,closest:selector=>selector==='button.shop-explore-photo'?photoButton:null};
  const entry={cover,ratio:1,isCurrent:()=>true};
  assert.equal(visible(entry,false),true);
  hit=photoButton;
  assert.equal(visible(entry,false),true,'Native touch hit may resolve directly to the photo button');
  assert.equal(visible(entry,true),false,'Open modal still stops covered cards');
  hit=otherButton;assert.equal(visible(entry,false),false);
  hit=overlay;assert.equal(visible(entry,false),false);
  hit=poster;assert.equal(visible({...entry,ratio:0},false),false);
  assert.equal(visible({...entry,isCurrent:()=>false},false),false);
});

test('wallet warmup and explore entry use the same store stylesheet version',()=>{
  const url=/css\/store-shop\.css\?[^'" ]+/;
  const wallet=read('js/modules/home-discovery-20261110.js').match(url)?.[0];
  const entry=read('js/modules/store-shop-entry.js').match(url)?.[0];
  const standalone=read('store-shop.html').match(url)?.[0];
  assert.ok(wallet&&entry&&standalone);
  assert.equal(wallet,entry);assert.equal(wallet,standalone);
});
