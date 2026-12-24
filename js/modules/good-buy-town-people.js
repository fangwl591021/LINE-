import { createChatClient } from './member-chat.js?v=20';

const cafe = new URL('../../assets/good-buy-town-cafe.webp', import.meta.url).href;
const workerUrl = () => window.Config?.WORKER_URL || window.WORKER_URL;

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function control(label, onClick, className) {
  const button = node('button', label, className);
  button.type = 'button';
  button.onclick = () => onClick(button);
  return button;
}

function photo(person) {
  const portrait = node('span', Array.from(person.name)[0], 'gbt-avatar');
  portrait.setAttribute('aria-hidden', 'true');
  try {
    const url = new URL(person.avatarUrl);
    if (url.protocol === 'https:' && !url.username && !url.password) {
      const image = node('img');
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.referrerPolicy = 'no-referrer';
      image.addEventListener('error', () => image.remove(), { once: true });
      image.src = url.href;
      portrait.append(image);
    }
  } catch { /* Names provide the initials when a member has no public image. */ }
  return portrait;
}

function profileCard(person, onCard, onChat) {
  const profile = node('article', '', 'gbt-profile');
  const identity = node('div', '', 'gbt-person');
  const copy = node('div', '', 'gbt-profile-copy');
  copy.append(node('h3', person.name));
  const subtitle = [person.company, person.title].filter(Boolean).join('・');
  if (subtitle) copy.append(node('p', subtitle));
  if (person.shopId) {
    const tags = node('div', '', 'gbt-tags');
    tags.append(node('span', '已開店', 'gbt-tag'));
    copy.append(tags);
  }
  identity.append(photo(person), copy);
  const actions = node('div', '', 'gbt-actions');
  const card = control('看名片', opener => onCard(person, opener));
  card.setAttribute('aria-haspopup', 'dialog');
  actions.append(card, control('站內私訊', opener => onChat(person, opener), 'gbt-filled'));
  profile.append(identity);
  if (person.reason) profile.append(node('p', person.reason, 'gbt-partner-reason'));
  profile.append(actions);
  return profile;
}

async function findPartners(client, query) {
  const result = await client.request('/market/partners', { query });
  if (!Array.isArray(result.items)) throw new Error('合作名單暫時無法讀取。');
  const items = await Promise.all(result.items.slice(0, 5).map(async ({handle, reason}) => {
    if (typeof handle !== 'string' || !handle) return null;
    try {
      const { card } = await client.request('/market/card?' + new URLSearchParams({ handle }));
      if (typeof card?.name !== 'string' || !card.name.trim()) return null;
      return {handle, name:card.name, company:card.companyName, title:card.title, reason};
    } catch (error) {
      if (error.status !== 404) throw error;
      return null;
    }
  }));
  return {items:items.filter(Boolean), limited:result.limited === true};
}

export function mountTownPeople(panel, { signal, isCurrent, openChat, openCollection, openPublicCard, partnerMode = false }) {
  const active = () => panel.isConnected && !signal?.aborted && isCurrent();
  const title = partnerMode ? '找合作夥伴' : '鄰里交流站';
  const hero = node('div', '', 'gbt-people-hero');
  const art = node('img');
  art.src = cafe;
  art.alt = '';
  art.decoding = 'async';
  const heroCopy = node('div', '', 'gbt-people-hero-copy');
  heroCopy.append(node('h2', title), node('p', partnerMode ? '填寫合作需求，從公開名片尋找夥伴。' : '找在地夥伴，交換名片、聊合作。'));
  hero.append(art, heroCopy);

  const form = node('form', '', 'gbt-search');
  form.setAttribute('role', 'search');
  const input = node('input');
  input.type = 'search';
  input.placeholder = partnerMode ? '例如找烘焙店合辦活動' : '搜尋姓名、店名或專長';
  input.setAttribute('aria-label', partnerMode ? '合作需求' : '姓名、店名或專長');
  input.maxLength = partnerMode ? 300 : 60;
  input.required = partnerMode;
  const submit = node('button', '搜尋');
  submit.type = 'submit';
  form.append(input, submit);

  const tabs = node('div', '', 'gbt-segmented');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', '名片來源');
  const publicTab = control('公開名片', () => { if (active()) void load(true); });
  publicTab.setAttribute('aria-pressed', 'true');
  const collection = control('我的收藏', opener => { if (active()) openCollection(opener); });
  collection.setAttribute('aria-haspopup', 'dialog');
  tabs.append(publicTab, collection);

  const status = node('p', '', 'gbt-status');
  status.setAttribute('role', 'status');
  const profiles = node('div', '', 'gbt-profile-list');
  const more = control('載入更多', () => load(false), 'gbt-more');
  more.hidden = true;
  panel.replaceChildren(hero, form, ...(!partnerMode ? [tabs] : []), status, profiles, more);

  let client, generation = 0, cursor = '', query = '', loading = false;
  signal?.addEventListener('abort', () => client?.close(), { once: true });

  async function load(reset) {
    if (!active() || (!reset && (loading || !cursor))) return;
    const ticket = ++generation;
    const current = () => active() && generation === ticket;
    client?.close();
    if (reset) {
      query = input.value.trim();
      cursor = '';
      profiles.replaceChildren();
    }
    loading = true;
    more.hidden = true;
    status.textContent = partnerMode ? '正在尋找符合需求的合作夥伴…' : '載入公開名片中…';
    try {
      const base = workerUrl();
      if (!base) throw new Error('公開名片服務暫時無法開啟。');
      client = createChatClient({ base, isCurrent:current });
      const params = new URLSearchParams();
      if (query) params.set('q', query);
      if (cursor) params.set('after', cursor);
      const data = partnerMode ? await findPartners(client, query) : await client.request('/market?' + params);
      if (!current()) return;
      if (!Array.isArray(data.items)) throw new Error('公開名片暫時無法讀取。');
      const items = data.items.filter(person => typeof person?.handle === 'string' && person.handle && typeof person.name === 'string' && person.name.trim());
      profiles.append(...items.map(person => profileCard(person,
        (target, opener) => { if (active()) openPublicCard(target, opener); },
        (target, opener) => { if (active()) openChat(target, opener); }
      )));
      cursor = !partnerMode && typeof data.next === 'string' ? data.next : '';
      more.hidden = !cursor;
      status.textContent = profiles.children.length ? '' : partnerMode && data.limited ? '本次搜尋範圍內沒有符合需求的公開名片。' : '沒有符合條件的公開名片。';
    } catch (error) {
      if (current()) {
        status.textContent = error.message || '暫時無法讀取公開名片。';
        status.append(control('重新載入', () => load(reset)));
      }
    } finally {
      if (current()) loading = false;
    }
  }

  form.onsubmit = event => {
    event.preventDefault();
    if (partnerMode && !input.value.trim()) return;
    void load(true);
  };
  if (partnerMode) status.textContent = '輸入想找的產業、專長或合作需求。';
  else void load(true);
}
