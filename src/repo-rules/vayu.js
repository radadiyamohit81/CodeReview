/**
 * Vayu Repository — Custom Review Rules
 *
 * Haskell (GHC + Stack) project following a strict layered architecture:
 *   Core (API routes) → Product layer → Platform layer → Services (Internal/External)
 *
 * Architecture layers (call direction: top → bottom ONLY):
 *   1. Core/API (routes, handlers)
 *   2. Product (Vayu.Product.*) — business logic
 *   3. Platform (Vayu.Platform.*) — platform abstractions
 *   4. Services.Internal (Vayu.Services.Internal.*) — DB queries, internal logic
 *   5. Services.External (Vayu.Services.External.*) — 3rd-party integrations
 *   6. Storage (Vayu.Storage.*) — raw DB/Redis operations
 *   7. Types, Constants, Utils — shared across all layers
 *
 * Key conventions from CODESTYLE.md + repo analysis:
 *   - Separate let bindings (no hanging lets)
 *   - Use qualified imports with descriptive qualifiers
 *   - Type aliases in Types.hs files
 *   - Constants in Constants.hs files
 *   - Logger module for all logging (Logger.logXxx)
 *   - No nested case expressions
 *   - Prefer guards over if-then-else
 *   - Type class pattern for builders
 *   - Fourmolu formatter
 */

const description = 'Vayu — Haskell layered architecture with strict layer boundaries and CODESTYLE.md conventions';

const categories = [
  'layer-boundaries',
  'code-structure',
  'types-and-constants',
  'haskell-style',
  'logging',
  'modularity',
  'readability',
  'imports',
  'either-combinators',
  'redis-caching',
  'telemetry',
];

// ─────────────────────────────────────────────────
// LAYER BOUNDARY RULES (Critical architecture rules)
// ─────────────────────────────────────────────────

