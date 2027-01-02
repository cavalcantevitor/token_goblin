#!/usr/bin/env node
/**
 * Automated multi-viewport DOM geometry & overlap auditor for Token Goblin.
 * Serves `dist/` locally and inspects Desktop, Tablet, Foldable, and Mobile
 * viewports via headless Chromium CDP (zero external npm dependencies).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = path.join(ROOT, 'dist');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function findBrowser() {
  for (const bin of ['google-chrome', 'chromium', 'chromium-browser']) {
    try {
      const p = execSync(`which ${bin}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
      if (p) return p;
    } catch {}
  }
  throw new Error('No Chromium/Chrome binary found on PATH');
}

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const full = path.join(DIST_DIR, rel);
      if (!full.startsWith(DIST_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404); res.end('Not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
      fs.createReadStream(full).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDebugger(port) {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(150);
  }
  throw new Error('Timed out waiting for Chromium CDP');
}

class CDP {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.id = 0; this.pending = new Map(); }
  connect() {
    return new Promise((res, rej) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.addEventListener('open', res);
      this.ws.addEventListener('error', rej);
      this.ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.id && this.pending.has(msg.id)) {
          const { res, rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
        }
      });
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result?.value;
  }
  close() { try { this.ws.close(); } catch {} }
}

const CHECK_JS = `(() => {
  const issues = [];
  const rectsOverlap = (a, b, tol = 1) =>
    !(a.right <= b.left + tol || b.right <= a.left + tol || a.bottom <= b.top + tol || b.bottom <= a.top + tol);

  // 1. Page horizontal overflow
  const docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (docOverflow > 1) issues.push({ type: 'page-overflow', overflowPx: docOverflow });

  // 2. Filter chip X overflow
  document.querySelectorAll('.filter-chip').forEach((chip) => {
    const cr = chip.getBoundingClientRect();
    const x = chip.querySelector('.filter-chip-x');
    if (x && cr.height > 0) {
      const xr = x.getBoundingClientRect();
      if (xr.height > cr.height + 2 || xr.top < cr.top - 1 || xr.bottom > cr.bottom + 1) {
        issues.push({ type: 'chip-x-overflow', chipH: Math.round(cr.height), xH: Math.round(xr.height) });
      }
    }
  });

  // 3. Ranking axis tick overlap
  const ticks = [...document.querySelectorAll('.raxis .ticks span')].filter(el => el.getBoundingClientRect().width > 0);
  for (let i = 0; i < ticks.length - 1; i++) {
    if (rectsOverlap(ticks[i].getBoundingClientRect(), ticks[i + 1].getBoundingClientRect(), 0)) {
      issues.push({ type: 'axis-tick-overlap', a: ticks[i].textContent, b: ticks[i + 1].textContent });
    }
  }

  // 4. Closed phone filter sheet must be inert
  const sb = document.getElementById('filterSidebar');
  if (sb && window.innerWidth <= 767 && !sb.classList.contains('is-sheet-open') && !sb.hasAttribute('inert')) {
    issues.push({ type: 'sheet-not-inert' });
  }

  return issues;
})()`;

const SCENARIOS = [
  { name: 'desktop-1440-overview', w: 1440, h: 900, mobile: false, url: '/?lang=en&theme=dark#overview?period=2026-12' },
  { name: 'desktop-1440-compare', w: 1440, h: 900, mobile: false, url: '/?lang=en&theme=dark#compare' },
  { name: 'desktop-1440-sessions', w: 1440, h: 900, mobile: false, url: '/?lang=en&theme=dark#sessions' },
  { name: 'desktop-1440-hermes', w: 1440, h: 900, mobile: false, url: '/?lang=en&theme=dark#hermes' },
  { name: 'tablet-768-overview', w: 768, h: 1024, mobile: true, url: '/?lang=en&theme=dark#overview?period=2026-12' },
  { name: 'tablet-768-hermes', w: 768, h: 1024, mobile: true, url: '/?lang=en&theme=dark#hermes' },
  { name: 'foldable-717-overview', w: 717, h: 841, mobile: true, url: '/?lang=en&theme=dark#overview?period=2026-12' },
  { name: 'mobile-390-overview', w: 390, h: 844, mobile: true, url: '/?lang=en&theme=dark#overview?period=2026-12' },
  { name: 'foldcover-344-overview', w: 344, h: 882, mobile: true, url: '/?lang=en&theme=dark#overview?period=2026-12' },
];

async function main() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    throw new Error('dist/ not found. Run `npm run build` first.');
  }
  const browserBin = findBrowser();
  const { server, port } = await startServer();
  const cdpPort = 9222 + Math.floor(Math.random() * 500);
  const userDataDir = `/tmp/tg-audit-ci-${Date.now()}`;
  const chrome = spawn(browserBin, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${userDataDir}`, 'about:blank',
  ], { stdio: 'ignore' });

  let failures = 0;
  try {
    const wsUrl = await waitForDebugger(cdpPort);
    const cdp = new CDP(wsUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    for (const sc of SCENARIOS) {
      await cdp.send('Page.navigate', { url: 'about:blank' });
      await sleep(100);
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: sc.w, height: sc.h, deviceScaleFactor: 2, mobile: sc.mobile,
      });
      await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}${sc.url}` });
      await sleep(900);
      const issues = await cdp.eval(CHECK_JS);
      if (issues.length) {
        failures += issues.length;
        console.error(`FAIL ${sc.name}:`, JSON.stringify(issues));
      } else {
        console.log(`PASS ${sc.name}`);
      }
    }
    cdp.close();
  } finally {
    chrome.kill('SIGKILL');
    server.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
  if (failures > 0) process.exit(1);
  console.log(`All ${SCENARIOS.length} viewport UI audits passed with 0 layout/overlap issues.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
