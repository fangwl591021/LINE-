import assert from 'node:assert/strict';
import test from 'node:test';
import {findAlliancePartnerEvidence} from '../worker/alliance-match-relevance.mjs';

const candidates = [
  {rowId:'nails',Industry:'美容美業',Services:'美甲、指甲保養'},
  {rowId:'designer',Title:'髮型設計師'},
  {rowId:'salon',Services:'洗剪吹與染燙'},
  {rowId:'food',Title:'餐廳經營',Services:'早餐外燴'},
  {rowId:'wanted',Services:'攝影。希望找美髮',card:{customConfig:{businessIntent:{seek:'美髮',offer:'攝影'}}}},
  {rowId:'excluded',Services:'不提供美髮與染燙'},
  {rowId:'offer',card:{customConfig:JSON.stringify({businessIntent:{offer:'理髮服務'}})}},
  {rowId:'tech',Services:'企業網站維護'}
];
const matches = query => findAlliancePartnerEvidence(query,candidates);

test('hairdressing needs require actual public hair services, title or offer', () => {
  const result = matches('尋找美髮合作夥伴');
  assert.deepEqual([...result.keys()],['designer','salon','offer']);
  assert.match(result.get('designer').reason,/公開的職稱包含「髮型設計」/);
  assert.match(result.get('offer').reason,/公開的合作檔案包含「理髮」/);
});

test('explicit aim outweighs the requester industry and uses the name of a service', () => {
  assert.deepEqual([...matches('我是餐飲店，想找美髮店一起推出聯合優惠').keys()],['designer','salon','offer']);
  assert.deepEqual([...matches('希望找：髮型設計師；可提供：早餐外燴').keys()],['designer','salon','offer']);
  assert.deepEqual([...matches('希望找網站維護合作對象').keys()],['tech']);
});

test('unverified or explicitly excluded work gives an empty shortlist', () => {
  const irrelevant = candidates.filter(card => ['nails','food','wanted','excluded'].includes(card.rowId));
  assert.equal(findAlliancePartnerEvidence('尋找美髮合作夥伴',irrelevant).size,0);
  assert.equal(matches('排除美髮').size,0);
  assert.equal(matches('尋找高空平台檢修').size,0);
});

test('a broad marketing request finds published specialties without treating the combined industry as a match', () => {
  const marketingCards = [
    {rowId:'digital',Title:'數位行銷顧問'},
    {rowId:'agency',Services:'廣告投放及成效分析'},
    {rowId:'social',card:{customConfig:{businessIntent:{offer:'社群代操'}}}},
    {rowId:'design',Industry:'行銷設計媒體',Services:'平面設計'},
    {rowId:'wanted',Services:'活動攝影；正在尋找行銷顧問'},
    {rowId:'excluded',Services:'不提供行銷服務'},
    {rowId:'hair',Title:'美髮設計師'}
  ];
  for (const query of ['找行銷產業合作','想找行銷業者一起推出活動','行銷']) {
    assert.deepEqual([...findAlliancePartnerEvidence(query,marketingCards).keys()],['digital','agency','social']);
  }
  assert.equal(findAlliancePartnerEvidence('尋找美髮合作夥伴',marketingCards).size,1);
  assert.equal(findAlliancePartnerEvidence('找行銷產業合作',marketingCards.slice(3)).size,0);
  assert.equal(findAlliancePartnerEvidence('想找行銷課程合作',marketingCards).size,0);
});
