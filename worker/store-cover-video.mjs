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
  const ticket=crypto.randomUUID(),frame_proof=await storeCoverHash(new TextEncoder().encode(ticket));
  const object=await env.IMG_BUCKET.put(key,bytes,{httpMetadata:{contentType:'video/mp4',cacheControl:'public, max-age=31536000, immutable'},customMetadata:{owner_proof,sha256,media:'store-cover-video-v1',frame_proof}});
  if(!object)rejectCoverVideo('影片儲存尚未確認成功，請重試',503);
  return {success:true,url:base+'/'+key,frame_path:'/v1/store-shop/cover-frame/'+ticket+'/'+key.slice(STORE_COVER_PREFIX.length)};
}

// Isolated player for WebViews that refuse canvas reads on cross-origin media.
// No dynamic HTML, credentials or redirects. The caller supplies its upload ticket
// over a private message port, not in the embedding page's URL or referrer.
function coverFramePlayer(){
  return new Response(`<!doctype html><meta charset="utf-8"><title>店面影片縮圖</title>
<video muted playsinline preload="auto"></video>
<script>
window.onmessage = event => {
  const port = event.ports[0];
  if (event.source !== parent || !port || typeof event.data !== 'string' ||
      !/^[/]v1[/]store-shop[/]cover-frame[/][a-f0-9-]{36}[/][a-f0-9-]{36}[.]mp4$/.test(event.data)) return;
  window.onmessage = null;
  const v = document.querySelector('video'), c = document.createElement('canvas');
  const ctx = c.getContext('2d', {willReadFrequently:true});
  let started=false,done=false;
  function finish(result){
    if(done)return;
    done=true;
    clearInterval(poll);
    v.pause();
    port.postMessage(result);
    port.close();
  }
  function capture(){
    if(done||v.readyState<2||!v.videoWidth||!v.videoHeight)return;
    try {
      const scale=Math.min(1,1200/Math.max(v.videoWidth,v.videoHeight));
      c.width=Math.max(1,Math.round(v.videoWidth*scale));
      c.height=Math.max(1,Math.round(v.videoHeight*scale));
      ctx.drawImage(v,0,0,c.width,c.height);
      const data=ctx.getImageData(0,0,c.width,c.height).data;
      let count=0;
      for(let i=0;i<data.length;i+=64){
        if(data[i+3]&&Math.max(data[i],data[i+1],data[i+2])>12&&++count>=12)return finish(c.toDataURL('image/jpeg',0.9));
      }
      if(v.currentTime>=0.6||v.ended)return finish('');
      if(!started){started=true;v.play().catch(()=>{if(!done&&Number.isFinite(v.duration))v.currentTime=Math.min(.05,v.duration/2);});}
    }catch{finish('');}
  }
  const poll=setInterval(capture,50);
  v.onloadeddata=v.oncanplay=capture;
  v.onerror=()=>finish('');
  v.muted=true;
  v.src=event.data;
  v.load();
};
</script>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',
    'Content-Security-Policy':"default-src 'none'; media-src 'self'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors https://line.smartmenu.tw https://fangwl591021.github.io",
    'X-Content-Type-Options':'nosniff'}});
}

// Temporary, read-only MP4 source for browsers that cannot decode local blob URLs.
// The permanent storefront URL never includes the preview ticket.
export async function readCoverFrameSource(request,env){
  const url=new URL(request.url);
  if(request.method==='GET'&&url.pathname==='/v1/store-shop/cover-frame/player'&&!url.search)return coverFramePlayer();
  const match=/^\/v1\/store-shop\/cover-frame\/([a-f0-9-]{36})\/([a-f0-9-]{36}\.mp4)$/.exec(url.pathname);
  const headers={'Access-Control-Allow-Origin':'*','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
  const missing=()=>new Response(null,{status:404,headers});
  if(!match||url.search||!['HEAD','GET'].includes(request.method))return missing();
  const key=STORE_COVER_PREFIX+match[2];
  if(!STORE_COVER_KEY.test(key))return missing();
  const info=await env.IMG_BUCKET.head(key);
  if(!info||info.customMetadata?.media!=='store-cover-video-v1'||info.httpMetadata?.contentType!=='video/mp4'||
     !(info.uploaded instanceof Date&&info.uploaded.getTime()>Date.now()-600000)||
     info.customMetadata.frame_proof!==await storeCoverHash(new TextEncoder().encode(match[1])))return missing();
  const size=info.size,range=request.headers.get('Range');
  let start=0,end=size-1;
  if(range!==null){
    const parts=/^bytes=(\d*)-(\d*)$/.exec(range);
    const invalid=()=>new Response(null,{status:416,headers:{...headers,'Content-Range':'bytes */'+size}});
    if(!parts||(!parts[1]&&!parts[2]))return invalid();
    start=parts[1]?Number(parts[1]):Math.max(0,size-Number(parts[2]));
    if(parts[1]&&parts[2])end=Math.min(end,Number(parts[2]));
    if(start>end)return invalid();
    headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
  }
  const length=end-start+1;
  Object.assign(headers,{'Accept-Ranges':'bytes','Content-Type':'video/mp4','Content-Length':String(length)});
  const options={status:range?206:200,headers};
  if(request.method==='HEAD')return new Response(null,options);
  const object=await env.IMG_BUCKET.get(key,{range:{offset:start,length},onlyIf:{etagMatches:info.etag}});
  return object?.body?new Response(object.body,options):missing();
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
