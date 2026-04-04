'use strict';

/**
 * GitHub VCS Provider
 *
 * Supports GitHub.com and GitHub Enterprise Server (GHE).
 *
 * Config (config.json -> vcs.providers.github or github_enterprise):
 *   baseUrl:      https://api.github.com            (GitHub.com)
 *                 https://your-ghe.example.com/api/v3  (GHE)
 *   tokenEnvVar:  GITHUB_TOKEN
 */

const { execSync } = require('child_process');

function detectRepoInfo(repoPath, providerConfig) {
  try {
    const url = execSync('git config --get remote.origin.url', {
      cwd: repoPath,
      stdio: 'pipe'
    }).toString().trim();
    const clean = url.replace(/\.git$/, '');

    // SSH: git@github.com:owner/repo
    const sshMatch = clean.match(/git@[^:]+:([^/]+)\/(.+)$/);
    if (sshMatch) {
      return {
        owner: sshMatch[1],
        repo: sshMatch[2],
        baseUrl: providerConfig.baseUrl || 'https://api.github.com'
      };
    }
    // HTTPS: https://github.com/owner/repo  or  https://ghe.example.com/owner/repo
    const httpsMatch = clean.match(/https?:\/\/[^/]+\/([^/]+)\/(.+)$/);
    if (httpsMatch) {
      return {
        owner: httpsMatch[1],
        repo: httpsMatch[2],
        baseUrl: providerConfig.baseUrl || 'https://api.github.com'
      };
    }
  } catch (e) {
    console.warn('⚠️  Could not extract GitHub info from git remote:', e.message);
  }
  return null;
}

function getToken(providerConfig) {
  const envVar = providerConfig.tokenEnvVar || 'GITHUB_TOKEN';
  const token = process.env[envVar];
  if (!token) {
    throw new Error(
      `${envVar} environment variable is required for GitHub.\n` +
      'Options:\n' +
      '  1. export GITHUB_TOKEN=$(gh auth token)\n' +
      '  2. Create a PAT at https://github.com/settings/tokens'
    );
  }
  return token;
}

function apiBase(providerConfig) {
  return (providerConfig.baseUrl || 'https://api.github.com').replace(/\/$/, '');
}

function githubHeaders(token) {
  return {
    'Authorization': `Bearer ${token}`,
    'Accept': 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json'
  };
}

async function getPRForBranch(owner, repo, branch, providerConfig) {
  const token = getToken(providerConfig);
  const base = apiBase(providerConfig);
  const url = `${base}/repos/${owner}/${repo}/pulls?state=open&head=${encodeURIComponent(owner + ':' + branch)}&per_page=10`;

  const response = await fetch(url, { headers: githubHeaders(token) });
  if (!response.ok) {
    throw new Error(`GitHub API error ${response.status}: ${response.statusText}`);
  }
  const prs = await response.json();
  if (!Array.isArray(prs) || prs.length === 0) return null;
  return prs[0].number; // GitHub uses PR number
}

async function postInlineComment(owner, repo, prId, comment, providerConfig) {
  const token = getToken(providerConfig);
  const base = apiBase(providerConfig);

  // Fetch latest commit SHA from the PR head
  const prResp = await fetch(`${base}/repos/${owner}/${repo}/pulls/${prId}`, {
    headers: githubHeaders(token)
  });
  if (!prResp.ok) throw new Error(`GitHub fetch PR failed: ${prResp.status}`);
  const prData = await prResp.json();
  const commitId = prData.head.sha;

  const url = `${base}/repos/${owner}/${repo}/pulls/${prId}/comments`;
  const payload = {
    body: comment.content,
    commit_id: commitId,
    path: comment.filePath,
    line: comment.line || 1,
    side: 'RIGHT'
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: githubHeaders(token),
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`GitHub inline comment failed ${response.status}: ${errText}`);
  }
}

async function postSummaryComment(owner, repo, prId, content, providerConfig) {
  const token = getToken(providerConfig);
  const base = apiBase(providerConfig);
  // Use Issues API for PR-level comments (works for both PRs and issues)
  const url = `${base}/repos/${owner}/${repo}/issues/${prId}/comments`;

  const response = await fetch(url, {
    method: 'POST',
    headers: githubHeaders(token),
    body: JSON.stringify({ body: content })
  });

  if (!response.ok) {
    throw new Error(`GitHub summary comment failed ${response.status}: ${response.statusText}`);
  }
}

/**
 * Get the CI build status for a specific commit SHA.
 * Uses GitHub Check Runs API.
 * @returns {{ state: 'success'|'failed'|'running'|'pending', name: string, url: string }|null}
 */
async function getBuildStatus(owner, repo, _branch, headSha, providerConfig) {
  let token;
  try { token = getToken(providerConfig); } catch (_) { return null; }
  const base = apiBase(providerConfig);
  const url = `${base}/repos/${owner}/${repo}/commits/${headSha}/check-runs?per_page=20`;

  const response = await fetch(url, { headers: githubHeaders(token) });
  if (!response.ok) return null;

  const data = await response.json();
  const runs = data.check_runs || [];
  if (runs.length === 0) {
    // Fall back to commit statuses (older CI integrations)
    const statusUrl = `${base}/repos/${owner}/${repo}/commits/${headSha}/status`;
    const statusResp = await fetch(statusUrl, { headers: githubHeaders(token) });
    if (!statusResp.ok) return null;
    const statusData = await statusResp.json();
    if (!statusData.state) return null;
    // GitHub combined state: success | failure | error | pending
    const stateMap = { success: 'success', failure: 'failed', error: 'failed', pending: 'pending' };
    return { state: stateMap[statusData.state] || null, name: 'Status checks', url: statusData.commit_url };
  }

  const failed  = runs.filter(r => r.conclusion === 'failure' || r.conclusion === 'timed_out' || r.conclusion === 'cancelled');
  const running = runs.filter(r => r.status === 'in_progress' || r.status === 'queued');

  if (failed.length > 0) {
    return { state: 'failed', name: failed.map(r => r.name).join(', '), url: failed[0].html_url };
  }
  if (running.length > 0) {
    return { state: 'running', name: running.map(r => r.name).join(', '), url: running[0].html_url };
  }
  return { state: 'success', name: runs.map(r => r.name).slice(0, 3).join(', ') };
}

module.exports = { detectRepoInfo, getPRForBranch, postInlineComment, postSummaryComment, getBuildStatus };
