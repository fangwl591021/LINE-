// Equivalent specialties only. A broad beauty label alone does not establish hairdressing.
const SPECIALTIES = [
  ['美髮','髮廊','髮型設計','髮型師','理髮','剪髮','染髮','燙髮','染燙','髮藝','洗剪吹','美发','理发','hair salon','hairdresser','hair stylist','barber'],
  ['民宿','旅宿','旅館','飯店','住宿','hotel','hostel'],
  ['房仲','房屋仲介','房地產仲介','不動產仲介','real estate agent']
];
const MARKETING_INDUSTRY = /^(?:行銷|營銷|营销|市場推廣|市场推广|marketing)(?:產業|产业|行業|行业|業者|公司|相關業者)?$/u;
const MARKETING_SERVICES = [
  '行銷','營銷','营销','marketing','市場推廣','市场推广','品牌推廣',
  '廣告代理','廣告投放','社群代操','搜尋引擎最佳化'
];

function compact(value) {
  return typeof value === 'string' ? value.normalize('NFKC').replace(/\s+/gu,'').toLowerCase() : '';
}

function requestedSpecialties(query) {
  const text = String(query || '').normalize('NFKC').slice(0,300);
  const clauses = text.split(/[，,。;；\n]+/u).map(part => part.trim()).filter(Boolean);
  const seek = /(?:希望(?:找到?|尋找|媒合)|想(?:找到?|尋找|認識)|正在(?:找|尋找)|尋找|徵求|需要找|^找)[\s:]*(.*)$/u;
  const ownServices = clauses.find(part => part.startsWith('我的行業與服務:'));
  const target = clauses.map(part => part.match(seek)?.[1]?.trim()).filter(Boolean)
    .filter(part => !/^(?:服務互補|互補|合作|一起合作|願意交流)(?:[的、\s]|$)/u.test(part));
  const inputs = target.length ? target : ownServices ? [ownServices.slice('我的行業與服務:'.length)] : clauses;
  const specialties = [];
  for (const input of inputs) {
    const core = input.split(/一起|共同|聯名推|聯合推|推出|互相推|搭配推|洽談/u,1)[0]
      .replace(/^(?:可提供|我可以提供|合作方式|業種|服務)\s*:\s*/u,'')
      .replace(/^(?:想找|需要|希望找|擅長|提供|能提供|附近的|合適的)+/u,'')
      .trim();
    for (const fragment of core.split(/[、/|+&]|或是|或者|與/u)) {
      if (/(?:不要|排除|不找|避開|不考慮)/u.test(fragment)) continue;
      const original = fragment.trim().replace(/(?:的)?(?:合作夥伴|合作對象|合作店家|相關店家|相關業者|的夥伴|夥伴|聯名合作|合作)$/u,'').trim();
      const term = compact(original);
      if (term.length<2 || /^(?:服務|合作|相關|互補|同業|異業|有興趣|尋找|商務|交流|找對象|推廣|願意交流|互相推薦|共用客群)$/u.test(term)) continue;
      const broadMarketing = MARKETING_INDUSTRY.test(term);
      const aliases = broadMarketing ? MARKETING_SERVICES
        : SPECIALTIES.find(group => group.some(word => term.includes(compact(word)))) || [original];
      specialties.push({requested:original,broadMarketing,aliases:[...aliases].sort((a,b)=>b.length-a.length)});
    }
  }
  return specialties;
}

function publishedOffer(card) {
  try {
    const raw = card?.customConfig || card?.custom_config || card?.['自訂名片設定'];
    const config = typeof raw==='string' ? JSON.parse(raw) : raw;
    return config?.businessIntent?.offer;
  } catch { return ''; }
}

export function findAlliancePartnerEvidence(query, contacts) {
  const specialties = requestedSpecialties(query);
  const evidence = new Map();
  for (const contact of contacts) {
    const fields = [
      ['服務項目',contact.Services],
      ['合作檔案',publishedOffer(contact.card)],
      ['行業',contact.Industry],
      ['職稱',contact.Title],
      ['公司名稱',contact.Company]
    ].flatMap(([label,value]) => (typeof value==='string' ? value.split(/[，,。;；\n]+/u) : [])
      .filter(part => !/(?:不提供|沒有提供|未提供|暫無|不做|不接|想找|希望找|尋找|徵求)/u.test(part))
      .map(part => ({label,text:compact(part)})));
    for (const {requested,aliases,broadMarketing} of specialties) {
      const field = fields.find(({label,text}) =>
        // This combined directory category also contains standalone design and media businesses.
        !(broadMarketing && label==='行業' && text==='行銷設計媒體') &&
        aliases.some(alias => text.includes(compact(alias))));
      if (!field) continue;
      const matched = aliases.find(alias => field.text.includes(compact(alias)));
      const prior = evidence.get(contact.rowId);
      if (prior) prior.hitCount++;
      else evidence.set(contact.rowId,{
        hitCount:1,
        reason:`對方公開的${field.label}包含「${matched}」，符合你尋找「${requested}」的需求。`
      });
    }
  }
  return evidence;
}
