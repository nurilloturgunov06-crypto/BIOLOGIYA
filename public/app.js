import { api, upload, demo } from './api.js';
import { HELPER_KINDS, NO_TOPIC, clean, lessonState, youtubeId, parseTests } from './logic.js';
import { MAX_SECONDS, record, toMp3 } from './recorder.js';
import { writeXlsx, readXlsx } from './excel.js';

const $ = (s, el = document) => el.querySelector(s);
const main = $('#main');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plain = (s) => String(s).toLowerCase().replace(/['’‘ʻʼ`]/g, '');
const letter = (i) => 'ABCDEF'[i];

const LABEL = {
  topic: ['Mavzular', 'mavzu'], video: ['Video darslar', 'video dars'], question: ['Savollar', 'savol'],
  test: ['Testlar', 'test'], problem: ['Masalalar', 'masala'], lesson: ['Onlayn darslar', 'onlayn dars'],
};
let items = [];
let me = null; // null | { role: 'admin' } | { role: 'helper' | 'student', id, name, group, phone }
const isAdmin = () => me?.role === 'admin';
const isStaff = () => isAdmin() || me?.role === 'helper';
let token = 0; // eskirgan so'rov natijasi yangi sahifani bosib ketmasligi uchun

const of = (kind, topicId) => items.filter((i) => i.kind === kind && (topicId == null || i.topic_id === topicId));
const topics = () => of('topic').sort((a, b) => a.order - b.order || a.id - b.id);
const topicById = (id) => items.find((i) => i.kind === 'topic' && i.id === Number(id));

function toast(msg) {
  $('#toast').textContent = msg;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => ($('#toast').textContent = ''), 4000);
}

/* ---------- Matn va media ---------- */
// Oddiy belgilash: "## sarlavha", "- ro'yxat", "**qalin**".
function rich(text) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  return String(text || '').split(/\n(?=## )|\n{2,}/).map((block) => {
    let html = '';
    const lines = block.split('\n');
    if (lines[0].startsWith('## ')) html += `<h3>${inline(lines.shift().slice(3))}</h3>`;
    const para = [], list = [];
    const end = () => {
      if (para.length) html += `<p>${para.splice(0).join('<br>')}</p>`;
      if (list.length) html += `<ul>${list.splice(0).map((l) => `<li>${l}</li>`).join('')}</ul>`;
    };
    for (const l of lines) {
      const li = l.match(/^\s*[-•]\s+(.*)/);
      if (li ? para.length : list.length) end();
      if (li) list.push(inline(li[1])); else if (l.trim()) para.push(inline(l));
    }
    end();
    return html;
  }).join('');
}
function player(url, title) {
  const id = youtubeId(url);
  if (id && demo) return `<div class="player novideo"><p>Video bu ko'rgazmada ochilmaydi, haqiqiy saytda shu yerda o'ynaydi.</p><a href="https://www.youtube.com/watch?v=${id}">YouTube'da ko'rish</a></div>`;
  if (id) return `<iframe class="player" src="https://www.youtube-nocookie.com/embed/${id}" title="${esc(title)}" loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
  if (url) return `<video class="player" src="${esc(url)}" controls preload="metadata" playsinline aria-label="${esc(title)}"></video>`;
  return `<div class="player novideo">Video hali qo'shilmagan</div>`;
}
const image = (url, alt = 'Savolga oid rasm') => (url ? `<p><img src="${esc(url)}" alt="${alt}" loading="lazy"></p>` : '');
const optionImage = (q, i) => (q.option_images?.[i] ? `<img src="${esc(q.option_images[i])}" alt="${letter(i)} javob rasmi">` : '');
const audio = (url, label) => (url ? `<p><audio src="${esc(url)}" controls preload="none" aria-label="${label}"></audio></p>` : '');
// Admin va yordamchi materialni o'quvchi sahifasining o'zidan tahrirlashga o'tadi.
const editLink = (i) => (isAdmin() || (isStaff() && HELPER_KINDS.includes(i.kind) && i.author === me.id)
  ? `<p class="small"><a href="#admin-${i.kind}-${i.id}">Tahrirlash, rasm yoki ovoz qo'yish</a></p>` : '');
const empty = (what) => `<p class="muted">${what} hali qo'shilmagan.</p>`;

/* ---------- O'quvchi sahifalari ---------- */
const chloro = (x, y, r) => `<g transform="translate(${x} ${y}) rotate(${r})"><ellipse rx="34" ry="19" fill="#22a7f0"/><ellipse rx="34" ry="19" fill="none" stroke="#0a5f9e" stroke-width="3"/>${[-16, 0, 16].map((d) => `<path d="M${d - 5} -7h10M${d - 5} 0h10M${d - 5} 7h10" stroke="#c9f0ff" stroke-width="4" stroke-linecap="round"/>`).join('')}</g>`;
const mito = (x, y, r) => `<g transform="translate(${x} ${y}) rotate(${r})"><rect x="-32" y="-15" width="64" height="30" rx="15" fill="#8f9dff" stroke="#3438a8" stroke-width="3"/><path d="M-20 -8v13M-10 8v-13M0 -8v13M10 8v-13M20 -8v13" stroke="#3438a8" stroke-width="3" stroke-linecap="round"/></g>`;
const CELL = `<svg viewBox="0 0 640 450" role="img" aria-label="O'simlik hujayrasi: hujayra devori, yadro, vakuola, xloroplast va mitoxondriya">
<defs><linearGradient id="sito" x2="0" y2="1"><stop stop-color="#10276f"/><stop offset="1" stop-color="#081238"/></linearGradient><linearGradient id="vak" x2="0" y2="1"><stop stop-color="#2f69f5"/><stop offset="1" stop-color="#15349c"/></linearGradient></defs>
<path d="M150 62 470 44q30 0 42 24l62 128q8 18 0 36l-62 142q-12 24-40 24l-322 8q-26 0-38-22L52 246q-8-20 0-38l60-122q12-24 38-24z" fill="#2a5cf5" stroke="#7ea6ff" stroke-width="5"/>
<path d="M160 82 462 66q22 0 32 18l54 116q6 14 0 28l-56 126q-9 18-30 18l-300 8q-20 0-29-16L76 240q-6-14 0-26l54-114q10-18 30-18z" fill="url(#sito)"/>
<path d="M262 128q88-34 172 10 62 44 30 122-32 62-128 58-104-2-122-72-12-86 48-118z" fill="url(#vak)" stroke="#6f9dff" stroke-width="3"/>
<path d="M280 146q60-22 116-2" fill="none" stroke="#a9c8ff" stroke-width="9" stroke-linecap="round"/>
<circle cx="158" cy="206" r="56" fill="#d5e6ff"/><path d="M158 150a56 56 0 0 1 20 108 70 70 0 0 0-20-108z" fill="#7fa9f5"/><circle cx="158" cy="206" r="56" fill="none" stroke="#fff" stroke-width="4"/><circle cx="148" cy="200" r="18" fill="#1c3fae"/>
${chloro(218, 108, -18)}${chloro(480, 122, 58)}${chloro(438, 332, -24)}${chloro(176, 318, 28)}${mito(512, 226, 82)}${mito(312, 346, 4)}
<g stroke="var(--ink)" stroke-width="2.5" fill="none"><path d="M158 206 92 34M430 53 482 26M340 220v0M438 332 510 418M312 346 270 424"/></g>
<text x="60" y="26">Yadro</text><text x="488" y="26">Hujayra devori</text><text x="338" y="232" text-anchor="middle" style="fill:#fff">Vakuola</text><text x="500" y="440">Xloroplast</text><text x="190" y="444">Mitoxondriya</text></svg>`;

