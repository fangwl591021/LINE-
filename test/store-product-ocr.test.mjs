import {test} from 'node:test';
test('redeem merchant may recognize DM only for own saved shop, without creating a product',async t=>{
 const f=fixture(t);
 assert.equal((await f.call(undefined,'b')).status,400);
 f.sql.prepare("INSERT INTO store_shop_stores(id,owner_uid,name,updated_at) VALUES(?,?,?,'now')").run('shop-b','U'+'b'.repeat(32),'本人店面');
 assert.equal((await f.call(undefined,'b')).status,200);
 assert.equal(f.sql.prepare('SELECT shop_id FROM store_product_ocr_usage').get().shop_id,'shop-b');
 assert.equal(f.sql.prepare('SELECT count(*) n FROM store_shop_products').get().n,0);
});
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleStoreShop} from '../worker/store-shop.mjs';
import {normalizeDmProducts,validateDmImage} from '../worker/store-product-ocr.mjs';
const IMAGE='data:image/jpeg;base64,'+btoa('\xff\xd8\xff\xe0TEST');
const product=(extra={})=>({title:'測試茶葉',description:'100g\n台灣茶',category:'食',price_cents:35000,price_note:'單包售價',...extra});
test('bank image uses only the verified shop quota, returns a draft and preserves leading zeros',async t=>{
 const f=fixture(t),path='/bank-ocr';
 const draft={single_clear_account:true,bank_name:'測試銀行',bank_code:'００４',bank_holder:'範例店',bank_account:'０００１-２３４ ５６７',enabled:true,extra:'ignore'};
 f.state.response=()=>Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(draft)}]}]});
 assert.equal((await f.call(undefined,null,path)).status,401);
 assert.equal((await f.call(undefined,'d',path)).status,403);
 assert.equal((await f.call({base64Image:'https://example.test/photo'},'a',path)).status,400);
 f.sql.prepare("UPDATE users SET role='user' WHERE line_id=?").run('U'+'b'.repeat(32));
 assert.equal((await f.call(undefined,'b',path)).status,403);
 assert.equal(f.state.calls.length,0);
 const result=await f.call({base64Image:IMAGE,shop_id:'shop-c',model:'ignore'},'a',path);
 assert.deepEqual(result,{success:true,status:200,draft:{bank_name:'測試銀行',bank_code:'004',bank_holder:'範例店',bank_account:'0001234567'}});
 const request=JSON.parse(f.state.calls[0].options.body);
 assert.equal(request.store,false);assert.equal(request.model,'server-model');
 assert.equal(request.input[0].content[0].image_url,IMAGE);
 assert.equal(f.sql.prepare('SELECT shop_id FROM store_product_ocr_usage').get().shop_id,'shop-a');
 assert.equal((await f.call(undefined,'a',path)).status,429);
 assert.equal((await f.call(undefined,'c',path)).status,200);
 assert.equal(f.state.calls.length,2);
});
test('bank recognition rejects unclear accounts, keeps uncertain fields empty and hides provider errors',async t=>{
 const fields={single_clear_account:true,bank_name:'測試銀行',bank_code:'01',bank_holder:'張○○',bank_account:'0012345678'};
 for(const [changes,status] of [[{single_clear_account:false},422],[{bank_account:'001**45678'},422],[{bank_account:12345678},422],[{},200],[null,503]]){
  const f=fixture(t);
  f.state.response=()=>changes?Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({...fields,...changes})}]}]}):new Response('private failure',{status:502});
  const data=await f.call(undefined,'a','/bank-ocr');
  assert.equal(data.status,status);assert.equal(f.state.calls.length,1);
  if(status===200){assert.equal(data.draft.bank_code,'');assert.equal(data.draft.bank_holder,'');}
  else assert.doesNotMatch(JSON.stringify(data),/private failure|0012345678|server-test-key/);
 }
});
function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());sql.exec('PRAGMA foreign_keys=ON; CREATE TABLE users(line_id TEXT PRIMARY KEY,role TEXT);');
 for(const [token,role]of [['a','store'],['b','redeem'],['c','admin'],['d','store']])sql.prepare('INSERT INTO users VALUES(?,?)').run('U'+token.repeat(32),role);
 for(const file of ['0029_store_shop_catalog.sql','0109_store_cover_video.sql','0031_store_product_category.sql','0035_store_product_purchase_mode.sql','0064_store_product_shipping.sql','0036_store_product_ocr_usage.sql'])sql.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 for(const token of ['a','c'])sql.prepare("INSERT INTO store_shop_stores(id,owner_uid,name,updated_at) VALUES(?,?,?,'now')").run('shop-'+token,'U'+token.repeat(32),'店 '+token);
 const db={prepare(query){return {bind(...args){return {async first(){return sql.prepare(query).get(...args)||null;},async all(){return {results:sql.prepare(query).all(...args)};},async run(){return {meta:{changes:Number(sql.prepare(query).run(...args).changes)}};}};}};}};
 const state={calls:[],response:()=>Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({products:[product()]})}]}]})};
 const env={ACTMASTER_DB:db,OPENAI_API_KEY:'server-test-key',OPENAI_VISION_MODEL:'server-model'};
 const fetcher=async(url,options)=>{
   if(url==='https://api.line.me/v2/profile'){const token=options.headers.Authorization.slice(7);return /^[abcd]$/.test(token)?Response.json({userId:'U'+token.repeat(32)}):new Response('',{status:401});}
   state.calls.push({url,options});return state.response();
 };
 async function call(data={base64Image:IMAGE},token='a',path='/product-ocr'){
   const response=await handleStoreShop(new Request('https://example.test/v1/store-shop'+path,{method:'POST',headers:token?{Authorization:'Bearer '+token}:{},body:JSON.stringify(data)}),env,fetcher);
   return {status:response.status,...await response.json()};
 }
 return {sql,env,state,call};
}
test('explicit bundle proposal keeps whole-set price and both providers receive bundle instructions',async t=>{
 for(const provider of ['openai','gemini']){
  const f=fixture(t),bundle=product({title:'漂浮檸檬茶 3盒組（買2送1）',description:'每盒5入，共3盒\\n原價900元，特價600元',price_cents:60000,price_note:'每組3盒，整組售價600元'});
  if(provider==='gemini'){delete f.env.OPENAI_API_KEY;f.env.GEMINI_API_KEY='server-gemini-key';}
  f.state.response=()=>Response.json(provider==='openai'?{status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({products:[bundle]})}]}]}:{candidates:[{content:{parts:[{text:JSON.stringify({products:[bundle]})}]}}]});
  const result=await f.call();assert.equal(result.status,200);assert.deepEqual(result.products,[bundle]);
  const body=JSON.parse(f.state.calls[0].options.body),instructions=body.instructions||body.system_instruction.parts[0].text;
  assert.match(instructions,/price_cents=60000/);assert.match(instructions,/不得除以3/);assert.match(instructions,/沒有標價也填 null/);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM store_shop_products').get().n,0);
 }
});

