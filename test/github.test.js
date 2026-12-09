const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const todos = require('../src/todos');
const { makeGithub, parseRemote, fromLabels, ghError } = require('../src/github');

test('erro do gh', () => {
  assert.match(ghError("GraphQL: Could not resolve to a Repository with the name 'o/r'. (repository)"), /Nenhuma conta .* tem acesso a o\/r\./);
  assert.match(ghError(' timeout '), /não respondeu: timeout$/);
});

test('endereço do repositório e etiquetas', () => {
  assert.equal(parseRemote('git@github.com:Lewix-Generator/app.git\n'), 'Lewix-Generator/app');
  assert.equal(parseRemote('https://github.com/LewixGenerator/a.b'), 'LewixGenerator/a.b');
  assert.equal(parseRemote('git@github-Lewix:LewixGenerator/b.git'), 'LewixGenerator/b');
  assert.equal(parseRemote('https://github-x.com/x/y'), null);
  assert.equal(parseRemote('https://gitlab.com/x/y.git'), null);
  assert.equal(parseRemote('https://evil.com/github.com/x/y'), null);
  assert.deepEqual(fromLabels([{ name: 'Bug' }, { name: 'Prazo: 2026-12-01' }]), { type: 'bug', due: '2026-12-01' });
  assert.deepEqual(fromLabels([{ name: 'urgente' }]), { type: '', due: null });
});

test('criar, espelhar, puxar e importar', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gh-')), 'todos.json');
  const data = { sprints: [], todos: [] };
  todos.upsertTodo(data, { title: '-x', notes: 'n' });
  todos.save(file, data);
  const { id } = data.todos[0];
  const calls = [];
  let answer = false;
  let remote = 'OPEN';
  const g = makeGithub({
    file,
    git: async () => 'https://github.com/o/r.git',
    confirm: async () => answer,
    gh: async (a) => {
      calls.push(a);
      if (a[1] === 'create') return 'https://github.com/o/r/issues/7\n';
      if (a[1] === 'view') return JSON.stringify({ state: remote });
      if (a[1] === 'list') return JSON.stringify([{ number: 7, title: 'repetida' }, { number: 8, title: 'nova', url: 'u', labels: [{ name: 'bug' }] }]);
      return '';
    },
  });
  const task = () => todos.load(file).todos[0];
  const setStatus = (status) => { const d = todos.load(file); todos.upsertTodo(d, { ...d.todos[0], status }); todos.save(file, d); };

  assert.equal(await g.create(id, '/p'), false);
  assert.equal(calls.length, 0, 'sem confirmação nada é publicado');
  answer = true;
  await g.create(id, '/p');
  assert.equal(task().issue.number, 7);
  await assert.rejects(g.create(id, '/p'), /já tem/);

  setStatus('done');
  assert.equal(task().issue.number, 7, 'editar a tarefa mantém a ligação');
  answer = false;
  await g.mirror(id);
  assert.ok(!calls.some((a) => a[1] === 'close'));
  await g.pull();
  assert.equal(task().status, 'done', 'issue sem mudança não desfaz a tarefa');
  answer = true;
  await g.mirror(id);
  assert.equal(task().issue.state, 'closed');

  remote = 'OPEN';
  await g.pull();
  assert.equal(task().status, 'todo');
  remote = 'CLOSED';
  await g.pull();
  assert.equal(task().status, 'done');
  assert.ok(task().doneAt);

  const projects = [{ key: 'r', path: '/p' }];
  assert.deepEqual(await g.importOpen(projects), { added: 1, failed: 0, repos: 1 });
  assert.equal((await g.importOpen(projects)).added, 0);
  assert.equal(todos.load(file).todos[1].type, 'bug');
});
