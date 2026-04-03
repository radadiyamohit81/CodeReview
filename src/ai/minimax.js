'use strict';

/**
 * MiniMax AI Provider
 *
 * Uses MiniMax's free commercial model via their REST API.
 * MiniMax-Text-01 is available on the free tier.
 *
 * Config (config.json -> ai.providers.minimax):
 *   apiUrl:      https://api.minimax.chat/v1
 *   tokenEnvVar: MINIMAX_API_KEY
 *   model:       MiniMax-Text-01
 *   timeout:     300000
 *
 * Get your free API key at: https://platform.minimax.io
 */

const { buildReviewPrompt, parseAIResponse } = require('./prompt');

async function reviewCode({ repoName, branchName, diffContent, providerConfig }) {
  const apiUrl = (providerConfig.apiUrl || 'https://api.minimax.chat/v1').replace(/\/$/, '');
  const tokenEnvVar = providerConfig.tokenEnvVar || 'MINIMAX_API_KEY';
  const model = providerConfig.model || 'MiniMax-Text-01';
  const timeout = Number(providerConfig.timeout) || 300000;

  const token = process.env[tokenEnvVar] || providerConfig.apiKey;
  if (!token) {
    throw new Error(
      `${tokenEnvVar} environment variable is required for MiniMax.\n` +
      'Get your free API key at: https://platform.minimax.io\n' +
      'Then: export MINIMAX_API_KEY=<your-key>'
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
      throw new Error(`MiniMax API error ${response.status}: ${errText}`);
    }

    const data = await response.json();
    // MiniMax uses standard OpenAI format; fallback to .reply for older versions
    const content = data.choices?.[0]?.message?.content || data.reply || '';
    return parseAIResponse(content);
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      throw new Error(`MiniMax AI timed out after ${Math.round(timeout / 1000)}s`);
    }
    throw err;
  }
}

module.exports = { reviewCode };
