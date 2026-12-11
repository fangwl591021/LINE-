// 唯讀：把 LINE OA thread 的 userId 對上 users 與 card_contacts，不寫入任何資料。
// 正式名片判定：source_type <> 'referral_placeholder'。
// 已知差異：private_import（掃入的他人名片）在這個定義下也會算有正式名片；
// 若日後只要「本人名片」，改為 source_type IN ('self_profile', 'video_profile')。
const BATCH_SIZE = 50; // 分批，避免一次繫結過多參數

function uniqueIds(rows) {
  return [...new Set(rows.map((row) => String(row.user_id || '')).filter(Boolean))];
}

function placeholders(count) {
  return Array.from({ length: count }, () => '?').join(',');
}

export async function enrichLineOaCrmIdentity(queryAll, rows) {
  const ids = uniqueIds(rows);
  const identity = new Map(ids.map((id) => [id, { pointLineId: '', identitySource: '', hasFormalCard: false }]));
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
    const cards = await queryAll(
      `SELECT line_id FROM card_contacts WHERE line_id IN (${marks}) AND source_type <> 'referral_placeholder'`,
      batch,
    );
    for (const card of cards || []) {
      const item = identity.get(String(card.line_id || ''));
      if (item) item.hasFormalCard = true;
    }
  }
  return identity;
}
