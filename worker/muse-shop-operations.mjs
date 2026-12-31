// Every operation is bound to the explicitly opted-in phone pairing, including scheduled reads.
import {vendorRoleSql} from '../js/modules/store-cooperation-plans.mjs';
import {normalizeProduct,requireProductRedemption,capacity} from './store-shop.mjs';
import {requireListingReview,ListingReviewError} from './store-listing-review.mjs';

const muPermissionSql=(join='')=>`FROM muse_tokens m JOIN store_shop_stores s ON s.id=m.workspace_id AND s.owner_uid=m.owner_uid
 JOIN users u ON u.line_id=s.owner_uid
 LEFT JOIN muse_shop_access g ON g.binding_id=m.binding_id AND g.owner_uid=m.owner_uid AND g.workspace_id=m.workspace_id
 ${join} WHERE m.enabled=1 AND m.issued_by=m.owner_uid AND m.expires_at>unixepoch() AND m.revoked_at IS NULL
 AND m.scopes='tasks:claim tasks:complete' AND m.binding_id GLOB 'pp_*.linked' AND m.token_hash IS NOT NULL AND ${vendorRoleSql()}`;
const muScope=muPermissionSql();
const muFail=(code='MUSE_INVALID_FIELDS',status=400)=>{throw Object.assign(Error(code),{museStatus:status});};
const muRead=(db,sql,...args)=>db.prepare(sql).bind(...args).first();
const muRows=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).all()).results;
const muPending="status='pending_approval' AND expires_at>unixepoch()";
const muShip="payment_status='paid' AND fulfillment_status='unfulfilled' AND points_status IN ('none','debited')";
const muShape=(properties={},required=[])=>({type:'object',properties,required,additionalProperties:false});
const muStr={type:'string'};
const muPage={type:'integer',minimum:1,maximum:1000};
const muTools=[
 ['query_sales_summary','台灣日期 YYYY-MM-DD，含首尾最多 366 天。網購已付款與到店折抵分列，金額單位分。',{start:muStr,end:muStr},['start','end']],
 ['query_orders_summary','本店今日新單及全部待出貨、待核款與待付款筆數。'],
 ['query_product_list','列出本店在售和草稿商品，每頁 20 筆。未建庫存時不可推算。',{page:muPage}],
 ['draft_product','僅建立待店主核准的新品，圖片說明不是照片。price_twd 為整數元。相同請求重試沿用 request_key。',{title:muStr,description:muStr,price_twd:{type:'integer',minimum:1,maximum:1000000},image_description:muStr,request_key:muStr},['title','description','price_twd','request_key']],
 ['query_product_drafts','查本次綁定的新品草稿和核准結果，不能核准。',{page:muPage,draft_id:muStr}],
 ['check_reminders','按店主排程檢查訂單、待出貨、待核准及 radar 商機增量（公開名片、商城、商品、貼文瀏覽與按讚、興趣）。會記錄進度，僅於 notify=true 時提醒店主。']
].map(([name,description,fields,required])=>({name,description,inputSchema:muShape(fields,required),
 annotations:{readOnlyHint:name.startsWith('query_')}}));
