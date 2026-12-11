import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { enrichLineOaCrmIdentity, enrichLineOaCrmCommerce, emptyCommerceSummary } from '../worker/line-oa-crm-identity.mjs';

const A = 'U' + 'a'.repeat(32);
const B = 'U' + 'b'.repeat(32);
const C = 'U' + 'c'.repeat(32);

function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec('CREATE TABLE users(line_id TEXT, point_line_id TEXT, identity_source TEXT)');
  sql.exec('CREATE TABLE card_contacts(row_id TEXT, line_id TEXT, name TEXT, mobile TEXT, company_name TEXT, source_type TEXT, created_at TEXT, updated_at TEXT)');
  sql.exec('CREATE TABLE store_commerce_orders(buyer_uid TEXT, total_cents INTEGER, payment_status TEXT, created_at TEXT)');
  sql.exec('CREATE TABLE orders(buyer_id TEXT, net_amount INTEGER, created_at TEXT)');
  const queries = [];
  const db = {
    prepare(query) {
      queries.push(query);
      assert.match(query.trim(), /^(SELECT|WITH)\b/);
      return {
        bind(...args) {
          return {
            async all() {
              return { results: sql.prepare(query).all(...args) };
            },
          };
        },
      };
    },
  };
  const queryAll = async (query, params) => {
    const result = await db.prepare(query).bind(...params).all();
    return result.results;
  };
  return { sql, db, queries, queryAll };
}

const rows = (...ids) => ids.map((user_id) => ({ user_id }));

const addCard = (f, rowId, lineId, name, sourceType, updatedAt) =>
  f.sql.prepare('INSERT INTO card_contacts VALUES(?,?,?,?,?,?,?,?)').run(rowId, lineId, name, '0912000001', '測試商行', sourceType, '2026-01-01', updatedAt);

test('正式名片取最新一張，佔位卡不算；沒有正式名片時為 null', async (t) => {
  const f = fixture(t);
  addCard(f, 'CARD_A_OLD', A, '舊名', 'self_profile', '2026-01-01');
  addCard(f, 'CARD_A_NEW', A, '新名', 'self_profile', '2026-02-01');
  addCard(f, 'REF_A', A, '', 'referral_placeholder', '2026-03-01');
  addCard(f, 'REF_B', B, '', 'referral_placeholder', '2026-01-01');
  const identity = await enrichLineOaCrmIdentity(f.queryAll, rows(A, B, C));
  assert.equal(identity.get(A).hasFormalCard, true);
  assert.deepEqual(identity.get(A).formalCard, { rowId: 'CARD_A_NEW', name: '新名', mobile: '0912000001', companyName: '測試商行', sourceType: 'self_profile', updatedAt: '2026-02-01' });
  assert.equal(identity.get(B).hasFormalCard, false);
  assert.equal(identity.get(B).formalCard, null);
  assert.equal(identity.get(C).formalCard, null);
  assert(f.queries.every((query) => query.startsWith('SELECT')));
});

test('商城與舊訂單彙整：筆數、金額、已付款筆數、最近一筆', async (t) => {
  const f = fixture(t);
  f.sql.prepare('INSERT INTO store_commerce_orders VALUES(?,?,?,?)').run(A, 10000, 'paid', '2026-03-01');
  f.sql.prepare('INSERT INTO store_commerce_orders VALUES(?,?,?,?)').run(A, 5000, 'pending', '2026-03-02');
  f.sql.prepare('INSERT INTO store_commerce_orders VALUES(?,?,?,?)').run(B, 7000, 'paid', '2026-03-05');
  f.sql.prepare('INSERT INTO orders VALUES(?,?,?)').run(A, 2000, '2026-02-15');
  f.sql.prepare('INSERT INTO orders VALUES(?,?,?)').run(A, 3000, '2026-02-20');
  const commerce = await enrichLineOaCrmCommerce(f.queryAll, rows(A, B, C));
  assert.deepEqual(commerce.get(A), {
    storeOrderCount: 2, storeTotalCents: 15000, storePaidCount: 1, storeLastOrderAt: '2026-03-02',
    legacyOrderCount: 2, legacyNetAmount: 5000, legacyLastOrderAt: '2026-02-20',
  });
  assert.deepEqual(commerce.get(B), {
    storeOrderCount: 1, storeTotalCents: 7000, storePaidCount: 1, storeLastOrderAt: '2026-03-05',
    legacyOrderCount: 0, legacyNetAmount: 0, legacyLastOrderAt: '',
  });
  assert.deepEqual(commerce.get(C), emptyCommerceSummary());
  assert(f.queries.every((query) => query.startsWith('SELECT')));
});

