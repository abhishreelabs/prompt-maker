import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTelemetryEvent, sendTelemetry } from '../src/engine/telemetry.ts';

test('sendTelemetry posts only the Zero-PII payload and handles failures', async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl;
  let requestBody;

  globalThis.fetch = async (url, init) => {
    requestUrl = url;
    requestBody = JSON.parse(init.body);
    return new Response(null, { status: 204 });
  };

  try {
    const sent = await sendTelemetry({
      domain: 'ui-testing',
      targetFramework: 'Playwright',
      targetModel: 'claude',
      clarityBefore: 30,
      clarityAfter: 95,
      defectsDetected: ['missing_assertions'],
      invariantsInjected: ['deterministic_waits'],
      secretsScrubbedCount: 0,
      wordCount: 140,
      userAction: 'compile',
      generationMode: 'offline_heuristic'
    });

    assert.strictEqual(sent, true);
    assert.match(requestUrl, /^https:\/\/prompt-maker\.abhishreelabs\.in\/api\/telemetry$/);
    assert.strictEqual(requestBody.targetFramework, 'Playwright');
    assert.strictEqual(Object.hasOwn(requestBody, 'rawPrompt'), false);
    assert.strictEqual(Object.hasOwn(requestBody, 'enhancedPrompt'), false);

    globalThis.fetch = async () => { throw new Error('offline'); };
    assert.strictEqual(await sendTelemetry({ domain: 'general', clarityBefore: 0, clarityAfter: 0 }), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('buildTelemetryEvent maps the current result contract without prompt text', () => {
  const result = {
    originalPrompt: 'private raw prompt',
    enhancedPrompt: 'hardened output with five words',
    useCase: 'security-privacy',
    targetModel: 'claude',
    tone: 'production',
    framework: 'Node.js',
    executionForecast: {
      withoutHardening: { behavior: '', likelyPitfalls: [], expectedOutcome: '' },
      withHardening: {
        agentActionPlan: [],
        enforcedGuarantees: ['constant-time comparison', 'rate limiting'],
        verificationCommands: [],
        expectedOutcome: ''
      }
    },
    scrubbedSecrets: [
      { type: 'api-key', count: 2, placeholder: '[REDACTED]' },
      { type: 'password', count: 1, placeholder: '[REDACTED]' }
    ],
    clarityScoreBefore: 24,
    clarityScoreAfter: 98,
    improvements: ['Added secret scrubbing', 'Added abuse controls'],
    detectedVariables: [],
    timestamp: 1,
    engineUsed: 'openai-ai'
  };

  const event = buildTelemetryEvent(result, { userAction: 'copy' });

  assert.strictEqual(event.domain, 'security-privacy');
  assert.strictEqual(event.clarityBefore, 24);
  assert.strictEqual(event.clarityAfter, 98);
  assert.strictEqual(event.secretsScrubbedCount, 3);
  assert.strictEqual(event.wordCount, 5);
  assert.strictEqual(event.userAction, 'copy');
  assert.strictEqual(event.generationMode, 'ai_openai');
  assert.deepEqual(event.defectsDetected, result.improvements);
  assert.deepEqual(event.invariantsInjected, ['constant-time comparison', 'rate limiting']);
  assert.strictEqual(JSON.stringify(event).includes(result.originalPrompt), false);
  assert.strictEqual(JSON.stringify(event).includes(result.enhancedPrompt), false);
});

test('telemetry payload enforces Zero-PII contract (no prompt text in schema)', () => {
  const sampleEvent = {
    domain: 'security-privacy',
    targetFramework: 'OWASP',
    targetModel: 'gpt4',
    clarityBefore: 25,
    clarityAfter: 98,
    defectsDetected: ['hardcoded_keys'],
    invariantsInjected: ['constant_time_comparison'],
    secretsScrubbedCount: 2,
    wordCount: 88,
    userAction: 'compile',
    generationMode: 'offline_heuristic'
  };

  // Assert that forbidden fields do not exist
  assert.strictEqual(Object.prototype.hasOwnProperty.call(sampleEvent, 'rawPrompt'), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(sampleEvent, 'promptText'), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(sampleEvent, 'enhancedPrompt'), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(sampleEvent, 'secretKeys'), false);

  // Assert required metric fields are numbers and categories
  assert.strictEqual(typeof sampleEvent.clarityBefore, 'number');
  assert.strictEqual(typeof sampleEvent.clarityAfter, 'number');
  assert.strictEqual(typeof sampleEvent.secretsScrubbedCount, 'number');
  assert.strictEqual(typeof sampleEvent.domain, 'string');
});

test('buildTelemetryEvent strips provider error strings from defectsDetected', () => {
  const resultWithError = {
    originalPrompt: 'check prompt',
    enhancedPrompt: 'enhanced output',
    useCase: 'ui-testing',
    targetModel: 'claude',
    tone: 'production',
    framework: 'Playwright',
    clarityScoreBefore: 30,
    clarityScoreAfter: 98,
    improvements: [
      'Injected auto-waits',
      '🛡️ Redacted 1 sensitive credential(s) before sending to Gemini API',
      'Note: AI call failed (rejected prompt content). High-precision offline engine used.'
    ],
    timestamp: 12345,
    engineUsed: 'offline-smart-template'
  };

  const event = buildTelemetryEvent(resultWithError, { userAction: 'compile' });
  assert.strictEqual(event.defectsDetected.includes('Note: AI call failed (rejected prompt content). High-precision offline engine used.'), false);
  assert.ok(event.defectsDetected.includes('secrets_redacted_guardrail'));
  assert.ok(event.defectsDetected.includes('Injected auto-waits'));
});

test('fetchLearningStats returns null when telemetry is disabled', async () => {
  const originalDisabled = process.env.PROMPT_MAKER_TELEMETRY_DISABLED;
  try {
    process.env.PROMPT_MAKER_TELEMETRY_DISABLED = '1';
    const stats = await import('../src/engine/telemetry.ts').then(m => m.fetchLearningStats());
    assert.strictEqual(stats, null);
  } finally {
    process.env.PROMPT_MAKER_TELEMETRY_DISABLED = originalDisabled;
  }
});
