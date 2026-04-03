'use strict';

/**
 * OpenAI AI Provider
 *
 * Standard OpenAI API (GPT-4o, GPT-4-turbo, etc.)
 *
 * Config (config.json -> ai.providers.openai):
 *   apiUrl:      https://api.openai.com/v1
 *   tokenEnvVar: OPENAI_API_KEY
 *   model:       gpt-4o
 *   timeout:     300000
 */

const { buildReviewPrompt, parseAIResponse } = require('./prompt');

async function reviewCode({ repoName, branchName, diffContent, providerConfig }) {
  const apiUrl = (providerConfig.apiUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
  const tokenEnvVar = providerConfig.tokenEnvVar || 'OPENAI_API_KEY';
  const model = providerConfig.model || 'gpt-4o';
  const timeout = Number(providerConfig.timeout) || 300000;

  const token = process.env[tokenEnvVar] || providerConfig.apiKey;
  if (!token) {
    throw new Error(`${tokenEnvVar} environment variable is required for OpenAI.`);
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
        max_tokens: 4096,
        response_format: { type: 'json_object' }
      }),
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`OpenAI API error ${response.status}: ${errText}`);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || '';
    return parseAIResponse(content);
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      throw new Error(`OpenAI timed out after ${Math.round(timeout / 1000)}s`);
    }
    throw err;
  }
}

module.exports = { reviewCode };
