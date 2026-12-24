import test from 'node:test';
import assert from 'node:assert/strict';
import {handleStoreShop} from '../worker/store-shop.mjs';
import {handleStoreAdminCatalog} from '../worker/store-admin-catalog.mjs';
import {storeInviteProfileView} from '../workerbackup.js';
import {createListingFixture,OWNER,ADMIN,SHOP} from './fixtures/store-listing-catalog.mjs';

const base='https://pub-1e42b8765b1e4675bfb7be60f0e785ca.r2.dev';
const poster='https://public.example.com/poster.png';
const box=(type,payload)=>{
  const bytes=Buffer.alloc(8+payload.length);bytes.writeUInt32BE(bytes.length);bytes.write(type,4,'ascii');Buffer.from(payload).copy(bytes,8);return bytes;
};
// Minimal structural container fixture for header verification, not playable media.
const mp4=variation=>Buffer.concat([box('ftyp',Buffer.from('isom\0\0\0\0isommp42')),box('moov',[0,0,0,1]),box('mdat',[1,2,3,variation])]);
function fixture(t){
  const f=createListingFixture({existing:true}),objects=new Map();t.after(f.close);
  f.env.IMG_BUCKET={async put(key,bytes,metadata){objects.set(key,{size:bytes.length,...metadata});return objects.get(key);},async head(key){return objects.get(key)||null;}};
  async function upload(bytes=mp4(1),{uid=OWNER,size=bytes.length,type='video/mp4',contentLength,customLength=true}={}){
    const headers={'Content-Type':type};if(uid)headers.Authorization='Bearer '+uid;
    if(customLength)headers['X-Store-Video-Size']=String(size);if(contentLength!==undefined)headers['Content-Length']=String(contentLength);
    const req=new Request('https://app.com/v1/store-shop/cover-video',{method:'POST',headers,body:bytes});
    const response=await handleStoreShop(req,f.env,f.fetcher);return {http:response.status,...await response.json()};
  }
  const store=(extra={})=>({name:'更新咖啡店',description:'合法店面介紹',status:'active',version:f.sql.prepare('SELECT version FROM store_shop_stores WHERE id=?').get(SHOP).version,image_url:poster,...extra});
  return {...f,upload,objects,store};
}

function adminUpload(f,uid=ADMIN,query='shop='+SHOP+'&version=1',fetcher=f.fetcher){
  const body=mp4(4);
  const request=new Request('https://app.com/v1/store-shop/admin/catalog?'+query,{method:'POST',body,
    headers:{Authorization:'Bearer '+uid,'Content-Type':'video/mp4','X-Store-Video-Size':String(body.length)}});
  return handleStoreAdminCatalog(request,f.env,storeInviteProfileView,fetcher);
}

test('admin MP4 uses the selected shop owner and requires a separate reviewed and audited commit',async t=>{
  const f=fixture(t),query='shop='+SHOP+'&version=1';
  assert.equal((await adminUpload(f,OWNER)).status,403);
  for(const invalid of [query+'&owner_uid='+ADMIN,query+'&shop='+SHOP,'shop='+SHOP,query+'&version=1']){
    assert.equal((await adminUpload(f,ADMIN,invalid)).status,400);
  }
  assert.equal((await adminUpload(f,ADMIN,'shop='+SHOP+'&version=2')).status,409);
  assert.equal(f.objects.size,0);
  const response=await adminUpload(f),result=await response.json();
  assert.equal(response.status,200,JSON.stringify(result));assert.equal(f.objects.size,1);
  assert.equal((await f.call('/manage')).shop.cover_video_url,'');
  const edit={type:'store',id:SHOP,shop_id:SHOP,version:1,shop_version:1,request_key:crypto.randomUUID(),changes:{image_url:poster,cover_video_url:result.url}};
  for(let i=0;i<2;i++)assert.equal((await f.call('/admin/catalog',edit,ADMIN)).http,200);
  assert.equal(f.count('store_catalog_admin_audit'),1);assert.equal(f.state.providerCalls,1);
  assert.equal((await f.call('/manage')).shop.cover_video_url,result.url);
  assert.equal((await f.call('?shop='+SHOP,null,null)).shop.cover_video_url,result.url);
  assert.equal((await adminUpload(f)).status,409);
});

