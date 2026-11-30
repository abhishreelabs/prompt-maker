import test from 'node:test';
import assert from 'node:assert/strict';

// Test offline enhancer directly
import { enhancePromptOffline } from '../src/engine/offlineEnhancer.ts';
import { enhancePromptWithAi } from '../src/engine/aiEnhancer.ts';
import { analyzeBadPrompt, inferUseCase } from '../src/engine/promptAnalyzer.ts';
import { classifyTaskIntent } from '../src/engine/taskIntent.ts';
import { MODEL_PRESETS } from '../src/data/models.ts';

test('analyzeBadPrompt detects missing elements in brief prompt', () => {
  const badPrompt = 'test login form';
  const analysis = analyzeBadPrompt(badPrompt, 'ui-testing');

  assert.ok(analysis.clarityScore < 50, 'Clarity score should be low for vague prompt');
  assert.ok(analysis.missingElements.length >= 3, 'Should detect multiple missing elements');
  assert.ok(
    analysis.missingElements.some(e => e.includes('locator')),
    'Should flag lack of accessible locator strategy'
  );
});

test('enhancePromptOffline injects accessible locators and deterministic waits for UI testing', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'test the login form with email and password and check if error shows up when invalid',
    useCase: 'ui-testing',
    targetModel: 'claude',
    tone: 'production',
    framework: 'Playwright (TypeScript)'
  });

  assert.ok(result.clarityScoreAfter >= 95, 'Score after should be 95+');
  assert.ok(result.enhancedPrompt.includes('<system>'), 'Claude model should use XML tags');
  assert.ok(result.enhancedPrompt.includes('getByRole'), 'Should enforce getByRole accessible locators');
  assert.ok(result.enhancedPrompt.includes('waitForTimeout'), 'Should forbid hardcoded timeouts');
  assert.ok(result.enhancedPrompt.includes('edge_cases_and_resilience'), 'Should include edge cases section');
  assert.ok(result.enhancedPrompt.includes('ZERO-STUB DIRECTIVE'), 'Should enforce Zero-Stub guarantee');
  assert.ok(result.enhancedPrompt.includes('ANTI-HALLUCINATION GUARD'), 'Should enforce Anti-Hallucination guard');
});

test('Target models apply correct format wrapping', () => {
  const prompt = 'optimize sql query';
  
  const gptResult = enhancePromptOffline({
    rawPrompt: prompt,
    useCase: 'db-optimization',
    targetModel: 'gpt4o',
    tone: 'crisp'
  });
  assert.ok(gptResult.enhancedPrompt.includes('### Role & Persona'), 'GPT-4o should have Markdown headers');

  const cursorResult = enhancePromptOffline({
    rawPrompt: prompt,
    useCase: 'db-optimization',
    targetModel: 'cursor',
    tone: 'crisp'
  });
  assert.ok(cursorResult.enhancedPrompt.includes('## Anti-Patterns:'), 'Cursor should have concise rules format');
});

test('Dynamic safeguards trigger on auth keywords (timing attacks, rate-limiting lockout)', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'make a login modal with jwt token authentication and password field',
    useCase: 'feature-implementation',
    targetModel: 'claude',
    tone: 'production',
    framework: 'Next.js + TypeScript'
  });

  assert.ok(result.enhancedPrompt.includes('crypto.timingSafeEqual'), 'Should inject timing-safe comparison');
  assert.ok(result.enhancedPrompt.includes('429 lockout'), 'Should inject rate-limiting lockout');
  assert.ok(result.enhancedPrompt.includes('Toggle password visibility'), 'Should inject password toggle a11y');
  assert.ok(result.improvements.some(i => i.includes('timing-safe')), 'Should record improvement');
});

test('Dynamic safeguards trigger on payments keywords (idempotency, integer currency)', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'create stripe checkout subscription billing api endpoint',
    useCase: 'api-design',
    targetModel: 'gpt4o',
    tone: 'production',
    framework: 'TypeScript / OpenAPI'
  });

  assert.ok(result.enhancedPrompt.includes('Idempotency-Key'), 'Should inject Idempotency-Key requirement');
  assert.ok(result.enhancedPrompt.includes('stripe-signature'), 'Should inject webhook signature verification');
  assert.ok(result.enhancedPrompt.includes('integer minor units'), 'Should inject currency integer precision requirement');
});

test('enhancePromptOffline handles real workspace devops-infra (Better Stack DNS & Keep-Alive)', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'chekc better stack we are getting dns lookup failure',
    useCase: 'devops-infra',
    targetModel: 'gemini',
    tone: 'production',
    framework: 'Cloudflare DNS + Render API'
  });

  assert.ok(result.enhancedPrompt.includes('Cloudflare'), 'Should reference Cloudflare DNS diagnostics');
  assert.ok(result.enhancedPrompt.includes('Better Stack'), 'Should reference Better Stack heartbeat diagnostics');
  assert.ok(result.enhancedPrompt.includes('dig +trace'), 'Should inject terminal verification commands');
});

