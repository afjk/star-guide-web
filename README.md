# 星空ガイド Web 0.1.0
日本語音声認識 → 会話履歴を含むローカルLLM → 音声合成をブラウザ内で行う検証版。既存Androidアプリとは独立しています。会話と録音は保存・送信しません。モデル取得後はインターネット接続不要です（アプリを配る localhost サーバーは起動したまま。PWA化は未実装）。

## ブラウザで試す
**https://afjk.github.io/star-guide-web/**

デスクトップ版 Chrome を推奨します。iPhone・iPadは起動負荷を避けるため、初期状態ではQwen3 0.6Bの文字会話のみを準備します。読み上げ・音声認識を使う場合は、各モデルを1つずつ読み込んでください。読み上げには「返答を読み上げる」のチェックが必要です。「返答生成」「読み上げ」「日本語音声認識」が開いたときに並列で読み込まれます。準備後、「マイクで話す」→「録音を終了」。初めてマイクを使うときはブラウザで許可してください。読み上げをオフにすれば、音声合成モデルなしでも使えます。

標準構成（Qwen3 1.7B、Irodori MF、Haas-ja）で約3.4 GBを取得します。モデルは初回、またはブラウザのキャッシュを消した場合に再取得が必要です。マイク、会話、応答は端末内だけで処理し、サーバーには送信しません。スマートフォン実機やメモリの少ない端末での動作は未確認です。前回の読み込みが途中で中断した場合、同じタブでは自動読み込みを止めます。意図的に自動読み込みを止めたい場合はURLに `?manual=1` を付けられます。

公開版は GitHub Actions で配信します。GitHub Release には Haas の変換済み ONNX セットだけを置き、Qwen と Irodori は Hugging Face の固定版をブラウザから取得します。モデルは Git の履歴に含めません。リポジトリには API キーも不要です。

## モデルと声を切り替える
- **返答生成:** Qwen3 0.6B / 1.7B / 4B Instruct 2507（Q4_K_M）。読み込み中は、そのモデルの「キャンセル」を押すと選べるようになります。別モデルを選ぶとその読み込みを始めます。選択は次回の起動時にも使われます。手元の互換GGUFも選べます。4Bは返答モデルだけで約2.50 GBあり、メモリの少ない端末には0.6Bから試してください。
- **読み上げ:** Irodori v5-Small-MF / v5-Small。モデルとは別に、標準・合成ボイスA・Bを選んで試聴できます。合成ボイスは固定の乱数シードから作り、他人の録音は同梱していません。
- **録音した声:** 読み上げモデルを読み込んでから、声の名前を入力し「録音して登録」。自分の声か、本人の許可を得た声だけを3〜8秒ほど静かな場所で録音してください。元の録音は保存せず、音声合成に必要な声の特徴のみをブラウザ内に保存します。別端末には同期されません。「この声を削除」で消せます。異なる音声コーデックを使う読み上げモデルでは、登録済みの声を使えない場合があります。

## ローカルで試す：テキスト会話
ZIPを展開し、ターミナルでこのフォルダに移動して `python3 serve.py`。MacのChromeで http://127.0.0.1:4173/ を開きます。「返答を読み上げる」のチェックを外し、「返答生成」を読み込むと、Qwenのテキスト会話を試せます。初回にGGUF取得（または手元のGGUFを指定）が必要です。ZIP内の `dist/` はビルド済みで、この経路ではnpmやEmscriptenは不要です。

