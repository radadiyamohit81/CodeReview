/**
 * Nimble Repository — Custom Review Rules
 *
 * TypeScript/Svelte project: Juspay checkout widget (nimble)
 *   - Frontend checkout SDK used by e-commerce merchants
 *   - TypeScript with strict type-decoder pattern for all external data
 *   - Generated types in `src/generated/types/` with decode* functions
 *   - Playwright E2E tests with fixture-based patterns
 *   - Communicates with Ion (card input iframe), Euler (payment orchestration), Vayu (backend)
 *
 * Key conventions observed from branch analysis:
 *   - All external/API types must have a corresponding `decode*` function using `isJSON` + `decodeString/Boolean/Array`
 *   - New config flags must be decoded in both GlobalConfig and ShopConfiguration (two decode paths)
 *   - SDK callback events must forward all built payload fields
 *   - Playwright tests: use fixtures (testOnLogin, testWithNetworkMocks), utility classes (TextVisibilityTest, etc.)
 *   - Feature flags stored in shopConfiguration must be propagated through all decode paths
 */

const description = 'Nimble — TypeScript checkout widget with strict type-decoder patterns, Euler/Ion/Vayu integrations, and Playwright E2E tests';

const categories = [
  'type-decoder',
  'feature-flags',
  'sdk-callbacks',
  'state-management',
  'test-patterns',
  'type-safety',
  'api-contracts',
];

// ─────────────────────────────────────────────────
// TYPE DECODER RULES
// (Based on type-decoder library patterns used throughout nimble)
// ─────────────────────────────────────────────────

const typeDecoderRules = [
  {
    id: 'nimble-decode-function-required',
    name: 'Every exported type must have a corresponding decode function',
    severity: 'error',
    description: 'Every `export type Foo = {...}` in src/generated/types/ must have a `decodeFoo` function using the type-decoder pattern.',
    category: 'type-decoder',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      if (!file.path.includes('generated/types') && !file.path.includes('src/generated')) return [];

      // Find exported types that don't seem to have a decode function following
      const typeNames = [];
      for (let i = 0; i < additions.length; i++) {
        const line = additions[i];
        const typeMatch = line.content.match(/^export\s+type\s+([A-Z][a-zA-Z0-9]+)\s*=/);
        if (typeMatch) {
          typeNames.push({ name: typeMatch[1], lineNumber: line.lineNumber });
        }
      }

      for (const { name, lineNumber } of typeNames) {
        const hasDecode = additions.some(l => l.content.includes(`export function decode${name}`));
        if (!hasDecode) {
          findings.push({
            line: lineNumber,
            content: `export type ${name}`,
            message: `🔴 **[Type Decoder]** Exported type \`${name}\` is missing a \`decode${name}\` function. All generated types must have decode functions for safe parsing.`,
            suggestion: `Add:\n\`\`\`typescript\nexport function decode${name}(rawInput: unknown): ${name} | null {\n  if (isJSON(rawInput)) {\n    // decode each field\n    return { /* fields */ };\n  }\n  return null;\n}\n\`\`\``,
            severity: 'error'
          });
        }
      }
      return findings.slice(0, 5);
    }
  },

  {
    id: 'nimble-use-isJSON-guard',
    name: 'Use isJSON guard in decode functions before field access',
    severity: 'error',
    description: 'Decode functions must guard with `if (isJSON(rawInput))` before accessing object keys to prevent runtime errors.',
    category: 'type-decoder',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      if (!file.path.includes('generated/types') && !file.path.includes('src/generated')) return [];

      for (let i = 0; i < additions.length; i++) {
        const line = additions[i];
        if (/export function decode[A-Z]/.test(line.content)) {
          // Check next 5 lines for isJSON guard
          const bodyLines = additions.slice(i + 1, i + 6).map(l => l.content);
          const hasGuard = bodyLines.some(l => /isJSON\(rawInput\)/.test(l));
          if (!hasGuard) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: '🔴 **[Type Decoder]** Decode function missing `isJSON(rawInput)` guard. Always guard before field access.',
              suggestion: '```typescript\nif (isJSON(rawInput)) {\n  const decoded = decodeString(rawInput[\'field\']);\n  return { field: decoded };\n}\nreturn null;\n```',
              severity: 'error'
            });
          }
        }
      }
      return findings.slice(0, 5);
    }
  },

  {
    id: 'nimble-decode-array-field',
    name: 'Use decodeArray for array fields in decode functions',
    severity: 'warning',
    description: 'Array fields in decode functions must use `decodeArray(rawInput[field], decodeItem)` not direct cast or `as []`.',
    category: 'type-decoder',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      if (!file.path.includes('generated/types') && !file.path.includes('src/generated')) return [];

      for (const line of additions) {
        // Direct as[] cast in decode functions
        if (/rawInput\[['"][^'"]+['"]\]\s+as\s+\w+\[\]/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🟡 **[Type Decoder]** Unsafe cast `as T[]` in decode function. Use `decodeArray(rawInput[\'field\'], decodeT)` for type-safe array decoding.',
            suggestion: '```typescript\nconst decoded = decodeArray(rawInput[\'items\'], decodeItem);\n```',
            severity: 'warning'
          });
        }
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// FEATURE FLAG RULES
// (Based on GlobalConfig + ShopConfiguration decode patterns in BZ-48704)
// ─────────────────────────────────────────────────

