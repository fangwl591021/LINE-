const maxVideoBytes = 20 * 1024 * 1024;

export async function prepareStoreVideoPoster(file,upload) {
  if (file.type !== 'video/mp4' && (file.type || !/\.mp4$/i.test(file.name))) {
    throw new Error('請選擇 MP4 影片');
  }
  if (!file.size || file.size > maxVideoBytes) throw new Error('影片須為 20MB 以下的非空白 MP4 檔案');
  let source;
  try {
    source=URL.createObjectURL(file);
    return {poster:await firstFrame(source),videoUrl:''};
  } catch {
    // Some WebViews can play network MP4 but reject the exact same local blob.
    const uploaded=await upload(uploadWithFrame);
    try {
      if(!uploaded.frameUrl)throw new Error('影片預覽暫時無法使用');
      return {poster:await uploadedFirstFrame(uploaded.frameUrl),videoUrl:uploaded.url};
    } catch {
      const error=new Error('無法擷取影片縮圖，請選擇可播放的 MP4');
      error.code='POSTER_UNAVAILABLE';
      error.videoUrl=uploaded.url;
      throw error;
    }
  } finally {
    if(source)URL.revokeObjectURL(source);
  }
}

async function uploadedFirstFrame(source){
  const url=new URL(source);
  const frame=document.createElement('iframe'),channel=new MessageChannel();
  frame.src=url.origin+'/v1/store-shop/cover-frame/player';
  frame.title='擷取影片縮圖';
  frame.tabIndex=-1;
  frame.referrerPolicy='no-referrer';
  frame.setAttribute('aria-hidden','true');
  frame.style.cssText='position:fixed;top:0;left:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
  let timer;
  try{
    return await new Promise((resolve,reject)=>{
      const failed=()=>reject(new Error('無法讀取影片畫面'));
      timer=setTimeout(failed,15000);
      channel.port1.onmessage=event=>{
        if(typeof event.data==='string'&&event.data.startsWith('data:image/jpeg;base64,'))resolve(event.data);
        else failed();
      };
      frame.onerror=failed;
      frame.onload=()=>frame.contentWindow.postMessage(url.pathname,url.origin,[channel.port2]);
      document.body.append(frame);
    });
  }finally{
    clearTimeout(timer);
    channel.port1.close();
    frame.remove();
  }
}

export async function firstFrame(source, {withDimensions=false}={}){
  const video = document.createElement('video');
  video.preload = 'auto';
  video.defaultMuted = video.muted = true;
  video.playsInline = true;
  video.style.cssText='position:fixed;top:0;left:0;width:auto;height:auto;max-width:none;max-height:none;opacity:0;pointer-events:none';
  video.setAttribute('aria-hidden','true');
  document.body.append(video);
  const canvas=document.createElement('canvas');
  const context=canvas.getContext('2d',{willReadFrequently:true});
  try {
    return await new Promise((resolve,reject)=>{
      let playing=false,done=false,width=0,height=0;
      const rememberSize=()=>{
        if(video.videoWidth*video.videoHeight>width*height){
          width=video.videoWidth;height=video.videoHeight;
        }
      };
      const failed=()=>finish(new Error('無法讀取影片畫面'));
      const finish = error => {
        if(done)return;
        done=true;
        clearTimeout(timer);
        clearInterval(poll);
        video.onloadedmetadata=video.onloadeddata=video.oncanplay=video.onerror=null;
        video.pause();
        if(error)return reject(error);
        try{
          let jpeg=canvas.toDataURL('image/jpeg',0.9);
          if(withDimensions && jpeg.length>1300000)jpeg=canvas.toDataURL('image/jpeg',0.72);
          if(!jpeg.startsWith('data:image/jpeg;base64,'))throw new Error('影片縮圖產生失敗');
          resolve(withDimensions ? {jpeg,width,height} : jpeg);
        }catch(e){reject(e);}
      };
      const capture=()=>{
        if(done||video.readyState<2||!video.videoWidth||!video.videoHeight)return;
        try{
          rememberSize();
          const scale=Math.min(1,1200/Math.max(width,height));
          canvas.width=Math.max(1,Math.round(width*scale));
          canvas.height=Math.max(1,Math.round(height*scale));
          context.drawImage(video,0,0,canvas.width,canvas.height);
          // loadeddata can precede visible pixels. Skip transparent or black frames at the start.
          const pixels=context.getImageData(0,0,canvas.width,canvas.height).data;
          let visible=0;
          const threshold=Math.min(12,Math.ceil(pixels.length/64));
          for(let i=0;i<pixels.length;i+=64){
            if(pixels[i+3]&&Math.max(pixels[i],pixels[i+1],pixels[i+2])>12&&++visible>=threshold)return finish();
          }
          if(video.currentTime>=0.6||video.ended)return failed();
          if(!playing){
            playing=true;
            video.play().catch(()=>{
              if(!done&&Number.isFinite(video.duration))video.currentTime=Math.min(0.05,video.duration/2);
            });
          }
        }catch(e){finish(e);}
      };
      const timer=setTimeout(failed,5000);
      const poll=setInterval(capture,50);
      video.onloadedmetadata=rememberSize;
      video.onloadeddata=video.oncanplay=capture;
      video.onerror=failed;
      video.src = source;
      video.load();
    });
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
  }
}

export async function uploadStoreCoverVideo(base,token,file,target) {
  return (await uploadWithFrame(base,token,file,target)).url;
}

async function uploadWithFrame(base,token,file,target) {
  if (!base || !token) throw new Error('請重新登入後上傳店面影片');
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(),120000);
  try {
    const endpoint = target
      ? `${base}/v1/store-shop/admin/catalog?` + new URLSearchParams({shop:target.id,version:String(target.version)})
      : `${base}/v1/store-shop/cover-video`;
    const response = await fetch(endpoint,{
      method:'POST',
      headers:{Authorization:`Bearer ${token}`,'Content-Type':'video/mp4','X-Store-Video-Size':String(file.size)},
      body:file,signal:controller.signal
    });
    const result = await response.json().catch(()=>null);
    if (!response.ok || !result?.success || !result.url) throw new Error(result?.error || '影片上傳失敗，請重試');
    const uploaded = new URL(result.url);
    if (uploaded.protocol !== 'https:' || uploaded.username || uploaded.password) throw new Error('上傳服務回傳的影片網址無效');
    const frameUrl=/^\/v1\/store-shop\/cover-frame\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.mp4$/.test(result.frame_path||'') ? base+result.frame_path : '';
    return {url:uploaded.href,frameUrl};
  } catch(error) {
    if (controller.signal.aborted) throw new Error('影片上傳逾時，店面封面尚未變更');
    throw error;
  } finally { clearTimeout(timer); }
}
