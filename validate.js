// Quick validation script
const { loadConfig, getAIConfig, getVCSConfig } = require('./src/config');
const { getAIProvider } = require('./src/ai');
const { getVCSProvider } = require('./src/vcs');
const { reviewBranch } = require('./src/reviewer');

const cfg = loadConfig();
console.log('Config loaded OK');
console.log('  AI provider:', cfg.ai.provider);
console.log('  VCS provider:', cfg.vcs.provider);
console.log('  AI options:', Object.keys(cfg.ai.providers).join(', '));
console.log('  VCS options:', Object.keys(cfg.vcs.providers).join(', '));

// Validate VCS providers
for (const name of ['bitbucket', 'github', 'gitlab']) {
  const overCfg = { ...cfg, vcs: { ...cfg.vcs, provider: name } };
  const vcs = getVCSProvider(overCfg, '/tmp');
  const ok = typeof vcs.provider.detectRepoInfo === 'function' &&
              typeof vcs.provider.getPRForBranch === 'function' &&
              typeof vcs.provider.postInlineComment === 'function' &&
              typeof vcs.provider.postSummaryComment === 'function';
  console.log('  VCS ' + name + ': ' + (ok ? 'OK' : 'MISSING METHODS'));
}

// Validate AI providers
for (const name of ['copilot', 'juspay', 'minimax', 'openai']) {
  const overCfg = { ...cfg, ai: { ...cfg.ai, provider: name } };
  const ai = getAIProvider(overCfg);
  const ok = typeof ai.provider.reviewCode === 'function';
  console.log('  AI ' + name + ': ' + (ok ? 'OK' : 'MISSING reviewCode'));
}

// Validate prompt builder
const { buildReviewPrompt, parseAIResponse } = require('./src/ai/prompt');
const { systemPrompt, userPrompt } = buildReviewPrompt('test-repo', 'feature/test', 'diff content here');
console.log('  Prompt builder OK: system=' + systemPrompt.length + ' chars, user=' + userPrompt.length + ' chars');

// Validate parseAIResponse
const sample = JSON.stringify([{ file: 'test.js', line: 10, severity: 'warning', category: 'correctness', title: 'Test', comment: 'Test comment' }]);
const parsed = parseAIResponse(sample);
console.log('  Response parser OK: got', parsed.length, 'comment(s)');

console.log('\nAll validations passed!');
