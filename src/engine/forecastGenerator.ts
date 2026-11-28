import type { UseCaseId, ExecutionForecast } from '../types/index.ts';

interface ForecastParams {
  rawPrompt: string;
  useCase: UseCaseId;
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

export function generateExecutionForecast(params: ForecastParams): ExecutionForecast {
  const { rawPrompt, useCase, framework, improvements, verificationCmds, projectContext } = params;

  const stackLabel = projectContext || framework || 'Current Tech Stack';
  const promptBrief = rawPrompt ? `"${rawPrompt.slice(0, 40)}${rawPrompt.length > 40 ? '...' : ''}"` : 'the user brief';

  // Domain-tailored pitfalls
  const pitfalls: string[] = [
    'Emits lazy stubs (e.g. "// TODO: implement logic here", "// add remaining routes")',
    `Guesses architecture for ${promptBrief} without validating against actual project conventions`,
    getDomainPitfall(useCase),
    'No automated test verification commands run to guarantee regression safety'
  ];

  // Domain-tailored action plan
  const actionPlan: string[] = [
    `Context Alignment: Inspects and aligns with target architecture (${stackLabel})`,
    'Zero-Stub Code Generation: Writes 100% complete, runnable implementation with zero placeholders',
    'Defensive Boundary Enforcement: Wraps inputs and external I/O with schema validation & error handlers',
    'Automated Verification: Executes test & build commands to ensure zero regressions'
  ];

  const enforcedGuarantees: string[] = [
    'Zero-Stub Directive: Banned from emitting partial code or TODO comments',
    'Anti-Hallucination Guard: Restricted to stable, verified package APIs',
    'Type Safety Contract: Enforces strict typing and schema validation across all boundaries',
    'Verification Assertions: Requires terminal verification commands to pass cleanly'
  ];

  // Incorporate specific improvements detected for this prompt
  if (improvements && improvements.length > 0) {
    for (const imp of improvements.slice(0, 2)) {
      if (!imp.startsWith('Note:') && !imp.startsWith('🛡️')) {
        enforcedGuarantees.push(`Domain Hardening: ${imp}`);
      }
    }
  }

  return {
    withoutHardening: {
      behavior: 'Agent acts as a conversational chatbot, guessing intent and skipping structural constraints.',
      likelyPitfalls: pitfalls,
      expectedOutcome: 'High risk of broken code, missing imports, lazy stubs, and failed manual integration.'
    },
    withHardening: {
      agentActionPlan: actionPlan,
      enforcedGuarantees,
      verificationCommands: verificationCmds,
      expectedOutcome: 'Production-ready, directly mergeable code that satisfies typechecks and automated tests on the first run.'
    }
  };
}
