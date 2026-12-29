import {columns,readTable,draftFields,formatTime,parseTime,importFields} from './envelope-fields.mjs?v=3';
export {formatTime,parseTime} from './envelope-fields.mjs?v=3';

// Only take the fast path if every condition is understood. Otherwise send the original copy to AI.
function localRatios(value){
  if(value.length>8000)return null;
  const text=value.normalize('NFKC').replace(/([一二三四五六七八九十])成/g,
    (_,v)=>'〇一二三四五六七八九十'.indexOf(v)*10+'%');
  if(!text.includes('%')||!text.includes('點'))return null;
  const raw={title:'',prizes:[]};
  let remainder=false;
  const token=/\d+\s*點|\d+\s*%|銘謝惠顧|謝謝參加|再接再厲|沒中獎?|未中獎?|落空|沒抽中/g;
  const parts=text.split(/[\r\n;。]+/);
  for(let part of parts){
    part=part.trim();
    if(!part)continue;
    if(/^(?:(?:紅包|獎品|總量|份數|數量|發放|總數|包數|名額)\s*:?\s*)?(?:不限量|無限量|不限數量|不限制數量|無上限|不限)$/.test(part)&&part!=='不限'){
      raw.unlimited=true;continue;
    }
    const period=part.match(/^(?:即日起|即刻|現在起|今天起)\s*(?:至|到|~)\s*(\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?(?:[T/]|\s+)\s*\d{1,2}:\d{2}|\d{12})$/);
    if(period&&!raw.ends){raw.ends=period[1];raw.startsNow=true;continue;}
    const attempts=part.match(/^每人(?:可|限)?抽?\s*(\d+)\s*次$/);
    if(attempts&&!raw.drawsPerMember){raw.drawsPerMember=Number(attempts[1]);continue;}
    if(!raw.title&&!/[\d%]|即日起|每人|截止|未中|謝謝|惠顧|沒中/.test(part)&&
       (part.endsWith('紅包')||part.endsWith('活動')||part.endsWith('抽獎'))){
      raw.title=part;continue;
    }
    if(!remainder&&/(?:其餘|剩下|其他|剩餘)(?:的|都是|都)?\s*(?:銘謝惠顧|謝謝參加|未中獎?|沒中獎?|沒抽中|落空|0\s*點)$/.test(part)){
      remainder=true;
      part=part.replace(/(?:其餘|剩下|其他|剩餘)[^,、;]*$/,'');
      if(!part)continue;
    }
    const tokens=part.match(token);
    if(!tokens||tokens.length%2)return null;
    for(let i=0;i<tokens.length;i+=2){
      let a=tokens[i],b=tokens[i+1];
      if(a.endsWith('%'))[a,b]=[b,a];
      if(a.endsWith('%')||!b.endsWith('%'))return null;
      raw.prizes.push({kind:'credit',amount:parseInt(a,10)||0,percent:parseInt(b,10)});
    }
    const rest=part.replace(token,'')
      .replace(/機率|機會|抽到|獲得|拿到|得到|占|佔|有|是|為|送|中|的|[\s、,:/()]/g,'');
    if(rest)return null;
  }
  if(remainder){
    if(raw.prizes.some(p=>!p.amount))return null;
    raw.missPercent=100-raw.prizes.reduce((sum,p)=>sum+p.percent,0);
  }
  return raw.prizes.length?raw:null;
}
export function isPointRatioCopy(value){return !!localRatios(value);}
export function pointRatioDraft(value,shop,now=Date.now()){
  const raw=localRatios(value);
  if(!raw)return null;
  if(shop&&raw.prizes.some(p=>p.amount))throw Error('點數紅包限總管建立全站活動，店家只能提報商品或優惠券。');
  if(raw.ends&&!Number.isFinite(parseTime(raw.ends)))throw Error('請確認截止日期與時間。');
  if(raw.ends&&parseTime(raw.ends)<=now)throw Error('活動截止時間已過，請更新文案的截止日期。');
  if(raw.drawsPerMember!=null&&(raw.drawsPerMember<1||raw.drawsPerMember>9))throw Error('每人可抽 1 至 9 次。');
  return importFields(raw,shop,now);
}

export function pointPool(draft,total){
  if(draft.unlimited)return draft.prizes.map(({amount,percent})=>({kind:'credit',amount,percent}));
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