async function muGrant(db,actor){
  return muRead(db,`SELECT g.reminder,g.revision,g.owner_uid,g.last_order,g.shipping,g.waiting,g.radar_cursor
    ${muScope} AND m.token_hash=? AND m.workspace_id=? AND m.binding_id=? AND g.enabled=1`,
    actor.hash,actor.ws,actor.binding);
}
export async function museShopTools(db,actor){
  const g=await muGrant(db,actor);
  return g?muTools.filter(t=>t.name!=='check_reminders'||g.reminder==='muse'):[];
}
async function muSales(db,ws,uid,{start,end}){
  function date(s){
    if(typeof s!=='string'||!/^20\d\d-\d\d-\d\d$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s)muFail();
    return Date.parse(s)-28800000;
  }
  const from=date(start),until=date(end)+86400000;
  if(until<=from||until-from>366*86400000)muFail();
  const bounds=[from,until].map(n=>new Date(n).toISOString().slice(0,19).replace('T',' '));
  const paid=`FROM store_commerce_orders WHERE shop_id=? AND payment_status='paid'
    AND points_status IN ('none','debited') AND datetime(paid_at)>=? AND datetime(paid_at)<?`;
  const online=await muRead(db,`SELECT count(*) orders,coalesce(sum(total_cents),0) paid_cents,
    coalesce(sum(json_extract(snapshot_json,'$.subtotal_cents')),0) merchandise_cents,
    coalesce(sum(json_extract(snapshot_json,'$.shipping_fee_cents')),0) shipping_cents,
    coalesce(sum(json_extract(snapshot_json,'$.points_used')),0) redeemed_points ${paid}`,ws,...bounds);
  online.top_products=await muRows(db,`WITH paid AS (SELECT snapshot_json ${paid})
    SELECT json_extract(i.value,'$.title') AS title,sum(json_extract(i.value,'$.quantity')) AS quantity
    FROM paid,json_each(paid.snapshot_json,'$.items') i WHERE json_type(i.value,'$.title')='text'
    GROUP BY json_extract(i.value,'$.id'),title ORDER BY quantity DESC,title LIMIT 5`,ws,...bounds);
  const in_store=await muRead(db,`WITH j AS (SELECT CASE WHEN json_valid(fingerprint) THEN fingerprint ELSE '{}' END f
    FROM store_cashier_requests WHERE actor_id=? AND status='succeeded' AND updated_at>=? AND updated_at<?),
    sales AS (SELECT json_extract(f,'$.amount') amount,json_extract(f,'$.deductPoints') points FROM j
      JOIN store_shop_products p ON p.id=json_extract(f,'$.productId') AND p.shop_id=?
      WHERE json_extract(f,'$.mode')='redeem' AND json_type(f,'$.amount')='integer'
      AND json_type(f,'$.deductPoints')='integer')
    SELECT count(*) redemptions,coalesce(sum(amount)*100,0) merchandise_cents,
      coalesce(sum(points),0) redeemed_points,coalesce(sum(amount-points)*100,0) payable_cents
    FROM sales WHERE amount BETWEEN 1 AND 1000000 AND points BETWEEN 1 AND amount`,uid,...bounds,ws);
  return {start,end,timezone:'Asia/Taipei',online,in_store};
}
async function muOrders(db,ws){
  return muRead(db,`SELECT date('now','+8 hours') taipei_date,
    count(*) FILTER(WHERE date(created_at,'+8 hours')=date('now','+8 hours')) new_today,
    count(*) FILTER(WHERE ${muShip}) awaiting_shipment,
    count(*) FILTER(WHERE payment_status='reported') awaiting_confirmation,
    count(*) FILTER(WHERE payment_status='pending') awaiting_payment
    FROM store_commerce_orders WHERE shop_id=?`,ws);
}
const muSelectDraft=`SELECT id draft_id,json_extract(content,'$.title') title,created_at,reviewed_at,expires_at,
  CASE WHEN status='pending_approval' AND expires_at<=unixepoch() THEN 'expired' ELSE status END status`;
async function muNewDraft(db,actor,g,a,plain){
  const key=plain(a.request_key,80);
  if(!/^[a-zA-Z0-9_-]{8,80}$/.test(key)||!Number.isSafeInteger(a.price_twd)||a.price_twd<1||a.price_twd>1000000)muFail();
  const content=JSON.stringify({title:plain(a.title,100),price_twd:a.price_twd,description:plain(a.description,3000),
    image_description:a.image_description?plain(a.image_description,500):''});
  const {ws,binding,hash}=actor;
  const id=crypto.randomUUID();
  await db.prepare(`INSERT INTO muse_product_drafts(id,workspace_id,owner_uid,binding_id,request_key,content,status,created_at,expires_at)
    SELECT ?,m.workspace_id,m.owner_uid,m.binding_id,?,?,'pending_approval',unixepoch(),unixepoch()+604800
    ${muScope} AND m.token_hash=? AND g.revision=? AND g.enabled=1 AND m.workspace_id=?
    AND (SELECT count(*) FROM muse_product_drafts WHERE binding_id=? AND ${muPending})<20
    ON CONFLICT(binding_id,request_key) DO NOTHING`).bind(id,key,content,hash,g.revision,ws,binding).run();
  const saved=await muRead(db,`${muSelectDraft},content FROM muse_product_drafts WHERE binding_id=? AND workspace_id=? AND request_key=?`,binding,ws,key);
  if(!saved||saved.content!==content)muFail('MUSE_DRAFT_CONFLICT',409);
  delete saved.content;
  return saved;
}
export async function museShopCall(ctx,actor,name,args,{fields,plain}){
  const {db}=ctx,{ws,binding}=actor;
  const spec=muTools.find(t=>t.name===name);
  if(!spec)return;
  const g=await muGrant(db,actor);
  if(!g||name==='check_reminders'&&g.reminder!=='muse')muFail('MUSE_FORBIDDEN',403);
  fields(args,Object.keys(spec.inputSchema.properties));
  const page=args.page??1;
  if(!Number.isInteger(page)||page<1||page>1000)muFail();
  let data;
  if(name==='query_sales_summary')data=await muSales(db,ws,g.owner_uid,args);
  if(name==='query_orders_summary')data=await muOrders(db,ws);
  if(name==='query_product_list'){
    const products=await muRows(db,`SELECT title,price_cents,status,category,purchase_mode FROM store_shop_products
      WHERE shop_id=? AND status IN ('draft','active') ORDER BY id LIMIT 21 OFFSET ?`,ws,(page-1)*20);
    data={products:products.slice(0,20),more:products.length>20,inventory_available:false};
  }
  if(name==='draft_product')data=await muNewDraft(db,actor,g,args,plain);
  if(name==='query_product_drafts'){
    const id=args.draft_id===undefined?'':plain(args.draft_id,50);
    const drafts=await muRows(db,`${muSelectDraft} FROM muse_product_drafts WHERE workspace_id=? AND binding_id=?
      AND (?='' OR id=?) ORDER BY created_at DESC,id DESC LIMIT 21 OFFSET ?`,ws,binding,id,id,(page-1)*20);
    if(id&&!drafts.length)muFail('MUSE_FORBIDDEN',403);
    data={drafts:drafts.slice(0,20),more:drafts.length>20};
  }
  if(name==='check_reminders')data=await muCheck(db,ws,binding,g);
  if((await muGrant(db,actor))?.revision!==g.revision)muFail('MUSE_FORBIDDEN',403);
  return data;
}

