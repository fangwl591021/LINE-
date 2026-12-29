import test from 'node:test';
import assert from 'node:assert/strict';
import {findPostalTable,postalAccount,reviewAccount} from '../js/modules/bank-scan.mjs';

const readings=['700','700','0012345','0012345','0765432','0765432'].map(value=>({value,confidence:95}));
const scan={table:true,account:'00123450765432'};
const draft={bank_name:'郵局',bank_code:'700',bank_holder:'測試店',bank_account:'0765432'};
const boxes=[[220,80,150,40],[170,120,200,40],[370,120,200,40],[170,160,200,40],[370,160,200,40]]
  .map(([x,y,w,h])=>({x,y,w,h,n:w*h*.8}));

test('postal table orientation and ambiguity',()=>{
  let rotated=boxes;
  for(let i=0;i<4;i++){
    const match=findPostalTable(rotated,800,800);
    assert.equal(match.turn,(4-i)%4);
    assert.deepEqual(match.left,boxes[3]);
    assert.deepEqual(match.right,boxes[4]);
    assert.deepEqual(match.code,boxes[0]);
    rotated=rotated.map(b=>({...b,x:800-b.y-b.h,y:b.x,h:b.w,w:b.h}));
  }
  assert.equal(findPostalTable(boxes.slice(1),800,800),undefined);
  assert.throws(()=>findPostalTable([...boxes,...boxes.map(b=>({...b,y:b.y+300}))],800,800));
});
test('each postal group must agree and include leading zeros',()=>{
  assert.equal(postalAccount(readings),scan.account);
  for(const [index,change] of [[0,{value:'701'}],[3,{value:'12345'}],[5,{value:'0765431'}],[2,{confidence:50}]]){
    assert.equal(postalAccount(readings.map((r,i)=>i===index?{...r,...change}:r)),'');
  }
  assert.equal(postalAccount(null),'');
});
test('postal scan corroborates complete account or separately labelled parts, never pads or adds bank code',()=>{
  for(const bank_account of ['0012345','0765432',scan.account,'700'+scan.account]){
    assert.deepEqual(reviewAccount({...draft,bank_account},scan),{...draft,bank_name:'中華郵政',bank_account:scan.account});
  }
  for(const change of [{bank_code:'012'},{bank_account:'0765433'},{bank_account:'00123450765439'}]){
    assert.throws(()=>reviewAccount({...draft,...change},scan));
  }
  assert.throws(()=>reviewAccount(draft,{}));
  assert.throws(()=>reviewAccount({...draft,bank_code:''},{}));
  assert.throws(()=>reviewAccount(draft,{table:true,account:''}));
  const generic={...draft,bank_code:'012',bank_name:'範例銀行'};
  assert.deepEqual(reviewAccount(generic,{}),generic);
});
