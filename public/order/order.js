/* Effixia — aplikasi pemesanan pelanggan (self-order lewat QR) */
const params = new URLSearchParams(location.search);
const TOKEN = params.get('t') || '';
const CART_KEY = 'effixia_cart_' + (TOKEN || 'takeaway');
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } },
};
const S = {
  settings: {}, table: null, categories: [], products: [], open: true,
  cart: store.get(CART_KEY, []), search: '', me: store.get('effixia_me', { name: '', phone: '' }),
  myOrders: store.get('effixia_orders', []).filter((o) => Date.now() - o.at < 12 * 3600e3),
  tracking: params.get('o') || null, trackData: null, lastStatus: {},
};
const app = $('#app');
const uid = () => Math.random().toString(36).slice(2, 9);
const saveCart = () => store.set(CART_KEY, S.cart);
const lineUnit = (l) => { const p = S.products.find((x) => x.id === l.product_id); return p ? p.price + l.options.reduce((a, o) => a + o.price, 0) : 0; };

S.favs = new Set(store.get('effixia_favs', []));
const toggleFav = (id) => { S.favs.has(id) ? S.favs.delete(id) : S.favs.add(id); store.set('effixia_favs', [...S.favs]); haptic(); };

boot();
async function boot() {
  const MENU_KEY = 'effixia_menu_' + (TOKEN || 'takeaway');
  try {
    const r = await api.get('/api/public/menu' + (TOKEN ? '?t=' + encodeURIComponent(TOKEN) : ''));
    store.set(MENU_KEY, r);
    Object.assign(S, { settings: r.settings, table: r.table, categories: r.categories, products: r.products, open: r.open, promos: r.promos || [] });
  } catch (e) {
    const r = store.get(MENU_KEY, null); // offline: tampilkan menu terakhir
    if (!r) { app.innerHTML = `<div class="empty" style="padding-top:30vh"><div class="ico">😵</div>${esc(e.message)}</div>`; return; }
    Object.assign(S, { settings: r.settings, table: r.table, categories: r.categories, products: r.products, open: r.open, promos: r.promos || [] });
  }
  document.title = S.settings.store_name + ' · Menu';
  applyTheme(S.settings.theme_color);
  // manifest ikut membawa token meja supaya app yang di-install langsung membuka meja yang sama
  if (TOKEN) $('link[rel="manifest"]')?.setAttribute('href', '/manifest/order.webmanifest?t=' + encodeURIComponent(TOKEN));
  $('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', S.settings.store_name.slice(0, 14));
  installNudge(S.settings.store_name, 'order');
  // bersihkan item keranjang yang produknya sudah tidak ada
  S.cart = S.cart.filter((l) => S.products.some((p) => p.id === l.product_id && !p.sold_out));
  if (S.tracking) renderTrack(); else renderMenu();
  let t;
  connectEvents((e) => {
    if (e.type === 'order' && S.tracking) { clearTimeout(t); t = setTimeout(refreshTrack, 300); }
    if (e.type === 'catalog') { clearTimeout(t); t = setTimeout(reloadMenu, 500); }
  });
  setInterval(() => S.tracking && refreshTrack(), 20000);
}
async function reloadMenu() {
  const r = await api.get('/api/public/menu' + (TOKEN ? '?t=' + encodeURIComponent(TOKEN) : '')).catch(() => null);
  if (!r) return;
  Object.assign(S, { categories: r.categories, products: r.products, open: r.open, promos: r.promos || [] });
  if (!S.tracking) renderMenu(true);
}

