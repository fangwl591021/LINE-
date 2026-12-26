import test from 'node:test';
import assert from 'node:assert/strict';
import {handleExchangeMediaUpload, verifyExchangeMedia, publicExchangeMedia} from '../worker/exchange-zone-media.mjs';
import worker from '../worker-entry.mjs';

const uid = 'U'+'a'.repeat(32), peer = 'U'+'b'.repeat(32);
const png = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0]);
const box = (tag, data) => { const bytes = new Uint8Array(8 + data.length); new DataView(bytes.buffer).setUint32(0,bytes.length); bytes.set(new TextEncoder().encode(tag),4); bytes.set(data,8); return bytes; };
const mp4 = new Uint8Array([...box('ftyp',new TextEncoder().encode('isom0000')),...box('moov',new Uint8Array([1])),...box('mdat',new Uint8Array([1]))]);
function fixture(){
  const objects = new Map();
  const env = { IMG_BUCKET: { async put(key, bytes, metadata){ const object={key,size:bytes.length,...metadata};objects.set(key,object);return object; }, async head(key){return objects.get(key)||null;} } };
  function upload(file,mime,user=uid,size=file.length){return handleExchangeMediaUpload(new Request('https://worker.test/v1/exchange-zone/media',{method:'POST',headers:{'Content-Type':mime,'X-Exchange-Media-Size':String(size)},body:file}),env,async()=>user?{userId:user}:null);}
  return {env,objects,upload};
}
test('authenticated image and MP4 upload keeps content type and opaque ownership; public URLs have no UID',async()=>{
  const f=fixture();
  const photoResponse=await f.upload(png,'image/png'),videoResponse=await f.upload(mp4,'video/mp4');
  assert.equal(photoResponse.status,201);assert.equal(videoResponse.status,201);
  const photo=(await photoResponse.json()).media,video=(await videoResponse.json()).media;
  assert.equal(photo.type,'image');assert.equal(video.type,'video');
  const refs=await verifyExchangeMedia([photo,video],f.env,uid);
  assert.deepEqual(refs,[{key:photo.key,type:'image'},{key:video.key,type:'video'}]);
  const wall=publicExchangeMedia(JSON.stringify(refs),f.env,false);
  assert.deepEqual(wall.map(m=>m.type),['image','video']);assert.ok(wall.every(m=>!('key' in m)&&!m.url.includes(uid)));
  assert.equal(publicExchangeMedia(JSON.stringify(refs),f.env,true)[0].key,photo.key);
  await assert.rejects(verifyExchangeMedia([photo],f.env,peer),/屬於您的帳號/);
  await assert.rejects(verifyExchangeMedia([photo,photo],f.env,uid),/最多/);
  await assert.rejects(verifyExchangeMedia([{...photo,key:'other-media/photo.png'}],f.env,uid),/格式/);
  assert.equal(await verifyExchangeMedia(undefined,f.env,uid),undefined);
  assert.deepEqual(await verifyExchangeMedia([],f.env,uid),[]);
  assert.deepEqual(publicExchangeMedia('malformed',f.env),[]);
});
test('anonymous, oversized, mismatched length, active HTML and invalid MP4 cannot write objects',async()=>{
 const f=fixture();
 for(const result of [await f.upload(png,'image/png',null),await f.upload(png,'image/png',uid,9*1024*1024),await f.upload(png,'image/png',uid,png.length+1),await f.upload(png,'text/html'),await f.upload(png,'video/mp4')])assert.ok(result.status>=400);
 assert.equal(f.objects.size,0);
 const preflight=await worker.fetch(new Request('https://worker.test/v1/exchange-zone/media',{method:'OPTIONS'}),{},{});
 assert.equal(preflight.status,204);assert.match(preflight.headers.get('Access-Control-Allow-Headers'),/X-Exchange-Media-Size/);
 const denied=await worker.fetch(new Request('https://worker.test/v1/exchange-zone/media',{method:'POST'}),{},{});
 assert.equal(denied.status,403);
});
