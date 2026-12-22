'use strict';

function shortName(name, folder) {
  let n = name.replace(/\.[a-z0-9]{2,4}$/i, '');
  const series = folder.split('/').pop().toLowerCase();
  if (n.toLowerCase().startsWith(series + ' - ')) n = n.slice(series.length + 3);
  return n;
}

window.KKDetail = {
  open: function(library, folder, onChange) {
    this.library = library;
    this.folder = folder;
    this.onChange = onChange;
    
    document.getElementById('detail-title').textContent = folder.split('/').pop();
    document.getElementById('detail-sum').textContent = '';
    document.getElementById('detail-json').href = '/api/report?library=' + encodeURIComponent(library) + '&folder=' + encodeURIComponent(folder);
    const dlg = document.getElementById('detail');
    // start fresh every time: no comparison, rows or buttons left over from the previous series
    this.clear();
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
    if (!this.wired) {
      this.wired = true;
      document.getElementById('detail-close').addEventListener('click', () => dlg.close());
      dlg.addEventListener('close', () => this.clear());  // close button, Escape or a click outside
    }
    this.token = (this.token || 0) + 1;
    this.fetchReport(this.token);
  },

  clear: function() {
    if (window.KKCompare) window.KKCompare.reset(document.getElementById('compare'));
    ['detail-body', 'detail-actions'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = '';
    });
  },

  fetchReport: async function(token) {
    try {
      const res = await fetch('/api/report?library=' + encodeURIComponent(this.library) + '&folder=' + encodeURIComponent(this.folder));
      if (!res.ok) throw new Error('Failed to fetch report');
      const data = await res.json();
      if (token !== undefined && token !== this.token) return;  // another series was opened meanwhile
      this.render(data);
    } catch (e) {
      console.error(e);
    }
  },

  formatBytes: function(bytes) {
    return bytes === null || bytes === undefined ? '' : KKUi.bytes(bytes);
  },

  render: function(data) {
    const sumEl = document.getElementById('detail-sum');
    const readyCount = data.files.filter(f => f.status === 'staged' || f.status === 'confirmed').length;
    const totals = data.totals;
    const originalBytes = totals.original_bytes || 0;
    const projectedBytes = totals.projected_bytes || 0;
    let percentSaved = 0;
    if (originalBytes > 0) {
      percentSaved = ((originalBytes - projectedBytes) / originalBytes) * 100;
    }
    const n = data.totals.files;
    const savedText = percentSaved > 0
      ? ' · ' + this.formatBytes(originalBytes) + ' → ' + this.formatBytes(projectedBytes) + ' (−' + Math.round(percentSaved) + '%)' : '';
    const readyPart = readyCount > 0 ? ' · ' + readyCount + ' ready to confirm' : '';
    sumEl.textContent = data.library + ' · ' + n + (n === 1 ? ' file' : ' files') + savedText + readyPart;

    const actionsEl = document.getElementById('detail-actions');
    actionsEl.innerHTML = '';

    // Failed files: back in the queue in one go
    const failedFiles = data.files.filter(f => f.status === 'failed');
    if (failedFiles.length > 0) {
      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.textContent = 'Retry failed ' + failedFiles.length;
      btn.onclick = () => this.bulkAction('retry', failedFiles);
      actionsEl.appendChild(btn);
    }

    // Skipped files: try them again with today's settings and fixes (already AV1 and what Settings still exclude stay)
    const retryable = data.files.filter(f => f.status === 'skipped' && this.canRetrySkip(f));
    if (retryable.length > 0) {
      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.textContent = 'Retry skipped ' + retryable.length;
      btn.title = 'Put the skipped files back in the queue; files that are already AV1 stay skipped';
      btn.onclick = () => this.bulkAction('retry_skipped', retryable);
      actionsEl.appendChild(btn);
    }

    // Staged files
    const stagedFiles = data.files.filter(f => f.status === 'staged');
    if (stagedFiles.length > 0) {
      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.classList.add('primary');
      btn.textContent = 'Confirm all ' + stagedFiles.length;
      btn.onclick = () => this.bulkAction('confirm', stagedFiles);
      actionsEl.appendChild(btn);
    }

    // Confirmed files
    const confirmedFiles = data.files.filter(f => f.status === 'confirmed');
    if (confirmedFiles.length > 0) {
      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.textContent = 'Undo all ' + confirmedFiles.length;
      btn.onclick = () => this.bulkAction('undo', confirmedFiles);
      actionsEl.appendChild(btn);

      const finalizeBtn = document.createElement('button');
      finalizeBtn.className = 'btn';
      finalizeBtn.textContent = 'Finalize all ' + confirmedFiles.length;
      finalizeBtn.onclick = async () => {
        // Finalize deletes the kept originals, so what comes back is their size (the AV1 copies stay)
        const freed = confirmedFiles.reduce((acc, f) => acc + (f.original_bytes || 0), 0);
        const saved = confirmedFiles.reduce((acc, f) => acc + Math.max(0, (f.original_bytes || 0) - (f.new_bytes || 0)), 0);
        const n = confirmedFiles.length + (confirmedFiles.length === 1 ? ' original' : ' originals');
        if (await KKUi.ask('Delete ' + n + '?', 'This frees ' + this.formatBytes(freed) + ' now and cannot be undone. The AV1 copies stay; they take ' +
            this.formatBytes(saved) + ' less than before.', 'Delete ' + n, true)) {
          this.bulkAction('finalize', confirmedFiles);
        }
      };
      actionsEl.appendChild(finalizeBtn);
    }

    const bodyEl = document.getElementById('detail-body');
    bodyEl.innerHTML = '<table><thead><tr><th>File</th><th>Status</th><th class="num">Before</th><th class="num">After</th><th class="num">Saved</th><th class="num" title="Quality score against the original, out of 100">VMAF</th><th class="num" title="Encoder quality level, lower is better">Level</th><th></th></tr></thead><tbody></tbody></table>';
    
    const tbody = bodyEl.querySelector('tbody');
    data.files.forEach(file => {
      const tr = document.createElement('tr');
      
      // File name
      const tdName = document.createElement('td');
      tdName.textContent = shortName(file.name || file.path.split('/').pop(), this.folder);
      tdName.title = file.name || '';
      tr.appendChild(tdName);

      // Status chip
      const statusChip = document.createElement('td');
      const statusLabel = this.getStatusLabel(file.status);
      statusChip.className = 'st';
      const dot = { pending: 'd-left', running: 'live kk-pulse', predicted: 'd-meas', staged: 'd-wait', confirmed: 'd-wait', encoded: 'd-done', skipped: 'd-skip', failed: 'd-fail' }[file.status];
      statusChip.append(KKUi.h('span', { class: 'f-word' }, KKUi.h('i', { class: 'dot ' + dot }), statusLabel));
      const why = this.reasonText(file);
      if (why) {
        // visible on phones too (a tooltip is not)
        const small = document.createElement('div');
        small.className = 'st-reason';
        small.textContent = why;
        statusChip.appendChild(small);
      }
      if (file.status === 'failed' && this.cleanError(file.error).includes('\n')) {
        // the whole message (ffmpeg's own lines) one tap away
        const more = document.createElement('details');
        more.className = 'st-error';
        const sm = document.createElement('summary');
        sm.textContent = 'Full message';
        const pre = document.createElement('pre');
        pre.textContent = this.cleanError(file.error);
        more.append(sm, pre);
        statusChip.appendChild(more);
      }
      tr.appendChild(statusChip);

      // Before
      const tdBefore = document.createElement('td');
      tdBefore.className = 'num';
      tdBefore.textContent = this.formatBytes(file.original_bytes);
      tr.appendChild(tdBefore);

      // After
      const tdAfter = document.createElement('td');
      tdAfter.className = 'num';
      let afterText = this.formatBytes(file.new_bytes);
      if (file.status === 'predicted') {
        afterText = '~' + afterText;
      }
      tdAfter.textContent = afterText;
      tr.appendChild(tdAfter);

      // Saved
      const tdSaved = document.createElement('td');
      tdSaved.className = 'num';
      tdSaved.textContent = file.saved_pct != null ? '−' + Math.round(file.saved_pct) + '%' : '–';
      tr.appendChild(tdSaved);

      // VMAF
      const tdVmaf = document.createElement('td');
      tdVmaf.className = 'num';
      tdVmaf.textContent = file.vmaf != null ? Number(file.vmaf).toFixed(1) : '–';
      tr.appendChild(tdVmaf);

      // Quality
      const tdQuality = document.createElement('td');
      tdQuality.className = 'num';
      tdQuality.textContent = file.quality || '–';
      tr.appendChild(tdQuality);

      // Actions
      const tdActions = document.createElement('td');
      if (file.status === 'staged') {
        const compareBtn = document.createElement('button');
        compareBtn.className = 'btn small';
        compareBtn.textContent = 'Compare';
        compareBtn.onclick = () => window.KKCompare.show(document.getElementById('compare'), file.path);
        tdActions.appendChild(compareBtn);

        const confirmBtn = document.createElement('button');
        confirmBtn.className = 'btn small';
        confirmBtn.textContent = 'Confirm';
        confirmBtn.onclick = (ev) => this.action(file, 'confirm', ev);
        tdActions.appendChild(confirmBtn);

        const discardBtn = document.createElement('button');
        discardBtn.className = 'btn small';
        discardBtn.textContent = 'Discard';
        discardBtn.onclick = (ev) => this.action(file, 'discard', ev);
        tdActions.appendChild(discardBtn);
      } else if (file.status === 'confirmed') {
        const compareBtn = document.createElement('button');
        compareBtn.className = 'btn small';
        compareBtn.textContent = 'Compare';
        compareBtn.onclick = () => window.KKCompare.show(document.getElementById('compare'), file.path);
        tdActions.appendChild(compareBtn);

        const undoBtn = document.createElement('button');
        undoBtn.className = 'btn small';
        undoBtn.textContent = 'Undo';
        undoBtn.onclick = (ev) => this.action(file, 'undo', ev);
        tdActions.appendChild(undoBtn);

        const finalizeBtn = document.createElement('button');
        finalizeBtn.className = 'btn small';
        finalizeBtn.textContent = 'Finalize';
        finalizeBtn.onclick = async (ev) => {
          const btn = ev.currentTarget;
          const saved = Math.max(0, (file.original_bytes || 0) - (file.new_bytes || 0));
          if (await KKUi.ask('Delete this original?', (file.name || '') + ': frees ' + this.formatBytes(file.original_bytes) +
              ' now and cannot be undone. The AV1 copy stays; it takes ' + this.formatBytes(saved) + ' less than before.', 'Delete original', true)) {
            this.action(file, 'finalize', { target: btn });
          }
        };
        tdActions.appendChild(finalizeBtn);
      } else if (file.status === 'failed' || (file.status === 'skipped' && this.canRetrySkip(file))) {
        const retryBtn = document.createElement('button');
        retryBtn.className = 'btn small';
        retryBtn.textContent = 'Retry';
        retryBtn.title = 'Put this file back in the queue';
        retryBtn.onclick = (ev) => this.action(file, 'retry', ev);
        tdActions.appendChild(retryBtn);
      } else if (file.status === 'encoded' && file.codec_after) {
        // done: the comparison frames are kept, so the result can still be looked at
        const compareBtn = document.createElement('button');
        compareBtn.className = 'btn small';
        compareBtn.textContent = 'Compare';
        compareBtn.onclick = () => window.KKCompare.show(document.getElementById('compare'), file.path);
        tdActions.appendChild(compareBtn);
      }
      tr.appendChild(tdActions);
      tr.dataset.status = file.status;
      tbody.appendChild(tr);
    });

    // opened from the Failed / Ready to finalize / Ready to confirm filter: show the first such file
    const want = this.focusStatus;
    const first = want && tbody.querySelector('tr[data-status="' + want + '"]');
    if (first) {
      first.classList.add('focus-row');
      first.scrollIntoView({ block: 'center' });
    }
  },

  // why a file was skipped or failed, in plain words
  reasonText: function(file) {
    const plain = {
      'already AV1': 'already AV1: nothing to gain',
      'HDR': 'HDR video: left alone because "Skip HDR videos" is on in Settings',
      'Dolby Vision profile 5': 'Dolby Vision profile 5 has no HDR10 picture underneath: re-encoding would get the colours wrong',
      'codec not selected': 'its codec (' + (file.codec_before || '?') + ') is not in the list of codecs to re-encode',
      'resolution too high': 'taller than the maximum height setting',
      'bitrate already low': 'was skipped as an already small file; a rescan tries it again at near-lossless quality',
      'unreadable': 'ffprobe could not read the file (damaged or still copying?)',
      'no smaller encode at target quality': 'no encode reached the target quality below the size limit; changing the target or size limit in Settings tries it again',
      'encode not smaller': 'the whole AV1 file (audio counted too) was above the size limit; changing the size limit in Settings tries it again'
    };
    if (file.status === 'skipped' && file.reason) return plain[file.reason] || file.reason;
    if (file.status === 'pending' && file.reason === 'retry') return 'put back with Retry: it is next in the queue';
    if (['staged', 'confirmed', 'encoded'].includes(file.status) && file.reason) return file.reason;
    if (file.status === 'failed') {
      const err = (file.error || '').trim();
      if (!err) return 'failed without a message';
      if (err === 'stopped') return 'stopped: the quality search or encode crashed or the service restarted';
      const lines = this.cleanError(err).split('\n').filter(Boolean);
      if (!lines.length) return 'failed, but ffmpeg logged only GPU start-up lines: Retry to try it again';
      // known causes in plain words
      if (/unknown timestamp/.test(err)) return 'the test sample could not be cut: the file has video packets without timestamps (fixed now: Retry)';
      if (/-ref\.mkv/.test(err) && /Error opening input/.test(err)) return 'the reference sample for the quality check came out broken: Retry';
      if (/^bad duration$/.test(err)) return 'the AV1 copy came out with a different length than the original, so it was not kept';
      // the first line says what happened (e.g. "ffmpeg exit code 1"); ffmpeg's own last line usually says why
      if (lines.length === 1) return lines[0].slice(0, 200);
      return (lines[0].split(':')[0] + ': ' + lines[lines.length - 1].replace(/^\[[^\]]*\]\s*/, '')).slice(0, 200);
    }
    return '';
  },

  // ffmpeg's error without the GPU driver's start-up chatter, which says nothing about the failure
  cleanError: function(err) {
    return (err || '').split('\n').filter(l => l.trim() && !/libva info:|vaGetDriverNameByIndex/.test(l) && !/^I version/.test(l)).join('\n');
  },

  getStatusLabel: function(status) {
    const map = {
      'pending': 'Pending',
      'running': 'Encoding',
      'predicted': 'Estimate',
      'staged': 'Ready to confirm',
      'confirmed': 'Confirmed',
      'encoded': 'Done',
      'skipped': 'Skipped',
      'failed': 'Failed'
    };
    return map[status] || status;
  },

  action: async function(file, action, ev) {
    const btn = (ev || window.event).target;
    btn.disabled = true;
    btn.textContent = '...';
    
    try {
      const res = await fetch('/api/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: file.path, action: action })
      });
      
      if (res.status === 409) {
        const data = await res.json().catch(() => ({}));
        KKUi.toast(data.error || 'This file is not in the state for that action.');
        this.fetchReport();  // the list may have been fixed to match the disk
        if (this.onChange) this.onChange();
        return;
      }
      
      if (!res.ok) throw new Error('Failed');
      
      this.fetchReport();
    } catch (e) {
      console.error(e);
      btn.disabled = false;
      btn.textContent = action.charAt(0).toUpperCase() + action.slice(1);
    }
  },

  // a skip that a retry can change: not "already AV1" / Dolby Vision 5 (the file itself), the rest is tried again
  canRetrySkip: function(file) {
    return !/^(already AV1|Dolby Vision profile 5)$/.test(file.reason || '');
  },

  bulkAction: async function(action, files) {
    // one call does the whole series (the server walks every file in the needed state)
    try {
      const res = await fetch('/api/folder-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ library: this.library, folder: this.folder, action: action })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || (data.failed && data.failed.length)) {
        KKUi.toast((data.failed && data.failed.length ? data.failed.length + ' of ' + files.length + ' files failed: ' + data.failed[0].error : (data.error || 'Failed')));
      } else if (data.kept) {
        KKUi.toast(data.done + ' put back in the queue; ' + data.kept + ' stay skipped because a setting still leaves them out (codec, resolution or HDR).');
      }
    } catch (e) {
      console.error(e);
    }
    this.fetchReport();
    if (this.onChange) this.onChange();
  }
};
