import {defineConfig} from 'vite';
const headers={'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'};
export default defineConfig({base:process.env.STAR_BASE||'/',appType:'mpa',server:{host:'127.0.0.1',headers},preview:{host:'127.0.0.1',headers},worker:{format:'es'},define:{__WASM_DIR__:JSON.stringify('wasm/')},build:{target:'es2022',assetsInlineLimit:0}});
