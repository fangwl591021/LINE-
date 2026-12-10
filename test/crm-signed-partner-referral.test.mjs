import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import vm from 'node:vm';

const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
const source = read('workerbackup.js');
const start = source.indexOf('  async getAllUsers(payload, env) {');
const end = source.indexOf('  async getCardContacts(payload, env) {',start);
const methods = vm.runInNewContext('({'+source.slice(start,end)+'})');

test('CRM reads the signed applicant declaration with the original member number and review status', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users (row_id TEXT, line_id TEXT, created_at TEXT, name TEXT);
    CREATE TABLE card_contacts (line_id TEXT, created_at TEXT);
    CREATE TABLE partner_applications (id TEXT, owner_uid TEXT, signed_at TEXT, snapshot_json TEXT);
    CREATE TABLE partner_application_reviews (application_id TEXT, decision TEXT);`);
  const addUser = db.prepare('INSERT INTO users VALUES(?,?,?,?)');
  for (const uid of ['pending','accepted','conflict','rejected','empty']) addUser.run(uid,uid,'2026-12-09',uid);
  const addSigned = db.prepare('INSERT INTO partner_applications VALUES(?,?,?,?)');
  const add = (id, owner, number, date) => addSigned.run(id,owner,date,JSON.stringify({attribution_mode:'applicant_performance_v1',
    fields:{performance_owner_name:'<合成推薦人>',performance_owner_member_number:number,bank_account:'PRIVATE_BANK'}}));
  add('a','pending','20200101001','2026-12-09');
  add('b','accepted','20200102002','2026-12-09');
  add('c','conflict','20200101001','2026-12-08');
  add('d','conflict','20200102002','2026-12-09');
  add('e','rejected','20200101001','2026-12-09');
  db.exec("INSERT INTO partner_application_reviews VALUES ('b','accepted'),('e','rejected')");
  const module = {...methods, hasD1:()=>true, text:(value,fallback='')=>String(value??fallback),
    userRow:row=>({userId:row.line_id,name:row.name,referrerId:'original'}),
    all:async (_env,sql,args=[])=>db.prepare(sql).all(...args)};
  const load = async payload=>JSON.parse(JSON.stringify(await module.getAllUsers(payload,{}))).data;
  const result = await load({authenticatedRole:'admin',includeSignedPartnerReferral:true});
  const referral = uid=>result.find(user=>user.userId===uid).signedPartnerReferral;
  assert.deepEqual(referral('pending'),{name:'<合成推薦人>',number:'20200101001',status:'pending'});
  assert.deepEqual(referral('accepted'),{name:'<合成推薦人>',number:'20200102002',status:'accepted'});
  assert.deepEqual(referral('conflict'),{status:'conflict'});
  assert.equal(referral('rejected'),undefined);
  assert.equal(referral('empty'),undefined);
  assert.ok(result.every(profile=>profile.referrerId==='original'));
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE_BANK/);
  for (const payload of [{authenticatedRole:'admin'},{authenticatedRole:'user',includeSignedPartnerReferral:true}]) {
    assert.ok((await load(payload)).every(profile=>!profile.signedPartnerReferral));
  }
});

test('both CRM lists render escaped signed evidence and preserve the original recommendation', () => {
  for (const file of ['admin.html','admin-v2.html']) {
    const html = read(file);
    const helper = html.slice(html.indexOf('    function signedPartnerReferralRow('),html.indexOf('    function getDirectDownlineCount('));
    const escapeHTML = text=>text.replaceAll('<','&lt;').replaceAll('>','&gt;');
    const row = vm.runInNewContext(helper+'\nsignedPartnerReferralRow',{escapeHTML});
    assert.match(row({name:'<合成推薦人>',number:'20200101001',status:'pending'}),/&lt;合成推薦人&gt;（20200101001）・已簽待審/);
    assert.match(row({status:'conflict'}),/推薦資料有衝突，待核對/);
    assert.equal(row(null),'');
    assert.match(html,/fetchAPI\('getAllUsers', \{ includeSignedPartnerReferral: true \}/);
    assert.match(html,/readSponsorId\(u\)[^\r\n]*\r?\n\s*\$\{signedPartnerReferralRow\(u\.signedPartnerReferral\)\}/);
  }
});
