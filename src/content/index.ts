/**
 * Content script: jembatan DOM YouTube <-> ekstensi.
 *
 * Tanggung jawab:
 *  - deteksi navigasi SPA (`yt-navigate-finish` + polling parameter `v`)
 *  - baca `currentTime` / seek elemen `<video>`
 *  - ekstrak transkrip lewat `src/lib/transcript.ts`
 *  - kirim `VIDEO_CHANGED` / `TIME_UPDATE` ke service worker
 *
 * Tidak ada UI yang disuntikkan ke DOM YouTube.
 */

import { fetchTranscriptFromNetwork, loadTranscript } from '../lib/transcript';
import type { ExtensionMessage, MessageResponse, TranscriptResult } from '../lib/types';
import {
  findVideoElement,
  readChannelName,
  readPlayerResponseFromDom,
  readVideoIdFromUrl,
  readVideoTitle,
  waitForVideoElement,
} from './injected';

const URL_POLL_MS = 600;
const TIME_THROTTLE_MS = 700;

interface ActiveVideo {
  videoId: string;
  title: string;
  channel: string;
  url: string;
  playerResponse: unknown;
}

let active: ActiveVideo | null = null;
let transcriptAbort: AbortController | null = null;
let transcriptCacheKey = '';
let transcriptCache: TranscriptResult | null = null;

let lastUrl = location.href;
let lastSentTime = -1;
let lastSentAt = 0;
let videoElement: HTMLVideoElement | null = null;

/* -------------------------------------------------------------------------- */
/* Utilitas                                                                   */
/* -------------------------------------------------------------------------- */

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** Pastikan player response memang milik video aktif (hindari data basi SPA). */
function playerResponseMatches(playerResponse: unknown, videoId: string): boolean {
  if (!isRecord(playerResponse)) return false;

  const details = playerResponse['videoDetails'];
  if (isRecord(details) && typeof details['videoId'] === 'string') {
    return details['videoId'] === videoId;
  }

  return false;
}

/** Kirim pesan ke service worker; abaikan bila belum ada penerima. */
function notifyExtension(message: ExtensionMessage): void {
  try {
    void chrome.runtime.sendMessage(message).catch(() => {
      /* service worker bisa sedang tidur / reload; aman diabaikan */
    });
  } catch {
    /* konteks ekstensi sudah di-invalidate setelah reload ekstensi */
  }
}

/* -------------------------------------------------------------------------- */
/* Sinkronisasi video                                                         */
/* -------------------------------------------------------------------------- */

function buildSnapshot(videoId: string): ActiveVideo {
  const playerResponse = readPlayerResponseFromDom();
  const hasVideo = Boolean(findVideoElement());

  return {
    videoId,
    title: readVideoTitle(),
    channel: readChannelName(),
    url: `https://www.youtube.com/watch?v=${videoId}`,
    playerResponse:
      hasVideo && playerResponseMatches(playerResponse, videoId) ? playerResponse : null,
  };
}

function sendTimeUpdate(seconds: number): void {
  const now = Date.now();
  if (Math.abs(seconds - lastSentTime) < 0.6 && now - lastSentAt < TIME_THROTTLE_MS) return;

  lastSentTime = seconds;
  lastSentAt = now;
  notifyExtension({ type: 'TIME_UPDATE', payload: { seconds } });
}

function detachVideoListeners(): void {
  if (!videoElement) return;
  videoElement.removeEventListener('timeupdate', handleTimeUpdate);
  videoElement.removeEventListener('seeked', handleTimeUpdate);
  videoElement.removeEventListener('loadedmetadata', handleLoadedMetadata);
  videoElement = null;
}

function handleTimeUpdate(): void {
  if (!videoElement || document.hidden) return;
  sendTimeUpdate(videoElement.currentTime);
}

function handleLoadedMetadata(): void {
  if (!videoElement) return;
  sendTimeUpdate(videoElement.currentTime);
}

function attachVideo(): void {
  const fresh = findVideoElement();

  if (!fresh) {
    if (!videoElement) {
      void waitForVideoElement().then((video) => {
        if (!video) return;
        videoElement = video;
        video.addEventListener('timeupdate', handleTimeUpdate, { passive: true });
        video.addEventListener('seeked', handleTimeUpdate, { passive: true });
        video.addEventListener('loadedmetadata', handleLoadedMetadata, { passive: true });
        handleLoadedMetadata();
      });
    }
    return;
  }

  if (videoElement === fresh) return;

  detachVideoListeners();
  videoElement = fresh;
  videoElement.addEventListener('timeupdate', handleTimeUpdate, { passive: true });
  videoElement.addEventListener('seeked', handleTimeUpdate, { passive: true });
  videoElement.addEventListener('loadedmetadata', handleLoadedMetadata, { passive: true });
  handleLoadedMetadata();
}

/**
 * Dipanggil saat navigasi SPA terdeteksi (atau saat init).
 * `force` = kirim ulang walau videoId sama (dipakai setelah metadata berubah).
 */
