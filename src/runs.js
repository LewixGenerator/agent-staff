// Tarefas que o assistente executa sozinho num horário. Ficam em <userData>/schedules.json, fora do alcance
// do Claude (ele edita o todos.json, mas não pode agendar execuções para si mesmo: só a janela agenda).
// [{ todo: id, at: ISO, dir, status: 'scheduled'|'running'|'done'|'failed', chat: id|null, note, after?: id, tries?, resume?, every?: 'day'|'week' }]
const fs = require('node:fs');
const path = require('node:path');

function load(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  const list = JSON.parse(raw); // estragado lança erro: quem chama não sobrescreve
  return Array.isArray(list) ? list.filter((r) => r?.todo && !Number.isNaN(Date.parse(r.at))) : [];
}

function save(file, list) {
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(list, null, 2)}\n`);
  fs.renameSync(`${file}.tmp`, file);
}

// Um agendamento por tarefa: agendar de novo substitui o anterior (inclusive um já feito ou com falha).
// pr: roda numa cópia separada para virar pull request.
// after: só começa quando essa outra tarefa terminar bem (encadeamento).
// every: 'day' | 'week' = rotina (repete no mesmo horário; não conclui a tarefa).
function schedule(list, { todo, at, dir, pr, after, every }) {
  if (every && !STEP[every]) throw new Error('Repetição inválida.');
  if (every && after) throw new Error('Rotina não pode esperar outra tarefa.');
  if (!todo || typeof todo !== 'string') throw new Error('Tarefa inválida.');
  for (let id = after, seen = new Set(); id && !seen.has(id); id = list.find((r) => r.todo === id)?.after) {
    if (id === todo) throw new Error('Isso faria uma tarefa esperar por ela mesma.');
    seen.add(id);
  }
  const when = after ? Date.now() : Date.parse(at);
  if (Number.isNaN(when)) throw new Error('Escolha dia e hora.');
  if (when < Date.now() - 60_000) throw new Error('Esse horário já passou.');
  return [...list.filter((r) => r.todo !== todo), { todo, at: new Date(when).toISOString(), dir: String(dir || ''), status: 'scheduled', chat: null, note: '', ...(pr && { pr: true }), ...(after && { after: String(after) }), ...(every && { every }) }];
}

const STEP = { day: 86_400_000, week: 7 * 86_400_000 };
// Próxima vez da rotina, depois de agora (pula as que passaram com o app fechado).
// shortcut: soma horas fixas, então muda 1h na troca de horário de verão; calcular por data local se incomodar.
function nextAt(run, now = Date.now()) {
  let t = Date.parse(run.at);
  while (t <= now) t += STEP[run.every];
  return new Date(t).toISOString();
}

// "Tentar de novo": volta para a fila agora, do zero (sem esperar a anterior), mantendo pasta, cópia e repetição.
const again = (list, todo, now = Date.now()) => list.map((r) => (r.todo === todo && r.status === 'failed'
  ? { ...r, status: 'scheduled', at: new Date(now).toISOString(), note: '', tries: 0, resume: false, after: undefined }
  : r));

const cancel = (list, todo) => list.filter((r) => r.todo !== todo || r.status === 'running');

// Horário chegou (inclusive os que passaram com o app fechado ou o Mac dormindo).
// A anterior terminou bem: tarefa concluída, ou (cópia para pull request, que não conclui a tarefa) execução sem erro.
const finished = (list, todos, id) => todos.some((t) => t.id === id && t.status === 'done')
  || list.some((r) => r.todo === id && r.pr && r.status === 'done');

const due = (list, now = Date.now(), todos = []) => list.filter((r) => r.status === 'scheduled' && Date.parse(r.at) <= now
  && (!r.after || finished(list, todos, r.after)));

// Quem espera por uma tarefa apagada nunca começaria: o app marca como falha para a pessoa saber.
const orphans = (list, todos) => list.filter((r) => r.status === 'scheduled' && r.after && !todos.some((t) => t.id === r.after));

// Parou no limite de uso: tenta de novo quando a cota renovar, no máximo 2 vezes. Devolve o que mudar, ou null.
const MAX_TRIES = 2;
function retry(run, usage, now = Date.now()) {
  if ((run.tries || 0) >= MAX_TRIES) return null;
  const w = usage?.week?.pct >= 100 ? usage.week : usage?.session;
  const reset = w?.resetsAt * 1000;
  // sem horário conhecido (ex.: outro provedor), espera 1 hora
  const at = new Date(reset > now ? reset + 60_000 : now + 3600_000).toISOString();
  return { status: 'scheduled', at, tries: (run.tries || 0) + 1, resume: true };
}

// Pasta onde a tarefa roda: dir, se for pasta real dentro de uma liberada (subpasta vale); senão, fallback.
function pickDir(dir, allowed, fallback) {
  const p = typeof dir === 'string' ? path.resolve(dir) : '';
  const inside = [fallback, ...allowed].some((o) => o && (p === o || p.startsWith(o + path.sep)));
  return inside && fs.statSync(p, { throwIfNoEntry: false })?.isDirectory() ? p : fallback;
}

module.exports = { load, save, schedule, cancel, due, orphans, retry, pickDir, nextAt, again };
