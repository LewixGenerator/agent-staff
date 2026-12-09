const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize, group, mergeOrder, judge, power } = require('../src/omniroute');

const NOW = Date.parse('2026-11-25T19:00:00Z');
const FUTURE = '2026-12-02T17:00:00Z';

test('Antigravity: cota por modelo e por família; modelos de imagem e excluídos ficam de fora', () => {
  const conn = { provider: 'antigravity', testStatus: 'active', providerSpecificData: { excludedModels: ['gemini-4*'] } };
  const models = ['gemini-3-flash', 'claude-opus-4-6-thinking', 'claude-opus-5-5-high', 'qwen-x', 'gemini-3.1-flash-image', 'gemini-4-hydrogen']
    .map((id) => ({ id, name: id.toUpperCase() }));
  const cache = {
    plan: 'Starter',
    quotas: {
      'gemini-3-flash': { remainingPercentage: 96.4, resetAt: FUTURE },
      'claude-opus-4-6-thinking': { remainingPercentage: 0, resetAt: FUTURE },
      gemini_weekly: { quotaAggregate: true, remainingPercentage: 96.4, resetAt: FUTURE },
      claude_gpt_weekly: { quotaAggregate: true, remainingPercentage: 0, resetAt: FUTURE },
    },
  };
  const s = summarize(conn, models, cache, NOW);
  assert.equal(s.plan, 'Starter');
  assert.deepEqual(s.windows.map((w) => [w.label, w.left]), [['Gemini · semana', 96], ['Claude e GPT · semana', 0]]);
  const av = Object.fromEntries(s.models.map((m) => [m.id, m.available]));
  assert.deepEqual(av, {
    'antigravity/gemini-3-flash': true,
    'antigravity/claude-opus-4-6-thinking': false, // cota própria zerada
    'antigravity/claude-opus-5-5-high': false, // sem cota própria: segue claude_gpt_weekly
    'antigravity/qwen-x': true, // nenhuma família bate: não sabemos, deixa usar
  });
  assert.equal(s.models.find((m) => m.id === 'antigravity/claude-opus-5-5-high').left, 0);
});

test('Kiro e Claude: janelas da conta valem para todos os modelos; janela vencida recomeça cheia', () => {
  const kiro = summarize({ provider: 'kiro', testStatus: 'credits_exhausted' }, [{ id: 'claude-sonnet-4.5' }],
    { quotas: { credit: { used: 50, total: 50, resetAt: FUTURE } } }, NOW);
  assert.deepEqual(kiro.windows, [{ label: 'Créditos do mês', left: 0, resetsAt: FUTURE }]);
  assert.equal(kiro.models[0].available, false);
  // depois da renovação o crédito volta, mesmo com o status antigo de "esgotado"
  const renewed = summarize({ provider: 'kiro', testStatus: 'credits_exhausted' }, [{ id: 'x' }],
    { quotas: { credit: { used: 50, total: 50, resetAt: '2026-11-25T18:00:00Z' } } }, NOW);
  assert.equal(renewed.models[0].available, true);

  const claude = summarize({ provider: 'claude' }, [{ id: 'claude-haiku-4-5' }], {
    quotas: { 'session (5h)': { remainingPercentage: 0, resetAt: FUTURE }, 'weekly (7d)': { remainingPercentage: 35, resetAt: FUTURE } },
  }, NOW);
  assert.deepEqual(claude.windows.map((w) => w.label), ['Sessão (5h)', 'Semana']);
  assert.equal(claude.models[0].available, false); // sessão esgotada trava tudo
  assert.equal(claude.models[0].left, 0); // e é ela que o medidor mostra

  assert.equal(summarize({ provider: 'x', testStatus: 'expired' }, [{ id: 'm' }], {}, NOW).broken, true);
  assert.equal(summarize({ provider: 'x', testStatus: 'credits_exhausted' }, [{ id: 'm' }], {}, NOW).models[0].available, false);
});

