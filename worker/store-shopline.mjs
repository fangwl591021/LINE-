import {storePlanForRole,retailRoleSql,canAccessOwnVendorPortal,vendorRoleSql} from '../js/modules/store-cooperation-plans.mjs';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const providerOrigins = {
  sandbox: 'https://api-sandbox.shoplinepayments.com',
  production: 'https://api.shoplinepayments.com',
};
const orderStates = ['CREATED','PENDING','EXPIRED','SUCCEEDED'];
const readyPoints = ['none','debited'];
const fullRole = "lower(trim(u.role)) IN ('store','店長')";
const noSession = "NOT EXISTS (SELECT 1 FROM store_shopline_orders p WHERE p.order_id=store_commerce_orders.id AND p.state!='expired')";
const statement = (db, sql, ...args) => db.prepare(sql).bind(...args);
const referenceId = id => id.replace(/-/g,'');
const isId = (value, max=64) => typeof value==='string' && value.length<=max && /^[A-Za-z0-9_-]+$/.test(value);
const validKey = value => typeof value==='string' && /^[\x21-\x7e]{8,256}$/.test(value);
const encryptionReady = env => /^[0-9a-f]{64}$/i.test(env.STORE_SHOPLINE_ENCRYPTION_KEY || '');
const receiptState = order => JSON.parse(order.snapshot_json);
const activeCard = (env, account) => !!(account?.enabled && encryptionReady(env) &&
  env.STORE_SHOPLINE_CHECKOUT_ENV === account.environment);

export class StoreShoplineError extends Error {
  constructor(message,status=409) { super(message); this.status=status; }
}
const reject = (message,status) => { throw new StoreShoplineError(message,status); };

