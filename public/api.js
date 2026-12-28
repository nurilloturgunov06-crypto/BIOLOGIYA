// Server bilan aloqa.
export const demo = false;

export async function api(method, path, body) {
  const res = await fetch('/api/' + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Server javob bermadi.'), { status: res.status });
  return data;
}

export const MAX_VIDEO_MB = 100;

// Fayl server orqali emas, to'g'ridan-to'g'ri Vercel Blob omboriga yuklanadi.
export async function upload(file, onProgress) {
  const ext = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type];
  if (!ext) throw new Error('Faqat MP4, WebM, JPG, PNG yoki WebP fayl yuklang.');
  const max = file.type.startsWith('video/') ? MAX_VIDEO_MB : 10;
  if (file.size > max * 1024 * 1024) throw new Error(`Fayl ${max} MB dan katta.${max === 10 ? '' : " Katta videoni YouTube'ga joylab, havolasini kiriting."}`);
  const { upload: send } = await import('./blob-client.js');
  try {
    const { url } = await send(`fayl.${ext}`, file, {
      access: 'public', handleUploadUrl: '/api/upload', contentType: file.type,
      multipart: file.size > 20e6, onUploadProgress: (p) => onProgress(Math.round(p.percentage)),
    });
    return url;
  } catch (e) {
    console.error(e);
    throw new Error("Fayl yuklanmadi. Internetni tekshiring. Takrorlansa, Vercel'da Blob ombori ulanganini tekshiring.");
  }
}
