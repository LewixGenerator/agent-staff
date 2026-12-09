const test = require('node:test');
const assert = require('node:assert/strict');
const { reportPeriod, buildReport, reportText, reportHtml, notesTopics } = require('../ui/report-view');

const at = (day) => `${day}T15:00:00`; // hora local: o dia não muda com o fuso
const mk = (id, project, doneDay, extra = {}) => ({ id, title: `T ${id}`, project, status: doneDay ? 'done' : 'todo', doneAt: doneDay && at(doneDay), ...extra });
const projectOf = (t) => (t.project ? { key: t.project, name: t.project } : null);

test('período: semana de segunda a domingo e mês do calendário', () => {
  const w = reportPeriod('week', '2026-11-26'); // quinta
  assert.deepEqual([w.from, w.to], ['2026-11-23', '2026-11-29']);
  const p = reportPeriod('week', '2026-11-26', -1);
  assert.deepEqual([p.from, p.to], ['2026-11-16', '2026-11-22']);
  const m = reportPeriod('month', '2026-11-26', -1);
  assert.deepEqual([m.from, m.to], ['2026-10-01', '2026-10-31']);
});

test('relatório: agrupa por projeto, pesa por tipo, compara e filtra', () => {
  const todos = [
    mk('a', 'app', '2026-11-24', { type: 'feature', due: '2026-11-25', notes: 'oi\n- fiz X\n- fiz Y' }),
    mk('b', 'app', '2026-11-24', { type: 'bug', due: '2026-11-20' }),
    mk('c', 'site', '2026-11-25'),
    mk('d', '', '2026-11-25', { type: 'chore' }),
    mk('e', 'app', '2026-11-18'), // semana passada
    mk('f', 'app', null, { due: '2026-11-20' }), // atrasada, aberta
  ];
  const period = reportPeriod('week', '2026-11-26');
  const r = buildReport(todos, period, projectOf, new Set(), '2026-11-26');
  assert.equal(r.done.length, 4);
  assert.equal(r.prev, 1);
  assert.deepEqual(r.groups.map((g) => [g.key, g.score, g.share]), [['app', 5, 71], ['site', 1, 14], ['-', 1, 14]]);
  assert.equal(r.onTime, 50);
  assert.ok(r.insights.some(([, s]) => /atrasada/.test(s)));
  assert.deepEqual(notesTopics(todos[0]), ['fiz X', 'fiz Y']);

  const only = buildReport(todos, period, projectOf, new Set(['site']), '2026-11-26');
  assert.deepEqual(only.done.map((t) => t.id), ['c']);
  assert.equal(only.available.length, 3); // a escolha continua mostrando todos os projetos do período

  const text = reportText(r, period, 'Lewi');
  assert.match(text, /\*app\* \(2\)/);
  assert.match(text, /✨ T a/);
  assert.doesNotMatch(reportHtml({ ...r, groups: [{ ...r.groups[0], name: '<script>' }] }, period), /<script>/);
});
