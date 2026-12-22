'use strict';
// Small pieces every page uses: byte sizes, DOM building, icons, a note at the bottom (KKUi.toast) and a
// yes/no question inside the page (KKUi.ask, instead of the browser's own box).
window.KKUi = (function () {
  const ICONS = {
    up: 'M12 19V5M6 11l6-6 6 6', pause: 'M9 6v12M15 6v12', play: 'M8 5l11 7-11 7z', rescan: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6',
    x: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5', grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
    gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5', film: 'M4 5h16v14H4zM8 5v14M16 5v14',
  };

  function bytes(b) {
    if (!b || b < 1) return '0 B';
    const u = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = Math.min(4, Math.floor(Math.log(b) / Math.log(1024)));
    if (i < 4 && b / Math.pow(1024, i) >= 1000) i += 1;  // 0.98 TB, not 1000.9 GB
    const v = b / Math.pow(1024, i);
    return (v >= 100 ? v.toFixed(0) : parseFloat(v.toFixed(1))) + ' ' + u[i];
  }
  function pct(part, whole) {
    if (!whole || !part) return '0%';
    const p = part / whole * 100;
    if (p >= 99.95 && part < whole) return '99.9%';
    return (p < 10 ? parseFloat(p.toFixed(1)) : p.toFixed(0)) + '%';
  }
  // h('button', {class: 'btn', onclick: fn}, 'text', child, ...)
  function h(tag, props, ...children) {
    const e = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (v == null || v === false) return;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'class') e.className = v;
      else if (k === 'data') Object.assign(e.dataset, v);
      else e.setAttribute(k, v === true ? '' : v);
    });
    children.flat().forEach(c => { if (c != null && c !== false) e.append(c); });
    return e;
  }
  function icon(name) {
    const NS = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('class', 'ic');
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', ICONS[name]);
    s.append(p);
    return s;
  }
  function iconBtn(name, label, onclick, extra) {
    return h('button', Object.assign({ type: 'button', class: 'btn icon small quiet', 'aria-label': label, title: label, onclick }, extra), icon(name));
  }

  // A page that redraws itself every second would start its endless animations again each time, so they would hardly
  // move. This puts them all on one clock: they carry on where they were.
  function keepMoving(el) {
    if (!el.getAnimations) return;
    el.getAnimations({ subtree: true }).forEach(a => {
      if (a.effect && a.effect.getTiming().iterations === Infinity) a.startTime = 0;
    });
  }
  // Puts new HTML in el and only touches what changed: what is under the mouse, open, scrolled or moving stays as it is.
  // For pages that draw themselves again every second and listen for clicks on el, not on what is in it.
  const FX = ['--mx', '--my', '--rx', '--ry'];   // set by kk-fx.js
  function fill(el, html) {
    const t = document.createElement('template');
    t.innerHTML = html;
    same(el, t.content);
    keepMoving(el);
  }
  function same(old, now) {
    const a = [...old.childNodes], b = [...now.childNodes];
    b.forEach((n, i) => {
      const o = a[i];
      if (!o) { old.append(n); return; }
      if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) { o.replaceWith(n); return; }
      if (n.nodeType !== 1) { if (o.data !== n.data) o.data = n.data; return; }
      const light = o.style && FX.map(k => [k, o.style.getPropertyValue(k)]);
      [...o.attributes].forEach(x => { if (!n.hasAttribute(x.name) && x.name !== 'open') o.removeAttribute(x.name); });
      [...n.attributes].forEach(x => { if (o.getAttribute(x.name) !== x.value) o.setAttribute(x.name, x.value); });
      if (light) light.forEach(([k, v]) => { if (v) o.style.setProperty(k, v); });
      same(o, n);
    });
    a.slice(b.length).forEach(o => o.remove());
  }
  // The light along the header is on while this page has something running
  function busy(on) { document.documentElement.toggleAttribute('data-busy', !!on); }

  let timer = null;
  function toast(text, linkText, href) {
    let t = document.getElementById('rx-toast');
    if (!t) {
      t = h('div', { id: 'rx-toast', role: 'status' });
      document.body.append(t);
    }
    // a modal dialog covers the page: show the note inside the one that is open
    (document.querySelector('dialog[open]') || document.body).append(t);
    t.replaceChildren(h('span', null, text), linkText ? h('a', { href, onclick: () => t.classList.remove('show') }, linkText) : '');
    t.classList.add('show');
    clearTimeout(timer);
    timer = setTimeout(() => t.classList.remove('show'), 5000);
  }

  function ask(title, text, ok, danger) {
    return new Promise(done => {
      const yes = h('button', { type: 'button', class: 'btn primary' }, ok);
      const no = h('button', { type: 'button', class: 'btn' }, 'Cancel');
      const d = h('dialog', { class: 'ask', 'aria-label': title }, h('h2', null, title), h('p', null, text), h('div', null, no, yes));
      let answer = false;
      yes.addEventListener('click', () => { answer = true; d.close(); });
      no.addEventListener('click', () => d.close());
      d.addEventListener('close', () => { d.remove(); done(answer); });
      document.body.append(d);
      d.showModal();
      (danger ? no : yes).focus();
    });
  }

  function recall(key, fallback) { try { return localStorage.getItem(key) || fallback; } catch (e) { return fallback; } }
  function remember(key, v) { try { localStorage.setItem(key, v); } catch (e) { /* private window */ } }
  async function post(path, body) {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || 'HTTP ' + r.status), { status: r.status });
    return data;
  }
  const escape = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  return { escape, bytes, pct, h, icon, iconBtn, toast, ask, recall, remember, post, keepMoving, fill, busy };
})();
