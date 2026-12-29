// Display preferences only. Always resolve current offers through the public catalog rules.
import {authorizeStoreAdmin,DirectoryError} from './store-admin.mjs';
import {authority} from './store-admin-pins.mjs';
import {readJson,ShopError,eligible} from './store-shop.mjs';

const key='home_shop_picks_v1';
const visible=`FROM store_shop_products p JOIN store_shop_stores s ON s.id=p.shop_id
  WHERE p.status='active' AND s.status='active' AND ${eligible}`;
const headers={'Cache-Control':'no-store','Access-Control-Allow-Origin':'*',
  'Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
const json=(body,status=200)=>Response.json(body,{status,headers});

async function readPicks(db){
  // Rank the entire eligible catalog before limiting, including stores beyond page one.
  const {results}=await db.prepare(`WITH prefs AS (
      SELECT coalesce((SELECT value FROM app_meta WHERE key=?),'{"version":0,"ids":[]}') AS config
    ), ranked AS (
      SELECT p.id,p.shop_id,chosen.key AS priority,julianday(p.updated_at) AS listed,
        row_number() OVER (PARTITION BY p.shop_id ORDER BY chosen.key IS NULL,chosen.key,julianday(p.updated_at) DESC,p.id DESC) AS n
      FROM store_shop_products p JOIN store_shop_stores s ON s.id=p.shop_id
      CROSS JOIN prefs LEFT JOIN json_each(prefs.config,'$.ids') chosen ON chosen.value=p.id
      WHERE p.status='active' AND s.status='active' AND ${eligible}
    ) SELECT json_extract(prefs.config,'$.version') AS version, p.id,p.shop_id,p.title,p.price_cents,
      coalesce(nullif(p.image_url,''),s.image_url) AS image_url,s.name AS shop_name,ranked.priority
      FROM prefs LEFT JOIN ranked ON ranked.n=1
      LEFT JOIN store_shop_products p ON p.id=ranked.id LEFT JOIN store_shop_stores s ON s.id=p.shop_id
      ORDER BY ranked.priority IS NULL,ranked.priority,ranked.listed DESC,p.id DESC LIMIT 10`).bind(key).all();
  return json({success:true,version:results[0].version,products:results.filter(row=>row.id)
    .map(({priority,version,...item})=>({...item,selected:priority!==null}))});
}

async function savePicks(request,env,profileMapper,fetcher){
  const {db,actor,uid,identityProof}=await authorizeStoreAdmin(request,env,profileMapper,fetcher);
  const {ids,version}=await readJson(request,2048);
  if(!Array.isArray(ids)||ids.length>10||new Set(ids).size!==ids.length||
     ids.some(id=>typeof id!=='string'||!/^[A-Za-z0-9-]{1,80}$/.test(id))||
     !Number.isSafeInteger(version)||version<0||version>=Number.MAX_SAFE_INTEGER){
    return json({success:false,error:'限選 10 家，每家一件商品。'},400);
  }
  const gate=authority(actor,identityProof,uid);
  const result=await db.prepare(`INSERT INTO app_meta(key,value,updated_at)
    SELECT ?,?,CURRENT_TIMESTAMP WHERE ${gate.sql}
      AND coalesce((SELECT json_extract(value,'$.version') FROM app_meta WHERE key=?),0)=?
      AND (SELECT count(DISTINCT p.shop_id) ${visible} AND p.id IN (SELECT value FROM json_each(?)))=?
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`)
    .bind(key,JSON.stringify({version:version+1,ids}),...gate.args,key,version,JSON.stringify(ids),ids.length).run();
  if(result.meta.changes!==1)return json({success:false,error:'選品或上架狀態已變更，請重新載入。'},409);
  return json({success:true,version:version+1});
}

export async function handleHomeShopPicks(request,env,profileMapper,fetcher=fetch){
  const {pathname}=new URL(request.url);
  const admin=pathname==='/v1/store-shop/admin/home-picks';
  if(!admin&&pathname!=='/v1/store-shop/home-picks')return null;
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(request.method!==(admin?'POST':'GET'))return json({success:false,error:'不支援此操作'},405);
  try{
    return admin?await savePicks(request,env,profileMapper,fetcher):await readPicks(env.ACTMASTER_DB);
  }catch(error){
    if(error instanceof DirectoryError||error instanceof ShopError)return json({success:false,error:error.message},error.status);
    return json({success:false,error:'暫時無法讀取或儲存優選商品，請稍後重試。'},503);
  }
}
