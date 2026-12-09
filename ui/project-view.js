// Projetos: a lista dos projetos e, ao abrir um, o "raio-x" dele: o que é, as tarefas
// e os recursos de IA que ele tem (instruções, regras, habilidades, agentes, conectores, documentos…).
let projectOpen = store.get('projects:open') || '';

function openProject(path) {
  projectOpen = path;
  store.set('projects:open', path);
  renderProjects();
}

const openCount = (p) => (todoData?.todos || []).filter((t) => t.status !== 'done' && projectOf(t)?.key === p.key).length;

function renderProjects() {
  const p = projects.find((x) => x.path === projectOpen);
  return p ? projectPage(p) : projectList();
}

// Marca na lista os projetos que já têm mapa.
async function tagMapped() {
  const mapped = new Set(await api.invoke('map:list').catch(() => []));
  for (const card of $('#projects').querySelectorAll('.project-card')) {
    if (mapped.has(card.dataset.path) && !card.querySelector('.tag.mapped')) card.querySelector('.p-tags').append(el('span', { class: 'tag mapped', text: 'mapeado' }));
  }
}

function projectList() {
  const head = el('div', { class: 'view-head' },
    el('div', {}, el('h1', { text: 'Projetos' }), el('p', { class: 'lead', text: 'Tudo o que cada projeto tem para eu trabalhar bem nele.' })),
    el('button', { type: 'button', class: 'ghost-btn compact', html: `${icon('github')} GitHub`, onclick: githubSheet }));
  $('#projects').replaceChildren(head, projects.length
    ? el('div', { class: 'lib-list' }, ...projects.map((p) => {
      const n = openCount(p);
      return el('button', { type: 'button', class: 'lib-card project-card', title: tilde(p.path), 'data-path': p.path, onclick: () => openProject(p.path) },
        projectBadge(p),
        el('span', { class: 'lib-text' }, el('strong', { text: p.name }),
          el('small', { class: p.description ? null : 'muted', text: p.description || 'Sem descrição ainda' }),
          el('span', { class: 'p-tags' }, n > 0 && el('span', { class: 'tag', text: `${n} ${n === 1 ? 'tarefa' : 'tarefas'}` }))));
    }))
    : empty('folder', 'Nenhum projeto encontrado', 'Libere a pasta dos seus projetos em Configurações (engrenagem) e eles aparecem aqui.'));
  tagMapped();
  tagPending();
}

const pendingCount = (i) => i.files.length + (i.ahead || 0);

// Selos de pendência na lista; quem tem pendência sobe.
async function tagPending() {
  const all = await api.invoke('projects:pending').catch(() => ({}));
  const cards = [...$('#projects').querySelectorAll('.project-card')];
  for (const card of cards) {
    const i = all[card.dataset.path];
    if (!i || card.querySelector('.tag.pend')) continue;
    const tag = (cls, text) => card.querySelector('.p-tags').append(el('span', { class: `tag pend ${cls}`, text }));
    if (!i.git) { tag('none', 'sem histórico'); continue; }
    if (i.files.length) tag('save', `${i.files.length} para salvar`);
    if (i.ahead) tag('send', `${i.ahead} para enviar`);
    if (i.ahead == null) tag('none', 'sem GitHub');
  }
  const has = (c) => Number(!!all[c.dataset.path] && pendingCount(all[c.dataset.path]) > 0);
  cards[0]?.parentElement.append(...[...cards].sort((a, b) => has(b) - has(a)));
}

