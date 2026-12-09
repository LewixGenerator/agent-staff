// GitHub: guia de conexão (sem terminal), pull requests abertos, o que entra na tarefa e no Resumo.
const PR_LABEL = { open: 'aberto', approved: 'aprovado', changes: 'pediram mudanças', merged: 'incorporado', closed: 'fechado', draft: 'rascunho' };

// Botão que fica desativado enquanto trabalha e mostra o erro se falhar.
function ghButton(cls, text, fn) {
  return el('button', {
    type: 'button', class: cls, text,
    onclick: async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      try { await fn(); } catch (err) { toast(errText(err).split('\n\n')[0]); } finally { b.disabled = false; }
    },
  });
}

const githubSheet = () => showTab('github'); // a página "GitHub" tem o menu próprio

const CHECKS = { ok: ['ok', 'verificações ok'], running: ['run', 'verificando'], fail: ['bad', 'verificação falhou'] };
const PR_TONE = { approved: 'ok', changes: 'warn', draft: 'muted' };

// Selos de um pull request: situação da revisão e das verificações do GitHub Actions.
function prChips(p) {
  return el('span', { class: 'chips small' },
    el('span', { class: `chip ${PR_TONE[p.state] || ''}`, text: p.state === 'open' ? 'aguardando revisão' : PR_LABEL[p.state] }),
    p.checks && el('span', { class: `chip ${CHECKS[p.checks][0]}`, text: CHECKS[p.checks][1] }));
}

// Corpo do pull request (página GitHub e folha do início): números, descrição e as ações, sempre com confirmação.
function prDetail(p, after) {
  const act = (ch, okMsg) => async () => {
    if (!await api.invoke(ch, `${p.repo}#${p.number}`)) return;
    toast(okMsg);
    await after();
  };
  return [
    el('a', { href: p.url, class: 'pr-title', text: `#${p.number} ${p.title}` }),
    prChips(p),
    el('p', { class: 'hint', text: [p.project, p.author && `de ${p.author}`, p.branch && `linha ${p.branch}`, `${p.files} arquivo(s)`].filter(Boolean).join(' · ') }),
    diffStat(p.additions, p.deletions),
    p.body && el('p', { class: 'hint pr-body', text: p.body }),
    el('div', { class: 'assist-row' },
      ghButton('ghost-btn compact', 'Revisar com IA', async () => {
        toast('Revisando… eu mostro o texto antes de publicar.');
        await act('github:review', 'Revisão publicada.')();
      }),
      ghButton('ghost-btn compact', 'Aprovar', act('github:approve', 'Aprovado.')),
      p.state !== 'draft' && ghButton('primary compact', 'Juntar ao projeto', act('github:merge', 'Juntado ao projeto.'))),
  ];
}

// "+120 −14" com uma barrinha proporcional, como no GitHub.
function diffStat(add, del) {
  if (add == null && del == null) return null;
  const total = (add || 0) + (del || 0);
  const blocks = total ? Math.round(((add || 0) / total) * 5) : 0;
  return el('span', { class: 'diffstat', 'aria-label': `${add || 0} linhas a mais, ${del || 0} a menos` },
    el('b', { class: 'plus', text: `+${add || 0}` }), el('b', { class: 'minus', text: `−${del || 0}` }),
    total > 0 && el('span', { class: 'diffbar', 'aria-hidden': 'true' }, ...[0, 1, 2, 3, 4].map((i) => el('i', { class: i < blocks ? 'plus' : 'minus' }))));
}

const CHANGE = { new: ['+', 'novo'], modified: ['•', 'alterado'], deleted: ['−', 'apagado'], renamed: ['→', 'renomeado'] };

