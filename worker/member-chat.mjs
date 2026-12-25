// Private member conversations with references to existing coupons. Never writes inbox, cards or points.
import { ExchangeZoneModule } from './exchange-zone.mjs';
import { normalizeLineContact } from '../js/modules/member-chat-line-contact.js';
import { notificationPreference, saveNotificationPreference, deliverChatNotifications } from './member-chat-notifications.mjs';
import { CHAT_INDUSTRIES, CHAT_INDUSTRY_FILTER, memberIndustryLabel } from './member-chat-industry.mjs';
import { peerCard, ownCoupons, chatCoupon, SENDABLE_COUPON } from './member-chat-extras.mjs';
import { DIRECTORY_MATCH_KEY, directoryMemberKeysSql, directoryScoresSql, registerDirectoryMatching, directoryMatchState, runDirectoryMatchJobs } from './member-chat-matching.mjs';
import {isMemberNumber} from './member-number.mjs';
import { hydrateMemberAvatars } from './member-chat-avatar.mjs';
import { readDirectoryPresence, readIslandPresence, recordDirectoryPresence, recordIslandPresence } from './member-chat-presence.mjs';
import { IslandAccessError, requireIslandInteraction } from './island-interaction-access.mjs';
import { memberDisplayNameSql, validMemberNameSql } from './member-display-name.mjs';
import { findAlliancePartnerEvidence } from './alliance-match-relevance.mjs';
import { FULL_ROLES } from '../js/modules/store-cooperation-plans.mjs';
const BASE = '/v1/member-chat';
// Shared verified membership only; AI navigation does not inherit private-chat feature/card gates.
export { identity as resolveMemberIdentity, jsonBody as boundedJson };
export { publicDirectorySql as islandVisitorDirectorySql, directoryArgs as islandVisitorDirectoryArgs };
const UID = /^U[0-9a-f]{32}$/i;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PAGE = 30;
const HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const text = value => String(value ?? '').trim();
const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: HEADERS });
class ChatError extends Error { constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; } }
const fail = (code, message, status) => { throw new ChatError(code, message, status); };
const statement = (db, sql, ...args) => db.prepare(sql).bind(...args);
async function rows(db, sql, ...args) {
  const result = await statement(db, sql, ...args).all();
  if (result.success === false || !Array.isArray(result.results)) throw Error('CHAT_READ_FAILED');
  return result.results;
}
async function run(db, sql, ...args) {
  const result = await statement(db, sql, ...args).run();
  if (result.success === false) throw Error('CHAT_WRITE_FAILED');
  return result;
}
async function jsonBody(message, limit = 12288) {
  const reader = message.body?.getReader();
  if (!reader) fail('INVALID_BODY', '資料格式不正確');
  const chunks = []; let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); fail('BODY_TOO_LARGE', '訊息過長', 413); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const buffer = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const value = JSON.parse(new TextDecoder().decode(buffer));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error();
    return value;
  } catch { fail('INVALID_BODY', '資料格式不正確'); }
}
function keys(value, allowed) {
  if (Object.keys(value).some(key => !allowed.includes(key))) fail('INVALID_FIELDS', '資料欄位不正確');
}
function cursor(value) {
  if (value == null || value === '') return 0;
  if (!/^\d{1,15}$/.test(String(value)) || !Number.isSafeInteger(Number(value))) fail('INVALID_CURSOR', '分頁位置不正確');
  return Number(value);
}
function registered(user) {
  // Chat membership is an existing LINE account + its own card, not profile completeness.
  return !!text(user?.row_id) && UID.test(user?.line_id || '');
}
// Login identity is not a points-account alias. Only confirmed LINE links may bridge UIDs.
async function identity(db, uid) {
  const ids = new Set([uid]);
  for (let pass = 0; pass < 4; pass++) {
    const count = ids.size, encoded = JSON.stringify([...ids]);
    const links = await rows(db, "SELECT old_line_id,new_line_id FROM user_identity_links WHERE status='active' AND (old_line_id IN (SELECT value FROM json_each(?1)) OR new_line_id IN (SELECT value FROM json_each(?1))) LIMIT 3", encoded);
    if (links.length > 1) fail('IDENTITY_CONFLICT', '會員身分對應不唯一，請聯絡管理員', 409);
    for (const link of links) {
      if (!UID.test(link.old_line_id) || !UID.test(link.new_line_id) || link.old_line_id === link.new_line_id) fail('IDENTITY_CONFLICT', '會員身分對應異常', 409);
      ids.add(link.old_line_id); ids.add(link.new_line_id);
    }
    if (count !== ids.size) continue; // Check both endpoints for conflicting links first.
    const members = await rows(db, 'SELECT row_id,line_id,name,role FROM users WHERE line_id IN (SELECT value FROM json_each(?)) LIMIT 3', JSON.stringify([...ids]));
    if (!members.length) fail('MEMBER_REQUIRED', '請先完成會員註冊；若已註冊，請聯絡管理員確認帳號', 403);
    let member = members[0];
    if (members.length > 1) {
      // Migration keeps both rows. Only an explicit active link can prove they are one person.
      const link = links[0], canonical = members.filter(row => row.line_id === link?.new_line_id);
      if (!link || members.length > 2 || canonical.length !== 1 || members.some(row => ![link.old_line_id, link.new_line_id].includes(row.line_id))) {
        fail('IDENTITY_CONFLICT', '會員身分對應不唯一，請聯絡管理員', 409);
      }
      member = canonical[0];
    }
    if (!registered(member)) fail('REGISTRATION_REQUIRED', '請先完成 LINE 會員註冊', 403);
    // Row IDs are only used for stored card ownership, never to expand login identity.
    return { user: member, memberId: text(member.row_id), ids: [...new Set([...ids, ...members.map(row => text(row.row_id)).filter(Boolean)])], uid };
  }
  fail('IDENTITY_CONFLICT', '會員身分對應異常', 409);
}
async function authenticate(request, db, env, fetcher, ownerContact) {
  const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token || token.length > 4096) fail('AUTH_REQUIRED', '請重新進入 LINE 並登入', 401);
  let response;
  try {
    response = await fetcher('https://api.line.me/v2/profile', { headers: { Authorization: `Bearer ${token}` }, redirect: 'manual', signal: AbortSignal.timeout(8000) });
  } catch { fail('AUTH_UNAVAILABLE', 'LINE 驗證暫時無法完成，請稍後重試', 503); }
  if ([401, 403].includes(response.status)) fail('AUTH_EXPIRED', '登入已失效，請重新進入 LINE', 401);
  if (!response.ok) fail('AUTH_UNAVAILABLE', 'LINE 驗證暫時無法完成', 503);
  const profile = await jsonBody(response, 8192);
  if (!UID.test(profile.userId || '')) fail('AUTH_INVALID', '無法確認 LINE 身分', 401);
  const actor = await identity(db, profile.userId);
  if (ownerContact) return actor;
  const access = ExchangeZoneModule.access({}, env, { userId: actor.uid, role: actor.user.role });
  if (!access.access?.allowed) fail('ACCESS_DENIED', '交流專區尚未開放', 403);
  const card = await statement(db, `SELECT c.row_id FROM card_contacts c WHERE ${ownCard('c')}
    AND COALESCE(NULLIF(c.profile_user_id,''),NULLIF(c.line_id,''),c.owner_user_id) IN (SELECT value FROM json_each(?)) LIMIT 1`, JSON.stringify(actor.ids)).first();
  if (!card) fail('OWN_CARD_REQUIRED', '請先建立或認領本人的名片，收藏他人名片不適用', 403);
  return { ...actor, pictureUrl: profile.pictureUrl };
}
// Only the private-chat directory uses this rule; public card/matchmaking rules stay unchanged.
const ownCard = alias => `${alias}.source_type='self_profile' AND COALESCE(${alias}.archived_at,'')='' AND COALESCE(${alias}.merged_into_row_id,'')=''`;
const cardOwner = alias => `COALESCE(NULLIF(${alias}.profile_user_id,''),NULLIF(${alias}.line_id,''),${alias}.owner_user_id)`;
const ownChatCardExistsSql = idsParameter => `EXISTS(SELECT 1 FROM card_contacts c WHERE ${ownCard('c')} AND ${cardOwner('c')} IN (SELECT value FROM json_each(${idsParameter})))`;
// Match stored ownership to a login account, including only explicitly linked old/new rows.
const cardMemberJoin = (card, user) => `(${cardOwner(card)} IN (${user}.row_id,${user}.line_id) OR EXISTS(
  SELECT 1 FROM user_identity_links l LEFT JOIN users linked ON linked.line_id=CASE WHEN l.old_line_id=${user}.line_id THEN l.new_line_id ELSE l.old_line_id END
  WHERE l.status='active' AND ${user}.line_id IN (l.old_line_id,l.new_line_id)
  AND ${cardOwner(card)} IN (l.old_line_id,l.new_line_id,linked.row_id)))`;
