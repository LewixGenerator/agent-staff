const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ndjson, toUi, sessionExists } = require('../src/claude');

test('ndjson junta linhas partidas entre pedaços e ignora lixo', () => {
  const got = [];
  const feed = ndjson((o) => got.push(o));
  feed('{"a":1}\n{"b"');
  feed(':2}\naviso qualquer\n\n{"c":3}');
  assert.deepEqual(got, [{ a: 1 }, { b: 2 }]); // {"c":3} ainda sem \n: fica no buffer
  feed('\n');
  assert.deepEqual(got.at(-1), { c: 3 });
});

test('toUi traduz texto, ferramenta, fim e ignora subagentes', () => {
  const delta = { type: 'stream_event', parent_tool_use_id: null, event: { delta: { type: 'text_delta', text: 'oi' } } };
  assert.deepEqual(toUi(delta), { type: 'delta', text: 'oi' });
  assert.equal(toUi({ ...delta, parent_tool_use_id: 'x' }), null);

  const tool = (name, input) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });
  assert.deepEqual(toUi(tool('mcp__claude_ai_Gmail__search_threads')), { type: 'tool', label: 'Olhando seus e-mails', icon: 'mail', source: 'E-mails' });
  assert.equal(toUi(tool('Bash', { command: 'gh issue list -R x' })).label, 'Consultando o GitHub');
  assert.equal(toUi(tool('Bash', { command: 'git status' })).label, 'Olhando seus projetos');
  assert.equal(toUi(tool('Read', { file_path: '/x' })).label, 'Lendo seus arquivos');
  assert.equal(toUi(tool('AlgoNovo')).label, 'Trabalhando nisso');

  assert.deepEqual(toUi({ type: 'result', is_error: false }), { type: 'done', error: null });
  // falha antes do modelo (CLI 2.1): sem result, o motivo vem em errors[]
  const bad = toUi({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['Error: --resume requires a valid session ID'] });
  assert.equal(bad.error, 'Error: --resume requires a valid session ID');
  assert.deepEqual(toUi({ type: 'result', is_error: true, result: 'falhou' }), { type: 'done', error: 'falhou' });
  assert.equal(toUi({ type: 'system', subtype: 'init' }), null);
});

test('toUi traduz o consumo do plano (sessão de 5h e semana)', () => {
  const ev = (info) => toUi({ type: 'rate_limit_event', rate_limit_info: info });
  assert.deepEqual(ev({ status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.423, resetsAt: 1764000000 }, seven_day: { utilization: 0.1, resetsAt: 1764500000 } } }),
    { type: 'usage', session: { pct: 42, resetsAt: 1764000000 }, week: { pct: 10, resetsAt: 1764500000 } });
  assert.deepEqual(ev({ rateLimitType: 'five_hour', utilization: 0.8, resetsAt: 1 }), { type: 'usage', session: { pct: 80, resetsAt: 1 }, week: null });
  assert.equal(ev({ status: 'allowed' }), null); // sem números: nada para mostrar
  assert.equal(toUi({ type: 'rate_limit_event' }), null);
});

test('sessionExists só aceita sessões que o Claude gravou em projects/<pasta>/<id>.jsonl', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-'));
  fs.mkdirSync(path.join(dir, 'projects', '-Users-x-Agent-Staff'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'projects', '-Users-x-Agent-Staff', 'abc.jsonl'), '{}\n');
  const before = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = dir;
  try {
    assert.equal(sessionExists('abc'), true);
    assert.equal(sessionExists('nao-existe'), false);
    process.env.CLAUDE_CONFIG_DIR = path.join(dir, 'vazio'); // sem pasta projects: começa do zero
    assert.equal(sessionExists('abc'), false);
  } finally {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('contextSize mede o que o modelo releu e o tamanho depois do resumo automático', () => {
  const { contextSize } = require('../src/claude');
  const msg = (usage, extra = {}) => ({ type: 'assistant', message: { usage }, ...extra });
  assert.deepEqual(contextSize(msg({ input_tokens: 2, cache_creation_input_tokens: 1000, cache_read_input_tokens: 262000 })), { type: 'ctx', tokens: 263002 });
  assert.equal(contextSize(msg({ input_tokens: 0 })), null); // mensagem sintética (erro, limite)
  assert.equal(contextSize(msg({ input_tokens: 5 }, { parent_tool_use_id: 't1' })), null); // ajudante tem conversa própria
  assert.deepEqual(contextSize({ type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger: 'auto', pre_tokens: 190000, post_tokens: 21000 } }),
    { type: 'ctx', compacted: true, tokens: 21000 });
  assert.equal(contextSize({ type: 'result' }), null);
});

test('askText: pedido de permissão diz o quê, com o arquivo, o comando ou a página', () => {
  const { askText } = require('../src/claude');
  assert.equal(askText('Write', { file_path: '/x/a.md' }).detail, '/x/a.md');
  assert.match(askText('Write', { file_path: '/x/a.md' }).label, /arquivo/);
  assert.equal(askText('Bash', { command: 'npm run dev', description: 'inicia' }).detail, 'npm run dev');
  assert.equal(askText('WebFetch', { url: 'https://a.b' }).detail, 'https://a.b');
  assert.ok(askText('mcp__x__y', {}).label);
});
