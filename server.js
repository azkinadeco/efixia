'use strict';
/**
 * Effixia POS — server
 * Node.js >= 22.13 (pakai node:sqlite bawaan, tanpa native build)
 * Menjalankan: npm start  → http://localhost:3000
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { DatabaseSync } = require('node:sqlite');
const https = require('https');
const zlib = require('zlib');
const APP_VERSION = require('./package.json').version;
let QRCode = null;
try { QRCode = require('qrcode'); } catch { /* opsional */ }
let webpush = null;
try { webpush = require('web-push'); } catch { /* opsional */ }

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
try { fs.mkdirSync(UPLOAD_DIR, { recursive: true }); fs.accessSync(DATA_DIR, fs.constants.W_OK); }
catch (e) {
  console.error(`\n  ✖ Folder data tidak bisa ditulis: ${DATA_DIR}\n    Effixia butuh disk permanen untuk database (SQLite).\n    Platform serverless seperti Vercel/Netlify TIDAK didukung — pakai Railway, Render, Fly.io, atau VPS.\n    Lihat DEPLOY.md. Detail: ${e.message}\n`);
  process.exit(1);
}
// ---- deteksi berjalan di balik proxy (Railway / Render / Fly / Nginx)
const BEHIND_PROXY = !!(process.env.TRUST_PROXY || process.env.RAILWAY_ENVIRONMENT || process.env.RENDER || process.env.FLY_APP_NAME || process.env.K_SERVICE);
/** IP asli pengunjung. Di balik proxy pakai X-Forwarded-For, selain itu alamat socket (header tidak dipercaya). */
function clientIp(req) {
  if (BEHIND_PROXY) { const f = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim(); if (f) return f; }
  return req.socket.remoteAddress || '';
}
const reqProto = (req) => (BEHIND_PROXY && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim()) || (req.socket.encrypted ? 'https' : 'http');

// ============================================================ DATABASE
// restore backup yang dijadwalkan dari Back Office (diterapkan sebelum database dibuka)
const DB_FILE = path.join(DATA_DIR, 'effixia.db');
const PENDING = path.join(DATA_DIR, 'restore-pending.db');
if (fs.existsSync(PENDING)) {
  for (const ext of ['-wal', '-shm']) fs.rmSync(DB_FILE + ext, { force: true });
  fs.renameSync(PENDING, DB_FILE);
  console.log('  ✓ Backup berhasil di-restore');
}
const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, icon TEXT DEFAULT '🍽️', sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY, category_id INTEGER, name TEXT NOT NULL, description TEXT DEFAULT '',
  price INTEGER NOT NULL DEFAULT 0, cost INTEGER DEFAULT 0, image TEXT DEFAULT '', emoji TEXT DEFAULT '🍽️',
  sku TEXT DEFAULT '', options TEXT DEFAULT '[]', track_stock INTEGER DEFAULT 0, stock INTEGER DEFAULT 0,
  available INTEGER DEFAULT 1, active INTEGER DEFAULT 1, station TEXT DEFAULT 'kitchen',
  recommended INTEGER DEFAULT 0, sort INTEGER DEFAULT 0, created_at TEXT);
