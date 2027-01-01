import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { defaultCheckinDashboardConfig, normalizeCheckinDashboardConfig, buildCheckinDashboardMessage } from '../worker/checkin-chat-dashboard-render.mjs';
import { handleCheckinChatDashboard, readCheckinDashboardSnapshots } from '../worker/checkin-chat-dashboard.mjs';
import { readPublicDashboardProduct, productDisplay } from '../worker/checkin-dashboard-products.mjs';
import { supplementCheckinMallCards } from '../worker/checkin-mall-card.mjs';
const ADMIN='U'+'f'.repeat(32),MEMBER='U'+'e'.repeat(32), NOW=Date.parse('2026-10-25T05:00:00Z');
const shopId=i=>'00000000-0000-0000-0000-'+String(i).padStart(12,'0');
const productPage=(id='p1',shop=shopId(1),pageId='selected')=>({id:pageId,kind:'product',shopId:shop,productId:id});
const config=()=>({...defaultCheckinDashboardConfig(),pages:[defaultCheckinDashboardConfig().pages[0],productPage()]});
function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec("PRAGMA foreign_keys=ON;CREATE TABLE users(row_id TEXT PRIMARY KEY,line_id TEXT UNIQUE,legacy_line_id TEXT DEFAULT '',point_line_id TEXT DEFAULT '',role TEXT,name TEXT DEFAULT '',phone TEXT DEFAULT '');CREATE TABLE user_identity_links(old_line_id TEXT,new_line_id TEXT,status TEXT);CREATE TABLE protected_points(balance INTEGER);INSERT INTO protected_points VALUES(999);");
 for(const file of ['0029_store_shop_catalog.sql','0031_store_product_category.sql','0035_store_product_purchase_mode.sql','0064_store_product_shipping.sql','0063_checkin_mall_cards.sql','0071_checkin_chat_dashboard.sql','0072_checkin_dashboard_products.sql'])sql.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 sql.exec('BEGIN');try{sql.exec(readFileSync(new URL('../migrations/0073_checkin_mall_event_cards.sql',import.meta.url),'utf8'));sql.exec('COMMIT');}catch(error){sql.exec('ROLLBACK');throw error;}
 for(const [uid,role] of [[ADMIN,'admin'],[MEMBER,'user']])sql.prepare('INSERT INTO users(row_id,line_id,role) VALUES(?,?,?)').run(uid,uid,role);
 for(const [i,role,status] of [[1,'store','active'],[2,'redeem','active'],[3,'store','draft'],[4,'staff','active']]){
  const uid='U'+String(i).padStart(32,'0');sql.prepare('INSERT INTO users(row_id,line_id,role) VALUES(?,?,?)').run(uid,uid,role);
  sql.prepare('INSERT INTO store_shop_stores(id,owner_uid,name,status,updated_at) VALUES(?,?,?,?,?)').run(shopId(i),uid,'公開店家'+i,status,'now');
 }
 const put=(id='p1',shop=shopId(1),status='active')=>sql.prepare("INSERT INTO store_shop_products(id,shop_id,title,description,image_url,price_cents,purchase_mode,redeem_type,redeem_value,status,updated_at,request_key) VALUES(?,?,?,'公開服務介紹','https://images.test/a.png',1180000,'online','percent',50,?,'now',?)").run(id,shop,'公開商品 '+id,status,'key-'+id);
 put();put('display',shopId(2));put('draft',shopId(1),'draft');put('hidden',shopId(3));put('ineligible',shopId(4));
 const queries=[],writes=[],pushes=[];let pointReads=0,mainAttempts=0,races=0,failChild=false,writeHook=null;
 const prepare=(query,args=[])=>({bind(...values){return prepare(query,values);},async first(){queries.push(query);return sql.prepare(query).get(...args)||null;},async all(){queries.push(query);return{success:true,results:sql.prepare(query).all(...args)};},async run(){
  assert.match(query,/^\s*(UPDATE checkin_chat_dashboard_templates|INSERT INTO checkin_chat_dashboard_snapshots|INSERT INTO checkin_chat_dashboard_product_snapshots|INSERT OR IGNORE INTO checkin_mall_cards|UPDATE checkin_mall_cards)/);
  if(query.startsWith('UPDATE checkin_chat_dashboard_templates')&&writeHook){const hook=writeHook;writeHook=null;hook();}
  if(query.startsWith('INSERT INTO checkin_chat_dashboard_snapshots')){mainAttempts++;if(races>0&&query.includes('p.version=?')){races--;sql.prepare("UPDATE store_shop_products SET version=version+1,price_cents=price_cents+100 WHERE id='p1'").run();}}
  if(failChild&&query.startsWith('INSERT INTO checkin_chat_dashboard_product_snapshots'))throw Error('child table unavailable');
  writes.push(query);const result=sql.prepare(query).run(...args);return{success:true,meta:{changes:Number(result.changes)}};
 }});
 const db={prepare,withSession(){return this;},async batch(statements){sql.exec('BEGIN');try{const out=[];for(const statement of statements)out.push(await statement.run());sql.exec('COMMIT');return out;}catch(error){sql.exec('ROLLBACK');throw error;}}};
 const env={ACTMASTER_DB:db,CHECKIN_MALL_CARD_ENABLED:'true',LINE_CHANNEL_ACCESS_TOKEN:'fake-no-real-send'};
 const fetcher=async(url,options)=>{if(url==='https://api.line.me/v2/profile'){const uid=options.headers.Authorization.slice(7);return /^U[0-9a-f]{32}$/i.test(uid)?Response.json({userId:uid}):Response.json({},{status:401});}assert.equal(url,'https://api.line.me/v2/bot/message/push');pushes.push(JSON.parse(options.body));return Response.json({});};
 const call=async(path='',body,uid=ADMIN)=>{const request=new Request('https://worker.test/v1/checkin-chat-dashboard'+path,{method:body?'POST':'GET',headers:{...(uid?{Authorization:'Bearer '+uid}:{}),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const response=await handleCheckinChatDashboard(request,env,row=>({role:row.role}),fetcher,NOW);return{status:response.status,...await response.json()};};
 const save=(value=config(),revision=0)=>call('/draft',{expectedDraftRevision:revision,config:value,requestKey:crypto.randomUUID()});
 const publish=(revision=1,published=0)=>call('/publish',{expectedDraftRevision:revision,expectedPublishedRevision:published,requestKey:crypto.randomUUID()});
 // Repeating the default call models redelivery of the same message, not a new daily claim.
 const send=(uid=MEMBER,eventId='product-fixture-'+uid)=>supplementCheckinMallCards([{type:'message',source:{type:'user',userId:uid},timestamp:NOW,webhookEventId:eventId,message:{type:'text',text:'會員打卡'}}],env,{success:true},{async read(userId){pointReads++;return{identity:userId,balance:12867};}},fetcher,NOW);
 return{sql,db,env,put,queries,writes,pushes,call,save,publish,send,get pointReads(){return pointReads;},get mainAttempts(){return mainAttempts;},setRaces(value){races=value;},setFailChild(value){failChild=value;},setWriteHook(value){writeHook=value;}};
}
test('product-page config is a reference-only additive union with unique products and protected wallet',()=>{
 assert.deepEqual(normalizeCheckinDashboardConfig(config()).pages[1],productPage());
 for(const mutate of [c=>c.pages.reverse(),c=>c.pages[1].title='偽造商品',c=>c.pages[1].priceCents=1,c=>c.pages[1].active=true,c=>c.pages[1].heroImageUrl='https://private.test',c=>c.pages[1].shopId='private',c=>c.pages[1].productId='../bad',c=>c.pages.push(productPage('p1',shopId(1),'duplicate'))]){const c=config();mutate(c);assert.throws(()=>normalizeCheckinDashboardConfig(c));}
});
test('admin catalog follows public visibility and exposes no owner, bank, customer or mutation authority',async t=>{
 const f=fixture(t),before=f.sql.prepare('SELECT total_changes() n').get().n;
 const shops=await f.call('/catalog?view=shops');assert.equal(shops.status,200);assert.deepEqual(shops.shops.map(shop=>shop.id),[shopId(1),shopId(2)]);
 const products=await f.call('/catalog?view=products');assert.deepEqual(products.products.map(product=>product.productId),['display','p1']);
 for(const product of products.products){assert.deepEqual(Object.keys(product).sort(),['shopId','productId','title','shopName','imageUrl','priceCents','purchaseMode','merchantEnabled','redeemType','redeemValue','version','shopVersion','display'].sort());assert(!JSON.stringify(product).includes('owner_uid'));}
 assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);assert.equal(f.writes.length,0);assert.equal(f.pointReads,0);assert.equal(f.pushes.length,0);
 for(const uid of ['',MEMBER])assert([401,403].includes((await f.call('/catalog?view=products',undefined,uid)).status));
});
test('catalog shop filter is server-side, pages are complete and query attacks cannot expand scope',async t=>{
 const f=fixture(t);for(let i=0;i<82;i++)f.put('page-'+String(i).padStart(3,'0'));
 const ids=[];let after='';do{const result=await f.call('/catalog?view=products&shop='+shopId(1)+'&q=page-&after='+after);assert.equal(result.status,200);assert(result.products.length<=40);ids.push(...result.products.map(product=>product.productId));after=result.next;}while(after);
 assert.equal(ids.length,82);assert.equal(new Set(ids).size,82);
 assert.deepEqual((await f.call('/catalog?view=products&shop='+shopId(2))).products.map(product=>product.productId),['display']);
 assert(f.queries.filter(query=>query.includes('FROM store_shop_products p')&&query.includes('LIMIT 41')).every(query=>query.includes("(?='' OR s.id=?)")));
 for(const query of ['view=products&role=admin','view=products&view=shops','view=unknown','view=products&shop=bad','view=products&q='+'x'.repeat(81),'view=products&after=../bad'])assert.equal((await f.call('/catalog?'+query)).status,400);
 assert.equal((await f.call('/catalog?view=products&q='+encodeURIComponent("' OR 1=1 --"))).products.length,0);
});
test('redeem products support online/points claims while reward-only stores are excluded without deleting snapshots',async t=>{
 const f=fixture(t),display=await readPublicDashboardProduct(f.db,shopId(2),'display');assert.equal(display.merchantEnabled,true);assert.equal(display.redeemValue,50);
 assert.match(display.display.body,/網購商品/);assert.match(display.display.body,/最高折抵 50%/);
 f.sql.prepare("UPDATE users SET role='reward' WHERE line_id=?").run('U'+String(2).padStart(32,'0'));
 assert.equal(await readPublicDashboardProduct(f.db,shopId(2),'display'),null);
 assert.deepEqual((await f.call('/catalog?view=products')).products.map(product=>product.productId),['p1']);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM store_shop_products WHERE id='display'").get().n,1);
 f.sql.prepare("UPDATE store_shop_products SET image_url=? WHERE id='p1'").run('https://images.test/'+'a'.repeat(2050));const product=await readPublicDashboardProduct(f.db,shopId(1),'p1');assert(product);assert.equal(product.imageUrl,'');
 assert.equal(await readPublicDashboardProduct(f.db,shopId(1),'hidden'),null);assert.equal(await readPublicDashboardProduct(f.db,shopId(1),'draft'),null);
});
test('draft retains unavailable references, preview is neutral and publish rejects without changing product status',async t=>{
 const f=fixture(t);assert.equal((await f.save()).status,200);f.sql.prepare("UPDATE store_shop_products SET status='draft' WHERE id='p1'").run();
 const loaded=await f.call();assert.equal(loaded.status,200);assert.deepEqual(loaded.template.draftConfig.pages[1],productPage());assert.equal(loaded.unavailableProducts[0].reason,'not_public');
 assert.equal((await f.save(config(),1)).status,200);const preview=await f.call('/preview',{config:config()});assert.equal(preview.status,200);assert.match(JSON.stringify(preview.message),/商品資訊暫時無法顯示/);assert(!JSON.stringify(preview.message).includes('公開商品 p1'));
 const published=await f.publish(2);assert.equal(published.status,409);assert.equal(published.code,'PRODUCT_UNAVAILABLE');assert.equal(f.sql.prepare('SELECT published_revision FROM checkin_chat_dashboard_templates').get().published_revision,0);assert.equal(f.sql.prepare("SELECT status FROM store_shop_products WHERE id='p1'").get().status,'draft');assert.equal(f.pointReads,0);assert.equal(f.pushes.length,0);
});
test('publish atomically rejects product changes after the public read',async t=>{
 const f=fixture(t);await f.save();f.setWriteHook(()=>f.sql.prepare("UPDATE store_shop_products SET status='draft',version=version+1 WHERE id='p1'").run());
 const response=await f.publish();assert.equal(response.status,409);assert.equal(response.code,'PRODUCT_CHANGED');assert.equal(f.sql.prepare('SELECT published_revision FROM checkin_chat_dashboard_templates').get().published_revision,0);
});
test('selected products render a fixed page-scoped CTA and immutable values in one message',async t=>{
 const f=fixture(t);await f.save();await f.publish();await f.send();assert.equal(f.pushes.length,1);assert.equal(f.pushes[0].messages.length,1);assert.equal(f.pointReads,1);
 const message=f.pushes[0].messages[0],page=message.contents.contents[1],cta=page.footer.contents.find(node=>node.type==='button').action,url=new URL(cta.uri);
 assert.equal(cta.label,'查看商品');assert.deepEqual([...url.searchParams.keys()],['shopSection','checkinCard','checkinAction','checkinPage']);assert.equal(url.searchParams.get('checkinAction'),'product');assert.equal(url.searchParams.get('checkinPage'),'selected');assert(!url.href.includes(shopId(1)));assert(!url.href.includes('p1'));assert(!url.href.includes(MEMBER));
 const main=f.sql.prepare('SELECT * FROM checkin_chat_dashboard_snapshots').get(),target=f.sql.prepare('SELECT * FROM checkin_chat_dashboard_product_snapshots').get();assert.deepEqual(JSON.parse(main.message_json),message);assert.equal(target.available,1);assert.equal(JSON.parse(target.product_json).priceCents,1180000);
 f.sql.prepare("UPDATE store_shop_products SET title='後來的名稱',price_cents=1,status='draft',version=version+1 WHERE id='p1'").run();
 const read=(await readCheckinDashboardSnapshots(f.db,[main.card_id])).get(main.card_id);
 const selected=read.productSnapshots.find(row=>row.pageId==='selected');
 assert.equal(selected.product.title,'公開商品 p1');assert.equal(selected.product.priceCents,1180000);assert.equal(selected.createdAt,NOW);
 assert.equal(f.sql.prepare('SELECT balance FROM protected_points').get().balance,999);
});
for(const count of [1,2])test('sender version race '+count+' preserves the wallet and resolves at most once before neutral fallback',async t=>{
 const f=fixture(t);await f.save();await f.publish();f.setRaces(count);await f.send();assert.equal(f.pushes.length,1);assert.equal(f.pointReads,1);assert.equal(f.mainAttempts,count+1);
 const target=f.sql.prepare('SELECT * FROM checkin_chat_dashboard_product_snapshots').get(),raw=JSON.stringify(f.pushes[0]);assert.match(raw,/12,867 元/);
 if(count===1){assert.equal(target.available,1);assert.equal(JSON.parse(target.product_json).priceCents,1180100);}else{assert.equal(target.available,0);assert.equal(target.product_json,null);assert.match(raw,/商品資訊暫時無法顯示/);assert(!raw.includes('公開商品 p1'));}
 await f.send();assert.equal(f.pushes.length,1);assert.equal(f.pointReads,1);
});
test('unpublished products keep their original page position as neutral without revealing stored fields',async t=>{
 const f=fixture(t);await f.save();await f.publish();f.sql.prepare("UPDATE store_shop_products SET status='draft',title='PRIVATE-DRAFT-NAME' WHERE id='p1'").run();await f.send();
 const raw=JSON.stringify(f.pushes[0]);assert.match(raw,/商品資訊暫時無法顯示/);assert(!raw.includes('PRIVATE-DRAFT-NAME'));assert(!raw.includes('公開商品 p1'));
 const cards=f.pushes[0].messages[0].contents.contents;
 assert.equal(cards.length,3);assert.match(JSON.stringify(cards[1]),/商品資訊暫時無法顯示/);assert.match(JSON.stringify(cards[2]),/公開商品 display/);
 const target=f.sql.prepare('SELECT * FROM checkin_chat_dashboard_product_snapshots').get();assert.equal(target.available,0);assert.equal(target.product_json,null);assert.equal(productDisplay(null).heroImageUrl,'');
});
test('one check-in carousel adds up to four distinct public stores with page-specific links and uncropped images',async t=>{
 const f=fixture(t);
 f.put('same-shop',shopId(1));
 for(let i=5;i<=12;i++){
  const uid='U'+String(i).padStart(32,'0');
  f.sql.prepare('INSERT INTO users(row_id,line_id,role) VALUES(?,?,?)').run(uid,uid,'store');
  f.sql.prepare('INSERT INTO store_shop_stores(id,owner_uid,name,status,updated_at) VALUES(?,?,?,?,?)').run(shopId(i),uid,'公開店家'+i,'active','now');
  f.put('extra-'+i,shopId(i));f.put('alt-'+i,shopId(i));
 }
 f.sql.prepare("UPDATE store_shop_products SET image_url='' WHERE shop_id=?").run(shopId(5));
 f.sql.prepare("UPDATE store_shop_products SET status='draft' WHERE shop_id=?").run(shopId(6));
 await f.save();await f.publish();await f.send();await f.send();
 assert.equal(f.pushes.length,1);assert.equal(f.pushes[0].messages.length,1);assert.equal(f.pointReads,1);
 const message=f.pushes[0].messages[0],cards=message.contents.contents;
 assert.equal(cards.length,6);assert.match(JSON.stringify(cards[0]),/12,867 元/);
 const main=f.sql.prepare('SELECT * FROM checkin_chat_dashboard_snapshots').get();
 const saved=(await readCheckinDashboardSnapshots(f.db,[main.card_id])).get(main.card_id);
 assert.deepEqual(saved.message,message);assert.equal(saved.productSnapshots.length,5);
 assert.deepEqual(saved.config.pages.slice(0,2),config().pages);
 assert.equal(new Set(saved.productSnapshots.map(p=>p.shopId)).size,5);
 for(const [index,page] of saved.config.pages.entries()){
  if(!index)continue;
  assert(![3,4,5,6].map(shopId).includes(page.shopId));
  const card=cards[index],target=saved.productSnapshots.find(p=>p.pageId===page.id);
  assert.equal(target.productId,page.productId);assert.equal(target.shopId,page.shopId);
  assert.equal(card.header.contents[1].text,target.product.title);
  assert.equal(card.hero,undefined);
  const image=card.body.contents[0].contents[0].contents[0];
  assert.equal(image.aspectRatio,'1100:1000');assert.equal(image.aspectMode,'fit');
  assert.equal(image.url,target.product.imageUrl);
  const uri=new URL(card.footer.contents[0].action.uri);
  assert.equal(uri.searchParams.get('checkinCard'),main.card_id);assert.equal(uri.searchParams.get('checkinPage'),page.id);
  assert.equal(card.footer.contents[1].text,(index+1)+' / 6 頁');
 }
 assert.equal(JSON.parse(f.sql.prepare('SELECT published_json FROM checkin_chat_dashboard_templates').get().published_json).pages.length,2);
 assert.equal(f.sql.prepare('SELECT balance FROM protected_points').get().balance,999);
});
test('side by side product cards fit 460 display pixels at 125% and keep small buttons throughout',async t=>{
 const f=fixture(t),longTitle='客製商品'.repeat(25),longShop='商店'.repeat(40);
 f.sql.prepare("UPDATE store_shop_products SET title=? WHERE id='p1'").run(longTitle);
 f.sql.prepare("UPDATE store_shop_stores SET name=? WHERE id=?").run(longShop,shopId(1));
 await f.save();await f.publish();await f.send();
 const cards=f.pushes[0].messages[0].contents.contents;
 assert.equal(cards.length,3);
 const row=cards[0].footer.contents[0];
 assert.equal(row.type,'box');assert.equal(row.layout,'horizontal');assert.equal(row.contents.length,2);
 assert(row.contents.every(b=>b.type==='button'&&b.flex===1&&b.adjustMode==='shrink-to-fit'));
 const buttons=[...row.contents,...cards.slice(1).map(c=>c.footer.contents[0])];
 assert(cards.every(c=>c.footer.height==='92px'&&c.footer.paddingAll==='8px'));
 assert(buttons.every(b=>b.style==='primary'&&b.color===cards[0].header.backgroundColor));
 assert.deepEqual(row.contents.map(b=>new URL(b.action.uri).searchParams.get('checkinAction')),['mall','details']);
 assert.deepEqual(buttons.map(b=>b.action.label),['前往商城','查看購物金明細','查看商品','查看商品']);
 assert(buttons.every(b=>b.height==='sm'));
 assert.equal(cards[0].body.height,undefined);
 assert.equal(cards[1].header.contents[1].text,longTitle);
 assert.equal(cards[0].body.paddingAll,'8px');assert.equal(cards[0].body.contents[0].paddingAll,'10px');
 assert.equal(cards[1].header.contents[0].text,longShop);
 for(const {header,hero,body,footer} of cards.slice(1)){
  assert.equal(hero,undefined);assert.equal(body.contents[0].layout,'horizontal');
  const [image,details]=body.contents[0].contents;
  assert.equal(image.width,'52%');assert.equal(image.maxWidth,'148px');
  const height=[header,body,footer].reduce((sum,box)=>sum+parseFloat(box.height),0);
  assert.equal(Math.round(height*1.25),460);
  assert.equal(header.contents[1].maxLines,2);assert.equal(header.contents[0].maxLines,1);
  assert.equal(details.contents[0].text,'NT$ 11,800');
  assert.match(details.contents[1].text,/網購商品/);assert.match(details.contents[2].text,/最高折抵 50%/);
  assert.match(body.contents[1].text,/結帳確認/);assert.match(footer.contents.at(-1).text,/記錄登入/);
 }
});
test('a selected product without a photo keeps its details without an empty media column',async t=>{
 const f=fixture(t);f.sql.prepare("UPDATE store_shop_products SET image_url='' WHERE id='p1'").run();
 await f.save();await f.publish();await f.send();
 const card=f.pushes[0].messages[0].contents.contents[1];
 assert.equal(card.hero,undefined);assert.equal(card.body.height,undefined);
 assert.equal(card.body.contents[0].contents.length,1);
 assert.equal(card.body.contents[0].contents[0].contents[0].text,'NT$ 11,800');
 assert.equal(card.footer.contents[0].action.label,'查看商品');
});
test('recommendations respect reserved page ids and the twelve-page carousel cap',async t=>{
 const f=fixture(t),value=config();
 while(value.pages.length<11)value.pages.push({...defaultCheckinDashboardConfig().pages[1],id:'suggested-'+(value.pages.length-1)});
 await f.save(value);await f.publish();await f.send();
 const cards=f.pushes[0].messages[0].contents.contents;
 assert.equal(cards.length,12);assert.equal(new URL(cards[11].footer.contents[0].action.uri).searchParams.get('checkinPage'),'suggested-10');
});
test('unavailable recommendations do not remove wallet or selected product',async t=>{
 const f=fixture(t);await f.save();await f.publish();
 const prepare=f.db.prepare;
 f.db.prepare=sql=>{if(sql.includes('ROW_NUMBER()'))throw Error('sampling unavailable');return prepare(sql);};
 await f.send();
 const cards=f.pushes[0].messages[0].contents.contents;
 assert.equal(cards.length,2);assert.match(JSON.stringify(cards[1]),/公開商品 p1/);
});
test('child snapshot write failure rolls back the main snapshot and sends nothing',async t=>{
 const f=fixture(t);await f.save();await f.publish();f.setFailChild(true);await f.send();assert.equal(f.pushes.length,0);assert.equal(f.sql.prepare('SELECT count(*) n FROM checkin_chat_dashboard_snapshots').get().n,0);assert.equal(f.sql.prepare('SELECT count(*) n FROM checkin_chat_dashboard_product_snapshots').get().n,0);assert.equal(f.sql.prepare('SELECT state FROM checkin_mall_cards').get().state,'preparing');
 f.setFailChild(false);await f.send();assert.equal(f.pointReads,1);assert.equal(f.pushes.length,0);
 await f.send(MEMBER,'product-recovered-event');assert.equal(f.pointReads,2);assert.equal(f.pushes.length,1);assert.equal(f.sql.prepare('SELECT count(*) n FROM checkin_chat_dashboard_snapshots').get().n,1);
});