// Antes de salvar e enviar: o que mudou arquivo a arquivo, o que já está salvo esperando envio e a mensagem,
// que a IA sugere sozinha ao abrir (dá para editar ou pedir outra). Enviar ainda passa pela confirmação do app.
async function changesSheet(p, after = () => {}) {
  let i;
  try { i = await api.invoke('projects:pending', p.path); } catch (e) { return toast(errText(e)); }
  if (!i?.git) return toast('Este projeto não tem histórico de mudanças.');
  const saving = i.changes.filter((c) => !c.risky);
  const risky = i.changes.filter((c) => c.risky);
  const sum = (k) => saving.reduce((n, c) => n + (c[k] || 0), 0);
  const canSend = i.ahead != null;

  const fileRow = (c) => {
    const cut = c.path.replace(/\/$/, '').lastIndexOf('/');
    return el('li', { class: 'chg' },
      el('span', { class: `chg-kind ${c.status}`, title: CHANGE[c.status][1], 'aria-label': CHANGE[c.status][1], text: CHANGE[c.status][0] }),
      el('span', { class: 'chg-path', title: c.path }, cut > 0 && el('span', { class: 'muted', text: c.path.slice(0, cut + 1) }), c.path.slice(cut + 1)),
      c.add != null ? diffStat(c.add, c.del) : el('small', { class: 'muted', text: CHANGE[c.status][1] }));
  };
  const files = saving.length > 0 && el('section', { class: 'chg-block' },
    el('h3', { class: 'section-title', text: `Arquivos para salvar (${saving.length})` }),
    el('ul', { class: 'chg-list' }, ...saving.slice(0, 8).map(fileRow)),
    saving.length > 8 && el('details', {}, el('summary', { class: 'hint', text: `Ver mais ${saving.length - 8}` }),
      el('ul', { class: 'chg-list' }, ...saving.slice(8, 200).map(fileRow))));
  const warn = risky.length > 0 && el('p', { class: 'chg-warn', html: `${icon('lock')} ` },
    `${risky.length === 1 ? 'Um arquivo parece ter senha e fica' : `${risky.length} arquivos parecem ter senha e ficam`} de fora: ${risky.map((c) => c.path).join(', ')}`);
  const queued = i.commits.length > 0 && el('section', { class: 'chg-block' },
    el('h3', { class: 'section-title', text: `Já salvas, esperando envio (${i.ahead})` }),
    el('ul', { class: 'chg-list' }, ...i.commits.slice(0, 6).map((t) => el('li', { class: 'chg' }, el('span', { class: 'chg-kind saved', html: icon('check') }), el('span', { class: 'chg-path', text: t })))),
    i.ahead > 6 && el('p', { class: 'hint', text: `e mais ${i.ahead - 6}` }));

  // Mensagem: a IA escreve a primeira; se a pessoa já começou a digitar, a dela vale.
  const msg = el('textarea', { class: 'gh-msg', rows: 2, maxlength: 200, placeholder: 'Descreva a mudança', 'aria-label': 'Mensagem da mudança' });
  const again = el('button', { type: 'button', class: 'link', html: `${icon('sparkles')} Sugerir com IA` });
  again.onclick = async () => {
    const before = msg.value;
    again.disabled = true;
    msg.placeholder = 'Escrevendo uma sugestão…';
    msg.classList.add('thinking');
    try {
      const s = await api.invoke('github:suggest', p.path);
      if (s && msg.value === before) msg.value = s;
    } catch (e) { toast(errText(e)); } finally {
      again.disabled = false;
      msg.placeholder = 'Descreva a mudança';
      msg.classList.remove('thinking');
    }
  };
  const message = saving.length > 0 && el('section', { class: 'chg-block' },
    el('div', { class: 'chg-msg-head' }, el('h3', { class: 'section-title', text: 'Mensagem' }), again), msg);

  const done = async (text) => { closeSheet(); toast(text); await after(); };
  const save = async (send) => {
    if (saving.length) await api.invoke('github:commit', p.path, msg.value);
    if (!send) return done('Mudanças salvas no computador.');
    const r = await api.invoke('github:push', p.path);
    await done(r ? `Enviado para a linha ${r.branch}.` : 'Salvo no computador; o envio ficou para depois.');
  };
  const total = saving.length + (i.ahead || 0);
  const actions = el('div', { class: 'assist-row chg-actions' },
    saving.length > 0 && ghButton(canSend ? 'ghost-btn compact' : 'primary compact', canSend ? 'Só salvar' : 'Salvar', () => save(false)),
    canSend && total > 0 && ghButton('primary compact', saving.length ? 'Salvar e enviar' : `Enviar ${i.ahead === 1 ? 'a mudança' : `${i.ahead} mudanças`}`, () => save(true)));

  const summary = [saving.length && `${saving.length} ${saving.length === 1 ? 'arquivo' : 'arquivos'}`, i.ahead && `${i.ahead} para enviar`].filter(Boolean).join(' · ');
  openSheet(`Revisar ${p.name}`,
    el('div', { class: 'chg-head' },
      i.branch && el('span', { class: 'chip' }, el('span', { html: icon('branch') }), i.branch),
      summary && el('span', { class: 'hint', text: summary }),
      saving.length > 0 && diffStat(sum('add'), sum('del'))),
    !total && el('p', { class: 'hint', text: 'Nada pendente neste projeto.' }),
    !canSend && el('p', { class: 'hint', text: 'Este projeto ainda não está no GitHub: dá para salvar no computador.' }),
    files, warn, queued, message, actions);
  if (saving.length) again.click();
}

