import * as ort from 'onnxruntime-web/wasm';
import wasm from '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url';
import mjs from '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url';
import {prepareWave,decodeTdt} from './haas-decode.js';
ort.env.wasm.wasmPaths={wasm:new URL(wasm,self.location.href).href,mjs:new URL(mjs,self.location.href).href};
ort.env.wasm.numThreads=self.crossOriginIsolated ? 2 : 1;
const tensor=(data,dims)=>new ort.Tensor('float32',data,dims);
const scalar=(n)=>new ort.Tensor('int64',BigInt64Array.of(BigInt(n)),[1]);
const modelUrl=(root,file)=>new URL(file,root).href;
async function loadEncoder(root,progress){
  const url=modelUrl(root,'encoder.parts.json');
  const response=await fetch(url);
  if(response.status===404) return modelUrl(root,'encoder.onnx');
  if(!response.ok)throw Error('音声認識モデルの一覧を読み込めませんでした。');
  const {parts,total}=await response.json();
  if(!Number.isSafeInteger(total)||total<1||total>800_000_000||!Array.isArray(parts)||!parts.length||parts.length>32)
    throw Error('音声認識モデルの一覧が不正です。');
  const model=new Uint8Array(total);
  let offset=0,last=-1;
  const report=()=>{
    const percent=Math.floor(100*offset/total);
    if(percent!==last){last=percent;progress(offset,total);}
  };
  report();
  const append=bytes=>{
    if(offset+bytes.length>total)throw Error('音声認識モデルの容量が一致しません。');
    model.set(bytes,offset);offset+=bytes.length;report();
  };
  for(const part of parts){
    if(!/^encoder-[0-9]{2}\.part$/.test(part)) throw Error('音声認識モデルのファイル名が不正です。');
    const chunk=await fetch(modelUrl(root,part));
    if(!chunk.ok) throw Error('音声認識モデルの取得に失敗しました。再度お試しください。');
    if(!chunk.body){append(new Uint8Array(await chunk.arrayBuffer()));continue;}
    const reader=chunk.body.getReader();
    try{
      for(;;){const {value,done}=await reader.read();if(done)break;append(value);}
    }catch(e){await reader.cancel().catch(()=>{});throw e;}
    finally{reader.releaseLock();}
  }
  if(offset!==total)throw Error('音声認識モデルの容量が一致しません。');
  return model;
}
let models;
async function init(root,progress) {
  const options={executionProviders:['wasm'],graphOptimizationLevel:'all'};
  const v=await fetch(modelUrl(root,'vocab.txt'));
  if(!v.ok) throw Error('Haasのモデル未配置。READMEの手順で追加してください。');
  const rows=(await v.text()).replace(/\r/g,'').split('\n');
  if(rows.length===3073 && rows.at(-1)==='') rows.pop();
  if(rows.length!==3072) throw Error('Haasの語彙ファイルを読み込めません。READMEを確認してください。');
  const made=[];
  try{
    for(const f of ['encoder','predict','joint']) {
      const source=f==='encoder'?await loadEncoder(root,progress):modelUrl(root,f+'.onnx');
      if(f==='encoder')progress(0,0);
      made.push(await ort.InferenceSession.create(source,options));
    }
    return [...made,rows];
  }catch(e){await Promise.allSettled(made.map(s=>s.release()));throw e;}
}
async function transcribe(pcm) {
  const [enc,predictor,joiner,vocab]=await models;
  const {wave,frames}=prepareWave(pcm);
  let state;
  const result=await enc.run({wave:tensor(wave,[1,wave.length]),samples:scalar(pcm.length)});
  const audio=result.audio;
  const features=audio.data;
  try{
    if(!(features instanceof Float32Array)||features.length<frames*640) throw Error('Haasエンコーダーの形式が異なります。');
    const predict=async token=>{
      const inputs={token:scalar(token),hist:state?.h??tensor(new Float32Array(5760),[2,1,960,3]),mem:state?.c??tensor(new Float32Array(40960),[2,1,5,64,64])};
      const previous=state;
      try{state=await predictor.run(inputs);return state.pred;}
      finally{inputs.token.dispose();inputs.hist.dispose();inputs.mem.dispose();previous?.pred.dispose();}
    };
    const joint=async(i,pred)=>{
      const at=tensor(features.subarray(i*640,i*640+640),[1,640]);
      let id_dt;
      try{({id_dt}=await joiner.run({audio:at,pred}));return Array.from(id_dt.data,Number);}
      finally{at.dispose();id_dt?.dispose();}
    };
    return await decodeTdt(frames,vocab,predict,joint);
  }finally{audio.dispose();state?.pred.dispose();state?.h.dispose();state?.c.dispose();}
}
let busy=false;
self.onmessage=async({data})=>{
  if(busy){self.postMessage({id:data.id,error:'音声認識を処理中です。'});return;}
  busy=true;
  try{
    if(data.type==='init') {ort.env.wasm.numThreads=self.crossOriginIsolated&&data.threads===2?2:1;models=init(data.root,(loaded,total)=>self.postMessage({id:data.id,type:'progress',loaded,total}));await models;self.postMessage({id:data.id,ready:true});}
    else if(data.type==='transcribe'){if(!models)throw Error('Haasを先に読み込んでください。');self.postMessage({id:data.id,text:await transcribe(data.pcm)});}
  }catch(e){if(data.type==='init')models=undefined;self.postMessage({id:data.id,error:e.message??String(e)});}
  finally{busy=false;}
};
