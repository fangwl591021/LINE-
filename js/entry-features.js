// Install lightweight entry points before auth. The full modules own subsequent actions.
(() => {
  const message = () => window.showToast?.('功能載入失敗，請再試一次。',true);
  const market = () => import('./modules/alliance-market.js?v=56&goodBuyTown=1');
  const crm = () => import('./modules/crm.js?v=7.9&invite=5');
  const tank = () => import('./modules/daily-tank-challenge.js?v=6');
  const games = async () => {
    await tank();
    await import('./modules/game-center.mjs?v=2&richman=1');
  };

  // Discard a delayed opening if the visitor changed pages or accounts.
  function onceReady(load,open){
    let pending=false;
    return async (...args)=>{
      if(pending)return;
      const page=window.currentPage,uid=window.currentUserProfile?.userId;
      pending=true;
      try{
        await load();
        if(page===window.currentPage&&uid===window.currentUserProfile?.userId)return await open(...args);
      }catch{message();}
      finally{pending=false;}
    };
  }
  for(const name of ['loadCrm','crmSearch','crmFilterByStore','showInviteLink']){
    window[name]=onceReady(crm,(...args)=>window[name](...args));
  }
  window.openTownPrivateCollection=onceReady(market,(...args)=>window.openTownPrivateCollection(...args));
  window.restoreAllianceMarket=destination=>{
    if(!['hall','shops','strategist','strategist-hall','strategist-shops'].includes(destination))return false;
    void onceReady(market,()=>window.restoreAllianceMarket(destination))();
    return true;
  };

  // The original modules bind their own click handlers when first evaluated.
  const entries=document.querySelectorAll('#alliance-quest-entry,#home-alliance-quest-entry');
  const enter=onceReady(async()=>{
    await market();
    await import('./modules/alliance-quest.js?v=37&radar=1');
    entries.forEach(el=>el.removeEventListener('click',launch));
  },entry=>{if(entry.isConnected)entry.click();});
  function launch(event){void enter(event.currentTarget);}
  entries.forEach(el=>el.addEventListener('click',launch));

  const gameButton=document.getElementById('game-center-open');
  const open=onceReady(async()=>{
    await games();
    gameButton?.removeEventListener('click',open);
  },()=>window.openGameCenter());
  window.openGameCenter=open;
  gameButton?.addEventListener('click',open);

  // The wallet displays challenge status even before a game starts.
  const wallet=document.getElementById('page-points-wallet');
  const start=document.getElementById('daily-tank-start');
  if(wallet&&start){
    const observer=new MutationObserver(prepare);
    observer.observe(wallet,{attributes:true,attributeFilter:['class']});
    function prepare(){
      if(wallet.classList.contains('hidden'))return;
      start.inert=true;
      tank().then(()=>observer.disconnect()).catch(message).finally(()=>{start.inert=false;});
    }
    prepare();
  }
})();
