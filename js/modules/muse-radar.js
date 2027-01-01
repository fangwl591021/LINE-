// Visibility only. The Worker derives ownership and accepts no client-side likes or recipients.
(() => {
  if (!window.IntersectionObserver) return;
  const watching = new Map(), queued = new Map();
  let timer, batch;
  function session(){
    try { return window.liff?.getAccessToken?.() || ''; } catch { return ''; }
  }
  function forget(el){
    watching.delete(el);
    observer.unobserve(el);
    if(!watching.size){ clearInterval(timer); timer=null; }
  }
  function flush(){
    batch=null;
    const token=session(), views=[];
    for(const [key,item] of queued){
      queued.delete(key);
      if(token && token===item.token)views.push({kind:item.kind,id:item.id});
      if(views.length===8)break;
    }
    if(queued.size)batch=setTimeout(flush,250);
    if(!views.length)return;
    const controller=new AbortController();
    const abort=setTimeout(()=>controller.abort(),8000);
    // A failed telemetry request must never change the screen or retry with another login.
    fetch('https://line-engine.fangwl591021.workers.dev/api/muse/radar/views',{
      method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({views}),signal:controller.signal,cache:'no-store',credentials:'omit',
      redirect:'error',referrerPolicy:'no-referrer'
    }).catch(()=>{}).finally(()=>clearTimeout(abort));
  }
  function sample(){
    const now=performance.now();
    for(const [el,item] of watching){
      if(!el.isConnected || item.token!==session()){forget(el);continue;}
      if(!item.visible || document.hidden){item.since=null;continue;}
      const r=el.getBoundingClientRect();
      const top=Math.max(0,r.top),bottom=Math.min(innerHeight,r.bottom);
      const left=Math.max(0,r.left),right=Math.min(innerWidth,r.right);
      if(bottom-top<Math.min(90,r.height/2)||right-left<Math.min(90,r.width/2)||
        !el.contains(document.elementFromPoint((left+right)/2,(top+bottom)/2))){
        item.since=null;continue;
      }
      item.since??=now;
      if(now-item.since<1000)continue;
      forget(el);
      queued.set(item.kind+'|'+item.id,item);
      batch??=setTimeout(flush,150);
    }
  }
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      const item=watching.get(entry.target);
      if(!item)continue;
      item.visible=entry.isIntersecting;
      if(!item.visible)item.since=null;
    }
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)for(const item of watching.values())item.since=null;
  });
  window.observeMuseView=(el,kind,id)=>{
    const token=session();
    if(!token||!(el instanceof Element)||typeof id!=='string'||!id||id.length>180)return;
    const host=kind==='post'&&el.parentElement?.id==='exchange-zone-drawer-content'?el.parentElement:el;
    // The storefront renders product contact controls independently of view tracking.
    if(kind!=='product')window.MuseContacts?.mount(host,kind,id);
    if(watching.has(el))observer.unobserve(el);
    watching.set(el,{kind,id,token,visible:false,since:null});
    observer.observe(el);
    timer??=setInterval(sample,300);
  };
})();