CREATE TABLE IF NOT EXISTS dining_tables (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, area TEXT DEFAULT 'Indoor', seats INTEGER DEFAULT 4,
  token TEXT UNIQUE, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS staff (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, pin_hash TEXT NOT NULL, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, staff_id INTEGER, created_at TEXT, last_seen TEXT);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY, name TEXT, phone TEXT UNIQUE, points INTEGER DEFAULT 0, visits INTEGER DEFAULT 0,
  total_spent INTEGER DEFAULT 0, last_visit TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS vouchers (
  id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, type TEXT DEFAULT 'percent', value INTEGER DEFAULT 0,
  min_spend INTEGER DEFAULT 0, max_discount INTEGER DEFAULT 0, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY, staff_id INTEGER, opened_at TEXT, closed_at TEXT, opening_cash INTEGER DEFAULT 0,
  closing_cash INTEGER, expected_cash INTEGER, note TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, code TEXT UNIQUE, biz_date TEXT, queue_no INTEGER, source TEXT DEFAULT 'pos',
  type TEXT DEFAULT 'dine_in', table_id INTEGER, customer_name TEXT DEFAULT '', customer_phone TEXT DEFAULT '',
  note TEXT DEFAULT '', status TEXT DEFAULT 'open', kitchen_status TEXT DEFAULT 'none',
  payment_status TEXT DEFAULT 'unpaid', subtotal INTEGER DEFAULT 0, discount INTEGER DEFAULT 0,
  discount_type TEXT DEFAULT '', discount_value INTEGER DEFAULT 0, voucher_code TEXT DEFAULT '',
  service INTEGER DEFAULT 0, tax INTEGER DEFAULT 0, total INTEGER DEFAULT 0, paid_amount INTEGER DEFAULT 0,
  change_amount INTEGER DEFAULT 0, payments TEXT DEFAULT '[]', payment_method TEXT DEFAULT '',
  batch INTEGER DEFAULT 0, staff_id INTEGER, cashier_id INTEGER, shift_id INTEGER, cancel_reason TEXT DEFAULT '',
  created_at TEXT, sent_at TEXT, ready_at TEXT, served_at TEXT, paid_at TEXT, closed_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER, name TEXT, unit_price INTEGER, cost INTEGER DEFAULT 0, qty INTEGER, options TEXT DEFAULT '[]',
  note TEXT DEFAULT '', subtotal INTEGER, station TEXT DEFAULT 'kitchen', sent INTEGER DEFAULT 0, batch INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_paid ON orders(paid_at);
CREATE INDEX IF NOT EXISTS idx_orders_biz ON orders(biz_date);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);
CREATE TABLE IF NOT EXISTS push_subs (
  id INTEGER PRIMARY KEY, endpoint TEXT UNIQUE NOT NULL, keys TEXT NOT NULL, kind TEXT NOT NULL,
  role TEXT DEFAULT '', staff_id INTEGER, order_code TEXT DEFAULT '', created_at TEXT);
`);
// migrasi ringan: kolom baru di tabel lama
if (!db.prepare('PRAGMA table_info(orders)').all().some((c) => c.name === 'client_ref')) db.exec('ALTER TABLE orders ADD COLUMN client_ref TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_client_ref ON orders(client_ref) WHERE client_ref IS NOT NULL');
const addCol = (t, c, def) => { if (!db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
addCol('orders', 'promo_discount', 'INTEGER DEFAULT 0'); addCol('orders', 'promo_name', "TEXT DEFAULT ''");
addCol('orders', 'points_redeemed', 'INTEGER DEFAULT 0'); addCol('orders', 'points_discount', 'INTEGER DEFAULT 0'); addCol('orders', 'points_earned', 'INTEGER DEFAULT 0');
addCol('order_items', 'category_id', 'INTEGER');
addCol('order_items', 'disc_pct', 'INTEGER DEFAULT 0'); addCol('order_items', 'orig_price', 'INTEGER'); addCol('order_items', 'custom', 'INTEGER DEFAULT 0');
addCol('orders', 'channel', "TEXT DEFAULT ''"); addCol('customers', 'balance', 'INTEGER DEFAULT 0'); addCol('sessions', 'last_seen', 'TEXT'); addCol('sessions', 'ua', "TEXT DEFAULT ''"); addCol('sessions', 'ip', "TEXT DEFAULT ''");
addCol('orders', 'delivery_address', "TEXT DEFAULT ''"); addCol('orders', 'delivery_fee', 'INTEGER DEFAULT 0'); addCol('orders', 'delivery_status', "TEXT DEFAULT ''");
addCol('orders', 'pickup_at', "TEXT DEFAULT ''"); addCol('orders', 'tip', 'INTEGER DEFAULT 0'); addCol('customers', 'token', 'TEXT');
db.exec(`CREATE TABLE IF NOT EXISTS suppliers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT DEFAULT '', note TEXT DEFAULT '', active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS purchase_orders (id INTEGER PRIMARY KEY, code TEXT, supplier_id INTEGER, status TEXT DEFAULT 'draft', items TEXT DEFAULT '[]', note TEXT DEFAULT '',
  total INTEGER DEFAULT 0, staff_id INTEGER, created_at TEXT, sent_at TEXT, received_at TEXT);`);
addCol('products', 'name_en', "TEXT DEFAULT ''"); addCol('products', 'description_en', "TEXT DEFAULT ''");
addCol('categories', 'name_en', "TEXT DEFAULT ''"); addCol('categories', 'days', "TEXT DEFAULT '[]'");
addCol('categories', 'start_time', "TEXT DEFAULT ''"); addCol('categories', 'end_time', "TEXT DEFAULT ''");
db.exec(`
CREATE TABLE IF NOT EXISTS balance_moves (id INTEGER PRIMARY KEY, customer_id INTEGER, type TEXT, amount INTEGER, method TEXT DEFAULT '',
  order_id INTEGER, note TEXT DEFAULT '', staff_id INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS attendance (id INTEGER PRIMARY KEY, staff_id INTEGER, clock_in TEXT, clock_out TEXT, note TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS reviews (id INTEGER PRIMARY KEY, order_id INTEGER UNIQUE, rating INTEGER, comment TEXT DEFAULT '', tags TEXT DEFAULT '[]',
  customer_name TEXT DEFAULT '', created_at TEXT);
`);
db.exec(`
CREATE TABLE IF NOT EXISTS ingredients (id INTEGER PRIMARY KEY, name TEXT NOT NULL, unit TEXT DEFAULT 'gr', stock REAL DEFAULT 0,
  min_stock REAL DEFAULT 0, cost_per_unit REAL DEFAULT 0, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS recipes (product_id INTEGER NOT NULL, ingredient_id INTEGER NOT NULL, qty REAL NOT NULL, PRIMARY KEY (product_id, ingredient_id));
CREATE TABLE IF NOT EXISTS stock_moves (id INTEGER PRIMARY KEY, ingredient_id INTEGER, type TEXT, qty REAL, cost REAL DEFAULT 0, note TEXT DEFAULT '',
  ref TEXT DEFAULT '', staff_id INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_moves_ing ON stock_moves(ingredient_id, id);
CREATE TABLE IF NOT EXISTS promos (id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT DEFAULT 'percent', value INTEGER DEFAULT 0,
  min_spend INTEGER DEFAULT 0, max_discount INTEGER DEFAULT 0, buy_qty INTEGER DEFAULT 1, free_qty INTEGER DEFAULT 1, days TEXT DEFAULT '[]',
  start_time TEXT DEFAULT '', end_time TEXT DEFAULT '', start_date TEXT DEFAULT '', end_date TEXT DEFAULT '', product_ids TEXT DEFAULT '[]',
  category_ids TEXT DEFAULT '[]', active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS waitlist (id INTEGER PRIMARY KEY, biz_date TEXT, number INTEGER, name TEXT, phone TEXT DEFAULT '', party_size INTEGER DEFAULT 2,
  status TEXT DEFAULT 'waiting', note TEXT DEFAULT '', token TEXT UNIQUE, source TEXT DEFAULT 'staff', table_id INTEGER, created_at TEXT, called_at TEXT, seated_at TEXT);
CREATE TABLE IF NOT EXISTS reservations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT DEFAULT '', party_size INTEGER DEFAULT 2, date TEXT, time TEXT,
  table_id INTEGER, status TEXT DEFAULT 'booked', note TEXT DEFAULT '', token TEXT UNIQUE, source TEXT DEFAULT 'staff', created_at TEXT);
CREATE TABLE IF NOT EXISTS cash_moves (id INTEGER PRIMARY KEY, shift_id INTEGER, type TEXT, amount INTEGER, category TEXT DEFAULT '', note TEXT DEFAULT '',
  staff_id INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY, action TEXT, staff_id INTEGER, approver_id INTEGER, order_id INTEGER, amount INTEGER DEFAULT 0,
  detail TEXT DEFAULT '', created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_log(created_at);
`);

const q = (sql) => db.prepare(sql);
const one = (sql, ...p) => q(sql).get(...p);
const all = (sql, ...p) => q(sql).all(...p);
const run = (sql, ...p) => q(sql).run(...p);
function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

// ============================================================ UTIL
const z = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
const nowStr = (d = new Date()) => `${localDate(d)} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
const int = (v, d = 0) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const randToken = (n = 24) => crypto.randomBytes(n).toString('hex');
function randCode(len = 6) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = crypto.randomBytes(len);
  let s = ''; for (let i = 0; i < len; i++) s += abc[b[i] % abc.length];
  return s;
}
class HttpError extends Error { constructor(status, msg, code) { super(msg); this.status = status; this.code = code; } }
const err = (status, msg, code) => new HttpError(status, msg, code);

function lanIPs() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  }
  return out;
}

// ============================================================ SETTINGS
const DEFAULT_SETTINGS = {
  setup_done: '0', store_name: 'Effixia Coffee & Kitchen', business_type: 'cafe', logo_emoji: '☕',
  address: '', phone: '', tax_percent: '10', service_percent: '0', tax_label: 'PB1',
  receipt_footer: 'Terima kasih atas kunjungan Anda!', queue_prefix: 'A', tables_enabled: '1',
  self_order_enabled: '1', self_order_mode: 'confirm', public_url: '', points_per_amount: '10000',
  paper_width: '58', rounding: '0', theme_color: '#5b4cf0', points_value: '100', tier_silver: '500000', tier_gold: '2000000',
  approval_required: '1', approval_discount_pct: '20', inventory_autosoldout: '1', qris_image: '', printers: '[]',
  waitlist_enabled: '1', reservation_enabled: '1', backup_keep: '14',
  delivery_enabled: '0', delivery_fee: '10000', delivery_free_min: '0', delivery_area: '', preorder_enabled: '1', tip_enabled: '0',
  wifi_name: '', wifi_pass: '',
  channel_markup: '{"gofood":20,"grabfood":20,"shopeefood":20}', kiosk_key: '', daily_report_time: '22:00', lang_en: '1', review_enabled: '1',
};
const PUBLIC_SETTING_KEYS = ['store_name', 'business_type', 'logo_emoji', 'address', 'phone', 'tax_percent',
  'service_percent', 'tax_label', 'queue_prefix', 'tables_enabled', 'self_order_enabled', 'self_order_mode', 'theme_color',
  'receipt_footer', 'paper_width', 'rounding', 'points_value', 'tier_silver', 'tier_gold', 'qris_image', 'waitlist_enabled', 'reservation_enabled', 'approval_discount_pct', 'lang_en', 'review_enabled', 'channel_markup', 'delivery_enabled', 'delivery_fee', 'delivery_free_min', 'delivery_area', 'preorder_enabled', 'tip_enabled', 'wifi_name', 'wifi_pass'];
function S() {
  const s = { ...DEFAULT_SETTINGS };
  for (const r of all('SELECT key, value FROM settings')) s[r.key] = r.value;
  return s;
}
function setSettings(obj) {
  const st = q('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries(obj)) st.run(k, String(v));
}
if (!one("SELECT value FROM settings WHERE key='secret'")) setSettings({ secret: randToken(32) });
const SECRET = one("SELECT value FROM settings WHERE key='secret'").value;
const hashPin = (pin) => crypto.createHmac('sha256', SECRET).update(String(pin)).digest('hex');
function publicSettings() {
  const s = S(); const o = {};
  for (const k of PUBLIC_SETTING_KEYS) o[k] = s[k];
  return o;
}
function baseUrl(req) {
  const s = S();
  if (s.public_url) return s.public_url.replace(/\/+$/, '');
  // PUBLIC_URL: alamat yang dibuka pelanggan (mis. domain Vercel yang meneruskan ke Railway)
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, '');
  const host = (BEHIND_PROXY && String(req.headers['x-forwarded-host'] || '').split(',')[0].trim()) || req.headers.host || `localhost:${PORT}`;
  if (!BEHIND_PROXY && /^(localhost|127\.)/.test(host)) { const ip = lanIPs()[0]; if (ip) return `http://${ip}:${PORT}`; }
  return `${reqProto(req)}://${host}`;
}

// ============================================================ REALTIME (SSE)
const sseClients = new Set();
function broadcast(evt) {
  const data = `data: ${JSON.stringify(evt)}\n\n`;
  for (const res of sseClients) { try { res.write(data); } catch { sseClients.delete(res); } }
}
setInterval(() => { for (const res of sseClients) { try { res.write(': ping\n\n'); } catch { sseClients.delete(res); } } }, 25000);

// ============================================================ PUSH NOTIFICATION (Web Push / VAPID)
let VAPID_PUBLIC = '';
if (webpush) {
  let pub = one("SELECT value FROM settings WHERE key='vapid_public'")?.value;
  let priv = one("SELECT value FROM settings WHERE key='vapid_private'")?.value;
  if (!pub || !priv) { const k = webpush.generateVAPIDKeys(); pub = k.publicKey; priv = k.privateKey; setSettings({ vapid_public: pub, vapid_private: priv }); }
  webpush.setVapidDetails('mailto:admin@effixia.local', pub, priv);
  VAPID_PUBLIC = pub;
}
function sendPush(subs, payload) {
  if (!webpush || !subs.length) return;
  const body = JSON.stringify(payload);
  for (const s of subs) {
    webpush.sendNotification({ endpoint: s.endpoint, keys: JSON.parse(s.keys) }, body, { TTL: 3600, urgency: 'high' })
      .catch((e) => { if (e.statusCode === 404 || e.statusCode === 410) run('DELETE FROM push_subs WHERE id = ?', s.id); });
  }
}
const pushToRoles = (roles, payload) => sendPush(all(`SELECT * FROM push_subs WHERE kind = 'staff' AND role IN (${roles.map(() => '?').join(',')})`, ...roles), payload);
const pushToOrder = (code, payload) => sendPush(all("SELECT * FROM push_subs WHERE kind = 'customer' AND order_code = ?", code), payload);

// ============================================================ PANGGILAN PELAYAN (disimpan di memori)
const waiterCalls = [];
let waiterSeq = 0;

// ============================================================ ORDER ENGINE
const Pricing = require('./public/assets/pricing.js');
const hooks = { onKitchenTicket: () => { }, onPaid: () => { } };
function parseJSON(s, d) { try { return JSON.parse(s); } catch { return d; } }

const CHANNELS = ['gofood', 'grabfood', 'shopeefood'];
function priceItems(items, { channel = '' } = {}) {
  if (!Array.isArray(items)) throw err(400, 'Format item tidak valid');
  if (items.length > 100) throw err(400, 'Terlalu banyak item');
  const markup = channel ? Math.max(0, Number(parseJSON(S().channel_markup, {})[channel] || 0)) : 0;
  const out = [];
  for (const it of items) {
    const disc = Math.max(0, Math.min(100, int(it.disc_pct)));
    if (it.custom) {
      // item custom / harga bebas (mis. menu musiman, biaya tambahan)
      const name = str(it.name, 60); if (!name) throw err(400, 'Nama item custom wajib diisi');
      const base = Math.max(0, Math.min(100000000, int(it.price)));
      const qty = Math.max(1, Math.min(999, int(it.qty, 1)));
      const unit = Math.round((base * (100 - disc)) / 100);
      out.push({ id: it.id ? int(it.id) : null, product_id: null, name, unit_price: unit, orig_price: base, disc_pct: disc, custom: 1, cost: 0, qty, options: [],
        note: str(it.note, 200), subtotal: unit * qty, station: ['kitchen', 'bar', 'none'].includes(it.station) ? it.station : 'kitchen', category_id: null });
      continue;
    }
    const p = one('SELECT * FROM products WHERE id = ? AND active = 1', int(it.product_id));
    if (!p) throw err(400, 'Ada produk yang sudah tidak tersedia');
    const qty = Math.max(1, Math.min(999, int(it.qty, 1)));
    const groups = parseJSON(p.options, []);
    const picks = Array.isArray(it.options) ? it.options : [];
    let extra = 0; const chosen = [];
    for (const g of groups) {
      const valid = picks.filter((o) => o.group === g.name)
        .map((o) => (g.choices || []).find((c) => c.name === o.choice)).filter(Boolean);
      if (g.required && !valid.length) throw err(400, `Pilih "${g.name}" untuk ${p.name}`);
      for (const c of (g.multi ? valid : valid.slice(0, 1))) {
        extra += int(c.price); chosen.push({ group: g.name, choice: c.name, price: int(c.price) });
      }
    }
    let base = p.price + extra;
    if (markup) base = Math.round((base * (1 + markup / 100)) / 100) * 100; // harga ojol dibulatkan ke Rp100
    const unit = Math.round((base * (100 - disc)) / 100);
    out.push({ id: it.id ? int(it.id) : null, product_id: p.id, name: p.name, unit_price: unit, orig_price: base, disc_pct: disc, custom: 0, cost: p.cost || 0,
      qty, options: chosen, note: str(it.note, 200), subtotal: unit * qty, station: p.station || 'kitchen', category_id: p.category_id });
  }
  return out;
}

const activePromos = () => all('SELECT * FROM promos WHERE active = 1');
function computeTotals(items, input, s = S()) {
  let voucher = null;
  if (input.voucher_code) {
    voucher = one('SELECT * FROM vouchers WHERE code = ? AND active = 1', str(input.voucher_code, 40).toUpperCase());
    if (!voucher) throw err(400, 'Kode voucher tidak valid');
  }
  const dt = ['percent', 'amount'].includes(input.discount_type) ? input.discount_type : '';
  const dv = Math.max(0, int(input.discount_value));
  let pts = Math.max(0, int(input.points_redeem));
  if (pts) {
    const phone = str(input.customer_phone, 20).replace(/\D/g, '');
    const c = phone ? one('SELECT points FROM customers WHERE phone = ?', phone) : null;
    if (!c) throw err(400, 'Tukar poin butuh no. HP pelanggan yang terdaftar');
    if (c.points < pts) throw err(400, `Poin tidak cukup (tersisa ${c.points})`);
  }
  const t = Pricing.totals({ items: items.map((i) => ({ product_id: i.product_id, category_id: i.category_id, unit_price: i.unit_price, qty: i.qty })),
    promos: activePromos(), settings: s, manual: voucher ? {} : { type: dt, value: dv }, voucher, points: pts,
    delivery: input.type === 'delivery' && !input.channel && s.delivery_enabled === '1' ? { fee: int(s.delivery_fee), free_min: int(s.delivery_free_min) } : null });
  if (t.voucher_error) throw err(400, t.voucher_error);
  return { ...t, voucher_code: voucher?.code || '', discount_type: voucher ? 'voucher' : dt, discount_value: voucher ? 0 : dv };
}

/** stok produk jadi + bahan baku sesuai resep. delta negatif = terpakai */
function adjustStock(productId, delta, ref = '') {
  run('UPDATE products SET stock = stock + ? WHERE id = ? AND track_stock = 1', delta, productId);
  if (delta < 0) {
    const p = one('SELECT id, name, stock, track_stock FROM products WHERE id = ?', productId);
    if (p?.track_stock && p.stock <= 5 && p.stock - delta > 5) setImmediate(() => hooks.onLowStock?.({ kind: 'product', name: p.name, stock: p.stock, unit: 'pcs' }));
  }
  for (const r of all('SELECT * FROM recipes WHERE product_id = ?', productId)) {
    const q2 = r.qty * delta;
    run('UPDATE ingredients SET stock = stock + ? WHERE id = ?', q2, r.ingredient_id);
    if (q2 < 0) {
      const ing = one('SELECT * FROM ingredients WHERE id = ?', r.ingredient_id);
      if (ing && ing.min_stock > 0 && ing.stock <= ing.min_stock && ing.stock - q2 > ing.min_stock) setImmediate(() => hooks.onLowStock?.({ kind: 'ingredient', id: ing.id, name: ing.name, stock: ing.stock, unit: ing.unit, min: ing.min_stock }));
    }
    run('INSERT INTO stock_moves (ingredient_id, type, qty, ref, created_at) VALUES (?,?,?,?,?)', r.ingredient_id, delta < 0 ? 'sale' : 'return', q2, ref, nowStr());
  }
}
const isMgrRole = (st) => ['owner', 'admin'].includes(st?.role);
/** persetujuan manajer: kembalikan approver atau lempar 403 approval_required */
function requireApproval(ctx, label) {
  if (!ctx?.staff || (S().approval_required !== '1' && !ctx.force) || isMgrRole(ctx.staff)) return ctx?.staff || null;
  if (ctx.approver) return ctx.approver;
  const pin = str(ctx.approval_pin, 6);
  if (pin) {
    const a = one("SELECT * FROM staff WHERE pin_hash = ? AND active = 1 AND role IN ('owner','admin')", hashPin(pin));
    if (a) { ctx.approver = a; return a; }
    throw err(403, 'PIN manajer salah', 'approval_required');
  }
  throw err(403, `Butuh persetujuan manajer: ${label}`, 'approval_required');
}
function audit(action, { staff, approver, order_id, amount = 0, detail = '' } = {}) {
  run('INSERT INTO audit_log (action, staff_id, approver_id, order_id, amount, detail, created_at) VALUES (?,?,?,?,?,?,?)',
    action, staff?.id || null, approver && approver.id !== staff?.id ? approver.id : null, order_id || null, Math.round(amount || 0), str(detail, 300), nowStr());
}

function upsertOrder(orderId, input, ctx) {
  const channel = CHANNELS.includes(input.channel) ? input.channel : '';
  const priced = priceItems(input.items || [], { channel });
  if (!priced.length) throw err(400, 'Keranjang masih kosong');
  // diskon per item: butuh persetujuan bila melebihi batas & berubah
  const prevItems = orderId ? new Map(all('SELECT id, disc_pct FROM order_items WHERE order_id = ?', orderId).map((r) => [r.id, r.disc_pct])) : new Map();
  const changedDisc = priced.filter((it) => it.disc_pct > 0 && (!it.id || prevItems.get(it.id) !== it.disc_pct));
  if (changedDisc.length) {
    const lim = int(S().approval_discount_pct, 20);
    const ap = changedDisc.some((it) => it.disc_pct > lim) ? requireApproval(ctx, `diskon item ${Math.max(...changedDisc.map((x) => x.disc_pct))}%`) : ctx.staff;
    ctx._auditItemDisc = { staff: ctx.staff, approver: ap, amount: changedDisc.reduce((a, x) => a + (x.orig_price - x.unit_price) * x.qty, 0),
      detail: changedDisc.map((x) => `${x.name} -${x.disc_pct}%`).join(', ') };
  }
  const newCustom = priced.filter((it) => it.custom && !it.id);
  const t = computeTotals(priced, input);
  const type = ['dine_in', 'take_away', 'delivery'].includes(input.type) ? input.type : 'dine_in';
  const tableId = input.table_id ? int(input.table_id) : null;
  if (tableId && !one('SELECT id FROM dining_tables WHERE id = ?', tableId)) throw err(400, 'Meja tidak ditemukan');
  const ts = nowStr();
  const prev = orderId ? one('SELECT discount_type, discount_value FROM orders WHERE id = ?', orderId) : null;
  const discChanged = t.discount > 0 && t.discount_type !== 'voucher' && (!prev || prev.discount_type !== t.discount_type || prev.discount_value !== t.discount_value);
  if (discChanged && t.discount > (t.subtotal - t.promo_discount) * int(S().approval_discount_pct, 20) / 100) {
    const ap = requireApproval(ctx, `diskon ${t.discount_type === 'percent' ? t.discount_value + '%' : 'Rp' + t.discount.toLocaleString('id-ID')}`);
    ctx._auditDiscount = { staff: ctx.staff, approver: ap, amount: t.discount, detail: `Diskon manual ${t.discount_type === 'percent' ? t.discount_value + '%' : ''}` };
  } else if (discChanged && ctx.staff) ctx._auditDiscount = { staff: ctx.staff, amount: t.discount, detail: 'Diskon manual' };
  return tx(() => {
    if (!orderId) {
      const r = run(`INSERT INTO orders (code, biz_date, source, type, table_id, customer_name, customer_phone, note,
        status, subtotal, discount, discount_type, discount_value, voucher_code, service, tax, total, staff_id, created_at, updated_at, client_ref, channel)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        randCode(), localDate(), ctx.source || 'pos', type, tableId, str(input.customer_name, 60), str(input.customer_phone, 20),
        str(input.note, 300), ctx.status || 'open', t.subtotal, t.discount, t.discount_type, t.discount_value, t.voucher_code,
        t.service, t.tax, t.total, ctx.staff?.id || null, ts, ts, ctx.client_ref || null, channel);
      orderId = Number(r.lastInsertRowid);
    } else {
      const o = one('SELECT * FROM orders WHERE id = ?', orderId);
      if (!o) throw err(404, 'Pesanan tidak ditemukan');
      if (o.payment_status !== 'unpaid' || o.status === 'cancelled' || o.status === 'completed') throw err(400, 'Pesanan sudah ditutup, tidak bisa diubah');
      run(`UPDATE orders SET type=?, table_id=?, customer_name=?, customer_phone=?, note=?, subtotal=?, discount=?,
        discount_type=?, discount_value=?, voucher_code=?, service=?, tax=?, total=?, updated_at=?, channel=? WHERE id=?`,
        type, tableId, str(input.customer_name, 60), str(input.customer_phone, 20), str(input.note, 300), t.subtotal,
        t.discount, t.discount_type, t.discount_value, t.voucher_code, t.service, t.tax, t.total, ts, channel, orderId);
      const existing = all('SELECT * FROM order_items WHERE order_id = ?', orderId);
      const keep = new Set(priced.filter((p) => p.id).map((p) => p.id));
      const voided = existing.filter((ex) => !keep.has(ex.id) && ex.sent);
      if (voided.length) {
        const ap = requireApproval(ctx, 'void item yang sudah dikirim ke dapur');
        audit('void_item', { staff: ctx.staff, approver: ap, order_id: orderId, amount: voided.reduce((a, v) => a + v.subtotal, 0), detail: voided.map((v) => `${v.qty}× ${v.name}`).join(', ') });
      }
      for (const ex of existing) {
        if (!keep.has(ex.id)) {
          if (ex.sent) adjustStock(ex.product_id, ex.qty, 'void:' + orderId); // kembalikan stok item yang di-void
          run('DELETE FROM order_items WHERE id = ?', ex.id);
        }
      }
    }
    const existingMap = new Map(all('SELECT * FROM order_items WHERE order_id = ?', orderId).map((r) => [r.id, r]));
    for (const it of priced) {
      const ex = it.id && existingMap.get(it.id);
      if (ex) {
        // item yang sudah dikirim ke dapur: qty & opsi dikunci, hanya catatan boleh berubah
        if (ex.sent) {
          run('UPDATE order_items SET note = ? WHERE id = ?', it.note, ex.id);
          // diskon item boleh diubah walau sudah ke dapur (qty & opsi tetap terkunci)
          if ((ex.disc_pct || 0) !== it.disc_pct) {
            const base = ex.orig_price ?? ex.unit_price; const unit = Math.round((base * (100 - it.disc_pct)) / 100);
            run('UPDATE order_items SET disc_pct = ?, orig_price = ?, unit_price = ?, subtotal = ? WHERE id = ?', it.disc_pct, base, unit, unit * ex.qty, ex.id);
          }
        } else run('UPDATE order_items SET qty=?, unit_price=?, options=?, note=?, subtotal=?, disc_pct=?, orig_price=? WHERE id=?',
          it.qty, it.unit_price, JSON.stringify(it.options), it.note, it.subtotal, it.disc_pct, it.orig_price, ex.id);
      } else {
        run(`INSERT INTO order_items (order_id, product_id, name, unit_price, cost, qty, options, note, subtotal, station, category_id, disc_pct, orig_price, custom)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, orderId, it.product_id, it.name, it.unit_price, it.cost, it.qty,
          JSON.stringify(it.options), it.note, it.subtotal, it.station, it.category_id ?? null, it.disc_pct, it.orig_price, it.custom);
      }
    }
    recalcWithInput(orderId, input);
    if (ctx._auditDiscount) audit('discount', { ...ctx._auditDiscount, order_id: orderId });
    if ('delivery_address' in input || 'pickup_at' in input) {
      const pk = /^\d{2}:\d{2}$/.test(input.pickup_at || '') ? input.pickup_at : '';
      run('UPDATE orders SET delivery_address = ?, pickup_at = ? WHERE id = ?', type === 'delivery' ? str(input.delivery_address, 300) : '', pk, orderId);
    }
    if (ctx._auditItemDisc) audit('item_discount', { ...ctx._auditItemDisc, order_id: orderId });
    for (const c of newCustom) audit('custom_item', { staff: ctx.staff, order_id: orderId, amount: c.subtotal, detail: `${c.qty}× ${c.name} @Rp${c.orig_price.toLocaleString('id-ID')}` });
    return orderId;
  });
}
function recalcWithInput(orderId, input) {
  const items = all('SELECT product_id, category_id, unit_price, qty FROM order_items WHERE order_id = ?', orderId);
  const ord = one('SELECT type, channel FROM orders WHERE id = ?', orderId);
  const t = computeTotals(items, { type: ord?.type, channel: ord?.channel, ...input });
  run(`UPDATE orders SET subtotal=?, discount=?, discount_type=?, discount_value=?, voucher_code=?, promo_discount=?, promo_name=?,
    points_redeemed=?, points_discount=?, service=?, tax=?, total=?, delivery_fee=? WHERE id=?`,
    t.subtotal, t.discount, t.discount_type, t.discount_value, t.voucher_code, t.promo_discount, t.promo_name,
    t.points_redeemed, t.points_discount, t.service, t.tax, t.total, t.delivery_fee || 0, orderId);
}

function nextQueueNo() {
  return one('SELECT COALESCE(MAX(queue_no),0) + 1 AS n FROM orders WHERE biz_date = ?', localDate()).n;
}

function sendOrder(orderId) {
  const o = one('SELECT * FROM orders WHERE id = ?', orderId);
  if (!o) throw err(404, 'Pesanan tidak ditemukan');
  if (o.status === 'cancelled') throw err(400, 'Pesanan sudah dibatalkan');
  const unsent = all('SELECT * FROM order_items WHERE order_id = ? AND sent = 0', orderId);
  const ts = nowStr();
  const queueNo = o.queue_no || nextQueueNo();
  if (unsent.length) {
    const batch = o.batch + 1;
    run('UPDATE order_items SET sent = 1, batch = ? WHERE order_id = ? AND sent = 0', batch, orderId);
    for (const it of unsent) adjustStock(it.product_id, -it.qty, 'order:' + orderId);
    // produk dengan station 'none' (mis. retail / barang jadi) tidak masuk layar dapur
    const needsKitchen = unsent.some((i) => i.station !== 'none');
    const ks = needsKitchen ? 'queued' : o.kitchen_status;
    run(`UPDATE orders SET status='active', kitchen_status='${ks}', batch=?, queue_no=?, biz_date=?, sent_at=COALESCE(sent_at, ?), ready_at=NULL, served_at=NULL, updated_at=? WHERE id=?`,
      batch, queueNo, o.queue_no ? o.biz_date : localDate(), ts, ts, orderId);
    if (needsKitchen) {
      const label = `${S().queue_prefix || ''}${String(queueNo).padStart(3, '0')}`;
      const tName = o.table_id ? one('SELECT name FROM dining_tables WHERE id = ?', o.table_id)?.name : null;
      setImmediate(() => hooks.onKitchenTicket(orderId, unsent.map((i) => i.id), batch));
      setImmediate(() => pushToRoles(['kitchen'], { title: `🔔 ${batch > 1 ? 'Tambahan' : 'Pesanan baru'} ${label}`,
        body: `${unsent.map((i) => `${i.qty}× ${i.name}`).join(', ')}${tName ? ' · ' + tName : ''}`, url: '/kitchen/', tag: 'k-' + orderId }));
    }
  } else if (o.status === 'open' || o.status === 'pending') {
    run(`UPDATE orders SET status='active', queue_no=?, updated_at=? WHERE id=?`, queueNo, ts, orderId);
  }
}

function maybeComplete(orderId) {
  const o = one('SELECT * FROM orders WHERE id = ?', orderId);
  if (o.payment_status === 'paid' && (o.kitchen_status === 'served' || o.kitchen_status === 'none') && o.status === 'active') {
    run(`UPDATE orders SET status='completed', closed_at=? WHERE id=?`, nowStr(), orderId);
  }
}

function currentShift() { return one('SELECT * FROM shifts WHERE closed_at IS NULL ORDER BY id DESC LIMIT 1'); }

function payOrder(orderId, payments, staff, tipIn = 0) {
  return tx(() => {
    const o0 = one('SELECT * FROM orders WHERE id = ?', orderId);
    if (!o0) throw err(404, 'Pesanan tidak ditemukan');
    if (o0.payment_status !== 'unpaid') throw err(400, 'Pesanan sudah dibayar');
    if (o0.status === 'cancelled') throw err(400, 'Pesanan sudah dibatalkan');
    sendOrder(orderId);
    const o = one('SELECT * FROM orders WHERE id = ?', orderId);
    if (!Array.isArray(payments) || !payments.length) throw err(400, 'Metode pembayaran belum dipilih');
    const list = payments.slice(0, 5).map((p) => ({ method: str(p.method, 30) || 'Tunai', amount: Math.max(0, int(p.amount)), ref: str(p.ref, 60) }));
    const paid = list.reduce((a, b) => a + b.amount, 0);
    const tip = S().tip_enabled === '1' ? Math.max(0, Math.min(o.total, int(tipIn))) : 0;
    if (paid < o.total + tip) throw err(400, `Pembayaran kurang Rp${(o.total + tip - paid).toLocaleString('id-ID')}`);
    const nonCash = list.filter((p) => p.method !== 'Tunai').reduce((a, b) => a + b.amount, 0);
    if (nonCash > o.total + tip) throw err(400, 'Pembayaran non-tunai melebihi total tagihan');
    const change = paid - o.total - tip;
    const saldo = list.filter((p) => p.method === 'Saldo').reduce((a, b) => a + b.amount, 0);
    if (saldo) {
      const ph = (o.customer_phone || '').replace(/\D/g, '');
      const cu = ph ? one('SELECT * FROM customers WHERE phone = ?', ph) : null;
      if (!cu) throw err(400, 'Bayar pakai saldo butuh pelanggan terdaftar (isi no. HP)');
      if (cu.balance < saldo) throw err(400, `Saldo tidak cukup (sisa Rp${cu.balance.toLocaleString('id-ID')})`);
      run('UPDATE customers SET balance = balance - ? WHERE id = ?', saldo, cu.id);
      run('INSERT INTO balance_moves (customer_id, type, amount, method, order_id, staff_id, created_at) VALUES (?,?,?,?,?,?,?)', cu.id, 'pay', -saldo, 'Saldo', orderId, staff?.id || null, nowStr());
    }
    const shift = currentShift();
    const ts = nowStr();
    if (tip) run('UPDATE orders SET tip = ? WHERE id = ?', tip, orderId);
    run(`UPDATE orders SET payment_status='paid', paid_amount=?, change_amount=?, payments=?, payment_method=?, paid_at=?,
      cashier_id=?, shift_id=?, updated_at=? WHERE id=?`, paid, change, JSON.stringify(list),
      [...new Set(list.map((p) => p.method))].join(' + '), ts, staff?.id || null, shift?.id || null, ts, orderId);
    // loyalti pelanggan
    const phone = (o.customer_phone || '').replace(/\D/g, '');
    if (phone.length >= 8) {
      const pts = Math.floor(o.total / Math.max(1, int(S().points_per_amount, 10000)));
      const c = one('SELECT * FROM customers WHERE phone = ?', phone);
      if (o.points_redeemed && (!c || c.points < o.points_redeemed)) throw err(400, 'Poin pelanggan tidak cukup untuk ditukar');
      if (c) run('UPDATE customers SET name=COALESCE(NULLIF(?,\'\'),name), points=points+?, visits=visits+1, total_spent=total_spent+?, last_visit=? WHERE id=?', o.customer_name, pts - (o.points_redeemed || 0), o.total, ts, c.id);
      else run('INSERT INTO customers (name, phone, points, visits, total_spent, last_visit, created_at) VALUES (?,?,?,?,?,?,?)', o.customer_name || 'Pelanggan', phone, pts, 1, o.total, ts, ts);
      run('UPDATE orders SET points_earned = ? WHERE id = ?', pts, orderId);
      if (o.points_redeemed) audit('points_redeem', { staff, order_id: orderId, amount: o.points_discount, detail: `${o.points_redeemed} poin · ${phone}` });
    }
    maybeComplete(orderId);
    return orderId;
  });
}

function cancelOrder(orderId, reason) {
  return tx(() => {
    const o = one('SELECT * FROM orders WHERE id = ?', orderId);
    if (!o) throw err(404, 'Pesanan tidak ditemukan');
    if (o.payment_status === 'paid') throw err(400, 'Pesanan sudah dibayar — gunakan refund');
    if (o.status === 'cancelled') return;
    for (const it of all('SELECT * FROM order_items WHERE order_id = ? AND sent = 1', orderId)) adjustStock(it.product_id, it.qty, 'cancel:' + orderId);
    run(`UPDATE orders SET status='cancelled', kitchen_status=CASE WHEN kitchen_status='none' THEN 'none' ELSE 'served' END, cancel_reason=?, closed_at=?, updated_at=? WHERE id=?`,
      str(reason, 200), nowStr(), nowStr(), orderId);
  });
}

function refundOrder(orderId, reason) {
  return tx(() => {
    const o = one('SELECT * FROM orders WHERE id = ?', orderId);
    if (!o || o.payment_status !== 'paid') throw err(400, 'Hanya pesanan lunas yang bisa direfund');
    for (const it of all('SELECT * FROM order_items WHERE order_id = ? AND sent = 1', orderId)) adjustStock(it.product_id, it.qty, 'refund:' + orderId);
    // kembalikan poin: yang didapat ditarik, yang ditukar dikembalikan
    const ph = (o.customer_phone || '').replace(/\D/g, '');
    if (ph) run('UPDATE customers SET points = MAX(0, points - ? + ?), total_spent = MAX(0, total_spent - ?) WHERE phone = ?', o.points_earned || 0, o.points_redeemed || 0, o.total, ph);
    const saldo = parseJSON(o.payments, []).filter((p) => p.method === 'Saldo').reduce((a, b) => a + b.amount, 0);
    const cu = saldo && ph ? one('SELECT id FROM customers WHERE phone = ?', ph) : null;
    if (cu) {
      run('UPDATE customers SET balance = balance + ? WHERE id = ?', saldo, cu.id);
      run('INSERT INTO balance_moves (customer_id, type, amount, method, order_id, note, created_at) VALUES (?,?,?,?,?,?,?)', cu.id, 'refund', saldo, 'Saldo', orderId, 'Refund pesanan', nowStr());
    }
    run(`UPDATE orders SET payment_status='refunded', status='cancelled', cancel_reason=?, closed_at=?, updated_at=? WHERE id=?`,
      'REFUND: ' + str(reason, 200), nowStr(), nowStr(), orderId);
  });
}

function hydrate(orders) {
  if (!orders.length) return [];
  const ids = orders.map((o) => o.id);
  const items = all(`SELECT * FROM order_items WHERE order_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, ...ids);
  const tables = new Map(all('SELECT id, name, area FROM dining_tables').map((t) => [t.id, t]));
  const staffMap = new Map(all('SELECT id, name FROM staff').map((s) => [s.id, s.name]));
  const pfx = S().queue_prefix || '';
  return orders.map((o) => ({
    ...o,
    queue_label: o.queue_no ? `${pfx}${String(o.queue_no).padStart(3, '0')}` : null,
    table_name: o.table_id ? tables.get(o.table_id)?.name || null : null,
    staff_name: staffMap.get(o.staff_id) || null,
    cashier_name: staffMap.get(o.cashier_id) || null,
    payments: parseJSON(o.payments, []),
    items: items.filter((i) => i.order_id === o.id).map((i) => ({ ...i, options: parseJSON(i.options, []) })),
  }));
}
const getOrder = (id) => hydrate(all('SELECT * FROM orders WHERE id = ?', id))[0];

function emitOrder(id, extra = {}) {
  const o = one('SELECT id, status, kitchen_status, payment_status, source, queue_no FROM orders WHERE id = ?', id);
  if (o) broadcast({ type: 'order', ...o, ...extra });
}

// ============================================================ DEMO DATA
const DRINK_OPTS = [
  { name: 'Suhu', required: true, multi: false, choices: [{ name: 'Iced', price: 0 }, { name: 'Hot', price: 0 }] },
  { name: 'Ukuran', required: true, multi: false, choices: [{ name: 'Regular', price: 0 }, { name: 'Large', price: 6000 }] },
  { name: 'Gula', required: false, multi: false, choices: [{ name: 'Normal', price: 0 }, { name: 'Less sugar', price: 0 }, { name: 'No sugar', price: 0 }] },
  { name: 'Tambahan', required: false, multi: true, choices: [{ name: 'Extra shot', price: 6000 }, { name: 'Oat milk', price: 8000 }, { name: 'Boba', price: 5000 }] },
];
const SPICY = { name: 'Level Pedas', required: true, multi: false, choices: ['Tidak pedas', 'Sedang', 'Pedas', 'Extra pedas'].map((n) => ({ name: n, price: 0 })) };
const RICE = { name: 'Nasi', required: true, multi: false, choices: [{ name: 'Nasi putih', price: 0 }, { name: 'Nasi merah', price: 3000 }, { name: 'Tanpa nasi', price: -3000 }] };
const ADDON = { name: 'Tambahan', required: false, multi: true, choices: [{ name: 'Telur ceplok', price: 5000 }, { name: 'Kerupuk', price: 3000 }, { name: 'Sambal extra', price: 2000 }] };
const ICE = [{ name: 'Es', required: false, multi: false, choices: [{ name: 'Normal ice', price: 0 }, { name: 'Less ice', price: 0 }, { name: 'No ice', price: 0 }] }];
const DEMO = {
  cafe: [
    ['Kopi', '☕', [
      ['Kopi Susu Gula Aren', 25000, 9000, '🥤', 'Signature espresso, susu segar & gula aren asli', DRINK_OPTS, 1],
      ['Americano', 22000, 6000, '☕', 'Double shot espresso dengan air', DRINK_OPTS],
      ['Cappuccino', 28000, 9000, '☕', 'Espresso, steamed milk & foam tebal', DRINK_OPTS, 1],
      ['Caffe Latte', 28000, 9000, '🥛', 'Espresso lembut dengan susu', DRINK_OPTS],
      ['Vanilla Latte', 32000, 11000, '🥛', 'Latte dengan sirup vanilla', DRINK_OPTS],
      ['Espresso', 18000, 5000, '☕', 'Single origin, bold & clean', [DRINK_OPTS[3]]]]],
    ['Non-Kopi', '🍵', [
      ['Matcha Latte', 30000, 11000, '🍵', 'Matcha Jepang premium', DRINK_OPTS, 1],
      ['Chocolate', 28000, 9000, '🍫', 'Cokelat Belgia pekat', DRINK_OPTS],
      ['Lemon Tea', 20000, 5000, '🍋', 'Teh segar dengan perasan lemon', ICE],
      ['Red Velvet Latte', 30000, 10000, '🥤', 'Manis lembut khas red velvet', DRINK_OPTS]]],
    ['Makanan', '🍽️', [
      ['Nasi Goreng Kampung', 35000, 14000, '🍛', 'Nasi goreng, ayam suwir, telur & kerupuk', [SPICY, ADDON], 1],
      ['Chicken Katsu Rice', 42000, 17000, '🍱', 'Katsu renyah, saus kari, nasi pulen', [SPICY]],
      ['Spaghetti Bolognese', 45000, 18000, '🍝', 'Saus daging sapi slow-cooked', []],
      ['French Fries', 25000, 8000, '🍟', 'Kentang goreng renyah + saus', []],
      ['Chicken Wings', 38000, 15000, '🍗', '6 pcs, pilihan saus BBQ / spicy', [SPICY]]]],
    ['Pastry & Dessert', '🥐', [
      ['Butter Croissant', 22000, 8000, '🥐', 'Croissant mentega Prancis', [], 1],
      ['Choco Lava Cake', 32000, 11000, '🍰', 'Cokelat lumer di dalam', []],
      ['Cheesecake', 35000, 13000, '🍰', 'Creamy New York style', []]]],
  ],
  resto: [
    ['Makanan Utama', '🍛', [
      ['Nasi Goreng Spesial', 38000, 15000, '🍛', 'Telur, ayam, udang & sate', [SPICY, ADDON], 1],
      ['Ayam Bakar Madu', 45000, 19000, '🍗', 'Ayam kampung bakar bumbu madu', [RICE, SPICY], 1],
      ['Iga Bakar', 78000, 38000, '🥩', 'Iga sapi empuk bakar kecap', [RICE, SPICY]],
      ['Sop Buntut', 72000, 35000, '🍲', 'Kuah bening rempah, buntut sapi', [RICE]],
      ['Mie Goreng Jawa', 35000, 13000, '🍜', 'Dimasak di atas anglo', [SPICY, ADDON]],
      ['Gurame Asam Manis', 95000, 45000, '🐟', 'Gurame goreng utuh, saus asam manis', [RICE]]]],
    ['Pembuka', '🥗', [
      ['Tahu Telur', 28000, 9000, '🥚', 'Tahu telur saus kacang', []],
      ['Lumpia Semarang', 25000, 9000, '🌯', 'Isi rebung & udang', []],
      ['Gado-gado', 30000, 10000, '🥗', 'Sayur segar bumbu kacang', [SPICY]]]],
    ['Minuman', '🥤', [
      ['Es Teh Manis', 10000, 2000, '🧋', '', ICE, 1],
      ['Es Jeruk', 15000, 4000, '🍊', 'Jeruk peras segar', ICE],
      ['Jus Alpukat', 25000, 9000, '🥑', 'Dengan susu cokelat', ICE],
      ['Air Mineral', 8000, 3000, '💧', '', []]]],
    ['Dessert', '🍧', [
      ['Es Campur', 25000, 8000, '🍧', '', []],
      ['Pisang Goreng Keju', 22000, 7000, '🍌', '', [], 1]]],
  ],
  bakery: [
    ['Roti', '🍞', [
      ['Roti Sobek Cokelat', 32000, 12000, '🍞', '', [], 1],
      ['Roti Tawar Gandum', 28000, 10000, '🍞', '', []],
      ['Garlic Bread', 18000, 6000, '🥖', '', []]]],
    ['Pastry', '🥐', [
      ['Butter Croissant', 22000, 8000, '🥐', '', [], 1],
      ['Pain au Chocolat', 26000, 9000, '🥐', '', []],
      ['Danish Blueberry', 25000, 9000, '🥧', '', []]]],
    ['Kue', '🎂', [
      ['Cheesecake Slice', 35000, 13000, '🍰', '', []],
      ['Brownies Fudgy', 20000, 7000, '🍫', '', [], 1],
      ['Donat Gula', 10000, 3000, '🍩', '', []]]],
    ['Minuman', '☕', [
      ['Kopi Susu', 22000, 8000, '☕', '', DRINK_OPTS.slice(0, 2)],
      ['Teh Tarik', 18000, 5000, '🧋', '', ICE]]],
  ],
};
DEMO.other = [...DEMO.cafe.slice(0, 2), ...DEMO.resto.slice(0, 1), ...DEMO.bakery.slice(2, 3)];

function seedDemo(type) {
  const menu = DEMO[type] || DEMO.other;
  const ts = nowStr();
  menu.forEach(([cat, icon, prods], ci) => {
    const c = run('INSERT INTO categories (name, icon, sort) VALUES (?,?,?)', cat, icon, ci);
    prods.forEach(([name, price, cost, emoji, desc, opts, rec], pi) => {
      const isDrink = /kopi|minum|non-kopi|teh/i.test(cat) || DRINK_OPTS === opts || opts === ICE;
      run(`INSERT INTO products (category_id, name, description, price, cost, emoji, options, station, recommended, sort, created_at, track_stock, stock)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, Number(c.lastInsertRowid), name, desc || '', price, cost, emoji,
        JSON.stringify(opts || []), isDrink ? 'bar' : 'kitchen', rec ? 1 : 0, pi, ts, pi === 0 && ci === 3 ? 1 : 0, pi === 0 && ci === 3 ? 25 : 0);
    });
  });
  for (let i = 1; i <= 10; i++) run('INSERT INTO dining_tables (name, area, seats, token) VALUES (?,?,?,?)', `Meja ${i}`, i <= 7 ? 'Indoor' : 'Outdoor', i % 3 === 0 ? 6 : 4, randCode(10));
  run("INSERT OR IGNORE INTO vouchers (code, type, value, min_spend, max_discount) VALUES ('HEMAT10','percent',10,50000,20000)");
  run("INSERT OR IGNORE INTO vouchers (code, type, value, min_spend, max_discount) VALUES ('POTONG15K','amount',15000,100000,0)");
}

