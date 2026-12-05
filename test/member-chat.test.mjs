import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { handleMemberChat, processMemberChatNotifications, processMemberDirectoryMatches } from '../worker/member-chat.mjs';
import { CHAT_INDUSTRIES, CHAT_INDUSTRY_FILTER } from '../worker/member-chat-industry.mjs';
import { chatExtraSchema, seedChatCoupon, seedChatScore } from './member-chat-extra-fixture.mjs';
import { ExchangeZoneModule } from '../worker/exchange-zone.mjs';
const A = 'U' + 'a'.repeat(32), B = 'U' + 'b'.repeat(32), C = 'U' + 'c'.repeat(32), OLD = 'U' + 'd'.repeat(32);
const BASE = 'https://chat.test/v1/member-chat';

test('market searches only the public self-profile, and opening a shop is an optional filter', async t => {
  const f=fixture(t);
  f.sql.exec(`CREATE TABLE store_shop_stores(id TEXT,owner_uid TEXT,status TEXT,updated_at TEXT);
    UPDATE card_contacts SET name='雅芬',company_name='青山攝影',title='攝影師',custom_config='{"desc":"品牌圖像設計"}' WHERE row_id='card-b';
    UPDATE card_contacts SET name='旅宿店長' WHERE row_id='card-c';`);
  f.sql.prepare(`INSERT INTO card_contacts(row_id,line_id,profile_user_id,source_type,visibility,name,company_name,title,updated_at)
    VALUES('private-b',?,?,'self_profile','private','雅芬的私密版本','不可搜尋公司','私有職稱','2099-01-01'),
    ('collected-b',?,?,'contact','public','收藏版本名稱','收藏來源','收藏備忘','2099-01-02')`).run(B,B,B,B);
  f.sql.prepare("INSERT INTO store_shop_stores VALUES('10000000-0000-4000-8000-000000000001',?,'active','2026-12-03'),('10000000-0000-4000-8000-000000000002',?,'draft','2026-12-03')").run(C,B);
  for (const q of ['不可搜尋公司','收藏版本名稱','私有職稱']) assert.deepEqual((await f.api('/market?q='+encodeURIComponent(q))).items,[]);
  for (const q of ['青山','攝影','圖像']) {
    const result=await f.api('/market?q='+encodeURIComponent(q));
    assert.equal(result.status,200);
    assert.deepEqual(result.items.map(x=>[x.handle,x.name,x.shopId]),[['card-b','雅芬','']]);
  }
  assert.deepEqual((await f.api('/market?shops=1')).items.map(x=>x.name),['旅宿店長']);
  assert.equal((await f.api('/market/card?handle=private-b')).status,404);
  assert.equal((await f.api('/market/card?handle=collected-b')).status,404);
  assert.equal((await f.api('/market/card?handle=card-b')).card.name,'雅芬');
  f.sql.exec("UPDATE card_contacts SET visibility='private' WHERE row_id='card-b'");
  assert.deepEqual((await f.api('/market?q='+encodeURIComponent('青山'))).items,[]);
  assert.equal((await f.api('/market/card?handle=card-b')).status,404);
  assert.equal(f.writes.length,0);
});

test('market card uses one valid voice number from the public card without merging OCR values', async t => {
  const f = fixture(t);
  const setContacts = f.sql.prepare("UPDATE card_contacts SET mobile=?, office_phone=?, fax=?, custom_config=? WHERE row_id='card-b'");
  const phones = async () => {
    const result = await f.api('/market/card?handle=card-b');
    assert.equal(result.status,200);
    assert.equal(Object.hasOwn(result.card,'mobile'),false);
    return result.card.buttons.filter(button=>button.url.startsWith('tel:')).map(button=>[button.label,button.url]);
  };
  setContacts.run('0912-340001 / 0922-450002','02-23456789','','{}');
  assert.deepEqual(await phones(),[['行動電話','tel:0912340001']]);
  assert.equal(f.sql.prepare("SELECT mobile FROM card_contacts WHERE row_id='card-b'").get().mobile,'0912-340001 / 0922-450002');
  setContacts.run('02-23456789','02-23456789 / +886 912 340 001','','{}');
  assert.deepEqual(await phones(),[['行動電話','tel:+886912340001']]);
  setContacts.run('09123400010922450002','02-23456789 / FAX 02-23456788','','{}');
  assert.deepEqual(await phones(),[['公司電話','tel:0223456789']]);
  setContacts.run('FAX 02-23456788','FAX 02-23456788','','{}');
  assert.deepEqual(await phones(),[]);
  setContacts.run('02-23456788 / 02-23456789','02-23456788','02-23456788',JSON.stringify({buttons:[{label:'聯絡電話',url:'tel:0223456788'}]}));
  assert.deepEqual(await phones(),[['公司電話','tel:0223456789']]);
  setContacts.run('0912-340001 / 0922-450002','','',JSON.stringify({buttons:[{label:'本人選擇的電話',url:'tel:0922450002'}]}));
  assert.deepEqual(await phones(),[['本人選擇的電話','tel:0922450002']]);
  assert.equal(f.writes.length,0);
});

test('market recommendations rank verified current public scores and exclude other sources', async t => {
  const f = fixture(t);
  const seed = f.sql.prepare(`INSERT INTO ai_match_pair_cache(requester_user_id,pool_scope,intent_hash,candidate_card_row_id,candidate_version,score,reason,result_source)
    VALUES(?,?,'member-directory-v1',?,?,?,'公開職稱有具體合作機會',?)`);
  seed.run(A,'public','member:b','card-b',92,'ai');
  seed.run(A,'public','member:c','card-c',96,'ai');
  seed.run(A,'own','member:c','card-c',100,'ai');
  seed.run(B,'public','member:b','card-b',100,'ai');
  f.sql.exec(`INSERT INTO ai_match_pair_cache(requester_user_id,pool_scope,intent_hash,candidate_card_row_id,candidate_version,score,reason,result_source)
    VALUES('${A}','public','public-ai-fixture','card-b','opaque-snapshot-hash',97,'依公開服務的原配對理由','ai'),
          ('${A}','own','private-ai-fixture','card-c','opaque-snapshot-hash',100,'本人的收藏歷史評分','ai')`);
  const read = () => f.api('/market/recommendations');
  const result = await read();
  assert.equal(result.status,200,JSON.stringify(result));
  assert.deepEqual(result.items.map(({handle,score})=>[handle,score]),[['card-b',97],['card-c',96]]);
  assert.deepEqual(Object.keys(result.items[0]).sort(),['handle','reason','score']);
  f.sql.exec("UPDATE ai_match_pair_cache SET score=69 WHERE pool_scope='public' AND candidate_card_row_id='member:c'");
  assert.deepEqual((await read()).items.map(x=>x.handle),['card-b']);
  f.sql.exec("UPDATE card_contacts SET updated_at='2099-01-01' WHERE row_id='card-b'");
  assert.deepEqual((await read()).items,[]);
  f.sql.exec("UPDATE ai_match_pair_cache SET result_source='rules',score=100 WHERE pool_scope='public' AND candidate_card_row_id='member:c'");
  assert.deepEqual((await read()).items,[]);
  f.sql.exec(`UPDATE ai_match_pair_cache SET result_source='ai' WHERE pool_scope='public' AND candidate_card_row_id='member:c';
    UPDATE card_contacts SET visibility='private' WHERE row_id='card-c';`);
  assert.deepEqual((await read()).items,[]);
  f.sql.exec(`UPDATE card_contacts SET visibility='public' WHERE row_id='card-c';
    INSERT INTO member_chat_blocks VALUES('c','a',CURRENT_TIMESTAMP);`);
  assert.deepEqual((await read()).items,[]);
  assert.equal((await f.api('/market/recommendations',{token:''})).status,401);
  assert.equal(f.writes.length,0);
  assert.equal(f.pushes.length,0);
});

test('proactive recommendations skip only the viewer’s already activated direct referrals', async t => {
  const f = fixture(t);
  f.sql.prepare("UPDATE users SET role='店長',referrer_id=? WHERE row_id='b'").run(OLD);
  f.sql.prepare("UPDATE users SET role='store',referrer_id=? WHERE row_id='c'").run(B);
  f.sql.exec("UPDATE card_contacts SET title='數位行銷顧問',services='社群代操' WHERE row_id IN ('card-b','card-c')");
  const score = f.sql.prepare(`INSERT INTO ai_match_pair_cache(requester_user_id,pool_scope,intent_hash,candidate_card_row_id,candidate_version,score,reason,result_source)
    VALUES(?,'public','member-directory-v1',?,?,?,'職稱與服務有明確合作機會','ai')`);
  score.run(A,'member:b','card-b',100);
  score.run(A,'member:c','card-c',99);
  for (let index = 1; index <= 5; index++) {
    const uid = 'U' + String(index).repeat(32), id = `extra-${index}`;
    f.sql.prepare("INSERT INTO users(row_id,line_id,name,role,referrer_id) VALUES(?,?,?,'user',?)").run(id,uid,`測試會員${index}`,A);
    f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,visibility,name,updated_at) VALUES(?,?,'self_profile','public',?,'2026-10-01')").run(id,uid,`測試會員${index}`);
    score.run(A,`member:${id}`,id,98-index);
  }
  const ranked = await f.api('/market/recommendations');
  assert.equal(ranked.status,200,JSON.stringify(ranked));
  assert.deepEqual(ranked.items.map(row=>row.handle),['card-c','extra-1','extra-2','extra-3','extra-4']);
  assert.deepEqual((await f.api('/market/recommendations',{token:'old'})).items,ranked.items);
  assert.equal((await f.api('/market/card?handle=card-b&recommendation=1')).status,404);
  assert.equal((await f.api('/market/card?handle=card-c&recommendation=1')).status,200);
  assert.equal((await f.api('/market/card?handle=card-b')).status,200);
  const search = recommendation=>f.api('/market/partners',{data:{query:'尋找行銷合作夥伴',recommendation}});
  assert.deepEqual((await search(true)).items.map(row=>row.handle),['card-c']);
  assert.deepEqual((await search(false)).items.map(row=>row.handle),['card-b','card-c']);
  assert.equal((await f.api('/market/card?handle=card-b&recommendation=0')).status,400);
  f.sql.exec("UPDATE users SET role='redeem' WHERE row_id='b'");
  assert.equal((await f.api('/market/card?handle=card-b&recommendation=1')).status,200);
  assert.equal(f.writes.length,0);
});

test('proactive collection filters identified recruits while preserving private unlinked cards', async t => {
  const f = fixture(t);
  f.sql.prepare("UPDATE users SET role='store',referrer_id=? WHERE row_id='b'").run(A);
  f.sql.prepare("UPDATE users SET role='store',referrer_id=? WHERE row_id='c'").run(B);
  f.sql.prepare("UPDATE card_contacts SET scanner_user_id=? WHERE row_id='card-b'").run(OLD);
  const card = f.sql.prepare("INSERT INTO card_contacts(row_id,scanner_user_id,claimed_by_uid,source_type,visibility,name) VALUES(?,?,?,'contact','private','相同顯示名稱')");
  card.run('claimed-own',A,B);
  card.run('claimed-other-sponsor',A,C);
  card.run('unclaimed',A,'');
  card.run('other-collection',C,B);
  const path = '/market/collection-recommendation-exclusions';
  const handles = ['card-b','claimed-own','claimed-other-sponsor','unclaimed','other-collection'];
  const response = await f.api(path,{data:{handles}});
  assert.equal(response.status,200,JSON.stringify(response));
  assert.deepEqual(response.excluded.sort(),['card-b','claimed-own']);
  assert.equal((await f.api(path,{token:'',data:{handles}})).status,401);
  assert.equal((await f.api(path,{data:{handles,memberId:A}})).status,400);
  assert.equal(f.writes.length,0);
});

test('market partner search finds relevant public self-cards outside the AI pool', async t => {
  const f = fixture(t);
  f.sql.exec(`UPDATE card_contacts SET ai_review_status='pending',pool_eligible=0,title='數位行銷顧問',services='社群代操' WHERE row_id='card-b';
    UPDATE card_contacts SET title='商業攝影',services='活動攝影。希望找行銷夥伴' WHERE row_id='card-c';`);
  f.sql.prepare(`INSERT INTO card_contacts(row_id,line_id,profile_user_id,source_type,visibility,name,title,updated_at)
    VALUES('private-b',?,?,'self_profile','private','私人資料','網路行銷','2099-01-01'),
    ('collected-b',?,?,'contact','public','收藏名片','廣告代理','2099-01-02')`).run(B,B,B,B);
  const search = (query, options) => f.api('/market/partners', { data:{query}, ...options });
  const result = await search('找行銷夥伴');
  assert.equal(result.status,200,JSON.stringify(result));
  assert.deepEqual(result.items.map(({handle})=>handle),['card-b']);
  assert.deepEqual(Object.keys(result.items[0]).sort(),['handle','reason']);
  assert.match(result.items[0].reason,/行銷|社群代操/);
  assert.equal(result.limited,false);
  assert.deepEqual((await search('尋找美髮合作夥伴')).items,[]);
  assert.equal((await search('找行銷夥伴',{token:''})).status,401);
  assert.equal((await search('',{data:{query:'找行銷夥伴',uid:B}})).status,400);
  f.sql.exec("INSERT INTO member_chat_blocks VALUES('b','a',CURRENT_TIMESTAMP)");
  assert.deepEqual((await search('找行銷夥伴')).items,[]);
  assert.equal(f.writes.length,0);
  assert.equal(f.pushes.length,0);
});

test('a collaboration letter uses existing private chat, is idempotent, and rechecks visibility on insert', async t => {
  const f=fixture(t);
  const input={cardHandle:'card-b',body:'想跟你聊聊合作。',clientId:crypto.randomUUID()};
  const sent=await f.api('/market/letters',{data:input});
  assert.equal(sent.status,200);
  assert.equal((await f.api('/market/letters',{data:input})).duplicate,true);
  const seen=await f.api('/threads/'+sent.id+'/messages',{token:'b'});
  assert.equal(seen.items[0].body,input.body);
  f.beforeWrite(query => {
    if (query.includes('INSERT INTO member_chat_messages')) f.sql.exec("UPDATE card_contacts SET visibility='private' WHERE row_id='card-b'");
  });
  const blocked=await f.api('/market/letters',{data:{...input,clientId:crypto.randomUUID()}});
  assert.notEqual(blocked.status,200);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM member_chat_messages').get().n,1);
  assert.equal((await f.api('/market/letters',{data:{...input,clientId:crypto.randomUUID()}})).status,404);
});

test('unnamed members are absent from discovery, while genuine English/account fallbacks and corrected names remain usable', async t => {
  const f = fixture(t);
  const updateCard = f.sql.prepare("UPDATE card_contacts SET name=?,english_name=? WHERE row_id='card-b'");
  f.sql.exec("UPDATE users SET name='有效 LINE 暱稱' WHERE row_id='b'");
  const placeholders = ['未命名', ' 未命名 ', '未 命名', '\t未命名\r\n', '\u200b未命名\u200b', '未命名會員', '未命名用戶', '未命名用户', '未命名使用者', 'UNNAMED', 'Unknown'];
  for (const name of placeholders) {
    updateCard.run(name, 'Valid English Backup');
    const before = f.sql.prepare('SELECT total_changes() AS n').get().n;
    for (const suffix of ['', '?sort=latest', '?sort=match', '?sort=random', '?scope=public']) {
      const result = await f.api('/members' + suffix);
      assert.equal(result.status, 200, name + suffix);
      assert.ok(!result.items.some(row => row.handle === 'card-b'), name + suffix);
      assert.ok(result.items.some(row => row.handle === 'card-c'), 'other members remain visible');
    }
    assert.equal(f.sql.prepare('SELECT total_changes() AS n').get().n, before, 'discovery never repairs or rewrites a member');
  }
  updateCard.run('', 'Grace Chen');
  assert.equal((await f.api('/members?q=gracechen')).items[0].name, 'Grace Chen');
  assert.equal((await f.api('/members?scope=public')).items.find(row => row.handle === 'card-b').name, 'Grace Chen');
  updateCard.run('', '');
  assert.equal((await f.api('/members')).items.find(row => row.handle === 'card-b').name, '有效 LINE 暱稱');
  assert.ok(!(await f.api('/members?scope=public')).items.some(row => row.handle === 'card-b'), 'a public version cannot borrow an account/private name');
  for (const name of ['', ' \t\r\n\u200b', '未命名', 'unnamed']) {
    f.sql.prepare("UPDATE users SET name=? WHERE row_id='b'").run(name);
    assert.ok(!(await f.api('/members')).items.some(row => row.handle === 'card-b'), 'the final account fallback must also be a real display name');
  }
  updateCard.run('小陳', '');
  assert.equal((await f.api('/members')).items.find(row => row.handle === 'card-b').name, '小陳', 'genuine nicknames do not require a legal-name heuristic');
  assert.equal((await f.api('/members?scope=public')).items.find(row => row.handle === 'card-b').name, '小陳');
  assert.equal(f.writes.length, 0); assert.equal(f.pushes.length, 0);
});

test('the current unnamed card cannot revive an older named version or open a new conversation through old handles', async t => {
  const f = fixture(t);
  f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,visibility,ai_review_status,name,updated_at) VALUES('card-b-new',?,'self_profile','public','passed','未命名','2099-01-01')").run(B);
  for (const suffix of ['', '?sort=latest', '?sort=match', '?sort=random', '?scope=public']) {
    const result = await f.api('/members' + suffix);
    assert.equal(result.status, 200); assert.ok(!result.items.some(row => row.handle.startsWith('card-b')));
  }
  for (const handle of ['card-b', 'card-b-new']) {
    const result = await f.api('/threads', { data: { cardHandle: handle } });
    assert.equal(result.status, 403, handle); assert.equal(result.success, false);
  }
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM member_chat_threads').get().n, 0);
  assert.equal(f.writes.length, 0);
  f.sql.exec("UPDATE card_contacts SET name='補正後姓名' WHERE row_id='card-b-new'");
  assert.deepEqual((await f.api('/members')).items.filter(row => row.handle.startsWith('card-b')).map(row => row.handle), ['card-b-new']);
  assert.equal((await f.api('/threads', { data: { cardHandle: 'card-b-new' } })).success, true, 'correction restores ordinary new-contact behavior');
});

