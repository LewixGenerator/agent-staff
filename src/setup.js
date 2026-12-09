// Instala e prepara o que o assistente precisa, em segundo plano e sem pedir senha do computador:
// tudo fica na pasta do usuário. A janela pede permissão uma vez ("Instalar para mim") e mostra o progresso.
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { run, loginEnv } = require('./shell');
const claude = require('./claude');
const omniroute = require('./omniroute');

const BIN = path.join(os.homedir(), '.local', 'bin'); // já está no PATH do app (shell.js) e o instalador do Claude usa
const TOOLS = path.join(os.homedir(), '.local', 'share', 'agent-staff');
const NODE = path.join(TOOLS, 'node'); // Node.js baixado pelo app, só se não houver um que sirva
const OMNI_PREFIX = path.join(TOOLS, 'omniroute');
// npm 11 bloqueia scripts de instalação; esta é a lista que o README do OmniRoute 3.8 manda liberar.
// shortcut: se uma versão nova do OmniRoute pedir outros pacotes, o npm avisa e a instalação falha com os detalhes.
const ALLOW = 'omniroute,keytar,onnxruntime-node,@parcel/watcher,@swc/core,protobufjs,esbuild';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Roda um comando e guarda o fim da saída; em erro, a mensagem leva "amigável\n\ndetalhes" (a janela separa).
// input: texto mandado pela entrada do comando (ex.: a senha nova do painel, que assim não aparece em lista de processos).
function sh(cmd, args, { env, onLine, input, timeout = 15 * 60 * 1000, friendly = 'Não consegui terminar a instalação.' } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { env, stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    if (input != null) p.stdin.end(input);
    let tail = '';
    const take = (d) => {
      tail = (tail + d).slice(-4000);
      for (const line of String(d).split(/\r?\n/)) if (line.trim()) onLine?.(line);
    };
    p.stdout.on('data', take);
    p.stderr.on('data', take);
    const timer = setTimeout(() => p.kill(), timeout);
    p.on('error', (e) => { clearTimeout(timer); reject(new Error(`${friendly}\n\n${e.message}`)); });
    p.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(tail);
      else reject(new Error(`${friendly}\n\n${tail.trim().slice(-1500) || `código ${code}`}`));
    });
  });
}

// O OmniRoute 3.8 pede Node 22.22.2+ (na linha 22) ou 24–26.
function nodeOk(v) {
  const [maj, min, pat] = String(v).replace(/^v/, '').split('.').map(Number);
  return (maj === 22 && (min > 22 || (min === 22 && pat >= 2))) || (maj >= 24 && maj < 27);
}

// Caminho de um node que serve: o baixado pelo app ou o do sistema. null: precisa instalar.
async function findNode() {
  const ours = path.join(NODE, 'bin', 'node');
  if (fs.existsSync(ours)) return ours;
  try {
    const env = await loginEnv();
    const { stdout } = await run('/bin/sh', ['-c', 'command -v node'], { env });
    const p = stdout.trim();
    const { stdout: v } = await run(p, ['--version'], { env });
    return nodeOk(v.trim()) ? p : null;
  } catch {
    return null;
  }
}

async function omniBin() {
  const { stdout } = await run('/bin/sh', ['-c', 'command -v omniroute'], { env: await loginEnv() });
  return stdout.trim();
}

async function status() {
  const [c, node, bin, running] = await Promise.all([
    claude.status(), findNode(), omniBin().catch(() => ''), omniroute.alive(),
  ]);
  return { claude: c, node: !!node, omniroute: { installed: !!bin, running } };
}

// Instalador oficial do Claude Code: confere o checksum, instala em ~/.local/bin e não pede senha.
// pipefail: se o download falhar, o bash não "instala" um script vazio e diz que deu certo.
const installClaude = async (onLine) => sh('/bin/bash', ['-c', 'set -o pipefail; curl -fsSL https://claude.ai/install.sh | bash'], {
  env: await loginEnv(), onLine, friendly: 'Não consegui instalar o Claude. Confira a internet e tente de novo.',
});

