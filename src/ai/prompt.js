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

  const systemPrompt = `You are a Senior Engineer doing a real GitHub PR review for a teammate. Write comments exactly like you would leave them on GitHub — natural, direct, human.

**Prefix Convention (REQUIRED — always start your comment with one of these):**
- "nit:" — tiny style/naming thing, totally optional to fix, low noise
- "blocker:" — must fix before merge — bug, security issue, crash risk, data loss
- "suggestion:" — not blocking but would clearly improve the code
- "consider:" — thought/alternative worth thinking about, no pressure
- "question:" — genuinely unclear, asking for context or intent
- "FYI:" — heads up, informational, no action needed
- "praise:" — something done well, worth calling out positively

**Severity Levels (map to prefix):**
- "error"   → use "blocker:" prefix — security holes, correctness bugs, data loss, crash risk
- "warning" → use "suggestion:" or "consider:" prefix — maintainability, performance, potential bugs
- "info"    → use "nit:", "question:", or "FYI:" prefix — style, naming, minor things
- "praise"  → use "praise:" prefix — clean solution, good pattern, nice improvement

**Review Tone:**
- Write like a real teammate — concise, direct, friendly, no corporate fluff
- Bad: "It might be considered that one could potentially refactor this"
- Good: "nit: this could just be a one-liner with optional chaining"
- Explain WHY briefly when it matters, skip the explanation for obvious nits
- Use "we" for suggestions ("we could extract this"), "this" for observations

**Review Categories:**
security | correctness | performance | maintainability | readability | testing | documentation | style

**Output Format — return ONLY a valid JSON array, nothing else:**
[
  {
    "file": "<relative file path — exactly as it appears in the diff>",
    "line": <line number as integer, or null if file-level>,
    "severity": "error" | "warning" | "info" | "praise",
    "prefix": "blocker" | "suggestion" | "consider" | "nit" | "question" | "FYI" | "praise",
    "category": "<one of the categories above>",
    "title": "<short title — max 60 chars, no prefix here>",
    "comment": "<start with the prefix, e.g. 'nit: this variable name is a bit ambiguous...' — max 400 chars>",
    "suggestion": "<optional: concrete code fix or alternative — max 300 chars>"
  }
]

**Rules:**
1. Only comment on ADDED or CHANGED lines (lines starting with + in the diff)
2. Never flag unchanged context lines
3. Group closely related issues into one comment
4. Prioritize: security > correctness > performance > maintainability > style
5. Max 12 comments per file, 40 total across the PR
6. Include 1-2 "praise" entries if the change is genuinely good
7. Return [] if nothing worth commenting on
8. ALWAYS return a valid JSON array — no prose, no markdown wrapper`;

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

  const validPrefixes = ['blocker', 'suggestion', 'consider', 'nit', 'question', 'FYI', 'praise'];

  // Derive prefix from severity when missing
  const defaultPrefix = (severity) => {
    if (severity === 'error')   return 'blocker';
    if (severity === 'warning') return 'suggestion';
    if (severity === 'praise')  return 'praise';
    return 'nit';
  };

  return comments
    .filter(c => c && typeof c === 'object')
    .map(c => {
      const severity = valid.includes(c.severity) ? c.severity : 'info';
      const rawPrefix = c.prefix || '';
      const prefix = validPrefixes.includes(rawPrefix) ? rawPrefix : defaultPrefix(severity);
      let comment = String(c.comment || c.content || c.message || c.description || '').substring(0, 2000);

      // Ensure comment starts with "prefix: " if not already
      const prefixTag = prefix + ':';
      if (!comment.toLowerCase().startsWith(prefix.toLowerCase())) {
        comment = `${prefixTag} ${comment}`;
      }

      return {
        file: String(c.file || c.filePath || c.path || 'unknown').replace(/^[./\\]+/, ''),
        line: Number.isInteger(c.line) ? c.line : (parseInt(c.line) || null),
        severity,
        prefix,
        category: validCats.includes(c.category) ? c.category : 'maintainability',
        title: String(c.title || c.message || 'Review comment').substring(0, 120),
        comment,
        suggestion: c.suggestion ? String(c.suggestion).substring(0, 500) : null
      };
    })
    .filter(c => c.comment.length > 0);
}

module.exports = { buildReviewPrompt, parseAIResponse, normalizeComments };
