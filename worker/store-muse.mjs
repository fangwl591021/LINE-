// LINE- store boundary. Task approval saves text only. New product reviews require separate LINE owner actions.
import {authenticatedUid,resolveStoreAdminActor,DirectoryError} from './store-admin.mjs';
import {retailRoleSql,vendorRoleSql,ADMIN_ROLES} from '../js/modules/store-cooperation-plans.mjs';
import {readJson} from './store-shop.mjs';
import {handleMemberChat} from './member-chat.mjs';
import {museContact,recordMuseViews,museShopState,museShopOwner,deliverMuseOwnerDigest,museShopTools,museShopCall} from './muse-shop-operations.mjs';
export {deliverMuseOwnerDigest};
import {serveMobile,confirmMobile} from './muse-mobile.mjs';

const base = '/api/muse';
const types = ['echo_test','daily_briefing','low_stock_alert','product_copy','promo_copy','cs_reply_draft'];
const drafts = new Set(types.slice(3));
const maxClaims = 3;
const permissions = 'tasks:claim tasks:complete';
const hex = bytes => Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const digest = async value => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))));
const fail = (code,status=400) => { throw Object.assign(new Error(code),{museStatus:status}); };
const forbidden = () => fail('MUSE_FORBIDDEN',403);
const invalid = () => fail('MUSE_TOKEN_INVALID',401);
const one = (db,sql,...args) => db.prepare(sql).bind(...args).first();
const active = "revoked_at IS NULL AND expires_at>unixepoch()";

// An absent entitlement follows the vendor role. An explicit denial or a
// different owner always wins, even if the current owner is an admin.
const museRole = alias => `${retailRoleSql()} AND (${alias}.requires_vendor=0 OR ${vendorRoleSql()})`;
const shopAccess = `CASE WHEN m.workspace_id IS NULL THEN coalesce(${vendorRoleSql()},0)
  WHEN m.owner_uid=s.owner_uid AND m.enabled=1 AND ${museRole('m')} THEN 1 ELSE 0 END`;
const enabled = `enabled=1 AND issued_by=owner_uid AND EXISTS(
  SELECT 1 FROM store_shop_stores s JOIN users u ON u.line_id=s.owner_uid
  WHERE s.id=muse_tokens.workspace_id AND s.owner_uid=muse_tokens.owner_uid AND ${museRole('muse_tokens')})`;
const liveToken = `EXISTS(SELECT 1 FROM muse_tokens WHERE workspace_id=? AND token_hash=?
  AND scopes='${permissions}' AND ${active} AND ${enabled} AND owner_uid=muse_tasks.created_by)`;
const ownerGuard = `EXISTS(SELECT 1 FROM muse_tokens m JOIN store_shop_stores s ON s.id=m.workspace_id
  JOIN users u ON u.line_id=s.owner_uid WHERE m.enabled=1 AND m.owner_uid=s.owner_uid
  AND s.id=? AND s.owner_uid=? AND ${museRole('m')})`;
function fields(obj,keys) {
  if(!obj || Array.isArray(obj) || typeof obj!=='object' || Object.keys(obj).some(k=>!keys.includes(k))) fail('MUSE_INVALID_FIELDS');
}
function plain(text,max=4000) {
  if(typeof text!=='string'||!text.trim()||text.length>max||text.includes('\0')||/(?:muse_|mc_|mb_|oa_)[a-f0-9]{32,}/i.test(text)) fail('MUSE_TEXT_INVALID');
  return text.trim();
}

const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store',
  'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':'Authorization, Content-Type, X-Workspace-Id, X-Shop-Id'};
const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});

function selection(request,query,input){
  const ids=[request.headers.get('X-Workspace-Id'),request.headers.get('X-Shop-Id')].filter(v=>v!==null);
  for(const key of ['workspace_id','workspaceId','shop_id','shopId']){
    ids.push(...query.getAll(key));
    if(Object.hasOwn(input,key)){ids.push(input[key]);delete input[key];}
  }
  if(ids.some(id=>typeof id!=='string'||!id||id!==ids[0]||id.length>100))forbidden();
  return ids[0];
}

