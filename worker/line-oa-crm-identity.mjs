// 唯讀：把 LINE OA thread 的 userId 對上 users、card_contacts 與商城／交易彙整，不寫入任何資料。
// 正式名片判定：source_type <> 'referral_placeholder'。
// 已知差異：private_import（掃入的他人名片）在這個定義下也會算有正式名片；
// 若日後只要「本人名片」，改為 source_type IN ('self_profile', 'video_profile')。
// 另一已知差異：只用 line_id 對應，不含 identityIdsForUser 的連結舊 line_id；
// 換過 LINE 帳號（有 legacy_line_id 連結）的人，其舊身分的名片與訂單不會合併進來，日後再處理。
const BATCH_SIZE = 50; // 分批，避免一次繫結過多參數

function uniqueIds(rows) {
  return [...new Set(rows.map((row) => String(row.user_id || '')).filter(Boolean))];
}

function placeholders(count) {
  return Array.from({ length: count }, () => '?').join(',');
}

function formalCardOf(row) {
  return {
    rowId: String(row.row_id || ''),
    name: String(row.name || ''),
    mobile: String(row.mobile || ''),
    companyName: String(row.company_name || ''),
    sourceType: String(row.source_type || ''),
    updatedAt: String(row.updated_at || row.created_at || ''),
  };
}

export function emptyCommerceSummary() {
  return {
    storeOrderCount: 0,
    storeTotalCents: 0,
    storePaidCount: 0,
    storeLastOrderAt: '',
    legacyOrderCount: 0,
    legacyNetAmount: 0,
    legacyLastOrderAt: '',
  };
}

export async function enrichLineOaCrmIdentity(queryAll, rows) {
  const ids = uniqueIds(rows);
  const identity = new Map(ids.map((id) => [id, { pointLineId: '', identitySource: '', hasFormalCard: false, formalCard: null }]));
  if (ids.length === 0) return identity;
  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    const batch = ids.slice(i, i + BATCH_SIZE);
    const marks = placeholders(batch.length);
    const users = await queryAll(
      `SELECT line_id, point_line_id, identity_source FROM users WHERE line_id IN (${marks})`,
      batch,
    );
    for (const user of users || []) {
      const item = identity.get(String(user.line_id || ''));
      if (!item) continue;
      item.pointLineId = String(user.point_line_id || '');
      item.identitySource = String(user.identity_source || '');
    }
    // 依更新時間由新到舊排序，每個 line_id 只取第一筆（最新的一張正式名片）；
    // 同一 line_id 只會出現在一個批次，跨批次不會取錯。
    const cards = await queryAll(
      `SELECT row_id, line_id, name, mobile, company_name, source_type, created_at, updated_at FROM card_contacts WHERE line_id IN (${marks}) AND source_type <> 'referral_placeholder' ORDER BY COALESCE(updated_at, created_at) DESC, row_id DESC`,
      batch,
    );
    for (const card of cards || []) {
      const item = identity.get(String(card.line_id || ''));
      if (!item || item.formalCard) continue;
      item.hasFormalCard = true;
      item.formalCard = formalCardOf(card);
    }
  }
  return identity;
}

export async function enrichLineOaCrmCommerce(queryAll, rows) {
  const ids = uniqueIds(rows);
  const commerce = new Map(ids.map((id) => [id, emptyCommerceSummary()]));
  if (ids.length === 0) return commerce;
  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    const batch = ids.slice(i, i + BATCH_SIZE);
    const marks = placeholders(batch.length);
    const storeOrders = await queryAll(
      `SELECT buyer_uid, COUNT(*) AS order_count, COALESCE(SUM(total_cents), 0) AS total_cents, SUM(CASE WHEN payment_status = 'paid' THEN 1 ELSE 0 END) AS paid_count, MAX(created_at) AS last_order_at FROM store_commerce_orders WHERE buyer_uid IN (${marks}) GROUP BY buyer_uid`,
      batch,
    );
    for (const order of storeOrders || []) {
      const item = commerce.get(String(order.buyer_uid || ''));
      if (!item) continue;
      item.storeOrderCount = Number(order.order_count || 0);
      item.storeTotalCents = Number(order.total_cents || 0);
      item.storePaidCount = Number(order.paid_count || 0);
      item.storeLastOrderAt = String(order.last_order_at || '');
    }
    const legacyOrders = await queryAll(
      `SELECT buyer_id, COUNT(*) AS order_count, COALESCE(SUM(net_amount), 0) AS net_amount, MAX(created_at) AS last_order_at FROM orders WHERE buyer_id IN (${marks}) GROUP BY buyer_id`,
      batch,
    );
    for (const order of legacyOrders || []) {
      const item = commerce.get(String(order.buyer_id || ''));
      if (!item) continue;
      item.legacyOrderCount = Number(order.order_count || 0);
      item.legacyNetAmount = Number(order.net_amount || 0);
      item.legacyLastOrderAt = String(order.last_order_at || '');
    }
  }
  return commerce;
}
