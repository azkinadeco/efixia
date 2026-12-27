/* Effixia — shared frontend helpers (vanilla JS, tanpa build step) */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rp = (n) => (n < 0 ? '-' : '') + 'Rp' + Math.abs(Math.round(Number(n) || 0)).toLocaleString('id-ID');
const num = (s) => parseInt(String(s ?? '').replace(/[^\d-]/g, ''), 10) || 0;
const fmtNum = (n) => (Number(n) || 0).toLocaleString('id-ID');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const parseTs = (s) => (s ? new Date(s.replace(' ', 'T')) : null);
const fmtTime = (s) => { const d = parseTs(s); return d ? d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '-'; };
const fmtDateTime = (s) => { const d = parseTs(s); return d ? d.toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-'; };
const minsSince = (s) => { const d = parseTs(s); return d ? Math.max(0, Math.floor((Date.now() - d) / 60000)) : 0; };
const ago = (s) => { const m = minsSince(s); return m < 1 ? 'baru saja' : m < 60 ? `${m} mnt` : `${Math.floor(m / 60)} jam ${m % 60} mnt`; };

const ORDER_TYPE = { dine_in: 'Makan di tempat', take_away: 'Bawa pulang', delivery: 'Delivery' };
const ORDER_TYPE_SHORT = { dine_in: 'Dine-in', take_away: 'Takeaway', delivery: 'Delivery' };
const KITCHEN = {
  none: ['Belum dikirim', ''], queued: ['Antre', 'badge-info'], preparing: ['Dimasak', 'badge-warn'],
  ready: ['Siap', 'badge-ok'], served: ['Selesai', ''],
};
const PAYMENT_METHODS = [
  { id: 'Tunai', icon: '💵' }, { id: 'QRIS', icon: '🔳' }, { id: 'Debit', icon: '💳' }, { id: 'Kredit', icon: '💳' },
  { id: 'GoPay', icon: '🟢' }, { id: 'OVO', icon: '🟣' }, { id: 'ShopeePay', icon: '🟠' }, { id: 'DANA', icon: '🔵' }, { id: 'Transfer', icon: '🏦' },
];

// ---------------------------------------------------------------- API
const Auth = {
  get token() { try { return localStorage.getItem('effixia_token'); } catch { return null; } },
  set token(v) { try { v ? localStorage.setItem('effixia_token', v) : localStorage.removeItem('effixia_token'); } catch { } },
  staff: null,
};
async function api(method, url, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (Auth.token) headers.Authorization = 'Bearer ' + Auth.token;
  let res;
  try { res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined }); }
  catch { const e = new Error('Tidak terhubung ke server. Periksa koneksi.'); e.offline = true; throw e; }
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json().catch(() => ({})) : {};
  // server tidak menjalankan API (mis. hanya file statis di Vercel) → pesan jelas, bukan loading tanpa akhir
  if (!ct.includes('json') && url.startsWith('/api/') && (res.status === 404 || res.status === 405 || res.status >= 500 || res.ok)) {
    const e = new Error('Server Effixia tidak ditemukan di alamat ini (API tidak merespons).'); e.status = res.status; e.noApi = true;
    window.dispatchEvent(new CustomEvent('effixia:noapi'));
    throw e;
  }
  if (res.status === 401 && Auth.token && !url.includes('/auth/login')) { Auth.token = null; window.dispatchEvent(new Event('effixia:logout')); }
  if (res.status === 413 && !data.error) data.error = 'Data terlalu besar untuk diteruskan lewat Vercel. Untuk upload file besar (mis. backup), buka Back Office lewat alamat server Railway langsung.';
  if (!res.ok) { const e = new Error(data.error || `Error ${res.status}`); e.status = res.status; e.code = data.code; throw e; }
  return data;
}
api.get = (u) => api('GET', u); api.post = (u, b) => api('POST', u, b || {}); api.put = (u, b) => api('PUT', u, b); api.del = (u) => api('DELETE', u);

