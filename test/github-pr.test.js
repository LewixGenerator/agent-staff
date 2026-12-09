const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const todos = require('../src/todos');
const { makePulls, prState, checksOf, SECRET, branchFor, nextVersion, releaseNotes } = require('../src/github-pr');

test('jeito de trabalhar, número da versão e notas', () => {
  assert.deepEqual(branchFor('simple', { id: 'a1', type: 'feature' }, 'main'), { branch: 'tarefa/a1', base: 'main' });
  assert.deepEqual(branchFor('gitflow', { id: 'a1', type: 'bug' }, 'main'), { branch: 'bugfix/a1', base: 'develop' });
  assert.deepEqual(branchFor('gitflow', { id: 'a1', type: '' }, 'main'), { branch: 'tarefa/a1', base: 'develop' });
  assert.equal(nextVersion(null, []), 'v1.0.0');
  assert.equal(nextVersion('v1.2.3', ['bug', '']), 'v1.2.4');
  assert.equal(nextVersion('1.2.3', ['feature']), '1.3.0');
  const notes = releaseNotes([{ number: 1, title: 'Tela nova' }, { number: 2, title: 'fix: erro' }, { number: 3, title: 'Limpeza' }], new Map([[1, 'feature']]));
  assert.equal(notes, '## Novidades\n- Tela nova (#1)\n\n## Correções\n- fix: erro (#2)\n\n## Outras mudanças\n- Limpeza (#3)');
});

test('situação do pull request e arquivos com cara de senha', () => {
  assert.equal(prState({ state: 'OPEN', reviewDecision: 'APPROVED' }), 'approved');
  assert.equal(prState({ state: 'MERGED' }), 'merged');
  assert.equal(checksOf([]), null);
  assert.equal(checksOf([{ name: 'a', conclusion: 'SUCCESS', status: 'COMPLETED' }]), 'ok');
  assert.equal(checksOf([{ name: 'a', status: 'IN_PROGRESS' }, { context: 'b', state: 'SUCCESS' }]), 'running');
  assert.equal(checksOf([{ name: 'a', status: 'IN_PROGRESS' }, { name: 'b', conclusion: 'FAILURE' }]), 'fail');
  assert.ok(['.env', 'a/.env.local', 'x/server.pem'].every((f) => SECRET.test(f)));
  assert.ok(!['.env.example', 'src/env.js', 'keys.md'].some((f) => SECRET.test(f)));
});

// git de verdade (repositório local no lugar do GitHub); só o gh é de mentira.
test('cópia separada, envio com confirmação, incorporação e avisos', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-'));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const sh = (...a) => execFileSync('git', a, { env, encoding: 'utf8', stdio: 'pipe' });
  const origin = path.join(root, 'origin.git');
  const project = path.join(root, 'projeto');
  sh('init', '--bare', '-b', 'main', '--template=', origin);
  sh('init', '-b', 'main', '--template=', project);
  sh('-C', project, 'commit', '--allow-empty', '-m', 'inicio');
  sh('-C', project, 'remote', 'add', 'origin', origin);
  sh('-C', project, 'push', 'origin', 'main');
  sh('-C', project, 'commit', '--allow-empty', '-m', 'por enviar');
  const local = await makePulls({ git: async (a) => sh(...a) }).pending(project);
  assert.deepEqual([local.ahead, local.commits], [1, ['por enviar']]);
  sh('-C', project, 'reset', '--hard', 'HEAD~1');

  const file = path.join(root, 'todos.json');
  const data = { sprints: [], todos: [] };
  todos.upsertTodo(data, { title: 'Nova tela' });
  data.todos[0].issue = { repo: 'o/r', number: 3, url: 'u', state: 'open' };
  todos.save(file, data);
  const { id } = data.todos[0];

  const calls = [];
  let answer = false;
  let reviews = [];
  const p = makePulls({
    file,
    copies: path.join(root, 'copias'),
    works: path.join(root, 'works.json'),
    seen: path.join(root, 'seen.json'),
    flows: path.join(root, 'flows.json'),
    git: async (a) => (a.includes('get-url') ? 'https://github.com/o/r.git' : sh(...a)),
    confirm: async () => answer,
    ai: async () => 'ok',
    gh: async (a) => {
      calls.push(a);
      if (a[0] === 'repo') return '{"defaultBranchRef":{"name":"main"}}';
      if (a[1] === 'create') return 'https://github.com/o/r/pull/9\n';
      if (a[1] === 'view') return JSON.stringify(a.at(-1).includes('latestReviews') ? { author: { login: 'eu' }, latestReviews: reviews } : { state: 'MERGED' });
      if (a[0] === 'search') return JSON.stringify([{ number: 9, title: 't', url: 'u', repository: { nameWithOwner: 'o/r' } }]);
      return '[]';
    },
  });

  const w = await p.start(id, project);
  await assert.rejects(p.deliver(id), /mudanças novas/);
  fs.writeFileSync(path.join(w.dir, 'tela.txt'), 'oi');
  assert.equal(await p.deliver(id), false);
  assert.equal(sh('-C', origin, 'branch', '--list', 'tarefa/*'), '', 'sem confirmação nada é enviado');
  assert.ok(!fs.existsSync(path.join(project, 'tela.txt')), 'o projeto não é tocado');
  answer = true;
  assert.equal(await p.deliver(id), true);
  assert.match(sh('-C', origin, 'branch', '--list', 'tarefa/*'), /tarefa\//);
  assert.ok(calls.find((a) => a[1] === 'create').includes('--body=Closes #3'));
  assert.equal(todos.load(file).todos[0].pr.number, 9);
  await assert.rejects(p.deliver(id), /mudanças novas/);

  await assert.rejects(p.merge('o/r#1'), /Atualize a lista/);

  await p.pull();
  assert.equal(todos.load(file).todos[0].status, 'done');
  assert.ok(!fs.existsSync(w.dir));
  assert.deepEqual(p.works(), []);

  assert.deepEqual(await p.notices([]), []);
  reviews = [{ author: { login: 'ana' }, state: 'APPROVED', submittedAt: 'x' }];
  assert.equal((await p.notices([])).length, 1);
  assert.equal((await p.notices([])).length, 0);

  // Jeito Organizado: cria o develop no GitHub só com confirmação, e a tarefa sai dele.
  answer = false;
  assert.equal(await p.setFlow(project, 'gitflow'), false);
  assert.equal((await p.project(project)).flow, 'simple');
  answer = true;
  assert.equal(await p.setFlow(project, 'gitflow'), true);
  assert.match(sh('-C', origin, 'branch', '--list', 'develop'), /develop/);
  const g = await p.project(project);
  assert.equal(g.flow, 'gitflow');
  assert.equal(g.timeline[0].title, 'inicio');
  todos.upsertTodo(data, { title: 'Corrigir erro', type: 'bug' });
  todos.save(file, { ...todos.load(file), todos: [...todos.load(file).todos, data.todos.at(-1)] });
  const w2 = await p.start(data.todos.at(-1).id, project);
  assert.equal(w2.branch, `bugfix/${data.todos.at(-1).id}`);
  assert.equal(w2.base, 'develop');
  await assert.rejects(p.release(project), /Nada novo/);
});

