'use strict';

/**
 * AI Provider Factory
 *
 * Loads the correct AI provider module based on config.json -> ai.provider.
 * All providers expose the same interface:
 *
 *   async reviewCode({ repoName, branchName, diffContent, providerConfig }) => Comment[]
 *
 * Available providers: copilot | juspay | minimax | openai
 */

const PROVIDERS = {
  copilot: './copilot',
  juspay: './juspay',
  minimax: './minimax',
  openai: './openai'
};

/**
 * @param {object} config - Full app config (from loadConfig())
 * @returns {{ provider: object, config: object, name: string }}
 */
function getAIProvider(config) {
  const aiConfig = config.ai || {};
  const providerName = (aiConfig.provider || 'copilot').toLowerCase();
  const providerModulePath = PROVIDERS[providerName];

  if (!providerModulePath) {
    throw new Error(
      `Unknown AI provider: "${providerName}".\n` +
      `Available options: ${Object.keys(PROVIDERS).join(', ')}\n` +
      'Update "ai.provider" in config.json'
    );
  }

  const providerConfig = (aiConfig.providers || {})[providerName] || {};

  return {
    provider: require(providerModulePath),
    config: providerConfig,
    name: providerName
  };
}

module.exports = { getAIProvider, PROVIDERS };
