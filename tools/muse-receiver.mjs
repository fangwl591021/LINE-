// Node 22+. Credentials exist only in this process. No browser, DB or LINE messaging access.
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';

class ApiError extends Error {
  constructor(status){super('Muse request failed');this.status=status;}
}
function client(origin,transport){
  const url=new URL(origin);
  if(url.protocol!=='https:'||url.origin!==origin.replace(/\/$/,'')||url.username||url.password)throw new ApiError(400);
  return async function post(route,body,auth){
    const headers={'Content-Type':'application/json'};
    if(auth){
      headers.Authorization='Bearer '+auth.token;
      headers['X-Workspace-Id']=auth.workspace_id;
    }
    const res=await transport(url.origin+'/api/muse/'+route,{method:'POST',headers,redirect:'error',
      body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(20000)});
    if(!res.ok)throw new ApiError(res.status);
    const answer=await res.json();
    if(answer.success!==true)throw new ApiError(502);
    return answer;
  };
}
export async function exchange(origin,code,transport=fetch){
  if(!/^mb_[a-f0-9]{32}$/.test(code))throw new ApiError(400);
  const {token,workspace_id,expires_at}=await client(origin,transport)('bind',{code});
  if(!/^muse_[a-f0-9]{64}$/.test(token)||typeof workspace_id!=='string'||!workspace_id||!Number.isSafeInteger(expires_at))throw new ApiError(502);
  return {origin,token,workspace_id,expires_at};
}

// Local fallback for connection checks, deterministic summaries and starter copy.
// An installed Muse adapter may replace this function. No credentials are passed to it.
export function localResult({type,payload:p}){
  if(type==='echo_test')return p.text;
  if(type==='daily_briefing'||type==='low_stock_alert'){
    const d=p.today;
    const lines=[d.taipei_date+' 本店訂單 '+d.orders+' 筆，已付 '+d.paid_orders+' 筆，待核款 '+d.reported_orders+' 筆。',
      '取消 '+d.cancelled_orders+' 筆，付款逾期 '+d.expired_orders+' 筆，付款失敗 '+d.payment_failed_orders+' 筆，點數異常 '+d.points_exception_orders+' 筆。'];
    if(d.reported_orders)lines.push('請核對已回報匯款的訂單。');
    if(d.expired_orders||d.points_exception_orders||d.payment_failed_orders)lines.push('請先在訂單紀錄查明異常，避免重複處理。');
    if(type==='low_stock_alert'){
      const low=(p.stock||[]).filter(s=>s.low);
      lines.push(p.stock_source==='unavailable'?'本次未提供庫存資料，無法判斷。':low.length?'建議補貨':'提供的商品都高於庫存門檻。');
      for(const item of low)lines.push(item.name+' 剩 '+item.quantity+'，門檻 '+item.threshold);
    }
    return lines.join('\n');
  }
  if(type==='product_copy')return p.text+'\n想了解更多商品細節，歡迎洽詢店家。';
  if(type==='promo_copy')return '本店活動通知\n'+p.text+'\n歡迎來店了解活動詳情。';
  if(type==='cs_reply_draft')return '您好，謝謝您的來訊。\n'+p.text+'\n如需進一步協助，歡迎告訴我們。';
  throw new ApiError(400);
}

// A trusted local executable receives a single JSON document and returns {text}.
// No shell, CLI secrets, inherited API keys, or forwarded stdout/stderr.
export function museAdapter(executable){
  const path=resolve(executable);
  return (job,signal)=>new Promise((success,failure)=>{
    const nodeScript=/\.[cm]?js$/i.test(path);
    const child=spawn(nodeScript?process.execPath:path,nodeScript?[path]:[],{shell:false,windowsHide:true,signal,
      env:Object.fromEntries(['PATH','SystemRoot','HOME','USERPROFILE','LANG'].filter(k=>process.env[k]).map(k=>[k,process.env[k]])),
      stdio:['pipe','pipe','ignore']});
    let size=0;const chunks=[];
    const stop=()=>{child.kill();failure(new Error('Adapter failed'));};
    child.on('error',()=>failure(new Error('Adapter unavailable')));
    child.stdin.on('error',stop);
    child.stdout.on('data',chunk=>{size+=chunk.length;if(size>65536)stop();else chunks.push(chunk);});
    child.on('close',code=>{
      if(code!==0)return failure(new Error('Adapter failed'));
      try{success(JSON.parse(Buffer.concat(chunks).toString('utf8')).text);}
      catch{failure(new Error('Invalid response'));}
    });
    child.stdin.end(JSON.stringify(job));
  });
}

