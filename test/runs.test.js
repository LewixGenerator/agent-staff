const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const r = require('../src/runs');

const soon = () => new Date(Date.now() + 60_000).toISOString();

test('agendar valida e substitui o anterior', () => {
  assert.throws(() => r.schedule([], { todo: '', at: soon() }), /inválida/);
  assert.throws(() => r.schedule([], { todo: 'a', at: 'x' }), /dia e hora/);
  assert.throws(() => r.schedule([], { todo: 'a', at: '2000-01-01' }), /já passou/);
  let l = r.schedule([], { todo: 'a', at: soon() });
  l = r.schedule(l, { todo: 'a', at: soon(), pr: true });
  assert.equal(l.length, 1);
  assert.equal(l[0].pr, true);
});

test('encadeamento não deixa uma tarefa esperar por ela mesma', () => {
  let l = r.schedule([], { todo: 'a', after: 'b' });
  assert.throws(() => r.schedule(l, { todo: 'b', after: 'a' }), /ela mesma/);
});

test('due respeita horário e a tarefa anterior; orphans acha quem espera tarefa apagada', () => {
  const past = new Date(Date.now() - 1000).toISOString();
  const l = [
    { todo: 'a', at: past, status: 'scheduled' },
    { todo: 'b', at: past, status: 'scheduled', after: 'a' },
    { todo: 'c', at: soon(), status: 'scheduled' },
    { todo: 'd', at: past, status: 'scheduled', after: 'sumiu' },
  ];
  const todos = [{ id: 'a', status: 'todo' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  assert.deepEqual(r.due(l, Date.now(), todos).map((x) => x.todo), ['a']);
  todos[0].status = 'done';
  assert.deepEqual(r.due(l, Date.now(), todos).map((x) => x.todo), ['a', 'b']);
  assert.deepEqual(r.orphans(l, todos).map((x) => x.todo), ['d']);
});

test('cancelar não tira a que está rodando', () => {
  const l = [{ todo: 'a', status: 'running' }, { todo: 'b', status: 'scheduled' }];
  assert.equal(r.cancel(l, 'a').length, 2);
  assert.equal(r.cancel(l, 'b').length, 1);
});

test('retry: até 2 vezes, depois do reset da cota', () => {
  const now = 1_000_000;
  const x = r.retry({}, { session: { resetsAt: 2000 } }, now);
  assert.equal(x.at, new Date(2_000_000 + 60_000).toISOString());
  assert.equal(x.tries, 1);
  assert.equal(r.retry({}, null, now).at, new Date(now + 3600_000).toISOString());
  assert.equal(r.retry({ tries: 2 }, null, now), null);
});

test('rotina: valida, guarda a repetição e pula as vezes perdidas', () => {
  assert.throws(() => r.schedule([], { todo: 'a', at: soon(), every: 'mes' }), /Repetição/);
  assert.throws(() => r.schedule([], { todo: 'a', after: 'b', every: 'day' }), /Rotina/);
  assert.equal(r.schedule([], { todo: 'a', at: soon(), every: 'week' })[0].every, 'week');
  const D = 86_400_000;
  assert.equal(r.nextAt({ at: new Date(0).toISOString(), every: 'week' }, 7 * D), new Date(14 * D).toISOString());
  assert.equal(r.nextAt({ at: new Date(0).toISOString(), every: 'day' }, D + 1), new Date(2 * D).toISOString());
});

test('tentar de novo: só as que falharam, volta para a fila agora sem esperar a anterior', () => {
  const l = [{ todo: 'a', status: 'failed', at: 'x', note: 'erro', tries: 2, after: 'z', every: 'week' }, { todo: 'b', status: 'done' }];
  const [a, b] = r.again(l, 'a', 5000);
  assert.deepEqual([a.status, a.at, a.note, a.tries, a.after, a.every], ['scheduled', new Date(5000).toISOString(), '', 0, undefined, 'week']);
  assert.equal(r.again(l, 'b')[1].status, 'done');
});

test('load/save: arquivo faltando vira lista vazia, estragado lança erro', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runs-'));
  const f = path.join(dir, 's.json');
  assert.deepEqual(r.load(f), []);
  r.save(f, [{ todo: 'a', at: soon() }, { todo: 'b', at: 'x' }]);
  assert.deepEqual(r.load(f).map((x) => x.todo), ['a']);
  fs.writeFileSync(f, '{');
  assert.throws(() => r.load(f));
});

test('pickDir: só pastas reais dentro das liberadas', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pick-'));
  const ok = path.join(root, 'ok');
  fs.mkdirSync(path.join(ok, 'sub'), { recursive: true });
  const fb = path.join(root, 'global');
  assert.equal(r.pickDir(path.join(ok, 'sub'), [ok], fb), path.join(ok, 'sub'));
  assert.equal(r.pickDir(path.join(ok, 'nao-existe'), [ok], fb), fb);
  assert.equal(r.pickDir(`${ok}-fora`, [ok], fb), fb);
  assert.equal(r.pickDir(path.join(ok, '..', 'outra'), [ok], fb), fb);
  assert.equal(r.pickDir(null, [ok, undefined], fb), fb);
});