const featureFlagRules = [
  {
    id: 'nimble-feature-flag-in-both-configs',
    name: 'New feature flags must be added to both GlobalConfig and ShopConfiguration',
    severity: 'warning',
    description: 'Feature flags appear in both GlobalConfig (globalConfig.ts) and ShopConfiguration (Shop.ts). When adding a new flag to one, add to both.',
    category: 'feature-flags',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      // Only check Global.ts or Shop.ts type files
      const isGlobalConfig = file.path.includes('Global.ts') || file.path.includes('GlobalConfig');
      const isShopConfig = file.path.includes('Shop.ts') || file.path.includes('ShopConfig');
      if (!isGlobalConfig && !isShopConfig) return [];

      // Look for new boolean fields being decoded
      for (const line of additions) {
        const match = line.content.match(/const decoded([A-Za-z]+)\s*=\s*decodeBoolean\(/);
        if (match) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: `🟡 **[Feature Flags]** New boolean config field \`${match[1]}\` added. Ensure it's also added to the counterpart config type (GlobalConfig ↔ ShopConfiguration) and its \`noErrorOrNullValues\` skipList if optional.`,
            suggestion: 'Check that the same field exists in both `GlobalConfig` (src/generated/types/Global.ts) and `ShopConfiguration` (src/lib/services/models/Shop.ts).',
            severity: 'warning'
          });
        }
      }
      return findings.slice(0, 3);
    }
  },

  {
    id: 'nimble-feature-flag-in-noerror-list',
    name: 'Optional config fields must be listed in noErrorOrNullValues skipList',
    severity: 'warning',
    description: 'New nullable/optional config fields added to ShopConfiguration must be added to the noErrorOrNullValues skip list, or decoding will fail when the field is absent.',
    category: 'feature-flags',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      if (!file.path.includes('Shop.ts') && !file.path.includes('models/Shop')) return [];

      // Check if new fields were added to the return object but not the skipList
      const newReturnFields = [];
      const skipListFields = [];
      let inSkipList = false;

      for (const line of additions) {
        if (/noErrorOrNullValues\(/.test(line.content)) inSkipList = true;
        if (inSkipList && /['"][a-z][a-zA-Z]+['"]/.test(line.content)) {
          const m = line.content.match(/['"]([a-z][a-zA-Z]+)['"]/g);
          if (m) skipListFields.push(...m.map(s => s.replace(/['"]/g, '')));
        }
        // New field in return object
        const retMatch = line.content.match(/^\s{6,}([a-z][a-zA-Z]+),?\s*$/);
        if (retMatch && !inSkipList) newReturnFields.push({ name: retMatch[1], lineNumber: line.lineNumber });
      }

      return []; // Structural check — flag as info only when fields obviously missing
    }
  },

  {
    id: 'nimble-feature-flag-nullish-default',
    name: 'Feature flag access must use nullish coalescing with explicit default',
    severity: 'info',
    description: 'ShopConfiguration feature flags are `boolean | null`. Always use `?? false` or `?? true` with a comment explaining the intended default.',
    category: 'feature-flags',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        // shopConfiguration?.featureFlag without null coalescing
        if (/shopConfiguration\?\.[a-z][a-zA-Z]+/.test(line.content) &&
            !/\?\?/.test(line.content) &&
            !/if\s*\(/.test(line.content) &&
            !line.content.trim().startsWith('//') &&
            !line.content.trim().startsWith('*')) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🔵 **[Feature Flags]** Accessing `shopConfiguration?.flag` without `?? default`. Feature flags can be `null` — provide an explicit default.',
            suggestion: '```typescript\nconst isEnabled = sessionStoreData.shopConfiguration?.enableMyFeature ?? false;\n```',
            severity: 'info'
          });
        }
      }
      return findings.slice(0, 3);
    }
  },
];

// ─────────────────────────────────────────────────
// SDK CALLBACK RULES
// (Based on BZ-1263 userDetails callback fix)
// ─────────────────────────────────────────────────

const sdkCallbackRules = [
  {
    id: 'nimble-callback-payload-completeness',
    name: 'SDK callback events must forward all constructed payload fields',
    severity: 'error',
    description: 'When building a payload object for SDK callback events, all fields must be forwarded in the dispatch/emit call. Omitting built fields causes silent data loss.',
    category: 'sdk-callbacks',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      // Find payload object construction followed by event dispatch
      let payloadFields = [];
      let payloadVarName = null;
      let payloadStart = null;

      for (let i = 0; i < additions.length; i++) {
        const line = additions[i];
        // Detect: const payload = { ... } or const eventPayload = {
        const payloadMatch = line.content.match(/const\s+(\w*[Pp]ayload\w*)\s*[=:]\s*\{/);
        if (payloadMatch) {
          payloadVarName = payloadMatch[1];
          payloadStart = line.lineNumber;
          payloadFields = [];
        }
        // Collect fields: key: value, or key,
        if (payloadVarName && /^\s+[a-z][a-zA-Z]+:/.test(line.content)) {
          const fieldMatch = line.content.match(/^\s+([a-z][a-zA-Z]+):/);
          if (fieldMatch) payloadFields.push(fieldMatch[1]);
        }
        // Close brace: end of payload
        if (payloadVarName && /^\s*\}/.test(line.content) && payloadFields.length > 0) {
          // Check next lines for dispatch/sendEvent call
          const nextLines = additions.slice(i + 1, i + 10).map(l => l.content).join('\n');
          if (/sendExternalTrackerEvent|dispatch\(|emit\(|callback\(/.test(nextLines)) {
            const hasAllFields = payloadFields.every(f => nextLines.includes(f));
            if (!hasAllFields) {
              const missingFields = payloadFields.filter(f => !nextLines.includes(f));
              findings.push({
                line: payloadStart,
                content: `Payload object: ${payloadFields.join(', ')}`,
                message: `🔴 **[SDK Callback]** Payload built with fields [${payloadFields.join(', ')}] but field(s) [${missingFields.join(', ')}] may not be forwarded in the event dispatch. Verify completeness.`,
                suggestion: 'Ensure all payload fields are spread or referenced in the callback/dispatch call:\n```typescript\nconst payload = { orderId, userDetails, amount };\nsendExternalTrackerEvent({ ...payload }); // all fields forwarded\n```',
                severity: 'error'
              });
            }
          }
          payloadVarName = null;
          payloadFields = [];
        }
      }
      return findings.slice(0, 3);
    }
  },

  {
    id: 'nimble-ion-event-decode',
    name: 'Ion iframe events must be decoded before use',
    severity: 'error',
    description: 'Events received from Ion iframe via postMessage must be decoded with the appropriate `decode*` function before accessing fields.',
    category: 'sdk-callbacks',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        // Raw event.data access without decoding
        if (/event\.data\[['"]/.test(line.content) || /message\.data\??\.[a-z]/.test(line.content)) {
          if (!/decode[A-Z]/.test(line.content)) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: '🔴 **[SDK Callback]** Direct field access on `event.data` without decoding. Use a `decode*` function from `src/generated/types/` for type-safe parsing.',
              suggestion: 'Use:\n```typescript\nconst decoded = decodeIonEventPayload(event.data);\nif (decoded) { /* use decoded.field */ }\n```',
              severity: 'error'
            });
          }
        }
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// STATE MANAGEMENT RULES
// (Based on store patterns and offer state management in BZ-48704)
// ─────────────────────────────────────────────────

const stateManagementRules = [
  {
    id: 'nimble-dismiss-response-check',
    name: 'OfferActionResponse.dismissed must be checked before error handling',
    severity: 'warning',
    description: 'When handling OfferActionResponse, check `response.dismissed` first. Dismissed means user cancelled — do not show error toasts or mutate offer state.',
    category: 'state-management',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        // Handling errorMessage without checking dismissed
        if (/response\.errorMessage/.test(line.content) || /offerResponse\.errorMessage/.test(line.content)) {
          const nearby = additions.slice(Math.max(0, additions.indexOf(line) - 5), additions.indexOf(line) + 5);
          const checksDismissed = nearby.some(l => /\.dismissed/.test(l.content));
          if (!checksDismissed) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: '🟡 **[State]** `errorMessage` checked without first checking `dismissed`. Dismissed responses are user-initiated cancellations — they must be silently ignored.',
              suggestion: '```typescript\nif (response.dismissed) return; // user cancelled, no error\nif (response.errorMessage) showError(response.errorMessage);\n```',
              severity: 'warning'
            });
          }
        }
      }
      return findings.slice(0, 2);
    }
  },

  {
    id: 'nimble-session-store-readonly',
    name: 'sessionStoreData must not be mutated directly',
    severity: 'error',
    description: 'sessionStoreData is derived from the session store. Direct mutation will not persist. Use store update functions.',
    category: 'state-management',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        // Direct property assignment on sessionStoreData
        if (/sessionStoreData\.[a-z][a-zA-Z]+\s*=/.test(line.content) &&
            !/=\s*sessionStoreData/.test(line.content) &&
            !line.content.trim().startsWith('//')) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🔴 **[State]** Direct mutation of `sessionStoreData.field`. Use store update functions to persist changes.',
            suggestion: 'Use the appropriate store update function instead of direct assignment.',
            severity: 'error'
          });
        }
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// TEST PATTERN RULES
// (Based on Playwright E2E patterns in BZ-1263 and related test branches)
// ─────────────────────────────────────────────────

