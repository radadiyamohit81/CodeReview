'use strict';

const gitOps = require('./git-ops');

/**
 * Pre-flight checks — deterministic, instant checks that run on every branch
 * before the AI review step.
 *
 * Each check returns an array of comment-shaped objects:
 *   { filePath, line, severity, prefix, category, title, content, suggestion }
 *
 * Checks:
 *   1. Merge conflict markers committed into the branch
 *   2. Memory bank / documentation not updated alongside code changes
 *   3. Dependency file changed without a lockfile update
 *   4. CI / build configuration file changed
 *   5. Oversized PR (hard to review)
 *   6. CI build status via VCS API
 */

// Patterns that identify memory-bank / documentation files
const MEMORY_PATTERNS = [
  /^memory-bank\//i,
  /^\.cursor\//i,
  /^docs?\//i,
  /^AGENTS\.md$/i,
  /^README\.md$/i,
  /^CLAUDE\.md$/i,
  /^\.github\/copilot-instructions\.md$/i,
  /^copilot-instructions\.md$/i,
  /^\.instructions\.md$/i,
  /^CHANGELOG\.md$/i,
  /^ARCHITECTURE\.md$/i,
];

// Patterns for source code files (count toward "significant change" threshold)
const SOURCE_PATTERNS = [
  /\.(js|ts|jsx|tsx|py|hs|go|java|rb|rs|cpp|c|cs|swift|kt|scala|ex|exs)$/i,
];

// Patterns for CI configuration files
const CI_PATTERNS = [
  /^\.github\/workflows\//i,
  /^Jenkinsfile$/,
  /^\.travis\.yml$/,
  /^\.circleci\//i,
  /^bitbucket-pipelines\.yml$/,
  /^\.gitlab-ci\.yml$/,
  /^Makefile$/,
  /^docker-compose.*\.yml$/,
];

// Dependency manifest patterns (trigger lockfile check)
const DEPENDENCY_MANIFEST = /^(package\.json|requirements.*\.txt|Pipfile|pyproject\.toml|Gemfile|composer\.json|Cargo\.toml|go\.mod)$/;

// ─────────────────────────────────────────────────────────────────────────────
// Check 1 — Merge conflicts (two-layer detection)
//   Layer A: committed conflict markers already in the diff (developer forgot
//            to resolve before committing)
//   Layer B: simulate merge via `git merge-tree` to catch divergent branches
//            that *would* conflict — the Bitbucket "can't be merged" case
// ─────────────────────────────────────────────────────────────────────────────
function checkMergeConflicts(parsed, repoPath, baseBranch) {
  var findings = [];

  // ── Layer A: committed markers ──
  for (var i = 0; i < parsed.files.length; i++) {
    var file = parsed.files[i];
    for (var j = 0; j < file.additions.length; j++) {
      var ln = file.additions[j];
      var c = ln.content || '';
      if (/^<{7} /.test(c) || /^>{7} /.test(c) || /^={7}$/.test(c.trim())) {
        findings.push({
          filePath: file.path,
          line: ln.lineNumber,
          severity: 'error',
          prefix: 'blocker',
          category: 'pre-flight',
          title: 'Merge conflict marker committed in code',
          content: 'Unresolved conflict marker found: `' + c.trim() + '`. The branch contains committed conflict markers and will not compile or run correctly.',
          suggestion: 'Resolve all conflicts and remove the `<<<<<<< / ======= / >>>>>>>` markers before merging.'
        });
      }
    }
  }

  // ── Layer B: simulated merge via git merge-tree (read-only) ──
  if (repoPath && baseBranch) {
    try {
      var mergeResult = gitOps.getMergeability(repoPath, baseBranch);
      if (mergeResult.hasConflicts) {
        var fileList = mergeResult.conflictFiles.length > 0
          ? '\n\nConflicting files:\n' + mergeResult.conflictFiles.map(function (f) { return '- `' + f + '`'; }).join('\n')
          : '';
        findings.push({
          filePath: '(repository)',
          line: null,
          severity: 'error',
          prefix: 'blocker',
          category: 'pre-flight',
          title: 'Branch has merge conflicts with ' + baseBranch,
          content: 'This branch **cannot be merged** into `' + baseBranch + '` without resolving conflicts. Git merge simulation detected conflicting changes.' + fileList,
          suggestion: 'Run `git fetch origin && git merge origin/' + baseBranch + '` (or rebase), resolve the conflicts, and push again.'
        });
      }
    } catch (_) { /* merge-tree is best-effort */ }
  }

  return findings;
}