const counts = (t) => ['video', 'question', 'test', 'problem']
  .map((k) => [of(k, t.id).length, LABEL[k][1]]).filter(([n]) => n).map(([n, l]) => `${n} ta ${l}`).join(', ');

function topicList(query = '') {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const list = topics().filter((t) => {
    const hay = plain([t.title, t.section, t.summary, t.body, ...items.filter((i) => i.topic_id === t.id).map((i) => `${i.title || ''} ${i.text || ''}`)].join(' '));
    return words.every((w) => hay.includes(w));
  });
  if (!list.length) return `<p class="muted">${words.length ? "Bunday mavzu topilmadi. Boshqa so'z bilan qidirib ko'ring." : "Mavzular hali qo'shilmagan."}</p>`;
  return [...new Set(list.map((t) => t.section))].map((s) => `${s ? `<h2 class="section">${esc(s)}</h2>` : ''}<ul class="list">${list.filter((t) => t.section === s)
    .map((t) => `<li><a class="topic" href="#mavzu-${t.id}"><div><h3>${esc(t.title)}</h3><span class="muted">${esc(t.summary)}</span></div><span class="counts">${counts(t)}</span></a></li>`).join('')}</ul>`).join('');
}
function home() {
  main.innerHTML = `<div class="hero"><div><div><h1>Biologiyani <span>mavzuma-mavzu</span> o'rganing</h1>
    <p>Mavzuni o'qing, video darsni ko'ring, test ishlang va masalalarning video yechimlari bilan solishtiring.</p>
    <label class="search"><input id="search" type="search" placeholder="Mavzu yoki savol qidirish" aria-label="Qidirish"></label></div>${CELL}</div></div>
    <div class="wrap">${nextLesson()}<div id="topics">${topicList()}</div></div>`;
  $('#search').oninput = (e) => ($('#topics').innerHTML = topicList(e.target.value));
}

const show = {
  video: (v) => `<article>${player(v.url, v.title)}<h3>${esc(v.title)}</h3><p class="muted pre">${esc(v.note)}</p></article>`,
  question: (q) => `<details><summary>${esc(q.text) || 'Rasmli savol'}</summary><div>${image(q.image)}<div class="text">${rich(q.answer)}</div>${image(q.answer_image, 'Javobga oid rasm')}${audio(q.answer_audio, 'Javobning audio izohi')}${editLink(q)}</div></details>`,
  problem: (p) => `<article class="problem"><h3>${esc(p.title)}</h3><div class="text">${rich(p.text)}</div>${image(p.image)}${editLink(p)}
    <details><summary>Yechimni ko'rish</summary><div>${p.url ? `<div style="max-width:640px;margin-bottom:16px">${player(p.url, p.title + ' yechimi')}</div>` : ''}
    <div class="text">${rich(p.solution)}</div>${image(p.solution_image, 'Yechimga oid rasm')}${p.url || p.solution || p.solution_image ? '' : empty('Yechim')}</div></details></article>`,
};
const group = (kind, list) => (!list.length ? empty(LABEL[kind][0]) : kind === 'video' ? `<div class="videos">${list.map(show.video).join('')}</div>` : list.map(show[kind]).join(''));

