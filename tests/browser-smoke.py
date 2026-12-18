"""Chromium: test UI and live ASR WASM on synthetic fixtures; stub Qwen/Irodori, never download large weights.
Requires playwright (Python), Chromium and 'npm run preview -- --port 4176' after npm run build.
"""
import math
import os
import struct
import wave
from array import array
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright, expect

ROOT = 'http://127.0.0.1:4176'
ISO = {'Cross-Origin-Embedder-Policy':'require-corp', 'Cross-Origin-Opener-Policy':'same-origin'}


# Small valid ONNX model builder for fixture graphs with constant outputs.
def v(n):
    out = bytearray()
    while n >= 128:
        out.append(128 | (n & 127))
        n >>= 7
    return bytes(out) + bytes([n])


def i(field, value):
    return v(field << 3) + v(value)


def b(field, value):
    if isinstance(value, str):
        value = value.encode()
    return v(field << 3 | 2) + v(len(value)) + value


def info(name, dtype, dims):
    shape = b''.join(b(1, i(1, d) if isinstance(d, int) else b(2, d)) for d in dims)
    return b(1, name) + b(2, b(1, i(1, dtype) + b(2, shape)))


def graph(inputs, outputs):
    contents = b(2, 'synthetic fixture only')
    for name, dtype, dims in inputs:
        contents += b(11, info(name, dtype, dims))
    for name, dtype, dims, values in outputs:
        init = b''.join(i(1, d) for d in dims) + i(2, dtype) + b(8, name)
        init += b(9, struct.pack('<' + ('f' if dtype == 1 else 'q') * len(values), *values))
        contents += b(5, init) + b(12, info(name, dtype, dims))
    return i(1, 8) + b(7, contents) + b(8, i(2, 18))


def zeros(name, dims):
    return name, 1, dims, [0] * math.prod(dims)


enc = graph([('wave', 1, [1, 'time']), ('samples', 7, [1])], [zeros('audio', [1, 300, 640])])
pred = graph([('token', 7, [1]), ('hist', 1, [2, 1, 960, 3]), ('mem', 1, [2, 1, 5, 64, 64])],
             [zeros('pred', [1, 640]), zeros('h', [2, 1, 960, 3]), zeros('c', [2, 1, 5, 64, 64])])
joint = graph([('audio', 1, [1, 640]), ('pred', 1, [1, 640])],
              [('id_dt', 7, [2], [299, 150])])
qwen = """export class Wllama {
  async loadModelFromUrl(_,o){
    await new Promise((resolve,reject)=>{
      o.signal.addEventListener('abort',()=>reject(o.signal.reason),{once:true});
      setTimeout(resolve,900);
    });
  } isModelLoaded(){return true} async exit(){}
  async createChatCompletion(o) {
    const reply=o.messages.length>2 ? '会話の続きです。' : '冬ならオリオン座です。目印は三つ星です。';
    for (const content of reply) { if(o.abortSignal.aborted) return;
      o.onData({choices:[{delta:{content}}]}); await new Promise(r=>setTimeout(r,25));
    }
  }
} export const LoggerWithoutDebug={};"""
tts = """self.onmessage=({data:m})=>{
  const post=(type,more)=>self.postMessage({id:m.id,type,...more});
  if(m.type==='download')setTimeout(()=>post('result',{value:{}}),1300);
  if(m.type==='open')post('result',{value:{sample_rate:24000}});
  else if(m.type==='synthesize'){
    setTimeout(()=>{post('audio',{samples:new Float32Array(1200)});
      post('result',{value:{latent_frames:0,latent:new Float32Array(0)}});},30);
  }
};"""


def run():
    with TemporaryDirectory() as d, sync_playwright() as p:
        fake = d + '/fake.wav'
        with wave.open(fake, 'wb') as w:
            w.setparams((1, 2, 16000, 0, 'NONE', 'not compressed'))
            w.writeframes(array('h', (int(math.sin(x/30)*4000) for x in range(16000))).tobytes())
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM', '/usr/bin/chromium'), args=[
            '--no-sandbox', '--use-fake-device-for-media-stream',
            '--use-fake-ui-for-media-stream', f'--use-file-for-fake-audio-capture={fake}'])
        context = browser.new_context(viewport={'width':390,'height':844}, permissions=['microphone'])
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/assets/esm-*.js', lambda r:r.fulfill(body=qwen,content_type='text/javascript'))
        page.route('**/assets/tts.worker-*.js', lambda r:r.fulfill(body=tts,content_type='text/javascript',headers=ISO))
        page.route('**/wasm/irodori-st.wasm',lambda r:r.fulfill(body=b'',content_type='application/wasm'))
        for name,data in [('encoder.onnx',enc),('predict.onnx',pred),('joint.onnx',joint)]:
            page.route('**/haas/'+name,lambda r,_request,data=data:r.fulfill(body=data,content_type='application/octet-stream'))
        vocab=[''] * 3072
        vocab[299]='星'
        page.route('**/haas/vocab.txt',lambda r:r.fulfill(body='\n'.join(vocab)+'\n',content_type='text/plain'))
        page.goto(ROOT)
        expect(page.get_by_role('heading',name='星空ガイド')).to_be_visible()
        expect(page.locator('#cancel-q')).to_be_visible()
        expect(page.locator('#cancel-t')).to_be_visible()
        assert page.evaluate('crossOriginIsolated')
        assert page.evaluate('document.documentElement.scrollWidth === window.innerWidth')
        page.locator('#cancel-q').click()
        expect(page.locator('#q-model')).to_be_enabled()
        expect(page.locator('#cancel-t')).to_be_visible()
        page.locator('#q-model').select_option('0.6b')
        expect(page.locator('#q-current')).to_contain_text('0.6B')
        expect(page.locator('#t-current')).to_contain_text('Irodori')
        expect(page.locator('#load-a')).to_have_text('準備完了',timeout=20000)
        page.locator('#question').fill('冬の星座を教えて')
        page.locator('#send').click()
        expect(page.locator('.guide').last).to_contain_text('冬ならオリオン座です。')
        expect(page.locator('#total')).to_contain_text('ms')
        expect(page.locator('#status')).to_have_text('次の質問をどうぞ。')
        page.locator('#mic').click()
        expect(page.locator('#mic')).to_have_text('録音を終了')
        page.wait_for_timeout(550)
        page.locator('#mic').click()
        expect(page.locator('.you').last).to_contain_text('星', timeout=20000)
        expect(page.locator('#asrtime')).to_contain_text('ms')
        expect(page.locator('.guide').last).to_contain_text('会話の続きです。')
        expect(page.locator('#status')).to_have_text('次の質問をどうぞ。')
        page.locator('#clear').click()
        expect(page.locator('.message')).to_have_count(0)
        assert not errors, errors
        browser.close()
    print('Chromium smoke passed: individual cancellation, text -> LLM/TTS mock, microphone -> real ORT/WASM fixture, context, timings, reset.')


if __name__=='__main__':
    run()