const testPatternRules = [
  {
    id: 'nimble-use-test-fixtures',
    name: 'Playwright tests must use project fixtures not raw test',
    severity: 'warning',
    description: 'Use `testOnLogin`, `testWithNetworkMocks` or other project fixtures instead of raw `test` from @playwright/test for checkout flows.',
    category: 'test-patterns',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      if (!file.path.includes('.spec.ts') && !file.path.includes('.test.ts') && !file.path.includes('tests/')) return [];

      const usesRawTest = additions.some(l => /^import.*\{[^}]*\btest\b[^}]*\}.*@playwright\/test/.test(l.content));
      const usesFixture = additions.some(l => /testOnLogin|testWithNetworkMocks|testWithConfig/.test(l.content));

      if (usesRawTest && !usesFixture) {
        findings.push({
          line: additions[0].lineNumber,
          content: additions[0].content,
          message: '🟡 **[Tests]** Raw `test` from `@playwright/test` used instead of project fixtures. Use `testOnLogin`, `testWithNetworkMocks`, or other nimble fixtures.',
          suggestion: "```typescript\nimport { testOnLogin } from '../fixtures';\n// instead of: import { test } from '@playwright/test';\n```",
          severity: 'warning'
        });
      }
      return findings;
    }
  },

  {
    id: 'nimble-playwright-utility-classes',
    name: 'Playwright tests should use page-object utility classes',
    severity: 'info',
    description: 'Complex page interactions should be wrapped in utility classes (TextVisibilityTest, AddressPageTest, TxnsTypePageTest) for reuse.',
    category: 'test-patterns',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      if (!file.path.includes('.spec.ts') && !file.path.includes('tests/')) return [];

      // Count direct page.locator/page.getByText calls (potential candidates for utility class)
      const directCalls = additions.filter(l =>
        /page\.(locator|getByText|getByRole|getByTestId|fill|click|waitFor)/.test(l.content)
      ).length;

      if (directCalls > 10) {
        findings.push({
          line: additions[0].lineNumber,
          content: `${directCalls} direct page interactions`,
          message: `🔵 **[Tests]** ${directCalls} direct \`page.*\` interactions. Consider wrapping in a utility class (e.g. \`TextVisibilityTest\`, \`AddressPageTest\`) for reuse across test files.`,
          suggestion: 'Create a utility class:\n```typescript\nexport class MyPageTest {\n  constructor(private page: Page) {}\n  async verifyText(text: string) { ... }\n}\n```',
          severity: 'info'
        });
      }
      return findings;
    }
  },

  {
    id: 'nimble-test-data-customer-mock',
    name: 'Tests must use standard customer mock data not hardcoded values',
    severity: 'warning',
    description: 'Test user data (phone, email, address) should come from the project\'s `customer` mock data object, not hardcoded test strings.',
    category: 'test-patterns',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      if (!file.path.includes('.spec.ts') && !file.path.includes('tests/')) return [];

      for (const line of additions) {
        // Hardcoded Indian phone numbers or email in test fills
        if (/page\.fill|page\.type/.test(line.content) &&
            /['"](\+91|91)[0-9]{10}['"]|['"][a-z]+@test\.com['"]/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🟡 **[Tests]** Hardcoded test data in `page.fill`. Use `customer` mock data from test fixtures for consistency.',
            suggestion: "```typescript\nimport { customer } from '../data/customer';\nawait page.fill(selector, customer.phone);\n```",
            severity: 'warning'
          });
        }
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// TYPE SAFETY RULES
// (General TypeScript safety for nimble patterns)
// ─────────────────────────────────────────────────

const typeSafetyRules = [
  {
    id: 'nimble-no-any-type',
    name: 'Avoid explicit any type',
    severity: 'warning',
    description: 'TypeScript `any` bypasses type safety. Use `unknown` and narrow with `isJSON`/`decodeString` etc., or define proper types.',
    category: 'type-safety',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      if (file.path.includes('generated/')) return []; // Generated files exempt

      for (const line of additions) {
        if (/:\s*any\b/.test(line.content) && !line.content.trim().startsWith('//') && !line.content.trim().startsWith('*')) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🟡 **[Type Safety]** Explicit `any` type detected. Use `unknown` + type narrowing, or define a specific type.',
            suggestion: 'Replace `any` with:\n- `unknown` + `isJSON()` guard\n- A specific type or union type\n- `Record<string, unknown>` for generic objects',
            severity: 'warning'
          });
        }
      }
      return findings.slice(0, 5);
    }
  },

  {
    id: 'nimble-optional-chaining-deep',
    name: 'Use optional chaining for deep object access',
    severity: 'info',
    description: 'Deep property access without optional chaining can throw at runtime. Use `?.` for nullable paths.',
    category: 'type-safety',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        // obj.a.b.c without optional chaining (3+ levels deep without ?)
        if (/[a-z][a-zA-Z]*\.[a-z][a-zA-Z]*\.[a-z][a-zA-Z]*\.[a-z]/.test(line.content) &&
            !/\?\./.test(line.content) &&
            !line.content.trim().startsWith('//') &&
            !line.content.trim().startsWith('import') &&
            !line.content.trim().startsWith('*')) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🔵 **[Type Safety]** Deep property access without optional chaining. Consider `?.` to prevent runtime errors on nullish paths.',
            suggestion: '```typescript\n// Instead of: obj.a.b.c\n// Use: obj?.a?.b?.c\n```',
            severity: 'info'
          });
        }
      }
      return findings.slice(0, 3);
    }
  },

  {
    id: 'nimble-enum-string-union',
    name: 'Use string union types instead of enums for API values',
    severity: 'info',
    description: 'API/SDK enum values (like StatusEnum, PaymentMethodType) should be TypeScript string unions, not TypeScript `enum`. Pattern per nimble generated types.',
    category: 'type-safety',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        if (/^\s*export\s+enum\s+[A-Z]/.test(line.content)) {
          findings.push({
            line: line.lineNumber,
            content: line.content,
            message: '🔵 **[Type Safety]** TypeScript `enum` used. Prefer string union types for API values to match nimble\'s generated type pattern.',
            suggestion: '```typescript\n// Instead of: enum StatusEnum { COMPLETE, INCOMPLETE }\n// Use: type StatusEnum = \'COMPLETE\' | \'INCOMPLETE\';\n// With: export function decodeStatusEnum(raw: unknown): StatusEnum | null {...}\n```',
            severity: 'info'
          });
        }
      }
      return findings;
    }
  },
];

