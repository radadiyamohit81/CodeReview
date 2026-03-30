/**
 * Best Practices Rules
 *
 * Checks for JavaScript/TypeScript best practice violations like
 * var usage, any types, empty catches, missing awaits, etc.
 */

const rules = [
  {
    id: 'no-var',
    name: 'No var declarations',
    severity: 'warning',
    description: 'Use const or let instead of var for proper block scoping.',
    check(file, additions) {
      const findings = [];
      const pattern = /\bvar\s+\w/;

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

        if (pattern.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: 'Use `const` (if not reassigned) or `let` instead of `var`. `var` has function scope which leads to subtle bugs.',
            suggestion: 'Replace `var` with `const` (preferred) or `let`.'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'no-any-type',
    name: 'No TypeScript any type',
    severity: 'warning',
    description: 'Avoid using `any` type in TypeScript. Use specific types.',
    check(file, additions) {
      // Only applies to TypeScript files
      if (file.language !== 'typescript') return [];

      const findings = [];
      const patterns = [
        /:\s*any\b/,           // : any
        /<any>/,               // <any>
        /as\s+any\b/,         // as any
        /:\s*any\s*[,);\]]/,  // : any, or : any) etc
      ];

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

        // Skip type definitions that might need any
        if (/\/\/\s*eslint-disable/i.test(line.content)) continue;

        for (const pattern of patterns) {
          if (pattern.test(line.content)) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: 'Avoid using `any` type. It disables type checking and defeats the purpose of TypeScript.',
              suggestion: 'Use `unknown` for truly unknown types, or define a proper interface/type.'
            });
            break;
          }
        }
      }
      return findings;
    }
  },

  {
    id: 'no-empty-catch',
    name: 'No empty catch blocks',
    severity: 'warning',
    description: 'Empty catch blocks silently swallow errors.',
    check(file, additions) {
      const findings = [];

      for (let i = 0; i < additions.length; i++) {
        const line = additions[i];
        const trimmed = line.content.trim();

        // Look for catch followed by empty block
        if (/\bcatch\s*\([^)]*\)\s*\{\s*\}/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: 'Empty `catch` block silently swallows errors. At minimum, log the error.',
            suggestion: 'Add error handling: log the error, rethrow it, or add a comment explaining why it\'s intentionally empty.'
          });
          continue;
        }

        // Check for catch on one line, empty next line, and closing brace
        if (/\bcatch\s*\([^)]*\)\s*\{\s*$/.test(trimmed)) {
          const nextLine = additions[i + 1];
          if (nextLine && nextLine.content.trim() === '}') {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: 'Empty `catch` block silently swallows errors. At minimum, log the error.',
              suggestion: 'Add error handling: log the error, rethrow it, or add a comment explaining why it\'s intentionally empty.'
            });
          }
        }
      }
      return findings;
    }
  },

  {
    id: 'no-async-without-await',
    name: 'Async without await',
    severity: 'info',
    description: 'Async functions that never use await may not need to be async.',
    check(file, additions) {
      const findings = [];
      let inAsyncFn = false;
      let asyncStart = null;
      let asyncName = null;
      let hasAwait = false;
      let braceDepth = 0;

      for (const line of additions) {
        const asyncMatch = line.content.match(/\basync\s+(?:function\s+(\w+)|(\w+)\s*=|(\w+)\s*\()/);
        if (asyncMatch && braceDepth === 0) {
          inAsyncFn = true;
          asyncStart = line.lineNumber;
          asyncName = asyncMatch[1] || asyncMatch[2] || asyncMatch[3] || 'function';
          hasAwait = false;
          braceDepth = 0;
        }

        if (inAsyncFn) {
          if (/\bawait\b/.test(line.content)) {
            hasAwait = true;
          }

          const opens = (line.content.match(/{/g) || []).length;
          const closes = (line.content.match(/}/g) || []).length;
          braceDepth += opens - closes;

          if (braceDepth <= 0 && asyncStart) {
            if (!hasAwait && (line.lineNumber - asyncStart) > 2) {
              findings.push({
                line: asyncStart,
                content: `async ${asyncName}`,
                message: `\`async\` function \`${asyncName}\` doesn't use \`await\`. Consider removing the \`async\` keyword.`,
                suggestion: 'Remove `async` if the function doesn\'t need it, or add proper await calls.'
              });
            }
            inAsyncFn = false;
            asyncStart = null;
            braceDepth = 0;
          }
        }
      }
      return findings;
    }
  },

  {
    id: 'prefer-template-literal',
    name: 'Prefer template literals',
    severity: 'info',
    description: 'Use template literals instead of string concatenation with variables.',
    check(file, additions) {
      const findings = [];
      // Match string concat with variables: "text" + variable or variable + "text"
      const pattern = /['"][^'"]*['"]\s*\+\s*\w+|\w+\s*\+\s*['"][^'"]*['"]/;
      // Exclude simple cases like array joins
      const exclude = /\.join\(|\.concat\(|path\.|require\(/;

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

        if (pattern.test(line.content) && !exclude.test(line.content)) {
          // Count concatenation operators to only flag multi-concat
          const concatCount = (line.content.match(/\+/g) || []).length;
          if (concatCount >= 2) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: 'Use template literals instead of string concatenation for readability.',
              suggestion: 'Replace `"Hello " + name + "!"` with `` `Hello ${name}!` ``'
            });
          }
        }
      }
      return findings.slice(0, 5); // Limit
    }
  },

  {
    id: 'no-console-error-only',
    name: 'Catch with only console.error',
    severity: 'warning',
    description: 'Catch blocks that only log errors may need proper error handling.',
    check(file, additions) {
      const findings = [];

      for (let i = 0; i < additions.length; i++) {
        const line = additions[i];

        if (/\bcatch\s*\(/.test(line.content)) {
          // Look ahead for catch blocks that only do console.error
          const nextLines = additions.slice(i + 1, i + 4);
          const catchBody = nextLines.map(l => l.content.trim()).filter(l => l && l !== '{' && l !== '}');

          if (catchBody.length === 1 && /console\.(error|log)\s*\(/.test(catchBody[0])) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: 'Catch block only logs the error. Consider proper error handling (rethrow, return error response, etc.).',
              suggestion: 'Add proper error recovery, transform the error, or rethrow with context.'
            });
          }
        }
      }
      return findings;
    }
  },

  {
    id: 'no-nested-ternary',
    name: 'No nested ternary',
    severity: 'warning',
    description: 'Nested ternary operators are hard to read.',
    check(file, additions) {
      const findings = [];

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

        // Count ? operators (rough heuristic for nested ternaries)
        const ternaryCount = (line.content.match(/\?/g) || []).length;
        const colonCount = (line.content.match(/:/g) || []).length;

        // If we see 2+ ternary operators on same line, it's likely nested
        if (ternaryCount >= 2 && colonCount >= 2) {
          // Exclude type annotations and object destructuring
          if (/\{.*:.*:.*\}/.test(line.content)) continue; // object
          if (/\<.*\?.*\>/.test(line.content)) continue; // generics

          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: 'Nested ternary operators reduce readability. Use `if/else` or extract to a function.',
            suggestion: 'Replace nested ternaries with if/else blocks or a helper function.'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'no-direct-env-access',
    name: 'Direct process.env access',
    severity: 'info',
    description: 'Centralize environment variable access for better maintainability.',
    check(file, additions) {
      const findings = [];

      // Skip config files where direct env access is expected
      if (/config/i.test(file.path) || /env/i.test(file.path)) return [];

      let envAccessCount = 0;
      let firstLine = null;

      for (const line of additions) {
        if (/process\.env\.\w+/.test(line.content)) {
          envAccessCount++;
          if (!firstLine) firstLine = line;
        }
      }

      // Only flag if there are multiple direct accesses in non-config files
      if (envAccessCount >= 3 && firstLine) {
        findings.push({
          line: firstLine.lineNumber,
          content: firstLine.content,
          message: `${envAccessCount} direct \`process.env\` accesses in this file. Consider centralizing env vars in a config module.`,
          suggestion: 'Create a config module that reads env vars in one place and exports typed values.'
        });
      }
      return findings;
    }
  }
];

module.exports = rules;
