import {columns,readTable,draftFields,formatTime} from './envelope-fields.mjs';
export {formatTime,parseTime} from './envelope-fields.mjs';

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