// A página tem dois níveis: as contas (início) e, ao tocar numa, os repositórios dela.
let ghOwner = null; // { owner, login, org } aberto agora; null = lista de contas

async function renderGithub() {
  const root = $('#github');
  if (ghOwner) return ownerPage(root, ghOwner);
  const head = el('div', { class: 'view-head' }, el('div', {}, el('h1', { html: `${icon('github')} GitHub` }), el('p', { class: 'lead', text: 'Escolha uma conta para ver e baixar os projetos dela.' })));
  root.replaceChildren(head, el('p', { class: 'hint', text: 'Conferindo a conexão…' }));
  let s;
  try { s = await api.invoke('github:status'); } catch (e) { root.replaceChildren(head, el('p', { text: errText(e) })); return; }
  if (!s.installed || !s.user) return root.replaceChildren(head, ...ghGuide(s));
  const prs = el('div', { class: 'gh-prs' }, el('p', { class: 'hint', text: 'Procurando pedidos para juntar…' }));
  root.replaceChildren(head, accountsBox(), prs, glossaryBox());
  await paintPulls(prs);
}

// "Atualizado hoje", "Atualizado ontem" ou "Atualizado em 12/11/2026"
const updatedText = (iso) => {
  const d = dayWords(localDay(new Date(iso)));
  return `Atualizado ${d.includes('/') ? `em ${d}` : d.toLowerCase()}`;
};
const openOwner = (o) => { ghOwner = o; renderGithub(); $('#github').scrollTop = 0; };
const avatarOf = (name, org) => el('span', { class: `gh-avatar${org ? ' org' : ''}`, 'aria-hidden': 'true', text: name.slice(0, 1) });
// Situação da conta, com ícone e palavra (não só cor).
const statusOf = (a) => (a.connected ? ['ok', 'check', 'Conectada'] : a.expired ? ['bad', 'clock', 'Acesso venceu'] : ['warn', 'alert', 'Falta conectar']);

