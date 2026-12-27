import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const worker = readFileSync(new URL('../workerbackup.js', import.meta.url), 'utf8');
const ui = readFileSync(new URL('../js/modules/mycard.js', import.meta.url), 'utf8');
const legacy = JSON.stringify({ cardType:'video', layoutStyle:'landscape', videoUrl:'https://example.test/old.mp4' });

function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec("CREATE TABLE card_contacts(row_id TEXT PRIMARY KEY, source_type TEXT, line_id TEXT, profile_user_id TEXT, owner_user_id TEXT, creator_id TEXT, claimed_by_uid TEXT, custom_config TEXT, updated_at TEXT, created_at TEXT, archived_at TEXT, merged_into_row_id TEXT)");
  const add = sql.prepare("INSERT INTO card_contacts VALUES(?,?,?,?,?,'me','',?,?,NULL,?,?)");
  add.run('CARD_STD_image','self_profile','me','me','me','{}','1','','');
  add.run('CARD_old','video_profile','me','me','me',legacy,'2','','');
  add.run('CARD_copy','video_profile','me','me','me',legacy,'3','','CARD_old');
  add.run('CARD_archived','video_profile','me','me','me',legacy,'4','2026-01-01','');
  add.run('CARD_other','video_profile','other','other','other',legacy,'5','','');
  const env = { ACTMASTER_DB: { prepare(query) {
    const stmt = sql.prepare(query);
    return { bind: (...args) => ({ all: () => ({ results: stmt.all(...args) }), first: () => stmt.get(...args) }) };
  } } };
  const ctx = vm.createContext({ crypto, TextEncoder, URL, URLSearchParams, CARD_VIDEO_PREVIEW_URL:'https://example.test/preview.png' });
  for (const name of ['D1ReadModule','LineOAChatModule','LineOAMyVideoKeywordModule','CardVersionResolverModule']) {
    vm.runInContext(worker.match(new RegExp('^const ' + name + ' = \\{[\\s\\S]*?^\\};', 'm'))[0], ctx);
  }
  const [db, chat, video, resolver] = vm.runInContext('[D1ReadModule, LineOAChatModule, LineOAMyVideoKeywordModule, CardVersionResolverModule]', ctx);
  db.cardAccessSchemaReady = true;
  db.identityIdsForUser = async (_, id) => [id];
  const open = version => resolver.resolve({ authenticatedUserId:'me', version }, env, { createIfMissing:true, allowVideoCreate:true });
  return { sql, chat, video, open, env };
}

test('old video opens in the editor and LINE without rewriting a card or choosing merged copies', async t => {
  const { sql, chat, video, open, env } = fixture(t);
  const before = sql.prepare('SELECT * FROM card_contacts').all();
  for (const version of ['video','standard','video']) {
    const result = await open(version);
    assert.equal(result.data.rowId, version === 'video' ? 'CARD_old' : 'CARD_STD_image');
    if (version !== 'video') continue;
    const card = result.data.card;
    const detect = vm.runInNewContext('(' + ui.match(/function cardVersionFromCard\(card\) \{[\s\S]*?\n  \}/)[0] + ')', {
      getCardRowId: c => c.rowId, parseCardConfig: c => JSON.parse(c.customConfig),
      getCardSourceType: c => c.sourceType, normalizeCardVersion: v => v === 'landscape' ? 'standard' : v
    });
    assert.equal(detect(card), 'video');
    assert.equal(detect({ ...card, sourceType:'self_profile' }), 'standard');
    assert.equal(chat.myCardVersionLabel(card), '影音');
    assert.equal(chat.myCardVersionFromRowId(card, JSON.parse(legacy)), 'video');
  }
  assert.deepEqual(Array.from(await chat.findMyVideoCards(env, 'me'), r => r.row_id), ['CARD_old']);
  assert.equal((await video.findDedicatedVideoCard(env, 'me')).row_id, 'CARD_old');
  assert.deepEqual(sql.prepare('SELECT * FROM card_contacts').all(), before);
});

test('archived and merged profiles alone cannot block first creation or trigger duplicate drafts', async t => {
  const { sql, open } = fixture(t);
  sql.exec("UPDATE card_contacts SET archived_at='2026-01-01' WHERE row_id='CARD_old'");
  for (const field of 'visibility pool_eligible ai_review_status network_id name image_url english_name company_name title department tax_id mobile office_phone extension fax email website socials address services notes tags'.split(' ')) {
    sql.exec('ALTER TABLE card_contacts ADD COLUMN ' + field + ' TEXT');
  }
  const first = await open('video');
  assert.match(first.data.rowId, /^CARD_VIDEO_/);
  assert.equal((await open('video')).data.rowId, first.data.rowId);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM card_contacts WHERE row_id GLOB 'CARD_VIDEO_*'").get().n, 1);
});
