#!/usr/bin/env node
/**
 * Sambungkan domain Vercel ke server Effixia (Railway/Render/Fly/VPS).
 * Vercel menyajikan file tampilan, semua permintaan lain (API, realtime, foto, manifest) diteruskan ke server.
 *
 *   npm run vercel:link -- https://effixia-production.up.railway.app
 *   npm run vercel:unlink            (kembali ke halaman panduan)
 *
 * Setelah itu: git commit & push → Vercel deploy ulang otomatis.
 */
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'vercel.json');
const arg = process.argv[2];

if (!arg || arg === '--unlink') {
  fs.writeFileSync(FILE, JSON.stringify({ rewrites: [{ source: '/(.*)', destination: '/vercel.html' }] }, null, 2) + '\n');
  console.log('✓ vercel.json dikembalikan ke halaman panduan (belum tersambung ke server).');
  process.exit(0);
}
let url;
try { url = new URL(arg); } catch { console.error('✖ URL tidak valid. Contoh: npm run vercel:link -- https://effixia.up.railway.app'); process.exit(1); }
if (url.protocol !== 'https:') { console.error('✖ Pakai alamat https:// dari Railway/Render/Fly.'); process.exit(1); }
if (/vercel\.app$/.test(url.hostname)) { console.error('✖ Itu alamat Vercel. Masukkan alamat SERVER (Railway/Render/Fly), bukan Vercel.'); process.exit(1); }
const origin = url.origin;

(async () => {
  // pastikan server memang Effixia & sedang menyala
  try {
    const r = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(10000) });
    const j = await r.json();
    if (!j.ok) throw new Error('respons tidak dikenal');
    console.log(`✓ Server Effixia ditemukan: versi ${j.version}, setup ${j.setup_done ? 'sudah' : 'belum'} dilakukan`);
  } catch (e) {
    console.warn(`⚠ Tidak bisa menghubungi ${origin}/api/health (${e.message}).`);
    console.warn('  Pastikan server Railway sudah menyala. vercel.json tetap ditulis.');
  }
  const cfg = {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    // file tampilan disajikan Vercel dari folder public/; selain itu diteruskan ke server
    rewrites: [{ source: '/(.*)', destination: `${origin}/$1` }],
    headers: [{ source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }, { key: 'Service-Worker-Allowed', value: '/' }] }],
  };
  fs.writeFileSync(FILE, JSON.stringify(cfg, null, 2) + '\n');
  console.log(`✓ vercel.json: semua permintaan diteruskan ke ${origin}`);
  console.log(`
Langkah berikutnya:
  1. Di Railway › Variables, tambahkan  PUBLIC_URL = https://<domain-vercel-kamu>
     (supaya QR meja & link memakai domain Vercel)
  2. git add vercel.json && git commit -m "Sambungkan Vercel ke server" && git push
  3. Vercel deploy ulang otomatis — buka domain Vercel-mu.
`);
})();
