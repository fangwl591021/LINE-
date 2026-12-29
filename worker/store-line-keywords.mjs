// Child-owned, display-only LINE keywords. Called only after signature verification.
import {RETAIL_ROLES,storePlanForRole,canAccessOwnVendorPortal} from '../js/modules/store-cooperation-plans.mjs';
import {readAdminOverviewCounts} from './admin-overview-counts.mjs';
import {storeChatOnboarding} from './store-chat-onboarding.mjs';
import {assistantIntent,assistantReply} from './shop-assistant.mjs';
const merchantRoles=RETAIL_ROLES;
const memberRoles=RETAIL_ROLES;
const admins=['admin','總管'];
export function shopKeyword(event){
 if(event?.type!=='message'||event.message?.type!=='text')return '';
 const text=String(event.message.text||'').normalize('NFKC').trim();
 if(text==='抽紅包'&&event.source?.type==='user')return 'envelopes';
 if(text==='777')return 'full-application';
 if(text==='246')return 'store-management';
 if(text==='888')return 'store-onboarding';
 if(text==='廠商專區')return 'vendor-portal';
 if(text==='店家專區')return 'portal';
 if(['儀錶板','儀表板','仪表板'].includes(text))return 'dashboard';
 if(text==='商城業績')return 'sales';
 if(/^商城商品(?:\s|$)/.test(text))return 'products';
 if(/^商城訂單(?:\s|$)/.test(text))return 'orders';
 return '';
}
const text=value=>({type:'text',text:String(value),wrap:true,size:'sm',color:'#16345a'});
const action=(label,uri)=>({type:'button',style:'secondary',action:{type:'uri',label,uri}});
const command=(label,value)=>({type:'button',style:'secondary',action:{type:'message',label,text:value}});
function link(env,section){
 const id=String(env.POINT_LIFF_ID||env.LIFF_ID||'1660923784-vViMTZ1y').trim();
 if(!/^\d+-[A-Za-z0-9]+$/.test(id))throw Error('Invalid LIFF configuration');
 const url=new URL('https://liff.line.me/'+id);url.searchParams.set('shopSection',section);return url.href;
}
function card(title,lines,buttons){
 // Store chat only: never apply these sizes to electronic cards or shared senders.
 return {type:'flex',altText:title,contents:{type:'bubble',size:'giga',
 header:{type:'box',layout:'vertical',backgroundColor:'#163b5a',contents:[{type:'text',text:title,color:'#ffffff',weight:'bold',size:'xl',wrap:true}]},
 body:{type:'box',layout:'vertical',spacing:'md',contents:lines.map(value=>({...text(value),size:'lg',lineSpacing:'4px'}))},
 // Native Flex buttons have no font-size property; keep the same action on a wrapping text box.
 footer:{type:'box',layout:'vertical',spacing:'sm',contents:buttons.map(button=>({
  type:'box',layout:'vertical',backgroundColor:'#DDE0E6',cornerRadius:'md',paddingAll:'12px',action:button.action,
  contents:[{...text(button.action.label),size:'lg',align:'center',weight:'bold'}]
 }))}}};
}
function carousel(title,pages){
 return {type:'flex',altText:title,contents:{type:'carousel',contents:pages.map(page=>page.contents)}};
}
function checkinSettingsPage(){
 return card('會員打卡設定',[
  '編輯會員打卡的多頁卡片：文字、圖片、按鈕與頁面順序。',
  '儲存草稿後發布，新版會套用後續打卡卡片。',
  '左右滑動，直接查看營運內容與店家操作。'
 ],[action('編輯會員打卡','https://fangwl591021.github.io/LINE-/admin.html?tab=checkin-chat-dashboard')]);
}
function policyPage(){
 const base='https://fangwl591021.github.io/LINE-/admin.html?tab=';
 return card('制度區',[
  '獎金制度：查看制度說明與業績管理。',
  '獎金報表：查看會員獎金與全站彙整。',
  '傭金匯款總帳：核對手簽銀行資料及匯款紀錄。',
  '進入後台後仍須以有權限的管理員帳號登入。'
 ],[
  action('獎金制度',base+'bonus'),
  action('獎金報表',base+'bonus-report'),
  action('傭金匯款總帳',base+'commission-ledger')
 ]);
}
async function adminOverviewPage(db){
 let lines;
 try{
  const s=await readAdminOverviewCounts(db),n=value=>Number(value).toLocaleString('zh-TW');
  lines=[`會員資料 ${n(s.memberRecordCount)} 筆｜名片資料 ${n(s.cardRecordCount)} 筆`,
   `上架活動 ${n(s.publishedActivityCount)} 個｜有效報名 ${n(s.activeRegistrationCount)} 筆`,
   '數字口徑與後台營運財務報表相同；左右滑動查看商城與操作。'];
 }catch{
  lines=['會員、名片與活動摘要暫時無法讀取，請稍後重新查詢。','左右滑動仍可查看商城摘要及原有操作。'];
 }
 return card('點數通營運儀表板',lines,[
  command('更新摘要','儀表板'),
  action('制度區','https://fangwl591021.github.io/LINE-/admin.html?tab=bonus'),
  action('開啟管理後台','https://fangwl591021.github.io/LINE-/admin.html')
 ]);
}
function storeOperationsPage(env,merchant,lines=[],includeDashboard=false){
 const buttons=[command('我的商品','商城商品')];
 if(merchant){
  buttons.push(command('我的業績','商城業績'),command('我的網購訂單','商城訂單'));
  if(includeDashboard)buttons.push(command('商城儀錶板','儀錶板'));
 }
 buttons.push(action('新增／編輯商品（網頁）',link(env,'manage')));
 return card('店家操作',[
  merchant?'直接選擇商品、業績或訂單，在聊天室查詢；新增與編輯請開啟登入操作頁。':'一般會員可管理 1 個商品。請選擇「我的商品」查詢，或開啟新增／編輯頁。',
  ...lines
 ],buttons);
}
export async function readMallSummary(db,uid,admin,now=new Date()){
 const today=new Date(now.getTime()+8*3600000).toISOString().slice(0,10);
 const from=new Date(today+'T00:00:00+08:00').toISOString().slice(0,19).replace('T',' ');
 const until=new Date(Date.parse(today+'T00:00:00+08:00')+86400000).toISOString().slice(0,19).replace('T',' ');
 const scope=admin?'1=1':'s.owner_uid=?',binds=admin?[]:[uid];
 const first=(sql,args=binds)=>db.prepare(sql).bind(...args).first();
 const [shops,products,orders,redemptions]=await Promise.all([
  first(`SELECT COUNT(*) total,COALESCE(SUM(s.status='active'),0) active FROM store_shop_stores s WHERE ${scope}`),
  first(`SELECT COUNT(*) total,COALESCE(SUM(p.status='active'),0) active,COALESCE(SUM(p.status='draft'),0) draft FROM store_shop_products p JOIN store_shop_stores s ON s.id=p.shop_id WHERE ${scope} AND p.status!='archived'`),
  first(`SELECT COUNT(*) total,COALESCE(SUM(o.payment_status='pending'),0) pending,COALESCE(SUM(o.payment_status='reported'),0) reported,COALESCE(SUM(o.payment_status='paid' AND o.fulfillment_status='unfulfilled'),0) unfulfilled,COALESCE(SUM(o.payment_status='paid' AND o.fulfillment_status='shipped'),0) shipped,COALESCE(SUM(CASE WHEN o.payment_status='paid' THEN o.received_cents ELSE 0 END),0) received FROM store_commerce_orders o JOIN store_shop_stores s ON s.id=o.shop_id WHERE ${scope}`),
  first(`WITH journal AS (SELECT actor_id,CASE WHEN json_valid(fingerprint) THEN fingerprint ELSE '{}' END f FROM store_cashier_requests WHERE status='succeeded' AND updated_at>=? AND updated_at<?)
   SELECT COUNT(*) total,COALESCE(SUM(json_extract(j.f,'$.amount')),0) amount,COALESCE(SUM(json_extract(j.f,'$.deductPoints')),0) points FROM journal j
   JOIN store_shop_products p ON p.id=json_extract(j.f,'$.productId') JOIN store_shop_stores s ON s.id=p.shop_id
   WHERE ${scope} AND j.actor_id=s.owner_uid AND json_extract(j.f,'$.mode')='redeem'
   AND json_type(j.f,'$.amount')='integer' AND json_type(j.f,'$.deductPoints')='integer'
   AND json_extract(j.f,'$.amount') BETWEEN 1 AND 1000000 AND json_extract(j.f,'$.deductPoints') BETWEEN 1 AND json_extract(j.f,'$.amount')`,[from,until,...binds])
 ]);
 if(!shops||!products||!orders||!redemptions)throw Error('Missing aggregate');
 return {today,shops,products,orders,redemptions};
}
export async function buildShopKeywordMessage(event,env,now){
 const kind=shopKeyword(event);
 if(kind==='envelopes'){
  const url=new URL(link(env,''));
  url.searchParams.delete('shopSection');
  url.searchParams.set('redEnvelope','1');
  return card('點數通抽紅包',['選一個紅包，看看今天的好運！','可查看活動規則與自己的中獎紀錄。'],[action('抽紅包',url.href)]);
 }
 if(kind==='vendor-portal'){
  if(event.source?.type!=='user'||!/^U[0-9a-f]{32}$/u.test(event.source?.userId||''))return null;
  const db=env.ACTMASTER_DB;
  const rows=(await db.prepare('SELECT role FROM users WHERE line_id=? LIMIT 2').bind(event.source.userId).all()).results;
  if(rows?.length!==1||!canAccessOwnVendorPortal(rows[0].role))return null;
  return card('廠商專區',['管理訂單、交易、SHOPLINE Payments 與到店收銀 QR。'],[
   action('訂單維護',link(env,'chat-vendor-orders')),
   action('交易紀錄',link(env,'chat-vendor-transactions')),
   action('個別金流設定',link(env,'chat-vendor-payment')),
   action('到店收銀 QR',link(env,'chat-vendor-venue-qr'))
  ]);
 }
 if(kind==='full-application'||kind==='store-management'){
  if(event.source?.type!=='user'||!/^U[0-9a-f]{32}$/u.test(event.source?.userId||''))return null;
  if(kind==='full-application')return card('雙向完整版申請',['點下方按鈕開啟申請。'],[action('開啟雙向完整版申請',link(env,'chat-full-application'))]);
  return card('我的店家與商品專區',['店家資料・商品上架・管理'],[action('開啟我的店家與商品專區',link(env,'chat-store'))]);
 }
 if(kind==='store-onboarding')return storeChatOnboarding(event,env,card,action,link);
 if(event.source?.type!=='user'||!/^U[0-9a-f]{32}$/.test(event.source?.userId||''))return kind==='dashboard'?null:{type:'text',text:'請在與官方帳號的一對一聊天室輸入此指令，避免公開店家營運資料。'};
 const uid=event.source.userId,db=env.ACTMASTER_DB;
 const rows=(await db.prepare('SELECT role FROM users WHERE line_id=? LIMIT 2').bind(uid).all()).results;
 if(rows?.length!==1)return kind==='dashboard'?null:card('商城登入／註冊',['請先使用此 LINE 帳號完成會員註冊，再回聊天室操作。'],[action('開啟商城',link(env,'mine'))]);
 const role=String(rows[0].role||'').toLowerCase(),merchant=merchantRoles.includes(role),platformAdmin=admins.includes(role),plan=storePlanForRole(role);
 if(kind==='dashboard'&&!platformAdmin)return null;
 if(!memberRoles.includes(role))return {type:'text',text:'目前此帳號未開放商城管理，請聯絡管理員確認。'};
 if(['portal','products','orders'].includes(kind)){
  if(kind==='orders'&&!merchant)return {type:'text',text:'商城訂單僅開放管理員、店長查詢本人店家。'};
  const match=String(event.message.text).normalize('NFKC').trim().match(/^商城(?:商品|訂單)(?: ([1-9]\d{0,3}))?$/);
  const page=kind==='portal'?1:Number(match?.[1]||1);
  if(kind!=='portal'&&(!match||page>1000))return {type:'text',text:'請使用卡片的翻頁按鈕，或輸入「商城商品」「商城訂單」（頁碼 1–1000）。'};
  const result=await readChatPage(db,uid,kind==='orders'?'orders':'products',page);
  if(kind==='portal'){
   const introduction=`${plan.label}：${plan.productLimit===null?'管理員商品名額不限':`最多 ${plan.productLimit} 項商品（含草稿）`}。左右滑動即可使用店家操作。`;
   const products=card('我的商品',[introduction,...result.lines],[command('查看完整商品清單','商城商品'),action('新增／編輯商品（網頁）',link(env,'manage'))]);
   return carousel('店家專區',[
    ...(platformAdmin?[checkinSettingsPage()]:[]),products,storeOperationsPage(env,merchant,[],platformAdmin)
   ]);
  }
  const buttons=[];
  const keyword=kind==='orders'?'商城訂單':'商城商品';
  if(page>1)buttons.push(command('上一頁',`${keyword} ${page-1}`));
  if(result.more&&page<1000)buttons.push(command('下一頁',`${keyword} ${page+1}`));
  buttons.push(command('返回店家專區','店家專區'));
  buttons.push(action(kind==='orders'?'核帳／出貨操作（網頁）':'新增／編輯商品（網頁）',link(env,kind==='orders'?'online-manage':'manage')));
  const lines=[...result.lines];
  if(result.more&&page===1000)lines.push('已達聊天室查詢範圍，較早資料請至商城管理查詢。');
  return card(`${kind==='orders'?'我的網購訂單':'我的商品'}・第 ${page} 頁`,lines,buttons);
 }
 if(!merchant)return {type:'text',text:'商城儀錶板僅開放管理員、店長。您仍可輸入「店家專區」管理自己的商品。'};
 const admin=kind==='dashboard'&&platformAdmin;
 let s;
 try{s=await readMallSummary(db,uid,admin,now);}
 catch(error){if(!admin)throw error;}
 const n=v=>Number(v).toLocaleString('zh-TW');
 const title=kind==='sales'?'我的店家業績':admin?'全商城營運儀錶板':'我的店家儀錶板';
 const summary=card(title,s?[
  `店家：${n(s.shops.active)} 家上架／共 ${n(s.shops.total)} 家\n商品：${n(s.products.active)} 項上架／${n(s.products.draft)} 項草稿`,
  `網購訂單：共 ${n(s.orders.total)} 筆\n待匯款 ${n(s.orders.pending)}／待核帳 ${n(s.orders.reported)}\n已付款待出貨／備妥 ${n(s.orders.unfulfilled)}／已出貨／待取貨 ${n(s.orders.shipped)}\n網購累計已核帳 NT$ ${n(s.orders.received/100)}`,
  `${s.today}（台灣時間）商品 QR 折抵：${n(s.redemptions.total)} 筆\n商品金額 NT$ ${n(s.redemptions.amount)}／折抵 ${n(s.redemptions.points)} 點\n折抵後應收 NT$ ${n(s.redemptions.amount-s.redemptions.points)}（非銀行實收）`,
  '網購與現場 QR 分開統計；不包含未經本商城商品 QR 確認的交易。'+(String(env.STORE_COMMERCE_ENABLED)==='true'?'':'線上交易仍未開放。')
 ]:['商城摘要暫時無法讀取，請稍後重新查詢。'],[command('更新摘要',kind==='sales'?'商城業績':'儀錶板'),...(kind==='sales'?[command('店家操作','店家專區')]:[])]);
 if(kind==='sales')return summary;
 let products;
 try{products=await readChatPage(db,uid,'products',1);}
 catch(error){if(!admin)throw error;products={lines:['商品資料暫時無法讀取，請稍後重新查詢。']};}
 return carousel(title,[...(platformAdmin?[await adminOverviewPage(db),policyPage(),checkinSettingsPage()]:[]),summary,storeOperationsPage(env,merchant,products.lines)]);
}
const short=(value,max=80)=>String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,max);
const money=cents=>Number(cents).toLocaleString('zh-TW',{minimumFractionDigits:0,maximumFractionDigits:2});
function orderTime(value){
 const raw=String(value||'');
 const date=new Date(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(raw)?raw.replace(' ','T')+'Z':raw);
 return Number.isFinite(date.getTime())?date.toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false}):'時間未提供';
}
// Explicit field projection: no buyer identity, address, phone, bank or full snapshot.
async function readChatPage(db,uid,kind,page){
 const shop=await db.prepare('SELECT id,name,status FROM store_shop_stores WHERE owner_uid=?').bind(uid).first();
 if(!shop)return {lines:['尚未建立自己的店家。可使用「新增／編輯商品」入口建置。'],more:false};
 const query=kind==='orders'
  ?`SELECT id,total_cents,payment_status,fulfillment_status,created_at,
    substr(json_extract(snapshot_json,'$.items[0].title'),1,80) first_title,
    json_array_length(snapshot_json,'$.items') item_count,
    (json_extract(snapshot_json,'$.customer.carrier')='PICKUP') AS pickup
    FROM store_commerce_orders WHERE shop_id=? ORDER BY created_at DESC,id DESC LIMIT 6 OFFSET ?`
  :`SELECT title,price_cents,status,purchase_mode,redeem_type,redeem_value FROM store_shop_products
    WHERE shop_id=? AND status!='archived' ORDER BY updated_at DESC,id DESC LIMIT 6 OFFSET ?`;
 const result=await db.prepare(query).bind(shop.id,(page-1)*5).all();
 if(!Array.isArray(result.results))throw Error('Missing chat rows');
 const lines=[`${short(shop.name)}｜店面${shop.status==='active'?'已上架':'草稿未公開'}`];
 for(const row of result.results.slice(0,5)){
  if(kind==='orders'){
   const paid={pending:'待匯款',reported:'已回報匯款・待核帳',paid:'已核帳',cancelled:'已取消'}[row.payment_status]||'狀態待確認';
   const shipped=(row.pickup?{unfulfilled:'待備貨',shipped:'待取貨',completed:'已取貨'}:{unfulfilled:'未出貨',shipped:'已出貨',completed:'已完成'})[row.fulfillment_status]||'狀態待確認';
   lines.push(`訂單 ${short(row.id,64)}\n${orderTime(row.created_at)}（台灣時間）\n${short(row.first_title)||'商品名稱未提供'}${row.item_count>1?` 等 ${row.item_count} 項商品`:''}\nNT$ ${money(row.total_cents/100)}｜${paid}／${shipped}`);
  }else{
   const redeem=row.redeem_type==='fixed'?`最多折抵 ${row.redeem_value} 點`:row.redeem_type==='percent'?`最多折抵 ${row.redeem_value}%`:row.redeem_type==='full'?'可全額折抵':'不折抵';
   lines.push(`${short(row.title)}\nNT$ ${money(row.price_cents/100)}｜${row.status==='active'?'已上架':'草稿'}｜${row.purchase_mode==='online'?'網購':'限店內'}\n${redeem}（依實際結帳規則）`);
  }
 }
 if(!result.results.length)lines.push(page===1?(kind==='orders'?'目前沒有網購訂單。':'目前沒有商品。'):'此頁沒有資料，請返回上一頁或重新查詢。');
 return {lines,more:result.results.length>5};
}
export async function consumeShopKeywords(events,env,reply){
 const remaining=[],seen=new Set();
 for(const event of events){
  const kind=shopKeyword(event);
  const intent=kind?null:assistantIntent(event);
  if(!kind&&!intent){remaining.push(event);continue;}
  // Ownership is claimed even on denial/error: never fall through to mother replies.
  if(event.mode==='standby'||!event.replyToken||seen.has(event.replyToken))continue;
  seen.add(event.replyToken);
  let message;
  try{message=intent?await assistantReply(event,intent,env,readMallSummary):await buildShopKeywordMessage(event,env);}
  catch{
   if(kind==='dashboard')continue;
   if(intent)message={type:'text',text:'助理暫時無法查詢，請稍後再試。'};
   else if(kind==='full-application')message={type:'text',text:'申請入口暫時無法開啟，請稍後再輸入 777。'};
   else if(kind==='store-management')message={type:'text',text:'店家入口暫時無法開啟，請稍後再輸入 246。'};
   else if(kind==='vendor-portal')continue;
   else message={type:'text',text:kind==='store-onboarding'?'目前無法確認店家狀態，請稍後再輸入 888。':'商城資料暫時無法讀取，請稍後再輸入「店家專區」或「儀錶板」。'};
  }
  if(message===null)continue;
  try{const result=await reply({replyToken:event.replyToken,messages:[message]},env);if(result?.success===false)console.warn('store_keyword_reply_failed');}
  catch{console.warn('store_keyword_reply_failed');}
 }
 return remaining;
}
// Sign only the unclaimed subset; never forward a child-owned reply token.
export async function signRemainingShopEvents(rawBody,secret){
 const encoder=new TextEncoder(),key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(rawBody)))));
}
