/* VEO member hosting adapted to point-system membership; no automatic registration or point APIs. */
(function(){
  'use strict';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const stamp=v=>v?new Date(/Z$|[+-]\d\d:\d\d$/.test(v)?v:v.replace(' ','T')+'Z').toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false}):'—';
  const local=v=>{if(!v)return '';const d=new Date(v);return new Date(d.getTime()+8*3600000).toISOString().slice(0,16);};
  const utc=v=>{if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v))throw Error('請填寫活動日期時間');const d=new Date(v+':00+08:00');if(!Number.isFinite(d.getTime())||local(d)!==v)throw Error('日期不正確');return d.toISOString();};
  const closed=e=>e.status!=='active'||Date.parse(e.endsAt)<=Date.now();
  const eventTime=e=>e.endTimeUnspecified?`${stamp(e.startsAt)} · 結束時間未定`:`${stamp(e.startsAt)}–${stamp(e.endsAt)}`;
  const visibilityLabel=e=>e.visibility==='network'?'僅歸屬會員可見':'公開給所有登入平台會員';
  const hostingRequired='僅總管與雙向店家可辦活動。';
  const standardCategories=['活動','課程','交流聯誼','其他'];
  let active;
  function login(){const uid=window.currentUserProfile?.userId,token=window.liff?.isLoggedIn?.()?window.liff.getAccessToken?.():'';if(!uid||!token)throw Error('請先從 LINE 登入並完成會員註冊');return {uid,token};}
  async function api(path,body,scope,timeoutMs=18000){
    const identity=login(),controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),timeoutMs);scope?.controllers.add(controller);
    try{const base=String(window.Config?.API_URL||window.WORKER_URL||'https://line-engine.fangwl591021.workers.dev').replace(/\/+$/,'');
      const response=await fetch(base+'/v1/member-events'+path,{method:body===undefined?'GET':'POST',credentials:'omit',cache:'no-store',signal:controller.signal,headers:{Authorization:'Bearer '+identity.token,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}),result=await response.json();
      const current=login();if(current.uid!==identity.uid||current.token!==identity.token||scope?.closed)throw Error('操作已停止，請重新開啟');
      if(!response.ok||result.success!==true)throw Error(result.error||'會員活動暫時無法完成');return result;
    }catch(e){if(e.name==='AbortError')throw Error('連線逾時，請重試；同一筆活動不會重複建立');throw e;}
    finally{clearTimeout(timeout);scope?.controllers.delete(controller);}
  }
  function modal(title,{opener=document.activeElement,parent}={}){
    if(active){active.dialog.focus();return null;}
    const overflow=document.body.style.overflow,dialog=document.createElement('dialog');dialog.className='me-dialog';dialog.setAttribute('aria-label',title);
    dialog.innerHTML='<header><button type="button" data-back>‹ 返回</button><h2></h2><button type="button" data-close aria-label="關閉會員活動">×</button></header><section class="me-body"></section><p class="me-status" role="status" aria-live="polite"></p>';
    document.body.append(dialog);dialog.showModal();document.body.style.overflow='hidden';
    const state={dialog,body:dialog.querySelector('.me-body'),controllers:new Set(),cleanups:[],closed:false,generation:0,busy:false,onBack:null};active=state;
    state.note=v=>{if(!state.closed)dialog.querySelector('.me-status').textContent=v||'';};
    state.frame=name=>{state.stopCatalogScene?.();state.cleanups.splice(0).forEach(f=>f());state.generation++;state.body.replaceChildren();state.note('');dialog.querySelector('h2').textContent=name;state.body.scrollTop=0;};
    state.close=(force=false)=>{state.closed=true;state.generation++;state.controllers.forEach(c=>c.abort());state.stopCatalogScene?.();state.cleanups.splice(0).forEach(f=>f());dialog.close();dialog.remove();active=null;document.body.style.overflow=overflow;if(opener?.isConnected)opener.focus({preventScroll:true});};
    state.work=async fn=>{if(state.busy||state.closed)return;state.busy=true;state.note('處理中…');try{await fn();if(!state.closed)state.note('');}catch(e){state.note(e.message);}finally{state.busy=false;}};
    dialog.querySelector('[data-close]').onclick=state.close;dialog.querySelector('[data-back]').onclick=()=>{if(!state.busy)(state.onBack||state.close)();};dialog.addEventListener('cancel',e=>{e.preventDefault();state.close();});
    const closeWithParent=()=>{if(!state.closed)state.close();};
    parent?.addEventListener('close',closeWithParent,{once:true});
    const stop=()=>state.cleanups.splice(0).forEach(f=>f());
    window.addEventListener('pagehide',stop);
    // The native file picker can temporarily hide LINE without leaving the draft.
    const visibility=()=>{if(document.hidden&&!state.body.querySelector('.me-form'))stop();};
    document.addEventListener('visibilitychange',visibility);
    dialog.addEventListener('close',()=>{window.removeEventListener('pagehide',stop);document.removeEventListener('visibilitychange',visibility);parent?.removeEventListener('close',closeWithParent);},{once:true});
    state.frame(title);
    return state;
  }
  function button(label,fn,primary=false){const b=document.createElement('button');b.type='button';b.textContent=label;if(primary)b.className='me-primary';b.onclick=fn;return b;}
  function actions(container){const div=document.createElement('div');div.className='me-actions';container.append(div);return div;}
  async function confirm(message){return window.appConfirm?window.appConfirm(message):window.confirm(message);}
  function linkFor(id){return 'https://liff.line.me/1660923784-vViMTZ1y?memberEvent='+encodeURIComponent(id);}
  function managedCover(value){try{const u=new URL(value);return /^\/v1\/member-events\/[0-9a-f-]{36}\/media\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/i.test(u.pathname)?u.pathname:'';}catch{return '';}}
  async function mediaBlob(value,m){
    const path=managedCover(value);if(!path)return value;
    const actor=login(),generation=m.generation,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),18000);m.controllers.add(controller);
    try{const base=String(window.Config?.API_URL||window.WORKER_URL||'https://line-engine.fangwl591021.workers.dev').replace(/\/+$/,'');
      const r=await fetch(base+path,{headers:{Authorization:'Bearer '+actor.token},credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal});
      if(!r.ok)throw Error('DM 暫時無法載入，請重新開啟活動');
      if(!['image/jpeg','image/png','image/webp','application/pdf'].includes(r.headers.get('Content-Type')?.split(';')[0])||Number(r.headers.get('Content-Length'))>4*1024*1024)throw Error('DM 格式不正確');
      const blob=await r.blob(),current=login();if(blob.size>4*1024*1024||m.closed||generation!==m.generation||actor.uid!==current.uid||actor.token!==current.token)throw Error('登入或頁面已變更，請重新開啟');
      const url=URL.createObjectURL(blob);m.cleanups.push(()=>URL.revokeObjectURL(url));return url;
    }finally{clearTimeout(timer);m.controllers.delete(controller);}
  }
  function mountCover(container,e,m,thumbnail=false,open){
    if(!e.coverUrl)return;
    const pdf=/\.pdf(?:$|[?#])/i.test(e.coverUrl),b=button(pdf?'📄 查看完整 DM／PDF':'',open||(()=>m.work(()=>fullDm(m,e))),false);b.className=thumbnail?'me-thumbnail':'me-cover-button';b.setAttribute('aria-label',pdf?'查看完整活動 PDF':'點開完整活動 DM');
    container.prepend(b);if(pdf)return;
    const img=document.createElement('img'),note=document.createElement('span');img.alt=e.title+' 活動 DM';img.className=thumbnail?'me-thumbnail-image':'me-cover';img.referrerPolicy='no-referrer';img.hidden=true;note.textContent='DM 載入中…';b.append(img,note);
    const generation=m.generation;let started=false;
    const load=async()=>{if(started)return;started=true;try{const src=await mediaBlob(e.coverUrl,m);if(m.closed||m.generation!==generation)return;img.src=src;img.hidden=false;note.textContent=thumbnail?'':'點圖片查看完整 DM';img.onerror=()=>{img.hidden=true;note.textContent='DM 暫時無法顯示，點此重試';};}catch{if(!m.closed&&m.generation===generation)note.textContent='DM 載入失敗，點此重試';}};
    if(thumbnail&&typeof IntersectionObserver==='function'){const observer=new IntersectionObserver(entries=>{if(entries.some(x=>x.isIntersecting)){observer.disconnect();void load();}});observer.observe(b);m.cleanups.push(()=>observer.disconnect());}else void load();
  }
  async function fullDm(m,e){
    m.frame('完整活動 DM');m.onBack=()=>m.work(()=>detail(m,e.id));
    const src=await mediaBlob(e.coverUrl,m);if(m.closed)return;
    if(/\.pdf(?:$|[?#])/i.test(e.coverUrl)){const link=document.createElement('a');link.textContent='開啟完整 PDF（另開視窗）';link.href=src;link.target='_blank';link.rel='noopener noreferrer';link.className='me-pdf-link';m.body.append(link);const frame=document.createElement('iframe');frame.title='完整活動 DM PDF';frame.src=src;frame.className='me-pdf';m.body.append(frame);}
    else{const image=document.createElement('img');image.src=src;image.alt=e.title+' 完整活動 DM';image.className='me-full-dm';image.referrerPolicy='no-referrer';m.body.append(image);}
    m.body.append(button('返回活動明細',()=>m.work(()=>detail(m,e.id))));
  }
  // Homepage projection stays separate from official allActivities and uses the same authenticated APIs.
  const home={actor:null,records:[],status:'idle',request:null,media:null};
  const sameActor=(a,b)=>Boolean(a&&b&&a.uid===b.uid&&a.token===b.token);
  const homeVisible=()=>{const page=document.getElementById('page-home');return Boolean(page&&!page.classList.contains('hidden')&&!document.hidden);};
  function stopScope(scope){if(!scope)return;scope.closed=true;scope.controllers.forEach(c=>c.abort());scope.cleanups.splice(0).forEach(f=>f());}
  function resetHome(){stopScope(home.request?.scope);stopScope(home.media);home.request=null;home.media=null;home.actor=null;home.records=[];home.status='idle';document.querySelectorAll('[data-home-member-event]').forEach(el=>el.remove());}
  window.getHomeMemberEvents=()=>{let actor;try{actor=login();}catch{resetHome();return [];}if(!homeVisible()||!sameActor(actor,home.actor)){resetHome();return [];}return home.records.filter(e=>!closed(e));};
  window.readAdvisorMemberEvents=async signal=>{
    const scope={controllers:new Set(),cleanups:[],closed:false};
    const stop=()=>stopScope(scope);
    if(signal?.aborted)throw Error('活動搜尋已取消');
    signal?.addEventListener('abort',stop,{once:true});
    try{return (await api('/overview',undefined,scope)).sessions;}
    finally{signal?.removeEventListener('abort',stop);}
  };
  window.loadHomeMemberEvents=async({force=false}={})=>{
    let actor;try{actor=login();}catch{resetHome();return [];}
    if(!homeVisible()){resetHome();return [];}
    if(!sameActor(actor,home.actor))resetHome();
    if(home.request&&!force)return home.request.promise;
    if(force){stopScope(home.request?.scope);home.request=null;}
    home.actor=actor;home.status='loading';
    const scope={controllers:new Set(),cleanups:[],closed:false,generation:0},request={scope};home.request=request;
    request.promise=(async()=>{try{
      const data=await api('/overview',undefined,scope);if(home.request!==request||!homeVisible()||!sameActor(actor,login()))return [];
      if(!Array.isArray(data.sessions))throw Error('會員活動資料不完整');
      home.records=[...new Map(data.sessions.filter(e=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(e.id)&&!closed(e)).map(e=>[e.id,e])).values()];home.status='ready';
      window.renderHomeActivities?.();return home.records;
    }catch{if(home.request===request&&!scope.closed){home.records=[];home.status='failed';window.renderHomeActivities?.();}return [];
    }finally{if(home.request===request)home.request=null;}})();
    return request.promise;
  };
  async function shareHomeEvent(e){
    if(!window.getHomeMemberEvents().some(row=>row.id===e.id))return;
    const url=linkFor(e.id);try{if(navigator.share){await navigator.share({title:e.title,text:e.title,url});return;}await navigator.clipboard.writeText(url);window.showToast?.('活動報名連結已複製');}
    catch(error){if(error.name!=='AbortError'&&window.getHomeMemberEvents().some(row=>row.id===e.id)){window.showToast?.('請從活動明細複製報名連結',true);window.openMemberEvents('catalog',e.id);}}
  }
  window.renderHomeMemberEvents=(list,filter='全部',matches=null)=>{
    stopScope(home.media);home.media=null;const records=window.getHomeMemberEvents();
    if(!homeVisible()||!home.actor)return 0;
    const scope={controllers:new Set(),cleanups:[],closed:false,generation:0};home.media=scope;let count=0;
    for(const e of records.filter(row=>matches?matches(row.category||'活動'):filter==='全部'||(row.category||'活動')===filter)){
      const article=document.createElement('article');article.className='me-home-card';article.dataset.homeMemberEvent=e.id;
      article.innerHTML=`<div class="me-home-info"><small>會員活動 · ${esc(e.category||'活動')}</small><p class="me-home-time">${esc(stamp(e.startsAt))}</p><h4>${esc(e.title)}</h4><p class="me-home-location">${esc(e.location)}</p><p class="me-home-fee">${esc(e.feeText)}</p></div>`;
      list.append(article);mountCover(article,e,scope,true,()=>window.openMemberEvents('catalog',e.id));
      const a=actions(article);a.className='me-home-actions';a.append(button('詳細',()=>window.openMemberEvents('catalog',e.id)),button('分享',()=>shareHomeEvent(e)));
      const full=e.capacity&&e.registrationCount>=e.capacity,deadline=Date.parse(e.registrationClosesAt)<=Date.now(),join=button(full?'額滿':deadline?'截止':'報名',()=>window.openMemberEvents('catalog',e.id),true);join.disabled=Boolean(full||deadline);a.append(join);count++;
    }
    if(home.status==='loading'||home.status==='failed'){
      const status=document.createElement('div');status.className='me-home-status';status.dataset.homeMemberEvent='status';status.setAttribute('role','status');status.textContent=home.status==='loading'?'會員活動載入中…':'會員活動載入失敗，請重試';
      if(home.status==='failed')status.append(button('重試會員活動',()=>window.loadHomeMemberEvents()));list.append(status);count++;
    }
    return count;
  };
  function watchHome(){
    const page=document.getElementById('page-home');if(!page)return;
    let visible=homeVisible();if(typeof MutationObserver==='function'){const observer=new MutationObserver(()=>{const next=homeVisible();if(next===visible)return;visible=next;if(next)void window.loadHomeMemberEvents();else resetHome();});observer.observe(page,{attributes:true,attributeFilter:['class']});}
    window.addEventListener('pagehide',resetHome);window.addEventListener('pageshow',()=>{if(homeVisible())void window.loadHomeMemberEvents();});document.addEventListener('visibilitychange',()=>{visible=homeVisible();if(visible)void window.loadHomeMemberEvents();else resetHome();});
  }
  watchHome();
  const canOfferHosting=()=>['admin','總管','store','店長'].includes(String(window.currentUser?.role||window.userRole||'').trim().toLowerCase());
  function assertHostingQuota(quota){
    if(quota.limit===0)throw Error(hostingRequired);
    if(!quota.canHost)throw Error('未結束活動已達額度，請等一場結束或取消後再辦活動。');
  }
  function startHosting(m,seed={},after){
    return m.work(async()=>{
      const quota=await api('/eligibility',undefined,m);
      assertHostingQuota(quota);
      if(m.closed)return;
      review(m,seed,after,true);
    });
  }
  window.openUnifiedActivityPublishing=()=>{
    const m=modal('辦活動');
    if(m)void startHosting(m);
  };
  window.canOfferUnifiedActivityHosting=canOfferHosting;
  function hostingQuotaText(quota){
    if(quota.limit===0)return hostingRequired;
    return quota.limit===null?`辦活動不限數量，目前 ${quota.activeCount} 場未結束`:
      `未結束活動 ${quota.activeCount}／${quota.limit} 場`;
  }
  function mountCatalogScene(m,scene){
    const frame=document.createElement('div'),image=document.createElement('img');
    frame.className='me-catalog-scene-frame';image.className='me-catalog-scene';
    image.width=1320;image.height=600;image.decoding='async';image.alt=scene.alt;
    image.addEventListener('error',()=>{image.hidden=true;if(!frame.classList.contains('is-playing'))frame.hidden=true;},{once:true});
    image.src=scene.src;
    frame.append(image);m.body.append(frame);
    if(!scene.motionSrc||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;

    const video=document.createElement('video');
    video.muted=true;video.defaultMuted=true;video.loop=true;video.playsInline=true;video.disablePictureInPicture=true;
    video.setAttribute('aria-hidden','true');
    const toggle=button('播放動畫',()=>{
      wantsPlayback=video.paused;
      syncPlayback();
    });
    toggle.className='me-catalog-motion-toggle';toggle.hidden=true;
    frame.append(video,toggle);
    let wantsPlayback=true,objectUrl;
    const controller=new AbortController();
    const updateLabel=()=>{toggle.textContent=video.paused?'播放動畫':'暫停動畫';};
    const syncPlayback=()=>{
      if(wantsPlayback&&!document.hidden&&objectUrl)void video.play().catch(updateLabel);
      else video.pause();
    };
    video.addEventListener('playing',()=>{frame.hidden=false;frame.classList.add('is-playing');toggle.hidden=false;updateLabel();});
    video.addEventListener('pause',updateLabel);
    video.addEventListener('error',()=>{frame.classList.remove('is-playing');toggle.hidden=true;if(image.hidden)frame.hidden=true;});
    document.addEventListener('visibilitychange',syncPlayback);
    const dispose=()=>{
      controller.abort();video.pause();video.removeAttribute('src');video.load();
      if(objectUrl)URL.revokeObjectURL(objectUrl);
      frame.classList.remove('is-playing');toggle.hidden=true;if(image.hidden)frame.hidden=true;
      document.removeEventListener('visibilitychange',syncPlayback);
      window.removeEventListener('pagehide',dispose);m.stopCatalogScene=null;
    };
    m.stopCatalogScene=dispose;
    window.addEventListener('pagehide',dispose,{once:true});
    return async()=>{
      const timeout=setTimeout(()=>controller.abort(),12000);
      try{
        const response=await fetch(scene.motionSrc,{priority:'low',signal:controller.signal});
        if(!response.ok)return;
        const clip=await response.blob();
        if(controller.signal.aborted)return;
        objectUrl=URL.createObjectURL(clip);video.src=objectUrl;
        if(!frame.hidden)toggle.hidden=false;
        syncPlayback();
      }catch{/* The illustration remains available if the clip cannot load. */}
      finally{clearTimeout(timeout);}
    };
  }
  async function showList(m,view='catalog'){
    const hosting=view==='hosting';
    const scene=view==='catalog'&&m.catalogScene;
    const title=m.listTitle||'會員辦活動';
    let startMotion;
    if(scene){
      m.frame(title);m.onBack=null;
      startMotion=mountCatalogScene(m,scene);
      m.note('活動載入中…');
    }
    const pending=Promise.all([
      api('/overview',undefined,m),
      hosting?api('/eligibility',undefined,m):null,
      hosting?api('/hosting',undefined,m).catch(()=>null):null
    ]);
    void startMotion?.();
    const [data,quota,official]=await pending;
    if(m.closed)return;
    if(!scene){m.frame(title);m.onBack=null;}
    const nav=document.createElement('nav');nav.className='me-tabs';for(const [key,label]of [['catalog','活動列表'],['mine','我的報名'],['hosting','我辦的活動']]){const b=button(label,()=>m.work(()=>showList(m,key)));b.setAttribute('aria-pressed',String(view===key));nav.append(b);}m.body.append(nav);
    if(quota){
      const note=document.createElement('p');note.className='me-muted';
      note.textContent=hostingQuotaText(quota);
      m.body.append(note);
      if(quota.limit!==0){
        if(!quota.canHost)note.textContent+='，請等一場結束或取消後再辦活動。';
        const create=button('＋ 辦活動',()=>startHosting(m),true);create.disabled=!quota.canHost;
        m.body.append(create);
      }
    }
    const records=view==='catalog'?data.sessions:view==='mine'?data.my:data.hosting;
    if(!records.length&&(!hosting||official?.official.length===0)){const p=document.createElement('p');p.textContent='目前沒有紀錄';m.body.append(p);}
    for(const e of records){const article=document.createElement('article');article.className='me-card'+(closed(e)?' me-muted-card':'');article.innerHTML=`<h3>${esc(e.title)}</h3><p class="me-muted">分類：${esc(e.category||'活動')}</p><p>${esc(eventTime(e))}</p><small>${esc(e.organizerName)} · ${closed(e)?e.status==='cancelled'?'已取消':'已結束':visibilityLabel(e)+' · 報名 '+e.registrationCount+(e.capacity?' / '+e.capacity:'')} · ${esc(e.feeText)}</small>${view==='mine'?`<p>${e.registrationStatus==='cancelled'?'已取消報名':e.checkedInAt?'已核銷':'已報名'} · 報名 ${esc(stamp(e.registeredAt))}</p>`:''}`;m.body.append(article);mountCover(article,e,m,true);const a=actions(article);a.append(button('查看活動',()=>m.work(()=>detail(m,e.id,view))));if(view==='hosting')a.append(button('報名名冊',()=>m.work(()=>roster(m,e.id,0,'hosting'))));}
    for(const e of official?.official||[]){
      const article=document.createElement('article');
      article.className='me-card'+(e.ongoing?'':' me-muted-card');
      article.innerHTML=`<h3>${esc(e.title)}</h3><p class="me-muted">進階活動 · ${esc(e.category)} · ${esc(e.status)}</p><p>${esc(String(e.startsAt||'').replace('T',' ').slice(0,16))}</p>`;
      const a=actions(article);
      a.append(button('報名名單／掃碼核銷',()=>{m.close();void window.openCheckinPage(e.id,e.title);}));
      a.append(button('管理活動',()=>{m.close();window.goPage('admin-activities');}));
      if(e.status==='上架')a.append(button('分享',()=>{m.close();void window.openActivityShareModal?.(e.id,e.title);}));
      m.body.append(article);
    }
    if(hosting&&!official){
      const retry=button('重新讀取進階活動',()=>m.work(()=>showList(m,'hosting')));
      m.body.append(retry);
    }
    if(m.body.querySelector(':scope > .me-card')){
      const cards=document.createElement('div');cards.className='me-card-grid';
      cards.append(...m.body.querySelectorAll(':scope > .me-card'));m.body.append(cards);
    }
  }
  async function detail(m,id,returnView='catalog'){
    const data=await api('/'+id,undefined,m),e=data.event,r=data.registration;if(m.closed)return;m.frame(e.title);m.onBack=()=>m.work(()=>showList(m,returnView));
    m.body.innerHTML=`<h3>${esc(e.title)}</h3><p class="me-muted">分類：${esc(e.category||'活動')}</p><p>主辦：${esc(e.organizerName)}</p><p>${esc(eventTime(e))}</p><p>${esc(e.location)}</p><p class="me-description">${esc(e.description)}</p><p>收費：${esc(e.feeText)}</p><p>報名 ${e.registrationCount}${e.capacity?' / '+e.capacity:'（不限人數）'} · 截止 ${esc(stamp(e.registrationClosesAt))}</p><p class="me-muted">${closed(e)?'已結束／取消':visibilityLabel(e)}。收費只作資訊展示，不提供線上付款；此模式不贈點、不扣點。</p>`;
    mountCover(m.body,e,m);
    const a=actions(m.body);
    if(!closed(e)&&r?.status!=='registered'){const b=button(e.capacity&&e.registrationCount>=e.capacity?'已額滿':Date.parse(e.registrationClosesAt)<=Date.now()?'報名截止':'我要報名',()=>m.work(async()=>{await api('/'+id+'/register',{},m);void window.loadHomeMemberEvents({force:true});await detail(m,id,returnView);window.showToast?.('已完成報名');}),true);b.disabled=Date.parse(e.registrationClosesAt)<=Date.now()||Boolean(e.capacity&&e.registrationCount>=e.capacity);a.append(b);}
    if(r?.status==='registered'){const p=document.createElement('p');p.textContent=r.checkedInAt?'已核銷 '+stamp(r.checkedInAt):'已報名';m.body.append(p);if(!r.checkedInAt&&!closed(e)){a.append(button('出示報名 QR',()=>m.work(()=>ticket(m,id,returnView))),button('取消報名',()=>m.work(async()=>{if(!await confirm('取消這場活動的報名？'))return;await api('/'+id+'/cancel',{},m);void window.loadHomeMemberEvents({force:true});await detail(m,id,returnView);})));}}
    if(e.isOwner){a.append(button('報名名單／掃碼核銷',()=>m.work(()=>roster(m,id))));if(!closed(e))a.append(button('編輯活動',()=>review(m,e,()=>detail(m,id,'hosting'))),button('取消活動',()=>m.work(async()=>{if(!await confirm('取消活動？既有報名及核銷紀錄會保留。'))return;await api('/'+id+'/cancel-event',{requestKey:crypto.randomUUID(),revision:e.revision},m);void window.loadHomeMemberEvents({force:true});await detail(m,id,'hosting');await window.loadPersonalAgenda?.();})));}
    if(closed(e)){const p=document.createElement('p');p.textContent=e.status==='cancelled'?'活動已取消':'活動已結束';m.body.append(p);}
    const link=document.createElement('input');link.readOnly=true;link.value=linkFor(id);link.setAttribute('aria-label','報名連結');link.style.cssText='width:100%;margin-top:12px;';m.body.append(link);a.append(button('複製報名連結',()=>m.work(async()=>{try{await navigator.clipboard.writeText(link.value);window.showToast?.('報名連結已複製');}catch{link.focus();link.select();m.note('請長按複製上方網址');}})));
  }
  async function ticket(m,id,returnView){
    m.frame('報名 QR');m.onBack=()=>m.work(()=>detail(m,id,returnView));m.body.innerHTML='<p>交由本場主辦掃描。QR 五分鐘到期，重發後舊碼失效。</p><div class="me-qr"></div><p data-expiry></p>';
    let timer;const generation=m.generation,actor=login();const valid=()=>{const now=login();return !m.closed&&m.generation===generation&&actor.uid===now.uid&&actor.token===now.token;};const renew=async()=>{const data=await api('/'+id+'/ticket',{},m);if(!valid())return;const qr=m.body.querySelector('.me-qr');qr.replaceChildren();if(!window.renderActivityCheckinQr)throw Error('QR 元件未載入，請重新開啟');if(!await window.renderActivityCheckinQr(qr,data.ticket,240,valid))return;m.body.querySelector('[data-expiry]').textContent='有效至 '+stamp(data.expiresAt);clearTimeout(timer);timer=setTimeout(()=>{if(valid()){qr.replaceChildren();m.body.querySelector('[data-expiry]').textContent='QR 已到期，請重新產生';}},Math.max(0,Date.parse(data.expiresAt)-Date.now()));};m.cleanups.push(()=>clearTimeout(timer));m.body.append(button('重新產生 QR',()=>m.work(renew)));await renew();
  }
  async function roster(m,id,offset=0,returnView='detail'){
    const data=await api('/'+id+'/registrations?offset='+offset,undefined,m);if(m.closed)return;m.frame('報名名單');m.onBack=()=>m.work(()=>returnView==='hosting'?showList(m,'hosting'):detail(m,id,'hosting'));const e=data.event;
    m.body.innerHTML=`<h3>${esc(e.title)}</h3><p>有效報名 ${e.registrationCount} · 已核銷 ${e.checkedInCount} · 未到 ${Math.max(0,e.registrationCount-e.checkedInCount)} · 已取消 ${e.cancelledCount}</p><p class="me-muted">最新報名在上方，僅主辦人可查看。</p>`;
    m.body.append(button('開啟核銷掃描器',()=>scanner(m,id,returnView)));for(const r of data.registrations){const a=document.createElement('article');a.className='me-card';a.innerHTML=`<strong>${esc(r.displayName)}</strong><p>${r.status==='cancelled'?'已取消':r.checkedInAt?'已核銷 '+esc(stamp(r.checkedInAt)):'尚未核銷'} · 報名 ${esc(stamp(r.registeredAt))}</p>`;m.body.append(a);}if(!data.registrations.length)m.body.append(document.createTextNode('尚無報名'));const a=actions(m.body);if(offset)a.append(button('上一頁',()=>m.work(()=>roster(m,id,Math.max(0,offset-100),returnView))));if(data.nextOffset!==null)a.append(button('下一頁',()=>m.work(()=>roster(m,id,data.nextOffset,returnView))));a.append(button('重新整理名單',()=>m.work(()=>roster(m,id,offset,returnView))));
  }
  async function decoder(){if(window.jsQR)return;await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='js/vendor/jsQR.js?v=1';script.onload=resolve;script.onerror=()=>{script.remove();reject(Error('掃描元件載入失敗，請重試'));};document.head.append(script);});}
  function scanner(m,id,returnView='detail'){
    m.frame('活動核銷掃描器');m.onBack=()=>m.work(()=>roster(m,id,0,returnView));m.body.innerHTML='<video class="me-camera" playsinline muted></video><p data-scan-status role="status">對準本場活動的報名 QR；只在活動起迄期間可核銷。</p><details><summary>無法使用相機？</summary><label>貼上 QR 內容<input data-ticket-input autocomplete="off"></label></details>';
    const video=m.body.querySelector('video'),status=m.body.querySelector('[data-scan-status]');let stream,timer,starting=false,last='',redeeming=false;const generation=m.generation;
    const valid=()=>!m.closed&&generation===m.generation;const stop=()=>{clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;};m.cleanups.push(stop);
    const redeem=async value=>{if(redeeming||!valid())return;redeeming=true;try{const r=await api('/'+id+'/redeem',{ticket:value},m);if(valid())status.textContent=(r.duplicate?'已核銷，未重複計算。':'核銷成功。')+' '+stamp(r.checkedInAt);}catch(e){if(valid())status.textContent=e.message;}finally{redeeming=false;}};
    m.body.append(button('開始掃描',async()=>{if(starting)return;starting=true;stop();last='';try{await decoder();if(!valid())return;stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:640}},audio:false});if(!valid()){stop();return;}video.srcObject=stream;await video.play();const canvas=document.createElement('canvas'),context=canvas.getContext('2d',{willReadFrequently:true});const tick=async()=>{if(!valid()||!stream)return;if(video.readyState>=2&&video.videoWidth){canvas.width=640;canvas.height=Math.round(video.videoHeight/video.videoWidth*640);context.drawImage(video,0,0,canvas.width,canvas.height);const frame=context.getImageData(0,0,canvas.width,canvas.height),found=window.jsQR(frame.data,frame.width,frame.height,{inversionAttempts:'dontInvert'});if(found?.data&&found.data!==last){last=found.data;await redeem(found.data);}else if(!found)last='';}if(valid()&&stream)timer=setTimeout(tick,250);};void tick();}catch(e){stop();if(valid())status.textContent='無法開啟相機，請允許相機權限或改貼上 QR 內容';}finally{starting=false;}}));m.body.append(button('核銷貼上的 QR',()=>redeem(m.body.querySelector('[data-ticket-input]').value.trim())),button('查看更新名單',()=>m.work(()=>roster(m,id,0,returnView))));
  }
  function review(m,seed,after,unified=false){
    const eventId=seed.id||'',requestKey=crypto.randomUUID(),boundActor=login();m.frame(eventId?'確認活動修改':'確認活動草稿');m.onBack=null;
    const field=(name,label,type,value,extra='')=>`<label>${label}<input name="${name}" type="${type}" required value="${esc(value??'')}" ${extra}></label>`;
    m.body.innerHTML=`<p>確認後才公開給平台會員。私人聯絡人不會公開；不贈點、不扣點。</p><form class="me-form">${field('title','活動名稱','text',seed.title,'maxlength="100"')}${field('category','活動分類','text',seed.category||'活動','maxlength="40" list="member-event-category-options"')}<datalist id="member-event-category-options">${[...standardCategories,'合作商業交流'].map(value=>`<option value="${esc(value)}"></option>`).join('')}</datalist><div class="me-actions" aria-label="常用活動分類">${standardCategories.map(value=>`<button type="button" data-category="${esc(value)}">${esc(value)}</button>`).join('')}</div><p class="me-muted">可選常用分類，或直接輸入自訂名稱（1–40字）。</p><div class="me-times">${field('startsAt','開始時間','datetime-local',local(seed.startsAt))}${field('endsAt','結束時間','datetime-local',seed.endTimeUnspecified?'':local(seed.endsAt))}</div>${field('location','活動地點／線上網址','text',seed.location,'maxlength="300"')}<label>活動內容<textarea name="description" required maxlength="2000" rows="5">${esc(seed.description)}</textarea></label>${field('capacity','人數上限（0 表示不限）','number',seed.capacity??0,'min="0" max="10000" step="1"')}${field('registrationClosesAt','報名截止時間','datetime-local',local(seed.registrationClosesAt||seed.startsAt))}${field('feeText','收費資訊（只作展示，預設免費）','text',seed.feeText??'免費','maxlength="100"')}<label>封面圖片網址（選填）<input name="coverUrl" type="url" value="${esc(seed.coverUrl)}" maxlength="2048" placeholder="https://…"></label><div class="me-actions"><button type="button" data-cancel>取消／返回修改</button><button type="submit" class="me-primary">${eventId?'確認儲存修改':'確認發布活動'}</button></div></form>`;
    m.body.querySelector('p').textContent='確認送出時選擇全平台公開或僅歸屬可見。私人聯絡人不會公開；不贈點、不扣點。';
    const form=m.body.querySelector('form');form.noValidate=true;form.querySelector('[data-cancel]').onclick=m.close;
    const readAdvanced=unified?window.mountUnifiedActivityOptions?.(form):null;
    const starts=form.elements.startsAt,ends=form.elements.endsAt,cutoff=form.elements.registrationClosesAt;
    const mode=form.elements.publicationMode;
    ends.required=false;
    const endHint=document.createElement('small');
    endHint.className='me-muted';
    endHint.textContent='一般活動可留空。活動頁會顯示「結束時間未定」，系統於當天午夜關閉。';
    ends.closest('label').append(endHint);
    const updateEndHint=()=>{endHint.hidden=Boolean(ends.value||mode?.value);};
    updateEndHint();
    const timeIssue=document.createElement('small');
    timeIssue.id='member-event-time-issue';
    timeIssue.className='me-muted';
    timeIssue.setAttribute('role','alert');
    let invalidTime=null;
    function clearTimeIssue(){
      if(!invalidTime)return;
      invalidTime.removeAttribute('aria-invalid');
      invalidTime.removeAttribute('aria-describedby');
      invalidTime=null;
      timeIssue.remove();
    }
    function showTimeIssue(control,message){
      clearTimeIssue();
      invalidTime=control;
      control.setAttribute('aria-invalid','true');
      control.setAttribute('aria-describedby',timeIssue.id);
      control.closest('label').insertAdjacentElement('beforeend',timeIssue);
      timeIssue.textContent=message;
      control.focus({preventScroll:true});
      timeIssue.scrollIntoView({block:'center'});
      return false;
    }
    function validateTimes(){
      clearTimeIssue();
      if(starts.disabled)return true;
      if(!starts.value)return showTimeIssue(starts,'請填寫活動開始時間。');
      if(!ends.value&&mode?.value)return showTimeIssue(ends,'這個發布方式需要填寫活動結束時間。');
      if(ends.value&&ends.value<=starts.value)return showTimeIssue(ends,'結束時間須晚於開始時間。跨日活動請選隔天日期。');
      const limit=ends.value||local(starts.value.slice(0,10)+'T16:00:00Z');
      if(!cutoff.disabled&&cutoff.value>limit)return showTimeIssue(cutoff,ends.value?'報名截止時間不能晚於活動結束時間。':'未填結束時間時，報名截止不能晚於活動當天午夜。');
      return true;
    }
    for(const input of [starts,ends,cutoff,mode])input?.addEventListener('input',clearTimeIssue);
    ends.addEventListener('input',updateEndHint);
    mode?.addEventListener('change',updateEndHint);
    let previousStart=starts.value;
    starts.addEventListener('change',()=>{
      if(!cutoff.value||cutoff.value===previousStart)cutoff.value=starts.value;
      previousStart=starts.value;
    });
    let submission=null;
    let officialPayload=null;
    for(const b of form.querySelectorAll('[data-category]'))b.onclick=()=>{form.elements.category.value=b.dataset.category;form.elements.category.dispatchEvent(new Event('input',{bubbles:true}));};
    let dmFile=seed.dmFile||null,selectedFile=null,previewUrl='';
    const media=document.createElement('section');media.className='me-media-review';media.innerHTML='<h3>活動 DM（選填）</h3><p>圖片會作為列表縮圖與完整 DM。只有確認發布／儲存修改才上傳，公開給登入平台會員。</p><img alt="待發布活動 DM" hidden><p data-media-note></p><label>上傳／更換 DM<input data-media-file type="file" accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf"></label><button type="button" data-media-remove>移除 DM／封面</button>';
    form.elements.coverUrl.parentElement.after(media);
    media.querySelector('p').textContent='圖片會作為列表縮圖與完整 DM。確認發布／儲存修改才上傳，依所選公開範圍顯示。';
    const preview=media.querySelector('img'),mediaNote=media.querySelector('[data-media-note]');
    const showPreview=()=>{if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl='';preview.hidden=true;preview.removeAttribute('src');const file=selectedFile||dmFile;if(!file){mediaNote.textContent=seed.coverUrl&&form.elements.coverUrl.value?'保留已發布的 DM／封面':'尚未選擇 DM';return;}mediaNote.textContent='DM 尚未上傳；確認後與本活動一起發布';if(file.type==='application/pdf'){mediaNote.textContent+='（PDF 以完整文件入口展示）';return;}preview.src=selectedFile?(previewUrl=URL.createObjectURL(selectedFile)):dmFile.data;preview.hidden=false;};
    m.cleanups.push(()=>{if(previewUrl)URL.revokeObjectURL(previewUrl);dmFile=null;selectedFile=null;});showPreview();
    media.querySelector('[data-media-file]').onchange=event=>{const file=event.target.files?.[0];if(!file)return;if(!['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type)||!file.size||file.size>(file.type==='application/pdf'?4:10)*1024*1024){event.target.value='';m.note('請選 10 MB 內 JPG／PNG／WebP，或 4 MB 內 PDF');return;}selectedFile=file;dmFile=null;showPreview();};
    media.querySelector('[data-media-remove]').onclick=()=>{selectedFile=null;dmFile=null;form.elements.coverUrl.value='';media.querySelector('[data-media-file]').value='';showPreview();};
    const dmMount=document.createElement('div');form.prepend(dmMount);const generation=m.generation;
    if(window.installMemberEventDm)m.cleanups.push(window.installMemberEventDm(dmMount,{api,isValid:()=>!m.closed&&m.generation===generation,get:()=>({title:form.elements.title.value,description:form.elements.description.value,location:form.elements.location.value,startsAt:starts.value,endsAt:ends.value,feeText:form.elements.feeText.value==='免費'&&seed.feeText==null?'':form.elements.feeText.value}),apply:(fields,actor,file)=>{
      if(actor.uid!==boundActor.uid||actor.token!==boundActor.token)throw Error('登入身分已變更，請重新開啟');
      for(const [name,value]of Object.entries(fields))form.elements[name].value=value;
      cutoff.value=starts.value;previousStart=starts.value;dmFile=file;selectedFile=null;showPreview();
      clearTimeIssue();
      updateEndHint();
    }}));
    form.onsubmit=e=>{e.preventDefault();if(m.busy||(!submission&&(!validateTimes()||!form.reportValidity())))return;m.work(async()=>{const check=()=>{const actor=login();if(m.closed||m.generation!==generation||actor.uid!==boundActor.uid||actor.token!==boundActor.token)throw Error('登入或頁面已變更，請重新開啟');};check();
      if(!submission){
        const advanced=readAdvanced?.();
        const values=Object.fromEntries(['title','category','description','location','startsAt','endsAt','capacity','registrationClosesAt','feeText','coverUrl'].map(name=>[name,form.elements[name].value]));
        values.category=values.category.trim();
        if(!advanced){
          values.startsAt=utc(values.startsAt);values.endsAt=values.endsAt?utc(values.endsAt):'';
          values.registrationClosesAt=utc(values.registrationClosesAt);
          values.capacity=Number(values.capacity);
        }
        values.requestKey=requestKey;if(eventId)values.revision=seed.revision;
        const popup=new AbortController();m.controllers.add(popup);let visibility;
        try{visibility=await window.chooseActivityVisibility({current:seed.visibility,signal:popup.signal,isCurrent:()=>{check();return true;}});}finally{m.controllers.delete(popup);}
        if(!visibility)return;check();values.visibility=visibility;
        const file=selectedFile;if(file){const controller=new AbortController();m.controllers.add(controller);try{values.dmFile=await window.prepareMemberEventDmFile(file,controller.signal);}finally{m.controllers.delete(controller);}}else if(dmFile)values.dmFile=dmFile;
        if(advanced){
          if(values.dmFile?.type==='application/pdf')throw Error('進階活動的封面請改用圖片。PDF 可用一般活動發布。');
          if(values.dmFile){
            check();
            const uploaded=await window.fetchAPI('uploadImageToR2',{base64Image:values.dmFile.data},true);
            check();
            if(!uploaded?.url)throw Error(uploaded?.error||'封面上傳未完成，請重試。');
            advanced.imageUrl=uploaded.url;
          }
          const activityType=advanced.activityType==='交流聯誼'?'聯誼':advanced.activityType;
          officialPayload={...advanced,activityType,activityId:'ACT_'+requestKey,visibility,createOnly:true};
        }
        check();submission=values;
      }
      if(officialPayload){
        check();
        const result=await window.fetchAPI('bulkAddRegistrants',officialPayload,true);
        check();
        if(result?.error||result?.activityId!==officialPayload.activityId)throw Error(result?.error||'發布結果未確認，請重試同一筆活動。');
        window._adminActsCache={data:null,time:0};
        m.close();
        window.showToast?.('活動已發布');
        void window.loadUserActivities?.();
        window.openMemberEvents('hosting');
        return;
      }
      check();const result=await api(eventId?'/'+eventId+'/update':'/events',submission,m,45000);void window.loadHomeMemberEvents({force:true});window.showToast?.(result.event.visibility==='platform'?'活動已發布／更新，全平台會員可見':'活動已發布／更新，僅歸屬會員可見');if(after)await after(result.event);else await detail(m,result.event.id,'hosting');});};
  }
  window.openMemberEvents=(view='catalog',id='',{title='會員辦活動',parent,opener,catalogScene}={})=>{
    const m=modal(title,{parent,opener});
    if(!m)return;
    m.listTitle=title;
    m.catalogScene=catalogScene;
    if(parent)m.dialog.querySelector('[data-close]').setAttribute('aria-label',`關閉${title}`);
    void m.work(()=>id?detail(m,id):showList(m,view));
  };
  window.attachMemberHostedAgenda=()=>{
    const form=document.getElementById('personal-agenda-form');
    if(!form||document.getElementById('agenda-host-activity'))return;
    const host=document.createElement('section');
    host.className='me-host-mode';
    host.hidden=true;
    const options=standardCategories.map(type=>`<option value="${type}">${type}</option>`).join('');
    host.innerHTML=`<label for="agenda-host-activity">辦活動類型</label><select id="agenda-host-activity" class="custom-input"><option value="">個人行程（私人）</option>${options}</select><p data-host-help hidden>活動可開放報名與掃碼核銷，確認草稿後再發布。</p><p data-host-quota role="status" hidden></p>`;
    form.querySelector('.space-y-3')?.prepend(host);
    const select=host.querySelector('select'),help=host.querySelector('[data-host-help]'),note=host.querySelector('[data-host-quota]');
    let generation=0;
    select.onchange=async()=>{
      const current=++generation,enabled=Boolean(select.value);
      for(const id of ['agenda-related','agenda-recurrence','agenda-remind'])document.getElementById(id).disabled=enabled;
      document.getElementById('agenda-save').textContent=enabled?'確認活動草稿':'儲存行程';
      help.hidden=!enabled;
      note.hidden=true;
      if(!enabled){delete form.memberDmDraft;return;}
      try{
        const quota=await api('/eligibility');
        if(current!==generation)return;
        assertHostingQuota(quota);
        note.textContent=hostingQuotaText(quota);
      }catch(e){
        if(current!==generation)return;
        note.textContent=e.message;
      }
      note.hidden=false;
    };
    if(window.installMemberEventDm)window.installMemberEventDm(host,{api,modeControl:select,watch:form,isValid:()=>Boolean(select.value)&&!host.hidden&&!form.classList.contains('hidden'),discard:()=>{delete form.memberDmDraft;},get:()=>({title:document.getElementById('agenda-title')?.value,description:document.getElementById('agenda-notes')?.value,location:document.getElementById('agenda-location')?.value,startsAt:document.getElementById('agenda-start')?.value,endsAt:document.getElementById('agenda-end')?.value}),apply:(fields,actor,file)=>{for(const [name,id]of Object.entries({title:'agenda-title',description:'agenda-notes',location:'agenda-location',startsAt:'agenda-start',endsAt:'agenda-end'})){const el=document.getElementById(id);if(el)el.value=fields[name];}form.memberDmDraft={...actor,feeText:fields.feeText,dmFile:file};}});
    const panel=document.getElementById('personal-agenda-panel');if(panel){const entry=document.createElement('section');entry.className='me-agenda-entry';entry.innerHTML='<h3>活動與報名</h3>';const a=actions(entry),create=button('＋ 辦活動',window.openUnifiedActivityPublishing,true);create.dataset.unifiedHosting='';create.hidden=!canOfferHosting();a.append(create,button('活動列表',()=>window.openMemberEvents()),button('我的報名',()=>window.openMemberEvents('mine')),button('我辦的活動',()=>window.openMemberEvents('hosting')));panel.append(entry);}
  };
  window.reviewMemberHostedAgenda=()=>{
    const select=document.getElementById('agenda-host-activity'),category=select?.value;
    if(!standardCategories.includes(category)||select.closest('.me-host-mode').hidden)return;
    const m=modal('確認活動草稿');
    if(!m)return;
    m.work(async()=>{
      assertHostingQuota(await api('/eligibility',undefined,m));
      if(m.closed||select.value!==category)return;
      const value=id=>document.getElementById(id)?.value||'';
      const starts=value('agenda-start'),ends=value('agenda-end'),dm=document.getElementById('personal-agenda-form')?.memberDmDraft,actor=login();
      if(dm&&(dm.uid!==actor.uid||dm.token!==actor.token))throw Error('登入身分已變更，請重新辨識或填寫');
      review(m,{title:value('agenda-title'),category,description:value('agenda-notes'),location:value('agenda-location'),startsAt:starts?utc(starts):'',endsAt:ends?utc(ends):'',registrationClosesAt:starts?utc(starts):'',capacity:0,feeText:dm?.feeText,dmFile:dm?.dmFile},async e=>{
        m.close(true);
        window.toggleAgendaForm?.(false);
        for(const id of ['agenda-title','agenda-start','agenda-end','agenda-related','agenda-location','agenda-notes'])document.getElementById(id).value='';
        select.value='';select.dispatchEvent(new Event('change'));
        window.personalAgendaVoiceDraft=null;
        await window.loadPersonalAgenda?.();
        window.openMemberEvents('hosting',e.id);
      });
    });
  };
  // Called only while opening the existing calendar. No startup API or storage.
  window.loadMemberHostedAgenda=async()=>{
    const select=document.getElementById('agenda-host-activity'),host=select?.closest('.me-host-mode');
    if(host&&!select.value)host.hidden=true;
    const data=await api('/overview'),unique=new Map();
    const unified=document.querySelector('#personal-agenda-panel [data-unified-hosting]');
    if(unified)unified.hidden=data.hostingAllowed!==true;
    if(host){
      host.hidden=data.hostingAllowed!==true;
      if(host.hidden&&select.value){
        select.value='';
        select.dispatchEvent(new Event('change'));
      }
    }
    for(const e of [...data.hosting,...data.my.filter(r=>r.registrationStatus==='registered')])if(e.status==='active')unique.set(e.id,e);return [...unique.values()].map(e=>({taskId:e.id,title:e.title,startTime:e.startsAt,endTime:e.endsAt,notes:e.description,relatedName:'主辦：'+e.organizerName,taskType:'hosted',status:closed(e)?'done':'pending',recurrenceType:'none',memberHosted:true}));
  };
  const query=new URLSearchParams(location.search),nested=new URLSearchParams((query.get('liff.state')||'').replace(/^\?/,'')),allowed=new Set(['memberEvent','liff.state','liffClientId','liffRedirectUri','code','state','error','error_description','liff.referrer']);
  const pure=[...query.keys(),...nested.keys()].every(k=>allowed.has(k))&&query.getAll('memberEvent').length+ nested.getAll('memberEvent').length===1,id=query.get('memberEvent')||nested.get('memberEvent');
  if(pure&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id||'')){let attempts=0;const timer=setInterval(()=>{attempts++;if(window.currentUserProfile?.userId&&window.liff?.isLoggedIn?.()){clearInterval(timer);window.openMemberEvents('catalog',id);}else if(attempts>=120)clearInterval(timer);},500);window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});}
})();
