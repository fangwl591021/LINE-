const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const formatNumber = value => Number(value).toLocaleString('zh-TW');
const codePattern = /^[A-Za-z0-9_-]{6,80}$/;
const statusLabels = { pending:'處理中', sending:'處理中', succeeded:'點數異動完成', failed:'未完成', unknown:'結果待查核' };
let active;

function addStylesheet() {
  if (document.getElementById('store-venue-qr-settings-css')) return;
  const link = document.createElement('link');
  link.id = 'store-venue-qr-settings-css';
  link.rel = 'stylesheet';
  link.href = new URL('../../css/store-venue-qr-settings.css?v=1', import.meta.url).href;
  document.head.append(link);
}

async function qrImage(url) {
  const { default: qrcode } = await import('../vendor/qrcode-generator-2.0.4.mjs');
  const qr = qrcode(0, 'M');
  qr.addData(url, 'Byte');
  qr.make();
  const canvas = document.createElement('canvas');
  const scale = 14;
  canvas.width = canvas.height = (qr.getModuleCount() + 8) * scale;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.translate(4 * scale, 4 * scale);
  qr.renderTo2dContext(context, scale);
  return canvas.toDataURL('image/png');
}

function coordinatePair(form) {
  const lat = form.elements.latitude;
  const lng = form.elements.longitude;
  if (!lat.value || !lng.value || !lat.validity.valid || !lng.validity.valid) return null;
  return [lat.valueAsNumber, lng.valueAsNumber];
}

async function printVenueQr(shopName, publicUrl, imageData) {
  document.querySelector('.venue-qr-print')?.remove();
  const section = document.createElement('section');
  section.className = 'venue-qr-print';
  section.innerHTML = `<h1>${escape(shopName)}</h1><p>掃碼開啟點數通到店收銀</p><img alt="到店收銀 QR 碼" src="${imageData}"><p>${escape(publicUrl)}</p>`;
  document.body.append(section);
  window.addEventListener('afterprint', () => section.remove(), {once:true});
  try {
    await section.querySelector('img').decode();
    window.print();
  } catch (error) {
    section.remove();
    throw error;
  }
}

