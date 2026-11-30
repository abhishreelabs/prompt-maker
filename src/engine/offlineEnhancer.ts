import type { PromptTone, TargetModel, UseCaseId, PromptTransformationResult } from '../types/index.ts';
import { MODEL_PRESETS } from '../data/models.ts';
import { analyzeBadPrompt, isRenderProviderPrompt } from './promptAnalyzer.ts';
import { generateExecutionForecast } from './forecastGenerator.ts';
import { scrubSecrets } from './secretScrubber.ts';
import { classifyTaskIntent, isCodeTaskIntent, type TaskIntent } from './taskIntent.ts';

interface EnhanceParams {
  rawPrompt: string;
  useCase: UseCaseId;
  targetModel: TargetModel;
  tone: PromptTone;
  framework?: string;
  projectContext?: string;
}

interface DynamicSafeguard {
  matcher: RegExp;
  categoryName: string;
  instructions: string[];
  reviewInstructions: string[];
  edgeCases: string[];
  reviewEdgeCases?: string[];
  constraints?: string[];
  improvementText: string;
}

export function getVerificationCommands(framework: string, useCase: UseCaseId, taskIntent?: TaskIntent, rawPrompt = ''): string[] {
  const fw = framework.toLowerCase();
  const promptTarget = rawPrompt.toLowerCase();
  if (taskIntent === 'audit' || taskIntent === 'review') {
    if (promptTarget.includes('terraform') || promptTarget.includes('.tf')) {
      return [
        '# 1. Check Terraform formatting without changing files:',
        'terraform fmt -check -recursive',
        '# 2. Validate Terraform configuration:',
        'terraform validate',
        '# 3. Run Terraform lint checks:',
        'tflint --recursive'
      ];
    }
    if (promptTarget.includes('github action') || promptTarget.includes('github actions') || promptTarget.includes('github workflow') || promptTarget.includes('.github/workflows') || promptTarget.includes('actions workflow') || promptTarget.includes('ci workflow') || promptTarget.includes('workflow file') || promptTarget.includes('workflow yaml')) {
      return [
        '# 1. Lint GitHub Actions workflows:',
        'actionlint',
        '# 2. Check workflow YAML syntax:',
        'yamllint .github/workflows'
      ];
    }
    if (promptTarget.includes('helm')) {
      return [
        '# 1. Lint the Helm chart without applying it:',
        'helm lint .',
        '# 2. Render manifests without applying them:',
        'helm template . > /dev/null',
        '# 3. Validate rendered manifests:',
        'helm template . | kubeconform -strict'
      ];
    }
    if (promptTarget.includes('kubernetes') || promptTarget.includes('k8s')) {
      return [
        '# 1. Validate Kubernetes manifests without applying them:',
        'kubeconform -strict manifests/',
        '# 2. Perform a client-side dry-run without changing the cluster:',
        'kubectl apply --dry-run=client -f manifests/'
      ];
    }
    if (/\b(?:docker\s+compose|docker-compose|compose\s+(?:file|configuration|config))\b/i.test(promptTarget)) {
      return [
        '# 1. Validate Compose configuration without starting services:',
        'docker compose config --quiet'
      ];
    }
    if (promptTarget.includes('dockerfile') || promptTarget.includes('docker')) {
      return [
        '# 1. Lint the Dockerfile without building it:',
        'hadolint Dockerfile',
        '# 2. Scan the Dockerfile for configuration issues:',
        'trivy config Dockerfile'
      ];
    }
    if (promptTarget.includes('cloudflare') || promptTarget.includes('dns') || isRenderProviderPrompt(rawPrompt) || promptTarget.includes('supabase') || promptTarget.includes('better stack')) {
      return [
        '# 1. Trace authoritative DNS resolution path:',
        'dig +trace api.yourdomain.com',
        '# 2. Check HTTP status, SSL certificate, and response headers:',
        'curl -Iv https://api.yourdomain.com/health',
        '# 3. Verify DNS CNAME record propagation globally:',
        'nslookup -type=cname api.yourdomain.com 1.1.1.1'
      ];
    }
    return [];
  }
  if (/github action|github actions|github workflow|\.github\/workflows|actions workflow|ci workflow|workflow file|workflow yaml/i.test(rawPrompt)) {
    return [
      '# 1. Lint GitHub Actions workflows:',
      'actionlint',
      '# 2. Check workflow YAML syntax:',
      'yamllint .github/workflows'
    ];
  }
  if (/\bhelm\b/i.test(rawPrompt)) {
    return [
      '# 1. Lint the Helm chart:',
      'helm lint .',
      '# 2. Render manifests without applying them:',
      'helm template . > /dev/null',
      '# 3. Validate rendered manifests:',
      'helm template . | kubeconform -strict'
    ];
  }
  if (fw.includes('cypress')) {
    return [
      '# 1. Run Cypress tests headless in Chrome:',
      'npx cypress run --spec "cypress/e2e/**/*.cy.ts" --browser chrome',
      '# 2. Open Cypress interactive runner:',
      'npx cypress open'
    ];
  }
  if (fw.includes('python') || fw.includes('pytest') || fw.includes('fastapi') || fw.includes('django')) {
    return [
      '# 1. Run pytest with code coverage & verbose failure trace:',
      'pytest -v --cov=src --cov-report=term-missing',
      '# 2. Run type checking with mypy:',
      'mypy src/ --strict'
    ];
  }
  if (fw.includes('playwright')) {
    return [
      '# 1. Run Playwright UI inspector with time-travel debugger:',
      'npx playwright test --ui',
      '# 2. Run headed test against specific file:',
      'npx playwright test tests/e2e/login.spec.ts --headed --project=chromium',
      '# 3. Run accessibility audit assertions (axe-core):',
      'npx playwright test tests/e2e/a11y.spec.ts'
    ];
  }
  if (fw.includes('vitest')) {
    return [
      '# 1. Run Vitest with coverage report:',
      'npx vitest run --coverage',
      '# 2. Run tests in watch mode for fast TDD iteration:',
      'npx vitest run --reporter=verbose'
    ];
  }
  if (fw.includes('jest')) {
    return [
      '# 1. Run Jest with coverage report:',
      'npx jest --coverage --runInBand',
      '# 2. Run Jest in watch mode:',
      'npx jest --watch'
    ];
  }
  if (useCase === 'ui-testing') {
    return [
      '# 1. Run Playwright UI inspector with time-travel debugger:',
      'npx playwright test --ui',
      '# 2. Run headed test against specific file:',
      'npx playwright test tests/e2e/login.spec.ts --headed --project=chromium',
      '# 3. Run accessibility audit assertions (axe-core):',
      'npx playwright test tests/e2e/a11y.spec.ts'
    ];
  }
  if (useCase === 'unit-testing') {
    return [
      '# 1. Run unit test suite with coverage report:',
      'npm test -- --coverage --runInBand',
      '# 2. Run tests in watch mode for fast TDD iteration:',
      'npx vitest run --reporter=verbose'
    ];
  }
  if (useCase === 'devops-docker' || fw.includes('docker')) {
    return [
      '# 1. Build hardened multi-stage Docker image:',
      'docker build --no-cache -t app:latest .',
      '# 2. Inspect image layer sizes & security vulnerabilities:',
      'docker history app:latest',
      '# 3. Run container locally with healthcheck polling:',
      'docker run --rm -d -p 3000:3000 --name test-app app:latest && docker inspect --format="{{json .State.Health}}" test-app'
    ];
  }
  if (useCase === 'devops-infra' || fw.includes('cloudflare') || fw.includes('dns')) {
    return [
      '# 1. Trace authoritative DNS resolution path:',
      'dig +trace api.yourdomain.com',
      '# 2. Check HTTP status, SSL certificate, and response headers:',
      'curl -Iv https://api.yourdomain.com/health',
      '# 3. Verify DNS CNAME record propagation globally:',
      'nslookup -type=cname api.yourdomain.com 1.1.1.1'
    ];
  }
  if (useCase === 'db-optimization' || fw.includes('postgres') || fw.includes('sql')) {
    return [
      '# 1. Run EXPLAIN ANALYZE on query with buffer cache stats:',
      'EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS) SELECT ...',
      '# 2. Check index hit ratios and sequential scan counts:',
      'SELECT relname, seq_scan, idx_scan FROM pg_stat_user_tables;'
    ];
  }
  if (useCase === 'webrtc-video' || fw.includes('webrtc')) {
    return [
      '# 1. Test WebRTC ICE candidate gathering and STUN/TURN latency:',
      'npx playwright test tests/webrtc/ice-connection.spec.ts',
      '# 2. Check local fake media stream permissions in headless browser:',
      'npx playwright test --use-fake-ui-for-media-stream --use-fake-device-for-media-stream'
    ];
  }
  if (useCase === 'pdf-document-ai' || fw.includes('pdf') || fw.includes('ocr')) {
    return [
      '# 1. Run PDF extraction and OCR pipeline benchmark:',
      'pytest tests/test_pdf_extractor.py -v',
      '# 2. Validate JSON schema extraction conformance against rubric:',
      'python -m src.evaluator --input sample_exam.pdf --schema rubric.json'
    ];
  }
  if (useCase === 'social-automation') {
    return [
      '# 1. Run OAuth 2.0 PKCE token refresh mock test:',
      'npm test tests/oauth-refresh.test.ts',
      '# 2. Test rate-limit backoff retry queue under simulated 429 throttling:',
      'npm test tests/rate-limiter.test.ts'
    ];
  }
  if (useCase === 'iot-terrace-farming' || fw.includes('mqtt')) {
    return [
      '# 1. Test weather forecast API irrigation suppression rule:',
      'npm test tests/irrigation-rules.test.ts',
      '# 2. Verify MQTT QoS 1 message persistence during connection flap:',
      'npm test tests/mqtt-telemetry.test.ts'
    ];
  }
  if (useCase === 'multi-tenant-branding' || fw.includes('rls')) {
    return [
      '# 1. Test edge middleware tenant hostname routing:',
      'npm test tests/tenant-middleware.test.ts',
      '# 2. Verify PostgreSQL Row Level Security (RLS) tenant isolation:',
      'npx prisma test --preview-feature'
    ];
  }
  if (useCase === 'state-cache-invalidation' || fw.includes('react query') || fw.includes('tanstack')) {
    return [
      '# 1. Run React Query mutation invalidation integration test:',
      'npm test tests/cache-invalidation.test.tsx',
      '# 2. Verify optimistic rollback snapshot on network drop:',
      'npx vitest run tests/optimistic-updates.test.tsx'
    ];
  }
  if (useCase === 'monorepo-branch-split' || fw.includes('turbo')) {
    return [
      '# 1. Run monorepo boundary linter (no internal imports in landing):',
      'npx turbo lint',
      '# 2. Verify landing page client bundle size is under 150KB:',
      'npx @next/bundle-analyzer'
    ];
  }
  if (useCase === 'mobile-touch-qa' || fw.includes('mobile')) {
    return [
      '# 1. Run mobile touch target audit (minimum 44x44px):',
      'npx playwright test tests/mobile-a11y.spec.ts --project="Mobile Chrome"',
      '# 2. Run soft keyboard viewport squish test (iPhone 14):',
      'npx playwright test tests/mobile-keyboard.spec.ts --project="Mobile Safari"'
    ];
  }
  if (useCase === 'local-cloud-emulation' || fw.includes('floci') || fw.includes('localstack')) {
    return [
      '# 1. Verify Floci / LocalStack container services are healthy:',
      'docker compose ps && awslocal s3 ls',
      '# 2. Test S3 presigned URL generation and upload locally:',
      'npm test tests/local-s3-upload.test.ts'
    ];
  }
  if (useCase === 'patent-compliance') {
    return [
      '# 1. Run license compliance audit for copyleft GPL/AGPL packages:',
      'npx license-checker --onlyAllow "MIT;Apache-2.0;BSD-3-Clause;ISC"',
      '# 2. Verify patent claim traceability documentation coverage:',
      'npm run audit:ip-compliance'
    ];
  }
  // Default TypeScript / JavaScript commands
  return [
    '# 1. Run TypeScript type check in strict mode:',
    'npx tsc --noEmit',
    '# 2. Run linter and formatting check:',
    'npm run lint',
    '# 3. Execute test suite:',
    'npm test'
  ];
}

