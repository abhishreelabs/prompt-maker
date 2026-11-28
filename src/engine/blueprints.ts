import type { LearnedPromptItem } from '../types/index.ts';
import { LEARNED_USER_PROMPTS } from '../data/learnedPrompts.ts';
import { isTelemetryDisabled } from './telemetry.ts';

export interface BlueprintsApiResponse {
  success: boolean;
  count: number;
  blueprints: LearnedPromptItem[];
  source: string;
}

export async function fetchBlueprintsFromD1(): Promise<{ blueprints: LearnedPromptItem[]; source: 'd1' | 'local' }> {
  try {
    if (typeof window === 'undefined' || isTelemetryDisabled()) {
      return { blueprints: LEARNED_USER_PROMPTS, source: 'local' };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000);

    const res = await fetch('/api/blueprints', { signal: controller.signal });
    clearTimeout(timeoutId);

    if (!res.ok) {
      return { blueprints: LEARNED_USER_PROMPTS, source: 'local' };
    }

    const data: BlueprintsApiResponse = await res.json();
    if (data.success && Array.isArray(data.blueprints) && data.blueprints.length > 0) {
      // Validate schema of each blueprint row
      const sanitized = data.blueprints.map(b => ({
        ...b,
        id: String(b.id || ''),
        project: String(b.project || ''),
        category: (b.category as any) || 'general-developer',
        rawUserPrompt: String(b.rawUserPrompt || ''),
        context: String(b.context || ''),
        targetStack: String(b.targetStack || ''),
        whyItFailedBefore: String(b.whyItFailedBefore || ''),
        keyUpgrades: Array.isArray(b.keyUpgrades) ? b.keyUpgrades.filter(u => typeof u === 'string') : []
      }));
      return { blueprints: sanitized, source: 'd1' };
    }

    return { blueprints: LEARNED_USER_PROMPTS, source: 'local' };
  } catch {
    // Offline / fallback to bundled blueprints
    return { blueprints: LEARNED_USER_PROMPTS, source: 'local' };
  }
}