const CARD_JOIN = cardMemberJoin('c', 'u');
const REGISTERED = `length(u.line_id)=33 AND substr(u.line_id,1,1) IN ('U','u') AND substr(u.line_id,2) NOT GLOB '*[^0-9a-fA-F]*'`;
// Keep the same canonical member for discovery, opt-out, blocks and opening a thread.
const CURRENT_MEMBER = `NOT EXISTS(SELECT 1 FROM user_identity_links l JOIN users n ON n.line_id=l.new_line_id WHERE l.status='active' AND l.old_line_id=u.line_id AND n.row_id<>u.row_id)`;
const NO_BLOCK = `NOT EXISTS(SELECT 1 FROM member_chat_blocks b WHERE (b.member_id=?1 AND b.blocked_id=?2) OR (b.member_id=?2 AND b.blocked_id=?1))`;
async function cardTarget(db, handle) {
  if (typeof handle !== 'string' || !handle || handle.length > 180) fail('INVALID_MEMBER', '請重新選擇會員');
  const found = await rows(db, `SELECT u.row_id,u.line_id FROM card_contacts c JOIN users u ON ${CARD_JOIN} WHERE c.row_id=? AND ${ownCard('c')} AND ${REGISTERED} AND ${CURRENT_MEMBER} LIMIT 3`, handle);
  if (!found.length) fail('MEMBER_UNAVAILABLE', '對方的本人名片或登入帳號已變更，請重新搜尋', 403);
  if (found.length > 1) fail('IDENTITY_CONFLICT', '對方的名片帳號對應不唯一，請聯絡管理員', 409);
  // Resolve ambiguity/legacy aliases for the recipient too, before creating a conversation.
  return identity(db, found[0].line_id);
}
async function contactState(db, me, peer) {
  const blocked = await statement(db, 'SELECT member_id FROM member_chat_blocks WHERE (member_id=?1 AND blocked_id=?2) OR (member_id=?2 AND blocked_id=?1)', me, peer).all();
  const accepting = await statement(db, 'SELECT accepting FROM member_chat_preferences WHERE member_id=?', peer).first();
  return { blocked: blocked.results.length > 0, blockedByMe: blocked.results.some(row => row.member_id === me), accepting: accepting?.accepting !== 0 };
}
async function thread(db, actor, id) {
  if (!UUID.test(id)) fail('NOT_FOUND', '找不到對話', 404);
  const row = await statement(db, 'SELECT * FROM member_chat_threads WHERE id=?1 AND (member_a=?2 OR member_b=?2)', id, actor.memberId).first();
  if (!row) fail('NOT_FOUND', '找不到對話', 404);
  return { ...row, peer: row.member_a === actor.memberId ? row.member_b : row.member_a };
}
function message(row, me) {
  return { seq: row.seq, body: row.body, mine: row.sender_id === me, clientId: row.sender_id === me ? row.client_id : undefined, createdAt: row.created_at, read: !!row.read_at, hasCoupon: !!row.coupon_handle };
}
async function peerInfo(db, id) {
  // Only minimal account display name, not private contact fields or card contents.
  const row = await statement(db, 'SELECT name FROM users WHERE row_id=?', id).first();
  return { name: text(row?.name).slice(0, 80) || '會員' };
}
const directoryName = (card = 'c', user = 'u') => memberDisplayNameSql(`${card}.name`, `${card}.english_name`, `${user}.name`);
const currentOwnCard = (card = 'c', user = 'u') => `${card}.row_id=(SELECT c2.row_id FROM card_contacts c2 WHERE ${ownCard('c2')}
  AND ${cardMemberJoin('c2', user)} ORDER BY c2.updated_at DESC,c2.row_id DESC LIMIT 1)`;
// Also checked by the conditional new-thread insert so a stale handle cannot reintroduce an unnamed account.
const namedContactSql = `EXISTS(SELECT 1 FROM users u JOIN card_contacts c ON ${CARD_JOIN}
  WHERE CAST(u.row_id AS TEXT)=?2 AND ${ownCard('c')} AND ${REGISTERED} AND ${CURRENT_MEMBER}
  AND ${currentOwnCard()} AND ${validMemberNameSql(directoryName())})`;
