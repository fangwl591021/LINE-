const industries = new Map([
  ['行銷影像', /行銷|短影音|影像|拍攝|剪輯|設計|廣告/],
  ['餐飲食品', /餐飲|餐廳|食品|食材|甜點|茶點|咖啡/],
  ['零售通路', /零售|通路|電商|團購|採購|禮盒/],
  ['科技服務', /科技|軟體|網站|系統|自動化|線上預約|\bAI\b/i],
  ['教育培訓', /教育|課程|培訓|內訓|講師|工作坊/],
  ['美業健康', /美業|美容|美髮|保健|健康|照護/],
  ['活動場地', /場地|展覽|展場|會議|策展/]
]);
const regions = ['基隆','台北','新北','桃園','新竹','苗栗','台中','彰化','南投','雲林','嘉義','台南','高雄','屏東','宜蘭','花蓮','台東','澎湖','金門','連江','線上'];

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(text, onClick, className) {
  const control = node('button', text, className);
  control.type = 'button';
  control.onclick = onClick;
  return control;
}

function normalize(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase().replaceAll('臺', '台');
}

function isCooperationPost(post) {
  return typeof post?.postHandle === 'string' && post.postHandle.trim() &&
    post.isHidden === false && Array.isArray(post.contactTags) && post.contactTags.includes('合作邀約');
}

function decorate(post) {
  const content = normalize(`${post.title || ''} ${post.excerpt || ''}`);
  const postIndustries = [...industries].filter(([, terms]) => terms.test(content)).map(([label]) => label);
  const postRegions = regions.filter(region => content.includes(region));
  return { post, content, postIndustries, postRegions };
}

