'use strict';

/**
 * Shared prompt builder and response parser for all AI providers.
 *
 * Review philosophy:
 *   - Constructive, polite, team-friendly (Google Engineering Practices)
 *   - Actionable with concrete suggestions
 *   - Focuses on correctness, security, and maintainability over style
 */

const MAX_DIFF_CHARS = 80000;

function buildReviewPrompt(repoName, branchName, diffContent) {
  const truncated = diffContent.length > MAX_DIFF_CHARS;
  const diff = truncated
    ? diffContent.substring(0, MAX_DIFF_CHARS) + '\n\n[... diff truncated to fit context window ...]'
    : diffContent;

  const systemPrompt = `You are a thoughtful Senior Engineer performing a pull request review. Your goal is to help the team ship high-quality, maintainable code.

**Review Tone & Style:**
- Be constructive and collaborative — you are a teammate, not a gatekeeper
- Use "we could consider", "it might help to", "one option would be" rather than "you must"
- Acknowledge good changes when you see them
- Be specific — explain WHY something matters, not just WHAT to change
- Keep comments concise and actionable

**Severity Levels:**
- "error"   — Blocking. Must fix before merge: security vulnerabilities, correctness bugs, data loss, crash risk
- "warning" — Should fix: performance issues, unclear logic, potential bugs, maintainability concerns
- "info"    — Non-blocking suggestion: style, naming, minor improvements, questions
- "praise"  — Positive: highlight good patterns, clean solutions, or improvements

**Review Categories:**
security | correctness | performance | maintainability | readability | testing | documentation | style

**Output Format — return only a valid JSON array:**
[
  {
    "file": "<relative file path — exactly as it appears in the diff>",
    "line": <line number as integer, or null if file-level>,
    "severity": "error" | "warning" | "info" | "praise",
    "category": "<one of the categories above>",
    "title": "<short, descriptive title — max 80 chars>",
    "comment": "<constructive explanation — explain WHY this matters. Max 500 chars.>",
    "suggestion": "<optional: concrete alternative or code snippet. Max 300 chars.>"
  }
]

**Important Rules:**
1. Only comment on ADDED or CHANGED lines (lines starting with + in the diff)
2. Do NOT flag unchanged context lines
3. Group closely related issues into one comment
4. Prioritize: security > correctness > performance > maintainability > style
5. Maximum 12 comments per file, 40 total across the PR
6. If the change looks good overall, include 1-2 "praise" entries
7. Return [] if there is nothing to comment on
8. ALWAYS return valid JSON array — no prose, no markdown around it`;

  const userPrompt = `Please review the following pull request for branch **${branchName}** in repository **${repoName}**.
${truncated ? '\n> ⚠️ Note: The diff was truncated due to size. Please review the visible portion only.\n' : ''}
\`\`\`diff
${diff}
\`\`\`

Return your code review as a JSON array following the format in the system prompt. Be constructive, specific, and helpful to the author.`;

  return { systemPrompt, userPrompt };
}

/**
 * Parse an AI text response into a normalized array of review comments.
 * Handles JSON wrapped in code blocks, partial JSON, or prose with embedded JSON.
 */
function parseAIResponse(content) {
  if (!content || !content.trim()) return [];

  // Try direct parse first
  const trimmed = content.trim();
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) return normalizeComments(parsed);
    for (const key of ['comments', 'review', 'findings', 'issues', 'results', 'data']) {
      if (parsed[key] && Array.isArray(parsed[key])) return normalizeComments(parsed[key]);
    }
  } catch (_) { /* not pure JSON */ }

  // Strip markdown code fences and retry
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) {
    try {
      const parsed = JSON.parse(fenceMatch[1].trim());
      if (Array.isArray(parsed)) return normalizeComments(parsed);
    } catch (_) { /* continue */ }
  }

  // Find first JSON array in the text
  const arrayMatch = trimmed.match(/\[\s*\{[\s\S]*?\}\s*\]/);
  if (arrayMatch) {
    try {
      const parsed = JSON.parse(arrayMatch[0]);
      if (Array.isArray(parsed)) return normalizeComments(parsed);
    } catch (_) { /* continue */ }
  }

  // Last resort: find anything that looks like an array
  const lastResortMatch = trimmed.match(/(\[[\s\S]*\])/);
  if (lastResortMatch) {
    try {
      const parsed = JSON.parse(lastResortMatch[1]);
      if (Array.isArray(parsed)) return normalizeComments(parsed);
    } catch (_) { /* give up */ }
  }

  console.warn('[AI] Response did not contain parseable JSON. First 400 chars:', content.substring(0, 400));
  return [];
}

/**
 * Normalize and sanitize AI comments to internal format.
 */
function normalizeComments(comments) {
  const valid = ['error', 'warning', 'info', 'praise'];
  const validCats = ['security', 'correctness', 'performance', 'maintainability', 'readability', 'testing', 'documentation', 'style'];

  return comments
    .filter(c => c && typeof c === 'object')
    .map(c => ({
      file: String(c.file || c.filePath || c.path || 'unknown').replace(/^[./\\]+/, ''),
      line: Number.isInteger(c.line) ? c.line : (parseInt(c.line) || null),
      severity: valid.includes(c.severity) ? c.severity : 'info',
      category: validCats.includes(c.category) ? c.category : 'maintainability',
      title: String(c.title || c.message || 'Review comment').substring(0, 120),
      comment: String(c.comment || c.content || c.message || c.description || '').substring(0, 2000),
      suggestion: c.suggestion ? String(c.suggestion).substring(0, 500) : null
    }))
    .filter(c => c.comment.length > 0);
}

module.exports = { buildReviewPrompt, parseAIResponse, normalizeComments };
