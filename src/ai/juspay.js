'use strict';

/**
 * Juspay Grid AI Provider
 *
 * Uses Juspay's internal LiteLLM proxy which exposes an OpenAI-compatible API.
 *
 * Config (config.json -> ai.providers.juspay):
 *   apiUrl:      https://grid.ai.juspay.net
 *   tokenEnvVar: JUSPAY_API_KEY
 *   model:       glm-latest
 *   timeout:     300000
 */

const { buildReviewPrompt, parseAIResponse } = require('./prompt');

async function reviewCode({ repoName, branchName, diffContent, providerConfig }) {
  const apiUrl = (providerConfig.apiUrl || 'https://grid.ai.juspay.net').replace(/\/$/, '');
  const tokenEnvVar = providerConfig.tokenEnvVar || 'JUSPAY_API_KEY';
  const model = providerConfig.model || 'glm-latest';
  const timeout = Number(providerConfig.timeout) || 300000;

  const token = process.env[tokenEnvVar] || providerConfig.apiKey;
  if (!token) {
    throw new Error(
      `${tokenEnvVar} environment variable is required for Juspay Grid AI.\n` +
      'Set it with: export JUSPAY_API_KEY=<your-key>'
    );
  }

  const { systemPrompt, userPrompt } = buildReviewPrompt(repoName, branchName, diffContent);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(`${apiUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.1,
        max_tokens: 4096
      }),
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Juspay Grid API error ${response.status}: ${errText}`);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || '';
    return parseAIResponse(content);
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      throw new Error(`Juspay Grid AI timed out after ${Math.round(timeout / 1000)}s`);
    }
    throw err;
  }
}

module.exports = { reviewCode };
