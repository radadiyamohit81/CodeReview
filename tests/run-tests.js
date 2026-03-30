/**
 * Smoke tests for Autoreview
 *
 * Tests both generic rules AND lighthouse repo-specific rules.
 */

const { parseDiff } = require('../src/diff-parser');
const { runRules } = require('../src/rules');
const { formatMarkdownReport, printTerminalSummary } = require('../src/formatter');
const { loadConfig } = require('../src/config');
const { loadRepoRules } = require('../src/repo-rules');

// ──────────────────────────────────────────────────
// TEST 1: Generic rules with JS/TS bad code
// ──────────────────────────────────────────────────

const GENERIC_DIFF = `diff --git a/src/handler.ts b/src/handler.ts
index abc1234..def5678 100644
--- a/src/handler.ts
+++ b/src/handler.ts
@@ -1,5 +1,30 @@
+import { Request, Response } from 'express';
+
+var apiKey = "sk-abc123def456ghi789";
+const password = "SuperSecret123!";
+
+export async function handlePayment(req: Request, res: Response) {
+  console.log("Processing payment:", req.body);
+  var amount = req.body.amount;
+  var userId: any = req.body.userId;
+  const query = "SELECT * FROM users WHERE id = " + userId;
+  try {
+    const result = eval(req.body.expression);
+    debugger;
+    document.getElementById('result').innerHTML = result;
+    const url = "http://api.payment.com/process";
+    res.json({ success: true });
+  } catch (err) {
+    console.error(err);
+  }
+}
`;

// ──────────────────────────────────────────────────
// TEST 2: Lighthouse-specific rules with Svelte code
// ──────────────────────────────────────────────────

const LIGHTHOUSE_DIFF = `diff --git a/src/routes/payment/+page.svelte b/src/routes/payment/+page.svelte
new file mode 100644
--- /dev/null
+++ b/src/routes/payment/+page.svelte
@@ -0,0 +1,85 @@
+<script lang="ts">
+  import { onMount, createEventDispatcher } from 'svelte';
+  import type { PaymentData } from '$generated/types';
+  import { logData } from '$utils/logger';
+  import { paymentStore } from '$stores/payment';
+  import { type Config, fetchPayment } from '$services/payment';
+  
+  interface PaymentProps {
+    amount: number;
+    currency: string;
+  }
+  
+  export let amount: number;
+  export let currency: string;
+  
+  const dispatch = createEventDispatcher<{ submit: PaymentData }>();
+  
+  let status: any = null;
+  let errorMessage = '';
+  
+  const result = fetchPayment() as PaymentData;
+  
+  $: {
+    if (status === 'success') {
+      logData('Payment successful');
+      errorMessage = '';
+    } else if (status === 'error') {
+      errorMessage = 'Payment failed';
+    }
+  }
+  
+  $: displayAmount = 'USD';
+  
+  $: total = amount > 100
+    ? amount > 500
+      ? amount * 0.9
+      : amount * 0.95
+    : amount;
+  
+  const label = status || '';
+  const items = data || [];
+  const config = options ?? {};
+  
+  function handleSubmit() {
+    console.log('submitting payment');
+    const d = amount;
+    const r = currency;
+    dispatch('submit', { amount: d, currency: r });
+  }
+  
+  function processData(input: unknown) {
+    const output = input as PaymentData;
+    return output;
+  }
+  
+  onMount(() => {
+    console.log('mounted');
+  });
+</script>
+
+<div>
+  <img src="/logo.png" alt="Logo" />
+  
+  <div style="padding: 16px; margin-top: 8px;">
+    <p>{@html rawContent}</p>
+  </div>
+</div>
+
+<style>
+  .container > .header {
+    color: #ff5733;
+    font-size: 14px;
+  }
+  
+  :global(.modal) {
+    background: rgba(0, 0, 0, 0.5);
+  }
+  
+  .card span {
+    padding: 8px;
+  }
+</style>
`;

