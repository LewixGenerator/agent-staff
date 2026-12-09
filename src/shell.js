const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const os = require('node:os');
const path = require('node:path');

const run = promisify(execFile);
const SHELL = process.env.SHELL || '/bin/zsh';
let envCache;

// Apps abertos pelo Finder ou no login não herdam o PATH do terminal: pedimos ao shell de login.
async function loginEnv() {
  if (!envCache) {
    const { stdout } = await run(SHELL, ['-lc', 'printf "__PATH__%s" "$PATH"']);
    const shellPath = stdout.split('__PATH__').pop();
    // ~/.local/bin é onde os instaladores do claude e do ai-memory colocam o binário
    envCache = { ...process.env, PATH: `${path.join(os.homedir(), '.local/bin')}:${shellPath}` };
  }
  return envCache;
}

async function hasCommand(name) {
  try {
    await run(name, ['--version'], { env: await loginEnv() });
    return true;
  } catch (e) {
    return e.code !== 'ENOENT';
  }
}

// Instalação e login são interativos: mostramos no Terminal em vez de esconder dentro do app.
function openInTerminal(command) {
  const script = `tell application "Terminal" to do script ${JSON.stringify(command)}\ntell application "Terminal" to activate`;
  return run('osascript', ['-e', script]);
}

module.exports = { run, loginEnv, hasCommand, openInTerminal };
