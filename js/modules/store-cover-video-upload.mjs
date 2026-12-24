const maxVideoBytes = 20 * 1024 * 1024;

export async function prepareStoreVideoPoster(file) {
  if (file.type !== 'video/mp4' && (file.type || !/\.mp4$/i.test(file.name))) {
    throw new Error('請選擇 MP4 影片');
  }
  if (!file.size || file.size > maxVideoBytes) throw new Error('影片須為 20MB 以下的非空白 MP4 檔案');
  const source = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  try {
    await new Promise((resolve,reject)=>{
      const finish = error => {
        clearTimeout(timer);
        video.removeEventListener('loadeddata',ready);
        video.removeEventListener('canplay',ready);
        video.removeEventListener('error',failed);
        error ? reject(error) : resolve();
      };
      const ready = () => { if (video.readyState >= 2 && video.videoWidth && video.videoHeight) finish(); };
      const failed = () => finish(new Error('無法讀取影片，請選擇可播放的 MP4'));
      const timer = setTimeout(()=>finish(new Error('影片讀取逾時，請重新選擇')),20000);
      video.addEventListener('loadeddata',ready);
      video.addEventListener('canplay',ready);
      video.addEventListener('error',failed);
      video.src = source;
    });
    const scale = Math.min(1,1200/Math.max(video.videoWidth,video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1,Math.round(video.videoWidth*scale));
    canvas.height = Math.max(1,Math.round(video.videoHeight*scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('裝置無法產生影片縮圖');
    context.drawImage(video,0,0,canvas.width,canvas.height);
    const poster = canvas.toDataURL('image/jpeg',0.9);
    if (!poster.startsWith('data:image/jpeg;base64,')) throw new Error('影片縮圖產生失敗');
    return poster;
  } catch(error) {
    // Only decoding/canvas errors can use a manually chosen poster. Size and type checks above remain mandatory.
    const failure = new Error(error.message || '無法擷取影片縮圖');
    failure.code = 'POSTER_UNAVAILABLE';
    throw failure;
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(source);
  }
}

export async function uploadStoreCoverVideo(base,token,file,target) {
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
    return uploaded.href;
  } catch(error) {
    if (controller.signal.aborted) throw new Error('影片上傳逾時，店面封面尚未變更');
    throw error;
  } finally { clearTimeout(timer); }
}
