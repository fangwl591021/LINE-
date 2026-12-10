import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { findOwnedCollectionImageCard, readCollectionCardImage } from '../worker/collection-card-image.mjs';
import worker from '../worker-entry.mjs';

const publicBase = 'https://assets.example.test';
const nativeBase = 'https://pub-1e42b8765b1e4675bfb7be60f0e785ca.r2.dev';
const frontKey = 'card_1796863560000_front1.webp';
const backKey = 'card_1796863560000_back12.png';
const bytes = new Uint8Array([82, 73, 70, 70, 0, 255]);

function imageObject(contentType = 'image/webp', size = bytes.length) {
  return {
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      }
    }),
    size,
    httpMetadata: { contentType },
    writeHttpMetadata(headers) { headers.set('content-type', contentType); }
  };
}

test('the image route requires fresh LINE authentication and reads only the authorized row', async t => {
  const route = 'https://worker.example.test/v1/collection-card-image?rowId=private&side=front';
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.line.me/v2/profile');
    return Response.json({ userId: options.headers.Authorization === 'Bearer owner-token' ? 'owner' : 'visitor' });
  });
  const env = {
    ACTMASTER_KV: { get: () => { throw new Error('private image read must verify the token directly'); } },
    ACTMASTER_DB: {
      prepare: () => ({ bind: (row, actor) => ({ first: () => {
        requests.push([row, actor]);
        return actor === 'owner' ? { image_url: publicBase + '/' + frontKey } : null;
      } }) })
    },
    IMG_BUCKET: { get: key => { assert.equal(key, frontKey); return imageObject(); } },
    R2_PUBLIC_URL: publicBase
  };
  const preflight = await worker.fetch(new Request(route, { method: 'OPTIONS' }), env);
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /Authorization/i);
  assert.equal((await worker.fetch(new Request(route), env)).status, 403);
  const request = token => new Request(route, { headers: { Authorization: 'Bearer ' + token } });
  assert.equal((await worker.fetch(request('visitor-token'), env)).status, 404);
  const response = await worker.fetch(request('owner-token'), env);
  assert.equal(response.status, 200);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
  assert.deepEqual(requests, [['private', 'visitor'], ['private', 'owner']]);
});

function bucketContaining(objects = {}) {
  const reads = [];
  return {
    reads,
    env: {
      IMG_BUCKET: {
        async get(key) {
          reads.push(key);
          return objects[key] ?? null;
        }
      }
    }
  };
}

test('streams the selected collection front with its MIME type and no-store', async () => {
  const { env, reads } = bucketContaining({ [frontKey]: imageObject() });
  const card = {
    image_url: publicBase + '/' + backKey,
    custom_config: JSON.stringify({ collectionImages: { front: publicBase + '/' + frontKey } })
  };
  const response = await readCollectionCardImage(env, card, 'front', publicBase);
  assert.ok(response instanceof Response);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/webp');
  assert.match(response.headers.get('cache-control') ?? '', /\bno-store\b/);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
  assert.deepEqual(reads, [frontKey]);
});

test('reads the legacy R2 front and the specifically saved back independently', async () => {
  const { env, reads } = bucketContaining({
    [frontKey]: imageObject(),
    [backKey]: imageObject('image/png')
  });
  const image_url = nativeBase + '/' + frontKey;
  assert.equal((await readCollectionCardImage(env, { image_url }, 'front', publicBase))?.status, 200);
  const card = {
    image_url,
    custom_config: JSON.stringify({ collectionImages: { back: nativeBase + '/' + backKey } })
  };
  assert.equal((await readCollectionCardImage(env, card, 'back', publicBase))?.headers.get('content-type'), 'image/png');
  assert.equal(await readCollectionCardImage(env, { image_url }, 'back', publicBase), null);
  assert.deepEqual(reads, [frontKey, backKey]);
});

