// Lembretes. Para o leigo: "o que" + "quando". Para quem conhece kanban: modo Quadro
// com sprints e etapas (A fazer → Fazendo → Feito). É o mesmo dado por baixo.
const STATUSES = ['todo', 'doing', 'done'];
const STATUS_LABEL = { todo: 'A fazer', doing: 'Fazendo', done: 'Feito' };

// Preferências só desta janela (visão e sprint aberta): podem sumir sem prejuízo.
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento: segue sem lembrar */ } },
};
let todosView = store.get('todos:view') === 'board' ? 'board' : 'list';
let sprintFilter = store.get('todos:sprint') || ''; // '' = backlog
let projectFilter = store.get('todos:project') || ''; // '' = tudo, '-' = sem projeto, senão a chave do projeto
let projects = []; // [{ key, name, icon, path }] achados nas pastas liberadas

async function loadProjects() {
  try { projects = await api.invoke('projects:list'); } catch { projects = []; }
}

const norm = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Projeto do lembrete: o escolhido; se vazio, o projeto citado no título ou nas notas.
// shortcut: adivinha pelo nome citado no texto (nomes comuns como "mova" podem confundir); escolher o projeto no lembrete resolve.
function projectOf(t) {
  if (t.project) {
    const k = norm(t.project);
    return projects.find((p) => norm(p.key) === k || norm(p.name) === k) || { key: t.project, name: t.project, icon: null };
  }
  const text = ` ${norm(`${t.title} ${t.notes || ''}`)} `;
  return projects.find((p) => [p.key, p.name].some((n) => norm(n).length >= 4 && text.includes(` ${norm(n)} `))) || null;
}

const inProjectFilter = (t) => !projectFilter || (projectFilter === '-' ? !projectOf(t) : projectOf(t)?.key === projectFilter);

const projectBadge = (p) => (p.icon
  ? el('img', { class: 'p-icon', src: p.icon, alt: '' })
  : el('span', { class: 'p-icon letter', 'aria-hidden': 'true', text: p.name.trim()[0]?.toUpperCase() || '?' }));

function pickProjectFilter(key) {
  projectFilter = key;
  store.set('todos:project', key);
}

function pickProject(key) {
  pickProjectFilter(key);
  renderTodos();
}

// Chips "Tudo" + um por projeto (ícone, nome e quantos estão em aberto) + "Sem projeto".
function projectBar() {
  const groups = new Map();
  let none = 0;
  for (const t of todoData.todos) {
    const p = projectOf(t);
    const open = t.status !== 'done' ? 1 : 0;
    if (!p) none += open;
    else groups.set(p.key, { p, n: (groups.get(p.key)?.n || 0) + open });
  }
  if (!groups.size) { projectFilter = ''; return null; }
  if (projectFilter && projectFilter !== '-' && !groups.has(projectFilter)) projectFilter = '';
  const chip = (key, label, n, badge) => el('button', {
    type: 'button', 'aria-pressed': String(projectFilter === key), onclick: () => pickProject(key),
  }, badge, label, n > 0 && el('b', { text: String(n) }));
  const total = todoData.todos.filter((t) => t.status !== 'done').length;
  return el('div', { class: 'project-bar chips small', role: 'group', 'aria-label': 'Filtrar por projeto' },
    el('span', { class: 'bar-label', 'aria-hidden': 'true', text: 'Mostrar:' }),
    chip('', 'Tudo', total),
    ...[...groups.values()].sort((a, b) => b.n - a.n || a.p.name.localeCompare(b.p.name, 'pt')).map(({ p, n }) => chip(p.key, p.name, n, projectBadge(p))),
    none > 0 && chip('-', 'Sem projeto', none));
}

function addDay(day, n) {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + n);
  return localDay(d);
}

function summarize(todos, day) {
  const open = todos.filter((t) => t.status !== 'done');
  const end = addDay(day, 7);
  const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999');
  return {
    overdue: open.filter((t) => t.due && t.due < day).sort(byDue),
    today: open.filter((t) => t.due === day),
    soon: open.filter((t) => t.due && t.due > day && t.due <= end).sort(byDue),
    later: open.filter((t) => t.due && t.due > end).sort(byDue),
    undated: open.filter((t) => !t.due),
    done: todos.filter((t) => t.status === 'done').sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || '')),
  };
}