test('enhancePromptOffline handles real workspace security-privacy (Zero-Trace RAM Storage)', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'Implement a Zero-Trace RAM-only WebSocket system with timing-safe comparisons and auto-burn synchronization',
    useCase: 'security-privacy',
    targetModel: 'claude',
    tone: 'qa-adversarial',
    framework: 'OWASP / Socket.io / WebRTC'
  });

  assert.ok(result.enhancedPrompt.includes('Zero-Trace'), 'Should enforce Zero-Trace RAM storage');
  assert.ok(result.enhancedPrompt.includes('crypto.timingSafeEqual'), 'Should inject timing-safe crypto comparisons');
  assert.ok(result.enhancedPrompt.includes('auto-burn'), 'Should enforce auto-burn synchronization');
});

test('security audits do not demand implementation without approval', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'Audit this WebSocket system for security and privacy issues',
    useCase: 'security-privacy',
    targetModel: 'claude',
    tone: 'production',
    framework: 'OWASP / Socket.io / WebRTC'
  });

  assert.match(result.enhancedPrompt, /READ-ONLY AUDIT/);
  assert.match(result.enhancedPrompt, /UNVERIFIED/);
  assert.doesNotMatch(result.enhancedPrompt, /Implement cryptographic timing-safe comparisons|Architect auto-burn/);
});

test('secretScrubber detects and redacts tokens, keys, and credentials', async () => {
  const { scrubSecrets } = await import('../src/engine/secretScrubber.ts');

  const mockOpenAiKey = ['sk-proj', '1234567890abcdef1234567890'].join('-');
  const mockGhpKey = ['ghp', '123456789012345678901234567890123456'].join('_');
  const dirtyPrompt = `test api with ${mockOpenAiKey} and ${mockGhpKey} and db postgres://usr:pass999@db.prod.internal:5432/main`;
  const scrubResult = scrubSecrets(dirtyPrompt);

  assert.equal(scrubResult.hasSecrets, true);
  assert.equal(scrubResult.totalCount, 3);
  assert.ok(!scrubResult.cleanText.includes(mockOpenAiKey));
  assert.ok(!scrubResult.cleanText.includes(mockGhpKey));
  assert.ok(!scrubResult.cleanText.includes('pass999'));
  assert.ok(scrubResult.cleanText.includes('[REDACTED_OPENAI_API_KEY]'));
  assert.ok(scrubResult.cleanText.includes('[REDACTED_GITHUB_TOKEN]'));
  assert.ok(scrubResult.cleanText.includes('[REDACTED_PASSWORD]'));
});

test('secretScrubber does not double-count assignment-wrapped provider keys', async () => {
  const { scrubSecrets } = await import('../src/engine/secretScrubber.ts');
  const mockOpenAiKey = ['sk-proj', '1234567890abcdef1234567890'].join('-');
  const scrubResult = scrubSecrets(`api_key=${mockOpenAiKey}`);

  assert.equal(scrubResult.totalCount, 1);
  assert.deepEqual(scrubResult.detectedSecrets.map(secret => secret.type), ['OpenAI API Key']);
  assert.equal(scrubResult.cleanText, 'api_key=[REDACTED_OPENAI_API_KEY]');
});

test('secretScrubber redacts values that only start with a placeholder', async () => {
  const { scrubSecrets } = await import('../src/engine/secretScrubber.ts');
  const scrubResult = scrubSecrets('password=[REDACTED_SECRET]hunter2');

  assert.equal(scrubResult.hasSecrets, true);
  assert.equal(scrubResult.totalCount, 1);
  assert.ok(!scrubResult.cleanText.includes('hunter2'));
});

test('enhancePromptOffline redacts sensitive credentials and attaches guardrail telemetry', () => {
  const mockStripeKey = ['sk_live', '123456789012345678901234'].join('_');
  const dirtyPrompt = `connect to Stripe using ${mockStripeKey} and query database postgres://admin:secretPass@localhost:5432/app`;
  const result = enhancePromptOffline({
    rawPrompt: dirtyPrompt,
    useCase: 'api-design',
    targetModel: 'claude',
    tone: 'production',
    framework: 'TypeScript'
  });

  assert.ok(result.scrubbedSecrets && result.scrubbedSecrets.length > 0);
  assert.ok(!result.enhancedPrompt.includes(mockStripeKey));
  assert.ok(!result.enhancedPrompt.includes('secretPass'));
  assert.ok(result.improvements.some(i => i.includes('Redacted')));
});


test('infrastructure readiness audit excludes unrelated auth/payment/code directives', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'Before I close the session, check whether Cloudflare, Render and Supabase are configured correctly and nothing will go down. Review login, password, JWT, API and database references only where relevant to the infrastructure audit.',
    useCase: 'devops-infra',
    targetModel: 'claude',
    tone: 'production',
    framework: 'Cloudflare + Render + Supabase + Better Stack'
  });
  assert.match(result.enhancedPrompt, /audit report|evidence-based audit|READ-ONLY INFRASTRUCTURE AUDIT/i);
  assert.match(result.enhancedPrompt, /read-only/i);
  assert.match(result.enhancedPrompt, /UNVERIFIED/i);
  assert.match(result.enhancedPrompt, /Supabase/i);
  assert.doesNotMatch(result.enhancedPrompt, /Toggle password visibility|crypto\.timingSafeEqual|429 lockout|Idempotency-Key|stripe-signature|Complete, Syntactically Valid Code Blocks/i);
  assert.doesNotMatch(result.enhancedPrompt, /Implement automated heartbeat ping/i);
});