// ---------------------------------------------------------------- UI
function toast(msg, type = '') {
  let box = $('.toasts');
  if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = 'toast ' + type; t.innerHTML = esc(msg);
  box.appendChild(t);
  setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, type === 'bad' ? 4200 : 2600);
}
function openModal({ title = '', body = '', foot = '', size = '', onMount, onClose, dismissable = true } = {}) {
  const bd = document.createElement('div');
  bd.className = 'modal-backdrop';
  bd.innerHTML = `<div class="modal ${size}" role="dialog" aria-modal="true">
    ${title ? `<div class="modal-head"><h3>${title}</h3>${dismissable ? '<button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="Tutup">✕</button>' : ''}</div>` : ''}
    <div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}</div>`;
  document.body.appendChild(bd);
  const m = { el: bd.firstElementChild, closed: false };
  m.close = (v) => { if (m.closed) return; m.closed = true; bd.remove(); document.removeEventListener('keydown', onKey); onClose?.(v); };
  const onKey = (e) => { if (e.key === 'Escape' && dismissable && bd === $$('.modal-backdrop').pop()) m.close(); };
  document.addEventListener('keydown', onKey);
  bd.addEventListener('mousedown', (e) => { if (e.target === bd && dismissable) m.close(); });
  $$('[data-close]', bd).forEach((b) => b.addEventListener('click', () => m.close()));
  onMount?.(m.el, m);
  setTimeout(() => $('[autofocus]', bd)?.focus(), 30);
  return m;
}
function confirmDialog(message, { title = 'Konfirmasi', ok = 'Ya, lanjutkan', danger = false, input = null } = {}) {
  return new Promise((resolve) => {
    openModal({
      title, body: `<p style="margin:0 0 12px">${message}</p>${input ? `<input class="input" id="cd-input" placeholder="${esc(input)}" autofocus>` : ''}`,
      foot: `<button class="btn" data-close>Batal</button><button class="btn ${danger ? 'btn-bad' : 'btn-primary'}" id="cd-ok">${ok}</button>`,
      onMount: (el, m) => { $('#cd-ok', el).onclick = () => { resolve(input ? $('#cd-input', el).value : true); m.close(); }; },
      onClose: () => resolve(false),
    });
  });
}
function thumb(p, size = 56, radius) {
  const st = size ? `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.52)}px;${radius ? `border-radius:${radius}px` : ''}` : '';
  return `<div class="thumb" style="${st}">${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy">` : esc(p.emoji || '🍽️')}</div>`;
}
const optText = (opts) => (opts || []).map((o) => o.choice).join(', ');

// ---------------------------------------------------------------- Realtime
function connectEvents(handler, onStatus) {
  let es = null; let retry; let stopped = false; let poll = null;
  // cadangan: bila koneksi realtime gagal (jaringan/proxy memblokir), muat ulang data tiap 15 detik
  const startPoll = () => { if (!poll && !stopped) poll = setInterval(() => { if (!document.hidden) handler({ type: 'order', synthetic: true }); }, 15000); };
  const stopPoll = () => { clearInterval(poll); poll = null; };
  const watchdog = setTimeout(() => { if (!es || es.readyState !== 1) startPoll(); }, 8000);
  const open = () => {
    if (stopped || es) return;
    es = new EventSource('/api/events');
    es.onopen = () => { stopPoll(); clearTimeout(watchdog); onStatus?.(true); };
    es.onmessage = (e) => { try { handler(JSON.parse(e.data)); } catch (x) { console.error(x); } };
    es.onerror = () => { onStatus?.(false); close(); startPoll(); clearTimeout(retry); retry = setTimeout(open, 2500); };
  };
  const close = () => { if (es) { es.close(); es = null; } };
  // Tutup koneksi saat halaman ditinggalkan. Tanpa ini, tiap pindah halaman menyisakan 1 koneksi
  // dan setelah 6 halaman browser (batas 6 koneksi HTTP/1.1 per host) menggantung.
  window.addEventListener('pagehide', () => { clearTimeout(retry); close(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) { onStatus?.(false); open(); handler({ type: 'resync' }); } });
  // hemat baterai: putus saat tab/HP di latar belakang lama, sambung lagi saat dibuka (data disegarkan)
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (!es) { open(); handler({ type: 'resync' }); }
    else if (hiddenAt && Date.now() - hiddenAt > 60000) handler({ type: 'resync' });
  });
  open();
  return () => { stopped = true; clearTimeout(retry); stopPoll(); close(); };
}

// ---------------------------------------------------------------- Sound
let audioCtx;
function chime(kind = 'new') {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const notes = kind === 'ready' ? [784, 988, 1175, 1568] : kind === 'alert' ? [880, 660, 880, 660] : [660, 880];
    notes.forEach((f, i) => {
      const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      const t = audioCtx.currentTime + i * 0.16;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.connect(g).connect(audioCtx.destination); o.start(t); o.stop(t + 0.55);
    });
  } catch { }
}
function speak(text) {
  try {
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'id-ID'; u.rate = 0.92;
    const v = speechSynthesis.getVoices().find((x) => /^id/i.test(x.lang));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  } catch { }
}
const spellQueue = (label) => String(label || '').replace(/^([A-Z]*)0*(\d+)$/, (_, p, n) => `${p.split('').join(' ')} ${n}`);

// ---------------------------------------------------------------- PIN login
function pinLogin(root, { title = 'Masuk', subtitle = 'Masukkan PIN staf Anda', storeName = '', logo = '☕', onSuccess }) {
  let pin = '';
  root.innerHTML = `<div class="pin-screen">
    <div class="pin-card">
      <div class="pin-logo">${esc(logo)}</div>
      <div class="muted small" style="font-weight:700;letter-spacing:.08em;text-transform:uppercase">${esc(storeName)}</div>
      <h2 style="margin:6px 0 4px">${esc(title)}</h2>
      <div class="muted">${esc(subtitle)}</div>
      <div class="pin-dots">${'<i></i>'.repeat(6)}</div>
      <div class="pin-err"></div>
      <div class="pin-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 'C', 0, '⌫'].map((k) => `<button type="button" class="pin-key" data-k="${k}" ${k === 'C' ? 'aria-label="Hapus semua"' : k === '⌫' ? 'aria-label="Hapus satu digit"' : ''}>${k}</button>`).join('')}</div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="pin-go" style="margin-top:14px">Masuk</button>
      <button type="button" class="btn btn-ghost btn-block" id="pin-att" style="margin-top:6px">⏱ Absen masuk / pulang</button>
      <div class="muted small" style="margin-top:14px"><a href="/">← Kembali ke beranda</a></div>
    </div></div>`;
  const dots = $$('.pin-dots i', root); const errEl = $('.pin-err', root);
  const goBtn = $('#pin-go', root);
  const draw = () => dots.forEach((d, i) => d.classList.toggle('on', i < pin.length));
  let loggingIn = false;
  const submit = async () => {
    if (loggingIn) return;
    if (pin.length < 4) { errEl.textContent = 'PIN minimal 4 digit'; return; }
    loggingIn = true; goBtn.disabled = true; goBtn.textContent = 'Memeriksa…';
    try {
      const r = await api.post('/api/auth/login', { pin });
      Auth.token = r.token; Auth.staff = r.staff;
      onSuccess(r.staff);
    } catch (e) {
      loggingIn = false; goBtn.disabled = false; goBtn.textContent = 'Masuk';
      errEl.textContent = e.message; pin = ''; draw();
      $('.pin-card', root).animate([{ transform: 'translateX(-8px)' }, { transform: 'translateX(8px)' }, { transform: 'translateX(0)' }], { duration: 250 });
    }
  };
  const press = (k) => {
    errEl.textContent = '';
    if (k === 'C') pin = ''; else if (k === '⌫') pin = pin.slice(0, -1); else if (pin.length < 6) pin += k;
    draw();
  };
  $$('.pin-key', root).forEach((b) => (b.onclick = () => press(b.dataset.k)));
  $('#pin-go', root).onclick = submit;
  $('#pin-att', root).onclick = async () => {
    if (pin.length < 4) { errEl.textContent = 'Ketik PIN dulu, lalu tekan Absen'; return; }
    try {
      const r = await api.post('/api/attendance/clock', { pin });
      const jam = fmtTime(r.status === 'in' ? r.clock_in : r.clock_out);
      openModal({ body: `<div class="center" style="padding:20px 0 6px"><div style="font-size:54px">${r.status === 'in' ? '👋' : '🏠'}</div>
        <h2>${r.status === 'in' ? 'Selamat bekerja' : 'Terima kasih'}, ${esc(r.name)}!</h2>
        <div class="muted" style="margin-top:6px">${r.status === 'in' ? 'Absen masuk' : 'Absen pulang'} tercatat pukul <b>${jam}</b>${r.status === 'out' ? ` · kerja ${Math.floor(r.minutes / 60)} jam ${r.minutes % 60} mnt` : ''}</div></div>`,
        foot: '<button class="btn btn-primary btn-block" data-close>OK</button>' });
      haptic(30); pin = ''; draw();
    } catch (e) { errEl.textContent = e.message; pin = ''; draw(); }
  };
  const onKey = (e) => {
    if (!document.body.contains(root.querySelector('.pin-screen'))) return document.removeEventListener('keydown', onKey);
    if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('⌫'); else if (e.key === 'Enter') submit();
  };
  document.addEventListener('keydown', onKey);
}
async function ensureLogin(root, opts) {
  if (Auth.token) {
    try {
      Auth.staff = await api.get('/api/auth/me');
      try { localStorage.setItem('effixia_staff', JSON.stringify(Auth.staff)); } catch { }
      return Auth.staff;
    } catch (e) {
      // offline: tetap login dengan data staf terakhir supaya kasir bisa jalan
      if (e.offline) { try { const s = JSON.parse(localStorage.getItem('effixia_staff')); if (s) { Auth.staff = s; return s; } } catch { } }
      Auth.token = null;
    }
  }
  return new Promise((resolve) => pinLogin(root, { ...opts, onSuccess: (s) => { try { localStorage.setItem('effixia_staff', JSON.stringify(s)); } catch { } resolve(s); } }));
}

// ---------------------------------------------------------------- Receipt
function receiptHTML(o, s, { copy = '' } = {}) {
  const line = (a, b, cls = '') => `<div class="r ${cls}"><span>${a}</span><span>${b}</span></div>`;
  return `<div class="receipt ${s.paper_width === '80' ? 'w80' : ''}">
    <div class="c b" style="font-size:15px">${esc(s.store_name)}</div>
    ${s.address ? `<div class="c">${esc(s.address)}</div>` : ''}${s.phone ? `<div class="c">${esc(s.phone)}</div>` : ''}
    ${copy ? `<div class="c b">*** ${esc(copy)} ***</div>` : ''}
    <div class="hr"></div>
    ${o.queue_label ? `<div class="c">No. Antrian</div><div class="c big">${esc(o.queue_label)}</div><div class="hr"></div>` : ''}
    ${line('No', esc(o.code))}${line('Waktu', esc(fmtDateTime(o.paid_at || o.created_at)))}
    ${line('Tipe', esc(ORDER_TYPE_SHORT[o.type] || o.type))}${o.table_name ? line('Meja', esc(o.table_name)) : ''}
    ${o.customer_name ? line('Pelanggan', esc(o.customer_name)) : ''}${o.cashier_name || o.staff_name ? line('Kasir', esc(o.cashier_name || o.staff_name)) : ''}
    <div class="hr"></div>
    ${o.items.map((i) => `<div>${esc(i.name)}</div>
      ${i.options?.length ? `<div class="opt">${esc(optText(i.options))}</div>` : ''}${i.note ? `<div class="opt">* ${esc(i.note)}</div>` : ''}
      ${line(`&nbsp;${i.qty} x ${fmtNum(i.unit_price)}`, fmtNum(i.subtotal))}`).join('')}
    <div class="hr"></div>
    ${line('Subtotal', fmtNum(o.subtotal))}
    ${o.promo_discount ? line(`Promo ${esc(o.promo_name || '')}`, '-' + fmtNum(o.promo_discount)) : ''}
    ${o.discount ? line(`Diskon${o.voucher_code ? ' (' + esc(o.voucher_code) + ')' : ''}`, '-' + fmtNum(o.discount)) : ''}
    ${o.points_discount ? line(`Tukar ${o.points_redeemed} poin`, '-' + fmtNum(o.points_discount)) : ''}
    ${o.service ? line('Service', fmtNum(o.service)) : ''}${o.tax ? line(esc(s.tax_label || 'Pajak'), fmtNum(o.tax)) : ''}
    ${line('<b>TOTAL</b>', `<b>${fmtNum(o.total)}</b>`)}
    ${(o.payments || []).map((p) => line(esc(p.method), fmtNum(p.amount))).join('')}
    ${o.change_amount ? line('Kembali', fmtNum(o.change_amount)) : ''}
    ${o.points_earned ? line('Poin didapat', '+' + fmtNum(o.points_earned)) : ''}
    ${o.payment_status === 'unpaid' ? '<div class="c b" style="margin-top:4px">BELUM DIBAYAR</div>' : ''}
    ${o.payment_status === 'refunded' ? '<div class="c b" style="margin-top:4px">REFUND</div>' : ''}
    <div class="hr"></div>
    <div class="c">${esc(s.receipt_footer || 'Terima kasih!')}</div>
    <div class="c" style="font-size:10px;margin-top:4px">Powered by Effixia POS</div>
  </div>`;
}
function printHTML(html) {
  let area = $('#print-area');
  if (!area) { area = document.createElement('div'); area.id = 'print-area'; document.body.appendChild(area); }
  area.innerHTML = html;
  setTimeout(() => window.print(), 50);
}

// ---------------------------------------------------------------- image resize (admin upload)
function resizeImage(file, max = 600) {
  return new Promise((resolve, reject) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const r = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = reject; img.src = url;
  });
}
function applyTheme(color) {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return;
  const r = document.documentElement.style;
  r.setProperty('--brand', color);
  r.setProperty('--brand-600', `color-mix(in srgb, ${color} 85%, #000)`);
  r.setProperty('--brand-50', `color-mix(in srgb, ${color} 10%, var(--card))`);
  r.setProperty('--brand-100', `color-mix(in srgb, ${color} 20%, var(--card))`);
}
function downloadCSV(name, rows) {
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = name; a.click();
}

