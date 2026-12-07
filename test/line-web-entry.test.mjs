import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {serveLineWeb} from '../worker/line-web-entry.mjs';

const home='https://line.smartmenu.tw';
const pages='https://fangwl591021.github.io/LINE-/';

test('homepage aliases read the same public HTML while keeping LIFF callbacks and session data local', async()=>{
  for (const path of ['/', '/index.html', '/LINE-/','/LINE-/index.html']) {
    const res=await serveLineWeb(new Request(home+path+'?code=sample&liff.state=sample&ref=sample',{
      headers:{Authorization:'Bearer fixture',Cookie:'session=fixture',Referer:home+'/?code=sample'},
    }), async(url,init)=>{
      assert.equal(url,pages+'index.html');
      assert.deepEqual([...init.headers],[]);
      assert.equal(init.redirect,'manual');
      return new Response('<title>點數通</title>',{headers:{'Content-Type':'text/html','Set-Cookie':'unexpected=yes'}});
    });
    assert.equal(res.status,200);
    assert.equal(res.headers.get('location'),null);
    assert.equal(res.headers.get('set-cookie'),null);
    assert.equal(res.headers.get('cache-control'),'no-store');
    assert.equal(await res.text(),'<title>點數通</title>');
  }
  const alias=await serveLineWeb(new Request(home+'/LINE-?liff.state=fixture'));
  assert.equal(alias.status,308);
  assert.equal(alias.headers.get('location'),home+'/LINE-/?liff.state=fixture');
});

test('new origin serves published app files and forwards asset range and conditional metadata', async()=>{
  for (const file of ['admin.html','store-shop.html','manifest.webmanifest','js/config.js','js/vendor/qrcode-generator-2.0.4.mjs','css/store-shop.css','assets/%E6%B8%AC%E8%A9%A6.webp']) {
    const res=await serveLineWeb(new Request(home+'/'+file+'?v=3'),async(url)=>{
      assert.equal(url,pages+file);
      return new Response('public fixture');
    });
    assert.equal(res.status,200);
  }
  const media=await serveLineWeb(new Request(home+'/assets/fixture.mp4',{
    headers:{Range:'bytes=0-2','If-Range':'etag'},
  }),async(url,init)=>{
    assert.equal(url,pages+'assets/fixture.mp4');
    assert.deepEqual([...init.headers],[['if-range','etag'],['range','bytes=0-2']]);
    return new Response('abc',{status:206,headers:{'Content-Range':'bytes 0-2/60','Content-Type':'video/mp4'}});
  });
  assert.equal(media.status,206);
  assert.equal(media.headers.get('content-range'),'bytes 0-2/60');
  assert.equal(await media.text(),'abc');
  const assetHead=await serveLineWeb(new Request(home+'/js/config.js',{method:'HEAD'}),async(url,init)=>{
    assert.equal(init.method,'HEAD');
    return new Response(null,{headers:{'Content-Type':'text/javascript'}});
  });
  assert.equal(assetHead.status,200);
  assert.equal(await assetHead.text(),'');
});

test('proxy confines reads to published project assets and does not follow upstream redirects', async()=>{
  let reads=0;
  const upstream=()=>{reads++;throw Error('unexpected upstream read');};
  for (const url of ['https://shop.smartmenu.tw/','http://line.smartmenu.tw/','https://line.smartmenu.tw:444/',
    home+'/v1/store-shop',home+'/worker-entry.mjs',home+'/js/%2fother.js',home+'/assets/.hidden.svg',home+'/docs/test.html']) {
    assert.equal((await serveLineWeb(new Request(url),upstream)).status,404);
  }
  assert.equal((await serveLineWeb(new Request(home+'/',{method:'POST'}),upstream)).status,405);
  assert.equal(reads,0);
  const redirect=await serveLineWeb(new Request(home+'/'),async()=>new Response(null,{status:302,headers:{Location:'https://outside.invalid/'}}));
  assert.equal(redirect.status,502);
  assert.equal(redirect.headers.get('location'),null);
});

test('cutover marker is public, uncached and local to the new origin',async()=>{
  const response=await serveLineWeb(new Request(home+'/.well-known/points-pass-liff-home',{method:'HEAD'}),()=>{
    throw Error('unexpected upstream request');
  });
  assert.equal(response.status,204);
  assert.equal(response.headers.get('access-control-allow-origin'),'https://fangwl591021.github.io');
  assert.equal(response.headers.get('cache-control'),'no-store');
});

test('old homepage bookmarks preserve invite parameters after cutover and leave SDK callbacks in place',async()=>{
  const script=readFileSync(new URL('../js/legacy-liff-home.js',import.meta.url),'utf8');
  function fixture(href,status=204){
    const calls=[],navigations=[];
    const window={location:{href,replace:url=>navigations.push(url)}};
    vm.runInNewContext(script,{window,URL,AbortController,setTimeout,clearTimeout,fetch:async(url,init)=>{
      calls.push(url);
      assert.equal(init.credentials,'omit');
      return {status};
    }});
    return {open:id=>window.redirectLegacyPointsPassHome(id||'1660923784-vViMTZ1y'),calls,navigations};
  }
  const old=fixture(pages+'?ref=fixture&net=admin&friend_referral_challenge=fixture');
  assert.equal(await old.open(),true);
  assert.deepEqual(old.navigations,[home+'/?ref=fixture&net=admin&friend_referral_challenge=fixture']);
  const admin=fixture(pages+'admin.html?tab=bonus');
  assert.equal(await admin.open(),true);
  assert.deepEqual(admin.navigations,[home+'/admin.html?tab=bonus']);
  const before=fixture(pages,404);
  assert.equal(await before.open(),false);
  for (const path of ['?liff.state=fixture','?code=fixture','?liffRedirectUri=fixture','#access_token=fixture']) {
    const callback=fixture(pages+path);
    assert.equal(await callback.open(),false);
    assert.deepEqual(callback.calls,[]);
  }
  const nfc=fixture(pages+'?nfcAct=fixture');
  assert.equal(await nfc.open('1660923784-cOH9Hvsv'),false);
  assert.deepEqual(nfc.calls,[]);
  const newSite=fixture(home+'/');
  assert.equal(await newSite.open(),false);
  assert.deepEqual(newSite.calls,[]);
});
