// Independent tasks. A canceled task must not change the card after a retry starts.
export class ModelLoads {
  #tasks = new Map();
  #changed;
  constructor(changed){this.#changed=changed;}
  get(id){return this.#tasks.get(id);}
  start(id,label,operation){
    if(this.get(id)?.running)return;
    const controller=new AbortController();
    const job={running:true,note:'「'+label+'」を読み込み中…'};
    const current=()=>this.get(id)===job&&!controller.signal.aborted;
    const note=text=>{if(current()){job.note=text;this.#changed();}};
    job.cancel=()=>{
      if(!current()||!job.running)return;
      controller.abort();
      job.running=false;
      job.note='キャンセルしました。モデルを選べます。';
      this.#changed();
    };
    this.#tasks.set(id,job);
    this.#changed();
    job.done=Promise.resolve().then(()=>{
      controller.signal.throwIfAborted();
      return operation(controller.signal,note);
    }).then(()=>{
      note('準備完了');
    },error=>{
      note('読み込めません：'+(error?.message??String(error)));
    }).finally(()=>{
      if(!current())return;
      job.running=false;
      this.#changed();
    });
    return job.done;
  }
}
