import {test} from 'node:test';
import assert from 'node:assert/strict';
import {messages,Sentences,boundedThreads} from '../src/conversation.js';
import {prepareWave,decodeTdt} from '../src/haas-decode.js';
test('stops at 3 previous turns and retains their order',()=>{
  const out=messages(Array.from({length:5},(_,i)=>({question:'q'+i,answer:'a'+i})),'今の質問');
  assert.deepEqual(out.slice(1).map(x=>x.content),['q2','a2','q3','a3','q4','a4','今の質問']);
});
test('dispatches first sentence before stream ends and flushes trailing sentence',()=>{
  const read=[];const s=new Sentences(x=>read.push(x));
  s.push('月は');s.push('丸いです。冬');
  assert.deepEqual(read,['月は丸いです。']);
  s.push('の空にも見えます');s.finish();
  assert.deepEqual(read,['月は丸いです。','冬の空にも見えます']);
});
test('no punctuation-only chunks, no duplicate flush',()=>{
  const read=[];const s=new Sentences(x=>read.push(x));s.push('!?\nこんにちは！');s.finish();s.finish();assert.deepEqual(read,['こんにちは！']);
});
test('keeps browser thread demand bounded',()=>{
  assert.equal(boundedThreads(true,64),4);assert.equal(boundedThreads(false,12),1);assert.equal(boundedThreads(true,1),1);
});
test('Haas expects exact aligned waveform and clips audio',()=>{
  assert.throws(()=>prepareWave(new Float32Array(479)));
  const pcm=new Float32Array(16000);pcm[3]=2;
  const {wave,frames}=prepareWave(pcm);
  assert.equal(wave.length,17919);assert.equal(frames,13);assert.equal(wave[3],1);
});
test('Haas TDT joins byte tokens to multibyte UTF-8, then vocab',async()=>{
  const tokens=[...new TextEncoder().encode('星')].map(b=>[b+1,0]);
  tokens.push([299,0],[3072,1],[3072,1]);
  const vocab=Array(3072).fill('');vocab[299]='空';
  const prediction=[];
  const text=await decodeTdt(2,vocab,async tok=>{prediction.push(tok);return tok;},async()=>tokens.shift());
  assert.equal(text,'星空');assert.equal(prediction[0],3072);
});
test('Haas TDT advances when duration or blank stalls; bad output fails',async()=>{
  let n=0;const vocab=Array(3072).fill('');vocab[299]='星';
  assert.equal(await decodeTdt(1,vocab,async()=>0,async()=>{n++;return [299,0];}),'星'.repeat(10));assert.equal(n,10);
  assert.equal(await decodeTdt(2,vocab,async()=>0,async()=>[3072,0]),'');
  await assert.rejects(decodeTdt(2,vocab,async()=>0,async()=>[9999,-1]),/出力/);
});

test('general conversation and custom instructions replace the astronomy role',()=>{
  assert.match(messages([],'質問',{mode:'general'})[0].content,/話題を限定せず/);
  assert.doesNotMatch(messages([],'質問',{mode:'general'})[0].content,/星空ガイド/);
  assert.deepEqual(messages([],'質問',{mode:'custom',instruction:'  あなたは旅行案内人です。  '})[0],{role:'system',content:'あなたは旅行案内人です。'});
  assert.match(messages([],'質問',{mode:'custom',instruction:'  '})[0].content,/話題を限定せず/);
  assert.equal(messages([],'質問',{mode:'custom',instruction:'庭'.repeat(300)})[0].content.length,240);
});
test('mobile prompts retain one prior turn for the smaller context window',()=>{
  const turns=[{question:'q1',answer:'a1'},{question:'q2',answer:'a2'}];
  assert.deepEqual(messages(turns,'q3',{mode:'general'},{short:true}).slice(1).map(x=>x.content),['q2','a2','q3']);
});