// Um cartão por conta. Conectada: as donas de projetos dela (a própria conta e as organizações), cada uma abre os repositórios.
function accountsBox() {
  const box = el('section', { class: 'gh-accounts' }, el('h2', { class: 'section-title', text: 'Suas contas' }), el('p', { class: 'hint', text: 'Procurando as contas deste Mac…' }));
  const code = el('p', { id: 'github-code', class: 'assist-status', role: 'status' });
  const connect = (name, text, cls = 'ghost-btn compact') => ghButton(cls, text, async () => {
    toast(`No navegador, entre ${name ? `como ${name}` : 'na outra conta'} antes de colar o código.`);
    code.textContent = 'Pedindo o código…';
    try { await api.invoke('github:login'); } catch (e) { code.textContent = ''; throw e; }
    await renderGithub();
  });
  const reuse = (login) => ghButton('primary compact', 'Usar o login salvo no Mac', async () => {
    toast('Se o Mac pedir licença para usar a senha salva, toque em Permitir.');
    await api.invoke('github:reuse', login);
    toast(`Conta ${login} liberada.`);
    await renderGithub();
  });
  const owner = (a, o) => {
    const org = o !== a.login;
    return el('button', { type: 'button', class: 'gh-owner', onclick: () => openOwner({ owner: o, login: a.login, org }) },
      avatarOf(o, org),
      el('span', { class: 'gh-owner-text' }, el('strong', { text: o }), el('small', { text: org ? 'Organização' : 'Sua conta pessoal' })),
      el('span', { class: 'gh-go', html: icon('chevronRight') }));
  };
  const card = (a) => {
    const [cls, ic, label] = statusOf(a);
    const n = a.projects.length;
    return el('div', { class: 'gh-account-card' },
      el('div', { class: 'gh-head' }, avatarOf(a.name),
        el('span', { class: 'gh-owner-text' }, el('strong', { text: a.name }),
          el('small', { text: [a.active && 'Principal', n ? `${n} ${n === 1 ? 'projeto' : 'projetos'} neste Mac` : 'Nenhum projeto neste Mac'].filter(Boolean).join(' · ') })),
        el('span', { class: `gh-status ${cls}`, html: `${icon(ic)} ${label}` })),
      a.connected && el('div', { class: 'gh-owners' }, ...a.owners.map((o) => owner(a, o))),
      !a.connected && el('div', { class: 'assist-row' }, a.saved && reuse(a.login || a.name), connect(a.login || a.name, a.expired ? 'Reconectar' : 'Conectar')));
  };
  api.invoke('github:accounts').then((list) => {
    box.replaceChildren(box.firstChild, ...list.map(card),
      el('div', { class: 'gh-account-card gh-add' },
        el('div', { class: 'gh-head' }, el('span', { class: 'gh-avatar add', html: icon('plus') }),
          el('span', { class: 'gh-owner-text' }, el('strong', { text: 'Adicionar outra conta' }),
            el('small', { text: 'Entre nela no navegador, toque em Conectar e cole o código que eu mostrar.' }))),
        el('div', { class: 'assist-row' }, connect(null, 'Conectar', 'primary compact'))),
      code);
  }, (e) => box.replaceChildren(box.firstChild, el('p', { class: 'hint', text: errText(e) })));
  return box;
}

// Repositórios de uma conta ou organização: os que já estão no computador abrem o projeto; os outros dá para baixar.
async function ownerPage(root, o) {
  const back = el('button', { type: 'button', class: 'link back-link', html: `${icon('chevronLeft')} Contas`, onclick: () => openOwner(null) });
  const head = el('div', { class: 'gh-owner-head' }, avatarOf(o.owner, o.org),
    el('div', { class: 'gh-owner-text' }, el('h1', { text: o.owner }), el('p', { class: 'lead', text: o.org ? `Organização · pela conta ${o.login}` : 'Sua conta pessoal' })));
  root.replaceChildren(back, head, el('p', { class: 'hint', text: 'Buscando os repositórios…' }));
  let r;
  try { r = await api.invoke('github:repos', o.owner); } catch (e) { root.replaceChildren(back, head, empty('alert', 'Não consegui ver os repositórios', errText(e))); return; }
  if (ghOwner !== o) return; // voltou ou abriu outra conta enquanto carregava
  let filter = 'all';
  const list = el('div', { class: 'gh-repos' });
  const search = el('input', { type: 'search', class: 'history-search', placeholder: 'Buscar repositório…', 'aria-label': 'Buscar repositório', oninput: () => paint() });
  const seg = segmented([['all', 'Todos'], ['remote', 'Para baixar']], () => filter, (v) => { filter = v; paint(); });
  seg.setAttribute('aria-label', 'Quais repositórios mostrar');
  const openLocal = (dir) => { projectOpen = dir; store.set('projects:open', dir); showTab('projects'); };
  const repoCard = (x) => el('div', { class: 'gh-repo' },
    el('span', { class: 'gh-repo-icon', title: x.isPrivate ? 'Privado' : 'Público', html: icon(x.isPrivate ? 'lock' : 'globe') }),
    el('div', { class: 'gh-repo-text' },
      el('strong', { text: x.name }),
      x.description && el('small', { class: 'gh-repo-desc', text: x.description }),
      el('small', { class: 'muted', text: [updatedText(x.updatedAt), x.isArchived && 'arquivado'].filter(Boolean).join(' · ') })),
    x.local
      ? el('button', { type: 'button', class: 'ghost-btn compact gh-repo-btn', html: `${icon('folder')} Abrir`, title: 'Já está no computador', onclick: () => openLocal(x.local) })
      : ghButton('primary compact gh-repo-btn', 'Baixar', async () => {
        const dest = await api.invoke('github:clone', x.repo, r.folder, o.login);
        if (!dest) return;
        x.local = dest;
        await loadProjects();
        toast(`Pronto! ${x.name} já está nos seus projetos.`);
        paint();
      }));
  function paint() {
    const q = norm(search.value);
    const shown = r.items.filter((x) => (filter === 'all' || !x.local) && (!q || norm(`${x.name} ${x.description || ''}`).includes(q)));
    const here = r.items.filter((x) => x.local).length;
    list.replaceChildren(
      el('p', { class: 'hint', text: `${r.items.length} repositórios · ${here} no computador` }),
      ...shown.map(repoCard),
      !shown.length && el('p', { class: 'hint', text: filter === 'remote' && !q ? 'Todos já estão no computador.' : 'Nenhum repositório com esse nome.' }));
  }
  paint();
  root.replaceChildren(back, head, el('div', { class: 'gh-repo-tools' }, search, seg), list);
}

