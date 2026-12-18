import test from 'node:test';
import assert from 'node:assert/strict';
import {compatibleVoice,voiceInput} from '../src/voice-store.js';
import {LLMS,PRESET_VOICES,REFERENCE_RATE} from '../src/catalog.js';

test('voice registration validates codec identity and latent shape',()=>{
  const info={codec_sha256:'a',latent_dim:32};
  const voice={id:'sample',codec:'a',frames:3,latent:new Float32Array(96)};
  assert.equal(compatibleVoice(voice,info),true);
  assert.equal(compatibleVoice(voice,{...info,codec_sha256:'b'}),false);
  assert.equal(compatibleVoice(voice,{...info,latent_dim:16}),false);
  assert.equal(compatibleVoice(voice,{...info,codec_sha256:''}),false);
  assert.equal(compatibleVoice({...voice,frames:0},info),false);
  assert.equal(compatibleVoice({...voice,latent:[]},info),false);
  assert.deepEqual(voiceInput(voice),{key:'sample',kind:'latent',data:voice.latent,length:3});
});

test('all model URLs fix a revision and presets use distinct seeds',()=>{
  assert.deepEqual(LLMS.map(v=>v.id),['0.6b','1.7b','4b']);
  for(const model of LLMS)assert.match(model.url,/\/resolve\/[a-f0-9]{40}\/.+Q4_K_M\.gguf$/);
  assert.equal(new Set(PRESET_VOICES.map(v=>v.seed)).size,PRESET_VOICES.length);
  assert.equal(REFERENCE_RATE,48000);
});
