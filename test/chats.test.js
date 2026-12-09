const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const chats = require('../src/chats');
const runs = require('../src/runs');

test('chats: monta o turno igual à janela e ignora eventos depois do fim', () => {
  const c = chats.create('  Oi,\n tudo   bem? ', '/x');
  assert.equal(c.title, 'Oi, tudo bem?');
  c.turns.push({ q: 'Oi', a: '', sources: [], error: null, limit: null });
  chats.apply(c, { type: 'delta', text: 'Olhei.' });
  chats.apply(c, { type: 'tool', label: 'x', icon: 'github', source: 'GitHub' });
  chats.apply(c, { type: 'tool', label: 'x', icon: 'github', source: 'GitHub' });
  chats.apply(c, { type: 'delta', text: 'Pronto.' });
  chats.apply(c, { type: 'done', error: null });
  chats.apply(c, { type: 'exit', code: null, text: '' }); // processo morto depois: não é erro
  const [t] = c.turns;
  assert.equal(t.a, 'Olhei.\n\n\n\nPronto.');
  assert.deepEqual(t.sources, [['GitHub', 'github']]);
  // linha do tempo: texto, a ação repetida vira uma com contagem, texto
  assert.deepEqual(t.steps, [{ text: 'Olhei.' }, { tool: 'x', icon: 'github', n: 2 }, { text: 'Pronto.' }]);
  assert.equal(t.error, null);

  const d = chats.create('x', '/x');
  d.turns.push({ q: 'x', a: '', sources: [], error: null, limit: null });
  chats.apply(d, { type: 'done', error: 'limite', limit: { resets: '15h' } });
  assert.deepEqual([d.turns[0].error, d.turns[0].limit], ['limite', { resets: '15h' }]);
});

test('chats: salva, lista da mais recente para a mais antiga, recusa id estranho', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chats-'));
  const a = chats.create('primeira', '/x');
  const b = { ...chats.create('segunda', '/y'), updated: '2999-01-01T00:00:00.000Z' };
  chats.save(dir, a);
  chats.save(dir, b);
  fs.writeFileSync(path.join(dir, 'lixo.json'), '{');
  assert.deepEqual(chats.list(dir).map((c) => c.title), ['segunda', 'primeira']);
  assert.equal(chats.load(dir, a.id).title, 'primeira');
  assert.throws(() => chats.load(dir, '../config'), /inválida/);
  chats.remove(dir, a.id);
  assert.deepEqual(chats.list(dir).map((c) => c.title), ['segunda']);
});

test('runs: agenda (um por tarefa), cancela, acha os vencidos', () => {
  const future = new Date(Date.now() + 3600e3).toISOString();
  let l = runs.schedule([], { todo: 'a', at: future, dir: '/p' });
  l = runs.schedule(l, { todo: 'a', at: future, dir: '/q' }); // reagendar substitui
  assert.equal(l.length, 1);
  assert.equal(l[0].dir, '/q');
  assert.throws(() => runs.schedule(l, { todo: 'b', at: 'amanhã' }), /dia e hora/);
  assert.throws(() => runs.schedule(l, { todo: 'b', at: '2020-01-01T10:00' }), /já passou/);
  assert.deepEqual(runs.due(l), []);
  assert.deepEqual(runs.due(l, Date.now() + 7200e3).map((r) => r.todo), ['a']);
  assert.deepEqual(runs.cancel(l, 'a'), []);
  assert.equal(runs.cancel([{ ...l[0], status: 'running' }], 'a').length, 1); // em execução não some

  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'runs-')), 's.json');
  assert.deepEqual(runs.load(f), []);
  runs.save(f, l);
  assert.equal(runs.load(f)[0].todo, 'a');
  fs.writeFileSync(f, '{');
  assert.throws(() => runs.load(f)); // estragado: quem chama não sobrescreve
});