const DYNAMIC_SAFEGUARDS: DynamicSafeguard[] = [
  {
    matcher: /\b(auth|login|signin|signup|register|jwt|password|session|oauth|credentials|cookie|access token|refresh token|auth token|bearer token|api token|session token)\b/i,
    categoryName: 'Authentication & Session Security',
    instructions: [
      'Enforce cryptographic timing-safe comparisons (`crypto.timingSafeEqual`) for passwords/tokens to eliminate timing attack side-channels.',
      'Implement brute-force lockout / rate-limiting (e.g. 5 failed attempts per IP/account triggers HTTP 429 lockout with Retry-After header).',
      'Enforce accessible password inputs: include an accessible password visibility toggle button (`aria-label="Toggle password visibility"`).'
    ],
    reviewInstructions: [
      'Verify password and token comparisons use timing-safe primitives such as `crypto.timingSafeEqual`.',
      'Verify brute-force protection returns HTTP 429 with Retry-After after the configured threshold.',
      'Verify password inputs include an accessible visibility toggle with correct labeling.'
    ],
    edgeCases: [
      'Security: SQL/NoSQL injection payloads in credential inputs (e.g. `\' OR \'1\'=\'1\'`).',
      'Security: Complete session termination & cookie destruction (`Max-Age=0`, `HttpOnly`, `SameSite=Strict`, `Secure`) upon logout.',
      'Security: Tampered or expired JWT tokens returning standardized HTTP 401 Unauthorized.'
    ],
    improvementText: 'Injected timing-safe comparisons, rate-limiting lockout & credential sanitization'
  },
  {
    matcher: /\b(payment|stripe|billing|checkout|invoice|subscription|refund|credit card|payment charge|charge card)\b/i,
    categoryName: 'Payment & Financial Integrity',
    instructions: [
      'Mandate idempotency: inject `Idempotency-Key` headers on all charge and refund mutations to prevent duplicate debiting on network retries.',
      'Always represent currency amounts as integer minor units (e.g. cents in USD or paise in INR) to prevent IEEE 754 floating-point rounding errors.',
      'Validate raw webhook cryptographic signatures (`stripe-signature`) using raw unparsed request body before deserializing.'
    ],
    reviewInstructions: [
      'Verify charge and refund mutations use `Idempotency-Key` to prevent duplicate debiting.',
      'Verify currency amounts use integer minor units rather than floating-point values.',
      'Verify webhook signatures use the raw request body and `stripe-signature` before deserialization.'
    ],
    edgeCases: [
      'Financial: Card decline scenarios (insufficient funds, expired card, zip code mismatch, fraud score rejection).',
      'Financial: 3D Secure / SCA step-up customer authentication redirect and callback flow.',
      'Financial: Webhook delivery failure, delayed delivery, or out-of-order replay handling.'
    ],
    improvementText: 'Injected idempotency keys, integer-cents currency safety & raw webhook signature verification'
  },
  {
    matcher: /\b(table|pagination|paginate|grid|sort|filter|infinite scroll|search bar|list)\b/i,
    categoryName: 'Data Grid & Pagination Resilience',
    instructions: [
      'Debounce search/filter inputs (300ms) and use `AbortController` cancellation to discard superseded in-flight requests.',
      'Guarantee stable sorting: always specify a deterministic secondary sort key (e.g. primary key ID) to prevent jittery row reordering.',
      'Implement virtualized rendering (`react-window` or `@tanstack/react-virtual`) when rendering datasets with > 500 items to maintain 60 FPS.'
    ],
    reviewInstructions: [
      'Verify search and filter requests are debounced and stale requests are cancelled.',
      'Verify sorting includes a deterministic secondary key.',
      'Verify large datasets use virtualization or an equivalent performance strategy.'
    ],
    edgeCases: [
      'UI Edge Case: Zero results / empty state with accessible illustration and clear reset-filters action.',
      'UI Edge Case: Boundary pagination navigation (page 0, negative pages, page > totalPages, rapid next/previous clicks).'
    ],
    improvementText: 'Injected debounced search cancellation, stable secondary sorting & empty-state recovery'
  },
  {
    matcher: /\b(modal|dialog|drawer|sheet|popup|popover|alert dialog)\b/i,
    categoryName: 'Accessible Modal & Dialog Interactions',
    instructions: [
      'Enforce accessible dialog standards (WCAG 2.1 AA): trap keyboard focus within modal while open, lock background scroll (`overflow: hidden`), and restore focus to trigger button upon dismissal.',
      'Bind Escape key listener for immediate dismissal and backdrop click handler.'
    ],
    reviewInstructions: [
      'Verify keyboard focus is trapped, background scroll is locked, and focus is restored on dismissal.',
      'Verify Escape and backdrop dismissal behave consistently and accessibly.'
    ],
    edgeCases: [
      'A11y Edge Case: Rapid Escape key or backdrop double-clicks during entrance/exit transitions.',
      'A11y Edge Case: Nested dialogs or stacked toast alerts correctly maintaining z-index hierarchy and focus order.'
    ],
    improvementText: 'Injected keyboard focus trapping, background scroll locking & Escape key dismissal'
  },
  {
    matcher: /\b(docker|dockerfile|kubernetes|k8s|helm|pod|container image|container runtime|containerize|containerise)\b/i,
    categoryName: 'Hardened Containerization',
    instructions: [
      'Use multi-stage Docker builds to separate compilation tools from minimal production runtimes (e.g. `alpine` or `distroless`).',
      'Security hardening: run container under a dedicated unprivileged user (`USER node` or `USER 10001:10001`), never as root.',
      'Implement native container `HEALTHCHECK` and handle `SIGTERM` / `SIGINT` signals for graceful socket draining.'
    ],
    reviewInstructions: [
      'Verify the image uses a minimal multi-stage build.',
      'Verify the container runs as a non-root user.',
      'Verify health checks and graceful signal handling are implemented.'
    ],
    edgeCases: [
      'DevOps Edge Case: Zombie process accumulation or dropped connections due to missing init/PID 1 signal forwarding.',
      'DevOps Edge Case: `.dockerignore` leakage of local `.env` files, `.git` metadata, or `node_modules` into image layers.'
    ],
    improvementText: 'Enforced multi-stage rootless container hardening and healthcheck directives'
  },
  {
    matcher: /\b(database|postgres|postgresql|mysql|sql|prisma|query|index|explain|deadlock)\b/i,
    categoryName: 'Database Execution & Optimization',
    instructions: [
      'Profile queries using `EXPLAIN (ANALYZE, BUFFERS)` to verify index scans and eliminate sequential scans on large tables.',
      'Eliminate N+1 queries using batch loading, DataLoader, or explicit join strategies.',
      'Configure connection pool limits with exponential backoff retry for deadlock and transient connection dropouts.'
    ],
    reviewInstructions: [
      'Verify query performance claims are backed by execution-plan evidence such as `EXPLAIN (ANALYZE, BUFFERS)`.',
      'Verify N+1 access patterns are avoided through batching or joins.',
      'Verify connection pools have bounded retries and deadlock handling.'
    ],
    edgeCases: [
      'Database Edge Case: Concurrent transaction deadlocks under serializable isolation level.',
      'Database Edge Case: Parameterized queries eliminating all SQL injection vectors.'
    ],
    improvementText: 'Injected EXPLAIN execution plan profiling, deadlock retries & N+1 elimination'
  },
  {
    matcher: /\b(api|endpoint|rest|route|crud|controller|http|graphql)\b/i,
    categoryName: 'API Contract & Resilient Semantics',
    instructions: [
      'Enforce strict bidirectional schema validation (Zod/Pydantic) for request parameters, query strings, headers, and response payloads.',
      'Adhere to HTTP status semantics: 201 Created with `Location` header, 204 No Content for DELETE, 400 with structured validation issues, 404 for missing resources.',
      'Format all error responses according to RFC 7807 (Problem Details for HTTP APIs).'
    ],
    reviewInstructions: [
      'Verify request and response boundaries use strict schema validation.',
      'Verify HTTP status codes and headers follow REST semantics.',
      'Verify error responses use a consistent problem-details contract such as RFC 7807.'
    ],
    edgeCases: [
      'API Edge Case: Malformed JSON or oversized payload (HTTP 413 Payload Too Large).',
      'API Edge Case: Concurrent modification race conditions (implement ETag / `If-Match` optimistic concurrency control).'
    ],
    reviewEdgeCases: [
      'API Edge Case: Missing or inconsistent handling for malformed JSON and oversized payloads.',
      'API Edge Case: Concurrent mutations lack optimistic concurrency protection such as ETag or `If-Match`.'
    ],
    improvementText: 'Injected RFC 7807 problem details, strict schema validation & optimistic concurrency control'
  }
];

