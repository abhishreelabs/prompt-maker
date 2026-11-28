interface Env {
  DB: D1Database;
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer'
};

const MAX_BODY_BYTES = 16 * 1024;
const RATE_LIMIT_PER_MINUTE = 30;
const TARGET_MODELS = ['claude', 'gpt4o', 'gemini', 'cursor', 'general'] as const;
const USER_ACTIONS = ['compile', 'copy', 'feedback_positive', 'feedback_negative', 'export'] as const;
const GENERATION_MODES = ['offline_heuristic', 'ai_gemini', 'ai_openai'] as const;
const ALLOWED_FIELDS = new Set([
  'domain',
  'targetFramework',
  'targetModel',
  'clarityBefore',
  'clarityAfter',
  'defectsDetected',
  'invariantsInjected',
  'secretsScrubbedCount',
  'wordCount',
  'userAction',
  'generationMode'
]);

interface TelemetryPayload {
  domain?: string;
  targetFramework?: string;
  targetModel?: string;
  clarityBefore?: number;
  clarityAfter?: number;
  defectsDetected?: string[];
  invariantsInjected?: string[];
  secretsScrubbedCount?: number;
  wordCount?: number;
  userAction?: string;
  generationMode?: string;
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...headers
    }
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readText(value: unknown, fallback: string, maxLength: number): string | null {
  if (value === undefined) return fallback;
  if (typeof value !== 'string') return null;
  const normalized = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return (normalized || fallback).slice(0, maxLength);
}

function readScore(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100
    ? Math.round(value)
    : null;
}

function readCount(value: unknown): number | null {
  if (value === undefined) return 0;
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1_000_000
    ? value
    : null;
}

function readStringArray(value: unknown, maxItemLength: number): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 20) return null;

  const items: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    const normalized = item.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxItemLength);
    if (normalized) items.push(normalized);
  }
  return items;
}

function readEnum<T extends string>(value: unknown, fallback: T, allowed: readonly T[]): T | null {
  if (value === undefined) return fallback;
  return typeof value === 'string' && allowed.includes(value as T) ? value as T : null;
}

function parseTelemetryPayload(value: unknown): TelemetryPayload | null {
  if (!isRecord(value) || Object.keys(value).some(key => !ALLOWED_FIELDS.has(key))) {
    return null;
  }

  const domain = readText(value.domain, 'general', 50);
  const targetFramework = readText(value.targetFramework, 'general', 30);
  const targetModel = readEnum(value.targetModel, 'general', TARGET_MODELS);
  const clarityBefore = readScore(value.clarityBefore);
  const clarityAfter = readScore(value.clarityAfter);
  const defectsDetected = readStringArray(value.defectsDetected, 50);
  const invariantsInjected = readStringArray(value.invariantsInjected, 100);
  const secretsScrubbedCount = readCount(value.secretsScrubbedCount);
  const wordCount = readCount(value.wordCount);
  const userAction = readEnum(value.userAction, 'compile', USER_ACTIONS);
  const generationMode = readEnum(value.generationMode, 'offline_heuristic', GENERATION_MODES);

  if (
    !domain || !/^[a-z0-9-]+$/.test(domain) || !targetFramework || !targetModel ||
    clarityBefore === null || clarityAfter === null || !defectsDetected || !invariantsInjected ||
    secretsScrubbedCount === null || wordCount === null || !userAction || !generationMode
  ) {
    return null;
  }

  return {
    domain,
    targetFramework,
    targetModel,
    clarityBefore,
    clarityAfter,
    defectsDetected,
    invariantsInjected,
    secretsScrubbedCount,
    wordCount,
    userAction,
    generationMode
  };
}

async function getRateLimitKey(request: Request): Promise<string> {
  const identity = request.headers.get('cf-connecting-ip') || 'unknown';
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`prompt-maker-telemetry-v1:${identity}`)
  );
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function consumeRateLimit(db: D1Database, key: string): Promise<number> {
  const windowStart = Math.floor(Date.now() / 60_000);
  const [, result] = await db.batch<{ request_count: number }>([
    db.prepare('DELETE FROM telemetry_rate_limits WHERE window_start < ?').bind(windowStart - 1),
    db.prepare(`
      INSERT INTO telemetry_rate_limits (rate_key, window_start, request_count)
      VALUES (?, ?, 1)
      ON CONFLICT(rate_key) DO UPDATE SET
        request_count = CASE
          WHEN telemetry_rate_limits.window_start = excluded.window_start
          THEN telemetry_rate_limits.request_count + 1
          ELSE 1
        END,
        window_start = excluded.window_start
      RETURNING request_count
    `).bind(key, windowStart)
  ]);

  return result?.results[0]?.request_count ?? 1;
}

