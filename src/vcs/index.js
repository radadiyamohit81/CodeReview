'use strict';

/**
 * VCS Provider Factory
 *
 * All VCS providers expose the same interface:
 *   detectRepoInfo(repoPath, providerConfig) => { owner, repo, baseUrl } | null
 *   getPRForBranch(owner, repo, branch, providerConfig) => prId | null
 *   postInlineComment(owner, repo, prId, comment, providerConfig) => void
 *   postSummaryComment(owner, repo, prId, content, providerConfig) => void
 *
 * Available providers: bitbucket | bitbucket_cloud | github | github_enterprise | gitlab | gitlab_self
 * Set "vcs.provider" in config.json, or use "auto" to detect from git remote.
 */

const { execSync } = require('child_process');

const PROVIDER_MODULES = {
  bitbucket: './bitbucket',
  bitbucket_cloud: './bitbucket',
  github: './github',
  github_enterprise: './github',
  gitlab: './gitlab',
  gitlab_self: './gitlab'
};

/**
 * Auto-detect VCS provider from the git remote origin URL.
 */
function detectProviderFromRemote(repoPath) {
  try {
    const url = execSync('git config --get remote.origin.url', {
      cwd: repoPath,
      stdio: 'pipe'
    }).toString().trim().toLowerCase();

    if (url.includes('github.com')) return 'github';
    if (url.includes('github_enterprise') || url.includes('ghe.')) return 'github_enterprise';
    if (url.includes('gitlab.com')) return 'gitlab';
    if (url.includes('bitbucket.org')) return 'bitbucket_cloud';
    if (url.includes('bitbucket')) return 'bitbucket';
    if (url.includes('gitlab')) return 'gitlab_self';
    return null;
  } catch (_) {
    return null;
  }
}

/**
 * Get the VCS provider module + its resolved config.
 *
 * @param {object} config - Full app config (from loadConfig())
 * @param {string} repoPath - Absolute path to the git repository
 * @returns {{ provider: object, config: object, name: string }}
 */
function getVCSProvider(config, repoPath) {
  const vcsConfig = config.vcs || {};
  let providerName = (vcsConfig.provider || 'auto').toLowerCase();

  if (providerName === 'auto') {
    providerName = detectProviderFromRemote(repoPath);
    if (!providerName) {
      throw new Error(
        'Could not auto-detect VCS provider from git remote.\n' +
        'Please set "vcs.provider" in config.json.\n' +
        `Available options: ${Object.keys(PROVIDER_MODULES).join(', ')}`
      );
    }
  }

  const modulePath = PROVIDER_MODULES[providerName];
  if (!modulePath) {
    throw new Error(
      `Unknown VCS provider: "${providerName}".\n` +
      `Available options: ${Object.keys(PROVIDER_MODULES).join(', ')}`
    );
  }

  const providerConfig = (vcsConfig.providers || {})[providerName] || {};

  return {
    provider: require(modulePath),
    config: { ...providerConfig, _providerName: providerName },
    name: providerName
  };
}

module.exports = { getVCSProvider, detectProviderFromRemote };
