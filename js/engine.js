// Salinan mesin hitung dari Kode.gs: ubah keduanya bersamaan.
window.Engine = (function engineFactory_() {
  'use strict';
  var BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  var BULAN_P = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function hariDalamBulan(y, m) { return new Date(y, m, 0).getDate(); }
  function parseISO(s) { var p = String(s).slice(0, 10).split('-'); return { y: +p[0], m: +p[1], d: +p[2] }; }
  function iso(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  function geser(y, m, n) { var t = y * 12 + (m - 1) + n; return { y: Math.floor(t / 12), m: (t % 12) + 1 }; }
  function periodeStr(y, m) { return y + '-' + pad(m); }
  function parsePeriode(p) { var a = String(p).split('-'); return { y: +a[0], m: +a[1] }; }
  function geserPeriode(p, n) { var x = parsePeriode(p); var r = geser(x.y, x.m, n); return periodeStr(r.y, r.m); }
  function klem(y, m, d) { return iso(y, m, Math.min(d, hariDalamBulan(y, m))); }
  function selisihHari(a, b) {
    var pa = parseISO(a), pb = parseISO(b);
    return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86400000);
  }
  function tambahHari(s, n) {
    var p = parseISO(s); var d = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
    return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }

  // Periode tagihan = bulan TANGGAL STATEMENT yang menutup transaksi tsb.
  // Pengaturan kartu yang berlaku pada periode p (riwayat menjaga tagihan terbit tidak berubah)
  var memo = {};
  function daftarRiwayat(s) {
    if (!s) return [];
    if (!memo[s]) { try { memo[s] = JSON.parse(s); } catch (e) { memo[s] = []; } }
    return memo[s];
  }
  function cfg(k, p) {
    var r = daftarRiwayat(k.riwayat);
    for (var i = 0; i < r.length; i++) if (p <= r[i].sampai) return r[i];
    return k;
  }
  // k boleh objek kartu (memakai riwayat) atau angka tanggal statement.
  function periodeDari(tgl, k) {
    var t = parseISO(tgl);
    var st = typeof k === 'number' ? k : cfg(k, periodeStr(t.y, t.m)).tglStatement;
    if (t.d <= Math.min(st, hariDalamBulan(t.y, t.m))) return periodeStr(t.y, t.m);
    var n = geser(t.y, t.m, 1);
    return periodeStr(n.y, n.m);
  }
  function tanggalStatement(periode, k) { var p = parsePeriode(periode); return klem(p.y, p.m, cfg(k, periode).tglStatement); }
  function jatuhTempo(periode, k) {
    var p = parsePeriode(periode), c = cfg(k, periode);
    if (c.tglJatuhTempo > c.tglStatement) return klem(p.y, p.m, c.tglJatuhTempo);
    var n = geser(p.y, p.m, 1);
    return klem(n.y, n.m, c.tglJatuhTempo);
  }
  var KUNCI_RIWAYAT = ['tglStatement', 'tglJatuhTempo', 'biayaNotifikasi', 'biayaEStatement', 'biayaAdmin', 'biayaMaterai', 'ambangMaterai', 'aktif'];
  // Simpan pengaturan lama untuk semua periode yang sudah terbit.
  function catatRiwayat(lama, baru, hariIni) {
    if (KUNCI_RIWAYAT.every(function (f) { return lama[f] === baru[f]; })) return lama.riwayat || '';
    var p = periodeDari(hariIni, lama);
    if (tanggalStatement(p, lama) > hariIni) p = geserPeriode(p, -1);
    var list = daftarRiwayat(lama.riwayat).slice();
    if (!list.length || list[list.length - 1].sampai < p) {
      var e = { sampai: p };
      KUNCI_RIWAYAT.forEach(function (f) { e[f] = lama[f]; });
      list.push(e);
    }
    return JSON.stringify(list);
  }

  // Cicilan: bunga flat. perBulan = pokok/tenor + (pokok*%/100 | biaya tetap)
  function hitungCicilan(pokok, tenor, jenis, nilai) {
    pokok = +pokok || 0; tenor = Math.max(1, Math.round(+tenor || 1)); nilai = +nilai || 0;
    var biaya = jenis === 'tetap' ? nilai : pokok * nilai / 100;
    var perBulan = Math.round(pokok / tenor + biaya);
    return { perBulan: perBulan, total: perBulan * tenor, bunga: perBulan * tenor - pokok, pokokBln: pokok / tenor };
  }
  // Cicilan ke-1 ditagih pada periode yang SAMA dengan tanggal mulai.
  function jadwalCicilan(c, k) {
    var h = hitungCicilan(c.pokok, c.tenor, c.jenisBunga, c.nilaiBunga);
    var awal = periodeDari(c.tanggalMulai, k);
    var rows = [];
    for (var i = 0; i < c.tenor; i++) rows.push({ no: i + 1, periode: geserPeriode(awal, i), jumlah: h.perBulan });
    return rows;
  }

  // ── Hitung semua turunan: tagihan, statistik kartu, status cicilan ──
  function hitungSemua(data, hariIni) {
    var kartuMap = {}, per = {};
    (data.kartu || []).forEach(function (k) { kartuMap[k.id] = k; });

    function slot(kid, p) {
      var a = per[kid] || (per[kid] = {});
      return a[p] || (a[p] = { tx: 0, n: 0, cic: 0, cicItems: [], dibayar: 0, bayar: [] });
    }
    (data.transaksi || []).forEach(function (t) {
      var k = kartuMap[t.kartuId]; if (!k) return;
      var s = slot(k.id, periodeDari(t.tanggal, k)); s.tx += t.nominal; s.n++;
    });
    var jadwal = {};
    (data.cicilan || []).forEach(function (c) {
      var k = kartuMap[c.kartuId]; if (!k) return;
      var rows = jadwalCicilan(c, k); jadwal[c.id] = rows;
      rows.forEach(function (r) { var s = slot(k.id, r.periode); s.cic += r.jumlah; s.cicItems.push({ id: c.id, ket: c.ket, ke: r.no, tenor: c.tenor, jumlah: r.jumlah }); });
    });
    (data.pembayaran || []).forEach(function (p) {
      var k = kartuMap[p.kartuId]; if (!k) return;
      var s = slot(k.id, p.periode); s.dibayar += p.jumlah; s.bayar.push(p);
    });

    var tagihan = [], statKartu = {}, statusBill = {};
    (data.kartu || []).forEach(function (k) {
      var keys = Object.keys(per[k.id] || {}).sort();
      var pSaatIni = periodeDari(hariIni, k);
      var dibuatP = k.dibuat ? periodeDari(k.dibuat, k) : null;
      var st = { terpakai: 0, belumBayar: 0, berjalan: 0, cicilanSisa: 0, sisaLimit: k.limit, persen: 0, biayaTetap: (k.biayaNotifikasi || 0) + (k.biayaEStatement || 0) + (k.biayaAdmin || 0), pSaatIni: pSaatIni };
      statKartu[k.id] = st; statusBill[k.id] = {};
      var awal = keys.length ? keys[0] : dibuatP;
      if (dibuatP && dibuatP < awal) awal = dibuatP;
      if (!awal) return;
      // Tagihan hanya dibentuk sampai periode berjalan (atau periode terakhir yang punya transaksi/pembayaran),
      // bukan sampai periode cicilan di masa depan.
      var akhir = pSaatIni;
      keys.forEach(function (kk) { var sl = per[k.id][kk]; if ((sl.n > 0 || sl.dibayar > 0) && kk > akhir) akhir = kk; });
      var prevTotal = 0;
      for (var p = awal; p <= akhir; p = geserPeriode(p, 1)) {
        var s = (per[k.id] && per[k.id][p]) || { tx: 0, n: 0, cic: 0, cicItems: [], dibayar: 0, bayar: [] };
        var adaData = s.tx > 0 || s.cic > 0 || s.dibayar > 0;
        var c = cfg(k, p), kena = c.aktif || adaData;
        var fN = kena ? (c.biayaNotifikasi || 0) : 0, fE = kena ? (c.biayaEStatement || 0) : 0, fA = kena ? (c.biayaAdmin || 0) : 0;
        var materai = (kena && (c.ambangMaterai || 0) > 0 && prevTotal > c.ambangMaterai) ? (c.biayaMaterai || 0) : 0;
        var total = s.tx + s.cic + fN + fE + fA + materai;
        prevTotal = total;
        if (total === 0 && s.dibayar === 0) continue;
        var tglSt = tanggalStatement(p, k), jt = jatuhTempo(p, k);
        var terbit = tglSt <= hariIni;
        var sisa = Math.max(0, total - s.dibayar);
        var status = !terbit ? 'Berjalan' : (sisa === 0 ? 'Lunas' : (s.dibayar > 0 ? 'Sebagian' : 'Belum bayar'));
        var hMin = selisihHari(hariIni, jt);
        var b = {
          kartuId: k.id, periode: p, tglStatement: tglSt, jatuhTempo: jt, terbit: terbit,
          transaksiBiasa: s.tx, jumlahTransaksi: s.n, cicilan: s.cic, cicItems: s.cicItems,
          biayaNotifikasi: fN, biayaEStatement: fE, biayaAdmin: fA, materai: materai, ambangMaterai: c.ambangMaterai, total: total,
          dibayar: s.dibayar, sisa: sisa, status: status, hMin: hMin, bayar: s.bayar,
          terlambat: terbit && sisa > 0 && hMin < 0, segera: terbit && sisa > 0 && hMin >= 0 && hMin <= 7
        };
        tagihan.push(b); statusBill[k.id][p] = b;
        if (terbit) { st.belumBayar += sisa; } else { st.berjalan += s.tx; }
      }
    });

    // Cicilan
    var cicilan = {};
    (data.cicilan || []).forEach(function (c) {
      var k = kartuMap[c.kartuId]; if (!k) return;
      var h = hitungCicilan(c.pokok, c.tenor, c.jenisBunga, c.nilaiBunga);
      var rows = (jadwal[c.id] || []).map(function (r) {
        var tglSt = tanggalStatement(r.periode, k), terbit = tglSt <= hariIni, status;
        if (!terbit) status = 'Mendatang';
        else { var b = statusBill[k.id][r.periode]; status = (b && b.status === 'Lunas') ? 'Dibayar' : 'Tertagih'; }
        return { no: r.no, periode: r.periode, tglStatement: tglSt, jatuhTempo: jatuhTempo(r.periode, k), jumlah: r.jumlah, status: status, terbit: terbit };
      });
      var ke = rows.filter(function (r) { return r.terbit; }).length;
      var belumLunas = rows.filter(function (r) { return r.status !== 'Dibayar'; }).length;
      var lunas = belumLunas === 0;
      cicilan[c.id] = {
        id: c.id, kartuId: c.kartuId, perBulan: h.perBulan, total: h.total, bunga: h.bunga, rows: rows, ke: ke,
        sisaTenor: c.tenor - ke, sisaPokok: lunas ? 0 : Math.round(h.pokokBln * belumLunas), lunas: lunas,
        tglLunas: rows.length ? rows[rows.length - 1].jatuhTempo : '', tglMulaiTagih: rows.length ? rows[0].periode : ''
      };
      // Pokok cicilan yang BELUM terbit memakai limit (yang sudah terbit sudah masuk tagihan)
      rows.forEach(function (r) { if (!r.terbit) statKartu[k.id].cicilanSisa += h.pokokBln; });
    });
    Object.keys(statKartu).forEach(function (id) {
      var st = statKartu[id], k = kartuMap[id];
      st.cicilanSisa = Math.round(st.cicilanSisa);
      st.terpakai = st.belumBayar + st.berjalan + st.cicilanSisa;
      st.sisaLimit = k.limit - st.terpakai;
      st.persen = k.limit > 0 ? st.terpakai / k.limit * 100 : 0;
    });
    // Limit gabungan: kartu dalam satu grup berbagi limit dan sisa limit.
    var grup = []; try { grup = JSON.parse(data.limitGabungan || '[]'); } catch (e) {}
    grup.forEach(function (g) {
      var ids = g.kartu.filter(function (id) { return statKartu[id]; });
      var pakai = ids.reduce(function (n, id) { return n + statKartu[id].terpakai; }, 0);
      ids.forEach(function (id) {
        var st = statKartu[id];
        st.grup = g; st.terpakaiGrup = pakai; st.sisaLimit = g.limit - pakai; st.persen = g.limit > 0 ? pakai / g.limit * 100 : 0;
      });
    });
    return { kartu: statKartu, tagihan: tagihan, cicilan: cicilan };
  }

  // ── Format tampilan ──
  function fmtAngka(n) { return String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function fmtRp(n) { n = Math.round(+n || 0); return (n < 0 ? '-' : '') + 'Rp' + fmtAngka(n); }
  function fmtTgl(s) { if (!s) return ''; var p = parseISO(s); return p.d + ' ' + BULAN_P[p.m - 1] + ' ' + p.y; }
  function fmtTglAngka(s) { if (!s) return ''; var p = parseISO(s); return pad(p.d) + '/' + pad(p.m) + '/' + p.y; }
  function fmtTglPendek(s) { if (!s) return ''; var p = parseISO(s); return p.d + ' ' + BULAN_P[p.m - 1]; }
  function labelPeriode(p) { var x = parsePeriode(p); return BULAN[x.m - 1] + ' ' + x.y; }
  function labelPeriodePendek(p) { var x = parsePeriode(p); return BULAN_P[x.m - 1] + ' ' + x.y; }
  function sah(s) { // validasi tanggal ISO
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
    var p = parseISO(s); return p.m >= 1 && p.m <= 12 && p.d >= 1 && p.d <= hariDalamBulan(p.y, p.m);
  }

  return {
    BULAN: BULAN, BULAN_P: BULAN_P, pad: pad, hariDalamBulan: hariDalamBulan, parseISO: parseISO, iso: iso, geser: geser,
    periodeStr: periodeStr, parsePeriode: parsePeriode, geserPeriode: geserPeriode, selisihHari: selisihHari, tambahHari: tambahHari,
    periodeDari: periodeDari, catatRiwayat: catatRiwayat, tanggalStatement: tanggalStatement, jatuhTempo: jatuhTempo, hitungCicilan: hitungCicilan,
    jadwalCicilan: jadwalCicilan, hitungSemua: hitungSemua, fmtRp: fmtRp, fmtAngka: fmtAngka, fmtTgl: fmtTgl, fmtTglAngka: fmtTglAngka,
    fmtTglPendek: fmtTglPendek, labelPeriode: labelPeriode, labelPeriodePendek: labelPeriodePendek, sah: sah
  };
})();
