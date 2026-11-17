// Viewer calibration for the controlled latency benchmark. Free to run; makes no cloud calls itself.
//
// The first paid attempt located the stream by searching the WHOLE viewer screenshot for four colored
// corner squares and assumed the remote page was exactly 1280×800. Nothing checked that assumption,
// the viewer's own UI (tabs/toolbar) shared the search area, and when it failed nothing recorded why.
//
// This module calibrates from observable signals first and uses pixels only to VERIFY:
//   1. Remote ground truth over CDP (read-only): the controlled page's real viewport, visibility and
//      marker geometry, plus the page's own record of when each passive ticker value was painted.
//   2. Viewer DOM (read-only): the provider frame's stream element (video/canvas/img), its on-screen
//      box and intrinsic size; and passive counts of viewer WebSocket messages.
//   3. Candidate mappings (stream element + remote aspect ratio, intrinsic aspect, fill; colored anchors
//      only as a fallback) are accepted ONLY if the black/white ticker decoded from the client stream
//      matches the remote page's own ticker history in order and in time.
// Every failure is classified (see classifyCalibration) and its milestones are kept.
import { pixels, anchors, frameDiagnostics, containRect, mapFromRect, matchTicks, point, bits, classifyCalibration } from './latency-tools.mjs';

const now = () => performance.now();
const toEpoch = t => performance.timeOrigin + t;
const sleep = ms => new Promise(r => setTimeout(r, ms));
export const isProviderHost = host => /^([a-z0-9-]+\.)*browser-use\.com$/.test(host ?? '');
const hostOf = url => { try { return new URL(url).hostname; } catch { return null; } };
/** Provider socket hosts embed the browser session ID (e.g. <id>.cdp.browser-use.com): never record it. */
export const safeHost = host => String(host ?? '').replace(/^[^.]*[0-9a-f]{8}[^.]*\./i, '<id>.').slice(0, 120);

