// Tarefas ↔ issues do GitHub. A tarefa é a principal; a issue é o espelho.
// Quem publica (criar, fechar, reabrir) só roda depois do `confirm` da pessoa.
const todos = require('./todos');

// O que a tarefa pede da issue.
const wanted = (t) => (t.status === 'done' ? 'closed' : 'open');

// `github-apelido` é um atalho de SSH para uma segunda conta.
function parseRemote(url) {
  const m = String(url).trim().match(/^(?:https:\/\/(?:[^@/]+@)?github\.com\/|(?:ssh:\/\/)?git@github(?:\.com|-[\w-]+)[:/])([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
  return m ? `${m[1]}/${m[2]}` : null;
}

// Erro do gh em linguagem de gente. Cada repositório usa a conta conectada dona dele (src/github-accounts.js).
function ghError(text) {
  const repo = text.match(/Could not resolve to a Repository with the name '([^']+)'/)?.[1];
  if (repo) return `Nenhuma conta do GitHub conectada aqui tem acesso a ${repo}. Conecte a conta certa em Projetos › GitHub › Suas contas.`;
  return `O GitHub não respondeu: ${text.trim().slice(0, 200)}`;
}

const LABEL_TYPES = {
  bug: 'bug', correção: 'bug',
  feature: 'feature', novidade: 'feature',
  enhancement: 'improvement', improvement: 'improvement', melhoria: 'improvement',
  chore: 'chore', maintenance: 'chore', manutenção: 'chore', documentation: 'chore',
  research: 'research', pesquisa: 'research', question: 'research',
};

// Prazo: etiqueta "2026-12-01", "prazo: 2026-12-01" ou "due:2026-12-01". Tipo: o primeiro nome conhecido.
function fromLabels(labels = []) {
  const names = labels.map((l) => String(l.name).trim().toLowerCase());
  const due = names.map((n) => n.match(/^(?:(?:prazo|due)\s*[:=]?\s*)?(\d{4}-\d{2}-\d{2})$/)?.[1]).find(Boolean) || null;
  const type = names.map((n) => LABEL_TYPES[n.replace(/^(type|tipo)\s*[:/]\s*/, '')]).find(Boolean) || '';
  return { due, type };
}

// gh(args) e git(args) devolvem o texto de saída; confirm({ message, detail, action }) devolve true/false.
function makeGithub({ file, gh, git, confirm }) {
  const busy = new Set(); // dois toques no botão não criam duas issues

  const find = (id) => {
    const t = todos.load(file).todos.find((x) => x.id === id);
    if (!t) throw new Error('Não encontrei essa tarefa.');
    return t;
  };
  // Relê o arquivo antes de gravar: ele pode ter mudado enquanto o GitHub respondia.
  const patch = (id, fn) => {
    const data = todos.load(file);
    const t = data.todos.find((x) => x.id === id);
    if (!t) return;
    fn(t);
    todos.save(file, data);
  };
  async function once(id, fn) {
    if (busy.has(id)) return false;
    busy.add(id);
    try { return await fn(); } finally { busy.delete(id); }
  }

  async function repoOf(dir) {
    try { return parseRemote(await git(['-C', dir, 'remote', 'get-url', 'origin'])); } catch { return null; }
  }

  const create = (id, dir) => once(id, async () => {
    const t = find(id);
    if (t.issue) throw new Error('Essa tarefa já tem uma issue.');
    const repo = await repoOf(dir);
    if (!repo) throw new Error('Esse projeto não está ligado a um repositório do GitHub.');
    const ok = await confirm({
      action: 'Criar issue',
      message: `Publicar uma issue em ${repo}?`,
      detail: `Título: ${t.title}\n\n${t.notes || '(sem descrição)'}`,
    });
    if (!ok) return false;
    const out = await gh(['issue', 'create', `--repo=${repo}`, `--title=${t.title}`, `--body=${t.notes || ''}`]);
    const m = out.match(/https:\/\/github\.com\/\S+\/issues\/(\d+)/);
    if (!m) throw new Error('O GitHub não devolveu o link da issue. Confira lá antes de tentar de novo.');
    patch(id, (x) => { x.issue = { repo, number: Number(m[1]), url: m[0], state: 'open' }; });
    return true;
  });

  // Fecha ou reabre a issue para ficar igual à tarefa.
  const mirror = (id) => once(id, async () => {
    const t = find(id);
    const state = wanted(t);
    if (!t.issue || t.issue.state === state) return false;
    const { repo, number } = t.issue;
    const verb = state === 'closed' ? 'Fechar' : 'Reabrir';
    const ok = await confirm({ action: `${verb} issue`, message: `${verb} a issue #${number} em ${repo}?`, detail: t.title });
    if (!ok) return false;
    await gh(['issue', state === 'closed' ? 'close' : 'reopen', String(number), `--repo=${repo}`]);
    patch(id, (x) => { if (x.issue) x.issue.state = state; });
    return true;
  });

  // Só lê o GitHub. Se a issue mudou lá desde a última vez, a tarefa acompanha.
  // shortcut: uma consulta por issue aberta ou fechada; com centenas ligadas, agrupar por repositório.
  async function pull() {
    let changed = 0;
    let failed = 0;
    for (const t of todos.load(file).todos.filter((x) => x.issue)) {
      const { repo, number } = t.issue;
      let state;
      try {
        state = JSON.parse(await gh(['issue', 'view', String(number), `--repo=${repo}`, '--json=state'])).state.toLowerCase();
      } catch { failed++; continue; }
      // Apagada ou alterada por aqui durante a consulta: a resposta já está velha.
      const now = todos.load(file).todos.find((x) => x.id === t.id)?.issue?.state;
      if (now !== t.issue.state || state === now) continue;
      patch(t.id, (x) => {
        if (!x.issue) return;
        x.issue.state = state;
        if (state === wanted(x)) return;
        x.status = state === 'closed' ? 'done' : 'todo';
        x.doneAt = state === 'closed' ? new Date().toISOString() : null;
        changed++;
      });
    }
    return { changed, failed };
  }

  // Issues abertas que ainda não são tarefa viram tarefa. `projects`: [{ key, path }].
  // shortcut: até 200 issues abertas por repositório; paginar se algum passar disso.
  async function importOpen(projects) {
    let added = 0;
    let failed = 0;
    let repos = 0;
    const seen = new Set();
    for (const p of projects) {
      const repo = await repoOf(p.path);
      if (!repo || seen.has(repo.toLowerCase())) continue;
      seen.add(repo.toLowerCase());
      repos++;
      let list;
      try {
        list = JSON.parse(await gh(['issue', 'list', `--repo=${repo}`, '--state=open', '--limit=200', '--json=number,title,body,url,labels']));
      } catch { failed++; continue; }
      const data = todos.load(file);
      const linked = new Set(data.todos.filter((t) => t.issue).map((t) => `${t.issue.repo}#${t.issue.number}`.toLowerCase()));
      const fresh = list.filter((i) => !linked.has(`${repo}#${i.number}`.toLowerCase()));
      for (const i of fresh) {
        todos.upsertTodo(data, { title: i.title || `Issue #${i.number}`, notes: i.body || '', project: p.key, ...fromLabels(i.labels) });
        data.todos.at(-1).issue = { repo, number: i.number, url: i.url, state: 'open' };
      }
      if (fresh.length) todos.save(file, data);
      added += fresh.length;
    }
    return { added, failed, repos };
  }

  return { create, mirror, pull, importOpen };
}

module.exports = { makeGithub, parseRemote, fromLabels, ghError };
