const selector = 'store-venue-qr-buyer';
const codeFormat = /^[0-9a-f]{32}$/i;
const requestFormat = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const messages = {
  insufficient_points: '購物金餘額不足，請重新試算。',
  stale_quote: '店家折抵設定已更新，請重新試算。',
  location_outside: '你目前不在門市可使用範圍內，請到店後再試。',
  location_inaccurate: '定位精度不足，請靠近門口重試，或請店員協助掃碼。',
  location_unavailable: '暫時無法取得定位，請開啟手機定位後重試，或請店員協助掃碼。',
  venue_unavailable: '這個店家的到店收銀目前未開放。',
  receipt_not_found: '暫時查不到原交易。請再次查詢，或將交易編號交給店員核對。'
};
const confirmedRejections = new Set([
  'insufficient_points', 'stale_quote', 'location_outside', 'location_inaccurate',
  'location_unavailable', 'venue_unavailable', 'invalid_amount', 'gift_already_claimed'
]);
let active;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

const number = value => Number(value).toLocaleString('zh-TW');
const money = value => `NT$ ${number(value)}`;

function currentLocation() {
  return new Promise((resolve, reject) => {
    const unavailable = () => reject(new Error(messages.location_unavailable));
    if (!navigator.geolocation) {
      unavailable();
      return;
    }
    navigator.geolocation.getCurrentPosition(position => {
      const { latitude, longitude, accuracy } = position.coords;
      resolve({ latitude, longitude, accuracy, capturedAt: position.timestamp });
    }, error => {
      if (error.code === 1) {
        reject(new Error('請允許 LINE 或手機瀏覽器使用位置，再試一次。也可請店員協助掃碼。'));
        return;
      }
      unavailable();
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 });
  });
}

function pointsSummary(data) {
  return `<dl class="venue-qr-buyer-summary">
    <div><dt>消費金額</dt><dd>${money(data.amount)}</dd></div>
    <div><dt>折抵購物金</dt><dd>${number(data.points)} 點</dd></div>
    <div class="venue-qr-buyer-payable"><dt>現場應付</dt><dd>${money(data.payableAmount)}</dd></div>
  </dl>`;
}

function button(action, label, style = '') {
  return `<button type="button" data-venue-action="${action}" class="${style}">${label}</button>`;
}