// Owner actions reuse the authenticated LINE request, never MCP credentials.
export async function museShopState(db,ws,user,binding){
  if(!binding?.endsWith('.linked'))return null;
  return muRead(db,`SELECT coalesce(g.enabled,0) enabled,coalesce(g.reminder,'off') reminder,g.checked_at,g.delivery,
    (SELECT count(*) FROM muse_product_drafts d WHERE d.binding_id=m.binding_id AND ${muPending}) pending
    ${muScope} AND m.workspace_id=? AND m.owner_uid=? AND m.binding_id=?`,ws,user,binding);
}
export async function museShopOwner(ctx,{fields,plain}){
  const {db,ws,user,input:a,env,fetcher}=ctx;
  const binding=plain(a.binding_id,80);
  const grant=await museShopState(db,ws,user,binding);
  if(!grant)muFail('MUSE_FORBIDDEN',403);
  const action=new URL(ctx.request.url).pathname.split('/').pop();
  if(action==='permissions'){
    fields(a,['binding_id','enabled','reminder']);
    if(typeof a.enabled!=='boolean'||!['off','muse','line'].includes(a.reminder)||!a.enabled&&a.reminder!=='off')muFail();
    if(grant.enabled===+a.enabled&&grant.reminder===a.reminder)return {enabled:grant.enabled,reminder:grant.reminder};
    const row=await muRead(db,`INSERT INTO muse_shop_access(binding_id,workspace_id,owner_uid,enabled,reminder,revision,updated_at,last_order,radar_cursor,audit_json)
      SELECT m.binding_id,m.workspace_id,m.owner_uid,?,?,?,unixepoch(),
      (SELECT coalesce(max(rowid),0) FROM store_commerce_orders WHERE shop_id=m.workspace_id),
      ${muRadarHigh},json_array(json_object('enabled',?,'reminder',?,'at',unixepoch()))
      ${muScope} AND m.workspace_id=? AND m.owner_uid=? AND m.binding_id=?
      ON CONFLICT(binding_id) DO UPDATE SET enabled=excluded.enabled,reminder=excluded.reminder,revision=excluded.revision,
      radar_cursor=excluded.radar_cursor,last_order=excluded.last_order,shipping=0,waiting=0,checked_at=0,delivery='',updated_at=unixepoch(),
      audit_json=json_insert(muse_shop_access.audit_json,'$[#]',json_extract(excluded.audit_json,'$[0]'))
      RETURNING enabled,reminder`,+a.enabled,a.reminder,crypto.randomUUID(),+a.enabled,a.reminder,ws,user,binding);
    if(!row)muFail('MUSE_BINDING_CHANGED',409);
    return row;
  }
  const args=[ws,user,binding];
  if(action==='products'){
    fields(a,['binding_id']);
    const drafts=await muRows(db,`SELECT id,content,created_at,expires_at FROM muse_product_drafts
      WHERE workspace_id=? AND owner_uid=? AND binding_id=? AND ${muPending} ORDER BY created_at DESC LIMIT 20`,...args);
    return {drafts:drafts.map(d=>({...d,content:JSON.parse(d.content)}))};
  }
  const approve=action==='publish';
  fields(a,approve?['binding_id','id','image_url','category','purchase_mode']:['binding_id','id','note']);
  const draft=await muRead(db,`SELECT * FROM muse_product_drafts WHERE workspace_id=? AND owner_uid=? AND binding_id=? AND id=?`,...args,plain(a.id,50));
  if(!draft)muFail('MUSE_FORBIDDEN',403);
  if(draft.status===(approve?'approved':'rejected'))return {status:draft.status,replayed:true};
  if(draft.status!=='pending_approval'||draft.expires_at<=Date.now()/1000)muFail('MUSE_REVIEW_CONFLICT',409);
  if(!approve){
    const changed=await muRead(db,`UPDATE muse_product_drafts SET status='rejected',review_note=?,reviewed_at=unixepoch()
      WHERE id=? AND ${muPending} AND EXISTS(SELECT 1 ${muScope} AND m.workspace_id=? AND m.owner_uid=? AND m.binding_id=?) RETURNING status`,
      a.note?plain(a.note,500):'',draft.id,...args);
    if(!changed)muFail('MUSE_REVIEW_CONFLICT',409);
    return changed;
  }
  const source=JSON.parse(draft.content);
  const parent=await muRead(db,`SELECT s.*,u.role,g.revision ${muScope} AND m.workspace_id=? AND m.owner_uid=? AND m.binding_id=?
    AND s.status='active' AND g.enabled=1`,...args);
  if(!parent)muFail('MUSE_SHOP_INACTIVE',409);
  const {role,revision,...shop}=parent;
  let value;
  try{
    value=normalizeProduct({title:source.title,description:source.description,price_cents:source.price_twd*100,
      image_url:a.image_url||'',category:a.category||'',purchase_mode:a.purchase_mode||'in_store',
      redeem_type:'none',redeem_value:0,status:'active'});
    requireProductRedemption(value,role);
  }catch{muFail('MUSE_PRODUCT_INVALID');}
  try{
    await requireListingReview({value,parent:shop,scope:'product:'+ws+':'+draft.id,uid:user,env,fetcher});
  }catch(e){
    if(e instanceof ListingReviewError)muFail(e.status===429?'MUSE_REVIEW_BUSY':'MUSE_LISTING_REVIEW',409);
    throw e;
  }
  const pid=crypto.randomUUID();
  // The second statement can only approve the product inserted by this batch.
  const [,change]=await db.batch([
    db.prepare(`INSERT INTO store_shop_products(id,shop_id,title,description,image_url,price_cents,redeem_type,redeem_value,status,category,purchase_mode,shipping_fee_cents,updated_at,request_key)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${capacity}
      AND EXISTS(SELECT 1 ${muScope} AND m.workspace_id=? AND m.owner_uid=? AND m.binding_id=?
        AND g.revision=? AND g.enabled=1 AND s.version=? AND s.status='active')
      AND EXISTS(SELECT 1 FROM muse_product_drafts WHERE id=? AND workspace_id=? AND binding_id=? AND ${muPending})
      ON CONFLICT(shop_id,request_key) DO NOTHING`).bind(pid,ws,...Object.values(value),new Date().toISOString(),draft.id,
      user,role,ws,'',...args,revision,shop.version,draft.id,ws,binding),
    db.prepare(`UPDATE muse_product_drafts SET status='approved',reviewed_at=unixepoch(),product_id=?,final_product=?
      WHERE id=? AND status='pending_approval' AND EXISTS(SELECT 1 FROM store_shop_products WHERE id=? AND request_key=? AND shop_id=?)`)
      .bind(pid,JSON.stringify(value),draft.id,pid,draft.id,ws)
  ]);
  if(!change.meta.changes)muFail('MUSE_PRODUCT_CHANGED',409);
  return {status:'approved'};
}