const layerBoundaryRules = [
  {
    id: 'vayu-no-external-to-product',
    name: 'External layer must not import Product layer',
    severity: 'error',
    description: 'Services.External must not import from Product layer. Call direction is Product → External, never reverse.',
    category: 'layer-boundaries',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      // Only applies to files in Services/External
      if (!file.path.includes('Services/External') && !file.path.includes('Services.External')) return [];

      for (const line of additions) {
        if (/import\s+.*Vayu\.Product\./.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🔴 **[Layer Violation]** External service imports from Product layer. External services must NOT depend on Product. Move shared types to `Types/` or refactor the dependency.',
            suggestion: 'Call direction: Product → Platform → Services. If sharing types, move them to `Vayu.Types.*` or `Vayu.Generated.Types.*`.',
            severity: 'error'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'vayu-no-external-to-internal',
    name: 'External layer must not import Internal layer',
    severity: 'error',
    description: 'Services.External must not import from Services.Internal. These are sibling layers.',
    category: 'layer-boundaries',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      if (!file.path.includes('Services/External') && !file.path.includes('Services.External')) return [];

      for (const line of additions) {
        if (/import\s+.*Vayu\.Services\.Internal\./.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🔴 **[Layer Violation]** External service imports from Internal service. External and Internal are sibling layers — they must not cross-import. Coordinate through the Product layer.',
            suggestion: 'Move shared logic to Platform or a shared Utils module. Product layer should orchestrate.',
            severity: 'error'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'vayu-no-direct-db-in-external',
    name: 'No direct DB queries in External services',
    severity: 'error',
    description: 'External services must not import Database.Beam directly. Use Storage/Queries or Internal services.',
    category: 'layer-boundaries',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      if (!file.path.includes('Services/External')) return [];
      // Allow if the file is named Queries.hs (some external services have session queries)
      // But still flag as warning
      const isQueriesFile = file.path.endsWith('Queries.hs') || file.path.endsWith('Session.hs');

      for (const line of additions) {
        if (/import\s+.*Database\.Beam/.test(line.content) || /import\s+.*BeamPostgres/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: isQueriesFile
              ? '🟡 **[Layer Boundary]** External service has direct DB access. Consider moving queries to `Services.Internal` or `Storage.Queries`.'
              : '🔴 **[Layer Violation]** External service imports Database.Beam directly. DB operations belong in Internal services or Storage.Queries.',
            suggestion: 'Move DB queries to `Vayu.Services.Internal.*.Queries` or `Vayu.Storage.Queries.*`. External services should call Internal services.',
            severity: isQueriesFile ? 'warning' : 'error'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'vayu-no-direct-db-in-product',
    name: 'No direct DB queries in Product layer',
    severity: 'error',
    description: 'Product layer must not import Database.Beam. Use Internal services or Storage.Queries.',
    category: 'layer-boundaries',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      if (!file.path.includes('/Product/')) return [];

      for (const line of additions) {
        if (/import\s+.*Database\.Beam/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🔴 **[Layer Violation]** Product layer imports Database.Beam directly. Product should call Internal services for DB operations.',
            suggestion: 'Use `Vayu.Services.Internal.*.Main` or `Vayu.Storage.Queries.*` for DB operations. Product layer handles business logic only.',
            severity: 'error'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'vayu-no-internal-to-product',
    name: 'Internal services must not import Product layer',
    severity: 'error',
    description: 'Services.Internal must not import from Product. Internal is a lower layer.',
    category: 'layer-boundaries',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      if (!file.path.includes('Services/Internal')) return [];

      for (const line of additions) {
        if (/import\s+.*Vayu\.Product\./.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🔴 **[Layer Violation]** Internal service imports from Product layer. Internal services must not depend upward on Product.',
            suggestion: 'Move shared types to `Vayu.Types.*`. Product calls Internal, not the reverse.',
            severity: 'error'
          });
        }
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// CODE STRUCTURE RULES
// ─────────────────────────────────────────────────

const codeStructureRules = [
  {
    id: 'vayu-no-hanging-let',
    name: 'No hanging let bindings',
    severity: 'warning',
    description: 'Use separate `let` statements in do blocks. Avoid hanging let with multiple bindings.',
    category: 'code-structure',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      // Detect: let a = ...\n      b = ... (indented continuation of let)
      for (let i = 0; i < additions.length - 1; i++) {
        const line = additions[i];
        const next = additions[i + 1];

        // Check if current line has "let" and next line is an indented binding continuation
        if (/^\s+let\s+\w+\s*=/.test(line.content)) {
          const letIndent = line.content.search(/let/);
          const nextContent = next.content;
          // Check if next line is at same indent + continuation (aligned binding)
          if (/^\s+\w+\s*=/.test(nextContent) && !nextContent.trim().startsWith('let')) {
            const nextIndent = nextContent.search(/\S/);
            const expectedContinuation = letIndent + 4; // "let " is 4 chars
            if (Math.abs(nextIndent - expectedContinuation) <= 2) {
              findings.push({
                line: line.lineNumber,
                content: line.content,
                message: '**[Code Style]** Avoid hanging `let` with multiple bindings. Use separate `let` statements.',
                suggestion: 'Change:\n```\nlet a = x\n    b = y\n```\nTo:\n```\nlet a = x\nlet b = y\n```',
                severity: 'warning'
              });
            }
          }
        }
      }
      return findings.slice(0, 5);
    }
  },

  {
    id: 'vayu-extract-where-bindings',
    name: 'Extract complex where bindings to separate functions',
    severity: 'warning',
    description: 'Local bindings in where clauses should be extracted to separate functions if complex.',
    category: 'code-structure',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      let inWhere = false;
      let whereStart = null;
      let whereBindings = 0;

      for (const line of additions) {
        const trimmed = line.content.trim();

        if (/^\s+where\s*$/.test(line.content)) {
          inWhere = true;
          whereStart = line.lineNumber;
          whereBindings = 0;
          continue;
        }

        if (inWhere) {
          // Count bindings in where clause
          if (/^\s{4,}\w+.*=/.test(line.content) && !trimmed.startsWith('--')) {
            whereBindings++;
          }

          // End of where block (new top-level definition or empty line pattern)
          if (/^\S/.test(line.content) || (trimmed === '' && whereBindings > 0)) {
            if (whereBindings > 5) {
              findings.push({
                line: whereStart,
                content: `where clause with ${whereBindings} bindings`,
                message: `**[Modularity]** \`where\` clause has ${whereBindings} bindings. Extract complex bindings to separate top-level functions.`,
                suggestion: 'Move complex bindings to standalone functions for better readability, testability, and reuse.',
                severity: 'warning'
              });
            }
            inWhere = false;
          }
        }
      }
      return findings;
    }
  },

  {
    id: 'vayu-no-nested-case',
    name: 'No nested case expressions',
    severity: 'warning',
    description: 'Avoid nesting case expressions. Merge them or use monad transformers (ExceptT, MaybeT).',
    category: 'code-structure',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      let caseDepth = 0;
      let firstCaseLine = null;

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('--') || trimmed.startsWith('{-')) continue;

        // Count case..of occurrences to detect nesting
        const caseMatches = line.content.match(/\bcase\b/g);
        if (caseMatches) {
          caseDepth += caseMatches.length;
          if (!firstCaseLine) firstCaseLine = line;

          if (caseDepth >= 2) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: '**[Code Style]** Nested `case` expressions detected. Merge into one case, pattern match on tuples, or use `ExceptT`/`MaybeT`.',
              suggestion: 'Combine: `case (eiResult, mbObject) of { (Left err, _) -> ...; (Right _, Nothing) -> ...; (Right _, Just obj) -> ... }`',
              severity: 'warning'
            });
            caseDepth = 0;
            firstCaseLine = null;
          }
        }

        // Reset on function boundary
        if (/^\w+\s*(::|=)/.test(line.content)) {
          caseDepth = 0;
          firstCaseLine = null;
        }
      }
      return findings;
    }
  },

  {
    id: 'vayu-function-length',
    name: 'Long function body',
    severity: 'warning',
    description: 'Functions over 50 lines should be broken into smaller, focused functions.',
    category: 'code-structure',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      // Track function definitions by looking at type signatures followed by implementations
      let funcName = null;
      let funcStart = null;
      let funcLines = 0;

      for (const line of additions) {
        // Type signature: functionName :: Type
        const sigMatch = line.content.match(/^(\w+)\s*::/);
        if (sigMatch) {
          // End previous function
          if (funcName && funcLines > 50) {
            findings.push({
              line: funcStart,
              content: `${funcName} (${funcLines} lines)`,
              message: `**[Modularity]** Function \`${funcName}\` is ~${funcLines} lines. Break it into smaller, well-named helper functions.`,
              suggestion: 'Extract logical blocks. Each function should do one thing well.',
              severity: 'warning'
            });
          }
          funcName = sigMatch[1];
          funcStart = line.lineNumber;
          funcLines = 0;
          continue;
        }

        if (funcName) {
          funcLines++;
        }
      }

      // Check last function
      if (funcName && funcLines > 50) {
        findings.push({
          line: funcStart,
          content: `${funcName} (${funcLines} lines)`,
          message: `**[Modularity]** Function \`${funcName}\` is ~${funcLines} lines. Break it into smaller functions.`,
          suggestion: 'Extract logical blocks. Each function should do one thing well.',
          severity: 'warning'
        });
      }
      return findings;
    }
  },

  {
    id: 'vayu-prefer-where-for-local-bindings',
    name: 'Prefer where clause for pure local bindings in do-blocks',
    severity: 'info',
    description: 'Multiple consecutive `let` bindings of pure values inside a do-block should be lifted to a `where` clause. This keeps the do-block focused on monadic actions and groups related helpers together.',
    category: 'code-structure',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      let consecutiveLets = 0;
      let firstLetLine = null;

      for (let i = 0; i < additions.length; i++) {
        const line = additions[i];
        const trimmed = line.content.trim();

        // Skip comments
        if (trimmed.startsWith('--') || trimmed.startsWith('{-')) {
          consecutiveLets = 0;
          firstLetLine = null;
          continue;
        }

        // Pure let binding in do-block: "  let x = ..." (not monadic, no <- on the line)
        if (/^\s+let\s+\w+.*=/.test(line.content) && !/<-/.test(line.content)) {
          consecutiveLets++;
          if (!firstLetLine) firstLetLine = line;
        } else if (trimmed === '' || /^\s+\w+\s*<-/.test(line.content) || /^\s+pure\b/.test(line.content) || /^\s+return\b/.test(line.content)) {
          // Reset on monadic action, empty line, or block end
          consecutiveLets = 0;
          firstLetLine = null;
        } else {
          consecutiveLets = 0;
          firstLetLine = null;
        }

        if (consecutiveLets >= 3 && firstLetLine) {
          findings.push({
            line: firstLetLine.lineNumber,
            content: firstLetLine.content,
            message: `**[Code Style]** ${consecutiveLets} consecutive pure \`let\` bindings in a do-block. Move them to a \`where\` clause to keep the do-block focused on monadic actions.`,
            suggestion: 'Refactor:\n```haskell\nfoo = do\n  let a = expr1\n  let b = expr2\n  let c = expr3\n  doSomething a b c\n```\n→\n```haskell\nfoo = do\n  doSomething a b c\n  where\n    a = expr1\n    b = expr2\n    c = expr3\n```',
            severity: 'info'
          });
          consecutiveLets = 0;
          firstLetLine = null;
        }
      }
      return findings.slice(0, 4);
    }
  },

  {
    id: 'vayu-prefer-guards',
    name: 'Prefer guards over if-then-else',
    severity: 'info',
    description: 'Use guards instead of if-then-else when returning Bool or in function definitions.',
    category: 'code-structure',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      // Flag simple if-then-else that returns True/False
      const badPatterns = [
        /if\s+\w+\s+then\s+True\s+else\s+False/,
        /if\s+\w+\s+then\s+False\s+else\s+True/,
        /if\s+not\s+\w+\s+then\s+/,
      ];

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('--')) continue;

        for (const pattern of badPatterns) {
          if (pattern.test(line.content)) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: '**[Code Style]** Simplify boolean if-then-else. Use the expression directly or `not`.',
              suggestion: '`if x then True else False` → `x`\n`if x then False else True` → `not x`',
              severity: 'info'
            });
            break;
          }
        }
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// TYPES & CONSTANTS RULES
// ─────────────────────────────────────────────────