// ================================================================ MENU
function renderMenu(keepScroll) {
  const y = scrollY;
  const s = S.settings;
  const cats = S.categories.filter((c) => S.products.some((p) => p.category_id === c.id));
  const uncategorized = S.products.filter((p) => !cats.some((c) => c.id === p.category_id));
  const recs = S.products.filter((p) => p.recommended && !p.sold_out);
  const active = S.myOrders.length;
  app.innerHTML = `
    <div class="hero">
      <div class="row" style="gap:12px"><div class="logo">${esc(s.logo_emoji || '🍽️')}</div><div class="grow"><h1>${esc(s.store_name)}</h1><div class="sub">${esc(s.address || 'Pesan langsung dari HP — tanpa antre')}</div></div>
        ${navigator.share ? '<button class="hero-btn" id="share" aria-label="Bagikan">⬆︎</button>' : ''}</div>
      ${(S.promos || []).filter((p) => Pricing.isActive(p)).slice(0, 3).map((p) => `<div class="promo-pill">🎁 <b>${esc(p.name)}</b> · ${esc(Pricing.describe(p))}</div>`).join('')}
      <div class="table-chip">${S.table ? `🪑 ${esc(S.table.name)} · Makan di tempat` : '🛍 Bawa pulang / ambil di kasir'}</div>
      ${active ? `<div class="myorders" id="myorders">🧾 <span class="grow">Lihat status pesanan saya (${active})</span> →</div>` : ''}
    </div>
    ${!S.open ? '<div class="closed">⏸ Pemesanan online sedang ditutup. Silakan pesan langsung di kasir.</div>' : ''}
    <div class="sticky">
      <div class="search"><input class="input" id="q" placeholder="Cari menu favoritmu…" value="${esc(S.search)}"></div>
      <div class="tabs" id="tabs">${S.favs.size && S.products.some((p) => S.favs.has(p.id)) ? '<button data-c="fav">❤️ Favoritku</button>' : ''}${recs.length ? '<button data-c="rec">⭐ Rekomendasi</button>' : ''}${cats.map((c) => `<button data-c="${c.id}">${esc(c.icon || '')} ${esc(c.name)}</button>`).join('')}</div>
    </div>
    <div id="list"></div>
    ${S.cart.length ? '' : ''}
    <button class="cartbar hidden" id="cartbar"></button>`;
  const drawList = () => {
    const q = S.search.trim().toLowerCase();
    if (q) {
      const res = S.products.filter((p) => p.name.toLowerCase().includes(q) || (p.description || '').toLowerCase().includes(q));
      $('#list').innerHTML = `<div class="section"><h2>Hasil pencarian</h2>${res.map(itemRow).join('') || '<div class="empty">Menu tidak ditemukan 🙈</div>'}</div>`;
    } else {
      const favs = S.products.filter((p) => S.favs.has(p.id));
      $('#list').innerHTML = (favs.length ? `<div class="section" id="sec-fav"><h2>❤️ Favoritku</h2>${favs.map(itemRow).join('')}</div>` : '') + (recs.length ?`<div class="section" id="sec-rec" style="padding-left:0;padding-right:0"><h2 style="padding:0 16px">⭐ Rekomendasi</h2><div class="recs">${recs.map((p) => `
          <div class="rec" data-id="${p.id}">${thumb(p, 0)}<div class="n">${esc(p.name)}</div><div class="p">${rp(p.price)}</div></div>`).join('')}</div></div>` : '')
        + cats.map((c) => `<div class="section" id="sec-${c.id}"><h2>${esc(c.icon || '')} ${esc(c.name)}</h2>${S.products.filter((p) => p.category_id === c.id).map(itemRow).join('')}</div>`).join('')
        + (uncategorized.length ? `<div class="section"><h2>Lainnya</h2>${uncategorized.map(itemRow).join('')}</div>` : '');
    }
    $$('#list [data-id]').forEach((el) => {
      const p = S.products.find((x) => x.id === +el.dataset.id);
      el.onclick = (e) => {
        if (p.sold_out) return toast('Maaf, menu ini sedang habis', 'warn');
        if (!S.open) return toast('Pemesanan online sedang ditutup', 'warn');
        if (e.target.closest('.add') && !p.options.length) { quickAdd(p); return; }
        openItem(p);
      };
    });
  };
  drawList();
  $('#q').oninput = (e) => { S.search = e.target.value; drawList(); };
  $$('#tabs button').forEach((b) => (b.onclick = () => {
    S.search = ''; $('#q').value = ''; drawList();
    const sec = $('#sec-' + b.dataset.c); if (sec) scrollTo({ top: sec.offsetTop - 110, behavior: 'smooth' });
  }));
  $('#myorders') && ($('#myorders').onclick = () => track(S.myOrders[S.myOrders.length - 1].code));
  $('#share') && ($('#share').onclick = () => navigator.share({ title: s.store_name, text: `Lihat menu ${s.store_name}`, url: location.origin + '/order/' }).catch(() => { }));
  // scroll-spy ringan: maks 1x per frame, hanya menyentuh DOM saat kategori aktif berubah.
  // Sengaja TIDAK memakai scrollIntoView() — di iOS Safari itu memotong momentum scroll (terasa lag & getar).
  let ticking = false; let lastCur;
  const sections = $$('.section[id]'); const tabsEl = $('#tabs');
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      let cur = null;
      for (const sec of sections) { if (sec.getBoundingClientRect().top < 140) cur = sec.id.replace('sec-', ''); else break; }
      if (cur === lastCur) return;
      lastCur = cur;
      let act = null;
      $$('#tabs button').forEach((b) => { const on = b.dataset.c === cur; b.classList.toggle('active', on); if (on) act = b; });
      if (act && tabsEl) tabsEl.scrollTo({ left: Math.max(0, act.offsetLeft - (tabsEl.clientWidth - act.offsetWidth) / 2), behavior: 'smooth' });
    });
  };
  window.onscroll = null;
  window.removeEventListener('scroll', window.__effxSpy || (() => { }));
  window.__effxSpy = onScroll;
  window.addEventListener('scroll', onScroll, { passive: true });
  renderCartBar();
  if (keepScroll) scrollTo(0, y);
}
function itemRow(p) {
  const qty = S.cart.filter((l) => l.product_id === p.id).reduce((a, l) => a + l.qty, 0);
  return `<div class="item ${p.sold_out ? 'sold' : ''}" data-id="${p.id}">
    <div class="grow"><div class="n">${esc(p.name)}</div><div class="d">${esc(p.description || '')}</div>
      <div class="p">${rp(p.price)}</div>${p.sold_out ? '<span class="badge badge-bad" style="margin-top:6px">Habis</span>' : ''}</div>
    <div class="pic">${thumb(p, 0)}${p.sold_out ? '' : `<button class="add ${qty ? 'in' : ''}">${qty ? qty + ' di keranjang' : 'Tambah'}</button>`}</div>
  </div>`;
}
function quickAdd(p) {
  const ex = S.cart.find((l) => l.product_id === p.id && !l.options.length && !l.note);
  if (ex) ex.qty++; else S.cart.push({ key: uid(), product_id: p.id, qty: 1, options: [], note: '' });
  saveCart(); toast(`${p.name} ditambahkan`, 'ok');
  if (navigator.vibrate) navigator.vibrate(20);
  renderMenu(true);
}
function renderCartBar() {
  const bar = $('#cartbar'); if (!bar) return;
  const count = S.cart.reduce((a, l) => a + l.qty, 0);
  const sub = S.cart.reduce((a, l) => a + lineUnit(l) * l.qty, 0);
  bar.classList.toggle('hidden', !count);
  bar.innerHTML = `<span><span class="cnt">${count}</span>Lihat keranjang</span><span class="tnum">${rp(sub)}</span>`;
  bar.onclick = openCart;
}