// ============================================================ AUTH
const loginFails = new Map();
function authStaff(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return null;
  const s = one('SELECT s.*, x.last_seen, x.created_at AS sess_created FROM sessions x JOIN staff s ON s.id = x.staff_id WHERE x.token = ? AND s.active = 1', token);
  if (!s) return null;
  const seen = s.last_seen || s.sess_created || '';
  if (seen && Date.now() - new Date(seen.replace(' ', 'T')).getTime() > SESSION_DAYS * 864e5) { run('DELETE FROM sessions WHERE token = ?', token); return null; }
  if (!s.last_seen || Date.now() - new Date(s.last_seen.replace(' ', 'T')).getTime() > 600000) run('UPDATE sessions SET last_seen = ? WHERE token = ?', nowStr(), token);
  return { id: s.id, name: s.name, role: s.role, token };
}
function createSession(staffId, req) {
  const token = randToken();
  run('INSERT INTO sessions (token, staff_id, created_at, last_seen, ua, ip) VALUES (?,?,?,?,?,?)', token, staffId, nowStr(), nowStr(),
    str(req?.headers?.['user-agent'], 200), req ? str(clientIp(req), 60) : '');
  return token;
}
const SESSION_DAYS = Math.max(1, Number(process.env.SESSION_DAYS) || 30);
const ROLE_LABEL = { owner: 'Pemilik', admin: 'Manajer', cashier: 'Kasir', kitchen: 'Dapur', waiter: 'Pelayan' };

