# Effixia POS

Sistem kasir (POS) universal untuk **kafe, restoran, bakery, kedai, dan food court**. Kasir, layar dapur, layar antrian, menu online via QR, dan back office ada dalam satu sistem yang tersinkron secara realtime.

## Menjalankan

```bash
npm install      # sekali saja (hanya 1 dependensi: qrcode)
npm start        # → http://localhost:3000
```

Butuh **Node.js 22.13+**. Database SQLite dibuat otomatis di `data/effixia.db`, jadi tidak perlu instal database terpisah.

Saat pertama kali dibuka, wizard setup akan meminta nama usaha, jenis usaha, dan PIN pemilik. Jika memilih "menu contoh", sistem juga membuat akun **Kasir PIN 1111** dan **Dapur PIN 2222**.

Supaya tablet, HP pelanggan, dan TV bisa ikut terhubung, sambungkan perangkat ke WiFi yang sama lalu buka alamat jaringan yang tercetak di terminal (misalnya `http://192.168.1.10:3000`).

## Aplikasi

| URL | Untuk | Fitur |
|---|---|---|
| `/pos/` | Kasir | Login PIN, varian/add-on wajib & opsional, catatan per item, dine-in/takeaway/delivery, pilih meja, open bill, kirim ke dapur, tambah item susulan, diskon %/nominal/voucher, split payment (Tunai, QRIS, kartu, e-wallet), kembalian otomatis, struk thermal 58/80mm, struk via WhatsApp, refund, buka/tutup shift dengan rekap kas, denah meja, notifikasi pesanan online & panggilan meja |
| `/kitchen/` | Dapur | Tiket realtime, filter station (Dapur/Bar), timer dengan peringatan terlambat (>15 menit), penanda item tambahan, centang per item, alur Antre → Dimasak → Siap → Disajikan |
| `/queue/` | TV antrian | Daftar "Silakan ambil" & "Sedang disiapkan", nomor siap ditampilkan layar penuh dan dipanggil dengan suara bahasa Indonesia, QR untuk pesan |
| `/order/` | Pelanggan | Scan QR meja/takeaway, menu dengan foto & rekomendasi, varian, keranjang, pantau status live + nomor antrian, notifikasi saat siap (getar + suara), panggil pelayan, minta bill |
| `/admin/` | Pemilik/Manajer | Dashboard (penjualan, tren 7 hari, jam ramai, menu terlaris, metode bayar, stok menipis), produk + varian + foto + HPP + stok, kategori, voucher, meja + cetak QR, staf & peran, pelanggan & poin loyalti, laporan (produk, kategori, pembayaran, kasir, tipe, transaksi, shift) + export CSV, pengaturan pajak/service/pembulatan/struk/self-order |

## Fitur bisnis lanjutan

| Fitur | Di mana | Keterangan |
|---|---|---|
| **Inventori bahan baku & resep** | Back Office › Bahan & Stok, Produk › Edit › Resep | Stok bahan berkurang otomatis tiap terjual, kembali saat batal/refund. HPP dihitung dari resep. Menu otomatis "Habis" bila bahan kurang |
| **Stok masuk, opname, waste** | Bahan & Stok | Harga rata-rata tertimbang, selisih opname & waste tercatat, riwayat mutasi lengkap |
| **Promo otomatis** | Back Office › Promo Otomatis | Diskon %, potongan Rp, beli X gratis Y. Bisa dibatasi hari, jam (happy hour), tanggal, produk/kategori, min. belanja. Promo terbaik dipilih otomatis di kasir, menu online & layar pelanggan |
| **Tukar poin & level member** | Kasir › Diskon › Poin | Poin dari no. WhatsApp, ditukar jadi potongan. Level Silver/Gold. Refund mengembalikan poin |
| **Layar pelanggan** | `/display/?t=1` | Monitor kedua: keranjang live, hemat promo, total, QRIS, kembalian, nomor antrian, poin |
| **QRIS statis** | Pengaturan › QRIS | Tampil di kasir & layar pelanggan saat bayar QRIS |
| **Waiting list & reservasi** | `/antre/`, Kasir › Antre & Reservasi, App Pelayan | Tamu ambil nomor dari HP, dipanggil di TV antrian dengan suara. Reservasi online + konfirmasi WhatsApp |
| **Printer thermal jaringan** | Pengaturan › Printer | ESC/POS via LAN (port 9100). Tiket dapur per station otomatis, struk + buka laci kas |
| **Kas masuk/keluar & laba rugi** | Kasir › Shift, Laporan › Laba Rugi | Beban operasional dari kas keluar, HPP, waste → laba bersih |
| **Persetujuan PIN manajer & log audit** | Pengaturan › Keamanan, Log Aktivitas | Void item ke dapur, batal, refund, kas keluar & diskon besar oleh kasir wajib PIN manajer. Semua tercatat (siapa, disetujui siapa, nilai) |
| **Backup & import/export** | Back Office › Backup & Data | Backup harian otomatis, unduh/restore. Import/export produk CSV (Excel/Sheets) |