function directorySql({includeViewer=false,useOriginalCardLookup=includeViewer}={}) {
  // Select the latest card before applying search and contact filters. Preserve
  // the original lookup for invite ranking and requests for specific handles.
  const rankedCards = useOriginalCardLookup ? '' : `WITH member_keys AS MATERIALIZED (${directoryMemberKeysSql()}), ranked_cards AS MATERIALIZED (
      SELECT c.row_id AS handle,k.peer,ROW_NUMBER() OVER(PARTITION BY k.peer ORDER BY c.updated_at DESC,c.row_id DESC) AS rn
      FROM card_contacts c JOIN member_keys k ON k.owner=${cardOwner('c')} WHERE ${ownCard('c')}
    )`;
  const cards = useOriginalCardLookup ? `card_contacts c JOIN users u ON ${CARD_JOIN}`
    : 'ranked_cards r JOIN card_contacts c ON c.row_id=r.handle JOIN users u ON u.row_id=r.peer';
  return `${rankedCards} SELECT c.row_id AS handle,u.row_id AS peer,u.line_id AS avatar_line_id,u.member_number,${directoryName()} AS name,c.company_name,c.title,COALESCE(c.updated_at,'') AS latest FROM ${cards}
    WHERE ${useOriginalCardLookup ? ownCard('c') : 'r.rn=1'} AND ${REGISTERED} AND ${CURRENT_MEMBER} ${includeViewer?'':'AND CAST(u.row_id AS TEXT)<>?1'}
    AND ?2 IS NOT NULL AND ?5 IS NOT NULL AND ?6 IS NOT NULL
    AND ${validMemberNameSql(directoryName())}
    AND COALESCE((SELECT accepting FROM member_chat_preferences WHERE member_id=CAST(u.row_id AS TEXT)),1)=1
    AND NOT EXISTS(SELECT 1 FROM member_chat_blocks b WHERE (b.member_id=?1 AND b.blocked_id=CAST(u.row_id AS TEXT)) OR (b.member_id=CAST(u.row_id AS TEXT) AND b.blocked_id=?1))
    AND (${['c.name', 'c.english_name', 'u.name', 'c.company_name', 'c.title'].map(field => `instr(replace(lower(COALESCE(${field},'')),' ',''),?3)>0`).join(' OR ')})
    AND ${CHAT_INDUSTRY_FILTER}
    ${useOriginalCardLookup ? `AND ${currentOwnCard()}` : ''}
    `;
}
const directoryArgs = (actor, after = '', q = '', industry = '') => [actor.memberId, after, q.toLowerCase().replace(/ /g, ''), industry, JSON.stringify(actor.ids), actor.user.line_id];
const PUBLIC_CURSOR = 'public-v1:';
const registeredAlias = alias => REGISTERED.replaceAll('u.', alias + '.');
const canonicalAlias = alias => CURRENT_MEMBER.replaceAll('u.', alias + '.');
const uniqueCardMember = card => `(SELECT COUNT(*) FROM users recipient WHERE ${registeredAlias('recipient')} AND ${canonicalAlias('recipient')} AND ${cardMemberJoin(card, 'recipient')})=1`;
function publicDirectorySql(options) {
  const validUid = column => `COALESCE((length(${column})=33 AND substr(${column},1,1) IN ('U','u') AND substr(${column},2) NOT GLOB '*[^0-9a-fA-F]*'),0)`;
  // Keep current handles for the original card/thread endpoints, but display only a public version.
  // For the full invite ranking, resolve both card versions in sets and count
  // canonical owners once per ownership key. This preserves cardMemberJoin's
  // direct and active-linked ownership semantics without a users × cards scan.
  const ranked = options?.useRankedPublicCards === true;
  const source = ranked ? `WITH current_directory AS MATERIALIZED (${directorySql({...options,useOriginalCardLookup:false})}),
    public_member_keys AS MATERIALIZED (
      SELECT k.peer,k.owner FROM (${directoryMemberKeysSql()}) k
      JOIN users u ON u.row_id=k.peer WHERE ${REGISTERED} AND ${CURRENT_MEMBER}
    ), owner_counts AS MATERIALIZED (
      SELECT owner,count(*) AS owner_count FROM public_member_keys GROUP BY owner
    ), ranked_public_cards AS MATERIALIZED (
      SELECT p2.row_id AS handle,k.peer,ROW_NUMBER() OVER(PARTITION BY k.peer ORDER BY p2.updated_at DESC,p2.row_id DESC) AS rn
      FROM card_contacts p2 JOIN public_member_keys k ON k.owner=${cardOwner('p2')}
      WHERE ${ownCard('p2')} AND p2.visibility='public'
    )` : `WITH current_directory AS (${directorySql(options)})`;
  const publicCardJoin = ranked
    ? `JOIN ranked_public_cards r ON r.peer=d.peer AND r.rn=1
      JOIN card_contacts p ON p.row_id=r.handle`
    : `JOIN card_contacts p ON p.row_id=(SELECT p2.row_id FROM card_contacts p2 WHERE ${ownCard('p2')} AND p2.visibility='public'
      AND ${cardMemberJoin('p2', 'u')} ORDER BY p2.updated_at DESC,p2.row_id DESC LIMIT 1)`;
  const uniqueOwners = ranked
    ? `(SELECT owner_count FROM owner_counts WHERE owner=${cardOwner('c')})=1
      AND (SELECT owner_count FROM owner_counts WHERE owner=${cardOwner('p')})=1`
    : `${uniqueCardMember('c')} AND ${uniqueCardMember('p')}`;
  return `${source}
    SELECT d.handle,d.peer,d.avatar_line_id,d.member_number,p.row_id AS public_handle,
      ${memberDisplayNameSql('p.name', 'p.english_name')} AS name,
      p.company_name,p.title,p.custom_config,p.tags,p.services
    FROM current_directory d JOIN users u ON u.row_id=d.peer JOIN card_contacts c ON c.row_id=d.handle
    ${publicCardJoin}
    WHERE ${uniqueOwners}
      AND ${validMemberNameSql(memberDisplayNameSql('p.name', 'p.english_name'))}
      AND (SELECT COUNT(*) FROM users same_uid WHERE same_uid.line_id=u.line_id)=1
      AND NOT EXISTS(SELECT 1 FROM user_identity_links l WHERE l.status='active' AND u.line_id IN (l.old_line_id,l.new_line_id)
        AND (NOT (${validUid('l.old_line_id')}) OR NOT (${validUid('l.new_line_id')}) OR l.old_line_id=l.new_line_id
          OR (SELECT COUNT(*) FROM user_identity_links other WHERE other.status='active'
            AND (other.old_line_id IN (l.old_line_id,l.new_line_id) OR other.new_line_id IN (l.old_line_id,l.new_line_id)))<>1
          OR EXISTS(SELECT 1 FROM users linked WHERE linked.line_id IN (l.old_line_id,l.new_line_id) GROUP BY linked.line_id HAVING COUNT(*)>1)))`;
}
async function listPublicMembers(db, actor, params, env, fetcher) {
  if ([...params.keys()].some(key => !['scope', 'after'].includes(key))) fail('INVALID_QUERY', '公開會員名單不支援此搜尋條件');
  const after = text(params.get('after'));
  let anchor = '';
  if (after) {
    let decoded;
    try { if (!after.startsWith(PUBLIC_CURSOR) || after.length > 800) throw Error(); decoded = JSON.parse(decodeURIComponent(atob(after.slice(PUBLIC_CURSOR.length)))); }
    catch { fail('INVALID_CURSOR', '請重新載入公開會員名單'); }
    if (!Array.isArray(decoded) || decoded.length !== 3 || decoded[0] !== 1 || decoded[1] !== 'public' || typeof decoded[2] !== 'string' || !decoded[2] || decoded[2].length > 180 || /[/\\\u0000-\u001f\u007f]/.test(decoded[2])) fail('INVALID_CURSOR', '請重新載入公開會員名單');
    try { anchor = (await cardTarget(db, decoded[2])).memberId; }
    catch (error) { if (error instanceof ChatError) fail('INVALID_CURSOR', '會員名單已變更，請重新載入'); throw error; }
    // An old but still active handle may anchor the same canonical member after a private edit.
    const eligible = await statement(db, `SELECT handle FROM (${publicDirectorySql()}) WHERE peer=?7 LIMIT 1`, ...directoryArgs(actor), anchor).first();
    if (!eligible) fail('INVALID_CURSOR', '會員名單已變更，請重新載入');
  }
  const result = await rows(db, `SELECT * FROM (${publicDirectorySql()}) WHERE peer>?7 ORDER BY peer LIMIT ${PAGE + 1}`, ...directoryArgs(actor), anchor);
  const page = result.slice(0, PAGE), last = page.at(-1);
  const avatars = await hydrateMemberAvatars(db, env, actor, page, fetcher);
  const presence = await readIslandPresence(env, page);
  const items = page.map(row => ({ handle: text(row.handle), name: text(row.name).slice(0, 80), avatarUrl: avatars.get(text(row.avatar_line_id)) || '',
    company: text(row.company_name).slice(0, 100), title: text(row.title).slice(0, 80), memberNumber: isMemberNumber(row.member_number) ? text(row.member_number) : '', industry: memberIndustryLabel(row),
    ...(presence.states.get(text(row.peer)) || { online: false, onlineKnown: false }) }));
  return { items, next: result.length > PAGE ? PUBLIC_CURSOR + btoa(encodeURIComponent(JSON.stringify([1, 'public', last.handle]))) : '', presenceAvailable: presence.available };
}
// The general member directory can use a private self-profile summary. The market
// always binds empty search terms there and matches only against the public projection.
const marketSummary = `COALESCE(NULLIF(TRIM(CASE WHEN json_valid(p.custom_config)
  THEN CASE WHEN json_type(p.custom_config,'$.desc')='text' THEN json_extract(p.custom_config,'$.desc') END
  END),''),p.services,'')`;
const marketShop = `(SELECT s.id FROM store_shop_stores s
  WHERE s.owner_uid=p.avatar_line_id AND s.status='active' ORDER BY s.updated_at DESC,s.id LIMIT 1)`;
function directFullReferralSql(member, actorIds = '?5') {
  return `LOWER(TRIM(${member}.role)) IN (${FULL_ROLES.map(role => "'"+role+"'").join(',')})
    AND ${member}.referrer_id IN (SELECT value FROM json_each(${actorIds})
      WHERE length(value)=33 AND SUBSTR(value,1,1) IN ('U','u') AND SUBSTR(value,2) NOT GLOB '*[^0-9a-fA-F]*')`;
}
const excludeMarketReferral = peer => `NOT EXISTS(SELECT 1 FROM users recruit
  WHERE recruit.row_id=${peer} AND ${directFullReferralSql('recruit')})`;
