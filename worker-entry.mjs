import legacyWorker, { runAutomatedUploaderMatch, deliverRegistrationShoppingCredits, storeInviteProfileView, scoreMemberDirectoryBatch, storeCommercePointService, getContractAdminNotificationIds, getContractAdminNotificationNames, verifiedFriendReferralNetwork, CARD_VIDEO_UPLOAD_PATH, CARD_VIDEO_PREVIEW_PATH, handleCardVideoRequest } from './workerbackup.js';
import { storeVenueQrPointCallbacks, envelopeWallet } from './workerbackup.js';
import { handleEnvelopes } from './worker/pointpass-envelopes.mjs';
import { CustomerTagAnalysisModule } from './worker/customer-tag-analysis.mjs';
import { CardFateTagAnalysisModule } from './worker/card-fate-tag-analysis.mjs';
import { CardUploaderMatchModule } from './worker/card-uploader-match.mjs';
import { ExchangeZoneCouponModule } from './worker/exchange-zone-coupon.mjs';
import { ExchangeZoneModule } from './worker/exchange-zone.mjs';
import { handleExchangeMediaUpload } from './worker/exchange-zone-media.mjs';
import { exchangeInteractionError } from './worker/island-interaction-access.mjs';
import { createCardImageJob, saveCardImageResult } from './worker/a-kaffit-card-image-processing.mjs';
import { findOwnedCollectionImageCard, readCollectionCardImage } from './worker/collection-card-image.mjs';
import { recognizeAkaffitBusinessCard } from './worker/a-kaffit-card-recognize.mjs';
import { MatchInterestModule } from './worker/match-interest.mjs';
import { handleStoreShop, readJson, ShopError } from './worker/store-shop.mjs';
import { handleBrandedStorePage } from './worker/store-branded-page.mjs';
import { BRAND_STORE_HOST } from './js/modules/store-public-link.mjs';
import { handleStoreVenueQr, isStoreVenueQrCode } from './worker/store-venue-qr.mjs';
import { handleBrandedInviteLink, saveShortFriendInvite } from './worker/invite-short-links.mjs';
import { handleStoreCommerce } from './worker/store-commerce.mjs';
import { deliverStoreOrderLineNotices } from './worker/store-order-line-notices.mjs';
import { deliverStoreOrderSaleEmail } from './worker/store-order-sale-email.mjs';
import { handleStoreInviteBinding } from './worker/store-invite-binding.mjs';
import { handleStoreAdmin } from './worker/store-admin.mjs';
import { handleMuse, sweepMuse, deliverMuseOwnerDigest } from './worker/store-muse.mjs';
import { handleAdminOverviewStats } from './worker/admin-overview-stats.mjs';
import { handleStoreAdminPins } from './worker/store-admin-pins.mjs';
import { handleStoreAdminProducts } from './worker/store-admin-products.mjs';
import { handleHomeShopPicks } from './worker/home-shop-picks.mjs';
import { handleStoreAdminCatalog } from './worker/store-admin-catalog.mjs';
import { handlePartnerOnboarding } from './worker/partner-onboarding-ai.mjs';
import { handleStoreConsumptionJournal } from './worker/store-consumption-journal.mjs';
import { handleBonusPerformanceDate } from './worker/bonus-performance-date.mjs';
import { handleBonusOrderSequence, handleBonusOrderSequenceConfirm } from './worker/bonus-order-sequence.mjs';
import { handleBonusReleaseControl } from './worker/bonus-release-control.mjs';
import { handleAdminFinanceReport } from './worker/admin-finance-report.mjs';
import { handleMemberChat, processMemberChatNotifications, processMemberDirectoryMatches } from './worker/member-chat.mjs';
import { handleAllianceQuest } from './worker/alliance-quest.mjs';
import { handleMemberProfileRegion } from './worker/member-profile-region.mjs';
import { handleActivityShortLink } from './worker/activity-short-links.mjs';
import { handleAiAdvance, processAiAdvanceReminders } from './worker/ai-advance.mjs';
import { handleMemberEvents } from './worker/member-hosted-events.mjs';
import { handleCheckinMall } from './worker/checkin-mall-card.mjs';
import { handleCheckinChatDashboard } from './worker/checkin-chat-dashboard.mjs';
import { handleRewardUnits } from './worker/reward-unit-directory.mjs';
import { handleRewardApplications } from './worker/reward-applications.mjs';
import { processApplicationAdminNotifications } from './worker/application-admin-notifications.mjs';
import { deliverFullApplicationMail } from './worker/full-application-email.mjs';
import { handlePartnerContracts } from './worker/partner-bonus-v2.mjs';
import { handleIslandEntry } from './worker/island-entry.mjs';
import { handleIslandVideoCard } from './worker/island-video-card.mjs';
import { reserveFriendReferral, issueFriendReferralForToken, visitFriendReferral, reconcileFriendReferralInbox } from './worker/friend-referral-credit.mjs';

const TAG_ACTIONS = new Map([
  ['listCustomerTagProfiles', 'listProfiles'],
  ['getCustomerTagAnalysisControl', 'getControl'],
  ['saveCustomerTagAnalysisControl', 'saveControl'],
  ['saveCustomerTagModelPrice', 'savePrice'],
  ['estimateCustomerTagAnalysisBatch', 'estimateBatch'],
  ['approveCustomerTagAnalysisBatch', 'approveBatch'],
  ['pauseCustomerTagAnalysisBatch', 'pauseBatch']
]);
const MATCH_INTEREST_ACTIONS = new Set([
  'toggleAiMatchInterest',
  'getAiMatchInterestStates',
  'getAiMatchInterestSummary'
]);