function openItem(p, line) {
  const sel = {};
  p.options.forEach((g) => { sel[g.name] = new Set(line ? line.options.filter((o) => o.group === g.name).map((o) => o.choice) : (g.required && !g.multi ? [g.choices[0]?.name] : [])); });
  let qty = line?.qty || 1;
  const price = () => p.price + p.options.reduce((a, g) => a + g.choices.filter((c) => sel[g.name].has(c.name)).reduce((x, c) => x + (+c.price || 0), 0), 0);
  openModal({
    body: `<div style="margin:-4px -20px 0">${p.image ? `<img src="${esc(p.image)}" style="width:100%;height:220px;object-fit:cover;border-radius:18px 18px 0 0">` : `<div class="thumb" style="width:100%;height:180px;font-size:90px;border-radius:18px 18px 0 0">${esc(p.emoji)}</div>`}</div>
      <div style="padding-top:16px"><div class="row between"><h2>${esc(p.name)}</h2><button class="fav-btn" id="it-fav" aria-label="Favorit">${S.favs.has(p.id) ? '❤️' : '🤍'}</button></div><div class="muted" style="margin:4px 0 6px">${esc(p.description || '')}</div><div style="font-weight:800;font-size:18px">${rp(p.price)}</div></div>
      ${p.options.map((g) => `<div style="margin-top:18px" data-g="${esc(g.name)}">
        <div class="row between" style="margin-bottom:8px"><b>${esc(g.name)}</b><span class="badge ${g.required ? 'badge-bad' : ''}">${g.required ? 'Wajib · pilih 1' : g.multi ? 'Opsional · boleh lebih dari 1' : 'Opsional'}</span></div>
        ${g.choices.map((c) => `<label class="row between" style="padding:10px 0;border-bottom:1px solid var(--line-2);cursor:pointer" data-c="${esc(c.name)}">
          <span>${esc(c.name)}</span><span class="row"><span class="muted">${+c.price ? (c.price > 0 ? '+' : '') + rp(c.price) : 'Gratis'}</span><input type="${g.multi ? 'checkbox' : 'radio'}" name="g-${esc(g.name)}" style="width:20px;height:20px;accent-color:var(--brand)"></span></label>`).join('')}
      </div>`).join('')}
      <div class="field" style="margin-top:18px"><label>Catatan <span class="muted">(opsional)</span></label><input class="input" id="it-note" placeholder="Contoh: tidak pakai es" value="${esc(line?.note || '')}"></div>`,
    foot: `<div class="mini-step" style="height:48px"><button id="it-m" style="width:44px;height:46px">−</button><span id="it-q">${qty}</span><button id="it-p" style="width:44px;height:46px">+</button></div><button class="btn btn-primary btn-lg grow" id="it-add"></button>`,
    onMount: (el, m) => {
      const draw = () => {
        $$('[data-g]', el).forEach((ge) => $$('[data-c]', ge).forEach((lb) => { $('input', lb).checked = sel[ge.dataset.g].has(lb.dataset.c); }));
        $('#it-q', el).textContent = qty;
        $('#it-add', el).textContent = `${line ? 'Perbarui' : 'Tambah'} · ${rp(price() * qty)}`;
      };
      $$('[data-g]', el).forEach((ge) => {
        const g = p.options.find((x) => x.name === ge.dataset.g);
        $$('[data-c]', ge).forEach((lb) => (lb.onclick = (e) => {
          e.preventDefault();
          const s = sel[g.name]; const c = lb.dataset.c;
          if (g.multi) s.has(c) ? s.delete(c) : s.add(c);
          else if (s.has(c) && !g.required) s.clear(); else { s.clear(); s.add(c); }
          draw();
        }));
      });
      $('#it-fav', el).onclick = () => { toggleFav(p.id); $('#it-fav', el).textContent = S.favs.has(p.id) ? '❤️' : '🤍'; };
      $('#it-m', el).onclick = () => { qty = Math.max(1, qty - 1); draw(); };
      $('#it-p', el).onclick = () => { qty = Math.min(50, qty + 1); draw(); };
      $('#it-add', el).onclick = () => {
        const miss = p.options.find((g) => g.required && !sel[g.name].size);
        if (miss) return toast(`Pilih ${miss.name} dulu ya`, 'warn');
        const options = [];
        p.options.forEach((g) => g.choices.forEach((c) => sel[g.name].has(c.name) && options.push({ group: g.name, choice: c.name, price: +c.price || 0 })));
        const note = $('#it-note', el).value.trim();
        if (line) Object.assign(line, { options, note, qty });
        else {
          const key = JSON.stringify(options) + note;
          const ex = S.cart.find((l) => l.product_id === p.id && JSON.stringify(l.options) + l.note === key);
          if (ex) ex.qty += qty; else S.cart.push({ key: uid(), product_id: p.id, qty, options, note });
        }
        saveCart(); m.close();
        if (navigator.vibrate) navigator.vibrate(20);
        if (line) { $$('.modal-backdrop').forEach((x) => x.remove()); openCart(); } else renderMenu(true);
      };
      draw();
    },
  });
}

