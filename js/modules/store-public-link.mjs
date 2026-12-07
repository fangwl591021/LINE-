export const BRAND_STORE_HOST = 'shop.smartmenu.tw';
const SHOP_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SHOP_CODE = /^[A-Za-z0-9_-]{21}[AQgw]$/;

export function isStoreId(id) {
  return typeof id === 'string' && SHOP_ID.test(id);
}

export function decodeStoreCode(code) {
  if (typeof code !== 'string' || !SHOP_CODE.test(code)) return '';
  const bytes = atob(code.replace(/-/g, '+').replace(/_/g, '/') + '==');
  const hex = Array.from(bytes, byte => byte.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

export function brandedStoreUrl(shopId) {
  if (!isStoreId(shopId)) return '';
  const bytes = shopId.replace(/-/g, '').match(/../g).map(byte => parseInt(byte,16));
  const code = btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  return `https://${BRAND_STORE_HOST}/s/${code}`;
}