// ================================================================ MOBILE / PWA
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } };
function haptic(p = 12) { try { navigator.vibrate?.(p); } catch { } }

let swReg = null;
async function registerSW() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return null;
  try { swReg = await navigator.serviceWorker.register('/sw.js'); return swReg; } catch { return null; }
}
registerSW();
if (isStandalone()) document.documentElement.classList.add('standalone');
if (isIOS) document.documentElement.classList.add('ios');

// ---------- banner offline/online
(function netBanner() {
  const show = () => {
    let b = document.getElementById('net-banner');
    if (navigator.onLine) { if (b) { b.textContent = '✓ Kembali online'; b.className = 'net-banner on'; setTimeout(() => b.remove(), 1600); } return; }
    if (!b) { b = document.createElement('div'); b.id = 'net-banner'; document.body.appendChild(b); }
    b.className = 'net-banner'; b.textContent = '⚠ Offline — data terakhir ditampilkan';
  };
  window.addEventListener('online', show); window.addEventListener('offline', show);
  if (!navigator.onLine) document.addEventListener('DOMContentLoaded', show);
})();

// ---------- install ke Home Screen
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; window.dispatchEvent(new Event('effixia:installable')); });
function canInstall() { return !isStandalone() && (!!deferredInstall || isIOS); }
async function doInstall(appName = 'aplikasi') {
  if (deferredInstall) { deferredInstall.prompt(); const r = await deferredInstall.userChoice.catch(() => null); deferredInstall = null; return r?.outcome === 'accepted'; }
  openModal({
    title: `Install ${esc(appName)}`,
    body: `<div class="col" style="gap:14px">
      <div class="install-step"><b>1</b><div>Ketuk tombol <b>Share</b> <span class="ios-share">⬆︎</span> di bawah layar Safari</div></div>
      <div class="install-step"><b>2</b><div>Gulir lalu pilih <b>“Add to Home Screen”</b> / <b>“Tambahkan ke Layar Utama”</b></div></div>
      <div class="install-step"><b>3</b><div>Ketuk <b>Add</b>. Aplikasi muncul di Home Screen dan terbuka layar penuh 🎉</div></div>
      ${!window.isSecureContext ? '<div class="muted small">💡 Untuk notifikasi & mode offline, buka lewat alamat <b>https://</b> (lihat panduan di README).</div>' : ''}
    </div>`,
    foot: '<button class="btn btn-primary btn-block" data-close>Mengerti</button>',
  });
  return false;
}
/** kartu ajakan install yang muncul sekali (bisa ditutup, muncul lagi setelah 7 hari) */
function installNudge(appName, key) {
  const k = 'effixia_nudge_' + key;
  if (!canInstall() || Date.now() - lsGet(k, 0) < 7 * 864e5) return;
  setTimeout(() => {
    if (document.getElementById('install-nudge') || !canInstall()) return;
    const el = document.createElement('div');
    el.id = 'install-nudge'; el.className = 'install-nudge';
    el.innerHTML = `<div class="grow"><b>Install ${esc(appName)}</b><div class="small muted">Buka lebih cepat dari Home Screen, layar penuh seperti aplikasi.</div></div>
      <button class="btn btn-primary btn-sm" data-i>Install</button><button class="btn btn-ghost btn-sm btn-icon" data-x aria-label="Tutup">✕</button>`;
    document.body.appendChild(el);
    $('[data-i]', el).onclick = () => { el.remove(); lsSet(k, Date.now()); doInstall(appName); };
    $('[data-x]', el).onclick = () => { el.remove(); lsSet(k, Date.now()); };
  }, 2500);
}