// O que destacar no início: o que é para hoje ou atrasou; sem isso, sugestões (em andamento → com data → backlog).
function spotlight(todos, day) {
  const open = todos.filter((t) => t.status !== 'done');
  const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999');
  const urgent = open.filter((t) => t.due && t.due <= day);
  const rank = (t) => (t.status === 'doing' ? 0 : t.due ? 1 : 2);
  const pool = urgent.length ? urgent.sort(byDue) : open.sort((a, b) => rank(a) - rank(b) || byDue(a, b)).slice(0, 6);
  return pool.map((t) => {
    const days = t.due ? Math.round((new Date(`${t.due}T12:00:00`) - new Date(`${day}T12:00:00`)) / 864e5) : null;
    const n = `${Math.abs(days)} ${Math.abs(days) === 1 ? 'dia' : 'dias'}`;
    let lead = 'Sobrou um tempinho? Que tal esta';
    if (days < 0 && days !== null) lead = `Atrasada há ${n}. Vamos resolver?`;
    else if (days === 0) lead = 'Foco de hoje';
    else if (t.status === 'doing') lead = 'Que tal terminar o que já começou?';
    else if (days !== null) lead = `Que tal resolver com ${n} de antecedência?`;
    return { t, lead };
  });
}

// Atalhos de data em linguagem comum.
function dueChoices(day) {
  const dow = new Date(`${day}T12:00:00`).getDay(); // 0 = domingo
  return [
    ['Hoje', day],
    ['Amanhã', addDay(day, 1)],
    ['Sexta', addDay(day, (5 - dow + 7) % 7 || 7)],
    ['Próx. semana', addDay(day, (1 - dow + 7) % 7 || 7)],
    ['Sem data', ''],
  ];
}

const dueClass = (t) => (t.status === 'done' || !t.due ? '' : t.due < todoData.today ? 'late' : t.due === todoData.today ? 'today' : '');
const sprintName = (id) => todoData.sprints.find((s) => s.id === id)?.name;

function empty(ic, title, text) {
  return el('div', { class: 'empty' }, el('div', { html: art(ic) }), el('strong', { text: title }), el('p', { text }));
}

function segmented(options, get, set) {
  const box = el('div', { class: 'seg', role: 'radiogroup' });
  const paint = () => box.replaceChildren(...options.map(([v, label]) => el('button', {
    type: 'button', role: 'radio', 'aria-checked': String(get() === v), text: label, onclick: () => { set(v); paint(); },
  })));
  paint();
  return box;
}

// Chips de data + seletor de calendário; `get/set` guardam 'AAAA-MM-DD' ou ''.
function dueSelector(get, set) {
  const box = el('div', { class: 'chips small due-chips' });
  const date = el('input', { type: 'date', class: 'date-input', 'aria-label': 'Escolher outra data', value: get(), onchange: (e) => { set(e.target.value); paint(); } });
  const paint = () => {
    date.value = get();
    box.replaceChildren(...dueChoices(todoData.today).map(([label, v]) => el('button', {
      type: 'button', 'aria-pressed': String(get() === v), text: label, onclick: () => { set(v); paint(); },
    })), date);
  };
  paint();
  return box;
}

function todoMeta(t) {
  const due = t.due ? friendlyDue(t.due, todoData.today) : '';
  const p = projectOf(t);
  return el('span', { class: 'todo-meta' },
    due && el('span', { class: `due ${dueClass(t)}`, html: `${icon('calendar')} ${esc(due)}` }),
    t.status === 'doing' && el('span', { class: 'tag doing', text: 'Fazendo' }),
    typeLabel(typeOf(t)) && el('span', { class: `tag type-${typeOf(t)}`, text: typeLabel(typeOf(t)) }), // report-view.js
    p && el('span', { class: 'tag project' }, projectBadge(p), p.name),
    sprintName(t.sprint) && el('span', { class: 'tag', text: sprintName(t.sprint) }),
    t.issue && el('span', { class: 'tag', html: `${icon('github')} #${Number(t.issue.number)}` }),
    t.pr && el('span', { class: 'tag', text: `PR ${PR_LABEL[t.pr.state] || ''}` }),
    runTag(t));
}

