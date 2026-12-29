function rects(canvas){
 const {width:w,height:h}=canvas,bytes=canvas.getContext('2d').getImageData(0,0,w,h).data;
 const flag=new Uint8Array(w*h),q=new Int32Array(w*h),boxes=[];
 for(let i=0;i<flag.length;i++){
  const j=4*i,a=bytes[j],b=bytes[j+1],d=bytes[j+2],lo=Math.min(a,b,d);
  if(lo>172&&Math.max(a,b,d)-lo<32)flag[i]=1;
 }
 for(let p=0;p<flag.length;p++)if(flag[p]){
  let x1=w,y1=h,x2=0,y2=0,k=0,n=1;
  flag[p]=0;q[0]=p;
  while(k<n){
   const s=q[k++],x=s%w,y=(s/w)|0;
   x1=Math.min(x1,x);x2=Math.max(x2,x);y1=Math.min(y1,y);y2=Math.max(y2,y);
   if(x<w-1&&flag[s+1]){flag[s+1]=0;q[n++]=s+1;}
   if(x&&flag[s-1]){flag[s-1]=0;q[n++]=s-1;}
   if(flag[s+w]){flag[s+w]=0;q[n++]=s+w;}
   if(flag[s-w]){flag[s-w]=0;q[n++]=s-w;}
  }
  if(n>w*h/750)boxes.push({x:x1,y:y1,w:x2+1-x1,h:y2+1-y1,n});
 }
 return boxes;
}
// Identify the stepped three-column table, including both label cells.
// Rotate coordinates instead of decoding the entire image four times.
export function findPostalTable(boxes,width,height){
  const tables=[];
  for(let turn=0;turn<4;turn++){
    const cells=boxes.filter(b=>b.w>3.5*b.h&&b.w<7*b.h&&b.n>b.w*b.h*.47);
    for(const left of cells){
      const {x,y,w,h}=left;
      const right=cells.find(b=>Math.abs(b.x-x-w)<.15*h&&Math.abs(b.y-y)<.18*h&&Math.abs(b.w-w)<.1*w&&Math.abs(b.h-h)<.2*h);
      if(!right)continue;
      const header=b=>cells.some(t=>Math.abs(t.x-b.x)<.15*h&&Math.abs(t.y+t.h-b.y)<.18*h&&Math.abs(t.w-b.w)<.1*w);
      if(!header(left)||!header(right))continue;
      const code=cells.find(b=>Math.abs(b.x+b.w-x-w)<.18*h&&Math.abs(b.y-y+1.75*h)<.4*h&&Math.abs(b.w/w-.75)<.1);
      if(code)tables.push({turn,left,right,code});
    }
    boxes=boxes.map(b=>({...b,x:height-b.y-b.h,y:b.x,w:b.h,h:b.w}));
    [width,height]=[height,width];
  }
  if(tables.length>1)throw Error('請只拍一個帳戶，再重新辨識。');
  return tables[0];
}
function render(image,limit,turn){
  const scale=Math.min(1,limit/Math.max(image.naturalWidth,image.naturalHeight));
  const w=Math.max(1,Math.round(image.naturalWidth*scale)),h=Math.max(1,Math.round(image.naturalHeight*scale));
  const canvas=document.createElement('canvas');
  canvas.width=turn%2?h:w;
  canvas.height=turn%2?w:h;
  const ctx=canvas.getContext('2d');
  if(!ctx)throw Error('無法處理圖片，請手動填寫。');
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.translate(canvas.width/2,canvas.height/2);
  ctx.rotate(turn*Math.PI/2);
  ctx.drawImage(image,-w/2,-h/2,w,h);
  return canvas;
}
async function crop(canvas,box,stretch,binary){
 const {x,y,w,h}=box,can=document.createElement('canvas');
 const height=96,width=Math.round(w/h*height*stretch);
 can.width=width+36;can.height=height+36;
 const g=can.getContext('2d');
 g.fillStyle='#fff';g.fillRect(0,0,can.width,can.height);
 g.drawImage(canvas,x+w*.035,y+h*.11,w*.93,h*.78,18,18,width,height);
 const pixels=g.getImageData(0,0,can.width,can.height);
 const d=pixels.data;
 for(let i=0;i<d.length;i+=4)d[i]=d[i+1]=d[i+2]=binary?(d[i+1]<binary?0:255):(d[i+1]-70)*1.7;
 g.putImageData(pixels,0,0);
 return (await new Promise(r=>can.toBlob(r))).arrayBuffer()
}
async function recognize(canvas,table,signal){
  const list=[];
  for(const box of [table.code,table.left,table.right]){
    for(const [scale,threshold] of (box===table.code?[[1,0],[.95,162]]:[[.8,0],[.9,162]])){
      list.push(await crop(canvas,box,scale,threshold));
    }
  }
  // The holder occupies the line below both digit cells, to the right of 戶 名.
  // Read several aspect ratios because passbook printers stretch Chinese glyphs.
  const {x,y,w,h}=table.left;
  const row={x:x+w*.5,y:y+h*1.275,w:w*1.5,h:h*1.19};
  const names=[];
  if(row.y+row.h<=canvas.height){
    for(const [scale,threshold] of [[.51,170],[.54,180],[.56,0],[.56,170],[.58,180],[1,0],[1,170],[.96,155]]){
      names.push(await crop(canvas,row,scale,threshold));
    }
  }
  if(signal.aborted)return null;
  return new Promise(resolve=>{
    const worker=new Worker(new URL('./postal-ocr-worker.js?v=3',import.meta.url));
    let account='';
    function finish(holder=''){
      worker.terminate();
      clearTimeout(timer);
      signal.removeEventListener('abort',cancel);
      resolve({account,holder});
    }
    const cancel=()=>finish();
    let timer=setTimeout(cancel,20000);
    signal.addEventListener('abort',cancel,{once:true});
    worker.onerror=cancel;
    worker.onmessage=({data})=>{
      if(data?.digits){
        account=postalAccount(data.digits);
        if(!account||!names.length)return finish();
        clearTimeout(timer);
        timer=setTimeout(cancel,9000);
      }else finish(postalHolder(data?.names));
    };
    worker.postMessage({digits:list,names},[...list,...names]);
  });
}