// ---------- push notification
function pushSupported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext; }
function pushBlockedReason() {
  if (!window.isSecureContext) return 'Notifikasi butuh koneksi HTTPS. Buka aplikasi lewat alamat https://';
  if (isIOS && !isStandalone()) return 'Di iPhone, install aplikasi ke Home Screen dulu, lalu aktifkan notifikasi dari sana.';
  if (!('PushManager' in window)) return 'Browser ini belum mendukung push notification.';
  if (Notification.permission === 'denied') return 'Notifikasi diblokir. Izinkan di pengaturan browser/iPhone.';
  return '';
}
function b64ToU8(b64) { const p = '='.repeat((4 - (b64.length % 4)) % 4); const raw = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...raw].map((c) => c.charCodeAt(0))); }
/** aktifkan push. target: {staff:true} atau {order_code:'ABC123'} */
async function enablePush(target) {
  const why = pushBlockedReason();
  if (why) throw new Error(why);
  const { enabled, key } = await api.get('/api/push/key');
  if (!enabled) throw new Error('Server belum mengaktifkan push notification');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Izin notifikasi tidak diberikan');
  const reg = swReg || (await navigator.serviceWorker.ready);
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(key) });
  const json = sub.toJSON();
  if (target.staff) await api.post('/api/push/subscribe-staff', { subscription: json });
  else await api.post('/api/push/subscribe', { subscription: json, order_code: target.order_code });
  return true;
}
async function pushActive() {
  if (!pushSupported() || Notification.permission !== 'granted') return false;
  const reg = swReg || (await navigator.serviceWorker.getRegistration());
  return !!(reg && (await reg.pushManager.getSubscription()));
}