function todoRow(t) {
  const done = t.status === 'done';
  return el('div', { class: `todo-row${done ? ' is-done' : ''}` },
    el('button', {
      type: 'button', class: 'check', role: 'checkbox', 'aria-checked': String(done), 'aria-label': `${done ? 'Reabrir' : 'Concluir'}: ${t.title}`, html: icon('check'),
      onclick: () => saveTodo({ ...t, status: done ? 'todo' : 'done' }, done ? 'Reaberto.' : 'Feito! 🎉'),
    }),
    el('button', { type: 'button', class: 'todo-main', onclick: () => todoSheet(t) },
      el('span', { class: 'todo-title', text: t.title }),
      todoMeta(t)));
}

// Agendamento do assistente para esta tarefa (vem de schedules.json, junto com as tarefas).
const runOf = (t) => todoData.runs?.find((r) => r.todo === t.id);
// Repetição da rotina (o dia da semana é o do horário escolhido).
const EVERY = { '': 'Uma vez', day: 'Todo dia', week: 'Toda semana' };
const RUN_TAG = { scheduled: ['⏰', 'run'], running: ['⚙️ Fazendo agora', 'run doing'], failed: ['⚠️ Não consegui', 'run failed'] };

function runTag(t) {
  const r = runOf(t);
  if (!r || t.status === 'done' || !RUN_TAG[r.status]) return null;
  const [label, cls] = RUN_TAG[r.status];
  return el('span', { class: `tag ${cls}`, text: r.status === 'scheduled' ? `${r.every ? '🔁' : label} ${r.after ? 'Na sequência' : when(r.at)}` : label });
}

