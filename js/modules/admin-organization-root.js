(() => {
  const input=()=>document.getElementById('org-root-search');
  const results=()=>document.getElementById('org-root-results');
  const token=()=>window.liff?.getAccessToken?.()||'';
  const uidPattern=/^U[0-9a-f]{32}$/i;
  const compact=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
  const memberId=member=>member.userId||member.memberId||'';
  const phone=value=>String(value||'').normalize('NFKC').replace(/\D/gu,'').replace(/^8869/u,'09');
  let selection, timer, version=0;

  function query() {
    const value=input().value.normalize('NFKC').trim();
    return value.match(/\/\s*(U[0-9a-f]{32}|\d{11,20})$/i)?.[1]||value;
  }

  function localMatches(users,text) {
    const term=compact(text), digits=/^[\d\s()+.-]+$/u.test(text)?phone(text):'';
    return users.filter(member=>uidPattern.test(memberId(member))&&(
      [memberId(member),member.memberNumber,member.name,member.companyName,member.industry,member.title,member.networkId,member.storeId,member.role]
        .some(value=>compact(value).includes(term)) || (digits&&phone(member.phone).includes(digits))));
  }

  function show(message,matches=[]) {
    const box=results();
    box.replaceChildren();
    const note=document.createElement('p');
    note.className='px-4 py-3 text-sm text-slate-600';
    note.textContent=message;
    box.append(note);
    for(const member of matches.slice(0,20)) {
      const button=document.createElement('button');
      button.type='button';
      button.className='block w-full text-left px-4 py-3 border-t border-slate-100 hover:bg-blue-50';
      const name=document.createElement('strong');
      name.textContent=member.name||'未命名';
      const detail=document.createElement('span');
      detail.className='block text-xs text-slate-600';
      const phoneEnd=member.phoneEnd||phone(member.phone).slice(-3);
      detail.textContent=[member.memberNumber||memberId(member),phoneEnd&&'電話末三碼 '+phoneEnd].filter(Boolean).join(' · ');
      button.append(name,detail);
      button.onclick=()=>select(member);
      box.append(button);
    }
    box.classList.remove('hidden');
  }

  function next() {
    clearTimeout(timer);
    return ++version;
  }

  function select(member) {
    const id=member&&memberId(member);
    if(!uidPattern.test(id||'')) return '';
    next();
    const label=[member.name||'未命名',member.memberNumber||id].join(' / ');
    selection={id,label,session:token()};
    input().value=label;
    results().classList.add('hidden');
    return id;
  }

  function selected() {
    return selection?.label===input().value&&selection.session===token()?selection.id:'';
  }

  async function lookup(text,session) {
    if(!session) throw Error('Login required');
    const base=window.Config?.WORKER_URL||(typeof WORKER_URL==='undefined'?'':WORKER_URL);
    const url=new URL('/v1/partner-contracts/annual-order-buyers',base);
    url.searchParams.set('q',text);
    const response=await fetch(url,{headers:{Authorization:'Bearer '+session},cache:'no-store',signal:AbortSignal.timeout(10000)});
    const data=await response.json();
    if(!response.ok||data.success!==true||!Array.isArray(data.members)) throw Error('Member search failed');
    return {matches:data.members.filter(member=>uidPattern.test(memberId(member))),more:data.more===true};
  }

  function search(users) {
    const request=next();
    if(selected()) return;
    const text=query();
    if(!text) return show('輸入姓名、電話、會員編號或 LINE ID');
    const local=localMatches(users,text);
    if(local.length) return show('選擇要查看的會員',local);
    if(text.length<2) return show('請再輸入一個字搜尋');
    const session=token();
    show('查詢會員中…');
    timer=setTimeout(async()=>{
      try {
        const {matches}=await lookup(text,session);
        if(request===version&&session===token()) show(matches.length?'選擇要查看的會員':'找不到符合的會員',matches);
      } catch {
        if(request===version&&session===token()) show('會員查詢失敗，請重新查詢');
      }
    },200);
  }

  async function resolve(users) {
    const request=next(), id=selected();
    if(id) return id;
    const text=query(), session=token();
    if(text.length<2) {
      show('請輸入姓名、電話、會員編號或 LINE ID');
      return '';
    }
    const local=localMatches(users,text);
    const byUid=local.find(member=>compact(memberId(member))===compact(text));
    if(byUid) return select(byUid);
    show('查詢會員中…');
    try {
      const {matches,more}=await lookup(text,session);
      if(request!==version||session!==token()) return '';
      const exact=matches.filter(member=>[memberId(member),member.memberNumber,member.name].some(value=>compact(value)===compact(text)));
      const single=!more&&(exact.length===1?exact[0]:matches.length===1?matches[0]:null);
      if(single) return select(single);
      show(matches.length?'找到多位會員，請選擇一位':'找不到符合的會員',matches);
    } catch {
      if(request===version&&session===token()) show(local.length?'選擇要查看的會員':'會員查詢失敗，請重新查詢',local);
    }
    return '';
  }

  window.AdminOrganizationRoot={search,select,resolve};
})();
