const orderNoticeStatement = (db, sql, ...args) => db.prepare(sql).bind(...args);
const storeOrderNoticeAudiences = [
  {
    table: 'store_order_line_notices',
    uidColumn: 'owner_uid',
    section: 'online-manage',
    title: '商城新訂單',
    label: '查看網路訂單',
    message: shop => `「${shop}」收到一筆新訂單。請登入查看付款狀態。`,
    scope: `JOIN store_effective_owners e ON e.shop_id=o.shop_id JOIN users u ON u.line_id=e.manager_uid
      WHERE o.id=? AND u.line_id=? AND lower(trim(u.role)) IN ('store','店長')`
  },
  {
    table: 'store_order_buyer_line_notices',
    uidColumn: 'buyer_uid',
    section: 'online-orders',
    title: '商城訂單已建立',
    label: '我的網路訂單',
    message: shop => `你在「${shop}」的訂單已建立。請登入查看進度。`,
    scope: 'JOIN users u ON u.line_id=o.buyer_uid WHERE o.id=? AND u.line_id=?'
  }
];

function storeOrderNoticeMessage(audience, job, uri) {
  const altText = '點數通：' + audience.title;
  const link = new URL(uri);
  // Requests attempted before the Flex rollout must keep their original LINE payload.
  if (!link.searchParams.has('commerceOrder')) return {type:'template',altText,
    template:{type:'buttons',title:audience.title,text:audience.message(job.shop_label),
      actions:[{type:'uri',label:audience.label,uri}]}};
  const button = (label, target, style='secondary') => ({
    type:'button',height:'sm',style,action:{type:'uri',label,uri:target}
  });
  const actions = [button('查詢出貨狀況', uri, 'primary')];
  if (audience.section==='online-manage') {
    const actionUrl = action => {
      const target = new URL(uri); target.searchParams.set('commerceAction',action); return target.href;
    };
    actions.push(button('標記已出貨',actionUrl('ship')),button('取消訂單',actionUrl('cancel')));
  }
  return {type:'flex',altText,contents:{type:'bubble',size:'mega',
    body:{type:'box',layout:'vertical',spacing:'sm',contents:[
      {type:'text',text:audience.title,size:'lg',weight:'bold',color:'#075B4C',wrap:true},
      {type:'text',text:job.shop_label,size:'md',wrap:true},
      {type:'text',text:'訂單末碼 '+job.order_id.slice(-8),size:'sm',color:'#526763',wrap:true}
    ]},
    footer:{type:'box',layout:'vertical',spacing:'sm',contents:actions}
  }};
}

export async function deliverStoreOrderLineNotices(env, fetcher = fetch, now = Math.floor(Date.now() / 1000)) {
  if (!env.LINE_CHANNEL_ACCESS_TOKEN) return;
  const liffId = String(env.POINT_LIFF_ID || env.LIFF_ID || '1660923784-vViMTZ1y').trim();
  if (!/^\d+-[A-Za-z0-9]+$/.test(liffId)) return;
  const db = env.ACTMASTER_DB.withSession ? env.ACTMASTER_DB.withSession('first-primary') : env.ACTMASTER_DB;
  await Promise.all(storeOrderNoticeAudiences.map(audience =>
    processStoreOrderLineNotices(db, env.LINE_CHANNEL_ACCESS_TOKEN, liffId, audience, fetcher, now)));
}

async function processStoreOrderLineNotices(db, token, liffId, audience, fetcher, now) {
  const {table, uidColumn}=audience;
  // Stop before LINE's 24-hour retry-key window can expire.
  await orderNoticeStatement(db, `UPDATE ${table} SET status='failed'
    WHERE status='pending' AND lease_until<=? AND (attempts>=5 OR created_at<=?)`, now, now - 23 * 3600).run();
  const { results } = await orderNoticeStatement(db, `SELECT j.*,j.${uidColumn} AS recipient_uid FROM ${table} j
    LEFT JOIN store_commerce_orders o ON o.id=j.order_id
    WHERE j.status='pending' AND j.due_at<=? AND j.lease_until<=?
    AND (o.id IS NULL OR o.payment_status='cancelled' OR o.points_status NOT IN ('pending','unknown'))
    ORDER BY j.due_at,j.order_id LIMIT 10`, now, now).all();

  await Promise.all(results.map(async job => {
    const targetUrl = `https://liff.line.me/${liffId}?shopSection=${audience.section}&commerceOrder=${encodeURIComponent(job.order_id)}`;
    const lease = now + 120;
    const claim = await orderNoticeStatement(db, `UPDATE ${table}
      SET attempts=attempts+1,lease_until=?,target_url=COALESCE(target_url,?)
      WHERE order_id=? AND status='pending' AND lease_until<=? AND due_at<=? AND attempts=?`,
    lease, targetUrl, job.order_id, now, now, job.attempts).run();
    if (claim.meta?.changes !== 1) return;

    const finish = status => orderNoticeStatement(db, `UPDATE ${table} SET status=?,lease_until=0
      WHERE order_id=? AND status='pending' AND lease_until=?`, status, job.order_id, lease).run();
    const eligible = await orderNoticeStatement(db, `SELECT 1 AS eligible FROM store_commerce_orders o ${audience.scope}
      AND o.payment_status!='cancelled' AND o.points_status IN ('none','debited')`, job.order_id, job.recipient_uid).first();
    if (!eligible) { await finish('skipped'); return; }

    let response;
    try {
      response = await fetcher('https://api.line.me/v2/bot/message/push', {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000),
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
          'X-Line-Retry-Key': job.retry_key || job.order_id },
        body: JSON.stringify({ to: job.recipient_uid, messages: [storeOrderNoticeMessage(audience, job, job.target_url || targetUrl)] })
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
    await orderNoticeStatement(db, `UPDATE ${table} SET lease_until=0,due_at=?
      WHERE order_id=? AND status='pending' AND lease_until=?`, now + 60 * 2 ** job.attempts, job.order_id, lease).run();
  }));
}
