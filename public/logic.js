// Server ham, brauzer ham ishlatadigan umumiy qoidalar.
export const KINDS = ['topic', 'video', 'question', 'test', 'problem', 'lesson'];
export const NO_TOPIC = ['topic', 'lesson']; // mavzuga bog'lanmaydigan bo'limlar
export const HELPER_KINDS = ['question', 'test']; // yordamchi kirita oladigan bo'limlar
const MEDIA = ['url', 'image', 'answer_image', 'answer_audio', 'explanation_image', 'explanation_audio', 'solution_image'];
export const mediaOf = (i) => [...MEDIA.map((m) => i[m]), ...(i.option_images || [])].filter(Boolean);

// Reyting uchun saqlanadigan javob: variant matni, matnsiz rasmli variantda esa uning o'rni.
export const choiceKey = (t, i) => (Number.isInteger(i) && i >= 0 && i < t.options.length ? t.options[i] || `#${i}` : null);
export const isRight = (t, choice) => choice === choiceKey(t, t.correct) || choice === `#${t.correct}`;

// "90 123 45 67", "+998901234567" -> "+998901234567"
export function phoneNumber(v) {
  const raw = String(v ?? '').trim();
  let d = raw.replace(/[\s()\-.]/g, '').replace(/^\+|^00/, '');
  if (/^\d{9}$/.test(d)) d = '998' + d;
  if (!/^[1-9]\d{9,14}$/.test(d) || (d.startsWith('998') && d.length !== 12)) throw new Error("Telefon raqamini to'liq yozing, masalan +998 90 123 45 67.");
  return '+' + d;
}
export function person(d) {
  const line = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const name = line(d.name, 60);
  if (name.length < 2) throw new Error('Ism va familiyangizni yozing.');
  return { name, group: line(d.group, 30), phone: phoneNumber(d.phone) };
}
export function newPassword(v) {
  if (String(v ?? '').length < 8) throw new Error("Parol kamida 8 belgidan iborat bo'lsin.");
  return String(v);
}

const str = (v, max) => String(v ?? '').trim().slice(0, max);

export function youtubeId(url) {
  const m = String(url).match(
    /^https?:\/\/(?:www\.|m\.)?(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})(?![\w-])/
  );
  return m ? m[1] : null;
}

export const isBlob = (u) => /^https:\/\/[\w-]+\.public\.blob\.vercel-storage\.com\/[\w./%-]+$/.test(u);
const isUpload = (u) => isBlob(u) || /^blob:/.test(u); // blob: faqat ko'rgazma maketda uchraydi

export function videoUrl(v) {
  const url = str(v, 500);
  if (!url || youtubeId(url) || isUpload(url)) return url;
  if (/^https:\/\/\S+\.(mp4|webm)(\?\S*)?$/i.test(url)) return url;
  throw new Error("Video havolasi noto'g'ri. YouTube havolasini kiriting yoki MP4/WebM fayl yuklang.");
}

function imageUrl(v) {
  const url = str(v, 500);
  if (!url || isUpload(url)) return url;
  throw new Error("Rasmni fayl sifatida yuklang.");
}
function audioUrl(v) {
  const url = str(v, 500);
  if (!url || isUpload(url)) return url;
  throw new Error("Audioni fayl sifatida yuklang.");
}

// Faqat Zoom'ga qo'shilish havolasi. Boshlash havolasi (/s/, zak=) o'quvchiga darsni boshqarish huquqini berib qo'yadi.
function zoomUrl(v) {
  let u;
  try { u = new URL(str(v, 1000)); } catch { /* pastda xato beriladi */ }
  if (u?.protocol !== 'https:' || u.username || !/^([\w-]+\.)*zoom\.(us|com)$/.test(u.hostname) || u.pathname === '/') throw new Error("Zoom havolasini to'liq qo'ying, masalan https://us05web.zoom.us/j/123456789");
  if (/^\/s\//.test(u.pathname) || u.searchParams.has('zak')) throw new Error("Bu darsni boshlash havolasi, uni o'quvchilarga berib bo'lmaydi. Zoom'dan taklif (Invite) havolasini oling.");
  return u.href;
}
// Dars vaqti Toshkent vaqti bilan "2026-12-30T18:00" ko'rinishida saqlanadi.
const lessonTime = (start) => Date.parse(start + ':00+05:00');
function startTime(v) {
  const s = str(v, 16);
  const t = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s) ? lessonTime(s) : NaN;
  if (Number.isNaN(t) || new Date(t + 5 * 3600e3).toISOString().slice(0, 16) !== s) throw new Error('Dars kuni va soatini tanlang.');
  return s;
}
// 'kutilmoqda' | 'hozir' | 'tugagan'
export function lessonState(l, now = Date.now()) {
  const from = lessonTime(l.start);
  return now < from ? 'kutilmoqda' : now < from + l.minutes * 60e3 ? 'hozir' : 'tugagan';
}
// Saytga kirgan o'quvchiga beriladigan havolalar: { [darsId]: { link, code } }
export const lessonLinks = (items) => Object.fromEntries(items
  .filter((i) => i.kind === 'lesson' && i.published && lessonState(i) !== 'tugagan').map((i) => [i.id, { link: i.link, code: i.code }]));

const need = (value, name) => {
  if (!value) throw new Error(`"${name}" maydonini to'ldiring.`);
  return value;
};

// Rasm yoki audio bo'lsa, matn bo'sh qolishi mumkin.
const textOr = (file, v, name, max = 5000) => (file ? str(v, max) : need(str(v, max), name));