// Quais arquivos e mudanças estão pendentes (dentro da página do projeto).
async function pendingLists(p) {
  const i = await api.invoke('projects:pending', p.path).catch(() => null);
  if (!i) return null;
  if (!i.git) return el('p', { class: 'hint', text: 'Este projeto não tem histórico de mudanças.' });
  const list = (title, items, total) => total > 0 && el('details', { class: 'gh-glossary', open: total <= 8 },
    el('summary', { text: `${title} (${total})` }),
    el('ul', { class: 'pend-list' }, ...items.slice(0, 50).map((t) => el('li', { text: t })),
      total > 50 && el('li', { text: `e mais ${total - 50}` })));
  return el('div', {}, list('Arquivos por salvar', i.files, i.files.length),
    list('Mudanças salvas por enviar, de todas as linhas', i.commits, i.ahead || 0),
    !pendingCount(i) && el('p', { class: 'hint', text: i.ahead == null ? 'Nada por salvar.' : 'Nenhuma pendência.' }));
}

// O que vale sugerir quando falta: sem instruções eu entendo menos o projeto; sem documentos, quem chega também.
const MISSING_TIPS = {
  instructions: (p) => `Criar as instruções para a IA do projeto ${p.name} (CLAUDE.md)`,
  docs: (p) => `Escrever o README do projeto ${p.name}`,
};

async function projectPage(p) {
  const root = $('#projects');
  const back = el('button', { type: 'button', class: 'link back-link', html: `${icon('chevronLeft')} Projetos`, onclick: () => openProject('') });
  root.replaceChildren(back, el('p', { class: 'hint', text: 'Um instante, estou olhando o projeto…' }));
  let map;
  try {
    map = await api.invoke('project:map', p.path);
  } catch (e) {
    root.replaceChildren(back, empty('alert', 'Não consegui abrir agora', errText(e)));
    return;
  }
  if (tab !== 'projects' || projectOpen !== p.path) return; // trocou de aba ou de projeto enquanto carregava

  const mine = (todoData?.todos || []).filter((t) => projectOf(t)?.key === p.key);
  const weekAgo = addDay(todoData?.today || localDay(), -7);
  const doneWeek = mine.filter((t) => t.status === 'done' && (t.doneAt || '').slice(0, 10) >= weekAgo).length;
  const filled = map.groups.filter((g) => g.items.length);
  const total = filled.reduce((s, g) => s + g.items.length, 0);

  const head = el('div', { class: 'project-head' },
    projectBadge(p),
    el('div', { class: 'project-title' }, el('h1', { text: p.name }), map.description && el('p', { class: 'lead', text: map.description })));
  const stack = map.stack.length > 0 && el('div', { class: 'chips small project-stack' }, ...map.stack.map((s) => el('span', { class: 'tag', text: s })));
  const actions = el('div', { class: 'assist-row' },
    el('button', { type: 'button', class: 'ghost-btn compact', html: `${icon('list')} Ver tarefas`, onclick: () => { pickProjectFilter(p.key); showTab('todos'); } }),
    el('button', { type: 'button', class: 'ghost-btn compact', html: `${icon('folder')} Abrir pasta`, onclick: () => api.invoke('project:reveal', p.path).catch((e) => toast(errText(e))) }));
  const stats = el('div', { class: 'v-stats' },
    ...[[mine.filter((t) => t.status !== 'done').length, 'tarefas abertas'], [doneWeek, 'feitas em 7 dias'], [`${filled.length}/${map.groups.length}`, 'tipos de recurso de IA']]
      .map(([n, label]) => el('div', { class: 'v-stat' }, el('b', { text: String(n) }), el('span', { text: label }))));

  const tips = Object.entries(MISSING_TIPS).filter(([k]) => !map.groups.find((g) => g.key === k)?.items.length).map(([, f]) => f(p))
    .filter((title) => !mine.some((t) => t.title === title)); // já virou tarefa: não sugere de novo
  const tipBox = tips.length > 0 && el('section', { class: 'report-card' },
    el('h3', { html: `${icon('lightbulb')} Para eu trabalhar melhor aqui` }),
    ...tips.map((title) => el('div', { class: 'v-todo' },
      el('span', { class: 'v-icon', html: icon('bell') }),
      el('div', { class: 'v-todo-text' }, el('strong', { text: title })),
      el('button', { type: 'button', class: 'v-add', html: `${icon('plus')} Adicionar às tarefas`, onclick: (e) => {
        e.currentTarget.disabled = true;
        saveTodo({ title, project: p.key, type: 'chore' }, 'Anotado!');
      } }))));

  const groups = filled.map((g) => el('section', { class: 'report-card' },
    el('h3', { html: `${icon(g.icon)} ${esc(g.title)} <b>${g.items.length}</b>` }),
    ...g.items.map((i) => el('button', { type: 'button', class: 'res-item', onclick: () => resourceSheet(p, i) },
      el('strong', { text: i.name }),
      i.summary && el('small', { text: i.summary })))));
  const missing = map.groups.filter((g) => !g.items.length).map((g) => g.title);

  root.replaceChildren(...[back, head, stack, actions, stats, githubProjectCard(p), scriptsSection(p), mapSection(p), tipBox,
    el('h2', { class: 'section-title', text: total ? `Recursos de IA (${total})` : 'Recursos de IA' }),
    ...groups,
    !total && empty('sparkles', 'Nenhum recurso de IA ainda', 'Esse projeto ainda não tem instruções, regras ou agentes próprios. Eu uso só as suas ferramentas gerais.'),
    missing.length > 0 && el('p', { class: 'hint', text: `Ainda não tem: ${missing.join(', ')}.` }),
  ].filter(Boolean));
}

