// Comandos do projeto (os "scripts" do package.json): rodar, ver o que está rodando e parar.
// Só roda o que o próprio projeto declara: a janela nunca manda um comando livre.
// shortcut: só projetos com package.json (npm run); Makefile, Python etc. ficam para quando alguém pedir.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const MAX_LOG = 40; // últimas linhas guardadas de cada comando

function list(dir) {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts;
    return s && typeof s === 'object' ? Object.keys(s).filter((k) => typeof s[k] === 'string') : [];
  } catch {
    return [];
  }
}

function makeScripts({ env, spawnFn = spawn, onChange = () => {} }) {
  const runs = new Map(); // "pasta\0nome" → { child, log, code }
  const key = (dir, name) => `${dir}\0${name}`;

  const state = (dir) => list(dir).map((name) => {
    const r = runs.get(key(dir, name));
    return { name, running: !!r?.child, log: r?.log.join('\n') ?? '', code: r?.code ?? null };
  });

  async function run(dir, name) {
    if (!list(dir).includes(name)) throw new Error('Esse comando não existe neste projeto.');
    const k = key(dir, name);
    if (runs.get(k)?.child) throw new Error('Esse comando já está rodando.');
    const r = { child: null, log: [], code: null };
    const add = (buf) => {
      r.log.push(...String(buf).split('\n').filter((l) => l.trim()));
      r.log.splice(0, Math.max(0, r.log.length - MAX_LOG));
      onChange(dir);
    };
    // detached: o comando ganha um grupo de processos próprio, para o Parar levar junto o que ele abriu
    r.child = spawnFn('npm', ['run', name], { cwd: dir, env: await env(), detached: true });
    runs.set(k, r);
    r.child.stdout?.on('data', add);
    r.child.stderr?.on('data', add);
    r.child.on('error', (e) => { r.child = null; add(e.message); });
    r.child.on('close', (code) => { r.child = null; r.code = code; onChange(dir); });
    onChange(dir);
    return true;
  }

  function stop(dir, name) {
    const child = runs.get(key(dir, name))?.child;
    if (!child) return false;
    try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); }
    return true;
  }

  // Ao fechar o app: nada fica rodando escondido.
  const stopAll = () => { for (const k of runs.keys()) stop(...k.split('\0')); };

  return { state, run, stop, stopAll };
}

module.exports = { list, makeScripts };
