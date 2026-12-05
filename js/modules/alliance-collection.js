const pageSize = 20;
const modes = [['latest','最新收藏'],['match','配對排名']];

function element(tag, value, className) {
  const node = document.createElement(tag);
  if (value) node.textContent = value;
  if (className) node.className = className;
  return node;
}

function button(label, handler) {
  const node = element('button',label);
  node.type = 'button';
  node.onclick = handler;
  return node;
}

function appendDetails(target, row) {
  try {
    const url = new URL(row.image);
    if (url.protocol === 'https:' && !url.username && !url.password) {
      const image = element('img');
      image.alt = `${row.name}的收藏名片`;
      image.referrerPolicy = 'no-referrer';
      image.loading = 'lazy';
      image.addEventListener('error',() => image.remove(),{once:true});
      image.src = url.href;
      target.append(image);
    }
  } catch { /* Older text-only collections have no image. */ }
  const fields = element('dl');
  for (const [label,value] of [['服務項目',row.services],['手機',row.mobile],['電話',row.phone],['Email',row.email],['配對說明',row.reason]]) {
    if (value) fields.append(element('dt',label),element('dd',value));
  }
  if (fields.children.length) target.append(fields);
  if (!target.children.length) target.append(element('p','這張名片沒有其他資料。'));
}

function collectionCard(row,isCurrent) {
  const entry = element('details','','market-collection-card');
  const summary = element('summary'),identity = element('span');
  identity.append(element('strong',row.name));
  if (row.business) identity.append(element('small',row.business));
  const meta = element('span','','market-collection-meta');
  if (row.date) meta.append(element('small',row.date));
  meta.append(element('strong',row.score === null ? '尚無分數' : `${row.score}%`));
  if (row.score !== null) meta.append(element('small',row.scoreLabel));
  summary.append(identity,meta);
  const details = element('div','','market-collection-item-detail');
  entry.append(summary,details);
  entry.addEventListener('toggle',() => {
    if (entry.open && isCurrent() && !details.hasChildNodes()) appendDetails(details,row);
  });
  return entry;
}

export function mountAllianceCollection(body,{mode = 'latest',isCurrent}) {
  let cards, visibleCount = 0;
  const controls = element('div','','market-filters');
  controls.setAttribute('role','group');
  controls.setAttribute('aria-label','收藏名片排序');
  const status = element('p');
  status.setAttribute('role','status');
  const list = element('div','','market-collection-list');
  const more = button('載入更多名片',() => render(true));
  const buttons = modes.map(([id,label]) => button(label,() => select(id)));
  controls.append(...buttons);
  body.replaceChildren(controls,status,list,more);

  function render(append = false) {
    if (!isCurrent() || !cards) return;
    const rows = window.getAllianceCollectionRows(cards,mode);
    if (!append) {
      list.replaceChildren();
      visibleCount = 0;
      body.scrollTop = 0;
    }
    const start = visibleCount;
    list.append(...rows.slice(visibleCount,visibleCount+pageSize).map(row => collectionCard(row,isCurrent)));
    visibleCount = list.children.length;
    status.textContent = rows.length ? '' : '目前沒有收藏名片。';
    more.hidden = visibleCount >= rows.length;
    if (append) list.children[start]?.querySelector('summary')?.focus();
  }

  function select(next) {
    if (!isCurrent()) return;
    mode = next;
    buttons.forEach((node,index) => node.setAttribute('aria-pressed',String(modes[index][0]===mode)));
    render();
  }

  async function load() {
    if (!isCurrent()) return;
    more.hidden = true;
    status.textContent = '載入收藏名片中…';
    try {
      const response = await window.readCollectedMatchCards();
      if (!isCurrent()) return;
      const items = Array.isArray(response) ? response : response?.data;
      if (response?.success === false || response?.error || !Array.isArray(items)) throw Error();
      cards = items;
      render();
    } catch {
      if (!isCurrent()) return;
      status.textContent = '收藏名片暫時無法載入。';
      status.append(button('重新載入',load));
    }
  }

  select(mode);
  void load();
}