// Comandos do projeto (package.json): rodar, ver o que está rodando (últimas linhas) e parar.
let scriptsBox = null; // a seção aberta agora: { dir, el, paint }
let scriptsTimer;
api.on('scripts:changed', (dir) => {
  if (scriptsBox?.dir !== dir || !scriptsBox.el.isConnected) return;
  clearTimeout(scriptsTimer);
  scriptsTimer = setTimeout(scriptsBox.paint, 150); // muitas linhas seguidas: redesenha uma vez só
});

function scriptsSection(p) {
  const box = el('section', { class: 'report-card' });
  const paint = async () => {
    const list = await api.invoke('scripts:list', p.path).catch(() => []);
    if (!list.length) return box.remove();
    const act = (ch, s) => api.invoke(ch, p.path, s.name).catch((e) => toast(errText(e)));
    const status = (s) => (s.running ? 'rodando' : s.code === 0 ? 'terminou' : s.code ? 'parou com erro' : '');
    box.replaceChildren(el('h3', { html: `${icon('rocket')} Comandos do projeto` }),
      ...list.map((s) => el('div', { class: 'script-row' },
        el('div', { class: 'script-top' },
          el('strong', { text: s.name }),
          status(s) && el('span', { class: s.running ? 'tag mapped' : 'tag', text: status(s) }),
          el('button', { type: 'button', class: 'ghost-btn compact', text: s.running ? 'Parar' : 'Rodar', onclick: () => act(s.running ? 'scripts:stop' : 'scripts:run', s) })),
        s.log && el('pre', { class: 'script-log', text: s.log.split('\n').slice(-6).join('\n') }))));
  };
  scriptsBox = { dir: p.path, el: box, paint };
  paint();
  return box;
}

// Ver o conteúdo de um recurso (só leitura). Markdown vira texto bonito; o resto aparece como está.
async function resourceSheet(p, item) {
  let text;
  try { text = await api.invoke('project:file', p.path, item.file); } catch (e) { toast(errText(e)); return; }
  const isMd = /\.mdx?$/i.test(item.file);
  const body = isMd
    ? el('div', { class: 'md file-view', html: md(text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')) })
    : el('pre', { class: 'file-view file-pre', text });
  openSheet(item.name,
    el('p', { class: 'hint', text: item.file }),
    item.summary && isMd && el('p', { class: 'lead', text: item.summary }),
    body,
    el('div', { class: 'sheet-actions' },
      el('button', { type: 'button', class: 'link', text: 'Mostrar no Finder', onclick: () => api.invoke('project:reveal', p.path, item.file).catch((e) => toast(errText(e))) })));
  $('#sheet-close').focus();
}
