# 🔍 Autoreview

> **AI-powered PR code reviewer** — multi-VCS, multi-AI, real-time web dashboard and CLI.

Autoreview checks out a branch locally, diffs it against the base, runs static analysis rules, then sends the diff to an AI model for a human-quality review. Comments use real PR vocabulary (`nit:`, `blocker:`, `suggestion:`, etc.) and can be pushed directly back to Bitbucket / GitHub / GitLab.

---

## ✨ Features

- **Multi-AI support** — GitHub Copilot CLI, Juspay Grid AI (14 models), OpenAI, MiniMax
- **Switch model at runtime** — provider + model dropdowns in the UI, no restart needed
- **Multi-VCS** — Bitbucket Server, Bitbucket Cloud, GitHub, GitHub Enterprise, GitLab, GitLab self-hosted
- **Auto-detects VCS** from `git remote` — zero config for most repos
- **Real-time progress** — SSE streaming shows live step-by-step status
- **Cancel / re-run** — cancel in-flight reviews, re-queue at any time
- **Push to PR** — select individual comments and push inline to the PR with one click
- **Built-in static rules** — security, code quality, best practices (language-aware)
- **Repo-specific rules** — deep custom rule sets for `vayu` (Haskell), `lighthouse` (Svelte/TS), `nimble` (TypeScript)
- **Human-style review prefixes** — `nit:` `blocker:` `suggestion:` `consider:` `question:` `FYI:` `praise:`
- **Web UI + CLI** — browser dashboard or terminal workflow

---

## 🖥️ Screenshots

| Web Dashboard | Comment Badges |
|---|---|
| Live SSE progress, file-grouped comments, push-to-PR | Colored `nit` / `blocker` / `suggestion` prefix badges per comment |

---

## 🚀 Quick Start

### Prerequisites

