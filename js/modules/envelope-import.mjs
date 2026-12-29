import {columns,readTable,draftFields,formatTime,parseTime} from './envelope-fields.mjs';
export {formatTime,parseTime} from './envelope-fields.mjs';

// The draw engine shuffles a finite pool. Ratios describe that pool, never its size.
export function isPointRatioCopy(value){
  const text=value.normalize('NFKC');
  return /(?:即日起|即刻|現在起|今天起)\s*(?:至|到|~)/.test(text)&&/^\s*\d+\s*點/m.test(text)&&text.includes('%');
}
export function pointRatioDraft(value,shop,now=Date.now()){
  if(!isPointRatioCopy(value))return null;
  if(shop)throw Error('點數紅包限總管建立全站活動，店家只能提報商品或優惠券。');
  const [title,period,...lines]=value.split(/\r\n?|\n/).map(v=>v.trim()).filter(Boolean);
  if(!title||title.length>100)throw Error('請在第一行填寫活動名稱，最多 100 字。');
  const match=period?.normalize('NFKC').match(/^(?:即日起|即刻|現在起|今天起)\s*(?:至|到|~)\s*(.+)$/);
  const end=match?parseTime(match[1]):NaN;
  if(!Number.isFinite(end))throw Error('第二行請填「即日起至2027/1/31/23:59」這樣的日期與時間。');
  if(end<=now)throw Error('活動截止時間已過，請更新文案的截止日期。');
  if(!lines.length||lines.length>10)throw Error('請填寫 1 至 10 種點數紅包。');
  const prizes=lines.map((line,i)=>{
    const m=line.normalize('NFKC').match(/^(\d+)\s*點(?:\s*[、,:/]\s*|\s+)(\d+)\s*%$/);
    if(!m)throw Error('第 '+(i+3)+' 行請用「500點、10%」格式，每行一個獎項。');
    const amount=Number(m[1]),percent=Number(m[2]);
    if(amount<1||amount>10000||percent<1||percent>100)throw Error('每包限 1 至 10,000 點，比例限 1 至 100 的整數百分比。');
    return {kind:'credit',amount,percent};
  });
  if(new Set(prizes.map(p=>p.amount)).size!==prizes.length)throw Error('相同點數請合併成一行。');
  const sum=prizes.reduce((s,p)=>s+p.percent,0);
  if(sum!==100)throw Error('目前比例合計 '+sum+'%，請調整為 100%。');
  const gcd=(a,b)=>b?gcd(b,a%b):a;
  const step=100/prizes.reduce((d,p)=>gcd(d,p.percent),100);
  const ends=formatTime(end);
  return {title,starts:formatTime(now),ends,expires:ends,winChancePercent:100,drawsPerMember:1,prizes,step};
}

export function pointPool(draft,total){
  if(!Number.isInteger(total)||total<1||total>10000||total%draft.step!==0)return null;
  return draft.prizes.map(({amount,percent})=>({kind:'credit',amount,quantity:total*percent/100}));
}

// Use one column of the existing AI text input. Preserve line breaks and surrogate pairs.
export function textRows(value){
  const text=value.trim();
  if(!text||text.length>8000)throw Error('請輸入 1 至 8,000 字的活動文案。');
  const rows=[];
  let cell='';
  for(const char of text){
    if(cell.length+char.length>500){
      rows.push([cell]);cell='';
    }
    cell+=char;
  }
  rows.push([cell]);
  if(JSON.stringify(rows).length>16000)throw Error('特殊字元過多，請縮短文案。');
  return rows;
}

function excel(data){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./envelope-excel.js?v=1',import.meta.url));
    const timer=setTimeout(()=>finish({error:'讀取逾時，請縮小表格或稍後再試。'}),25000);
    function finish(result){
      clearTimeout(timer);
      worker.terminate();
      if(result.error)reject(Error(result.error));
      else resolve(result);
    }
    worker.onerror=()=>finish({error:'無法讀取 Excel，請改用瀏覽器開啟或手動填寫。'});
    worker.onmessage=e=>finish(e.data);
    worker.postMessage(data);
  });
}

export async function template(valid){
  const at=d=>formatTime(Date.now()+86400000*d);
  const {file}=await excel({template:[columns,
    ['好運抽紅包',at(1),at(7),at(30),80,1,'優惠券','消費滿 300 元折 50 元',20,''],
    ['','','','','','','商品','招牌咖啡一杯',10,'']]});
  if(!valid())return;
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([file],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  a.download='抽紅包活動範例.xlsx';
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}

async function photo(file){
  const image=new Image(),url=URL.createObjectURL(file);
  try{
    image.src=url;
    await image.decode();
    const {naturalWidth:w,naturalHeight:h}=image;
    if(!w||!h||w*h>50000000)throw Error();
    const ratio=Math.min(1,2000/Math.max(w,h)),canvas=document.createElement('canvas');
    canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/jpeg',.9);
  }catch{throw Error('圖片無法讀取，請改用清晰的 JPG 或 PNG。');}
  finally{URL.revokeObjectURL(url);}
}
export async function readFile(file,shop,recognize,valid){
  const sheet=/\.xlsx?$/i.test(file.name);
  if(!file.size||file.size>(sheet?5:10)*1048576)throw Error('圖片限 10 MB，Excel 限 5 MB，檔案不可空白。');
  const sig=Array.from(new Uint8Array(await file.slice(0,8).arrayBuffer())).join(',');
  if(sheet){
    if(!sig.startsWith('80,75,3,4,')&&sig!=='208,207,17,224,161,177,26,225')throw Error('請使用 Excel 的 .xlsx 或 .xls 檔。');
    const {rows}=await excel({bytes:await file.arrayBuffer()});
    const raw=readTable(rows);
    if(raw)return draftFields(raw,shop);
    if(!valid()||!window.confirm('表格與範例格式不同。要把第一張工作表的可見資料送交 AI 辨識嗎？請確認沒有個資或機密。'))return;
    return recognize({rows});
  }
  if(!sig.startsWith('255,216,255,')&&sig!=='137,80,78,71,13,10,26,10')throw Error('請選擇 JPG、PNG 或 Excel 檔案。');
  return recognize({image:await photo(file)});
}