function marketHandle(value) {
  const handle = text(value);
  if (!handle || handle.length > 180 || UID.test(handle) || /[/\\\u0000-\u001f\u007f]/.test(handle)) fail('INVALID_MEMBER', '請重新選擇公開名片');
  return handle;
}
async function listMarket(db, actor, params, env, fetcher) {
  const q = text(params.get('q')).toLowerCase().replace(/[\s\u3000]+/g,'');
  const after = params.has('after') ? marketHandle(params.get('after')) : '';
  const shops = params.get('shops');
  const online = params.get('online');
  if (q.length > 60 || ![null,'1'].includes(shops) || ![null,'1'].includes(online)) fail('INVALID_QUERY', '搜尋條件不正確');
  const batchSize = 80;
  const scanLimit = online ? batchSize * 3 : PAGE;
  const fields = ['p.name','p.company_name','p.title',marketSummary];
  const matches = fields.map(field => `instr(lower(replace(replace(COALESCE(${field},''),' ',''),char(12288),'')),?8)>0`).join(' OR ');
  const result = await rows(db, `SELECT p.public_handle,p.peer,p.avatar_line_id,p.name,p.company_name,p.title,
    ${marketSummary} AS summary,${marketShop} AS shop_id FROM (${publicDirectorySql()}) p
    WHERE CAST(p.public_handle AS TEXT)>?7
      AND NOT (length(p.public_handle)=33 AND lower(substr(p.public_handle,1,1))='u'
        AND substr(p.public_handle,2) NOT GLOB '*[^0-9a-fA-F]*')
      AND (?8='' OR ${matches}) AND (?9=0 OR ${marketShop} IS NOT NULL)
    ORDER BY CAST(p.public_handle AS TEXT) LIMIT ${scanLimit+1}`, ...directoryArgs(actor),after,q,Number(shops==='1'));
  const candidates = result.slice(0,scanLimit);
  let page = candidates;
  let last = candidates.at(-1);
  if (online) {
    const matches = [];
    const now = Date.now();
    for (let offset = 0; offset < candidates.length && matches.length < PAGE; offset += batchSize) {
      const batch = candidates.slice(offset,offset+batchSize);
      const presence = await readDirectoryPresence(env,batch,now);
      if (!presence.available) fail('PRESENCE_UNAVAILABLE','暫時無法確認在線狀態，請稍後再試。',503);
      matches.push(...batch.filter(row=>presence.states.get(text(row.peer))?.online===true));
    }
    page = matches.slice(0,PAGE);
    if (page.length===PAGE) last = page.at(-1);
  }
  const avatars = await hydrateMemberAvatars(db, env, actor, page, fetcher);
  return { items:page.map(row => ({
    handle:text(row.public_handle), name:text(row.name).slice(0,80),
    company:text(row.company_name).slice(0,100), title:text(row.title).slice(0,80),
    summary:text(row.summary).slice(0,120), shopId:UUID.test(row.shop_id||'') ? row.shop_id : '',
    avatarUrl:avatars.get(text(row.avatar_line_id))||''
  })), next:last && last!==result.at(-1) ? text(last.public_handle) : '' };
}
async function listMarketPartners(db, actor, body) {
  keys(body,['query','recommendation']);
  if (typeof body.query!=='string' || !body.query.trim() || body.query.length>300) {
    fail('INVALID_QUERY','請輸入想找的合作對象');
  }
  if (body.recommendation !== undefined && typeof body.recommendation !== 'boolean') fail('INVALID_QUERY','推薦條件不正確');
  const limit = 500;
  const candidates = await rows(db, `SELECT p.public_handle,p.company_name,p.title,p.services,p.custom_config,
    ${marketSummary} AS summary FROM (${publicDirectorySql()}) p
    WHERE NOT (length(p.public_handle)=33 AND lower(substr(p.public_handle,1,1))='u'
      AND substr(p.public_handle,2) NOT GLOB '*[^0-9a-fA-F]*')
      ${body.recommendation ? `AND ${excludeMarketReferral('p.peer')}` : ''}
    ORDER BY CAST(p.public_handle AS TEXT) LIMIT ${limit+1}`, ...directoryArgs(actor));
  const evidence = findAlliancePartnerEvidence(body.query,candidates.slice(0,limit).map(row => ({
    rowId:row.public_handle,Company:row.company_name,Title:row.title,Services:row.services?.trim() || row.summary,
    card:{customConfig:row.custom_config}
  })));
  const items = [...evidence].sort((a,b)=>b[1].hitCount-a[1].hitCount).slice(0,5)
    .map(([handle,{reason}])=>({handle,reason}));
  return {items,limited:candidates.length>limit};
}
async function listMarketRecommendations(db, actor) {
  const matches = await rows(db, `SELECT handle,score,reason FROM (
    SELECT p.public_handle AS handle,h.score,h.reason,
      ROW_NUMBER() OVER(PARTITION BY p.public_handle ORDER BY h.score DESC,h.updated_at DESC,h.intent_hash) AS rank
    FROM (${publicDirectorySql()}) p
    JOIN card_contacts c ON c.row_id=p.public_handle
    JOIN ai_match_pair_cache h ON h.requester_user_id=?6 AND h.pool_scope='public' AND h.result_source='ai'
      AND ((h.intent_hash=?7 AND h.candidate_card_row_id='member:'||p.peer AND h.candidate_version=p.public_handle)
        OR (h.intent_hash<>?7 AND h.candidate_card_row_id=p.public_handle))
    WHERE typeof(h.score) IN ('integer','real') AND h.score BETWEEN 70 AND 100
      AND LENGTH(TRIM(h.reason))>=8 AND datetime(h.updated_at)>=datetime(c.updated_at)
      AND ${excludeMarketReferral('p.peer')}
      AND NOT (length(p.public_handle)=33 AND lower(substr(p.public_handle,1,1))='u'
        AND substr(p.public_handle,2) NOT GLOB '*[^0-9a-fA-F]*')
  ) WHERE rank=1 ORDER BY score DESC,handle LIMIT 5`, ...directoryArgs(actor), DIRECTORY_MATCH_KEY);
  return {items:matches.map(row=>({handle:row.handle,score:row.score,reason:text(row.reason).slice(0,500)}))};
}
async function collectionRecommendationExclusions(db, actor, body) {
  keys(body,['handles']);
  const { handles } = body;
  if (!Array.isArray(handles) || !handles.length || handles.length > 20 || handles.some(handle =>
    typeof handle !== 'string' || !handle || handle.length > 180 || /[\u0000-\u001f\u007f]/.test(handle))) fail('INVALID_QUERY','請重新選擇收藏名片');
  const matches = await rows(db, `SELECT c.row_id FROM card_contacts c
    WHERE c.row_id IN (SELECT value FROM json_each(?2))
      AND (c.scanner_user_id IN (SELECT value FROM json_each(?1)) OR (TRIM(COALESCE(c.scanner_user_id,''))=''
        AND (c.creator_id IN (SELECT value FROM json_each(?1)) OR c.owner_user_id IN (SELECT value FROM json_each(?1)))))
      AND LOWER(COALESCE(c.source_type,'')) <> 'referral_placeholder'
      AND EXISTS (SELECT 1 FROM users u WHERE ${REGISTERED} AND ${CURRENT_MEMBER} AND ${directFullReferralSql('u','?1')}
        AND ((c.source_type='self_profile' AND ${uniqueCardMember('c')} AND ${CARD_JOIN})
          OR (NULLIF(c.claimed_by_uid,'') IS NOT NULL AND (c.claimed_by_uid=u.line_id OR EXISTS (
            SELECT 1 FROM user_identity_links l WHERE l.status='active' AND l.old_line_id=c.claimed_by_uid AND l.new_line_id=u.line_id)))))`,
  JSON.stringify(actor.ids), JSON.stringify(handles));
  return { excluded: matches.map(row => text(row.row_id)) };
}
async function marketPeer(db, actor, value, recommendation = false) {
  const handle = marketHandle(value);
  const row = await statement(db, `SELECT p.peer FROM (${publicDirectorySql({useOriginalCardLookup:true})}) p WHERE p.public_handle=?7
    ${recommendation ? `AND ${excludeMarketReferral('p.peer')}` : ''} LIMIT 1`, ...directoryArgs(actor),handle).first();
  if (!row) fail('MEMBER_UNAVAILABLE', '此名片目前未公開或未開放聯絡', 404);
  return { handle, peer:text(row.peer) };
}
async function marketCard(db, actor, value, recommendation) {
  if (recommendation !== null && recommendation !== '1') fail('INVALID_QUERY','推薦條件不正確');
  const member = await marketPeer(db,actor,value,recommendation === '1');
  const card = await peerCard(db,member,cardMemberJoin,ownCard);
  if (!card) fail('CARD_UNAVAILABLE', '對方目前沒有可查看的公開名片',404);
  return { card };
}
async function marketLetter(db, actor, body) {
  keys(body,['cardHandle','body','clientId']);
  if (typeof body.body!=='string' || !body.body.trim() || [...body.body].length>2000 || !UUID.test(body.clientId||'')) {
    fail('INVALID_MESSAGE','請輸入 1–2000 字的合作帖內容');
  }
  const member = await marketPeer(db,actor,body.cardHandle);
  const reply = await openThread(db,actor,{cardHandle:member.handle});
  const room = await thread(db,actor,reply.id);
  if (room.peer!==member.peer) fail('MEMBER_UNAVAILABLE','名片已變更，請重新選擇',409);
  const sent = await send(db,actor,room,{body:body.body,clientId:body.clientId},member.handle);
  return { ...sent, id:room.id };
}
async function memberPresence(db, actor, params, env, directory = false) {
  const raw = params.get('handles');
  if (typeof raw !== 'string' || raw.length > 20000) fail('INVALID_QUERY', '請重新載入島上狀態');
  let handles;
  try { handles = JSON.parse(raw); } catch { fail('INVALID_QUERY', '請重新選擇公開會員'); }
  if (!Array.isArray(handles) || !handles.length || handles.length > 100 || handles.some(handle => typeof handle !== 'string' || !handle || handle.length > 180 || /[/\\\u0000-\u001f\u007f]/.test(handle)) || new Set(handles).size !== handles.length) fail('INVALID_QUERY', '請選擇1至100位公開會員');
  const source = directory ? `SELECT d.handle,d.peer FROM (${directorySql({useOriginalCardLookup:true})}) d
    JOIN card_contacts c ON c.row_id=d.handle WHERE ${uniqueCardMember('c')}
      AND (SELECT count(*) FROM users WHERE line_id=d.avatar_line_id)=1
      AND (SELECT count(*) FROM user_identity_links l WHERE l.status='active'
        AND d.avatar_line_id IN (l.old_line_id,l.new_line_id))<=1` : publicDirectorySql();
  const eligible = await rows(db, `SELECT handle,peer FROM (${source}) WHERE handle IN (SELECT value FROM json_each(?7))`, ...directoryArgs(actor), JSON.stringify(handles));
  const presence = await (directory ? readDirectoryPresence : readIslandPresence)(env,eligible);
  const found = new Map(eligible.map(row => [text(row.handle), row]));
  return { items: handles.filter(handle => found.has(handle)).map(handle => ({ handle, ...(presence.states.get(text(found.get(handle).peer)) || { online: false, onlineKnown: false }) })), presenceAvailable: presence.available };
}
async function directoryPeer(db, actor, encodedHandle) {
  if (encodedHandle.length > 1620) fail('INVALID_MEMBER', '請重新選擇會員');
  let handle;
  try { handle = decodeURIComponent(encodedHandle); } catch { fail('INVALID_MEMBER', '請重新選擇會員'); }
  if (!handle || handle.length > 180 || /[/\\\u0000-\u001f\u007f]/.test(handle)) fail('INVALID_MEMBER', '請重新選擇會員');
  const peer = await cardTarget(db, handle);
  if (peer.memberId === actor.memberId) fail('MEMBER_UNAVAILABLE', '請從我的名片查看本人資料', 403);
  const state = await contactState(db, actor.memberId, peer.memberId);
  if (state.blocked || !state.accepting) fail('CONTACT_CLOSED', '對方目前未開放聯絡', 403);
  // Recheck the same current directory entry; a stored/guessed older card ID grants no extra visibility.
  const visible = await statement(db, `${directorySql({useOriginalCardLookup:true})} AND c.row_id=?7 LIMIT 1`, ...directoryArgs(actor), handle).first();
  if (!visible) fail('MEMBER_UNAVAILABLE', '會員名單已變更，請重新搜尋', 403);
  return peer.memberId;
}
async function directoryCard(db, actor, encodedHandle) {
  const peer = await directoryPeer(db, actor, encodedHandle);
  const card = await peerCard(db, { peer }, cardMemberJoin, ownCard);
  if (!card) fail('CARD_UNAVAILABLE', '對方目前沒有可查看的公開名片', 404);
  return { card };
}
async function memberLineContact(db, memberId) {
  const pref = await statement(db, 'SELECT line_contact_url FROM member_chat_preferences WHERE member_id=?', memberId).first();
  return normalizeLineContact(pref?.line_contact_url || '') || '';
}
async function directoryLineContact(db, actor, encodedHandle) {
  const peer = await directoryPeer(db, actor, encodedHandle);
  const lineContact = await memberLineContact(db, peer);
  if (lineContact) return { lineContact };
  const card = await peerCard(db, { peer }, cardMemberJoin, ownCard);
  return { lineContact: (card?.buttons || [])
    .map(button => /^https:\/\//i.test(button.url) ? normalizeLineContact(button.url) : null).find(Boolean) || '' };
}
async function listMembers(db, actor, params, env, fetcher) {
  if (params.has('scope')) {
    if (params.get('scope') !== 'public') fail('INVALID_QUERY', '會員名單範圍不正確');
    return listPublicMembers(db, actor, params, env, fetcher);
  }
  const q = text(params.get('q')), after = text(params.get('after')), industry = text(params.get('industry')), sort = text(params.get('sort'));
  if (after.startsWith(PUBLIC_CURSOR)) fail('INVALID_CURSOR', '請重新載入會員名單');
  if (q.length > 60 || after.length > 800 || !['', 'latest', 'match', 'random'].includes(sort) || (sort === 'random' && params.has('after'))) fail('INVALID_QUERY', '搜尋條件不正確');
  if (industry && !CHAT_INDUSTRIES.includes(industry)) fail('INVALID_QUERY', '請選擇有效的業種');
  let anchor = [-1, '', ''];
  if (sort && after) {
    try { anchor = JSON.parse(decodeURIComponent(atob(after))); } catch { fail('INVALID_CURSOR', '請重新整理名單'); }
    if (!Array.isArray(anchor) || anchor.length !== 3 || !Number.isFinite(anchor[0]) || anchor[0] < -1 || anchor[0] > 100 || typeof anchor[1] !== 'string' || anchor[1].length > 80 || typeof anchor[2] !== 'string' || anchor[2].length > 180) fail('INVALID_CURSOR', '請重新整理名單');
  }
  const random = sort === 'random';
  const order = random ? 'RANDOM()' : sort === 'match' ? 'COALESCE(score,-1) DESC,latest DESC,CAST(handle AS TEXT)' : sort === 'latest' ? 'latest DESC,CAST(handle AS TEXT)' : 'CAST(handle AS TEXT)';
  const afterSql = random ? '1=1' : !sort ? 'CAST(handle AS TEXT)>?2' : `(?2='' OR ${sort === 'match' ? 'COALESCE(score,-1)<?7 OR (COALESCE(score,-1)=?7 AND ' : ''}(latest<?8 OR (latest=?8 AND CAST(handle AS TEXT)>?9))${sort === 'match' ? ')' : ''})`;
  let result;
  const query = async withScores => rows(db, `${directoryScoresSql(directorySql(), withScores)}
    SELECT *,SUM(CASE WHEN score IS NULL AND (TRIM(COALESCE(company_name,''))<>'' OR TRIM(COALESCE(title,''))<>'') THEN 1 ELSE 0 END) OVER() AS pending FROM scored
    WHERE ${afterSql} ORDER BY ${order} LIMIT ${random ? PAGE : PAGE + 1}`, ...directoryArgs(actor, after, q, industry), ...(sort && !random ? anchor : []));
  try { result = await query(true); }
  catch { result = await query(false); } // A cache outage never hides the authorized directory.
  const page = result.slice(0, PAGE), last = page.at(-1);
  const avatars = await hydrateMemberAvatars(db, env, actor, page, fetcher);
  const items = page.map(row => ({ handle: text(row.handle), name: text(row.name).slice(0, 80), avatarUrl: avatars.get(text(row.avatar_line_id)) || '', company: text(row.company_name).slice(0, 100), title: text(row.title).slice(0, 80), memberNumber:isMemberNumber(row.member_number)?text(row.member_number):'', match: row.score == null ? null : { score: row.score, source: row.source, basis: row.basis } }));
  return { items, next: !random && result.length > PAGE ? (sort ? btoa(encodeURIComponent(JSON.stringify([last.score ?? -1, last.latest, last.handle]))) : text(last.handle)) : '', industries: CHAT_INDUSTRIES,
    matchWork: { pending: Number(result[0]?.pending || 0), status: await directoryMatchState(db, actor.memberId) } };
}
async function listThreads(db, actor, params) {
  const before = cursor(params.get('before')) || Number.MAX_SAFE_INTEGER;
  const result = await rows(db, `SELECT t.id,u.name,m.body,m.created_at,m.seq,
    (SELECT count(*) FROM member_chat_messages n WHERE n.thread_id=t.id AND n.sender_id<>?1 AND n.read_at IS NULL) AS unread
    FROM member_chat_threads t JOIN users u ON CAST(u.row_id AS TEXT)=CASE WHEN t.member_a=?1 THEN t.member_b ELSE t.member_a END
    JOIN member_chat_messages m ON m.seq=(SELECT MAX(seq) FROM member_chat_messages WHERE thread_id=t.id)
    WHERE (t.member_a=?1 OR t.member_b=?1) AND m.seq<?2 ORDER BY m.seq DESC LIMIT 31`, actor.memberId, before);
  const items = result.slice(0, PAGE).map(row => ({ id: row.id, name: text(row.name).slice(0, 80), preview: row.body.slice(0, 80), createdAt: row.created_at, unread: row.unread }));
  return { items, next: result.length > PAGE ? String(result[PAGE - 1].seq) : '' };
}
async function unreadCount(db, actor) {
  // Match listThreads visibility across every page without returning any conversation contents.
  const row = await statement(db, `SELECT COUNT(*) AS unread
    FROM member_chat_threads t
    JOIN users u ON CAST(u.row_id AS TEXT)=CASE WHEN t.member_a=?1 THEN t.member_b ELSE t.member_a END
    JOIN member_chat_messages m ON m.thread_id=t.id
    WHERE (t.member_a=?1 OR t.member_b=?1) AND m.sender_id<>?1 AND m.read_at IS NULL`, actor.memberId).first();
  if (!Number.isSafeInteger(row?.unread) || row.unread < 0) throw Error('CHAT_UNREAD_UNAVAILABLE');
  return { unread: row.unread };
}
async function openThread(db, actor, body) {
  keys(body, ['cardHandle']);
  const peer = await cardTarget(db, body.cardHandle);
  if (peer.memberId === actor.memberId) fail('SELF_CHAT', '不能傳訊給自己');
  const state = await contactState(db, actor.memberId, peer.memberId);
  const [a, b] = [actor.memberId, peer.memberId].sort();
  const existing = await statement(db, 'SELECT id FROM member_chat_threads WHERE member_a=? AND member_b=?', a, b).first();
  if (state.blocked || (!state.accepting && !existing)) fail('CONTACT_CLOSED', '對方目前未開放聯絡', 403);
  if (!existing) {
    const named = await statement(db, `SELECT ${namedContactSql} AS valid`, actor.memberId, peer.memberId).first();
    if (!named?.valid) fail('MEMBER_UNAVAILABLE', '對方尚未設定有效姓名，請重新選擇會員', 403);
  }
  if (!existing) await run(db, `INSERT INTO member_chat_threads(id,member_a,member_b)
    SELECT ?3,?4,?5 WHERE ${NO_BLOCK} AND COALESCE((SELECT accepting FROM member_chat_preferences WHERE member_id=?2),1)=1
    AND ${ownChatCardExistsSql('?6')}
    AND ${namedContactSql}
    ON CONFLICT(member_a,member_b) DO NOTHING`, actor.memberId, peer.memberId, crypto.randomUUID(), a, b, JSON.stringify(actor.ids));
  const row = await statement(db, 'SELECT id FROM member_chat_threads WHERE member_a=? AND member_b=?', a, b).first();
  if (!row) fail('CONTACT_CLOSED', '對方目前未開放聯絡', 403);
  return { id: row.id, peer: await peerInfo(db, peer.memberId) };
}
async function send(db, actor, room, body, publicHandle = '') {
  keys(body, ['body', 'clientId', 'couponHandle']);
  const coupon = body.couponHandle ?? '';
  if (typeof coupon !== 'string' || (coupon && !/^exc_[0-9a-f-]{36}$/i.test(coupon))) fail('INVALID_COUPON', '請重新選擇優惠券');
  if (typeof body.body !== 'string' || !body.body.trim() || [...body.body].length > 2000 || !UUID.test(body.clientId || '')) fail('INVALID_MESSAGE', '請輸入 1–2000 字的文字訊息');
  const content = body.body.trim();
  const previous = await statement(db, 'SELECT * FROM member_chat_messages WHERE sender_id=? AND client_id=?', actor.memberId, body.clientId).first();
  if (previous) {
    if (previous.thread_id !== room.id || previous.body !== content || (previous.coupon_handle || '') !== coupon) fail('RETRY_CONFLICT', '這次重送的內容不一致，請重新傳送', 409);
    return { item: message(previous, actor.memberId), duplicate: true };
  }
  const peer = await statement(db, 'SELECT row_id,line_id,name,phone FROM users WHERE row_id=?', room.peer).first();
  if (!registered(peer)) fail('CONTACT_CLOSED', '對方目前無法接收訊息', 403);
  // One conditional write enforces block, first-contact preference and rate limits atomically.
  const marketGuard = publicHandle ? `AND EXISTS(SELECT 1 FROM users u JOIN card_contacts c ON ${CARD_JOIN}
    WHERE u.row_id=?2 AND c.row_id=?9 AND ${ownCard('c')} AND c.visibility='public'
    AND COALESCE((SELECT accepting FROM member_chat_preferences WHERE member_id=?2),1)=1)` : '';
  await run(db, `INSERT INTO member_chat_messages(thread_id,sender_id,client_id,body,coupon_handle)
    SELECT ?3,?1,?4,?5,?6 WHERE ${NO_BLOCK}
    AND ${ownChatCardExistsSql('?8')}
    AND (?6='' OR ${SENDABLE_COUPON})
    AND (COALESCE((SELECT accepting FROM member_chat_preferences WHERE member_id=?2),1)=1 OR EXISTS(SELECT 1 FROM member_chat_messages WHERE thread_id=?3))
    AND (SELECT count(*) FROM member_chat_messages WHERE sender_id=?1 AND created_at>=datetime('now','-1 minute'))<20
    AND (SELECT count(*) FROM member_chat_messages WHERE sender_id=?1 AND created_at>=datetime('now','-1 day'))<500
    ${marketGuard}
    ON CONFLICT(sender_id,client_id) DO NOTHING`, actor.memberId, room.peer, room.id, body.clientId, content, coupon, actor.uid, JSON.stringify(actor.ids), ...(publicHandle ? [publicHandle] : []));
  const saved = await statement(db, 'SELECT * FROM member_chat_messages WHERE sender_id=? AND client_id=?', actor.memberId, body.clientId).first();
  if (!saved) fail('SEND_LIMITED', '目前無法傳送：請確認聯絡狀態、優惠券是否仍有效，或稍後再試', 429);
  if (saved.thread_id !== room.id || saved.body !== content || (saved.coupon_handle || '') !== coupon) fail('RETRY_CONFLICT', '這次重送的內容不一致', 409);
  return { item: message(saved, actor.memberId) };
}
export async function handleMemberChat(request, env, fetcher = fetch) {
  const url = new URL(request.url);
  if (url.pathname !== BASE && !url.pathname.startsWith(BASE + '/')) return null;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEADERS });
  try {
    if (!['GET', 'POST'].includes(request.method)) fail('METHOD_NOT_ALLOWED', '不支援的操作', 405);
    const db = env.ACTMASTER_DB.withSession ? env.ACTMASTER_DB.withSession('first-primary') : env.ACTMASTER_DB;
    const path = url.pathname.slice(BASE.length), params = url.searchParams;
    const actor = await authenticate(request, db, env, fetcher, path === '/line-contact');
    if (path === '/unread' && request.method !== 'GET') fail('METHOD_NOT_ALLOWED', '未讀數量僅提供查詢', 405);
    const allowedParams = path === '/market' ? ['q','shops','after','online'] : path === '/market/card' ? ['handle','recommendation'] :
      path === '/members' ? ['q', 'industry', 'after', 'sort', 'scope'] : ['/presence','/directory-presence'].includes(path) && request.method === 'GET' ? ['handles'] : path === '/coupons' ? ['after'] : path === '/threads' ? ['before'] : /^\/threads\/.+\/coupon$/.test(path) ? ['seq'] : /^\/threads\/.+\/messages$/.test(path) ? ['before', 'after'] : [];
    for (const key of params.keys()) if (!allowedParams.includes(key) || params.getAll(key).length !== 1) fail('INVALID_QUERY', '查詢條件不正確');
    const body = request.method === 'POST' ? await jsonBody(request) : {};
    let data;
    if (path === '/market' && request.method === 'GET') data = await listMarket(db, actor, params, env, fetcher);
    else if (path === '/market/recommendations' && request.method === 'GET') data = await listMarketRecommendations(db, actor);
    else if (path === '/market/collection-recommendation-exclusions' && request.method === 'POST') data = await collectionRecommendationExclusions(db, actor, body);
    else if (path === '/market/partners' && request.method === 'POST') data = await listMarketPartners(db, actor, body);
    else if (path === '/market/card' && request.method === 'GET') data = await marketCard(db, actor, params.get('handle'), params.get('recommendation'));
    else if (path === '/market/letters' && request.method === 'POST') data = await marketLetter(db, actor, body);
    else if (path === '/presence' || path === '/directory-presence') {
      const directory = path === '/directory-presence';
      if (request.method === 'POST') {
        keys(body, []);
        if (!directory) await requireIslandInteraction(db, actor);
        const optedOut = directory && (await statement(db,'SELECT accepting FROM member_chat_preferences WHERE member_id=?',actor.memberId).first())?.accepting === 0;
        if (optedOut) data = { heartbeat:false, retryAfterSeconds:60 };
        else {
          const presence = await (directory ? recordDirectoryPresence : recordIslandPresence)(env,actor);
          if (!presence.available) fail('PRESENCE_UNAVAILABLE', '在線狀態暫時無法更新，仍可繼續交流', 503);
          data = { heartbeat: true, retryAfterSeconds: presence.retryAfterSeconds };
        }
      } else {
        if (request.body !== null) fail('INVALID_BODY', '島上狀態查詢不接受資料內容');
        data = await memberPresence(db, actor, params, env,directory);
      }
    } else if (path === '/unread' && request.method === 'GET') {
      if (request.body !== null) fail('INVALID_BODY', '未讀數量查詢不接受資料內容');
      data = await unreadCount(db, actor);
    } else if (path === '/me' && request.method === 'GET') {
      const pref = await statement(db, 'SELECT accepting FROM member_chat_preferences WHERE member_id=?', actor.memberId).first();
      data = { accepting: pref?.accepting !== 0, notifications: await notificationPreference(db, actor.memberId) };
    } else if (path === '/notifications' && request.method === 'POST') {
      keys(body, ['enabled']); if (typeof body.enabled !== 'boolean') fail('INVALID_SETTING', '設定不正確');
      if (body.enabled) {
        if (!env.LINE_CHANNEL_ACCESS_TOKEN) fail('NOTIFICATIONS_UNAVAILABLE', 'LINE 通知尚未啟用，請聯絡管理員', 503);
        let response;
        try { response = await fetcher(`https://api.line.me/v2/bot/profile/${actor.uid}`, { headers: { Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}` }, redirect: 'manual', signal: AbortSignal.timeout(8000) }); }
        catch { fail('NOTIFICATIONS_UNAVAILABLE', '暫時無法確認 LINE 通知，請稍後重試', 503); }
        if (!response.ok) {
          await response.body?.cancel();
          if (response.status === 404) fail('FOLLOW_REQUIRED', '請先加入點數通官方帳號好友並解除封鎖，再開啟通知', 403);
          fail('NOTIFICATIONS_UNAVAILABLE', '暫時無法確認 LINE 通知，請稍後重試', 503);
        }
        const profile = await jsonBody(response, 8192);
        if (profile.userId !== actor.uid) fail('AUTH_INVALID', '無法確認通知收件身分', 403);
      }
      await saveNotificationPreference(db, actor, body.enabled);
      data = { notifications: body.enabled };
    } else if (path === '/line-contact') {
      if (request.method === 'POST') {
        keys(body, ['lineContact']);
        const lineContact = normalizeLineContact(body.lineContact);
        if (lineContact === null) fail('INVALID_LINE_CONTACT', '請填寫私人 LINE ID 或有效的 LINE 加好友網址（line.me／lin.ee）');
        await run(db, 'INSERT INTO member_chat_preferences(member_id,line_contact_url) VALUES(?,?) ON CONFLICT(member_id) DO UPDATE SET line_contact_url=excluded.line_contact_url', actor.memberId, lineContact);
        data = { lineContact };
      } else {
        data = { lineContact: await memberLineContact(db, actor.memberId) };
      }
    } else if (path === '/preferences' && request.method === 'POST') {
      keys(body, ['accepting']); if (typeof body.accepting !== 'boolean') fail('INVALID_SETTING', '設定不正確');
      await run(db, 'INSERT INTO member_chat_preferences(member_id,accepting) VALUES(?,?) ON CONFLICT(member_id) DO UPDATE SET accepting=excluded.accepting', actor.memberId, Number(body.accepting));
      data = { accepting: body.accepting };
    } else if (path === '/matches' && request.method === 'POST') {
      keys(body, []); data = await registerDirectoryMatching(db, actor);
    } else if (/^\/members\/[^/]+\/card$/.test(path)) {
      if (request.method !== 'GET') fail('METHOD_NOT_ALLOWED', '不支援的操作', 405);
      data = await directoryCard(db, actor, path.slice('/members/'.length, -'/card'.length));
    } else if (/^\/members\/[^/]+\/line-contact$/.test(path)) {
      if (request.method !== 'GET') fail('METHOD_NOT_ALLOWED', '不支援的操作', 405);
      data = await directoryLineContact(db, actor, path.slice('/members/'.length, -'/line-contact'.length));
    } else if (path === '/members' && request.method === 'GET') data = await listMembers(db, actor, params, env, fetcher);
    else if (path === '/coupons' && request.method === 'GET') {
      const after = text(params.get('after')); if (after.length > 120) fail('INVALID_QUERY', '分頁位置不正確');
      data = await ownCoupons(db, actor, after);
    }
    else if (path === '/threads' && request.method === 'GET') data = await listThreads(db, actor, params);
    else if (path === '/threads' && request.method === 'POST') data = await openThread(db, actor, body);
    else {
      const match = path.match(/^\/threads\/([^/]+)\/(messages|read|block|report|card|coupon|line-contact)$/);
      if (!match) fail('NOT_FOUND', '找不到功能', 404);
      const room = await thread(db, actor, match[1]);
      if (['card', 'coupon', 'line-contact'].includes(match[2])) {
        if ((await contactState(db, actor.memberId, room.peer)).blocked) fail('CONTACT_CLOSED', '目前已封鎖聯絡', 403);
        if (match[2] === 'line-contact') {
          if (request.method !== 'GET') fail('METHOD_NOT_ALLOWED', '不支援的操作', 405);
          data = { lineContact: await memberLineContact(db, room.peer) };
        } else if (match[2] === 'card') {
          if (request.method !== 'GET') fail('METHOD_NOT_ALLOWED', '不支援的操作', 405);
          const card = await peerCard(db, room, cardMemberJoin, ownCard);
          if (!card) fail('CARD_UNAVAILABLE', '對方目前沒有可查看的公開名片', 404);
          data = { card };
        } else {
          keys(body, []);
          const seq = cursor(params.get('seq')); if (!seq) fail('INVALID_CURSOR', '請重新選擇優惠券');
          data = await chatCoupon(db, actor, room, seq, request.method === 'POST');
          if (!data?.coupon) fail(data?.code || 'COUPON_UNAVAILABLE', data?.error || '優惠券已下架或無法使用', 404);
          if (!data.success) fail(data.code || 'COUPON_UNAVAILABLE', data.error || '優惠券無法使用', 409);
        }
      } else if (match[2] === 'messages' && request.method === 'GET') {
        const before = cursor(params.get('before')), after = cursor(params.get('after'));
        if (before && after) fail('INVALID_CURSOR', '分頁條件不正確');
        const result = await rows(db, `SELECT * FROM member_chat_messages WHERE thread_id=? AND seq ${after ? '>' : '<'} ? ORDER BY seq ${after ? 'ASC' : 'DESC'} LIMIT 31`, room.id, after || before || Number.MAX_SAFE_INTEGER);
        const page = result.slice(0, PAGE); if (!after) page.reverse();
        const state = await contactState(db, actor.memberId, room.peer);
        const lastRead = await statement(db, 'SELECT MAX(seq) AS seq FROM member_chat_messages WHERE thread_id=? AND sender_id=? AND read_at IS NOT NULL', room.id, actor.memberId).first();
        data = { items: page.map(row => message(row, actor.memberId)), more: result.length > PAGE, peer: await peerInfo(db, room.peer), blocked: state.blocked, blockedByMe: state.blockedByMe, lastRead: lastRead?.seq || 0 };
      } else if (match[2] === 'messages' && request.method === 'POST') data = await send(db, actor, room, body);
      else if (match[2] === 'read' && request.method === 'POST') {
        keys(body, ['through']); const through = cursor(body.through);
        if (!through || !await statement(db, 'SELECT seq FROM member_chat_messages WHERE thread_id=? AND seq=?', room.id, through).first()) fail('INVALID_CURSOR', '已讀位置不正確');
        await run(db, 'UPDATE member_chat_messages SET read_at=CURRENT_TIMESTAMP WHERE thread_id=? AND sender_id<>? AND seq<=? AND read_at IS NULL', room.id, actor.memberId, through);
        data = { through };
      } else if (match[2] === 'block' && request.method === 'POST') {
        keys(body, ['blocked']); if (typeof body.blocked !== 'boolean') fail('INVALID_SETTING', '設定不正確');
        if (body.blocked) await run(db, 'INSERT INTO member_chat_blocks(member_id,blocked_id) VALUES(?,?) ON CONFLICT DO NOTHING', actor.memberId, room.peer);
        else await run(db, 'DELETE FROM member_chat_blocks WHERE member_id=? AND blocked_id=?', actor.memberId, room.peer);
        data = { blockedByMe: body.blocked };
      } else if (match[2] === 'report' && request.method === 'POST') {
        keys(body, ['seq', 'reason']); const seq = cursor(body.seq), reason = text(body.reason);
        if (!reason || reason.length > 300) fail('INVALID_REPORT', '請填寫 1–300 字檢舉原因');
        const target = await statement(db, 'SELECT seq FROM member_chat_messages WHERE seq=? AND thread_id=? AND sender_id<>?', seq, room.id, actor.memberId).first();
        if (!target) fail('NOT_FOUND', '找不到可檢舉的訊息', 404);
        await run(db, 'INSERT INTO member_chat_reports(reporter_id,message_seq,reason) VALUES(?,?,?) ON CONFLICT DO NOTHING', actor.memberId, seq, reason);
        data = { reported: true };
      } else fail('METHOD_NOT_ALLOWED', '不支援的操作', 405);
    }
    return reply({ success: true, ...data });
  } catch (error) {
    if (error instanceof IslandAccessError) return reply({ success: false, code: error.code, error: error.message }, error.status);
    if (error instanceof ChatError) return reply({ success: false, code: error.code, error: error.message }, error.status);
    // Do not log tokens, recipient IDs, message bodies or raw SQL errors.
    console.error('member_chat_unavailable');
    return reply({ success: false, code: 'CHAT_UNAVAILABLE', error: '會員私訊暫時無法使用，請稍後重試；若尚未啟用，請聯絡管理員' }, 503);
  }
}

export async function processMemberDirectoryMatches(env, score) {
  const resolve = async (db, uid, memberId) => {
    let actor;
    try { actor = await identity(db, uid); } catch (error) { if (error instanceof ChatError) return null; throw error; }
    if (actor.memberId !== memberId || !ExchangeZoneModule.access({}, env, { userId: uid, role: actor.user.role }).access?.allowed) return null;
    return await statement(db, `SELECT row_id FROM card_contacts c WHERE ${ownCard('c')} AND ${cardOwner('c')} IN (SELECT value FROM json_each(?)) LIMIT 1`, JSON.stringify(actor.ids)).first() ? actor : null;
  };
  return runDirectoryMatchJobs(env, {
    resolve, score,
    self: (db, actor) => statement(db, `SELECT c.company_name,c.title FROM card_contacts c WHERE ${ownCard('c')} AND ${cardOwner('c')} IN (SELECT value FROM json_each(?)) ORDER BY c.updated_at DESC,c.row_id DESC LIMIT 1`, JSON.stringify(actor.ids)).first(),
    candidates: (db, actor, limit) => rows(db, `${directoryScoresSql(directorySql())} SELECT * FROM scored WHERE score IS NULL
      AND (TRIM(COALESCE(company_name,''))<>'' OR TRIM(COALESCE(title,''))<>'') ORDER BY latest DESC,CAST(handle AS TEXT) LIMIT ?7`, ...directoryArgs(actor), limit)
  });
}

// Scheduled independently of browser polling; no client-triggered push endpoint.
export async function processMemberChatNotifications(env, fetcher = fetch) {
  return deliverChatNotifications(env, async (db, uid, memberId) => {
    let actor;
    try { actor = await identity(db, uid); }
    catch (error) { if (error instanceof ChatError) return false; throw error; }
    if (actor.memberId !== memberId || !ExchangeZoneModule.access({}, env, { userId: uid, role: actor.user.role }).access?.allowed) return false;
    return !!await statement(db, `SELECT c.row_id FROM card_contacts c WHERE ${ownCard('c')} AND ${cardOwner('c')} IN (SELECT value FROM json_each(?)) LIMIT 1`, JSON.stringify(actor.ids)).first();
  }, fetcher);
}
