// Catalog and read-only sales. No point writes or cashier execution calls.
import {readShopSales} from './store-shop-sales.mjs';
import {recognizeStoreBank} from './store-bank-ocr.mjs';
import {recognizeProductDm,ProductDmError} from './store-product-ocr.mjs';
import {CardLinks} from './card-links.mjs';
import {generateStoreDraft,polishStoreIntro,StoreDraftError} from './store-ai-draft.mjs';
import {publicPartnerShops,newestPartnerShops} from './store-partner-catalog.mjs';
import {catalogOrder,CatalogOrderError} from './store-catalog-order.mjs';
import {storePinningEnabled} from './store-pinning-state.mjs';
import {readPublicProducts,ProductDiscoveryError} from './store-product-discovery.mjs';
import {requireListingReview,ListingReviewError,listingReviewFailure} from './store-listing-review.mjs';
import {uploadStoreCoverVideo,verifyStoreCoverVideo,StoreCoverVideoError,readCoverFrameSource} from './store-cover-video.mjs';
import {brandedStoreInviteUrl} from '../js/modules/store-public-link.mjs';
import {RETAIL_ROLES,storePlanForRole,retailRoleSql,productQuotaSql} from '../js/modules/store-cooperation-plans.mjs';
const roles = RETAIL_ROLES;
const categories = ['','食','宿','遊','購','行','服務','製造'];
const publicColumns = `s.id,s.name,s.description,s.category,s.address,s.phone,s.hours,s.image_url,s.cover_video_url,s.status,s.version,s.updated_at,(EXISTS(SELECT 1 FROM users u WHERE u.line_id=s.owner_uid AND ${retailRoleSql()})) AS merchant_enabled,(EXISTS(SELECT 1 FROM users u WHERE u.line_id=s.owner_uid AND lower(u.role) IN ('store','店長','admin','總管'))) AS pickup_enabled,(EXISTS(SELECT 1 FROM store_shop_products p WHERE p.shop_id=s.id AND p.status='active')) AS has_active_products`;
export const eligible = `EXISTS (SELECT 1 FROM users u WHERE u.line_id=s.owner_uid AND ${retailRoleSql()})`;
const headers = { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store', 'Access-Control-Allow-Origin':'*', 'Access-Control-Allow-Headers':'Content-Type, Authorization, X-Store-Video-Size', 'Access-Control-Allow-Methods':'GET, POST, OPTIONS' };
export class ShopError extends Error { constructor(message,status=400) { super(message); this.status=status; } }
const fail = (message,status) => { throw new ShopError(message,status); };
const reply = (data,status=200) => new Response(JSON.stringify(data),{status,headers});
function field(data,key,max,required=false) {
  const value=data[key] ?? '';
  if(typeof value!=='string' || value.length>max) fail(`${key} 格式或長度不正確`);
  if(required && !value.trim()) fail(`${key} 不可空白`);
  return value.trim();
}
function choice(value,values,label) { if(!values.includes(value)) fail(`${label} 不正確`); return value; }
function integer(value,max,label) { if(!Number.isSafeInteger(value)||value<0||value>max) fail(`${label} 必須是有效的非負整數`); return value; }
function imageUrl(data) {
  const value=field(data,'image_url',2048); if(!value) return '';
  let url; try { url=new URL(value); } catch { fail('圖片網址不正確'); }
  if(url.protocol!=='https:'||url.username||url.password) fail('圖片須使用 HTTPS 網址');
  return url.href;
}
export function normalizeStore(data) {
  return {name:field(data,'name',80,true),description:field(data,'description',2000),category:field(data,'category',40),address:field(data,'address',200),phone:field(data,'phone',40),hours:field(data,'hours',200),image_url:imageUrl(data),status:choice(data.status,['draft','active'],'店面狀態')};
}
export function normalizeProduct(data) {
  const type=choice(data.redeem_type,['none','fixed','percent','full'],'折抵規則');
  const value=integer(data.redeem_value,type==='percent'?100:1000000,'折抵上限');
  if(['none','full'].includes(type)&&value!==0) fail('不折抵或全額折抵的數值須為 0');
  if(['fixed','percent'].includes(type)&&value===0) fail('折抵上限必須大於 0');
  return {title:field(data,'title',100,true),description:field(data,'description',3000),image_url:imageUrl(data),price_cents:integer(data.price_cents,100000000,'價格'),redeem_type:type,redeem_value:value,status:choice(data.status,['draft','active','archived'],'商品狀態'),category:choice(data.category ?? '',categories,'商品分類'),purchase_mode:choice(data.purchase_mode===undefined?'in_store':data.purchase_mode,['in_store','online'],'銷售方式'),shipping_fee_cents:data.shipping_fee_cents==null?null:integer(data.shipping_fee_cents,1000000,'單件運費')};
}
// A free redemption merchant's published product must actually accept shopping money.
// Drafts/archives and the full/admin plans retain their existing independent policies.
export function requireProductRedemption(product,role){
  if(storePlanForRole(role).id==='redeem'&&product.status==='active'&&product.redeem_type==='none')fail('折抵店家上架商品須設定購物金折抵政策；請選擇指定點數、百分比或全額折抵，或先存草稿');
}
// Numeric delivery metadata only: never publish, change content or bypass review.
export function isShippingOnlyUpdate(value,previous){
  return !!previous&&previous.status!=='archived'&&value.shipping_fee_cents!==(previous.shipping_fee_cents??null)&&Object.entries(value).every(([key,v])=>key==='shipping_fee_cents'||v===previous[key]);
}
export async function readJson(request,maxBytes=16000) {
  const reader=request.body?.getReader(); if(!reader) fail('缺少資料');
  const chunks=[]; let size=0;
  while(true) {
    const {value,done}=await reader.read(); if(done) break;
    size+=value.length; if(size>maxBytes) { await reader.cancel(); fail('資料過大',413); }
    chunks.push(value);
  }
  const bytes=new Uint8Array(size); let offset=0;
  for(const chunk of chunks) { bytes.set(chunk,offset); offset+=chunk.length; }
  try {
    const data=JSON.parse(new TextDecoder().decode(bytes));
    if(!data||typeof data!=='object'||Array.isArray(data)) fail('資料格式錯誤');
    return data;
  } catch { fail('資料格式錯誤'); }
}
async function actor(request,db,fetcher) {
  const token=request.headers.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1];
  if(!token||token.length>4096) fail('請先登入後再管理商城',401);
  const response=await fetcher('https://api.line.me/v2/profile',{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(8000)});
  if(!response.ok) fail('登入已失效，請重新登入',401);
  const profile=await response.json();
  if(!/^U[0-9a-f]{32}$/i.test(profile.userId||'')) fail('登入身分無效',401);
  const row=await db.prepare('SELECT line_id,role FROM users WHERE line_id=? LIMIT 1').bind(profile.userId).first();
  if(!row||!roles.includes(String(row.role).toLowerCase())) fail('僅已登記的店家可管理自己的商城',403);
  return {uid:profile.userId,role:row.role,limit:storePlanForRole(row.role).productLimit};
}
const own=(db,uid)=>db.prepare('SELECT * FROM store_shop_stores WHERE owner_uid=?').bind(uid).first();
async function canImportOwnCard(db,uid,role) {
  const plan=storePlanForRole(role).id;
  if(plan!=='admin')return plan==='full';
  return !!await db.prepare("SELECT 1 AS allowed FROM app_meta WHERE key=? AND value='enabled'").bind('store_shop_card_import:'+uid).first();
}
async function ownShopCard(db,uid) {
  const card=await db.prepare(`SELECT c.company_name,c.address,c.mobile,c.office_phone,c.fax,c.services,c.custom_config,c.image_url,c.tax_id
    FROM card_contacts c JOIN users u ON u.line_id=?
    WHERE c.source_type='self_profile' AND COALESCE(c.archived_at,'')='' AND COALESCE(c.merged_into_row_id,'')=''
      AND COALESCE(NULLIF(c.profile_user_id,''),NULLIF(c.line_id,''),c.owner_user_id) IN (u.line_id,NULLIF(u.row_id,''))
      AND c.row_id NOT GLOB 'CARD_VIDEO_*'
    AND lower(coalesce(c.custom_config,'')) NOT LIKE '%"cardversion":"video"%'
    ORDER BY CASE WHEN c.row_id GLOB 'CARD_STD_*' THEN 0 WHEN c.row_id GLOB 'CARD_POSTER_*' OR c.row_id GLOB 'CARD_SQUARE_*' THEN 2 ELSE 1 END,c.updated_at DESC,c.row_id DESC LIMIT 1`).bind(uid).first();
  if(!card)return null;
  const value=(text,max)=>typeof text==='string'?text.trim().slice(0,max):'';
  const phones=CardLinks.recognized(card);
  const phone=phones.find(link=>link.l==='公司電話')||phones.find(link=>link.l==='行動電話');
  const config=CardLinks.parse(card.custom_config);
  let cover='';
  for(const url of [config.imgUrl,config.imgUrlLandscape,card.image_url,config.imgUrlPortrait,config.imgUrlSquare]){
    try {cover=imageUrl({image_url:url});} catch {continue;}
    if(cover)break;
  }
  return {name:value(card.company_name,80),description:value(card.services,2000)||value(config.desc,2000),
    address:value(card.address,200),phone:phone?.u.slice(4)||'',tax_id:/^\d{8}$/.test(card.tax_id)?card.tax_id:'',image_url:cover};
}
async function productPage(db,id,privateView,after='') {
  if(after.length>80)fail('商品分頁格式不正確');
  const rows=(await db.prepare(`SELECT id,shop_id,title,description,image_url,price_cents,redeem_type,redeem_value,status,category,purchase_mode,shipping_fee_cents,version,updated_at FROM store_shop_products WHERE shop_id=? AND status ${privateView?"!= 'archived'":"= 'active'"} AND id>? ORDER BY id LIMIT 101`).bind(id,after).all()).results;
  return {products:rows.slice(0,100),product_next:rows.length>100?rows[99].id:''};
}
async function management(db,shop,role,after='') {
  const plan=storePlanForRole(role);
  const count=shop?await db.prepare("SELECT count(*) AS total FROM store_shop_products WHERE shop_id=? AND status!='archived'").bind(shop.id).first():{total:0};
  return {success:true,shop:publicStore(shop),store_invite_url:shop?.status==='active'?brandedStoreInviteUrl(shop.id):'',...(shop?await productPage(db,shop.id,true,after):{products:[],product_next:''}),product_count:count.total,product_limit:plan.productLimit,cooperation_plan:plan};
}
// Catalog-only quota; this does not grant cashier, payment or order-management access.
export const capacity = `EXISTS(SELECT 1 FROM users u WHERE u.line_id=? AND u.role IS ? AND ${retailRoleSql()} AND ${productQuotaSql('u.role',"SELECT count(*) FROM store_shop_products p WHERE p.shop_id=? AND p.status!='archived' AND p.id!=?")})`;
function publicStore(shop) { if(!shop) return null; const {owner_uid,...visible}=shop; return visible; }
export async function handleStoreShop(request,env,fetcher=fetch) {
  const url=new URL(request.url);
  if(!(url.pathname==='/v1/store-shop'||url.pathname.startsWith('/v1/store-shop/'))) return null;
  if(url.pathname.startsWith('/v1/store-shop/cover-frame/')){
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'GET, HEAD, OPTIONS','Access-Control-Allow-Headers':'Range'}});
    try{return await readCoverFrameSource(request,env);}catch{return reply({success:false,error:'影片暫時無法讀取'},503);}
  }
  if(request.method==='OPTIONS') return new Response(null,{status:204,headers});
  try {
    const db=env.ACTMASTER_DB;
    if(request.method==='GET'&&url.pathname==='/v1/store-shop/products')return reply(await readPublicProducts(db,url.searchParams,eligible));
    if(request.method==='GET'&&url.pathname==='/v1/store-shop') {
      const pinning=storePinningEnabled(env);
      const pinJoin=pinning?" LEFT JOIN store_catalog_pins cp ON cp.source='shop' AND cp.entity_id=s.id":'';
      const pinColumn=pinning?',COALESCE(cp.pinned,0) AS pinned':'';
      const visiblePin=shop=>pinning?{...shop,pinned:shop.pinned===1}:shop;
      const id=url.searchParams.get('shop');
      if(id) {
        if(id.length>80) fail('店面編號不正確');
        const shop=await db.prepare(`SELECT ${publicColumns}${pinColumn} FROM store_shop_stores s${pinJoin} WHERE s.id=? AND s.status='active' AND ${eligible}`).bind(id).first();
        if(!shop) {
          const partner=(await publicPartnerShops(db,{id,pinning}))[0];
          if(partner)return reply({success:true,shop:visiblePin(partner),products:[],product_next:''});
          fail('店面尚未開放或已下架',404);
        }
        return reply({success:true,shop:visiblePin(shop),...await productPage(db,id,false,url.searchParams.get('product_after')||'')});
      }
      if(url.searchParams.get('discovery')==='newest'){
        const rows=(await db.prepare(`SELECT ${publicColumns},COALESCE(julianday(o.published_at),0) AS discovery_published_at
          FROM store_shop_stores s LEFT JOIN store_publication_order o ON o.source='shop' AND o.entity_id=s.id
          WHERE s.status='active' AND ${eligible} ORDER BY discovery_published_at DESC,s.id DESC LIMIT 3`).bind().all()).results;
        const combined=[...rows,...await newestPartnerShops(db)].sort((a,b)=>b.discovery_published_at-a.discovery_published_at||(a.id<b.id?1:a.id>b.id?-1:0));
        return reply({success:true,shops:combined.slice(0,3).map(({discovery_published_at,...visible})=>visible),next:''});
      }
      const query=(url.searchParams.get('q')||'').trim().slice(0,80);
      const cursor=url.searchParams.get('after')||'';
      const order=catalogOrder(url.searchParams.get('seed')||'',cursor,pinning);
      const category=choice(url.searchParams.get('category')||'',categories,'店家業種');
      const rows=(await db.prepare(`SELECT ${publicColumns}${order.select('s.id')} FROM store_shop_stores s${pinJoin} WHERE s.status='active' AND ${eligible} AND ${order.where('s.id')} AND (instr(s.name,?)>0 OR instr(s.category,?)>0 OR instr(s.address,?)>0) AND (?='' OR s.category=?) ORDER BY ${order.by('s.id')} LIMIT 41`).bind(...order.args,query,query,query,category,category).all()).results;
      const combined=[...rows,...await publicPartnerShops(db,{q:query,category,order,pinning})].sort(order.compare);
      return reply({success:true,shops:combined.slice(0,40).map(({catalog_rank,...shop})=>visiblePin(shop)),next:combined.length>40?order.cursor(combined[39]):''});
    }
    const manage=request.method==='GET'&&url.pathname==='/v1/store-shop/manage';
    const sales=request.method==='GET'&&url.pathname==='/v1/store-shop/sales';
    const writeStore=request.method==='POST'&&url.pathname==='/v1/store-shop/store';
    const uploadCover=request.method==='POST'&&url.pathname==='/v1/store-shop/cover-video';
    const writeProduct=request.method==='POST'&&url.pathname==='/v1/store-shop/product';
    const recognizeBank=request.method==='POST'&&url.pathname==='/v1/store-shop/bank-ocr';
    const recognizeDm=request.method==='POST'&&url.pathname==='/v1/store-shop/product-ocr';
    const storeDraft=request.method==='POST'&&url.pathname==='/v1/store-shop/store-ai-draft';
    const polish=request.method==='POST'&&url.pathname==='/v1/store-shop/polish-intro';
    const importCard=request.method==='GET'&&url.pathname==='/v1/store-shop/my-card';
    if(!importCard&&!polish&&!manage&&!sales&&!writeStore&&!writeProduct&&!recognizeBank&&!recognizeDm&&!storeDraft&&!uploadCover) fail('不支援此商城操作',404);
    const {uid,role,limit}=await actor(request,db,fetcher);
    if(uploadCover)return reply(await uploadStoreCoverVideo(request,env,uid,async()=>!!await db.prepare(`SELECT 1 AS allowed FROM users WHERE line_id=? AND role IS ? AND ${retailRoleSql('role')}`).bind(uid,role).first()));
    if(storeDraft){
      if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))fail('請使用 JSON 草稿資料',415);
      return reply(await generateStoreDraft(await readJson(request,4096),env,uid,fetcher));
    }
    if(importCard||polish){
      if(!await canImportOwnCard(db,uid,role))fail('此帳號尚未開通名片匯入',403);
      if(importCard)return reply({success:true,card:await ownShopCard(db,uid)});
      return reply(await polishStoreIntro(await readJson(request),env,uid,fetcher));
    }
    const shop=await own(db,uid);
    if(recognizeBank){
      if(!shop||!storePlanForRole(role).canOnline)fail('請先建立自己的商城店面。',403);
      const data=await readJson(request,Math.ceil(4*1024*1024*4/3)+1024);
      return reply(await recognizeStoreBank(data,env,shop.id,fetcher));
    }
    if(recognizeDm){
      if(!shop)fail('請先儲存店面，再辨識 DM',400);
      const data=await readJson(request,Math.ceil(4*1024*1024*4/3)+1024);
      return reply(await recognizeProductDm(data,env,shop.id,fetcher));
    }
    if(sales) {
      if(!shop) fail('請先建立店面',404);
      const result=await readShopSales(db,uid,url.searchParams);
      return reply(result,result.success?200:400);
    }
    if(manage) {
      const result=await management(db,shop,role,url.searchParams.get('product_after')||'');
      if(url.searchParams.get('card_prefill')==='1')result.can_import_own_card=await canImportOwnCard(db,uid,role);
      if(!shop&&result.can_import_own_card){
        try {result.card_prefill=await ownShopCard(db,uid);}
        catch {result.card_prefill_unavailable=true;}
      }
      return reply(result);
    }
    const data=await readJson(request); const now=new Date().toISOString();
    if(writeStore) {
      const value=normalizeStore(data);
      if(!shop&&data.version!==0)fail('店面狀態已改變，請重新載入',409);
      if(shop&&integer(data.version,1000000000,'版本')!==shop.version)fail('資料已被更新，請重新載入後再編輯',409);
      const video=await verifyStoreCoverVideo(env,uid,data.cover_video_url===undefined?(shop?.cover_video_url??''):data.cover_video_url,value.image_url,value.status);
      const vals=[...Object.values(value),video.url];
      await requireListingReview({value:{...value,cover_video_identity:video.identity},scope:'store:'+uid,uid,env,fetcher});
      if(!shop) {
        if(data.version!==0) fail('店面狀態已改變，請重新載入',409);
        try { const result=await db.prepare(`INSERT INTO store_shop_stores (id,owner_uid,name,description,category,address,phone,hours,image_url,status,cover_video_url,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM users WHERE line_id=? AND role IS ? AND ${retailRoleSql('role')})`).bind(crypto.randomUUID(),uid,...vals,now,uid,role).run();if(!result.meta.changes)fail('上架身分已變更，請重新登入確認',403); }
        catch(error) { if(String(error.message).includes('UNIQUE')) fail('店面已建立，請重新載入',409); throw error; }
      } else {
        const version=integer(data.version,1000000000,'版本');
        const result=await db.prepare(`UPDATE store_shop_stores SET name=?,description=?,category=?,address=?,phone=?,hours=?,image_url=?,status=?,cover_video_url=?,updated_at=?,version=version+1 WHERE id=? AND owner_uid=? AND version=? AND EXISTS(SELECT 1 FROM users WHERE line_id=? AND role IS ? AND ${retailRoleSql('role')})`).bind(...vals,now,shop.id,uid,version,uid,role).run();
        if(!result.meta.changes) fail('資料已被更新，請重新載入後再編輯',409);
      }
      return reply(await management(db,await own(db,uid),role));
    }
    if(!shop) fail('請先建立店面');
    const id=field(data,'id',80);
    const previous=id?await db.prepare('SELECT * FROM store_shop_products WHERE id=? AND shop_id=?').bind(id,shop.id).first():null;
    if(id&&(!previous||previous.status==='archived'||integer(data.version,1000000000,'版本')!==previous.version))fail('商品不存在、已更新或無權修改；請重新載入',409);
    // Older cached clients must not reset the owner's category or sales channel.
    if(id && (data.category===undefined || data.purchase_mode===undefined)) {
      if(data.category===undefined)data.category=previous?.category ?? '';
      if(data.purchase_mode===undefined)data.purchase_mode=previous?.purchase_mode ?? 'in_store';
    }
    const value=normalizeProduct(data);
    if(id&&data.shipping_fee_cents===undefined)value.shipping_fee_cents=previous.shipping_fee_cents??null;
    const key=id?'':field(data,'request_key',80,true);
    if(!id&&!/^[0-9a-f-]{36}$/i.test(key))fail('請重新開啟新增商品表單');
    if(!id){
      const replay=await db.prepare('SELECT * FROM store_shop_products WHERE shop_id=? AND request_key=?').bind(shop.id,key).first();
      if(replay){
        if(!Object.entries(value).every(([name,v])=>replay[name]===v))fail('這次新增已儲存，請重新載入後使用編輯商品修改',409);
        return reply(await management(db,shop,role));
      }
    }
    requireProductRedemption(value,role);
    if(limit!==null&&value.status!=='archived'){
      const other=await db.prepare("SELECT count(*) AS total FROM store_shop_products WHERE shop_id=? AND id!=? AND status!='archived'").bind(shop.id,id).first();
      if(other.total>=limit)fail(`此合作方案最多 ${limit} 件商品（含草稿）；請先封存多餘商品後重試`,id?409:400);
    }
    if(!isShippingOnlyUpdate(value,previous))await requireListingReview({value,parent:shop,scope:'product:'+shop.id+':'+(id||key),uid,env,fetcher});
    if(id) {
      const version=integer(data.version,1000000000,'版本');
      const result=await db.prepare(`UPDATE store_shop_products SET title=?,description=?,image_url=?,price_cents=?,redeem_type=?,redeem_value=?,status=?,category=?,purchase_mode=?,shipping_fee_cents=?,updated_at=?,version=version+1 WHERE id=? AND shop_id=? AND version=? AND status!='archived' AND EXISTS(SELECT 1 FROM users WHERE line_id=? AND role IS ?) AND (?='archived' OR ${capacity})`).bind(...Object.values(value),now,id,shop.id,version,uid,role,value.status,uid,role,shop.id,id).run();
      if(!result.meta.changes) fail('商品不存在、已更新、無權修改或超過方案名額；請先封存多餘商品後重試',409);
    } else {
      const result=await db.prepare(`INSERT INTO store_shop_products (id,shop_id,title,description,image_url,price_cents,redeem_type,redeem_value,status,category,purchase_mode,shipping_fee_cents,updated_at,request_key) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${capacity} ON CONFLICT(shop_id,request_key) DO NOTHING`).bind(crypto.randomUUID(),shop.id,...Object.values(value),now,key,uid,role,shop.id,'').run();
      if(!result.meta.changes) {
        const previous=await db.prepare('SELECT * FROM store_shop_products WHERE shop_id=? AND request_key=?').bind(shop.id,key).first();
        if(!previous) fail(`此合作方案最多 ${limit} 件商品（含草稿）；請先封存原商品再新增`);
        if(!Object.entries(value).every(([key,value])=>previous[key]===value)) fail('這次新增已儲存，請重新載入後使用編輯商品修改',409);
      }
    }
    return reply(await management(db,shop,role));
  } catch(error) {
    if(error instanceof ListingReviewError)return reply(listingReviewFailure(error),error.status);
    if(error instanceof ShopError||error instanceof ProductDmError||error instanceof CatalogOrderError||error instanceof StoreDraftError||error instanceof ProductDiscoveryError||error instanceof StoreCoverVideoError) return reply({success:false,error:error.message},error.status);
    const missing=/no such table/.test(String(error?.message));
    console.error(JSON.stringify({event:'store_shop_failed',path:url.pathname,code:missing?'SCHEMA_NOT_READY':'UNAVAILABLE'}));
    return reply({success:false,error:missing?'商城尚未啟用，請管理員完成資料庫更新':'商城服務暫時無法使用，請稍後重試'},503);
  }
}
