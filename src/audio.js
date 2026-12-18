export class Speaker {
  constructor(){this.ctx=new AudioContext();this.end=0;this.sources=new Set();}
  async enable(){await this.ctx.resume();}
  play(samples,rate,onFirst) {
    if(!samples.length||this.ctx.state!=='running') return;
    const b=this.ctx.createBuffer(1,samples.length,rate);
    b.copyToChannel(samples,0);
    const s=this.ctx.createBufferSource();s.buffer=b;s.connect(this.ctx.destination);
    const at=Math.max(this.ctx.currentTime+0.04,this.end);
    onFirst?.(Math.max(0,at-this.ctx.currentTime)*1000);
    s.start(at);this.end=at+b.duration;this.sources.add(s);
    s.onended=()=>this.sources.delete(s);
  }
  stop(){for(const s of this.sources){try{s.stop();}catch{}}this.sources.clear();this.end=this.ctx.currentTime;}
  async drain(){while(this.sources.size)await new Promise(r=>setTimeout(r,40));}
}
export async function capture(audio,stopped,{rate=16000,maxMs=19500,minMs=30}={}){
  const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
  let rec, timer;
  try{
    const chunks=[];
    const output=new Promise((resolve,reject)=>{
      try{rec=new MediaRecorder(stream);}catch(e){reject(e);return;}
      rec.ondataavailable=e=>chunks.push(e.data);
      rec.onstop=()=>resolve(new Blob(chunks,{type:rec.mimeType}));
      rec.onerror=e=>reject(e.error??Error('録音できません。'));
      rec.start();
    });
    if(!rec) return await output;
    const stop=()=>{if(rec.state!=='inactive')rec.stop();stream.getTracks().forEach(track=>track.stop());};
    stopped(stop);timer=setTimeout(stop,maxMs);
    const file=await output;
    if(!file.size) throw Error('音声がありません。');
    const decoded=await audio.decodeAudioData(await file.arrayBuffer());
    const n=Math.min(Math.floor(maxMs*rate/1000),Math.floor(decoded.duration*rate));
    if(n<Math.ceil(minMs*rate/1000)) throw Error('録音が短すぎます。');
    const resampler=new OfflineAudioContext(1,n,rate);
    const src=resampler.createBufferSource();src.buffer=decoded;src.connect(resampler.destination);src.start();
    const mono=(await resampler.startRendering()).getChannelData(0);
    let power=0;for(const sample of mono)power+=sample*sample;
    if(Math.sqrt(power/mono.length)<0.002) throw Error('声を検出できませんでした。');
    return mono;
  }finally{clearTimeout(timer);stream.getTracks().forEach(t=>t.stop());}
}
