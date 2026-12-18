import test from 'node:test';
import assert from 'node:assert/strict';
import {ModelLoads} from '../src/model-loads.js';
const tick=()=>new Promise(queueMicrotask);
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};

test('three model jobs start concurrently and settle independently',async()=>{
  const models=new ModelLoads(()=>{});
  const starts=[];
  const gates=Object.fromEntries(['q','t','a'].map(id=>[id,deferred()]));
  for(const id of ['q','t','a'])models.start(id,id,(_signal,note)=>{
    starts.push(id);note('取得中');return gates[id].promise;
  });
  await tick();
  assert.deepEqual(starts,['q','t','a']);
  gates.a.resolve();await models.get('a').done;
  assert.equal(models.get('a').note,'準備完了');
  assert.equal(models.get('q').running,true);
  gates.t.reject(Error('network'));await models.get('t').done;
  assert.match(models.get('t').note,/network/);
  gates.q.resolve();await models.get('q').done;
});

test('cancel aborts only that job and stale progress cannot overwrite retry',async()=>{
  const models=new ModelLoads(()=>{});
  let oldSignal,oldNote;
  const old=deferred(),other=deferred();
  const oldDone=models.start('q','old',(signal,note)=>{
    oldSignal=signal;oldNote=note;return old.promise;
  });
  models.start('t','other',()=>other.promise);
  await tick();
  models.get('q').cancel();
  assert.equal(oldSignal.aborted,true);
  assert.equal(models.get('q').running,false);
  assert.equal(models.get('t').running,true);
  await models.start('q','new',()=>{});
  oldNote('stale');old.reject(Error('too late'));await oldDone;
  assert.equal(models.get('q').note,'準備完了');
  other.resolve();await models.get('t').done;
});

test('reported percentages are numeric, bounded, and cleared by cancellation',async()=>{
  const models=new ModelLoads(()=>{});
  const gate=deferred();
  let update;
  models.start('t','test',(_,note)=>{update=note;return gate.promise;});
  await tick();
  assert.equal(models.get('t').percent,null);
  update('取得中',24.9);
  assert.equal(models.get('t').percent,24);
  update('検証中',101);
  assert.equal(models.get('t').percent,100);
  update('起動中');
  assert.equal(models.get('t').percent,null);
  models.get('t').cancel();
  update('stale',70);
  assert.equal(models.get('t').percent,null);
  gate.resolve();await models.get('t').done;
});
