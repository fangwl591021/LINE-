import {BRAND_STORE_HOST,decodeStoreCode,encodeStoreCode,isPublicLinkCode} from '../js/modules/store-public-link.mjs';
import {retailRoleSql} from '../js/modules/store-cooperation-plans.mjs';
import {visitFriendReferral} from './friend-referral-credit.mjs';

const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const plain=(status,message,head)=>new Response(head?null:message,{status,headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}});
const redirect=url=>new Response(null,{status:302,headers:{...headers,Location:url}});

// A short code points to the original signed ticket and never replaces its validation.
export async function saveShortFriendInvite(db,{ticket,expiresAt}) {
  const code=encodeStoreCode(crypto.randomUUID());
  const write=await db.prepare('INSERT INTO friend_invite_short_links(code,ticket,expires_at_ms) VALUES(?,?,?)')
    .bind(code,ticket,expiresAt).run();
  if(!write?.success || write.meta?.changes!==1)throw new Error('邀請短網址無法儲存');
  return `https://${BRAND_STORE_HOST}/i/${code}`;
}

export async function handleBrandedInviteLink(request,env,resolveNetwork) {
  const url=new URL(request.url);
  if(url.hostname!==BRAND_STORE_HOST)return null;
  const [,kind,code,open]=url.pathname.match(/^\/(i|t)\/([A-Za-z0-9_-]+)(\/open)?$/)||[];
  if(!isPublicLinkCode(code)||(open&&kind!=='i'))return null;
  const head=request.method==='HEAD';
  if(!head && request.method!=='GET')return plain(405,'此邀請網址只供開啟。',false);
  const missing=()=>plain(404,'邀請網址已失效，請向分享者取得新的連結。',head);
  try {
    const db=env.ACTMASTER_DB;
    if(kind==='i'){
      const row=await db.prepare('SELECT ticket FROM friend_invite_short_links WHERE code=? AND expires_at_ms>?')
        .bind(code,Date.now()).first();
      if(!row)return missing();
      const invitation=await visitFriendReferral({ticket:row.ticket,secret:env.LINE_CHANNEL_SECRET});
      return invitation.entryUrl?redirect(invitation.entryUrl):missing();
    }

    const shop=await db.prepare(`SELECT s.id,s.owner_uid,u.store_id FROM store_shop_stores s
      JOIN users u ON u.line_id=s.owner_uid WHERE s.id=? AND s.status='active' AND ${retailRoleSql()}`)
      .bind(decodeStoreCode(code)).first();
    if(!shop || !/^U[0-9a-f]{32}$/i.test(shop.owner_uid))return missing();
    const target=new URL('https://fangwl591021.github.io/LINE-/store-shop.html');
    target.searchParams.set('shop',shop.id);
    target.searchParams.set('ref',shop.owner_uid);
    target.searchParams.set('net',await resolveNetwork(shop.owner_uid));
    target.searchParams.set('via',(shop.store_id?shop.store_id+'_':'')+shop.owner_uid.slice(0,10));
    return redirect(target.href);
  } catch {
    return plain(503,'暫時無法開啟邀請網址，請稍後再試。',head);
  }
}
