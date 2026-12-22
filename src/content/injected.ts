/**
 * Akses data halaman YouTube (main-world-ish) tanpa eksekusi kode jarak jauh.
 *
 * Manifest hanya meminta `sidePanel` + `storage` (tanpa `scripting`), jadi kita
 * TIDAK menyuntikkan script. Sebagai gantinya:
 *   - baca `<script>` yang sudah ada di DOM untuk `ytInitialPlayerResponse`;
 *   - sertakan cadangan fetch HTML watch page (lihat `transcript.ts`).
 *
 * Semua selector rapuh YouTube terkonsentrasi di sini + `transcript.ts`.
 */

import { parseInitialPlayerResponseFromHtml } from '../lib/transcript';

/** Cari JSON player response dari tag `<script>` di dokumen. */
export function readPlayerResponseFromDom(doc: Document = document): unknown {
  const scripts = doc.querySelectorAll<HTMLScriptElement>('script:not([src])');

  for (const script of scripts) {
    const text = script.textContent ?? '';
    if (!text.includes('ytInitialPlayerResponse')) continue;

    const parsed = parseInitialPlayerResponseFromHtml(text);
    if (parsed) return parsed;
  }

  return null;
}

/** Ambil videoId terbaru dari URL (mendukung /watch?v= dan /shorts/). */
export function readVideoIdFromUrl(href: string): string | null {
  try {
    const url = new URL(href);

    const fromQuery = url.searchParams.get('v');
    if (fromQuery) return fromQuery;

    const shorts = /\/shorts\/([\w-]{6,})/.exec(url.pathname);
    if (shorts?.[1]) return shorts[1];

    const embed = /\/embed\/([\w-]{6,})/.exec(url.pathname);
    if (embed?.[1]) return embed[1];

    return null;
  } catch {
    return null;
  }
}

/** Judul video aktif: meta og:title lebih stabil daripada header dinamis. */
export function readVideoTitle(doc: Document = document): string {
  const meta = doc.querySelector<HTMLMetaElement>('meta[name="title"]');
  const og = doc.querySelector<HTMLMetaElement>('meta[property="og:title"]');
  const heading = doc.querySelector<HTMLElement>(
    'ytd-watch-metadata #title h1, h1.ytd-watch-metadata, #above-the-fold #title h1',
  );
  const docTitle = doc.title.replace(/\s*-\s*YouTube\s*$/i, '').trim();

  return (
    meta?.content?.trim() ||
    og?.content?.trim() ||
    heading?.textContent?.trim() ||
    docTitle ||
    'Video YouTube'
  );
}

/** Nama channel aktif. */
export function readChannelName(doc: Document = document): string {
  const owner = doc.querySelector<HTMLElement>(
    'ytd-video-owner-renderer #channel-name a, #owner #channel-name a, ytd-channel-name a',
  );

  const text = owner?.textContent?.trim();
  if (text) return text;

  const meta = doc.querySelector<HTMLMetaElement>('meta[itemprop="author"]');
  return meta?.content?.trim() ?? '';
}

/** Elemen `<video>` utama pemutar YouTube. */
export function findVideoElement(doc: Document = document): HTMLVideoElement | null {
  return doc.querySelector<HTMLVideoElement>('video.html5-main-video') ?? doc.querySelector('video');
}

/** Tunggu `<video>` muncul (SPA kadang lambat membuat pemutar). */
export function waitForVideoElement(timeoutMs = 4000): Promise<HTMLVideoElement | null> {
  const existing = findVideoElement();
  if (existing) return Promise.resolve(existing);

  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      const video = findVideoElement();
      if (!video) return;

      observer.disconnect();
      clearTimeout(timer);
      resolve(video);
    });

    const timer = setTimeout(() => {
      observer.disconnect();
      resolve(null);
    }, timeoutMs);

    observer.observe(document.documentElement, { childList: true, subtree: true });
  });
}