function runTests() {
  let passed = 0;
  let failed = 0;

  function assert(condition, testName) {
    if (condition) {
      console.log(`  ✅ ${testName}`);
      passed++;
    } else {
      console.log(`  ❌ ${testName} — FAILED`);
      failed++;
    }
  }

  // ──────────────────────────────────────────────
  console.log('\n🧪 TEST SUITE 1: Generic Rules\n');

  const parsed1 = parseDiff(GENERIC_DIFF);
  const config1 = loadConfig({ severity: 'info' });

  assert(parsed1.files.length === 1, 'Parsed 1 file');
  assert(parsed1.files[0].language === 'typescript', 'Detected TypeScript');

  let findings1 = [];
  for (const file of parsed1.files) {
    findings1.push(...runRules(file, config1, null));
  }

  const ruleIds1 = new Set(findings1.map(f => f.ruleId));
  assert(ruleIds1.has('no-eval'), 'no-eval fired');
  assert(ruleIds1.has('no-hardcoded-secrets'), 'no-hardcoded-secrets fired');
  assert(ruleIds1.has('no-sql-injection'), 'no-sql-injection fired');
  assert(ruleIds1.has('no-debugger'), 'no-debugger fired');
  assert(ruleIds1.has('no-console-log'), 'no-console-log fired');
  assert(ruleIds1.has('no-var'), 'no-var fired');
  assert(ruleIds1.has('no-any-type'), 'no-any-type fired');
  assert(ruleIds1.has('no-innerHTML'), 'no-innerHTML fired');
  assert(ruleIds1.has('no-http-urls'), 'no-http-urls fired');

  console.log(`  📊 ${findings1.length} total findings\n`);

  // ──────────────────────────────────────────────
  console.log('🧪 TEST SUITE 2: Lighthouse Repo Rules\n');

  const parsed2 = parseDiff(LIGHTHOUSE_DIFF);
  const config2 = loadConfig({ severity: 'info' });
  const repoRules = loadRepoRules('lighthouse');

  assert(repoRules !== null, 'Loaded lighthouse repo rules');
  assert(repoRules.rules.length > 20, `Loaded ${repoRules.rules.length} lighthouse rules (expect >20)`);

  let findings2 = [];
  for (const file of parsed2.files) {
    findings2.push(...runRules(file, config2, repoRules));
  }

  const ruleIds2 = new Set(findings2.map(f => f.ruleId));

  console.log('\n  Lighthouse-specific rules:');
  assert(ruleIds2.has('lh-no-interface'), 'lh-no-interface: flagged interface keyword');
  assert(ruleIds2.has('lh-no-type-assertion'), 'lh-no-type-assertion: flagged "as PaymentData"');
  assert(ruleIds2.has('lh-separate-type-imports'), 'lh-separate-type-imports: flagged mixed import');
  assert(ruleIds2.has('lh-no-dispatcher-types'), 'lh-no-dispatcher-types: flagged typed dispatcher');
  assert(ruleIds2.has('lh-no-empty-fallbacks'), 'lh-no-empty-fallbacks: flagged || \'\' and || [] and ?? {}');
  assert(ruleIds2.has('lh-no-child-selectors'), 'lh-no-child-selectors: flagged > selector');
  assert(ruleIds2.has('lh-no-global-css'), 'lh-no-global-css: flagged :global');
  assert(ruleIds2.has('lh-no-style-attribute'), 'lh-no-style-attribute: flagged style=""');
  assert(ruleIds2.has('lh-no-if-in-reactive'), 'lh-no-if-in-reactive: flagged if in $:');
  assert(ruleIds2.has('lh-unnecessary-reactive'), 'lh-unnecessary-reactive: flagged $: = constant');
  assert(ruleIds2.has('lh-no-direct-html'), 'lh-no-direct-html: flagged {@html}');
  assert(ruleIds2.has('lh-no-direct-media-tags'), 'lh-no-direct-media-tags: flagged <img>');
  assert(ruleIds2.has('lh-use-logdata'), 'lh-use-logdata: flagged console.log (use logData)');
  assert(ruleIds2.has('lh-no-any'), 'lh-no-any: flagged :any type');
  assert(ruleIds2.has('lh-self-documenting-code'), 'lh-self-documenting-code: flagged single-letter vars');

  console.log(`\n  📊 ${findings2.length} total findings\n`);

  // Print report preview
  const reviewResult = {
    repoName: 'lighthouse',
    branchName: 'feature/payment-page',
    baseBranch: 'main',
    timestamp: new Date().toLocaleString(),
    repoSpecificRules: true,
    rulesetDescription: repoRules.description,
    stats: {
      filesChanged: parsed2.files.length,
      filesReviewed: parsed2.files.length,
      filesSkipped: 0,
      totalAdditions: parsed2.totalAdditions,
      totalDeletions: parsed2.totalDeletions,
      totalIssues: findings2.length,
      errors: findings2.filter(f => f.severity === 'error').length,
      warnings: findings2.filter(f => f.severity === 'warning').length,
      info: findings2.filter(f => f.severity === 'info').length,
    },
    findings: findings2,
    commitLog: [{ hash: 'abc1234', message: 'Add payment page' }]
  };

  printTerminalSummary(reviewResult);

  // ──────────────────────────────────────────────
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`\n🏁 Results: ${passed} passed, ${failed} failed\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runTests();
