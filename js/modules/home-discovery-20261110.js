(function(){
  'use strict';
  const supported=['食','服務','購','宿','遊','行','製造'];
  function initHomeFilm(){
    const play=document.getElementById('home-film-play');
    const dialog=document.getElementById('home-film-dialog');
    if(!play||!dialog||play.dataset.ready)return;
    const film=dialog.querySelector('video');
    const error=dialog.querySelector('#home-film-error');
    play.dataset.ready='1';
    function start(){
      error.hidden=true;
      film.src=film.dataset.src;
      film.play().catch(reason=>{
        // A browser may require a second tap on its own play control.
        if(dialog.open && !['AbortError','NotAllowedError'].includes(reason.name))error.hidden=false;
      });
    }
    function stop(){
      if(!film.hasAttribute('src'))return;
      film.pause();
      film.removeAttribute('src');
      film.load();
    }
    function close(){
      stop();
      if(dialog.open)dialog.close();
    }
    play.addEventListener('click',()=>{
      if(!dialog.open)dialog.showModal();
      start();
    });
    film.addEventListener('error',()=>{if(dialog.open&&film.error)error.hidden=false;});
    error.querySelector('button').addEventListener('click',start);
    dialog.querySelector('#home-film-close').addEventListener('click',close);
    dialog.querySelector('#home-film-shops').addEventListener('click',()=>{
      close();
      window.openHomeShopCategory('');
    });
    dialog.addEventListener('close',()=>{if(!dialog.open)stop();});
    document.addEventListener('visibilitychange',()=>{if(document.hidden&&dialog.open)film.pause();});
    window.addEventListener('pagehide',close);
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
    initHomeFilm();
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
      if(!link){link=document.createElement('link');link.id='store-shop-css';link.rel='stylesheet';link.href='css/store-shop.css?v=35&storeCoverVideo=1';created=true;}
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