function totals() {
  const t = Pricing.totals({ promos: S.promos || [], settings: S.settings,
    items: S.cart.map((l) => ({ product_id: l.product_id, category_id: S.products.find((p) => p.id === l.product_id)?.category_id, unit_price: lineUnit(l), qty: l.qty })) });
  return { ...t, sub: t.subtotal };
}
function openCart() {
  const s = S.settings;
  const m = openModal({
    title: 'Keranjang Saya', size: 'wide',
    body: `<div id="c-items"></div>
      <div class="col" style="gap:12px;margin-top:16px">
        <div class="field"><label>Nama pemesan *</label><input class="input" id="c-name" placeholder="Nama kamu (dipanggil saat pesanan siap)" value="${esc(S.me.name)}"></div>
        <div class="field"><label>No. WhatsApp <span class="muted">(opsional — kumpulkan poin)</span></label><input class="input" id="c-phone" inputmode="tel" placeholder="08xxxxxxxxxx" value="${esc(S.me.phone)}"></div>
        <div class="field"><label>Catatan pesanan</label><input class="input" id="c-note" placeholder="Opsional"></div>
      </div>
      <div class="sum tnum" id="c-sum" style="margin-top:16px;display:flex;flex-direction:column;gap:4px"></div>
      <div class="card card-pad small" style="margin-top:14px;background:var(--line-2);border:0">💳 ${S.table ? 'Pembayaran dilakukan di kasir setelah selesai makan, atau minta bill ke pelayan.' : 'Silakan bayar di kasir dengan menyebutkan nomor antrian Anda.'}${s.self_order_mode === 'confirm' ? ' Pesanan akan dikonfirmasi oleh kasir terlebih dahulu.' : ''}</div>`,
    foot: `<button class="btn btn-primary btn-lg btn-block" id="c-go">Pesan Sekarang</button>`,
    onMount: (el) => {
      const draw = () => {
        if (!S.cart.length) { m.close(); renderMenu(true); return; }
        $('#c-items', el).innerHTML = S.cart.map((l) => {
          const p = S.products.find((x) => x.id === l.product_id);
          return `<div class="ci" data-k="${l.key}">${thumb(p, 56)}<div class="grow"><b>${esc(p.name)}</b>
            ${l.options.length ? `<div class="muted small">${esc(optText(l.options))}</div>` : ''}${l.note ? `<div class="small" style="color:var(--warn)">“${esc(l.note)}”</div>` : ''}
            ${p.options.length ? '<a class="small" href="#" data-edit>Ubah</a>' : ''}</div>
            <div class="col" style="align-items:flex-end;gap:6px"><b class="tnum">${rp(lineUnit(l) * l.qty)}</b><div class="mini-step"><button data-d="-1">−</button><span>${l.qty}</span><button data-d="1">+</button></div></div></div>`;
        }).join('');
        const t = totals();
        $('#c-sum', el).innerHTML = `<div class="row between muted"><span>Subtotal</span><span>${rp(t.sub)}</span></div>
          ${t.promo_discount ? `<div class="row between" style="color:var(--ok);font-weight:700"><span>🎁 ${esc(t.promo_name)}</span><span>−${rp(t.promo_discount)}</span></div>` : ''}
          ${t.service ? `<div class="row between muted"><span>Service ${s.service_percent}%</span><span>${rp(t.service)}</span></div>` : ''}
          ${t.tax ? `<div class="row between muted"><span>${esc(s.tax_label || 'Pajak')} ${s.tax_percent}%</span><span>${rp(t.tax)}</span></div>` : ''}
          <div class="row between" style="font-weight:800;font-size:18px"><span>Total</span><span>${rp(t.total)}</span></div>`;
        $('#c-go', el).textContent = `Pesan Sekarang · ${rp(t.total)}`;
        $$('.ci', el).forEach((row) => {
          const l = S.cart.find((x) => x.key === row.dataset.k);
          $$('[data-d]', row).forEach((b) => (b.onclick = () => { l.qty += +b.dataset.d; if (l.qty <= 0) S.cart = S.cart.filter((x) => x !== l); saveCart(); draw(); }));
          const ed = $('[data-edit]', row); if (ed) ed.onclick = (e) => { e.preventDefault(); openItem(S.products.find((x) => x.id === l.product_id), l); };
        });
      };
      draw();
      $('#c-go', el).onclick = async () => {
        const name = $('#c-name', el).value.trim();
        if (!name) { $('#c-name', el).focus(); return toast('Isi nama kamu dulu ya', 'warn'); }
        S.me = { name, phone: $('#c-phone', el).value.trim() }; store.set('effixia_me', S.me);
        const btn = $('#c-go', el); btn.disabled = true; btn.textContent = 'Mengirim pesanan…';
        try {
          const o = await api.post('/api/public/orders', {
            table_token: TOKEN || undefined, customer_name: S.me.name, customer_phone: S.me.phone, note: $('#c-note', el).value,
            items: S.cart.map((l) => ({ product_id: l.product_id, qty: l.qty, note: l.note, options: l.options.map((x) => ({ group: x.group, choice: x.choice })) })),
          });
          S.cart = []; saveCart();
          S.myOrders.push({ code: o.code, at: Date.now() }); store.set('effixia_orders', S.myOrders);
          m.close(); track(o.code, o);
        } catch (e) { toast(e.message, 'bad'); btn.disabled = false; btn.textContent = 'Coba lagi'; }
      };
    },
  });
}

