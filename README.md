# Billi Bolalar Akademiyasi: biologiya sayti (Vercel uchun)

- `public/`: sahifalar. `api/` va `lib/`: server qismi. Ma'lumotlar Neon Postgres bazasida, rasm va videolar Vercel Blob omborida.
- Jadvallar va 3 ta namuna mavzu birinchi ochilishda o'zi yaratiladi.

## Vercel'da kerak bo'ladigan sozlamalar

| Nomi | Qayerdan |
|---|---|
| `DATABASE_URL` | Storage → Neon bazasini loyihaga ulaganda o'zi qo'shiladi |
| `BLOB_READ_WRITE_TOKEN` | Storage → Blob (Public), "Add a read-write token env var" belgilanganda qo'shiladi |
| `ADMIN_PASSWORD` | O'zingiz qo'shasiz, kamida 8 belgi |

Sozlama qo'shilgach yoki o'zgargach, **Redeploy** qilish kerak.

Admin parolini unutsangiz, `ADMIN_PASSWORD` ga yangi qiymat yozib Redeploy qiling.

## Saytni yangilash

Yangi fayllar papkasini Vercel'dagi shu loyiha ustiga tashlang. Bazadagi ma'lumotlar o'zgarmaydi.

`public/blob-client.js` fayli `@vercel/blob/client` paketidan esbuild bilan yig'ilgan.
