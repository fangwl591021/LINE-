// Identity is resolved by the server. Viewing, liking and anonymous matching never submit this form.
(() => {
  const api='https://line-engine.fangwl591021.workers.dev/api/muse/radar/contact';
  const kinds={shop:'商城',card:'名片',product:'商品',post:'貼文'};
  const errors={
    CONTACT_PUBLIC_CARD_REQUIRED:'請先將本人名片公開，並通過 AI 審核後再留下名片。',
    CONTACT_CARD_REQUIRED:'請先建立本人名片，才能使用站內私訊。',
    CONTACT_MEMBER_REQUIRED:'目前登入的 LINE 帳號沒有完整會員資料，請先到會員專區確認註冊。',
    CONTACT_CURRENT_ACCOUNT_REQUIRED:'你正在使用舊帳號，請改用目前綁定的 LINE 帳號登入。',
    CONTACT_SELF:'這是你自己的內容，無法傳送聯繫請求給自己。',
    CONTACT_INCOMING_DISABLED:'你已關閉新聯絡。請到「交流專區 → 我的聊天 → 設定」勾選「接受新聯絡」，再回來送出。',
    CONTACT_CLOSED:'目前無法聯繫。請確認內容仍公開，或稍後再試。',
    CONTACT_CHANGED:'收件對象或授權已變更，請關閉後重新確認。',
    CONTACT_NAME_REQUIRED:'會員名稱不完整，請先更新會員資料。',
    CONTACT_LIMIT:'24 小時內已送過相同請求或已達每日上限，請查看寄件紀錄。'
  };
  const el=(tag,text,cls='')=>{
    const node=document.createElement(tag);node.className=cls;
    if(text)node.textContent=text;
    return node;
  };
  function button(label,fn,main=false){
    const b=el('button',label,'mct-btn'+(main?' mct-primary':''));
    b.type='button';b.onclick=e=>{e.preventDefault();e.stopPropagation();fn(b);};
    return b;
  }
  function session(){
    try{return window.liff?.getAccessToken?.()||'';}catch{return '';}
  }
  async function send(token,payload){
    if(!token||session()!==token)throw Error('請重新從 LINE 登入。');
    const abort=new AbortController(),limit=setTimeout(()=>abort.abort(),15000);
    let data;
    try{
      const res=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify(payload),cache:'no-store',credentials:'omit',signal:abort.signal,redirect:'error',referrerPolicy:'no-referrer'});
      data=await res.json();
    }catch{throw Error('連線未確認，請先查收件夾的寄件紀錄再重試。');}
    finally{clearTimeout(limit);}
    if(token!==session())throw Error('帳號已切換，請重新開啟。');
    if(!data.success)throw Error(errors[data.code]||'目前無法聯繫，請重新登入後再試。');
    return data;
  }
  function box(title){
    const dialog=el('dialog','','mct-box'),body=el('div','','mct-body'),msg=el('p','','mct-note');
    dialog.setAttribute('aria-label',title);
    msg.setAttribute('role','status');
    const header=el('header');
    header.append(el('strong',title),button('關閉',()=>dialog.close()));
    dialog.append(header,body,msg);
    document.body.append(dialog);
    const token=session();
    const timer=setInterval(()=>{if(token!==session())dialog.close();},500);
    dialog.onclose=()=>{clearInterval(timer);dialog.remove();};
    dialog.showModal();
    return {dialog,body,msg,token};
  }
  function cardLink(id){
    const a=el('a','查看公開名片','mct-btn');
    const url=new URL('./',location.href);url.searchParams.set('shareCardId',id);
    a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';
    return a;
  }
  async function ask(kind,id,purpose){
    const share=purpose==='card';
    const {dialog,body,msg,token}=box(share?'留下名片':'我有興趣');
    msg.textContent='正在核對收件人…';
    try{
      const target={kind,id,purpose};
      const {preview:p,confirmation}=await send(token,{op:'preview',...target});
      if(!dialog.open)return;
      msg.textContent='';
      body.append(el('small',kinds[kind]+' · '+p.subject),el('h3','傳給 '+p.recipientName),
        el('p','對方會看到你的會員名稱「'+p.displayName+'」'+(share?'和下方公開名片所含的資料':'')+'，並可透過點數通私訊聯絡你。'));
      if(share)body.append(cardLink(p.card));
      if(p.muse)body.append(el('p','「'+p.museShop+'」的 Muse 助理也會收到你的會員名稱、意向與內容類別。'+
        (kind==='post'?'提醒會附上貼文標題和回覆草稿。AI 依公開標題與意向擬稿，由店家確認後才能傳送。':
          kind==='product'&&!share?'提醒會附上商品名稱和回覆草稿。AI 依公開商品名稱與意向擬稿，由店家確認後才能傳送。':''),'mct-consent'));
      body.append(el('small','請求保留 30 天，可從收件夾的寄件紀錄撤回。已送達的提醒或已查看的內容無法收回。'));
      body.append(button('同意並送出',async b=>{
        b.disabled=true;msg.textContent='送出中…';
        try{
          await send(token,{op:'submit',...target,consent:'contact-v1',confirmation});
          body.replaceChildren(el('h3','已送給 '+p.recipientName),el('p','對方可在站內私訊回覆你。'));
          msg.textContent='';
        }catch(e){msg.textContent=e.message;}
      },true));
    }catch(e){msg.textContent=e.message;}
  }
  function mount(host,kind,id){
    if(!host||!id||!session())return;
    host.querySelector(':scope > .mct-actions')?.remove();
    if(host.id==='page-card-detail'){
      const c=window.currentCard;
      if((c?.sourceType||c?.source_type)!=='self_profile'||c.visibility!=='public')return;
    }
    const bar=el('div','','mct-actions');
    const label=host.classList.contains('carriage-store-body')?'請店家聯繫我':'我有興趣';
    bar.append(button('留下名片',()=>ask(kind,id,'card')),button(label,()=>ask(kind,id,'interest'),true));
    if(host.id==='page-card-detail')host.firstElementChild?.after(bar);
    else host.append(bar);
  }
  let ticket=0;
  async function inbox(sent=false){
    const host=document.getElementById('mct-inbox');
    if(!host)return;
    const token=session(),seq=++ticket;
    const current=()=>seq===ticket&&token===session();
    host.replaceChildren();
    if(!token)return;
    const toggle=button(sent?'我的商機寄件紀錄':'商機聯繫',()=>{items.hidden=!items.hidden;toggle.setAttribute('aria-expanded',String(!items.hidden));});
    const items=el('section'),status=el('p','','mct-note');
    toggle.setAttribute('aria-expanded','false');items.hidden=true;
    host.append(toggle,items,status);
    function paint(row){
      const card=el('article'),actions=el('div','','mct-actions');
      const label=row.purpose==='card'?'留下名片':'有興趣';
      const date=new Date(row.created*1000).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
      card.append(el('small',date+' · '+kinds[row.kind]+' · '+label),
        el('h3',sent?'傳給 '+row.recipientName:row.name),el('p',row.subject));
      const msg=el('p','','mct-note');
      async function act(b,op,draft=''){
        if(!current())return;
        if(op==='withdraw'&&!confirm('撤回這筆聯繫？已送達的提醒或私訊無法收回。'))return;
        b.disabled=true;msg.textContent='處理中…';
        try{
          const result=await send(token,{op,id:row.id});
          if(!current())return;
          if(op==='reply'){
            if(!window.openMemberChatNotification)throw Error('請重新開啟交流專區。');
            await window.openMemberChatNotification(new URLSearchParams({memberChat:result.threadId}),draft);
          }
          if(op==='withdraw')card.remove();
          else card.querySelector('[data-seen]')?.remove();
          msg.textContent=op==='seen'?'已讀':'';
          void window.refreshInboxBadge?.({force:true});
        }catch(e){msg.textContent=e.message;}finally{b.disabled=false;}
      }
      if(sent)actions.append(button('撤回',b=>act(b,'withdraw')));
      else{
        if(row.card)actions.append(cardLink(row.card));
        if(!row.seen){
          const seen=button('標為已讀',b=>act(b,'seen'));seen.dataset.seen='';actions.append(seen);
        }
        if(row.reply_draft&&(row.kind==='post'||(row.kind==='product'&&row.purpose==='interest'))){
          const panel=el('div','','mct-draft');
          panel.append(el('strong',row.draft_source==='ai'?'AI 回覆草稿':'參考回覆'),el('p',row.reply_draft),
            el('small','尚未傳送。帶入私訊後可修改，核對收件人與內容再傳送。'));
          card.append(panel);
          actions.append(button('帶入草稿並編輯',b=>act(b,'reply',row.reply_draft),true),
            button('自行撰寫',b=>act(b,'reply')));
        }else actions.append(button('私訊聯繫',b=>act(b,'reply'),true));
      }
      card.append(actions,msg);items.append(card);
    }
    async function page(before=0){
      status.textContent='讀取中…';
      try{
        const data=await send(token,{op:'list',sent,before});
        if(!current())return;
        status.textContent='';
        if(!before){
          const first=(!sent&&data.items.some(r=>!r.seen));
          items.hidden=!first;toggle.setAttribute('aria-expanded',String(first));
          toggle.textContent+=(first?' · 有新聯繫':'')+'  ▾';
          if(!data.items.length)items.append(el('p','近 30 天沒有聯繫紀錄。'));
        }
        for(const item of data.items)paint(item);
        if(data.more)items.append(button('更多紀錄',b=>{b.remove();page(data.items.at(-1).id);}));
      }catch(e){if(current())status.replaceChildren(el('span',e.message),button('重試',()=>inbox(sent)));}
    }
    await page();
  }
  window.MuseContacts={mount,ask,inbox,clear(){ticket++;document.getElementById('mct-inbox')?.replaceChildren();},
    async unread(){const t=session();return t?(await send(t,{op:'unread'})).unread:0;}};
})();