function topicPage(id, tab = 'matn') {
  const t = topicById(id);
  if (!t) return notFound();
  const tabs = [['matn', 'Mavzu matni'], ['video', 'Video darslar'], ['savol', 'Savollar'], ['test', 'Test'], ['masala', 'Masalalar']];
  const n = of('test', t.id).length;
  const body = {
    matn: () => `<div class="text">${image(t.image)}${rich(t.body) || empty('Mavzu matni')}</div>`,
    video: () => group('video', of('video', t.id)),
    savol: () => group('question', of('question', t.id)),
    masala: () => group('problem', of('problem', t.id)),
    test: () => (n ? `<p>Bu mavzu bo'yicha ${n} ta test bor. Natijangiz umumiy reytingda ko'rinadi.</p><div class="row"><a class="btn" href="#test-${t.id}">Testni boshlash</a><a class="btn alt" href="#reyting-${t.id}">Mavzu reytingi</a></div>` : empty('Testlar')),
  }[tab];
  if (!body) return notFound();
  main.innerHTML = `<div class="head"><div class="wrap"><h1>${esc(t.title)}</h1><p>${esc(t.summary)}</p></div></div><div class="wrap">
    <div class="tabs">${tabs.map(([k, l]) => `<a href="#mavzu-${t.id}-${k}" ${k === tab ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</div>${body()}</div>`;
}
function kindPage(kind) {
  const withItems = topics().filter((t) => of(kind, t.id).length);
  main.innerHTML = `<div class="wrap"><h1 style="margin-bottom:28px">${LABEL[kind][0]}</h1>${withItems.map((t) => `<section style="margin-bottom:44px"><h2 style="margin-bottom:16px"><a href="#mavzu-${t.id}">${esc(t.title)}</a></h2>${group(kind, of(kind, t.id))}</section>`).join('') || empty(LABEL[kind][0])}</div>`;
}
const notFound = () => (main.innerHTML = `<div class="wrap"><h1>Sahifa topilmadi</h1><p><a href="#bosh">Bosh sahifaga qaytish</a></p></div>`);

/* ---------- Onlayn darslar (Zoom) ---------- */
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const DAYS = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];
function when(l) {
  const [y, m, d] = l.start.slice(0, 10).split('-').map(Number);
  return `${d}-${MONTHS[m - 1]}${y === new Date().getFullYear() ? '' : ' ' + y}, ${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, soat ${l.start.slice(11)}`;
}
const lessons = () => of('lesson').sort((a, b) => a.start.localeCompare(b.start));
const upcoming = () => lessons().filter((l) => l.published && lessonState(l) !== 'tugagan');
function nextLesson() {
  const l = upcoming()[0];
  return l ? `<a class="topic next" href="#onlayn"><div><span class="small">${lessonState(l) === 'hozir' ? 'Onlayn dars hozir davom etmoqda' : 'Keyingi onlayn dars'}</span><h3>${esc(l.title)}</h3></div><span class="counts">${when(l)}</span></a>` : '';
}
async function onlinePage(want) {
  if (want === 'kirish' && !me) return authPage('royxat', "Darsga qo'shilish uchun");
  const my = ++token;
  const links = me ? await api('GET', 'lessons') : {};
  if (my !== token) return;
  const soon = upcoming(), past = lessons().filter((l) => l.published && lessonState(l) === 'tugagan').reverse();
  const join = (l) => {
    if (!me) return `<a class="btn" href="#onlayn-kirish">Darsga qo'shilish</a>`;
    if (!links[l.id]) return '';
    const { link, code } = links[l.id];
    return `<a class="btn" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Zoom'da qo'shilish</a>${code ? `<span>Zoom paroli: <b>${esc(code)}</b></span>` : ''}`;
  };
  main.innerHTML = `<div class="wrap"><h1>Onlayn darslar</h1><p style="margin:14px 0 28px">Darslar Zoom'da o'tadi. Soatlar Toshkent vaqti bilan.${me ? '' : " Qo'shilish uchun saytda ro'yxatdan o'tish kerak."}</p>
    ${soon.map((l) => `<article class="lesson"><p class="time">${when(l)}${lessonState(l) === 'hozir' ? ' <b>Hozir davom etmoqda</b>' : ''}</p><h2>${esc(l.title)}</h2>
      <p class="muted">${l.minutes} daqiqa</p>${l.note ? `<div class="text">${rich(l.note)}</div>` : ''}<div class="row">${join(l)}</div></article>`).join('') || '<p class="muted">Hozircha rejalashtirilgan onlayn dars yo\'q.</p>'}
    ${past.length ? `<details><summary>O'tgan darslar (${past.length})</summary><div>${past.map((l) => `<p><b>${esc(l.title)}</b><br><span class="muted small">${when(l)}</span></p>`).join('')}</div></details>` : ''}</div>`;
  if (demo) main.querySelectorAll('.lesson a[target]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); toast("Haqiqiy saytda shu yerda Zoom ochiladi."); }));
}

/* ---------- Testlar ---------- */
function testsPage() {
  const list = topics().filter((t) => of('test', t.id).length);
  main.innerHTML = `<div class="wrap"><div class="row between"><h1>Testlar</h1>${list.length > 1 ? '<a class="btn" href="#test-aralash">Aralash test, 20 tagacha savol</a>' : ''}</div>
    ${list.length ? `<ul class="list">${list.map((t) => `<li><a class="topic" href="#test-${t.id}"><h3>${esc(t.title)}</h3><span class="counts">${of('test', t.id).length} ta savol</span></a></li>`).join('')}</ul>` : empty('Testlar')}</div>`;
}
const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
function quiz(id) {
  const mixed = id === 'aralash';
  const t = topicById(id);
  if (!mixed && !t) return notFound();
  if (!me) return authPage('royxat', 'Test ishlash uchun');
  const tests = shuffle([...of('test', mixed ? null : t.id)]).slice(0, mixed ? 20 : undefined);
  if (!tests.length) return (main.innerHTML = `<div class="wrap">${empty('Testlar')}</div>`);
  main.innerHTML = `<div class="wrap narrow"><h1>${mixed ? 'Aralash test' : esc(t.title)}</h1>
    <p class="muted" style="margin:12px 0 28px">${tests.length} ta savol. Javobni belgilashingiz bilan u qabul qilinadi va izohi chiqadi. Reytingga har bir savolga bergan birinchi javobingiz yoziladi.</p>
    ${tests.map((q, n) => `<fieldset data-id="${q.id}"><legend class="pre">${n + 1}. ${esc(q.text)}</legend>${image(q.image)}${editLink(q)}
      ${q.options.map((o, i) => `<label class="opt"><input type="radio" id="a-${q.id}-${i}" name="q${q.id}" value="${i}"><span>${letter(i)}) ${esc(o)}${optionImage(q, i)}</span></label>`).join('')}<div aria-live="polite"></div></fieldset>`).join('')}
    <div id="score" tabindex="-1"><p class="muted" id="left">Javob berildi: 0 / ${tests.length}</p></div></div>`;
  let done = 0, ok = 0;
  main.querySelectorAll('fieldset').forEach((fs) => (fs.onchange = async (e) => {
    const out = fs.lastElementChild;
    fs.disabled = true;
    let r;
    try {
      r = (await api('POST', 'check', { answers: { [fs.dataset.id]: Number(e.target.value) } }))[fs.dataset.id];
      if (!r) throw new Error("Bu savol saytdan olib tashlangan.");
    } catch (x) {
      e.target.checked = false;
      fs.disabled = false;
      out.innerHTML = `<p class="err">${esc(x.message)}</p>`;
      return;
    }
    done++;
    if (r.ok) ok++;
    fs.querySelectorAll('.opt').forEach((l, i) => {
      if (i === r.correct) { l.classList.add('right'); l.insertAdjacentHTML('beforeend', "<b>To'g'ri javob</b>"); }
      else if ($('input', l).checked) { l.classList.add('wrong'); l.insertAdjacentHTML('beforeend', '<b>Sizning javobingiz</b>'); }
    });
    out.innerHTML = `<div class="note"><b>${r.ok ? "To'g'ri" : "Noto'g'ri"}</b>${rich(r.explanation)}${image(r.image, 'Izohga oid rasm')}${audio(r.audio, 'Audio izoh')}</div>`;
    if (!$('#score')) return;
    $('#score').innerHTML = done < tests.length ? `<p class="muted">Javob berildi: ${done} / ${tests.length}, to'g'ri: ${ok}</p>`
      : `<div class="score"><strong>${ok} / ${tests.length}</strong><p>${Math.round((ok / tests.length) * 100)}% to'g'ri</p>
      <div class="row"><a class="btn" href="#reyting${mixed ? '' : '-' + t.id}">Reytingni ko'rish</a><button class="btn alt" id="again">Qayta ishlash</button></div></div>`;
    if ($('#again')) $('#again').onclick = () => { quiz(id); scrollTo(0, 0); };
  }));
}

/* ---------- Hisob: ro'yxatdan o'tish va kirish ---------- */
function authPage(mode, why = '') {
  const reg = mode === 'royxat';
  main.innerHTML = `<div class="wrap narrow"><h1>${why ? why + ' ' : ''}${reg ? (why ? "ro'yxatdan o'ting" : "Ro'yxatdan o'tish") : 'Kirish'}</h1>
    <p style="margin:14px 0 24px">${reg ? "Hisobingiz bormi?" : "Hisobingiz yo'qmi?"} <a href="#" id="swap">${reg ? 'Kirish' : "Ro'yxatdan o'tish"}</a></p>
    <form class="form">${reg ? `<label class="f">Ism va familiya<span class="hint">Reytingda hammaga ko'rinadi</span><input id="u-name" name="name" required minlength="2" maxlength="60" autocomplete="name"></label>
    <label class="f">Sinf yoki guruh<input id="u-group" name="group" maxlength="30" placeholder="Masalan, 10-A"></label>` : ''}
    <label class="f">Telefon raqami${reg ? "<span class=\"hint\">Faqat sayt egasi ko'radi</span>" : ''}<input id="u-phone" name="phone" type="tel" required autocomplete="tel" placeholder="+998 90 123 45 67"></label>
    <label class="f">Parol${reg ? '<span class="hint">Kamida 8 belgi</span>' : ''}<input id="u-password" name="password" type="password" required ${reg ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"'}></label>
    ${demo ? "<p class=\"muted small\">Bu ko'rgazma: haqiqiy raqam va parolingizni yozmang.</p>" : ''}
    <p class="err" role="alert"></p><div><button class="btn">${reg ? "Ro'yxatdan o'tish" : 'Kirish'}</button></div>
    ${reg ? '' : `<p class="muted small">Parolni unutsangiz, o'qituvchingizdan yangi parol so'rang.</p>`}</form></div>`;
  $('#swap').onclick = (e) => { e.preventDefault(); authPage(reg ? 'kirish' : 'royxat', why && reg ? '' : why); };
  onSubmit($('form', main), async (f) => {
    me = await api('POST', reg ? 'register' : 'login', Object.fromEntries(f));
    await reload();
    if (/^#(kirish|royxat)/.test(location.hash)) location.hash = 'testlar';
    else route();
  });
}
async function logout() {
  await api('POST', 'logout').catch(() => {});
  me = null;
  await reload();
  location.hash = 'bosh';
}
function accountPage() {
  if (!me) return authPage('kirish');
  main.innerHTML = `<div class="wrap narrow"><h1>${isAdmin() ? 'Admin hisobi' : esc(me.name)}</h1>
    <p style="margin:12px 0 20px">${isAdmin() ? '' : `${esc(me.phone)}${me.group ? ', ' + esc(me.group) : ''}`}</p>
    <p><button class="btn alt" id="logout">Chiqish</button></p><h2 style="margin:32px 0 18px">Parolni o'zgartirish</h2>${PASSWORD_FORM}</div>`;
  $('#logout').onclick = logout;
  onSubmit($('form', main), async (f) => {
    await api('POST', 'password', { current: f.get('current'), next: f.get('next') });
    toast("Parol o'zgardi.");
    route();
  });
}
const PASSWORD_FORM = `<form class="form"><label class="f">Hozirgi parol<input id="pw-current" name="current" type="password" required autocomplete="current-password"></label>
  <label class="f">Yangi parol<span class="hint">Kamida 8 belgi</span><input id="pw-next" name="next" type="password" required minlength="8" autocomplete="new-password"></label>
  <p class="err" role="alert"></p><div><button class="btn">Saqlash</button></div></form>`;

async function ratingPage(id = '') {
  const mine = ++token;
  if (id && !topicById(id)) return notFound();
  const rows = await api('GET', 'rating' + (id ? `/${id}` : ''));
  if (mine !== token) return;
  main.innerHTML = `<div class="wrap narrow"><h1>Test natijalari reytingi</h1>
    <p style="margin:14px 0 20px">O'rin to'g'ri javoblar soniga qarab belgilanadi. Teng bo'lsa, kamroq savolda shu natijaga erishgan yuqori turadi.</p>
    <label class="form" style="margin-bottom:24px"><span class="muted">Mavzu</span><select id="r-topic"><option value="">Barcha mavzular</option>${topics().filter((t) => of('test', t.id).length).map((t) => `<option value="${t.id}" ${t.id === Number(id) ? 'selected' : ''}>${esc(t.title)}</option>`).join('')}</select></label>
    ${rows.length ? `<table class="rank"><thead><tr><th>O'rin</th><th>O'quvchi</th><th class="num">To'g'ri</th><th class="num">Foiz</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr class="${i ? '' : 'lead'} ${r.id === me?.id ? 'me' : ''}"><td>${i + 1}</td><td>${esc(r.name)}${r.id === me?.id ? ' (siz)' : ''}${r.group ? `<br><span class="muted small">${esc(r.group)}</span>` : ''}</td><td class="num">${r.ok} / ${r.total}</td><td class="num">${Math.round((r.ok / r.total) * 100)}%</td></tr>`).join('')}</tbody></table>`
    : `<p class="muted">Hali hech kim test ishlamagan. <a href="#testlar">Birinchi bo'lib ishlang</a>.</p>`}</div>`;
  $('#r-topic').onchange = (e) => (location.hash = 'reyting' + (e.target.value && '-' + e.target.value));
}

/* ---------- Shakl yordamchilari ---------- */
function onSubmit(form, fn) {
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button:not([type=button])');
    const err = $('.err[role=alert]', form);
    err.textContent = '';
    btn.disabled = true;
    try { await fn(new FormData(form)); }
    catch (x) { err.textContent = x.message; if (x.status === 401 && me) { me = null; toast('Sessiya tugadi. Qayta kiring.'); } }
    btn.disabled = false;
  };
}
function confirmClick(btn, fn, question = 'Ha, o\'chirish') {
  btn.onclick = async () => {
    if (!btn.dataset.sure) {
      const old = btn.textContent;
      btn.dataset.sure = 1;
      btn.textContent = question;
      setTimeout(() => { delete btn.dataset.sure; btn.textContent = old; }, 5000);
      return;
    }
    btn.disabled = true;
    try { await fn(); } catch (e) { toast(e.message); btn.disabled = false; }
  };
}

/* ---------- Admin panel ---------- */
async function reload() { items = await api('GET', isStaff() ? 'admin/content' : 'content'); }

function login() {
  main.innerHTML = `<div class="wrap narrow"><h1>Admin panelga kirish</h1><p style="margin-top:14px">Yordamchi bo'lsangiz, <a href="#kirish">telefon raqamingiz bilan kiring</a>.</p><form class="form" style="margin-top:24px">
    ${demo ? "<p>Ko'rgazmada parol tekshirilmaydi, istalgan so'zni yozing.</p>" : ''}
    <label class="f">Parol<input id="password" name="password" type="password" required autocomplete="current-password"></label>
    <p class="err" role="alert"></p><div><button class="btn">Kirish</button></div></form></div>`;
  onSubmit($('form', main), async (f) => {
    me = await api('POST', 'admin-login', { password: f.get('password') });
    await reload();
    route();
  });
}
const kindsFor = () => (isAdmin() ? Object.keys(LABEL) : HELPER_KINDS);
// Yordamchi faqat o'zi kiritgan savollarni boshqaradi.
const mine = (kind) => of(kind).filter((i) => isAdmin() || i.author === me.id);
const adminTabs = (cur) => `<h1 style="margin-bottom:18px">${isAdmin() ? 'Admin panel' : 'Savol kiritish'}</h1>
  <div class="tabs">${kindsFor().map((k) => `<a href="#admin-${k}" ${k === cur ? 'aria-current="page"' : ''}>${LABEL[k][0]} (${mine(k).length})</a>`).join('')}${isAdmin() ? `<a href="#admin-odamlar" ${cur === 'odamlar' ? 'aria-current="page"' : ''}>Foydalanuvchilar</a>` : ''}</div>`;
const uzDate = (s) => s && new Date(s.replace(' ', 'T') + 'Z').toLocaleDateString('ru-RU');
async function usersPage(query = '') {
  const my = ++token;
  const users = await api('GET', 'users');
  if (my !== token) return;
  main.innerHTML = `<div class="wrap">${adminTabs('odamlar')}<p>Yordamchi savol va test kirita oladi. Chiqarib yuborilgan odam saytga kira olmaydi, reytingdan yo'qoladi va shu raqam bilan qayta ro'yxatdan o'ta olmaydi.</p>
    <p class="search"><input id="u-search" type="search" placeholder="Ism, guruh yoki raqam" aria-label="Foydalanuvchini qidirish" value="${esc(query)}"></p><div id="note" role="status"></div><ul class="list" id="users"></ul></div>`;
  const draw = () => {
    const w = plain($('#u-search').value.trim());
    const list = users.filter((u) => plain(`${u.name} ${u.group} ${u.phone}`).includes(w));
    $('#users').innerHTML = list.map((u) => `<li class="admin-item" data-id="${u.id}"><div><b>${esc(u.name)}</b>${u.blocked ? ' <span class="err small">Chiqarib yuborilgan</span>' : u.role === 'helper' ? ' <span class="small"><b>Yordamchi</b></span>' : ''}<br>
      <span class="muted small">${[u.phone, u.group, uzDate(u.created)].filter(Boolean).map(esc).join(' · ')}</span></div>
      ${u.blocked ? '<button class="btn alt small" data-do="unblock">Qaytarish</button><button class="btn alt small" data-do="delete">Butunlay o\'chirish</button>'
        : `<button class="btn alt small" data-do="role">${u.role === 'helper' ? 'Yordamchilikdan olish' : 'Yordamchi qilish'}</button><button class="btn alt small" data-do="reset">Yangi parol berish</button><button class="btn small" data-do="block">Chiqarib yuborish</button>`}</li>`).join('')
      || `<li class="admin-item muted">${users.length ? 'Topilmadi.' : "Hali hech kim ro'yxatdan o'tmagan."}</li>`;
    $('#users').querySelectorAll('[data-do]').forEach((b) => {
      const u = users.find((x) => x.id === Number(b.closest('li').dataset.id));
      const put = (body) => api('PUT', 'users/' + u.id, body);
      const act = {
        block: () => put({ blocked: true }), unblock: () => put({ blocked: false }), delete: () => api('DELETE', 'users/' + u.id),
        role: () => put({ role: u.role === 'helper' ? 'student' : 'helper' }), reset: () => put({ reset: true }),
      }[b.dataset.do];
      confirmClick(b, async () => {
        const res = await act();
        await usersPage($('#u-search').value);
        if (res.password) $('#note').innerHTML = `<p class="score">${esc(u.name)} uchun yangi parol: <b>${esc(res.password)}</b><br>Uni o'quvchiga yuboring, bu yerda boshqa ko'rsatilmaydi.</p>`;
      }, 'Tasdiqlang');
    });
  };
  $('#u-search').oninput = draw;
  draw();
}
let filter = '';
function adminList(kind) {
  const isTopic = kind === 'topic';
  const free = NO_TOPIC.includes(kind);
  const list = isTopic ? topics() : free ? lessons().reverse() : mine(kind).filter((i) => !filter || i.topic_id === Number(filter));
  const canAdd = free || topics().length;
  main.innerHTML = `<div class="wrap">${adminTabs(kind)}<div class="row between">
    ${free ? '<span></span>' : `<select id="filter" aria-label="Mavzu bo'yicha saralash" style="max-width:340px"><option value="">Barcha mavzular</option>${topicOptions(filter)}</select>`}
    ${canAdd ? `<div class="row">${HELPER_KINDS.includes(kind) ? '<button class="btn alt" id="export">Excelga export</button><a class="btn alt" href="#admin-import">Import</a>' : ''}<a class="btn" href="#admin-${kind}-yangi">Yangi ${LABEL[kind][1]}</a></div>` : ''}</div>
    ${canAdd ? '' : isAdmin() ? '<p>Avval <a href="#admin-topic-yangi">mavzu qo\'shing</a>, keyin unga material kiritasiz.</p>' : "<p>Admin hali mavzu qo'shmagan.</p>"}
    <ul class="list">${list.map((i) => `<li class="admin-item"><div><b>${esc((i.title || i.text || 'Rasmli savol').slice(0, 140))}</b><br><span class="muted small">${[isTopic ? i.section : free ? when(i) + (lessonState(i) === 'tugagan' ? ', tugagan' : '') : topicById(i.topic_id)?.title, i.published ? '' : 'Yashirilgan', ['video', 'problem'].includes(kind) && !i.url ? "Video qo'shilmagan" : ''].filter(Boolean).map(esc).join(' · ')}</span></div>
      <a class="btn alt small" href="#admin-${kind}-${i.id}">Tahrirlash</a><button class="btn alt small" data-del="${i.id}">O'chirish</button></li>`).join('')}</ul>${list.length ? '' : empty(LABEL[kind][0])}</div>`;
  if ($('#export')) $('#export').onclick = exportQuestions;
  if ($('#filter')) $('#filter').onchange = (e) => { filter = e.target.value; adminList(kind); };
  main.querySelectorAll('[data-del]').forEach((b) => {
    const n = items.filter((i) => i.topic_id === Number(b.dataset.del)).length;
    confirmClick(b, async () => { await api('DELETE', 'items/' + b.dataset.del); await reload(); toast("O'chirildi."); adminList(kind); },
      n ? `Ichidagi ${n} ta material bilan o'chirilsinmi?` : undefined);
  });
}
const topicOptions = (sel) => topics().map((t) => `<option value="${t.id}" ${t.id === Number(sel) ? 'selected' : ''}>${esc(t.title)}</option>`).join('');