function ghGuide(s) {
  const code = el('p', { id: 'github-code', class: 'assist-status', role: 'status' });
  const step = (done, title, text, action) => el('section', { class: 'report-card' },
    el('strong', { text: `${done ? '✅ ' : ''}${title}` }), el('p', { class: 'hint', text }), !done && action);
  return [
    step(false, '1. Sua conta', 'Se você já tem conta no GitHub, pule este passo.',
      el('a', { href: 'https://github.com/signup', text: 'Criar uma conta' })),
    step(s.installed, '2. Instalar o conector', 'Eu baixo o programa oficial do GitHub. Não pede senha do computador.',
      ghButton('primary compact', 'Instalar para mim', async () => {
        toast('Baixando, leva um minutinho…');
        await api.invoke('github:install');
        await renderGithub();
      })),
    step(false, '3. Entrar na conta', 'O navegador abre; cole lá o código que vai aparecer aqui e autorize.',
      s.installed ? ghButton('primary compact', 'Entrar no GitHub', async () => {
        code.textContent = 'Pedindo o código…';
        try { await api.invoke('github:login'); } catch (e) { code.textContent = ''; throw e; }
        await renderGithub();
      }) : el('p', { class: 'hint', text: 'Faça o passo 2 primeiro.' })),
    code,
  ];
}

api.on('github:code', (c) => {
  const p = $('#github-code');
  if (p) p.textContent = `Seu código: ${c}`;
});

async function paintPulls(box) {
  let r;
  try { r = await api.invoke('github:prs'); } catch (e) { box.replaceChildren(el('p', { text: errText(e) })); return; }
  box.replaceChildren(...[
    el('h2', { class: 'section-title', text: `Pedidos para juntar (${r.items.length})` }),
    ...r.items.map((p) => el('section', { class: 'report-card' }, ...prDetail(p, () => paintPulls(box)))),
    !r.items.length && el('p', { class: 'hint', text: r.repos ? 'Nenhum pedido aberto agora.' : 'Nenhum projeto das suas pastas está ligado ao GitHub.' }),
    r.failed > 0 && el('p', { class: 'hint', text: `Não consegui consultar ${r.failed} repositório(s).` }),
  ].filter(Boolean));
}

