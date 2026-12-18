export const SYSTEM = 'あなたは日本語で会話する星空ガイドです。まず質問に答え、短い自然な話し言葉で1〜2文だけ返してください。会話の流れを引き継ぎます。自信がないことは推測で断言しません。見出し、箇条書き、記号の飾りは使いません。';
export const GENERAL_SYSTEM = 'あなたは気軽な会話相手です。話題を限定せず、相手の質問や発言に自然に応じてください。ふだんは短い話し言葉で返し、自信のないことは断言しないでください。';
export const INSTRUCTION_LIMIT = 240;
export const MODES = {
  stars:{label:'星空ガイド',example:'例えば「冬の星座で見つけやすいのは？」'},
  general:{label:'自由な会話',example:'例えば「最近の趣味について話そう」'},
  custom:{label:'自分で指示する',example:'入力した指示に合わせて、何か話しかけてください。'},
};
export function profile(value){
  const raw=typeof value?.instruction==='string'?value.instruction.trim():'';
  const instruction=raw.slice(0,INSTRUCTION_LIMIT);
  const mode=Object.hasOwn(MODES,value?.mode)?value.mode:'stars';
  return {mode:mode==='custom'&&!instruction?'general':mode,instruction};
}
export function messages(history,question,config,{short=false}={}){
  const {mode,instruction}=profile(config);
  const system=mode==='custom'?instruction:mode==='general'?GENERAL_SYSTEM:SYSTEM;
  return [{role:'system',content:system},...history.slice(short?-1:-3).flatMap(t=>[{role:'user',content:t.question},{role:'assistant',content:t.answer}]),{role:'user',content:question}];
}
export class Sentences {
  buffer = '';
  constructor(emit) { this.emit=emit; }
  push(delta) {
    this.buffer += delta;
    let i;
    while ((i=this.buffer.search(/[。！？!?\n]/u)) >= 0) {
      let end=i+1;
      while(end<this.buffer.length && /[。！？!?」』\n]/u.test(this.buffer[end])) end++;
      this.#send(this.buffer.slice(0,end));
      this.buffer=this.buffer.slice(end);
    }
  }
  finish() {this.#send(this.buffer);this.buffer='';}
  #send(text) {if (/[\p{L}\p{N}]/u.test(text)) this.emit(text.trim());}
}
export function boundedThreads(isolated, cores) {
  return isolated ? Math.min(4,Math.max(1,(Number(cores)||2)-1)) : 1;
}
