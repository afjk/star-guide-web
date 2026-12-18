// Only the encoded voice representation is persisted. Raw microphone audio is never written.
const DB = 'star-guide-web-voices-v1', STORE = 'voices';
export const compatibleVoice = (voice, model) => Boolean(
  voice && model?.codec_sha256 && voice.codec === model.codec_sha256 &&
  Number.isInteger(voice.frames) && voice.frames > 0 &&
  voice.latent instanceof Float32Array && voice.latent.length === voice.frames * model.latent_dim
);
export const voiceInput = voice => ({key:voice.id,kind:'latent',data:voice.latent,length:voice.frames});
export async function voicesRequest(mode, operation) {
  const db = await new Promise((resolve,reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, {keyPath:'id'});
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(Error('声の保存先を開けません。他のタブを閉じてください。'));
  });
  try {
    return await new Promise((resolve,reject) => {
      const tx = db.transaction(STORE, mode);
      const req = operation(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = tx.onerror = () => reject(tx.error ?? req.error ?? Error('声を保存できませんでした。'));
    });
  } finally { db.close(); }
}