// "Datetime-local" de amanhã às 9h, no fuso local.
function tomorrowAt9() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${localDay(d)}T09:00`;
}

// O plano dentro da resposta: o que vem depois da linha "## Plano" (antes dela é conversa); sem a linha, tudo.
function planText(answer) {
  const mark = [...String(answer).matchAll(/^## Plano[ \t]*$/gm)].pop();
  return (mark ? answer.slice(mark.index + mark[0].length) : String(answer)).trim();
}

// Situação do agendamento, agendar e cancelar (aparece na visualização da tarefa).
function runBox(t) {
  const r = runOf(t);
  const folder = projectOf(t)?.path || '';
  const at = el('input', { type: 'datetime-local', class: 'date-input', 'aria-label': 'Dia e hora para eu fazer', value: tomorrowAt9() });
  const act = (ch, arg, okMsg) => async () => {
    try { await api.invoke(ch, arg); await afterTodos(okMsg); } catch (e) { toast(errText(e)); }
  };
  const every = el('select', { class: 'date-input', 'aria-label': 'Repetir' },
    ...Object.entries(EVERY).map(([v, label]) => el('option', { value: v, text: label })));
  const status = r && {
    scheduled: [r.after ? `⏰ Começo depois de “${todoData.todos.find((x) => x.id === r.after)?.title || 'outra tarefa'}”.` : r.resume ? `⏰ Parei no limite de uso. Continuo em ${when(r.at)}.` : r.every ? `🔁 Rotina ${EVERY[r.every].toLowerCase()}. Próxima vez: ${when(r.at)}.` : `⏰ Agendado para ${when(r.at)}.`, el('button', { type: 'button', class: 'link', text: r.every ? 'Parar rotina' : 'Cancelar', onclick: act('runs:cancel', t.id, 'Agendamento cancelado.') })],
    running: ['⚙️ Estou fazendo agora. Te aviso quando terminar.'],
    done: [`✅ Fiz em ${when(r.at)}.`],
    failed: [`⚠️ Não consegui terminar${r.note ? `: ${r.note}` : '.'}`, el('button', { type: 'button', class: 'link', text: 'Tentar de novo', onclick: act('runs:retry', t.id, 'Certo, vou tentar de novo agora.') })],
  }[r.status];
  return [
    status && el('p', { class: 'assist-status' }, status[0], ' ', status[1],
      r.chat && r.status !== 'running' && el('button', { type: 'button', class: 'link', text: 'Ver o que eu fiz', onclick: () => openChat(r.chat) })),
    t.status !== 'done' && r?.status !== 'running' && el('details', { class: 'more' },
      el('summary', { text: 'Agendar para depois' }),
      el('div', { class: 'assist-row' }, at, every, el('button', {
        type: 'button', class: 'ghost-btn compact', text: 'Agendar',
        onclick: () => {
          const d = new Date(at.value);
          if (Number.isNaN(d.getTime())) return toast('Escolha o dia e a hora.');
          act('runs:schedule', { todo: t.id, at: d.toISOString(), dir: folder || state.workdir, every: every.value || undefined }, every.value ? 'Rotina criada! Faço sempre nesse horário e te aviso.' : 'Agendado! Eu faço no horário e te aviso.')();
        },
      })),
      el('small', { class: 'hint', text: 'Eu só mexo nas pastas onde posso organizar. O app precisa estar aberto no horário.' })),
    t.status !== 'done' && r?.status !== 'running' && afterBox(t, folder, act),
  ];
}

// Encadear: esta tarefa começa quando a escolhida terminar bem.
function afterBox(t, folder, act) {
  const others = todoData.todos.filter((x) => x.id !== t.id && x.status !== 'done');
  if (!others.length) return null;
  const pick = el('select', { class: 'date-input', 'aria-label': 'Tarefa que vem antes' }, ...others.map((x) => el('option', { value: x.id, text: x.title })));
  return el('details', { class: 'more' },
    el('summary', { text: 'Fazer depois de…' }),
    el('div', { class: 'assist-row' }, pick, el('button', {
      type: 'button', class: 'ghost-btn compact', text: 'Encadear',
      onclick: () => act('runs:schedule', { todo: t.id, after: pick.value, dir: folder || state.workdir }, 'Encadeado! Faço quando a anterior terminar.')(),
    })),
    el('small', { class: 'hint', text: 'Começo quando a anterior for concluída, por mim ou por você. Se ela falhar ou for apagada, a sequência pausa.' }));
}

async function afterTodos(msg) {
  closeSheet();
  await loadTodos();
  showTab(tab);
  if (msg) toast(msg);
}

async function saveTodo(t, msg) {
  const before = todoData.todos.find((x) => x.id === t.id)?.status;
  try {
    await api.invoke('todos:upsert', t);
    await afterTodos(msg);
    // Concluiu ou reabriu uma tarefa com issue: pergunta se a issue acompanha.
    if (t.issue && (before === 'done') !== (t.status === 'done')) await mirrorIssue(t.id);
  } catch (e) {
    toast(errText(e));
  }
}

async function mirrorIssue(id) {
  try {
    if (await api.invoke('github:mirror', id)) await afterTodos('GitHub atualizado.');
  } catch (e) {
    toast(errText(e));
  }
}

// Ligação com o GitHub na visualização da tarefa.
function issueBox(t, folder) {
  const btn = (text, onclick) => el('button', {
    type: 'button', class: 'link', text,
    onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { await onclick(); } finally { b.disabled = false; } },
  });
  if (!t.issue) {
    return folder && el('p', { class: 'assist-status' }, btn('Criar issue no GitHub', async () => {
      try {
        if (await api.invoke('github:create', t.id, folder)) await afterTodos('Issue criada.');
      } catch (e) { toast(errText(e)); }
    }));
  }
  const closed = t.issue.state === 'closed';
  const differs = closed !== (t.status === 'done');
  return el('p', { class: 'assist-status' },
    el('a', { href: t.issue.url, text: `Issue #${t.issue.number}` }),
    ` ${closed ? 'fechada' : 'aberta'} no GitHub. `,
    differs && btn(closed ? 'Reabrir issue' : 'Fechar issue', () => mirrorIssue(t.id)));
}

async function syncGithub(e) {
  const b = e.currentTarget;
  b.disabled = true;
  toast('Consultando o GitHub…');
  try {
    const r = await api.invoke('github:sync');
    const msg = !r.repos ? 'Nenhum projeto está ligado ao GitHub.'
      : `${r.added} ${r.added === 1 ? 'tarefa nova' : 'tarefas novas'}, ${r.changed} ${r.changed === 1 ? 'atualizada' : 'atualizadas'}.${r.failed ? ` ${r.failed} sem resposta do GitHub.` : ''}`;
    await loadTodos();
    renderTodos();
    toast(msg);
  } catch (err) {
    toast(errText(err));
  } finally {
    b.disabled = false;
  }
}

