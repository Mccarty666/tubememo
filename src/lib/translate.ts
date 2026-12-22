/**
 * Terjemahan on-device memakai Translator API bawaan Chrome (Chrome 138+),
 * tanpa jaringan dan tanpa server. Semua akses API browser diisolasi di sini
 * agar UI cukup memanggil fungsi bertipe.
 *
 * Catatan:
 *  - `Translator.create()` wajib dipanggil dari user gesture bila model belum
 *    terunduh; UI memicu `enable` lewat klik tombol.
 *  - Model di-cache per pasangan bahasa (source -> target) dan dipakai ulang.
 */

export type TranslatorAvailability = 'available' | 'downloadable' | 'downloading' | 'unavailable';

export interface TranslationProgress {
  loaded: number;
  total: number;
}

export interface TranslationPair {
  sourceLanguage: string;
  targetLanguage: string;
}

export interface TranslatorLike {
  translate(input: string): Promise<string>;
  destroy(): void;
}

/** Cek apakah Translator API ada di konteks ini (side panel Chrome modern). */
export function isTranslatorSupported(): boolean {
  return typeof Translator !== 'undefined' && typeof Translator.create === 'function';
}

/** Cek apakah LanguageDetector tersedia (untuk bahasa caption `und`). */
export function isDetectorSupported(): boolean {
  return typeof LanguageDetector !== 'undefined' && typeof LanguageDetector.create === 'function';
}

/** Akses aman ke global Translator setelah dukungan dipastikan. */
const translatorApi = (): TranslatorStatic | null =>
  typeof Translator !== 'undefined' ? Translator : null;

const detectorApi = (): LanguageDetectorStatic | null =>
  typeof LanguageDetector !== 'undefined' ? LanguageDetector : null;

const normalizeLang = (lang: string): string => {
  const lower = lang.trim().toLowerCase();
  if (!lower || lower === 'und') return '';
  // Translator API memakai kode dasar (mis. "en", bukan "en-US").
  return lower.split('-')[0] ?? lower;
};

/** Availability pasangan bahasa; `null` bila API tidak ada. */
export async function getAvailability(
  pair: TranslationPair,
): Promise<TranslatorAvailability | null> {
  const api = translatorApi();
  if (!api) return null;

  const sourceLanguage = normalizeLang(pair.sourceLanguage);
  const targetLanguage = normalizeLang(pair.targetLanguage);
  if (!sourceLanguage || !targetLanguage || sourceLanguage === targetLanguage) {
    return 'unavailable';
  }

  try {
    const result = await api.availability({ sourceLanguage, targetLanguage });
    return result;
  } catch {
    return 'unavailable';
  }
}

/**
 * Buat translator untuk satu pasangan bahasa.
 * Harus dipanggil dari handler klik (user gesture) minimal sekali per pasangan
 * agar Chrome boleh mengunduh model.
 */
export async function createTranslator(
  pair: TranslationPair,
  onProgress?: (progress: TranslationProgress) => void,
): Promise<TranslatorLike> {
  const api = translatorApi();
  if (!api) {
    throw new Error('Browser ini belum mendukung terjemahan on-device (Translator API).');
  }

  const sourceLanguage = normalizeLang(pair.sourceLanguage);
  const targetLanguage = normalizeLang(pair.targetLanguage);

  if (!sourceLanguage || !targetLanguage) {
    throw new Error('Bahasa sumber atau tujuan tidak valid.');
  }

  const instance = await api.create({
    sourceLanguage,
    targetLanguage,
    monitor(monitor) {
      monitor.addEventListener('downloadprogress', (event) => {
        const loaded = typeof event.loaded === 'number' ? event.loaded : 0;
        const total = typeof event.total === 'number' ? event.total : 1;
        onProgress?.({ loaded, total });
      });
    },
  });

  return {
    translate: (input: string) => instance.translate(input),
    destroy: () => instance.destroy(),
  };
}

/** Tebak bahasa dominan dari sebuah teks (mis. untuk caption ber-`language: 'und'`). */
export async function detectLanguage(sample: string): Promise<string | null> {
  const api = detectorApi();
  if (!api || !sample.trim()) return null;

  try {
    const detector = await api.create();
    const results = await detector.detect(sample.slice(0, 1200));
    detector.destroy();

    const best = results.find((item) => item.detectedLanguage && item.detectedLanguage !== 'und');
    return best?.detectedLanguage ? normalizeLang(best.detectedLanguage) : null;
  } catch {
    return null;
  }
}

/** Daftar bahasa target yang masuk akal untuk picker UI. */
export const TARGET_LANGUAGES: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'id', label: 'Indonesia' },
  { code: 'en', label: 'English' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'zh', label: '中文' },
  { code: 'es', label: 'Español' },
  { code: 'pt', label: 'Português' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'ar', label: 'العربية' },
];

export const languageDisplayName = (code: string): string => {
  const normalized = normalizeLang(code);
  const match = TARGET_LANGUAGES.find((item) => item.code === normalized);
  if (match) return match.label;

  try {
    return new Intl.DisplayNames(['id'], { type: 'language' }).of(normalized) ?? code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
};
