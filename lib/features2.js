'use strict';
/**
 * Effixia — modul fitur 2:
 *  split bill per item · gabung bill · pindah meja · saldo member (top-up & bayar) · absensi staf
 *  ulasan pelanggan · mode kiosk · analitik lanjutan (SLA dapur, jam sibuk, menu engineering, retensi)
 *  ringkasan harian otomatis ke owner
 */
module.exports = function features2(ctx) {
  const { one, all, run, tx, route, err, int, str, S, setSettings, broadcast, nowStr, localDate, randCode, randToken,
    getOrder, audit, currentShift, hashPin, pushToRoles, parseJSON, emitOrder, recalcWithInput, MGR, STAFF } = ctx;
  const rx = /^\d{4}-\d{2}-\d{2}$/;
  const range = (q) => { const from = rx.test(q.from || '') ? q.from : localDate(); const to = rx.test(q.to || '') ? q.to : from; return [from, to]; };
  const limiter = new Map();
  const rateLimit = (req, key, max, ms = 60000) => {
    const k = key + ':' + req.socket.remoteAddress; const now = Date.now();
    const h = (limiter.get(k) || []).filter((t) => now - t < ms);
    if (h.length >= max) throw err(429, 'Terlalu banyak percobaan. Coba lagi sebentar.');
    h.push(now); limiter.set(k, h);
  };
  const ts = (s) => (s ? new Date(s.replace(' ', 'T')).getTime() : 0);
  const rp = (n) => 'Rp' + Math.round(n || 0).toLocaleString('id-ID');
  const openOrder = (id) => {
    const o = one('SELECT * FROM orders WHERE id = ?', id);
    if (!o) throw err(404, 'Pesanan tidak ditemukan');
    if (o.payment_status !== 'unpaid' || ['cancelled', 'completed', 'merged'].includes(o.status)) throw err(400, `Pesanan #${o.code} sudah ditutup`);
    return o;
  };
  /** input diskon/voucher/poin dari pesanan yang ada, untuk hitung ulang total */
  const inputOf = (o) => ({ discount_type: o.discount_type === 'voucher' ? '' : o.discount_type, discount_value: o.discount_value, voucher_code: o.voucher_code,
    points_redeem: o.points_redeemed, customer_phone: o.customer_phone });
  const safeRecalc = (o) => { try { recalcWithInput(o.id, inputOf(o)); } catch { recalcWithInput(o.id, { customer_phone: o.customer_phone }); } };

  // ==================================================================== SPLIT / GABUNG / PINDAH MEJA
  route('POST', '/api/orders/:id/split', STAFF, ({ params, body, staff }) => {
    const src = openOrder(int(params.id));
    const items = all('SELECT * FROM order_items WHERE order_id = ?', src.id);
    const sel = (Array.isArray(body.items) ? body.items : []).map((x) => ({ item: items.find((i) => i.id === int(x.item_id)), qty: int(x.qty) })).filter((x) => x.item && x.qty > 0);
    if (!sel.length) throw err(400, 'Pilih item yang dipisah');
    for (const x of sel) if (x.qty > x.item.qty) throw err(400, `Qty ${x.item.name} melebihi pesanan`);
    const moved = sel.reduce((a, x) => a + x.qty, 0);
    if (moved >= items.reduce((a, i) => a + i.qty, 0)) throw err(400, 'Sisakan minimal 1 item di bill asal');
    const now = nowStr();
    const newId = tx(() => {
      const r = run(`INSERT INTO orders (code, biz_date, queue_no, source, type, table_id, customer_name, customer_phone, note, status, kitchen_status, batch,
        staff_id, created_at, sent_at, ready_at, served_at, updated_at, channel) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        randCode(), src.biz_date, src.queue_no, src.source, src.type, src.table_id, str(body.customer_name, 60) || src.customer_name, '', '', src.status,
        src.kitchen_status, src.batch, staff.id, src.created_at, src.sent_at, src.ready_at, src.served_at, now, src.channel || '');
      const nid = Number(r.lastInsertRowid);
      for (const { item, qty } of sel) {
        if (qty === item.qty) run('UPDATE order_items SET order_id = ? WHERE id = ?', nid, item.id);
        else {
          run('UPDATE order_items SET qty = qty - ?, subtotal = unit_price * (qty - ?) WHERE id = ?', qty, qty, item.id);
          run(`INSERT INTO order_items (order_id, product_id, name, unit_price, cost, qty, options, note, subtotal, station, sent, batch, category_id, disc_pct, orig_price, custom)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, nid, item.product_id, item.name, item.unit_price, item.cost, qty, item.options, item.note,
            item.unit_price * qty, item.station, item.sent, item.batch, item.category_id, item.disc_pct || 0, item.orig_price, item.custom || 0);
        }
      }
      safeRecalc(src);
      recalcWithInput(nid, {});
      return nid;
    });
    const created = getOrder(newId);
    audit('split', { staff, order_id: src.id, amount: created.total, detail: `Dipisah ke #${created.code}: ${sel.map((x) => `${x.qty}× ${x.item.name}`).join(', ')}` });
    emitOrder(src.id); emitOrder(newId);
    return { source: getOrder(src.id), created };
  });
  const KRANK = { queued: 0, preparing: 1, ready: 2, served: 3, none: 4 };
  route('POST', '/api/orders/:id/merge', STAFF, ({ params, body, staff }) => {
    const target = openOrder(int(params.id)); const from = openOrder(int(body.from_id));
    if (target.id === from.id) throw err(400, 'Pilih bill lain untuk digabung');
    tx(() => {
      run('UPDATE order_items SET order_id = ? WHERE order_id = ?', target.id, from.id);
      const ks = [target.kitchen_status, from.kitchen_status].sort((a, b) => KRANK[a] - KRANK[b])[0];
      const status = target.status === 'active' || from.status === 'active' ? 'active' : target.status;
      run(`UPDATE orders SET kitchen_status = ?, status = ?, batch = MAX(batch, ?), queue_no = COALESCE(queue_no, ?), sent_at = COALESCE(sent_at, ?), updated_at = ? WHERE id = ?`,
        ks, status, from.batch, from.queue_no, from.sent_at, nowStr(), target.id);
      run(`UPDATE orders SET status = 'merged', subtotal = 0, total = 0, cancel_reason = ?, closed_at = ?, updated_at = ? WHERE id = ?`, `Digabung ke #${target.code}`, nowStr(), nowStr(), from.id);
      safeRecalc(target);
    });
    audit('merge', { staff, order_id: target.id, amount: from.total, detail: `#${from.code} digabung ke #${target.code}` });
    emitOrder(target.id); emitOrder(from.id);
    return getOrder(target.id);
  });
  route('POST', '/api/orders/:id/move', STAFF, ({ params, body, staff }) => {
    const o = one('SELECT * FROM orders WHERE id = ?', int(params.id));
    if (!o || ['cancelled', 'completed', 'merged'].includes(o.status)) throw err(400, 'Pesanan tidak bisa dipindah');
    const tid = body.table_id ? int(body.table_id) : null;
    const t = tid ? one('SELECT * FROM dining_tables WHERE id = ? AND active = 1', tid) : null;
    if (tid && !t) throw err(400, 'Meja tidak ditemukan');
    const old = o.table_id ? one('SELECT name FROM dining_tables WHERE id = ?', o.table_id)?.name : 'tanpa meja';
    run(`UPDATE orders SET table_id = ?, type = CASE WHEN ? IS NOT NULL THEN 'dine_in' ELSE type END, updated_at = ? WHERE id = ?`, tid, tid, nowStr(), o.id);
    audit('move_table', { staff, order_id: o.id, detail: `${old} → ${t?.name || 'tanpa meja'}` });
    emitOrder(o.id);
    return getOrder(o.id);
  });

  // ==================================================================== SALDO MEMBER
  const phoneOf = (p) => str(p, 20).replace(/\D/g, '');
  route('POST', '/api/customers/topup', STAFF, ({ body, staff }) => {
    const phone = phoneOf(body.phone);
    if (phone.length < 8) throw err(400, 'No. HP pelanggan wajib diisi');
    const amount = int(body.amount);
    if (amount < 1000 || amount > 10000000) throw err(400, 'Nominal top-up Rp1.000 – Rp10.000.000');
    const method = str(body.method, 20) || 'Tunai';
    let c = one('SELECT * FROM customers WHERE phone = ?', phone);
    tx(() => {
      if (!c) { run('INSERT INTO customers (name, phone, created_at) VALUES (?,?,?)', str(body.name, 60) || 'Pelanggan', phone, nowStr()); c = one('SELECT * FROM customers WHERE phone = ?', phone); }
      run('UPDATE customers SET balance = balance + ? WHERE id = ?', amount, c.id);
      run('INSERT INTO balance_moves (customer_id, type, amount, method, staff_id, created_at) VALUES (?,?,?,?,?,?)', c.id, 'topup', amount, method, staff.id, nowStr());
      const sh = currentShift();
      if (method === 'Tunai' && sh) run('INSERT INTO cash_moves (shift_id, type, amount, category, note, staff_id, created_at) VALUES (?,?,?,?,?,?,?)', sh.id, 'in', amount, 'Top-up saldo', c.name + ' · ' + phone, staff.id, nowStr());
    });
    audit('topup', { staff, amount, detail: `${c.name} · ${phone} · ${method}` });
    return one('SELECT * FROM customers WHERE id = ?', c.id);
  });
  route('GET', '/api/customers/:phone/balance', STAFF, ({ params }) => {
    const c = one('SELECT * FROM customers WHERE phone = ?', phoneOf(params.phone));
    if (!c) throw err(404, 'Pelanggan tidak ditemukan');
    return { ...c, moves: all(`SELECT b.*, o.code order_code, s.name staff_name FROM balance_moves b LEFT JOIN orders o ON o.id = b.order_id LEFT JOIN staff s ON s.id = b.staff_id
      WHERE b.customer_id = ? ORDER BY b.id DESC LIMIT 50`, c.id) };
  });

  // ==================================================================== ABSENSI STAF
  route('POST', '/api/attendance/clock', null, ({ body, req }) => {
    rateLimit(req, 'att', 10);
    const s = one('SELECT * FROM staff WHERE pin_hash = ? AND active = 1', hashPin(str(body.pin, 6)));
    if (!s) throw err(401, 'PIN salah');
    const open = one('SELECT * FROM attendance WHERE staff_id = ? AND clock_out IS NULL ORDER BY id DESC LIMIT 1', s.id);
    const now = nowStr();
    if (open) {
      run('UPDATE attendance SET clock_out = ? WHERE id = ?', now, open.id);
      const mins = Math.round((ts(now) - ts(open.clock_in)) / 60000);
      broadcast({ type: 'attendance' });
      return { status: 'out', name: s.name, clock_in: open.clock_in, clock_out: now, minutes: mins };
    }
    run('INSERT INTO attendance (staff_id, clock_in) VALUES (?,?)', s.id, now);
    broadcast({ type: 'attendance' });
    return { status: 'in', name: s.name, clock_in: now };
  });
  route('GET', '/api/admin/attendance', MGR, ({ query }) => {
    const [from, to] = range({ from: query.from || localDate(new Date(Date.now() - 6 * 864e5)), to: query.to || localDate() });
    const rows = all(`SELECT a.*, s.name, s.role FROM attendance a JOIN staff s ON s.id = a.staff_id WHERE substr(a.clock_in,1,10) BETWEEN ? AND ? ORDER BY a.clock_in DESC`, from, to)
      .map((a) => ({ ...a, minutes: Math.round(((a.clock_out ? ts(a.clock_out) : Date.now()) - ts(a.clock_in)) / 60000), open: !a.clock_out }));
    const per = {};
    for (const r of rows) { const p = (per[r.staff_id] ||= { staff_id: r.staff_id, name: r.name, role: r.role, days: new Set(), minutes: 0, late: 0 }); p.days.add(r.clock_in.slice(0, 10)); p.minutes += r.minutes; }
    return { from, to, rows, summary: Object.values(per).map((p) => ({ ...p, days: p.days.size })).sort((a, b) => b.minutes - a.minutes),
      on_duty: all('SELECT a.clock_in, s.name, s.role FROM attendance a JOIN staff s ON s.id = a.staff_id WHERE a.clock_out IS NULL ORDER BY a.clock_in') };
  });

  // ==================================================================== ULASAN PELANGGAN
  const TAGS = ['Enak', 'Cepat', 'Ramah', 'Bersih', 'Porsi pas', 'Lama', 'Kurang enak', 'Pesanan salah', 'Mahal'];
  route('GET', '/api/public/orders/:code/review', null, ({ params }) => {
    const o = one('SELECT id FROM orders WHERE code = ?', str(params.code, 12));
    if (!o) throw err(404, 'Pesanan tidak ditemukan');
    return one('SELECT rating, comment, tags, created_at FROM reviews WHERE order_id = ?', o.id) || null;
  });
  route('POST', '/api/public/orders/:code/review', null, ({ params, body, req }) => {
    if (S().review_enabled === '0') throw err(403, 'Ulasan sedang tidak aktif');
    rateLimit(req, 'rev', 5);
    const o = one('SELECT * FROM orders WHERE code = ?', str(params.code, 12));
    if (!o) throw err(404, 'Pesanan tidak ditemukan');
    if (!(o.payment_status === 'paid' || o.kitchen_status === 'served' || o.status === 'completed') || ['cancelled', 'merged'].includes(o.status)) throw err(400, 'Ulasan bisa diberikan setelah pesanan diterima');
    if (one('SELECT id FROM reviews WHERE order_id = ?', o.id)) throw err(400, 'Pesanan ini sudah diulas. Terima kasih!');
    const rating = int(body.rating);
    if (rating < 1 || rating > 5) throw err(400, 'Pilih 1–5 bintang');
    const tags = (Array.isArray(body.tags) ? body.tags : []).filter((t) => TAGS.includes(t)).slice(0, 6);
    run('INSERT INTO reviews (order_id, rating, comment, tags, customer_name, created_at) VALUES (?,?,?,?,?,?)', o.id, rating, str(body.comment, 500), JSON.stringify(tags), o.customer_name, nowStr());
    broadcast({ type: 'review', rating });
    if (rating <= 2) pushToRoles(['owner', 'admin'], { title: `⚠️ Ulasan ${rating}★ dari ${o.customer_name || 'pelanggan'}`, body: str(body.comment, 120) || tags.join(', ') || 'Tanpa komentar', url: '/admin/#/reviews', tag: 'rev-' + o.id });
    return { ok: true };
  });
  route('GET', '/api/admin/reviews', MGR, ({ query }) => {
    const [from, to] = range({ from: query.from || localDate(new Date(Date.now() - 29 * 864e5)), to: query.to || localDate() });
    const list = all(`SELECT r.*, o.code, o.queue_no, o.total, o.type, t.name table_name FROM reviews r JOIN orders o ON o.id = r.order_id LEFT JOIN dining_tables t ON t.id = o.table_id
      WHERE substr(r.created_at,1,10) BETWEEN ? AND ? ORDER BY r.id DESC LIMIT 500`, from, to).map((r) => ({ ...r, tags: parseJSON(r.tags, []) }));
    const dist = [0, 0, 0, 0, 0]; const tags = {};
    for (const r of list) { dist[r.rating - 1]++; for (const t of r.tags) tags[t] = (tags[t] || 0) + 1; }
    const avg = list.length ? Math.round((list.reduce((a, r) => a + r.rating, 0) / list.length) * 10) / 10 : 0;
    return { from, to, avg, count: list.length, dist, tags: Object.entries(tags).sort((a, b) => b[1] - a[1]), list, all_tags: TAGS };
  });

  // ==================================================================== KIOSK
  route('GET', '/api/admin/kiosk', MGR, () => {
    let k = S().kiosk_key;
    if (!k) { k = randToken(12); setSettings({ kiosk_key: k }); }
    return { key: k };
  });
  route('POST', '/api/admin/kiosk/reset', MGR, ({ staff }) => { const k = randToken(12); setSettings({ kiosk_key: k }); audit('settings', { staff, detail: 'Link kiosk diganti' }); return { key: k }; });
  route('GET', '/api/public/kiosk/check', null, ({ query }) => ({ ok: !!(S().kiosk_key && str(query.k, 40) === S().kiosk_key) }));

  // ==================================================================== ANALITIK
  route('GET', '/api/admin/analytics', MGR, ({ query }) => {
    const [from, to] = range({ from: query.from || localDate(new Date(Date.now() - 29 * 864e5)), to: query.to || localDate() });
    const PAID = `o.payment_status = 'paid' AND substr(o.paid_at,1,10) BETWEEN ? AND ?`;
    // --- waktu masak (kirim dapur → siap)
    const kitchen = all(`SELECT id, sent_at, ready_at, substr(sent_at,12,2) hour FROM orders WHERE ready_at IS NOT NULL AND sent_at IS NOT NULL AND substr(sent_at,1,10) BETWEEN ? AND ?`, from, to)
      .map((o) => ({ ...o, mins: (ts(o.ready_at) - ts(o.sent_at)) / 60000 })).filter((o) => o.mins >= 0 && o.mins < 240);
    const sorted = kitchen.map((o) => o.mins).sort((a, b) => a - b);
    const pct = (p) => (sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] * 10) / 10 : 0);
    const kmap = new Map(kitchen.map((o) => [o.id, o.mins]));
    const perItem = {};
    if (kitchen.length) {
      const ids = kitchen.map((o) => o.id);
      for (const i of all(`SELECT order_id, name FROM order_items WHERE station != 'none' AND order_id IN (${ids.map(() => '?').join(',')})`, ...ids)) {
        const p = (perItem[i.name] ||= { name: i.name, n: 0, sum: 0 }); p.n++; p.sum += kmap.get(i.order_id);
      }
    }
    const byHourK = {};
    for (const o of kitchen) { const h = (byHourK[+o.hour] ||= { n: 0, sum: 0 }); h.n++; h.sum += o.mins; }
    // --- peta jam sibuk (hari × jam)
    const heat = all(`SELECT CAST(strftime('%w', o.paid_at) AS INTEGER) dow, CAST(substr(o.paid_at,12,2) AS INTEGER) hour, COUNT(*) n, SUM(o.total) total FROM orders o WHERE ${PAID} GROUP BY dow, hour`, from, to);
    // --- menu engineering
    const items = all(`SELECT i.name, SUM(i.qty) qty, SUM(i.subtotal) revenue, SUM(i.cost * i.qty) cogs FROM order_items i JOIN orders o ON o.id = i.order_id WHERE ${PAID} GROUP BY i.name`, from, to)
      .map((x) => ({ ...x, margin: x.qty ? (x.revenue - x.cogs) / x.qty : 0, margin_pct: x.revenue ? Math.round(((x.revenue - x.cogs) / x.revenue) * 100) : 0 }));
    const totQty = items.reduce((a, x) => a + x.qty, 0);
    const popLine = items.length ? (totQty / items.length) * 0.7 : 0; // aturan umum menu engineering: 70% rata-rata
    const marLine = totQty ? items.reduce((a, x) => a + x.margin * x.qty, 0) / totQty : 0;
    const quad = items.map((x) => ({ ...x, class: x.qty >= popLine ? (x.margin >= marLine ? 'star' : 'plowhorse') : x.margin >= marLine ? 'puzzle' : 'dog' })).sort((a, b) => b.qty - a.qty);
    // --- retensi pelanggan
    const phones = all(`SELECT o.customer_phone p, COUNT(*) n, SUM(o.total) total FROM orders o WHERE ${PAID} AND o.customer_phone != '' GROUP BY o.customer_phone`, from, to);
    let newC = 0; let retC = 0;
    for (const r of phones) {
      const first = one(`SELECT MIN(paid_at) f FROM orders WHERE payment_status = 'paid' AND customer_phone = ?`, r.p).f || '';
      if (first.slice(0, 10) >= from) newC++; else retC++;
    }
    const totalOrders = one(`SELECT COUNT(*) n FROM orders o WHERE ${PAID}`, from, to).n;
    const identified = phones.reduce((a, r) => a + r.n, 0);
    // --- sumber & channel
    const sources = all(`SELECT o.source, COALESCE(NULLIF(o.channel,''), o.type) channel, COUNT(*) n, SUM(o.total) total FROM orders o WHERE ${PAID} GROUP BY o.source, channel ORDER BY total DESC`, from, to);
    const rating = one(`SELECT AVG(rating) avg, COUNT(*) n FROM reviews WHERE substr(created_at,1,10) BETWEEN ? AND ?`, from, to);
    return {
      from, to,
      kitchen: { count: kitchen.length, avg: kitchen.length ? Math.round((kitchen.reduce((a, o) => a + o.mins, 0) / kitchen.length) * 10) / 10 : 0, p50: pct(0.5), p90: pct(0.9),
        late: kitchen.filter((o) => o.mins > 15).length, by_hour: Object.entries(byHourK).map(([h, v]) => ({ hour: +h, avg: Math.round((v.sum / v.n) * 10) / 10, n: v.n })).sort((a, b) => a.hour - b.hour),
        slowest: Object.values(perItem).filter((p) => p.n >= 1).map((p) => ({ name: p.name, n: p.n, avg: Math.round((p.sum / p.n) * 10) / 10 })).sort((a, b) => b.avg - a.avg).slice(0, 10) },
      heat, menu: { items: quad, pop_line: Math.round(popLine * 10) / 10, margin_line: Math.round(marLine) },
      customers: { identified_orders: identified, total_orders: totalOrders, unique: phones.length, new: newC, returning: retC,
        repeat_rate: phones.length ? Math.round((phones.filter((r) => r.n > 1).length / phones.length) * 100) : 0,
        top: phones.sort((a, b) => b.total - a.total).slice(0, 10).map((r) => ({ ...r, name: one('SELECT name FROM customers WHERE phone = ?', r.p.replace(/\D/g, ''))?.name || '-' })) },
      sources, rating: { avg: rating.avg ? Math.round(rating.avg * 10) / 10 : 0, n: rating.n },
    };
  });

  // ==================================================================== RINGKASAN HARIAN
  function dailySummary(date) {
    const W = `payment_status = 'paid' AND substr(paid_at,1,10) = ?`;
    const s = one(`SELECT COUNT(*) n, COALESCE(SUM(total),0) total, COALESCE(SUM(discount + promo_discount + points_discount),0) disc FROM orders WHERE ${W}`, date);
    const prev = one(`SELECT COALESCE(SUM(total),0) total FROM orders WHERE ${W}`, localDate(new Date(new Date(date + 'T12:00:00').getTime() - 7 * 864e5)));
    const top = all(`SELECT i.name, SUM(i.qty) q FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.payment_status='paid' AND substr(o.paid_at,1,10) = ? GROUP BY i.name ORDER BY q DESC LIMIT 3`, date);
    const pays = {};
    for (const o of all(`SELECT payments, total FROM orders WHERE ${W}`, date)) {
      let nc = 0; for (const p of parseJSON(o.payments, [])) if (p.method !== 'Tunai') { nc += p.amount; pays[p.method] = (pays[p.method] || 0) + p.amount; }
      if (o.total - nc > 0) pays.Tunai = (pays.Tunai || 0) + o.total - nc;
    }
    const refunds = one(`SELECT COUNT(*) n, COALESCE(SUM(total),0) t FROM orders WHERE payment_status='refunded' AND substr(paid_at,1,10) = ?`, date);
    const voids = one(`SELECT COUNT(*) n FROM audit_log WHERE action IN ('void_item','cancel') AND substr(created_at,1,10) = ?`, date).n;
    const rev = one(`SELECT AVG(rating) a, COUNT(*) n FROM reviews WHERE substr(created_at,1,10) = ?`, date);
    const chg = prev.total ? Math.round(((s.total - prev.total) / prev.total) * 100) : null;
    const lines = [`📊 *${S().store_name}* — ${new Date(date + 'T12:00:00').toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' })}`, '',
      `💰 Penjualan: *${rp(s.total)}*${chg != null ? ` (${chg >= 0 ? '▲' : '▼'}${Math.abs(chg)}% vs minggu lalu)` : ''}`, `🧾 Transaksi: ${s.n} · rata-rata ${rp(s.n ? s.total / s.n : 0)}`,
      s.disc ? `🏷 Diskon & promo: ${rp(s.disc)}` : '', top.length ? `🏆 Terlaris: ${top.map((t) => `${t.name} (${t.q})`).join(', ')}` : '',
      Object.keys(pays).length ? `💳 ${Object.entries(pays).map(([k, v]) => `${k} ${rp(v)}`).join(' · ')}` : '',
      refunds.n ? `↩️ Refund: ${refunds.n} (${rp(refunds.t)})` : '', voids ? `🗑 Void/batal: ${voids}` : '', rev.n ? `⭐ Rating: ${Math.round(rev.a * 10) / 10} dari ${rev.n} ulasan` : ''].filter((x) => x !== '');
    return { date, text: lines.join('\n'), total: s.total, transactions: s.n, change_pct: chg };
  }
  route('GET', '/api/admin/daily-summary', MGR, ({ query }) => dailySummary(rx.test(query.date || '') ? query.date : localDate()));
  // kirim notifikasi ringkasan ke owner sesuai jam di pengaturan (sekali sehari)
  setInterval(() => {
    const s = S(); const d = new Date();
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (s.setup_done !== '1' || !s.daily_report_time || hm !== s.daily_report_time || s.last_daily_report === localDate()) return;
    setSettings({ last_daily_report: localDate() });
    const r = dailySummary(localDate());
    pushToRoles(['owner', 'admin'], { title: `📊 Ringkasan hari ini: ${rp(r.total)}`, body: `${r.transactions} transaksi${r.change_pct != null ? ` · ${r.change_pct >= 0 ? '▲' : '▼'}${Math.abs(r.change_pct)}% vs minggu lalu` : ''}`, url: '/owner/', tag: 'daily' });
  }, 30000).unref();
};
