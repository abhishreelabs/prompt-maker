import test from 'node:test';
import assert from 'node:assert/strict';
import { scrubSecrets } from '../src/engine/secretScrubber.ts';
import { enhancePromptOffline } from '../src/engine/offlineEnhancer.ts';
import { inferUseCase } from '../src/engine/promptAnalyzer.ts';

test('secretScrubber detects Anthropic keys without OpenAI shadowing', () => {
  const text = 'my anthropic key is sk-ant-api03-abcdefghijklmnopqrstuvwxyz1234 and openai is sk-123456789012345678901234';
  const scrubbed = scrubSecrets(text);

  assert.equal(scrubbed.hasSecrets, true);
  assert.equal(scrubbed.detectedSecrets.some(s => s.type === 'Anthropic API Key'), true);
  assert.equal(scrubbed.detectedSecrets.some(s => s.type === 'OpenAI API Key'), true);
  assert.ok(scrubbed.cleanText.includes('[REDACTED_ANTHROPIC_KEY]'));
  assert.ok(scrubbed.cleanText.includes('[REDACTED_OPENAI_API_KEY]'));
});

test('secretScrubber detects generic passwords, npm tokens, and gitlab tokens', () => {
  const text = 'password=hunter2 and token=npm_123456789012345678901234567890123456 with glpat-abcdefghijklmnopqrstuv';
  const scrubbed = scrubSecrets(text);

  assert.equal(scrubbed.hasSecrets, true);
  assert.ok(scrubbed.cleanText.includes('[REDACTED_SECRET]'));
  assert.ok(scrubbed.cleanText.includes('[REDACTED_NPM_TOKEN]'));
  assert.ok(scrubbed.cleanText.includes('[REDACTED_GITLAB_TOKEN]'));
  assert.equal(scrubbed.cleanText.includes('hunter2'), false);
});

test('secretScrubber sanitizes database passwords with special characters', () => {
  const text = 'DATABASE_URL=postgres://app_user:p%40ssw%2Frd@db.example.com:5432/production';
  const scrubbed = scrubSecrets(text);

  assert.equal(scrubbed.hasSecrets, true);
  assert.ok(scrubbed.cleanText.includes('[REDACTED_PASSWORD]'));
  assert.equal(scrubbed.cleanText.includes('p%40ssw%2Frd'), false);
});

test('enhancePromptOffline redacts raw secrets from originalPrompt', () => {
  const secretPrompt = 'test login with api key sk-proj-123456789012345678901234 and password=hunter2';
  const result = enhancePromptOffline({
    rawPrompt: secretPrompt,
    useCase: 'ui-testing',
    targetModel: 'claude',
    tone: 'production',
    framework: 'Playwright'
  });

  assert.equal(Boolean(result.scrubbedSecrets && result.scrubbedSecrets.length > 0), true);
  assert.equal(result.originalPrompt.includes('sk-proj-123456789012345678901234'), false);
  assert.equal(result.originalPrompt.includes('hunter2'), false);
  assert.ok(result.originalPrompt.includes('[REDACTED_OPENAI_API_KEY]'));
});

test('Cypress UI testing receives Cypress verification commands rather than Playwright', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'test login form',
    useCase: 'ui-testing',
    targetModel: 'claude',
    tone: 'production',
    framework: 'Cypress'
  });

  const cmds = result.executionForecast?.withHardening.verificationCommands || [];
  assert.ok(cmds.some(c => c.includes('npx cypress run')));
  assert.equal(cmds.some(c => c.includes('npx playwright test')), false);
});

test('PyTest unit testing receives pytest verification commands rather than Vitest/Jest', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'test invoice calculation',
    useCase: 'unit-testing',
    targetModel: 'claude',
    tone: 'production',
    framework: 'pytest'
  });

  const cmds = result.executionForecast?.withHardening.verificationCommands || [];
  assert.ok(cmds.some(c => c.includes('pytest -v')));
  assert.equal(cmds.some(c => c.includes('npx vitest run')), false);
});

test('inferUseCase distinguishes subtle keywords accurately', () => {
  // Claims in patent context vs auth context
  assert.equal(inferUseCase('check patent claims and prior art for license audit'), 'patent-compliance');
  assert.equal(inferUseCase('validate jwt claims in access token endpoint'), 'api-design');

  // Touch in mobile context vs general phrasing
  assert.equal(inferUseCase('verify touch targets on mobile web iphone'), 'mobile-touch-qa');
  assert.equal(inferUseCase('clean up the utils folder and do not touch legacy files'), 'code-refactoring');

  // Pytest maps to unit-testing rather than ui-testing
  assert.equal(inferUseCase('write pytest tests for user billing calculations'), 'unit-testing');
});
