'use strict';
/**
 * Effixia — modul fitur lanjutan:
 *  inventori bahan baku & resep · stok masuk/opname/waste · promo otomatis · layar pelanggan
 *  waiting list & reservasi · printer thermal jaringan (ESC/POS) · kas masuk/keluar & laba rugi
 *  log audit · backup otomatis & import/export produk
 */
const fs = require('fs');
const path = require('path');
const net = require('net');

module.exports = function features(ctx) {
  const { db, one, all, run, tx, route, err, int, str, S, broadcast, nowStr, localDate, randCode, hydrate, getOrder, audit,
    requireApproval, isMgrRole, currentShift, pushToRoles, publicSettings, parseJSON, hooks, MGR, STAFF, DATA_DIR, baseUrl } = ctx;
  const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const rx = { date: /^\d{4}-\d{2}-\d{2}$/, time: /^\d{2}:\d{2}$/ };
  const range = (q) => { const from = rx.date.test(q.from || '') ? q.from : localDate(); const to = rx.date.test(q.to || '') ? q.to : from; return [from, to]; };
  const limiter = new Map();
  const rateLimit = (req, key, max, ms = 60000) => {
    const k = key + ':' + ctx.clientIp(req); const now = Date.now();
    const h = (limiter.get(k) || []).filter((t) => now - t < ms);
    if (h.length >= max) throw err(429, 'Terlalu banyak permintaan. Coba lagi sebentar.');
    h.push(now); limiter.set(k, h);
  };

  // ==================================================================== INVENTORI
  function recalcProductCost(productId) {
    const rows = all('SELECT r.qty, i.cost_per_unit FROM recipes r JOIN ingredients i ON i.id = r.ingredient_id WHERE r.product_id = ?', productId);
    if (!rows.length) return;
    run('UPDATE products SET cost = ? WHERE id = ?', Math.round(rows.reduce((a, r) => a + r.qty * r.cost_per_unit, 0)), productId);
  }
  const recalcForIngredient = (ingId) => all('SELECT DISTINCT product_id FROM recipes WHERE ingredient_id = ?', ingId).forEach((r) => recalcProductCost(r.product_id));
  const move = (ingId, type, qty, { cost = 0, note = '', ref = '', staff = null } = {}) => {
    run('UPDATE ingredients SET stock = stock + ? WHERE id = ?', qty, ingId);
    run('INSERT INTO stock_moves (ingredient_id, type, qty, cost, note, ref, staff_id, created_at) VALUES (?,?,?,?,?,?,?,?)', ingId, type, qty, cost, str(note, 200), ref, staff?.id || null, nowStr());
  };
  const ingOut = (i) => ({ ...i, low: i.stock <= i.min_stock, value: Math.round(Math.max(0, i.stock) * i.cost_per_unit),
    used_by: one('SELECT COUNT(*) n FROM recipes WHERE ingredient_id = ?', i.id).n });

  route('GET', '/api/admin/ingredients', MGR, () => all('SELECT * FROM ingredients WHERE active = 1 ORDER BY name').map(ingOut));
  route('POST', '/api/admin/ingredients', MGR, ({ body, staff }) => {
    const name = str(body.name, 60); if (!name) throw err(400, 'Nama bahan wajib diisi');
    const r = run('INSERT INTO ingredients (name, unit, min_stock, cost_per_unit) VALUES (?,?,?,?)', name, str(body.unit, 12) || 'gr', Math.max(0, num(body.min_stock)), Math.max(0, num(body.cost_per_unit)));
    const id = Number(r.lastInsertRowid);
    if (num(body.stock) > 0) move(id, 'adjust', num(body.stock), { note: 'Stok awal', staff, cost: num(body.cost_per_unit) });
    return ingOut(one('SELECT * FROM ingredients WHERE id = ?', id));
  });
  route('PUT', '/api/admin/ingredients/:id', MGR, ({ body, params }) => {
    const id = int(params.id); const cur = one('SELECT * FROM ingredients WHERE id = ?', id);
    if (!cur) throw err(404, 'Bahan tidak ditemukan');
    run('UPDATE ingredients SET name = ?, unit = ?, min_stock = ?, cost_per_unit = ? WHERE id = ?', str(body.name ?? cur.name, 60) || cur.name, str(body.unit ?? cur.unit, 12),
      Math.max(0, num(body.min_stock, cur.min_stock)), Math.max(0, num(body.cost_per_unit, cur.cost_per_unit)), id);
    if (num(body.cost_per_unit, cur.cost_per_unit) !== cur.cost_per_unit) recalcForIngredient(id);
    broadcast({ type: 'catalog' });
    return ingOut(one('SELECT * FROM ingredients WHERE id = ?', id));
  });
  route('DELETE', '/api/admin/ingredients/:id', MGR, ({ params }) => {
    run('UPDATE ingredients SET active = 0 WHERE id = ?', int(params.id)); run('DELETE FROM recipes WHERE ingredient_id = ?', int(params.id));
    broadcast({ type: 'catalog' }); return { ok: true };
  });
  route('GET', '/api/admin/recipes/:pid', MGR, ({ params }) => all(`SELECT r.ingredient_id, r.qty, i.name, i.unit, i.cost_per_unit FROM recipes r
    JOIN ingredients i ON i.id = r.ingredient_id WHERE r.product_id = ? ORDER BY i.name`, int(params.pid)));
  route('PUT', '/api/admin/recipes/:pid', MGR, ({ params, body }) => {
    const pid = int(params.pid);
    if (!one('SELECT id FROM products WHERE id = ?', pid)) throw err(404, 'Produk tidak ditemukan');
    const items = (Array.isArray(body.items) ? body.items : []).filter((x) => int(x.ingredient_id) && num(x.qty) > 0).slice(0, 40);
    tx(() => {
      run('DELETE FROM recipes WHERE product_id = ?', pid);
      for (const x of items) {
        if (!one('SELECT id FROM ingredients WHERE id = ? AND active = 1', int(x.ingredient_id))) throw err(400, 'Bahan tidak ditemukan');
        run('INSERT OR REPLACE INTO recipes (product_id, ingredient_id, qty) VALUES (?,?,?)', pid, int(x.ingredient_id), num(x.qty));
      }
      recalcProductCost(pid);
    });
    broadcast({ type: 'catalog' });
    return { ok: true, cost: one('SELECT cost FROM products WHERE id = ?', pid).cost };
  });
  /** stok masuk (dipakai form Stok Masuk & penerimaan Purchase Order) */
  function stockIn(itemsIn, { supplier = '', note = '', staff = null, ref = '' } = {}) {
    const items = (Array.isArray(itemsIn) ? itemsIn : []).filter((x) => num(x.qty) > 0);
    if (!items.length) throw err(400, 'Isi minimal 1 bahan');
    let total = 0;
    tx(() => {
      for (const x of items) {
        const i = one('SELECT * FROM ingredients WHERE id = ? AND active = 1', int(x.ingredient_id));
        if (!i) throw err(400, 'Bahan tidak ditemukan');
        const qty = num(x.qty); const unitCost = Math.max(0, num(x.unit_cost, i.cost_per_unit));
        // harga rata-rata tertimbang
        const base = Math.max(0, i.stock);
        const avg = base + qty > 0 ? (base * i.cost_per_unit + qty * unitCost) / (base + qty) : unitCost;
        run('UPDATE ingredients SET cost_per_unit = ? WHERE id = ?', Math.round(avg * 100) / 100, i.id);
        move(i.id, 'purchase', qty, { cost: unitCost, note: [str(supplier, 60), str(note, 100)].filter(Boolean).join(' · '), staff, ref });
        recalcForIngredient(i.id);
        total += qty * unitCost;
      }
    });
    audit('stock_in', { staff, amount: total, detail: `${items.length} bahan${supplier ? ' dari ' + str(supplier, 60) : ''}${ref ? ' · ' + ref : ''}` });
    broadcast({ type: 'catalog' });
    return { ok: true, total: Math.round(total) };
  }
  hooks.stockIn = stockIn;
  route('POST', '/api/admin/stock/in', MGR, ({ body, staff }) => stockIn(body.items, { supplier: body.supplier, note: body.note, staff }));
  route('POST', '/api/admin/stock/opname', MGR, ({ body, staff }) => {
    const counts = (Array.isArray(body.counts) ? body.counts : []).filter((x) => x.actual !== '' && x.actual != null);
    let diffValue = 0; const changed = [];
    tx(() => {
      for (const x of counts) {
        const i = one('SELECT * FROM ingredients WHERE id = ? AND active = 1', int(x.ingredient_id));
        if (!i) continue;
        const d = Math.round((num(x.actual) - i.stock) * 1000) / 1000;
        if (!d) continue;
        move(i.id, 'adjust', d, { note: 'Stock opname' + (body.note ? ' · ' + str(body.note, 100) : ''), staff, cost: i.cost_per_unit });
        diffValue += d * i.cost_per_unit; changed.push(`${i.name} ${d > 0 ? '+' : ''}${d}${i.unit}`);
      }
    });
    if (changed.length) audit('stock_opname', { staff, amount: diffValue, detail: changed.join(', ').slice(0, 280) });
    broadcast({ type: 'catalog' });
    return { ok: true, adjusted: changed.length, value: Math.round(diffValue) };
  });
  route('POST', '/api/admin/stock/waste', MGR, ({ body, staff }) => {
    const i = one('SELECT * FROM ingredients WHERE id = ? AND active = 1', int(body.ingredient_id));
    if (!i || !(num(body.qty) > 0)) throw err(400, 'Data waste tidak valid');
    move(i.id, 'waste', -num(body.qty), { note: str(body.note, 120) || 'Waste / rusak', staff, cost: i.cost_per_unit });
    audit('stock_waste', { staff, amount: num(body.qty) * i.cost_per_unit, detail: `${i.name} ${num(body.qty)}${i.unit} · ${str(body.note, 100)}` });
    broadcast({ type: 'catalog' });
    return { ok: true };
  });
  route('GET', '/api/admin/stock/moves', MGR, ({ query }) => {
    const [from, to] = range({ from: query.from || localDate(new Date(Date.now() - 29 * 864e5)), to: query.to || localDate() });
    const ing = int(query.ingredient_id);
    return all(`SELECT m.*, i.name, i.unit, s.name AS staff_name FROM stock_moves m JOIN ingredients i ON i.id = m.ingredient_id LEFT JOIN staff s ON s.id = m.staff_id
      WHERE substr(m.created_at,1,10) BETWEEN ? AND ? ${ing ? 'AND m.ingredient_id = ' + ing : ''} ORDER BY m.id DESC LIMIT 1000`, from, to);
  });

  // ==================================================================== PROMO OTOMATIS
  const promoIn = (b, partial) => {
    const o = {};
    const set = (k, v) => { if (!partial || k in b) o[k] = v; };
    set('name', str(b.name, 60)); set('type', ['percent', 'amount', 'bxgy'].includes(b.type) ? b.type : 'percent');
    set('value', Math.max(0, int(b.value))); set('min_spend', Math.max(0, int(b.min_spend))); set('max_discount', Math.max(0, int(b.max_discount)));
    set('buy_qty', Math.max(1, int(b.buy_qty, 1))); set('free_qty', Math.max(1, int(b.free_qty, 1)));
    set('days', JSON.stringify((Array.isArray(b.days) ? b.days : []).map(Number).filter((d) => d >= 0 && d <= 6)));
    set('start_time', rx.time.test(b.start_time || '') ? b.start_time : ''); set('end_time', rx.time.test(b.end_time || '') ? b.end_time : '');
    set('start_date', rx.date.test(b.start_date || '') ? b.start_date : ''); set('end_date', rx.date.test(b.end_date || '') ? b.end_date : '');
    set('product_ids', JSON.stringify((Array.isArray(b.product_ids) ? b.product_ids : []).map(Number).filter(Boolean)));
    set('category_ids', JSON.stringify((Array.isArray(b.category_ids) ? b.category_ids : []).map(Number).filter(Boolean)));
    set('active', b.active === false || b.active === 0 ? 0 : 1);
    if (!partial && !o.name) throw err(400, 'Nama promo wajib diisi');
    if (o.type === 'percent' && o.value > 100) throw err(400, 'Persen maksimal 100');
    return o;
  };
  const promoOut = (p) => ({ ...p, days: parseJSON(p.days, []), product_ids: parseJSON(p.product_ids, []), category_ids: parseJSON(p.category_ids, []) });
  route('GET', '/api/admin/promos', MGR, () => all('SELECT * FROM promos ORDER BY active DESC, id DESC').map(promoOut));
  route('POST', '/api/admin/promos', MGR, ({ body, staff }) => {
    const o = promoIn(body); const k = Object.keys(o);
    const r = run(`INSERT INTO promos (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`, ...k.map((x) => o[x]));
    audit('promo', { staff, detail: 'Promo baru: ' + o.name }); broadcast({ type: 'catalog' });
    return promoOut(one('SELECT * FROM promos WHERE id = ?', Number(r.lastInsertRowid)));
  });
  route('PUT', '/api/admin/promos/:id', MGR, ({ body, params }) => {
    const o = promoIn(body, true); const k = Object.keys(o);
    if (k.length) run(`UPDATE promos SET ${k.map((x) => x + ' = ?').join(',')} WHERE id = ?`, ...k.map((x) => o[x]), int(params.id));
    broadcast({ type: 'catalog' });
    return promoOut(one('SELECT * FROM promos WHERE id = ?', int(params.id)));
  });
  route('DELETE', '/api/admin/promos/:id', MGR, ({ params }) => { run('DELETE FROM promos WHERE id = ?', int(params.id)); broadcast({ type: 'catalog' }); return { ok: true }; });

  // ==================================================================== LAYAR PELANGGAN
  route('POST', '/api/display', STAFF, ({ body }) => {
    const state = ['idle', 'cart', 'payment', 'thanks'].includes(body.state) ? body.state : 'idle';
    const d = body.data && typeof body.data === 'object' ? body.data : {};
    const items = (Array.isArray(d.items) ? d.items : []).slice(0, 60).map((i) => ({ name: str(i.name, 60), qty: int(i.qty), opts: str(i.opts, 120), total: int(i.total) }));
    broadcast({ type: 'display', terminal: str(body.terminal, 10) || '1', state,
      data: { items, subtotal: int(d.subtotal), discount: int(d.discount), service: int(d.service), tax: int(d.tax), total: int(d.total), method: str(d.method, 20),
        paid: int(d.paid), change: int(d.change), queue_label: str(d.queue_label, 10), customer: str(d.customer, 40), points_earned: int(d.points_earned), promo: str(d.promo, 60) } });
    return { ok: true };
  });
  route('GET', '/api/public/display-info', null, ({ req }) => {
    const s = S();
    return { settings: publicSettings(), qris_image: s.qris_image, order_url: baseUrl(req) + '/order/',
      promos: all('SELECT * FROM promos WHERE active = 1').map(promoOut) };
  });

  // ==================================================================== WAITING LIST & RESERVASI
  const wLabel = (n) => 'W' + String(n).padStart(3, '0');
  const wOut = (w) => w && ({ ...w, label: wLabel(w.number), table_name: w.table_id ? one('SELECT name FROM dining_tables WHERE id = ?', w.table_id)?.name : null });
  const position = (w) => (w.status === 'waiting' ? one(`SELECT COUNT(*) n FROM waitlist WHERE biz_date = ? AND status = 'waiting' AND number < ?`, w.biz_date, w.number).n : 0);
  function addWaitlist(b, source) {
    const name = str(b.name, 50); if (!name) throw err(400, 'Nama wajib diisi');
    const size = Math.max(1, Math.min(50, int(b.party_size, 2)));
    const n = one('SELECT COALESCE(MAX(number),0)+1 n FROM waitlist WHERE biz_date = ?', localDate()).n;
    const token = randCode(10);
    run('INSERT INTO waitlist (biz_date, number, name, phone, party_size, note, token, source, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      localDate(), n, name, str(b.phone, 20), size, str(b.note, 120), token, source, nowStr());
    broadcast({ type: 'waitlist' });
    pushToRoles(['waiter', 'cashier', 'owner', 'admin'], { title: `🧍 Waiting list ${wLabel(n)}`, body: `${name} · ${size} orang`, url: '/waiter/', tag: 'wl' });
    return one('SELECT * FROM waitlist WHERE token = ?', token);
  }
  route('POST', '/api/public/waitlist', null, ({ body, req }) => {
    if (S().waitlist_enabled !== '1') throw err(403, 'Waiting list sedang tidak aktif');
    rateLimit(req, 'wl', 4);
    const w = addWaitlist(body, 'self');
    return { token: w.token, label: wLabel(w.number), position: position(w) };
  });
  route('GET', '/api/public/waitlist/:token', null, ({ params }) => {
    const w = one('SELECT * FROM waitlist WHERE token = ?', str(params.token, 12));
    if (!w) throw err(404, 'Antrian tidak ditemukan');
    const o = wOut(w);
    return { label: o.label, name: o.name, party_size: o.party_size, status: o.status, position: position(w), table_name: o.table_name, called_at: o.called_at, created_at: o.created_at,
      waiting_total: one(`SELECT COUNT(*) n FROM waitlist WHERE biz_date = ? AND status = 'waiting'`, w.biz_date).n };
  });
  route('POST', '/api/public/waitlist/:token/cancel', null, ({ params }) => {
    run(`UPDATE waitlist SET status = 'cancelled' WHERE token = ? AND status IN ('waiting','called')`, str(params.token, 12));
    broadcast({ type: 'waitlist' }); return { ok: true };
  });
  route('GET', '/api/waitlist', STAFF, () => all(`SELECT * FROM waitlist WHERE biz_date = ? ORDER BY CASE status WHEN 'called' THEN 0 WHEN 'waiting' THEN 1 ELSE 2 END, number`, localDate()).map(wOut));
  route('POST', '/api/waitlist', STAFF, ({ body }) => wOut(addWaitlist(body, 'staff')));
  route('POST', '/api/waitlist/:id/:action', STAFF, ({ params, body }) => {
    const w = one('SELECT * FROM waitlist WHERE id = ?', int(params.id)); if (!w) throw err(404, 'Tidak ditemukan');
    const a = params.action;
    if (a === 'call') {
      const tid = int(body.table_id) || w.table_id || null;
      run(`UPDATE waitlist SET status = 'called', called_at = ?, table_id = ? WHERE id = ?`, nowStr(), tid, w.id);
      const t = tid ? one('SELECT name FROM dining_tables WHERE id = ?', tid)?.name : null;
      broadcast({ type: 'waitlist_call', label: wLabel(w.number), name: w.name.split(/\s+/)[0], table: t, token: w.token });
    } else if (a === 'seat') run(`UPDATE waitlist SET status = 'seated', seated_at = ?, table_id = COALESCE(?, table_id) WHERE id = ?`, nowStr(), int(body.table_id) || null, w.id);
    else if (['cancel', 'noshow'].includes(a)) run('UPDATE waitlist SET status = ? WHERE id = ?', a === 'cancel' ? 'cancelled' : 'noshow', w.id);
    else if (a === 'requeue') run(`UPDATE waitlist SET status = 'waiting', called_at = NULL WHERE id = ?`, w.id);
    else throw err(400, 'Aksi tidak dikenal');
    broadcast({ type: 'waitlist' });
    return wOut(one('SELECT * FROM waitlist WHERE id = ?', w.id));
  });

  const resIn = (b) => {
    const name = str(b.name, 50); if (!name) throw err(400, 'Nama wajib diisi');
    if (!rx.date.test(b.date || '') || !rx.time.test(b.time || '')) throw err(400, 'Tanggal & jam wajib diisi');
    return { name, phone: str(b.phone, 20), party_size: Math.max(1, Math.min(100, int(b.party_size, 2))), date: b.date, time: b.time, note: str(b.note, 200), table_id: int(b.table_id) || null };
  };
  const resOut = (r) => ({ ...r, table_name: r.table_id ? one('SELECT name FROM dining_tables WHERE id = ?', r.table_id)?.name : null });
  route('POST', '/api/public/reservations', null, ({ body, req }) => {
    if (S().reservation_enabled !== '1') throw err(403, 'Reservasi online sedang tidak aktif');
    rateLimit(req, 'res', 3);
    const r = resIn(body);
    if (r.date < localDate()) throw err(400, 'Tanggal reservasi sudah lewat');
    if (!str(body.phone)) throw err(400, 'No. WhatsApp wajib diisi untuk konfirmasi');
    const token = randCode(10);
    run('INSERT INTO reservations (name, phone, party_size, date, time, note, token, source, created_at) VALUES (?,?,?,?,?,?,?,?,?)', r.name, r.phone, r.party_size, r.date, r.time, r.note, token, 'self', nowStr());
    broadcast({ type: 'reservation' });
    pushToRoles(['owner', 'admin', 'cashier'], { title: '📅 Reservasi baru', body: `${r.name} · ${r.party_size} orang · ${r.date} ${r.time}`, url: '/pos/', tag: 'res' });
    return { token, ...r, status: 'booked' };
  });
  route('GET', '/api/public/reservations/:token', null, ({ params }) => {
    const r = one('SELECT name, party_size, date, time, status, note, table_id FROM reservations WHERE token = ?', str(params.token, 12));
    if (!r) throw err(404, 'Reservasi tidak ditemukan');
    return resOut(r);
  });
  route('GET', '/api/reservations', STAFF, ({ query }) => {
    const d = rx.date.test(query.date || '') ? query.date : localDate();
    const to = rx.date.test(query.to || '') ? query.to : d;
    return all('SELECT * FROM reservations WHERE date BETWEEN ? AND ? ORDER BY date, time', d, to).map(resOut);
  });
  route('POST', '/api/reservations', STAFF, ({ body }) => {
    const r = resIn(body);
    const x = run('INSERT INTO reservations (name, phone, party_size, date, time, note, table_id, token, created_at) VALUES (?,?,?,?,?,?,?,?,?)', r.name, r.phone, r.party_size, r.date, r.time, r.note, r.table_id, randCode(10), nowStr());
    broadcast({ type: 'reservation' });
    return resOut(one('SELECT * FROM reservations WHERE id = ?', Number(x.lastInsertRowid)));
  });
  route('PUT', '/api/reservations/:id', STAFF, ({ body, params }) => {
    const cur = one('SELECT * FROM reservations WHERE id = ?', int(params.id)); if (!cur) throw err(404, 'Tidak ditemukan');
    const status = ['booked', 'confirmed', 'arrived', 'cancelled', 'noshow'].includes(body.status) ? body.status : cur.status;
    const r = body.name ? resIn({ ...cur, ...body }) : cur;
    run('UPDATE reservations SET name=?, phone=?, party_size=?, date=?, time=?, note=?, table_id=?, status=? WHERE id=?', r.name, r.phone, r.party_size, r.date, r.time, r.note,
      'table_id' in body ? int(body.table_id) || null : cur.table_id, status, cur.id);
    broadcast({ type: 'reservation' });
    return resOut(one('SELECT * FROM reservations WHERE id = ?', cur.id));
  });

  // ==================================================================== PRINTER THERMAL (ESC/POS via jaringan :9100)
  const printers = () => { const l = parseJSON(S().printers, []); return Array.isArray(l) ? l.filter((p) => p && p.host) : []; };
  const ascii = (s) => String(s ?? '').normalize('NFKD').replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim();
  class Esc {
    constructor(width = 32) { this.w = width; this.parts = [Buffer.from([0x1b, 0x40])]; }
    raw(...b) { this.parts.push(Buffer.from(b)); return this; }
    text(s = '') { this.parts.push(Buffer.from(ascii(s) + '\n', 'ascii')); return this; }
    align(a) { return this.raw(0x1b, 0x61, { left: 0, center: 1, right: 2 }[a] || 0); }
    bold(on) { return this.raw(0x1b, 0x45, on ? 1 : 0); }
    size(n) { return this.raw(0x1d, 0x21, n === 2 ? 0x11 : n === 3 ? 0x22 : 0); }
    line(ch = '-') { return this.text(ch.repeat(this.w)); }
    lr(l, r) { l = ascii(l); r = ascii(r); const sp = this.w - l.length - r.length; return sp >= 1 ? this.text(l + ' '.repeat(sp) + r) : this.text(l).align('right').text(r).align('left'); }
    wrap(s, indent = '') { const words = ascii(s).split(' '); let cur = indent; for (const w of words) { if ((cur + w).length > this.w) { this.text(cur); cur = indent; } cur += (cur.trim() ? ' ' : '') + w; } if (cur.trim()) this.text(cur); return this; }
    feed(n = 3) { return this.raw(0x1b, 0x64, n); }
    cut() { return this.feed(4).raw(0x1d, 0x56, 0x42, 0x00); }
    beep() { return this.raw(0x1b, 0x42, 0x03, 0x02); }
    build() { return Buffer.concat(this.parts); }
  }
  const fmt = (n) => Math.round(n || 0).toLocaleString('id-ID');
  function sendTo(p, buf) {
    return new Promise((resolve, reject) => {
      const sock = net.connect({ host: p.host, port: int(p.port, 9100) || 9100 });
      const t = setTimeout(() => { sock.destroy(); reject(new Error(`Printer ${p.name || p.host} tidak merespons`)); }, 5000);
      sock.on('connect', () => sock.end(buf));
      sock.on('close', (hadErr) => { clearTimeout(t); if (!hadErr) resolve(true); });
      sock.on('error', (e) => { clearTimeout(t); reject(new Error(`Printer ${p.name || p.host}: ${e.code || e.message}`)); });
    });
  }
  const printerErr = (p, e) => { console.error('[printer]', e.message); broadcast({ type: 'printer_error', name: p.name || p.host, error: e.message }); };
  const widthOf = (p) => (String(p.width) === '80' ? 48 : 32);

  function kitchenTicket(o, items, p, batch) {
    const e = new Esc(widthOf(p));
    e.align('center').bold(true).text(p.name || 'DAPUR').size(3).text(o.queue_label || o.code).size(0).bold(false);
    e.text(`${o.table_name ? o.table_name + ' - ' : ''}${{ dine_in: 'Dine-in', take_away: 'Takeaway', delivery: 'Delivery' }[o.type] || o.type}`);
    if (batch > 1) e.bold(true).text(`*** TAMBAHAN #${batch - 1} ***`).bold(false);
    e.text(`${o.customer_name || ''} ${(o.sent_at || nowStr()).slice(11, 16)}`).align('left').line();
    for (const i of items) {
      e.size(2).bold(true).wrap(`${i.qty}x ${i.name}`).size(0).bold(false);
      if (i.options.length) e.wrap(i.options.map((x) => x.choice).join(', '), '   ');
      if (i.note) e.bold(true).wrap('>> ' + i.note, '   ').bold(false);
    }
    if (o.note && batch <= 1) e.line().bold(true).wrap('CATATAN: ' + o.note).bold(false);
    return e.line().beep().cut().build();
  }
  function receipt(o) {
    const s = S(); const p = printers().find((x) => x.role === 'receipt') || { width: s.paper_width };
    const e = new Esc(widthOf(p));
    e.align('center').bold(true).size(2).text(s.store_name).size(0).bold(false);
    if (s.address) e.wrap(s.address); if (s.phone) e.text(s.phone);
    e.line();
    if (o.queue_label) e.text('No. Antrian').size(3).bold(true).text(o.queue_label).size(0).bold(false).line();
    e.align('left').lr('No', o.code).lr('Waktu', (o.paid_at || o.created_at || '').slice(0, 16)).lr('Tipe', { dine_in: 'Dine-in', take_away: 'Takeaway', delivery: 'Delivery' }[o.type] || '');
    if (o.table_name) e.lr('Meja', o.table_name); if (o.customer_name) e.lr('Pelanggan', o.customer_name); if (o.cashier_name) e.lr('Kasir', o.cashier_name);
    e.line();
    for (const i of o.items) { e.wrap(i.name); if (i.options.length) e.wrap(i.options.map((x) => x.choice).join(', '), '  '); e.lr(`  ${i.qty} x ${fmt(i.unit_price)}`, fmt(i.subtotal)); }
    e.line().lr('Subtotal', fmt(o.subtotal));
    if (o.promo_discount) e.lr('Promo ' + (o.promo_name || ''), '-' + fmt(o.promo_discount));
    if (o.discount) e.lr('Diskon' + (o.voucher_code ? ' ' + o.voucher_code : ''), '-' + fmt(o.discount));
    if (o.points_discount) e.lr(`Tukar ${o.points_redeemed} poin`, '-' + fmt(o.points_discount));
    if (o.service) e.lr('Service', fmt(o.service)); if (o.tax) e.lr(s.tax_label || 'Pajak', fmt(o.tax));
    e.bold(true).size(0).lr('TOTAL', 'Rp ' + fmt(o.total)).bold(false);
    for (const x of o.payments || []) e.lr(x.method, fmt(x.amount));
    if (o.change_amount) e.lr('Kembali', fmt(o.change_amount));
    if (o.points_earned) e.lr('Poin didapat', '+' + o.points_earned);
    if (o.payment_status === 'unpaid') e.align('center').bold(true).text('BELUM DIBAYAR').bold(false);
    return e.line().align('center').wrap(s.receipt_footer || 'Terima kasih!').text('Powered by Effixia POS').cut().raw(0x1b, 0x70, 0x00, 0x19, 0xfa).build(); // + buka laci kas
  }
  hooks.onKitchenTicket = (orderId, itemIds, batch) => {
    const kps = printers().filter((p) => p.role === 'kitchen' && p.auto !== false);
    if (!kps.length) return;
    const o = getOrder(orderId); if (!o) return;
    const items = o.items.filter((i) => itemIds.includes(i.id));
    for (const p of kps) {
      const st = Array.isArray(p.stations) && p.stations.length ? p.stations : ['kitchen', 'bar'];
      const mine = items.filter((i) => st.includes(i.station));
      if (mine.length) sendTo(p, kitchenTicket(o, mine, p, batch)).catch((e) => printerErr(p, e));
    }
  };
  route('GET', '/api/print/status', STAFF, () => ({ receipt: printers().some((p) => p.role === 'receipt'), kitchen: printers().filter((p) => p.role === 'kitchen').length }));
  route('POST', '/api/print/receipt/:id', STAFF, async ({ params }) => {
    const p = printers().find((x) => x.role === 'receipt');
    if (!p) throw err(400, 'Belum ada printer struk', 'no_printer');
    const o = getOrder(int(params.id)); if (!o) throw err(404, 'Pesanan tidak ditemukan');
    await sendTo(p, receipt(o)).catch((e) => { throw err(502, e.message); });
    return { ok: true };
  });
  route('POST', '/api/print/kitchen/:id', STAFF, async ({ params }) => {
    const o = getOrder(int(params.id)); if (!o) throw err(404, 'Pesanan tidak ditemukan');
    const kps = printers().filter((p) => p.role === 'kitchen');
    if (!kps.length) throw err(400, 'Belum ada printer dapur', 'no_printer');
    for (const p of kps) {
      const st = Array.isArray(p.stations) && p.stations.length ? p.stations : ['kitchen', 'bar'];
      const mine = o.items.filter((i) => i.sent && st.includes(i.station));
      if (mine.length) await sendTo(p, kitchenTicket(o, mine, p, 1)).catch((e) => { throw err(502, e.message); });
    }
    return { ok: true };
  });
  route('POST', '/api/admin/printers/test', MGR, async ({ body }) => {
    const p = { name: str(body.name, 40), host: str(body.host, 60), port: int(body.port, 9100), width: body.width };
    if (!p.host) throw err(400, 'Alamat IP printer wajib diisi');
    const e = new Esc(widthOf(p)).align('center').bold(true).size(2).text('TES PRINTER').size(0).bold(false).text(S().store_name).text(p.name || p.host).line()
      .align('left').lr('Kiri', 'Kanan').text('1234567890'.repeat(5).slice(0, widthOf(p))).text(nowStr()).align('center').text('Printer siap dipakai :)').cut();
    await sendTo(p, e.build()).catch((x) => { throw err(502, x.message); });
    return { ok: true };
  });

  // ==================================================================== KAS MASUK / KELUAR & LABA RUGI
  route('POST', '/api/shifts/cash', STAFF, ({ body, staff }) => {
    const sh = currentShift(); if (!sh) throw err(400, 'Buka shift dulu');
    const type = body.type === 'in' ? 'in' : 'out';
    const amount = Math.max(0, int(body.amount)); if (!amount) throw err(400, 'Nominal wajib diisi');
    const ap = type === 'out' ? requireApproval({ staff, approval_pin: body.approval_pin }, 'kas keluar') : staff;
    const category = str(body.category, 40) || (type === 'in' ? 'Lainnya' : 'Operasional');
    run('INSERT INTO cash_moves (shift_id, type, amount, category, note, staff_id, created_at) VALUES (?,?,?,?,?,?,?)', sh.id, type, amount, category, str(body.note, 150), staff.id, nowStr());
    audit(type === 'in' ? 'cash_in' : 'cash_out', { staff, approver: ap, amount, detail: `${category}${body.note ? ' · ' + str(body.note, 100) : ''}` });
    return { ok: true };
  });
  route('GET', '/api/admin/pnl', MGR, ({ query }) => {
    const [from, to] = range(query);
    const W = `payment_status = 'paid' AND substr(paid_at,1,10) BETWEEN ? AND ?`;
    const s = one(`SELECT COALESCE(SUM(total),0) total, COALESCE(SUM(tax),0) tax, COALESCE(SUM(service),0) service, COALESCE(SUM(subtotal),0) gross,
      COALESCE(SUM(discount + promo_discount + points_discount),0) disc, COUNT(*) n FROM orders WHERE ${W}`, from, to);
    const cogs = one(`SELECT COALESCE(SUM(i.cost * i.qty),0) c FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.payment_status='paid' AND substr(o.paid_at,1,10) BETWEEN ? AND ?`, from, to).c;
    const cash = all(`SELECT type, category, SUM(amount) total, COUNT(*) n FROM cash_moves WHERE substr(created_at,1,10) BETWEEN ? AND ? GROUP BY type, category ORDER BY total DESC`, from, to);
    const NON_EXPENSE = ['Setoran bank', 'Setoran Bank', 'Ambil owner', 'Prive'];
    const expenses = cash.filter((c) => c.type === 'out' && !NON_EXPENSE.includes(c.category));
    const otherIncome = cash.filter((c) => c.type === 'in' && !['Tambah modal', 'Modal', 'Top-up saldo'].includes(c.category));
    const waste = one(`SELECT COALESCE(SUM(-qty * cost),0) v FROM stock_moves WHERE type = 'waste' AND substr(created_at,1,10) BETWEEN ? AND ?`, from, to).v;
    const revenue = s.total - s.tax; // pajak bukan pendapatan (disetor ke pemda)
    const gross_profit = revenue - cogs;
    const opex = expenses.reduce((a, c) => a + c.total, 0) + Math.round(waste);
    const other = otherIncome.reduce((a, c) => a + c.total, 0);
    return { from, to, transactions: s.n, gross_sales: s.gross, discounts: s.disc, service: s.service, revenue, tax: s.tax, cogs, gross_profit,
      gross_margin: revenue ? Math.round((gross_profit / revenue) * 1000) / 10 : 0, expenses, waste: Math.round(waste), opex, other_income: otherIncome, other,
      net_profit: gross_profit - opex + other, cash_moves: cash };
  });

  // ==================================================================== LOG AUDIT
  const ACTION_LABEL = { void_item: 'Void item', cancel: 'Batal pesanan', refund: 'Refund', discount: 'Diskon manual', points_redeem: 'Tukar poin',
    shift_close: 'Tutup shift', cash_in: 'Kas masuk', cash_out: 'Kas keluar', settings: 'Ubah pengaturan', price_change: 'Ubah harga', stock_in: 'Stok masuk',
    stock_opname: 'Stock opname', stock_waste: 'Waste', promo: 'Promo', backup: 'Backup', restore: 'Restore', import: 'Import produk',
    login_failed: 'Login gagal', pin_change: 'Ganti PIN', logout_devices: 'Keluarkan perangkat', reset: 'Hapus data', split: 'Split bill', merge: 'Gabung bill',
    move_table: 'Pindah meja', custom_item: 'Item custom', item_discount: 'Diskon item', topup: 'Top-up saldo' };
  route('GET', '/api/admin/audit', MGR, ({ query }) => {
    const [from, to] = range(query);
    const act = str(query.action, 30);
    return all(`SELECT a.*, s.name staff_name, ap.name approver_name, o.code order_code FROM audit_log a LEFT JOIN staff s ON s.id = a.staff_id
      LEFT JOIN staff ap ON ap.id = a.approver_id LEFT JOIN orders o ON o.id = a.order_id
      WHERE substr(a.created_at,1,10) BETWEEN ? AND ? ${act ? 'AND a.action = ?' : ''} ORDER BY a.id DESC LIMIT 1000`, ...(act ? [from, to, act] : [from, to]))
      .map((a) => ({ ...a, label: ACTION_LABEL[a.action] || a.action }));
  });
  route('POST', '/api/approval/check', STAFF, ({ body, staff }) => {
    const a = requireApproval({ staff, approval_pin: body.pin, force: true }, 'aksi ini');
    return { ok: true, approver: a.name };
  });

  // ==================================================================== BACKUP & IMPORT/EXPORT
  const BACKUP_DIR = path.join(DATA_DIR, 'backups');
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const z2 = (n) => String(n).padStart(2, '0');
  function backupNow(tag = 'auto') {
    const d = new Date();
    const stamp = `${d.getFullYear()}${z2(d.getMonth() + 1)}${z2(d.getDate())}-${z2(d.getHours())}${z2(d.getMinutes())}${z2(d.getSeconds())}`;
    let name = `effixia-${stamp}-${tag}.db`;
    // dua backup dalam detik yang sama (mis. klik ganda) → beri nomor supaya tidak bentrok
    for (let n = 2; fs.existsSync(path.join(BACKUP_DIR, name)); n++) name = `effixia-${stamp}-${n}-${tag}.db`;
    db.exec(`VACUUM INTO '${path.join(BACKUP_DIR, name).replace(/'/g, "''")}'`);
    const keep = Math.max(3, int(S().backup_keep, 14));
    const files = fs.readdirSync(BACKUP_DIR).filter((f) => /^effixia-.*-auto\.db$/.test(f)).sort();
    for (const f of files.slice(0, Math.max(0, files.length - keep))) fs.rmSync(path.join(BACKUP_DIR, f), { force: true });
    return name;
  }
  const listBackups = () => fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.db')).sort().reverse()
    .map((f) => { const st = fs.statSync(path.join(BACKUP_DIR, f)); return { name: f, size: st.size, created_at: nowStr(st.mtime) }; });
  const dailyBackup = () => {
    const today = localDate().replace(/-/g, '');
    if (!fs.readdirSync(BACKUP_DIR).some((f) => f.startsWith(`effixia-${today}`) && f.endsWith('-auto.db'))) {
      try { backupNow('auto'); } catch (e) { console.error('[backup]', e.message); }
    }
  };
  if (S().setup_done === '1') setTimeout(dailyBackup, 5000);
  setInterval(dailyBackup, 3600e3).unref();

  const safeName = (n) => { const f = path.basename(String(n || '')); if (!/^effixia-[\w-]+\.db$/.test(f) || !fs.existsSync(path.join(BACKUP_DIR, f))) throw err(404, 'File backup tidak ditemukan'); return f; };
  route('GET', '/api/admin/backups', MGR, () => listBackups());
  route('POST', '/api/admin/backups', MGR, ({ staff }) => { const n = backupNow('manual'); audit('backup', { staff, detail: n }); return { name: n }; });
  route('GET', '/api/admin/backups/:name/download', MGR, ({ params, res }) => {
    const f = safeName(params.name);
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${f}"` });
    fs.createReadStream(path.join(BACKUP_DIR, f)).pipe(res);
    return undefined;
  });
  route('POST', '/api/admin/backups/:name/restore', MGR, ({ params, staff }) => {
    if (staff.role !== 'owner') throw err(403, 'Restore hanya bisa dilakukan pemilik');
    const f = safeName(params.name);
    backupNow('pre-restore');
    fs.copyFileSync(path.join(BACKUP_DIR, f), path.join(DATA_DIR, 'restore-pending.db'));
    audit('restore', { staff, detail: f + ' (menunggu restart)' });
    return { ok: true, message: 'Restore dijadwalkan. Restart server (npm start) untuk menerapkan.' };
  });

  const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  route('GET', '/api/admin/export/products', MGR, () => {
    const rows = all(`SELECT p.*, c.name AS category FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.active = 1 ORDER BY c.sort, p.sort, p.id`);
    const head = ['nama', 'kategori', 'harga', 'hpp', 'sku', 'station', 'deskripsi', 'emoji', 'lacak_stok', 'stok', 'tersedia'];
    const csv = [head, ...rows.map((p) => [p.name, p.category || '', p.price, p.cost, p.sku, p.station, p.description, p.emoji, p.track_stock, p.stock, p.available])].map((r) => r.map(csvCell).join(',')).join('\n');
    return { csv: '﻿' + csv, count: rows.length };
  });
  function parseCSV(text) {
    const rows = []; let row = []; let cell = ''; let q = false;
    const t = String(text || '').replace(/^﻿/, '');
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
      else if (c === '"') q = true; else if (c === ',' || c === ';') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((x) => x.trim()));
  }
  route('POST', '/api/admin/import/products', MGR, ({ body, staff }) => {
    const rows = parseCSV(body.csv);
    if (rows.length < 2) throw err(400, 'CSV kosong. Baris pertama harus header: nama,kategori,harga,...');
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (r, ...names) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0) return (r[i] ?? '').trim(); } return ''; };
    if (head.indexOf('nama') < 0 && head.indexOf('name') < 0) throw err(400, 'Kolom "nama" tidak ditemukan');
    let created = 0; let updated = 0; const errors = [];
    tx(() => {
      rows.slice(1, 2001).forEach((r, idx) => {
        const name = str(col(r, 'nama', 'name'), 80); if (!name) return;
        const price = int(String(col(r, 'harga', 'price')).replace(/[^\d]/g, ''));
        if (!price && price !== 0) { errors.push(`Baris ${idx + 2}: harga kosong`); return; }
        let catId = null; const catName = str(col(r, 'kategori', 'category'), 40);
        if (catName) {
          const c = one('SELECT id FROM categories WHERE lower(name) = lower(?)', catName);
          catId = c ? c.id : Number(run('INSERT INTO categories (name, icon, sort) VALUES (?,?,?)', catName, '🍽️', 99).lastInsertRowid);
        }
        const station = ['kitchen', 'bar', 'none'].includes(col(r, 'station')) ? col(r, 'station') : 'kitchen';
        const data = { name, category_id: catId, price, cost: int(String(col(r, 'hpp', 'cost')).replace(/[^\d]/g, '')), sku: str(col(r, 'sku'), 40), station,
          description: str(col(r, 'deskripsi', 'description'), 300), emoji: str(col(r, 'emoji'), 8) || '🍽️', track_stock: col(r, 'lacak_stok') === '1' ? 1 : 0,
          stock: int(col(r, 'stok', 'stock')), available: col(r, 'tersedia') === '0' ? 0 : 1 };
        const ex = one('SELECT id FROM products WHERE lower(name) = lower(?) AND active = 1', name);
        const k = Object.keys(data);
        if (ex) { run(`UPDATE products SET ${k.map((x) => x + ' = ?').join(',')} WHERE id = ?`, ...k.map((x) => data[x]), ex.id); recalcProductCost(ex.id); updated++; }
        else { run(`INSERT INTO products (${k.join(',')}, created_at) VALUES (${k.map(() => '?').join(',')}, ?)`, ...k.map((x) => data[x]), nowStr()); created++; }
      });
    });
    audit('import', { staff, detail: `${created} baru, ${updated} diperbarui` });
    broadcast({ type: 'catalog' });
    return { created, updated, errors };
  });

  hooks.backupNow = backupNow;
  return { backupNow, printers, receipt, kitchenTicket };
};