test('authentication safeguards do not leak into infrastructure audits from keyword mentions', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'Audit infrastructure configuration and inspect auth, login, password, JWT and session references as dependencies only.',
    useCase: 'devops-infra',
    targetModel: 'claude',
    tone: 'production'
  });
  assert.doesNotMatch(result.enhancedPrompt, /crypto\.timingSafeEqual|Toggle password visibility|429 lockout/);
});

test('infrastructure audit analysis does not require a keep-alive cron', () => {
  const analysis = analyzeBadPrompt(
    'Audit Cloudflare, Render and Supabase configuration before closing the session',
    'devops-infra'
  );

  assert.ok(!analysis.missingElements.some(item => /keep-alive|heartbeat|cron/i.test(item)));
});

test('infrastructure implementation requests are not converted into read-only audits', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'deploy this websocket app to Render and configure Cloudflare DNS',
    useCase: 'devops-infra',
    targetModel: 'claude',
    tone: 'production',
    framework: 'Render + Cloudflare DNS'
  });

  assert.match(result.enhancedPrompt, /INFRASTRUCTURE IMPLEMENTATION/);
  assert.match(result.enhancedPrompt, /deploy|configuration/i);
  assert.match(result.enhancedPrompt, /verification commands/i);
  assert.doesNotMatch(result.enhancedPrompt, /Task Mode: READ-ONLY INFRASTRUCTURE AUDIT/);
});

test('general explanation requests stay explanatory across wrappers and tones', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'Explain how JWT refresh tokens work',
    useCase: 'general-developer',
    targetModel: 'gpt4o',
    tone: 'step-by-step'
  });

  assert.match(result.enhancedPrompt, /explanation/i);
  assert.doesNotMatch(result.enhancedPrompt, /Execute the implementation|Deliver complete, production-ready code|production-grade code|2\. Implementation|ZERO-STUB DIRECTIVE/);
  assert.deepEqual(result.executionForecast.withHardening.verificationCommands, []);
});

test('code-producing tasks retain verification commands and completeness guards', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'Fix the login endpoint password comparison bug',
    useCase: 'bug-fixing',
    targetModel: 'claude',
    tone: 'production',
    framework: 'TypeScript'
  });

  assert.match(result.enhancedPrompt, /ZERO-STUB DIRECTIVE/);
  assert.match(result.enhancedPrompt, /npx tsc --noEmit/);
});

test('payment safeguards apply to payment code reviews', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'Review this Stripe webhook handler for signature bypass and duplicate charges',
    useCase: 'code-review',
    targetModel: 'claude',
    tone: 'production',
    framework: 'TypeScript / OpenAPI'
  });

  assert.match(result.enhancedPrompt, /Idempotency-Key/);
  assert.match(result.enhancedPrompt, /stripe-signature/);
});

test('offline enhancement scrubs secrets from project context', () => {
  const mockToken = ['ghp', '123456789012345678901234567890123456'].join('_');
  const result = enhancePromptOffline({
    rawPrompt: 'Review this service configuration',
    useCase: 'code-review',
    targetModel: 'claude',
    tone: 'production',
    projectContext: `Repository token: ${mockToken}`
  });

  assert.ok(!result.enhancedPrompt.includes(mockToken));
  assert.ok(!result.projectContext.includes(mockToken));
  assert.ok(result.scrubbedSecrets.some(secret => secret.type === 'GitHub Personal Access Token'));
});

test('audit mode stays non-coding across wrappers tones and forecasts', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'Audit Cloudflare and Render configuration',
    useCase: 'devops-infra',
    targetModel: 'gpt4o',
    tone: 'step-by-step',
    framework: 'Cloudflare + Render'
  });

  assert.doesNotMatch(result.enhancedPrompt, /production-grade code|2\. Implementation|ZERO-STUB DIRECTIVE/);
  assert.match(result.enhancedPrompt, /1\. Scope, 2\. Evidence/);
  assert.ok(!result.executionForecast.withHardening.agentActionPlan.some(item => /Zero-Stub Code Generation/.test(item)));
  assert.match(result.executionForecast.withHardening.expectedOutcome, /audit report/i);
});

