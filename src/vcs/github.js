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

module.exports = { detectRepoInfo, getPRForBranch, postInlineComment, postSummaryComment };
