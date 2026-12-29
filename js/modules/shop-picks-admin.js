// This dialog is shared by the desktop dashboard and the mobile admin directory.
export function openShopPicks(panel,api,active){
  if (!active() || panel.querySelector('.shop-picks-admin')) return;
  const box=document.createElement('dialog');
  box.className='shop-picks-admin';
  box.setAttribute('aria-label','首頁優選商品');
  box.innerHTML=`<header><h2>首頁優選商品</h2><button type="button" data-close>關閉</button></header>
    <p>依勾選順序顯示，最多 10 家。同店改選會替換原商品，空位由新上架商品補齊。</p>
    <div data-selected></div>
    <form><input type="search" maxlength="80" placeholder="搜尋商品或店名" aria-label="搜尋商品或店名"><button>搜尋</button></form>
    <div data-results></div>
    <footer><span role="status"></span><button type="button" data-reload>重新載入</button><button type="button" data-save>儲存</button></footer>`;
  panel.append(box);
  const current=()=>active()&&box.open;
  const get=selector=>box.querySelector(selector);
  const results=get('[data-results]'),chosen=get('[data-selected]'),search=get('input');
  const status=get('[role=status]'),save=get('[data-save]'),reload=get('[data-reload]');
  const picks=new Map();
  let version,query='',busy=false;
  function lock(value){
    busy=value;
    for(const input of box.querySelectorAll('input,button'))input.disabled=value;
    get('[data-close]').disabled=false;
    save.disabled=value||version===undefined;
  }
  function sync(){
    for(const input of results.querySelectorAll('input'))input.checked=picks.get(input.dataset.shop)?.id===input.value;
    chosen.replaceChildren();
    for(const [id,p] of picks){
      const remove=document.createElement('button');
      remove.type='button';
      remove.textContent=p.shop_name+' · '+p.title+' ×';
      remove.setAttribute('aria-label','移除 '+p.title);
      remove.onclick=()=>{if(!busy&&current()){picks.delete(id);sync();}};
      chosen.append(remove);
    }
    status.textContent='已選 '+picks.size+' / 10 家';
  }
  function row(p){
    const label=document.createElement('label'),check=document.createElement('input'),text=document.createElement('span');
    check.type='checkbox';check.value=p.id;check.dataset.shop=p.shop.id;
    text.textContent=p.title+' ｜ '+p.shop.name+' · NT$ '+(p.price_cents/100).toLocaleString('zh-TW');
    check.onchange=()=>{
      if(!current()||busy)return;
      if(!check.checked)picks.delete(p.shop.id);
      else if(picks.size===10&&!picks.has(p.shop.id)){
        check.checked=false;status.textContent='已選滿 10 家，請先移除一家。';return;
      } else picks.set(p.shop.id,{id:p.id,title:p.title,shop_name:p.shop.name});
      sync();
    };
    label.append(check,text);
    return label;
  }
  async function load(reset=false,after=''){
    if(busy||!current())return;
    if(reset)version=undefined;
    lock(true);status.textContent='載入中…';
    try{
      if(reset){
        const list=await api('/home-picks');
        if(!current())return;
        picks.clear();
        for(const item of list.products)if(item.selected)picks.set(item.shop_id,item);
        version=list.version;sync();
      }
      const page=await api('/products?'+new URLSearchParams({q:query,after}));
      if(!current())return;
      if(!after){results.replaceChildren();results.scrollTop=0;}
      else results.querySelector('button')?.remove();
      results.append(...page.products.map(row));
      if(!results.children.length)results.textContent='沒有符合的上架商品';
      if(page.next){
        const more=document.createElement('button');
        more.type='button';more.textContent='更多商品';more.onclick=()=>load(false,page.next);
        results.append(more);
      }
      sync();
    }catch{if(current())status.textContent='讀取失敗，請重試。';}
    finally{if(current())lock(false);}
  }
  get('form').onsubmit=event=>{
    event.preventDefault();event.stopPropagation();
    if(!busy){query=search.value.trim();void load();}
  };
  save.onclick=async()=>{
    if(!current()||busy||version===undefined)return;
    lock(true);get('[data-close]').disabled=true;status.textContent='儲存中…';
    try{
      const response=await api('/admin/home-picks',{version,ids:Array.from(picks.values(),p=>p.id)},true);
      if(!current())return;
      version=response.version;
      status.textContent='已儲存 '+picks.size+' 家';
    }catch(error){
      if(!current())return;
      if(error.status===409)version=undefined;
      status.textContent=error.message||'請重新載入確認儲存結果。';
    }finally{if(current())lock(false);}
  };
  reload.onclick=()=>load(true);
  get('[data-close]').onclick=()=>box.close();
  box.onclose=()=>box.remove();
  box.showModal();
  void load(true);
}
