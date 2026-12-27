# KartuKu: migrasi ke GAS (API) + GitHub Pages

## A. Backend (proyek Apps Script yang sama, data tetap ada)
1. Cadangkan spreadsheet: **File → Buat salinan**.
2. Ganti isi `Kode.gs` dan `appsscript.json` dengan berkas baru.
3. Jalankan `setupAppEnvironment` sekali dan setujui izin (aman untuk data lama).
4. Jalankan `buatKodeAkses`, catat kodenya dari Execution log (hanya tampil sekali).
5. **Deploy → Manage deployments → ✏️**: Version **New version**, Execute as **Me**, Who has access **Anyone**, lalu **Deploy**. Salin URL `/exec`.
6. Setelah frontend baru berjalan, hapus berkas `Index`, `Stylesheet`, dan `JavaScript` di editor.

## B. Frontend
1. Ekstrak `KartuKu-frontend.zip`. Folder `KartuKu-frontend` berisi `index.html` di tingkat teratas.
2. Buka `js/config.js`, tempel URL `/exec` di `GAS_URL`, simpan.
3. Di github.com: **+ → New repository**, nama `kartuku`, **Public**, tanpa README.
4. Buka terminal **di dalam folder `KartuKu-frontend`**, pastikan `ls` menampilkan `index.html`.
5. Jalankan (ganti USERNAME):

```bash
git init
git add .
git commit -m "Upload pertama"
git branch -M main
git remote add origin https://github.com/USERNAME/kartuku.git
git push -u origin main
```
Jika diminta password, pakai **Personal Access Token** (scope `repo`), bukan password akun.

6. Di repo: **Settings → Pages → Deploy from a branch → main / (root) → Save**. Tunggu 1-2 menit, buka `https://USERNAME.github.io/kartuku/`.

## C. Memperbarui
`git add .` → `git commit -m "update"` → `git push`. Perubahan `Kode.gs` butuh **New version** di Apps Script.

## Catatan keamanan
- Repository dan URL API bersifat publik; data dilindungi kode akses. Jangan menaruh kode atau token di repo.
- Orang yang tahu URL API bisa memicu kunci login 15 menit dengan menebak asal. Sesi yang sudah masuk tidak terdampak.