const field = (name, label, v, { area, hint, req, type = 'text', big } = {}) => `<label class="f">${label}${hint ? `<span class="hint">${hint}</span>` : ''}
  ${area ? `<textarea id="f-${name}" name="${name}" ${req ? 'required' : ''} ${big ? 'style="min-height:320px"' : ''}>${esc(v)}</textarea>` : `<input id="f-${name}" name="${name}" type="${type}" value="${esc(v)}" ${req ? 'required' : ''}>`}</label>`;
const fileField = (name, label, v, accept) => `<div class="f"><label class="f">${label}<input type="file" id="f-${name}-file" data-into="${name}" accept="${accept}"></label>
  <span class="hint" data-state="${name}"></span></div>`;
const pic = (name, label, v) => fileField(name, `${label} (JPG, PNG, WebP, ixtiyoriy)`, v, 'image/jpeg,image/png,image/webp')
  + `<div class="pic" data-pic="${name}" ${v ? '' : 'hidden'}><img src="${esc(v)}" alt="Yuklangan rasm"><button type="button" class="btn alt small" data-clear="${name}">Rasmni olib tashlash</button><input type="hidden" name="${name}" value="${esc(v)}"></div>`;
const optionPic = (i, v) => `<div class="optpic"><label class="btn alt small">${letter(i)} javobga rasm (ixtiyoriy)<input type="file" id="f-oi${i}" data-into="option_image_${i}" accept="image/jpeg,image/png,image/webp"></label>
  <span class="hint" data-state="option_image_${i}"></span>
  <div class="pic" data-pic="option_image_${i}" ${v ? '' : 'hidden'}><img src="${esc(v)}" alt="${letter(i)} javob rasmi"><button type="button" class="btn alt small" data-clear="option_image_${i}">Rasmni olib tashlash</button><input type="hidden" name="option_image_${i}" value="${esc(v)}"></div></div>`;