export function openStoreVenueQrBuyer(code, {
  base = window.Config?.WORKER_URL || window.WORKER_URL, userId = window.currentUserProfile?.userId, onClose
} = {}) {
  const token = window.liff?.isLoggedIn?.() && window.liff.getAccessToken?.();
  if (typeof code !== 'string' || !codeFormat.test(code) || !base || !token || !userId) return false;
  if (active?.code === code && active?.token === token) return true;
  active?.close();

  if (!document.getElementById(`${selector}-css`)) {
    const style = document.createElement('link');
    style.id = `${selector}-css`;
    style.rel = 'stylesheet';
    style.href = new URL('../../css/store-venue-qr-buyer.css?v=1', import.meta.url).href;
    document.head.append(style);
  }

  const previousFocus = document.activeElement;
  const dialog = document.createElement('dialog');
  dialog.className = selector;
  dialog.setAttribute('aria-labelledby', `${selector}-title`);
  dialog.innerHTML = `<header class="venue-qr-buyer-header"><div><p>點數通</p><h2 id="${selector}-title">到店收銀</h2></div>
    ${button('close', '×', 'venue-qr-buyer-close')}</header>
    <section class="venue-qr-buyer-content"><div data-venue-screen></div><p data-venue-note role="status" aria-live="polite" hidden></p></section>`;
  const closeButton = dialog.querySelector('[data-venue-action="close"]');
  closeButton.setAttribute('aria-label', '關閉到店收銀');
  const screen = dialog.querySelector('[data-venue-screen]');
  const note = dialog.querySelector('[data-venue-note]');
  const account = () => window.liff?.isLoggedIn?.() && window.liff.getAccessToken?.() === token &&
    (!window.currentUserProfile?.userId || window.currentUserProfile.userId === userId);
  const current = () => dialog.isConnected && active?.dialog === dialog && account();
  const storageKey = `pointpass:venue-qr:${userId}:${code}`;
  let venue;
  let quote;
  let amount = '';
  let pending;
  let busy = false;

  function close(requested = false) {
    if (active?.dialog === dialog) active = null;
    if (dialog.open && typeof dialog.close === 'function') dialog.close();
    dialog.remove();
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    if (requested) onClose?.();
  }

  function notify(message = '', failed = false) {
    note.textContent = message;
    note.hidden = !message;
    note.classList.toggle('venue-qr-buyer-error', failed);
    if (message) note.scrollIntoView({ block: 'nearest' });
  }

  function render(html) {
    if (!current()) return;
    screen.innerHTML = html;
    notify();
    screen.querySelector('[tabindex="-1"]')?.focus({ preventScroll: true });
  }

  function readPending() {
    let item;
    try {
      const raw = localStorage.getItem(storageKey);
      item = raw ? JSON.parse(raw) : null;
    } catch {
      throw new Error('此瀏覽器暫時無法讀取交易紀錄，請店員協助掃碼。');
    }
    return requestFormat.test(item?.requestId) && ['gift', 'redeem'].includes(item.mode) ? item : null;
  }

  function remember(item) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(item));
    } catch {
      throw new Error('此瀏覽器暫時無法保存交易編號，請店員協助掃碼。');
    }
    pending = item;
  }

  function forget() {
    const previous = readPending();
    if (previous?.requestId === pending?.requestId) localStorage.removeItem(storageKey);
    pending = null;
  }

  async function api(action, payload = {}) {
    if (!current()) throw new Error('登入身分已變更，請重新開啟到店收銀。');
    let response;
    let result;
    try {
      response = await fetch(`${String(base).replace(/\/+$/, '')}/v1/store-venue-qr`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, code, ...payload }),
        signal: AbortSignal.timeout(15000)
      });
      result = await response.json();
    } catch {
      throw new Error('連線暫時無法使用，請稍後再試。');
    }
    if (!current()) throw new Error('登入身分已變更，請重新開啟到店收銀。');
    if (!response.ok || result.success !== true) {
      const error = new Error(messages[result.code] || result.error || '暫時無法完成操作，請稍後再試。');
      error.code = result.code;
      error.data = result.data;
      throw error;
    }
    return result.data;
  }

  function venueIntro() {
    return `<div class="venue-qr-buyer-store"><h3 tabindex="-1">${escapeHtml(venue.shopName)}</h3>
      ${venue.address ? `<p>${escapeHtml(venue.address)}</p>` : ''}</div>`;
  }

  function menu() {
    render(`${venueIntro()}<div class="venue-qr-buyer-actions">
      ${venue.canGift ? button('gift', '領取贈點', 'venue-qr-buyer-primary') : ''}
      ${venue.canRedeem ? button('amount', '消費折抵', 'venue-qr-buyer-primary') : ''}
    </div>${venue.canGift || venue.canRedeem ? '' : '<p>店家目前尚未開放贈點或折抵。</p>'}`);
  }

  function editAmount() {
    render(`${venueIntro()}
      <form data-venue-amount>
        <label for="${selector}-amount">櫃台告知的消費金額（元）</label>
        <input id="${selector}-amount" name="amount" required type="number" inputmode="numeric" step="1" min="1" max="1000000" value="${escapeHtml(amount)}" placeholder="輸入整數金額">
        <p>本店可折抵 ${number(venue.discountPercent)}% 購物金。</p>
        <div class="venue-qr-buyer-actions">${button('menu', '返回')}<button class="venue-qr-buyer-primary" type="submit">試算應付金額</button></div>
      </form>`);
  }

  function review() {
    const shortage = !quote.enough;
    const tooSmall = quote.points < 1;
    render(`${venueIntro()}${pointsSummary(quote)}
      <p>可用購物金 ${number(quote.balance)} 點</p>
      <div class="venue-qr-buyer-actions">${button('amount', '修改金額')}
      ${shortage || tooSmall ? button('reprice', '重新試算') : button('redeem', '確認折抵', 'venue-qr-buyer-primary')}</div>
      ${shortage ? `<p class="venue-qr-buyer-error">還差 ${number(quote.points - quote.balance)} 點，本次無法折抵。</p>` : ''}
      ${tooSmall ? '<p class="venue-qr-buyer-error">此金額尚未達 1 點折抵門檻。</p>' : ''}`);
  }

  function gift() {
    render(`${venueIntro()}<p class="venue-qr-buyer-gift"><strong>${number(venue.giftPoints)} 點</strong><span>到店贈點</span></p>
      <p>送出後，請讓櫃台店員確認。</p>
      <div class="venue-qr-buyer-actions">${button('menu', '返回')}${button('claim', '申請領取', 'venue-qr-buyer-primary')}</div>`);
  }

  function receipt(data = {}, message = '', canResubmit = false) {
    const { status } = data;
    const isGift = pending.mode === 'gift';
    const title = status === 'succeeded' ? (isGift ? '贈點已入帳' : '折抵成功') : status === 'failed' ?
      (isGift ? '本次贈點未完成' : '本次折抵未完成') : isGift && status === 'pending' ?
        '等候店員確認' : '查詢原交易';
    const complete = status === 'succeeded' || status === 'failed';
    render(`<h3 tabindex="-1">${title}</h3>
      ${status === 'succeeded' && !isGift ? pointsSummary(data) + '<p>請向店員出示這筆紀錄並支付現場應付金額。</p>' : ''}
      ${status === 'succeeded' && isGift ? `<p class="venue-qr-buyer-gift"><strong>+${number(data.points)} 點</strong><span>購物金</span></p>` : ''}
      ${isGift && status === 'pending' ? '<p>請向店員出示交易編號，確認後可回到這裡重新查詢。</p>' : ''}
      ${!complete && !(isGift && status === 'pending') ? '<p>請用同一筆交易編號查詢結果。</p>' : ''}
      ${canResubmit && !isGift ? `<p>原申請消費金額 ${money(pending.amount)}</p>` : ''}
      <dl class="venue-qr-buyer-receipt"><dt>交易編號</dt><dd>${escapeHtml(pending.requestId)}</dd></dl>
      <div class="venue-qr-buyer-actions">${complete ? button('done', '返回門市選單') : button('lookup', '重新查詢', 'venue-qr-buyer-primary')}
      ${canResubmit ? button('resubmit', '重送原交易') : ''}</div>`);
    notify(message || data.error || '', status === 'failed');
  }

  async function load() {
    pending = readPending();
    if (pending) {
      await lookup();
      return;
    }
    venue = await api('venue');
    menu();
  }

  async function reprice() {
    const requested = Number(amount);
    if (!Number.isSafeInteger(requested) || requested < 1 || requested > 1000000) {
      throw new Error('請輸入 1 至 1,000,000 元的整數消費金額。');
    }
    quote = await api('quote', { amount: requested });
    review();
  }

  function acceptReceipt(result, requestedMode) {
    if (!requestFormat.test(result?.requestId) || !['pending', 'sending', 'unknown', 'succeeded', 'failed'].includes(result.status)) {
      throw new Error('交易結果仍在查核，請查詢原交易。');
    }
    if (result.requestId !== pending.requestId && requestedMode === 'gift') {
      remember({ requestId: result.requestId, mode: 'gift' });
    } else if (result.requestId !== pending.requestId) {
      throw new Error('回傳的交易編號與原交易不符，請查詢原交易。');
    }
    const redeemNotSent = requestedMode === 'redeem' && result.status === 'pending' &&
      pending.amount === result.amount && Number.isSafeInteger(pending.version);
    receipt(result, '', redeemNotSent);
  }

  async function lookup() {
    try {
      acceptReceipt(await api('receipt', { requestId: pending.requestId }), pending.mode);
    } catch (error) {
      if (!current()) return;
      const notFound = error.code === 'receipt_not_found';
      const resumable = pending.mode === 'gift' || (Number.isSafeInteger(pending.amount) && Number.isSafeInteger(pending.version));
      receipt({}, notFound ? messages.receipt_not_found : '暫時無法查詢，請稍後用原編號再試。', notFound && resumable);
    }
  }

  async function submit(mode) {
    if (mode === 'redeem' && (!quote?.enough || quote.points < 1)) return;
    if (mode === 'gift' && !venue.canGift) return;
    const original = readPending();
    if (original) {
      pending = original;
      await lookup();
      return;
    }
    notify('正在取得手機位置…');
    const location = await currentLocation();
    if (!current()) return;
    const existing = readPending();
    if (existing) {
      pending = existing;
      await lookup();
      return;
    }
    const requestId = crypto.randomUUID();
    const details = mode === 'redeem' ? { amount: quote.amount, version: quote.version } : {};
    remember({ requestId, mode, ...details });
    await send(location);
  }

  async function send(location, retry = false) {
    const { requestId, mode, amount: originalAmount, version } = pending;
    notify('正在送出…');
    try {
      const details = mode === 'redeem' ? { amount: originalAmount, version } : {};
      acceptReceipt(await api(mode === 'gift' ? 'claimGift' : 'redeem', { requestId, location, ...details }), mode);
    } catch (error) {
      if (!current()) return;
      if (!retry && confirmedRejections.has(error.code)) {
        forget();
        if (!venue) {
          render(`<h3 tabindex="-1">本次交易未完成</h3>${button('retry', '回到門市選單')}`);
        } else if (error.code === 'insufficient_points' && quote && Number.isFinite(error.data?.balance)) {
          quote = { ...quote, balance: error.data.balance, enough: false };
          review();
        }
        if (venue && (error.code === 'stale_quote' || error.code === 'invalid_amount')) editAmount();
        notify(error.message, true);
        return;
      }
      receipt({}, confirmedRejections.has(error.code) ? error.message : '交易結果尚待確認，請點「重新查詢」。');
    }
  }

  async function run(work) {
    if (!current() || busy) return;
    busy = true;
    const controls = [...screen.querySelectorAll('button,input')].filter(control => !control.disabled);
    controls.forEach(control => { control.disabled = true; });
    try {
      await work();
    } catch (error) {
      if (current()) notify(error instanceof Error ? error.message : '暫時無法完成操作，請稍後再試。', true);
    } finally {
      controls.forEach(control => { control.disabled = false; });
      busy = false;
    }
  }

  dialog.addEventListener('click', event => {
    const action = event.target.closest('[data-venue-action]')?.dataset.venueAction;
    if (action === 'close') { close(true); return; }
    if (!current() || busy || !action) return;
    const actions = { menu, amount: editAmount, reprice, gift, redeem: () => submit('redeem'),
      claim: () => submit('gift'), lookup, retry: load, resubmit: async () => {
        notify('正在取得手機位置…');
        const location = await currentLocation();
        if (current()) await send(location, true);
      }, done: async () => {
        forget();
        quote = undefined;
        amount = '';
        render(`<h3 tabindex="-1">正在載入門市…</h3>${button('retry', '重新載入')}`);
        await load();
      } };
    if (Object.hasOwn(actions, action)) void run(actions[action]);
  });
  dialog.addEventListener('submit', event => {
    if (!event.target.matches('[data-venue-amount]')) return;
    event.preventDefault();
    amount = event.target.elements.amount.value;
    void run(reprice);
  });
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(true); });
  document.body.append(dialog);
  active = { code, token, dialog, close };
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
  render(`<h3 tabindex="-1">正在載入門市…</h3>${button('retry', '重新載入')}`);
  void run(load);
  return true;
}