const text = value => String(value ?? '').trim();

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
}

async function lineUserId(request, payload, env, {useCache = true} = {}) {
  const token = text(payload.lineAccessToken || request.headers.get('Authorization')?.replace(/^Bearer\s+/i, ''));
  if (!token) return '';
  const cacheKey = `AUTH_${token.slice(0, 30)}`;
  const cached = useCache && env.ACTMASTER_KV ? text(await env.ACTMASTER_KV.get(cacheKey).catch(() => '')) : '';
  if (cached) return cached;
  const response = await fetch('https://api.line.me/v2/profile', { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) return '';
  const profile = await response.json();
  const userId = text(profile.userId);
  if (userId && useCache && env.ACTMASTER_KV) await env.ACTMASTER_KV.put(cacheKey, userId, { expirationTtl: 3600 });
  return userId;
}

async function actorScope(userId, env) {
  const row = await env.ACTMASTER_DB.prepare(`SELECT network_id,referrer_id,role FROM users WHERE line_id=? OR row_id=? LIMIT 1`).bind(userId,userId).first();
  if (!row) return { userId, networkId: 'admin', role: 'user' };
  const role = text(row.role).toLowerCase();
  const networkId = role === 'admin' ? 'admin' : role === 'store' || role === 'tenant' ? userId : text(row.network_id || row.referrer_id) || 'admin';
  return { userId, networkId, role };
}

async function authenticatedActor(request, payload, env) {
  const userId = await lineUserId(request, payload || {}, env);
  if (!userId) return null;
  return actorScope(userId, env);
}

function quotaNumber(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

function quotaSettingsKey(networkId) {
  return `CARD_QUOTA_SETTINGS_V1:${text(networkId) || 'admin'}`;
}

function normalizeQuotaSettings(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const normalize = value => {
    if (value === undefined || value === null || value === '') return '';
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? String(Math.floor(n)) : '';
  };
  return {
    cardQuotaFreeDailyLimit: normalize(raw.cardQuotaFreeDailyLimit),
    cardQuotaFreeTotalLimit: normalize(raw.cardQuotaFreeTotalLimit),
    cardQuotaPaidDailyLimit: normalize(raw.cardQuotaPaidDailyLimit),
    cardQuotaPaidTotalLimit: normalize(raw.cardQuotaPaidTotalLimit)
  };
}

async function readQuotaSettingsKv(env, networkId) {
  if (!env.ACTMASTER_KV) return {};
  const raw = await env.ACTMASTER_KV.get(quotaSettingsKey(networkId)).catch(() => '');
  if (!raw) return {};
  try { return normalizeQuotaSettings(JSON.parse(raw)); } catch { return {}; }
}

async function writeQuotaSettingsKv(env, networkId, payload) {
  const normalized = normalizeQuotaSettings(payload);
  if (env.ACTMASTER_KV) {
    await env.ACTMASTER_KV.put(quotaSettingsKey(networkId), JSON.stringify(normalized));
  }
  return normalized;
}

function isContactCardCreate(payload, actor) {
  const source = text(payload?.sourceType || payload?.source_type || payload?.['名片來源']).toLowerCase();
  if (['self_profile', 'self_upload', 'line_generated', 'video_profile'].includes(source)) return false;
  const ownerId = text(payload?.ownerUserId || payload?.owner_user_id || payload?.lineId || payload?.line_id || payload?.['LINE ID']);
  const explicitUserId = text(payload?.userId);
  if (ownerId && ownerId === actor?.userId) return false;
  if (explicitUserId && explicitUserId === actor?.userId) return false;
  return true;
}

async function readLegacyStoreSettings(request, payload, env, ctx, actor) {
  const networkId = actor?.networkId || payload?.networkId || 'admin';
  const storePayload = {
    networkId,
    userId: actor?.userId || payload?.userId || '',
    lineAccessToken: payload?.lineAccessToken || ''
  };
  const synthetic = new Request(request.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'getStoreSettings', payload: storePayload })
  });
  const response = await legacyWorker.fetch(synthetic, env, ctx);
  let legacy = {};
  if (response?.ok) {
    const body = await response.json().catch(() => ({}));
    legacy = body?.data && typeof body.data === 'object' ? body.data : (body && typeof body === 'object' ? body : {});
  }
  const quota = await readQuotaSettingsKv(env, networkId);
  return { ...legacy, ...quota };
}

async function cardContactSchema(env) {
  const info = await env.ACTMASTER_DB.prepare('PRAGMA table_info(card_contacts)').all();
  const rows = Array.isArray(info?.results) ? info.results : [];
  const names = new Set(rows.map(row => text(row.name)).filter(Boolean));
  const pick = candidates => candidates.find(name => names.has(name)) || '';
  return {
    scanner: pick(['scanner_user_id', 'scanner_uid', 'scanned_by', 'scanner_id']),
    creator: pick(['creator_id', 'created_by', 'creator_user_id']),
    created: pick(['created_at', 'createdAt', 'create_time', 'created_time']),
    source: pick(['source_type', 'sourceType', 'source'])
  };
}

