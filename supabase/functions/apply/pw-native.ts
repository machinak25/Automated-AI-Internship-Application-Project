// Playwright's bundled `ws` client needs Node HTTP features the Edge runtime lacks; replace only its
// CDP transport with the runtime's native WebSocket. Everything else is unmodified Playwright.
import "npm:playwright-core@1.65.1/lib/bootstrap";
import core from "npm:playwright-core@1.65.1/lib/coreBundle";
import type { BrowserType } from 'playwright-core';
type Msg = Record<string, unknown>;
class NativeTransport {
  onmessage?: (m: Msg) => void; onclose?: (reason?: string) => void;
  headers: { name: string; value: string }[] = []; wsEndpoint: string; private ws: WebSocket; private done: Promise<void>;
  private constructor(url: string, ws: WebSocket) {
    this.wsEndpoint = url; this.ws = ws;
    this.done = new Promise(resolve => ws.addEventListener("close", ev => { resolve(); this.onclose?.call(null, (ev as CloseEvent).reason); }));
    ws.addEventListener("message", ev => { const data = (ev as MessageEvent).data; queueMicrotask(() => {
      let json: Msg; try { json = JSON.parse(String(data)); } catch { ws.close(); return; }
      try { this.onmessage?.call(null, json); } catch { ws.close(); } }); });
  }
  static connect(_progress: unknown, url: string) {
    if (!/^wss:\/\//.test(url)) throw new Error("only wss CDP endpoints are allowed");
    return new Promise<NativeTransport>((resolve, reject) => {
      const ws = new WebSocket(url); const t = setTimeout(() => { ws.close(); reject(new Error("WebSocket connect timeout")); }, 20000);
      ws.addEventListener("open", () => { clearTimeout(t); resolve(new NativeTransport(url, ws)); }, { once: true });
      ws.addEventListener("error", () => { clearTimeout(t); reject(new Error("WebSocket error")); }, { once: true });
    });
  }
  send(m: Msg) { this.ws.send(JSON.stringify(m)); }
  close() { this.ws.close(); }
  async closeAndWait() { if (this.ws.readyState === WebSocket.CLOSED) return; this.close(); await this.done; }
}
// deno-lint-ignore no-explicit-any
const patched = core as unknown as { server: { WebSocketTransport: { connect: typeof NativeTransport.connect } }; inprocess: { playwright: { chromium: BrowserType } } };
patched.server.WebSocketTransport.connect = NativeTransport.connect;
// deno-lint-ignore no-explicit-any
export const chromium = patched.inprocess.playwright.chromium;

/** Connect to a Browser Use (or any CDP) browser. The CDP URL is a credential: it is never logged. */
export async function connectCdp(cdpUrl: string) {
  let ws = cdpUrl;
  if (/^https:\/\//.test(cdpUrl)) {
    const res = await fetch(new URL('/json/version', cdpUrl), { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error('browser_unreachable');
    ws = (await res.json()).webSocketDebuggerUrl;
  }
  return await chromium.connectOverCDP(ws, { timeout: 20_000 });
}