export function mountCooperationHall(panel, { detail, getClient }) {
  panel.innerHTML = `
    <form class="market-search market-cooperation-search">
      <input type="search" maxlength="80" aria-label="搜尋合作邀約" placeholder="搜尋合作、產業或店家"><button>搜尋</button>
    </form>
    <div class="market-cooperation-filters">
      <select aria-label="產業"><option value="">全部產業</option></select>
      <select aria-label="地區"><option value="">全部地區</option></select>
    </div>
    <p class="market-cooperation-note">產業與地區依貼文標題和摘要篩選。</p>
    <div class="market-cooperation-heading"><h3>近期合作邀約</h3><button type="button" data-refresh>重新整理</button></div>
    <p class="market-cooperation-status" role="status"></p><div class="market-results"></div>`;
  const search = panel.querySelector('input');
  const [industry, region] = panel.querySelectorAll('select');
  for (const label of industries.keys()) industry.add(new Option(label, label));
  for (const label of regions) region.add(new Option(label, label));
  const refresh = panel.querySelector('[data-refresh]');
  const status = panel.querySelector('[role="status"]');
  const cards = panel.querySelector('.market-results');
  const sending = new Set();
  let entries = [], generation = 0, session, network, ready = false;

  function current(ticket) {
    return ticket === generation && !panel.hidden && network === window.currentNetworkId && session?.current();
  }

  function card({ post, postIndustries, postRegions }) {
    const article = node('article', '', 'market-person market-cooperation-card');
    const meta = node('div', '', 'market-cooperation-meta');
    meta.append(node('span', postIndustries.join('・') || '合作邀約'), node('span', postRegions.join('・')));
    const actions = node('div', '', 'market-cooperation-actions');
    if (post.canEdit) {
      actions.append(button('查看邀約', event => openPost(post, 'read', event.currentTarget)));
    } else {
      actions.append(
        button('我能幫忙', event => openPost(post, 'offer', event.currentTarget), 'market-primary'),
        button('我認識適合的人', event => openPost(post, 'refer', event.currentTarget))
      );
    }
    article.append(meta, node('h3', post.title), node('p', post.excerpt), node('small', post.author?.name || '會員'), actions);
    return article;
  }

  function render() {
    if (!ready || !current(generation)) return;
    const terms = normalize(search.value).trim().split(/\s+/).filter(Boolean);
    const visible = entries.filter(({ post, content, postIndustries, postRegions }) => {
      const searchable = `${content} ${normalize(post.author?.name)} ${postIndustries.join(' ')}`;
      return (!industry.value || postIndustries.includes(industry.value)) &&
        (!region.value || postRegions.includes(region.value)) && terms.every(term => searchable.includes(term));
    });
    cards.replaceChildren(...visible.map(card));
    status.textContent = visible.length ? `顯示 ${visible.length} 則近期合作邀約` : '目前這批貼文沒有符合條件的合作邀約。';
    if (!visible.length && (terms.length || industry.value || region.value)) {
      cards.append(button('清除篩選', () => { search.value = industry.value = region.value = ''; render(); search.focus(); }));
    }
  }

  async function load() {
    const ticket = ++generation;
    cards.replaceChildren();
    ready = false;
    refresh.disabled = true;
    status.textContent = '正在讀取近期合作邀約…';
    try {
      session = getClient();
      network = window.currentNetworkId;
      const result = await window.fetchAPI('listExchangeZonePosts', { limit:50, ownOnly:false }, true);
      if (!current(ticket)) return;
      if (result?.success !== true || !Array.isArray(result.posts)) throw Error(result?.error || '合作邀約暫時無法載入。');
      entries = result.posts.filter(isCooperationPost).map(decorate);
      ready = true;
      render();
    } catch (error) {
      if (ticket === generation && !panel.hidden && (!session || session.current())) status.textContent = error.message || '合作邀約暫時無法載入。';
    } finally {
      if (ticket === generation) refresh.disabled = false;
    }
  }

  async function openPost(post, intent, opener) {
    if (!current(generation)) return;
    const ticket = generation;
    const title = intent === 'read' ? '合作邀約' : intent === 'refer' ? '引薦合作夥伴' : '聯絡店家';
    const { box, body } = detail(title, '×', { kind:'cooperation', opener });
    const message = node('p', '正在讀取邀約…', 'market-cooperation-status');
    message.setAttribute('role', 'status');
    body.append(message);
    const active = () => box.open && current(ticket);
    try {
      const result = await window.fetchAPI('getExchangeZonePost', { postHandle:post.postHandle }, true);
      if (!active()) return;
      const fresh = result?.post;
      if (result?.success !== true || !isCooperationPost(fresh) || fresh.postHandle !== post.postHandle) {
        throw Error(result?.error || '這則邀約目前無法查看。');
      }
      const full = node('section', '', 'market-cooperation-context');
      full.append(node('h4', fresh.title), node('small', fresh.author?.name || '會員'), node('p', fresh.body || fresh.excerpt));
      body.prepend(full);
      message.textContent = '';
      if (intent === 'read' || fresh.canEdit) return;
      const form = node('form', '', 'market-cooperation-letter');
      const subjectLabel = node('label', '主旨');
      const subject = node('input');
      subject.required = true;
      subject.maxLength = 120;
      subject.value = intent === 'refer' ? `想引薦夥伴給「${fresh.title}」` : `對「${fresh.title}」有興趣`;
      subjectLabel.append(subject);
      const bodyLabel = node('label', '站內信');
      const input = node('textarea');
      input.required = true;
      input.maxLength = 2000;
      input.rows = 4;
      input.value = intent === 'refer'
        ? `你好，我看到你刊登的「${fresh.title}」。我認識可能合適的夥伴，等對方同意後，可以幫你們介紹。`
        : `你好，我對你刊登的「${fresh.title}」有興趣，想聊聊我可以怎麼協助。`;
      bodyLabel.append(input);
      const send = node('button', '免費送出訊息', 'market-primary');
      form.append(subjectLabel, bodyLabel, send, message);
      body.append(form);
      form.onsubmit = async event => {
        event.preventDefault();
        const handle = fresh.postHandle;
        if (!active() || sending.has(handle) || send.disabled) return;
        if (!subject.value.trim() || !input.value.trim()) { message.textContent = '請填寫主旨和站內信內容。'; return; }
        if (typeof window.sendInboxExchangeLetter !== 'function') { message.textContent = '站內信暫時未就緒，請重新開啟。'; return; }
        sending.add(handle);
        send.disabled = subject.readOnly = input.readOnly = true;
        message.textContent = '正在送出站內信…';
        try {
          await window.sendInboxExchangeLetter(handle, { title:subject.value.trim(), body:input.value.trim() });
          if (active()) message.textContent = '站內信已送出，可到收件夾的寄件紀錄查看。';
        } catch (error) {
          if (!active()) return;
          const reason = error.message || '站內信暫時無法送出。';
          const uncertain = /逾時|連線|網路|回應格式|結果待確認|Failed to fetch/i.test(reason);
          message.textContent = uncertain ? `${reason}。請先到收件夾確認寄件紀錄。` : reason;
          send.disabled = uncertain;
          subject.readOnly = input.readOnly = false;
        } finally { sending.delete(handle); }
      };
    } catch (error) {
      if (active()) message.textContent = error.message || '這則邀約暫時無法載入。';
    }
  }

  panel.querySelector('form').onsubmit = event => { event.preventDefault(); render(); };
  search.oninput = () => { if (!search.value) render(); };
  industry.onchange = region.onchange = render;
  refresh.onclick = load;
  return {
    open() { panel.hidden = false; return load(); },
    close() { generation++; ready = false; entries = []; cards.replaceChildren(); panel.hidden = true; },
    reset() { search.value = industry.value = region.value = ''; }
  };
}
