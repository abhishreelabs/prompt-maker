import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));
const cliBinary = join(__dirname, '../bin/prompt-maker.js');

// Create hermetic mock brain directory for tests
const testBrainDir = fs.mkdtempSync(join(os.tmpdir(), 'pm-brain-test-'));
const mockSessionDir = join(testBrainDir, 'test-session-1234', '.system_generated', 'logs');
fs.mkdirSync(mockSessionDir, { recursive: true });
fs.writeFileSync(
  join(mockSessionDir, 'transcript.jsonl'),
  JSON.stringify({
    type: 'USER_INPUT',
    content: 'test login form with email & password and check accessibility'
  }) + '\n' +
  JSON.stringify({
    type: 'USER_INPUT',
    content: 'optimize postgres query with indexes for slow customer lookups'
  }) + '\n'
);

const hermeticEnv = {
  ...process.env,
  PROMPT_MAKER_BRAIN_DIR: testBrainDir,
  PROMPT_MAKER_TELEMETRY_DISABLED: '1'
};

test.after(() => {
  try {
    fs.rmSync(testBrainDir, { recursive: true, force: true });
  } catch {}
});

test('CLI --version prints prompt-maker version', async () => {
  const { stdout } = await execFileAsync('node', [cliBinary, '--version'], { env: hermeticEnv });
  assert.match(stdout, /prompt-maker v\d+\.\d+\.\d+/);
});

test('CLI enhances prompt with --json output', async () => {
  const { stdout } = await execFileAsync('node', [
    cliBinary,
    'test login form with email & password',
    '--use-case',
    'ui-testing',
    '--json'
  ], { env: hermeticEnv });

  const parsed = JSON.parse(stdout);
  assert.equal(parsed.useCase, 'ui-testing');
  assert.equal(parsed.clarityScoreAfter, 98);
  assert.ok(parsed.enhancedPrompt.includes('<system>'));
  assert.ok(parsed.enhancedPrompt.includes('getByRole'));
  assert.ok(parsed.enhancedPrompt.includes('ZERO-STUB DIRECTIVE'));
  assert.doesNotMatch(parsed.enhancedPrompt, /crypto\.timingSafeEqual|429 lockout/);
});

test('CLI analyze detects defects in brief prompt with --json output', async () => {
  const { stdout } = await execFileAsync('node', [
    cliBinary,
    'analyze',
    'my sql query is slow',
    '--use-case',
    'db-optimization',
    '--json'
  ], { env: hermeticEnv });

  const parsed = JSON.parse(stdout);
  assert.ok(parsed.clarityScore < 50);
  assert.ok(parsed.missingElements.length >= 2);
});

test('CLI learned filters workflows by project with --json output', async () => {
  const { stdout } = await execFileAsync('node', [
    cliBinary,
    'learned',
    '--project',
    'Ephemeral',
    '--json'
  ], { env: hermeticEnv });

  const list = JSON.parse(stdout);
  assert.ok(Array.isArray(list));
  assert.ok(list.length > 0);
  assert.ok(list.every(item => item.project.toLowerCase().includes('ephemeral')));
});

test('CLI mine extracts real developer prompts from local sessions with --json output', async () => {
  const { stdout } = await execFileAsync('node', [cliBinary, 'mine', '--json'], { env: hermeticEnv });
  const parsed = JSON.parse(stdout);
  assert.ok(parsed.total_prompts > 0, 'Should find local prompts in brain sessions');
  assert.ok(parsed.categories, 'Should have categorized breakdown');
  assert.ok(Array.isArray(parsed.sample_prompts), 'Should return sample prompts array');
});

test('CLI mine formats safe shell execution commands with single-quote escaping', async () => {
  const { stdout } = await execFileAsync('node', [cliBinary, 'mine'], { env: hermeticEnv });
  assert.ok(stdout.includes("prompt-maker '"));
  // Ensure no unescaped dangerous interpolation characters in execution commands
  assert.ok(!stdout.includes('prompt-maker "$(rm'));
});

test('CLI auto-detects new engineering domains (webrtc, patent, iot)', async () => {
  const { stdout: webrtcOut } = await execFileAsync('node', [
    cliBinary,
    'fix video freezing in webrtc peer connection',
    '--json'
  ], { env: hermeticEnv });
  assert.equal(JSON.parse(webrtcOut).useCase, 'webrtc-video');

  const { stdout: patentOut } = await execFileAsync('node', [
    cliBinary,
    'check patent claims and gpl copyleft licenses',
    '--json'
  ], { env: hermeticEnv });
  assert.equal(JSON.parse(patentOut).useCase, 'patent-compliance');

  const { stdout: iotOut } = await execFileAsync('node', [
    cliBinary,
    'smart irrigation rule for soil moisture on terrace farming',
    '--json'
  ], { env: hermeticEnv });
  assert.equal(JSON.parse(iotOut).useCase, 'iot-terrace-farming');
});

test('CLI stats returns improvement metrics and trajectory with --json output', async () => {
  const { stdout } = await execFileAsync('node', [cliBinary, 'stats', '--json'], { env: hermeticEnv });
  const parsed = JSON.parse(stdout);
  assert.equal(parsed.success, true);
  assert.ok(parsed.summary.total_prompts_tracked > 0);
  assert.ok(typeof parsed.summary.avg_clarity_gain === 'number');
  assert.ok(parsed.local_sessions);
  assert.ok(parsed.local_sessions.domain_breakdown);
  // Ensure no personal home directory paths are in stats output
  assert.ok(!JSON.stringify(parsed).includes('/Users/abhisheksahu/repos'));
});

test('CLI rejects unknown options with helpful exit code and message', async () => {
  await assert.rejects(
    async () => {
      await execFileAsync('node', [cliBinary, 'some prompt', '--unknown-flag'], { env: hermeticEnv });
    },
    (err) => {
      assert.ok(err.stderr.includes('Unknown option "--unknown-flag"'));
      return true;
    }
  );
});

test('CLI rejects missing option values', async () => {
  await assert.rejects(
    async () => {
      await execFileAsync('node', [cliBinary, 'some prompt', '--use-case'], { env: hermeticEnv });
    },
    (err) => {
      assert.ok(err.stderr.includes('Option --use-case requires a value'));
      return true;
    }
  );
});

test('CLI rejects invalid enum values for model and tone', async () => {
  await assert.rejects(
    async () => {
      await execFileAsync('node', [cliBinary, 'some prompt', '--model', 'invalid-model'], { env: hermeticEnv });
    },
    (err) => {
      assert.ok(err.stderr.includes('Invalid model "invalid-model"'));
      return true;
    }
  );

  await assert.rejects(
    async () => {
      await execFileAsync('node', [cliBinary, 'some prompt', '--tone', 'invalid-tone'], { env: hermeticEnv });
    },
    (err) => {
      assert.ok(err.stderr.includes('Invalid tone "invalid-tone"'));
      return true;
    }
  );
});
