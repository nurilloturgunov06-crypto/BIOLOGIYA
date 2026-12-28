// Saytning API qismi. Vercel'da bitta funksiya bo'lib ishlaydi, sahifalar public/ papkasidan beriladi.
import crypto from 'node:crypto';
import { del } from '@vercel/blob';
import { handleUpload } from '@vercel/blob/client';
import { HttpError, hash, init, query, sha, transaction, verify } from './db.js';
import { HELPER_KINDS, KINDS, NO_TOPIC, checkTests, choiceKey, clean, isBlob, lessonLinks, mediaOf, newPassword, person, phoneNumber, publicView } from '../public/logic.js';

const SESSION_DAYS = 30;
const IMAGES = ['image/jpeg', 'image/png', 'image/webp'];
const AUDIOS = ['audio/mpeg', 'audio/mp4', 'audio/ogg'];
const VIDEOS = ['video/mp4', 'video/webm'];
const MAX_VIDEO_MB = Number(process.env.MAX_VIDEO_MB) || 100;

const toItem = (r) => ({ ...r.data, id: r.id, kind: r.kind, topic_id: r.topic_id, author: r.author });
const allItems = async () => (await query('SELECT * FROM items ORDER BY id')).map(toItem);
const one = async (sql, params) => (await query(sql, params))[0];

/* ---------- Sessiya ---------- */
const cookie = (req) => (req.headers.cookie || '').match(/(?:^|;\s*)sid=([\w-]+)/)?.[1];
// null | { role: 'admin' } | { role: 'helper' | 'student', id, name, group, phone }
async function whoIs(req) {
  const sid = cookie(req);
  const row = sid && await one(`
    SELECT s.user_id, u.id, u.name, u.grp AS "group", u.phone, u.role FROM sessions s LEFT JOIN users u ON u.id = s.user_id
    WHERE s.token = $1 AND s.expires > now() AND NOT COALESCE(u.blocked, false)`, [sha(sid)]);
  if (!row) return null;
  const { user_id, ...user } = row;
  return user_id === null ? { role: 'admin' } : user;
}
const sessionCookie = (req, value, maxAge) =>
  `sid=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`;

async function startSession(req, res, status, userId) {
  const sid = crypto.randomBytes(32).toString('base64url');
  await query('DELETE FROM sessions WHERE expires < now()');
  await query('INSERT INTO sessions VALUES ($1, $2, now() + make_interval(days => $3))', [sha(sid), userId, SESSION_DAYS]);
  const me = userId === null ? { role: 'admin' } : await one('SELECT id, name, grp AS "group", phone, role FROM users WHERE id = $1', [userId]);
  send(res, status, me, { 'Set-Cookie': sessionCookie(req, sid, SESSION_DAYS * 86400) });
}

const clientIp = (req) => req.headers['x-real-ip'] || req.socket?.remoteAddress || '';
// Takroriy urinishlarni cheklaydi: kalit bo'yicha `max` tadan keyin `minutes` daqiqa kutish.
async function attempt(key, max, minutes) {
  await query('DELETE FROM tries WHERE until < now()');
  const { n } = await one(`INSERT INTO tries VALUES ($1, 1, now() + make_interval(mins => $2))
    ON CONFLICT (key) DO UPDATE SET n = tries.n + 1 RETURNING n`, [sha(key), minutes]);
  if (n > max) throw new HttpError(429, "Urinishlar ko'payib ketdi. Birozdan keyin qayta urinib ko'ring.");
}
const forgive = (key) => query('DELETE FROM tries WHERE key = $1', [sha(key)]);