// ─────────────────────────────────────────────────────────────────────────────
// Check 2 — Memory bank / documentation not updated
// ─────────────────────────────────────────────────────────────────────────────
function checkMemoryBankUpdated(changedFiles, parsed) {
  var srcFiles = changedFiles.filter(function (f) {
    return SOURCE_PATTERNS.some(function (p) { return p.test(f.path); });
  });
  var docFiles = changedFiles.filter(function (f) {
    return MEMORY_PATTERNS.some(function (p) { return p.test(f.path); });
  });

  // Only trigger when the change is significant
  if (srcFiles.length < 3 && (parsed.totalAdditions || 0) < 50) return [];
  if (docFiles.length > 0) return []; // docs were touched — fine

  return [{
    filePath: '(repository)',
    line: null,
    severity: 'warning',
    prefix: 'suggestion',
    category: 'pre-flight',
    title: 'Memory bank / docs not updated',
    content: srcFiles.length + ' source file(s) changed (+' + (parsed.totalAdditions || 0) + ' lines) but no memory bank or documentation files were updated in this PR.',
    suggestion: 'Consider updating memory-bank/, docs/, README.md, AGENTS.md, or CLAUDE.md to reflect the purpose and impact of this change so future reviewers and AI agents have accurate context.'
  }];
}

// ─────────────────────────────────────────────────────────────────────────────
// Check 3 — Dependency file changed without lockfile update
// ─────────────────────────────────────────────────────────────────────────────
function checkLockfileSync(changedFiles) {
  var findings = [];
  var changedSet = new Set(changedFiles.map(function (f) { return f.path; }));

  var lockfileNames = ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'poetry.lock', 'Gemfile.lock', 'composer.lock', 'Cargo.lock', 'go.sum'];

  for (var i = 0; i < changedFiles.length; i++) {
    var f = changedFiles[i];
    var name = f.path.split('/').pop();
    if (!DEPENDENCY_MANIFEST.test(name)) continue;

    var dir = f.path.includes('/') ? f.path.substring(0, f.path.lastIndexOf('/') + 1) : '';

    var anyLockChanged = lockfileNames.some(function (lk) {
      return changedSet.has(dir + lk) || changedSet.has(lk);
    });

    if (!anyLockChanged) {
      findings.push({
        filePath: f.path,
        line: null,
        severity: 'warning',
        prefix: 'nit',
        category: 'pre-flight',
        title: 'Dependency file changed without lockfile update',
        content: '`' + f.path + '` was modified but no corresponding lockfile (package-lock.json, yarn.lock, etc.) was updated in this diff.',
        suggestion: 'Run `npm install`, `yarn`, or the appropriate package manager to regenerate the lockfile and commit it alongside this change.'
      });
    }
  }

  return findings;
}