function quoteColumn(name) {
  if (!/^[A-Za-z0-9_]+$/.test(name || '')) throw new Error('INVALID_CARD_COLUMN');
  return `"${name}"`;
}

function sqliteUtcText(ms) {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

async function getTodaySystemCardCollectionCount(env) {
  const schema = await cardContactSchema(env);
  if (!schema.created) return 0;
  const taipeiNow = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const day = taipeiNow.toISOString().slice(0, 10);
  const startMs = Date.parse(`${day}T00:00:00+08:00`);
  const endMs = startMs + 24 * 60 * 60 * 1000;
  const created = quoteColumn(schema.created);
  let sourceFilter = '';
  if (schema.source) {
    sourceFilter = ` AND COALESCE(${quoteColumn(schema.source)}, '') NOT IN ('self_profile','self_upload','line_generated','video_profile','referral_placeholder')`;
  }
  const row = await env.ACTMASTER_DB.prepare(
    `SELECT COUNT(*) AS count FROM card_contacts WHERE datetime(${created}) >= datetime(?) AND datetime(${created}) < datetime(?)${sourceFilter}`
  ).bind(sqliteUtcText(startMs), sqliteUtcText(endMs)).first();
  return Number(row?.count || 0);
}

async function getCardQuotaUsage(env, actor) {
  const schema = await cardContactSchema(env);
  const ownerColumns = [schema.scanner, schema.creator].filter(Boolean);
  if (!ownerColumns.length) return { totalUsed: 0, dailyUsed: 0, evaluable: false, reason: 'OWNER_COLUMN_MISSING' };

  const identityWhere = ownerColumns.map(column => `${quoteColumn(column)}=?`).join(' OR ');
  const binds = ownerColumns.map(() => actor.userId);
  let extraWhere = '';
  if (schema.source) {
    extraWhere = ` AND COALESCE(${quoteColumn(schema.source)}, '') NOT IN ('self_profile','self_upload','line_generated','video_profile','referral_placeholder')`;
  }

  const totalRow = await env.ACTMASTER_DB.prepare(
    `SELECT COUNT(*) AS count FROM card_contacts WHERE (${identityWhere})${extraWhere}`
  ).bind(...binds).first();
  const totalUsed = Number(totalRow?.count || 0);

  let dailyUsed = null;
  if (schema.created) {
    const tzStart = new Date(Date.now() + 8 * 60 * 60 * 1000);
    const day = tzStart.toISOString().slice(0, 10);
    const startUtc = new Date(`${day}T00:00:00+08:00`).toISOString();
    const endUtc = new Date(new Date(`${day}T00:00:00+08:00`).getTime() + 24 * 60 * 60 * 1000).toISOString();
    const dailyRow = await env.ACTMASTER_DB.prepare(
      `SELECT COUNT(*) AS count FROM card_contacts WHERE (${identityWhere})${extraWhere} AND ${quoteColumn(schema.created)}>=? AND ${quoteColumn(schema.created)}<?`
    ).bind(...binds, startUtc, endUtc).first();
    dailyUsed = Number(dailyRow?.count || 0);
  }
  return { totalUsed, dailyUsed, evaluable: true, schema };
}

async function evaluateCardQuota(request, payload, env, ctx, actor) {
  const role = text(actor?.role).toLowerCase();
  if (['admin', 'tenant', 'store'].includes(role)) return { allowed: true, unlimited: true };
  const settings = await readLegacyStoreSettings(request, payload, env, ctx, actor);
  const dailyLimit = quotaNumber(settings.cardQuotaFreeDailyLimit);
  const totalLimit = quotaNumber(settings.cardQuotaFreeTotalLimit);
  if (dailyLimit === null && totalLimit === null) return { allowed: true, dailyLimit, totalLimit };

  const usage = await getCardQuotaUsage(env, actor);
  if (!usage.evaluable) {
    console.warn('card quota could not be evaluated', usage.reason || 'UNKNOWN');
    return { allowed: true, dailyLimit, totalLimit, quotaWarning: usage.reason || 'NOT_EVALUABLE' };
  }
  if (totalLimit !== null && usage.totalUsed >= totalLimit) {
    return { allowed: false, code: 'CARD_TOTAL_LIMIT_REACHED', error: '免費名片收藏總額度已使用完畢。', dailyLimit, totalLimit, ...usage };
  }
  if (dailyLimit !== null && usage.dailyUsed !== null && usage.dailyUsed >= dailyLimit) {
    return { allowed: false, code: 'CARD_DAILY_LIMIT_REACHED', error: '今日免費名片收藏額度已使用完畢，明日即可繼續使用。', dailyLimit, totalLimit, ...usage };
  }
  return { allowed: true, dailyLimit, totalLimit, ...usage };
}

async function handleTagAction(request, env, action, payload) {
  const userId = await lineUserId(request, payload, env);
  if (!userId) return json({ success: false, error: 'Access Denied: Missing or invalid LINE Token' }, 403);
  const actor = await actorScope(userId, env);
  payload.authenticatedUserId = actor.userId;
  payload.authenticatedNetworkId = actor.networkId;
  payload.authenticatedRole = actor.role;
  const approverIds = text(env.CUSTOMER_TAG_APPROVER_IDS).split(',').map(text).filter(Boolean);
  payload.customerTagApprovalAuthorized = approverIds.includes(actor.userId);
  try {
    const result = await CustomerTagAnalysisModule[TAG_ACTIONS.get(action)](payload, env);
    return json(result, result?.success === false ? 400 : 200);
  } catch (error) {
    const code = text(error?.message) || 'CUSTOMER_TAG_ACTION_FAILED';
    const denied = code === 'TONY_APPROVAL_REQUIRED' || code === 'AUTHENTICATED_USER_REQUIRED';
    return json({ success: false, error: code }, denied ? 403 : 500);
  }
}

async function handleExchangeCouponAction(request, env, payload) {
  const actor = await authenticatedActor(request, payload, env);
  if (!actor) return json({ success: false, error: 'Access Denied: Missing or invalid LINE Token' }, 403);
  try {
    const result = await ExchangeZoneCouponModule.redeem(payload || {}, env, actor);
    return json(result, 200);
  } catch (error) {
    console.error('exchange zone coupon redeem failed', text(error?.message) || 'UNKNOWN');
    return json({ success: false, error: '優惠券核銷失敗，請稍後再試' }, 500);
  }
}

async function handleMatchInterestAction(request, env, action, payload) {
  const actor = await authenticatedActor(request, payload || {}, env);
  if (!actor) return json({ success: false, error: 'Access Denied: Missing or invalid LINE Token' }, 403);
  try {
    let result = null;
    if (action === 'toggleAiMatchInterest') result = await MatchInterestModule.toggle(payload || {}, env, actor);
    if (action === 'getAiMatchInterestStates') result = await MatchInterestModule.states(payload || {}, env, actor);
    if (action === 'getAiMatchInterestSummary') result = await MatchInterestModule.summary(payload || {}, env, actor);
    if (!result) return json({ success: false, error: 'Unsupported AI match interest action' }, 400);
    return json(result, result.success === false ? 400 : 200);
  } catch (error) {
    console.error('AI match interest action failed', action, text(error?.message) || 'UNKNOWN');
    return json({ success: false, error: 'AI 關注服務暫時無法使用' }, 500);
  }
}

async function enrichExchangeZoneResponse(request, env, action, payload, response) {
  if (!response?.ok || !['listExchangeZonePosts', 'getExchangeZonePost', 'publishExchangeZonePost', 'updateExchangeZonePost'].includes(action)) {
    return response;
  }
  const result = await response.clone().json().catch(() => null);
  if (!result || typeof result !== 'object' || result.success === false) return response;
  const actor = await authenticatedActor(request, payload || {}, env);
  if (!actor) return response;

  try {
    if (action === 'listExchangeZonePosts' && Array.isArray(result.posts)) {
      const posts = await ExchangeZoneCouponModule.hydrateList(result.posts, env, actor);
      return json({ ...result, posts }, response.status);
    }
    if (action === 'getExchangeZonePost' && result.post) {
      const post = await ExchangeZoneCouponModule.hydratePost(result.post, env, actor);
      return json({ ...result, post }, response.status);
    }
    if ((action === 'publishExchangeZonePost' || action === 'updateExchangeZonePost') && payload?.coupon !== undefined) {
      const postHandle = text(result.postHandle || result?.data?.postHandle || payload?.postHandle);
      if (!postHandle) return response;
      const sync = await ExchangeZoneCouponModule.sync(postHandle, payload.coupon, env, actor);
      if (sync?.success === false) {
        return json({
          ...result,
          couponWarning: sync.error || '優惠券設定未完成',
          couponSyncCode: sync.code || 'EXCHANGE_COUPON_SYNC_FAILED',
          coupon: sync.coupon || null
        }, response.status);
      }
      return json({
        ...result,
        couponAvailable: sync.couponAvailable === true,
        coupon: sync.coupon || null
      }, response.status);
    }
  } catch (error) {
    console.error('exchange zone coupon response enrichment failed', action, text(error?.message) || 'UNKNOWN');
    return json({ ...result, couponWarning: '優惠券資料暫時無法同步，交流貼文本身已正常處理' }, response.status);
  }
  return response;
}

async function enrichStoreSettingsResponse(env, action, payload, response) {
  if (!response?.ok || !['getStoreSettings', 'saveStoreSettings'].includes(action)) return response;
  const networkId = text(payload?.networkId) || 'admin';
  if (action === 'saveStoreSettings') {
    await writeQuotaSettingsKv(env, networkId, payload);
  }
  const quota = await readQuotaSettingsKv(env, networkId);
  const body = await response.clone().json().catch(() => null);
  if (!body || typeof body !== 'object') return response;
  if (body.data && typeof body.data === 'object') {
    return json({ ...body, data: { ...body.data, ...quota } }, response.status);
  }
  return json({ ...body, ...quota }, response.status);
}

async function enrichSystemTickerResponse(env, action, response) {
  if (!response?.ok || action !== 'getSystemTicker') return response;
  const body = await response.clone().json().catch(() => null);
  if (!body || typeof body !== 'object') return response;
  try {
    const todayCardCollectionCount = await getTodaySystemCardCollectionCount(env);
    const base = body.data && typeof body.data === 'object' ? body.data : body;
    const configuredText = text(base.text);
    const liveText = `📇 今日全系統新增收藏名片 ${todayCardCollectionCount} 張`;
    const messages = [configuredText, liveText].filter(Boolean);
    const enriched = { ...base, enabled: messages.length > 0, todayCardCollectionCount, messages };
    if (body.data && typeof body.data === 'object') return json({ ...body, data: enriched }, response.status);
    return json({ ...body, ...enriched }, response.status);
  } catch (error) {
    console.error('system ticker live count failed', text(error?.message) || 'UNKNOWN');
    return response;
  }
}

function akaffitCardImagePreflight() {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Card-File-Size, X-Card-Side, X-Card-Purpose',
      'Access-Control-Max-Age': '86400'
    }
  });
}