const typesConstantsRules = [
  {
    id: 'vayu-define-type-aliases',
    name: 'Use type aliases for readability',
    severity: 'info',
    description: 'Define type aliases in Types.hs files for common types like Text, Int, etc. to improve readability.',
    category: 'types-and-constants',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      // Skip Types.hs files themselves
      if (file.path.endsWith('Types.hs')) return [];

      // Flag raw Text/Int/Maybe patterns used repeatedly as function parameters
      let rawTypeCount = 0;
      let firstRawType = null;

      for (const line of additions) {
        // Look for type signatures with many raw types
        if (/\s*::\s*.*Text\s*->\s*Text\s*->\s*Text/.test(line.content) ||
            /\s*::\s*.*Int\s*->\s*Int\s*->\s*/.test(line.content)) {
          rawTypeCount++;
          if (!firstRawType) firstRawType = line;
        }
      }

      if (rawTypeCount >= 3 && firstRawType) {
        findings.push({
          line: firstRawType.lineNumber,
          content: firstRawType.content,
          message: `**[Types]** ${rawTypeCount} functions use raw types (Text, Int) in signatures. Define type aliases in \`Types.hs\` for clarity.`,
          suggestion: 'Example: `type OrderId = Text`, `type ShopId = Text` — then use `OrderId -> ShopId -> Flow Response`.',
          severity: 'info'
        });
      }
      return findings;
    }
  },

  {
    id: 'vayu-types-in-types-file',
    name: 'Type definitions belong in Types.hs',
    severity: 'warning',
    description: 'New data types and type aliases should be defined in the module\'s Types.hs file.',
    category: 'types-and-constants',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      // Skip Types.hs files
      if (file.path.endsWith('Types.hs')) return [];
      if (file.path.includes('Generated/')) return [];

      let typeDefCount = 0;
      let firstDef = null;

      for (const line of additions) {
        const trimmed = line.content.trim();
        // Match: data X = ..., type X = ..., newtype X = ...
        if (/^(data|type|newtype)\s+[A-Z]\w+/.test(trimmed)) {
          typeDefCount++;
          if (!firstDef) firstDef = line;
        }
      }

      if (typeDefCount >= 2 && firstDef) {
        findings.push({
          line: firstDef.lineNumber,
          content: firstDef.content,
          message: `**[Types]** ${typeDefCount} type definitions in this file. Move them to the module's \`Types.hs\` for better organization.`,
          suggestion: 'Define types in `Types.hs`, constants in `Constants.hs`, keep Main.hs for logic only.',
          severity: 'warning'
        });
      }
      return findings;
    }
  },

  {
    id: 'vayu-constants-in-constants-file',
    name: 'Constants belong in Constants.hs',
    severity: 'warning',
    description: 'Magic strings and numbers should be defined as constants in Constants.hs.',
    category: 'types-and-constants',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      if (file.path.endsWith('Constants.hs')) return [];
      if (file.path.endsWith('Types.hs')) return [];

      // Flag magic strings (repeated short string literals in logic)
      const stringLiterals = {};
      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('--') || trimmed.startsWith('import') || trimmed.startsWith('module')) continue;

        const matches = line.content.match(/"([^"]{3,30})"/g);
        if (matches) {
          for (const m of matches) {
            const str = m.slice(1, -1);
            // Skip common acceptable strings
            if (['GET', 'POST', 'PUT', 'DELETE', 'application/json', 'Content-Type', 'utf-8'].includes(str)) continue;
            if (!stringLiterals[str]) stringLiterals[str] = [];
            stringLiterals[str].push(line);
          }
        }
      }

      for (const [str, lines] of Object.entries(stringLiterals)) {
        if (lines.length >= 3) {
          findings.push({
            line: lines[0].lineNumber,
            content: lines[0].content,
            message: `**[Constants]** String \`"${str}"\` appears ${lines.length} times. Define as a constant in \`Constants.hs\`.`,
            suggestion: `Add to Constants.hs: \`${str.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()} :: Text\n${str.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()} = "${str}"\``,
            severity: 'warning'
          });
        }
      }
      return findings.slice(0, 5);
    }
  },

  {
    id: 'vayu-no-magic-numbers',
    name: 'No magic numbers in logic',
    severity: 'warning',
    description: 'Avoid hardcoded numeric literals. Use named constants.',
    category: 'types-and-constants',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      if (file.path.endsWith('Constants.hs')) return [];
      if (file.path.endsWith('Types.hs')) return [];

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('--') || trimmed.startsWith('import') || trimmed.startsWith('module')) continue;

        // Flag numeric literals > 2 digits that aren't obvious (skip 0, 1, -1, 10, 100, etc.)
        if (/(?<!\w)(\d{3,})(?!\.\d)/.test(trimmed)) {
          const match = trimmed.match(/(\d{3,})/);
          if (match && !['200', '400', '401', '404', '500', '1000', '3600'].includes(match[1])) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: `**[Constants]** Magic number \`${match[1]}\`. Define as a named constant.`,
              suggestion: 'Add to Constants.hs for readability and maintainability.',
              severity: 'warning'
            });
          }
        }
      }
      return findings.slice(0, 5);
    }
  },

  {
    id: 'vayu-use-generated-types',
    name: 'Use generated types',
    severity: 'info',
    description: 'Use types from Vayu.Generated.Types instead of defining new ones that duplicate them.',
    category: 'types-and-constants',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      if (file.path.includes('Generated/')) return [];

      // Flag custom data types that might be duplicating generated types
      for (const line of additions) {
        if (/^data\s+[A-Z]\w+\s*=\s*[A-Z]\w+\s*\{/.test(line.content.trim())) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[Types]** New record type defined. Verify it doesn\'t duplicate a type in `Vayu.Generated.Types`.',
            suggestion: 'Check `Vayu.Generated.Types.Common.*` and `Vayu.Generated.Types.Storage.*` first.',
            severity: 'info'
          });
        }
      }
      return findings.slice(0, 3);
    }
  },
];

