const hf = (name, rev, file) => `https://huggingface.co/unsloth/${name}/resolve/${rev}/${file}`;
export const LLMS = [
  {id:'0.6b',name:'Qwen3 0.6B',size:'約0.40 GB',url:hf('Qwen3-0.6B-GGUF','50968a4468ef4233ed78cd7c3de230dd1d61a56b','Qwen3-0.6B-Q4_K_M.gguf')},
  {id:'1.7b',name:'Qwen3 1.7B',size:'約1.11 GB',url:hf('Qwen3-1.7B-GGUF','d7f544eead698dbd1f15126ef60b45a1e1933222','Qwen3-1.7B-Q4_K_M.gguf')},
  {id:'4b',name:'Qwen3 4B Instruct 2507',size:'約2.50 GB',url:hf('Qwen3-4B-Instruct-2507-GGUF','a06e946bb6b655725eafa393f4a9745d460374c9','Qwen3-4B-Instruct-2507-Q4_K_M.gguf')},
];
export const PRESET_VOICES = [
  {id:'default',name:'標準',seed:127},
  {id:'voice-a',name:'合成ボイス A',seed:391},
  {id:'voice-b',name:'合成ボイス B',seed:814},
];
export const VOICE_SAMPLE = 'こんばんは。今夜はゆっくり、星空を眺めてみましょう。';
export const REFERENCE_RATE = 48000;