### Fitur restoran & pelanggan

| Fitur | Di mana | Keterangan |
|---|---|---|
| **Split bill per item, pindah meja, gabung bill** | Kasir › Pesanan › ⋯ | Pecah bill (status dapur & antrian ikut), pindah meja, gabung 2 bill jadi satu |
| **Item custom & diskon per item** | Kasir › ✏️ Item custom, ketuk baris keranjang | Harga bebas, diskon per item (juga untuk item yang sudah ke dapur). Di atas batas wajib PIN manajer |
| **Harga ojek online** | Kasir › Delivery › GoFood/GrabFood/ShopeeFood | Markup % otomatis per platform (Pengaturan) |
| **Saldo member** | Kasir › Pelanggan › 👛 Top-up, metode bayar 👛 Saldo | Deposit pelanggan, riwayat saldo, refund kembali ke saldo |
| **Absensi staf** | Tombol ⏱ Absen di layar PIN, Back Office › Absensi | Clock in/out dengan PIN, rekap jam kerja |
| **Ulasan pelanggan** | Halaman tracking pesanan, Back Office › Ulasan | Bintang + tag + komentar; ulasan ≤2★ dikirim ke HP owner |
| **Mode kiosk** | `/kiosk/?k=…` (link di Pengaturan) | Tablet self-service di counter, auto-reset, tanpa batas rate |
| **Menu bahasa Inggris** | Tombol 🇬🇧 EN di menu online & kiosk | Nama/deskripsi EN per produk & kategori |
| **Jadwal menu** | Kategori › Jadwal | Menu sarapan/makan siang otomatis tidak bisa dipesan di luar jam |
| **Analitik** | Back Office › Analitik | Waktu masak per menu, peta jam sibuk, menu engineering, pelanggan baru vs kembali, sumber pesanan |
| **Ringkasan harian** | Pengaturan › Ringkasan Harian, App Owner | Push notifikasi ke owner tiap malam + bagikan ke WhatsApp |
| **Mode gelap** | Menu tema di tiap aplikasi | Terang / gelap / ikuti HP, per perangkat |
| **Struk digital** | `/r/KODE`, link otomatis di WhatsApp | Struk online yang bisa dibagikan/dicetak, lengkap ongkir, tip, poin |
| **Kartu member digital** | `/m/TOKEN`, Kasir › Pelanggan › 💳 Kirim kartu member | Poin, saldo, level, progres ke level berikut, riwayat belanja |
| **Pesan-antar toko** | Pengaturan › Pesan-Antar, menu online, Kasir › Delivery › Langsung | Alamat, ongkir flat / gratis di atas minimal belanja, status "sedang diantar" ke HP pelanggan |
| **Pre-order jam ambil** | Menu online (takeaway) | Pilih jam ambil; tampil di kasir & layar dapur |
| **Supplier & Purchase Order** | Back Office › Supplier & PO | PO otomatis dari bahan di bawah minimum, kirim via WhatsApp, terima barang → stok & HPP terupdate |
| **Notifikasi stok menipis** | HP owner (push) & kasir | Saat bahan/produk melewati batas minimum (maks 1x/hari per bahan) |
| **Tip** | Pengaturan › Tip, jendela pembayaran | 5/10/15% atau nominal, masuk kas shift & laporan |
| **Poster QR meja** | Meja & QR › 🪧 Poster meja | Tent card, kartu A6, atau stiker — dengan info WiFi |

