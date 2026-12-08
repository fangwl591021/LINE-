import { boundedJson, resolveMemberIdentity } from './member-chat.mjs';
import { isStoreId } from '../js/modules/store-public-link.mjs';

export const CARRIAGE_VISITS_PATH = '/v1/alliance-quest/carriage-visits';
const CITIES = ['wei','shu','wu'];
const UID = /^U[0-9a-f]{32}$/i;
const headers = {
  'Cache-Control':'private, no-store',
  'Access-Control-Allow-Origin':'*',
  'Access-Control-Allow-Headers':'Authorization, Content-Type',
  'Access-Control-Allow-Methods':'GET, POST, OPTIONS'
};
const reply = (data,status=200) => Response.json(data,{status,headers});

export async function handleCarriageVisits(request,url,env,fetcher,verifiedProfile) {
  if (request.method==='OPTIONS') return new Response(null,{status:204,headers});
  if (!['GET','POST'].includes(request.method)) return reply({error:'不支援此查詢方式。'},405);
  if (url.search) return reply({error:'資料欄位不正確。'},400);
  try {
    const profile = await verifiedProfile(request,fetcher);
    if (!profile) return reply({error:'請先從 LINE 登入。'},401);
    const db = env.ACTMASTER_DB.withSession?.('first-primary') ?? env.ACTMASTER_DB;
    const actor = await resolveMemberIdentity(db,profile.userId);
    if (request.method==='POST') {
      const body = await boundedJson(request,8192);
      if (Object.keys(body).length!==1 || !Array.isArray(body.visits) || body.visits.length>96 ||
        body.visits.some(visit=>!Array.isArray(visit) || visit.length!==2 || !CITIES.includes(visit[0]) || !isStoreId(visit[1]))) {
        return reply({error:'拜訪紀錄格式不正確。'},400);
      }
      const pending = body.visits.map(([city,id])=>[city,id.toLowerCase()]);
      // Existing catalogue IDs also cover stores that have since been unpublished.
      const result = await db.prepare(`INSERT OR IGNORE INTO alliance_carriage_visits (owner_uid,city_id,shop_id)
        SELECT ?1,city_id,shop_id FROM (
          SELECT json_extract(value,'$[0]') AS city_id,json_extract(value,'$[1]') AS shop_id FROM json_each(?2)
        ) AS incoming
        WHERE EXISTS (SELECT 1 FROM store_shop_stores WHERE id=incoming.shop_id)
           OR EXISTS (SELECT 1 FROM point_redemption_partners WHERE partner_handle='partner_'||replace(incoming.shop_id,'-',''))`
      ).bind(actor.user.line_id,JSON.stringify(pending)).run();
      if (result.success===false) throw Error('Unable to write carriage visits');
    }
    const {results,success} = await db.prepare(`SELECT DISTINCT city_id,shop_id FROM alliance_carriage_visits
      WHERE owner_uid IN (SELECT value FROM json_each(?)) ORDER BY city_id,shop_id`)
      .bind(JSON.stringify(actor.ids.filter(id=>UID.test(id)))).all();
    if (success===false || !Array.isArray(results)) throw Error('Unable to read carriage visits');
    return reply({uid:profile.userId,visits:results.map(row=>[row.city_id,row.shop_id])});
  } catch (error) {
    if (['INVALID_BODY','BODY_TOO_LARGE','MEMBER_REQUIRED','REGISTRATION_REQUIRED','IDENTITY_CONFLICT'].includes(error.code)) {
      return reply({error:error.message},error.status);
    }
    return reply({error:'拜訪紀錄暫時無法同步。'},503);
  }
}
