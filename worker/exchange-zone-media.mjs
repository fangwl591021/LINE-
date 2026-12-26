const wallMediaTYPES = Object.freeze({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4' });
const wallMediaKEY = /^exchange-media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|gif|mp4)$/;
const wallMediaIMAGE_LIMIT = 8 * 1024 * 1024;
const wallMediaVIDEO_LIMIT = 40 * 1024 * 1024;
const wallMediaCORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Exchange-Media-Size', 'Access-Control-Max-Age': '86400' };

class wallMediaMediaError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
function wallMediaFail(message, status) { throw new wallMediaMediaError(message, status); }
function wallMediaResponse(data, status = 200) { return new Response(JSON.stringify(data), { status, headers: { ...wallMediaCORS, 'Content-Type': 'application/json' } }); }
function wallMediaPublicBase(env) {
  const base = String(env.R2_PUBLIC_URL || env.R2_WORKER_URL || 'https://pub-1e42b8765b1e4675bfb7be60f0e785ca.r2.dev').replace(/\/$/, '');
  let url;
  try { url = new URL(base); } catch { wallMediaFail('媒體儲存服務尚未設定', 503); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) wallMediaFail('媒體儲存服務尚未設定', 503);
  return base;
}
async function wallMediaOwnerProof(uid, key) {
  const bytes = new TextEncoder().encode(JSON.stringify([uid, key]));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
}
function wallMediaReadSize(request, limit) {
  const lengths = ['Content-Length', 'X-Exchange-Media-Size'].map(name => request.headers.get(name)).filter(value => value !== null);
  if (!lengths.length || lengths.some(value => !/^\d+$/.test(value))) wallMediaFail('缺少正確的檔案大小');
  const size = Number(lengths[0]);
  if (!Number.isSafeInteger(size) || size < 12 || lengths.some(value => Number(value) !== size)) wallMediaFail('檔案大小不正確');
  if (size > limit) wallMediaFail('圖片最多 8 MB，MP4 影片最多 40 MB', 413);
  return size;
}
async function wallMediaReadBytes(request, size) {
  const reader = request.body?.getReader();
  if (!reader) wallMediaFail('缺少檔案');
  const bytes = new Uint8Array(size);
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > size) wallMediaFail('檔案實際大小不符', 413);
      bytes.set(value, offset);
      offset += value.length;
    }
  } catch (error) { await reader.cancel().catch(() => {}); throw error; }
  finally { reader.releaseLock(); }
  if (offset !== size) wallMediaFail('檔案實際大小不符');
  return bytes;
}
function wallMediaCheckSignature(bytes, mime) {
  const tag = (offset, length) => String.fromCharCode(...bytes.subarray(offset, offset + length));
  if (mime === 'image/jpeg') return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (mime === 'image/png') return bytes[0] === 137 && tag(1, 3) === 'PNG' && bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10;
  if (mime === 'image/webp') return tag(0, 4) === 'RIFF' && tag(8, 4) === 'WEBP';
  if (mime === 'image/gif') return ['GIF87a', 'GIF89a'].includes(tag(0, 6));
  if (tag(4, 4) !== 'ftyp') return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0, moov = false, mdat = false;
  while (offset + 8 <= bytes.length) {
    let size = view.getUint32(offset), header = 8;
    const type = tag(offset + 4, 4);
    if (size === 1) { if (offset + 16 > bytes.length) return false; size = Number(view.getBigUint64(offset + 8)); header = 16; }
    else if (size === 0) size = bytes.length - offset;
    if (!Number.isSafeInteger(size) || size < header || offset + size > bytes.length) return false;
    if (offset === 0 && (type !== 'ftyp' || size < header + 8)) return false;
    if (type === 'moov' && size > header) moov = true;
    if (type === 'mdat' && size > header) mdat = true;
    offset += size;
  }
  return offset === bytes.length && moov && mdat;
}
function wallMediaTypeOfKey(key) { return key.endsWith('.mp4') ? 'video' : 'image'; }
function wallMediaNormalizedRefs(value) {
  if (!Array.isArray(value) || value.length > 5) wallMediaFail('每則貼文最多 4 張圖片與 1 部影片');
  const refs = value.map(item => {
    const key = String(item?.key || '');
    if (!wallMediaKEY.test(key) || item?.type !== wallMediaTypeOfKey(key)) wallMediaFail('媒體格式不正確');
    return { key, type: item.type };
  });
  if (new Set(refs.map(item => item.key)).size !== refs.length || refs.filter(item => item.type === 'image').length > 4 || refs.filter(item => item.type === 'video').length > 1) wallMediaFail('每則貼文最多 4 張圖片與 1 部影片');
  return refs;
}