function syncVideo(force = false): void {
  const videoId = readVideoIdFromUrl(location.href);

  if (!videoId) {
    if (active) {
      active = null;
      transcriptAbort?.abort();
      transcriptAbort = null;
      detachVideoListeners();
    }
    return;
  }

  const changed = active?.videoId !== videoId;

  if (!changed && !force) {
    attachVideo();
    return;
  }

  if (changed) {
    // 1. Batalkan request transkrip yang masih berjalan.
    transcriptAbort?.abort();
    transcriptAbort = null;
    transcriptCache = null;
    transcriptCacheKey = '';
  }

  attachVideo();

  // Judul/channel bisa telat dirender setelah event navigasi; coba beberapa kali
  // dan siarkan ulang hanya bila metadata benar-benar berubah.
  const assign = (silent = false): void => {
    active = buildSnapshot(videoId);

    if (!silent) {
      // 2. Beri tahu sisi panel tentang konteks video baru.
      notifyExtension({
        type: 'VIDEO_CHANGED',
        payload: {
          videoId: active.videoId,
          title: active.title,
          channel: active.channel,
        },
      });
    }

    if (videoElement) sendTimeUpdate(videoElement.currentTime);
  };

  assign();

  for (const delay of [500, 1400, 2800]) {
    window.setTimeout(() => {
      if (active?.videoId !== videoId) return;

      const title = readVideoTitle();
      const channel = readChannelName();
      const titleChanged = title && title !== active.title;
      const channelFilled = !active.channel && Boolean(channel);

      if (titleChanged || channelFilled) assign();
    }, delay);
  }
}

/* -------------------------------------------------------------------------- */
/* Handler pesan                                                              */
/* -------------------------------------------------------------------------- */

async function getTranscript(lang?: string): Promise<TranscriptResult> {
  const videoId = active?.videoId ?? readVideoIdFromUrl(location.href);
  if (!videoId) {
    return {
      status: 'error',
      source: 'none',
      language: null,
      availableLanguages: [],
      segments: [],
      message: 'Tidak ada video YouTube yang terdeteksi di tab ini.',
    };
  }

  if (!active || active.videoId !== videoId) active = buildSnapshot(videoId);

  const cacheKey = `${videoId}::${lang ?? 'auto'}`;
  if (transcriptCache && transcriptCacheKey === cacheKey && transcriptCache.status === 'ok') {
    return transcriptCache;
  }

  transcriptAbort?.abort();
  const controller = new AbortController();
  transcriptAbort = controller;

  const options = {
    videoId,
    preferredLang: lang ?? 'id',
    signal: controller.signal,
    document,
  };

  const result = active.playerResponse
    ? await loadTranscript(options, active.playerResponse)
    : await fetchTranscriptFromNetwork(options);

  if (controller.signal.aborted) {
    return {
      status: 'error',
      source: 'none',
      language: null,
      availableLanguages: [],
      segments: [],
      message: 'Permintaan transkrip dibatalkan.',
    };
  }

  transcriptCacheKey = cacheKey;
  transcriptCache = result;
  return result;
}

function seekTo(seconds: number): number {
  const video = findVideoElement();
  if (!video) return -1;

  const target = Math.max(0, Math.min(seconds, Number.isFinite(video.duration) ? video.duration : seconds));
  video.currentTime = target;
  sendTimeUpdate(target);

  return target;
}

async function handleMessage(message: ExtensionMessage): Promise<MessageResponse> {
  switch (message.type) {
    case 'GET_VIDEO_CONTEXT': {
      const videoId = active?.videoId ?? readVideoIdFromUrl(location.href);

      if (!videoId) {
        return { ok: true, type: 'GET_VIDEO_CONTEXT', data: null };
      }

      if (!active || active.videoId !== videoId) active = buildSnapshot(videoId);

      return {
        ok: true,
        type: 'GET_VIDEO_CONTEXT',
        data: {
          videoId: active.videoId,
          title: active.title,
          channel: active.channel,
          url: active.url,
          currentTimeSec: findVideoElement()?.currentTime ?? 0,
        },
      };
    }

    case 'GET_TRANSCRIPT':
      return {
        ok: true,
        type: 'GET_TRANSCRIPT',
        data: await getTranscript(message.lang),
      };

    case 'GET_CURRENT_TIME':
      return {
        ok: true,
        type: 'GET_CURRENT_TIME',
        data: findVideoElement()?.currentTime ?? null,
      };

    case 'SEEK_VIDEO':
      return { ok: true, type: 'SEEK_VIDEO', data: seekTo(message.seconds) };

    case 'VIDEO_CHANGED':
      // Content script adalah produsen event ini; jangan bereaksi agar tidak
      // terjadi loop siaran. Side Panel yang memakai payload-nya.
      return { ok: true, type: 'VIDEO_CHANGED', data: null };

    case 'TIME_UPDATE':
      return { ok: true, type: 'TIME_UPDATE', data: null };

    default:
      return { ok: false, error: 'Tipe pesan tidak dikenal.' };
  }
}

chrome.runtime.onMessage.addListener((rawMessage, _sender, sendResponse) => {
  if (!isRecord(rawMessage) || typeof rawMessage['type'] !== 'string') return false;

  void handleMessage(rawMessage as ExtensionMessage)
    .then(sendResponse)
    .catch((error: unknown) => {
      sendResponse({ ok: false, error: error instanceof Error ? error.message : 'Gagal.' });
    });

  return true;
});

/* -------------------------------------------------------------------------- */
/* Deteksi navigasi SPA                                                       */
/* -------------------------------------------------------------------------- */

document.addEventListener('yt-navigate-finish', () => {
  lastUrl = location.href;
  syncVideo();
});

document.addEventListener('yt-page-data-updated', () => {
  if (readVideoIdFromUrl(location.href) !== active?.videoId) {
    lastUrl = location.href;
    syncVideo();
  }
});

// YouTube kadang tidak memicu event di atas (mis. masuk lewat History API).
window.setInterval(() => {
  if (location.href === lastUrl) return;
  lastUrl = location.href;
  syncVideo();
}, URL_POLL_MS);

// Init.
syncVideo(true);

notifyExtension({ type: 'TIME_UPDATE', payload: { seconds: 0 } });