// ─────────────────────────────────────────────────
// HASKELL STYLE RULES (from CODESTYLE.md)
// ─────────────────────────────────────────────────

const haskellStyleRules = [
  {
    id: 'vayu-line-length',
    name: 'Line too long',
    severity: 'info',
    description: 'Maximum line length is 120 characters. Recommended is 80.',
    category: 'haskell-style',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      let longLines = 0;

      for (const line of additions) {
        if (line.content.length > 120) {
          longLines++;
          if (longLines <= 3) {
            findings.push({
              line: line.lineNumber,
              content: line.content.substring(0, 80) + '...',
              message: `**[Style]** Line is ${line.content.length} chars (max 120). Break into multiple lines.`,
              suggestion: 'Recommended: 80 chars. Maximum: 120 chars.',
              severity: 'info'
            });
          }
        }
      }

      if (longLines > 3) {
        findings.push({
          line: 0,
          content: `${longLines} lines over 120 chars`,
          message: `**[Style]** ${longLines} lines exceed 120 character limit.`,
          suggestion: 'Run fourmolu to auto-format.',
          severity: 'info'
        });
      }
      return findings;
    }
  },

  {
    id: 'vayu-no-tabs',
    name: 'No tab characters',
    severity: 'error',
    description: 'Tabs are illegal. Use spaces (2 or 4) for indentation.',
    category: 'haskell-style',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        if (/\t/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[Style]** Tab character detected. Use spaces (2 or 4) for indentation.',
            suggestion: 'Run fourmolu formatter or configure editor to use spaces.',
            severity: 'error'
          });
        }
      }
      return findings.slice(0, 3);
    }
  },

  {
    id: 'vayu-trailing-whitespace',
    name: 'Trailing whitespace',
    severity: 'info',
    description: 'No trailing whitespace. Causes spurious merge conflicts.',
    category: 'haskell-style',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      let count = 0;
      for (const line of additions) {
        if (/\s+$/.test(line.content) && line.content.trim().length > 0) {
          count++;
        }
      }
      if (count > 0) {
        findings.push({
          line: 0,
          content: `${count} lines with trailing whitespace`,
          message: `**[Style]** ${count} line(s) with trailing whitespace. This causes spurious merge conflicts.`,
          suggestion: 'Configure editor to strip trailing whitespace on save, or run fourmolu.',
          severity: 'info'
        });
      }
      return findings;
    }
  },

  {
    id: 'vayu-no-fmt-module',
    name: 'Fmt module is deprecated',
    severity: 'warning',
    description: 'Fmt module is deprecated. Use show and (<>) for text building.',
    category: 'haskell-style',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        // Flag Fmt operators: +|, |+, +||, ||+
        if (/\+\||\|\+/.test(line.content) && !line.content.trim().startsWith('--')) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[Style]** `Fmt` module is deprecated. Use `show` and `(<>)` for text building.',
            suggestion: 'Replace: `"msg: " +| val |+ " end"` → `"msg: " <> show val <> " end"`',
            severity: 'warning'
          });
        }
      }
      return findings.slice(0, 3);
    }
  },

  {
    id: 'vayu-single-letter-qualifier',
    name: 'Avoid single-letter import qualifiers',
    severity: 'info',
    description: 'Use descriptive qualifiers for imports, not single letters.',
    category: 'haskell-style',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        // Match: import qualified ... as X (single letter)
        const match = line.content.match(/import\s+qualified\s+.*\s+as\s+([A-Z])\s*$/);
        if (match) {
          // Allow common abbreviations: T (Text), M (Map), S (Set)
          if (!['T', 'M', 'S'].includes(match[1])) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: `**[Style]** Single-letter qualifier \`${match[1]}\`. Use a descriptive qualifier.`,
              suggestion: '`import qualified Data.Map as M` is acceptable but `import qualified SomeModule as S` is not.',
              severity: 'info'
            });
          }
        }
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// LOGGING RULES
// ─────────────────────────────────────────────────