async function machine({request,db,selected}){
  const token=/^Bearer (muse_[a-f0-9]{64})$/.exec(request.headers.get('Authorization')||'')?.[1];
  if(!token)invalid();
  const hash=await digest(token);
  const row=await one(db,`SELECT workspace_id,binding_id,scopes FROM muse_tokens
    WHERE token_hash=? AND ${active} AND ${enabled}`,hash);
  if(!row)invalid();
  if(row.scopes!==permissions||(selected&&selected!==row.workspace_id))forbidden();
  return {ws:row.workspace_id,hash,binding:row.binding_id};
}

// Platform authority controls only the switch. No implicit owner impersonation.
async function platform({db,selected:ws,user,input,request,profileMapper}){
  if(!ws)fail('MUSE_SELECT_SHOP',409);
  const actor=await resolveStoreAdminActor(db,user,profileMapper);
  if(actor.line_id!==user||!ADMIN_ROLES.includes(String(actor.role).toLowerCase()))forbidden();
  const shop=await one(db,`SELECT s.name,s.owner_uid,${shopAccess} AS enabled
    FROM store_shop_stores s LEFT JOIN users u ON u.line_id=s.owner_uid
    LEFT JOIN muse_tokens m ON m.workspace_id=s.id WHERE s.id=?`,ws);
  if(!shop)forbidden();
  if(request.method==='GET')return {shop};
  fields(input,['enabled','owner_uid']);
  if(typeof input.enabled!=='boolean'||input.owner_uid!==shop.owner_uid)fail('MUSE_SHOP_CHANGED',409);
  const flag=Number(input.enabled);
  const row=await one(db,`INSERT INTO muse_tokens(workspace_id,owner_uid,enabled,changed_by,audit_json)
    SELECT s.id,s.owner_uid,?,?,json_array(json_object('event',?,'by',?,'at',unixepoch(),'owner',s.owner_uid))
    FROM store_shop_stores s WHERE s.id=? AND s.owner_uid=?
      AND EXISTS(SELECT 1 FROM users WHERE line_id=? AND lower(role) IN ('admin','總管'))
      AND (?=0 OR EXISTS(SELECT 1 FROM users u WHERE u.line_id=s.owner_uid AND ${retailRoleSql()}))
    ON CONFLICT(workspace_id) DO UPDATE SET enabled=excluded.enabled,changed_by=excluded.changed_by,
      owner_uid=excluded.owner_uid,requires_vendor=0,token_hash=NULL,revoked_at=unixepoch(),revoked_by=excluded.changed_by,
      scopes=NULL,binding_id=NULL,issued_by=NULL,issued_at=NULL,bound_at=NULL,expires_at=NULL
    WHERE muse_tokens.enabled<>excluded.enabled OR muse_tokens.owner_uid<>excluded.owner_uid
       OR (muse_tokens.requires_vendor=1 AND excluded.enabled=1 AND NOT EXISTS(
         SELECT 1 FROM users u WHERE u.line_id=excluded.owner_uid AND ${vendorRoleSql()}))
    RETURNING enabled`,flag,user,flag?'enabled':'disabled',user,ws,shop.owner_uid,user,flag);
  if(!row&&shop.enabled!==flag)fail('MUSE_SHOP_CHANGED',409);
  return {enabled:!!flag};
}

async function owner(ctx){
  const {db,user,selected}=ctx;
  const shops=(await db.prepare(`SELECT s.id,s.name,${shopAccess} AS enabled
    FROM store_shop_stores s JOIN users u ON u.line_id=s.owner_uid
    LEFT JOIN muse_tokens m ON m.workspace_id=s.id
    WHERE s.owner_uid=? AND ${retailRoleSql()} ORDER BY s.id`).bind(user).all()).results;
  if(!selected&&shops.length>1)
    return response({success:false,code:'MUSE_SELECT_SHOP',error:'MUSE_SELECT_SHOP',shops},409);
  const shop=selected?shops.find(s=>s.id===selected):shops[0];
  if(!shop)forbidden();
  if(!shop.enabled)fail('MUSE_DISABLED',403);
  ctx.ws=shop.id;
  ctx.name=shop.name;
}