function additionalData(account) {
  return encoder.encode(JSON.stringify([account.shop_id,account.owner_uid,account.version,account.environment,account.merchant_id]));
}
const base64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unbase64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
async function encryptionKey(env, usage) {
  if (!encryptionReady(env)) reject('金流金鑰儲存尚未開通',503);
  const bytes = Uint8Array.from(env.STORE_SHOPLINE_ENCRYPTION_KEY.match(/../g), part => parseInt(part,16));
  return crypto.subtle.importKey('raw',bytes,'AES-GCM',false,[usage]);
}
async function encrypt(env,account,secrets) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:additionalData(account)},
    await encryptionKey(env,'encrypt'),encoder.encode(JSON.stringify(secrets)));
  return base64(iv)+'.'+base64(cipher);
}
async function decrypt(env,account) {
  const [iv,cipher] = account.credentials.split('.');
  const bytes = await crypto.subtle.decrypt({name:'AES-GCM',iv:unbase64(iv),additionalData:additionalData(account)},
    await encryptionKey(env,'decrypt'),unbase64(cipher));
  return JSON.parse(decoder.decode(bytes));
}
function latestAccount(db,shop,owner,forCheckout=false) {
  return statement(db,`SELECT a.* FROM store_shopline_accounts a JOIN store_shop_stores s ON s.id=a.shop_id
    JOIN users u ON u.line_id=s.owner_uid WHERE a.shop_id=? AND s.owner_uid=? AND ${forCheckout?fullRole:vendorRoleSql()}
    AND a.owner_uid=s.owner_uid AND a.version=(SELECT MAX(version) FROM store_shopline_accounts WHERE shop_id=s.id)`,shop,owner).first();
}
export async function publicStoreShortLink(request,db,code) {
  const unavailable=()=>new Response('找不到可瀏覽的店家',{status:404,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
  if (!['GET','HEAD'].includes(request.method) || !/^[A-Za-z0-9_-]{21}[AQgw]$/.test(code)) return unavailable();
  const bytes=unbase64(code.replace(/-/g,'+').replace(/_/g,'/')+'==');
  const hex=Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
  const id=hex.replace(/^(........)(....)(....)(....)(............)$/,'$1-$2-$3-$4-$5');
  const shop=await statement(db,`SELECT 1 FROM store_shop_stores s JOIN users u ON u.line_id=s.owner_uid
    WHERE s.id=? AND s.status='active' AND ${retailRoleSql()}`,id).first();
  if(!shop)return unavailable();
  const url=new URL('https://fangwl591021.github.io/LINE-/store-shop.html');
  url.searchParams.set('shop',id);
  return new Response(null,{status:302,headers:{Location:url.href,'Cache-Control':'no-store'}});
}
export async function checkoutAccount(db,env,shop) {
  if (!encryptionReady(env) || !providerOrigins[env.STORE_SHOPLINE_CHECKOUT_ENV]) return null;
  const account=await latestAccount(db,shop.id,shop.owner_uid,true);
  return activeCard(env,account)?account:null;
}
export function accountVersionGuard(db,shop,version) {
  return statement(db,'SELECT * FROM store_shopline_accounts WHERE shop_id=? AND version=?',shop,version).first();
}

export async function merchantShopline(db,env,user,shop,data) {
  if (!canAccessOwnVendorPortal(user.role)) reject('僅雙向完整版店家與總管可維護本人店家的金流',403);
  const latestVersion=async()=>((await statement(db,'SELECT COALESCE(MAX(version),0) AS version FROM store_shopline_accounts WHERE shop_id=?',shop.id).first()).version);
  if (data) {
    const prior=await latestAccount(db,shop.id,user.line_id);
    const version=(await latestVersion())+1;
    if (data.version!==version-1) reject('金流設定已更新，請重新載入');
    if (!['sandbox','production'].includes(data.environment) || !isId(data.merchant_id,32) || typeof data.enabled!=='boolean')
      reject('請確認特店代號、環境及啟用狀態',400);
    const account={shop_id:shop.id,owner_uid:user.line_id,version,environment:data.environment,merchant_id:data.merchant_id};
    const unchanged=prior?.environment===account.environment && prior.merchant_id===account.merchant_id;
    const replace=Boolean(data.api_key || data.sign_key);
    if ((replace || !unchanged) && (!validKey(data.api_key) || !validKey(data.sign_key))) reject('請填寫完整 API Key 和 Sign Key',400);
    const secrets=replace?{api_key:data.api_key,sign_key:data.sign_key}:await decrypt(env,prior);
    const credentials=await encrypt(env,account,secrets);
    const result=await statement(db,`INSERT INTO store_shopline_accounts (shop_id,owner_uid,version,environment,merchant_id,credentials,enabled,created_at)
      SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM store_shop_stores s JOIN users u ON u.line_id=s.owner_uid
       WHERE s.id=? AND s.owner_uid=? AND ${vendorRoleSql()})
      AND COALESCE((SELECT MAX(version) FROM store_shopline_accounts WHERE shop_id=?),0)=?
      AND NOT EXISTS(SELECT 1 FROM store_shopline_accounts WHERE environment=? AND merchant_id=? AND (shop_id!=? OR owner_uid!=?))`,
      shop.id,user.line_id,version,account.environment,account.merchant_id,credentials,Number(data.enabled),new Date().toISOString(),
      shop.id,user.line_id,shop.id,version-1,account.environment,account.merchant_id,shop.id,user.line_id).run();
    if (!result.meta.changes) reject('店家資格、設定版本或特店代號有衝突，請重新查詢');
  }
  const account=await latestAccount(db,shop.id,user.line_id);
  return {
    shop_id:shop.id,shop_name:shop.name,merchant_id:account?.merchant_id||'',version:account?.version??await latestVersion(),
    environment:account?.environment||'production',enabled:!!account?.enabled,key_configured:!!account,
    setup_available:encryptionReady(env),checkout_enabled:storePlanForRole(user.role).id==='full'&&activeCard(env,account),
  };
}

export async function merchantTransactions(db,user,shop,page) {
  if (!canAccessOwnVendorPortal(user.role)) reject('僅雙向完整版店家與總管可查詢本人店家的交易',403);
  const {results}=await statement(db,`SELECT p.order_id,p.state,p.trade_id,p.session_id,p.created_at,p.updated_at,
    o.total_cents,o.received_cents,a.environment FROM store_shopline_orders p
    JOIN store_commerce_orders o ON o.id=p.order_id JOIN store_shop_stores s ON s.id=p.shop_id
    JOIN users u ON u.line_id=s.owner_uid
    JOIN store_shopline_accounts a ON a.shop_id=p.shop_id AND a.version=p.account_version
    WHERE p.shop_id=? AND s.owner_uid=? AND ${vendorRoleSql()}
    ORDER BY p.created_at DESC,p.order_id DESC LIMIT 21 OFFSET ?`,shop.id,user.line_id,page*20).all();
  return {transactions:results.slice(0,20),has_more:results.length>20,page};
}

async function providerCall(fetcher,account,secrets,operation,body,once='') {
  const response=await fetcher(new URL('/api/v1/trade/sessions/'+operation,providerOrigins[account.environment]).href,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
    headers:{'Content-Type':'application/json',merchantId:account.merchant_id,apiKey:secrets.api_key,
      requestId:referenceId(crypto.randomUUID()),...(once?{idempotentKey:once}:{})},
    body:JSON.stringify(body)
  }).catch(()=>null);
  if(!response?.ok) reject('金流結果待查核，請保留原訂單',503);
  return response.json().catch(()=>reject('金流結果待查核，請保留原訂單',503));
}
const amount = value => ({currency:'TWD',value});
const phone = value => '+886'+value.slice(1);
const address = (city,district,street,postcode) => ({
  countryCode:'TW',city,district,street,...(postcode?{postcode}:{}),
});
function returnURL(env,order) {
  const liff=String(env.POINT_LIFF_ID || env.LIFF_ID || '1660923784-vViMTZ1y').trim();
  if (!/^\d+-[A-Za-z0-9]+$/.test(liff)) reject('付款返回頁尚未設定',503);
  const url=new URL('https://liff.line.me/'+liff);
  url.searchParams.set('shopSection','online-orders');
  url.searchParams.set('commerceOrder',order.id);
  return url.href;
}

async function providerCheckoutBody(env,order,request) {
  const snapshot=receiptState(order),{buyer,customer,billing}=snapshot;
  const buyerInfo={lastName:buyer.name,phone:phone(buyer.phone),...(buyer.email?{email:buyer.email}:{})};
  const post=customer.carrier==='POST';
  const delivery={POST:'中華郵政',FAMILY:'全家店到店',SEVEN:'7-11 店到店',PICKUP:'到店取貨'}[customer.carrier];
  const deliveryAddress=address(customer.city,customer.district,post?customer.address:customer.store_info,customer.postal_code);
  let discount=snapshot.discount_cents;
  const products=snapshot.items.flatMap(item=>{
    const used=Math.min(discount,item.max_points*100);
    discount-=used;
    const net=item.line_total_cents-used, extra=net%item.quantity;
    const unit=Math.floor(net/item.quantity),desc='原單價 '+item.price_cents/100+' 元，本品折抵 '+used/100+' 元';
    const product={id:item.id,name:item.title,desc};
    return [
      {...product,quantity:item.quantity-extra,amount:amount(unit)},
      ...(extra?[{...product,id:item.id+'-2',quantity:extra,amount:amount(unit+1)}]:[]),
    ];
  });
  if(snapshot.shipping_fee_cents)products.push({id:'shipping',name:'運費',quantity:1,amount:amount(snapshot.shipping_fee_cents)});
  const ip=request.headers.get('CF-Connecting-IP');
  if (!ip || !billing || discount!==0 || products.reduce((sum,item)=>sum+item.amount.value*item.quantity,0)!==order.total_cents)
    reject('金流結帳資料不完整，請從原訂單查詢',422);
  const digest=await crypto.subtle.digest('SHA-256',encoder.encode(order.shop_id+':'+order.buyer_uid));
  const customerId=Array.from(new Uint8Array(digest).slice(0,16),byte=>byte.toString(16).padStart(2,'0')).join('');
  const paymentReturn=returnURL(env,order);
  return {
    referenceId:referenceId(order.id),amount:amount(order.total_cents),language:'zh-TW',mode:'regular',expireTime:30,
    returnUrl:paymentReturn,allowPaymentMethodList:['CreditCard'],
    order:{products,shipping:{shippingMethod:delivery,carrier:delivery,
      personalInfo:{lastName:customer.name,phone:phone(customer.phone),address:deliveryAddress}},
      billing:{personalInfo:{...buyerInfo,address:address(billing.city,billing.district,billing.address,billing.postal_code)}},
      customer:{referenceCustomerId:customerId,personalInfo:buyerInfo},
      client:{ip,transactionWebSite:new URL(paymentReturn).hostname,userAgent:(request.headers.get('User-Agent')||'').slice(0,128)}
    }
  };
}
const readPayment = (db,orderId) => statement(db,'SELECT * FROM store_shopline_orders WHERE order_id=?',orderId).first();
export const canCancelShopline = async (db,order) => {
  const payment=await readPayment(db,order.id);
  return !payment || payment.state==='expired';
};
export const shoplineCancelSql = noSession;

function safeCheckoutURL(account,value) {
  let url;try{url=new URL(value);}catch{return '';}
  return url.origin===providerOrigins[account.environment] && url.pathname==='/checkout/session' &&
    !url.username && !url.password && url.searchParams.has('sessionToken')?url.href:'';
}
function verifiedSession(account,order,data) {
  const url=safeCheckoutURL(account,data?.sessionUrl);
  if (!isId(data?.sessionId,32) || data.referenceId!==referenceId(order.id) ||
      data.amount?.currency!=='TWD' || Number(data.amount.value)!==order.total_cents ||
      !orderStates.includes(data.status) || !url) reject('金流訂單編號、狀態或金額有差異，須查核',409);
  return {url,id:data.sessionId};
}
async function commitPaid(db,order,payment,tradeId) {
  if (!isId(tradeId)) reject('金流交易編號有誤');
  const now=new Date().toISOString();
  const [,updated]=await db.batch([
    statement(db,`UPDATE store_shopline_orders SET state='paid',trade_id=?,updated_at=? WHERE order_id=?
      AND state IN ('creating','created','processing','expired') AND EXISTS(SELECT 1 FROM store_commerce_orders
      WHERE id=? AND payment_status='pending' AND points_status IN ('none','debited') AND total_cents=? AND shop_id=?)`,
      tradeId,now,order.id,order.id,order.total_cents,payment.shop_id),
    statement(db,`UPDATE store_commerce_orders SET payment_status='paid',paid_at=?,received_cents=total_cents,
      version=version+1,updated_at=? WHERE id=? AND payment_status='pending' AND points_status IN ('none','debited')
      AND EXISTS(SELECT 1 FROM store_shopline_orders WHERE order_id=? AND state='paid' AND trade_id=?)`,
      now,now,order.id,order.id,tradeId),
  ]);
  if (updated.meta.changes!==1 && !(await statement(db,"SELECT 1 FROM store_shopline_orders WHERE order_id=? AND state='paid' AND trade_id=?",order.id,tradeId).first()))
    reject('金流已回報付款，原訂單狀態須人工核對');
}
async function applySession(db,account,order,payment,data) {
  const {id,url}=verifiedSession(account,order,data);
  if (payment.session_id && payment.session_id!==id) reject('金流結帳編號不符');
  const now=new Date().toISOString();
  const saved=await statement(db,`UPDATE store_shopline_orders SET state=CASE WHEN state IN ('creating','created','processing') THEN ? ELSE state END,
    session_id=?,checkout_url=?,updated_at=? WHERE order_id=? AND (session_id IS NULL OR session_id=?)`,
    data.status==='CREATED'||data.status==='EXPIRED'?'created':'processing',id,url,now,order.id,id).run();
  if(saved.meta.changes!==1)reject('金流結帳編號不符');
  if (data.status==='SUCCEEDED') {
    const confirmed=data.paymentDetails?.filter(detail=>detail.status==='SUCCEEDED');
    if (confirmed?.length===1) await commitPaid(db,order,payment,confirmed[0].tradeOrderId);
  } else if (data.status==='EXPIRED' && !data.paymentDetails?.some(detail=>!['FAILED','EXPIRED','CANCELLED'].includes(detail.status))) {
    await statement(db,"UPDATE store_shopline_orders SET state='expired',updated_at=? WHERE order_id=? AND state='created'",now,order.id).run();
  }
}
export async function reconcileShopline(db,env,order,fetcher) {
  const payment=await readPayment(db,order.id);
  if (!payment?.session_id || payment.state==='paid' || order.payment_status!=='pending') return;
  const account=await accountVersionGuard(db,payment.shop_id,payment.account_version);
  const result=await providerCall(fetcher,account,await decrypt(env,account),'query',{sessionId:payment.session_id});
  await applySession(db,account,order,payment,result);
}
export async function startShopline(db,env,order,request,fetcher) {
  const snapshot=receiptState(order);
  if (snapshot.payment_method!=='SHOPLINE' || order.total_cents<=0 || order.payment_status!=='pending' ||
      !readyPoints.includes(order.points_status)) reject('此訂單尚不能進入金流付款');
  const account=await accountVersionGuard(db,order.shop_id,snapshot.payment_account_version);
  if (!activeCard(env,account) || !await statement(db,`SELECT 1 FROM store_shop_stores s JOIN users u ON u.line_id=s.owner_uid
     WHERE s.id=? AND s.owner_uid=? AND ${fullRole}`,order.shop_id,account.owner_uid).first())
    reject('此店家的付款環境暫停，請保留原訂單',503);
  let payment=await readPayment(db,order.id);
  if (payment?.session_id) {
    await reconcileShopline(db,env,order,fetcher);
    payment=await readPayment(db,order.id);
    if (payment.state!=='created') return {state:payment.state};
    return {state:'created',checkout_url:safeCheckoutURL(account,payment.checkout_url)};
  }
  if (payment) reject('金流建立結果待查核，請在原訂單重新查詢',503);
  const body=await providerCheckoutBody(env,order,request),secrets=await decrypt(env,account);
  const now=new Date().toISOString();
  const claim=await statement(db,`INSERT INTO store_shopline_orders(order_id,reference_id,shop_id,account_version,state,created_at,updated_at)
    SELECT ?,?,?,?,'creating',?,? WHERE EXISTS(SELECT 1 FROM store_commerce_orders WHERE id=? AND version=?
      AND payment_status='pending' AND points_status IN ('none','debited'))
      AND EXISTS(SELECT 1 FROM store_shop_stores s JOIN users u ON u.line_id=s.owner_uid
      WHERE s.id=? AND s.owner_uid=? AND ${fullRole}) ON CONFLICT(order_id) DO NOTHING`,
    order.id,body.referenceId,order.shop_id,account.version,now,now,order.id,order.version,order.shop_id,account.owner_uid).run();
  if (!claim.meta.changes) reject('原訂單已更新，請重新查詢');
  const result=await providerCall(fetcher,account,secrets,'create',body,body.referenceId);
  await applySession(db,account,order,{shop_id:order.shop_id},result);
  payment=await readPayment(db,order.id);
  return {state:payment.state,...(payment.state==='created'?{checkout_url:payment.checkout_url}:{})};
}

export async function verifyShoplineSignature(request,raw,signKey) {
  const timestamp=request.headers.get('timestamp')||'',sign=request.headers.get('sign')||'';
  if (!/^\d{13}$/.test(timestamp) || Math.abs(Date.now()-Number(timestamp))>5*60*1000 || !/^[0-9a-f]{64}$/i.test(sign))
    return false;
  const key=await crypto.subtle.importKey('raw',encoder.encode(signKey),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const signature=Uint8Array.from(sign.match(/../g),part=>parseInt(part,16));
  return crypto.subtle.verify('HMAC',key,signature,encoder.encode(timestamp+'.'+raw));
}

export async function shoplineWebhook(db,env,request,raw,event,fetcher) {
  const data=event?.data;
  if (!['session.created','session.expired','session.succeeded','trade.succeeded'].includes(event?.type)) return;
  const trade=event.type==='trade.succeeded';
  const reference=trade?(data?.referenceOrderId||data?.order?.referenceOrderId):data?.referenceId;
  if (!/^[0-9a-f]{32}$/i.test(reference||'')) reject('金流通知資料不完整',400);
  const payment=await statement(db,'SELECT * FROM store_shopline_orders WHERE reference_id=?',reference).first();
  if (!payment) return;
  const account=await accountVersionGuard(db,payment.shop_id,payment.account_version);
  const secrets=await decrypt(env,account);
  if (request.headers.get('merchantId') && request.headers.get('merchantId')!==account.merchant_id) reject('金流特店不符',401);
  if (!await verifyShoplineSignature(request,raw,secrets.sign_key)) reject('金流通知簽章有誤',401);
  const order=await statement(db,'SELECT * FROM store_commerce_orders WHERE id=? AND shop_id=?',payment.order_id,payment.shop_id).first();
  if (!order || receiptState(order).payment_method!=='SHOPLINE') reject('金流通知找不到對應訂單',404);
  if (trade) {
    if (data?.order?.merchantId!==account.merchant_id || data.order.referenceOrderId!==reference ||
        (data.sessionId && payment.session_id && data.sessionId!==payment.session_id) ||
        data.status!=='SUCCEEDED' || data.payment?.autoCapture===false ||
        data.payment?.paidAmount?.currency!=='TWD' || Number(data.payment.paidAmount.value)!==order.total_cents) reject('金流通知店家或金額不符');
    await commitPaid(db,order,payment,data.tradeOrderId);
    return;
  }
  if (!isId(data?.sessionId,32) || (payment.session_id && payment.session_id!==data.sessionId)) reject('金流結帳編號不符');
  if (payment.state==='paid') return;
  if(event.type==='session.expired'){
    const result=await providerCall(fetcher,account,secrets,'query',{sessionId:data.sessionId});
    if(result?.sessionId!==data.sessionId)reject('金流結帳編號不符');
    await applySession(db,account,order,payment,result);
    return;
  }
  await applySession(db,account,order,payment,data);
}