const loggingRules = [
  {
    id: 'vayu-use-logger-module',
    name: 'Use Logger module functions',
    severity: 'error',
    description: 'Use Vayu.Services.Logger.Logger for all logging. No putStrLn, print, or trace.',
    category: 'logging',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      const badPatterns = [
        { regex: /\bputStrLn\b/, label: 'putStrLn' },
        { regex: /\bprint\s+/, label: 'print' },
        { regex: /\btrace\b/, label: 'trace' },
        { regex: /\btraceShow\b/, label: 'traceShow' },
        { regex: /\bhPutStrLn\b/, label: 'hPutStrLn' },
      ];

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('--') || trimmed.startsWith('import')) continue;

        for (const { regex, label } of badPatterns) {
          if (regex.test(line.content)) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: `**[Logging]** Do not use \`${label}\`. Use \`Logger.logXxx\` functions from \`Vayu.Services.Logger.Logger\`.`,
              suggestion: 'Use: Logger.logInfo, Logger.logError, Logger.logFailure, Logger.logProductAPIRequest, etc.',
              severity: 'error'
            });
            break;
          }
        }
      }
      return findings;
    }
  },

  {
    id: 'vayu-correct-logger-layer',
    name: 'Use correct logger for layer',
    severity: 'info',
    description: 'Use logProductAPIRequest in Product, logInternalAPIRequest in Internal, logExternalAPIRequest in External.',
    category: 'logging',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      const isProduct = file.path.includes('/Product/');
      const isInternal = file.path.includes('Services/Internal');
      const isExternal = file.path.includes('Services/External');

      for (const line of additions) {
        if (isProduct && /logExternalAPI/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[Logging]** Product layer should use `logProductAPIRequest/Response`, not `logExternalAPI*`.',
            severity: 'info'
          });
        }
        if (isInternal && /logProductAPI/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[Logging]** Internal service should use `logInternalAPIRequest/Response`, not `logProductAPI*`.',
            severity: 'info'
          });
        }
        if (isExternal && /logProductAPI/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[Logging]** External service should use `logExternalAPIRequest/Response`, not `logProductAPI*`.',
            severity: 'info'
          });
        }
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// MODULARITY & READABILITY RULES
// ─────────────────────────────────────────────────

