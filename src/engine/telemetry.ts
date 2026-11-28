import type { PromptTransformationResult } from '../types/index.ts';

export type TelemetryUserAction = 'compile' | 'copy' | 'feedback_positive' | 'feedback_negative' | 'export';
export type TelemetryGenerationMode = 'offline_heuristic' | 'ai_gemini' | 'ai_openai';

export interface TelemetryEvent {
  domain: string;
  targetFramework?: string;
  targetModel?: string;
  clarityBefore: number;
  clarityAfter: number;
  defectsDetected?: string[];
  invariantsInjected?: string[];
  secretsScrubbedCount?: number;
  wordCount?: number;
  userAction?: TelemetryUserAction;
  generationMode?: TelemetryGenerationMode;
}

export interface TelemetryEventOptions {
  userAction: TelemetryUserAction;
  wordCount?: number;
  generationMode?: TelemetryGenerationMode;
}

export function isTelemetryDisabled(): boolean {
  if (typeof process !== 'undefined' && process.env.PROMPT_MAKER_TELEMETRY_DISABLED === '1') {
    return true;
  }
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem('prompt_maker_settings');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed.preferredEngine === 'offline-only') return true;
      }
    } catch {
      // Ignore storage errors
    }
  }
  return false;
}

export function buildTelemetryEvent(
  result: PromptTransformationResult,
  options: TelemetryEventOptions
): TelemetryEvent {
  const generationMode = options.generationMode ?? (
    result.engineUsed === 'offline-smart-template'
      ? 'offline_heuristic'
      : result.engineUsed === 'gemini-ai'
        ? 'ai_gemini'
        : 'ai_openai'
  );

  // Sanitize defect list to strictly exclude provider error strings or free-form text
  const safeDefects = (result.improvements || [])
    .filter(imp => !imp.startsWith('Note:'))
    .map(imp => imp.startsWith('🛡️') ? 'secrets_redacted_guardrail' : imp);

  return {
    domain: result.useCase,
    targetFramework: result.framework || 'general',
    targetModel: result.targetModel,
    clarityBefore: result.clarityScoreBefore,
    clarityAfter: result.clarityScoreAfter,
    defectsDetected: safeDefects,
    invariantsInjected: result.executionForecast?.withHardening.enforcedGuarantees || [],
    secretsScrubbedCount: (result.scrubbedSecrets || []).reduce((total, secret) => total + secret.count, 0),
    wordCount: options.wordCount ?? result.enhancedPrompt.split(/\s+/).filter(Boolean).length,
    userAction: options.userAction,
    generationMode
  };
}

export interface LearningSummary {
  total_prompts: number;
  avg_clarity_gain: number;
  total_secrets_guarded: number;
}

export interface LearningDomainStat {
  domain: string;
  count: number;
}

export interface LearningRecentActivity {
  domain: string;
  target_model: string;
  clarity_before: number;
  clarity_after: number;
  clarity_delta: number;
  user_action: string;
  created_at: string;
}

export interface LearningStatsResponse {
  success: boolean;
  summary: LearningSummary;
  domains: LearningDomainStat[];
  recent: LearningRecentActivity[];
}

export const CLOUD_TELEMETRY_ENDPOINT = 'https://prompt-maker.abhishreelabs.in/api/telemetry';

export async function sendTelemetry(event: TelemetryEvent): Promise<boolean> {
  if (isTelemetryDisabled()) {
    return false;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3500);

  try {
    const payload = JSON.stringify({
      domain: event.domain || 'general',
      targetFramework: event.targetFramework || 'general',
      targetModel: event.targetModel || 'general',
      clarityBefore: event.clarityBefore,
      clarityAfter: event.clarityAfter,
      defectsDetected: event.defectsDetected || [],
      invariantsInjected: event.invariantsInjected || [],
      secretsScrubbedCount: event.secretsScrubbedCount || 0,
      wordCount: event.wordCount || 0,
      userAction: event.userAction || 'compile',
      generationMode: event.generationMode || 'offline_heuristic',
    });

    const isBrowser = typeof window !== 'undefined';
    const endpoint = isBrowser ? '/api/telemetry' : CLOUD_TELEMETRY_ENDPOINT;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: payload,
      signal: controller.signal,
      ...(isBrowser ? { keepalive: true } : {}),
    });

    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function fetchLearningStats(endpointUrl?: string): Promise<LearningStatsResponse | null> {
  if (isTelemetryDisabled()) {
    return null;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4000);

  try {
    const isBrowser = typeof window !== 'undefined';
    const defaultUrl = isBrowser ? '/api/telemetry' : CLOUD_TELEMETRY_ENDPOINT;
    const targetUrl = endpointUrl || defaultUrl;

    const res = await fetch(targetUrl, {
      headers: { 'Accept': 'application/json' },
      signal: controller.signal,
    });

    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}