// ─────────────────────────────────────────────────────────────────────────────
// Check 4 — CI / build configuration changed
// ─────────────────────────────────────────────────────────────────────────────
function checkCIConfigChanged(changedFiles) {
  var ciFiles = changedFiles.filter(function (f) {
    return CI_PATTERNS.some(function (p) { return p.test(f.path); });
  });

  return ciFiles.map(function (f) {
    return {
      filePath: f.path,
      line: null,
      severity: 'warning',
      prefix: 'FYI',
      category: 'pre-flight',
      title: 'CI / build configuration changed',
      content: '`' + f.path + '` was modified. CI/build pipeline changes affect every developer and all future builds.',
      suggestion: 'Ensure this pipeline change is intentional, reviewed by the whole team, and that existing workflows still pass on the updated config.'
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Check 5 — Large PR
// ─────────────────────────────────────────────────────────────────────────────
function checkLargePR(parsed, changedFiles) {
  var fileCount = changedFiles.length;
  var totalLines = (parsed.totalAdditions || 0) + (parsed.totalDeletions || 0);

  if (fileCount >= 30 || totalLines >= 1000) {
    return [{
      filePath: '(repository)',
      line: null,
      severity: 'warning',
      prefix: 'consider',
      category: 'pre-flight',
      title: 'Very large PR — consider splitting',
      content: 'This PR touches ' + fileCount + ' file(s) and changes ' + totalLines + ' lines (+' + (parsed.totalAdditions || 0) + ' / -' + (parsed.totalDeletions || 0) + '). Very large PRs are difficult to review thoroughly and increase the risk of missed issues.',
      suggestion: 'Split this into smaller, focused PRs — one per feature, fix, or refactoring concern.'
    }];
  }

  if (fileCount >= 15 || totalLines >= 500) {
    return [{
      filePath: '(repository)',
      line: null,
      severity: 'info',
      prefix: 'nit',
      category: 'pre-flight',
      title: 'Large PR',
      content: 'This PR changes ' + fileCount + ' file(s) across ' + totalLines + ' lines. It is on the larger side.',
      suggestion: 'Ensure the PR description clearly explains all the changes made.'
    }];
  }

  return [];
}

// ─────────────────────────────────────────────────────────────────────────────
// Check 6 — CI build status via VCS API
// ─────────────────────────────────────────────────────────────────────────────
async function checkBuildStatus(repoInfo, branch, headSha, vcs) {
  if (!vcs || !vcs.provider || typeof vcs.provider.getBuildStatus !== 'function') return [];
  if (!repoInfo || !headSha) return [];

  try {
    var status = await vcs.provider.getBuildStatus(
      repoInfo.owner, repoInfo.repo, branch, headSha, vcs.config
    );
    if (!status) {
      console.log('  [Build] No build statuses found for commit ' + headSha.slice(0, 8));
      return [];
    }

    console.log('  [Build] State: ' + status.state + (status.name ? ' (' + status.name + ')' : ''));

    if (status.state === 'failed' || status.state === 'error') {
      return [{
        filePath: '(repository)',
        line: null,
        severity: 'error',
        prefix: 'blocker',
        category: 'pre-flight',
        title: 'CI build failed',
        content: 'The CI build for this branch is **failing**' + (status.name ? ' (' + status.name + ')' : '') + '.' + (status.url ? '\n\nSee: ' + status.url : ''),
        suggestion: 'Fix all failing CI checks before merging. Check the build logs for details.'
      }];
    }

    if (status.state === 'running' || status.state === 'pending') {
      return [{
        filePath: '(repository)',
        line: null,
        severity: 'info',
        prefix: 'FYI',
        category: 'pre-flight',
        title: 'CI build in progress',
        content: 'The CI pipeline for this branch is currently **running**' + (status.name ? ' (' + status.name + ')' : '') + '.' + (status.url ? '\n\nSee: ' + status.url : ''),
        suggestion: 'Wait for the build to complete before merging.'
      }];
    }

    if (status.state === 'success') {
      return [{
        filePath: '(repository)',
        line: null,
        severity: 'info',
        prefix: 'praise',
        category: 'pre-flight',
        title: 'CI build passed',
        content: 'All CI checks are passing' + (status.name ? ' \u2014 ' + status.name : '') + '.',
        suggestion: null
      }];
    }
  } catch (err) {
    // Best-effort: log so the developer can debug, but never fail the review
    console.warn('  [Build] Could not fetch build status:', err.message);
  }

  return [];
}

// ─────────────────────────────────────────────────────────────────────────────
// Main entry point
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Run all pre-flight checks.
 *
 * @param {object} opts
 * @param {object}   opts.parsed       - Parsed diff from parseDiff()
 * @param {Array}    opts.changedFiles - Changed file list from getChangedFiles()
 * @param {string}   opts.repoPath     - Absolute path to the git repo (for merge-tree)
 * @param {string}   opts.baseBranch   - Base branch name (e.g. 'beta', 'main')
 * @param {object}   opts.repoInfo     - { owner, repo, baseUrl } from VCS detectRepoInfo()
 * @param {string}   opts.branch       - Branch name
 * @param {string}   opts.headSha      - HEAD commit SHA
 * @param {object}   opts.vcs          - { provider, config } from getVCSProvider()
 * @returns {Promise<Array>} Comment-shaped findings
 */
async function runPreflightChecks({ parsed, changedFiles, repoPath, baseBranch, repoInfo, branch, headSha, vcs }) {
  var all = [];

  all.push(...checkMergeConflicts(parsed, repoPath, baseBranch));
  all.push(...checkMemoryBankUpdated(changedFiles, parsed));
  all.push(...checkLockfileSync(changedFiles));
  all.push(...checkCIConfigChanged(changedFiles));
  all.push(...checkLargePR(parsed, changedFiles));

  var buildFindings = await checkBuildStatus(repoInfo, branch, headSha, vcs);
  all.push(...buildFindings);

  return all;
}

module.exports = { runPreflightChecks };
