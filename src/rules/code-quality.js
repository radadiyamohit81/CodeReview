/**
 * Code Quality Rules
 *
 * Checks for general code quality issues like console.log,
 * TODO comments, magic numbers, long functions, deep nesting, etc.
 */

const rules = [
  {
    id: 'no-console-log',
    name: 'No console.log',
    severity: 'warning',
    description: 'console.log/debug/warn statements should not be committed. Use a proper logger.',
    check(file, additions) {
      const findings = [];
      const pattern = /\bconsole\.(log|debug|info|warn|trace|dir|table|time|timeEnd|group|groupEnd)\s*\(/;

      for (const line of additions) {
        // Skip if it's in a comment
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

        if (pattern.test(line.content)) {
          const match = line.content.match(/console\.(\w+)/);
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: `Remove \`console.${match[1]}()\` before merging. Use a proper logging library instead.`,
            suggestion: 'Replace with a structured logger (e.g., winston, pino, or your team\'s logger).'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'no-todo-without-ticket',
    name: 'TODO without ticket',
    severity: 'info',
    description: 'TODO/FIXME/HACK comments should reference a ticket number.',
    check(file, additions) {
      const findings = [];
      const pattern = /\b(TODO|FIXME|HACK|XXX|TEMP)\b/i;
      const hasTicket = /[A-Z]+-\d+|#\d+|JIRA-\d+/i; // Matches PROJ-123, #123, etc.

      for (const line of additions) {
        if (pattern.test(line.content) && !hasTicket.test(line.content)) {
          const match = line.content.match(pattern);
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: `\`${match[1]}\` comment without a ticket reference. Add a ticket number so it doesn't get lost.`,
            suggestion: `Example: ${match[1]}(PROJ-123): description here`
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'no-magic-numbers',
    name: 'No magic numbers',
    severity: 'info',
    description: 'Avoid hardcoded numeric literals. Use named constants.',
    check(file, additions) {
      const findings = [];
      // Match standalone numbers (not 0, 1, -1, 2, common values)
      const pattern = /(?<![.\w])(\d{2,}|[3-9])(?![.\w\d])/;
      const allowedContexts = [
        /^\s*(\/\/|\/\*|\*)/, // comments
        /import\s/, /require\(/, // imports
        /version/i, /port/i,   // version/port numbers
        /\.length/, /\.size/,  // array/collection sizes
        /index/i, /idx/i,      // index variables
        /(?:padding|margin|width|height|top|left|right|bottom|border|radius|size|gap)/i, // CSS-like
        /(?:timeout|delay|interval|duration|retry|retries|attempts|maxAge|max-age)/i, // timing
        /statusCode|status\s*===?\s*\d/i, // HTTP status codes
        /0x[0-9a-fA-F]+/, // hex
        /\.\d+/, // decimal
        /\[\d+\]/, // array index
      ];

      for (const line of additions) {
        // Skip if line matches any allowed context
        if (allowedContexts.some(ctx => ctx.test(line.content))) continue;

        if (pattern.test(line.content)) {
          // Only flag if it looks like a logic-critical number
          const trimmed = line.content.trim();
          if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('#')) continue;

          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: 'Avoid magic numbers. Extract to a named constant for readability.',
            suggestion: 'const MAX_RETRIES = 3; // instead of hardcoded 3'
          });
        }
      }
      // Limit to avoid noise — magic number rules tend to be noisy
      return findings.slice(0, 5);
    }
  },

  {
    id: 'long-function',
    name: 'Long function',
    severity: 'warning',
    description: 'Functions longer than 50 lines are hard to understand and test.',
    check(file, additions) {
      const findings = [];
      const functionStarts = [];
      let braceDepth = 0;
      let currentFunctionStart = null;
      let currentFunctionName = null;

      const funcPattern = /(?:function\s+(\w+)|(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s+)?(?:function|\(|=>)|((\w+)\s*\([^)]*\)\s*{))/;

      for (const line of additions) {
        const match = line.content.match(funcPattern);
        if (match && braceDepth === 0) {
          currentFunctionStart = line.lineNumber;
          currentFunctionName = match[1] || match[2] || match[4] || 'anonymous';
        }

        // Count braces
        const openBraces = (line.content.match(/{/g) || []).length;
        const closeBraces = (line.content.match(/}/g) || []).length;
        braceDepth += openBraces - closeBraces;

        if (braceDepth === 0 && currentFunctionStart) {
          const length = line.lineNumber - currentFunctionStart;
          if (length > 50) {
            findings.push({
              line: currentFunctionStart,
              content: `function ${currentFunctionName} (${length} lines)`,
              message: `Function \`${currentFunctionName}\` is ${length} lines long. Consider breaking it into smaller functions.`,
              suggestion: 'Extract logical blocks into well-named helper functions.'
            });
          }
          currentFunctionStart = null;
          currentFunctionName = null;
        }
      }
      return findings;
    }
  },

  {
    id: 'deep-nesting',
    name: 'Deep nesting',
    severity: 'warning',
    description: 'Code nested more than 4 levels deep is hard to follow.',
    check(file, additions) {
      const findings = [];
      const MAX_DEPTH = 4;

      for (const line of additions) {
        const trimmed = line.content.trimStart();
        const indent = line.content.length - trimmed.length;

        // Estimate nesting depth (2 or 4 spaces per level, or tabs)
        let depth;
        if (line.content.startsWith('\t')) {
          depth = line.content.match(/^\t*/)[0].length;
        } else {
          // Try 4-space indent, fallback to 2-space
          depth = Math.floor(indent / 2);
          if (indent % 4 === 0) depth = indent / 4;
        }

        // Only flag structural lines (if, for, while, etc.), not just indented code
        const isStructural = /\b(if|else|for|while|switch|try|catch|finally)\b/.test(trimmed);

        if (depth > MAX_DEPTH && isStructural && !trimmed.startsWith('//')) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: `Code is nested ${depth} levels deep. Consider using early returns or extracting into functions.`,
            suggestion: 'Use guard clauses (early returns) to reduce nesting depth.'
          });
        }
      }
      // Limit findings
      return findings.slice(0, 3);
    }
  },

  {
    id: 'commented-out-code',
    name: 'Commented out code',
    severity: 'info',
    description: 'Remove commented-out code. Use version control instead.',
    check(file, additions) {
      const findings = [];
      let commentBlockStart = null;
      let commentBlockLength = 0;

      // Patterns that look like commented-out code (not regular comments)
      const codePatterns = [
        /^\s*\/\/\s*(const|let|var|function|class|import|export|return|if|for|while)\b/,
        /^\s*\/\/\s*\w+\s*[=(]/,       // // foo = bar  or  // foo(
        /^\s*\/\/\s*\w+\.\w+\s*\(/,    // // obj.method(
        /^\s*\/\*\s*(const|let|var|function|class)\b/,
      ];

      for (const line of additions) {
        const isCommentedCode = codePatterns.some(p => p.test(line.content));

        if (isCommentedCode) {
          if (!commentBlockStart) {
            commentBlockStart = line.lineNumber;
          }
          commentBlockLength++;
        } else {
          if (commentBlockLength >= 3) {
            findings.push({
              line: commentBlockStart,
              content: `${commentBlockLength} lines of commented-out code`,
              message: `${commentBlockLength} lines of commented-out code. Remove it — you can always find it in git history.`,
              suggestion: 'Delete commented code. Use `git log` to recover old code if needed.'
            });
          }
          commentBlockStart = null;
          commentBlockLength = 0;
        }
      }

      // Check trailing block
      if (commentBlockLength >= 3) {
        findings.push({
          line: commentBlockStart,
          content: `${commentBlockLength} lines of commented-out code`,
          message: `${commentBlockLength} lines of commented-out code found. Remove it.`,
          suggestion: 'Delete commented code. Use `git log` to recover old code if needed.'
        });
      }

      return findings;
    }
  },

  {
    id: 'large-file-change',
    name: 'Large file change',
    severity: 'warning',
    description: 'Files with more than 300 new lines suggest the change should be split.',
    check(file, additions) {
      if (additions.length > 300) {
        return [{
          line: 1,
          content: `${additions.length} lines added`,
          message: `This file has ${additions.length} new lines. Consider splitting this into smaller, focused changes.`,
          suggestion: 'Break large changes into smaller PRs for easier review.'
        }];
      }
      return [];
    }
  }
];

module.exports = rules;