// ---------- pull to refresh (untuk daftar di HP)
function pullToRefresh(container, onRefresh, scroller = null) {
  let startY = null; let dist = 0; let busy = false;
  const top = () => (scroller ? scroller.scrollTop : window.scrollY);
  const ind = document.createElement('div'); ind.className = 'ptr'; ind.innerHTML = '<div class="spinner"></div>';
  container.prepend(ind);
  const target = scroller || document;
  target.addEventListener('touchstart', (e) => { if (top() <= 0 && !busy) startY = e.touches[0].clientY; }, { passive: true });
  target.addEventListener('touchmove', (e) => {
    if (startY == null) return;
    const d = Math.max(0, Math.min(90, (e.touches[0].clientY - startY) * 0.5));
    if (d === dist) return;
    // jari bergerak ke atas (scroll biasa) → lepaskan, jangan ganggu scroll
    if (d === 0 && dist === 0) { startY = null; return; }
    dist = d; ind.style.height = dist + 'px'; ind.style.opacity = dist / 60;
  }, { passive: true });
  target.addEventListener('touchend', async () => {
    if (startY == null) return;
    startY = null;
    if (dist > 55) { busy = true; haptic(); ind.style.height = '50px'; try { await onRefresh(); } finally { busy = false; } }
    ind.style.height = '0'; ind.style.opacity = 0; dist = 0;
  });
}

