# PRD.md — TubeMemo (Transkrip YouTube, *Timestamp* & Catatan Samping)

## 1. Visi & Strategi Produk
TubeMemo adalah ekstensi Chrome ringan berbasis *local-first* yang dirancang untuk mahasiswa, peneliti, developer, dan pembelajar mandiri yang sering menonton video YouTube berdurasi panjang (tutorial, kuliah, podcast).

### Model Pertumbuhan (*Free Tool → Owned Audience → SaaS*)
1. **Akuisisi *Free Tool* (*Parasite SEO*):** Tampil secara organik di Chrome Web Store untuk pencarian berniat tinggi (*transkrip YouTube, catatan timestamp, catatan belajar YouTube*) dengan pengalaman gratis yang benar-benar bermanfaat dan biaya server mendekati nol.
2. **Menangkap Audiens Milik Sendiri (*Owned Audience*):** Mengubah *install* ekstensi anonim menjadi kontak milik sendiri melalui utilitas bernilai tinggi (*Kirim backup catatan ke email*, *Akses awal Cloud Sync*).
3. **Monetisasi SaaS Pro:** Mengarahkan pengguna aktif ke langganan berulang yang menawarkan sinkronisasi *cloud* lintas perangkat, pencarian global di seluruh video, ekspor ke Notion/Google Docs, ringkasan/*flashcard* AI, dan **konektor MCP (Model Context Protocol)** agar pengguna bisa menanyakan basis pengetahuan video mereka langsung di dalam Claude atau ChatGPT.

## 2. Target Audiens (ICP)
- **Utama:** Mahasiswa, programmer otodidak, dan peserta kursus online yang menonton video berdurasi 15–120+ menit.
- **Sekunder:** Kreator konten, *marketer*, dan peneliti yang mengambil kutipan serta *timestamp* dari podcast/wawancara.

## 3. Masalah Utama yang Diselesaikan
- Panel transkrip bawaan YouTube sempit, tidak memiliki filter kata kunci yang bersih, dan menghilang saat menggulir ke kolom komentar.
- Mencatat di aplikasi terpisah (Notion/Word) memutus fokus karena pengguna harus mengetik *timestamp* (`14:32`) dan menyalin link secara manual.
- Catatan di aplikasi lain tidak tertaut kembali ke detik persis di dalam video.

## 4. Cakupan Fitur

### Fase 1: MVP (v1.0 — *Local-First* Gratis)
| ID | Fitur | Prioritas | Kriteria Penerimaan |
| :--- | :--- | :--- | :--- |
| F-01 | **Integrasi Chrome Side Panel** | P0 | Terbuka dengan andal saat ikon ekstensi diklik; tetap sinkron dengan tab YouTube aktif. |
| F-02 | **Deteksi Video SPA** | P0 | Mendeteksi perubahan `videoId`, `title`, dan `channel` secara otomatis pada `yt-navigate-finish` tanpa *reload* halaman. |
| F-03 | **Penampil & Pencarian Transkrip** | P0 | Menampilkan segmen ber-*timestamp* rapi dengan pemilih bahasa (jika tersedia lebih dari satu) serta filter/sorotan kata kunci instan. |
| F-04 | ***Seek* Sekali Klik** | P0 | Mengklik segmen transkrip atau *timestamp* catatan mana pun melompatkan pemutar `<video>` YouTube ke detik tersebut. |
| F-05 | **Catatan *Auto-Timestamp*** | P0 | Pengguna dapat menambahkan catatan yang otomatis menangkap `video.currentTime` aktif, atau klik *"Catat baris ini"* dari transkrip untuk menyematkan kutipan. |
| F-06 | **Pintasan Keyboard** | P1 | Menekan `Alt + N` (atau klik Catat Cepat) menangkap *timestamp* aktif dan memfokuskan input catatan. |
| F-07 | **Penyimpanan Lokal Persisten** | P0 | Semua catatan tersimpan secara lokal di `chrome.storage.local` meski tab di-*refresh* atau browser ditutup. |
| F-08 | **Kondisi Kosong / Tanpa *Caption*** | P0 | Jika video tidak memiliki *caption*, tampilkan pesan ramah sambil menjaga fitur catatan ber-*timestamp* manual tetap 100% bisa dipakai. |
| F-09 | **Ekspor & Jembatan Email** | P1 | Ekspor catatan video aktif sebagai **Markdown (`.md`)** rapi (dengan link `?t=detik` yang bisa diklik), **TXT**, atau **backup JSON**. Sertakan opsi *"Backup ke email / Daftar Cloud Sync"* yang jelas dan tidak mengganggu. |

### Fase 2: SaaS Pro & Ekosistem (Masa Depan)
- **Sinkronisasi *Cloud* & Autentikasi:** Backend Laravel/Supabase untuk menyinkronkan catatan lintas perangkat.
- **Pencarian Pustaka Global:** Cari di **seluruh** video yang pernah dicatat dalam satu dashboard.
- **Integrasi Langsung:** Kirim sekali klik ke Notion, Obsidian, atau Google Docs.
- **Kredit AI:** Ringkasan terstruktur, poin utama, dan *flashcard* per video dengan sekali klik.
- **Konektor Server MCP:** Mengekspos catatan video tersimpan pengguna melalui MCP agar Claude/ChatGPT bisa mengutip *timestamp* YouTube yang tepat dalam percakapan.

## 5. Kebutuhan Non-Fungsional
- **Biaya Server Nol di v1:** Semua parsing transkrip, pencarian, penyimpanan, dan ekspor Markdown berjalan 100% di sisi klien (*client-side*).
- **Akses Cepat:** Side Panel terbuka dalam `< 200ms` dan memfilter 2.000+ segmen transkrip dalam `< 50ms`.
- **Izin Minimal:** Hanya meminta `sidePanel`, `storage`, dan akses host `*://*.youtube.com/*` agar proses *review* Chrome Web Store lancar dan tingkat kepercayaan pengguna tinggi.
- **Privasi & Hak Cipta:** Transkrip diproses sementara di browser pengguna untuk belajar pribadi dan tidak pernah diunggah atau didistribusikan ulang ke publik.

## 6. Metrik Keberhasilan (v1)
- **Tingkat Aktivasi:** % pengguna yang menyimpan minimal 1 catatan pada sebuah video.
- **Sinyal Retensi:** % pengguna yang membuat catatan di **> 1 video unik** dalam 7 hari.
- **Konversi Audiens:** % pengguna aktif yang memasukkan email untuk backup atau akses awal Cloud Sync.
- **Kesehatan Toko:** Rating Chrome Web Store $\ge 4,5$ bintang.