/** Read-only facts about the controlled remote page. No input, no DOM change. */
export async function remoteSnapshot(remotePage) {
  return remotePage.evaluate(() => {
    const box = e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
    const center = s => { const r = box(document.querySelector(s)); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
    // Every marker the benchmark depends on must be fully inside the visible viewport and not covered.
    // Anchors are non-interactive overlays, so they are checked for position only.
    const inside = r => r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    const uncovered = (e, r) => { const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return Boolean(t) && (t === e || e.contains(t)); };
    const required = [
      ...[...document.querySelectorAll('.anchor')].map((e, i) => ['anchor' + i, e, false]),
      ...[...document.querySelectorAll('#sequence i')].map((e, i) => ['sequence' + i, e, true]),
      ...[...document.querySelectorAll('#ticker i')].map((e, i) => ['ticker' + i, e, true]),
      ['click', document.querySelector('#click'), true], ['typing', document.querySelector('#typing'), true]];
    const failed = required.filter(([, e, hit]) => { const r = e?.getBoundingClientRect(); return !r || !inside(r) || (hit && !uncovered(e, r)); }).map(([n]) => n);
    // Scrolling needs only its target point (the box's center) to be visible and hit-testable.
    const sb = document.querySelector('#scroll'), sr = sb?.getBoundingClientRect();
    const sx = sr ? sr.left + sr.width / 2 : -1, sy = sr ? sr.top + sr.height / 2 : -1, st = sr ? document.elementFromPoint(sx, sy) : null;
    if (!sr || sx < 0 || sy < 0 || sx > innerWidth || sy > innerHeight || !st || !(st === sb || sb.contains(st))) failed.push('scroll');
    const counts = { anchors: document.querySelectorAll('.anchor').length, sequence: document.querySelectorAll('#sequence i').length, ticker: document.querySelectorAll('#ticker i').length };
    if (counts.anchors !== 4 || counts.sequence !== 12 || counts.ticker !== 8) failed.push('marker_count');
    return {
      markerVisibility: { ok: failed.length === 0, failed: failed.slice(0, 30) },
      viewport: { width: innerWidth, height: innerHeight }, devicePixelRatio, screen: { width: screen.width, height: screen.height },
      visibilityState: document.visibilityState, hasFocus: document.hasFocus(),
      markerPresent: Boolean(document.getElementById('pilot-marker')), tickerHistory: Array.isArray(window.__ticks),
      geometry: { click: center('#click'), typing: center('#typing'), scroll: center('#scroll'),
        sequence: [...document.querySelectorAll('#sequence i')].map(box), ticker: [...document.querySelectorAll('#ticker i')].map(box) },
    };
  });
}
export const remoteTicks = remotePage => remotePage.evaluate(() => (window.__ticks ?? []).slice());

/**
 * Passive observation of one viewer page, attached BEFORE it navigates. Records only counts, sizes,
 * status codes, timings and host names. Never URLs, query strings, payloads or headers.
 * `external` supplies counts for a mocked transport that never reaches the network.
 */
export function observeViewer(page, { isViewerHost = isProviderHost, external = null } = {}) {
  const t0 = now();
  const o = { documentLoaded: false, httpStatus: null, documentMs: null, navigationError: null,
    sockets: 0, firstSocketMs: null, socketMessages: 0, socketBytes: 0, firstSocketMessageMs: null, socketHosts: [], otherSocketHosts: [] };
  page.on('response', r => {
    const req = r.request();
    if (req.resourceType() !== 'document' || !isViewerHost(hostOf(r.url())) || (r.status() >= 300 && r.status() < 400)) return;
    if (o.httpStatus === null) { o.httpStatus = r.status(); o.documentMs = now() - t0; }
  });
  page.on('requestfailed', req => {
    if (req.resourceType() === 'document' && isViewerHost(hostOf(req.url())) && o.httpStatus === null) o.navigationError = 'document_request_failed';
  });
  page.on('websocket', ws => {
    const host = hostOf(ws.url());
    if (!isViewerHost(host)) { if (host && !o.otherSocketHosts.includes(safeHost(host))) o.otherSocketHosts.push(safeHost(host)); return; }
    o.sockets++; o.firstSocketMs ??= now() - t0; if (!o.socketHosts.includes(safeHost(host))) o.socketHosts.push(safeHost(host));
    ws.on('framereceived', f => { o.socketMessages++; o.socketBytes += typeof f.payload === 'string' ? f.payload.length : f.payload.byteLength; o.firstSocketMessageMs ??= now() - t0; });
  });
  // A mocked transport's counters are cumulative across viewers: count only what arrived after this viewer opened.
  const base = external?.() ?? null;
  o.snapshot = () => {
    const x = external?.() ?? null;
    return { ...o, snapshot: undefined, markLoaded: undefined, socketMessages: o.socketMessages + Math.max(0, (x?.messages ?? 0) - (base?.messages ?? 0)),
      firstSocketMessageMs: o.firstSocketMessageMs ?? (x?.firstAt != null && x.firstAt >= t0 ? x.firstAt - t0 : null) };
  };
  o.markLoaded = () => { o.documentLoaded = true; o.domContentLoadedMs = now() - t0; };
  return o;
}

/** Stream-element candidates in provider frames only (never the Applyra page's own images). */
async function streamElements(page, clip, isViewerHost) {
  const found = [];
  for (const frame of page.frames()) {
    if (!isViewerHost(hostOf(frame.url()))) continue;
    const handles = (await frame.$$('video, canvas, img').catch(() => [])).slice(0, 20);
    for (const h of handles) {
      const box = await h.boundingBox().catch(() => null);
      if (!box || box.width * box.height < .05 * clip.width * clip.height) continue;
      const info = await h.evaluate(e => ({ tag: e.tagName.toLowerCase(),
        width: e.videoWidth ?? e.naturalWidth ?? e.width ?? 0, height: e.videoHeight ?? e.naturalHeight ?? e.height ?? 0,
        readyState: e.readyState ?? null, objectFit: getComputedStyle(e).objectFit })).catch(() => null);
      if (info) found.push({ ...info, box });
    }
    for (const h of handles) h.dispose().catch(() => {});
  }
  return found.sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height).slice(0, 3);
}
function hypotheses(elements, viewport) {
  const list = [];
  for (const [i, e] of elements.entries()) {
    list.push({ method: `dom:${e.tag}:${i}:remote-aspect-contain`, map: mapFromRect(containRect(e.box, viewport), viewport), region: e.box });
    if (e.width > 0 && e.height > 0 && Math.abs(e.width / e.height - viewport.width / viewport.height) > .01)
      list.push({ method: `dom:${e.tag}:${i}:intrinsic-contain`, map: mapFromRect(containRect(e.box, e), viewport), region: e.box });
    list.push({ method: `dom:${e.tag}:${i}:fill`, map: mapFromRect(e.box, viewport), region: e.box });
  }
  return list;
}
async function capture(page, clip) {
  const start = now(), png = await page.screenshot({ clip, timeout: 4000, animations: 'allow' }), end = now();
  return { start, end, raw: await pixels(png) };
}
/** Pixels whose value changed by more than 24 levels between two captures (small markers count too). */
export function changedPixels(a, b) {
  if (!a || !b || a.info.width !== b.info.width || a.info.height !== b.info.height) return 0;
  let n = 0; const x = a.data, y = b.data;
  for (let i = 0; i < x.length; i += a.info.channels) if (Math.abs(x[i] - y[i]) > 24 || Math.abs(x[i + 1] - y[i + 1]) > 24 || Math.abs(x[i + 2] - y[i + 2]) > 24) n++;
  return n;
}
const tickerCenters = (map, geometry, clip) => geometry.ticker.map(r => { const p = point(map, { x: r.x + r.width / 2, y: r.y + r.height / 2 }); return { x: p.x - clip.x, y: p.y - clip.y }; });

/**
 * Calibrate one viewer. `clip` is the viewer area in page coordinates; `offsetMs` is remote clock minus
 * local clock (from minimum-RTT samples). Returns { verified, classification, map (page coordinates),
 * method, ticker lag bounds, diagnostics }. Never throws for a calibration failure.
 */