async function handleAkaffitCardImageRoute(request, env) {
  const url = new URL(request.url);
  if (request.method === 'OPTIONS') return akaffitCardImagePreflight();
  const actor = await authenticatedActor(request, {}, env);
  if (!actor) return json({ success: false, error: 'Access Denied: Missing or invalid LINE Token' }, 403);
  try {
    if (request.method === 'POST' && url.pathname === '/v1/card-images') {
      const job = await createCardImageJob(env.ACTMASTER_DB, env.IMG_BUCKET, actor.userId, request);
      return json({ success: true, job }, 201);
    }
    const resultMatch = url.pathname.match(/^\/v1\/card-images\/([^/]+)\/result$/);
    if (request.method === 'POST' && resultMatch) {
      const form = await request.formData();
      const job = await saveCardImageResult(env.ACTMASTER_DB, env.IMG_BUCKET, actor.userId, decodeURIComponent(resultMatch[1]), form);
      return json({ success: true, job }, 200);
    }
  } catch (error) {
    console.error('A-kaffit card image route failed', text(error?.message) || 'UNKNOWN');
    return json({ success: false, error: text(error?.message) || '名片影像處理失敗' }, 400);
  }
  return null;
}

async function handleCollectionCardImage(request, env, url) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization'
    } });
  }
  if (request.method !== 'GET') return json({ success: false }, 405);
  try {
    const userId = await lineUserId(request, {}, env, { useCache: false });
    if (!userId) return json({ success: false, error: '請先使用 LINE 登入' }, 403);
    const rowId = text(url.searchParams.get('rowId'));
    const side = url.searchParams.get('side');
    if (!rowId || rowId.length > 160 || !['front', 'back'].includes(side)) return json({ success: false }, 400);
    const card = await findOwnedCollectionImageCard(env.ACTMASTER_DB, rowId, userId);
    const image = await readCollectionCardImage(env, card, side, env.R2_PUBLIC_URL || env.R2_WORKER_URL);
    return image || json({ success: false, error: '找不到可編輯的名片圖片' }, 404);
  } catch {
    return json({ success: false, error: '讀取名片圖片失敗' }, 500);
  }
}

