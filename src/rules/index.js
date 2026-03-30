const codeQualityRules = require('./code-quality');
const securityRules = require('./security');
const bestPracticesRules = require('./best-practices');

/**
 * All available generic rule sets
 */
const RULESETS = {
  'code-quality': codeQualityRules,
  'security': securityRules,
  'best-practices': bestPracticesRules
};

/**
 * Languages each generic ruleset applies to.
 */
const LANGUAGE_APPLICABILITY = {
  'javascript': ['code-quality', 'security', 'best-practices'],
  'typescript': ['code-quality', 'security', 'best-practices'],
  'haskell':    ['code-quality', 'security'],
  'python':     ['code-quality', 'security'],
  'java':       ['code-quality', 'security'],
  'go':         ['code-quality', 'security'],
  'sql':        ['security'],
  'html':       ['security'],
  'css':        [],
  'scss':       [],
  'json':       [],
  'yaml':       [],
  'markdown':   [],
  'shell':      ['security'],
};

/**
 * Run all enabled rules against a parsed file's additions.
 * Supports both generic rules and repo-specific rules.
 *
 * @param {object} file - Parsed file object from diff-parser
 * @param {object} config - Review configuration
 * @param {object|null} repoRules - Repo-specific rules (from repo-rules loader)
 * @returns {array} Array of findings
 */
function runRules(file, config, repoRules = null) {
  const findings = [];
  const { enabledRulesets = [], customRules = [] } = config;

  // ── Run repo-specific rules first (if available) ──
  if (repoRules && repoRules.rules) {
    for (const rule of repoRules.rules) {
      // Check if rule applies to this file
      if (repoRules.ruleApplies && !repoRules.ruleApplies(rule, file.language, file.path)) {
        continue;
      }

      try {
        const ruleFindings = rule.check(file, file.additions, config);
        if (ruleFindings && ruleFindings.length > 0) {
          findings.push(...ruleFindings.map(f => ({
            ...f,
            filePath: file.path,
            ruleId: rule.id,
            ruleName: rule.name,
            severity: f.severity || rule.severity || 'warning',
            category: rule.category || 'repo-specific'
          })));
        }
      } catch (err) {
        findings.push({
          filePath: file.path,
          line: 0,
          content: '',
          message: `Rule "${rule.id}" crashed: ${err.message}`,
          severity: 'info',
          ruleId: rule.id,
          ruleName: rule.name,
          category: 'internal'
        });
      }
    }

    // If repo has specific rules, skip generic rules that overlap
    // (repo rules take precedence)
    const repoRuleIds = new Set(repoRules.rules.map(r => r.id));

    // Map of generic rules that are superseded by repo rules
    const superseded = new Set();
    if (repoRuleIds.has('lh-use-logdata')) superseded.add('no-console-log');
    if (repoRuleIds.has('lh-no-any')) superseded.add('no-any-type');
    if (repoRuleIds.has('lh-no-direct-html')) superseded.add('no-innerHTML');

    // Run generic rules, skipping superseded ones
    runGenericRules(file, config, findings, superseded);
  } else {
    // No repo rules — run all generic rules
    runGenericRules(file, config, findings, new Set());
  }

  // Run custom regex rules
  if (customRules && customRules.length > 0) {
    for (const customRule of customRules) {
      const customFindings = runCustomRule(customRule, file);
      findings.push(...customFindings);
    }
  }

  return findings;
}

/**
 * Run generic (non-repo-specific) rules
 */
function runGenericRules(file, config, findings, superseded) {
  const { enabledRulesets = [] } = config;
  const applicableRulesets = LANGUAGE_APPLICABILITY[file.language] || ['code-quality', 'security'];

  for (const rulesetName of enabledRulesets) {
    if (!applicableRulesets.includes(rulesetName)) continue;

    const ruleset = RULESETS[rulesetName];
    if (!ruleset) continue;

    for (const rule of ruleset) {
      // Skip if superseded by repo-specific rule
      if (superseded.has(rule.id)) continue;

      try {
        const ruleFindings = rule.check(file, file.additions, config);
        if (ruleFindings && ruleFindings.length > 0) {
          findings.push(...ruleFindings.map(f => ({
            ...f,
            filePath: file.path,
            ruleId: rule.id,
            ruleName: rule.name,
            severity: f.severity || rule.severity || 'warning',
            category: rulesetName
          })));
        }
      } catch (err) {
        findings.push({
          filePath: file.path,
          line: 0,
          content: '',
          message: `Rule "${rule.id}" crashed: ${err.message}`,
          severity: 'info',
          ruleId: rule.id,
          ruleName: rule.name,
          category: 'internal'
        });
      }
    }
  }
}

/**
 * Run a custom regex-based rule
 */
function runCustomRule(rule, file) {
  const findings = [];
  const regex = new RegExp(rule.pattern, rule.flags || 'i');

  for (const addition of file.additions) {
    if (regex.test(addition.content)) {
      findings.push({
        filePath: file.path,
        line: addition.lineNumber,
        content: addition.content,
        message: rule.message || `Matches custom pattern: ${rule.pattern}`,
        severity: rule.severity || 'warning',
        ruleId: `custom-${rule.id || 'regex'}`,
        ruleName: rule.name || 'Custom Rule',
        category: 'custom'
      });
    }
  }

  return findings;
}

/**
 * Get information about all available rules (generic + repo-specific)
 */
function listRules(repoRules = null) {
  const allRules = [];

  // Generic rules
  for (const [rulesetName, rules] of Object.entries(RULESETS)) {
    for (const rule of rules) {
      allRules.push({
        id: rule.id,
        name: rule.name,
        severity: rule.severity,
        category: rulesetName,
        description: rule.description,
        source: 'generic'
      });
    }
  }

  // Repo-specific rules
  if (repoRules && repoRules.rules) {
    for (const rule of repoRules.rules) {
      allRules.push({
        id: rule.id,
        name: rule.name,
        severity: rule.severity,
        category: rule.category || 'repo-specific',
        description: rule.description,
        source: 'repo-specific'
      });
    }
  }

  return allRules;
}

module.exports = {
  runRules,
  listRules,
  RULESETS
};