const modularityRules = [
  {
    id: 'vayu-module-file-structure',
    name: 'Module file structure',
    severity: 'info',
    description: 'Modules should follow the structure: Main.hs (logic), Types.hs, Constants.hs, Utils.hs, Queries.hs.',
    category: 'modularity',
    appliesTo: ['haskell'],
    check(file, additions) {
      // Only flag if we see a large Main.hs with mixed concerns
      const findings = [];
      if (!file.path.endsWith('Main.hs')) return [];

      let hasTypeDefs = false;
      let hasConstants = false;
      let hasQueries = false;

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (/^(data|type|newtype)\s+[A-Z]/.test(trimmed)) hasTypeDefs = true;
        if (/^[a-z]\w+\s*::\s*Text\s*$/.test(trimmed)) hasConstants = true;
        if (/Database\.Beam|runQuery|findRow/.test(trimmed)) hasQueries = true;
      }

      const mixed = [hasTypeDefs && 'types', hasConstants && 'constants', hasQueries && 'queries'].filter(Boolean);
      if (mixed.length >= 2) {
        findings.push({
          line: 1,
          content: `Main.hs contains: ${mixed.join(', ')}`,
          message: `**[Modularity]** \`Main.hs\` contains ${mixed.join(' and ')}. Separate into dedicated files.`,
          suggestion: 'Structure: Main.hs (logic), Types.hs (types), Constants.hs (constants), Utils.hs (helpers), Queries.hs (DB).',
          severity: 'info'
        });
      }
      return findings;
    }
  },

  {
    id: 'vayu-large-file-change',
    name: 'Large file change',
    severity: 'warning',
    description: 'Files with > 200 new lines should be split into focused changes.',
    category: 'modularity',
    appliesTo: ['haskell'],
    check(file, additions) {
      if (additions.length > 200) {
        return [{
          line: 1,
          content: `${additions.length} lines added`,
          message: `**[Modularity]** ${additions.length} lines added to this file. Consider splitting into smaller, focused modules.`,
          suggestion: 'Break into separate modules by concern (types, queries, utils, logic).',
          severity: 'warning'
        }];
      }
      return [];
    }
  },

  {
    id: 'vayu-missing-type-signature',
    name: 'Missing type signature',
    severity: 'warning',
    description: 'All top-level functions should have type signatures.',
    category: 'readability',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      // Look for function definitions without preceding type signatures
      for (let i = 0; i < additions.length; i++) {
        const line = additions[i];
        const trimmed = line.content.trim();

        // Top-level function definition: starts with lowercase, has = (not inside where/let)
        if (/^[a-z]\w+\s+.*=\s/.test(trimmed) || /^[a-z]\w+\s*=\s/.test(trimmed)) {
          // Check previous line for type signature
          const prev = i > 0 ? additions[i - 1] : null;
          if (prev) {
            const prevTrimmed = prev.content.trim();
            const funcName = trimmed.match(/^([a-z]\w+)/)?.[1];
            // Check if prev line has a type sig for this function
            if (funcName && !new RegExp(`^${funcName}\\s*::`).test(prevTrimmed)) {
              // Check 2 lines back (might have a comment between)
              const prev2 = i > 1 ? additions[i - 2] : null;
              if (!prev2 || !new RegExp(`^${funcName}\\s*::`).test(prev2.content.trim())) {
                // Only flag if it looks like a real top-level def (not indented)
                if (!line.content.startsWith(' ') && !line.content.startsWith('\t')) {
                  findings.push({
                    line: line.lineNumber,
                    content: line.content,
                    message: `**[Readability]** Function \`${funcName}\` may be missing a type signature.`,
                    suggestion: 'Add a type signature above the function: `funcName :: TypeA -> TypeB -> Flow Result`',
                    severity: 'warning'
                  });
                }
              }
            }
          }
        }
      }
      return findings.slice(0, 5);
    }
  },

  {
    id: 'vayu-comment-top-level',
    name: 'Comment exported functions',
    severity: 'info',
    description: 'Comment every exported top-level function with Haddock syntax.',
    category: 'readability',
    appliesTo: ['haskell'],
    check(file, additions) {
      // Track exported functions and check for comments
      // This is complex to do via regex, so we keep it simple
      return [];
    }
  },
];

// ─────────────────────────────────────────────────
// IMPORT RULES
// ─────────────────────────────────────────────────

