import type { UseCaseId, ExecutionForecast } from '../types/index.ts';
import type { TaskIntent } from './taskIntent.ts';

interface ForecastParams {
  rawPrompt: string;
  useCase: UseCaseId;
  taskIntent: TaskIntent;
  framework: string;
  improvements: string[];
  verificationCmds: string[];
  projectContext?: string;
}

function getDomainPitfall(useCase: UseCaseId): string {
  switch (useCase) {
    case 'ui-testing':
      return 'Relies on brittle CSS/XPath locators and arbitrary sleep() calls that flake in CI';
    case 'unit-testing':
      return 'Mocks internal implementation details rather than external contract boundaries';
    case 'db-optimization':
      return 'Emits unindexed full-table scans and vulnerable string-concatenated SQL queries';
    case 'security-privacy':
      return 'Fails to sanitize sensitive parameters and leaves timing or credential leakage vectors open';
    case 'api-design':
      return 'Omits input payload validation schemas and leaks internal stack traces on errors';
    case 'devops-infra':
    case 'devops-docker':
      return 'Uses unpinned dependencies, root containers, and missing healthcheck probes';
    default:
      return 'Omits boundary conditions and negative test paths, leading to silent runtime crashes';
  }
}

function getAuditPitfalls(useCase: UseCaseId): string[] {
  if (useCase === 'devops-infra') {
    return [
      'Claims service health without evidence or access',
      'Treats unverified checks as passing',
      'Recommends production changes without approval',
      'Assumes keep-alive or heartbeat traffic is allowed by provider policy'
    ];
  }
  if (useCase === 'security-privacy') {
    return [
      'Treats missing evidence as proof that a control is effective',
      'Exposes sensitive data or credentials in findings',
      'Reports implementation advice as a verified security result',
      'Ignores data lifecycle, authentication, or trust-boundary risks'
    ];
  }
  return [
    'Guesses audit scope without identifying the requested boundaries',
    'Presents unsupported claims as verified findings',
    'Omits evidence, impact, or remediation priorities',
    'Makes changes instead of reporting approval-gated recommendations'
  ];
}

function getAuditActionPlan(useCase: UseCaseId, stackLabel: string): string[] {
  if (useCase === 'devops-infra') {
    return [
      `Scope Alignment: Identifies services and checks relevant to ${stackLabel}`,
      'Read-Only Evidence: Inspects configuration, logs, dashboards, and safe probes',
      'Status Assessment: Separates verified, failed, warning, unverified, and not-applicable results',
      'Risk Prioritization: Reports downtime risks, policy constraints, and approval-gated remediation'
    ];
  }
  if (useCase === 'security-privacy') {
    return [
      `Scope Alignment: Maps sensitive data flows and trust boundaries in ${stackLabel}`,
      'Read-Only Evidence: Inspects code, configuration, logs, and control behavior',
      'Control Assessment: Evaluates authentication, data lifecycle, XSS, memory, and secret handling',
      'Risk Prioritization: Reports evidence-backed findings and approval-gated remediation'
    ];
  }
  return [
    `Scope Alignment: Defines the requested audit boundaries in ${stackLabel}`,
    'Read-Only Evidence: Collects verifiable evidence for each check',
    'Finding Assessment: Separates verified results from assumptions and unavailable checks',
    'Risk Prioritization: Provides impact, severity, and approval-gated recommendations'
  ];
}

function getAuditGuarantees(useCase: UseCaseId): string[] {
  if (useCase === 'devops-infra') {
    return [
      'Evidence Standard: Every status claim must cite evidence or be marked unverified',
      'Read-Only Default: Production changes require explicit approval',
      'Policy Verification: Provider limits and inactivity behavior must be checked against current policy',
      'Secret Safety: Never expose credentials, tokens, database URLs, or private origins'
    ];
  }
  if (useCase === 'security-privacy') {
    return [
      'Evidence Standard: Every finding must cite evidence or be marked unverified',
      'Read-Only Default: Security changes require explicit approval',
      'Sensitive Data Safety: Never expose credentials, personal data, or private message content',
      'Scope Discipline: Assess only controls and risks relevant to the requested audit'
    ];
  }
  return [
    'Evidence Standard: Every finding must cite evidence or be marked unverified',
    'Read-Only Default: Changes require explicit approval',
    'Scope Discipline: Assess only the requested boundaries and controls',
    'Anti-Hallucination Guard: Do not invent findings, files, settings, or test results'
  ];
}