export async function sweepMuse(db,ws=null) {
  // A bounded scheduled pass; tenant actions also resolve their own due leases.
  const due = "(status='claimed' AND lease_expires_at<=unixepoch()) OR (status IN ('pending','claimed','pending_approval') AND expires_at<=unixepoch())";
  const stop = 'expires_at<=unixepoch() OR attempts>='+maxClaims;
  const sql=`UPDATE muse_tasks SET
    status=CASE WHEN ${stop} THEN 'failed' ELSE 'pending' END,
    execution_result=CASE WHEN expires_at<=unixepoch() THEN 'expired' WHEN attempts>=${maxClaims} THEN 'retry_limit' ELSE 'lease_timeout' END,
    lease_expires_at=NULL, claim_token=NULL, updated_at=unixepoch()
    WHERE ${ws?'workspace_id=? AND ('+due+')':'id IN (SELECT id FROM muse_tasks WHERE '+due+' LIMIT 200)'}`;
  const stmt=db.prepare(sql);
  await (ws?stmt.bind(ws):stmt).run();
  if(!ws)await db.prepare("DELETE FROM muse_contact_requests WHERE id IN (SELECT id FROM muse_contact_requests WHERE created_at<=unixepoch()-2592000 LIMIT 500)").run();
  if(!ws)await db.prepare("DELETE FROM muse_radar_events WHERE id IN (SELECT id FROM muse_radar_events WHERE created_at<unixepoch()-604800 LIMIT 500)").run();
}

async function preparePayload(db,ws,type,payload) {
  fields(payload,['text',...(type==='low_stock_alert'?['stock']:[])]);
  const out={text:plain(payload.text || (type==='echo_test'?'ping':type==='daily_briefing'?'每日營運簡報':type==='low_stock_alert'?'庫存與異常訂單提醒':''))};
  if(!['daily_briefing','low_stock_alert'].includes(type)) return out;

  if(type==='low_stock_alert'){
    if(payload.stock!==undefined){
      if(!Array.isArray(payload.stock)||payload.stock.length>50) fail('MUSE_STOCK_INVALID');
      out.stock=payload.stock.map(row=>{
        fields(row,['name','quantity','threshold']);
        if(![row.quantity,row.threshold].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=100000000)) fail('MUSE_STOCK_INVALID');
        return {name:plain(row.name,100),quantity:row.quantity,threshold:row.threshold,low:row.quantity<=row.threshold};
      });
    }
    out.stock_source=out.stock?.length?'platform_input':'unavailable';
  }
  // Group only. No buyer identifiers, order items or payment credentials.
  out.today=await one(db,`SELECT date('now','+8 hours') AS taipei_date,unixepoch() AS as_of,
    count(*) AS orders, count(*) FILTER(WHERE payment_status='paid') AS paid_orders,
    count(*) FILTER(WHERE payment_status='failed') AS payment_failed_orders,
    count(*) FILTER(WHERE payment_status='pending') AS pending_orders,
    count(*) FILTER(WHERE payment_status<>'paid' AND EXISTS(
      SELECT 1 FROM store_shopline_orders p WHERE p.order_id=store_commerce_orders.id
      AND p.shop_id=store_commerce_orders.shop_id AND p.state='expired')) AS expired_orders,
    count(*) FILTER(WHERE points_status IN ('failed','unknown','refund_unknown')) AS points_exception_orders,
    count(*) FILTER(WHERE payment_status='reported') AS reported_orders,
    count(*) FILTER(WHERE payment_status='cancelled') AS cancelled_orders
    FROM store_commerce_orders WHERE shop_id=? AND datetime(created_at)>=datetime('now','+8 hours','start of day','-8 hours')
    AND datetime(created_at)<=CURRENT_TIMESTAMP`,ws);
  return out;
}

