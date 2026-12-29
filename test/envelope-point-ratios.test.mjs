import test from 'node:test';
import assert from 'node:assert/strict';
import {pointRatioDraft,pointPool,parseTime} from '../js/modules/envelope-import.mjs';
import {buildCampaign,resolveDraw} from '../shared/red-envelope/engine.mjs';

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
test('unlimited point copy does not need a total, and every draw uses absolute percentages',()=>{
  const copy='好友點數紅包\n即日起至2027/1/31/23:59\n500點、5%\n300點、15%\n200點、10%\n100點、40%\n0點、30%\n不限量';
  const draft=parse(copy);
  assert.equal(draft.unlimited,true);
  assert.equal(draft.drawsPerMember,1);
  assert.equal(draft.winChancePercent,70);
  assert.equal(parse(sample).unlimited,false);
  assert.equal(parse(sample+'\n每人不限次'),null);
  assert.throws(()=>pointRatioDraft(copy,true,now),/限總管/);
  const prizes=pointPool(draft);
  assert.deepEqual(prizes.map(p=>p.percent),[5,15,10,40]);
  assert(prizes.every(p=>!('quantity' in p)));
  const game=buildCampaign({...draft,prizes,starts:parseTime(draft.starts),ends:parseTime(draft.ends),expires:parseTime(draft.expires)},now);
  const counts={};
  for(let roll=0;roll<100;roll++){
    const amount=resolveDraw(game,1,10001,()=>roll)?.amount??0;
    counts[amount]=(counts[amount]||0)+1;
  }
  assert.deepEqual(counts,{500:5,300:15,200:10,100:40,0:30});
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
  assert.equal(parse(sample+'\n未知內容'),null);
  assert.equal(parse('紅包\n即日起至2027/2/1/12:00\n10點 25%\n20點 75%').step,4);
});

test('0 points and colloquial misses reserve no inventory and use the existing per-draw chance',()=>{
  const copy='好友點數紅包\n即日起至2027/1/31/23:59\n500點、5%\n300點、15%\n200點、10%\n100點、40%\n0點、30%';
  const draft=parse(copy);
  assert.equal(draft.winChancePercent,70);
  assert.equal(draft.step,20);
  const prizes=pointPool(draft,100);
  assert.deepEqual(prizes.map(p=>p.quantity),[5,15,10,40]);
  assert.equal(prizes.reduce((s,p)=>s+p.amount*p.quantity,0),13000);
  const campaign=buildCampaign({...draft,prizes,starts:parseTime(draft.starts),ends:parseTime(draft.ends),expires:parseTime(draft.expires)},now);
  assert.equal(campaign.order.length,70);
  assert.equal(resolveDraw(campaign,1,0,()=>70),null);
  assert(resolveDraw(campaign,1,0,()=>69).amount>0);
  for(const v of ['銘謝惠顧30％','三成沒中','謝謝參加 30%','其餘未中獎','30% 是 0 點'])
    assert.deepEqual(parse(copy.replace('0點、30%',v)),draft);
  assert.equal(parse('七成機會拿到 100 點，其餘銘謝惠顧。').winChancePercent,70);
  assert.equal(parse('30%沒中，70%抽到500點\n每人可抽2次').drawsPerMember,2);
  assert.equal(parse('開心過節，每人可以玩兩回，有三成空包，剩下給兩百點'),null);
  assert.throws(()=>parse(copy.replace('30%','35%')),/不符/);
  assert.throws(()=>parse('0點100%'),/至少/);
});
