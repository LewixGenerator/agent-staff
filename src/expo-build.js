const fs = require('node:fs');
const path = require('node:path');

// Gerar a versão do app (iPhone) na Expo e mandar para o TestFlight. Pede confirmação e roda em segundo plano.
// shortcut: só iPhone/TestFlight e só o perfil "production" do eas.json; Android e outros perfis ficam para depois.
const ARGS = ['--yes', 'eas-cli', 'build', '--platform', 'ios', '--profile', 'production', '--non-interactive', '--auto-submit'];

// Pasta do app Expo: a própria pasta ou a "mobile" dentro dela (onde fica o eas.json).
function appDir(dir) {
  return [dir, path.join(dir, 'mobile')].find((d) => fs.existsSync(path.join(d, 'eas.json'))) || null;
}

function makeExpo({ run, env, confirm, notify }) {
  const running = new Set();

  const build = async (dir) => {
    const cwd = appDir(dir);
    if (!cwd) throw new Error('Não encontrei um app Expo neste projeto (falta o arquivo eas.json).');
    if (running.has(cwd)) throw new Error('Já estou gerando a versão deste app. Aviso quando terminar.');
    const name = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8')).name || path.basename(dir);
    const ok = await confirm({
      action: 'Gerar e enviar',
      message: `Gerar a versão do app ${name} e enviar para o TestFlight?`,
      detail: 'Usa a sua conta da Expo e da Apple. Leva de 15 a 40 minutos e conta nos limites de builds da Expo. Aviso quando terminar.',
    });
    if (!ok) return false;
    running.add(cwd);
    // Não esperamos aqui: a build demora. O resultado chega por notificação.
    (async () => {
      try {
        await run('npx', ARGS, { cwd, env: await env(), timeout: 2 * 60 * 60 * 1000, maxBuffer: 20 * 1024 * 1024 });
        notify('Versão enviada', `${name} foi gerada e enviada para o TestFlight. A Apple ainda processa antes de liberar.`);
      } catch (e) {
        const tail = String(e.stdout || e.stderr || e.message).trim().split('\n').slice(-3).join(' ').slice(0, 200);
        notify('Não consegui gerar a versão', /login|token|auth/i.test(tail) ? 'A conta da Expo não está conectada neste computador.' : tail);
      } finally {
        running.delete(cwd);
      }
    })();
    return true;
  };

  return { build, appDir: (dir) => !!appDir(dir) };
}

module.exports = { makeExpo, appDir, ARGS };
