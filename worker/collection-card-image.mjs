const LEGACY_IMAGE_BASE = 'https://pub-1e42b8765b1e4675bfb7be60f0e785ca.r2.dev';
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

function storageKey(url, publicBaseUrl) {
  if (typeof url !== 'string') return '';
  for (const base of [publicBaseUrl, LEGACY_IMAGE_BASE]) {
    if (!base) continue;
    const prefix = base.replace(/\/$/, '') + '/';
    if (!url.startsWith(prefix)) continue;
    const key = url.slice(prefix.length);
    if (/^card_[A-Za-z0-9_-]+\.(?:jpe?g|png|webp|gif)$/i.test(key)) return key;
  }
  return '';
}

export async function readCollectionCardImage(env, card, side, publicBaseUrl) {
  if (!card || !env.IMG_BUCKET || !['front', 'back'].includes(side)) return null;
  let config;
  try { config = JSON.parse(card.custom_config || '{}'); } catch { config = {}; }
  const images = config?.collectionImages;
  const source = side === 'back' ? images?.back :
    images?.front || card.image_url || config?.imgUrlLandscape || config?.imgUrl;
  const key = storageKey(source, publicBaseUrl);
  if (!key) return null;

  const image = await env.IMG_BUCKET.get(key);
  if (!image) return null;
  const contentType = String(image.httpMetadata?.contentType || '').toLowerCase();
  if (!imageTypes.has(contentType) || !image.size || image.size > MAX_IMAGE_BYTES) {
    await image.body?.cancel();
    return null;
  }
  return new Response(image.body, {
    headers: {
      'Content-Type': contentType,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

export async function findOwnedCollectionImageCard(db, rowId, userId) {
  return db.prepare(`
    SELECT image_url, custom_config FROM card_contacts
    WHERE row_id=?
      AND coalesce(archived_at,'')='' AND coalesce(merged_into_row_id,'')=''
      AND coalesce(line_id,'')='' AND coalesce(profile_user_id,'')='' AND coalesce(claimed_by_uid,'')=''
      AND coalesce(source_type,'') IN ('', 'private_import')
      AND (owner_user_id=? OR (coalesce(owner_user_id,'')='' AND creator_id=?))
    LIMIT 1
  `).bind(rowId, userId, userId).first();
}