async function muCounts(db,ws,binding,uid,last){
  return muRead(db,`SELECT coalesce(max(rowid),0) cursor,
    count(*) FILTER(WHERE rowid>? AND payment_status!='cancelled') new_orders,
    count(*) FILTER(WHERE ${muShip}) awaiting_shipment,
    (SELECT count(*) FROM muse_product_drafts WHERE workspace_id=? AND binding_id=? AND ${muPending})+
    (SELECT count(*) FROM muse_tasks WHERE workspace_id=? AND created_by=? AND ${muPending}) pending_approval
    FROM store_commerce_orders WHERE shop_id=?`,last,ws,binding,ws,uid,ws);
}
// Only the signed-in viewer and a public resource id participate in attribution.
// No visitor identifiers or item text go to Muse. Ignore an ambiguous owner/store.
const muRadarHigh=`json_array(
  coalesce((SELECT max(rowid) FROM card_social_likes),0),
  coalesce((SELECT max(like_id) FROM exchange_zone_post_likes),0),
  coalesce((SELECT max(interest_id) FROM ai_match_interests),0),
  coalesce((SELECT max(id) FROM muse_radar_events),0))`;
const muPublicCard=`c.source_type='self_profile' AND c.visibility='public'
  AND coalesce(c.archived_at,'')='' AND coalesce(c.merged_into_row_id,'')=''
  AND coalesce(c.ai_review_status,'passed')='passed'`;