async function bind({request,db,input,selected}) {
  // The one-time invitation is the sole credential on this endpoint.
  if(request.headers.has('Authorization'))forbidden();
  if(typeof input.code!=='string'||!/^mb_[0-9a-f]{32}$/.test(input.code)) invalid();
  const code=await digest(input.code);
  const row=await one(db,"SELECT workspace_id FROM muse_tokens WHERE token_hash=? AND scopes='bind' AND "+active,code);
  if(!row) invalid();
  const ws=row.workspace_id;
  if(selected&&selected!==ws)forbidden();
  fields(input,['code']);
  const token='muse_'+random(32);
  const changed=await one(db,`UPDATE muse_tokens SET token_hash=?, scopes=?, bound_at=unixepoch(),
    expires_at=unixepoch()+7776000 WHERE workspace_id=? AND token_hash=? AND scopes='bind'
    AND ${active} AND ${enabled} RETURNING workspace_id,expires_at,scopes`,
    await digest(token),permissions,ws,code);
  if(!changed) invalid();
  return {...changed,token};
}

async function claim({db,input,ws,hash,binding,mobileLease,echoOnly=false}){
  fields(input,['task_id']);
  const id=input.task_id===undefined?null:plain(input.task_id,80);
  if(id && !await one(db,'SELECT 1 FROM muse_tasks WHERE id=? AND workspace_id=?',id,ws)) forbidden();
  await sweepMuse(db,ws);
  const secret=mobileLease||'mc_'+random(32);
  // Pick and claim in one SQL statement, including a second credential check.
  const task=await one(db,`UPDATE muse_tasks SET status='claimed',attempts=attempts+1,
    claim_token=?,claimed_by=?,lease_expires_at=min(expires_at,unixepoch()+900),updated_at=unixepoch(),
    claims_json=json_insert(claims_json,'$[#]',json_object('binding_id',?,'at',unixepoch(),'attempt',attempts+1)),
    execution_result=NULL
    WHERE workspace_id=? AND status='pending' AND ${liveToken} AND id=(
      SELECT id FROM muse_tasks WHERE workspace_id=? AND status='pending' AND expires_at>unixepoch()
        AND created_by=(SELECT owner_uid FROM store_shop_stores WHERE id=muse_tasks.workspace_id)
        AND attempts<? ${echoOnly?"AND type='echo_test'":''} AND (? IS NULL OR id=?) ORDER BY priority DESC,created_at,id LIMIT 1)
    RETURNING id,workspace_id,type,payload_json,attempts,lease_expires_at,expires_at`,
    await digest(secret),binding,binding,ws,ws,hash,ws,maxClaims,id,id);
  if(!task) return {task:null};
  const {payload_json,...summary}=task;
  return {task:{...summary,payload:JSON.parse(payload_json)},claim_token:secret};
}

async function complete({db,input,ws,hash,binding,id}){
  const task=await one(db,'SELECT type,payload_json FROM muse_tasks WHERE id=? AND workspace_id=?',id,ws);
  if(!task) forbidden();
  fields(input,['claim_token','result']);fields(input.result,['text']);
  const text=plain(input.result.text,6000);
  if(task.type==='echo_test'&&text!==JSON.parse(task.payload_json).text)fail('MUSE_ECHO_MISMATCH',409);
  const result=JSON.stringify({text});
  if(typeof input.claim_token!=='string'||!/^mc_[a-f0-9]{64}$/.test(input.claim_token))fail('MUSE_CLAIM_CONFLICT',409);
  const lease=await digest(input.claim_token);
  await sweepMuse(db,ws);
  const review=drafts.has(task.type);
  const row=await one(db,`UPDATE muse_tasks SET result_json=?,status=?,execution_result=?,
    completed_at=unixepoch(),updated_at=unixepoch(),lease_expires_at=NULL
    WHERE workspace_id=? AND id=? AND claimed_by=? AND claim_token=? AND status='claimed'
    AND lease_expires_at>unixepoch() AND expires_at>unixepoch() AND ${liveToken}
    RETURNING id,status,completed_at`,result,review?'pending_approval':'completed',review?'awaiting_review':'read_only',
    ws,id,binding,lease,ws,hash);
  if(row) return {task:row};
  const prior=await one(db,`SELECT id,status,completed_at FROM muse_tasks WHERE workspace_id=? AND id=?
    AND claimed_by=? AND claim_token=? AND completed_at IS NOT NULL AND result_json=? AND ${liveToken}`,
    ws,id,binding,lease,result,ws,hash);
  if(!prior) fail('MUSE_CLAIM_CONFLICT',409);
  return {task:prior,replayed:true};
}

