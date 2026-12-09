const test = require('node:test');
const assert = require('node:assert/strict');
const { parseList, toConfig, allowRule } = require('../src/connectors');

test('lista do claude mcp vira cartões, só os do usuário são editáveis', () => {
  const out = [
    'Checking MCP server health...',
    '',
    'claude.ai Gmail: https://gmail.mcp.claude.com/mcp - ✓ Connected',
    'ai-memory: /Users/x/.local/bin/ai-memory mcp - ✓ Connected',
    'plugin:neon:neon: https://mcp.neon.tech/mcp (HTTP) - ! Needs authentication',
    'gh: https://x.dev/mcp (HTTP) - ✗ Failed to connect',
  ].join('\n');
  const mine = { 'ai-memory': { command: '/Users/x/.local/bin/ai-memory', args: ['mcp'] }, gh: { type: 'http', url: 'https://x.dev/mcp', headers: { Authorization: 'Bearer t' } } };
  const l = parseList(out, mine);
  assert.deepEqual(l.map((c) => [c.title, c.readOnly, c.status.key]),
    [['Gmail', true, 'ok'], ['ai-memory', false, 'ok'], ['neon', true, 'auth'], ['gh', false, 'fail']]);
  assert.equal(l[0].source, 'sua conta Claude');
  assert.equal(l[1].description, '/Users/x/.local/bin/ai-memory mcp');
  assert.equal(l[2].description, 'https://mcp.neon.tech/mcp');
  assert.equal(l[3].hasKey, true);
});

test('configuração: endereço, comando, edição que mantém a chave e validação', () => {
  assert.deepEqual(toConfig({ title: 'gh', description: 'https://x.dev/mcp', body: 'tok' }).config,
    { type: 'http', url: 'https://x.dev/mcp', headers: { Authorization: 'Bearer tok' } });
  assert.equal(toConfig({ title: 'old', description: 'https://x.dev/sse' }).config.type, 'sse');
  assert.deepEqual(toConfig({ title: 'fs', description: 'npx -y pacote' }).config, { type: 'stdio', command: 'npx', args: ['-y', 'pacote'] });
  // editar sem digitar a chave mantém a anterior; o comando mantém as variáveis
  const old = { type: 'http', url: 'https://x.dev/mcp', headers: { Authorization: 'Bearer velha' } };
  assert.equal(toConfig({ title: 'gh2', description: 'https://y.dev/mcp', body: '' }, old).config.headers.Authorization, 'Bearer velha');
  assert.deepEqual(toConfig({ title: 'fs', description: 'node s.js' }, { command: 'npx', env: { K: '1' } }).config.env, { K: '1' });
  assert.throws(() => toConfig({ title: 'com espaço', description: 'x' }), /nome/);
  assert.throws(() => toConfig({ title: 'ok', description: ' ' }), /endereço/);
  assert.equal(allowRule('claude.ai Gmail'), 'mcp__claude_ai_Gmail');
});
