const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { list, makeScripts } = require('../src/scripts');
const { toolLabel, setPersonaSource } = require('../src/claude');

function project(scripts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scripts-'));
  if (scripts) fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts }));
  return dir;
}

function fakeSpawn(calls) {
  return (cmd, args, opts) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.pid = 999999;
    child.kill = () => child.emit('close', null);
    calls.push({ cmd, args, cwd: opts.cwd, child });
    return child;
  };
}

test('list lê só os comandos do package.json', () => {
  assert.deepEqual(list(project({ start: 'node .', test: 'node --test' })), ['start', 'test']);
  assert.deepEqual(list(project()), []);
});

test('run roda só comando declarado, guarda o fim do log e para', async () => {
  const dir = project({ dev: 'vite' });
  const calls = [];
  const s = makeScripts({ env: async () => ({}), spawnFn: fakeSpawn(calls) });
  await assert.rejects(s.run(dir, 'rm -rf /'), /não existe/);
  await s.run(dir, 'dev');
  assert.deepEqual(calls[0].args, ['run', 'dev']);
  await assert.rejects(s.run(dir, 'dev'), /já está rodando/);
  for (let i = 0; i < 50; i += 1) calls[0].child.stdout.emit('data', `linha ${i}\n`);
  let [st] = s.state(dir);
  assert.equal(st.running, true);
  assert.equal(st.log.split('\n').length, 40);
  assert.ok(st.log.endsWith('linha 49'));
  assert.equal(s.stop(dir, 'dev'), true); // pid falso: cai no child.kill
  [st] = s.state(dir);
  assert.equal(st.running, false);
  assert.equal(s.stop(dir, 'dev'), false);
});

test('toolLabel: ajudante leva a cor; lista de passos leva o progresso', () => {
  setPersonaSource(() => ({ name: 'Sherlock', avatar: 'search', color: '#64748b' }));
  assert.equal(toolLabel('Agent', { subagent_type: 'Explore' }).color, '#64748b');
  const t = toolLabel('TodoWrite', { todos: [{ status: 'completed' }, { status: 'in_progress' }, { status: 'pending' }] });
  assert.deepEqual(t.progress, { done: 1, total: 3 });
  assert.equal(toolLabel('TodoWrite', {}).progress, undefined);
  setPersonaSource(null);
});
