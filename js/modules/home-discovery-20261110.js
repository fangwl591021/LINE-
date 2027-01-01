(function(){
  'use strict';
  const supported=['食','服務','購','宿','遊','行','製造'];
  function initInlineFilm(pageId,prefix,{releaseOnExit=false}={}){
    const film=document.getElementById(prefix+'-play');
    const page=document.getElementById(pageId);
    if(!film||!page||film.dataset.ready)return;
    const sound=document.getElementById(prefix+'-sound');
    const error=document.getElementById(prefix+'-error');
    if(!sound||!error)return;
    film.dataset.ready='1';
    film.muted=true;
    let visible=false, inView=false, resume=true;
    function updateSound(){
      sound.textContent=film.muted||film.volume===0?'開啟聲音':'關閉聲音';
    }
    let generation=0, startTimer;
    async function play(){
      const current=++generation;
      error.hidden=true;
      try{
        await film.play();
      }catch(reason){
        if(current!==generation||!visible||reason.name==='AbortError')return;
        if(reason.name!=='NotAllowedError'||film.muted){
          error.hidden=reason.name==='NotAllowedError';
          return;
        }
        // Some WebViews require a tap for audio. Keep the film moving until then.
        film.muted=true;
        updateSound();
        try{await film.play();}
        catch(e){if(current===generation&&!['AbortError','NotAllowedError'].includes(e.name))error.hidden=false;}
      }
    }
    function suspend(){
      if(!visible)return;
      visible=false;
      generation++;
      clearTimeout(startTimer);
      resume=!film.hasAttribute('src')||!film.paused;
      film.pause();
    }
    function resetOnExit(){
      suspend();
      film.muted=true;
      updateSound();
      if(releaseOnExit&&film.hasAttribute('src')){
        film.removeAttribute('src');
        film.load();
        resume=true;
      }
    }
    function sync(){
      if(page.classList.contains('hidden')){
        resetOnExit();
        return;
      }
      if(!inView||document.hidden||!film.getClientRects().length)return suspend();
      if(visible)return;
      visible=true;
      updateSound();
      if(film.hasAttribute('src')){
        if(resume)play();
        return;
      }
      // Allow page data requests to start before fetching a large video.
      startTimer=setTimeout(()=>{
        if(!visible)return;
        film.src=film.dataset.src;
        play();
      },300);
    }
    sound.addEventListener('click',()=>{
      if(film.volume===0){film.volume=1;film.muted=false;}
      else film.muted=!film.muted;
      if(!film.muted&&film.paused)play();
    });
    film.addEventListener('volumechange',updateSound);
    film.addEventListener('error',()=>{if(visible&&film.hasAttribute('src'))error.hidden=false;});
    error.querySelector('button').addEventListener('click',()=>{film.load();play();});
    new MutationObserver(sync).observe(page,{attributes:true,attributeFilter:['class']});
    new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;sync();}).observe(film);
    document.addEventListener('visibilitychange',sync);
    window.addEventListener('pagehide',resetOnExit);
    window.addEventListener('pageshow',sync);
  }
  function initHomeInviteLeaderboard(){
    const panel=document.getElementById('home-invite-leaderboard');
    if(!panel)return;
    const page=panel.closest('#page-home');
    let near=false, board;
    const visible=()=>!document.hidden&&!page.classList.contains('hidden');
    const sync=()=>{
      if(!board)return;
      if(!visible())board.reset();
      else if(near)void board.load();
    };
    const observer=new IntersectionObserver(async ([entry])=>{
      near=entry.isIntersecting;
      if(near&&!board&&visible()){
        try{
          const {mountInviteLeaderboard}=await import('./invite-leaderboard.mjs?v=2');
          board??=mountInviteLeaderboard(panel,()=>window.liff?.isLoggedIn?.()?window.liff.getAccessToken?.():'');
        }catch{
          panel.querySelector('[role="status"]').textContent='排行榜暫時無法載入。';
          return;
        }
      }
      sync();
    },{rootMargin:'180px 0px'});
    observer.observe(panel);
    new MutationObserver(sync).observe(page,{attributes:true,attributeFilter:['class']});
    document.addEventListener('visibilitychange',sync);
    window.addEventListener('pagehide',()=>board?.reset());
    window.addEventListener('pageshow',sync);
  }

  function initHomeDiscovery(){
    initInlineFilm('page-home','home-film');
    initInlineFilm('page-card','collection-film',{releaseOnExit:true});
    const picker=document.querySelector?.('#home-recent-activity .home-group-picker');
    if(picker){
      document.addEventListener('click',event=>{
        if(picker.open&&(!picker.contains(event.target)||event.target.closest('[data-home-activity-group]')))picker.open=false;
      });
      picker.addEventListener('keydown',event=>{if(event.key==='Escape')picker.open=false;});
    }
    initHomeInviteLeaderboard();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initHomeDiscovery,{once:true});
  else initHomeDiscovery();
  window.openHomeShopCategory=function(category){
    const selected=supported.includes(category)?category:'';
    if(typeof window.openStoreShop!=='function'){window.showToast?.('商城尚未載入，請稍後再試',true);return;}
    return window.openStoreShop('','','','partners','',{initialCategory:selected});
  };
  window.openHomePointAction=function(){
    const role=String(window.userRole||'').trim().toLowerCase();
    if(['admin','store','reward','redeem','扣點用戶','總管','店長','贈點用戶'].includes(role))
      return window.openStoreShop?.('','','','cashier');
    return window.openPointsWallet?.();
  };

  // Reuse the storefront's owner-verified wallet QR for every role. The
  // separate point action above remains the shop cashier entry for merchants.
  let walletStylePending;
  function ensureWalletStyle(){
    if(walletStylePending)return walletStylePending;
    let link=document.getElementById('store-shop-css');
    if(link?.sheet)return Promise.resolve();
    walletStylePending=new Promise((resolve,reject)=>{
      let created=false;
      if(!link){link=document.createElement('link');link.id='store-shop-css';link.rel='stylesheet';link.href='css/store-shop.css?v=35&storeCoverVideo=1&productInterest=1';created=true;}
      let timer;
      const finish=error=>{
        clearTimeout(timer);link.removeEventListener('load',onload);link.removeEventListener('error',onerror);
        if(error){if(created)link.remove();walletStylePending=null;reject(error);}else resolve();
      };
      const onload=()=>finish();
      const onerror=()=>finish(new Error('wallet style unavailable'));
      link.addEventListener('load',onload,{once:true});link.addEventListener('error',onerror,{once:true});
      timer=setTimeout(()=>finish(new Error('wallet style timeout')),15000);
      if(created)document.head.appendChild(link);else if(link.sheet)finish();
    });
    return walletStylePending;
  }
  let walletOpenSequence=0;
  window.openHomeMemberQr=async function(){
    const owner=window.currentUserProfile?.userId;
    const loggedIn=()=>!!window.liff?.isLoggedIn?.();
    const token=loggedIn()?window.liff.getAccessToken?.():'';
    if(!owner||!token){window.showToast?.('請先登入 LINE，再出示我的 QR',true);return;}
    const sequence=++walletOpenSequence;
    const isCurrent=()=>sequence===walletOpenSequence&&window.currentPage==='home'&&
      window.currentUserProfile?.userId===owner&&loggedIn()&&window.liff.getAccessToken?.()===token;
    try{
      const [wallet,reels]=await Promise.all([
        import('./store-wallet-popup.js?v=6'),import('./home-point-reels.js?v=3').catch(()=>null),ensureWalletStyle()
      ]);
      if(isCurrent())wallet.openStoreWalletPopup({isCurrent,createBalanceAnimation:reels?.createPointBalanceAnimation});
    }catch(error){
      if(isCurrent())window.showToast?.('QR 載入失敗，請重新點選',true);
    }
  };
})();