test('AI providers receive scrubbed project context and preserve it in results', async () => {
  const originalFetch = globalThis.fetch;
  const mockToken = ['ghp', '123456789012345678901234567890123456'].join('_');

  try {
    for (const modelProvider of ['gemini', 'openai']) {
      let requestBody;
      globalThis.fetch = async (_url, options) => {
        requestBody = JSON.parse(options.body);
        const payload = modelProvider === 'gemini'
          ? { candidates: [{ content: { parts: [{ text: 'enhanced' }] } }] }
          : { choices: [{ message: { content: 'enhanced' } }] };
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      };

      const result = await enhancePromptWithAi({
        rawPrompt: 'Review this service configuration',
        useCase: 'code-review',
        targetModel: 'claude',
        tone: 'production',
        projectContext: `Repository token: ${mockToken}`,
        apiKey: 'test-key',
        modelProvider
      });

      const providerText = modelProvider === 'gemini'
        ? requestBody.contents[0].parts[0].text
        : requestBody.messages[1].content;

      assert.ok(!providerText.includes(mockToken));
      assert.equal(result.projectContext, 'Repository token: [REDACTED_GITHUB_TOKEN]');
      assert.ok(result.scrubbedSecrets.some(secret => secret.type === 'GitHub Personal Access Token'));
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('AI fallback scrubs project context without losing secret metadata', async () => {
  const mockToken = ['ghp', '123456789012345678901234567890123456'].join('_');
  const result = await enhancePromptWithAi({
    rawPrompt: 'Review this service configuration',
    useCase: 'code-review',
    targetModel: 'claude',
    tone: 'production',
    projectContext: `Repository token: ${mockToken}`,
    apiKey: '',
    modelProvider: 'openai'
  });

  assert.ok(!result.enhancedPrompt.includes(mockToken));
  assert.equal(result.projectContext, 'Repository token: [REDACTED_GITHUB_TOKEN]');
  assert.ok(result.scrubbedSecrets.some(secret => secret.type === 'GitHub Personal Access Token'));
});

test('task intent uses leading phrases instead of incidental keywords', () => {
  assert.equal(classifyTaskIntent('deploy this app then check the health endpoint', 'general-developer'), 'implementation');
  assert.equal(classifyTaskIntent('create a dropdown with three options', 'general-developer'), 'implementation');
  assert.equal(classifyTaskIntent('build an outline component', 'general-developer'), 'implementation');
  assert.equal(classifyTaskIntent('how to implement JWT refresh tokens', 'general-developer'), 'explanation');
  assert.equal(classifyTaskIntent('Secure this WebSocket application', 'security-privacy'), 'implementation');
  assert.equal(classifyTaskIntent('Create a plan for migrating to Kubernetes', 'general-developer'), 'planning');
  assert.equal(classifyTaskIntent('Help me understand how Cloudflare DNS proxying works', 'devops-infra'), 'explanation');
  assert.equal(classifyTaskIntent('Create a dashboard to help me understand expenses', 'general-developer'), 'implementation');
  assert.equal(classifyTaskIntent('Create a plan for unit testing the parser', 'unit-testing'), 'planning');
  assert.equal(classifyTaskIntent('Create a detailed plan for the migration', 'general-developer'), 'planning');
  assert.equal(classifyTaskIntent('Explain how Playwright assertions work', 'ui-testing'), 'explanation');
  assert.equal(classifyTaskIntent('Analyze this Dockerfile for security issues', 'devops-docker'), 'audit');
  assert.equal(classifyTaskIntent('Find and fix the login bug', 'bug-fixing'), 'debugging');
  assert.equal(classifyTaskIntent('Check and fix the failing test', 'ui-testing'), 'testing');
  assert.equal(classifyTaskIntent('Can you please explain how query indexes work', 'db-optimization'), 'explanation');
  assert.equal(classifyTaskIntent('Write a summary of this PR', 'general-developer'), 'explanation');
  assert.equal(classifyTaskIntent('Generate a comparison of Redis and Memcached', 'general-developer'), 'research');
  assert.equal(classifyTaskIntent('Create a comparison of Redis and Memcached', 'general-developer'), 'research');
  assert.equal(classifyTaskIntent('Write a concise summary of this PR', 'general-developer'), 'explanation');
  assert.equal(classifyTaskIntent('Generate a plan for the migration', 'general-developer'), 'planning');
  assert.equal(classifyTaskIntent('Please generate a detailed audit report', 'general-developer'), 'audit');
  assert.equal(classifyTaskIntent('Audit this application and create a report', 'security-privacy'), 'audit');
  assert.equal(classifyTaskIntent('Optimize this Dockerfile to reduce image size', 'devops-docker'), 'optimization');
  assert.equal(classifyTaskIntent('  Create a plan for migrating to Kubernetes', 'general-developer'), 'planning');
  assert.equal(classifyTaskIntent('Write an audit report', 'general-developer'), 'audit');
  assert.equal(classifyTaskIntent('Create an audit report', 'general-developer'), 'audit');
  assert.equal(classifyTaskIntent('Audit this app and create an audit report', 'security-privacy'), 'audit');
  assert.equal(classifyTaskIntent('Audit this application and create a report, then fix any critical issues', 'security-privacy'), 'implementation');
  assert.equal(classifyTaskIntent('Reduce Docker image size', 'devops-docker'), 'optimization');
  assert.equal(classifyTaskIntent('Reduce the size of the Docker image', 'devops-docker'), 'optimization');
  assert.equal(classifyTaskIntent('Make this Docker image smaller', 'devops-docker'), 'optimization');
  assert.equal(classifyTaskIntent('Before closing, audit the app and fix critical issues', 'security-privacy'), 'implementation');
  assert.equal(classifyTaskIntent('Audit this application and write a patch for the critical issues', 'security-privacy'), 'implementation');
  assert.equal(classifyTaskIntent('Explain how JWT refresh works and implement rate limiting', 'general-developer'), 'implementation');
  assert.equal(classifyTaskIntent('Create an audit of the Cloudflare configuration', 'devops-infra'), 'audit');
  assert.equal(classifyTaskIntent('Write a review of this pull request', 'code-review'), 'review');
  assert.equal(classifyTaskIntent('Before I close the session, check whether Cloudflare and Render are configured correctly', 'devops-infra'), 'audit');
  assert.equal(classifyTaskIntent('Create a detailed step-by-step implementation plan for the migration', 'general-developer'), 'planning');
  assert.equal(classifyTaskIntent('Audit this application and create a list of vulnerabilities', 'security-privacy'), 'audit');
  assert.equal(classifyTaskIntent('Review this code and create a table of findings', 'code-review'), 'review');
  assert.equal(classifyTaskIntent('Create a report on the audit findings', 'general-developer'), 'audit');
  assert.equal(classifyTaskIntent('Write a security assessment', 'security-privacy'), 'audit');
  assert.equal(classifyTaskIntent('Develop a migration strategy', 'general-developer'), 'planning');
  assert.equal(classifyTaskIntent('Why is my login failing?', 'bug-fixing'), 'explanation');
  assert.equal(classifyTaskIntent("Reduce this Docker image's size", 'devops-docker'), 'optimization');
  assert.equal(classifyTaskIntent('Reduce the size of this Docker image', 'devops-docker'), 'optimization');
  assert.equal(classifyTaskIntent('Shrink the Docker image', 'devops-docker'), 'optimization');
  assert.equal(classifyTaskIntent('Prepare a security assessment', 'security-privacy'), 'audit');
  assert.equal(classifyTaskIntent('Write a root cause analysis of the outage', 'bug-fixing'), 'explanation');
  assert.equal(classifyTaskIntent('Develop a performance optimization strategy', 'general-developer'), 'planning');
  assert.equal(classifyTaskIntent('Audit this application and create a remediation plan', 'security-privacy'), 'audit');
  assert.equal(classifyTaskIntent('Audit this Dockerfile and optimize image size', 'devops-docker'), 'optimization');
  assert.equal(classifyTaskIntent('Review this code and optimize the slow query', 'code-review'), 'optimization');
  assert.equal(classifyTaskIntent('Create a table component', 'feature-implementation'), 'implementation');
  assert.equal(classifyTaskIntent('Write a summary generator', 'general-developer'), 'implementation');
  assert.equal(classifyTaskIntent('Create a comparison tool', 'general-developer'), 'implementation');
  assert.equal(classifyTaskIntent('make a github action that runs tests and linter on every pull request', 'devops-docker'), 'implementation');
  assert.equal(classifyTaskIntent('give me a regex for validating email addresses', 'general-developer'), 'implementation');
  assert.equal(classifyTaskIntent('Create an audit tool', 'feature-implementation'), 'implementation');
  assert.equal(classifyTaskIntent('Create a plan component', 'feature-implementation'), 'implementation');
  assert.equal(classifyTaskIntent('Create a review dashboard', 'feature-implementation'), 'implementation');
  assert.equal(classifyTaskIntent('Review this code and create a table component', 'code-review'), 'implementation');
});

test('devops explanation requests stay explanatory', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'Explain how Cloudflare DNS proxying works',
    useCase: 'devops-infra',
    targetModel: 'claude',
    tone: 'production',
    framework: 'Cloudflare DNS'
  });

  assert.match(result.enhancedPrompt, /INFRASTRUCTURE EXPLANATION/);
  assert.match(result.enhancedPrompt, /Explain the requested concepts clearly/);
  assert.doesNotMatch(result.enhancedPrompt, /Implement only the requested infrastructure configuration|Task Mode: INFRASTRUCTURE IMPLEMENTATION/);
});

test('domain use cases do not contradict recognized non-code intents', () => {
  const cases = [
    {
      rawPrompt: 'Explain how JWT refresh tokens work',
      useCase: 'security-privacy',
      forbidden: /Implement cryptographic timing-safe comparisons|Architect auto-burn/
    },
    {
      rawPrompt: 'Explain how multi-stage Docker builds work',
      useCase: 'devops-docker',
      forbidden: /Author a production-hardened, multi-stage Dockerfile/
    },
    {
      rawPrompt: 'Explain when to refactor a large React component',
      useCase: 'code-refactoring',
      forbidden: /Refactor the specified code targeting/
    }
  ];

  for (const testCase of cases) {
    const result = enhancePromptOffline({
      rawPrompt: testCase.rawPrompt,
      useCase: testCase.useCase,
      targetModel: 'claude',
      tone: 'production',
      framework: 'TypeScript'
    });

    assert.match(result.enhancedPrompt, /explanation/i);
    assert.doesNotMatch(result.enhancedPrompt, testCase.forbidden);
    assert.doesNotMatch(result.enhancedPrompt, /ZERO-STUB DIRECTIVE/);
  }
});

test('analysis only reports task-relevant defects for non-code requests', () => {
  const devopsExplanation = analyzeBadPrompt('Explain how Cloudflare DNS proxying works', 'devops-infra');
  assert.ok(!devopsExplanation.missingElements.some(item => /implementation or configuration action/.test(item)));

  const securityAudit = analyzeBadPrompt('Audit the application for security and privacy issues', 'security-privacy');
  assert.ok(!securityAudit.missingElements.some(item => /Zero-Trace|WebSocket room authorization/.test(item)));
});

test('code reviews use review criteria instead of implementation directives', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'Review this Stripe webhook handler for signature bypass and duplicate charges',
    useCase: 'code-review',
    targetModel: 'claude',
    tone: 'production',
    framework: 'TypeScript'
  });

  assert.match(result.enhancedPrompt, /Verify charge and refund mutations use `Idempotency-Key`/);
  assert.match(result.enhancedPrompt, /Verify webhook signatures use the raw request body/);
  assert.doesNotMatch(result.enhancedPrompt, /Mandate idempotency: inject|ZERO-STUB DIRECTIVE|DEFENSIVE PROGRAMMING/);
});