async function issue({db,ws,user,input},mobile=false){
  fields(input,[]);
  const binding=mobile?'pp_'+random(16):crypto.randomUUID();
  const code=mobile?random(32):'mb_'+random(16);
  // Only the selected, authenticated owner starting pairing can provision a row.
  // A concurrent manual block cannot be overwritten by this insert or the update below.
  await db.prepare(`INSERT INTO muse_tokens(workspace_id,owner_uid,enabled,requires_vendor,changed_by,audit_json)
    SELECT s.id,s.owner_uid,1,1,s.owner_uid,json_array(json_object(
      'event','auto_enabled','by',s.owner_uid,'owner',s.owner_uid,'at',unixepoch()))
    FROM store_shop_stores s JOIN users u ON u.line_id=s.owner_uid
    WHERE s.id=? AND s.owner_uid=? AND ${vendorRoleSql()} AND ${retailRoleSql()}
    ON CONFLICT(workspace_id) DO NOTHING`).bind(ws,user).run();
  const row=await one(db,`UPDATE muse_tokens SET binding_id=?,token_hash=?,scopes='bind',
    issued_by=?,issued_at=unixepoch(),changed_by=?,expires_at=unixepoch()+300,
    bound_at=NULL,revoked_at=NULL,revoked_by=NULL
    WHERE workspace_id=? AND owner_uid=? AND enabled=1 AND ${ownerGuard}
      AND (token_hash IS NULL OR scopes='bind' OR revoked_at IS NOT NULL OR expires_at<=unixepoch())
    RETURNING binding_id,expires_at`,binding,await digest(code),user,user,ws,user,ws,user);
  if(!row) fail('MUSE_ALREADY_BOUND',409);
  return mobile?row:{...row,code};
}

async function revoke({db,ws,user,input}){
  fields(input,['binding_id']);
  const row=await one(db,`UPDATE muse_tokens SET revoked_at=unixepoch(),revoked_by=?,changed_by=?,token_hash=NULL
    WHERE workspace_id=? AND binding_id=? AND revoked_at IS NULL AND ${ownerGuard} RETURNING revoked_at`,
    user,user,ws,plain(input.binding_id,80),ws,user);
  if(!row) fail('MUSE_BINDING_CHANGED',409);
  return row;
}
async function status({db,ws,user,name}){
  await sweepMuse(db,ws);
  const row=await one(db,`SELECT binding_id,bound_at,issued_at,expires_at,revoked_at,CASE
    WHEN revoked_at IS NOT NULL THEN 'revoked' WHEN expires_at<=unixepoch() THEN 'expired'
    WHEN scopes='bind' THEN 'waiting' ELSE 'bound' END AS state FROM muse_tokens WHERE workspace_id=? AND owner_uid=? AND enabled=1 AND binding_id IS NOT NULL`,ws,user);
  const counts=await one(db,`SELECT count(*) FILTER(WHERE status='failed') AS failed,
    count(*) FILTER(WHERE status='pending_approval') AS waiting FROM muse_tasks WHERE workspace_id=? AND created_by=?`,ws,user);
  const operations=row?.state==='bound'?await museShopState(db,ws,user,row.binding_id):null;
  return {workspace_id:ws,name,binding:row||{state:'unbound'},...counts,operations,waiting:counts.waiting+(operations?.pending||0)};
}
async function create({db,ws,user,input}){
  fields(input,['type','payload','priority']);
  const {type,priority=0}=input;
  if(!types.includes(type)||!Number.isInteger(priority)||priority<0||priority>9) fail('MUSE_INVALID_TASK');
  const payload=await preparePayload(db,ws,type,input.payload??{});
  const task=await one(db,`INSERT INTO muse_tasks(id,workspace_id,type,payload_json,priority,created_by,expires_at)
    SELECT ?,?,?,?,?,?,unixepoch()+604800 WHERE EXISTS(SELECT 1 FROM muse_tokens
      WHERE workspace_id=? AND owner_uid=? AND scopes=? AND ${active} AND ${enabled})
    RETURNING id,type,status,created_at,expires_at`,'mt_'+random(16),ws,type,JSON.stringify(payload),priority,user,ws,user,permissions);
  if(!task) fail('MUSE_NOT_BOUND',409);
  return {task};
}