// Pull request na visualização da tarefa.
function prBox(t, folder) {
  const working = todoData.works?.includes(t.id);
  const busyRun = ['scheduled', 'running'].includes(runOf(t)?.status);
  const send = (text) => ghButton('link', text, async () => {
    if (await api.invoke('github:deliver', t.id)) await afterTodos('Enviado para o GitHub.');
  });
  const redo = (text) => ghButton('link', text, async () => {
    await api.invoke('github:work', t.id, folder);
    await afterTodos('Vou fazer numa cópia separada. Te aviso quando terminar.');
  });
  const line = (text, ch, ok) => ghButton('link', text, async () => {
    const r = await api.invoke(ch, t.id, folder);
    toast(ok(r));
  });
  const git = !busyRun && folder && t.status !== 'done';
  const parts = [
    git && line('Nova linha', 'github:line', (r) => (r.created ? `Criei a linha ${r.branch}.` : `A linha ${r.branch} já existe.`)),
    git && line('Salvar mudanças', 'github:save', (r) => (r.committed ? `Mudança salva na linha ${r.branch}.` : 'Nada novo para salvar.')),
    t.pr && el('a', { href: t.pr.url, text: `Pull request #${t.pr.number}` }),
    t.pr && ` ${PR_LABEL[t.pr.state] || t.pr.state}. `,
    !busyRun && working && t.pr?.state !== 'merged' && send(t.pr ? 'Enviar mudanças' : 'Abrir pull request'),
    !busyRun && folder && t.status !== 'done' && (working || !t.pr) && redo(working ? 'Implementar de novo na cópia' : 'Implementar em pull request'),
  ].filter(Boolean);
  const row = parts.length ? el('p', { class: 'assist-status' }, ...parts.flatMap((x) => [x, ' '])) : null;
  return (t.pr || working) ? el('div', {}, trail(t, working), row) : row;
}

// Trilha da tarefa no GitHub, da ideia até entrar no projeto.
const TRAIL = [
  ['Ideia', 'Ainda não começou.'],
  ['Em obra', 'Sendo feita numa cópia separada, sem mexer no projeto.'],
  ['Em revisão', 'Enviada como pedido para juntar (pull request), esperando alguém olhar.'],
  ['Aprovado', 'Alguém revisou e aprovou.'],
  ['Juntado', 'Já faz parte do projeto.'],
];
function trailStage(t, working) {
  if (t.pr?.state === 'merged') return 4;
  if (t.pr?.state === 'approved') return 3;
  if (t.pr) return 2;
  return working || t.status === 'doing' ? 1 : 0;
}
function trail(t, working) {
  const now = trailStage(t, working);
  return el('ol', { class: 'gh-trail', 'aria-label': 'Caminho da tarefa' }, ...TRAIL.map(([name, tip], i) => el('li', {
    class: i < now ? 'done' : i === now ? 'now' : null, 'aria-current': i === now ? 'step' : null, title: tip, text: name,
  })));
}

// As palavras do GitHub em português do dia a dia.
const GLOSSARY = [
  ['Repositório', 'a pasta do projeto guardada no GitHub, com todo o histórico.'],
  ['Commit', 'uma mudança salva, com um recado do que mudou.'],
  ['Branch (linha de trabalho)', 'uma cópia paralela do projeto para mexer sem atrapalhar a versão principal.'],
  ['Pull request', 'o pedido para juntar uma linha de trabalho ao projeto, onde dá para revisar antes.'],
  ['Merge (juntar)', 'quando as mudanças entram de vez no projeto.'],
  ['Develop', 'no jeito Organizado, a linha onde as tarefas prontas se acumulam antes de virar versão.'],
  ['Release (versão)', 'um retrato do projeto com número (ex.: v1.2.0) e a lista do que mudou.'],
];
const glossaryBox = () => el('details', { class: 'gh-glossary' },
  el('summary', { text: 'O que quer dizer cada palavra' }),
  ...GLOSSARY.map(([w, d]) => el('p', { class: 'hint' }, el('strong', { text: w }), `: ${d}`)));

// Dia em palavras: "hoje", "ontem" ou a data.
function dayWords(day) {
  const today = todoData?.today || localDay();
  if (day === today) return 'Hoje';
  if (day === addDay(today, -1)) return 'Ontem';
  return day.split('-').reverse().join('/');
}

