import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {handSignFixture,REWARD} from './fixtures/hand-sign-applications.mjs';
import {deliverFullApplicationMail} from '../worker/full-application-email.mjs';

test('application email belongs to the logged-in member, and signed and reviewed notices are queued once',async t=>{
  const f=await handSignFixture(t);
  f.sql.exec(readFileSync(new URL('../migrations/0102_full_application_email.sql',import.meta.url),'utf8'));
  assert.equal((await f.call('full','/notification-email',{email:'fake@bad'})).http,400);
  assert.equal((await f.call('full','/notification-email',{email:'Safe@example.TEST',uid:'victim'})).http,400);
  assert.equal((await f.call('full','/notification-email',{email:'Safe@example.TEST'})).email,'Safe@example.test');
  assert.equal((await f.call('full','/notification-email',undefined,'admin')).email,'');
  const applied=await f.submit('full');
  assert.equal(applied.result.http,200);
  const id=applied.result.application.id;
  assert.equal((await f.call('full','/submit',applied.payload)).replayed,true);
  assert.equal((await f.call('full','/review',{id,decision:'accepted'},'admin')).http,200);
  const jobs=()=>f.sql.prepare('SELECT event,state FROM full_application_email_jobs ORDER BY event').all().map(row=>[row.event,row.state]);
  assert.deepEqual(jobs(),[['accepted','pending'],['signed','pending']]);
  const sent=[];
  await deliverFullApplicationMail(f.env);
  assert.deepEqual(jobs(),[['accepted','pending'],['signed','pending']]);
  const env={...f.env,FULL_APPLICATION_EMAIL_FROM:'notices@notify.smartmenu.tw',FULL_APPLICATION_EMAIL:{send:async mail=>{
    sent.push(mail);return {messageId:'test-'+sent.length};
  }}};
  await Promise.all([deliverFullApplicationMail(env),deliverFullApplicationMail(env)]);
  assert.deepEqual(jobs(),[['accepted','submitted'],['signed','submitted']]);
  assert.equal(sent.length,2);
  for(const email of sent){
    assert.equal(email.to,'Safe@example.test');
    assert.match(email.text,/https:\/\/liff.line.me\/.*signedApplication=/);
    assert.doesNotMatch(email.text,new RegExp(REWARD));
    assert.equal(Object.hasOwn(email,'attachments'),false);
  }
});
