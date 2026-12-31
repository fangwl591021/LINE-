const types={echo_test:'連線測試',daily_briefing:'每日營運簡報',low_stock_alert:'低庫存及異常訂單提醒',product_copy:'商品文案',promo_copy:'促銷及 LINE 推播文案',cs_reply_draft:'客服回覆草稿'};
const states={unbound:'尚未綁定',bound:'已綁定',waiting:'等待綁定',expired:'已到期',revoked:'已撤銷',pending:'等待領取',claimed:'處理中',pending_approval:'待核准',completed:'已完成',approved:'已採用',rejected:'已退回',failed:'失敗'};
const reasons={lease_timeout:'上次處理逾時，等待重新領取',retry_limit:'連續三次處理逾時，請檢查接收程式後重新交辦',expired:'已超過七天期限，請重新交辦'};
const errors={MUSE_DISABLED:'這家店尚未開通 Muse，請聯絡平台管理員。',MUSE_ALREADY_BOUND:'已綁定，請先撤銷舊綁定。',MUSE_NOT_BOUND:'請先完成綁定。',MUSE_SHOP_CHANGED:'店家資料已變更，請返回重新選店。',MUSE_BINDING_CHANGED:'綁定已變更，請重新整理。',MUSE_REVIEW_CONFLICT:'這份草稿已處理或逾期，請重新整理。',MUSE_INVALID_TASK:'請確認任務類型與優先順序。',MUSE_TEXT_INVALID:'請確認文字長度，不要輸入密鑰。',MUSE_STOCK_INVALID:'請確認庫存數量及門檻。'};
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const time=n=>n?new Date(n*1000).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false}):'—';
const btn=(id,label,primary=false)=>`<button type="button" data-muse="${id}" class="${primary?'primary':''}">${esc(label)}</button>`;
const note=t=>`<p class="shop-meta">${esc(t)}</p>`;
const block=t=>`<div style="white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0">${esc(t)}</div>`;

