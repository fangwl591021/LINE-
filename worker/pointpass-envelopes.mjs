import {buildCampaign,resolveDraw,requireRule,RuleError} from '../shared/red-envelope/engine.mjs';
import {authenticatedUid,resolveStoreAdminActor,DirectoryError} from './store-admin.mjs';
import {authority} from './store-admin-pins.mjs';
import {readJson,ShopError} from './store-shop.mjs';
import {importEnvelope} from './envelope-import.mjs';
import {resolveMemberIdentity} from './member-chat.mjs';
import {vendorRoleSql} from '../js/modules/store-cooperation-plans.mjs';

const endpoint='/v1/red-envelope';
const headers={'Cache-Control':'no-store','Access-Control-Allow-Origin':'*',
  'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
const json=(body,status=200)=>Response.json(body,{status,headers});
const denied=(message='沒有操作權限',status=403)=>{throw new ShopError(message,status);};
const conflict=()=>denied('活動或獎品狀態已更新，請重新整理。',409);
const shopLive=`(c.shop_id IS NULL OR EXISTS(SELECT 1 FROM store_shop_stores s JOIN users u ON u.line_id=s.owner_uid
  WHERE s.id=c.shop_id AND s.owner_uid=c.creator AND s.status='active' AND ${vendorRoleSql()}))`;
// A proposal is immutable. A campaign claims it by ID in the same conditional
// INSERT that freezes its prize order. Unselected proposals stay private.
const offerLive=`EXISTS(SELECT 1 FROM store_shop_stores s JOIN users u ON u.line_id=s.owner_uid
  WHERE s.id=o.shop_id AND s.owner_uid=o.owner AND s.status='active' AND ${vendorRoleSql()})`;
const claims=`SELECT c.id campaign,c.title,c.state,json_extract(entry.value,'$.offerId') offer_id
  FROM pp_envelope_campaigns c JOIN json_each(c.prizes) entry
  WHERE json_extract(c.prizes,'$[0].offerId') IS NOT NULL`;
const eligible=`o.withdrawn IS NULL AND o.expires>? AND ${offerLive} AND
  o.id NOT IN (SELECT offer_id FROM (${claims}) WHERE offer_id IS NOT NULL)`;
const jointSql="json_extract(c.prizes,'$[0].offerId') IS NOT NULL";
const providersLive=`(NOT (${jointSql}) OR NOT EXISTS(
  SELECT 1 FROM json_each(c.prizes) prize LEFT JOIN pp_envelope_offers o ON o.id=json_extract(prize.value,'$.offerId')
  WHERE o.id IS NULL OR o.withdrawn IS NOT NULL OR NOT ${offerLive}))`;
const providerGate=(member,shop)=>({sql:`((c.shop_id=? AND c.creator=? AND ${shopLive})
  OR (o.shop_id=? AND o.owner=? AND ${offerLive}))`,args:[shop.id,member,shop.id,member]});
const prizePath="'$['||json_extract(c.prize_order,'$['||d.prize_index||']')||']'";
const sponsorExpiry='coalesce(o.expires,c.expires)';
const sponsorName='coalesce(o.store_name,c.store_name)';

const unlimitedSql="json_extract(c.prize_order,'$.mode')='unlimited'";
// The final digit holds the prize slot (0..9). Allocate a distinct prefix inside
// the INSERT so repeated wins of the same prize keep their own immutable receipt.
const nextSlot='(SELECT coalesce(max(prize_index)/10+1,0)*10 FROM pp_envelope_draws WHERE campaign=c.id)+?';
const stock='(SELECT count(*) FROM pp_envelope_draws w WHERE w.campaign=c.id AND w.prize_index IS NOT NULL)';
const open=`c.state='active' AND c.starts<=? AND c.ends>? AND ${shopLive} AND ${providersLive}`;
const campaignFields=`c.id,c.title,c.store_name,c.starts,c.ends,c.expires,c.chance,c.attempts,c.state,c.revision,c.prizes,
  CASE WHEN ${unlimitedSql} THEN NULL ELSE json_array_length(c.prize_order)-${stock} END AS remaining,
  (c.shop_id IS NOT NULL OR ${jointSql}) AS sponsored, CASE WHEN ${unlimitedSql} THEN 1 ELSE 0 END AS unlimited`;
const receiptFields=`d.id,d.position,d.drawn,d.code,d.redeemed,d.award_state,c.id AS campaign,c.title,${sponsorName} AS store_name,${sponsorExpiry} AS expires,
  CASE WHEN d.prize_index IS NULL THEN NULL
    WHEN ${unlimitedSql} THEN json_extract(c.prizes,'$['||(d.prize_index%10)||']')
    ELSE json_extract(c.prizes,'$['||json_extract(c.prize_order,'$['||d.prize_index||']')||']') END prize`;
const receiptJoin=`FROM pp_envelope_draws d JOIN pp_envelope_campaigns c ON c.id=d.campaign
  LEFT JOIN pp_envelope_offers o ON o.id=json_extract(c.prizes,${prizePath}||'.offerId')`;
const publicPrize=({offerId,...prize})=>prize;
const unpack=row=>({...row,prize:row.prize?publicPrize(JSON.parse(row.prize)):null});
const list=async(stmt)=>(await stmt.all()).results;
const one=async(stmt)=>{if((await stmt.run()).meta.changes!==1)conflict();};
const code=()=>crypto.randomUUID().replaceAll('-','').slice(0,16).toUpperCase();

async function context(request,env,profileMapper,fetcher){
  const uid=await authenticatedUid(request,fetcher);
  const db=env.ACTMASTER_DB.withSession?.('first-primary')||env.ACTMASTER_DB;
  const sql=(q,...args)=>db.prepare(q).bind(...args);
  let user;
  try{({user}=await resolveMemberIdentity(db,uid));}
  catch(e){if(e.status===403||e.status===409)denied(e.message,e.status);throw e;}
  const member=user.line_id;
  let admin=null;
  if(['admin','總管'].includes(String(user.role).trim().toLowerCase())){
    const {actor,identityProof}=await resolveStoreAdminActor(db,uid,profileMapper,true);
    if(actor.line_id!==member)denied();
    admin=authority(actor,identityProof,uid);
  }
  const shop=await sql(`SELECT s.id,s.name FROM store_shop_stores s JOIN users u ON s.owner_uid=u.line_id
    WHERE s.owner_uid=? AND s.status='active' AND ${vendorRoleSql()} LIMIT 1`,member).first();
  return {sql,member,admin,shop,now:Date.now(),env};
}

async function overview({sql,member,now,admin,shop},manage,before){
  if(manage&&!admin&&!shop)denied();
  const rows=await list(sql(`SELECT ${campaignFields},
    (SELECT json_group_array(position) FROM pp_envelope_draws WHERE campaign=c.id AND member=?) positions
    FROM pp_envelope_campaigns c WHERE ${manage?(admin?'1=1':'c.creator=? AND c.shop_id=?'):open}
    ORDER BY ${manage?"c.state='pending' DESC,c.updated DESC":"c.ends ASC"},c.id LIMIT 100`,
    member,...(manage?(admin?[]:[member,shop.id]):[now,now])));
  const campaigns=rows.map(r=>({...r,unlimited:!!r.unlimited,positions:JSON.parse(r.positions),prizes:JSON.parse(r.prizes).map(publicPrize)}));
  const result={success:true,admin:!!admin,shop,campaigns};
  if(!manage){
    const records=await list(sql(`SELECT ${receiptFields},d.rowid cursor ${receiptJoin}
      WHERE d.member=? AND d.rowid<? ORDER BY d.rowid DESC LIMIT 31`,member,before));
    result.records=records.slice(0,30).map(unpack);
    result.next=records.length>30?records[29].cursor:null;
  }else if(admin){
    result.pending=await list(sql(`SELECT d.id,c.title,d.drawn ${receiptJoin} WHERE d.award_state='pending' ORDER BY drawn LIMIT 100`));
  }
  return json(result);
}

// A store must still be owned by the original provider. Never use a shop ID
// supplied by the browser. Only physical goods and coupon wins have a code.
async function sponsorWinners({sql,member,admin,shop,now},params,before){
  const manager=params.get('winners')==='admin';
  const campaign=params.get('campaign')||'';
  if(manager?(!admin||!campaign):(!shop||params.get('winners')!=='shop'))denied();
  const gate=manager?admin:providerGate(member,shop);
  const scope=`(c.shop_id IS NOT NULL OR ${jointSql}) AND ${gate.sql}${campaign?' AND c.id=?':''}`;
  const args=[...gate.args,...(campaign?[campaign]:[])];
  if(campaign&&!await sql(`SELECT 1 FROM pp_envelope_campaigns c JOIN json_each(c.prizes) entry
    LEFT JOIN pp_envelope_offers o ON o.id=json_extract(entry.value,'$.offerId') WHERE ${scope}`,...args).first())denied();
  const filter=`${receiptJoin} WHERE ${scope} AND d.prize_index IS NOT NULL AND d.code IS NOT NULL`;
  const stats=await sql(`SELECT count(*) total,count(d.redeemed) redeemed,
    count(CASE WHEN d.redeemed IS NULL AND ${sponsorExpiry}<=? THEN 1 END) expired ${filter}`,now,...args).first();
  const rows=await list(sql(`SELECT d.rowid cursor,c.title,${sponsorName} store_name,${sponsorExpiry} expires,d.drawn,d.redeemed,
    substr(d.code,-4) tail,(SELECT u.name FROM users u WHERE u.line_id=d.member LIMIT 1) winner,
    json_extract(c.prizes,'$['||json_extract(c.prize_order,'$['||d.prize_index||']')||'].name') prize
    ${filter} AND d.rowid<? ORDER BY d.rowid DESC LIMIT 31`,...args,before));
  const records=rows.slice(0,30).map(({winner,cursor,...row})=>{
    const letters=Array.from(String(winner||'').trim());
    const name=letters.length?letters[0]+'○'+(letters.length>2?letters.at(-1):''):'會員';
    return {...row,name,status:row.redeemed!=null?'已核銷':row.expires<=now?'已過期':'待核銷'};
  });
  return json({success:true,stats,records,next:rows.length>30?rows[29].cursor:null});
}

async function offers({sql,member,shop,admin,now},mode,before){
  const selecting=mode==='select';
  if(selecting?!admin:(!shop||mode!=='mine'))denied();
  const scope=selecting?{sql:`${eligible} AND ${admin.sql}`,args:[now,...admin.args]}:
    {sql:`o.shop_id=? AND o.owner=? AND ${offerLive}`,args:[shop.id,member]};
  const rows=await list(sql(`SELECT o.rowid cursor,o.id,o.kind,o.store_name,o.image_url,o.name,o.terms,o.quantity,o.expires,
    used.campaign,used.title,used.state FROM pp_envelope_offers o LEFT JOIN (${claims}) used ON used.offer_id=o.id
    WHERE o.withdrawn IS NULL AND ${scope.sql} AND o.rowid<? ORDER BY o.rowid DESC LIMIT 31`,...scope.args,before));
  const result={success:true,offers:rows.slice(0,30),next:rows.length>30?rows[29].cursor:null};
  if(!selecting&&before===Number.MAX_SAFE_INTEGER){
    result.products=await list(sql(`SELECT id,title,image_url FROM store_shop_products WHERE shop_id=?
      AND status='active' ORDER BY title,id`,shop.id));
  }
  return json(result);
}

async function propose({sql,member,shop,now},p){
  if(!shop)denied();
  requireRule(/^[0-9a-f-]{36}$/.test(p.id));
  if(p.action==='withdraw'){
    await one(sql(`UPDATE pp_envelope_offers AS o SET withdrawn=? WHERE o.id=? AND o.shop_id=? AND o.owner=? AND ${eligible}`,
      now,p.id,shop.id,member,now));
    return json({success:true});
  }
  const product=p.productId||null;
  requireRule((p.kind==='product'||p.kind==='coupon')&&(!product||p.kind==='product'&&typeof product==='string'));
  const name=typeof p.name==='string'?p.name.trim():'',terms=typeof p.terms==='string'?p.terms.trim():'';
  requireRule(name&&name.length<=100&&terms&&terms.length<=300,'請填寫獎項名稱與兌換條件');
  requireRule(Number.isSafeInteger(p.quantity)&&p.quantity>0&&p.quantity<=10000,'份數須為 1 至 10,000');
  requireRule(Number.isSafeInteger(p.expires)&&p.expires>now&&p.expires<=8640000000000000,'請確認兌換期限');
  await one(sql(`INSERT INTO pp_envelope_offers(id,shop_id,owner,store_name,kind,product_id,image_url,name,terms,quantity,expires,created)
    SELECT ?,s.id,s.owner_uid,s.name,?,?,(SELECT image_url FROM store_shop_products WHERE id=? AND shop_id=s.id),?,?,?,?,? FROM store_shop_stores s JOIN users u ON u.line_id=s.owner_uid
    WHERE s.id=? AND s.owner_uid=? AND s.status='active' AND ${vendorRoleSql()}
    AND (? IS NULL OR EXISTS(SELECT 1 FROM store_shop_products WHERE id=? AND shop_id=s.id AND status='active'))
    ON CONFLICT(id) DO NOTHING`,p.id,p.kind,product,product,name,terms,p.quantity,p.expires,now,shop.id,member,product,product));
  return json({success:true});
}

async function joint({sql,admin,member,now},p){
  if(!admin)denied();
  const ids=p.offerIds;
  requireRule(/^[0-9a-f-]{36}$/.test(p.id)&&Array.isArray(ids)&&ids.length>0&&ids.length<=10&&
    ids.every(id=>typeof id==='string'&&/^[0-9a-f-]{36}$/.test(id))&&new Set(ids).size===ids.length,'請選 1 至 10 個不同的贊助獎項');
  const selected=`FROM pp_envelope_offers o WHERE o.id IN (SELECT value FROM json_each(?)) AND ${eligible}`;
  const args=[JSON.stringify(ids),now];
  const items=await list(sql(`SELECT o.* ${selected} ORDER BY o.id`,...args));
  if(items.length!==ids.length)conflict();
  const expires=Math.max(...items.map(o=>o.expires));
  requireRule(items.every(o=>o.expires>=p.ends),'活動截止時間不得晚於任何獎項的兌換期限');
  // Use immutable offer IDs as distinct labels during pool validation, even
  // when multiple providers supply identically named items.
  const game=buildCampaign({title:p.title,starts:p.starts,ends:p.ends,expires,
    drawsPerMember:p.drawsPerMember,winChancePercent:p.winChancePercent,
    prizes:items.map(o=>({kind:o.kind,name:o.id,quantity:o.quantity}))},now);
  const prizes=items.map(o=>({kind:o.kind,name:o.name,quantity:o.quantity,offerId:o.id,
    storeName:o.store_name,image:o.image_url,terms:o.terms,expires:o.expires}));
  await one(sql(`INSERT INTO pp_envelope_campaigns
    (id,creator,shop_id,store_name,title,starts,ends,expires,chance,attempts,prizes,prize_order,state,created,updated,operator)
    SELECT ?,?,NULL,'好店聯合紅包',?,?,?,?,?,?,?,?,'pending',?,?,?
    WHERE ${admin.sql} AND (SELECT count(*) ${selected})=?
    AND (SELECT count(*) FROM pp_envelope_campaigns WHERE creator=? AND state='pending' AND ends>?)<20
    ON CONFLICT(id) DO NOTHING`,p.id,member,game.title,game.starts,game.ends,game.expires,game.chance,game.attempts,
    JSON.stringify(prizes),JSON.stringify(game.order),now,now,member,...admin.args,...args,ids.length,member,now));
  return json({success:true});
}

async function create(c,p){
  const {member,shop,admin,sql,now}=c;
  if(!admin&&!shop)denied();
  if(p.unlimited===true&&(!admin||p.scope!=='platform'))denied('不限量點數紅包限總管建立全站活動');
  const game=buildCampaign(p,now);
  const sponsored=p.scope==='shop';
  if(sponsored&&!shop||!sponsored&&!admin)denied();
  if(sponsored&&game.prizes.some(prize=>prize.kind==='credit'))denied('店家僅能提供商品或優惠券');
  requireRule(typeof p.id==='string'&&/^[0-9a-f-]{36}$/.test(p.id));
  const gate=sponsored?{sql:`EXISTS(SELECT 1 FROM store_shop_stores s JOIN users u ON s.owner_uid=u.line_id
    WHERE s.id=? AND s.owner_uid=? AND s.status='active' AND ${vendorRoleSql()})`,args:[shop.id,member]}:admin;
  await one(sql(`INSERT INTO pp_envelope_campaigns
    (id,creator,shop_id,store_name,title,starts,ends,expires,chance,attempts,prizes,prize_order,state,created,updated,operator)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,?,? WHERE ${gate.sql}
    AND (SELECT count(*) FROM pp_envelope_campaigns WHERE creator=? AND state='pending' AND ends>?)<20
    ON CONFLICT(id) DO NOTHING`,p.id,member,sponsored?shop.id:null,sponsored?shop.name:'點數通',
    game.title,game.starts,game.ends,game.expires,game.chance,game.attempts,JSON.stringify(game.prizes),
    JSON.stringify(game.order),now,now,member,...gate.args,member,now));
  return json({success:true});
}

async function transition({sql,member,admin,now},p){
  if(!admin)denied();
  const sources={active:['pending','paused'],paused:['active'],closed:['pending','active','paused']};
  requireRule(Object.hasOwn(sources,p.state)&&Number.isSafeInteger(p.revision));
  await one(sql(`UPDATE pp_envelope_campaigns AS c SET state=?,updated=?,operator=?,revision=revision+1
    WHERE c.id=? AND c.revision=? AND c.state IN (SELECT value FROM json_each(?))
    AND (?='closed' OR (c.ends>? AND ${shopLive} AND ${providersLive}))
    AND (coalesce(${unlimitedSql},0)=0 OR ?=1) AND ${admin.sql}`,
    p.state,now,member,p.id,p.revision,JSON.stringify(sources[p.state]),p.state,now,p.state!=='active'||p.confirmUnlimited===true?1:0,...admin.args));
  return json({success:true});
}

// A pending row is the one-time reservation. Only its successful INSERT may call insertUserPoint.
// All subsequent attempts, including ambiguous responses, are read-only against the mother ledger.
async function settle(c,id,send=false){
  const {sql,env,points,admin,member}=c;
  const row=await sql(`SELECT ${receiptFields},d.wallet,d.member ${receiptJoin} WHERE d.id=?`,id).first();
  if(!row||(!admin&&row.member!==member)||!row.wallet)denied();
  if(row.award_state!=='pending')return;
  const {amount}=unpack(row).prize;
  const marker='envelope_id='+id;
  let proof;
  try{
    if(send){
      const r=await points.insertUserPoint({userId:row.wallet,pointType:'gift_money',points:amount,
        shop_id:Number(env.POINT_SHOP_ID||env.MOTHER_CUS_ACCOUNT_SHOP_ID||78),
        eventName:'抽紅包',eventContent:row.title,shop_remark:marker,skipMotherMemberSetup:true,requireConfirmedResult:true},env);
      if(r?.success===true&&r.data?.success===true)proof=r.data.data||r.data;
    }else{
      const r=await points.queryUserPoints({pointUserId:row.wallet,point_type:'gift_money',page:1},env);
      if(r?.success&&r.data?.source==='mother')proof=r.data.list?.find(x=>
        String(x.shop_remark||x.shopRemark||'').split(';').map(s=>s.trim()).includes(marker)&&
        (x.point_type||x.pointType||'gift_money')==='gift_money'&&Number(x.get_point??x.point??x.points)===amount);
    }
  }catch{return;}
  if(proof)await sql("UPDATE pp_envelope_draws SET award_state='sent',transaction_id=? WHERE id=? AND award_state='pending'",
    String(proof.id||proof.row_id||''),id).run();
}

async function draw(c,p){
  const {sql,member,now}=c;
  requireRule(Number.isInteger(p.position)&&p.position>=1&&p.position<=9);
  const existing=()=>sql(`SELECT ${receiptFields} ${receiptJoin} WHERE d.campaign=? AND d.member=? AND d.position=?`,
    p.id,member,p.position).first();
  const replay=await existing();
  if(replay)return json({success:true,record:unpack(replay)});
  const row=await sql(`SELECT c.prizes,c.prize_order,c.chance,c.revision,CASE WHEN ${unlimitedSql} THEN NULL ELSE ${stock} END won FROM pp_envelope_campaigns c
    WHERE c.id=? AND ${open}`,p.id,now,now).first();
  if(!row)conflict();
  const prizes=JSON.parse(row.prizes),order=JSON.parse(row.prize_order);
  const unlimited=order.mode==='unlimited';
  const prize=resolveDraw({prizes,order,chance:row.chance},p.position,row.won);
  const credit=prize?.kind==='credit';
  const id=crypto.randomUUID();
  // Only finite pools need the win cursor. Both modes keep the same member and replay checks.
  const prizeIndex=prize?(unlimited?prizes.indexOf(prize):row.won):null;
  const inserted=await sql(`INSERT INTO pp_envelope_draws
    (id,campaign,member,position,drawn,prize_index,code,wallet,award_state)
    SELECT ?,c.id,?,?,?,${unlimited?nextSlot:'?'},?,CASE WHEN ? THEN coalesce(nullif(u.point_line_id,''),u.line_id) END,?
    FROM pp_envelope_campaigns c JOIN users u ON u.line_id=?
    WHERE c.id=? AND c.revision=? AND ${open} ${unlimited?'':`AND ${stock}=?`} AND
      (SELECT count(*) FROM pp_envelope_draws WHERE campaign=c.id AND member=?)<c.attempts
    ON CONFLICT DO NOTHING`,id,member,p.position,now,prizeIndex,prize&&!credit?code():null,
    credit?1:0,credit?'pending':null,member,p.id,row.revision,now,now,...(unlimited?[]:[row.won]),member).run();
  if(credit&&inserted.meta.changes===1)await settle(c,id,true);
  const record=await existing();
  if(!record)conflict();
  return json({success:true,record:unpack(record)});
}

async function redeem({sql,member,admin,shop,now},p){
  if(!admin&&!shop)denied();
  const token=String(p.code||'').toUpperCase().replace(/[\s-]/g,'');
  requireRule(/^[A-F0-9]{16}$/.test(token),'請輸入 16 碼兌換碼');
  if(p.provider&&!shop)denied();
  const gate=(!p.provider&&admin)||providerGate(member,shop);
  const row=await sql(`SELECT ${receiptFields} ${receiptJoin} WHERE d.code=? AND ${gate.sql}`,token,...gate.args).first();
  if(!row||row.redeemed||row.expires<=now)denied('查無可兌換的獎品，請確認店家、兌換碼與期限。',409);
  if(p.action==='redeem'){
    requireRule(p.id===row.id,'請先查驗兌換碼');
    await one(sql(`UPDATE pp_envelope_draws SET redeemed=?,redeemed_by=? WHERE code=? AND id=? AND redeemed IS NULL
      AND id IN (SELECT d.id ${receiptJoin} WHERE d.id=? AND ${sponsorExpiry}>? AND ${gate.sql})`,
      now,member,token,row.id,row.id,now,...gate.args));
  }
  return json({success:true,record:unpack(row)});
}

export async function handleEnvelopes(request,env,profileMapper,points,fetcher=fetch){
  const url=new URL(request.url);
  if(url.pathname!==endpoint)return null;
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  try{
    const c=await context(request,env,profileMapper,fetcher);
    c.points=points;
    if(request.method==='GET'){
      const before=Number(url.searchParams.get('before')||Number.MAX_SAFE_INTEGER);
      requireRule(Number.isSafeInteger(before)&&before>0);
      if(url.searchParams.has('offers'))return await offers(c,url.searchParams.get('offers'),before);
      if(url.searchParams.has('winners'))return await sponsorWinners(c,url.searchParams,before);
      return await overview(c,url.searchParams.get('manage')==='1',before);
    }
    if(request.method!=='POST')denied('不支援此操作',405);
    if(url.searchParams.get('import')==='1')return json(await importEnvelope(c,request,fetcher));
    const p=await readJson(request,12000);
    requireRule(typeof p.id==='string'&&p.id.length<=80||p.action==='check');
    switch(p.action){
      case 'propose':case 'withdraw':return await propose(c,p);
      case 'joint':return await joint(c,p);
      case 'create':return await create(c,p);
      case 'state':return await transition(c,p);
      case 'draw':return await draw(c,p);
      case 'check':case 'redeem':return await redeem(c,p);
      case 'verify':await settle(c,p.id);return json({success:true});
      default:denied('不支援此操作',400);
    }
  }catch(e){
    if(e instanceof RuleError)return json({success:false,error:e.message},400);
    if(e instanceof DirectoryError||e instanceof ShopError)return json({success:false,error:e.message},e.status);
    return json({success:false,error:'暫時無法確認，請重新整理並查看紀錄。'},503);
  }
}
