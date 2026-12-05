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

function collectionCard(row,isCurrent,openCard) {
  const entry = element('div','','market-collection-card');
  const summary = button('',() => { if (isCurrent()) openCard(row.card,summary); });
  summary.className = 'market-collection-open';
  summary.setAttribute('aria-haspopup','dialog');
  const identity = element('span');
  identity.append(element('strong',row.name));
  if (row.business) identity.append(element('small',row.business));
  const meta = element('span','','market-collection-meta');
  if (row.date) meta.append(element('small',row.date));
  summary.append(identity);
  if (row.score === null) {
    meta.append(element('small','尚無分數'));
  } else {
    const score = button('',() => { if (isCurrent()) window.showAllianceCollectionMatch(row.card); });
    score.setAttribute('aria-haspopup','dialog');
    score.setAttribute('aria-label',`${row.name}的配對說明，${row.score}%`);
    score.append(element('strong',`${row.score}%`),element('small',row.scoreLabel));
    meta.append(score);
  }
  entry.append(summary,meta);
  return entry;
}

export function mountAllianceCollection(body,{mode = 'latest',isCurrent,openCard}) {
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
    list.append(...rows.slice(visibleCount,visibleCount+pageSize).map(renderCard));
    visibleCount = list.children.length;
    status.textContent = rows.length ? '' : '目前沒有收藏名片。';
    more.hidden = visibleCount >= rows.length;
    if (append) list.children[start]?.querySelector('.market-collection-open')?.focus();
  }

  function renderCard(row) {
    return collectionCard(row,isCurrent,(card,opener) => {
      let selected = card, deleted = false;
      openCard(card,opener,{
        onCard(updated) {
          const index = cards.indexOf(selected);
          if (index !== -1) cards[index] = updated;
          selected = updated;
        },
        onDelete() {
          cards = cards.filter(item => item !== selected);
          deleted = true;
        },
        onClose() {
          const entry = opener.parentElement;
          if (deleted) {
            const next = entry.nextElementSibling || entry.previousElementSibling;
            entry.remove();
            visibleCount = list.children.length;
            if (!visibleCount) status.textContent = '目前沒有收藏名片。';
            (next?.querySelector('.market-collection-open') || (more.hidden ? buttons.find(node => node.getAttribute('aria-pressed') === 'true') : more))?.focus({preventScroll:true});
          } else {
            const updated = window.getAllianceCollectionRows([selected],mode)[0];
            if (!updated) return;
            const replacement = renderCard(updated);
            entry.replaceWith(replacement);
            replacement.querySelector('.market-collection-open').focus({preventScroll:true});
          }
        }
      });
    });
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
