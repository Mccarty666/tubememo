/**
 * Uji end-to-end via Chrome DevTools Protocol.
 * Memakai Chrome sungguhan dengan `dist/` dimuat sebagai unpacked extension.
 *
 * Jalankan: npx tsx scripts/e2e.mts
 */

const CDP_PORT = 9333;
const BASE = `http://127.0.0.1:${CDP_PORT}`;
const VIDEO_A = 'dQw4w9WgXcQ';
const VIDEO_B = 'jNQXAC9IVRw';

interface CdpMessage {
  id?: number;
  result?: unknown;
  error?: { message: string };
  method?: string;
  params?: unknown;
}

class Cdp {
  private readonly ws: WebSocket;
  private nextId = 0;
  private readonly pending = new Map<number, (value: CdpMessage) => void>();
  private readonly events: CdpMessage[] = [];

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (event) => {
      const data = JSON.parse(String(event.data)) as CdpMessage;
      if (typeof data.id === 'number') {
        const resolve = this.pending.get(data.id);
        this.pending.delete(data.id);
        resolve?.(data);
        return;
      }
      this.events.push(data);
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

  send(method: string, params: Record<string, unknown> = {}): Promise<CdpMessage> {
    const id = this.nextId + 1;
    this.nextId = id;

    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  /** Evaluasi di dunia utama halaman; hasil wajib JSON-serializable. */
  async evalInPage<T>(expression: string): Promise<T> {
    const response = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      allowUnsafeEvalBlockedByCSP: true,
    });

    const result = response.result as
      | { result?: { value?: T }; exceptionDetails?: { text: string; exception?: { description?: string } } }
      | undefined;

    if (result?.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    }

    return result?.result?.value as T;
  }