function getNonCodeTaskContent(taskIntent: TaskIntent, framework: string) {
  if (taskIntent === 'audit') {
    return {
      instructions: [
        `Audit the requested scope using evidence relevant to ${framework}.`,
        'Separate verified findings from assumptions and unavailable checks.',
        'Prioritize risks and recommend remediation without making changes unless approved.'
      ],
      edgeCases: ['Unavailable evidence or access.', 'Findings whose impact depends on missing context.'],
      constraints: ['Read-only by default.', 'Do not invent project details or claim unverified results.'],
      improvement: 'Added evidence-based audit criteria without implementation directives'
    };
  }
  if (taskIntent === 'review') {
    return {
      instructions: [
        `Review the requested scope in ${framework} with concrete evidence.`,
        'Prioritize findings by impact and provide actionable recommendations.',
        'Include remediation diffs only when requested.'
      ],
      edgeCases: ['Unsupported assumptions.', 'Findings with incomplete reproduction or evidence.'],
      constraints: ['Do not invent issues or test results.', 'Do not require code changes unless requested.'],
      improvement: 'Added evidence-based review criteria without implementation directives'
    };
  }
  if (taskIntent === 'explanation') {
    return {
      instructions: [
        'Explain the requested concepts clearly and accurately.',
        `Use ${framework} only where it helps the explanation.`,
        'Distinguish facts, assumptions, and recommendations; avoid unnecessary code.'
      ],
      edgeCases: ['Common misconceptions and caveats.', 'Situations where the explanation does not apply.'],
      constraints: ['Do not turn the request into implementation.', 'Do not invent project details or unsupported claims.'],
      improvement: 'Preserved explanatory intent without code-generation directives'
    };
  }
  if (taskIntent === 'research') {
    return {
      instructions: [
        'Research the requested options using credible, current evidence.',
        'Compare alternatives against explicit criteria, trade-offs, and constraints.',
        'Provide a recommendation with assumptions, risks, and open questions.'
      ],
      edgeCases: ['Evidence gaps or conflicting sources.', 'Options that fail under important constraints.'],
      constraints: ['Do not present speculation as verified fact.', 'Do not turn research into implementation.'],
      improvement: 'Added evidence-based research and comparison structure'
    };
  }
  if (taskIntent === 'planning') {
    return {
      instructions: [
        'Produce a practical plan with scope, assumptions, phases, deliverables, and risks.',
        'Identify dependencies, decision points, and verification criteria.',
        'Keep implementation details proportional to the planning request.'
      ],
      edgeCases: ['Unknown dependencies and mitigation options.', 'Scope changes and rollback or exit criteria.'],
      constraints: ['Do not execute or write the implementation unless requested.', 'Do not invent deadlines, resources, or constraints.'],
      improvement: 'Added planning structure without assuming implementation'
    };
  }
  if (taskIntent === 'creative') {
    return {
      instructions: [
        'Produce the requested creative deliverable with clear style and composition.',
        `Use ${framework} only where it supports the creative goal.`,
        'Include constraints, alternatives, and refinement notes.'
      ],
      edgeCases: ['Style or composition alternatives.', 'Constraints that conflict with the creative direction.'],
      constraints: ['Do not invent brand or project requirements.', 'Do not add unrelated technical implementation.'],
      improvement: 'Added task-appropriate creative direction'
    };
  }
  return {
    instructions: [
      'Address the request directly using a task-appropriate deliverable.',
      `Use ${framework} and project context only where relevant.`,
      'State assumptions, constraints, and useful next steps.'
    ],
    edgeCases: ['Ambiguous scope or missing information.', 'Important limitations relevant to the request.'],
    constraints: ['Do not assume code is required.', 'Do not invent project details or unsupported claims.'],
    improvement: 'Preserved neutral task intent without code-generation assumptions'
  };
}