const sound = (name, label, v) => `<div class="f"><b>${label} (ixtiyoriy)</b><div class="row"><button type="button" class="btn alt" data-record="${name}">${v ? 'Qayta yozish' : 'Ovoz yozish'}</button>
  <label class="btn alt filebtn">Audio fayl yuklash<input type="file" id="f-${name}-file" data-into="${name}" accept=".mp3,.m4a,.ogg,.oga,.opus,audio/mpeg,audio/mp4,audio/ogg"></label></div>
  <span class="hint" data-state="${name}" role="status">Mikrofonda ${MAX_SECONDS / 60} daqiqagacha yozing yoki MP3, M4A, OGG fayl yuklang (10 MB gacha).</span></div>`
  + `<div class="pic" data-pic="${name}" ${v ? '' : 'hidden'}><audio ${v ? `src="${esc(v)}"` : ''} controls preload="none" aria-label="Yuklangan audio"></audio><button type="button" class="btn alt small" data-clear="${name}">Audioni olib tashlash</button><input type="hidden" name="${name}" value="${esc(v)}"></div>`;
const FORMAT = "Kichik sarlavha: ## Sarlavha. Ro'yxat: - band. Qalin yozuv: **so'z**.";
const videoFields = (label, v) => field('url', label, v.url, { hint: "YouTube havolasi. Faqat havola orqali ochiladigan (unlisted) video ham bo'ladi." })
  + fileField('url', 'Yoki kompyuterdan video yuklang (MP4, WebM, 100 MB gacha)', v.url, 'video/mp4,video/webm');