function brandedVenueQr(request, env, url) {
  if (url.hostname !== BRAND_STORE_HOST || !url.pathname.startsWith('/q/')) return null;
  const headers = {'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'};
  if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405,headers:{...headers,Allow:'GET, HEAD'}});
  const code = url.pathname.slice(3);
  if (!isStoreVenueQrCode(code)) return new Response(null,{status:404,headers});
  const liffId = String(env.POINT_LIFF_ID || env.LIFF_ID || '1660923784-vViMTZ1y').trim();
  if (!/^\d+-[A-Za-z0-9]+$/.test(liffId)) return new Response(null,{status:503,headers});
  const target = new URL(`https://liff.line.me/${liffId}`);
  target.searchParams.set('venueQr',code.toLowerCase());
  return new Response(null,{status:302,headers:{...headers,Location:target.href}});
}

async function storeVenueQrApi(request, env) {
  const headers = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
    'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, Authorization',
    'Access-Control-Allow-Methods':'POST, OPTIONS'};
  const reply = (body,status=200) => new Response(JSON.stringify(body),{status,headers});
  if (request.method === 'OPTIONS') return new Response(null,{status:204,headers});
  if (request.method !== 'POST') return reply({success:false,error:'請使用店家收銀頁面開啟'},405);
  if (!/^Bearer \S{1,4096}$/.test(request.headers.get('Authorization') || '')) {
    return reply({success:false,code:'auth_required',error:'請先使用 LINE 登入'},401);
  }
  try {
    const body = await readJson(request,4096);
    const userId = await lineUserId(request,{},env,{useCache:false});
    if (!/^U[0-9a-f]{20,64}$/i.test(userId)) return reply({success:false,code:'auth_required',error:'請重新使用 LINE 登入'},401);
    return reply(await handleStoreVenueQr({...body,authenticatedUserId:userId,authenticatedNetworkId:''},env,storeVenueQrPointCallbacks(env)));
  } catch (error) {
    if (error instanceof ShopError) return reply({success:false,code:'invalid_request',error:'操作資料不正確'},error.status);
    console.error('Store venue QR request failed');
    return reply({success:false,error:'到店收銀暫時無法連線，請稍後重試',code:'temporarily_unavailable'},503);
  }
}