// ============================================================ ROUTER
const routes = [];
function route(method, pattern, roles, handler, opts = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, roles, handler, maxBody: opts.maxBody || 6 * 1024 * 1024 });
}
const MGR = ['owner', 'admin'];
const STAFF = 'staff';

// ---------- setup & auth
// Server yang bisa diakses publik (di balik proxy / SETUP_KEY diisi) wajib kode setup,
// supaya orang asing yang membuka URL lebih dulu tidak bisa mengambil alih toko.
const SETUP_CODE = process.env.SETUP_KEY || (BEHIND_PROXY ? String(100000 + crypto.randomInt(900000)) : '');
const setupNeedsCode = (req) => !!SETUP_CODE && (BEHIND_PROXY || !!process.env.SETUP_KEY || !!req.headers['x-forwarded-for']);
route('GET', '/api/setup/status', null, ({ req }) => ({ setup_done: S().setup_done === '1', business_types: Object.keys(DEMO), setup_code_required: S().setup_done !== '1' && setupNeedsCode(req) }));
route('POST', '/api/setup', null, ({ body, req }) => {
  if (S().setup_done === '1') throw err(400, 'Toko sudah di-setup');
  if (setupNeedsCode(req) && str(body.setup_code, 64) !== SETUP_CODE) {
    const f = loginFails.get('setup:' + clientIp(req)) || { n: 0, t: Date.now() };
    f.n++; loginFails.set('setup:' + clientIp(req), f);
    if (f.n > 10) throw err(429, 'Terlalu banyak percobaan');
    throw err(403, 'Kode setup salah. Lihat log server (Railway/Render › Logs) untuk kode setup.', 'setup_code');
  }
  const pin = str(body.owner_pin, 6);
  if (!/^\d{4,6}$/.test(pin)) throw err(400, 'PIN harus 4–6 digit angka');
  const type = ['cafe', 'resto', 'bakery', 'other'].includes(body.business_type) ? body.business_type : 'cafe';
  const emoji = { cafe: '☕', resto: '🍽️', bakery: '🥐', other: '🏪' }[type];
  const token = tx(() => {
    setSettings({ store_name: str(body.store_name, 60) || 'Toko Saya', business_type: type, logo_emoji: emoji,
      tables_enabled: type === 'bakery' ? '0' : '1', service_percent: type === 'resto' ? '5' : '0', setup_done: '1' });
    const r = run('INSERT INTO staff (name, role, pin_hash) VALUES (?,?,?)', str(body.owner_name, 40) || 'Owner', 'owner', hashPin(pin));
    if (body.demo !== false) {
      seedDemo(type);
      if (pin !== '1111') run('INSERT INTO staff (name, role, pin_hash) VALUES (?,?,?)', 'Kasir Demo', 'cashier', hashPin('1111'));
      if (pin !== '2222') run('INSERT INTO staff (name, role, pin_hash) VALUES (?,?,?)', 'Dapur Demo', 'kitchen', hashPin('2222'));
    } else {
      for (let i = 1; i <= 6; i++) run('INSERT INTO dining_tables (name, area, seats, token) VALUES (?,?,?,?)', `Meja ${i}`, 'Indoor', 4, randCode(10));
    }
    return createSession(Number(r.lastInsertRowid), req);
  });
  return { token };
});
route('POST', '/api/auth/login', null, ({ body, req }) => {
  const ip = clientIp(req);
  const f = loginFails.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - f.t > 5 * 60000) { f.n = 0; f.t = Date.now(); }
  if (f.n >= 10) throw err(429, 'Terlalu banyak percobaan. Coba lagi 5 menit lagi.');
  const s = one('SELECT * FROM staff WHERE pin_hash = ? AND active = 1', hashPin(str(body.pin, 6)));
  if (!s) {
    f.n++; loginFails.set(ip, f);
    if (f.n === 5 || f.n === 10) run('INSERT INTO audit_log (action, amount, detail, created_at) VALUES (?,?,?,?)', 'login_failed', f.n, `${f.n}x PIN salah dari IP ${ip}`, nowStr());
    throw err(401, 'PIN salah');
  }
  loginFails.delete(ip);
  return { token: createSession(s.id, req), staff: { id: s.id, name: s.name, role: s.role, role_label: ROLE_LABEL[s.role] } };
});
route('GET', '/api/auth/me', STAFF, ({ staff }) => ({ ...staff, role_label: ROLE_LABEL[staff.role] }));
route('POST', '/api/auth/logout', STAFF, ({ staff }) => { run('DELETE FROM sessions WHERE token = ?', staff.token); return { ok: true }; });