const FORMS = {
  topic: (v) => field('title', 'Mavzu nomi', v.title, { req: 1 }) + field('section', "Bo'lim", v.section, { hint: 'Masalan, Genetika' })
    + field('order', 'Tartib raqami', v.order ?? of('topic').length + 1, { type: 'number' }) + field('summary', 'Qisqa tavsif', v.summary, { area: 1 })
    + field('body', 'Mavzu matni', v.body, { area: 1, big: 1, hint: FORMAT }) + pic('image', 'Rasm', v.image),
  video: (v) => field('title', 'Dars nomi', v.title, { req: 1 }) + videoFields('Video havolasi', v) + field('note', 'Izoh', v.note, { area: 1 }),
  question: (v) => field('text', 'Savol', v.text, { area: 1, hint: "Rasm majburiy emas. Savol to'liq rasmda bo'lsa, matnni bo'sh qoldirsangiz bo'ladi." }) + pic('image', 'Savolga rasm', v.image) + field('answer', 'Javob', v.answer, { area: 1, hint: FORMAT }) + sound('answer_audio', 'Javobga ovoz', v.answer_audio) + pic('answer_image', 'Javobga rasm', v.answer_image),
  test: (v) => field('text', 'Savol', v.text, { area: 1, hint: "Rasm majburiy emas. Savol to'liq rasmda bo'lsa, matnni bo'sh qoldirsangiz bo'ladi." }) + pic('image', 'Savolga rasm', v.image) + `<div class="form"><b>Javob variantlari</b><span class="hint">To'g'ri javobni belgilang. Javob matn, rasm yoki ikkalasi bo'lishi mumkin.</span>
    ${Array.from({ length: Math.max(4, v.options?.length || 0) }, (_, i) => `<div class="optrow"><input type="radio" id="f-c${i}" name="correct" value="${i}" ${v.correct === i ? 'checked' : ''} aria-label="${letter(i)} to'g'ri javob"><span>${letter(i)}</span><input id="f-o${i}" name="option" value="${esc(v.options?.[i])}" aria-label="${letter(i)} variant"></div>${optionPic(i, v.option_images?.[i])}`).join('')}</div>`
    + field('explanation', "Izoh (o'quvchi javobni belgilagach chiqadi)", v.explanation, { area: 1 }) + sound('explanation_audio', 'Izohga ovoz', v.explanation_audio) + pic('explanation_image', 'Izohga rasm', v.explanation_image),
  problem: (v) => field('title', 'Masala nomi', v.title, { req: 1 }) + field('text', 'Masala sharti', v.text, { area: 1, req: 1 }) + pic('image', 'Rasm', v.image)
    + videoFields('Video yechim havolasi', v) + field('solution', 'Yozma yechim', v.solution, { area: 1, hint: FORMAT }) + pic('solution_image', 'Yechimga rasm', v.solution_image),
  lesson: (v) => field('title', 'Dars nomi', v.title, { req: 1 }) + field('start', 'Kuni va soati', v.start, { type: 'datetime-local', req: 1, hint: 'Toshkent vaqti bilan' })
    + field('minutes', 'Davomiyligi, daqiqa', v.minutes ?? 60, { type: 'number' })
    + field('link', 'Zoom havolasi', v.link, { type: 'url', req: 1, hint: "Zoom'da dars yarating, taklif (Invite) havolasini nusxalab shu yerga qo'ying. Uni faqat saytga kirgan o'quvchilar ko'radi." })
    + field('code', 'Zoom paroli (ixtiyoriy)', v.code) + field('note', 'Izoh (ixtiyoriy)', v.note, { area: 1 }),
};

