import { cropByVisionLocalization, normalizedVisionLocalization } from './a-kaffit-vision-v3-crop.js?v=4.0';
import {editCardSideImage} from './card-side-crop-editor.mjs?v=2';
import {createCardImageArchive} from './card-image-archive.mjs';
import {cardConfig,collectionImages,mergeReviewedFields,withCollectionImages,replaceCollectionImage} from './card-collection-sides.mjs?v=4.0';

const FIELD_MAP = [
  ['姓名','姓名'],['英文名','英文姓名'],['公司名稱','公司名稱'],['職稱','職稱'],['部門','部門'],
  ['手機號碼','手機號碼'],['公司電話','公司電話'],['電子郵件','Email'],['公司網址','公司網址'],
  ['社群LINE','LINE 網址'],['社群Instagram','Instagram 網址'],['社群Facebook','Facebook 網址'],['社群其他','其他社群（每行一個）'],
  ['公司地址','公司地址'],['服務項目','名片說明（AI 自動撰寫，可修改）']
];
const INDUSTRY_OPTIONS = [
  '健康醫療','美容美業','餐飲食品','零售電商','直銷／社群電商',
  '金融保險','房地產居家','工商專業服務','教育培訓','科技資訊',
  '行銷設計媒體','製造批發貿易','旅遊交通服務','社團協會公益','其他行業'
];
const INDUSTRY_PENDING = '待分類';
const INDUSTRY_RULES = [
  ['健康醫療',/醫療|診所|醫院|藥局|健康|保健|復健|牙醫|護理|中醫|營養/i],
  ['美容美業',/美容|美髮|美甲|美睫|彩妝|造型|SPA|芳療|美體/i],
  ['餐飲食品',/餐飲|食品|餐廳|咖啡|飲料|烘焙|便當|料理|食材/i],
  ['零售電商',/零售|電商|購物|批發|百貨|選物|網拍|商城/i],
  ['直銷／社群電商',/直銷|社群電商|團購|微商|代理|經銷/i],
  ['金融保險',/金融|保險|理財|投資|銀行|證券|貸款/i],
  ['房地產居家',/房地產|房仲|不動產|室內設計|裝潢|家具|居家/i],
  ['工商專業服務',/顧問|法律|會計|工程|建築|貿易|人力|清潔/i],
  ['教育培訓',/教育|培訓|課程|講師|補習|學習|教學/i],
  ['科技資訊',/科技|資訊|軟體|系統|AI|網路|程式|雲端/i],
  ['行銷設計媒體',/行銷|廣告|設計|媒體|社群|公關|攝影|影音/i],
  ['製造批發貿易',/製造|工廠|批發|進出口|貿易|供應鏈|原料/i],
  ['旅遊交通服務',/旅遊|旅行|飯店|民宿|交通|租車|導遊|航空/i],
  ['社團協會公益',/協會|社團|公益|基金會|商會|公會|非營利/i]
];

let scanState = { file:null, processedFile:null, jobId:'', ocr:null, localization:null, cropFile:null, qrLineUrl:'', useOriginalImage:false };
let industryFilterBridgeInstalled = false;

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const getLineToken = () => {
  try { return String(window.liff?.getAccessToken?.() || '').trim(); } catch { return ''; }
};
const workerApiUrl = (path) => {
  const base = String(window.Config?.API_URL || window.WORKER_URL || '').replace(/\/$/, '');
  if (!base) throw new Error('Worker API 尚未設定');
  return base + path;
};
const fileToDataUrl = (file) => new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result||''));r.onerror=()=>reject(new Error('名片圖片讀取失敗'));r.readAsDataURL(file);});

