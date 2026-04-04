(function () {
  'use strict';

  // --------------- State ---------------
  var repos = [];
  var queueItems = [];
  var selectedJobId = null;
  var appConfig = { aiProvider: 'copilot', vcsProvider: 'auto' };
  var sseConnections = {}; // jobId -> EventSource
  var currentTab = 'queue'; // 'queue' | 'history'

  // --------------- DOM refs ---------------
  function $(sel) { return document.querySelector(sel); }

  var inputRepo = $('#input-repo');
  var inputBranch = $('#input-branch');
  var inputBase = $('#input-base');
  var btnAdd = $('#btn-add');
  var btnClearDone = $('#btn-clear-done');
  var queueListEl = $('#queue-list');
  var queueEmptyEl = $('#queue-empty');
  var resultsTitle = $('#results-title');
  var resultsEmpty = $('#results-empty');
  var resultsContent = $('#results-content');
  var resultsActions = $('#results-actions');
  var btnCopyReport = $('#btn-copy-report');
  var resultStats = $('#result-stats');
  var findingsList = $('#findings-list');
  var selectProvider = $('#select-ai-provider');
  var selectModel    = $('#select-ai-model');
  var modelWrap      = $('#model-select-wrap');

  // History tab elements
  var tabQueue       = $('#tab-queue');
  var tabHistory     = $('#tab-history');
  var addForm        = $('#add-form');
  var historyPanel   = $('#history-panel');
  var historyList    = $('#history-list');
  var historyEmpty   = $('#history-empty');
  var btnClearDoneEl = $('#btn-clear-done');

  // Track per-provider model lists from the last /api/providers response
  var providerMeta = {}; // { id -> { models[], currentModel } }

  // --------------- Tab switching ---------------
  tabQueue.addEventListener('click', function () { switchTab('queue'); });
  tabHistory.addEventListener('click', function () { switchTab('history'); });

  function switchTab(tab) {
    currentTab = tab;
    if (tab === 'queue') {
      tabQueue.classList.add('active');
      tabHistory.classList.remove('active');
      addForm.style.display = '';
      $('#queue-list').style.display = '';
      historyPanel.style.display = 'none';
      btnClearDoneEl.style.display = '';
    } else {
      tabHistory.classList.add('active');
      tabQueue.classList.remove('active');
      addForm.style.display = 'none';
      $('#queue-list').style.display = 'none';
      historyPanel.style.display = 'flex';
      btnClearDoneEl.style.display = 'none';
      loadHistory();
    }
  }

  // --------------- API helper ---------------
  function api(method, endpoint, body) {
    var opts = { method: method, headers: { 'Content-Type': 'application/json' } };
    if (body) opts.body = JSON.stringify(body);
    return fetch('/api' + endpoint, opts).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok) throw new Error(data.error || 'API error');
        return data;
      });
    });
  }

  // --------------- Toast ---------------
  function toast(msg, type) {
    type = type || 'info';
    var container = $('#toast-container');
    var el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(function () {
      el.classList.add('fade-out');
      setTimeout(function () { el.remove(); }, 300);
    }, 4000);
  }

  // --------------- Escape HTML ---------------
  function esc(str) {
    var div = document.createElement('div');
    div.textContent = String(str || '');
    return div.innerHTML;
  }

  // --------------- Simple markdown ---------------
  function fmt(text) {
    return esc(text)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\n/g, '<br>');
  }

  // --------------- Load config + providers/model dropdowns ---------------
  function populateModels(providerId) {
    var meta = providerMeta[providerId];
    if (!meta || !meta.models || meta.models.length === 0) {
      modelWrap.style.display = 'none';
      return;
    }
    modelWrap.style.display = '';
    selectModel.innerHTML = '';
    meta.models.forEach(function (m) {
      var opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.label || m.id;
      if (m.id === meta.currentModel) opt.selected = true;
      selectModel.appendChild(opt);
    });
  }

  function loadAppConfig() {
    api('GET', '/providers').then(function (data) {
      appConfig.aiProvider = data.current;
      // Cache all provider metadata
      data.providers.forEach(function (p) {
        providerMeta[p.id] = { models: p.models || [], currentModel: p.currentModel };
      });
      // Populate provider dropdown
      selectProvider.innerHTML = '';
      data.providers.forEach(function (p) {
        var opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.id;
        opt.title = p.description || '';
        if (p.id === data.current) opt.selected = true;
        selectProvider.appendChild(opt);
      });
      // Populate model dropdown for the active provider
      populateModels(data.current);
    }).catch(function () {
      api('GET', '/config').then(function (cfg) {
        appConfig = cfg;
        selectProvider.innerHTML = '<option value="' + esc(cfg.aiProvider) + '">' + esc(cfg.aiProvider) + '</option>';
        modelWrap.style.display = 'none';
      }).catch(function () {});
    });
  }

  // Provider switch
  selectProvider.addEventListener('change', function () {
    var chosen = selectProvider.value;
    if (!chosen || chosen === appConfig.aiProvider) return;
    api('PATCH', '/config', { aiProvider: chosen })
      .then(function (data) {
        appConfig.aiProvider = data.aiProvider;
        // Update model dropdown for new provider (keep server-side current model)
        if (providerMeta[chosen]) {
          providerMeta[chosen].currentModel = data.aiModel;
        }
        populateModels(chosen);
        toast('Switched to ' + data.aiProvider + ' / ' + data.aiModel, 'success');
      })
      .catch(function (err) {
        toast('Could not switch provider: ' + err.message, 'error');
        selectProvider.value = appConfig.aiProvider;
      });
  });

  // Model switch
  selectModel.addEventListener('change', function () {
    var chosen = selectModel.value;
    var currentModel = providerMeta[appConfig.aiProvider] && providerMeta[appConfig.aiProvider].currentModel;
    if (!chosen || chosen === currentModel) return;
    api('PATCH', '/config', { aiModel: chosen })
      .then(function (data) {
        if (providerMeta[appConfig.aiProvider]) {
          providerMeta[appConfig.aiProvider].currentModel = data.aiModel;
        }
        toast('Model → ' + data.aiModel, 'success');
      })
      .catch(function (err) {
        toast('Could not switch model: ' + err.message, 'error');
        // revert
        if (providerMeta[appConfig.aiProvider]) {
          selectModel.value = providerMeta[appConfig.aiProvider].currentModel || '';
        }
      });
  });

  // --------------- Load repos ---------------
  function loadRepos() {
    api('GET', '/repos').then(function (data) {
      repos = data;
      inputRepo.innerHTML = '<option value="">Select repository...</option>';
      data.forEach(function (r) {
        var opt = document.createElement('option');
        opt.value = r.name;
        opt.textContent = r.hasCustomRules ? r.name + ' \u2605' : r.name;
        inputRepo.appendChild(opt);
      });
    }).catch(function (err) {
      toast('Could not load repos: ' + err.message, 'error');
    });
  }

  // --------------- Add to queue ---------------
  btnAdd.addEventListener('click', function () {
    var repo = inputRepo.value;
    var branch = inputBranch.value.trim();
    var base = inputBase.value.trim() || 'auto';

    if (!repo) { toast('Select a repository', 'error'); return; }
    if (!branch) { toast('Enter a branch name', 'error'); return; }

    btnAdd.disabled = true;
    api('POST', '/queue', { repo: repo, branch: branch, base: base })
      .then(function (job) {
        inputBranch.value = '';
        inputBase.value = '';
        toast('Added ' + repo + '/' + branch + ' to queue', 'success');
        subscribeSSE(job.id);
        return refreshQueue();
      })
      .catch(function (err) { toast(err.message, 'error'); })
      .finally(function () { btnAdd.disabled = false; });
  });

  inputBranch.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') btnAdd.click();
  });

  // --------------- SSE ---------------
  function subscribeSSE(jobId) {
    if (sseConnections[jobId]) return;
    var es = new EventSource('/api/queue/' + jobId + '/progress');
    sseConnections[jobId] = es;

    es.addEventListener('progress', function (e) {
      var d = JSON.parse(e.data);
      var job = findJob(d.id);
      if (job) {
        job.status = d.status;
        job.step = d.step;
        job.totalSteps = d.totalSteps;
        job.progress = d.progress;
        job.percentage = d.percentage;
        renderQueue();
        if (selectedJobId === jobId && job.status === 'running') {
          updateRunningView(job);
        }
      }
    });

    es.addEventListener('complete', function (e) {
      var d = JSON.parse(e.data);
      closeSSE(d.id);
      refreshQueue().then(function () {
        if (selectedJobId === jobId) selectJob(jobId);
      });
    });

    es.addEventListener('error', function () {
      closeSSE(jobId);
    });
  }

  function closeSSE(jobId) {
    if (sseConnections[jobId]) {
      try { sseConnections[jobId].close(); } catch (_) {}
      delete sseConnections[jobId];
    }
  }

  function findJob(id) {
    for (var i = 0; i < queueItems.length; i++) {
      if (queueItems[i].id === id) return queueItems[i];
    }
    return null;
  }

  // --------------- Queue controls ---------------
  function startJob(id) {
    api('POST', '/queue/' + id + '/start').then(function () {
      toast('Re-queued', 'success');
      subscribeSSE(id);
      return refreshQueue();
    }).catch(function (e) { toast(e.message, 'error'); });
  }

  function pauseJob(id) {
    api('POST', '/queue/' + id + '/pause').then(function () {
      closeSSE(id);
      toast('Paused', 'success');
      return refreshQueue();
    }).catch(function (e) { toast(e.message, 'error'); });
  }

  function stopJob(id) {
    api('POST', '/queue/' + id + '/stop').then(function () {
      closeSSE(id);
      toast('Stopped', 'success');
      return refreshQueue();
    }).catch(function (e) { toast(e.message, 'error'); });
  }

  function removeJob(id) {
    api('DELETE', '/queue/' + id).then(function () {
      closeSSE(id);
      if (selectedJobId === id) { selectedJobId = null; showEmptyResults(); }
      toast('Removed', 'success');
      return refreshQueue();
    }).catch(function (e) { toast(e.message, 'error'); });
  }

  // Expose to onclick handlers in HTML
  window.__startJob = startJob;
  window.__pauseJob = pauseJob;
  window.__stopJob = stopJob;
  window.__removeJob = removeJob;

  btnClearDone.addEventListener('click', function () {
    api('POST', '/queue/clear').then(function () {
      toast('Cleared', 'success');
      return refreshQueue();
    }).catch(function (e) { toast(e.message, 'error'); });
  });

  // --------------- Refresh queue ---------------
  function refreshQueue() {
    return api('GET', '/queue').then(function (data) {
      queueItems = data.queue;
      // Auto-subscribe running jobs
      queueItems.forEach(function (j) {
        if (j.status === 'running' && !sseConnections[j.id]) {
          subscribeSSE(j.id);
        }
      });
      renderQueue();
    }).catch(function () {});
  }

  // --------------- Render queue ---------------
  function renderQueue() {
    var queued = 0, running = 0, completed = 0;
    queueItems.forEach(function (j) {
      if (j.status === 'queued' || j.status === 'paused') queued++;
      if (j.status === 'running') running++;
      if (j.status === 'completed') completed++;
    });
    $('#count-queued').textContent = queued;
    $('#count-running').textContent = running;
    $('#count-completed').textContent = completed;

    if (queueItems.length === 0) {
      queueEmptyEl.style.display = 'flex';
      clearQueueItems();
      return;
    }
    queueEmptyEl.style.display = 'none';

    var statusOrder = { running: 0, queued: 1, paused: 2, completed: 3, error: 4, stopped: 5 };
    var sorted = queueItems.slice().sort(function (a, b) {
      var oa = statusOrder[a.status] || 9;
      var ob = statusOrder[b.status] || 9;
      return oa - ob || b.id - a.id;
    });

    var icons = {
      queued: '\u23F3', running: '\u26A1', completed: '\u2705',
      paused: '\u23F8\uFE0F', stopped: '\u23F9\uFE0F', error: '\u274C'
    };

    var html = '';
    sorted.forEach(function (job) {
      var pct = job.percentage || 0;
      var step = job.step || 0;
      var total = job.totalSteps || 6;
      var isActive = (job.id === selectedJobId) ? ' active' : '';
      var controls = buildControls(job);
      var commentBadge = '';

      if (job.status === 'completed' && job.results && job.results.aiComments) {
        var count = job.results.aiComments.length;
        commentBadge = '<div class="queue-item-stats">' +
          '<span class="queue-stat infos">\uD83E\uDD16 ' + count + ' comments</span>' +
          '</div>';
      }

      html += '<div class="queue-item status-' + job.status + isActive + '" onclick="window.__selectJob(' + job.id + ')">' +
        '<div class="queue-item-top">' +
          '<div class="queue-item-info">' +
            '<div class="queue-item-repo">' + esc(job.repo) + '</div>' +
            '<div class="queue-item-branch">' + esc(job.branch) + '</div>' +
          '</div>' +
          '<div class="queue-item-status ' + job.status + '">' +
            (icons[job.status] || '') + ' ' + job.status +
            (job.status === 'running' ? ' (' + step + '/' + total + ')' : '') +
          '</div>' +
        '</div>' +
        '<div class="queue-item-bottom">' +
          '<div class="queue-item-progress">' + esc(job.progress || '') + '</div>' +
          '<div class="queue-item-controls">' + controls + '</div>' +
        '</div>' +
        (job.status === 'running' ? '<div style="height:3px;background:var(--color-running);width:' + pct + '%;transition:width .4s"></div>' : '') +
        commentBadge +
        '</div>';
    });

    clearQueueItems();
    var tmp = document.createElement('div');
    tmp.innerHTML = html;
    while (tmp.firstChild) queueListEl.appendChild(tmp.firstChild);
  }

  function clearQueueItems() {
    var items = queueListEl.querySelectorAll('.queue-item');
    for (var i = 0; i < items.length; i++) items[i].remove();
  }

  function buildControls(job) {
    var s = job.status;
    var id = job.id;

    if (s === 'running') {
      return btn(id, 'pause', '\u23F8', 'Pause') + btn(id, 'stop', '\u23F9', 'Cancel');
    }
    if (s === 'queued') {
      return btn(id, 'pause', '\u23F8', 'Pause') + btn(id, 'stop', '\u23F9', 'Cancel');
    }
    if (s === 'paused') {
      return btn(id, 'start', '\u25B6 Resume', 'Resume') + btn(id, 'stop', '\u23F9', 'Stop');
    }
    if (s === 'error' || s === 'stopped') {
      return btn(id, 'start', '\u21BA Retry', 'Retry') + btn(id, 'remove', '\u2715', 'Remove');
    }
    if (s === 'completed') {
      return btn(id, 'remove', '\u2715', 'Remove');
    }
    return '';
  }

  function btn(id, action, label, title) {
    var fn = (action === 'remove') ? '__removeJob' :
             (action === 'start')  ? '__startJob' :
             (action === 'pause')  ? '__pauseJob' :
             (action === 'stop')   ? '__stopJob' : '__startJob';
    return '<button class="ctrl-btn" onclick="event.stopPropagation();window.' + fn + '(' + id + ')" title="' + title + '">' + label + '</button>';
  }

  // --------------- Update running view ---------------
  function updateRunningView(job) {
    var text = resultsEmpty.querySelector('.rp-text');
    var bar = resultsEmpty.querySelector('.rp-bar');
    var stepEl = resultsEmpty.querySelector('.rp-step');
    if (text) text.textContent = job.progress || 'Processing...';
    if (bar) bar.style.width = (job.percentage || 0) + '%';
    if (stepEl) stepEl.textContent = 'Step ' + (job.step || 0) + ' of ' + (job.totalSteps || 6);
  }

  // --------------- Select job ---------------
  function selectJob(id) {
    selectedJobId = id;
    renderQueue();
    var job = findJob(id);
    if (!job) return;

    if (job.status === 'completed') {
      api('GET', '/queue/' + id).then(function (full) {
        showResults(full);
      }).catch(function (err) {
        toast('Failed to load results: ' + err.message, 'error');
      });

    } else if (job.status === 'running') {
      resultsTitle.textContent = 'Reviewing: ' + job.repo + ' / ' + job.branch;
      resultsEmpty.innerHTML =
        '<div class="spinner"></div>' +
        '<p>AI Review in progress</p>' +
        '<span class="rp-text">' + esc(job.progress || 'Processing...') + '</span>' +
        '<div style="width:260px;margin:12px auto;background:rgba(255,255,255,0.08);border-radius:6px;height:6px;overflow:hidden;">' +
          '<div class="rp-bar" style="height:100%;background:var(--color-running);border-radius:6px;transition:width .4s;width:' + (job.percentage || 0) + '%"></div>' +
        '</div>' +
        '<span class="rp-step" style="font-size:.78em;opacity:.6">Step ' + (job.step || 0) + ' of ' + (job.totalSteps || 6) + '</span>';
      resultsEmpty.style.display = 'flex';
      resultsContent.style.display = 'none';
      resultsActions.style.display = 'none';
      subscribeSSE(id);

    } else if (job.status === 'error') {
      resultsTitle.textContent = 'Error: ' + job.repo + ' / ' + job.branch;
      resultsEmpty.innerHTML =
        '<p style="color:var(--color-error);">\u274C Review Failed</p>' +
        '<span>' + esc(job.error || 'Unknown error') + '</span>' +
        '<button class="btn-primary" style="margin-top:16px" onclick="window.__startJob(' + job.id + ')">\u21BA Retry</button>';
      resultsEmpty.style.display = 'flex';
      resultsContent.style.display = 'none';
      resultsActions.style.display = 'none';

    } else {
      resultsTitle.textContent = job.repo + ' / ' + job.branch;
      resultsEmpty.innerHTML = '<p>' + job.status + '</p><span>' + esc(job.progress || '') + '</span>';
      resultsEmpty.style.display = 'flex';
      resultsContent.style.display = 'none';
      resultsActions.style.display = 'none';
    }
  }

  window.__selectJob = selectJob;

  // --------------- Show results ---------------
  function showResults(job) {
    var r = job.results;
    if (!r) return;

    resultsTitle.textContent = job.repo + ' / ' + job.branch;
    resultsEmpty.style.display = 'none';
    resultsContent.style.display = 'block';
    resultsActions.style.display = 'flex';

    var comments = r.aiComments || [];
    var errors = comments.filter(function (c) { return c.severity === 'error'; }).length;
    var warnings = comments.filter(function (c) { return c.severity === 'warning'; }).length;
    var pushed = comments.filter(function (c) { return c.pushed; }).length;

    // Stats cards
    resultStats.innerHTML =
      '<div class="stat-card infos"><div class="stat-card-value">' + comments.length + '</div><div class="stat-card-label">AI Comments</div></div>' +
      '<div class="stat-card files"><div class="stat-card-value">' + r.stats.filesChanged + '</div><div class="stat-card-label">Files</div></div>' +
      '<div class="stat-card additions"><div class="stat-card-value">+' + r.stats.totalAdditions + '</div><div class="stat-card-label">Added</div></div>' +
      '<div class="stat-card deletions"><div class="stat-card-value">-' + r.stats.totalDeletions + '</div><div class="stat-card-label">Removed</div></div>' +
      (errors ? '<div class="stat-card errors"><div class="stat-card-value">' + errors + '</div><div class="stat-card-label">Blocking</div></div>' : '') +
      (warnings ? '<div class="stat-card warnings"><div class="stat-card-value">' + warnings + '</div><div class="stat-card-label">Warnings</div></div>' : '');

    if (comments.length === 0) {
      findingsList.innerHTML =
        '<div style="text-align:center;padding:48px;color:var(--text-muted);">' +
        '<p style="font-size:1.1rem;font-weight:600;color:var(--color-completed);">\u2705 Looks Good!</p>' +
        '<span>No issues found by the AI reviewer.</span></div>';
      window.__currentReport = buildReport(job);
      return;
    }

    // Group comments by file
    var sevOrder = { error: 0, warning: 1, info: 2, praise: 3 };
    var sevIcon = { error: '\uD83D\uDD34', warning: '\uD83D\uDFE1', info: '\uD83D\uDD35', praise: '\u2728' };
    var sevColor = { error: 'var(--color-error)', warning: 'var(--color-warning)', info: 'var(--color-info)', praise: 'var(--color-completed)' };

    var byFile = {};
    comments.forEach(function (c) {
      var f = c.filePath || 'unknown';
      if (!byFile[f]) byFile[f] = [];
      byFile[f].push(c);
    });

    var fileNames = Object.keys(byFile);
    fileNames.sort(function (a, b) {
      var wa = Math.min.apply(null, byFile[a].map(function (c) { return sevOrder[c.severity] || 9; }));
      var wb = Math.min.apply(null, byFile[b].map(function (c) { return sevOrder[c.severity] || 9; }));
      return wa - wb;
    });

    var unpushed = comments.filter(function (c) { return !c.pushed; }).length;

    // Toolbar
    var html = '<div id="ai-review-toolbar" style="display:flex;align-items:center;gap:10px;padding:12px 0 16px;border-bottom:1px solid var(--border-color);margin-bottom:16px;flex-wrap:wrap;">' +
      '<span style="font-weight:600">\uD83E\uDD16 AI Review</span>' +
      (r.aiProvider ? '<span style="font-size:.78em;opacity:.5;border:1px solid rgba(255,255,255,.1);padding:2px 7px;border-radius:4px;">via ' + esc(r.aiProvider) + '</span>' : '') +
      '<span style="font-size:.82em;opacity:.65">' + comments.length + ' comments across ' + fileNames.length + ' file(s)</span>' +
      '<div style="flex:1"></div>' +
      '<button class="btn-sm" onclick="window.__selectAllComments(true)">Select All</button>' +
      '<button class="btn-sm" onclick="window.__selectAllComments(false)">Deselect All</button>' +
      '<button class="btn-primary btn-sm" id="btn-push-selected" onclick="window.__pushSelectedComments(' + job.id + ')"' +
        (unpushed === 0 ? ' disabled style="opacity:.45"' : '') +
      '>Push Selected (' + unpushed + ')</button>' +
      '</div>';

    // Per-file groups
    fileNames.forEach(function (filePath) {
      var fileComments = byFile[filePath].slice();
      fileComments.sort(function (a, b) {
        return (sevOrder[a.severity] || 9) - (sevOrder[b.severity] || 9) || (a.line || 0) - (b.line || 0);
      });

      html += '<div class="findings-group" style="margin-bottom:20px;">';
      html += '<div class="findings-group-header">';
      html += '<span class="file-icon">\uD83D\uDCC4</span>';
      html += '<span class="file-name" style="font-family:var(--font-mono);font-size:.88em">' + esc(filePath) + '</span>';
      html += '<span class="file-count">' + fileComments.length + ' comment' + (fileComments.length > 1 ? 's' : '') + '</span>';
      html += '</div>';

      fileComments.forEach(function (c) {
        var icon = sevIcon[c.severity] || '\uD83D\uDD35';
        var color = sevColor[c.severity] || '';
        var catBadge = c.category
          ? '<span style="font-size:.7em;opacity:.45;border:1px solid rgba(255,255,255,.08);padding:1px 5px;border-radius:3px;margin-left:4px">' + esc(c.category) + '</span>'
          : '';
        // Prefix badge styling
        var prefixColors = {
          blocker:    { bg: 'rgba(239,68,68,.18)',    text: '#f87171' },
          suggestion: { bg: 'rgba(251,191,36,.15)',   text: '#fbbf24' },
          consider:   { bg: 'rgba(167,139,250,.15)',  text: '#c4b5fd' },
          nit:        { bg: 'rgba(148,163,184,.12)',  text: '#94a3b8' },
          question:   { bg: 'rgba(56,189,248,.15)',   text: '#38bdf8' },
          FYI:        { bg: 'rgba(99,102,241,.15)',   text: '#818cf8' },
          praise:     { bg: 'rgba(34,197,94,.15)',    text: '#4ade80' },
        };
        var px = c.prefix || (c.severity === 'error' ? 'blocker' : c.severity === 'praise' ? 'praise' : c.severity === 'warning' ? 'suggestion' : 'nit');
        var pxStyle = prefixColors[px] || prefixColors.nit;
        var prefixBadge = '<span style="font-size:.72em;font-weight:700;letter-spacing:.04em;text-transform:lowercase;background:' + pxStyle.bg + ';color:' + pxStyle.text + ';border-radius:4px;padding:2px 7px;font-family:var(--font-mono)">' + esc(px) + '</span>';
        html += '<div class="finding-item ai-comment-item' + (c.pushed ? ' pushed' : '') + '" data-file="' + esc(filePath) + '" style="display:flex;gap:12px;align-items:flex-start">';

        // Checkbox
        html += '<div style="padding-top:3px;flex-shrink:0">';
        html += '<input type="checkbox" class="ai-comment-checkbox" data-id="' + c.id + '"';
        if (c.pushed) html += ' disabled checked';
        else html += ' checked';
        html += ' style="cursor:pointer;width:15px;height:15px">';
        html += '</div>';

        // Content
        html += '<div style="flex:1;min-width:0">';
        // Header
        html += '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">';
        html += prefixBadge;
        html += '<span style="font-weight:600;font-size:.88em;color:' + color + '">' + esc(c.title || c.severity) + '</span>';
        html += catBadge;
        if (c.line) {
          html += '<span class="finding-line">Line ' + c.line + '</span>';
        }
        html += '</div>';
        // Body
        html += '<div class="finding-message" style="font-size:.92em;line-height:1.6">' + fmt(c.content || '') + '</div>';
        // Suggestion
        if (c.suggestion) {
          html += '<div class="finding-suggestion" style="margin-top:8px;padding:8px 12px;background:rgba(255,255,255,.03);border-left:3px solid rgba(167,139,250,.4);border-radius:0 4px 4px 0;font-size:.87em">';
          html += '\uD83D\uDCA1 <strong>Suggestion:</strong> ' + fmt(c.suggestion);
          html += '</div>';
        }
        // Inline diff context
        if (c.diffContext && c.diffContext.length > 0) {
          var diffId = 'diff-' + c.id;
          html += '<div style="margin-top:10px">';
          html += '<button class="btn-sm" style="font-size:.74em;padding:2px 8px;opacity:.65" onclick="event.stopPropagation();var el=document.getElementById(\'' + diffId + '\');el.style.display=el.style.display===\'none\'?\'\':\'none\'">';
          html += '&#60;/&#62; Show diff context</button>';
          html += '<div id="' + diffId + '" style="display:none;margin-top:6px;border-radius:6px;overflow:hidden;border:1px solid rgba(255,255,255,.08)">';
          html += '<div style="background:rgba(0,0,0,.35);padding:4px 10px;font-size:.7em;font-family:var(--font-mono);opacity:.5">' + esc(c.filePath) + (c.line ? ':' + c.line : '') + '</div>';
          html += '<pre style="margin:0;overflow-x:auto;font-family:var(--font-mono);font-size:.8em;line-height:1.55">';
          c.diffContext.forEach(function (dl) {
            var bg = dl.type === 'add' ? 'rgba(34,197,94,.12)' : dl.type === 'del' ? 'rgba(239,68,68,.12)' : 'transparent';
            var col = dl.type === 'add' ? '#4ade80' : dl.type === 'del' ? '#f87171' : 'rgba(255,255,255,.55)';
            var prefix = dl.type === 'add' ? '+' : dl.type === 'del' ? '-' : ' ';
            var ln = dl.lineNumber ? String(dl.lineNumber).padStart(4, ' ') : '    ';
            html += '<div style="background:' + bg + ';color:' + col + ';padding:1px 10px;white-space:pre">' +
              '<span style="opacity:.4;user-select:none;font-size:.9em">' + ln + ' ' + prefix + ' </span>' +
              esc(dl.content || '') +
              '</div>';
          });
          html += '</pre>';
          html += '</div>';
          html += '</div>';
        }
        html += '</div>';

        // Push button
        html += '<div style="flex-shrink:0;min-width:72px;text-align:right">';
        if (c.pushed) {
          html += '<span style="font-size:.78em;color:var(--color-completed)">\u2705 Pushed</span>';
        } else {
          html += '<button class="btn-sm" onclick="window.__pushSingleComment(' + job.id + ',\'' + c.id + '\')" style="font-size:.8em">Push</button>';
        }
        html += '</div>';

        html += '</div>'; // .finding-item
      });

      html += '</div>'; // .findings-group
    });

    findingsList.innerHTML = html;
    window.__currentReport = buildReport(job);
  }

  // --------------- Select / deselect all ---------------
  window.__selectAllComments = function (checked) {
    var boxes = document.querySelectorAll('.ai-comment-checkbox:not(:disabled)');
    for (var i = 0; i < boxes.length; i++) boxes[i].checked = checked;
    updatePushBtnCount();
  };

  function updatePushBtnCount() {
    var checked = document.querySelectorAll('.ai-comment-checkbox:checked:not(:disabled)').length;
    var btn = document.getElementById('btn-push-selected');
    if (btn) {
      btn.textContent = 'Push Selected (' + checked + ')';
      btn.disabled = checked === 0;
      btn.style.opacity = checked === 0 ? '.45' : '';
    }
  }

  // Live-update count when checkboxes toggle
  document.addEventListener('change', function (e) {
    if (e.target.classList.contains('ai-comment-checkbox')) updatePushBtnCount();
  });

  // --------------- Push comments ---------------
  window.__pushSingleComment = function (jobId, commentId) {
    api('POST', '/queue/' + jobId + '/push', { commentIds: [commentId] })
      .then(function (res) {
        var msg = (res.errors && res.errors.length)
          ? 'Posted as general comment (inline not accepted)'
          : 'Pushed to ' + (res.vcsProvider || 'PR');
        toast(msg, (res.errors && res.errors.length) ? 'warning' : 'success');
        refreshAndRender(jobId);
      })
      .catch(function (e) { toast(e.message, 'error'); });
  };

  window.__pushSelectedComments = function (jobId) {
    var boxes = document.querySelectorAll('.ai-comment-checkbox:checked:not(:disabled)');
    var ids = [];
    for (var i = 0; i < boxes.length; i++) ids.push(boxes[i].dataset.id);
    if (ids.length === 0) { toast('No comments selected', 'info'); return; }

    toast('Pushing ' + ids.length + ' comment(s)...', 'info');
    api('POST', '/queue/' + jobId + '/push', { commentIds: ids })
      .then(function (res) {
        var msg = 'Pushed ' + res.pushedCount + ' comment(s) to ' + (res.vcsProvider || 'PR');
        toast(msg, 'success');
        refreshAndRender(jobId);
      })
      .catch(function (e) { toast(e.message, 'error'); });
  };

  function refreshAndRender(jobId) {
    api('GET', '/queue/' + jobId).then(function (full) {
      showResults(full);
    }).catch(function () {});
  }

  // --------------- Empty results ---------------
  function showEmptyResults() {
    resultsTitle.textContent = 'Select a review to view results';
    resultsEmpty.innerHTML = '<p>Review Results</p><span>Click a completed review to view findings</span>';
    resultsEmpty.style.display = 'flex';
    resultsContent.style.display = 'none';
    resultsActions.style.display = 'none';
  }

  // --------------- Copy report ---------------
  btnCopyReport.addEventListener('click', function () {
    if (window.__currentReport) {
      navigator.clipboard.writeText(window.__currentReport)
        .then(function () { toast('Copied!', 'success'); })
        .catch(function () { toast('Copy failed', 'error'); });
    }
  });

  // --------------- Build markdown report ---------------
  function buildReport(job) {
    var r = job.results;
    if (!r) return '';

    var lines = [
      '# Code Review Report',
      '',
      '**Repo:** ' + r.repoName + '  **Branch:** ' + r.branchName,
      '**AI Provider:** ' + (r.aiProvider || 'n/a'),
      '**Reviewed:** ' + r.timestamp,
      '',
      '## Summary',
      '| Metric | Value |',
      '|--------|-------|',
      '| Files | ' + r.stats.filesChanged + ' |',
      '| +Lines | ' + r.stats.totalAdditions + ' |',
      '| -Lines | ' + r.stats.totalDeletions + ' |',
      '| AI Comments | ' + (r.aiComments || []).length + ' |',
      ''
    ];

    var comments = r.aiComments || [];
    if (comments.length > 0) {
      lines.push('## AI Comments');
      lines.push('');
      comments.forEach(function (c) {
        lines.push('### ' + (c.title || 'Comment'));
        lines.push('**File:** ' + c.filePath + (c.line ? '  **Line:** ' + c.line : ''));
        lines.push('**Severity:** ' + c.severity + (c.category ? '  **Category:** ' + c.category : ''));
        lines.push('');
        lines.push(c.content || '');
        if (c.suggestion) lines.push('', '> **Suggestion:** ' + c.suggestion);
        lines.push('', '---', '');
      });
    }

    return lines.join('\n');
  }

  // --------------- History ---------------

  function loadHistory() {
    historyList.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:.85em">Loading…</div>';
    historyEmpty.style.display = 'none';
    api('GET', '/history').then(function (reviews) {
      if (!reviews || reviews.length === 0) {
        historyList.innerHTML = '';
        historyEmpty.style.display = 'flex';
        return;
      }
      historyEmpty.style.display = 'none';

      // Group by repo
      var byRepo = {};
      reviews.forEach(function (r) {
        if (!byRepo[r.repo]) byRepo[r.repo] = [];
        byRepo[r.repo].push(r);
      });

      var html = '';
      Object.keys(byRepo).forEach(function (repo) {
        html += '<div style="margin-bottom:4px">';
        html += '<div style="padding:8px 14px 4px;font-size:.75em;font-weight:600;letter-spacing:.06em;text-transform:uppercase;opacity:.45;color:var(--text-muted)">' + esc(repo) + '</div>';
        byRepo[repo].forEach(function (r) {
          var date = r.savedAt ? new Date(r.savedAt).toLocaleString() : '—';
          var stats = r.stats ? ('+' + r.stats.totalAdditions + ' -' + r.stats.totalDeletions) : '';
          html += '<div class="history-item" onclick="window.__openHistoryReview(\'' + encodeURIComponent(r.id) + '\')" title="' + esc(r.branch) + '">';
          html += '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">';
          html += '<span style="font-weight:600;font-size:.88em;font-family:var(--font-mono)">' + esc(r.branch) + '</span>';
          if (r.aiProvider) html += '<span style="font-size:.72em;opacity:.5;border:1px solid rgba(255,255,255,.1);padding:1px 5px;border-radius:3px">' + esc(r.aiProvider) + '</span>';
          html += '</div>';
          html += '<div style="display:flex;align-items:center;gap:10px;margin-top:4px;flex-wrap:wrap">';
          html += '<span style="font-size:.75em;opacity:.5">' + esc(date) + '</span>';
          if (stats) html += '<span style="font-size:.75em;opacity:.5">' + esc(stats) + '</span>';
          if (r.commentCount) html += '<span style="font-size:.75em;color:var(--color-info)">🤖 ' + r.commentCount + ' comments</span>';
          html += '</div>';
          html += '</div>';
        });
        html += '</div>';
      });

      historyList.innerHTML = html;
    }).catch(function (err) {
      historyList.innerHTML = '<div style="padding:20px;text-align:center;color:var(--color-error);font-size:.85em">Could not load history: ' + esc(err.message) + '</div>';
    });
  }

  window.__openHistoryReview = function (encodedId) {
    var id = decodeURIComponent(encodedId);
    api('GET', '/history/review/' + encodeURIComponent(id)).then(function (record) {
      if (!record || !record.results) {
        toast('History record has no results', 'error');
        return;
      }
      // Render the results using the same showResults function
      // Fake a job object that showResults expects
      var fakeJob = {
        id: 'h:' + id,
        repo: record.repo,
        branch: record.branch,
        results: record.results
      };
      showResults(fakeJob);
      // Update title to indicate this is a historical review
      resultsTitle.textContent = '🕑 ' + record.repo + ' / ' + record.branch;
    }).catch(function (err) {
      toast('Could not load review: ' + err.message, 'error');
    });
  };

  // --------------- Init ---------------
  loadAppConfig();
  loadRepos();
  refreshQueue();
  setInterval(refreshQueue, 3000);

})();
