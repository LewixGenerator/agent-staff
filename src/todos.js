// Lembretes em <pasta global>/todos.json. Por baixo é um kanban (status + sprint);
// para quem não precisa disso, é só "título + data".
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');

const STATUS = ['todo', 'doing', 'done'];
const TYPES = ['feature', 'improvement', 'bug', 'chore', 'research']; // '' = sem tipo
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KEEP_DONE = 10; // concluídas que ficam no arquivo principal, que o Claude lê (gasta tokens)

const localDay = (d = new Date()) => d.toLocaleDateString('sv'); // AAAA-MM-DD no fuso local
const addDays = (day, n) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return localDay(d); };
const newId = () => crypto.randomUUID().slice(0, 8);

// As concluídas mais antigas moram aqui, ao lado do arquivo principal. load/save juntam e separam os dois.
const archiveFile = (file) => path.join(path.dirname(file), 'concluidas.json');

// Arquivo corrompido (ex.: edição manual errada) lança erro: quem chama NUNCA sobrescreve nesse caso.
function read(file, strict = false) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return { sprints: [], todos: [] };
    throw e;
  }
  const data = JSON.parse(raw);
  if (strict && !Array.isArray(data?.todos)) throw new Error('O arquivo de tarefas concluídas está num formato inesperado.');
  return {
    sprints: Array.isArray(data?.sprints) ? data.sprints.filter((s) => s?.id) : [],
    todos: Array.isArray(data?.todos) ? data.todos.filter((t) => t?.id && t.title) : [],
  };
}

function load(file) {
  const data = read(file);
  const main = new Map(data.todos.map((t) => [t.id, t]));
  const old = read(archiveFile(file), true).todos.flatMap((t) => {
    const twin = main.get(t.id);
    if (!twin) return [t];
    // mesma tarefa nos dois (reaberta, ou gravação interrompida): vale a do arquivo principal
    if (twin.created === t.created && (t.created || twin.title === t.title)) return [];
    return [{ ...t, id: `${t.id}-antiga` }]; // id repetido em outra tarefa: nada some
  });
  return { sprints: data.sprints, todos: [...old, ...data.todos] };
}

function write(file, data) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
  fs.renameSync(tmp, file); // troca atômica: nunca fica meio escrito
}

const when = (t) => Date.parse(t.doneAt || t.created) || 0;

function save(file, data) {
  const done = data.todos.filter((t) => t.status === 'done').sort((a, b) => when(b) - when(a));
  const out = new Set(done.slice(KEEP_DONE));
  const archive = archiveFile(file);
  const before = read(archive, true).todos;
  const after = data.todos.filter((t) => out.has(t));
  const changed = JSON.stringify(before) !== JSON.stringify(after);
  // primeiro o arquivo morto com o antigo + o novo: se parar no meio, nenhuma tarefa some
  const ids = new Set(after.map((t) => t.id));
  if (changed) write(archive, { sprints: [], todos: [...before.filter((t) => !ids.has(t.id)), ...after] });
  write(file, { ...data, todos: data.todos.filter((t) => !out.has(t)) });
  if (changed) write(archive, { sprints: [], todos: after });
}

// Antes de cada sessão do Claude: ele edita o arquivo direto, então o excesso de concluídas sai aqui.
function tidy(file) {
  if (read(file).todos.filter((t) => t.status === 'done').length > KEEP_DONE) save(file, load(file));
}

function cleanTodo(t, sprints, prev = {}) {
  const title = String(t?.title ?? '').trim().slice(0, 200);
  if (!title) throw new Error('O lembrete precisa de um título.');
  const status = STATUS.includes(t.status) ? t.status : 'todo';
  return {
    id: prev.id || newId(),
    title,
    due: DATE.test(t.due ?? '') ? t.due : null,
    status,
    sprint: sprints.some((s) => s.id === t.sprint) ? t.sprint : null,
    project: String(t.project ?? '').trim().slice(0, 60),
    type: TYPES.includes(t.type) ? t.type : '',
    notes: String(t.notes ?? '').slice(0, 2000),
    plan: String(t.plan ?? prev.plan ?? '').slice(0, 20000),
    ...(prev.issue && { issue: prev.issue }), // só github.js liga tarefa a issue
    ...(prev.pr && { pr: prev.pr }), // e só github-pr.js, a pull request
    created: prev.created || new Date().toISOString(),
    doneAt: status === 'done' ? (prev.doneAt || new Date().toISOString()) : null,
  };
}

function upsertTodo(data, t) {
  const i = data.todos.findIndex((x) => x.id === t?.id);
  const item = cleanTodo(t, data.sprints, i < 0 ? {} : data.todos[i]);
  if (i < 0) data.todos.push(item); else data.todos[i] = item;
  return data;
}

function removeTodo(data, id) {
  data.todos = data.todos.filter((t) => t.id !== id);
  return data;
}

function upsertSprint(data, s) {
  const name = String(s?.name ?? '').trim().slice(0, 60);
  if (!name) throw new Error('A sprint precisa de um nome.');
  const i = data.sprints.findIndex((x) => x.id === s.id);
  const item = { id: i < 0 ? newId() : data.sprints[i].id, name, end: DATE.test(s.end ?? '') ? s.end : null };
  if (i < 0) data.sprints.push(item); else data.sprints[i] = item;
  return data;
}

// Apagar uma sprint devolve os itens dela para o backlog (nada some).
function removeSprint(data, id) {
  data.sprints = data.sprints.filter((s) => s.id !== id);
  for (const t of data.todos) if (t.sprint === id) t.sprint = null;
  return data;
}

function summary(todos, day = localDay()) {
  const open = todos.filter((t) => t.status !== 'done');
  const weekEnd = addDays(day, 7);
  return {
    overdue: open.filter((t) => t.due && t.due < day),
    today: open.filter((t) => t.due === day),
    soon: open.filter((t) => t.due && t.due > day && t.due <= weekEnd),
    open: open.length,
  };
}

// Primeira vez: aproveita o checklist do antigo semana.md.
function fromChecklist(tasks) {
  const data = { sprints: [], todos: [] };
  for (const t of tasks) upsertTodo(data, { title: t.text, status: t.done ? 'done' : 'todo' });
  return data;
}

module.exports = { TYPES, KEEP_DONE, archiveFile, load, save, tidy, upsertTodo, removeTodo, upsertSprint, removeSprint, summary, fromChecklist, localDay, addDays };
