'use strict';
// How far something is, as one split bar: done, waiting for Confirm, waiting for Finalize, measured only, skipped,
// failed; what is left stays empty. Used for the whole collection, per library and per series.
// The library row doubles as the library filter. Data: GET /api/libraries.
(function () {
  const { h, bytes, pct } = KKUi;
  const SEGMENTS = [
    // key, label, how many files, the status filter it stands for
    ['done', 'Done', l => l.encoded || 0, 'done'],
    ['wait', 'To confirm', l => l.staged || 0, 'ready'],
    ['wait', 'To finalize', l => l.confirmed || 0, 'finalize'],
    ['meas', 'Measured only', l => l.predicted || 0, 'all'],
    ['skip', 'Skipped', l => l.skipped || 0, 'skipped'],
    ['fail', 'Failed', l => l.failed || 0, 'failed'],
    ['left', 'To do', l => (l.pending || 0) + (l.running || 0), 'todo'],
  ];
  const KEYS = ['files', 'folders', 'pending', 'running', 'encoded', 'predicted', 'staged', 'confirmed', 'skipped', 'failed',
                'original_bytes', 'reencoded', 'saved_bytes'];
  const n = x => (x || 0).toLocaleString();

  // onPick: segments become buttons that set the status filter
  function segbar(l, onPick) {
    const bar = h('div', { class: 'segbar', role: onPick ? 'group' : 'img' });
    const said = [];
    SEGMENTS.forEach(([key, label, get, filter]) => {
      const c = get(l);
      if (!c || !l.files) return;
      const text = `${label}: ${n(c)} of ${n(l.files)} files`;
      said.push(`${label} ${n(c)}`);
      const seg = h(onPick ? 'button' : 'i', { class: 'seg-' + key, title: text, type: onPick && 'button', 'aria-label': onPick && text, onclick: onPick && (() => onPick(filter)) },
        onPick && [h('b', null, n(c)), h('span', null, label)]);
      seg.style.flexGrow = c;
      bar.append(seg);
    });
    bar.setAttribute('aria-label', said.join(', '));
    return bar;
  }

  function total(libs) {
    const t = { library: '', label: 'All' };
    KEYS.forEach(k => { t[k] = libs.reduce((a, l) => a + (l[k] || 0), 0); });
    return t;
  }

  function lib(l, on, pick) {
    return h('button', { type: 'button', class: 'lp-row kk-tile' + (l.library ? '' : ' lp-total'), 'aria-pressed': String(on), onclick: () => pick(l.library) },
      h('span', { class: 'lp-head' }, h('strong', null, l.label || l.library), h('b', { class: 'lp-pct' }, pct(l.reencoded, l.files))),
      segbar(l),
      h('span', { class: 'lp-foot' }, `${n(l.folders)} ${l.folders === 1 ? 'title' : 'titles'} · ${bytes(l.original_bytes)}`,
        l.saved_bytes ? h('span', null, `−${bytes(l.saved_bytes)}`) : ''));
  }

  window.KKProgress = {
    pct, segbar, SEGMENTS, total,
    render(el, libs, chosen, pick) {
      if (!libs || !libs.length) { delete el.dataset.sig; el.replaceChildren(h('p', { class: 'muted' }, 'No libraries scanned yet.')); return; }
      const sig = JSON.stringify([libs, chosen]);   // the same figures: the tile under the mouse stays as it is
      if (el.dataset.sig === sig) return;
      el.dataset.sig = sig;
      const had = el.contains(document.activeElement) ? [...el.children].indexOf(document.activeElement) : -1;
      const rows = [...libs].sort((a, b) => (b.original_bytes || 0) - (a.original_bytes || 0));
      if (libs.length > 1) rows.unshift(total(libs));
      el.replaceChildren(...rows.map(l => lib(l, l.library === chosen, pick)));
      if (had >= 0 && el.children[had]) el.children[had].focus();
    },
  };
})();