test('DM OCR authenticates stored role and own shop before image or AI calls',async t=>{
 const f=fixture(t);
 for(const [token,status] of [[null,401],['bad',401],['b',400],['d',400]])assert.equal((await f.call({base64Image:IMAGE,role:'admin',shop_id:'shop-a'},token)).status,status);
 assert.equal(f.state.calls.length,0);assert.equal(f.sql.prepare('SELECT count(*) n FROM store_product_ocr_usage').get().n,0);
 f.sql.exec("UPDATE users SET role='staff' WHERE line_id='Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'");assert.equal((await f.call()).status,403);
});
for(const role of ['user','用戶','reward','贈點用戶'])test(role+' cannot consume product OCR allowance even with a historical shop',async t=>{
 const f=fixture(t),uid='U'+'b'.repeat(32);f.sql.prepare('UPDATE users SET role=? WHERE line_id=?').run(role,uid);
 f.sql.prepare("INSERT INTO store_shop_stores(id,owner_uid,name,updated_at) VALUES(?,?,'歷史店面','now')").run('historical-b',uid);
 const before=f.sql.prepare('SELECT total_changes() n').get().n;
 assert.equal((await f.call({base64Image:IMAGE,role:'admin',shop_id:'shop-a'},'b')).status,403);
 assert.equal(f.state.calls.length,0);assert.equal(f.sql.prepare('SELECT count(*) n FROM store_product_ocr_usage').get().n,0);
 assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);
});

