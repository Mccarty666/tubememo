# DESIGN.md — Sistem Desain UI/UX TubeMemo

## 1. Filosofi Desain

* **Pendamping, Bukan Pesaing:** Side Panel berada tepat di sebelah video YouTube (lebar umum 360px–420px). Tampilannya harus tenang, mudah dipindai, dan bebas distraksi—tidak pernah terasa penuh.

* **Adaptif Gelap/Terang (*Dark-Mode First*):** Mengikuti kebiasaan menonton YouTube dengan permukaan netral yang bersih, border halus, dan warna aksen kontras tinggi khusus untuk *timestamp* aktif serta aksi utama.

* **Utamakan Keyboard & Sekali Klik:** Setiap aksi inti (*Seek*, *Catat baris ini*, *Simpan catatan*, *Ekspor Markdown*) cukup membutuhkan maksimal satu klik atau satu pintasan keyboard.

## 2. Struktur Layout (Side Panel, Lebar ~380px)

```
┌──────────────────────────────────────┐
│ [TubeMemo]          [Ekspor] [Sync*] │  <- Header Ringkas (44px)
│ Judul video dipotong 1 baris...      │
├──────────────────────────────────────┤
│  [ Transkrip ]     [ Catatan (4) ]   │  <- Tab Segmen (36px)
├──────────────────────────────────────┤
│ 🔍 Cari transkrip...        [Auto●]  │  <- Bar Pencarian/Aksi Sticky
├──────────────────────────────────────┤
│  00:12  Selamat datang kembali di... │
│  00:18  Hari ini kita bahas [+Catat] │  <- Hover munculkan tombol catat
│ ▌00:25  Baris yang sedang diputar... │  <- Garis tepi kiri tersorot
│                                      │
├──────────────────────────────────────┤
│ [ 00:25 ] Tambah catatan di waktu... │  <- Footer Catat Cepat Sticky
│                           [Simpan ↵] │
└──────────────────────────────────────┘
```

## 3. Palet Warna & Token (Tailwind CSS v4)

* **Permukaan Mode Terang:** `#FFFFFF` (dasar), `#F8FAFC` (kartu halus), `#E2E8F0` (border)

* **Permukaan Mode Gelap:** `#0F0F0F` (senada dengan gelap YouTube), `#1A1A1A` (kartu/input), `#2A2A2A` (border)

* **Hierarki Teks:**
  * Utama: `#0F172A` (terang) / `#F1F5F9` (gelap)
  * Sekunder / Redup: `#64748B` (terang) / `#94A3B8` (gelap)

* **Warna Aksen (*Timestamp* Interaktif & CTA Utama):**
  * Indigo/Biru `#3B82F6` (hover `#2563EB`) — kontras tajam baik di mode terang maupun gelap YouTube tanpa bertabrakan dengan warna merah YouTube.

* **Chip *Timestamp*:** Font monospace (`font-mono tabular-nums`), latar belakang berwarna lembut (`bg-blue-500/10 text-blue-500`).

## 4. Tipografi

* **Font UI:** Stack sans-serif sistem (`Inter, system-ui, -apple-system, sans-serif`) agar terbuka instan tanpa perlu memuat font jaringan.

* ***Timestamp*:** `font-mono text-xs tabular-nums` agar deretan angka sejajar vertikal dengan rapi.

* **Skala:**
  * Judul Video: `13px` medium, dipotong (`line-clamp-1`).
  * Baris Transkrip: `13px` regular, `leading-relaxed` (`1.55`).
  * Isi Catatan: `13px` regular, padding lega (`p-2.5`).
  * Label/Petunjuk: `11px` redup.

## 5. Status Komponen Utama

* **Segmen Transkrip:**
  * *Default:* Lencana *timestamp* di kiri, teks di kanan.
  * *Aktif (sedang diputar):* Border kiri biru tipis (`border-l-2 border-blue-500`) + latar berwarna lembut.
  * *Hover:* Menampilkan tombol `+ Catat` yang rapi di kanan atas untuk menyematkan baris sebagai kutipan.
  * *Cocok Pencarian:* Sorot kata yang cocok dengan `<mark class="bg-amber-400/30 text-inherit rounded px-0.5">`.

* **Kondisi Kosong (Tanpa *Caption*):**
  * Ikon bersih + teks singkat: *"Video ini belum memiliki subtitle/caption. Kamu tetap bisa menulis catatan ber-timestamp di bawah!"*

* **Sentuhan *Owned-Audience* (Tidak Mengganggu):**
  * Di dalam popover atau tab **Ekspor / Sync**, sediakan:
    1. Tombol instan: **Unduh `.md`**, **Salin Markdown**, **Unduh `.txt`**.
    2. Kartu pemisah halus: *"Ingin sinkronisasi cloud lintas perangkat atau backup catatan ke email?"* → satu input email + tombol **"Kirim Backup / Beri Tahu Saya"**. Jangan pernah memblokir ekspor gratis dengan keharusan login.

## 6. Aksesibilitas & Interaksi Mikro

* Menekan `Enter` di dalam input Catat Cepat langsung menyimpan catatan (`Shift + Enter` untuk baris baru).

* Menekan `Alt + N` memfokuskan input Catat Cepat dan mengunci *timestamp* pemutaran saat ini.

* Tampilkan umpan balik toast singkat (*"Tersalin sebagai Markdown"*, *"Tersimpan di 04:12"*) selama 1,8 detik.

* Pastikan semua tombol interaktif memiliki atribut `aria-label` yang jelas dan *focus ring* keyboard yang terlihat.