test('review and adversarial tones use task-appropriate phases and edge cases', () => {
  const review = enhancePromptOffline({
    rawPrompt: 'Review this service configuration',
    useCase: 'code-review',
    targetModel: 'claude',
    tone: 'step-by-step'
  });
  assert.match(review.enhancedPrompt, /1\. Scope, 2\. Evidence/);
  assert.doesNotMatch(review.enhancedPrompt, /1\. Setup, 2\. Implementation/);
  assert.doesNotMatch(review.enhancedPrompt, /Provide exact refactored code diffs showing the corrected implementation/);

  const explanation = enhancePromptOffline({
    rawPrompt: 'Explain how JWT refresh tokens work',
    useCase: 'general-developer',
    targetModel: 'claude',
    tone: 'qa-adversarial'
  });
  assert.match(explanation.enhancedPrompt, /counterexamples/);
  assert.doesNotMatch(explanation.enhancedPrompt, /buffer overflow|spam clicks/);
});

test('offline enhancement scrubs secrets from framework', () => {
  const mockToken = ['ghp', '123456789012345678901234567890123456'].join('_');
  const result = enhancePromptOffline({
    rawPrompt: 'Review this service configuration',
    useCase: 'code-review',
    targetModel: 'claude',
    tone: 'production',
    framework: `TypeScript token ${mockToken}`
  });

  assert.ok(!result.enhancedPrompt.includes(mockToken));
  assert.ok(!result.framework.includes(mockToken));
  assert.ok(result.scrubbedSecrets.some(secret => secret.type === 'GitHub Personal Access Token'));
});