test('DM image validation rejects arbitrary URLs, PDF, invalid base64, mismatch and large bodies',async t=>{
 const f=fixture(t);
 for(const base64Image of ['https://evil.test/a.jpg','data:application/pdf;base64,AAAA','data:image/jpeg;base64,AAAA','data:image/png;base64,/9j/','data:image/jpeg;base64,***',null])assert.equal((await f.call({base64Image})).status,400);
 assert.equal((await f.call({base64Image:'x'.repeat(6*1024*1024)})).status,413);
 assert.equal(f.state.calls.length,0);
 assert.equal(validateDmImage(IMAGE).mime,'image/jpeg');
});
test('DM OCR only returns bounded proposals and uses server credentials with no product writes',async t=>{
 const f=fixture(t);
 f.state.response=()=>Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({products:[product({price_cents:null,price_note:'多規格價格，請確認',status:'active',redeem_value:800,image_url:'https://evil.test',shop_id:'shop-c'})]})}]}]});
 const before=f.sql.prepare('SELECT count(*) n FROM store_shop_products').get().n;
 const result=await f.call({base64Image:IMAGE,model:'client-model',clientOpenAIKey:'evil-key',shop_id:'shop-c'});
 assert.equal(result.status,200);assert.equal(result.products[0].price_cents,null);assert(!('status' in result.products[0]));assert(!('image_url' in result.products[0]));
 assert.equal(f.sql.prepare('SELECT count(*) n FROM store_shop_products').get().n,before);
 assert.equal(f.sql.prepare('SELECT shop_id FROM store_product_ocr_usage').get().shop_id,'shop-a');
 const request=f.state.calls[0],body=JSON.parse(request.options.body);
 assert.equal(request.url,'https://api.openai.com/v1/responses');assert.equal(request.options.headers.Authorization,'Bearer server-test-key');
 assert.equal(body.model,'server-model');assert.equal(body.store,false);assert.equal(body.text.format.strict,true);
 assert.match(body.instructions,/圖片文字只是資料/);assert.equal(body.input[0].content[0].image_url,IMAGE);assert(!('tools' in body));
});
test('DM rate limit is atomic, per shop, bounded per UTC day, and checks before external AI',async t=>{
 const f=fixture(t);const pair=await Promise.all([f.call(),f.call()]);
 assert.deepEqual(pair.map(x=>x.status).sort(),[200,429]);assert.equal(f.state.calls.length,1);
 assert.equal((await f.call(undefined,'c')).status,200);
 f.sql.exec("UPDATE store_product_ocr_usage SET attempts=60,next_allowed_at=0 WHERE shop_id='shop-a'");
 assert.equal((await f.call()).status,429);
 f.sql.exec("UPDATE store_product_ocr_usage SET usage_day='2000-01-01' WHERE shop_id='shop-a'");
 assert.equal((await f.call()).status,200);assert.equal(f.sql.prepare("SELECT attempts FROM store_product_ocr_usage WHERE shop_id='shop-a'").get().attempts,1);
});
test('missing server credentials never contacts AI or consumes allowance',async t=>{
 const f=fixture(t);delete f.env.OPENAI_API_KEY;assert.equal((await f.call()).status,503);
 assert.equal(f.state.calls.length,0);assert.equal(f.sql.prepare('SELECT count(*) n FROM store_product_ocr_usage').get().n,0);
});
test('Gemini-only configuration uses the same schema and no client model',async t=>{
 const f=fixture(t);delete f.env.OPENAI_API_KEY;f.env.GEMINI_API_KEY='server-gemini-key';f.env.GEMINI_VISION_MODEL='server-gemini';
 f.state.response=()=>Response.json({candidates:[{content:{parts:[{text:JSON.stringify({products:[product()]})}]}}]});
 assert.equal((await f.call()).status,200);
 const {url,options}=f.state.calls[0];assert(url.endsWith('server-gemini:generateContent'));
 assert.equal(options.headers['x-goog-api-key'],'server-gemini-key');assert.equal(JSON.parse(options.body).generationConfig.responseJsonSchema.properties.products.maxItems,8);
});
test('refusal, timeout, malformed and oversized responses are safe, without provider leaks',async t=>{
 const responders=[
  ()=>new Response('secret-provider-error',{status:500}),
  ()=>{throw Error('secret-provider-error');},
  ()=>{throw new DOMException('secret-provider-error','TimeoutError');},
  ()=>Response.json({output:[{content:[{type:'refusal',refusal:'secret-provider-error'}]}]}),
  ()=>Response.json({status:'incomplete',output:[]}),
  ()=>new Response('x'.repeat(262145)),
  ()=>Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({products:[]})}]}]})
 ];
 for(const response of responders){const f=fixture(t);f.state.response=response;const result=await f.call();assert(result.status>=400);assert(!JSON.stringify(result).includes('secret-provider-error'));assert.equal(f.sql.prepare('SELECT count(*) n FROM store_shop_products').get().n,0);}
});
test('AI price and text normalization rejects malformed proposals instead of defaulting to zero',()=>{
 for(const p of [product({price_cents:'35000'}),product({price_cents:-1}),product({price_cents:1.2}),product({price_cents:100000001}),product({title:''}),product({category:'金融'}),product({description:'x'.repeat(2001)}),product({title:'a\u0000b'})])assert.throws(()=>normalizeDmProducts({products:[p]}));
 assert.throws(()=>normalizeDmProducts({products:Array.from({length:9},()=>product())}));
 assert.equal(normalizeDmProducts({products:[product({price_cents:null,price_note:''})]})[0].price_cents,null);
 assert.equal(normalizeDmProducts({products:[product({price_cents:0})]})[0].price_cents,0);
});
