const test = require('node:test');
const assert = require('node:assert/strict');
const { parseTasks } = require('../src/tasks');

test('parseTasks lê checklist com seção', () => {
  const md = '# Semana\n\n## Hoje\n\n- [ ] Ligar pro João\n- [x] Pagar boleto\n\n## Esta semana\n\n* [ ] Revisar proposta\ntexto solto\n';
  assert.deepEqual(parseTasks(md), [
    { line: 4, text: 'Ligar pro João', done: false, section: 'Hoje' },
    { line: 5, text: 'Pagar boleto', done: true, section: 'Hoje' },
    { line: 9, text: 'Revisar proposta', done: false, section: 'Esta semana' },
  ]);
  assert.deepEqual(parseTasks(null), []);
});
