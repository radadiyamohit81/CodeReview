'use strict';

require('dotenv').config();

const express = require('express');
const path = require('path');
const fs = require('fs');
const { loadConfig } = require('./config');
const { reviewBranch } = require('./reviewer');
const { getVCSProvider } = require('./vcs');
const { getRepoPath } = require('./git-ops');
const { loadRepoRules, listRepoRules } = require('./repo-rules');
const { listRules } = require('./rules');
const history = require('./history');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

const config = loadConfig();

// Queue state
let queue = [];
let nextId = 1;
let isProcessing = false;
let currentJobId = null;
const sseClients = new Map();   // jobId -> Set<res>
const cancelTokens = new Map(); // jobId -> { cancelled: boolean }

// --------------- SSE helpers ---------------

function sseEmit(jobId, event, data) {
  const clients = sseClients.get(jobId);
  if (!clients || !clients.size) return;
  const msg = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
  for (const c of clients) {
    try { c.write(msg); } catch (_) { /* client gone */ }
  }
}

function emitProgress(job) {
  sseEmit(job.id, 'progress', {
    id: job.id,
    status: job.status,
    step: job.step,
    totalSteps: job.totalSteps,
    progress: job.progress,
    percentage: job.percentage
  });
}

function emitDone(job) {
  sseEmit(job.id, 'complete', { id: job.id, status: job.status });
}

function emitError(job) {
  sseEmit(job.id, 'error', { id: job.id, error: job.error });
}

// --------------- Repo list ---------------

function getRepoList() {
  var dir = config.reposDirectory;
  if (!fs.existsSync(dir)) return [];

  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(function (d) {
      return d.isDirectory() && !d.name.startsWith('.') &&
             fs.existsSync(path.join(dir, d.name, '.git'));
    })
    .map(function (d) {
      var rules = loadRepoRules(d.name);
      return {
        name: d.name,
        hasCustomRules: !!rules,
        ruleCount: rules ? rules.rules.length : 0,
        description: rules ? rules.description : 'Generic rules'
      };
    })
    .sort(function (a, b) {
      return (b.hasCustomRules - a.hasCustomRules) || a.name.localeCompare(b.name);
    });
}

// --------------- API routes ---------------

app.get('/api/repos', function (req, res) {
  res.json(getRepoList());
});

app.get('/api/rules/:repo', function (req, res) {
  var rules = loadRepoRules(req.params.repo);
  res.json({
    repo: req.params.repo,
    hasCustomRules: !!rules,
    description: rules ? rules.description : 'Generic',
    rules: listRules(rules)
  });
});

app.get('/api/config', function (req, res) {
  res.json({
    aiProvider: config.ai && config.ai.provider,
    vcsProvider: config.vcs && config.vcs.provider,
    reposDirectory: config.reposDirectory
  });
});

// List available AI providers (with their models)
app.get('/api/providers', function (req, res) {
  var providers = config.ai && config.ai.providers ? config.ai.providers : {};
  var list = Object.keys(providers).map(function (key) {
    var p = providers[key];
    return {
      id: key,
      description: p.description || key,
      models: p.models || [],
      currentModel: p.model || null
    };
  });
  res.json({ providers: list, current: config.ai && config.ai.provider });
});

// Switch AI provider and/or model at runtime
app.patch('/api/config', function (req, res) {
  var newProvider = req.body && req.body.aiProvider;
  var newModel    = req.body && req.body.aiModel;

  if (!newProvider && !newModel) {
    return res.status(400).json({ error: 'aiProvider or aiModel is required' });
  }

  var available = config.ai && config.ai.providers ? Object.keys(config.ai.providers) : [];

  if (newProvider) {
    if (!available.includes(newProvider)) {
      return res.status(400).json({ error: 'Unknown provider: ' + newProvider + '. Available: ' + available.join(', ') });
    }
    config.ai.provider = newProvider;
  }

  var activeProvider = config.ai.provider;
  if (newModel) {
    config.ai.providers[activeProvider].model = newModel;
  }

  res.json({
    aiProvider: config.ai.provider,
    aiModel: config.ai.providers[activeProvider].model,
    message: 'Config updated'
  });
});