test('unnamed filtering happens before every discovery page and random selection', async t => {
  const f = fixture(t);
  f.sql.exec("UPDATE card_contacts SET name='未命名' WHERE row_id IN ('card-b','card-c')");
  for (let n = 0; n < 70; n++) {
    const bad = n < 35, id = (bad ? 'bad-' : 'good-') + String(n).padStart(2, '0'), lineId = 'U' + (1000 + n).toString(16).padStart(32, '0');
    f.sql.prepare('INSERT INTO users(row_id,line_id,name) VALUES(?,?,?)').run(id, lineId, '有效會員帳號');
    f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,visibility,ai_review_status,name,company_name,title,updated_at) VALUES(?,?,'self_profile','public','passed',?,'分頁科技公司','工程師',?)").run(id, lineId, bad ? '未命名' : '分頁會員' + n, bad ? '2099-01-01' : '2026-10-27');
  }
  const before = f.sql.prepare('SELECT total_changes() AS n').get().n;
  for (const sort of ['', 'latest', 'match']) {
    const query = sort ? '?sort=' + sort : '';
    const first = await f.api('/members' + query);
    assert.equal(first.status, 200); assert.equal(first.items.length, 30); assert.ok(first.next);
    const second = await f.api('/members' + (query ? query + '&' : '?') + 'after=' + encodeURIComponent(first.next));
    assert.equal(second.status, 200); assert.equal(second.items.length, 5); assert.equal(second.next, '');
    const all = [...first.items, ...second.items];
    assert.equal(new Set(all.map(row => row.handle)).size, 35);
    assert.ok(all.every(row => row.handle.startsWith('good-')), sort);
  }
  const firstPublic = await f.api('/members?scope=public');
  const secondPublic = await f.api('/members?scope=public&after=' + encodeURIComponent(firstPublic.next));
  assert.equal(firstPublic.items.length, 30); assert.equal(secondPublic.items.length, 5); assert.equal(secondPublic.next, '');
  assert.ok([...firstPublic.items, ...secondPublic.items].every(row => row.handle.startsWith('good-')));
  const random = await f.api('/members?sort=random');
  assert.equal(random.items.length, 30); assert.equal(random.next, ''); assert.ok(random.items.every(row => row.handle.startsWith('good-')));
  assert.equal(f.sql.prepare('SELECT total_changes() AS n').get().n, before); assert.equal(f.writes.length, 0);
});

test('a name revoked between contact lookup and insertion cannot create a new thread', async t => {
  const f = fixture(t);
  f.beforeWrite(query => {
    if (query.includes('INSERT INTO member_chat_threads')) f.sql.exec("UPDATE card_contacts SET name='未命名' WHERE row_id='card-b'");
  });
  const result = await f.api('/threads', { data: { cardHandle: 'card-b' } });
  assert.equal(result.status, 403); assert.equal(result.success, false);
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM member_chat_threads').get().n, 0);
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM member_chat_messages').get().n, 0);
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM points_ledger').get().n, 0);
  f.beforeWrite(null);
});

test('an existing unnamed peer retains conversation history, unread/read and blocking controls', async t => {
  const f = fixture(t), id = await f.room();
  await f.send(id, '既有本人訊息'); const received = await f.send(id, '既有對方訊息', 'b');
  f.sql.exec("UPDATE users SET name='未命名' WHERE row_id='b'; UPDATE card_contacts SET name='未命名' WHERE row_id='card-b'");
  const beforeCards = JSON.stringify(f.sql.prepare('SELECT * FROM card_contacts ORDER BY row_id').all());
  assert.ok(!(await f.api('/members')).items.some(row => row.handle === 'card-b'));
  assert.equal((await f.api('/threads')).items[0].id, id);
  assert.equal((await f.api('/unread')).unread, 1);
  const history = await f.api(`/threads/${id}/messages`);
  assert.equal(history.status, 200); assert.deepEqual(history.items.map(row => row.body), ['既有本人訊息', '既有對方訊息']);
  assert.equal((await f.api(`/threads/${id}/read`, { data: { through: received.item.seq } })).success, true);
  assert.equal((await f.api('/unread')).unread, 0);
  assert.equal((await f.api(`/threads/${id}/block`, { data: { blocked: true } })).success, true);
  assert.equal((await f.api(`/threads/${id}/messages`)).blocked, true);
  assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM card_contacts ORDER BY row_id').all()), beforeCards);
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM member_chat_threads').get().n, 1);
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM member_chat_messages').get().n, 2);
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM points_ledger').get().n, 0); assert.equal(f.pushes.length, 0);
});

test('unread aggregate spans all thread pages, follows canonical identity and is read-only', async t => {
  const f = fixture(t);
  for (let i = 0; i < 37; i++) {
    const peer = 'unread-peer-' + String(i).padStart(2, '0'), id = crypto.randomUUID();
    f.sql.prepare('INSERT INTO users(row_id,line_id,name,phone,role) VALUES(?,?,?,?,?)').run(peer, 'U' + (i + 1).toString(16).padStart(32, '0'), '私密姓名', '0900000099', 'user');
    f.sql.prepare('INSERT INTO member_chat_threads(id,member_a,member_b) VALUES(?,?,?)').run(id, 'a', peer);
    for (const sender of [peer, peer, 'a']) f.sql.prepare('INSERT INTO member_chat_messages(thread_id,sender_id,client_id,body) VALUES(?,?,?,?)').run(id, sender, crypto.randomUUID(), '私密內文');
    f.sql.prepare('INSERT INTO member_chat_messages(thread_id,sender_id,client_id,body,read_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP)').run(id, peer, crypto.randomUUID(), '已讀內文');
  }
  const ghost = crypto.randomUUID(), other = crypto.randomUUID();
  f.sql.prepare('INSERT INTO member_chat_threads(id,member_a,member_b) VALUES(?,?,?)').run(ghost, 'a', 'deleted-peer');
  f.sql.prepare('INSERT INTO member_chat_messages(thread_id,sender_id,client_id,body) VALUES(?,?,?,?)').run(ghost, 'deleted-peer', crypto.randomUUID(), '已刪除會員');
  f.sql.prepare('INSERT INTO member_chat_threads(id,member_a,member_b) VALUES(?,?,?)').run(other, 'b', 'c');
  f.sql.prepare('INSERT INTO member_chat_messages(thread_id,sender_id,client_id,body) VALUES(?,?,?,?)').run(other, 'c', crypto.randomUUID(), '別人對話');
  const before = f.sql.prepare('SELECT total_changes() AS n').get().n;
  for (const token of ['a', 'old']) assert.deepEqual(await f.api('/unread', { token }), { status: 200, success: true, unread: 74 });
  assert.deepEqual(await f.api('/unread', { token: 'b' }), { status: 200, success: true, unread: 1 });
  assert.deepEqual(await f.api('/unread', { token: 'c' }), { status: 200, success: true, unread: 0 });
  const first = await f.api('/threads');
  assert.equal(first.items.length, 30); assert.ok(first.next);
  assert.equal(first.items.reduce((n, item) => n + item.unread, 0), 60, 'first page is not the global unread count');
  assert.equal(f.sql.prepare('SELECT total_changes() AS n').get().n, before);
  assert.equal(f.writes.length, 0); assert.equal(f.pushes.length, 0); assert.equal(f.botLookups.length, 0);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM inbox_items').get().n, 0);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM points_ledger').get().n, 0);
});

test('unread follows explicit read-through updates while retaining blocked conversation history', async t => {
  const f = fixture(t), id = await f.room();
  await f.send(id, '本人訊息'); await f.send(id, '對方第一則', 'b'); await f.send(id, '對方第二則', 'b');
  assert.equal((await f.api('/unread')).unread, 2); assert.equal((await f.api('/unread', { token: 'b' })).unread, 1);
  await f.api('/preferences', { data: { accepting: false } });
  await f.api(`/threads/${id}/block`, { data: { blocked: true } });
  const messages = await f.api(`/threads/${id}/messages`), peers = messages.items.filter(item => !item.mine);
  assert.equal(messages.blocked, true); assert.equal((await f.api('/unread')).unread, 2, 'fetching or blocking does not mark existing messages read');
  const before = f.writes.length;
  assert.equal((await f.api(`/threads/${id}/read`, { data: { through: peers[0].seq } })).success, true);
  assert.equal((await f.api('/unread')).unread, 1);
  assert.equal((await f.api(`/threads/${id}/read`, { data: { through: peers[1].seq } })).success, true);
  assert.equal((await f.api('/unread', { token: 'old' })).unread, 0);
  assert.equal((await f.api('/unread', { token: 'b' })).unread, 1);
  assert.equal(f.writes.length, before + 2, 'only the explicit read posts mutate rows');
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM inbox_items').get().n, 0);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM points_ledger').get().n, 0);
});

test('unread preserves fresh authentication, feature and own-card gates and accepts no selectors or writes', async t => {
  const f = fixture(t);
  for (const token of ['', 'forged']) assert.equal((await f.api('/unread', { token })).status, 401);
  f.setAuth(401); assert.equal((await f.api('/unread')).status, 401); f.setAuth(200);
  for (const query of ['userId=' + B, 'uid=' + B, 'memberId=b', 'before=1', 'x=1&x=2']) assert.equal((await f.api('/unread?' + query)).status, 400);
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await f.api('/unread', { method, data: { userId: B } })).status, 405);
  f.env.EXCHANGE_ZONE_ACCESS_MODE = 'private'; assert.equal((await f.api('/unread')).status, 403);
  f.env.EXCHANGE_ZONE_ACCESS_MODE = 'open';
  f.sql.exec("UPDATE card_contacts SET source_type='private_import' WHERE row_id='card-a'");
  const denied = await f.api('/unread'); assert.equal(denied.status, 403); assert.equal(denied.code, 'OWN_CARD_REQUIRED');
  assert.equal(f.writes.length, 0); assert.equal(f.pushes.length, 0); assert.equal(f.botLookups.length, 0);
});

test('unread rejects ambiguous identity and invalid database totals without fabricating zero', async t => {
  const f = fixture(t);
  f.sql.prepare('INSERT INTO user_identity_links VALUES(?,?,?)').run(OLD, B, 'active');
  assert.equal((await f.api('/unread', { token: 'old' })).status, 409);
  f.sql.prepare('DELETE FROM user_identity_links WHERE new_line_id=?').run(B);
  const db = f.env.ACTMASTER_DB, original = db.prepare;
  for (const unread of [null, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '9']) {
    db.prepare = query => query.includes('SELECT COUNT(*) AS unread') ? { bind() { return this; }, async first() { return { unread }; } } : original(query);
    const failed = await f.api('/unread');
    assert.equal(failed.status, 503); assert.equal(failed.code, 'CHAT_UNAVAILABLE'); assert.ok(!Object.hasOwn(failed, 'unread'));
  }
  db.prepare = original;
  assert.equal((await f.api('/unread')).unread, 0); assert.equal(f.writes.length, 0);
});

test('LINE contact is owner-managed, thread-private and never rewrites accepting or the notification recipient', async t => {
  const f = fixture(t), id = await f.room();
  assert.equal((await f.send(id, 'establish existing conversation')).success, true);
  await f.enable('b');
  await f.api('/preferences', { token: 'b', data: { accepting: false } });
  assert.equal((await f.api('/line-contact', { token: 'b' })).lineContact, '');
  const before = JSON.stringify(f.sql.prepare('SELECT * FROM member_chat_notifications').all());
  assert.equal((await f.api('/line-contact', { token: 'b', data: { lineContact: 'demo_line' } })).lineContact, 'https://line.me/ti/p/~demo_line');
  assert.equal((await f.api('/me', { token: 'b' })).accepting, false);
  assert.equal((await f.api('/line-contact', { token: 'b' })).lineContact, 'https://line.me/ti/p/~demo_line');
  assert.equal((await f.api(`/threads/${id}/line-contact`)).lineContact, 'https://line.me/ti/p/~demo_line');
  assert.equal((await f.api('/line-contact')).lineContact, '');
  assert.equal((await f.api(`/threads/${id}/line-contact`, { token: 'c' })).status, 404);
  assert.equal((await f.api(`/threads/${id}/line-contact`, { data: { lineContact: 'hijack' } })).status, 405);
  assert.equal((await f.api('/line-contact?memberId=b')).status, 400);
  assert.equal((await f.api('/line-contact', { data: { lineContact: 'hijack', memberId: 'b' } })).status, 400);
  for (const path of ['/members', '/threads', `/threads/${id}/messages`]) assert.doesNotMatch(JSON.stringify(await f.api(path)), /demo_line|lineContact|line_contact/);
  assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM member_chat_notifications').all()), before);
  assert.equal((await f.send(id)).success, true); f.due(); await f.drain();
  assert.equal(f.pushes.length, 1); assert.equal(f.pushes[0].body.to, B);
  assert.equal(f.pushes[0].body.notificationDisabled, false); assert.doesNotMatch(JSON.stringify(f.pushes), /demo_line/);
  await f.api(`/threads/${id}/block`, { token: 'b', data: { blocked: true } });
  assert.equal((await f.api(`/threads/${id}/line-contact`)).status, 403);
  assert.equal((await f.api(`/threads/${id}/line-contact`, { token: 'b' })).status, 403);
  await f.api('/line-contact', { token: 'b', data: { lineContact: '' } });
  assert.equal((await f.api('/line-contact', { token: 'b' })).lineContact, '');
  assert.equal((await f.api('/me', { token: 'b' })).notifications, true);
});

test('LINE contact rejects unauthenticated/invalid values, preserves data on failure and supports retry', async t => {
  const f = fixture(t);
  assert.equal((await f.api('/line-contact', { token: '', data: { lineContact: 'demo_line' } })).status, 401);
  for (const lineContact of [null, {}, 'javascript:alert(1)', 'https://evil.test/', A]) assert.equal((await f.api('/line-contact', { data: { lineContact } })).status, 400);
  assert.equal(f.writes.length, 0);
  await f.api('/preferences', { data: { accepting: false } });
  f.setFail(true);
  assert.equal((await f.api('/line-contact', { data: { lineContact: 'demo_line' } })).status, 503);
  assert.equal((await f.api('/line-contact')).lineContact, '');
  f.setFail(false);
  assert.equal((await f.api('/line-contact', { data: { lineContact: 'https://lin.ee/demo123' } })).success, true);
  await f.api('/preferences', { data: { accepting: true } });
  assert.equal((await f.api('/line-contact', { token: 'old' })).lineContact, 'https://lin.ee/demo123');
  assert.equal((await f.api('/me')).notifications, false, 'adding a contact does not opt into push');
  assert.equal(f.sql.prepare('SELECT count(*) n FROM member_chat_notifications').get().n, 0);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM points_ledger').get().n, 0);
});

test('a newly registered member can configure LINE contact before creating a card', async t => {
  const f = fixture(t);
  f.sql.exec("DELETE FROM card_contacts WHERE row_id='card-b'");
  const saved = await f.api('/line-contact', { token: 'b', data: { lineContact: 'member_b' } });
  assert.equal(saved.lineContact, 'https://line.me/ti/p/~member_b');
  assert.equal((await f.api('/line-contact', { token: 'b' })).lineContact, saved.lineContact);
  assert.equal((await f.api('/members', { token: 'b' })).code, 'OWN_CARD_REQUIRED');
  f.sql.exec("DELETE FROM users WHERE row_id='b'");
  assert.equal((await f.api('/line-contact', { token: 'b' })).code, 'MEMBER_REQUIRED');
});

test('Find Members returns a single authorized LINE link on request without writing a conversation', async t => {
  const f = fixture(t), path = '/members/card-b/line-contact';
  const publicConfig = JSON.stringify({ buttons: [{ label: 'LINE', url: 'https://lin.ee/card-link' }] });
  f.sql.prepare("UPDATE card_contacts SET custom_config=? WHERE row_id='card-b'").run(publicConfig);
  assert.deepEqual(await f.api(path), { status: 200, success: true, lineContact: 'https://lin.ee/card-link' });
  f.sql.exec("UPDATE card_contacts SET visibility='private' WHERE row_id='card-b'");
  assert.equal((await f.api(path)).lineContact, '', 'private card buttons must not be exposed');
  await f.api('/line-contact', { token: 'b', data: { lineContact: 'member_b' } });
  const writes = f.writes.length;
  assert.equal((await f.api(path)).lineContact, 'https://line.me/ti/p/~member_b');
  assert.doesNotMatch(JSON.stringify(await f.api('/members')), /member_b|lineContact/);
  assert.equal((await f.api(path, { token: '' })).status, 401);
  assert.equal((await f.api(path, { data: { lineContact: 'replace' } })).status, 405);
  assert.equal((await f.api(path + '?memberId=b')).status, 400);
  for (const [member, blocked] of [['a', 'b'], ['b', 'a']]) {
    f.sql.prepare('INSERT INTO member_chat_blocks VALUES(?,?,CURRENT_TIMESTAMP)').run(member, blocked);
    assert.equal((await f.api(path)).code, 'CONTACT_CLOSED');
    f.sql.exec('DELETE FROM member_chat_blocks');
  }
  f.sql.exec("UPDATE member_chat_preferences SET accepting=0 WHERE member_id='b'");
  assert.equal((await f.api(path)).code, 'CONTACT_CLOSED');
  assert.equal(f.writes.length, writes);
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM member_chat_threads').get().n, 0);
});