## Deploy ke server (domain + HTTPS otomatis)

```bash
cp .env.example .env      # isi DOMAIN=pos.tokoanda.com (A record → IP VPS)
docker compose up -d      # Caddy mengurus sertifikat Let's Encrypt
```

Tanpa Docker: lihat `deploy/effixia.service` (systemd). Data tersimpan di volume `effixia-data` / folder `data/`. Lalu isi **URL publik** di Pengaturan supaya QR menu memakai domain.

## Aplikasi mobile (PWA)

Semua aplikasi bisa di-install ke Home Screen iPhone/Android dan berjalan layar penuh seperti aplikasi native.

| URL | Aplikasi HP | Fitur |
|---|---|---|
| `/waiter/` | **Pelayan** | Denah meja live, input pesanan di meja (varian, catatan), tambah item ke bill terbuka, notifikasi "siap antar", panggilan meja, tarik untuk refresh |
| `/owner/` | **Owner** | Omzet live vs kemarin, laba, pesanan aktif, grafik 7 hari, menu terlaris, saklar "menu habis" & atur stok dari HP |
| `/pos/` | Kasir | Tab bar bawah di HP, **transaksi offline**: tetap bisa bayar saat WiFi putus, otomatis sinkron (idempoten, tidak dobel) |
| `/order/` | Pelanggan | Ajakan install, **notifikasi saat pesanan siap**, pesan ulang 1 ketuk, menu favorit ❤️, menu tetap tampil saat offline |
| `/kitchen/` | Dapur | Notifikasi pesanan baru, layout 1 kolom di HP |

### HTTPS (wajib di iPhone untuk notifikasi & offline)

```bash
npm run cert   # buat sertifikat lokal (sekali), lalu restart: npm start
```

Server lalu juga melayani `https://<IP>:3443`. Di iPhone (sekali saja):
1. Buka `http://<IP>:3000/ca.crt` di Safari → **Allow**
2. Settings › General › **VPN & Device Management** → install profil "Effixia Local CA"
3. Settings › General › About › **Certificate Trust Settings** → aktifkan "Effixia Local CA"
4. Buka `https://<IP>:3443/waiter/` (atau aplikasi lain) → Share → **Add to Home Screen**
5. Buka dari ikon Home Screen → Akun → **Aktifkan notifikasi** (butuh iOS 16.4+)

Pelanggan umum tidak perlu langkah ini: menu QR tetap jalan lewat `http`. Untuk notifikasi pelanggan dari internet, pasang di domain dengan HTTPS sungguhan dan isi "URL publik" di Pengaturan.

## Arsitektur

- `server.js`: server HTTP Node tanpa framework, berisi REST API, SSE realtime (`/api/events`), dan SQLite (`node:sqlite`).
- `public/`: frontend vanilla JS tanpa build step. `assets/core.*` berisi design system dan helper bersama.
- Semua harga, diskon, pajak, dan stok **dihitung ulang di server**, jadi harga dari klien tidak dipercaya.
- PIN di-hash (HMAC-SHA256). Login dibatasi 10 percobaan gagal per 5 menit, dan self-order dibatasi 6 pesanan per menit per IP.

Variabel environment: `PORT` (default 3000) dan `DATA_DIR` (default `./data`).

## Langkah produksi berikutnya

- Integrasi pembayaran QRIS dinamis/e-wallet (Midtrans, Xendit) di `payOrder`
- Cetak langsung ke printer thermal ESC/POS (Bluetooth/USB) tanpa dialog print
- Mode offline (service worker + antrean sinkronisasi) dan multi-outlet
- HTTPS + domain publik (isi "URL publik" di Pengaturan) agar menu QR bisa diakses dari luar WiFi
- Backup otomatis `data/effixia.db`
