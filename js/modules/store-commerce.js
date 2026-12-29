// Loaded only after opening online checkout/settings/orders, never on login.
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=c=>'NT$ '+(Number(c)/100).toLocaleString('zh-TW');
const paymentText={pending:'待匯款',reported:'已回報／待核帳',paid:'已收款',cancelled:'已取消'};
const isCard=order=>order?.payment_method==='SHOPLINE';
const paymentLabel=order=>isCard(order)&&order.payment_status==='pending'?'待信用卡付款':paymentText[order.payment_status];
const transactionText={creating:'待查核',created:'待付款',processing:'付款處理中',expired:'已逾期',paid:'已收款'};
const shippingText={unfulfilled:'未出貨',shipped:'已出貨',completed:'已完成'};
const carrierText={POST:'中華郵政',FAMILY:'全家店到店',SEVEN:'7-11 店到店',PICKUP:'到店取貨'};
const pickupOrder=o=>o.snapshot?.customer?.carrier==='PICKUP';
const fulfillmentText=o=>pickupOrder(o)?({unfulfilled:'待備貨',shipped:'待取貨',completed:'已取貨'}[o.fulfillment_status]||o.fulfillment_status):(shippingText[o.fulfillment_status]||o.fulfillment_status);
const pointText={none:'未使用點數',pending:'扣點處理中',debited:'已扣點',failed:'未扣點／訂單已取消',unknown:'扣點結果待查核',refunding:'退點處理中',refunded:'已退點',refund_unknown:'退點結果待查核'};
const field=(name,label,value='',type='text',max=200,attrs='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" maxlength="${max}" ${attrs} ${type==='number'?'min="0" step="0.01"':''}></label>`;
function receipt(s) {
  const pickup=s.customer?.carrier==='PICKUP';
  const currentRule=s.shipping_rule_version===2;
  const oldFee=Number.isSafeInteger(s.legacy_shipping_fee_cents)?money(s.legacy_shipping_fee_cents):'金額未提供';
  return `<h3>${esc(s.shop_name)}</h3>${s.items.map(i=>`<p>${esc(i.title)} × ${i.quantity}　${money(i.line_total_cents)}${!currentRule&&!pickup&&i.shipping_fee_cents!=null?`<br>本商品運費 ${money(i.shipping_fee_cents)} × ${i.quantity} = ${money(i.line_shipping_fee_cents)}`:''}</p>`).join('')}${pickup?'<p>到店取貨，運費 NT$ 0。</p>':currentRule?'<p>同一家店每筆訂單計一次運費。</p>':s.items.some(i=>Object.hasOwn(i,'shipping_fee_cents')&&i.shipping_fee_cents==null)?`<p>未獨立設定商品：沿用舊店家運費 ${oldFee}（本單計一次）</p>`:''}<p>商品 ${money(s.subtotal_cents)}／運費 ${money(s.shipping_fee_cents)}${s.points_used?`<br>購物金折抵 ${esc(s.points_used)} 點（${money(s.points_used*100)}）`:''}<br><strong>${s.payment_method==='SHOPLINE'?'應付金額':'應匯款'} ${money(s.total_cents)}</strong>${s.total_cents===0?'（無須匯款）':''}</p>`;
}
const deliveryAddress=c=>[c.postal_code,c.city,c.district,c.address].filter(Boolean).join(' ');
const deliverySummary=c=>`${esc(carrierText[c.carrier]||c.carrier)}：${esc(c.carrier==='POST'?deliveryAddress(c):c.store_info)}`;
function buyerDetails(s){return s.buyer?`<p>購買人：${esc(s.buyer.name)}<br>手機：${esc(s.buyer.phone)}${s.buyer.email?`<br>Email：${esc(s.buyer.email)}`:''}</p>`:'';}
function bank(s) {return `<p>收款店家：${esc(s.shop_name)}<br>${esc(s.bank.name)}（${esc(s.bank.code)}）<br>戶名：${esc(s.bank.holder)}<br>帳號：${esc(s.bank.account)}</p>`;}
export async function mountCommerce(host,{base,prepareImage,mode,shop,products=[],selectedProductId='',orderId='',requestedAction='',vendorView='',openVenueQr,isCurrent}) {
  products=products.filter(p=>p.shop_id===shop?.id&&p.purchase_mode==='online'&&p.status==='active'&&(!selectedProductId||p.id===selectedProductId));
  const token=window.liff?.isLoggedIn?.()?window.liff.getAccessToken():'';
  if(!token)throw new Error('請從 LINE 登入後的店家商城開啟線上購物');
  const current=()=>isCurrent()&&host.isConnected&&window.liff?.getAccessToken?.()===token;
  if(!document.getElementById('store-commerce-css')){
    const link=document.createElement('link');link.id='store-commerce-css';link.rel='stylesheet';link.href=new URL('../../css/store-commerce.css?v=2',import.meta.url).href;document.head.append(link);
  }
  host.innerHTML='<button type="button" data-do="manage">返回商城管理</button><section class="commerce-panel"><p role="status">載入線上商城…</p></section>';
  if(vendorView)host.querySelector('button').remove();
  if(mode!=='merchant'){host.querySelector('button').dataset.do='list';host.querySelector('button').textContent='返回店家列表';}
  const panel=host.querySelector('.commerce-panel');let busy=false,epoch=0,config,quoted,input,orders=[],page=0,sameRecipient=true,savedBuyerProfile=null,pointsEnabled=false,placedView=false,selectedShop='';
  let shopline,cardMethods=['REMITTANCE'],orderSearch='',orderStatus='';
  const prizeButtons='<button type="button" data-commerce="envelope-offers">紅包獎項專區</button><button type="button" data-commerce="envelope-winners">紅包中獎名單</button>';
  const vendorTabs=()=>`<header class="commerce-vendor-header"><h2>廠商專區</h2><p>${esc(shopline?.shop_name||'')}</p><nav class="shop-row commerce-vendor-tabs" aria-label="廠商專區">${[['orders','訂單維護'],['transactions','交易紀錄'],['payment','個別金流設定']].map(([key,label])=>`<button type="button" data-commerce="vendor-${key}" aria-pressed="${vendorView===key}">${label}</button>`).join('')}${openVenueQr?'<button type="button" data-commerce="venue-qr" aria-haspopup="dialog">到店收銀 QR</button>':''}${prizeButtons}</nav></header>`;
  function paint(html){if(current())panel.innerHTML=`${vendorView?vendorTabs():''}${vendorView?'':`<p class="shop-notice">各店自行收款。${pointsEnabled?'購物金依商品上限折抵，運費不折抵；':'本次未開放線上點數折抵；'}應付金額依所選方式直接付給店家。</p>`}<p class="commerce-error" role="alert"></p>${html}`;}
  function error(e){if(current()){const el=panel.querySelector('.commerce-error');if(el){el.textContent=e.message;el.scrollIntoView({block:'center'});}}}
  const steps=active=>{
    const card=cardMethods.includes('SHOPLINE')||isCard(orders[0]);
    return `<ol class="commerce-steps" aria-label="購買流程">${['選購／收件','核對後下單扣點',card?'付款':'匯款／回報',card?'店家確認出貨':'店家核帳出貨'].map((s,i)=>`<li ${i===active?'aria-current="step"':''}>${i+1}. ${s}</li>`).join('')}</ol>`;
  };
  function reveal(selector){panel.querySelector(selector)?.scrollIntoView({behavior:'smooth',block:'start'});}
  async function api(path,data) {
    if(!current())throw new Error('登入身分或頁面已改變，請重新開啟');
    const scoped=mode==='merchant'&&selectedShop&&(/^\/settings(?:\?|$)/.test(path)||/^\/orders(?:[/?]|$)/.test(path));
    const target=path+(scoped?(path.includes('?')?'&':'?')+'shop='+encodeURIComponent(selectedShop):'');
    const response=await fetch(`${base}/v1/store-commerce${target}`,{method:data?'POST':'GET',headers:{Authorization:`Bearer ${token}`,...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(15000)});
    const result=await response.json();if(!current())throw new Error('登入身分或頁面已改變，請重新開啟');
    if(!response.ok||!result.success){const error=new Error(result.error||'線上商城暫時無法使用');error.status=response.status;throw error;}return result;
  }

  async function run(job) {
    if(busy)return;busy=true;const controls=[...panel.querySelectorAll('button,input,select')],disabled=controls.map(c=>c.disabled);controls.forEach(c=>c.disabled=true);
    try{await job();}catch(e){error(e);}finally{busy=false;controls.forEach((c,i)=>c.disabled=disabled[i]);panel.querySelector('[data-commerce-form="quote"]')?.dispatchEvent(new Event('input'));}
  }
  function shoplineForm(settings) {
    shopline=settings;
    const storeUrl=settings.public_store_url;
    const callback=new URL('/v1/store-commerce/shopline/notify',base).href;
    const options=[['production','正式'],['sandbox','沙盒']].map(([key,label])=>`<option value="${key}" ${settings.environment===key?'selected':''}>${label}</option>`).join('');
    paint(`<h3>SHOPLINE Payments</h3><p>${settings.checkout_enabled?'本店信用卡結帳已開啟。':settings.setup_available?'目前未開放本店信用卡結帳，可先儲存串接資料。':'系統尚未開通金鑰儲存，請稍後再設定。'}</p>
      <div class="shop-box">${storeUrl?`<label>店面網址（分享／金流送審）<input data-vendor-copy="store" value="${esc(storeUrl)}" readonly></label><button type="button" data-commerce="copy-store">複製店面網址</button>`:'<p>店面公開後，這裡會顯示可分享與送審的網址。</p>'}
      <label>付款通知網址<input data-vendor-copy="callback" value="${esc(callback)}" readonly></label><button type="button" data-commerce="copy-callback">複製通知網址</button></div>
      <form data-commerce-form="shopline" class="shop-box"><fieldset ${settings.setup_available?'':'disabled'}><legend>個別特店資料</legend>
      <label>環境<select name="environment">${options}</select></label>
      ${field('merchant_id','特店代號（Merchant ID）',settings.merchant_id,'text',32,'required autocomplete="off"')}
      ${field('api_key','API Key','','password',256,'autocomplete="new-password"')}
      ${field('sign_key','Sign Key','','password',256,'autocomplete="new-password"')}
      <p>${settings.key_configured?'已儲存金鑰。保留原代號和環境時，金鑰可留白。':'首次儲存請填寫兩組金鑰。'}</p>
      <label class="commerce-check"><input type="checkbox" name="enable_card" ${settings.enabled?'checked':''}>允許本店使用信用卡結帳</label>
      <button class="primary">儲存本店金流</button></fieldset></form>
      <button type="button" data-commerce="settings">匯款／運費設定</button>`);
  }
  async function listTransactions(next=0) {
    const result=await api('/shopline/transactions?page='+next);
    page=next;
    const list=result.transactions.map(row=>`<li class="shop-sale-row"><div class="shop-sale-heading"><strong>${esc(transactionText[row.state])}</strong><span>${money(row.total_cents)}</span></div>
      <p>訂單 ${esc(row.order_id)}<br>金流交易 ${esc(row.trade_id||'尚未取得')} ／ ${row.environment==='sandbox'?'沙盒':'正式'}</p>
      <time>${esc(new Date(row.updated_at).toLocaleString('zh-TW'))}</time>
      <button type="button" data-commerce="transaction-order" data-order-id="${esc(row.order_id)}">查看訂單</button></li>`).join('');
    paint(`<h3>信用卡交易紀錄</h3>${list?`<ul class="shop-sales-list commerce-transactions">${list}</ul>`:'<p>目前沒有信用卡交易。</p>'}<div class="shop-row">${next?'<button data-commerce="transaction-prev">上一頁</button>':''}${result.has_more?'<button data-commerce="transaction-next">下一頁</button>':''}</div>`);
  }
  async function changeVendorView(next) {
    vendorView=next;
    orderId='';
    if(next==='payment')shoplineForm((await api('/shopline/settings')).settings);
    else if(next==='transactions')await listTransactions();
    else await listOrders();
  }
  function orderFilter() {
    const statuses=[['','全部訂單'],['pending','待付款'],['reported','待核帳'],['paid','已收款'],['cancelled','已取消']];
    return `<form data-commerce-form="filter" class="commerce-order-filter">${field('q','搜尋訂單',orderSearch,'search',80,'placeholder="單號、姓名、手機或商品"')}
      <label>付款狀態<select name="status">${statuses.map(([value,label])=>`<option value="${value}" ${orderStatus===value?'selected':''}>${label}</option>`).join('')}</select></label>
      <button type="submit">搜尋</button></form>`;
  }
  function paintOrderEmail(box,settings) {
    box.innerHTML=`<form data-commerce-form="order-email" data-version="${settings.version}">
      ${field('email','成交通知 Email（選填）',settings.email,'email',254,'autocomplete="email" aria-describedby="vendor-order-email-help"')}
      <p class="shop-meta" id="vendor-order-email-help">訂單確認付款後會寄到此信箱。留空並儲存即可停寄。</p>
      <button class="primary" type="submit">儲存通知信箱</button>
      <p class="shop-meta" role="status"></p></form>`;
  }
  async function loadOrderEmail(box) {
    try {
      const {settings}=await api('/order-email/settings');
      if(current()&&box.isConnected)paintOrderEmail(box,settings);
    } catch {
      if(current()&&box.isConnected)box.textContent='暫時無法讀取成交通知設定，請按「重新整理」再試。';
    }
  }
  async function goToPayment(order) {
    const result=await api('/shopline/start',{order_id:order.id});
    if(result.checkout_url){location.assign(result.checkout_url);return;}
    if(placedView){
      const refreshed=await api('/orders/detail?order_id='+encodeURIComponent(order.id));
      showPlaced(refreshed.order);
    }else await listOrders(page);
    if(result.state==='expired')throw Error('付款已逾期，可取消這筆訂單並退回原折抵點數。');
    if(result.state==='processing')throw Error('付款處理中，請稍後重新查詢原訂單。');
  }
  function bindBankScan(form){
    const picker=form.querySelector('[data-bank-file]'),choose=form.querySelector('[data-bank-choose]');
    const status=form.querySelector('[data-bank-state]'),apply=form.querySelector('[data-bank-apply]');
    const cancel=form.querySelector('[data-bank-cancel]'),progress=form.querySelector('progress');
    const review=form.querySelector('[data-bank-review]');
    const labels={bank_name:'銀行名稱',bank_code:'銀行代碼',bank_holder:'戶名',bank_account:'帳號'};
    const keys=Object.keys(labels),fieldFor=k=>form.elements.namedItem(k);
    const values=()=>keys.map(k=>fieldFor(k).value);
    const valid=()=>current()&&form.isConnected&&panel.contains(form);
    let draft=null,controller=null;
    function resetScan(){
      controller=null;draft=null;
      review.replaceChildren();review.hidden=true;
      choose.disabled=false;progress.hidden=apply.hidden=cancel.hidden=true;
      delete form.dataset.scanning;
      form.querySelector('button.primary').disabled=false;
    }
    function fill(){
      if(!draft||!valid())return;
      const holder=review.querySelector('[data-holder-draft]');
      if(holder)draft.bank_holder=holder.value.trim();
      const missing=keys.filter(k=>!draft[k]).map(k=>labels[k]);
      for(const k of keys)fieldFor(k).value=draft[k];
      resetScan();
      status.textContent=(missing.length?'請補填'+missing.join('、')+'。':'已帶入收款資料。')+'請逐碼核對帳號，按「儲存本店設定」才會生效。';
      fieldFor('bank_account').scrollIntoView({block:'nearest'});
    }
    choose.onclick=()=>{if(valid())picker.click();};
    cancel.onclick=()=>{controller?.abort();resetScan();status.textContent='已取消，原欄位未變更。';};
    apply.onclick=fill;
    picker.onchange=async()=>{
      const file=picker.files?.[0];picker.value='';
      if(!file||!valid()||busy||controller)return;
      resetScan();
      const task=controller=new AbortController(),active=()=>controller===task&&valid();
      choose.disabled=true;cancel.hidden=progress.hidden=false;form.dataset.scanning='1';
      form.querySelector('button.primary').disabled=true;
      status.textContent='正在處理圖片…';
      const timer=setTimeout(()=>task.abort(),82000);
      try{
        const {prepareBankScan,reviewAccount}=await import('./bank-scan.mjs?v=3');
        if(!active())return;
        const scan=await prepareBankScan(file,task.signal);
        const {base64Image}=scan;
        if(!active())return;
        status.textContent='正在辨識帳號與戶名，請稍候…';
        const response=await fetch(base+'/v1/store-shop/bank-ocr',{method:'POST',cache:'no-store',
          headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
          body:JSON.stringify({base64Image}),signal:task.signal});
        const data=await response.json();
        if(!active())return;
        if(!response.ok||!data.success)throw Error(data.error||'無法辨識，請換一張清楚的圖片。');
        draft=reviewAccount(data.draft,scan);
        const photo=document.createElement('img');
        photo.src=base64Image;photo.alt='上傳的收款資料，請對照下方欄位';
        photo.style.cssText='display:block;width:100%;height:auto;object-fit:contain;max-height:42vh';
        review.append(photo);
        const account=draft.bank_account;
        for(const key of keys){
          const line=document.createElement('div');
          line.style.overflowWrap='anywhere';
          line.textContent=labels[key]+'　'+(draft[key]||'未辨識，請補填');
          if(key==='bank_account'&&scan.table)line.textContent='局號 '+account.slice(0,7)+' ＋ 帳號 '+account.slice(7)+'（共 14 碼）';
          if(key==='bank_holder'&&scan.table){
            const conflict=scan.holder&&data.draft.bank_holder&&scan.holder!==data.draft.bank_holder.replace(/\s/g,'');
            const label=document.createElement('label');
            label.textContent=conflict?'戶名辨識結果不一致，請核對存摺後修正':'收款戶名（可修正）';
            const input=document.createElement('input');
            input.dataset.holderDraft='';
            input.autocomplete='off';
            input.maxLength=80;
            input.placeholder='未辨識，請填入存摺戶名';
            input.value=draft.bank_holder;
            label.append(input);
            line.replaceChildren(label);
          }
          review.append(line);
        }
        const replace=values().some(Boolean);
        status.textContent='請對照原圖，逐碼核對後再帶入。'+(replace?'帶入會替換四個收款欄位，未辨識的欄位會清空。':'');
        progress.hidden=true;review.hidden=false;
        apply.textContent=replace?'帶入並替換':'確認帶入';
        apply.hidden=cancel.hidden=false;
      }catch(e){
        if(!active())return;
        resetScan();
        status.textContent=task.signal.aborted?'辨識逾時，請重試或手動填寫。':e.name==='Error'?e.message:'辨識連線失敗，請重試或手動填寫。';
      }finally{clearTimeout(timer);}
    };
  }
  function settingsForm(result) {
    config=result.settings;
    paint(`<nav class="shop-row"><button data-commerce="settings">收款／寄送設定</button><button data-commerce="orders">網路訂單</button>${['admin','full'].includes(result.cooperation_plan?.id)&&shop?.status==='active'&&!vendorView?prizeButtons:''}</nav><h2>本店收款與寄送</h2>${result.release_enabled?'':'<p class="shop-notice">系統尚未開放線上交易。可先儲存設定，不會開始收款。</p>'}<form data-commerce-form="settings" class="shop-box"><label>開放匯款下單<select name="enabled"><option value="false">關閉</option><option value="true" ${config.enabled?'selected':''}>開啟（仍受系統開關限制）</option></select></label>${prepareImage?`<section class="shop-box" data-bank-scan><strong>存摺或帳戶截圖</strong><small>圖片會送交 OpenAI 辨識。請只保留銀行、戶名和帳號，遮住餘額及其他個資。支援 JPG、PNG、WebP，限 10 MB。</small><input type="file" accept="image/jpeg,image/png,image/webp" hidden data-bank-file aria-label="選擇帳戶圖片"><div data-bank-review hidden></div><div class="shop-row"><button type="button" data-bank-choose>上傳圖片辨識帳號</button><button type="button" data-bank-apply hidden>帶入並替換</button><button type="button" data-bank-cancel hidden>取消</button></div><progress aria-label="辨識進度" hidden></progress><p role="status" data-bank-state>辨識後請逐碼核對，確認再儲存。</p></section>`:''}${field('bank_name','銀行名稱',config.bank_name,'text',60)}${field('bank_code','銀行代碼（三碼）',config.bank_code,'text',3)}${field('bank_holder','收款戶名',config.bank_holder,'text',80)}${field('bank_account','本店銀行帳號',config.bank_account,'text',24)}${field('fee','未設定商品的店家運費（每筆元）',config.shipping_fee_cents/100,'number')}${field('free','未設定商品的免運門檻（元；0 不設定）',config.free_shipping_cents/100,'number')}<p>同一家店每筆訂單計一次運費；若本次選購商品運費設定不一致，需由店家確認統一。未設定的商品沿用店家運費與免運門檻。</p><p>支援郵寄地址或手填超商門市。收款資料會保存於新訂單，修改設定不改變舊訂單的收款帳號。</p><button class="primary">儲存本店設定</button></form>`);
    if(prepareImage&&current())bindBankScan(panel.querySelector('[data-commerce-form="settings"]'));
  }
  async function listOrders(next=0) {
    placedView=false;
    if(orderId){
      const serial=++epoch,merchant=mode==='merchant';
      const result=await api(`/orders/detail?scope=${merchant?'merchant':'buyer'}&order_id=${encodeURIComponent(orderId)}`);
      if(serial!==epoch||!current())return;
      const order=result.order;
      orders=[order];
      selectedShop=merchant?order.shop_id:'';
      const status=order.payment_status==='cancelled'?'已取消':fulfillmentText(order);
      const note=merchant&&requestedAction==='ship'&&(order.payment_status!=='paid'||order.fulfillment_status!=='unfulfilled')
        ?'<p>已確認收款且尚未出貨的訂單才可標記出貨。</p>'
        :merchant&&requestedAction==='cancel'&&!merchantMayCancel(order)?`<p>${isCard(order)?'信用卡已付款或仍在處理的訂單請先查詢原交易。':'僅可直接取消未回報匯款、未出貨且未折抵購物金的訂單。'}</p>`:'';
      paint(`<h2>出貨狀況</h2><button data-commerce="orders">更新狀態</button>
        <section class="shop-box"><h3>${esc(order.snapshot.shop_name)}</h3><p>訂單 ${esc(order.id)}</p>
        <p><strong>${esc(status)}</strong> · ${esc(paymentLabel(order))}</p>
        ${order.tracking_number?`<p>物流編號 ${esc(order.tracking_number)}</p>`:''}
        ${order.shipped_at?`<p>${pickupOrder(order)?'備妥時間':'出貨時間'} ${esc(new Date(order.shipped_at).toLocaleString('zh-TW'))}</p>`:''}
        ${note}${actionForm(order,0)}
        <details><summary>訂單明細</summary>${receipt(order.snapshot)}
        ${!isCard(order)&&!merchant&&order.total_cents>0&&order.payment_status==='pending'&&['none','debited'].includes(order.points_status)?bank(order.snapshot):''}</details></section>`);
      if(requestedAction==='ship')panel.querySelector('[data-action="ship"] input, [data-action="ship"] button')?.focus();
      if(requestedAction==='cancel')panel.querySelector('[data-commerce="cancel-merchant"]')?.focus();
      requestedAction='';
      return;
    }
    if(mode!=='merchant') {
      const profile=await window.liff.getProfile();if(!current())return;
      const pendingStorage='store-commerce-pending:'+profile.userId;
      const pending=JSON.parse(localStorage.getItem(pendingStorage)||'null');
      if(pending){const recovered=await api('/orders/lookup?request_key='+encodeURIComponent(pending.id));if(recovered.order)localStorage.removeItem(pendingStorage);}
    }
    const serial=++epoch;const result=await api(`/orders?scope=${mode==='merchant'?'merchant':'buyer'}&page=${next}${vendorView?'&q='+encodeURIComponent(orderSearch)+'&status='+encodeURIComponent(orderStatus):''}`);if(serial!==epoch||!current())return;
    orders=result.orders;page=next;
    paint(`${mode==='merchant'?'<button data-commerce="settings">返回收款設定</button>':''}<h2>${mode==='merchant'?'本店網路訂單':'我的網路訂單'}</h2>${vendorView?orderFilter():''}<button data-commerce="orders">重新整理</button><div class="shop-sales-list">${orders.map((o,i)=>`<section class="shop-sale-row"><div class="shop-sale-heading"><strong>${esc(o.snapshot.shop_name)}</strong><span>${esc(paymentLabel(o))}／${esc(fulfillmentText(o))}</span></div><p>購買者：${esc(o.snapshot.buyer_name||'未提供姓名')}<br>收件人：${esc(o.snapshot.customer.name)}　${money(o.total_cents)}${o.snapshot.points_used?`<br>購物金：${esc(pointText[o.points_status]||'結果待查核')}`:''}</p><time>${esc(new Date(o.created_at).toLocaleString('zh-TW'))}</time><details><summary>訂單內容與處理</summary>${receipt(o.snapshot)}${buyerDetails(o.snapshot)}<p>訂單：${esc(o.id)}<br>電話：${esc(o.snapshot.customer.phone)}<br>${esc(carrierText[o.snapshot.customer.carrier])}：${esc(o.snapshot.customer.carrier==='POST'?deliveryAddress(o.snapshot.customer):o.snapshot.customer.store_info)}<br>備註：${esc(o.snapshot.customer.note)}</p>${!isCard(o)&&(!o.snapshot.points_used||o.points_status==='debited')&&o.total_cents>0?bank(o.snapshot):''}${o.remittance_last5?`<p>回報末五碼：${esc(o.remittance_last5)}</p>`:''}${o.tracking_number?`<p>物流編號：${esc(o.tracking_number)}</p>`:''}${actionForm(o,i)}</details></section>`).join('')||'<p>目前沒有訂單。</p>'}</div><div class="shop-row">${page?'<button data-commerce="prev">上一頁</button>':''}${result.has_more?'<button data-commerce="next">下一頁</button>':''}</div>`);
    if(vendorView==='orders'){
      const box=document.createElement('section');
      box.className='shop-box';
      box.textContent='載入成交通知設定…';
      panel.querySelector('.commerce-order-filter').before(box);
      void loadOrderEmail(box);
    }
  }
  const merchantMayCancel=o=>o.payment_status==='pending'&&o.fulfillment_status==='unfulfilled'&&(o.points_status==='none'||isCard(o)&&o.points_status==='debited');
  function actionForm(o,index) {
    if(!['none','debited'].includes(o.points_status||'none'))return `<p>購物金：${esc(pointText[o.points_status]||'結果待查核')}。請查核原訂單，不要再次付款、扣點或退點。</p>${['pending','unknown','refunding','refund_unknown'].includes(o.points_status)?`<button data-commerce="reconcile" data-index="${index}">查核原交易結果（不重新扣點）</button>`:''}`;
    let action='',html='',label='';
    if(mode==='merchant') {
      if(o.payment_status==='reported'){action='verify_remittance';html=field('received','實際入帳金額（元）','','number')+'<label><input type="checkbox" name="confirmed" required>我已查核銀行入帳，不是僅依買家截圖或末五碼認定。</label>';label='確認收款';}
      else if(o.payment_status==='paid'&&o.fulfillment_status==='unfulfilled'){action='ship';html=pickupOrder(o)?'<p>商品備妥後才確認可取貨，不代表買家已領取。</p>':field('tracking_number','物流編號','','text',100);label=pickupOrder(o)?'確認備貨完成／可取貨':'確認已出貨';}
      else if(o.payment_status==='paid'&&o.fulfillment_status==='shipped'){action='complete';html=pickupOrder(o)?'<label><input type="checkbox" name="confirmed_pickup" required>我已核對訂單與領取人，商品確實交付完成。</label>':'';label=pickupOrder(o)?'確認已取貨':'標記完成';}
    } else if(!isCard(o)&&['pending','reported'].includes(o.payment_status)){action='report_remittance';html=field('last5','匯款帳號末五碼',o.remittance_last5,'text',5);label='回報匯款（不代表已核帳）';}
    const cardActions=isCard(o)&&o.total_cents>0&&o.payment_status==='pending'?`${mode==='merchant'?'':`<button type="button" class="primary" data-commerce="card-pay" data-index="${index}">前往信用卡付款</button>`}<button type="button" data-commerce="card-check" data-index="${index}">查詢金流狀態</button>`:'';
    return `${cardActions}${action?`<form data-commerce-form="action" data-index="${index}" data-action="${action}" data-key="${crypto.randomUUID()}">${html}<button class="primary">${label}</button></form>`:''}${mode==='merchant'&&merchantMayCancel(o)?`<button data-commerce="cancel-merchant" data-index="${index}">取消訂單</button>`:''}${mode!=='merchant'&&o.payment_status==='pending'?`<button data-commerce="cancel" data-index="${index}">取消未付款訂單${o.points_status==='debited'?'並退點':''}</button>`:''}${mode==='merchant'&&(!isCard(o)||o.total_cents===0)&&o.points_status==='debited'&&o.payment_status==='paid'&&o.fulfillment_status==='unfulfilled'?`<form data-commerce-form="action" data-index="${index}" data-action="refund" data-key="${crypto.randomUUID()}"><p>平台不執行銀行退款。請先自行退還 ${money(o.received_cents)}，才可取消本筆並退回 ${esc(o.snapshot.points_used)} 點。</p><label><input type="checkbox" name="confirmed" required>我已退還全部款項，確認取消並退點</label><button>確認退款完成並退點</button></form>`:''}`;
  }
  function checkoutForm() {
    placedView=false;quoted=null;
    if(!products.length){paint(`<h2>${selectedProductId?'所選商品未開放網購':'本店目前沒有網購商品'}</h2><p>沒有改選其他商品，也沒有建立訂單或扣點。請返回店家確認商品銷售方式。</p>`);return;}
    const items=products.map(p=>`<div class="commerce-product"><strong>${esc(p.title)}</strong><p>單價 ${money(p.price_cents)} · ${esc(p.redeem_type==='percent'?`最高折抵 ${p.redeem_value}%`:p.redeem_type==='fixed'?`最多折抵 ${p.redeem_value} 點`:p.redeem_type==='full'?'可全額折抵':'不提供點數折抵')}</p><p class="commerce-shipping">${p.shipping_fee_cents==null?'運費：尚未設定，依店家規則於報價核對':p.shipping_fee_cents===0?'此商品設定免運；合併其他商品以報價為準':`此商品設定運費 ${money(p.shipping_fee_cents)}；合併商品以報價為準`}</p><label>購買數量<input type="number" name="qty-${esc(p.id)}" min="${selectedProductId?'1':'0'}" max="99" step="1" value="${selectedProductId?'1':'0'}" aria-label="${esc(p.title)}數量" required></label></div>`).join('');
    const points=pointsEnabled?`<section class="commerce-stage"><h3>2. 購物金折抵</h3><p>1 點折抵 NT$1，依商品上限計算，運費不折抵。此處只試算，最後確認下單才扣點。</p><button type="button" data-commerce="wallet">查詢本人可用購物金</button><p data-wallet-status role="status"></p><label>本次折抵點數<input name="points_used" type="number" inputmode="numeric" min="0" max="1000000" step="1" value="${esc(input?.points_used||0)}" required></label></section>`:'<section class="commerce-stage"><h3>2. 購物金折抵</h3><p>目前未開放，本筆不扣點。</p></section>';
    const paymentFields=cardMethods.includes('SHOPLINE')?`<section class="commerce-stage"><h3>付款方式</h3><label>選擇付款方式<select name="payment_method">${cardMethods.map(method=>`<option value="${method}" ${input?.payment_method===method?'selected':''}>${method==='SHOPLINE'?'信用卡（SHOPLINE Payments）':'銀行匯款'}</option>`).join('')}</select></label><div data-billing-fields><h4>持卡人帳單地址</h4>${field('billing_city','縣市',input?.billing?.city,'text',20)}${field('billing_district','區域／鄉鎮市',input?.billing?.district,'text',20)}${field('billing_address','詳細地址',input?.billing?.address,'text',200)}${field('billing_postal_code','郵遞區號（選填）',input?.billing?.postal_code,'text',6)}</div></section>`:'';
    paint(`<h2>${esc(shop.name)}・線上購買</h2>${steps(0)}<form data-commerce-form="quote"><fieldset data-checkout-fields><legend>購買資料</legend><section class="commerce-stage"><h3>1. ${selectedProductId?'已選商品':'選擇網購商品與數量'}</h3>${items}<p class="shop-meta">${selectedProductId?'只購買以上商品，不會加入同店其他商品。':'數量為 0 不購買；請先選商品，往下完成結帳。'}</p></section>${points}<section class="commerce-stage"><h3>3. 購買人與寄送方式</h3><button type="button" data-commerce="load-buyer">帶入已儲存網購人資料</button><p class="shop-meta">可至「我的 → 會員註冊 → 網購人資料」儲存常用資料；此處也可直接填寫。</p>${field('buyer_name','購買人姓名 *','','text',80,'required autocomplete="name"')}${field('buyer_phone','購買人手機 *','','tel',30,'required autocomplete="tel"')}${field('buyer_email','接收付款通知的 Email（選填）','','email',254,'autocomplete="email"')}<h4>收件人資料</h4><label class="commerce-check"><input type="checkbox" name="same_recipient" checked>收件人同購買人</label>${field('name','收件人姓名 *','','text',80,'required')}${field('phone','收件人手機 *','','tel',30,'required')}<label>寄送方式<select name="carrier"><option value="POST">中華郵政</option><option value="FAMILY">全家店到店（手填門市）</option><option value="SEVEN">7-11 店到店（手填門市）</option>${shop.pickup_enabled===1||shop.cooperation_plan?.canPickup===true?'<option value="PICKUP">到店取貨（免運）</option>':''}</select></label>${field('postal_code','郵遞區號（選填）','','text',6,'inputmode="numeric" autocomplete="postal-code"')}${field('city','縣市 *','','text',20,'required autocomplete="address-level1"')}${field('district','區域／鄉鎮市 *','','text',20,'required autocomplete="address-level2"')}${field('address','路名、巷弄、門牌、樓層 *','','text',200,'required autocomplete="street-address"')}${field('store_info','超商店號、店名與地址（超商寄送必填）','','text',120)}${field('note','訂單備註','','text',300)}</section>${paymentFields}</fieldset><button type="submit" class="primary">下一步：核對折抵、運費與應付金額</button><p>同一家店每筆訂單計一次運費；若本次選購商品運費設定不一致，請聯絡店家確認統一。實際金額以報價為準；尚未下單、不會扣點。</p></form><section data-checkout-review aria-live="polite"></section>`);
    const form=panel.querySelector('form');
    form.elements.carrier.closest('label').insertAdjacentHTML('afterend',`<p data-pickup-info hidden>到店取貨免運；請於店家確認備貨完成後前往。<br>取貨店家：${esc(shop.name)}<br>地址：${esc(shop.address||'店家尚未提供，請先聯絡店家')}<br>電話：${esc(shop.phone||'尚未提供')}</p>`);
    if(input){for(const [key,value] of Object.entries(input.customer))if(form.elements[key])form.elements[key].value=value;for(const [key,value] of Object.entries(input.buyer))form.elements['buyer_'+key].value=value;for(const item of input.items)if(form.elements['qty-'+item.id])form.elements['qty-'+item.id].value=item.quantity;}
    form.elements.same_recipient.checked=sameRecipient;
    const sync=()=>{
      const f=form.elements,same=f.same_recipient.checked,post=f.carrier.value==='POST',storeDelivery=['FAMILY','SEVEN'].includes(f.carrier.value);
      for(const key of ['name','phone']){f[key].disabled=same;if(same)f[key].value=f['buyer_'+key].value;}
      for(const key of ['postal_code','city','district','address']){f[key].closest('label').hidden=!post;f[key].disabled=!post;f[key].required=post&&key!=='postal_code';}
      f.store_info.closest('label').hidden=!storeDelivery;f.store_info.disabled=!storeDelivery;f.store_info.required=storeDelivery;
      form.querySelector('[data-pickup-info]').hidden=f.carrier.value!=='PICKUP';
      const billing=form.querySelector('[data-billing-fields]');
      if(billing){
        const card=f.payment_method.value==='SHOPLINE';billing.hidden=!card;
        for(const input of billing.querySelectorAll('input')){input.disabled=!card;input.required=card&&input.name!=='billing_postal_code';}
      }
      form.querySelector('[data-checkout-fields]').disabled=!!quoted;
      form.querySelector('[type="submit"]').hidden=!!quoted;
    };
    form.oninput=sync;form.onchange=event=>{
      if(event.target.name==='carrier')form.elements.store_info.value='';
      if(event.target.name==='same_recipient'&&form.elements.same_recipient.checked)copyBuyerAddress(form,true);
      if(event.target.name==='carrier'&&form.elements.same_recipient.checked)copyBuyerAddress(form);
      sync();
    };sync();
  }
  function copyBuyerAddress(form,applyCarrier=false){
    if(!savedBuyerProfile||!form.elements.same_recipient.checked)return;
    const f=form.elements,carrier=savedBuyerProfile.carrier||'POST';
    if(applyCarrier)f.carrier.value=carrier;
    if(f.carrier.value==='POST')for(const key of ['postal_code','city','district','address'])f[key].value=savedBuyerProfile[key]||'';
    else if(f.carrier.value===carrier)f.store_info.value=savedBuyerProfile.store_info||'';
  }
  function showPlaced(o){
    placedView=true;orders=[o];
    const ready=['none','debited'].includes(o.points_status||'none');
    const title=!ready?'訂單購物金結果待確認':o.payment_status==='reported'?'匯款回報已送出，待店家核帳':o.payment_status==='paid'?(pickupOrder(o)?'訂單已付款，待店家備貨':'訂單已付款，待店家出貨'):isCard(o)?'訂單已建立，待信用卡付款':'訂單已建立，尚未匯款';
    paint(`${steps(ready?o.payment_status==='pending'?2:3:1)}<h2>${title}</h2><p>${!ready?'請查核原交易，不要另建訂單、再次扣點或匯款。':o.payment_status==='reported'?'末五碼回報不代表已收款；店家核對銀行入帳後才會確認付款並安排出貨。':o.payment_status==='paid'?'本筆已確認付款，未表示商品已送達或交易完成。':isCard(o)?'付款後可回到這筆訂單查看結果。':o.total_cents===0?'本筆無須匯款，請等候訂單查核。':'請依下列應匯款金額與帳號匯款一次，再往下回報末五碼。'}</p><p>訂單：${esc(o.id)}</p><section class="commerce-stage"><h3>4. 訂單與折抵結果</h3>${receipt(o.snapshot)}<p>購物金：${esc(pointText[o.points_status||'none']||'結果待查核')}</p>${buyerDetails(o.snapshot)}<p>收件人：${esc(o.snapshot.customer.name)}<br>${esc(o.snapshot.customer.phone)}<br>${esc(carrierText[o.snapshot.customer.carrier])}：${esc(o.snapshot.customer.carrier==='POST'?deliveryAddress(o.snapshot.customer):o.snapshot.customer.store_info)}</p></section>${!isCard(o)&&ready&&o.total_cents>0?`<section class="commerce-stage"><h3>5. ${o.payment_status==='reported'?'已回報，等候核帳':'匯款與回報'}</h3>${bank(o.snapshot)}${o.remittance_last5?`<p>已回報末五碼：${esc(o.remittance_last5)}</p>`:''}${actionForm(o,0)}</section>`:actionForm(o,0)}<button data-commerce="orders">我的網路訂單／查核結果</button>`);
    reveal('h2');
  }
  // Persist only an unresolved request ID + payload hash, never contact/bank data.
  async function pendingKey(payload) {
    const profile=await window.liff.getProfile();if(!current())throw new Error('登入已改變');
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(payload)));
    const fingerprint=[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('');
    const key='store-commerce-pending:'+profile.userId,previous=JSON.parse(localStorage.getItem(key)||'null');
    if(previous&&previous.hash!==fingerprint)throw new Error('有一筆下單結果尚未確認，請先查詢「我的網路訂單」，勿另建訂單。');
    const value=previous||{id:crypto.randomUUID(),hash:fingerprint};localStorage.setItem(key,JSON.stringify(value));
    if(localStorage.getItem(key)!==JSON.stringify(value))throw new Error('無法保存下單編號，本次未送出');return {key,id:value.id};
  }
  panel.onclick=event=>{
    event.stopPropagation();const button=event.target.closest('[data-commerce]');if(!button)return;
    void run(async()=>{
      const command=button.dataset.commerce;
      if(command==='retry-settings')return loadMerchantSettings();
      if(command==='envelope-offers'){
        if(!window.openVendorEnvelopeOffers)throw Error('請重新開啟廠商專區後再試。');
        window.openVendorEnvelopeOffers(current);return;
      }
      if(command==='envelope-winners'){
        if(!window.openVendorEnvelopeWinners)throw Error('請重新開啟廠商專區後再試。');
        window.openVendorEnvelopeWinners(current);return;
      }
      if(command==='venue-qr'){await openVenueQr?.(button);return;}
      if(command.startsWith('vendor-')){await changeVendorView(command.slice(7));return;}
      if(command==='transaction-prev'||command==='transaction-next'){
        await listTransactions(page+(command==='transaction-prev'?-1:1));return;
      }
      if(command==='transaction-order'){
        orderId=button.dataset.orderId;await listOrders();return;
      }
      if(['copy-store','copy-callback'].includes(command)){
        const input=panel.querySelector('[data-vendor-copy="'+command.slice(5)+'"]');
        try{await navigator.clipboard.writeText(input.value);panel.querySelector('.commerce-error').textContent='網址已複製。';}
        catch{input.focus();input.select();panel.querySelector('.commerce-error').textContent='網址已選取，請使用裝置的複製功能。';}
        return;
      }
      if(command==='card-pay'){
        await goToPayment(orders[Number(button.dataset.index)]);return;
      }
      if(command==='card-check'){
        const order=orders[Number(button.dataset.index)],merchant=mode==='merchant';
        const result=await api('/shopline/reconcile',{order_id:order.id,scope:merchant?'merchant':'buyer'});
        if(placedView)showPlaced(result.order);else await listOrders(page);
        return;
      }
      if(command==='wallet'){const result=await api('/wallet');panel.querySelector('[data-wallet-status]').textContent=`目前可用購物金 ${Math.max(0,result.balance).toLocaleString('zh-TW')} 點，實際下單仍會重新查核。`;}
      if(command==='load-buyer'){
        const form=panel.querySelector('[data-commerce-form="quote"]');
        const result=await api('/buyer-profile');
        if(!form?.isConnected||!current())return;
        if(!result.profile)throw Error('尚未儲存網購人資料，請先至「我的 → 會員註冊」填寫。');
        savedBuyerProfile=result.profile;
        for(const key of ['name','phone','email'])form.elements['buyer_'+key].value=savedBuyerProfile[key]||'';
        copyBuyerAddress(form,true);form.dispatchEvent(new Event('input'));
        panel.querySelector('.commerce-error').textContent='已帶入本人網購資料，請核對收件人、寄送方式與門市／地址；本次沒有建立訂單。';
      }
      if(command==='settings')settingsForm(await api('/settings'));
      if(command==='orders')await listOrders(0);
      if(command==='reconcile'){const o=orders[Number(button.dataset.index)];await api('/orders/reconcile',{order_id:o.id,scope:mode==='merchant'?'merchant':'buyer'});await listOrders(page);}
      if(command==='prev')await listOrders(page-1);
      if(command==='next')await listOrders(page+1);
      if(command==='edit'){checkoutForm();reveal('[data-commerce-form="quote"]');}
      if(command==='cancel'){
        const o=orders[Number(button.dataset.index)];if(!window.confirm(isCard(o)?'確定取消這筆未付款的信用卡訂單？':'確認尚未匯款，並取消這筆訂單？若已匯款請聯絡店家。'))return;
        await api('/orders/action',{action:'cancel',order_id:o.id,version:o.version,request_key:crypto.randomUUID()});await listOrders(page);
      }
      if(command==='cancel-merchant'){
        const order=orders[Number(button.dataset.index)];
        const question='請確認這筆訂單尚未實際收款。確定要取消訂單？';
        if(!await (window.appConfirm?window.appConfirm(question):window.confirm(question)))return;
        await api('/orders/action',{action:'cancel_merchant',confirmed:true,order_id:order.id,version:order.version,request_key:crypto.randomUUID()});
        await listOrders(page);
      }
      if(command==='place'){
        if(!quoted?.quote_hash||!input||quoted.snapshot?.shipping_rule_version!==2||input.shipping_rule_version!==2)throw Error('運費規則尚未更新，請重新整理頁面並重新報價');
        if(!panel.querySelector('[name="confirm_order"]')?.checked)throw Error('請先勾選確認商品、折抵點數、運費與應付金額');
        const pending=await pendingKey(input);
        let result;
        try{result=await api('/orders',{...input,quote_hash:quoted.quote_hash,request_key:pending.id});}
        catch(e){
          // Only an explicit validation rejection AND an empty scoped lookup
          // permit a fresh form. Network/5xx ambiguity must retain the old ID.
          if([400,409,413].includes(e.status)){
            const found=await api('/orders/lookup?request_key='+encodeURIComponent(pending.id));
            if(!found.order)localStorage.removeItem(pending.key);
          }
          throw e;
        }
        showPlaced(result.order);
        localStorage.removeItem(pending.key);
        if(isCard(result.order)&&result.order.total_cents>0&&['none','debited'].includes(result.order.points_status))await goToPayment(result.order);
      }
    });
  };
  panel.onsubmit=event=>{
    event.preventDefault();event.stopPropagation();const form=event.target;
    if(form.dataset.scanning)return;
    const values=Object.fromEntries(new FormData(form));
    void run(async()=>{
      const type=form.dataset.commerceForm;
      if(type==='filter'){orderSearch=values.q.trim();orderStatus=values.status;await listOrders();return;}
      if(type==='order-email'){
        const {settings}=await api('/order-email/settings',{email:values.email,version:Number(form.dataset.version)});
        form.dataset.version=String(settings.version);
        form.elements.email.value=settings.email;
        form.querySelector('[role=status]').textContent=settings.email?'成交通知信箱已儲存。':'已停寄店家成交 Email。';
        return;
      }
      if(type==='shopline'){
        const result=await api('/shopline/settings',{version:shopline.version,environment:values.environment,merchant_id:values.merchant_id.trim(),
          api_key:values.api_key.trim(),sign_key:values.sign_key.trim(),enabled:values.enable_card==='on'});
        shoplineForm(result.settings);
        panel.querySelector('.commerce-error').textContent='本店金流設定已儲存。';
        return;
      }
      if(type==='settings'){
        const result=await api('/settings',{version:config.version,enabled:values.enabled==='true',bank_name:values.bank_name,bank_code:values.bank_code,bank_account:values.bank_account,bank_holder:values.bank_holder,shipping_fee_cents:Math.round(Number(values.fee)*100),free_shipping_cents:Math.round(Number(values.free)*100)});settingsForm(result);
        panel.querySelector('.commerce-error').textContent='設定已儲存。未執行付款或扣點。';
      }
      if(type==='quote'){
        if(quoted)throw Error('訂單已報價，請先按返回修改');
        panel.querySelector('.commerce-error').textContent='';
        sameRecipient=values.same_recipient==='on';
        input={shop_id:shop.id,shipping_rule_version:2,payment_method:'REMITTANCE',points_used:pointsEnabled?Number(values.points_used):0,items:products.map(p=>({id:p.id,quantity:Number(values['qty-'+p.id])})).filter(p=>p.quantity!==0),buyer:{name:values.buyer_name,phone:values.buyer_phone,email:values.buyer_email},customer:{name:sameRecipient?values.buyer_name:values.name,phone:sameRecipient?values.buyer_phone:values.phone,carrier:values.carrier,postal_code:values.postal_code||'',city:values.city||'',district:values.district||'',address:values.address||'',store_info:values.store_info||'',note:values.note}};
        if(values.payment_method==='SHOPLINE'){
          input.payment_method='SHOPLINE';
          input.billing=Object.fromEntries(['postal_code','city','district','address'].map(key=>[key,values['billing_'+key]||'']));
        }
        const quoteResult=await api('/quote',input);
        if(quoteResult.snapshot?.shipping_rule_version!==2||typeof quoteResult.quote_hash!=='string'||!quoteResult.quote_hash)throw Error('運費規則尚未更新，請重新整理頁面並重新報價');
        quoted=quoteResult;
        panel.querySelector('.commerce-error').textContent='';
        panel.querySelector('[data-checkout-review]').innerHTML=`<section class="commerce-stage"><h2>4. 請確認訂單</h2>${receipt(quoted.snapshot)}${buyerDetails(quoted.snapshot)}<p>收件人：${esc(input.customer.name)}<br>${esc(input.customer.phone)}<br>${deliverySummary(quoted.snapshot.customer)}</p><p>${input.payment_method==='SHOPLINE'?'確認訂單後，前往本店的 SHOPLINE Payments 頁面支付應付金額。':`款項直接付給 ${esc(quoted.snapshot.bank.holder)}，建立訂單後顯示匯款帳號。`}${input.points_used?'確認下單時扣點。':''}</p><label class="commerce-check"><input type="checkbox" name="confirm_order">我已核對商品、折抵點數、運費與應付金額</label><button type="button" data-commerce="place" class="primary">${input.points_used?`確認下單並扣除 ${esc(input.points_used)} 點`:input.payment_method==='SHOPLINE'?'確認下單':'確認建立匯款訂單'}</button><button type="button" data-commerce="edit">返回修改</button></section>`;
        panel.querySelectorAll('.commerce-steps li').forEach((el,i)=>i===1?el.setAttribute('aria-current','step'):el.removeAttribute('aria-current'));
        reveal('[data-checkout-review]');
      }
      if(type==='action'){
        const o=orders[Number(form.dataset.index)],action=form.dataset.action;
        const result=await api('/orders/action',{action,order_id:o.id,version:o.version,request_key:form.dataset.key,...(action==='report_remittance'?{last5:values.last5}:{}),...(action==='ship'?{tracking_number:values.tracking_number||''}:{}),...(action==='complete'&&pickupOrder(o)?{confirmed_pickup:values.confirmed_pickup==='on'}:{}),...(action==='verify_remittance'?{received_cents:Math.round(Number(values.received)*100),confirmed:values.confirmed==='on'}:{}),...(action==='refund'?{returned_cash_cents:o.received_cents,confirmed:values.confirmed==='on'}:{})});
        if(placedView&&action==='report_remittance')showPlaced(result.order);else await listOrders(page);
      }
    });
  };
  async function loadMerchantSettings(){
    paint('<p role="status">驗證線上商城設定…</p>');
    try{
      const capability=await api('/capabilities');
      pointsEnabled=capability.points_enabled===true;
      // The settings endpoint resolves the store from the verified LINE account.
      settingsForm(await api('/settings'));
    }catch(e){
      if(!current())return;
      paint('<button type="button" data-commerce="retry-settings">重新載入設定</button>');
      error(e.status?e:new Error('暫時無法讀取本店設定，請重試。'));
    }
  }
  if(mode==='merchant'&&!vendorView&&!orderId)return loadMerchantSettings();
  paint('<p role="status">驗證線上商城設定…</p>');
  try {
    const capability=await api('/capabilities');pointsEnabled=capability.points_enabled===true;
    if(vendorView){
      shopline=(await api('/shopline/settings')).settings;
      if(vendorView==='payment')shoplineForm(shopline);
      else await changeVendorView(vendorView);
    }
    else if(orderId){
      await listOrders();
      const order=orders[0];
      if(mode!=='merchant'&&isCard(order)&&order.payment_status==='pending'){
        await api('/shopline/reconcile',{order_id:order.id});
        await listOrders();
      }
    }

    else if(mode==='orders')await listOrders();
    else if(capability.enabled){
      if(capability.shopline_available&&shop?.id)cardMethods=(await api('/payment-options?shop_id='+encodeURIComponent(shop.id))).payments;
      if(cardMethods.length)checkoutForm();else paint('<h2>本店尚未開放線上收款</h2>');
    }else paint('<h2>線上交易準備中</h2><p>目前不會建立訂單或扣點，原有商品 QR 折抵不受影響。</p>');
  }catch(e){error(e);}
}
