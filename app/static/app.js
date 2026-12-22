'use strict';
// The library page: totals, library and status filters, the series list with its bulk actions, and what is
// encoding now. Polls /api/status every 2 s and /api/folders + /api/libraries every 10 s.
(function () {
  const { h, bytes, pct, icon, iconBtn, toast, ask, recall, remember, post } = KKUi;
  const $ = id => document.getElementById(id);
  const els = Object.fromEntries(['notice', 'tiles', 'allbar', 'libprogress', 'q', 'sort', 'filter', 'bulkbar', 'folders', 'job-list',
    'sysline', 'parallel', 'space-fill', 'space-text', 'view-grid', 'view-list', 'detail'].map(id => [id, $(id)]));
  const num = x => (x || 0).toLocaleString();
  const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many || one + 's'}`;

  const state = {
    mode: 'stage', paused: false, scanning: false,
    folders: {},            // "library/name" -> object from /api/folders
    libs: [],
    selected: new Set(),    // ticked series
    shown: [],              // keys in the list right now
    cards: new Map(),       // key -> {sig, el}
    keep: null,             // the series last opened stays in the list until the filter changes
    filter: recall('kk-reencoder-filter', 'all'),
    library: recall('kk-reencoder-library', ''),
    sort: recall('kk-reencoder-sort', 'name'),
    view: recall('kk-reencoder-view', 'list'),
  };

  // --- What a series is and which filters it matches ---

  const left = f => (f.pending || 0) + (f.running || 0);
  function stateOf(f) {
    const handled = (f.encoded || 0) + (f.predicted || 0) + (f.staged || 0) + (f.confirmed || 0) + (f.skipped || 0);
    if (f.staged > 0) return 'ready';
    if (f.confirmed > 0) return 'finalize';
    if (f.files > 0 && f.skipped === f.files) return 'skipped';
    if (left(f) === 0 && handled > 0) return 'done';
    return handled > 0 ? 'partial' : 'notstarted';
  }
  // key, label, dot, test. A series can match several: "Failed" lists every series with a failed file, whatever else it has.
  const FILTERS = [
    ['all', 'All', null, () => true],
    ['running', 'Encoding', 'live', f => f.running > 0],
    ['ready', 'Ready to confirm', 'wait', f => f.staged > 0],
    ['finalize', 'Ready to finalize', 'wait', f => f.confirmed > 0],
    ['failed', 'Failed', 'fail', f => f.failed > 0],
    ['todo', 'To do', 'left', f => left(f) > 0],
    ['partial', 'Partly done', 'left', f => stateOf(f) === 'partial'],
    ['done', 'Done', 'done', f => stateOf(f) === 'done'],
    ['skipped', 'Skipped', 'skip', f => f.skipped > 0],
  ];
  const testOf = key => (FILTERS.find(x => x[0] === key) || FILTERS[0])[3];
  if (state.filter === 'notstarted') state.filter = 'todo';
  if (!FILTERS.some(x => x[0] === state.filter)) state.filter = 'all';

  // "Animated/Frozen II (2019)" in library Movies -> title "Frozen II (2019)", tags Movies + Animated
  const SKIP_TAG = new Set(['regular', 'other', 'misc']);
  const titleOf = f => (f.name || '').split('/').pop();
  const tagsOf = f => [f.library, ...(f.name || '').split('/').slice(0, -1).filter(c => !SKIP_TAG.has(c.toLowerCase()))];
  const savedOf = f => (f.original_bytes || 0) - (f.projected_bytes || 0);
  const leftBytes = f => (f.files ? (f.original_bytes || 0) * left(f) / f.files : 0);
  const byName = (a, b) => titleOf(a).localeCompare(titleOf(b), undefined, { sensitivity: 'base' });
  const SORTS = {
    name: ['Name', byName],
    saving: ['Biggest saving', (a, b) => (savedOf(b) - savedOf(a)) || byName(a, b)],
    left: ['Most to do', (a, b) => (leftBytes(b) - leftBytes(a)) || byName(a, b)],
    size: ['Biggest first', (a, b) => (b.original_bytes - a.original_bytes) || byName(a, b)],
  };
  if (!SORTS[state.sort]) state.sort = 'name';

  // --- Polling ---

  async function get(path) {
    try {
      const r = await fetch(path, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) { return null; }  // the header shows Offline
  }

  async function pollStatus() {
    const s = await get('/api/status');
    if (window.KKShell) KKShell.apply(s);
    if (!s) return;
    const modeChanged = state.mode !== s.mode;
    Object.assign(state, { mode: s.mode, paused: s.paused, scanning: !!s.scanning, vmafOn: s.vmaf_on });
    if (modeChanged) renderFolders();  // the Encode buttons depend on the mode
    renderTotals(s.totals);
    renderSpace(s);
    renderSys(s.sys);
    renderJobs(s.jobs);
    els.notice.hidden = !s.blocked;
    els.notice.textContent = s.blocked || '';
    if (document.activeElement !== els.parallel) els.parallel.value = String(s.parallel);
  }

  async function refresh() {
    const [folders, libs] = await Promise.all([get('/api/folders'), get('/api/libraries')]);
    if (folders) state.folders = Object.fromEntries(folders.map(f => [`${f.library}/${f.name}`, f]));
    if (libs) {
      state.libs = libs;
      if (state.library && !libs.some(l => l.library === state.library)) state.library = '';
    }
    renderLibraries();
    renderFolders();
  }

  // --- Totals, space, load, jobs ---

  function renderTotals(t) {
    const orig = t.original_bytes || 0;
    const done = (t.encoded || 0) + (t.confirmed || 0) + (t.staged || 0);
    const est = t.estimated_bytes != null ? t.estimated_bytes : t.projected_bytes;
    const saved = Math.max(0, t.saved_bytes || 0);  // only what Finalize really freed
    const extra = t.extra_bytes || 0;
    const values = [
      [pct(done, t.files), `${num(done)} of ${num(t.files)} files`],
      [bytes(saved), `${pct(saved, orig)} of ${bytes(orig)}`],
      [bytes((t.current_bytes || 0) + extra), extra ? `${bytes(extra)} of it waiting for you` : 'no copies waiting'],
      [bytes(est), `saves about ${bytes(Math.max(0, orig - est))} (${pct(Math.max(0, orig - est), orig)})`],
    ];
    els.tiles.querySelectorAll('.tile').forEach((tile, i) => {
      tile.querySelector('.tile-value').textContent = values[i][0];
      tile.querySelector('.tile-sub').textContent = values[i][1];
    });
  }

  function renderSpace(s) {
    const max = (s.max_staged_gb || 1) * 1024 ** 3;
    els['space-fill'].style.width = Math.min(100, (s.staged_bytes || 0) / max * 100) + '%';
    els['space-text'].textContent = `${bytes(s.staged_bytes)} of ${bytes(max)}`;
  }

  function renderSys(sys) {
    if (!sys) { els.sysline.textContent = ''; return; }
    const parts = [];
    if (typeof sys.cpu_share === 'number') parts.push(`CPU ${Math.round(sys.cpu_share)}% of ${Math.round(sys.cpus)} cores`);
    if (sys.mem_bytes != null && sys.mem_limit != null) parts.push(`${bytes(sys.mem_bytes)} of ${bytes(sys.mem_limit)} memory`);
    const on = { gpu: 'quality scored on the GPU', cpu: 'quality scored on the CPU', checking: 'GPU scoring is checked at the first file' }[state.vmafOn];
    if (on) parts.push(on);
    els.sysline.textContent = parts.join(' · ');
  }

  function renderJobs(jobs) {
    if (!jobs.length) {
      els['job-list'].replaceChildren(h('p', { class: 'idle muted' }, state.paused ? 'Paused' : 'Nothing running'));
      return;
    }
    // update in place, so the bars glide instead of jumping
    const old = new Map([...els['job-list'].children].map(c => [c.dataset.path, c]));
    els['job-list'].replaceChildren(...jobs.map(j => {
      const p = Math.min(100, j.percent || 0);
      const c = old.get(j.path) || h('button', { type: 'button', class: 'jobcard kk-tile', data: { path: j.path }, title: 'Open this series', onclick: () => openSeries(`${j.library}/${j.folder}`) },
        h('span', { class: 'job-head' }, h('i', { class: 'kk-spin', 'aria-hidden': 'true' }), h('strong', null, titleOf({ name: j.folder })), h('b', { class: 'job-pct' })),
        h('span', { class: 'job-file muted' }, j.path.split('/').pop()),
        h('span', { class: 'bar' }, h('span', { class: 'fill' })),
        h('span', { class: 'job-info muted' }));
      const quiet = state.paused ? 0 : KKShell.quietFor(j);
      const moving = !state.paused && !quiet;
      c.classList.toggle('kk-run', moving);
      c.classList.toggle('stuck', !!quiet);
      c.querySelector('.fill').classList.toggle('kk-flow', moving);
      c.querySelector('.job-pct').textContent = Math.round(p) + '%';
      c.querySelector('.fill').style.width = p + '%';
      const info = [state.paused ? `paused (${j.phase})` : j.phase];
      if (quiet) info.push(`no progress for ${Math.floor(quiet / 60)} min`);
      else if (!state.paused && j.fps > 0) info.push(Math.round(j.fps) + ' fps');
      if (j.eta_s > 0) info.push(Math.ceil(j.eta_s / 60) + ' min left');
      c.querySelector('.job-info').textContent = info.join(' · ');
      const use = [];
      if (typeof j.cpu_pct === 'number') use.push((j.cpu_pct / 100).toFixed(1) + ' CPU cores');
      if (j.rss_bytes) use.push(bytes(j.rss_bytes));
      c.querySelector('.job-info').title = use.join(' · ');
      return c;
    }));
  }

  // --- Filters ---

  function setFilter(key) {
    state.filter = key;
    state.keep = null;
    remember('kk-reencoder-filter', key);
    renderFolders();
  }
  function setLibrary(lib) {
    state.library = lib === state.library ? '' : lib;
    state.keep = null;
    remember('kk-reencoder-library', state.library);
    renderLibraries();
    renderFolders();
  }
  function renderLibraries() {
    KKProgress.render(els.libprogress, state.libs, state.library, setLibrary);
    // the big bar follows the library filter
    const l = state.libs.find(x => x.library === state.library) || (state.libs.length ? KKProgress.total(state.libs) : null);
    if (l) els.allbar.replaceChildren(KKProgress.segbar(l, setFilter));
  }
  function renderFilters(pool) {
    // the same figures: leave the buttons alone, so the one under the mouse stays lit
    const counts = FILTERS.map(f => pool.filter(f[3]).length), sig = [state.filter, state.paused, ...counts].join();
    if (els.filter.dataset.sig === sig) return;
    els.filter.dataset.sig = sig;
    const had = els.filter.contains(document.activeElement) && document.activeElement.dataset.key;
    els.filter.replaceChildren(...FILTERS.map(([key, label, dot], i) => {
      const n = counts[i];
      if (!n && key !== state.filter && key !== 'all') return '';
      return h('button', { type: 'button', class: 'chip kk-pill', data: { key }, 'aria-pressed': String(key === state.filter), onclick: () => setFilter(key === state.filter ? 'all' : key) },
        dot && h('i', { class: `dot ${dot === 'live' ? (n && !state.paused ? 'live kk-pulse' : 'live') : 'd-' + dot}` }), label, h('b', null, num(n)));
    }));
    if (had) { const b = els.filter.querySelector(`[data-key="${had}"]`); if (b) b.focus(); }
  }

  // --- The series list ---

  function renderFolders() {
    const q = els.q.value.trim().toLowerCase();
    const test = testOf(state.filter);
    const pool = Object.entries(state.folders)
      .filter(([, f]) => (!state.library || f.library === state.library)
        && (!q || titleOf(f).toLowerCase().includes(q) || tagsOf(f).some(t => t.toLowerCase().includes(q))));
    renderFilters(pool.map(p => p[1]));
    const shown = pool.filter(([k, f]) => k === state.keep || test(f)).sort((a, b) => SORTS[state.sort][1](a[1], b[1]));

    // Reuse a card while nothing it shows has changed: rebuilding ~900 cards every poll froze phones
    // for about 2 s and swallowed taps.
    const cards = shown.map(([key, f]) => {
      const sig = JSON.stringify(f) + '|' + state.mode + '|' + state.view + '|' + state.selected.has(key);
      let hit = state.cards.get(key);
      if (!hit || hit.sig !== sig) {
        hit = { sig, el: card(f, key) };
        state.cards.set(key, hit);
      }
      return hit.el;
    });
    const keys = shown.map(p => p[0]);
    if (cards.length && keys.length === state.shown.length && keys.every((k, i) => k === state.shown[i])) {
      cards.forEach((el, i) => { if (els.folders.children[i] !== el) els.folders.children[i].replaceWith(el); });
    } else if (cards.length) {
      els.folders.replaceChildren(...cards);
    } else {
      els.folders.replaceChildren(h('div', { class: 'none' }, h('p', null, Object.keys(state.folders).length ? 'No series match.' : 'No series yet.'),
        Object.keys(state.folders).length ? h('button', { type: 'button', class: 'btn', onclick: clearFilters }, 'Clear filters') : ''));
    }
    state.shown = keys;
    renderBulk();
  }
  function clearFilters() {
    els.q.value = '';
    state.library = '';
    remember('kk-reencoder-library', '');
    renderLibraries();
    setFilter('all');
  }

  function statusOf(f) {
    // dot, words, and one line of detail
    const st = stateOf(f);
    if (f.running > 0) return [state.paused ? 'live' : 'live kk-pulse', state.paused ? 'Paused' : 'Encoding', `${num(left(f))} of ${plural(f.files, 'file')} left`];
    if (st === 'ready') return ['d-wait', 'Ready to confirm', plural(f.staged, 'file')];
    if (st === 'finalize') return ['d-wait', 'Ready to finalize', `frees ${bytes(f.confirmed_bytes || 0)}`];
    if (st === 'skipped') return ['d-skip', 'Skipped', plural(f.files, 'file')];
    if (f.failed > 0 && left(f) === 0) return ['d-fail', 'Failed', plural(f.failed, 'file')];
    if (st === 'done') return ['d-done', 'Done', plural(f.files, 'file')];
    if (state.mode === 'manual' && f.encode) return ['d-left', 'Queued', `${num(left(f))} of ${plural(f.files, 'file')} left`];
    if (st === 'partial') return ['d-left', 'Partly done', `${num(left(f))} of ${plural(f.files, 'file')} left`];
    return ['d-left', 'Not started', plural(f.files, 'file')];
  }

  function card(f, key) {
    const [dot, word, detail] = statusOf(f);
    const measured = f.encoded + f.predicted + f.staged + f.confirmed > 0;
    const part = measured && f.original_bytes > 0 ? Math.round(savedOf(f) / f.original_bytes * 100) : null;
    const id = { library: f.library, folder: f.name };
    const pick = h('input', { type: 'checkbox', class: 'pick', 'aria-label': `Select ${titleOf(f)}` });
    pick.checked = state.selected.has(key);
    pick.addEventListener('change', () => {
      if (pick.checked) state.selected.add(key); else state.selected.delete(key);
      el.classList.toggle('picked', pick.checked);
      state.cards.delete(key);
      renderBulk();
    });
    const measureOnly = state.mode === 'manual' && !f.encode;
    const el = h('div', { class: (state.view === 'grid' ? 'folder kk-tile' : 'folder kk-row') + (pick.checked ? ' picked' : ''), data: { key } },
      pick,
      h('div', { class: 'f-name' },
        h('button', { type: 'button', class: 'folder-name', title: `${f.library}/${f.name}` }, titleOf(f)),
        h('span', { class: 'f-tags muted' }, tagsOf(f).join(' · '), f.paused ? h('span', { class: 'tag' }, 'Taken out') : '')),
      h('div', { class: 'f-status' }, h('span', { class: 'f-word' }, h('i', { class: 'dot ' + dot }), word),
        h('small', { class: 'muted' }, detail, f.failed > 0 && word !== 'Failed' ? ` · ${num(f.failed)} failed` : '')),
      h('div', { class: 'f-bar' }, KKProgress.segbar(f)),
      h('div', { class: 'f-saved' }, h('b', null, part === null ? '–' : `−${part}%`),
        h('small', { class: 'muted' }, measured ? `${bytes(f.original_bytes)} → ${bytes(f.projected_bytes)}` : bytes(f.original_bytes))),
      h('div', { class: 'f-act' },
        state.mode === 'manual' && h('button', { type: 'button', class: 'btn small btn-encode', onclick: () => setFolder(id, { encode: !f.encode }) }, f.encode ? 'Stop' : 'Encode'),
        iconBtn('up', measureOnly ? 'Measure next' : 'Encode next', () => upNext(id), { disabled: !(f.pending > 0) }),
        iconBtn(f.paused ? 'play' : 'pause', f.paused ? 'Put back in the queue' : 'Take out of the queue', () => setFolder(id, { paused: !f.paused }), { disabled: !left(f) && !f.paused }),
        iconBtn('rescan', 'Look for new or changed files', e => rescan(e.currentTarget, id))));
    el.addEventListener('click', e => {
      if (e.target.closest('.f-act, .pick')) return;
      openSeries(key);
    });
    return el;
  }

  function openSeries(key) {
    const f = state.folders[key];
    if (!f) return;
    state.keep = key;  // "Confirm all ready" must not make the series you are looking at vanish from the list
    KKDetail.focusStatus = { failed: 'failed', finalize: 'confirmed', ready: 'staged' }[state.filter] || null;
    KKDetail.open(f.library, f.name, refresh);
  }

  // --- Actions ---

  const failed = e => toast(`That did not work: ${e.message}`);
  async function setFolder(id, change) {
    try { await post('/api/folder', Object.assign({}, id, change)); } catch (e) { failed(e); }
    refresh();
  }
  async function upNext(id) {
    // one above the highest priority of all series
    const top = Math.max(0, ...Object.values(state.folders).map(f => f.priority || 0));
    const f = state.folders[`${id.library}/${id.folder}`] || {};
    try {
      await post('/api/folder', Object.assign({ priority: top + 1 }, id));
      toast(`${titleOf({ name: id.folder })} is first to ${state.mode === 'manual' && !f.encode ? 'measure' : 'encode'}.`, 'See queue', '#queue');
      window.dispatchEvent(new CustomEvent('rx:upnext', { detail: { key: `${id.library}/${id.folder}` } }));
    } catch (e) { failed(e); }
    refresh();
  }
  async function rescan(btn, id) {
    btn.disabled = true;
    try {
      await post('/api/scan', id || {});
      toast(id ? `Looking for new files in ${titleOf({ name: id.folder })}.` : 'Looking for new and changed files.');
    } catch (e) { failed(e); }
    setTimeout(() => { btn.disabled = false; }, 3000);
  }

  // --- Bulk bar: one action on the series you ticked, or on every series the list shows ---

  const BULK = [
    // action, label, how many it touches in a series
    ['confirm', 'Confirm', f => f.staged || 0],
    ['finalize', 'Finalize', f => f.confirmed || 0],
    ['retry', 'Retry failed', f => f.failed || 0],
    ['retry_skipped', 'Retry skipped', f => f.skipped || 0],
    ['encode', 'Encode', f => (state.mode === 'manual' && !f.encode ? 1 : 0)],
    ['upnext', 'Encode next', f => (f.pending > 0 ? 1 : 0)],
  ];
  function targets() {
    const ticked = [...state.selected].filter(k => state.folders[k]);
    return { ticked: ticked.length, folders: (ticked.length ? ticked : state.shown).map(k => state.folders[k]).filter(Boolean) };
  }

  function buildBulk() {
    const all = h('input', { type: 'checkbox', id: 'select-all', 'aria-label': 'Tick every series shown' });
    all.addEventListener('change', () => {
      if (all.checked) state.shown.forEach(k => state.selected.add(k)); else state.selected.clear();
      renderFolders();
    });
    els.bulkbar.append(all, h('span', { class: 'bulk-scope' }), h('div', { class: 'bulk-btns' },
      BULK.map(([action]) => h('button', { type: 'button', class: `btn small bulk-${action}${action === 'confirm' || action === 'encode' ? ' primary' : ''}`, onclick: e => runBulk(action, e.currentTarget) }))));
  }
  function renderBulk() {
    const t = targets();
    els.bulkbar.classList.toggle('has-pick', t.ticked > 0);
    els.bulkbar.querySelector('.bulk-scope').textContent = t.ticked ? `${num(t.ticked)} ticked` : `${num(t.folders.length)} series`;
    const all = $('select-all');
    all.checked = state.shown.length > 0 && state.shown.every(k => state.selected.has(k));
    all.indeterminate = !all.checked && t.ticked > 0;
    BULK.forEach(([action, label, count]) => {
      const b = els.bulkbar.querySelector('.bulk-' + action);
      const n = t.folders.reduce((a, f) => a + count(f), 0);
      // reordering everything at once says nothing, so "Encode next" needs a tick
      b.hidden = !n || (action === 'upnext' && !t.ticked);
      if (!b.disabled) b.textContent = `${label} ${num(n)}`;
    });
  }
  async function runBulk(action, btn) {
    const count = BULK.find(b => b[0] === action)[2];
    const hit = targets().folders.filter(f => count(f) > 0);
    if (!hit.length) return;
    const files = hit.reduce((a, f) => a + count(f), 0);
    if (action === 'finalize') {
      const freed = hit.reduce((a, f) => a + (f.confirmed_bytes || 0), 0);
      if (!await ask(`Delete ${plural(files, 'original')}?`, `This frees ${bytes(freed)} in ${plural(hit.length, 'series', 'series')} and cannot be undone. The AV1 copies stay.`, `Delete ${plural(files, 'original')}`, true)) return;
    } else if (action === 'confirm' && files > 20) {
      if (!await ask(`Confirm ${plural(files, 'copy', 'copies')}?`, `In ${plural(hit.length, 'series', 'series')}. You can undo this until you finalize.`, 'Confirm')) return;
    }
    btn.disabled = true;
    btn.textContent = 'Working…';
    try {
      const r = await post('/api/bulk', { action, folders: hit.map(f => ({ library: f.library, folder: f.name })) });
      const what = { confirm: 'confirmed', finalize: 'finalized', retry: 'back in the queue', retry_skipped: 'back in the queue',
                     encode: 'series will be encoded', upnext: 'series moved to the front' }[action];
      let text = `${num(r.done)} ${what}.`;
      if (r.kept) text += ` ${num(r.kept)} stay skipped: already AV1, or left out in Settings.`;
      if (r.failed_count) text += ` ${num(r.failed_count)} failed: ${r.failed[0].error}`;
      toast(text, action === 'upnext' ? 'See queue' : null, '#queue');
      if (action === 'upnext') window.dispatchEvent(new CustomEvent('rx:upnext', { detail: {} }));
    } catch (e) { failed(e); }
    btn.disabled = false;
    refresh();
  }

  // --- Start ---

  function setView(v) {
    state.view = v === 'grid' ? 'grid' : 'list';
    remember('kk-reencoder-view', state.view);
    ['grid', 'list'].forEach(x => els['view-' + x].setAttribute('aria-pressed', String(x === state.view)));
    els.folders.className = state.view;
    if (Object.keys(state.folders).length) renderFolders();
  }

  function init() {
    Object.entries(SORTS).forEach(([k, [label]]) => els.sort.append(h('option', { value: k }, label)));
    els.sort.value = state.sort;
    els.sort.addEventListener('change', () => { state.sort = els.sort.value; remember('kk-reencoder-sort', state.sort); renderFolders(); });
    let typing = null;
    els.q.addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(renderFolders, 120); });
    document.addEventListener('keydown', e => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, select, textarea, dialog')) return;
      e.preventDefault();
      els.q.focus();
    });
    els['view-grid'].addEventListener('click', () => setView('grid'));
    els['view-list'].addEventListener('click', () => setView('list'));
    els.parallel.addEventListener('change', async () => {
      try { await post('/api/parallel', { parallel: Number(els.parallel.value) }); } catch (e) { failed(e); }
      els.parallel.blur();
      pollStatus();
    });
    $('rescan-all').addEventListener('click', e => rescan(e.currentTarget));
    els.detail.addEventListener('click', e => { if (e.target === els.detail) els.detail.close(); });
    window.addEventListener('kk-status', pollStatus);  // Pause / Resume in the header
    window.addEventListener('kk-settings-saved', () => { pollStatus(); refresh(); });
    window.refreshFolders = refresh;
    setView(state.view);
    buildBulk();
    pollStatus();
    refresh();
    setInterval(pollStatus, 2000);
    setInterval(refresh, 10000);
  }
  init();
})();