test('retomada: só oferece continuar o que ficou pela metade', () => {
  const c = chats.create('x', '/x');
  c.turns.push({ q: 'x', a: '', sources: [], error: null, limit: null });
  assert.equal(chats.resumable(c), 'interrupted');
  chats.apply(c, { type: 'done', error: null });
  assert.equal(chats.resumable(c), null);
  const as = (t) => chats.resumable({ turns: [t] });
  assert.equal(as({ end: true, error: 'x', limit: { resets: null } }), 'limit');
  assert.equal(as({ end: true, error: 'x', limit: { tooBig: true } }), null);
  assert.equal(as({ end: true, error: 'x' }), 'error');
  assert.equal(as({ end: true, stopped: true }), null);
  assert.equal(as({ dismissed: true }), null);
});

test('runs: sequência espera a anterior; limite tenta no máximo 2 vezes', () => {
  const l = runs.schedule([], { todo: 'b', after: 'a', dir: '/p' });
  const later = Date.now() + 1000;
  assert.deepEqual(runs.due(l, later, [{ id: 'a', status: 'todo' }]), []);
  assert.equal(runs.due(l, later, [{ id: 'a', status: 'done' }]).length, 1);
  assert.equal(runs.due([...l, { todo: 'a', pr: true, status: 'done' }], later, [{ id: 'a', status: 'doing' }]).length, 1);
  assert.equal(runs.orphans(l, []).length, 1);
  assert.throws(() => runs.schedule(l, { todo: 'a', after: 'b' }), /ela mesma/);
  const now = 1_000_000;
  assert.equal(Date.parse(runs.retry({}, { session: { pct: 100, resetsAt: 5000 } }, now).at), 5_060_000);
  assert.equal(Date.parse(runs.retry({ tries: 1 }, null, now).at), now + 3600_000);
  assert.equal(runs.retry({ tries: 2 }, null, now), null);
});

test('chats: avisa antes de reler uma conversa grande sem desconto (parada ou outro modelo)', () => {
  const now = Date.parse('2026-12-03T20:02:00Z');
  const c = { ctx: 257000, model: 'sonnet', updated: '2026-12-03T18:59:00Z', turns: [{ q: 'oi', at: '2026-12-03T18:59:00Z' }] };
  assert.deepEqual(chats.costlyResume(c, { model: 'sonnet', now }), { why: 'cold', minutes: 63 });
  assert.equal(chats.costlyResume({ ...c, turns: [{ at: '2026-12-03T19:30:00Z' }] }, { model: 'sonnet', now }), null);
  assert.deepEqual(chats.costlyResume({ ...c, turns: [{ at: '2026-12-03T20:01:00Z' }] }, { model: 'haiku', now }), { why: 'model' });
  // conversa curta, "sem limite", OmniRoute (sem desconto nenhum) ou conversa antiga sem medida: não pergunta
  assert.equal(chats.costlyResume({ ...c, ctx: 40000 }, { model: 'sonnet', now }), null);
  assert.equal(chats.costlyResume(c, { model: 'sonnet', size: 'off', now }), null);
  assert.equal(chats.costlyResume(c, { model: 'sonnet', omni: true, now }), null);
  assert.equal(chats.costlyResume({ ...c, ctx: undefined }, { model: 'sonnet', now }), null);
  // sem modelo gravado (conversa de antes), só a hora conta
  assert.deepEqual(chats.costlyResume({ ...c, model: undefined }, { model: 'opus', now }), { why: 'cold', minutes: 63 });
});

test('chats: resumo para continuar num chat novo leva os pedidos e o fim da última resposta', () => {
  const c = { title: 'Tarefas', turns: [{ q: 'organiza  as\ntarefas', a: 'Feito.' }, { q: 'e os prazos?', a: `${'x'.repeat(3000)}FIM` }, { q: 'parei', a: '' }] };
  const r = chats.recap(c);
  assert.match(r, /"Tarefas"/);
  assert.match(r, /- organiza as tarefas\n- e os prazos\?\n- parei/);
  assert.match(r, /…x+FIM/);
  assert.ok(r.length < 3200);
});
