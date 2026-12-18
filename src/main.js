import {MODEL_DIR,VERIFIED} from './irodori/worker/protocol.ts';
import {Engine,canThread} from './irodori/engine.ts';
import {MODELS} from './irodori/models.ts';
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
let llm,haas,speaker,turn,voice,recordStop,recording=false,lock=false,qReady=false,aReady=false,history=[];
const fileIds=['q-file','t-file'];
const voiceOut=()=>$('voice-out').checked;
function sync(){
  const active=Boolean(turn)||recording||lock;
  $('send').disabled=active||!qReady||(voiceOut()&&!tts.info);
  const missing=[!qReady?'返答生成':null,voiceOut()&&!tts.info?'読み上げ':null].filter(Boolean);
  const canCapture=window.isSecureContext&&typeof navigator.mediaDevices?.getUserMedia==='function';
  $('mic').disabled=recording ? !recordStop : active||missing.length>0||!canCapture;
  $('mic-hint').textContent=recording||active?'':!canCapture
    ? 'マイクを使うには、ChromeなどでHTTPSの公開ページを開いてください。'
    : missing.length?'マイクを使うには、先に「'+missing.join('」「')+'」を読み込んでください。'
    : aReady?'':'初回は「マイクで話す」を押すと、日本語音声認識を読み込みます。';
  $('mic').textContent=recording?'録音を終了':'マイクで話す';
  $('stop').disabled=!turn||turn.signal.aborted;
  $('clear').disabled=active;
  $('voice-out').disabled=active;
  $('load-q').disabled=active||qReady;$('load-q').textContent=qReady?'準備完了':'読み込む';
  $('load-t').disabled=active||Boolean(tts.info);$('load-t').textContent=tts.info?'準備完了':'読み込む';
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
  await withLoad('Qwen3',async()=>{
    qReady=false;
    if(llm) await llm.exit().catch(()=>{});
    llm=undefined;
    const [{Wllama,LoggerWithoutDebug},{default:url}]=await Promise.all([import('@wllama/wllama'),import('@wllama/wllama/esm/wasm/wllama.wasm?url')]);
    const next=new Wllama({default:new URL(url,location.href).href},{logger:LoggerWithoutDebug});
    const config={n_ctx:1024,n_batch:128,n_gpu_layers:0,n_threads:threads};
    try{
      if(file) await next.loadModel([file],config);
      else await next.loadModelFromUrl('https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/d7f544eead698dbd1f15126ef60b45a1e1933222/Qwen3-1.7B-Q4_K_M.gguf',{...config,progressCallback:({loaded,total})=>{if(total)status('Qwen3を取得中 '+Math.min(100,Math.floor(100*loaded/total))+'%');}});
      if(!next.isModelLoaded())throw Error('モデルを起動できませんでした。');
      llm=next;qReady=true;
    }catch(e){await next.exit().catch(()=>{});throw e;}
  });
}
async function tLoad(file){
  await withLoad('Irodori',async()=>{
    const runtime=await fetch(import.meta.env.BASE_URL+'wasm/irodori-st.wasm',{method:'HEAD'});
    if(!runtime.ok||!(runtime.headers.get('content-type')??'').includes('application/wasm'))
      throw Error('WASMが未準備です。READMEの手順で準備してください。');
    if(file){
      if(file.size<1000000) throw Error('IrodoriのモデルGGUFを選択してください。');
      await tts.open({kind:'file',file},'int8',threads);voice=undefined;
      return;
    }
    const m=MODELS[0];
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
    await tts.open({kind:'opfs',name:m.file},'int8',threads);
    voice=undefined;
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
        const settings={text,seed:127,voice};
        const result=await tts.synthesize(settings,{audio:samples=>{
          if(ctrl.signal.aborted)return;
          speaker.play(samples,info.sample_rate,firstAudio?null:delay=>{
            firstAudio=true;stamp('ttstime',performance.now()-t);stamp('total',performance.now()-started+delay);status('読み上げ中…');
          });
        }},canThread()?abort:null);
        if(!voice&&result.latent_frames>0)voice={key:'session-guide',kind:'latent',data:result.latent,length:result.latent_frames};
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
tts.onLost=e=>{voice=undefined;status('読み上げエンジンが停止しました：'+e.message);sync();};
sync();