test('admin MP4 rechecks both shop version and authority after reading the file',async t=>{
  for(const [mutation,status] of [['UPDATE store_shop_stores SET version=version+1',409],["UPDATE users SET role='store' WHERE role='admin'",403]]){
    const f=fixture(t);let calls=0;
    const response=await adminUpload(f,ADMIN,undefined,(...args)=>{
      if(++calls===2)f.sql.exec(mutation);
      return f.fetcher(...args);
    });
    assert.equal(response.status,status);assert.equal(f.objects.size,0);
  }
});

test('MP4 upload is authenticated, bounded, validates raw bytes and writes only a new owner-bound object',async t=>{
  const f=fixture(t),original=f.sql.prepare('SELECT * FROM store_shop_stores').get();
  assert.equal((await f.upload(mp4(1),{uid:null})).http,401);
  assert.equal((await f.upload(mp4(1),{type:'image/png'})).http,415);
  assert.equal((await f.upload(mp4(1),{size:20*1024*1024+1})).http,413);
  assert.equal((await f.upload(mp4(1),{size:mp4(1).length+2})).http,400);
  assert.equal((await f.upload(mp4(1),{size:mp4(1).length,contentLength:mp4(1).length+2})).http,400);
  assert.equal((await f.upload(Buffer.alloc(32))).http,415);
  assert.equal((await f.upload(mp4(1).subarray(0,-1))).http,415);
  assert.equal((await f.upload(mp4(1),{customLength:false})).http,400);
  assert.equal(f.objects.size,0);
  const a=await f.upload(mp4(1),{customLength:false,contentLength:mp4(1).length}),b=await f.upload();
  assert.equal(a.http,200);assert.equal(a.success,true);assert.match(a.url,new RegExp('^'+base.replaceAll('.','\\.')+'/store-media/cover/[0-9a-f-]{36}\\.mp4$'));
  assert.notEqual(a.url,b.url);
  const storage=f.objects.get(a.url.slice(base.length+1)),other=f.objects.get(b.url.slice(base.length+1));
  assert.match(storage.customMetadata.owner_proof,/^[0-9a-f]{64}$/);assert.notEqual(storage.customMetadata.owner_proof,other.customMetadata.owner_proof);assert.ok(!JSON.stringify(storage).includes(OWNER));
  assert.equal(storage.httpMetadata.contentType,'video/mp4');assert.match(storage.customMetadata.sha256,/^[0-9a-f]{64}$/);
  assert.deepEqual(f.sql.prepare('SELECT * FROM store_shop_stores').get(),original);
});

test('first-frame preview permits only the issued MP4 and single byte ranges for ten minutes',async t=>{
  const f=fixture(t),bytes=mp4(1),a=await f.upload(bytes),b=await f.upload(mp4(2));
  const key=new URL(a.url).pathname.slice(1),object=f.objects.get(key);
  Object.assign(object,{uploaded:new Date(),etag:'same'});
  Object.assign(f.objects.get(new URL(b.url).pathname.slice(1)),{uploaded:new Date(),etag:'other'});
  let reads=0;
  f.env.IMG_BUCKET.get=async(id,{range,onlyIf})=>{
    reads++;assert.equal(id,key);assert.equal(onlyIf.etagMatches,'same');
    return {body:bytes.subarray(range.offset,range.offset+range.length)};
  };
  const read=(path=a.frame_path,range='',method='GET')=>handleStoreShop(new Request('https://app.test'+path,{method,headers:range?{Range:range}:{}}),f.env,f.fetcher);
  const player=await read('/v1/store-shop/cover-frame/player');
  assert.equal(player.status,200);
  assert.match(player.headers.get('Content-Security-Policy'),/media-src 'self'.*frame-ancestors https:\/\/line\.smartmenu\.tw https:\/\/fangwl591021\.github\.io$/);
  assert.ok(!(await player.text()).includes(a.frame_path));
  const preflight=await read(a.frame_path,'','OPTIONS');
  assert.match(preflight.headers.get('Access-Control-Allow-Headers'),/Range/);
  const head=await read(a.frame_path,'','HEAD');
  assert.equal(head.status,200);assert.equal(head.body,null);assert.equal(head.headers.get('Content-Length'),String(bytes.length));
  assert.equal((await read(a.frame_path.replace(key.split('/').pop(),b.url.split('/').pop()))).status,404);
  assert.equal((await read(a.frame_path+'?other=1')).status,404);
  assert.equal((await read(a.frame_path,'','POST')).status,404);
  for(const invalid of ['bytes=999-','bytes=2-1','bytes=1-2,4-6','bytes=-0'])assert.equal((await read(a.frame_path,invalid)).status,416);
  assert.equal(reads,0);
  const range=await read(a.frame_path,'bytes=0-1');
  assert.equal(range.status,206);assert.equal(range.headers.get('Content-Range'),'bytes 0-1/'+bytes.length);
  assert.equal(range.headers.get('Access-Control-Allow-Origin'),'*');assert.match(range.headers.get('Cache-Control'),/no-store/);
  assert.deepEqual(Buffer.from(await range.arrayBuffer()),bytes.subarray(0,2));
  assert.deepEqual(Buffer.from(await (await read(a.frame_path,'bytes=-8')).arrayBuffer()),bytes.subarray(-8));
  assert.deepEqual(Buffer.from(await (await read()).arrayBuffer()),bytes);
  object.uploaded=new Date(Date.now()-601000);
  assert.equal((await read()).status,404);assert.equal(reads,3);
});

