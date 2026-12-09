// Várias contas do GitHub: cada repositório usa a conta que tem acesso a ele.
// Acha as contas que já existem no Mac, em todos os lugares onde costumam ficar:
// - contas conectadas no gh (as únicas que já servem para pedidos, revisões e versões);
// - chaves SSH: apelidos do ~/.ssh/config, chaves ~/.ssh/id_* e o core.sshCommand de cada identidade do git;
// - identidades do git por pasta (includeIf no ~/.gitconfig): nome, e-mail e pasta;
// - logins salvos nas senhas do Mac (de um gh antigo ou do git), que dá para reaproveitar sem navegador.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOME = os.homedir();
const tilde = (p) => String(p || '').replace(/^~(?=\/|$)/, HOME);

// Texto do "gh auth status" → [{ login, active, expired }]. expired: o acesso venceu ("Failed to log in").
function parseStatus(text) {
  const out = [];
  for (const line of String(text).split('\n')) {
    const m = line.match(/(Logged in|Failed to log in) to github\.com account (\S+)/);
    if (m) out.push({ login: m[2], active: false, expired: m[1] !== 'Logged in' });
    else if (/Active account: true/.test(line) && out.length) out.at(-1).active = true;
  }
  return out;
}

// Apelidos "Host x" do ~/.ssh/config que apontam para o github.com → [{ alias, key }].
function parseSshConfig(text) {
  const hosts = [];
  let cur = null;
  for (const line of String(text).split('\n')) {
    const [key, value] = line.trim().split(/\s+/);
    if (/^host$/i.test(key)) hosts.push(cur = { alias: value, github: false, key: null });
    else if (cur && /^hostname$/i.test(key)) cur.github = /^(ssh\.)?github\.com$/i.test(value);
    else if (cur && /^identityfile$/i.test(key)) cur.key = cur.key || tilde(value);
  }
  return hosts.filter((h) => h.github && h.alias && !/[*?!]/.test(h.alias)).map(({ alias, key }) => ({ alias, key }));
}

// Saída de "git config --global --get-regexp ^includeif\..*\.path$" → [{ folder, file }].
const parseIncludes = (text) => String(text).split('\n').map((l) => l.match(/^includeif\.gitdir(?:\/i)?:(.+)\.path\s+(.+)$/i))
  .filter(Boolean).map((m) => ({ folder: tilde(m[1].trim()), file: tilde(m[2].trim()) }));

// Repositório que um comando gh vai usar: --repo=dono/nome, "repo view|create dono/nome" ou "repo list dono".
const repoArg = (args) => args.find((a) => a.startsWith('--repo='))?.slice(7) || (args[0] === 'repo' && ['view', 'create', 'list'].includes(args[1]) ? args[2] : null);

// Apelido SSH de um endereço "git@github-x:dono/nome.git".
const aliasOf = (url) => String(url).match(/^(?:ssh:\/\/)?git@([\w.-]+)[:/]/)?.[1] || null;

