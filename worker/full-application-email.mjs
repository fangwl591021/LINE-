const DEFAULT_LIFF = '1660923784-vViMTZ1y';
const eventLabels = {
  signed:'已收到雙向完整版簽署申請，目前待平台審核。',
  accepted:'雙向完整版申請已通過審核，可登入查看結果與後續開通資訊。',
  rejected:'雙向完整版申請審核未通過，可登入查看審核說明。'
};

export function applicationEmailAddress(value) {
  if (typeof value !== 'string') return '';
  const address = value.trim();
  if (address.length > 254) return '';
  const [user,domain,...rest] = address.split('@');
  if (rest.length || !user || user.length>64 || !/^[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~]+(?:\.[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~]+)*$/.test(user) ||
      !domain || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])$/i.test(domain)) return '';
  return user+'@'+domain.toLowerCase();
}

export const fullApplicationMailReady = env =>
  Boolean(applicationEmailAddress(env.FULL_APPLICATION_EMAIL_FROM) && typeof env.FULL_APPLICATION_EMAIL?.send === 'function');

export async function deliverFullApplicationMail(env) {
  if (!fullApplicationMailReady(env)) return;
  const db = env.ACTMASTER_DB.withSession?.('first-primary') ?? env.ACTMASTER_DB;
  await db.prepare(`UPDATE full_application_email_jobs SET state='uncertain'
    WHERE state='sending' AND attempted_at<datetime('now','-10 minutes')`).run();
  for (let i=0;i<5;i++) {
    const job = await db.prepare(`UPDATE full_application_email_jobs
      SET state='sending',attempted_at=CURRENT_TIMESTAMP,attempts=attempts+1
      WHERE (application_id,event)=(SELECT application_id,event FROM full_application_email_jobs
        WHERE state='pending' AND available_at<=CURRENT_TIMESTAMP ORDER BY created_at,application_id,event LIMIT 1)
        AND state='pending' RETURNING application_id,event,recipient,attempts`).first();
    if (!job) return;
    const current = await db.prepare(`SELECT e.email FROM full_applications a
      JOIN member_application_emails e ON e.owner_uid=a.owner_uid
      WHERE a.id=? AND (SELECT count(*) FROM users WHERE line_id=a.owner_uid)=1
        AND NOT EXISTS (SELECT 1 FROM user_identity_links l WHERE l.status='active' AND l.old_line_id=a.owner_uid)`)
      .bind(job.application_id).first();
    const finish = (state, reference=null) => db.prepare(`UPDATE full_application_email_jobs
      SET state=?,delivery_reference=?,available_at=CASE WHEN ?='pending' THEN datetime('now','+5 minutes') ELSE available_at END
      WHERE application_id=? AND event=? AND state='sending' AND attempts=?`)
      .bind(state,reference,state,job.application_id,job.event,job.attempts).run();
    if (job.recipient !== current?.email || applicationEmailAddress(job.recipient)!==job.recipient) {
      await finish('cancelled');
      continue;
    }
    const configured = String(env.POINT_LIFF_ID || env.LIFF_ID || '');
    const liff = /^\d{8,12}-[a-z0-9]+$/i.test(configured) ? configured : DEFAULT_LIFF;
    const url = new URL('https://liff.line.me/'+liff);
    url.search = new URLSearchParams({shopSection:'chat-full-application',signedApplication:job.application_id});
    const title = eventLabels[job.event];
    let accepted;
    try {
      accepted = await env.FULL_APPLICATION_EMAIL.send({
        to:job.recipient,from:{email:env.FULL_APPLICATION_EMAIL_FROM,name:'點數通'},
        subject:'點數通｜雙向完整版申請通知',
        text:`${title}\n\n請用提交申請的 LINE 帳號登入，即可在手機直接查看簽署紀錄。\n${url.href}`,
        html:`<p>${title}</p><p><a href="${url.href.replace(/&/g,'&amp;')}">登入 LINE 查看簽署紀錄</a></p><p>請使用提交申請的 LINE 帳號。</p>`
      });
    } catch (error) {
      const code = error?.code;
      if (code==='E_RATE_LIMIT_EXCEEDED' && job.attempts<4) await finish('pending',code);
      else if (['E_SENDER_DOMAIN_NOT_AVAILABLE','E_SENDER_DOMAIN_NOT_CONFIGURED','E_RECIPIENT_PLAN_RESTRICTED','E_EMAIL_SENDING_NOT_READY'].includes(code)) {
        await finish('pending',code);
        return;
      } else await finish(['E_RECIPIENT_SUPPRESSED','E_VALIDATION_ERROR','E_RATE_LIMIT_EXCEEDED'].includes(code)?'failed':'uncertain',
        typeof code==='string' && /^E_[A-Z_]{1,64}$/.test(code) ? code : null);
      continue;
    }
    const reference = typeof accepted?.messageId==='string' && accepted.messageId.length<=300 ? accepted.messageId : null;
    await finish(reference?'submitted':'uncertain',reference);
  }
}
