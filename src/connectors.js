// Conectores (servidores MCP) do Claude Code. Tudo passa pelo próprio `claude mcp`:
// o app só LÊ o ~/.claude.json (o Claude Code reescreve esse arquivo o tempo todo).
const fs = require('node:fs');
const { run, loginEnv, openInTerminal } = require('./shell');

const NAME = /^[A-Za-z0-9][\w-]{0,39}$/;

// Endereço (http/sse) ou comando (stdio) de uma configuração do ~/.claude.json.
const targetOf = (c) => (c?.url ? c.url : [c?.command, ...(c?.args || [])].filter(Boolean).join(' '));

// "nome: alvo - ✓ Connected" (o alvo pode ter ": "; o status vem depois do último " - ").
// mine: { nome: configuração } dos conectores do usuário (os únicos editáveis daqui).
function parseList(stdout, mine = {}) {
  return String(stdout).split('\n').flatMap((line) => {
    const m = line.match(/^(\S.*?): (.+) - (.+)$/);
    if (!m) return [];
    const [, name, target, st] = m;
    const status = /auth/i.test(st) ? ['auth', 'Precisa entrar']
      : /✓|connected/i.test(st) ? ['ok', 'Conectado'] : ['fail', 'Não conectou'];
    const own = Object.hasOwn(mine, name);
    return [{
      id: name,
      title: name.replace(/^claude\.ai /, '').replace(/^plugin:(?:[^:]+:)?/, ''),
      description: own ? targetOf(mine[name]) : target.replace(/\s*\((HTTP|SSE)\)\s*$/i, '').trim(),
      body: '',
      hasKey: own && !!mine[name].headers?.Authorization,
      readOnly: !own,
      source: name.startsWith('claude.ai ') ? 'sua conta Claude' : name.startsWith('plugin:') ? 'um plugin' : own ? '' : 'um projeto',
      status: { key: status[0], label: status[1] },
    }];
  });
}

// O Claude Code chama as ferramentas de "mcp__<nome com só letras, números, _ e ->__<ferramenta>".
const allowRule = (name) => `mcp__${name.replace(/[^\w-]/g, '_')}`;

// "nome + endereço/comando (+ chave)" → configuração para o `claude mcp add-json`.
// Na edição (old), o que a tela não mostra é mantido: chave em branco guarda a anterior, e as variáveis do comando ficam.
function toConfig(item, old = null) {
  const name = String(item?.title ?? '').trim();
  if (!NAME.test(name)) throw new Error('Use um nome curto, só com letras, números e hífen (ex.: github).');
  const target = String(item.description ?? '').trim();
  if (!target) throw new Error('Cole o endereço ou o comando do conector.');
  const token = String(item.body ?? '').trim();
  if (/^https?:\/\//i.test(target)) {
    const headers = { ...(old?.url ? old.headers : {}), ...(token && { Authorization: `Bearer ${token}` }) };
    return { name, config: { type: /\/sse\/?$/i.test(target) ? 'sse' : 'http', url: target, ...(Object.keys(headers).length && { headers }) } };
  }
  // shortcut: comando separado por espaços, sem aspas; argumentos com espaço precisam ser pedidos na conversa.
  const [command, ...args] = target.split(/\s+/);
  return { name, config: { type: 'stdio', command, args, ...(old?.env && { env: old.env }) } };
}

function makeConnectors({ claudeJson, cwd }) {
  const mine = () => {
    try { return JSON.parse(fs.readFileSync(claudeJson, 'utf8')).mcpServers || {}; } catch { return {}; }
  };
  const claude = async (args) => {
    try {
      return (await run('claude', ['mcp', ...args], { cwd, env: await loginEnv(), timeout: 60000 })).stdout;
    } catch (e) {
      const why = String(e.stderr || e.stdout || '').trim().split('\n').pop();
      throw new Error(why || 'Não consegui falar com o Claude agora.');
    }
  };
  const addJson = (name, config) => claude(['add-json', name, JSON.stringify(config), '--scope', 'user']);

  // Novo ou edição. Editar = tirar e pôr de novo (o claude mcp não edita); se pôr falhar, devolve o antigo.
  async function save(_kind, item) {
    const all = mine();
    const old = item?.id ? all[item.id] : null;
    if (item?.id && !old) throw new Error('Esse conector não foi adicionado por aqui.');
    const { name, config } = toConfig(item, old);
    if (name !== item?.id && Object.hasOwn(all, name)) throw new Error('Já existe um conector com esse nome.');
    if (old) await claude(['remove', item.id, '--scope', 'user']);
    try {
      await addJson(name, config);
    } catch (e) {
      if (old) await addJson(item.id, old).catch(() => {});
      throw e;
    }
    return name;
  }

  return {
    list: async () => parseList(await claude(['list']), mine()),
    save,
    remove: async (_kind, id) => {
      if (!Object.hasOwn(mine(), id)) throw new Error('Esse conector não foi adicionado por aqui.');
      await claude(['remove', id, '--scope', 'user']);
    },
    // O login (OAuth) só existe no Claude interativo: abre ele já no menu de conectores.
    // shortcut: usa uma janela do Terminal; trocar por um login dentro do app quando o Claude Code oferecer isso no modo -p.
    login: () => openInTerminal(`cd ${JSON.stringify(cwd)} && claude /mcp`),
    allowRules: () => Object.keys(mine()).map(allowRule),
  };
}

module.exports = { makeConnectors, parseList, toConfig, allowRule, targetOf };
