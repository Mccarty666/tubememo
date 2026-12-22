/**
 * Muat ulang `dist/` ke instance Chrome CDP (port 9333) memakai
 * `Extensions.loadUnpacked` (Chrome 130+). ID lama di-uninstall dulu.
 *
 * Jalankan: npx tsx scripts/load-ext.mts [extensionIdLama]
 */

const v = (await (await fetch('http://127.0.0.1:9333/json/version')).json()) as {
  webSocketDebuggerUrl: string;
};
const ws = new WebSocket(v.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));

let id = 0;
const pending = new Map<number, (d: unknown) => void>();
ws.addEventListener('message', (e) => {
  const d = JSON.parse(String(e.data)) as { id?: number };
  if (typeof d.id === 'number') {
    pending.get(d.id)?.(d);
    pending.delete(d.id);
  }
});

const send = (method: string, params: Record<string, unknown> = {}): Promise<unknown> =>
  new Promise((res) => {
    const i = ++id;
    pending.set(i, res);
    ws.send(JSON.stringify({ id: i, method, params }));
  });

const oldId = process.argv[2];
const nextId = process.argv[3];
if (oldId) await send('Extensions.uninstall', { id: oldId });

if (nextId) {
  const loaded = (await send('Extensions.loadUnpacked', {
    path: 'C:\\TubeMemo\\dist',
  })) as { result?: { id?: string } };

  console.log(loaded.result?.id ?? JSON.stringify(loaded));
}
ws.close();
