import {test} from 'node:test';
import {createHash,randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {fixture} from './fixtures/store-muse.mjs';
import worker from '../worker-entry.mjs';
const origin='https://test.invalid',api='/api/muse/',redirect='https://agent.meta.ai/api/hatch/oauth/callback';
async function mobile(t,shop='A',f=fixture(t),auto=true){
  const {db,call,enable}=f;
  const owner=shop.toLowerCase();
  if(auto)await enable(shop);
  const {binding_id:ref}=await call('binding/mobile',owner,{},shop);
  assert.match(ref,/^pp_[a-f0-9]{32}$/);
  const path=api+'mcp/'+ref;
  const send=(target,body,headers={})=>worker.fetch(new Request(origin+target,{
    method:body==null?'GET':'POST',body:body==null?undefined:body instanceof URLSearchParams?body:JSON.stringify(body),
    headers:{...(body instanceof URLSearchParams?{}:{'Content-Type':'application/json'}),Origin:origin,...headers}
  }),{ACTMASTER_DB:db},{});
  const verifier=randomBytes(32).toString('base64url');
  const challenge=createHash('sha256').update(verifier).digest('base64url');
  const query=new URLSearchParams({response_type:'code',client_id:ref,scope:'mcp:read mcp:write',state:'test123',
    redirect_uri:redirect,code_challenge_method:'S256',code_challenge:challenge,resource:origin+path}).toString();
  const pair=(action,extra={})=>send(api+'oauth/'+action,{query,ref,...extra});
  const exchange=(code,extra={})=>send(api+'oauth/token',new URLSearchParams({client_id:ref,redirect_uri:redirect,
    grant_type:'authorization_code',code,code_verifier:verifier,resource:origin+path,...extra}));
  const status=async()=> (await call('binding',owner,undefined,shop)).binding;
  const confirm=async()=>call('binding/confirm',owner,{binding_id:(await status()).binding_id},shop);
  async function connect(){
    const {code}=await (await pair('request')).json();
    await confirm();
    const token=await (await exchange(code)).json();
    assert.equal(token.expires_in,7776000);return token.access_token;
  }
  const rpc=(token,method,params={})=>send(path,{jsonrpc:'2.0',id:3,method,params},{Authorization:'Bearer '+token});
  const tool=async(token,name,args={})=>{
    const r=await rpc(token,'tools/call',{name,arguments:args});
    assert.equal(r.status,200);
    return JSON.parse((await r.json()).result.content[0].text);
  };
  return {...f,ref,path,send,query,exchange,pair,status,confirm,connect,rpc,tool};
}

test('public MCP discovery, mobile client registration and trusted OAuth return only',async t=>{
  const {ref,send,path,query}=await mobile(t);
  const auth=await send(path,{method:'initialize'});
  assert.equal(auth.status,401);assert.ok(auth.headers.get('www-authenticate').includes('oauth-protected-resource'+path));
  const metadata=await (await send('/.well-known/oauth-protected-resource'+path)).json();
  assert.equal(metadata.resource,origin+path);
  const issuer=await (await send('/.well-known/oauth-authorization-server')).json();
  assert.deepEqual(issuer.code_challenge_methods_supported,['S256']);
  assert.equal((await send(api+'oauth/register',{redirect_uris:[redirect]})).status,201);
  assert.equal((await send(api+'oauth/register',{redirect_uris:[redirect+'.invalid']})).status,400);
  const u=api+'oauth/authorize?';
  const form=await send(u+query);
  assert.equal(form.status,200);assert.match(form.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  for(const q of [query+'&redirect_uri='+redirect,query.replace('S256','plain'),query.replace('agent.meta.ai','example.org'),
    query.replace('client_id='+ref,'client_id=no'),query.replace('state=test123','state='),query.replace('mcp%3Awrite','admin')]){
    assert.equal((await send(u+q)).status,400);
  }
  assert.equal((await send(path,{}, {Origin:'https://bad.invalid'})).status,403);
  assert.equal((await send(api+'oauth/request',{query,ref},{Origin:'https://bad.invalid'})).status,400);
});

test('no grant from public instruction alone, PKCE, shop confirmation, single-use and revocation',async t=>{
  const {pair,call,confirm,query,ref,exchange,status,sql,rpc}=await mobile(t);
  assert.equal((await exchange('oa_'+'a'.repeat(64))).status,400);
  const {code,number}=await (await pair('request')).json();
  assert.match(number,/^\d{6}$/);
  assert.equal((await status()).binding_id,ref+'.ask.'+number);
  assert.equal((await pair('request')).status,403);
  assert.equal((await exchange(code)).status,400);
  assert.equal((await (await pair('check',{code})).json()).approved,false);
  const confirmData={binding_id:(await status()).binding_id};
  await call('binding/confirm','b',confirmData,'A',403);
  await call('binding/confirm','c',confirmData,'A',403);
  await confirm();
  await call('binding/confirm','a',confirmData,'A',409);
  assert.equal((await (await pair('check',{code})).json()).approved,true);
  for(const patch of [{code_verifier:'x'.repeat(43)},{redirect_uri:redirect+'.bad'},{client_id:'pointpass'},
    {resource:origin+api+'mcp/pp_'+'a'.repeat(32)}]){
    assert.equal((await exchange(code,patch)).status,400);
  }
  const both=await Promise.all([exchange(code),exchange(code)]);
  assert.deepEqual(both.map(r=>r.status).sort(),[200,400]);
  const {access_token:token}=await both.find(r=>r.ok).json();
  assert.equal((await status()).state,'bound');
  const stored=JSON.stringify(sql.prepare('select * from muse_tokens').all());
  for(const val of [code,token,query])assert.ok(!stored.includes(val));
  await call('binding/revoke','a',{binding_id:(await status()).binding_id});
  assert.equal((await rpc(token,'tools/list')).status,401);
});

test('mobile cancellation, supersession and 5 minute expiry invalidate handoff',async t=>{
  const f=fixture(t);
  for(const action of ['cancel','rotate','expire','disable']){
    const {pair,sql,exchange,status,confirm,enable,call}=await mobile(t,'A',f);
    const {code}=await (await pair('request')).json();
    await confirm();
    if(action==='cancel')assert.equal((await pair('cancel',{code})).status,200);
    if(action==='rotate')await call('binding/mobile','a',{});
    if(action==='expire')sql.exec('UPDATE muse_tokens SET expires_at=unixepoch()-1');
    if(action==='disable')await enable('A',false);
    assert.equal((await pair('check',{code})).status,403);
    assert.equal((await exchange(code)).status,400);
    if(action==='cancel')assert.equal((await status()).state,'revoked');
  }
});

test('two store MCP echo and draft lifecycle hides credentials and preserves approval',async t=>{
  const f=fixture(t);
  const a=await mobile(t,'A',f,false),b=await mobile(t,'B',f,false);
  const ta=await a.connect(),tb=await b.connect();
  assert.equal((await a.rpc(tb,'tools/list')).status,403);
  const init=await (await a.rpc(ta,'initialize',{protocolVersion:'2025-06-18'})).json();
  assert.equal(init.result.protocolVersion,'2025-06-18');
  const tools=(await (await a.rpc(ta,'tools/list')).json()).result.tools;
  assert.deepEqual(tools.map(x=>x.name),['connection_status','claim_task','complete_task']);
  assert.equal((await a.tool(ta,'connection_status')).connected,true);
  const draft=await a.task('promo_copy',{text:'商品促銷'});
  assert.equal((await a.tool(ta,'claim_task',{echo_only:true})).task,null);
  const echo=await a.task();
  const item=await a.tool(ta,'claim_task',{echo_only:true});
  assert.equal(item.task_id,echo);
  assert.ok(!/claim_token|muse_|mc_|owner_uid|workspace_id/.test(JSON.stringify(item)));
  const result={task_id:echo,batch:item.batch,text:item.payload.text};
  assert.equal((await b.rpc(tb,'tools/call',{name:'complete_task',arguments:result})).status,403);
  assert.equal((await a.tool(ta,'complete_task',result)).task.status,'completed');
  assert.ok((await a.tool(ta,'complete_task',result)).replayed);
  const job=await a.tool(ta,'claim_task');
  assert.equal(job.task_id,draft);
  assert.equal((await a.tool(ta,'complete_task',{task_id:draft,batch:job.batch,text:'滿額贈'})).task.status,'pending_approval');
  assert.equal((await a.call('tasks/'+draft,'a')).task.adopted_copy,null);
  await a.call('tasks/'+draft+'/approve','a',{});
  assert.equal((await a.call('tasks/'+draft,'a')).task.adopted_copy,'滿額贈');
});