export async function calibrate({ page, clip, remotePage, remote, offsetMs, observer, timeoutMs = 20000, deadline = Infinity,
  aborted = () => false, isViewerHost = isProviderHost, rounds: needed = 8 }) {
  const t0 = now(), history = [];
  // A viewer whose document never loaded cannot stream: classify at once instead of waiting out the window.
  if (observer && (!observer.documentLoaded || observer.httpStatus >= 400)) timeoutMs = 0;
  // Markers outside the remote viewport can never be streamed: stop at once, before any wait.
  if (remote.markerVisibility && !remote.markerVisibility.ok) timeoutMs = 0;
  const d = { remote: { viewport: remote.viewport, devicePixelRatio: remote.devicePixelRatio, screen: remote.screen, visibilityState: remote.visibilityState, hasFocus: remote.hasFocus,
      markerVisibility: remote.markerVisibility },
    stream: { elements: [], elementsWithContent: 0 }, visual: { captures: 0, changes: 0, firstVisualChangeMs: null, updateIntervalsMs: [], anchorsVisibleMax: 0, bestDecoded: 0, bestDistinct: 0, lastFrame: null },
    attempts: 0, verified: false };
  let previous = null, result = null, lastChange = null;
  while (!result && now() - t0 < timeoutMs && now() < deadline && !aborted()) {
    const elements = await streamElements(page, clip, isViewerHost).catch(() => []);
    d.stream.elements = elements.map(e => ({ tag: e.tag, box: { width: Math.round(e.box.width), height: Math.round(e.box.height) }, intrinsic: { width: e.width, height: e.height }, readyState: e.readyState, objectFit: e.objectFit }));
    // Only elements that prove decoded content: a playing video or a loaded image. A canvas's size says nothing.
    d.stream.elementsWithContent = Math.max(d.stream.elementsWithContent, elements.filter(e => (e.tag === 'video' && e.readyState >= 2) || (e.tag === 'img' && e.width > 0)).length);
    let frame;
    try { frame = await capture(page, clip); } catch { await sleep(100); continue; }
    d.visual.captures++;
    if (previous && changedPixels(previous, frame.raw) > 20) {
      d.visual.changes++; d.visual.firstVisualChangeMs ??= frame.end - t0;
      if (lastChange !== null) d.visual.updateIntervalsMs.push(frame.end - lastChange); lastChange = frame.end;
    }
    previous = frame.raw;
    const diag = frameDiagnostics(frame.raw); d.visual.lastFrame = diag; d.visual.anchorsVisibleMax = Math.max(d.visual.anchorsVisibleMax, diag.anchorsVisible);
    history.push({ ...frame, elements }); if (history.length > needed) history.shift();
    if (history.length >= needed) {
      d.attempts++;
      const candidates = hypotheses(elements, remote.viewport);
      // Fallback only: colored anchors, using the MEASURED remote viewport and restricted to each stream element.
      for (const region of [...elements.map(e => ({ x: e.box.x - clip.x, y: e.box.y - clip.y, width: e.box.width, height: e.box.height })), null]) {
        const a = anchors(frame.raw, remote.viewport, region);
        if (a) candidates.push({ method: region ? 'anchors:stream-element' : 'anchors:whole-viewer', map: { ...a, x: a.x + clip.x, y: a.y + clip.y } });
      }
      const ticks = await remoteTicks(remotePage).catch(() => []);
      for (const c of candidates) {
        const centers = tickerCenters(c.map, remote.geometry, clip);
        const decoded = history.map(h => ({ value: bits(h.raw, centers), at: toEpoch((h.start + h.end) / 2) + offsetMs }));
        const m = matchTicks(decoded, ticks);
        d.visual.bestDecoded = Math.max(d.visual.bestDecoded, m.decoded);
        d.visual.bestDistinct = Math.max(d.visual.bestDistinct, new Set(decoded.map(v => v.value).filter(Number.isInteger)).size);
        if (m.ok) { result = { method: c.method, map: c.map, tickerLagUpperMs: m.lagUpperMs, tickerLagLowerMs: m.lagLowerMs, matched: m.matched }; break; }
      }
    }
    if (!result) await sleep(100);
  }
  d.verified = Boolean(result);
  const iv = d.visual.updateIntervalsMs.sort((a, b) => a - b);
  d.visual.updateInterval = iv.length ? { n: iv.length, medianMs: Math.round(iv[Math.floor((iv.length - 1) / 2)]), maxMs: Math.round(iv.at(-1)) } : null;
  delete d.visual.updateIntervalsMs;
  d.viewer = observer?.snapshot() ?? null;
  d.calibrationMs = now() - t0;
  d.visual.changesPerSecond = d.calibrationMs > 0 ? +(d.visual.changes / (d.calibrationMs / 1000)).toFixed(2) : 0;
  d.captureMs = history.length ? Math.round(history.reduce((n, h) => n + h.end - h.start, 0) / history.length) : null;
  d.classification = classifyCalibration(d);
  history.length = 0;
  return { verified: d.verified, classification: d.classification, ...(result ?? {}), diagnostics: d };
}
