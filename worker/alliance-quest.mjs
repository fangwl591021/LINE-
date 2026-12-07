import { boundedJson, resolveMemberIdentity } from './member-chat.mjs';
import { hydrateMemberAvatars, lineAvatarUrl } from './member-chat-avatar.mjs';
import { memberDisplayNameSql, validMemberNameSql } from './member-display-name.mjs';
import { isMemberNumber } from './member-number.mjs';
import { ADMIN_ROLES, FULL_ROLES } from '../js/modules/store-cooperation-plans.mjs';
import { ALLIANCE_EVENT_SEARCH_PATH, handleAllianceEventSearch } from './alliance-event-search.mjs';
import { readAllianceLineAudience } from './alliance-line-audience.mjs';

const PATH = '/v1/alliance-quest';
const AUDIENCE_PATH = PATH+'/line-audience';
const LEADERBOARD_PATH = PATH+'/invite-leaderboard';
const PAGE_SIZE = 24;
const UID = /^U[0-9a-f]{32}$/i;
const headers = {
  'Cache-Control': 'private, no-store',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization',
  'Access-Control-Allow-Methods': 'GET, OPTIONS'
};
const reply = (data, status = 200) => Response.json(data, { status, headers });
const fullRole = column => `lower(trim(${column})) IN (${FULL_ROLES.map(role => "'"+role+"'").join(',')})`;
const lineIdSql = column => `length(${column})=33 AND substr(${column},1,1)='U'
  AND substr(${column},2) NOT GLOB '*[^0-9a-fA-F]*'`;
const notBlocked = (a,b) => `NOT EXISTS(SELECT 1 FROM member_chat_blocks b
  WHERE (b.member_id=${a} AND b.blocked_id=${b}) OR (b.member_id=${b} AND b.blocked_id=${a}))`;
const currentMember = alias => `${lineIdSql(alias+'.line_id')}
  AND NOT EXISTS(SELECT 1 FROM user_identity_links l WHERE l.status='active' AND l.old_line_id=${alias}.line_id)
  AND ${validMemberNameSql(alias+'.name')}`;
const label = (value, max) => String(value ?? '').trim().slice(0, max);
const visibleInvites = alias => `${alias}.referrer_id IN (SELECT value FROM json_each(?1))
  AND ${alias}.line_id NOT IN (SELECT value FROM json_each(?1))
  AND ${currentMember(alias)}
  AND ${notBlocked('?2',alias+'.row_id')}`;

