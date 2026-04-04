'use strict';

/**
 * GitLab VCS Provider
 *
 * Supports GitLab.com and self-hosted GitLab instances.
 *
 * Config (config.json -> vcs.providers.gitlab or gitlab_self):
 *   baseUrl:      https://gitlab.com                   (GitLab.com)
 *                 https://your-gitlab.example.com       (self-hosted)
 *   tokenEnvVar:  GITLAB_TOKEN
 *
 * Auth: Uses PRIVATE-TOKEN header (personal access token or project token
 *       with api scope).
 */

const { execSync } = require('child_process');

function detectRepoInfo(repoPath, providerConfig) {
  try {
    const url = execSync('git config --get remote.origin.url', {
      cwd: repoPath,
      stdio: 'pipe'
    }).toString().trim();
    const clean = url.replace(/\.git$/, '');
    const baseUrl = (providerConfig.baseUrl || 'https://gitlab.com').replace(/\/$/, '');

    // SSH: git@gitlab.com:namespace/group/repo
    const sshMatch = clean.match(/git@[^:]+:(.+)/);
    if (sshMatch) {
      const parts = sshMatch[1].split('/');
      if (parts.length >= 2) {
        return {
          owner: parts.slice(0, -1).join('/'),
          repo: parts[parts.length - 1],
          baseUrl
        };
      }
    }

    // HTTPS: https://gitlab.com/namespace/group/repo
    const httpsMatch = clean.replace(/^https?:\/\/[^/]+\//, '');
    const parts = httpsMatch.split('/');
    if (parts.length >= 2) {
      return {
        owner: parts.slice(0, -1).join('/'),
        repo: parts[parts.length - 1],
        baseUrl
      };
    }
  } catch (e) {
    console.warn('⚠️  Could not extract GitLab info from git remote:', e.message);
  }
  return null;
}

function getToken(providerConfig) {
  const envVar = providerConfig.tokenEnvVar || 'GITLAB_TOKEN';
  const token = process.env[envVar];
  if (!token) {
    throw new Error(
      `${envVar} environment variable is required for GitLab.\n` +
      'Create a personal access token at https://gitlab.com/-/profile/personal_access_tokens\n' +
      '(requires api scope)\n' +
      `Then: export ${envVar}=<your-token>`
    );
  }
  return token;
}

function apiBase(providerConfig) {
  const base = (providerConfig.baseUrl || 'https://gitlab.com').replace(/\/$/, '');
  return `${base}/api/v4`;
}

function encodeProjectPath(owner, repo) {
  return encodeURIComponent(`${owner}/${repo}`);
}

async function getPRForBranch(owner, repo, branch, providerConfig) {
  const token = getToken(providerConfig);
  const base = apiBase(providerConfig);
  const projectId = encodeProjectPath(owner, repo);
  const url = `${base}/projects/${projectId}/merge_requests?state=opened&source_branch=${encodeURIComponent(branch)}&per_page=5`;

  const response = await fetch(url, {
    headers: { 'PRIVATE-TOKEN': token, 'Accept': 'application/json' }
  });

  if (!response.ok) {
    throw new Error(`GitLab API error ${response.status}: ${response.statusText}`);
  }
  const mrs = await response.json();
  if (!Array.isArray(mrs) || mrs.length === 0) return null;
  return mrs[0].iid; // GitLab uses internal MR IID
}

async function postInlineComment(owner, repo, prId, comment, providerConfig) {
  const token = getToken(providerConfig);
  const base = apiBase(providerConfig);
  const projectId = encodeProjectPath(owner, repo);

  // Fetch MR diff_refs for positioning the discussion
  const mrResp = await fetch(`${base}/projects/${projectId}/merge_requests/${prId}`, {
    headers: { 'PRIVATE-TOKEN': token }
  });
  if (!mrResp.ok) throw new Error(`GitLab fetch MR failed: ${mrResp.status}`);
  const mrData = await mrResp.json();
  const { base_commit_sha, start_commit_sha, head_commit_sha } = mrData.diff_refs || {};

  const url = `${base}/projects/${projectId}/merge_requests/${prId}/discussions`;
  const payload = {
    body: comment.content,
    position: {
      position_type: 'text',
      base_sha: base_commit_sha,
      start_sha: start_commit_sha,
      head_sha: head_commit_sha,
      new_path: comment.filePath,
      new_line: comment.line || 1
    }
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'PRIVATE-TOKEN': token, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`GitLab inline comment failed ${response.status}: ${errText}`);
  }
}

async function postSummaryComment(owner, repo, prId, content, providerConfig) {
  const token = getToken(providerConfig);
  const base = apiBase(providerConfig);
  const projectId = encodeProjectPath(owner, repo);
  const url = `${base}/projects/${projectId}/merge_requests/${prId}/notes`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'PRIVATE-TOKEN': token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: content })
  });

  if (!response.ok) {
    throw new Error(`GitLab summary comment failed ${response.status}: ${response.statusText}`);
  }
}

/**
 * Get the CI pipeline status for a commit from GitLab CI.
 * @returns {{ state: 'success'|'failed'|'running'|'pending', name: string, url: string }|null}
 */
async function getBuildStatus(owner, repo, branch, headSha, providerConfig) {
  let token;
  try { token = getToken(providerConfig); } catch (_) { return null; }
  const base = apiBase(providerConfig);
  const projectId = encodeProjectPath(owner, repo);

  // Use commit statuses API
  const url = `${base}/projects/${projectId}/commits/${headSha}/statuses?per_page=20`;
  const response = await fetch(url, {
    headers: { 'PRIVATE-TOKEN': token, 'Content-Type': 'application/json' }
  });
  if (!response.ok) return null;

  const statuses = await response.json();
  if (!Array.isArray(statuses) || statuses.length === 0) return null;

  // GitLab states: pending, running, success, failed, canceled
  const failed  = statuses.find(function (s) { return s.status === 'failed'; });
  const running = statuses.find(function (s) { return s.status === 'running' || s.status === 'pending'; });

  if (failed)  return { state: 'failed',  name: failed.name,  url: failed.target_url  };
  if (running) return { state: 'running', name: running.name, url: running.target_url };
  return { state: 'success', name: statuses.slice(0, 3).map(function (s) { return s.name; }).join(', ') };
}

module.exports = { detectRepoInfo, getPRForBranch, postInlineComment, postSummaryComment, getBuildStatus };
