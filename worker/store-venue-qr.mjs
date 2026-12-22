import { storePlanForRole } from '../js/modules/store-cooperation-plans.mjs';
import { runCashierRequest } from './store-cashier-requests.mjs';

const { handleStoreVenueQr, isStoreVenueQrCode } = (() => {
  const MAX_POINTS = 1_000_000;
  const MAX_LOCATION_AGE_MS = 60_000;
  const REDEEM_WINDOW_MS = 120_000;
  const GIFT_WINDOW_MS = 300_000;
  const BUYER_ACTIONS = new Set(['venue','quote','redeem','claimGift','receipt']);
  const MERCHANT_ACTIONS = new Set(['settings','save','merchantList','merchantReceipt','approveGift']);
  const validUid = value => typeof value === 'string' && /^U[0-9a-f]{20,64}$/i.test(value);
  const validRequestId = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  const isStoreVenueQrCode = value => typeof value === 'string' && /^[0-9a-f]{32}$/i.test(value);
  const boundedInteger = (value,min,max) => Number.isSafeInteger(value) && value >= min && value <= max;
  const boundedNumber = (value,min,max) => Number.isFinite(value) && value >= min && value <= max;
  const query = (db,sql,...args) => db.prepare(sql).bind(...args);
  const success = data => ({success:true,data});

  class VenueError extends Error {
    constructor(code,message,data) {
      super(message);
      this.code = code;
      this.data = data;
    }
  }
  const reject = (code,message,data) => { throw new VenueError(code,message,data); };

  const venueSql = `SELECT s.id AS shop_id,s.owner_uid,s.name AS shop_name,s.address AS shop_address,s.status AS shop_status,
      u.role,u.network_id,q.code,q.address,q.latitude,q.longitude,q.radius,q.discount_percent,q.gift_points,q.enabled,q.version
    FROM store_shop_stores s JOIN users u ON u.line_id=s.owner_uid
    LEFT JOIN store_venue_qr_settings q ON q.shop_id=s.id`;
  const ownedVenue = (db,owner) => query(db,venueSql+' WHERE s.owner_uid=?',owner).first();
  const venueByCode = (db,code) => query(db,venueSql+' WHERE q.code=?',code).first();
  const venueById = (db,shopId) => query(db,venueSql+' WHERE s.id=?',shopId).first();
  const canOperate = (venue,mode) => mode === 'reward'
    ? storePlanForRole(venue.role).canGive && venue.gift_points > 0
    : storePlanForRole(venue.role).canRedeem && venue.discount_percent > 0;
  const available = venue => venue?.shop_status === 'active' && venue.enabled === 1 &&
    (canOperate(venue,'reward') || canOperate(venue,'redeem'));

  function settingsData(venue) {
    const plan = storePlanForRole(venue.role);
    return {
      code:venue.code || '', shopName:venue.shop_name, address:venue.address ?? venue.shop_address,
      latitude:venue.latitude, longitude:venue.longitude, radius:venue.radius ?? 100,
      discountPercent:venue.discount_percent ?? 10, giftPoints:venue.gift_points ?? 0,
      enabled:venue.enabled === 1, version:venue.version ?? 0, storeActive:venue.shop_status === 'active',
      canGift:plan.canGive, canRedeem:plan.canRedeem
    };
  }

  async function saveSettings(db,venue,input) {
    if (input.version !== (venue.version ?? 0)) reject('stale_settings','設定已更新，請重新開啟後再儲存。');
    if (typeof input.enabled !== 'boolean' || typeof input.address !== 'string' || input.address.trim().length > 200 ||
        !boundedInteger(input.radius,30,300) || !boundedInteger(input.discountPercent,0,100) ||
        !boundedInteger(input.giftPoints,0,MAX_POINTS)) reject('invalid_settings','請核對地址、定位範圍及贈點折抵設定。');
    const haveLocation = boundedNumber(input.latitude,-90,90) && boundedNumber(input.longitude,-180,180);
    if ((!haveLocation && (input.latitude !== null || input.longitude !== null)) || (input.enabled && !haveLocation)) {
      reject('invalid_location','請在店內取得 GPS 定位，或輸入門市的有效座標。');
    }
    const plan = storePlanForRole(venue.role);
    if (!plan.canGive && input.giftPoints > 0) reject('forbidden','本店方案尚未開放贈點。');
    if (input.enabled && (venue.shop_status !== 'active' || !(input.discountPercent > 0 || input.giftPoints > 0))) {
      reject('invalid_settings','請先公開店面，並設定折抵比例或贈點點數。');
    }
    const values = [input.address.trim(),input.latitude,input.longitude,input.radius,
      input.discountPercent,input.giftPoints,Number(input.enabled)];
    const eligibility = `EXISTS (SELECT 1 FROM store_shop_stores s JOIN users u ON u.line_id=s.owner_uid
      WHERE s.id=? AND s.owner_uid=? AND s.status=? AND u.role=?)`;
    const owner = [venue.shop_id,venue.owner_uid,venue.shop_status,venue.role];
    const result = venue.code
      ? await query(db,`UPDATE store_venue_qr_settings SET address=?,latitude=?,longitude=?,radius=?,discount_percent=?,
          gift_points=?,enabled=?,version=version+1 WHERE shop_id=? AND version=? AND ${eligibility}`,
        ...values,venue.shop_id,input.version,...owner).run()
      : await query(db,`INSERT INTO store_venue_qr_settings
          (shop_id,code,address,latitude,longitude,radius,discount_percent,gift_points,enabled,version)
          SELECT ?,?,?,?,?,?,?,?,?,1 WHERE ${eligibility} ON CONFLICT(shop_id) DO NOTHING`,
        venue.shop_id,crypto.randomUUID().replaceAll('-',''),...values,...owner).run();
    if (result.meta.changes !== 1) reject('stale_settings','店面或設定已更新，請重新開啟後再儲存。');
    return success(settingsData(await ownedVenue(db,venue.owner_uid)));
  }

  function checkLocation(venue,location,now) {
    if (!boundedNumber(location?.latitude,-90,90) || !boundedNumber(location?.longitude,-180,180) ||
        !boundedNumber(location?.accuracy,0.1,100_000) || !boundedInteger(location?.capturedAt,0,now+5000) ||
        now-location.capturedAt > MAX_LOCATION_AGE_MS) reject('location_unavailable','無法取得有效定位，請重新定位。');
    const radians = degrees => degrees * Math.PI / 180;
    const lat = radians(venue.latitude);
    const buyerLat = radians(location.latitude);
    const angle = Math.sin((buyerLat-lat)/2)**2 +
      Math.cos(lat)*Math.cos(buyerLat)*Math.sin(radians(location.longitude-venue.longitude)/2)**2;
    const distance = 12_742_000 * Math.asin(Math.sqrt(Math.min(1,angle)));
    if (distance > venue.radius) reject('location_outside','目前位置超出門市範圍，請到店後再試。');
    if (distance+location.accuracy > venue.radius) reject('location_inaccurate','定位精度不足，請靠近櫃台重新定位，或請店員協助。');
  }

  function calculateQuote(venue,amount) {
    if (!boundedInteger(amount,1,MAX_POINTS)) reject('invalid_amount','請輸入 1 至 1,000,000 元的整數金額。');
    const points = Math.floor(amount * venue.discount_percent / 100);
    if (!points) reject('invalid_amount','依本店折抵比例，本次金額至少須折抵 1 點。');
    return {amount,points,payableAmount:amount-points,discountPercent:venue.discount_percent,version:venue.version};
  }

  async function getCustomer(service,buyerId,ownerId) {
    if (buyerId === ownerId) reject('same_account','請使用顧客自己的 LINE 帳號操作。');
    const member = await service.resolveCustomer(buyerId);
    if (!validUid(member?.customerPointUserId) || member.error || member.needsBinding || member.needsSelection) {
      reject('point_account_unavailable','找不到可用的點數通錢包，請先完成會員綁定。');
    }
    if (member.customerPointUserId === ownerId) reject('same_account','請使用顧客自己的 LINE 帳號操作。');
    return {id:member.customerPointUserId,name:String(member.user?.name || '').trim().slice(0,80)};
  }

  async function quoteBalance(service,customerId) {
    let balance;
    try { balance = await service.quoteBalance({customerUserId:customerId}); }
    catch { reject('wallet_unavailable','暫時無法取得購物金餘額，請稍後重試。'); }
    if (!boundedInteger(balance,0,Number.MAX_SAFE_INTEGER)) {
      reject('wallet_unavailable','暫時無法取得購物金餘額，請稍後重試。');
    }
    return balance;
  }

  const receiptsSql = `SELECT r.*,c.status AS cashier_status
    FROM store_venue_qr_receipts r
    LEFT JOIN store_cashier_requests c ON c.actor_id=r.owner_id AND c.request_id=r.cashier_id AND c.customer_id=r.customer_id`;
  const getReceipt = (db,shopId,requestId) => query(db,receiptsSql+' WHERE r.shop_id=? AND r.request_id=?',shopId,requestId).first();
  const getGift = (db,shopId,customerId,day) => query(db,receiptsSql+
    ' WHERE r.shop_id=? AND r.customer_id=? AND r.gift_day=?',shopId,customerId,day).first();

  function presentReceipt(row,now,merchant = false) {
    const expired = !row.cashier_status && now >= row.expires_at;
    const status = row.cashier_status || (row.failed_reason || expired ? 'failed' : 'pending');
    const error = row.failed_reason ||
      (status === 'failed' && (expired ? '現場確認已逾時。' : '本筆交易未完成，請重新確認或洽店員。')) || '';
    return {requestId:row.request_id,mode:row.mode,status,amount:row.amount,points:row.points,
      payableAmount:row.amount ? row.amount-row.points : 0,createdAt:new Date(row.created_at).toISOString(),
      ...(error ? {error} : {}),...(merchant ? {customerName:row.customer_name} : {})};
  }

  async function storeReceipt(db,venue,buyerId,customer,record) {
    const createdAt = Date.now();
    const expiresAt = createdAt + (record.mode === 'reward' ? GIFT_WINDOW_MS : REDEEM_WINDOW_MS);
    const result = await query(db,`INSERT INTO store_venue_qr_receipts
      (request_id,cashier_id,shop_id,owner_id,buyer_id,customer_id,customer_name,mode,amount,points,settings_version,created_at,expires_at,gift_day)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (
        SELECT 1 FROM store_venue_qr_settings q JOIN store_shop_stores s ON s.id=q.shop_id JOIN users u ON u.line_id=s.owner_uid
        WHERE q.shop_id=? AND q.version=? AND q.enabled=1 AND s.status='active' AND s.owner_uid=? AND u.role=?)
      ON CONFLICT DO NOTHING`,
    record.requestId,crypto.randomUUID(),venue.shop_id,venue.owner_uid,buyerId,customer.id,customer.name,
    record.mode,record.amount,record.points,venue.version,createdAt,expiresAt,record.giftDay,
    venue.shop_id,venue.version,venue.owner_uid,venue.role).run();
    const row = await getReceipt(db,venue.shop_id,record.requestId);
    if (row) {
      if (row.buyer_id === buyerId && row.customer_id === customer.id && row.mode === record.mode &&
          row.amount === record.amount && row.settings_version === venue.version) return row;
      reject('request_conflict','此交易編號已使用，請先查詢原交易。');
    }
    if (record.giftDay) {
      const prior = await getGift(db,venue.shop_id,customer.id,record.giftDay);
      if (prior?.buyer_id === buyerId) return prior;
      if (prior) reject('gift_already_claimed','今天此錢包已經申請本店贈點。');
    }
    if (!result.meta.changes) reject('stale_quote','店家設定已變更，請返回重新確認。');
    reject('receipt_unavailable','交易暫時無法確認，請查詢原交易。');
  }

  async function ensureWritable(venue,row,service,location) {
    const now = Date.now();
    if (!available(venue) || !canOperate(venue,row.mode) || venue.owner_uid !== row.owner_id ||
        venue.version !== row.settings_version) reject('stale_quote','店家設定已更新，請重新操作。');
    if (row.failed_reason || row.expires_at <= now) reject('request_expired','現場確認已逾時，請重新操作。');
    if (row.mode === 'redeem') checkLocation(venue,location,now);
    const customer = await getCustomer(service,row.buyer_id,venue.owner_uid);
    if (customer.id !== row.customer_id) reject('point_account_changed','點數身分已更新，請重新操作。');
  }

  async function transact(db,env,venue,row,service,location) {
    if (row.cashier_status || row.failed_reason || row.expires_at <= Date.now()) {
      return success(presentReceipt(row,Date.now()));
    }
    await ensureWritable(venue,row,service,location);
    const reward = row.mode === 'reward';
    let boundaryError;
    const result = await runCashierRequest({
      authenticatedUserId:venue.owner_uid,authenticatedNetworkId:venue.network_id,requestId:row.cashier_id,
      customerUserId:row.customer_id,mode:row.mode,amount:reward ? row.points : row.amount,
      deductPoints:reward ? 0 : row.points,...(reward ? {rewardPoints:row.points} : {})
    },env,async raw => raw === row.customer_id ? {customerPointUserId:row.customer_id} : null,
    async (payload,beforeWrite) => {
      try {
        return await service.execute({payload,venue:{
          shopId:venue.shop_id,shopName:venue.shop_name,ownerId:venue.owner_uid,mode:row.mode,
          version:venue.version,requestId:row.request_id
        },beforeWrite:async actualCustomer => {
          const current = await getReceipt(db,venue.shop_id,row.request_id);
          await ensureWritable(await venueById(db,venue.shop_id),current,service,location);
          return beforeWrite(actualCustomer);
        }});
      } catch (error) {
        boundaryError = error;
        throw error;
      }
    });
    if (result.transactionStatus === 'rejected' && !reward) {
      await query(db,`UPDATE store_venue_qr_receipts SET failed_reason=? WHERE request_id=? AND failed_reason IS NULL
        AND NOT EXISTS (SELECT 1 FROM store_cashier_requests WHERE actor_id=? AND request_id=?)`,
        '購物金尚有交易處理中，請先查詢原交易。',row.request_id,row.owner_id,row.cashier_id).run();
    }
    if (result.transactionStatus === 'rejected' && reward) {
      const current = await getReceipt(db,row.shop_id,row.request_id);
      if (!current?.cashier_status) reject('wallet_busy','顧客的購物金尚有交易處理中，請稍後確認原申請。');
    }
    if (result.transactionStatus === 'failed' && boundaryError instanceof VenueError) throw boundaryError;
    const balanceBefore = result.data?.balanceBefore;
    if (result.transactionStatus === 'failed' && !reward &&
        boundedInteger(balanceBefore,0,Number.MAX_SAFE_INTEGER) && balanceBefore < row.points) {
      reject('insufficient_points','目前購物金餘額不足。',{
        ...calculateQuote(venue,row.amount),balance:balanceBefore,enough:false
      });
    }
    if (result.transactionStatus === 'failed' && !reward && result.code === 'insufficient_points') {
      reject('insufficient_points','目前購物金餘額不足。');
    }
    return success(presentReceipt(await getReceipt(db,row.shop_id,row.request_id),Date.now()));
  }

  async function reconcileReceipt(db,row,service) {
    const now = Date.now();
    const transitions = ['sending','unknown'];
    if (row.cashier_status === 'pending' && now >= row.expires_at) {
      await query(db,`UPDATE store_cashier_requests SET status='failed',result_json=?,updated_at=CURRENT_TIMESTAMP
        WHERE actor_id=? AND request_id=? AND customer_id=? AND status='pending'`,
      JSON.stringify({success:false,transactionId:row.cashier_id,transactionStatus:'failed'}),
      row.owner_id,row.cashier_id,row.customer_id).run();
      return getReceipt(db,row.shop_id,row.request_id);
    }
    if (!transitions.includes(row.cashier_status) || !service.lookup ||
        (row.cashier_status === 'sending' && now < row.expires_at)) return row;
    let verified;
    try {
      verified = await service.lookup({customerUserId:row.customer_id,cashierId:row.cashier_id,
        ownerId:row.owner_id,mode:row.mode,points:row.points});
    } catch { return row; }
    if (verified !== true) return row;
    await query(db,`UPDATE store_cashier_requests SET status='succeeded',result_json=?,updated_at=CURRENT_TIMESTAMP
      WHERE actor_id=? AND request_id=? AND customer_id=? AND status IN ('sending','unknown')`,
    JSON.stringify({success:true,transactionId:row.cashier_id,transactionStatus:'succeeded',source:'store_venue_qr'}),
    row.owner_id,row.cashier_id,row.customer_id).run();
    return getReceipt(db,row.shop_id,row.request_id);
  }

  async function merchantAction(db,env,actor,input,service) {
    const venue = await ownedVenue(db,actor);
    if (!venue || !storePlanForRole(venue.role).canManage) reject('store_required','請用具備資格的帳號先建立自己的店面。');
    if (input.action === 'settings') return success(settingsData(venue));
    if (input.action === 'save') return saveSettings(db,venue,input);
    if (input.action === 'merchantList') {
      const {results} = await query(db,receiptsSql+
        ' WHERE r.shop_id=? AND r.owner_id=? ORDER BY r.created_at DESC,r.request_id DESC LIMIT 50',venue.shop_id,actor).all();
      return success({items:results.map(row => presentReceipt(row,Date.now(),true))});
    }
    const row = validRequestId(input.requestId) && await getReceipt(db,venue.shop_id,input.requestId.toLowerCase());
    if (!row || row.owner_id !== actor) reject('receipt_not_found','找不到本店的交易。');
    if (input.action === 'merchantReceipt') {
      return success(presentReceipt(await reconcileReceipt(db,row,service),Date.now(),true));
    }
    if (row.mode !== 'reward') reject('receipt_not_found','找不到本店的贈點申請。');
    return transact(db,env,venue,await reconcileReceipt(db,row,service),service,null);
  }

  async function buyerAction(db,env,actor,input,service) {
    const venue = isStoreVenueQrCode(input.code) && await venueByCode(db,input.code.toLowerCase());
    if (!venue) reject('venue_unavailable','找不到有效的到店收銀 QR。');
    if (input.action === 'venue') {
      if (!available(venue)) reject('venue_unavailable','本店的到店收銀目前未開放。');
      const {code,shopName,address,radius,discountPercent,giftPoints} = settingsData(venue);
      return success({code,shopName,address,radius,discountPercent,giftPoints,
        canGift:canOperate(venue,'reward'),canRedeem:canOperate(venue,'redeem')});
    }
    const mode = input.action === 'claimGift' ? 'reward' : 'redeem';
    let requestId;
    if (input.action !== 'quote') {
      if (!validRequestId(input.requestId)) reject('invalid_request','交易編號不正確。');
      requestId = input.requestId.toLowerCase();
      const prior = await getReceipt(db,venue.shop_id,requestId);
      if (prior && prior.buyer_id !== actor) reject('receipt_not_found','查無此筆交易。');
      if (input.action === 'receipt') {
        if (!prior) reject('receipt_not_found','查無此筆交易。');
        return success(presentReceipt(await reconcileReceipt(db,prior,service),Date.now()));
      }
      if (prior && (prior.mode !== mode || (mode === 'redeem' &&
          (prior.amount !== input.amount || prior.settings_version !== input.version)))) {
        reject('request_conflict','同一交易編號的原始資料不同，請查詢原交易。');
      }
      if (prior && (mode === 'reward' || prior.cashier_status || prior.failed_reason || prior.expires_at <= Date.now())) {
        return success(presentReceipt(await reconcileReceipt(db,prior,service),Date.now()));
      }
    }
    if (!available(venue) || !canOperate(venue,mode)) reject('venue_unavailable','本店目前未開放這項操作。');
    if (input.action === 'redeem' && input.version !== venue.version) reject('stale_quote','折抵設定有更新，請重新試算。');
    if (input.action !== 'quote') checkLocation(venue,input.location,Date.now());
    const customer = await getCustomer(service,actor,venue.owner_uid);
    if (mode === 'reward') {
      const giftDay = new Date(Date.now()+8*60*60*1000).toISOString().slice(0,10);
      const row = await storeReceipt(db,venue,actor,customer,{
        requestId,mode,amount:0,points:venue.gift_points,giftDay
      });
      return success(presentReceipt(row,Date.now()));
    }
    const quote = calculateQuote(venue,input.amount);
    if (input.action === 'quote') {
      const balance = await quoteBalance(service,customer.id);
      return success({...quote,balance,enough:balance>=quote.points});
    }
    const row = await storeReceipt(db,venue,actor,customer,{
      requestId,mode,amount:quote.amount,points:quote.points,giftDay:null
    });
    return transact(db,env,venue,row,service,input.location);
  }

  async function handleStoreVenueQr(input,env,service) {
    const db = env.ACTMASTER_DB;
    const actor = input?.authenticatedUserId;
    try {
      if (!validUid(actor)) reject('unauthorized','請使用 LINE 帳號登入。');
      if (MERCHANT_ACTIONS.has(input.action)) return await merchantAction(db,env,actor,input,service);
      if (BUYER_ACTIONS.has(input.action)) {
        if (!await query(db,'SELECT 1 AS registered FROM users WHERE line_id=? LIMIT 1',actor).first()) {
          reject('registration_required','請先完成點數通會員註冊。');
        }
        return await buyerAction(db,env,actor,input,service);
      }
      reject('unsupported_action','不支援的到店收銀操作。');
    } catch (error) {
      if (!(error instanceof VenueError)) return {success:false,code:'temporarily_unavailable',error:'到店收銀暫時無法確認，請查詢原交易或稍後再試。'};
      return {success:false,code:error.code,error:error.message,...(error.data ? {data:error.data} : {})};
    }
  }

  return { handleStoreVenueQr, isStoreVenueQrCode };
})();

export { handleStoreVenueQr, isStoreVenueQrCode };