let mic = null; // hozir yozilayotgan ovoz
function adminForm(kind, id, preset) {
  const isNew = id === 'yangi';
  const v = isNew ? { published: true, topic_id: preset || filter } : mine(kind).find((i) => i.id === Number(id));
  if (!v) return notFound();
  main.innerHTML = `<div class="wrap narrow"><p><a href="#admin-${kind}">${LABEL[kind][0]} ro'yxatiga qaytish</a></p><h1 style="margin-bottom:24px">${isNew ? `Yangi ${LABEL[kind][1]}` : 'Tahrirlash'}</h1>
    <form class="form">${NO_TOPIC.includes(kind) ? '' : `<label class="f">Mavzu<select id="f-topic" name="topic_id" required><option value="">Mavzuni tanlang</option>${topicOptions(v.topic_id)}</select></label>`}${FORMS[kind](v)}
    <label class="check"><input type="checkbox" id="f-published" name="published" ${v.published ? 'checked' : ''}> O'quvchilarga ko'rinsin</label>
    <p class="err" role="alert"></p><div class="row"><button class="btn" value="list">Saqlash</button>${isNew && kind !== 'topic' ? '<button class="btn alt" value="more">Saqlash va yana qo\'shish</button>' : ''}</div></form></div>`;
  const form = $('form', main);
  let more = false;
  form.querySelectorAll('button[value]').forEach((b) => (b.onclick = () => { more = b.value === 'more'; }));
  let busy = 0; // tugamagan yuklash va yozishlar soni
  const put = async (name, file) => {
    const state = $(`[data-state=${name}]`, form);
    let done = false; // kechikkan foiz xabari yakuniy yozuvni bosib ketmasin
    try {
      const url = await upload(file, (p) => { if (!done) state.textContent = `Yuklanmoqda: ${p}%`; });
      form.elements[name].value = url;
      state.textContent = 'Fayl yuklandi. Endi saqlang.';
      const box = $(`[data-pic=${name}]`, form);
      if (box) { $('img, audio', box).src = url; box.hidden = false; }
    } catch (e) { state.textContent = e.message; }
    done = true;
  };
  form.querySelectorAll('[data-into]').forEach((inp) => (inp.onchange = async () => {
    const file = inp.files[0];
    if (!file) return;
    busy++;
    await put(inp.dataset.into, file);
    inp.value = '';
    busy--;
  }));
  form.querySelectorAll('[data-record]').forEach((b) => (b.onclick = async () => {
    if (b.stop) return b.stop();
    if (mic) return toast("Avval boshlangan yozuvni to'xtating.");
    const name = b.dataset.record;
    const state = $(`[data-state=${name}]`, form);
    const others = [b, $(`[data-into=${name}]`, form), $(`[data-clear=${name}]`, form)];
    others.forEach((el) => (el.disabled = true));
    busy++;
    mic = { cancel() {} };
    let timer;
    try {
      state.textContent = 'Mikrofonga ruxsat bering.';
      const rec = await record();
      if (!form.isConnected) return rec.cancel(); // ruxsat kutilayotganda boshqa sahifaga o'tilgan
      mic = rec;
      $('audio', form.elements[name].parentElement).pause();
      const start = Date.now();
      const tick = () => {
        const sec = Math.floor((Date.now() - start) / 1000);
        state.textContent = `Yozilmoqda: ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
        if (sec >= MAX_SECONDS) rec.stop();
      };
      tick();
      timer = setInterval(tick, 250);
      b.stop = rec.stop;
      b.disabled = false;
      b.textContent = "Yozishni to'xtatish";
      b.classList.add('rec');
      const raw = await rec.result;
      clearInterval(timer);
      b.stop = null;
      b.disabled = true;
      b.classList.remove('rec');
      if (!raw) return;
      state.textContent = 'Ovoz tayyorlanmoqda.';
      await put(name, await toMp3(raw, (p) => (state.textContent = `Ovoz tayyorlanmoqda: ${p}%`)));
    } catch (e) { state.textContent = e.message; }
    finally {
      clearInterval(timer);
      mic = null;
      busy--;
      b.textContent = form.elements[name].value ? 'Qayta yozish' : 'Ovoz yozish';
      others.forEach((el) => (el.disabled = false));
    }
  }));
  form.querySelectorAll('[data-clear]').forEach((b) => (b.onclick = () => {
    form.elements[b.dataset.clear].value = '';
    const again = $(`[data-record=${b.dataset.clear}]`, form);
    if (again) again.textContent = 'Ovoz yozish';
    $(`[data-state=${b.dataset.clear}]`, form).textContent = 'Olib tashlandi. Endi saqlang.';
    b.parentElement.hidden = true;
    $('audio', b.parentElement)?.pause();
  }));
  onSubmit(form, async (f) => {
    if (busy) throw new Error("Ovoz yozilayotgan bo'lsa, to'xtating, keyin fayl yuklanib bo'lishini kuting.");
    const body = { ...Object.fromEntries(f), kind, published: f.has('published') };
    if (kind === 'test') { body.options = f.getAll('option'); body.option_images = body.options.map((_, i) => f.get(`option_image_${i}`)); body.correct = f.has('correct') ? Number(f.get('correct')) : null; }
    await api(isNew ? 'POST' : 'PUT', isNew ? 'items' : 'items/' + v.id, body);
    await reload();
    toast('Saqlandi.');
    if (more) { adminForm(kind, 'yangi', body.topic_id); scrollTo(0, 0); $('#f-title, #f-text').focus(); }
    else location.hash = 'admin-' + kind;
  });
}
/* Excel: ikkita varaq, export va import bir xil ko'rinishda. */
const COLS = {
  test: ['Mavzu', 'Savol', 'A', 'B', 'C', 'D', "To'g'ri javob", 'Izoh'],
  question: ['Mavzu', 'Savol', 'Javob'],
};
function exportQuestions() {
  if (demo) return toast("Excel fayl haqiqiy saytda yuklab olinadi, ko'rgazmada bu yopiq.");
  const rows = (kind, cells) => [COLS[kind], ...mine(kind).filter((i) => !filter || i.topic_id === Number(filter))
    .map((i) => [topicById(i.topic_id)?.title, i.text, ...cells(i)])];
  const blob = writeXlsx([
    { name: LABEL.test[0], rows: rows('test', (t) => [...Array.from({ length: 4 }, (_, n) => t.options[n] ?? ''), letter(t.correct), t.explanation]) },
    { name: LABEL.question[0], rows: rows('question', (q) => [q.answer]) },
  ]);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'biologiya-savollar.xlsx';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
// Varaqlarni ustun nomlari bo'yicha o'qiydi: ustunlar tartibi va varaq nomi muhim emas.
function sheetItems(sheets) {
  const out = { items: [], errors: [], skipped: 0 };
  const byName = new Map(topics().map((t) => [plain(t.title).trim(), t.id]));
  const keyOf = (kind, topic, text) => `${kind} ${topic} ${plain(text).replace(/\s+/g, ' ').trim()}`;
  const seen = new Set(HELPER_KINDS.flatMap((k) => of(k).map((i) => keyOf(k, i.topic_id, i.text))));
  for (const { name, rows } of sheets) {
    const head = (rows[0] || []).map((h) => plain(h).trim());
    const at = (title) => head.indexOf(plain(title));
    const kind = at('Savol') < 0 ? null : at("To'g'ri javob") >= 0 ? 'test' : at('Javob') >= 0 ? 'question' : null;
    if (!kind) { if (rows.length) out.errors.push(`"${name}" varag'ida kerakli ustunlar topilmadi.`); continue; }
    rows.slice(1).forEach((r, n) => {
      if (!r.some((c) => String(c).trim())) return;
      const cell = (title) => String(r[at(title)] ?? '').trim();
      try {
        const topic_id = byName.get(plain(cell('Mavzu')).trim());
        if (!topic_id) throw new Error(`"${cell('Mavzu')}" nomli mavzu saytda yo'q.`);
        const key = cell("To'g'ri javob").toUpperCase();
        const data = kind === 'test'
          ? { text: cell('Savol'), options: ['A', 'B', 'C', 'D', 'E', 'F'].map(cell), correct: /^[A-F]$/.test(key) ? key.charCodeAt(0) - 65 : null, explanation: cell('Izoh') }
          : { text: cell('Savol'), answer: cell('Javob') };
        const id = keyOf(kind, topic_id, data.text);
        if (data.text && seen.has(id)) return out.skipped++;
        clean(kind, data);
        seen.add(id);
        out.items.push({ ...data, kind, topic_id });
      } catch (e) { out.errors.push(`"${name}", ${n + 2}-qator: ${e.message}`); }
    });
  }
  return out;
}
function importPage() {
  main.innerHTML = `<div class="wrap narrow"><p><a href="#admin-test">Testlar ro'yxatiga qaytish</a></p><h1>Savollarni import qilish</h1>
    <h2 style="margin:28px 0 10px">Excel fayldan</h2><p>Fayl ko'rinishi exportdagi bilan bir xil. Namuna kerak bo'lsa, avval export qiling va shu faylni to'ldiring. Saytda bor savollar ikkinchi marta qo'shilmaydi. Rasm va audio Excelga kirmaydi, ularni savolni tahrirlab qo'shasiz.</p>
    <form class="form" id="xl"><label class="f">Excel fayl (.xlsx)<input id="i-file" type="file" accept=".xlsx"></label><div data-out aria-live="polite"></div><p class="err" role="alert"></p><div><button class="btn" disabled>Savollarni saqlash</button></div></form>
    <h2 style="margin:44px 0 10px">Matndan (faqat testlar)</h2><p>Testlarni Word yoki Telegramdan nusxalab joylang. To'g'ri javob oldiga * qo'ying yoki oxirida "Javob: B" deb yozing.</p>
    <form class="form" id="txt"><label class="f">Mavzu<select id="i-topic" name="topic_id" required><option value="">Mavzuni tanlang</option>${topicOptions(filter)}</select></label>
    <label class="f">Testlar matni<textarea id="i-text" name="text" required style="min-height:260px" placeholder="1. DNK qayerda joylashgan?&#10;A) Lizosomada&#10;*B) Yadroda&#10;C) Vakuolada&#10;Izoh: ixtiyoriy tushuntirish&#10;&#10;2. Keyingi savol"></textarea></label>
    <div data-out aria-live="polite"></div><p class="err" role="alert"></p><div><button class="btn">Testlarni saqlash</button></div></form></div>`;
  const report = (form, n, errors, extra = '') => {
    $('[data-out]', form).innerHTML = `<p><b>${n} ta savol tayyor.</b> ${extra}</p>${errors.slice(0, 20).map((e) => `<p class="err small">${esc(e)}</p>`).join('')}${errors.length > 20 ? `<p class="err small">Yana ${errors.length - 20} ta xato bor.</p>` : ''}`;
  };
  const save = async (list) => {
    const { added } = await api('POST', 'import', { items: list });
    await reload();
    toast(`${added} ta savol qo'shildi.`);
    filter = '';
    location.hash = 'admin-' + list[0].kind;
  };
  const xl = $('#xl'), txt = $('#txt');
  let ready = [];
  $('#i-file').onchange = async (e) => {
    const file = e.target.files[0];
    const btn = $('button', xl);
    ready = [];
    btn.disabled = true;
    $('.err[role]', xl).textContent = '';
    $('[data-out]', xl).textContent = '';
    if (!file) return;
    try {
      const { items: list, errors, skipped } = sheetItems(await readXlsx(file));
      ready = list;
      report(xl, list.length, errors, [skipped ? `${skipped} tasi saytda bor, o'tkazib yuborildi.` : '', errors.length ? 'Xatosi bor qatorlar qo\'shilmaydi.' : ''].join(' '));
      btn.disabled = !list.length;
    } catch (x) { $('.err[role]', xl).textContent = x.message; }
  };
  onSubmit(xl, () => save(ready));
  $('#i-text').oninput = (e) => { const { tests, errors } = parseTests(e.target.value); report(txt, tests.length, errors); };
  onSubmit(txt, async (f) => {
    const { tests, errors } = parseTests(f.get('text'));
    if (errors.length) throw new Error("Avval yuqorida ko'rsatilgan savollarni tuzating.");
    if (!tests.length) throw new Error('Testlar topilmadi.');
    await save(tests.map((t) => ({ ...t, kind: 'test', topic_id: Number(f.get('topic_id')) })));
  });
}
function admin(a, b) {
  if (!isStaff()) return login();
  if (a === 'import') return importPage();
  if (a === 'odamlar' && isAdmin()) return usersPage();
  const kind = a || kindsFor()[0];
  if (!kindsFor().includes(kind)) return notFound();
  return b ? adminForm(kind, b) : adminList(kind);
}

/* ---------- Yo'naltirish ---------- */
const NAV = [['bosh', 'Mavzular'], ['videolar', 'Video darslar'], ['savollar', 'Savollar'], ['testlar', 'Testlar'], ['masalalar', 'Masalalar'], ['onlayn', 'Onlayn darslar'], ['reyting', 'Reyting']];
const ROUTES = {
  bosh: home, mavzu: topicPage, videolar: () => kindPage('video'), savollar: () => kindPage('question'), masalalar: () => kindPage('problem'),
  onlayn: onlinePage, testlar: testsPage, test: quiz, reyting: ratingPage, admin, kirish: () => authPage('kirish'), royxat: () => authPage('royxat'), hisob: accountPage,
};
async function route() {
  token++;
  mic?.cancel();
  const [page, ...args] = (location.hash.slice(1) || 'bosh').split('-');
  const active = { mavzu: 'bosh', test: 'testlar' }[page] || page;
  $('#nav').innerHTML = [...NAV, ...(isStaff() ? [['admin', isAdmin() ? 'Admin' : 'Savol kiritish']] : []), me ? ['hisob', 'Hisobim'] : ['kirish', 'Kirish']].map(([h, l]) => `<a href="#${h}" ${h === active ? 'aria-current="page"' : ''}>${l}</a>`).join('');
  try { await (Object.hasOwn(ROUTES, page) ? ROUTES[page](...args) : notFound()); }
  catch (e) { main.innerHTML = `<div class="wrap"><p class="err">${esc(e.message)}</p></div>`; }
}
addEventListener('hashchange', () => { route(); scrollTo(0, 0); });

try {
  ({ me } = await api('GET', 'me'));
  await reload();
  if (demo) document.body.insertAdjacentHTML('afterbegin', "<p class=\"demo\">Bu ko'rgazma. Materiallar va reytingdagi ismlar namuna, kiritganlaringiz sahifa yangilanganda o'chadi.</p>");
  await route();
} catch (e) {
  main.innerHTML = `<div class="wrap"><p class="err">Sayt yuklanmadi: ${esc(e.message)}</p></div>`;
}