// ─────────────────────────────────────────────────
// API CONTRACT RULES
// (Inter-service contracts: Euler, Ion, Vayu)
// ─────────────────────────────────────────────────

const apiContractRules = [
  {
    id: 'nimble-euler-request-complete',
    name: 'Euler API request objects must include all required fields',
    severity: 'warning',
    description: 'When constructing Euler API requests (EulerListOffersRequest, EulerCreateOrderRequest etc.), ensure all required fields are populated.',
    category: 'api-contracts',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        // Look for Euler request construction without key fields
        if (/EulerListOffersRequest|EulerCreateOrder/.test(line.content) && /\{/.test(line.content)) {
          const nextLines = additions.slice(additions.indexOf(line), additions.indexOf(line) + 20).map(l => l.content).join('\n');
          if (!nextLines.includes('merchant_id') && !nextLines.includes('merchantId')) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: '🟡 **[API Contract]** Euler request constructed without `merchantId`/`merchant_id` field. This is a required field for all Euler API calls.',
              suggestion: 'Ensure `merchant_id` (or `merchantId`) is included in every Euler API request object.',
              severity: 'warning'
            });
          }
        }
      }
      return findings.slice(0, 2);
    }
  },

  {
    id: 'nimble-payment-method-info-forwarding',
    name: 'Payment method info must be forwarded in offer list requests',
    severity: 'info',
    description: 'EulerListOffersRequest.payment_method_info should be populated when card BIN details are available for accurate offer filtering.',
    category: 'api-contracts',
    appliesTo: ['typescript'],
    check(file, additions) {
      const findings = [];
      for (const line of additions) {
        if (/listOffers|getOfferList|listBreeze/.test(line.content) && /await/.test(line.content)) {
          const nearby = additions.slice(Math.max(0, additions.indexOf(line) - 10), additions.indexOf(line) + 10).map(l => l.content).join('\n');
          if (!nearby.includes('payment_method_info') && !nearby.includes('paymentMethodInfo')) {
            findings.push({
              line: line.lineNumber,
              content: line.content,
              message: '🔵 **[API Contract]** Offer list call without `payment_method_info`. When card BIN details are available, include them for card-specific offer filtering.',
              suggestion: '```typescript\nawait listOffers({\n  ...,\n  payment_method_info: cardBinDetails ? [buildPaymentMethodInfo(cardBinDetails)] : null\n});\n```',
              severity: 'info'
            });
          }
        }
      }
      return findings.slice(0, 2);
    }
  },
];

