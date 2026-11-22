# Deploy Effixia POS ke internet

Effixia adalah **server Node.js yang terus menyala** dengan **database SQLite di disk**. Karena itu aplikasi ini butuh platform yang menyediakan:

1. proses server yang terus berjalan (untuk notifikasi realtime kasir ↔ dapur ↔ layar antrian ↔ HP pelanggan),
2. **disk permanen** (volume) untuk file database,
3. HTTPS (otomatis di semua platform di bawah).

> ❌ **Vercel, Netlify, Cloudflare Pages, GitHub Pages tidak bisa dipakai.** Platform itu serverless/statis: server dimatikan setelah tiap request dan disk dihapus, jadi data transaksi akan hilang dan halaman berhenti di "loading". Repo ini berisi `vercel.json` yang menampilkan halaman panduan bila terlanjur di-deploy ke Vercel.

## ⭐ Pakai domain Vercel + server Railway

Vercel dipakai sebagai **pintu depan** (domain & tampilan cepat), server + database berjalan di Railway.

1. Siapkan server Railway (langkah "Pilihan 1" di bawah) sampai dapat alamat `https://xxxx.up.railway.app`.
2. Railway › **Variables** › tambah `PUBLIC_URL` = alamat Vercel-mu (mis. `https://tokoku.vercel.app`) → QR meja & link memakai domain Vercel.
3. Di komputer:
   ```bash
   npm run vercel:link -- https://xxxx.up.railway.app
   git add vercel.json && git commit -m "Sambungkan Vercel ke server" && git push
   ```
4. Vercel deploy ulang otomatis. Buka domain Vercel → setup toko dengan **KODE SETUP** dari Railway › Logs.

Catatan: Vercel membatasi upload maks 4,5 MB — untuk **Upload backup** besar, buka Back Office lewat alamat Railway langsung. Koneksi realtime diputus Vercel berkala; aplikasi otomatis menyambung ulang (dan polling cadangan), jadi tetap jalan.
Untuk memutus sambungan: `npm run vercel:unlink`.

## Pilihan 1 — Railway (paling mudah)

1. Buka [railway.com](https://railway.com) › **New Project** › **Deploy from GitHub repo** › pilih repo ini. Railway membaca `railway.json` dan membangun `Dockerfile` otomatis.
2. Di service yang terbentuk: **Settings › Volumes › Add Volume**, mount path **`/data`**. *(Wajib, tanpa ini data hilang setiap deploy.)*
3. **Settings › Networking › Generate Domain** → dapat URL `https://xxxx.up.railway.app`.
4. Buka tab **Deployments › View Logs**, cari baris **`🔑 KODE SETUP: 123456`**.
5. Buka URL-nya, isi wizard setup + kode setup tadi. Selesai.

Biaya: paket Hobby ± US$5/bulan (sudah termasuk pemakaian kecil seperti ini).

## Pilihan 2 — Render

1. [render.com](https://render.com) › **New › Blueprint** › pilih repo ini (memakai `render.yaml`: Docker + disk 1 GB di `/data`).
2. Kode setup: **Environment › SETUP_KEY** (dibuat otomatis oleh Render) — salin dan masukkan saat setup.
3. Disk permanen membutuhkan paket **Starter** (berbayar). Paket gratis Render tertidur saat sepi & tidak menyimpan data, jadi tidak cocok untuk kasir.

## Pilihan 3 — Fly.io

```bash
fly launch --no-deploy          # pakai fly.toml yang sudah ada (region Singapura)
fly volumes create effixia_data --size 1 --region sin
fly deploy
fly logs                        # lihat "KODE SETUP"
```

## Pilihan 4 — VPS sendiri (Docker + HTTPS otomatis)

```bash
cp .env.example .env            # isi DOMAIN=pos.tokoanda.com (A record → IP VPS)
docker compose up -d            # Caddy mengurus sertifikat Let's Encrypt
docker compose logs app | grep "KODE SETUP"
```

## Setelah online

- **Back Office › Pengaturan › URL publik**: isi dengan domain kamu (mis. `https://pos.tokoanda.com`) supaya QR meja & link kiosk memakai domain itu.
- Cetak ulang **QR meja** dari Back Office › Meja & QR Order.
- Di HP staf, buka URL baru › **Add to Home Screen** › aktifkan notifikasi. Karena sudah HTTPS asli, **tidak perlu** memasang sertifikat lokal lagi.
- Pindah data dari Mac: Back Office › **Backup & Data** › unduh backup di Mac, lalu di server baru: unggah file itu ke volume sebagai `/data/restore-pending.db` dan restart (atau pakai tombol Restore jika backup sudah ada di server).

## Variabel environment

| Variabel | Default | Fungsi |
|---|---|---|
| `PORT` | `3000` | Port HTTP (platform biasanya mengisi otomatis) |
| `DATA_DIR` | `./data` (`/data` di Docker) | Lokasi database, upload, backup — **harus di volume permanen** |
| `TRUST_PROXY` | `1` di Docker | Baca IP asli & https dari proxy platform (aktif otomatis di Railway/Render/Fly) |
| `SETUP_KEY` | acak (dicetak di log) | Kode wajib saat setup pertama di server publik |
| `SESSION_DAYS` | `30` | Login staf kedaluwarsa bila tidak dipakai sekian hari |

## Cek kesehatan

`GET /healthz` → `ok` · `GET /api/health` → versi, uptime, status setup.
