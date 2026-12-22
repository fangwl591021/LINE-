import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { runCashierRequest } from '../worker/store-cashier-requests.mjs';
import { handleStoreVenueQr, isStoreVenueQrCode } from '../worker/store-venue-qr.mjs';

const owner = 'U'+'1'.repeat(32);
const otherOwner = 'U'+'2'.repeat(32);
const buyer = 'U'+'3'.repeat(32);
const alias = 'U'+'4'.repeat(32);
const stranger = 'U'+'5'.repeat(32);
const shopId = 'venue-one';
const location = extra => ({latitude:25.011,longitude:121.520,accuracy:8,capturedAt:Date.now(),...extra});

function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec('CREATE TABLE users(line_id TEXT PRIMARY KEY,role TEXT,network_id TEXT,name TEXT);');
  for (const migration of ['0029_store_shop_catalog.sql','0030_store_cashier_requests.sql','0108_store_venue_qr.sql']) {
    sql.exec(readFileSync(new URL('../migrations/'+migration,import.meta.url),'utf8'));
  }
  for (const [uid,role] of [[owner,'store'],[otherOwner,'admin'],[buyer,'user'],[alias,'user'],[stranger,'user']]) {
    sql.prepare('INSERT INTO users VALUES(?,?,?,?)').run(uid,role,'test-network','Test member');
  }
  for (const [id,uid] of [[shopId,owner],['venue-two',otherOwner]]) {
    sql.prepare(`INSERT INTO store_shop_stores (id,owner_uid,name,address,status,updated_at)
      VALUES(?,?,?,'店面地址','active',CURRENT_TIMESTAMP)`).run(id,uid,'門市');
  }
  const db = {prepare(query) {
    return {bind(...args) {
      return {
        async first() { return sql.prepare(query).get(...args) || null; },
        async all() { return {results:sql.prepare(query).all(...args)}; },
        async run() { return {meta:{changes:Number(sql.prepare(query).run(...args).changes)}}; }
      };
    }};
  }};
  const env = {ACTMASTER_DB:db};
  let balance = 1000, writes = 0;
  const service = {
    resolveCustomer:async uid => ({customerPointUserId:uid===alias ? buyer : uid,user:{name:'Test member'}}),
    quoteBalance:async () => balance,
    async execute({payload,beforeWrite}) {
      if (payload.deductPoints>balance) {
        return {success:false,code:'insufficient_points',data:{balanceBefore:balance}};
      }
      await beforeWrite(payload.customerUserId);
      writes += 1;
      balance += payload.rewardPoints || -payload.deductPoints;
      return {success:true};
    }
  };
  const api = (actor,action,params={}) => handleStoreVenueQr({...params,authenticatedUserId:actor,action},env,service);
  const save = (settings={}) => api(owner,'save',{
    version:0,latitude:25.011,longitude:121.520,address:'已核對的門市地址',radius:100,
    enabled:true,discountPercent:10,giftPoints:15,...settings
  });
  return {env,sql,service,api,save,balance:() => balance,setBalance:value => { balance=value; },writes:() => writes};
}

test('merchant settings belong to the signed-in store, QR stays fixed, buyer sees only public fields',async t => {
  const {api,save,sql} = fixture(t);
  const initial = await api(owner,'settings');
  assert.equal(initial.data.version,0);
  assert.equal(initial.data.radius,100);
  assert.equal((await api(stranger,'settings',{ownerId:owner})).code,'store_required');
  const result = await save({shopId:'venue-two'});
  assert.equal(result.success,true);
  const {code,version} = result.data;
  assert.equal(isStoreVenueQrCode(code),true);
  assert.equal((await api(otherOwner,'settings')).data.code,'');
  const venue = await api(buyer,'venue',{code});
  assert.equal(venue.data.address,'已核對的門市地址');
  for (const field of ['latitude','longitude','owner_uid','network_id']) assert.equal(field in venue.data,false);
  assert.equal((await save({discountPercent:20})).code,'stale_settings');
  sql.prepare("UPDATE store_shop_stores SET status='draft' WHERE id=?").run(shopId);
  const off = await save({enabled:false,version});
  assert.equal(off.success,true);
  assert.equal(off.data.code,code);
  assert.equal((await api(buyer,'venue',{code})).code,'venue_unavailable');
});

test('server computes checkout and rejects out of range, inaccurate, stale and insufficient attempts',async t => {
  const f = fixture(t), {code,version} = (await f.save()).data;
  f.setBalance(100);
  assert.deepEqual((await f.api(buyer,'quote',{code,amount:1259})).data,{
    amount:1259,points:125,payableAmount:1134,discountPercent:10,version,balance:100,enough:false
  });
  const redeem = (coords,extra={}) => f.api(buyer,'redeem',{
    code,version,amount:1250,requestId:crypto.randomUUID(),location:coords,...extra
  });
  assert.equal((await redeem(location({latitude:25.020}))).code,'location_outside');
  assert.equal((await redeem(location({accuracy:200}))).code,'location_inaccurate');
  assert.equal((await redeem(location({capturedAt:Date.now()-65_000}))).code,'location_unavailable');
  assert.equal((await redeem(location(),{version:99})).code,'stale_quote');
  const insufficient = await redeem(location(),{points:1,balance:100000});
  assert.equal(insufficient.code,'insufficient_points');
  assert.equal(insufficient.data.balance,100);
  assert.equal(f.writes(),0);
  assert.equal(f.balance(),100);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM store_cashier_requests WHERE status=\'failed\'').get().n,1);
});