export async function mountMuse(container,{base,token,isCurrent,adminShop,onBack}){
  let shop=adminShop||'',tab='binding',page=1,info,active=true,locked=false,access,rows=[];
  const panel=document.createElement('section');
  panel.className='shop-box';
  panel.style.cssText='min-width:0;overflow-wrap:anywhere';
  panel.innerHTML=`<div class="shop-row">${btn('back',adminShop?'‹ 店家列表':'‹ 商城管理')}<strong>Muse 助理</strong></div>
    <div data-shop></div><div data-tabs class="shop-row"></div><p role="status" aria-live="polite"></p><div data-body></div>`;
  container.replaceChildren(panel);
  const get=sel=>panel.querySelector(sel),body=get('[data-body]'),message=get('[role=status]');
  const current=()=>active&&isCurrent()&&panel.isConnected;
  async function request(path,data){
    if(!current())throw Error();
    const headers={Authorization:'Bearer '+token};
    if(shop)headers['X-Workspace-Id']=shop;
    if(data)headers['Content-Type']='application/json';
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
    try{
      const res=await fetch(base+'/api/muse/'+path,{headers,method:data?'POST':'GET',body:JSON.stringify(data),cache:'no-store',redirect:'error',signal:controller.signal});
      const answer=await res.json();
      if(!current())throw Error();
      if(!res.ok||!answer.success){
        if(answer.code==='MUSE_SELECT_SHOP'&&Array.isArray(answer.shops)&&!shop&&!adminShop)return answer;
        const msg=errors[answer.code]||(res.status===401?'LINE 登入已失效，請重新開啟。':res.status===403?'無權管理這家店。':'服務暫時無法使用，請重新整理確認狀態。');
        throw Object.assign(Error(msg),{friendly:true});
      }
      return answer;
    }finally{clearTimeout(timer);}
  }
  async function run(action){
    if(!current()||locked)return;
    locked=true;message.textContent='處理中…';panel.setAttribute('aria-busy','true');
    try{message.textContent=await action()||'';}
    catch(error){
      if(current())message.textContent=error.friendly?error.message:'連線逾時或失敗，請先重新整理確認結果。';
    }finally{locked=false;panel.removeAttribute('aria-busy');}
  }
  // Background checks never lock controls or overwrite a newer action, another shop, or a draft.
  let stopWatch=()=>{};
  function watchPairing(){
    stopWatch();
    const initial=info?.binding;
    if(adminShop||tab!=='binding'||initial?.state!=='waiting'||!initial.binding_id.startsWith('pp_'))return;
    const controller=new AbortController(),options={signal:controller.signal};
    const label=get('[data-pair-progress]');
    let checking=false,next=0,failures=0;
    const valid=()=>current()&&tab==='binding'&&info?.binding===initial&&label?.isConnected;
    const until=initial.expires_at*1000;
    async function tick(){
      if(!valid()){stop();return;}
      if(document.hidden||locked)return;
      const left=Math.max(0,Math.ceil((until-Date.now())/1000));
      label.textContent=left?'剩餘 '+Math.floor(left/60)+' 分 '+left%60+' 秒 · '+(failures?'連線中斷，正在重試':'自動更新中'):'正在核對配對期限…';
      if(checking||Date.now()<next)return;
      checking=true;
      try{
        const result=await request('binding');
        if(!valid()||locked||result.workspace_id!==shop)return;
        const b=result.binding;
        if(b.state!==initial.state||b.binding_id!==initial.binding_id){
          stop();info=result;binding();
          message.textContent=b.state==='bound'?'Muse 已連線，可以交辦任務。':'';
          return;
        }
        failures=0;
      }catch(error){
        if(!valid()||locked)return;
        failures++;
        if(error.friendly||failures>=3){
          stop();label.textContent=error.friendly?error.message:'暫時無法確認進度，請按「重新整理」。';
        }
      }finally{
        checking=false;next=Date.now()+(left>0?4000:1500);
      }
    }
    const timer=setInterval(tick,1000);
    function stop(){clearInterval(timer);controller.abort();}
    function resume(){next=0;void tick();}
    stopWatch=stop;
    document.addEventListener('visibilitychange',resume,options);
    window.addEventListener('pageshow',resume,options);
    window.addEventListener('focus',resume,options);
    window.addEventListener('online',resume,options);
    next=Date.now()+3000;
  }
  function phonePanel(b){
    if(b.state==='expired'&&b.binding_id?.startsWith('pp_')&&!b.bound_at)
      return note('這次配對已逾時，未完成連線。請用新指令重新配對，舊指令已失效。')+btn('mobile','重新配對 Muse',true);
    if(['unbound','revoked','expired'].includes(b.state))
      return btn('mobile','手機綁定 Muse',true)+note('免安裝接收程式。指令 5 分鐘內有效，須本人確認。');
    if(b.state!=='waiting'||!b.binding_id.startsWith('pp_'))return '';
    const [ref,step,num]=b.binding_id.split('.');
    if(step==='ok')return '<h3>最後一步：切回 Muse</h3>'+note('店主已確認。請回到剛才顯示六位數的 Muse 授權頁，保持開啟直到跳回 Muse。若沒跳轉，按「我已確認，繼續連線」。')+
      note('如果已關閉授權頁，請撤銷本次配對後重新開始。');
    if(step==='ask')return `<h3>兩邊的數字相同嗎？</h3><strong style="font-size:1.8rem;letter-spacing:4px">${esc(num)}</strong>
      ${note('只確認您剛在 Muse 發起的要求。若數字不同或來源不明，請撤銷綁定。')}
      ${btn('confirm-phone','數字相同，確認綁定',true)}`;
    const url=base+'/api/muse/mcp/'+ref;
    const prompt='請建立「點數通店家助理」自訂連接器，用 Streamable HTTP MCP 連接 '+url+' ，以 OAuth 2.1（PKCE S256）授權。若需公開 Client ID 請用 '+ref+' ，不使用 client secret。請開啟授權頁讓我本人確認，不要在聊天索取或顯示密鑰。連線後請呼叫 connection_status 核對店名。之後我說「處理交辦」時請用 claim_task 領一件任務，將結果用 complete_task 交回。測試連線請只領 echo_only=true 並回傳原文。';
    return `<h3>在手機連接 Muse</h3>
      ${note('① 複製指令，貼到 Muse 對話並送出。')}${btn('copy-instruction','複製綁定指令',true)}
      <details data-manual><summary>手動複製指令與公開編號</summary>
        <textarea data-prompt readonly rows="5">${esc(prompt)}</textarea>
        <label>公開配對編號<input readonly value="${esc(ref)}"></label></details>
      ${note('② 在 Muse 開啟授權頁，按「向點數通提出配對」。若要求公開配對編號，可從上方複製。')}
      ${note('③ 切回此頁核對六位數並確認，再回 Muse 的六位數頁面完成連線。勿將憑證貼到聊天。')}
      ${btn('refresh','查看配對要求')}`;
  }
  function binding(invite){
    const b=info.binding;
    const waiting=b.state==='waiting'&&b.binding_id.startsWith('pp_');
    const step=waiting&&b.binding_id.split('.')[1];
    const title=waiting?(step==='ok'?'等待 Muse 完成授權':step==='ask'?'請核對六位數':'等待 Muse 提出配對'):states[b.state];
    body.innerHTML=`<section class="shop-box"><h3>Muse 綁定 · ${title}</h3>
      ${waiting?'<p class="shop-meta" data-pair-progress>自動更新中</p>':''}
      ${b.expires_at?note((b.state==='waiting'?(b.binding_id.startsWith('pp_')?'手機配對':'綁定碼'):'憑證')+'有效至 '+time(b.expires_at)):''}
      ${phonePanel(b)}
      ${invite?'<label>一次性綁定碼<input readonly autocomplete="off" data-code></label>'+note('請在 5 分鐘內輸入本店接收程式。離開後無法再查看，請勿貼到聊天。'):''}
      <div class="shop-row">${b.state==='bound'?btn('echo','連線測試',true):b.state==='waiting'&&b.binding_id.startsWith('pp_')?'':btn('issue',b.state==='waiting'?'重新產生綁定碼':'產生綁定碼',false)}
      ${['bound','waiting'].includes(b.state)?btn('revoke','撤銷綁定'):''}</div>
      ${waiting?'':note(b.state==='bound'&&b.binding_id.endsWith('.linked')?'點「連線測試」後，請在 Muse 說「測試連線」，再從任務紀錄查看結果。':'「產生綁定碼」僅供電腦接收程式使用。')}</section>`;
    watchPairing();
    if(invite)get('[data-code]').value=invite;
  }
  function compose(){
    if(info.binding.state!=='bound'){body.innerHTML=note('請先完成綁定。');return;}
    body.innerHTML=`<section class="shop-box"><label>交辦任務<select data-kind>${Object.entries(types).slice(1).map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('')}</select></label>
      <label>任務說明<textarea data-text rows="4" maxlength="4000" placeholder="輸入需求，請勿包含個資或密鑰"></textarea></label>
      <div data-stock hidden><label>庫存清單（選填，每行填商品、數量、門檻）<textarea data-stock-text rows="3" placeholder="濾掛咖啡，4，5"></textarea></label>
      ${note('未提供庫存時只分析異常訂單。')}</div>
      <label>優先順序（9 最高）<select data-priority>${Array.from({length:10},(_,i)=>'<option>'+i+'</option>').join('')}</select></label>
      ${note('簡報與提醒只讀取交辦當下的本店統計。所有文案都要先核准，採用只保存文字。')}${btn('send','送出任務',true)}</section>`;
    get('[data-kind]').onchange=e=>{get('[data-stock]').hidden=e.target.value!=='low_stock_alert';};
  }
  function history(){
    body.innerHTML=rows.map((r,i)=>`<article class="shop-box"><strong>${esc(types[r.type])} · ${esc(states[r.status])}</strong>
      ${note('交辦 '+time(r.created_at)+' · 已領取 '+r.attempts+' 次')}
      ${reasons[r.execution_result]?'<p role="alert">'+reasons[r.execution_result]+'</p>':''}
      ${r.lease_expires_at?note('本次處理期限 '+time(r.lease_expires_at)):''}
      ${r.result?block(r.adopted_copy||r.result.text):''}${r.review_note?note('退回原因 '+r.review_note):''}
      <details><summary>任務內容與歷程</summary>${block(r.payload.text)}
        ${note('任務期限 '+time(r.expires_at))}
        ${r.claims.map(c=>note('第 '+c.attempt+' 次領取 '+time(c.at))).join('')}
        ${r.history.map(s=>note(time(s.at)+' · '+states[s.to]+(reasons[s.reason]?' · '+reasons[s.reason]:''))).join('')}
      </details>
      ${r.status==='pending_approval'?`<label>退回原因（選填）<input maxlength="500" data-note="${i}"></label><div class="shop-row">${btn('approve:'+i,'核准並保存文字',true)}${btn('reject:'+i,'退回')}</div>`:''}
      ${r.status==='approved'?btn('copy:'+i,'複製已採用文案'):''}</article>`).join('')||note('目前沒有符合的任務。');
  }
  async function refresh(invite){
    stopWatch();
    body.replaceChildren();
    if(adminShop){
      access=(await request('admin/access')).shop;
      body.innerHTML=`<h3>${esc(access.name)}</h3>${note('店家編號 '+shop)}
        ${note('本店 Muse 目前'+(access.enabled?'已開通':'未開通')+'。關閉後原憑證立即失效，重新開通須重新綁定。')}
        ${btn('toggle',access.enabled?'關閉本店 Muse':'開通本店 Muse',true)}`;
      return;
    }
    info=await request('binding');
    if(info.shops){
      body.innerHTML='<h3>請選擇店家</h3>'+info.shops.map((s,i)=>btn('pick:'+i,s.name+' · '+s.id+(s.enabled?'':'（未開通）'))).join('');
      return;
    }
    shop=info.workspace_id;
    get('[data-shop]').innerHTML='<h3>'+esc(info.name)+'</h3>'+note('店家編號 '+shop);
    get('[data-tabs]').innerHTML=[['binding','綁定'],['new','交辦任務'],['pending','待核准 '+info.waiting],['history','任務紀錄'],['failed','失敗 '+info.failed]].map(([k,label])=>btn(k,label,k===tab)).join('');
    if(tab==='binding')return binding(invite);
    if(tab==='new')return compose();
    const result=await request((tab==='pending'?'tasks/pending-approval':'tasks')+'?page='+page+(tab==='failed'?'&status=failed':''));
    rows=result.tasks;history();
    body.insertAdjacentHTML('beforeend','<div class="shop-row">'+(page>1?btn('prev','上一頁'):'')+(result.more?btn('next','下一頁'):'')+'</div>');
  }
  panel.insertAdjacentHTML('beforeend',btn('refresh','重新整理'));
  panel.onclick=e=>{
    const key=e.target.closest('[data-muse]')?.dataset.muse;
    if(!key||!current())return;
    if(key==='back'){stopWatch();active=false;panel.remove();onBack();return;}
    void run(async()=>{
      const [op,index]=key.split(':');
      if(op==='toggle'){
        if(!confirm((access.enabled?'關閉':'開通')+'「'+access.name+'」的 Muse？'))return;
        await request('admin/access',{enabled:!access.enabled,owner_uid:access.owner_uid});
      }else if(op==='pick')shop=info.shops[index].id;
      else if(op==='mobile'){
        const issued=await request('binding/mobile',{});
        info.binding={...issued,state:'waiting'};
        binding();return;
      }else if(op==='copy-instruction'){
        const area=get('[data-prompt]');
        try{await navigator.clipboard.writeText(area.value);return '指令已複製，請貼到 Muse 對話並送出。';}
        catch{get('[data-manual]').open=true;area.focus();area.select();return '請長按選取的指令並複製。';}
      }else if(op==='confirm-phone'){
        if(!confirm('確認 Muse 顯示相同數字，並允許它在 90 天內領取「'+info.name+'」交辦的任務與交回結果？'))return;
        await request('binding/confirm',{binding_id:info.binding.binding_id});
      }else if(op==='issue'){
        const issued=await request('binding/code',{});
        info.binding={...issued,state:'waiting'};
        delete info.binding.code;
        binding(issued.code);return;
      }else if(op==='revoke'){
        if(!confirm('立即撤銷本店的綁定碼或憑證？'))return;
        await request('binding/revoke',{binding_id:info.binding.binding_id});
      }else if(op==='send'||op==='echo'){
        const echo=op==='echo',type=echo?'echo_test':get('[data-kind]').value;
        const payload={text:echo?'連線測試':get('[data-text]').value.trim()};
        if(!payload.text&&!['daily_briefing','low_stock_alert'].includes(type))return '請先輸入文案需求。';
        if(type==='low_stock_alert'&&get('[data-stock-text]').value.trim()){
          payload.stock=[];
          for(const line of get('[data-stock-text]').value.trim().split(/\r?\n/)){
            const parts=line.split(/[,，]/).map(v=>v.trim());
            if(parts.length!==3||!parts[0]||!parts.slice(1).every(v=>/^\d+$/.test(v)))return '庫存格式請填商品名稱、數量及門檻，並用逗號分隔。';
            payload.stock.push({name:parts[0],quantity:Number(parts[1]),threshold:Number(parts[2])});
          }
        }
        await request('tasks',{type,payload,priority:echo?9:Number(get('[data-priority]').value)});
        tab='history';page=1;await refresh();return '任務已交辦，請重新整理查看處理進度。';
      }else if(op==='copy'){
        await navigator.clipboard.writeText(rows[index].adopted_copy);return '已複製核准文字。';
      }else if(op==='approve'||op==='reject'){
        const ok=op==='approve';
        if(!confirm(ok?'只保存這份核准文字，不發布或發送。確認採用？':'確定退回這份草稿？'))return;
        await request('tasks/'+rows[index].id+'/'+op,ok?{}:{note:get('[data-note="'+index+'"]').value.trim()});
        await refresh();return ok?'已保存核准文字，未發布或發送。':'已退回。';
      }else if(op==='prev'||op==='next')page+=op==='next'?1:-1;
      else if(op!=='refresh'){tab=op;page=1;}
      await refresh();
    });
  };
  await run(()=>refresh());
}