// Painel do GitHub na página do projeto: a linha aberta, o que falta salvar e enviar (com os botões),
// versão, jeito de trabalhar e as últimas mudanças.
function githubProjectCard(p) {
  const title = el('h3', { html: `${icon('github')} No GitHub` });
  const card = el('section', { class: 'report-card gh-dash' }, title, el('p', { class: 'hint', text: 'Consultando…' }));
  const paint = async () => {
    let g;
    try { g = await api.invoke('github:project', p.path); } catch (e) { card.replaceChildren(title, el('p', { class: 'hint', text: errText(e) })); return; }
    if (!g.repo) {
      return card.replaceChildren(...[title, el('p', { class: 'hint', text: 'Este projeto ainda não está no GitHub.' }), await pendingLists(p),
        el('div', { class: 'assist-row' }, ghButton('primary compact', 'Publicar no GitHub', () => publishSheet(p, paint)))].filter(Boolean));
    }
    const pend = await pendingLists(p);
    const tile = (ic, value, label, tone) => el('div', { class: `gh-tile${tone ? ` ${tone}` : ''}` },
      el('span', { class: 'gh-tile-icon', html: icon(ic) }), el('b', { text: String(value), title: String(value) }), el('small', { text: label }));
    const tiles = el('div', { class: 'gh-tiles' },
      tile('branch', g.branch || '—', 'linha aberta'),
      tile('file', g.changes, g.changes === 1 ? 'mudança para salvar' : 'mudanças para salvar', g.changes ? 'warn' : null),
      tile('upload', g.ahead, g.ahead === 1 ? 'salva para enviar' : 'salvas para enviar', g.ahead ? 'go' : null),
      tile('flag', g.version || '—', 'versão atual'));

    // Salvar e enviar passam pela folha de revisão: arquivo a arquivo, mensagem sugerida pela IA e confirmação.
    const hasApp = await api.invoke('expo:has', p.path).catch(() => false);
    const review = ghButton('primary compact', g.changes ? `Revisar ${g.changes} ${g.changes === 1 ? 'mudança' : 'mudanças'}` : g.ahead ? 'Revisar e enviar' : 'Nada para salvar', () => changesSheet(p, paint));
    review.disabled = !g.changes && !g.ahead;
    const actions = el('div', { class: 'gh-actions' },
      el('div', { class: 'assist-row' }, review,
        ghButton('ghost-btn compact', 'Lançar versão', async () => {
          const v = await api.invoke('github:release', p.path);
          if (v) { toast(`Versão ${v} lançada!`); await paint(); }
        }),
        ...(hasApp ? [ghButton('ghost-btn compact', 'Enviar ao TestFlight', async () => {
          if (await api.invoke('expo:build', p.path)) toast('Gerando a versão do app. Aviso quando terminar.');
        })] : []),
        ghButton('link', 'Trocar conta', () => accountSheet(p))));

    let flow = g.flow;
    const pick = segmented([['simple', 'Simples'], ['gitflow', 'Organizado']], () => flow, async (v) => {
      if (v === flow) return;
      try {
        if (await api.invoke('github:flow', p.path, v)) toast(v === 'gitflow' ? 'Agora as tarefas entram primeiro no develop.' : 'Agora as tarefas vão direto para a versão principal.');
      } catch (e) { toast(errText(e)); }
      await paint();
    });
    pick.setAttribute('aria-label', 'Jeito de trabalhar no GitHub');
    const how = el('details', { class: 'gh-glossary' }, el('summary', { text: 'Jeito de trabalhar' }), pick,
      el('p', { class: 'hint', text: flow === 'gitflow'
        ? 'Organizado: cada tarefa ganha uma linha própria (novidade, correção, manutenção) e entra no develop. A versão principal só muda quando você lança uma versão.'
        : 'Simples: cada tarefa sai da versão principal e volta direto para ela depois de aprovada.' }),
      el('label', { class: 'gh-toggle' },
        el('input', {
          type: 'checkbox', checked: g.auto,
          onchange: async (e) => {
            try { await api.invoke('github:auto', p.path, e.target.checked); toast(e.target.checked ? 'Cada tarefa concluída vai salvar uma mudança no git.' : 'Chave desligada.'); } catch (err) { e.target.checked = false; toast(errText(err).split('\n\n')[0]); }
          },
        }), 'Salvar cada tarefa concluída'));
    const recent = el('div', { class: 'gh-timeline' }, el('strong', { text: 'Últimas mudanças salvas' }),
      ...(g.timeline.length
        ? g.timeline.slice(0, 5).map((c) => el('p', { class: 'hint' }, el('b', { text: dayWords(c.day) }), ` · ${c.author}: ${c.title}`))
        : [el('p', { class: 'hint', text: 'Nenhuma mudança salva ainda.' })]));
    card.replaceChildren(
      el('div', { class: 'gh-dash-head' }, title, el('a', { class: 'gh-repo-link', href: `https://github.com/${g.repo}`, text: g.repo })),
      tiles, actions, ...(pend ? [pend] : []), recent, how, glossaryBox());
  };
  paint();
  return card;
}