test('AI providers scrub framework secrets and attach task-aware forecasts', async () => {
  const originalFetch = globalThis.fetch;
  const mockToken = ['ghp', '123456789012345678901234567890123456'].join('_');

  try {
    for (const modelProvider of ['gemini', 'openai']) {
      let requestBody;
      globalThis.fetch = async (_url, options) => {
        requestBody = JSON.parse(options.body);
        const payload = modelProvider === 'gemini'
          ? { candidates: [{ content: { parts: [{ text: 'enhanced' }] } }] }
          : { choices: [{ message: { content: 'enhanced' } }] };
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      };

      const result = await enhancePromptWithAi({
        rawPrompt: 'Explain how JWT refresh tokens work',
        useCase: 'general-developer',
        targetModel: 'claude',
        tone: 'production',
        framework: `TypeScript token ${mockToken}`,
        apiKey: 'test-key',
        modelProvider
      });

      const providerText = modelProvider === 'gemini'
        ? requestBody.contents[0].parts[0].text
        : requestBody.messages[1].content;

      assert.ok(!providerText.includes(mockToken));
      assert.ok(!result.framework.includes(mockToken));
      assert.ok(result.executionForecast);
      assert.match(result.executionForecast.withHardening.expectedOutcome, /task-appropriate deliverable/i);
      assert.deepEqual(result.executionForecast.withHardening.verificationCommands, []);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('read-only Docker audits use static verification commands', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'Analyze this Dockerfile for security and reliability issues',
    useCase: 'devops-docker',
    targetModel: 'claude',
    tone: 'production',
    framework: 'Docker'
  });

  assert.match(result.enhancedPrompt, /READ-ONLY AUDIT/);
  assert.match(result.enhancedPrompt, /hadolint Dockerfile/);
  assert.match(result.enhancedPrompt, /trivy config Dockerfile/);
  assert.doesNotMatch(result.enhancedPrompt, /docker build|docker run/);
});

test('safeguard matchers avoid unrelated UI and dashboard keywords', () => {
  const cases = [
    {
      rawPrompt: 'Create a responsive container component',
      forbidden: /multi-stage Docker|USER node|HEALTHCHECK/
    },
    {
      rawPrompt: 'Build a token usage dashboard',
      forbidden: /crypto\.timingSafeEqual|Toggle password visibility|429 lockout/
    },
    {
      rawPrompt: 'Create an accessible toast notification',
      forbidden: /trap keyboard focus|background scroll/
    }
  ];

  for (const testCase of cases) {
    const result = enhancePromptOffline({
      rawPrompt: testCase.rawPrompt,
      useCase: 'general-developer',
      targetModel: 'claude',
      tone: 'production',
      framework: 'React'
    });

    assert.doesNotMatch(result.enhancedPrompt, testCase.forbidden);
  }
});

test('non-code overrides clear stale implementation improvements', () => {
  for (const useCase of ['security-privacy', 'devops-docker', 'code-refactoring']) {
    const result = enhancePromptOffline({
      rawPrompt: 'Explain how this works',
      useCase,
      targetModel: 'claude',
      tone: 'production',
      framework: 'TypeScript'
    });

    assert.ok(!result.improvements.some(item => /Zero-Trace|Dockerfile|Single Responsibility|auto-burn|timing-safe/.test(item)));
    assert.ok(!result.executionForecast.withHardening.enforcedGuarantees.some(item => /Zero-Trace|Dockerfile|Single Responsibility|auto-burn|timing-safe/.test(item)));
  }
});

test('security audit forecasts do not include infrastructure keep-alive guarantees', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'Audit this application for security and privacy issues',
    useCase: 'security-privacy',
    targetModel: 'claude',
    tone: 'production',
    framework: 'TypeScript'
  });

  assert.ok(!result.executionForecast.withHardening.enforcedGuarantees.some(item => /keep-alive|inactivity|provider limits/i.test(item)));
  assert.ok(!result.executionForecast.withoutHardening.likelyPitfalls.some(item => /keep-alive|heartbeat/i.test(item)));
});

