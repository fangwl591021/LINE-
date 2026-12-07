export const BRAND_STORE_HOST = 'shop.smartmenu.tw';
const SHOP_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SHOP_CODE = /^[A-Za-z0-9_-]{21}[AQgw]$/;

export function isPublicLinkCode(code) {
  return typeof code === 'string' && SHOP_CODE.test(code);
}

export function isStoreId(id) {
  return typeof id === 'string' && SHOP_ID.test(id);
}

export function decodeStoreCode(code) {
  if (!isPublicLinkCode(code)) return '';
  const bytes = atob(code.replace(/-/g, '+').replace(/_/g, '/') + '==');
  const hex = Array.from(bytes, byte => byte.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

export function encodeStoreCode(id) {
  if (!isStoreId(id)) return '';
  const bytes = id.replace(/-/g, '').match(/../g).map(byte => parseInt(byte,16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}

export function brandedStoreUrl(shopId) {
  const code = encodeStoreCode(shopId);
  return code ? `https://${BRAND_STORE_HOST}/s/${code}` : '';
}

export function brandedStoreInviteUrl(shopId) {
  const code = encodeStoreCode(shopId);
  return code ? `https://${BRAND_STORE_HOST}/t/${code}` : '';
}
