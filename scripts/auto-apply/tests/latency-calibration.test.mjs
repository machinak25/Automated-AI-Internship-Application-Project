// FREE: local Chrome only. A local "remote" browser serves the synthetic probe; a mocked provider viewer
// streams it as JPEG screencast frames into a canvas/img. No cloud, credentials, Supabase or network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { calibrate, observeViewer, remoteSnapshot, isProviderHost } from '../latency-calibration.mjs';
import { mockViewer } from '../latency-mock-viewer.mjs';
import { anchors, pixels, point, bits, matchTicks, classifyCalibration, containRect, ASSUMED_VIEWPORT_OF_FIRST_ATTEMPT } from '../latency-tools.mjs';

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const skip = !existsSync(CHROME);
const origin = 'https://latency.applyra-test.invalid', path = '/synthetic-form', viewerUrl = 'https://live.browser-use.com/synthetic-free';
const html = await readFile(new URL('./cloud-latency-probe.html', import.meta.url), 'utf8');
const epoch = () => performance.timeOrigin + performance.now();
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function offset(page) {
  let best = null;
  for (let i = 0; i < 5; i++) { const a = epoch(), r = await page.evaluate(() => performance.timeOrigin + performance.now()), b = epoch(); if (!best || b - a < best.rtt) best = { rtt: b - a, offsetMs: r - (a + b) / 2 }; }
  return best.offsetMs;
}
// Default = what the provider actually served in the second paid attempt.
const OBSERVED = { remoteViewport: { width: 1280, height: 588 }, devicePixelRatio: 2 };
async function world(t, { remoteViewport = OBSERVED.remoteViewport, devicePixelRatio = OBSERVED.devicePixelRatio } = {}) {
  const remoteBrowser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--disable-background-networking'] });
  const clientBrowser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--disable-background-networking'] });
  t.after(async () => { await clientBrowser.close().catch(() => {}); await remoteBrowser.close().catch(() => {}); });
  const remoteContext = await remoteBrowser.newContext({ viewport: remoteViewport, deviceScaleFactor: devicePixelRatio });
  await remoteContext.route('**/*', r => new URL(r.request().url()).origin === origin ? r.fulfill({ status: 200, contentType: 'text/html', body: html }) : r.abort());
  const remotePage = await remoteContext.newPage(); await remotePage.goto(origin + path);
  const decoyPage = await (await remoteBrowser.newContext({ viewport: remoteViewport })).newPage();
  await decoyPage.setContent('<body style="margin:0;background:#777"><p style="font:40px system-ui;color:#999">Another tab</p></body>');
  async function viewer(scenario, options = {}) {
    const mock = mockViewer({ remotePage, decoyPage, scenario, ...options });
    const context = await clientBrowser.newContext({ viewport: { width: 1056, height: 748 }, deviceScaleFactor: 1 });
    await context.route('**/*', r => isProviderHost(new URL(r.request().url()).hostname) ? mock.fulfill(r) : r.abort());
    await context.routeWebSocket(/.*/, ws => isProviderHost(new URL(ws.url()).hostname) ? mock.socket(ws) : ws.close());
    const page = await context.newPage(), observer = observeViewer(page, { external: mock.stats });
    await page.goto(viewerUrl, { waitUntil: 'domcontentloaded' }).then(() => observer.markLoaded(), () => {});
    return { page, observer, mock, context };
  }
  return { remotePage, viewer, remote: await remoteSnapshot(remotePage), offsetMs: await offset(remotePage), snapshot: () => remoteSnapshot(remotePage) };
}
const clip = { x: 0, y: 0, width: 1056, height: 748 };

