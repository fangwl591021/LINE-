const numberFormat = new Intl.NumberFormat('zh-TW');

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

export function mountInviteLeaderboard(panel, getAccess, session) {
  panel.classList.add('invite-leaderboard');
  const heading = node('div','','invite-leaderboard-heading');
  heading.append(node('h3','邀約加入排行榜'),node('span','累計成功邀約'));
  const personal = node('p','','invite-leaderboard-personal');
  const ownCount = node('strong');
  personal.append(node('span','我的成功邀約'),ownCount);
  personal.hidden = true;
  const status = node('p','排行榜載入中…','invite-leaderboard-status');
  status.setAttribute('role','status');
  const list = node('ol');
  list.setAttribute('aria-label','邀約加入排名');
  const action = node('button','','invite-leaderboard-action');
  action.type = 'button';
  action.hidden = list.hidden = true;
  panel.replaceChildren(heading,personal,status,list,action);

  let access, pending, entries, expanded = false;
  function render() {
    const visible = expanded ? entries : entries.slice(0,3);
    list.replaceChildren(...visible.map(entry => {
      const row = node('li');
      const rank = node('span',String(entry.rank),'invite-leaderboard-rank');
      rank.setAttribute('aria-label','第 '+entry.rank+' 名');
      if (entry.rank<=3) rank.classList.add('is-leading');
      row.append(rank,node('span',entry.name),node('strong',numberFormat.format(entry.invites)+' 人'));
      return row;
    }));
    list.hidden = !visible.length;
    action.hidden = entries.length<=3;
    action.textContent = expanded ? '收合排行榜' : '展開排行榜';
    action.setAttribute('aria-expanded',String(expanded));
    action.onclick = () => { expanded = !expanded; render(); };
  }

  function reset() {
    pending?.abort();
    pending = entries = access = undefined;
    expanded = false;
    list.replaceChildren();
    action.hidden = list.hidden = personal.hidden = true;
    ownCount.textContent = '';
    action.removeAttribute('aria-expanded');
    status.textContent = '排行榜載入中…';
  }

  async function load() {
    if (session?.aborted) return;
    const token = getAccess();
    if (token !== access) {
      reset();
      access = token;
    }
    if (!token) {
      status.textContent = '登入 LINE 後即可查看排行。';
      return;
    }
    if (pending || entries) return;
    const request = pending = new AbortController();
    const timer = setTimeout(()=>request.abort(),12000);
    const current = () => pending===request && !session?.aborted && getAccess()===token;
    action.hidden = true;
    status.textContent = '排行榜載入中…';
    try {
      const base = window.Config?.WORKER_URL || (typeof WORKER_URL==='undefined'?'':WORKER_URL);
      const response = await fetch(new URL('/v1/alliance-quest/invite-leaderboard',base),{
        headers:{Authorization:'Bearer '+token},cache:'no-store',signal:request.signal
      });
      if (!current()) return;
      if (response.status === 403) {
        entries = [];
        status.textContent = '完成會員註冊後即可查看排行。';
        return;
      }
      if (!response.ok) throw Error('Leaderboard unavailable');
      const data = await response.json();
      if (!current()) return;
      if (!Array.isArray(data.items)) throw Error('Leaderboard entries missing');
      entries = data.items;
      if (Number.isSafeInteger(data.myInviteCount) && data.myInviteCount>=0) {
        ownCount.textContent = numberFormat.format(data.myInviteCount)+' 人';
        personal.hidden = false;
      }
      status.textContent = entries.length ? '' : '目前沒有符合公開條件的排名。';
      render();
    } catch {
      if (!current()) return;
      status.textContent = '排行榜暫時無法載入。';
      action.textContent = '重新載入排行榜';
      action.hidden = false;
      action.onclick = load;
    } finally {
      clearTimeout(timer);
      if (pending===request) pending=undefined;
    }
  }

  session?.addEventListener('abort',reset,{once:true});
  return {load,reset};
}
