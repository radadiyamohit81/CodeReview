#!/usr/bin/env node

/**
 * Autoreview Web Server
 *
 * Provides a web UI for managing code review queues.
 * Run: node src/server.js
 * Opens: http://localhost:3847
 */

const express = require('express');
const path = require('path');
const fs = require('fs');
const { loadConfig, expandHome } = require('./config');
const { reviewBranch } = require('./reviewer');
const { formatMarkdownReport } = require('./formatter');
const { getRepoPath } = require('./git-ops');
const { loadRepoRules, listRepoRules } = require('./repo-rules');
const { listRules } = require('./rules');

const app = express();
app.use(express.json());

// ─── Queue State ───────────────────────────────────
let queue = [];
let nextId = 1;
let isProcessing = false;
let currentJobId = null;

// Job statuses: queued, running, paused, completed, stopped, error
// ───────────────────────────────────────────────────

const config = loadConfig();

/**
 * Get list of repositories from the repos directory
 */
function getRepoList() {
  const reposDir = config.reposDirectory;
  if (!fs.existsSync(reposDir)) return [];

  return fs.readdirSync(reposDir, { withFileTypes: true })
    .filter(d => d.isDirectory() && !d.name.startsWith('.'))
    .filter(d => fs.existsSync(path.join(reposDir, d.name, '.git')))
    .map(d => {
      const repoRules = loadRepoRules(d.name);
      return {
        name: d.name,
        hasCustomRules: !!repoRules,
        ruleCount: repoRules ? repoRules.rules.length : 0,
        description: repoRules ? repoRules.description : 'Generic rules'
      };
    })
    .sort((a, b) => {
      // Custom rules repos first
      if (a.hasCustomRules !== b.hasCustomRules) return b.hasCustomRules - a.hasCustomRules;
      return a.name.localeCompare(b.name);
    });
}

// ─── API Routes ────────────────────────────────────

// List available repositories
app.get('/api/repos', (req, res) => {
  res.json(getRepoList());
});

// List rules for a repo
app.get('/api/rules/:repo', (req, res) => {
  const repoRules = loadRepoRules(req.params.repo);
  const rules = listRules(repoRules);
  res.json({
    repo: req.params.repo,
    hasCustomRules: !!repoRules,
    description: repoRules ? repoRules.description : 'Generic rules',
    rules
  });
});

// Get queue state
app.get('/api/queue', (req, res) => {
  res.json({
    queue: queue.map(j => ({
      ...j,
      results: undefined, // Don't send full results in queue list
      markdownReport: undefined,
      stats: j.results ? j.results.stats : null
    })),
    isProcessing,
    currentJobId
  });
});

// Add to queue
app.post('/api/queue', (req, res) => {
  const { repo, branch, base } = req.body;

  if (!repo || !branch) {
    return res.status(400).json({ error: 'repo and branch are required' });
  }

  // Check if already in queue
  const existing = queue.find(j =>
    j.repo === repo && j.branch === branch &&
    !['completed', 'stopped', 'error'].includes(j.status)
  );
  if (existing) {
    return res.status(409).json({ error: 'This branch is already in the queue', job: existing });
  }

  const job = {
    id: nextId++,
    repo,
    branch,
    base: base || 'auto',
    status: 'queued',
    priority: 0,
    createdAt: new Date().toISOString(),
    startedAt: null,
    completedAt: null,
    results: null,
    error: null,
    progress: '',
    percentage: 0
  };

  queue.push(job);
  res.status(201).json(job);

  // Trigger processing asynchronously so HTTP response flushes immediately
  setTimeout(() => processQueue(), 10);
});

// Get job results
app.get('/api/queue/:id', (req, res) => {
  const job = queue.find(j => j.id === parseInt(req.params.id));
  if (!job) return res.status(404).json({ error: 'Job not found' });

  res.json(job);
});

// Push specific AI comments to Bitbucket for a completed job
app.post('/api/queue/:id/push', async (req, res) => {
  const job = queue.find(j => j.id === parseInt(req.params.id));
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (!job.results || !job.results.aiComments) return res.status(400).json({ error: 'No AI comments available' });

  const { commentIds } = req.body;
  if (!Array.isArray(commentIds)) return res.status(400).json({ error: 'commentIds array is required' });

  const { getBitbucketRepoInfo, getPullRequestForBranch, postInlineComment, postSummaryComment } = require('./bitbucket');
  const repoPath = getRepoPath(config.reposDirectory, job.repo);

  try {
    const bbInfo = getBitbucketRepoInfo(repoPath);
    if (!bbInfo) return res.status(500).json({ error: 'Could not determine Bitbucket workspace/repo from remote origin.' });

    const prId = await getPullRequestForBranch(bbInfo.workspace, bbInfo.repoSlug, job.branch);
    if (!prId) return res.status(404).json({ error: `No open PR found for branch '${job.branch}'.` });

    let pushedCount = 0;
    const errors = [];

    // Filter to only the requested comments that haven't been pushed
    const toPush = job.results.aiComments.filter(c => commentIds.includes(c.id) && !c.pushed);

    for (const comment of toPush) {
      try {
        await postInlineComment(bbInfo.workspace, bbInfo.repoSlug, prId, comment);
        comment.pushed = true;
        pushedCount++;
      } catch (e) {
        // Fallback to PR-level summary comment
        try {
          const lineRef = comment.line ? ` near line **${comment.line}**` : '';
          const fallbackText = `🤖 **AI Review finding in \`${comment.filePath}\`${lineRef}:**\n\n${comment.content}\n\n*(Note: This was posted as a general comment because Bitbucket could not anchor it to the specific diff line).*`;
          await postSummaryComment(bbInfo.workspace, bbInfo.repoSlug, prId, fallbackText);
          comment.pushed = true;
          pushedCount++;
        } catch (fallbackError) {
          errors.push(`Failed to post comment for ${comment.filePath}:${comment.line} - ${fallbackError.message}`);
        }
      }
    }

    res.json({ success: true, pushedCount, errors, aiComments: job.results.aiComments });
  } catch (err) {
    res.status(500).json({ error: `Bitbucket Error: ${err.message}` });
  }
});

