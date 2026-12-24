// Store cover media is separate from electronic-card media and catalog ownership.
const STORE_COVER_LIMIT=20*1024*1024;
const STORE_COVER_PREFIX='store-media/cover/';
const STORE_COVER_KEY=/^store-media\/cover\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.mp4$/;
export class StoreCoverVideoError extends Error {
  constructor(message,status=400){super(message);this.status=status;}
}
function rejectCoverVideo(message,status){throw new StoreCoverVideoError(message,status);}
function storeCoverBase(env){
  const base=(env.R2_PUBLIC_URL||env.R2_WORKER_URL||'https://pub-1e42b8765b1e4675bfb7be60f0e785ca.r2.dev').replace(/\/$/,'');
  let url;try{url=new URL(base);}catch{rejectCoverVideo('影片儲存服務尚未設定',503);}
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.href.replace(/\/$/,'')!==base)rejectCoverVideo('影片儲存服務尚未設定',503);
  return base;
}
function storeCoverLength(request){
  const lengths=['Content-Length','X-Store-Video-Size'].map(name=>request.headers.get(name)).filter(value=>value!==null);
  if(!lengths.length||lengths.some(value=>!/^\d+$/.test(value)))rejectCoverVideo('缺少正確影片大小');
  const size=Number(lengths[0]);
  if(!Number.isSafeInteger(size)||size>STORE_COVER_LIMIT)rejectCoverVideo('影片不得超過 20 MB',413);
  if(size<24||lengths.some(value=>Number(value)!==size))rejectCoverVideo('影片大小不正確');
  return size;
}
async function readStoreCoverBytes(request,size){
  const reader=request.body?.getReader();
  if(!reader)rejectCoverVideo('缺少影片檔案');
  const bytes=new Uint8Array(size);let offset=0;
  try{
    while(true){
      const {value,done}=await reader.read();if(done)break;
      if(offset+value.length>size)rejectCoverVideo('影片實際大小不符',413);
      bytes.set(value,offset);offset+=value.length;
    }
  }catch(error){await reader.cancel().catch(()=>{});throw error;}
  finally{reader.releaseLock();}
  if(offset!==size)rejectCoverVideo('影片實際大小不符');
  return bytes;
}
// Check MP4 container signature and well-formed top-level boxes. The existing
// listing review inspects the poster and text, not decoded video frames.
function checkStoreCoverMp4(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const tag=offset=>String.fromCharCode(...bytes.subarray(offset,offset+4));
  const invalid=()=>rejectCoverVideo('請上傳有效的 MP4 影片',415);
  let offset=0,ftyp=false,moov=false,mdat=false;
  while(offset+8<=bytes.length){
    let length=view.getUint32(offset),header=8;const type=tag(offset+4);
    if(length===1){if(offset+16>bytes.length)invalid();length=Number(view.getBigUint64(offset+8));header=16;}
    else if(length===0)length=bytes.length-offset;
    if(!Number.isSafeInteger(length)||length<header||offset+length>bytes.length)invalid();
    if(offset===0){
      if(type!=='ftyp'||length<header+8||(length-header-8)%4!==0)invalid();
      const mp4Brand=brand=>/^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash)$/.test(brand);
      ftyp=mp4Brand(tag(offset+header));
      for(let i=offset+header+8;i<offset+length;i+=4)ftyp=ftyp||mp4Brand(tag(i));
      if(!ftyp)invalid();
    }
    if(type==='moov'&&length>header)moov=true;
    if(type==='mdat'&&length>header)mdat=true;
    offset+=length;
  }
  if(offset!==bytes.length||!ftyp||!moov||!mdat)invalid();
}
async function storeCoverHash(bytes){
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('');
}
function storeCoverOwnerProof(uid,key){
  // Public storage metadata must never contain a raw LINE identifier.
  return storeCoverHash(new TextEncoder().encode(JSON.stringify([uid,key])));
}
export async function uploadStoreCoverVideo(request,env,uid,confirmRole){
  if(!/^video\/mp4(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))rejectCoverVideo('請上傳 MP4 影片',415);
  const base=storeCoverBase(env),size=storeCoverLength(request);
  if(!env.IMG_BUCKET)rejectCoverVideo('影片儲存服務尚未啟用',503);
  const bytes=await readStoreCoverBytes(request,size);
  checkStoreCoverMp4(bytes);
  const key=STORE_COVER_PREFIX+crypto.randomUUID()+'.mp4';
  const sha256=await storeCoverHash(bytes),owner_proof=await storeCoverOwnerProof(uid,key);
  if(!await confirmRole())rejectCoverVideo('上架身分已變更，請重新登入確認',403);
  const object=await env.IMG_BUCKET.put(key,bytes,{httpMetadata:{contentType:'video/mp4',cacheControl:'public, max-age=31536000, immutable'},customMetadata:{owner_proof,sha256,media:'store-cover-video-v1'}});
  if(!object)rejectCoverVideo('影片儲存尚未確認成功，請重試',503);
  return {success:true,url:base+'/'+key};
}
export async function verifyStoreCoverVideo(env,uid,value,poster,status){
  if(value==='')return {url:'',identity:''};
  if(typeof value!=='string'||value.length>2048)rejectCoverVideo('影片網址格式不正確');
  const base=storeCoverBase(env);
  const key=value.startsWith(base+'/')?value.slice(base.length+1):'';
  if(!STORE_COVER_KEY.test(key))rejectCoverVideo('請使用本平台上傳的店面影片');
  if(status==='active'&&!poster)rejectCoverVideo('公開店面影片前請上傳展示封面圖片');
  if(!env.IMG_BUCKET)rejectCoverVideo('影片儲存服務尚未啟用',503);
  const object=await env.IMG_BUCKET.head(key);
  if(!object||object.customMetadata?.owner_proof!==await storeCoverOwnerProof(uid,key)||object.customMetadata?.media!=='store-cover-video-v1'||object.httpMetadata?.contentType!=='video/mp4'||!Number.isSafeInteger(object.size)||object.size<24||object.size>STORE_COVER_LIMIT||!(/^[0-9a-f]{64}$/).test(object.customMetadata?.sha256||''))rejectCoverVideo('無法核對此店面的影片，請重新上傳');
  return {url:value,identity:value+'#'+object.customMetadata.sha256};
}
