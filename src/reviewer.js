const gitOps = require('./git-ops');
const { parseDiff } = require('./diff-parser');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { generateAIReview } = require('./ai-reviewer');

/**
 * Main review orchestrator — AI-only review.
 *
 * Takes a repo path, branch name, and config, then:
 * 1. Fetches latest from origin
 * 2. Stashes any local changes
 * 3. Checks out the review branch (synced to origin)
 * 4. Gets the diff against the base branch
 * 5. Sends the full diff to the AI for review
 * 6. Restores the original branch
 * 7. Returns the AI review comments for human approval
 */
async function reviewBranch({ repoPath, repoName, branch, baseBranch, config, onProgress = () => {} }) {
  let originalBranch = null;
  let didStash = false;

  try {
    // Step 1: Remember current branch
    onProgress('Switching to repository...', 5);
    originalBranch = gitOps.getCurrentBranch(repoPath);
    console.log(`  📂 Repository: ${repoPath}`);
    console.log(`  🌿 Current branch: ${originalBranch}`);

    // Step 2: Fetch latest
    console.log('  📡 Fetching latest from origin...');
    onProgress('Fetching latest from origin...', 10);
    gitOps.fetchOrigin(repoPath);

    // Step 3: Stash uncommitted changes
    didStash = gitOps.stashChanges(repoPath);
    if (didStash) {
      console.log('  📦 Stashed uncommitted changes');
    }

    // Step 4: Checkout the review branch
    console.log(`  🔀 Checking out branch: ${branch}`);
    onProgress('Checking out branch...', 15);
    gitOps.checkoutBranch(repoPath, branch);

    // Step 5: Detect base branch
    if (!baseBranch || baseBranch === 'auto') {
      baseBranch = gitOps.detectBaseBranch(repoPath);
    }
    console.log(`  🎯 Comparing against: origin/${baseBranch}`);

    // Step 6: Get diff and stats
    console.log('  📊 Computing diff...');
    onProgress('Computing diff...', 20);
    const rawDiff = gitOps.getDiff(repoPath, baseBranch);
    const changedFiles = gitOps.getChangedFiles(repoPath, baseBranch);
    const commitLog = gitOps.getCommitLog(repoPath, baseBranch);

    // Step 7: Parse diff for stats
    const parsed = parseDiff(rawDiff);
    console.log(`  📄 ${parsed.files.length} files in diff (+${parsed.totalAdditions} / -${parsed.totalDeletions})`);

    if (parsed.files.length === 0) {
      console.log('  ⚠️ No changes detected in diff. Make sure the branch has commits ahead of the base.');
      onProgress('No changes found in diff.', 100);
      return {
        repoName,
        branchName: branch,
        baseBranch,
        timestamp: new Date().toLocaleString(),
        stats: {
          filesChanged: 0,
          totalAdditions: 0,
          totalDeletions: 0
        },
        aiComments: [],
        commitLog,
        changedFiles
      };
    }

    // Step 8: Send to AI for review
    console.log('  🤖 Triggering AI Reviewer...');
    onProgress('Running AI Reviewer... (this might take 2-4 minutes)', 40);

    let aiComments = [];
    try {
      const tempDiffPath = path.join(os.tmpdir(), `diff_${Date.now()}.diff`);
      fs.writeFileSync(tempDiffPath, rawDiff, 'utf8');

      const rawAiComments = await generateAIReview(repoName, branch, tempDiffPath, []);

      // Add IDs and pushed tracking
      aiComments = rawAiComments.map(c => ({
        id: Math.random().toString(36).substring(2, 12),
        ...c,
        pushed: false
      }));

      console.log(`  🧠 AI generated ${aiComments.length} review comment(s).`);
      try { fs.unlinkSync(tempDiffPath); } catch (e) { }
    } catch (err) {
      console.warn(`  ⚠️ AI Review Error: ${err.message}`);
    }

    onProgress('Finalizing results...', 95);

    return {
      repoName,
      branchName: branch,
      baseBranch,
      timestamp: new Date().toLocaleString(),
      stats: {
        filesChanged: changedFiles.length,
        totalAdditions: parsed.totalAdditions,
        totalDeletions: parsed.totalDeletions
      },
      aiComments,
      commitLog,
      changedFiles
    };

  } finally {
    // Always restore original branch and unstash
    if (originalBranch) {
      try {
        console.log(`  🔙 Restoring branch: ${originalBranch}`);
        gitOps.checkoutBranch(repoPath, originalBranch);
      } catch (err) {
        console.warn(`  ⚠️ Could not restore branch ${originalBranch}: ${err.message}`);
      }
    }
    if (didStash) {
      try {
        gitOps.popStash(repoPath);
        console.log('  📦 Restored stashed changes');
      } catch (err) {
        console.warn('  ⚠️ Could not restore stash. Run `git stash pop` manually.');
      }
    }
  }
}

module.exports = { reviewBranch };
