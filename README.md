# Lembara — Local-First PWA E-Book Reader

**Lembara** adalah aplikasi pembaca buku digital **Local-First PWA** berbasis Next.js tanpa login, tanpa database server, dan tanpa worker Python — siap di-deploy **100% gratis di Vercel** dan bisa di-install sebagai aplikasi di laptop maupun HP.

## Fitur Utama
- **Tanpa login & 100% offline:** Unggah buku **PDF** atau **EPUB** (tanpa DRM), langsung diproses di browser dan tersimpan di **IndexedDB** perangkat.
- **Katalog Online Gratis (100% PDF Lengkap, gaya baris kategori Netflix):**
  - **BUDI Badan Bahasa (Kemendikdasmen RI):** cerita digital, fiksi, sastra & komik cerita rakyat Nusantara bergambar penuh.
  - **SIBI Kemendikdasmen:** buku bacaan dan buku teks resmi pemerintah RI.
  - **Internet Archive PDF (≥ 50 halaman):** arsip buku PDF terbuka lengkap.
  - **Novel Indonesia PDF (Wikimedia Commons dan Wikisumber):** pindaian novel dan roman klasik berbahasa Indonesia/Melayu lama dalam domain publik atau berlisensi terbuka.
  - **OpenStax PDF:** buku pelajaran terbuka berlisensi Creative Commons dari API publik OpenStax, tersedia untuk dibaca langsung dan disimpan ke rak.
- **Ruang Baca 3D Cozy Sanctuary:** Animasi balik halaman 3D, 4 suasana meja (*Meja Kayu*, *Perpustakaan*, *Jendela Hujan*, *Minimalis*), suara ambien offline (*Hujan*, *Perapian*, *Angin*) via Web Audio API, target baca harian, tema **Kertas / Sepia / Malam**, 3 jenis huruf, penanda & catatan kutipan, serta penyimpanan progres otomatis.
- **Bisa di-install sebagai aplikasi (PWA):** Ikon aplikasi lengkap (`192×192`, `512×512`, `maskable`, `apple-touch-icon`), tombol **Pasang aplikasi**, dan Service Worker offline.
- **Asisten Baca Aksa (Opsional · Gemini API):** Membantu meringkas dan berdiskusi tanpa spoiler (hanya membaca sampai halaman/bab aktif). Cukup isi `GEMINI_API_KEY` di Environment Variables Vercel.

## Menjalankan Secara Lokal

```bash
npm install
npm run dev
```

Buka `http://localhost:3000`, klik **Jelajahi** untuk membaca katalog PDF gratis atau **Tambah buku** untuk membuka file PDF/EPUB milikmu sendiri.

Untuk build produksi lokal:

```bash
npm run build
npm run start
```

## Deploy ke Vercel (Gratis)

1. Buka [vercel.com](https://vercel.com) → **Add New Project** → pilih repository **LEMBARA** → klik **Deploy**.
2. Tidak perlu database atau konfigurasi tambahan — langsung aktif dengan HTTPS otomatis sehingga PWA bisa langsung di-install di laptop maupun HP.
3. *(Opsional untuk mengaktifkan Tanya Aksa)* Di **Settings → Environment Variables** Vercel, tambahkan:
   - `GEMINI_API_KEY` = API key dari [Google AI Studio](https://aistudio.google.com)
   - `GEMINI_MODEL` = `gemini-3.1-flash-lite` *(opsional)*
   - `AKSA_ACCESS_CODE` = *(opsional, kode akses publik untuk membatasi pemakaian API)*
