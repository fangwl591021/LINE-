(() => {
  const home = document.getElementById('home-envelope');
  const base = (window.Config?.WORKER_URL || window.WORKER_URL || (typeof WORKER_URL==='string' ? WORKER_URL : '')).replace(/\/+$/,'');
  const link = window.readActmasterInitialParams?.() || new URLSearchParams(location.search);
  let auto = !!home && link.get('redEnvelope')==='1';
  let current;
  const date = n => new Date(n).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false,year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
  const token = () => window.liff?.isLoggedIn?.() ? window.liff.getAccessToken() : '';
  const el = (parent,tag,label,cls) => {
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(label!=null)node.textContent=label;
    parent.append(node);
    return node;
  };
  const button=(parent,text,fn,cls='')=>{
    const node=el(parent,'button',text,cls);
    node.type='button';
    node.onclick=fn;
    return node;
  };
  const kinds={coupon:'優惠券',product:'商品',credit:'購物金'};
  const lines = g => g.unlimited
    ? g.prizes.map(p=>p.amount+' 點 '+p.percent+'%').concat('銘謝惠顧 '+(100-g.chance)+'%').join('、')
    : g.prizes.map(p=>(p.storeName?p.storeName+' · ':'')+kinds[p.kind]+' · '+p.name+' × '+p.quantity+(p.expires?'（'+date(p.expires)+' 前兌換，'+p.terms+'）':'')).join('、');
  function show(manage=false,vendor=null,proposal=null){
    if(current?.open)return;
    const box=el(document.body,'dialog',null,'pp-env');
    current=box;
    box.setAttribute('aria-label','點數通抽紅包');
    box.innerHTML='<header><strong>點數通抽紅包</strong><button type="button">關閉 ✕</button></header><nav></nav><div class="pp-status" role="status"></div><div class="pp-page"></div>';
    const tab=box.querySelector('nav'),page=box.querySelector('.pp-page'),status=box.querySelector('.pp-status');
    box.querySelector('header button').onclick=()=>box.close();
    const session=token();
    const mobileEntry=home && (navigator.userAgentData?.mobile ||
      /iPhone|iPod|Android.*Mobile/i.test(navigator.userAgent) ||
      window.matchMedia('(pointer: coarse) and (max-width: 1024px)').matches);
    let busy=false,mode=manage?'manage':'draw',data,nextImportAt=0;
    const valid=()=>box.open && session===token() && (vendor?vendor():!home||document.body.classList.contains('home-page'));
    const watcher=setInterval(()=>{if(!valid())box.close();},1200);
    box.onclose=()=>{clearInterval(watcher);box.remove();};
    box.showModal();
    async function api(body,path=''){
      if(!valid()||!session)throw Error('請先用 LINE 登入後重新開啟。');
      const res=await fetch(base+'/v1/red-envelope'+path,{method:body?'POST':'GET',cache:'no-store',
        headers:{Authorization:'Bearer '+session,...(body?{'Content-Type':'application/json'}:{})},
        body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(path==='?import=1'?60000:20000)});
      const result=await res.json();
      if(!valid())throw Error('登入身分已變更');
      if(!res.ok||!result.success)throw Object.assign(Error(result.error||'無法確認結果，請查看紀錄。'),{status:res.status});
      return result;
    }
    async function run(fn,msg='處理中…',onError){
      if(busy||!valid())return;
      busy=true;status.textContent=msg;
      page.inert=tab.inert=true;
      try{await fn();if(status.textContent===msg)status.textContent='';}
      catch(e){
        if(!valid())return;
        if(onError)onError(e);
        else status.textContent=e.name==='Error'?e.message:'連線中斷，請重新整理並查看紀錄。';
      }finally{
        page.inert=tab.inert=busy=false;
      }
    }
    const go=key=>run(()=>load(key),'載入中…');
    function navigation(){
      tab.replaceChildren();
      const tabs=[['draw','抽紅包'],['records','我的紀錄']];
      if(data.admin){
        if(manage)tabs.push(['manage','總管管理']);
        else if(mobileEntry)tabs.push(['manage','管理核准']);
      }else if(data.shop)tabs.push(['manage','店家管理']);
      for(const [key,text] of tabs){
        const b=button(tab,text,()=>go(key));
        b.setAttribute('aria-pressed',String(mode===key));
      }
    }
    function reset(){page.replaceChildren();page.scrollTop=0;navigation();}
    async function load(key){
      const result=await api(null,key==='manage'?'?manage=1':'');
      data=result;mode=key;reset();
      if(key==='manage')return management();
      if(key==='records'){
        if(!data.records.length)el(page,'p','還沒有抽獎紀錄。','pp-empty');
        history(data);return;
      }
      if(!data.campaigns.length){
        el(page,'strong','福','pp-empty-seal');
        el(page,'h3','目前沒有進行中的活動','pp-empty');
        el(page,'p','已抽過的獎品可在「我的紀錄」查看。','pp-empty');
      }
      for(const g of data.campaigns){
        const card=el(page,'article');
        el(card,'small',g.store_name);
        el(card,'h3',g.title);
        el(card,'p',lines(g));
        el(card,'p','每人 '+g.attempts+' 次 · 中獎率 '+g.chance+'% · '+(g.unlimited?'不限量':'尚餘 '+g.remaining+' 份'));
        el(card,'small',date(g.ends)+' 截止');
        const left=g.attempts-g.positions.length;
        if(left&&(g.unlimited||g.remaining))button(card,'選紅包 · 還有 '+left+' 次',()=>wall(g),'pp-main');
        else button(card,(left?'已抽完':'次數已用完')+' · 查看紀錄',()=>go('records'),'pp-wide');
      }
    }
    function history(result){
      for(const r of result.records)receipt(el(page,'article'),r);
      if(result.next){
        const more=button(page,'更早的紀錄',()=>run(async()=>{
          const prev=await api(null,'?before='+result.next);more.remove();history(prev);
        }),'pp-wide');
      }
    }
    function receipt(card,r){
      el(card,'small',r.store_name+' · '+date(r.drawn));
      el(card,'h3',r.title+' · 第 '+r.position+' 包');
      el(card,'strong',r.prize?r.prize.name:'銘謝惠顧','pp-prize');
      if(r.prize?.terms){photo(card,r.prize.image);el(card,'p',r.prize.terms);}
      if(r.award_state==='pending'){
        el(card,'p','購物金待確認，請勿重複請領。');
        verify(card,r.id,'records');
      }else if(r.award_state==='sent')el(card,'p','購物金已入帳');
      else if(r.code){
        if(r.redeemed)el(card,'p','已核銷 · '+date(r.redeemed));
        else if(r.expires<=Date.now())el(card,'p','已過兌換期限');
        else{
          el(card,'p','兌換時請向 '+r.store_name+' 出示此碼');
          el(card,'code',r.code.match(/.{4}/g).join(' '));
          el(card,'small',date(r.expires)+' 前有效');
        }
      }
    }
    function verify(parent,id,key){
      button(parent,'重新查帳',()=>run(async()=>{await api({action:'verify',id});await load(key);}));
    }
    function wall(g){
      reset();
      const stage=el(page,'section',null,'pp-stage');
      el(stage,'small',g.store_name);
      el(stage,'h3',g.title);
      el(stage,'p','選一個紅包 · 還有 '+(g.attempts-g.positions.length)+' 次');
      const grid=el(stage,'div',null,'pp-grid');
      for(let position=1;position<=9;position++){
        const used=g.positions.includes(position);
        const b=button(grid,'',()=>run(async()=>{
          b.classList.add('opening');
          try{
            const [answer]=await Promise.all([api({action:'draw',id:g.id,position}),new Promise(r=>setTimeout(r,650))]);
            if(!valid())return;
            reset();const card=el(page,'article',null,'pp-result');
            el(card,'div',answer.record.prize?'恭喜中獎！':'謝謝參加','pp-result-title');
            receipt(card,answer.record);
            button(card,'回活動列表',()=>go('draw'),'pp-main');
          }catch(e){
            for(const node of grid.children)node.disabled=true;
            button(stage,'重新查詢我的紀錄',()=>go('records'),'pp-wide');throw e;
          }
        },'正在開紅包…'),'pp-packet');
        b.disabled=used;
        b.setAttribute('aria-label','第 '+position+' 包'+(used?'，已開':''));
        el(b,'span',used?'已開':String(position));
      }
      el(stage,'p',lines(g));el(stage,'small','中獎率 '+g.chance+'% · '+date(g.ends)+' 截止');
      button(page,'返回活動列表',()=>go('draw'),'pp-wide');
    }
    function photo(parent,url){
      if(!url||!/^https:\/\//i.test(url))return;
      const image=el(parent,'img');image.alt='';image.loading='lazy';image.referrerPolicy='no-referrer';
      image.style.cssText='display:block;width:88px;height:70px;border-radius:10px;object-fit:cover;margin:8px 0';
      image.onerror=()=>image.remove();image.src=url;
    }
    function openOffers(selecting=false,productId=''){
      const path='?offers='+(selecting?'select':'mine');
      return run(async()=>{
        const [result,lib]=await Promise.all([api(null,path),import('./envelope-import.mjs?v=5')]);
        const {formatTime,parseTime}=lib;
        page.replaceChildren();page.scrollTop=0;
        const back=()=>vendor?box.close():go('manage');
        const bar=el(page,'div',null,'pp-row');
        button(bar,vendor?'返回店家後台':'返回管理',back);
        if(!selecting)button(bar,'本店中獎名單',()=>showWinners(null,true));
        el(page,'h3',selecting?'聯合抽紅包 · 選擇獎項':'紅包獎項專區');
        const choices=new Map(),requestId=crypto.randomUUID();
        const f=el(page,'form');
        const input=(name,value='',type='text',max=100)=>{
          const n=el(el(f,'label',name),'input');
          n.type=type;n.required=true;n.value=value;
          if(type==='number'){n.min=1;n.max=max;n.step=1;}else n.maxLength=max;
          return n;
        };
        const submit=(label,body)=>{
          const save=el(f,'button',label,'pp-main');save.type='submit';
          f.onsubmit=e=>{
            e.preventDefault();
            void run(async()=>{
              const payload=body();
              await api({...payload,id:requestId});
              if(selecting){
                await load('manage');
                status.textContent='已建立待核准活動，請核對各店獎項後按「核准上架」。';
              }else{
                save.disabled=true;save.textContent='已送出提報';
                status.textContent='已私下提報，等待總管選用。';
                const check=button(f,'查看我的提報',()=>openOffers(),'pp-wide');
                check.scrollIntoView({block:'nearest'});
              }
            },'送出中…');
          };
          return save;
        };
        let update;
        if(selecting){
          el(f,'p','只顯示尚未選用的獎項。每份贊助限用一場，核准後才公開。');
          const title=input('活動名稱');
          const start=input('開始',formatTime(Date.now()));
          const end=input('截止',formatTime(Date.now()+7*86400000));
          el(f,'small','台灣時間，截止不可晚於任一獎項的兌換期限。');
          const chance=input('中獎率 (%)',100,'number');
          const attempts=input('每人抽幾次',1,'number',9);
          const list=el(f,'div');
          const total=el(f,'strong','尚未勾選獎項');
          const save=submit('建立聯合活動，送出待核准',()=>{
            const starts=parseTime(start.value),ends=parseTime(end.value);
            if(!(starts<ends&&ends>Date.now()))throw Error('請確認開始和截止時間。');
            if([...choices.values()].some(o=>o.expires<ends))throw Error('請縮短活動時間，或取消勾選期限較早的獎項。');
            return {action:'joint',title:title.value,starts,ends,winChancePercent:Number(chance.value),
              drawsPerMember:Number(attempts.value),offerIds:[...choices.keys()]};
          });
          update=()=>{
            const rows=[...choices.values()],n=rows.reduce((s,o)=>s+o.quantity,0);
            total.textContent='已選 '+rows.length+' 個獎項，共 '+n+' 份'+(rows.length>10||n>10000?'，上限 10 項、10,000 份':'');
            save.disabled=!n||rows.length>10||n>10000;
          };
          update();
          append(list,result);
        }else{
          el(f,'p','提報僅供總管選獎。原商品的售價、庫存與公開狀態不變。');
          const label=el(f,'label','獎項來源'),source=el(label,'select');
          el(source,'option','新增紅包專用優惠券').value='coupon';
          el(source,'option','新增紅包專用商品').value='product';
          const catalog=new Map();
          for(const p of result.products){
            catalog.set('item:'+p.id,p);
            el(source,'option','商城 · '+p.title).value='item:'+p.id;
          }
          const preview=el(f,'div'),name=input('獎項名稱');
          const quantity=input('贊助份數',1,'number',10000);
          const expires=input('兌換期限（台灣時間）',formatTime(Date.now()+30*86400000));
          const terms=input('兌換條件','','text',300);
          terms.placeholder='例如到店出示兌換碼，每次限用一張';
          source.onchange=()=>{
            const p=catalog.get(source.value);preview.replaceChildren();
            name.value=p?.title||'';photo(preview,p?.image_url);
          };
          if(productId){
            if(!catalog.has('item:'+productId)){
              f.replaceChildren();el(f,'p','請從本人已上架的商品提報。');return;
            }
            source.value='item:'+productId;source.onchange();
          }
          submit('送出獎項提報',()=>{
            const until=parseTime(expires.value);
            if(!(until>Date.now()))throw Error('請確認兌換期限，例如 '+formatTime(Date.now()+30*86400000));
            return {action:'propose',kind:source.value==='coupon'?'coupon':'product',name:name.value,
              productId:catalog.get(source.value)?.id,quantity:Number(quantity.value),expires:until,terms:terms.value};
          });
          const panel=el(page,'article');
          el(panel,'h3','到店核銷');redeemPanel(panel,true);
          el(page,'h3','我的提報');
          append(page,result);
        }
        function append(list,batch){
          if(!batch.offers.length)el(list,'p',selecting?'目前沒有待選獎項。':'尚未提報獎項。','pp-empty');
          const stages={pending:'已選用，待核准',active:'已上架',paused:'暫停中',closed:'已結束'};
          for(const o of batch.offers){
            const card=el(list,selecting?'label':'article',null,'pp-import');
            if(selecting){
              const check=el(card,'input');check.type='checkbox';
              check.style.cssText='width:22px;height:22px;min-height:22px;float:right;accent-color:#b2201d';
              check.setAttribute('aria-label','選取 '+o.store_name+' '+o.name);
              check.onchange=()=>{if(check.checked)choices.set(o.id,o);else choices.delete(o.id);update();};
            }
            el(card,'strong',o.store_name+' · '+o.name);
            photo(card,o.image_url);
            el(card,'p',kinds[o.kind]+' × '+o.quantity+' 份');
            el(card,'p',o.terms);el(card,'small',date(o.expires)+' 前兌換');
            if(!selecting){
              el(card,'strong',o.campaign?o.title+' · '+stages[o.state]:o.expires<=Date.now()?'已過期':'等待總管選用');
              if(o.campaign&&o.state!=='pending')button(card,'查看本店中獎名單',()=>showWinners({id:o.campaign,title:o.title},true),'pp-wide');
              if(!o.campaign&&o.expires>Date.now())button(card,'撤回提報',()=>{
                if(confirm('撤回「'+o.name+'」？'))void run(async()=>{
                  await api({action:'withdraw',id:o.id});card.remove();status.textContent='已撤回提報。';
                });
              });
            }
          }
          if(batch.next){
            const more=button(list,'載入更多獎項',()=>run(async()=>{
              const next=await api(null,path+'&before='+batch.next);more.remove();append(list,next);
            }),'pp-wide');
          }
        }
      },'讀取獎項…');
    }
    function redeemPanel(panel,provider=false){
      const input=el(panel,'input');
      input.placeholder='16 碼商品或優惠券兌換碼';input.maxLength=22;
      input.setAttribute('aria-label','兌換碼');
      const result=el(panel,'div');
      input.oninput=()=>result.replaceChildren();
      button(panel,'查驗兌換碼',()=>run(async()=>{
        result.replaceChildren();const code=input.value;
        const {record:r}=await api({action:'check',code,provider});
        el(result,'p',r.store_name+' · '+r.title+' · '+r.prize.name);
        button(result,'確認已交付並核銷',()=>run(async()=>{
          await api({action:'redeem',code,provider,id:r.id});
          input.value='';result.textContent='核銷完成';
        }),'pp-main');
      }),'pp-wide');
    }
    function showWinners(campaign,fromOffers=false){
      const params=new URLSearchParams({winners:!fromOffers&&!vendor&&data.admin&&campaign?'admin':'shop'});
      if(campaign)params.set('campaign',campaign.id);
      const path='?'+params;
      const append=result=>{
        for(const r of result.records){
          const card=el(page,'article');
          el(card,'small',r.store_name+' · '+r.title);
          el(card,'h3',r.name+' · '+r.status);
          el(card,'strong',r.prize);
          el(card,'p','中獎時間 '+date(r.drawn));
          el(card,'p','券碼末四碼 '+r.tail);
          el(card,'small',r.redeemed!=null?'核銷時間 '+date(r.redeemed):'兌換期限 '+date(r.expires));
        }
        if(result.next){
          const more=button(page,'載入更多中獎紀錄',()=>run(async()=>{
            const next=await api(null,path+'&before='+result.next);
            more.remove();append(next);
          }),'pp-wide');
        }
      };
      return run(async()=>{
        const result=await api(null,path);
        page.replaceChildren();page.scrollTop=0;
        const bar=el(page,'div',null,'pp-row');
        button(bar,fromOffers?'返回獎項專區':vendor?'返回廠商專區':'返回管理',()=>fromOffers?openOffers():vendor?box.close():go('manage'));
        button(bar,'重新整理',()=>showWinners(campaign,fromOffers));
        el(page,'h3','紅包中獎名單');
        el(page,'p',campaign?campaign.title:'本店提供的商品與優惠券');
        const {total,redeemed,expired}=result.stats;
        const stats=el(page,'article');
        el(stats,'strong','中獎 '+total+' 筆 · 已核銷 '+redeemed+' 筆');
        el(stats,'p','待核銷 '+(total-redeemed-expired)+' 筆 · 已過期 '+expired+' 筆');
        el(stats,'small','核銷率 '+(total?(100*redeemed/total).toFixed(1)+'%':'—'));
        if(!total)el(page,'p','目前沒有中獎紀錄。','pp-empty');
        append(result);
      },'讀取中獎名單…');
    }
    function management(){
      const now=Date.now();
      const reviewable=g=>g.state==='pending'&&g.ends>now;
      let queue;
      if(data.admin&&(manage||mobileEntry)){
        const count=data.campaigns.filter(reviewable).length;
        queue=el(page,'section');
        queue.setAttribute('aria-label','抽紅包核准區');
        const bar=el(queue,'div',null,'pp-row');
        el(bar,'h3','待核准活動（'+count+'）');
        button(bar,'重新整理',()=>go('manage'));
        if(!count)el(queue,'p','目前沒有待核准的活動。','pp-empty');
      }
      const panel=el(page,'article');
      el(panel,'h3',data.admin?'活動管理':data.shop.name);
      const row=el(panel,'div',null,'pp-row');
      if(data.admin){
        button(row,'建立全站活動',()=>editor(false),'pp-primary');
        button(row,'勾選店家獎項',()=>openOffers(true));
      }
      if(data.shop){
        button(row,'紅包獎項專區',()=>openOffers());
        button(row,'提報店家活動',()=>editor(true));
        button(row,'本店中獎名單',()=>showWinners());
      }
      redeemPanel(panel);
      for(const item of data.pending||[]){
        const card=el(page,'article');
        el(card,'p',item.title+' · '+date(item.drawn)+' 購物金待確認');
        verify(card,item.id,'manage');
      }
      const labels={pending:'待審核',active:'已上架',paused:'已暫停',closed:'已結束'};
      for(const g of data.campaigns){
        const card=el(queue&&reviewable(g)?queue:page,'article');
        el(card,'small',g.store_name+' · '+(g.ends<=now?'已到期':labels[g.state]));
        el(card,'h3',g.title);el(card,'p',lines(g));
        el(card,'p','每人 '+g.attempts+' 次 · 中獎率 '+g.chance+'% · '+(g.unlimited?'不限量，購物金總額無上限':'剩餘 '+g.remaining+' 份'));
        el(card,'small',date(g.starts)+' 至 '+date(g.ends));
        if(!g.prizes.some(p=>p.storeName))el(card,'small','兌換期限 '+date(g.expires));
        if(g.sponsored&&g.state!=='pending')button(card,'查看中獎名單',()=>showWinners(g),'pp-wide');
        if(!data.admin||g.state==='closed')continue;
        const actions=el(card,'div',null,'pp-row');
        function change(label,state){
          button(actions,label,()=>{
            const budget=g.unlimited?null:g.prizes.reduce((total,p)=>total+(p.amount||0)*p.quantity,0);
            const warning=g.unlimited?'不限量，每人 '+g.attempts+' 次。購物金總額無上限，中獎後自動入帳。':
              budget?'本場購物金上限 '+budget.toLocaleString()+' 點，中獎後自動入帳。':'';
            if(!window.confirm('確認'+label+'「'+g.title+'」？'+(state==='active'&&warning?'\n'+warning:'')))return;
            void run(async()=>{await api({action:'state',state,id:g.id,revision:g.revision,...(g.unlimited&&state==='active'?{confirmUnlimited:true}:{})});await load('manage');});
          },state==='active'?'pp-primary':'');
        }
        if(g.ends>now){
          if(g.state==='active')change('暫停','paused');
          else change(g.state==='pending'?'核准上架':'恢復上架','active');
        }
        change(g.state==='pending'?'不予上架':'結束活動','closed');
      }
    }
    function editor(shop){
      void run(async()=>{
        const lib=await import('./envelope-import.mjs?v=5');
        if(valid())renderEditor(shop,lib);
      },'準備表單…');
    }
    function renderEditor(shop,{formatTime,parseTime,readFile,template,textRows,isPointRatioCopy,pointRatioDraft,pointPool}){
      reset();const f=el(page,'form');
      el(f,'h3',shop?'提報活動 · '+data.shop.name:'建立全站活動');
      const quick=el(f,'section',null,'pp-import');
      el(quick,'strong','AI 快速帶入');
      el(quick,'small','用自己的話描述活動，0 點代表銘謝惠顧。可直接判讀的文案和範例 Excel 在本機處理，其他文案與圖片交給 AI。Excel 只讀第一張工作表，其他格式會先詢問。');
      const actions=el(quick,'div',null,'pp-row');
      const file=el(quick,'input');
      file.type='file';file.hidden=true;
      file.accept='.jpg,.jpeg,.png,image/jpeg,image/png,.xlsx,.xls';
      button(actions,'上傳圖片或 Excel',()=>file.click(),'pp-primary');
      button(actions,'下載 Excel 範例',()=>run(()=>template(valid),'準備範例…'));
      const label=el(quick,'label','活動文案');
      const copy=el(label,'textarea');
      copy.rows=4;copy.placeholder='輸入或貼上活動內容，例如七成機會拿到 100 點，其餘銘謝惠顧。';
      const footer=el(quick,'div',null,'pp-copy-actions');
      const counter=el(footer,'small');
      const fill=button(footer,'AI 帶入表單',()=>importDraft(recognize=>
        pointRatioDraft(copy.value,shop)??recognize({rows:textRows(copy.value)})),'pp-primary');
      const meter=el(quick,'div',null,'pp-progress');
      meter.setAttribute('role','progressbar');
      meter.hidden=true;meter.setAttribute('aria-label','正在帶入活動資料');
      const feedback=el(quick,'div',null,'pp-note');
      const remaining=()=>Math.max(0,Math.ceil((nextImportAt-Date.now())/1000));
      let importing=false,countdown;
      function syncButton(){
        clearTimeout(countdown);
        if(!f.isConnected||!valid())return;
        const local=isPointRatioCopy(copy.value);
        const wait=local?0:remaining(),length=copy.value.trim().length;
        fill.disabled=importing||wait>0||!length||length>8000;
        fill.textContent=importing?'帶入中…':wait?'請等 '+wait+' 秒':local?'直接帶入表單':'AI 帶入表單';
        if(wait&&!importing)countdown=setTimeout(syncButton,500);
      }
      copy.oninput=()=>{
        const length=copy.value.trim().length;
        syncButton();
        counter.textContent=length>8000?'超過 8,000 字，請縮短文案':length.toLocaleString('zh-TW')+' / 8,000 字';
      };
      copy.oninput();
      el(f,'p','台灣時間，直接輸入 2026/12/29/14:00 或 202612291400。送出後由總管核准。');
      function field(parent,name,type,value,max){
        const label=el(parent,'label',name);
        const input=el(label,'input');
        input.type=type;input.required=true;
        if(type==='number'){input.min=1;input.max=max;input.step=1;}
        if(type==='text')input.maxLength=100;
        input.value=value;
        return input;
      }
      const title=field(f,'活動名稱','text','');
      const ratios=el(f,'section',null,'pp-import');
      ratios.hidden=true;
      let readPool,unlimited=false;
      function renderRatios(draft){
        ratios.hidden=false;
        el(ratios,'strong','點數紅包分配');
        const miss=100-draft.winChancePercent;
        el(ratios,'p','中獎率 '+draft.winChancePercent+'% · 銘謝惠顧 '+miss+'%');
        if(unlimited){
          el(ratios,'strong','不限量 · 購物金總額無上限');
          for(const p of draft.prizes)el(ratios,'p',p.amount+' 點　'+p.percent+'%');
          el(ratios,'small','每抽獨立判定，中獎後自動入帳。活動截止或暫停時停止抽獎。');
          readPool=()=>pointPool(draft);
          return;
        }
        if(miss)el(ratios,'small','按抽數換算備獎數量，每抽獨立判定。銘謝惠顧不占庫存，獎品送完為止。');
        const total=field(ratios,miss?'備獎換算基準（抽）':'紅包總數（包）','number','',10000);
        total.min=total.step=draft.step;
        total.inputMode='numeric';
        total.placeholder='請輸入 '+draft.step+' 的倍數，最多 10,000';
        const options=el(ratios,'div',null,'pp-row');
        for(const n of [draft.step,100,1000].filter((v,i,a)=>a.indexOf(v)===i)){
          button(options,n+(miss?' 抽':' 包'),()=>{total.value=n;refresh();});
        }
        const summary=el(ratios,'div');
        summary.setAttribute('aria-live','polite');
        function refresh(){
          const pool=pointPool(draft,total.valueAsNumber);
          const hint='請填 1 至 10,000 之間、可被 '+draft.step+' 整除的數量。';
          total.setCustomValidity(!pool&&total.value?hint:'');
          summary.replaceChildren();
          draft.prizes.forEach((p,i)=>el(summary,'p',p.amount+' 點　'+p.percent+'%'+(pool?'　→　'+pool[i].quantity+' 包':'')));
          if(pool){
            const budget=pool.reduce((s,p)=>s+p.amount*p.quantity,0);
            el(summary,'strong','共 '+pool.reduce((s,p)=>s+p.quantity,0)+' 包，購物金上限 '+budget.toLocaleString('zh-TW')+' 點');
          }else el(summary,'small',total.value?hint:'選擇數量後，會自動計算各獎項份數與總點數。');
          return pool;
        }
        total.oninput=refresh;
        refresh();
        readPool=refresh;
      }
      function dateField(label,days){
        const input=field(f,label,'text',formatTime(Date.now()+days*86400000));
        input.placeholder='2026/12/29/14:00';input.autocomplete='off';
        input.onfocus=()=>input.select();
        input.oninput=()=>input.setCustomValidity('');
        input.onblur=()=>{
          const ms=parseTime(input.value);
          if(Number.isFinite(ms))input.value=formatTime(ms);
          input.setCustomValidity(input.value&&!Number.isFinite(ms)?'請確認日期及 24 小時制時間，例如 2026/12/29/14:00':'');
        };
        return input;
      }
      const start=dateField('開始',0),end=dateField('截止',7),expiry=dateField('兌換期限',30);
      const row=el(f,'div',null,'pp-row');
      const chance=field(row,'中獎率 (%)','number',100,100);
      const attempts=field(row,'每人抽幾次','number',1,9);
      const odds=el(f,'p');
      chance.oninput=()=>{
        odds.textContent=unlimited?'不限量仍適用每人抽獎次數。':(chance.validity.valid?'銘謝惠顧 '+(100-chance.valueAsNumber)+'%。':'')+'中獎後依獎品數量隨機分配，送完為止。';
      };
      chance.oninput();
      const list=el(f,'div');
      function add(prize){
        if(list.children.length>=10)return;
        const panel=el(list,'fieldset'),kind=el(panel,'select');
        kind.setAttribute('aria-label','獎品類型');kind.required=true;
        if(prize&&!prize.kind)el(kind,'option','請選擇獎品類型').value='';
        for(const k of shop?['coupon','product']:Object.keys(kinds))el(kind,'option',kinds[k]).value=k;
        if(prize)kind.value=prize.kind;
        const name=field(panel,'獎品名稱及使用條件','text',prize?.name||'');
        const amount=field(panel,'每份購物金','number',prize?(prize.amount??''):10,10000);
        const qty=field(panel,'份數','number',prize?(prize.quantity??''):1,10000);
        kind.onchange=()=>{
          name.parentNode.hidden=name.disabled=kind.value==='credit';
          amount.parentNode.hidden=amount.disabled=kind.value!=='credit';
        };
        kind.onchange();
        button(panel,'移除此獎品',()=>{if(list.children.length>1)panel.remove();});
        panel.value=()=>({kind:kind.value,quantity:Number(qty.value),...(kind.value==='credit'?{amount:Number(amount.value)}:{name:name.value})});
      }
      let dirty=false;
      f.oninput=e=>{if(e.target!==file&&e.target!==copy)dirty=true;};
      add();const more=button(f,'＋ 增加獎品',()=>{dirty=true;add();},'pp-wide');
      file.onchange=()=>{
        const selected=file.files[0];file.value='';
        if(selected)importDraft((recognize,active)=>readFile(selected,shop,recognize,active));
      };
      function importDraft(read){
        if(busy||!valid())return;
        if(dirty&&!confirm('匯入會取代目前表單，缺少的欄位將留白。要繼續嗎？'))return;
        const active=()=>valid()&&f.isConnected;
        const started=Date.now();
        let stage='正在讀取資料',sentAt=0;
        const update=()=>{
          const seconds=Math.floor((Date.now()-started)/1000);
          feedback.textContent=stage+'… 已等待 '+seconds+' 秒';
        };
        importing=true;
        syncButton();
        meter.hidden=false;
        feedback.className='pp-note';
        update();
        feedback.scrollIntoView({block:'nearest'});
        const timer=setInterval(update,1000);
        void run(async()=>{
          const draft=await read(async payload=>{
            if(!active())return;
            if(remaining())throw Error('請等倒數結束後再使用 AI 辨識。');
            stage='AI 正在辨識活動與獎品';
            status.textContent='AI 辨識中，請稍候。';
            update();
            sentAt=Date.now();
            const result=await api({scope:shop?'shop':'platform',...payload},'?import=1');
            nextImportAt=sentAt+15000;
            if(!Array.isArray(result.draft?.prizes))throw Error('未收到完整的活動資料，請稍後再試。');
            return result.draft;
          },active);
          if(!active())return;
          if(!draft){
            feedback.textContent=status.textContent='已取消帶入，原表單未變更。';
            return;
          }
          for(const [input,value] of [[title,draft.title],[start,draft.starts],[end,draft.ends],
            [expiry,draft.expires],[chance,draft.winChancePercent],[attempts,draft.drawsPerMember]]){
            input.setCustomValidity('');input.value=value??'';
          }
          list.replaceChildren();
          ratios.replaceChildren();ratios.hidden=true;readPool=null;
          more.style.display=draft.step?'none':'';
          unlimited=!!draft.step&&draft.unlimited===true;
          chance.readOnly=!!draft.step;
          chance.oninput();
          if(draft.step)renderRatios(draft);
          else if(draft.prizes.length)draft.prizes.forEach(add);
          else add({});
          dirty=true;f.classList.add('pp-imported');
          const missing=f.querySelector('input:invalid,select:invalid');
          const first=missing?.closest('label')?.firstChild?.textContent||'獎品類型';
          feedback.className='pp-note pp-success';
          feedback.textContent=status.textContent=draft.step?'已帶入中獎率 '+draft.winChancePercent+'%、銘謝惠顧 '+(100-draft.winChancePercent)+'%。'+(unlimited?'不限量，請核對後送審。':'請確認備獎數量。'):'已帶入 '+draft.prizes.length+' 種獎品。'+(missing?'請補填「'+first+'」等標示欄位，':'')+'核對後再送審。';
          title.parentNode.scrollIntoView({block:'start'});
        },'讀取資料中…',error=>{
          let reason=error.name==='Error'?error.message:'連線中斷，請檢查網路後再試。';
          if(error.status===429){
            nextImportAt=Date.now()+15000;
            reason='辨識次數受限，請等倒數結束再試。若今日已用滿 60 次，請明天再試或手動填寫。';
          }else if(error.name==='TimeoutError'||error.name==='AbortError'){
            reason='辨識逾時，請稍後再試或手動填寫。';
          }else if(error.name==='SyntaxError'){
            reason='伺服器回應異常，請稍後再試。';
          }
          if(sentAt&&[422,502].includes(error.status))nextImportAt=sentAt+15000;
          feedback.className='pp-note pp-failure';
          feedback.textContent='帶入失敗。'+reason;
          status.textContent='未帶入資料，已保留原文和表單。';
          feedback.scrollIntoView({block:'nearest'});
        }).finally(()=>{
          clearInterval(timer);
          importing=false;
          meter.hidden=true;
          if(active())syncButton();
        });
      }
      const id=crypto.randomUUID();
      el(f,'button','送出待審核','pp-main').type='submit';
      button(f,'取消',()=>go('manage'),'pp-wide');
      f.onsubmit=event=>{
        event.preventDefault();
        const time=input=>parseTime(input.value);
        if(!(time(start)>=0&&time(start)<time(end)&&time(end)>Date.now()&&time(expiry)>=time(end))){
          status.textContent='請確認時間格式。截止須晚於開始及現在，兌換期限不可早於截止。';
          return;
        }
        void run(async()=>{
          const prizes=readPool?readPool():Array.from(list.children,p=>p.value());
          if(!prizes)throw Error('請確認備獎數量符合分配比例。');
          await api({action:'create',id,scope:shop?'shop':'platform',title:title.value,starts:time(start),ends:time(end),
            expires:time(expiry),winChancePercent:Number(chance.value),drawsPerMember:Number(attempts.value),
            prizes,...(unlimited?{unlimited:true}:{})});
          await load('manage');status.textContent='已送出，待總管核准。';
        });
      };
    }
    if(vendor){
      if(proposal!==null){
        button(page,'重新載入獎項',()=>openOffers(false,proposal),'pp-wide');
        openOffers(false,proposal);
        return;
      }
      button(page,'重新載入名單',()=>showWinners(),'pp-wide');
      showWinners();
      return;
    }
    button(page,'重新載入',()=>go(mode),'pp-wide');
    go(mode);
  }
  window.openVendorEnvelopeOffers=(isCurrent,productId='')=>show(false,isCurrent,productId);
  window.openVendorEnvelopeWinners=isCurrent=>show(false,isCurrent);
  for(const b of document.querySelectorAll('[data-envelope-open]'))b.onclick=()=>show(b.dataset.envelopeOpen==='manage');
  if(auto){
    const timer=setInterval(()=>{
      if(!document.body.classList.contains('home-page')||!token())return;
      clearInterval(timer);show();
    },350);
    setTimeout(()=>clearInterval(timer),60000);
  }
})();