/* ---------- Yordamchilar ---------- */
function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}
async function readJson(req) {
  let body;
  try {
    body = req.body; // Vercel tayyorlab bergan bo'lsa
    if (body === undefined) {
      const parts = [];
      for await (const c of req) parts.push(c);
      body = Buffer.concat(parts);
    }
    if (typeof body === 'string' || Buffer.isBuffer(body)) body = JSON.parse(body);
  } catch { body = null; }
  if (!body || typeof body !== 'object') throw new HttpError(400, "So'rov noto'g'ri.");
  return body;
}
// Tekshiruv xatosini 400 javobga aylantiradi.
const valid = (fn, ...args) => {
  try { return fn(...args); } catch (e) { throw new HttpError(400, e.message); }
};
async function topicOf(kind, body) {
  if (NO_TOPIC.includes(kind)) return null;
  const t = await one("SELECT id FROM items WHERE id = $1 AND kind = 'topic'", [idOf(body.topic_id)]);
  if (!t) throw new HttpError(400, 'Mavzuni tanlang.');
  return t.id;
}
const idOf = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : 0; };

// Hech bir materialda ishlatilmay qolgan yuklangan fayllarni o'chiradi.
async function dropFiles(rows) {
  const urls = rows.flatMap(mediaOf).filter(isBlob);
  if (!urls.length) return;
  const used = new Set((await allItems()).flatMap(mediaOf));
  const unused = urls.filter((u) => !used.has(u));
  if (unused.length) await del(unused, { abortSignal: AbortSignal.timeout(4000) }).catch((e) => console.error("Fayl o'chmadi:", e.message));
}

// choiceKey/isRight qoidasining (public/logic.js) SQL ko'rinishi.
const RATING = `
  SELECT u.id, u.name, u.grp AS "group", COUNT(*)::int AS total,
    (COUNT(*) FILTER (WHERE a.choice IN (NULLIF(i.data->'options'->>((i.data->>'correct')::int), ''), '#' || (i.data->>'correct'))))::int AS ok
  FROM answers a JOIN users u ON u.id = a.user_id JOIN items i ON i.id = a.test_id
  WHERE u.role = 'student' AND NOT u.blocked AND ($1::int = 0 OR i.topic_id = $1)
  GROUP BY u.id ORDER BY ok DESC, total ASC, u.id ASC LIMIT 500`;

