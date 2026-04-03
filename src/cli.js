#!/usr/bin/env node

require('dotenv').config();

const { Command } = require('commander');
const path = require('path');
const fs = require('fs');
const { loadConfig, expandHome } = require('./config');
const { reviewBranch } = require('./reviewer');
const { formatMarkdownReport, printTerminalSummary, formatJSON } = require('./formatter');
const { getRepoPath } = require('./git-ops');
const { listRules } = require('./rules');
const { loadRepoRules, listRepoRules } = require('./repo-rules');

const program = new Command();

program
  .name('autoreview')
  .description('🔍 Local git-based code review tool — checkout, diff, analyze, report')
  .version('1.0.0');

program
  .command('review')
  .description('Review a branch against the base branch')
  .requiredOption('-r, --repo <name>', 'Repository folder name')
  .requiredOption('-b, --branch <name>', 'Branch to review')
  .option('--base <branch>', 'Base branch to diff against (default: auto-detect)', 'auto')
  .option('--repos-dir <path>', 'Path to repos directory', null)
  .option('--severity <level>', 'Minimum severity: error, warning, info', null)
  .option('-o, --output <path>', 'Output file path', null)
  .option('--json', 'Output as JSON instead of markdown', false)
  .option('--no-terminal', 'Suppress terminal summary output', false)
  .action(async (options) => {
    try {
      // Load config
      const configOverrides = {};
      if (options.reposDir) configOverrides.reposDirectory = options.reposDir;
      if (options.severity) configOverrides.severity = options.severity;

      const config = loadConfig(configOverrides);

      // Resolve repo path
      const repoPath = getRepoPath(config.reposDirectory, options.repo);

      console.log('');
      console.log('🔍 Starting code review...');
      console.log('');

      // Run the review
      const result = await reviewBranch({
        repoPath,
        repoName: options.repo,
        branch: options.branch,
        baseBranch: options.base,
        config
      });

      // Print terminal summary
      if (options.terminal !== false) {
        printTerminalSummary(result);
      }

      // Generate and save report
      const outputPath = options.output ||
        path.join(process.cwd(), `review-report.${options.json ? 'json' : 'md'}`);

      const report = options.json
        ? formatJSON(result)
        : formatMarkdownReport(result);

      fs.writeFileSync(outputPath, report, 'utf-8');
      console.log(`📄 Full report saved to: ${outputPath}`);
      console.log('');

      // Exit with error code if errors found
      if (result.stats.errors > 0) {
        process.exit(1);
      }

    } catch (err) {
      console.error('');
      console.error(`❌ Error: ${err.message}`);
      console.error('');
      if (process.env.DEBUG) {
        console.error(err.stack);
      }
      process.exit(2);
    }
  });

program
  .command('list-rules')
  .description('List all available review rules (generic + repo-specific)')
  .option('-r, --repo <name>', 'Show rules for a specific repository')
  .action((options) => {
    let repoRules = null;

    if (options.repo) {
      repoRules = loadRepoRules(options.repo);
      if (repoRules) {
        console.log('');
        console.log(`📋 Rules for repository: ${options.repo}`);
        console.log(`   ${repoRules.description || ''}`);
        console.log(`   ${repoRules.rules.length} repo-specific rules`);
      } else {
        console.log('');
        console.log(`📋 No repo-specific rules for "${options.repo}" — using generic rules only`);
      }
    }

    const rules = listRules(repoRules);
    const severityEmoji = { error: '🔴', warning: '🟡', info: '🔵' };

    console.log('');

    // Group by source first, then category
    const generic = rules.filter(r => r.source === 'generic');
    const repoSpecific = rules.filter(r => r.source === 'repo-specific');

    if (generic.length > 0) {
      console.log('━━ GENERIC RULES ━━');
      console.log('');

      const byCategory = {};
      for (const rule of generic) {
        if (!byCategory[rule.category]) byCategory[rule.category] = [];
        byCategory[rule.category].push(rule);
      }

      for (const [category, categoryRules] of Object.entries(byCategory)) {
        console.log(`  ── ${category.toUpperCase()} ──`);
        for (const rule of categoryRules) {
          const emoji = severityEmoji[rule.severity] || '⚪';
          console.log(`  ${emoji} ${rule.id.padEnd(32)} ${rule.description}`);
        }
        console.log('');
      }
    }

    if (repoSpecific.length > 0) {
      console.log('━━ REPO-SPECIFIC RULES ━━');
      console.log('');

      const byCategory = {};
      for (const rule of repoSpecific) {
        if (!byCategory[rule.category]) byCategory[rule.category] = [];
        byCategory[rule.category].push(rule);
      }

      for (const [category, categoryRules] of Object.entries(byCategory)) {
        console.log(`  ── ${category.toUpperCase()} ──`);
        for (const rule of categoryRules) {
          const emoji = severityEmoji[rule.severity] || '⚪';
          console.log(`  ${emoji} ${rule.id.padEnd(32)} ${rule.description}`);
        }
        console.log('');
      }
    }

    console.log(`Total: ${rules.length} rules`);
    console.log('');
  });

program
  .command('list-repos')
  .description('List repositories with custom rule sets')
  .action(() => {
    const repos = listRepoRules();

    console.log('');
    console.log('📦 Repositories with custom rules:');
    console.log('');

    if (repos.length === 0) {
      console.log('  No repo-specific rules defined yet.');
      console.log('  Add rules in: src/repo-rules/<repo-name>.js');
    } else {
      for (const repo of repos) {
        console.log(`  📋 ${repo.repoName.padEnd(25)} ${repo.ruleCount} rules   ${repo.description}`);
      }
    }
    console.log('');
  });

// Default command: if no command specified, show help
program
  .action(() => {
    program.help();
  });

// Handle the case where user runs: node src/cli.js --repo X --branch Y (without "review" subcommand)
const args = process.argv.slice(2);
const hasRepoFlag = args.some(a => a === '-r' || a === '--repo');
const hasBranchFlag = args.some(a => a === '-b' || a === '--branch');

if (hasRepoFlag && hasBranchFlag && !['review', 'list-rules', 'list-repos', 'help'].includes(args[0])) {
  process.argv.splice(2, 0, 'review');
}

program.parse(process.argv);