// ================================================================ TRACKING
function track(code, data) {
  S.tracking = code; S.trackData = data || null;
  const u = new URL(location.href); u.searchParams.set('o', code); history.pushState({}, '', u);
  window.onscroll = null; if (window.__effxSpy) window.removeEventListener('scroll', window.__effxSpy); scrollTo(0, 0);
  renderTrack();
}
window.onpopstate = () => {
  const o = new URLSearchParams(location.search).get('o');
  S.tracking = o; if (o) renderTrack(); else renderMenu();
};
async function refreshTrack() {
  if (!S.tracking) return;
  try { S.trackData = await api.get('/api/public/orders/' + S.tracking); } catch { return; }
  const o = S.trackData; const prev = S.lastStatus[o.code];
  if (prev && prev !== o.kitchen_status && o.kitchen_status === 'ready') {
    chime('ready'); if (navigator.vibrate) navigator.vibrate([300, 100, 300, 100, 300]);
    toast('🎉 Pesananmu sudah siap!', 'ok');
  }
  S.lastStatus[o.code] = o.kitchen_status;
  renderTrack(true);
}
function renderTrack(fromRefresh) {
  const o = S.trackData;
  if (!o) { app.innerHTML = '<div class="empty" style="padding-top:40vh"><div class="spinner" style="margin:auto"></div></div>'; refreshTrack(); return; }
  if (!fromRefresh) S.lastStatus[o.code] = o.kitchen_status;
  const cancelled = o.status === 'cancelled';
  const pending = o.status === 'pending';
  const stepIdx = cancelled ? -1 : pending ? 0 : { none: 1, queued: 1, preparing: 2, ready: 3, served: 4 }[o.kitchen_status] ?? 1;
  const steps = [['📝', 'Diterima'], ['👨‍🍳', 'Dimasak'], ['🔔', 'Siap'], ['✓', 'Selesai']];
  const headline = cancelled ? ['😔', 'Pesanan dibatalkan', o.cancel_reason || 'Silakan hubungi kasir']
    : pending ? ['⏳', 'Menunggu konfirmasi kasir', 'Sebentar ya, pesananmu sedang dicek']
    : o.kitchen_status === 'ready' ? ['🎉', 'Pesananmu sudah siap!', o.type === 'dine_in' ? 'Pelayan akan segera mengantar ke mejamu' : 'Silakan ambil di counter']
    : o.kitchen_status === 'served' ? ['😋', 'Selamat menikmati!', o.payment_status === 'paid' ? 'Terima kasih sudah memesan' : 'Jangan lupa bayar di kasir ya']
    : o.kitchen_status === 'preparing' ? ['🔥', 'Sedang dimasak', 'Pesananmu sedang disiapkan dapur']
    : ['📋', 'Masuk antrian dapur', o.ahead ? `${o.ahead} pesanan lagi sebelum pesananmu` : 'Pesananmu berikutnya!'];
  const others = S.myOrders.filter((x) => x.code !== o.code);
  app.innerHTML = `<div class="track">
    <div class="row between" style="margin-bottom:16px"><button class="btn btn-sm" id="t-back">← Menu</button><b>${esc(S.settings.store_name)}</b><span class="muted small">#${esc(o.code)}</span></div>
    ${others.length ? `<div class="order-tabs">${S.myOrders.map((x) => `<button class="chip ${x.code === o.code ? 'active' : ''}" data-code="${x.code}">#${x.code}</button>`).join('')}</div>` : ''}
    <div class="track-card ${o.kitchen_status === 'ready' ? 'ready' : ''} ${cancelled ? 'cancel' : ''}">
      <div style="font-size:40px">${headline[0]}</div>
      <h2 style="margin-top:6px">${headline[1]}</h2><div class="muted" style="margin-top:4px">${esc(headline[2])}</div>
      ${o.queue_label && !cancelled ? `<div class="muted small" style="margin-top:16px;font-weight:700;letter-spacing:.08em">NOMOR ANTRIAN</div><div class="big">${esc(o.queue_label)}</div>` : ''}
      ${o.table_name ? `<div class="badge badge-brand" style="margin-top:8px">🪑 ${esc(o.table_name)}</div>` : ''}
    </div>
    ${!cancelled ? `<div class="steps"><div class="bar" style="width:${Math.max(0, Math.min(3, stepIdx - 1)) * 26.67}%"></div>${steps.map(([i, l], k) => `<div class="step ${k + 1 < stepIdx || stepIdx === 4 ? 'done' : k + 1 === stepIdx ? 'now' : ''}"><i>${k + 1 < stepIdx || stepIdx === 4 ? '✓' : i}</i>${l}</div>`).join('')}</div>` : ''}
    ${S.table && !cancelled ? `<div class="help-row"><button class="btn btn-lg" id="t-waiter">🙋 Panggil Pelayan</button><button class="btn btn-lg" id="t-bill">🧾 Minta Bill</button></div>` : ''}
    <div class="card card-pad" style="margin-top:16px">
      <div class="row between" style="margin-bottom:6px"><b>Rincian pesanan</b><span class="badge ${o.payment_status === 'paid' ? 'badge-ok' : 'badge-warn'}">${o.payment_status === 'paid' ? 'Lunas' : 'Bayar di kasir'}</span></div>
      ${o.items.map((i) => `<div class="row between" style="padding:8px 0;border-bottom:1px solid var(--line-2);align-items:flex-start"><div><b>${i.qty}×</b> ${esc(i.name)}${i.options.length ? `<div class="muted small">${esc(optText(i.options))}</div>` : ''}${i.note ? `<div class="small" style="color:var(--warn)">“${esc(i.note)}”</div>` : ''}</div><span class="tnum">${rp(i.subtotal)}</span></div>`).join('')}
      <div class="col tnum" style="gap:4px;margin-top:10px">
        <div class="row between muted"><span>Subtotal</span><span>${rp(o.subtotal)}</span></div>
        ${o.promo_discount ? `<div class="row between" style="color:var(--ok)"><span>🎁 ${esc(o.promo_name || 'Promo')}</span><span>−${rp(o.promo_discount)}</span></div>` : ''}
        ${o.discount ? `<div class="row between" style="color:var(--ok)"><span>Diskon</span><span>−${rp(o.discount)}</span></div>` : ''}
        ${o.points_discount ? `<div class="row between" style="color:var(--ok)"><span>⭐ Tukar poin</span><span>−${rp(o.points_discount)}</span></div>` : ''}
        ${o.service ? `<div class="row between muted"><span>Service</span><span>${rp(o.service)}</span></div>` : ''}
        ${o.tax ? `<div class="row between muted"><span>${esc(S.settings.tax_label || 'Pajak')}</span><span>${rp(o.tax)}</span></div>` : ''}
        <div class="row between" style="font-weight:800;font-size:17px"><span>Total</span><span>${rp(o.total)}</span></div>
        ${o.points_earned ? `<div class="notify-on" style="margin-top:8px">⭐ Kamu dapat +${o.points_earned} poin member!</div>` : ''}
      </div>
    </div>
    ${!cancelled && o.kitchen_status !== 'served' ? `<div id="t-notify-box" style="margin-top:12px"></div>` : ''}
    <div class="help-row"><button class="btn btn-lg" id="t-again">🔁 Pesan sama lagi</button><button class="btn btn-primary btn-lg" id="t-more">＋ Menu lain</button></div>
    <div class="center muted small" style="margin-top:18px">Halaman ini update otomatis. Simpan link ini untuk cek status kapan saja.</div>
  </div>`;
  $('#t-back').onclick = () => { S.tracking = null; const u = new URL(location.href); u.searchParams.delete('o'); history.pushState({}, '', u); renderMenu(); };
  $('#t-more').onclick = $('#t-back').onclick;
  $('#t-again').onclick = () => {
    let added = 0;
    for (const i of o.items) {
      const p = S.products.find((x) => x.id === i.product_id);
      if (!p || p.sold_out) continue;
      const opts = (i.options || []).filter((op) => p.options.some((g) => g.name === op.group && g.choices.some((c) => c.name === op.choice)));
      S.cart.push({ key: uid(), product_id: p.id, qty: i.qty, options: opts, note: i.note || '' }); added++;
    }
    saveCart(); haptic();
    if (!added) return toast('Menu di pesanan ini sedang tidak tersedia', 'warn');
    toast(`${added} menu ditambahkan ke keranjang`, 'ok');
    $('#t-back').onclick(); setTimeout(openCart, 150);
  };
  drawNotify(o);
  $$('[data-code]').forEach((b) => (b.onclick = () => track(b.dataset.code)));
  const call = async (reason) => {
    try { await api.post('/api/public/call-waiter', { table_token: TOKEN, reason }); toast(reason === 'bill' ? '🧾 Bill segera diantar ke mejamu' : '🙋 Pelayan segera datang', 'ok'); }
    catch (e) { toast(e.message, 'bad'); }
  };
  if ($('#t-waiter')) { $('#t-waiter').onclick = () => call('help'); $('#t-bill').onclick = () => call('bill'); }
}

