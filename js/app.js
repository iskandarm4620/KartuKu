/* ============================================================
   KartuKu — JavaScript.html (SPA, Optimistic UI, outbox sync)
   ============================================================ */
(function () {
  'use strict';
  var E = window.Engine;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var rp = E.fmtRp;
  var sum = function (a, f) { return a.reduce(function (x, y) { return x + f(y); }, 0); };
  var uid = function () { return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9); };
  var ic = function (n, cls) { return '<svg class="ic ' + (cls || '') + '" aria-hidden="true"><use href="#i-' + n + '"/></svg>'; };
  var hariLokal = function () { var d = new Date(); return E.iso(d.getFullYear(), d.getMonth() + 1, d.getDate()); };
  var angka = function (s) { return parseInt(String(s || '').replace(/[^\d]/g, ''), 10) || 0; };
  var desimal = function (s) { var x = parseFloat(String(s || '').replace(',', '.')); return isFinite(x) ? x : 0; };
  var fmtInput = function (n) { return n ? E.fmtAngka(n) : ''; };
  var debounce = function (f, ms) { var t; return function () { var a = arguments, c = this; clearTimeout(t); t = setTimeout(function () { f.apply(c, a); }, ms); }; };

  var LS = {
    get: function (k) { try { var v = localStorage.getItem('kartuku:' + k); return v == null ? null : JSON.parse(v); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem('kartuku:' + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    raw: function (k, s) { try { localStorage.setItem('kartuku:' + k, s); return true; } catch (e) { return false; } },
    del: function (k) { try { localStorage.removeItem('kartuku:' + k); } catch (e) { } }
  };

  // ── Konstanta tampilan ──
  var BANKS = [['BCA', 'BCA', 'blue'], ['Mandiri', 'MDR', 'green'], ['BNI', 'BNI', 'red'], ['BRI', 'BRI', 'blue'], ['CIMB Niaga', 'CIMB', 'red'],
    ['Permata', 'PMB', 'green'], ['Danamon', 'BDN', 'green'], ['OCBC', 'OCBC', 'red'], ['UOB', 'UOB', 'blue'], ['Maybank', 'MBB', 'blue'],
    ['HSBC', 'HSBC', 'red'], ['Citibank', 'CITI', 'blue']];
  var KAT = { Makan: 'utensils', Belanja: 'bag', Transportasi: 'car', Tagihan: 'receipt', Hiburan: 'film', Lainnya: 'dots' };
  var KAT_LIST = ['Makan', 'Belanja', 'Transportasi', 'Tagihan', 'Hiburan', 'Lainnya'];
  var WARNA = ['biru', 'navy', 'teal', 'graphite', 'plum'];
  var WARNA_HEX = { biru: '#2748D6', navy: '#2A2F5A', teal: '#0B7A63', graphite: '#3A3F4F', plum: '#6D3FD6' };
  var PALET = ['#2748D6', '#0A9F6F', '#F59E0B', '#8B5CF6', '#94A3B8', '#EC4899'];
  var PENG0 = { nama: '', emailAktif: true, email: '', waAktif: false, waNomor: '', hariPengingat: [7, 3, 1], jamKirim: '08:00', materai: 10000, ambang: 5000000, formatTanggal: 'panjang', limitGabungan: '[]' };

  // ── State ──
  var S = {
    data: { kartu: [], transaksi: [], cicilan: [], pembayaran: [], gambar: [], pengaturan: Object.assign({}, PENG0) },
    rev: '', gmap: {}, token: '', kunci: false, wa: { tokenAda: false, tokenSamar: '' },
    D: { kartu: {}, tagihan: [], cicilan: {} }, kmap: {}, hari: hariLokal(), queue: [], sync: 'ok', siap: false
  };
  var tgl = function (s) { return S.data.pengaturan.formatTanggal === 'angka' ? E.fmtTglAngka(s) : E.fmtTgl(s); };
  var tglP = function (s) { return S.data.pengaturan.formatTanggal === 'angka' ? E.fmtTglAngka(s).slice(0, 5) : E.fmtTglPendek(s); };

  function urutTrx() { S.data.transaksi.sort(function (a, b) { return a.tanggal < b.tanggal ? 1 : a.tanggal > b.tanggal ? -1 : (String(a.dibuat) < String(b.dibuat) ? 1 : -1); }); }
  function recalc() {
    S.hari = hariLokal();
    S.D = E.hitungSemua({ kartu: S.data.kartu, transaksi: S.data.transaksi, cicilan: S.data.cicilan, pembayaran: S.data.pembayaran, limitGabungan: S.data.pengaturan.limitGabungan }, S.hari);
    S.gmap = {}; (S.data.gambar || []).forEach(function (g) { S.gmap[g.id] = g.data; });
    S.kmap = {}; S.data.kartu.forEach(function (k) { S.kmap[k.id] = k; });
  }

  // ── Persistensi lokal (tampil instan saat dibuka) ──
  var persistT = 0;
  function persist() { clearTimeout(persistT); persistT = setTimeout(persistNow, 500); }
  function persistNow() {
    var snap = { data: S.data, rev: S.rev, kunci: S.kunci, wa: S.wa, t: Date.now() };
    // Bila penyimpanan browser penuh, jangan simpan sebagian: muat utuh dari server saat dibuka.
    if (!LS.raw('cache2', JSON.stringify(snap))) LS.del('cache2');
  }
  function saveQueue() { LS.set('queue', S.queue); }

  // ── Panggilan ke server ──
  function gas(fn) {
    var url = window.KARTUKU_CONFIG.GAS_URL, args = Array.prototype.slice.call(arguments, 1);
    if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) return Promise.reject(new Error('GAS_URL di js/config.js belum diisi.'));
    // text/plain agar tidak memicu preflight CORS yang tidak dilayani Apps Script
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: fn, args: args }) })
      .then(function (r) { if (!r.ok) throw new Error('Server menjawab ' + r.status + '.'); return r.json(); });
  }

  // ── Indikator sinkronisasi ──
  function setSync(st) { S.sync = st; var el = $('.sync'); if (el) { el.className = 'sync sync-' + st; $('.t', el).textContent = syncTeks(); el.title = syncTeks(); } }
  function syncTeks() { return S.sync === 'sync' ? 'Menyimpan…' : S.sync === 'offline' ? (S.queue.length + ' perubahan tertunda') : 'Tersinkron'; }

  // ── Outbox: antrean operasi, dikirim batch di latar belakang ──
  var flushing = false, flushT = 0, retry = 0, perluRefresh = false;
  function sched(ms) { clearTimeout(flushT); flushT = setTimeout(flush, ms == null ? 250 : ms); setSync('sync'); }
  function flush() {
    if (flushing) return Promise.resolve();
    if (!S.queue.length) { setSync('ok'); return Promise.resolve(); }
    flushing = true; setSync('sync');
    var batch = S.queue.slice(0, 60);
    return gas('syncOps', S.token, batch).then(function (r) {
      if (!r.success) {
        if (r.code === 'AUTH') { flushing = false; tampilkanKunci(); return; }
        throw new Error(r.message);
      }
      S.queue.splice(0, batch.length); saveQueue(); retry = 0; S.rev = r.data.rev;
      var gagal = r.data.hasil.filter(function (x) { return !x.ok; });
      if (gagal.length) { toast(gagal[0].msg || 'Sebagian perubahan ditolak server.', 'err'); perluRefresh = true; }
      flushing = false;
      if (S.queue.length) return flush();
      setSync('ok'); persist();
      if (perluRefresh) { perluRefresh = false; return segarkan(true); }
    }).catch(function (e) {
      flushing = false; retry++; setSync('offline');
      if (retry === 1) toast('Belum tersambung ke server. Perubahan disimpan dan dikirim otomatis.', 'warn');
      clearTimeout(flushT); flushT = setTimeout(flush, Math.min(30000, 1500 * Math.pow(2, retry)));
    });
  }
  function op(t, p) { S.queue.push({ id: uid(), t: t, p: p }); saveQueue(); sched(); }

  // ── Mutasi optimistic: UI & localStorage langsung, server menyusul ──
  function afterMut() { recalc(); refreshUI(); persist(); }
  function upsert(arr, obj) { var i = arr.findIndex(function (x) { return x.id === obj.id; }); if (i >= 0) arr[i] = obj; else arr.push(obj); }
  function simpanKartu(k, semua) {
    var lama = S.kmap[k.id];
    k.riwayat = semua || !lama ? '' : E.catatRiwayat(lama, k, hariLokal());
    upsert(S.data.kartu, k); op('kartu.simpan', k); afterMut();
  }
  function hapusKartu(id) {
    var lain = function (x) { return x.kartuId !== id; };
    S.data.kartu = S.data.kartu.filter(function (k) { return k.id !== id; });
    ['transaksi', 'cicilan', 'pembayaran'].forEach(function (n) { S.data[n] = S.data[n].filter(lain); });
    S.data.gambar = S.data.gambar.filter(function (g) { return g.id !== 'kartu:' + id; });
    op('kartu.hapus', { id: id }); afterMut();
  }
  function simpanGambar(id, data) {
    if (data) { upsert(S.data.gambar, { id: id, data: data }); op('gambar.simpan', { id: id, data: data }); }
    else { S.data.gambar = S.data.gambar.filter(function (g) { return g.id !== id; }); op('gambar.hapus', { id: id }); }
    afterMut();
  }
  // Pilih gambar dari perangkat, lalu kecilkan agar muat di satu sel Sheets.
  function pilihGambar(w, h, potong, mime, cb) {
    var inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = function () {
      var f = inp.files[0]; if (!f) return;
      var url = URL.createObjectURL(f), img = new Image();
      img.onerror = function () { toast('Berkas bukan gambar yang bisa dibaca.', 'err'); };
      img.onload = function () {
        var skala = 1, q = .85, data = '';
        do {
          var c = document.createElement('canvas'); c.width = Math.round(w * skala); c.height = Math.round(h * skala);
          var r = (potong ? Math.max : Math.min)(c.width / img.width, c.height / img.height), dw = img.width * r, dh = img.height * r;
          c.getContext('2d').drawImage(img, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
          data = c.toDataURL(mime, q); skala *= .85; q = Math.max(.5, q - .07);
        } while (data.length > 45000 && skala > .2);
        URL.revokeObjectURL(url); cb(data);
      };
      img.src = url;
    };
    inp.click();
  }
  var gambarSah = function (d) { return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]+$/.test(d || ''); };
  function gayaFace(d) { return gambarSah(d) ? ' style="background:linear-gradient(rgba(0,0,0,.25),rgba(0,0,0,.6)),url(\'' + d + '\') center/cover"' : ''; }
  function simpanTrx(t) { upsert(S.data.transaksi, t); urutTrx(); op('trx.simpan', t); afterMut(); }
  function hapusTrx(id) { S.data.transaksi = S.data.transaksi.filter(function (x) { return x.id !== id; }); op('trx.hapus', { id: id }); afterMut(); }
  function simpanCicilan(c) { upsert(S.data.cicilan, c); op('cicilan.simpan', c); afterMut(); }
  function hapusCicilan(id) { S.data.cicilan = S.data.cicilan.filter(function (x) { return x.id !== id; }); op('cicilan.hapus', { id: id }); afterMut(); }
  function tambahBayar(p) { upsert(S.data.pembayaran, p); op('bayar.tambah', p); afterMut(); }
  function hapusBayar(id) { S.data.pembayaran = S.data.pembayaran.filter(function (x) { return x.id !== id; }); op('bayar.hapus', { id: id }); afterMut(); }
  function simpanPeng(patch) { Object.assign(S.data.pengaturan, patch); op('set.simpan', patch); afterMut(); }

  // ── Ambil data dari server (stale-while-revalidate) ──
  function terapkanData(d) {
    S.data.kartu = d.kartu || []; S.data.transaksi = d.transaksi || []; S.data.cicilan = d.cicilan || []; S.data.pembayaran = d.pembayaran || []; S.data.gambar = d.gambar || [];
    S.data.pengaturan = Object.assign({}, PENG0, d.pengaturan || {}); S.rev = d.rev; urutTrx();
  }
  function terapkanMeta(d) { S.kunci = !!d.kunci; if (d.wa) S.wa = d.wa; }
  function segarkan(paksa) {
    if (S.queue.length || flushing) return flush();
    setSync('sync');
    return gas('getBootstrap', S.token, paksa ? '' : S.rev).then(function (r) {
      if (!r.success) { if (r.code === 'AUTH') { tampilkanKunci(); return; } throw new Error(r.message); }
      terapkanMeta(r.data);
      if (!r.data.tidakBerubah) { terapkanData(r.data); }
      S.siap = true; recalc(); sembunyikanBoot(); refreshUI(); persist(); setSync('ok');
    }).catch(function (e) {
      setSync('offline'); sembunyikanBoot();
      if (!S.data.kartu.length && !S.siap) toast('Gagal memuat data: ' + e.message, 'err', { label: 'Coba lagi', fn: function () { segarkan(true); } });
    });
  }
  // ── Toast ──
  function toast(msg, tipe, aksi) {
    var el = document.createElement('div'); el.className = 'toast ' + (tipe || '');
    el.innerHTML = '<span class="grow">' + esc(msg) + '</span>' + (aksi ? '<button type="button">' + esc(aksi.label) + '</button>' : '');
    if (aksi) $('button', el).onclick = function () { aksi.fn(); el.remove(); };
    var box = $('#toasts'); box.appendChild(el);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(function () { el.style.transition = 'opacity .25s'; el.style.opacity = '0'; setTimeout(function () { el.remove(); }, 260); }, aksi ? 6500 : 3800);
  }

  // ── Sheet / modal ──
  var sheets = [];
  function bukaSheet(o) {
    var layer = $('#sheetLayer'), scrim = document.createElement('div'), sh = document.createElement('div');
    scrim.className = 'scrim'; scrim.dataset.act = 'tutup-sheet';
    sh.className = 'sheet' + (o.modal ? ' modal' : ''); sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true'); sh.setAttribute('aria-label', o.title);
    sh.innerHTML = '<div class="grab"></div><div class="sheet-h"><h2 class="h2">' + esc(o.title) + '</h2><button type="button" class="icon-btn" data-act="tutup-sheet" aria-label="Tutup">' + ic('x') + '</button></div>' +
      '<div class="sheet-b">' + o.body + '</div>' + (o.footer ? '<div class="sheet-f ' + (o.horizontal ? 'h' : '') + '">' + o.footer + '</div>' : '');
    layer.appendChild(scrim); layer.appendChild(sh);
    var obj = { scrim: scrim, sh: sh, onClose: o.onClose, fokus: document.activeElement };
    sheets.push(obj); document.body.style.overflow = 'hidden';
    requestAnimationFrame(function () { scrim.classList.add('in'); sh.classList.add('in'); });
    var f = o.fokus ? $(o.fokus, sh) : null; if (f) setTimeout(function () { try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } var sb = $('.sheet-b', sh); if (sb) sb.scrollTop = 0; }, 120);
    return obj;
  }
  function tutupSheet(obj) {
    obj = obj || sheets[sheets.length - 1]; if (!obj) return;
    sheets = sheets.filter(function (x) { return x !== obj; });
    obj.scrim.classList.remove('in'); obj.sh.classList.remove('in');
    setTimeout(function () { obj.scrim.remove(); obj.sh.remove(); }, 260);
    if (!sheets.length) document.body.style.overflow = '';
    if (obj.fokus && obj.fokus.focus) { try { obj.fokus.focus({ preventScroll: true }); } catch (e) { } }
    if (obj.onClose) obj.onClose();
  }
  function konfirmasi(o) {
    return new Promise(function (res) {
      var selesai = false, s = bukaSheet({
        title: o.judul, modal: true, horizontal: true,
        body: '<p style="color:var(--muted)">' + esc(o.pesan || '') + '</p>',
        footer: '<button type="button" class="btn btn-s" data-act="tutup-sheet">Batal</button><button type="button" class="btn ' + (o.bahaya ? 'btn-d' : 'btn-p') + '" id="kkOk">' + esc(o.ok || 'Ya') + '</button>',
        onClose: function () { if (!selesai) res(false); }
      });
      $('#kkOk', s.sh).onclick = function () { selesai = true; res(true); tutupSheet(s); };
    });
  }

  // ── Router SPA (URL tidak pernah berubah; riwayat internal untuk tombol kembali) ──
  var V = {}, cur = { name: 'dashboard', params: {} }, stack = [], histOK = true;
  function pushHist() { try { history.pushState({ kk: 1 }, ''); } catch (e) { histOK = false; } }
  function go(name, params, o) {
    o = o || {}; params = params || {};
    if (o.tab) { stack = []; }
    else if (!o.ganti) { stack.push({ name: cur.name, params: cur.params, y: window.scrollY }); pushHist(); }
    tampil(name, params, 0);
  }
  function backInternal() {
    var prev = stack.pop();
    if (!prev) { if (cur.name !== 'dashboard') tampil('dashboard', {}, 0); return; }
    tampil(prev.name, prev.params, prev.y);
  }
  function kembali() { if (histOK && stack.length) { try { history.back(); return; } catch (e) { } } backInternal(); }
  window.addEventListener('popstate', function () { if (sheets.length) { tutupSheet(); pushHist(); return; } backInternal(); });
  function tampil(name, params, y) {
    cur = { name: name, params: params || {} };
    $$('.view').forEach(function (v) { v.classList.remove('active'); });
    var el = $('#v-' + name); el.classList.add('active');
    renderView(false); window.scrollTo(0, y || 0);
    try { el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true }); } catch (e) { }
  }
  function renderView(keep) {
    var v = V[cur.name]; if (!v) return;
    var el = $('#v-' + cur.name), y = window.scrollY;
    try { el.innerHTML = v.render(cur.params); if (v.after) v.after(el, cur.params); }
    catch (e) { el.innerHTML = '<div class="card empty"><p>Terjadi kesalahan menampilkan halaman.</p><button class="btn btn-p" data-act="muat-ulang">Muat ulang</button></div>'; if (window.console) console.error(e); }
    renderBar(); renderNav();
    if (keep) window.scrollTo(0, y);
  }
  function refreshUI() { if (!S.siap && !S.data.kartu.length) { /* tunggu data */ } if (V[cur.name] && !V[cur.name].form) renderView(true); else renderBar(); renderSide(); }

  function bellCount() { return S.D.tagihan.filter(function (b) { return b.terbit && b.sisa > 0 && b.hMin <= 3; }).length; }
  function renderBar() {
    var v = V[cur.name] || {}, cfg = v.bar ? (typeof v.bar === 'function' ? v.bar(cur.params) : v.bar) : { kind: 'main' }, n = bellCount();
    var html;
    if (cfg.kind === 'sub') {
      html = '<div class="left"><button type="button" class="bar-back" data-act="back">' + ic('back') + '<span>Kembali</span></button></div>' +
        '<div class="bar-center"><b class="clamp" style="display:block">' + esc(cfg.title) + '</b>' + (cfg.sub ? '<small>' + esc(cfg.sub) + '</small>' : '') + '</div><div class="right">' + (cfg.right || '') + '</div>';
    } else {
      html = '<div class="left"><span class="brand">' + ic('card') + 'KartuKu</span></div><div class="right">' +
        '<button type="button" class="sync sync-' + S.sync + '" data-act="sinkron" title="' + esc(syncTeks()) + '"><i class="dot"></i><span class="t">' + esc(syncTeks()) + '</span></button>' +
        '<button type="button" class="icon-btn" data-act="lonceng" aria-label="Pengingat tagihan' + (n ? ', ' + n + ' perlu perhatian' : '') + '">' + ic('bell') + (n ? '<span class="badge">' + n + '</span>' : '') + '</button>' +
        '<button type="button" class="icon-btn" data-go="pengaturan" aria-label="Pengaturan">' + ic('gear') + '</button></div>';
    }
    $('#topbar').innerHTML = html;
  }
  function renderNav() {
    var v = V[cur.name] || {}, cfg = typeof v.bar === 'function' ? v.bar(cur.params) : v.bar;
    document.body.classList.toggle('subpage', !!(cfg && cfg.kind === 'sub') || !!v.form);   // halaman form/detail: tanpa navigasi bawah (aksi sticky tidak tertutup)
    var tab = v.tab || '';
    $$('[data-go]').forEach(function (b) {
      if (!(b.classList.contains('nav-i') || b.classList.contains('side-i'))) return;
      var on = b.dataset.go === tab; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }
  function renderSide() {
    var a = S.data.kartu.filter(function (k) { return k.aktif; }).length;
    $('#sideFoot').innerHTML = '<div class="lbl muted">Total Kartu Aktif</div><div class="row between mt8"><b>' + a + ' / 30 Kartu</b></div><div class="bar mt8"><i style="width:' + Math.min(100, a / 30 * 100) + '%"></i></div>';
  }
  function sembunyikanBoot() { var b = $('#boot'); if (b && !b.classList.contains('out')) { b.classList.add('out'); setTimeout(function () { b.remove(); }, 300); } }

  // ── Delegasi event (tanpa onclick inline) ──
  var ACT = {}, INP = {}, CHG = {};
  document.addEventListener('click', function (e) {
    var g = e.target.closest('[data-go]');
    if (g && !g.dataset.act) { go(g.dataset.go, {}, { tab: !!(g.classList.contains('nav-i') || g.classList.contains('side-i')) }); return; }
    var a = e.target.closest('[data-act]');
    if (a && !a.disabled && ACT[a.dataset.act]) ACT[a.dataset.act](a, e);
  });
  document.addEventListener('keydown', function (e) {
    var t = e.target;
    if ((e.key === 'Enter' || e.key === ' ') && t.matches && t.matches('[role="button"][data-act]')) { e.preventDefault(); t.click(); }
    if (e.key === 'Escape' && sheets.length) tutupSheet();
    if (e.key === 'Enter' && t.matches && t.matches('#lockInp')) ACT.login();
  });
  document.addEventListener('input', function (e) { var el = e.target.closest('[data-in]'); if (el && INP[el.dataset.in]) INP[el.dataset.in](el, e); });
  document.addEventListener('change', function (e) { var el = e.target.closest('[data-ch]'); if (el && CHG[el.dataset.ch]) CHG[el.dataset.ch](el, e); });
  ACT['tutup-sheet'] = function () { tutupSheet(); };
  ACT.back = function () { kembali(); };
  ACT['muat-ulang'] = function () { segarkan(true); renderView(false); };
  ACT.sinkron = function () { toast(syncTeks() + '.', S.sync === 'offline' ? 'warn' : 'ok'); if (S.sync !== 'sync') { retry = 0; flush().then(function () { return segarkan(false); }); } };

  // ════════ KOMPONEN ════════
  function inisial(n) { var w = String(n || '?').trim().split(/\s+/); return (w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 3)).toUpperCase(); }
  function bankInfo(k) {
    var b = k.logo && k.logo !== 'inisial' ? BANKS.filter(function (x) { return x[0] === k.logo; })[0] : null;
    return b ? { kode: b[1], tone: b[2] } : { kode: inisial(k.bank || k.nama), tone: '' };
  }
  function tile(k, cls) {
    var g = k.logo && k.logo !== 'inisial' ? S.gmap['bank:' + k.logo] : '';
    if (gambarSah(g)) return '<span class="tile img ' + (cls || '') + '" aria-hidden="true"><img alt="" src="' + g + '"></span>';
    var b = bankInfo(k); return '<span class="tile ' + (b.tone ? 'tone-' + b.tone : '') + ' ' + (cls || '') + '" aria-hidden="true">' + esc(b.kode) + '</span>'; }
  function barCls(p) { return p >= 85 ? 'hi' : p >= 60 ? 'mid' : ''; }
  function stat(id) { return S.D.kartu[id] || { persen: 0, sisaLimit: 0, terpakai: 0, biayaTetap: 0 }; }
  function face(k, big) {
    var st = stat(k.id), p = Math.max(0, Math.min(100, st.persen));
    return '<article class="face g-' + esc(k.warna || 'biru') + (big ? ' big' : '') + '" data-act="buka-kartu" data-id="' + k.id + '" role="button" tabindex="0" aria-label="' + esc(k.nama) + ', sisa limit ' + rp(st.sisaLimit) + '"' + gayaFace(S.gmap['kartu:' + k.id]) + '>' +
      '<div class="face-top">' + tile(k, 'on-face') + '<span class="face-digit">•••• ' + esc(k.digit) + '</span></div>' +
      '<div class="face-name">' + esc(k.nama) + '</div>' +
      '<div class="bar on-face" role="progressbar" aria-valuenow="' + Math.round(p) + '" aria-valuemin="0" aria-valuemax="100" aria-label="Pemakaian limit"><i style="width:' + p + '%"></i></div>' +
      '<div class="face-foot"><div><span>' + (st.grup ? 'Limit gabungan' : 'Limit') + '</span><b>' + rp(st.grup ? st.grup.limit : k.limit) + '</b></div><div class="r"><span>Sisa limit</span><b>' + rp(st.sisaLimit) + '</b></div></div></article>';
  }
  function pillTagihan(b) {
    if (b.status === 'Berjalan') return '<span class="pill p-info">Berjalan</span>';
    if (b.status === 'Lunas') return '<span class="pill p-ok">Lunas</span>';
    if (b.terlambat) return '<span class="pill p-late">Terlambat</span>';
    if (b.status === 'Sebagian') return '<span class="pill p-warn">Sebagian</span>';
    if (b.segera) return '<span class="pill p-soon">Segera</span>';
    return '<span class="pill p-info">Belum bayar</span>';
  }
  function pillH(b) {
    if (b.status === 'Lunas' || !b.terbit) return '';
    if (b.hMin < 0) return '<span class="pill p-late">Lewat ' + (-b.hMin) + ' hari</span>';
    if (b.hMin === 0) return '<span class="pill p-soon">Hari ini</span>';
    return '<span class="pill p-soon">H-' + b.hMin + '</span>';
  }
  function compactRp(n) {
    var a = Math.abs(n); if (a >= 1e9) return 'Rp' + (n / 1e9).toFixed(2).replace(/\.?0+$/, '').replace('.', ',') + ' M';
    if (a >= 1e6) return 'Rp' + (n / 1e6).toFixed(2).replace(/\.?0+$/, '').replace('.', ',') + ' Jt'; return rp(n);
  }
  function donut(segs, total, label) {
    var r = 62, c = 2 * Math.PI * r, off = 0, arcs = '';
    segs.forEach(function (s) {
      var len = c * (s.v / total); if (len <= 0) return;
      arcs += '<circle cx="85" cy="85" r="' + r + '" fill="none" stroke="' + s.c + '" stroke-width="22" stroke-dasharray="' + Math.max(0, len - 1.5) + ' ' + (c - Math.max(0, len - 1.5)) + '" stroke-dashoffset="' + (-off) + '" transform="rotate(-90 85 85)"><title>' + esc(s.n) + ': ' + rp(s.v) + '</title></circle>';
      off += len;
    });
    return '<svg class="chart" viewBox="0 0 170 170" role="img" aria-label="' + esc(label) + '" style="max-width:190px;margin:0 auto"><circle cx="85" cy="85" r="' + r + '" fill="none" stroke="var(--line)" stroke-width="22"/>' + arcs +
      '<text x="85" y="80" text-anchor="middle">Total</text><text x="85" y="100" text-anchor="middle" style="fill:var(--ink);font-weight:700;font-size:14px">' + compactRp(total) + '</text></svg>';
  }
  function legend(segs, total) {
    return '<div class="legend">' + segs.map(function (s) { return '<div><i style="background:' + s.c + '"></i><span class="grow clamp">' + esc(s.n) + '</span><b>' + Math.round(s.v / total * 100) + '%</b></div>'; }).join('') + '</div>';
  }
  function barChart(items, label) {
    var W = 320, H = 190, L = 34, T = 14, B = 26, max = Math.max.apply(null, items.map(function (i) { return i.v; }).concat([1]));
    var unit = max >= 1e6 ? 1e6 : 1e3, nice = Math.ceil(max / unit / 1) * unit; if (nice / unit > 5) nice = Math.ceil(nice / (unit * 5)) * unit * 5;
    var plotH = H - T - B, bw = Math.min(34, (W - L - 8) / items.length * .58), step = (W - L - 8) / items.length, g = '';
    [0, .5, 1].forEach(function (f) {
      var y = T + plotH * (1 - f), v = nice * f;
      g += '<line x1="' + L + '" x2="' + (W - 4) + '" y1="' + y + '" y2="' + y + '" stroke="var(--line)"/><text x="' + (L - 6) + '" y="' + (y + 4) + '" text-anchor="end">' + (v === 0 ? '0' : (v >= 1e6 ? (v / 1e6).toFixed(v % 1e6 ? 1 : 0).replace('.', ',') + 'jt' : (v / 1e3) + 'rb')) + '</text>';
    });
    items.forEach(function (it, i) {
      var h = Math.max(it.v > 0 ? 3 : 0, plotH * it.v / nice), x = L + step * i + (step - bw) / 2, y = T + plotH - h;
      g += '<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + h + '" rx="6" fill="' + (it.hi ? 'var(--accent)' : 'var(--primary)') + '"><title>' + esc(it.l) + ': ' + rp(it.v) + '</title></rect>' +
        '<text x="' + (x + bw / 2) + '" y="' + (H - 8) + '" text-anchor="middle"' + (it.hi ? ' style="fill:var(--ink);font-weight:700"' : '') + '>' + esc(it.l) + '</text>';
    });
    return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(label) + '">' + g + '</svg>';
  }
  function emptyBox(icon, judul, teks, tombol) {
    return '<div class="empty">' + ic(icon, 'big') + '<div class="h3" style="color:var(--ink)">' + esc(judul) + '</div><p class="cap">' + esc(teks) + '</p>' + (tombol || '') + '</div>';
  }
  function rowTrx(t, o) {
    o = o || {}; var k = S.kmap[t.kartuId] || { nama: '—', digit: '' };
    return '<div class="swipe" data-swipe><div class="bg"><button type="button" class="e" data-act="edit-trx" data-id="' + t.id + '">' + ic('edit', 'sm') + 'Edit</button><button type="button" class="h" data-act="hapus-trx" data-id="' + t.id + '">' + ic('trash', 'sm') + 'Hapus</button></div>' +
      '<div class="fg" data-act="edit-trx" data-id="' + t.id + '" role="button" tabindex="0"><span class="cat">' + ic(KAT[t.kategori] || 'wallet') + '</span>' +
      '<div class="grow"><div class="b clamp">' + esc(t.ket || t.kategori || 'Transaksi') + '</div><div class="cap clamp">' + (o.tanggal ? tglP(t.tanggal) + ' • ' : '') + esc(k.nama) + (t.kategori ? ' • ' + esc(t.kategori) : '') + '</div></div>' +
      '<b class="neg" style="white-space:nowrap">-' + rp(t.nominal) + '</b>' +
      '<span class="row-act"><button type="button" class="icon-btn" data-act="hapus-trx" data-id="' + t.id + '" aria-label="Hapus transaksi">' + ic('trash') + '</button></span></div></div>';
  }
  function rowTagihan(b) {
    var k = S.kmap[b.kartuId]; if (!k) return '';
    return '<button type="button" class="li click" data-act="buka-tagihan" data-id="' + b.kartuId + '" data-p="' + b.periode + '">' + tile(k, 'sm') +
      '<div class="grow"><div class="b clamp">' + esc(k.nama) + '</div><div class="row gap4 mt8" style="margin-top:4px">' + pillTagihan(b) + '</div></div><b>' + rp(b.sisa) + '</b></button>';
  }

  // ════════ DASHBOARD ════════
  V.dashboard = {
    tab: 'dashboard', bar: { kind: 'main' },
    render: function () {
      var kartu = S.data.kartu, D = S.D, nama = S.data.pengaturan.nama;
      if (!kartu.length) {
        return '<div class="h1-desk"><div><h1 class="h1">Selamat datang' + (nama ? ', ' + esc(nama) : '') + '</h1><p class="cap mt8">Mulai dengan menambahkan kartu kredit pertama Anda.</p></div></div>' +
          '<div class="card">' + emptyBox('card', 'Belum ada kartu kredit', 'Tambahkan kartu beserta limit, tanggal statement, dan jatuh tempo. Setelah itu catat transaksi dengan tombol +.', '<button class="btn btn-p" data-act="tambah-kartu">' + ic('plus') + 'Tambah kartu pertama</button>') + '</div>';
      }
      var aktif = kartu.filter(function (k) { return k.aktif; }); if (!aktif.length) aktif = kartu;
      var bln = S.hari.slice(0, 7), terbit = D.tagihan.filter(function (b) { return b.terbit; });
      var bulanIni = terbit.filter(function (b) { return b.jatuhTempo.slice(0, 7) === bln; });
      var totalBln = sum(bulanIni, function (b) { return b.total; }), bayarBln = sum(bulanIni, function (b) { return Math.min(b.dibayar, b.total); });
      var belum = terbit.filter(function (b) { return b.sisa > 0; }).sort(function (a, b) { return a.jatuhTempo < b.jatuhTempo ? -1 : a.jatuhTempo > b.jatuhTempo ? 1 : 0; }), dekat = belum[0];
      var perKartu = {}, tot = 0;
      S.data.transaksi.forEach(function (t) { if (t.tanggal.slice(0, 7) === bln) { perKartu[t.kartuId] = (perKartu[t.kartuId] || 0) + t.nominal; tot += t.nominal; } });
      var segs = Object.keys(perKartu).map(function (id) { return { n: (S.kmap[id] || { nama: '—' }).nama, v: perKartu[id] }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 6).map(function (s, i) { s.c = PALET[i]; return s; });
      var cics = S.data.cicilan.filter(function (c) { return D.cicilan[c.id] && !D.cicilan[c.id].lunas; }).slice(0, 3);
      var terbaru = S.data.transaksi.slice(0, 5);

      var h = '<div class="h1-desk only-d"><div><h1 class="h1">Dashboard</h1><p class="cap mt8">Ringkasan pemakaian kartu kredit dan tagihan Anda bulan ini.</p></div><button class="btn btn-p" data-act="tambah-trx">' + ic('plus') + 'Tambah Transaksi</button></div>';
      h += '<div class="only-m mb16"><div class="cap">Selamat datang' + '</div><h1 class="h2">' + esc(nama || 'Pemilik KartuKu') + '</h1></div>';
      h += '<div class="dash">';
      h += '<section class="c8" aria-label="Kartu saya"><div class="row between mb8"><h2 class="h3">Kartu Saya</h2><button class="link" data-go="kartu">Lihat Semua (' + kartu.length + ')</button></div>' +
        '<div class="carousel" id="carousel">' + aktif.map(function (k) { return face(k); }).join('') + '</div>' + (aktif.length > 1 ? '<div class="dots only-m" id="dots">' + aktif.map(function (k, i) { return '<i class="' + (i ? '' : 'on') + '"></i>'; }).join('') + '</div>' : '') + '</section>';
      h += '<section class="c4 stack" style="gap:12px" aria-label="Ringkasan"><div class="grid2 sumgrid">' +
        '<div class="stat"><div class="cap">Tagihan bulan ini</div><div class="hero" style="font-size:24px;margin-top:10px">' + rp(totalBln) + '</div><div class="cap mt8">' + (bulanIni.length ? 'Terbayar ' + rp(bayarBln) : 'Tidak ada yang jatuh tempo') + '</div></div>' +
        '<div class="stat"><div class="row between"><span class="cap">Jatuh tempo terdekat</span>' + (dekat ? pillH(dekat) : '') + '</div>' +
        (dekat ? '<div class="h3 mt8 clamp">' + esc((S.kmap[dekat.kartuId] || {}).nama) + '</div><div class="cap">' + tgl(dekat.jatuhTempo) + '</div>' : '<div class="h3 mt8 pos">Semua lunas</div><div class="cap">Tidak ada tagihan tertunda</div>') + '</div></div></section>';
      var jalan = aktif.map(function (k) {
        return D.tagihan.filter(function (b) { return b.kartuId === k.id && !b.terbit; }).sort(function (a, b) { return a.periode < b.periode ? -1 : 1; })[0] || { kartuId: k.id, total: 0 };
      });
      h += '<section class="card c12" aria-label="Tagihan berjalan per kartu"><div class="card-h"><h2 class="h3">Tagihan Berjalan per Kartu</h2><b>' + rp(sum(jalan, function (b) { return b.total; })) + '</b></div>' +
        jalan.map(function (b) {
          var k = S.kmap[b.kartuId];
          return '<button type="button" class="li click" data-act="' + (b.periode ? 'buka-tagihan' : 'buka-kartu') + '" data-id="' + k.id + '" data-p="' + (b.periode || '') + '">' + tile(k, 'sm') +
            '<div class="grow"><div class="b clamp">' + esc(k.nama) + '</div><div class="cap">' + (b.periode ? E.labelPeriode(b.periode) + ' · jatuh tempo ' + tgl(b.jatuhTempo) : 'Belum ada tagihan berjalan') + '</div></div><b>' + rp(b.total) + '</b></button>';
        }).join('') + '</section>';
      h += '<section class="card c4" aria-label="Tagihan jatuh tempo"><div class="card-h"><h2 class="h3">Tagihan Jatuh Tempo</h2><button class="link" data-act="buka-tagihan-semua">Semua</button></div>' +
        (belum.length ? belum.slice(0, 4).map(rowTagihan).join('') : emptyBox('check', 'Tidak ada tagihan tertunda', 'Semua tagihan terbit sudah lunas.')) + '</section>';
      h += '<section class="card c4" aria-label="Pemakaian per kartu"><div class="card-h"><h2 class="h3">Pemakaian per kartu</h2><span class="cap">' + E.labelPeriode(bln).replace(/^(\S+)\s/, function (m, a) { return a + ' '; }) + '</span></div>' +
        (tot ? donut(segs, tot, 'Pemakaian per kartu bulan ini') + legend(segs, tot) : emptyBox('chart', 'Belum ada transaksi', 'Transaksi bulan ini akan tampil di sini.')) + '</section>';
      h += '<section class="card c4" aria-label="Ringkasan cicilan"><div class="card-h"><h2 class="h3">Ringkasan Cicilan</h2><button class="link" data-go="cicilan">Detail</button></div>' +
        (cics.length ? cics.map(function (c) { var d = D.cicilan[c.id]; return '<div class="mb16"><div class="row between"><b class="clamp">' + esc(c.ket) + '</b><span class="link">' + d.ke + ' / ' + c.tenor + ' bln</span></div><div class="row between cap"><span>' + rp(d.perBulan) + ' / bln</span><span>' + Math.round(d.ke / c.tenor * 100) + '%</span></div><div class="bar mt8"><i style="width:' + (d.ke / c.tenor * 100) + '%"></i></div></div>'; }).join('') : emptyBox('calendar', 'Tidak ada cicilan aktif', 'Cicilan baru akan muncul di sini.')) + '</section>';
      h += '<section class="card c12" aria-label="Transaksi terbaru"><div class="card-h"><h2 class="h3">Transaksi Terbaru</h2><button class="link" data-go="transaksi">Lihat semua →</button></div>' +
        (terbaru.length ? '<div class="only-m">' + terbaru.map(function (t) { return rowTrx(t, { tanggal: 1 }); }).join('') + '</div>' +
          '<div class="only-d tbl-wrap"><table class="tbl"><thead><tr><th>Tanggal</th><th>Keterangan</th><th>Kartu</th><th>Kategori</th><th class="r">Nominal</th></tr></thead><tbody>' +
          terbaru.map(function (t) { var k = S.kmap[t.kartuId] || { nama: '—' }; return '<tr><td>' + tgl(t.tanggal) + '</td><td class="b">' + esc(t.ket || '—') + '</td><td>' + esc(k.nama) + '</td><td>' + (t.kategori ? '<span class="tag">' + esc(t.kategori) + '</span>' : '') + '</td><td class="r neg b">-' + rp(t.nominal) + '</td></tr>'; }).join('') + '</tbody></table></div>'
          : emptyBox('wallet', 'Belum ada transaksi', 'Tekan tombol + untuk mencatat transaksi pertama.', '<button class="btn btn-p sm" data-act="tambah-trx">' + ic('plus') + 'Tambah transaksi</button>')) + '</section>';
      return h + '</div>';
    },
    after: function (el) {
      var car = $('#carousel', el), dots = $$('#dots i', el);
      if (car && dots.length) car.addEventListener('scroll', debounce(function () {
        var f = car.children[0]; if (!f) return; var i = Math.round(car.scrollLeft / (f.offsetWidth + 12)); dots.forEach(function (d, j) { d.classList.toggle('on', j === i); });
      }, 40), { passive: true });
    }
  };
  ACT['buka-kartu'] = function (el) { go('kartu-detail', { id: el.dataset.id }); };
  ACT['buka-tagihan'] = function (el) { go('tagihan-detail', { id: el.dataset.id, p: el.dataset.p }); };
  ACT['buka-tagihan-semua'] = function () { go('tagihan', {}); };
  ACT.lonceng = function () { go('tagihan', { status: 'Belum bayar' }); };
  ACT['tambah-kartu'] = function () { go('kartu-form', {}); };

  // ════════ KARTU: DAFTAR ════════
  var kartuUI = { q: '', f: 'Semua' };
  function listKartuHTML() {
    var q = kartuUI.q.toLowerCase(), arr = S.data.kartu.filter(function (k) {
      return (kartuUI.f === 'Semua' || (kartuUI.f === 'Aktif') === !!k.aktif) && (!q || (k.nama + ' ' + k.bank + ' ' + k.digit).toLowerCase().indexOf(q) >= 0);
    });
    if (!S.data.kartu.length) return '<div class="card dashed">' + emptyBox('card', 'Belum ada kartu', 'Tambahkan kartu kredit pertama Anda.', '<button class="btn btn-o" data-act="tambah-kartu">Tambah Kartu</button>') + '</div>';
    if (!arr.length) return '<div class="card">' + emptyBox('search', 'Kartu tidak ditemukan', 'Coba kata kunci atau filter lain.') + '</div>';
    return '<div class="stack cardlist">' + arr.map(function (k) {
      var st = stat(k.id), p = Math.max(0, Math.min(100, st.persen));
      return '<button type="button" class="card click" style="text-align:left;width:100%;' + (k.aktif ? '' : 'opacity:.62') + '" data-act="buka-kartu" data-id="' + k.id + '">' +
        '<div class="row">' + tile(k) + '<div class="grow"><div class="h3 clamp">' + esc(k.nama) + (k.aktif ? '' : ' <span class="pill p-line">Nonaktif</span>') + '</div><div class="cap">' + esc(k.bank) + ' · •••• ' + esc(k.digit) + '</div></div>' + ic('chev') + '</div>' +
        '<div class="row between mt16"><div><div class="cap">' + (st.grup ? 'Limit gabungan' : 'Limit') + '</div><div class="b">' + rp(st.grup ? st.grup.limit : k.limit) + '</div></div><div class="r"><div class="cap">Sisa limit</div><div class="b' + (st.sisaLimit < 0 || p >= 85 ? ' neg' : '') + '">' + rp(st.sisaLimit) + '</div></div></div>' +
        '<div class="bar ' + barCls(p) + ' mt8"><i style="width:' + p + '%"></i></div>' +
        '<div class="row between cap mt8"><span>Statement tgl ' + k.tglStatement + ' · Jatuh tempo tgl ' + k.tglJatuhTempo + '</span><b class="' + (p >= 85 ? 'neg' : '') + '">' + Math.round(st.persen) + '%</b></div></button>';
    }).join('') + '</div>';
  }
  V.kartu = {
    tab: 'kartu', bar: { kind: 'main' },
    render: function () {
      return '<div class="row between mb16"><h1 class="h1">Kartu Saya</h1><button class="btn btn-p sm" data-act="tambah-kartu">' + ic('plus') + 'Tambah Kartu</button></div>' +
        '<div class="field" style="margin-bottom:12px"><div class="pre" style="position:relative"><span style="position:absolute;left:14px;top:14px;color:var(--muted)">' + ic('search') + '</span><input class="inp" style="padding-left:44px" type="search" id="qKartu" placeholder="Cari kartu atau bank…" data-in="q-kartu" value="' + esc(kartuUI.q) + '" aria-label="Cari kartu"></div></div>' +
        '<div class="chips mb16" role="group" aria-label="Filter">' + ['Semua', 'Aktif', 'Nonaktif'].map(function (f) { return '<button type="button" class="chip ' + (kartuUI.f === f ? 'on' : '') + '" data-act="f-kartu" data-f="' + f + '">' + f + '</button>'; }).join('') + '</div>' +
        '<div id="kartuList">' + listKartuHTML() + '</div>';
    }
  };
  INP['q-kartu'] = debounce(function (el) { kartuUI.q = el.value; $('#kartuList').innerHTML = listKartuHTML(); }, 120);
  ACT['f-kartu'] = function (el) { kartuUI.f = el.dataset.f; renderView(true); };

  // ════════ KARTU: DETAIL ════════
  var detailTab = 'Tagihan';
  V['kartu-detail'] = {
    tab: 'kartu',
    bar: function (p) { var k = S.kmap[p.id]; return { kind: 'sub', title: k ? k.nama : 'Kartu', right: '<button type="button" class="icon-btn" data-act="ubah-kartu" data-id="' + p.id + '" aria-label="Ubah kartu">' + ic('edit') + '</button>' }; },
    render: function (p) {
      var k = S.kmap[p.id]; if (!k) return '<div class="card">' + emptyBox('alert', 'Kartu tidak ditemukan', 'Kartu mungkin sudah dihapus.', '<button class="btn btn-p sm" data-go="kartu">Kembali ke daftar</button>') + '</div>';
      var st = stat(k.id), pc = Math.max(0, Math.min(100, st.persen));
      var tagihan = S.D.tagihan.filter(function (b) { return b.kartuId === k.id; }).sort(function (a, b) { return a.periode < b.periode ? 1 : -1; });
      var body;
      if (detailTab === 'Tagihan') {
        body = '<div class="card flush"><div class="card-h" style="padding:16px 16px 0"><h2 class="h3">Daftar Tagihan Bulanan</h2><span class="cap">' + tagihan.length + ' periode</span></div><div style="padding:0 16px">' +
          (tagihan.length ? tagihan.map(function (b) {
            return '<button type="button" class="li click" data-act="buka-tagihan" data-id="' + k.id + '" data-p="' + b.periode + '"><span class="cat" style="' + (b.status === 'Lunas' ? 'background:var(--ok-bg);color:var(--ok-fg)' : b.terlambat ? 'background:var(--late-bg);color:var(--late-fg)' : '') + '">' + ic(b.status === 'Lunas' ? 'check' : 'receipt') + '</span>' +
              '<div class="grow"><div class="b">' + E.labelPeriode(b.periode) + '</div><div class="cap">Jatuh tempo ' + tgl(b.jatuhTempo) + '</div></div><div class="r"><div class="b">' + rp(b.total) + '</div>' + pillTagihan(b) + '</div></button>';
          }).join('') : emptyBox('receipt', 'Belum ada tagihan', 'Tagihan terbentuk otomatis dari transaksi dan biaya tetap.')) + '</div></div>';
      } else if (detailTab === 'Transaksi') {
        var tx = S.data.transaksi.filter(function (t) { return t.kartuId === k.id; });
        body = '<div class="card">' + (tx.length ? tx.slice(0, 15).map(function (t) { return rowTrx(t, { tanggal: 1 }); }).join('') + (tx.length > 15 ? '<button class="btn btn-g block" data-act="semua-trx-kartu" data-id="' + k.id + '">Lihat semua ' + tx.length + ' transaksi →</button>' : '') : emptyBox('wallet', 'Belum ada transaksi', 'Catat transaksi dengan tombol +.')) + '</div>';
      } else {
        var cs = S.data.cicilan.filter(function (c) { return c.kartuId === k.id; });
        body = cs.length ? '<div class="stack">' + cs.map(cicilanCard).join('') + '</div>' : '<div class="card">' + emptyBox('calendar', 'Belum ada cicilan', 'Cicilan pada kartu ini akan tampil di sini.', '<button class="btn btn-o sm" data-act="tambah-cicilan" data-id="' + k.id + '">Tambah Cicilan</button>') + '</div>';
      }
      return '<div class="cols2"><div class="stack">' + face(k, true).replace('data-act="buka-kartu"', 'data-act="noop"') +
        '<div class="row" style="gap:12px"><div class="stat grow"><div class="cap">Tgl statement</div><div class="v">' + k.tglStatement + '</div></div><div class="stat grow"><div class="cap">Tgl jatuh tempo</div><div class="v">' + k.tglJatuhTempo + '</div></div><div class="stat grow"><div class="cap">Biaya tetap/bln</div><div class="v">' + rp(st.biayaTetap) + '</div></div></div>' +
        '<div class="cap r">Pemakaian saat ini <b style="color:var(--ink)">' + Math.round(st.persen) + '%</b> · ' + rp(st.grup ? st.terpakaiGrup : st.terpakai) + '</div>' +
        '<button type="button" class="btn btn-g txt-danger" style="margin:0 auto" data-act="toggle-aktif" data-id="' + k.id + '">' + (k.aktif ? 'Nonaktifkan kartu' : 'Aktifkan kartu') + '</button></div>' +
        '<div class="stack"><div class="tabs" role="tablist">' + ['Tagihan', 'Transaksi', 'Cicilan'].map(function (t) { return '<button type="button" role="tab" aria-selected="' + (detailTab === t) + '" class="' + (detailTab === t ? 'on' : '') + '" data-act="tab-detail" data-t="' + t + '">' + t + '</button>'; }).join('') + '</div>' + body + '</div></div>';
    }
  };
  ACT.noop = function () { };
  ACT['tab-detail'] = function (el) { detailTab = el.dataset.t; renderView(true); };
  ACT['ubah-kartu'] = function (el) { go('kartu-form', { id: el.dataset.id }); };
  ACT['toggle-aktif'] = function (el) {
    var k = S.kmap[el.dataset.id]; if (!k) return;
    konfirmasi({ judul: k.aktif ? 'Nonaktifkan kartu?' : 'Aktifkan kartu?', pesan: k.aktif ? 'Kartu tidak muncul di pilihan transaksi dan tidak dikenai biaya tetap baru. Riwayat tetap tersimpan.' : 'Kartu akan muncul kembali di pilihan transaksi.', ok: k.aktif ? 'Nonaktifkan' : 'Aktifkan', bahaya: k.aktif })
      .then(function (y) { if (y) { simpanKartu(Object.assign({}, k, { aktif: !k.aktif })); toast(k.aktif ? 'Kartu dinonaktifkan.' : 'Kartu diaktifkan.', 'ok'); } });
  };
  ACT['semua-trx-kartu'] = function (el) { trxUI.kartu = el.dataset.id; go('transaksi', {}); };

  // ════════ KARTU: FORM (tambah / ubah) ════════
  var kf = null;   // state form aktif
  V['kartu-form'] = {
    tab: 'kartu', form: true,
    bar: function (p) { return { kind: 'sub', title: p.id ? 'Ubah Kartu' : 'Tambah Kartu' }; },
    render: function (p) {
      var ex = p.id ? S.kmap[p.id] : null, set = S.data.pengaturan;
      kf = ex ? Object.assign({}, ex) : { id: uid(), nama: '', bank: 'BCA', logo: 'BCA', warna: 'biru', digit: '', limit: 0, tglStatement: 25, tglJatuhTempo: 12, biayaNotifikasi: 0, biayaEStatement: 0, biayaAdmin: 0, biayaMaterai: set.materai, ambangMaterai: set.ambang, aktif: true, dibuat: hariLokal() };
      kf._baru = !ex; kf._bankLain = !BANKS.some(function (b) { return b[0] === kf.bank; }) && !!kf.bank;
      var hari = ''; for (var i = 1; i <= 31; i++) hari += '<option value="' + i + '">Tanggal ' + i + '</option>';
      function rpField(key, label, id) { return '<div class="field"><label class="lbl" for="' + id + '">' + label + '</label><div class="pre"><b>Rp</b><input class="inp" id="' + id + '" inputmode="numeric" data-in="kf-rp" data-k="' + key + '" value="' + fmtInput(kf[key]) + '" placeholder="0" autocomplete="off"></div></div>'; }
      return '<div class="form-wrap stack" style="gap:16px">' +
        '<div id="kfPreview"></div>' +
        '<section class="card"><h2 class="h3 mb16">Informasi Kartu</h2>' +
        '<div class="field"><label class="lbl" for="kfNama">Nama kartu</label><input class="inp" id="kfNama" data-in="kf-txt" data-k="nama" maxlength="60" value="' + esc(kf.nama) + '" placeholder="Contoh: BCA Everyday" autocomplete="off"><div class="errmsg" id="e-nama" hidden></div></div>' +
        '<div class="field"><label class="lbl" for="kfBank">Bank</label><select class="sel" id="kfBank" data-ch="kf-bank">' + BANKS.map(function (b) { return '<option ' + (kf.bank === b[0] ? 'selected' : '') + '>' + b[0] + '</option>'; }).join('') + '<option value="__lain" ' + (kf._bankLain ? 'selected' : '') + '>Bank lainnya…</option></select></div>' +
        '<div class="field" id="kfBankLainWrap" ' + (kf._bankLain ? '' : 'hidden') + '><label class="lbl" for="kfBankLain">Nama bank</label><input class="inp" id="kfBankLain" data-in="kf-bankLain" maxlength="40" value="' + (kf._bankLain ? esc(kf.bank) : '') + '" placeholder="Nama bank"></div>' +
        '<div class="field"><label class="lbl" for="kfDigit">4 digit terakhir</label><input class="inp" id="kfDigit" inputmode="numeric" maxlength="4" data-in="kf-digit" value="' + esc(kf.digit) + '" placeholder="4821" autocomplete="off"><span class="help">Hanya 4 digit terakhir untuk keamanan. Jangan masukkan nomor lengkap.</span><div class="errmsg" id="e-digit" hidden></div></div>' +
        rpField('limit', 'Limit kartu (Rp)', 'kfLimit') + '<div class="errmsg" id="e-limit" hidden style="margin:-8px 0 12px"></div>' +
        '<div class="field"><span class="lbl">Logo bank</span><div class="row"><span id="kfTile"></span><span class="cap grow" id="kfLogoTxt"></span><button type="button" class="btn btn-s sm" data-act="pilih-logo">Pilih logo</button></div></div>' +
        '<div class="field"><span class="lbl">Gambar kartu</span><div class="row gap8"><button type="button" class="btn btn-s sm" data-act="kf-gambar">Pilih gambar</button><button type="button" class="btn btn-g txt-danger" data-act="kf-gambar-hapus">Hapus gambar</button></div></div>' +
        '<div class="field" style="margin-bottom:0"><span class="lbl">Warna kartu</span><div class="chips" role="radiogroup" aria-label="Warna kartu">' + WARNA.map(function (w) { return '<button type="button" class="swatch ' + (kf.warna === w ? 'on' : '') + '" role="radio" aria-checked="' + (kf.warna === w) + '" aria-label="' + w + '" style="background:' + WARNA_HEX[w] + '" data-act="kf-warna" data-w="' + w + '"></button>'; }).join('') + '</div></div></section>' +
        '<section class="card"><h2 class="h3 mb16">Siklus Tagihan</h2><div class="grid2"><div class="field"><label class="lbl" for="kfSt">Tanggal statement</label><select class="sel" id="kfSt" data-ch="kf-tgl" data-k="tglStatement">' + hari + '</select></div>' +
        '<div class="field"><label class="lbl" for="kfJt">Tanggal jatuh tempo</label><select class="sel" id="kfJt" data-ch="kf-tgl" data-k="tglJatuhTempo">' + hari + '</select></div></div><div class="info" id="kfInfoSiklus"></div></section>' +
        '<section class="card"><h2 class="h3 mb16">Biaya Tetap Bulanan</h2>' + rpField('biayaNotifikasi', 'Biaya notifikasi', 'kfBn') + rpField('biayaEStatement', 'Biaya e-statement', 'kfBe') + rpField('biayaAdmin', 'Biaya admin bulanan', 'kfBa') + '</section>' +
        '<section class="card"><h2 class="h3 mb16">Biaya Materai</h2><div class="grid2">' + rpField('biayaMaterai', 'Nominal materai', 'kfBm') + rpField('ambangMaterai', 'Ambang batas', 'kfAm') + '</div>' +
        '<div class="info"><span>' + ic('info', 'sm') + '</span><span id="kfInfoMaterai"></span></div></section>' +
        '<section class="card row between"><div><div class="b">Kartu aktif</div><div class="cap">Tampilkan kartu di ringkasan &amp; pencatatan</div></div><button type="button" class="toggle" role="switch" aria-checked="' + !!kf.aktif + '" aria-label="Kartu aktif" data-act="kf-aktif"></button></section>' +
        (kf._baru ? '' : '<label class="info"><input type="checkbox" id="kfSemua"><span>Terapkan perubahan biaya dan tanggal juga ke tagihan yang sudah terbit (untuk memperbaiki salah input).</span></label>' +
          '<button type="button" class="btn btn-g txt-danger" data-act="hapus-kartu" data-id="' + kf.id + '">Hapus kartu</button>') +
        '<div class="sticky-actions"><button type="button" class="btn btn-s" data-act="back">Batal</button><button type="button" class="btn btn-p" data-act="kf-simpan">Simpan</button></div></div>';
    },
    after: function (el) { $('#kfSt', el).value = kf.tglStatement; $('#kfJt', el).value = kf.tglJatuhTempo; kfRefresh(); }
  };
  function kfRefresh() {
    var pv = $('#kfPreview'); if (!pv) return;
    var tmp = Object.assign({}, kf, { nama: kf.nama || 'Nama kartu', digit: kf.digit || '0000' }), st = kf._baru ? { persen: 0, sisaLimit: kf.limit } : stat(kf.id);
    var p = Math.max(0, Math.min(100, st.persen));
    pv.innerHTML = '<article class="face g-' + esc(kf.warna || 'biru') + '" aria-hidden="true"' + gayaFace(kf._gambar !== undefined ? kf._gambar : S.gmap['kartu:' + kf.id]) + '><div class="face-top">' + tile(tmp, 'on-face') + '<span class="face-digit">•••• ' + esc(tmp.digit) + '</span></div><div class="face-name">' + esc(tmp.nama) + '</div><div class="bar on-face"><i style="width:' + p + '%"></i></div><div class="face-foot"><div><span>Limit</span><b>' + rp(st.grup ? st.grup.limit : kf.limit) + '</b></div><div class="r"><span>Sisa limit</span><b>' + rp(st.sisaLimit) + '</b></div></div></article>';
    $('#kfTile').innerHTML = tile(tmp);
    $('#kfLogoTxt').textContent = kf.logo && kf.logo !== 'inisial' ? 'Logo ' + kf.logo : 'Inisial bank';
    var sd = kf.tglStatement, jd = kf.tglJatuhTempo;
    $('#kfInfoSiklus').innerHTML = ic('info', 'sm') + '<span>' + (jd > sd ? 'Jatuh tempo di bulan yang sama dengan tanggal statement.' : 'Jatuh tempo jatuh di bulan berikutnya karena tanggalnya lebih kecil dari tanggal statement.') + ' Transaksi setelah tanggal ' + sd + ' masuk tagihan bulan berikutnya.</span>';
    $('#kfInfoMaterai').textContent = 'Dikenakan jika tagihan bulan sebelumnya lebih dari ' + rp(kf.ambangMaterai) + '.';
  }
  function kfErr(id, msg) { var e = $('#e-' + id); if (!e) return; e.hidden = !msg; e.innerHTML = msg ? ic('alert', 'sm') + msg : ''; }
  INP['kf-txt'] = function (el) { kf[el.dataset.k] = el.value; kfErr('nama', ''); kfRefresh(); };
  INP['kf-bankLain'] = function (el) { kf.bank = el.value; if (kf.logo !== 'inisial' && !BANKS.some(function (b) { return b[0] === kf.logo; })) kf.logo = 'inisial'; kfRefresh(); };
  INP['kf-digit'] = function (el) { el.value = el.value.replace(/\D/g, '').slice(0, 4); kf.digit = el.value; kfErr('digit', ''); kfRefresh(); };
  INP['kf-rp'] = function (el) { var n = angka(el.value); el.value = fmtInput(n); kf[el.dataset.k] = n; if (el.dataset.k === 'limit') kfErr('limit', ''); kfRefresh(); };
  CHG['kf-tgl'] = function (el) { kf[el.dataset.k] = parseInt(el.value, 10); kfRefresh(); };
  CHG['kf-bank'] = function (el) {
    if (el.value === '__lain') { kf._bankLain = true; kf.bank = ''; kf.logo = 'inisial'; $('#kfBankLainWrap').hidden = false; $('#kfBankLain').focus(); }
    else { kf._bankLain = false; kf.bank = el.value; kf.logo = el.value; $('#kfBankLainWrap').hidden = true; }
    kfRefresh();
  };
  ACT['kf-warna'] = function (el) { kf.warna = el.dataset.w; $$('.swatch').forEach(function (s) { var on = s.dataset.w === kf.warna; s.classList.toggle('on', on); s.setAttribute('aria-checked', on); }); kfRefresh(); };
  ACT['kf-aktif'] = function (el) { kf.aktif = !kf.aktif; el.setAttribute('aria-checked', kf.aktif); };
  ACT['kf-simpan'] = function () {
    var ok = true;
    if (!kf.nama.trim()) { kfErr('nama', 'Nama kartu wajib diisi.'); ok = false; }
    if (!/^\d{4}$/.test(kf.digit)) { kfErr('digit', 'Isi tepat 4 digit terakhir kartu.'); ok = false; }
    if (!(kf.limit > 0)) { kfErr('limit', 'Limit harus lebih dari 0.'); ok = false; }
    if (!ok) { var e = $('.errmsg:not([hidden])'); if (e) e.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    if (!kf.bank) kf.bank = 'Bank lain';
    var baru = kf._baru, gbr = kf._gambar, semua = !!($('#kfSemua') || {}).checked, o = Object.assign({}, kf); delete o._baru; delete o._bankLain; delete o._gambar; o.nama = o.nama.trim();
    simpanKartu(o, semua); if (gbr !== undefined) simpanGambar('kartu:' + o.id, gbr); toast(baru ? 'Kartu ditambahkan.' : 'Perubahan kartu disimpan.', 'ok');
    stack.pop(); go('kartu-detail', { id: o.id }, { ganti: true });
  };
  ACT['kf-gambar'] = function () { pilihGambar(480, 302, true, 'image/jpeg', function (d) { kf._gambar = d; kfRefresh(); }); };
  ACT['kf-gambar-hapus'] = function () { kf._gambar = ''; kfRefresh(); };
  ACT['hapus-kartu'] = function (el) {
    var k = S.kmap[el.dataset.id]; if (!k) return;
    konfirmasi({ judul: 'Hapus kartu ' + k.nama + '?', pesan: 'Semua transaksi, cicilan, dan pembayaran kartu ini ikut terhapus permanen. Bila hanya ingin berhenti memakai, pilih nonaktifkan.', ok: 'Hapus permanen', bahaya: true })
      .then(function (y) { if (!y) return; stack = []; go('kartu', {}, { tab: true }); hapusKartu(k.id); toast('Kartu dihapus.', 'ok'); });
  };
  function tombolLogo() { return '<div class="row gap8 mt16"><button type="button" class="btn btn-s sm" data-lg="ganti">Ganti logo dari gambar</button><button type="button" class="btn btn-g txt-danger" data-lg="hapus">Hapus gambar logo</button></div>'; }
  function isiTile(b) { var g = S.gmap['bank:' + b[0]]; return gambarSah(g) ? '<span class="tile lg img"><img alt="" src="' + g + '"></span>' : '<span class="tile lg tone-' + b[2] + '">' + b[1] + '</span>'; }
  function aksiLogo(sh, nama, selesai) {
    sh.addEventListener('click', function (e) {
      var b = e.target.closest('[data-lg]'); if (!b) return;
      var n = nama(); if (!n) { toast('Pilih atau isi nama bank dulu.', 'warn'); return; }
      if (b.dataset.lg === 'hapus') { simpanGambar('bank:' + n, ''); selesai(n); }
      else pilihGambar(128, 128, false, 'image/png', function (d) { simpanGambar('bank:' + n, d); selesai(n); toast('Logo ' + n + ' diperbarui.', 'ok'); });
    });
  }
  // Pemilih logo bank (thumbnail)
  ACT['pilih-logo'] = function () {
    var pilih = kf.logo, q = '';
    function grid() {
      var arr = BANKS.filter(function (b) { return !q || b[0].toLowerCase().indexOf(q) >= 0 || b[1].toLowerCase().indexOf(q) >= 0; });
      return '<div class="logo-grid">' + arr.map(function (b) { return '<button type="button" class="logo-opt ' + (pilih === b[0] ? 'on' : '') + '" data-act="lg-pilih" data-v="' + b[0] + '">' + isiTile(b) + b[0] + '</button>'; }).join('') +
        '<button type="button" class="logo-opt dash ' + (pilih === 'inisial' ? 'on' : '') + '" data-act="lg-pilih" data-v="inisial"><span class="tile lg">' + esc(inisial(kf.bank || kf.nama)) + '</span>Gunakan inisial</button></div>';
    }
    var s = bukaSheet({ title: 'Pilih Logo Bank', horizontal: true, fokus: '#lgQ',
      body: '<div class="field"><div style="position:relative"><span style="position:absolute;left:14px;top:14px;color:var(--muted)">' + ic('search') + '</span><input class="inp" id="lgQ" type="search" style="padding-left:44px" placeholder="Cari nama bank…" aria-label="Cari bank"></div></div><div id="lgGrid">' + grid() + '</div>' + tombolLogo(),
      footer: '<button type="button" class="btn btn-s" data-act="tutup-sheet">Batal</button><button type="button" class="btn btn-p" id="lgOk">Pilih logo</button>' });
    $('#lgQ', s.sh).oninput = function () { q = this.value.toLowerCase(); $('#lgGrid', s.sh).innerHTML = grid(); };
    s.sh.addEventListener('click', function (e) { var b = e.target.closest('[data-act="lg-pilih"]'); if (b) { pilih = b.dataset.v; $('#lgGrid', s.sh).innerHTML = grid(); } });
    aksiLogo(s.sh, function () { return pilih !== 'inisial' ? pilih : kf.bank; }, function (n) { pilih = n; kf.logo = n; $('#lgGrid', s.sh).innerHTML = grid(); kfRefresh(); });
    $('#lgOk', s.sh).onclick = function () { kf.logo = pilih; if (pilih !== 'inisial' && !kf._bankLain) kf.bank = pilih; tutupSheet(s); kfRefresh(); };
  };

  // ════════ TRANSAKSI: FORM (bottom sheet) ════════
  var tf = null, tfSheet = null;
  function kartuAktif() { var a = S.data.kartu.filter(function (k) { return k.aktif; }); return a; }
  function bukaFormTrx(o) {
    o = o || {};
    var aktif = kartuAktif(), ex = o.id ? S.data.transaksi.filter(function (t) { return t.id === o.id; })[0] : null;
    if (!aktif.length && !ex) { toast('Tambahkan kartu terlebih dahulu.', 'warn'); go('kartu-form', {}); return; }
    var terakhir = LS.get('lastKartu'), def = aktif.filter(function (k) { return k.id === terakhir; })[0] || aktif[0];
    tf = ex ? { id: ex.id, tanggal: ex.tanggal, kartuId: ex.kartuId, nominal: ex.nominal, ket: ex.ket, kategori: ex.kategori || '', dibuat: ex.dibuat, baru: false, jenis: 'Biasa' }
      : { id: uid(), tanggal: hariLokal(), kartuId: o.kartuId || (def && def.id), nominal: 0, ket: '', kategori: '', dibuat: hariLokal(), baru: true, jenis: 'Biasa' };
    var opsi = aktif.slice(); if (ex && !opsi.some(function (k) { return k.id === ex.kartuId; }) && S.kmap[ex.kartuId]) opsi.push(S.kmap[ex.kartuId]);
    var body = '<div class="amount"><div class="lbl muted">Nominal Transaksi</div><div class="row" style="margin-top:6px"><span class="rp">Rp</span><input class="inp" id="tfNom" inputmode="numeric" autocomplete="off" data-in="tf-nom" placeholder="0" aria-label="Nominal transaksi" value="' + fmtInput(tf.nominal) + '"></div><div class="cap mt8" id="tfNomHint">Ketuk nominal untuk mengubah</div></div>' +
      '<div class="errmsg mt8" id="e-tnom" hidden></div>' +
      '<div class="field mt16"><label class="lbl" for="tfTgl">Tanggal</label><input class="inp" type="date" id="tfTgl" data-ch="tf-tgl" value="' + tf.tanggal + '"></div>' +
      '<div class="field" style="margin-bottom:6px"><span class="lbl">Kartu</span><label class="pick"><span id="tfTile"></span><span class="grow" style="min-width:0"><span class="b clamp" id="tfKNama" style="display:block"></span><span class="cap" id="tfKSisa"></span></span>' + ic('down') +
      '<select id="tfKartu" data-ch="tf-kartu" aria-label="Pilih kartu">' + opsi.map(function (k) { return '<option value="' + k.id + '" ' + (k.id === tf.kartuId ? 'selected' : '') + '>' + esc(k.nama) + ' •••• ' + esc(k.digit) + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="help row gap4" id="tfPeriode" style="color:var(--link);margin-bottom:14px"></div>' +
      '<div class="field"><label class="lbl" for="tfKet">Keterangan / merchant</label><input class="inp" id="tfKet" maxlength="120" data-in="tf-ket" placeholder="Contoh: Kopi Kenangan, Tokopedia" autocomplete="off" value="' + esc(tf.ket) + '"></div>' +
      '<div class="field"><div class="row between"><span class="lbl">Kategori</span><span class="cap">Opsional</span></div><div class="chips" id="tfKat">' + KAT_LIST.map(function (k) { return '<button type="button" class="chip soft ' + (tf.kategori === k ? 'on' : '') + '" data-act="tf-kat" data-k="' + k + '">' + ic(KAT[k], 'sm') + k + '</button>'; }).join('') + '</div></div>' +
      (tf.baru ? '<div class="field" style="margin-bottom:0"><span class="lbl">Jenis</span><div class="seg" role="group" aria-label="Jenis transaksi"><button type="button" class="on" data-act="tf-jenis" data-j="Biasa">Biasa</button><button type="button" data-act="tf-jenis" data-j="Cicilan">Cicilan</button></div><div class="info mt8" id="tfCicInfo" hidden>' + ic('info', 'sm') + '<span>Pembelian cicilan diatur di halaman cicilan: tenor, bunga, dan jadwal tagihan dihitung otomatis.</span></div></div>' : '');
    var foot = '<button type="button" class="btn btn-p" id="tfSimpan">' + (tf.baru ? 'Simpan' : 'Simpan perubahan') + '</button>' +
      (tf.baru ? '<button type="button" class="btn btn-o" id="tfLagi">Simpan &amp; tambah lagi</button><button type="button" class="btn btn-p" id="tfCic" hidden>Atur cicilan ' + ic('arrow', 'sm') + '</button>' : '<button type="button" class="btn btn-g txt-danger" data-act="tf-hapus">Hapus transaksi</button>');
    tfSheet = bukaSheet({ title: tf.baru ? 'Tambah Transaksi' : 'Ubah Transaksi', body: body, footer: foot, fokus: tf.baru ? '#tfNom' : '#tfKet', onClose: function () { tfSheet = null; } });
    $('#tfSimpan', tfSheet.sh).onclick = function () { tfSimpanAksi(false); };
    if (tf.baru) { $('#tfLagi', tfSheet.sh).onclick = function () { tfSimpanAksi(true); }; $('#tfCic', tfSheet.sh).onclick = tfKeCicilan; }
    $('#tfKet', tfSheet.sh).addEventListener('keydown', function (e) { if (e.key === 'Enter') tfSimpanAksi(false); });
    tfRefresh();
  }
  function tfRefresh() {
    if (!tfSheet) return; var k = S.kmap[tf.kartuId], sh = tfSheet.sh; if (!k) return;
    $('#tfTile', sh).innerHTML = tile(k); $('#tfKNama', sh).textContent = k.nama + ' •••• ' + k.digit;
    var sisa = stat(k.id).sisaLimit; $('#tfKSisa', sh).textContent = 'Sisa limit ' + rp(sisa);
    var per = E.periodeDari(tf.tanggal, k), sudah = E.tanggalStatement(per, k) <= S.hari;
    $('#tfPeriode', sh).innerHTML = ic('info', 'sm') + '<span>Masuk ke tagihan periode: ' + E.labelPeriode(per) + (sudah ? ' (sudah terbit)' : '') + '</span>';
    var hint = $('#tfNomHint', sh);
    if (tf.nominal > 0 && tf.baru && tf.nominal > sisa) { hint.textContent = 'Melebihi sisa limit kartu (' + rp(sisa) + '). Tetap bisa disimpan.'; hint.style.color = 'var(--danger)'; }
    else { hint.textContent = 'Ketuk nominal untuk mengubah'; hint.style.color = ''; }
  }
  function tfSimpanAksi(lagi) {
    var err = $('#e-tnom', tfSheet.sh), k = S.kmap[tf.kartuId];
    if (!(tf.nominal > 0)) { err.hidden = false; err.innerHTML = ic('alert', 'sm') + 'Nominal harus lebih dari 0.'; $('#tfNom', tfSheet.sh).focus(); return; }
    if (!E.sah(tf.tanggal)) { err.hidden = false; err.innerHTML = ic('alert', 'sm') + 'Tanggal tidak valid.'; return; }
    if (!k) return;
    var t = { id: tf.id, tanggal: tf.tanggal, kartuId: tf.kartuId, ket: tf.ket.trim(), nominal: tf.nominal, kategori: tf.kategori, dibuat: tf.dibuat };
    simpanTrx(t); LS.set('lastKartu', tf.kartuId);
    if (lagi) {
      toast('Tersimpan: ' + rp(t.nominal) + ' · ' + (t.ket || t.kategori || k.nama), 'ok');
      tf = Object.assign({}, tf, { id: uid(), nominal: 0, ket: '', dibuat: hariLokal() });
      var sh = tfSheet.sh; $('#tfNom', sh).value = ''; $('#tfKet', sh).value = ''; err.hidden = true; tfRefresh(); $('#tfNom', sh).focus();
    } else { tutupSheet(tfSheet); toast(tf.baru ? 'Transaksi tersimpan.' : 'Perubahan disimpan.', 'ok'); }
  }
  function tfKeCicilan() {
    var p = { kartuId: tf.kartuId, ket: tf.ket, pokok: tf.nominal, tanggal: tf.tanggal }; tutupSheet(tfSheet); go('cicilan-form', { pre: p });
  }
  INP['tf-nom'] = function (el) { var n = angka(el.value); el.value = fmtInput(n); tf.nominal = n; $('#e-tnom', tfSheet.sh).hidden = true; tfRefresh(); };
  INP['tf-ket'] = function (el) { tf.ket = el.value; };
  CHG['tf-tgl'] = function (el) { if (E.sah(el.value)) { tf.tanggal = el.value; tfRefresh(); } };
  CHG['tf-kartu'] = function (el) { tf.kartuId = el.value; tfRefresh(); };
  ACT['tf-kat'] = function (el) { tf.kategori = tf.kategori === el.dataset.k ? '' : el.dataset.k; $$('#tfKat .chip', tfSheet.sh).forEach(function (c) { c.classList.toggle('on', c.dataset.k === tf.kategori); }); };
  ACT['tf-jenis'] = function (el) {
    tf.jenis = el.dataset.j; var sh = tfSheet.sh, cic = tf.jenis === 'Cicilan';
    $$('.seg button', sh).forEach(function (b) { b.classList.toggle('on', b.dataset.j === tf.jenis); });
    $('#tfCicInfo', sh).hidden = !cic; $('#tfSimpan', sh).hidden = cic; $('#tfLagi', sh).hidden = cic; $('#tfCic', sh).hidden = !cic;
  };
  ACT['tf-hapus'] = function () { var id = tf.id; tutupSheet(tfSheet); setTimeout(function () { ACT['hapus-trx']({ dataset: { id: id } }); }, 280); };
  ACT['tambah-trx'] = function (el) { bukaFormTrx({ kartuId: el && el.dataset && el.dataset.k }); };
  ACT['edit-trx'] = function (el) { bukaFormTrx({ id: el.dataset.id }); };
  ACT['hapus-trx'] = function (el) {
    var t = S.data.transaksi.filter(function (x) { return x.id === el.dataset.id; })[0]; if (!t) return;
    konfirmasi({ judul: 'Hapus transaksi ini?', pesan: (t.ket || 'Transaksi') + ' · ' + rp(t.nominal) + '. Tagihan dan sisa limit dihitung ulang.', ok: 'Hapus', bahaya: true }).then(function (y) {
      if (!y) return; hapusTrx(t.id); toast('Transaksi dihapus.', 'ok', { label: 'Urungkan', fn: function () { simpanTrx(t); } });
    });
  };

  // ── Gestur geser (swipe) pada baris transaksi ──
  var sw = null, tahanKlik = false;
  function tutupGeser(kecuali) { $$('.swipe .fg[data-open="1"]').forEach(function (f) { if (f !== kecuali) { f.style.transform = ''; f.dataset.open = '0'; } }); }
  document.addEventListener('touchstart', function (e) {
    var fg = e.target.closest('.swipe .fg'); tutupGeser(fg); if (!fg) { sw = null; return; }
    sw = { fg: fg, x: e.touches[0].clientX, y: e.touches[0].clientY, open: fg.dataset.open === '1', moved: false, v: 0 };
  }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    if (!sw) return; var dx = e.touches[0].clientX - sw.x, dy = e.touches[0].clientY - sw.y;
    if (!sw.moved && (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy))) return;
    sw.moved = true; sw.v = Math.max(-144, Math.min(0, (sw.open ? -144 : 0) + dx)); sw.fg.style.transition = 'none'; sw.fg.style.transform = 'translateX(' + sw.v + 'px)';
  }, { passive: true });
  document.addEventListener('touchend', function () {
    if (!sw) return; if (sw.moved) {
      var buka = sw.v < -72; sw.fg.style.transition = ''; sw.fg.style.transform = buka ? 'translateX(-144px)' : ''; sw.fg.dataset.open = buka ? '1' : '0';
      tahanKlik = true; setTimeout(function () { tahanKlik = false; }, 60);
    } sw = null;
  });
  document.addEventListener('click', function (e) { if (tahanKlik) { e.stopPropagation(); e.preventDefault(); } }, true);

  // ════════ TRANSAKSI: DAFTAR ════════
  var trxUI = { q: '', kartu: '', periode: '', kat: '', hal: 1 };
  var UKURAN = 40;
  function filterTrx() {
    var q = trxUI.q.toLowerCase();
    return S.data.transaksi.filter(function (t) {
      if (trxUI.kartu && t.kartuId !== trxUI.kartu) return false;
      if (trxUI.periode && t.tanggal.slice(0, 7) !== trxUI.periode) return false;
      if (trxUI.kat && t.kategori !== trxUI.kat) return false;
      if (q) { var k = S.kmap[t.kartuId] || { nama: '' }; if ((t.ket + ' ' + t.kategori + ' ' + k.nama).toLowerCase().indexOf(q) < 0) return false; }
      return true;
    });
  }
  function labelHari(s) {
    if (s === S.hari) return 'Hari ini, ' + tgl(s); if (s === E.tambahHari(S.hari, -1)) return 'Kemarin, ' + tgl(s); return tgl(s);
  }
  function trxBodyHTML() {
    var arr = filterTrx(), tampil = arr.slice(0, UKURAN * trxUI.hal), total = sum(arr, function (t) { return t.nominal; });
    var h = '<div class="sum mb16"><span>Jumlah transaksi: <b>' + arr.length + '</b></span><span>Total: <b>' + rp(total) + '</b></span></div>';
    if (!arr.length) return h + '<div class="card">' + emptyBox('wallet', S.data.transaksi.length ? 'Tidak ada transaksi yang cocok' : 'Belum ada transaksi', S.data.transaksi.length ? 'Ubah kata kunci atau filter.' : 'Tekan tombol + untuk mencatat transaksi pertama.') + '</div>';
    var grup = [], idx = {};
    tampil.forEach(function (t) { if (idx[t.tanggal] === undefined) { idx[t.tanggal] = grup.length; grup.push({ d: t.tanggal, r: [] }); } grup[idx[t.tanggal]].r.push(t); });
    h += grup.map(function (g) { return '<div class="up mb8" style="margin-top:14px">' + esc(labelHari(g.d)) + '</div><div class="card" style="padding:0 16px">' + g.r.map(function (t) { return rowTrx(t); }).join('') + '</div>'; }).join('');
    if (arr.length > tampil.length) h += '<button class="btn btn-s block mt16" data-act="trx-lebih">Muat lebih banyak</button>';
    return h;
  }
  function chipSel(id, aktif, opts, val, ch, full) {
    return '<label class="chip-sel ' + (full ? 'full ' : '') + (val ? 'on' : '') + '"><select id="' + id + '" data-ch="' + ch + '" aria-label="' + esc(aktif) + '">' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '" ' + (String(o[0]) === String(val) ? 'selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>' + ic('down') + '</label>';
  }
  V.transaksi = {
    tab: 'transaksi', bar: { kind: 'main' },
    render: function () {
      var bulan = {}; S.data.transaksi.forEach(function (t) { bulan[t.tanggal.slice(0, 7)] = 1; });
      var pOpts = [['', 'Semua periode']].concat(Object.keys(bulan).sort().reverse().map(function (b) { return [b, E.labelPeriodePendek(b)]; }));
      return '<h1 class="h1 mb16">Transaksi</h1><div class="field" style="margin-bottom:12px"><div style="position:relative"><span style="position:absolute;left:14px;top:14px;color:var(--muted)">' + ic('search') + '</span><input class="inp" style="padding-left:44px" type="search" data-in="q-trx" value="' + esc(trxUI.q) + '" placeholder="Cari transaksi atau merchant…" aria-label="Cari transaksi"></div></div>' +
        '<div class="hscroll mb16">' + chipSel('fKartu', 'Filter kartu', [['', 'Semua kartu']].concat(S.data.kartu.map(function (k) { return [k.id, k.nama]; })), trxUI.kartu, 'f-trx-kartu') +
        chipSel('fPeriode', 'Filter periode', pOpts, trxUI.periode, 'f-trx-periode') + chipSel('fKat', 'Filter kategori', [['', 'Semua kategori']].concat(KAT_LIST.map(function (k) { return [k, k]; })), trxUI.kat, 'f-trx-kat') + '</div>' +
        '<div id="trxBody">' + trxBodyHTML() + '</div>';
    }
  };
  INP['q-trx'] = debounce(function (el) { trxUI.q = el.value; trxUI.hal = 1; $('#trxBody').innerHTML = trxBodyHTML(); }, 120);
  CHG['f-trx-kartu'] = function (el) { trxUI.kartu = el.value; trxUI.hal = 1; renderView(true); };
  CHG['f-trx-periode'] = function (el) { trxUI.periode = el.value; trxUI.hal = 1; renderView(true); };
  CHG['f-trx-kat'] = function (el) { trxUI.kat = el.value; trxUI.hal = 1; renderView(true); };
  ACT['trx-lebih'] = function () { trxUI.hal++; $('#trxBody').innerHTML = trxBodyHTML(); };

  // ════════ TAGIHAN: DAFTAR ════════
  var tgUI = { bulan: '', kartu: '', status: 'Semua' };
  V.tagihan = {
    tab: 'tagihan', bar: { kind: 'main' },
    render: function (p) {
      if (p && p.status) { tgUI.status = p.status; p.status = null; }
      var D = S.D, terbit = D.tagihan.filter(function (b) { return b.terbit; }), bln = {};
      terbit.forEach(function (b) { bln[b.jatuhTempo.slice(0, 7)] = 1; });
      var arr = terbit.filter(function (b) {
        if (tgUI.bulan && b.jatuhTempo.slice(0, 7) !== tgUI.bulan) return false; if (tgUI.kartu && b.kartuId !== tgUI.kartu) return false;
        return tgUI.status === 'Semua' || (tgUI.status === 'Belum bayar' ? b.sisa > 0 : b.status === tgUI.status);
      }).sort(function (a, b) { var ua = a.sisa > 0 ? 0 : 1, ub = b.sisa > 0 ? 0 : 1; if (ua !== ub) return ua - ub; return ua === 0 ? (a.jatuhTempo < b.jatuhTempo ? -1 : 1) : (a.jatuhTempo < b.jatuhTempo ? 1 : -1); });
      var tot = sum(arr, function (b) { return b.total; }), byr = sum(arr, function (b) { return Math.min(b.dibayar, b.total); }), bel = sum(arr, function (b) { return b.sisa; });
      var bOpts = [['', 'Semua bulan']].concat(Object.keys(bln).sort().reverse().map(function (b) { return [b, E.labelPeriode(b)]; }));
      var kartuAda = S.data.kartu.filter(function (k) { return k.aktif; }).length;
      return '<div class="row between"><h1 class="h1">Tagihan</h1><span class="pill p-line">' + kartuAda + ' Kartu Aktif</span></div><p class="cap mt8 mb16">Pantau jatuh tempo dan status pembayaran kartu kredit Anda.</p>' +
        '<div class="grid2 mb16">' + chipSel('tBulan', 'Bulan jatuh tempo', bOpts, tgUI.bulan, 'f-tg-bulan', true) +
        chipSel('tKartu', 'Kartu', [['', 'Semua kartu']].concat(S.data.kartu.map(function (k) { return [k.id, k.nama]; })), tgUI.kartu, 'f-tg-kartu', true) + '</div>' +
        '<div class="hscroll mb16">' + ['Semua', 'Belum bayar', 'Sebagian', 'Lunas'].map(function (s) { return '<button type="button" class="chip ' + (tgUI.status === s ? 'on' : '') + '" data-act="f-tg-status" data-s="' + s + '">' + s + '</button>'; }).join('') + '</div>' +
        '<div class="row mb16" style="gap:10px;align-items:stretch"><div class="stat grow"><span class="stat-ic" style="background:var(--primary-t);color:var(--link)">' + ic('receipt') + '</span><div class="cap">Total tagihan</div><div class="b" style="font-size:13px;margin-top:2px">' + rp(tot) + '</div></div>' +
        '<div class="stat grow"><span class="stat-ic" style="background:var(--ok-bg);color:var(--ok-fg)">' + ic('check') + '</span><div class="cap">Sudah dibayar</div><div class="b pos" style="font-size:13px;margin-top:2px">' + rp(byr) + '</div></div>' +
        '<div class="stat grow"><span class="stat-ic" style="background:var(--late-bg);color:var(--late-fg)">' + ic('clock') + '</span><div class="cap">Belum dibayar</div><div class="b neg" style="font-size:13px;margin-top:2px">' + rp(bel) + '</div></div></div>' +
        (arr.length ? '<div class="stack">' + arr.map(function (b) {
          var k = S.kmap[b.kartuId]; if (!k) return '';
          return '<button type="button" class="card click" style="text-align:left;width:100%;' + (b.terlambat ? 'border:2px solid var(--red-bar)' : '') + '" data-act="buka-tagihan" data-id="' + k.id + '" data-p="' + b.periode + '">' +
            '<div class="row">' + tile(k) + '<div class="grow"><div class="b clamp">' + esc(k.nama) + ' <span class="muted" style="font-weight:400">•••• ' + esc(k.digit) + '</span></div><div class="cap">Periode: ' + E.labelPeriodePendek(b.periode) + ' · Jatuh tempo ' + tglP(b.jatuhTempo) + '</div></div>' + (b.terlambat ? '<span class="pill p-late">TERLAMBAT</span>' : pillH(b)) + '</div>' +
            '<hr class="hr"><div class="row between"><div><div class="cap">' + (b.status === 'Lunas' ? 'Total' : 'Sisa tagihan') + '</div><div class="h2' + (b.terlambat ? ' neg' : '') + '" style="font-size:18px">' + rp(b.status === 'Lunas' ? b.total : b.sisa) + '</div></div><div class="row gap8">' + pillTagihan(b) + ic('chev') + '</div></div></button>';
        }).join('') + '</div>' : '<div class="card">' + emptyBox('receipt', 'Tidak ada tagihan', S.data.kartu.length ? 'Tagihan muncul setelah tanggal statement kartu terlewati.' : 'Tambahkan kartu dan transaksi terlebih dahulu.') + '</div>');
    }
  };
  CHG['f-tg-bulan'] = function (el) { tgUI.bulan = el.value; renderView(true); };
  CHG['f-tg-kartu'] = function (el) { tgUI.kartu = el.value; renderView(true); };
  ACT['f-tg-status'] = function (el) { tgUI.status = el.dataset.s; renderView(true); };

  // ════════ TAGIHAN: DETAIL ════════
  function cariTagihan(p) { return S.D.tagihan.filter(function (b) { return b.kartuId === p.id && b.periode === p.p; })[0]; }
  V['tagihan-detail'] = {
    tab: 'tagihan',
    bar: function (p) { var k = S.kmap[p.id]; return { kind: 'sub', title: k ? k.nama : 'Tagihan', sub: E.labelPeriode(p.p) }; },
    render: function (p) {
      var b = cariTagihan(p), k = S.kmap[p.id];
      if (!b || !k) return '<div class="card">' + emptyBox('alert', 'Tagihan tidak ditemukan', 'Tagihan ini mungkin sudah berubah.', '<button class="btn btn-p sm" data-go="tagihan">Ke daftar tagihan</button>') + '</div>';
      var tx = S.data.transaksi.filter(function (t) { return t.kartuId === k.id && E.periodeDari(t.tanggal, k) === p.p; });
      var rows = [['Transaksi biasa', b.transaksiBiasa, ''], ['Cicilan bulan ini', b.cicilan, ''], ['Biaya notifikasi', b.biayaNotifikasi, ''], ['Biaya e-statement', b.biayaEStatement, ''], ['Biaya admin bulanan', b.biayaAdmin, ''], ['Biaya materai', b.materai, 'Tagihan bulan lalu > ' + rp(b.ambangMaterai)]]
        .filter(function (r, i) { return r[1] > 0 || i < 1; });
      var aksi = '';
      if (b.terbit && b.sisa > 0) aksi = '<div class="sticky-actions sticky-col"><button type="button" class="btn btn-p" data-act="tandai-lunas" data-id="' + k.id + '" data-p="' + b.periode + '">Tandai Lunas · ' + rp(b.sisa) + '</button><button type="button" class="btn btn-s" data-act="bayar-sebagian" data-id="' + k.id + '" data-p="' + b.periode + '">Catat Pembayaran Sebagian</button></div>';
      else if (!b.terbit) aksi = '<div class="info mt16">' + ic('info', 'sm') + '<span>Tagihan ini belum terbit (statement ' + tgl(b.tglStatement) + '). Angkanya masih bertambah sesuai transaksi.</span></div>';
      return '<div class="cols2"><div class="stack"><div class="hero-card"><div class="row between"><span class="cap">Total tagihan</span><span class="pill p-glass">' + (b.terlambat ? 'Terlambat' : b.status) + '</span></div><div class="hero">' + rp(b.total) + '</div>' +
        '<div class="row gap8 cap"><span>' + ic('calendar', 'sm') + '</span><span>Jatuh tempo ' + tgl(b.jatuhTempo) + '</span></div><div class="row gap8 cap mt8"><span>' + ic('receipt', 'sm') + '</span><span>Statement ' + tgl(b.tglStatement) + '</span></div>' +
        (b.dibayar > 0 ? '<hr class="hr" style="border-color:rgba(255,255,255,.2)"><div class="row between"><span class="cap">Sudah dibayar ' + rp(b.dibayar) + '</span><b>Sisa ' + rp(b.sisa) + '</b></div>' : '') + '</div>' +
        '<section class="card"><h2 class="h3 mb8">Rincian Tagihan</h2>' + rows.map(function (r) { return '<div class="kv"><span>' + r[0] + (r[2] ? '<small>' + r[2] + '</small>' : '') + '</span><b style="font-weight:500">' + rp(r[1]) + '</b></div>'; }).join('') + '<div class="kv tot"><span>TOTAL</span><span style="color:var(--link)">' + rp(b.total) + '</span></div></section>' + '</div>' +
        '<div class="stack"><section class="card"><div class="card-h"><h2 class="h3">Transaksi pada periode ini</h2><span class="cap">' + tx.length + ' item</span></div>' +
        (tx.length ? tx.slice(0, 20).map(function (t) { return rowTrx(t, { tanggal: 1 }); }).join('') + (tx.length > 20 ? '<div class="cap r">+' + (tx.length - 20) + ' transaksi lain</div>' : '') : '<p class="cap">Tidak ada transaksi biasa pada periode ini.</p>') + '</section>' +
        (b.cicItems.length ? '<section class="card"><div class="card-h"><h2 class="h3">Cicilan pada periode ini</h2><span class="cap">' + b.cicItems.length + ' aktif</span></div>' + b.cicItems.map(function (c) { return '<button type="button" class="li click" data-act="buka-cicilan" data-id="' + c.id + '"><div class="grow"><div class="b clamp">' + esc(c.ket) + '</div><span class="pill p-info" style="margin-top:4px">cicilan ke ' + c.ke + '/' + c.tenor + '</span></div><b>' + rp(c.jumlah) + '</b></button>'; }).join('') + '</section>' : '') +
        '<section class="card"><div class="card-h"><h2 class="h3">Riwayat Pembayaran</h2>' + ic('clock') + '</div>' + (b.bayar.length ? b.bayar.map(function (y) { return '<div class="li"><div class="grow"><div class="b pos">+' + rp(y.jumlah) + '</div><div class="cap">' + tgl(y.tanggal) + (y.catatan ? ' · ' + esc(y.catatan) : '') + '</div></div><button type="button" class="icon-btn" data-act="hapus-bayar" data-id="' + y.id + '" aria-label="Hapus pembayaran">' + ic('trash') + '</button></div>'; }).join('') : '<p class="cap">Belum ada pembayaran tercatat.</p>') + '</section></div></div>' + aksi;
    }
  };
  ACT['buka-cicilan'] = function (el) { go('cicilan-detail', { id: el.dataset.id }); };
  ACT['tandai-lunas'] = function (el) {
    var b = cariTagihan({ id: el.dataset.id, p: el.dataset.p }); if (!b || b.sisa <= 0) return;
    var y = { id: uid(), kartuId: b.kartuId, periode: b.periode, tanggal: hariLokal(), jumlah: b.sisa, catatan: 'Lunas' };
    tambahBayar(y); toast('Tagihan ditandai lunas.', 'ok', { label: 'Urungkan', fn: function () { hapusBayar(y.id); } });
  };
  ACT['hapus-bayar'] = function (el) {
    var y = S.data.pembayaran.filter(function (x) { return x.id === el.dataset.id; })[0]; if (!y) return;
    konfirmasi({ judul: 'Hapus pembayaran?', pesan: rp(y.jumlah) + ' pada ' + tgl(y.tanggal) + ' akan dihapus dan status tagihan dihitung ulang.', ok: 'Hapus', bahaya: true }).then(function (ok) {
      if (ok) { hapusBayar(y.id); toast('Pembayaran dihapus.', 'ok', { label: 'Urungkan', fn: function () { tambahBayar(y); } }); }
    });
  };
  ACT['bayar-sebagian'] = function (el) {
    var b = cariTagihan({ id: el.dataset.id, p: el.dataset.p }); if (!b) return; var st = { jumlah: b.sisa, tanggal: hariLokal(), catatan: '' };
    var s = bukaSheet({ title: 'Catat Pembayaran', modal: true, horizontal: true, fokus: '#byJml',
      body: '<div class="field"><label class="lbl" for="byJml">Jumlah dibayar</label><div class="pre"><b>Rp</b><input class="inp" id="byJml" inputmode="numeric" value="' + fmtInput(b.sisa) + '" autocomplete="off"></div><span class="help">Sisa tagihan ' + rp(b.sisa) + '</span><div class="errmsg" id="e-by" hidden></div></div>' +
        '<div class="field"><label class="lbl" for="byTgl">Tanggal bayar</label><input class="inp" type="date" id="byTgl" value="' + st.tanggal + '"></div><div class="field" style="margin-bottom:0"><label class="lbl" for="byCat">Catatan (opsional)</label><input class="inp" id="byCat" maxlength="60" placeholder="Contoh: transfer m-banking"></div>',
      footer: '<button type="button" class="btn btn-s" data-act="tutup-sheet">Batal</button><button type="button" class="btn btn-p" id="bySimpan">Simpan</button>' });
    $('#byJml', s.sh).oninput = function () { this.value = fmtInput(angka(this.value)); };
    $('#bySimpan', s.sh).onclick = function () {
      var n = angka($('#byJml', s.sh).value), t = $('#byTgl', s.sh).value, e = $('#e-by', s.sh);
      if (!(n > 0)) { e.hidden = false; e.innerHTML = ic('alert', 'sm') + 'Jumlah harus lebih dari 0.'; return; }
      if (!E.sah(t)) { e.hidden = false; e.innerHTML = ic('alert', 'sm') + 'Tanggal tidak valid.'; return; }
      tutupSheet(s); tambahBayar({ id: uid(), kartuId: b.kartuId, periode: b.periode, tanggal: t, jumlah: n, catatan: $('#byCat', s.sh).value.trim() }); toast('Pembayaran ' + rp(n) + ' dicatat.', 'ok');
    };
  };

  // ════════ CICILAN ════════
  function cicilanCard(c) {
    var d = S.D.cicilan[c.id], k = S.kmap[c.kartuId]; if (!d || !k) return '';
    var pct = c.tenor ? d.ke / c.tenor * 100 : 0;
    return '<button type="button" class="card click" style="text-align:left;width:100%;' + (d.lunas ? 'border:1.5px dashed var(--line-2);box-shadow:none;' : '') + '" data-act="buka-cicilan" data-id="' + c.id + '">' +
      '<div class="row">' + tile(k, 'sm') + '<div class="grow"><div class="h3 clamp">' + esc(c.ket) + '</div><div class="cap clamp">' + esc(k.nama) + ' •••• ' + esc(k.digit) + '</div></div>' +
      (d.lunas ? '<span class="pill p-ok">' + ic('tick', 'sm') + 'Lunas</span>' : '<span class="pill p-info">Belum lunas</span>') + '</div>' +
      '<div class="row between mt16"><span class="cap">Progres pembayaran</span><b>' + d.ke + ' dari ' + c.tenor + ' bulan</b></div><div class="bar ' + (d.lunas ? 'ok' : '') + ' mt8"><i style="width:' + pct + '%"></i></div><hr class="hr">' +
      '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px"><div><div class="cap">Cicilan/bulan</div><b>' + rp(d.perBulan) + '</b></div><div><div class="cap">Sisa pokok</div><b>' + rp(d.sisaPokok) + '</b></div><div class="r"><div class="cap">Lunas pada</div><b>' + (d.tglLunas ? E.labelPeriodePendek(d.tglLunas.slice(0, 7)) : '—') + '</b></div></div></button>';
  }
  var cicUI = { f: 'Semua', kartu: '' };
  V.cicilan = {
    tab: 'cicilan', bar: { kind: 'main' },
    render: function () {
      var D = S.D, all = S.data.cicilan.filter(function (c) { return D.cicilan[c.id] && (!cicUI.kartu || c.kartuId === cicUI.kartu); });
      var arr = all.filter(function (c) { var l = D.cicilan[c.id].lunas; return cicUI.f === 'Semua' || (cicUI.f === 'Lunas') === l; })
        .sort(function (a, b) { var la = D.cicilan[a.id].lunas ? 1 : 0, lb = D.cicilan[b.id].lunas ? 1 : 0; return la - lb || (a.tanggalMulai < b.tanggalMulai ? 1 : -1); });
      var aktif = all.filter(function (c) { return !D.cicilan[c.id].lunas; });
      return '<div class="row between mb16"><h1 class="h1">Cicilan</h1><button class="btn btn-p sm" data-act="tambah-cicilan">' + ic('plus') + 'Tambah Cicilan</button></div>' +
        '<div class="tabs mb16" role="tablist">' + ['Semua', 'Belum lunas', 'Lunas'].map(function (f) { return '<button type="button" role="tab" aria-selected="' + (cicUI.f === f) + '" class="' + (cicUI.f === f ? 'on' : '') + '" data-act="f-cic" data-f="' + f + '">' + f + '</button>'; }).join('') + '</div>' +
        '<div class="mb16">' + chipSel('cKartu', 'Filter kartu', [['', 'Semua kartu']].concat(S.data.kartu.map(function (k) { return [k.id, k.nama]; })), cicUI.kartu, 'f-cic-kartu', true) + '</div>' +
        '<div class="hero-card mb16"><div class="cap">Total cicilan per bulan</div><div class="hero">' + rp(sum(aktif, function (c) { return D.cicilan[c.id].perBulan; })) + '</div><div class="cap">Total sisa pokok</div><div class="hero" style="margin-bottom:0">' + rp(sum(aktif, function (c) { return D.cicilan[c.id].sisaPokok; })) + '</div></div>' +
        (arr.length ? '<div class="stack cardlist">' + arr.map(cicilanCard).join('') + '</div>' : '<div class="card">' + emptyBox('calendar', 'Belum ada cicilan', cicUI.f === 'Semua' ? 'Tambahkan cicilan untuk melihat jadwal dan sisa pokok.' : 'Tidak ada cicilan dengan status ini.', '<button class="btn btn-o sm" data-act="tambah-cicilan">Tambah Cicilan</button>') + '</div>');
    }
  };
  ACT['f-cic'] = function (el) { cicUI.f = el.dataset.f; renderView(true); };
  CHG['f-cic-kartu'] = function (el) { cicUI.kartu = el.value; renderView(true); };
  ACT['tambah-cicilan'] = function (el) { if (!kartuAktif().length) { toast('Tambahkan kartu terlebih dahulu.', 'warn'); go('kartu-form', {}); return; } go('cicilan-form', { pre: { kartuId: el && el.dataset && el.dataset.id } }); };

  // ── Form cicilan dengan perhitungan otomatis (live) ──
  var cf = null;
  V['cicilan-form'] = {
    tab: 'cicilan', form: true,
    bar: function (p) { return { kind: 'sub', title: p.id ? 'Ubah Cicilan' : 'Tambah Cicilan' }; },
    render: function (p) {
      var ex = p.id ? S.data.cicilan.filter(function (c) { return c.id === p.id; })[0] : null, pre = p.pre || {}, aktif = kartuAktif();
      cf = ex ? Object.assign({}, ex, { baru: false }) : { id: uid(), kartuId: pre.kartuId || (aktif[0] && aktif[0].id) || '', ket: pre.ket || '', tanggalMulai: pre.tanggal || hariLokal(), pokok: pre.pokok || 0, tenor: 12, jenisBunga: 'persen', nilaiBunga: 0, dibuat: hariLokal(), baru: true };
      cf.tenorKustom = [3, 6, 9, 12, 18, 24].indexOf(cf.tenor) < 0;
      var opsi = aktif.slice(); if (ex && S.kmap[ex.kartuId] && !opsi.some(function (k) { return k.id === ex.kartuId; })) opsi.push(S.kmap[ex.kartuId]);
      return '<div class="form-wrap stack" style="gap:16px"><section class="card"><h2 class="h3 mb16 row gap8"><span class="cat" style="width:36px;height:36px">' + ic('card') + '</span>Informasi Cicilan</h2>' +
        '<div class="field"><label class="lbl" for="cfKartu">Kartu</label><select class="sel" id="cfKartu" data-ch="cf-kartu">' + opsi.map(function (k) { return '<option value="' + k.id + '" ' + (k.id === cf.kartuId ? 'selected' : '') + '>' + esc(k.nama) + ' •••• ' + esc(k.digit) + '</option>'; }).join('') + '</select><span class="help" id="cfSisa"></span></div>' +
        '<div class="field"><label class="lbl" for="cfKet">Keterangan</label><input class="inp" id="cfKet" maxlength="120" data-in="cf-ket" value="' + esc(cf.ket) + '" placeholder="Contoh: MacBook Air M3" autocomplete="off"><div class="errmsg" id="e-cket" hidden></div></div>' +
        '<div class="field"><label class="lbl" for="cfTgl">Tanggal mulai</label><input class="inp" type="date" id="cfTgl" data-ch="cf-tgl" value="' + cf.tanggalMulai + '"></div>' +
        '<div class="field" style="margin-bottom:0"><label class="lbl" for="cfPokok">Pokok cicilan</label><div class="pre"><b>Rp</b><input class="inp" id="cfPokok" inputmode="numeric" data-in="cf-pokok" value="' + fmtInput(cf.pokok) + '" placeholder="0" autocomplete="off"></div><div class="errmsg" id="e-cpokok" hidden></div></div></section>' +
        '<section class="card"><h2 class="h3 mb16 row gap8"><span class="cat" style="width:36px;height:36px">' + ic('calendar') + '</span>Skema Tenor &amp; Bunga</h2><div class="field"><span class="lbl">Pilih tenor (bulan)</span><div class="chips" id="cfTenor">' +
        [3, 6, 9, 12, 18, 24].map(function (t) { return '<button type="button" class="chip circle ' + (cf.tenor === t && !cf.tenorKustom ? 'on' : '') + '" data-act="cf-tenor" data-t="' + t + '">' + t + '</button>'; }).join('') + '<button type="button" class="chip dash ' + (cf.tenorKustom ? 'on' : '') + '" data-act="cf-tenor-kustom">+ Custom</button></div>' +
        '<div id="cfKustomWrap" ' + (cf.tenorKustom ? '' : 'hidden') + ' style="margin-top:10px"><div class="suf"><input class="inp" id="cfKustom" inputmode="numeric" data-in="cf-kustom" value="' + (cf.tenorKustom ? cf.tenor : '') + '" placeholder="Jumlah bulan (1-60)"><b>bulan</b></div></div></div>' +
        '<div class="field"><span class="lbl">Jenis biaya</span><div class="seg" role="group"><button type="button" class="' + (cf.jenisBunga === 'persen' ? 'on' : '') + '" data-act="cf-jenis" data-j="persen">Bunga %</button><button type="button" class="' + (cf.jenisBunga === 'tetap' ? 'on' : '') + '" data-act="cf-jenis" data-j="tetap">Biaya Tetap</button></div></div>' +
        '<div class="field" style="margin-bottom:0"><label class="lbl" for="cfBunga" id="cfBungaLbl"></label><div id="cfBungaWrap"></div></div></section>' +
        '<section class="card calc" aria-live="polite"><div class="row between mb16"><h2 class="h3">Hasil Perhitungan Otomatis</h2><span class="pill p-solid">Live Preview</span></div><div class="card row between" style="box-shadow:none;margin-bottom:8px"><div><div class="cap">Cicilan per bulan</div><div class="big" id="cfPerBulan"></div></div><span class="cat" style="width:44px;height:44px;border-radius:50%">' + ic('calc') + '</span></div><div id="cfHasil"></div></section>' +
        '<div class="sticky-actions"><button type="button" class="btn btn-s" data-act="back">Batal</button><button type="button" class="btn btn-p" data-act="cf-simpan">Simpan Cicilan</button></div></div>';
    },
    after: function () { cfBunga(); cfRefresh(); }
  };
  function cfBunga() {
    var persen = cf.jenisBunga === 'persen';
    $('#cfBungaLbl').textContent = persen ? 'Suku bunga' : 'Biaya tetap per bulan';
    $('#cfBungaWrap').innerHTML = persen ? '<div class="suf"><input class="inp" id="cfBunga" inputmode="decimal" data-in="cf-bunga" value="' + (cf.nilaiBunga || '') + '" placeholder="0"><b>% / bln</b></div>' : '<div class="pre"><b>Rp</b><input class="inp" id="cfBunga" inputmode="numeric" data-in="cf-bunga" value="' + fmtInput(cf.nilaiBunga) + '" placeholder="0"></div>';
  }
  function cfRefresh() {
    var k = S.kmap[cf.kartuId]; if (!k) return; var h = E.hitungCicilan(cf.pokok, cf.tenor, cf.jenisBunga, cf.nilaiBunga);
    var awal = E.periodeDari(cf.tanggalMulai, k), akhir = E.geserPeriode(awal, Math.max(0, cf.tenor - 1)), sisa = stat(k.id).sisaLimit;
    $('#cfSisa').textContent = 'Sisa limit ' + rp(sisa);
    $('#cfPerBulan').textContent = rp(h.perBulan);
    $('#cfHasil').innerHTML = [['Total yang dibayar', '<b>' + rp(h.total) + '</b>'], ['Total bunga / biaya', '<b>' + rp(Math.max(0, h.bunga)) + '</b>'], ['Cicilan pertama tertagih', '<b>' + E.labelPeriodePendek(awal) + '</b>'], ['Tanggal lunas', '<b>' + tgl(E.jatuhTempo(akhir, k)) + '</b>'],
      ['Dampak ke sisa limit', '<span class="pill p-late" style="height:28px">-' + rp(cf.baru ? cf.pokok : 0) + '</span>']].map(function (r) { return '<div class="kv" style="border-top:1px solid var(--line)"><span class="muted">' + r[0] + '</span>' + r[1] + '</div>'; }).join('');
  }
  INP['cf-ket'] = function (el) { cf.ket = el.value; $('#e-cket').hidden = true; };
  INP['cf-pokok'] = function (el) { var n = angka(el.value); el.value = fmtInput(n); cf.pokok = n; $('#e-cpokok').hidden = true; cfRefresh(); };
  INP['cf-bunga'] = function (el) { if (cf.jenisBunga === 'tetap') { var n = angka(el.value); el.value = fmtInput(n); cf.nilaiBunga = n; } else { el.value = el.value.replace(/[^\d.,]/g, ''); cf.nilaiBunga = Math.min(100, desimal(el.value)); } cfRefresh(); };
  INP['cf-kustom'] = function (el) { var n = Math.max(1, Math.min(60, angka(el.value))); el.value = el.value ? n : ''; if (el.value) { cf.tenor = n; cfRefresh(); } };
  CHG['cf-kartu'] = function (el) { cf.kartuId = el.value; cfRefresh(); };
  CHG['cf-tgl'] = function (el) { if (E.sah(el.value)) { cf.tanggalMulai = el.value; cfRefresh(); } };
  ACT['cf-tenor'] = function (el) { cf.tenor = +el.dataset.t; cf.tenorKustom = false; $('#cfKustomWrap').hidden = true; $$('#cfTenor .chip').forEach(function (c) { c.classList.toggle('on', c.dataset.t == cf.tenor); }); cfRefresh(); };
  ACT['cf-tenor-kustom'] = function () { cf.tenorKustom = true; $$('#cfTenor .chip').forEach(function (c) { c.classList.toggle('on', c.classList.contains('dash')); }); $('#cfKustomWrap').hidden = false; $('#cfKustom').focus(); };
  ACT['cf-jenis'] = function (el) { cf.jenisBunga = el.dataset.j; cf.nilaiBunga = 0; $$('.seg button[data-act="cf-jenis"]').forEach(function (b) { b.classList.toggle('on', b.dataset.j === cf.jenisBunga); }); cfBunga(); cfRefresh(); };
  ACT['cf-simpan'] = function () {
    var ok = true;
    if (!cf.ket.trim()) { var e = $('#e-cket'); e.hidden = false; e.innerHTML = ic('alert', 'sm') + 'Keterangan wajib diisi.'; ok = false; }
    if (!(cf.pokok > 0)) { var e2 = $('#e-cpokok'); e2.hidden = false; e2.innerHTML = ic('alert', 'sm') + 'Pokok harus lebih dari 0.'; ok = false; }
    if (!cf.kartuId || !E.sah(cf.tanggalMulai) || !(cf.tenor >= 1 && cf.tenor <= 60)) ok = false;
    if (!ok) { var f = $('.errmsg:not([hidden])'); if (f) f.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    var c = { id: cf.id, kartuId: cf.kartuId, ket: cf.ket.trim(), tanggalMulai: cf.tanggalMulai, pokok: cf.pokok, tenor: cf.tenor, jenisBunga: cf.jenisBunga, nilaiBunga: cf.nilaiBunga, dibuat: cf.dibuat };
    var baru = cf.baru; simpanCicilan(c); toast(baru ? 'Cicilan disimpan.' : 'Perubahan cicilan disimpan.', 'ok'); stack.pop(); go('cicilan-detail', { id: c.id }, { ganti: true });
  };

  V['cicilan-detail'] = {
    tab: 'cicilan', bar: { kind: 'sub', title: 'Detail Cicilan' },
    render: function (p) {
      var c = S.data.cicilan.filter(function (x) { return x.id === p.id; })[0], d = c && S.D.cicilan[c.id], k = c && S.kmap[c.kartuId];
      if (!c || !d || !k) return '<div class="card">' + emptyBox('alert', 'Cicilan tidak ditemukan', 'Cicilan mungkin sudah dihapus.', '<button class="btn btn-p sm" data-go="cicilan">Ke daftar cicilan</button>') + '</div>';
      var kv = function (a, b, cls) { return '<div><div class="cap">' + a + '</div><div class="b ' + (cls || '') + '" style="font-size:15px;margin-top:2px">' + b + '</div></div>'; };
      return '<div class="cols2"><div class="stack"><section class="card"><div class="row">' + tile(k) + '<div class="grow"><div class="h3 clamp">' + esc(c.ket) + '</div><div class="cap">' + esc(k.nama) + '</div></div>' + (d.lunas ? '<span class="pill p-ok">Lunas</span>' : '<span class="pill p-info">Belum lunas</span>') + '</div>' +
        '<hr class="hr"><div class="row between"><span>Cicilan ke ' + d.ke + ' dari ' + c.tenor + '</span><b class="link">' + (d.ke / c.tenor * 100).toFixed(1).replace('.', ',') + '%</b></div><div class="bar ' + (d.lunas ? 'ok' : '') + ' mt8"><i style="width:' + (d.ke / c.tenor * 100) + '%"></i></div></section>' +
        '<section class="card"><div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">' + kv('Pokok', rp(c.pokok)) + kv('Bunga / biaya', rp(Math.max(0, d.bunga))) + kv('Cicilan/bulan', rp(d.perBulan)) + kv('Total', rp(d.total)) + kv('Tanggal mulai', tgl(c.tanggalMulai)) + kv('Tanggal lunas', tgl(d.tglLunas)) + kv('Sisa tenor', Math.max(0, d.sisaTenor) + ' bulan') + kv('Sisa pokok', rp(d.sisaPokok), 'link') + '</div></section>' +
        '<div class="row" style="justify-content:center;gap:24px"><button class="btn btn-g" data-act="ubah-cicilan" data-id="' + c.id + '">Edit</button><button class="btn btn-g txt-danger" data-act="hapus-cicilan" data-id="' + c.id + '">Hapus</button></div></div>' +
        '<section class="card flush"><div class="card-h" style="padding:16px 16px 0"><h2 class="h3">Jadwal Cicilan</h2><span class="cap">' + c.tenor + ' Bulan</span></div><div class="tbl-wrap" style="margin:0;padding:0"><table class="tbl"><thead><tr><th>No</th><th>Periode</th><th>Jatuh tempo</th><th class="r">Jumlah</th><th>Status</th></tr></thead><tbody>' +
        d.rows.map(function (r) {
          var pill = r.status === 'Dibayar' ? '<span class="pill p-ok">Dibayar</span>' : r.status === 'Tertagih' ? '<span class="pill p-solid">Tertagih</span>' : '<span class="pill p-line">Mendatang</span>';
          return '<tr' + (r.status === 'Tertagih' ? ' style="background:var(--primary-t)"' : '') + '><td>' + r.no + '</td><td style="white-space:nowrap">' + E.labelPeriodePendek(r.periode) + '</td><td style="white-space:nowrap">' + tglP(r.jatuhTempo) + '</td><td class="r b" style="white-space:nowrap">' + rp(r.jumlah) + '</td><td>' + pill + '</td></tr>';
        }).join('') + '</tbody></table></div></section></div>';
    }
  };
  ACT['ubah-cicilan'] = function (el) { go('cicilan-form', { id: el.dataset.id }); };
  ACT['hapus-cicilan'] = function (el) {
    var c = S.data.cicilan.filter(function (x) { return x.id === el.dataset.id; })[0]; if (!c) return;
    konfirmasi({ judul: 'Hapus cicilan ini?', pesan: c.ket + ' akan dihapus dari semua tagihan. Pembayaran tagihan yang sudah dicatat tidak ikut terhapus.', ok: 'Hapus', bahaya: true }).then(function (y) {
      if (!y) return; hapusCicilan(c.id); toast('Cicilan dihapus.', 'ok', { label: 'Urungkan', fn: function () { simpanCicilan(c); } }); kembali();
    });
  };

  // ════════ LAPORAN ════════
  var rpUI = { r: 'bulan', dari: '', ke: '', tab: 'Transaksi', q: '', kartu: '', kat: '', st: '', hal: 1 };
  function rentangLaporan() {
    var p = E.parseISO(S.hari), akhirP = E.periodeStr(p.y, p.m), awalP;
    if (rpUI.r === 'tahun') awalP = p.y + '-01'; else if (rpUI.r === 'kustom' && rpUI.dari && rpUI.ke) { awalP = rpUI.dari; akhirP = rpUI.ke; if (awalP > akhirP) { var t = awalP; awalP = akhirP; akhirP = t; } }
    else awalP = E.geserPeriode(akhirP, -((rpUI.r === '3' ? 3 : rpUI.r === '6' ? 6 : 1) - 1));
    var a = E.parsePeriode(akhirP);
    return { awalP: awalP, akhirP: akhirP, dari: awalP + '-01', ke: E.iso(a.y, a.m, E.hariDalamBulan(a.y, a.m)) };
  }
  function laporanTabel(R) {
    var rows, kolom, UK = 10;
    if (rpUI.tab === 'Transaksi') {
      var q = rpUI.q.toLowerCase();
      rows = S.data.transaksi.filter(function (t) {
        if (t.tanggal < R.dari || t.tanggal > R.ke) return false; if (rpUI.kartu && t.kartuId !== rpUI.kartu) return false; if (rpUI.kat && t.kategori !== rpUI.kat) return false;
        if (q) { var k = S.kmap[t.kartuId] || { nama: '' }; if ((t.ket + ' ' + k.nama + ' ' + t.kategori).toLowerCase().indexOf(q) < 0) return false; } return true;
      });
      kolom = '<tr><th>Tanggal</th><th>Kartu</th><th>Keterangan</th><th>Kategori</th><th class="r">Nominal</th></tr>';
      var tot = rows.length, hal = Math.min(rpUI.hal, Math.max(1, Math.ceil(tot / UK))), sl = rows.slice((hal - 1) * UK, hal * UK);
      return { n: tot, hal: hal, UK: UK, html: '<table class="tbl"><thead>' + kolom + '</thead><tbody>' + sl.map(function (t) { var k = S.kmap[t.kartuId] || { nama: '—', digit: '' }; return '<tr><td style="white-space:nowrap">' + tgl(t.tanggal) + '</td><td style="white-space:nowrap">' + esc(k.nama) + ' ••' + esc(k.digit) + '</td><td>' + esc(t.ket || '—') + '</td><td>' + (t.kategori ? '<span class="tag">' + esc(t.kategori) + '</span>' : '') + '</td><td class="r neg b" style="white-space:nowrap">-' + rp(t.nominal) + '</td></tr>'; }).join('') + '</tbody></table>' };
    }
    var qq = rpUI.q.toLowerCase();
    rows = S.D.tagihan.filter(function (b) {
      if (b.periode < R.awalP || b.periode > R.akhirP) return false; if (rpUI.kartu && b.kartuId !== rpUI.kartu) return false; if (rpUI.st && b.status !== rpUI.st) return false;
      if (qq && ((S.kmap[b.kartuId] || { nama: '' }).nama.toLowerCase().indexOf(qq) < 0)) return false; return true;
    }).sort(function (a, b) { return a.periode < b.periode ? 1 : -1; });
    var tot2 = rows.length, hal2 = Math.min(rpUI.hal, Math.max(1, Math.ceil(tot2 / UK))), sl2 = rows.slice((hal2 - 1) * UK, hal2 * UK);
    return { n: tot2, hal: hal2, UK: UK, html: '<table class="tbl"><thead><tr><th>Periode</th><th>Kartu</th><th>Jatuh tempo</th><th>Status</th><th class="r">Total</th></tr></thead><tbody>' + sl2.map(function (b) { var k = S.kmap[b.kartuId] || { nama: '—' }; return '<tr><td style="white-space:nowrap">' + E.labelPeriodePendek(b.periode) + '</td><td style="white-space:nowrap">' + esc(k.nama) + '</td><td style="white-space:nowrap">' + tglP(b.jatuhTempo) + '</td><td>' + pillTagihan(b) + '</td><td class="r b" style="white-space:nowrap">' + rp(b.total) + '</td></tr>'; }).join('') + '</tbody></table>' };
  }
  function tabelLaporanHTML() {
    var R = rentangLaporan(), t = laporanTabel(R), hal = t.hal, tp = Math.max(1, Math.ceil(t.n / t.UK)), pg = '';
    for (var i = Math.max(1, hal - 2); i <= Math.min(tp, Math.max(hal + 2, 5)); i++) pg += '<button type="button" class="' + (i === hal ? 'on' : '') + '" data-act="lap-hal" data-h="' + i + '" aria-label="Halaman ' + i + '">' + i + '</button>';
    return (t.n ? '<div class="tbl-wrap">' + t.html + '</div>' : emptyBox('search', 'Tidak ada data', 'Ubah rentang waktu atau filter.')) +
      '<div class="row between mt16 no-print wrap"><span class="cap">Menampilkan ' + (t.n ? (hal - 1) * t.UK + 1 : 0) + '–' + Math.min(t.n, hal * t.UK) + ' dari ' + t.n + ' data</span><div class="pager"><button type="button" data-act="lap-hal" data-h="' + (hal - 1) + '" ' + (hal <= 1 ? 'disabled' : '') + ' aria-label="Sebelumnya">‹</button>' + pg + '<button type="button" data-act="lap-hal" data-h="' + (hal + 1) + '" ' + (hal >= tp ? 'disabled' : '') + ' aria-label="Berikutnya">›</button></div></div>';
  }
  V.laporan = {
    tab: 'laporan', bar: { kind: 'main' },
    render: function () {
      var R = rentangLaporan(), trx = S.data.transaksi, p = E.parseISO(S.hari), nowP = E.periodeStr(p.y, p.m);
      var bulanPer = {}; trx.forEach(function (t) { var b = t.tanggal.slice(0, 7); bulanPer[b] = (bulanPer[b] || 0) + t.nominal; });
      var n = rpUI.r === 'bulan' ? 6 : Math.min(12, (parseInt(R.akhirP.slice(0, 4), 10) * 12 + parseInt(R.akhirP.slice(5), 10)) - (parseInt(R.awalP.slice(0, 4), 10) * 12 + parseInt(R.awalP.slice(5), 10)) + 1);
      var items = []; for (var i = n - 1; i >= 0; i--) { var b = E.geserPeriode(rpUI.r === 'bulan' ? nowP : R.akhirP, -i); items.push({ l: E.BULAN_P[E.parsePeriode(b).m - 1], v: bulanPer[b] || 0, hi: b === (rpUI.r === 'bulan' ? nowP : R.akhirP) }); }
      var inR = trx.filter(function (t) { return t.tanggal >= R.dari && t.tanggal <= R.ke; }), per = {}, kat = {}, tot = 0;
      inR.forEach(function (t) { per[t.kartuId] = (per[t.kartuId] || 0) + t.nominal; var kk = t.kategori || 'Lainnya'; kat[kk] = (kat[kk] || 0) + t.nominal; tot += t.nominal; });
      var segs = Object.keys(per).map(function (id) { return { n: (S.kmap[id] || { nama: '—' }).nama, v: per[id] }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 6).map(function (s, i) { s.c = PALET[i]; return s; });
      var kats = Object.keys(kat).map(function (k) { return { k: k, v: kat[k] }; }).sort(function (a, b) { return b.v - a.v; });
      var kartuOpts = [['', 'Semua kartu']].concat(S.data.kartu.map(function (k) { return [k.id, k.nama]; }));
      var chips = [['bulan', 'Bulan ini'], ['3', '3 bulan'], ['6', '6 bulan'], ['tahun', 'Tahun ini'], ['kustom', 'Kustom']];
      return '<div class="row between wrap mb16"><div><h1 class="h1">Laporan</h1><p class="cap mt8">Pantau tren pemakaian kartu dan rincian tagihan Anda.</p></div><button class="btn btn-s sm no-print" data-act="cetak">' + ic('download') + 'Unduh PDF</button></div>' +
        '<div class="hscroll mb16 no-print">' + chips.map(function (c) { return '<button type="button" class="chip ' + (rpUI.r === c[0] ? 'on' : '') + '" data-act="lap-r" data-r="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
        (rpUI.r === 'kustom' ? '<div class="grid2 mb16 no-print"><div class="field" style="margin:0"><label class="lbl" for="lapDari">Dari bulan</label><input class="inp" type="month" id="lapDari" data-ch="lap-dari" value="' + (rpUI.dari || R.awalP) + '"></div><div class="field" style="margin:0"><label class="lbl" for="lapKe">Sampai bulan</label><input class="inp" type="month" id="lapKe" data-ch="lap-ke" value="' + (rpUI.ke || R.akhirP) + '"></div></div>' : '') +
        '<div class="cols2"><div class="stack"><section class="card"><div class="row between"><span class="chart-tag">Tren Bulanan</span><span class="cap">' + E.labelPeriodePendek(rpUI.r === 'bulan' ? nowP : R.akhirP) + '</span></div><div class="row between" style="margin:8px 0 12px"><h2 class="h3">Pemakaian per bulan</h2><b class="pos">' + rp(bulanPer[rpUI.r === 'bulan' ? nowP : R.akhirP] || 0) + '</b></div>' + barChart(items, 'Grafik batang pemakaian per bulan') + '</section>' +
        '<section class="card"><span class="chart-tag">Distribusi Kartu</span><h2 class="h3" style="margin:8px 0 12px">Pemakaian per kartu</h2>' + (tot ? donut(segs, tot, 'Pemakaian per kartu') + legend(segs, tot) : emptyBox('chart', 'Belum ada data', 'Tidak ada transaksi pada rentang ini.')) + '</section>' +
        '<section class="card"><span class="chart-tag">Kategori Pengeluaran</span><h2 class="h3" style="margin:8px 0 12px">Pemakaian per kategori</h2>' + (kats.length ? '<div class="hb">' + kats.map(function (k) { var pc = Math.round(k.v / tot * 100); return '<div><div class="row between mb8" style="margin-bottom:6px"><span class="row gap8">' + ic(KAT[k.k] || 'wallet', 'sm') + k.k + '</span><b>' + rp(k.v) + ' <span class="muted" style="font-weight:400">(' + pc + '%)</span></b></div><div class="bar"><i style="width:' + pc + '%"></i></div></div>'; }).join('') + '</div>' : '<p class="cap">Belum ada data kategori.</p>') + '</section></div>' +
        '<section class="card" id="lapTabel"><div class="tabs-u no-print">' + ['Transaksi', 'Tagihan'].map(function (t) { return '<button type="button" class="' + (rpUI.tab === t ? 'on' : '') + '" data-act="lap-tab" data-t="' + t + '">' + t + '</button>'; }).join('') + '</div>' +
        '<div class="field no-print" style="margin-bottom:10px"><div style="position:relative"><span style="position:absolute;left:14px;top:14px;color:var(--muted)">' + ic('search') + '</span><input class="inp" type="search" style="padding-left:44px" data-in="lap-q" value="' + esc(rpUI.q) + '" placeholder="' + (rpUI.tab === 'Transaksi' ? 'Cari merchant atau kartu…' : 'Cari kartu…') + '" aria-label="Cari"></div></div>' +
        '<div class="hscroll mb16 no-print">' + chipSel('lKartu', 'Filter kartu', kartuOpts, rpUI.kartu, 'lap-kartu') + (rpUI.tab === 'Transaksi' ? chipSel('lKat', 'Filter kategori', [['', 'Semua kategori']].concat(KAT_LIST.map(function (k) { return [k, k]; })), rpUI.kat, 'lap-kat') : chipSel('lSt', 'Filter status', [['', 'Semua status'], ['Belum bayar', 'Belum bayar'], ['Sebagian', 'Sebagian'], ['Lunas', 'Lunas'], ['Berjalan', 'Berjalan']], rpUI.st, 'lap-st')) + '</div>' +
        '<div id="lapBody">' + tabelLaporanHTML() + '</div></section></div>';
    }
  };
  function lapSegar() { renderView(true); }
  ACT['lap-r'] = function (el) { rpUI.r = el.dataset.r; rpUI.hal = 1; if (rpUI.r === 'kustom' && !rpUI.dari) { var R = rentangLaporan(); rpUI.dari = R.awalP; rpUI.ke = R.akhirP; } lapSegar(); };
  CHG['lap-dari'] = function (el) { if (!el.value) return; rpUI.dari = el.value; rpUI.hal = 1; lapSegar(); };
  CHG['lap-ke'] = function (el) { if (!el.value) return; rpUI.ke = el.value; rpUI.hal = 1; lapSegar(); };
  ACT['lap-tab'] = function (el) { rpUI.tab = el.dataset.t; rpUI.hal = 1; rpUI.q = ''; lapSegar(); };
  ACT['lap-hal'] = function (el) { var h = parseInt(el.dataset.h, 10); if (h >= 1) { rpUI.hal = h; $('#lapBody').innerHTML = tabelLaporanHTML(); } };
  INP['lap-q'] = debounce(function (el) { rpUI.q = el.value; rpUI.hal = 1; $('#lapBody').innerHTML = tabelLaporanHTML(); }, 140);
  CHG['lap-kartu'] = function (el) { rpUI.kartu = el.value; rpUI.hal = 1; lapSegar(); };
  CHG['lap-kat'] = function (el) { rpUI.kat = el.value; rpUI.hal = 1; lapSegar(); };
  CHG['lap-st'] = function (el) { rpUI.st = el.value; rpUI.hal = 1; lapSegar(); };
  ACT.cetak = function () { try { window.print(); } catch (e) { toast('Pencetakan tidak tersedia di tampilan ini. Buka aplikasi di tab baru lalu coba lagi.', 'warn'); } };

  // ════════ PENGATURAN ════════
  var pg = null;
  function setTema(t) {
    LS.set('tema', t); var gelap = t === 'gelap' || (t === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', gelap ? 'gelap' : 'terang');
  }
  function ambilGrup() { try { return JSON.parse(S.data.pengaturan.limitGabungan || '[]'); } catch (e) { return []; } }
  function daftarGrup() {
    return ambilGrup().map(function (g, i) {
      return '<button type="button" class="li click" data-act="grup-edit" data-i="' + i + '"><div class="grow"><div class="b">' + esc(g.nama) + '</div><div class="cap">' + esc(g.kartu.map(function (id) { return (S.kmap[id] || {}).nama; }).filter(Boolean).join(', ')) + '</div></div><b>' + rp(g.limit) + '</b></button>';
    }).join('');
  }
  ACT['grup-edit'] = function (el) {
    var i = +el.dataset.i, list = ambilGrup(), g = list[i] || { nama: '', limit: 0, kartu: [] };
    var lain = []; list.forEach(function (x, j) { if (j !== i) lain = lain.concat(x.kartu); });
    var s = bukaSheet({ title: 'Limit Gabungan', body:
      '<div class="field"><label class="lbl" for="grNama">Nama</label><input class="inp" id="grNama" maxlength="40" value="' + esc(g.nama) + '" placeholder="Contoh: Gabungan BCA"></div>' +
      '<div class="field"><label class="lbl" for="grLimit">Limit gabungan (Rp)</label><input class="inp" id="grLimit" inputmode="numeric" value="' + (g.limit || '') + '"></div>' +
      '<div class="field"><span class="lbl">Kartu (minimal 2)</span>' + S.data.kartu.filter(function (k) { return lain.indexOf(k.id) < 0; }).map(function (k) {
        return '<label class="li"><input type="checkbox" value="' + k.id + '"' + (g.kartu.indexOf(k.id) >= 0 ? ' checked' : '') + '><span class="grow">' + esc(k.nama) + '</span></label>';
      }).join('') + '</div>',
      footer: (i >= 0 ? '<button type="button" class="btn btn-g txt-danger" id="grHapus">Hapus gabungan</button>' : '') + '<button type="button" class="btn btn-p" id="grSimpan">Simpan</button>' });
    function simpan() { simpanPeng({ limitGabungan: JSON.stringify(list) }); tutupSheet(sheets[sheets.length - 1]); $('#lgbList').innerHTML = daftarGrup(); toast('Limit gabungan disimpan.', 'ok'); }
    $('#grSimpan', s.sh).onclick = function () {
      var baru = { nama: $('#grNama', s.sh).value.trim(), limit: angka($('#grLimit', s.sh).value), kartu: $$('input[type=checkbox]:checked', s.sh).map(function (c) { return c.value; }) };
      if (!baru.nama || !(baru.limit > 0) || baru.kartu.length < 2) { toast('Isi nama, limit, dan pilih minimal 2 kartu.', 'err'); return; }
      if (i >= 0) list[i] = baru; else list.push(baru);
      simpan();
    };
    var h = $('#grHapus', s.sh); if (h) h.onclick = function () { list.splice(i, 1); simpan(); };
  };
  V.pengaturan = {
    tab: 'pengaturan', form: true, bar: { kind: 'sub', title: 'Pengaturan' },
    render: function () {
      pg = JSON.parse(JSON.stringify(S.data.pengaturan)); var tema = LS.get('tema') || 'auto', wa = S.wa;
      var hari = [7, 5, 3, 1, 0], aktifWA = pg.waAktif;
      return '<div class="form-wrap stack" style="gap:16px">' +
        '<section class="card"><h2 class="h3 mb16">Tampilan</h2><div class="seg" role="group" aria-label="Tema">' + [['terang', 'Terang'], ['gelap', 'Gelap'], ['auto', 'Otomatis']].map(function (t) { return '<button type="button" class="' + (tema === t[0] ? 'on' : '') + '" data-act="tema" data-t="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div></section>' +
        '<section class="card"><h2 class="h3">Limit Gabungan</h2><p class="cap mt8 mb16">Untuk beberapa kartu yang berbagi satu limit.</p><div id="lgbList">' + daftarGrup() + '</div><button type="button" class="btn btn-s block" data-act="grup-edit" data-i="-1">Tambah limit gabungan</button></section>' +
        '<section class="card"><div class="row between"><div><h2 class="h3">Logo Kartu</h2><p class="cap mt8">Sesuaikan tampilan logo bank pada daftar kartu Anda.</p></div><span class="cat" style="width:48px;height:48px">' + ic('bank') + '</span></div><button class="btn btn-s block mt16" data-act="atur-logo">Atur logo kartu ' + ic('arrow', 'sm') + '</button></section>' +
        '<section class="card"><h2 class="h3">Pengingat Pembayaran</h2><p class="cap mt8 mb16">Atur notifikasi otomatis sebelum tanggal jatuh tempo.</p>' +
        '<div class="row"><span class="cat">' + ic('mail') + '</span><div class="grow"><div class="b">Email</div><div class="cap">Pengingat dikirim lewat Gmail Anda</div></div><button type="button" class="toggle" role="switch" aria-checked="' + !!pg.emailAktif + '" aria-label="Pengingat email" data-act="pg-tog" data-k="emailAktif"></button></div>' +
        '<div class="field mt16"><label class="lbl" for="pgEmail">Email tujuan</label><input class="inp" id="pgEmail" type="email" data-in="pg-txt" data-k="email" value="' + esc(pg.email) + '" placeholder="nama@email.com" autocomplete="email"></div><hr class="hr">' +
        '<div class="row"><span class="cat">' + ic('chat') + '</span><div class="grow"><div class="b">WhatsApp</div><div class="cap" id="pgWaStat">' + (wa.tokenAda ? 'Layanan terhubung (token tersimpan)' : 'Belum terhubung — token layanan belum diisi') + '</div></div><button type="button" class="toggle" role="switch" aria-checked="' + !!pg.waAktif + '" aria-label="Pengingat WhatsApp" data-act="pg-tog" data-k="waAktif"></button></div>' +
        '<div class="field mt16"><label class="lbl" for="pgWa">Nomor WhatsApp</label><input class="inp" id="pgWa" type="tel" data-in="pg-txt" data-k="waNomor" value="' + esc(pg.waNomor) + '" placeholder="+62 812-3456-7890" autocomplete="tel"></div>' +
        '<div class="field"><label class="lbl" for="pgTok">Token layanan WhatsApp (Fonnte)</label><div class="row"><input class="inp" id="pgTok" type="password" autocomplete="off" placeholder="' + (wa.tokenAda ? esc(wa.tokenSamar) : 'Tempel token dari dashboard Fonnte') + '"><button type="button" class="btn btn-s sm" data-act="simpan-token">Simpan</button></div><span class="help">Token disimpan aman di server (Script Properties), tidak pernah ditampilkan kembali.</span></div><hr class="hr">' +
        '<div class="field"><span class="lbl">Jadwal pengingat</span><div class="chips" id="pgHari">' + hari.map(function (h) { return '<button type="button" class="chip ' + (pg.hariPengingat.indexOf(h) >= 0 ? 'on' : '') + '" data-act="pg-hari" data-h="' + h + '" aria-pressed="' + (pg.hariPengingat.indexOf(h) >= 0) + '">' + (h ? 'H-' + h : 'Hari H') + '</button>'; }).join('') + '</div><span class="help">Tagihan terlambat tetap diingatkan setiap hari.</span></div>' +
        '<div class="field"><label class="lbl" for="pgJam">Waktu pengingat (WIB)</label><input class="inp" id="pgJam" type="time" data-in="pg-txt" data-k="jamKirim" value="' + esc(pg.jamKirim) + '"></div>' +
        '<button type="button" class="btn btn-s block" data-act="uji-pengingat">' + ic('send', 'sm') + 'Kirim pengingat uji coba</button></section>' +
        '<section class="card"><h2 class="h3">Biaya Materai Default</h2><p class="cap mt8 mb16">Dipakai sebagai nilai awal saat menambah kartu baru.</p><div class="grid2"><div class="field" style="margin:0"><label class="lbl" for="pgMat">Nominal materai</label><div class="pre"><b>Rp</b><input class="inp" id="pgMat" inputmode="numeric" data-in="pg-rp" data-k="materai" value="' + fmtInput(pg.materai) + '"></div></div><div class="field" style="margin:0"><label class="lbl" for="pgAmb">Ambang tagihan</label><div class="pre"><b>Rp</b><input class="inp" id="pgAmb" inputmode="numeric" data-in="pg-rp" data-k="ambang" value="' + fmtInput(pg.ambang) + '"></div></div></div></section>' +
        '<section class="card"><h2 class="h3 mb16">Umum</h2><div class="field"><label class="lbl" for="pgNama">Nama panggilan</label><input class="inp" id="pgNama" data-in="pg-txt" data-k="nama" maxlength="40" value="' + esc(pg.nama) + '" placeholder="Ditampilkan di sapaan Dashboard"></div>' +
        '<div class="field"><label class="lbl" for="pgFmt">Format tanggal</label><select class="sel" id="pgFmt" data-ch="pg-fmt"><option value="panjang" ' + (pg.formatTanggal === 'panjang' ? 'selected' : '') + '>21 Mei 2026</option><option value="angka" ' + (pg.formatTanggal === 'angka' ? 'selected' : '') + '>DD/MM/YYYY (31/12/2026)</option></select></div>' +
        '<div class="field" style="margin-bottom:0"><label class="lbl" for="pgTz">Zona waktu</label><input class="inp" id="pgTz" value="Asia/Jakarta (WIB)" readonly></div></section>' +
        '<section class="card"><h2 class="h3 mb16">Data &amp; Keamanan</h2><div class="stack" style="gap:8px"><button type="button" class="btn btn-s block" data-act="muat-server">' + ic('refresh', 'sm') + 'Sinkronkan ulang dari server</button>' +
        (S.kunci ? '<button type="button" class="btn btn-s block" data-act="ubah-kode">' + ic('lock', 'sm') + 'Ubah kode akses</button><button type="button" class="btn btn-s block" data-act="keluar">' + ic('logout', 'sm') + 'Kunci aplikasi sekarang</button>'
          : '') + '</div></section>' +
        '<div class="sticky-actions"><button type="button" class="btn btn-p" data-act="pg-simpan">Simpan Pengaturan</button></div></div>';
    }
  };
  INP['pg-txt'] = function (el) { pg[el.dataset.k] = el.value; };
  INP['pg-rp'] = function (el) { var n = angka(el.value); el.value = fmtInput(n); pg[el.dataset.k] = n; };
  CHG['pg-fmt'] = function (el) { pg.formatTanggal = el.value; };
  ACT['pg-tog'] = function (el) { pg[el.dataset.k] = !pg[el.dataset.k]; el.setAttribute('aria-checked', !!pg[el.dataset.k]); };
  ACT['pg-hari'] = function (el) {
    var h = +el.dataset.h, i = pg.hariPengingat.indexOf(h); if (i >= 0) pg.hariPengingat.splice(i, 1); else pg.hariPengingat.push(h);
    pg.hariPengingat.sort(function (a, b) { return b - a; }); el.classList.toggle('on', i < 0); el.setAttribute('aria-pressed', i < 0);
  };
  ACT.tema = function (el) { setTema(el.dataset.t); $$('[data-act="tema"]').forEach(function (b) { b.classList.toggle('on', b === el); }); };
  ACT['pg-simpan'] = function () {
    if (pg.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(pg.email)) { toast('Format email tidak valid.', 'err'); $('#pgEmail').focus(); return; }
    if (pg.waAktif && !/^\+?[\d\s-]{8,20}$/.test(pg.waNomor || '')) { toast('Isi nomor WhatsApp yang valid.', 'err'); $('#pgWa').focus(); return; }
    var patch = { nama: pg.nama.trim(), emailAktif: !!pg.emailAktif, email: pg.email.trim(), waAktif: !!pg.waAktif, waNomor: (pg.waNomor || '').trim(), hariPengingat: pg.hariPengingat, jamKirim: pg.jamKirim || '08:00', materai: pg.materai, ambang: pg.ambang, formatTanggal: pg.formatTanggal };
    simpanPeng(patch); toast('Pengaturan disimpan.', 'ok'); renderBar();
  };
  ACT['simpan-token'] = function () {
    var v = $('#pgTok').value.trim(); if (!v) { toast('Tempel token terlebih dahulu.', 'warn'); return; }
    gas('simpanRahasia', S.token, 'FONNTE_TOKEN', v).then(function (r) {
      if (!r.success) { if (r.code === 'AUTH') return tampilkanKunci(); return toast(r.message, 'err'); }
      S.wa = { tokenAda: r.data.ada, tokenSamar: r.data.samar }; $('#pgTok').value = ''; $('#pgTok').placeholder = r.data.samar; $('#pgWaStat').textContent = 'Layanan terhubung (token tersimpan)'; toast('Token tersimpan aman di server.', 'ok'); persist();
    }).catch(function (e) { toast('Gagal menyimpan token: ' + e.message, 'err'); });
  };
  ACT['uji-pengingat'] = function (el) {
    ACT['pg-simpan'](); el.disabled = true; var lama = el.innerHTML; el.innerHTML = '<span class="spin"></span> Mengirim…';
    flush().then(function () { return gas('kirimPengingatUji', S.token); }).then(function (r) { toast(r.success ? r.message : r.message, r.success ? 'ok' : 'err'); })
      .catch(function (e) { toast('Gagal: ' + e.message, 'err'); }).then(function () { el.disabled = false; el.innerHTML = lama; });
  };
  ACT['muat-server'] = function () { toast('Menyinkronkan…'); flush().then(function () { return segarkan(true); }).then(function () { toast('Data diperbarui dari server.', 'ok'); }); };
  ACT['atur-logo'] = function () {
    if (!S.data.kartu.length) { toast('Belum ada kartu.', 'warn'); return; }
    bukaSheet({ title: 'Atur Logo Kartu', body: '<div class="stack" style="gap:0">' + S.data.kartu.map(function (k) { return '<button type="button" class="li click" data-act="logo-kartu" data-id="' + k.id + '">' + tile(k, 'sm') + '<div class="grow"><div class="b clamp">' + esc(k.nama) + '</div><div class="cap">•••• ' + esc(k.digit) + ' · ' + (k.logo && k.logo !== 'inisial' ? esc(k.logo) : 'Inisial') + '</div></div>' + ic('chev') + '</button>'; }).join('') + '</div>' });
  };
  ACT['logo-kartu'] = function (el) {
    var k = S.kmap[el.dataset.id]; if (!k) return; var pilih = k.logo, q = '';
    function grid() {
      var arr = BANKS.filter(function (b) { return !q || b[0].toLowerCase().indexOf(q) >= 0; });
      return '<div class="logo-grid">' + arr.map(function (b) { return '<button type="button" class="logo-opt ' + (pilih === b[0] ? 'on' : '') + '" data-act="lg2" data-v="' + b[0] + '">' + isiTile(b) + b[0] + '</button>'; }).join('') + '<button type="button" class="logo-opt dash ' + (pilih === 'inisial' ? 'on' : '') + '" data-act="lg2" data-v="inisial"><span class="tile lg">' + esc(inisial(k.bank || k.nama)) + '</span>Gunakan inisial</button></div>';
    }
    var s = bukaSheet({ title: 'Pilih Logo Bank', horizontal: true, body: '<p class="cap mb16">Kartu: <b>' + esc(k.nama) + '</b></p><div class="field"><input class="inp" type="search" id="lg2Q" placeholder="Cari nama bank…" aria-label="Cari bank"></div><div id="lg2Grid">' + grid() + '</div>' + tombolLogo(),
      footer: '<button type="button" class="btn btn-s" data-act="tutup-sheet">Batal</button><button type="button" class="btn btn-p" id="lg2Ok">Pilih logo</button>' });
    $('#lg2Q', s.sh).oninput = function () { q = this.value.toLowerCase(); $('#lg2Grid', s.sh).innerHTML = grid(); };
    s.sh.addEventListener('click', function (e) { var b = e.target.closest('[data-act="lg2"]'); if (b) { pilih = b.dataset.v; $('#lg2Grid', s.sh).innerHTML = grid(); } });
    aksiLogo(s.sh, function () { return pilih && pilih !== 'inisial' ? pilih : k.bank; }, function (n) { pilih = n; k = Object.assign({}, k, { logo: n }); simpanKartu(Object.assign({}, k)); $('#lg2Grid', s.sh).innerHTML = grid(); });
    $('#lg2Ok', s.sh).onclick = function () { simpanKartu(Object.assign({}, k, { logo: pilih })); sheets.slice().forEach(function (x) { tutupSheet(x); }); toast('Logo kartu diperbarui.', 'ok'); };
  };
  ACT['ubah-kode'] = function () {
    var s = bukaSheet({ title: 'Ubah Kode Akses', modal: true, horizontal: true, fokus: '#kdLama',
      body: '<div class="field"><label class="lbl" for="kdLama">Kode akses saat ini</label><input class="inp" id="kdLama" type="password" autocomplete="current-password"></div><div class="field" style="margin-bottom:0"><label class="lbl" for="kdBaru">Kode akses baru</label><input class="inp" id="kdBaru" type="password" autocomplete="new-password"><span class="help">Minimal 8 karakter, kombinasi huruf dan angka.</span><div class="errmsg" id="e-kd" hidden></div></div>',
      footer: '<button type="button" class="btn btn-s" data-act="tutup-sheet">Batal</button><button type="button" class="btn btn-p" id="kdOk">Simpan</button>' });
    $('#kdOk', s.sh).onclick = function () {
      var b = this; b.disabled = true;
      gas('ubahKodeAkses', S.token, $('#kdLama', s.sh).value, $('#kdBaru', s.sh).value).then(function (r) {
        b.disabled = false; var e = $('#e-kd', s.sh);
        if (!r.success) { e.hidden = false; e.innerHTML = ic('alert', 'sm') + esc(r.message); return; }
        S.token = r.data.token; LS.set('token', S.token); tutupSheet(s); toast(r.message, 'ok');
      }).catch(function (er) { b.disabled = false; toast(er.message, 'err'); });
    };
  };

  // ════════ KUNCI APLIKASI ════════
  function tampilkanKunci() {
    sembunyikanBoot(); $('#lock').hidden = false; document.body.style.overflow = 'hidden'; setTimeout(function () { $('#lockInp').focus(); }, 80);
  }
  ACT.login = function () {
    var inp = $('#lockInp'), err = $('#lockErr'), btn = $('#lockBtn'); if (!inp.value) return; btn.disabled = true; btn.innerHTML = '<span class="spin"></span> Memeriksa…'; err.hidden = true;
    gas('login', inp.value).then(function (r) {
      btn.disabled = false; btn.textContent = 'Buka';
      if (!r.success) { err.hidden = false; err.innerHTML = ic('alert', 'sm') + esc(r.message); inp.select(); return; }
      S.token = r.data.token; LS.set('token', S.token); inp.value = ''; $('#lock').hidden = true; document.body.style.overflow = ''; S.kunci = true;
      segarkan(true); if (S.queue.length) sched(50);
    }).catch(function (e) { btn.disabled = false; btn.textContent = 'Buka'; err.hidden = false; err.textContent = 'Tidak dapat terhubung: ' + e.message; });
  };
  ACT.keluar = function () { S.token = ''; LS.del('token'); LS.del('cache2'); tampilkanKunci(); };

  // ════════ INISIALISASI ════════
  function init() {
    S.token = LS.get('token') || ''; S.queue = LS.get('queue') || [];
    LS.del('cache');
    var cache = LS.get('cache2'), kunciPerluToken = false;
    if (cache && cache.data) {
      if (cache.kunci && !S.token) kunciPerluToken = true;
      else {
        S.data = Object.assign({ kartu: [], transaksi: [], cicilan: [], pembayaran: [], gambar: [] }, cache.data); S.data.pengaturan = Object.assign({}, PENG0, cache.data.pengaturan || {});
        S.rev = cache.rev || ''; S.kunci = !!cache.kunci; S.wa = cache.wa || S.wa; urutTrx(); S.siap = true;
      }
    }
    recalc(); tampil('dashboard', {}, 0); renderSide();
    if (S.siap) sembunyikanBoot();
    try { history.replaceState({ kk: 0 }, ''); } catch (e) { histOK = false; }
    if (kunciPerluToken) { tampilkanKunci(); return; }
    (S.queue.length ? flush() : Promise.resolve()).then(function () { return segarkan(false); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden && $('#lock').hidden) { recalc(); refreshUI(); if (!flushing) segarkan(false); } });
    window.addEventListener('online', function () { retry = 0; flush(); });
    window.addEventListener('offline', function () { setSync('offline'); });
    window.addEventListener('pagehide', persistNow);
    setTimeout(sembunyikanBoot, 8000);   // jaga-jaga: jangan menahan layar jika server lambat
  }
  window.KK = { S: S, go: go, ACT: ACT, V: V, recalc: recalc, segarkan: segarkan, flush: flush, bukaFormTrx: bukaFormTrx, E: E };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
