'use strict';

const gitOps = require('./git-ops');
const { parseDiff } = require('./diff-parser');
const { getAIProvider } = require('./ai');
const { getVCSProvider } = require('./vcs');
const { runPreflightChecks } = require('./preflight');

/**
 * Review a PR branch end-to-end.
 * Steps: 0=init, 1=fetch, 2=checkout, 3=diff, 4=pre-flight, 5=ai-prep, 6=ai-review, 7=done
 */
async function reviewBranch({
  repoPath, repoName, branch, baseBranch, config,
  onProgress = () => {}, isCancelled = () => false
}) {
  const TOTAL = 7;
  let originalBranch = null;
  let didStash = false;

  const step = (msg, n) => onProgress(msg, n, TOTAL);
  const checkCancel = () => {
    if (isCancelled()) { const e = new Error('Review cancelled'); e.cancelled = true; throw e; }
  };

  try {
    step('Initializing review...', 0); checkCancel();
    originalBranch = gitOps.getCurrentBranch(repoPath);
    console.log('  Repo: ' + repoPath);

    step('Fetching latest from origin...', 1); checkCancel();
    gitOps.fetchOrigin(repoPath);
    didStash = gitOps.stashChanges(repoPath);
    if (didStash) console.log('  Stashed uncommitted changes');
    checkCancel();

    step('Checking out branch: ' + branch + '...', 2); checkCancel();
    gitOps.checkoutBranch(repoPath, branch);
    if (!baseBranch || baseBranch === 'auto') baseBranch = gitOps.detectBaseBranch(repoPath);
    console.log('  Base: origin/' + baseBranch);
    checkCancel();

    step('Computing diff against origin/' + baseBranch + '...', 3); checkCancel();
    const rawDiff = gitOps.getDiff(repoPath, baseBranch);
    const changedFiles = gitOps.getChangedFiles(repoPath, baseBranch);
    const commitLog = gitOps.getCommitLog(repoPath, baseBranch);
    const parsed = parseDiff(rawDiff);
    console.log('  ' + parsed.files.length + ' files (+' + parsed.totalAdditions + '/-' + parsed.totalDeletions + ')');

    if (parsed.files.length === 0) {
      step('No changes found — nothing to review', TOTAL);
      return buildResult({ repoName, branch, baseBranch, changedFiles, commitLog, parsed, aiComments: [], aiProvider: 'n/a' });
    }
    checkCancel();

    step('Running pre-flight checks...', 4); checkCancel();
    let vcs = null;
    let repoInfo = null;
    try {
      vcs = getVCSProvider(config, repoPath);
      repoInfo = vcs.provider.detectRepoInfo(repoPath, vcs.config);
    } catch (vcsErr) {
      console.log('  [VCS] Detection skipped: ' + vcsErr.message.split('\n')[0]);
    }

    const { sha: headSha } = gitOps.getHeadCommit(repoPath);
    const preflightComments = await runPreflightChecks({
      parsed, changedFiles, repoPath, baseBranch, repoInfo, branch, headSha, vcs
    });
    const conflictCount = preflightComments.filter(c => c.prefix === 'blocker').length;
    console.log('  Pre-flight: ' + preflightComments.length + ' finding(s)' + (conflictCount ? ' (' + conflictCount + ' blocker)' : ''));
    checkCancel();

    step('Preparing AI review engine...', 5); checkCancel();
    const ai = getAIProvider(config);
    console.log('  AI provider: ' + ai.name);

    step('Running AI review via ' + ai.name + ' — may take 1-3 min...', 6); checkCancel();

    let aiComments = [];
    try {
      const raw = await ai.provider.reviewCode({
        repoName, branchName: branch, diffContent: rawDiff, providerConfig: ai.config, repoPath
      });

      // Build a quick lookup: filePath -> parsed file object
      const fileMap = {};
      for (const f of parsed.files) fileMap[f.path] = f;

      aiComments = raw.map(c => ({
        id: uid(),
        filePath: c.file || 'unknown',
        line: c.line || null,
        severity: c.severity || 'info',
        prefix: c.prefix || null,
        category: c.category || 'maintainability',
        title: c.title || 'Review comment',
        content: c.comment || '',
        suggestion: c.suggestion || null,
        diffContext: buildDiffContext(fileMap[c.file] || null, c.line || null),
        pushed: false
      }));
      console.log('  ' + aiComments.length + ' AI comment(s) via ' + ai.name);
    } catch (err) {
      if (err.cancelled) throw err;
      console.warn('  AI review failed (' + ai.name + '): ' + err.message);
    }
    checkCancel();

    // Merge pre-flight findings first so they appear at the top
    const allComments = [
      ...preflightComments.map(c => ({
        id: uid(),
        filePath: c.filePath,
        line: c.line,
        severity: c.severity,
        prefix: c.prefix,
        category: c.category,
        title: c.title,
        content: c.content,
        suggestion: c.suggestion || null,
        diffContext: null,
        pushed: false
      })),
      ...aiComments
    ];

    step('Finalizing results...', TOTAL);
    return buildResult({ repoName, branch, baseBranch, changedFiles, commitLog, parsed, aiComments: allComments, aiProvider: ai.name });

  } finally {
    if (originalBranch) {
      try { gitOps.checkoutBranch(repoPath, originalBranch); }
      catch (e) { console.warn('  Could not restore branch: ' + e.message); }
    }
    if (didStash) {
      try { gitOps.popStash(repoPath); }
      catch (e) { console.warn('  Could not restore stash. Run: git stash pop'); }
    }
  }
}