function fixture(t) {
  const sql = new DatabaseSync(':memory:'); t.after(() => sql.close());
  sql.exec(`CREATE TABLE users(row_id TEXT PRIMARY KEY,line_id TEXT,legacy_line_id TEXT DEFAULT '',point_line_id TEXT DEFAULT '',name TEXT,phone TEXT,role TEXT,network_id TEXT,member_number TEXT DEFAULT '',member_joined_at TEXT DEFAULT '',member_date_source TEXT DEFAULT '',referrer_id TEXT DEFAULT '');
    CREATE TABLE user_identity_links(old_line_id TEXT,new_line_id TEXT,status TEXT);
    CREATE TABLE card_contacts(row_id TEXT PRIMARY KEY,line_id TEXT DEFAULT '',profile_user_id TEXT DEFAULT '',owner_user_id TEXT DEFAULT '',source_type TEXT,visibility TEXT,pool_eligible INTEGER,ai_review_status TEXT,name TEXT,company_name TEXT,title TEXT,updated_at TEXT,english_name TEXT DEFAULT '',archived_at TEXT DEFAULT '',merged_into_row_id TEXT DEFAULT '',custom_config TEXT DEFAULT '{}',tags TEXT DEFAULT '',services TEXT DEFAULT '',claimed_by_uid TEXT DEFAULT '');
    CREATE TABLE inbox_items(message_id TEXT); CREATE TABLE points_ledger(id TEXT);
    INSERT INTO users(row_id,line_id,legacy_line_id,name,phone,role,network_id) VALUES('a','${A}','${OLD}','甲','0900000001','user','network-a'),('b','${B}','','乙','0900000002','user','network-b'),('c','${C}','','管理員','0900000003','admin','admin');
    INSERT INTO user_identity_links VALUES('${OLD}','${A}','active');`);
  for (const [id, number] of [['a', '20261021001'], ['b', '20261021002'], ['c', '20261021003']]) {
    sql.prepare("UPDATE users SET member_number=?,member_joined_at='2026-10-21T00:00:00Z',member_date_source='joined' WHERE row_id=?").run(number, id);
  }
  for (const [id, uid] of [['a', A], ['b', B], ['c', C]]) sql.prepare("INSERT INTO card_contacts(row_id,line_id,profile_user_id,owner_user_id,source_type,visibility,pool_eligible,ai_review_status,name,company_name,title,updated_at) VALUES(?,?,?,?,'self_profile','public',1,'passed',?,'測試公司','業務','2026-09-24')").run('card-' + id, uid, uid, uid, '會員' + id);
  const migration = readFileSync(new URL('../migrations/0046_member_private_chat.sql', import.meta.url), 'utf8'); sql.exec(migration);
  sql.exec(readFileSync(new URL('../migrations/0047_member_chat_notifications.sql', import.meta.url), 'utf8'));
  chatExtraSchema(sql);
  let failWrites = false, authStatus = 200, botStatus = 200, pushStatus = 200, failFinalize = false, beforeWrite = null;
  const pushes = [], botLookups = [], lineProfiles = new Map();
  const writes = [];
  function prepare(query, args = []) {
    return {
      bind(...values) { return prepare(query, values); },
      async first() { return sql.prepare(query).get(...args) || null; },
      async all() { return { success: true, results: sql.prepare(query).all(...args) }; },
      async run() {
        beforeWrite?.(query);
        if (failWrites) throw Error('private database exception');
        if (failFinalize && args[0] === 'sent') { failFinalize = false; throw Error('simulated lost completion'); }
        assert.match(query, /^\s*(?:(?:INSERT INTO|UPDATE|DELETE FROM) member_chat_|INSERT OR IGNORE INTO exchange_zone_coupon_redemptions|INSERT INTO ai_match_pair_cache)/);
        if (query.includes('INSERT INTO ai_match_pair_cache')) assert.match(query, /'public','member-directory-v1'/);
        writes.push(query); const result = sql.prepare(query).run(...args); return { success: true, meta: { changes: Number(result.changes) } };
      }
    };
  }
  const db = { prepare, withSession() { return this; } }, env = { ACTMASTER_DB: db, EXCHANGE_ZONE_ACCESS_MODE: 'open' };
  const fetcher = async (url, options) => {
    if (url.startsWith('https://api.line.me/v2/bot/profile/')) {
      const uid = url.split('/').at(-1); botLookups.push(uid);
      assert.equal(options.headers.Authorization, 'Bearer test-bot-token');
      return new Response(JSON.stringify({ userId: uid }), { status: botStatus });
    }
    if (url === 'https://api.line.me/v2/bot/message/push') {
      pushes.push({ body: JSON.parse(options.body), key: options.headers['X-Line-Retry-Key'] });
      if (pushStatus === 'timeout') throw new DOMException('network', 'TimeoutError');
      return new Response('{}', { status: pushStatus, headers: pushStatus === 409 ? { 'x-line-accepted-request-id': 'already-accepted' } : {} });
    }
    assert.equal(url, 'https://api.line.me/v2/profile'); assert.equal(options.redirect, 'manual');
    const uid = { a: A, b: B, c: C, old: OLD }[options.headers.Authorization.slice(7)];
    return new Response(JSON.stringify({ userId: uid, ...lineProfiles.get(uid) }), { status: uid ? authStatus : 401 });
  };
  async function api(path, { token = 'a', data, method = data === undefined ? 'GET' : 'POST' } = {}) {
    const response = await handleMemberChat(new Request(BASE + path, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) }), env, fetcher);
    return { status: response.status, ...await response.json() };
  }
  const room = async () => { const result = await api('/threads', { data: { cardHandle: 'card-b' } }); assert.equal(result.success, true, JSON.stringify(result)); return result.id; };
  const send = (id, body = '你好', token = 'a', clientId = crypto.randomUUID()) => api(`/threads/${id}/messages`, { token, data: { body, clientId } });
  const drain = () => processMemberChatNotifications(env, fetcher);
  const due = () => sql.exec("UPDATE member_chat_notification_jobs SET due_at=0,lease_until=0 WHERE status='pending'");
  const enable = (token = 'b') => { env.LINE_CHANNEL_ACCESS_TOKEN = 'test-bot-token'; return api('/notifications', { token, data: { enabled: true } }); };
  return { sql, env, api, room, send, writes, migration, drain, due, enable, pushes, botLookups,
    setPicture: (uid, pictureUrl) => lineProfiles.set(uid, { pictureUrl }),
    setBot: value => { botStatus = value; }, setPush: value => { pushStatus = value; }, failFinalize: () => { failFinalize = true; }, beforeWrite: value => { beforeWrite = value; },
    setFail: value => { failWrites = value; }, setAuth: value => { authStatus = value; } };
}
test('directory pictures follow canonical LINE identity and stay inside the authorized page projection', async t => {
  const f = fixture(t), values = new Map(), reads = [], writes = [];
  f.env.ACTMASTER_KV = {
    get: async key => { reads.push(key); return values.get(key) || null; },
    put: async (key, value) => { writes.push(key); values.set(key, JSON.parse(value)); }
  };
  const image = 'https://profile.line-scdn.net/member-b', selfImage = 'https://profile.line-scdn.net/member-a';
  f.sql.exec('CREATE TABLE line_oa_threads(thread_id TEXT,user_id TEXT,source_type TEXT,picture_url TEXT,updated_at TEXT)');
  f.sql.prepare('INSERT INTO line_oa_threads VALUES(?,?,?,?,?)').run('line-b', B, 'user', image, '2026-10-25');
  f.setPicture(OLD, selfImage);
  const before = JSON.stringify(['users', 'user_identity_links', 'card_contacts', 'line_oa_threads'].map(table => f.sql.prepare(`SELECT * FROM ${table}`).all()));
  assert.equal((await f.api('/me', { token: 'old' })).success, true); assert.equal(writes.length, 0, 'other chat endpoints do not cache pictures');
  const result = await f.api('/members?q=' + encodeURIComponent('會員b'), { token: 'old' });
  assert.equal(result.success, true); assert.equal(result.items.length, 1); assert.equal(result.items[0].avatarUrl, image);
  assert.deepEqual(writes.sort(), ['MEMBER_CHAT_LINE_AVATAR_' + A, 'MEMBER_CHAT_LINE_AVATAR_' + B].sort());
  assert.equal(values.get('MEMBER_CHAT_LINE_AVATAR_' + A).pictureUrl, selfImage);
  assert.doesNotMatch(JSON.stringify(result), /avatar_line_id|line_id|row_id|picture_url|userId|090000000|U[abcd]{32}/);
  assert.equal(JSON.stringify(['users', 'user_identity_links', 'card_contacts', 'line_oa_threads'].map(table => f.sql.prepare(`SELECT * FROM ${table}`).all())), before);
  const id = await f.room(); await f.api(`/threads/${id}/block`, { token: 'b', data: { blocked: true } }); reads.length = 0;
  const blocked = await f.api('/members?q=' + encodeURIComponent('會員b'));
  assert.equal(blocked.items.length, 0); assert.ok(!reads.includes('MEMBER_CHAT_LINE_AVATAR_' + B), 'blocked peers are never hydrated');
});

test('directory exposes permanent member numbers with minimal public fields and no read-side writes', async t => {
  const f = fixture(t);
  const protectedBefore = JSON.stringify(['users', 'user_identity_links', 'card_contacts'].map(table => f.sql.prepare(`SELECT * FROM ${table}`).all()));
  for (const suffix of ['', '?sort=latest', '?sort=match', '?q=' + encodeURIComponent('會員b')]) {
    const result = await f.api('/members' + suffix);
    assert.equal(result.success, true, JSON.stringify(result));
    const member = result.items.find(item => item.handle === 'card-b');
    assert.equal(member.memberNumber, '20261021002');
    assert.deepEqual(Object.keys(member).sort(), ['avatarUrl', 'company', 'handle', 'match', 'memberNumber', 'name', 'title']);
    assert.doesNotMatch(JSON.stringify(result), /"(?:line_id|row_id|phone|memberJoinedAt|memberDateSource|member_joined_at|member_date_source)"|090000000[123]|U[abc]{32}|2026-10-21T00:00:00Z/);
  }
  assert.equal(JSON.stringify(['users', 'user_identity_links', 'card_contacts'].map(table => f.sql.prepare(`SELECT * FROM ${table}`).all())), protectedBefore);
  assert.equal(f.writes.length, 0);
});

test('missing or malformed member numbers remain blank and do not affect search or contact privacy', async t => {
  const f = fixture(t);
  for (const number of [null, '', '20261021', 'not-a-number', '20261021002suffix', '<img src=x onerror=alert(1)>']) {
    f.sql.prepare('UPDATE users SET member_number=? WHERE row_id=?').run(number, 'b');
    const result = await f.api('/members?q=' + encodeURIComponent('會員b'));
    assert.equal(result.success, true); assert.equal(result.items.length, 1);
    assert.equal(result.items[0].handle, 'card-b'); assert.equal(result.items[0].memberNumber, '');
  }
  f.sql.exec("UPDATE users SET member_number='202610211000' WHERE row_id='b'");
  assert.equal((await f.api('/members?q=' + encodeURIComponent('會員b'))).items[0].memberNumber, '202610211000', 'daily sequences above 999 must remain intact strings');
  f.sql.exec("UPDATE users SET member_number='20261021002' WHERE row_id='b'");
  await f.api('/preferences', { token: 'b', data: { accepting: false } });
  assert.equal((await f.api('/members?q=' + encodeURIComponent('會員b'))).items.length, 0);
  await f.api('/preferences', { token: 'b', data: { accepting: true } });
  assert.equal((await f.api('/members?q=' + encodeURIComponent('會員b'))).items[0].memberNumber, '20261021002');
  const id = await f.room();
  await f.api(`/threads/${id}/block`, { token: 'b', data: { blocked: true } });
  assert.equal((await f.api('/members?q=' + encodeURIComponent('會員b'))).items.length, 0);
});

test('member number follows the current canonical account when a card still belongs to its confirmed old identity', async t => {
  const f = fixture(t);
  f.sql.prepare("INSERT INTO users(row_id,line_id,name,phone,member_number,member_joined_at,member_date_source) VALUES(?,?,?,?,?,'2000-01-01','legacy_created_at')").run('old-row', OLD, '歷史會員', '0900000099', '20261019077');
  f.sql.prepare("UPDATE card_contacts SET line_id=?,profile_user_id=?,owner_user_id=? WHERE row_id='card-a'").run(OLD, OLD, OLD);
  const before = JSON.stringify(['users', 'user_identity_links', 'card_contacts'].map(table => f.sql.prepare(`SELECT * FROM ${table}`).all()));
  for (const sort of ['latest', 'match']) {
    const result = await f.api('/members?sort=' + sort + '&q=' + encodeURIComponent('會員a'), { token: 'b' });
    assert.equal(result.items.length, 1); assert.equal(result.items[0].memberNumber, '20261021001');
    assert.doesNotMatch(JSON.stringify(result), /20261019077|0900000099|2000-01-01|U[ad]{32}/);
  }
  for (const token of ['a', 'old']) assert.ok(!(await f.api('/members', { token })).items.some(item => item.handle === 'card-a'));
  assert.equal(JSON.stringify(['users', 'user_identity_links', 'card_contacts'].map(table => f.sql.prepare(`SELECT * FROM ${table}`).all())), before);
  assert.equal(f.writes.length, 0);
});

test('directory background matching fills missing scores, preserves old zero and never sends private fields to AI', async t => {
  const f = fixture(t), old = seedChatScore(f.sql, A, B, { score: 0 });
  f.sql.exec("UPDATE card_contacts SET visibility='private',mobile='secret-mobile',email='secret-email',services='secret-services',tags='secret-tags' WHERE row_id='card-c'");
  const history = JSON.stringify(f.sql.prepare('SELECT * FROM ai_match_pair_cache WHERE candidate_card_row_id=?').all(old));
  const cards = JSON.stringify(f.sql.prepare('SELECT * FROM card_contacts').all());
  assert.equal((await f.api('/members?sort=match')).items[0].handle, 'card-b');
  assert.equal(f.writes.length, 0, 'GET never enrolls or calls AI');
  assert.equal((await f.api('/matches', { data: {} })).registered, true);
  let calls = 0;
  const scorer = async (env, actor, member, targets) => {
    calls++; assert.equal(actor.user.line_id, A);
    assert.deepEqual(Object.keys(member), ['company', 'title']);
    assert.equal(targets.length, 1); assert.deepEqual(Object.keys(targets[0]), ['company', 'title']);
    assert.doesNotMatch(JSON.stringify({ member, targets }), /secret|會員|U[a-f0-9]{32}/);
    return { scores: [{ index: 0, score: 73, reason: '公司與職務具有商業互補機會' }] };
  };
  assert.equal((await processMemberDirectoryMatches(f.env, scorer)).processed, 1);
  let list = await f.api('/members?sort=match');
  assert.deepEqual(list.items.map(row => row.match.score), [73, 0]);
  assert.equal(list.items[0].match.basis, 'directory');
  assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM ai_match_pair_cache WHERE candidate_card_row_id=?').all(old)), history);
  assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM card_contacts').all()), cards);
  await f.api('/matches', { data: {} }); await processMemberDirectoryMatches(f.env, scorer);
  assert.equal(calls, 1, 'reopening cannot reset job delay');
  f.sql.exec('UPDATE member_chat_match_jobs SET next_run=0');
  assert.equal((await processMemberDirectoryMatches(f.env, scorer)).status, 'complete'); assert.equal(calls, 1);
  assert.equal((await f.api('/members', { token: 'b' })).items.find(row => row.handle === 'card-c').match, null, 'other viewer cannot borrow score');
  assert.equal(f.sql.prepare('SELECT count(*) n FROM points_ledger').get().n, 0);
});

test('directory jobs discover new own cards after the browser leaves and enforce lease, opt-out, blocks and identity', async t => {
  const f = fixture(t); await f.api('/matches', { data: {} });
  let calls = 0, release;
  const delayed = async () => { calls++; await new Promise(resolve => { release = resolve; }); return { scores: [0, 1].map(index => ({ index, score: 60, reason: '商業服務存在互補合作的可能性' })) }; };
  const running = processMemberDirectoryMatches(f.env, delayed);
  while (!release) await new Promise(resolve => setImmediate(resolve));
  assert.equal((await processMemberDirectoryMatches(f.env, delayed)).processed, 0); assert.equal(calls, 1);
  f.sql.exec("INSERT INTO member_chat_preferences(member_id,accepting) VALUES('b',0); INSERT INTO member_chat_blocks VALUES('a','c',CURRENT_TIMESTAMP)");
  release(); assert.equal((await running).processed, 0, 'opt-out or block during AI cannot save score');
  f.sql.exec("DELETE FROM member_chat_blocks; UPDATE member_chat_preferences SET accepting=1; UPDATE member_chat_match_jobs SET next_run=0");
  const scorer = async (env, actor, member, targets) => ({ scores: targets.map((_, index) => ({ index, score: 60, reason: '商務職位存在互補交流的機會' })) });
  assert.equal((await processMemberDirectoryMatches(f.env, scorer)).processed, 2);
  const uid = 'U' + 'e'.repeat(32);
  f.sql.prepare("INSERT INTO users(row_id,line_id,name,role) VALUES('new',?,'新會員','user')").run(uid);
  f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,company_name,title,updated_at) VALUES('card-new',?,'self_profile','新進公司','負責人','2026-09-25')").run(uid);
  f.sql.exec('UPDATE member_chat_match_jobs SET next_run=0');
  assert.equal((await processMemberDirectoryMatches(f.env, scorer)).processed, 1, 'cron picks new arrivals without another browser request');
  const saved = f.sql.prepare('SELECT count(*) n FROM ai_match_pair_cache').get().n;
  f.sql.exec("UPDATE member_chat_match_jobs SET next_run=0; UPDATE card_contacts SET archived_at='now' WHERE row_id='card-a'");
  assert.equal((await processMemberDirectoryMatches(f.env, scorer)).status, 'unavailable');
  assert.equal(f.sql.prepare('SELECT count(*) n FROM ai_match_pair_cache').get().n, saved);
});

test('directory AI failures, malformed output, quota and lost leases never invent results or erase history', async t => {
  const f = fixture(t); await f.api('/matches', { data: {} });
  for (const scores of [[{ index: 0, score: '80', reason: '有效長度原因但分數不合法' }], [{ index: 0, score: 110, reason: '超出範圍不可顯示假分數' }], [{ index: 0, score: 70, reason: '短' }], [{ index: 0, score: 80, reason: '重複索引不得推測哪個結果' }, { index: 0, score: 90, reason: '重複索引不得推測哪個結果' }]]) {
    f.sql.exec('UPDATE member_chat_match_jobs SET next_run=0');
    assert.equal((await processMemberDirectoryMatches(f.env, async () => ({ scores }))).status, 'retry');
  }
  f.sql.exec('UPDATE member_chat_match_jobs SET next_run=0');
  assert.equal((await processMemberDirectoryMatches(f.env, async () => { throw Error('provider failure'); })).status, 'retry');
  assert.equal(f.sql.prepare('SELECT count(*) n FROM ai_match_pair_cache').get().n, 0);
  assert.ok(f.sql.prepare('SELECT next_run n FROM member_chat_match_jobs').get().n > Date.now() + 240000);
  f.sql.exec('UPDATE member_chat_match_jobs SET next_run=0');
  assert.equal((await processMemberDirectoryMatches(f.env, async () => ({ limited: true }))).status, 'limited');
  f.sql.exec("UPDATE member_chat_match_jobs SET next_run=0; UPDATE card_contacts SET company_name='',title='' WHERE row_id='card-a'");
  assert.equal((await processMemberDirectoryMatches(f.env, async () => { throw Error('must not call'); })).status, 'no_profile');
  assert.equal((await f.api('/matches', { token: '', data: {} })).status, 401);
  for (const data of [{ userId: B }, { score: 100 }, { candidates: ['card-b'] }]) assert.equal((await f.api('/matches', { data })).status, 400);
  assert.equal((await f.api('/members?sort=bad')).status, 400);
  assert.equal((await f.api('/members?sort=match&after=bad')).status, 400);
  f.sql.exec(readFileSync(new URL('../migrations/0050_member_chat_match_jobs.sql', import.meta.url), 'utf8'));
  assert.equal(f.sql.prepare('SELECT count(*) n FROM member_chat_match_jobs').get().n, 1);
});

test('directory ranks the entire filtered pool before keyset pagination and preserves score ties and zero', async t => {
  const f = fixture(t);
  for (let i = 0; i < 65; i++) {
    const id = 'rank-' + String(i).padStart(2, '0'), uid = 'U' + i.toString(16).padStart(32, '0');
    f.sql.prepare('INSERT INTO users(row_id,line_id,name) VALUES(?,?,?)').run(id, uid, '排名測試');
    f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,company_name,title,tags,updated_at) VALUES(?,?,'self_profile','排名測試公司','工程師','科技資訊',?)").run(id, uid, i === 64 ? '2026-09-25' : '2026-09-24');
    f.sql.prepare("INSERT INTO ai_match_pair_cache VALUES(?,'public','member-directory-v1',?,'v1',?,'測試商務分數','ai',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)").run(A, 'member:' + id, i < 2 ? 0 : i % 3 === 0 ? 90 : i);
  }
  const all = []; let after = '';
  do {
    const page = await f.api('/members?' + new URLSearchParams({ sort: 'match', q: '排名', industry: '科技資訊', after }));
    assert.equal(page.status, 200); all.push(...page.items); after = page.next;
  } while (after);
  assert.equal(all.length, 65); assert.equal(new Set(all.map(row => row.handle)).size, 65);
  assert.ok(all.every((row, i) => !i || all[i - 1].match.score >= row.match.score));
  assert.equal(all.at(-1).match.score, 0);
  assert.equal((await f.api('/members?sort=latest&q=排名')).items[0].handle, 'rank-64');
});