// Queue list — lightweight, no full results
app.get('/api/queue', function (req, res) {
  var list = queue.map(function (j) {
    return {
      id: j.id, repo: j.repo, branch: j.branch, base: j.base,
      status: j.status, priority: j.priority,
      createdAt: j.createdAt, startedAt: j.startedAt, completedAt: j.completedAt,
      error: j.error, progress: j.progress,
      step: j.step, totalSteps: j.totalSteps, percentage: j.percentage,
      results: j.results ? {
        aiProvider: j.results.aiProvider,
        stats: j.results.stats,
        aiComments: j.results.aiComments
      } : null
    };
  });
  res.json({ queue: list, isProcessing: isProcessing, currentJobId: currentJobId });
});

// Add to queue
app.post('/api/queue', function (req, res) {
  var repo = req.body.repo;
  var branch = req.body.branch;
  var base = req.body.base;

  if (!repo || !branch) {
    return res.status(400).json({ error: 'repo and branch are required' });
  }

  var existing = queue.find(function (j) {
    return j.repo === repo && j.branch === branch &&
           j.status !== 'completed' && j.status !== 'stopped' && j.status !== 'error';
  });
  if (existing) {
    return res.status(409).json({ error: 'Already in queue', job: existing });
  }

  var job = {
    id: nextId++,
    repo: repo,
    branch: branch,
    base: base || 'auto',
    status: 'queued',
    priority: 0,
    createdAt: new Date().toISOString(),
    startedAt: null,
    completedAt: null,
    results: null,
    error: null,
    progress: 'Waiting in queue...',
    step: 0,
    totalSteps: 6,
    percentage: 0
  };

  queue.push(job);
  res.status(201).json(job);
  setTimeout(processQueue, 10);
});

// Get single job with full results
app.get('/api/queue/:id', function (req, res) {
  var job = queue.find(function (j) { return j.id === parseInt(req.params.id); });
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json(job);
});

// SSE progress stream
app.get('/api/queue/:id/progress', function (req, res) {
  var jobId = parseInt(req.params.id);
  var job = queue.find(function (j) { return j.id === jobId; });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  // Send current state right away
  if (job) {
    var state = JSON.stringify({
      id: job.id, status: job.status, step: job.step,
      totalSteps: job.totalSteps, progress: job.progress, percentage: job.percentage
    });
    res.write('event: progress\ndata: ' + state + '\n\n');

    if (job.status === 'completed') {
      res.write('event: complete\ndata: ' + JSON.stringify({ id: job.id, status: job.status }) + '\n\n');
    }
  }

  // Register client
  if (!sseClients.has(jobId)) sseClients.set(jobId, new Set());
  sseClients.get(jobId).add(res);

  // Heartbeat every 20s
  var heartbeat = setInterval(function () {
    try { res.write(': ping\n\n'); } catch (_) { clearInterval(heartbeat); }
  }, 20000);

  req.on('close', function () {
    clearInterval(heartbeat);
    var set = sseClients.get(jobId);
    if (set) {
      set.delete(res);
      if (set.size === 0) sseClients.delete(jobId);
    }
  });
});