- **Node.js** ≥ 18
- Git repos cloned locally
- At least one AI provider configured (see [Configuration](#configuration))

### Install

```bash
git clone https://github.com/your-org/autoreview.git
cd autoreview
npm install
```

### Set up environment

```bash
cp .env.example .env   # or create .env manually
```

```env
# Required for Juspay Grid AI
JUSPAY_API_KEY=sk-...

# Required for GitHub / GitHub Enterprise
GITHUB_TOKEN=ghp_...

# Required for Bitbucket
BITBUCKET_TOKEN=BBDC-...

# Required for GitLab
GITLAB_TOKEN=glpat-...

# Required for OpenAI
OPENAI_API_KEY=sk-...
```

> **GitHub Copilot**: no token needed — uses your existing `gh auth login` session.

### Start the web UI

```bash
npm start
# → http://localhost:3847
```

### Or use the CLI

```bash
npm run review -- review -r lighthouse -b BZ-1653-analytics-page-enhancement
npm run review -- review -r vayu -b BZ-1984-remove-unused-imports --base beta
npm run review -- review -r nimble -b BZ-1263-include-user-details --json -o report.json
```

---

## 🌐 Web UI

Open `http://localhost:3847` in your browser.

1. **Select a repository** from the dropdown (auto-loaded from `reposDirectory`)
2. **Enter a branch name** to review
3. **Pick AI provider + model** from the header dropdowns
4. Click **Review** — live progress appears via SSE
5. Browse comments grouped by file, with colored prefix badges
6. **Check individual comments** and click **Push to PR** to post inline

### Provider / Model switching

The provider and model dropdowns in the header change the AI used for the *next* review — no server restart required.

---

## ⌨️ CLI Reference

```bash
autoreview review [options]

Options:
  -r, --repo <name>        Repository folder name (required)
  -b, --branch <name>      Branch to review (required)
  --base <branch>          Base branch to diff against (default: auto-detect)
  --repos-dir <path>       Path to repos directory
  --severity <level>       Minimum severity: error | warning | info
  -o, --output <path>      Save report to file
  --json                   Output JSON instead of Markdown
  --no-terminal            Suppress terminal summary
```

**Examples:**

```bash
# Basic review
autoreview review -r my-repo -b feature/my-feature

# Review against a specific base, save to file
autoreview review -r vayu -b BZ-1984-fix --base beta -o report.md

# JSON output for CI integration
autoreview review -r lighthouse -b BZ-1653 --json -o review.json

# Only show errors
autoreview review -r nimble -b fix/callback --severity error
```

**Other commands:**

```bash
autoreview list-rules           # List all active rules
autoreview list-repos           # List available repositories
autoreview list-repo-rules      # List repo-specific rulesets
```

---

## ⚙️ Configuration

### `config.json`

```jsonc
{
  "reposDirectory": "~/Desktop/Repository",  // where your repos live
  "defaultBaseBranch": "auto",               // "auto" = detect from git
  "severity": "warning",                     // minimum severity to report
  "maxIssuesPerFile": 15,
  "maxTotalIssues": 100,

  "ai": {
    "provider": "juspay",                    // copilot | juspay | minimax | openai
    "providers": { ... }
  },

  "vcs": {
    "provider": "auto",                      // auto-detects from git remote
    "providers": { ... }
  }
}
```

### `.reviewrc.json` (optional, per-project override)

Place in your project root to override global settings:

```jsonc
{
  "reposDirectory": "~/repos",
  "defaultBaseBranch": "main",
  "severity": "error",
  "enabledRulesets": ["security", "code-quality"]
}
```

---

## 🤖 AI Providers

| Provider | Auth | Models |
|---|---|---|
| **GitHub Copilot** | `gh auth login` (no token) | Claude Sonnet 4.6, Claude Opus 4.6, GPT-4.1, o3, o4-mini, Gemini 2.5 Pro/Flash |
| **Juspay Grid AI** | `JUSPAY_API_KEY` | 14 models incl. Kimi K2.5, GLM-5, MiniMax M2, Claude 4.x, Gemini 3.x |
| **OpenAI** | `OPENAI_API_KEY` | GPT-4o, GPT-4.1, o3, o4-mini |
| **MiniMax** | `MINIMAX_API_KEY` | MiniMax-Text-01, ABAB 6.5s |

### Review comment style

All AI providers are instructed to write like a real teammate, using standard PR prefixes:

| Prefix | Meaning |
|---|---|
| `blocker:` | Must fix before merge — bug, security issue, crash risk |
| `suggestion:` | Clear improvement, not blocking |
| `consider:` | Alternative approach worth thinking about |
| `nit:` | Tiny style/naming thing, optional |
| `question:` | Asking for intent or context |
| `FYI:` | Heads up, no action needed |
| `praise:` | Something done well |

---

## 🔒 Version Control Providers

| Provider | Auto-detect pattern | Push inline comments |
|---|---|---|
| Bitbucket Server | `bitbucket.` in remote URL | ✅ |
| Bitbucket Cloud | `atlassian.net` in remote URL | ✅ |
| GitHub | `github.com` in remote URL | ✅ |
| GitHub Enterprise | custom `baseUrl` | ✅ |
| GitLab | `gitlab.com` in remote URL | ✅ |
| GitLab self-hosted | custom `baseUrl` | ✅ |

Set `vcs.provider: "auto"` (default) and Autoreview will detect the provider from your git remote URL automatically.

---

## 📏 Built-in Rules

### Generic rulesets (all repos)

| Ruleset | Rules | Languages |
|---|---|---|
| `security` | No `eval()`, no hardcoded secrets, SQL injection patterns, unsafe `innerHTML`, insecure URLs | JS, TS, Python, Java, Go, SQL, HTML |
| `code-quality` | Long functions, duplicate code, complex conditions, TODO/FIXME comments | JS, TS, Python, Java, Go, Haskell |
| `best-practices` | Console.log left in, magic numbers, deep nesting, missing error handling | JS, TS |

### Repo-specific rulesets

#### `vayu` — Haskell layered architecture (37 rules)

Layer boundary enforcement, Either combinators, Redis caching patterns, telemetry, Haskell style:

- No cross-layer imports (External → Internal → Product)
- Use `throwOnLeft400` / `throwOnLeftErr400` combinators
- Extract repeated config lens access to `FlowMonad` helpers
- Named Redis cache key functions, named TTL constants
- Prefer `where` clause for pure local bindings
- Prefer `<$>` / `<&>` over `do { x <- action; pure f x }`

#### `lighthouse` — Svelte/SvelteKit + TypeScript (36 rules)

In-repo component migration, CSS centralization, data formatting, session state:

- Use in-repo `Button` / `InputField` / `Dropdown` over `@juspay/svelte-ui-components`
- CSS variable overrides must go in `static/style/globalClasses.css`
- Use `formatNumberWithCommas` from `$utils/client` for `en-IN` locale
- Session instances must be evicted when platform integrations change
- No `interface` — use `type` exclusively
- Null-safe: optional chaining, no `as any`

#### `nimble` — TypeScript checkout SDK (18 rules)

Type decoder patterns, feature flags, SDK callbacks, Playwright tests:

- Every exported type must have a `decode*` function
- Always guard with `isJSON(rawInput)` in decode functions
- New feature flags must be added to both `GlobalConfig` and `ShopConfiguration`
- SDK callback events must forward all constructed payload fields
- Playwright tests must use project fixtures (`testOnLogin`, `testWithNetworkMocks`)
- No `any` — use `unknown` + type narrowing

---

## 📁 Project Structure

```
autoreview/
├── src/
│   ├── server.js          # Express server — REST API + SSE + queue
│   ├── cli.js             # Commander CLI entry point
│   ├── reviewer.js        # Core review orchestrator
│   ├── config.js          # Config loader (config.json + .reviewrc.json)
│   ├── diff-parser.js     # Git diff → structured file/line objects
│   ├── git-ops.js         # Git operations (checkout, diff, stash)
│   ├── formatter.js       # Markdown + terminal report formatter
│   ├── ai/
│   │   ├── index.js       # AI provider factory
│   │   ├── prompt.js      # Prompt builder + JSON response parser
│   │   ├── copilot.js     # GitHub Copilot CLI provider
│   │   ├── juspay.js      # Juspay Grid AI provider
│   │   ├── openai.js      # OpenAI provider
│   │   └── minimax.js     # MiniMax provider
│   ├── vcs/
│   │   ├── index.js       # VCS provider factory + auto-detect
│   │   ├── bitbucket.js   # Bitbucket Server + Cloud
│   │   ├── github.js      # GitHub + GitHub Enterprise
│   │   └── gitlab.js      # GitLab + self-hosted
│   ├── rules/
│   │   ├── index.js       # Generic rule loader
│   │   ├── security.js    # Security rules
│   │   ├── code-quality.js
│   │   └── best-practices.js
│   └── repo-rules/
│       ├── index.js       # Repo-specific rule loader + REPO_RULE_MAP
│       ├── vayu.js        # Haskell rules (37 rules, 11 categories)
│       ├── lighthouse.js  # Svelte/TS rules (36 rules, 13 categories)
│       └── nimble.js      # TypeScript SDK rules (18 rules, 7 categories)
├── public/
│   ├── index.html         # Web UI
│   ├── app.js             # Frontend JS (vanilla, no framework)
│   └── styles.css         # Dark theme styles
├── config.json            # Main configuration
├── .reviewrc.json         # Local overrides (gitignored)
├── .env                   # Secrets (gitignored)
└── package.json
```

---

## 🔌 REST API

The web server (`npm start`) exposes these endpoints:

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/repos` | List available repositories |
| `GET` | `/api/providers` | List AI providers + models |
| `PATCH` | `/api/config` | Switch AI provider or model at runtime |
| `POST` | `/api/queue` | Queue a new review job |
| `GET` | `/api/queue` | List all jobs |
| `GET` | `/api/queue/:id` | Get job status + results |
| `GET` | `/api/queue/:id/progress` | SSE stream — live progress events |
| `DELETE` | `/api/queue/:id` | Cancel a running job |
| `POST` | `/api/push-comments` | Push selected comments to VCS |
| `GET` | `/api/rules` | List all active rules |

### SSE events (progress stream)

```
event: progress   → { id, status, step, totalSteps, progress, percentage }
event: complete   → { id, status }
event: error      → { id, error }
```

---

## 🧩 Adding a New Repo Ruleset

1. Create `src/repo-rules/my-repo.js` following the existing structure:

```js
const description = 'My Repo — brief description';
const categories = ['my-category'];

const myRules = [
  {
    id: 'my-repo-rule-id',
    name: 'Human-readable rule name',
    severity: 'warning',          // error | warning | info
    description: 'What this checks',
    category: 'my-category',
    appliesTo: ['typescript'],    // file languages this applies to
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        if (/bad-pattern/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🟡 **[Category]** Explanation of the problem.',
            suggestion: 'How to fix it.',
            severity: 'warning'
          });
        }
      }
      return findings;
    }
  }
];

