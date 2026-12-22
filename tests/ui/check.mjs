// UI smoke check against a running reencoder (BASE, default the local preview): no page errors,
// the library page fills its tiles and folder cards, the detail dialog opens, the overview draws charts.
// Prints "error: <file>: <why>" lines and exits 1 on any problem.
import { chromium } from 'playwright';
const base = process.env.BASE || 'http://127.0.0.1:18080';
const problems = [];
const b = await chromium.launch();
async function open(path) {
  const p = await b.newPage({ viewport: { width: 1300, height: 900 } });
  p.on('pageerror', e => problems.push(`error: ${path === '/' ? 'app.js/detail.js/progress.js' : 'overview.js'}: ${e.message}`));
  p.on('console', m => { if (m.type() === 'error') problems.push(`error: ${path === '/' ? 'app.js/detail.js' : 'overview.js'}: console: ${m.text().slice(0, 300)}`); });
  p.on('response', r => { if (r.status() >= 400) problems.push(`error: ${path}: ${r.status()} for ${r.url()}`); });
  await p.goto(base + path, { waitUntil: 'load' });
  await p.waitForTimeout(3000);
  return p;
}
const lib = await open('/');
// Taking a series out of the queue only says so when the server did it
if (await lib.locator('#queue [data-do="out"]').count()) {
  await lib.evaluate(() => { const real = window.fetch; window.fetch = (u, o) => (String(u).endsWith('/api/folder') ? Promise.resolve(new Response('{"error":"database is locked"}', { status: 500 })) : real(u, o)); window.__real = real; });
  await lib.locator('#queue [data-do="out"]').first().click();
  await lib.waitForTimeout(400);
  const said = await lib.evaluate(() => { window.fetch = window.__real; return document.body.innerText; });
  if (/is out of the queue/.test(said) || !/still in the queue: database is locked/.test(said)) problems.push('error: queue.js: a removal that failed is not reported');
}
const tileValues = await lib.locator('#tiles .tile-value').allTextContents();
if (tileValues.length !== 4 || tileValues.some(t => !/\d/.test(t))) problems.push(`error: app.js: tiles not filled (${JSON.stringify(tileValues)})`);
const cards = await lib.locator('#folders .folder').count();
if (cards < 1) problems.push('error: app.js: no .folder cards rendered in #folders');
if ((await lib.locator('#libprogress > *').count()) < 1) problems.push('error: progress.js: #libprogress is empty');
const libsApi = await (await fetch(base + '/api/libraries')).json();
await lib.waitForTimeout(11000);  // the library progress redraws every 10 s
const rows = await lib.locator('#libprogress .lp-row:not(.lp-total)').count();
if (rows !== libsApi.length) problems.push(`error: progress.js: #libprogress has ${rows} rows for ${libsApi.length} libraries after a redraw`);
if (/Offline|Connecting/.test(await lib.locator('#runstate').textContent())) problems.push('error: shell.js: #runstate does not show a run state');
// Running jobs move; one that shows no sign of work for minutes, or any while paused, stands still
const moves = await lib.evaluate(() => {
  const job = o => Object.assign({ path: '/x/a.mkv', library: 'x', folder: 'a', phase: 'encoding', percent: 10, fps: 5, eta_s: 60, cpu_pct: 0 }, o);
  const real = Date.now;
  const first = KKShell.quietFor(job());
  Date.now = () => real() + 180000;
  const hung = KKShell.quietFor(job()), working = KKShell.quietFor(job({ cpu_pct: 80 }));
  Date.now = real;
  const st = KKShell.status;
  return { jobs: st.jobs.length, paused: st.paused, cards: document.querySelectorAll('.jobcard.kk-run').length, first, hung, working };
});
if (moves.jobs && !moves.paused && moves.cards !== moves.jobs) problems.push(`error: app.js: ${moves.cards} of ${moves.jobs} running jobs move`);
if (moves.first || moves.working || moves.hung < 120) problems.push(`error: shell.js: quietFor is wrong (${JSON.stringify(moves)})`);
if (cards) {
  await lib.locator('#folders .folder').first().click({ position: { x: 10, y: 10 } });
  await lib.waitForTimeout(1500);
  if (!(await lib.locator('#detail').evaluate(d => d.open))) problems.push('error: detail.js: clicking a folder card does not open #detail');
  else if ((await lib.locator('#detail-body tr').count()) < 2) problems.push('error: detail.js: #detail-body has no file rows');
}
const ov = await open('/overview');
for (const id of ['ch-history', 'ch-libs', 'ch-live']) {
  if ((await ov.locator(`#${id} canvas, #${id} svg`).count()) < 1) problems.push(`error: overview.js: chart #${id} not drawn`);
}
for (const id of ['top-list', 'codec-bars', 'hero-stats']) {
  if ((await ov.locator(`#${id} > *`).count()) < 1) problems.push(`error: overview.js: #${id} is empty`);
}
if (!/\d/.test(await ov.locator('#saved-big').textContent())) problems.push('error: overview.js: #saved-big has no number');
await b.close();
for (const p of [...new Set(problems)]) console.log(p);
process.exit(problems.length ? 1 : 0);
