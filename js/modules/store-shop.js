(function() {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const statusText = status => ({draft:'草稿',active:'已上架',archived:'已封存'}[status] || status);
  const categories = ['食','宿','遊','購','行','服務','製造'];
  const listingNotice='公開／上架前由平台 AI 審核文案與圖片。禁止八大行業、詐騙、菸酒、醫療用品、犯罪、色情與賭博；疑似或審核未完成不公開，可先存草稿。';
  const industryLabels={'食':'餐飲食品','宿':'住宿','遊':'旅遊休閒','購':'購物零售','行':'交通接送','服務':'專業服務','製造':'製造手作'};
  const productLabels={'食':'餐飲食品','宿':'住宿方案','遊':'旅遊休閒','購':'購物商品','行':'交通接送','服務':'服務方案','製造':'手作製品',unclassified:'未分類'};
  const categoryIcons={'':'✦','食':'☕','宿':'⌂','遊':'☀','購':'🛍','行':'🚆','服務':'♡','製造':'⚙'};
  const shellPaths={home:'M3 11 12 3l9 8M5 10v11h5v-7h4v7h5V10',store:'M3 9 5 3h14l2 6M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M5 12v9h14v-9M10 21v-6h4v6',scan:'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5',history:'M5 3h14v18H5zM8 8h8M8 12h8M8 16h5',user:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 22v-3a8 8 0 0 1 16 0v3',bell:'M18 8a6 6 0 0 0-12 0c0 8-3 8-3 10h18c0-2-3-2-3-10M9 21h6',settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2'};
  Object.assign(shellPaths,{
    orders:'M5 3h14v18l-3-2-4 2-4-2-3 2zM9 8h6M9 12h4',
    sales:'M3 20h18M5 16v-3m6 3V9m6 7v-5M4 9l6-5 5 2 5-4',
    muse:'M10 3c1 6 2 7 8 9-6 1-7 3-8 9-1-6-3-8-8-9 5-2 7-3 8-9ZM19 2v6m-3-3h6M19 16v4m-2-2h4',
    qr:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h2v3h-2zM20 14h1v3M14 21h3m3-1h1v1',
    card:'M2 5h20v14H2zM6 10a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0M5 15q2.5-3 5 0M13 10h5m-5 4h3'
  });
  const shellIcon=name=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${shellPaths[name]||shellPaths.store}"/></svg>`;
  let exploreModule,exploreLoading;
  function loadExploreView(){
    if(exploreModule)return Promise.resolve(exploreModule);
    if(!exploreLoading)exploreLoading=import('./store-explore-view.js?v=3&storeCoverVideo=1&exploreCoverVideo=2').then(module=>exploreModule=module).catch(error=>{exploreLoading=null;throw error;});
    return exploreLoading;
  }
  function categoryTags(scope, selected='') {
    return `<div class="shop-category-tags" role="group" aria-label="${scope==='shops'?'店家業種':'商品分類'}篩選">${['',...categories].map(c=>`<button type="button" data-do="category" data-scope="${scope}" data-category="${c}" aria-pressed="${c===selected}"><span aria-hidden="true">${categoryIcons[c]}</span>${(scope==='shops'?industryLabels[c]:c)||'全部'}</button>`).join('')}</div>`;
  }
  function photo(url, cover=false) {
    try { if (new URL(url).protocol !== 'https:') return ''; } catch { return ''; }
    return `<img src="${esc(url)}" class="${cover?'shop-cover':''}" alt="" loading="lazy" referrerpolicy="no-referrer">`;
  }
  function policy(p) {
    if(p.redeem_type==='fixed') return `預設最多折抵 ${p.redeem_value} 點`;
    if(p.redeem_type==='percent') return `預設最高折抵 ${p.redeem_value}%`;
    return p.redeem_type==='full'?'預設可全額折抵':'不提供點數折抵';
  }
  // Only public shop fields. Missing data stays missing; never import member details.
  function companyInfo(s) {
    const phone=String(s.phone||''),address=String(s.address||''),dial=phone.replace(/[\s().-]/g,'');
    let maps='';
    try {const url=new URL(s.maps_url);if(url.protocol==='https:'&&!url.username&&!url.password)maps=url.href;} catch {}
    if(!maps&&address.trim())maps='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(address);
    return `<section class="shop-company-info" aria-label="公司聯絡資訊"><h3>公司／店家資訊</h3><dl><div><dt>電話</dt><dd>${esc(phone||'尚未提供')}</dd></div><div><dt>地址</dt><dd>${esc(address||'尚未提供')}</dd></div>${s.hours?`<div><dt>營業時間</dt><dd>${esc(s.hours)}</dd></div>`:''}</dl><div class="shop-row">${/^\+?\d{8,15}$/.test(dial)?`<a class="shop-link" href="tel:${dial}">撥打電話</a>`:''}${maps?`<a class="shop-link" href="${esc(maps)}" target="_blank" rel="noopener noreferrer">開啟地圖</a>`:''}</div></section>`;
  }
  async function prepareImage(file, productPhoto = false) {
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('請選擇 JPG、PNG 或 WebP 圖片；HEIC 請先轉成 JPG');
    if(!file.size || file.size>10*1024*1024) throw new Error('圖片須小於 10MB，且不可為空檔案');
    const url=URL.createObjectURL(file), image=new Image();
    try {
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{image.onload=image.onerror=null;reject(new Error('圖片讀取逾時，請重新選擇'));},15000);
        image.onload=()=>{clearTimeout(timer);resolve();};
        image.onerror=()=>{clearTimeout(timer);reject(new Error('無法讀取圖片，請選擇有效的 JPG、PNG 或 WebP'));};
        image.src=url;
      });
      const width=image.naturalWidth,height=image.naturalHeight;
      if(!width||!height||width*height>40000000) throw new Error('圖片尺寸過大，請縮小後再上傳');
      const scale=Math.min(1,1600/Math.max(width,height));
      const canvas=document.createElement('canvas'); canvas.width=Math.max(1,Math.round(width*scale)); canvas.height=Math.max(1,Math.round(height*scale));
      const context=canvas.getContext('2d'); if(!context) throw new Error('裝置無法處理圖片，請改用圖片網址');
      context.fillStyle='#fff'; context.fillRect(0,0,canvas.width,canvas.height);
      context.drawImage(image,0,0,canvas.width,canvas.height);
      const data = productPhoto ? await new Promise((resolve, reject) => {
        canvas.toBlob(blob => {
          if (!blob) return reject(new Error('圖片處理失敗，請重新選擇'));
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('圖片讀取失敗，請再試一次'));
          reader.onload = () => resolve(reader.result);
          reader.readAsDataURL(blob);
        }, 'image/jpeg', 0.82);
      }) : canvas.toDataURL('image/jpeg',0.9);
      if(!data.startsWith('data:image/jpeg;base64,')||data.length>Math.ceil(4*1024*1024*4/3)+32) throw new Error('圖片處理後仍過大，請縮小後再上傳');
      return data;
    } finally { URL.revokeObjectURL(url); }
  }
  function checkoutWarning(result) {
    if(result?.card_enabled&&result.release_enabled)return '';
    const s=result?.settings;
    const complete=s&&String(s.bank_name||'').trim()&&String(s.bank_holder||'').trim()&&/^\d{3}$/.test(s.bank_code||'')&&/^\d{5,24}$/.test(s.bank_account||'')&&Number.isInteger(s.shipping_fee_cents)&&s.shipping_fee_cents>=0&&Number.isInteger(s.free_shipping_cents)&&s.free_shipping_cents>=0;
    if(!complete)return '尚未完成網路訂單／收款設定。網購商品即使上架，顧客仍無法下單；請先填妥銀行、戶名、帳號與運費設定。';
    if(s.enabled!==1&&s.enabled!==true)return '本店尚未開啟「匯款下單」。網購商品即使上架，顧客仍無法下單；請至網路訂單／收款設定啟用。';
    if(result.release_enabled!==true)return '全站網購交易尚未開放，顧客目前無法下單。店家收款設定已完成，請聯絡管理員確認。';
    return '';
  }
  function mount(root, standalone, productId='', qrToken='', memberProduct='', section='', shopId='', initialPublicProductId='', applicationReview=null,initialCategory='',storefrontIsCurrent=null,onStoreReady=null) {
    let shop=null, items=[], epoch=0, busy=false, productLimit=1, productCount=0, productNext='',managedShops=[],selectedManagementShop='';
    const storefrontActive=()=>!storefrontIsCurrent||(root.isConnected&&storefrontIsCurrent());
    const initialProductSession=initialPublicProductId?{owner:window.currentUserProfile?.userId,role:window.userRole,token:window.liff?.getAccessToken?.()}:null;
    // New visit, new shuffle. Keep it for category/search/pagination in this mount.
    const discoverySeed=Array.from(crypto.getRandomValues(new Uint32Array(2)),n=>n.toString(16).padStart(8,'0')).join('');
    const sourceParams = () => new URLSearchParams(location.search);
    const initialShopId = standalone ? new URL(location.href).searchParams.get('shop') || '' : section === 'store' ? shopId : '';
    const isShopId = value => window.StoreInviteRoute?.isShopId?.(value) ?? (typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value));
    // UI hint only. Every merchant API rechecks the stored role and owner.
    const canManage=()=>!standalone&&window.currentUser?.retailSellerEligible===true&&!!window.currentUserProfile?.userId&&window.currentUser.userId===window.currentUserProfile.userId&&['admin','store','總管','店長','redeem','扣點用戶'].includes(String(window.userRole||'').toLowerCase());
    const canTransact=()=>!standalone&&['admin','store','總管','店長','redeem','扣點用戶'].includes(String(window.userRole||'').toLowerCase());
    const canAdmin=()=>!standalone&&['admin','總管'].includes(String(window.userRole||'').toLowerCase());
    const canMerchantHome=()=>!standalone&&!!window.currentUserProfile?.userId&&!!window.liff?.isLoggedIn?.()&&['admin','store','reward','redeem','扣點用戶','總管','店長','贈點用戶'].includes(String(window.userRole||'').toLowerCase());
    const rewardOnly=()=>['reward','贈點用戶'].includes(String(window.userRole||'').toLowerCase())||!!window.isRewardOnlyPointCashier?.();
    const redeemOnly=()=>['redeem','扣點用戶'].includes(String(window.userRole||'').toLowerCase())||!!window.isRedeemOnlyPointCashier?.();
    let merchantView,clearHomeWallet,cooperationPlan,cardImportAdminOwner;
    let fullOaProducts=false,oaDraftIssues={};
    const redeemProductPlan=()=>cooperationPlan?.id?cooperationPlan.id==='redeem':redeemOnly();
    const atCapacity=()=>productLimit!==null&&productCount>=productLimit;
    function setManagement(result) {
      shop=result.shop;items=result.products;productLimit=result.product_limit;productCount=result.product_count;productNext=result.product_next||'';cooperationPlan=result.cooperation_plan||result.shop?.cooperation_plan;
      if(Array.isArray(result.managed_shops))managedShops=result.managed_shops;
      if(result.oa_draft_issues)oaDraftIssues=result.oa_draft_issues;
      if(shop?.id)selectedManagementShop=shop.id;
    }
    function moreButton(next,privateView) {
      return next?`<button type="button" data-do="more-products" data-private="${privateView}" data-cursor="${esc(next)}">載入更多商品</button>`:'';
    }
    async function moreProducts(button) {
      const version=epoch,privateView=button.dataset.private==='true',cursor=button.dataset.cursor;
      button.disabled=true;
      try {
        const result=await api(privateView?'/manage?product_after='+encodeURIComponent(cursor):'?shop='+encodeURIComponent(viewedShop.id)+'&product_after='+encodeURIComponent(cursor),undefined,privateView);
        if(version!==epoch||!button.isConnected)return;
        const target=privateView?items:viewedProducts,added=result.products.filter(p=>!target.some(x=>x.id===p.id));target.push(...added);
        content.querySelector('.shop-grid').insertAdjacentHTML('beforeend',added.map(p=>product(p,privateView)).join(''));
        const category=content.querySelector('[data-scope="products"][aria-pressed="true"]')?.dataset.category||'';filterProducts(category);
        button.outerHTML=moreButton(result.product_next,privateView);
        if(privateView)void checkOnlineWarnings();
      } finally {button.disabled=false;}
    }
    let listCategory='', listQuery='',exploreFilter='all',exploreSort='recommended',listedShops=[],listedNext='',listedModule;
    const favoriteKey=()=> 'store-shop-favorites-v1:'+String(window.currentUserProfile?.userId||'guest');
    function readFavorites(){
      try{const ids=JSON.parse(localStorage.getItem(favoriteKey())||'[]');return Array.isArray(ids)?[...new Set(ids.filter(isShopId))].slice(0,50):[];}catch{return [];}
    }
    function writeFavorites(ids){
      try{localStorage.setItem(favoriteKey(),JSON.stringify(ids));return true;}catch{return false;}
    }
    let discovery={q:'',category:'',purchase_mode:'',redeem:'',after:''};
    let viewedShop=null, viewedProducts=[];
    let walletModule,walletImport;
    function loadWalletModule(){
      if(walletModule)return Promise.resolve(walletModule);
      if(!walletImport)walletImport=import('./store-wallet-popup.js?v=5').then(module=>walletModule=module).catch(error=>{walletImport=null;throw error;});
      return walletImport;
    }
    async function openPointOperations(mode){
      if(standalone||!window.liff?.isLoggedIn?.()){
        const url=new URL('https://liff.line.me/'+encodeURIComponent(window.POINT_LIFF_ID||'1660923784-vViMTZ1y'));
        url.searchParams.set('shopSection','cashier');location.assign(window.StoreInviteRoute?.withAttribution?.(url,new URLSearchParams(location.search))||url.href);return;
      }
      const version=epoch,owner=window.currentUserProfile?.userId,role=window.userRole,token=window.liff?.getAccessToken?.(),entry=root.querySelector('[data-do="point-operation"]');
      if(!canMerchantHome())throw new Error('此帳號未開放商家版點數操作');
      if(mode==='redeem'&&rewardOnly())throw new Error('贈點單位只能贈點，不能扣點');
      if(mode==='reward'&&redeemOnly())throw new Error('扣點用戶不能贈點');
      const module=await import('./store-point-operation.js?v=8');
      const isCurrent=()=>version===epoch&&root.isConnected&&entry?.isConnected&&root.contains(entry)&&window.currentPage==='store-shop'&&owner===window.currentUserProfile?.userId&&role===window.userRole&&token===window.liff?.getAccessToken?.()&&canMerchantHome();
      if(isCurrent())module.openStorePointOperationPopup({standalone,isCurrent,mode});
    }
    async function openVenueQrSettings(opener) {
      if (!canMerchantHome() || !canTransact()) throw new Error('請使用具收銀權限的店家 LINE 帳號登入');
      const version=epoch,owner=window.currentUserProfile?.userId,token=window.liff?.getAccessToken?.();
      const isCurrent=()=>version===epoch&&root.isConnected&&window.currentPage==='store-shop'&&owner===window.currentUserProfile?.userId&&token===window.liff?.getAccessToken?.()&&canMerchantHome()&&canTransact();
      const module=await import('./store-venue-qr-settings.js?v=1');
      if(isCurrent())module.openStoreVenueQrSettings({base,root,isCurrent,opener});
    }
    root.classList.add('store-shop');
    root.innerHTML = (storefrontIsCurrent ? '' : `<nav class="shop-bar" aria-label="商城導覽"><button type="button" data-do="exit">返回首頁</button><button type="button" data-do="discover">找商品</button><button type="button" data-do="list">店家列表</button>${canManage()?'<button type="button" data-do="manage">商店設定</button>':''}</nav><h1>店家商城</h1>`) + `<p class="shop-notice" ${storefrontIsCurrent?'hidden':''}>店家可掃商品 QR 進入共用點數扣抵；須登入、確認顧客與折抵點數，才會送出交易。</p><p role="alert" aria-live="polite"></p><section class="shop-content"></section>`;
    const content=root.querySelector('.shop-content'), alert=root.querySelector('[role=alert]');
    const initialProductCurrent=()=>!initialProductSession||(root.isConnected&&content.isConnected&&root.contains(content)&&window.currentPage==='store-shop'&&initialProductSession.owner===window.currentUserProfile?.userId&&initialProductSession.role===window.userRole&&initialProductSession.token===window.liff?.getAccessToken?.());
    root.classList.add('shop-lifestyle','shop-points-theme');
    root.classList.toggle('shop-compact-shell',!storefrontIsCurrent);
    for(const [id,file,version]of [['store-reference-shell-css','store-reference-shell',6],['store-explore-view-css','store-explore-view',2],['store-merchant-workbench-css','store-merchant-workbench',1]]){
      if(!document.getElementById(id)){const link=document.createElement('link');link.id=id;link.rel='stylesheet';link.href='css/'+file+'.css?v='+version;document.head.appendChild(link);}
    }
    if(!storefrontIsCurrent){
      root.querySelector('h1').textContent='生活好店';
      root.insertAdjacentHTML('afterbegin',`<header class="shop-toolbar">
        <nav class="shop-home-return" aria-label="商城返回"><button type="button" data-do="exit"><span aria-hidden="true">‹</span>回主首頁</button></nav>
        <div class="shop-toolbar-actions">
          <button type="button" class="shop-toolbar-point" data-do="point-operation" aria-label="開啟會員點數操作" aria-haspopup="dialog">${shellIcon('scan')}</button>
          <button type="button" data-do="points-view" class="points-view-switch" hidden></button>
          ${canMerchantHome()?`<div class="shop-shell-tools"><button type="button" data-do="merchant-inbox" aria-label="開啟收件匣">${shellIcon('bell')}</button><button type="button" data-do="${canManage()?'manage':'registration'}" aria-label="${canManage()?'店家設定':'個人設定'}">${shellIcon('settings')}</button></div>`:''}
        </div>
      </header>`);
      root.querySelector('.shop-notice').classList.add('shop-safety-note');
      root.insertAdjacentHTML('beforeend',`<nav class="shop-bottom-nav" aria-label="商城主要導覽"><button data-do="points-home"><span aria-hidden="true">⌂</span>首頁</button><button data-do="find"><span aria-hidden="true">⌕</span>可用店家</button><button data-do="wallet" class="shop-bottom-qr"><span aria-hidden="true">▦</span>點數 QR</button><button data-do="spending-history"><span aria-hidden="true">▤</span>點數紀錄</button><button data-do="mine"><span aria-hidden="true">♙</span>我的</button></nav>`);
    }
    function setReferenceNavigation(mode='default'){
      const merchant=mode==='merchant',reference=mode!=='default';
      const entries=[
        [reference?'exit':'points-home','home','首頁'],
        [merchant?'merchant-home':'find','store',merchant?'店家專區':reference?'探索好店':'可用店家'],
        [canMerchantHome()?'point-operation':'wallet','scan',canMerchantHome()?'掃碼':'點數 QR'],
        [merchant?'merchant-history':'spending-history','history',merchant?'交易紀錄':'我的點數'],
        ['mine','user','我的']
      ];
      root.querySelector('.shop-bottom-nav').innerHTML=entries.map(([action,icon,label],index)=>`<button type="button" data-do="${action}"${index===2?' class="shop-bottom-qr"':''} aria-current="${index===1&&reference?'page':'false'}"><span aria-hidden="true">${shellIcon(icon)}</span>${label}</button>`).join('');
    }
    function pageKind(kind) {
      clearHomeWallet?.();clearHomeWallet=null;
      root.dataset.shopView=kind;
      if(storefrontIsCurrent)return;
      root.classList.toggle('shop-reference-mode',kind==='directory'||kind==='home'&&!!merchantView);
      setReferenceNavigation();
      const notice=root.querySelector?.('.shop-notice');if(notice)notice.hidden=false;
      const selected=kind==='directory'?'list':kind==='discovery'?'discover':kind==='manage'?'manage':kind.startsWith('admin-')?'admin-stores':'';
      root.querySelectorAll('.shop-bar button[data-do]').forEach(button=>{
        const active=button.dataset.do===selected;
        button.classList.toggle('primary',active);button.setAttribute('aria-current',active?'page':'false');
      });
      root.querySelectorAll('.shop-bottom-nav button').forEach(b=>{const active=kind==='home'?b.dataset.do==='points-home':['directory','store'].includes(kind)?b.dataset.do==='find':kind==='mine'?b.dataset.do==='mine':false;b.setAttribute('aria-current',active?'page':'false');});
    }
    async function pointsHome(toggle=false) {
      pageKind('home');const version=++epoch;alert.textContent='';
      const owner=window.currentUserProfile?.userId,role=window.userRole,token=window.liff?.getAccessToken?.();
      const current=()=>version===epoch&&root.isConnected&&content.isConnected&&root.contains(content)&&(standalone||window.currentPage==='store-shop')&&owner===window.currentUserProfile?.userId&&role===window.userRole&&token===window.liff?.getAccessToken?.();
      const home=await import('./store-points-home.js?v=11');if(!current())return;
      const allowed=canMerchantHome()&&!!home.merchantRole(role);
      merchantView=allowed&&(toggle?!merchantView:merchantView??true);
      if(!merchantView){await list();return;}
      root.dataset.pointsRole=merchantView?'merchant':'consumer';
      root.classList.add('shop-reference-mode');setReferenceNavigation('merchant');
      const switcher=root.querySelector('.points-view-switch');switcher.hidden=!allowed;switcher.dataset.do='points-view';switcher.textContent=merchantView?'探索好店':'商家版';
      const pointButton=root.querySelector('.shop-toolbar-point');pointButton.dataset.do=allowed?'point-operation':'wallet';pointButton.setAttribute('aria-label',allowed?'開啟會員點數操作':'我的點數 QR');
      content.innerHTML=home.renderPointsHome({merchant:true,rewardOnly:rewardOnly(),redeemOnly:redeemOnly(),standalone,canManage:canManage(),role:window.userRole,canMembers:typeof window.initCustomersPage==='function',canTutorial:typeof window.openTutorialCenter==='function',merchantLoading:canManage()});
      if(!canManage())return;
      let profile=null,stats={},profileLoaded=false;
      const paint=()=>{if(current()){const host=content.querySelector('[data-merchant-profile]');if(host)host.innerHTML=home.renderMerchantProfile({shop:profile,stats,loading:!profileLoaded});}};
      void api('/manage',null,true).then(result=>{
        if(!current())return;profile=result.shop;profileLoaded=true;stats.productCount=Number.isSafeInteger(result.product_count)?result.product_count:undefined;paint();
        const label=content.querySelector('[data-merchant-plan-label]');if(label&&result.cooperation_plan?.label)label.textContent=result.cooperation_plan.label;
      }).catch(()=>{if(current()){profileLoaded=true;paint();}});
      const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
      void api('/sales?'+new URLSearchParams({start:today.slice(0,8)+'01',end:today,page:'0'}),null,true).then(result=>{
        if(!current())return;stats.monthlyRedemptionCount=result.summary?.count;stats.monthlyRedemptionPoints=result.summary?.points;paint();
      }).catch(()=>{});
    }
    async function rewardUnits(id='') {
      pageKind('reward-units');const version=++epoch;alert.textContent='';
      root.querySelector('.shop-notice').hidden=true;
      content.innerHTML='<div data-reward-directory></div>';
      const current=()=>version===epoch&&root.isConnected&&(standalone||window.currentPage==='store-shop');
      const module=await import('./reward-units.js?v=1');if(!current())return;
      await module.mountRewardUnits(content.querySelector('[data-reward-directory]'),{base,isCurrent:current,onBack:()=>run(()=>pointsHome()),initialId:id});
    }
    function memberHome() {
      ++epoch;pageKind('mine');alert.textContent='';
      content.innerHTML=`<section class="shop-member-home"><span class="shop-eyebrow">MY EVERYDAY</span><h2>我的商城生活</h2><p>消費紀錄、訂單、點數與店家管理。</p><div class="shop-member-links"><button data-do="wallet">▦ 我的共用點數與 QR <span>›</span></button>${standalone?`<a class="shop-link" href="${esc(loginLink())}">登入／註冊後查看消費紀錄與網路訂單，並返回本店商城</a>`:'<button data-do="registration">♙ 會員註冊／資料維護 <span>›</span></button><button data-do="spending-history">▤ 我的點數紀錄 <span>›</span></button><button data-do="online-orders">▤ 我的網路訂單 <span>›</span></button>'}${canManage()?'<button data-do="manage">⌂ 我的商城管理 <span>›</span></button>':''}<button data-do="exit">← 返回原系統</button></div></section>`;
      if(!standalone)content.querySelector('[data-do="spending-history"]').insertAdjacentHTML('beforebegin','<button type="button" data-do="consumption-journal">▤ 我的消費日誌 <span>›</span></button>');
      if(!standalone)content.querySelector('[data-do="registration"]').insertAdjacentHTML('afterend','<button type="button" data-do="reward-applications">✍ 合作申請／我的合約 <span>›</span></button><button type="button" data-do="organization">我的組織圖 <span>›</span></button>');
    }
    function detail(id,fromDiscovery=false) {
      const p=viewedProducts.find(p=>p.id===id);if(!p||!viewedShop)return;
      ++epoch;pageKind('product');alert.textContent='';
      const buy=p.purchase_mode==='online'?(standalone?`<a class="shop-link" href="${esc(loginLink(viewedShop.id,p.id))}">登入後購買本商品</a>`:`<button class="primary" data-do="online-buy" data-id="${esc(viewedShop.id)}" data-product-id="${esc(p.id)}">購買本商品</button>`):'<span class="shop-meta">限店內購買；目前未開放本商品網購</span>';
      content.innerHTML=`${fromDiscovery?'<button data-do="discover-back">← 返回商品探索</button>':`<button data-do="view" data-id="${esc(viewedShop.id)}">← 返回 ${esc(viewedShop.name)}</button>`}<article class="shop-product-detail">${photo(p.image_url)}<span class="shop-category-badge">${esc(p.category||'未分類')}</span><span class="shop-category-badge">${p.purchase_mode==='online'?'網購':'限店內'}</span><h2>${esc(p.title)}</h2>${fromDiscovery?`<p class="shop-meta">販售店家：${esc(viewedShop.name)}</p><button data-do="view" data-id="${esc(viewedShop.id)}">前往店家</button>`:''}<p class="shop-price">NT$ ${(Number(p.price_cents)/100).toLocaleString('zh-TW')}</p>${productContact(p,viewedShop.id,true)}<p>${esc(p.description)}</p><p class="shop-meta">${esc(viewedShop.merchant_enabled===0?'店面展示，未開放交易':policy(p))}，實際可用資格由系統確認。</p><div class="shop-row">${viewedShop.merchant_enabled===0?'':buy}${viewedShop.merchant_enabled===0?'':`<button data-do="member-qr" data-id="${esc(p.id)}">出示本商品 QR</button>`}</div></article>`;
      window.observeMuseView?.(content.querySelector('.shop-product-detail'),'product',p.id);
    }
    const base=String(root.dataset.worker||window.Config?.WORKER_URL||'').replace(/\/+$/,'');
    async function openMuse(adminShop=''){
      const user=window.currentUserProfile?.userId,token=window.liff?.getAccessToken?.();
      if(!user||!token||!base||(adminShop?!canAdmin():!canManage()))throw Error('請以店家帳號登入。');
      const version=++epoch;
      pageKind('muse');
      alert.textContent='';
      content.innerHTML='<button data-do="'+(adminShop?'admin-stores':'manage')+'">返回</button><p role="status">載入 Muse 助理…</p>';
      const isCurrent=()=>version===epoch&&root.isConnected&&window.currentPage==='store-shop'&&
        window.currentUserProfile?.userId===user&&window.liff?.getAccessToken?.()===token;
      const module=await import('./store-muse.js?v=12');
      if(isCurrent())await module.mountMuse(content,{base,token,isCurrent,prepareImage,adminShop,onBack:()=>run(()=>adminShop?adminStores():manage())});
    }
    async function adminStores() {
      if(!canAdmin())throw new Error('店家總列表僅開放管理員');
      const owner=window.currentUserProfile?.userId,token=window.liff?.isLoggedIn?.()?window.liff.getAccessToken():'';
      if(!owner||!token)throw new Error('請先使用管理員帳號登入');
      pageKind('admin-stores');
      const version=++epoch;alert.textContent='';
      content.innerHTML='<button type="button" data-do="manage">返回商城管理</button><p role="status">載入管理員店家列表…</p>';
      const sameSession=()=>canAdmin()&&owner===window.currentUserProfile?.userId&&window.liff?.isLoggedIn?.()&&token===window.liff.getAccessToken();
      const current=()=>version===epoch&&root.isConnected&&window.currentPage==='store-shop'&&sameSession();
      const module=await import('./store-admin.js?v=9');
      if(!current())return;
      await module.mountStoreAdmin(content,{api,isCurrent:current,onMuse:id=>run(()=>openMuse(id)),onReviewDrafts:()=>run(()=>adminDrafts()),onManageCatalog:(id,mode)=>run(()=>adminCatalog(id,mode)),onUploadProducts:id=>run(()=>adminProducts(id)),onManagePartners:()=>window.goPage('admin-partners'),onBack:()=>run(()=>manage()),onView:async id=>{
        if(!current())return;
        await run(async()=>{
          await view(id);
          if(sameSession()&&root.isConnected&&window.currentPage==='store-shop'&&root.dataset.shopView==='store'&&viewedShop?.id===id)
            content.insertAdjacentHTML('afterbegin','<button type="button" data-do="admin-stores">← 返回店家列表</button>');
        });
      }});
    }
    async function adminDrafts() {
      if(!canAdmin())throw new Error('商城草稿僅開放管理員');
      const owner=window.currentUserProfile?.userId,token=window.liff?.getAccessToken?.();
      if(!owner||!token)throw new Error('請先使用管理員帳號登入');
      pageKind('admin-drafts');const version=++epoch;alert.textContent='';
      const current=()=>version===epoch&&root.isConnected&&window.currentPage==='store-shop'&&canAdmin()&&owner===window.currentUserProfile?.userId&&window.liff?.isLoggedIn?.()&&token===window.liff.getAccessToken();
      const module=await import('./store-admin-catalog.js?v=15');if(!current())return;
      await module.mountAdminDrafts(content,{api,isCurrent:current,onBack:()=>run(()=>adminStores()),onManageCatalog:id=>run(()=>adminCatalog(id,'draft'))});
    }
    async function adminCatalog(id,initialMode='products') {
      if(!canAdmin())throw new Error('商城後台僅開放管理員');
      const owner=window.currentUserProfile?.userId,token=window.liff?.getAccessToken?.();
      if(!owner||!token)throw new Error('請先使用管理員帳號登入');
      pageKind('admin-catalog');const version=++epoch;alert.textContent='';
      content.innerHTML='<p role="status">載入商城管理…</p>';
      const current=()=>version===epoch&&root.isConnected&&window.currentPage==='store-shop'&&canAdmin()&&owner===window.currentUserProfile?.userId&&window.liff?.isLoggedIn?.()&&token===window.liff.getAccessToken();
      const module=await import('./store-admin-catalog.js?v=15');if(!current())return;
      await module.mountAdminCatalog(content,{shopId:id,initialMode,api,isCurrent:current,onBack:()=>run(()=>adminStores()),onUploadProducts:shopId=>run(()=>adminProducts(shopId)),prepareImage,
        uploadVideo:(upload,file,shopVersion)=>upload(base,current()?token:'',file,{id,version:shopVersion}),
        uploadImage:async base64Image=>{
          if(!current())throw new Error('登入或頁面已變更');
          await api('/admin/catalog?shop='+encodeURIComponent(id),null,true);
          if(!current())throw new Error('登入或頁面已變更');
          if(typeof window.fetchAPI!=='function')throw new Error('上傳服務尚未就緒');
          return window.fetchAPI('uploadImageToR2',{base64Image},true);
        }});
    }
    async function adminProducts(id) {
      if(!canAdmin())throw new Error('代上傳商品僅開放管理員');
      const owner=window.currentUserProfile?.userId,token=window.liff?.getAccessToken?.();
      if(!owner||!token)throw new Error('請先使用管理員帳號登入');
      pageKind('admin-products');const version=++epoch;alert.textContent='';
      content.innerHTML='<p role="status">載入代上傳商品…</p>';
      const current=()=>version===epoch&&root.isConnected&&window.currentPage==='store-shop'&&canAdmin()&&owner===window.currentUserProfile?.userId&&window.liff?.isLoggedIn?.()&&token===window.liff.getAccessToken();
      const module=await import('./store-admin-products.js?v=7');
      if(!current())return;
      await module.mountAdminProducts(content,{shopId:id,api,isCurrent:current,onBack:()=>run(()=>adminStores()),prepareImage,
        uploadImage:async base64Image=>{
          if(!current())throw new Error('登入或頁面已變更');
          await api('/admin/products?shop='+encodeURIComponent(id),null,true);
          if(!current())throw new Error('登入或頁面已變更');
          if(typeof window.fetchAPI!=='function')throw new Error('上傳服務尚未就緒');
          return window.fetchAPI('uploadImageToR2',{base64Image},true);
        }});
    }
    async function api(path='',data,privateRead=false) {
      if(!storefrontActive())throw new Error('登入或頁面已變更');
      if(!base) throw new Error('商城服務網址尚未設定');
      const headers={};
      if(data || privateRead) {
        const token=window.liff?.isLoggedIn?.() ? window.liff.getAccessToken() : '';
        if(!token) throw new Error('請從登入後的首頁開啟「我的商城管理」');
        headers.Authorization=`Bearer ${token}`;
      }
      if(data) headers['Content-Type']='application/json';
      const reviewing=data&&(['/store','/product','/admin/catalog','/admin/products'].includes(path)||(path==='/product?oa_upload=1'&&data.status==='active'));
      const scoped=selectedManagementShop&&/^\/(?:manage|store|product|product-ocr)(?:\?|$)/.test(path);
      const salesScope=selectedManagementShop&&/^\/sales(?:\?|$)/.test(path);
      const target=path+(scoped?(path.includes('?')?'&':'?')+'shop='+encodeURIComponent(selectedManagementShop):salesScope?(path.includes('?')?'&':'?')+'managed_shop='+encodeURIComponent(selectedManagementShop):'');
      const timeout=reviewing?65000:path==='/polish-intro'?30000:15000;
      const fallback=typeof AbortSignal.timeout==='function'?null:new AbortController();
      const signal=fallback?fallback.signal:AbortSignal.timeout(timeout);
      const timer=fallback?setTimeout(()=>fallback.abort(new DOMException('商城連線逾時','TimeoutError')),timeout):null;
      try {
        const response=await fetch(`${base}/v1/store-shop${target}`,{method:data?'POST':'GET',headers,body:data?JSON.stringify(data):undefined,signal});
        const result=await response.json();
        if(!storefrontActive())throw new Error('登入或頁面已變更');
        if(!response.ok||!result.success){const error=new Error(result.error||'商城操作失敗');error.code=result.code;error.status=response.status;error.review=result.review;throw error;}
        return result;
      } finally {
        if(timer!==null)clearTimeout(timer);
      }
    }
    function shopLink(id) {
      if (window.StoreInviteRoute?.buildPublicUrl) return window.StoreInviteRoute.buildPublicUrl(id, sourceParams());
      const url=new URL('store-shop.html',location.href); url.searchParams.set('shop',id); return url.href;
    }
    function loginLink(id=viewedShop?.id||initialShopId,selectedProduct='') {
      if (isShopId(id) && window.StoreInviteRoute?.buildLoginUrl) {
        const url=new URL(window.StoreInviteRoute.buildLoginUrl(id, sourceParams()));
        if(isShopId(selectedProduct))url.searchParams.set('shopItem',selectedProduct);
        return url.href;
      }
      const url=new URL('index.html',location.href);
      return window.StoreInviteRoute?.withAttribution?.(url,sourceParams())||url.href;
    }
    function product(p,edit=false) {
      if(!edit)return `<article class="shop-product-card" data-product-category="${esc(p.category||'')}"><button class="shop-product-image" data-do="detail" data-id="${esc(p.id)}" aria-label="查看 ${esc(p.title)} 詳情">${photo(p.image_url)||'<span class="shop-product-placeholder" aria-hidden="true">🛍</span>'}</button><div class="shop-product-summary"><span class="shop-category-badge">${esc(p.category||'未分類')}</span><span class="shop-category-badge">${p.purchase_mode==='online'?'網購':'限店內'}</span><h3><button class="shop-product-title" data-do="detail" data-id="${esc(p.id)}">${esc(p.title)}</button></h3><p class="shop-price">NT$ ${(Number(p.price_cents)/100).toLocaleString('zh-TW')}</p><p class="shop-meta shop-product-policy">${esc(policy(p))}</p>${productContact(p,viewedShop.id)}<div class="shop-product-actions"><button class="shop-detail-link" data-do="detail" data-id="${esc(p.id)}">詳情 ›</button>${viewedShop?.merchant_enabled===0?'':`<button data-do="member-qr" data-product-qr data-id="${esc(p.id)}" aria-label="出示 ${esc(p.title)} 本人 QR">▦ QR</button>`}</div></div></article>`;
      return `<article data-product-category="${esc(p.category||'')}">${photo(p.image_url)}<h3>${esc(p.title)}</h3><span class="shop-category-badge">${esc(p.category||'未分類')}</span><span class="shop-category-badge">${p.purchase_mode==='online'?'網購':'限店內'}</span><p class="shop-price">NT$ ${(Number(p.price_cents)/100).toLocaleString('zh-TW')}</p><p>${esc(p.description)}</p><p class="shop-meta">${esc(policy(p))}</p>${edit?`<p>${esc(statusText(p.status))}</p>`:''}<div class="shop-product-footer">${edit?`<button data-do="edit" data-id="${esc(p.id)}">編輯商品</button>${!standalone&&!redeemProductPlan()&&shop?.status==='active'&&p.status==='active'&&window.openVendorEnvelopeOffers?`<button type="button" data-do="offer-prize" data-id="${esc(p.id)}">提報抽紅包</button>`:''}`:''}${canTransact()?`<div class="shop-product-qr"><button type="button" data-do="member-qr" data-product-qr data-id="${esc(p.id)}">出示本人 QR</button></div>`:''}</div></article>`;
    }
    function productContact(p,shopId,detailView=false) {
      const interest=standalone
        ? `<a class="shop-interest" href="${esc(loginLink(shopId,p.id))}">我有興趣<span>登入後聯繫</span></a>`
        : `<button type="button" class="shop-interest" data-do="product-interest" data-id="${esc(p.id)}">我有興趣</button>`;
      const card=detailView&&!standalone?`<button type="button" data-do="product-card" data-id="${esc(p.id)}">留下名片</button>`:'';
      return `<div class="shop-product-contact">${interest}${card}</div>`;
    }
    function bindPublicCovers(host) {
      const version=epoch,owner=window.currentUserProfile?.userId,role=window.userRole,token=window.liff?.getAccessToken?.();
      window.StoreCoverMedia?.bind(host,()=>version===epoch&&host.isConnected&&root.contains(host)&&storefrontActive()&&
        (standalone||storefrontIsCurrent||window.currentPage==='store-shop')&&owner===window.currentUserProfile?.userId&&
        role===window.userRole&&token===window.liff?.getAccessToken?.());
    }
    function showPublicStoreCover(s) {
      const cover=window.StoreCoverMedia?.markup(s);
      if(!cover)return;
      const intro=content.querySelector('.shop-store-intro');
      const poster=intro?.querySelector(':scope > img.shop-cover');
      if(poster)poster.outerHTML=cover;
      else intro?.insertAdjacentHTML('afterbegin',cover);
      bindPublicCovers(content);
    }
    function paintExplore(walletLabel){
      if(!listedModule)return;
      const favorites=readFavorites();
      let shops=exploreFilter==='favorites'?listedShops.filter(shop=>favorites.includes(shop.id)):listedShops.slice();
      if(exploreSort==='name')shops.sort((a,b)=>Number(b.pinned===true)-Number(a.pinned===true)||String(a.name||'').localeCompare(String(b.name||''),'zh-Hant'));
      content.innerHTML=listedModule.renderExploreView({shops,photo,q:listQuery,category:listCategory,next:listedNext,walletLabel:walletLabel??content.querySelector('[data-explore-balance]')?.textContent??(standalone?'登入查看':'讀取中…'),filter:exploreFilter,sort:exploreSort,favoriteIds:favorites});
      content.querySelector('.shop-explore-search')?.insertAdjacentHTML('beforeend','<button type="button" class="shop-explore-product-search" data-do="discover" aria-label="找商品">商品</button>');
      content.querySelector('.shop-explore-footnote')?.insertAdjacentHTML('beforebegin',`<nav class="shop-explore-entry-nav" aria-label="其他商城入口"><button type="button" data-do="reward-units">贈點單位 ›</button>${canManage()?'<button type="button" data-do="manage">上架公司／商品 ›</button>':''}</nav>`);
      content.querySelector('.shop-explore-footnote')?.insertAdjacentHTML('beforeend','<br>商品上架僅開放扣點店家、雙向店家及總管；加入會員不會自動取得上架資格。');
      bindPublicCovers(content);
    }
    async function list(after='',q='',category='',filter=exploreFilter) {
      pageKind('directory');
      root.dataset.pointsRole='consumer';setReferenceNavigation('explore');
      const switcher=root.querySelector('.points-view-switch');switcher.hidden=!canMerchantHome();switcher.dataset.do='merchant-home';switcher.textContent='店家專區';
      const pointButton=root.querySelector('.shop-toolbar-point');pointButton.dataset.do='wallet';pointButton.setAttribute('aria-label','我的點數 QR');
      root.querySelector('.shop-notice').hidden=true;
      const version=++epoch; alert.textContent=''; content.innerHTML='<p role="status">載入店家中…</p>';
      const owner=window.currentUserProfile?.userId,role=window.userRole,token=window.liff?.getAccessToken?.();
      const current=()=>version===epoch&&root.isConnected&&content.isConnected&&root.contains(content)&&(standalone||window.currentPage==='store-shop')&&owner===window.currentUserProfile?.userId&&role===window.userRole&&token===window.liff?.getAccessToken?.();
      let walletLabel=standalone?'登入查看':'讀取中…';
      if(!standalone)void loadWalletModule().then(wallet=>wallet.readStoreWalletSummary()).then(summary=>{
        walletLabel=summary?Number(summary.balance).toLocaleString('zh-TW')+' 點':'暫時無法讀取';
        if(current()){const balance=content.querySelector('[data-explore-balance]');if(balance)balance.textContent=walletLabel;}
      }).catch(()=>{walletLabel='暫時無法讀取';if(current()){const balance=content.querySelector('[data-explore-balance]');if(balance)balance.textContent=walletLabel;}});
      exploreFilter=['all','newest','favorites'].includes(filter)?filter:'all';
      const module=await loadExploreView();if(!current())return;
      listCategory=category;listQuery=q;listedModule=module;listedShops=[];listedNext='';paintExplore(walletLabel);
      const loading=content.querySelector('.shop-explore-empty');if(loading)loading.textContent='載入店家中…';
      let result;
      try{
      if(exploreFilter==='favorites'){
        const ids=readFavorites(),shops=[];let cursor=0,unavailable=0;
        await Promise.all(Array.from({length:Math.min(4,ids.length)},async()=>{
          while(cursor<ids.length){const id=ids[cursor++];try{const row=await api('?shop='+encodeURIComponent(id));if(row.shop?.id===id)shops.push(row.shop);}catch(error){if(error.status!==404)unavailable++;}if(!current())return;}
        }));
        result={shops,next:''};if(unavailable&&current())alert.textContent='部分收藏店家暫時無法讀取，收藏記錄仍保留。';
      }else result=await api(exploreFilter==='newest'?'?discovery=newest':`?seed=${discoverySeed}&after=${encodeURIComponent(after)}&q=${encodeURIComponent(q)}&category=${encodeURIComponent(category)}`);
      }catch(error){if(current()){const status=content.querySelector('.shop-explore-empty');if(status)status.textContent='店家暫時無法載入，請重新搜尋或再試一次。';}throw error;}
      if(!current()) return;
      listCategory=category; listQuery=q;
      listedShops=Array.isArray(result.shops)?result.shops:[];
      if(exploreFilter!=='all')listedShops=listedShops.filter(shop=>(!category||shop.category===category)&&(!q||[shop.name,shop.category,shop.address].some(value=>String(value||'').toLowerCase().includes(q.toLowerCase()))));
      listedNext=result.next||'';listedModule=module;paintExplore(walletLabel);
    }
    function discoveryTabs(products){
      const settings=canManage();
      return `<nav class="shop-discovery-tabs${settings?' shop-discovery-with-settings':''}" aria-label="探索方式"><button type="button" data-do="discover" aria-pressed="${products}">找商品</button><button type="button" data-do="list" aria-pressed="${!products}">找店家</button>${settings?'<button type="button" data-do="manage" class="shop-settings-entry">商店設定</button>':''}</nav>`;
    }
    function discoveryForm(){return content.querySelector('[data-form="product-search"]');}
    function discoveryValues(){const form=discoveryForm();return form?{...Object.fromEntries(new FormData(form)),redeem:form.elements.redeem.checked?'1':'',category:discovery.category}:discovery;}
    function discoveredProduct(p){
      return `<article class="shop-product-card" data-discovered-product="${esc(p.id)}"><button class="shop-product-image" data-do="discover-detail" data-id="${esc(p.id)}" aria-label="查看 ${esc(p.title)} 詳情">${photo(p.image_url)||'<span class="shop-product-placeholder" aria-hidden="true">🛍</span>'}</button><div class="shop-product-summary"><span class="shop-category-badge">${esc(productLabels[p.category]||'未分類')}</span><span class="shop-category-badge">${p.purchase_mode==='online'?'網購':'限店內'}</span><h3><button class="shop-product-title" data-do="discover-detail" data-id="${esc(p.id)}">${esc(p.title)}</button></h3><p class="shop-discovered-store">${esc(p.shop.name)}</p><p class="shop-price">NT$ ${(Number(p.price_cents)/100).toLocaleString('zh-TW')}</p><p class="shop-meta shop-product-policy">${esc(p.shop.merchant_enabled===0?'店面展示，未開放交易':policy(p))}</p>${productContact(p,p.shop.id)}<div class="shop-product-actions"><button data-do="discover-detail" data-id="${esc(p.id)}">商品詳情</button><button data-do="view" data-id="${esc(p.shop.id)}">前往店家</button></div></div></article>`;
    }
    async function discover(filters={},after=''){
      pageKind('discovery');const version=++epoch;alert.textContent='';
      const values={...discovery,...filters,after};
      content.innerHTML=discoveryTabs(true)+'<p role="status">載入商品中…</p><button data-do="discover-back">重新載入商品</button>';
      try{
        const result=await api('/products?'+new URLSearchParams(values));if(version!==epoch||!content.isConnected||!root.contains(content))return;
        discovery=values;
        const tags=['',...categories,'unclassified'].map(c=>`<button type="button" data-do="discover-category" data-category="${esc(c)}" aria-pressed="${c===values.category}">${esc(productLabels[c]||'全部')}</button>`).join('');
        content.innerHTML=discoveryTabs(true)+`<section class="shop-product-search"><h2>探索商品</h2><p class="shop-meta">依商品內容搜尋，不受店家公司業種限制。未分類商品仍可搜尋。</p><form data-form="product-search"><div class="shop-row"><input name="q" aria-label="搜尋商品名稱、介紹或店名" placeholder="搜尋商品，例如：按摩機" value="${esc(values.q)}" maxlength="80"><button class="primary">搜尋商品</button></div><div class="shop-discovery-filters"><label>購買方式<select name="purchase_mode"><option value="" ${!values.purchase_mode?'selected':''}>全部方式</option><option value="online" ${values.purchase_mode==='online'?'selected':''}>網購</option><option value="in_store" ${values.purchase_mode==='in_store'?'selected':''}>限店內</option></select></label><label class="shop-redeem-filter"><input type="checkbox" name="redeem" ${values.redeem==='1'?'checked':''}>只看可折抵商品</label></div></form><div class="shop-category-tags" role="group" aria-label="跨店商品分類篩選">${tags}</div></section><p class="shop-meta" role="status">本頁 ${result.products.length} 件商品${result.next?'，可載入下一頁':''}</p><div class="shop-grid shop-browse-products">${result.products.map(discoveredProduct).join('')}</div>${result.products.length?'':'<p>沒有符合條件的已上架商品。可清除條件，或查看「未分類」。</p>'}${result.next?`<button data-do="discover-next" data-cursor="${esc(result.next)}">下一頁商品</button>`:''}<p class="shop-meta">折抵與購買以商品、店家設定及結帳查核為準；瀏覽不會扣點。</p>`;
      }catch(error){if(version!==epoch||!content.isConnected||!root.contains(content))return;content.innerHTML=discoveryTabs(true)+'<p>商品暫時無法載入，原資料未變動。</p><button data-do="discover-back">重新載入商品</button>';throw error;}
    }
    async function discoverDetail(id,expectedShopId=''){
      const version=++epoch;alert.textContent='';content.innerHTML=(expectedShopId?'':'<button data-do="discover-back">← 返回商品探索</button>')+'<p role="status">讀取商品詳情…</p>';
      const result=await api('/products?id='+encodeURIComponent(id));if(version!==epoch||!content.isConnected||!root.contains(content))return;
      const p=result.products?.[0];
      if(!p||p.id!==id||!p.shop?.id||(expectedShopId&&p.shop.id!==expectedShopId))throw Error('商品目前無法查看，請返回重新選擇。');
      viewedShop=p.shop;viewedProducts=[p];detail(p.id,!expectedShopId);
    }
    function filterProducts(category) {
      const cards=[...content.querySelectorAll('[data-product-category]')];
      cards.forEach(card=>card.hidden=!!category&&card.dataset.productCategory!==category);
      content.querySelectorAll('[data-scope="products"]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.category===category)));
      const empty=content.querySelector('.shop-category-empty');
      if(empty) empty.hidden=cards.some(card=>!card.hidden);
    }
    function addProductTags() {
      const grid=content.querySelector('.shop-grid'); if(!grid) return;
      grid.insertAdjacentHTML('beforebegin',categoryTags('products'));
      grid.insertAdjacentHTML('afterend','<p class="shop-category-empty" role="status" hidden>此分類目前沒有商品。</p>');
    }
    async function view(id) {
      pageKind('store');
      const version=++epoch; alert.textContent=''; content.innerHTML='<p role="status">載入店面中…</p>';
      const result=await api(`?shop=${encodeURIComponent(id)}`); if(version!==epoch||!initialProductCurrent()) return;
      const s=result.shop;
      viewedShop=s;viewedProducts=result.products;
      if(s.merchant_enabled===0)root.querySelector('.shop-notice').hidden=true;
      if(s.listing_only===1){
        const notice=root.querySelector('.shop-notice');if(notice)notice.hidden=true;
        const links=[['聯絡 LINE',s.line_url],['店家網站',s.website_url]].filter(([,url])=>{try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}}).map(([label,url])=>`<a class="shop-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`);
        content.innerHTML=`<article class="shop-store-intro">${photo(s.image_url,true)}<h2>${esc(s.name)}</h2><h3>店家介紹與服務</h3><p style="white-space:pre-line">${esc(s.description)}</p>${companyInfo(s)}<div class="shop-row">${links.join('')}<button data-do="copy" data-id="${esc(s.id)}">複製商城網址</button></div><p class="shop-meta">優惠內容請洽店家確認；此頁提供店家資訊與聯絡方式。</p></article>`;
        showPublicStoreCover(s);return s;
      }
      content.innerHTML=`<article class="shop-store-intro">${photo(s.image_url,true)}<h2>${esc(s.name)}</h2><p class="shop-company-description">${esc(s.description)}</p>${companyInfo(s)}<button data-do="copy" data-id="${esc(s.id)}">複製商城網址</button></article><h2>商品與服務</h2><div class="shop-grid">${result.products.map(p=>product(p)).join('')}</div>${result.products.length?'':'<p>店家尚未上架商品。</p>'}`;
      if(result.products.some(p=>p.purchase_mode==='online'))content.insertAdjacentHTML('afterbegin',standalone?`<a class="shop-link" href="${esc(loginLink(s.id))}">登入後線上選購</a>`:`<button data-do="online-buy" data-id="${esc(s.id)}">選擇本店網購商品</button>`);
      content.insertAdjacentHTML('beforeend',moreButton(result.product_next,false));
      content.querySelector('.shop-grid')?.classList.add('shop-browse-products');
      showPublicStoreCover(s);
      window.observeMuseView?.(content.querySelector('.shop-store-intro'),'shop',s.id);
      return s;
    }
    function input(key,label,value='',max=200,multiline=false,type='text') {
      return `<label>${label}${multiline?`<textarea name="${key}" maxlength="${max}">${esc(value)}</textarea>`:`<input name="${key}" type="${type}" maxlength="${max}" value="${esc(value)}" ${['name','title','price'].includes(key)?'required':''} ${type==='number'?'min="0" step="0.01"':''}>`}</label>`;
    }
    function select(key,label,options,value) {
      return `<label>${label}<select name="${key}">${options.map(([v,t])=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
    }
    function storeCategorySelect(value='') {
      const options=[['','未分類'],...categories.map(c=>[c,industryLabels[c]])];
      if(value&&!categories.includes(value)) options.push([value,`${value}（原分類）`]);
      return select('category','店家業種',options,value||'');
    }
    function imageInput(label,value,kind='product',videoUrl='') {
      const videoControls=kind==='store'?`<button type="button" data-do="upload-cover-video" class="primary">上傳 MP4 影片</button><input type="file" class="shop-video-file" accept="video/mp4,.mp4" hidden><input type="hidden" name="cover_video_url" value="${esc(videoUrl)}"><p class="shop-meta">MP4 最大 20MB，自動產生影片縮圖。可播放預覽；更換圖片或移除影片後，儲存店面才生效。</p>`:'';
      return `<div class="shop-image-field"><p>${label}</p><button type="button" data-do="upload-image" class="primary">上傳圖片</button><input type="file" class="shop-image-file" accept="image/jpeg,image/png,image/webp" hidden>${videoControls}<p class="shop-meta">支援 JPG／PNG／WebP，最大 10MB。圖片會等比縮小，不裁切；上傳素材可公開存取，儲存後才更新店面或商品。</p><p class="shop-image-status" role="status" aria-live="polite"></p><div class="shop-image-pending" data-image-pending hidden><strong>新圖片尚未儲存</strong><p>下方是待儲存的預覽。請按此按鈕連同表單資料儲存；公開內容仍須通過審核。</p><button type="submit" class="primary" data-image-save>儲存${kind==='store'?'店面':'商品'}並更新圖片</button></div><div class="shop-upload-preview">${value?photo(value):''}</div>${kind==='store'?'<button type="button" data-do="remove-cover-video" hidden>移除影片，保留封面圖片</button>':''}<details><summary>進階：使用圖片網址</summary>${input('image_url','圖片 HTTPS 網址',value,2048,false,'url')}</details></div>`;
    }
    function renderStoreCoverPreview(form) {
      const preview=form.querySelector('.shop-upload-preview'),image=form.elements.image_url.value;
      const videoUrl=form.elements.cover_video_url.value;
      form.dataset.coverPreviewImage=image;
      preview.innerHTML=photo(image);
      form.querySelector('[data-do="remove-cover-video"]').hidden=!videoUrl;
      if(!videoUrl)return;
      let source;
      try{source=new URL(videoUrl);if(source.protocol!=='https:'||source.username||source.password)return;}catch{return;}
      const player=document.createElement('video');
      player.controls=true;player.defaultMuted=true;player.muted=true;player.playsInline=true;player.preload='none';
      player.setAttribute('aria-label','店面影片預覽');
      if(photo(image))player.poster=image;
      player.addEventListener('error',()=>{if(preview.contains(player))preview.innerHTML=photo(image);},{once:true});
      player.src=source.href;
      preview.replaceChildren(player);
    }
    function setStoreCover(form,image,videoUrl='') {
      form.elements.image_url.value=image;
      const video=form.elements.cover_video_url;
      if(video.value!==videoUrl){video.value=videoUrl;form.dataset.coverVideoChanged='1';}
      renderStoreCoverPreview(form);
    }
    function pendingStoreCover(form,message,kind='圖片') {
      form.dataset.pendingCoverKind=kind;
      form.querySelector('[data-image-pending] strong').textContent=`新${kind}尚未儲存`;
      form.querySelector('[data-image-save]').textContent=`儲存店面並更新${kind}`;
      pendingImage(form,message);
    }
    function pendingImage(form,message) {
      const field=form?.querySelector('.shop-image-field');if(!field)return;
      field.querySelector('[data-image-pending]').hidden=false;
      field.querySelector('.shop-image-status').textContent=message;
    }
    const cardFieldLabels={name:'店家名稱',description:'店家介紹',address:'地址',phone:'聯絡電話',tax_id:'統一編號',image_url:'封面照片'};
    const cardField=(form,key)=>key==='tax_id'?form.querySelector('[data-store-tax-id]'):form.elements.namedItem(key);
    function cardSession(form){
      const session=window.liff?.getAccessToken?.(),owner=window.currentUserProfile?.userId,version=epoch;
      return ()=>form.isConnected&&root.contains(form)&&window.currentPage==='store-shop'&&version===epoch&&
        session===window.liff?.getAccessToken?.()&&owner===window.currentUserProfile?.userId;
    }
    function existingStoreImport(form){
      const section=document.createElement('section');
      section.innerHTML='<button type="button" class="primary" data-import-card aria-expanded="false">從我的名片匯入</button><div role="status" class="shop-meta"></div><div data-card-preview hidden></div>';
      form.prepend(section);
      const button=section.querySelector('button'),status=section.querySelector('[role=status]'),panel=section.querySelector('[data-card-preview]');
      const current=cardSession(form);
      const close=()=>{panel.replaceChildren();panel.hidden=true;button.setAttribute('aria-expanded','false');};
      button.onclick=async()=>{
        if(!current()||busy||button.disabled)return;
        if(!panel.hidden){close();return;}
        button.disabled=true;status.textContent='正在讀取我的名片…';
        try{
          const {card}=await api('/my-card',null,true);
          if(!current())return;
          const keys=Object.keys(cardFieldLabels).filter(key=>card?.[key]&&(key!=='image_url'||photo(card[key])));
          if(!keys.length){status.textContent='本人名片目前沒有可匯入的資料，請先到「我的名片」補齊。';return;}
          const before=Object.fromEntries(keys.map(key=>[key,cardField(form,key).value]));
          panel.className='shop-ai-draft';panel.hidden=false;button.setAttribute('aria-expanded','true');status.textContent='';
          const show=(key,value)=>key==='image_url'&&photo(value)?'<div class="shop-upload-preview">'+photo(value)+'</div>':esc(value||'尚未填寫');
          panel.innerHTML='<h3>選擇要匯入的欄位</h3><p>空白欄位已勾選。想更新已有的內容，請勾選該欄。</p>'+
            keys.map(key=>'<div class="shop-ai-field"><label><input type="checkbox" data-card-field="'+key+'" '+(!before[key].trim()?'checked':'')+'><strong>'+(key==='tax_id'?'統一編號（查公司用）':cardFieldLabels[key])+'</strong></label><small>店面目前內容</small><div class="shop-ai-value">'+show(key,before[key])+'</div><small>我的名片</small><div class="shop-ai-value">'+show(key,card[key])+'</div></div>').join('')+
            '<div class="shop-row"><button type="button" class="primary" data-import-apply>套用勾選欄位</button><button type="button" data-import-cancel>取消</button></div>';
          const apply=panel.querySelector('[data-import-apply]');
          const selection=()=>Array.from(panel.querySelectorAll('[data-card-field]:checked'),el=>el.dataset.cardField);
          const refresh=()=>{apply.disabled=!selection().length;};panel.onchange=refresh;refresh();
          panel.querySelector('[data-import-cancel]').onclick=()=>{close();button.focus();};
          apply.onclick=()=>{
            if(!current()||busy)return;
            const selected=selection();
            if(selected.some(key=>cardField(form,key).value!==before[key])){
              close();status.textContent='表單資料已變動，請重新開啟匯入預覽。';return;
            }
            close();
            applyStoreCard(form,Object.fromEntries(selected.map(key=>[key,card[key]])),false,true);
          };
        }catch(error){if(current())status.textContent=error.message;}
        finally{button.disabled=false;}
      };
    }
    function applyStoreCard(form,card,unavailable,replace=false) {
      const filled=[];
      for(const [key,label] of Object.entries(cardFieldLabels)){
        if(key==='image_url')continue;
        const field=cardField(form,key);
        if(card?.[key]&&field&&(replace||!field.value.trim())){field.value=card[key];filled.push(label);}
      }
      if(card?.image_url&&photo(card.image_url))filled.push('封面照片');
      if(filled.length||unavailable){
        form.querySelector('[data-card-import-note]')?.remove();
        const note=document.createElement('p');note.dataset.cardImportNote='';note.className='shop-meta';
        note.textContent=filled.length?'已從我的名片帶入'+filled.join('、')+'。請核對後按「儲存店面」。':'暫時無法讀取我的名片，可繼續填寫或重新開啟店家設定。';
        form.prepend(note);
      }
      const cover=form.elements.namedItem('image_url');
      if(card?.image_url&&photo(card.image_url)&&(replace||!cover.value)){
        const hadVideo=!!form.elements.cover_video_url.value;
        setStoreCover(form,card.image_url);
        if(hadVideo)pendingStoreCover(form,'已帶入我的名片照片並移除影片。請儲存店面後更新。','封面');
        else form.querySelector('.shop-image-status').textContent='已帶入我的名片照片，可更換或清除。';
      }
      if(replace&&!card?.description)return;
      form.querySelector('[data-card-polisher]')?.remove();
      const original=form.elements.namedItem('description'),box=document.createElement('div');
      box.dataset.cardPolisher='';
      const inSession=cardSession(form),current=()=>box.isConnected&&inSession();
      box.innerHTML='<button type="button" data-polish>美化介紹</button><span role="status"></span><div hidden><p><strong>美化後預覽</strong></p><p style="white-space:pre-line" data-copy></p><button type="button" data-apply>套用介紹</button> <button type="button" data-discard>保留原文</button></div>';
      original.closest('label').after(box);
      const button=box.querySelector('[data-polish]'),status=box.querySelector('[role=status]'),preview=box.querySelector('div');
      let source='',storeName='';
      const matches=()=>source===original.value&&storeName===form.elements.namedItem('name').value;
      const polish=async(automatic=false)=>{
        if(!current()||button.disabled)return;
        source=original.value;storeName=form.elements.namedItem('name').value;preview.hidden=true;
        if(!source.trim()){status.textContent='請先寫下主要產品或服務，幾個關鍵字就可以。';original.focus();return;}
        button.disabled=true;status.textContent='正在美化介紹…';
        try {
          const result=await api('/polish-intro',{name:storeName,description:source});
          if(!current()||busy)return;
          if(!matches()){status.textContent='內容已變更，可重新美化。';return;}
          if(automatic){
            original.value=result.description;
            status.textContent='介紹已依名片服務美化，可直接修改。';
            restore.hidden=false;
          }else{
            box.querySelector('[data-copy]').textContent=result.description;preview.hidden=false;status.textContent='';
          }
        } catch(error){if(current())status.textContent=error.message;}
        finally {button.disabled=false;}
      };
      const restore=document.createElement('button');restore.type='button';restore.textContent='使用名片原文';restore.hidden=true;
      button.after(restore);
      restore.onclick=()=>{if(current()){original.value=card.description;preview.hidden=true;restore.hidden=true;status.textContent='已帶回名片原文。';}};
      button.onclick=()=>polish();
      if(card?.description&&filled.includes('店家介紹'))void polish(true);
      box.querySelector('[data-apply]').onclick=()=>{
        if(!current())return;
        if(matches()){original.value=box.querySelector('[data-copy]').textContent;status.textContent='已套用，請核對後儲存店面。';}
        else status.textContent='內容已變更，可重新美化。';
        preview.hidden=true;
      };
      box.querySelector('[data-discard]').onclick=()=>{preview.hidden=true;status.textContent='已保留原文。';};
    }
    function settingsOverview(s) {
      const plan=cooperationPlan?.label||(redeemOnly()?'折抵店家':productLimit===null?'平台管理員':'雙向完整版');
      const fees=productLimit===20?'・年費未稅 NT$ 6,000／含稅 NT$ 6,300':redeemOnly()?'・免費':'';
      const tool=(action,icon,label,name=label,disabled=false)=>
        `<button type="button" data-do="${action}" aria-label="${name}" title="${name}" ${disabled?'disabled':''}><span>${shellIcon(icon)}</span>${label}</button>`;
      const tools=[
        shop&&canTransact()&&tool('online-manage','orders','訂單收款','網路訂單／收款設定'),
        shop&&canTransact()&&tool('sales','sales','業績查詢'),
        shop&&tool('muse','muse','Muse 助理'),
        shop&&!standalone&&tool('share-store','qr','邀請分享','商城邀請 QR／網址',s.status!=='active')
      ].filter(Boolean);
      return `<section class="shop-settings-overview" aria-label="我的店面">
        <div class="ss-identity">
          <span class="ss-mark">${shellIcon('store')}</span>
          <div><h2>${esc(s.name||'建立我的店面')}</h2><p data-shop-cooperation-plan>${esc(plan)}</p></div>
          <span class="ss-state ${s.status==='active'?'is-live':''}">${!shop?'未建立':s.status==='active'?'已公開':s.status==='draft'?'草稿':'未公開'}</span>
        </div>
        ${tools.length?`<div class="ss-tools" role="group" aria-label="店家常用功能">${tools.join('')}</div>`:''}
      </section>
      <details class="shop-settings-guide" ${shop?'':'open'}>
        <summary>合作方案與上架說明</summary>
        <p>合作方案：${esc(plan)}${fees}</p>
        <ol class="shop-listing-steps" aria-label="公司與商品上架步驟"><li>填寫公司介紹、電話與地址</li><li>選擇公開狀態，儲存店面</li><li>按「新增商品」，核對後儲存上架</li></ol>
        <p>草稿不對外顯示，公開後才能分享商城邀請。</p>
        <p>${esc(root.querySelector('.shop-notice').textContent)}</p>
      </details>`;
    }
    function renderManage(card=null,unavailable=false) {
      const s=shop||{};
      const quotaNotice=productLimit===null?'管理員不設商品總數上限，每頁載入 100 件。':redeemOnly()?'折抵店家免費，可上架 1 件商品，支援網購及購物金折抵、實體店家交易與到店消費；不能贈點，到店取貨尚待確認。草稿也計入名額，封存後可更換。':'雙向完整版年費未稅 NT$ 6,000（含稅 NT$ 6,300），可上架 20 件商品，支援網購、到店取貨、贈點與折抵。草稿也計入名額，封存後可更換。';
      content.innerHTML=`<form data-form="store" class="shop-box shop-settings-form" data-version="${s.version||0}">${input('name','店家名稱 *',s.name,80)}${input('description','店家介紹',s.description,2000,true)}${storeCategorySelect(s.category)}${input('address','地址',s.address,200)}${input('phone','聯絡電話',s.phone,40)}${input('hours','營業時間',s.hours,200)}${imageInput('店面封面圖片',s.image_url,'store',s.cover_video_url)}${select('status','公開狀態',[['draft','草稿／暫不公開'],['active','公開店面']],s.status||'draft')}<p class="shop-meta">只有按「儲存店面」才會建立或更新。草稿不對外顯示。</p><button class="primary">儲存店面</button></form>${shop?`<div class="shop-row"><button data-do="view" data-id="${esc(shop.id)}" ${shop.status!=='active'?'disabled':''}>查看公開店面</button><button data-do="copy" data-id="${esc(shop.id)}">複製商城網址</button><button data-do="new" class="primary" ${atCapacity()?'disabled':''}>新增商品</button></div><h2>商品管理（${productCount} 件${productLimit===null?'・不限件數':`／上限 ${productLimit} 件`}）</h2><p class="shop-meta">${quotaNotice}</p><div class="shop-editor"></div><div class="shop-grid">${items.map(p=>product(p,true)).join('')}</div>`:'<p>儲存店面後即可新增商品。</p>'}`;
      content.querySelector('[data-form="store"] [name="phone"]').type='tel';
      content.querySelector('[data-form="store"] [name="status"]').closest('label').insertAdjacentHTML('afterend',`<p class="shop-meta">${listingNotice}</p>`);
      content.insertAdjacentHTML('beforeend',moreButton(productNext,true));
      content.insertAdjacentHTML('afterbegin',settingsOverview(s));
      const storeName=content.querySelector('[data-form="store"] [name="name"]').closest('label');
      const nameRow=document.createElement('div');nameRow.className='shop-store-name-row';
      storeName.before(nameRow);nameRow.append(storeName);
      nameRow.insertAdjacentHTML('beforebegin','<div class="shop-store-name-row"><label>統一編號（選填）<input type="text" inputmode="numeric" maxlength="8" data-store-tax-id placeholder="輸入 8 位統編"></label><button type="button" data-do="store-registry-draft">統編查公司</button></div>');
      nameRow.insertAdjacentHTML('beforeend','<button type="button" data-do="store-ai-draft" aria-label="✨ AI 產生店家草稿">AI 產生草稿</button>');
      nameRow.insertAdjacentHTML('afterend','<p class="shop-meta">AI 可依統編或店名搜尋公開資料，網址非必填。請核對來源後再帶入。</p><div data-store-ai-draft></div>');
      renderStoreCoverPreview(content.querySelector('[data-form="store"]'));
      content.querySelector('[data-form="store"] .shop-image-field>p')?.insertAdjacentHTML('afterend','<p class="shop-meta" data-shop-cover-guide>建議尺寸：800 × 533 px（約 3:2 橫式）。前台依版位滿版置中裁切，重要文字與主體請置中並預留四周邊界；上傳原圖仍完整保留。</p>');
      if(cooperationPlan?.id==='full'||(canAdmin()&&cardImportAdminOwner&&cardImportAdminOwner===window.currentUserProfile?.userId)){
        const form=content.querySelector('[data-form="store"]');
        if(shop)existingStoreImport(form);else applyStoreCard(form,card,unavailable);
      }
      const storeForm=content.querySelector('[data-form="store"]');
      const heading='<h3 class="ss-form-title">店面資料</h3>';
      const importButton=storeForm.querySelector('[data-import-card]');
      if(importButton?.parentElement){
        importButton.insertAdjacentHTML('afterbegin',shellIcon('card'));
        importButton.closest('section').classList.add('ss-import');
        importButton.insertAdjacentHTML('beforebegin',heading);
      }else storeForm.insertAdjacentHTML('afterbegin',heading);
      addProductTags();
      if(managedShops.length>1)content.insertAdjacentHTML('afterbegin',`<label>管理店家<select data-manage-shop>${managedShops.map(s=>`<option value="${esc(s.id)}" ${s.id===shop?.id?'selected':''}>${esc(s.name)}</option>`).join('')}</select></label>`);
      if(shop&&canTransact()) {
        content.querySelector('.shop-grid').insertAdjacentHTML('beforebegin',onlineWarningBox('catalog'));
        void checkOnlineWarnings();
      }
    }
    async function manage({openSingleProduct=false}={}) {
      if(!canManage())throw new Error('商品上架與商店設定僅開放扣點店家、雙向店家及總管；加入會員不會自動取得上架資格。贈點單位請使用贈點工作台。');
      pageKind('manage');
      const version=++epoch; alert.textContent=''; content.innerHTML='<p role="status">驗證店家身分中…</p>';
      const owner=window.currentUserProfile?.userId,token=window.liff?.getAccessToken?.();
      cardImportAdminOwner=null;
      fullOaProducts=false;
      oaDraftIssues={};
      const firstSetup=canAdmin()||['store','店長'].includes(String(window.userRole||'').toLowerCase());
      const path=openSingleProduct?'/manage?oa_upload=1':firstSetup?'/manage?card_prefill=1':'/manage';
      const result=await api(path,null,true);
      if(version!==epoch||!root.isConnected||owner!==window.currentUserProfile?.userId||token!==window.liff?.getAccessToken?.()||(openSingleProduct&&window.currentPage!=='store-shop'))return;
      if(openSingleProduct&&!['full','pilot'].includes(result.oa_upload_mode)){
        content.replaceChildren();
        throw new Error('這個帳號尚未開放 LINE 單件商品上傳。');
      }
      cardImportAdminOwner=result.can_import_own_card===true&&canAdmin()?owner:null;
      setManagement(result);
      if(openSingleProduct&&result.oa_upload_mode==='pilot'){
        content.innerHTML=`<h2>單件商品測試</h2><p>${esc(shop.name)}｜只儲存草稿</p><div class="shop-editor"></div>`;
        if(result.oa_upload_complete){
          content.querySelector('.shop-editor').textContent='這次測試的商品草稿已儲存。';
          return;
        }
        edit({status:'draft'},'pilot');
        return;
      }
      if(openSingleProduct){
        fullOaProducts=true;
        renderFullOaProducts();
        if(shop&&managedShops.length<=1&&!items.some(p=>p.status==='draft')&&!atCapacity())edit({status:'draft'},'full');
        return;
      }
      renderManage(result.card_prefill,result.card_prefill_unavailable);
    }
    function renderFullOaProducts() {
      const drafts=items.filter(p=>p.status==='draft');
      content.innerHTML=`<h2>單件商品上架</h2>
        <button type="button" data-do="manage">返回商城管理</button>
        ${managedShops.length>1?`<label>選擇店家<select data-manage-shop>${managedShops.map(s=>`<option value="${esc(s.id)}" ${s.id===shop?.id?'selected':''}>${esc(s.name)}</option>`).join('')}</select></label>`:shop?`<p>${esc(shop.name)}</p>`:''}
        ${shop?`<button type="button" data-do="oa-new" ${atCapacity()?'disabled':''}>新增單件商品</button>
        ${shop.status!=='active'?'<p>店面尚未公開，可編輯草稿。公開店面後即可送審。</p>':''}
        <h3>商品草稿</h3>${drafts.length?`<ul class="shop-oa-drafts">${drafts.map(p=>`<li><strong>${esc(p.title)}</strong><span>${oaDraftIssues[p.id]?.length?'待補件':'草稿'}</span><button type="button" data-do="oa-edit" data-id="${esc(p.id)}" aria-label="繼續編輯 ${esc(p.title)}">繼續編輯</button></li>`).join('')}</ul>`:'<p>目前沒有商品草稿。</p>'}`: '<p>請先在商城管理建立店面，再新增商品。</p>'}
        <div class="shop-editor"></div>`;
    }
    function showOaDraftIssues(form,issues=[]) {
      const fieldLabels={title:'商品名稱',description:'商品說明',category:'商品分類',image:'商品圖片',parent_name:'店面名稱',parent_description:'店面介紹'};
      const panel=form.querySelector('[data-oa-review-summary]');
      panel.replaceChildren();
      form.querySelectorAll('[data-oa-issue]').forEach(note=>note.remove());
      form.querySelectorAll('[data-oa-invalid]').forEach(control=>{
        control.removeAttribute('aria-invalid');
        control.removeAttribute('aria-describedby');
        delete control.dataset.oaInvalid;
      });
      for(const [i,issue] of issues.entries()){
        const field=issue.field;
        const message=[fieldLabels[field]||'商品內容',issue.evidence,issue.reason].filter(Boolean).join('｜');
        const name=field==='image'?'image_url':field;
        const control=['title','description','category','image_url'].includes(name)?form.elements.namedItem(name):null;
        const summary=document.createElement('li');summary.textContent=message;panel.append(summary);
        if(!control)continue;
        const note=document.createElement('p');
        note.id='shop-oa-issue-'+i;note.dataset.oaIssue='';note.className='shop-setup-warning';note.textContent=message;
        const upload=field==='image'?form.querySelector('[data-do="upload-image"]'):null;
        (upload||control.closest('label'))?.insertAdjacentElement('afterend',note);
        for(const target of [control,upload].filter(Boolean)){
          target.dataset.oaInvalid='';target.setAttribute('aria-invalid','true');
          target.setAttribute('aria-describedby',[target.getAttribute('aria-describedby'),note.id].filter(Boolean).join(' '));
        }
      }
      panel.hidden=!issues.length;
      const reviewButton=form.querySelector('[data-oa-submit-review]');
      if(reviewButton)reviewButton.textContent=issues.length?'重新送審':'送出審核';
    }
    function edit(p={},oaUploadMode='') {
      if(!p.id&&atCapacity())throw new Error(`已達本方案 ${productLimit} 件商品上限，請先封存原商品再新增。`);
      const editor=content.querySelector('.shop-editor'); if(!editor) return;
      const chooseRedemption=redeemProductPlan()&&!p.id;
      editor.innerHTML=`<form data-form="product" class="shop-box" data-id="${esc(p.id||'')}" data-version="${p.version||0}"><h2>${p.id?'編輯':'新增'}商品</h2>${input('title','商品名稱 *',p.title,100)}${input('description','商品／服務說明',p.description,3000,true)}${imageInput('商品圖片',p.image_url)}${input('price','價格（NT$）*',p.price_cents===undefined?'':(p.price_cents/100),20,false,'number')}${input('shipping_fee','商品運費（NT$；0 免運，留白沿用店家運費）',p.shipping_fee_cents==null?'':p.shipping_fee_cents/100,20,false,'number')}<p class="shop-meta">同一家店每筆訂單計一次運費；本次選購商品運費設定不一致時，請統一設定後才能結帳。運費不折抵，新設定不影響舊訂單。</p>${select('redeem_type','點數折抵政策',canTransact()?[['none','不折抵'],['fixed','最多折抵指定點數'],['percent','最高折抵商品金額百分比'],['full','可全額折抵']]:[['none','不折抵']],p.redeem_type||'none')}${input('redeem_value','折抵上限（點數或百分比；不折抵／全額請填 0）',canTransact()?(p.redeem_value||0):0,10,false,'number')}${select('status','商品狀態',[['draft','草稿'],['active','上架'],...(p.id?[['archived','封存（不刪除紀錄）']]:[])],p.status||'active')}<div class="shop-row"><button class="primary">儲存商品</button><button type="button" data-do="cancel">取消</button></div></form>`;
      editor.scrollIntoView({block:'start',behavior:oaUploadMode==='full'?'instant':'smooth'});
      editor.querySelector('[name="description"]').closest('label').insertAdjacentHTML('beforebegin',select('category','商品分類',[['','未分類'],...categories.map(c=>[c,c])],p.category||''));
      editor.querySelector('[name="category"]').closest('label').insertAdjacentHTML('afterend',select('purchase_mode','銷售方式',canTransact()?[...(chooseRedemption?[['','請選擇銷售方式']]:[]),['in_store',redeemProductPlan()?'店內消費折抵':'限店內'],['online',redeemProductPlan()?'線上購買與折抵':'網購']]:[['in_store','限店內']],chooseRedemption?'':p.purchase_mode||'in_store'));
      if(redeemProductPlan()) {
        const redemption=editor.querySelector('[name="redeem_type"]');
        redemption.querySelector('[value="none"]').textContent='不折抵（僅限草稿）';
        if(chooseRedemption){redemption.insertAdjacentHTML('afterbegin','<option value="">請選擇折抵方式</option>');redemption.value='';}
        redemption.required=true;editor.querySelector('[name="purchase_mode"]').required=true;
        editor.querySelector('h2').insertAdjacentHTML('afterend',`<p class="shop-setup-warning" data-redeem-setup-note>${p.id&&p.redeem_type==='none'?'目前尚未設定購物金折抵。請選擇指定點數、百分比或全額折抵，再儲存上架。':chooseRedemption?'請自行選擇銷售方式與折抵方式，並填寫折抵上限；儲存後才會生效。':'折抵店家上架商品必須提供購物金折抵；不折抵僅可存草稿。'}${p.id&&p.purchase_mode==='in_store'?' 目前為店內消費折抵；如需網購，請改選「線上購買與折抵」後儲存。':''}</p>`);
      }
      if(!p.id)editor.querySelector('h2').insertAdjacentHTML('afterend','<button type="button" data-do="dm-import" class="primary">上傳 DM・AI 辨識建商品</button><p class="shop-meta">DM 送至 AI 擷取商品資料，先帶入表單、核對後再儲存。不自動上架。</p>');
      const form=editor.querySelector('form');
      form.dataset.requestKey=crypto.randomUUID();
      if(oaUploadMode)form.dataset.oaUpload=oaUploadMode;
      if(oaUploadMode==='pilot')form.elements.status.replaceChildren(new Option('草稿','draft'));
      editor.querySelector('[name="status"]').closest('label').insertAdjacentHTML('afterend',`<p class="shop-meta">${listingNotice}</p>`);
      if(canTransact()) {
        editor.querySelector('[name="status"]').closest('label').insertAdjacentHTML('afterend',onlineWarningBox('product'));
        void checkOnlineWarnings();
      }
      if(oaUploadMode==='full'){
        const status=form.elements.status;
        status.replaceChildren(new Option('草稿','draft'));
        status.closest('label').hidden=true;
        form.querySelector('.shop-row button.primary').textContent='儲存草稿';
        if(shop?.status==='active')form.querySelector('.shop-row').insertAdjacentHTML('beforeend','<button type="submit" data-oa-submit-review>送出審核</button>');
        form.querySelector('h2').insertAdjacentHTML('afterend','<ul class="shop-oa-review" data-oa-review-summary aria-label="審核補件項目" hidden></ul>');
        showOaDraftIssues(form,oaDraftIssues[p.id]);
      }
    }
    function onlineWarningBox(scope) {
      return `<div data-online-warning="${scope}" hidden><p role="alert" style="color:#b91c1c;font-weight:600"></p><button type="button" data-do="online-manage">前往網路訂單／收款設定</button>${scope==='product'?'<small>前往設定前請先儲存商品，以免遺失尚未儲存的編輯。</small>':''}</div>`;
    }
    let readinessPending;
    async function checkOnlineWarnings() {
      const boxes=[...content.querySelectorAll('[data-online-warning]')];
      const needed=box=>{
        const form=box.closest('[data-form="product"]');
        return box.dataset.onlineWarning==='catalog'?items.some(p=>p.purchase_mode==='online'&&p.status==='active'):form?.elements.purchase_mode?.value==='online'&&form?.elements.status?.value==='active';
      };
      const targets=boxes.filter(box=>{box.hidden=!needed(box);return !box.hidden;});
      if(!targets.length||!canTransact())return;
      const version=epoch,token=window.liff?.isLoggedIn?.()?window.liff.getAccessToken():'';
      const current=()=>version===epoch&&root.isConnected&&window.currentPage==='store-shop'&&token===window.liff?.getAccessToken?.();
      targets.forEach(box=>box.querySelector('p').textContent='正在確認網路訂單／收款設定…');
      try {
        if(!token)throw new Error('Missing identity');
        if(!readinessPending||readinessPending.token!==token||readinessPending.version!==version) {
          const pending={token,version};readinessPending=pending;
          pending.promise=(async()=>{
            const response=await fetch(`${base}/v1/store-commerce/settings${shop?.id?'?shop='+encodeURIComponent(shop.id):''}`,{headers:{Authorization:`Bearer ${token}`},cache:'no-store',signal:AbortSignal.timeout(10000)});
            const result=await response.json();
            if(!response.ok||!result.success||!result.settings)throw new Error('Settings unavailable');
            return checkoutWarning(result);
          })().finally(()=>{if(readinessPending===pending)readinessPending=null;});
        }
        const warning=await readinessPending.promise;
        if(!current())return;
        targets.forEach(box=>{if(content.contains(box)){box.hidden=!needed(box)||!warning;box.querySelector('p').textContent=warning;}});
      }catch{
        if(!current())return;
        targets.forEach(box=>{if(content.contains(box)){box.hidden=!needed(box);box.querySelector('p').textContent='無法確認網路訂單／收款設定，尚不能確認顧客可下單。請檢查連線並至收款設定確認，或重新開啟商品編輯。';}});
      }
    }
    async function run(job) {
      if(!storefrontActive())return;
      let requestVersion;
      try { const pending=job();requestVersion=epoch;await pending; } catch(error) { if(!storefrontActive()||(initialProductSession&&(!initialProductCurrent()||(requestVersion!==undefined&&requestVersion!==epoch))))return;alert.textContent=error.name==='TimeoutError'?'連線逾時；若剛儲存，請重新載入確認結果，勿連續重送。':error.message; }
    }
    root.onclick=event=>{
      const button=event.target.closest('[data-do]'); if(!button||!root.contains(button)||busy) return;
      void run(async()=>{
        switch(button.dataset.do) {
          case 'product-interest':
          case 'product-card': {
            if(standalone||!button.dataset.id||!initialProductCurrent())return;
            if(!window.MuseContacts?.ask)throw Error('聯繫功能尚未載入，請重新開啟商城後再試。');
            await window.MuseContacts.ask('product',button.dataset.id,button.dataset.do==='product-card'?'card':'interest');
            break;
          }
          case 'points-home':await pointsHome();break;
          case 'merchant-home':if(!canMerchantHome())throw new Error('請以具店家資格的帳號登入');merchantView=true;await pointsHome();break;
          case 'merchant-members':if(!canMerchantHome()||typeof window.initCustomersPage!=='function')throw new Error('聯絡人功能尚未就緒');++epoch;window.goPage('customers');break;
          case 'merchant-tutorial':if(typeof window.openTutorialCenter!=='function')throw new Error('操作教學尚未載入');window.openTutorialCenter('merchant');break;
          case 'merchant-inbox':if(standalone)location.assign(loginLink());else{++epoch;window.goPage('inbox');}break;
          case 'reward-units':await rewardUnits();break;
          case 'reward-unit':await rewardUnits(button.dataset.id);break;
          case 'points-view':await pointsHome(true);break;
          case 'point-reward':await openPointOperations('reward');break;
          case 'point-redeem':await openPointOperations('redeem');break;
          case 'point-operation': await openPointOperations();break;
          case 'venue-qr': await openVenueQrSettings(button);break;
          case 'exit': ++epoch; standalone?location.assign(new URL('index.html',location.href).href):window.goPage('home'); break;
          case 'list': exploreFilter='all';await list(); break;
          case 'search-category':await list('',content.querySelector('[name="q"]')?.value??listQuery,button.dataset.category);break;
          case 'explore-filter':await list('',listQuery,listCategory,button.dataset.filter);break;
          case 'explore-favorite':{
            const id=button.dataset.id;if(!isShopId(id))throw new Error('店家識別碼不正確');
            const ids=readFavorites(),saved=ids.includes(id);
            if(!saved&&ids.length>=50)throw new Error('本機最多收藏 50 家，請先取消部分收藏。');
            if(!writeFavorites(saved?ids.filter(value=>value!==id):[...ids,id]))throw new Error('此瀏覽器暫時無法儲存本機收藏。');
            paintExplore();break;
          }
          case 'discover':await discover({q:content.querySelector('[data-form="search"] [name="q"]')?.value||''},'');break;
          case 'discover-back':await discover(discovery,discovery.after);break;
          case 'discover-detail':await discoverDetail(button.dataset.id);break;
          case 'discover-next':await discover(discovery,button.dataset.cursor);break;
          case 'discover-category':await discover({...discoveryValues(),category:button.dataset.category});break;
          case 'find': exploreFilter='all';await list();content.querySelector('.shop-explore-view')?.scrollIntoView({block:'start'});break;
          case 'region': await list('',listQuery,listCategory,'all');alert.textContent='輸入地區或地址尋找好店。';content.querySelector('[name=q]').placeholder='輸入地區，例如：板橋';content.querySelector('[name=q]')?.focus();content.querySelector('[data-form=search]')?.scrollIntoView({block:'center'});break;
          case 'shopping': if(viewedShop)await view(viewedShop.id);else {await list();content.querySelector('.shop-section-title')?.scrollIntoView({block:'center'});}break;
          case 'mine':memberHome();break;
          case 'organization': window.ContractOrganization.member();break;
          case 'reward-applications': {
            if(standalone){location.assign(loginLink());break;}
            const version=epoch,owner=window.currentUserProfile?.userId;
            const isCurrent=()=>version===epoch&&root.isConnected&&window.currentPage==='store-shop'&&owner===window.currentUserProfile?.userId;
            const module=await import('./reward-applications.js?v=6&contract=11511&tabs=2&reviewNote=2&applicationEmail=1');
            if(isCurrent())await module.openRewardApplications({base,isCurrent});
            break;
          }
          case 'registration': {
            if(standalone){location.assign(loginLink());break;}
            const version=epoch;
            const module=await import('./store-registration-popup.js?v=3&region=1');
            const isCurrent=()=>version===epoch&&root.isConnected&&!standalone&&window.currentPage==='store-shop';
            if(isCurrent())module.openStoreRegistrationPopup({standalone,isCurrent});
            break;
          }
          case 'consumption-journal': {
            if(standalone){location.assign(loginLink());break;}
            const version=epoch,owner=window.currentUserProfile?.userId,token=window.liff?.getAccessToken?.();
            const isCurrent=()=>version===epoch&&root.isConnected&&window.currentPage==='store-shop'&&owner===window.currentUserProfile?.userId&&token===window.liff?.getAccessToken?.()&&!!window.liff?.isLoggedIn?.();
            const module=await import('./store-consumption-journal.js?v=1');
            if(isCurrent())module.openStoreConsumptionJournal({base,isCurrent,onPoints:()=>{void import('./store-history-popup.js?v=3').then(history=>{if(isCurrent())history.openStoreHistoryPopup({isCurrent});}).catch(()=>{if(isCurrent())alert.textContent='點數紀錄暫時無法開啟，請重試';});}});
            break;
          }
          case 'spending-history': {
            const version=epoch;
            const module=await import('./store-history-popup.js?v=3');
            const isCurrent=()=>version===epoch&&root.isConnected&&(standalone||window.currentPage==='store-shop');
            if(isCurrent())module.openStoreHistoryPopup({standalone,isCurrent});
            break;
          }
          case 'merchant-history': {
            const version=epoch,owner=window.currentUserProfile?.userId,role=window.userRole,token=window.liff?.getAccessToken?.();
            if(!merchantView||!canMerchantHome()||!token)throw new Error('請使用 LINE 登入店家帳號後查看收銀紀錄');
            const isCurrent=()=>version===epoch&&root.isConnected&&root.contains(button)&&window.currentPage==='store-shop'&&owner===window.currentUserProfile?.userId&&role===window.userRole&&token===window.liff?.getAccessToken?.()&&canMerchantHome();
            const module=await import('./store-history-popup.js?v=3');
            if(isCurrent())module.openStoreHistoryPopup({isCurrent,merchant:true});
            break;
          }
          case 'detail':detail(button.dataset.id);break;
          case 'tank-game': {
            if(standalone){location.assign(loginLink());break;}
            if(typeof window.openGameCenter!=='function')throw new Error('遊戲尚未載入，請重新整理後再試');
            window.openGameCenter();
            break;
          }
          case 'wallet': {
            if(standalone){location.assign(loginLink());break;}
            const version=epoch;
            const module=walletModule||await loadWalletModule();
            const isCurrent=()=>version===epoch&&root.isConnected&&(standalone||window.currentPage==='store-shop');
            if(isCurrent())module.openStoreWalletPopup({standalone,isCurrent});
            break;
          }
          case 'more-products': await moreProducts(button);break;
          case 'next': await list(button.dataset.id,button.dataset.query,button.dataset.category??listCategory); break;
          case 'category':
            if(button.dataset.scope==='shops') await list('',content.querySelector('[name="q"]')?.value??listQuery,button.dataset.category);
            else filterProducts(button.dataset.category);
            break;
          case 'view': await view(button.dataset.id); break;
          case 'muse': await openMuse(); break;
          case 'manage': await manage(); break;
          case 'store-registry-draft':
          case 'store-ai-draft': {
            const form=button.closest('[data-form="store"]'),version=epoch,owner=window.currentUserProfile?.userId,token=window.liff?.getAccessToken?.(),role=window.userRole;
            const isCurrent=()=>version===epoch&&root.isConnected&&form?.isConnected&&root.contains(form)&&!standalone&&window.currentPage==='store-shop'&&!busy&&canManage()&&role===window.userRole&&owner===window.currentUserProfile?.userId&&token===window.liff?.getAccessToken?.()&&!!window.liff?.isLoggedIn?.();
            const module=await import('./store-ai-draft.js?v=4');
            if(isCurrent())module.openStoreDraft({form,base,isCurrent,mode:button.dataset.do==='store-registry-draft'?'registry':'generate'});
            break;
          }
          case 'admin-stores': await adminStores(); break;
          case 'online-buy':
          case 'online-orders':
          case 'online-manage': {
            if(standalone||!window.liff?.isLoggedIn?.()){location.assign(loginLink(button.dataset.id,button.dataset.do==='online-buy'?button.dataset.productId||'':''));break;}
            if(button.dataset.do==='online-manage'&&!canTransact())throw new Error('收款與訂單管理僅開放管理員、店長');
            pageKind('commerce');
            const version=++epoch;alert.textContent='';
            const mode=button.dataset.do==='online-manage'?'merchant':button.dataset.do==='online-orders'?'orders':'checkout';
            const productId=button.dataset.productId||'';
            let selected=mode==='merchant'?{shop}:{};
            if(mode==='checkout'){
              if(productId){
                const result=await api('/products?id='+encodeURIComponent(productId)),p=result.products?.[0];
                if(!p||p.id!==productId||p.shop?.id!==button.dataset.id||(p.status!==undefined&&p.status!=='active')||p.purchase_mode!=='online'||p.shop.merchant_enabled===0)throw new Error('所選商品目前未開放網購或已更新，未改選其他商品，請返回商品詳情確認。');
                // /products?id only returns active products from an active eligible shop;
                // its lean public response intentionally omits status.
                selected={shop:p.shop,products:[{...p,status:'active'}]};
              }else selected=viewedShop?.id===button.dataset.id?{shop:viewedShop,products:viewedProducts}:await api(`?shop=${encodeURIComponent(button.dataset.id)}`);
            }
            const module=await import('./store-commerce.js?v=19&orderDetail=1');
            const isCurrent=()=>version===epoch&&(storefrontIsCurrent?storefrontActive():window.currentPage==='store-shop');
            if(storefrontIsCurrent&&!isCurrent())break;
            if(version===epoch){
              const checkout=module.mountCommerce(content,{base,prepareImage,mode,shop:selected.shop,products:selected.products,selectedProductId:productId,isCurrent});
              if(storefrontIsCurrent&&mode==='checkout'){
                const back=content.querySelector('[data-do="list"]');
                if(back){back.dataset.do='view';back.dataset.id=selected.shop.id;back.textContent='← 返回店面';}
              }
              await checkout;
            }
            break;
          }
          case 'sales': {
            if(!canTransact())throw new Error('業績查詢僅開放管理員、店長');
            pageKind('manage');
            const version=++epoch;alert.textContent='';
            content.innerHTML='<button type="button" data-do="manage">返回商城管理</button><p role="status">載入業績查詢…</p>';
            const module=await import('./store-shop-sales.js?v=2');
            if(version===epoch)await module.mountShopSales(content,api,()=>version===epoch);
            break;
          }
          case 'member-qr': {
            const id=button.dataset.id;
            if(standalone||!window.liff?.isLoggedIn?.()) {
              const url=new URL('https://liff.line.me/'+(window.DEFAULT_LIFF_ID||'1660923784-vViMTZ1y'));
              url.searchParams.set('memberProduct',id);location.assign(window.StoreInviteRoute?.withAttribution?.(url,sourceParams())||url.href);break;
            }
            const card=button.closest('article'),price=card?.querySelector('.shop-price');
            let target;
            if(price){
              let row=card.querySelector('.shop-price-qr-row');
              if(!row){
                row=document.createElement('div');row.className='shop-price-qr-row';
                price.before(row);
                const copy=document.createElement('div');copy.className='shop-price-copy';row.append(copy);copy.append(price);
                const policy=card.querySelector('.shop-product-policy')||card.querySelector('p.shop-meta');
                if(policy)copy.append(policy);
                const note=document.createElement('p');note.className='shop-inline-qr-note';
                note.textContent='限本人出示，勿轉傳；店家確認後才扣點。';copy.append(note);
                target=document.createElement('div');target.className='shop-inline-qr';row.append(target);
              }else target=row.querySelector('.shop-inline-qr');
              button.remove();
            }else target=button.parentElement;
            const version=epoch;
            const module=await import('./member-product-qr.js?v=2');
            if(storefrontActive()&&root.contains(target))await module.showMemberProductQr(target,id,()=>storefrontActive()&&root.isConnected&&version===epoch);
            break;
          }
          case 'dm-import': {
            const form=button.closest('form'),version=epoch,token=window.liff?.getAccessToken?.();
            const module=await import('./store-product-ocr.js?v=2');
            if(form.isConnected&&version===epoch&&token===window.liff?.getAccessToken?.())module.openProductDm(form,{base,prepareImage,isCurrent:()=>version===epoch&&root.isConnected&&window.currentPage==='store-shop'});
            break;
          }
          case 'new': edit(); break;
          case 'offer-prize':window.openVendorEnvelopeOffers(()=>button.isConnected,button.dataset.id);break;
          case 'edit': edit(items.find(p=>p.id===button.dataset.id)); break;
          case 'oa-new': edit({status:'draft'},'full'); break;
          case 'oa-edit': {
            const draft=items.find(p=>p.status==='draft'&&p.id===button.dataset.id);
            if(draft)edit(draft,'full');
            break;
          }
          case 'cancel': content.querySelector('.shop-editor').innerHTML=''; break;
          case 'upload-image': button.closest('.shop-image-field').querySelector('.shop-image-file').click(); break;
          case 'upload-cover-video': button.closest('.shop-image-field').querySelector('.shop-video-file').click(); break;
          case 'remove-cover-video': {
            const form=button.closest('[data-form="store"]');
            if(!form)break;
            setStoreCover(form,form.elements.image_url.value);
            pendingStoreCover(form,'影片已移除，封面圖片保留。請儲存店面後更新。','封面');
            form.querySelector('[data-image-save]').focus();
            break;
          }
          case 'copy': await navigator.clipboard.writeText(shopLink(button.dataset.id)); alert.textContent='已複製商城網址'; break;
          case 'share-store':
            if(standalone||!canManage()||!shop||shop.status!=='active')throw new Error('請先公開本人店面，再分享商城邀請');
            if(typeof window.showInviteLink!=='function')throw new Error('邀請功能尚未載入，請重新開啟商城');
            await window.showInviteLink('store');break;
        }
      });
    };
    let productUpload = null;
    root.onchange=event=>{
      const picker=event.target;
      if(picker.matches('[data-manage-shop]')){if(!managedShops.some(s=>s.id===picker.value))return;selectedManagementShop=picker.value;void run(()=>manage({openSingleProduct:fullOaProducts}));return;}
      if(picker.matches('[data-explore-sort]')){exploreSort=picker.value==='name'?'name':'recommended';paintExplore();return;}
      if(picker.closest('[data-form="product-search"]')&&['purchase_mode','redeem'].includes(picker.name)){void run(()=>discover(discoveryValues()));return;}
      if(picker.closest('[data-form="product"]')&&['purchase_mode','status'].includes(picker.name)){void checkOnlineWarnings();return;}
      if(picker.name==='image_url'&&picker.closest('[data-form="store"],[data-form="product"]')){
        if(busy)return;
        const form=picker.closest('form'),message='圖片網址已修改，尚未儲存。請核對預覽並儲存以更新公開圖片。';
        if(form.dataset.form==='store'){setStoreCover(form,picker.value);pendingStoreCover(form,message);}
        else{picker.closest('.shop-image-field').querySelector('.shop-upload-preview').innerHTML=photo(picker.value);pendingImage(form,message);}
        return;
      }
      if(!picker.matches('.shop-image-file,.shop-video-file')||busy) return;
      const file=picker.files?.[0]; if(!file) return;
      const field=picker.closest('.shop-image-field'),form=picker.closest('form');
      const status=field.querySelector('.shop-image-status');
      const productPhoto = form.dataset.form === 'product';
      const storeVideo = !productPhoto && picker.matches('.shop-video-file');
      const upload = productPhoto ? { form, token: window.liff?.getAccessToken?.(), submitter: null } : null;
      const currentProductForm = () => !upload || (root.isConnected && root.contains(form) &&
        window.liff?.isLoggedIn?.() && upload.token && window.liff.getAccessToken() === upload.token);
      const owner=window.currentUserProfile?.userId,actor=window.liff?.getAccessToken?.(),role=window.userRole,version=epoch,managedShop=selectedManagementShop;
      const currentStoreForm=()=>root.isConnected&&root.contains(form)&&window.currentPage==='store-shop'&&version===epoch&&
        selectedManagementShop===managedShop&&owner===window.currentUserProfile?.userId&&role===window.userRole&&canManage()&&actor&&window.liff?.isLoggedIn?.()&&actor===window.liff.getAccessToken();
      const currentUploadForm=productPhoto?currentProductForm:currentStoreForm;
      productUpload = upload;
      const saveButton = form.querySelector('.shop-row button.primary');
      const saveLabel = saveButton?.textContent;
      const controls = [...root.querySelectorAll('button,input,select,textarea')].filter(control => {
        if (!productPhoto || !form.contains(control)) return true;
        if (control === saveButton) return false;
        return control.matches('button, input[type=file], [name=image_url]');
      });
      const disabled=controls.map(control=>control.disabled);
      busy=true; controls.forEach(control=>control.disabled=true); alert.textContent=''; status.textContent=storeVideo?'讀取影片及產生縮圖中…':'處理圖片中…';
      void run(async()=>{
        try {
          const media=storeVideo?await import('./store-cover-video-upload.mjs?v=3'):null;
          if(storeVideo&&!currentStoreForm())return;
          const [prepared] = await Promise.all([storeVideo?media.prepareStoreVideoPoster(file,uploadFrame=>{
            if(!currentStoreForm())throw new Error('登入或頁面已變更');
            status.textContent='正在上傳影片並擷取第一個畫面…';
            return uploadFrame(base,actor,file);
          }):prepareImage(file, productPhoto), api('/manage',null,true)]);
          const data=storeVideo?prepared.poster:prepared;
          if (!currentUploadForm()) {if(productPhoto)throw new Error('登入或頁面已變更，請重新開啟商品');return;}
          if(typeof window.fetchAPI!=='function') throw new Error('上傳服務尚未就緒，請重新開啟商城');
          status.textContent=storeVideo?'上傳影片縮圖中…':productPhoto?'圖片上傳中，可繼續填寫商品資料。':'上傳圖片中…';
          const result=await window.fetchAPI('uploadImageToR2',{base64Image:data},true);
          if(!result?.success||!result.url) throw new Error(result?.error||'圖片上傳失敗，原圖保持不變，請重試');
          const uploaded=new URL(result.url);
          if(uploaded.protocol!=='https:'||uploaded.username||uploaded.password) throw new Error('上傳服務回傳的圖片網址無效');
          if (!currentUploadForm()) {if(productPhoto)throw new Error('登入或頁面已變更，請重新開啟商品');return;}
          if(!root.contains(form)) return;
          if(productPhoto){
            form.elements.image_url.value=uploaded.href;
            field.querySelector('.shop-upload-preview').innerHTML=photo(uploaded.href);
            pendingImage(form,'圖片已上傳，尚未儲存。請按下方「儲存商品並更新圖片」才會更新。');
          }else{
            let videoUrl=storeVideo?prepared.videoUrl:'';
            if(storeVideo&&!videoUrl){status.textContent='影片上傳中…';videoUrl=await media.uploadStoreCoverVideo(base,actor,file);}
            if(!currentStoreForm())return;
            setStoreCover(form,uploaded.href,videoUrl);
            pendingStoreCover(form,storeVideo?'影片與縮圖已上傳，尚未儲存。請按「儲存店面並更新影片」。':'圖片已上傳，尚未儲存。請按下方「儲存店面並更新圖片」才會更新。',storeVideo?'影片':'圖片');
            field.querySelector('[data-image-save]').scrollIntoView({block:'center'});
          }
        } catch(error) {
          if (upload) upload.submitter = null;
          if(!productPhoto&&!currentStoreForm())return;
          status.textContent=(storeVideo?'未更新影片：':'未更新圖片：')+error.message;
          throw error;
        } finally {
          if (upload && saveButton) saveButton.textContent = saveLabel;
          productUpload = null;
          busy=false; picker.value=''; controls.forEach((control,i)=>control.disabled=disabled[i]);
          if (upload?.submitter && currentProductForm()) {
            form.requestSubmit(upload.submitter);
          }
        }
      });
    };
    root.onsubmit=event=>{
      const form=event.target.closest('[data-form]'); if(!form) return; event.preventDefault();
      if (busy) {
        if (productUpload?.form === form) {
          productUpload.submitter = event.submitter || form.querySelector('.shop-row button.primary');
          form.querySelector('.shop-image-status').textContent = '已收到儲存要求，圖片上傳完成後會自動送出。';
          productUpload.submitter.textContent = '等待圖片上傳…';
        }
        return;
      }
      if(form.dataset.form==='store'&&form.elements.cover_video_url.value&&form.elements.image_url.value!==form.dataset.coverPreviewImage){
        setStoreCover(form,form.elements.image_url.value);
        pendingStoreCover(form,'圖片網址已修改並移除影片，尚未儲存。');
      }
      const data=Object.fromEntries(new FormData(form));
      if(form.dataset.form==='product-search'){void run(()=>discover(discoveryValues()));return;}
      if(form.dataset.form==='search') { void run(()=>list('',data.q,listCategory)); return; }
      if(form.dataset.form==='store'&&form.dataset.coverVideoChanged!=='1')delete data.cover_video_url;
      const pendingMedia=form.dataset.pendingCoverKind||'圖片';
      const currentStoreSave=form.dataset.form==='store'?cardSession(form):null;
      const oaFull=form.dataset.oaUpload==='full';
      const oaReview=oaFull&&event.submitter?.hasAttribute('data-oa-submit-review');
      if(oaReview)data.status='active';
      const oaActor=window.liff?.getAccessToken?.();
      const oaShop=selectedManagementShop;
      busy=true; alert.textContent=data.status==='active'?'AI 上架審核中…通過後才會公開，請稍候。':'儲存草稿／封存中…'; const buttons=[...root.querySelectorAll('button,input,select,textarea')]; const disabled=buttons.map(b=>b.disabled); buttons.forEach(b=>b.disabled=true);
      const hasPendingImage=!!form.querySelector('[data-image-pending]:not([hidden])');
      if(hasPendingImage)pendingImage(form,alert.textContent+' '+pendingMedia+'尚未儲存成功。');
      let formMessage=form.querySelector('[data-listing-status]');
      if(!formMessage){formMessage=document.createElement('p');formMessage.dataset.listingStatus='';formMessage.className='shop-meta';formMessage.setAttribute('role','status');formMessage.setAttribute('aria-live','polite');form.appendChild(formMessage);}
      formMessage.textContent=alert.textContent;
      const submit=event.submitter||form.querySelector('button.primary'),submitText=submit?.textContent;
      if(submit)submit.textContent=data.status==='active'?'AI 審核中…':'儲存中…';
      void run(async()=>{
        try {
          if(form.dataset.form==='store') {
            data.version=Number(form.dataset.version); const result=await api('/store',data);
            if(!currentStoreSave())return;
            setManagement(result); renderManage();
          } else {
            data.id=form.dataset.id; data.version=Number(form.dataset.version);
            data.request_key=form.dataset.requestKey;
            if(redeemProductPlan()&&data.status!=='archived'){
              if(!['in_store','online'].includes(data.purchase_mode))throw new Error('請選擇店內消費折抵或線上購買與折抵。');
              if(!['none','fixed','percent','full'].includes(data.redeem_type))throw new Error('請選擇購物金折抵方式與上限。');
              if(data.status==='active'&&data.redeem_type==='none')throw new Error('折抵店家上架商品必須提供購物金折抵；請選擇指定點數、百分比或全額折抵，或改為草稿保存。');
            }
            if(data.shipping_fee!==''&&!/^\d+(?:\.\d{1,2})?$/.test(data.shipping_fee))throw new Error('請填寫有效的商品運費，0 表示免運');
            if(data.purchase_mode==='online'&&data.shipping_fee==='')throw new Error('網購商品請填商品運費；免運請填 0');
            data.shipping_fee_cents=data.shipping_fee===''?null:Math.round(Number(data.shipping_fee)*100);delete data.shipping_fee;
            data.price_cents=Math.round(Number(data.price)*100); delete data.price;
            data.redeem_value=Number(data.redeem_value);
            const path=form.dataset.oaUpload?'/product?oa_upload=1':'/product';
            let result;
            const currentOaForm=()=>root.contains(form)&&window.currentPage==='store-shop'&&oaActor===window.liff?.getAccessToken?.()&&oaShop===selectedManagementShop;
            if(oaReview){
              const saved=await api(path,{...data,status:'draft'});
              if(!currentOaForm())return;
              const draft=saved.products.find(p=>p.id===saved.oa_product_id&&p.status==='draft');
              if(!draft)throw new Error('草稿版本無法確認，請重新開啟商品草稿');
              setManagement(saved);
              form.dataset.id=data.id=draft.id;
              form.dataset.version=data.version=draft.version;
            }
            result=form.dataset.oaUpload?await api(path,data):await api('/product',data);
            if(oaFull&&!currentOaForm())return;
            setManagement(result);
            if(form.dataset.oaUpload==='pilot'){
              const success=document.createElement('p');
              success.setAttribute('role','status');
              success.textContent='單件商品測試完成，草稿已儲存。';
              form.replaceWith(success);
            }else if(oaFull){
              renderFullOaProducts();
              if(!oaReview){
                const draft=items.find(p=>p.id===result.oa_product_id&&p.status==='draft');
                if(draft)edit(draft,'full');
              }
              alert.textContent=oaReview?'審核通過，商品已上架。':'商品草稿已儲存，可繼續編輯或送出審核。';
              return;
            }else renderManage();
          }
          alert.textContent=hasPendingImage?(data.status==='draft'?`${pendingMedia}已儲存為草稿，尚未公開；本次沒有扣除點數。`:`已儲存，${pendingMedia}已更新；本次沒有扣除點數。`):'已儲存；本次沒有扣除點數。';
          if(hasPendingImage&&form.dataset.form==='store')content.querySelector('[data-form="store"] .shop-image-status').textContent=data.status==='draft'?`${pendingMedia}已儲存為草稿，尚未公開。`:pendingMedia==='圖片'?'圖片已儲存；重新開啟店面與店家列表會顯示此圖。':`${pendingMedia}已儲存；重新開啟店面與店家列表會顯示更新內容。`;
        } catch(error){
          if(currentStoreSave&&!currentStoreSave())return;
          const original=items.find(p=>p.id===form.dataset.id);
          const reviewFailure=String(error.code||'').startsWith('LISTING_');
          if(oaReview&&reviewFailure){
            if(!root.contains(form)||window.currentPage!=='store-shop'||oaActor!==window.liff?.getAccessToken?.()||oaShop!==selectedManagementShop)return;
            const issues=Array.isArray(error.review?.issues)?error.review.issues:
              String(error.code).startsWith('LISTING_IMAGE_')?[{field:'image',reason:error.message}]:[];
            if(issues.length)oaDraftIssues[form.dataset.id]=issues;
            showOaDraftIssues(form,issues);
            formMessage.textContent=issues.length?'草稿已儲存。請修改標出的項目，再送出審核。':'草稿已儲存。'+error.message;
            alert.textContent=formMessage.textContent;
            formMessage.scrollIntoView({block:'center'});
            return;
          }
          formMessage.textContent=error.name==='TimeoutError'?'連線逾時；請重新載入確認結果，勿連續重送。':error.message+(reviewFailure?`。尚未儲存；${original?'銷售方式仍為「'+(original.purchase_mode==='online'?'網購':'限店內')+'」。':''}表單選項尚未生效，請補齊可核對的用途資料再送審。`:'');
          if(reviewFailure)error.message=formMessage.textContent;
          if(hasPendingImage)pendingImage(form,(error.name==='TimeoutError'||error instanceof TypeError?'儲存結果尚未確認，請重新開啟店面確認結果，勿連續重送。':reviewFailure?'尚未儲存，公開頁保留原內容。':'本次儲存未完成，請以重新載入的店面為準。')+formMessage.textContent+` 新${pendingMedia}與表單資料已保留。`);
          (hasPendingImage?form.querySelector('[data-image-save]'):formMessage).scrollIntoView({block:'center'});throw error;
        }
        finally { busy=false; if(submit)submit.textContent=oaReview&&form.querySelector('[data-oa-review-summary]:not([hidden])')?'重新送審':submitText;buttons.forEach((b,i)=>b.disabled=disabled[i]); }
      });
    };
    const id=initialShopId;
    if(storefrontIsCurrent){
      void run(async()=>{
        if(!isShopId(id))throw new Error('商城連結格式不正確');
        try {
          if (productId) {
            if (!/^[A-Za-z0-9-]{1,80}$/.test(productId)) throw Error('商品連結格式不正確');
            await discoverDetail(productId,id);
          } else {
            const opened = await view(id);
            if (onStoreReady && storefrontActive() && opened?.id === id && opened.status === 'active') {
              onStoreReady(id);
            }
          }
        }
        catch(error) { content.replaceChildren();throw error; }
      });
      return;
    }
    if(!standalone)root.querySelector('.shop-bar').insertAdjacentHTML('beforeend','<button data-do="online-orders" aria-label="我的網路訂單">我的<span class="ss-long">網路</span>訂單</button>');
    if(canAdmin())root.querySelector('.shop-bar').insertAdjacentHTML('beforeend','<button type="button" data-do="admin-stores" aria-label="管理員・店家列表">管理員<span class="ss-long">・店家列表</span></button>');
    void run(async()=>{
      if((standalone&&new URL(location.href).searchParams.has('shop'))||(!standalone&&section==='store')) {
        if(!isShopId(id))throw new Error('商城連結格式不正確，請向店家取得新的邀請網址');
      }
      if(!standalone&&section==='admin-stores') {
        await adminStores();
      }else if(!standalone&&section==='store') {
        const opened=await view(id);
        if(!initialProductCurrent())return;
        if(onStoreReady){
          if(!opened)return;
          if(opened.id!==id || opened.status!=='active'){
            content.replaceChildren();
            throw Error('這家店目前無法走訪，請返回棋盤選擇其他店家。');
          }
          onStoreReady(opened.id);
          return;
        }
        const params=window.readActmasterInitialParams?.()||sourceParams();
        if(initialPublicProductId||params.has('shopItem')){
          const selected=initialPublicProductId||params.get('shopItem');
          if(initialPublicProductId?typeof selected!=='string'||!/^[A-Za-z0-9-]{1,80}$/.test(selected):params.getAll('shopItem').length!==1||!isShopId(selected))throw new Error('所選商品連結格式不正確，請返回店家重新選擇。');
          const version=epoch,result=await api('/products?id='+encodeURIComponent(selected)),p=result.products?.[0];
          if(version!==epoch||!initialProductCurrent())return;
          if(!p||p.id!==selected||p.shop?.id!==id)throw new Error('所選商品不存在或不屬於本店，未改選其他商品。');
          viewedShop=p.shop;viewedProducts=[p];detail(p.id);
        }
      }else if(memberProduct&&!standalone) {
        const version=++epoch;
        const module=await import('./member-product-qr.js?v=2');
        if(version===epoch)await module.showMemberProductQr(content,memberProduct,()=>version===epoch);
      }else if((productId||qrToken)&&!standalone) {
        const version=++epoch;
        const module=await import('./shop-product-checkout.js?v=2');
        if(version===epoch)await module.mountProductCheckout(content,productId,()=>version===epoch,qrToken);
      }else if(!standalone&&section==='chat-vendor-venue-qr'){
        pageKind('commerce');
        content.innerHTML='<h2>廠商專區</h2><button type="button" data-do="venue-qr">到店收銀 QR</button>';
        await openVenueQrSettings(content.querySelector('[data-do="venue-qr"]'));
      }else if(!standalone&&['chat-vendor-orders','chat-vendor-transactions','chat-vendor-payment'].includes(section)){
        if(!['store','店長','admin','總管'].includes(String(window.userRole||'').trim().toLowerCase()))throw new Error('請使用雙向完整版或總管帳號登入');
        pageKind('commerce');
        const version=++epoch,module=await import('./store-commerce.js?v=19&orderDetail=1&sponsor=2');
        if(version===epoch)await module.mountCommerce(content,{base,prepareImage,mode:'merchant',vendorView:section.slice('chat-vendor-'.length),openVenueQr:openVenueQrSettings,isCurrent:()=>version===epoch&&window.currentPage==='store-shop'});
      }else if(!standalone&&['online-orders','online-manage'].includes(section)&&(window.readActmasterInitialParams?.()||sourceParams()).has('commerceOrder')){
        const params=window.readActmasterInitialParams?.()||sourceParams(), orderId=params.get('commerceOrder');
        if(params.getAll('commerceOrder').length!==1||!isShopId(orderId))throw new Error('訂單連結不正確');
        pageKind('commerce');
        const version=++epoch,mode=section==='online-manage'?'merchant':'orders';
        const requestedAction=mode==='merchant'&&params.getAll('commerceAction').length===1?params.get('commerceAction'):'';
        const module=await import('./store-commerce.js?v=19&orderDetail=1');
        if(version===epoch)await module.mountCommerce(content,{base,prepareImage,mode,orderId,requestedAction,isCurrent:()=>version===epoch&&window.currentPage==='store-shop'});
      }else if(!standalone&&section==='new-product'){
        await manage({openSingleProduct:true});
      }else if(!standalone&&['manage','sales','online-manage'].includes(section)){
        await manage();
        if(window.currentPage!=='store-shop'||!root.isConnected)return;
        if(section!=='manage'){
          if(!canTransact())throw new Error('業績與收款操作僅開放管理員、店長');
          const button=content.querySelector('[data-do="'+section+'"]');
          if(button)button.click();else alert.textContent='請先建立自己的店家資料。';
        }
      }else if(!standalone&&section==='online-orders'){
        memberHome();
        content.querySelector('[data-do="online-orders"]').click();
      }else if(!standalone&&section==='cashier'){memberHome();await openPointOperations();}
      else if(!standalone&&section==='mine'){
        memberHome();
        if(applicationReview){
          if(!canAdmin())throw new Error('請使用平台管理員帳號登入後查看此申請');
          const version=epoch,owner=window.currentUserProfile?.userId,token=window.liff?.getAccessToken?.();
          const isCurrent=()=>version===epoch&&root.isConnected&&window.currentPage==='store-shop'&&canAdmin()&&owner===window.currentUserProfile?.userId&&token===window.liff?.getAccessToken?.();
          const module=await import('./reward-applications.js?v=6&contract=11511&tabs=2&reviewNote=2&applicationEmail=1');
          if(isCurrent())await module.openRewardApplications({base,admin:true,kind:applicationReview.kind,applicationId:applicationReview.applicationId,isCurrent});
        }
      }
      else if(!standalone&&section==='discovery')await discover();
      else if(!standalone&&['partners','list'].includes(section))await list('','',categories.includes(initialCategory)?initialCategory:'');
      else if(!standalone&&section==='point-history'){
        memberHome();
        root.querySelector('.shop-bottom-nav [data-do="spending-history"]').click();
      }
      else await (id?view(id):pointsHome());
      if(!standalone&&!['cashier','partners','list'].includes(section)){
        const warm=()=>{if(root.isConnected&&window.currentPage==='store-shop')void loadWalletModule().then(module=>module.prepareStoreWalletQr()).catch(()=>{});};
        if(window.requestIdleCallback)window.requestIdleCallback(warm,{timeout:1000});else setTimeout(warm,50);
      }
    });
  }
  window.StoreShop={mount,supportsPublicProductTarget:true};
  const root=document.getElementById('public-store-shop'); if(root) mount(root,true);
})();