function renderTodos() {
  const root = $('#todos');
  if (!todoData) {
    root.replaceChildren(empty('alert', 'Não consegui ler suas tarefas', 'O arquivo de tarefas parece estar com problema. Nada foi apagado.'));
    return;
  }
  const head = el('div', { class: 'view-head' },
    el('div', {}, el('h1', { text: 'Tarefas' }),
      el('p', { class: 'lead', text: todosView === 'board' ? 'Quadro: sprints e etapas.' : 'Eu te aviso na hora certa.' })),
    segmented([['list', 'Lista'], ['board', 'Quadro']], () => todosView, (v) => { todosView = v; store.set('todos:view', v); renderTodos(); }));
  // Filtro de projeto antes do campo de nova tarefa: as datas do campo não se misturam com o filtro.
  const sync = el('button', { type: 'button', class: 'link', html: `${icon('github')} Sincronizar com o GitHub`, onclick: syncGithub });
  root.replaceChildren(...[head, projectBar(), quickAdd(), ...(todosView === 'board' ? board() : list()), sync].filter(Boolean));
}

function quickAdd() {
  let due = '';
  const input = el('input', { class: 'big-input', placeholder: 'Nova tarefa…', 'aria-label': 'Nova tarefa', maxlength: 200 });
  return el('form', {
    class: 'quick-add',
    onsubmit: (e) => {
      e.preventDefault();
      if (!input.value.trim()) return;
      // Novo lembrete entra no projeto filtrado ou, sem filtro, no projeto aberto agora.
      const project = projectFilter === '-' ? '' : projectFilter || (state.workdir !== state.globalDir ? base(state.workdir) : '');
      saveTodo({ title: input.value, due: due || null, project, sprint: todosView === 'board' ? sprintFilter || null : null }, 'Anotado!');
    },
  },
  el('div', { class: 'quick-row' }, input, el('button', { class: 'send', 'aria-label': 'Adicionar tarefa', html: icon('plus') })),
  el('div', { class: 'quick-due' }, el('span', { class: 'bar-label', text: 'Para quando?' }), dueSelector(() => due, (v) => { due = v; })));
}

function list() {
  const s = summarize(todoData.todos.filter(inProjectFilter), todoData.today);
  const groups = [
    ['late', 'alert', 'Atrasadas', s.overdue],
    ['today', 'sun', 'Hoje', s.today],
    ['soon', 'calendar', 'Próximos 7 dias', s.soon],
    ['later', 'flag', 'Mais para frente', s.later],
    ['undated', 'list', 'Sem data', s.undated],
  ].filter((g) => g[3].length);
  if (!groups.length && !s.done.length) {
    return [empty('list', 'Nada por aqui ainda', 'Anote o que você precisa fazer. Eu te aviso na hora certa e trago isso no seu bom dia.')];
  }
  return [
    ...groups.map(([k, ic, label, items]) => el('section', { class: `todo-group ${k}` },
      el('h3', { html: `${icon(ic)} ${label} <b>${items.length}</b>` }), ...items.map(todoRow))),
    s.done.length > 0 && el('details', { class: 'todo-group done' },
      el('summary', { html: `${icon('check')} Feitas <b>${s.done.length}</b>` }), ...s.done.slice(0, 30).map(todoRow)),
  ];
}

function pickSprint(id) {
  sprintFilter = id;
  store.set('todos:sprint', id);
  renderTodos();
}