function buildResult({ repoName, branch, baseBranch, changedFiles, commitLog, parsed, aiComments, aiProvider }) {
  return {
    repoName, branchName: branch, baseBranch,
    timestamp: new Date().toLocaleString(),
    aiProvider,
    stats: { filesChanged: changedFiles.length, totalAdditions: parsed.totalAdditions, totalDeletions: parsed.totalDeletions },
    aiComments, commitLog, changedFiles
  };
}

function uid() { return Date.now().toString(36) + Math.random().toString(36).substring(2, 9); }

/**
 * Extract ~9 lines of diff context around a comment's target line.
 * Returns null when no match is found.
 *
 * @param {object|null} file   - Parsed file object from parseDiff
 * @param {number|null} targetLine
 * @returns {Array|null}
 */
function buildDiffContext(file, targetLine) {
  if (!file || !targetLine || !file.hunks || file.hunks.length === 0) return null;

  for (let h = 0; h < file.hunks.length; h++) {
    const hunk = file.hunks[h];
    let newLine = hunk.newStart;
    let oldLine = hunk.oldStart;
    const numbered = [];

    for (let l = 0; l < hunk.lines.length; l++) {
      const hl = hunk.lines[l];
      if (hl.type === 'add') {
        numbered.push({ type: 'add', lineNumber: newLine, content: hl.content });
        newLine++;
      } else if (hl.type === 'del') {
        numbered.push({ type: 'del', lineNumber: oldLine, content: hl.content });
        oldLine++;
      } else {
        numbered.push({ type: 'context', lineNumber: newLine, content: hl.content });
        newLine++; oldLine++;
      }
    }

    // Check if this hunk is near the target line
    const covers = numbered.some(function (l) { return Math.abs(l.lineNumber - targetLine) <= 6; });
    if (!covers) continue;

    // Find closest line to target
    let bestIdx = 0;
    let minDist = Infinity;
    for (let k = 0; k < numbered.length; k++) {
      const d = Math.abs(numbered[k].lineNumber - targetLine);
      if (d < minDist) { minDist = d; bestIdx = k; }
    }

    const start = Math.max(0, bestIdx - 4);
    const end   = Math.min(numbered.length - 1, bestIdx + 4);
    return numbered.slice(start, end + 1);
  }

  return null;
}

module.exports = { reviewBranch };