const rules = [...myRules];

function ruleApplies(rule, fileLanguage, filePath) {
  if (!rule.appliesTo) return true;
  return rule.appliesTo.includes(fileLanguage);
}

module.exports = { description, categories, rules, ruleApplies, config: {} };
```

2. Register it in `src/repo-rules/index.js`:

```js
const REPO_RULE_MAP = {
  'lighthouse': 'lighthouse',
  'vayu': 'vayu',
  'nimble': 'nimble',
  'my-repo': 'my-repo',   // ← add this
};
```

---

## 🧩 Adding a New AI Provider

1. Create `src/ai/my-provider.js`:

```js
'use strict';
const { buildReviewPrompt, parseAIResponse } = require('./prompt');

async function reviewCode({ repoName, branchName, diffContent, providerConfig }) {
  const { systemPrompt, userPrompt } = buildReviewPrompt(repoName, branchName, diffContent);
  // ... call your API ...
  return parseAIResponse(responseText);
}

module.exports = { reviewCode };
```

2. Register in `src/ai/index.js`:

```js
const PROVIDERS = {
  copilot: './copilot',
  juspay:  './juspay',
  openai:  './openai',
  minimax: './minimax',
  'my-provider': './my-provider',  // ← add this
};
```

3. Add config in `config.json` under `ai.providers.my-provider`.

---

## 🛡️ Security Notes

- Tokens are loaded from `.env` only — never hardcoded
- `.env` and `.reviewrc.json` should be in `.gitignore`
- The server binds to `localhost:3847` by default — not exposed externally
- All user-supplied inputs (repo name, branch) are used only for local git operations

---

## 📝 License

MIT
