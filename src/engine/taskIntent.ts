import type { UseCaseId } from '../types/index.ts';

export type TaskIntent =
  | 'audit'
  | 'review'
  | 'debugging'
  | 'testing'
  | 'implementation'
  | 'optimization'
  | 'research'
  | 'explanation'
  | 'planning'
  | 'creative'
  | 'general';

const LEADING_PREFIX = '(?:(?:please|can you|could you|would you)\\s+){0,3}';
const AUTHORING_VERBS = '(?:create|make|develop|write|draft|generate|produce|prepare|give me)';
const AUTHORING_PHRASE = new RegExp(`^${LEADING_PREFIX}${AUTHORING_VERBS}\\s+([^.!?;\\n]+)`, 'i');
const EXPLANATION_PHRASE = new RegExp(`^${LEADING_PREFIX}(?:help me (?:understand|explain)|walk me through|understand how|understand why)\\b`, 'i');
const MAKE_IMAGE_SMALLER = new RegExp(`^${LEADING_PREFIX}make\\s+(?:this|the)\\s+(?:docker\\s+)?image\\s+smaller\\b`, 'i');
const LEADING_INTENT = new RegExp(`^${LEADING_PREFIX}(audit|review|inspect|assess|analyze|analyse|evaluate|examine|diagnose|check|verify|find|explain|describe|summarize|research|compare|investigate|plan|outline|optimize|optimise|implement|build|create|make|add|configure|deploy|set up|setup|write|develop|migrate|refactor|fix|secure|harden|protect|enable|install|generate|produce|draft|prepare|give me)\\b`, 'i');
const COMPOUND_ACTION = /\b(?:and|then|&|;)\s*(fix|implement|configure|deploy|build|create|add|refactor|secure|harden|protect|write|develop|migrate|patch|update|change|modify|remove|delete|enable|install|generate|produce|draft|prepare)\b/gi;
const COMPOUND_OPTIMIZATION = /\b(?:and|then|&|;)\s*(?:optimize|optimise)\b/i;
const IMPLEMENTATION_INTENT = /\b(implement|build|create|make|add|configure|deploy|set up|setup|write|develop|migrate|refactor|fix|secure|harden|protect|enable|install|generate|produce|draft|prepare|give me)\b/i;
const AUDIT_SIGNAL = /\b(audit|review|inspect|assess|analyze|analyse|analysis|evaluate|evaluation|examine|examination|diagnose|diagnosis|readiness|health check|status check|failure|failed|error|issue|issues|problem|problems|vulnerability|vulnerabilities|risk|risks|not working|lookup failure)\b/i;
const EMBEDDED_AUDIT_SIGNAL = /\b(?:check|verify)\s+(?:whether|if|that)\b/i;
const OPTIMIZATION_INTENT = /\b(optimize|optimise|performance|speed up|faster|latency|(?:reduce|minimize|shrink)\s+(?:(?:this|the)\s+)?(?:size\s+of\s+(?:this|the)\s+(?:docker\s+)?image|(?:docker\s+)?image(?:'s|s)?\s+size)|make\s+(?:this|the)\s+(?:docker\s+)?image\s+smaller|shrink\s+(?:this|the)\s+(?:docker\s+)?image)\b/i;

function getDeliverablePhrase(text: string): string {
  return text.trim().split(/\b(?:of|for|on|about|to|that|which|who)\b/i)[0];
}

function hasImplementationArtifactHead(phrase: string): boolean {
  return /\b(?:component|generator|tool|system|service|function|script|endpoint|api|dashboard|app|application|library|package|module|worker|agent|bot|plugin|extension|regex|action|workflow|chart|diagram|visualization|widget|page|screen|layout|template|snippet|utility|cli|command)\s*$/i.test(phrase);
}

function getAuthoredDeliverableIntent(prompt: string): TaskIntent | undefined {
  const match = prompt.match(AUTHORING_PHRASE);
  if (!match) return undefined;
  const phrase = getDeliverablePhrase(match[1]);
  if (hasImplementationArtifactHead(phrase)) return undefined;

  if (/\b(?:audit|assessment|evaluation)\b/i.test(phrase)) return 'audit';
  if (/\breview\b/i.test(phrase)) return 'review';
  if (/\b(?:plan|strategy|roadmap)\b/i.test(phrase)) return 'planning';
  if (/\bcomparison\b/i.test(phrase)) return 'research';
  if (/\b(?:summary|overview|description|explanation|analysis|diagnosis)\b/i.test(phrase)) return 'explanation';
  if (/\breport\b/i.test(phrase)) {
    return /\b(audit|security|assessment|findings|vulnerabilities|evaluation)\b/i.test(prompt) ? 'audit' : 'research';
  }
  if (/\b(?:list|table|recommendations|write-up|writeup|findings|matrix|inventory|checklist)\b/i.test(phrase)) return 'audit';
  return undefined;
}

function isNonImplementationDeliverable(text: string): boolean {
  const phrase = getDeliverablePhrase(text);
  if (hasImplementationArtifactHead(phrase)) return false;
  return /\b(?:report|plan|summary|checklist|comparison|overview|documentation|docs|list|table|recommendations|write-up|writeup|assessment|evaluation|analysis|findings|matrix|inventory|strategy|roadmap|diagnosis)\b/i.test(phrase);
}

function getLeadingIntent(prompt: string): TaskIntent | undefined {
  const match = prompt.match(LEADING_INTENT);
  if (!match) return undefined;

  switch (match[1].toLowerCase()) {
    case 'audit':
    case 'inspect':
    case 'assess':
    case 'analyze':
    case 'analyse':
    case 'evaluate':
    case 'examine':
    case 'diagnose':
    case 'check':
    case 'verify':
    case 'find':
      return 'audit';
    case 'review':
      return 'review';
    case 'explain':
    case 'describe':
    case 'summarize':
      return 'explanation';
    case 'research':
    case 'compare':
    case 'investigate':
      return 'research';
    case 'plan':
    case 'outline':
      return 'planning';
    case 'optimize':
    case 'optimise':
      return 'optimization';
    default:
      return 'implementation';
  }
}

function hasCompoundImplementation(prompt: string): boolean {
  for (const match of prompt.matchAll(COMPOUND_ACTION)) {
    const remainder = prompt.slice((match.index || 0) + match[0].length);
    if (!isNonImplementationDeliverable(remainder)) return true;
  }
  return false;
}

function getCompoundIntent(useCase: UseCaseId): TaskIntent {
  if (useCase === 'bug-fixing') return 'debugging';
  if (useCase === 'ui-testing' || useCase === 'unit-testing') return 'testing';
  return 'implementation';
}

export function classifyTaskIntent(prompt: string, useCase: UseCaseId): TaskIntent {
  prompt = prompt.trim();
  if (COMPOUND_OPTIMIZATION.test(prompt)) return 'optimization';
  if (hasCompoundImplementation(prompt)) return getCompoundIntent(useCase);
  if (MAKE_IMAGE_SMALLER.test(prompt)) return 'optimization';

  const authoredIntent = getAuthoredDeliverableIntent(prompt);
  if (authoredIntent) return authoredIntent;
  if (EXPLANATION_PHRASE.test(prompt)) return 'explanation';

  const leadingIntent = getLeadingIntent(prompt);
  if (leadingIntent) {
    if (leadingIntent === 'implementation' && useCase === 'bug-fixing') return 'debugging';
    if (leadingIntent === 'implementation' && (useCase === 'ui-testing' || useCase === 'unit-testing')) return 'testing';
    if (leadingIntent === 'implementation' && useCase === 'image-generation') return 'creative';
    return leadingIntent;
  }

  if (/\bhow to\b|\bwhat (?:is|are)\b|\bhow (?:does|do|can|would)\b|\bwhy (?:is|are|does|do|did|would)\b|\bwhat (?:caused|is causing)\b/i.test(prompt)) return 'explanation';
  if (useCase === 'ui-testing' || useCase === 'unit-testing') return 'testing';
  if (EMBEDDED_AUDIT_SIGNAL.test(prompt)) return 'audit';
  if (/\b(audit|readiness|health check|status check)\b/i.test(prompt)) return 'audit';
  if (/\b(versus|vs\.?|pros and cons|trade-?offs?|what (?:are|is) the options)\b/i.test(prompt)) return 'research';
  if (/\b(roadmap|strategy|design brief|architecture plan|plan (?:for|a|to))\b/i.test(prompt)) return 'planning';
  if (OPTIMIZATION_INTENT.test(prompt)) return 'optimization';
  if (useCase === 'db-optimization') return 'optimization';
  if (useCase === 'patent-compliance') return 'audit';
  if (useCase === 'code-review') return 'review';
  if (useCase === 'bug-fixing') return 'debugging';
  if (useCase === 'image-generation') return 'creative';

  if (useCase === 'security-privacy') {
    return AUDIT_SIGNAL.test(prompt) ? 'audit' : 'implementation';
  }

  if (useCase === 'devops-infra' || useCase === 'devops-docker') {
    return AUDIT_SIGNAL.test(prompt) ? 'audit' : IMPLEMENTATION_INTENT.test(prompt) ? 'implementation' : 'general';
  }

  if (useCase === 'general-developer') {
    if (IMPLEMENTATION_INTENT.test(prompt)) return 'implementation';
    return 'general';
  }

  return 'implementation';
}

export function isCodeTaskIntent(intent: TaskIntent): boolean {
  return ['implementation', 'debugging', 'testing', 'optimization'].includes(intent);
}