// exec(cmd, args, envExtra, input) devolve { stdout, stderr }; se falha, o erro também traz stdout/stderr.
function makeAccounts({ exec, ssh = path.join(HOME, '.ssh') }) {
  let cache = null;
  const output = (p) => p.then((r) => `${r.stdout}\n${r.stderr}`, (e) => `${e.stdout || ''}\n${e.stderr || ''}`);
  const ok = (p) => p.then(() => true, () => false);
  const status = async () => parseStatus(await output(exec('gh', ['auth', 'status', '--hostname', 'github.com'])));

  // Dono (conta ou organização) → conta do gh. Se duas contas veem a mesma organização, vale a principal.
  async function load() {
    if (cache) return cache;
    const all = await status();
    const accounts = all.filter((a) => !a.expired);
    const owners = new Map();
    const tokens = new Map();
    for (const a of accounts) {
      a.owners = [a.login];
      try {
        const token = (await exec('gh', ['auth', 'token', '--hostname', 'github.com', '--user', a.login])).stdout.trim();
        tokens.set(a.login, token);
        const orgs = (await exec('gh', ['api', 'user/orgs', '--paginate', '--jq', '.[].login'], { GH_TOKEN: token })).stdout;
        a.owners.push(...orgs.split('\n').filter(Boolean));
      } catch { /* sem internet: fica só o próprio nome */ }
      for (const o of a.owners) if (a.active || !owners.has(o.toLowerCase())) owners.set(o.toLowerCase(), a);
    }
    cache = { accounts, owners, tokens, expired: all.filter((a) => a.expired).map((a) => a.login) };
    return cache;
  }

  // Token da conta certa para "dono/nome"; null = a conta principal resolve.
  // shortcut: repositório de outra pessoa (você só é colaborador) usa a principal; testar acesso conta a conta se incomodar.
  async function tokenFor(repo) {
    const owner = String(repo || '').split('/')[0].toLowerCase();
    if (!owner) return null;
    const a = (await load()).owners.get(owner);
    return a && !a.active ? cache.tokens.get(a.login) || null : null;
  }

  // Identidades do git por pasta: nome, e-mail e a chave do core.sshCommand.
  async function identities() {
    const text = await exec('git', ['config', '--global', '--get-regexp', '^includeif\\..*\\.path$']).then((r) => r.stdout, () => '');
    return Promise.all(parseIncludes(text).map(async ({ folder, file }) => {
      const get = (k) => exec('git', ['config', '-f', file, '--get', k]).then((r) => r.stdout.trim(), () => '');
      const [name, email, cmd] = [await get('user.name'), await get('user.email'), await get('core.sshCommand')];
      return { folder, name, email, key: tilde(cmd.match(/-i\s+(\S+)/)?.[1]) || null };
    }));
  }

  // Todas as chaves SSH, e de quem é cada uma: o GitHub responde "Hi <conta>!". BatchMode: nunca pede senha.
  async function keys(ids) {
    let config = [];
    try { config = parseSshConfig(fs.readFileSync(path.join(ssh, 'config'), 'utf8')); } catch { /* sem config */ }
    let loose = [];
    try { loose = fs.readdirSync(ssh).filter((f) => /^id_[\w.-]+\.pub$/.test(f)).map((f) => path.join(ssh, f.slice(0, -4))).filter((f) => fs.existsSync(f)); } catch { /* sem pasta */ }
    const list = [...config];
    for (const key of [...ids.map((i) => i.key).filter(Boolean), ...loose]) {
      if (!list.some((k) => k.key === key)) list.push({ alias: null, key });
    }
    const opts = ['-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8'];
    return Promise.all(list.map(async (k) => {
      const args = k.alias ? [...opts, `git@${k.alias}`]
        : [...opts, '-i', k.key, '-o', 'IdentitiesOnly=yes', '-o', 'IgnoreUnknown=UseKeychain', '-o', 'UseKeychain=yes', 'git@github.com'];
      return { ...k, login: (await output(exec('ssh', args))).match(/Hi ([\w-]+)!/)?.[1] || null };
    }));
  }

  // Login guardado nas senhas do Mac: o de um gh antigo ou o do git (só confere se existe, sem ler).
  const SAVED = [['find-generic-password', '-s', 'gh:github.com'], ['find-internet-password', '-s', 'github.com']];
  const saved = async (login) => (await Promise.all(SAVED.map((s) => ok(exec('security', [...s, '-a', login]))))).some(Boolean);

  // Junta tudo por conta. projects: [{ key, path }] para dizer quais projetos são de cada conta.
  async function overview(projects = []) {
    cache = null;
    const { accounts, expired } = await load();
    const ids = await identities();
    const found = await keys(ids);
    const people = new Map();
    const person = (login, label) => {
      const id = String(login || label).toLowerCase();
      if (!people.has(id)) people.set(id, { login: login || null, name: login || label, connected: false, expired: false, active: false, owners: [], keys: [], folders: [], emails: [], projects: [], saved: false });
      return people.get(id);
    };
    for (const a of accounts) Object.assign(person(a.login), { connected: true, active: a.active, owners: a.owners });
    for (const login of expired) person(login).expired = true;
    for (const k of found) {
      const label = (k.alias || path.basename(k.key || '')).replace(/^github-|^id_(ed25519|rsa|ecdsa)_?/g, '') || 'chave';
      const p = person(k.login, label);
      p.keys.push(k);
      for (const i of ids.filter((x) => x.key && x.key === k.key)) {
        p.folders.push(i.folder);
        if (i.email && !p.emails.includes(i.email)) p.emails.push(i.email);
      }
    }
    for (const i of ids.filter((x) => !x.key || !found.some((k) => k.key === x.key))) {
      const p = person(null, i.name || path.basename(i.folder));
      p.folders.push(i.folder);
      if (i.email) p.emails.push(i.email);
    }
    // Projeto → conta: pelo apelido SSH do endereço, ou pela pasta da identidade.
    for (const pr of projects) {
      const url = await exec('git', ['-C', pr.path, 'remote', 'get-url', 'origin']).then((r) => r.stdout.trim(), () => '');
      const alias = aliasOf(url);
      const p = [...people.values()].find((x) => x.keys.some((k) => k.alias && k.alias === alias))
        || [...people.values()].find((x) => x.folders.some((f) => pr.path.startsWith(f.replace(/\/?$/, '/'))));
      if (p) p.projects.push(pr.key);
    }
    // Chave que não respondeu: tenta pelo nome da pasta ou do arquivo, que quase sempre é o da conta.
    for (const p of people.values()) if (!p.connected && /^[\w-]+$/.test(p.login || p.name)) p.saved = await saved(p.login || p.name);
    return [...people.values()].map(({ keys: k, ...p }) => ({ ...p, hasKey: k.length > 0 }));
  }

  const active = async () => (await status()).find((a) => a.active)?.login || null;
  // Conectar outra conta faz o gh trocar a principal: devolve a que era.
  async function restore(prev) {
    cache = null;
    if (prev) await exec('gh', ['auth', 'switch', '--hostname', 'github.com', '--user', prev]).catch(() => {});
  }

  // Reaproveita o login salvo no Mac (o macOS pode pedir licença). Nada sai do computador além da conferência no GitHub.
  async function reuse(login) {
    if (!/^[\w-]+$/.test(login)) throw new Error('Conta inválida.');
    const prev = await active();
    let why = 'Não achei um login dessa conta salvo no Mac.';
    for (const s of SAVED) {
      const token = await exec('security', [...s, '-a', login, '-w']).then((r) => r.stdout.trim(), () => '');
      if (!token) continue;
      try {
        await exec('gh', ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--with-token'], {}, token);
        const who = (await exec('gh', ['api', 'user', '--jq', '.login'], { GH_TOKEN: token })).stdout.trim();
        await restore(prev);
        if (who.toLowerCase() !== login.toLowerCase()) throw new Error(`O login salvo era da conta ${who}, não de ${login}.`);
        return who;
      } catch (e) {
        if (/O login salvo/.test(e.message)) throw e;
        why = 'O login salvo no Mac não tem permissão suficiente (precisa ver repositórios e organizações). Use "Conectar pelo navegador".';
      }
    }
    await restore(prev);
    throw new Error(why);
  }

  // Troca a conta de um projeto: o endereço passa a usar a chave SSH (apelido) da outra conta.
  async function switchProject(dir, login) {
    if (!/^[\w-]+$/.test(login)) throw new Error('Conta inválida.');
    const url = await exec('git', ['-C', dir, 'remote', 'get-url', 'origin']).then((r) => r.stdout.trim(), () => '');
    const repo = url.match(/^(?:ssh:\/\/)?git@[\w.-]+[:/](.+)$/)?.[1] || url.match(/^https:\/\/github\.com\/(.+)$/)?.[1];
    if (!repo) throw new Error('Esse projeto não está ligado a um repositório do GitHub.');
    const k = (await keys(await identities())).find((x) => x.alias && x.login?.toLowerCase() === login.toLowerCase());
    if (!k) throw new Error('Essa conta não tem uma chave de acesso com apelido neste Mac, então não dá para trocar com um toque.');
    await exec('git', ['-C', dir, 'remote', 'set-url', 'origin', `git@${k.alias}:${repo}`]);
  }

  return { tokenFor, overview, active, restore, reuse, switchProject };
}

module.exports = { makeAccounts, parseStatus, parseSshConfig, parseIncludes, repoArg, aliasOf };
