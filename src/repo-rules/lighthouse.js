/**
 * Lighthouse Repository — Custom Review Rules
 *
 * Svelte/SvelteKit + TypeScript project with strict coding standards.
 * Implements 52+ rules covering:
 *   - Type System (1-8)
 *   - Null Safety (9-11)
 *   - CSS & Styling (12-23)
 *   - Code Organization (24-28)
 *   - Reactive Variables (29-37)
 *   - Component Design (38-40)
 *   - Security & Code Quality (41-46)
 *   - Production-Grade Code (47-52)
 *   - Import Organization
 *   - Code Organization ordering
 */

const description = 'Lighthouse — Svelte/SvelteKit TypeScript project rules (52+ rules)';

const categories = [
  'type-system',
  'null-safety',
  'css-styling',
  'code-organization',
  'reactive-variables',
  'component-design',
  'security-quality',
  'production-grade',
  'import-organization',
  'in-repo-components',
  'telemetry',
  'data-formatting',
  'session-state',
];

// ─────────────────────────────────────────────────
// TYPE SYSTEM RULES (1-8)
// ─────────────────────────────────────────────────

const typeSystemRules = [
  {
    id: 'lh-no-interface',
    name: 'No interface keyword',
    severity: 'error',
    description: 'Use `type` exclusively for all type definitions. Do not use `interface`.',
    category: 'type-system',
    appliesTo: ['typescript', 'javascript'],
    check(file, additions) {
      const findings = [];
      const pattern = /\binterface\s+\w+/;

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

        if (pattern.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[Type System]** Use `type` instead of `interface`. The project uses `type` exclusively for all type definitions.',
            suggestion: 'Replace `interface Foo { ... }` with `type Foo = { ... }`',
            severity: 'error'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'lh-no-type-assertion',
    name: 'Minimize type assertions',
    severity: 'warning',
    description: 'Minimize or avoid using `as` for type assertion. Prefer type narrowing.',
    category: 'type-system',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      const pattern = /\bas\s+(?!const\b)\w+/;
      // Allow: as const (that's fine)
      // Flag: as SomeType, as any, as unknown, etc.

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;
        if (trimmed.startsWith('import')) continue; // skip import statements

        if (pattern.test(line.content)) {
          // Don't flag 'as const'
          if (/\bas\s+const\b/.test(line.content)) continue;

          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[Type System]** Avoid using `as` for type assertion. Use type narrowing or proper type definitions instead.',
            suggestion: 'Type hierarchy: Type defining > Type checking > Type assertion. Use type guards, discriminated unions, or schema-generated types.',
            severity: 'warning'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'lh-separate-type-imports',
    name: 'Separate type imports',
    severity: 'warning',
    description: 'Separate `import` and `import type` into distinct groups.',
    category: 'type-system',
    appliesTo: ['typescript', 'javascript'],
    check(file, additions) {
      const findings = [];
      // Flag: import { type Foo, bar } from '...' (mixed import)
      const mixedPattern = /^import\s*\{[^}]*\btype\s+\w+[^}]*,\s*(?!type\b)\w+/;
      const mixedPattern2 = /^import\s*\{[^}]*(?!type\b)\w+[^}]*,\s*type\s+\w+/;

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (!trimmed.startsWith('import')) continue;

        // Check for inline type in mixed import
        if (/import\s*\{/.test(trimmed) && /\btype\s+\w+/.test(trimmed)) {
          // Check if there's also a non-type import in the same statement
          const insideBraces = trimmed.match(/\{([^}]+)\}/);
          if (insideBraces) {
            const items = insideBraces[1].split(',').map(s => s.trim());
            const hasType = items.some(i => i.startsWith('type '));
            const hasNonType = items.some(i => !i.startsWith('type ') && i.length > 0);

            if (hasType && hasNonType) {
              findings.push({
                line: line.lineNumber,
                content: line.content,
                message: '**[Type System]** Separate `import type` and regular `import` into distinct statements.',
                suggestion: 'Split into:\n`import type { TypeA } from "..."`\n`import { funcB } from "..."`',
                severity: 'warning'
              });
            }
          }
        }
      }
      return findings;
    }
  },

  {
    id: 'lh-no-dispatcher-types',
    name: 'No types for dispatchers',
    severity: 'warning',
    description: 'Do not add types for dispatchers.',
    category: 'type-system',
    appliesTo: ['typescript', 'javascript'],
    check(file, additions) {
      const findings = [];
      // Flag typed dispatchers
      const patterns = [
        /createEventDispatcher\s*<[^>]+>/,
        /dispatch\s*:\s*\w+/,
      ];

      for (const line of additions) {
        for (const pattern of patterns) {
          if (pattern.test(line.content)) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: '**[Type System]** Do not add types for dispatchers.',
              suggestion: 'Use `createEventDispatcher()` without type parameters.',
              severity: 'warning'
            });
            break;
          }
        }
      }
      return findings;
    }
  },

  {
    id: 'lh-use-generated-types',
    name: 'Use generated types from YAML',
    severity: 'info',
    description: 'Use types generated from YAML schemas via `pnpm generate:types`. Type decoders using YAML definitions take precedence.',
    category: 'type-system',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      // Flag new type definitions in non-type-definition files
      // that might duplicate generated types
      if (file.path.includes('$generated/') || file.path.includes('generated/')) return [];
      if (file.path.endsWith('.d.ts')) return [];

      let typeDefCount = 0;
      let firstTypeDef = null;

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (/^(?:export\s+)?type\s+\w+\s*=\s*\{/.test(trimmed)) {
          typeDefCount++;
          if (!firstTypeDef) firstTypeDef = line;
        }
      }

      if (typeDefCount >= 3 && firstTypeDef) {
        findings.push({
          line: firstTypeDef.lineNumber,
          content: firstTypeDef.content,
          message: `**[Type System]** ${typeDefCount} new type definitions found. Verify these aren't duplicating generated types from YAML schemas.`,
          suggestion: 'Use types from `$generated/types` (via `pnpm generate:types`). Only create new types if they don\'t exist in the generated output.',
          severity: 'info'
        });
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// NULL SAFETY RULES (9-11)
// ─────────────────────────────────────────────────

const nullSafetyRules = [
  {
    id: 'lh-no-empty-fallbacks',
    name: 'No empty fallback values',
    severity: 'error',
    description: 'Use explicit `null` for absent states. Do not use fallbacks like \'\', {}, [].',
    category: 'null-safety',
    appliesTo: ['typescript', 'javascript'],
    check(file, additions) {
      const findings = [];
      const patterns = [
        { regex: /\|\|\s*['"][ ]*['"]/, label: "empty string ('')" },
        { regex: /\?\?\s*['"][ ]*['"]/, label: "empty string ('')" },
        { regex: /\|\|\s*\{\s*\}/, label: 'empty object ({})' },
        { regex: /\?\?\s*\{\s*\}/, label: 'empty object ({})' },
        { regex: /\|\|\s*\[\s*\]/, label: 'empty array ([])' },
        { regex: /\?\?\s*\[\s*\]/, label: 'empty array ([])' },
        { regex: /\|\|\s*0(?!\.)/, label: 'zero (0)' },
        { regex: /\?\?\s*0(?!\.)/, label: 'zero (0)' },
        { regex: /\|\|\s*false\b/, label: 'false' },
        { regex: /\?\?\s*false\b/, label: 'false' },
      ];

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

        for (const { regex, label } of patterns) {
          if (regex.test(line.content)) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: `**[Null Safety]** Do not use ${label} as a fallback. Use explicit \`null\` for absent or undefined states.`,
              suggestion: 'Replace `value || \'\'` with `value ?? null` or handle null explicitly in the component.',
              severity: 'error'
            });
            break; // One finding per line
          }
        }
      }
      return findings;
    }
  },

  {
    id: 'lh-use-null-fallback',
    name: 'Use null for fallbacks',
    severity: 'warning',
    description: 'In fallbacks, use either null or a CONSTANT value defined in central constants.',
    category: 'null-safety',
    appliesTo: ['typescript', 'javascript'],
    check(file, additions) {
      const findings = [];
      // Flag: variable = someValue || 'literal string'
      // Flag: variable = someValue ?? 42
      // Allow: variable = someValue ?? null
      // Allow: variable = someValue ?? SOME_CONSTANT
      const fallbackPattern = /(?:\|\||(?<!\?)\?\?)\s*(['"`](?!$)[^'"`]+['"`]|\d{2,})/;

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;
        if (trimmed.startsWith('import')) continue;

        if (fallbackPattern.test(line.content)) {
          // Check if fallback is a CONSTANT (all caps)
          const match = line.content.match(/(?:\|\||\?\?)\s*([A-Z][A-Z_0-9]+)\b/);
          if (match) continue; // It's a constant, that's fine

          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[Null Safety]** Fallback uses a literal value. Use `null` or a named CONSTANT defined in central constants.',
            suggestion: 'Define the fallback as a constant in `constants.ts` and use it here, or use `null`.',
            severity: 'warning'
          });
        }
      }
      return findings.slice(0, 10);
    }
  },
];

// ─────────────────────────────────────────────────
// CSS & STYLING RULES (12-23)
// ─────────────────────────────────────────────────

const cssStylingRules = [
  {
    id: 'lh-no-child-selectors',
    name: 'No direct child selectors in CSS',
    severity: 'error',
    description: 'Do not use direct child selectors (>, a b, etc.) in CSS. Create explicit classes.',
    category: 'css-styling',
    appliesTo: ['css', 'scss', 'less', 'svelte'],
    check(file, additions) {
      const findings = [];

      // Only apply to CSS/style contexts
      const isCSS = ['css', 'scss', 'less'].includes(file.language);
      const isSvelte = file.path.endsWith('.svelte');
      if (!isCSS && !isSvelte) return [];

      let inStyleBlock = isCSS; // If CSS file, always in style block

      for (const line of additions) {
        const trimmed = line.content.trim();

        // Track <style> blocks in Svelte files
        if (isSvelte) {
          if (/<style/.test(trimmed)) inStyleBlock = true;
          if (/<\/style>/.test(trimmed)) inStyleBlock = false;
        }

        if (!inStyleBlock) continue;
        if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) continue;

        // Flag: .parent > .child, div > span, .class > element
        if (/[.#\w]\s*>\s*[.#\w]/.test(trimmed) && !trimmed.startsWith('//')) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[CSS]** Do not use direct child selectors (`>`). Create explicit classes for all elements that need styling.',
            suggestion: 'Replace `.parent > .child` with a dedicated class on the child element.',
            severity: 'error'
          });
        }

        // Flag: descendant selectors like `.class element` or `.class .class element`
        if (/\.\w+[\w-]*\s+[a-z]+[\w-]*\s*\{/.test(trimmed)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[CSS]** Do not use descendant selectors (`a b`). Create explicit classes for elements.',
            suggestion: 'Add a class to the nested element and style it directly.',
            severity: 'error'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'lh-no-global-css',
    name: 'No :global in CSS',
    severity: 'error',
    description: 'Do not use :global in CSS. Use scoped component styles.',
    category: 'css-styling',
    appliesTo: ['css', 'scss', 'svelte'],
    check(file, additions) {
      const findings = [];
      const pattern = /:global\s*\(/;

      for (const line of additions) {
        if (pattern.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[CSS]** Do not use `:global` in CSS. Use scoped component-level styles.',
            suggestion: 'Create explicit classes and style them within the component scope.',
            severity: 'error'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'lh-no-style-attribute',
    name: 'No style attribute',
    severity: 'error',
    description: 'Do not use the style attribute for CSS application. Use class-based styling only.',
    category: 'css-styling',
    appliesTo: ['svelte', 'html', 'javascript', 'typescript'],
    check(file, additions) {
      const findings = [];
      // Flag: style="...", style={...}, style: "..."
      const patterns = [
        /\bstyle\s*=\s*["'{]/,     // style="..." or style={...}
        /\bstyle\s*:\s*\{/,        // style: { ... } in JSX
      ];

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

        for (const pattern of patterns) {
          if (pattern.test(line.content)) {
            // Don't flag CSS custom property definitions
            if (/--\w+/.test(line.content) && !/style\s*=/.test(line.content)) continue;

            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: '**[CSS]** Do not use the `style` attribute. Use class-based styling only.',
              suggestion: 'Create a CSS class and apply it. For dynamic styling, create a class map with all cases and apply dynamically.',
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
    id: 'lh-use-theme-variables',
    name: 'Use theme.css variables',
    severity: 'warning',
    description: 'Define primary values in theme.css and reuse existing CSS variables.',
    category: 'css-styling',
    appliesTo: ['css', 'scss', 'svelte'],
    check(file, additions) {
      const findings = [];

      // Flag hardcoded color values, font sizes, etc. in CSS
      let inStyleBlock = ['css', 'scss', 'less'].includes(file.language);

      for (const line of additions) {
        const trimmed = line.content.trim();

        if (file.path.endsWith('.svelte')) {
          if (/<style/.test(trimmed)) inStyleBlock = true;
          if (/<\/style>/.test(trimmed)) inStyleBlock = false;
        }

        if (!inStyleBlock) continue;
        if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) continue;

        // Flag hardcoded hex colors
        if (/#[0-9a-fA-F]{3,8}\b/.test(trimmed) && !trimmed.includes('var(')) {
          // Skip if it's defining a CSS variable
          if (/--\w+\s*:/.test(trimmed)) continue;

          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[CSS]** Hardcoded color value detected. Use CSS variables from `theme.css`.',
            suggestion: 'Check if a CSS variable already exists in theme.css. Create a new one only if equivalent doesn\'t exist.',
            severity: 'warning'
          });
        }

        // Flag hardcoded rgba/rgb
        if (/rgba?\s*\(\s*\d/.test(trimmed) && !trimmed.includes('var(')) {
          if (/--\w+\s*:/.test(trimmed)) continue;

          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[CSS]** Hardcoded color value. Use CSS variables from `theme.css`.',
            suggestion: 'Use `var(--color-name)` from theme.css instead of hardcoded values.',
            severity: 'warning'
          });
        }
      }
      return findings.slice(0, 10);
    }
  },

  {
    id: 'lh-no-direct-values-globalclasses',
    name: 'No direct values in globalClasses.css',
    severity: 'error',
    description: 'When adding CSS to globalClasses.css, use secondary CSS variables, not direct values.',
    category: 'css-styling',
    appliesTo: ['css'],
    check(file, additions) {
      if (!file.path.includes('globalClasses')) return [];

      const findings = [];
      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) continue;

        // Flag direct values (not CSS variables) in property declarations
        if (/:\s*(?!var\()(?!inherit|initial|unset|none|auto|0)[\w#]/.test(trimmed)) {
          // Skip CSS variable definitions
          if (/--\w+\s*:/.test(trimmed)) continue;

          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[CSS]** In `globalClasses.css`, use secondary CSS variables, not direct values.',
            suggestion: 'Replace direct values with `var(--secondary-variable-name)`.',
            severity: 'error'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'lh-dynamic-styling-classmap',
    name: 'Use class maps for dynamic styling',
    severity: 'warning',
    description: 'For dynamic styling, create class maps with all cases and apply them dynamically.',
    category: 'css-styling',
    appliesTo: ['svelte', 'typescript', 'javascript'],
    check(file, additions) {
      const findings = [];

      for (const line of additions) {
        const trimmed = line.content.trim();

        // Flag ternary in class attribute: class={condition ? 'a' : 'b'}
        if (/class\s*=\s*\{.*\?.*:/.test(trimmed)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[CSS]** For dynamic styling, create a class map object with all cases instead of inline ternaries.',
            suggestion: 'Define a class map: `const classMap = { active: "cls-active", inactive: "cls-inactive" }` and use `class={classMap[state]}`.',
            severity: 'warning'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'lh-expose-css-vars',
    name: 'Expose CSS variables for parent control',
    severity: 'info',
    description: 'Expose CSS variables with defaults (using secondary vars) for parent component styling control.',
    category: 'css-styling',
    appliesTo: ['svelte'],
    check(file, additions) {
      // This is more of a guideline than a flaggable rule
      // Only flag if component has hardcoded values that could be CSS vars
      return [];
    }
  },
];

// ─────────────────────────────────────────────────
// CODE ORGANIZATION RULES (24-28)
// ─────────────────────────────────────────────────

const codeOrgRules = [
  {
    id: 'lh-no-magic-strings',
    name: 'No magic strings',
    severity: 'warning',
    description: 'Do not use magic strings in code. Use constants, enums, or configuration objects.',
    category: 'code-organization',
    appliesTo: ['typescript', 'javascript'],
    check(file, additions) {
      const findings = [];
      // Flag repeated string literals that look like they should be constants
      const stringLiterals = {};

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('import')) continue;

        // Find string literals (not in imports, exports, or assignments)
        const matches = line.content.match(/['"]([a-zA-Z_-]{4,})['"]/g);
        if (matches) {
          for (const match of matches) {
            const str = match.slice(1, -1);
            // Skip common acceptable strings
            if (['true', 'false', 'null', 'undefined', 'click', 'submit', 'change', 'input', 'GET', 'POST', 'PUT', 'DELETE'].includes(str)) continue;
            if (!stringLiterals[str]) stringLiterals[str] = [];
            stringLiterals[str].push(line);
          }
        }
      }

      // Flag strings that appear 3+ times
      for (const [str, lines] of Object.entries(stringLiterals)) {
        if (lines.length >= 3) {
          findings.push({
            line: lines[0].lineNumber,
            content: lines[0].content,
            message: `**[Code Org]** String \`"${str}"\` appears ${lines.length} times. Extract to a constant.`,
            suggestion: `Define in \`constants.ts\`: \`export const ${str.toUpperCase().replace(/-/g, '_')} = "${str}"\``,
            severity: 'warning'
          });
        }
      }
      return findings.slice(0, 5);
    }
  },

  {
    id: 'lh-constants-location',
    name: 'Constants in proper files',
    severity: 'info',
    description: 'Define constants in appropriate files (e.g., constants.ts).',
    category: 'code-organization',
    appliesTo: ['typescript', 'javascript'],
    check(file, additions) {
      const findings = [];
      // Flag UPPER_CASE constants defined in non-constant files
      if (file.path.includes('constants')) return [];
      if (file.path.includes('config')) return [];

      let constantCount = 0;
      let firstConstant = null;

      for (const line of additions) {
        const trimmed = line.content.trim();
        // Match: const UPPER_CASE = ...
        if (/^(?:export\s+)?const\s+[A-Z][A-Z_0-9]{2,}\s*=/.test(trimmed)) {
          constantCount++;
          if (!firstConstant) firstConstant = line;
        }
      }

      if (constantCount >= 3 && firstConstant) {
        findings.push({
          line: firstConstant.lineNumber,
          content: firstConstant.content,
          message: `**[Code Org]** ${constantCount} constants defined in this file. Consider moving them to \`constants.ts\`.`,
          suggestion: 'Group constants in a dedicated `constants.ts` file for better organization.',
          severity: 'info'
        });
      }
      return findings;
    }
  },

  {
    id: 'lh-code-grouping-order',
    name: 'Code grouping & ordering',
    severity: 'warning',
    description: 'Follow ordering: type imports, regular imports, props, constants, helpers, state, reactive, functions, lifecycle.',
    category: 'code-organization',
    appliesTo: ['typescript', 'javascript', 'svelte'],
    check(file, additions) {
      const findings = [];

      // Track code sections in order
      const sections = [];
      const SECTION_ORDER = [
        'type-import',      // import type { ... }
        'regular-import',   // import { ... }
        'props',            // export let ...
        'constants',        // const UPPER = ...
        'helpers',          // pure functions
        'state',            // let variables
        'reactive',         // $: ...
        'functions',        // event handlers, business logic
        'lifecycle',        // onMount, etc.
      ];

      let lastSectionIndex = -1;
      let violationFound = false;

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed === '{' || trimmed === '}') continue;

        let currentSection = null;

        if (/^import\s+type\b/.test(trimmed)) currentSection = 'type-import';
        else if (/^import\s/.test(trimmed)) currentSection = 'regular-import';
        else if (/^export\s+let\b/.test(trimmed)) currentSection = 'props';
        else if (/^(?:export\s+)?const\s+[A-Z]/.test(trimmed)) currentSection = 'constants';
        else if (/^(?:export\s+)?let\s/.test(trimmed)) currentSection = 'state';
        else if (/^\$:\s/.test(trimmed)) currentSection = 'reactive';
        else if (/\bonMount\b|\bbeforeUpdate\b|\bafterUpdate\b|\bonDestroy\b/.test(trimmed)) currentSection = 'lifecycle';
        else if (/^(?:export\s+)?(?:async\s+)?function\b/.test(trimmed) || /^const\s+\w+\s*=\s*(?:async\s+)?\(/.test(trimmed)) currentSection = 'functions';

        if (currentSection) {
          const sectionIndex = SECTION_ORDER.indexOf(currentSection);
          if (sectionIndex !== -1 && sectionIndex < lastSectionIndex && !violationFound) {
            violationFound = true;
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: `**[Code Org]** Code ordering violation: \`${currentSection}\` found after \`${SECTION_ORDER[lastSectionIndex]}\`. Follow the standard ordering.`,
              suggestion: 'Order: type imports → regular imports → props → constants → helpers → state → reactive ($:) → functions → lifecycle hooks.',
              severity: 'warning'
            });
          }
          if (sectionIndex > lastSectionIndex) {
            lastSectionIndex = sectionIndex;
          }
        }
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// REACTIVE VARIABLES RULES (29-37)
// ─────────────────────────────────────────────────

const reactiveRules = [
  {
    id: 'lh-no-if-in-reactive',
    name: 'No if in reactive declarations',
    severity: 'error',
    description: 'Do not use if statements inside reactive declarations. Keep them simple and pure.',
    category: 'reactive-variables',
    appliesTo: ['svelte', 'javascript', 'typescript'],
    check(file, additions) {
      const findings = [];

      for (let i = 0; i < additions.length; i++) {
        const line = additions[i];
        const trimmed = line.content.trim();

        // Check for $: with if
        if (/^\$:\s/.test(trimmed)) {
          // Check current line and next few lines for if statement
          const blockLines = [trimmed];
          for (let j = i + 1; j < Math.min(i + 10, additions.length); j++) {
            const nextTrimmed = additions[j].content.trim();
            blockLines.push(nextTrimmed);
            if (nextTrimmed === '}' || nextTrimmed === '};') break;
          }

          const block = blockLines.join(' ');
          if (/\bif\s*\(/.test(block)) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: '**[Reactive]** Do not use `if` statements inside reactive declarations (`$:`). Keep reactive declarations simple and pure.',
              suggestion: 'Extract the conditional logic to a separate function and call it from the reactive declaration, or use a ternary expression.',
              severity: 'error'
            });
          }
        }
      }
      return findings;
    }
  },

  {
    id: 'lh-complex-reactive',
    name: 'Complex reactive declarations',
    severity: 'warning',
    description: 'Keep reactive declarations simple. Extract complex logic to separate functions.',
    category: 'reactive-variables',
    appliesTo: ['svelte', 'javascript', 'typescript'],
    check(file, additions) {
      const findings = [];

      for (let i = 0; i < additions.length; i++) {
        const line = additions[i];
        const trimmed = line.content.trim();

        if (/^\$:\s/.test(trimmed)) {
          // Check if reactive block spans multiple lines (complex)
          if (/^\$:\s*\{/.test(trimmed)) {
            // Multi-line reactive block - count lines
            let blockLines = 0;
            for (let j = i; j < additions.length; j++) {
              blockLines++;
              if (additions[j].content.trim() === '}') break;
            }

            if (blockLines > 5) {
              findings.push({
                line: line.lineNumber,
                content: line.content,
                message: `**[Reactive]** Reactive declaration spans ${blockLines} lines. Extract complex logic to a separate function.`,
                suggestion: 'Create a helper function and call it: `$: result = computeResult(dep1, dep2)`.',
                severity: 'warning'
              });
            }
          }
        }
      }
      return findings;
    }
  },

  {
    id: 'lh-unnecessary-reactive',
    name: 'Unnecessary reactive declaration',
    severity: 'info',
    description: 'Avoid reactive variables for simple one-time calculations or when no reactive dependencies exist.',
    category: 'reactive-variables',
    appliesTo: ['svelte', 'javascript', 'typescript'],
    check(file, additions) {
      const findings = [];

      for (const line of additions) {
        const trimmed = line.content.trim();

        // Flag: $: x = literal (no reactive dependency)
        if (/^\$:\s+\w+\s*=\s*['"\d]/.test(trimmed)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[Reactive]** Reactive declaration with a constant value. Use a regular `const` instead.',
            suggestion: 'Use `const` for static values. Only use `$:` when the value depends on other reactive state.',
            severity: 'info'
          });
        }
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// COMPONENT DESIGN RULES (38-40)
// ─────────────────────────────────────────────────

const componentDesignRules = [
  {
    id: 'lh-component-structure',
    name: 'Component file structure',
    severity: 'info',
    description: 'Components should follow the standard file structure: +page, +server, utils.ts, properties.ts, constants.ts.',
    category: 'component-design',
    appliesTo: ['svelte', 'typescript'],
    check(file, additions) {
      // This is more of a directory-level check
      // Flag if a single Svelte file is getting too large
      const findings = [];

      if (file.path.endsWith('.svelte') && additions.length > 200) {
        findings.push({
          line: 1,
          content: `${additions.length} lines added`,
          message: `**[Component]** Large component (${additions.length} new lines). Consider splitting into separate files.`,
          suggestion: 'Use the standard structure: `+page.svelte`, `+server.ts`, `utils.ts`, `properties.ts`, `constants.ts`.',
          severity: 'info'
        });
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// SECURITY & CODE QUALITY RULES (41-46)
// ─────────────────────────────────────────────────

const securityQualityRules = [
  {
    id: 'lh-no-direct-html',
    name: 'No direct HTML injection',
    severity: 'error',
    description: 'Do not inject HTML directly via code. Use framework-safe rendering methods.',
    category: 'security-quality',
    appliesTo: ['svelte', 'javascript', 'typescript'],
    check(file, additions) {
      const findings = [];

      for (const line of additions) {
        const trimmed = line.content.trim();

        // Flag: {@html ...} in Svelte
        if (/\{@html\s/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[Security]** Do not use `{@html}` for direct HTML injection. Use framework-safe rendering methods.',
            suggestion: 'Use Svelte components and template markup instead of raw HTML injection.',
            severity: 'error'
          });
        }

        // Flag: innerHTML / outerHTML
        if (/\.(innerHTML|outerHTML)\s*=/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '**[Security]** Do not use `innerHTML`. Use framework-safe rendering methods.',
            suggestion: 'Use Svelte template syntax instead of direct DOM manipulation.',
            severity: 'error'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'lh-no-direct-media-tags',
    name: 'No direct media tags',
    severity: 'warning',
    description: 'Do not use direct media tags (<img>, <svg>). Use defined components.',
    category: 'security-quality',
    appliesTo: ['svelte', 'html'],
    check(file, additions) {
      const findings = [];
      const patterns = [
        { regex: /<img\s/, label: '<img>' },
        { regex: /<svg[\s>]/, label: '<svg>' },
        { regex: /<video\s/, label: '<video>' },
        { regex: /<audio\s/, label: '<audio>' },
      ];

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('<!--')) continue;

        for (const { regex, label } of patterns) {
          if (regex.test(line.content)) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: `**[Security]** Do not use direct \`${label}\` tag. Use the appropriate defined media component.`,
              suggestion: 'Use the project\'s media components instead of raw HTML media tags. Download files properly.',
              severity: 'warning'
            });
            break;
          }
        }
      }
      return findings;
    }
  },

  {
    id: 'lh-use-logdata',
    name: 'Use logData() instead of console.log',
    severity: 'error',
    description: 'Use logData() or equivalent logging functions from the codebase, not console.log.',
    category: 'security-quality',
    appliesTo: ['typescript', 'javascript', 'svelte'],
    check(file, additions) {
      const findings = [];
      const pattern = /\bconsole\.(log|debug|info|warn|error|trace|dir|table)\s*\(/;

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

        if (pattern.test(line.content)) {
          const match = line.content.match(/console\.(\w+)/);
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: `**[Quality]** Do not use \`console.${match[1]}()\`. Use \`logData()\` or the codebase's logging function.`,
            suggestion: 'Replace with `logData()` or the project\'s established logging utility.',
            severity: 'error'
          });
        }
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// PRODUCTION-GRADE CODE RULES (47-52)
// ─────────────────────────────────────────────────

const productionGradeRules = [
  {
    id: 'lh-no-any',
    name: 'No any type',
    severity: 'error',
    description: 'Use proper types throughout the codebase. Never use `any`.',
    category: 'production-grade',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      const patterns = [
        /:\s*any\b/,
        /as\s+any\b/,
        /<any>/,
      ];

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

        for (const pattern of patterns) {
          if (pattern.test(line.content)) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: '**[Production]** Do not use `any` type. Use proper types throughout the codebase.',
              suggestion: 'Define a proper type, use `unknown`, or use generated types from YAML schemas.',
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
    id: 'lh-self-documenting-code',
    name: 'Self-documenting code',
    severity: 'warning',
    description: 'Write self-documenting code with clear intent and readability.',
    category: 'production-grade',
    appliesTo: ['typescript', 'javascript'],
    check(file, additions) {
      const findings = [];

      for (const line of additions) {
        const trimmed = line.content.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

        // Flag extremely short variable names (single letter except i, j, k, e, _)
        if (/\b(?:const|let|var)\s+([a-df-hm-z])\s*[=:]/i.test(trimmed)) {
          const match = trimmed.match(/(?:const|let|var)\s+([a-df-hm-z])\s*[=:]/i);
          if (match && !['e', '_', 'x', 'y'].includes(match[1])) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: `**[Production]** Avoid single-letter variable name \`${match[1]}\`. Use descriptive names for self-documenting code.`,
              suggestion: 'Use meaningful variable names that convey intent.',
              severity: 'warning'
            });
          }
        }
      }
      return findings.slice(0, 5);
    }
  },
];

// ─────────────────────────────────────────────────
// IMPORT ORGANIZATION RULES
// ─────────────────────────────────────────────────

const importOrgRules = [
  {
    id: 'lh-import-order',
    name: 'Import ordering',
    severity: 'warning',
    description: 'Follow import ordering: type imports → Svelte core → SvelteKit → External libs → Internal components → Types → Utilities → Services → Stores.',
    category: 'import-organization',
    appliesTo: ['typescript', 'javascript', 'svelte'],
    check(file, additions) {
      const findings = [];

      const IMPORT_PRIORITY = {
        'type-import': 0,
        'svelte-core': 1,
        'sveltekit': 2,
        'external-lib': 3,
        'internal-component': 4,
        'component-props': 5,
        'generated-types': 6,
        'utilities': 7,
        'services': 8,
        'stores': 9,
        'other': 10,
      };

      function classifyImport(line) {
        if (/^import\s+type\b/.test(line)) return 'type-import';
        if (/from\s+['"]svelte['"]/.test(line) || /from\s+['"]svelte\//.test(line)) return 'svelte-core';
        if (/from\s+['"]\$app\//.test(line)) return 'sveltekit';
        if (/from\s+['"][@a-z]/.test(line) && !/from\s+['"]\$/.test(line)) return 'external-lib';
        if (/from\s+['"]\$components\//.test(line)) return 'internal-component';
        if (/from\s+['"]\$generated\//.test(line)) return 'generated-types';
        if (/from\s+['"]\$utils\//.test(line)) return 'utilities';
        if (/from\s+['"]\$services\//.test(line)) return 'services';
        if (/from\s+['"]\$stores\//.test(line)) return 'stores';
        return 'other';
      }

      let lastPriority = -1;
      let lastCategory = null;
      let importLines = additions.filter(l => l.content.trim().startsWith('import'));

      for (const line of importLines) {
        const category = classifyImport(line.content.trim());
        const priority = IMPORT_PRIORITY[category] ?? 10;

        if (priority < lastPriority) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: `**[Import Org]** Import ordering violation: \`${category}\` import found after \`${lastCategory}\` import.`,
            suggestion: 'Order: type imports → Svelte core → SvelteKit → External libs → Internal components → Generated types → Utilities → Services → Stores.',
            severity: 'warning'
          });
          break; // Only report first violation
        }

        lastPriority = priority;
        lastCategory = category;
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// IN-REPO COMPONENT MIGRATION RULES
// (patterns from BZ-2002, BZ-2003 migration efforts)
// ─────────────────────────────────────────────────

const inRepoComponentRules = [
  {
    id: 'lh-use-in-repo-button',
    name: 'Use in-repo Button instead of @juspay/svelte-ui-components Button',
    severity: 'warning',
    description: 'Import Button from `$components/Button/Button.svelte` not from `@juspay/svelte-ui-components`. Migration ongoing per BZ-2002.',
    category: 'in-repo-components',
    appliesTo: ['svelte', 'typescript'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        if (/import\s*\{[^}]*\bButton\b[^}]*\}\s*from\s*['"]@juspay\/svelte-ui-components['"]/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🟡 **[In-Repo Components]** Importing `Button` from `@juspay/svelte-ui-components`. Use the in-repo component instead.',
            suggestion: "Replace with:\n```typescript\nimport Button from '$components/Button/Button.svelte';\n```",
            severity: 'warning'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'lh-use-in-repo-input',
    name: 'Use in-repo InputField instead of @juspay/svelte-ui-components Input',
    severity: 'warning',
    description: 'Import InputField from `$components/InputField/InputField.svelte` not from `@juspay/svelte-ui-components`. Migration ongoing per BZ-2002.',
    category: 'in-repo-components',
    appliesTo: ['svelte', 'typescript'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        if (/import\s*\{[^}]*\bInput\b[^}]*\}\s*from\s*['"]@juspay\/svelte-ui-components['"]/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🟡 **[In-Repo Components]** Importing `Input` from `@juspay/svelte-ui-components`. Use the in-repo component instead.',
            suggestion: "Replace with:\n```typescript\nimport InputField from '$components/InputField/InputField.svelte';\n```",
            severity: 'warning'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'lh-use-in-repo-dropdown',
    name: 'Use in-repo Dropdown instead of @juspay/svelte-ui-components Select',
    severity: 'warning',
    description: 'Import Dropdown from `$components/Dropdown/Dropdown.svelte` not Select from `@juspay/svelte-ui-components`. Migration ongoing per BZ-2002.',
    category: 'in-repo-components',
    appliesTo: ['svelte', 'typescript'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        if (/import\s*\{[^}]*\bSelect\b[^}]*\}\s*from\s*['"]@juspay\/svelte-ui-components['"]/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🟡 **[In-Repo Components]** Importing `Select` from `@juspay/svelte-ui-components`. Use the in-repo `Dropdown` component instead.',
            suggestion: "Replace with:\n```typescript\nimport Dropdown from '$components/Dropdown/Dropdown.svelte';\n```\nAnd update event handlers: use `on:select` event with `mapLegacySelectPropsToDropdownProps` adapter.",
            severity: 'warning'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'lh-css-overrides-in-global-classes',
    name: 'CSS variable overrides for UI components must go in globalClasses.css',
    severity: 'error',
    description: 'CSS custom property overrides targeting @juspay/svelte-ui-components must be centralized in `static/style/globalClasses.css`, not inline <style> blocks.',
    category: 'css-styling',
    appliesTo: ['svelte', 'css'],
    check(file, additions) {
      const findings = [];
      // Only flag in .svelte files with inline <style> blocks
      if (!file.path.endsWith('.svelte')) return [];

      for (const line of additions) {
        // CSS var overrides that look like component token overrides
        if (/--jp-|--breeze-|--ds-/.test(line.content) && /:\s*[^;{]+;/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🔴 **[CSS Centralization]** CSS variable override for design system token found in component `<style>` block. Must be in `static/style/globalClasses.css`.',
            suggestion: 'Move this override to `static/style/globalClasses.css` and apply the class to the component wrapper. See BZ-1386 migration pattern.',
            severity: 'error'
          });
        }
      }
      return findings;
    }
  },

  {
    id: 'lh-component-telemetry-logdata',
    name: 'Interactive components should log events with logData',
    severity: 'info',
    description: 'User interactions in components (clicks, input changes, dropdown selects) should emit telemetry via logData from $services/client/telemetry/instrumentation.',
    category: 'telemetry',
    appliesTo: ['svelte', 'typescript'],
    check(file, additions) {
      const findings = [];
      // Check if file adds event handlers but no logData calls
      const hasEventHandlers = additions.some(l =>
        /on:(click|change|input|select)\s*=/.test(l.content) ||
        /dispatch\(/.test(l.content)
      );
      const hasLogData = additions.some(l => /logData\(/.test(l.content));

      if (hasEventHandlers && !hasLogData && additions.length > 20) {
        findings.push({
          line: additions[0].lineNumber,
          content: additions[0].content,
          message: '🔵 **[Telemetry]** Component adds event handlers but no `logData` telemetry calls. Consider logging key interactions.',
          suggestion: "Import and use:\n```typescript\nimport { logData } from '$services/client/telemetry/instrumentation';\nimport { SeverityNumber } from '@opentelemetry/api-logs';\n// then: logData(componentIdentifier, 'eventName', SeverityNumber.DEBUG, { ...payload });\n```",
          severity: 'info'
        });
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// DATA FORMATTING RULES
// (patterns from BZ-1653 analytics enhancement)
// ─────────────────────────────────────────────────

const dataFormattingRules = [
  {
    id: 'lh-use-formatNumberWithCommas',
    name: 'Use formatNumberWithCommas for displaying raw numbers',
    severity: 'warning',
    description: 'Raw numeric values displayed without formatting should use `formatNumberWithCommas` from `$utils/client` to apply en-IN locale formatting.',
    category: 'data-formatting',
    appliesTo: ['svelte', 'typescript'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        // Template expressions rendering numbers without formatting: {someCount} or {value} (not in attributes)
        if (/\{[a-z][a-zA-Z]*(Count|Total|Num|Amount|Value|Size|Length)\}/.test(line.content) &&
            !/formatNumber|formatCurrency|toFixed|toLocaleString/.test(line.content) &&
            !line.content.trim().startsWith('//')) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🟡 **[Formatting]** Raw numeric value rendered without formatting. Use `formatNumberWithCommas` from `$utils/client` for consistent en-IN locale display.',
            suggestion: "Import and use:\n```typescript\nimport { formatNumberWithCommas } from '$utils/client';\n// then: {formatNumberWithCommas(someCount)}\n```",
            severity: 'warning'
          });
        }
      }
      return findings.slice(0, 3);
    }
  },

  {
    id: 'lh-number-locale-en-IN',
    name: 'Number formatting utilities must use en-IN locale',
    severity: 'warning',
    description: 'Any toLocaleString() or Intl.NumberFormat() calls for user-facing numbers must use `en-IN` locale to match Indian number formatting standards.',
    category: 'data-formatting',
    appliesTo: ['typescript', 'svelte'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        if (/toLocaleString\(/.test(line.content) && !/en-IN/.test(line.content) && !line.content.trim().startsWith('//')) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🟡 **[Formatting]** `toLocaleString()` called without `en-IN` locale. Use `en-IN` for consistent Indian number formatting.',
            suggestion: "Use:\n```typescript\nvalue.toLocaleString('en-IN')\n// or: new Intl.NumberFormat('en-IN').format(value)\n```",
            severity: 'warning'
          });
        }
        if (/new Intl\.NumberFormat\(/.test(line.content) && !/en-IN/.test(line.content) && !line.content.trim().startsWith('//')) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🟡 **[Formatting]** `Intl.NumberFormat` without `en-IN` locale. Lighthouse uses Indian locale for all user-facing numbers.',
            suggestion: "Use:\n```typescript\nnew Intl.NumberFormat('en-IN').format(value)\n```",
            severity: 'warning'
          });
        }
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// SESSION / STATE MANAGEMENT RULES
// (patterns from BZ-1978 caching issues)
// ─────────────────────────────────────────────────

const sessionStateRules = [
  {
    id: 'lh-clear-provider-state-on-disconnect',
    name: 'Clear provider-specific state when disconnecting a data source',
    severity: 'warning',
    description: 'When disconnecting a provider (e.g. Shopify), clear all provider-specific session fields and chat history to prevent stale state.',
    category: 'session-state',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      if (!file.path.includes('data-source') && !file.path.includes('disconnect')) return [];

      const hasDisconnect = additions.some(l => /disconnect|removeConnected/.test(l.content));
      const clearsState = additions.some(l => /clearHistory|updateShopify|updateAvailable/.test(l.content));

      if (hasDisconnect && !clearsState) {
        findings.push({
          line: additions[0].lineNumber,
          content: additions[0].content,
          message: '🟡 **[Session State]** Provider disconnect detected without clearing provider-specific session state. Stale tool results can leak into new conversations.',
          suggestion: 'After disconnecting, clear provider state and chat history:\n```typescript\nupdateShopifyConnectedShop(null);\nchatStore.clearHistory();\nawait updateIntegrations();\n```',
          severity: 'warning'
        });
      }
      return findings;
    }
  },

  {
    id: 'lh-session-integration-check',
    name: 'Session instances must be evicted when platform integrations change',
    severity: 'info',
    description: 'When creating/updating AI session instances, detect platformIntegrations changes and evict stale sessions to ensure correct tool re-registration.',
    category: 'session-state',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      if (!file.path.includes('sessionInstance') && !file.path.includes('SessionInstance')) return [];

      const updatesSession = additions.some(l => /sessionInstances\.set|updateSession/.test(l.content));
      const checksIntegrations = additions.some(l => /platformIntegrations|integrationsChanged/.test(l.content));

      if (updatesSession && !checksIntegrations) {
        findings.push({
          line: additions[0].lineNumber,
          content: additions[0].content,
          message: '🔵 **[Session State]** Session instance updated without checking for `platformIntegrations` changes. Stale tool registrations persist when users connect/disconnect data sources.',
          suggestion: 'Before updating, check if integrations changed:\n```typescript\nconst integrationsChanged = currentIntegrations.some(i => !cachedIntegrations.includes(i));\nif (integrationsChanged) { sessionInstances.delete(conversationId); }\n```',
          severity: 'info'
        });
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// COMBINE ALL RULES
// ─────────────────────────────────────────────────

const rules = [
  ...typeSystemRules,
  ...nullSafetyRules,
  ...cssStylingRules,
  ...codeOrgRules,
  ...reactiveRules,
  ...componentDesignRules,
  ...securityQualityRules,
  ...productionGradeRules,
  ...importOrgRules,
  ...inRepoComponentRules,
  ...dataFormattingRules,
  ...sessionStateRules,
];

/**
 * Check if a rule applies to a given file language
 */
function ruleApplies(rule, fileLanguage, filePath) {
  if (!rule.appliesTo) return true;

  // Svelte files need special handling
  if (filePath.endsWith('.svelte')) {
    return rule.appliesTo.includes('svelte') ||
           rule.appliesTo.includes('typescript') ||
           rule.appliesTo.includes('javascript');
  }

  return rule.appliesTo.includes(fileLanguage);
}

module.exports = {
  description,
  categories,
  rules,
  ruleApplies,

  /**
   * Configuration overrides for lighthouse
   */
  config: {
    severity: 'warning',
    ignorePatterns: [
      '*.min.js', '*.min.css', '*.map', '*.snap',
      '*.png', '*.jpg', '*.gif', '*.svg', '*.ico',
      '*.woff', '*.woff2', '*.ttf', '*.eot',
      'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml',
      'dist/**', 'build/**', 'node_modules/**', '.git/**',
      '.svelte-kit/**', 'coverage/**', '__snapshots__/**',
      '$generated/**',
    ]
  }
};
