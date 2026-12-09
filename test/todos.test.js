const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const t = require('../src/todos');

test('upsert valida, cria e edita sem perder dados', () => {
  const d = { sprints: [], todos: [] };
  assert.throws(() => t.upsertTodo(d, { title: '  ' }), /título/);
  t.upsertTodo(d, { title: 'Entregar PDF', due: '2026-11-28', status: 'xyz', sprint: 'nao-existe' });
  const [a] = d.todos;
  assert.equal(a.status, 'todo');
  assert.equal(a.sprint, null);
  assert.equal(a.due, '2026-11-28');
  assert.equal(a.type, '');
  t.upsertTodo(d, { ...a, type: 'bug' });
  assert.equal(d.todos[0].type, 'bug');
  t.upsertTodo(d, { ...a, type: 'qualquer' });
  assert.equal(d.todos[0].type, '');
  t.upsertTodo(d, { ...a, status: 'done', due: 'amanhã' });
  assert.equal(d.todos.length, 1);
  assert.equal(d.todos[0].created, a.created);
  assert.equal(d.todos[0].due, null);
  assert.ok(d.todos[0].doneAt);
});

test('plano sobrevive a edições que não o mencionam', () => {
  const d = { sprints: [], todos: [] };
  t.upsertTodo(d, { title: 'x', plan: '1. passo' });
  t.upsertTodo(d, { id: d.todos[0].id, title: 'y' });
  assert.equal(d.todos[0].plan, '1. passo');
  t.upsertTodo(d, { ...d.todos[0], plan: '' });
  assert.equal(d.todos[0].plan, '');
});

test('remover sprint devolve itens ao backlog', () => {
  const d = { sprints: [], todos: [] };
  t.upsertSprint(d, { name: 'Sprint 1' });
  const sid = d.sprints[0].id;
  t.upsertTodo(d, { title: 'x', sprint: sid });
  assert.equal(d.todos[0].sprint, sid);
  t.removeSprint(d, sid);
  assert.equal(d.todos[0].sprint, null);
  assert.equal(d.sprints.length, 0);
});

test('summary separa atrasados, hoje e próximos 7 dias', () => {
  const mk = (title, due, status = 'todo') => ({ id: title, title, due, status });
  const s = t.summary([mk('a', '2026-11-20'), mk('b', '2026-11-25'), mk('c', '2026-11-30'), mk('d', '2026-12-20'), mk('e', '2026-11-20', 'done'), mk('f', null)], '2026-11-25');
  assert.deepEqual([s.overdue, s.today, s.soon].map((l) => l.map((x) => x.id)), [['a'], ['b'], ['c']]);
  assert.equal(s.open, 5);
  assert.equal(t.addDays('2026-11-30', 1), '2026-12-01');
});

test('load: arquivo inexistente é vazio; corrompido lança erro (para nunca sobrescrever)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'todos-'));
  const f = path.join(dir, 'todos.json');
  assert.deepEqual(t.load(f), { sprints: [], todos: [] });
  fs.writeFileSync(f, '{ quebrado');
  assert.throws(() => t.load(f));
  t.save(f, t.fromChecklist([{ text: 'migrado', done: true }]));
  assert.equal(t.load(f).todos[0].status, 'done');
});

test('concluídas antigas vão para outro arquivo, sem sumir nem duplicar', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'todos-')), 'todos.json');
  const raw = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).todos;
  const mk = (i, status = 'done') => ({ id: `t${i}`, title: `T${i}`, status, created: `c${i}`, doneAt: new Date(2026, 0, i + 1).toISOString(), issue: { number: i } });
  const all = [...Array.from({ length: t.KEEP_DONE + 2 }, (_, i) => mk(i)), mk(99, 'todo')];
  fs.writeFileSync(f, JSON.stringify({ sprints: [], todos: all }));
  t.tidy(f);
  assert.deepEqual(raw(t.archiveFile(f)).map((x) => x.id), ['t0', 't1']);
  assert.equal(raw(f).length, t.KEEP_DONE + 1);
  const d = t.load(f);
  assert.equal(d.todos.length, all.length);
  assert.deepEqual(d.todos[0].issue, { number: 0 });

  // reabrir volta para o arquivo principal; apagar some dos dois
  d.todos.find((x) => x.id === 't0').status = 'todo';
  t.save(f, t.removeTodo(d, 't1'));
  assert.deepEqual(raw(t.archiveFile(f)), []);
  assert.ok(raw(f).some((x) => x.id === 't0'));
  assert.ok(!t.load(f).todos.some((x) => x.id === 't1'));

  // cópia que sobrou não duplica; id repetido em outra tarefa não apaga nenhuma
  fs.writeFileSync(t.archiveFile(f), JSON.stringify({ todos: [mk(99), { ...mk(3), title: 'outra', created: 'x' }] }));
  const ids = t.load(f).todos.map((x) => x.id);
  assert.equal(ids.filter((i) => i === 't99').length, 1);
  assert.ok(ids.includes('t3') && ids.includes('t3-antiga'));
});

test('arquivo de concluídas estragado nunca é sobrescrito', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'todos-')), 'todos.json');
  for (const bad of ['{ quebrado', '[]']) {
    fs.writeFileSync(t.archiveFile(f), bad);
    assert.throws(() => t.load(f));
    assert.throws(() => t.save(f, { sprints: [], todos: [] }));
    assert.equal(fs.readFileSync(t.archiveFile(f), 'utf8'), bad);
  }
});