test('random directory samples the full eligible pool rather than the latest page, without cursors or writes', async t => {
  const f = fixture(t);
  for (let i = 0; i < 80; i++) {
    const id = 'random-' + String(i).padStart(2, '0'), uid = 'U' + i.toString(16).padStart(32, '0');
    f.sql.prepare('INSERT INTO users(row_id,line_id,name) VALUES(?,?,?)').run(id, uid, '隨機合成會員');
    f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,name,company_name,title,tags,updated_at) VALUES(?,?,'self_profile','隨機合成會員','隨機科技公司','工程師','科技資訊',?)").run(id, uid, '2026-' + String(i + 1).padStart(3, '0'));
  }
  const latest = await f.api('/members?sort=latest&q=隨機');
  assert.equal(latest.items.length, 30); assert.equal(latest.items[0].handle, 'random-79');
  assert.ok(latest.next, 'ordered pagination keeps its original cursor');
  const seen = new Set();
  for (let draw = 0; draw < 6; draw++) {
    const result = await f.api('/members?' + new URLSearchParams({ sort: 'random', q: '隨機', industry: '科技資訊' }));
    assert.equal(result.status, 200); assert.equal(result.items.length, 30); assert.equal(result.next, '');
    assert.equal(new Set(result.items.map(row => row.handle)).size, 30);
    for (const item of result.items) { assert.match(item.handle, /^random-/); seen.add(Number(item.handle.slice(7))); }
    assert.doesNotMatch(JSON.stringify(result), /line_id|row_id|phone|U[0-9a-f]{32}/);
  }
  assert.ok([...seen].some(index => index < 20), 'older candidates outside the latest thirty remain discoverable');
  assert.ok([...seen].some(index => index >= 60), 'newer candidates remain discoverable too');
  assert.equal(f.writes.length, 0, 'sampling never creates threads, messages or matching jobs');
});

test('random directory retains filters, current own-card selection, opt-out and bilateral blocks', async t => {
  const f = fixture(t);
  f.sql.exec("UPDATE card_contacts SET tags='科技資訊' WHERE row_id='card-b'");
  const path = '/members?' + new URLSearchParams({ sort: 'random', q: '會員b', industry: '科技資訊' });
  assert.deepEqual((await f.api(path)).items.map(row => row.handle), ['card-b']);
  assert.equal((await f.api('/members?sort=random&q=不存在')).items.length, 0);
  assert.equal((await f.api('/members?sort=random&industry=餐飲食品')).items.length, 0);
  assert.ok(!(await f.api('/members?sort=random')).items.some(row => row.handle === 'card-a'));
  await f.api('/preferences', { token: 'b', data: { accepting: false } });
  assert.equal((await f.api(path)).items.length, 0);
  await f.api('/preferences', { token: 'b', data: { accepting: true } });
  const id = await f.room();
  for (const token of ['a', 'b']) {
    await f.api(`/threads/${id}/block`, { token, data: { blocked: true } });
    assert.equal((await f.api(path)).items.length, 0);
    await f.api(`/threads/${id}/block`, { token, data: { blocked: false } });
    assert.equal((await f.api(path)).items.length, 1);
  }
  f.sql.exec(`INSERT INTO card_contacts(row_id,line_id,source_type,name,tags,updated_at) VALUES('card-b-new','${B}','self_profile','會員b','科技資訊','2026-09-25')`);
  assert.deepEqual((await f.api(path)).items.map(row => row.handle), ['card-b-new']);
  f.sql.exec("UPDATE card_contacts SET archived_at='2026-09-26' WHERE row_id='card-b-new'");
  assert.deepEqual((await f.api(path)).items.map(row => row.handle), ['card-b'], 'only the remaining active own card is eligible');
  f.sql.exec("UPDATE card_contacts SET source_type='ocr_scan' WHERE row_id='card-b'");
  assert.equal((await f.api(path)).items.length, 0);
});

test('random directory requires authentication and rejects any pagination cursor without changing ordered modes', async t => {
  const f = fixture(t);
  assert.equal((await f.api('/members?sort=random', { token: '' })).status, 401);
  for (const after of ['', 'card-b', 'bad']) {
    const result = await f.api('/members?' + new URLSearchParams({ sort: 'random', after }));
    assert.equal(result.status, 400); assert.equal(result.code, 'INVALID_QUERY');
  }
  for (const sort of ['latest', 'match']) assert.equal((await f.api('/members?sort=' + sort)).status, 200);
  assert.equal(f.writes.length, 0);
});

test('public island directory enumerates every canonical public member with stable keyset pages and no AI dependency', async t => {
  const f = fixture(t);
  for (let index = 0; index < 46; index++) {
    const id = 'public-member-' + String(index).padStart(2, '0'), uid = 'U' + (index + 256).toString(16).padStart(32, '0');
    f.sql.prepare('INSERT INTO users(row_id,line_id,name) VALUES(?,?,?)').run(id, uid, '帳號名稱不得代替公開卡');
    f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,visibility,pool_eligible,ai_review_status,name,company_name,title,updated_at) VALUES(?,?,'self_profile','public',0,? ,?,'公開科技工作室','工程師',?)")
      .run('public-card-' + String(45 - index).padStart(2, '0'), uid, index % 2 ? 'pending' : 'failed', '公開會員' + index, '2026-10-' + String(index % 20 + 1).padStart(2, '0'));
  }
  f.sql.exec('DROP TABLE ai_match_pair_cache; DROP TABLE member_chat_match_jobs');
  const first = await f.api('/members?scope=public');
  assert.equal(first.status, 200); assert.equal(first.items.length, 30); assert.ok(first.next);
  const last = first.items.at(-1), cursorValue = JSON.parse(decodeURIComponent(atob(first.next.slice('public-v1:'.length))));
  assert.deepEqual(cursorValue, [1, 'public', last.handle]);
  assert.doesNotMatch(JSON.stringify(cursorValue), /U[0-9a-f]{32}|public-member-/);
  const anchorUid = f.sql.prepare('SELECT line_id FROM card_contacts WHERE row_id=?').get(last.handle).line_id;
  f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,visibility,name,company_name,updated_at) VALUES('new-private-anchor',?,'self_profile','private','私人成員摘要','私人資料','2099-12-31')").run(anchorUid);
  f.sql.exec("UPDATE card_contacts SET updated_at='2100-01-01' WHERE row_id='public-card-45'");
  const second = await f.api('/members?' + new URLSearchParams({ scope:'public', after:first.next }));
  assert.equal(second.status, 200); assert.equal(second.items.length, 18); assert.equal(second.next, '');
  const all = [...first.items, ...second.items];
  assert.equal(new Set(all.map(row => row.handle)).size, 48);
  assert.equal(all.filter(row => row.name.startsWith('公開會員')).length, 46);
  assert.ok(!second.items.some(row => row.handle === 'new-private-anchor'), 'editing the previous page anchor must not repeat its canonical member');
  assert.doesNotMatch(JSON.stringify(all), /私人成員|私人資料|帳號名稱|line_id|peer|row_id|custom_config|U[0-9a-f]{32}/);
  assert.equal(f.writes.length, 0);
});

test('public island summaries and industries use the newest public version while current handles retain card and thread safety', async t => {
  const f = fixture(t);
  f.sql.exec("UPDATE card_contacts SET name='舊公開版',company_name='舊公開公司',ai_review_status='failed',pool_eligible=0 WHERE row_id='card-b'");
  const add = f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,visibility,ai_review_status,name,company_name,title,custom_config,tags,services,updated_at) VALUES(?,?,'self_profile',?,?,?,?,?,?,?,?,?)");
  add.run('public-a', B, 'public', 'pending', '同時公開甲', '公開科技公司', '公開顧問', '{}', '', '', '2026-10-24');
  add.run('public-z', B, 'public', 'failed', '最新公開乙', '公開咖啡工作室', '公開店長', JSON.stringify({ industryClassification:{ primary:'餐飲食品' }, secret:'raw-config-not-returned' }), 'raw-tag-not-returned', 'raw-services-not-returned', '2026-10-24');
  add.run('private-current', B, 'private', 'pending', '私人草稿姓名', '私人製造公司', '私人成本職稱', JSON.stringify({ industryClassification:{ primary:'製造批發貿易' } }), '製造批發貿易', 'private-services', '2026-10-25');
  const cardsBefore = JSON.stringify(f.sql.prepare('SELECT * FROM card_contacts ORDER BY row_id').all());
  const listed = await f.api('/members?scope=public'), member = listed.items.find(row => row.handle === 'private-current');
  assert.equal(listed.status, 200); assert.ok(member);
  assert.deepEqual(Object.keys(member).sort(), ['avatarUrl', 'company', 'handle', 'industry', 'memberNumber', 'name', 'online', 'onlineKnown', 'title']);
  assert.deepEqual({name:member.name,company:member.company,title:member.title,industry:member.industry,number:member.memberNumber},
    {name:'最新公開乙',company:'公開咖啡工作室',title:'公開店長',industry:'餐飲食品',number:'20261021002'});
  assert.doesNotMatch(JSON.stringify(listed), /私人|raw-config|raw-tag|raw-services|private-services|matchWork|line_id|custom_config|pool_eligible|ai_review/);
  assert.equal((await f.api('/members/private-current/card')).card.name, '最新公開乙');
  assert.equal((await f.api('/members/public-z/card')).status, 403, 'the original card endpoint still rejects a stale handle');
  assert.equal((await f.api('/members?sort=latest&q=' + encodeURIComponent('私人草稿姓名'))).items[0].name, '私人草稿姓名', 'general directory behavior is unchanged');
  assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM card_contacts ORDER BY row_id').all()), cardsBefore);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM member_chat_threads').get().n, 0); assert.equal(f.writes.length, 0);
  const room = await f.api('/threads', { data:{cardHandle:member.handle} });
  assert.equal(room.success, true);
  assert.equal((await f.api('/threads', { data:{cardHandle:member.handle} })).id, room.id);
  assert.deepEqual({...f.sql.prepare('SELECT member_a,member_b FROM member_chat_threads WHERE id=?').get(room.id)}, {member_a:'a',member_b:'b'});
});

test('public island industry is a whitelisted public label and never exports raw metadata', async t => {
  const f = fixture(t);
  const update = f.sql.prepare("UPDATE card_contacts SET custom_config=?,tags=?,services=?,company_name=?,title='公開專員' WHERE row_id='card-b'");
  const cases = [
    [JSON.stringify({industryClassification:{primary:'科技資訊'}}), '餐飲食品', '', '公開咖啡公司', '科技資訊'],
    [JSON.stringify({industryClassification:{primary:'not-a-category',secondary:['not-a-category','教育培訓']}}), '', '', '公開公司', '教育培訓'],
    ['{broken-json', JSON.stringify(['零售電商','unknown-sensitive-tag']), '', '公開公司', '零售電商'],
    ['{}', 'unknown-sensitive-tag', '公開旅行服務', '公開公司', '旅遊交通服務'],
    ['{}', '<script>secret-tag</script>', '', '未分類公司', '其他行業']
  ];
  for (const [config,tags,services,company,expected] of cases) {
    update.run(config,tags,services,company);
    const result = await f.api('/members?scope=public'), row = result.items.find(item=>item.handle==='card-b');
    assert.equal(result.status,200); assert.equal(row.industry,expected); assert.ok(CHAT_INDUSTRIES.includes(row.industry));
    assert.doesNotMatch(JSON.stringify(row), /not-a-category|secret-tag|unknown-sensitive-tag|custom_config|services|tags/);
  }
  assert.equal(f.writes.length,0);
});

test('public island directory excludes inactive or unregistered cards and retains self, access, opt-out and bilateral blocks', async t => {
  const f = fixture(t), handles = async () => (await f.api('/members?scope=public')).items.map(row=>row.handle);
  assert.deepEqual(await handles(), ['card-b','card-c']);
  for (const [field,value] of [['visibility','private'],['source_type','private_import'],['source_type','video_profile'],['archived_at','archived'],['merged_into_row_id','merged']]) {
    f.sql.prepare(`UPDATE card_contacts SET ${field}=? WHERE row_id='card-b'`).run(value);
    assert.ok(!(await handles()).includes('card-b'));
    f.sql.exec("UPDATE card_contacts SET visibility='public',source_type='self_profile',archived_at='',merged_into_row_id='' WHERE row_id='card-b'");
  }
  f.sql.exec("UPDATE users SET line_id='invalid-uid' WHERE row_id='b'"); assert.ok(!(await handles()).includes('card-b'));
  f.sql.prepare("UPDATE users SET line_id=? WHERE row_id='b'").run(B);
  f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,visibility,name) VALUES('orphan-public',?,'self_profile','public','無註冊帳號')").run('U'+'1'.repeat(32));
  assert.ok(!(await handles()).includes('orphan-public'));
  for (const [member,blocked] of [['a','b'],['b','a']]) {
    f.sql.prepare('INSERT INTO member_chat_blocks VALUES(?,?,CURRENT_TIMESTAMP)').run(member,blocked);
    assert.ok(!(await handles()).includes('card-b'));
    assert.equal((await f.api('/members/card-b/card')).code,'CONTACT_CLOSED');
    assert.equal((await f.api('/threads',{data:{cardHandle:'card-b'}})).code,'CONTACT_CLOSED');
    f.sql.exec('DELETE FROM member_chat_blocks');
  }
  f.sql.exec("INSERT INTO member_chat_preferences(member_id,accepting) VALUES('b',0)");
  assert.ok(!(await handles()).includes('card-b'));
  assert.equal((await f.api('/members/card-b/card')).code,'CONTACT_CLOSED');
  assert.equal((await f.api('/threads',{data:{cardHandle:'card-b'}})).code,'CONTACT_CLOSED');
  assert.equal((await f.api('/members?scope=public',{token:''})).status,401);
  f.env.EXCHANGE_ZONE_ACCESS_MODE='private'; assert.equal((await f.api('/members?scope=public')).status,403);
  f.env.EXCHANGE_ZONE_ACCESS_MODE='open';f.sql.exec("UPDATE card_contacts SET source_type='private_import' WHERE row_id='card-a'");
  assert.equal((await f.api('/members?scope=public')).code,'OWN_CARD_REQUIRED');
  assert.equal(f.writes.length,0);
});

test('public island identity follows the confirmed canonical account and omits ambiguous recipients without hiding other members', async t => {
  const f = fixture(t);
  const other = 'U'+'1'.repeat(32);
  f.sql.prepare("INSERT INTO users(row_id,line_id,name) VALUES('d',?,'其他正常會員')").run(other);
  f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,visibility,name) VALUES('card-d',?,'self_profile','public','正常公開會員')").run(other);
  f.sql.prepare("INSERT INTO users(row_id,line_id,name,member_number) VALUES('old-a',?,'舊帳號','20200101001')").run(OLD);
  f.sql.prepare("UPDATE card_contacts SET line_id=?,profile_user_id=?,owner_user_id=? WHERE row_id='card-a'").run(OLD,OLD,OLD);
  f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,visibility,name,updated_at) VALUES('canonical-current',?,'self_profile','private','不能顯示的私人草稿','2099-01-01')").run(OLD);
  const listed = await f.api('/members?scope=public',{token:'b'}), canonical = listed.items.find(row=>row.handle==='canonical-current');
  assert.equal(listed.status,200); assert.equal(canonical.name,'會員a'); assert.equal(canonical.memberNumber,'20261021001');
  assert.equal(listed.items.filter(row=>row.name==='會員a').length,1);
  assert.equal((await f.api('/members/canonical-current/card',{token:'b'})).card.name,'會員a');
  f.sql.exec("INSERT INTO member_chat_preferences(member_id,accepting) VALUES('a',0),('old-a',1)");
  assert.ok(!(await f.api('/members?scope=public',{token:'b'})).items.some(row=>row.handle==='canonical-current'));
  f.sql.exec("UPDATE member_chat_preferences SET accepting=1 WHERE member_id='a'");
  f.sql.prepare("INSERT INTO user_identity_links VALUES(?,?,'active')").run(OLD,C);
  const ambiguous = await f.api('/members?scope=public',{token:'b'});
  assert.equal(ambiguous.status,200); assert.deepEqual(ambiguous.items.map(row=>row.handle),['card-d']);
  assert.equal((await f.api('/members/canonical-current/card',{token:'b'})).code,'IDENTITY_CONFLICT');
  assert.equal((await f.api('/threads',{token:'b',data:{cardHandle:'canonical-current'}})).code,'IDENTITY_CONFLICT');
  f.sql.prepare('DELETE FROM user_identity_links WHERE new_line_id=?').run(C);
  f.sql.prepare("INSERT INTO users(row_id,line_id,name) VALUES('duplicate-a',?,'不明重複帳號')").run(A);
  assert.deepEqual((await f.api('/members?scope=public',{token:'b'})).items.map(row=>row.handle),['card-c','card-d']);
  f.sql.exec("DELETE FROM users WHERE row_id='duplicate-a'");
  for (const invalidOld of [null,'not-a-line-uid',C]) {
    f.sql.prepare("INSERT INTO user_identity_links VALUES(?,?,'active')").run(invalidOld,C);
    const result = await f.api('/members?scope=public',{token:'b'});
    assert.equal(result.status,200); assert.deepEqual(result.items.map(row=>row.handle),['canonical-current','card-d']);
    assert.equal((await f.api('/members/card-c/card',{token:'b'})).code,'IDENTITY_CONFLICT');
    f.sql.prepare('DELETE FROM user_identity_links WHERE new_line_id=?').run(C);
  }
  f.sql.prepare("INSERT INTO user_identity_links VALUES(?,?,'inactive')").run(OLD,C);
  assert.deepEqual((await f.api('/members?scope=public',{token:'b'})).items.map(row=>row.handle),['canonical-current','card-c','card-d']);
  assert.equal(f.writes.length,0);
});

