/**
 * Repository-specific rules loader.
 *
 * Each repository can have its own set of review rules defined
 * in a file named after the repo (e.g., lighthouse.js).
 *
 * The loader checks if a repo-specific ruleset exists and merges
 * it with the generic rules.
 */

const fs = require('fs');
const path = require('path');

/**
 * Map of repo names to their rule file names.
 * Add new repos here as needed.
 */
const REPO_RULE_MAP = {
  'lighthouse': 'lighthouse',
  'vayu': 'vayu',
  'nimble': 'nimble',
  // Add more repos:
  // 'breeze-payments': 'breeze-payments',
  // 'vtex': 'vtex',
};

/**
 * Load repo-specific rules for a given repository name.
 *
 * @param {string} repoName - The repository folder name
 * @returns {object|null} Repo rules object with { rules, config } or null if no specific rules
 */
function loadRepoRules(repoName) {
  const ruleFileName = REPO_RULE_MAP[repoName];

  if (!ruleFileName) {
    return null;
  }

  const rulePath = path.join(__dirname, `${ruleFileName}.js`);
  if (!fs.existsSync(rulePath)) {
    return null;
  }

  try {
    const repoRules = require(rulePath);
    return repoRules;
  } catch (err) {
    console.warn(`⚠️  Warning: Could not load repo rules for "${repoName}": ${err.message}`);
    return null;
  }
}

/**
 * List all available repo-specific rulesets
 */
function listRepoRules() {
  const repos = [];
  for (const [repoName, ruleFile] of Object.entries(REPO_RULE_MAP)) {
    const rulePath = path.join(__dirname, `${ruleFile}.js`);
    if (fs.existsSync(rulePath)) {
      try {
        const repoRules = require(rulePath);
        repos.push({
          repoName,
          ruleCount: repoRules.rules ? repoRules.rules.length : 0,
          categories: repoRules.categories || [],
          description: repoRules.description || ''
        });
      } catch (e) {
        repos.push({ repoName, ruleCount: 0, categories: [], description: 'Error loading' });
      }
    }
  }
  return repos;
}

module.exports = {
  loadRepoRules,
  listRepoRules,
  REPO_RULE_MAP
};