// ---------- antrean transaksi offline (dipakai kasir)
const OfflineQueue = {
  key: 'effixia_offline_queue',
  list() { return lsGet(this.key, []); },
  add(entry) { const l = this.list(); l.push(entry); lsSet(this.key, l); window.dispatchEvent(new Event('effixia:queue')); },
  remove(ref) { lsSet(this.key, this.list().filter((x) => x.client_ref !== ref)); window.dispatchEvent(new Event('effixia:queue')); },
  syncing: false,
  async sync() {
    if (this.syncing || !navigator.onLine) return { synced: 0, failed: 0 };
    this.syncing = true; let synced = 0; let failed = 0;
    try {
      for (const e of this.list()) {
        try { await api.post('/api/orders/sync', e.body); this.remove(e.client_ref); synced++; }
        catch (x) { if (x.offline) break; failed++; e.error = x.message; const l = this.list().map((y) => (y.client_ref === e.client_ref ? e : y)); lsSet(this.key, l); }
      }
    } finally { this.syncing = false; }
    return { synced, failed };
  },
};
window.addEventListener('online', () => setTimeout(() => OfflineQueue.sync().then((r) => { if (r.synced) toast(`☁️ ${r.synced} transaksi offline tersinkron`, 'ok'); }), 800));

/** alur aktivasi notifikasi untuk staf (kasir/pelayan/dapur/owner) */
async function staffPushFlow() {
  try {
    await enablePush({ staff: true });
    await api.post('/api/push/test');
    toast('🔔 Notifikasi aktif — notifikasi uji dikirim', 'ok');
  } catch (e) {
    openModal({
      title: '🔔 Aktifkan notifikasi',
      body: `<p style="margin-top:0">${esc(e.message)}</p>
        <div class="card card-pad small" style="background:var(--line-2);border:0">
        <b>Cara di iPhone (iOS 16.4+):</b><ol style="margin:6px 0 0;padding-left:18px">
        <li>Buka aplikasi lewat <b>https://</b> (sertifikat lokal sudah dipercaya — lihat README)</li>
        <li>Share → <b>Add to Home Screen</b></li><li>Buka dari ikon di Home Screen, lalu ketuk tombol notifikasi lagi</li></ol></div>`,
      foot: '<button class="btn btn-primary" data-close>OK</button>',
    });
  }
}