export function openStoreVenueQrSettings({ base, root, isCurrent, opener }) {
  if (active?.open && active.isConnected) return;
  const token = window.liff?.getAccessToken?.();
  if (!token || !isCurrent()) throw Error('請先用店家 LINE 帳號登入');
  addStylesheet();
  const dialog = document.createElement('dialog');
  active = dialog;
  dialog.className = 'venue-qr-settings';
  dialog.setAttribute('aria-labelledby', 'venue-qr-settings-title');
  dialog.innerHTML = `<header class="venue-qr-header"><h2 id="venue-qr-settings-title">到店收銀 QR</h2><button type="button" data-venue-close aria-label="關閉到店收銀設定">關閉 ×</button></header>
    <div class="venue-qr-scroll"><p role="alert" data-venue-error></p><section data-venue-config></section><section data-venue-receipts hidden></section></div>`;
  const config = dialog.querySelector('[data-venue-config]');
  const receipts = dialog.querySelector('[data-venue-receipts]');
  const errorBox = dialog.querySelector('[data-venue-error]');
  let venue, qr, publicUrl, saving = false, receiptVersion = 0, updatingReceipt = false;
  const current = () => dialog.open && dialog.isConnected && isCurrent() && token === window.liff?.getAccessToken?.();

  async function request(action, payload = {}) {
    if (!current()) throw Error('已離開到店收銀設定');
    const response = await fetch(`${String(base).replace(/\/+$/, '')}/v1/store-venue-qr`, {
      method:'POST', cache:'no-store', signal:AbortSignal.timeout(15000),
      headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
      body:JSON.stringify({action,...payload})
    });
    const result = await response.json().catch(() => null);
    if (!current()) throw Error('已離開到店收銀設定');
    if (!response.ok || result?.success !== true) throw Error(result?.error || '到店收銀暫時無法使用，請重試');
    return result.data;
  }

  function showError(error) {
    if (!current()) return;
    errorBox.textContent = ['TimeoutError','AbortError'].includes(error?.name)
      ? '連線逾時，請重新整理確認原操作結果。'
      : error?.message || '到店收銀暫時無法使用';
    errorBox.scrollIntoView({block:'nearest'});
  }

  async function loadQr(savedCode, preview) {
    const nextUrl = `https://shop.smartmenu.tw/q/${savedCode}`;
    try {
      const image = await qrImage(nextUrl);
      if (!current() || !preview.isConnected || venue?.code !== savedCode) return;
      qr = image;
      publicUrl = nextUrl;
      preview.innerHTML = `<img alt="${escape(venue.shopName)} 到店收銀 QR 碼" src="${image}">
        <a class="venue-qr-public-link" href="${nextUrl}" target="_blank" rel="noopener noreferrer">${nextUrl}</a>
        <div class="venue-qr-actions"><a class="venue-qr-button" href="${image}" download="點數通-到店收銀-${savedCode}.png">下載 PNG</a><button type="button" data-venue-command="print">列印 QR</button></div>`;
    } catch {
      if (current() && preview.isConnected) preview.innerHTML = '<p role="status">QR 碼暫時無法產生。</p><button type="button" data-venue-command="retry-qr">重新產生 QR</button>';
    }
  }

  function renderSettings(saved, notice = '') {
    venue = saved;
    qr = publicUrl = '';
    const hasCode = codePattern.test(venue.code || '');
    const giftEnabled = Number(venue.giftPoints) > 0;
    config.innerHTML = `<p class="venue-qr-shop"><strong>${escape(venue.shopName)}</strong> <span>${venue.enabled ? '收銀已啟用' : '收銀未啟用'}</span></p>
      ${notice ? `<p class="venue-qr-success" role="status">${escape(notice)}</p>` : ''}
      ${venue.storeActive === false ? '<p>請先公開店面，再啟用到店收銀。</p>' : ''}
      <form data-venue-form><fieldset>
        <label>門市地址（選填）<input name="address" maxlength="200" autocomplete="street-address" value="${escape(venue.address)}"></label>
        <div class="venue-qr-coordinate-grid">
          <label>緯度<input name="latitude" type="number" inputmode="decimal" min="-90" max="90" step="any" value="${escape(venue.latitude)}"></label>
          <label>經度<input name="longitude" type="number" inputmode="decimal" min="-180" max="180" step="any" value="${escape(venue.longitude)}"></label>
        </div>
        <div class="venue-qr-actions"><button type="button" data-venue-command="locate">使用目前位置</button><a class="venue-qr-button" data-venue-map target="_blank" rel="noopener noreferrer" hidden>在地圖核對定位</a></div>
        <p role="status" data-venue-location></p>
        <div class="venue-qr-coordinate-grid">
          <label>掃碼距離（公尺）<input name="radius" type="number" inputmode="numeric" min="30" max="300" step="1" required value="${escape(venue.radius ?? 100)}"></label>
          ${venue.canRedeem ? `<label>折抵比例（%，0 為停用）<input name="discountPercent" type="number" inputmode="numeric" min="0" max="100" step="1" required value="${escape(venue.discountPercent ?? 10)}"></label>` : ''}
        </div>
        ${venue.canGift ? `<label class="venue-qr-check"><input name="giftEnabled" type="checkbox" ${giftEnabled ? 'checked' : ''}> 開放顧客申請贈點</label>
          <label data-venue-gift ${giftEnabled ? '' : 'hidden'}>每次贈點數<input name="giftPoints" type="number" min="1" max="1000000" inputmode="numeric" step="1" required ${giftEnabled ? '' : 'disabled'} value="${giftEnabled ? escape(venue.giftPoints) : ''}"></label>` : ''}
        <label class="venue-qr-check"><input name="enabled" type="checkbox" ${venue.enabled ? 'checked' : ''}> 啟用店家到店收銀</label>
        <button class="venue-qr-primary" type="submit">儲存設定</button>
      </fieldset></form>
      ${hasCode ? `<section class="venue-qr-card" aria-label="可列印 QR"><h3>門市專屬 QR 碼</h3><div data-venue-preview><p role="status">正在產生 QR 碼…</p></div></section>` : ''}`;
    const form = config.querySelector('[data-venue-form]');
    updateMap(form);
    if (hasCode) void loadQr(venue.code, config.querySelector('[data-venue-preview]'));
  }

  function updateMap(form) {
    const link = form.querySelector('[data-venue-map]');
    const pair = coordinatePair(form);
    link.hidden = !pair;
    if (pair) link.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pair.join(','))}`;
    else link.removeAttribute('href');
  }

  async function locate(button) {
    const form = button.form;
    const message = form.querySelector('[data-venue-location]');
    if (!navigator.geolocation) {
      message.textContent = '目前的瀏覽器無法取用定位，請填入門市座標並開啟地圖核對。';
      return;
    }
    button.disabled = true;
    message.textContent = '定位中，請允許讀取目前位置…';
    try {
      const position = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject,
        {enableHighAccuracy:true,maximumAge:0,timeout:10000}));
      if (!current() || !form.isConnected) return;
      const {latitude, longitude, accuracy} = position.coords;
      if (![latitude, longitude, accuracy].every(Number.isFinite) || accuracy > 50) {
        message.textContent = '目前定位精度不足。可移到門口重新定位，或填入精確的門市座標。';
        return;
      }
      form.elements.latitude.value = latitude.toFixed(6);
      form.elements.longitude.value = longitude.toFixed(6);
      updateMap(form);
      message.textContent = `定位精度約 ${Math.ceil(accuracy)} 公尺，請在地圖核對門市位置。`;
    } catch {
      if (current() && form.isConnected) message.textContent = '無法取得目前位置，請開啟定位權限或填入門市座標。';
    } finally {
      button.disabled = false;
    }
  }

  async function loadReceipts() {
    if (!current()) return;
    const version = ++receiptVersion;
    receipts.hidden = false;
    if (!receipts.childElementCount) receipts.innerHTML = '<p role="status">載入交易紀錄中…</p>';
    try {
      const data = await request('merchantList');
      if (version !== receiptVersion || !current()) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      receipts.innerHTML = `<div class="venue-qr-receipts-head"><h3>到店交易紀錄</h3><button type="button" data-venue-command="refresh">重新整理</button></div>
        ${items.length ? `<ul>${items.map(item => {
          const gift = item.mode === 'reward';
          const pendingGift = gift && item.status === 'pending';
          const hasRequest = typeof item.requestId === 'string' && item.requestId.length > 0;
          const canApprove = hasRequest && pendingGift && venue?.canGift;
          const canCheck = hasRequest && ['sending','unknown'].includes(item.status);
          const time = new Date(item.createdAt);
          return `<li><div><strong>${escape(item.customerName || '到店會員')}</strong> <span>${escape(pendingGift ? '待店家確認' : statusLabels[item.status] || '待查詢')}</span></div>
            <p>${gift ? `贈送 ${formatNumber(item.points)} 點` : `消費 NT$ ${formatNumber(item.amount)} ・折抵 ${formatNumber(item.points)} 點 ・現場應收 NT$ ${formatNumber(item.payableAmount)}`}</p>
            ${Number.isFinite(time.getTime()) ? `<time>${escape(time.toLocaleString('zh-TW', {timeZone:'Asia/Taipei'}))}</time>` : ''}
            ${canApprove ? `<button type="button" class="venue-qr-primary" data-venue-command="approve" data-request-id="${escape(item.requestId)}">確認贈 ${formatNumber(item.points)} 點</button>` : ''}
            ${canCheck ? `<button type="button" data-venue-command="check-receipt" data-request-id="${escape(item.requestId)}">查詢原交易</button>` : ''}</li>`;
        }).join('')}</ul>` : '<p>目前沒有到店交易。</p>'}`;
    } catch (error) {
      if (version !== receiptVersion || !current()) return;
      if (!receipts.querySelector('[data-venue-command="refresh"]')) {
        receipts.innerHTML = '<p role="status">暫時無法讀取到店交易。</p><button type="button" data-venue-command="refresh">重新整理</button>';
      }
      showError(error);
    }
  }

  async function loadSettings() {
    config.innerHTML = '<p role="status">載入門市設定中…</p>';
    try {
      renderSettings(await request('settings'));
      if (venue.code) void loadReceipts();
    } catch (error) {
      if (current()) config.innerHTML = '<button type="button" data-venue-command="load">重新載入設定</button>';
      showError(error);
    }
  }

  dialog.addEventListener('change', event => {
    if (event.target.name === 'giftEnabled') {
      const field = event.target.form.elements.giftPoints;
      field.disabled = !event.target.checked;
      field.closest('label').hidden = field.disabled;
    }
  });
  dialog.addEventListener('input', event => {
    if (['latitude','longitude'].includes(event.target.name)) updateMap(event.target.form);
  });
  dialog.addEventListener('submit', async event => {
    const form = event.target;
    if (!form.matches('[data-venue-form]')) return;
    event.preventDefault();
    if (!current() || saving) return;
    errorBox.textContent = '';
    const fields = form.elements;
    const pair = coordinatePair(form);
    const enabled = fields.enabled.checked;
    if (!pair && (enabled || fields.latitude.value || fields.longitude.value)) {
      showError(Error('請先確認門市的緯度和經度。'));
      return;
    }
    const giftPoints = fields.giftEnabled?.checked ? fields.giftPoints.valueAsNumber : 0;
    const discountPercent = fields.discountPercent?.valueAsNumber ?? 0;
    if (enabled && !giftPoints && !discountPercent) {
      showError(Error('請先設定折抵比例或開放贈點。'));
      return;
    }
    const fieldset = form.querySelector('fieldset');
    fieldset.disabled = saving = true;
    try {
      const saved = await request('save', {
        address:fields.address.value.trim(), latitude:pair?.[0] ?? null, longitude:pair?.[1] ?? null,
        radius:fields.radius.valueAsNumber, discountPercent, giftPoints, enabled, version:venue.version ?? 0
      });
      renderSettings(saved, '已儲存門市設定。');
      if (venue.code) void loadReceipts();
    } catch (error) {
      showError(error);
    } finally {
      saving = fieldset.disabled = false;
    }
  });

  dialog.addEventListener('click', async event => {
    if (event.target.closest('[data-venue-close]')) { dialog.close(); return; }
    const button = event.target.closest('[data-venue-command]');
    if (!button || !current()) return;
    errorBox.textContent = '';
    switch (button.dataset.venueCommand) {
      case 'load': await loadSettings(); break;
      case 'locate': await locate(button); break;
      case 'refresh': await loadReceipts(); break;
      case 'retry-qr': await loadQr(venue.code, config.querySelector('[data-venue-preview]')); break;
      case 'print':
        if (qr && publicUrl) await printVenueQr(venue.shopName, publicUrl, qr).catch(() => showError(Error('無法開啟列印，請下載 PNG 後列印。')));
        break;
      case 'approve':
      case 'check-receipt':
        if (updatingReceipt) return;
        updatingReceipt = button.disabled = true;
        try { await request(button.dataset.venueCommand === 'approve' ? 'approveGift' : 'merchantReceipt', {requestId:button.dataset.requestId}); }
        catch (error) { showError(error); }
        finally {
          await loadReceipts();
          updatingReceipt = button.disabled = false;
        }
        break;
    }
  });
  dialog.addEventListener('close', () => {
    if (active === dialog) active = null;
    dialog.remove();
    if (opener?.isConnected) opener.focus({preventScroll:true});
  }, {once:true});
  root.append(dialog);
  dialog.showModal();
  void loadSettings();
}
