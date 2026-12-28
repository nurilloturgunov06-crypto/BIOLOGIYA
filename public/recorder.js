// Mikrofondan ovoz yozadi va MP3 qiladi: MP3 iPhone, Android va kompyuterda birdek ochiladi.
const RATE = 24000; // nutq uchun yetarli, bir daqiqasi taxminan 0,5 MB
export const MAX_SECONDS = 600;

const WHY = {
  NotAllowedError: "Mikrofonga ruxsat berilmagan. Brauzerda manzil yonidagi belgini bosib, mikrofonga ruxsat bering.",
  NotFoundError: 'Mikrofon topilmadi. Uni ulab, qayta urinib ko\'ring.',
  NotReadableError: 'Mikrofonni boshqa dastur ishlatyapti. Uni yopib, qayta urinib ko\'ring.',
};

// Yozishni boshlaydi. stop() yozuvni tugatadi, cancel() bekor qiladi, result esa yozilgan Blob yoki (bekor bo'lsa) null.
export async function record() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error("Bu brauzerda ovoz yozib bo'lmaydi. Tayyor audio faylni yuklang.");
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch (e) { throw new Error(WHY[e.name] || 'Mikrofon ochilmadi. Tayyor audio faylni yuklang.'); }
  const rec = new MediaRecorder(stream);
  const parts = [];
  let cancelled = false;
  const result = new Promise((done) => {
    rec.ondataavailable = (e) => parts.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      done(cancelled ? null : new Blob(parts, { type: rec.mimeType }));
    };
  });
  const stop = () => { if (rec.state !== 'inactive') rec.stop(); };
  rec.start();
  return { result, stop, cancel: () => { cancelled = true; stop(); } };
}

export async function toMp3(blob, onProgress) {
  const { Mp3Encoder } = await import('./mp3.js');
  let sound;
  try {
    // Kontekst tezligi RATE bo'lgani uchun decodeAudioData ovozni o'zi shu tezlikka o'tkazadi.
    sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
  } catch { throw new Error("Ovoz yozilmadi. Yana bir marta yozib ko'ring."); }
  const channels = Array.from({ length: sound.numberOfChannels }, (_, c) => sound.getChannelData(c));
  const encoder = new Mp3Encoder(1, RATE, 64);
  const out = [];
  const step = 1152 * 200;
  for (let at = 0; at < sound.length; at += step) {
    const pcm = new Int16Array(Math.min(step, sound.length - at));
    for (let i = 0; i < pcm.length; i++) {
      let v = 0;
      for (const ch of channels) v += ch[at + i];
      pcm[i] = Math.max(-1, Math.min(1, v / channels.length)) * 32767;
    }
    out.push(encoder.encodeBuffer(pcm));
    onProgress(Math.round((at / sound.length) * 100));
    await new Promise((r) => setTimeout(r)); // sahifa qotib qolmasin
  }
  out.push(encoder.flush());
  return new File(out, 'ovoz.mp3', { type: 'audio/mpeg' });
}