// ================================================================ PERSETUJUAN MANAJER
/** minta PIN pemilik/manajer. resolve(pin) atau null bila dibatalkan */
function askManagerPin(reason) {
  return new Promise((resolve) => {
    let pin = ''; let done = false;
    const m = openModal({
      title: '🔐 Persetujuan manajer',
      body: `<p class="muted" style="margin-top:0">${esc(reason || 'Aksi ini butuh persetujuan pemilik / manajer.')}</p>
        <div class="pin-dots" style="margin:10px 0 6px">${'<i></i>'.repeat(6)}</div>
        <div class="pin-pad" style="max-width:300px;margin:0 auto">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 'C', 0, '⌫'].map((k) => `<button class="pin-key" data-k="${k}">${k}</button>`).join('')}</div>`,
      foot: '<button class="btn" data-close>Batal</button><button class="btn btn-primary" id="ap-ok">Setujui</button>',
      onClose: () => { if (!done) resolve(null); },
      onMount: (el) => {
        const draw = () => $$('.pin-dots i', el).forEach((d, i) => d.classList.toggle('on', i < pin.length));
        const press = (k) => { if (k === 'C') pin = ''; else if (k === '⌫') pin = pin.slice(0, -1); else if (pin.length < 6) pin += k; draw(); };
        $$('.pin-key', el).forEach((b) => (b.onclick = () => press(b.dataset.k)));
        const ok = () => { if (pin.length < 4) return toast('PIN minimal 4 digit', 'warn'); done = true; m.close(); resolve(pin); };
        $('#ap-ok', el).onclick = ok;
        el.addEventListener('keydown', (e) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('⌫'); else if (e.key === 'Enter') ok(); });
        el.tabIndex = -1; setTimeout(() => el.focus(), 30);
      },
    });
  });
}
/** jalankan fn(extraBody); bila server minta persetujuan, tanya PIN manajer lalu ulangi (maks 3x) */
async function withApproval(fn) {
  let extra = {};
  for (let i = 0; i < 3; i++) {
    try { return await fn(extra); }
    catch (e) {
      if (e.code !== 'approval_required') throw e;
      const pin = await askManagerPin(e.message);
      if (!pin) { const c = new Error('Dibatalkan — butuh persetujuan manajer'); c.cancelled = true; throw c; }
      extra = { approval_pin: pin };
    }
  }
  throw new Error('Persetujuan gagal — PIN salah 3x');
}
const tierOf = (c, s) => { const t = c?.total_spent || 0; return t >= +(s?.tier_gold || 2e6) ? ['🥇 Gold', 'badge-warn'] : t >= +(s?.tier_silver || 5e5) ? ['🥈 Silver', 'badge-info'] : ['Member', '']; };
/** cetak struk: printer jaringan bila ada, kalau tidak lewat dialog print browser */
async function printReceipt(o, settings, opts = {}) {
  if (o.id && !o.offline) {
    try { await api.post('/api/print/receipt/' + o.id); toast('🖨 Struk dikirim ke printer', 'ok'); return; }
    catch (e) { if (e.code !== 'no_printer') toast(e.message + ' — memakai print browser', 'warn'); }
  }
  printHTML(receiptHTML(o, settings, opts));
}

// ================================================================ MODE GELAP (per perangkat)
const THEME_KEY = 'effixia_theme';
function applySavedTheme() {
  const t = lsGet(THEME_KEY, 'light');
  const dark = t === 'dark' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  if (!document.documentElement.dataset.forceDark) document.documentElement.classList.toggle('dark', dark);
  const mc = document.querySelector('meta[name="theme-color"]'); if (mc && dark) mc.setAttribute('content', '#121019');
  return t;
}
if (document.documentElement.classList.contains('dark')) document.documentElement.dataset.forceDark = '1'; // KDS & layar TV selalu gelap
applySavedTheme();
window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applySavedTheme);
function cycleTheme() {
  const order = ['light', 'dark', 'auto'];
  const next = order[(order.indexOf(lsGet(THEME_KEY, 'light')) + 1) % order.length];
  lsSet(THEME_KEY, next); applySavedTheme();
  toast({ light: '☀️ Mode terang', dark: '🌙 Mode gelap', auto: '🌓 Ikuti pengaturan HP' }[next]);
  return next;
}
const themeLabel = () => ({ light: '☀️ Terang', dark: '🌙 Gelap', auto: '🌓 Otomatis' }[lsGet(THEME_KEY, 'light')]);

// ================================================================ LAYAR "SERVER TIDAK DITEMUKAN"
window.addEventListener('effixia:noapi', () => {
  if (document.getElementById('noapi')) return;
  const el = document.createElement('div'); el.id = 'noapi'; el.className = 'noapi';
  el.innerHTML = `<div class="noapi-card"><div style="font-size:42px">🛠️</div><h2>Server belum berjalan</h2>
    <p>Halaman ini terbuka, tetapi <b>server Effixia (API)</b> tidak merespons di alamat <b>${esc(location.host)}</b>.</p>
    <p class="muted small">Penyebab paling umum: aplikasi di-deploy ke platform <b>serverless</b> (Vercel, Netlify, GitHub Pages) yang hanya menyajikan file statis.
    Effixia butuh server Node yang terus menyala + disk untuk database — deploy ke <b>Railway, Render, Fly.io</b>, atau VPS (lihat DEPLOY.md).</p>
    <button class="btn btn-primary btn-block" onclick="location.reload()">Coba lagi</button></div>`;
  document.body.appendChild(el);
});