// Start/Resume a job (increase priority)
app.post('/api/queue/:id/start', (req, res) => {
  const job = queue.find(j => j.id === parseInt(req.params.id));
  if (!job) return res.status(404).json({ error: 'Job not found' });

  if (job.status === 'paused') {
    job.status = 'queued';
    job.priority = Math.max(...queue.map(j => j.priority)) + 1;
  } else if (job.status === 'queued') {
    job.priority = Math.max(...queue.map(j => j.priority)) + 1;
  }

  res.json(job);
  processQueue();
});

// Pause a job
app.post('/api/queue/:id/pause', (req, res) => {
  const job = queue.find(j => j.id === parseInt(req.params.id));
  if (!job) return res.status(404).json({ error: 'Job not found' });

  if (job.status === 'queued') {
    job.status = 'paused';
    job.priority = -1;
  } else if (job.status === 'running' && job.id === currentJobId) {
    // Can't pause mid-run, but mark for skip
    job.status = 'paused';
    job.priority = -1;
  }

  res.json(job);
});

// Stop a job
app.post('/api/queue/:id/stop', (req, res) => {
  const job = queue.find(j => j.id === parseInt(req.params.id));
  if (!job) return res.status(404).json({ error: 'Job not found' });

  job.status = 'stopped';
  job.completedAt = new Date().toISOString();

  res.json(job);
  processQueue();
});

// Remove a job from queue
app.delete('/api/queue/:id', (req, res) => {
  const idx = queue.findIndex(j => j.id === parseInt(req.params.id));
  if (idx === -1) return res.status(404).json({ error: 'Job not found' });

  queue.splice(idx, 1);
  res.json({ success: true });
});

// Clear completed/stopped jobs
app.post('/api/queue/clear', (req, res) => {
  queue = queue.filter(j => !['completed', 'stopped', 'error'].includes(j.status));
  res.json({ success: true });
});

// ─── Queue Processor ───────────────────────────────

async function processQueue() {
  if (isProcessing) return;

  // Find next job: highest priority queued job
  const nextJob = queue
    .filter(j => j.status === 'queued')
    .sort((a, b) => b.priority - a.priority)[0];

  if (!nextJob) return;

  isProcessing = true;
  currentJobId = nextJob.id;
  nextJob.status = 'running';
  nextJob.startedAt = new Date().toISOString();
  nextJob.progress = 'Starting review...';

  try {
    const repoPath = getRepoPath(config.reposDirectory, nextJob.repo);
    const jobConfig = { ...config };

    // Capture console output
    const originalLog = console.log;
    const originalWarn = console.warn;
    const logs = [];

    console.log = (...args) => {
      const msg = args.join(' ');
      logs.push(msg);
      // We no longer blindly overwrite progress if there's no percentage provided,
      // but we do update it to keep the terminal sync alive.
      nextJob.progress = msg.replace(/^\s+/, '');
      originalLog(...args);
    };
    console.warn = (...args) => {
      const msg = args.join(' ');
      logs.push(msg);
      originalWarn(...args);
    };

    const result = await reviewBranch({
      repoPath,
      repoName: nextJob.repo,
      branch: nextJob.branch,
      baseBranch: nextJob.base,
      config: jobConfig,
      onProgress: (msg, percent) => {
        nextJob.progress = msg;
        if (percent !== undefined) nextJob.percentage = percent;
      }
    });

    // Restore console
    console.log = originalLog;
    console.warn = originalWarn;

    // Check if job was stopped/paused during execution
    if (nextJob.status === 'stopped' || nextJob.status === 'paused') {
      // Job was cancelled during execution
    } else {
      nextJob.status = 'completed';
      nextJob.completedAt = new Date().toISOString();
      nextJob.percentage = 100;
      nextJob.results = result;
      nextJob.markdownReport = '';
      nextJob.progress = `Completed: ${(result.aiComments || []).length} AI comment(s) generated`;
    }

  } catch (err) {
    console.log = console.log; // restore in case of error
    nextJob.status = 'error';
    nextJob.completedAt = new Date().toISOString();
    nextJob.error = err.message;
    nextJob.progress = `Error: ${err.message}`;
  }

  isProcessing = false;
  currentJobId = null;

  // Process next in queue
  setTimeout(() => processQueue(), 100);
}

// ─── Serve Frontend ────────────────────────────────

app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// ─── Start Server ──────────────────────────────────

const PORT = process.env.PORT || 3847;

app.listen(PORT, () => {
  console.log('');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('  🔍 AUTOREVIEW — Code Review Dashboard');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`  🌐 Open: http://localhost:${PORT}`);
  console.log(`  📂 Repos: ${config.reposDirectory}`);
  console.log(`  📋 Repos with custom rules: ${listRepoRules().map(r => r.repoName).join(', ') || 'none'}`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('');
});