  close(): void {
    this.ws.close();
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Polling ringan: berhenti begitu `predicate` true. */
async function waitFor<T>(
  read: () => Promise<T>,
  predicate: (value: T) => boolean,
  timeoutMs = 15000,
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

async function listTargets(): Promise<
  Array<{ id: string; type: string; url: string; title: string; webSocketDebuggerUrl?: string }>
> {
  const response = await fetch(`${BASE}/json/list`);
  return (await response.json()) as Array<{
    id: string;
    type: string;
    url: string;
    title: string;
    webSocketDebuggerUrl?: string;
  }>;
}

async function openTab(url: string): Promise<string> {
  const response = await fetch(`${BASE}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  const target = (await response.json()) as { id: string };
  return target.id;
}

/** Tutup tab sisa dari sesi uji sebelumnya agar tidak ada tab YouTube ganda. */
async function closeStaleTabs(): Promise<void> {
  const targets = await listTargets();
  for (const target of targets) {
    if (
      target.type === 'page' &&
      (target.url.includes('youtube.com/watch') || target.url.includes('/src/sidepanel/index.html'))
    ) {
      await fetch(`${BASE}/json/close/${target.id}`);
    }
  }
}

const results: Array<[string, boolean, string]> = [];
const check = (name: string, ok: boolean, detail = ''): void => {
  results.push([name, ok, detail]);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

async function main(): Promise<void> {
  // Tunggu extension termuat: cari service worker tube memo.
  let extensionId: string | null = null;
  for (let attempt = 0; attempt < 20 && !extensionId; attempt += 1) {
    const targets = await listTargets();
    const sw = targets.find((t) => t.type === 'service_worker' && t.url.startsWith('chrome-extension://'));
    if (sw) extensionId = new URL(sw.url).host;
    else await sleep(500);
  }

  if (!extensionId) throw new Error('Extension tidak termuat / service worker tidak ditemukan.');
  check('service worker MV3 aktif', true, extensionId);

  // 1. Bersihkan tab lama, buka video A, lalu buka side panel sebagai tab biasa.
  await closeStaleTabs();
  await sleep(800);

  const videoTabId = await openTab(`https://www.youtube.com/watch?v=${VIDEO_A}`);
  await sleep(4000);

  const panelId = await openTab(
    `chrome-extension://${extensionId}/src/sidepanel/index.html`,
  );
  await fetch(`${BASE}/json/activate/${panelId}`);
  await sleep(2500);

  const videoTarget = (await listTargets()).find((t) => t.id === videoTabId);
  if (!videoTarget?.webSocketDebuggerUrl) throw new Error('Tab video tidak siap.');

  const video = await Cdp.attach(videoTarget.webSocketDebuggerUrl);
  await video.send('Runtime.enable');

  /** (Re)attach ke panel — dipakai setelah reload karena WebSocket ikut putus. */
  const attachPanel = async (): Promise<Cdp> => {
    const target = (await listTargets()).find((t) => t.id === panelId);
    if (!target?.webSocketDebuggerUrl) throw new Error('Side panel target tidak siap.');
    const cdp = await Cdp.attach(target.webSocketDebuggerUrl);
    await cdp.send('Runtime.enable');
    return cdp;
  };

  let panel = await attachPanel();

  const readPanelWith = async (
    cdp: Cdp,
  ): Promise<{
    title: string | null;
    channel: string | null;
    tabs: string;
    transcriptRows: number;
    activeTab: string | null;
    bodyText: string;
    noteValues: string[];
  }> =>
    cdp.evalInPage<{
      title: string | null;
      channel: string | null;
      tabs: string;
      transcriptRows: number;
      activeTab: string | null;
      bodyText: string;
      noteValues: string[];
    }>(`(() => {
      const header = document.querySelector('header');
      const ps = header ? [...header.querySelectorAll('p')].map((p) => p.textContent?.trim() ?? '') : [];
      const rows = document.querySelectorAll('main ul > li').length;
      const selected = document.querySelector('[role="tab"][aria-selected="true"]');
      return {
        title: ps[0] ?? null,
        channel: ps[1] ?? null,
        tabs: [...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent ?? '').join(' / '),
        transcriptRows: rows,
        activeTab: selected ? selected.textContent : null,
        bodyText: document.body.innerText,
        noteValues: [...document.querySelectorAll('main textarea[aria-label^="Isi catatan"]')].map((t) => t.value),
      };
    })()`);

  const readPanel = (): Promise<Awaited<ReturnType<typeof readPanelWith>>> => readPanelWith(panel);

  // 2. Konteks video terdeteksi + transkrip termuat.
  const clickTab = async (prefix: string): Promise<void> => {
    await panel.evalInPage(`(() => {
      const t = [...document.querySelectorAll('[role="tab"]')].find((x) => x.textContent?.startsWith(${JSON.stringify(prefix)}));
      t?.click();
      return true;
    })()`);
    await sleep(250);
  };

  const waitTranscriptRows = (min: number): Promise<ReturnType<typeof readPanel>> =>
    waitFor(readPanel, (state) => state.transcriptRows >= min, 20000);

  let panelState = await waitTranscriptRows(10);
  check(
    'judul video terdeteksi di side panel',
    (panelState.title ?? '').toLowerCase().includes('rick astley'),
    panelState.title ?? '(kosong)',
  );
  check('channel terdeteksi', (panelState.channel ?? '') === 'Rick Astley', panelState.channel ?? '(kosong)');
  check('transkrip ter-render', panelState.transcriptRows > 10, `${panelState.transcriptRows} baris`);

  // 3. Seek: klik baris transkrip ke-5, lalu cek currentTime video.
  await panel.evalInPage('(() => { const rows = document.querySelectorAll("main ul > li button"); rows[4]?.click(); return true; })()');
  await sleep(1200);

  const afterSeek = await video.evalInPage<{ t: number; paused: boolean }>(
    '(() => { const v = document.querySelector("video.html5-main-video"); return { t: v ? v.currentTime : -1, paused: v ? v.paused : true }; })()',
  );
  check('seek dari transkrip mengubah currentTime', afterSeek.t > 1, `currentTime=${afterSeek.t.toFixed(2)}`);

  // 4. Catatan: buat dari input cepat + pastikan tersimpan ke storage.
  await panel.evalInPage(`(() => {
    const save = [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent?.startsWith('Catatan'));
    save?.click();
    return true;
  })()`);
  await sleep(400);

  await panel.evalInPage(`(() => {
    const area = document.querySelector('textarea[aria-label="Catatan cepat"]');
    if (!area) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(area, 'Catatan uji e2e');
    area.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(300);

  await panel.evalInPage(`(() => {
    const buttons = [...document.querySelectorAll('button')];
    const save = buttons.find((b) => b.textContent?.includes('Simpan'));
    save?.click();
    return true;
  })()`);
  await sleep(1400);

  const stored = await panel.evalInPage<{ notes: number; text: string; videoId: string }>(`(async () => {
    const all = await chrome.storage.local.get('tubememo.root');
    const root = all['tubememo.root'];
    const video = root?.videos?.['${VIDEO_A}'];
    return { notes: video?.notes?.length ?? 0, text: video?.notes?.[0]?.text ?? '', videoId: video?.videoId ?? '' };
  })()`);

  check('catatan tersimpan di chrome.storage.local', stored.notes >= 1, `${stored.notes} catatan`);
  check('isi catatan benar', stored.text.includes('Catatan uji e2e'), JSON.stringify(stored.text));

  // 4b. Muat ulang panel: catatan harus tetap ada dari storage.
  await panel.evalInPage('(() => { location.reload(); return true; })()');
  await sleep(2600);
  panel.close();
  panel = await attachPanel();
  await waitFor(readPanel, (state) => Boolean(state.title), 15000);
  await clickTab('Catatan');
  await waitFor(readPanel, (state) => state.noteValues.includes('Catatan uji e2e'), 10000);
  const afterReload = await readPanel();
  check(
    'catatan bertahan setelah Side Panel dimuat ulang',
    afterReload.noteValues.includes('Catatan uji e2e'),
    `${afterReload.noteValues.length} catatan di UI`,
  );

  // 5. Navigasi SPA ke video B: transkrip & catatan harus berganti tanpa reload.
  await video.evalInPage('(() => { location.href = "https://www.youtube.com/watch?v=' + VIDEO_B + '"; return true; })()');

  panelState = await waitFor(readPanel, (state) => (state.title ?? '').toLowerCase().includes('me at the zoo'), 20000);
  await clickTab('Transkrip');
  panelState = await waitFor(readPanel, (state) => state.transcriptRows >= 2, 20000);

  check(
    'SPA: judul berganti ke video B',
    (panelState.title ?? '').toLowerCase().includes('me at the zoo'),
    panelState.title ?? '(kosong)',
  );
  check('SPA: transkrip video B dimuat', panelState.transcriptRows >= 2, `${panelState.transcriptRows} baris`);
  check(
    'SPA: catatan video A tidak bocor ke video B',
    !panelState.bodyText.includes('Catatan uji e2e'),
    panelState.bodyText.includes('Catatan uji e2e') ? 'masih muncul' : 'bersih',
  );

  // 6. Kembali ke video A: catatan lama harus muncul lagi.
  await video.evalInPage('(() => { location.href = "https://www.youtube.com/watch?v=' + VIDEO_A + '"; return true; })()');

  const badge = await waitFor(
    readPanel,
    (state) => (state.title ?? '').toLowerCase().includes('rick astley') && /Catatan\(\d+\)/.test(state.tabs),
    20000,
  );
  check('catatan video A kembali (badge tab)', /Catatan\(\d+\)/.test(badge.tabs), badge.tabs);

  await waitFor(readPanel, (state) => state.transcriptRows >= 10, 20000);
  await clickTab('Catatan');
  const returned = await waitFor(readPanel, (state) => state.noteValues.includes('Catatan uji e2e'), 10000);

  panelState = returned;
  check('catatan video A kembali setelah navigasi balik', panelState.noteValues.includes('Catatan uji e2e'));

  // 7. Ekspor Markdown menghasilkan konten valid.
  await clickTab('Ekspor');
  await sleep(300);
  const exportUi = await readPanel();
  check(
    'tab ekspor siap dengan 3+ opsi unduh',
    ['Unduh .md', 'Salin Markdown', 'Unduh .txt', 'Backup JSON'].every((label) =>
      exportUi.bodyText.includes(label),
    ),
    exportUi.bodyText.replace(/\s+/g, ' ').slice(0, 90),
  );

  panel.close();
  video.close();
}

await main();

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} lulus`);
if (failed.length > 0) process.exitCode = 1;
