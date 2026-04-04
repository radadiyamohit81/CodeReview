'use strict';

/**
 * Bitbucket VCS Provider
 *
 * Supports both Bitbucket Server (self-hosted) and Bitbucket Cloud.
 * Detected automatically via providerConfig.type: "server" | "cloud"
 *
 * Config (config.json -> vcs.providers.bitbucket or bitbucket_cloud):
 *   baseUrl:      https://bitbucket.juspay.net  (Server)
 *                 https://api.bitbucket.org/2.0   (Cloud)
 *   tokenEnvVar:  BITBUCKET_TOKEN
 *   type:         "server" | "cloud"
 */

const { execSync } = require('child_process');

function detectRepoInfo(repoPath, providerConfig) {
  try {
    const url = execSync('git config --get remote.origin.url', {
      cwd: repoPath,
      stdio: 'pipe'
    }).toString().trim();
    const clean = url.replace(/\.git$/, '');
    const parts = clean.split(/[:\/]+/);
    if (parts.length >= 2) {
      return {
        owner: parts[parts.length - 2].toUpperCase(),
        repo: parts[parts.length - 1],
        baseUrl: providerConfig.baseUrl || 'https://bitbucket.juspay.net',
        type: providerConfig.type || 'server'
      };
    }
  } catch (e) {
    console.warn('⚠️  Could not extract Bitbucket info from git remote:', e.message);
  }
  return null;
}

function getToken(providerConfig) {
  const envVar = providerConfig.tokenEnvVar || 'BITBUCKET_TOKEN';
  const token = process.env[envVar];
  if (!token) {
    throw new Error(
      `${envVar} environment variable is required for Bitbucket.\n` +
      `Set it with: export ${envVar}=<your-token>`
    );
  }
  return token;
}

async function getPRForBranch(owner, repo, branch, providerConfig) {
  const token = getToken(providerConfig);
  const baseUrl = (providerConfig.baseUrl || 'https://bitbucket.juspay.net').replace(/\/$/, '');
  const type = providerConfig.type || 'server';

  let url;
  if (type === 'cloud') {
    url = `${baseUrl}/repositories/${owner.toLowerCase()}/${repo}/pullrequests?q=source.branch.name="${encodeURIComponent(branch)}"&state=OPEN`;
  } else {
    url = `${baseUrl}/rest/api/1.0/projects/${owner}/repos/${repo}/pull-requests?state=OPEN&limit=50`;
  }

  const response = await fetch(url, {
    headers: { 'Authorization': `Bearer ${token}`, 'Accept': 'application/json' }
  });
  if (!response.ok) {
    throw new Error(`Bitbucket API error ${response.status}: ${response.statusText}`);
  }

  const data = await response.json();
  const values = data.values || [];

  if (type === 'cloud') {
    const pr = values.find(p => p.source && p.source.branch && p.source.branch.name === branch);
    return pr ? pr.id : null;
  } else {
    const pr = values.find(p =>
      p.fromRef && (p.fromRef.displayId === branch || p.fromRef.id.endsWith('/' + branch))
    );
    return pr ? pr.id : null;
  }
}

async function postInlineComment(owner, repo, prId, comment, providerConfig) {
  const token = getToken(providerConfig);
  const baseUrl = (providerConfig.baseUrl || 'https://bitbucket.juspay.net').replace(/\/$/, '');
  const type = providerConfig.type || 'server';

  let url, payload;
  if (type === 'cloud') {
    url = `${baseUrl}/repositories/${owner.toLowerCase()}/${repo}/pullrequests/${prId}/comments`;
    payload = {
      content: { raw: comment.content },
      inline: { to: comment.line, path: comment.filePath }
    };
  } else {
    url = `${baseUrl}/rest/api/1.0/projects/${owner}/repos/${repo}/pull-requests/${prId}/comments`;
    payload = {
      text: comment.content,
      anchor: {
        line: comment.line,
        lineType: 'ADDED',
        fileType: 'TO',
        path: comment.filePath
      }
    };
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Bitbucket inline comment failed ${response.status}: ${errText}`);
  }
}

async function postSummaryComment(owner, repo, prId, content, providerConfig) {
  const token = getToken(providerConfig);
  const baseUrl = (providerConfig.baseUrl || 'https://bitbucket.juspay.net').replace(/\/$/, '');
  const type = providerConfig.type || 'server';

  const url = type === 'cloud'
    ? `${baseUrl}/repositories/${owner.toLowerCase()}/${repo}/pullrequests/${prId}/comments`
    : `${baseUrl}/rest/api/1.0/projects/${owner}/repos/${repo}/pull-requests/${prId}/comments`;

  const payload = type === 'cloud'
    ? { content: { raw: content } }
    : { text: content };

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    throw new Error(`Bitbucket summary comment failed ${response.status}: ${response.statusText}`);
  }
}

/**
 * Get the CI build status for a commit.
 *
 * Bitbucket Server (self-hosted):
 *   GET {baseUrl}/rest/build-status/1.0/commits/{sha}
 *   Response: { values: [ { state: 'SUCCESSFUL'|'FAILED'|'INPROGRESS', key, name, url } ] }
 *
 * Bitbucket Cloud:
 *   GET https://api.bitbucket.org/2.0/repositories/{owner}/{repo}/commit/{sha}/statuses
 *   Response: { values: [ { state: 'SUCCESSFUL'|'FAILED'|'INPROGRESS'|'STOPPED', key, name, url } ] }
 *
 * @returns {{ state: 'success'|'failed'|'running'|'pending', name: string, url: string }|null}
 */
async function getBuildStatus(owner, repo, _branch, headSha, providerConfig) {
  let token;
  try { token = getToken(providerConfig); } catch (_) { return null; }
  if (!headSha) return null;

  const type    = providerConfig.type || 'server';
  const baseUrl = (providerConfig.baseUrl || 'https://bitbucket.juspay.net').replace(/\/$/, '');

  let url;
  if (type === 'cloud') {
    // Bitbucket Cloud: owner must be lower-case
    url = `https://api.bitbucket.org/2.0/repositories/${owner.toLowerCase()}/${repo}/commit/${headSha}/statuses`;
  } else {
    // Bitbucket Server: project key + repo not needed, SHA is global
    url = `${baseUrl}/rest/build-status/1.0/commits/${headSha}`;
  }

  const response = await fetch(url, {
    headers: {
      'Authorization': 'Bearer ' + token,
      'Accept': 'application/json'
    }
  });

  if (!response.ok) {
    // Surface the error so preflight can log it
    throw new Error(`Bitbucket build-status API returned ${response.status} ${response.statusText} for ${url}`);
  }

  const data = await response.json();
  const statuses = (data.values || []).filter(function (s) { return s.state; });
  if (statuses.length === 0) return null;

  // Normalise Bitbucket states → internal states
  // SUCCESSFUL → success, FAILED|STOPPED → failed, INPROGRESS → running
  const failed  = statuses.find(function (s) { return s.state === 'FAILED'     || s.state === 'STOPPED'; });
  const running = statuses.find(function (s) { return s.state === 'INPROGRESS' || s.state === 'PENDING'; });

  if (failed)  return { state: 'failed',  name: failed.name  || failed.key,  url: failed.url  || null };
  if (running) return { state: 'running', name: running.name || running.key, url: running.url || null };
  return { state: 'success', name: statuses.map(function (s) { return s.name || s.key; }).slice(0, 3).join(', ') };
}

module.exports = { detectRepoInfo, getPRForBranch, postInlineComment, postSummaryComment, getBuildStatus };
