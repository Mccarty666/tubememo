# TubeMemo

**Transkrip YouTube, timestamp, dan catatan samping — 100% lokal di browser, tanpa server.**

TubeMemo adalah ekstensi Chrome Manifest V3 yang menampilkan transkrip video YouTube di Side Panel, memungkinkan lompat ke detik tertentu dengan satu klik, menulis catatan ber-timestamp otomatis, lalu mengekspornya ke Markdown/TXT/JSON. Semua data tersimpan di `chrome.storage.local` perangkat Anda.

> **Status:** Fase 1 (MVP, local-first). Backend, sinkronisasi cloud, pembayaran, dan fitur AI belum termasuk.

---

## Daftar Isi

- [Fitur](#fitur)
- [Tangkapan Layar](#tangkapan-layar)
- [Teknologi](#teknologi)
- [Arsitektur](#arsitektur)
- [Struktur Proyek](#struktur-proyek)
- [Instalasi & Pengembangan](#instalasi--pengembangan)
- [Cara Pakai](#cara-pakai)
- [Izin Ekstensi & Privasi](#izin-ekstensi--privasi)
- [Pengujian](#pengujian)
- [Keterbatasan yang Diketahui](#keterbatasan-yang-diketahui)
- [Roadmap](#roadmap)
- [Dokumentasi](#dokumentasi)
- [Kontribusi](#kontribusi)
- [Lisensi](#lisensi)

---

## Fitur

| Fitur | Keterangan |
| --- | --- |
| **Side Panel YouTube** | Terbuka saat ikon ekstensi diklik; sinkron dengan tab YouTube aktif. |
| **Deteksi SPA** | Berpindah video lewat rekomendasi/klik tanpa reload langsung memperbarui judul, channel, transkrip, dan catatan (`yt-navigate-finish` + cek parameter `v`). |
| **Transkrip ber-timestamp** | Pipeline 2 lapis: `captionTracks` dari Player Response (innerTube client `IOS` → `ANDROID` → WEB) lalu fallback DOM (`ytd-transcript-segment-renderer`). |
| **Pemilih bahasa** | Tersedia bila video punya lebih dari satu track caption; caption manual diprioritaskan di atas auto-generated. |
| **Pencarian instan** | Filter + highlight kata kunci di transkrip (debounce 120 ms, aman untuk 2.000+ segmen). |
| **Seek satu klik** | Klik segmen transkrip atau timestamp catatan → `<video>` melompat ke detik tersebut. |
| **Catatan auto-timestamp** | Tambah catatan dari waktu putar aktif, atau kutip baris transkrip lewat tombol **+ Catat**. |
| **Pintasan `Alt + N`** | Menangkap timestamp aktif, pindah ke tab Catatan, dan memfokuskan input. |
| **Persisten lokal** | Catatan + metadata video disimpan di `chrome.storage.local` (debounce 300 ms); tetap ada setelah tab di-refresh atau browser ditutup. |
| **Terjemahan real-time** | Terjemahan on-device via **Translator API** bawaan Chrome (138+). Lazy per baris terlihat, cache sesi, tanpa jaringan. |
| **Ekspor lokal** | Unduh catatan aktif sebagai **Markdown** (link `?t=detik`), **TXT**, atau **backup JSON**. |
| **Tanpa caption tetap jalan** | Empty state ramah saat video tanpa caption; catatan manual tetap bisa dibuat. |

### Terjemahan on-device

- Klik **Terjemahkan** di tab Transkrip → pilih bahasa target → baris yang terlihat di viewport diterjemahkan bertahap (concurrency 2).
- Model bahasa diunduh sekali oleh Chrome saat tombol diklik (butuh user gesture), lalu dipakai offline.
- Bahasa sumber caption `und` dideteksi via `LanguageDetector`.
- Tidak ada permintaan jaringan tambahan dan tidak ada izin ekstensi baru.

---

## Tangkapan Layar

> Belum ada berkas gambar di repositori. Tambahkan tangkapan layar Side Panel di `docs/` bila tersedia.

---

## Teknologi

- [Vite](https://vite.dev/) 8 + [`@crxjs/vite-plugin`](https://crxjs.dev/) 3
- [React](https://react.dev/) 19 + TypeScript 7 (`strict`, `noUncheckedIndexedAccess`, `noUnusedLocals`)
- [Tailwind CSS](https://tailwindcss.com/) v4 via `@tailwindcss/vite`
- Chrome Manifest V3 (`sidePanel`, `storage`, `chrome.runtime` messaging)
- Chrome built-in **Translator API** & **LanguageDetector API**
- [tsx](https://github.com/privatenumber/tsx) untuk skrip uji parser & E2E

---

## Arsitektur

Tiga konteks MV3 yang saling terpisah:

```text
┌─────────────────────────────────────────────┐
│ Side Panel (React + Tailwind)               │
│  Header · TranscriptTab · NotesTab ·        │
│  ExportTab · useSession · useTranslation    │
└──────────────────┬──────────────────────────┘
                   │ chrome.runtime.sendMessage
┌──────────────────▼──────────────────────────┐
│ Background Service Worker                   │
│  setPanelBehavior(openPanelOnActionClick)   │
│  routing pesan bertipe ke tab YouTube       │
└──────────────────┬──────────────────────────┘
                   │ chrome.tabs.sendMessage
┌──────────────────▼──────────────────────────┐
│ Content Script (*://*.youtube.com/*)        │
│  deteksi SPA (yt-navigate-finish + ?v=)     │
│  baca/seek <video> · metadata · caption     │
└─────────────────────────────────────────────┘
```

- **Kontrak messaging** berupa *discriminated unions* di `src/lib/types.ts` (`ExtensionMessage`, `MessageResponse`, `TranscriptResult`).
- **Ekstraksi transkrip** terisolasi di `src/lib/transcript.ts` (parsing JSON3/HTML, merge cue, pemilihan track, fallback InnerTube).
- **Side Panel adalah single writer** untuk catatan; content script hanya menyediakan konteks video & seek.
- **Penyimpanan** mengikuti skema `StorageRoot` (`schemaVersion: 1`, `videos`, `preferences`) di key `tubememo.root`.
- **Transkrip mentah tidak pernah dipersistensikan**; hanya catatan + metadata video.

---

## Struktur Proyek

```text
.
├── manifest.json               # Manifest MV3 sumber (diproses crxjs saat build)
├── vite.config.ts
├── tsconfig.json
├── package.json
├── prd.md                      # Product Requirements Document
├── architecture.md             # Arsitektur teknis
├── design.md                   # Sistem desain UI
├── agents.md                   # Panduan kontribusi AI agent
├── scripts/
│   ├── check-transcript.mts    # Unit check parser transkrip (26 assertion)
│   ├── e2e.mts                 # E2E CDP alur inti (14 cek)
│   ├── e2e-translate.mts       # E2E CDP terjemahan on-device
│   └── load-ext.mts            # Muat ulang dist/ via CDP Extensions domain
└── src/
    ├── background/index.ts     # Service worker: routing pesan, setPanelBehavior
    ├── content/
    │   ├── index.ts            # Bridge DOM YouTube, SPA, seek/baca <video>
    │   └── injected.ts         # Baca ytInitialPlayerResponse dari DOM (tanpa scripting)
    ├── lib/
    │   ├── types.ts            # Tipe inti & kontrak pesan
    │   ├── transcript.ts       # Pipeline 2 lapis + parser
    │   ├── translate.ts        # Wrapper Translator/LanguageDetector API
    │   ├── storage.ts          # CRUD chrome.storage.local bertipe
    │   ├── exporter.ts         # Generator Markdown/TXT/JSON
    │   └── time.ts             # Format & parse timestamp, URL ?t=
    ├── types/dom-translator.d.ts
    └── sidepanel/
        ├── index.html
        ├── main.tsx
        ├── App.tsx
        ├── useSession.ts       # State sesi + debounce tulis catatan
        ├── useTranslation.ts   # Antrean lazy, cache, progress
        ├── styles.css          # Token tema DESIGN.md
        └── components/
            ├── Header.tsx
            ├── TranscriptTab.tsx
            ├── NotesTab.tsx
            ├── ExportTab.tsx
            └── Toast.tsx
```

---

## Instalasi & Pengembangan

### Prasyarat

- Node.js 20+ dan npm
- Chrome 138+ (untuk fitur terjemahan on-device; fitur lain berjalan sejak Chrome 114)

### Build

```powershell
npm install
npm run build        # output ke dist/
```

### Muat di Chrome

1. Buka `chrome://extensions`.
2. Aktifkan **Developer mode**.
3. Klik **Load unpacked** → pilih folder `dist/`.

### Mode pengembangan

```powershell
npm run dev          # Vite dev server + crxjs watch (port 5173)
```

### Skrip lain

```powershell
npm run typecheck            # tsc --noEmit
npm run test:transcript      # unit check parser transkrip
```

---

## Cara Pakai

1. Buka video YouTube (idealnya yang memiliki caption).
2. Klik ikon **TubeMemo** di toolbar → Side Panel terbuka di samping video.
3. **Transkrip**
   - Klik baris untuk seek ke detik tersebut.
   - Ketik di kolom cari untuk memfilter & menyorot kata kunci.
   - Toggle **Auto** untuk mengikuti baris yang sedang diputar.
   - Klik **+ Catat** pada baris untuk menyematkan kutipan ke catatan.
   - Pilih bahasa track (jika tersedia) lewat dropdown di bawah pencarian.
   - Klik **Terjemahkan** → pilih bahasa target → tunggu model terunduh; baris diterjemahkan saat digulir.
4. **Catatan**
   - Tulis catatan → `Enter` untuk simpan (atau `Alt + N` untuk catat cepat dengan timestamp aktif).
   - Klik timestamp pada catatan untuk seek; hapus/ubah tersimpan otomatis.
5. **Ekspor**
   - Unduh **Markdown** (dengan link timestamp `?t=detik`), **TXT**, atau **backup JSON**.
6. Berpindah video (SPA) → Side Panel otomatis memperbarui judul, channel, transkrip, dan daftar catatan.

---

## Izin Ekstensi & Privasi

```json
{
  "permissions": ["sidePanel", "storage"],
  "host_permissions": ["*://*.youtube.com/*"]
}
```

- **Tidak ada** `tabs`, **tidak ada** `<all_urls>`, **tidak ada** `scripting`.
- **Tidak ada** backend, telemetry, analytics, iklan, atau CDN eksternal.
- **Tidak ada** `eval` / `new Function` / remote script (patuh MV3).
- Semua catatan tinggal di `chrome.storage.local`; menghapus ekstensi menghapus data.
- Terjemahan berjalan sepenuhnya on-device melalui API bawaan Chrome.

---

## Pengujian

Unit check parser:

```powershell
npm run test:transcript
```

Uji live pipeline (opsional, butuh akses internet ke YouTube):

```powershell
npx tsx -e "import { loadTranscript, fetchPlayerResponseViaInnertube } from './src/lib/transcript'; const videoId = 'dQw4w9WgXcQ'; const pr = await fetchPlayerResponseViaInnertube(videoId); const r = await loadTranscript({ videoId, preferredLang: 'en' }, pr); console.log(r.status, r.segments.length);"
```

E2E via Chrome DevTools Protocol (Chrome dengan `--remote-debugging-port=9333` dan profil terpisah, ekstensi `dist/` sudah dimuat):

```powershell
npx tsx scripts/e2e.mts            # 14 cek alur inti
npx tsx scripts/e2e-translate.mts  # terjemahan on-device
```

Hasil verifikasi terakhir:

- `npx tsc --noEmit` → 0 error
- `npm run build` → sukses
- `scripts/check-transcript.mts` → 26/26 assertion lulus
- `scripts/e2e.mts` → 14/14 cek lulus (header, transkrip 24 baris, seek, persistensi catatan, SPA A→B→A, ekspor)
- `scripts/e2e-translate.mts` → 24/24 baris ke Indonesia, ganti target ke Jepang, stop membersihkan tampilan

---

## Keterbatasan yang Diketahui

- **Tergantung struktur internal YouTube.** Perubahan `captionTracks` dapat memutus pipeline; seluruh perbaikan terpusat di `src/lib/transcript.ts`.
- **Caption WEB sering mengembalikan HTTP 200 body kosong**; karena itu tersedia fallback InnerTube `IOS`/`ANDROID`.
- **`tlang` YouTube tidak andal (429)** → terjemahan memakai Translator API on-device.
- **Terjemahan butuh Chrome 138+**, dan unduhan model bahasa pertama kali membutuhkan koneksi + klik pengguna.
- **Belum ada `tabs` permission** → routing tab dilakukan service worker lewat `host_permissions` YouTube.
- **F-09 backup email / waitlist Cloud Sync** ditunda karena membutuhkan backend.
- **Belum ada pengujian otomatis di CI**; skrip E2E bergantung pada Chrome lokal.

---

## Roadmap

**Fase 1 (sekarang):** Side Panel, transkrip 2 lapis, seek, catatan timestamp, ekspor lokal, terjemahan on-device.

**Fase 2 (rencana):** sinkronisasi cloud + auth, pencarian lintas video, integrasi Notion/Obsidian/Google Docs, ringkasan & flashcard AI, konektor MCP.

---

## Dokumentasiii

- [`prd.md`](prd.md) — visi produk, ICP, cakupan fitur, metrik
- [`architecture.md`](architecture.md) — arsitektur teknis, skema data, kontrak pesan
- [`design.md`](design.md) — token tema, layout, status komponen
- [`agents.md`](agents.md) — aturan & konvensi kontribusi

---

## Kontribusi

1. Fork / buat branch dari `main`.
2. Jalankan `npm install`, lalu `npm run typecheck` dan `npm run build`.
3. Pastikan `npm run test:transcript` lulus sebelum membuka Pull Request.
4. Jaga izin tetap minimal dan jangan menambah dependensi backend pada Fase 1.

---

## Lisensi

[MIT](LICENSE) © 2026 Riandra Fajar Putra Pratama
