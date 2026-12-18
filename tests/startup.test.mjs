import test from 'node:test';
import assert from 'node:assert/strict';
import { startupPolicy, loadBadge } from '../src/startup.js';
test('desktop parallel, iPhone and desktop-mode iPad use only small text model',()=>{
  assert.deepEqual(startupPolicy({userAgent:'desktop Chrome'}).models,['q','t','a']);
  assert.deepEqual(startupPolicy({userAgent:'Mozilla iPhone Safari'}).models,['q']);
  assert.equal(startupPolicy({platform:'MacIntel',touch:5}).mobile,true);
  assert.equal(startupPolicy({platform:'MacIntel',touch:0}).mobile,false);
});
test('interrupted startup or manual override does not download anything',()=>{
  assert.deepEqual(startupPolicy({userAgent:'iPhone',interrupted:true}).models,[]);
  assert.deepEqual(startupPolicy({manual:true}).models,[]);
});
test('failed and completed loads have different, non-color status indicators',()=>{
  assert.equal(loadBadge({loaded:true}).state,'ready');
  assert.equal(loadBadge({outcome:'error',loaded:true}).state,'error');
  assert.equal(loadBadge({outcome:'cancelled'}).state,'idle');
  assert.equal(loadBadge({running:true}).state,'busy');
});