export function generateExecutionForecast(params: ForecastParams): ExecutionForecast {
  const { rawPrompt, useCase, taskIntent, framework, improvements, verificationCmds, projectContext } = params;

  const stackLabel = projectContext || framework || 'Current Tech Stack';
  const promptBrief = rawPrompt ? `"${rawPrompt.slice(0, 40)}${rawPrompt.length > 40 ? '...' : ''}"` : 'the user brief';
  const codeTask = ['implementation', 'debugging', 'testing', 'optimization'].includes(taskIntent);
  const includeVerification = codeTask || taskIntent === 'audit' || taskIntent === 'review';

  const pitfalls = codeTask
    ? [
        'Emits lazy stubs (e.g. "// TODO: implement logic here", "// add remaining routes")',
        `Guesses architecture for ${promptBrief} without validating against actual project conventions`,
        getDomainPitfall(useCase),
        'No automated test verification commands run to guarantee regression safety'
      ]
    : taskIntent === 'audit'
      ? getAuditPitfalls(useCase)
      : taskIntent === 'review'
        ? [
            'Produces a superficial summary without tracing evidence',
            'Misses security, correctness, or maintainability risks',
            'Gives vague recommendations without impact or remediation',
            'Invents issues unsupported by the reviewed code'
          ]
        : [
            'Guesses intent for the request without resolving ambiguity',
            'Adds irrelevant implementation or code-generation requirements',
            `Ignores supplied project context for ${promptBrief}`,
            'Presents assumptions as verified facts'
          ];

  const actionPlan = codeTask
    ? [
        `Context Alignment: Inspects and aligns with target architecture (${stackLabel})`,
        'Scoped Implementation: Writes complete code for the requested behavior without placeholders',
        'Defensive Boundary Enforcement: Handles relevant inputs, failures, and edge cases',
        'Automated Verification: Runs relevant test, typecheck, and build commands'
      ]
    : taskIntent === 'audit'
      ? getAuditActionPlan(useCase, stackLabel)
      : taskIntent === 'review'
        ? [
            `Scope Alignment: Reviews the requested code or design in ${stackLabel}`,
            'Evidence Tracing: Connects each finding to concrete code or behavior',
            'Impact Prioritization: Ranks findings by severity, likelihood, and maintainability impact',
            'Actionable Recommendations: Provides concrete fixes and remediation diffs where requested'
          ]
        : [
            `Intent Alignment: Preserves the requested task and context (${stackLabel})`,
            'Evidence-Based Analysis: Uses verified facts and labels assumptions',
            'Task-Appropriate Deliverable: Avoids unrelated code or implementation requirements',
            'Clear Next Steps: Summarizes recommendations, risks, and open questions'
          ];

  const enforcedGuarantees = codeTask
    ? [
        'Zero-Stub Directive: Banned from emitting partial code or TODO comments',
        'Anti-Hallucination Guard: Restricted to stable, verified package APIs',
        'Type Safety Contract: Enforces strict typing and schema validation across relevant boundaries',
        'Verification Assertions: Requires relevant terminal verification commands'
      ]
    : taskIntent === 'audit'
      ? getAuditGuarantees(useCase)
      : taskIntent === 'review'
        ? [
            'Evidence Standard: Every finding must identify concrete evidence and impact',
            'Prioritization: Findings must be ranked by severity and likelihood',
            'Actionability: Recommendations must be specific and feasible',
            'Anti-Hallucination Guard: Do not invent issues, files, APIs, or test results'
        ]
        : [
            'Intent Preservation: Do not convert the request into an unrelated implementation',
            'Anti-Hallucination Guard: Do not invent project details or unsupported claims',
            'Evidence Standard: Distinguish verified facts, assumptions, and recommendations',
            'Scope Discipline: Add only task-relevant context and next steps'
          ];

  for (const improvement of improvements.slice(0, 2)) {
    if (!improvement.startsWith('Note:') && !improvement.startsWith('🛡️')) {
      enforcedGuarantees.push(`Domain Hardening: ${improvement}`);
    }
  }

  const expectedOutcome = codeTask
    ? 'Complete, verifiable code changes that satisfy the requested scope and relevant checks.'
    : taskIntent === 'audit'
      ? 'An evidence-backed audit report with verified status, risks, and approval-gated remediation.'
      : taskIntent === 'review'
        ? 'A prioritized, evidence-backed review with actionable recommendations.'
        : 'A task-appropriate deliverable that preserves intent and clearly states assumptions and next steps.';

  return {
    withoutHardening: {
      behavior: codeTask
        ? 'Agent acts as a conversational chatbot, guessing intent and skipping structural constraints.'
        : 'Agent guesses intent, adds irrelevant requirements, and presents unsupported claims.',
      likelyPitfalls: pitfalls,
      expectedOutcome: codeTask
        ? 'High risk of broken code, missing imports, lazy stubs, and failed manual integration.'
        : 'Low-confidence output that misses the requested task or obscures important risks.'
    },
    withHardening: {
      agentActionPlan: actionPlan,
      enforcedGuarantees,
      verificationCommands: includeVerification ? verificationCmds : [],
      expectedOutcome
    }
  };
}