export async function verifyExchangeMedia(value, env, uid) {
  if (value === undefined) return undefined;
  const media = wallMediaNormalizedRefs(value);
  if (media.length && !env.IMG_BUCKET) wallMediaFail('媒體儲存服務尚未啟用', 503);
  for (const item of media) {
    const object = await env.IMG_BUCKET.head(item.key);
    const mime = object?.httpMetadata?.contentType;
    if (!object || object.customMetadata?.owner_proof !== await wallMediaOwnerProof(uid, item.key) || object.customMetadata?.media !== 'exchange-wall-v1' || wallMediaTYPES[mime] !== item.key.split('.').at(-1) || object.size > (item.type === 'video' ? wallMediaVIDEO_LIMIT : wallMediaIMAGE_LIMIT)) wallMediaFail('無法確認媒體屬於您的帳號，請重新上傳', 403);
  }
  return media;
}
export function publicExchangeMedia(value, env, own = false) {
  try {
    const refs = wallMediaNormalizedRefs(JSON.parse(value || '[]'));
    return refs.map(item => {
      const url = `${wallMediaPublicBase(env)}/${item.key}`;
      return { type: item.type, url, ...(item.type === 'video' ? { poster: url + '.poster.jpg' } : {}), ...(own ? { key: item.key } : {}) };
    });
  } catch { return []; }
}

export async function handleExchangeMediaUpload(request, env, authorize) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: wallMediaCORS });
  if (request.method !== 'POST') return wallMediaResponse({ success: false, error: '不支援此操作' }, 405);
  try {
    const actor = await authorize();
    if (!actor?.userId) wallMediaFail(actor?.error || '請重新登入後上傳媒體', 403);
    const mime = String(request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    if (!Object.hasOwn(wallMediaTYPES, mime)) wallMediaFail('請上傳 JPG、PNG、WebP、GIF 圖片或 MP4 影片', 415);
    const type = mime === 'video/mp4' ? 'video' : 'image';
    const size = wallMediaReadSize(request, type === 'video' ? wallMediaVIDEO_LIMIT : wallMediaIMAGE_LIMIT);
    const base = wallMediaPublicBase(env);
    if (!env.IMG_BUCKET) wallMediaFail('媒體儲存服務尚未啟用', 503);
    const posterFor = new URL(request.url).searchParams.get('posterFor');
    if (posterFor !== null) {
      if (mime !== 'image/jpeg' || size > 2 * 1024 * 1024) wallMediaFail('縮圖須為 2 MB 內的 JPEG 圖片');
      await verifyExchangeMedia([{ type: 'video', key: posterFor }], env, actor.userId);
      const key = posterFor + '.poster.jpg';
      const bytes = await wallMediaReadBytes(request, size);
      if (!wallMediaCheckSignature(bytes, mime) || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) wallMediaFail('影片縮圖格式不正確');
      // One immutable sidecar per owned MP4. A retry cannot replace an existing poster.
      if (await env.IMG_BUCKET.head(key)) return wallMediaResponse({ success: true, poster: base + '/' + key }, 200);
      const stored = await env.IMG_BUCKET.put(key, bytes, {
        onlyIf: { etagDoesNotMatch: '*' },
        httpMetadata: { contentType: mime, cacheControl: 'public, max-age=31536000, immutable' },
        customMetadata: { media: 'exchange-poster-v1' }
      });
      if (!stored && !(await env.IMG_BUCKET.head(key))) wallMediaFail('縮圖儲存失敗，請重試', 503);
      return wallMediaResponse({ success: true, poster: base + '/' + key }, stored ? 201 : 200);
    }
    const bytes = await wallMediaReadBytes(request, size);
    if (!wallMediaCheckSignature(bytes, mime)) wallMediaFail('檔案內容與指定格式不符', 415);
    const key = `exchange-media/${crypto.randomUUID()}.${wallMediaTYPES[mime]}`;
    const result = await env.IMG_BUCKET.put(key, bytes, { httpMetadata: { contentType: mime, cacheControl: 'public, max-age=31536000, immutable' }, customMetadata: { media: 'exchange-wall-v1', owner_proof: await wallMediaOwnerProof(actor.userId, key) } });
    if (!result) wallMediaFail('媒體儲存尚未成功，請重試', 503);
    return wallMediaResponse({ success: true, media: { key, type, url: `${base}/${key}` } }, 201);
  } catch (error) {
    return wallMediaResponse({ success: false, error: error instanceof wallMediaMediaError ? error.message : '媒體上傳暫時失敗，請重試' }, error instanceof wallMediaMediaError ? error.status : 503);
  }
}
