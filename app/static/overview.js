'use strict';
// Overview page: what was saved, over time, per library, per series and per codec, plus the encoder's load.
// Data: GET /api/overview every 15 s, GET /api/status every 2 s. Line and bar charts are Apache ECharts.
(function () {
    const reduced = kkTheme.still();
    const charts = {};
    const loadHistory = [];
    let lastOverview = null;
    let lastStatus = null;
    let shownBig = 0;

    const { bytes: fmtBytes, h, pct } = KKUi;
    let days = Number(KKUi.recall('rx-range', '0'));

    // chart colours come from the theme (kk-theme.css, kk-tool.css), read again when it changes
    function palette() {
        // the chart library only reads plain colours, and some of ours are mixes: draw one pixel and read it back
        const st = getComputedStyle(document.documentElement);
        const dot = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
        const v = name => {
            dot.clearRect(0, 0, 1, 1);
            dot.fillStyle = st.getPropertyValue(name).trim();
            dot.fillRect(0, 0, 1, 1);
            const [r, g, b, a] = dot.getImageData(0, 0, 1, 1).data;
            return `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`;
        };
        return { ink: v('--ink'), muted: v('--ink-2'), grid: v('--line'), surface: v('--surface'), done: v('--s-done'), wait: v('--s-wait'),
                 meas: v('--s-meas'), skip: v('--s-skip'), left: v('--s-left'), accent: v('--accent'), line2: v('--line-2') };
    }
    let C = palette();

    function base() {
        return {
            backgroundColor: 'transparent',
            animationDuration: reduced ? 0 : 500,
            textStyle: { color: C.ink, fontFamily: 'Inter, system-ui, sans-serif' },
            tooltip: { backgroundColor: C.surface, borderColor: C.line2, textStyle: { color: C.ink } },
            legend: { bottom: 0, textStyle: { color: C.ink }, icon: 'roundRect', itemWidth: 12, itemHeight: 12 },
        };
    }
    // round steps in GB or TB instead of decimal bytes that read as 46.6 GB
    function byteAxis(max) {
        const unit = Math.pow(1024, max >= Math.pow(1024, 4) ? 4 : 3);
        const raw = Math.max(max / unit, 0.001) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw)));
        const step = [1, 2, 2.5, 5, 10].find(x => x * mag >= raw) * mag;
        return {
            type: 'value', interval: step * unit, max: Math.ceil(max / unit / step) * step * unit,
            axisLabel: { color: C.muted, formatter: fmtBytes, hideOverlap: true }, splitLine: { lineStyle: { color: C.grid } },
        };
    }

    function chart(id) {
        if (!charts[id]) {
            const el = document.querySelector('#' + id + ' .chartbox');
            if (!el) return null;
            charts[id] = echarts.init(el, null, { renderer: 'canvas' });
        }
        return charts[id];
    }

    function setAria(id, text) {
        const el = document.querySelector('#' + id + ' .chartbox');
        if (el) { el.setAttribute('role', 'img'); el.setAttribute('aria-label', text); }
    }

    // ---- hero ----
    // Only when something changed, or a row would be replaced under the mouse and start its movement again
    const shown = {};
    function show(id, nodes) {
        const text = nodes.map(n => n.outerHTML).join('');
        if (shown[id] === text) return;
        shown[id] = text;
        document.getElementById(id).replaceChildren(...nodes);
    }

    function hero(t) {
        const saved = Math.max(0, t.saved_bytes || 0);
        const all = Math.max(saved, t.estimated_saved_bytes || t.projected_saved_bytes || 0);
        document.getElementById('saved-sub').textContent = saved > 0
            ? `saved of ${fmtBytes(t.original_bytes)}. About ${fmtBytes(all)} when everything is done.`
            : `will be saved of ${fmtBytes(t.original_bytes)} when everything is done (estimate).`;
        countUp(document.getElementById('saved-big'), saved > 0 ? saved : all);
        const stats = [
            ['Done', t.encoded, 'd-done'], ['To confirm', t.staged, 'd-wait'], ['To finalize', t.confirmed, 'd-wait'],
            ['To do', t.pending, 'd-left'], ['Skipped', t.skipped, 'd-skip'], ['Failed', t.failed, 'd-fail'],
        ];
        show('hero-stats', stats.map(([k, v, dot]) =>
            h('div', { class: 'kk-stat' }, h('dt', null, h('i', { class: 'dot ' + dot }), k), h('dd', { class: 'kk-fig' }, (v || 0).toLocaleString()))));
    }

    function countUp(el, target) {
        if (reduced || Math.abs(target - shownBig) < 1) { el.textContent = fmtBytes(target); shownBig = target; return; }
        const from = shownBig, start = performance.now(), dur = 700;
        function step(now) {
            const k = Math.min(1, (now - start) / dur);
            el.textContent = fmtBytes(from + (target - from) * (1 - Math.pow(1 - k, 3)));
            if (k < 1) requestAnimationFrame(step); else shownBig = target;
        }
        requestAnimationFrame(step);
    }

    // ---- charts ----
    function history(all) {
        const c = chart('ch-history'); if (!c) return;
        // one point per day, so a week without encodes is a flat line and not a shorter one
        const d = [];
        all.forEach((p, i) => {
            const at = Date.parse(p.date);
            if (i) for (let x = Date.parse(all[i - 1].date) + 864e5; x < at; x += 864e5) d.push([x, all[i - 1].saved_bytes, 0]);
            d.push([at, p.saved_bytes, p.files]);
        });
        // and on to today (the days are in UTC), so "30 days" means the last 30 and not the last 30 with work in them
        const today = Math.floor(Date.now() / 864e5) * 864e5;
        if (d.length) for (let x = d[d.length - 1][0] + 864e5; x <= today; x += 864e5) d.push([x, d[d.length - 1][1], 0]);
        const since = days ? today - (days - 1) * 864e5 : 0;
        const pts = d.filter(p => p[0] >= since);
        const day = x => new Date(x).toLocaleDateString([], { day: 'numeric', month: 'short', timeZone: 'UTC' });
        const max = Math.max(1, ...pts.map(p => p[1]));
        c.setOption(Object.assign(base(), {
            grid: { left: 74, right: 24, top: 24, bottom: 34 },
            tooltip: Object.assign(base().tooltip, { trigger: 'axis', formatter: ([p]) => `${day(p.value[0])}<br><b>${fmtBytes(p.value[1])}</b> saved in total<br>${p.value[2]} files that day` }),
            legend: { show: false },
            xAxis: { type: 'time', axisLabel: { color: C.muted, hideOverlap: true, formatter: day }, axisLine: { lineStyle: { color: C.line2 } }, axisTick: { show: false }, splitLine: { show: false } },
            yAxis: byteAxis(max),
            series: [{ name: 'Saved', type: 'line', showSymbol: pts.length < 2, symbolSize: 9, data: pts, lineStyle: { width: 2.5, color: C.done }, itemStyle: { color: C.done },
                areaStyle: { color: C.done, opacity: .22 } }],
        }), true);
        setAria('ch-history', pts.length ? `Saved ${fmtBytes(pts[pts.length - 1][1])} by ${day(pts[pts.length - 1][0])}` : 'Nothing re-encoded yet');
    }

    function libraries(libs) {
        const c = chart('ch-libs'); if (!c) return;
        const rows = [...libs].sort((a, b) => b.original_bytes - a.original_bytes);
        const bar = (name, color, get) => ({ name, type: 'bar', data: rows.map(get), barMaxWidth: 13, barGap: '20%', itemStyle: { color, borderRadius: [0, 4, 4, 0] } });
        c.setOption(Object.assign(base(), {
            grid: { left: 80, right: 36, top: 14, bottom: 58 },
            tooltip: Object.assign(base().tooltip, { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: fmtBytes }),
            xAxis: byteAxis(Math.max(1, ...rows.map(l => l.original_bytes))),
            yAxis: { type: 'category', data: rows.map(l => l.library), inverse: true, axisLabel: { color: C.ink }, axisLine: { show: false }, axisTick: { show: false } },
            series: [bar('Before', C.skip, l => l.original_bytes), bar('Now', C.wait, l => l.current_bytes + (l.extra_bytes || 0)), bar('When done', C.done, l => l.projected_bytes)],
            legend: Object.assign(base().legend, { data: ['Before', 'Now', 'When done'] }),
        }), true);
        setAria('ch-libs', libs.map(l => `${l.library}: ${fmtBytes(l.original_bytes)} to ${fmtBytes(l.projected_bytes)}`).join('; '));
    }

    let allTop = false;   // "Show all" under the biggest savings
    function top(list) {
        const all = list.filter(x => x.saved_bytes > 0), rows = allTop ? all : all.slice(0, 8);
        const max = rows.length ? rows[0].saved_bytes : 1;
        show('top-list', [...rows.map(r => {
            const fill = h('div', { class: 'fill' });
            fill.style.width = r.saved_bytes / max * 100 + '%';
            const name = r.name.split('/').pop();
            return h('li', null, h('span', { title: `${r.library}/${r.name}` }, name), h('div', { class: 'bar' }, fill), h('b', null, fmtBytes(r.saved_bytes)), h('small', { class: 'muted' }, `−${Math.round(r.saved_pct)}%`));
        }), ...(rows.length ? [] : [h('li', { class: 'muted' }, 'Nothing measured yet')])]);
        const more = document.getElementById('top-more');
        more.hidden = all.length <= 8;
        more.textContent = allTop ? 'Show fewer' : `Show all ${all.length}`;
        more.onclick = () => { allTop = !allTop; top(list); };
    }

    // AV1 against everything else, before and after: one bar each on the same scale
    const CODEC = { av1: 'AV1', h264: 'H.264', hevc: 'HEVC', mpeg4: 'MPEG-4', mpeg2video: 'MPEG-2', vc1: 'VC-1', vp9: 'VP9' };
    function codecs(cd) {
        const sum = o => Object.values(o || {}).reduce((a, b) => a + b, 0);
        const before = cd.before || {}, after = cd.after || {};
        const names = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => k !== 'av1').sort((a, b) => (before[b] || 0) - (before[a] || 0));
        const slot = { av1: 'done' };  // the two biggest old codecs get a colour, the rest are "Other"
        names.forEach((k, i) => { slot[k] = ['wait', 'meas'][i] || 'skip'; });
        const label = { done: 'AV1', wait: CODEC[names[0]] || names[0], meas: CODEC[names[1]] || names[1], skip: 'Other' };
        const max = Math.max(1, sum(before), sum(after));
        const row = (title, o) => {
            const parts = { done: 0, wait: 0, meas: 0, skip: 0 };
            Object.entries(o).forEach(([k, v]) => { parts[slot[k]] += v; });
            const bar = h('div', { class: 'segbar', role: 'img', 'aria-label': Object.entries(parts).filter(p => p[1]).map(([k, v]) => `${label[k]} ${fmtBytes(v)}`).join(', ') });
            Object.entries(parts).forEach(([k, v]) => {
                if (!v) return;
                const s = h('i', { class: 'seg-' + k, title: `${label[k]}: ${fmtBytes(v)} (${pct(v, sum(o))})` });
                s.style.flexGrow = v;
                bar.append(s);
            });
            bar.style.width = sum(o) / max * 100 + '%';
            return h('div', null, h('b', null, `${title} · ${fmtBytes(sum(o))}`), bar,
                h('div', { class: 'keys', style: 'margin-top:8px' }, Object.entries(parts).filter(p => p[1]).map(([k, v]) => h('span', null, h('i', { class: 'dot d-' + k }), `${label[k]} ${pct(v, sum(o))}`))));
        };
        document.getElementById('codec-bars').replaceChildren(row('Before', before), row('Now', after));
    }

    function live(sys) {
        const c = chart('ch-live'); if (!c || !sys) return;
        const cpu = typeof sys.cpu_share === 'number' ? Math.round(sys.cpu_share) : 0;
        const mem = sys.mem_limit ? Math.round(sys.mem_bytes / sys.mem_limit * 100) : 0;
        loadHistory.push([cpu, mem]);
        if (loadHistory.length > 60) loadHistory.shift();
        const pad = Array(60 - loadHistory.length).fill(null);
        const line = (name, i, color) => ({ name, type: 'line', data: pad.concat(loadHistory.map(p => p[i])), showSymbol: false, lineStyle: { color, width: 2 }, itemStyle: { color } });
        c.setOption(Object.assign(base(), {
            animation: false,
            legend: Object.assign(base().legend, { formatter: n => `${n} ${n === 'CPU' ? cpu : mem}%` }),
            grid: { left: 44, right: 16, top: 16, bottom: 40 },
            tooltip: Object.assign(base().tooltip, { trigger: 'axis', valueFormatter: v => v == null ? '–' : v + '%', axisPointer: { label: { show: false } } }),
            xAxis: { type: 'category', data: pad.concat(loadHistory).map((_, i) => i === 59 ? 'now' : `${(59 - i) * 2} s ago`), axisLabel: { show: false }, axisTick: { show: false }, axisLine: { lineStyle: { color: C.line2 } } },
            yAxis: { type: 'value', min: 0, max: 100, interval: 25, axisLabel: { color: C.muted, formatter: '{value}%' }, splitLine: { lineStyle: { color: C.grid } } },
            series: [line('CPU', 0, C.done), line('Memory', 1, C.wait)],
        }), false);
        setAria('ch-live', `CPU ${cpu} percent of the allowed cores, memory ${mem} percent of the limit`);
    }

    function drawOverview(o) {
        const steps = [() => hero(o.totals), () => history(o.history || []),
            () => libraries(o.libraries || []), () => top(o.top || []), () => codecs(o.codecs || {})];
        steps.forEach(fn => { try { fn(); } catch (e) { console.warn('chart update failed', e); } });
    }

    async function pollOverview() {
        try {
            const r = await fetch('/api/overview', { cache: 'no-store' });
            if (r.ok) { lastOverview = await r.json(); drawOverview(lastOverview); }
        } catch (e) { console.warn('overview fetch failed', e); }
    }

    async function pollStatus() {
        try {
            const r = await fetch('/api/status', { cache: 'no-store' });
            if (r.ok) {
                lastStatus = await r.json();
                try { live(lastStatus.sys); } catch (e) { console.warn('live chart failed', e); }
            }
        } catch (e) { console.warn('status fetch failed', e); }
    }

    function init() {
        const range = document.getElementById('range');
        const mark = () => range.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.days) === days)));
        range.addEventListener('click', e => {
            const b = e.target.closest('button');
            if (!b) return;
            days = Number(b.dataset.days);
            KKUi.remember('rx-range', String(days));
            mark();
            if (lastOverview) history(lastOverview.history || []);
        });
        mark();
        // the first live point needs two samples; the second poll fills it
        pollOverview();
        pollStatus();
        setInterval(pollOverview, 15000);
        setInterval(pollStatus, 2000);
        window.addEventListener('resize', () => Object.values(charts).forEach(c => c.resize()));
        window.addEventListener('kk-theme', () => {
            C = palette();
            if (lastOverview) drawOverview(lastOverview);
            if (lastStatus) live(lastStatus.sys);
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
