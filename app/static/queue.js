'use strict';
// The queue: which series the encoder takes next, in order. Drag a row by its grip (mouse or finger),
// send it to the front, or take it out (it is paused and listed under "Taken out").
// Reordering sets the series' priorities on the server, like the CI queue page does for jobs.
(function () {
  const { h, bytes, iconBtn, icon, post, recall, remember } = KKUi;
  const SHOW = 6;   // rows per group before "Show all"
  let latest = null, dragging = null, expanded = {}, flashKey = null;
  const title = n => (n || '').split('/').pop();
  const key = it => it.library + '/' + it.name;

  function row(it, n) {
    const name = title(it.name);
    const li = h('li', { class: 'q-row kk-row' + (it.running ? ' running' : '') + (flashKey === key(it) ? ' q-flash' : ''), data: { key: key(it), library: it.library, folder: it.name } },
      h('span', { class: 'q-grip', title: 'Drag to reorder', 'aria-hidden': 'true' }, icon('grip')),
      h('span', { class: 'q-num' }, String(n)),
      h('div', { class: 'q-body' }, h('strong', { class: 'q-name', title: name }, name),
        h('small', { class: 'muted' }, it.running ? h('i', { class: 'dot live kk-pulse' }) : '', `${it.left} of ${it.files} left · ${bytes(it.left_bytes)}`)),
      iconBtn('up', `Send ${name} to the front`, null, { 'data-do': 'top', disabled: n === 1 }),
      iconBtn('x', `Take ${name} out of the queue`, null, { 'data-do': 'out' }));
    return li;
  }

  function group(label, items, gid) {
    if (!items.length) return '';
    const shown = expanded[gid] ? items : items.slice(0, SHOW);
    const d = h('details', { class: 'q-group' }, h('summary', null, label, h('span', { class: 'tag' }, String(items.length))),
      h('ol', { class: 'q-list', data: { group: gid } }, shown.map((it, i) => row(it, i + 1))),
      items.length > SHOW && h('button', { type: 'button', class: 'btn small quiet', 'data-more': gid }, expanded[gid] ? 'Show fewer' : `Show all ${items.length}`));
    // on a phone the list below matters more: closed until opened
    d.open = recall('rx-qgroup:' + gid, window.matchMedia('(max-width: 760px)').matches ? '0' : '1') !== '0';
    d.addEventListener('toggle', () => remember('rx-qgroup:' + gid, d.open ? '1' : '0'));
    return d;
  }

  function taken(items) {
    if (!items.length) return '';
    const d = h('details', { class: 'q-group' }, h('summary', null, 'Taken out', h('span', { class: 'tag' }, String(items.length))),
      h('ul', { class: 'q-list' }, items.map(it => h('li', { class: 'q-row kk-row q-paused', data: { library: it.library, folder: it.name } },
        h('div', { class: 'q-body' }, h('strong', { class: 'q-name' }, title(it.name)), h('small', { class: 'muted' }, `${it.left} files · ${bytes(it.left_bytes)}`)),
        h('button', { type: 'button', class: 'btn small', 'data-do': 'back' }, 'Put back')))));
    d.open = !!expanded.paused;
    d.addEventListener('toggle', () => { expanded.paused = d.open; });
    return d;
  }

  function paint() {
    const sec = document.getElementById('queue');
    if (!latest || dragging || !sec) return;
    const enc = latest.items.filter(i => i.action === 'encode');
    const mea = latest.items.filter(i => i.action === 'measure');
    // keep the keyboard where it was: the same button of the same row
    const at = sec.contains(document.activeElement) && document.activeElement.closest('.q-row');
    const was = at && [at.dataset.key, document.activeElement.dataset.do];
    sec.replaceChildren(h('h2', null, 'Queue'), group('Encode', enc, 'encode'), group('Measure only', mea, 'measure'), taken(latest.paused),
      enc.length + mea.length ? '' : h('p', { class: 'muted' }, 'Empty'));
    if (was && was[0]) {
      const r = [...sec.querySelectorAll('.q-row')].find(x => x.dataset.key === was[0]);
      const b = r && r.querySelector(`[data-do="${was[1]}"]`);
      if (b) b.focus();
    }
  }

  async function load() {
    try {
      const r = await fetch('/api/queue', { cache: 'no-store' });
      if (r.ok) { latest = await r.json(); paint(); }
    } catch (e) { /* the main page shows the connection state */ }
  }

  function orderNow(list) {
    // only the group that changed: reordering what gets encoded leaves the measuring order alone
    return [...(list || document.getElementById('queue')).querySelectorAll('.q-row')].map(li => ({ library: li.dataset.library, folder: li.dataset.folder }));
  }
  async function sendOrder(order) {
    try { await post('/api/queue', { order }); } catch (e) { /* refreshed below */ }
    load();
  }

  async function onClick(e) {
    const more = e.target.closest('[data-more]');
    if (more) { expanded[more.dataset.more] = !expanded[more.dataset.more]; paint(); return; }
    const btn = e.target.closest('[data-do]');
    if (!btn) return;
    const li = btn.closest('.q-row');
    const target = { library: li.dataset.library, folder: li.dataset.folder };
    if (btn.dataset.do === 'top') {
      li.parentElement.prepend(li);
      sendOrder(orderNow(li.parentElement));
      return;
    }
    const out = btn.dataset.do === 'out';
    try {
      await post('/api/folder', Object.assign({ paused: out }, target));
      if (out) KKUi.toast(`${title(target.folder)} is out of the queue.`);
    } catch (e) {
      KKUi.toast(`${title(target.folder)} is ${out ? 'still in' : 'not back in'} the queue: ${e.status ? e.message : 'no answer from the server'}.`);
    }
    load();
    if (window.refreshFolders) window.refreshFolders();
  }

  // drag by the grip, within one group (pointer events: mouse, pen and touch)
  function onDown(e) {
    const grip = e.target.closest('.q-grip');
    if (!grip || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const li = grip.closest('.q-row');
    e.preventDefault();
    dragging = { li, list: li.parentElement, start: orderNow(li.parentElement).map(o => o.library + '/' + o.folder).join('|'), id: e.pointerId };
    li.classList.add('dragging');
    // listen on window: moving the row in the DOM drops pointer capture on the grip
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }
  function onMove(e) {
    if (!dragging || e.pointerId !== dragging.id) return;
    const over = document.elementFromPoint(e.clientX, e.clientY);
    const target = over && over.closest('.q-row');
    if (!target || target === dragging.li || target.parentElement !== dragging.list) return;
    const r = target.getBoundingClientRect();
    dragging.list.insertBefore(dragging.li, e.clientY > r.top + r.height / 2 ? target.nextSibling : target);
  }
  function onUp(e) {
    if (!dragging || e.pointerId !== dragging.id) return;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    const d = dragging;
    dragging = null;
    d.li.classList.remove('dragging');
    d.list.querySelectorAll('.q-row').forEach((r, i) => {
      r.querySelector('.q-num').textContent = String(i + 1);
      r.querySelector('[data-do="top"]').disabled = i === 0;
    });
    const now = orderNow(d.list);
    if (now.map(o => o.library + '/' + o.folder).join('|') !== d.start) sendOrder(now);
  }

  // "Up next" on a series card: refresh now and flash that row where it landed
  window.addEventListener('rx:upnext', e => {
    flashKey = e.detail.key;
    setTimeout(() => { flashKey = null; }, 2500);
    setTimeout(load, 150);
  });

  function init() {
    const sec = document.getElementById('queue');
    sec.addEventListener('click', onClick);
    sec.addEventListener('pointerdown', onDown);
    load();
    setInterval(load, 5000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