const muCardOwner="coalesce(nullif(c.profile_user_id,''),nullif(c.line_id,''),c.owner_user_id)";
const muOnlyShop="(SELECT count(*) FROM store_shop_stores owned WHERE owned.owner_uid=s.owner_uid)=1";
const muPublicPost="p.status='published' AND (coalesce(p.expires_at,'')='' OR datetime(p.expires_at)>=CURRENT_TIMESTAMP)";
async function muRecord(db,actor,items){
  const signals=await Promise.all(items.map(async ({kind,id})=>{
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([actor,kind,id])));
    return {kind,id,stamp:Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')};
  }));
  await db.prepare(`WITH incoming AS (
    SELECT DISTINCT json_extract(value,'$.kind') kind,json_extract(value,'$.id') target,json_extract(value,'$.stamp') stamp
    FROM json_each(?1)
  ), targets AS (
    SELECT i.*,i.target shop,NULL owner FROM incoming i WHERE kind IN ('shop','shop_interest')
    UNION ALL SELECT i.*,pr.shop_id,NULL FROM incoming i JOIN store_shop_products pr
      ON pr.id=i.target WHERE i.kind='product' AND pr.status='active'
    UNION ALL SELECT i.*,NULL,${muCardOwner} FROM incoming i JOIN card_contacts c
      ON c.row_id=i.target WHERE i.kind='card' AND ${muPublicCard}
    UNION ALL SELECT i.*,NULL,p.author_user_id FROM incoming i JOIN exchange_zone_posts p
      ON p.post_handle=i.target WHERE i.kind='post' AND ${muPublicPost}
  )
  INSERT INTO muse_radar_events(revision,kind,stamp)
    SELECT DISTINCT g.revision,t.kind,t.stamp ${muPermissionSql('JOIN targets t ON (t.shop=s.id OR (t.owner IN (s.owner_uid,u.row_id) AND '+muOnlyShop+'))')}
    AND g.enabled=1 AND g.reminder='muse' AND s.owner_uid<>?2
    AND (t.shop IS NULL OR s.status='active')
    AND NOT EXISTS(SELECT 1 FROM user_identity_links l WHERE l.status='active' AND
      ((l.old_line_id=s.owner_uid AND l.new_line_id=?2) OR (l.new_line_id=s.owner_uid AND l.old_line_id=?2)))
    AND NOT EXISTS(SELECT 1 FROM muse_radar_events e WHERE e.revision=g.revision AND e.stamp=t.stamp
      AND e.created_at>unixepoch()-CASE WHEN t.kind='shop_interest' THEN 86400 ELSE 900 END)`)
    .bind(JSON.stringify(signals),actor).run();
}

export async function recordMuseShopInterest(db,actor,shopId){
  await muRecord(db,actor,[{kind:'shop_interest',id:shopId}]);
}

export async function recordMuseViews(db,user,input,fields){
  fields(input,['views']);
  if(!Array.isArray(input.views)||!input.views.length||input.views.length>8)muFail();
  for(const v of input.views){
    fields(v,['kind','id']);
    if(!['shop','product','post','card'].includes(v.kind)||typeof v.id!=='string'||!v.id.trim()||v.id.length>180)muFail();
  }
  await muRecord(db,user,input.views);
  // Identical response for unknown, self, private, unbound and recorded views.
  return {};
}

// Read all four upper bounds in the same statement as the scoped counts. Keep
// the previous high-water mark if an unlike removed the largest source id.
async function muRadarDelta(db,ws,g){
  const row=await muRead(db,`WITH limits AS MATERIALIZED (
    SELECT ${muRadarHigh} hi,nullif(?1,'') lo
  ), bounds AS MATERIALIZED (SELECT ${[0,1,2,3].map(i=>
    "coalesce(json_extract(lo,'$["+i+"]'),"+(i===3?"0":"json_extract(hi,'$["+i+"]')")+") b"+i+
    ",json_extract(hi,'$["+i+"]') h"+i).join(',')} FROM limits),
  own AS (SELECT s.id,s.owner_uid,u.row_id,${muOnlyShop} single_shop
    FROM store_shop_stores s JOIN users u ON u.line_id=s.owner_uid WHERE s.id=?2 AND s.owner_uid=?3)
  SELECT json_array(max(b0,h0),max(b1,h1),max(b2,h2),max(b3,h3)) mark,
    (SELECT count(*) FROM card_social_likes l JOIN card_contacts c ON c.row_id=l.card_id
      WHERE single_shop AND l.rowid>b0 AND l.rowid<=h0 AND l.owner_user_id IN (own.owner_uid,own.row_id)
      AND ${muCardOwner} IN (own.owner_uid,own.row_id) AND l.liker_user_id NOT IN (own.owner_uid,coalesce(own.row_id,''))
      AND ${muPublicCard}) card_likes,
    (SELECT count(*) FROM exchange_zone_post_likes l JOIN exchange_zone_posts p ON p.post_handle=l.post_handle
      WHERE single_shop AND l.like_id>b1 AND l.like_id<=h1 AND p.author_user_id IN (own.owner_uid,own.row_id)
      AND l.user_id NOT IN (own.owner_uid,coalesce(own.row_id,'')) AND ${muPublicPost}) post_likes,
    (SELECT count(*) FROM ai_match_interests a JOIN card_contacts c ON c.row_id=a.target_card_row_id
      WHERE single_shop AND a.interest_id>b2 AND a.interest_id<=h2 AND a.target_owner_user_id IN (own.owner_uid,own.row_id)
      AND ${muCardOwner} IN (own.owner_uid,own.row_id) AND a.sender_user_id NOT IN (own.owner_uid,coalesce(own.row_id,''))
      AND ${muPublicCard}) card_interests,
    (SELECT json_array(count(*) FILTER(WHERE kind='card'),count(*) FILTER(WHERE kind='shop'),
      count(*) FILTER(WHERE kind='product'),count(*) FILTER(WHERE kind='post'),count(*) FILTER(WHERE kind='shop_interest'))
      FROM muse_radar_events e WHERE e.revision=?4 AND e.id>b3 AND e.id<=h3) events
    FROM own,bounds`,g.radar_cursor,ws,g.owner_uid,g.revision);
  if(!row)muFail('MUSE_FORBIDDEN',403);
  const {mark,events,...likes}=row;
  const [card_views,shop_views,product_views,post_views,shop_interests]=JSON.parse(events);
  return {mark,radar:{card_views,shop_views,product_views,post_views,shop_interests,...likes}};
}