async function readInviteLeaderboard(db, actor) {
  const displayName = memberDisplayNameSql('c.name','c.english_name');
  const {results,success} = await db.prepare(`
    WITH public_cards AS (
      SELECT c.row_id,c.updated_at,${displayName} AS name,c.pool_eligible,c.ai_review_status,
        COALESCE(NULLIF(c.profile_user_id,''),NULLIF(c.line_id,''),c.owner_user_id) AS owner
      FROM card_contacts c
      WHERE c.source_type='self_profile' AND lower(c.visibility)='public'
        AND COALESCE(c.archived_at,'')='' AND COALESCE(c.merged_into_row_id,'')=''
    ), ranked_cards AS (
      SELECT u.row_id,u.line_id,p.name,p.pool_eligible,p.ai_review_status,
        ROW_NUMBER() OVER (PARTITION BY u.row_id ORDER BY p.updated_at DESC,p.row_id DESC) AS latest,
        COUNT(*) OVER (PARTITION BY p.row_id) AS owner_count
      FROM public_cards p JOIN users u ON p.owner=u.line_id OR p.owner=u.row_id
      WHERE ${currentMember('u')} AND (SELECT count(*) FROM users same WHERE same.line_id=u.line_id)=1
    ), candidates AS (
      SELECT row_id,line_id,name FROM ranked_cards
      WHERE latest=1 AND owner_count=1 AND ${notBlocked('?1','ranked_cards.row_id')}
        AND CAST(COALESCE(pool_eligible,0) AS INTEGER)=1 AND lower(ai_review_status)='passed'
        AND ${validMemberNameSql('name')}
    ), verified_aliases AS (
      SELECT l.old_line_id,l.new_line_id FROM user_identity_links l
      JOIN candidates c ON c.line_id=l.new_line_id
      WHERE l.status='active' AND l.old_line_id<>l.new_line_id AND ${lineIdSql('l.old_line_id')}
        AND (SELECT count(*) FROM user_identity_links other WHERE other.status='active'
          AND (other.old_line_id IN (l.old_line_id,l.new_line_id) OR other.new_line_id IN (l.old_line_id,l.new_line_id)))=1
    ), totals AS (
      SELECT c.line_id,c.name,count(DISTINCT u.line_id) AS invites
      FROM candidates c LEFT JOIN verified_aliases a ON a.new_line_id=c.line_id
      JOIN users u ON (u.referrer_id=c.line_id OR u.referrer_id=a.old_line_id
        OR (u.referrer_id=c.row_id AND ${lineIdSql('c.row_id')}))
      WHERE u.line_id<>c.line_id AND ${currentMember('u')} AND ${notBlocked('c.row_id','u.row_id')}
      GROUP BY c.line_id,c.name
    )
    SELECT name,invites,RANK() OVER (ORDER BY invites DESC) AS rank
    FROM totals ORDER BY invites DESC,name,line_id LIMIT 10
  `).bind(actor.memberId).all();
  if (success === false || !Array.isArray(results)) throw Error('Invite leaderboard read failed');
  return results.map(row => ({name:label(row.name,80),invites:Number(row.invites),rank:Number(row.rank)}));
}

async function readSelf(db, actor, inviterIds, profile) {
  const result = await db.prepare(`
    WITH invited AS (
      SELECT DISTINCT u.line_id,${fullRole('u.role')} AS full FROM users u WHERE ${visibleInvites('u')}
    ), credited AS (
      SELECT o.order_id,o.paid_at FROM partner_bonus_deal_confirmations d JOIN orders o ON o.order_id=d.order_id
      WHERE d.recruiter_uid IN (SELECT value FROM json_each(?1)) AND o.payment_status='paid'
        AND o.order_type IN ('tenant_annual_fee','tenant_renewal_fee')
      UNION
      -- Owner-verified historical imports contribute to the personal display only.
      SELECT o.order_id,o.paid_at FROM bonus_transactions b JOIN orders o ON o.order_id=b.order_id
      WHERE b.beneficiary_id IN (SELECT value FROM json_each(?1)) AND b.source_user_id=o.buyer_id
        AND b.bonus_type='legacy_manual_direct' AND b.status IN ('review_required','frozen','payable','paid')
        AND o.payment_status='paid' AND o.order_type='tenant_annual_fee'
        AND CASE WHEN json_valid(b.raw_json) THEN
          json_extract(b.raw_json,'$.source')='admin_legacy_import_v1'
          AND json_extract(b.raw_json,'$.qualification')='owner_confirmed_for_these_orders'
          ELSE 0 END
        AND NOT EXISTS(SELECT 1 FROM partner_bonus_deal_confirmations d WHERE d.order_id=o.order_id)
    )
    SELECT u.name,u.role,u.industry,u.member_number,u.member_joined_at,${fullRole('u.role')} AS full,
      (SELECT s.name FROM store_shop_stores s WHERE s.owner_uid=u.line_id AND s.status='active'
        ORDER BY s.updated_at DESC,s.id LIMIT 1) AS shop,
      (SELECT count(*) FROM invited) AS referrals,
      (SELECT count(*) FROM invited WHERE full=1) AS full_referrals,
      (SELECT count(*) FROM credited) AS credited_deals,
      (SELECT max(paid_at) FROM credited) AS last_paid_at
    FROM users u WHERE u.row_id=?2 AND u.line_id=?3
  `).bind(inviterIds,actor.memberId,actor.user.line_id).all();
  const row = result.results?.[0];
  if (result.success === false || !row) throw Error('Alliance quest self read failed');
  return {
    name: label(row.name,80) || label(profile.displayName,80) || '會員',
    memberNumber: isMemberNumber(row.member_number) ? label(row.member_number,32) : '',
    industry: label(row.industry,80), shop: label(row.shop,100),
    avatarUrl: lineAvatarUrl(profile.pictureUrl), full: Boolean(row.full),
    admin: ADMIN_ROLES.includes(label(row.role,16).toLowerCase()),
    joinedAt: label(row.member_joined_at,34), referrals: Number(row.referrals),
    fullReferrals: Number(row.full_referrals), creditedDeals: Number(row.credited_deals),
    lastPaidAt: label(row.last_paid_at,34)
  };
}

