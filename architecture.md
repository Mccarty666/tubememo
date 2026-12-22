# ARCHITECTURE.md — Arsitektur Teknis TubeMemo

## 1. Gambaran Umum Tingkat Tinggi
TubeMemo menggunakan **arsitektur Manifest V3 3-konteks** dengan pemisahan ketat antara UI ekstensi, akses halaman YouTube, dan *routing* siklus hidup. Semua operasi v1 berjalan 100% di sisi klien.

```text
┌───────────────────────────────────────────────────────────────────┐
│ Chrome Side Panel (React + Tailwind v4)                           │
│ - TranscriptTab (pencarian, auto-scroll, seek, kutip-ke-catatan)  │
│ - NotesTab (CRUD, auto-timestamp, tag)                            │
│ - ExportTab (Markdown/TXT/JSON, CTA backup email)                 │
└───────────────────────────┬───────────────────────────────────────┘
                            │ messaging chrome.runtime / chrome.tabs
                            ▼
┌───────────────────────────────────────────────────────────────────┐
│ Background Service Worker (src/background/index.ts)               │
│ - Mengatur sidePanel.setPanelBehavior({ openPanelOnActionClick }) │
│ - Meneruskan pesan bertipe antara tab YouTube aktif & Side Panel  │
└───────────────────────────┬───────────────────────────────────────┘
                            │ chrome.tabs.sendMessage
                            ▼
┌───────────────────────────────────────────────────────────────────┐
│ Content Script (src/content/index.ts pada *://*.youtube.com/*)    │
│ - Mendeteksi navigasi SPA lewat 'yt-navigate-finish' + cek URL    │
│ - Mengontrol elemen <video> (baca currentTime / atur currentTime) │
│ - Mengekstrak captionTracks dari data halaman + fallback DOM      │
└───────────────────────────────────────────────────────────────────┘
```

## 2. Strategi Ekstraksi Transkrip (*Pipeline* 2-Lapis yang Tangguh)
Karena YouTube sering memperbarui respons internal pemutar videonya, seluruh logika ekstraksi berada di dalam `src/lib/transcript.ts` dengan strategi cadangan:

1. **Lapis 1: `captionTracks` melalui Player Response**
   - Ekstrak `ytInitialPlayerResponse.captions.playerCaptionsTracklistRenderer.captionTracks` untuk `videoId` aktif.
   - Pilih *track* prioritas (sesuai bahasa pengguna, utamakan *caption* manual dibandingkan ASR otomatis jika keduanya tersedia).
   - Ambil URL *track* dengan `&fmt=json3` dan ubah `events[]` (`tStartMs`, `dDurationMs`, `segs[].utf8`) menjadi array `TranscriptSegment[]` yang bersih.
   - Gabungkan potongan baris yang terlalu pendek menjadi kalimat yang nyaman dibaca sambil mempertahankan *timestamp* awal yang akurat.
2. **Lapis 2: Fallback DOM (Panel Transkrip Bawaan)**
   - Jika Lapis 1 kosong atau gagal akibat perubahan di sisi YouTube, gunakan fallback dengan membaca elemen `ytd-transcript-segment-renderer` bawaan YouTube jika tersedia.
3. **Degradasi yang Aman:**
   - Jika tidak ada *caption*, kembalikan `{ status: 'no_captions', segments: [] }`. Side Panel tidak pernah melempar error dan tetap mengizinkan catatan ber-*timestamp* manual.

## 3. Navigasi SPA & Siklus Hidup Sinkronisasi
YouTube menggunakan *client-side routing* internal. Untuk mencegah data usang saat berpindah video:
- *Content script* mendengarkan `document.addEventListener('yt-navigate-finish', handleNavigate)` dan memeriksa `new URL(location.href).searchParams.get('v')`.
- Saat `videoId` berubah:
  1. Batalkan request transkrip yang sedang berjalan menggunakan `AbortController`.
  2. Kirim `{ type: 'VIDEO_CHANGED', payload: { videoId, title, channel } }` ke Side Panel.
  3. Side Panel membersihkan kueri pencarian lama, memuat catatan tersimpan untuk `videoId` baru dari `chrome.storage.local`, dan meminta transkrip baru.

## 4. Skema Data (`src/lib/types.ts`)
Dirancang agar catatan lokal dapat langsung dimigrasikan ke PostgreSQL/Supabase di kemudian hari tanpa mengubah bentuk data.

```typescript
export interface TranscriptSegment {
  id: string;
  startSec: number;
  durationSec: number;
  label: string;       // terformat, misal "03:28"
  text: string;
}

export interface Note {
  id: string;
  timestampSec: number;
  label: string;       // misal "03:28"
  quote?: string;      // kutipan opsional dari transkrip
  text: string;        // catatan pribadi pengguna
  tag?: string;        // tag tunggal opsional, misal "penting", "ide"
  createdAt: string;   // ISO-8601
  updatedAt: string;   // ISO-8601
}

export interface VideoRecord {
  videoId: string;
  title: string;
  channel: string;
  url: string;
  updatedAt: string;
  notes: Note[];
}

export interface StorageRoot {
  schemaVersion: 1;
  videos: Record<string, VideoRecord>;
  preferences: {
    autoFollowPlayback: boolean;
    preferredLang: string;
  };
}
```

## 5. Kontrak Messaging Bertipe
```typescript
export type ExtensionMessage =
  | { type: 'GET_VIDEO_CONTEXT' }
  | { type: 'GET_TRANSCRIPT'; lang?: string }
  | { type: 'SEEK_VIDEO'; seconds: number }
  | { type: 'GET_CURRENT_TIME' }
  | { type: 'VIDEO_CHANGED'; payload: { videoId: string; title: string; channel: string } }
  | { type: 'TIME_UPDATE'; payload: { seconds: number } };
```

## 6. Strategi Penyimpanan & Skalabilitas
- **v1 (`chrome.storage.local`):** API asinkron yang cepat, kuota default 10MB (sangat cukup untuk ribuan catatan teks). Hanya simpan **catatan pengguna dan metadata video**, jangan simpan transkrip mentah penuh secara permanen kecuali disematkan secara eksplisit.
- **v2 (Cloud Sync & MCP):** Tambahkan API Supabase atau Laravel 12 opsional dengan indeks komposit `user_id` + `video_id`, *Row-Level Security* (RLS), dan server MCP ringan yang mengekspos tool `search_video_notes` serta `get_video_notes`.