## 音声会話も試す
1. Node.js 22.12以降、Bash 4.3以降、Emscripten（上流のビルド環境は7.0.5）を用意します。emsdkの場合は `emsdk_env.sh` を読み込み、`em++ --version` を確認してください。
2. ZIPを展開し、このフォルダで `bash scripts/prepare.sh` を実行。初回にIrodoriの固定コミットを取得し、CPU用WASMをビルドします。手元に同じコミットのビルドがある場合は `irodori-{mt,st}.{js,wasm}` を先に `public/wasm/` に入れるとビルドを省略できます。
3. `npm run preview` を起動し、Chromeで http://127.0.0.1:4173/ を開きます。デスクトップではページを開くと「返答生成」「読み上げ」「日本語音声認識」を並列で読み込みます（標準構成で合計約3.4 GB。キャンセルすると手元の互換GGUFを選べます）。開き直すとブラウザ内のキャッシュを利用します。手元ファイルからの読み込みはページを開き直した際に再選択が必要です。
4. テキストで「冬の星座で見つけやすいのは？」と質問。続けて「どうやって見つける？」と聞くと直近の会話を使います。

### マイクを使う
Android版と同じHaas-ja変換済みファイル（`encoder.onnx`、`predict.onnx`、`joint.onnx`、`vocab.txt`）があるディレクトリを指定して `bash scripts/prepare.sh /path/to/haas-assets` を実行。既存のPICO向けビルドが生成した `.local/device` にある4ファイルを使用できます。ない場合は [Android版のモデル準備手順](https://github.com/afjk/pico-local-voice-agent) のHaasモデル変換を先に実施してください。別形式のHaas ONNXセットとは互換性がありません。

Chromeで「マイクで話す」→「録音を終了」。日本語音声認識はページを開くと読み込まれます。一回最大19.5秒。録音終了でマイクトラックを閉じてから処理し、読み上げ完了までマイクを再開しません。マイク権限は最初に録音を始めたときだけ求めます。

### 構成
- Qwen3（0.6B / 1.7B / 4B Instruct 2507）Q4_K_M：固定版GGUF、Wllama/llama.cpp WASM。思考モードを無効化、短い返答と直近3往復。まずCPUに固定。
- Irodori：Irodori-TTS v5-Small-MF / v5-Small Q8_0。ブラウザ版irodori-cpuのストリーミングを使用。最初の文を全文確定前に渡し、生成した最初の声を以降の参照にします。AndroidのPDD2 24kHz版ではありません。PDD2用のGGUFは選択しないでください。
- Haas-ja：ONNX Runtime Web（CPU/WASM）、16kHzモノラル、TDTデコーダーをJSに移植。
- 計時は処理区間ごとのブラウザ計測。「第一声」はPCMをWeb Audioで鳴らす予定時刻であり、スピーカーからの出音を機器で実測した値ではありません。
- ローカルサーバーは127.0.0.1のみ。公開版はHTTPSで配信し、マルチスレッド用の分離ヘッダーは同じサイト内のサービスワーカーで補います。分離できない環境では単一スレッドで動作します。モバイルで3モデルを同時に動かす際の速度とピークメモリは要検証です。

### テスト
- `npm test`：会話履歴、文単位ストリーミング、Haas TDTの単体テスト。
- `npm run build`：Webアプリの本番ビルド。Irodori WASMとHaas ONNXは上記の別準備です。公開版のアセットは `bash scripts/pages-assets.sh` で取得・検証できます。
- `npm run preview -- --port 4176` と `CHROMIUM=/path/to/chrome python tests/browser-smoke.py`：ブラウザの模擬入出力テスト。Haasは本物のONNX Runtime／WASMを合成テスト用モデルで実行。QwenとIrodoriはスタブ。本物の3モデルを使った端末試験とは区別してください。

### クレジット
Irodori-TTS: Aratako / GGUF: sakasegawa / irodori-cpu: nyosegawa / Web移植: GitHub30（[irodori-opus55](https://github.com/GitHub30/irodori-opus55/tree/c4e158469948e71b38f3c87b8b786f687c30d486)、Apache-2.0。引用したソースは `src/irodori/`、ライセンスは `licenses/`）。Qwen3: Qwen Team、GGUF: Unsloth、ブラウザ実行: wllama / llama.cpp。Haas-ja: Third Intelligence、三値化: StudioYebisu、ONNX変換・Android版: afjk、WASM実行: ONNX Runtime。
