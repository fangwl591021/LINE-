import test from 'node:test';
import assert from 'node:assert/strict';
import {pointRatioDraft,pointPool,parseTime} from '../js/modules/envelope-import.mjs';
import {buildCampaign} from '../shared/red-envelope/engine.mjs';

const now=Date.parse('2026-12-29T23:06:30+08:00');
const sample='好友點數紅包\n即日起至2027/1/31/23:59\n500點、10%\n300點、40%\n200點、10%\n100點、40%';
const parse=text=>pointRatioDraft(text,false,now);

test('local point ratio copy creates the exact finite pool only after a total is specified',()=>{
  const draft=parse(sample);
  assert.equal(draft.title,'好友點數紅包');
  assert.equal(draft.starts,'2026/12/29/23:06');
  assert.equal(draft.ends,'2027/01/31/23:59');
  assert.equal(draft.expires,draft.ends);
  assert.equal(draft.step,10);
  for(const n of [0,1,12,20.5,10001,NaN])assert.equal(pointPool(draft,n),null);
  const prizes=pointPool(draft,100);
  assert.deepEqual(prizes.map(p=>p.quantity),[10,40,10,40]);
  assert.equal(prizes.reduce((s,p)=>s+p.amount*p.quantity,0),23000);
  const campaign=buildCampaign({...draft,prizes,starts:parseTime(draft.starts),ends:parseTime(draft.ends),expires:parseTime(draft.expires)},now);
  assert.equal(campaign.order.length,100);
  assert.equal(campaign.chance,100);
  assert.equal(campaign.attempts,1);
});
test('typography, shop restrictions, exact totals, dates and fallback',()=>{
  assert.equal(parse(sample.replaceAll('、','，').replaceAll('%','％').replaceAll('\n','\r\n')).step,10);
  assert.equal(parse('其他活動\n優惠券 10 份'),null);
  assert.throws(()=>pointRatioDraft(sample,true,now),/限總管/);
  assert.throws(()=>parse(sample.replace('10%','5%')),/95%/);
  assert.throws(()=>parse(sample.replace('300點','500點')),/合併/);
  assert.throws(()=>parse(sample.replace('500點','50000點')),/10,000/);
  assert.throws(()=>parse(sample.replace('1/31','2/31')),/日期/);
  assert.throws(()=>parse(sample.replace('2027','2025')),/已過/);
  assert.throws(()=>parse(sample+'\n未知內容'),/格式/);
  assert.equal(parse('紅包\n即日起至2027/2/1/12:00\n10點 25%\n20點 75%').step,4);
});