// Qual conta este projeto usa para enviar: botões no lugar da lista suspensa. Lê as contas só ao abrir.
async function accountSheet(p) {
  const list = (await api.invoke('github:accounts')).filter((a) => a.connected && a.hasKey);
  if (list.length < 2) return toast('Só há uma conta com chave de acesso neste Mac.');
  const now = list.find((a) => a.projects.includes(p.key));
  openSheet('Qual conta usa este projeto?',
    el('p', { class: 'hint', text: 'O projeto passa a enviar mudanças com a chave da conta escolhida.' }),
    ...list.map((a) => el('button', {
      type: 'button', class: 'gh-owner', 'aria-current': String(a === now),
      onclick: async () => {
        if (a === now) return closeSheet();
        try { await api.invoke('github:switch', p.path, a.login); closeSheet(); toast(`${p.name} agora usa ${a.login}.`); } catch (e) { toast(errText(e).split('\n\n')[0]); }
      },
    }, avatarOf(a.name), el('span', { class: 'gh-owner-text' }, el('strong', { text: a.name }), el('small', { text: a === now ? 'Usada agora' : 'Usar esta' })))));
}

// Cartão do Resumo: carrega depois, sem travar a tela. Guarda por 5 minutos.
const ghStats = new Map();
function githubStatsCard(period, selected) {
  const card = el('section', { class: 'report-card' }, el('h3', { html: `${icon('github')} No GitHub` }), el('p', { class: 'hint', text: 'Consultando…' }));
  const id = `${period.from}:${period.to}`;
  if (!(Date.now() - ghStats.get(id)?.at < 5 * 60 * 1000)) ghStats.set(id, { at: Date.now(), rows: api.invoke('github:stats', period.from, period.to) });
  ghStats.get(id).rows.then((all) => {
    const rows = all.filter((r) => !selected.size || selected.has(r.key));
    const line = (r) => `${r.commits} mudanças salvas · ${r.prs} pull requests juntados · ${r.issues} issues fechadas`;
    card.replaceChildren(card.firstChild, ...(rows.length
      ? rows.map((r) => el('p', {}, el('strong', { text: projects.find((p) => p.key === r.key)?.name || r.key }), `: ${line(r)}`))
      : [el('p', { class: 'hint', text: 'Sem atividade no período.' })]));
  }, () => {
    ghStats.delete(id);
    card.replaceChildren(card.firstChild, el('p', { class: 'hint', text: 'Não consegui consultar o GitHub agora.' }));
  });
  return card;
}

// Publicar um projeto: conta, nome e privado/público. O app ainda pede confirmação antes de enviar.
async function publishSheet(p, done) {
  const list = (await api.invoke('github:accounts')).filter((a) => a.connected);
  if (!list.length) { toast('Conecte uma conta na página GitHub primeiro.'); return; }
  const owner = el('select', {}, ...list.flatMap((a) => a.owners.map((o) => el('option', { value: o, text: o }))));
  const name = el('input', { type: 'text', value: p.key.replace(/[^\w.-]+/g, '-') });
  const priv = el('input', { type: 'checkbox', checked: true });
  openSheet('Publicar no GitHub', field('Conta', owner), field('Nome', name), el('label', { class: 'gh-toggle' }, priv, 'Privado'),
    ghButton('primary', 'Publicar', async () => {
      const r = await api.invoke('github:publish', p.path, { owner: owner.value, name: name.value.trim(), isPrivate: priv.checked });
      if (!r) return;
      closeSheet();
      toast(`Publicado em ${r}.`);
      await done();
    }));
}
