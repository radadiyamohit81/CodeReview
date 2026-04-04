const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

/**
 * Execute a git command in the given repo directory
 * @param {string} repoPath - Absolute path to the repository
 * @param {string} command - Git command (without 'git' prefix)
 * @param {object} options - Additional options
 * @returns {string} Command output
 */
function gitExec(repoPath, command, options = {}) {
  const { silent = false, allowFailure = false, maxBuffer = 50 * 1024 * 1024 } = options;

  try {
    const output = execSync(`git ${command}`, {
      cwd: repoPath,
      encoding: 'utf-8',
      maxBuffer,
      stdio: silent ? 'pipe' : ['pipe', 'pipe', 'pipe']
    });
    return output.trim();
  } catch (err) {
    if (allowFailure) {
      return '';
    }
    const stderr = err.stderr ? err.stderr.toString().trim() : err.message;
    throw new Error(`Git command failed: git ${command}\n  In: ${repoPath}\n  Error: ${stderr}`);
  }
}

/**
 * Validate that a path is a valid git repository
 */
function validateRepo(repoPath) {
  if (!fs.existsSync(repoPath)) {
    throw new Error(`Repository directory not found: ${repoPath}`);
  }

  const gitDir = path.join(repoPath, '.git');
  if (!fs.existsSync(gitDir)) {
    throw new Error(`Not a git repository: ${repoPath} (no .git directory found)`);
  }

  return true;
}

/**
 * Get the full path to a repository
 */
function getRepoPath(reposDirectory, repoName) {
  const repoPath = path.join(reposDirectory, repoName);
  validateRepo(repoPath);
  return repoPath;
}

/**
 * Fetch latest from origin
 */
function fetchOrigin(repoPath) {
  gitExec(repoPath, 'fetch origin --prune', { silent: true });
}

/**
 * Get the current branch name
 */
function getCurrentBranch(repoPath) {
  return gitExec(repoPath, 'rev-parse --abbrev-ref HEAD');
}

/**
 * Stash any uncommitted changes
 */
function stashChanges(repoPath) {
  const status = gitExec(repoPath, 'status --porcelain', { silent: true });
  if (status) {
    gitExec(repoPath, 'stash push -m "autoreview-temp-stash"', { silent: true });
    return true;
  }
  return false;
}

/**
 * Pop stashed changes
 */
function popStash(repoPath) {
  gitExec(repoPath, 'stash pop', { silent: true, allowFailure: true });
}

/**
 * Checkout a branch
 */
function checkoutBranch(repoPath, branch) {
  // First try to checkout directly (works if branch exists locally)
  try {
    gitExec(repoPath, `checkout ${branch}`, { silent: true });
    // IMPORTANT: Because this is an automated tool, we must ensure 
    // the local branch is strictly in sync with the latest fetched origin!
    // Stash was already called, so hard reset is safe here.
    try {
      gitExec(repoPath, `reset --hard origin/${branch}`, { silent: true });
    } catch (resetErr) {
      // Ignored: branch might not exist on origin yet (local only)
    }
    return;
  } catch (e) {
    // If local checkout fails, try to checkout from origin
    try {
      gitExec(repoPath, `checkout -b ${branch} origin/${branch}`, { silent: true });
    } catch (e2) {
      throw new Error(
        `Branch "${branch}" not found locally or on origin.\n` +
        `  Run: git branch -a (in the repo) to see available branches.`
      );
    }
  }
}

/**
 * Auto-detect the base/default branch (main, master, or develop)
 */
function detectBaseBranch(repoPath) {
  const candidates = ['main', 'master', 'develop', 'development'];

  for (const branch of candidates) {
    // Check if origin/<branch> exists
    const result = gitExec(repoPath, `rev-parse --verify origin/${branch}`, {
      silent: true,
      allowFailure: true
    });
    if (result) {
      return branch;
    }
  }

  // Fallback: try to get the default branch from origin HEAD
  const headRef = gitExec(repoPath, 'symbolic-ref refs/remotes/origin/HEAD', {
    silent: true,
    allowFailure: true
  });
  if (headRef) {
    return headRef.replace('refs/remotes/origin/', '');
  }

  throw new Error(
    'Could not auto-detect base branch. None of [main, master, develop] found.\n' +
    '  Use --base <branch> to specify the base branch explicitly.'
  );
}

/**
 * Get the raw unified diff between the base branch and the current HEAD
 * Uses the three-dot diff to show only changes in the feature branch
 */
function getDiff(repoPath, baseBranch) {
  // Use three-dot diff: shows changes since the branch diverged from base
  const diff = gitExec(repoPath, `diff origin/${baseBranch}...HEAD`, {
    silent: true,
    maxBuffer: 100 * 1024 * 1024 // 100MB buffer for large diffs
  });
  return diff;
}