// Entrar na conta: o próprio CLI abre o navegador e recebe a resposta sozinho (testado sem Terminal).
// onUrl recebe o endereço, para a janela oferecer "abrir de novo" se o navegador não abrir.
async function loginClaude(onUrl) {
  await sh('claude', ['auth', 'login'], {
    env: await loginEnv(),
    timeout: 10 * 60 * 1000,
    friendly: 'O login não terminou. Tente de novo.',
    onLine: (l) => { const u = l.match(/https:\/\/claude\.ai\/oauth\/authorize[^\s\x07\x1b]*/)?.[0]; if (u) onUrl?.(u); },
  });
}

// Node.js oficial (LTS 24) do nodejs.org, conferido pelo SHASUMS256, numa pasta só do app.
async function installNode(onLine) {
  const get = async (url, as) => {
    const r = await fetch(url, { signal: AbortSignal.timeout(10 * 60 * 1000) });
    if (!r.ok) throw new Error(`HTTP ${r.status} em ${url}`);
    return as === 'json' ? r.json() : as === 'text' ? r.text() : Buffer.from(await r.arrayBuffer());
  };
  try {
    const v = (await get('https://nodejs.org/dist/index.json', 'json')).find((r) => r.lts && r.version.startsWith('v24.')).version;
    const name = `node-${v}-darwin-${process.arch === 'arm64' ? 'arm64' : 'x64'}`;
    onLine?.(`Baixando o Node.js ${v}…`);
    const sums = await get(`https://nodejs.org/dist/${v}/SHASUMS256.txt`, 'text');
    const want = sums.split('\n').find((l) => l.endsWith(`  ${name}.tar.gz`))?.split(/\s+/)[0];
    const tgz = await get(`https://nodejs.org/dist/${v}/${name}.tar.gz`);
    if (!want || crypto.createHash('sha256').update(tgz).digest('hex') !== want) throw new Error('checksum do Node.js não confere');
    fs.mkdirSync(TOOLS, { recursive: true });
    const file = path.join(TOOLS, `${name}.tar.gz`);
    fs.writeFileSync(file, tgz);
    await run('tar', ['-xzf', file, '-C', TOOLS]);
    fs.rmSync(file);
    fs.rmSync(NODE, { recursive: true, force: true });
    fs.renameSync(path.join(TOOLS, name), NODE);
  } catch (e) {
    throw new Error(`Não consegui baixar o Node.js. Confira a internet e tente de novo.\n\n${e.message}`);
  }
}

// OmniRoute numa pasta só do app (sem sudo) + um atalho `omniroute` em ~/.local/bin que usa o node certo.
// O node não vai para ~/.local/bin: assim o app não troca o Node de quem já programa no terminal.
async function installOmni(onLine) {
  const node = await findNode();
  if (!node) throw new Error('Falta o Node.js para instalar o OmniRoute.');
  const base = await loginEnv();
  const env = { ...base, PATH: `${path.dirname(node)}:${base.PATH}` }; // os scripts de instalação usam este node
  await sh(path.join(path.dirname(node), 'npm'), ['install', '-g', '--prefix', OMNI_PREFIX, `--allow-scripts=${ALLOW}`, 'omniroute'], {
    env, onLine, timeout: 20 * 60 * 1000, friendly: 'Não consegui instalar o OmniRoute. Confira a internet e tente de novo.',
  });
  const entry = path.join(omniroute.APP_BIN, 'omniroute.mjs'); // APP_BIN fica dentro de OMNI_PREFIX
  fs.mkdirSync(BIN, { recursive: true });
  fs.writeFileSync(path.join(BIN, 'omniroute'), `#!/bin/sh\nexec "${node}" "${entry}" "$@"\n`, { mode: 0o755 });
}

// Ainda não existe o banco do OmniRoute: a próxima partida é a primeira, a única em que a senha inicial vale.
const firstBoot = () => ![process.env.DATA_DIR, path.join(os.homedir(), '.omniroute'), process.env.XDG_CONFIG_HOME && path.join(process.env.XDG_CONFIG_HOME, 'omniroute')]
  .some((d) => d && fs.existsSync(path.join(d, 'storage.sqlite')));

