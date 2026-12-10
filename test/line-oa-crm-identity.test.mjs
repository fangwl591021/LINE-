import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { enrichLineOaCrmIdentity } from '../worker/line-oa-crm-identity.mjs';

const A = 'U' + 'a'.repeat(32);
const B = 'U' + 'b'.repeat(32);
const C = 'U' + 'c'.repeat(32);

function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec('CREATE TABLE users(line_id TEXT, point_line_id TEXT, identity_source TEXT)');
  sql.exec('CREATE TABLE card_contacts(line_id TEXT, source_type TEXT)');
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

test('三種人：有正式名片、有 users 但只有佔位卡、完全沒有 users 紀錄', async (t) => {
  const f = fixture(t);
  f.sql.prepare('INSERT INTO users VALUES(?,?,?)').run(A, 'PT-A', 'line_oa_chat_index');
  f.sql.prepare('INSERT INTO users VALUES(?,?,?)').run(B, 'PT-B', 'line_oa_follow');
  f.sql.prepare('INSERT INTO card_contacts VALUES(?,?)').run(A, 'self_profile');
  f.sql.prepare('INSERT INTO card_contacts VALUES(?,?)').run(B, 'referral_placeholder');
  const identity = await enrichLineOaCrmIdentity(f.queryAll, rows(A, B, C));
  assert.deepEqual(identity.get(A), { pointLineId: 'PT-A', identitySource: 'line_oa_chat_index', hasFormalCard: true });
  assert.deepEqual(identity.get(B), { pointLineId: 'PT-B', identitySource: 'line_oa_follow', hasFormalCard: false });
  assert.deepEqual(identity.get(C), { pointLineId: '', identitySource: '', hasFormalCard: false });
  assert(f.queries.every((query) => query.startsWith('SELECT')));
});

test('超過 50 個 userId 時分批查詢仍正確', async (t) => {
  const f = fixture(t);
  const ids = Array.from({ length: 60 }, (_, i) => `U${String(i).padStart(32, '0')}`);
  for (const [index, id] of ids.entries()) {
    f.sql.prepare('INSERT INTO users VALUES(?,?,?)').run(id, `PT-${index}`, 'line_oa_chat_index');
    if (index % 2 === 0) f.sql.prepare('INSERT INTO card_contacts VALUES(?,?)').run(id, 'video_profile');
  }
  const identity = await enrichLineOaCrmIdentity(f.queryAll, rows(...ids));
  assert.equal(identity.size, 60);
  for (const [index, id] of ids.entries()) {
    assert.equal(identity.get(id).pointLineId, `PT-${index}`);
    assert.equal(identity.get(id).hasFormalCard, index % 2 === 0);
  }
  assert(f.queries.filter((query) => query.includes('FROM users')).length >= 2);
});

test('card_contacts 多筆不同 source_type 時只要有一筆非佔位卡即為 true', async (t) => {
  const f = fixture(t);
  f.sql.prepare('INSERT INTO users VALUES(?,?,?)').run(A, 'PT-A', 'line_oa_chat_index');
  f.sql.prepare('INSERT INTO card_contacts VALUES(?,?)').run(A, 'referral_placeholder');
  f.sql.prepare('INSERT INTO card_contacts VALUES(?,?)').run(A, 'private_import');
  const identity = await enrichLineOaCrmIdentity(f.queryAll, rows(A));
  assert.equal(identity.get(A).hasFormalCard, true);
});

test('空 rows 不查資料庫；查詢拋錯時由呼叫端降級，helper 本身不吞錯', async (t) => {
  const f = fixture(t);
  const empty = await enrichLineOaCrmIdentity(f.queryAll, []);
  assert.equal(empty.size, 0);
  assert.equal(f.queries.length, 0);
  await assert.rejects(
    enrichLineOaCrmIdentity(async () => { throw new Error('db down'); }, rows(A)),
    /db down/,
  );
});

test('workerbackup.js 的 crm() 有接上彙整且失敗時降級為預設值', () => {
  const legacy = readFileSync(new URL('../workerbackup.js', import.meta.url), 'utf8');
  assert.match(legacy, /import \{ enrichLineOaCrmIdentity \} from '\.\/worker\/line-oa-crm-identity\.mjs';/);
  const crm = legacy.slice(legacy.indexOf('  async crm(payload, env) {'), legacy.indexOf('  async monitorPage() {'));
  assert.match(crm, /await enrichLineOaCrmIdentity\(/);
  assert.match(crm, /line-oa crm identity enrichment failed/);
  assert.match(crm, /pointLineId: item\.pointLineId, identitySource: item\.identitySource, hasFormalCard: item\.hasFormalCard/);
  assert.match(crm, /\{ pointLineId: '', identitySource: '', hasFormalCard: false \}/);
});
