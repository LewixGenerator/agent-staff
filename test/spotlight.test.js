const test = require('node:test');
const assert = require('node:assert/strict');
const { spotlight, planText } = require('../ui/todos-view');

test('planText guarda só o plano da resposta', () => {
  assert.equal(planText('Vou olhar o projeto.\n\n## Plano\n1. Fazer\n'), '1. Fazer');
  assert.equal(planText('  1. Sem marcador  '), '1. Sem marcador');
});

const mk = (id, due, status = 'todo') => ({ id, title: id, due, status });
const ids = (l) => l.map((x) => x.t.id);

test('destaque: urgentes primeiro; sem urgentes, em andamento → com data → backlog', () => {
  const calm = [mk('backlog', null), mk('data', '2026-11-28'), mk('andando', null, 'doing'), mk('feita', '2026-11-20', 'done')];
  const s = spotlight(calm, '2026-11-25');
  assert.deepEqual(ids(s), ['andando', 'data', 'backlog']);
  assert.match(s[1].lead, /3 dias de antecedência/);
  const u = spotlight([...calm, mk('hoje', '2026-11-25'), mk('atrasada', '2026-11-24')], '2026-11-25');
  assert.deepEqual(ids(u), ['atrasada', 'hoje']);
  assert.match(u[0].lead, /há 1 dia\./);
  assert.deepEqual(spotlight([], '2026-11-25'), []);
});
