// Independent tasks. A canceled task must not change the card after a retry starts.
export class ModelLoads {
  #tasks = new Map();
  #changed;
  constructor(changed){this.#changed=changed;}
  get(id){return this.#tasks.get(id);}
  start(id,label,operation){
    if(this.get(id)?.running)return;
    const controller=new AbortController();
    const job={running:true,percent:null,note:'「'+label+'」を読み込み中…'};
    const current=()=>this.get(id)===job&&!controller.signal.aborted;
    const note=(text,percent=null)=>{
      if(!current())return;
      const value=Number.isFinite(percent)?Math.max(0,Math.min(100,Math.floor(percent))):null;
      if(job.note===text&&job.percent===value)return;
      job.note=text;job.percent=value;this.#changed();
    };
    job.cancel=()=>{
      if(!current()||!job.running)return;
      controller.abort();
      job.outcome='cancelled';
      job.running=false;
      job.percent=null;
      job.note='キャンセルしました。モデルを選べます。';
      this.#changed();
    };
    this.#tasks.set(id,job);
    this.#changed();
    job.done=Promise.resolve().then(()=>{
      controller.signal.throwIfAborted();
      return operation(controller.signal,note);
    }).then(()=>{
      if(current())job.outcome='ready';
      note('準備完了',100);
    },error=>{
      if(current())job.outcome='error';
      note(String(error?.message??error));
    }).finally(()=>{
      if(!current())return;
      job.running=false;
      this.#changed();
    });
    return job.done;
  }
}