/**
 * Get list of changed files with their status
 */
function getChangedFiles(repoPath, baseBranch) {
  const output = gitExec(repoPath, `diff --name-status origin/${baseBranch}...HEAD`, {
    silent: true
  });

  if (!output) return [];

  return output.split('\n').filter(Boolean).map(line => {
    const parts = line.split('\t');
    const status = parts[0];
    const filePath = parts[parts.length - 1]; // Handle renames (R100\told\tnew)

    const statusMap = {
      'A': 'added',
      'M': 'modified',
      'D': 'deleted',
      'R': 'renamed',
      'C': 'copied'
    };

    return {
      status: statusMap[status.charAt(0)] || 'modified',
      path: filePath,
      oldPath: status.startsWith('R') ? parts[1] : null
    };
  });
}

/**
 * Get the diff stats (files changed, insertions, deletions)
 */
function getDiffStats(repoPath, baseBranch) {
  const output = gitExec(repoPath, `diff --stat origin/${baseBranch}...HEAD`, {
    silent: true
  });
  return output;
}

/**
 * Get recent commits on the branch (relative to base)
 */
function getCommitLog(repoPath, baseBranch, maxCount = 20) {
  const output = gitExec(
    repoPath,
    `log origin/${baseBranch}...HEAD --oneline --no-merges -n ${maxCount}`,
    { silent: true, allowFailure: true }
  );
  if (!output) return [];
  return output.split('\n').filter(Boolean).map(line => {
    const spaceIdx = line.indexOf(' ');
    return {
      hash: line.substring(0, spaceIdx),
      message: line.substring(spaceIdx + 1)
    };
  });
}

/**
 * Get the content of a file at the current HEAD
 */
function getFileContent(repoPath, filePath) {
  return gitExec(repoPath, `show HEAD:${filePath}`, {
    silent: true,
    allowFailure: true
  });
}

/**
 * Get the HEAD commit SHA and message.
 * @returns {{ sha: string, message: string }}
 */
function getHeadCommit(repoPath) {
  const sha = gitExec(repoPath, 'rev-parse HEAD', { silent: true, allowFailure: true });
  const msg = gitExec(repoPath, 'log --format=%s -1', { silent: true, allowFailure: true });
  return { sha: (sha || '').trim(), message: (msg || '').trim() };
}

/**
 * Simulate a merge of origin/<baseBranch> into HEAD without touching the working tree.
 * Uses `git merge-tree` which is pure read-only.
 *
 * @param {string} repoPath
 * @param {string} baseBranch  e.g. 'beta' or 'main'
 * @returns {{ hasConflicts: boolean, conflictFiles: string[] }}
 */
function getMergeability(repoPath, baseBranch) {
  try {
    // Find the common ancestor
    const mergeBase = gitExec(repoPath,
      `merge-base HEAD origin/${baseBranch}`,
      { silent: true, allowFailure: true }
    ).trim();

    if (!mergeBase) return { hasConflicts: false, conflictFiles: [] };

    // Simulate the merge tree (read-only, no working tree changes)
    const output = gitExec(repoPath,
      `merge-tree ${mergeBase} HEAD origin/${baseBranch}`,
      { silent: true, allowFailure: true }
    );

    if (!output || !output.trim()) return { hasConflicts: false, conflictFiles: [] };

    // If any conflict markers appear in the output, there are conflicts
    const hasConflicts = /^<{7} |^>{7} |^={7}$|changed in both/m.test(output);

    if (!hasConflicts) return { hasConflicts: false, conflictFiles: [] };

    // Extract conflicting file paths from merge-tree output
    // Lines like: "added in both" / "deleted in ours" / "content conflict"
    const conflictFiles = [];
    const lines = output.split('\n');
    for (let i = 0; i < lines.length; i++) {
      // merge-tree prints file paths after the mode/conflict type lines
      const m = lines[i].match(/^([0-9]+) [0-9a-f]{40} [0-9]\t(.+)$/);
      if (m) {
        const fp = m[2].trim();
        if (!conflictFiles.includes(fp)) conflictFiles.push(fp);
      }
    }

    return { hasConflicts: true, conflictFiles };
  } catch (_) {
    return { hasConflicts: false, conflictFiles: [] };
  }
}

module.exports = {
  gitExec,
  validateRepo,
  getRepoPath,
  fetchOrigin,
  getCurrentBranch,
  stashChanges,
  popStash,
  checkoutBranch,
  detectBaseBranch,
  getDiff,
  getChangedFiles,
  getDiffStats,
  getCommitLog,
  getFileContent,
  getHeadCommit,
  getMergeability
};
