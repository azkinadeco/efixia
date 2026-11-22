/* Effixia — mesin harga bersama (dipakai server & semua aplikasi, jadi hasilnya selalu sama)
 * Urutan: subtotal → promo otomatis → diskon manual / voucher → tukar poin → service → pajak → pembulatan
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Pricing = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const hm = (d) => d.getHours() * 60 + d.getMinutes();
  const toMin = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const list = (v) => (Array.isArray(v) ? v : typeof v === 'string' && v ? (() => { try { return JSON.parse(v); } catch { return []; } })() : []);

  /** apakah promo berlaku di waktu `d` */
  function isActive(p, d = new Date()) {
    if (!p || !p.active) return false;
    const date = ymd(d);
    if (p.start_date && date < p.start_date) return false;
    if (p.end_date && date > p.end_date) return false;
    const days = list(p.days);
    if (days.length && !days.includes(d.getDay())) return false;
    const a = toMin(p.start_time); const b = toMin(p.end_time);
    if (a != null && b != null) { const t = hm(d); if (a <= b ? t < a || t >= b : t < a && t >= b) return false; }
    return true;
  }
  /** potongan dari satu promo untuk daftar item [{product_id, category_id, unit_price, qty}] */
  function promoAmount(p, items) {
    const pids = list(p.product_ids); const cids = list(p.category_ids);
    const eligible = items.filter((i) => (!pids.length && !cids.length) || pids.includes(i.product_id) || cids.includes(i.category_id));
    const eligSub = eligible.reduce((a, i) => a + i.unit_price * i.qty, 0);
    const total = items.reduce((a, i) => a + i.unit_price * i.qty, 0);
    if (!eligSub || total < (p.min_spend || 0)) return 0;
    if (p.type === 'percent') {
      let d = Math.floor((eligSub * Math.min(100, p.value || 0)) / 100);
      if (p.max_discount > 0) d = Math.min(d, p.max_discount);
      return d;
    }
    if (p.type === 'amount') return Math.min(p.value || 0, eligSub);
    if (p.type === 'bxgy') {
      // beli X gratis Y: tiap kelompok (X+Y) unit, unit termurah yang gratis
      const buy = Math.max(1, p.buy_qty || 1); const free = Math.max(1, p.free_qty || 1);
      const units = []; eligible.forEach((i) => { for (let k = 0; k < i.qty; k++) units.push(i.unit_price); });
      units.sort((x, y) => y - x);
      const groups = Math.floor(units.length / (buy + free));
      let d = 0;
      for (let g = 0; g < groups; g++) for (let f = 0; f < free; f++) d += units[g * (buy + free) + buy + f];
      return d;
    }
    return 0;
  }
  /** promo terbaik (tidak ditumpuk — pelanggan dapat yang paling untung) */
  function bestPromo(items, promos, d = new Date()) {
    let best = null;
    for (const p of promos || []) {
      if (!isActive(p, d)) continue;
      const amt = promoAmount(p, items);
      if (amt > 0 && (!best || amt > best.amount)) best = { promo: p, amount: amt };
    }
    return best;
  }
  /**
   * @param o.items     [{product_id, category_id, unit_price, qty}]
   * @param o.settings  {service_percent, tax_percent, rounding, points_value}
   * @param o.manual    {type:'percent'|'amount', value}
   * @param o.voucher   objek voucher (sudah divalidasi) atau null
   * @param o.points    jumlah poin yang ditukar
   */
  function totals({ items = [], promos = [], settings = {}, manual = {}, voucher = null, points = 0, date = new Date(), delivery = null }) {
    const subtotal = items.reduce((a, i) => a + i.unit_price * i.qty, 0);
    const bp = bestPromo(items, promos, date);
    const promo_discount = bp ? Math.min(bp.amount, subtotal) : 0;
    const after1 = subtotal - promo_discount;
    let discount = 0; let voucher_error = '';
    if (voucher) {
      if (subtotal < (voucher.min_spend || 0)) voucher_error = `Voucher berlaku min. belanja Rp${(voucher.min_spend || 0).toLocaleString('id-ID')}`;
      else {
        discount = voucher.type === 'percent' ? Math.floor((after1 * Math.min(100, voucher.value)) / 100) : voucher.value;
        if (voucher.max_discount > 0) discount = Math.min(discount, voucher.max_discount);
      }
    } else if (manual.type === 'percent') discount = Math.floor((after1 * Math.min(100, Math.max(0, manual.value || 0))) / 100);
    else if (manual.type === 'amount') discount = Math.max(0, manual.value || 0);
    discount = Math.min(discount, after1);
    const after2 = after1 - discount;
    const pv = Math.max(0, Number(settings.points_value || 0));
    let pts = Math.max(0, Math.floor(points || 0));
    if (pv > 0 && pts * pv > after2) pts = Math.floor(after2 / pv);
    const points_discount = pv > 0 ? pts * pv : 0;
    const base = after2 - points_discount;
    const service = Math.round((base * Number(settings.service_percent || 0)) / 100);
    const tax = Math.round(((base + service) * Number(settings.tax_percent || 0)) / 100);
    // ongkir toko (tidak kena pajak/service); gratis bila belanja setelah diskon ≥ batas
    const delivery_fee = delivery && delivery.fee > 0 && !(delivery.free_min > 0 && base >= delivery.free_min) ? Math.round(delivery.fee) : 0;
    let total = base + service + tax + delivery_fee;
    const r = Number(settings.rounding || 0);
    if (r > 0) total = Math.round(total / r) * r;
    return { delivery_fee, subtotal, promo_discount, promo_name: bp && promo_discount ? bp.promo.name : '', promo_id: bp?.promo.id || null,
      discount, points_redeemed: points_discount ? pts : 0, points_discount, service, tax, total, voucher_error };
  }
  /** deskripsi singkat promo untuk ditampilkan */
  function describe(p) {
    const what = p.type === 'percent' ? `Diskon ${p.value}%` : p.type === 'amount' ? `Potongan Rp${(p.value || 0).toLocaleString('id-ID')}` : `Beli ${p.buy_qty} gratis ${p.free_qty}`;
    const days = list(p.days);
    const when = [days.length && days.length < 7 ? days.map((x) => DAYS[x]).join(', ') : '', p.start_time && p.end_time ? `${p.start_time}–${p.end_time}` : ''].filter(Boolean).join(' · ');
    return [what, p.min_spend ? `min. Rp${p.min_spend.toLocaleString('id-ID')}` : '', when].filter(Boolean).join(' · ');
  }
  return { isActive, promoAmount, bestPromo, totals, describe };
});
