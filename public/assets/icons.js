/* Effixia — ikon garis (gaya Lucide, stroke 2, viewBox 24). Dipakai menggantikan emoji di elemen UI. */
(function () {
  const P = {
    receipt: 'M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z|M8 8h8|M8 12h8|M8 16h5',
    clipboard: 'M9 4h6v3H9z|M15 5h2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2|M9 12h6|M9 16h4',
    table: 'M3 9h18|M5 9v11|M19 9v11|M7 5h10l2 4H5z',
    users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2|C9 7 4|M22 21v-2a4 4 0 0 0-3-3.9|M16 3.1a4 4 0 0 1 0 7.8',
    history: 'M3 12a9 9 0 1 0 3-6.7L3 8|M3 3v5h5|M12 7v5l4 2',
    clock: 'C12 12 10|M12 6v6l4 2',
    bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9|M10.3 21a1.9 1.9 0 0 0 3.4 0',
    menu: 'M4 6h16|M4 12h16|M4 18h16',
    search: 'C11 11 8|M21 21l-4.3-4.3',
    plus: 'M12 5v14|M5 12h14', minus: 'M5 12h14', x: 'M18 6 6 18|M6 6l12 12', check: 'M20 6 9 17l-5-5',
    chevronRight: 'M9 18l6-6-6-6', chevronLeft: 'M15 18l-6-6 6-6', more: 'C5 12 1|C12 12 1|C19 12 1',
    save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z|M17 21v-8H7v8|M7 3v5h8',
    chef: 'M6 13.9A4 4 0 0 1 7.5 6.2a5 5 0 0 1 9 0A4 4 0 0 1 18 13.9V21H6Z|M6 17h12',
    tag: 'M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4Z|C7.5 7.5 1',
    note: 'M12 20h9|M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z', edit: 'M12 20h9|M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z',
    printer: 'M6 9V2h12v7|M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2|M6 14h12v8H6z',
    message: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
    card: 'M2 5h20v14H2z|M2 10h20', wallet: 'M19 7V4H5a2 2 0 0 0 0 4h15v4|M3 6v12a2 2 0 0 0 2 2h15v-4|M18 12a2 2 0 0 0 0 4h4v-4Z',
    cash: 'M2 6h20v12H2z|C12 12 2|M6 12h.01|M18 12h.01',
    trash: 'M3 6h18|M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6|M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
    download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4|M7 10l5 5 5-5|M12 15V3', upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4|M17 8l-5-5-5 5|M12 3v12',
    camera: 'M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3Z|C12 13 3',
    chart: 'M3 3v18h18|M7 16v-5|M12 16V8|M17 16v-9', trend: 'M22 7l-8.5 8.5-5-5L2 17|M16 7h6v6',
    box: 'M21 8 12 3 3 8v8l9 5 9-5Z|M3 8l9 5 9-5|M12 13v8', folder: 'M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9L9.6 3.9A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z',
    gift: 'M3 8h18v4H3z|M12 8v13|M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7|M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5',
    star: 'M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1Z',
    sparkles: 'M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2Z|M19 3v4|M21 5h-4',
    shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z', settings: 'C12 12 3|M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z',
    database: 'E12 5 9 3|M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5|M3 12c0 1.7 4 3 9 3s9-1.3 9-3',
    tv: 'M2 7h20v13H2z|M17 2l-5 5-5-5', phone: 'M7 2h10v20H7z|M11 18h2', monitor: 'M2 3h20v14H2z|M8 21h8|M12 17v4',
    hand: 'M18 11V6a2 2 0 0 0-4 0v5|M14 10V4a2 2 0 0 0-4 0v6|M10 10.5V6a2 2 0 0 0-4 0v8|M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-6-2.4l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15',
    maximize: 'M8 3H5a2 2 0 0 0-2 2v3|M21 8V5a2 2 0 0 0-2-2h-3|M3 16v3a2 2 0 0 0 2 2h3|M16 21h3a2 2 0 0 0 2-2v-3',
    moon: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z', lock: 'M5 11h14v11H5z|M7 11V7a5 5 0 0 1 10 0v4', link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.8 1.7|M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
    scissors: 'C6 6 3|C6 18 3|M20 4 8.1 15.9|M14.5 14.5 20 20|M8.1 8.1 12 12', repeat: 'M17 1l4 4-4 4|M3 11V9a4 4 0 0 1 4-4h14|M7 23l-4-4 4-4|M21 13v2a4 4 0 0 1-4 4H3',
    megaphone: 'M3 11l18-5v12L3 14v-3z|M11.6 16.8a3 3 0 1 1-5.8-1.6', undo: 'M9 14 4 9l5-5|M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
    flame: 'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3.3.4 1.4 1.5 2.8 2.5 2.8Z',
    utensils: 'M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2|M7 2v20|M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7',
    bag: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z|M3 6h18|M16 10a4 4 0 0 1-8 0',
    bike: 'C5.5 17.5 3.5|C18.5 17.5 3.5|M15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm-3 11.5V14l-3-3 4-3 2 3h2',
    inbox: 'M22 12h-6l-2 3h-4l-2-3H2|M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.8 1.1Z',
    refresh: 'M21 12a9 9 0 0 1-9 9 9.8 9.8 0 0 1-6.7-2.7L3 16|M3 12a9 9 0 0 1 9-9 9.8 9.8 0 0 1 6.7 2.7L21 8|M21 3v5h-5|M3 21v-5h5',
    file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z|M14 2v6h6|M8 13h8|M8 17h5', calendar: 'M3 4h18v18H3z|M16 2v4|M8 2v4|M3 10h18',
    store: 'M3 9l1.5-5h15L21 9|M4 9v11h16V9|M3 9c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3|M10 20v-5h4v5',
    coins: 'C8 8 6|M18.1 10.4A6 6 0 1 1 10.3 18|M7 6h1v4|M16.7 13.9l.7.7-2.8 2.8',
    percent: 'M19 5 5 19|C6.5 6.5 2.5|C17.5 17.5 2.5', eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z|C12 12 3',
    logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4|M16 17l5-5-5-5|M21 12H9', home: 'M3 10l9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z|M9 22V12h6v10',
    qr: 'M3 3h7v7H3z|M14 3h7v7h-7z|M3 14h7v7H3z|M14 14h3v3h-3z|M20 14v.01|M14 20h.01|M17 17h4v4',
    split: 'M16 3h5v5|M8 3H3v5|M12 22v-8.3a4 4 0 0 0-1.2-2.8L3 3|M21 3l-7.8 7.8', share: 'C18 5 3|C6 12 3|C18 19 3|M8.6 13.5l6.8 4|M15.4 6.5l-6.8 4',
    user: 'C12 8 4|M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1', globe: 'C12 12 10|M2 12h20|M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20',
    info: 'C12 12 10|M12 16v-4|M12 8h.01', alert: 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z|M12 9v4|M12 17h.01',
  };
  function svg(name, size = 18) {
    const d = P[name]; if (!d) return '';
    const parts = d.split('|').map((s) => {
      if (s[0] === 'C') { const [cx, cy, r] = s.slice(1).trim().split(/\s+/); return `<circle cx="${cx}" cy="${cy}" r="${r}"/>`; }
      if (s[0] === 'E') { const [cx, cy, rx, ry] = s.slice(1).trim().split(/\s+/); return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/>`; }
      return `<path d="${s}"/>`;
    }).join('');
    return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${parts}</svg>`;
  }
  // emoji UI → ikon (hanya emoji di AWAL teks tombol/nav/judul; emoji produk & konten tidak disentuh)
  const MAP = {
    '🧾': 'receipt', '📋': 'clipboard', '🪑': 'table', '🧍': 'users', '🕘': 'history', '🔔': 'bell', '☰': 'menu', '💾': 'save', '👨‍🍳': 'chef',
    '🏷️': 'tag', '🏷': 'tag', '📝': 'note', '🖨': 'printer', '🖨️': 'printer', '💬': 'message', '💳': 'card', '💸': 'cash', '💵': 'cash', '✏️': 'edit',
    '🗑': 'trash', '🗑️': 'trash', '⬇': 'download', '⬆': 'upload', '📷': 'camera', '📊': 'chart', '📈': 'trend', '🍔': 'box', '🗂️': 'folder', '🎁': 'gift',
    '📦': 'box', '👥': 'users', '⏱': 'clock', '🧠': 'sparkles', '🛡️': 'shield', '⚙️': 'settings', '📺': 'tv', '📱': 'phone', '🖥': 'monitor',
    '🙋': 'hand', '⛶': 'maximize', '🌓': 'moon', '🔐': 'lock', '🔗': 'link', '✂️': 'scissors', '🔁': 'repeat', '📣': 'megaphone', '↩': 'undo', '🔥': 'flame',
    '🍽': 'utensils', '🍽️': 'utensils', '🛍': 'bag', '🛵': 'bike', '👛': 'wallet', '📥': 'inbox', '🚮': 'trash', '♻️': 'refresh', '📄': 'file', '📅': 'calendar',
    '🔍': 'search', '🏪': 'store', '💰': 'coins', '📲': 'phone', '🔒': 'lock', '＋': 'plus', '⋯': 'more', '🧪': 'sparkles', '⭐': 'star', '❤️': '', '🐢': 'clock',
    '✨': 'sparkles', '🏆': 'trend', '👤': 'user', '🇬🇧': '', '🇮🇩': '', '⏻': 'logout', '🔥 ': 'flame', '👁': 'eye', '🟢': 'wallet', '⚠️': 'alert', '⚠': 'alert', '💡': 'info', '🔳': 'qr', '🟣': 'wallet', '🟠': 'wallet', '🔵': 'wallet', '🏦': 'store',
  };
  const KEYS = Object.keys(MAP).sort((a, b) => b.length - a.length);
  const SEL = '.btn, .nav button, .tabbar button, .side a.nav, .seg button, .chip:not([data-id]):not([data-c]), h1, h2, h3, .meta-btn, .label, .badge, .method, .notify-on, .area-title, .sep';
  function iconifyEl(el) {
    if (el.dataset.ic || el.closest('[data-noic]')) return;
    // cari node teks pertama yang tidak kosong
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n; while ((n = w.nextNode()) && !n.nodeValue.trim());
    if (!n) return;
    const t = n.nodeValue.replace(/^\s+/, '');
    const k = KEYS.find((x) => t.startsWith(x));
    if (!k) return;
    el.dataset.ic = '1';
    const name = MAP[k];
    n.nodeValue = t.slice(k.length).replace(/^[\s️]+/, '');
    if (!name) return; // emoji dihapus tanpa ikon
    const span = document.createElement('span'); span.className = 'ic-wrap'; span.innerHTML = svg(name, el.matches('h1,h2') ? 22 : el.matches('.tabbar button') ? 22 : 17);
    n.parentNode.insertBefore(span, n);
  }
  function iconify(root = document.body) { if (!root.querySelectorAll) return; if (root.matches?.(SEL)) iconifyEl(root); root.querySelectorAll(SEL).forEach(iconifyEl); }
  let pending = false;
  const start = () => {
    iconify();
    new MutationObserver(() => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; iconify(); }); }).observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.ic = svg; window.iconify = iconify;
})();
