/**
 * Security Rules
 *
 * Checks for security vulnerabilities like eval(), hardcoded secrets,
 * SQL injection patterns, innerHTML, and insecure URLs.
 */

const rules = [
  {
    id: 'no-eval',
    name: 'No eval()',
    severity: 'error',
    description: 'eval() and similar functions execute arbitrary code and are a security risk.',
    check(file, additions) {
      const findings = [];
      const patterns = [
        { regex: /\beval\s*\(/, label: 'eval()' },
        { regex: /\bnew\s+Function\s*\(/, label: 'new Function()' },
        { regex: /\bsetTimeout\s*\(\s*['"`]/, label: 'setTimeout(string)' },
        { regex: /\bsetInterval\s*\(\s*['"`]/, label: 'setInterval(string)' },
      ];

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

        for (const { regex, label } of patterns) {
          if (regex.test(line.content)) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: `🔴 **Security**: \`${label}\` executes arbitrary code. This is a serious security vulnerability.`,
              suggestion: `Use \`JSON.parse()\` for data parsing, or a safe evaluator. Never pass user input to ${label}.`
            });
          }
        }
      }
      return findings;
    }
  },

  {
    id: 'no-hardcoded-secrets',
    name: 'No hardcoded secrets',
    severity: 'error',
    description: 'Secrets, passwords, and API keys must not be hardcoded.',
    check(file, additions) {
      const findings = [];

      // Skip test files and fixtures
      if (/\.(test|spec|mock|fixture)\./i.test(file.path) || /(__tests__|__mocks__|fixtures)\//i.test(file.path)) {
        return [];
      }

      const patterns = [
        { regex: /(?:password|passwd|pwd)\s*[:=]\s*['"][^'"]{4,}['"]/i, label: 'password' },
        { regex: /(?:api[_-]?key|apikey)\s*[:=]\s*['"][^'"]{8,}['"]/i, label: 'API key' },
        { regex: /(?:secret|token|auth)\s*[:=]\s*['"][^'"]{8,}['"]/i, label: 'secret/token' },
        { regex: /(?:access[_-]?key|private[_-]?key)\s*[:=]\s*['"][^'"]{8,}['"]/i, label: 'access key' },
        { regex: /['"](?:sk|pk|rk)[-_][a-zA-Z0-9]{16,}['"]/, label: 'secret key pattern' },
        { regex: /['"](?:ghp|gho|ghu|ghs|ghr)_[a-zA-Z0-9]{20,}['"]/, label: 'GitHub token' },
        { regex: /['"](?:xox[bpras])-[a-zA-Z0-9-]+['"]/, label: 'Slack token' },
        { regex: /AKIA[0-9A-Z]{16}/, label: 'AWS Access Key' },
      ];

      // Don't flag common patterns in env examples
      const isEnvExample = /\.(example|sample|template)/i.test(file.path);

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('#')) continue;

        for (const { regex, label } of patterns) {
          if (regex.test(line.content)) {
            // Don't flag placeholder values
            if (/['"](?:your|xxx|placeholder|changeme|TODO|REPLACE)/i.test(line.content)) continue;
            if (isEnvExample) continue;

            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: `🔴 **Security**: Possible hardcoded ${label} detected. Never commit secrets to source code.`,
              suggestion: 'Use environment variables or a secrets manager (e.g., Vault, AWS SSM, .env files).'
            });
          }
        }
      }
      return findings;
    }
  },

  {
    id: 'no-sql-injection',
    name: 'No SQL injection risk',
    severity: 'error',
    description: 'String concatenation in SQL queries is vulnerable to injection attacks.',
    check(file, additions) {
      const findings = [];
      const patterns = [
        // String concatenation in queries
        /(?:query|sql|SELECT|INSERT|UPDATE|DELETE|WHERE)\s*.*\+\s*(?:req\.|params\.|body\.|query\.|\$\{)/i,
        // Template literal with user input in SQL
        /`\s*(?:SELECT|INSERT|UPDATE|DELETE|WHERE).*\$\{(?:req\.|params\.|body\.|query\.)/i,
        // Obvious SQL string building
        /['"].*(?:SELECT|INSERT|UPDATE|DELETE)\b.*['"].*\+/i,
      ];

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

        for (const regex of patterns) {
          if (regex.test(line.content)) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: '🔴 **Security**: Possible SQL injection vulnerability. Never concatenate user input into SQL queries.',
              suggestion: 'Use parameterized queries / prepared statements instead of string concatenation.'
            });
            break; // One finding per line
          }
        }
      }
      return findings;
    }
  },

  {
    id: 'no-innerHTML',
    name: 'No innerHTML',
    severity: 'warning',
    description: 'innerHTML can lead to XSS attacks when used with untrusted content.',
    check(file, additions) {
      const findings = [];
      const pattern = /\.(innerHTML|outerHTML)\s*[=+]/;

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

        if (pattern.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🟡 **Security**: `innerHTML` can lead to XSS vulnerabilities if used with untrusted data.',
            suggestion: 'Use `textContent` for plain text, or a sanitization library (DOMPurify) for HTML content.'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'no-http-urls',
    name: 'No insecure HTTP URLs',
    severity: 'warning',
    description: 'Use HTTPS instead of HTTP for secure communication.',
    check(file, additions) {
      const findings = [];
      const pattern = /['"`]http:\/\/(?!localhost|127\.0\.0\.1|0\.0\.0\.0)/;

      // Skip config files where http might be intentional
      if (/\.(json|yaml|yml|toml|ini)$/i.test(file.path)) return [];

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('#')) continue;

        if (pattern.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🟡 **Security**: Using insecure `http://` URL. Use `https://` for secure communication.',
            suggestion: 'Replace `http://` with `https://` unless connecting to localhost.'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'no-debugger',
    name: 'No debugger statements',
    severity: 'error',
    description: 'debugger statements must be removed before merging.',
    check(file, additions) {
      const findings = [];
      const pattern = /^\s*debugger\s*;?\s*$/;

      for (const line of additions) {
        if (pattern.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🔴 Remove `debugger` statement before merging.',
            suggestion: 'Use conditional breakpoints in your IDE instead.'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'no-cors-wildcard',
    name: 'No CORS wildcard',
    severity: 'warning',
    description: 'CORS wildcard (*) allows any origin to access your API.',
    check(file, additions) {
      const findings = [];
      const patterns = [
        /['"]Access-Control-Allow-Origin['"]\s*[:=,]\s*['"]\*['"]/i,
        /cors\s*\(\s*\{\s*origin\s*:\s*(?:true|['"]\*['"])/i,
        /allowOrigin\s*[:=]\s*['"]\*['"]/i,
      ];

      for (const line of additions) {
        for (const pattern of patterns) {
          if (pattern.test(line.content)) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: '🟡 **Security**: CORS wildcard `*` allows any origin. Restrict to specific allowed origins.',
              suggestion: 'Specify exact allowed origins instead of using wildcard (*).'
            });
            break;
          }
        }
      }
      return findings;
    }
  }
];

module.exports = rules;