// ---------- shared catalog
function catalog(onlyAvailable) {
  const lowIng = new Set(S().inventory_autosoldout === '1' ? all(`SELECT DISTINCT r.product_id FROM recipes r JOIN ingredients i ON i.id = r.ingredient_id
    WHERE i.active = 1 AND i.stock < r.qty`).map((r) => r.product_id) : []);
  const cats = all('SELECT * FROM categories ORDER BY sort, id').map((c) => {
    const days = parseJSON(c.days, []);
    const scheduled = days.length > 0 || (c.start_time && c.end_time);
    return { ...c, days, scheduled: !!scheduled, open_now: !scheduled || Pricing.isActive({ active: 1, days, start_time: c.start_time, end_time: c.end_time }) };
  });
  const closedCats = new Set(cats.filter((c) => !c.open_now).map((c) => c.id));
  const prods = all(`SELECT * FROM products WHERE active = 1 ${onlyAvailable ? 'AND available = 1' : ''} ORDER BY sort, id`)
    .map((p) => ({ ...p, options: parseJSON(p.options, []), off_schedule: closedCats.has(p.category_id),
      sold_out: !p.available || (p.track_stock && p.stock <= 0) || lowIng.has(p.id) || closedCats.has(p.category_id), low_ingredient: lowIng.has(p.id) }));
  const promos = activePromos().map((p) => ({ ...p, days: parseJSON(p.days, []), product_ids: parseJSON(p.product_ids, []), category_ids: parseJSON(p.category_ids, []) }));
  return { categories: cats, products: prods, promos };
}
route('GET', '/api/catalog', STAFF, () => ({ ...catalog(false), tables: all('SELECT * FROM dining_tables WHERE active = 1 ORDER BY id'), settings: publicSettings() }));
route('GET', '/api/settings/public', null, () => publicSettings());
route('GET', '/api/vouchers/:code', STAFF, ({ params }) => {
  const v = one('SELECT code, type, value, min_spend, max_discount FROM vouchers WHERE code = ? AND active = 1', str(params.code, 40).toUpperCase());
  if (!v) throw err(404, 'Kode voucher tidak valid');
  return v;
});
route('GET', '/api/customers/lookup', STAFF, ({ query }) => {
  if (query.q) {
    const q = str(query.q, 60).trim();
    if (q.length < 2) return [];
    const digits = q.replace(/\D/g, '');
    return digits.length >= 4
      ? all('SELECT * FROM customers WHERE name LIKE ? OR phone LIKE ? ORDER BY visits DESC LIMIT 6', `%${q}%`, `%${digits}%`)
      : all('SELECT * FROM customers WHERE name LIKE ? ORDER BY visits DESC LIMIT 6', `%${q}%`);
  }
  const phone = str(query.phone, 20).replace(/\D/g, '');
  return phone.length >= 4 ? all('SELECT * FROM customers WHERE phone LIKE ? ORDER BY visits DESC LIMIT 5', `%${phone}%`) : [];
});

// ---------- orders (staff)
route('GET', '/api/orders', STAFF, ({ query }) => {
  const scope = query.scope || 'open';
  let rows;
  if (scope === 'open') rows = all(`SELECT * FROM orders WHERE status IN ('open','pending','active') ORDER BY id DESC LIMIT 300`);
  else if (scope === 'kitchen') rows = all(`SELECT * FROM orders WHERE status IN ('active','completed') AND kitchen_status IN ('queued','preparing','ready') ORDER BY sent_at, id LIMIT 200`);
  else if (scope === 'kitchen_done') rows = all(`SELECT * FROM orders WHERE kitchen_status = 'served' AND served_at IS NOT NULL AND biz_date = ? ORDER BY served_at DESC LIMIT 20`, localDate());
  else if (scope === 'history') {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(query.date || '') ? query.date : localDate();
    rows = all(`SELECT * FROM orders WHERE (substr(COALESCE(paid_at, closed_at, created_at),1,10) = ?) AND (payment_status != 'unpaid' OR status = 'cancelled') ORDER BY id DESC`, d);
  } else throw err(400, 'scope tidak dikenal');
  return hydrate(rows);
});
route('GET', '/api/orders/:id', STAFF, ({ params }) => getOrder(int(params.id)) || (() => { throw err(404, 'Tidak ditemukan'); })());
route('POST', '/api/orders', STAFF, ({ body, staff }) => {
  const id = upsertOrder(null, body, { staff, source: 'pos', approval_pin: body.approval_pin });
  if (body.send) tx(() => sendOrder(id));
  emitOrder(id);
  return getOrder(id);
});
route('PUT', '/api/orders/:id', STAFF, ({ body, params, staff }) => {
  const id = upsertOrder(int(params.id), body, { staff, approval_pin: body.approval_pin });
  if (body.send) tx(() => sendOrder(id));
  emitOrder(id);
  return getOrder(id);
});
route('POST', '/api/orders/:id/send', STAFF, ({ params }) => {
  const id = int(params.id); tx(() => sendOrder(id)); emitOrder(id); return getOrder(id);
});
route('POST', '/api/orders/:id/accept', STAFF, ({ params, staff }) => {
  const id = int(params.id);
  const o = one('SELECT * FROM orders WHERE id = ?', id);
  if (!o || o.status !== 'pending') throw err(400, 'Pesanan tidak dalam status menunggu');
  tx(() => { run('UPDATE orders SET staff_id = ? WHERE id = ?', staff.id, id); sendOrder(id); });
  const full = getOrder(id);
  pushToOrder(full.code, { title: '✅ Pesanan diterima', body: `Nomor antrian kamu ${full.queue_label}. Pesanan sedang diproses dapur.`, url: `/order/?o=${full.code}`, tag: 'o-' + full.code });
  emitOrder(id); return full;
});
route('POST', '/api/orders/:id/pay', STAFF, ({ params, body, staff }) => {
  const id = int(params.id); payOrder(id, body.payments, staff, body.tip); emitOrder(id); return getOrder(id);
});
// Sinkronisasi transaksi yang dibuat saat kasir offline. Idempoten berdasarkan client_ref.
route('POST', '/api/orders/sync', STAFF, ({ body, staff }) => {
  const ref = str(body.client_ref, 40);
  if (!/^[\w-]{8,40}$/.test(ref)) throw err(400, 'client_ref tidak valid');
  const ex = one('SELECT id, payment_status FROM orders WHERE client_ref = ?', ref);
  if (ex) {
    if (ex.payment_status === 'unpaid' && body.payments) { payOrder(ex.id, body.payments, staff, body.tip); emitOrder(ex.id); }
    return { ...getOrder(ex.id), duplicate: true };
  }
  let id;
  try { id = upsertOrder(null, body, { staff, source: 'pos', client_ref: ref }); }
  catch (e) {
    const again = one('SELECT id FROM orders WHERE client_ref = ?', ref); // request paralel ganda
    if (again) return { ...getOrder(again.id), duplicate: true };
    throw e;
  }
  if (body.payments) payOrder(id, body.payments, staff, body.tip); else if (body.send) tx(() => sendOrder(id));
  emitOrder(id);
  return getOrder(id);
});
route('POST', '/api/orders/:id/cancel', STAFF, ({ params, body, staff }) => {
  const id = int(params.id);
  const o0 = one('SELECT * FROM orders WHERE id = ?', id);
  const sentAny = o0 && one('SELECT COUNT(*) n FROM order_items WHERE order_id = ? AND sent = 1', id).n > 0;
  const ap = sentAny && !['self', 'kiosk'].includes(o0.source) ? requireApproval({ staff, approval_pin: body.approval_pin }, 'batalkan pesanan yang sudah masuk dapur') : staff;
  cancelOrder(id, body.reason); emitOrder(id);
  audit('cancel', { staff, approver: ap, order_id: id, amount: o0?.total, detail: str(body.reason, 200) });
  const full = getOrder(id);
  if (['self', 'kiosk'].includes(full.source)) pushToOrder(full.code, { title: '😔 Pesanan dibatalkan', body: full.cancel_reason || 'Silakan hubungi kasir', url: `/order/?o=${full.code}`, tag: 'o-' + full.code });
  return full;
});
route('POST', '/api/orders/:id/refund', STAFF, ({ params, body, staff }) => {
  const id = int(params.id);
  const ap = isMgrRole(staff) ? staff : requireApproval({ staff, approval_pin: body.approval_pin, force: true }, 'refund');
  refundOrder(id, body.reason);
  audit('refund', { staff, approver: ap, order_id: id, amount: one('SELECT total FROM orders WHERE id = ?', id)?.total, detail: str(body.reason, 200) }); emitOrder(id); return getOrder(id);
});
route('POST', '/api/orders/:id/kitchen', STAFF, ({ params, body }) => {
  const id = int(params.id);
  const status = body.status;
  if (!['queued', 'preparing', 'ready', 'served'].includes(status)) throw err(400, 'Status tidak valid');
  const o = one('SELECT * FROM orders WHERE id = ?', id);
  if (!o || o.kitchen_status === 'none') throw err(400, 'Pesanan belum dikirim ke dapur');
  const ts = nowStr();
  run(`UPDATE orders SET kitchen_status=?, ready_at=CASE WHEN ?='ready' THEN ? ELSE ready_at END,
    served_at=CASE WHEN ?='served' THEN ? ELSE NULL END, updated_at=? WHERE id=?`, status, status, ts, status, ts, ts, id);
  maybeComplete(id);
  const full = getOrder(id);
  emitOrder(id);
  if (status === 'ready') {
    broadcast({ type: 'call', queue_label: full.queue_label, name: firstName(full.customer_name), table: full.table_name, order_type: full.type });
    pushToOrder(full.code, { title: '🎉 Pesananmu sudah siap!', body: `Nomor antrian ${full.queue_label}${full.type === 'dine_in' && full.table_name ? ' — segera diantar ke ' + full.table_name : ' — silakan ambil di counter'}`,
      url: `/order/?o=${full.code}`, tag: 'o-' + full.code });
    if (full.table_name) pushToRoles(['waiter'], { title: `🍽 ${full.queue_label} siap diantar`, body: `${full.table_name}: ${full.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}`, url: '/waiter/', tag: 'r-' + id });
  }
  return full;
});
route('POST', '/api/orders/:id/call', STAFF, ({ params }) => {
  const o = getOrder(int(params.id));
  if (!o || !o.queue_label) throw err(400, 'Pesanan tidak punya nomor antrian');
  broadcast({ type: 'call', queue_label: o.queue_label, name: firstName(o.customer_name), table: o.table_name, order_type: o.type });
  return { ok: true };
});
const firstName = (n) => str(n, 60).split(/\s+/)[0] || '';

// ---------- shifts
route('GET', '/api/shifts/current', STAFF, () => {
  const s = currentShift();
  return s ? { ...s, ...shiftSummary(s) } : null;
});
route('POST', '/api/shifts/open', STAFF, ({ body, staff }) => {
  if (currentShift()) throw err(400, 'Masih ada shift yang terbuka');
  run('INSERT INTO shifts (staff_id, opened_at, opening_cash) VALUES (?,?,?)', staff.id, nowStr(), Math.max(0, int(body.opening_cash)));
  return currentShift();
});
route('POST', '/api/shifts/close', STAFF, ({ body, staff }) => {
  const s = currentShift();
  if (!s) throw err(400, 'Tidak ada shift terbuka');
  const sum = shiftSummary(s);
  run('UPDATE shifts SET closed_at=?, closing_cash=?, expected_cash=?, note=? WHERE id=?', nowStr(), Math.max(0, int(body.closing_cash)), sum.expected_cash, str(body.note, 200), s.id);
  audit('shift_close', { staff, amount: Math.max(0, int(body.closing_cash)) - sum.expected_cash, detail: `Kas aktual Rp${int(body.closing_cash).toLocaleString('id-ID')} · seharusnya Rp${sum.expected_cash.toLocaleString('id-ID')}` });
  return { ...one('SELECT * FROM shifts WHERE id = ?', s.id), ...sum };
});
function shiftSummary(s) {
  const moves = all('SELECT m.*, st.name AS staff_name FROM cash_moves m LEFT JOIN staff st ON st.id = m.staff_id WHERE shift_id = ? ORDER BY id', s.id);
  const cin = moves.filter((m) => m.type === 'in').reduce((a, m) => a + m.amount, 0);
  const cout = moves.filter((m) => m.type === 'out').reduce((a, m) => a + m.amount, 0);
  const orders = all(`SELECT * FROM orders WHERE shift_id = ? AND payment_status = 'paid'`, s.id);
  const byMethod = {};
  let cash = 0;
  for (const o of orders) {
    const pays = parseJSON(o.payments, []);
    let nonCash = 0;
    for (const p of pays) if (p.method !== 'Tunai') { nonCash += p.amount; byMethod[p.method] = (byMethod[p.method] || 0) + p.amount; }
    const cashPart = o.total + (o.tip || 0) - nonCash; // tip tunai ikut masuk laci
    if (cashPart > 0) { cash += cashPart; byMethod.Tunai = (byMethod.Tunai || 0) + cashPart; }
  }
  const refunds = one(`SELECT COUNT(*) n, COALESCE(SUM(total),0) t FROM orders WHERE shift_id = ? AND payment_status = 'refunded'`, s.id);
  return { transactions: orders.length, sales: orders.reduce((a, b) => a + b.total, 0), cash_sales: cash, tips: orders.reduce((a, b) => a + (b.tip || 0), 0),
    cash_in: cin, cash_out: cout, cash_moves: moves,
    expected_cash: s.opening_cash + cash + cin - cout, by_method: byMethod, refunds, staff_name: one('SELECT name FROM staff WHERE id = ?', s.staff_id)?.name };
}