test('managed video persists for owner and public reads, re-review follows immutable identity; omission preserves and explicit empty clears',async t=>{
  const f=fixture(t),a=await f.upload(mp4(1)),b=await f.upload(mp4(2)),foreign=await f.upload(mp4(3),{uid:ADMIN});
  const rejected=await f.call('/store',f.store({cover_video_url:foreign.url}));assert.equal(rejected.http,400);
  assert.equal((await f.call('/store',f.store({cover_video_url:a.url+'?x=1'}))).http,400);
  assert.equal((await f.call('/store',f.store({cover_video_url:a.url,image_url:''}))).http,400);
  assert.equal(f.state.providerCalls,0);
  const saved=await f.call('/store',f.store({cover_video_url:a.url}));assert.equal(saved.http,200);assert.equal(saved.shop.cover_video_url,a.url);assert.equal(f.state.providerCalls,1);
  assert.equal((await f.call(`/manage`,null)).shop.cover_video_url,a.url);
  assert.equal((await f.call('?shop='+SHOP,null,null)).shop.cover_video_url,a.url);
  assert.equal((await f.call('',null,null)).shops.find(s=>s.id===SHOP).cover_video_url,a.url);
  assert.equal((await f.call('/store',f.store())).shop.cover_video_url,a.url);assert.equal(f.state.providerCalls,1);
  f.resetUsage();assert.equal((await f.call('/store',f.store({cover_video_url:b.url}))).shop.cover_video_url,b.url);assert.equal(f.state.providerCalls,2);
  f.resetUsage();assert.equal((await f.call('/store',f.store({cover_video_url:''}))).shop.cover_video_url,'');assert.equal(f.state.providerCalls,3);
  assert.equal(f.objects.size,3);
});

test('admin catalog accepts old store edit payload without clearing video and rejects changing to another owner’s upload; rejection preserves published store',async t=>{
  const f=fixture(t),a=await f.upload(),b=await f.upload(mp4(2),{uid:ADMIN});
  assert.equal((await f.call('/store',f.store({cover_video_url:a.url}))).http,200);
  const edit=changes=>{const version=f.sql.prepare('SELECT version FROM store_shop_stores WHERE id=?').get(SHOP).version;return f.call('/admin/catalog',{type:'store',id:SHOP,shop_id:SHOP,version,shop_version:version,request_key:crypto.randomUUID(),changes},ADMIN);};
  assert.equal((await edit({description:'新版合法介紹'})).http,200);
  assert.equal((await f.call('/admin/catalog?shop='+SHOP,null,ADMIN)).shop.cover_video_url,a.url);
  assert.equal((await edit({cover_video_url:b.url})).http,400);
  assert.equal(f.sql.prepare('SELECT cover_video_url FROM store_shop_stores WHERE id=?').get(SHOP).cover_video_url,a.url);
  f.resetUsage();assert.equal((await edit({cover_video_url:''})).http,200);
  assert.equal(f.sql.prepare('SELECT cover_video_url FROM store_shop_stores WHERE id=?').get(SHOP).cover_video_url,'');
});