test('public island cursors validate their scope and current anchor without changing ordered or random directory modes', async t => {
  const f = fixture(t), encode = value => 'public-v1:'+btoa(encodeURIComponent(JSON.stringify(value)));
  for (const query of ['scope=','scope=private','scope=all','scope=Public','scope=public&scope=public','scope=public&sort=random','scope=public&sort=','scope=public&q=','scope=public&industry=科技資訊']) {
    assert.equal((await f.api('/members?'+query)).code,'INVALID_QUERY',query);
  }
  for (const after of ['card-b','bad','public-v1:not-base64',encode([2,'public','card-b']),encode([1,'private','card-b']),encode([1,'public','']),encode([1,'public','x'.repeat(181)]),encode([1,'public','card-b\n']),encode([1,'public','card-a']),encode([1,'public','not-a-card'])]) {
    assert.equal((await f.api('/members?'+new URLSearchParams({scope:'public',after}))).code,'INVALID_CURSOR',after);
  }
  const after = encode([1,'public','card-b']);
  assert.deepEqual((await f.api('/members?'+new URLSearchParams({scope:'public',after}))).items.map(row=>row.handle),['card-c']);
  for (const sort of ['', 'latest','match','random']) {
    const params = new URLSearchParams({after});if(sort)params.set('sort',sort);
    assert.equal((await f.api('/members?'+params)).code,'INVALID_CURSOR');
    assert.equal((await f.api('/members'+(sort?'?sort='+sort:''))).status,200);
  }
  f.sql.exec("UPDATE card_contacts SET archived_at='gone' WHERE row_id='card-b'");
  assert.equal((await f.api('/members?'+new URLSearchParams({scope:'public',after}))).code,'INVALID_CURSOR');
  assert.equal(f.writes.length,0);
});

function presenceStore() {
  const values=new Map(),gets=[],puts=[];
  return {values,gets,puts,kv:{
    async get(key,options){gets.push({key,options});return Array.isArray(key)?new Map(key.map(item=>[item,values.get(item)??null])):values.get(key)??null;},
    async put(key,value,options){puts.push({key,value:JSON.parse(value),options});values.set(key,JSON.parse(value));}
  }};
}
const presencePath = handles => '/presence?'+new URLSearchParams({handles:JSON.stringify(handles)});

test('market online filter uses both presence sources and only public contactable cards', async t => {
  const f=fixture(t),store=presenceStore();
  f.env.ACTMASTER_KV=store.kv;
  f.sql.exec("CREATE TABLE store_shop_stores(id TEXT,owner_uid TEXT,status TEXT,updated_at TEXT)");
  const list = (extra='') => f.api('/market?online=1'+extra);
  assert.deepEqual((await list()).items,[]);
  await f.api('/directory-presence',{token:'b',data:{}});
  await f.api('/presence',{token:'c',data:{}});
  f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,visibility,name,updated_at) VALUES('new-private-b',?,'self_profile','private','隱藏的姓名','2099-01-01')").run(B);
  assert.deepEqual((await list()).items.map(row=>row.handle),['card-b','card-c']);
  assert.deepEqual((await list('&q='+encodeURIComponent('隱藏的姓名'))).items,[]);
  assert.doesNotMatch(JSON.stringify(await list()),/seenAt|memberId|line_id|U[0-9a-f]{32}/);
  f.sql.exec("INSERT INTO member_chat_blocks VALUES('b','a',CURRENT_TIMESTAMP)");
  assert.deepEqual((await list()).items.map(row=>row.handle),['card-c']);
  f.sql.exec("INSERT INTO member_chat_preferences(member_id,accepting) VALUES('c',0)");
  assert.deepEqual((await list()).items,[]);
  f.sql.exec("DELETE FROM member_chat_blocks; DELETE FROM member_chat_preferences");
  const heartbeats=store.puts.filter(({key})=>key.includes('PRESENCE_V1:'));
  store.values.set(heartbeats.find(({key})=>key.includes('DIRECTORY_PRESENCE_V1:')).key,{v:1,seenAt:Date.now()-181000});
  assert.deepEqual((await list()).items.map(row=>row.handle),['card-c']);
  f.env.ACTMASTER_KV = null;
  assert.equal((await list()).status,503);
  assert.equal((await f.api('/market')).status,200);
  assert.equal((await f.api('/market?online=0')).status,400);
  assert.equal((await f.api('/market?online=1&online=1')).status,400);
  assert.equal((await f.api('/market?online=1',{token:''})).status,401);
  assert.equal(store.puts.filter(({key})=>key.includes('PRESENCE_V1:')).length,heartbeats.length);
  assert.equal(f.writes.length,0);
  assert.equal(f.pushes.length,0);
});

test('market online pagination advances over offline candidates without losing later online matches', async t => {
  const f=fixture(t),store=presenceStore();
  f.env.ACTMASTER_KV=store.kv;
  f.sql.exec("CREATE TABLE store_shop_stores(id TEXT,owner_uid TEXT,status TEXT,updated_at TEXT)");
  const user=f.sql.prepare("INSERT INTO users(row_id,line_id,name,role) VALUES(?,?,?,'user')");
  const card=f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,profile_user_id,owner_user_id,source_type,visibility,name,updated_at) VALUES(?,?,?,?,'self_profile','public',?,'2026-11-01')");
  for(let index=0;index<275;index++){
    const id='member-'+String(index).padStart(3,'0');
    const uid='U'+(index+1).toString(16).padStart(32,'0');
    user.run(id,uid,id);
    card.run(id,uid,uid,uid,id);
    if(index>=240){
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id));
      store.values.set('MEMBER_CHAT_DIRECTORY_PRESENCE_V1:'+Buffer.from(digest).toString('hex'),{v:1,seenAt:Date.now()});
    }
  }
  const first=await f.api('/market?online=1');
  assert.deepEqual(first.items,[]);
  assert.equal(first.next,'member-237');
  assert.ok(store.gets.every(({key})=>!Array.isArray(key)||key.length<=80));
  const more = after => f.api('/market?'+new URLSearchParams({online:'1',after}));
  const second=await more(first.next);
  assert.deepEqual(second.items.map(row=>row.handle),Array.from({length:30},(_,i)=>'member-'+(240+i)));
  assert.equal(second.next,'member-269');
  const third=await more(second.next);
  assert.deepEqual(third.items.map(row=>row.handle),['member-270','member-271','member-272','member-273','member-274']);
  assert.equal(third.next,'');
  assert.equal(store.puts.filter(({key})=>key.includes('PRESENCE_V1:')).length,0);
  assert.equal(f.writes.length,0);
});

test('directory presence accepts visible chat members and respects opt-out, blocks, expiry and island scope', async t => {
  const f = fixture(t), store = presenceStore();
  f.env.ACTMASTER_KV = store.kv;
  const endpoint = '/directory-presence';
  const lookup = handles => endpoint+'?'+new URLSearchParams({handles:JSON.stringify(handles)});
  f.sql.exec("UPDATE card_contacts SET visibility='private' WHERE row_id='card-b'");
  assert.equal((await f.api(endpoint,{token:'b',data:{uid:B}})).code,'INVALID_FIELDS');
  assert.equal((await f.api(endpoint,{token:'b',data:{}})).heartbeat,true);
  assert.equal(store.puts[0].options.expirationTtl,180);
  await f.api('/presence',{token:'c',data:{}});
  assert.deepEqual((await f.api(lookup(['card-a','card-b','card-c','unknown']))).items,[
    {handle:'card-b',online:true,onlineKnown:true},{handle:'card-c',online:true,onlineKnown:true}
  ]);
  assert.deepEqual((await f.api(presencePath(['card-b']))).items,[]);
  assert.equal((await f.api(lookup(['card-b']),{token:''})).status,401);
  f.sql.exec("INSERT INTO member_chat_blocks VALUES('b','a',CURRENT_TIMESTAMP)");
  assert.deepEqual((await f.api(lookup(['card-b']))).items,[]);
  f.sql.exec("DELETE FROM member_chat_blocks; INSERT INTO member_chat_preferences(member_id,accepting) VALUES('b',0)");
  assert.equal((await f.api(endpoint,{token:'b',data:{}})).heartbeat,false);
  assert.deepEqual((await f.api(lookup(['card-b']))).items,[]);
  f.sql.exec("UPDATE member_chat_preferences SET accepting=1 WHERE member_id='b'");
  store.values.set(store.puts[0].key,{v:1,seenAt:Date.now()-181000});
  assert.deepEqual((await f.api(lookup(['card-b']))).items,[{handle:'card-b',online:false,onlineKnown:true}]);
  assert.equal(f.writes.length,0);
  assert.equal(f.pushes.length,0);
});

test('island heartbeat only records the authenticated canonical actor and public presence never reorders keyset pages', async t => {
  const f=fixture(t),store=presenceStore();f.env.ACTMASTER_KV=store.kv;
  assert.deepEqual(await f.api('/presence',{token:'b',data:{}}),{status:200,success:true,heartbeat:true,retryAfterSeconds:60});
  const bKey=store.puts[0].key;assert.equal(store.puts[0].options.expirationTtl,180);
  await f.api('/presence',{token:'a',data:{}});const aKey=store.puts[1].key;
  await f.api('/presence',{token:'old',data:{}});assert.equal(store.puts.length,2,'old/new logins share one canonical heartbeat');assert.notEqual(aKey,bKey);
  const result=await f.api(presencePath(['card-a','card-b','card-c','unknown-handle']));
  assert.deepEqual(result,{status:200,success:true,items:[{handle:'card-b',online:true,onlineKnown:true},{handle:'card-c',online:false,onlineKnown:true}],presenceAvailable:true});
  assert.doesNotMatch(JSON.stringify(result),/seenAt|memberId|line_id|U[0-9a-f]{32}|MEMBER_CHAT/);
  store.values.set(bKey,{v:1,seenAt:Date.now()-180000});
  await f.api('/presence',{token:'c',data:{}});
  const publicPage=await f.api('/members?scope=public');
  assert.deepEqual(publicPage.items.map(row=>[row.handle,row.online,row.onlineKnown]),[['card-b',false,true],['card-c',true,true]],'online flags do not change the stable public pagination order');
  assert.equal(publicPage.presenceAvailable,true);
  assert.ok((await f.api('/members')).items.every(row=>!Object.hasOwn(row,'online')),'the ordinary member directory projection is unchanged');
  assert.equal(f.writes.length,0);assert.equal(f.pushes.length,0);
});

test('presence batch reads recheck current public eligibility, canonical blocks and opt-out before touching KV', async t => {
  const f=fixture(t),store=presenceStore();f.env.ACTMASTER_KV=store.kv;
  await f.api('/presence',{token:'b',data:{}});
  f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,visibility,name,updated_at) VALUES('current-private-b',?,'self_profile','private','不能透出的私人摘要','2099-01-01')").run(B);
  let result=await f.api(presencePath(['card-b','current-private-b','card-a']));
  assert.deepEqual(result.items,[{handle:'current-private-b',online:true,onlineKnown:true}]);assert.doesNotMatch(JSON.stringify(result),/私人摘要|seenAt|company|title/);
  for(const [member,blocked] of [['a','b'],['b','a']]){
    f.sql.prepare('INSERT INTO member_chat_blocks VALUES(?,?,CURRENT_TIMESTAMP)').run(member,blocked);
    const before=store.gets.length;result=await f.api(presencePath(['current-private-b']));assert.deepEqual(result.items,[]);assert.equal(store.gets.length,before,'blocked handles never reach presence KV reads');f.sql.exec('DELETE FROM member_chat_blocks');
  }
  f.sql.exec("INSERT INTO member_chat_preferences(member_id,accepting) VALUES('b',0)");
  assert.deepEqual((await f.api(presencePath(['current-private-b']))).items,[]);
  f.sql.exec("UPDATE member_chat_preferences SET accepting=1 WHERE member_id='b'; UPDATE card_contacts SET visibility='private' WHERE row_id='card-b'");
  assert.deepEqual((await f.api(presencePath(['current-private-b']))).items,[],'a current private-only member has no public presence projection');
  f.sql.exec("UPDATE card_contacts SET visibility='public' WHERE row_id='card-b'");
  f.sql.prepare("INSERT INTO users(row_id,line_id,name) VALUES('duplicate-b',?,'歧義會員')").run(B);
  assert.deepEqual((await f.api(presencePath(['current-private-b','card-c']))).items,[{handle:'card-c',online:false,onlineKnown:true}]);
  assert.equal(f.writes.length,0);
});

test('presence refuses spoofed identities, extra body/query fields, oversized batches and unauthorized callers', async t => {
  const f=fixture(t),store=presenceStore();f.env.ACTMASTER_KV=store.kv;
  for(const path of ['/presence',presencePath(['card-b'])])for(const token of['','forged'])assert.equal((await f.api(path,{token,...(path==='/presence'?{data:{}}:{})})).status,401);
  for(const data of[{userId:B},{uid:B},{memberId:'b'},{handles:['card-b']},{seenAt:Date.now()},{active:true}])assert.equal((await f.api('/presence',{data})).code,'INVALID_FIELDS');
  for(const method of['PUT','DELETE','PATCH'])assert.equal((await f.api('/presence',{method,data:{}})).status,405);
  for(const handles of[[],Array(101).fill('card-b'),['card-b','card-b'],[null],[''],['bad/handle'],['bad\nhandle'],['x'.repeat(181)]])assert.equal((await f.api(presencePath(handles))).code,'INVALID_QUERY');
  for(const path of['/presence','/presence?handles=not-json',presencePath(['card-b'])+'&uid='+B,presencePath(['card-b'])+'&handles=[]','/presence?scope=public'])assert.equal((await f.api(path)).code,'INVALID_QUERY');
  assert.equal((await f.api(presencePath(['card-b']),{data:{}})).code,'INVALID_QUERY','heartbeat POST cannot be used as a batch lookup');
  assert.equal(store.puts.length,0);assert.equal(f.writes.length,0);
  f.env.EXCHANGE_ZONE_ACCESS_MODE='private';assert.equal((await f.api('/presence',{data:{}})).status,403);f.env.EXCHANGE_ZONE_ACCESS_MODE='open';
  f.sql.exec("UPDATE card_contacts SET source_type='private_import' WHERE row_id='card-a'");assert.equal((await f.api('/presence',{data:{}})).code,'OWN_CARD_REQUIRED');
  f.sql.exec("UPDATE card_contacts SET source_type='self_profile' WHERE row_id='card-a'");f.sql.prepare("INSERT INTO user_identity_links VALUES(?,?,'active')").run(OLD,B);
  assert.equal((await f.api('/presence',{token:'old',data:{}})).code,'IDENTITY_CONFLICT');
  assert.equal(store.puts.length,0);
});

test('presence outages remain explicit unknown state and never prevent public cards or ordinary chat', async t => {
  const f=fixture(t);
  for(const kv of[undefined,{get:async()=>{throw Error('KV outage');},put:async()=>{throw Error('429');}}]){
    f.env.ACTMASTER_KV=kv;
    const heartbeat=await f.api('/presence',{data:{}});assert.equal(heartbeat.status,503);assert.equal(heartbeat.code,'PRESENCE_UNAVAILABLE');
    const statuses=await f.api(presencePath(['card-b']));assert.equal(statuses.status,200);assert.equal(statuses.presenceAvailable,false);assert.deepEqual(statuses.items,[{handle:'card-b',online:false,onlineKnown:false}]);
    const page=await f.api('/members?scope=public');assert.equal(page.status,200);assert.equal(page.presenceAvailable,false);assert.ok(page.items.every(row=>!row.online&&!row.onlineKnown));
    assert.equal((await f.api('/members')).status,200);assert.equal((await f.api('/members/card-b/card')).status,200);
  }
  assert.equal(f.writes.length,0);
  assert.equal((await f.api('/threads',{data:{cardHandle:'card-b'}})).success,true,'an optional presence outage does not block an explicit conversation');
});

test('directory matching stays bounded, recovers expired leases and never accepts a stale worker write', async t => {
  const f = fixture(t); await f.api('/matches', { data: {} });
  for (let i = 0; i < 25; i++) {
    const id = 'batch-' + i, uid = 'U' + i.toString(16).padStart(32, '0');
    f.sql.prepare('INSERT INTO users(row_id,line_id,name) VALUES(?,?,?)').run(id, uid, '合成會員');
    f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,company_name,title) VALUES(?,?,'self_profile','合成公司','經理')").run(id, uid);
  }
  f.sql.exec("UPDATE member_chat_match_jobs SET lease_until=1,lease_key='expired'");
  const sizes = [], scorer = async (env, actor, member, candidates) => { sizes.push(candidates.length); return { scores: candidates.map((_, index) => ({ index, score: 50, reason: '合成公司的職務可以商務交流' })) }; };
  assert.equal((await processMemberDirectoryMatches(f.env, scorer)).processed, 20);
  f.sql.exec('UPDATE member_chat_match_jobs SET next_run=0');
  assert.equal((await processMemberDirectoryMatches(f.env, scorer)).processed, 7);
  assert.deepEqual(sizes, [20, 7]);
  // Simulate another worker acquiring the lease after this one's deadline.
  f.sql.exec("DELETE FROM ai_match_pair_cache WHERE intent_hash='member-directory-v1'; UPDATE member_chat_match_jobs SET next_run=0");
  const result = await processMemberDirectoryMatches(f.env, async (...args) => {
    f.sql.exec("UPDATE member_chat_match_jobs SET lease_key='replacement'"); return scorer(...args);
  });
  assert.equal(result.processed, 0); assert.equal(f.sql.prepare('SELECT count(*) n FROM ai_match_pair_cache').get().n, 0);
  assert.equal(f.sql.prepare('SELECT lease_key FROM member_chat_match_jobs').get().lease_key, 'replacement');
});

test('directory AI adapter keeps the existing server model, key and timeout without daily quota reads or writes', async t => {
  const { scoreMemberDirectoryBatch } = await import('../workerbackup.js');
  const calls = [], quota = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(options.headers.Authorization, 'Bearer synthetic-test-key');
    assert.ok(options.signal); calls.push(JSON.parse(options.body));
    return Response.json({ choices: [{ message: { content: '{"scores":[{"index":0,"score":72,"reason":"公司與職務具有業務互補機會"}]}' } }] });
  });
  const env = { OPENAI_API_KEY: 'synthetic-test-key', OPENAI_TEXT_MODEL: 'synthetic-model', ACTMASTER_KV: { get: async (...args) => {quota.push(args);return '1000';}, put: async (...args) => quota.push(args),delete:async()=>{throw Error('must not clear quota');} } };
  const actor = { user: { line_id: A, role: 'user' } };
  assert.equal((await scoreMemberDirectoryBatch(env, actor, { company: '合成甲', title: '經理' }, [{ company: '合成乙', title: '業務' }])).scores[0].score, 72);
  assert.equal(calls[0].model, 'synthetic-model'); assert.equal(calls[0].max_tokens, 3200);
  assert.equal(calls[0].response_format.type,'json_object'); assert.match(calls[0].messages[0].content,/\bJSON\b/i);
  assert.equal(quota.length, 0);
  assert.equal((await scoreMemberDirectoryBatch(env, actor, {company:'合成甲'}, [{company:'合成乙'}])).scores[0].score,72);assert.equal(calls.length,2);assert.equal(quota.length,0);
});

