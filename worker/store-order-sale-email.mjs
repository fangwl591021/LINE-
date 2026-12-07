import {applicationEmailAddress,fullApplicationMailReady} from './full-application-email.mjs';
import {vendorRoleSql} from '../js/modules/store-cooperation-plans.mjs';

const q = (db,sql,...args) => db.prepare(sql).bind(...args);
const retryable = new Set(['E_RATE_LIMIT_EXCEEDED','E_DAILY_LIMIT_EXCEEDED','E_EMAIL_SENDING_NOT_READY']);
const rejected = new Set(['E_VALIDATION_ERROR','E_RECIPIENT_SUPPRESSED','E_RECIPIENT_NOT_ALLOWED',
  'E_RECIPIENT_PLAN_RESTRICTED','E_SENDER_NOT_VERIFIED','E_SENDER_DOMAIN_NOT_AVAILABLE','E_SENDER_DOMAIN_NOT_CONFIGURED']);

export async function storeOrderEmailSettings(db,shopId,ownerUid) {
  return await q(db,'SELECT email,version FROM store_order_email_settings WHERE shop_id=? AND owner_uid=?',shopId,ownerUid)
    .first() ?? {email:'',version:0};
}

export async function saveStoreOrderEmail(db,shopId,ownerUid,email,version) {
  const result = await q(db,`INSERT INTO store_order_email_settings(shop_id,owner_uid,email)
    SELECT ?,?,? WHERE EXISTS (
      SELECT 1 FROM store_shop_stores s JOIN users u ON u.line_id=s.owner_uid
      WHERE s.id=? AND s.owner_uid=? AND ${vendorRoleSql()}
    ) AND (?=0 OR EXISTS(SELECT 1 FROM store_order_email_settings WHERE shop_id=? AND owner_uid=? AND version=?))
    ON CONFLICT(shop_id) DO UPDATE SET owner_uid=excluded.owner_uid,email=excluded.email,
      version=store_order_email_settings.version+
        (store_order_email_settings.owner_uid!=excluded.owner_uid OR store_order_email_settings.email!=excluded.email)
    WHERE CASE WHEN store_order_email_settings.owner_uid=excluded.owner_uid
      THEN store_order_email_settings.version ELSE 0 END=?`,
    shopId,ownerUid,email,shopId,ownerUid,version,shopId,ownerUid,version,version).run();
  return result.meta.changes===1;
}

const escape = text => text.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

function saleMessage(env,{order_id:orderId,audience},{name,email}) {
  const configured = String(env.POINT_LIFF_ID || env.LIFF_ID || '');
  const liffId = /^\d{8,12}-[a-z0-9]+$/i.test(configured) ? configured : '1660923784-vViMTZ1y';
  const url = new URL('https://liff.line.me/'+liffId);
  const merchant = audience==='merchant';
  url.search = new URLSearchParams({shopSection:merchant?'online-manage':'online-orders',commerceOrder:orderId});
  const detail = `「${name}」的訂單已確認付款。訂單末碼 ${orderId.slice(-8)}。`;
  const instruction = merchant?'請用店主的 LINE 帳號登入查看訂單並處理出貨或取貨。':'請用下單時的 LINE 帳號登入，查看訂單和出貨進度。';
  return {
    to:email,from:{email:env.FULL_APPLICATION_EMAIL_FROM,name:'點數通'},subject:merchant?'點數通｜商城成交通知':'點數通｜訂單付款成功',
    text:`${detail}\n${instruction}\n\n${url.href}`,
    html:`<p>${escape(detail)}</p><p>${instruction}</p><p><a href="${escape(url.href)}">查看訂單</a></p>`
  };
}

async function saleRecipient(db,job) {
  const paid = "o.id=? AND o.payment_status='paid' AND o.points_status IN ('none','debited')";
  if (job.audience==='buyer') {
    return await q(db,`SELECT s.name,json_extract(o.snapshot_json,'$.buyer.email') AS email
      FROM store_commerce_orders o JOIN store_shop_stores s ON s.id=o.shop_id
      WHERE ${paid} AND o.buyer_uid=? AND json_valid(o.snapshot_json)`,job.order_id,job.recipient_uid).first();
  }
  return await q(db,`SELECT s.name,c.email FROM store_commerce_orders o JOIN store_shop_stores s ON s.id=o.shop_id
    JOIN store_order_email_settings c ON c.shop_id=s.id AND c.owner_uid=s.owner_uid
    JOIN users u ON u.line_id=s.owner_uid
    WHERE ${paid} AND s.owner_uid=? AND c.version=? AND ${vendorRoleSql()}`,
    job.order_id,job.recipient_uid,job.settings_version).first();
}

export async function deliverStoreOrderSaleEmail(env,now=Math.floor(Date.now()/1000)) {
  if (!fullApplicationMailReady(env)) return;
  const db = env.ACTMASTER_DB.withSession?.('first-primary') ?? env.ACTMASTER_DB;
  await q(db,`UPDATE store_order_sale_email_jobs SET state='uncertain' WHERE state='sending' AND attempted_at<=?`,now-600).run();
  for (let i=0; i<5; i++) {
    const job = await q(db,`UPDATE store_order_sale_email_jobs SET state='sending',attempted_at=?,attempts=attempts+1
      WHERE (order_id,audience)=(SELECT order_id,audience FROM store_order_sale_email_jobs
        WHERE state='pending' AND due_at<=? ORDER BY due_at,order_id,audience LIMIT 1)
      AND state='pending' RETURNING order_id,audience,recipient_uid,settings_version,attempts`,now,now).first();
    if (!job) return;
    const finish = (state,reference=null,dueAt=now) => q(db,`UPDATE store_order_sale_email_jobs
      SET state=?,delivery_reference=?,due_at=? WHERE order_id=? AND audience=? AND state='sending' AND attempts=?`,
      state,reference,dueAt,job.order_id,job.audience,job.attempts).run();
    const recipient = await saleRecipient(db,job);
    const email = applicationEmailAddress(recipient?.email);
    if (!email) {
      await finish('skipped');
      continue;
    }
    let sent;
    try {
      sent = await env.FULL_APPLICATION_EMAIL.send(saleMessage(env,job,{name:recipient.name,email}));
    } catch (error) {
      const code = error?.code;
      if (retryable.has(code) && job.attempts<5) {
        const delay = code==='E_DAILY_LIMIT_EXCEEDED' ? 86400 : 60*2**job.attempts;
        await finish('pending',code,now+delay);
        continue;
      }
      const known = retryable.has(code) || rejected.has(code);
      await finish(known?'failed':'uncertain',known?code:null);
      continue;
    }
    // An ambiguous result might already have sent mail. Do not send it again.
    const reference = typeof sent?.messageId==='string' && sent.messageId.length<=300 ? sent.messageId : null;
    await finish(reference?'submitted':'uncertain',reference);
  }
}
