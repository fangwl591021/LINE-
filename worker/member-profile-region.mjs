import { boundedJson } from './member-chat.mjs';

const regions = new Set(['臺北市','新北市','基隆市','桃園市','新竹市','新竹縣','苗栗縣','臺中市','彰化縣','南投縣','雲林縣','嘉義市','嘉義縣','臺南市','高雄市','屏東縣','宜蘭縣','花蓮縣','臺東縣','澎湖縣','金門縣','連江縣','海外']);
const headers = {
  'Cache-Control':'private, no-store',
  'Access-Control-Allow-Origin':'*',
  'Access-Control-Allow-Headers':'Authorization',
  'Access-Control-Allow-Methods':'GET, OPTIONS'
};
const reply = (data,status = 200) => Response.json(data,{status,headers});

export function normalizeResidenceRegion(value) {
  if (typeof value!=='string') return null;
  const region = value.trim().replace(/^台(?=[北中南東])/,'臺');
  return !region || regions.has(region) ? region : null;
}

export async function handleMemberProfileRegion(request,env,fetcher = fetch) {
  const url = new URL(request.url);
  if (url.pathname!=='/v1/member-profile/region') return null;
  if (request.method==='OPTIONS') return new Response(null,{status:204,headers});
  if (request.method!=='GET') return reply({error:'僅提供本人地區查詢'},405);
  if (url.search) return reply({error:'查詢條件不正確'},400);
  const token = request.headers.get('Authorization')?.match(/^Bearer (\S{1,4096})$/i)?.[1];
  if (!token) return reply({error:'請先從 LINE 登入'},401);
  try {
    const remote = await fetcher('https://api.line.me/v2/profile',{
      headers:{Authorization:'Bearer '+token},redirect:'manual',signal:AbortSignal.timeout(8000)
    });
    if (!remote.ok) {
      await remote.body?.cancel();
      return reply({error:'無法確認 LINE 登入'},[401,403].includes(remote.status)?401:503);
    }
    const {userId} = await boundedJson(remote,8192);
    if (!/^U[0-9a-f]{32}$/i.test(userId||'')) return reply({error:'無法確認 LINE 登入'},401);
    const db = env.ACTMASTER_DB.withSession?.('first-primary') ?? env.ACTMASTER_DB;
    const row = await db.prepare('SELECT region FROM users WHERE line_id=?').bind(userId).first();
    if (!row) return reply({error:'無法確認會員地區'},404);
    const region = typeof row.region==='string' ? row.region.trim().slice(0,60) : '';
    return reply({region:normalizeResidenceRegion(region)??region});
  } catch {
    return reply({error:'居住地區暫時無法讀取'},503);
  }
}