function board() {
  if (sprintFilter && !todoData.sprints.some((s) => s.id === sprintFilter)) sprintFilter = '';
  const current = todoData.sprints.find((s) => s.id === sprintFilter);
  const bar = el('div', { class: 'sprint-bar chips small' },
    el('button', { type: 'button', 'aria-pressed': String(!sprintFilter), text: 'Backlog', onclick: () => pickSprint('') }),
    ...todoData.sprints.map((s) => el('button', {
      type: 'button', 'aria-pressed': String(sprintFilter === s.id), text: s.name,
      onclick: () => (sprintFilter === s.id ? sprintSheet(s) : pickSprint(s.id)),
    })),
    el('button', { type: 'button', class: 'add', html: `${icon('plus')} Sprint`, onclick: () => sprintSheet(null) }));
  const hint = el('p', {
    class: 'hint',
    text: current
      ? `${current.end ? `Termina ${friendlyDue(current.end, todoData.today)}. ` : ''}Toque de novo no nome da sprint para editar.`
      : 'Backlog: tudo que ainda não entrou numa sprint.',
  });
  const items = todoData.todos.filter((t) => (t.sprint || '') === sprintFilter && inProjectFilter(t));
  const cols = STATUSES.map((st) => {
    const mine = items.filter((t) => t.status === st);
    return el('section', { class: `col col-${st}` },
      el('h3', { html: `${STATUS_LABEL[st]} <b>${mine.length}</b>` }),
      ...mine.map(kanbanCard),
      !mine.length && el('p', { class: 'col-empty', text: 'Vazio' }));
  });
  return [bar, hint, el('div', { class: 'board' }, ...cols)];
}

function kanbanCard(t) {
  const i = STATUSES.indexOf(t.status);
  return el('div', { class: 'kcard' },
    el('button', { type: 'button', class: 'kcard-main', onclick: () => todoSheet(t) },
      el('span', { text: t.title }),
      t.due && el('small', { class: `due ${dueClass(t)}`, text: friendlyDue(t.due, todoData.today) })),
    el('div', { class: 'kcard-move' },
      i > 0 && el('button', {
        type: 'button', 'aria-label': `Voltar para ${STATUS_LABEL[STATUSES[i - 1]]}`, title: STATUS_LABEL[STATUSES[i - 1]], html: icon('chevronLeft'),
        onclick: () => saveTodo({ ...t, status: STATUSES[i - 1] }),
      }),
      i < 2 && el('button', {
        type: 'button', 'aria-label': `Mover para ${STATUS_LABEL[STATUSES[i + 1]]}`, title: STATUS_LABEL[STATUSES[i + 1]], html: icon('chevronRight'),
        onclick: () => saveTodo({ ...t, status: STATUSES[i + 1] }, i === 1 ? 'Feito! 🎉' : null),
      })));
}

// Visualizar: o que é, o roteiro e a próxima ação. Mudar campos fica em editSheet().
function todoSheet(t) {
  const done = t.status === 'done';
  const folder = projectOf(t)?.path || '';
  const running = runOf(t)?.status === 'running';
  const cta = (cls, ic, label, onclick) => el('button', { type: 'button', class: cls, html: `${icon(ic)} ${label}`, onclick });
  const planBtn = (cls) => cta(cls, 'sparkles', t.plan ? 'Refazer plano' : 'Gerar plano', () => planTask(t, folder));
  const buildBtn = (cls) => cta(cls, 'check', 'Implementar', () => doTask(t, folder));
  const text = (label, body) => body && el('section', { class: 'task-text' }, el('h4', { text: label }), el('div', { class: 'md', html: md(body) }));
  openSheet('Tarefa',
    el('h3', { class: 'task-title', text: t.title }),
    todoMeta(t),
    text('Notas', t.notes),
    text('Plano', t.plan),
    !t.notes && !t.plan && el('p', { class: 'hint', text: 'Por enquanto é só a ideia. Gere um plano para ver o passo a passo.' }),
    !done && !running && el('div', { class: 'task-cta' },
      ...(t.plan ? [buildBtn('primary'), planBtn('ghost-btn compact')] : [planBtn('primary'), buildBtn('ghost-btn compact')])),
    ...runBox(t),
    issueBox(t, folder),
    prBox(t, folder),
    el('div', { class: 'sheet-actions' },
      el('button', { type: 'button', class: 'link', text: 'Editar', onclick: () => editSheet(t) }),
      el('button', {
        type: 'button', class: 'link', text: done ? 'Reabrir' : 'Concluir',
        onclick: () => saveTodo({ ...t, status: done ? 'todo' : 'done' }, done ? 'Reaberto.' : 'Feito! 🎉'),
      })));
  $('#sheet-close').focus();
}