// ---------- public (customer self-order & queue display)
route('GET', '/api/public/menu', null, ({ query }) => {
  const s = S();
  let table = null;
  if (query.t) table = one('SELECT id, name, area FROM dining_tables WHERE token = ? AND active = 1', str(query.t, 20));
  return { settings: publicSettings(), table, ...catalog(true), open: s.self_order_enabled === '1' };
});
const publicRate = new Map();
route('POST', '/api/public/orders', null, ({ body, req }) => {
  const s = S();
  if (s.self_order_enabled !== '1') throw err(403, 'Self-order sedang ditutup. Silakan pesan di kasir.');
  const kiosk = !!(body.kiosk_key && s.kiosk_key && str(body.kiosk_key, 40) === s.kiosk_key);
  if (body.kiosk_key && !kiosk) throw err(403, 'Kode kiosk tidak valid. Minta link kiosk baru di Back Office.');
  const ip = clientIp(req); const now = Date.now();
  const hits = (publicRate.get(ip) || []).filter((t) => now - t < 60000);
  if (!kiosk && hits.length >= 6) throw err(429, 'Terlalu banyak pesanan. Tunggu sebentar.');
  hits.push(now); publicRate.set(ip, hits);
  if (!str(body.customer_name)) throw err(400, 'Nama wajib diisi');
  let table = null;
  if (body.table_token) {
    table = one('SELECT * FROM dining_tables WHERE token = ? AND active = 1', str(body.table_token, 20));
    if (!table) throw err(400, 'QR meja tidak valid');
  }
  const items = (body.items || []).map((i) => ({ product_id: i.product_id, qty: i.qty, options: i.options, note: i.note }));
  const cat = new Map(catalog(true).products.map((p) => [p.id, p]));
  for (const it of items) {
    const p = cat.get(int(it.product_id));
    if (!p || p.sold_out || (p.track_stock && p.stock < int(it.qty, 1))) throw err(400, `${p?.name || 'Produk'} sedang ${p?.off_schedule ? 'di luar jam tersedia' : 'habis'}`);
  }
  const wantsDelivery = !table && !kiosk && body.type === 'delivery' && s.delivery_enabled === '1';
  if (wantsDelivery && (str(body.delivery_address, 300).length < 8 || str(body.customer_phone).replace(/\D/g, '').length < 9)) throw err(400, 'Isi alamat lengkap & no. WhatsApp untuk pesan antar');
  if (body.pickup_at && !/^\d{2}:\d{2}$/.test(body.pickup_at)) throw err(400, 'Jam ambil tidak valid');
  if (body.pickup_at && s.preorder_enabled !== '1') throw err(400, 'Pre-order sedang tidak aktif');
  const otype = table ? 'dine_in' : kiosk && body.type === 'dine_in' ? 'dine_in' : wantsDelivery ? 'delivery' : 'take_away';
  const id = upsertOrder(null, { items, type: otype, table_id: table?.id, customer_name: body.customer_name,
    customer_phone: body.customer_phone, note: body.note, delivery_address: body.delivery_address, pickup_at: otype === 'take_away' ? body.pickup_at : '' },
    { source: kiosk ? 'kiosk' : 'self', status: 'pending' });
  if (s.self_order_mode === 'auto') tx(() => sendOrder(id));
  emitOrder(id, { new_self_order: true, table: table?.name || null });
  const created = getOrder(id);
  pushToRoles(['owner', 'admin', 'cashier', 'waiter'], { title: `🛎 Pesanan online${table ? ' · ' + table.name : ''}`,
    body: `${created.customer_name}: ${created.items.map((i) => `${i.qty}× ${i.name}`).join(', ')} — ${'Rp' + created.total.toLocaleString('id-ID')}`, url: '/pos/', tag: 'so-' + id });
  return publicOrder(one('SELECT code FROM orders WHERE id = ?', id).code);
});
function publicOrder(code) {
  const o = hydrate(all('SELECT * FROM orders WHERE code = ?', str(code, 12)))[0];
  if (!o) throw err(404, 'Pesanan tidak ditemukan');
  const ahead = o.queue_no && ['queued', 'preparing'].includes(o.kitchen_status)
    ? one(`SELECT COUNT(*) n FROM orders WHERE biz_date = ? AND kitchen_status IN ('queued','preparing') AND status = 'active' AND sent_at < ?`, o.biz_date, o.sent_at).n : 0;
  return { code: o.code, queue_label: o.queue_label, status: o.status, kitchen_status: o.kitchen_status, payment_status: o.payment_status,
    type: o.type, table_name: o.table_name, customer_name: o.customer_name, created_at: o.created_at, ahead,
    subtotal: o.subtotal, discount: o.discount, promo_discount: o.promo_discount, promo_name: o.promo_name, points_discount: o.points_discount,
    points_earned: o.points_earned, service: o.service, tax: o.tax, total: o.total, cancel_reason: o.cancel_reason,
    delivery_fee: o.delivery_fee, delivery_status: o.delivery_status, delivery_address: o.delivery_address, pickup_at: o.pickup_at, tip: o.tip,
    items: o.items.map((i) => ({ product_id: i.product_id, name: i.name, qty: i.qty, options: i.options, note: i.note, subtotal: i.subtotal })) };
}
route('GET', '/api/public/orders/:code', null, ({ params }) => publicOrder(params.code));
route('POST', '/api/public/call-waiter', null, ({ body }) => {
  const t = one('SELECT * FROM dining_tables WHERE token = ?', str(body.table_token, 20));
  if (!t) throw err(400, 'Meja tidak valid');
  const reason = body.reason === 'bill' ? 'Minta bill' : 'Panggil pelayan';
  // gabungkan panggilan berulang dari meja yang sama
  const ex = waiterCalls.find((c) => c.table === t.name && c.reason === reason);
  if (ex) ex.at = nowStr();
  else waiterCalls.unshift({ id: ++waiterSeq, table: t.name, table_id: t.id, reason, at: nowStr() });
  if (waiterCalls.length > 50) waiterCalls.length = 50;
  broadcast({ type: 'waiter', table: t.name, reason, at: nowStr() });
  if (!ex) pushToRoles(['waiter', 'cashier', 'owner', 'admin'], { title: `🔔 ${t.name}`, body: reason, url: '/waiter/', tag: 'w-' + t.id });
  return { ok: true };
});
route('GET', '/api/waiter-calls', STAFF, () => waiterCalls);
route('POST', '/api/waiter-calls/:id/done', STAFF, ({ params }) => {
  const i = waiterCalls.findIndex((c) => c.id === int(params.id));
  if (i >= 0) waiterCalls.splice(i, 1);
  broadcast({ type: 'waiter_done' });
  return { ok: true };
});

// ---------- push subscription
function saveSub(sub, extra) {
  if (!webpush) throw err(501, 'Push notification belum aktif (modul web-push tidak terpasang)');
  if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) throw err(400, 'Subscription tidak valid');
  run(`INSERT INTO push_subs (endpoint, keys, kind, role, staff_id, order_code, created_at) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(endpoint) DO UPDATE SET keys=excluded.keys, kind=excluded.kind, role=excluded.role, staff_id=excluded.staff_id, order_code=excluded.order_code`,
    sub.endpoint.slice(0, 600), JSON.stringify({ p256dh: str(sub.keys.p256dh, 200), auth: str(sub.keys.auth, 100) }), extra.kind, extra.role || '', extra.staff_id || null, extra.order_code || '', nowStr());
  return { ok: true };
}
route('GET', '/api/push/key', null, () => ({ enabled: !!webpush, key: VAPID_PUBLIC }));
route('POST', '/api/push/subscribe', null, ({ body }) => {
  const code = str(body.order_code, 12);
  if (!one('SELECT id FROM orders WHERE code = ?', code)) throw err(404, 'Pesanan tidak ditemukan');
  return saveSub(body.subscription, { kind: 'customer', order_code: code });
});
route('POST', '/api/push/subscribe-staff', STAFF, ({ body, staff }) => saveSub(body.subscription, { kind: 'staff', role: staff.role, staff_id: staff.id }));
route('POST', '/api/push/unsubscribe', null, ({ body }) => { run('DELETE FROM push_subs WHERE endpoint = ?', str(body.endpoint, 600)); return { ok: true }; });
route('POST', '/api/push/test', STAFF, ({ staff }) => {
  const subs = all("SELECT * FROM push_subs WHERE kind = 'staff' AND staff_id = ?", staff.id);
  if (!subs.length) throw err(400, 'Perangkat ini belum mengaktifkan notifikasi');
  sendPush(subs, { title: '✅ Notifikasi aktif', body: `Halo ${staff.name}, notifikasi Effixia berfungsi.`, url: '/' });
  return { ok: true, devices: subs.length };
});
route('GET', '/api/public/queue', null, () => {
  const rows = hydrate(all(`SELECT * FROM orders WHERE biz_date = ? AND queue_no IS NOT NULL AND status IN ('active','completed')
    AND kitchen_status IN ('queued','preparing','ready') ORDER BY queue_no`, localDate()));
  return { settings: publicSettings(), orders: rows.map((o) => ({ queue_label: o.queue_label, kitchen_status: o.kitchen_status,
    name: firstName(o.customer_name), table: o.table_name, type: o.type, ready_at: o.ready_at })) };
});

