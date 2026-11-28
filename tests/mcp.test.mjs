import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

process.env.PROMPT_MAKER_TELEMETRY_DISABLED = '1';

const __dirname = dirname(fileURLToPath(import.meta.url));
const mcpBinary = join(__dirname, '../bin/prompt-maker-mcp.js');

test('MCP Server responds to initialize and tools/list', async () => {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [mcpBinary],
    env: process.env
  });
  const client = new Client({ name: 'prompt-maker-test', version: '1.0.0' });

  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    const names = tools.map(tool => tool.name);

    assert.ok(names.includes('enhance_developer_prompt'));
    assert.ok(names.includes('analyze_developer_prompt'));
    assert.ok(names.includes('get_learned_workflows'));
    assert.ok(names.includes('get_improvement_metrics'));
    assert.ok(names.includes('list_supported_use_cases'));
  } finally {
    await client.close();
  }
});

test('MCP Server rejects empty raw_prompt via Zod schema validation', async () => {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [mcpBinary],
    env: process.env
  });
  const client = new Client({ name: 'prompt-maker-test', version: '1.0.0' });

  try {
    await client.connect(transport);
    const res = await client.callTool({
      name: 'enhance_developer_prompt',
      arguments: {
        raw_prompt: ''
      }
    });
    assert.strictEqual(res.isError, true);
    assert.ok(res.content[0].text.includes('Prompt cannot be empty'));
  } finally {
    await client.close();
  }
});

test('MCP Server executes enhance_developer_prompt and returns valid JSON result', async () => {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [mcpBinary],
    env: process.env
  });
  const client = new Client({ name: 'prompt-maker-test', version: '1.0.0' });

  try {
    await client.connect(transport);
    const response = await client.callTool({
      name: 'enhance_developer_prompt',
      arguments: {
        raw_prompt: 'test login form with email & password',
        use_case: 'ui-testing'
      }
    });

    assert.ok(Array.isArray(response.content));
    assert.equal(response.content[0].type, 'text');
    const parsed = JSON.parse(response.content[0].text);
    assert.equal(parsed.use_case, 'ui-testing');
    assert.ok(parsed.enhanced_prompt.includes('getByRole'));
  } finally {
    await client.close();
  }
});