test('ignores external origins, nested archives and unsupported image keys without fetching', async t => {
  const request = t.mock.method(globalThis, 'fetch', () => { throw new Error('external fetch attempted'); });
  const { env, reads } = bucketContaining();
  for (const url of [
    'https://outside.example.test/' + frontKey,
    publicBase + '.outside.example.test/' + frontKey,
    publicBase + '/card-images/member/old-job/original-front.webp',
    publicBase + '/card-media/' + frontKey,
    publicBase + '/card_1796863560000_front1.svg'
  ]) {
    assert.equal(await readCollectionCardImage(env, { image_url: url }, 'front', publicBase), null, url);
  }
  assert.equal(request.mock.callCount(), 0);
  assert.deepEqual(reads, []);
});

test('returns no image when the object is missing, oversized or has an unsupported MIME type', async () => {
  const card = { image_url: publicBase + '/' + frontKey };
  for (const value of [null, imageObject('image/webp', 15 * 1024 * 1024 + 1), imageObject('text/html')]) {
    const { env, reads } = bucketContaining({ [frontKey]: value });
    assert.equal(await readCollectionCardImage(env, card, 'front', publicBase), null);
    assert.deepEqual(reads, [frontKey]);
  }
});

test('only the current owner of an active, unclaimed collection can look up its images', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE card_contacts (
        row_id TEXT PRIMARY KEY,
        source_type TEXT DEFAULT 'private_import',
        owner_user_id TEXT DEFAULT 'owner',
        creator_id TEXT DEFAULT 'scanner',
        merged_into_row_id TEXT DEFAULT '',
        archived_at TEXT DEFAULT '',
        line_id TEXT DEFAULT '',
        profile_user_id TEXT DEFAULT '',
        claimed_by_uid TEXT DEFAULT '',
        image_url TEXT DEFAULT 'record-image',
        custom_config TEXT DEFAULT '{}'
      );
      INSERT INTO card_contacts (row_id) VALUES ('private');
      INSERT INTO card_contacts (row_id, source_type, owner_user_id) VALUES ('legacy', '', '');
      INSERT INTO card_contacts (row_id, owner_user_id) VALUES ('belongs-to-someone-else', 'other');
      INSERT INTO card_contacts (row_id, claimed_by_uid) VALUES ('claimed', 'member');
      INSERT INTO card_contacts (row_id, line_id) VALUES ('member-bound', 'member');
      INSERT INTO card_contacts (row_id, profile_user_id) VALUES ('profile-bound', 'member');
      INSERT INTO card_contacts (row_id, source_type) VALUES ('self-profile', 'self_profile');
      INSERT INTO card_contacts (row_id, source_type) VALUES ('placeholder', 'referral_placeholder');
      INSERT INTO card_contacts (row_id, merged_into_row_id) VALUES ('merged', 'private');
      INSERT INTO card_contacts (row_id, archived_at) VALUES ('archived', '2026-12-10');
    `);
    const d1 = {
      prepare(sql) {
        const statement = db.prepare(sql);
        return {
          bind(...params) {
            return { first: async () => statement.get(...params) ?? null };
          }
        };
      }
    };
    assert.equal((await findOwnedCollectionImageCard(d1, 'private', 'owner'))?.image_url, 'record-image');
    assert.equal((await findOwnedCollectionImageCard(d1, 'legacy', 'scanner'))?.image_url, 'record-image');
    assert.equal(await findOwnedCollectionImageCard(d1, 'private', 'scanner'), null);
    assert.equal(await findOwnedCollectionImageCard(d1, 'legacy', 'other'), null);
    for (const rowId of [
      'belongs-to-someone-else', 'claimed', 'member-bound', 'profile-bound', 'self-profile',
      'placeholder', 'merged', 'archived', 'missing'
    ]) {
      assert.equal(await findOwnedCollectionImageCard(d1, rowId, 'owner'), null, rowId);
    }
  } finally {
    db.close();
  }
});