// ---------- admin: generic CRUD
function crud(name, tableName, fields, opts = {}) {
  route('GET', `/api/admin/${name}`, MGR, () => all(`SELECT * FROM ${tableName} ${opts.where || ''} ORDER BY ${opts.order || 'id'}`).map(opts.out || ((r) => r)));
  route('POST', `/api/admin/${name}`, MGR, ({ body }) => {
    const data = clean(body, fields); opts.before?.(data, null);
    const keys = Object.keys(data);
    const r = run(`INSERT INTO ${tableName} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map((k) => data[k]));
    broadcast({ type: 'catalog' });
    return one(`SELECT * FROM ${tableName} WHERE id = ?`, Number(r.lastInsertRowid));
  });
  route('PUT', `/api/admin/${name}/:id`, MGR, ({ body, params, staff }) => {
    const data = clean(body, fields, true); opts.before?.(data, int(params.id));
    if (tableName === 'products' && 'price' in data) {
      const old = one('SELECT name, price FROM products WHERE id = ?', int(params.id));
      if (old && old.price !== data.price) audit('price_change', { staff, amount: data.price - old.price, detail: `${old.name}: Rp${old.price.toLocaleString('id-ID')} → Rp${data.price.toLocaleString('id-ID')}` });
    }
    const keys = Object.keys(data);
    if (keys.length) run(`UPDATE ${tableName} SET ${keys.map((k) => `${k} = ?`).join(',')} WHERE id = ?`, ...keys.map((k) => data[k]), int(params.id));
    broadcast({ type: 'catalog' });
    return one(`SELECT * FROM ${tableName} WHERE id = ?`, int(params.id));
  });
  route('DELETE', `/api/admin/${name}/:id`, MGR, ({ params }) => {
    if (opts.softDelete) run(`UPDATE ${tableName} SET active = 0 WHERE id = ?`, int(params.id));
    else { opts.beforeDelete?.(int(params.id)); run(`DELETE FROM ${tableName} WHERE id = ?`, int(params.id)); }
    broadcast({ type: 'catalog' });
    return { ok: true };
  });
}
function clean(body, fields, partial) {
  const o = {};
  for (const [k, type] of Object.entries(fields)) {
    if (!(k in body)) { if (!partial && type.default !== undefined) o[k] = type.default; continue; }
    const v = body[k];
    if (type.t === 'int') o[k] = int(v, type.default ?? 0);
    else if (type.t === 'bool') o[k] = v ? 1 : 0;
    else if (type.t === 'json') o[k] = JSON.stringify(v ?? []);
    else o[k] = str(v, type.max || 200);
    if (type.required && (o[k] === '' || o[k] == null)) throw err(400, `${type.label || k} wajib diisi`);
  }
  return o;
}
crud('categories', 'categories', { name: { t: 's', required: true, label: 'Nama' }, icon: { t: 's', max: 8, default: '🍽️' }, sort: { t: 'int', default: 0 },
  name_en: { t: 's', max: 60, default: '' }, days: { t: 'json', default: '[]' }, start_time: { t: 's', max: 5, default: '' }, end_time: { t: 's', max: 5, default: '' } }, {
  out: (c) => ({ ...c, days: parseJSON(c.days, []) }),
  order: 'sort, id', beforeDelete: (id) => run('UPDATE products SET category_id = NULL WHERE category_id = ?', id) });
crud('products', 'products', {
  category_id: { t: 'int' }, name: { t: 's', required: true, label: 'Nama produk' }, description: { t: 's', max: 300, default: '' },
  price: { t: 'int', default: 0 }, cost: { t: 'int', default: 0 }, image: { t: 's', max: 300, default: '' }, emoji: { t: 's', max: 8, default: '🍽️' },
  sku: { t: 's', max: 40, default: '' }, options: { t: 'json', default: '[]' }, name_en: { t: 's', max: 80, default: '' }, description_en: { t: 's', max: 300, default: '' }, track_stock: { t: 'bool', default: 0 }, stock: { t: 'int', default: 0 },
  available: { t: 'bool', default: 1 }, station: { t: 's', max: 20, default: 'kitchen' }, recommended: { t: 'bool', default: 0 }, sort: { t: 'int', default: 0 },
}, { where: 'WHERE active = 1', order: 'category_id, sort, id', softDelete: true, out: (p) => ({ ...p, options: parseJSON(p.options, []) }),
  before: (d, id) => { if (id && 'cost' in d && one('SELECT 1 FROM recipes WHERE product_id = ? LIMIT 1', id)) delete d.cost; if ('options' in d) validateOptions(d.options); if ('price' in d && d.price < 0) throw err(400, 'Harga tidak boleh negatif'); } });
function validateOptions(json) {
  const g = parseJSON(json, null);
  if (!Array.isArray(g)) throw err(400, 'Format varian tidak valid');
  for (const x of g) if (!x.name || !Array.isArray(x.choices) || !x.choices.length) throw err(400, 'Setiap grup varian butuh nama & minimal 1 pilihan');
}
crud('tables', 'dining_tables', { name: { t: 's', required: true, label: 'Nama meja' }, area: { t: 's', default: 'Indoor' }, seats: { t: 'int', default: 4 } }, {
  where: 'WHERE active = 1', softDelete: true, before: (d, id) => { if (!id) d.token = randCode(10); } });
crud('vouchers', 'vouchers', { code: { t: 's', max: 40, required: true, label: 'Kode' }, type: { t: 's', default: 'percent' }, value: { t: 'int', default: 0 },
  min_spend: { t: 'int', default: 0 }, max_discount: { t: 'int', default: 0 }, active: { t: 'bool', default: 1 } }, {
  before: (d, id) => { if (d.code) { d.code = d.code.toUpperCase().replace(/\s+/g, ''); const ex = one('SELECT id FROM vouchers WHERE code = ?', d.code); if (ex && ex.id !== id) throw err(400, 'Kode voucher sudah dipakai'); } } });
crud('staff', 'staff', { name: { t: 's', required: true, label: 'Nama' }, role: { t: 's', default: 'cashier' }, pin: { t: 's', max: 6 } }, {
  where: 'WHERE active = 1', softDelete: true, out: ({ pin_hash, ...s }) => ({ ...s, role_label: ROLE_LABEL[s.role] }),
  before: (d, id) => {
    if (d.role && !ROLE_LABEL[d.role]) throw err(400, 'Peran tidak valid');
    if (d.pin) {
      if (!/^\d{4,6}$/.test(d.pin)) throw err(400, 'PIN harus 4–6 digit angka');
      const h = hashPin(d.pin);
      const ex = one('SELECT id FROM staff WHERE pin_hash = ? AND active = 1', h);
      if (ex && ex.id !== id) throw err(400, 'PIN sudah dipakai staf lain');
      d.pin_hash = h;
    } else if (!id) throw err(400, 'PIN wajib diisi');
    delete d.pin;
    if (id && d.role && d.role !== 'owner' && one("SELECT role FROM staff WHERE id = ?", id)?.role === 'owner'
      && one("SELECT COUNT(*) n FROM staff WHERE role='owner' AND active=1").n <= 1) throw err(400, 'Minimal harus ada 1 pemilik');
  } });
route('GET', '/api/admin/customers', MGR, () => all('SELECT * FROM customers ORDER BY total_spent DESC LIMIT 500'));
route('GET', '/api/admin/settings', MGR, () => { const { secret, vapid_private, vapid_public, ...s } = S(); return { ...s, lan_urls: lanIPs().map((ip) => `http://${ip}:${PORT}`) }; });
route('PUT', '/api/admin/settings', MGR, ({ body, staff }) => {
  const allowed = Object.keys(DEFAULT_SETTINGS).filter((k) => k !== 'setup_done');
  const o = {};
  for (const k of allowed) if (k in body) o[k] = str(body[k], 300);
  const before = S();
  const changed = Object.keys(o).filter((k) => String(before[k] ?? '') !== o[k]);
  setSettings(o); broadcast({ type: 'settings' });
  if (changed.length) audit('settings', { staff, detail: changed.join(', ') });
  return S();
});
route('POST', '/api/admin/upload', MGR, ({ body }) => {
  const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(String(body.data || ''));
  if (!m) throw err(400, 'Format gambar harus PNG/JPG/WEBP');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 3 * 1024 * 1024) throw err(400, 'Ukuran gambar maks 3MB');
  const name = `${randToken(8)}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  return { url: `/uploads/${name}` };
});
route('GET', '/api/admin/table-links', MGR, ({ req }) => {
  const base = baseUrl(req);
  return { base, takeaway: `${base}/order/`, tables: all('SELECT * FROM dining_tables WHERE active = 1 ORDER BY id').map((t) => ({ ...t, url: `${base}/order/?t=${t.token}` })) };
});
route('GET', '/api/admin/shifts', MGR, () => all('SELECT sh.*, s.name AS staff_name FROM shifts sh LEFT JOIN staff s ON s.id = sh.staff_id ORDER BY sh.id DESC LIMIT 60'));

// ---------- reports
route('GET', '/api/admin/reports', MGR, ({ query }) => {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const from = re.test(query.from || '') ? query.from : localDate();
  const to = re.test(query.to || '') ? query.to : from;
  const W = `payment_status = 'paid' AND substr(paid_at,1,10) BETWEEN ? AND ?`;
  const summary = one(`SELECT COUNT(*) AS transactions, COALESCE(SUM(total),0) AS net, COALESCE(SUM(subtotal),0) AS gross,
    COALESCE(SUM(discount + promo_discount + points_discount),0) AS discount, COALESCE(SUM(promo_discount),0) AS promo,
    COALESCE(SUM(points_discount),0) AS points, COALESCE(SUM(tip),0) AS tips, COALESCE(SUM(delivery_fee),0) AS delivery, COALESCE(SUM(tax),0) AS tax, COALESCE(SUM(service),0) AS service FROM orders WHERE ${W}`, from, to);
  summary.cogs = one(`SELECT COALESCE(SUM(i.cost * i.qty),0) c FROM order_items i JOIN orders o ON o.id = i.order_id WHERE ${W.replace(/payment_status|paid_at/g, (m) => 'o.' + m)}`, from, to).c;
  summary.profit = summary.gross - summary.discount - summary.cogs;
  summary.avg = summary.transactions ? Math.round(summary.net / summary.transactions) : 0;
  summary.items_sold = one(`SELECT COALESCE(SUM(i.qty),0) n FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.payment_status='paid' AND substr(o.paid_at,1,10) BETWEEN ? AND ?`, from, to).n;
  const refunds = one(`SELECT COUNT(*) n, COALESCE(SUM(total),0) total FROM orders WHERE payment_status='refunded' AND substr(paid_at,1,10) BETWEEN ? AND ?`, from, to);
  const cancelled = one(`SELECT COUNT(*) n, COALESCE(SUM(total),0) total FROM orders WHERE status='cancelled' AND payment_status='unpaid' AND substr(created_at,1,10) BETWEEN ? AND ?`, from, to);
  const by_item = all(`SELECT i.name, SUM(i.qty) qty, SUM(i.subtotal) revenue, SUM(i.cost*i.qty) cogs FROM order_items i JOIN orders o ON o.id = i.order_id
    WHERE o.payment_status='paid' AND substr(o.paid_at,1,10) BETWEEN ? AND ? GROUP BY i.name ORDER BY qty DESC`, from, to);
  const by_category = all(`SELECT COALESCE(c.name,'Tanpa kategori') name, SUM(i.qty) qty, SUM(i.subtotal) revenue FROM order_items i JOIN orders o ON o.id = i.order_id
    LEFT JOIN products p ON p.id = i.product_id LEFT JOIN categories c ON c.id = p.category_id
    WHERE o.payment_status='paid' AND substr(o.paid_at,1,10) BETWEEN ? AND ? GROUP BY c.name ORDER BY revenue DESC`, from, to);
  const by_hour = all(`SELECT CAST(substr(paid_at,12,2) AS INTEGER) hour, COUNT(*) n, SUM(total) total FROM orders WHERE ${W} GROUP BY hour ORDER BY hour`, from, to);
  const by_day = all(`SELECT substr(paid_at,1,10) day, COUNT(*) n, SUM(total) total FROM orders WHERE ${W} GROUP BY day ORDER BY day`, from, to);
  const by_type = all(`SELECT type, source, COUNT(*) n, SUM(total) total FROM orders WHERE ${W} GROUP BY type, source`, from, to);
  const by_staff = all(`SELECT COALESCE(s.name,'-') name, COUNT(*) n, SUM(o.total) total FROM orders o LEFT JOIN staff s ON s.id = o.cashier_id
    WHERE o.payment_status='paid' AND substr(o.paid_at,1,10) BETWEEN ? AND ? GROUP BY s.name ORDER BY total DESC`, from, to);
  const pm = {};
  for (const o of all(`SELECT payments, total FROM orders WHERE ${W}`, from, to)) {
    const pays = parseJSON(o.payments, []); let nonCash = 0;
    for (const p of pays) if (p.method !== 'Tunai') { nonCash += p.amount; pm[p.method] = (pm[p.method] || 0) + p.amount; }
    if (o.total - nonCash > 0) pm.Tunai = (pm.Tunai || 0) + (o.total - nonCash);
  }
  const by_payment = Object.entries(pm).map(([method, total]) => ({ method, total })).sort((a, b) => b.total - a.total);
  const low_stock = all('SELECT id, name, stock FROM products WHERE active = 1 AND track_stock = 1 AND stock <= 5 ORDER BY stock');
  return { from, to, summary, refunds, cancelled, by_item, by_category, by_hour, by_day, by_type, by_staff, by_payment, low_stock };
});
route('GET', '/api/admin/transactions', MGR, ({ query }) => {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const from = re.test(query.from || '') ? query.from : localDate();
  const to = re.test(query.to || '') ? query.to : from;
  return hydrate(all(`SELECT * FROM orders WHERE payment_status != 'unpaid' AND substr(paid_at,1,10) BETWEEN ? AND ? ORDER BY id DESC LIMIT 2000`, from, to));
});

// ---------- QR
route('GET', '/api/qr', null, async ({ query, res }) => {
  if (!QRCode) throw err(501, 'Modul qrcode belum terpasang. Jalankan: npm install');
  const svg = await QRCode.toString(str(query.text, 500) || 'https://example.com', { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' });
  res.end(svg);
  return undefined;
});
route('GET', '/api/info', null, ({ req }) => ({ base: baseUrl(req), lan: lanIPs().map((ip) => `http://${ip}:${PORT}`),
  https: hasCert() ? lanIPs().map((ip) => `https://${ip}:${HTTPS_PORT}`) : [], secure: reqProto(req) === 'https', push: !!webpush, version: APP_VERSION, cloud: BEHIND_PROXY }));
route('GET', '/api/health', null, () => ({ ok: true, version: APP_VERSION, uptime: Math.round(process.uptime()), setup_done: S().setup_done === '1' }));

// ============================================================ MODUL FITUR (inventori, promo, waitlist, printer, kas, audit, backup)
// ---------- akun saya: ganti PIN & perangkat yang login
route('GET', '/api/auth/sessions', STAFF, ({ staff }) => all('SELECT token, created_at, last_seen, ua, ip FROM sessions WHERE staff_id = ? ORDER BY last_seen DESC', staff.id)
  .map((x) => ({ id: crypto.createHash('sha256').update(x.token).digest('hex').slice(0, 12), current: x.token === staff.token, created_at: x.created_at, last_seen: x.last_seen, ua: x.ua, ip: x.ip })));
route('POST', '/api/auth/sessions/revoke', STAFF, ({ body, staff }) => {
  const list = all('SELECT token FROM sessions WHERE staff_id = ?', staff.id);
  let n = 0;
  for (const x of list) {
    const id = crypto.createHash('sha256').update(x.token).digest('hex').slice(0, 12);
    if (x.token !== staff.token && (body.all || id === body.id)) { run('DELETE FROM sessions WHERE token = ?', x.token); n++; }
  }
  audit('logout_devices', { staff, detail: `${n} perangkat dikeluarkan` });
  return { revoked: n };
});
route('POST', '/api/auth/pin', STAFF, ({ body, staff, req }) => {
  const s = one('SELECT * FROM staff WHERE id = ?', staff.id);
  if (s.pin_hash !== hashPin(str(body.old_pin, 6))) throw err(400, 'PIN lama salah');
  const np = str(body.new_pin, 6);
  if (!/^\d{4,6}$/.test(np)) throw err(400, 'PIN baru harus 4–6 digit angka');
  if (['1111', '2222', '0000', '1234', '123456'].includes(np)) throw err(400, 'PIN terlalu mudah ditebak');
  const ex = one('SELECT id FROM staff WHERE pin_hash = ? AND active = 1 AND id != ?', hashPin(np), s.id);
  if (ex) throw err(400, 'PIN sudah dipakai staf lain, pilih yang lain');
  run('UPDATE staff SET pin_hash = ? WHERE id = ?', hashPin(np), s.id);
  run('DELETE FROM sessions WHERE staff_id = ? AND token != ?', s.id, staff.token); // keluarkan perangkat lain
  audit('pin_change', { staff, detail: 'PIN diganti · perangkat lain dikeluarkan' });
  return { ok: true };
});
route('POST', '/api/admin/staff/:id/logout-all', MGR, ({ params, staff }) => {
  const r = run('DELETE FROM sessions WHERE staff_id = ?', int(params.id));
  audit('logout_devices', { staff, detail: `Staf #${int(params.id)}: ${r.changes} perangkat dikeluarkan` });
  return { revoked: r.changes };
});
route('GET', '/api/admin/system', MGR, ({ req }) => {
  const size = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
  const dirSize = (d) => { try { return fs.readdirSync(d).reduce((a, f) => a + size(path.join(d, f)), 0); } catch { return 0; } };
  const bdir = path.join(DATA_DIR, 'backups');
  const backups = (() => { try { return fs.readdirSync(bdir).filter((f) => f.endsWith('.db')).sort(); } catch { return []; } })();
  const counts = Object.fromEntries(['orders', 'order_items', 'products', 'customers', 'staff', 'audit_log'].map((t) => [t, one(`SELECT COUNT(*) n FROM ${t}`).n]));
  return {
    version: APP_VERSION, node: process.version, uptime: Math.round(process.uptime()), started_at: nowStr(new Date(Date.now() - process.uptime() * 1000)),
    platform: process.env.RAILWAY_ENVIRONMENT ? 'Railway' : process.env.RENDER ? 'Render' : process.env.FLY_APP_NAME ? 'Fly.io' : BEHIND_PROXY ? 'Cloud / proxy' : 'Lokal (' + os.hostname() + ')',
    https: reqProto(req) === 'https', base_url: baseUrl(req), data_dir: DATA_DIR,
    db_size: size(DB_FILE), wal_size: size(DB_FILE + '-wal'), uploads_size: dirSize(UPLOAD_DIR), backups_size: dirSize(bdir),
    backups: backups.length, last_backup: backups.length ? backups[backups.length - 1] : null, restore_pending: fs.existsSync(PENDING),
    realtime_clients: sseClients.size, push: !!webpush, push_devices: one('SELECT COUNT(*) n FROM push_subs').n,
    sessions: one('SELECT COUNT(*) n FROM sessions').n, memory_mb: Math.round(process.memoryUsage().rss / 1048576), counts,
  };
});
route('POST', '/api/admin/backups/upload', MGR, ({ body, staff }) => {
  if (staff.role !== 'owner') throw err(403, 'Hanya pemilik yang bisa memulihkan data');
  const m = /^data:[^;]*;base64,(.+)$/s.exec(String(body.data || ''));
  const buf = Buffer.from(m ? m[1] : String(body.data || ''), 'base64');
  if (buf.length < 4096 || buf.subarray(0, 15).toString() !== 'SQLite format 3') throw err(400, 'File bukan backup Effixia (.db) yang valid');
  const tmp = path.join(DATA_DIR, 'upload-check.db');
  fs.writeFileSync(tmp, buf);
  try {
    const t = new DatabaseSync(tmp, { readOnly: true });
    const ic = t.prepare('PRAGMA integrity_check').get();
    const tables = new Set(t.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((x) => x.name));
    const setup = tables.has('settings') ? t.prepare("SELECT value FROM settings WHERE key='store_name'").get()?.value : null;
    const orders = tables.has('orders') ? t.prepare('SELECT COUNT(*) n FROM orders').get().n : 0;
    t.close();
    if (Object.values(ic)[0] !== 'ok') throw err(400, 'File backup rusak (integrity check gagal)');
    if (!['settings', 'orders', 'products', 'staff'].every((x) => tables.has(x))) throw err(400, 'File ini bukan database Effixia');
    hooks.backupNow?.('preupload');
    fs.renameSync(tmp, PENDING);
    audit('restore', { staff, detail: `Upload backup "${setup}" (${orders} pesanan, ${Math.round(buf.length / 1024)} KB) — menunggu restart` });
    // di cloud: matikan proses agar platform menyalakan ulang & menerapkan restore
    const auto = BEHIND_PROXY;
    if (auto) setTimeout(() => { console.log('  ♻️  Restart untuk menerapkan restore…'); shutdown('RESTORE', 75); }, 1200);
    return { ok: true, store_name: setup, orders, auto_restart: auto };
  } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch { } throw e; }
}, { maxBody: 80 * 1024 * 1024 });
route('POST', '/api/admin/reset', MGR, ({ body, staff }) => {
  if (staff.role !== 'owner') throw err(403, 'Hanya pemilik yang bisa menghapus data');
  if (body.confirm !== 'HAPUS') throw err(400, 'Ketik HAPUS untuk konfirmasi');
  const mode = body.mode === 'all' ? 'all' : 'transactions';
  const name = hooks.backupNow?.('prereset');
  const TX = ['order_items', 'orders', 'shifts', 'cash_moves', 'waitlist', 'reservations', 'reviews', 'balance_moves', 'attendance', 'stock_moves'];
  const ALL = [...TX, 'recipes', 'promos', 'vouchers', 'customers', 'push_subs'];
  tx(() => {
    for (const t of mode === 'all' ? ALL : TX) run(`DELETE FROM ${t}`);
    if (mode === 'all') {
      run('UPDATE products SET active = 0'); run('DELETE FROM categories'); run('UPDATE ingredients SET active = 0');
      run("UPDATE staff SET active = 0 WHERE role != 'owner' AND name IN ('Kasir Demo', 'Dapur Demo')");
    } else {
      run('UPDATE customers SET points = 0, visits = 0, total_spent = 0, balance = 0, last_visit = NULL');
    }
  });
  audit('reset', { staff, detail: `Hapus ${mode === 'all' ? 'semua data demo' : 'semua transaksi'} · backup: ${name || '-'}` });
  broadcast({ type: 'catalog' }); broadcast({ type: 'order' });
  return { ok: true, backup: name };
});

require('./lib/features')({ db, q, one, all, run, tx, route, err, int, str, S, setSettings, broadcast, nowStr, localDate, randCode, randToken,
  hydrate, getOrder, audit, requireApproval, isMgrRole, currentShift, hashPin, pushToRoles, publicSettings, parseJSON, hooks, MGR, STAFF, DATA_DIR, baseUrl, clientIp });
// backup otomatis setiap versi aplikasi berubah (sebelum skema/perilaku baru dipakai)
if (S().setup_done === '1' && S().app_version !== APP_VERSION) {
  try { const n = hooks.backupNow?.('preupdate'); if (n) console.log(`  💾 Backup sebelum update ${S().app_version || 'lama'} → ${APP_VERSION}: ${n}`); } catch (e) { console.error('[backup]', e.message); }
  setSettings({ app_version: APP_VERSION });
} else if (S().setup_done !== '1') setSettings({ app_version: APP_VERSION });
require('./lib/features3')({ one, all, run, tx, route, err, int, str, S, broadcast, nowStr, localDate, randCode, randToken, hydrate, getOrder, audit,
  pushToRoles, pushToOrder, parseJSON, emitOrder, hooks, baseUrl, MGR, STAFF, clientIp: (r) => clientIp(r) });
require('./lib/features2')({ db, one, all, run, tx, route, err, int, str, S, setSettings, broadcast, nowStr, localDate, randCode, randToken,
  hydrate, getOrder, audit, requireApproval, isMgrRole, currentShift, hashPin, pushToRoles, parseJSON, emitOrder, recalcWithInput, MGR, STAFF, clientIp });

// ============================================================ HTTP SERVER
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg' };

const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.webmanifest']);
const staticCache = new Map();
function serveStatic(req, res, urlPath) {
  if (urlPath === '/favicon.ico') urlPath = '/favicon.svg';
  let base = PUBLIC_DIR; let rel = urlPath;
  if (urlPath.startsWith('/uploads/')) { base = UPLOAD_DIR; rel = urlPath.slice('/uploads'.length); }
  let file = path.normalize(path.join(base, decodeURIComponent(rel)));
  if (!file.startsWith(base)) { res.writeHead(403); return res.end(); }
  try { if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html'); }
  catch { if (!path.extname(file)) file += '.html'; }
  let st;
  try { st = fs.statSync(file); } catch { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404 — Halaman tidak ditemukan'); }
  const ext = path.extname(file).toLowerCase();
  const etag = `W/"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', ETag: etag,
    'Cache-Control': base === UPLOAD_DIR || urlPath.startsWith('/icons/') ? 'public, max-age=604800' : 'no-cache' };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
  const gz = COMPRESSIBLE.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  const key = file + etag + (gz ? ':gz' : '');
  let buf = staticCache.get(key);
  if (!buf) {
    try { buf = fs.readFileSync(file); } catch { res.writeHead(404); return res.end(); }
    if (gz) buf = zlib.gzipSync(buf, { level: 6 });
    if (buf.length < 2e6) { staticCache.set(key, buf); if (staticCache.size > 300) staticCache.delete(staticCache.keys().next().value); }
  }
  if (gz) { headers['Content-Encoding'] = 'gzip'; headers.Vary = 'Accept-Encoding'; }
  headers['Content-Length'] = buf.length;
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : buf);
}

// ---------- manifest PWA dinamis (nama toko ikut pengaturan)
const PWA_APPS = {
  pos: ['Kasir', '/pos/', '#f6f6fa'], order: [null, '/order/', '#ffffff'], kitchen: ['Dapur', '/kitchen/', '#121019'],
  queue: ['Antrian', '/queue/', '#0d0b14'], kiosk: ['Kiosk', '/kiosk/', '#ffffff'], admin: ['Back Office', '/admin/', '#f6f6fa'], waiter: ['Pelayan', '/waiter/', '#f6f6fa'], owner: ['Owner', '/owner/', '#f6f6fa'],
};
function serveManifest(res, app, query) {
  const a = PWA_APPS[app];
  if (!a) { res.writeHead(404); return res.end(); }
  const s = S();
  const t = app === 'order' && /^[A-Z0-9]{4,20}$/.test(query.get('t') || '') ? query.get('t') : '';
  const name = a[0] ? `${a[0]} · ${s.store_name}` : s.store_name;
  const m = {
    id: a[1] + (t ? '?t=' + t : ''), name, short_name: (a[0] || s.store_name).slice(0, 12), description: 'Effixia POS',
    start_url: a[1] + (t ? '?t=' + t : ''), scope: a[1], display: 'standalone', orientation: 'any',
    background_color: a[2], theme_color: app === 'kitchen' || app === 'queue' ? a[2] : s.theme_color, lang: 'id',
    icons: [192, 512].map((n) => ({ src: `/icons/${app}-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any maskable' })),
  };
  res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(JSON.stringify(m));
}

const CERT_DIR = path.join(DATA_DIR, 'certs');
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || 3443;
const hasCert = () => fs.existsSync(path.join(CERT_DIR, 'server.key')) && fs.existsSync(path.join(CERT_DIR, 'server.crt'));

const handler = async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self'; worker-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'");
  if (reqProto(req) === 'https' && BEHIND_PROXY) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const mm = /^\/manifest\/(\w+)\.webmanifest$/.exec(p);
  if (mm) return serveManifest(res, mm[1], url.searchParams);
  if (p === '/ca.crt') {
    const f = path.join(CERT_DIR, 'ca.crt');
    if (!fs.existsSync(f)) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Sertifikat belum dibuat. Jalankan: npm run cert'); }
    res.writeHead(200, { 'Content-Type': 'application/x-x509-ca-cert', 'Content-Disposition': 'attachment; filename="effixia-ca.crt"' });
    return res.end(fs.readFileSync(f));
  }
  const short = /^\/(r|m)\/([A-Za-z0-9]{6,16})$/.exec(p);
  if (short) { res.writeHead(302, { Location: `/${short[1]}/?${short[1] === 'r' ? 'c' : 't'}=${short[2]}` }); return res.end(); }
  if (p === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  if (p === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n');
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }
  if (!p.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    if (p.endsWith('.db') || p.includes('..')) { res.writeHead(403); return res.end(); }
    return serveStatic(req, res, p);
  }
  const send = (status, obj) => {
    let body = Buffer.from(JSON.stringify(obj));
    const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    if (body.length > 2048 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { body = zlib.gzipSync(body, { level: 5 }); h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding'; }
    h['Content-Length'] = body.length;
    res.writeHead(status, h); res.end(body);
  };
  try {
    const r = routes.find((x) => x.method === req.method && x.re.test(p));
    if (!r) throw err(404, 'Endpoint tidak ditemukan');
    const m = r.re.exec(p); const params = {};
    r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
    let body = {};
    if (req.method === 'POST' || req.method === 'PUT') {
      const chunks = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > r.maxBody) throw err(413, 'Data terlalu besar'); chunks.push(c); }
      const raw = Buffer.concat(chunks).toString('utf8');
      if (raw) { try { body = JSON.parse(raw); } catch { throw err(400, 'JSON tidak valid'); } }
      if (typeof body !== 'object' || body === null) body = {};
    }
    let staff = null;
    if (r.roles) {
      staff = authStaff(req);
      if (!staff) throw err(401, 'Sesi berakhir, silakan login lagi');
      if (Array.isArray(r.roles) && !r.roles.includes(staff.role)) throw err(403, 'Akses khusus pemilik / manajer');
    }
    const out = await r.handler({ req, res, params, body, staff, query: Object.fromEntries(url.searchParams) });
    if (out !== undefined && !res.headersSent) send(200, out);
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    if (!res.headersSent) send(e.status || 500, { error: e instanceof HttpError ? e.message : 'Terjadi kesalahan server', code: e.code || undefined });
  }
};

const server = http.createServer(handler);
let httpsServer = null;
if (hasCert()) {
  httpsServer = https.createServer({ key: fs.readFileSync(path.join(CERT_DIR, 'server.key')), cert: fs.readFileSync(path.join(CERT_DIR, 'server.crt')) }, handler);
  httpsServer.listen(HTTPS_PORT, '0.0.0.0');
}
server.listen(PORT, '0.0.0.0', () => {
  const lan = lanIPs();
  console.log('\n  ✦ Effixia POS berjalan');
  console.log(`  ➜ Lokal   : http://localhost:${PORT}`);
  for (const ip of lan) console.log(`  ➜ Jaringan: http://${ip}:${PORT}  (pakai ini di tablet/HP dalam WiFi yang sama)`);
  if (httpsServer) for (const ip of lan) console.log(`  🔒 HTTPS  : https://${ip}:${HTTPS_PORT}  (untuk install app + notifikasi + offline)`);
  else console.log('  💡 Jalankan "npm run cert" untuk mengaktifkan HTTPS (install app iPhone, notifikasi, offline)');
  const pub = process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : process.env.RENDER_EXTERNAL_URL || (process.env.FLY_APP_NAME ? `https://${process.env.FLY_APP_NAME}.fly.dev` : '');
  if (pub) console.log(`  🌐 Publik  : ${pub}`);
  if (S().setup_done !== '1' && SETUP_CODE) console.log(`  🔑 KODE SETUP: ${SETUP_CODE}   (masukkan saat setup toko pertama kali)`);
  console.log(`  💾 Data    : ${DATA_DIR}`);
  console.log('');
});

// ---- berhenti dengan aman (deploy ulang / restart): tutup koneksi & simpan database
let shuttingDown = false;
function shutdown(sig, code = 0) {
  if (shuttingDown) return; shuttingDown = true;
  console.log(`\n  ⏻ ${sig}: menutup server…`);
  for (const r of sseClients) { try { r.end(); } catch { } }
  server.close(); httpsServer?.close();
  try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); db.close(); } catch (e) { console.error(e.message); }
  setTimeout(() => process.exit(code), 300).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

module.exports = { server, httpsServer, db };
