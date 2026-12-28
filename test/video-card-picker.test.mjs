import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const read = file => readFileSync(new URL('../'+file,import.meta.url),'utf8');
const videoUrl = 'https://example.org/card-media/video/synthetic.mp4';
const thumbnailUrl = 'https://example.org/first-frame.jpg';
const video = {cardType:'video',videoUrl,thumbnailUrl,videoDimensions:{url:videoUrl,width:720,height:1280}};
function harness({helper=true,cancel=false}={}) {
  const calls=[];
  let current;
  const env=vm.createContext({
    URL,URLSearchParams,console,history:{replaceState(){}},location:new URL('https://line.smartmenu.tw/'),
    document:{addEventListener(){},getElementById:()=>null},POINT_LIFF_ID:'1234-test',
    liff:{isLoggedIn:()=>true,isApiAvailable:key=>key==='shareTargetPicker',
      shareTargetPicker:async messages=>{calls.push(JSON.parse(JSON.stringify(messages)));return !cancel;}},
    showToast(){},fetchAPI:async (action,params)=>{
      if(action==='getPublicCardById' && params.rowId===current.rowId)return current;
      if(action==='getSocialLikeStats')return {totalLikes:3};
      throw Error('unexpected API '+action);
    }
  });
  env.window=env;
  const part=(file,from,to)=>{
    const source=read(file),i=source.indexOf(from),j=source.indexOf(to,i+from.length);
    assert(i>=0&&j>i,from);
    vm.runInContext(source.slice(i,j),env);
  };
  vm.runInContext(read('js/modules/ecard.js'),env);
  part('js/modules/cropper.js','function validVideoCardSize','async function readVideoCardFirstFrame');
  part('js/core.js','window.triggerFlexSharing =','// 模組公開介面');
  if(helper)part('js/config.js','window.actmasterShareTargetPicker =','window.closeActmasterLiffOrHome =');
  part('js/auth.js','function removeAutoShareParamsFromUrl','async function handleLineOAKeywordShareEntry');
  const share=async(cfg,rowId='CARD_VIDEO_sample')=>{
    current={rowId,name:'測試',customConfig:JSON.stringify({title:'測試名片',desc:'服務內容',buttons:[{l:'聯絡我',u:'https://example.org/contact'}],...cfg})};
    await env.handleAutoShareCardEntry(rowId,'referrer','network');
    return calls.at(-1);
  };
  return {env,calls,share};
}

test('a static card stays a single Flex and retains its attribution and contact actions',async()=>{
  const {share,calls}=harness();
  const messages=await share({imgUrl:'https://example.org/cover.jpg'},'CARD_standard');
  assert.equal(calls.length,1);
  assert.equal(messages.length,1);
  assert.equal(messages[0].type,'flex');
  const card=messages[0].contents;
  assert.equal(card.hero.type,'image');
  assert.equal(card.footer.contents[0].action.uri,'https://example.org/contact');
  const params=new URL(card.header.contents.at(-1).action.uri).searchParams;
  assert.equal(params.get('shareCardId'),'CARD_standard');
  assert.equal(params.get('share'),'1');
  assert.equal(params.get('ref'),'referrer');
  assert.equal(params.get('net'),'network');
});
test('cancelling cannot send a second copy or fall back to a web link',async()=>{
  const {share,calls,env}=harness({cancel:true});
  await share(video);
  assert.equal(calls.length,1);
  assert.equal(env.__lastFlexShareFailureReason,'cancelled_or_not_opened');
  assert.equal(env.__autoSharingCardFromLink,false);
});

for(const helper of [true,false]) test('red share transmits one native video and the same contact card in one picker call, helper='+helper,async()=>{
  const {share,calls}=harness({helper});
  const messages=await share(video);
  assert.equal(calls.length,1);
  assert.equal(messages.length,2);
  assert.deepEqual(messages[0],{type:'video',originalContentUrl:videoUrl,previewImageUrl:thumbnailUrl});
  assert.equal(messages[1].type,'flex');
  const card=messages[1].contents;
  assert.equal(card.type,'bubble');
  assert.equal(card.hero,undefined);
  assert.equal(card.body.contents[0].text,'測試名片');
  assert.equal(card.body.contents[1].text,'服務內容');
  assert.equal(card.footer.contents[0].action.uri,'https://example.org/contact');
  assert.equal(card.header.contents[0].contents[1].text,'3');
  const params=new URL(card.header.contents.at(-1).action.uri).searchParams;
  assert.equal(params.get('shareCardId'),'CARD_VIDEO_sample');
  assert.equal(params.get('share'),'1');
  assert.equal(params.get('ref'),'referrer');
  assert.equal(params.get('net'),'network');
});
test('default sharing and invalid native video pairs keep the original bubble unchanged',async()=>{
  const {env,calls}=harness();
  const bubble=env.buildLocalECardFlexMessage({rowId:'CARD_VIDEO_demo'},video,'https://example.org/card');
  await env.triggerFlexSharing(bubble,'影片');
  assert.equal(calls[0].length,1);
  assert.equal(calls[0][0].contents.hero.type,'video');
  await env.triggerFlexSharing(bubble,'影片',{nativeCardVideo:true});
  assert.equal(calls[1].length,2);
  assert.equal(bubble.hero.url,videoUrl);
  bubble.hero.previewUrl='';
  await env.triggerFlexSharing(bubble,'影片',{nativeCardVideo:true});
  assert.equal(calls[2].length,1);
  assert.equal(calls[2][0].contents.hero.url,videoUrl);
});