// Explicit requests are isolated from anonymous radar events. No reverse lookup of stamps.
const mcAllowed=`a.row_id IS NOT NULL AND a.row_id<>'' AND b.row_id IS NOT NULL AND b.row_id<>'' AND a.line_id<>b.line_id
  AND NOT EXISTS(SELECT 1 FROM member_chat_blocks x WHERE (x.member_id=a.row_id AND x.blocked_id=b.row_id)
    OR (x.member_id=b.row_id AND x.blocked_id=a.row_id))
  AND NOT EXISTS(SELECT 1 FROM member_chat_preferences x WHERE x.member_id IN (a.row_id,b.row_id) AND x.accepting=0)
  AND NOT EXISTS(SELECT 1 FROM user_identity_links l WHERE l.status='active' AND l.old_line_id IN (a.line_id,b.line_id)
    AND EXISTS(SELECT 1 FROM users linked WHERE linked.line_id=l.new_line_id))`;
const mcCard=`c.source_type='self_profile' AND coalesce(c.archived_at,'')='' AND coalesce(c.merged_into_row_id,'')=''
  AND ${muCardOwner} IN (a.line_id,a.row_id)`;
const mcShare=`c.visibility='public' AND c.ai_review_status='passed' AND c.pool_eligible=1`;
const mcCurrent=`FROM muse_contact_requests r JOIN users a ON a.line_id=r.sender JOIN users b ON b.line_id=r.recipient
  JOIN card_contacts c ON c.row_id=r.card_id AND ${mcCard}
  WHERE r.created_at>unixepoch()-2592000 AND ${mcAllowed} AND (r.purpose='interest' OR (${mcShare}))
  AND (r.workspace='' OR EXISTS(SELECT 1 FROM store_shop_stores s WHERE s.id=r.workspace AND s.owner_uid=b.line_id))`;