test('non-code analysis avoids code-only defect wording', () => {
  const analysis = analyzeBadPrompt('Explain how JWT refresh tokens work', 'general-developer');
  assert.ok(!analysis.missingElements.some(item => /negative tests|failure handlers/.test(item)));

  const playwrightExplanation = analyzeBadPrompt('Explain how Playwright assertions work', 'ui-testing');
  assert.ok(!playwrightExplanation.missingElements.some(item => /locator strategy|network mocking|accessibility/.test(item)));

  const unitTestPlan = analyzeBadPrompt('Create a plan for unit testing the parser', 'unit-testing');
  assert.ok(!unitTestPlan.missingElements.some(item => /mock specifications/.test(item)));
});

test('API code reviews describe concurrency risk without directing implementation', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'Review this REST API endpoint for concurrency issues',
    useCase: 'code-review',
    targetModel: 'claude',
    tone: 'production',
    framework: 'TypeScript / OpenAPI'
  });

  assert.match(result.enhancedPrompt, /Concurrent mutations lack optimistic concurrency protection/);
  assert.doesNotMatch(result.enhancedPrompt, /implement ETag/);
});

test('GitHub Actions requests auto-detect and use workflow commands', () => {
  for (const rawPrompt of [
    'make a github action that runs tests and linter on every pull request',
    'Create a GitHub Actions workflow'
  ]) {
    const useCase = inferUseCase(rawPrompt);
    assert.equal(useCase, 'devops-docker');
    const result = enhancePromptOffline({
      rawPrompt,
      useCase,
      targetModel: 'claude',
      tone: 'production'
    });
    assert.match(result.enhancedPrompt, /GitHub Actions workflow/);
    assert.match(result.enhancedPrompt, /actionlint/);
    assert.doesNotMatch(result.enhancedPrompt, /docker build|docker run/);
  }
});

test('GitHub Actions samples produce workflow instructions instead of Dockerfiles', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'make a github action that runs tests and linter on every pull request',
    useCase: 'devops-docker',
    targetModel: 'claude',
    tone: 'production',
    framework: 'GitHub Actions + Docker'
  });

  assert.match(result.enhancedPrompt, /GitHub Actions workflow/);
  assert.match(result.enhancedPrompt, /ZERO-STUB DIRECTIVE/);
  assert.doesNotMatch(result.enhancedPrompt, /Author a production-hardened, multi-stage Dockerfile/);
});

test('Docker optimization requests retain optimization guidance and verification', () => {
  for (const framework of ['Docker', 'GitHub Actions + Docker']) {
    const result = enhancePromptOffline({
      rawPrompt: 'Optimize this Dockerfile to reduce image size',
      useCase: 'devops-docker',
      targetModel: 'claude',
      tone: 'production',
      framework
    });

    assert.match(result.enhancedPrompt, /baseline for image size/i);
    assert.ok(result.improvements.some(item => /measured Docker image and build optimization analysis/i.test(item)));
    assert.ok(result.executionForecast.withHardening.verificationCommands.length > 0);
    assert.doesNotMatch(result.enhancedPrompt, /Create a GitHub Actions workflow/);
  }
});

test('Docker-family audits select static commands for the actual target', () => {
  const pythonDocker = enhancePromptOffline({
    rawPrompt: 'Analyze this Dockerfile for security issues',
    useCase: 'devops-docker',
    targetModel: 'claude',
    tone: 'production',
    framework: 'Python + Docker'
  });
  assert.match(pythonDocker.enhancedPrompt, /hadolint Dockerfile/);
  assert.doesNotMatch(pythonDocker.enhancedPrompt, /pytest -v|mypy src/);

  const helm = enhancePromptOffline({
    rawPrompt: 'Audit this Helm chart for security issues',
    useCase: 'devops-docker',
    targetModel: 'claude',
    tone: 'production',
    framework: 'Kubernetes + Helm'
  });
  assert.match(helm.enhancedPrompt, /helm lint/);
  assert.match(helm.enhancedPrompt, /kubeconform -strict/);
  assert.doesNotMatch(helm.enhancedPrompt, /hadolint Dockerfile|docker compose config/);
});

