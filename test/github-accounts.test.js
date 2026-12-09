const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { makeAccounts, parseStatus, parseSshConfig, parseIncludes, repoArg, aliasOf } = require('../src/github-accounts');

const STATUS = `github.com
  ✓ Logged in to github.com account Lewix (keyring)
  - Active account: true
  - Token: gho_***
  ✓ Logged in to github.com account Outra (keyring)
  - Active account: false
  X Failed to log in to github.com account velha (keyring)
  - Active account: false`;

test('lê contas do gh, chaves SSH, identidades do git e o repositório de cada comando', () => {
  assert.deepEqual(parseStatus(STATUS), [
    { login: 'Lewix', active: true, expired: false }, { login: 'Outra', active: false, expired: false }, { login: 'velha', active: false, expired: true }]);
  const ssh = 'Host github-Lewix\n  HostName github.com\n  IdentityFile ~/.ssh/id_x\n\nHost servidor\n  HostName 10.0.0.1\nHost *\n  HostName github.com';
  assert.deepEqual(parseSshConfig(ssh), [{ alias: 'github-Lewix', key: path.join(os.homedir(), '.ssh/id_x') }]);
  assert.deepEqual(parseIncludes('includeif.gitdir:~/code/Lucca/.path ~/.gitconfig-Lucca\nuser.name x'),
    [{ folder: path.join(os.homedir(), 'code/Lucca/'), file: path.join(os.homedir(), '.gitconfig-Lucca') }]);
  assert.equal(repoArg(['pr', 'list', '--repo=Org/app', '--json=x']), 'Org/app');
  assert.equal(repoArg(['repo', 'view', 'Org/app', '--json=x']), 'Org/app');
  assert.equal(repoArg(['repo', 'list', 'Org', '--json=x']), 'Org'); // tokenFor usa só o dono
  assert.equal(repoArg(['search', 'prs', '--author=@me']), null);
  assert.equal(aliasOf('git@github-LuccaCare:LuccaCare/web.git'), 'github-LuccaCare');
  assert.equal(aliasOf('https://github.com/o/r'), null);
});

// Mac de mentira: Lewix e Outra no gh; LuccaCare só com chave, pasta e login salvo; ubuLevs só com chave sem resposta.
test('junta as contas de todos os lugares e reaproveita o login salvo', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-'));
  const ssh = path.join(dir, 'ssh');
  fs.mkdirSync(ssh);
  fs.writeFileSync(path.join(ssh, 'config'), `Host github-LuccaCare\n  HostName github.com\n  IdentityFile ${ssh}/id_ed25519_LuccaCare\n`);
  for (const f of ['id_ed25519_LuccaCare', 'id_ed25519_ubuLevs']) { fs.writeFileSync(path.join(ssh, f), ''); fs.writeFileSync(path.join(ssh, `${f}.pub`), ''); }
  const lucca = path.join(dir, 'LuccaCare');
  let status = STATUS;
  const calls = [];
  const exec = async (cmd, args, env, input) => {
    calls.push([cmd, ...args].join(' '));
    const say = (stdout) => ({ stdout, stderr: '' });
    if (cmd === 'ssh') throw Object.assign(new Error('1'), { stderr: args.at(-1) === 'git@github-LuccaCare' ? 'Hi LuccaCare! You have successfully authenticated' : 'Permission denied' });
    if (cmd === 'security') {
      if (args.includes('LuccaCare') && args[0] === 'find-internet-password') return say(args.includes('-w') ? 'tok-salvo\n' : 'achou');
      throw new Error('não achou');
    }
    if (cmd === 'git' && args.includes('--get-regexp')) return say(`includeif.gitdir:${lucca}/.path ${dir}/gc-lucca\n`);
    if (cmd === 'git' && args[0] === 'config') {
      const v = { 'user.name': 'LuccaCare', 'user.email': 'contato@lucca', 'core.sshCommand': `ssh -i ${ssh}/id_ed25519_LuccaCare` }[args.at(-1)];
      if (v) return say(`${v}\n`);
      throw new Error('vazio');
    }
    if (cmd === 'git' && args.includes('get-url')) return say(args[1].endsWith('web') ? 'git@github-LuccaCare:LuccaCare/web.git\n' : 'git@github.com:Lewix/app.git\n');
    if (args[1] === 'status') return say(status);
    if (args[1] === 'token') return say(`tok-${args.at(-1)}\n`);
    if (args[0] === 'api' && args[1] === 'user') return say('LuccaCare\n');
    if (args[0] === 'api') return say(env.GH_TOKEN === 'tok-Outra' ? 'Org-Outra\nShared\n' : 'Shared\n');
    if (args[1] === 'login') { assert.equal(input, 'tok-salvo'); status += '\n  ✓ Logged in to github.com account LuccaCare (keyring)\n  - Active account: true'; }
    return say('');
  };
  const a = makeAccounts({ exec, ssh });
  assert.equal(await a.tokenFor('org-outra/app'), 'tok-Outra');
  assert.equal(await a.tokenFor('Shared/x'), null, 'organização das duas: vale a principal');
  assert.equal(await a.tokenFor('Lewix/x'), null);

  const list = await a.overview([{ key: 'web', path: path.join(lucca, 'web') }, { key: 'app', path: '/x/app' }]);
  const by = Object.fromEntries(list.map((p) => [p.name, p]));
  assert.deepEqual(Object.keys(by).sort(), ['Lewix', 'LuccaCare', 'Outra', 'ubuLevs', 'velha']);
  assert.equal(by.velha.expired, true, 'acesso vencido aparece para conectar de novo');
  assert.equal(by.Lewix.active, true);
  assert.deepEqual(by.Outra.owners, ['Outra', 'Org-Outra', 'Shared']);
  assert.deepEqual({ ...by.LuccaCare, folders: by.LuccaCare.folders.length }, {
    login: 'LuccaCare', name: 'LuccaCare', connected: false, expired: false, active: false, owners: [], folders: 1, emails: ['contato@lucca'], projects: ['web'], saved: true, hasKey: true,
  });
  assert.equal(by.ubuLevs.login, null, 'chave que não respondeu ainda aparece, pelo nome do arquivo');

  assert.equal(await a.reuse('LuccaCare'), 'LuccaCare');
  assert.ok(calls.includes('gh auth switch --hostname github.com --user Lewix'), 'a principal volta a ser a de antes');
  await assert.rejects(a.reuse('ubuLevs'), /Não achei um login/);
  await assert.rejects(a.reuse('x;rm'), /inválida/);
});