export const onRequestOptions: PagesFunction<Env> = async () => {
  return new Response(null, { status: 204, headers: corsHeaders });
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return jsonResponse({ success: false, error: 'Telemetry is unavailable' }, 500);
    }

    const requestCount = await consumeRateLimit(env.DB, await getRateLimitKey(request));
    if (requestCount > RATE_LIMIT_PER_MINUTE) {
      return jsonResponse(
        { success: false, error: 'Rate limit exceeded' },
        429,
        { 'Retry-After': '60' }
      );
    }

    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
      return jsonResponse({ success: false, error: 'Content-Type must be application/json' }, 415);
    }

    const contentLength = request.headers.get('content-length');
    if (contentLength && parseInt(contentLength, 10) > MAX_BODY_BYTES) {
      return jsonResponse({ success: false, error: 'Payload too large' }, 413);
    }

    const body = await request.text();
    if (new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES) {
      return jsonResponse({ success: false, error: 'Payload too large' }, 413);
    }

    let rawPayload: unknown;
    try {
      rawPayload = JSON.parse(body);
    } catch {
      return jsonResponse({ success: false, error: 'Invalid JSON payload' }, 400);
    }

    const payload = parseTelemetryPayload(rawPayload);
    if (!payload) {
      return jsonResponse({ success: false, error: 'Invalid telemetry payload' }, 400);
    }

    const id = crypto.randomUUID();
    await env.DB.prepare(`
      INSERT INTO prompt_insights (
        id, domain, target_framework, target_model,
        clarity_before, clarity_after,
        defects_detected, invariants_injected,
        secrets_scrubbed_count, word_count,
        user_action, generation_mode
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id,
      payload.domain,
      payload.targetFramework,
      payload.targetModel,
      payload.clarityBefore,
      payload.clarityAfter,
      JSON.stringify(payload.defectsDetected),
      JSON.stringify(payload.invariantsInjected),
      payload.secretsScrubbedCount,
      payload.wordCount,
      payload.userAction,
      payload.generationMode
    ).run();

    return jsonResponse({ success: true, id, message: 'Telemetry recorded' });
  } catch (err) {
    console.error('Telemetry write failed', err);
    return jsonResponse({ success: false, error: 'Telemetry is unavailable' }, 500);
  }
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    const { env } = context;

    if (!env.DB) {
      return jsonResponse({ success: false, error: 'Telemetry is unavailable' }, 500);
    }

    const [totals, domains, recent] = await Promise.all([
      env.DB.prepare(`
        SELECT
          COUNT(*) as total_prompts,
          COALESCE(ROUND(AVG(CASE WHEN user_action = 'compile' THEN clarity_delta ELSE NULL END), 1), 0) as avg_clarity_gain,
          COALESCE(SUM(secrets_scrubbed_count), 0) as total_secrets_guarded
        FROM prompt_insights
      `).first(),
      env.DB.prepare(`
        SELECT domain, COUNT(*) as count
        FROM prompt_insights
        GROUP BY domain
        ORDER BY count DESC
        LIMIT 6
      `).all(),
      env.DB.prepare(`
        SELECT domain, target_model, clarity_before, clarity_after, clarity_delta, user_action, created_at
        FROM prompt_insights
        ORDER BY created_at DESC
        LIMIT 8
      `).all()
    ]);

    return jsonResponse({
      success: true,
      summary: totals,
      domains: domains.results,
      recent: recent.results
    }, 200, {
      'Cache-Control': 'public, max-age=15, s-maxage=30'
    });
  } catch (err) {
    console.error('Telemetry read failed', err);
    return jsonResponse({ success: false, error: 'Telemetry is unavailable' }, 500);
  }
};
