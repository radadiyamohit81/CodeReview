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

module.exports = { detectRepoInfo, getPRForBranch, postInlineComment, postSummaryComment };