const columns=`id,type,priority,status,created_by,created_at,updated_at,expires_at,attempts,claims_json,audit_json,
  lease_expires_at,payload_json,result_json,completed_at,reviewed_by,reviewed_at,review_note,adopted_copy,execution_result`;
function project({claims_json,audit_json,payload_json,result_json,...t}) {
  return {...t,history:JSON.parse(audit_json),claims:JSON.parse(claims_json),payload:JSON.parse(payload_json),result:JSON.parse(result_json)};
}
const list=approval=>async({query,db,ws,user})=>{
  const page=Number(query.get('page')??1);
  if(!Number.isSafeInteger(page)||page<1||page>100000) fail('MUSE_INVALID_PAGE');
  await sweepMuse(db,ws);
  const filter=approval?" AND status='pending_approval'":query.get('status')==='failed'?" AND status='failed'":'';
  const rows=await db.prepare(`SELECT ${columns} FROM muse_tasks WHERE workspace_id=? AND created_by=?${filter}
    ORDER BY created_at DESC,id DESC LIMIT 21 OFFSET ?`).bind(ws,user,(page-1)*20).all();
  return {tasks:rows.results.slice(0,20).map(project),page,more:rows.results.length>20};
};
async function detail({id,db,ws,user}){
  await sweepMuse(db,ws);
  const row=await one(db,`SELECT ${columns} FROM muse_tasks WHERE workspace_id=? AND created_by=? AND id=?`,ws,user,id);
  if(!row) forbidden();
  return {task:project(row)};
}
const decide=approve=>async({id,db,ws,user,input})=>{
  await sweepMuse(db,ws);
  fields(input,approve?[]:['note']);
  const note=approve||!input.note?null:plain(input.note,500);
  // An immutable result has exactly one terminal decision. Adoption only copies
  // text into the tenant's approved work; it cannot dispatch arbitrary actions.
  const row=await one(db,`UPDATE muse_tasks SET status=?,reviewed_by=?,reviewed_at=unixepoch(),
    updated_at=unixepoch(),review_note=?,execution_result=?,
    adopted_copy=CASE WHEN ?=1 THEN json_extract(result_json,'$.text') END
    WHERE workspace_id=? AND id=? AND status='pending_approval' AND expires_at>unixepoch()
      AND type IN ('product_copy','promo_copy','cs_reply_draft')
      AND created_by=? AND ${ownerGuard}
    RETURNING id,status,reviewed_at,execution_result`,
    approve?'approved':'rejected',user,note,approve?'copy_adopted':'returned',approve?1:0,ws,id,user,ws,user);
  if(row) return {task:row};
  const old=await one(db,'SELECT id,status,reviewed_at,execution_result FROM muse_tasks WHERE workspace_id=? AND id=? AND created_by=?',ws,id,user);
  if(!old) forbidden();
  if(old.status===(approve?'approved':'rejected')) return {task:old,replayed:true};
  fail('MUSE_REVIEW_CONFLICT',409);
};