test('FREE observed provider configuration (1280×588 at scale 2): markers visible, first attempt\'s decoder fails, new method verifies against remote ground truth', { skip, timeout: 90000 }, async t => {
  const w = await world(t);
  assert.deepEqual(w.remote.viewport, { width: 1280, height: 588 }, 'remote viewport is measured, not assumed');
  assert.equal(w.remote.devicePixelRatio, 2);
  assert.deepEqual(w.remote.markerVisibility, { ok: true, failed: [] }, 'every calibration marker is inside the visible remote viewport');
  for (const scenario of ['canvas', 'img']) {
    const { page, observer, context } = await w.viewer(scenario);
    const result = await calibrate({ page, clip, remotePage: w.remotePage, remote: w.remote, offsetMs: w.offsetMs, observer, timeoutMs: 15000 });
    assert.equal(result.classification, 'calibrated', `${scenario}: ${JSON.stringify(result.diagnostics.visual)}`);
    assert.match(result.method, new RegExp(`^dom:${scenario}:`), 'geometry came from the viewer DOM, verified by the ticker');
    assert.ok(result.diagnostics.viewer.socketMessages > 0 && result.diagnostics.viewer.httpStatus === 200);
    assert.ok(result.tickerLagUpperMs.n >= 4, 'passive remote-paint → client-visible delay bounds are reported');
    // The first attempt's decoder, on the same real JPEG frame, with its hard-coded 1280×800 assumption.
    const raw = await pixels(await page.screenshot({ clip }));
    assert.equal(anchors(raw, ASSUMED_VIEWPORT_OF_FIRST_ATTEMPT), null, 'the first attempt\'s assumption can never calibrate this viewer');
    if (scenario === 'canvas') {
      // Input round trip through the mocked transport: viewer click → remote event → visible marker change.
      const input = await context.newCDPSession(page);
      const p = point(result.map, w.remote.geometry.click), before = await w.remotePage.evaluate(() => window.__sequence);
      await input.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1 });
      await input.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', buttons: 0, clickCount: 1 });
      let remoteSeq = before; for (let i = 0; i < 40 && remoteSeq === before; i++) { await sleep(50); remoteSeq = await w.remotePage.evaluate(() => window.__sequence); }
      assert.equal(remoteSeq, before + 1, 'the remote page received exactly one click');
      const centers = w.remote.geometry.sequence.map(r => point(result.map, { x: r.x + r.width / 2, y: r.y + r.height / 2 }));
      let seen = null; for (let i = 0; i < 40 && seen !== remoteSeq; i++) { seen = bits(await pixels(await page.screenshot({ clip })), centers); if (seen !== remoteSeq) await sleep(50); }
      assert.equal(seen, remoteSeq, 'the streamed marker shows the same sequence number the remote page recorded');
    }
    await context.close();
  }
});

