import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestGet, onRequestOptions, onRequestPost } from '../functions/api/telemetry.ts';

const validPayload = {
  domain: 'security-privacy',
  targetFramework: 'Node.js',
  targetModel: 'claude',
  clarityBefore: 24,
  clarityAfter: 98,
  defectsDetected: ['Added rate limiting'],
  invariantsInjected: ['constant-time comparison'],
  secretsScrubbedCount: 2,
  wordCount: 42,
  userAction: 'compile',
  generationMode: 'offline_heuristic'
};

function createStatement(query, values, state) {
  return {
    query,
    values,
    bind(...boundValues) {
      return createStatement(query, boundValues, state);
    },
    async run() {
      state.statements.push({ query, values });
      if (query.includes('INSERT INTO prompt_insights')) state.inserts.push(values);
      return { success: true, results: [], meta: {} };
    },
    async first() {
      state.statements.push({ query, values });
      return query.includes('COUNT(*) as total_prompts') ? state.totals : null;
    },
    async all() {
      state.statements.push({ query, values });
      return {
        success: true,
        results: query.includes('GROUP BY domain') ? state.domains : state.recent,
        meta: {}
      };
    }
  };
}

function createDb(options = {}) {
  const state = {
    inserts: [],
    statements: [],
    rateCount: options.rateCount ?? 0,
    rateWindow: Math.floor(Date.now() / 60_000),
    totals: options.totals ?? { total_prompts: 4, avg_clarity_gain: 65.2, total_secrets_guarded: 3 },
    domains: options.domains ?? [{ domain: 'security-privacy', count: 4 }],
    recent: options.recent ?? []
  };

  return {
    state,
    prepare(query) {
      return createStatement(query, [], state);
    },
    async batch(statements) {
      state.statements.push(...statements);
      const upsert = statements[1];
      state.rateCount = state.rateWindow === upsert.values[1] ? state.rateCount + 1 : 1;
      state.rateWindow = upsert.values[1];
      return [
        { success: true, results: [], meta: {} },
        { success: true, results: [{ request_count: state.rateCount }], meta: {} }
      ];
    }
  };
}

function createRequest(payload = validPayload, headers = {}) {
  return new Request('https://example.com/api/telemetry', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'cf-connecting-ip': '203.0.113.10',
      ...headers
    },
    body: JSON.stringify(payload)
  });
}

test('telemetry POST validates and stores a bounded Zero-PII event', async () => {
  const db = createDb();
  const response = await onRequestPost({ request: createRequest(), env: { DB: db } });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(db.state.inserts.length, 1);
  assert.equal(db.state.inserts[0][1], 'security-privacy');
  assert.equal(db.state.inserts[0][4], 24);
  assert.equal(db.state.inserts[0][5], 98);
  assert.equal(db.state.inserts[0][8], 2);
  assert.equal(db.state.inserts[0][10], 'compile');
  assert.equal(JSON.stringify(db.state.inserts).includes('private raw prompt'), false);
});

test('telemetry POST rejects unknown fields and invalid metric values', async () => {
  const invalidPayloads = [
    { ...validPayload, rawPrompt: 'do not store this' },
    { ...validPayload, clarityBefore: -1 },
    { ...validPayload, clarityAfter: 101 },
    { ...validPayload, targetModel: 'unknown-model' },
    { ...validPayload, defectsDetected: [42] }
  ];

  for (const payload of invalidPayloads) {
    const db = createDb();
    const response = await onRequestPost({ request: createRequest(payload), env: { DB: db } });
    assert.equal(response.status, 400);
    assert.equal(db.state.inserts.length, 0);
  }
});

test('telemetry POST enforces content type and body size limits', async () => {
  const wrongTypeDb = createDb();
  const wrongType = await onRequestPost({
    request: createRequest(validPayload, { 'content-type': 'text/plain' }),
    env: { DB: wrongTypeDb }
  });
  assert.equal(wrongType.status, 415);
  assert.equal(wrongTypeDb.state.inserts.length, 0);

  const oversizedDb = createDb();
  const oversized = await onRequestPost({
    request: createRequest({ ...validPayload, targetFramework: 'x'.repeat(17 * 1024) }),
    env: { DB: oversizedDb }
  });
  assert.equal(oversized.status, 413);
  assert.equal(oversizedDb.state.inserts.length, 0);
});

test('telemetry POST returns 429 before writing when the minute quota is exceeded', async (t) => {
  t.mock.method(Date, 'now', () => Date.UTC(2026, 10, 28, 12, 0, 0));
  const db = createDb({ rateCount: 30 });
  const response = await onRequestPost({ request: createRequest(), env: { DB: db } });

  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '60');
  assert.equal(db.state.inserts.length, 0);
});

test('telemetry OPTIONS exposes only the public CORS contract', async () => {
  const response = await onRequestOptions({ request: new Request('https://example.com/api/telemetry'), env: {} });

  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(response.headers.get('access-control-allow-methods'), 'GET, POST, OPTIONS');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
});

test('telemetry GET returns aggregate and recent metrics', async () => {
  const db = createDb({
    recent: [{
      domain: 'security-privacy',
      target_model: 'claude',
      clarity_before: 24,
      clarity_after: 98,
      clarity_delta: 74,
      user_action: 'compile',
      created_at: '2026-11-28 00:00:00'
    }]
  });
  const response = await onRequestGet({
    request: new Request('https://example.com/api/telemetry'),
    env: { DB: db }
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.summary.total_prompts, 4);
  assert.equal(body.domains[0].domain, 'security-privacy');
  assert.equal(body.recent[0].clarity_delta, 74);
});