const mcSources={
  shop:"SELECT owner_uid who,name topic,id shop FROM store_shop_stores WHERE id=?1 AND status='active'",
  product:"SELECT s.owner_uid who,p.title topic,s.id shop FROM store_shop_products p JOIN store_shop_stores s ON s.id=p.shop_id WHERE p.id=?1 AND p.status='active' AND s.status='active'",
  card:`SELECT ${muCardOwner} who,c.name topic,'' shop FROM card_contacts c WHERE c.row_id=?1 AND ${muPublicCard}`,
  post:`SELECT p.author_user_id who,p.title topic,'' shop FROM exchange_zone_posts p WHERE p.post_handle=?1 AND ${muPublicPost}`
};
const mcClean=(s,n)=>String(s||'').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,n);
async function mcPreview(db,user,{kind,id,purpose}){
  if(!Object.hasOwn(mcSources,kind)||!['interest','card'].includes(purpose)||typeof id!=='string'||!id||id.length>180)muFail();
  const rows=await muRows(db,`SELECT a.name displayName,b.name recipientName,b.line_id recipient,t.topic,t.shop,
    (SELECT c.row_id FROM card_contacts c WHERE ${mcCard} ${purpose==='card'?'AND '+mcShare:''}
      ORDER BY c.updated_at DESC,c.row_id LIMIT 1) cardId
    FROM (${mcSources[kind]}) t JOIN users b ON b.line_id=t.who OR (t.shop='' AND b.row_id=t.who)
    JOIN users a ON a.line_id=?2 WHERE ${mcAllowed}
    AND EXISTS(SELECT 1 FROM card_contacts c WHERE c.source_type='self_profile'
      AND coalesce(c.archived_at,'')='' AND coalesce(c.merged_into_row_id,'')=''
      AND ${muCardOwner} IN (b.line_id,b.row_id)) LIMIT 2`,id,user);
  if(rows.length!==1)muFail('CONTACT_CLOSED',403);
  const row=rows[0];
  if(!row.cardId)muFail(purpose==='card'?'CONTACT_PUBLIC_CARD_REQUIRED':'CONTACT_CARD_REQUIRED',403);
  const displayName=mcClean(row.displayName,48);
  const recipientName=mcClean(row.shop&&kind==='shop'?row.topic:row.recipientName,64);
  if(!displayName||!recipientName)muFail('CONTACT_NAME_REQUIRED',409);
  const grant=await muRead(db,`SELECT g.revision,s.id ws,s.name shopName ${muScope}
    AND g.enabled=1 AND g.reminder='muse' AND s.owner_uid=?
    AND (s.id=? OR (?='' AND ${muOnlyShop})) LIMIT 1`,row.recipient,row.shop,row.shop);
  return {recipient:row.recipient,cardId:row.cardId,workspace:row.shop||grant?.ws||'',revision:grant?.revision||'',
    preview:{displayName,recipientName,subject:mcClean(row.topic,90)||recipientName,museShop:mcClean(grant?.shopName,64),
      muse:!!grant,...(purpose==='card'?{card:row.cardId}:{})}};
}
export async function museContact({db,user,input:x,selected,request,env,fetcher},{fields,digest,chat}){
  if(selected)muFail();
  const op=x.op;
  if(op==='preview'||op==='submit'){
    fields(x,op==='preview'?['op','kind','id','purpose']:['op','kind','id','purpose','consent','confirmation']);
    const info=await mcPreview(db,user,x);
    const {recipient,workspace,revision,cardId,preview}=info;
    const confirmation=await digest(JSON.stringify(['contact-v1',user,x.kind,x.id,x.purpose,info]));
    if(op==='preview')return {preview,confirmation};
    if(x.consent!=='contact-v1'||x.confirmation!==confirmation)muFail('CONTACT_CHANGED',409);
    const created=await muRead(db,`INSERT INTO muse_contact_requests
      (sender,recipient,workspace,revision,kind,resource,subject,purpose,display_name,card_id,consent)
      SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'contact-v1'
      WHERE NOT EXISTS(SELECT 1 FROM muse_contact_requests WHERE sender=?1 AND recipient=?2
        AND kind=?5 AND resource=?6 AND purpose=?8 AND created_at>unixepoch()-86400)
      AND (SELECT count(*) FROM muse_contact_requests WHERE sender=?1 AND created_at>unixepoch()-86400)<30
      RETURNING id`,user,recipient,workspace,revision,x.kind,x.id,preview.subject,x.purpose,preview.displayName,cardId);
    if(!created)muFail('CONTACT_LIMIT',429);
    return {sent:true};
  }
  if(op==='unread'){
    fields(x,['op']);
    return muRead(db,`SELECT count(*) unread ${mcCurrent} AND r.recipient=? AND r.seen=0`,user);
  }
  if(op==='list'){
    fields(x,['op','sent','before']);
    if(typeof x.sent!=='boolean'||!Number.isSafeInteger(x.before)||x.before<0)muFail();
    // Keep withdrawal available to the sender even after hiding a card or blocking a recipient.
    const rows=x.sent?await muRows(db,`SELECT r.id,r.kind,r.subject,r.purpose,r.created_at created,b.name recipientName
      FROM muse_contact_requests r LEFT JOIN users b ON b.line_id=r.recipient
      WHERE r.sender=?1 AND r.created_at>unixepoch()-2592000 AND (?2=0 OR r.id<?2) ORDER BY r.id DESC LIMIT 21`,user,x.before)
      :await muRows(db,`SELECT r.id,r.kind,r.subject,r.purpose,r.display_name name,r.created_at created,r.seen,
      CASE WHEN r.purpose='card' THEN r.card_id ELSE '' END card ${mcCurrent}
      AND r.recipient=?1 AND (?2=0 OR r.id<?2) ORDER BY r.id DESC LIMIT 21`,user,x.before);
    return {items:rows.slice(0,20),more:rows.length>20};
  }
  fields(x,['op','id']);
  if(!Number.isSafeInteger(x.id)||x.id<=0)muFail();
  if(op==='withdraw'){
    const row=await muRead(db,'DELETE FROM muse_contact_requests WHERE id=? AND sender=? RETURNING id',x.id,user);
    if(!row)muFail('CONTACT_CLOSED',403);
    return {withdrawn:true};
  }
  if(!['seen','reply'].includes(op))muFail();
  const row=await muRead(db,`UPDATE muse_contact_requests SET seen=1 WHERE id IN
    (SELECT r.id ${mcCurrent} AND r.id=? AND r.recipient=?) RETURNING card_id`,x.id,user);
  if(!row)muFail('CONTACT_CLOSED',403);
  if(op==='seen')return {seen:true};
  // Reuse private chat authentication, identity resolution, blocks and permissions. No message is sent.
  const res=await chat(new Request(new URL('/v1/member-chat/threads',request.url),{method:'POST',
    headers:{'Content-Type':'application/json',Authorization:request.headers.get('Authorization')},
    body:JSON.stringify({cardHandle:row.card_id})}),env,fetcher);
  const result=await res.json();
  if(!res.ok||!result.success||!result.id)muFail('CONTACT_CLOSED',403);
  return {threadId:result.id};
}
async function mcNotifications(db,ws,g){
  return muRows(db,`UPDATE muse_contact_requests SET notified=1 WHERE id IN
    (SELECT r.id ${mcCurrent} AND r.revision=? AND r.workspace=? AND r.recipient=? AND r.notified=0
     ORDER BY r.id LIMIT 20) RETURNING display_name AS name,kind,purpose`,g.revision,ws,g.owner_uid);
}