test('FREE failure modes are told apart: viewer load failure, no stream, stream showing another tab', { skip, timeout: 90000 }, async t => {
  const w = await world(t);
  for (const [scenario, expected] of [['http_500', 'viewer_load_failed'], ['no_stream', 'viewer_stream_not_connected'], ['wrong_tab', 'stream_not_showing_target']]) {
    const { page, observer, context } = await w.viewer(scenario);
    const result = await calibrate({ page, clip, remotePage: w.remotePage, remote: w.remote, offsetMs: w.offsetMs, observer, timeoutMs: 5000 });
    assert.equal(result.verified, false);
    assert.equal(result.classification, expected, `${scenario}: ${JSON.stringify({ viewer: result.diagnostics.viewer, stream: result.diagnostics.stream, visual: result.diagnostics.visual })}`);
    const text = JSON.stringify(result.diagnostics);
    assert.ok(!/https?:\/\//.test(text), 'diagnostics contain no URLs');
    await context.close();
  }
});

test('ticker verification rejects random, constant, out-of-order and stale values; accepts a real sequence', () => {
  const history = Array.from({ length: 80 }, (_, i) => ({ tick: i + 1, at: 10000 + i * 100 }));
  const at = i => 10000 + i * 100 + 180; // seen ~180 ms after paint
  assert.equal(matchTicks([20, 21, 23, 24, 26].map(v => ({ value: v, at: at(v - 1) })), history).ok, true);
  assert.equal(matchTicks(Array(8).fill(0).map((v, i) => ({ value: v, at: at(30 + i) })), history).ok, false, 'a uniform area decodes to a constant');
  assert.equal(matchTicks([60, 40, 20, 10, 5].map((v, i) => ({ value: v, at: at(60 + i) })), history).ok, false, 'out of order');
  assert.equal(matchTicks([20, 40, 60, 80, 99].map((v, i) => ({ value: v, at: at(20 + i) })), history).ok, false, 'tick steps inconsistent with elapsed time');
  const lagging = matchTicks([3, 4, 5, 6, 7].map((v, i) => ({ value: v, at: at(70 + i) })), history);
  assert.equal(lagging.ok, true, 'a consistently delayed stream still calibrates');
  assert.ok(lagging.lagUpperMs.medianMs > 6500, 'and its large delay is reported, not hidden');
  let accepted = 0; for (let n = 0; n < 500; n++) { const s = 30 + (n % 40); if (matchTicks(Array.from({ length: 8 }, (_, i) => ({ value: Math.floor(Math.random() * 256), at: at(s + i) })), history).ok) accepted++; }
  assert.ok(accepted <= 2, `random values almost never verify (${accepted}/500)`);
});

test('classification is driven by observable milestones, in order', () => {
  const ok = { viewer: { documentLoaded: true, httpStatus: 200, socketMessages: 5 }, remote: { visibilityState: 'visible' }, stream: { elementsWithContent: 1 }, visual: { changes: 3, bestDistinct: 5, anchorsVisibleMax: 0 } };
  assert.equal(classifyCalibration({ ...ok, verified: true }), 'calibrated');
  assert.equal(classifyCalibration({ ...ok, viewer: { documentLoaded: false } }), 'viewer_load_failed');
  assert.equal(classifyCalibration({ ...ok, viewer: { documentLoaded: true, httpStatus: 403 } }), 'viewer_load_failed');
  assert.equal(classifyCalibration({ ...ok, remote: { visibilityState: 'hidden' } }), 'remote_target_not_visible');
  assert.equal(classifyCalibration({ ...ok, viewer: { documentLoaded: true, httpStatus: 200, socketMessages: 0 }, stream: { elementsWithContent: 0 }, visual: { changes: 0 } }), 'viewer_stream_not_connected');
  assert.equal(classifyCalibration({ ...ok, visual: { changes: 4, bestDistinct: 1, anchorsVisibleMax: 0 } }), 'stream_not_showing_target');
  assert.equal(classifyCalibration({ ...ok, remote: { visibilityState: 'visible', markerVisibility: { ok: false, failed: ['ticker0'] } } }), 'probe_markers_outside_remote_viewport');
  // The second paid attempt's numbers: form shown (4 anchors), 4 changes in 88 captures.
  assert.equal(classifyCalibration({ ...ok, visual: { captures: 88, changes: 4, bestDistinct: 1, anchorsVisibleMax: 4 } }), 'stream_not_updating');
  assert.equal(classifyCalibration(ok), 'calibration_measurement_failed');
  assert.deepEqual(containRect({ x: 0, y: 38, width: 1056, height: 710 }, { width: 1280, height: 713 }).width, 1056);
});

test('a paid invocation refuses mock-only options before reading any file or contacting anything', async () => {
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync, rmSync } = await import('node:fs');
  // Run from an empty directory: even if the guard were missing, the runner could not load its plan or credentials.
  const dir = mkdtempSync('/private/tmp/applyra-latency-option-guard-');
  try {
    for (const option of ['--mock-scenario=canvas', '--mock-remote-viewport=1280x713', '--mock-remote-dpr=2', '--samples=3']) {
      const r = spawnSync(process.execPath, [new URL('../run-latency-benchmark.mjs', import.meta.url).pathname, '--approval=/nonexistent-approval.json', option], { cwd: dir, encoding: 'utf8', timeout: 20000 });
      assert.notEqual(r.status, 0);
      assert.match(r.stderr, /Mock options are only valid with --dry-run/);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('FREE smaller remote viewports still calibrate (markers in the fixed top strip)', { skip, timeout: 120000 }, async t => {
  for (const [width, height, devicePixelRatio] of [[1280, 400, 2], [1024, 360, 1], [800, 320, 1], [640, 300, 1]]) {
    const w = await world(t, { remoteViewport: { width, height }, devicePixelRatio });
    assert.equal(w.remote.markerVisibility.ok, true, `${width}×${height}: ${w.remote.markerVisibility.failed}`);
    const { page, observer, context } = await w.viewer('img');
    const result = await calibrate({ page, clip, remotePage: w.remotePage, remote: w.remote, offsetMs: w.offsetMs, observer, timeoutMs: 15000 });
    assert.equal(result.classification, 'calibrated', `${width}×${height}@${devicePixelRatio}`);
    await context.close();
  }
});

test('FREE pre-check: markers off-screen or covered are reported immediately, before any stream wait', { skip, timeout: 60000 }, async t => {
  // Too small for the probe: the scroll target point falls outside the viewport.
  const small = await world(t, { remoteViewport: { width: 1280, height: 200 }, devicePixelRatio: 2 });
  assert.equal(small.remote.markerVisibility.ok, false);
  assert.ok(small.remote.markerVisibility.failed.includes('scroll'), JSON.stringify(small.remote.markerVisibility));
  const { page, observer } = await small.viewer('img');
  const result = await calibrate({ page, clip, remotePage: small.remotePage, remote: small.remote, offsetMs: small.offsetMs, observer, timeoutMs: 15000 });
  assert.equal(result.classification, 'probe_markers_outside_remote_viewport');
  assert.ok(result.diagnostics.calibrationMs < 1000, 'no time is spent waiting on a stream that cannot show the markers');
  // The second paid attempt's situation: the liveness ticker below the visible area.
  const w = await world(t);
  await w.remotePage.addStyleTag({ content: '#strip{top:auto;bottom:-80px}' });
  const moved = await w.snapshot();
  assert.equal(moved.markerVisibility.ok, false);
  assert.ok(moved.markerVisibility.failed.some(n => n.startsWith('ticker')) && moved.markerVisibility.failed.some(n => n.startsWith('sequence')));
  // Covered markers are caught too, not just off-screen ones.
  await w.remotePage.addStyleTag({ content: '#strip{top:0;bottom:auto}' });
  await w.remotePage.evaluate(() => { const c = document.createElement('div'); c.style.cssText = 'position:fixed;top:0;left:0;width:600px;height:60px;background:#fff;z-index:9'; document.body.appendChild(c); });
  assert.ok((await w.snapshot()).markerVisibility.failed.includes('ticker0'));
});

test('FREE stream behaviour is told apart from calibration: frozen stream vs slow-but-working stream', { skip, timeout: 90000 }, async t => {
  const w = await world(t);
  const frozen = await w.viewer('frozen');
  const f = await calibrate({ page: frozen.page, clip, remotePage: w.remotePage, remote: w.remote, offsetMs: w.offsetMs, observer: frozen.observer, timeoutMs: 6000 });
  assert.equal(f.classification, 'stream_not_updating', JSON.stringify(f.diagnostics.visual));
  assert.ok(f.diagnostics.visual.anchorsVisibleMax === 4, 'the form was shown, so this is a stream problem, not a missing target');
  await frozen.context.close();
  // A 600 ms frame delay is real (simulated) streaming latency: calibration must pass and REPORT it.
  const slow = await w.viewer('img', { frameDelayMs: 600 });
  const s = await calibrate({ page: slow.page, clip, remotePage: w.remotePage, remote: w.remote, offsetMs: w.offsetMs, observer: slow.observer, timeoutMs: 15000 });
  assert.equal(s.classification, 'calibrated');
  assert.ok(s.tickerLagUpperMs.medianMs >= 550 && s.tickerLagUpperMs.medianMs < 1500, `lag reported: ${JSON.stringify(s.tickerLagUpperMs)}`);
  assert.ok(s.diagnostics.visual.changesPerSecond >= 3, 'moving markers are detected as stream updates');
  await slow.context.close();
});
