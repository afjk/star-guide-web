// TDT greedy decoding ported from afjk/pico-local-voice-agent native/engine.cpp.
export function prepareWave(pcm) {
  if (pcm.length < 480 || pcm.length > 320000) throw new Error('発話は0.03〜20秒で入力してください。');
  const wave=new Float32Array((Math.floor(pcm.length/2560)+1)*2560-1);
  for(let i=0;i<pcm.length;i++) wave[i]=Math.max(-1,Math.min(1,pcm[i]));
  return {wave, frames:Math.floor((Math.floor(pcm.length/160)+7)/8)};
}
export async function decodeTdt(frames,vocab,predict,joint) {
  let pred=await predict(3072), count=0;
  const bytes=[], utf8=new TextEncoder();
  for(let i=0;i<frames && bytes.length<1024;) {
    let [tok,dt]=await joint(i,pred);
    if (!Number.isInteger(tok)||tok<0||tok>3072||!Number.isInteger(dt)||dt<0||dt>1000) throw Error('Haasの出力が不正です。');
    if(tok!==3072) {
      if(tok>=1 && tok<=256) bytes.push(tok-1);
      else bytes.push(...utf8.encode(vocab[tok]));
      pred=await predict(tok);count++;
    }
    if(tok===3072||count>=10) dt=Math.max(1,dt);
    if(dt) count=0;
    i+=dt;
  }
  return new TextDecoder().decode(Uint8Array.from(bytes)).trim();
}
