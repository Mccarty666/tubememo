/**
 * Deklarasi ambient untuk Translator API & LanguageDetector (Chrome 138+).
 * `@types/chrome` belum selalu memuat keduanya; bentuknya mengikuti WICG
 * translation-api / language-detection-api.
 */

interface TranslationMonitorLike extends EventTarget {
  addEventListener(
    type: 'downloadprogress',
    listener: (event: Event & { loaded?: number; total?: number }) => void,
  ): void;
}

interface TranslatorCreateOptions {
  sourceLanguage: string;
  targetLanguage: string;
  monitor?: (monitor: TranslationMonitorLike) => void;
}

interface TranslatorInstance {
  readonly sourceLanguage: string;
  readonly targetLanguage: string;
  translate(input: string): Promise<string>;
  destroy(): void;
}

interface TranslatorStatic {
  availability(options: {
    sourceLanguage: string;
    targetLanguage: string;
  }): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  create(options: TranslatorCreateOptions): Promise<TranslatorInstance>;
}

declare var Translator: TranslatorStatic | undefined;

interface LanguageDetectionResult {
  detectedLanguage: string;
  confidence: number;
}

interface LanguageDetectorInstance {
  detect(input: string): Promise<LanguageDetectionResult[]>;
  destroy(): void;
}

interface LanguageDetectorStatic {
  availability(): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  create(options?: {
    monitor?: (monitor: TranslationMonitorLike) => void;
  }): Promise<LanguageDetectorInstance>;
}

declare var LanguageDetector: LanguageDetectorStatic | undefined;