export function enhancePromptOffline({
  rawPrompt,
  useCase,
  targetModel,
  tone,
  framework: requestedFramework = 'TypeScript',
  projectContext
}: EnhanceParams): PromptTransformationResult {
  const scrubResult = scrubSecrets(rawPrompt);
  const contextScrubResult = projectContext ? scrubSecrets(projectContext) : undefined;
  const frameworkScrubResult = scrubSecrets(requestedFramework);
  const sanitizedPrompt = scrubResult.cleanText;
  const sanitizedProjectContext = contextScrubResult?.cleanText;
  const framework = frameworkScrubResult.cleanText;
  const scrubbedSecrets = [...scrubResult.detectedSecrets, ...(contextScrubResult?.detectedSecrets || []), ...frameworkScrubResult.detectedSecrets];
  const totalSecrets = scrubResult.totalCount + (contextScrubResult?.totalCount || 0) + frameworkScrubResult.totalCount;
  const analysis = analyzeBadPrompt(sanitizedPrompt, useCase);
  const trimmed = sanitizedPrompt.trim();
  const taskIntent = classifyTaskIntent(trimmed, useCase);
  const codeTask = isCodeTaskIntent(taskIntent);

  // Role Mapping based on useCase
  const roles: Record<UseCaseId, string> = {
    'ui-testing': 'Principal QA Automation Architect specializing in flaky-free E2E web testing and Web Accessibility (WCAG 2.1 AA)',
    'unit-testing': 'Senior Software Engineer specializing in Test-Driven Development (TDD), mocking boundaries, and high code coverage',
    'bug-fixing': 'Staff Systems Debugger and Root Cause Analysis (RCA) specialist with deep experience in production triage',
    'code-refactoring': 'Staff Software Architect specializing in clean architecture, SOLID principles, and zero-downtime refactoring',
    'feature-implementation': 'Principal Fullstack Software Engineer focused on modular, scalable, and type-safe architecture',
    'api-design': 'API Platform Architect specializing in RESTful/GraphQL semantics, idempotent design, and resilient contract schemas',
    'code-review': 'Senior Principal Security & Code Review Auditor specializing in OWASP Top 10 prevention and architectural cleanliness',
    'db-optimization': 'Database Performance Tuning Expert & PostgreSQL DBA specializing in index design and query execution plans',
    'devops-docker': 'Senior Site Reliability & Cloud Infrastructure Engineer specializing in hardened containers and zero-trust CI/CD',
    'devops-infra': 'Principal Cloud Infrastructure Engineer specializing in Cloudflare DNS, Render Web Services, and Better Stack Uptime',
    'security-privacy': 'Chief Security Architect specializing in OWASP Web Vulnerabilities, Zero-Trace Ephemeral Systems, and E2EE Cryptography',
    'secrets-observability': 'DevOps & Reliability Architect specializing in Infisical Secret Synchronization and Sentry Production Observability',
    'healthcare-doctor': 'Principal HealthTech Architect specializing in HIPAA-Compliant Symptom Triage, Doctor Scheduling, and Multi-Tenant Systems',
    'image-generation': 'Staff AI Creative Director & Prompt Engineer specializing in Photorealistic Infographics and Bilingual Composition',
    'concurrency-scaling': 'Distributed Systems Architect specializing in High-Concurrency WebSockets, Socket.io Redis Adapters, and Cluster Profiling',
    'webrtc-video': 'Lead Real-Time Communications Architect specializing in WebRTC, MediaStream pipelines, and resilient STUN/TURN negotiation',
    'pdf-document-ai': 'Principal Document AI Architect specializing in high-throughput PDF extraction, OCR deskewing, and structured LLM evaluation',
    'social-automation': 'Senior Automation & API Integration Architect specializing in social platform APIs, OAuth2 lifecycle, and resilient queues',
    'iot-terrace-farming': 'Senior IoT & Agronomy Systems Architect specializing in sensor telemetry, smart irrigation rule engines, and terrace farming',
    'multi-tenant-branding': 'Principal Multi-Tenant Architect specializing in white-label SaaS, edge routing, and PostgreSQL Row-Level Security',
    'state-cache-invalidation': 'Staff Frontend Performance Architect specializing in TanStack Query, optimistic updates, and cache synchronization',
    'monorepo-branch-split': 'Principal Build Systems & Monorepo Architect specializing in Turborepo, workspace boundaries, and bundle optimization',
    'mobile-touch-qa': 'Lead Mobile Web QA Architect specializing in touch ergonomics, virtual keyboard mechanics, and responsive viewports',
    'local-cloud-emulation': 'Senior Cloud Platform & FinOps Engineer specializing in local cloud emulation, LocalStack/Floci, and zero-cost dev environments',
    'patent-compliance': 'Staff IP & Software Compliance Architect specializing in patent claim alignment, clean-room design, and open-source license audits',
    'general-developer': 'Senior Software Architect and Systems Design Specialist'
  };

  const role = roles[useCase] || roles['general-developer'];

  const auditTask = taskIntent === 'audit';
  const reviewTask = taskIntent === 'review';
  const objective = auditTask
    ? `Perform an evidence-based audit of the requested scope. Inspect before changing anything, identify what is actually in use, verify applicable checks, report evidence-backed status and risks, and propose safe remediation without production changes unless explicitly approved. Original request: "${trimmed}"`
    : reviewTask
      ? `Review the requested scope with evidence-backed findings, impact, and concrete recommendations. Preserve the author's intent and provide remediation diffs only where requested. Original request: "${trimmed}"`
      : `Transform the requirement into a task-appropriate prompt. Preserve the user's intent; do not assume they want code if they asked for an explanation, research, or plan. "${trimmed}" Use ${framework} only where relevant, and add code requirements only when implementation is requested.`;

  let context: string;
  if (useCase === 'devops-infra' && auditTask) {
    context = `Task Mode: READ-ONLY INFRASTRUCTURE AUDIT. Target Stack: ${framework}. Distinguish verified, failed, warning, unverified, and not-applicable checks. Never claim provider health without evidence. Do not deploy, modify DNS, rotate secrets, delete resources, or change production settings without explicit approval. Verify current provider documentation for plan limits and inactivity policies.`;
  } else if (useCase === 'devops-infra' && taskIntent === 'implementation') {
    context = `Task Mode: INFRASTRUCTURE IMPLEMENTATION. Target Stack: ${framework}. Make only the requested configuration or deployment changes, verify current provider policies, and include safe verification and rollback steps. Do not add keep-alive traffic or heartbeat jobs unless explicitly requested and confirmed compliant with provider policies.`;
  } else if (useCase === 'devops-infra') {
    context = `Task Mode: INFRASTRUCTURE ${taskIntent.toUpperCase()}. Target Stack: ${framework}. Address the requested explanation, research, planning, or analysis directly. Do not make or instruct configuration, deployment, or production changes unless implementation is explicitly requested.`;
  } else if (auditTask) {
    context = `Task Mode: READ-ONLY AUDIT. Target Framework: ${framework}. Require evidence, verified/unverified distinctions, risk prioritization, and approval before production changes.`;
  } else if (reviewTask) {
    context = `Task Mode: READ-ONLY REVIEW. Target Framework: ${framework}. Require evidence, impact, prioritized findings, and concrete recommendations.`;
  } else {
    context = `Target Framework: ${framework}. Follow the user's requested task type; do not turn explanations, research, or plans into feature implementation. Add only safeguards relevant to the requested task.`;
  }
  if (sanitizedProjectContext) {
    context += `\nTarget Workspace / Project Context: ${sanitizedProjectContext}\nAdherence: Strictly conform to existing files, directory layout, dependencies, and code style in this project.`;
  }

  // Specific instructions based on use case
  let instructions: string[] = [];
  let edgeCases: string[] = [];
  let constraints: string[] = [];
  const improvements: string[] = [];

  switch (useCase) {
    case 'ui-testing':
      instructions = [
        `Structure tests using the standard Test Runner / Framework best practices (${framework}). Group tests logically with descriptive describe/it blocks.`,
        'Use resilient, user-facing accessible locators ONLY: prefer `getByRole`, `getByLabel`, `getByPlaceholder`, `getByText` over brittle CSS/XPath selectors.',
        'Implement network interception and route mocking for all backend API endpoints to keep the UI test deterministic and independent of backend latency.',
        'Ensure automatic web-first assertions (e.g. `expect(locator).toBeVisible()`) that naturally wait for DOM stability without arbitrary timeouts.',
        'Include setup and teardown hooks (beforeEach/afterEach) to clean cookies, local storage, and reset test state.'
      ];
      edgeCases = [
        'Negative path: Form submission with empty required fields; verify specific inline validation messages and focus state.',
        'Negative path: Submission with invalid formats (e.g. malformed email, passwords below complexity threshold).',
        'Backend error: Mock a 500 Internal Server Error / 401 Unauthorized from the server and assert graceful UI banner alert.',
        'Slow network / Latency: Mock high network delay (e.g. 2000ms) and verify disabled submit button and loading spinner state.',
        'Keyboard accessibility (a11y): Verify Tab navigation order, Enter key submission, and Escape key dismissal of dialogs.',
        'Responsive layout: Test behavior under mobile viewport (375x667) vs desktop (1280x720).'
      ];
      constraints = [
        'NEVER use hardcoded time waits (e.g. page.waitForTimeout(3000) or cy.wait(2000)); rely purely on state and event assertions.',
        'NEVER use fragile DOM paths like "div > div:nth-child(2) > button".',
        'DO NOT leave unhandled promise rejections or unclosed browser contexts.',
        'Provide all test fixtures, mock payloads, and helper functions inline so the test file is 100% runnable.'
      ];
      improvements.push('Injected resilient accessible locators (getByRole, getByLabel)');
      improvements.push('Enforced deterministic auto-wait assertions (zero sleep timeouts)');
      improvements.push('Added negative, network failure, and mobile viewport test matrix');
      improvements.push('Included accessibility & keyboard navigation verification');
      break;

    case 'unit-testing':
      instructions = [
        `Construct an isolated test suite in ${framework} targeting 100% branch and edge-case coverage.`,
        'Mock all external side effects, file system access, network I/O, and database layers using clean spies/mocks.',
        'Employ table-driven (parameterized) tests (`test.each` or `@pytest.mark.parametrize`) for diverse input combinations.',
        'Verify both synchronous return values and asynchronous Promise resolutions and rejections.'
      ];
      edgeCases = [
        'Inputs with null, undefined, NaN, empty strings, and empty arrays.',
        'Boundary numerical values (0, negative numbers, Number.MAX_SAFE_INTEGER).',
        'Third-party dependency failure / thrown Exceptions; verify proper error wrapping and bubble-up.',
        'Concurrent invocation / race condition handling.'
      ];
      constraints = [
        'No external network or database calls during unit test runs.',
        'Keep tests deterministic, fast, and idempotent.',
        'Avoid logic inside tests (no if/else branching inside test bodies).'
      ];
      improvements.push('Added table-driven test matrix for combinatorial coverage');
      improvements.push('Specified isolated mock boundaries for all side effects');
      improvements.push('Added boundary conditions (null, overflow, empty collections)');
      break;

    case 'bug-fixing':
      instructions = [
        'Analyze the root cause methodically: hypothesize why the failure occurs given the technical stack and runtime behavior.',
        'Provide a Minimal Reproducible Example (MRE) that demonstrates the defect in isolation.',
        'Explain the underlying mechanism causing the defect (e.g. memory leak, closure trap, race condition, stale closure, unhandled async event).',
        'Provide the corrected, production-ready code with explanatory inline comments highlighting the fix.',
        'Provide a regression test that fails before the fix and passes cleanly after.'
      ];
      edgeCases = [
        'High-concurrency or high-load conditions where the bug triggers intermittently.',
        'Browser/Node environment differences or unexpected version incompatibilities.',
        'Unexpected data payloads or null pointer dereferences that triggered the condition.'
      ];
      constraints = [
        'Do not apply duct-tape or quick-hack fixes (e.g., arbitrary timeouts, suppress warnings). Fix the underlying architecture.',
        'Preserve all existing public interfaces and backwards compatibility.'
      ];
      improvements.push('Enforced systematic Root Cause Analysis before jumping to code');
      improvements.push('Required a failing regression test to guarantee zero future regressions');
      improvements.push('Added concurrency and environment boundary checks');
      break;

    case 'code-refactoring':
      instructions = [
        `Refactor the specified code targeting modern ${framework} design standards, modularity, and readability.`,
        'Decompose monolithic blocks into small, single-responsibility functions or modules.',
        'Ensure strict type definitions without using `any` or loose type casting.',
        'Optimize computational complexity (targeting O(1) or O(n) where feasible).',
        'Present the refactoring with a clear Before vs. After comparison highlighting architectural improvements.'
      ];
      edgeCases = [
        'Preservation of all legacy edge-case behaviors and return values.',
        'Handling of falsy, nil, or undefined parameters without breaking changes.'
      ];
      constraints = [
        'Do NOT break existing function signatures or API contracts unless explicitly deprecating.',
        'Zero regression in performance or memory overhead.'
      ];
      improvements.push('Enforced Single Responsibility Principle (SOLID) modularization');
      improvements.push('Required strict type definitions (zero `any`)');
      improvements.push('Added Before/After architectural breakdown');
      break;

    case 'feature-implementation':
      instructions = [
        `Architect the feature using modular, decoupled components in ${framework}.`,
        'Define strict TypeScript types/interfaces and validation schemas for all domain entities.',
        'Implement clear separation of concerns (Presentation Layer, Business Logic Layer, Data Access Layer).',
        'Implement all necessary UX states: loading (skeleton screens), error states, and empty states.',
        'Provide clean integration points and state management hooks.'
      ];
      edgeCases = [
        'Async race conditions: rapid user clicks or actions while previous operations are pending.',
        'Network interruption and offline state graceful degradation.',
        'User permission / authorization boundaries (role-based access control).'
      ];
      constraints = [
        'Never write business logic inside UI presentation components.',
        'Guarantee zero runtime errors on undefined or missing optional fields.'
      ];
      improvements.push('Injected modular domain architecture and state handling (loading/error/empty)');
      improvements.push('Enforced strict type boundaries and separation of concerns');
      break;

    case 'api-design':
      instructions = [
        'Design a clean, RESTful (or GraphQL) schema adhering to standard HTTP semantics and status codes.',
        'Define explicit request and response schemas with data validation rules (e.g. Zod / Pydantic).',
        'Implement idempotency mechanisms (e.g. Idempotency-Key headers) for mutation endpoints.',
        'Standardize error responses using RFC 7807 (Problem Details for HTTP APIs).'
      ];
      edgeCases = [
        'Rate limiting triggers (HTTP 429 Too Many Requests with Retry-After header).',
        'Replay attacks or duplicate concurrent webhook deliveries.',
        'Validation failure payloads listing specific field paths and rejection reasons.'
      ];
      constraints = [
        'Never leak internal stack traces or database errors in API responses.',
        'Enforce strict authentication and authorization checks on all endpoints.'
      ];
      improvements.push('Added RFC 7807 standardized error formatting');
      improvements.push('Included idempotency and replay-attack defenses');
      improvements.push('Defined strict schema validation contracts');
      break;

    case 'code-review':
      instructions = [
        'Conduct an adversarial security and architectural code review targeting OWASP Top 10 vulnerabilities.',
        'Identify race conditions, memory leaks, unhandled promise rejections, and algorithmic bottlenecks.',
        'Evaluate type safety, defensive validation, and error-handling resilience.',
        'Provide prioritized recommendations: Critical (immediate exploit), High (logic flaw), Medium (performance/maintainability), Low (style).',
        'Provide exact refactored code diffs when requested or when a concrete fix is part of the review scope.'
      ];
      edgeCases = [
        'Malicious input payloads (XSS, SQLi, Prototype Pollution, Path Traversal).',
        'Concurrency deadlocks and stale closure captures in asynchronous loops.'
      ];
      constraints = [
        'Every flagged vulnerability must be accompanied by a concrete exploit scenario and a remediation diff when requested.'
      ];
      improvements.push('Injected OWASP Top 10 adversarial vulnerability review framework');
      improvements.push('Categorized findings with severity levels and remediation diffs');
      break;

    case 'db-optimization':
      instructions = [
        `Analyze query performance, execution plans, and table statistics for ${framework}.`,
        'Profile index utilization: suggest composite, partial, or covering indexes aligned with WHERE and ORDER BY clauses.',
        'Eradicate N+1 queries using eager joins, batch queries, or DataLoader patterns.',
        'Provide safe, zero-downtime database migration scripts with rollback safeguards.'
      ];
      edgeCases = [
        'Large table locks during index creation (use CREATE INDEX CONCURRENTLY in PostgreSQL).',
        'Slow queries under concurrent peak write workloads.',
        'Connection pool starvation during long-running analytical queries.'
      ];
      constraints = [
        'Never suggest schema modifications that lock production tables without zero-downtime strategies.'
      ];
      improvements.push('Injected EXPLAIN execution plan analysis and concurrent indexing strategies');
      improvements.push('Eradicated N+1 query patterns and pool starvation risks');
      break;

    case 'devops-docker':
      if (/github action|github actions|github workflow|\.github\/workflows|actions workflow|ci workflow|workflow file|workflow yaml/i.test(trimmed)) {
        instructions = [
          'Create a GitHub Actions workflow that runs the requested tests and linter on every pull request.',
          'Use supported actions, pin immutable references where practical, and keep permissions least-privilege.',
          'Configure dependency caching, concurrency, timeouts, and clear failure reporting.',
          'Provide the complete workflow YAML and local validation commands.'
        ];
        edgeCases = [
          'Pull requests from forks without access to secrets.',
          'Flaky tests, cancelled runs, and concurrent workflow executions.',
          'Missing lint or test scripts and incompatible runner versions.'
        ];
        constraints = [
          'Do not expose secrets in logs or use pull_request_target with untrusted code.',
          'Do not add unrelated Docker build steps unless the workflow requires them.'
        ];
        improvements.push('Added least-privilege GitHub Actions workflow guardrails');
      } else if (taskIntent === 'optimization') {
        instructions = [
          'Establish a baseline for image size, build time, and relevant runtime behavior before changing the Dockerfile.',
          `Analyze ${framework} layers, base images, caching, and build context for measurable optimization opportunities.`,
          'Recommend targeted changes with trade-offs and preserve required runtime behavior.',
          'Rebuild and compare measured results against the baseline.'
        ];
        edgeCases = [
          'Smaller images that omit required runtime files or security controls.',
          'Caching changes that improve build time but stale artifacts or credentials.',
          'Performance gains that regress startup time, compatibility, or reliability.'
        ];
        constraints = [
          'Do not claim size or speed improvements without measurements.',
          'Preserve non-root execution, secret safety, and required health checks.',
          'Do not introduce unverified base images or build steps.'
        ];
        improvements.push('Added measured Docker image and build optimization analysis');
      } else {
        instructions = [
          `Author a production-hardened, multi-stage Dockerfile optimized for ${framework}.`,
          'Separate build tools and development dependencies from minimal production base image.',
          'Execute as an unprivileged non-root user (e.g. USER node or USER 10001).',
          'Optimize layer caching by copying dependency manifests before source files.',
          'Include native HEALTHCHECK and configure signal handling for graceful shutdown.'
        ];
        edgeCases = [
          'SIGTERM signal ignored by node process running as PID 1 without an init system (use dumb-init or tini).',
          'Sensitive secrets leaked into image layers via build arguments.'
        ];
        constraints = [
          'Never run containers as root.',
          'Ensure .dockerignore excludes node_modules, .env files, and git history.'
        ];
        improvements.push('Enforced multi-stage rootless container hardening');
        improvements.push('Added graceful PID 1 signal termination and layer caching optimizations');
      }
      break;

    case 'devops-infra':
      if (auditTask) {
        instructions = [
          'Inventory infrastructure actually referenced by the repository and supplied context; do not assume every named provider is in use.',
          'Audit applicable DNS, domain, proxy, SSL/TLS, hosting/deployments, environment configuration, database/API connectivity, monitoring, backups, scheduled jobs, and external dependencies.',
          'Use read-only provider dashboards, APIs, repository configuration, logs, and safe network probes where access is available; state when access is unavailable.',
          'Check current provider documentation and plan limits for quotas, inactivity, sleep, suspension, backup retention, and recovery implications.',
          'For every check, record evidence, method, result, impact, and recommended next step.'
        ];
        edgeCases = [
          'DNS NXDOMAIN/SERVFAIL, stale TTL, incorrect CNAME/A/AAAA records, proxy incompatibility, or certificate/hostname mismatch.',
          'Deployment failure, unhealthy service, failed health check, missing environment variable, or unexpected cold start.',
          'Database/API unavailability, connection exhaustion, quota limits, backup gaps, or provider maintenance.',
          'Monitoring false positives, missing alert destinations, stale checks, and unmonitored critical endpoints.',
          'Free-tier inactivity or resource limits that may affect availability; verify current provider policy rather than assuming periodic pings are permitted.'
        ];
        constraints = [
          'READ-ONLY BY DEFAULT: do not change DNS, deploy, restart production services, rotate secrets, modify databases, or delete resources without explicit approval.',
          'Never expose secret values, tokens, database URLs, or private origin addresses in output.',
          'Never claim zero downtime or guaranteed availability. Mark inaccessible checks UNVERIFIED and explain remaining uncertainty.',
          'Do not create artificial keep-alive traffic or heartbeat jobs unless explicitly requested and confirmed compliant with provider policies.'
        ];
        improvements.push('Converted infrastructure setup into an evidence-based readiness audit');
        improvements.push('Added read-only-by-default and provider-policy guardrails');
        improvements.push('Added explicit verified/unverified status and downtime risk reporting');
      } else if (taskIntent === 'implementation') {
        instructions = [
          `Implement only the requested infrastructure configuration or deployment using ${framework}.`,
          'Identify the target services, desired state, existing project conventions, and required access before making changes.',
          'Verify current provider documentation, plan limits, and policy constraints before selecting deployment or inactivity behavior.',
          'Provide exact configuration or deployment steps, including secret handling, verification, and rollback.',
          'Validate DNS, SSL/TLS, deployment health, and relevant provider status after the requested changes.'
        ];
        edgeCases = [
          'DNS propagation delays, stale records, proxy mismatches, or certificate hostname errors.',
          'Deployment failure, unhealthy instances, missing environment variables, or failed health checks.',
          'Insufficient provider quotas, plan limits, inactivity policies, or region restrictions.',
          'Rollback requirements and safe recovery from partial configuration changes.'
        ];
        constraints = [
          'Make only the changes explicitly requested; do not deploy, restart, rotate secrets, or modify unrelated resources.',
          'Never expose secret values, tokens, database URLs, or private origin addresses in output.',
          'Do not add artificial keep-alive traffic or heartbeat jobs unless explicitly requested and confirmed compliant with provider policies.',
          'Include verification and rollback steps for every requested change.'
        ];
        improvements.push('Preserved the requested infrastructure implementation scope');
        improvements.push('Added provider-policy, verification, and rollback guardrails');
      } else {
        instructions = taskIntent === 'explanation'
          ? [
              'Explain the relevant infrastructure concepts, provider behavior, and trade-offs clearly.',
              'Use the supplied stack only where it helps the explanation.',
              'Distinguish documented provider behavior from assumptions or recommendations.'
            ]
          : taskIntent === 'research'
            ? [
                'Research the requested infrastructure options using current provider documentation.',
                'Compare options against cost, reliability, policy, and operational constraints.',
                'Recommend an option with evidence, trade-offs, and open questions.'
              ]
            : taskIntent === 'planning'
              ? [
                  'Produce an infrastructure plan with scope, phases, dependencies, risks, and verification criteria.',
                  'Do not execute deployment or configuration changes.',
                  'Identify approval and rollback requirements for future implementation.'
                ]
              : [
                  'Address the infrastructure question directly without assuming implementation.',
                  'Use evidence and current provider documentation where relevant.',
                  'State assumptions, constraints, and useful next steps.'
                ];
        edgeCases = [
          'Important provider-policy limitations or undocumented behavior.',
          'Ambiguous scope, missing access, or unverified assumptions.',
          'Trade-offs that change the recommended explanation, option, or plan.'
        ];
        constraints = [
          'Do not make or instruct configuration, deployment, or production changes unless implementation is explicitly requested.',
          'Do not invent provider capabilities, settings, or policy details.',
          'Do not add keep-alive or heartbeat recommendations without verifying provider policy.'
        ];
        improvements.push('Preserved the non-implementation infrastructure intent');
      }
      break;

    case 'security-privacy':
      if (auditTask) {
        instructions = [
          'Perform an evidence-based security and privacy audit using OWASP Top 10 and the actual application architecture.',
          'Inventory sensitive data flows, persistence, logs, authentication, authorization, WebSocket events, and client-side media handling.',
          'Verify Zero-Trace and auto-burn claims with concrete evidence; mark unsupported claims UNVERIFIED.',
          'Review timing-safe comparisons, XSS defenses, memory lifecycle, and secret handling as findings rather than implementation instructions.',
          'Prioritize findings by exploitability, impact, likelihood, and remediation cost.'
        ];
        edgeCases = [
          'Unauthorized socket joins, replay, or host-approval bypass.',
          'Sensitive data persisted to disk, databases, logs, or third-party telemetry.',
          'XSS, memory retention, timing side channels, or incomplete auto-burn behavior.'
        ];
        constraints = [
          'READ-ONLY BY DEFAULT: do not implement fixes or change production behavior without explicit approval.',
          'Every finding must cite evidence or be marked UNVERIFIED.',
          'Never expose secret values, tokens, private message content, or personal data.'
        ];
        improvements.push('Converted security review into an evidence-backed audit');
        improvements.push('Added verified/unverified privacy and data-lifecycle checks');
      } else {
        instructions = [
          'Perform an exhaustive security and privacy audit based on OWASP Top 10 and real-time WebSocket attack vectors.',
          'Enforce true Zero-Trace RAM-only storage: verify zero persistence to disk, databases, or unencrypted log aggregators.',
          'Implement cryptographic timing-safe comparisons (`crypto.timingSafeEqual`) for room passcodes and access tokens.',
          'Architect auto-burn photo & text countdown synchronization between client canvas and server-authoritative purge signal.'
        ];
        edgeCases = [
          'Host doorbell knock bypass: unauthorized socket connection attempting direct room join without host approval.',
          'XSS payload injection inside markdown/raw message content.',
          'Memory leaks in room Map holding onto client ArrayBuffers after room destruction.'
        ];
        constraints = [
          'No persistence: NEVER write messages, photos, or IP addresses to permanent storage or un-redacted logs.',
          'Cache-Control headers must strictly specify "no-store, no-cache, must-revalidate, private".'
        ];
        improvements.push('Enforced true Zero-Trace in-memory ephemeral lifecycle');
        improvements.push('Injected timing-safe cryptographic comparisons and XSS sanitation');
        improvements.push('Specified server-authoritative auto-burn countdown protocol');
      }
      break;

    case 'secrets-observability':
      instructions = [
        `Formulate automated secret injection and production observability using ${framework}.`,
        'Provide programmatic Infisical CLI commands (`infisical run`, `infisical export`) for seamless environment syncing (dev, prod, local).',
        'Configure Sentry Next.js / Node SDK with source-map uploads and automated PII scrubbing (passwords, tokens, cookies, chat payloads).',
        'Ensure zero secrets are committed to git repositories or baked into client-side bundles.'
      ];
      edgeCases = [
        'Infisical secret token expiration or missing environment tag causing silent runtime failure.',
        'Sentry error flood during cascading network failure; configure client-side deduplication and sampleRate.',
        'Next.js public runtime config accidentally exposing NEXT_PUBLIC_ variables containing private credentials.'
      ];
      constraints = [
        'NEVER advise manual copy-pasting of .env files; enforce automated Infisical secret management.',
        'PII scrubbers must redact user emails, room passcodes, and authorization headers before transmitting to Sentry.'
      ];
      improvements.push('Configured programmatic Infisical secret sync workflow');
      improvements.push('Added Sentry Next.js SDK with automated PII redaction rules');
      improvements.push('Prevented client-side credential exposure leaks');
      break;

    case 'healthcare-doctor':
      instructions = [
        `Architect and test a HIPAA-compliant virtual doctor triage and appointment booking system using ${framework}.`,
        'Implement a finite state machine for clinical symptom intake with clear medical disclaimers and emergency 911/112 escalations.',
        'Ensure calendar slot reservation is atomic and idempotent to eliminate double-booking race conditions.',
        'Enforce strict multi-tenant white-label isolation: brand themes, clinic domain routing, and isolated patient data.'
      ];
      edgeCases = [
        'Patient reports high-acuity red flag symptoms (chest pain, shortness of breath); trigger immediate emergency prompt redirect.',
        'Concurrent users attempting to book the exact same doctor consultation slot at the same second.',
        'White-label tenant branding leakage (e.g. wrong client logo or brand name appearing in multi-tenant portal).'
      ];
      constraints = [
        'Medical liability safety: Must always output explicit medical advice disclaimers and recommend consulting a licensed physician.',
        'Patient Protected Health Information (PHI) must be encrypted both in transit (TLS 1.3) and at rest.'
      ];
      improvements.push('Injected clinical symptom triage state machine with safety disclaimers');
      improvements.push('Added atomic calendar slot locking to eliminate double bookings');
      improvements.push('Enforced strict multi-tenant white-label brand isolation');
      break;

    case 'image-generation':
      instructions = [
        `Construct an authentic, hyper-detailed visual infographic prompt specification for ${framework}.`,
        'Structure prompt into bilingual specifications: authentic local language step-by-step guidance + high-definition English imagery description.',
        'Provide precise agricultural / technical specifications: exact potting soil ratios (vermicompost, cocopeat, sand), grow bag dimensions, and harvest timelines.',
        'Enforce visual quality constraints: authentic rooftop terrace setting, morning natural lighting, crisp typography, and 4:5 social media aspect ratio.'
      ];
      edgeCases = [
        'AI rendering garbled illegible text: specify negative prompt weights against pseudo-characters and distorted lettering.',
        'Unrealistic or generic stock photo look: inject authentic cultural and local contextual anchors.'
      ];
      constraints = [
        'Negative prompts: avoid cartoonish, oversaturated, low-res, deformed hands, or blurry foliage.',
        'Deliverable must include ready-to-run prompt block + copy-paste parameters for target image model.'
      ];
      improvements.push('Structured bilingual infographic specifications with technical soil ratios');
      improvements.push('Added authentic contextual cultural anchors (Indian rooftop terrace garden)');
      improvements.push('Injected negative prompt weights to prevent garbled text and distorted foliage');
      break;

    case 'concurrency-scaling':
      instructions = [
        `Architect and benchmark high-concurrency real-time WebSocket scaling for ${framework}.`,
        'Implement Socket.io Redis Streams / Redis Adapter architecture for horizontal multi-instance scaling.',
        'Configure sticky session routing cookies at the reverse proxy layer (Cloudflare / Nginx / Render).',
        'Profile memory footprint per connected socket (~15KB) and implement aggressive cleanup for disconnected zombie clients.'
      ];
      edgeCases = [
        'Network flap causing rapid reconnect storm; implement exponential backoff with jitter on client.',
        'Redis pub/sub bottleneck under high broadcast fan-out; batch room notifications.'
      ];
      constraints = [
        'Never rely on single-node memory when scaling past 1,000 concurrent sockets.',
        'Ensure heartbeats (pingInterval/pingTimeout) prune inactive sockets to avoid memory bloat.'
      ];
      improvements.push('Designed Socket.io Redis adapter horizontal cluster architecture');
      improvements.push('Configured sticky-session reverse proxy requirements');
      improvements.push('Implemented zombie connection eviction and memory bounds');
      break;

    case 'webrtc-video':
      instructions = [
        `Implement robust WebRTC peer-to-peer signaling and media negotiation using ${framework}.`,
        'Configure STUN and TURN server relays with credential expiration to guarantee connectivity behind symmetric NATs and corporate firewalls.',
        'Implement dynamic bitrate and resolution downscaling on packet loss or network degradation.',
        'Handle media track lifecycles gracefully (mute/unmute, camera switching, screen share track replacement via RTCRtpSender.replaceTrack).'
      ];
      edgeCases = [
        'ICE gathering state timeout or complete ICE failure; trigger automatic TURN relay retry.',
        'User revokes camera/microphone permissions mid-call; display non-blocking recovery guidance.',
        'Signaling WebSocket disconnects while media tracks are active (reconnect signaling socket without tearing down PeerConnection).'
      ];
      constraints = [
        'Always clean up active MediaStreamTracks (track.stop()) upon unmount to release camera hardware indicator.',
        'Handle getUserMedia rejection without uncaught promise exceptions.'
      ];
      improvements.push('Injected WebRTC STUN/TURN fallback and dynamic bitrate adaptation');
      improvements.push('Added camera/mic permission denial recovery handlers');
      improvements.push('Separated signaling socket lifecycle from media peer connection');
      break;

    case 'pdf-document-ai':
      instructions = [
        `Construct an accurate document extraction and parsing pipeline using ${framework}.`,
        'Apply OpenCV image preprocessing (deskewing, binarization, noise filtering) on low-DPI or photographed documents.',
        'Extract nested question hierarchies (sections, question stems, MCQ options, marks allocation) into strict schema models.',
        'Preserve embedded mathematical formulas and scientific symbols formatted as standard KaTeX / LaTeX.'
      ];
      edgeCases = [
        'Corrupted PDF stream or password-protected document; emit clean RFC 7807 error payload.',
        'Large 100+ page PDF processing: stream page-by-page to guarantee memory stays within bounds without process crash.',
        'Student handwriting partially overlapping printed borders or table cell dividers.'
      ];
      constraints = [
        'Never buffer multi-gigabyte document streams entirely in memory; use streaming or disk temporary storage.',
        'All output must conform strictly to typed schemas with validation error reporting.'
      ];
      improvements.push('Injected OpenCV document deskewing and contrast thresholding');
      improvements.push('Preserved LaTeX math equations and nested question schemas');
      improvements.push('Enforced page-by-page streaming memory bounds');
      break;

    case 'social-automation':
      instructions = [
        `Architect a resilient social publishing and scheduler pipeline using ${framework}.`,
        'Implement proactive OAuth 2.0 PKCE token refresh at least 5 minutes prior to access token expiration.',
        'Handle platform API rate limits gracefully using exponential backoff with full jitter honoring x-rate-limit-reset headers.',
        'Execute chunked asynchronous media uploads (INIT, APPEND, FINALIZE, STATUS) with progress polling.'
      ];
      edgeCases = [
        'Platform API returns HTTP 429 Too Many Requests; pause worker queue until reset timestamp.',
        'Network disconnect mid-chunk upload; resume from last verified chunk byte offset.',
        'Revoked client credentials or expired refresh token; emit alert notification without crashing worker.'
      ];
      constraints = [
        'Idempotent job execution: never publish duplicate posts if job retry occurs.',
        'Never log raw OAuth access tokens or client secrets in plain text.'
      ];
      improvements.push('Injected proactive OAuth 2.0 token rotation before expiration');
      improvements.push('Configured rate-limit exponential backoff with x-rate-limit-reset headers');
      improvements.push('Implemented chunked resumable media upload protocol');
      break;

    case 'iot-terrace-farming':
      instructions = [
        `Formulate an intelligent terrace farming and irrigation control model using ${framework}.`,
        'Define exact potting soil ratios (vermicompost, cocopeat, sand/perlite, neem khali) calibrated to specific crop types.',
        'Implement weather-predictive irrigation logic: query local precipitation forecast and suppress watering if rain probability > 60%.',
        'Process MQTT sensor telemetry (soil moisture %, ambient temperature, lux) with moving average smoothing to eliminate sensor noise.'
      ];
      edgeCases = [
        'Wi-Fi disconnection at terrace node: buffer readings locally with flash persistence and batch upload on reconnect.',
        'Sensor failure reporting 0% or 100% moisture continuously; trigger hardware fault alert.'
      ];
      constraints = [
        'Never run pump continuously on sensor communication timeout; enforce hardware watchdog cutoff (max 60 seconds).',
        'Provide multilingual localized agronomy guidance (Hindi and English).'
      ];
      improvements.push('Injected weather-aware smart irrigation suppression logic');
      improvements.push('Added exact potting soil ratios and crop disease remediation specs');
      improvements.push('Configured MQTT QoS 1 message persistence for intermittent sensor Wi-Fi');
      break;

    case 'multi-tenant-branding':
      instructions = [
        `Implement dynamic tenant resolution and white-label branding using ${framework}.`,
        'Resolve tenant identity at the edge/middleware from request hostname (subdomain or mapped custom domain) with zero database roundtrips.',
        'Inject dynamic CSS variable themes (primary colors, border radii, brand logos) without layout shifts or FOUC.',
        'Enforce strict multi-tenant data partitioning in PostgreSQL using Row Level Security (RLS) policies scoped to current tenant_id.'
      ];
      edgeCases = [
        'Request arrives from unmapped or expired custom domain; gracefully fallback to default platform tenant.',
        'Tenant theme specifies low-contrast colors; apply WCAG 2.1 AA luminance correction for accessibility.'
      ];
      constraints = [
        'Zero cross-tenant data leakage: all database queries must include tenant_id filter or enforce RLS.',
        'Cache-Control headers must not cache tenant-specific configuration across different hostnames.'
      ];
      improvements.push('Configured edge middleware hostname tenant resolution');
      improvements.push('Enforced PostgreSQL Row Level Security (RLS) tenant isolation');
      improvements.push('Injected dynamic CSS variable theming with zero layout shift');
      break;

    case 'state-cache-invalidation':
      instructions = [
        `Diagnose and resolve data staleness and cache synchronization issues using ${framework}.`,
        'Enforce targeted query cache invalidation (queryClient.invalidateQueries) immediately after successful mutations.',
        'Implement optimistic UI updates with pre-mutation snapshot capture and automatic rollback on network error.',
        'Configure stale-while-revalidate timings and window focus refetch boundaries to maintain real-time accuracy.'
      ];
      edgeCases = [
        'Write-after-read replication lag: read replica has not synchronized newly written record (implement read-your-writes header).',
        'Mutation fails while user has queued subsequent actions; cleanly revert state without corrupting adjacent store data.'
      ];
      constraints = [
        'Do not trigger infinite refetch loops: never invalidate queries inside render lifecycle or unmemoized useEffects.',
        'Always clean up mutation abort signals when unmounting components.'
      ];
      improvements.push('Configured targeted query cache invalidation on mutations');
      improvements.push('Added optimistic UI updates with error rollback snapshots');
      improvements.push('Mitigated write-after-read database replication lag');
      break;

    case 'monorepo-branch-split':
      instructions = [
        `Architect a clean monorepo workspace separation using ${framework}.`,
        'Isolate public customer applications (e.g. landing pages) from internal backoffice portals into separate workspace packages.',
        'Enforce strict package dependency rules: public apps must never import internal portal modules or private credentials.',
        'Establish a shared design system package (@workspace/ui) with peer-dependency deduplication and tree-shakeable exports.'
      ];
      edgeCases = [
        'Accidental export of private server-side secret or internal API route into public client bundle.',
        'Circular dependencies between shared workspace packages breaking build cache.'
      ];
      constraints = [
        'Landing page bundle must remain lightweight: enforce bundle size limits (<150KB first-load JS).',
        'Internal staff components must be strictly isolated to authenticated portal routes.'
      ];
      improvements.push('Partitioned public landing page from internal portal packages');
      improvements.push('Enforced strict dependency boundaries preventing credential leaks');
      improvements.push('Configured shared design system package with tree-shakeable exports');
      break;

    case 'mobile-touch-qa':
      instructions = [
        `Construct an exhaustive mobile web test suite using ${framework}.`,
        'Enforce WCAG 2.1 touch target requirements: all clickable buttons, links, and inputs must measure at least 44x44 CSS pixels.',
        'Simulate mobile soft keyboard appearance (window.visualViewport height reduction) and assert zero occlusion of form inputs and submit buttons.',
        'Verify safe area inset padding (env(safe-area-inset-top), env(safe-area-inset-bottom)) preventing layout overlaps with device notches and home indicators.'
      ];
      edgeCases = [
        'Virtual keyboard opens while user is focused on the bottom-most input in a scrollable modal.',
        'Rapid orientation changes (portrait <-> landscape) with active dropdown menus or modals.'
      ];
      constraints = [
        'Never use fixed pixel widths on container elements; enforce fluid responsive percentages and viewport units.',
        'Touch interactions must not trigger unwanted double-tap zoom delay.'
      ];
      improvements.push('Enforced WCAG 2.1 44x44px minimum touch target compliance');
      improvements.push('Added visual viewport virtual keyboard occlusion assertions');
      improvements.push('Injected safe-area-inset padding checks for mobile notch hardware');
      break;

    case 'local-cloud-emulation':
      instructions = [
        `Configure a zero-cost, fully offline local cloud environment using ${framework}.`,
        'Provide complete Docker Compose configuration for local AWS service emulation (S3, DynamoDB, SQS, IAM).',
        'Configure AWS SDK v3 client initialization with local endpoint overrides (http://localhost:4566) and test credentials.',
        'Automate local bucket creation and test asset seeding via reproducible shell startup scripts.'
      ];
      edgeCases = [
        'S3 presigned URLs generated with localhost:4566 breaking when accessed from inside another container network.',
        'Local persistence volume data corruption across docker restart cycles.'
      ];
      constraints = [
        'Zero cloud billing risk: verify zero network traffic leaves localhost to real AWS endpoints during local runs.',
        'Never commit local mock AWS credentials to public repositories.'
      ];
      improvements.push('Configured Floci / LocalStack zero-cost cloud emulation stack');
      improvements.push('Injected AWS SDK v3 client endpoint overrides and mock credentials');
      improvements.push('Added automated bucket provisioning and seeding shell script');
      break;

    case 'patent-compliance':
      instructions = [
        `Perform an intellectual property and commercial adoption compliance audit using ${framework}.`,
        'Construct a traceability matrix linking patent claim specifications and architectural drawings to concrete source code modules.',
        'Audit all project direct and transitive dependencies: identify and flag copyleft licenses (GPL, AGPL, SSPL) incompatible with proprietary commercial distribution.',
        'Document clean-room independent invention boundaries and verify absence of proprietary competitor code or copyrighted assets.'
      ];
      edgeCases = [
        'Dual-licensed dependencies (e.g. AGPL / Commercial) causing licensing confusion during commercial deployment.',
        'Patent claim requirements relying on deprecated or proprietary third-party libraries.'
      ];
      constraints = [
        'Commercial safety: every dependency must possess a permissive open-source license (MIT, Apache-2.0, BSD-3-Clause).',
        'Preserve full claim traceability documentation for patent examiners and IP auditors.'
      ];
      improvements.push('Constructed patent claim to code traceability matrix');
      improvements.push('Injected copyleft license audit filtering out GPL/AGPL dependencies');
      improvements.push('Documented clean-room independent invention boundaries');
      break;

    default:
      if (taskIntent === 'implementation') {
        instructions = [
          `Execute the implementation cleanly using modern ${framework} standards.`,
          'Organize the code into modular, maintainable, and well-typed structures.',
          'Include clear documentation, usage examples, and installation/run instructions.'
        ];
        edgeCases = [
          'Exceptional and malformed input states.',
          'Network drops, timeouts, or resource exhaustion.'
        ];
        constraints = [
          'Deliver complete, production-ready code with no placeholder comments like "// implement later".',
          'Adhere to security and performance best practices.'
        ];
        improvements.push('Converted vague request into structured technical specifications');
        improvements.push('Enforced production completeness (no "// todo" placeholders)');
        improvements.push('Added defensive input handling');
      } else if (taskIntent === 'optimization') {
        instructions = [
          'Establish a measurable baseline before proposing changes.',
          `Identify the bottleneck using evidence and ${framework}-appropriate profiling.`,
          'Recommend targeted changes with trade-offs, risks, and before/after measurements.',
          'Provide a verification plan that demonstrates the improvement without regressions.'
        ];
        edgeCases = [
          'Regression behavior under edge-case inputs or peak load.',
          'Changes that improve one metric while degrading another.'
        ];
        constraints = [
          'Do not claim performance gains without measurements.',
          'Preserve existing behavior unless a change is explicitly requested.'
        ];
        improvements.push('Added evidence-based performance analysis and verification');
      } else if (taskIntent === 'explanation') {
        instructions = [
          'Explain the concept clearly and accurately at the requested level of detail.',
          'Use relevant examples tied to the supplied framework or project context.',
          'Distinguish facts, assumptions, and recommendations; avoid unnecessary code.'
        ];
        edgeCases = [
          'Common misconceptions and important caveats.',
          'Situations where the explanation does not apply.'
        ];
        constraints = [
          'Do not turn the request into an implementation task.',
          'Do not invent project details or unsupported claims.'
        ];
        improvements.push('Preserved the explanatory intent and avoided code-generation directives');
      } else if (taskIntent === 'research') {
        instructions = [
          'Research the requested options using credible, current evidence.',
          'Compare alternatives against explicit criteria, trade-offs, and constraints.',
          'Provide a recommendation with assumptions, risks, and open questions.'
        ];
        edgeCases = [
          'Evidence gaps or conflicting sources.',
          'Options that fail under important constraints.'
        ];
        constraints = [
          'Do not present speculation as verified fact.',
          'Do not turn research into implementation unless requested.'
        ];
        improvements.push('Added evidence-based comparison and recommendation structure');
      } else if (taskIntent === 'planning') {
        instructions = [
          'Produce a practical plan with scope, assumptions, phases, deliverables, and risks.',
          'Identify dependencies, decision points, and verification criteria.',
          'Keep implementation details proportional to the planning request.'
        ];
        edgeCases = [
          'Unknown dependencies and mitigation options.',
          'Scope changes and rollback or exit criteria.'
        ];
        constraints = [
          'Do not execute or write the implementation unless requested.',
          'Do not invent deadlines, resources, or project constraints.'
        ];
        improvements.push('Added planning structure without assuming implementation');
      } else {
        instructions = [
          'Address the request directly using a task-appropriate deliverable.',
          'Use the supplied framework and project context only where relevant.',
          'State assumptions, constraints, and useful next steps.'
        ];
        edgeCases = [
          'Ambiguous scope or missing information.',
          'Important limitations or failure modes relevant to the request.'
        ];
        constraints = [
          'Do not assume code is required.',
          'Do not invent project details or unsupported claims.'
        ];
        improvements.push('Preserved neutral task intent without code-generation assumptions');
      }
  }

  const preserveDomainNonCode =
    (auditTask && ['devops-infra', 'security-privacy', 'patent-compliance'].includes(useCase)) ||
    (reviewTask && useCase === 'code-review') ||
    (taskIntent === 'creative' && useCase === 'image-generation');
  if (!codeTask && !preserveDomainNonCode) {
    const nonCodeContent = getNonCodeTaskContent(taskIntent, framework);
    instructions = nonCodeContent.instructions;
    edgeCases = nonCodeContent.edgeCases;
    constraints = nonCodeContent.constraints;
    improvements.length = 0;
    improvements.push(nonCodeContent.improvement);
  }

  // Keyword matches are not enough: only apply safeguards relevant to the selected task.
  const safeguardUseCases: Record<string, UseCaseId[]> = {
    'Authentication & Session Security': ['feature-implementation', 'security-privacy', 'api-design', 'code-review', 'bug-fixing'],
    'Payment & Financial Integrity': ['feature-implementation', 'api-design', 'code-review', 'bug-fixing'],
    'Data Grid & Pagination Resilience': ['feature-implementation', 'ui-testing', 'code-review', 'bug-fixing'],
    'Accessible Modal & Dialog Interactions': ['feature-implementation', 'ui-testing', 'code-review', 'bug-fixing'],
    'Hardened Containerization': ['devops-docker', 'feature-implementation', 'code-review', 'bug-fixing'],
    'Database Execution & Optimization': ['db-optimization', 'feature-implementation', 'code-review', 'bug-fixing'],
    'API Contract & Resilient Semantics': ['api-design', 'feature-implementation', 'code-review', 'bug-fixing']
  };
  const paymentFallbackUseCases: UseCaseId[] = ['general-developer', 'code-refactoring'];
  // Dynamic Keyword & Safeguard Injections
  for (const safeguard of DYNAMIC_SAFEGUARDS) {
    const allowedUseCases = safeguardUseCases[safeguard.categoryName] || [];
    const paymentFallback = safeguard.categoryName === 'Payment & Financial Integrity' && paymentFallbackUseCases.includes(useCase);
    if ((codeTask || reviewTask) && (allowedUseCases.includes(useCase) || paymentFallback) && safeguard.matcher.test(trimmed)) {
      const safeguardInstructions = reviewTask ? safeguard.reviewInstructions : safeguard.instructions;
      const improvementText = reviewTask ? `Added ${safeguard.categoryName} review criteria` : safeguard.improvementText;
      // Append instructions and edge cases if not already present
      for (const inst of safeguardInstructions) {
        if (!instructions.includes(inst)) {
          instructions.push(inst);
        }
      }
      const safeguardEdgeCases = reviewTask ? (safeguard.reviewEdgeCases || safeguard.edgeCases) : safeguard.edgeCases;
      for (const ec of safeguardEdgeCases) {
        if (!edgeCases.includes(ec)) {
          edgeCases.push(ec);
        }
      }
      if (safeguard.constraints) {
        for (const c of safeguard.constraints) {
          if (!constraints.includes(c)) {
            constraints.push(c);
          }
        }
      }
      if (!improvements.includes(improvementText)) {
        improvements.push(improvementText);
      }
    }
  }

  // Adjust for Tone
  if (tone === 'crisp') {
    constraints.push('Be concise: avoid conversational introductions or conclusions. Deliver the requested technical result directly.');
    improvements.push('Tuned for crisp, zero-filler execution');
  } else if (tone === 'step-by-step') {
    const phases = auditTask || reviewTask
      ? '1. Scope, 2. Evidence, 3. Findings, 4. Recommendations.'
      : codeTask
        ? '1. Setup, 2. Implementation, 3. Verification.'
        : '1. Context, 2. Analysis, 3. Deliverable, 4. Next steps.';
    instructions.unshift(`Break down the solution into sequential phases: ${phases}`);
    improvements.push('Structured into guided step-by-step phases');
  } else if (tone === 'qa-adversarial') {
    if (codeTask || auditTask || reviewTask) {
      edgeCases.push('Security: Attempt injection, parameter tampering, and relevant adversarial inputs.');
      edgeCases.push('Concurrency: Rapid repeated actions, aborted requests, and out-of-order responses where applicable.');
    } else {
      edgeCases.push('Consider important caveats, counterexamples, and failure modes relevant to the requested task.');
      edgeCases.push('Identify unsupported assumptions and cases where the conclusion may not hold.');
    }
    improvements.push('Injected task-appropriate adversarial edge cases');
  }

  constraints.push('ANTI-HALLUCINATION GUARD: Do not invent project files, provider settings, endpoints, credentials, package APIs, or test results. Label assumptions and unavailable evidence.');
  if (codeTask) {
    constraints.push('DEFENSIVE PROGRAMMING: Validate external inputs and boundaries where relevant to the requested implementation.');
    constraints.push('ZERO-STUB DIRECTIVE: When writing code, provide complete implementations for the requested scope; do not use TODOs or omitted sections as substitutes.');
    improvements.push('Applied implementation-appropriate completeness guardrails');
  }
  if (auditTask || reviewTask) {
    constraints.push('EVIDENCE STANDARD: Support findings with concrete evidence, distinguish verified from unverified claims, and prioritize by impact.');
  }

  // Concrete verification commands tailored to framework & useCase
  const verificationCmds = getVerificationCommands(framework, useCase, taskIntent, trimmed);
  const verificationBlock = verificationCmds.length
    ? `\nRelevant verification commands:\n${verificationCmds.map(cmd => `   ${cmd}`).join('\n')}`
    : '';

  let outputFormat: string;
  switch (taskIntent) {
    case 'audit':
      outputFormat = `Provide an audit report: 1. Executive status with HEALTHY/WARNING/FAILED/UNVERIFIED/NOT APPLICABLE per checked item. 2. Scope and evidence for each check. 3. Findings and risks with severity, likelihood, impact, and evidence. 4. Prioritized remediation with safe steps and approval requirements. 5. Unverified items and access needed. 6. Final checklist. Do not output implementation code unless a specific fix is approved.${verificationBlock}`;
      break;
    case 'review':
      outputFormat = `Provide a review with prioritized findings, evidence, impact, and concrete recommendations. Include remediation diffs only where requested, and call out unverified assumptions.${verificationBlock}`;
      break;
    case 'debugging':
      outputFormat = `Provide reproduction steps, diagnosis, root cause, fix options, the requested corrected code, and regression verification.${verificationBlock}`;
      break;
    case 'testing':
      outputFormat = `Provide the requested tests or test plan, fixtures and mocks, relevant edge cases, and exact execution commands.${verificationBlock}`;
      break;
    case 'implementation':
      outputFormat = `Provide the requested implementation with architecture and key decisions, complete code for the requested scope, tests, execution instructions, and relevant verification.${verificationBlock}`;
      break;
    case 'optimization':
      outputFormat = `Provide the baseline, evidence-based bottleneck analysis, targeted changes, trade-offs, and before/after verification.${verificationBlock}`;
      break;
    case 'explanation':
      outputFormat = 'Provide a clear explanation with relevant examples, caveats, and a concise summary. Do not add an implementation unless requested.';
      break;
    case 'research':
      outputFormat = 'Provide researched options, evidence, trade-offs, a recommendation, assumptions, and open questions.';
      break;
    case 'planning':
      outputFormat = 'Provide a plan with scope, assumptions, phases, deliverables, dependencies, risks, and next steps.';
      break;
    case 'creative':
      outputFormat = 'Provide the requested creative deliverable with composition, style, constraints, and refinement notes.';
      break;
    default:
      outputFormat = 'Provide a task-appropriate deliverable with key decisions, relevant constraints, assumptions, risks, and next steps.';
  }

  // Wrap using Model Preset
  const modelPreset = MODEL_PRESETS[targetModel] || MODEL_PRESETS.gpt4o;
  const enhancedPrompt = modelPreset.formatWrapper({
    role,
    objective,
    context,
    instructions,
    edgeCases,
    constraints,
    outputFormat
  });

  if (totalSecrets > 0) {
    const secretTypes = Array.from(new Set(scrubbedSecrets.map(secret => secret.type))).join(', ');
    improvements.unshift(`🛡️ Redacted ${totalSecrets} sensitive credential(s) (${secretTypes}) to prevent token exposure`);
  }

  const executionForecast = generateExecutionForecast({
    rawPrompt: sanitizedPrompt,
    useCase,
    taskIntent,
    framework,
    improvements,
    verificationCmds,
    projectContext: sanitizedProjectContext
  });

  return {
    originalPrompt: scrubResult.hasSecrets ? sanitizedPrompt : rawPrompt,
    enhancedPrompt,
    useCase,
    targetModel,
    tone,
    framework,
    projectContext: sanitizedProjectContext,
    executionForecast,
    scrubbedSecrets: totalSecrets > 0 ? scrubbedSecrets : undefined,
    clarityScoreBefore: analysis.clarityScore,
    clarityScoreAfter: 98,
    improvements,
    detectedVariables: analysis.detectedVariables,
    timestamp: Date.now(),
    engineUsed: 'offline-smart-template'
  };
}
