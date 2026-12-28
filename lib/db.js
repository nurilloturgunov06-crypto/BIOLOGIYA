// Postgres bilan ishlash: jadvallar birinchi so'rovda o'zi yaratiladi.
import crypto from 'node:crypto';
import pg from 'pg';
import { clean } from '../public/logic.js';
import seed from './namuna.js';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const hash = (pw, salt = crypto.randomBytes(16).toString('hex')) =>
  `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
export const verify = (pw, saved) =>
  crypto.timingSafeEqual(Buffer.from(hash(pw, saved.split(':')[0])), Buffer.from(saved));
export const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS items (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind TEXT NOT NULL,
    topic_id INTEGER REFERENCES items(id) ON DELETE CASCADE,
    data JSONB NOT NULL,
    author INTEGER                      -- yordamchi kiritgan bo'lsa uning raqami, NULL = sayt egasi
  );
  CREATE INDEX IF NOT EXISTS items_topic ON items(topic_id);
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    phone TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    grp TEXT NOT NULL,
    password TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'helper')),
    blocked BOOLEAN NOT NULL DEFAULT false,
    created TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, -- NULL = sayt egasi (admin)
    expires TIMESTAMPTZ NOT NULL
  );
  -- Har bir savolga faqat birinchi javob yoziladi, qayta ishlash reytingni o'zgartirmaydi.
  CREATE TABLE IF NOT EXISTS answers (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    test_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    choice TEXT NOT NULL,
    PRIMARY KEY (user_id, test_id)
  );
  CREATE INDEX IF NOT EXISTS answers_test ON answers(test_id);
  CREATE TABLE IF NOT EXISTS tries (key TEXT PRIMARY KEY, n INTEGER NOT NULL, until TIMESTAMPTZ NOT NULL);
`;

let pool;
let ready;

export const query = (sql, params) => pool.query(sql, params).then((r) => r.rows);

export async function transaction(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn((sql, params) => c.query(sql, params).then((x) => x.rows));
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { c.release(); }
}

export function init() {
  ready ??= setup().catch((e) => { ready = null; throw e; });
  return ready;
}
async function setup() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new HttpError(503, "Ma'lumotlar bazasi ulanmagan. Vercel'da Storage bo'limidan Neon bazasini shu loyihaga ulang va Redeploy qiling.");
  if (!pool) {
    pool = new pg.Pool({ connectionString: url, max: 3, idleTimeoutMillis: 10000, connectionTimeoutMillis: 15000 });
    pool.on('error', (e) => console.error('Baza ulanishi uzildi:', e.message));
  }
  await transaction(async (q) => {
    await q('SELECT pg_advisory_xact_lock(727001)'); // ikki nusxa bir vaqtda jadval yaratmasin
    await q(SCHEMA);
    const saved = Object.fromEntries((await q('SELECT key, value FROM settings')).map((r) => [r.key, r.value]));
    const put = (k, v) => q('INSERT INTO settings VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [k, v]);

    // ADMIN_PASSWORD Vercel'da o'zgartirilsa, admin paroli ham yangilanadi (parol unutilganda kerak bo'ladi).
    const pw = (process.env.ADMIN_PASSWORD || '').trim();
    if (pw && (!saved.admin_env || !verify(pw, saved.admin_env))) {
      if (pw.length < 8) throw new HttpError(503, "ADMIN_PASSWORD kamida 8 belgidan iborat bo'lsin. Uni Vercel'da o'zgartirib, Redeploy qiling.");
      const h = hash(pw);
      await put('password', h);
      await put('admin_env', h);
      await q('DELETE FROM sessions WHERE user_id IS NULL');
    } else if (!saved.password) {
      throw new HttpError(503, "Admin paroli berilmagan. Vercel'da Environment Variables bo'limiga ADMIN_PASSWORD qo'shing va Redeploy qiling.");
    }
    if (!saved.seeded) {
      const add = 'INSERT INTO items (kind, topic_id, data) VALUES ($1, $2, $3) RETURNING id';
      for (const { items, ...topic } of seed) {
        const [{ id }] = await q(add, ['topic', null, clean('topic', topic)]);
        for (const { kind, ...d } of items) await q(add, [kind, id, clean(kind, d)]);
      }
      await put('seeded', '1');
    }
  });
}
