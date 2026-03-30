const fs = require('fs');
const path = require('path');
const os = require('os');

/**
 * Default configuration values
 */
const DEFAULTS = {
  reposDirectory: '~/Desktop/Repository',
  defaultBaseBranch: 'auto',
  severity: 'warning',
  maxIssuesPerFile: 15,
  maxTotalIssues: 100,
  ignorePatterns: [
    '*.min.js', '*.min.css', '*.map', '*.snap',
    '*.png', '*.jpg', '*.gif', '*.svg', '*.ico',
    '*.woff', '*.woff2', '*.ttf', '*.eot',
    'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml',
    'dist/**', 'build/**', 'node_modules/**', '.git/**',
    'coverage/**', '__snapshots__/**'
  ],
  enabledRulesets: ['code-quality', 'security', 'best-practices'],
  customRules: []
};

/**
 * Severity levels ordered by priority
 */
const SEVERITY_LEVELS = {
  error: 3,
  warning: 2,
  info: 1
};

/**
 * Resolves ~ to the user's home directory
 */
function expandHome(filepath) {
  if (filepath.startsWith('~/') || filepath === '~') {
    return filepath.replace('~', os.homedir());
  }
  return filepath;
}

/**
 * Load configuration from .reviewrc.json and merge with defaults
 */
function loadConfig(overrides = {}) {
  let fileConfig = {};

  // Try to load .reviewrc.json from the project root
  const configPath = path.join(__dirname, '..', '.reviewrc.json');
  if (fs.existsSync(configPath)) {
    try {
      const raw = fs.readFileSync(configPath, 'utf-8');
      fileConfig = JSON.parse(raw);
    } catch (err) {
      console.warn(`⚠️  Warning: Could not parse .reviewrc.json: ${err.message}`);
    }
  }

  // Merge: defaults < file config < CLI overrides
  const config = { ...DEFAULTS, ...fileConfig, ...overrides };

  // Expand ~ in reposDirectory
  config.reposDirectory = expandHome(config.reposDirectory);

  return config;
}

/**
 * Check if a file path matches any ignore pattern
 */
function shouldIgnoreFile(filePath, ignorePatterns) {
  return ignorePatterns.some(pattern => {
    // Convert glob-like pattern to regex
    if (pattern.includes('**')) {
      // Match directory patterns like "dist/**"
      const prefix = pattern.replace('/**', '');
      return filePath.startsWith(prefix + '/') || filePath === prefix;
    }
    if (pattern.startsWith('*.')) {
      // Match extension patterns like "*.min.js"
      return filePath.endsWith(pattern.slice(1));
    }
    // Exact match
    return filePath === pattern || filePath.endsWith('/' + pattern);
  });
}

/**
 * Check if severity meets the minimum threshold
 */
function meetsMinSeverity(severity, minSeverity) {
  return (SEVERITY_LEVELS[severity] || 0) >= (SEVERITY_LEVELS[minSeverity] || 0);
}

/**
 * Detect language from file extension
 */
function detectLanguage(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const langMap = {
    '.js': 'javascript',
    '.jsx': 'javascript',
    '.ts': 'typescript',
    '.tsx': 'typescript',
    '.py': 'python',
    '.java': 'java',
    '.go': 'go',
    '.rb': 'ruby',
    '.rs': 'rust',
    '.php': 'php',
    '.css': 'css',
    '.scss': 'scss',
    '.less': 'less',
    '.html': 'html',
    '.json': 'json',
    '.yaml': 'yaml',
    '.yml': 'yaml',
    '.md': 'markdown',
    '.sql': 'sql',
    '.hs': 'haskell',
    '.lhs': 'haskell',
    '.cabal': 'cabal',
    '.sh': 'shell',
    '.bash': 'shell',
    '.zsh': 'shell',
  };
  return langMap[ext] || 'unknown';
}

module.exports = {
  loadConfig,
  shouldIgnoreFile,
  meetsMinSeverity,
  detectLanguage,
  expandHome,
  SEVERITY_LEVELS,
  DEFAULTS
};
