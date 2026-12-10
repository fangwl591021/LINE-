(() => {
  const label = (tag, text, className) => {
    const el = document.createElement(tag);
    el.textContent = text;
    if (className) el.className = className;
    return el;
  };
  const paymentLabels={paid:'已付費',unpaid:'已加入未付費',waived:'專案免收',unknown:'付款待確認'};
  function branch(node, generation, legacy, openMember, view) {
    const li = document.createElement('li');
    const card = document.createElement('div');
    card.className = 'org-person';
    card.append(label('small', generation ? '第 '+generation+' 代' : '組織起點'),label('strong',node.name));
    if (node.number) card.append(label('span', node.number));
    if (node.independent || node.rosterIndependent) {
      card.append(label('span',node.independent && !legacy ? '專案獨立' : '已獨立','org-badge'));
    }
    if (!legacy && node.transferredCount>0) {
      card.append(label('span','已轉安置 '+node.transferredCount+' 位','org-transfer-badge'));
    }
    if (Object.hasOwn(paymentLabels,node.paymentStatus)) {
      card.append(label('span',paymentLabels[node.paymentStatus],'org-fee-status org-fee-'+node.paymentStatus));
    }
    if (legacy && node.side) card.append(label('small',node.side));
    if (!legacy && generation && view==='placement' && !node.placementTransferred) {
      card.append(label('small',({left:'左位',right:'右位'})[node.placementSide]||'已安置'));
    }
    if (!legacy && generation && view==='referral') {
      if(node.status==='reported') {
        card.classList.add('org-reported');
        card.append(label('small',node.number?'名冊推薦・待核對':'圖上稱呼・身分待核'));
      } else if(node.status==='roster_confirmed') card.append(label('small','名冊推薦已確認'));
      else card.append(label('small',node.credited ? '推薦成交已認列' : '契約推薦已確認'));
    }
    if (!legacy && node.placementTransferred) {
      card.append(label('span',view==='placement'?'轉入安置':'已轉安置','org-transfer-badge'));
      const placement=label('div','','org-transfer-people');
      placement.append(label('div','原推薦人 '+(node.originalReferrer||'尚未確認')),
        label('div','安置上線 '+(node.placementParent||'尚未確認')));
      card.append(placement);
    }
    if (!legacy && node.number && node.originalReferrer!==undefined) {
      const details=label('details','','org-attribution');
      if (node.placementTransferred) {
        details.append(label('summary','管理歸屬'),label('div',node.currentManager||'尚未登錄'));
      } else {
        details.append(label('summary','推薦與歸屬'),
          label('div','原推薦人 '+(node.originalReferrer||'尚未確認')),
          label('div','管理歸屬 '+(node.currentManager||'尚未登錄')));
      }
      card.append(details);
    }
    if (generation && node.number && openMember) {
      const open=label('button','查看組織圖');
      open.type='button';
      open.setAttribute('aria-label','查看 '+node.name+' 的組織圖');
      open.onclick=()=>openMember(node.number);
      card.append(open);
    }
    li.append(card);
    if (node.children.length) {
      const group = document.createElement('ul');
      group.append(...node.children.map(child=>branch(child,generation+1,legacy,openMember,view)));
      const toggle = label('button','收合下線');
      toggle.type='button';
      toggle.setAttribute('aria-expanded','true');
      toggle.onclick=()=>{
        group.hidden=!group.hidden;
        toggle.setAttribute('aria-expanded',String(!group.hidden));
        toggle.textContent=group.hidden?'展開下線':'收合下線';
      };
      card.append(toggle);
      li.append(group);
    } else if (node.hasChildren) card.append(label('small','還有下一代'));
    return li;
  }
  // Remember the presentation only, never a previous query's members.
  const outlineBoxes=new WeakSet();
  const singleLine=value=>String(value||'').replace(/[\r\n\u2028\u2029]+/g,' ').trim();
  function organizationText(root,legacy,view) {
    const lines=[singleLine(root.name)];
    function visit(parent,prefix) {
      parent.children.forEach((node,index)=>{
        const last=index===parent.children.length-1;
        const tags=[];
        if (node.independent || node.rosterIndependent) tags.push(node.independent && !legacy?'專案獨立':'已獨立');
        if (Object.hasOwn(paymentLabels,node.paymentStatus)) {
          tags.push(node.paymentStatus==='waived'?'免年費':paymentLabels[node.paymentStatus]);
        }
        if (legacy && node.side) tags.push(node.side);
        if (!legacy && node.status==='reported') tags.push(node.number?'名冊推薦待核對':'身分待核');
        if (!legacy && node.placementTransferred) {
          tags.push(view==='placement'?'轉入安置，原推薦人 '+singleLine(node.originalReferrer||'尚未確認'):
            '已轉安置，安置上線 '+singleLine(node.placementParent||'尚未確認'));
        } else if (!legacy && view==='placement') {
          tags.push(({left:'左位',right:'右位'})[node.placementSide]||'已安置');
        }
        if (!legacy && node.transferredCount>0) tags.push('已轉安置 '+node.transferredCount+' 位');
        if (node.hasChildren && !node.children.length) tags.push('還有下一代');
        lines.push(prefix+(last?'└─ ':'├─ ')+singleLine(node.name)+(tags.length?'｜'+tags.join('、'):''));
        visit(node,prefix+(last?'   ':'│  '));
      });
    }
    visit(root,'');
    return lines.join('\n');
  }
  function draw(box,root,title,legacy=false,upline=null,openMember,view='referral'){
    const scroll=document.createElement('div');
    scroll.className='org-chart-scroll';scroll.tabIndex=0;scroll.setAttribute('aria-label',title+'，可左右捲動');
    const tree=document.createElement('ul');tree.className='org-chart';const origin=branch(root,0,legacy,openMember,view);
    if(upline){
      const sponsor=document.createElement('div');sponsor.className='org-upline';
      sponsor.append(label('small','名冊推薦人'),label('strong',upline),label('small','↓ 推薦'));
      origin.prepend(sponsor);
    }
    tree.append(origin);scroll.append(tree);
    const bar=label('div','','org-format');
    bar.setAttribute('role','group');bar.setAttribute('aria-label','組織圖顯示方式');
    const chart=label('button','圖形'),outline=label('button','樹狀列式'),copy=label('button','複製列式');
    for (const button of [chart,outline,copy]) button.type='button';
    const feedback=label('span','','org-copy-status');feedback.setAttribute('role','status');
    bar.append(chart,outline,copy,feedback);
    const text=label('pre',organizationText(root,legacy,view),'org-outline');
    text.tabIndex=0;text.setAttribute('aria-label',title+'樹狀列式');
    const panel=document.createElement('div');
    if (upline) panel.append(label('p','名冊推薦人 '+singleLine(upline),'org-caption'));
    panel.append(text);
    box.replaceChildren(label('p',title,'org-caption'),bar,scroll);
    let centered=false;
    function show(asText) {
      if (asText) outlineBoxes.add(box); else outlineBoxes.delete(box);
      chart.setAttribute('aria-pressed',String(!asText));
      outline.setAttribute('aria-pressed',String(asText));
      copy.hidden=!asText;feedback.textContent='';
      if (asText) scroll.replaceWith(panel);
      else {
        panel.replaceWith(scroll);
        if (!centered) requestAnimationFrame(()=>{
          if (scroll.clientWidth) {
            scroll.scrollLeft=(scroll.scrollWidth-scroll.clientWidth)/2;
            centered=true;
          }
        });
      }
    }
    chart.onclick=()=>show(false);
    outline.onclick=()=>show(true);
    copy.onclick=async()=>{
      try {
        await navigator.clipboard.writeText(text.textContent);
        if (text.isConnected) feedback.textContent='已複製';
      } catch {
        if (!text.isConnected) return;
        const range=document.createRange();range.selectNodeContents(text);
        const selection=window.getSelection();
        selection.removeAllRanges();selection.addRange(range);
        feedback.textContent='已選取列式，請手動複製';
      }
    };
    show(outlineBoxes.has(box));
  }
  function historical(box,root,type,counts){
    const format=n=>({name:n.name||n.displayName||n.memberName||'會員',number:n.memberNumber||'',
      independent:n.independent===true,paymentStatus:n.paymentStatus,side:({left:'左區',right:'右區'})[n.placementSide]||'',
      children:(n.children||n.downlines||n.members||n.nodes||[]).map(format)});
    draw(box,format(root),type==='placement'?'舊制安置組織':'舊制推薦與加入來源',true);
    if(counts) box.firstElementChild.after(paymentSummary(counts));
  }
  function paymentSummary(counts) {
    const summary=label('section','','org-fee-summary');
    summary.setAttribute('aria-label','本圖下線付費統計');
    const list=label('dl','','org-fee-totals');
    for (const [status,title] of Object.entries(paymentLabels)) {
      if ((status==='waived'||status==='unknown')&&!counts[status]) continue;
      const total=label('div','','org-fee-total org-fee-'+status);
      total.append(label('dt',title),label('dd',String(counts[status]||0)+' 位'));
      list.append(total);
    }
    summary.append(label('p','本圖下線'),list);
    const direct=Object.entries(counts.directOnly||{}).filter(([status,count])=>Object.hasOwn(paymentLabels,status)&&count)
      .map(([status,count])=>paymentLabels[status]+' '+count+' 位');
    if (direct.length) summary.append(label('p','圖外直邀會員　'+direct.join('、'),'org-fee-direct'));
    return summary;
  }
  const requests = new WeakMap();
  async function readOrganization(path, params, token) {
    if (!token) throw Error('請先使用 LINE 登入');
    const base=window.Config?.WORKER_URL || (typeof WORKER_URL==='undefined'?'':WORKER_URL);
    if (!base) throw Error('組織服務尚未載入');
    const url=new URL('/v1/partner-applications/'+path,base);
    url.search=new URLSearchParams(params).toString();
    const response=await fetch(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(20000)});
    const data=await response.json();
    if (!response.ok || !data.success) throw Error(data.error || '組織圖讀取失敗');
    return data;
  }
  async function render(box, {target='',depth=3,view='referral',memberNumber='',openMember,onLoaded}={}) {
    const request=Symbol();
    requests.set(box,request);
    const actor=window.liff?.getContext?.()?.userId;
    const token=window.liff?.getAccessToken?.();
    const current=()=>requests.get(box)===request && box.isConnected && token===window.liff?.getAccessToken?.() && actor===window.liff?.getContext?.()?.userId;
    box.replaceChildren(label('p','讀取組織中…'));
    try {
      const params={depth:String(depth),view};
      if (target) params.target=target;
      if (memberNumber) params.memberNumber=memberNumber;
      const data=await readOrganization(target?'admin/organization':'organization',params,token);
      if (!current()) return;
      const org=data.organization, root=org.root;
      const hasPlacement=root.hasChildren || root.placementTransferred || root.transferredCount>0;
      const title=view==='placement' ? (hasPlacement?'安置圖':'尚無安置紀錄') :
        (root.hasChildren?'直推圖':'目前沒有已確認的直推成員');
      draw(box,root,title,false,org.reportedUpline,data.canBrowse===true?openMember:undefined,view);
      if(org.paymentCounts) box.firstElementChild.after(paymentSummary(org.paymentCounts));
      onLoaded?.(data);
      const pending=n=>n.status==='reported'||n.children.some(pending);
      if(pending(root)) box.prepend(label('p','虛線卡片或列式中標示待核的成員，尚未核對，不計入業績。','org-caption'));
      if(org.unplaced?.length) box.append(label('p','推薦方向待核對：'+org.unplaced.join('、'),'org-caption'));
      if(org.limited) box.append(label('p','本圖最多顯示 240 位成員。'));
    } catch (err) {
      if (current()) box.replaceChildren(label('p',err.name==='TimeoutError'?'讀取逾時，請重新查詢。':err.message));
    }
  }
  function member() {
    if(document.querySelector('dialog.contract-org-dialog'))return;
    const dialog=document.createElement('dialog');dialog.className='contract-org-dialog';dialog.setAttribute('aria-label','我的組織圖');
    const head=document.createElement('header'),close=label('button','關閉 ×');
    const heading=label('h2','我的組織圖');
    close.type='button';close.onclick=()=>dialog.close();head.append(heading,close);
    const depth=document.createElement('select');
    for(const n of [2,3,5,10]) depth.add(new Option(n+' 代',String(n),n===3,n===3));
    const depthLabel=label('label','顯示代數 ');depthLabel.append(depth);
    const box=document.createElement('section'),refresh=label('button','重新查詢');refresh.type='button';
    const toolbar=document.createElement('div');toolbar.className='org-toolbar';toolbar.append(depthLabel,refresh);
    const views=label('div','','org-view-switch');views.setAttribute('role','group');views.setAttribute('aria-label','組織圖類型');
    const viewButtons=[['referral','直推圖'],['placement','安置圖']].map(([key,text])=>{
      const button=label('button',text);button.type='button';
      button.setAttribute('aria-pressed',String(key==='referral'));
      button.onclick=()=>{
        if(view===key) return;
        view=key;
        for(const option of viewButtons) option.setAttribute('aria-pressed',String(option===button));
        load();
      };
      return button;
    });
    views.append(...viewButtons);
    const finder=document.createElement('form');finder.className='org-finder';finder.hidden=true;
    const query=document.createElement('input');
    query.type='search';query.maxLength=64;query.required=true;
    query.placeholder='姓名或會員編號';query.setAttribute('aria-label','姓名或會員編號');
    const submit=label('button','搜尋會員');submit.type='submit';finder.append(query,submit);
    const results=label('div','','org-finder-results');results.setAttribute('aria-live','polite');
    const back=label('button','回到我的組織圖');back.type='button';back.hidden=true;
    dialog.append(head,finder,results,back,views,toolbar,box);document.body.append(dialog);

    const actor=window.liff?.getContext?.()?.userId, token=window.liff?.getAccessToken?.(), page=window.currentPage;
    const sameSession=()=>actor===window.liff?.getContext?.()?.userId&&token===window.liff?.getAccessToken?.()&&page===window.currentPage;
    let selected='',ownNumber='',lookup=0,view='referral';
    const setTitle=title=>{
      heading.textContent=title;
      dialog.setAttribute('aria-label',title);
    };
    const load=()=>render(box,{
      depth:depth.value,view,memberNumber:selected,openMember,
      onLoaded(data) {
        finder.hidden=data.canBrowse!==true;
        if (!selected) ownNumber=data.organization.root.number;
        setTitle(selected?data.organization.root.name+'的組織圖':'我的組織圖');
      }
    });
    function openMember(number) {
      if (!dialog.open||!sameSession()) return;
      lookup++;
      results.replaceChildren();
      selected=number===ownNumber?'':number;
      back.hidden=!selected;
      setTitle(selected?'會員組織圖':'我的組織圖');
      load();
    }
    refresh.onclick=depth.onchange=load;
    back.onclick=()=>openMember('');
    finder.onsubmit=async event=>{
      event.preventDefault();
      const q=query.value.trim();
      if (!q||!sameSession()) return;
      const request=++lookup;
      const current=()=>lookup===request&&dialog.open&&sameSession();
      results.replaceChildren(label('p','搜尋會員中…'));
      try {
        const {members}=await readOrganization('organization/members',{q},token);
        if (!current()) return;
        const buttons=members.map(member=>{
          const button=label('button',member.name+' · '+member.memberNumber);
          button.type='button';
          button.onclick=()=>openMember(member.memberNumber);
          return button;
        });
        results.replaceChildren(...(buttons.length?buttons:[label('p','找不到符合的會員')]));
      } catch (err) {
        if (current()) results.replaceChildren(label('p',err.name==='TimeoutError'?'搜尋逾時，請重試。':err.message));
      }
    };
    const timer=setInterval(()=>{if(!sameSession())dialog.close();},500);
    dialog.addEventListener('close',()=>{clearInterval(timer);dialog.remove();},{once:true});
    dialog.showModal();load();
  }
  window.ContractOrganization={render,member,historical,cancel:box=>requests.delete(box)};
})();