test('attachments list only own valid published coupons; conditional send and retries include coupon identity', async t => {
  const f = fixture(t), coupon = seedChatCoupon(f.sql, A), other = seedChatCoupon(f.sql, B);
  const expired = seedChatCoupon(f.sql, A, { expiry: '2000-01-01' });
  const inactive = seedChatCoupon(f.sql, A, { status: 'inactive' });
  const hidden = seedChatCoupon(f.sql, A, { postStatus: 'hidden' });
  assert.deepEqual((await f.api('/coupons')).items.map(row => row.handle), [coupon]);
  assert.doesNotMatch(JSON.stringify(await f.api('/coupons')), /owner_user_id|author_user_id|U[a-f]{32}/);
  const id = await f.room(), clientId = crypto.randomUUID();
  const data = { body: '我的優惠券', clientId, couponHandle: coupon };
  for (const handle of [other, expired, inactive, hidden, 'exc_' + crypto.randomUUID()]) assert.equal((await f.api(`/threads/${id}/messages`, { data: { ...data, clientId: crypto.randomUUID(), couponHandle: handle } })).success, false);
  const sent = await f.api(`/threads/${id}/messages`, { data }); assert.equal(sent.item.hasCoupon, true);
  assert.equal((await f.api(`/threads/${id}/messages`, { data })).duplicate, true);
  assert.equal((await f.api(`/threads/${id}/messages`, { data: { ...data, couponHandle: '' } })).code, 'RETRY_CONFLICT');
  f.sql.prepare("UPDATE exchange_zone_coupons SET status='inactive' WHERE coupon_handle=?").run(coupon);
  assert.equal((await f.api(`/threads/${id}/messages`, { data })).duplicate, true, 'lost response remains confirmable after coupon removal');
  assert.equal(f.sql.prepare('SELECT count(*) n FROM member_chat_messages').get().n, 1);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM points_ledger').get().n, 0);
  assert.ok(f.writes.some(query => query.includes('INSERT INTO member_chat_messages') && query.includes("c.owner_user_id=?7") && query.includes("p.status='published'")));
});

test('coupon attachment read and explicit redemption are participant scoped, single use, and free', async t => {
  const f = fixture(t), coupon = seedChatCoupon(f.sql, A), id = await f.room();
  const sent = await f.api(`/threads/${id}/messages`, { data: { body: '歡迎使用', clientId: crypto.randomUUID(), couponHandle: coupon } });
  const path = `/threads/${id}/coupon?seq=${sent.item.seq}`;
  assert.equal((await f.api(path, { token: 'c' })).status, 404);
  assert.equal((await f.api(path)).coupon.canRedeem, false);
  assert.equal((await f.api(path, { data: {} })).success, false, 'owner cannot redeem');
  assert.equal((await f.api(path, { token: 'b' })).coupon.canRedeem, true);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM exchange_zone_coupon_redemptions').get().n, 0, 'view is not redemption');
  const aToC = await f.api('/threads', { data: { cardHandle: 'card-c' } });
  assert.equal((await f.api(`/threads/${aToC.id}/coupon?seq=${sent.item.seq}`)).status, 404);
  await f.api(`/threads/${id}/block`, { data: { blocked: true } });
  assert.equal((await f.api(path, { token: 'b', data: {} })).status, 403);
  await f.api(`/threads/${id}/block`, { data: { blocked: false } });
  f.setFail(true); assert.equal((await f.api(path, { token: 'b', data: {} })).success, false); f.setFail(false);
  assert.equal((await f.api(path, { token: 'b', data: {} })).coupon.viewerRedeemed, true);
  assert.equal((await f.api(path, { token: 'b', data: {} })).duplicate, true);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM exchange_zone_coupon_redemptions').get().n, 1);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM points_ledger').get().n, 0);
  f.sql.prepare("UPDATE exchange_zone_posts SET status='archived' WHERE post_handle=(SELECT post_handle FROM exchange_zone_coupons WHERE coupon_handle=?)").run(coupon);
  assert.equal((await f.api(path, { token: 'b' })).status, 404);
});

test('coupon expires after sending; inactive, deleted or expired attachment cannot be redeemed', async t => {
  const f = fixture(t), coupon = seedChatCoupon(f.sql, A), id = await f.room();
  const sent = await f.api(`/threads/${id}/messages`, { data: { body: '優惠', clientId: crypto.randomUUID(), couponHandle: coupon } });
  const path = `/threads/${id}/coupon?seq=${sent.item.seq}`;
  f.sql.prepare("UPDATE exchange_zone_coupons SET expires_at='2000-01-01' WHERE coupon_handle=?").run(coupon);
  assert.equal((await f.api(path, { token: 'b' })).coupon.status, 'expired');
  assert.equal((await f.api(path, { token: 'b', data: {} })).success, false);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM exchange_zone_coupon_redemptions').get().n, 0);
});

test('directory reuses only this viewers authorized, verified-peer historical scores including zero; never recalculates', async t => {
  const f = fixture(t), scan = seedChatScore(f.sql, A, B, { score: 0 });
  seedChatScore(f.sql, C, B, { score: 99 }); seedChatScore(f.sql, A, C, { scope: 'public', score: 100 });
  const original = JSON.stringify(f.sql.prepare('SELECT * FROM ai_match_pair_cache').all());
  const list = await f.api('/members');
  assert.deepEqual(list.items.find(row => row.handle === 'card-b').match, { score: 0, source: 'ai', basis: 'previous' });
  assert.equal(list.items.find(row => row.handle === 'card-c').match, null);
  assert.doesNotMatch(JSON.stringify(list), /reason|requester|peer|scan-|U[a-f]{32}/);
  assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM ai_match_pair_cache').all()), original); assert.equal(f.writes.length, 0);
  f.sql.prepare("UPDATE card_contacts SET scanner_user_id=? WHERE row_id=?").run(C, scan);
  assert.equal((await f.api('/members')).items.find(row => row.handle === 'card-b').match, null, 'lost collection access removes score');
  f.sql.prepare("UPDATE card_contacts SET scanner_user_id=?,line_id='' WHERE row_id=?").run(A, scan);
  assert.equal((await f.api('/members')).items.find(row => row.handle === 'card-b').match, null, 'unclaimed similar-name scans cannot be guessed');
  f.sql.exec('DROP TABLE ai_match_pair_cache');
  assert.equal((await f.api('/members')).items.length, 2, 'missing cache does not hide directory');
});

test('coupon revoked between read and redemption write does not report success or insert a redemption', async t => {
  const f = fixture(t), coupon = seedChatCoupon(f.sql, A), id = await f.room();
  const sent = await f.api(`/threads/${id}/messages`, { data: { body: '優惠', clientId: crypto.randomUUID(), couponHandle: coupon } });
  f.beforeWrite(query => { if (query.includes('INSERT OR IGNORE INTO exchange_zone_coupon_redemptions')) f.sql.prepare("UPDATE exchange_zone_coupons SET status='inactive' WHERE coupon_handle=?").run(coupon); });
  const result = await f.api(`/threads/${id}/coupon?seq=${sent.item.seq}`, { token: 'b', data: {} });
  assert.equal(result.success, false); assert.equal(result.code, 'EXCHANGE_COUPON_NOT_AVAILABLE');
  assert.equal(f.sql.prepare('SELECT count(*) n FROM exchange_zone_coupon_redemptions').get().n, 0);
});

test('directory card preview reads only safe public fields without creating a conversation or writing any data', async t => {
  const f = fixture(t), path = '/members/card-b/card';
  f.sql.exec("UPDATE card_contacts SET email='public@example.com',website='https://example.com',custom_config='{\"buttons\":[{\"label\":\"壞網址\",\"url\":\"javascript:alert(1)\"}]}' WHERE row_id='card-b'");
  const tables = ['users', 'user_identity_links', 'card_contacts', 'member_chat_threads', 'member_chat_messages', 'member_chat_preferences', 'points_ledger'];
  const snapshot = () => JSON.stringify(tables.map(table => f.sql.prepare(`SELECT * FROM ${table}`).all()));
  const before = snapshot(); let kvCalls = 0;
  f.env.ACTMASTER_KV = { get: async () => { kvCalls++; }, put: async () => { kvCalls++; } };
  for (const review of ['passed', 'pending', 'failed', '', null]) {
    f.sql.prepare("UPDATE card_contacts SET ai_review_status=?,pool_eligible=0 WHERE row_id='card-b'").run(review);
    const state = snapshot(), result = await f.api(path);
    assert.equal(result.success, true); assert.equal(result.card.name, '會員b');
    assert.ok(result.card.buttons.some(button => button.url === 'mailto:public@example.com'));
    assert.doesNotMatch(JSON.stringify(result), /javascript|custom_config|row_id|line_id|owner_user_id|U[abc]{32}/);
    assert.equal(snapshot(), state);
  }
  assert.equal((await f.api('/members/card%2Db/card')).card.name, '會員b', 'encoded card IDs are decoded once');
  f.sql.exec("UPDATE card_contacts SET ai_review_status='passed',pool_eligible=1 WHERE row_id='card-b'");
  assert.equal(snapshot(), before); assert.equal(f.writes.length, 0); assert.equal(kvCalls, 0);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM member_chat_threads').get().n, 0);
});

test('directory card preview requires a current eligible member handle and never reveals private or inactive cards', async t => {
  const f = fixture(t), path = '/members/card-b/card';
  f.sql.exec("UPDATE card_contacts SET visibility='private' WHERE row_id='card-b'");
  let unavailable = await f.api(path);
  assert.equal(unavailable.status, 404); assert.equal(unavailable.code, 'CARD_UNAVAILABLE');
  for (const [field, value] of [['source_type','private_import'],['source_type','video_profile'],['archived_at','now'],['merged_into_row_id','merged']]) {
    f.sql.exec("UPDATE card_contacts SET visibility='public',source_type='self_profile',archived_at='',merged_into_row_id='' WHERE row_id='card-b'");
    f.sql.prepare(`UPDATE card_contacts SET ${field}=? WHERE row_id='card-b'`).run(value);
    unavailable = await f.api(path); assert.equal(unavailable.status, 403); assert.equal(unavailable.code, 'MEMBER_UNAVAILABLE');
  }
  f.sql.exec("UPDATE card_contacts SET visibility='public',source_type='self_profile',archived_at='',merged_into_row_id='' WHERE row_id='card-b'");
  f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,visibility,name,updated_at) VALUES(?,?,'self_profile','private',?,'2026-10-25')").run('current-b', B, '私人草稿不能顯示');
  assert.equal((await f.api(path)).status, 403, 'stale directory handles must be refreshed');
  const current = await f.api('/members/current-b/card');
  assert.equal(current.card.name, '會員b', 'a current private draft may point to the latest public version of the same verified member');
  assert.doesNotMatch(JSON.stringify(current), /私人草稿/);
  f.sql.exec("UPDATE card_contacts SET visibility='private' WHERE row_id='card-b'");
  assert.equal((await f.api('/members/current-b/card')).code, 'CARD_UNAVAILABLE');
  assert.equal(f.writes.length, 0);
});

test('directory card preview enforces bilateral blocks, opt-out, self exclusion and current membership', async t => {
  const f = fixture(t), path = '/members/card-b/card';
  assert.equal((await f.api('/members/card-a/card')).status, 403);
  for (const [member, blocked] of [['a', 'b'], ['b', 'a']]) {
    f.sql.prepare('INSERT INTO member_chat_blocks VALUES(?,?,CURRENT_TIMESTAMP)').run(member, blocked);
    const denied = await f.api(path); assert.equal(denied.status, 403); assert.equal(denied.code, 'CONTACT_CLOSED');
    f.sql.exec('DELETE FROM member_chat_blocks');
  }
  f.sql.exec("INSERT INTO member_chat_preferences(member_id,accepting) VALUES('b',0)");
  assert.equal((await f.api(path)).code, 'CONTACT_CLOSED');
  f.sql.exec("UPDATE member_chat_preferences SET accepting=1 WHERE member_id='b'; DELETE FROM users WHERE row_id='b'");
  assert.equal((await f.api(path)).code, 'MEMBER_UNAVAILABLE');
  assert.equal((await f.api(path, { token: 'b' })).code, 'MEMBER_REQUIRED');
  assert.equal((await f.api(path, { token: '' })).status, 401);
  assert.equal(f.writes.length, 0); assert.equal(f.sql.prepare('SELECT count(*) n FROM member_chat_threads').get().n, 0);
});

test('directory card preview follows confirmed canonical identity and rejects ambiguous links', async t => {
  const f = fixture(t), path = '/members/card-a/card';
  f.sql.prepare("INSERT INTO users(row_id,line_id,name,role) VALUES('old-a',?,'歷史帳號','user')").run(OLD);
  f.sql.prepare("UPDATE card_contacts SET line_id=?,profile_user_id=?,owner_user_id=? WHERE row_id='card-a'").run(OLD, OLD, OLD);
  assert.equal((await f.api(path, { token: 'b' })).card.name, '會員a');
  f.sql.exec("INSERT INTO member_chat_preferences(member_id,accepting) VALUES('a',0),('old-a',1)");
  assert.equal((await f.api(path, { token: 'b' })).code, 'CONTACT_CLOSED', 'canonical opt-out cannot be bypassed using an old row');
  f.sql.exec("UPDATE member_chat_preferences SET accepting=1 WHERE member_id='a'");
  f.sql.prepare("INSERT INTO user_identity_links VALUES(?,?,'active')").run(OLD, C);
  assert.equal((await f.api(path, { token: 'b' })).code, 'IDENTITY_CONFLICT');
  assert.equal(f.writes.length, 0);
});

test('directory card preview strictly rejects query fields, unsupported methods and malformed encoded handles', async t => {
  const f = fixture(t), path = '/members/card-b/card';
  for (const query of ['?q=x', '?industry=x', '?rowId=card-c', '?ownOnly=true', '?q=x&q=y']) {
    const result = await f.api(path + query); assert.equal(result.status, 400); assert.equal(result.code, 'INVALID_QUERY');
  }
  assert.equal((await f.api(path, { data: {} })).status, 405);
  assert.equal((await f.api(path, { method: 'DELETE' })).status, 405);
  for (const handle of ['%', '%E0%A4%A', 'card%2Fb', 'card%5Cb', 'card%00b', 'x'.repeat(181), 'x'.repeat(1621)]) {
    const result = await f.api('/members/' + handle + '/card'); assert.equal(result.status, 400); assert.equal(result.code, 'INVALID_MEMBER');
  }
  assert.equal(f.writes.length, 0);
});

test('peer card POP reads public own cards regardless of review and cannot bypass a block or conversation', async t => {
  const f = fixture(t), id = await f.room(), path = `/threads/${id}/card`;
  f.sql.exec("UPDATE card_contacts SET email='public@example.com',website='https://example.com',custom_config='{\"buttons\":[{\"label\":\"壞網址\",\"url\":\"javascript:alert(1)\"}]}' WHERE row_id='card-b'");
  const card = await f.api(path); assert.equal(card.card.name, '會員b');
  assert.ok(card.card.buttons.some(button => button.url === 'mailto:public@example.com'));
  assert.doesNotMatch(JSON.stringify(card), /javascript|row_id|custom_config|U[a-f]{32}/);
  assert.equal((await f.api(path, { token: 'c' })).status, 404);
  assert.equal((await f.api(path, { data: {} })).status, 405);
  for (const review of ['pending', 'failed', '', null]) {
    f.sql.prepare("UPDATE card_contacts SET ai_review_status=? WHERE row_id='card-b'").run(review);
    assert.equal((await f.api(path)).card.name, '會員b');
  }
  for (const [field, value] of [['visibility','private'],['source_type','private_import'],['archived_at','2026-09-24'],['merged_into_row_id','merged-card'],['source_type','video_profile']]) {
    f.sql.prepare(`UPDATE card_contacts SET ${field}=? WHERE row_id='card-b'`).run(value);
    const unavailable = await f.api(path);
    assert.equal(unavailable.status, 404); assert.equal(unavailable.error, '對方目前沒有可查看的公開名片');
    f.sql.exec("UPDATE card_contacts SET visibility='public',ai_review_status='passed',source_type='self_profile',archived_at='',merged_into_row_id='' WHERE row_id='card-b'");
  }
  await f.api(`/threads/${id}/block`, { token: 'b', data: { blocked: true } });
  assert.equal((await f.api(path)).status, 403);
});

test('peer card POP selects the latest public version ahead of newer private, archived or merged versions', async t => {
  const f = fixture(t), id = await f.room(), path = `/threads/${id}/card`;
  f.sql.exec("UPDATE card_contacts SET name='公開待審標準版',ai_review_status='pending',pool_eligible=0 WHERE row_id='card-b'");
  const add = f.sql.prepare(`INSERT INTO card_contacts(row_id,line_id,profile_user_id,owner_user_id,source_type,visibility,ai_review_status,name,updated_at,archived_at,merged_into_row_id)
    VALUES(?,?,?,?,'self_profile',?,?,?,?,?,?)`);
  add.run('new-private', B, B, B, 'private', 'pending', '私人方版不能外洩', '2026-10-25 12:00:00', '', '');
  add.run('new-archived', B, B, B, 'public', 'passed', '封存不能顯示', '2026-10-25 13:00:00', 'archived', '');
  add.run('new-merged', B, B, B, 'public', 'passed', '合併不能顯示', '2026-10-25 14:00:00', '', 'merged');
  const before = JSON.stringify(['users', 'user_identity_links', 'card_contacts', 'member_chat_messages', 'points_ledger'].map(table => f.sql.prepare(`SELECT * FROM ${table}`).all()));
  const writes = f.writes.length;
  const result = await f.api(path);
  assert.equal(result.card.name, '公開待審標準版');
  assert.doesNotMatch(JSON.stringify(result), /私人方版|封存不能|合併不能|avatar_line_id|line_id|row_id|ai_review_status|U[abc]{32}/);
  assert.equal(JSON.stringify(['users', 'user_identity_links', 'card_contacts', 'member_chat_messages', 'points_ledger'].map(table => f.sql.prepare(`SELECT * FROM ${table}`).all())), before);
  assert.equal(f.writes.length, writes, 'viewing a public card never writes');
  add.run('public-a', B, B, B, 'public', 'pending', '較新公開甲', '2026-10-24 10:00:00', '', '');
  add.run('public-z', B, B, B, 'public', 'failed', '較新公開乙', '2026-10-24 10:00:00', '', '');
  assert.equal((await f.api(path)).card.name, '較新公開乙', 'public ties retain row_id ordering');
  f.sql.exec("UPDATE card_contacts SET visibility='private' WHERE row_id IN ('card-b','public-a','public-z')");
  const unavailable = await f.api(path);
  assert.equal(unavailable.status, 404); assert.equal(unavailable.code, 'CARD_UNAVAILABLE');
  assert.doesNotMatch(JSON.stringify(unavailable), /私人方版|封存不能|合併不能/);
});