function parseMaybeJson(value){if(typeof value!=='string')return value;try{return JSON.parse(value)}catch{return value}}
function unwrapOcr(ocr){for(const candidate of [ocr?.data?.cardData,ocr?.data?.card,ocr?.data,ocr?.cardData,ocr?.card,ocr?.result,ocr]){const parsed=parseMaybeJson(candidate);if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))return parsed}return {}}
function pick(source, keys){for(const key of keys){const value=source?.[key];if(value!==undefined&&value!==null&&String(value).trim()!=='')return value}return ''}
function safeLineContactUrl(value){
  const raw=String(value||'').trim();if(!raw)return '';
  try{const url=new URL(/^https?:\/\//i.test(raw)?raw:`https://${raw}`),host=url.hostname.toLowerCase().replace(/^www\./,'');if(!['line.me','lin.ee'].includes(host))return '';url.protocol='https:';url.username='';url.password='';return url.toString()}catch{return ''}
}
function lineUrlForReview(value){
  const raw=String(value||'').trim(),url=safeLineContactUrl(raw);if(url)return url;
  const id=raw.replace(/^(?:line\s*(?:id)?|賴)\s*[:：]?\s*/i,'').trim();
  if(!/^@?[A-Za-z0-9._-]{4,80}$/.test(id))return raw;
  return id.startsWith('@')?`https://line.me/R/ti/p/${encodeURIComponent(id)}`:`https://line.me/ti/p/~${encodeURIComponent(id)}`;
}
function instagramUrlForReview(value){
  const raw=String(value||'').trim().replace(/^(?:instagram|insta|ig)\s*[:：]?\s*/i,'');if(!raw)return '';
  try{const url=new URL(/^https?:\/\//i.test(raw)?raw:`https://${raw}`);if(url.hostname.toLowerCase().replace(/^www\./,'')==='instagram.com'){url.protocol='https:';return url.toString()}}catch{}
  const id=raw.replace(/^@/,'');return /^[A-Za-z0-9._]{1,80}$/.test(id)?`https://www.instagram.com/${encodeURIComponent(id)}`:raw;
}
function facebookUrlForReview(value){
  const raw=String(value||'').trim().replace(/^(?:facebook|fb)\s*[:：]?\s*/i,'');if(!raw)return '';
  try{const url=new URL(/^https?:\/\//i.test(raw)?raw:`https://${raw}`),host=url.hostname.toLowerCase().replace(/^www\./,'');if(host==='facebook.com'||host==='fb.com'){url.protocol='https:';return url.toString()}}catch{}
  const id=raw.replace(/^@/,'');return /^[A-Za-z0-9._-]{1,100}$/.test(id)?`https://www.facebook.com/${encodeURIComponent(id)}`:raw;
}
function socialEntries(value){
  const parsed=parseMaybeJson(value);
  if(Array.isArray(parsed))return parsed.map(item=>({t:String(item?.t||item?.type||item?.platform||item?.name||'').trim(),u:String(item?.u||item?.url||item?.uri||item?.value||item?.link||'').trim()})).filter(item=>item.u);
  if(parsed&&typeof parsed==='object')return Object.entries(parsed).map(([t,item])=>({t,u:String(item&&typeof item==='object'?(item.u||item.url||item.value||''):item||'').trim()})).filter(item=>item.u);
  return String(value||'').split(/\s*(?:｜|\||;|；|\n)\s*/).map(item=>item.trim()).filter(Boolean).map(item=>{const labeled=item.match(/^([^:：]{1,30})[:：]\s*(.+)$/);return labeled?{t:labeled[1].trim(),u:labeled[2].trim()}:{t:'',u:item}});
}
function socialReviewFields(source,qrLineUrl=''){
  const entries=socialEntries(pick(source,['socialAccounts','社群帳號','socials','social','socialMedia']));
  let line=lineUrlForReview(safeLineContactUrl(qrLineUrl)||pick(source,['lineUrl','line_url','lineId','line_id']));
  let instagram=instagramUrlForReview(pick(source,['instagramUrl','instagram_url','instagramId','instagram_id']));
  let facebook=facebookUrlForReview(pick(source,['facebookUrl','facebook_url','facebookId','facebook_id']));
  const other=[];
  for(const entry of entries){
    const type=entry.t.toLowerCase(),url=entry.u;
    if(type.includes('line')||type==='賴'||safeLineContactUrl(url)){if(!line)line=lineUrlForReview(url);continue}
    if(type.includes('instagram')||type==='ig'||/instagram\.com/i.test(url)){if(!instagram)instagram=instagramUrlForReview(url);continue}
    if(type.includes('facebook')||type==='fb'||/(?:facebook|fb)\.com/i.test(url)){if(!facebook)facebook=facebookUrlForReview(url);continue}
    other.push(entry.t?`${entry.t}: ${entry.u}`:entry.u);
  }
  return {社群LINE:line,社群Instagram:instagram,社群Facebook:facebook,社群其他:other.join('\n')};
}
function serializeSocialReviewFields(root){
  const value=key=>String(root.querySelector(`[data-ak-field="${key}"]`)?.value||'').trim();
  const entries=[['LINE',value('社群LINE')],['Instagram',value('社群Instagram')],['Facebook',value('社群Facebook')]].filter(([,url])=>url).map(([t,u])=>({t,u}));
  for(const item of socialEntries(value('社群其他')))entries.push({t:item.t||'其他',u:item.u});
  return entries.length?JSON.stringify(entries):'';
}
async function detectLineQrUrl(file){
  if(!file||!('BarcodeDetector' in window)||typeof window.BarcodeDetector.getSupportedFormats!=='function')return '';
  try{
    const formats=await window.BarcodeDetector.getSupportedFormats();if(!formats.includes('qr_code'))return '';
    const bitmap=await createImageBitmap(file);
    try{const codes=await new window.BarcodeDetector({formats:['qr_code']}).detect(bitmap);for(const code of codes){const url=safeLineContactUrl(code?.rawValue);if(url)return url}}finally{bitmap.close?.()}
  }catch(error){console.info('LINE QR progressive detection unavailable',error?.name||'unknown')}
  return '';
}
function normalizeCardData(ocr,qrLineUrl=''){
  const source=unwrapOcr(ocr),out={};
  const aliases={
    '姓名':['姓名','name','displayName','fullName'],'英文名':['英文名','englishName'],'公司名稱':['公司名稱','companyName','company'],'職稱':['職稱','jobTitle','title'],'部門':['部門','department'],
    '手機號碼':['手機號碼','mobile','phone'],'公司電話':['公司電話','companyPhone','officePhone','office_phone','company_phone','tel'],'電子郵件':['電子郵件','Email','email'],'公司網址':['公司網址','websiteUrl','website_url','website','Website'],'公司地址':['公司地址','address'],'服務項目':['profileDescription','服務項目','serviceDescription','services','description']
  };
  for(const [target,keys] of Object.entries(aliases)){const value=pick(source,keys);if(value!=='')out[target]=value}
  Object.assign(out,socialReviewFields(source,qrLineUrl));
  return out;
}
function normalizeIndustryArray(value){
  const source=Array.isArray(value)?value:String(value||'').split(/[,，、|]/);
  return [...new Set(source.map(item=>String(item||'').trim()).filter(item=>INDUSTRY_OPTIONS.includes(item)))];
}
function readAiIndustrySuggestion(ocr){
  const source=unwrapOcr(ocr);
  let primary=String(source.primaryIndustry||source['主行業']||source['主要業種']||source['業種']||INDUSTRY_PENDING).trim();
  if(!INDUSTRY_OPTIONS.includes(primary)&&primary!==INDUSTRY_PENDING)primary=INDUSTRY_PENDING;
  const secondary=normalizeIndustryArray(source.secondaryIndustries||source['次行業']||source['次業種']).filter(item=>item!==primary).slice(0,2);
  const confidence=Number(source.industryConfidence??source['業種信心']??0);
  return {primary,secondary,confidence:Number.isFinite(confidence)?Math.max(0,Math.min(1,confidence)):0};
}
function extractLocalization(ocr){return ocr?.localization||ocr?.data?.localization||ocr?.cardLocalization||ocr?.data?.cardLocalization||unwrapOcr(ocr)?.cardLocalization||null}

function industryReviewHtml(suggestion){
  const primaryOptions=[INDUSTRY_PENDING,...INDUSTRY_OPTIONS].map(option=>`<label style="display:inline-flex;align-items:center;gap:6px;border:1px solid ${option===suggestion.primary?'#10b981':'#dbe3ee'};background:${option===suggestion.primary?'#ecfdf5':'#fff'};border-radius:999px;padding:8px 10px;font-size:13px;font-weight:800;color:#334155;cursor:pointer"><input type="radio" name="ak-primary-industry" value="${escapeHtml(option)}" ${option===suggestion.primary?'checked':''}>${escapeHtml(option)}</label>`).join('');
  const secondaryOptions=INDUSTRY_OPTIONS.map(option=>`<label data-ak-secondary-wrap="${escapeHtml(option)}" style="display:inline-flex;align-items:center;gap:6px;border:1px solid ${suggestion.secondary.includes(option)?'#60a5fa':'#dbe3ee'};background:${suggestion.secondary.includes(option)?'#eff6ff':'#fff'};border-radius:999px;padding:8px 10px;font-size:13px;font-weight:800;color:#334155;cursor:pointer;${option===suggestion.primary?'opacity:.45':''}"><input type="checkbox" data-ak-secondary-industry value="${escapeHtml(option)}" ${suggestion.secondary.includes(option)?'checked':''} ${option===suggestion.primary?'disabled':''}>${escapeHtml(option)}</label>`).join('');
  const confidence=Math.round((suggestion.confidence||0)*100);
  return `<section id="ak-industry-review" style="margin-top:16px;padding:14px;border:1px solid #d1fae5;background:#f0fdf4;border-radius:16px"><div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px"><div><div style="font-size:15px;font-weight:900;color:#065f46">業種對應確認</div><div style="margin-top:3px;font-size:12px;font-weight:700;color:#64748b">AI 建議 ${confidence}%；請人工確認後再儲存</div></div><span id="ak-industry-count" style="font-size:12px;font-weight:900;color:#2563eb">次業種 ${suggestion.secondary.length}/2</span></div><div style="margin-top:12px;font-size:12px;font-weight:900;color:#475569">主業種（單選 1 個）</div><div id="ak-primary-industry-options" style="display:flex;flex-wrap:wrap;gap:7px;margin-top:7px">${primaryOptions}</div><div style="margin-top:14px;font-size:12px;font-weight:900;color:#475569">次業種（最多勾選 2 個）</div><div id="ak-secondary-industry-options" style="display:flex;flex-wrap:wrap;gap:7px;margin-top:7px">${secondaryOptions}</div><div id="ak-industry-warning" style="display:${suggestion.primary===INDUSTRY_PENDING?'block':'none'};margin-top:10px;border-radius:10px;background:#fff7ed;padding:9px 10px;font-size:12px;font-weight:800;color:#c2410c">AI 信心不足，現在是「待分類」。可人工選擇主業種後再儲存。</div></section>`;
}
function syncIndustryControls(root){
  const selectedPrimary=root.querySelector('input[name="ak-primary-industry"]:checked')?.value||INDUSTRY_PENDING;
  root.querySelectorAll('[data-ak-secondary-industry]').forEach(input=>{
    const same=input.value===selectedPrimary;
    if(same)input.checked=false;
    input.disabled=same;
    const wrap=input.closest('[data-ak-secondary-wrap]');
    if(wrap){wrap.style.opacity=same?'.45':'1';wrap.style.borderColor=input.checked?'#60a5fa':'#dbe3ee';wrap.style.background=input.checked?'#eff6ff':'#fff'}
  });
  root.querySelectorAll('input[name="ak-primary-industry"]').forEach(input=>{
    const label=input.closest('label');if(!label)return;const active=input.checked;label.style.borderColor=active?'#10b981':'#dbe3ee';label.style.background=active?'#ecfdf5':'#fff';
  });
  const checked=[...root.querySelectorAll('[data-ak-secondary-industry]:checked')];
  const count=root.querySelector('#ak-industry-count');if(count)count.textContent=`次業種 ${checked.length}/2`;
  const warning=root.querySelector('#ak-industry-warning');if(warning)warning.style.display=selectedPrimary===INDUSTRY_PENDING?'block':'none';
}
function wireIndustryControls(root){
  root.querySelectorAll('input[name="ak-primary-industry"]').forEach(input=>input.addEventListener('change',()=>syncIndustryControls(root)));
  root.querySelectorAll('[data-ak-secondary-industry]').forEach(input=>input.addEventListener('change',()=>{
    const checked=[...root.querySelectorAll('[data-ak-secondary-industry]:checked')];
    if(checked.length>2){input.checked=false;window.showToast?.('次業種最多選 2 個',true)}
    syncIndustryControls(root);
  }));
  syncIndustryControls(root);
}
function readIndustryReview(root){
  const primary=root.querySelector('input[name="ak-primary-industry"]:checked')?.value||INDUSTRY_PENDING;
  const secondary=[...root.querySelectorAll('[data-ak-secondary-industry]:checked')].map(input=>input.value).filter(value=>value!==primary).slice(0,2);
  const ai=readAiIndustrySuggestion(scanState.ocr);
  return {primary,secondary,confidence:ai.confidence,locked:true,source:'human_review',reviewedAt:new Date().toISOString()};
}
function applyIndustryClassification(card,classification){
  let cfg={};try{cfg=parseMaybeJson(card['自訂名片設定']||'{}')||{}}catch{}if(!cfg||typeof cfg!=='object'||Array.isArray(cfg))cfg={};
  cfg.industryClassification=classification;
  card['自訂名片設定']=JSON.stringify(cfg);
  card['業種']=classification.primary;
  card['主要業種']=classification.primary;
  card['次業種']=classification.secondary.join('、');
  card.primaryIndustry=classification.primary;
  card.secondaryIndustries=classification.secondary;
  card.industryConfidence=classification.confidence;
  card.industryLocked=true;
  const currentTags=String(card['標籤']||'').split(/[,，、|]/).map(item=>item.trim()).filter(Boolean);
  card['標籤']=[...new Set([...currentTags,...(classification.primary===INDUSTRY_PENDING?[]:[classification.primary]),...classification.secondary])].join(',');
  return card;
}
function readStoredIndustry(card){
  const raw=card?.['自訂名片設定']||card?.customConfig||card?.custom_config||card?.['電子名片設定']||'{}';
  const cfg=parseMaybeJson(raw)||{};
  const stored=cfg?.industryClassification||{};
  const primary=String(stored.primary||card?.primaryIndustry||card?.['業種']||card?.['主要業種']||'').trim();
  const secondary=normalizeIndustryArray(stored.secondary||card?.secondaryIndustries||card?.['次業種']);
  if(INDUSTRY_OPTIONS.includes(primary)||primary===INDUSTRY_PENDING)return {primary,secondary};
  const source=[card?.['服務項目'],card?.services,card?.['標籤'],card?.tags,card?.['公司名稱'],card?.companyName,card?.['職稱'],card?.title].map(value=>String(value||'')).join(' ');
  const matched=INDUSTRY_RULES.find(([,pattern])=>pattern.test(source));
  return {primary:matched?.[0]||'其他行業',secondary};
}
function installIndustryFilterBridge(){
  if(industryFilterBridgeInstalled||typeof window.renderCardList!=='function')return false;
  industryFilterBridgeInstalled=true;
  const originalRender=window.renderCardList.bind(window);
  window.renderCardList=function(cards,options={}){
    originalRender(cards,options);
    const byId=new Map((Array.isArray(cards)?cards:[]).map(card=>[String(card?.rowId||card?.['rowId']||card?.id||''),card]));
    document.querySelectorAll('#card-list [onclick*="openCardDetailByRowId"]').forEach(row=>{
      const match=String(row.getAttribute('onclick')||'').match(/openCardDetailByRowId\('([^']*)'\)/);if(!match)return;
      const card=byId.get(match[1])||(Array.isArray(window.allCards)?window.allCards.find(item=>String(item?.rowId||item?.['rowId']||item?.id||'')===match[1]):null);if(!card)return;
      const badge=row.querySelector('.flex-1.min-w-0 span.inline-flex');if(badge)badge.textContent=readStoredIndustry(card).primary;
    });
  };
  window.filterCards=function(){
    const keyword=String(document.getElementById('search-card-input')?.value||'').toLowerCase().trim();
    const industry=String(window.cardIndustryFilter||'全部');
    const source=Array.isArray(window.harvestCards)?window.harvestCards:(Array.isArray(window.allCards)?window.allCards:[]);
    const filtered=source.filter(card=>{
      const classified=readStoredIndustry(card);
      const text=[card?.['姓名'],card?.name,card?.['英文名'],card?.englishName,card?.['公司名稱'],card?.companyName,card?.['職稱'],card?.title,card?.['手機號碼'],card?.mobile,card?.['公司電話'],card?.officePhone,card?.['電子郵件'],card?.email,card?.['服務項目'],card?.services,card?.['標籤'],card?.tags,classified.primary,...classified.secondary].map(value=>String(value||'')).join(' ').toLowerCase();
      return (!keyword||text.includes(keyword))&&(industry==='全部'||classified.primary===industry||classified.secondary.includes(industry));
    });
    window.renderCardList(filtered);
  };
  window.setCardIndustryFilter=function(industry){
    window.cardIndustryFilter=String(industry||'全部')||'全部';
    document.querySelectorAll('[data-card-industry]').forEach(button=>{const active=button.dataset.cardIndustry===window.cardIndustryFilter;button.className=active?'shrink-0 rounded-full bg-emerald-600 px-4 py-2 text-[13px] font-black text-white':'shrink-0 rounded-full border border-slate-200 bg-white px-4 py-2 text-[13px] font-bold text-slate-600'});
    window.filterCards();
  };
  const container=document.getElementById('card-industry-filters');
  if(container){container.innerHTML=['全部',...INDUSTRY_OPTIONS].map((industry,index)=>`<button type="button" data-card-industry="${escapeHtml(industry)}" class="${index===0?'shrink-0 rounded-full bg-emerald-600 px-4 py-2 text-[13px] font-black text-white':'shrink-0 rounded-full border border-slate-200 bg-white px-4 py-2 text-[13px] font-bold text-slate-600'}">${escapeHtml(industry)}</button>`).join('');container.querySelectorAll('[data-card-industry]').forEach(button=>button.addEventListener('click',()=>window.setCardIndustryFilter(button.dataset.cardIndustry)))}
  return true;
}

// Exact A-kaffit compression policy from public/app-20260815-132.js.
async function compressCardImage(file) {
  if (!file?.type?.startsWith('image/')) throw new Error('請選擇圖片檔案');
  const source = await createImageBitmap(file);
  try {
    let smallest = null;
    for (const maxSide of [1600, 1280, 1024, 800, 640, 512]) {
      const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(source.width * scale));
      canvas.height = Math.max(1, Math.round(source.height * scale));
      const context = canvas.getContext('2d');
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.84, 0.72, 0.60, 0.48, 0.36]) {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
        if (!blob) continue;
        if (!smallest || blob.size < smallest.size) smallest = blob;
        if (blob.size <= 900 * 1024) return new File([blob], 'card-cover.webp', { type:'image/webp' });
      }
    }
    if (!smallest) throw new Error('圖片壓縮失敗，請改用其他圖片');
    return new File([smallest], 'card-cover.webp', { type:'image/webp' });
  } finally { source.close?.(); }
}

async function uploadCardImageOriginal(file, sideLabel='正面', purpose='collection', options={}) {
  if (file.size > 15 * 1024 * 1024) throw new Error('名片原圖不可超過 15MB');
  const token=options.token||getLineToken(); if(!token) throw new Error('LINE 登入已逾時，請重新開啟頁面');
  const response=await fetch(workerApiUrl('/v1/card-images'),{method:'POST',headers:{authorization:'Bearer '+token,'content-type':file.type,'x-card-file-size':String(file.size),'x-card-side':sideLabel==='背面'?'back':'front','x-card-purpose':purpose},body:file,signal:options.signal});
  const body=await response.json().catch(()=>({}));if(!response.ok)throw new Error(body.error||'名片原圖上傳失敗');return body.job;
}
async function saveCardImageProcessingResult(jobId,file,metadata,status='completed',options={}){
  const token=options.token||getLineToken(); if(!token) throw new Error('LINE 登入已逾時，請重新開啟頁面');
  const form=new FormData();form.append('image',file);form.append('metadata',JSON.stringify(metadata));form.append('status',status);
  const response=await fetch(workerApiUrl('/v1/card-images/'+encodeURIComponent(jobId)+'/result'),{method:'POST',headers:{authorization:'Bearer '+token},body:form,signal:options.signal});
  const body=await response.json().catch(()=>({}));if(!response.ok)throw new Error(body.error||'名片影像處理結果儲存失敗');return body.job;
}
async function prepareBusinessCardImage(file,sideLabel='正面',purpose='collection',options={}){
  if(!file?.type?.startsWith('image/'))throw new Error('請選擇圖片檔案');
  if(file.size>15*1024*1024)throw new Error('名片原圖不可超過 15MB');
  const metadata={processingVersion:'vision-localization-v3',detection:{detected:false,confidence:0,strategy:'vision-pending'},quality:{overall:100,blur:100,brightness:100,glare:100,coverage:100},processing:{perspectiveCorrected:false,cropped:false,rotated:false,lightingEnhanced:false,manualCorrection:false,resolutionNormalized:true},corners:[],warning:'等待單次 AI Vision 同時完成 OCR 與名片定位'};
  if(options.deferUpload){
    const token=getLineToken();if(!token)throw new Error('LINE 登入已逾時，請重新開啟頁面');
    const prepared=compressCardImage(file);
    const archive=createCardImageArchive({prepared,
      uploadOriginal:signal=>uploadCardImageOriginal(file,sideLabel,purpose,{token,signal}),
      uploadProcessed:(id,image,signal)=>saveCardImageProcessingResult(id,image,metadata,'completed',{token,signal})});
    try{return {file:await prepared,jobId:archive.jobId,metadata,archive};}catch(error){archive.cancel();throw error;}
  }
  const [job,processed]=await Promise.all([
    uploadCardImageOriginal(file,sideLabel,purpose),
    compressCardImage(file)
  ]);
  await saveCardImageProcessingResult(job.id,processed,metadata,'completed');
  return {file:processed,jobId:job.id,metadata};
}

function ensureModal(id){
  let modal=document.getElementById(id);
  if(modal)return modal;
  modal=document.createElement('div');
  modal.id=id;
  modal.style.cssText='position:fixed;inset:0;z-index:13000;background:rgba(15,23,42,.68);backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;padding:14px;box-sizing:border-box';
  const host=scanState.panel?.host || window.getCollectedCardOverlayHost?.();
  (host||document.body).appendChild(modal);
  if(host&&!scanState.panel){
    const state=scanState;
    host.addEventListener('close',()=>{if(scanState===state)finishScan();},{once:true});
  }
  return modal;
}
function closeModal(id){document.getElementById(id)?.remove()}
function clearScanError(){const box=document.getElementById('ak-scan-error');if(box){box.textContent='';box.style.display='none'}}
function showScanError(message){
  const box=document.getElementById('ak-scan-error');if(!box)return;
  box.textContent='辨識失敗：'+String(message||'目前無法完成名片辨識，請稍後重試');
  box.style.display='block';box.scrollIntoView?.({block:'nearest'});
}

function releasePreviews(state=scanState){for(const url of state.previewUrls||[])URL.revokeObjectURL(url);state.previewUrls=[];}
function finishScan(outcome={}){
  const state=scanState;
  state.archive?.cancel();
  state.back?.archive?.cancel();
  releasePreviews(state);
  closeModal('akaffit-scan-draft');
  closeModal('akaffit-card-review');
  scanState={};
  if(state.panel){
    state.panel.host.removeEventListener('close',state.onPanelClose);
    window.hideCardOcrProgress?.();
    state.panel.onFinish(outcome);
  }
}
function actorStillMatches(state){return state===scanState&&state.actorId===String(window.currentUserProfile?.userId||'')&&(!state.panel||state.panel.isCurrent())&&(!state.existing||window.canEditCardRecord?.(state.existing));}
function previewImage(state,file,url,label){if(file){url=URL.createObjectURL(file);(state.previewUrls||=[]).push(url);}return url?'<figure style="margin:8px 0"><figcaption style="font-weight:800;margin-bottom:6px">'+label+'</figcaption><img src="'+escapeHtml(url)+'" alt="'+label+'" style="display:block;width:100%;max-height:240px;object-fit:contain;border-radius:12px;background:#f1f5f9"></figure>':'';}
const scanButtonStyle='min-height:48px;border:0;border-radius:14px;padding:10px 14px;font-weight:800;cursor:pointer';
function refreshImageUploadStatus(state){
  if(state!==scanState)return;
  const box=document.getElementById('ak-upload-status');if(!box)return;
  const tasks=[state.archive,state.back?.archive].filter(Boolean);
  const failed=tasks.some(task=>task.status==='failed'||task.status==='cancelled');
  const pending=tasks.some(task=>task.status==='uploading'||task.status==='pending');
  box.textContent=failed?'原照尚未完成上傳。資料會保留，按儲存可重試。':pending?'照片已準備好，可以繼續操作；原照正在背景上傳。':'';
  box.style.display=failed||pending?'block':'none';
}
function observeImageArchive(state,archive){archive?.promise.finally(()=>refreshImageUploadStatus(state));refreshImageUploadStatus(state);}
async function ensureImageArchives(state){
  const faces=[['正面',state.archive],['背面',state.back?.archive]];
  await Promise.all(faces.map(async([label,task])=>{if(task)try{await task.ensure();}catch(error){throw new Error(label+'原照上傳未完成：'+error.message+'。請保留此畫面再按儲存重試。');}}));
}
function showPreparedDraft(){
  const state=scanState;releasePreviews(state);
  const modal=ensureModal('akaffit-scan-draft'),front=state.processedFile||null,back=state.back?.processedFile;
  modal.innerHTML='<section style="box-sizing:border-box;width:min(100%,520px);max-height:92vh;overflow:auto;background:white;border-radius:24px;padding:20px"><h2 style="margin:0;font-size:21px">'+(state.existing?'補上名片背面':'掃描建立名片')+'</h2><p style="color:#64748b;line-height:1.6">正面必填、背面選填。兩面一起辨識，只儲存一張名片。'+(state.existing?'此操作更新原名片，不會新增；原資料優先保留，請核對後儲存。':'')+'</p>'+
    previewImage(state,front,state.frontUrl,'正面（必填）')+
    (!front&&(!state.frontUrl||state.frontLoadFailed)?'<label style="display:block;padding:14px;border:1px dashed #94a3b8;border-radius:12px">選擇正面圖片<input id="ak-front-input" type="file" accept="image/*" style="display:block;margin-top:8px"></label>':'')+
    previewImage(state,back,'','背面（選填）')+
    '<div style="display:flex;flex-wrap:wrap;gap:10px;margin:12px 0"><label style="'+scanButtonStyle+';background:#eff6ff;color:#2563eb">拍攝背面<input id="ak-back-camera" type="file" accept="image/*" capture="environment" style="display:none"></label><label style="'+scanButtonStyle+';background:#eff6ff;color:#2563eb">上傳背面<input id="ak-back-input" type="file" accept="image/*" style="display:none"></label>'+(back?'<button id="ak-remove-back" type="button" style="'+scanButtonStyle+';background:#f1f5f9">取消這次背面</button>':'')+'</div>'+
    '<p id="ak-upload-status" role="status" aria-live="polite" style="color:#64748b;font-size:13px;line-height:1.5"></p><div id="ak-scan-error" role="alert" aria-live="assertive" style="display:none;color:#b91c1c;background:#fef2f2;padding:12px;border-radius:12px;margin:12px 0;white-space:pre-wrap"></div>'+
    '<div style="display:grid;grid-template-columns:1fr 2fr;gap:10px"><button id="ak-cancel-scan" style="'+scanButtonStyle+';background:#e2e8f0">取消</button><button id="ak-start-ocr" style="'+scanButtonStyle+';background:#06c755;color:white">'+(back?'正反面一起辨識':'送出名片')+'</button></div></section>';
  modal.querySelector('#ak-cancel-scan').onclick=()=>{if(!state.busy)finishScan()};
  modal.querySelector('#ak-start-ocr').onclick=runOcrAndReview;
  for(const id of ['ak-back-camera','ak-back-input','ak-front-input']){const input=modal.querySelector('#'+id);if(input)input.onchange=()=>selectSide(input,id==='ak-front-input'?'front':'back',state);}
  const remove=modal.querySelector('#ak-remove-back');if(remove)remove.onclick=()=>{if(!state.busy){state.back?.archive?.cancel();state.back=null;state.savedBackUrl='';state.backCrop=null;showPreparedDraft();}};
  refreshImageUploadStatus(state);
}
function setScanBusy(modal,busy){
  modal?.querySelectorAll('button,input,textarea,select').forEach(el=>el.disabled=busy);
  if(!busy)modal?.querySelectorAll('[data-crop-status="needs_adjustment"] input[type="checkbox"]').forEach(el=>el.disabled=true);
}
async function selectSide(input,side,state){
  const file=input.files?.[0];input.value='';if(!file||state.busy)return;
  if(!actorStillMatches(state)){showScanError('登入或名片權限已變更，請重新開啟');return;}
  state.busy=true;const modal=document.getElementById('akaffit-scan-draft');setScanBusy(modal,true);clearScanError();
  let prepared;
  try{
    prepared=await prepareBusinessCardImage(file,side==='back'?'背面':'正面','collection',{deferUpload:true});
    if(!actorStillMatches(state))throw new Error('登入或名片權限已變更，請重新開啟');
    if(side==='back'){state.back?.archive?.cancel();state.back={file,processedFile:prepared.file,jobId:prepared.jobId,archive:prepared.archive};state.savedBackUrl='';state.backCrop=null;}
    else{state.archive?.cancel();Object.assign(state,{file,processedFile:prepared.file,jobId:prepared.jobId,archive:prepared.archive,frontUrl:'',frontLoadFailed:false,savedFrontUrl:''});}
    state.busy=false;showPreparedDraft();
    observeImageArchive(state,prepared.archive);
  }catch(error){prepared?.archive?.cancel();if(scanState!==state)return;state.busy=false;setScanBusy(modal,false);showScanError(error.message||'圖片處理失敗');}
}
function reviewFields(card){return FIELD_MAP.map(([key,label])=>{const control=key==='服務項目'||key==='社群其他'?'<textarea data-ak-field="'+escapeHtml(key)+'" rows="4" style="box-sizing:border-box;width:100%;padding:11px;border:1px solid #dbe3ee;border-radius:12px;font:inherit;line-height:1.55">'+escapeHtml(card[key]||'')+'</textarea>':'<input data-ak-field="'+escapeHtml(key)+'" value="'+escapeHtml(card[key]||'')+'" style="box-sizing:border-box;width:100%;padding:11px;border:1px solid #dbe3ee;border-radius:12px;font:inherit">';return '<label style="display:block;margin:9px 0;font-weight:800;color:#334155">'+label+control+'</label>';}).join('');}
function readReviewFields(root){const card={};root.querySelectorAll('[data-ak-field]').forEach(input=>{const key=input.dataset.akField;if(!key.startsWith('社群'))card[key]=input.value.trim();});const social=serializeSocialReviewFields(root);if(social)card['社群帳號']=social;return card;}
async function loadExistingFront(state){
  if(state.processedFile)return state.processedFile;
  if(!state.frontUrl)throw new Error('請先上傳名片正面');
  try{
    const response=await fetch(state.frontUrl,{signal:AbortSignal.timeout(30000)});
    if(!response.ok)throw new Error('無法讀取原名片正面');
    const blob=await response.blob();
    if(blob.size>15*1024*1024||!/^image\//.test(blob.type))throw new Error('原名片圖片無法辨識');
    state.processedFile=await compressCardImage(new File([blob],'card-front',{type:blob.type}));
    return state.processedFile;
  }catch{state.frontLoadFailed=true;throw new Error('無法讀取原名片正面，請重新上傳正面後再辨識');}
}
async function runOcrAndReview(){
  const state=scanState;if(state.busy)return;
  if(state.existing&&!state.back){showScanError('請先選擇要補上的背面圖片');return;}
  if(!actorStillMatches(state)){showScanError('登入或名片權限已變更，請重新開啟');return;}
  const modal=document.getElementById('akaffit-scan-draft');state.busy=true;clearScanError();setScanBusy(modal,true);
  const button=document.querySelector('#ak-start-ocr');if(button)button.textContent='AI 辨識中…';
  try{
    window.showCardOcrProgress?.('名片正反面辨識中',state.panel?.host);
    window.setCardOcrProgressStage?.(25,'AI 正在同時辨識文字、名片外框與業種...');
    const front=await loadExistingFront(state),dataUrl=await fileToDataUrl(front);
    const backUrl=state.back?await fileToDataUrl(state.back.processedFile):'';
    if(!actorStillMatches(state))throw new Error('登入或名片權限已變更，請重新開啟');
    const [ocr,frontQr,backQr]=await Promise.all([
      window.fetchAPI('recognizeCardWithGPT4o',{base64Image:dataUrl,...(backUrl?{base64BackImage:backUrl}:{}),deferImageUpload:true},true),
      detectLineQrUrl(front),state.back?detectLineQrUrl(state.back.processedFile):Promise.resolve('')
    ]);
    if(!actorStillMatches(state))throw new Error('登入或名片權限已變更，請重新開啟');
    if(!ocr||ocr.error||ocr.success===false||unwrapOcr(ocr).isBusinessCard===false)throw new Error(ocr?.error||'圖片無法辨識為名片');
    const localization=normalizedVisionLocalization(extractLocalization(ocr)||{}),useOriginalImage=localization.incomplete;
    const automaticCrop=useOriginalImage?null:await tryReviewCrop(front,localization);
    const cropFile=automaticCrop||front;
    const cropReview={front:state.existing&&state.frontUrl?{mode:'unchanged'}:reviewCropStatus(localization,automaticCrop)};
    let backCrop=null;
    if(state.back){const loc=unwrapOcr(ocr).backCardLocalization;if(!loc)throw new Error('缺少背面辨識結果，請重新辨識');const normalized=normalizedVisionLocalization(loc);const automaticBack=normalized.incomplete?null:await tryReviewCrop(state.back.processedFile,normalized);backCrop=automaticBack||state.back.processedFile;cropReview.back=reviewCropStatus(normalized,automaticBack);}
    if(!actorStillMatches(state))throw new Error('登入或名片權限已變更，請重新開啟');
    Object.assign(state,{ocr,localization,cropFile,backCrop,cropReview,qrLineUrl:frontQr||backQr,useOriginalImage,savedFrontUrl:'',savedBackUrl:'',cropConfirmed:{front:Boolean(state.existing&&state.frontUrl),back:!state.back}});
    state.busy=false;window.hideCardOcrProgress?.();closeModal('akaffit-scan-draft');showReview();
  }catch(error){if(scanState!==state)return;state.busy=false;window.hideCardOcrProgress?.();if(state.frontLoadFailed)showPreparedDraft();setScanBusy(modal,false);showScanError(error?.message||'名片辨識失敗');if(button)button.textContent='重新送出';}
}
async function tryReviewCrop(file,localization){
  // Canvas/decoder failures must not discard the successful OCR or be called OCR failures.
  try{return await cropByVisionLocalization(file,localization);}catch{return null;}
}
function reviewCropStatus(localization,cropped){
  if(cropped)return {mode:'auto',reason:''};
  const reason=localization.incomplete?'名片邊緣可能未完整入鏡':!localization.detected?'未找到可靠的名片外框':localization.cropConfidence<0.72?'名片外框定位信心不足':'名片外框未通過檢查或裁切未完成';
  return {mode:'needs_adjustment',reason};
}
function showReview(){
  const state=scanState;releasePreviews(state);
  const recognized=normalizeCardData(state.ocr,state.qrLineUrl),old=state.existing?normalizeCardData(state.existing):{};
  const merged=mergeReviewedFields(old,recognized),card=merged.fields,industry=readAiIndustrySuggestion(state.ocr);
  const modal=ensureModal('akaffit-card-review');
  modal.innerHTML='<section style="box-sizing:border-box;width:min(100%,560px);max-height:92vh;overflow:auto;background:#fff;border-radius:24px;padding:18px"><h2 style="margin:0">確認名片資料</h2><p style="color:#64748b;line-height:1.5">'+(state.existing?'將更新原本這張名片。既有聯絡資料優先保留；背面服務內容已補入，請核對後儲存。':'正反面合併為同一張名片，請核對資料後再儲存。')+'</p>'+
    (merged.conflicts.length?'<details style="background:#fff7ed;color:#9a3412;padding:12px;border-radius:12px"><summary>辨識結果與原資料不同，已保留原值（點開核對）</summary>'+merged.conflicts.map(key=>'<p>'+escapeHtml(key)+'：新辨識為「'+escapeHtml(recognized[key])+'」</p>').join('')+'如需修改，請在下方手動確認。</details>':'')+
    '<div id="ak-front-review">'+previewImage(state,state.existing&&state.frontUrl?null:state.cropFile,state.frontUrl,'正面')+'</div>'+sideReviewControls('front',Boolean(state.existing&&state.frontUrl),state)+
    (state.back?'<div id="ak-back-review">'+previewImage(state,state.backCrop,'','背面')+'</div>'+sideReviewControls('back',false,state):'')+
    '<div id="ak-review-fields">'+reviewFields(card)+'</div>'+(state.existing?'':industryReviewHtml(industry))+
    '<p id="ak-upload-status" role="status" aria-live="polite" style="color:#64748b;font-size:13px;line-height:1.5"></p><div id="ak-review-error" role="alert" style="color:#b91c1c;white-space:pre-wrap;margin-top:12px"></div><div style="display:grid;grid-template-columns:1fr 2fr;gap:10px;margin-top:14px"><button id="ak-review-cancel" style="'+scanButtonStyle+';background:#e2e8f0">返回調整</button><button id="ak-review-save" style="'+scanButtonStyle+';background:#06c755;color:white">'+(state.existing?'儲存至原名片':'儲存至名片收藏')+'</button></div></section>';
  if(!state.existing)wireIndustryControls(modal);
  for(const side of ['front','back'])wireSideReviewControls(state,side,modal);
  modal.querySelector('#ak-review-cancel').onclick=()=>{if(!state.busy){closeModal('akaffit-card-review');showPreparedDraft();}};
  modal.querySelector('#ak-review-save').onclick=()=>saveReviewedCard(modal);
  refreshImageUploadStatus(state);
}
function sideReviewControls(side,unchanged,state=scanState){
  if(unchanged)return '';
  const label=side==='front'?'正面':'背面',review=state.cropReview?.[side],pending=review?.mode==='needs_adjustment';
  const notice=pending?'<p role="status" style="color:#9a3412;background:#fff7ed;padding:12px;border-radius:12px">'+escapeHtml(review.reason)+'。文字辨識已完成，但圖片尚未裁切；請先調整'+label+'裁切，移除桌面背景。若原圖已是裁好的完整名片，才選擇保留原圖。</p>':review?.mode==='original'?'<p role="status">已選擇保留'+label+'完整原圖，不是自動裁切結果。</p>':'';
  return '<div id="ak-'+side+'-controls" data-crop-status="'+escapeHtml(review?.mode||'auto')+'" style="margin-bottom:18px">'+notice+'<button type="button" id="ak-adjust-'+side+'" style="'+scanButtonStyle+';background:#eff6ff;color:#2563eb">調整'+label+'裁切</button>'+(pending?'<button type="button" id="ak-original-'+side+'" style="'+scanButtonStyle+';background:#f1f5f9;color:#475569;margin:8px 0">原圖已是完整名片，保留原圖</button>':'')+'<label style="display:flex;align-items:center;gap:8px;min-height:48px"><input id="ak-confirm-'+side+'" type="checkbox" '+(pending?'disabled ':state.cropConfirmed?.[side]?'checked ':'')+'style="width:22px;height:22px">已確認'+label+'完整，沒有裁掉內容</label></div>';
}
function wireSideReviewControls(state,side,modal){
  const confirm=modal.querySelector('#ak-confirm-'+side),adjust=modal.querySelector('#ak-adjust-'+side),original=modal.querySelector('#ak-original-'+side);
  if(confirm)confirm.onchange=()=>{state.cropConfirmed[side]=state.cropReview?.[side]?.mode!=='needs_adjustment'&&confirm.checked;};
  if(adjust)adjust.onclick=()=>adjustReviewSide(state,side,modal);
  if(original)original.onclick=()=>{
    if(state.busy||!actorStillMatches(state))return;
    if(!window.confirm('僅適用於已裁好的完整名片。確認圖片沒有桌面背景，且姓名與聯絡資訊完整？'))return;
    state.cropReview[side]={mode:'original',reason:''};state.cropConfirmed[side]=true;
    refreshSideReviewControls(state,side,modal);
  };
}
function refreshSideReviewControls(state,side,modal){
  const controls=modal.querySelector('#ak-'+side+'-controls');
  if(controls)controls.outerHTML=sideReviewControls(side,false,state);
  wireSideReviewControls(state,side,modal);
}
async function adjustReviewSide(state,side,modal){
  if(state.busy||!actorStillMatches(state))return;
  state.busy=true;setScanBusy(modal,true);
  try{
    const file=await editCardSideImage(side==='front'?state.processedFile:state.back.processedFile,side==='front'?'正面':'背面');
    if(!file)return;
    if(!actorStillMatches(state))throw new Error('登入或名片權限已變更，請重新開啟');
    if(side==='front'){state.cropFile=file;state.savedFrontUrl='';}else{state.backCrop=file;state.savedBackUrl='';}
    (state.cropReview||={})[side]={mode:'manual',reason:''};
    state.cropConfirmed[side]=true;
    modal.querySelector('#ak-'+side+'-review').innerHTML=previewImage(state,file,'',side==='front'?'正面':'背面');
    refreshSideReviewControls(state,side,modal);
  }catch(e){modal.querySelector('#ak-review-error').textContent=e.message||'裁切失敗';}
  finally{state.busy=false;setScanBusy(modal,false);}
}
async function uploadFinalCrop(file){if(!file)return '';const dataUrl=await fileToDataUrl(file);const result=await window.fetchAPI('uploadImageToR2',{base64Image:dataUrl},true);const url=result?.url||result?.data?.url||'';if(!url)throw new Error(result?.error||'名片分離圖片儲存失敗');return url;}
function applyImage(card,url){if(!url)return card;card['名片圖檔']=url;let cfg=cardConfig(card);cfg.imgUrl=url;cfg.imgUrlLandscape=url;cfg.isPrivate=true;card['自訂名片設定']=JSON.stringify(cfg);return card;}
async function saveReviewedCard(modal){
  const state=scanState;if(state.busy)return;
  const errorBox=modal.querySelector('#ak-review-error'),button=modal.querySelector('#ak-review-save'),label=button.textContent;
  if(!actorStillMatches(state)){errorBox.textContent='登入或名片權限已變更，請重新開啟';return;}
  const unresolved=['front','back'].find(side=>state.cropReview?.[side]?.mode==='needs_adjustment');
  if(unresolved){errorBox.textContent='請先調整'+(unresolved==='front'?'正面':'背面')+'裁切；若原圖已是完整名片，請明確選擇保留原圖。';return;}
  if(state.cropConfirmed&&(!state.cropConfirmed.front||!state.cropConfirmed.back)){errorBox.textContent='請先逐面確認圖片完整；若位置不正確，點「調整裁切」。';return;}
  if(state.back&&!state.backCrop){errorBox.textContent='背面圖片尚未準備完成，請返回調整';return;}
  state.busy=true;state.panel?.onSaving(true);errorBox.textContent='';setScanBusy(modal,true);button.textContent='儲存中…';
  try{
    if([state.archive,state.back?.archive].some(task=>task&&task.status!=='completed'))button.textContent='照片上傳中…';
    await ensureImageArchives(state);
    if(!actorStillMatches(state))throw new Error('登入或名片權限已變更，請重新開啟');
    button.textContent='儲存中…';
    const card=readReviewFields(modal.querySelector('#ak-review-fields'));
    const frontUrl=state.existing&&state.frontUrl?state.frontUrl:(state.savedFrontUrl||await uploadFinalCrop(state.cropFile));
    if(!frontUrl)throw new Error('請先上傳並辨識名片正面');
    state.savedFrontUrl=frontUrl;
    const backUrl=state.backCrop?(state.savedBackUrl||await uploadFinalCrop(state.backCrop)):'';
    state.savedBackUrl=backUrl;
    if(!actorStillMatches(state))throw new Error('登入或名片權限已變更，請重新開啟');
    let cfg;
    if(state.existing){cfg=cardConfig(state.existing);}
    else{applyImage(card,frontUrl);applyIndustryClassification(card,readIndustryReview(modal));cfg=cardConfig(card);cfg.buttons=window.buildRecognizedCardButtons(card);}
    cfg=withCollectionImages(cfg,frontUrl,backUrl);
    for(const side of ['front','back']){const mode=state.cropReview?.[side]?.mode;if(['auto','manual','original'].includes(mode)){cfg.collectionImageReview={...cfg.collectionImageReview,[side]:{mode,confirmed:true}};}}
    card['自訂名片設定']=JSON.stringify(cfg);
    const rowId=state.existing?.rowId||state.existing?.row_id;
    const result=state.existing
      ?await window.fetchAPI('updateCard',{rowId,data:card},true)
      :await window.fetchAPI('saveCard',{...card,rowId:state.newRowId,userId:'',creatorId:state.actorId,'建檔者ID':state.actorId,'建檔人/備註':'掃描建立 by '+(window.currentUser?.name||'')},true);
    if(!result||result.success===false||result.error||(!state.existing&&!result.rowId))throw new Error(result?.error||'儲存失敗');
    if(!actorStillMatches(state)){if(scanState===state)finishScan();return;}
    if(state.existing){
      const stored=result.data||result;
      const savedConfig=stored['自訂名片設定']||stored.customConfig||stored.custom_config||card['自訂名片設定'];
      const updated={...state.existing,...card,...stored,'自訂名片設定':savedConfig,customConfig:savedConfig,custom_config:savedConfig};
      for(const list of [window.allCards,window.cardListRenderSource])if(Array.isArray(list)){const index=list.findIndex(c=>(c.rowId||c.row_id)===rowId);if(index>=0)list[index]={...list[index],...updated};}
      finishScan();window.openCardDetail?.(updated);window.showToast?.('背面與合併資料已儲存至原名片');
    }else{
      finishScan({saved:true});
      window.refreshPointBalanceBadge?.();
      if(!state.panel){window.showToast?.('客戶名片建立成功，業種對應已儲存');window.goPage?.('card');window.loadCardData?.({force:true});}
    }
  }catch(error){if(scanState!==state)return;state.busy=false;setScanBusy(modal,false);button.textContent=label;errorBox.textContent=error.message||'名片儲存失敗';refreshImageUploadStatus(state);}
  finally{state.panel?.onSaving(false);}
}
window.renderCollectedCardSides=function(card){
  const images=collectionImages(card),editable=window.canEditCardRecord?.(card);
  if(!images.front&&!images.back&&!editable)return '';
  return '<section style="margin:0 0 16px;padding:14px;border:1px solid #d1e6db;border-radius:16px;background:#f6fcf9"><h3 style="font-weight:800;margin:0 0 10px">名片正反面</h3><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px">'+['front','back'].map(side=>images[side]?'<figure style="margin:0"><figcaption>'+ (side==='front'?'正面':'背面')+'</figcaption><a href="'+escapeHtml(images[side])+'" target="_blank" rel="noopener"><img src="'+escapeHtml(images[side])+'" alt="名片'+(side==='front'?'正面':'背面')+'" style="width:100%;max-height:240px;object-fit:contain;background:#fff;border-radius:10px"></a>'+(editable?'<button type="button" data-repair-side="'+side+'" style="'+scanButtonStyle+';background:#eff6ff;color:#2563eb" onclick="window.repairCollectedCardSide(this.dataset.repairSide)">修正'+(side==='front'?'正面':'背面')+'圖片</button>':'')+'</figure>':'').join('')+'</div>'+(editable?'<button type="button" onclick="window.openCollectedCardBack()" style="'+scanButtonStyle+';margin-top:12px;background:#eff6ff;color:#2563eb">'+(images.back?'更換／重新辨識背面':'補上背面')+'</button>':'')+'</section>';
};
window.repairCollectedCardSide=async function(side){
  const card=window.currentCard;
  if(scanState.busy||!['front','back'].includes(side))return;
  if(!card||!window.canEditCardRecord?.(card)){window.showToast?.('沒有編輯此名片的權限',true);return;}
  const url=collectionImages(card)[side];if(!url)return;
  const rowId=card.rowId||card.row_id;
  finishScan();const state=scanState={existing:structuredClone(card),actorId:String(window.currentUserProfile?.userId||''),busy:true};
  const loadSource=async signal=>{
    let image;
    try {
      const response=await fetch(url,{signal});
      if(response.ok)image=await response.blob();
    } catch { /* Legacy images can display in an img element but refuse cross-origin fetch. */ }
    if(signal?.aborted || !actorStillMatches(state))throw new Error('登入或名片權限已變更，請重新開啟');
    if(image?.type?.startsWith('image/'))return image;
    const token=getLineToken();
    if(rowId&&token){
      const query=new URLSearchParams({rowId,side});
      const response=await fetch(workerApiUrl('/v1/collection-card-image?'+query),{
        headers:{authorization:'Bearer '+token},signal
      });
      if(response.ok){
        const stored=await response.blob();
        if(!signal?.aborted && actorStillMatches(state))return stored;
      }
    }
    throw new Error('無法讀取原圖，請重新上傳完整原照');
  };
  try{
    const file=await editCardSideImage(loadSource,side==='front'?'正面':'背面',{allowReplace:true});
    if(!file)return;
    if(!actorStillMatches(state))throw new Error('登入或名片權限已變更，請重新開啟');
    const savedUrl=await uploadFinalCrop(file);
    if(!actorStillMatches(state))throw new Error('登入或名片權限已變更，請重新開啟');
    const data=replaceCollectionImage(state.existing,side,savedUrl);
    const result=await window.fetchAPI('updateCard',{rowId,data},true);
    if(!result||result.error||result.success===false)throw new Error(result?.error||'圖片儲存失敗');
    if(!actorStillMatches(state))return;
    const stored=result.data||result,cfg=stored['自訂名片設定']||stored.customConfig||stored.custom_config||data['自訂名片設定'];
    const updated={...card,...data,...stored,'自訂名片設定':cfg,customConfig:cfg,custom_config:cfg};
    for(const list of [window.allCards,window.cardListRenderSource])if(Array.isArray(list)){const index=list.findIndex(c=>(c.rowId||c.row_id)===rowId);if(index>=0)list[index]={...list[index],...updated};}
    if((window.currentCard?.rowId||window.currentCard?.row_id)===rowId)window.openCardDetail?.(updated);
    window.showToast?.('名片圖片已修正，聯絡資料保持不變');
  }catch(e){window.showToast?.(e.message||'圖片修正失敗',true);}
  finally{if(scanState===state)finishScan();}
};
window.openCollectedCardBack=function(){
  const card=window.currentCard;if(!card||!window.canEditCardRecord?.(card)){window.showToast?.('沒有編輯此名片的權限',true);return;}
  if(scanState.busy)return;
  finishScan();scanState={existing:structuredClone(card),frontUrl:collectionImages(card).front,actorId:String(window.currentUserProfile?.userId||''),previewUrls:[],back:null};
  showPreparedDraft();
};
window.__A_KAFFIT_FULL_CARD_WORKFLOW__=true;
window.prepareBusinessCardImage=prepareBusinessCardImage;
window.recognizeCard=async function(input,panel){
  const file=input?.files?.[0];if(!file)return;input.value='';
  if(scanState.busy){panel?.onFinish({error:'另一張名片仍在處理中，請稍後重試。'});return;}
  if(panel&&!panel.isCurrent()){panel.onFinish({});return;}
  finishScan();const state=scanState={panel,actorId:String(window.currentUserProfile?.userId||''),newRowId:'CARD_'+crypto.randomUUID(),previewUrls:[],back:null,busy:true};
  if(panel){
    state.onPanelClose=()=>{if(scanState===state)finishScan();};
    panel.host.addEventListener('close',state.onPanelClose,{once:true});
  }
  window.showCardOcrProgress?.('名片辨識準備中',panel?.host);
  window.setCardOcrProgressStage?.(5,'照片已收到，正在準備辨識...');
  let prepared;
  try{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    if(!actorStillMatches(state))throw new Error('登入已變更，請重新開啟');
    window.setCardOcrProgressStage?.(8,'正在準備名片預覽...');
    prepared=await prepareBusinessCardImage(file,'正面','collection',{deferUpload:true});
    if(!actorStillMatches(state))throw new Error('登入已變更，請重新開啟');
    Object.assign(state,{file,processedFile:prepared.file,jobId:prepared.jobId,archive:prepared.archive,busy:false});
    window.hideCardOcrProgress?.();showPreparedDraft();
    observeImageArchive(state,prepared.archive);
  }catch(error){
    prepared?.archive?.cancel();
    if(scanState!==state)return;
    const message=error.message||'名片圖片處理失敗';
    if(panel){finishScan({error:message});return;}
    state.busy=false;window.hideCardOcrProgress?.();window.showToast?.(message,true);
  }
};
if(!installIndustryFilterBridge())setTimeout(installIndustryFilterBridge,0);