// ================================================================ NOTIFIKASI PESANAN SIAP
async function drawNotify(o) {
  const box = $('#t-notify-box'); if (!box) return;
  const codes = store.get('effixia_push_codes', []);
  if (codes.includes(o.code) && (await pushActive())) { box.innerHTML = '<div class="notify-on">🔔 Kamu akan dapat notifikasi saat pesanan siap — boleh tutup halaman ini.</div>'; return; }
  // sudah pernah mengizinkan → langsung daftarkan pesanan baru tanpa bertanya
  if (pushSupported() && Notification.permission === 'granted' && !codes.includes(o.code)) {
    try { await enablePush({ order_code: o.code }); store.set('effixia_push_codes', [...codes, o.code].slice(-20)); return drawNotify(o); } catch { }
  }
  if (pushSupported() && !(isIOS && !isStandalone())) {
    box.innerHTML = '<button class="btn btn-soft btn-lg btn-block" id="t-notify">🔔 Kabari saya saat pesanan siap</button>';
    $('#t-notify').onclick = async () => {
      try { await enablePush({ order_code: o.code }); store.set('effixia_push_codes', [...codes, o.code].slice(-20)); haptic(); toast('Siap! Kamu akan dikabari 🔔', 'ok'); drawNotify(o); }
      catch (e) { toast(e.message, 'bad'); }
    };
  } else if (isIOS && !isStandalone() && window.isSecureContext) {
    box.innerHTML = '<button class="btn btn-soft btn-lg btn-block" id="t-inst">📲 Install app untuk notifikasi pesanan siap</button>';
    $('#t-inst').onclick = () => doInstall(S.settings.store_name);
  }
}