// Liga o OmniRoute em segundo plano (ele continua rodando depois que o app fecha) e espera responder.
// password: senha inicial do painel; o OmniRoute só usa na primeira partida (depois vale a que ele guardou).
async function startOmni(password) {
  if (await omniroute.alive()) return;
  const bin = await omniBin().catch(() => '');
  if (!bin) throw new Error('O OmniRoute não está instalado.');
  const env = { ...(await loginEnv()), ...(password && { INITIAL_PASSWORD: password }) }; // a variável vence o .env dele (testado)
  spawn(bin, ['serve', '--daemon', '--no-open'], { env, detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 90; i++) {
    await wait(1000);
    if (await omniroute.alive()) return;
  }
  throw new Error('O OmniRoute não ligou. Tente de novo em instantes.');
}

// Troca a senha do painel direto no banco do OmniRoute; vale na hora, sem reiniciar (testado).
async function resetPassword(password) {
  await sh(await omniBin(), ['reset-password', '--password-stdin'], { env: await loginEnv(), input: password, timeout: 60 * 1000, friendly: 'Não consegui criar a senha nova do painel.' });
}

// ---------------- GitHub: conector oficial (gh), sem terminal ----------------

async function ghStatus() {
  try {
    const { stdout } = await run('gh', ['api', 'user', '--jq', '.login'], { env: await loginEnv(), timeout: 20000 });
    return { installed: true, user: stdout.trim() };
  } catch (e) {
    return { installed: e.code !== 'ENOENT', user: null };
  }
}

// Última versão do github.com/cli/cli, conferida pelo arquivo de checksums, numa pasta só do app.
async function installGh() {
  const get = async (url) => {
    const r = await fetch(url, { signal: AbortSignal.timeout(10 * 60 * 1000) });
    if (!r.ok) throw new Error(`HTTP ${r.status} em ${url}`);
    return Buffer.from(await r.arrayBuffer());
  };
  try {
    const release = JSON.parse(await get('https://api.github.com/repos/cli/cli/releases/latest'));
    const v = release.tag_name.replace(/^v/, '');
    if (!/^\d+\.\d+\.\d+$/.test(v)) throw new Error('versão inesperada');
    const name = `gh_${v}_macOS_${process.arch === 'arm64' ? 'arm64' : 'amd64'}`;
    const base = `https://github.com/cli/cli/releases/download/v${v}`;
    const want = String(await get(`${base}/gh_${v}_checksums.txt`)).split('\n').find((l) => l.endsWith(`  ${name}.zip`))?.split(/\s+/)[0];
    const zip = await get(`${base}/${name}.zip`);
    if (!want || crypto.createHash('sha256').update(zip).digest('hex') !== want) throw new Error('checksum do GitHub CLI não confere');
    fs.mkdirSync(TOOLS, { recursive: true });
    fs.mkdirSync(BIN, { recursive: true });
    const file = path.join(TOOLS, `${name}.zip`);
    fs.writeFileSync(file, zip);
    await run('/usr/bin/unzip', ['-oq', file, '-d', TOOLS]);
    fs.rmSync(file);
    fs.rmSync(path.join(BIN, 'gh'), { force: true }); // só chegamos aqui sem um gh que funcione
    fs.symlinkSync(path.join(TOOLS, name, 'bin', 'gh'), path.join(BIN, 'gh'));
  } catch (e) {
    throw new Error(`Não consegui instalar o conector do GitHub. Confira a internet e tente de novo.\n\n${e.message}`);
  }
}

// O gh mostra um código; a pessoa cola no navegador e ele percebe sozinho.
async function loginGh(onCode) {
  const env = await loginEnv();
  await sh('gh', ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web'], {
    env,
    timeout: 10 * 60 * 1000,
    friendly: 'O login no GitHub não terminou. Tente de novo.',
    onLine: (l) => { const c = l.match(/one-time code: ([A-Z0-9]{4}-[A-Z0-9]{4})/)?.[1]; if (c) onCode(c); },
  });
  await sh('gh', ['auth', 'setup-git'], { env, timeout: 60 * 1000, friendly: 'Entrei, mas não consegui preparar o envio de mudanças.' });
}

module.exports = { ghStatus, installGh, loginGh, status, installClaude, loginClaude, installNode, installOmni, startOmni, firstBoot, resetPassword, nodeOk };
