// Habilidades (~/.claude/skills/<id>/SKILL.md), regras (~/.claude/rules/<id>.md) e agentes (~/.claude/agents/<id>.md)
// do Claude Code, editados como "itens" amigáveis: { id, title, description, body, readOnly, source } (+ model nos agentes).
const fs = require('node:fs');
const path = require('node:path');

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MANAGED = /<!--\s*([\w-]+)-managed/; // ex.: skills que o ai-memory instala e regenera

const slug = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'item';

const readdir = (dir) => { try { return fs.readdirSync(dir).sort(); } catch { return []; } };

function splitFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  return m ? { fm: m[1], body: text.slice(m[0].length) } : { fm: '', body: text };
}

function fmGet(fm, key) {
  const lines = fm.split('\n');
  const i = lines.findIndex((l) => l.startsWith(`${key}:`));
  if (i < 0) return '';
  const v = lines[i].slice(key.length + 1).trim();
  const more = []; // linhas indentadas que continuam o valor (bloco > | ou texto simples quebrado)
  for (let j = i + 1; j < lines.length && /^\s+\S/.test(lines[j]); j++) more.push(lines[j].trim());
  if (/^[>|][-+]?$/.test(v)) return more.join(' ');
  if (!v || !/^["'[{]/.test(v)) return [v, ...more].filter(Boolean).join(' ');
  if (v.startsWith('"')) { try { return JSON.parse(v); } catch { /* cai no texto cru */ } }
  if (v.length > 1 && v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

// Troca só a chave pedida; as outras linhas do frontmatter (allowed-tools, paths…) ficam intactas.
function fmSet(fm, key, value) {
  const line = `${key}: ${JSON.stringify(value)}`; // string JSON é YAML válido
  const lines = fm ? fm.split('\n') : [];
  const i = lines.findIndex((l) => l.startsWith(`${key}:`));
  if (i < 0) return [...lines, line].join('\n');
  let end = i + 1;
  while (end < lines.length && /^\s+\S/.test(lines[end])) end++;
  lines.splice(i, end - i, line);
  return lines.join('\n');
}

// O título amigável mora no "# Título" do começo do corpo.
function splitTitle(body) {
  const m = body.replace(/^\s+/, '').match(/^# (.+)\r?\n?/);
  return m ? { title: m[1].trim(), rest: body.replace(/^\s+/, '').slice(m[0].length).trim() } : { title: '', rest: body.trim() };
}

const compose = (fm, title, rest) => `${fm ? `---\n${fm}\n---\n\n` : ''}# ${title}\n\n${rest.trim()}\n`;

function makeLibrary(root, trash) {
  const SKILLS = path.join(root, 'skills');
  const RULES = path.join(root, 'rules');
  const AGENTS = path.join(root, 'agents');
  const MODELS = ['inherit', 'haiku', 'sonnet', 'opus'];

  function readSkill(file, id, extra = {}) {
    const text = fs.readFileSync(file, 'utf8');
    const { fm, body } = splitFrontmatter(text);
    const { title, rest } = splitTitle(body);
    const managed = text.match(MANAGED);
    return {
      id,
      title: title || fmGet(fm, 'name') || id,
      description: fmGet(fm, 'description'),
      body: rest,
      readOnly: !!managed,
      source: managed ? managed[1] : '',
      ...extra,
    };
  }

  function listSkills() {
    const mine = readdir(SKILLS)
      .filter((id) => id !== 'synced' && fs.existsSync(path.join(SKILLS, id, 'SKILL.md')))
      .map((id) => readSkill(path.join(SKILLS, id, 'SKILL.md'), id));
    // Sincronizadas da conta Claude: aparecem, mas só para leitura.
    const synced = readdir(path.join(SKILLS, 'synced')).flatMap((bucket) => {
      const dir = path.join(SKILLS, 'synced', bucket);
      return readdir(dir).filter((id) => fs.existsSync(path.join(dir, id, 'SKILL.md')))
        .map((id) => readSkill(path.join(dir, id, 'SKILL.md'), `synced:${id}`, { readOnly: true, source: 'sua conta Claude' }));
    });
    return [...mine, ...synced];
  }

  function listRules() {
    return readdir(RULES).filter((f) => f.endsWith('.md')).map((f) => {
      const id = f.slice(0, -3);
      const { fm, body } = splitFrontmatter(fs.readFileSync(path.join(RULES, f), 'utf8'));
      const { title, rest } = splitTitle(body);
      const scoped = fmGet(fm, 'paths') || fmGet(fm, 'globs');
      return { id, title: title || id, description: scoped ? `Vale só para: ${scoped}` : '', body: rest, readOnly: false, source: '' };
    });
  }

  // Subagentes: o frontmatter tem name (= id), description e model; o corpo é como o agente trabalha.
  function listAgents() {
    return [...readdir(AGENTS).filter((f) => f.endsWith('.md')).map((f) => {
      const text = fs.readFileSync(path.join(AGENTS, f), 'utf8');
      const { fm, body } = splitFrontmatter(text);
      const { title, rest } = splitTitle(body);
      const managed = text.match(MANAGED);
      const model = fmGet(fm, 'model');
      return {
        id: f.slice(0, -3),
        key: fmGet(fm, 'name') || f.slice(0, -3),
        title: title || fmGet(fm, 'name') || f.slice(0, -3),
        description: fmGet(fm, 'description'),
        body: rest,
        model: model || 'inherit',
        readOnly: !!managed,
        source: managed ? managed[1] : '',
      };
    }), ...pluginAgents()];
  }

  // Ajudantes que vêm nos pacotes instalados (~/.claude/plugins/.../agents/*.md): só para ver, o pacote reescreve na atualização.
  function pluginAgents() {
    let installed;
    try { installed = JSON.parse(fs.readFileSync(path.join(root, 'plugins', 'installed_plugins.json'), 'utf8')).plugins; } catch { return []; }
    return Object.entries(installed || {}).flatMap(([plugin, installs]) => {
      const dir = path.join(String(installs?.[0]?.installPath ?? ''), 'agents');
      return readdir(dir).filter((f) => f.endsWith('.md')).map((f) => {
        const { fm, body } = splitFrontmatter(fs.readFileSync(path.join(dir, f), 'utf8'));
        const name = fmGet(fm, 'name') || f.slice(0, -3);
        const pack = plugin.split('@')[0];
        return {
          id: `${pack}--${name}`, key: name, title: splitTitle(body).title || name, description: fmGet(fm, 'description'),
          body: splitTitle(body).rest, model: 'inherit', readOnly: true, source: `pacote ${pack}`,
        };
      });
    });
  }

  function saveAgent(item) {
    const { title, description, body } = clean(item);
    if (!description) throw new Error('Conte quando devo chamar esse agente.');
    let id = item.id;
    let fm = '';
    if (id) {
      if (!ID.test(id)) throw new Error('Agente inválido.');
      const text = readItem(path.join(AGENTS, `${id}.md`));
      if (MANAGED.test(text)) throw new Error('Esse agente é instalado por outro app e não pode ser editado aqui.');
      fm = splitFrontmatter(text).fm;
    } else {
      fs.mkdirSync(AGENTS, { recursive: true });
      id = freeId(AGENTS, slug(title), '.md');
      fm = fmSet('', 'name', id);
    }
    // Um modelo com nome completo que já estava no arquivo é mantido; valores novos só da lista.
    const model = MODELS.includes(item.model) || (item.model && item.model === fmGet(fm, 'model')) ? item.model : 'inherit';
    fs.writeFileSync(path.join(AGENTS, `${id}.md`), compose(fmSet(fmSet(fm, 'description', description), 'model', model), title, body));
    return id;
  }

  const freeId = (dir, base, ext = '') => {
    let id = base;
    for (let n = 2; fs.existsSync(path.join(dir, id + ext)); n++) id = `${base}-${n}`;
    return id;
  };

  function clean(item) {
    const title = String(item?.title ?? '').trim();
    const description = String(item.description ?? '').trim();
    const body = String(item.body ?? '');
    if (!title) throw new Error('Dê um nome para continuar.');
    // Avisa em vez de cortar calado: cortar perdia texto sem ninguém perceber.
    if (title.length > 80) throw new Error('O nome passou de 80 letras. Encurte um pouco.');
    if (description.length > 1000) throw new Error('O "quando usar" passou de 1000 letras. Encurte um pouco.');
    if (body.length > 50000) throw new Error('O texto passou de 50 mil letras. Encurte um pouco.');
    return { title, description, body };
  }

  const readItem = (file) => {
    if (!fs.existsSync(file)) throw new Error('Esse item não existe mais. Atualize a lista.');
    return fs.readFileSync(file, 'utf8');
  };

  function saveSkill(item) {
    const { title, description, body } = clean(item);
    if (!description) throw new Error('Conte quando devo usar essa habilidade.');
    let id = item.id;
    let fm = '';
    if (id) {
      if (!ID.test(id)) throw new Error('Habilidade inválida.');
      const text = readItem(path.join(SKILLS, id, 'SKILL.md'));
      if (MANAGED.test(text)) throw new Error('Essa habilidade é instalada por outro app e não pode ser editada aqui.');
      fm = splitFrontmatter(text).fm;
    } else {
      id = freeId(SKILLS, slug(title));
      fm = fmSet('', 'name', id);
    }
    fs.mkdirSync(path.join(SKILLS, id), { recursive: true });
    fs.writeFileSync(path.join(SKILLS, id, 'SKILL.md'), compose(fmSet(fm, 'description', description), title, body));
    return id;
  }

  function saveRule(item) {
    const { title, body } = clean(item);
    let id = item.id;
    let fm = '';
    if (id) {
      if (!ID.test(id)) throw new Error('Regra inválida.');
      fm = splitFrontmatter(readItem(path.join(RULES, `${id}.md`))).fm;
    } else {
      fs.mkdirSync(RULES, { recursive: true });
      id = freeId(RULES, slug(title), '.md');
    }
    fs.writeFileSync(path.join(RULES, `${id}.md`), compose(fm, title, body));
    return id;
  }

  // Excluir manda para a Lixeira do Mac: dá para recuperar.
  async function remove(kind, id) {
    if (!ID.test(String(id))) throw new Error('Item inválido.');
    const target = kind === 'skills' ? path.join(SKILLS, id) : path.join(kind === 'agents' ? AGENTS : RULES, `${id}.md`);
    const file = kind === 'skills' ? path.join(target, 'SKILL.md') : target;
    if (kind !== 'rules' && MANAGED.test(readItem(file))) throw new Error('Esse item é instalado por outro app.');
    await trash(target);
  }

  const KIND = { skills: [listSkills, saveSkill], rules: [listRules, saveRule], agents: [listAgents, saveAgent] };
  return {
    list: (kind) => KIND[kind][0](),
    save: (kind, item) => KIND[kind][1](item),
    remove,
  };
}

module.exports = { makeLibrary, slug, fmGet, fmSet };
