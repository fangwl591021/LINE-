const orderNoticeStatement = (db, sql, ...args) => db.prepare(sql).bind(...args);

export async function deliverStoreOrderLineNotices(env, fetcher = fetch, now = Math.floor(Date.now() / 1000)) {
  if (!env.LINE_CHANNEL_ACCESS_TOKEN) return;
  const liffId = String(env.POINT_LIFF_ID || env.LIFF_ID || '1660923784-vViMTZ1y').trim();
  if (!/^\d+-[A-Za-z0-9]+$/.test(liffId)) return;
  const db = env.ACTMASTER_DB.withSession ? env.ACTMASTER_DB.withSession('first-primary') : env.ACTMASTER_DB;
  const targetUrl = `https://liff.line.me/${liffId}?shopSection=online-manage`;
  // Stop before LINE's 24-hour retry-key window can expire.
  await orderNoticeStatement(db, `UPDATE store_order_line_notices SET status='failed'
    WHERE status='pending' AND lease_until<=? AND (attempts>=5 OR created_at<=?)`, now, now - 23 * 3600).run();
  const { results } = await orderNoticeStatement(db, `SELECT j.* FROM store_order_line_notices j
    LEFT JOIN store_commerce_orders o ON o.id=j.order_id
    WHERE j.status='pending' AND j.due_at<=? AND j.lease_until<=?
    AND (o.id IS NULL OR o.payment_status='cancelled' OR o.points_status NOT IN ('pending','unknown'))
    ORDER BY j.due_at,j.order_id LIMIT 10`, now, now).all();

  await Promise.all(results.map(async job => {
    const lease = now + 120;
    const claim = await orderNoticeStatement(db, `UPDATE store_order_line_notices
      SET attempts=attempts+1,lease_until=?,target_url=COALESCE(target_url,?)
      WHERE order_id=? AND status='pending' AND lease_until<=? AND due_at<=? AND attempts=?`,
    lease, targetUrl, job.order_id, now, now, job.attempts).run();
    if (claim.meta?.changes !== 1) return;

    const finish = status => orderNoticeStatement(db, `UPDATE store_order_line_notices SET status=?,lease_until=0
      WHERE order_id=? AND status='pending' AND lease_until=?`, status, job.order_id, lease).run();
    const eligible = await orderNoticeStatement(db, `SELECT 1 AS eligible FROM store_commerce_orders o
      JOIN store_effective_owners e ON e.shop_id=o.shop_id JOIN users u ON u.line_id=e.manager_uid
      WHERE o.id=? AND u.line_id=? AND lower(trim(u.role)) IN ('store','店長')
      AND o.payment_status!='cancelled' AND o.points_status IN ('none','debited')`, job.order_id, job.owner_uid).first();
    if (!eligible) { await finish('skipped'); return; }

    let response;
    try {
      response = await fetcher('https://api.line.me/v2/bot/message/push', {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000),
        headers: { Authorization: 'Bearer ' + env.LINE_CHANNEL_ACCESS_TOKEN, 'Content-Type': 'application/json',
          'X-Line-Retry-Key': job.order_id },
        body: JSON.stringify({ to: job.owner_uid, messages: [{ type: 'template', altText: '點數通：商城新訂單',
          template: { type: 'buttons', title: '商城新訂單', text: `「${job.shop_label}」收到一筆新訂單。請登入查看付款狀態。`,
            actions: [{ type: 'uri', label: '查看網路訂單', uri: job.target_url || targetUrl }] } }] })
      });
    } catch {
      // An ambiguous response may already have been accepted. Retry the same payload and UUID.
    }
    if (response) {
      const accepted = response.ok || (response.status === 409 && response.headers.get('x-line-accepted-request-id'));
      await response.body?.cancel().catch(() => {});
      if (accepted) { await finish('sent'); return; }
      if (response.status < 500 && response.status !== 429) {
        await finish('failed');
        console.warn('store_order_line_notice_rejected', response.status);
        return;
      }
    }
    await orderNoticeStatement(db, `UPDATE store_order_line_notices SET lease_until=0,due_at=?
      WHERE order_id=? AND status='pending' AND lease_until=?`, now + 60 * 2 ** job.attempts, job.order_id, lease).run();
  }));
}
