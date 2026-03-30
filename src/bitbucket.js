const { execSync } = require('child_process');

/**
 * Parses the Bitbucket workspace/project and repo slug from the git origin URL.
 * e.g., ssh://git@ssh.bitbucket.juspay.net/bz/vayu.git -> { workspace: 'bz', repoSlug: 'vayu' }
 */
function getBitbucketRepoInfo(repoPath) {
  try {
    const url = execSync('git config --get remote.origin.url', { cwd: repoPath, stdio: 'pipe' })
      .toString()
      .trim();
    
    // Match various Git URL formats by splitting parts
    const cleanUrl = url.replace(/\.git$/, '');
    const parts = cleanUrl.split(/[:\/]+/);
    
    if (parts.length >= 2) {
      const repoSlug = parts[parts.length - 1];
      const workspace = parts[parts.length - 2].toUpperCase();
      return { workspace, repoSlug };
    }
  } catch (err) {
    console.warn('Could not extract Bitbucket info from git remote origin url. url was:', url);
  }
  return null;
}

/**
 * Finds an open Pull Request for a given branch via Bitbucket Server/Data Center API.
 */
async function getPullRequestForBranch(workspace, repoSlug, branchName) {
  const token = process.env.BITBUCKET_TOKEN;

  if (!token) {
    throw new Error('BITBUCKET_TOKEN environment variable is required.');
  }

  // Bitbucket Server API
  const url = `https://bitbucket.juspay.net/rest/api/1.0/projects/${workspace}/repos/${repoSlug}/pull-requests?state=OPEN`;

  const response = await fetch(url, {
    headers: { 'Authorization': `Bearer ${token}` }
  });

  if (!response.ok) {
    throw new Error(`Bitbucket Auth Error or Project missing: ${response.status} ${response.statusText}`);
  }

  const data = await response.json();
  if (data.values && data.values.length > 0) {
    // Filter to find PR where source branch matches
    const pr = data.values.find(p => p.fromRef.displayId === branchName || p.fromRef.id.endsWith(branchName));
    if (pr) return pr.id;
  }
  return null;
}

/**
 * Posts an inline comment to a Bitbucket Server pull request.
 */
async function postInlineComment(workspace, repoSlug, prId, comment) {
  const token = process.env.BITBUCKET_TOKEN;

  const url = `https://bitbucket.juspay.net/rest/api/1.0/projects/${workspace}/repos/${repoSlug}/pull-requests/${prId}/comments`;

  // Bitbucket Server inline comment format is different
  const payload = {
    text: comment.content,
    anchor: {
      line: comment.line,
      lineType: "ADDED",
      fileType: "TO",
      path: comment.filePath
    }
  };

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
    throw new Error(`Failed posting inline comment: ${response.status} ${errText}`);
  }
}

/**
 * Posts a top-level (summary) comment to the PR.
 */
async function postSummaryComment(workspace, repoSlug, prId, content) {
  const token = process.env.BITBUCKET_TOKEN;

  const url = `https://bitbucket.juspay.net/rest/api/1.0/projects/${workspace}/repos/${repoSlug}/pull-requests/${prId}/comments`;

  const payload = {
    text: content
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    throw new Error(`Failed posting summary comment: ${response.status}`);
  }
}

module.exports = {
  getBitbucketRepoInfo,
  getPullRequestForBranch,
  postInlineComment,
  postSummaryComment
};
