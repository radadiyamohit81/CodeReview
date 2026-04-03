'use strict';

/**
 * GitHub Copilot AI Provider
 *
 * Uses the locally installed `copilot` CLI (GitHub Copilot CLI) in
 * non-interactive mode. Auth is handled by the CLI itself via `gh auth`.
 *
 * Flow:
 *   1. cd to repoPath (so Copilot CLI trusts the directory)
 *   2. Run: copilot -p "<rules + diff>" --model <model> --yolo --silent
 *   3. Parse the JSON response from stdout
 *
 * Config (config.json -> ai.providers.copilot):
 *   model   — model ID (e.g. "claude-sonnet-4-6", "gpt-4.1")
 *   timeout — ms before giving up (default 300000)
 *
 * No GITHUB_TOKEN required — the CLI uses your existing `gh auth` session.
 */

const { spawn } = require('child_process');
const { buildReviewPrompt, parseAIResponse } = require('./prompt');

// Strip ANSI escape codes from CLI output
function stripAnsi(str) {
  return str.replace(/\x1B\[[0-9;]*[mGKHFABCDJsuhl]/g, '').replace(/\r/g, '');
}

function reviewCode({ repoName, branchName, diffContent, providerConfig, repoPath }) {
  const model = providerConfig.model || 'claude-sonnet-4-6';
  const timeout = Number(providerConfig.timeout) || 300000;
  const cwd = repoPath || process.cwd();

  const { systemPrompt, userPrompt } = buildReviewPrompt(repoName, branchName, diffContent);
  const fullPrompt = `${systemPrompt}\n\n${userPrompt}`;

  return new Promise((resolve, reject) => {
    const proc = spawn(
      'copilot',
      ['-p', fullPrompt, '--model', model, '--yolo', '--silent'],
      { cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] }
    );

    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (d) => { stdout += d.toString(); });
    proc.stderr.on('data', (d) => { stderr += d.toString(); });

    const timer = setTimeout(() => {
      proc.kill('SIGTERM');
      reject(new Error(`GitHub Copilot CLI timed out after ${Math.round(timeout / 1000)}s`));
    }, timeout);

    proc.on('close', () => {
      clearTimeout(timer);
      const raw = stripAnsi(stdout || stderr).trim();
      try {
        resolve(parseAIResponse(raw));
      } catch {
        reject(new Error(`Copilot CLI output could not be parsed:\n${raw.substring(0, 600)}`));
      }
    });

    proc.on('error', (err) => {
      clearTimeout(timer);
      if (err.code === 'ENOENT') {
        reject(new Error(
          'GitHub Copilot CLI not found. Install it:\n' +
          '  https://docs.github.com/en/copilot/how-tos/set-up/install-copilot-cli\n' +
          'Then authenticate: gh auth login'
        ));
      } else {
        reject(err);
      }
    });
  });
}

module.exports = { reviewCode };
