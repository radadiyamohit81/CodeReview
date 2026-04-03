const fs = require('fs');
const path = require('path');
const os = require('os');

const CONFIG_PATH = path.join(__dirname, '..', 'config.json');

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
  customRules: [],
  ai: {
    provider: 'copilot',
    providers: {
      copilot: { apiUrl: 'https://models.inference.ai.azure.com', tokenEnvVar: 'GITHUB_TOKEN', model: 'gpt-4o', timeout: 300000 },
      juspay: { apiUrl: 'https://grid.ai.juspay.net', tokenEnvVar: 'JUSPAY_API_KEY', model: 'glm-latest', timeout: 300000 },
      minimax: { apiUrl: 'https://api.minimax.chat/v1', tokenEnvVar: 'MINIMAX_API_KEY', model: 'MiniMax-Text-01', timeout: 300000 },
      openai: { apiUrl: 'https://api.openai.com/v1', tokenEnvVar: 'OPENAI_API_KEY', model: 'gpt-4o', timeout: 300000 }
    }
  },
  vcs: {
    provider: 'auto',
    providers: {
      bitbucket: { baseUrl: 'https://bitbucket.juspay.net', tokenEnvVar: 'BITBUCKET_TOKEN', type: 'server' },
      bitbucket_cloud: { baseUrl: 'https://api.bitbucket.org/2.0', tokenEnvVar: 'BITBUCKET_TOKEN', type: 'cloud' },
      github: { baseUrl: 'https://api.github.com', tokenEnvVar: 'GITHUB_TOKEN' },
      github_enterprise: { baseUrl: 'https://your-ghe.example.com/api/v3', tokenEnvVar: 'GITHUB_TOKEN' },
      gitlab: { baseUrl: 'https://gitlab.com', tokenEnvVar: 'GITLAB_TOKEN' },
      gitlab_self: { baseUrl: 'https://your-gitlab.example.com', tokenEnvVar: 'GITLAB_TOKEN' }
    }
  }
};

const SEVERITY_LEVELS = { error: 3, warning: 2, info: 1 };

function expandHome(filepath) {
  if (filepath && (filepath.startsWith('~/') || filepath === '~')) {
    return filepath.replace('~', os.homedir());
  }
  return filepath;
}

function deepMerge(target, source) {
  const result = { ...target };
  for (const key of Object.keys(source)) {
    if (key.startsWith('_')) continue;
    const srcVal = source[key];
    const tgtVal = target[key];
    if (srcVal && typeof srcVal === 'object' && !Array.isArray(srcVal) &&
        tgtVal && typeof tgtVal === 'object' && !Array.isArray(tgtVal)) {
      result[key] = deepMerge(tgtVal, srcVal);
    } else {
      result[key] = srcVal;
    }
  }
  return result;
}

function loadConfig(overrides = {}) {
  let fileConfig = {};
  if (fs.existsSync(CONFIG_PATH)) {
    try {
      const raw = fs.readFileSync(CONFIG_PATH, 'utf-8');
      fileConfig = JSON.parse(raw);
    } catch (err) {
      console.warn('Warning: Could not parse config.json: ' + err.message);
    }
  } else {
    const legacyPath = path.join(__dirname, '..', '.reviewrc.json');
    if (fs.existsSync(legacyPath)) {
      try { fileConfig = JSON.parse(fs.readFileSync(legacyPath, 'utf-8')); }
      catch (err) { console.warn('Warning: Could not parse .reviewrc.json: ' + err.message); }
    }
  }
  const config = deepMerge(deepMerge(DEFAULTS, fileConfig), overrides);
  config.reposDirectory = expandHome(config.reposDirectory);
  return config;
}

function shouldIgnoreFile(filePath, ignorePatterns) {
  return ignorePatterns.some(pattern => {
    if (pattern.includes('**')) {
      const prefix = pattern.replace('/**', '');
      return filePath.startsWith(prefix + '/') || filePath === prefix;
    }
    if (pattern.startsWith('*.')) return filePath.endsWith(pattern.slice(1));
    return filePath === pattern || filePath.endsWith('/' + pattern);
  });
}

function meetsMinSeverity(severity, minSeverity) {
  return (SEVERITY_LEVELS[severity] || 0) >= (SEVERITY_LEVELS[minSeverity] || 0);
}

function detectLanguage(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const langMap = {
    '.js': 'javascript', '.jsx': 'javascript', '.ts': 'typescript', '.tsx': 'typescript',
    '.py': 'python', '.java': 'java', '.go': 'go', '.rb': 'ruby', '.rs': 'rust', '.php': 'php',
    '.css': 'css', '.scss': 'scss', '.less': 'less', '.html': 'html', '.json': 'json',
    '.yaml': 'yaml', '.yml': 'yaml', '.md': 'markdown', '.sql': 'sql',
    '.hs': 'haskell', '.lhs': 'haskell', '.cabal': 'cabal',
    '.sh': 'shell', '.bash': 'shell', '.zsh': 'shell',
  };
  return langMap[ext] || 'unknown';
}

function getAIConfig(config) {
  const provider = (config.ai && config.ai.provider) || 'copilot';
  const providerConfig = ((config.ai && config.ai.providers) || {})[provider] || {};
  return { provider, ...providerConfig };
}

function getVCSConfig(config, providerOverride = null) {
  const provider = providerOverride || (config.vcs && config.vcs.provider) || 'auto';
  const providerConfig = ((config.vcs && config.vcs.providers) || {})[provider] || {};
  return { provider, ...providerConfig };
}

module.exports = {
  loadConfig, shouldIgnoreFile, meetsMinSeverity, detectLanguage, expandHome,
  getAIConfig, getVCSConfig, deepMerge,
  SEVERITY_LEVELS, DEFAULTS
};
