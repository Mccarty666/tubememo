/**
 * Uji fitur terjemahan real-time lewat Chrome CDP (Chrome 159, `dist/`).
 *
 * Jalankan: npx tsx scripts/e2e-translate.mts
 * Prasyarat: Chrome --remote-debugging-port=9333 dengan ekstensi dimuat.
 */

const BASE = 'http://127.0.0.1:9333';
const VIDEO = 'dQw4w9WgXcQ';
const EXTENSION_ID = process.argv[2] ?? 'jcodomfdalmcmodndjojfffpmihieefn';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

interface Target {
  id: string;
  type: string;
  url: string;
  webSocketDebuggerUrl?: string;
}

class Cdp {
  private readonly ws: WebSocket;
  private nextId = 0;
  private readonly pending = new Map<number, (value: any) => void>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (event) => {
      const data = JSON.parse(String(event.data)) as { id?: number };
      if (typeof data.id === 'number') {
        this.pending.get(data.id)?.(data);
        this.pending.delete(data.id);
      }
    });
  }

  static async attach(wsUrl: string): Promise<Cdp> {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener('open', () => resolve(), { once: true });
      ws.addEventListener('error', () => reject(new Error('CDP connect gagal')), { once: true });
    });
    return new Cdp(ws);
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    const id = this.nextId + 1;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval<T>(expression: string, userGesture = false): Promise<T> {
    const response = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture,
    });
    if (response.result?.exceptionDetails) {
      throw new Error(response.result.exceptionDetails.exception?.description ?? 'eval error');
    }
    return response.result?.result?.value as T;
  }

  close(): void {
    this.ws.close();
  }
}

const list = async (): Promise<Target[]> => (await (await fetch(`${BASE}/json/list`)).json()) as Target[];
const newTab = async (url: string): Promise<string> => {
  const response = await fetch(`${BASE}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  return ((await response.json()) as { id: string }).id;
};

async function waitFor<T>(
  read: () => Promise<T>,
  predicate: (value: T) => boolean,
  timeoutMs = 20000,
  intervalMs = 500,
): Promise<T> {
  const startedAt = Date.now();
  let last = await read();
  while (!predicate(last) && Date.now() - startedAt < timeoutMs) {
    await sleep(intervalMs);
    last = await read();
  }
  return last;
}

async function main(): Promise<void> {
  // Bersihkan tab sisa.
  for (const target of await list()) {
    if (
      target.type === 'page' &&
      (target.url.includes('youtube.com/watch') || target.url.includes('/src/sidepanel/index.html'))
    ) {
      await fetch(`${BASE}/json/close/${target.id}`);
    }
  }
  await sleep(600);

  const videoId = await newTab(`https://www.youtube.com/watch?v=${VIDEO}`);
  await sleep(4000);

  const panelId = await newTab(`chrome-extension://${EXTENSION_ID}/src/sidepanel/index.html`);
  await fetch(`${BASE}/json/activate/${panelId}`);
  await sleep(2500);

  const panelTarget = (await list()).find((t) => t.id === panelId);
  const videoTarget = (await list()).find((t) => t.id === videoId);
  if (!panelTarget?.webSocketDebuggerUrl || !videoTarget?.webSocketDebuggerUrl) {
    throw new Error('Target tidak siap.');
  }

  const panel = await Cdp.attach(panelTarget.webSocketDebuggerUrl);
  await panel.send('Runtime.enable');
  const video = await Cdp.attach(videoTarget.webSocketDebuggerUrl);
  await video.send('Runtime.enable');

  const read = () =>
    panel.eval<{
      rows: number;
      translated: number;
      translatedTexts: string[];
      translateButton: boolean;
      statusText: string;
      bodyText: string;
    }>(`(() => {
      const rows = [...document.querySelectorAll('main ul > li')];
      const translatedRows = rows.filter((li) => li.querySelectorAll('span.block').length >= 2);
      const texts = translatedRows.map((li) => {
        const spans = [...li.querySelectorAll('span.block')];
        return spans[spans.length - 1]?.textContent ?? '';
      });
      const btn = [...document.querySelectorAll('button')].find((b) => /Terjemahkan|Terjemahan/.test(b.textContent ?? ''));
      return {
        rows: rows.length,
        translated: translatedRows.length,
        translatedTexts: texts.slice(0, 4),
        translateButton: Boolean(btn),
        statusText: btn?.textContent?.trim() ?? '',
        bodyText: document.body.innerText,
      };
    })()`);

  const initial = await waitFor(read, (state) => state.rows >= 10, 25000);
  console.log('rows:', initial.rows, '| translate button:', initial.translateButton);
  if (!initial.translateButton) throw new Error('Tombol terjemahan tidak muncul.');

  // Klik tombol dengan user activation (syarat Chrome untuk unduh model).
  await panel.eval(
    `(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => /Terjemahkan/.test(b.textContent ?? ''));
      btn?.click();
      return Boolean(btn);
    })()`,
    true,
  );

  // Tunggu model terunduh + beberapa baris diterjemahkan.
  const translated = await waitFor(read, (state) => state.translated >= 3, 90000, 1000);
  console.log('translated rows:', translated.translated, '/', translated.rows);
  console.log('status:', translated.bodyText.split('\n').find((line) => line.includes('Terjemahan')) ?? '(tidak ada)');
  console.log('contoh:', JSON.stringify(translated.translatedTexts));

  if (translated.translated < 3) throw new Error('Terjemahan tidak muncul.');

  // Bahasa target: ganti ke Inggris -> harus reset + menerjemahkan ulang.
  await panel.eval(
    `(() => {
      const select = document.querySelector('select[aria-label="Bahasa target terjemahan"]');
      if (!select) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      setter.call(select, 'ja');
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`,
  );

  const switched = await waitFor(
    read,
    (state) => state.translated >= 2 && state.translatedTexts.some((text) => /[\u3040-\u30ff\u4e00-\u9faf]/.test(text)),
    90000,
    1000,
  );
  console.log('target ja -> translated:', switched.translated, '| contoh:', JSON.stringify(switched.translatedTexts));
  if (switched.translated < 2) throw new Error('Ganti bahasa target gagal.');

  // Matikan terjemahan -> baris terjemahan hilang.
  await panel.eval(
    `(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => /Terjemahan/.test(b.textContent ?? ''));
      btn?.click();
      return true;
    })()`,
    true,
  );
  const stopped = await waitFor(read, (state) => state.translated === 0, 10000, 400);
  console.log('after stop -> translated:', stopped.translated);

  console.log('\nE2E translate OK');
  panel.close();
  video.close();
}

await main();
process.exit(0);
