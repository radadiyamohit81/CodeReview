/**
 * Autoreview — Frontend Application
 *
 * Manages the review queue UI with real-time polling,
 * queue item controls (start/pause/stop), and
 * detailed results view.
 */

(function () {
  'use strict';

  // ─── State ───────────────────────────────────────
  let repos = [];
  let queueItems = [];
  let selectedJobId = null;
  let pollTimer = null;

  // ─── DOM References ──────────────────────────────
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  const inputRepo = $('#input-repo');
  const inputBranch = $('#input-branch');
  const inputBase = $('#input-base');
  const btnAdd = $('#btn-add');
  const btnClearDone = $('#btn-clear-done');
  const queueListEl = $('#queue-list');
  const queueEmptyEl = $('#queue-empty');
  const resultsTitle = $('#results-title');
  const resultsEmpty = $('#results-empty');
  const resultsContent = $('#results-content');
  const resultsActions = $('#results-actions');
  const btnCopyReport = $('#btn-copy-report');
  const resultStats = $('#result-stats');
  const findingsList = $('#findings-list');

  // ─── API Helpers ─────────────────────────────────
  async function api(method, path, body) {
    const opts = {
      method,
      headers: { 'Content-Type': 'application/json' }
    };
    if (body) opts.body = JSON.stringify(body);

    const res = await fetch(`/api${path}`, opts);
    const data = await res.json();

    if (!res.ok) throw new Error(data.error || 'API error');
    return data;
  }

  // ─── Toasts ──────────────────────────────────────
  function toast(message, type = 'info') {
    const container = $('#toast-container');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);

    setTimeout(() => {
      el.classList.add('fade-out');
      setTimeout(() => el.remove(), 300);
    }, 3000);
  }

  // ─── Load Repos ──────────────────────────────────
  async function loadRepos() {
    try {
      repos = await api('GET', '/repos');
      inputRepo.innerHTML = '<option value="">Select repository...</option>';

      for (const repo of repos) {
        const opt = document.createElement('option');
        opt.value = repo.name;
        opt.textContent = repo.name;
        if (repo.hasCustomRules) {
          opt.textContent += ` ★`;
        }
        inputRepo.appendChild(opt);
      }
    } catch (err) {
      toast('Failed to load repositories: ' + err.message, 'error');
    }
  }

  // ─── Repo Selection Handler ──────────────────────
  inputRepo.addEventListener('change', () => {
    const repoBadge = $('#repo-badge');
    const repo = repos.find(r => r.name === inputRepo.value);
    if (repo) {
      if (repo.hasCustomRules) {
        repoBadge.innerHTML = `★ Custom rules: ${repo.ruleCount} repo-specific rules`;
        repoBadge.className = 'repo-badge has-rules';
      } else {
        repoBadge.innerHTML = 'Using generic rules (22 rules)';
        repoBadge.className = 'repo-badge';
      }
    } else {
      repoBadge.innerHTML = '';
      repoBadge.className = 'repo-badge';
    }
  });

  // ─── Add to Queue ────────────────────────────────
  btnAdd.addEventListener('click', async () => {
    const repo = inputRepo.value;
    const branch = inputBranch.value.trim();
    const base = inputBase.value.trim() || 'auto';

    if (!repo) { toast('Select a repository', 'error'); return; }
    if (!branch) { toast('Enter a branch name', 'error'); return; }

    btnAdd.disabled = true;
    try {
      await api('POST', '/queue', { repo, branch, base });
      inputBranch.value = '';
      inputBase.value = '';
      toast(`Added ${repo}/${branch} to queue`, 'success');
      await refreshQueue();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btnAdd.disabled = false;
    }
  });

  // Allow Enter key to submit
  inputBranch.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') btnAdd.click();
  });

  // ─── Queue Controls ──────────────────────────────
  async function startJob(id) {
    try {
      await api('POST', `/queue/${id}/start`);
      toast('Job prioritized', 'success');
      await refreshQueue();
    } catch (err) { toast(err.message, 'error'); }
  }

  async function pauseJob(id) {
    try {
      await api('POST', `/queue/${id}/pause`);
      toast('Job paused', 'success');
      await refreshQueue();
    } catch (err) { toast(err.message, 'error'); }
  }

  async function stopJob(id) {
    try {
      await api('POST', `/queue/${id}/stop`);
      toast('Job stopped', 'success');
      await refreshQueue();
    } catch (err) { toast(err.message, 'error'); }
  }

  async function removeJob(id) {
    try {
      await api('DELETE', `/queue/${id}`);
      if (selectedJobId === id) {
        selectedJobId = null;
        showEmptyResults();
      }
      toast('Job removed', 'success');
      await refreshQueue();
    } catch (err) { toast(err.message, 'error'); }
  }

  // ─── Clear Done ──────────────────────────────────
  btnClearDone.addEventListener('click', async () => {
    try {
      await api('POST', '/queue/clear');
      if (selectedJobId) {
        const job = queueItems.find(j => j.id === selectedJobId);
        if (job && ['completed', 'stopped', 'error'].includes(job.status)) {
          selectedJobId = null;
          showEmptyResults();
        }
      }
      toast('Cleared completed items', 'success');
      await refreshQueue();
    } catch (err) { toast(err.message, 'error'); }
  });

  // ─── Render Queue ────────────────────────────────
  function renderQueue() {
    // Update stats
    const queued = queueItems.filter(j => j.status === 'queued' || j.status === 'paused').length;
    const running = queueItems.filter(j => j.status === 'running').length;
    const completed = queueItems.filter(j => j.status === 'completed').length;
    $('#count-queued').textContent = queued;
    $('#count-running').textContent = running;
    $('#count-completed').textContent = completed;

    // Render list
    if (queueItems.length === 0) {
      queueEmptyEl.style.display = 'flex';
      // Remove all queue items but keep empty state
      const existingItems = queueListEl.querySelectorAll('.queue-item');
      existingItems.forEach(el => el.remove());
      return;
    }

    queueEmptyEl.style.display = 'none';

    // Sort: running first, then queued (by priority desc), then completed
    const statusOrder = { running: 0, queued: 1, paused: 2, completed: 3, error: 4, stopped: 5 };
    const sorted = [...queueItems].sort((a, b) => {
      const orderDiff = (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9);
      if (orderDiff !== 0) return orderDiff;
      if (a.status === 'queued') return b.priority - a.priority;
      return b.id - a.id;
    });

    // Build HTML
    let html = '';
    for (const job of sorted) {
      const isActive = job.id === selectedJobId ? 'active' : '';
      const statusIcon = getStatusIcon(job.status);

      let controls = '';
      if (['queued', 'paused'].includes(job.status)) {
        controls = `
          <button class="ctrl-btn start" onclick="event.stopPropagation(); window.__startJob(${job.id})" title="Start / Prioritize">▶</button>
          ${job.status === 'queued' ? `<button class="ctrl-btn pause" onclick="event.stopPropagation(); window.__pauseJob(${job.id})" title="Pause">⏸</button>` : ''}
          <button class="ctrl-btn stop" onclick="event.stopPropagation(); window.__stopJob(${job.id})" title="Stop">⏹</button>
        `;
      } else if (job.status === 'running') {
        controls = `
          <button class="ctrl-btn pause" onclick="event.stopPropagation(); window.__pauseJob(${job.id})" title="Pause">⏸</button>
          <button class="ctrl-btn stop" onclick="event.stopPropagation(); window.__stopJob(${job.id})" title="Stop">⏹</button>
        `;
      } else if (['completed', 'stopped', 'error'].includes(job.status)) {
        controls = `
          <button class="ctrl-btn" onclick="event.stopPropagation(); window.__removeJob(${job.id})" title="Remove">✕</button>
        `;
      }

      let statsHtml = '';
      if (job.status === 'completed' && job.results && job.results.aiComments) {
        statsHtml = `
          <div class="queue-item-stats">
            <span class="queue-stat infos">🤖 ${job.results.aiComments.length} AI Comments</span>
          </div>
        `;
      }

      const progress = job.progress || (job.status === 'queued' ? 'Waiting in queue...' : '');
      const pct = job.percentage || 0;
      const progressStyle = (job.status === 'running') ? `width: ${pct}%` : `width: 0%; display: none;`;

      html += `
        <div class="queue-item status-${job.status} ${isActive}" data-id="${job.id}" onclick="window.__selectJob(${job.id})" style="position: relative; overflow: hidden;">
          <div style="position:absolute; bottom:0; left:0; height:3px; background:var(--color-running); width:${pct}%; transition:width 0.3s; z-index:0;"></div>
          <div class="queue-item-top" style="position:relative; z-index:1;">
            <div class="queue-item-info">
              <div class="queue-item-repo">${escapeHtml(job.repo)}</div>
              <div class="queue-item-branch">${escapeHtml(job.branch)}</div>
            </div>
            <div class="queue-item-status ${job.status}">
              ${statusIcon} ${job.status}
            </div>
          </div>
          <div class="queue-item-bottom" style="position:relative; z-index:1;">
            <div class="queue-item-progress">${escapeHtml(progress)}</div>
            <div class="queue-item-controls">${controls}</div>
          </div>
          ${statsHtml}
        </div>
      `;
    }

    // Only replace items, keep empty state element
    const existingItems = queueListEl.querySelectorAll('.queue-item');
    existingItems.forEach(el => el.remove());

    const wrapper = document.createElement('div');
    wrapper.innerHTML = html;
    while (wrapper.firstChild) {
      queueListEl.appendChild(wrapper.firstChild);
    }
  }

  function getStatusIcon(status) {
    switch (status) {
      case 'queued': return '⏳';
      case 'running': return '⚡';
      case 'completed': return '✅';
      case 'paused': return '⏸️';
      case 'stopped': return '⏹️';
      case 'error': return '❌';
      default: return '';
    }
  }

  // ─── Select Job → Show Results ───────────────────
  window.__selectJob = async function(id) {
    selectedJobId = id;
    renderQueue(); // Highlight active

    const job = queueItems.find(j => j.id === id);
    if (!job) return;

    if (job.status === 'completed') {
      // Fetch full results
      try {
        const fullJob = await api('GET', `/queue/${id}`);
        showResults(fullJob);
      } catch (err) {
        toast('Failed to load results', 'error');
      }
    } else if (job.status === 'running') {
      resultsTitle.textContent = `Reviewing: ${job.repo}/${job.branch}`;
      resultsEmpty.innerHTML = `
        <div class="spinner"></div>
        <p>Review in progress...</p>
        <span>${job.progress || 'Processing...'}</span>
      `;
      resultsEmpty.style.display = 'flex';
      resultsContent.style.display = 'none';
      resultsActions.style.display = 'none';
    } else if (job.status === 'error') {
      resultsTitle.textContent = `Error: ${job.repo}/${job.branch}`;
      resultsEmpty.innerHTML = `
        <svg width="48" height="48" viewBox="0 0 48 48" fill="none" opacity="0.3">
          <circle cx="24" cy="24" r="20" stroke="#ef4444" stroke-width="2"/>
          <path d="M17 17l14 14M31 17L17 31" stroke="#ef4444" stroke-width="2" stroke-linecap="round"/>
        </svg>
        <p style="color: var(--color-error);">Review Failed</p>
        <span>${escapeHtml(job.error || 'Unknown error')}</span>
      `;
      resultsEmpty.style.display = 'flex';
      resultsContent.style.display = 'none';
      resultsActions.style.display = 'none';
    } else {
      resultsTitle.textContent = `${job.repo}/${job.branch}`;
      resultsEmpty.innerHTML = `
        <svg width="80" height="80" viewBox="0 0 80 80" fill="none" opacity="0.15">
          <circle cx="40" cy="40" r="30" stroke="currentColor" stroke-width="2"/>
          <path d="M40 28v12M40 48h.01" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
        </svg>
        <p>Waiting in Queue</p>
        <span>${job.status === 'paused' ? 'Paused — click Start to resume' : 'This review will start when ready'}</span>
      `;
      resultsEmpty.style.display = 'flex';
      resultsContent.style.display = 'none';
      resultsActions.style.display = 'none';
    }
  };

  // ─── Show Results ────────────────────────────────
  function showResults(job) {
    const results = job.results;
    if (!results) return;

    resultsTitle.textContent = `${job.repo} / ${job.branch}`;
    resultsEmpty.style.display = 'none';
    resultsContent.style.display = 'block';
    resultsActions.style.display = 'flex';

    // Stats cards
    resultStats.innerHTML = `
      <div class="stat-card infos" style="grid-column: span 2;">
        <div class="stat-card-value">${(results.aiComments || []).length}</div>
        <div class="stat-card-label">AI Comments</div>
      </div>
      <div class="stat-card files">
        <div class="stat-card-value">${results.stats.filesChanged}</div>
        <div class="stat-card-label">Files Changed</div>
      </div>
      <div class="stat-card additions">
        <div class="stat-card-value">+${results.stats.totalAdditions}</div>
        <div class="stat-card-label">Additions</div>
      </div>
      <div class="stat-card deletions">
        <div class="stat-card-value">-${results.stats.totalDeletions}</div>
        <div class="stat-card-label">Deletions</div>
      </div>
    `;

    // Group findings by file
    const byFile = {};
    for (const finding of results.findings) {
      const file = finding.filePath || 'unknown';
      if (!byFile[file]) byFile[file] = [];
      byFile[file].push(finding);
    }

    let findingsHtml = '';

    // Render AI Comments Special Section
    if (results.aiComments && results.aiComments.length > 0) {
      const pushedCount = results.aiComments.filter(c => c.pushed).length;
      findingsHtml += `
        <div class="findings-group ai-suggestions-group" style="border: 1px solid var(--color-running); border-radius: 8px; margin-bottom: 24px;">
          <div class="findings-group-header" style="background: rgba(139, 92, 246, 0.1); border-bottom: 1px solid rgba(139, 92, 246, 0.2); border-radius: 8px 8px 0 0;">
            <span class="file-icon">🤖</span>
            <span class="file-name" style="color: var(--color-running)">AI Suggested Comments</span>
            <span class="file-count">${results.aiComments.length} suggestions</span>
            <div style="flex-grow:1"></div>
            <button class="btn-primary btn-sm" onclick="window.__pushSelectedComments(${job.id})" ${pushedCount === results.aiComments.length ? 'disabled style="opacity:0.5"' : ''}>
              Push Selected to PR
            </button>
          </div>
      `;

      for (const comment of results.aiComments) {
        findingsHtml += `
          <div class="finding-item ai-comment-item ${comment.pushed ? 'pushed' : ''}" style="background: var(--bg-card); display:flex; gap: 12px;">
            <div style="padding-top: 4px;">
              <input type="checkbox" class="ai-comment-checkbox" data-id="${comment.id}" ${comment.pushed ? 'disabled checked' : 'checked'} style="cursor:pointer; width:16px; height:16px; accent-color: var(--color-running);">
            </div>
            <div style="flex-grow:1">
              <div class="finding-header" style="display:flex; align-items:center; gap: 10px;">
                <span class="finding-rule" style="font-weight: 600; font-family: var(--font-mono); font-size: 0.9em; background: rgba(255,255,255,0.05); padding: 2px 6px; border-radius: 4px;">📄 ${escapeHtml(comment.filePath)}</span>
                ${comment.line ? `<span class="finding-line">Line ${comment.line}</span>` : ''}
              </div>
              <div class="finding-message" style="margin-top: 10px; color: var(--text-color); font-size: 0.95em; line-height: 1.5;">
                ${formatMessage(comment.content)}
              </div>
            </div>
            <div style="text-align: right; min-width: 80px;">
              ${comment.pushed ? '<span class="queue-stat completed">✅ Pushed</span>' : `<button class="btn-sm" style="border: 1px solid rgba(255,255,255,0.1); background: transparent; color: var(--text-color);" onclick="window.__pushSingleComment(${job.id}, '${comment.id}')">Push</button>`}
            </div>
          </div>
        `;
      }
      findingsHtml += `</div>`;
    }

    if (Object.keys(byFile).length === 0) {
      findingsHtml += `
        <div style="text-align:center; padding: 40px; color: var(--text-muted);">
          <svg width="64" height="64" viewBox="0 0 64 64" fill="none" opacity="0.15" style="margin-bottom: 12px;">
            <circle cx="32" cy="32" r="24" stroke="currentColor" stroke-width="2"/>
            <path d="M22 32l7 7 13-14" stroke="var(--color-completed)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <p style="font-size: 1.1rem; font-weight: 600; color: var(--color-completed); margin-bottom: 4px;">All Clear!</p>
          <span>No automated issues found in this review.</span>
        </div>
      `;
    } else {
      findingsHtml += `<h3 style="margin: 24px 0 16px; font-size: 1rem; color: var(--text-muted); border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">Automated Rule Findings</h3>`;
      for (const [filePath, findings] of Object.entries(byFile)) {
        // Sort by line number
        findings.sort((a, b) => (a.line || 0) - (b.line || 0));

        const errorCount = findings.filter(f => f.severity === 'error').length;
        const warnCount = findings.filter(f => f.severity === 'warning').length;
        const infoCount = findings.filter(f => f.severity === 'info').length;

        let countBadge = '';
        if (errorCount) countBadge += `<span class="queue-stat errors" style="margin-left: 6px;">🔴 ${errorCount}</span>`;
        if (warnCount) countBadge += `<span class="queue-stat warnings">🟡 ${warnCount}</span>`;
        if (infoCount) countBadge += `<span class="queue-stat infos">🔵 ${infoCount}</span>`;

        findingsHtml += `<div class="findings-group">`;
        findingsHtml += `
          <div class="findings-group-header">
            <span class="file-icon">📄</span>
            <span class="file-name">${escapeHtml(filePath)}</span>
            <span class="file-count">${findings.length} issues</span>
            ${countBadge}
          </div>
        `;

        for (const finding of findings) {
          const code = finding.content ? `<div class="finding-code">${escapeHtml(finding.content.trim())}</div>` : '';
          const suggestion = finding.suggestion
            ? `<div class="finding-suggestion">💡 ${escapeHtml(finding.suggestion)}</div>`
            : '';

          findingsHtml += `
            <div class="finding-item">
              <div class="finding-header">
                <span class="severity-badge ${finding.severity}"></span>
                <span class="finding-rule">${escapeHtml(finding.ruleId || '')}</span>
                ${finding.line ? `<span class="finding-line">Line ${finding.line}</span>` : ''}
              </div>
              <div class="finding-message">${formatMessage(finding.message || '')}</div>
              ${code}
              ${suggestion}
            </div>
          `;
        }

        findingsHtml += `</div>`;
      }
    }

    findingsList.innerHTML = findingsHtml;

    // Store report for copy
    window.__currentReport = job.markdownReport || '';
  }

  function showEmptyResults() {
    resultsTitle.textContent = 'Select a review to view results';
    resultsEmpty.innerHTML = `
      <svg width="80" height="80" viewBox="0 0 80 80" fill="none" opacity="0.15">
        <circle cx="40" cy="40" r="30" stroke="currentColor" stroke-width="2"/>
        <path d="M30 40l7 7 13-14" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <p>Review Results</p>
      <span>Click on a completed review in the queue to view findings</span>
    `;
    resultsEmpty.style.display = 'flex';
    resultsContent.style.display = 'none';
    resultsActions.style.display = 'none';
  }

  // ─── Copy Report ─────────────────────────────────
  btnCopyReport.addEventListener('click', () => {
    if (window.__currentReport) {
      navigator.clipboard.writeText(window.__currentReport)
        .then(() => toast('Report copied to clipboard!', 'success'))
        .catch(() => toast('Failed to copy', 'error'));
    }
  });

  // ─── Polling ─────────────────────────────────────
  async function refreshQueue() {
    try {
      const data = await api('GET', '/queue');
      queueItems = data.queue;
      renderQueue();

      // If viewing a running job, update its display
      if (selectedJobId) {
        const job = queueItems.find(j => j.id === selectedJobId);
        if (job) {
          if (job.status === 'completed' && resultsContent.style.display === 'none') {
            window.__selectJob(selectedJobId);
          } else if (job.status === 'running') {
            const progressEl = resultsEmpty.querySelector('span');
            if (progressEl) progressEl.textContent = job.progress || 'Processing...';
          }
        }
      }
    } catch (err) {
      // Silent fail for polling
    }
  }

  function startPolling() {
    refreshQueue();
    pollTimer = setInterval(refreshQueue, 1500);
  }

  // ─── Push Comments to Bitbucket ──────────────────
  window.__pushSingleComment = async function(jobId, commentId) {
    try {
      const res = await api('POST', `/queue/${jobId}/push`, { commentIds: [commentId] });
      if (res.errors && res.errors.length) {
        toast('Fall back logic applied due to Bitbucket server strictness.', 'warning');
      } else {
        toast(`Successfully pushed to PR`, 'success');
      }
      
      const job = queueItems.find(j => j.id === jobId);
      if (job && res.aiComments) {
        job.results.aiComments = res.aiComments;
        window.__selectJob(jobId);
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  window.__pushSelectedComments = async function(jobId) {
    const checkboxes = document.querySelectorAll('.ai-comment-checkbox:checked:not(:disabled)');
    const commentIds = Array.from(checkboxes).map(cb => cb.dataset.id);

    if (commentIds.length === 0) {
      return toast('No unpushed comments selected', 'info');
    }

    try {
      toast(`Pushing ${commentIds.length} comments to PR...`, 'info');
      const res = await api('POST', `/queue/${jobId}/push`, { commentIds });
      
      if (res.errors && res.errors.length) {
        toast(`Pushed ${res.pushedCount}, but Bitbucket API strictness fell back to PR comments on some.`, 'warning');
      } else {
        toast(`Successfully pushed ${res.pushedCount} comments!`, 'success');
      }
      
      const job = queueItems.find(j => j.id === jobId);
      if (job && res.aiComments) {
        job.results.aiComments = res.aiComments;
        window.__selectJob(jobId);
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  // ─── Expose controls to global ───────────────────
  window.__startJob = startJob;
  window.__pauseJob = pauseJob;
  window.__stopJob = stopJob;
  window.__removeJob = removeJob;

  // ─── Helpers ─────────────────────────────────────
  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function formatMessage(msg) {
    // Convert markdown bold to HTML
    return escapeHtml(msg)
      .replace(/\*\*\[([^\]]+)\]\*\*/g, '<strong style="color: var(--text-accent);">[$1]</strong>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code style="font-family: var(--font-mono); font-size: 0.8em; background: var(--bg-input); padding: 1px 5px; border-radius: 3px;">$1</code>');
  }

  // ─── Initialize ──────────────────────────────────
  async function init() {
    await loadRepos();
    startPolling();
  }

  init();

})();
