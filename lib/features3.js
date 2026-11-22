'use strict';
/**
 * Effixia — modul fitur 3:
 *  struk digital (/r/CODE) · kartu member digital (/m/TOKEN) · status pesan-antar
 *  supplier & purchase order · notifikasi stok menipis
 */
module.exports = function features3(ctx) {
  const { one, all, run, tx, route, err, int, str, S, broadcast, nowStr, localDate, randCode, randToken, hydrate, getOrder, audit,
    pushToRoles, pushToOrder, parseJSON, emitOrder, hooks, baseUrl, MGR, STAFF } = ctx;
  const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const rp = (n) => 'Rp' + Math.round(n || 0).toLocaleString('id-ID');
  const tierOf = (c, s) => (c.total_spent >= int(s.tier_gold, 2e6) ? 'Gold' : c.total_spent >= int(s.tier_silver, 5e5) ? 'Silver' : 'Member');

  // ==================================================================== STRUK DIGITAL
  route('GET', '/api/public/receipt/:code', null, ({ params }) => {
    const o = hydrate(all('SELECT * FROM orders WHERE code = ?', str(params.code, 12)))[0];
    if (!o || !['paid', 'refunded'].includes(o.payment_status)) throw err(404, 'Struk tidak ditemukan atau pesanan belum dibayar');
    const s = S();
    const c = o.customer_phone ? { token: memberToken(o.customer_phone.replace(/\D/g, '')) } : null; // kartu member otomatis
    return {
      store: { name: s.store_name, address: s.address, phone: s.phone, logo: s.logo_emoji, footer: s.receipt_footer, tax_label: s.tax_label, theme: s.theme_color },
      code: o.code, queue_label: o.queue_label, type: o.type, table_name: o.table_name, customer_name: o.customer_name, cashier: o.cashier_name,
      paid_at: o.paid_at, payment_status: o.payment_status, payment_method: o.payment_method, payments: o.payments,
      items: o.items.map((i) => ({ name: i.name, qty: i.qty, unit_price: i.unit_price, subtotal: i.subtotal, options: i.options, note: i.note, disc_pct: i.disc_pct })),
      subtotal: o.subtotal, promo_discount: o.promo_discount, promo_name: o.promo_name, discount: o.discount, voucher_code: o.voucher_code,
      points_discount: o.points_discount, points_redeemed: o.points_redeemed, service: o.service, tax: o.tax, delivery_fee: o.delivery_fee, tip: o.tip,
      total: o.total, paid_amount: o.paid_amount, change_amount: o.change_amount, points_earned: o.points_earned, member_token: c?.token || null,
    };
  });

  // ==================================================================== KARTU MEMBER DIGITAL
  function memberToken(phone) {
    const c = one('SELECT * FROM customers WHERE phone = ?', phone);
    if (!c) return null;
    if (c.token) return c.token;
    const t = randCode(12);
    run('UPDATE customers SET token = ? WHERE id = ?', t, c.id);
    return t;
  }
  route('GET', '/api/customers/:phone/card', STAFF, ({ params, req }) => {
    const phone = str(params.phone, 20).replace(/\D/g, '');
    const t = memberToken(phone);
    if (!t) throw err(404, 'Pelanggan belum terdaftar — poin & kartu member dibuat setelah transaksi pertama dengan no. HP');
    const c = one('SELECT name, phone, points, balance FROM customers WHERE phone = ?', phone);
    return { ...c, token: t, url: `${baseUrl(req)}/m/${t}` };
  });
  route('GET', '/api/public/member/:token', null, ({ params }) => {
    const c = one('SELECT * FROM customers WHERE token = ?', str(params.token, 16));
    if (!c) throw err(404, 'Kartu member tidak ditemukan');
    const s = S();
    const orders = all(`SELECT code, paid_at, total, points_earned, points_redeemed FROM orders WHERE customer_phone = ? AND payment_status = 'paid' ORDER BY id DESC LIMIT 15`, c.phone);
    const next = c.total_spent < int(s.tier_silver, 5e5) ? ['Silver', int(s.tier_silver, 5e5)] : c.total_spent < int(s.tier_gold, 2e6) ? ['Gold', int(s.tier_gold, 2e6)] : null;
    return {
      store: { name: s.store_name, logo: s.logo_emoji, theme: s.theme_color, points_value: int(s.points_value), points_per_amount: int(s.points_per_amount, 10000) },
      name: c.name, phone_masked: c.phone.replace(/^(\d{4})\d+(\d{3})$/, '$1••••$2'), points: c.points, points_rp: c.points * int(s.points_value), balance: c.balance,
      visits: c.visits, total_spent: c.total_spent, tier: tierOf(c, s), next_tier: next ? { name: next[0], need: Math.max(0, next[1] - c.total_spent) } : null,
      member_since: c.created_at, orders,
    };
  });

  // ==================================================================== STATUS PESAN-ANTAR
  route('POST', '/api/orders/:id/delivery', STAFF, ({ params, body, staff }) => {
    const o = one('SELECT * FROM orders WHERE id = ?', int(params.id));
    if (!o || o.type !== 'delivery') throw err(400, 'Bukan pesanan antar');
    const st = ['on_the_way', 'delivered'].includes(body.status) ? body.status : null;
    if (!st) throw err(400, 'Status tidak valid');
    run('UPDATE orders SET delivery_status = ?, updated_at = ? WHERE id = ?', st, nowStr(), o.id);
    if (st === 'delivered' && ['ready', 'queued', 'preparing'].includes(o.kitchen_status)) run(`UPDATE orders SET kitchen_status = 'served', served_at = ? WHERE id = ?`, nowStr(), o.id);
    if (st === 'delivered') {
      const x = one('SELECT * FROM orders WHERE id = ?', o.id);
      if (x.payment_status === 'paid' && x.status === 'active') run(`UPDATE orders SET status = 'completed', closed_at = ? WHERE id = ?`, nowStr(), o.id);
    }
    pushToOrder(o.code, { title: st === 'on_the_way' ? '🛵 Pesananmu sedang diantar' : '✅ Pesanan sudah sampai', body: st === 'on_the_way' ? 'Kurir sedang menuju alamatmu' : 'Selamat menikmati!', url: `/order/?o=${o.code}`, tag: 'o-' + o.code });
    audit('delivery', { staff, order_id: o.id, detail: st === 'on_the_way' ? 'Diantar' : 'Sampai' });
    emitOrder(o.id);
    return getOrder(o.id);
  });

  // ==================================================================== SUPPLIER & PURCHASE ORDER
  route('GET', '/api/admin/suppliers', MGR, () => all('SELECT * FROM suppliers WHERE active = 1 ORDER BY name'));
  route('POST', '/api/admin/suppliers', MGR, ({ body }) => {
    const name = str(body.name, 60); if (!name) throw err(400, 'Nama supplier wajib diisi');
    const r = run('INSERT INTO suppliers (name, phone, note) VALUES (?,?,?)', name, str(body.phone, 20), str(body.note, 200));
    return one('SELECT * FROM suppliers WHERE id = ?', Number(r.lastInsertRowid));
  });
  route('PUT', '/api/admin/suppliers/:id', MGR, ({ body, params }) => {
    const c = one('SELECT * FROM suppliers WHERE id = ?', int(params.id)); if (!c) throw err(404, 'Supplier tidak ditemukan');
    run('UPDATE suppliers SET name = ?, phone = ?, note = ? WHERE id = ?', str(body.name ?? c.name, 60) || c.name, str(body.phone ?? c.phone, 20), str(body.note ?? c.note, 200), c.id);
    return one('SELECT * FROM suppliers WHERE id = ?', c.id);
  });
  route('DELETE', '/api/admin/suppliers/:id', MGR, ({ params }) => { run('UPDATE suppliers SET active = 0 WHERE id = ?', int(params.id)); return { ok: true }; });

  const poOut = (p) => {
    const items = parseJSON(p.items, []);
    const ings = new Map(all('SELECT id, name, unit, stock, min_stock FROM ingredients').map((i) => [i.id, i]));
    const sup = p.supplier_id ? one('SELECT * FROM suppliers WHERE id = ?', p.supplier_id) : null;
    return { ...p, supplier: sup, items: items.map((x) => ({ ...x, name: ings.get(x.ingredient_id)?.name || '(dihapus)', unit: ings.get(x.ingredient_id)?.unit || '' })) };
  };
  const poText = (p) => {
    const s = S();
    return [`*PURCHASE ORDER ${p.code}*`, s.store_name, s.address || '', `Tanggal: ${new Date(p.created_at.replace(' ', 'T')).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`, '',
      ...p.items.map((x, i) => `${i + 1}. ${x.name} — ${x.qty} ${x.unit}${x.unit_cost ? ` @${rp(x.unit_cost)}` : ''}`), '',
      p.total ? `Perkiraan total: ${rp(p.total)}` : '', p.note ? `Catatan: ${p.note}` : '', '', 'Mohon konfirmasi ketersediaan & jadwal kirim. Terima kasih 🙏'].filter((x) => x !== '').join('\n');
  };
  route('GET', '/api/admin/po', MGR, () => all('SELECT * FROM purchase_orders ORDER BY id DESC LIMIT 200').map(poOut).map((p) => ({ ...p, wa_text: poText(p) })));
  // saran belanja: bahan di bawah minimum → isi hingga 2x stok minimum
  route('GET', '/api/admin/po/suggest', MGR, () => all('SELECT * FROM ingredients WHERE active = 1 AND min_stock > 0 AND stock <= min_stock ORDER BY name')
    .map((i) => ({ ingredient_id: i.id, name: i.name, unit: i.unit, stock: i.stock, min_stock: i.min_stock, qty: Math.ceil(Math.max(i.min_stock * 2 - i.stock, i.min_stock)), unit_cost: i.cost_per_unit })));
  const cleanItems = (arr) => (Array.isArray(arr) ? arr : []).map((x) => ({ ingredient_id: int(x.ingredient_id), qty: Math.max(0, num(x.qty)), unit_cost: Math.max(0, num(x.unit_cost)) }))
    .filter((x) => x.qty > 0 && one('SELECT id FROM ingredients WHERE id = ? AND active = 1', x.ingredient_id)).slice(0, 60);
  route('POST', '/api/admin/po', MGR, ({ body, staff }) => {
    const items = cleanItems(body.items);
    if (!items.length) throw err(400, 'Isi minimal 1 bahan');
    const sup = body.supplier_id ? one('SELECT id FROM suppliers WHERE id = ? AND active = 1', int(body.supplier_id)) : null;
    const total = Math.round(items.reduce((a, x) => a + x.qty * x.unit_cost, 0));
    const code = 'PO-' + localDate().replace(/-/g, '').slice(2) + '-' + randCode(3);
    const r = run('INSERT INTO purchase_orders (code, supplier_id, items, note, total, staff_id, created_at) VALUES (?,?,?,?,?,?,?)', code, sup?.id || null, JSON.stringify(items), str(body.note, 300), total, staff.id, nowStr());
    audit('po', { staff, amount: total, detail: `${code} dibuat · ${items.length} bahan` });
    const p = poOut(one('SELECT * FROM purchase_orders WHERE id = ?', Number(r.lastInsertRowid)));
    return { ...p, wa_text: poText(p) };
  });
  route('POST', '/api/admin/po/:id/:action', MGR, ({ params, body, staff }) => {
    const p = one('SELECT * FROM purchase_orders WHERE id = ?', int(params.id)); if (!p) throw err(404, 'PO tidak ditemukan');
    const a = params.action;
    if (a === 'sent') { if (p.status !== 'draft') throw err(400, 'PO sudah dikirim'); run(`UPDATE purchase_orders SET status = 'sent', sent_at = ? WHERE id = ?`, nowStr(), p.id); }
    else if (a === 'cancel') { if (p.status === 'received') throw err(400, 'PO sudah diterima'); run(`UPDATE purchase_orders SET status = 'cancelled' WHERE id = ?`, p.id); }
    else if (a === 'receive') {
      if (['received', 'cancelled'].includes(p.status)) throw err(400, 'PO sudah ditutup');
      // jumlah/harga aktual bisa berbeda dari pesanan
      const items = body.items ? cleanItems(body.items) : parseJSON(p.items, []);
      const sup = p.supplier_id ? one('SELECT name FROM suppliers WHERE id = ?', p.supplier_id)?.name : '';
      const r = hooks.stockIn(items, { supplier: sup, note: 'Terima ' + p.code, staff, ref: p.code });
      run(`UPDATE purchase_orders SET status = 'received', received_at = ?, items = ?, total = ? WHERE id = ?`, nowStr(), JSON.stringify(items), r.total, p.id);
    } else throw err(400, 'Aksi tidak dikenal');
    audit('po', { staff, detail: `${p.code}: ${a}` });
    const o = poOut(one('SELECT * FROM purchase_orders WHERE id = ?', p.id));
    return { ...o, wa_text: poText(o) };
  });

  // ==================================================================== NOTIFIKASI STOK MENIPIS
  const lowSent = new Map();
  hooks.onLowStock = (x) => {
    const k = x.kind + ':' + x.name; const today = localDate();
    if (lowSent.get(k) === today) return; // maksimal 1x per bahan per hari
    lowSent.set(k, today);
    pushToRoles(['owner', 'admin'], { title: `⚠️ Stok menipis: ${x.name}`, body: `Sisa ${Math.round(x.stock * 100) / 100} ${x.unit}${x.min ? ` (minimum ${x.min})` : ''} — buat PO belanja di Back Office`, url: '/admin/#/inventory', tag: 'low-' + k });
    broadcast({ type: 'low_stock', name: x.name, stock: x.stock, unit: x.unit });
  };
};
