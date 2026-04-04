'use strict';

const gitOps = require('./git-ops');
const { parseDiff } = require('./diff-parser');
const { getAIProvider } = require('./ai');

/**
 * Review a PR branch end-to-end.
 * Steps: 0=init, 1=fetch, 2=checkout, 3=diff, 4=ai-prep, 5=ai-review, 6=done
 */
async function reviewBranch({
  repoPath, repoName, branch, baseBranch, config,
  onProgress = () => {}, isCancelled = () => false
}) {
  const TOTAL = 6;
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

    step('Preparing AI review engine...', 4); checkCancel();
    const ai = getAIProvider(config);
    console.log('  AI provider: ' + ai.name);

    step('Running AI review via ' + ai.name + ' — may take 1-3 min...', 5); checkCancel();

    let aiComments = [];
    try {
      const raw = await ai.provider.reviewCode({
        repoName, branchName: branch, diffContent: rawDiff, providerConfig: ai.config, repoPath
      });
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
        pushed: false
      }));
      console.log('  ' + aiComments.length + ' AI comment(s) via ' + ai.name);
    } catch (err) {
      if (err.cancelled) throw err;
      console.warn('  AI review failed (' + ai.name + '): ' + err.message);
    }
    checkCancel();

    step('Finalizing results...', TOTAL);
    return buildResult({ repoName, branch, baseBranch, changedFiles, commitLog, parsed, aiComments, aiProvider: ai.name });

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

module.exports = { reviewBranch };
