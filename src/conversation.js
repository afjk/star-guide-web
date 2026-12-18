export const SYSTEM = 'あなたは日本語で会話する星空ガイドです。まず質問に答え、短い自然な話し言葉で1〜2文だけ返してください。会話の流れを引き継ぎます。自信がないことは推測で断言しません。見出し、箇条書き、記号の飾りは使いません。';
export function messages(history, question) {
  return [{role:'system',content:SYSTEM},...history.slice(-3).flatMap(t=>[{role:'user',content:t.question},{role:'assistant',content:t.answer}]),{role:'user',content:question}];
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