test('商城彙整超過 50 人時分批查詢仍正確', async (t) => {
  const f = fixture(t);
  const ids = Array.from({ length: 60 }, (_, i) => `U${String(i).padStart(32, '0')}`);
  for (const [index, id] of ids.entries()) {
    f.sql.prepare('INSERT INTO store_commerce_orders VALUES(?,?,?,?)').run(id, 100 * (index + 1), index % 2 === 0 ? 'paid' : 'pending', '2026-03-01');
  }
  const commerce = await enrichLineOaCrmCommerce(f.queryAll, rows(...ids));
  assert.equal(commerce.size, 60);
  assert.equal(commerce.get(ids[0]).storeOrderCount, 1);
  assert.equal(commerce.get(ids[0]).storeTotalCents, 100);
  assert.equal(commerce.get(ids[59]).storeTotalCents, 6000);
  assert(f.queries.filter((query) => query.includes('FROM store_commerce_orders')).length >= 2);
});

test('商城彙整空 rows 不查資料庫；查詢拋錯時由呼叫端降級，helper 本身不吞錯', async (t) => {
  const f = fixture(t);
  const empty = await enrichLineOaCrmCommerce(f.queryAll, []);
  assert.equal(empty.size, 0);
  assert.equal(f.queries.length, 0);
  await assert.rejects(
    enrichLineOaCrmCommerce(async () => { throw new Error('db down'); }, rows(A)),
    /db down/,
  );
});

test('handleWebhook：對帳認領的事件在 events 被換掉前先算出並存檔，且「我的名片」仍由自己存檔', () => {
  const legacy = readFileSync(new URL('../workerbackup.js', import.meta.url), 'utf8');
  const webhook = legacy.slice(
    legacy.indexOf('  async handleWebhook(request, env, ctx) {'),
    legacy.indexOf('  async isAiPaused(env, threadId) {'),
  );
  // 被認領的事件用物件身分比對算出，且必須在 events = afterReconciliation 之前。
  assert.match(webhook, /const reconClaimedEvents = events\.filter\(\(event\) => !afterReconciliation\.includes\(event\)\);/);
  assert.ok(
    webhook.indexOf('const reconClaimedEvents') < webhook.indexOf('events = afterReconciliation'),
    'recon claimed events must be computed before events is replaced',
  );
  assert.match(webhook, /const reconSaveJob = Promise\.all\(reconClaimedEvents\.map\(\(event\) => this\.saveEvent\(env, event\)/);
  assert.match(webhook, /ctx\.waitUntil\(reconSaveJob\)/);
  // 原本的認領流程不變：對帳事件仍不往下傳。
  assert.match(webhook, /if \(afterReconciliation\.length !== events\.length\) \{\s+events = afterReconciliation;/);
  // 「我的名片」認領的事件仍由 consumeMyCardEvents 自己存檔，不由上面這段重複處理。
  const myCard = legacy.slice(
    legacy.indexOf('  async consumeMyCardEvents(events, env, ctx) {'),
    legacy.indexOf('  async replySimpleMyCard(events, env) {'),
  );
  assert.match(myCard, /await this\.saveEvent\(env, event\);/);
});

test('workerbackup.js 的 crm() 有接上正式名片與商城彙整且失敗時降級為預設值', () => {
  const legacy = readFileSync(new URL('../workerbackup.js', import.meta.url), 'utf8');
  assert.match(legacy, /import \{ enrichLineOaCrmIdentity, enrichLineOaCrmCommerce, emptyCommerceSummary \} from '\.\/worker\/line-oa-crm-identity\.mjs';/);
  const crm = legacy.slice(legacy.indexOf('  async crm(payload, env) {'), legacy.indexOf('  async monitorPage() {'));
  assert.match(crm, /await enrichLineOaCrmCommerce\(/);
  assert.match(crm, /line-oa crm commerce enrichment failed/);
  assert.match(crm, /formalCard: item\.formalCard \|\| null, commerce: orderSummary/);
});