// ================================================================ VERSI BARU TERSEDIA
(function versionWatch() {
  let bootVer = null;
  const unattended = /^\/(kiosk|display|queue)\//.test(location.pathname); // layar tanpa operator: muat ulang otomatis
  async function check() {
    let h; try { const r = await fetch('/api/health', { cache: 'no-store' }); if (!r.ok) return; h = await r.json(); } catch { return; }
    if (!bootVer) { bootVer = h.version; return; }
    if (h.version === bootVer || document.getElementById('upd-banner')) return;
    const reload = () => { try { swReg?.waiting?.postMessage('skip-waiting'); } catch { } location.reload(); };
    if (unattended) { if (!document.querySelector('.modal-backdrop')) reload(); return; }
    const b = document.createElement('div'); b.id = 'upd-banner'; b.className = 'upd-banner';
    b.innerHTML = `<span>✨ Versi baru Effixia (${esc(h.version)}) tersedia</span><button class="btn btn-sm btn-primary">Muat ulang</button><button class="btn btn-sm btn-ghost btn-icon" aria-label="Tutup">✕</button>`;
    b.querySelector('.btn-primary').onclick = reload; b.querySelector('.btn-ghost').onclick = () => b.remove();
    document.body.appendChild(b);
  }
  check(); setInterval(check, 5 * 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
})();

// ================================================================ AKUN SAYA: ganti PIN & perangkat
function deviceName(ua) {
  ua = ua || '';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Perangkat';
  const br = /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return br ? `${br} · ${os}` : os;
}
async function openAccount() {
  const sess = await api.get('/api/auth/sessions').catch(() => []);
  const m = openModal({
    title: '👤 Akun saya', size: 'wide',
    body: `<div class="row" style="gap:12px;margin-bottom:14px"><div class="avatar" style="width:46px;height:46px;font-size:17px">${esc((Auth.staff?.name || '?').slice(0, 2).toUpperCase())}</div>
        <div><b style="font-size:16px">${esc(Auth.staff?.name || '')}</b><div class="muted small">${esc(Auth.staff?.role_label || Auth.staff?.role || '')}</div></div></div>
      <div class="card card-pad" style="margin-bottom:12px"><b>🔐 Ganti PIN</b>
        <div class="grid-2" style="margin-top:10px"><div class="field"><label>PIN lama</label><input class="input" id="ac-old" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password"></div>
        <div class="field"><label>PIN baru (4–6 digit)</label><input class="input" id="ac-new" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password"></div></div>
        <button class="btn btn-primary btn-sm" id="ac-pin" style="margin-top:10px">Simpan PIN baru</button>
        <div class="muted small" style="margin-top:6px">Setelah ganti PIN, perangkat lain otomatis keluar.</div></div>
      <div class="card card-pad"><div class="row between"><b>📱 Perangkat yang sedang login (${sess.length})</b>${sess.length > 1 ? '<button class="btn btn-sm" id="ac-all">Keluarkan semua lainnya</button>' : ''}</div>
        <div style="margin-top:8px">${sess.map((s) => `<div class="row between" style="padding:9px 0;border-bottom:1px solid var(--line-2)"><div><b>${esc(deviceName(s.ua))}</b>${s.current ? ' <span class="badge badge-ok">perangkat ini</span>' : ''}
          <div class="muted small">aktif ${esc(fmtDateTime(s.last_seen || s.created_at))}${s.ip ? ' · ' + esc(s.ip) : ''}</div></div>${s.current ? '' : `<button class="btn btn-sm btn-ghost" data-rv="${esc(s.id)}" style="color:var(--bad)">Keluarkan</button>`}</div>`).join('')}</div></div>`,
    onMount: (el) => {
      $('#ac-pin', el).onclick = async () => {
        try { await api.post('/api/auth/pin', { old_pin: $('#ac-old', el).value, new_pin: $('#ac-new', el).value }); toast('PIN diganti ✓', 'ok'); m.close(); }
        catch (e) { toast(e.message, 'bad'); }
      };
      const revoke = async (body) => { try { const r = await api.post('/api/auth/sessions/revoke', body); toast(`${r.revoked} perangkat dikeluarkan`, 'ok'); m.close(); openAccount(); } catch (e) { toast(e.message, 'bad'); } };
      if ($('#ac-all', el)) $('#ac-all', el).onclick = () => revoke({ all: true });
      $$('[data-rv]', el).forEach((b) => (b.onclick = () => revoke({ id: b.dataset.rv })));
    },
  });
}