test('audit verification commands follow the requested artifact', () => {
  const terraform = enhancePromptOffline({
    rawPrompt: 'Audit this Terraform configuration for security issues',
    useCase: 'devops-docker',
    targetModel: 'claude',
    tone: 'production',
    framework: 'Docker'
  });
  assert.match(terraform.enhancedPrompt, /terraform fmt -check/);
  assert.doesNotMatch(terraform.enhancedPrompt, /hadolint Dockerfile|trivy config Dockerfile/);

  const workflow = enhancePromptOffline({
    rawPrompt: 'Audit this GitHub Actions workflow for security issues',
    useCase: 'devops-docker',
    targetModel: 'claude',
    tone: 'production',
    framework: 'GitHub Actions + Docker'
  });
  assert.match(workflow.enhancedPrompt, /actionlint/);
  assert.doesNotMatch(workflow.enhancedPrompt, /hadolint Dockerfile|trivy config Dockerfile/);

  const dockerfile = enhancePromptOffline({
    rawPrompt: 'Audit this Dockerfile for security issues',
    useCase: 'devops-docker',
    targetModel: 'claude',
    tone: 'production',
    framework: 'Docker'
  });
  assert.match(dockerfile.enhancedPrompt, /hadolint Dockerfile/);
  assert.doesNotMatch(dockerfile.enhancedPrompt, /docker compose config/);

  const compose = enhancePromptOffline({
    rawPrompt: 'Audit this Docker Compose configuration',
    useCase: 'devops-docker',
    targetModel: 'claude',
    tone: 'production',
    framework: 'Docker Compose'
  });
  assert.match(compose.enhancedPrompt, /docker compose config/);
  assert.doesNotMatch(compose.enhancedPrompt, /hadolint Dockerfile|trivy config Dockerfile/);
});

test('infrastructure commands are not inferred from unrelated auto-detected prompts', () => {
  const cases = [
    { prompt: 'Review this React render function for bugs', forbidden: /dig \+trace|curl -Iv|nslookup -type=cname/ },
    { prompt: 'Review the render method in this service', forbidden: /dig \+trace|curl -Iv|nslookup -type=cname/ },
    { prompt: 'Build a dashboard to render API data', forbidden: /dig \+trace|curl -Iv|nslookup -type=cname/ },
    { prompt: 'Create a React component to render API responses', forbidden: /dig \+trace|curl -Iv|nslookup -type=cname/ },
    { prompt: 'Create a React signup workflow', forbidden: /actionlint|yamllint/ },
    { prompt: 'Fix the email-compose function', forbidden: /docker compose config/ }
  ];

  for (const testCase of cases) {
    const useCase = inferUseCase(testCase.prompt);
    assert.ok(!['devops-infra', 'devops-docker'].includes(useCase));
    const result = enhancePromptOffline({
      rawPrompt: testCase.prompt,
      useCase,
      targetModel: 'claude',
      tone: 'production'
    });
    assert.doesNotMatch(result.enhancedPrompt, testCase.forbidden);
  }
});

test('React render reviews do not receive Render infrastructure commands', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'Review this React render function for bugs',
    useCase: 'code-review',
    targetModel: 'claude',
    tone: 'production',
    framework: 'React + TypeScript'
  });

  assert.doesNotMatch(result.enhancedPrompt, /dig \+trace|curl -Iv|nslookup -type=cname/);
});

test('Helm audits infer the target and use Helm verification commands', () => {
  const rawPrompt = 'Audit this Helm chart for security issues';
  const useCase = inferUseCase(rawPrompt);
  assert.equal(useCase, 'devops-docker');

  const result = enhancePromptOffline({
    rawPrompt,
    useCase,
    targetModel: 'claude',
    tone: 'production'
  });

  assert.match(result.enhancedPrompt, /helm lint/);
  assert.match(result.enhancedPrompt, /kubeconform -strict/);
  assert.doesNotMatch(result.enhancedPrompt, /hadolint Dockerfile|docker compose config|npx tsc --noEmit/);
});

test('compound audit report requests stay read-only', () => {
  const result = enhancePromptOffline({
    rawPrompt: 'Audit this application and create a report',
    useCase: 'security-privacy',
    targetModel: 'claude',
    tone: 'production',
    framework: 'TypeScript'
  });

  assert.match(result.enhancedPrompt, /READ-ONLY AUDIT/);
  assert.doesNotMatch(result.enhancedPrompt, /ZERO-STUB DIRECTIVE|Implement cryptographic timing-safe comparisons/);
});

test('AI forecasts normalize leading whitespace before intent classification', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: 'enhanced' } }] }), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });

  try {
    const result = await enhancePromptWithAi({
      rawPrompt: '  Create a plan for migrating to Kubernetes',
      useCase: 'general-developer',
      targetModel: 'claude',
      tone: 'production',
      apiKey: 'test-key',
      modelProvider: 'openai'
    });

    assert.match(result.executionForecast.withHardening.expectedOutcome, /task-appropriate deliverable/i);
    assert.ok(!result.executionForecast.withHardening.agentActionPlan.some(item => /Scoped Implementation/.test(item)));
    assert.deepEqual(result.executionForecast.withHardening.verificationCommands, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('payment safeguards apply to general implementation and refactoring tasks', () => {
  for (const useCase of ['general-developer', 'code-refactoring']) {
    const result = enhancePromptOffline({
      rawPrompt: 'Implement Stripe payment charges and refunds',
      useCase,
      targetModel: 'claude',
      tone: 'production',
      framework: 'TypeScript'
    });

    assert.match(result.enhancedPrompt, /Idempotency-Key/);
    assert.match(result.enhancedPrompt, /stripe-signature/);
  }
});