test('mensagem da mudança, linha de trabalho e chave de salvar cada tarefa', async () => {
  const { commitMessage } = require('../src/github-pr');
  assert.equal(commitMessage({ type: 'bug', title: 'Erro no login' }), 'fix: Erro no login');
  assert.equal(commitMessage({ type: '', title: 'Ideia' }), 'Ideia');

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'save-'));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const sh = (...a) => execFileSync('git', a, { env, encoding: 'utf8', stdio: 'pipe' });
  const project = path.join(root, 'projeto');
  sh('init', '-b', 'main', '--template=', project);
  sh('-C', project, 'commit', '--allow-empty', '-m', 'inicio');

  const file = path.join(root, 'todos.json');
  const data = { sprints: [], todos: [] };
  todos.upsertTodo(data, { title: 'Nova tela', type: 'feature', project: 'projeto' });
  todos.save(file, data);
  const { id } = data.todos[0];
  const p = makePulls({
    file, copies: path.join(root, 'c'), works: path.join(root, 'w.json'), seen: path.join(root, 's.json'), flows: path.join(root, 'f.json'),
    lines: path.join(root, 'l.json'), autosave: path.join(root, 'a.json'),
    git: async (a) => (a.includes('get-url') ? 'https://github.com/o/r.git' : sh(...a)),
    confirm: async () => false, ai: async () => '', gh: async () => '',
  });
  fs.writeFileSync(path.join(project, 'a.txt'), 'oi');
  fs.writeFileSync(path.join(project, '.env'), 'SEGREDO=1');
  const projects = [{ key: 'projeto', name: 'projeto', path: project }];
  const finish = (ms) => {
    const d = todos.load(file);
    d.todos[0].status = 'done';
    d.todos[0].doneAt = new Date(Date.now() + ms).toISOString();
    todos.save(file, d);
  };

  // chave desligada: nada é salvo
  finish(1000);
  assert.deepEqual(await p.autoSaveDone(projects), []);
  assert.equal(sh('-C', project, 'branch', '--show-current').trim(), 'main');
  const pend = await p.pending(project); // sem destino para enviar: só o que falta salvar
  assert.deepEqual([pend.git, pend.files.sort(), pend.ahead], [true, ['.env', 'a.txt'], null]);
  assert.equal((await p.pending(root)).git, false);

  // chave ligada: cria a linha, salva sem o arquivo secreto e guarda o vínculo
  await p.setAutosave(project, true);
  finish(5000);
  assert.deepEqual(await p.autoSaveDone(projects), []);
  assert.equal(sh('-C', project, 'branch', '--show-current').trim(), `tarefa/${id}`); // jeito Simples
  assert.equal(sh('-C', project, 'log', '-1', '--pretty=%s').trim(), 'feat: Nova tela');
  assert.deepEqual(sh('-C', project, 'show', '--name-only', '--pretty=', 'HEAD').trim().split('\n'), ['a.txt']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'l.json'), 'utf8'))[id].saved, true);
});