function editSheet(t) {
  let due = t.due || '';
  let status = t.status || 'todo';
  let type = t.type || '';
  const types = el('div', { class: 'chips small' });
  const paintTypes = () => types.replaceChildren(...Object.keys(TYPE_INFO).map((v) => [v, typeLabel(v) || 'Nenhum']).map(([v, label]) => el('button', {
    type: 'button', 'aria-pressed': String(type === v), text: label, onclick: () => { type = v; paintTypes(); },
  })));
  paintTypes();
  const title = el('input', { class: 'big-input', value: t.title, maxlength: 200 });
  const notes = el('textarea', { rows: 3, maxlength: 2000, placeholder: 'Detalhes, links, observações…', value: t.notes || '' });
  const plan = t.plan && el('textarea', { rows: 8, maxlength: 20000, value: t.plan });
  const sprint = el('select', {},
    el('option', { value: '', text: 'Backlog (sem sprint)' }),
    ...todoData.sprints.map((s) => el('option', { value: s.id, text: s.name })));
  sprint.value = t.sprint || '';
  const guess = !t.project && projectOf(t);
  const project = el('input', { value: t.project || '', maxlength: 60, list: 'project-names', placeholder: guess ? `${guess.key} (automático)` : 'Ex.: agent-staff' });
  const names = el('datalist', { id: 'project-names' }, ...projects.map((p) => el('option', { value: p.key, text: p.name })));
  openSheet('Editar tarefa',
    field('O que é', title),
    el('div', { class: 'field' }, el('span', { text: 'Quando' }), dueSelector(() => due, (v) => { due = v; })),
    el('div', { class: 'field' }, el('span', { text: 'Tipo' }), types),
    field('Notas', notes),
    plan && field('Plano', plan),
    el('details', { class: 'more', open: todosView === 'board' },
      el('summary', { text: 'Mais opções' }),
      el('div', { class: 'field' }, el('span', { text: 'Etapa' }), segmented(STATUSES.map((s) => [s, STATUS_LABEL[s]]), () => status, (v) => { status = v; })),
      field('Sprint', sprint),
      field('Projeto', project),
      names),
    el('div', { class: 'sheet-actions' },
      dangerButton('Excluir', async () => {
        try { await api.invoke('todos:remove', t.id); await afterTodos('Tarefa excluída.'); } catch (e) { toast(errText(e)); }
      }),
      el('button', {
        type: 'button', class: 'primary', text: 'Salvar',
        onclick: () => saveTodo({ ...t, title: title.value, due: due || null, notes: notes.value, plan: plan ? plan.value : t.plan, status, type, sprint: sprint.value || null, project: project.value }, 'Salvo.'),
      })));
}

function sprintSheet(s) {
  const name = el('input', { class: 'big-input', value: s?.name || `Sprint ${todoData.sprints.length + 1}`, maxlength: 60 });
  const end = el('input', { type: 'date', class: 'date-input', value: s ? s.end || '' : addDay(todoData.today, 14) });
  openSheet(s ? 'Editar sprint' : 'Nova sprint',
    field('Nome', name),
    field('Termina em', end, 'Opcional.'),
    el('div', { class: 'sheet-actions' },
      s && dangerButton('Excluir sprint', async () => {
        try {
          await api.invoke('sprints:remove', s.id);
          sprintFilter = '';
          await afterTodos('Sprint excluída. Os itens voltaram para o backlog.');
        } catch (e) { toast(errText(e)); }
      }),
      el('button', {
        type: 'button', class: 'primary', text: s ? 'Salvar' : 'Criar sprint',
        onclick: async () => {
          try {
            const before = new Set(todoData.sprints.map((x) => x.id));
            const data = await api.invoke('sprints:upsert', { id: s?.id, name: name.value, end: end.value || null });
            const created = !s && data.sprints.find((x) => !before.has(x.id));
            if (created) { sprintFilter = created.id; store.set('todos:sprint', created.id); }
            await afterTodos(s ? 'Sprint salva.' : 'Sprint criada.');
          } catch (e) { toast(errText(e)); }
        },
      })));
}

if (typeof module === 'object') module.exports = { spotlight, planText };