const contact=ctx=>museContact(ctx,{fields,digest,chat:handleMemberChat});
const recordViews=ctx=>recordMuseViews(ctx.db,ctx.user,ctx.input,fields);
const actions=new Map([
  ['POST /radar/contact',contact],
  ['POST /radar/views',recordViews],
  ...['permissions','products','publish','reject'].map(name=>['POST /shop/'+name,ctx=>museShopOwner(ctx,{fields,plain})]),
  ['GET /binding',status],['POST /binding/code',issue],['POST /binding/revoke',revoke],
  ['POST /binding/mobile',ctx=>issue(ctx,true)],
  ['POST /binding/confirm',ctx=>confirmMobile(ctx,{one,ownerGuard,fields,fail,active})],
  ['POST /tasks',create],['GET /tasks',list(false)],['GET /tasks/pending-approval',list(true)],
  ['GET /tasks/:id',detail],['POST /tasks/:id/approve',decide(true)],['POST /tasks/:id/reject',decide(false)],
  ['GET /admin/access',platform],['POST /admin/access',platform],
  ['POST /bind',bind],['POST /tasks/claim',claim],['POST /tasks/:id/complete',complete]
]);

export async function handleMuse(request,env,profileMapper,fetcher=fetch){
  const url=new URL(request.url);
  const discovery=url.pathname.startsWith('/.well-known/oauth-');
  if(!discovery&&!url.pathname.startsWith(base+'/'))return null;
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  try{
    const path=discovery?url.pathname:url.pathname.slice(base.length);
    if(discovery||path.startsWith('/oauth/')||path==='/mcp'||path.startsWith('/mcp/')){
      const db=env.ACTMASTER_DB?.withSession?.('first-primary')||env.ACTMASTER_DB;
      if(path!=='/oauth/authorize'&&url.search)fail('MUSE_INVALID_FIELDS');
      let input={};
      const needsAuth=path.startsWith('/mcp')&&!request.headers.has('Authorization');
      if(!needsAuth&&request.method==='POST'&&path!=='/oauth/token'&&request.body){
        if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))fail('MUSE_JSON_INVALID');
        try{input=await readJson(request,32768);}catch{fail('MUSE_JSON_INVALID');}
      }
      const selected=selection(request,new URLSearchParams(),{});
      return await serveMobile({request,db,origin:url.origin,path,query:url.searchParams,input,selected},
        {one,digest,active,enabled,permissions,random,machine,claim,complete,fields,plain,museShopTools,museShopCall});
    }
    const id=path.match(/^\/tasks\/(mt_[0-9a-f]{32})(?:\/(?:complete|approve|reject))?$/)?.[1];
    const action=actions.get(request.method+' '+(id?path.replace(id,':id'):path));
    if(!action||(!id&&path.includes(':id')))fail('MUSE_NOT_FOUND',404);
    if([...url.searchParams.keys()].some(k=>!['page','status','workspace_id','workspaceId','shop_id','shopId'].includes(k)))fail('MUSE_INVALID_FIELDS');
    let input={};
    if(request.method==='POST'&&request.body){
      if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))fail('MUSE_JSON_INVALID');
      try{input=await readJson(request,32768);}catch{fail('MUSE_JSON_INVALID');}
    }
    const selected=selection(request,url.searchParams,input);
    const db=env.ACTMASTER_DB.withSession?.('first-primary')||env.ACTMASTER_DB;
    const ctx={request,db,env,fetcher,query:url.searchParams,id,input,selected,profileMapper};
    if(action===claim||action===complete){
      Object.assign(ctx,await machine(ctx));
    }else if(action!==bind){
      if(/^Bearer muse_/i.test(request.headers.get('Authorization')||'')){await machine(ctx);forbidden();}
      ctx.user=await authenticatedUid(request,fetcher);
      if(action!==platform&&action!==recordViews&&action!==contact){
        const choice=await owner(ctx);
        if(choice)return choice;
      }
    }
    return response({success:true,...await action(ctx)});
  }catch(e){
    const code=e.museStatus?e.message:e instanceof DirectoryError?e.code:'MUSE_UNAVAILABLE';
    return response({success:false,code,error:code},e.museStatus||(e instanceof DirectoryError?e.status:503));
  }
}