export default {
  async fetch(request, env, ctx) {
    const requestUrl = new URL(request.url);
    if (requestUrl.pathname === '/v1/exchange-zone/media') {
      return handleExchangeMediaUpload(request, env, async () => {
        const userId = await lineUserId(request, {}, env, { useCache: false });
        if (!userId) return null;
        const actor = await actorScope(userId, env);
        if (!ExchangeZoneModule.accessFor(actor, env).canPublish) return { error: '目前無法刊登交流內容' };
        const denied = await exchangeInteractionError(env.ACTMASTER_DB, userId);
        return denied || actor;
      });
    }
    if (requestUrl.pathname === CARD_VIDEO_UPLOAD_PATH || requestUrl.pathname === CARD_VIDEO_PREVIEW_PATH) {
      return handleCardVideoRequest(request, env, requestUrl.pathname, () => lineUserId(request, {}, env, { useCache: false }));
    }
    if (requestUrl.pathname === '/v1/collection-card-image') {
      return handleCollectionCardImage(request, env, requestUrl);
    }
    const venueQrRedirect = brandedVenueQr(request,env,requestUrl);
    if (venueQrRedirect) return venueQrRedirect;
    const shortInviteResponse = await handleBrandedInviteLink(request, env, userId => verifiedFriendReferralNetwork(env, userId));
    if (shortInviteResponse) return shortInviteResponse;
    const brandedShopResponse = await handleBrandedStorePage(request, env);
    if (brandedShopResponse) return brandedShopResponse;
    if (requestUrl.pathname === '/v1/store-venue-qr') return storeVenueQrApi(request,env);
    if (new URL(request.url).pathname === '/v1/friend-referral/issue') {
      if (request.method === 'OPTIONS') return akaffitCardImagePreflight();
      if (request.method !== 'POST') return json({ success: false }, 405);
      if (Number(request.headers.get('Content-Length') || 0) > 4096) return json({ success: false }, 413);
      const payload = await request.json().catch(() => null);
      if (!payload || typeof payload.token !== 'string' || !payload.token || payload.token.length > 2048) return json({ success: false }, 400);
      try {
        const result = await issueFriendReferralForToken(env.ACTMASTER_DB, { token: payload.token, secret: env.LINE_CHANNEL_SECRET }, {
          resolveNetwork: userId => verifiedFriendReferralNetwork(env, userId)
        });
        if (!result?.ticket) return json({ success: false }, 403);
        if (payload.short === true) {
          const shortUrl = await saveShortFriendInvite(env.ACTMASTER_DB, result);
          return json({ success: true, url: shortUrl });
        }
        const url = new URL('/v1/friend-referral/visit', request.url);
        url.searchParams.set('ticket', result.ticket);
        return json({ success: true, url: url.toString() });
      } catch (_) {
        console.error('friend referral invite issue failed');
        return json({ success: false }, 503);
      }
    }
    if (new URL(request.url).pathname === '/v1/friend-referral/visit') {
      if (request.method !== 'GET') return json({ success: false }, 405);
      const ticket = new URL(request.url).searchParams.get('ticket') || '';
      if (!ticket || ticket.length > 4096) return json({ success: false }, 400);
      try {
        const result = await visitFriendReferral({ ticket, secret: env.LINE_CHANNEL_SECRET });
        if (!result?.entryUrl || !result?.challenge) return new Response('邀請連結無效或已過期，請向分享者取得新的連結。', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
        return new Response(null, { status: 302, headers: { Location: result.entryUrl, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
      } catch (_) {
        return new Response('邀請連結無效或已過期，請向分享者取得新的連結。', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
      }
    }
    if (new URL(request.url).pathname === '/v1/friend-referral/reserve') {
      if (request.method === 'OPTIONS') return akaffitCardImagePreflight();
      if (request.method !== 'POST') return json({ success: false }, 405);
      if (Number(request.headers.get('Content-Length') || 0) > 8192) return json({ success: false }, 413);
      const payload = await request.json().catch(() => null);
      if (!payload || typeof payload.token !== 'string' || typeof payload.challenge !== 'string' ||
          payload.token.length > 2048 || payload.challenge.length > 4096) return json({ success: false }, 400);
      try {
        const result = await reserveFriendReferral(env.ACTMASTER_DB, { token: payload.token, challenge: payload.challenge, secret: env.LINE_CHANNEL_SECRET });
        return json({ success: true, ...result });
      } catch (_) {
        console.error('friend referral reservation unavailable');
        return json({ success: false }, 503);
      }
    }
    const islandVideoResponse = await handleIslandVideoCard(request, env);
    if (islandVideoResponse) return islandVideoResponse;
    const islandEntryResponse = await handleIslandEntry(request, env);
    if (islandEntryResponse) return islandEntryResponse;
    const adminOverviewStatsResponse = await handleAdminOverviewStats(request, env, storeInviteProfileView);
    if (adminOverviewStatsResponse) return adminOverviewStatsResponse;
    const partnerContractResponse = await handlePartnerContracts(request, env, storeInviteProfileView);
    if (partnerContractResponse) return partnerContractResponse;
    const applicationResponse = await handleRewardApplications(request, env, storeInviteProfileView);
    if (applicationResponse) return applicationResponse;
    const rewardUnitResponse = await handleRewardUnits(request, env, storeInviteProfileView);
    if (rewardUnitResponse) return rewardUnitResponse;
    const memberEventResponse = await handleMemberEvents(request, env);
    if (memberEventResponse) return memberEventResponse;
    const checkinDashboardResponse = await handleCheckinChatDashboard(request, env, storeInviteProfileView);
    if (checkinDashboardResponse) return checkinDashboardResponse;
    const checkinMallResponse = await handleCheckinMall(request, env, storeInviteProfileView);
    if (checkinMallResponse) return checkinMallResponse;
    const aiAdvanceResponse = await handleAiAdvance(request, env, ctx);
    if (aiAdvanceResponse) return aiAdvanceResponse;
    const activityLinkResponse = await handleActivityShortLink(request, env);
    if (activityLinkResponse) return activityLinkResponse;
    const memberChatResponse = await handleMemberChat(request, env);
    if (memberChatResponse) return memberChatResponse;
    const allianceQuestResponse = await handleAllianceQuest(request, env);
    if (allianceQuestResponse) return allianceQuestResponse;
    const memberProfileRegion = await handleMemberProfileRegion(request,env);
    if (memberProfileRegion) return memberProfileRegion;
    const onboardingResponse = await handlePartnerOnboarding(request, env, storeInviteProfileView);
    if (onboardingResponse) return onboardingResponse;
    const journalResponse = await handleStoreConsumptionJournal(request, env);
    if (journalResponse) return journalResponse;
    const performanceDateResponse = await handleBonusPerformanceDate(request, env, storeInviteProfileView);
    if (performanceDateResponse) return performanceDateResponse;
    const bonusSequenceResponse = await handleBonusOrderSequence(request, env, storeInviteProfileView);
    if (bonusSequenceResponse) return bonusSequenceResponse;
    const bonusReleaseControlResponse = await handleBonusReleaseControl(request, env, storeInviteProfileView);
    if (bonusReleaseControlResponse) return bonusReleaseControlResponse;
    const bonusSequenceConfirmResponse = await handleBonusOrderSequenceConfirm(request, env, storeInviteProfileView);
    if (bonusSequenceConfirmResponse) return bonusSequenceConfirmResponse;
    const financeReportResponse = await handleAdminFinanceReport(request, env, storeInviteProfileView);
    if (financeReportResponse) return financeReportResponse;
    if (new URL(request.url).pathname === '/v1/red-envelope') {
      return handleEnvelopes(request, env, storeInviteProfileView, envelopeWallet);
    }
    const homePicks = await handleHomeShopPicks(request, env, storeInviteProfileView);
    if (homePicks) return homePicks;
    if (requestUrl.pathname.startsWith('/api/muse/') ||
        /^\/\.well-known\/oauth-(?:authorization-server|protected-resource(?:\/api\/muse\/mcp(?:\/pp_[0-9a-f]{32})?)?)$/.test(requestUrl.pathname)) {
      return handleMuse(request, env, storeInviteProfileView);
    }
    const adminCatalogResponse = await handleStoreAdminCatalog(request, env, storeInviteProfileView);
    if (adminCatalogResponse) return adminCatalogResponse;
    const adminProductResponse = await handleStoreAdminProducts(request, env, storeInviteProfileView);
    if (adminProductResponse) return adminProductResponse;
    const adminPinResponse = await handleStoreAdminPins(request, env, storeInviteProfileView);
    if (adminPinResponse) return adminPinResponse;
    const adminStoreResponse = await handleStoreAdmin(request, env, storeInviteProfileView);
    if (adminStoreResponse) return adminStoreResponse;
    const inviteResponse = await handleStoreInviteBinding(request, env, storeInviteProfileView);
    if (inviteResponse) return inviteResponse;
    const commerceResponse = await handleStoreCommerce(request, env, fetch, storeCommercePointService);
    if (commerceResponse) return commerceResponse;
    const shopResponse = await handleStoreShop(request, env);
    if (shopResponse) return shopResponse;
    const pathname = new URL(request.url).pathname;
    if (pathname === '/v1/card-images' || /^\/v1\/card-images\/[^/]+\/result$/.test(pathname)) {
      const cardImageResponse = await handleAkaffitCardImageRoute(request, env);
      if (cardImageResponse) return cardImageResponse;
    }
    let postBody = null;
    if (request.method === 'POST') {
      const copy = request.clone();
      postBody = await copy.json().catch(() => null);
      const action = text(postBody?.action);
      const payload = postBody?.payload || {};
      if (action === 'getSystemTickerLiveStats') {
        try {
          const todayCardCollectionCount = await getTodaySystemCardCollectionCount(env);
          return json({
            success: true,
            data: {
              todayCardCollectionCount,
              message: `📇 今日全系統新增收藏名片 ${todayCardCollectionCount} 張`
            }
          }, 200);
        } catch (error) {
          console.error('ticker live stats failed', text(error?.message) || 'UNKNOWN');
          return json({ success: false, error: '即時名片統計讀取失敗' }, 500);
        }
      }
      if (action === 'recognizeCardWithGPT4o') {
        const actor = await authenticatedActor(request, payload, env);
        if (!actor) return json({ success: false, error: 'Access Denied: Missing or invalid LINE Token' }, 403);
        try {
          const result = await recognizeAkaffitBusinessCard(payload, env);
          return json({ success: true, ...result, data: result }, 200);
        } catch (error) {
          console.error('A-kaffit recognize failed', text(error?.message) || 'UNKNOWN');
          return json({ success: false, error: text(error?.message) || '名片辨識失敗' }, 500);
        }
      }
      if (TAG_ACTIONS.has(action)) return await handleTagAction(request, env, action, payload);
      if (action === 'redeemExchangeZoneCoupon') return await handleExchangeCouponAction(request, env, payload);
      if (MATCH_INTEREST_ACTIONS.has(action)) return await handleMatchInterestAction(request, env, action, payload);

      if (action === 'getCardUploadQuotaStatus') {
        const actor = await authenticatedActor(request, payload, env);
        if (!actor) return json({ success: false, error: 'Access Denied: Missing or invalid LINE Token' }, 403);
        try {
          const status = await evaluateCardQuota(request, payload, env, ctx, actor);
          return json({ success: true, data: status }, 200);
        } catch (error) {
          console.error('card quota status failed', text(error?.message) || 'UNKNOWN');
          return json({ success: false, error: '名片額度讀取失敗' }, 500);
        }
      }

      if (action === 'saveCard') {
        const actor = await authenticatedActor(request, payload, env);
        if (actor && isContactCardCreate(payload, actor)) {
          try {
            const quota = await evaluateCardQuota(request, payload, env, ctx, actor);
            if (!quota.allowed) return json({ success: false, error: quota.error, code: quota.code, quota }, 200);
          } catch (error) {
            console.error('card quota guard failed open', text(error?.message) || 'UNKNOWN');
          }
        }
      }
    }

    let response = await legacyWorker.fetch(request, env, ctx);
    if (request.method === 'POST') {
      const action = text(postBody?.action);
      const payload = postBody?.payload || {};
      response = await enrichStoreSettingsResponse(env, action, payload, response);
      response = await enrichSystemTickerResponse(env, action, response);
      response = await enrichExchangeZoneResponse(request, env, action, payload, response);

    }
    return response;
  },

  async scheduled(controller, env, ctx) {
    if (controller?.cron === '* * * * *') {
      if (env.ACTMASTER_DB && ctx?.waitUntil) {
        ctx.waitUntil(sweepMuse(env.ACTMASTER_DB).catch(() => console.error('muse_lease_sweep_failed')));
        ctx.waitUntil(deliverMuseOwnerDigest(env).catch(() => console.error('muse_digest_failed')));
      }
      const orderNotices = deliverStoreOrderLineNotices(env).catch(() => console.error('store_order_line_notice_cron_failed'));
      if (ctx?.waitUntil) ctx.waitUntil(orderNotices);
      else await orderNotices;
      const saleMail = deliverStoreOrderSaleEmail(env).catch(() => console.error('store_order_sale_email_cron_failed'));
      if (ctx?.waitUntil) ctx.waitUntil(saleMail);
      else await saleMail;
      const referralInbox = reconcileFriendReferralInbox(env.ACTMASTER_DB).catch(() => console.error('friend_referral_reconciliation_failed'));
      if (ctx?.waitUntil) ctx.waitUntil(referralInbox);
      else await referralInbox;
      const credits = deliverRegistrationShoppingCredits(env).catch(() => console.error('member_shopping_credit_delivery_failed'));
      if (ctx?.waitUntil) ctx.waitUntil(credits);
      else await credits;
      const advance = processAiAdvanceReminders(env).catch(() => console.error('ai_advance_reminder_cron_failed'));
      if (ctx?.waitUntil) ctx.waitUntil(advance);
      else await advance;
      const matching = processMemberDirectoryMatches(env, scoreMemberDirectoryBatch).catch(() => console.error('member_directory_match_cron_failed'));
      if (ctx?.waitUntil) ctx.waitUntil(matching);
      else await matching;
      const run = processMemberChatNotifications(env).catch(() => console.error('member_chat_notification_cron_failed'));
      if (ctx?.waitUntil) ctx.waitUntil(run);
      else await run;
      const applications = processApplicationAdminNotifications(env, { profileMapper: storeInviteProfileView, hardAdminIds: getContractAdminNotificationIds(), hardAdminNames: getContractAdminNotificationNames(), additionalRecipientIds: ['Ue9a59cf9b2969ec78b6bfdc2a4cfca08'] })
        .catch(() => console.error('application_admin_notification_cron_failed'));
      if (ctx?.waitUntil) ctx.waitUntil(applications);
      else await applications;
      const applicationMail = deliverFullApplicationMail(env).catch(() => console.error('full_application_mail_cron_failed'));
      if (ctx?.waitUntil) ctx.waitUntil(applicationMail);
      else await applicationMail;
      return;
    }
    if (controller?.cron === '*/15 18-20 * * *') {
      const now = new Date();
      const cardPipeline = CardFateTagAnalysisModule.processOffPeak(env, now)
        .then(() => CardUploaderMatchModule.process(env, runAutomatedUploaderMatch));
      const run = Promise.allSettled([
        CustomerTagAnalysisModule.processOffPeak(env, now),
        cardPipeline
      ]).then(results => results.forEach((result, index) => {
        if (result.status === 'rejected') console.error(index === 0 ? 'customer tag analysis cron failed' : 'card analysis pipeline cron failed', text(result.reason?.message) || 'UNKNOWN');
      }));
      if (ctx?.waitUntil) ctx.waitUntil(run);
      else await run;
      return;
    }
    return await legacyWorker.scheduled(controller, env, ctx);
  }
};