test('historically expired published posts remain readable; hidden/archive still unavailable', async t => {
  const f = fixture(t), coupon = seedChatCoupon(f.sql, A), actor = { userId: A, role: 'user' };
  const { post_handle: postHandle } = f.sql.prepare('SELECT post_handle FROM exchange_zone_coupons WHERE coupon_handle=?').get(coupon);
  const result = await ExchangeZoneModule.list({}, f.env, actor);
  assert.equal(result.posts.length, 1); assert.equal(result.access.publishDays, 0);
  assert.equal((await ExchangeZoneModule.get({ postHandle }, f.env, actor)).success, true);
  for (const state of ['hidden','archived','draft']) {
    f.sql.prepare('UPDATE exchange_zone_posts SET status=? WHERE post_handle=?').run(state, postHandle);
    assert.equal((await ExchangeZoneModule.list({}, f.env, actor)).posts.length, 0);
    assert.equal((await ExchangeZoneModule.get({ postHandle }, f.env, actor)).success, false);
  }
});

test('legacy exchange contact query follows published status rather than the old seven-day deadline', t => {
  const f = fixture(t), coupon = seedChatCoupon(f.sql, A);
  const source = readFileSync(new URL('../workerbackup.js', import.meta.url), 'utf8');
  const query = source.match(/if \(exchangePostHandle\) \{\s+const exchangePost = await D1ReadModule.first\(env, `([\s\S]*?)`/)[1];
  const { post_handle: handle } = f.sql.prepare('SELECT post_handle FROM exchange_zone_coupons WHERE coupon_handle=?').get(coupon);
  assert.equal(f.sql.prepare(query).get(handle).author_user_id, A);
  for (const status of ['hidden', 'archived', 'draft']) {
    f.sql.prepare('UPDATE exchange_zone_posts SET status=? WHERE post_handle=?').run(status, handle);
    assert.equal(f.sql.prepare(query).get(handle), undefined);
  }
});

test('routing is isolated; LINE auth, registration, own card and exchange access fail closed', async t => {
  const f = fixture(t);
  assert.equal(await handleMemberChat(new Request('https://chat.test/other'), {}), null);
  assert.equal((await f.api('/me', { token: '' })).status, 401);
  assert.equal((await f.api('/me', { token: 'fake' })).status, 401);
  f.setAuth(503); assert.equal((await f.api('/me')).status, 503); f.setAuth(200);
  assert.equal((await f.api('/me?userId=' + B)).status, 400);
  f.env.EXCHANGE_ZONE_ACCESS_MODE = 'private'; assert.equal((await f.api('/me')).status, 403); f.env.EXCHANGE_ZONE_ACCESS_MODE = 'open';
  f.sql.exec("UPDATE users SET phone='' WHERE row_id='a'"); assert.equal((await f.api('/me')).success, true);
  f.sql.exec("UPDATE users SET phone='09' WHERE row_id='a'; UPDATE card_contacts SET source_type='ocr_scan' WHERE row_id='card-a'");
  assert.equal((await f.api('/me')).code, 'OWN_CARD_REQUIRED'); assert.equal(f.writes.length, 0);
});
test('directory accepts own cards regardless of public pool; collectors and inactive cards stay excluded', async t => {
  const f = fixture(t); const list = await f.api('/members'); assert.equal(list.items.length, 2);
  assert.doesNotMatch(JSON.stringify(list), /090000|U[abc][abc]{31}|network-|phone|sender_id/);
  assert.equal((await f.api('/members?q=不存在')).items.length, 0);
  for (const [column, value] of [['visibility', 'private'], ['ai_review_status', 'pending'], ['ai_review_status', 'failed'], ['pool_eligible', 0]]) {
    f.sql.prepare(`UPDATE card_contacts SET ${column}=? WHERE row_id='card-b'`).run(value);
    assert.equal((await f.api('/members')).items.length, 2);
    assert.equal((await f.api('/threads', { data: { cardHandle: 'card-b' } })).success, true);
  }
  for (const [column, value] of [['source_type', 'ocr_scan'], ['archived_at', '2026-09-24'], ['merged_into_row_id', 'card-other']]) {
    f.sql.prepare(`UPDATE card_contacts SET ${column}=? WHERE row_id='card-b'`).run(value);
    assert.equal((await f.api('/members')).items.length, 1);
    assert.equal((await f.api('/threads', { data: { cardHandle: 'card-b' } })).status, 403);
    f.sql.exec("UPDATE card_contacts SET source_type='self_profile',archived_at='',merged_into_row_id='' WHERE row_id='card-b'");
  }
  assert.equal((await f.api('/threads', { data: { cardHandle: 'card-a' } })).code, 'SELF_CHAT');
});
test('English and account names are searchable, ignoring case and spaces, without changing cards or requiring phone', async t => {
  const f = fixture(t);
  f.sql.exec("UPDATE card_contacts SET visibility='private',ai_review_status='pending',pool_eligible=0,english_name='Tony Fang' WHERE row_id='card-b'; UPDATE users SET name='LINE 別名',phone='' WHERE row_id='b'");
  const original = JSON.stringify(f.sql.prepare('SELECT * FROM card_contacts ORDER BY row_id').all());
  for (const query of ['TONYFANG', 'tony fang', '  TonyFang  ', 'LINE別名', '測試公司', '業務']) {
    const result = await f.api('/members?q=' + encodeURIComponent(query));
    assert.equal(result.status, 200); assert.ok(result.items.some(row => row.handle === 'card-b'), query);
    assert.doesNotMatch(JSON.stringify(result), /english_name|line_id|profile_user_id|phone|visibility|pool_eligible/);
  }
  assert.equal((await f.api('/me', { token: 'b' })).success, true);
  const id = await f.room(); assert.equal((await f.send(id)).success, true);
  assert.equal((await f.send(id, '收到', 'b')).success, true, 'private chat allows the owner of an unreviewed active card to reply');
  assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM card_contacts ORDER BY row_id').all()), original);
  f.sql.exec("UPDATE card_contacts SET name='' WHERE row_id='card-b'");
  assert.equal((await f.api('/members?q=tonyfang')).items[0].name, 'Tony Fang');
  f.sql.exec("UPDATE card_contacts SET english_name='' WHERE row_id='card-b'");
  assert.equal((await f.api('/members?q=LINE別名')).items[0].name, 'LINE 別名');
  await f.api('/preferences', { token: 'b', data: { accepting: false } });
  assert.equal((await f.api('/members?q=LINE別名')).items.length, 0);
  await f.api('/preferences', { token: 'b', data: { accepting: true } });
  await f.api(`/threads/${id}/block`, { token: 'b', data: { blocked: true } });
  assert.equal((await f.api('/members?q=LINE別名')).items.length, 0);
});
test('directory chooses one current own card and paginates the expanded member pool', async t => {
  const f = fixture(t);
  f.sql.exec(`INSERT INTO card_contacts(row_id,line_id,source_type,visibility,pool_eligible,ai_review_status,name,english_name,updated_at) VALUES('card-b-new','${B}','self_profile','private',0,'pending','新名片','Tony Fang','2026-09-25');`);
  assert.deepEqual((await f.api('/members?q=tonyfang')).items.map(row => row.handle), ['card-b-new']);
  assert.equal((await f.api('/members')).items.filter(row => row.handle.startsWith('card-b')).length, 1);
  f.sql.exec("UPDATE card_contacts SET archived_at='2026-09-26' WHERE row_id='card-b-new'");
  assert.equal((await f.api('/members?q=tonyfang')).items.length, 0);
  f.sql.exec("DELETE FROM card_contacts WHERE row_id='card-c'");
  assert.equal((await f.api('/members')).items.length, 1);
  assert.equal((await f.api('/me', { token: 'c' })).code, 'OWN_CARD_REQUIRED');
  for (let i = 0; i < 35; i++) {
    const uid = 'U' + i.toString(16).padStart(32, '0'), id = 'sample-' + i.toString().padStart(2, '0');
    f.sql.prepare('INSERT INTO users(row_id,line_id,name,phone) VALUES(?,?,?,?)').run(id, uid, '測試會員', '');
    f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,visibility,pool_eligible,ai_review_status,name,updated_at) VALUES(?,?,'self_profile','private',0,'pending','測試會員','2026-09-24')").run(id, uid);
  }
  const first = await f.api('/members'), second = await f.api('/members?after=' + first.next);
  assert.equal(first.items.length, 30); assert.equal(second.items.length, 6); assert.equal(second.next, '');
  assert.equal(new Set([...first.items, ...second.items].map(row => row.handle)).size, 36);
});
test('industry filter uses existing primary/secondary classification, tags and safe legacy fallback, without writes', async t => {
  const f = fixture(t);
  const update = (config, tags = '', company = '咖啡食品公司') => f.sql.prepare("UPDATE card_contacts SET custom_config=?,tags=?,company_name=?,english_name='Tony Fang' WHERE row_id='card-b'").run(typeof config === 'string' ? config : JSON.stringify(config), tags, company);
  const found = async (industry, q = '') => {
    const result = await f.api('/members?' + new URLSearchParams({ industry, q }));
    assert.equal(result.status, 200, JSON.stringify(result));
    assert.deepEqual(result.industries, CHAT_INDUSTRIES);
    assert.doesNotMatch(JSON.stringify(result.items), /custom_config|tags|services|line_id|phone/);
    return result.items.some(row => row.handle === 'card-b');
  };
  update({ industryClassification: { primary: '科技資訊', secondary: ['教育培訓', '金融保險'] } }, '餐飲食品');
  assert.equal(await found('科技資訊', 'TONYFANG'), true);
  assert.equal(await found('教育培訓'), true); assert.equal(await found('金融保險'), true);
  assert.equal(await found('餐飲食品'), false, 'manual classification overrides older tags/company keywords');
  assert.equal(await found('科技資訊', '不存在'), false);
  update({ industryClassification: { primary: '待分類', secondary: ' 教育培訓、金融保險 ' } });
  assert.equal(await found('待分類'), true); assert.equal(await found('教育培訓'), true); assert.equal(await found('餐飲食品'), false);
  for (const tags of ['科技資訊, 教育培訓，金融保險|餐飲食品', '["科技資訊","教育培訓"]']) {
    update('{broken', tags); assert.equal(await found('科技資訊'), true); assert.equal(await found('教育培訓'), true);
  }
  update('{}', '科技資訊', '健康診所'); assert.equal(await found('健康醫療'), false, 'explicit industry tag beats inferred keyword');
  update('{broken', 'VIP'); assert.equal(await found('餐飲食品'), true, 'legacy fallback is read-only');
  update('null', '', '無分類名稱'); assert.equal(await found('其他行業'), true);
  for (const industry of ["' OR 1=1 --", '金融', 'x'.repeat(100)]) assert.equal((await f.api('/members?' + new URLSearchParams({ industry }))).status, 400);
  assert.equal((await f.api('/members?industry=科技資訊&industry=餐飲食品')).status, 400);
  const original = JSON.stringify(f.sql.prepare('SELECT * FROM card_contacts ORDER BY row_id').all());
  await found(''); await found('其他行業');
  assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM card_contacts ORDER BY row_id').all()), original);
  assert.equal(f.writes.length, 0);
});

test('industry options and inferred fallback stay aligned with existing card-folder rules', async t => {
  const f = fixture(t), source = readFileSync(new URL('../js/modules/a-kaffit-card-scanner-adapter.js', import.meta.url), 'utf8');
  const rules = [...source.slice(source.indexOf('const INDUSTRY_RULES'), source.indexOf('let scanState')).matchAll(/\['([^']+)',\/([^/]+)\/i\]/g)].map(([, label, pattern]) => [label, pattern]);
  assert.equal(rules.length, 14);
  assert.deepEqual(CHAT_INDUSTRIES, [...rules.map(([label]) => label), '其他行業', '待分類']);
  for (const [, pattern] of rules) for (const word of pattern.split('|')) {
    const expected = rules.find(([, rule]) => new RegExp(rule, 'i').test(word))[0];
    f.sql.prepare("UPDATE card_contacts SET company_name='',title='',services=? WHERE row_id='card-b'").run(word);
    const result = f.sql.prepare(`SELECT row_id FROM card_contacts c WHERE c.row_id=?1 AND ?2='' AND ?3='' AND ${CHAT_INDUSTRY_FILTER}`).all('card-b', '', '', expected);
    assert.equal(result.length, 1, word + ' => ' + expected);
  }
});

test('industry AND text filter precedes pagination and preserves latest own-card/contact boundaries', async t => {
  const f = fixture(t);
  for (let i = 0; i < 66; i++) {
    const id = 'sample-' + String(i).padStart(2, '0'), uid = 'U' + i.toString(16).padStart(32, '0');
    f.sql.prepare('INSERT INTO users(row_id,line_id,name) VALUES(?,?,?)').run(id, uid, '測試會員');
    f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,name,tags,updated_at) VALUES(?,?,'self_profile','篩選會員',?,'2026-09-24')").run(id, uid, i % 2 ? '餐飲食品' : '科技資訊');
  }
  const query = new URLSearchParams({ industry: '科技資訊', q: '篩選會員' });
  const first = await f.api('/members?' + query); query.set('after', first.next);
  const second = await f.api('/members?' + query);
  assert.equal(first.items.length, 30); assert.equal(second.items.length, 3); assert.equal(second.next, '');
  assert.equal(new Set([...first.items, ...second.items].map(row => row.handle)).size, 33);
  f.sql.exec("UPDATE card_contacts SET tags='科技資訊' WHERE row_id IN ('card-a','card-b')");
  f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,name,tags,updated_at) VALUES('card-b-new',?,'self_profile','新名片','金融保險','2026-09-25')").run(B);
  const tech = await f.api('/members?industry=科技資訊');
  assert.ok(!tech.items.some(row => ['card-a', 'card-b'].includes(row.handle)), 'no self or older classified card');
  assert.deepEqual((await f.api('/members?industry=金融保險')).items.map(row => row.handle), ['card-b-new']);
  await f.api('/preferences', { token: 'b', data: { accepting: false } });
  assert.equal((await f.api('/members?industry=金融保險')).items.length, 0);
  await f.api('/preferences', { token: 'b', data: { accepting: true } });
  const room = await f.room(); await f.api(`/threads/${room}/block`, { token: 'b', data: { blocked: true } });
  assert.equal((await f.api('/members?industry=金融保險')).items.length, 0);
});

test('paired conversation, reciprocal replies, legacy identity, unique retried messages', async t => {
  const f = fixture(t), id = await f.room();
  assert.equal((await f.api('/threads', { token: 'b', data: { cardHandle: 'card-a' } })).id, id);
  assert.equal((await f.api('/threads', { token: 'old', data: { cardHandle: 'card-b' } })).id, id);
  const key = crypto.randomUUID(); const sent = await f.send(id, '你好 👋', 'a', key);
  assert.equal(sent.success, true); assert.equal((await f.send(id, '你好 👋', 'old', key)).item.seq, sent.item.seq);
  assert.equal((await f.send(id, '改過內容', 'a', key)).status, 409);
  await f.send(id, '你好，收到', 'b');
  const a = await f.api(`/threads/${id}/messages`), b = await f.api(`/threads/${id}/messages`, { token: 'b' });
  assert.deepEqual(a.items.map(row => row.mine), [true, false]); assert.deepEqual(b.items.map(row => row.mine), [false, true]);
  assert.equal((await f.api('/threads')).items[0].unread, 1);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM member_chat_threads').get().n, 1);
  assert.doesNotMatch(JSON.stringify(a), /sender_id|member_a|U[ab]{32}/);
});
test('persisted old and new member rows use the confirmed new account without rewriting member data', async t => {
  const f = fixture(t);
  f.sql.prepare('INSERT INTO users(row_id,line_id,name,phone) VALUES(?,?,?,?)').run('old-row', OLD, '歷史會員', '');
  f.sql.prepare("UPDATE card_contacts SET line_id=?,profile_user_id=?,owner_user_id=? WHERE row_id='card-a'").run(OLD, OLD, OLD);
  const snapshot = () => JSON.stringify(['users', 'user_identity_links', 'card_contacts'].map(table => f.sql.prepare(`SELECT * FROM ${table}`).all()));
  const before = snapshot();
  for (const token of ['a', 'old']) {
    assert.equal((await f.api('/me', { token })).success, true);
    const list = await f.api('/members', { token });
    assert.equal(list.success, true); assert.ok(!list.items.some(row => row.handle === 'card-a'));
  }
  const found = await f.api('/members?q=' + encodeURIComponent('會員a'), { token: 'b' });
  assert.deepEqual(found.items.map(row => row.handle), ['card-a']);
  const opened = await f.api('/threads', { token: 'b', data: { cardHandle: 'card-a' } });
  assert.equal(opened.success, true, JSON.stringify(opened));
  const id = opened.id;
  assert.equal(await f.room(), id);
  assert.equal((await f.api('/threads', { token: 'old', data: { cardHandle: 'card-b' } })).id, id);
  const key = crypto.randomUUID(), sent = await f.send(id, '新舊登入同一對話', 'old', key);
  assert.equal(sent.success, true);
  assert.equal((await f.send(id, '新舊登入同一對話', 'a', key)).item.seq, sent.item.seq);
  assert.equal(f.sql.prepare('SELECT sender_id FROM member_chat_messages').get().sender_id, 'a');
  assert.equal((await f.api(`/threads/${id}/messages`, { token: 'c' })).status, 404);
  await f.api('/preferences', { token: 'old', data: { accepting: false } });
  assert.equal((await f.api('/me')).accepting, false);
  assert.equal((await f.api('/members?q=' + encodeURIComponent('會員a'), { token: 'b' })).items.length, 0);
  await f.api('/preferences', { data: { accepting: true } });
  await f.api(`/threads/${id}/block`, { token: 'old', data: { blocked: true } });
  assert.equal((await f.send(id, '不可傳送', 'b')).success, false);
  assert.equal((await f.api('/members?q=' + encodeURIComponent('會員a'), { token: 'b' })).items.length, 0);
  assert.equal(snapshot(), before);
});

test('unconfirmed aliases are ignored; inactive and ambiguous LINE links grant no access', async t => {
  const f = fixture(t);
  f.sql.prepare('INSERT INTO users(row_id,line_id,name,phone) VALUES(?,?,?,?)').run('old-row', OLD, '歷史會員', '');
  const id = await f.room();
  f.sql.exec("UPDATE user_identity_links SET status='replaced'");
  assert.equal((await f.api('/me')).success, true);
  assert.equal((await f.api('/me', { token: 'old' })).code, 'OWN_CARD_REQUIRED');
  f.sql.prepare("INSERT INTO card_contacts(row_id,line_id,source_type,name,updated_at) VALUES('own-old',?,'self_profile','歷史本人','2026-09-24')").run(OLD);
  assert.equal((await f.api(`/threads/${id}/messages`, { token: 'old' })).status, 404);
  f.sql.exec("UPDATE user_identity_links SET status='active'");
  f.sql.prepare("UPDATE users SET point_line_id=? WHERE row_id='c'").run(OLD);
  assert.equal((await f.api('/me')).success, true);
  assert.equal((await f.api(`/threads/${id}/messages`, { token: 'c' })).status, 404);
  f.sql.exec("UPDATE users SET point_line_id='' WHERE row_id='c'");
  f.sql.prepare("INSERT INTO user_identity_links VALUES(?,?,'active')").run(C, A);
  assert.equal((await f.api('/me')).code, 'IDENTITY_CONFLICT');
});