test('DeepSeek mostra saldo em dinheiro; sem saldo fica indisponível; Gemini avisa que não há cota', () => {
  const ds = (quotas, plan = 'DeepSeek') => summarize({ provider: 'deepseek' }, [{ id: 'deepseek-chat' }], { plan, quotas }, NOW);
  const usd = (remaining) => ({ remaining, currency: 'USD', unlimited: true, remainingPercentage: 100 });
  const ok = ds({ credits_usd: usd('4.20'), credits_cny: { ...usd(0), currency: 'CNY' } });
  assert.equal(ok.windows.length, 1);
  assert.match(ok.windows[0].balance, /4,20/);
  assert.deepEqual([ok.models[0].available, ok.models[0].left], [true, null]);
  assert.equal(ds({ credits_usd: usd(0) }).models[0].available, false);
  assert.equal(ds({ credits_usd: usd(0.01) }, 'DeepSeek (Insufficient Balance)').models[0].available, false);
  const [g] = group([summarize({ provider: 'gemini' }, [{ id: 'gemini-3-flash' }], {}, NOW)]);
  assert.match(g.note, /Google não informa/);
  assert.equal(group([ok])[0].note, null);
});

test('group junta contas do mesmo provedor e põe os com cota primeiro', () => {
  const item = (provider, available, broken = false) => ({ provider, plan: null, broken, windows: [], models: [{ id: `${provider}/m`, name: 'm', available }] });
  const g = group([item('kiro', false), item('antigravity', false), item('antigravity', true)]);
  assert.deepEqual(g.map((p) => [p.id, p.available]), [['antigravity', true], ['kiro', false]]);
  assert.equal(g[0].models.length, 1);
  assert.equal(g[0].name, 'Antigravity (Google)');
});

test('modelos que não conversam (busca, transcrição) ficam fora da lista', () => {
  const ids = ['baai/bge-m3', 'nvidia/parakeet-tdt-0.6b-v3', 'qwen/qwen3-asr-flash-2026-02-10', 'deepgram/nova-3', 'google/chirp-3', 'amazon/nova-pro-v1', 'qwen/qwen3.6-27b'];
  assert.deepEqual(summarize({ provider: 'openrouter' }, ids.map((id) => ({ id })), {}, NOW).models.map((m) => m.id),
    ['openrouter/amazon/nova-pro-v1', 'openrouter/qwen/qwen3.6-27b']);
});

test('ordem: vale a do modelo; ids inventados saem; esquecidos entram pela estimativa do nome', () => {
  const ids = ['a/gemini-3-flash', 'a/gemini-3.1-flash-lite', 'a/claude-opus-4-6-thinking', 'a/claude-sonnet-4-6'];
  assert.deepEqual(mergeOrder(['a/gemini-3.1-flash-lite', 'a/inventado', 'a/claude-opus-4-6-thinking'], ids),
    ['a/gemini-3.1-flash-lite', 'a/gemini-3-flash', 'a/claude-sonnet-4-6', 'a/claude-opus-4-6-thinking']);
  assert.deepEqual(mergeOrder('lixo', ids), ['a/gemini-3.1-flash-lite', 'a/gemini-3-flash', 'a/claude-sonnet-4-6', 'a/claude-opus-4-6-thinking']);
  assert.ok(power('x/gemini-3.8-flash-high') > power('x/gemini-3.8-flash-low'));
  assert.ok(power('k/minimax-m2.5') > power('k/claude-haiku-4.5')); // "minimax" não é "mini"
});

test('judge escolhe um modelo com cota, leve, de preferência do mesmo provedor', () => {
  const ps = [
    { id: 'kiro', models: [{ id: 'kiro/claude-sonnet-4.5', available: false }] },
    { id: 'ag', models: ['ag/gemini-3.1-flash-lite', 'ag/gemini-3-flash', 'ag/gemini-3.8-flash-high', 'ag/claude-opus-4-6-thinking'].map((id, i) => ({ id, available: i < 3 })) },
  ];
  assert.equal(judge(ps, 'ag'), 'ag/gemini-3.1-flash-lite');
  assert.equal(judge(ps, 'kiro'), 'ag/gemini-3.1-flash-lite'); // Kiro sem cota: pede a outro provedor
  assert.equal(judge([{ id: 'x', models: [] }], 'x'), null);
});