// Kiritilgan ma'lumotni tekshiradi va faqat kerakli maydonlarni qoldiradi.
export function clean(kind, d = {}) {
  const base = { published: d.published !== false };
  switch (kind) {
    case 'topic':
      return { ...base, title: need(str(d.title, 200), 'Mavzu nomi'), section: str(d.section, 100),
        order: Number(d.order) || 0, summary: str(d.summary, 500), body: str(d.body, 100000), image: imageUrl(d.image) };
    case 'video':
      return { ...base, title: need(str(d.title, 200), 'Dars nomi'), url: videoUrl(d.url), note: str(d.note, 2000) };
    case 'question':
      return { ...base, text: textOr(d.image, d.text, 'Savol'), answer: textOr(d.answer_image || d.answer_audio, d.answer, 'Javob', 10000),
        image: imageUrl(d.image), answer_image: imageUrl(d.answer_image), answer_audio: audioUrl(d.answer_audio) };
    case 'test': {
      const texts = Array.isArray(d.options) ? d.options : [];
      const pics = Array.isArray(d.option_images) ? d.option_images : [];
      const all = [0, 1, 2, 3, 4, 5].map((n) => ({ text: str(texts[n], 1000), pic: imageUrl(pics[n]) }));
      const filled = all.filter((o) => o.text || o.pic);
      if (filled.length > 4) throw new Error("Javob varianti 4 tadan oshmasin: A, B, C, D.");
      if (filled.length < 2) throw new Error('Kamida 2 ta javob varianti kerak.');
      const named = filled.filter((o) => o.text).map((o) => o.text);
      if (new Set(named).size !== named.length) throw new Error('Javob variantlari takrorlanmasin.');
      const picked = d.correct === null || d.correct === '' || d.correct === undefined ? -1 : filled.indexOf(all[Number(d.correct)]);
      if (picked < 0) throw new Error("To'g'ri javobni belgilang.");
      const options = filled.map((o) => o.text);
      const option_images = filled.some((o) => o.pic) ? filled.map((o) => o.pic) : [];
      return { ...base, text: textOr(d.image, d.text, 'Savol'), options, option_images, correct: picked,
        explanation: str(d.explanation, 5000), image: imageUrl(d.image), explanation_image: imageUrl(d.explanation_image),
        explanation_audio: audioUrl(d.explanation_audio) };
    }
    case 'problem':
      return { ...base, title: need(str(d.title, 200), 'Masala nomi'), text: need(str(d.text, 10000), 'Masala sharti'),
        url: videoUrl(d.url), solution: str(d.solution, 20000), image: imageUrl(d.image), solution_image: imageUrl(d.solution_image) };
    case 'lesson':
      return { ...base, title: need(str(d.title, 200), 'Dars nomi'), start: startTime(d.start), minutes: Math.min(Math.max(Math.round(Number(d.minutes)) || 60, 5), 600),
        link: zoomUrl(d.link), code: str(d.code, 50), note: str(d.note, 2000) };
  }
  throw new Error("Noma'lum bo'lim.");
}

// O'quvchiga ko'rinadigan qism: yashirin materiallar, test kalitlari va Zoom havolalari chiqarib tashlanadi.
export function publicView(items) {
  const topics = new Set(items.filter((i) => i.kind === 'topic' && i.published).map((i) => i.id));
  return items
    .filter((i) => i.published && (NO_TOPIC.includes(i.kind) || topics.has(i.topic_id)))
    .map((i) => {
      if (i.kind === 'lesson') {
        const { link, code, ...rest } = i;
        return rest;
      }
      if (i.kind !== 'test') return i;
      const { correct, explanation, explanation_image, explanation_audio, ...rest } = i;
      return rest;
    });
}

// answers: { [testId]: tanlangan variant raqami }
export function checkTests(items, answers) {
  const visible = new Set(publicView(items).filter((i) => i.kind === 'test').map((i) => i.id));
  const results = {};
  for (const t of items)
    if (visible.has(t.id) && Object.hasOwn(answers, t.id))
      results[t.id] = { ok: answers[t.id] === t.correct, correct: t.correct, explanation: t.explanation, image: t.explanation_image, audio: t.explanation_audio };
  return results;
}

/* Matndan testlarni ajratadi. Savollar bo'sh qator yoki raqam bilan ajraladi:
   1. Savol
   A) variant
   *B) to'g'ri variant        (yoki oxirida "Javob: B")
   Izoh: tushuntirish */
export function parseTests(text) {
  const tests = [];
  const errors = [];
  let cur = null;
  const flush = () => {
    if (!cur) return;
    try { tests.push(clean('test', cur)); }
    catch (e) { errors.push(`${tests.length + errors.length + 1}-savol ("${cur.text.slice(0, 40)}"): ${e.message}`); }
    cur = null;
  };
  let blank = false;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { blank = true; continue; }
    const opt = line.match(/^(\*|\+)?\s*([A-Fa-f])\s*[).]\s*(.+)$/);
    const key = line.match(/^(?:to'g'ri\s+)?javob\s*[:\-]\s*([A-Fa-f])\b/i);
    const note = line.match(/^izoh\s*:\s*(.+)$/i);
    const num = line.match(/^\d+\s*[.)]\s*(.+)$/);
    if (cur && opt) {
      if (opt[1]) cur.correct = cur.options.length;
      cur.options.push(opt[3]);
    } else if (cur && key) cur.correct = key[1].toUpperCase().charCodeAt(0) - 65;
    else if (cur && note) cur.explanation = note[1];
    else if (!cur || (cur.options.length && (num || blank))) {
      flush();
      cur = { text: num ? num[1] : line, options: [], correct: null, explanation: '' };
    } else if (cur.explanation) cur.explanation += ' ' + line;
    else if (cur.options.length) cur.options[cur.options.length - 1] += ' ' + line;
    else cur.text += '\n' + line;
    blank = false;
  }
  flush();
  return { tests, errors };
}
