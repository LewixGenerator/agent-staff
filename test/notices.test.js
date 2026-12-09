const test = require('node:test');
const assert = require('node:assert/strict');
const n = require('../src/notices');

test('lembrete do dia: nada para avisar', () => {
  assert.equal(n.reminder({ today: [], overdue: [] }, 'Sexta'), null);
});

test('lembrete do dia: conta hoje e atrasadas', () => {
  const r = n.reminder({ today: [{ title: 'A' }], overdue: [{ title: 'B' }, { title: 'C' }] }, 'Sexta');
  assert.equal(r.title, 'Sexta: você tem tarefas');
  assert.equal(r.body, '1 para hoje e 2 atrasadas. B e mais…');
  assert.equal(n.reminder({ today: [], overdue: [{ title: 'B' }] }, 'S').body, '1 atrasada. B');
});

const base = { name: 'S', title: 'T', again: null, waiting: false };

test('tarefa agendada: concluída', () => {
  const r = n.runEnd({ ...base, turn: {}, done: true });
  assert.equal(r.failed, false);
  assert.equal(r.title, 'S: terminei "T"');
});

test('tarefa agendada: respondeu mas não concluiu', () => {
  const r = n.runEnd({ ...base, turn: {}, done: false, waiting: true });
  assert.equal(r.failed, true);
  assert.match(r.note, /não ficou concluída/);
  assert.match(r.body, /sequência ficou pausada/);
});

test('tarefa agendada: cópia para pull request sem erro conta como feita', () => {
  assert.equal(n.runEnd({ ...base, turn: {}, done: null }).failed, false);
});

test('tarefa agendada: erro e limite de uso', () => {
  const e = n.runEnd({ ...base, turn: { error: 'x'.repeat(400) }, done: null });
  assert.equal(e.failed, true);
  assert.equal(e.note.length, 300);
  const l = n.runEnd({ ...base, turn: { limit: {} }, done: null, again: { status: 'scheduled' } });
  assert.equal(l.title, 'S: pausei "T"');
  assert.match(l.body, /Continuo sozinho/);
});