test('separate LINE logins sharing a points UID stay searchable and cannot access each others chats', async t => {
  const f = fixture(t), otherOld = 'U' + 'e'.repeat(32);
  f.sql.prepare("UPDATE users SET point_line_id=? WHERE row_id IN('a','c')").run(A);
  f.sql.prepare("INSERT INTO user_identity_links VALUES(?,?,'active')").run(otherOld, C);
  const snapshot = () => JSON.stringify(['users', 'user_identity_links', 'card_contacts'].map(table => f.sql.prepare(`SELECT * FROM ${table}`).all()));
  const before = snapshot();
  for (const token of ['a', 'old', 'b', 'c']) assert.equal((await f.api('/me', { token })).success, true, token);
  await f.api('/preferences', { token: 'c', data: { accepting: false } });
  assert.equal((await f.api('/me')).accepting, true);
  const list = await f.api('/members?q=' + encodeURIComponent('會員a'), { token: 'b' });
  assert.deepEqual(list.items.map(item => item.handle), ['card-a']);
  assert.ok(!(await f.api('/members')).items.some(item => item.handle === 'card-a'));
  const opened = await f.api('/threads', { token: 'b', data: { cardHandle: 'card-a' } });
  assert.equal(opened.success, true, JSON.stringify(opened));
  const sent = await f.send(opened.id, '只給本人', 'b'); assert.equal(sent.success, true);
  assert.equal((await f.api(`/threads/${opened.id}/messages`, { token: 'a' })).items.length, 1);
  for (const [suffix, data] of [['messages', undefined], ['messages', { body: '冒用', clientId: crypto.randomUUID() }], ['read', { through: sent.item.seq }], ['block', { blocked: true }], ['report', { seq: sent.item.seq, reason: 'x' }]]) {
    assert.equal((await f.api(`/threads/${opened.id}/${suffix}`, { token: 'c', data })).status, 404);
  }
  await f.api(`/threads/${opened.id}/block`, { token: 'old', data: { blocked: true } });
  assert.equal((await f.send(opened.id, '封鎖不能繞過', 'b')).success, false);
  assert.equal((await f.api('/members?q=' + encodeURIComponent('會員a'), { token: 'b' })).items.length, 0);
  assert.equal(snapshot(), before);
});

test('points and bare legacy aliases never grant registration or ownership of someone elses card', async t => {
  const f = fixture(t);
  f.sql.exec('DELETE FROM user_identity_links');
  for (const column of ['point_line_id', 'legacy_line_id']) {
    f.sql.prepare(`UPDATE users SET ${column}=? WHERE row_id='a'`).run(OLD);
    assert.equal((await f.api('/me', { token: 'old' })).code, 'MEMBER_REQUIRED');
    f.sql.exec(`UPDATE users SET ${column}='' WHERE row_id='a'`);
  }
  f.sql.prepare("UPDATE users SET point_line_id=?,legacy_line_id=? WHERE row_id='c'").run(A, A);
  f.sql.exec("DELETE FROM card_contacts WHERE row_id='card-c'");
  assert.equal((await f.api('/me', { token: 'c' })).code, 'OWN_CARD_REQUIRED');
  assert.deepEqual((await f.api('/members?q=' + encodeURIComponent('會員a'), { token: 'b' })).items.map(item => item.handle), ['card-a']);
  assert.equal(f.writes.length, 0);
});

test('confirmed LINE links support old row card ownership with or without the new member row', async t => {
  const f = fixture(t);
  f.sql.prepare('INSERT INTO users(row_id,line_id,name,phone) VALUES(?,?,?,?)').run('old-row', OLD, '歷史會員', '');
  f.sql.exec("UPDATE users SET legacy_line_id='',point_line_id=''; UPDATE card_contacts SET profile_user_id='old-row',line_id='',owner_user_id='' WHERE row_id='card-a'");
  const check = async () => {
    assert.equal((await f.api('/me')).success, true);
    assert.equal((await f.api('/me', { token: 'old' })).success, true);
    assert.deepEqual((await f.api('/members?q=' + encodeURIComponent('會員a'), { token: 'b' })).items.map(item => item.handle), ['card-a']);
    assert.equal((await f.api('/threads', { token: 'b', data: { cardHandle: 'card-a' } })).success, true);
    assert.ok(!(await f.api('/members')).items.some(item => item.handle === 'card-a'));
  };
  await check();
  f.sql.exec("DELETE FROM users WHERE row_id='a'");
  f.sql.prepare("UPDATE card_contacts SET profile_user_id=? WHERE row_id='card-a'").run(A);
  await check();
});

test('a genuinely missing member remains denied without inventing registration', async t => {
  const f = fixture(t); f.sql.exec("DELETE FROM users WHERE row_id='b'");
  const result = await f.api('/me', { token: 'b' });
  assert.equal(result.status, 403); assert.equal(result.code, 'MEMBER_REQUIRED');
  assert.equal(f.writes.length, 0);
});

test('third user including admin cannot read/send/read-mark/block/report another pair', async t => {
  const f = fixture(t), id = await f.room(); const sent = await f.send(id);
  assert.equal((await f.api('/threads', { token: 'c' })).items.length, 0);
  for (const [suffix, data] of [['messages', undefined], ['messages', { body: 'hack', clientId: crypto.randomUUID() }], ['read', { through: sent.item.seq }], ['block', { blocked: true }], ['report', { seq: sent.item.seq, reason: 'x' }]]) {
    assert.equal((await f.api(`/threads/${id}/${suffix}`, { token: 'c', data })).status, 404);
  }
  assert.equal(f.sql.prepare('SELECT count(*) n FROM member_chat_messages').get().n, 1);
});
test('read receipts are bounded to displayed messages and never cover future inserts', async t => {
  const f = fixture(t), id = await f.room(), one = await f.send(id), two = await f.send(id, '第二則');
  assert.equal((await f.api(`/threads/${id}/read`, { token: 'b', data: { through: one.item.seq } })).success, true);
  assert.equal((await f.api('/threads', { token: 'b' })).items[0].unread, 1);
  const result = await f.api(`/threads/${id}/messages`); assert.equal(result.lastRead, one.item.seq);
  assert.equal(result.items[1].read, false);
  assert.equal((await f.api(`/threads/${id}/read`, { token: 'b', data: { through: two.item.seq + 100 } })).status, 400);
});
test('opt-out blocks new contact, existing dialogue remains; bilateral blocking always stops sending', async t => {
  const f = fixture(t);
  await f.api('/preferences', { token: 'b', data: { accepting: false } });
  assert.equal((await f.api('/members')).items.length, 1);
  assert.equal((await f.api('/threads', { data: { cardHandle: 'card-b' } })).status, 403);
  await f.api('/preferences', { token: 'b', data: { accepting: true } }); const id = await f.room(); await f.send(id);
  await f.api('/preferences', { token: 'b', data: { accepting: false } }); assert.equal((await f.send(id, '既有對話')).success, true);
  await f.api(`/threads/${id}/block`, { token: 'b', data: { blocked: true } });
  assert.equal((await f.send(id, '不能收到')).success, false); assert.equal((await f.send(id, '不能寄出', 'b')).success, false);
  assert.equal((await f.api(`/threads/${id}/messages`, { token: 'b' })).blockedByMe, true);
  await f.api(`/threads/${id}/block`, { token: 'b', data: { blocked: false } }); assert.equal((await f.send(id, '解除')).success, true);
});
test('closing new contact after empty thread creation prevents first send', async t => {
  const f = fixture(t), id = await f.room(); await f.api('/preferences', { token: 'b', data: { accepting: false } });
  assert.equal((await f.send(id)).success, false);
});
test('real SQL keyset pagination and incremental updates do not leak or duplicate', async t => {
  const f = fixture(t), id = await f.room();
  for (let i = 0; i < 65; i++) f.sql.prepare('INSERT INTO member_chat_messages(thread_id,sender_id,client_id,body) VALUES(?,?,?,?)').run(id, 'b', crypto.randomUUID(), '訊息' + i);
  const first = await f.api(`/threads/${id}/messages`); assert.equal(first.items.length, 30); assert.equal(first.more, true);
  const older = await f.api(`/threads/${id}/messages?before=${first.items[0].seq}`); assert.equal(older.items.length, 30);
  assert.equal(new Set([...first.items, ...older.items].map(row => row.seq)).size, 60);
  const sent = await f.send(id, '新訊息'); const newer = await f.api(`/threads/${id}/messages?after=${first.items.at(-1).seq}`);
  assert.deepEqual(newer.items.map(row => row.seq), [sent.item.seq]);
  assert.equal((await f.api(`/threads/${id}/messages?after=1&before=2`)).status, 400);
});
test('validation, rate limit, fail-safe persistence and scoped reports', async t => {
  const f = fixture(t), id = await f.room();
  assert.equal((await f.send(id, 'x'.repeat(2001))).status, 400);
  assert.equal((await f.api(`/threads/${id}/messages`, { data: { body: 'x', clientId: crypto.randomUUID(), senderId: 'b' } })).status, 400);
  const sent = await f.send(id, '<script>unsafe</script>');
  assert.equal((await f.api(`/threads/${id}/report`, { token: 'b', data: { seq: sent.item.seq, reason: '騷擾' } })).success, true);
  await f.api(`/threads/${id}/report`, { token: 'b', data: { seq: sent.item.seq, reason: '重送' } });
  assert.equal(f.sql.prepare('SELECT count(*) n FROM member_chat_reports').get().n, 1);
  assert.equal((await f.api(`/threads/${id}/report`, { data: { seq: sent.item.seq, reason: '不能檢舉自己' } })).status, 404);
  for (let i = 0; i < 19; i++) assert.equal((await f.send(id, '正常訊息' + i)).success, true);
  assert.equal((await f.send(id, '太快')).status, 429);
  f.setFail(true); const failed = await f.send(id, '不能假成功', 'b'); assert.equal(failed.status, 503); assert.doesNotMatch(JSON.stringify(failed), /private database exception/);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM inbox_items').get().n, 0); assert.equal(f.sql.prepare('SELECT count(*) n FROM points_ledger').get().n, 0);
});
test('migration is additive and repeatable; ambiguity and missing schema fail closed', async t => {
  const f = fixture(t); f.sql.exec(f.migration);
  const before = JSON.stringify(f.sql.prepare('SELECT * FROM users').all());
  f.sql.exec(f.migration); assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM users').all()), before);
  f.sql.exec(`UPDATE users SET legacy_line_id='${A}' WHERE row_id='c'`);
  assert.equal((await f.api('/me')).success, true); // An unrelated legacy field is not login authority.
  f.sql.exec("UPDATE users SET legacy_line_id='' WHERE row_id='c'; DROP TABLE member_chat_preferences");
  assert.equal((await f.api('/me')).status, 503);
});

test('notifications require explicit opt-in and an OA-verified current login, never a points alias', async t => {
  const f = fixture(t), id = await f.room();
  assert.equal((await f.api('/me')).notifications, false);
  await f.send(id); assert.equal(f.sql.prepare('SELECT count(*) n FROM member_chat_notification_jobs').get().n, 0);
  assert.equal((await f.api('/notifications', { token: '', data: { enabled: true } })).status, 401);
  assert.equal((await f.api('/notifications', { data: { enabled: true, line_id: B } })).status, 400);
  assert.equal((await f.api('/notifications', { data: { enabled: true } })).status, 503);
  f.env.LINE_CHANNEL_ACCESS_TOKEN = 'test-bot-token'; f.setBot(404);
  assert.equal((await f.enable()).code, 'FOLLOW_REQUIRED');
  f.setBot(503); assert.equal((await f.enable()).status, 503); f.setBot(200);
  f.sql.exec(`UPDATE users SET point_line_id='${C}',legacy_line_id='${C}' WHERE row_id='b'`);
  assert.equal((await f.enable()).notifications, true);
  assert.equal(f.botLookups.at(-1), B);
  assert.equal(f.sql.prepare('SELECT line_id FROM member_chat_notifications WHERE member_id=?').get('b').line_id, B);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM member_chat_notification_jobs').get().n, 0, 'no historical backlog');
  const first = await f.send(id, 'new message'); assert.equal(first.success, true);
  const key = crypto.randomUUID(); await f.send(id, 'retry', 'a', key); await f.send(id, 'retry', 'a', key);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM member_chat_notification_jobs').get().n, 1);
  delete f.env.LINE_CHANNEL_ACCESS_TOKEN;
  assert.equal((await f.api('/notifications', { token: 'b', data: { enabled: false } })).notifications, false);
  assert.equal(f.sql.prepare('SELECT status FROM member_chat_notification_jobs').get().status, 'cancelled');
});

test('durable outbox survives closed pages, coalesces and pushes only a generic LINE reminder', async t => {
  const f = fixture(t), id = await f.room(); await f.enable();
  await f.send(id, 'private telephone 0912345678'); await f.send(id, 'private second body');
  await f.drain(); assert.equal(f.pushes.length, 0, 'buffer period');
  f.due(); await Promise.all([f.drain(), f.drain()]);
  assert.equal(f.pushes.length, 1); const push = f.pushes[0];
  assert.equal(push.body.to, B); assert.equal(push.body.notificationDisabled, false);
  assert.match(push.key, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
  assert.doesNotMatch(JSON.stringify(push.body.messages), /private|091234|甲|乙|line_id/);
  assert.equal(push.body.messages[0].template.actions[0].uri, `https://liff.line.me/1660923784-vViMTZ1y?memberChat=${id}`);
  await f.send(id, 'third within same window'); f.due(); await f.drain(); assert.equal(f.pushes.length, 1);
  assert.equal((await f.api(`/threads/${id}/messages`, { token: 'c' })).status, 404, 'URL does not grant access');
});

test('read, disabled notification, bilateral blocks, removed card and identity conflict suppress pending push', async t => {
  for (const mode of ['read', 'off', 'block-a', 'block-b', 'card', 'identity', 'access']) {
    const f = fixture(t), id = await f.room(); await f.enable(); const sent = await f.send(id);
    if (mode === 'read') await f.api(`/threads/${id}/read`, { token: 'b', data: { through: sent.item.seq } });
    if (mode === 'off') await f.api('/notifications', { token: 'b', data: { enabled: false } });
    if (mode.startsWith('block')) await f.api(`/threads/${id}/block`, { token: mode.at(-1), data: { blocked: true } });
    if (mode === 'card') f.sql.exec("UPDATE card_contacts SET archived_at='archived' WHERE row_id='card-b'");
    if (mode === 'identity') f.sql.exec(`INSERT INTO user_identity_links VALUES('${B}','${A}','active')`);
    if (mode === 'access') f.env.EXCHANGE_ZONE_ACCESS_MODE = 'private';
    f.due(); await f.drain(); assert.equal(f.pushes.length, 0, mode);
    assert.equal(f.sql.prepare('SELECT status FROM member_chat_notification_jobs').get().status, 'cancelled', mode);
  }
});

test('an already-read cancelled reminder can be rearmed by a later unread message after leaving', async t => {
  const f = fixture(t), id = await f.room(); await f.enable(); const sent = await f.send(id);
  await f.api(`/threads/${id}/read`, { token: 'b', data: { through: sent.item.seq } });
  f.due(); await f.drain(); const old = f.sql.prepare('SELECT id FROM member_chat_notification_jobs').get().id;
  await f.send(id, '離開頁面後的新訊息'); f.due(); await f.drain();
  assert.equal(f.pushes.length, 1); assert.notEqual(f.sql.prepare('SELECT id FROM member_chat_notification_jobs').get().id, old);
});

test('network timeout and lost completion retry with identical LINE key, destination and payload', async t => {
  for (const mode of ['timeout', 'finalize', 'server']) {
    const f = fixture(t), id = await f.room(); await f.enable(); await f.send(id);
    if (mode === 'finalize') f.failFinalize(); else f.setPush(mode === 'timeout' ? 'timeout' : 500);
    f.due(); await f.drain(); assert.equal(f.sql.prepare('SELECT status FROM member_chat_notification_jobs').get().status, 'pending');
    f.env.LIFF_ID = '12345-different'; // Persisted payload must survive deployment/config changes.
    f.setPush(409); f.due(); await f.drain();
    assert.equal(f.pushes.length, 2); assert.deepEqual(f.pushes[0], f.pushes[1]);
    assert.equal(f.sql.prepare('SELECT status FROM member_chat_notification_jobs').get().status, 'sent');
    await f.drain(); assert.equal(f.pushes.length, 2);
  }
});

test('permanent LINE failure and bounded retries do not affect saved chat or loop forever', async t => {
  for (const status of [400, 401, 429, 503]) {
    const f = fixture(t), id = await f.room(); await f.enable(); const saved = await f.send(id);
    f.setPush(status);
    for (let i=0;i<7;i++) { f.due(); await f.drain(); }
    assert.equal(f.pushes.length, status === 503 ? 5 : 1);
    assert.equal(f.sql.prepare('SELECT status FROM member_chat_notification_jobs').get().status, 'failed');
    assert.equal((await f.api(`/threads/${id}/messages`, { token: 'b' })).items[0].seq, saved.item.seq);
  }
});

test('notification enqueue is atomic with message persistence and migration is repeatable', async t => {
  const f = fixture(t), id = await f.room(); await f.enable();
  const before = JSON.stringify(f.sql.prepare('SELECT * FROM users').all());
  f.sql.exec(readFileSync(new URL('../migrations/0047_member_chat_notifications.sql', import.meta.url), 'utf8'));
  f.sql.exec("CREATE TRIGGER test_enqueue_failure BEFORE INSERT ON member_chat_notification_jobs BEGIN SELECT RAISE(ABORT,'test'); END");
  assert.equal((await f.send(id)).status, 503);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM member_chat_messages').get().n, 0);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM member_chat_notification_jobs').get().n, 0);
  assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM users').all()), before);
});

test('notification leases recover, old jobs expire, and bounded cleanup preserves chat records', async t => {
  const f = fixture(t), id = await f.room(); await f.enable(); await f.send(id);
  f.sql.exec("UPDATE member_chat_notification_jobs SET due_at=0,lease_until=unixepoch()+120");
  await f.drain(); assert.equal(f.pushes.length, 0);
  f.sql.exec("UPDATE member_chat_notification_jobs SET lease_until=0,created_at=unixepoch()-86400");
  await f.drain(); assert.equal(f.pushes.length, 0); assert.equal(f.sql.prepare('SELECT status FROM member_chat_notification_jobs').get().status, 'failed');
  f.sql.exec("UPDATE member_chat_notification_jobs SET created_at=unixepoch()-8*86400");
  await f.drain(); assert.equal(f.sql.prepare('SELECT count(*) n FROM member_chat_notification_jobs').get().n, 0);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM member_chat_messages').get().n, 1);
});