// Painel do projeto: salvar (sem arquivos com cara de senha), enviar com confirmação e a lista de repositórios da conta.
test('painel: salvar, enviar e repositórios da conta', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-'));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const sh = (...a) => execFileSync('git', a, { env, encoding: 'utf8', stdio: 'pipe' });
  const origin = path.join(root, 'origin.git');
  const project = path.join(root, 'r');
  sh('init', '--bare', '-b', 'main', '--template=', origin);
  sh('init', '-b', 'main', '--template=', project);
  sh('-C', project, 'commit', '--allow-empty', '-m', 'inicio');
  sh('-C', project, 'remote', 'add', 'origin', origin);
  sh('-C', project, 'push', 'origin', 'main');
  let answer = false;
  const p = makePulls({
    file: path.join(root, 'todos.json'),
    flows: path.join(root, 'flows.json'),
    git: async (a) => {
      if (!a.includes('get-url')) return sh(...a);
      if (a[1] === project) return 'git@github.com:o/r.git';
      throw new Error('sem origin');
    },
    gh: async (a) => (a[1] === 'list' ? JSON.stringify([{ name: 'r', updatedAt: '2026-01-01T00:00:00Z' }, { name: 'novo', updatedAt: '2026-02-01T00:00:00Z' }]) : '[]'),
    confirm: async () => answer,
    ai: async (t) => { prompts.push(t); return '"feat: troca a saudação"\nexplicação que não entra'; },
  });
  const prompts = [];

  fs.writeFileSync(path.join(project, 'a.txt'), 'oi');
  fs.writeFileSync(path.join(project, '.env'), 'SENHA=1');
  const now = await p.project(project);
  assert.deepEqual([now.branch, now.changes, now.ahead], ['main', 2, 0]);
  assert.equal(await p.commit(project, 'Tela nova'), 1); // o .env fica de fora
  assert.equal(sh('-C', project, 'log', '-1', '--pretty=%s').trim(), 'Tela nova');
  assert.equal((await p.project(project)).ahead, 1);
  assert.equal(await p.commit(project, ''), 0);

  assert.equal(await p.push(project), false); // disse não na confirmação
  assert.equal(sh('--git-dir', origin, 'log', '-1', '--pretty=%s', 'main').trim(), 'inicio');
  answer = true;
  assert.deepEqual(await p.push(project), { branch: 'main', count: 1 });
  assert.equal(sh('--git-dir', origin, 'log', '-1', '--pretty=%s', 'main').trim(), 'Tela nova');
  assert.equal((await p.project(project)).ahead, 0);
  await assert.rejects(p.push(project), /Não há mudanças salvas novas/);

  // pendências arquivo a arquivo e a mensagem sugerida: conteúdo com cara de senha nunca vai para a IA
  await assert.rejects(p.suggest(path.join(root, 'nada')), /Não há mudanças/);
  fs.writeFileSync(path.join(project, 'k.pem'), 'antes');
  sh('-C', project, 'add', '-f', 'k.pem');
  sh('-C', project, 'commit', '-q', '-m', 'chave');
  fs.writeFileSync(path.join(project, 'k.pem'), 'CHAVE-SECRETA');
  fs.writeFileSync(path.join(project, 'a.txt'), 'olá\nmundo\n');
  fs.writeFileSync(path.join(project, 'b.txt'), 'novo');
  const pend = await p.pending(project);
  const byPath = Object.fromEntries(pend.changes.map((c) => [c.path, c]));
  assert.equal(pend.branch, 'main');
  assert.deepEqual(byPath['a.txt'], { path: 'a.txt', status: 'modified', add: 2, del: 1, risky: false });
  assert.deepEqual([byPath['b.txt'].status, byPath['b.txt'].add], ['new', null]);
  assert.deepEqual([byPath['k.pem'].risky, byPath['.env'].risky], [true, true]);
  assert.equal(await p.suggest(project), 'feat: troca a saudação');
  assert.match(prompts[0], /\+mundo/);
  assert.match(prompts[0], /new\tb\.txt/);
  assert.doesNotMatch(prompts[0], /CHAVE-SECRETA|SENHA=1/);
  assert.match(prompts[0], /Tela nova/); // estilo das mensagens recentes

  const r = await p.repos('o', [{ key: 'r', path: project }, { key: 'x', path: path.join(root, 'x') }]);
  assert.equal(r.folder, root);
  assert.deepEqual(r.items.map((x) => [x.repo, x.local]), [['o/novo', null], ['o/r', project]]);
  await assert.rejects(p.repos('o; rm', []), /Conta inválida/);
});