async function muCheck(db,ws,binding,g){
  const {cursor,...counts}=await muCounts(db,ws,binding,g.owner_uid,g.last_order);
  const {mark,radar}=await muRadarDelta(db,ws,g);
  const changed=await muRead(db,`UPDATE muse_shop_access SET checked_at=unixepoch(),last_order=?,shipping=?,waiting=?,radar_cursor=?
    WHERE binding_id=? AND revision=? AND last_order=? AND shipping=? AND waiting=? AND radar_cursor=? AND reminder='muse' AND enabled=1
    RETURNING checked_at`,cursor,counts.awaiting_shipment,counts.pending_approval,mark,binding,g.revision,g.last_order,g.shipping,g.waiting,g.radar_cursor);
  const notify=!!changed&&(counts.new_orders>0||counts.awaiting_shipment>g.shipping||counts.pending_approval>g.waiting||Object.values(radar).some(n=>n>0));
  if(!changed)return {notify:false};
  const contacts=await mcNotifications(db,ws,g);
  return {notify:notify||contacts.length>0,...counts,radar,...(contacts.length?{contacts}:{})};
}

// Only owners who chose LINE. One fixed summary per Taiwan day, never a recipient or message from MCP.
export async function deliverMuseOwnerDigest(env,fetcher=fetch,now=new Date()){
  const local=new Date(+now+28800000);
  if(local.getUTCHours()!==9||!env.LINE_CHANNEL_ACCESS_TOKEN)return;
  const day=local.toISOString().slice(0,10),db=env.ACTMASTER_DB;
  const jobs=await muRows(db,`SELECT g.workspace_id,g.binding_id,g.revision,g.owner_uid,g.last_order,s.name
    ${muScope} AND g.reminder='line' AND g.enabled=1 AND g.sent_day<>? ORDER BY g.updated_at LIMIT 10`,day);
  for(const job of jobs){
    const {workspace_id:ws,binding_id:binding,owner_uid:uid}=job;
    const {cursor,new_orders,awaiting_shipment,pending_approval}=await muCounts(db,ws,binding,uid,job.last_order);
    const claimed=await muRead(db,`UPDATE muse_shop_access SET last_order=?,sent_day=?,checked_at=unixepoch(),delivery=?
      WHERE binding_id=? AND revision=? AND sent_day<>? AND enabled=1 AND reminder='line'
      AND EXISTS(SELECT 1 ${muScope} AND m.binding_id=? AND m.workspace_id=? AND m.owner_uid=?) RETURNING sent_day`,
      cursor,day,new_orders||awaiting_shipment||pending_approval?'unconfirmed':'quiet',binding,job.revision,day,binding,ws,uid);
    if(!claimed||!(new_orders||awaiting_shipment||pending_approval))continue;
    const text=`點數通｜Muse 營運提醒\n${job.name}\n新增訂單 ${new_orders} 筆 · 待出貨 ${awaiting_shipment} 筆\n待核准 ${pending_approval} 件\n請回點數通「商店設定」查看訂單或 Muse 助理。`;
    try{
      const res=await fetcher('https://api.line.me/v2/bot/message/push',{method:'POST',redirect:'error',signal:AbortSignal.timeout(6000),
        headers:{Authorization:'Bearer '+env.LINE_CHANNEL_ACCESS_TOKEN,'Content-Type':'application/json','X-Line-Retry-Key':crypto.randomUUID()},
        body:JSON.stringify({to:uid,messages:[{type:'text',text}]})});
      if(!res.ok)throw Error();
      await db.prepare("UPDATE muse_shop_access SET delivery='accepted' WHERE binding_id=? AND revision=? AND sent_day=?")
        .bind(binding,job.revision,day).run();
    }catch{console.error('muse_owner_digest_unconfirmed');}
  }
}