export function postalHolder(readings){
  if(!Array.isArray(readings))return '';
  // A weak or conflicting reading must not invent a missing account holder.
  const votes=new Map();
  for(const result of readings){
    const name=String(result?.value||'').replace(/\s/g,'');
    if(!/^\p{Script=Han}{2,24}$/u.test(name)||/戶名|帳號|郵局/.test(name)||!(result.confidence>=60))continue;
    const vote=votes.get(name)||{count:0,strong:0};
    vote.count++;
    if(result.confidence>=70)vote.strong++;
    votes.set(name,vote);
  }
  for(const [name,vote] of votes){
    if(vote.count>=3&&vote.strong>=2&&![...votes.values()].some(other=>other!==vote&&other.strong>=1))return name;
  }
  return '';
}

export function postalAccount(readings){
  if(!Array.isArray(readings)||readings.length!==6)return '';
  const digits=[];
  for(let i=0;i<6;i+=2){
    const a=readings[i],b=readings[i+1];
    if(!(a?.confidence>=80&&b?.confidence>=80)||a.value!==b.value)return '';
    if(i===0?a.value!=='700':!/^\d{7}$/.test(a.value))return '';
    digits.push(a.value);
  }
  return digits[1]+digits[2];
}

export function reviewAccount(draft,scan){
  if(!['bank_account','bank_code','bank_name','bank_holder'].every(k=>typeof draft?.[k]==='string')||
    !/^\d{5,24}$/.test(draft.bank_account))throw Error('無法確認完整帳號，請手動填寫。');
  const account=draft.bank_account;
  const postal=draft.bank_code==='700'||/郵政|郵局/.test(draft.bank_name);
  if(scan.table){
    const local=scan.account;
    if(!/^\d{14}$/.test(local))throw Error('無法核對郵局代碼、局號和帳號。請拍清楚整個表格，或手動填寫。');
    if((draft.bank_code&&draft.bank_code!=='700')||
      !(account===local||account===local.slice(7)||account===local.slice(0,7)||account==='700'+local)){
      throw Error('兩次辨識的帳號不一致，未帶入。請重新拍攝或手動填寫。');
    }
    const holder=scan.holder||draft.bank_holder;
    return {...draft,bank_code:'700',bank_name:'中華郵政',bank_account:local,bank_holder:holder};
  }
  if(postal&&(!/^\d{14}$/.test(account)||(draft.bank_code&&draft.bank_code!=='700'))){
    throw Error('郵局帳戶須有完整的 7 碼局號與 7 碼帳號，請確認兩欄都清楚可見。');
  }
  return draft;
}

export async function prepareBankScan(file,signal){
  if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('請選擇 JPG、PNG 或 WebP 圖片。');
  if(!file.size||file.size>10*1024*1024)throw Error('請選擇 10 MB 內的圖片。');
  const image=new Image(),url=URL.createObjectURL(file);
  try{
    image.src=url;
    try{await image.decode();}catch{throw Error('無法讀取圖片，請重新選擇。');}
    if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>40000000)throw Error('圖片尺寸過大，請縮小後再上傳。');
    const sample=render(image,1280,0);
    const table=findPostalTable(rects(sample),sample.width,sample.height);
    const turn=table?.turn||0;
    let account='',holder='';
    if(table){
      const upright=turn?render(image,1280,turn):sample;
      const result=await recognize(upright,table,signal).catch(()=>null);
      account=result?.account||'';
      holder=result?.holder||'';
      if(!account)throw Error('無法核對郵局代碼、局號與帳號。請拍清楚整個表格或手動輸入。');
    }
    if(signal.aborted)throw Error();
    const canvas=render(image,2560,turn);
    for(const quality of [.96,.86,.75]){
      const base64Image=canvas.toDataURL('image/jpeg',quality);
      if(base64Image.length>32&&base64Image.length<=4*1024*1024*4/3+22)return {base64Image,table:!!table,account,holder};
    }
    throw Error('圖片太大，請只保留帳戶資料區域後再上傳。');
  }finally{URL.revokeObjectURL(url);}
}
