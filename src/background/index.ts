/**
 * Background service worker (MV3).
 *
 * Peran minimal:
 *  - `sidePanel.setPanelBehavior({ openPanelOnActionClick: true })`
 *  - routing pesan bertipe antara Side Panel dan content script YouTube
 *  - melacak tab YouTube aktif (tanpa izin `tabs`; URL terbaca berkat
 *    `host_permissions` untuk `*://*.youtube.com/*`)
 *
 * Tidak ada state persisten yang kritis di sini — service worker bisa mati
 * kapan saja dan penyimpanan nyata ada di `chrome.storage.local`.
 */

import type { ExtensionMessage, MessageResponse } from '../lib/types';

const YOUTUBE_PATTERN = /^https?:\/\/(www\.|m\.)?youtube\.com\//;

let activeYoutubeTabId: number | null = null;

/** Aktifkan side panel saat ikon ekstensi diklik. */
function configureSidePanel(): void {
  if (!chrome.sidePanel?.setPanelBehavior) return;

  void chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(() => {
      /* sebagian build Chromium lama belum mendukung; abaikan */
    });
}

configureSidePanel();
chrome.runtime.onInstalled.addListener(configureSidePanel);
chrome.runtime.onStartup.addListener(configureSidePanel);

/**
 * Cari tab YouTube yang menjadi tujuan pesan Side Panel.
 *
 * Urutan:
 *   1. tabId eksplisit (dipakai saat routing internal)
 *   2. tab YouTube aktif di jendela yang sedang fokus (tempat Side Panel tampil)
 *   3. tab YouTube yang terakhir mengirim event (ingatan service worker)
 *   4. tab YouTube aktif mana pun
 */
async function resolveYoutubeTab(tabId?: number): Promise<chrome.tabs.Tab | null> {
  if (typeof tabId === 'number') {
    try {
      const explicit = await chrome.tabs.get(tabId);
      if (explicit.url && YOUTUBE_PATTERN.test(explicit.url)) return explicit;
    } catch {
      /* tab sudah tertutup */
    }
  }

  try {
    const focused = await chrome.tabs.query({
      url: '*://*.youtube.com/*',
      active: true,
      lastFocusedWindow: true,
    });
    const focusedTab = focused.find((tab) => typeof tab.id === 'number');
    if (focusedTab?.id) {
      activeYoutubeTabId = focusedTab.id;
      return focusedTab;
    }
  } catch {
    /* query gagal; lanjut ke cadangan */
  }

  if (activeYoutubeTabId !== null) {
    try {
      const remembered = await chrome.tabs.get(activeYoutubeTabId);
      if (remembered.url && YOUTUBE_PATTERN.test(remembered.url)) return remembered;
    } catch {
      activeYoutubeTabId = null;
    }
  }

  const allTabs = await chrome.tabs.query({ url: '*://*.youtube.com/*' });
  const candidates = allTabs.filter((tab) => typeof tab.id === 'number');

  const active = candidates.find((tab) => tab.active);
  const chosen = active ?? candidates[0] ?? null;
  activeYoutubeTabId = chosen?.id ?? null;

  return chosen;
}

/** Ambil preferensi bahasa dari storage (dipakai untuk permintaan transkrip). */
async function readPreferredLang(): Promise<string | null> {
  try {
    const stored = await chrome.storage.local.get('tubememo.root');
    const root = stored['tubememo.root'];
    if (typeof root === 'object' && root !== null) {
      const preferences = (root as Record<string, unknown>)['preferences'];
      if (typeof preferences === 'object' && preferences !== null) {
        const lang = (preferences as Record<string, unknown>)['preferredLang'];
        if (typeof lang === 'string' && lang) return lang;
      }
    }
  } catch {
    /* storage belum siap */
  }
  return null;
}

const failure = (error: string): MessageResponse => ({ ok: false, error });

/** Teruskan pesan ke content script di tab YouTube yang relevan. */
async function forwardToContent(
  message: ExtensionMessage,
  tabId?: number,
): Promise<MessageResponse> {
  const tab = await resolveYoutubeTab(tabId);

  if (!tab?.id) {
    return failure('Tidak ada tab YouTube yang terbuka. Buka video YouTube lalu coba lagi.');
  }

  try {
    const response = (await chrome.tabs.sendMessage(tab.id, message)) as MessageResponse | undefined;

    if (!response) {
      return failure('Content script TubeMemo belum aktif di tab ini. Muat ulang halaman YouTube.');
    }

    return response;
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'unknown error';
    return failure(`Gagal menghubungi halaman YouTube: ${detail}`);
  }
}

/** Pesan dari Side Panel (atau konteks lain) masuk lewat jalur ini. */
chrome.runtime.onMessage.addListener((rawMessage, sender, sendResponse) => {
  if (typeof rawMessage !== 'object' || rawMessage === null) return false;

  const message = rawMessage as ExtensionMessage;
  if (typeof message.type !== 'string') return false;

  // `TIME_UPDATE` / `VIDEO_CHANGED` datang dari content script. Side Panel
  // menerimanya langsung lewat chrome.runtime, jadi di sini cukup mencatat tab
  // aktif tanpa menyiarkan ulang (menghindari pesan ganda).
  if (message.type === 'TIME_UPDATE' || message.type === 'VIDEO_CHANGED') {
    if (sender.tab?.id) activeYoutubeTabId = sender.tab.id;

    sendResponse({ ok: true, type: message.type, data: null } satisfies MessageResponse);
    return false;
  }

  void (async (): Promise<MessageResponse> => {
    if (message.type === 'GET_TRANSCRIPT' && !message.lang) {
      const lang = await readPreferredLang();
      return forwardToContent(lang ? { ...message, lang } : message, sender.tab?.id);
    }

    return forwardToContent(message, sender.tab?.id);
  })()
    .then(sendResponse)
    .catch((error: unknown) => {
      sendResponse(failure(error instanceof Error ? error.message : 'Gagal memproses pesan.'));
    });

  return true;
});

/** Ingat tab YouTube aktif supaya Side Panel selalu bicara ke tab yang benar. */
chrome.tabs.onActivated.addListener(({ tabId }) => {
  void chrome.tabs
    .get(tabId)
    .then((tab) => {
      if (tab.url && YOUTUBE_PATTERN.test(tab.url)) activeYoutubeTabId = tabId;
    })
    .catch(() => {
      /* tab hilang */
    });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === activeYoutubeTabId) activeYoutubeTabId = null;
});

/** Pastikan service worker tahu tab YouTube saat pertama kali bangun. */
void resolveYoutubeTab().catch(() => {
  /* tidak ada tab YouTube; abaikan */
});
