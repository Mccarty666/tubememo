# AGENTS.md — Panduan untuk AI Coding Agent (OpenCode)

## 1. Identitas Proyek
- **Nama Produk (Sementara):** TubeMemo (Transkrip YouTube, *Timestamp* & Catatan Samping)
- **Tipe:** Ekstensi Chrome (Manifest V3) — *Local-First Free Tool* dengan Jalur *Upgrade* SaaS
- **Stack Utama:** Vite + React 18/19 + TypeScript + Tailwind CSS v4 + `@crxjs/vite-plugin` (atau WXT)
- **Target Browser:** Browser berbasis Chromium (Chrome, Brave, Edge, Arc) yang mendukung Manifest V3 & `chrome.sidePanel` API.

## 2. Struktur Repositori & Kepemilikan File
Jaga agar *codebase* tetap modular dan minimal. Jangan tambahkan layanan *backend* yang tidak diperlukan pada v1.

```text
├── manifest.json                 # Konfigurasi MV3, izin (permissions) minimal
├── package.json
├── vite.config.ts
├── src/
│   ├── background/
│   │   └── index.ts              # Service worker: toggle sidePanel, routing pesan
│   ├── content/
│   │   ├── index.ts              # Bridge DOM YouTube, seek/baca <video>, yt-navigate-finish
│   │   └── injected.ts           # Script main-world (jika perlu) untuk membaca ytInitialPlayerResponse secara aman
│   ├── lib/
│   │   ├── transcript.ts         # Parser track caption, dekoder XML/JSON3, fallback DOM
│   │   ├── storage.ts            # CRUD chrome.storage.local dengan tipe + batas kuota
│   │   ├── exporter.ts           # Generator ekspor Markdown (.md), TXT, dan backup JSON
│   │   ├── time.ts               # Pemformatan timestamp (detik <-> JJ:MM:DD)
│   │   └── types.ts              # Interface TypeScript bersama
│   └── sidepanel/
│       ├── index.html
│       ├── main.tsx
│       ├── App.tsx               # Layout utama, routing tab, state sinkronisasi video
│       └── components/
│           ├── Header.tsx        # Metadata video aktif + tombol cepat ekspor/backup
│           ├── TranscriptTab.tsx # Transkrip bisa dicari, auto-scroll, "Catat baris ini"
│           ├── NotesTab.tsx      # Editor catatan ber-timestamp, tag, petunjuk shortcut
│           └── ExportTab.tsx     # Unduh Markdown/TXT + modal backup email/waitlist
```

## 3. Konvensi Kode & Aturan Ketat
- **Kepatuhan Manifest V3:**
  - Jangan pernah menggunakan eksekusi kode jarak jauh (`eval`, `new Function`, script CDN eksternal).
  - Minta **hanya** izin minimal: `["sidePanel", "storage"]` dan `host_permissions: ["*://*.youtube.com/*"]`. **Jangan** tambahkan `tabs` atau `<all_urls>` kecuali benar-benar wajib dan disetujui.
- **Penanganan SPA YouTube:**
  - YouTube **tidak** melakukan *reload* halaman penuh saat berpindah antar video. Selalu dengarkan event kustom `yt-navigate-finish` **dan** verifikasi perubahan parameter kueri `v`.
  - Selalu bersihkan *listener* sebelumnya dan batalkan request `fetch` yang usang (`AbortController`) saat `videoId` berubah.
- **Isolasi & Keamanan:**
  - Jangan pernah menyuntikkan Tailwind CSS langsung ke DOM dokumen utama YouTube. Simpan seluruh UI React di dalam **Chrome Side Panel**.
  - Perlakukan ekstraksi transkrip sebagai sesuatu yang bisa gagal: isolasi semua selector spesifik YouTube dan parsing JSON di dalam `src/lib/transcript.ts` agar perubahan internal YouTube cukup diperbaiki di satu file saja.
  - Jangan pernah *crash* jika video tidak memiliki *caption*. Tampilkan *empty state* yang ramah sambil menjaga fitur **Catatan Ber-timestamp** tetap 100% berfungsi.
- **TypeScript & State:**
  - Gunakan TypeScript ketat (`strict: true`). Dilarang menggunakan tipe `any` untuk struktur data inti (`Note`, `VideoRecord`, `TranscriptSegment`, `ExtensionMessage`).
  - Simpan semua catatan pengguna secara langsung ke `chrome.storage.local` (*debounce* 300ms untuk input teks).
- **Performa:**
  - Daftar transkrip untuk podcast berdurasi 2 jam dapat melebihi 2.000 segmen. Gunakan memoization (`useMemo`), filter pencarian yang di-*debounce*, dan rendering yang ringan.
- **Kontrak Messaging:**
  - Semua komunikasi antara `sidepanel`, `background`, dan `content` wajib menggunakan *discriminated unions* bertipe yang didefinisikan di `src/lib/types.ts`.

## 4. Perintah Umum
- Instal dependensi: `npm install`
- Build pengembangan (*watch*): `npm run dev`
- Build produksi: `npm run build`
- Pengecekan tipe: `npx tsc --noEmit`
- Muat ekstensi di Chrome: Buka `chrome://extensions` → Aktifkan **Developer mode** → **Load unpacked** → pilih `dist/`.

## 5. Daftar Periksa Verifikasi untuk Agen
Sebelum menandai tugas selesai:
1. Jalankan `npx tsc --noEmit` tanpa error.
2. Jalankan `npm run build` dan pastikan `dist/manifest.json` adalah MV3 yang valid.
3. Verifikasi perpindahan antara dua video YouTube yang berbeda memperbarui transkrip dan daftar catatan tanpa *reload* tab.
4. Verifikasi mengklik baris transkrip atau *timestamp* catatan melompatkan elemen `<video>` secara akurat.
5. Verifikasi catatan tetap tersimpan setelah Side Panel ditutup dan dibuka kembali atau tab YouTube di-*refresh*.