// Push AI comments to VCS
app.post('/api/queue/:id/push', async function (req, res) {
  var job = queue.find(function (j) { return j.id === parseInt(req.params.id); });
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (!job.results || !job.results.aiComments) {
    return res.status(400).json({ error: 'No AI comments available' });
  }

  var commentIds = req.body.commentIds;
  if (!Array.isArray(commentIds)) {
    return res.status(400).json({ error: 'commentIds array required' });
  }

  try {
    var repoPath = getRepoPath(config.reposDirectory, job.repo);
    var vcs = getVCSProvider(config, repoPath);
    var info = vcs.provider.detectRepoInfo(repoPath, vcs.config);
    if (!info) {
      return res.status(500).json({ error: 'Cannot detect VCS repo info from git remote' });
    }

    var prId = await vcs.provider.getPRForBranch(info.owner, info.repo, job.branch, vcs.config);
    if (!prId) {
      return res.status(404).json({ error: 'No open PR/MR found for branch ' + job.branch });
    }

    var toPush = job.results.aiComments.filter(function (c) {
      return commentIds.indexOf(c.id) !== -1 && !c.pushed;
    });

    var pushedCount = 0;
    var errors = [];

    for (var i = 0; i < toPush.length; i++) {
      var comment = toPush[i];
      try {
        await vcs.provider.postInlineComment(info.owner, info.repo, prId, comment, vcs.config);
        comment.pushed = true;
        pushedCount++;
      } catch (inlineErr) {
        // Fallback: post as general PR comment
        try {
          var lineRef = comment.line ? ' near line ' + comment.line : '';
          var fallback = 'Autoreview finding in ' + comment.filePath + lineRef +
                         ':\n' + comment.content;
          await vcs.provider.postSummaryComment(info.owner, info.repo, prId, fallback, vcs.config);
          comment.pushed = true;
          pushedCount++;
        } catch (fbErr) {
          errors.push(comment.filePath + ':' + (comment.line || 0) + ' - ' + fbErr.message);
        }
      }
    }

    res.json({
      success: true,
      pushedCount: pushedCount,
      errors: errors,
      aiComments: job.results.aiComments,
      vcsProvider: vcs.name
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Start / resume / retry
app.post('/api/queue/:id/start', function (req, res) {
  var job = queue.find(function (j) { return j.id === parseInt(req.params.id); });
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (job.status === 'running') return res.json({ message: 'Already running', job: job });

  var tok = cancelTokens.get(job.id);
  if (tok) tok.cancelled = true;
  cancelTokens.delete(job.id);

  job.status = 'queued';
  job.priority = 10;
  job.error = null;
  job.progress = 'Re-queued...';
  job.step = 0;
  job.percentage = 0;
  job.results = null;
  job.startedAt = null;
  job.completedAt = null;
  emitProgress(job);

  res.json({ message: 'Re-queued', job: job });
  setTimeout(processQueue, 10);
});

// Pause
app.post('/api/queue/:id/pause', function (req, res) {
  var job = queue.find(function (j) { return j.id === parseInt(req.params.id); });
  if (!job) return res.status(404).json({ error: 'Job not found' });

  var tok = cancelTokens.get(job.id);
  if (tok) tok.cancelled = true;

  if (job.status !== 'paused') {
    job.status = 'paused';
    job.progress = 'Paused';
    emitProgress(job);
  }
  res.json({ message: 'Paused', job: job });
});

// Stop
app.post('/api/queue/:id/stop', function (req, res) {
  var job = queue.find(function (j) { return j.id === parseInt(req.params.id); });
  if (!job) return res.status(404).json({ error: 'Job not found' });

  var tok = cancelTokens.get(job.id);
  if (tok) tok.cancelled = true;

  job.status = 'stopped';
  job.progress = 'Stopped';
  job.completedAt = new Date().toISOString();
  emitProgress(job);
  emitDone(job);
  res.json({ message: 'Stopped', job: job });
});

// Delete
app.delete('/api/queue/:id', function (req, res) {
  var idx = queue.findIndex(function (j) { return j.id === parseInt(req.params.id); });
  if (idx === -1) return res.status(404).json({ error: 'Job not found' });

  var tok = cancelTokens.get(queue[idx].id);
  if (tok) tok.cancelled = true;
  queue.splice(idx, 1);
  res.json({ message: 'Removed' });
});

// Clear finished jobs
app.post('/api/queue/clear', function (req, res) {
  queue = queue.filter(function (j) {
    var done = (j.status === 'completed' || j.status === 'stopped' || j.status === 'error');
    if (done) {
      var t = cancelTokens.get(j.id);
      if (t) t.cancelled = true;
    }
    return !done;
  });
  res.json({ message: 'Cleared' });
});

// --------------- Queue processor ---------------

async function processQueue() {
  if (isProcessing) return;

  // Pick highest priority queued job
  var next = null;
  for (var i = 0; i < queue.length; i++) {
    if (queue[i].status === 'queued') {
      if (!next || queue[i].priority > next.priority) {
        next = queue[i];
      }
    }
  }
  if (!next) return;

  isProcessing = true;
  currentJobId = next.id;

  var token = { cancelled: false };
  cancelTokens.set(next.id, token);

  next.status = 'running';
  next.startedAt = new Date().toISOString();
  next.progress = 'Starting review...';
  next.step = 0;
  next.percentage = 0;
  emitProgress(next);

  try {
    var repoPath = getRepoPath(config.reposDirectory, next.repo);

    var results = await reviewBranch({
      repoPath: repoPath,
      repoName: next.repo,
      branch: next.branch,
      baseBranch: next.base,
      config: config,
      onProgress: function (msg, step, totalSteps) {
        if (next.status !== 'running') return;
        next.step = step;
        next.totalSteps = totalSteps;
        next.progress = msg;
        next.percentage = totalSteps > 0 ? Math.round((step / totalSteps) * 100) : 0;
        emitProgress(next);
      },
      isCancelled: function () {
        return token.cancelled || next.status === 'stopped';
      }
    });

    if (token.cancelled || next.status === 'stopped') {
      if (next.status === 'running') {
        next.status = 'stopped';
        next.completedAt = new Date().toISOString();
        next.progress = 'Cancelled';
        emitDone(next);
      }
    } else if (next.status === 'paused') {
      next.progress = 'Paused';
    } else {
      next.status = 'completed';
      next.completedAt = new Date().toISOString();
      next.results = results;
      next.percentage = 100;
      next.step = next.totalSteps;
      var commentCount = (results.aiComments || []).length;
      var provider = results.aiProvider || 'n/a';
      next.progress = 'Done - ' + commentCount + ' AI comment(s) via ' + provider;
      emitProgress(next);
      emitDone(next);
      try { history.saveReview(results, next); } catch (he) { console.warn('[History] Save failed:', he.message); }
    }
  } catch (err) {
    if (err.cancelled || token.cancelled) {
      if (next.status === 'running') {
        next.status = 'stopped';
        next.completedAt = new Date().toISOString();
        next.progress = 'Cancelled';
        emitDone(next);
      }
    } else {
      next.status = 'error';
      next.completedAt = new Date().toISOString();
      next.error = err.message;
      next.progress = 'Error: ' + err.message;
      emitProgress(next);
      emitError(next);
      console.error('[Queue] Job ' + next.id + ' failed:', err.message);
    }
  } finally {
    cancelTokens.delete(next.id);
    isProcessing = false;
    currentJobId = null;
    setTimeout(processQueue, 100);
  }
}

// --------------- History endpoints ---------------

app.get('/api/history', function (req, res) {
  res.json(history.listAllReviews());
});

app.get('/api/history/review/:id', function (req, res) {
  var record = history.loadReview(req.params.id);
  if (!record) return res.status(404).json({ error: 'Review not found' });
  res.json(record);
});

// --------------- Start server ---------------

var PORT = process.env.PORT || config.port || 3847;

app.listen(PORT, function () {
  var ai = (config.ai && config.ai.provider) || 'copilot';
  var vcs = (config.vcs && config.vcs.provider) || 'auto';
  console.log('');
  console.log('  AUTOREVIEW v2.0 — http://localhost:' + PORT);
  console.log('  AI: ' + ai + '  VCS: ' + vcs);
  console.log('  Repos: ' + config.reposDirectory);
  console.log('');
  processQueue();
});