test('redemption retries get the original receipt and other users cannot fetch it',async t => {
  const f = fixture(t), {code,version} = (await f.save()).data;
  const params = {code,version,amount:1250,requestId:crypto.randomUUID(),location:location(),
    ownerId:otherOwner,customerUserId:stranger,deductPoints:1};
  const [a,b] = await Promise.all([f.api(buyer,'redeem',params),f.api(buyer,'redeem',params)]);
  assert.equal(a.success,true);
  assert.equal(b.success,true);
  assert.equal(f.writes(),1);
  const status = await f.api(buyer,'receipt',params);
  assert.equal(status.data.status,'succeeded');
  assert.equal(status.data.payableAmount,1125);
  assert.equal(status.data.points,125);
  assert.equal(f.balance(),875);
  assert.equal((await f.api(stranger,'receipt',params)).code,'receipt_not_found');
  assert.equal((await f.api(buyer,'redeem',{...params,amount:2000})).code,'request_conflict');
  assert.equal((await f.api(otherOwner,'merchantList')).data.items.length,0);
  assert.equal((await f.api(owner,'merchantList')).data.items.length,1);
  assert.equal((await f.save({enabled:false,version})).success,true);
  assert.equal((await f.api(buyer,'receipt',params)).data.status,'succeeded');
});

test('gifts need current owner approval and are limited by canonical wallet per day',async t => {
  const f = fixture(t), {code} = (await f.save()).data;
  const data = () => ({code,requestId:crypto.randomUUID(),location:location(),giftPoints:9999});
  const input = data();
  const claim = await f.api(buyer,'claimGift',input);
  assert.equal(claim.data.points,15);
  assert.equal(claim.data.status,'pending');
  assert.equal(f.writes(),0);
  assert.equal((await f.api(buyer,'claimGift',data())).data.requestId,input.requestId);
  assert.equal((await f.api(alias,'claimGift',data())).code,'gift_already_claimed');
  assert.equal((await f.api(otherOwner,'approveGift',input)).code,'receipt_not_found');
  assert.equal((await f.api(buyer,'approveGift',input)).code,'store_required');
  await Promise.all([f.api(owner,'approveGift',input),f.api(owner,'approveGift',input)]);
  assert.equal((await f.api(buyer,'receipt',input)).data.status,'succeeded');
  assert.equal(f.writes(),1);
  assert.equal(f.balance(),1015);
});

test('existing cash register operations share the same wallet lock as venue checkout',async t => {
  const f = fixture(t), {code,version} = (await f.save()).data;
  let ready, release;
  const started = new Promise(resolve => { ready = resolve; });
  const finish = new Promise(resolve => { release = resolve; });
  const prior = runCashierRequest({
    authenticatedUserId:otherOwner,customerUserId:buyer,requestId:crypto.randomUUID(),
    mode:'redeem',amount:500,deductPoints:50
  },f.env,f.service.resolveCustomer,async (payload,beforeWrite) => {
    await beforeWrite(payload.customerUserId);
    ready();
    await finish;
    return {success:true};
  });
  await started;
  const blocked = await f.api(buyer,'redeem',{
    code,version,amount:1250,requestId:crypto.randomUUID(),location:location()
  });
  release();
  await prior;
  assert.equal(blocked.data.status,'failed');
  assert.equal(f.writes(),0);
});

test('uncertain checkout recovers a verified original receipt without another write',async t => {
  const f = fixture(t), {code,version} = (await f.save()).data;
  const execute = f.service.execute;
  let externalReceiptId;
  f.service.execute = async x => {
    const result = await execute(x);
    assert.equal(result.success,true);
    externalReceiptId = x.payload.transactionId;
    throw Error('connection closed after submission');
  };
  const input = {code,version,amount:1250,requestId:crypto.randomUUID(),location:location()};
  assert.equal((await f.api(buyer,'redeem',input)).data.status,'unknown');
  assert.equal((await f.api(buyer,'receipt',input)).data.status,'unknown');
  f.service.lookup = async x => x.cashierId===externalReceiptId && x.points===125 && x.customerUserId===buyer && x.ownerId===owner;
  assert.equal((await f.api(otherOwner,'merchantReceipt',input)).code,'receipt_not_found');
  assert.equal((await f.api(owner,'merchantReceipt',input)).data.status,'succeeded');
  assert.equal((await f.api(buyer,'receipt',input)).data.status,'succeeded');
  assert.equal(f.writes(),1);
});

test('point mutation stops when merchant settings or role changes before the write boundary',async t => {
  const f = fixture(t), {code,version} = (await f.save()).data;
  const execute = f.service.execute;
  f.service.execute = async args => {
    f.sql.prepare("UPDATE users SET role='user' WHERE line_id=?").run(owner);
    return execute(args);
  };
  assert.equal((await f.api(buyer,'redeem',{
    code,version,amount:1250,requestId:crypto.randomUUID(),location:location()
  })).code,'stale_quote');
  assert.equal(f.writes(),0);
});