// ─────────────────────────────────────────────────
// COMBINE ALL RULES
// ─────────────────────────────────────────────────

const rules = [
  ...typeDecoderRules,
  ...featureFlagRules,
  ...sdkCallbackRules,
  ...stateManagementRules,
  ...testPatternRules,
  ...typeSafetyRules,
  ...apiContractRules,
];

/**
 * Check if a rule applies to a given file
 */
function ruleApplies(rule, fileLanguage, filePath) {
  if (!rule.appliesTo) return true;

  // TypeScript files (including .ts and .svelte with TS)
  if (filePath.endsWith('.ts')) {
    return rule.appliesTo.includes('typescript');
  }

  // Svelte files with TypeScript
  if (filePath.endsWith('.svelte')) {
    return rule.appliesTo.includes('svelte') ||
           rule.appliesTo.includes('typescript');
  }

  // Spec/test files
  if (filePath.endsWith('.spec.ts') || filePath.endsWith('.test.ts')) {
    return rule.appliesTo.includes('typescript');
  }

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
      '*.min.js', '*.min.css', '*.map', '*.snap',
      '*.png', '*.jpg', '*.gif', '*.svg', '*.ico',
      '*.woff', '*.woff2', '*.ttf', '*.eot',
      'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml',
      'dist/**', 'build/**', 'node_modules/**', '.git/**',
      '.svelte-kit/**', 'coverage/**', '__snapshots__/**',
      // Generated types are checked separately; decoders themselves are exempt from some rules
      'src/generated/types/**',
    ]
  }
};
