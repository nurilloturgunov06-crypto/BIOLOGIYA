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
  // Audio turini brauzerlar har xil ataydi, shuning uchun fayl nomining oxiriga qaraladi.
  const ext = { jpeg: 'jpg', oga: 'ogg', opus: 'ogg' }[file.name.split('.').pop().toLowerCase()] || file.name.split('.').pop().toLowerCase();
  const type = { mp4: 'video/mp4', webm: 'video/webm', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg' }[ext];
  if (!type) throw new Error("Bu turdagi fayl to'g'ri kelmaydi. Rasm: JPG, PNG, WebP. Audio: MP3, M4A, OGG. Video: MP4, WebM.");
  const max = type.startsWith('video/') ? MAX_VIDEO_MB : 10;
  if (file.size > max * 1024 * 1024) throw new Error(`Fayl ${max} MB dan katta.${max === 10 ? '' : " Katta videoni YouTube'ga joylab, havolasini kiriting."}`);
  const { upload: send } = await import('./blob-client.js');
  try {
    const { url } = await send(`fayl.${ext}`, file, {
      access: 'public', handleUploadUrl: '/api/upload', contentType: type,
      multipart: file.size > 20e6, onUploadProgress: (p) => onProgress(Math.round(p.percentage)),
    });
    return url;
  } catch (e) {
    console.error(e);
    throw new Error("Fayl yuklanmadi. Internetni tekshiring. Takrorlansa, Vercel'da Blob ombori ulanganini tekshiring.");
  }
}