const importRules = [
  {
    id: 'vayu-qualified-imports',
    name: 'Use qualified imports',
    severity: 'info',
    description: 'Prefer qualified imports with descriptive qualifiers to avoid name clashes.',
    category: 'imports',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      let unqualifiedCount = 0;

      for (const line of additions) {
        // Flag unqualified imports (except EulerHS.Prelude and common ones)
        if (/^import\s+(?!qualified)Vayu\./.test(line.content.trim())) {
          // Allow certain common unqualified imports
          if (/EulerHS\.Prelude|FlowMonad|Vayu\.Product\.\w+\.Workflow/.test(line.content)) continue;

          unqualifiedCount++;
          if (unqualifiedCount <= 3) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: '**[Imports]** Prefer `import qualified` with a descriptive qualifier to avoid name clashes.',
              suggestion: 'Use: `import qualified Vayu.Module.Name as ModuleName`',
              severity: 'info'
            });
          }
        }
      }
      return findings;
    }
  },

  {
    id: 'vayu-no-unused-language-ext',
    name: 'Check LANGUAGE pragmas',
    severity: 'info',
    description: 'Only enable LANGUAGE extensions that are actually used.',
    category: 'imports',
    appliesTo: ['haskell'],
    check(file, additions) {
      // Count language pragmas
      const findings = [];
      let pragmaCount = 0;

      for (const line of additions) {
        if (/\{-#\s*LANGUAGE\s+\w+\s*#-\}/.test(line.content)) {
          pragmaCount++;
        }
      }

      if (pragmaCount > 10) {
        findings.push({
          line: 1,
          content: `${pragmaCount} LANGUAGE pragmas`,
          message: `**[Imports]** ${pragmaCount} LANGUAGE extensions enabled. Review if all are necessary.`,
          suggestion: 'Remove unused LANGUAGE pragmas. Use GHC\'s -Wunused-extensions flag.',
          severity: 'info'
        });
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// EITHER / MONAD COMBINATOR RULES
// (patterns observed in BZ-1655, BZ-1946)
// ─────────────────────────────────────────────────

const eitherCombinatorRules = [
  {
    id: 'vayu-use-throwOnLeft400',
    name: 'Use throwOnLeft400 combinator instead of inline either',
    severity: 'warning',
    description: 'Inline `>>= either (Logger.logAndThrow400 tag) return` pattern should use `throwOnLeft400` from Vayu.Utils.Either.',
    category: 'code-structure',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        if (/>>= either.*logAndThrow400.*return/.test(line.content) ||
            />>= \\x -> either.*logAndThrow.*x/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🟡 **[Combinator]** Inline `either (Logger.logAndThrow400 tag) return` pattern detected. Use `throwOnLeft400` from `Vayu.Utils.Either` instead.',
            suggestion: 'Import `Vayu.Utils.Either (throwOnLeft400)` and replace with:\n```haskell\nresult <- someAction >>= throwOnLeft400 tag\n```',
            severity: 'warning'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'vayu-use-throwOnLeftErr400',
    name: 'Use throwOnLeftErr400 combinator for error-carrying Either',
    severity: 'warning',
    description: 'Inline `>>= either (const $ ...) return` pattern should use `throwOnLeftErr400` from Vayu.Utils.Either.',
    category: 'code-structure',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        if (/>>= either \(const \$/.test(line.content) && /return/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🟡 **[Combinator]** Inline `either (const $ err) return` pattern detected. Use `throwOnLeftErr400` from `Vayu.Utils.Either` instead.',
            suggestion: 'Import `Vayu.Utils.Either (throwOnLeftErr400)` and replace:\n```haskell\nresult <- someAction >>= throwOnLeftErr400 tag\n```',
            severity: 'warning'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'vayu-extract-config-lens-access',
    name: 'Extract repeated config lens access to a top-level function',
    severity: 'info',
    description: 'Repeated `FlowMonad.getConfig >>= (\\config -> return $ config ^. Accessor.someField)` should be extracted to a helper in FlowMonad (pattern from BZ-1946).',
    category: 'modularity',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      let count = 0;
      let firstLine = null;
      for (const line of additions) {
        if (/FlowMonad\.getConfig\s*>>=\s*\\.*Accessor\./.test(line.content) ||
            /FlowMonad\.getConfig\s*>>=\s*\(\\.*return\s*\$.*\^\.\s*Accessor\./.test(line.content)) {
          count++;
          if (!firstLine) firstLine = line;
        }
      }
      if (count >= 2 && firstLine) {
        findings.push({
          line: firstLine.lineNumber,
          content: firstLine.content,
          message: `🔵 **[DRY]** Config accessor repeated ${count} times. Extract to a named \`FlowMonad.get<FieldName>\` helper (e.g. \`getTrackerEventTtl = FlowMonad.getConfig <&> (^. Accessor.field)\`).`,
          suggestion: 'Add a one-liner to FlowMonad.hs:\n```haskell\ngetMyConfigField :: Flow SomeType\ngetMyConfigField = getConfig <&> (^. Accessor.myConfigField)\n```',
          severity: 'info'
        });
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// REDIS / CACHING RULES
// (patterns observed in BZ-1332, BZ-1420)
// ─────────────────────────────────────────────────

const redisCachingRules = [
  {
    id: 'vayu-cache-key-function',
    name: 'Redis cache keys must be constructed by a dedicated function',
    severity: 'warning',
    description: 'Raw string concatenation for cache keys is error-prone. Use a dedicated `*CacheKey :: ... -> Text` function.',
    category: 'code-structure',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        // Raw key construction inline: "prefix" <> someVar <> ":" <> otherVar in Redis calls
        if (/(getKeyRedis|setExRedis|setKeyRedis|hGetRedis|hSetRedis)/.test(line.content) &&
            /<>/.test(line.content) &&
            /["']/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🟡 **[Caching]** Inline cache key construction detected. Extract to a dedicated `*CacheKey :: ... -> Text` function for consistency.',
            suggestion: 'Create:\n```haskell\nmyCacheKey :: Text -> Text -> Text\nmyCacheKey a b = "prefix:" <> a <> ":" <> b\n```\nThen use `myCacheKey a b` in Redis calls.',
            severity: 'warning'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'vayu-hardcoded-ttl',
    name: 'Hardcoded TTL values should use named constants',
    severity: 'info',
    description: 'Magic TTL numbers (seconds) in Redis calls should be named constants or config-driven values.',
    category: 'types-and-constants',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        // setExRedis with a raw number literal as TTL
        if (/setExRedis\s+\w+\s+\w+\s+\d{2,}/.test(line.content) ||
            /setExRedis\s+.*\s+(\d{2,})\s*$/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🔵 **[Constants]** Hardcoded TTL value in Redis `setExRedis`. Name it as a constant (e.g. `cacheTtlSeconds = 120`).',
            suggestion: 'Replace magic number with named constant:\n```haskell\ncacheTtlSeconds :: Int\ncacheTtlSeconds = 120  -- 2 minutes\nvoid $ setExRedis key value cacheTtlSeconds\n```',
            severity: 'info'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'vayu-feature-flag-default',
    name: 'Feature flags accessed via fromMaybe should have documented defaults',
    severity: 'info',
    description: 'fromMaybe False/True on shopConfig flags must reflect the intended safe default. Review before shipping.',
    category: 'code-structure',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        // fromMaybe True or fromMaybe False accessing shopConfig field
        if (/fromMaybe\s+(True|False)\s+\$\s*shopConfig/.test(line.content) ||
            /fromMaybe\s+(True|False)\s+\(\s*shopConfig/.test(line.content) ||
            /fromMaybe\s+(True|False)\s+\(mShopConfig/.test(line.content)) {
          const defaultVal = line.content.match(/fromMaybe\s+(True|False)/)?.[1];
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: `🔵 **[Feature Flags]** ShopConfig flag defaulting to \`${defaultVal}\`. Verify this is the safe conservative default. Prefer \`False\` for opt-in features, \`True\` for opt-out.`,
            suggestion: 'Add a comment explaining the default, e.g.:\n```haskell\n-- Default True: feature enabled for all shops unless explicitly disabled\nfromMaybe True $ shopConfig ??. GenAccessor.enableFeature\n```',
            severity: 'info'
          });
        }
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// TELEMETRY / OBSERVABILITY RULES
// (patterns observed in BZ-1976)
// ─────────────────────────────────────────────────

const telemetryRules = [
  {
    id: 'vayu-otel-explicit-fields',
    name: 'OpenTelemetry attributes must use explicit field mapping',
    severity: 'warning',
    description: 'Avoid passing raw Aeson.Value to OTel attributes via generic recursive traversal. Prefer explicit field list (pattern from BZ-1976).',
    category: 'logging',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      // Flag old toOtelAttributes receiving Aeson.Value
      if (!file.path.includes('Telemetry') && !file.path.includes('Bridge')) return [];
      for (const line of additions) {
        if (/toOtelAttributes\s+\$\s*(event\s*\^\.\s*.*value|logValue|payload)/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🟡 **[Telemetry]** Passing raw `Aeson.Value` to `toOtelAttributes`. Use explicit field mapping for OTel attributes (per BZ-1976 refactor).',
            suggestion: 'Use the `toOtelAttributes event` version that maps named fields explicitly:\n```haskell\n, _attributes = toOtelAttributes event\n```\nwhere `toOtelAttributes` constructs `[KeyValue]` from named lenses.',
            severity: 'warning'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'vayu-prefer-fmap-over-do-return',
    name: 'Prefer <$> / <&> over do { x <- action; pure x }',
    severity: 'info',
    description: 'Simple do-notation that immediately returns a pure transform should use functor style (BZ-1976 refactor pattern).',
    category: 'haskell-style',
    appliesTo: ['haskell'],
    check(file, additions) {
      const findings = [];
      // Pattern: do\n  x <- action\n  pure (f x)  — can be: f <$> action
      for (let i = 0; i < additions.length - 2; i++) {
        const a = additions[i];
        const b = additions[i + 1];
        const c = additions[i + 2];
        if (/^\s+do\s*$/.test(a.content) &&
            /^\s+\w+\s*<-/.test(b.content) &&
            /^\s+pure\s/.test(c.content)) {
          findings.push({
            line: a.lineNumber,
            content: a.content,
            message: '🔵 **[Style]** `do { x <- action; pure (f x) }` can be written as `f <$> action` or `action <&> \\x -> f x`.',
            suggestion: 'Replace:\n```haskell\ndo\n  x <- someAction\n  pure (transform x)\n```\nWith:\n```haskell\ntransform <$> someAction\n-- or\nsomeAction <&> \\x -> transform x\n```',
            severity: 'info'
          });
          i += 2; // skip checked lines
        }
      }
      return findings.slice(0, 5);
    }
  },
];

// ─────────────────────────────────────────────────
// COMBINE ALL RULES
// ─────────────────────────────────────────────────

const rules = [
  ...layerBoundaryRules,
  ...codeStructureRules,
  ...typesConstantsRules,
  ...haskellStyleRules,
  ...loggingRules,
  ...modularityRules,
  ...importRules,
  ...eitherCombinatorRules,
  ...redisCachingRules,
  ...telemetryRules,
];

/**
 * Check if a rule applies to a given file
 */
function ruleApplies(rule, fileLanguage, filePath) {
  if (!rule.appliesTo) return true;

  // Haskell files
  if (filePath.endsWith('.hs')) return true;

  return rule.appliesTo.includes(fileLanguage);
}

module.exports = {
  description,
  categories,
  rules,
  ruleApplies,

  config: {
    severity: 'warning',
    ignorePatterns: [
      '*.min.js', '*.min.css', '*.map',
      'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml',
      'node_modules/**', '.git/**', '.stack-work/**',
      'dist/**', 'build/**',
      'Types/**',          // Top-level generated types
      'doc/**', 'docs/**',
      '*.cabal',
      'Jenkinsfile',
      'scripts/**',
    ]
  }
};
