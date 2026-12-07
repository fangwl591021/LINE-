import {BRAND_STORE_HOST,decodeStoreCode,encodeStoreCode,isPublicLinkCode} from '../js/modules/store-public-link.mjs';
import {retailRoleSql} from '../js/modules/store-cooperation-plans.mjs';
import {readFriendReferralTicket,visitFriendReferral} from './friend-referral-credit.mjs';

const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const plain=(status,message,head)=>new Response(head?null:message,{status,headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}});
const redirect=url=>new Response(null,{status:302,headers:{...headers,Location:url}});

function friendInvitePage(code,head) {
  const canonical=`https://${BRAND_STORE_HOST}/i/${code}`;
  return new Response(head?null:`<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>點數通｜加入邀請</title>
  <meta name="description" content="加入點數通，建立電子名片、認識合作夥伴、探索好店。">
  <link rel="canonical" href="${canonical}">
  <meta property="og:title" content="邀請你加入點數通">
  <meta property="og:description" content="建立電子名片、認識合作夥伴、探索好店。">
  <meta property="og:url" content="${canonical}">
  <style>
    *{box-sizing:border-box}
    body{margin:0;min-height:100vh;display:grid;align-items:center;padding:24px;background:#eef7f4;color:#15372e;font:16px/1.65 system-ui,sans-serif}
    main{width:100%;max-width:440px;margin:auto;padding:clamp(22px,6vw,38px);background:#fff;border:1px solid #c9e2d9;border-radius:24px}
    h1{margin:0 0 8px;font-size:clamp(26px,6vw,34px);line-height:1.25}
    p{margin:0 0 22px;color:#345750}
    a{display:flex;justify-content:center;align-items:center;min-height:48px;padding:10px 16px;border-radius:12px;background:#00785e;color:#fff;font-weight:750;text-align:center;text-decoration:none}
    a:focus-visible{outline:3px solid #b17b1d;outline-offset:4px}
  </style>
</head>
<body>
  <main>
    <h1>邀請你加入點數通</h1>
    <p>建立電子名片、認識合作夥伴、探索好店。</p>
    <a href="/i/${code}/open">用 LINE 開啟點數通</a>
  </main>
</body>
</html>`,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','X-Robots-Tag':'noindex, nofollow',
    'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
}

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
      const input={ticket:row.ticket,secret:env.LINE_CHANNEL_SECRET};
      if(!open){
        const valid=await readFriendReferralTicket(input);
        return valid?friendInvitePage(code,head):missing();
      }
      const invitation=await visitFriendReferral(input);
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