/* ---------- API ---------- */
async function api(req, res) {
  const url = new URL(req.url, 'http://x');
  const path = (url.searchParams.get('__path') ?? url.pathname.replace(/^\/api\/?/, '')).replace(/^\/+|\/+$/g, '');
  const route = `${req.method} ${path}`;
  await init();

  if (route === 'GET content') return send(res, 200, publicView(await allItems()));
  if (req.method === 'GET' && /^rating(\/\d+)?$/.test(path)) return send(res, 200, await query(RATING, [idOf(path.slice(7))]));
  if (route === 'POST register') {
    const body = await readJson(req);
    const p = valid(person, body);
    const password = valid(newPassword, body.password);
    await attempt('reg ' + clientIp(req), 100, 60);
    const user = await one('INSERT INTO users (phone, name, grp, password) VALUES ($1, $2, $3, $4) ON CONFLICT (phone) DO NOTHING RETURNING id',
      [p.phone, p.name, p.group, hash(password)]);
    if (!user) throw new HttpError(409, "Bu raqam ro'yxatdan o'tgan. Kirish sahifasidan kiring.");
    return startSession(req, res, 201, user.id);
  }
  if (route === 'POST login') {
    const body = await readJson(req);
    const phone = valid(phoneNumber, body.phone);
    const key = `login ${clientIp(req)} ${phone}`;
    await attempt(key, 10, 5);
    const user = await one('SELECT * FROM users WHERE phone = $1', [phone]);
    if (!user || !verify(String(body.password ?? ''), user.password)) throw new HttpError(401, "Telefon raqami yoki parol noto'g'ri.");
    if (user.blocked) throw new HttpError(403, 'Sizning hisobingiz sayt egasi tomonidan yopilgan.');
    await forgive(key);
    return startSession(req, res, 200, user.id);
  }
  const adminHash = async () => (await one("SELECT value FROM settings WHERE key = 'password'")).value;
  if (route === 'POST admin-login') {
    const { password } = await readJson(req);
    const key = 'admin ' + clientIp(req);
    await attempt(key, 10, 5);
    if (!verify(String(password ?? ''), await adminHash())) throw new HttpError(401, "Parol noto'g'ri.");
    await forgive(key);
    return startSession(req, res, 200, null);
  }

  const me = await whoIs(req);
  if (route === 'GET me') return send(res, 200, { me });
  if (!me) throw new HttpError(401, 'Avval saytga kiring.');

  if (route === 'POST logout') {
    await query('DELETE FROM sessions WHERE token = $1', [sha(cookie(req))]);
    return send(res, 200, {}, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }
  if (route === 'POST password') {
    const { current, next } = await readJson(req);
    const admin = me.role === 'admin';
    await attempt('pw ' + (me.id ?? 'admin'), 10, 5);
    const saved = admin ? await adminHash() : (await one('SELECT password FROM users WHERE id = $1', [me.id])).password;
    if (!verify(String(current ?? ''), saved)) throw new HttpError(400, "Hozirgi parol noto'g'ri.");
    const pw = hash(valid(newPassword, next));
    if (admin) await query("UPDATE settings SET value = $1 WHERE key = 'password'", [pw]);
    else await query('UPDATE users SET password = $1 WHERE id = $2', [pw, me.id]);
    await query('DELETE FROM sessions WHERE user_id IS NOT DISTINCT FROM $1 AND token <> $2', [me.id ?? null, sha(cookie(req))]);
    return send(res, 200, {});
  }
  if (route === 'GET lessons') return send(res, 200, lessonLinks(await allItems()));
  if (route === 'POST check') {
    const { answers } = await readJson(req);
    const items = await allItems();
    const results = checkTests(items, answers && typeof answers === 'object' ? answers : {});
    if (me.role === 'student') {
      const rows = items.filter((t) => results[t.id]).map((t) => [t.id, choiceKey(t, answers[t.id])]).filter(([, choice]) => choice);
      if (rows.length) await query('INSERT INTO answers SELECT $1, * FROM unnest($2::int[], $3::text[]) ON CONFLICT DO NOTHING',
        [me.id, rows.map((r) => r[0]), rows.map((r) => r[1])]);
    }
    return send(res, 200, results);
  }

  /* --- Quyisi faqat admin va yordamchilar uchun --- */
  const isAdmin = me.role === 'admin';
  if (!isAdmin && me.role !== 'helper') throw new HttpError(403, "Bunga ruxsatingiz yo'q.");
  const mayEdit = (kind, author) => isAdmin || (HELPER_KINDS.includes(kind) && author === me.id);

  if (route === 'GET admin/content') {
    const all = await allItems();
    if (isAdmin) return send(res, 200, all);
    return send(res, 200, [...publicView(all).filter((i) => i.author !== me.id), ...all.filter((i) => i.author === me.id)]);
  }
  if (path === 'users' || path.startsWith('users/')) {
    if (!isAdmin) throw new HttpError(403, "Bunga ruxsatingiz yo'q.");
    if (route === 'GET users')
      return send(res, 200, await query(`SELECT id, name, grp AS "group", phone, role, blocked,
        to_char(created AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') AS created FROM users ORDER BY id DESC`));
    const user = await one('SELECT * FROM users WHERE id = $1', [idOf(path.split('/')[1])]);
    if (!user) throw new HttpError(404, 'Foydalanuvchi topilmadi.');
    if (req.method === 'DELETE') {
      await query('DELETE FROM users WHERE id = $1', [user.id]);
      return send(res, 200, {});
    }
    if (req.method === 'PUT') {
      const body = await readJson(req);
      const role = ['student', 'helper'].includes(body.role) ? body.role : user.role;
      const blocked = typeof body.blocked === 'boolean' ? body.blocked : user.blocked;
      const temp = body.reset ? crypto.randomBytes(4).toString('hex') : null;
      await query('UPDATE users SET role = $1, blocked = $2, password = $3 WHERE id = $4', [role, blocked, temp ? hash(temp) : user.password, user.id]);
      if (blocked || temp) await query('DELETE FROM sessions WHERE user_id = $1', [user.id]);
      return send(res, 200, temp ? { password: temp } : {});
    }
  }
  const add = 'INSERT INTO items (kind, topic_id, data, author) VALUES ($1, $2, $3, $4) RETURNING id';
  if (route === 'POST items') {
    const body = await readJson(req);
    if (!KINDS.includes(body.kind)) throw new HttpError(400, "Noma'lum bo'lim.");
    if (!mayEdit(body.kind, me.id)) throw new HttpError(403, 'Yordamchi faqat savol va test kirita oladi.');
    const data = valid(clean, body.kind, body);
    return send(res, 201, await one(add, [body.kind, await topicOf(body.kind, body), data, me.id ?? null]));
  }
  if (route === 'POST import') {
    const { items } = await readJson(req);
    if (!Array.isArray(items) || !items.length) throw new HttpError(400, 'Savollar topilmadi.');
    const topics = new Set((await query("SELECT id FROM items WHERE kind = 'topic'")).map((t) => t.id));
    const rows = items.map((i) => {
      if (!HELPER_KINDS.includes(i?.kind)) throw new HttpError(400, 'Faqat savol va testlarni import qilish mumkin.');
      if (!topics.has(i.topic_id)) throw new HttpError(400, 'Mavzuni tanlang.');
      return { kind: i.kind, topic_id: i.topic_id, data: valid(clean, i.kind, i) };
    });
    await query(`INSERT INTO items (kind, topic_id, data, author)
      SELECT x->>'kind', (x->>'topic_id')::int, x->'data', $2 FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY t(x, n) ORDER BY n`,
      [JSON.stringify(rows), me.id ?? null]);
    return send(res, 201, { added: rows.length });
  }
  if (route === 'POST upload') {
    // Fayl brauzerdan to'g'ridan-to'g'ri Vercel Blob'ga ketadi, bu yerda faqat ruxsat beriladi.
    if (!process.env.BLOB_READ_WRITE_TOKEN) throw new HttpError(503, "Fayl ombori ulanmagan. Vercel'da Storage bo'limidan Blob yarating (read-write token bilan) va Redeploy qiling.");
    const body = await readJson(req);
    const answer = await handleUpload({
      body, request: req,
      onBeforeGenerateToken: async (name) => {
        const video = isAdmin && /\.(mp4|webm)$/.test(name);
        return { allowedContentTypes: video ? VIDEOS : /\.(mp3|m4a|ogg)$/.test(name) ? AUDIOS : IMAGES, maximumSizeInBytes: (video ? MAX_VIDEO_MB : 10) * 1024 * 1024, addRandomSuffix: true };
      },
    });
    return send(res, 200, answer);
  }
  if (path.startsWith('items/') && (req.method === 'PUT' || req.method === 'DELETE')) {
    const body = req.method === 'PUT' ? await readJson(req) : null;
    const row = await one('SELECT * FROM items WHERE id = $1', [idOf(path.slice(6))]);
    if (!row) throw new HttpError(404, 'Material topilmadi.');
    if (!mayEdit(row.kind, row.author)) throw new HttpError(403, "Yordamchi faqat o'zi kiritgan savollarni o'zgartira oladi.");
    const removed = [toItem(row)];
    if (body) {
      const data = valid(clean, row.kind, body);
      await query('UPDATE items SET topic_id = $1, data = $2 WHERE id = $3', [await topicOf(row.kind, body), data, row.id]);
    } else {
      removed.push(...(await query('SELECT * FROM items WHERE topic_id = $1', [row.id])).map(toItem));
      await query('DELETE FROM items WHERE id = $1', [row.id]);
    }
    await dropFiles(removed);
    return send(res, 200, {});
  }
  throw new HttpError(404, 'Topilmadi.');
}

export default async function handler(req, res) {
  try { await api(req, res); }
  catch (e) {
    if (!e.status) console.error(e);
    if (res.headersSent) return res.end();
    send(res, e.status || 500, { error: e.status ? e.message : 'Serverda xatolik yuz berdi.' });
  }
}
