import {MODEL_DIR,VERIFIED} from './irodori/worker/protocol.ts';
import {Engine,canThread} from './irodori/engine.ts';
import {MODELS} from './irodori/models.ts';
import {LLMS,PRESET_VOICES,REFERENCE_RATE,VOICE_SAMPLE} from './catalog.js';
import {compatibleVoice,voiceInput,voicesRequest} from './voice-store.js';
import {Speaker,capture} from './audio.js';
import {messages,Sentences,boundedThreads} from './conversation.js';
const $=id=>document.getElementById(id);
// Pages cannot set COOP/COEP itself. Upgrade only this project's scope.
if (!crossOriginIsolated && navigator.serviceWorker && !sessionStorage.getItem('star-coi-attempt')) {
  const reload = () => {
    if (sessionStorage.getItem('star-coi-attempt')) return;
    sessionStorage.setItem('star-coi-attempt','1');
    location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange',reload,{once:true});
  navigator.serviceWorker.register(import.meta.env.BASE_URL+'isolate.js').then(()=>{
    if (navigator.serviceWorker.controller) reload();
  }).catch(()=>{});
}
const threads=boundedThreads(canThread(),navigator.hardwareConcurrency);
const status=(msg)=>{$('status').textContent=msg;};
$('mode').textContent=threads>1?'ローカル CPU · '+threads+'スレッド':'ローカル CPU · 1スレッド';
const tts=new Engine();
let llm,haas,speaker,turn,recordStop,recording=false,lock=false,qReady=false,aReady=false,history=[];
let qLoaded,tLoaded, qName='',tName='', voiceStop, voiceCancelled=false;
let savedVoices=[],voiceStoreReady=false;
const sessionVoices=new Map();
const voiceStatus=msg=>{$('voice-status').textContent=msg;};
const preference=(key,value)=>{
  try{return value===undefined?localStorage.getItem('star-guide:'+key):localStorage.setItem('star-guide:'+key,value);}
  catch{return null;}
};
function options(el,entries,selected){
  el.replaceChildren(...entries.map(({id,name})=>new Option(name,id)));
  el.value=entries.some(x=>x.id===selected)?selected:entries[0]?.id??'';
}
options($('q-model'),LLMS.map(x=>({...x,name:`${x.name} · ${x.size}`})),preference('q')??'1.7b');
options($('t-model'),MODELS.map(x=>({...x,name:`${x.name} · 約${(x.size/1e9).toFixed(2)} GB`})),preference('t'));
function renderVoices(wanted=$('voice-choice').value||preference('voice')){
  options($('voice-choice'),[...PRESET_VOICES,...savedVoices.map(v=>({id:v.id,name:`${v.name}（録音）`}))],wanted);
}
renderVoices();
function selectedVoice(){
  const id=$('voice-choice').value;
  const saved=savedVoices.find(v=>v.id===id);
  if(saved&&!compatibleVoice(saved,tts.info))throw Error('この声は現在の読み上げモデルに対応していません。元のモデルに戻すか、別の声を選んでください。');
  return {id,seed:PRESET_VOICES.find(p=>p.id===id)?.seed??127,saved};
}
function rememberPreset(v,result){
  if(!v.saved&&result.samples>0&&result.latent_frames>0&&!sessionVoices.has(v.id))
    sessionVoices.set(v.id,{key:`preset:${v.id}`,kind:'latent',data:result.latent,length:result.latent_frames});
}
function speechSettings(v,text){return {text,seed:v.seed,voice:v.saved?voiceInput(v.saved):sessionVoices.get(v.id)};}
void voicesRequest('readonly',store=>store.getAll()).then(rows=>{
  savedVoices=rows.filter(v=>typeof v.id==='string'&&typeof v.name==='string').sort((a,b)=>a.created-b.created);
  voiceStoreReady=true;renderVoices(preference('voice'));announceVoice();sync();
}).catch(()=>{voiceStatus('このブラウザでは録音した声を保存できません。合成ボイスは利用できます。');sync();});
const fileIds=['q-file','t-file'];
const voiceOut=()=>$('voice-out').checked;
function sync(){
  const active=Boolean(turn)||recording||lock;
  const saved=savedVoices.find(v=>v.id===$('voice-choice').value);
  const voiceMismatch=voiceOut()&&Boolean(tts.info)&&Boolean(saved)&&!compatibleVoice(saved,tts.info);
  $('send').disabled=active||!qReady||(voiceOut()&&!tts.info)||voiceMismatch;
  const missing=[!qReady?'返答生成':null,voiceOut()&&!tts.info?'読み上げ':null].filter(Boolean);
  const canCapture=window.isSecureContext&&typeof navigator.mediaDevices?.getUserMedia==='function';
  $('mic').disabled=recording ? !recordStop : active||missing.length>0||voiceMismatch||!canCapture;
  $('mic-hint').textContent=recording||active?'':!canCapture
    ? 'マイクを使うには、ChromeなどでHTTPSの公開ページを開いてください。'
    : missing.length?'マイクを使うには、先に「'+missing.join('」「')+'」を読み込んでください。'
    : voiceMismatch?'この読み上げモデルに対応する声を選ぶか、読み上げをオフにしてください。'
    : aReady?'':'初回は「マイクで話す」を押すと、日本語音声認識を読み込みます。';
  $('mic').textContent=recording?'録音を終了':'マイクで話す';
  $('stop').disabled=!turn||turn.signal.aborted;
  $('clear').disabled=active;
  $('voice-out').disabled=active;
  const qDone=qReady&&qLoaded===$('q-model').value;
  const tDone=Boolean(tts.info)&&tLoaded===$('t-model').value;
  $('load-q').disabled=active||qDone;$('load-q').textContent=qDone?'準備完了':qReady?'切り替える':'読み込む';
  $('load-t').disabled=active||tDone;$('load-t').textContent=tDone?'準備完了':tts.info?'切り替える':'読み込む';
  $('q-current').textContent=qReady?'使用中：'+qName:'未読み込み';
  $('t-current').textContent=tts.info?'使用中：'+tName:'未読み込み';
  for(const id of ['q-model','t-model','voice-choice','voice-name'])$(id).disabled=active;
  $('voice-preview').disabled=active||!tts.info||(Boolean(saved)&&!compatibleVoice(saved,tts.info));
  $('voice-delete').hidden=!saved;
  $('voice-delete').disabled=active;
  $('voice-record').disabled=voiceStop?false:active||!tts.info?.codec_sha256||!canCapture||!voiceStoreReady||savedVoices.length>=20;
  $('voice-record').textContent=voiceStop?'録音を終了して登録':'録音して登録';
  $('voice-cancel').hidden=!voiceStop;
  $('load-a').disabled=active||aReady;$('load-a').textContent=aReady?'準備完了':'読み込む';
  fileIds.forEach(id=>{$(id).disabled=active;});
}
async function withLoad(label,fn){
  if(lock||turn||recording)return;
  lock=true;sync();status(label+'を読み込み中…');
  try{await fn();status(label+'の準備ができました。');}
  catch(e){status(label+'を読み込めません：'+(e.message??e));}
  finally{lock=false;sync();}
}
async function qLoad(file){
  const selected=LLMS.find(m=>m.id===$('q-model').value);
  const label=file?.name??selected.name;
  await withLoad(label,async()=>{
    qReady=false;
    if(llm) await llm.exit().catch(()=>{});
    llm=undefined;
    const [{Wllama,LoggerWithoutDebug},{default:url}]=await Promise.all([import('@wllama/wllama'),import('@wllama/wllama/esm/wasm/wllama.wasm?url')]);
    const next=new Wllama({default:new URL(url,location.href).href},{logger:LoggerWithoutDebug});
    const config={n_ctx:1024,n_batch:128,n_gpu_layers:0,n_threads:threads};
    try{
      if(file) await next.loadModel([file],config);
      else await next.loadModelFromUrl(selected.url,{...config,progressCallback:({loaded,total})=>{if(total)status(label+'を取得中 '+Math.min(100,Math.floor(100*loaded/total))+'%');}});
      if(!next.isModelLoaded())throw Error('モデルを起動できませんでした。');
      llm=next;qReady=true;qLoaded=file?null:selected.id;qName=label;
    }catch(e){await next.exit().catch(()=>{});throw e;}
  });
}
async function tLoad(file){
  const m=MODELS.find(x=>x.id===$('t-model').value);
  const label=file?.name??m.name;
  await withLoad(label,async()=>{
    const runtime=await fetch(import.meta.env.BASE_URL+'wasm/irodori-st.wasm',{method:'HEAD'});
    if(!runtime.ok||!(runtime.headers.get('content-type')??'').includes('application/wasm'))
      throw Error('WASMが未準備です。READMEの手順で準備してください。');
    if(file){
      if(file.size<1000000) throw Error('IrodoriのモデルGGUFを選択してください。');
      sessionVoices.clear();await tts.open({kind:'file',file},'int8',threads);tLoaded=null;tName=label;announceVoice();
      return;
    }
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle(MODEL_DIR,{create:true});
    let cached=false;
    try {
      const marker=await (await dir.getFileHandle(m.file+VERIFIED)).getFile();
      const data=await (await dir.getFileHandle(m.file)).getFile();
      cached=data.size===m.size && (await marker.text()).trim()===m.sha256;
    } catch(e){if(e.name!=='NotFoundError')throw e;}
    if(!cached)
      await tts.download({...m,name:m.file},threads,(phase,done,total)=>status('Irodori '+(phase==='download'?'取得':'検証')+'中 '+(total?Math.min(100,Math.floor(100*done/total))+'%':''))).done;
    sessionVoices.clear();
    await tts.open({kind:'opfs',name:m.file},'int8',threads);
    tLoaded=m.id;tName=label;announceVoice();
  });
}
function createAsr(){
  const worker=new Worker(new URL('./haas.worker.js',import.meta.url),{type:'module'});
  let current;
  worker.onmessage=({data})=>{if(!current||data.id!==current.id)return;const p=current;current=undefined;data.error?p.reject(Error(data.error)):p.resolve(data);};
  worker.onerror=()=>{current?.reject(Error('Haasの音声認識エンジンを起動できません。'));current=undefined;worker.terminate();aReady=false;haas=undefined;sync();};
  let id=0;
  return {request:(type,data,transfer=[])=>new Promise((resolve,reject)=>{if(current){reject(Error('音声認識中です。'));return;}current={id:++id,resolve,reject};worker.postMessage({type,id,...data},transfer);}),close:()=>worker.terminate()};
}
async function prepareAsr(){
  if(aReady)return;
  const next=createAsr();
  try{await next.request('init',{root:new URL('haas/',new URL(import.meta.env.BASE_URL,location.href)).href});haas=next;aReady=true;}
  catch(e){next.close();throw e;}
}
async function aLoad(){await withLoad('日本語音声認識',prepareAsr);}
function line(role,body){
  $('empty')?.remove();
  const p=document.createElement('p');p.className='message '+role;
  const title=document.createElement('strong');title.textContent=role==='you'?'あなた':'星空ガイド';
  const value=document.createElement('span');value.textContent=body;
  p.append(title,value);$('conversation').append(p);$('conversation').scrollTop=$('conversation').scrollHeight;
  return value;
}
const stamp=(key,t)=>{$(key).textContent=Math.round(t)+' ms';};
function resetTimes(){for(const id of ['asrtime','llmtime','ttstime','total'])$(id).textContent='—';}
async function speak(question,started,asrMs){
  const withVoice=voiceOut();
  if(!qReady||(withVoice&&!tts.info)||turn||lock)return;
  const ctrl=new AbortController();turn=ctrl;sync();resetTimes();
  let firstText=false,firstAudio=false,answer='',ttsError,queue=Promise.resolve();
  const abort=new Int32Array(canThread()?new SharedArrayBuffer(4):new ArrayBuffer(4));
  ctrl.signal.addEventListener('abort',()=>{speaker?.stop();if(!withVoice)return;if(canThread())Atomics.store(abort,0,1);else tts.stop();});
  try{
    const chosen=withVoice?selectedVoice():null;
    if(withVoice){speaker??=new Speaker();await speaker.enable();}
    if(asrMs!=null)stamp('asrtime',asrMs);
    line('you',question);const bubble=line('guide','');
    const before=performance.now();
    status('考え中…');
    const sentence=new Sentences(text=>{
      if(!withVoice)return;
      queue=queue.then(async()=>{
        if(ctrl.signal.aborted||ttsError)return;
        const t=performance.now();
        const info=tts.info;if(!info)throw Error('読み上げモデルの読み込みが必要です。');
        const settings=speechSettings(chosen,text);
        const result=await tts.synthesize(settings,{audio:samples=>{
          if(ctrl.signal.aborted)return;
          speaker.play(samples,info.sample_rate,firstAudio?null:delay=>{
            firstAudio=true;stamp('ttstime',performance.now()-t);stamp('total',performance.now()-started+delay);status('読み上げ中…');
          });
        }},canThread()?abort:null);
        if(!ctrl.signal.aborted)rememberPreset(chosen,result);
      }).catch(e=>{if(!ctrl.signal.aborted)ttsError=e;});
    });
    await llm.createChatCompletion({messages:messages(history,question),max_tokens:96,temperature:0.7,top_p:0.8,
      chat_template_kwargs:{enable_thinking:false},abortSignal:ctrl.signal,stream:true,onData:chunk=>{
        const delta=chunk.choices?.[0]?.delta?.content;
        if(!delta||ctrl.signal.aborted)return;
        if(!firstText){firstText=true;stamp('llmtime',performance.now()-before);}
        answer+=delta;bubble.textContent=answer;sentence.push(delta);
      }});
    if(!ctrl.signal.aborted)sentence.finish();
    await queue;
    if(ctrl.signal.aborted){status('返答を止めました。');return;}
    if(!answer.trim())throw Error('返答が空でした。別の言い方で試してください。');
    history.push({question,answer});history=history.slice(-3);
    if(ttsError)throw ttsError;
    if(withVoice){
      if(!firstAudio)throw Error('音声が出力されませんでした。');
      await speaker.drain();
    }
    status(ctrl.signal.aborted?'返答を止めました。':'次の質問をどうぞ。');
  }catch(e){
    const stopped=ctrl.signal.aborted;
    if(!stopped)ctrl.abort();
    await queue;
    status(stopped?'返答を止めました。':'返答に失敗しました：'+(e.message??e));
  }finally{turn=undefined;sync();}
}
$('voice-out').onchange=()=>{sync();status(voiceOut()?'読み上げを有効にしました。':'文字だけで返答します。');};
function announceVoice(){
  const saved=savedVoices.find(v=>v.id===$('voice-choice').value);
  voiceStatus(!tts.info?'声を試聴・登録するには、先に読み上げモデルを読み込んでください。'
    :saved&&!compatibleVoice(saved,tts.info)?'この声は現在の読み上げモデルに対応しません。別の声を選んでください。'
    :!voiceStoreReady?'合成ボイスを試聴できます。ブラウザの保存機能が使えない場合は録音を登録できません。'
    :savedVoices.length>=20?'登録は20件までです。新しく録音するには、不要な声を削除してください。'
    :'声を選んで試聴できます。選んだ声で次の返答を読み上げます。');
}
for(const [id,key] of [['q-model','q'],['t-model','t']])$(id).onchange=()=>{preference(key,$(id).value);sync();};
$('voice-choice').onchange=()=>{preference('voice',$('voice-choice').value);announceVoice();sync();};
$('voice-preview').onclick=async()=>{
  if($('voice-preview').disabled)return;
  const ctrl=new AbortController();turn=ctrl;sync();
  const abort=canThread()?new Int32Array(new SharedArrayBuffer(4)):null;
  ctrl.signal.addEventListener('abort',()=>{speaker?.stop();if(abort)Atomics.store(abort,0,1);else tts.stop();});
  try{
    const v=selectedVoice(), info=tts.info;
    speaker??=new Speaker();await speaker.enable();
    if(ctrl.signal.aborted)return;
    voiceStatus('試聴音声を生成中…');
    const r=await tts.synthesize(speechSettings(v,VOICE_SAMPLE),{audio:samples=>{
      if(!ctrl.signal.aborted)speaker.play(samples,info.sample_rate);
    }},abort);
    if(!ctrl.signal.aborted)rememberPreset(v,r);
    await speaker.drain();
    voiceStatus(ctrl.signal.aborted?'試聴を止めました。':'この声で返答を読み上げます。');
  }catch(e){voiceStatus(ctrl.signal.aborted?'試聴を止めました。':'試聴に失敗しました：'+(e.message??e));}
  finally{turn=undefined;sync();}
};
$('voice-record').onclick=async()=>{
  if(voiceStop){const stop=voiceStop;voiceStop=undefined;stop();sync();return;}
  if($('voice-record').disabled)return;
  const info=tts.info;
  const name=$('voice-name').value.trim()||'録音 '+new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'});
  lock=true;voiceCancelled=false;sync();voiceStatus('マイクを準備中…');
  try{
    speaker??=new Speaker();await speaker.enable();
    const samples=await capture(speaker.ctx,stop=>{
      voiceStop=stop;sync();voiceStatus('録音中。「こんばんは。今日は星空を見に来ました。」など、普段どおりに話してください。');
    },{rate:REFERENCE_RATE,maxMs:8000,minMs:1500});
    voiceStop=undefined;sync();
    if(voiceCancelled)return;
    voiceStatus('この端末で声の特徴を登録中…');
    const encoded=await tts.encode(samples,REFERENCE_RATE,true);
    const voice={id:crypto.randomUUID(),name,codec:info.codec_sha256,frames:encoded.frames,latent:encoded.latent,created:Date.now()};
    if(!compatibleVoice(voice,info))throw Error('録音から声の特徴を作れませんでした。');
    await voicesRequest('readwrite',store=>store.add(voice));
    savedVoices.push(voice);renderVoices(voice.id);preference('voice',voice.id);$('voice-name').value='';
    voiceStatus('「'+name+'」を登録しました。試聴できます。');
  }catch(e){if(!voiceCancelled)voiceStatus('声を登録できませんでした：'+(e.name==='NotAllowedError'?'ブラウザでマイクを許可してください。':(e.message??e)));}
  finally{voiceStop=undefined;lock=false;sync();}
};
$('voice-cancel').onclick=()=>{
  if(!voiceStop)return;
  voiceCancelled=true;const stop=voiceStop;voiceStop=undefined;stop();voiceStatus('録音をキャンセルしました。保存していません。');sync();
};
$('voice-delete').onclick=async()=>{
  const v=savedVoices.find(x=>x.id===$('voice-choice').value);
  if(!v||$('voice-delete').disabled||!confirm('「'+v.name+'」をこのブラウザから削除しますか？'))return;
  lock=true;sync();
  try{
    await voicesRequest('readwrite',store=>store.delete(v.id));
    savedVoices=savedVoices.filter(x=>x.id!==v.id);renderVoices('default');preference('voice','default');
    await tts.forget(v.id).catch(()=>{});
    voiceStatus('登録した声を削除しました。');
  }catch(e){voiceStatus('声を削除できませんでした：'+(e.message??e));}
  finally{lock=false;sync();}
};
$('load-q').onclick=()=>void qLoad();
$('load-t').onclick=()=>void tLoad();
$('load-a').onclick=()=>void aLoad();
$('q-file').onchange=e=>{const f=e.target.files[0];if(f) void qLoad(f);e.target.value='';};
$('t-file').onchange=e=>{const f=e.target.files[0];if(f) void tLoad(f);e.target.value='';};
$('ask').onsubmit=e=>{e.preventDefault();const q=$('question').value.trim();if(!q||$('send').disabled)return;$('question').value='';void speak(q,performance.now());};
$('stop').onclick=()=>{turn?.abort();sync();};
$('clear').onclick=()=>{history=[];const node=document.createElement('p');node.id='empty';node.className='quiet';node.textContent='例えば「冬の星座で見つけやすいのは？」';$('conversation').replaceChildren(node);resetTimes();};
$('mic').onclick=async()=>{
  if(recordStop){recordStop();recordStop=undefined;sync();return;}
  if($('mic').disabled||recording||lock||turn)return;
  recording=true;sync();status('マイクを準備中…');
  try{
    speaker??=new Speaker();await speaker.enable();
    if(!aReady){status('日本語音声認識を読み込み中…');await prepareAsr();}
    status('マイクを準備中…');
    let started;
    const samples=await capture(speaker.ctx,stop=>{
      recordStop=()=>{started=performance.now();stop();};sync();status('録音中。話し終えたら「録音を終了」を押してください。');
    });
    recordStop=undefined;sync();
    const before=performance.now();status('音声を認識中…');
    const {text}=await haas.request('transcribe',{pcm:samples},[samples.buffer]);
    if(!text)throw Error('発話を認識できませんでした。');
    recording=false;
    await speak(text.slice(0,160),started??before,performance.now()-before);
  }catch(e){
    const hint=e.name==='NotAllowedError'?'Chromeでこのページのマイクを許可してください。Macの「プライバシーとセキュリティ → マイク」でChromeが許可されているかも確認してください。'
      :e.name==='NotFoundError'?'マイクが見つかりません。Macの入力デバイスを確認してください。':(e.message??e);
    status('音声入力：'+hint);
  }
  finally{recording=false;recordStop=undefined;sync();}
};
tts.onLost=e=>{sessionVoices.clear();status('読み上げエンジンが停止しました：'+e.message);sync();};
sync();