export async function runReceiver(auth,{processTask=localResult,transport=fetch,wait=sleep,signal,report=()=>{}}={}){
  const post=client(auth.origin,transport);
  let delay=2000,pending;
  while(!signal?.aborted){
    if(Date.now()>=auth.expires_at*1000)return 'expired';
    try{
      if(!pending){
        const {task,claim_token}=await post('tasks/claim',{},auth);
        if(!task){
          await wait(delay,undefined,{signal});delay=Math.min(60000,delay*2);continue;
        }
        if(task.workspace_id!==auth.workspace_id||!/^mt_[a-f0-9]{32}$/.test(task.id)||
           !/^mc_[a-f0-9]{64}$/.test(claim_token)||!Number.isSafeInteger(task.lease_expires_at))return 'scope';
        delay=2000;
        const remaining=Math.min(840000,task.lease_expires_at*1000-Date.now()-25000);
        if(remaining<1)return 'clock';
        const timeout=AbortSignal.timeout(remaining);
        const jobSignal=signal?AbortSignal.any([timeout,signal]):timeout;
        const job={id:task.id,type:task.type,payload:task.payload};
        let text;
        try{
          text=task.type==='echo_test'?task.payload.text:await Promise.race([
            processTask(job,jobSignal),new Promise((_,reject)=>jobSignal.addEventListener('abort',()=>reject(new Error('Timeout')),{once:true}))
          ]);
        }catch{report('handler_failed');continue;}
        if(typeof text!=='string'||!text.trim()||text.length>6000){report('invalid_result');continue;}
        pending={id:task.id,until:task.lease_expires_at*1000,body:{claim_token,result:{text}}};
      }
      if(signal?.aborted)break;
      if(Date.now()>=pending.until){pending=null;report('lease_lost');continue;}
      await post('tasks/'+pending.id+'/complete',pending.body,auth);
      pending=null;delay=2000;report('completed');
    }catch(error){
      if(signal?.aborted)break;
      if(error.status===401)return 'revoked';
      if(error.status===403)return 'scope';
      if(error.status===409){pending=null;report('lease_lost');}
      else if(error.status>=400&&error.status<500&&error.status!==429)return 'invalid_request';
      else report('retry');
      try{await wait(delay,undefined,{signal});}catch{if(!signal?.aborted)throw new ApiError(503);}
      delay=Math.min(60000,delay*2);
    }
  }
  return 'stopped';
}

async function hiddenCode(){
  const input=process.stdin;
  if(!input.isTTY)throw new ApiError(400);
  process.stdout.write('請輸入本店一次性綁定碼（不回顯） ');
  input.setRawMode(true);input.setEncoding('utf8');input.resume();
  try{
    return await new Promise((resolve,reject)=>{
      let value='';
      const read=chunk=>{
        for(const ch of chunk){
          if(ch==='\r'||ch==='\n'||ch==='\x03'||value.length>80){
            input.off('data',read);
            return ch==='\r'||ch==='\n'?resolve(value.trim()):reject(new Error());
          }
          if(ch==='\x7f'||ch==='\b')value=value.slice(0,-1);
          else value+=ch;
        }
      };
      input.on('data',read);
    });
  }finally{input.setRawMode(false);input.pause();process.stdout.write('\n');}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const statuses={completed:'已回傳結果',handler_failed:'處理失敗，租約逾時後由平台回收',invalid_result:'結果格式錯誤，未送出',
    lease_lost:'租約已失效',retry:'連線異常，等待重試',expired:'憑證已到期',revoked:'憑證已撤銷或無效',scope:'店家或權限不符',
    invalid_request:'請求無效',clock:'請確認電腦時間',stopped:'已停止'};
  const report=key=>console.log(statuses[key]||'已停止');
  try{
    const [origin,adapter]=process.argv.slice(2);
    client(origin,fetch);
    console.log(adapter?'使用本機 Muse 接收工具':'使用本機規則示範，尚未接入 AI 模型');
    const auth=await exchange(origin,await hiddenCode());
    console.log('已綁定，等待任務。');
    report(await runReceiver(auth,{processTask:adapter?museAdapter(adapter):localResult,report}));
  }catch{console.error('連線或綁定失敗。請核對服務網址與綁定狀態。');process.exitCode=1;}
}