async function verifiedProfile(request, fetcher) {
  const token = request.headers.get('Authorization')?.match(/^Bearer (\S{1,4096})$/i)?.[1];
  if (!token) return null;
  const response = await fetcher('https://api.line.me/v2/profile', {
    headers: { Authorization: 'Bearer '+token },
    redirect: 'manual',
    signal: AbortSignal.timeout(8000)
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw Error('LINE profile unavailable');
  const profile = await boundedJson(response, 8192);
  return UID.test(profile.userId ?? '') ? profile : null;
}

async function audienceResponse(request,env,fetcher) {
  if (request.method==='OPTIONS') return new Response(null,{status:204,headers});
  if (request.method!=='GET') return reply({error:'僅提供官方帳號好友統計查詢'},405);
  const url = new URL(request.url);
  if (url.search) return reply({error:'查詢條件不正確'},400);
  try {
    const profile = await verifiedProfile(request,fetcher);
    if (!profile) return reply({error:'請先從 LINE 登入'},401);
    const cache = globalThis.caches?.default;
    const key = new Request(url.origin+'/_alliance-line-audience-cache-v1');
    const cached = await cache?.match(key).catch(()=>null);
    if (cached) return reply(await cached.json());
    const audience = await readAllianceLineAudience(env,fetcher);
    if (cache && audience) {
      await cache.put(key,Response.json(audience,{headers:{'Cache-Control':'public, max-age=14400'}})).catch(()=>{});
    }
    return reply(audience || {followers:null});
  } catch {
    return reply({followers:null});
  }
}

export async function handleAllianceQuest(request, env, fetcher = fetch) {
  const url = new URL(request.url);
  if (url.pathname === ALLIANCE_EVENT_SEARCH_PATH) return handleAllianceEventSearch(request,env,fetcher,verifiedProfile);
  if (url.pathname === AUDIENCE_PATH) return audienceResponse(request,env,fetcher);
  const leaderboard = url.pathname === LEADERBOARD_PATH;
  if (url.pathname !== PATH && !leaderboard) return null;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'GET') return reply({ error: '僅提供邀約與戰績查詢' }, 405);
  const pageText = url.searchParams.get('page') ?? '0';
  if ((leaderboard && url.search) || [...url.searchParams.keys()].some(key => key !== 'page') ||
      url.searchParams.getAll('page').length > 1 || !/^\d{1,4}$/.test(pageText)) return reply({ error: '查詢條件不正確' }, 400);
  try {
    const profile = await verifiedProfile(request, fetcher);
    if (!profile) return reply({ error: '請先從 LINE 登入' }, 401);
    const db = env.ACTMASTER_DB.withSession?.('first-primary') ?? env.ACTMASTER_DB;
    const actor = await resolveMemberIdentity(db, profile.userId);
    if (leaderboard) return reply({items:await readInviteLeaderboard(db,actor)});
    // Verified legacy LINE aliases are included. Account identifiers supplied by the client are never read.
    const inviterIds = JSON.stringify(actor.ids.filter(id => UID.test(id)));
    const result = await db.prepare(`
      WITH page AS (
        SELECT u.line_id AS avatar_line_id,u.row_id,u.name,u.industry,u.member_joined_at,
          ${fullRole('u.role')} AS full
        FROM users u
        WHERE ${visibleInvites('u')}
        ORDER BY full DESC, u.member_joined_at DESC, u.line_id
        LIMIT ?3 OFFSET ?4
      )
      SELECT p.*,
        (SELECT s.name FROM store_shop_stores s WHERE s.owner_uid=p.avatar_line_id AND s.status='active'
          ORDER BY s.updated_at DESC,s.id LIMIT 1) AS shop,
        (SELECT c.row_id FROM card_contacts c
         WHERE COALESCE(NULLIF(c.profile_user_id,''),NULLIF(c.line_id,''),c.owner_user_id) IN (p.avatar_line_id,p.row_id)
           AND c.source_type='self_profile' AND lower(c.visibility)='public'
           AND CAST(COALESCE(c.pool_eligible,0) AS INTEGER)=1 AND lower(c.ai_review_status)='passed'
           AND COALESCE(c.archived_at,'')='' AND COALESCE(c.merged_into_row_id,'')=''
         ORDER BY c.updated_at DESC,c.row_id DESC LIMIT 1) AS public_card,
        (SELECT count(DISTINCT r.line_id) FROM users r
         WHERE r.referrer_id=p.avatar_line_id AND r.line_id<>p.avatar_line_id AND ${currentMember('r')}) AS referrals,
        (SELECT count(DISTINCT r.line_id) FROM users r WHERE r.referrer_id=p.avatar_line_id
         AND r.line_id<>p.avatar_line_id AND ${currentMember('r')} AND ${fullRole('r.role')}) AS full_referrals,
        (SELECT count(*) FROM partner_bonus_deal_confirmations d JOIN orders o ON o.order_id=d.order_id
         WHERE d.recruiter_uid=p.avatar_line_id AND o.payment_status='paid'
           AND o.order_type IN ('tenant_annual_fee','tenant_renewal_fee')) AS credited_deals,
        (SELECT max(o.paid_at) FROM partner_bonus_deal_confirmations d JOIN orders o ON o.order_id=d.order_id
         WHERE d.recruiter_uid=p.avatar_line_id AND o.payment_status='paid'
           AND o.order_type IN ('tenant_annual_fee','tenant_renewal_fee')) AS last_paid_at
      FROM page p
      ORDER BY p.full DESC,p.member_joined_at DESC,p.avatar_line_id
    `).bind(inviterIds,actor.memberId,PAGE_SIZE+1,Number(pageText)*PAGE_SIZE).all();
    if (result.success === false || !Array.isArray(result.results)) throw Error('Alliance quest read failed');
    const rows = result.results.slice(0,PAGE_SIZE);
    const self = Number(pageText) === 0 ? await readSelf(db,actor,inviterIds,profile) : null;
    const avatars = await hydrateMemberAvatars(db, env, { ...actor, pictureUrl: profile.pictureUrl }, rows, fetcher);
    return reply({
      ...(self ? {self} : {}),
      items: rows.map(row => ({
        name: label(row.name,80), industry: label(row.industry,80), shop: label(row.shop,100),
        avatarUrl: avatars.get(row.avatar_line_id) ?? '', full: Boolean(row.full),
        joinedAt: label(row.member_joined_at,34),
        referrals: Number(row.referrals), fullReferrals: Number(row.full_referrals),
        creditedDeals: Number(row.credited_deals), lastPaidAt: label(row.last_paid_at,34),
        publicCardId: UID.test(row.public_card ?? '') ? '' : label(row.public_card,160)
      })),
      nextPage: result.results.length > PAGE_SIZE && Number(pageText) < 9999 ? Number(pageText)+1 : null
    });
  } catch (error) {
    if (['MEMBER_REQUIRED','REGISTRATION_REQUIRED','IDENTITY_CONFLICT'].includes(error.code)) {
      return reply({ error: error.message },error.status);
    }
    return reply({ error: leaderboard?'目前無法載入邀約加入排行榜':'目前無法載入商盟征途，請稍後重試。' },503);
  }
}
